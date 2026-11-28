"""Immutable, JSON-serializable contracts for HIYELX 6-stage motion planning.

Implements Viam-inspired stateless ``WorldState`` (per-request obstacles + attached
payloads) paired with HIYELX's deterministic, SHA-256 signed ``MotionPlanSnapshot``
for two-phase plan -> preview -> execute safety.
"""

from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass
from math import isfinite
from typing import Literal

from hiyelx.kinematics.types import JointTarget, Pose
from hiyelx.motion.types import (
    MotionAnalysisReport,
    MotionLimitViolationError,
    Trajectory,
    WorkspaceObstacle,
)

ObstacleShape = Literal["sphere", "box"]
MotionActionKind = Literal["move", "approach", "grasp", "release", "retract", "dwell"]
PipelineStageName = Literal[
    "frame_world_state",
    "constrained_ik",
    "hybrid_cspace",
    "shortcut_chomp",
    "time_parameterization",
    "preflight_gate",
]


@dataclass(frozen=True, slots=True)
class ObstacleGeometry:
    """World-frame collision geometry (sphere or oriented box) for per-request WorldState."""

    name: str
    shape: ObstacleShape
    position: tuple[float, float, float]
    radius_m: float = 0.05
    size_xyz_m: tuple[float, float, float] = (0.1, 0.1, 0.1)
    orientation_rpy: tuple[float, float, float] = (0.0, 0.0, 0.0)
    frame_id: str = "world"

    def __post_init__(self) -> None:
        if not self.name.strip():
            raise MotionLimitViolationError("obstacle name must not be blank")
        if len(self.position) != 3 or not all(isfinite(v) for v in self.position):
            raise MotionLimitViolationError("obstacle position must have 3 finite coordinates")
        if len(self.orientation_rpy) != 3 or not all(isfinite(v) for v in self.orientation_rpy):
            raise MotionLimitViolationError(
                "obstacle orientation_rpy must have 3 finite angles (rad)"
            )
        if not self.frame_id.strip():
            raise MotionLimitViolationError("obstacle frame_id must not be blank")
        if self.shape == "sphere":
            if not isfinite(self.radius_m) or self.radius_m <= 0.0:
                raise MotionLimitViolationError("sphere obstacle radius_m must be positive")
        elif self.shape == "box":
            if len(self.size_xyz_m) != 3 or any(
                not isfinite(v) or v <= 0.0 for v in self.size_xyz_m
            ):
                raise MotionLimitViolationError("box obstacle size_xyz_m must be 3 positive floats")
        else:
            raise MotionLimitViolationError(f"unsupported obstacle shape {self.shape!r}")

    @classmethod
    def from_workspace_obstacle(cls, obstacle: WorkspaceObstacle) -> ObstacleGeometry:
        return cls(
            name=obstacle.name,
            shape="sphere",
            position=obstacle.position,
            radius_m=obstacle.radius_m,
            frame_id="world",
        )

    def to_dict(self) -> dict[str, object]:
        return {
            "name": self.name,
            "shape": self.shape,
            "position": list(self.position),
            "radius_m": self.radius_m,
            "size_xyz_m": list(self.size_xyz_m),
            "orientation_rpy": list(self.orientation_rpy),
            "frame_id": self.frame_id,
        }


@dataclass(frozen=True, slots=True)
class AttachedGeometry:
    """Workpiece attached to the end-effector (or another robot frame) during motion."""

    name: str
    parent_frame: str = "ee_link"
    local_offset_xyz: tuple[float, float, float] = (0.0, 0.0, -0.04)
    radius_m: float = 0.025
    mass_kg: float = 0.2

    def __post_init__(self) -> None:
        if not self.name.strip():
            raise MotionLimitViolationError("attached geometry name must not be blank")
        if not self.parent_frame.strip():
            raise MotionLimitViolationError("attached geometry parent_frame must not be blank")
        if len(self.local_offset_xyz) != 3 or not all(isfinite(v) for v in self.local_offset_xyz):
            raise MotionLimitViolationError("local_offset_xyz must be 3 finite coordinates")
        if not isfinite(self.radius_m) or self.radius_m <= 0.0:
            raise MotionLimitViolationError("attached geometry radius_m must be positive")
        if not isfinite(self.mass_kg) or self.mass_kg < 0.0:
            raise MotionLimitViolationError("attached geometry mass_kg must be non-negative")

    def to_dict(self) -> dict[str, object]:
        return {
            "name": self.name,
            "parent_frame": self.parent_frame,
            "local_offset_xyz": list(self.local_offset_xyz),
            "radius_m": self.radius_m,
            "mass_kg": self.mass_kg,
        }


