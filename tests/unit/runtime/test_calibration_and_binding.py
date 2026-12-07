"""Tests for P2.1 Runtime calibration & bind_to dispatch across Runtime, Pulse, and Forge."""

from __future__ import annotations

from math import degrees, isclose, radians
from pathlib import Path

import pytest

from hiyelx.components import MotorCommand
from hiyelx.config import ConfigurationError
from hiyelx.config.v2 import (
    ComponentBinding,
    ComponentDefinition,
    JointCalibration,
    RobotConfig,
    RobotMetadata,
    load_robot_config_from_str,
)
from hiyelx.core import ComponentCapability, ComponentCategory, ComponentRegistry
from hiyelx.design import (
    generate_bound_robot_config,
    write_so101_reference_design,
)
from hiyelx.drivers.dynamixel import XL430Motor, XL430MotorSettings
from hiyelx.drivers.dynamixel.constants import (
    GOAL_VELOCITY_ADDRESS,
    POSITION_UNIT_RADIANS,
    PRESENT_POSITION_ADDRESS,
    PRESENT_VELOCITY_ADDRESS,
    VELOCITY_UNIT_RADIANS_PER_SECOND,
)
from hiyelx.drivers.dynamixel.conversion import encode_signed_32, radians_per_second_to_raw
from hiyelx.kinematics import HIYELXSolver, JointTarget
from hiyelx.motion import HiyelxMotionService, MotionConstraints, RuntimeMotionExecutor
from hiyelx.policy import (
    PolicyActionChunk,
    PolicyObservation,
    PolicyRunner,
    PolicyShield,
    PolicyShieldConfig,
)
from hiyelx.presets.sim import SimBLDC, SimServo, register_sim_presets
from hiyelx.resources import ResourceIdentity
from hiyelx.runtime import (
    CalibratedMotor,
    RuntimeBindingError,
    RuntimeManager,
    UnknownJointBindingError,
    UnknownMountBindingError,
)
from hiyelx.simulation import (
    ControllerConfig,
    KinematicSimulationBackend,
    SimulatedMotor,
    SimulationBackendError,
    SimulationCommand,
    create_simulation_backend,
    is_mujoco_available,
)
from hiyelx.simulation.forge import HIYELXForgeBackend
from tests.unit.drivers.dynamixel.fake_transport import FakeDynamixelTransport


class _StepPolicy:
    """Deterministic safe policy taking tiny steps toward a logical target pose."""

    def __init__(self, target_by_joint: dict[str, float], step_rad: float = 0.01) -> None:
        self._targets = target_by_joint
        self._step_rad = step_rad

    @property
    def policy_id(self) -> str:
        return "test.calibrated_step_policy"

    def predict(self, observation: PolicyObservation) -> PolicyActionChunk:
        next_q: list[float] = []
        for name, cur in zip(
            observation.joint_names, observation.joint_positions_rad, strict=True
        ):
            goal = self._targets.get(name, cur)
            delta = max(-self._step_rad, min(self._step_rad, goal - cur))
            next_q.append(cur + delta)
        return PolicyActionChunk(
            joint_names=observation.joint_names,
            actions_rad=(tuple(next_q),),
            dt_s=0.02,
            policy_id=self.policy_id,
            step_index=0,
            timestamp_s=observation.timestamp_s,
        )


