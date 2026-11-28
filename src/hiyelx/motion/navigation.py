"""Faz 4 Multi-Paradigm 2D Mobile Navigation: OccupancyGrid2D + Hybrid A* (plan_on_map).

Implements deterministic kinematically constrained 2D navigation for differential-drive
and rover platforms under the unified ``HiyelxMotionService`` umbrella.
"""

from __future__ import annotations

import hashlib
import heapq
import json
from dataclasses import dataclass
from datetime import UTC, datetime
from math import atan2, ceil, cos, hypot, isfinite, pi, sin
from time import perf_counter

from hiyelx.motion.types import (
    MotionCollisionError,
    MotionLimitViolationError,
    MotionPlanningError,
)


def _wrap_angle(theta: float) -> float:
    while theta > pi:
        theta -= 2.0 * pi
    while theta <= -pi:
        theta += 2.0 * pi
    return theta


@dataclass(frozen=True, slots=True)
class Pose2D:
    """Planar robot pose (x, y in meters, theta heading in radians)."""

    x: float
    y: float
    theta: float = 0.0

    def __post_init__(self) -> None:
        if not (isfinite(self.x) and isfinite(self.y) and isfinite(self.theta)):
            raise MotionLimitViolationError("Pose2D coordinates must be finite")

    def distance_to(self, other: Pose2D) -> float:
        return hypot(self.x - other.x, self.y - other.y)


@dataclass(frozen=True, slots=True)
class OccupancyGrid2D:
    """Immutable 2D occupancy grid map (True = occupied cell, False = free)."""

    width: int
    height: int
    resolution_m: float
    origin_xy: tuple[float, float]
    cells: tuple[tuple[bool, ...], ...]

    def __post_init__(self) -> None:
        if self.width < 2 or self.height < 2:
            raise MotionLimitViolationError("OccupancyGrid2D dimensions must be >= 2")
        if not isfinite(self.resolution_m) or self.resolution_m <= 0.0:
            raise MotionLimitViolationError("OccupancyGrid2D resolution_m must be positive")
        if len(self.cells) != self.height or any(len(row) != self.width for row in self.cells):
            raise MotionLimitViolationError("OccupancyGrid2D cells shape mismatch")

    def world_to_cell(self, x: float, y: float) -> tuple[int, int]:
        gx = int((x - self.origin_xy[0]) / self.resolution_m)
        gy = int((y - self.origin_xy[1]) / self.resolution_m)
        return (gx, gy)

    def in_bounds(self, x: float, y: float, margin_m: float = 0.0) -> bool:
        min_x = self.origin_xy[0] + margin_m
        min_y = self.origin_xy[1] + margin_m
        max_x = self.origin_xy[0] + self.width * self.resolution_m - margin_m
        max_y = self.origin_xy[1] + self.height * self.resolution_m - margin_m
        return min_x <= x <= max_x and min_y <= y <= max_y

    def is_free(self, x: float, y: float, *, robot_radius_m: float = 0.15) -> bool:
        if not self.in_bounds(x, y, margin_m=robot_radius_m):
            return False
        cx, cy = self.world_to_cell(x, y)
        pad = max(0, ceil(robot_radius_m / self.resolution_m))
        for iy in range(max(0, cy - pad), min(self.height, cy + pad + 1)):
            for ix in range(max(0, cx - pad), min(self.width, cx + pad + 1)):
                if not self.cells[iy][ix]:
                    continue
                cell_x = self.origin_xy[0] + (ix + 0.5) * self.resolution_m
                cell_y = self.origin_xy[1] + (iy + 0.5) * self.resolution_m
                if hypot(x - cell_x, y - cell_y) <= robot_radius_m + self.resolution_m * 0.5:
                    return False
        return True

    def digest_sha256(self) -> str:
        payload = {
            "width": self.width,
            "height": self.height,
            "resolution_m": self.resolution_m,
            "origin_xy": list(self.origin_xy),
            "cells": [[1 if c else 0 for c in row] for row in self.cells],
        }
        raw = json.dumps(payload, sort_keys=True, separators=(",", ":")).encode("utf-8")
        return hashlib.sha256(raw).hexdigest()


@dataclass(frozen=True, slots=True)
class MapTrajectoryPoint:
    """One 50 Hz planar velocity/pose sample for differential-drive execution."""

    time_s: float
    x: float
    y: float
    theta: float
    linear_velocity_m_s: float
    angular_velocity_rad_s: float


