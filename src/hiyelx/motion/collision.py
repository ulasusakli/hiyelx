"""Two-phase (Broad AABB + Narrow Capsule/Sphere/Box) Collision Engine (Stage 1-4).

Checks robot self-collision, environment sphere/box obstacles, and end-effector
``AttachedGeometry`` payloads with continuous edge sampling (``is_segment_valid``)
to eliminate tunneling.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from math import ceil, cos, sin, sqrt

from hiyelx.kinematics.multilimb import MultiLimbKinematics
from hiyelx.kinematics.solver import HIYELXSolver
from hiyelx.motion.contracts import (
    AttachedGeometry,
    CollisionViolation,
    ObstacleGeometry,
    WorldState,
)
from hiyelx.motion.frames import FrameTree

Vec3 = tuple[float, float, float]
Mat3 = tuple[Vec3, Vec3, Vec3]
AABB = tuple[float, float, float, float, float, float]  # minx, miny, minz, maxx, maxy, maxz


def _rpy_to_rot_transpose(rpy: Vec3) -> Mat3:
    """Return R^T for world -> OBB local rotation transform."""
    cr, sr = cos(rpy[0]), sin(rpy[0])
    cp, sp = cos(rpy[1]), sin(rpy[1])
    cy, sy = cos(rpy[2]), sin(rpy[2])
    r00, r01, r02 = cy * cp, cy * sp * sr - sy * cr, cy * sp * cr + sy * sr
    r10, r11, r12 = sy * cp, sy * sp * sr + cy * cr, sy * sp * cr - cy * sr
    r20, r21, r22 = -sp, cp * sr, cp * cr
    return (
        (r00, r10, r20),
        (r01, r11, r21),
        (r02, r12, r22),
    )


def _world_to_obb_local(p: Vec3, center: Vec3, rpy: Vec3) -> Vec3:
    dx, dy, dz = p[0] - center[0], p[1] - center[1], p[2] - center[2]
    if abs(rpy[0]) < 1e-9 and abs(rpy[1]) < 1e-9 and abs(rpy[2]) < 1e-9:
        return (dx, dy, dz)
    rt = _rpy_to_rot_transpose(rpy)
    return (
        rt[0][0] * dx + rt[0][1] * dy + rt[0][2] * dz,
        rt[1][0] * dx + rt[1][1] * dy + rt[1][2] * dz,
        rt[2][0] * dx + rt[2][1] * dy + rt[2][2] * dz,
    )


def _segment_aabb(a: Vec3, b: Vec3, radius: float) -> AABB:
    return (
        min(a[0], b[0]) - radius,
        min(a[1], b[1]) - radius,
        min(a[2], b[2]) - radius,
        max(a[0], b[0]) + radius,
        max(a[1], b[1]) + radius,
        max(a[2], b[2]) + radius,
    )


def _obstacle_aabb(obs: ObstacleGeometry, center: Vec3) -> AABB:
    if obs.shape == "sphere":
        r = obs.radius_m
        return (
            center[0] - r,
            center[1] - r,
            center[2] - r,
            center[0] + r,
            center[1] + r,
            center[2] + r,
        )
    hx, hy, hz = obs.size_xyz_m[0] * 0.5, obs.size_xyz_m[1] * 0.5, obs.size_xyz_m[2] * 0.5
    if (
        abs(obs.orientation_rpy[0]) < 1e-9
        and abs(obs.orientation_rpy[1]) < 1e-9
        and abs(obs.orientation_rpy[2]) < 1e-9
    ):
        return (
            center[0] - hx,
            center[1] - hy,
            center[2] - hz,
            center[0] + hx,
            center[1] + hy,
            center[2] + hz,
        )
    # Conservative broad-phase AABB enclosing the rotated OBB
    bound_r = sqrt(hx * hx + hy * hy + hz * hz)
    return (
        center[0] - bound_r,
        center[1] - bound_r,
        center[2] - bound_r,
        center[0] + bound_r,
        center[1] + bound_r,
        center[2] + bound_r,
    )


def _aabb_overlap(a: AABB, b: AABB, margin: float) -> bool:
    return not (
        a[3] + margin < b[0]
        or b[3] + margin < a[0]
        or a[4] + margin < b[1]
        or b[4] + margin < a[1]
        or a[5] + margin < b[2]
        or b[5] + margin < a[2]
    )


def _point_to_segment_distance(p: Vec3, a: Vec3, b: Vec3) -> float:
    abx, aby, abz = b[0] - a[0], b[1] - a[1], b[2] - a[2]
    len_sq = abx * abx + aby * aby + abz * abz
    if len_sq <= 1e-12:
        return sqrt((p[0] - a[0]) ** 2 + (p[1] - a[1]) ** 2 + (p[2] - a[2]) ** 2)
    t = max(
        0.0,
        min(
            1.0,
            ((p[0] - a[0]) * abx + (p[1] - a[1]) * aby + (p[2] - a[2]) * abz) / len_sq,
        ),
    )
    return sqrt(
        (p[0] - (a[0] + t * abx)) ** 2
        + (p[1] - (a[1] + t * aby)) ** 2
        + (p[2] - (a[2] + t * abz)) ** 2
    )


def _point_to_obb_distance(p: Vec3, center: Vec3, size_xyz: Vec3, rpy: Vec3) -> float:
    local = _world_to_obb_local(p, center, rpy)
    hx, hy, hz = size_xyz[0] * 0.5, size_xyz[1] * 0.5, size_xyz[2] * 0.5
    dx = max(0.0, abs(local[0]) - hx)
    dy = max(0.0, abs(local[1]) - hy)
    dz = max(0.0, abs(local[2]) - hz)
    return sqrt(dx * dx + dy * dy + dz * dz)


def _segment_to_obb_distance(a: Vec3, b: Vec3, center: Vec3, size_xyz: Vec3, rpy: Vec3) -> float:
    """Evaluate narrow-phase capsule-segment to Oriented Bounding Box (OBB) clearance."""
    best = float("inf")
    for k in range(7):
        u = k / 6.0
        p = (a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u)
        d = _point_to_obb_distance(p, center, size_xyz, rpy)
        if d < best:
            best = d
    return best


def _q_distance(a: tuple[float, ...], b: tuple[float, ...]) -> float:
    return sqrt(sum((x - y) ** 2 for x, y in zip(a, b, strict=True)))


class CollisionChecker:
    """Two-phase broad/narrow collision checker supporting WorldState & AttachedGeometry."""

    def __init__(
        self,
        solver: HIYELXSolver,
        *,
        link_capsule_radius_m: float = 0.015,
        multi_limb: MultiLimbKinematics | None = None,
        sibling_joint_positions: Mapping[str, float] | None = None,
    ) -> None:
        self._solver = solver
        self._link_radius = link_capsule_radius_m
        self._multi_limb = multi_limb
        self._sibling_positions: dict[str, float] = (
            dict(sibling_joint_positions) if sibling_joint_positions is not None else {}
        )

    def set_sibling_joint_positions(self, positions: Mapping[str, float] | None) -> None:
        """Update held joint positions of sibling limbs used for cross-branch collision checks."""
        self._sibling_positions = dict(positions) if positions is not None else {}

    def _resolve_obstacles(
        self,
        world_state: WorldState,
        frame_tree: FrameTree | None,
    ) -> list[tuple[ObstacleGeometry, Vec3, AABB]]:
        resolved: list[tuple[ObstacleGeometry, Vec3, AABB]] = []
        for obs in world_state.obstacles:
            if frame_tree is not None and obs.frame_id != "world" and frame_tree.has_frame(
                obs.frame_id
            ):
                center = frame_tree.transform_point(obs.position, obs.frame_id, "world")
            else:
                center = obs.position
            resolved.append((obs, center, _obstacle_aabb(obs, center)))
        return resolved

    def _attached_world_center(
        self,
        att: AttachedGeometry,
        ee_world: Vec3,
    ) -> Vec3:
        ox, oy, oz = att.local_offset_xyz
        return (ee_world[0] + ox, ee_world[1] + oy, ee_world[2] + oz)

    def check_state(
        self,
        q: Sequence[float],
        world_state: WorldState,
        *,
        obstacle_margin_m: float = 0.015,
        frame_tree: FrameTree | None = None,
        sibling_joint_positions: Mapping[str, float] | None = None,
    ) -> CollisionViolation | None:
        """Return ``None`` if state ``q`` is valid & collision-free, else structured violation."""
        chain = self._solver.chain
        for val, spec in zip(q, chain.joints, strict=True):
            if not spec.limit.contains(val, tolerance=1e-6):
                return CollisionViolation(
                    body_a=spec.name,
                    body_b="joint_limit",
                    clearance_m=spec.limit.margin_rad(val),
                    position_xyz=(0.0, 0.0, 0.0),
                    detail=f"joint {spec.name!r}={val:.4f} rad violates bounds",
                )

        q_map = dict(zip(chain.joint_names, q, strict=True))
        clearance = self._solver.compute_clearance(q_map)
        if clearance.colliding:
            pair = clearance.closest_pair or ("link_a", "link_b")
            return CollisionViolation(
                body_a=pair[0],
                body_b=pair[1],
                clearance_m=clearance.min_clearance_m,
                position_xyz=(0.0, 0.0, 0.0),
                detail=(
                    f"self-collision between {pair[0]} and {pair[1]} "
                    f"({clearance.min_clearance_mm:.1f} mm)"
                ),
            )

        if self._multi_limb is not None:
            combined_q = dict(self._sibling_positions)
            if sibling_joint_positions is not None:
                combined_q.update(sibling_joint_positions)
            combined_q.update(q_map)
            tree_clearance = self._multi_limb.compute_cross_branch_clearance(
                combined_q,
                clearance_m=obstacle_margin_m,
            )
            if tree_clearance.colliding:
                pair = tree_clearance.closest_pair or ("branch_a", "branch_b")
                return CollisionViolation(
                    body_a=pair[0],
                    body_b=pair[1],
                    clearance_m=tree_clearance.min_clearance_m,
                    position_xyz=(0.0, 0.0, 0.0),
                    detail=(
                        f"cross-branch self-collision between {pair[0]} and {pair[1]} "
                        f"({tree_clearance.min_clearance_mm:.1f} mm)"
                    ),
                )

        if not world_state.obstacles:
            return None

        resolved_obs = self._resolve_obstacles(world_state, frame_tree)
        pts = self._solver.link_positions(q_map)
        ee_world = pts[-1] if pts else (0.0, 0.0, 0.0)

        # 1. Check all articulated arm links (broad-phase AABB -> narrow-phase Capsule)
        for link_idx in range(len(pts) - 1):
            a, b = pts[link_idx], pts[link_idx + 1]
            link_aabb = _segment_aabb(a, b, self._link_radius)
            link_name = (
                chain.joints[link_idx].child_link
                if link_idx < len(chain.joints)
                else f"link_{link_idx + 1}"
            )
            for obs, center, obs_aabb in resolved_obs:
                if not _aabb_overlap(link_aabb, obs_aabb, obstacle_margin_m):
                    continue
                if obs.shape == "sphere":
                    dist = _point_to_segment_distance(center, a, b) - obs.radius_m
                else:
                    dist = (
                        _segment_to_obb_distance(
                            a, b, center, obs.size_xyz_m, obs.orientation_rpy
                        )
                        - self._link_radius
                    )
                if dist < obstacle_margin_m:
                    mid = ((a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5, (a[2] + b[2]) * 0.5)
                    return CollisionViolation(
                        body_a=link_name,
                        body_b=obs.name,
                        clearance_m=dist,
                        position_xyz=mid,
                        detail=(
                            f"link {link_name!r} cleared {obs.name!r} by {dist * 1000.0:.1f} mm "
                            f"(< {obstacle_margin_m * 1000.0:.1f} mm)"
                        ),
                    )

        # 2. Check attached gripped workpieces moving with end-effector
        for att in world_state.attached_geometries:
            att_center = self._attached_world_center(att, ee_world)
            att_aabb = _segment_aabb(att_center, att_center, att.radius_m)
            for obs, center, obs_aabb in resolved_obs:
                if not _aabb_overlap(att_aabb, obs_aabb, obstacle_margin_m):
                    continue
                if obs.shape == "sphere":
                    dx = att_center[0] - center[0]
                    dy = att_center[1] - center[1]
                    dz = att_center[2] - center[2]
                    dist = sqrt(dx * dx + dy * dy + dz * dz) - obs.radius_m - att.radius_m
                else:
                    dist = (
                        _point_to_obb_distance(
                            att_center, center, obs.size_xyz_m, obs.orientation_rpy
                        )
                        - att.radius_m
                    )
                if dist < obstacle_margin_m:
                    return CollisionViolation(
                        body_a=f"attached:{att.name}",
                        body_b=obs.name,
                        clearance_m=dist,
                        position_xyz=att_center,
                        detail=(
                            f"attached payload {att.name!r} collides with {obs.name!r} "
                            f"(clearance {dist * 1000.0:.1f} mm)"
                        ),
                    )

        return None

    def is_state_valid(
        self,
        q: Sequence[float],
        world_state: WorldState,
        *,
        obstacle_margin_m: float = 0.015,
        frame_tree: FrameTree | None = None,
    ) -> bool:
        return (
            self.check_state(
                q,
                world_state,
                obstacle_margin_m=obstacle_margin_m,
                frame_tree=frame_tree,
            )
            is None
        )

    def is_segment_valid(
        self,
        q0: tuple[float, ...],
        q1: tuple[float, ...],
        world_state: WorldState,
        *,
        resolution_rad: float = 0.1,
        obstacle_margin_m: float = 0.015,
        frame_tree: FrameTree | None = None,
    ) -> bool:
        """Continuously sample joint segment q0 -> q1 to guarantee no obstacle tunneling."""
        dist = _q_distance(q0, q1)
        steps = max(1, ceil(dist / max(1e-3, resolution_rad)))
        for idx in range(1, steps + 1):
            u = idx / steps
            q = tuple(a + (b - a) * u for a, b in zip(q0, q1, strict=True))
            if not self.is_state_valid(
                q,
                world_state,
                obstacle_margin_m=obstacle_margin_m,
                frame_tree=frame_tree,
            ):
                return False
        return True

    def min_world_clearance_m(
        self,
        q: Sequence[float],
        world_state: WorldState,
        *,
        frame_tree: FrameTree | None = None,
        sibling_joint_positions: Mapping[str, float] | None = None,
    ) -> float:
        """Compute minimum Euclidean distance from arm/attachments to any WorldState obstacle."""
        q_map = dict(zip(self._solver.chain.joint_names, q, strict=True))
        best = self._solver.compute_clearance(q_map).min_clearance_m
        if self._multi_limb is not None:
            combined_q = dict(self._sibling_positions)
            if sibling_joint_positions is not None:
                combined_q.update(sibling_joint_positions)
            combined_q.update(q_map)
            best = min(
                best,
                self._multi_limb.compute_cross_branch_clearance(combined_q).min_clearance_m,
            )
        if not world_state.obstacles:
            return best
        resolved_obs = self._resolve_obstacles(world_state, frame_tree)
        pts = self._solver.link_positions(q_map)
        ee_world = pts[-1] if pts else (0.0, 0.0, 0.0)
        for link_idx in range(len(pts) - 1):
            a, b = pts[link_idx], pts[link_idx + 1]
            for obs, center, _ in resolved_obs:
                if obs.shape == "sphere":
                    dist = _point_to_segment_distance(center, a, b) - obs.radius_m
                else:
                    dist = (
                        _segment_to_obb_distance(
                            a, b, center, obs.size_xyz_m, obs.orientation_rpy
                        )
                        - self._link_radius
                    )
                if dist < best:
                    best = dist
        for att in world_state.attached_geometries:
            att_center = self._attached_world_center(att, ee_world)
            for obs, center, _ in resolved_obs:
                if obs.shape == "sphere":
                    dx = att_center[0] - center[0]
                    dy = att_center[1] - center[1]
                    dz = att_center[2] - center[2]
                    dist = sqrt(dx * dx + dy * dy + dz * dz) - obs.radius_m - att.radius_m
                else:
                    dist = (
                        _point_to_obb_distance(
                            att_center, center, obs.size_xyz_m, obs.orientation_rpy
                        )
                        - att.radius_m
                    )
                if dist < best:
                    best = dist
        return best