def test_joint_calibration_math_velocity_torque_limits_and_non_finite_rejection() -> None:
    cal = JointCalibration(zero_offset_rad=0.05, direction=-1, trim_rad=0.01)
    assert not cal.is_identity
    assert JointCalibration().is_identity

    # Canonical formula: q_hw = direction * q_logical + zero_offset_rad + trim_rad
    assert cal.logical_to_hardware_rad(0.4) == pytest.approx(-0.34, abs=1e-12)
    assert cal.hardware_to_logical_rad(-0.34) == pytest.approx(0.4, abs=1e-12)
    # Zero pose stays anchored at zero_offset_rad + trim_rad regardless of direction sign
    assert cal.logical_to_hardware_rad(0.0) == pytest.approx(0.06, abs=1e-12)

    # Velocity and torque sign inversion
    assert cal.logical_to_hardware_velocity_rad_s(1.25) == pytest.approx(-1.25, abs=1e-12)
    assert cal.hardware_to_logical_velocity_rad_s(-1.25) == pytest.approx(1.25, abs=1e-12)
    assert cal.logical_to_hardware_torque_nm(2.5) == pytest.approx(-2.5, abs=1e-12)
    assert cal.hardware_to_logical_torque_nm(-2.5) == pytest.approx(2.5, abs=1e-12)

    # Limit mapping round-trips cleanly even with direction=-1
    hw_lo, hw_hi = cal.logical_limits_to_hardware_rad(-1.5, 1.0)
    assert hw_lo < hw_hi
    assert hw_lo == pytest.approx(-0.94, abs=1e-12)
    assert hw_hi == pytest.approx(1.56, abs=1e-12)
    log_lo, log_hi = cal.hardware_limits_to_logical_rad(hw_lo, hw_hi)
    assert log_lo == pytest.approx(-1.5, abs=1e-12)
    assert log_hi == pytest.approx(1.0, abs=1e-12)

    # Fail-closed on non-finite inputs
    for bad in (float("nan"), float("inf"), float("-inf")):
        with pytest.raises(ValueError, match="finite"):
            cal.logical_to_hardware_rad(bad)
        with pytest.raises(ValueError, match="finite"):
            cal.hardware_to_logical_rad(bad)
        with pytest.raises(ValueError, match="finite"):
            cal.logical_to_hardware_velocity_rad_s(bad)
        with pytest.raises(ValueError, match="finite"):
            cal.logical_to_hardware_torque_nm(bad)


def test_fail_closed_bind_to_validation_in_config_runtime_and_sim(tmp_path: Path) -> None:
    so101 = write_so101_reference_design(tmp_path / "so101")
    registry = ComponentRegistry()
    register_sim_presets(registry)

    # 1. Duplicate bind_to.joint rejected at config validation
    with pytest.raises(ConfigurationError):
        load_robot_config_from_str(
            """
schema_version: "2"
robot:
  id: dup-bind
  name: Dup Bind
components:
  - id: m1
    category: actuator
    model: sim.servo
    bind_to:
      joint: shoulder_pan
  - id: m2
    category: actuator
    model: sim.servo
    bind_to:
      joint: shoulder_pan
"""
        )

    # 2. Unknown URDF joint rejected fail-closed BEFORE any component factory runs
    created_calls: list[str] = []
    spy_registry = ComponentRegistry()
    spy_registry.register(
        "sim.servo",
        ComponentCategory.ACTUATOR,
        (ComponentCapability.CAN_SET_POSITION,),
        lambda defn: (created_calls.append(defn.id.value), SimServo(defn.id))[1],
    )
    bad_joint_cfg = RobotConfig(
        backend="sim",
        physics_engine="kinematic",
        robot=RobotMetadata(id="bad-j", name="Bad J", design_ref=so101.manifest.qualified_ref),
        components=[
            ComponentDefinition(
                id=ResourceIdentity("m1"),
                category=ComponentCategory.ACTUATOR,
                model="sim.servo",
                bind_to=ComponentBinding(joint="does_not_exist"),
            )
        ],
    )
    with pytest.raises(RuntimeBindingError, match="does_not_exist"):
        RuntimeManager(bad_joint_cfg, spy_registry, design=so101)
    assert created_calls == []

    with pytest.raises(SimulationBackendError, match="does_not_exist"):
        KinematicSimulationBackend(bad_joint_cfg, design=so101)

    if is_mujoco_available():
        with pytest.raises(SimulationBackendError, match="does_not_exist"):
            HIYELXForgeBackend(bad_joint_cfg, design=so101)

    # 3. Unknown mount rejected fail-closed
    bad_mount_cfg = RobotConfig(
        backend="sim",
        physics_engine="kinematic",
        robot=RobotMetadata(id="bad-m", name="Bad M", design_ref=so101.manifest.qualified_ref),
        components=[
            ComponentDefinition(
                id=ResourceIdentity("cam1"),
                category=ComponentCategory.SPATIAL,
                model="sim.range_sensor",
                bind_to=ComponentBinding(mount="phantom_mount"),
            )
        ],
    )
    with pytest.raises(RuntimeBindingError, match="phantom_mount"):
        RuntimeManager(bad_mount_cfg, registry, design=so101)

    # 4. Actuator bound to a fixed (non-actuated) URDF joint rejected fail-closed
    fixed_joint_name = so101.tree.fixed_joints[0].name
    bad_fixed_cfg = RobotConfig(
        backend="sim",
        physics_engine="kinematic",
        robot=RobotMetadata(id="bad-fix", name="Bad Fix", design_ref=so101.manifest.qualified_ref),
        components=[
            ComponentDefinition(
                id=ResourceIdentity("m_fixed"),
                category=ComponentCategory.ACTUATOR,
                model="sim.servo",
                bind_to=ComponentBinding(joint=fixed_joint_name),
            )
        ],
    )
    with pytest.raises(RuntimeBindingError, match="non-actuated"):
        RuntimeManager(bad_fixed_cfg, registry, design=so101)

    with pytest.raises(SimulationBackendError, match="non-actuated"):
        KinematicSimulationBackend(bad_fixed_cfg, design=so101)


