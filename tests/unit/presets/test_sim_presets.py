from __future__ import annotations

import math

import pytest

from hiyelx.components.motor import MotorCommand
from hiyelx.config.errors import ConfigurationValidationError
from hiyelx.config.v2 import (
    ComponentDefinition,
    RobotConfig,
    RobotMetadata,
    load_robot_config_from_str,
)
from hiyelx.core import ComponentCapability, ComponentCategory, ComponentRegistry
from hiyelx.presets.sim import (
    SERVO_PROFILES,
    SimBLDC,
    SimEncoder,
    SimGripper,
    SimIMU,
    SimPresetError,
    SimPresetLimitError,
    SimRangeSensor,
    SimServo,
    register_sim_presets,
)
from hiyelx.resources import LifecycleState, ResourceIdentity
from hiyelx.runtime import RuntimeManager, RuntimeManagerState


def test_robot_config_v2_backend_and_physics_engine_defaults_and_validation() -> None:
    # Existing v2 configs without backend/physics_engine default safely to sim + kinematic.
    legacy_yaml = """
schema_version: "2"
robot:
  id: legacy-bot
  name: Legacy Bot
components: []
"""
    legacy = load_robot_config_from_str(legacy_yaml)
    assert legacy.backend == "sim"
    assert legacy.physics_engine == "kinematic"

    explicit_yaml = """
schema_version: "2"
backend: hardware
physics_engine: mujoco
robot:
  id: hw-bot
  name: HW Bot
components: []
"""
    explicit = load_robot_config_from_str(explicit_yaml)
    assert explicit.backend == "hardware"
    assert explicit.physics_engine == "mujoco"

    with pytest.raises(ConfigurationValidationError):
        load_robot_config_from_str(
            """
schema_version: "2"
backend: cloud
robot:
  id: bad
  name: Bad
components: []
"""
        )


@pytest.mark.asyncio
async def test_sim_servo_profiles_motion_limits_and_safe_stop() -> None:
    mg = SimServo(ResourceIdentity("arm_j1"), profile="MG995", initial_angle_deg=90.0)
    assert mg.profile == SERVO_PROFILES["MG995"]
    assert mg.category is ComponentCategory.ACTUATOR
    assert mg.has_capability(ComponentCapability.CAN_SET_POSITION)

    # Commands rejected before RUNNING.
    with pytest.raises(SimPresetError):
        mg.set_target_angle(100.0)

    await mg.start()
    mg.set_target_angle(150.0)
    # 300 deg/s * 0.1 s = 30 deg step -> 120.0 deg.
    assert mg.step(0.1) == pytest.approx(120.0)
    assert mg.velocity_deg_per_s == pytest.approx(300.0)

    # Out-of-bounds angle fails closed.
    with pytest.raises(SimPresetLimitError):
        mg.set_target_angle(185.0)
    with pytest.raises(SimPresetLimitError):
        mg.set_target_angle(-5.0)

    await mg.safe_stop()
    assert mg.safe_stopped is True
    assert mg.target_angle_deg == pytest.approx(120.0)
    assert mg.velocity_deg_per_s == 0.0
    assert mg.step(0.2) == pytest.approx(120.0)
    await mg.shutdown()

    xl = SimServo(ResourceIdentity("arm_j2"), profile="XL430", initial_angle_deg=0.0)
    assert xl.min_angle_deg == -180.0
    assert xl.max_angle_deg == 180.0
    assert xl.max_torque_nm == pytest.approx(1.4)

    with pytest.raises(SimPresetError):
        SimServo(ResourceIdentity("bad_profile"), profile="UNKNOWN")
    with pytest.raises(SimPresetError):
        SimServo(ResourceIdentity("bad_bounds"), min_angle_deg=90.0, max_angle_deg=10.0)


