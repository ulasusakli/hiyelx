"""Shared motion planning and pre-flight analysis data types for HIYELX v1.0 Pro."""

from __future__ import annotations

from dataclasses import dataclass
from math import isfinite
from typing import Literal

MotionProfile = Literal["smooth", "trapezoidal", "s_curve", "toppra"]
GateStatus = Literal["pass", "warn", "fail"]


class MotionPlanningError(Exception):
    """Base error for HIYELX motion planning failures."""


class MotionLimitViolationError(MotionPlanningError, ValueError):
    """Raised when waypoints or planner constraints violate joint/torque/speed/jerk limits."""


class MotionCollisionError(MotionPlanningError):
    """Raised when a planned trajectory would enter a self-collision state."""


@dataclass(frozen=True, slots=True)
class WorkspaceObstacle:
    """Spherical collision volume inside the robot workspace for RRT-Connect avoidance."""

    name: str
    position: tuple[float, float, float]
    radius_m: float

    def __post_init__(self) -> None:
        if not self.name.strip():
            raise MotionLimitViolationError("obstacle name must not be blank")
        if len(self.position) != 3 or not all(isfinite(v) for v in self.position):
            raise MotionLimitViolationError("obstacle position must be 3 finite coordinates")
        if not isfinite(self.radius_m) or self.radius_m <= 0.0:
            raise MotionLimitViolationError("obstacle radius_m must be finite and positive")


@dataclass(frozen=True, slots=True)
class TrajectoryPoint:
    """One deterministic 50 Hz (20 ms default) trajectory sample across all joints."""

    time_s: float
    positions: tuple[float, ...]
    velocities: tuple[float, ...]
    accelerations: tuple[float, ...]
    jerks: tuple[float, ...]
    estimated_torques_nm: tuple[float, ...]
    manipulability: float = 0.0
    condition_number: float = 1.0
    min_clearance_m: float = 0.0

    def __post_init__(self) -> None:
        if not isfinite(self.time_s) or self.time_s < 0.0:
            raise MotionLimitViolationError("time_s must be finite and non-negative")
        expected = len(self.positions)
        for field_name, vec in (
            ("positions", self.positions),
            ("velocities", self.velocities),
            ("accelerations", self.accelerations),
            ("jerks", self.jerks),
            ("estimated_torques_nm", self.estimated_torques_nm),
        ):
            if len(vec) != expected:
                raise MotionLimitViolationError(
                    f"trajectory point {field_name} length mismatch ({len(vec)} != {expected})"
                )
            if not all(isfinite(v) for v in vec):
                raise MotionLimitViolationError(f"trajectory point {field_name} must be finite")


@dataclass(frozen=True, slots=True)
class Trajectory:
    """Immutable time-parameterized trajectory ready for Studio preview or Runtime execution."""

    joint_names: tuple[str, ...]
    dt_s: float
    profile: MotionProfile
    points: tuple[TrajectoryPoint, ...]
    duration_s: float
    max_velocity_rad_s: float
    max_acceleration_rad_s2: float
    max_jerk_rad_s3: float
    max_torque_nm: float
    space: Literal["joint", "cartesian"] = "joint"

    @property
    def sample_rate_hz(self) -> float:
        return 1.0 / self.dt_s

    def sample(self, time_s: float) -> TrajectoryPoint:
        """Return the nearest deterministic sample at ``time_s`` (clamped to trajectory span)."""
        if not self.points:
            raise MotionPlanningError("trajectory contains no points")
        if time_s <= 0.0:
            return self.points[0]
        if time_s >= self.duration_s:
            return self.points[-1]
        index = min(len(self.points) - 1, max(0, round(time_s / self.dt_s)))
        return self.points[index]

    def to_dict(self) -> dict[str, object]:
        return {
            "joint_names": list(self.joint_names),
            "dt_s": self.dt_s,
            "sample_rate_hz": self.sample_rate_hz,
            "profile": self.profile,
            "space": self.space,
            "duration_s": self.duration_s,
            "max_velocity_rad_s": self.max_velocity_rad_s,
            "max_acceleration_rad_s2": self.max_acceleration_rad_s2,
            "max_jerk_rad_s3": self.max_jerk_rad_s3,
            "max_torque_nm": self.max_torque_nm,
            "point_count": len(self.points),
            "points": [
                {
                    "time_s": pt.time_s,
                    "positions": list(pt.positions),
                    "velocities": list(pt.velocities),
                    "accelerations": list(pt.accelerations),
                    "jerks": list(pt.jerks),
                    "estimated_torques_nm": list(pt.estimated_torques_nm),
                    "manipulability": pt.manipulability,
                    "condition_number": pt.condition_number,
                    "min_clearance_m": pt.min_clearance_m,
                }
                for pt in self.points
            ],
        }


@dataclass(frozen=True, slots=True)
class PreFlightGate:
    """Single deterministic verification gate inside a pre-flight motion report."""

    name: str
    status: GateStatus
    metric: str
    threshold: str
    detail: str


@dataclass(frozen=True, slots=True)
class JointUsageSummary:
    """Per-joint utilization percentages and minimum margin across an entire trajectory."""

    joint_name: str
    max_velocity_ratio: float
    max_acceleration_ratio: float
    max_jerk_ratio: float
    max_torque_ratio: float
    min_limit_margin_rad: float


@dataclass(frozen=True, slots=True)
class MotionAnalysisReport:
    """Comprehensive pre-flight verification report computed before executing a trajectory."""

    passed: bool
    status: GateStatus
    duration_s: float
    frame_count: int
    sample_rate_hz: float
    min_manipulability: float
    max_condition_number: float
    worst_singularity_time_s: float
    min_clearance_m: float
    closest_link_pair: tuple[str, str] | None
    peak_velocity_ratio: float
    peak_acceleration_ratio: float
    peak_jerk_ratio: float
    peak_torque_ratio: float
    joint_summaries: tuple[JointUsageSummary, ...]
    gates: tuple[PreFlightGate, ...]

    @property
    def min_clearance_mm(self) -> float:
        return self.min_clearance_m * 1000.0
