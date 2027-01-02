"""Stateless world-rooted FrameTree & Frame-Aware Motion helpers for HIYELX (v1.24).

Inspired by Viam's Frame System: every component, sensor, obstacle, and attached
end-effector resolves into a single world-rooted SE(3) tree rebuilt cleanly per call
with fail-closed cycle, missing-frame, and target-attachment checks.
"""

from __future__ import annotations

from collections.abc import Iterable, Sequence
from dataclasses import dataclass, replace
from math import asin, atan2, cos, hypot, radians, sin
from typing import cast

from hiyelx.config.v2 import ComponentDefinition, ComponentFrame, FrameGeometryMm, RobotConfig
from hiyelx.kinematics.types import Pose
from hiyelx.kinematics.urdf import KinematicChain
from hiyelx.motion.contracts import (
    AttachedGeometry,
    FrameTransform,
    ObstacleGeometry,
    WorldState,
)
from hiyelx.motion.types import MotionPlanningError

Mat3 = tuple[
    tuple[float, float, float],
    tuple[float, float, float],
    tuple[float, float, float],
]

Mat4 = tuple[
    tuple[float, float, float, float],
    tuple[float, float, float, float],
    tuple[float, float, float, float],
    tuple[float, float, float, float],
]

_IDENTITY_MAT3: Mat3 = (
    (1.0, 0.0, 0.0),
    (0.0, 1.0, 0.0),
    (0.0, 0.0, 1.0),
)

_IDENTITY: Mat4 = (
    (1.0, 0.0, 0.0, 0.0),
    (0.0, 1.0, 0.0, 0.0),
    (0.0, 0.0, 1.0, 0.0),
    (0.0, 0.0, 0.0, 1.0),
)


class FrameTreeError(MotionPlanningError):
    """Raised when a FrameTree contains cycles or references an unknown/unattached frame."""


def _mat3_mul(a: Mat3, b: Mat3) -> Mat3:
    return (
        (
            a[0][0] * b[0][0] + a[0][1] * b[1][0] + a[0][2] * b[2][0],
            a[0][0] * b[0][1] + a[0][1] * b[1][1] + a[0][2] * b[2][1],
            a[0][0] * b[0][2] + a[0][1] * b[1][2] + a[0][2] * b[2][2],
        ),
        (
            a[1][0] * b[0][0] + a[1][1] * b[1][0] + a[1][2] * b[2][0],
            a[1][0] * b[0][1] + a[1][1] * b[1][1] + a[1][2] * b[2][1],
            a[1][0] * b[0][2] + a[1][1] * b[1][2] + a[1][2] * b[2][2],
        ),
        (
            a[2][0] * b[0][0] + a[2][1] * b[1][0] + a[2][2] * b[2][0],
            a[2][0] * b[0][1] + a[2][1] * b[1][1] + a[2][2] * b[2][1],
            a[2][0] * b[0][2] + a[2][1] * b[1][2] + a[2][2] * b[2][2],
        ),
    )


def orientation_vector_degrees_to_mat3(x: float, y: float, z: float, th: float) -> Mat3:
    """Convert Viam-compatible ``ov_degrees`` ``(x, y, z, th)`` into a right-handed 3x3 matrix.

    Matches ``orientationVectorDegreesToMat3`` in ``@hiyelx/kinematics-engine`` 1:1:
    aligns local +Z onto unit ``(x, y, z)`` via Rodrigues minimal rotation, then rotates
    by ``th`` degrees around local +Z.
    """
    norm = hypot(x, y, z)
    ox = x / norm if norm > 1e-9 else 0.0
    oy = y / norm if norm > 1e-9 else 0.0
    oz = z / norm if norm > 1e-9 else 1.0
    th_rad = radians(th)

    if oz >= 1.0 - 1e-8:
        align_z: Mat3 = _IDENTITY_MAT3
    elif oz <= -1.0 + 1e-8:
        align_z = (
            (1.0, 0.0, 0.0),
            (0.0, -1.0, 0.0),
            (0.0, 0.0, -1.0),
        )
    else:
        vx = -oy
        vy = ox
        k = 1.0 / (1.0 + oz)
        align_z = (
            (1.0 - k * vy * vy, k * vx * vy, vy),
            (k * vx * vy, 1.0 - k * vx * vx, -vx),
            (-vy, vx, 1.0 - k * (vx * vx + vy * vy)),
        )

    if abs(th_rad) <= 1e-9:
        return align_z
    c, s = cos(th_rad), sin(th_rad)
    rot_z: Mat3 = (
        (c, -s, 0.0),
        (s, c, 0.0),
        (0.0, 0.0, 1.0),
    )
    return _mat3_mul(align_z, rot_z)