@pytest.mark.asyncio
async def test_calibrated_motor_wraps_hal_motor_with_inverted_dispatch_and_feedback(
    tmp_path: Path,
) -> None:
    so101 = write_so101_reference_design(tmp_path / "so101")
    registry = ComponentRegistry()
    register_sim_presets(registry)
    registry.register(
        "sim.motor",
        ComponentCategory.ACTUATOR,
        (
            ComponentCapability.CAN_SET_VELOCITY,
            ComponentCapability.HAS_ANGULAR_POSITION,
            ComponentCapability.HAS_ANGULAR_VELOCITY,
        ),
        lambda defn: SimulatedMotor(defn.id),
    )

    pan_cal = JointCalibration(zero_offset_rad=0.25, direction=-1, trim_rad=-0.03)
    cfg = RobotConfig(
        backend="sim",
        physics_engine="kinematic",
        robot=RobotMetadata(
            id="cal-motor-bot",
            name="Calibrated Motor Bot",
            design_ref=so101.manifest.qualified_ref,
        ),
        components=[
            ComponentDefinition(
                id=ResourceIdentity("bus_motor_1"),
                category=ComponentCategory.ACTUATOR,
                model="sim.motor",
                bind_to=ComponentBinding(joint="shoulder_pan"),
                calibration=pan_cal,
            ),
            ComponentDefinition(
                id=ResourceIdentity("bus_bldc_2"),
                category=ComponentCategory.ACTUATOR,
                model="sim.bldc",
                bind_to=ComponentBinding(joint="shoulder_lift"),
                calibration=JointCalibration(zero_offset_rad=-0.10, direction=-1, trim_rad=0.02),
                settings={"max_rpm": 600.0, "max_torque_nm": 4.0},
            ),
            ComponentDefinition(
                id=ResourceIdentity("bus_motor_identity"),
                category=ComponentCategory.ACTUATOR,
                model="sim.motor",
                bind_to=ComponentBinding(joint="elbow_flex"),
                calibration=JointCalibration(),
            ),
            ComponentDefinition(
                id=ResourceIdentity("wrist_lidar"),
                category=ComponentCategory.SPATIAL,
                model="sim.range_sensor",
                bind_to=ComponentBinding(mount="wrist_camera_mount"),
                settings={"min_range_m": 0.03, "max_range_m": 2.5, "fov_deg": 60.0},
            ),
        ],
    )

    manager = RuntimeManager(cfg, registry, design=so101)
    assert manager.bindings.design_ref == so101.manifest.qualified_ref

    pan_res = manager.get_joint_resource("shoulder_pan")
    lift_res = manager.get_joint_resource("shoulder_lift")
    elbow_res = manager.get_joint_resource("elbow_flex")
    assert isinstance(pan_res, CalibratedMotor)
    assert isinstance(lift_res, CalibratedMotor)
    assert isinstance(pan_res.inner, SimulatedMotor)
    assert isinstance(lift_res.inner, SimBLDC)
    # Identity calibration stays unwrapped for zero overhead & backwards compatibility
    assert isinstance(elbow_res, SimulatedMotor)
    assert not isinstance(elbow_res, CalibratedMotor)

    # Mount binding resolution & typed errors on unknown lookups
    mount_resources = manager.get_mount_resources("wrist_camera_mount")
    assert len(mount_resources) == 1
    assert mount_resources[0].identity == ResourceIdentity("wrist_lidar")
    with pytest.raises(UnknownJointBindingError):
        manager.get_joint_resource("unknown_joint")
    with pytest.raises(UnknownMountBindingError):
        manager.get_mount_resources("unknown_mount")

    await manager.start()
    try:
        # Initial raw encoder is 0.0 rad -> logical is (0 - 0.25 - (-0.03)) * -1 = +0.22 rad
        init_logical = await pan_res.read_state()
        assert init_logical.angular_position_radians == pytest.approx(0.22, abs=1e-9)

        # Command logical +0.60 rad/s -> hardware motor must receive -0.60 rad/s
        await pan_res.apply_command(MotorCommand(angular_velocity_radians_per_second=0.60))
        hw_before_step = await pan_res.read_hardware_state()
        assert hw_before_step.angular_velocity_radians_per_second == pytest.approx(-0.60, abs=1e-9)

        # Advance underlying SimulatedMotor 0.5 s -> hardware moves to -0.30 rad
        pan_res.inner.advance_time(0.5)
        hw_after = await pan_res.read_hardware_state()
        assert hw_after.angular_position_radians == pytest.approx(-0.30, abs=1e-9)

        # Logical telemetry must advance by +0.30 rad (from +0.22 to +0.52) with +0.60 rad/s
        logical_after = await pan_res.read_state()
        assert logical_after.angular_position_radians == pytest.approx(0.52, abs=1e-9)
        assert logical_after.angular_velocity_radians_per_second == pytest.approx(0.60, abs=1e-9)

        # Same check on SimBLDC wrapped in CalibratedMotor
        await lift_res.apply_command(MotorCommand(angular_velocity_radians_per_second=-1.0))
        lift_hw = await lift_res.read_hardware_state()
        assert lift_hw.angular_velocity_radians_per_second == pytest.approx(1.0, abs=1e-9)
        lift_res.inner.step(0.25)
        lift_log = await lift_res.read_state()
        expected_lift_log = manager.get_calibration("shoulder_lift").hardware_to_logical_rad(0.25)
        assert lift_log.angular_position_radians == pytest.approx(expected_lift_log, abs=1e-9)
        assert lift_log.angular_velocity_radians_per_second == pytest.approx(-1.0, abs=1e-9)

        # safe_stop() zeroes underlying physical motors cleanly
        await manager.safe_stop()
        assert (await pan_res.read_hardware_state()).angular_velocity_radians_per_second == 0.0
        assert (await lift_res.read_hardware_state()).angular_velocity_radians_per_second == 0.0
    finally:
        await manager.shutdown()


