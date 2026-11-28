"""Stages 3 & 4: Hybrid C-Space Planners (Cartesian Linear + BiRRT-Connect) and Path Smoother.

Provides a pluggable ``PlannerStrategy`` protocol alongside:
  - ``CartesianLinearPlanner``: branch-locked SE(3) straight-line + SLERP IK path
  - ``BiRRTConnectPlanner``: seeded deterministic Bidirectional RRT-Connect with timeout
  - ``PathSmoother``: Greedy Shortcutting + CHOMP-style curvature/clearance gradient smoothing
"""

from __future__ import annotations

from dataclasses import dataclass
from math import acos, asin, atan2, ceil, cos, sin, sqrt
from random import Random
from time import perf_counter
from typing import Protocol

from hiyelx.kinematics.solver import HIYELXSolver
from hiyelx.kinematics.types import Pose
from hiyelx.motion.collision import CollisionChecker
from hiyelx.motion.contracts import MotionConstraints, WorldState
from hiyelx.motion.frames import FrameTree
from hiyelx.motion.types import MotionCollisionError, MotionPlanningError


def _q_distance(a: tuple[float, ...], b: tuple[float, ...]) -> float:
    return sqrt(sum((x - y) ** 2 for x, y in zip(a, b, strict=True)))


def _steer_q(
    q_from: tuple[float, ...],
    q_to: tuple[float, ...],
    step_rad: float,
) -> tuple[float, ...]:
    dist = _q_distance(q_from, q_to)
    if dist <= step_rad or dist <= 1e-12:
        return q_to
    ratio = step_rad / dist
    return tuple(a + (b - a) * ratio for a, b in zip(q_from, q_to, strict=True))


def _rpy_to_quat(roll: float, pitch: float, yaw: float) -> tuple[float, float, float, float]:
    cr, sr = cos(0.5 * roll), sin(0.5 * roll)
    cp, sp = cos(0.5 * pitch), sin(0.5 * pitch)
    cy, sy = cos(0.5 * yaw), sin(0.5 * yaw)
    return (
        sr * cp * cy - cr * sp * sy,
        cr * sp * cy + sr * cp * sy,
        cr * cp * sy - sr * sp * cy,
        cr * cp * cy + sr * sp * sy,
    )


def _quat_to_rpy(q: tuple[float, float, float, float]) -> tuple[float, float, float]:
    qx, qy, qz, qw = q
    roll = atan2(2.0 * (qw * qx + qy * qz), 1.0 - 2.0 * (qx * qx + qy * qy))
    pitch = asin(max(-1.0, min(1.0, 2.0 * (qw * qy - qz * qx))))
    yaw = atan2(2.0 * (qw * qz + qx * qy), 1.0 - 2.0 * (qy * qy + qz * qz))
    return (roll, pitch, yaw)


def _slerp(
    q0: tuple[float, float, float, float],
    q1: tuple[float, float, float, float],
    u: float,
) -> tuple[float, float, float, float]:
    dot = q0[0] * q1[0] + q0[1] * q1[1] + q0[2] * q1[2] + q0[3] * q1[3]
    if dot < 0.0:
        q1 = (-q1[0], -q1[1], -q1[2], -q1[3])
        dot = -dot
    if dot > 0.9995:
        raw = tuple(q0[i] + u * (q1[i] - q0[i]) for i in range(4))
        norm = sqrt(sum(v * v for v in raw)) or 1.0
        return (raw[0] / norm, raw[1] / norm, raw[2] / norm, raw[3] / norm)
    theta_0 = acos(max(-1.0, min(1.0, dot)))
    sin_theta_0 = sin(theta_0)
    s0 = sin((1.0 - u) * theta_0) / sin_theta_0
    s1 = sin(u * theta_0) / sin_theta_0
    return (
        s0 * q0[0] + s1 * q1[0],
        s0 * q0[1] + s1 * q1[1],
        s0 * q0[2] + s1 * q1[2],
        s0 * q0[3] + s1 * q1[3],
    )


@dataclass(frozen=True, slots=True)
class GeometricPlanResult:
    """Output of Stage 3 geometric C-Space search."""

    waypoints: tuple[tuple[float, ...], ...]
    algorithm: str
    nodes_explored: int


@dataclass(frozen=True, slots=True)
class SmoothedPathResult:
    """Output of Stage 4 Greedy Shortcutting + CHOMP gradient smoothing."""

    waypoints: tuple[tuple[float, ...], ...]
    chomp_iterations: int