def _mat3_to_rpy(mat: Mat3) -> tuple[float, float, float]:
    r20 = max(-1.0, min(1.0, -mat[2][0]))
    pitch = asin(r20)
    if abs(cos(pitch)) > 1e-7:
        roll = atan2(mat[2][1], mat[2][2])
        yaw = atan2(mat[1][0], mat[0][0])
    else:
        roll = 0.0
        yaw = atan2(-mat[0][1], mat[1][1])
    return (roll, pitch, yaw)


def orientation_vector_degrees_to_rpy(
    x: float,
    y: float,
    z: float,
    th: float,
) -> tuple[float, float, float]:
    """Convert ``ov_degrees`` ``(x, y, z, th)`` to ZYX Euler ``(roll, pitch, yaw)`` in radians."""
    return _mat3_to_rpy(orientation_vector_degrees_to_mat3(x, y, z, th))


def _component_frame_to_pose(frame: ComponentFrame) -> Pose:
    t = frame.translation
    ov = frame.orientation.value
    roll, pitch, yaw = orientation_vector_degrees_to_rpy(ov.x, ov.y, ov.z, ov.th)
    return Pose(
        x=round(t.x * 0.001, 6),
        y=round(t.y * 0.001, 6),
        z=round(t.z * 0.001, 6),
        roll=roll,
        pitch=pitch,
        yaw=yaw,
    )


def _pose_to_mat4(pose: Pose) -> Mat4:
    cr, sr = cos(pose.roll), sin(pose.roll)
    cp, sp = cos(pose.pitch), sin(pose.pitch)
    cy, sy = cos(pose.yaw), sin(pose.yaw)
    return (
        (cy * cp, cy * sp * sr - sy * cr, cy * sp * cr + sy * sr, pose.x),
        (sy * cp, sy * sp * sr + cy * cr, sy * sp * cr - cy * sr, pose.y),
        (-sp, cp * sr, cp * cr, pose.z),
        (0.0, 0.0, 0.0, 1.0),
    )


def _mat4_to_pose(mat: Mat4) -> Pose:
    r20 = max(-1.0, min(1.0, -mat[2][0]))
    pitch = asin(r20)
    if abs(cos(pitch)) > 1e-7:
        roll = atan2(mat[2][1], mat[2][2])
        yaw = atan2(mat[1][0], mat[0][0])
    else:
        roll = 0.0
        yaw = atan2(-mat[0][1], mat[1][1])
    return Pose(x=mat[0][3], y=mat[1][3], z=mat[2][3], roll=roll, pitch=pitch, yaw=yaw)


