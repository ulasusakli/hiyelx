"""Simulation-only sensor presets for HIYELX v1.0."""

from __future__ import annotations

from math import isfinite, pi
from threading import RLock
from typing import TYPE_CHECKING

from hiyelx.core.capabilities import ComponentCapability
from hiyelx.core.component import Component
from hiyelx.core.types import ComponentCategory
from hiyelx.presets.sim.actuators import SimPresetError, SimPresetLimitError
from hiyelx.resources import (
    DEFAULT_OPERATION_DEADLINES,
    OperationDeadlinePolicy,
    ResourceIdentity,
)

if TYPE_CHECKING:
    from hiyelx.config.v2.models import ComponentDefinition


def _as_finite_float(settings: dict[str, object], key: str, default: float) -> float:
    raw = settings.get(key, default)
    if isinstance(raw, bool) or not isinstance(raw, (int, float)):
        raise SimPresetError(f"setting {key!r} must be a finite number")
    value = float(raw)
    if not isfinite(value):
        raise SimPresetError(f"setting {key!r} must be finite")
    return value


def _as_positive_int(settings: dict[str, object], key: str, default: int) -> int:
    raw = settings.get(key, default)
    if isinstance(raw, bool) or not isinstance(raw, int) or raw <= 0:
        raise SimPresetError(f"setting {key!r} must be a positive integer")
    return raw


class SimIMU(Component):
    """Deterministic simulated 9-DOF IMU sensor preset."""

    def __init__(
        self,
        identity: ResourceIdentity,
        *,
        sample_rate_hz: float = 100.0,
        deadline_policy: OperationDeadlinePolicy = DEFAULT_OPERATION_DEADLINES,
    ) -> None:
        if not isfinite(sample_rate_hz) or sample_rate_hz <= 0.0:
            raise SimPresetError("sample_rate_hz must be positive")
        super().__init__(
            identity,
            category=ComponentCategory.SPATIAL,
            capabilities=(
                ComponentCapability.HAS_ORIENTATION_QUATERNION,
                ComponentCapability.HAS_ANGULAR_VELOCITY_3D,
                ComponentCapability.HAS_LINEAR_ACCELERATION_3D,
            ),
            deadline_policy=deadline_policy,
        )
        self._sample_rate_hz = sample_rate_hz
        self._lock = RLock()
        self._orientation = (0.0, 0.0, 0.0, 1.0)
        self._angular_velocity = (0.0, 0.0, 0.0)
        self._linear_acceleration = (0.0, 0.0, 9.81)

    @property
    def sample_rate_hz(self) -> float:
        return self._sample_rate_hz

    @property
    def orientation(self) -> tuple[float, float, float, float]:
        with self._lock:
            return self._orientation

    @property
    def angular_velocity(self) -> tuple[float, float, float]:
        with self._lock:
            return self._angular_velocity

    @property
    def linear_acceleration(self) -> tuple[float, float, float]:
        with self._lock:
            return self._linear_acceleration

    def set_reading(
        self,
        *,
        orientation: tuple[float, float, float, float] | None = None,
        angular_velocity: tuple[float, float, float] | None = None,
        linear_acceleration: tuple[float, float, float] | None = None,
    ) -> None:
        """Update simulated IMU measurements with finite-value checks."""
        if orientation is not None and not all(isfinite(v) for v in orientation):
            raise SimPresetLimitError("orientation quaternion must contain finite values")
        if angular_velocity is not None and not all(isfinite(v) for v in angular_velocity):
            raise SimPresetLimitError("angular_velocity must contain finite values")
        if linear_acceleration is not None and not all(isfinite(v) for v in linear_acceleration):
            raise SimPresetLimitError("linear_acceleration must contain finite values")
        with self._lock:
            if orientation is not None:
                self._orientation = orientation
            if angular_velocity is not None:
                self._angular_velocity = angular_velocity
            if linear_acceleration is not None:
                self._linear_acceleration = linear_acceleration