class PlannerStrategy(Protocol):
    """Pluggable geometric C-Space planner contract."""

    def plan_geometric(
        self,
        q_start: tuple[float, ...],
        q_goal: tuple[float, ...],
        world_state: WorldState,
        constraints: MotionConstraints,
        *,
        frame_tree: FrameTree | None = None,
    ) -> GeometricPlanResult: ...


class CartesianLinearPlanner:
    """Branch-locked SE(3) straight-line + SLERP geometric planner with collision checks."""

    def __init__(self, solver: HIYELXSolver, checker: CollisionChecker) -> None:
        self._solver = solver
        self._checker = checker

    def plan_geometric(
        self,
        q_start: tuple[float, ...],
        q_goal: tuple[float, ...],
        world_state: WorldState,
        constraints: MotionConstraints,
        *,
        frame_tree: FrameTree | None = None,
    ) -> GeometricPlanResult:
        chain = self._solver.chain
        joint_names = chain.joint_names
        start_map = dict(zip(joint_names, q_start, strict=True))
        goal_map = dict(zip(joint_names, q_goal, strict=True))
        p0 = self._solver.solve_fk(start_map)
        p1 = self._solver.solve_fk(goal_map)
        dist = p0.distance_to(p1)
        samples = max(6, ceil(dist / 0.015))

        quat0 = _rpy_to_quat(*p0.orientation_rpy)
        quat1 = _rpy_to_quat(*p1.orientation_rpy)
        orient_w = 0.35 if constraints.orientation_tolerance_rad is not None else 0.0

        path: list[tuple[float, ...]] = [q_start]
        prev = start_map
        for idx in range(1, samples):
            u = idx / samples
            roll, pitch, yaw = _quat_to_rpy(_slerp(quat0, quat1, u))
            wp_pose = Pose(
                x=p0.x + (p1.x - p0.x) * u,
                y=p0.y + (p1.y - p0.y) * u,
                z=p0.z + (p1.z - p0.z) * u,
                roll=roll,
                pitch=pitch,
                yaw=yaw,
            )
            ik = self._solver.solve_ik(
                wp_pose,
                initial_joints=prev,
                orientation_weight=orient_w,
                nullspace_gain=0.0,
                multi_seed=False,
                max_iterations=80,
                avoid_collision=True,
                raise_on_failure=False,
            )
            if not ik.converged:
                raise MotionPlanningError(f"Cartesian linear IK failed at u={u:.2f}: {ik.reason}")
            q_map = ik.joint_target.as_dict()
            ordered_q = tuple(q_map[name] for name in joint_names)
            violation = self._checker.check_state(
                ordered_q,
                world_state,
                obstacle_margin_m=constraints.obstacle_margin_m,
                frame_tree=frame_tree,
            )
            if violation is not None:
                raise MotionCollisionError(
                    f"Cartesian linear path blocked at u={u:.2f}: {violation.detail}"
                )
            path.append(ordered_q)
            prev = q_map

        path.append(q_goal)
        return GeometricPlanResult(
            waypoints=tuple(path),
            algorithm="cartesian_linear_slerp",
            nodes_explored=len(path),
        )