@dataclass(frozen=True, slots=True)
class FrameTransform:
    """Static or per-request SE(3) transform between parent and child frames."""

    parent_frame: str
    child_frame: str
    pose: Pose

    def __post_init__(self) -> None:
        if not self.parent_frame.strip() or not self.child_frame.strip():
            raise MotionLimitViolationError("frame names must not be blank")
        if self.parent_frame == self.child_frame:
            raise MotionLimitViolationError(
                f"frame {self.child_frame!r} cannot be its own parent"
            )

    def to_dict(self) -> dict[str, object]:
        return {
            "parent_frame": self.parent_frame,
            "child_frame": self.child_frame,
            "pose": {
                "x": self.pose.x,
                "y": self.pose.y,
                "z": self.pose.z,
                "roll": self.pose.roll,
                "pitch": self.pose.pitch,
                "yaw": self.pose.yaw,
            },
        }


@dataclass(frozen=True, slots=True)
class WorldState:
    """Stateless per-request world snapshot (Viam-inspired, discarded after planning).

    Dynamic obstacles and gripped workpieces are supplied per planning request so stale
    costmap state never leaks across calls, while ``digest_sha256()`` produces an
    auditable summary suitable for ``history.sqlite3`` replay records.
    """

    obstacles: tuple[ObstacleGeometry, ...] = ()
    attached_geometries: tuple[AttachedGeometry, ...] = ()
    transforms: tuple[FrameTransform, ...] = ()

    @classmethod
    def from_workspace_obstacles(
        cls,
        obstacles: tuple[WorkspaceObstacle, ...] | list[WorkspaceObstacle],
        *,
        attached_geometries: tuple[AttachedGeometry, ...] = (),
        transforms: tuple[FrameTransform, ...] = (),
    ) -> WorldState:
        return cls(
            obstacles=tuple(ObstacleGeometry.from_workspace_obstacle(obs) for obs in obstacles),
            attached_geometries=attached_geometries,
            transforms=transforms,
        )

    def to_dict(self) -> dict[str, object]:
        return {
            "obstacles": [obs.to_dict() for obs in self.obstacles],
            "attached_geometries": [att.to_dict() for att in self.attached_geometries],
            "transforms": [tr.to_dict() for tr in self.transforms],
        }

    def digest_sha256(self) -> str:
        payload = json.dumps(self.to_dict(), sort_keys=True, separators=(",", ":")).encode("utf-8")
        return hashlib.sha256(payload).hexdigest()


@dataclass(frozen=True, slots=True)
class MotionConstraints:
    """Planning constraints enforced across IK, C-Space search, smoothing, and TOPP-RA."""

    linear_constraint: bool = False
    orientation_tolerance_rad: float | None = None
    max_speed_scale: float = 0.8
    max_acceleration_scale: float = 0.85
    max_jerk_scale: float = 0.85
    max_torque_scale: float = 0.9
    obstacle_margin_m: float = 0.015
    linear_speed_m_s: float = 0.25
    seed: int = 42
    timeout_s: float = 2.0
    max_rrt_iterations: int = 400
    enable_chomp_smoothing: bool = True

    def __post_init__(self) -> None:
        for name, val in (
            ("max_speed_scale", self.max_speed_scale),
            ("max_acceleration_scale", self.max_acceleration_scale),
            ("max_jerk_scale", self.max_jerk_scale),
            ("max_torque_scale", self.max_torque_scale),
        ):
            if not isfinite(val) or val <= 0.0 or val > 1.0:
                raise MotionLimitViolationError(f"{name} must be within (0.0, 1.0]")
        if not isfinite(self.obstacle_margin_m) or self.obstacle_margin_m < 0.0:
            raise MotionLimitViolationError("obstacle_margin_m must be finite and non-negative")
        if not isfinite(self.linear_speed_m_s) or self.linear_speed_m_s <= 0.0:
            raise MotionLimitViolationError("linear_speed_m_s must be positive")
        if not isfinite(self.timeout_s) or self.timeout_s <= 0.0:
            raise MotionLimitViolationError("timeout_s must be positive")
        if self.max_rrt_iterations < 1:
            raise MotionLimitViolationError("max_rrt_iterations must be >= 1")
        if self.orientation_tolerance_rad is not None and (
            not isfinite(self.orientation_tolerance_rad) or self.orientation_tolerance_rad <= 0.0
        ):
            raise MotionLimitViolationError("orientation_tolerance_rad must be positive")


@dataclass(frozen=True, slots=True)
class MotionStepSpec:
    """Single step in a multi-stage industrial manipulation sequence (Move/Grasp/Release/Dwell)."""

    name: str
    target: JointTarget | Pose
    action: MotionActionKind = "move"
    linear_constraint: bool = False
    dwell_s: float = 0.0
    blend_radius_m: float = 0.0
    speed_scale: float = 1.0
    attach_geometry: AttachedGeometry | None = None
    detach_name: str | None = None

    def __post_init__(self) -> None:
        if not self.name.strip():
            raise MotionLimitViolationError("motion step name must not be blank")
        if not isfinite(self.dwell_s) or self.dwell_s < 0.0:
            raise MotionLimitViolationError("motion step dwell_s must be non-negative")
        if not isfinite(self.blend_radius_m) or self.blend_radius_m < 0.0:
            raise MotionLimitViolationError("motion step blend_radius_m must be non-negative")
        if not isfinite(self.speed_scale) or self.speed_scale <= 0.0 or self.speed_scale > 1.0:
            raise MotionLimitViolationError("motion step speed_scale must be within (0.0, 1.0]")


