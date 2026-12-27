"""Vendor-neutral HAL v2 motor contract (velocity, position, torque, impedance).

All physical quantities are expressed strictly in SI units:
- angular position: radians (``rad``)
- angular velocity: radians per second (``rad/s``)
- torque: Newton-meters (``Nm``)
- impedance gains: ``kp`` (``Nm/rad``), ``kd`` (``Nm*s/rad``)

Motor commands are accepted only while the resource lifecycle state is ``RUNNING``.
The latest motor state remains inspectable in every lifecycle state so callers can
verify initialization and shutdown outcomes.
"""

from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass
from math import isfinite
from typing import Literal, final

from hiyelx.core import Component, ComponentCapability, ComponentCategory
from hiyelx.resources import (
    DEFAULT_OPERATION_DEADLINES,
    LifecycleState,
    OperationDeadlinePolicy,
    ResourceIdentity,
    ResourceOperation,
)
from hiyelx.resources.reliability import await_with_deadline

MotorControlMode = Literal["velocity", "position", "torque", "impedance"]
_VALID_MOTOR_MODES = frozenset({"velocity", "position", "torque", "impedance"})


class MotorError(Exception):
    """Base class for typed motor contract errors."""


class InvalidMotorCommandError(MotorError):
    """Raised when a motor command contains an invalid or unsupported value."""

    def __init__(
        self,
        angular_velocity_radians_per_second: float,
        *,
        field: str = "angular_velocity_radians_per_second",
        message: str | None = None,
    ) -> None:
        self.angular_velocity_radians_per_second = angular_velocity_radians_per_second
        self.field = field
        super().__init__(message or "motor angular velocity must be finite")


class InvalidMotorStateError(MotorError):
    """Raised when a motor state contains an invalid value."""

    def __init__(self, field: str, value: float, *, message: str | None = None) -> None:
        self.field = field
        self.value = value
        super().__init__(message or f"motor state {field} must be finite")


class MotorUnavailableError(MotorError):
    """Raised when a motor command is issued outside RUNNING."""

    def __init__(
        self,
        identity: ResourceIdentity,
        lifecycle_state: LifecycleState,
    ) -> None:
        self.identity = identity
        self.lifecycle_state = lifecycle_state
        super().__init__(
            f"motor {identity!s} cannot accept commands while {lifecycle_state.value}"
        )