def _mat4_mul(a: Mat4, b: Mat4) -> Mat4:
    return (
        (
            a[0][0] * b[0][0] + a[0][1] * b[1][0] + a[0][2] * b[2][0] + a[0][3] * b[3][0],
            a[0][0] * b[0][1] + a[0][1] * b[1][1] + a[0][2] * b[2][1] + a[0][3] * b[3][1],
            a[0][0] * b[0][2] + a[0][1] * b[1][2] + a[0][2] * b[2][2] + a[0][3] * b[3][2],
            a[0][0] * b[0][3] + a[0][1] * b[1][3] + a[0][2] * b[2][3] + a[0][3] * b[3][3],
        ),
        (
            a[1][0] * b[0][0] + a[1][1] * b[1][0] + a[1][2] * b[2][0] + a[1][3] * b[3][0],
            a[1][0] * b[0][1] + a[1][1] * b[1][1] + a[1][2] * b[2][1] + a[1][3] * b[3][1],
            a[1][0] * b[0][2] + a[1][1] * b[1][2] + a[1][2] * b[2][2] + a[1][3] * b[3][2],
            a[1][0] * b[0][3] + a[1][1] * b[1][3] + a[1][2] * b[2][3] + a[1][3] * b[3][3],
        ),
        (
            a[2][0] * b[0][0] + a[2][1] * b[1][0] + a[2][2] * b[2][0] + a[2][3] * b[3][0],
            a[2][0] * b[0][1] + a[2][1] * b[1][1] + a[2][2] * b[2][1] + a[2][3] * b[3][1],
            a[2][0] * b[0][2] + a[2][1] * b[1][2] + a[2][2] * b[2][2] + a[2][3] * b[3][2],
            a[2][0] * b[0][3] + a[2][1] * b[1][3] + a[2][2] * b[2][3] + a[2][3] * b[3][3],
        ),
        (0.0, 0.0, 0.0, 1.0),
    )


def _mat4_inv_rigid(m: Mat4) -> Mat4:
    """Invert a rigid SE(3) homogeneous matrix [R, t; 0, 1] -> [R^T, -R^T t; 0, 1]."""
    tx, ty, tz = m[0][3], m[1][3], m[2][3]
    ix = -(m[0][0] * tx + m[1][0] * ty + m[2][0] * tz)
    iy = -(m[0][1] * tx + m[1][1] * ty + m[2][1] * tz)
    iz = -(m[0][2] * tx + m[1][2] * ty + m[2][2] * tz)
    return (
        (m[0][0], m[1][0], m[2][0], ix),
        (m[0][1], m[1][1], m[2][1], iy),
        (m[0][2], m[1][2], m[2][2], iz),
        (0.0, 0.0, 0.0, 1.0),
    )