@dataclass(frozen=True, slots=True)
class CollisionViolation:
    """Structured collision report suitable for Studio 3D red highlighting & fault logs."""

    body_a: str
    body_b: str
    clearance_m: float
    position_xyz: tuple[float, float, float]
    detail: str

    def to_dict(self) -> dict[str, object]:
        return {
            "body_a": self.body_a,
            "body_b": self.body_b,
            "clearance_m": self.clearance_m,
            "position_xyz": list(self.position_xyz),
            "detail": self.detail,
        }


@dataclass(frozen=True, slots=True)
class PhasePlaneSample:
    """One sample along the TOPP-RA path parameter s in [0, 1]."""

    s: float
    s_dot_optimal: float
    s_dot_limit: float
    s_dot_baseline: float

    def to_dict(self) -> dict[str, float]:
        return {
            "s": self.s,
            "s_dot_optimal": self.s_dot_optimal,
            "s_dot_limit": self.s_dot_limit,
            "s_dot_baseline": self.s_dot_baseline,
        }


@dataclass(frozen=True, slots=True)
class StageDiagnostic:
    """Execution telemetry for one stage in HIYELX's 6-stage motion pipeline."""

    stage: PipelineStageName
    status: Literal["pass", "warn", "fail", "skipped"]
    duration_ms: float
    summary: str

    def to_dict(self) -> dict[str, object]:
        return {
            "stage": self.stage,
            "status": self.status,
            "duration_ms": self.duration_ms,
            "summary": self.summary,
        }


@dataclass(frozen=True, slots=True)
class PlanningDiagnostics:
    """Aggregate 6-stage pipeline diagnostics for Studio observability and audit logs."""

    planner_algorithm: str
    parameterizer: str
    seed: int
    rrt_nodes_explored: int
    raw_waypoint_count: int
    smoothed_waypoint_count: int
    chomp_iterations: int
    time_savings_pct: float
    total_planning_ms: float
    stages: tuple[StageDiagnostic, ...]
    phase_plane: tuple[PhasePlaneSample, ...] = ()

    def to_dict(self) -> dict[str, object]:
        return {
            "planner_algorithm": self.planner_algorithm,
            "parameterizer": self.parameterizer,
            "seed": self.seed,
            "rrt_nodes_explored": self.rrt_nodes_explored,
            "raw_waypoint_count": self.raw_waypoint_count,
            "smoothed_waypoint_count": self.smoothed_waypoint_count,
            "chomp_iterations": self.chomp_iterations,
            "time_savings_pct": self.time_savings_pct,
            "total_planning_ms": self.total_planning_ms,
            "stages": [s.to_dict() for s in self.stages],
            "phase_plane": [p.to_dict() for p in self.phase_plane],
        }


@dataclass(frozen=True, slots=True)
class MotionPlanSnapshot:
    """Immutable, SHA-256 signed motion plan produced by ``HiyelxMotionService.plan_move()``.

    Separates planning from actuation: can be inspected in HIYELX Studio 3D, persisted to
    ``history.sqlite3``, and executed safely only if signature verification and Pre-Flight
    gates pass.
    """

    plan_id: str
    robot_id: str
    created_at_utc: str
    seed: int
    world_state_digest: str
    trajectory: Trajectory
    report: MotionAnalysisReport
    diagnostics: PlanningDiagnostics
    signature_sha256: str

    def compute_expected_signature(self) -> str:
        canonical = {
            "plan_id": self.plan_id,
            "robot_id": self.robot_id,
            "seed": self.seed,
            "world_state_digest": self.world_state_digest,
            "joint_names": list(self.trajectory.joint_names),
            "dt_s": self.trajectory.dt_s,
            "duration_s": self.trajectory.duration_s,
            "point_count": len(self.trajectory.points),
            "first_q": list(self.trajectory.points[0].positions) if self.trajectory.points else [],
            "last_q": list(self.trajectory.points[-1].positions) if self.trajectory.points else [],
            "passed": self.report.passed,
        }
        raw = json.dumps(canonical, sort_keys=True, separators=(",", ":")).encode("utf-8")
        return hashlib.sha256(raw).hexdigest()

    def verify_signature(self) -> bool:
        return self.signature_sha256 == self.compute_expected_signature()

    def to_dict(self) -> dict[str, object]:
        return {
            "plan_id": self.plan_id,
            "robot_id": self.robot_id,
            "created_at_utc": self.created_at_utc,
            "seed": self.seed,
            "world_state_digest": self.world_state_digest,
            "signature_sha256": self.signature_sha256,
            "passed": self.report.passed,
            "status": self.report.status,
            "trajectory": self.trajectory.to_dict(),
            "diagnostics": self.diagnostics.to_dict(),
            "gates": [
                {
                    "name": g.name,
                    "status": g.status,
                    "metric": g.metric,
                    "threshold": g.threshold,
                    "detail": g.detail,
                }
                for g in self.report.gates
            ],
        }