@pytest.mark.asyncio
async def test_calibrated_motion_executor_and_fail_closed_physical_limit(tmp_path: Path) -> None:
    so101 = write_so101_reference_design(tmp_path / "so101")
    calibrations = {
        "shoulder_pan": JointCalibration(zero_offset_rad=0.22, direction=-1, trim_rad=-0.02),
        "shoulder_lift": JointCalibration(zero_offset_rad=-0.15, direction=1, trim_rad=0.03),
        "elbow_flex": JointCalibration(zero_offset_rad=0.18, direction=-1, trim_rad=0.01),
    }

    # Build bound config with custom hardware component IDs distinct from URDF joint names
    base_cfg = generate_bound_robot_config(
        so101,
        backend="sim",
        physics_engine="kinematic",
        actuator_model="sim.servo",
        calibrations=calibrations,
        include_mounts=True,
    )
    renamed_components: list[ComponentDefinition] = []
    for idx, comp in enumerate(base_cfg.components):
        new_id = (
            ResourceIdentity(f"servo_bus_{idx + 1}")
            if comp.category is ComponentCategory.ACTUATOR
            else comp.id
        )
        renamed_components.append(comp.model_copy(update={"id": new_id}))
    cfg = base_cfg.model_copy(update={"components": renamed_components})

    chain = so101.tree.extract_kinematic_chain(
        tuple(j.name for j in so101.tree.actuated_joints),
        chain_name="so101_full",
    )
    solver = HIYELXSolver(chain)
    motion = HiyelxMotionService(solver)

    start_q = {j.name: 0.0 for j in so101.tree.actuated_joints}
    goal_q = {
        "shoulder_pan": 0.45,
        "shoulder_lift": 0.30,
        "elbow_flex": -0.35,
        "wrist_flex": 0.25,
        "wrist_roll": -0.20,
        "gripper_jaw": 0.15,
    }
    snapshot = motion.plan_move(
        JointTarget(start_q),
        JointTarget(goal_q),
        constraints=MotionConstraints(max_speed_scale=0.6, seed=7),
        profile="toppra",
    )
    assert snapshot.report.passed

    registry = ComponentRegistry()
    register_sim_presets(registry)
    manager = RuntimeManager(cfg, registry, design=so101)
    await manager.start()
    try:
        report = await RuntimeMotionExecutor(manager).execute_snapshot(snapshot)
        assert report.completed is True
        assert report.safe_stop_triggered is False
        assert report.max_tracking_error_rad < 1e-4

        # Verify each physical SimServo holds the calibrated hardware angle,
        # while inverting back recovers the exact logical goal pose.
        for jname, expected_logical in goal_q.items():
            res = manager.get_joint_resource(jname)
            assert isinstance(res, SimServo)
            cal = manager.get_calibration(jname)
            expected_hw_rad = cal.logical_to_hardware_rad(expected_logical)
            assert radians(res.angle_deg) == pytest.approx(expected_hw_rad, abs=1e-4)
            assert cal.hardware_to_logical_rad(radians(res.angle_deg)) == pytest.approx(
                expected_logical, abs=1e-4
            )
    finally:
        await manager.shutdown()

    # Failure path: physical servo hard stop tighter than calibrated hardware target fails closed
    tight_components: list[ComponentDefinition] = []
    for comp in cfg.components:
        if comp.bind_to is not None and comp.bind_to.joint == "shoulder_pan":
            # q_logical = 0.45 -> q_hw = -0.25 rad (-14.32 deg); tighten min_angle_deg to -5 deg
            tight_settings = dict(comp.settings)
            tight_settings["min_angle_deg"] = -5.0
            tight_settings["max_angle_deg"] = 60.0
            tight_settings["initial_angle_deg"] = degrees(
                calibrations["shoulder_pan"].logical_to_hardware_rad(0.0)
            )
            tight_components.append(comp.model_copy(update={"settings": tight_settings}))
        else:
            tight_components.append(comp)
    tight_cfg = cfg.model_copy(update={"components": tight_components})

    tight_manager = RuntimeManager(tight_cfg, registry, design=so101)
    await tight_manager.start()
    try:
        fail_report = await RuntimeMotionExecutor(tight_manager).execute_snapshot(snapshot)
        assert fail_report.completed is False
        assert fail_report.safe_stop_triggered is True
        assert fail_report.fault_reason is not None
        assert "actuator_command_failed" in fail_report.fault_reason
    finally:
        await tight_manager.shutdown()