class FrameTree:
    """Immutable world-rooted coordinate tree with cycle checking and SE(3) transforms."""

    def __init__(
        self,
        transforms: Iterable[FrameTransform] = (),
        *,
        root_frame: str = "world",
    ) -> None:
        self._root = root_frame
        self._parents: dict[str, tuple[str, Mat4]] = {}
        for tr in transforms:
            if tr.child_frame == self._root:
                raise FrameTreeError(f"root frame {self._root!r} cannot have a parent")
            if tr.child_frame in self._parents:
                raise FrameTreeError(f"duplicate frame registration for {tr.child_frame!r}")
            self._parents[tr.child_frame] = (tr.parent_frame, _pose_to_mat4(tr.pose))
        self._world_mats: dict[str, Mat4] = {self._root: _IDENTITY}
        self._validate_and_resolve_all()

    @property
    def root_frame(self) -> str:
        return self._root

    @property
    def frame_ids(self) -> tuple[str, ...]:
        return tuple(sorted(self._world_mats.keys()))

    def _validate_and_resolve_all(self) -> None:
        for frame in self._parents:
            self._resolve_world_mat(frame, visiting=set())

    def _resolve_world_mat(self, frame: str, *, visiting: set[str]) -> Mat4:
        cached = self._world_mats.get(frame)
        if cached is not None:
            return cached
        if frame in visiting:
            raise FrameTreeError(f"cyclic frame reference detected at {frame!r}")
        parent_entry = self._parents.get(frame)
        if parent_entry is None:
            raise FrameTreeError(f"unknown frame {frame!r} (not rooted in {self._root!r})")
        parent_name, local_mat = parent_entry
        visiting.add(frame)
        parent_world = self._resolve_world_mat(parent_name, visiting=visiting)
        visiting.remove(frame)
        world_mat = _mat4_mul(parent_world, local_mat)
        self._world_mats[frame] = world_mat
        return world_mat

    def has_frame(self, frame_id: str) -> bool:
        return frame_id in self._world_mats

    def parent_of(self, frame_id: str) -> str | None:
        entry = self._parents.get(frame_id)
        return entry[0] if entry is not None else None

    def world_pose(self, frame_id: str) -> Pose:
        mat = self._world_mats.get(frame_id)
        if mat is None:
            raise FrameTreeError(f"unknown frame {frame_id!r}")
        return _mat4_to_pose(mat)

    def transform_pose(self, pose: Pose, source_frame: str, target_frame: str) -> Pose:
        """Transform ``pose`` expressed in ``source_frame`` into ``target_frame``."""
        src_mat = self._world_mats.get(source_frame)
        if src_mat is None:
            raise FrameTreeError(f"unknown source frame {source_frame!r}")
        dst_mat = self._world_mats.get(target_frame)
        if dst_mat is None:
            raise FrameTreeError(f"unknown target frame {target_frame!r}")
        world_pose_mat = _mat4_mul(src_mat, _pose_to_mat4(pose))
        rel_mat = _mat4_mul(_mat4_inv_rigid(dst_mat), world_pose_mat)
        return _mat4_to_pose(rel_mat)

    def transform_point(
        self,
        point_xyz: tuple[float, float, float],
        source_frame: str,
        target_frame: str,
    ) -> tuple[float, float, float]:
        pose = self.transform_pose(
            Pose(x=point_xyz[0], y=point_xyz[1], z=point_xyz[2]),
            source_frame,
            target_frame,
        )
        return (pose.x, pose.y, pose.z)

    def with_world_state(self, world_state: WorldState) -> FrameTree:
        """Return a fresh immutable tree augmented with per-request WorldState transforms."""
        combined: list[FrameTransform] = [
            FrameTransform(
                parent_frame=parent,
                child_frame=child,
                pose=_mat4_to_pose(mat),
            )
            for child, (parent, mat) in self._parents.items()
        ]
        existing = set(self._parents.keys())
        for tr in world_state.transforms:
            if tr.child_frame in existing:
                combined = [c for c in combined if c.child_frame != tr.child_frame]
            combined.append(tr)
            existing.add(tr.child_frame)
        return FrameTree(combined, root_frame=self._root)

    @classmethod
    def from_robot_config(
        cls,
        config: RobotConfig,
        *,
        base_pose: Pose | None = None,
    ) -> FrameTree:
        """Build a FrameTree directly from a validated ``config/v2`` RobotConfig topology.

        Honors first-class ``comp.frame`` (``parent``, ``translation`` mm, ``ov_degrees``)
        when authored, falling back cleanly to ``depends_on`` + ``frame_offset_xyz`` for
        legacy configurations.
        """
        transforms: list[FrameTransform] = [
            FrameTransform(
                parent_frame="world",
                child_frame="base_link",
                pose=base_pose or Pose(0.0, 0.0, 0.0),
            )
        ]
        known_ids = {str(comp.id) for comp in config.components}
        for comp in config.components:
            comp_id = str(comp.id)
            if comp.frame is not None:
                parent = comp.frame.parent
                pose = _component_frame_to_pose(comp.frame)
            else:
                parent = next(
                    (str(dep) for dep in comp.depends_on if str(dep) in known_ids),
                    "base_link",
                )
                offset: object = comp.settings.get("frame_offset_xyz")
                pose = Pose(0.0, 0.0, 0.0)
                if isinstance(offset, (list, tuple)):
                    raw_items = cast(Sequence[object], offset)
                    coords = [
                        float(item)
                        for item in raw_items
                        if isinstance(item, (int, float)) and not isinstance(item, bool)
                    ]
                    if len(coords) == 3:
                        pose = Pose(x=coords[0], y=coords[1], z=coords[2])
            transforms.append(
                FrameTransform(parent_frame=parent, child_frame=comp_id, pose=pose)
            )
        return cls(transforms, root_frame="world")