class BiRRTConnectPlanner:
    """Seeded deterministic Bidirectional RRT-Connect planner with direct-line fast path."""

    def __init__(
        self,
        solver: HIYELXSolver,
        checker: CollisionChecker,
        *,
        step_size_rad: float = 0.28,
    ) -> None:
        self._solver = solver
        self._checker = checker
        self._step_size_rad = step_size_rad

    def _project_orientation_manifold(
        self,
        q_cand: tuple[float, ...],
        ref_rpy: tuple[float, float, float],
        tol_rad: float,
    ) -> tuple[float, ...]:
        """Project a sampled C-Space state onto the reference EE orientation manifold."""
        chain = self._solver.chain
        q_map = dict(zip(chain.joint_names, q_cand, strict=True))
        cur_pose = self._solver.solve_fk(q_map)
        q_cur = _rpy_to_quat(*cur_pose.orientation_rpy)
        q_ref = _rpy_to_quat(*ref_rpy)
        dot = abs(
            q_cur[0] * q_ref[0]
            + q_cur[1] * q_ref[1]
            + q_cur[2] * q_ref[2]
            + q_cur[3] * q_ref[3]
        )
        ang_err = 2.0 * acos(max(-1.0, min(1.0, dot)))
        if ang_err <= tol_rad:
            return q_cand
        ik = self._solver.solve_ik(
            Pose(
                x=cur_pose.x,
                y=cur_pose.y,
                z=cur_pose.z,
                roll=ref_rpy[0],
                pitch=ref_rpy[1],
                yaw=ref_rpy[2],
            ),
            initial_joints=q_map,
            position_tolerance_m=0.015,
            orientation_tolerance_rad=tol_rad,
            orientation_weight=0.75,
            nullspace_gain=0.0,
            multi_seed=False,
            max_iterations=20,
            avoid_collision=True,
            raise_on_failure=False,
        )
        if not ik.converged:
            return q_cand
        sol = ik.joint_target.as_dict()
        return tuple(sol[name] for name in chain.joint_names)

    def plan_geometric(
        self,
        q_start: tuple[float, ...],
        q_goal: tuple[float, ...],
        world_state: WorldState,
        constraints: MotionConstraints,
        *,
        frame_tree: FrameTree | None = None,
    ) -> GeometricPlanResult:
        chain = self._solver.chain
        check_res = min(0.12, self._step_size_rad * 0.5)
        margin = constraints.obstacle_margin_m
        orient_tol = constraints.orientation_tolerance_rad
        ref_rpy: tuple[float, float, float] | None = (
            self._solver.solve_fk(
                dict(zip(chain.joint_names, q_start, strict=True))
            ).orientation_rpy
            if orient_tol is not None
            else None
        )

        start_v = self._checker.check_state(
            q_start, world_state, obstacle_margin_m=margin, frame_tree=frame_tree
        )
        if start_v is not None:
            raise MotionCollisionError(f"start state invalid: {start_v.detail}")

        goal_v = self._checker.check_state(
            q_goal, world_state, obstacle_margin_m=margin, frame_tree=frame_tree
        )
        if goal_v is not None:
            raise MotionCollisionError(f"goal state invalid: {goal_v.detail}")

        # Fast-path direct check before invoking sampling trees
        if self._checker.is_segment_valid(
            q_start,
            q_goal,
            world_state,
            resolution_rad=check_res,
            obstacle_margin_m=margin,
            frame_tree=frame_tree,
        ):
            return GeometricPlanResult(
                waypoints=(q_start, q_goal),
                algorithm="direct_cspace",
                nodes_explored=2,
            )

        rng = Random(constraints.seed)
        deadline = perf_counter() + constraints.timeout_s
        tree_a: list[tuple[tuple[float, ...], int]] = [(q_start, -1)]
        tree_b: list[tuple[tuple[float, ...], int]] = [(q_goal, -1)]
        swapped = False

        def extract(
            tree: list[tuple[tuple[float, ...], int]],
            idx: int,
        ) -> list[tuple[float, ...]]:
            seq: list[tuple[float, ...]] = []
            cur = idx
            while cur != -1:
                q_node, parent = tree[cur]
                seq.append(q_node)
                cur = parent
            seq.reverse()
            return seq

        for iteration in range(constraints.max_rrt_iterations):
            if perf_counter() > deadline:
                raise MotionPlanningError(
                    f"BiRRT-Connect timed out after {constraints.timeout_s:.2f}s"
                )
            if iteration % 6 == 0:
                q_rand = tree_b[0][0]
            else:
                q_rand = tuple(
                    rng.uniform(spec.limit.lower_rad, spec.limit.upper_rad)
                    for spec in chain.joints
                )

            nearest_a = min(range(len(tree_a)), key=lambda i: _q_distance(tree_a[i][0], q_rand))
            q_new = _steer_q(tree_a[nearest_a][0], q_rand, self._step_size_rad)
            if ref_rpy is not None and orient_tol is not None:
                q_new = self._project_orientation_manifold(q_new, ref_rpy, orient_tol)
            if self._checker.is_segment_valid(
                tree_a[nearest_a][0],
                q_new,
                world_state,
                resolution_rad=check_res,
                obstacle_margin_m=margin,
                frame_tree=frame_tree,
            ):
                new_a_idx = len(tree_a)
                tree_a.append((q_new, nearest_a))

                nearest_b = min(
                    range(len(tree_b)), key=lambda i: _q_distance(tree_b[i][0], q_new)
                )
                parent_b_idx = nearest_b
                while True:
                    q_b = tree_b[parent_b_idx][0]
                    q_step = _steer_q(q_b, q_new, self._step_size_rad)
                    if not self._checker.is_segment_valid(
                        q_b,
                        q_step,
                        world_state,
                        resolution_rad=check_res,
                        obstacle_margin_m=margin,
                        frame_tree=frame_tree,
                    ):
                        break
                    new_b_idx = len(tree_b)
                    tree_b.append((q_step, parent_b_idx))
                    parent_b_idx = new_b_idx
                    if _q_distance(q_step, q_new) <= 1e-6:
                        path_a = extract(tree_a, new_a_idx)
                        path_b = extract(tree_b, parent_b_idx)
                        path_b.reverse()
                        full = path_a + path_b[1:]
                        ordered = list(reversed(full)) if swapped else full
                        return GeometricPlanResult(
                            waypoints=tuple(ordered),
                            algorithm="birrt_connect",
                            nodes_explored=len(tree_a) + len(tree_b),
                        )

            tree_a, tree_b = tree_b, tree_a
            swapped = not swapped

        raise MotionCollisionError(
            "BiRRT-Connect could not find a collision-free path within iteration budget"
        )


