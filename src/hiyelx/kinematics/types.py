"""Shared branded kinematics data types and typed errors for HIYELX v1.0 Pro."""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from math import isfinite, sqrt
from typing import Literal


class KinematicsError(Exception):
    """Base error for HIYELX kinematics operations."""


class InvalidKinematicsInputError(KinematicsError, ValueError):
    """Raised when a pose, joint configuration, or limit definition is invalid."""


class URDFParseError(KinematicsError, ValueError):
    """Raised when a URDF model cannot be parsed into a valid kinematic chain."""


class JointLimitViolationError(KinematicsError, ValueError):
    """Raised when a joint target violates explicit configured limits."""


class SelfCollisionError(KinematicsError):
    """Raised when a robot configuration produces a detected self-collision."""


class UnreachablePoseError(KinematicsError):
    """Raised when IK cannot converge to a requested Cartesian pose within tolerance."""


@dataclass(frozen=True, slots=True)
class Pose:
    """Immutable 6-DOF Cartesian pose (meters and ZYX Euler radians)."""

    x: float
    y: float
    z: float
    roll: float = 0.0
    pitch: float = 0.0
    yaw: float = 0.0

    def __post_init__(self) -> None:
        values = (
            ("x", self.x),
            ("y", self.y),
            ("z", self.z),
            ("roll", self.roll),
            ("pitch", self.pitch),
            ("yaw", self.yaw),
        )
        for name, value in values:
            if not isfinite(value):
                raise InvalidKinematicsInputError(f"pose.{name} must be finite")

    @property
    def position(self) -> tuple[float, float, float]:
        """Return (x, y, z) position in meters."""
        return (self.x, self.y, self.z)

    @property
    def orientation_rpy(self) -> tuple[float, float, float]:
        """Return (roll, pitch, yaw) orientation in radians."""
        return (self.roll, self.pitch, self.yaw)

    def distance_to(self, other: Pose) -> float:
        """Return Euclidean positional distance to ``other`` in meters."""
        dx = self.x - other.x
        dy = self.y - other.y
        dz = self.z - other.z
        return sqrt(dx * dx + dy * dy + dz * dz)

    def to_dict(self) -> dict[str, float]:
        return {
            "x": self.x,
            "y": self.y,
            "z": self.z,
            "roll": self.roll,
            "pitch": self.pitch,
            "yaw": self.yaw,
        }


@dataclass(frozen=True, slots=True)
class JointLimit:
    """Explicit safety, kinematic, and jerk envelope for one actuated joint."""

    lower_rad: float
    upper_rad: float
    max_velocity_rad_s: float = 3.1416
    max_acceleration_rad_s2: float = 6.2832
    max_effort_nm: float = 2.0
    max_jerk_rad_s3: float = 25.0

    def __post_init__(self) -> None:
        if not (isfinite(self.lower_rad) and isfinite(self.upper_rad)):
            raise InvalidKinematicsInputError("joint angle limits must be finite")
        if self.lower_rad >= self.upper_rad:
            raise InvalidKinematicsInputError("lower_rad must be strictly less than upper_rad")
        if not isfinite(self.max_velocity_rad_s) or self.max_velocity_rad_s <= 0.0:
            raise InvalidKinematicsInputError("max_velocity_rad_s must be positive")
        if not isfinite(self.max_acceleration_rad_s2) or self.max_acceleration_rad_s2 <= 0.0:
            raise InvalidKinematicsInputError("max_acceleration_rad_s2 must be positive")
        if not isfinite(self.max_effort_nm) or self.max_effort_nm <= 0.0:
            raise InvalidKinematicsInputError("max_effort_nm must be positive")
        if not isfinite(self.max_jerk_rad_s3) or self.max_jerk_rad_s3 <= 0.0:
            raise InvalidKinematicsInputError("max_jerk_rad_s3 must be positive")

    def contains(self, position_rad: float, *, tolerance: float = 1e-9) -> bool:
        return (self.lower_rad - tolerance) <= position_rad <= (self.upper_rad + tolerance)

    def clamp(self, position_rad: float) -> float:
        if position_rad < self.lower_rad:
            return self.lower_rad
        if position_rad > self.upper_rad:
            return self.upper_rad
        return position_rad

    def margin_rad(self, position_rad: float) -> float:
        """Return distance to the nearest joint limit (negative if outside bounds)."""
        return min(position_rad - self.lower_rad, self.upper_rad - position_rad)