def _is_primary_arm_component(comp: ComponentDefinition) -> bool:
    return comp.category.value == "actuator" and (
        comp.model == "sim.arm" or comp.model.startswith("arm.")
    )


def _is_wheel_component_frame(comp: ComponentDefinition) -> bool:
    lower = comp.id.value.lower()
    return (
        "wheel" in lower
        or "traction" in lower
        or "drive_motor" in lower
        or (comp.model == "sim.bldc" and ("left" in lower or "right" in lower))
    )


def _discrete_joint_components(config: RobotConfig) -> tuple[ComponentDefinition, ...]:
    return tuple(
        c
        for c in config.components
        if c.category.value == "actuator"
        and not _is_wheel_component_frame(c)
        and (
            c.model in {"sim.servo", "sim.bldc", "mock.motor"}
            or c.model.startswith("motor.dynamixel")
        )
    )


def _find_primary_arm(config: RobotConfig) -> ComponentDefinition | None:
    integrated = next((c for c in config.components if _is_primary_arm_component(c)), None)
    if integrated is not None:
        return integrated
    discrete = _discrete_joint_components(config)
    if len(discrete) >= 2:
        return discrete[-1]
    return None


def _has_mobile_base(config: RobotConfig) -> bool:
    wheel_count = sum(1 for c in config.components if _is_wheel_component_frame(c))
    if wheel_count >= 2:
        return True
    design_ref = (config.robot.design_ref or "").lower()
    return any(tok in design_ref for tok in ("hera-m6", "lagari-r2", "nike-r2", "rover-diff"))


def _is_robot_rig_component(
    comp: ComponentDefinition,
    config: RobotConfig,
    comp_by_id: dict[str, ComponentDefinition] | None = None,
) -> bool:
    if _is_primary_arm_component(comp) or _is_wheel_component_frame(comp):
        return True
    discrete_ids = {c.id.value for c in _discrete_joint_components(config)}
    if comp.id.value in discrete_ids:
        return True
    if _has_mobile_base(config):
        lower = comp.id.value.lower()
        if (
            comp.model in {"sim.imu", "sim.range_sensor"}
            or comp.category.value in {"spatial", "feedback"}
            or any(tok in lower for tok in ("chassis", "base_imu", "encoder", "lidar", "wheel"))
        ):
            return True
        if comp_by_id is not None and comp.frame is not None:
            cur = comp.frame.parent
            visited: set[str] = {comp.id.value}
            while cur and cur != "world" and cur not in visited:
                visited.add(cur)
                parent_comp = comp_by_id.get(cur)
                if parent_comp is None:
                    break
                if _is_robot_rig_component(parent_comp, config, None):
                    return True
                cur = parent_comp.frame.parent if parent_comp.frame is not None else "world"
    return False


def _ancestor_chain_to_arm(
    comp_id: str,
    comp_by_id: dict[str, ComponentDefinition],
    arm_id: str | None,
) -> tuple[str, ...] | None:
    """Return ordered chain ``[arm_id, ..., comp_id]`` if attached to the arm tip, else None."""
    if arm_id is None:
        return None
    if comp_id == arm_id:
        return (arm_id,)
    chain: list[str] = []
    cur: str = comp_id
    visited: set[str] = set()
    while cur != "world":
        if cur in visited:
            return None
        visited.add(cur)
        chain.append(cur)
        if cur == arm_id:
            chain.reverse()
            return tuple(chain)
        comp = comp_by_id.get(cur)
        if comp is None or comp.frame is None:
            return None
        cur = comp.frame.parent
    return None


