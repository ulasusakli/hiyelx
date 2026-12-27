"""Runtime hardware binding resolution and fail-closed Motor calibration wrapper."""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from math import isfinite
from types import MappingProxyType
from typing import TYPE_CHECKING

from hiyelx.components import Motor, MotorCommand, MotorState
from hiyelx.config import RuntimeConfig
from hiyelx.config.v2.models import JointCalibration, RobotConfig
from hiyelx.core import ComponentCategory
from hiyelx.resources import LifecycleState, ResourceIdentity
from hiyelx.runtime.errors import RuntimeBindingError

if TYPE_CHECKING:
    from hiyelx.design.package import LoadedRobotDesign

_IDENTITY_CALIBRATION = JointCalibration()


class CalibratedMotor(Motor):
    """Transparent HAL ``Motor`` wrapper enforcing per-instance ``JointCalibration``.

    Application and motion callers issue commands and read telemetry in **logical**
    URDF joint coordinates while the wrapped actuator operates in **hardware**
    motor coordinates::

        q_hw = direction * q_logical + zero_offset_rad + trim_rad
        v_hw = direction * v_logical
    """

    def __init__(
        self,
        inner: Motor,
        calibration: JointCalibration,
    ) -> None:
        super().__init__(inner.identity, deadline_policy=inner.deadline_policy)
        self._capabilities = inner.capabilities
        self._inner = inner
        self._calibration = calibration

    @property
    def inner(self) -> Motor:
        """Return the underlying uncalibrated hardware/simulated ``Motor``."""
        return self._inner

    @property
    def calibration(self) -> JointCalibration:
        """Return the immutable per-instance ``JointCalibration``."""
        return self._calibration

    async def read_hardware_state(self) -> MotorState:
        """Return the raw physical motor state prior to calibration inversion."""
        return await self._inner.read_state()

    async def safe_stop(self) -> None:
        """Command zero velocity/torque on the underlying motor while RUNNING."""
        if self.state is LifecycleState.RUNNING:
            await self._inner.safe_stop()

    async def _on_start(self) -> None:
        await self._inner.start()

    async def _on_shutdown(self) -> None:
        await self._inner.shutdown()

    async def _apply_command(self, command: MotorCommand) -> None:
        direction = float(self._calibration.direction)
        hw_vel = self._calibration.logical_to_hardware_velocity_rad_s(
            command.angular_velocity_radians_per_second
        )
        hw_pos = (
            self._calibration.logical_to_hardware_rad(command.position_radians)
            if command.position_radians is not None
            else None
        )
        hw_torque = command.torque_nm * direction if command.torque_nm is not None else None
        hw_ff = command.torque_feedforward_nm * direction
        await self._inner.apply_command(
            MotorCommand(
                angular_velocity_radians_per_second=hw_vel,
                mode=command.mode,
                position_radians=hw_pos,
                torque_nm=hw_torque,
                kp=command.kp,
                kd=command.kd,
                torque_feedforward_nm=hw_ff,
                max_velocity_rad_s=command.max_velocity_rad_s,
                max_torque_nm=command.max_torque_nm,
            )
        )

    async def _read_state(self) -> MotorState:
        hw_state = await self._inner.read_state()
        direction = float(self._calibration.direction)
        logical_torque = (
            hw_state.torque_nm * direction if hw_state.torque_nm is not None else None
        )
        return MotorState(
            angular_position_radians=self._calibration.hardware_to_logical_rad(
                hw_state.angular_position_radians
            ),
            angular_velocity_radians_per_second=(
                self._calibration.hardware_to_logical_velocity_rad_s(
                    hw_state.angular_velocity_radians_per_second
                )
            ),
            torque_nm=logical_torque,
            temperature_c=hw_state.temperature_c,
            voltage_v=hw_state.voltage_v,
            timestamp_monotonic_s=hw_state.timestamp_monotonic_s,
        )


@dataclass(frozen=True, slots=True)
class ResolvedJointBinding:
    """Resolved mapping from one URDF joint name to an owned component & calibration."""

    joint_name: str
    component_id: ResourceIdentity
    calibration: JointCalibration