class SimEncoder(Component):
    """Deterministic simulated rotary encoder feedback preset."""

    def __init__(
        self,
        identity: ResourceIdentity,
        *,
        resolution_cpr: int = 4096,
        deadline_policy: OperationDeadlinePolicy = DEFAULT_OPERATION_DEADLINES,
    ) -> None:
        if resolution_cpr <= 0:
            raise SimPresetError("resolution_cpr must be positive")
        super().__init__(
            identity,
            category=ComponentCategory.FEEDBACK,
            capabilities=(
                ComponentCapability.HAS_ENCODER_TICKS,
                ComponentCapability.HAS_ANGULAR_POSITION,
                ComponentCapability.HAS_ANGULAR_VELOCITY,
            ),
            deadline_policy=deadline_policy,
        )
        self._resolution_cpr = resolution_cpr
        self._lock = RLock()
        self._ticks = 0
        self._angular_velocity_rad_s = 0.0

    @property
    def resolution_cpr(self) -> int:
        return self._resolution_cpr

    @property
    def ticks(self) -> int:
        with self._lock:
            return self._ticks

    @property
    def position_radians(self) -> float:
        with self._lock:
            return (self._ticks / self._resolution_cpr) * (2.0 * pi)

    @property
    def angular_velocity_rad_s(self) -> float:
        with self._lock:
            return self._angular_velocity_rad_s

    def set_state(self, *, ticks: int, angular_velocity_rad_s: float = 0.0) -> None:
        if not isfinite(angular_velocity_rad_s):
            raise SimPresetLimitError("angular_velocity_rad_s must be finite")
        with self._lock:
            self._ticks = ticks
            self._angular_velocity_rad_s = angular_velocity_rad_s


class SimRangeSensor(Component):
    """Deterministic simulated ultrasonic / ToF / LiDAR 1D range sensor preset."""

    def __init__(
        self,
        identity: ResourceIdentity,
        *,
        min_range_m: float = 0.02,
        max_range_m: float = 4.0,
        fov_deg: float = 15.0,
        deadline_policy: OperationDeadlinePolicy = DEFAULT_OPERATION_DEADLINES,
    ) -> None:
        if not isfinite(min_range_m) or min_range_m < 0.0:
            raise SimPresetError("min_range_m must be non-negative")
        if not isfinite(max_range_m) or max_range_m <= min_range_m:
            raise SimPresetError("max_range_m must be strictly greater than min_range_m")
        if not isfinite(fov_deg) or fov_deg <= 0.0 or fov_deg > 360.0:
            raise SimPresetError("fov_deg must be within (0, 360]")
        super().__init__(
            identity,
            category=ComponentCategory.SPATIAL,
            capabilities=(ComponentCapability.HAS_RANGE_METERS,),
            deadline_policy=deadline_policy,
        )
        self._min_range_m = min_range_m
        self._max_range_m = max_range_m
        self._fov_deg = fov_deg
        self._lock = RLock()
        self._range_m = max_range_m

    @property
    def min_range_m(self) -> float:
        return self._min_range_m

    @property
    def max_range_m(self) -> float:
        return self._max_range_m

    @property
    def fov_deg(self) -> float:
        return self._fov_deg

    @property
    def range_meters(self) -> float:
        with self._lock:
            return self._range_m

    def set_range_meters(self, distance_m: float) -> None:
        if not isfinite(distance_m) or not (self._min_range_m <= distance_m <= self._max_range_m):
            raise SimPresetLimitError(
                f"range {distance_m} m outside [{self._min_range_m}, {self._max_range_m}]"
            )
        with self._lock:
            self._range_m = distance_m


def create_sim_imu(definition: ComponentDefinition) -> SimIMU:
    """Factory creating a SimIMU from a validated ComponentDefinition."""
    rate = _as_finite_float(definition.settings, "sample_rate_hz", 100.0)
    return SimIMU(definition.id, sample_rate_hz=rate)


def create_sim_encoder(definition: ComponentDefinition) -> SimEncoder:
    """Factory creating a SimEncoder from a validated ComponentDefinition."""
    cpr = _as_positive_int(definition.settings, "resolution_cpr", 4096)
    return SimEncoder(definition.id, resolution_cpr=cpr)


def create_sim_range_sensor(definition: ComponentDefinition) -> SimRangeSensor:
    """Factory creating a SimRangeSensor from a validated ComponentDefinition."""
    min_m = _as_finite_float(definition.settings, "min_range_m", 0.02)
    max_m = _as_finite_float(definition.settings, "max_range_m", 4.0)
    fov = _as_finite_float(definition.settings, "fov_deg", 15.0)
    return SimRangeSensor(definition.id, min_range_m=min_m, max_range_m=max_m, fov_deg=fov)