@dataclass(frozen=True, slots=True)
class MotorCommand:
    """Unified HAL v2 SI motor command supporting velocity, position, torque, and impedance.

    Backward compatible with v1 velocity-only construction::

        MotorCommand(angular_velocity_radians_per_second=1.5)
        MotorCommand.zero_velocity()
    """

    angular_velocity_radians_per_second: float = 0.0
    mode: MotorControlMode = "velocity"
    position_radians: float | None = None
    torque_nm: float | None = None
    kp: float | None = None
    kd: float | None = None
    torque_feedforward_nm: float = 0.0
    max_velocity_rad_s: float | None = None
    max_torque_nm: float | None = None

    def __post_init__(self) -> None:
        if self.mode not in _VALID_MOTOR_MODES:
            raise InvalidMotorCommandError(
                self.angular_velocity_radians_per_second,
                field="mode",
                message=f"unsupported motor control mode {self.mode!r}",
            )
        if not isfinite(self.angular_velocity_radians_per_second):
            raise InvalidMotorCommandError(self.angular_velocity_radians_per_second)
        if not isfinite(self.torque_feedforward_nm):
            raise InvalidMotorCommandError(
                self.angular_velocity_radians_per_second,
                field="torque_feedforward_nm",
                message="motor torque_feedforward_nm must be finite",
            )
        for opt_field, opt_val in (
            ("position_radians", self.position_radians),
            ("torque_nm", self.torque_nm),
            ("kp", self.kp),
            ("kd", self.kd),
            ("max_velocity_rad_s", self.max_velocity_rad_s),
            ("max_torque_nm", self.max_torque_nm),
        ):
            if opt_val is not None and not isfinite(opt_val):
                raise InvalidMotorCommandError(
                    self.angular_velocity_radians_per_second,
                    field=opt_field,
                    message=f"motor {opt_field} must be finite",
                )
        if self.max_velocity_rad_s is not None and self.max_velocity_rad_s <= 0.0:
            raise InvalidMotorCommandError(
                self.angular_velocity_radians_per_second,
                field="max_velocity_rad_s",
                message="motor max_velocity_rad_s must be > 0.0",
            )
        if self.max_torque_nm is not None and self.max_torque_nm <= 0.0:
            raise InvalidMotorCommandError(
                self.angular_velocity_radians_per_second,
                field="max_torque_nm",
                message="motor max_torque_nm must be > 0.0",
            )
        if self.kp is not None and self.kp < 0.0:
            raise InvalidMotorCommandError(
                self.angular_velocity_radians_per_second,
                field="kp",
                message="motor impedance kp must be >= 0.0",
            )
        if self.kd is not None and self.kd < 0.0:
            raise InvalidMotorCommandError(
                self.angular_velocity_radians_per_second,
                field="kd",
                message="motor impedance kd must be >= 0.0",
            )

        if self.mode == "position" and self.position_radians is None:
            raise InvalidMotorCommandError(
                self.angular_velocity_radians_per_second,
                field="position_radians",
                message="position mode requires position_radians",
            )
        if self.mode == "torque" and self.torque_nm is None:
            raise InvalidMotorCommandError(
                self.angular_velocity_radians_per_second,
                field="torque_nm",
                message="torque mode requires torque_nm",
            )
        if self.mode == "impedance":
            if self.position_radians is None:
                raise InvalidMotorCommandError(
                    self.angular_velocity_radians_per_second,
                    field="position_radians",
                    message="impedance mode requires position_radians",
                )
            if self.kp is None or self.kd is None:
                raise InvalidMotorCommandError(
                    self.angular_velocity_radians_per_second,
                    field="kp",
                    message="impedance mode requires both kp and kd",
                )

    @classmethod
    def zero_velocity(cls) -> MotorCommand:
        """Return a command for zero angular velocity."""
        return cls(angular_velocity_radians_per_second=0.0, mode="velocity")

    @classmethod
    def velocity(
        cls,
        angular_velocity_radians_per_second: float,
        *,
        max_torque_nm: float | None = None,
    ) -> MotorCommand:
        """Build a velocity-mode SI command in radians per second."""
        return cls(
            angular_velocity_radians_per_second=angular_velocity_radians_per_second,
            mode="velocity",
            max_torque_nm=max_torque_nm,
        )

    @classmethod
    def position(
        cls,
        position_radians: float,
        *,
        max_velocity_rad_s: float | None = None,
        max_torque_nm: float | None = None,
        torque_feedforward_nm: float = 0.0,
    ) -> MotorCommand:
        """Build a position-mode SI command in radians."""
        return cls(
            angular_velocity_radians_per_second=0.0,
            mode="position",
            position_radians=position_radians,
            max_velocity_rad_s=max_velocity_rad_s,
            max_torque_nm=max_torque_nm,
            torque_feedforward_nm=torque_feedforward_nm,
        )

    @classmethod
    def torque(cls, torque_nm: float) -> MotorCommand:
        """Build a direct torque-mode SI command in Newton-meters."""
        return cls(
            angular_velocity_radians_per_second=0.0,
            mode="torque",
            torque_nm=torque_nm,
        )

    @classmethod
    def impedance(
        cls,
        position_radians: float,
        *,
        velocity_rad_s: float = 0.0,
        kp: float,
        kd: float,
        torque_feedforward_nm: float = 0.0,
        max_torque_nm: float | None = None,
    ) -> MotorCommand:
        """Build an MIT/PD-style impedance SI command."""
        return cls(
            angular_velocity_radians_per_second=velocity_rad_s,
            mode="impedance",
            position_radians=position_radians,
            kp=kp,
            kd=kd,
            torque_feedforward_nm=torque_feedforward_nm,
            max_torque_nm=max_torque_nm,
        )


