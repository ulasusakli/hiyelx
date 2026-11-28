"""Stateless world-rooted FrameTree for HIYELX Motion Planning (Stage 1).

Inspired by Viam's Frame System: every component, sensor, obstacle, and attached
workpiece resolves into a single world-rooted SE(3) tree rebuilt cleanly per call with
fail-closed cycle and missing-frame checks.
"""

from __future__ import annotations

from collections.abc import Iterable, Sequence
from math import asin, atan2, cos, sin
from typing import cast

from hiyelx.config.v2 import RobotConfig
from hiyelx.kinematics.types import Pose
from hiyelx.motion.contracts import FrameTransform, WorldState
from hiyelx.motion.types import MotionPlanningError

Mat4 = tuple[
    tuple[float, float, float, float],
    tuple[float, float, float, float],
    tuple[float, float, float, float],
    tuple[float, float, float, float],
]

_IDENTITY: Mat4 = (
    (1.0, 0.0, 0.0, 0.0),
    (0.0, 1.0, 0.0, 0.0),
    (0.0, 0.0, 1.0, 0.0),
    (0.0, 0.0, 0.0, 1.0),
)


class FrameTreeError(MotionPlanningError):
    """Raised when a FrameTree contains cycles or references an unknown frame."""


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
        """Build a FrameTree directly from a validated ``config/v2`` RobotConfig topology."""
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
            parent = next(
                (str(dep) for dep in comp.depends_on if str(dep) in known_ids),
                "base_link",
            )
            offset: object = comp.settings.get("frame_offset_xyz")
            pose = Pose(0.0, 0.0, 0.0)
            if isinstance(offset, (list, tuple)):
                raw_items = cast(Sequence[object], offset)
                coords = [float(item) for item in raw_items if isinstance(item, (int, float))]
                if len(coords) == 3:
                    pose = Pose(x=coords[0], y=coords[1], z=coords[2])
            transforms.append(
                FrameTransform(parent_frame=parent, child_frame=comp_id, pose=pose)
            )
        return cls(transforms, root_frame="world")