@dataclass(frozen=True, slots=True)
class RuntimeBindingTable:
    """Immutable runtime lookup table for ``bind_to`` joints, mounts, and calibrations."""

    joint_bindings: Mapping[str, ResolvedJointBinding]
    mount_bindings: Mapping[str, tuple[ResourceIdentity, ...]]
    component_calibrations: Mapping[ResourceIdentity, JointCalibration]
    explicitly_bound_components: frozenset[ResourceIdentity]
    design_ref: str | None = None

    def calibration_for_component(self, identity: ResourceIdentity) -> JointCalibration:
        """Return the configured ``JointCalibration`` for ``identity`` (identity by default)."""
        return self.component_calibrations.get(identity, _IDENTITY_CALIBRATION)

    def joint_binding(self, joint_name: str) -> ResolvedJointBinding | None:
        """Return the explicit ``bind_to.joint`` entry for ``joint_name``, if any."""
        return self.joint_bindings.get(joint_name)

    def mount_components(self, mount_name: str) -> tuple[ResourceIdentity, ...]:
        """Return component identities bound to ``mount_name``."""
        return self.mount_bindings.get(mount_name, ())


def build_runtime_binding_table(
    config: RuntimeConfig | RobotConfig,
    *,
    design: LoadedRobotDesign | None = None,
) -> RuntimeBindingTable:
    """Resolve and fail-closed validate all ``bind_to`` and ``calibration`` declarations."""
    if not isinstance(config, RobotConfig):
        if design is not None:
            raise RuntimeBindingError(
                ("LoadedRobotDesign validation requires RobotConfig schema_version '2'",)
            )
        return RuntimeBindingTable(
            joint_bindings=MappingProxyType({}),
            mount_bindings=MappingProxyType({}),
            component_calibrations=MappingProxyType({}),
            explicitly_bound_components=frozenset(),
            design_ref=None,
        )

    errors: list[str] = []

    if design is not None:
        from hiyelx.design.package import validate_bindings_against_design

        errors.extend(validate_bindings_against_design(config, design))
        actuated_joints = {j.name for j in design.tree.actuated_joints}
        all_joints = {j.name for j in design.tree.joints}
        for comp in config.components:
            if (
                comp.bind_to is not None
                and comp.bind_to.joint is not None
                and comp.bind_to.joint in all_joints
                and comp.category is ComponentCategory.ACTUATOR
                and comp.bind_to.joint not in actuated_joints
            ):
                errors.append(
                    f"actuator component {comp.id.value!r} cannot bind to non-actuated "
                    f"URDF joint {comp.bind_to.joint!r}"
                )

    joint_bindings: dict[str, ResolvedJointBinding] = {}
    mount_lists: dict[str, list[ResourceIdentity]] = {}
    calibrations: dict[ResourceIdentity, JointCalibration] = {}
    explicitly_bound: set[ResourceIdentity] = set()

    for comp in config.components:
        cal = comp.calibration if comp.calibration is not None else _IDENTITY_CALIBRATION
        for probe_q in (-1.0, 0.0, 1.0):
            try:
                hw = cal.logical_to_hardware_rad(probe_q)
                rt = cal.hardware_to_logical_rad(hw)
            except ValueError as err:
                errors.append(f"component {comp.id.value!r} calibration invalid: {err}")
                break
            if not (isfinite(hw) and isfinite(rt)) or abs(rt - probe_q) > 1e-9:
                errors.append(
                    f"component {comp.id.value!r} failed calibration round-trip at q={probe_q}"
                )
                break

        calibrations[comp.id] = cal

        if comp.bind_to is not None:
            explicitly_bound.add(comp.id)
            if comp.bind_to.joint is not None:
                joint_name = comp.bind_to.joint.strip()
                if joint_name in joint_bindings:
                    errors.append(
                        f"multiple components bind to the same URDF joint {joint_name!r}"
                    )
                else:
                    joint_bindings[joint_name] = ResolvedJointBinding(
                        joint_name=joint_name,
                        component_id=comp.id,
                        calibration=cal,
                    )
            elif comp.bind_to.mount is not None:
                mount_name = comp.bind_to.mount.strip()
                mount_lists.setdefault(mount_name, []).append(comp.id)

    if errors:
        raise RuntimeBindingError(tuple(errors))

    mount_bindings = {k: tuple(v) for k, v in mount_lists.items()}
    resolved_design_ref = (
        design.manifest.qualified_ref if design is not None else config.robot.design_ref
    )
    return RuntimeBindingTable(
        joint_bindings=MappingProxyType(joint_bindings),
        mount_bindings=MappingProxyType(mount_bindings),
        component_calibrations=MappingProxyType(calibrations),
        explicitly_bound_components=frozenset(explicitly_bound),
        design_ref=resolved_design_ref,
    )