@pytest.mark.asyncio
async def test_three_way_logical_parity_pulse_forge_runtime_and_policy_runner(
    tmp_path: Path,
) -> None:
    """Exit Gate P2.1: Calibrated bind_to configs with non-zero offsets and -1 inversions
    execute identically in HIYELX Pulse, HIYELX Forge, and RuntimeManager (< 1e-4 rad).
    """
    so101 = write_so101_reference_design(tmp_path / "so101")
    calibrations = {
        "shoulder_pan": JointCalibration(zero_offset_rad=0.25, direction=-1, trim_rad=-0.03),
        "shoulder_lift": JointCalibration(zero_offset_rad=-0.18, direction=-1, trim_rad=0.04),
        "elbow_flex": JointCalibration(zero_offset_rad=0.12, direction=1, trim_rad=-0.02),
        "wrist_flex": JointCalibration(zero_offset_rad=-0.09, direction=-1, trim_rad=0.01),
        "wrist_roll": JointCalibration(zero_offset_rad=0.14, direction=-1, trim_rad=0.0),
        "gripper_jaw": JointCalibration(zero_offset_rad=0.05, direction=1, trim_rad=0.01),
    }

    base_cfg = generate_bound_robot_config(
        so101,
        backend="sim",
        physics_engine="kinematic",
        actuator_model="sim.servo",
        calibrations=calibrations,
        include_mounts=True,
    )
    # Give every actuator a distinct hardware component ID and generous torque for crisp settling
    renamed: list[ComponentDefinition] = []
    for idx, comp in enumerate(base_cfg.components):
        if comp.category is ComponentCategory.ACTUATOR:
            settings = dict(comp.settings)
            settings["max_torque_nm"] = 25.0
            renamed.append(
                comp.model_copy(
                    update={"id": ResourceIdentity(f"hw_act_{idx}"), "settings": settings}
                )
            )
        else:
            renamed.append(comp)
    cfg = base_cfg.model_copy(update={"components": renamed})

    joint_names = tuple(j.name for j in so101.tree.actuated_joints)
    start_q = {name: 0.0 for name in joint_names}
    goal_q = {
        "shoulder_pan": 0.35,
        "shoulder_lift": -0.25,
        "elbow_flex": 0.30,
        "wrist_flex": -0.20,
        "wrist_roll": 0.40,
        "gripper_jaw": 0.20,
    }

    chain = so101.tree.extract_kinematic_chain(joint_names, chain_name="so101_parity")
    solver = HIYELXSolver(chain)
    motion = HiyelxMotionService(solver)
    snapshot = motion.plan_move(
        JointTarget(start_q),
        JointTarget(goal_q),
        constraints=MotionConstraints(max_speed_scale=0.55, seed=11),
        profile="toppra",
    )
    assert snapshot.report.passed

    # 1. RuntimeManager (SimServo HAL)
    registry = ComponentRegistry()
    register_sim_presets(registry)
    runtime = RuntimeManager(cfg, registry, design=so101)
    await runtime.start()
    runtime_logical: dict[str, float] = {}
    runtime_hw: dict[str, float] = {}
    try:
        exec_report = await RuntimeMotionExecutor(runtime).execute_snapshot(snapshot)
        assert exec_report.completed is True
        for name in joint_names:
            servo = runtime.get_joint_resource(name)
            assert isinstance(servo, SimServo)
            hw_rad = radians(servo.angle_deg)
            runtime_hw[name] = hw_rad
            runtime_logical[name] = runtime.get_calibration(name).hardware_to_logical_rad(hw_rad)

        # Also verify PolicyRunner on RuntimeManager with renamed bind_to + calibration
        shield = PolicyShield(
            solver,
            config=PolicyShieldConfig(
                min_clearance_m=0.0,
                workspace_z_min_m=-1.0,
                min_manipulability=0.0,
            ),
        )
        policy = _StepPolicy(goal_q, step_rad=0.008)
        policy_report = await PolicyRunner(shield).run_on_runtime(policy, runtime, steps=5)
        assert policy_report.completed is True
        assert policy_report.safe_stop_triggered is False
    finally:
        await runtime.shutdown()

    # 2. HIYELX Pulse (KinematicSimulationBackend) using the exact same RobotConfig + design
    pulse = create_simulation_backend(cfg, engine_override="kinematic", design=so101)
    assert isinstance(pulse, KinematicSimulationBackend)
    pulse.set_joint_positions_direct(start_q)
    for pt in snapshot.trajectory.points:
        cmd_map = dict(zip(snapshot.trajectory.joint_names, pt.positions, strict=True))
        pulse.write_command(SimulationCommand(joint_targets_rad=cmd_map))
        pulse_state = pulse.step(snapshot.trajectory.dt_s)
    pulse_state = pulse.read_state()

    for name in joint_names:
        pj = pulse_state.joint_by_name(name)
        assert pj.bound_joint == name
        assert abs(pj.position_rad - runtime_logical[name]) < 1e-4
        assert abs(pj.position_rad - goal_q[name]) < 1e-4
        assert pj.hardware_position_rad is not None
        assert abs(pj.hardware_position_rad - runtime_hw[name]) < 1e-4
        assert isclose(
            pj.hardware_position_rad,
            calibrations[name].logical_to_hardware_rad(pj.position_rad),
            abs_tol=1e-9,
        )

    # Also verify PolicyRunner on Pulse with renamed bind_to joints
    pulse_policy = PolicyRunner(
        PolicyShield(
            solver,
            config=PolicyShieldConfig(
                min_clearance_m=0.0,
                workspace_z_min_m=-1.0,
                min_manipulability=0.0,
            ),
        )
    ).run_on_backend(_StepPolicy(goal_q, step_rad=0.008), pulse, steps=5)
    assert pulse_policy.completed is True

    # 3. HIYELX Forge (MuJoCo rigid-body physics) using the exact same RobotConfig + design
    if is_mujoco_available():
        forge_ctrl = ControllerConfig(
            architecture="pid_ff",
            kp_scale=10.0,
            kd_scale=3.0,
            ki=0.0,
            gravity_compensation=True,
        )
        forge = HIYELXForgeBackend(cfg, design=so101, controller=forge_ctrl)
        # Reference Forge run with identity calibration proves calibration invariance in physics
        uncal_components = [
            comp.model_copy(update={"calibration": JointCalibration()})
            if comp.category is ComponentCategory.ACTUATOR
            else comp
            for comp in cfg.components
        ]
        uncal_cfg = cfg.model_copy(update={"components": uncal_components})
        forge_uncal = HIYELXForgeBackend(uncal_cfg, design=so101, controller=forge_ctrl)

        forge.set_joint_positions_direct(start_q)
        forge_uncal.set_joint_positions_direct(start_q)
        for pt in snapshot.trajectory.points:
            cmd_map = dict(zip(snapshot.trajectory.joint_names, pt.positions, strict=True))
            forge.write_command(SimulationCommand(joint_targets_rad=cmd_map))
            forge_uncal.write_command(SimulationCommand(joint_targets_rad=cmd_map))
            st_cal = forge.step(snapshot.trajectory.dt_s)
            st_ref = forge_uncal.step(snapshot.trajectory.dt_s)
            for name in joint_names:
                assert (
                    abs(
                        st_cal.joint_by_name(name).position_rad
                        - st_ref.joint_by_name(name).position_rad
                    )
                    < 1e-12
                )

        # Allow closed-loop PID+G(q)+I controller to settle through joint frictionloss
        forge.write_command(SimulationCommand(joint_targets_rad=goal_q))
        for _ in range(100):
            forge.step(0.02)
        forge_state = forge.read_state()

        for name in joint_names:
            fj = forge_state.joint_by_name(name)
            assert fj.bound_joint == name
            assert abs(fj.position_rad - runtime_logical[name]) < 1e-4
            assert abs(fj.position_rad - pulse_state.joint_by_name(name).position_rad) < 1e-4
            assert fj.hardware_position_rad is not None
            assert abs(fj.hardware_position_rad - runtime_hw[name]) < 1e-4
            assert isclose(
                fj.hardware_position_rad,
                calibrations[name].logical_to_hardware_rad(fj.position_rad),
                abs_tol=1e-9,
            )

        # Verify PolicyRunner on Forge with renamed bind_to joints too
        forge_policy = PolicyRunner(
            PolicyShield(
                solver,
                config=PolicyShieldConfig(
                    min_clearance_m=0.0,
                    workspace_z_min_m=-1.0,
                    min_manipulability=0.0,
                ),
            )
        ).run_on_backend(_StepPolicy(goal_q, step_rad=0.008), forge, steps=5)
        assert forge_policy.completed is True


