"""Vendor-neutral HAL v2 multi-DOF ``Arm`` contract in SI units."""

from __future__ import annotations

from abc import ABC, abstractmethod
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from math import isfinite
from types import MappingProxyType
from typing import final

from hiyelx.components.motor import MotorControlMode
from hiyelx.core import Component, ComponentCapability, ComponentCategory
from hiyelx.resources import (
    DEFAULT_OPERATION_DEADLINES,
    LifecycleState,
    OperationDeadlinePolicy,
    ResourceIdentity,
    ResourceOperation,
)
from hiyelx.resources.reliability import await_with_deadline

_VALID_ARM_MODES = frozenset({"position", "velocity", "torque", "impedance"})


class ArmError(Exception):
    """Base class for typed multi-DOF arm contract errors."""


class InvalidArmCommandError(ArmError):
    """Raised when an ``ArmJointCommand`` contains non-finite, empty, or unknown joint values."""


class InvalidArmStateError(ArmError):
    """Raised when an ``ArmState`` contains non-finite values."""


class ArmUnavailableError(ArmError):
    """Raised when an arm command is issued outside ``RUNNING``."""

    def __init__(self, identity: ResourceIdentity, lifecycle_state: LifecycleState) -> None:
        self.identity = identity
        self.lifecycle_state = lifecycle_state
        super().__init__(
            f"arm {identity!s} cannot accept commands while {lifecycle_state.value}"
        )


def _freeze_finite_joint_map(
    raw: Mapping[str, float] | None,
    *,
    label: str,
    error_cls: type[ArmError],
) -> Mapping[str, float]:
    if raw is None:
        return MappingProxyType({})
    cleaned: dict[str, float] = {}
    for jname, val in raw.items():
        if not jname or jname.isspace():
            raise error_cls(f"{label} joint name must not be blank")
        if not isfinite(val):
            raise error_cls(f"{label} value for joint {jname!r} must be finite")
        cleaned[jname] = float(val)
    return MappingProxyType(cleaned)


@dataclass(frozen=True, slots=True)
class ArmJointCommand:
    """Immutable multi-joint SI command for a robotic manipulator."""

    positions_rad: Mapping[str, float] = MappingProxyType({})
    velocities_rad_s: Mapping[str, float] = MappingProxyType({})
    torques_nm: Mapping[str, float] = MappingProxyType({})
    mode: MotorControlMode = "position"

    def __post_init__(self) -> None:
        if self.mode not in _VALID_ARM_MODES:
            raise InvalidArmCommandError(f"unsupported arm control mode {self.mode!r}")
        pos = _freeze_finite_joint_map(
            self.positions_rad, label="positions_rad", error_cls=InvalidArmCommandError
        )
        vel = _freeze_finite_joint_map(
            self.velocities_rad_s, label="velocities_rad_s", error_cls=InvalidArmCommandError
        )
        trq = _freeze_finite_joint_map(
            self.torques_nm, label="torques_nm", error_cls=InvalidArmCommandError
        )
        object.__setattr__(self, "positions_rad", pos)
        object.__setattr__(self, "velocities_rad_s", vel)
        object.__setattr__(self, "torques_nm", trq)
        if not pos and not vel and not trq:
            raise InvalidArmCommandError("arm command must specify at least one joint target")

    @classmethod
    def positions(cls, targets_rad: Mapping[str, float]) -> ArmJointCommand:
        """Build a joint-space position command in radians."""
        return cls(positions_rad=targets_rad, mode="position")

    @classmethod
    def velocities(cls, targets_rad_s: Mapping[str, float]) -> ArmJointCommand:
        """Build a joint-space velocity command in radians per second."""
        return cls(velocities_rad_s=targets_rad_s, mode="velocity")

    @classmethod
    def torques(cls, targets_nm: Mapping[str, float]) -> ArmJointCommand:
        """Build a joint-space torque command in Newton-meters."""
        return cls(torques_nm=targets_nm, mode="torque")