@dataclass(frozen=True, slots=True)
class JointSpec:
    """Single actuated joint along a kinematic chain."""

    name: str
    parent_link: str
    child_link: str
    origin_xyz: tuple[float, float, float]
    origin_rpy: tuple[float, float, float]
    axis_xyz: tuple[float, float, float]
    limit: JointLimit
    joint_type: Literal["revolute", "continuous"] = "revolute"

    def __post_init__(self) -> None:
        if not self.name.strip():
            raise InvalidKinematicsInputError("joint name must not be blank")
        for field_name, vec in (
            ("origin_xyz", self.origin_xyz),
            ("origin_rpy", self.origin_rpy),
            ("axis_xyz", self.axis_xyz),
        ):
            if not all(isfinite(v) for v in vec):
                raise InvalidKinematicsInputError(
                    f"joint {self.name!r} {field_name} must be finite"
                )
        axis_norm = sqrt(
            self.axis_xyz[0] ** 2 + self.axis_xyz[1] ** 2 + self.axis_xyz[2] ** 2
        )
        if axis_norm <= 1e-12:
            raise InvalidKinematicsInputError(
                f"joint {self.name!r} axis_xyz must be a non-zero vector"
            )


@dataclass(frozen=True, slots=True)
class JointTarget:
    """Immutable named joint-angle target in radians."""

    positions: tuple[tuple[str, float], ...]

    def __init__(self, positions: Mapping[str, float] | tuple[tuple[str, float], ...]) -> None:
        items = tuple(positions.items()) if isinstance(positions, Mapping) else tuple(positions)
        seen: set[str] = set()
        normalized: list[tuple[str, float]] = []
        for name, raw_value in items:
            if not name.strip():
                raise InvalidKinematicsInputError("joint name must not be blank")
            if name in seen:
                raise InvalidKinematicsInputError(f"duplicate joint target {name!r}")
            value = float(raw_value)
            if not isfinite(value):
                raise InvalidKinematicsInputError(f"joint {name!r} position must be finite")
            seen.add(name)
            normalized.append((name, value))
        object.__setattr__(self, "positions", tuple(normalized))

    def as_dict(self) -> dict[str, float]:
        return dict(self.positions)


@dataclass(frozen=True, slots=True)
class ClearanceReport:
    """Minimum link-to-link separation and self-collision breakdown."""

    min_clearance_m: float
    closest_pair: tuple[str, str] | None
    colliding: bool

    @property
    def min_clearance_mm(self) -> float:
        return self.min_clearance_m * 1000.0


@dataclass(frozen=True, slots=True)
class KinematicsAnalysis:
    """Full manipulability, singularity, clearance, and limit-margin snapshot for a pose."""

    pose: Pose
    manipulability: float
    condition_number: float
    near_singularity: bool
    clearance: ClearanceReport
    min_limit_margin_rad: float
    joint_limit_ratios: tuple[tuple[str, float], ...]


@dataclass(frozen=True, slots=True)
class ReachabilityReport:
    """Structured reachability, manipulability, and self-collision assessment."""

    reachable: bool
    distance_from_base_m: float
    max_reach_m: float
    position_error_m: float
    self_collision: bool
    min_limit_margin_rad: float
    manipulability: float = 0.0
    condition_number: float = 0.0
    min_clearance_m: float = 0.0
    reason: str | None = None


@dataclass(frozen=True, slots=True)
class IKResult:
    """Result of a 3-DOF or full 6-DOF SE(3) inverse kinematics solve via HIYELX Solver."""

    converged: bool
    joint_target: JointTarget
    achieved_pose: Pose
    position_error_m: float
    orientation_error_rad: float
    iterations: int
    solve_time_ms: float
    self_collision: bool
    reachable: bool
    backend_name: str
    manipulability: float = 0.0
    condition_number: float = 0.0
    min_clearance_m: float = 0.0
    reason: str | None = None