@pytest.mark.asyncio
async def test_calibrated_xl430_motor_driver_via_runtime_manager(tmp_path: Path) -> None:
    """Verify real hardware driver contract (XL430Motor) obeys calibration transparently."""
    so101 = write_so101_reference_design(tmp_path / "so101")
    transport = FakeDynamixelTransport()
    cal = JointCalibration(zero_offset_rad=0.30, direction=-1, trim_rad=-0.05)

    registry = ComponentRegistry()
    registry.register(
        "dynamixel.xl430",
        ComponentCategory.ACTUATOR,
        (
            ComponentCapability.CAN_SET_VELOCITY,
            ComponentCapability.HAS_ANGULAR_POSITION,
            ComponentCapability.HAS_ANGULAR_VELOCITY,
        ),
        lambda defn: XL430Motor(
            defn.id,
            XL430MotorSettings(device="/dev/fake-xl430", max_abs_velocity_rad_s=2.0),
            transport,
        ),
    )

    cfg = RobotConfig(
        backend="hardware",
        physics_engine="kinematic",
        robot=RobotMetadata(
            id="xl430-bench",
            name="XL430 Bench",
            design_ref=so101.manifest.qualified_ref,
        ),
        components=[
            ComponentDefinition(
                id=ResourceIdentity("dxl_id_1"),
                category=ComponentCategory.ACTUATOR,
                model="dynamixel.xl430",
                bind_to=ComponentBinding(joint="shoulder_pan"),
                calibration=cal,
            )
        ],
    )

    manager = RuntimeManager(cfg, registry, design=so101)
    motor = manager.get_joint_resource("shoulder_pan")
    assert isinstance(motor, CalibratedMotor)
    assert isinstance(motor.inner, XL430Motor)

    await manager.start()
    try:
        # Command logical +0.50 rad/s -> XL430 register must receive raw(-0.50 rad/s)
        await motor.apply_command(MotorCommand(angular_velocity_radians_per_second=0.50))
        expected_raw_vel = radians_per_second_to_raw(-0.50)
        assert transport.registers[GOAL_VELOCITY_ADDRESS] == encode_signed_32(expected_raw_vel)

        # Simulate hardware encoder reading at raw position corresponding to q_hw = -0.15 rad
        raw_pos_ticks = round(-0.15 / POSITION_UNIT_RADIANS)
        raw_vel_ticks = round(-0.50 / VELOCITY_UNIT_RADIANS_PER_SECOND)
        transport.registers[PRESENT_POSITION_ADDRESS] = encode_signed_32(raw_pos_ticks)
        transport.registers[PRESENT_VELOCITY_ADDRESS] = encode_signed_32(raw_vel_ticks)

        logical_state = await motor.read_state()
        hw_state = await motor.read_hardware_state()
        assert logical_state.angular_position_radians == pytest.approx(
            cal.hardware_to_logical_rad(hw_state.angular_position_radians), abs=1e-9
        )
        assert logical_state.angular_position_radians == pytest.approx(0.40, abs=0.005)
        assert logical_state.angular_velocity_radians_per_second == pytest.approx(0.50, abs=0.03)

        # safe_stop() writes 0 raw velocity to XL430
        await manager.safe_stop()
        assert transport.registers[GOAL_VELOCITY_ADDRESS] == 0
    finally:
        await manager.shutdown()