@dataclass(frozen=True, slots=True)
class MotorState:
    """A motor telemetry snapshot in SI units (radians, rad/s, optional torque/temp/voltage)."""

    angular_position_radians: float
    angular_velocity_radians_per_second: float
    torque_nm: float | None = None
    temperature_c: float | None = None
    voltage_v: float | None = None
    timestamp_monotonic_s: float | None = None

    def __post_init__(self) -> None:
        required = (
            ("angular_position_radians", self.angular_position_radians),
            (
                "angular_velocity_radians_per_second",
                self.angular_velocity_radians_per_second,
            ),
        )
        for field, value in required:
            if not isfinite(value):
                raise InvalidMotorStateError(field, value)
        optional = (
            ("torque_nm", self.torque_nm),
            ("temperature_c", self.temperature_c),
            ("voltage_v", self.voltage_v),
            ("timestamp_monotonic_s", self.timestamp_monotonic_s),
        )
        for field, opt_val in optional:
            if opt_val is not None and not isfinite(opt_val):
                raise InvalidMotorStateError(field, opt_val)
        if self.voltage_v is not None and self.voltage_v < 0.0:
            raise InvalidMotorStateError(
                "voltage_v",
                self.voltage_v,
                message="motor state voltage_v must be >= 0.0",
            )


class Motor(Component, ABC):
    """Application-level motor abstraction with lifecycle-guarded SI commands."""

    def __init__(
        self,
        identity: ResourceIdentity,
        *,
        capabilities: tuple[ComponentCapability, ...] | None = None,
        deadline_policy: OperationDeadlinePolicy = DEFAULT_OPERATION_DEADLINES,
    ) -> None:
        resolved_caps = (
            capabilities
            if capabilities is not None
            else (
                ComponentCapability.CAN_SET_VELOCITY,
                ComponentCapability.HAS_ANGULAR_POSITION,
                ComponentCapability.HAS_ANGULAR_VELOCITY,
            )
        )
        super().__init__(
            identity,
            category=ComponentCategory.ACTUATOR,
            capabilities=resolved_caps,
            deadline_policy=deadline_policy,
        )

    @property
    @final
    def supported_control_modes(self) -> frozenset[MotorControlMode]:
        """Return the set of ``MotorControlMode`` values declared via capabilities."""
        modes: set[MotorControlMode] = set()
        if ComponentCapability.CAN_SET_VELOCITY in self.capabilities:
            modes.add("velocity")
        if ComponentCapability.CAN_SET_POSITION in self.capabilities:
            modes.add("position")
        if ComponentCapability.CAN_SET_TORQUE in self.capabilities:
            modes.add("torque")
        if ComponentCapability.CAN_SET_IMPEDANCE in self.capabilities:
            modes.add("impedance")
        return frozenset(modes)

    async def safe_stop(self) -> None:
        """Command zero velocity if RUNNING."""
        if self.state is LifecycleState.RUNNING:
            await self.stop()

    @final
    async def apply_command(self, command: MotorCommand) -> None:
        """Apply a validated SI command while the motor is RUNNING."""
        self._require_running()
        try:
            await await_with_deadline(
                self._apply_command(command),
                identity=self.identity,
                operation_name="motor_command",
                timeout_seconds=self.deadline_policy.motor_command_seconds,
                lifecycle_state=self.state,
            )
        except Exception as error:
            self._record_reliability_failure(error, ResourceOperation.MOTOR_COMMAND)
            raise

    @final
    async def read_state(self) -> MotorState:
        """Return the latest motor state snapshot in SI angular units."""
        try:
            return await await_with_deadline(
                self._read_state(),
                identity=self.identity,
                operation_name="motor_state_read",
                timeout_seconds=self.deadline_policy.motor_state_read_seconds,
                lifecycle_state=self.state,
            )
        except Exception as error:
            self._record_reliability_failure(error, ResourceOperation.MOTOR_STATE_READ)
            raise

    @final
    async def stop(self) -> None:
        """Command zero angular velocity while the motor is RUNNING."""
        await self.apply_command(MotorCommand.zero_velocity())

    @abstractmethod
    async def _apply_command(self, command: MotorCommand) -> None:
        """Apply a validated command in a concrete backend."""

    @abstractmethod
    async def _read_state(self) -> MotorState:
        """Read the latest state from a concrete backend."""

    @final
    def _require_running(self) -> None:
        if self.state is not LifecycleState.RUNNING:
            raise MotorUnavailableError(self.identity, self.state)