def _geometry_bounding_radius_m(geom: FrameGeometryMm | None) -> float:
    if geom is None:
        return 0.0
    if geom.type == "sphere" and geom.r is not None:
        return round(geom.r * 0.001, 6)
    if geom.type == "box" and geom.x is not None and geom.y is not None and geom.z is not None:
        return round(0.5 * max(geom.x, geom.y, geom.z) * 0.001, 6)
    if geom.type == "capsule" and geom.r is not None and geom.length_mm is not None:
        return round(max(geom.r, 0.5 * geom.length_mm) * 0.001, 6)
    return 0.0


@dataclass(frozen=True, slots=True)
class ResolvedFrameTarget:
    """Frame-adjusted kinematic chain targeting a specific resource frame in the Frame Tree."""

    target_frame: str
    arm_component_id: str | None
    chain: KinematicChain
    tool_offset_from_flange_xyz: tuple[float, float, float]
    attached_geometry_radius_m: float
    parent_chain: tuple[str, ...]


def list_controllable_target_frames(config: RobotConfig) -> tuple[str, ...]:
    """Return all frame IDs mounted on the articulated arm tip chain (flange + attachments)."""
    comp_by_id = {c.id.value: c for c in config.components}
    primary_arm = _find_primary_arm(config)
    if primary_arm is None:
        return ("tool0",)
    arm_id = primary_arm.id.value
    result: list[str] = [arm_id if _is_primary_arm_component(primary_arm) else "tool0"]
    for comp in config.components:
        cid = comp.id.value
        if cid == arm_id:
            continue
        if _ancestor_chain_to_arm(cid, comp_by_id, arm_id) is not None:
            result.append(cid)
    return tuple(result)