@dataclass(frozen=True, slots=True)
class MapPlanSnapshot:
    """Immutable SHA-256 signed 2D mobile navigation plan produced by ``plan_on_map()``."""

    plan_id: str
    robot_id: str
    created_at_utc: str
    map_digest: str
    dt_s: float
    duration_s: float
    path_length_m: float
    nodes_explored: int
    planning_ms: float
    points: tuple[MapTrajectoryPoint, ...]
    signature_sha256: str

    def compute_expected_signature(self) -> str:
        canonical = {
            "plan_id": self.plan_id,
            "robot_id": self.robot_id,
            "map_digest": self.map_digest,
            "duration_s": self.duration_s,
            "point_count": len(self.points),
            "start": [self.points[0].x, self.points[0].y] if self.points else [],
            "end": [self.points[-1].x, self.points[-1].y] if self.points else [],
        }
        raw = json.dumps(canonical, sort_keys=True, separators=(",", ":")).encode("utf-8")
        return hashlib.sha256(raw).hexdigest()

    def verify_signature(self) -> bool:
        return self.signature_sha256 == self.compute_expected_signature()


def plan_hybrid_astar_2d(
    grid: OccupancyGrid2D,
    start: Pose2D,
    goal: Pose2D,
    *,
    robot_id: str = "diff-drive-rover",
    robot_radius_m: float = 0.15,
    max_linear_speed_m_s: float = 0.6,
    max_angular_speed_rad_s: float = 1.5,
    step_length_m: float = 0.18,
    dt_s: float = 0.02,
    max_expansions: int = 3000,
) -> MapPlanSnapshot:
    """Plan a collision-free 50 Hz differential-drive route using deterministic Hybrid A*."""
    t0 = perf_counter()
    if not isfinite(robot_radius_m) or robot_radius_m < 0.0:
        raise MotionLimitViolationError("robot_radius_m must be non-negative")
    if not isfinite(max_linear_speed_m_s) or max_linear_speed_m_s <= 0.0:
        raise MotionLimitViolationError("max_linear_speed_m_s must be positive")
    if not isfinite(max_angular_speed_rad_s) or max_angular_speed_rad_s <= 0.0:
        raise MotionLimitViolationError("max_angular_speed_rad_s must be positive")

    if not grid.is_free(start.x, start.y, robot_radius_m=robot_radius_m):
        raise MotionCollisionError("start Pose2D collides with occupancy map obstacle")
    if not grid.is_free(goal.x, goal.y, robot_radius_m=robot_radius_m):
        raise MotionCollisionError("goal Pose2D collides with occupancy map obstacle")

    def _segment_free(a: Pose2D, b: Pose2D) -> bool:
        dist = a.distance_to(b)
        samples = max(2, ceil(dist / max(0.03, grid.resolution_m * 0.5)))
        for s_idx in range(1, samples + 1):
            u = s_idx / samples
            if not grid.is_free(
                a.x + (b.x - a.x) * u,
                a.y + (b.y - a.y) * u,
                robot_radius_m=robot_radius_m,
            ):
                return False
        return True

    def _disc_key(p: Pose2D) -> tuple[int, int, int]:
        gx = round(p.x / max(0.05, grid.resolution_m))
        gy = round(p.y / max(0.05, grid.resolution_m))
        gt = round(_wrap_angle(p.theta) / (pi / 4.0)) % 8
        return (gx, gy, gt)

    # Steering primitives (rad turn per step): straight, gentle L/R, sharp L/R
    steer_angles = (0.0, 0.35, -0.35, 0.75, -0.75)
    goal_tol = max(step_length_m * 1.15, grid.resolution_m * 1.2)

    nodes: list[tuple[Pose2D, int, float]] = [(start, -1, 0.0)]
    open_heap: list[tuple[float, int]] = [(start.distance_to(goal), 0)]
    best_g: dict[tuple[int, int, int], float] = {_disc_key(start): 0.0}
    found_idx: int | None = None
    expansions = 0

    while open_heap and expansions < max_expansions:
        _, cur_idx = heapq.heappop(open_heap)
        cur_pose, _, cur_g = nodes[cur_idx]
        expansions += 1

        if cur_pose.distance_to(goal) <= goal_tol and _segment_free(cur_pose, goal):
            found_idx = cur_idx
            break

        for dtheta in steer_angles:
            next_theta = _wrap_angle(cur_pose.theta + dtheta)
            mid_theta = _wrap_angle(cur_pose.theta + 0.5 * dtheta)
            nx = cur_pose.x + step_length_m * cos(mid_theta)
            ny = cur_pose.y + step_length_m * sin(mid_theta)
            cand = Pose2D(x=nx, y=ny, theta=next_theta)
            if not _segment_free(cur_pose, cand):
                continue
            step_cost = step_length_m * (1.0 + 0.15 * abs(dtheta))
            ng = cur_g + step_cost
            key = _disc_key(cand)
            prev_best = best_g.get(key)
            if prev_best is not None and ng >= prev_best - 1e-6:
                continue
            best_g[key] = ng
            new_idx = len(nodes)
            nodes.append((cand, cur_idx, ng))
            h = cand.distance_to(goal)
            heapq.heappush(open_heap, (ng + h * 1.15, new_idx))

    if found_idx is None:
        raise MotionPlanningError(
            f"Hybrid A* could not find a collision-free 2D route within {max_expansions} expansions"
        )

    raw_poses: list[Pose2D] = []
    cursor = found_idx
    while cursor != -1:
        p_node, parent, _ = nodes[cursor]
        raw_poses.append(p_node)
        cursor = parent
    raw_poses.reverse()
    if raw_poses[-1].distance_to(goal) > 1e-4:
        raw_poses.append(goal)

    # Greedy shortcutting in 2D map space
    short_poses = [raw_poses[0]]
    c = 0
    while c < len(raw_poses) - 1:
        farthest = c + 1
        for cand_i in range(len(raw_poses) - 1, c + 1, -1):
            if _segment_free(raw_poses[c], raw_poses[cand_i]):
                farthest = cand_i
                break
        short_poses.append(raw_poses[farthest])
        c = farthest

    # Time-parameterize along 2D waypoints at 50 Hz with smooth acceleration ramps
    traj_points: list[MapTrajectoryPoint] = []
    cur_t = 0.0
    total_len = 0.0
    for seg_i in range(len(short_poses) - 1):
        p0 = short_poses[seg_i]
        p1 = short_poses[seg_i + 1]
        dist = p0.distance_to(p1)
        total_len += dist
        heading = atan2(p1.y - p0.y, p1.x - p0.x) if dist > 1e-6 else p1.theta
        dtheta = abs(_wrap_angle(heading - p0.theta))
        seg_dur = max(
            dt_s * 2.0,
            (dist / max_linear_speed_m_s) * 1.35,
            dtheta / max_angular_speed_rad_s,
        )
        n_steps = max(2, ceil(seg_dur / dt_s))
        q_dur = n_steps * dt_s
        start_step = 0 if seg_i == 0 else 1
        for step_idx in range(start_step, n_steps + 1):
            u = step_idx / n_steps
            # Cubic Hermite smooth ease 3u^2 - 2u^3
            s = 3.0 * u * u - 2.0 * u * u * u
            ds_dt = (6.0 * u - 6.0 * u * u) / q_dur
            px = p0.x + (p1.x - p0.x) * s
            py = p0.y + (p1.y - p0.y) * s
            th = _wrap_angle(p0.theta + _wrap_angle(heading - p0.theta) * s)
            v_lin = min(max_linear_speed_m_s, dist * ds_dt)
            w_ang = max(
                -max_angular_speed_rad_s,
                min(max_angular_speed_rad_s, _wrap_angle(heading - p0.theta) * ds_dt),
            )
            traj_points.append(
                MapTrajectoryPoint(
                    time_s=round(cur_t + step_idx * dt_s, 9),
                    x=round(px, 5),
                    y=round(py, 5),
                    theta=round(th, 5),
                    linear_velocity_m_s=round(v_lin, 5),
                    angular_velocity_rad_s=round(w_ang, 5),
                )
            )
        cur_t = round(cur_t + q_dur, 9)

    map_digest = grid.digest_sha256()
    plan_id = f"map-{map_digest[:8]}-{len(traj_points)}"
    elapsed_ms = round((perf_counter() - t0) * 1000.0, 3)
    unsigned = MapPlanSnapshot(
        plan_id=plan_id,
        robot_id=robot_id,
        created_at_utc=datetime.now(UTC).isoformat(),
        map_digest=map_digest,
        dt_s=dt_s,
        duration_s=cur_t,
        path_length_m=round(total_len, 4),
        nodes_explored=expansions,
        planning_ms=elapsed_ms,
        points=tuple(traj_points),
        signature_sha256="",
    )
    return MapPlanSnapshot(
        plan_id=unsigned.plan_id,
        robot_id=unsigned.robot_id,
        created_at_utc=unsigned.created_at_utc,
        map_digest=unsigned.map_digest,
        dt_s=unsigned.dt_s,
        duration_s=unsigned.duration_s,
        path_length_m=unsigned.path_length_m,
        nodes_explored=unsigned.nodes_explored,
        planning_ms=unsigned.planning_ms,
        points=unsigned.points,
        signature_sha256=unsigned.compute_expected_signature(),
    )