@pytest.mark.asyncio
async def test_sim_bldc_and_gripper_limits_and_safe_stop() -> None:
    bldc = SimBLDC(ResourceIdentity("wheel_l"), max_rpm=60.0, max_torque_nm=3.0)
    await bldc.start()

    # 60 RPM = 2*pi rad/s.
    await bldc.apply_command(MotorCommand(angular_velocity_radians_per_second=math.pi))
    bldc.step(1.0)
    state = await bldc.read_state()
    assert state.angular_position_radians == pytest.approx(math.pi)
    assert state.angular_velocity_radians_per_second == pytest.approx(math.pi)

    with pytest.raises(SimPresetLimitError):
        await bldc.apply_command(MotorCommand(angular_velocity_radians_per_second=10.0))

    bldc.set_torque_limit_command(2.5)
    assert bldc.torque_nm == pytest.approx(2.5)
    with pytest.raises(SimPresetLimitError):
        bldc.set_torque_limit_command(3.5)

    await bldc.safe_stop()
    assert bldc.torque_nm == 0.0
    stopped_state = await bldc.read_state()
    assert stopped_state.angular_velocity_radians_per_second == 0.0
    await bldc.shutdown()

    gripper = SimGripper(ResourceIdentity("gripper"), max_aperture_m=0.08, max_force_n=30.0)
    assert gripper.has_capability(ComponentCapability.CAN_SET_APERTURE)
    await gripper.start()
    gripper.close(force_n=20.0)
    assert gripper.aperture_m == 0.0
    assert gripper.applied_force_n == pytest.approx(20.0)
    with pytest.raises(SimPresetLimitError):
        gripper.set_aperture(0.10)
    with pytest.raises(SimPresetLimitError):
        gripper.set_aperture(0.02, force_n=50.0)

    await gripper.safe_stop()
    assert gripper.applied_force_n == 0.0
    gripper.open()
    assert gripper.aperture_m == pytest.approx(0.08)
    await gripper.shutdown()


def test_sim_sensors_and_failure_paths() -> None:
    imu = SimIMU(ResourceIdentity("imu"), sample_rate_hz=200.0)
    assert imu.category is ComponentCategory.SPATIAL
    imu.set_reading(angular_velocity=(0.1, -0.2, 0.3))
    assert imu.angular_velocity == (0.1, -0.2, 0.3)
    with pytest.raises(SimPresetLimitError):
        imu.set_reading(linear_acceleration=(0.0, float("nan"), 9.81))

    enc = SimEncoder(ResourceIdentity("enc"), resolution_cpr=1000)
    enc.set_state(ticks=500, angular_velocity_rad_s=1.5)
    assert enc.position_radians == pytest.approx(math.pi)
    assert enc.angular_velocity_rad_s == pytest.approx(1.5)
    with pytest.raises(SimPresetError):
        SimEncoder(ResourceIdentity("bad_enc"), resolution_cpr=0)

    rng = SimRangeSensor(ResourceIdentity("tof"), min_range_m=0.05, max_range_m=3.0, fov_deg=25.0)
    assert rng.has_capability(ComponentCapability.HAS_RANGE_METERS)
    rng.set_range_meters(1.25)
    assert rng.range_meters == pytest.approx(1.25)
    with pytest.raises(SimPresetLimitError):
        rng.set_range_meters(3.5)


@pytest.mark.asyncio
async def test_register_sim_presets_runs_all_six_in_runtime_manager() -> None:
    registry = ComponentRegistry()
    register_sim_presets(registry)

    config = RobotConfig(
        schema_version="2",
        backend="sim",
        physics_engine="kinematic",
        robot=RobotMetadata(id="preset-bot", name="Preset Bot"),
        components=[
            ComponentDefinition(
                id=ResourceIdentity("enc"),
                category=ComponentCategory.FEEDBACK,
                model="sim.encoder",
                settings={"resolution_cpr": 2048},
            ),
            ComponentDefinition(
                id=ResourceIdentity("imu"),
                category=ComponentCategory.SPATIAL,
                model="sim.imu",
                settings={"sample_rate_hz": 100.0},
            ),
            ComponentDefinition(
                id=ResourceIdentity("range"),
                category=ComponentCategory.SPATIAL,
                model="sim.range_sensor",
                settings={"min_range_m": 0.02, "max_range_m": 4.0},
            ),
            ComponentDefinition(
                id=ResourceIdentity("servo"),
                category=ComponentCategory.ACTUATOR,
                model="sim.servo",
                depends_on=(ResourceIdentity("imu"),),
                settings={"profile": "MG995"},
            ),
            ComponentDefinition(
                id=ResourceIdentity("bldc"),
                category=ComponentCategory.ACTUATOR,
                model="sim.bldc",
                depends_on=(ResourceIdentity("enc"),),
                settings={"max_rpm": 500.0, "max_torque_nm": 4.0},
            ),
            ComponentDefinition(
                id=ResourceIdentity("gripper"),
                category=ComponentCategory.ACTUATOR,
                model="sim.gripper",
                depends_on=(ResourceIdentity("servo"),),
                settings={"max_aperture_m": 0.06, "max_force_n": 25.0},
            ),
        ],
    )

    manager = RuntimeManager(config, registry)
    await manager.start()
    assert manager.state is RuntimeManagerState.RUNNING
    assert manager.get_resource(ResourceIdentity("servo")).state is LifecycleState.RUNNING
    await manager.safe_stop()
    await manager.shutdown()
    assert manager.state is RuntimeManagerState.STOPPED