def resolve_target_frame_chain(
    config: RobotConfig,
    base_chain: KinematicChain,
    target_frame: str | None = None,
) -> ResolvedFrameTarget:
    """Return a frame-adjusted ``KinematicChain`` solving FK/IK directly for ``target_frame``.

    - Composes all ``frame.translation`` (mm -> m) and ``frame.orientation`` transforms from
      the arm flange (``tool0``) down to ``target_frame`` (e.g. ``gripper-1`` at ``z=+196 mm``).
    - Applies the primary arm's own world-space ``frame.translation`` offset to joint 0 when
      non-zero so world-frame IK targets remain exact even when the arm sits on a pedestal.
    - Fails closed with ``FrameTreeError`` if ``target_frame`` is unknown or static (not mounted
      on the active articulated arm).
    """
    comp_by_id = {c.id.value: c for c in config.components}
    primary_arm = _find_primary_arm(config)
    arm_id = primary_arm.id.value if primary_arm is not None else None
    tree = FrameTree.from_robot_config(config)

    # Apply integrated primary arm's world base offset onto joint 0 if mounted away from (0, 0, 0).
    # Discrete-joint chains already compose their ancestor chassis/pedestal offset into joint 0.
    adjusted_joints = base_chain.joints
    if (
        primary_arm is not None
        and _is_primary_arm_component(primary_arm)
        and primary_arm.frame is not None
        and adjusted_joints
    ):
        arm_world = tree.world_pose(primary_arm.id.value)
        if abs(arm_world.x) > 1e-6 or abs(arm_world.y) > 1e-6 or abs(arm_world.z) > 1e-6:
            j0 = adjusted_joints[0]
            ox, oy, oz = j0.origin_xyz
            shifted_j0 = replace(
                j0,
                origin_xyz=(
                    round(ox + arm_world.x, 6),
                    round(oy + arm_world.y, 6),
                    round(oz + arm_world.z, 6),
                ),
            )
            adjusted_joints = (shifted_j0, *adjusted_joints[1:])

    cleaned_target = target_frame.strip() if isinstance(target_frame, str) else ""
    if not cleaned_target or cleaned_target in {"tool0", "ee_link", arm_id}:
        resolved_name = arm_id if cleaned_target == arm_id and arm_id is not None else "tool0"
        chain = replace(base_chain, joints=adjusted_joints)
        return ResolvedFrameTarget(
            target_frame=resolved_name,
            arm_component_id=arm_id,
            chain=chain,
            tool_offset_from_flange_xyz=(0.0, 0.0, 0.0),
            attached_geometry_radius_m=0.0,
            parent_chain=(arm_id,) if arm_id is not None else ("tool0",),
        )

    if cleaned_target not in comp_by_id:
        raise FrameTreeError(f"unknown target frame {cleaned_target!r}")

    ancestor_chain = _ancestor_chain_to_arm(cleaned_target, comp_by_id, arm_id)
    if ancestor_chain is None:
        raise FrameTreeError(
            f"target frame {cleaned_target!r} is not attached to the articulated arm"
        )

    # Compose local SE(3) transforms from the arm flange down through every child frame.
    flange_to_target: Mat4 = _IDENTITY
    attached_radius_m = 0.0
    for step_id in ancestor_chain[1:]:
        step_comp = comp_by_id[step_id]
        if step_comp.frame is not None:
            flange_to_target = _mat4_mul(
                flange_to_target,
                _pose_to_mat4(_component_frame_to_pose(step_comp.frame)),
            )
            attached_radius_m = max(
                attached_radius_m,
                _geometry_bounding_radius_m(step_comp.frame.geometry),
            )

    bx, by, bz = base_chain.tool_offset_xyz
    composed_mat = _mat4_mul(_pose_to_mat4(Pose(x=bx, y=by, z=bz)), flange_to_target)
    composed_tool_offset = (
        round(composed_mat[0][3], 6),
        round(composed_mat[1][3], 6),
        round(composed_mat[2][3], 6),
    )
    offset_from_flange = (
        round(flange_to_target[0][3], 6),
        round(flange_to_target[1][3], 6),
        round(flange_to_target[2][3], 6),
    )

    frame_chain = replace(
        base_chain,
        joints=adjusted_joints,
        end_effector_link=cleaned_target,
        tool_offset_xyz=composed_tool_offset,
    )
    return ResolvedFrameTarget(
        target_frame=cleaned_target,
        arm_component_id=arm_id,
        chain=frame_chain,
        tool_offset_from_flange_xyz=offset_from_flange,
        attached_geometry_radius_m=attached_radius_m,
        parent_chain=ancestor_chain,
    )


def extract_frame_obstacles(
    config: RobotConfig,
    *,
    frame_tree: FrameTree | None = None,
) -> tuple[ObstacleGeometry, ...]:
    """Convert static world-attached component ``frame.geometry`` entries into obstacles.

    Articulated arms and components mounted on the arm tip are excluded so the robot never
    treats its own attached gripper as a static environment obstacle.
    """
    tree = frame_tree or FrameTree.from_robot_config(config)
    comp_by_id = {c.id.value: c for c in config.components}
    primary_arm = _find_primary_arm(config)
    arm_id = primary_arm.id.value if primary_arm is not None else None

    obstacles: list[ObstacleGeometry] = []
    for comp in config.components:
        if comp.frame is None or comp.frame.geometry is None:
            continue
        cid = comp.id.value
        if (
            cid == arm_id
            or _ancestor_chain_to_arm(cid, comp_by_id, arm_id) is not None
            or _is_robot_rig_component(comp, config, comp_by_id)
        ):
            continue
        geom = comp.frame.geometry
        world_pose = tree.world_pose(cid)
        pos = (round(world_pose.x, 6), round(world_pose.y, 6), round(world_pose.z, 6))
        rpy = (world_pose.roll, world_pose.pitch, world_pose.yaw)

        if geom.type == "box" and geom.x is not None and geom.y is not None and geom.z is not None:
            sx = round(geom.x * 0.001, 6)
            sy = round(geom.y * 0.001, 6)
            sz = round(geom.z * 0.001, 6)
            obstacles.append(
                ObstacleGeometry(
                    name=f"frame:{cid}",
                    shape="box",
                    position=pos,
                    radius_m=max(0.005, round(0.5 * max(sx, sy, sz), 6)),
                    size_xyz_m=(sx, sy, sz),
                    orientation_rpy=rpy,
                    frame_id="world",
                )
            )
        elif geom.type == "sphere" and geom.r is not None:
            r_m = max(0.005, round(geom.r * 0.001, 6))
            obstacles.append(
                ObstacleGeometry(
                    name=f"frame:{cid}",
                    shape="sphere",
                    position=pos,
                    radius_m=r_m,
                    frame_id="world",
                )
            )
        elif geom.type == "capsule" and geom.r is not None and geom.length_mm is not None:
            r_m = max(0.005, round(geom.r * 0.001, 6))
            l_m = max(0.005, round(geom.length_mm * 0.001, 6))
            obstacles.append(
                ObstacleGeometry(
                    name=f"frame:{cid}",
                    shape="box",
                    position=pos,
                    radius_m=max(r_m, round(0.5 * l_m, 6)),
                    size_xyz_m=(round(r_m * 2.0, 6), round(r_m * 2.0, 6), l_m),
                    orientation_rpy=rpy,
                    frame_id="world",
                )
            )
    return tuple(obstacles)


