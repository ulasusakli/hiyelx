"""HIYELX v1.0 simulation-only component preset catalog (`hiyelx.presets.sim`)."""

from __future__ import annotations

from typing import TYPE_CHECKING

from hiyelx.core.capabilities import ComponentCapability
from hiyelx.core.types import ComponentCategory
from hiyelx.presets.sim.actuators import (
    ARM_MODELS,
    SERVO_PROFILES,
    SimArm,
    SimBLDC,
    SimGripper,
    SimPresetError,
    SimPresetLimitError,
    SimServo,
    SimServoProfile,
    create_sim_arm,
    create_sim_bldc,
    create_sim_gripper,
    create_sim_servo,
)
from hiyelx.presets.sim.sensors import (
    SimEncoder,
    SimIMU,
    SimRangeSensor,
    create_sim_encoder,
    create_sim_imu,
    create_sim_range_sensor,
)

if TYPE_CHECKING:
    from hiyelx.core.registry import ComponentRegistry


def register_sim_presets(registry: ComponentRegistry) -> None:
    """Register all 6 built-in v1.0 simulation presets into ``registry``."""
    registry.register(
        "sim.servo",
        ComponentCategory.ACTUATOR,
        (
            ComponentCapability.CAN_SET_POSITION,
            ComponentCapability.CAN_SET_VELOCITY,
            ComponentCapability.HAS_ANGULAR_POSITION,
            ComponentCapability.HAS_ANGULAR_VELOCITY,
        ),
        create_sim_servo,
    )
    registry.register(
        "sim.bldc",
        ComponentCategory.ACTUATOR,
        (
            ComponentCapability.CAN_SET_VELOCITY,
            ComponentCapability.CAN_SET_TORQUE,
            ComponentCapability.HAS_ANGULAR_POSITION,
            ComponentCapability.HAS_ANGULAR_VELOCITY,
        ),
        create_sim_bldc,
    )
    registry.register(
        "sim.arm",
        ComponentCategory.ACTUATOR,
        (
            ComponentCapability.CAN_SET_POSITION,
            ComponentCapability.CAN_SET_VELOCITY,
            ComponentCapability.HAS_ANGULAR_POSITION,
            ComponentCapability.HAS_ANGULAR_VELOCITY,
        ),
        create_sim_arm,
    )
    registry.register(
        "sim.gripper",
        ComponentCategory.ACTUATOR,
        (
            ComponentCapability.CAN_SET_APERTURE,
            ComponentCapability.CAN_SET_TORQUE,
        ),
        create_sim_gripper,
    )
    registry.register(
        "sim.imu",
        ComponentCategory.SPATIAL,
        (
            ComponentCapability.HAS_ORIENTATION_QUATERNION,
            ComponentCapability.HAS_ANGULAR_VELOCITY_3D,
            ComponentCapability.HAS_LINEAR_ACCELERATION_3D,
        ),
        create_sim_imu,
    )
    registry.register(
        "sim.encoder",
        ComponentCategory.FEEDBACK,
        (
            ComponentCapability.HAS_ENCODER_TICKS,
            ComponentCapability.HAS_ANGULAR_POSITION,
            ComponentCapability.HAS_ANGULAR_VELOCITY,
        ),
        create_sim_encoder,
    )
    registry.register(
        "sim.range_sensor",
        ComponentCategory.SPATIAL,
        (ComponentCapability.HAS_RANGE_METERS,),
        create_sim_range_sensor,
    )


__all__ = [
    "ARM_MODELS",
    "SERVO_PROFILES",
    "SimArm",
    "SimBLDC",
    "SimEncoder",
    "SimGripper",
    "SimIMU",
    "SimPresetError",
    "SimPresetLimitError",
    "SimRangeSensor",
    "SimServo",
    "SimServoProfile",
    "create_sim_arm",
    "create_sim_bldc",
    "create_sim_encoder",
    "create_sim_gripper",
    "create_sim_imu",
    "create_sim_range_sensor",
    "create_sim_servo",
    "register_sim_presets",
]
