"""Vendor-neutral HAL v2 ``Gripper`` contract supporting linear aperture and revolute jaws."""

from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass
from math import isfinite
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


class GripperError(Exception):
    """Base class for typed gripper contract errors."""


class InvalidGripperCommandError(GripperError):
    """Raised when a ``GripperCommand`` has invalid aperture, angle, or force."""


class InvalidGripperStateError(GripperError):
    """Raised when a ``GripperState`` contains non-finite or out-of-domain values."""


class GripperUnavailableError(GripperError):
    """Raised when a gripper command is issued outside ``RUNNING``."""

    def __init__(self, identity: ResourceIdentity, lifecycle_state: LifecycleState) -> None:
        self.identity = identity
        self.lifecycle_state = lifecycle_state
        super().__init__(
            f"gripper {identity!s} cannot accept commands while {lifecycle_state.value}"
        )


@dataclass(frozen=True, slots=True)
class GripperCommand:
    """Immutable SI gripper command (meters aperture and/or radians jaw angle)."""

    aperture_m: float | None = None
    position_rad: float | None = None
    max_force_n: float | None = None

    def __post_init__(self) -> None:
        if self.aperture_m is None and self.position_rad is None:
            raise InvalidGripperCommandError(
                "gripper command requires aperture_m or position_rad"
            )
        if self.aperture_m is not None and (not isfinite(self.aperture_m) or self.aperture_m < 0.0):
            raise InvalidGripperCommandError("gripper aperture_m must be finite and >= 0.0")
        if self.position_rad is not None and not isfinite(self.position_rad):
            raise InvalidGripperCommandError("gripper position_rad must be finite")
        if self.max_force_n is not None and (
            not isfinite(self.max_force_n) or self.max_force_n <= 0.0
        ):
            raise InvalidGripperCommandError("gripper max_force_n must be finite and > 0.0")

    @classmethod
    def aperture(cls, aperture_m: float, *, max_force_n: float | None = None) -> GripperCommand:
        """Build a parallel-finger aperture command in meters."""
        return cls(aperture_m=aperture_m, max_force_n=max_force_n)

    @classmethod
    def jaw_angle(cls, position_rad: float, *, max_force_n: float | None = None) -> GripperCommand:
        """Build a revolute-jaw angle command in radians (e.g. SO-101 jaw)."""
        return cls(position_rad=position_rad, max_force_n=max_force_n)


@dataclass(frozen=True, slots=True)
class GripperState:
    """Immutable SI gripper telemetry snapshot."""

    aperture_m: float
    position_rad: float | None = None
    force_n: float | None = None
    is_grasping: bool = False
    timestamp_monotonic_s: float | None = None

    def __post_init__(self) -> None:
        if not isfinite(self.aperture_m) or self.aperture_m < 0.0:
            raise InvalidGripperStateError("gripper aperture_m must be finite and >= 0.0")
        if self.position_rad is not None and not isfinite(self.position_rad):
            raise InvalidGripperStateError("gripper position_rad must be finite")
        if self.force_n is not None and not isfinite(self.force_n):
            raise InvalidGripperStateError("gripper force_n must be finite")
        if self.timestamp_monotonic_s is not None and not isfinite(self.timestamp_monotonic_s):
            raise InvalidGripperStateError("gripper timestamp_monotonic_s must be finite")


class Gripper(Component, ABC):
    """Application-level end-effector gripper abstraction."""

    def __init__(
        self,
        identity: ResourceIdentity,
        *,
        min_aperture_m: float = 0.0,
        max_aperture_m: float = 0.08,
        capabilities: tuple[ComponentCapability, ...] | None = None,
        deadline_policy: OperationDeadlinePolicy = DEFAULT_OPERATION_DEADLINES,
    ) -> None:
        if (
            not isfinite(min_aperture_m)
            or not isfinite(max_aperture_m)
            or min_aperture_m < 0.0
            or max_aperture_m <= min_aperture_m
        ):
            raise InvalidGripperCommandError(
                "gripper aperture bounds must satisfy 0.0 <= min_aperture_m < max_aperture_m"
            )
        resolved_caps = (
            capabilities
            if capabilities is not None
            else (
                ComponentCapability.CAN_SET_APERTURE,
                ComponentCapability.CAN_SET_POSITION,
                ComponentCapability.HAS_ANGULAR_POSITION,
            )
        )
        super().__init__(
            identity,
            category=ComponentCategory.ACTUATOR,
            capabilities=resolved_caps,
            deadline_policy=deadline_policy,
        )
        self._min_aperture_m = float(min_aperture_m)
        self._max_aperture_m = float(max_aperture_m)

    @property
    @final
    def min_aperture_m(self) -> float:
        return self._min_aperture_m

    @property
    @final
    def max_aperture_m(self) -> float:
        return self._max_aperture_m

    async def safe_stop(self) -> None:
        """Hold current gripper pose safely when RUNNING."""
        if self.state is LifecycleState.RUNNING:
            await self._safe_hold()

    @final
    async def apply_command(self, command: GripperCommand) -> None:
        """Apply a validated gripper command while RUNNING."""
        self._require_running()
        try:
            await await_with_deadline(
                self._apply_command(command),
                identity=self.identity,
                operation_name="gripper_command",
                timeout_seconds=self.deadline_policy.motor_command_seconds,
                lifecycle_state=self.state,
            )
        except Exception as error:
            self._record_reliability_failure(error, ResourceOperation.COMPONENT_COMMAND)
            raise

    @final
    async def open(self, *, max_force_n: float | None = None) -> None:
        """Command the gripper to its configured maximum aperture."""
        await self.apply_command(
            GripperCommand.aperture(self._max_aperture_m, max_force_n=max_force_n)
        )

    @final
    async def close(self, *, max_force_n: float | None = None) -> None:
        """Command the gripper to its configured minimum aperture."""
        await self.apply_command(
            GripperCommand.aperture(self._min_aperture_m, max_force_n=max_force_n)
        )

    @final
    async def read_state(self) -> GripperState:
        """Read the latest SI gripper telemetry snapshot."""
        try:
            return await await_with_deadline(
                self._read_state(),
                identity=self.identity,
                operation_name="gripper_state_read",
                timeout_seconds=self.deadline_policy.motor_state_read_seconds,
                lifecycle_state=self.state,
            )
        except Exception as error:
            self._record_reliability_failure(error, ResourceOperation.COMPONENT_STATE_READ)
            raise

    async def _safe_hold(self) -> None:
        """Default safe-stop behavior: maintain current position without dropping a grasped load."""

    @abstractmethod
    async def _apply_command(self, command: GripperCommand) -> None:
        """Apply a validated gripper command in a concrete backend."""

    @abstractmethod
    async def _read_state(self) -> GripperState:
        """Read gripper state from a concrete backend."""

    @final
    def _require_running(self) -> None:
        if self.state is not LifecycleState.RUNNING:
            raise GripperUnavailableError(self.identity, self.state)