def extract_attached_frame_geometries(
    config: RobotConfig,
    *,
    target_frame: str | None = None,
) -> tuple[AttachedGeometry, ...]:
    """Convert arm-tip-attached ``frame.geometry`` entries into ``WorldState.attached`` payloads.

    Expresses each attached volume's offset relative to the active ``target_frame`` (default
    flange ``tool0``) so ``CollisionChecker`` never double-counts the target frame offset.
    """
    comp_by_id = {c.id.value: c for c in config.components}
    primary_arm = _find_primary_arm(config)
    arm_id = primary_arm.id.value if primary_arm is not None else None
    if arm_id is None:
        return ()

    target_offset = (0.0, 0.0, 0.0)
    cleaned_target = target_frame.strip() if isinstance(target_frame, str) else ""
    if cleaned_target and cleaned_target not in {"tool0", "ee_link", arm_id}:
        target_chain = _ancestor_chain_to_arm(cleaned_target, comp_by_id, arm_id)
        if target_chain is not None:
            t_mat = _IDENTITY
            for step_id in target_chain[1:]:
                step_frame = comp_by_id[step_id].frame
                if step_frame is not None:
                    t_mat = _mat4_mul(t_mat, _pose_to_mat4(_component_frame_to_pose(step_frame)))
            target_offset = (t_mat[0][3], t_mat[1][3], t_mat[2][3])

    attached: list[AttachedGeometry] = []
    for comp in config.components:
        if comp.frame is None or comp.frame.geometry is None:
            continue
        cid = comp.id.value
        if cid == arm_id:
            continue
        chain = _ancestor_chain_to_arm(cid, comp_by_id, arm_id)
        if chain is None:
            continue
        radius = _geometry_bounding_radius_m(comp.frame.geometry)
        if radius <= 0.0:
            continue
        mat = _IDENTITY
        for step_id in chain[1:]:
            step_frame = comp_by_id[step_id].frame
            if step_frame is not None:
                mat = _mat4_mul(mat, _pose_to_mat4(_component_frame_to_pose(step_frame)))
        attached.append(
            AttachedGeometry(
                name=f"frame:{cid}",
                parent_frame="ee_link",
                local_offset_xyz=(
                    round(mat[0][3] - target_offset[0], 6),
                    round(mat[1][3] - target_offset[1], 6),
                    round(mat[2][3] - target_offset[2], 6),
                ),
                radius_m=max(0.005, radius),
                mass_kg=0.25,
            )
        )
    return tuple(attached)