@dataclass(frozen=True, slots=True)
class ArmState:
    """Immutable synchronized multi-DOF arm telemetry snapshot in SI units."""

    joint_positions_rad: Mapping[str, float]
    joint_velocities_rad_s: Mapping[str, float]
    joint_torques_nm: Mapping[str, float] = MappingProxyType({})
    timestamp_monotonic_s: float | None = None

    def __post_init__(self) -> None:
        pos = _freeze_finite_joint_map(
            self.joint_positions_rad, label="joint_positions_rad", error_cls=InvalidArmStateError
        )
        vel = _freeze_finite_joint_map(
            self.joint_velocities_rad_s,
            label="joint_velocities_rad_s",
            error_cls=InvalidArmStateError,
        )
        trq = _freeze_finite_joint_map(
            self.joint_torques_nm, label="joint_torques_nm", error_cls=InvalidArmStateError
        )
        if self.timestamp_monotonic_s is not None and not isfinite(self.timestamp_monotonic_s):
            raise InvalidArmStateError("arm timestamp_monotonic_s must be finite")
        object.__setattr__(self, "joint_positions_rad", pos)
        object.__setattr__(self, "joint_velocities_rad_s", vel)
        object.__setattr__(self, "joint_torques_nm", trq)


class Arm(Component, ABC):
    """Application-level multi-DOF robotic manipulator abstraction."""

    def __init__(
        self,
        identity: ResourceIdentity,
        *,
        joint_names: Sequence[str],
        capabilities: tuple[ComponentCapability, ...] | None = None,
        deadline_policy: OperationDeadlinePolicy = DEFAULT_OPERATION_DEADLINES,
    ) -> None:
        cleaned = tuple(j.strip() for j in joint_names)
        if not cleaned or any(not j for j in cleaned) or len(set(cleaned)) != len(cleaned):
            raise InvalidArmCommandError("arm joint_names must be non-empty and unique")
        resolved_caps = (
            capabilities
            if capabilities is not None
            else (
                ComponentCapability.CAN_SET_POSITION,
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
        self._joint_names = cleaned
        self._joint_set = frozenset(cleaned)

    @property
    @final
    def joint_names(self) -> tuple[str, ...]:
        """Return the ordered URDF/logical joint names owned by this arm."""
        return self._joint_names

    async def safe_stop(self) -> None:
        """Halt all arm joints safely when RUNNING."""
        if self.state is LifecycleState.RUNNING:
            await self.stop()

    @final
    async def command_joints(self, command: ArmJointCommand) -> None:
        """Apply a validated multi-joint command while RUNNING."""
        self._require_running()
        for mapping in (command.positions_rad, command.velocities_rad_s, command.torques_nm):
            for jname in mapping:
                if jname not in self._joint_set:
                    raise InvalidArmCommandError(
                        f"unknown joint {jname!r} for arm {self.identity!s}"
                    )
        try:
            await await_with_deadline(
                self._command_joints(command),
                identity=self.identity,
                operation_name="arm_command",
                timeout_seconds=self.deadline_policy.motor_command_seconds,
                lifecycle_state=self.state,
            )
        except Exception as error:
            self._record_reliability_failure(error, ResourceOperation.COMPONENT_COMMAND)
            raise

    @final
    async def read_joint_states(self) -> ArmState:
        """Read synchronized SI joint states."""
        try:
            return await await_with_deadline(
                self._read_joint_states(),
                identity=self.identity,
                operation_name="arm_state_read",
                timeout_seconds=self.deadline_policy.motor_state_read_seconds,
                lifecycle_state=self.state,
            )
        except Exception as error:
            self._record_reliability_failure(error, ResourceOperation.COMPONENT_STATE_READ)
            raise

    @final
    async def stop(self) -> None:
        """Command zero angular velocity across all owned joints while RUNNING."""
        await self.command_joints(
            ArmJointCommand.velocities(dict.fromkeys(self._joint_names, 0.0))
        )

    @abstractmethod
    async def _command_joints(self, command: ArmJointCommand) -> None:
        """Apply a validated joint command in a concrete backend."""

    @abstractmethod
    async def _read_joint_states(self) -> ArmState:
        """Read joint state telemetry from a concrete backend."""

    @final
    def _require_running(self) -> None:
        if self.state is not LifecycleState.RUNNING:
            raise ArmUnavailableError(self.identity, self.state)
