"""Vendor-neutral HAL v2 ``Imu`` contract in SI units."""

from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass
from math import isfinite, sqrt
from typing import final

from hiyelx.core import Component, ComponentCapability, ComponentCategory
from hiyelx.resources import (
    DEFAULT_OPERATION_DEADLINES,
    LifecycleState,
    OperationDeadlinePolicy,
    ResourceIdentity,
    ResourceOperation,
)
from hiyelx.resources.reliability import await_with_deadline


class ImuError(Exception):
    """Base class for typed IMU contract errors."""


class InvalidImuReadingError(ImuError):
    """Raised when an ``ImuReading`` contains non-finite values or degenerate orientation."""


class ImuUnavailableError(ImuError):
    """Raised when an IMU sample is requested outside ``RUNNING``."""

    def __init__(self, identity: ResourceIdentity, lifecycle_state: LifecycleState) -> None:
        self.identity = identity
        self.lifecycle_state = lifecycle_state
        super().__init__(
            f"imu {identity!s} cannot read samples while {lifecycle_state.value}"
        )


@dataclass(frozen=True, slots=True)
class ImuReading:
    """Immutable 6-DOF / 9-DOF IMU sample in SI units."""

    linear_acceleration_m_s2: tuple[float, float, float]
    angular_velocity_rad_s: tuple[float, float, float]
    orientation_wxyz: tuple[float, float, float, float] | None = None
    temperature_c: float | None = None
    timestamp_monotonic_s: float | None = None

    def __post_init__(self) -> None:
        if any(not isfinite(v) for v in self.linear_acceleration_m_s2):
            raise InvalidImuReadingError("imu linear_acceleration_m_s2 must be finite")
        if any(not isfinite(v) for v in self.angular_velocity_rad_s):
            raise InvalidImuReadingError("imu angular_velocity_rad_s must be finite")
        if self.orientation_wxyz is not None:
            if any(not isfinite(v) for v in self.orientation_wxyz):
                raise InvalidImuReadingError("imu orientation_wxyz must be finite")
            norm = sqrt(sum(v * v for v in self.orientation_wxyz))
            if norm <= 1e-9:
                raise InvalidImuReadingError("imu orientation_wxyz must have non-zero norm")
        if self.temperature_c is not None and not isfinite(self.temperature_c):
            raise InvalidImuReadingError("imu temperature_c must be finite")
        if self.timestamp_monotonic_s is not None and not isfinite(self.timestamp_monotonic_s):
            raise InvalidImuReadingError("imu timestamp_monotonic_s must be finite")


class Imu(Component, ABC):
    """Application-level inertial measurement unit abstraction."""

    def __init__(
        self,
        identity: ResourceIdentity,
        *,
        has_orientation: bool = True,
        capabilities: tuple[ComponentCapability, ...] | None = None,
        deadline_policy: OperationDeadlinePolicy = DEFAULT_OPERATION_DEADLINES,
    ) -> None:
        if capabilities is not None:
            resolved_caps = capabilities
        elif has_orientation:
            resolved_caps = (
                ComponentCapability.HAS_ORIENTATION_QUATERNION,
                ComponentCapability.HAS_ANGULAR_VELOCITY_3D,
                ComponentCapability.HAS_LINEAR_ACCELERATION_3D,
            )
        else:
            resolved_caps = (
                ComponentCapability.HAS_ANGULAR_VELOCITY_3D,
                ComponentCapability.HAS_LINEAR_ACCELERATION_3D,
            )
        super().__init__(
            identity,
            category=ComponentCategory.SPATIAL,
            capabilities=resolved_caps,
            deadline_policy=deadline_policy,
        )

    @final
    async def read_imu(self) -> ImuReading:
        """Read one validated SI ``ImuReading`` while RUNNING."""
        self._require_running()
        try:
            return await await_with_deadline(
                self._read_imu(),
                identity=self.identity,
                operation_name="imu_read",
                timeout_seconds=self.deadline_policy.transport_operation_seconds,
                lifecycle_state=self.state,
            )
        except Exception as error:
            self._record_reliability_failure(error, ResourceOperation.COMPONENT_STATE_READ)
            raise

    @abstractmethod
    async def _read_imu(self) -> ImuReading:
        """Read one inertial sample from a concrete sensor or simulation backend."""

    @final
    def _require_running(self) -> None:
        if self.state is not LifecycleState.RUNNING:
            raise ImuUnavailableError(self.identity, self.state)