class PathSmoother:
    """Stage 4: Greedy Shortcutting + CHOMP-style curvature & clearance gradient smoothing."""

    def __init__(self, solver: HIYELXSolver, checker: CollisionChecker) -> None:
        self._solver = solver
        self._checker = checker

    def smooth(
        self,
        waypoints: tuple[tuple[float, ...], ...],
        world_state: WorldState,
        constraints: MotionConstraints,
        *,
        frame_tree: FrameTree | None = None,
    ) -> SmoothedPathResult:
        if len(waypoints) <= 2:
            return SmoothedPathResult(waypoints=waypoints, chomp_iterations=0)

        check_res = 0.1
        margin = constraints.obstacle_margin_m

        # Pass 1: Greedy Shortcutting (eliminates RRT zigzags)
        short = [waypoints[0]]
        cursor = 0
        while cursor < len(waypoints) - 1:
            farthest = cursor + 1
            for cand in range(len(waypoints) - 1, cursor + 1, -1):
                if self._checker.is_segment_valid(
                    waypoints[cursor],
                    waypoints[cand],
                    world_state,
                    resolution_rad=check_res,
                    obstacle_margin_m=margin,
                    frame_tree=frame_tree,
                ):
                    farthest = cand
                    break
            short.append(waypoints[farthest])
            cursor = farthest

        if not constraints.enable_chomp_smoothing or len(short) <= 2:
            return SmoothedPathResult(waypoints=tuple(short), chomp_iterations=0)

        # Pass 2: CHOMP-style curvature minimization (with continuous collision rejection)
        chain = self._solver.chain
        dof = chain.dof
        # Subdivide slightly for smooth corner rounding when >= 3 waypoints exist
        dense: list[tuple[float, ...]] = [short[0]]
        for i in range(len(short) - 1):
            mid = tuple(0.5 * (short[i][k] + short[i + 1][k]) for k in range(dof))
            dense.append(mid)
            dense.append(short[i + 1])

        chomp_iters = 6
        step_alpha = 0.25
        repulse_gain = 0.14
        clearance_thresh_m = max(0.08, margin + 0.05)
        eps_rad = 0.015
        has_obstacles = len(world_state.obstacles) > 0

        for _ in range(chomp_iters):
            updated = list(dense)
            for i in range(1, len(dense) - 1):
                cur_q = dense[i]
                repulse = [0.0] * dof
                if has_obstacles:
                    base_clear = self._checker.min_world_clearance_m(
                        cur_q, world_state, frame_tree=frame_tree
                    )
                    if base_clear < clearance_thresh_m:
                        weight = (clearance_thresh_m - base_clear) / clearance_thresh_m
                        for k in range(dof):
                            q_plus = list(cur_q)
                            q_plus[k] = min(chain.joints[k].limit.upper_rad, cur_q[k] + eps_rad)
                            c_plus = self._checker.min_world_clearance_m(
                                q_plus, world_state, frame_tree=frame_tree
                            )
                            grad = (c_plus - base_clear) / eps_rad
                            repulse[k] = max(-0.08, min(0.08, repulse_gain * weight * grad))

                # Combined CHOMP update: smoothness gradient + obstacle clearance repulsion
                cand = tuple(
                    max(
                        chain.joints[k].limit.lower_rad,
                        min(
                            chain.joints[k].limit.upper_rad,
                            cur_q[k]
                            + step_alpha
                            * (0.5 * (dense[i - 1][k] + dense[i + 1][k]) - cur_q[k])
                            + repulse[k],
                        ),
                    )
                    for k in range(dof)
                )
                if self._checker.is_segment_valid(
                    updated[i - 1],
                    cand,
                    world_state,
                    resolution_rad=check_res,
                    obstacle_margin_m=margin,
                    frame_tree=frame_tree,
                ) and self._checker.is_segment_valid(
                    cand,
                    dense[i + 1],
                    world_state,
                    resolution_rad=check_res,
                    obstacle_margin_m=margin,
                    frame_tree=frame_tree,
                ):
                    updated[i] = cand
            dense = updated

        return SmoothedPathResult(waypoints=tuple(dense), chomp_iterations=chomp_iters)
