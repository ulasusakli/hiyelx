from __future__ import annotations

from pathlib import Path

import pytest

from hiyelx.config.v2 import load_robot_config
from hiyelx.core import ComponentRegistry
from hiyelx.presets.sim import register_sim_presets
from hiyelx.project import init_robot_project
from hiyelx.runtime import RuntimeManager, RuntimeManagerState
from hiyelx.simulation import (
    FaultInjectionSpec,
    InvalidSimulationStepError,
    KinematicSimulationBackend,
    MuJoCoSimulationBackend,
    OptionalPhysicsAdapterUnavailableError,
    PyBulletSimulationBackend,
    SceneObstacle,
    SimulationCommand,
    SimulationFaultTriggeredError,
    create_simulation_backend,
    is_mujoco_available,
    is_pybullet_available,
)
from hiyelx.studio.telemetry import (
    DEFAULT_3D_STREAM_HZ,
    DEFAULT_TELEMETRY_BUFFER_LIMIT,
    BoundedTelemetryRingBuffer,
    classify_fault,
    interval_seconds_for_hz,
    validate_stream_rate_hz,
)


def test_same_hiyelx_yaml_runs_on_kinematic_mujoco_and_pybullet_backends(tmp_path: Path) -> None:
    project = init_robot_project(
        tmp_path / "arm4",
        project_name="Parity Arm",
        template="4-dof-arm",
        physics_engine="kinematic",
    )
    config = load_robot_config(project.config_path)

    # Default Fast Kinematic backend from hiyelx.yaml.
    kin = create_simulation_backend(config, urdf_path=project.urdf_path)
    assert isinstance(kin, KinematicSimulationBackend)
    assert kin.engine_name == "hiyelx-kinematic"

    # Same hiyelx.yaml on MuJoCo and PyBullet adapters (fallback if wheel absent).
    mj = create_simulation_backend(
        config,
        engine_override="mujoco",
        urdf_path=project.urdf_path,
        allow_kinematic_fallback=True,
    )
    pb = create_simulation_backend(
        config,
        engine_override="pybullet",
        urdf_path=project.urdf_path,
        allow_kinematic_fallback=True,
    )
    assert isinstance(mj, MuJoCoSimulationBackend)
    assert isinstance(pb, PyBulletSimulationBackend)

    # Verify fail-closed error when optional physics package is absent and fallback is False.
    if not is_mujoco_available():
        with pytest.raises(OptionalPhysicsAdapterUnavailableError, match=r"hiyelx\[mujoco\]"):
            create_simulation_backend(config, engine_override="mujoco")
    if not is_pybullet_available():
        with pytest.raises(OptionalPhysicsAdapterUnavailableError, match=r"hiyelx\[pybullet\]"):
            create_simulation_backend(config, engine_override="pybullet")

    # Verify identical SimulationBackend contract across all three backends.
    for backend in (kin, mj, pb):
        init_state = backend.reset()
        assert init_state.sim_time_s == 0.0
        assert init_state.safe_stopped is False
        backend.write_command(SimulationCommand(joint_targets_rad={"base_yaw": 2.2}))
        stepped = backend.step(0.02)
        assert stepped.step_count == 1
        assert stepped.sim_time_s == pytest.approx(0.02)
        assert (
            stepped.joint_by_name("base_yaw").position_rad
            > init_state.joint_by_name("base_yaw").position_rad
        )
        stopped = backend.safe_stop("test stop")
        assert stopped.safe_stopped is True
        assert stopped.joint_by_name("base_yaw").velocity_rad_s == 0.0
        assert stopped.joint_by_name("base_yaw").torque_nm == 0.0


def test_fault_injection_triggers_deterministic_safe_stop_for_all_four_faults(
    tmp_path: Path,
) -> None:
    project = init_robot_project(
        tmp_path / "rover",
        project_name="Fault Rover",
        template="diff-drive",
    )
    config = load_robot_config(project.config_path)
    backend = KinematicSimulationBackend.from_config(config)

    # 1. Artificial latency within budget delays delivery deterministically.
    backend.inject_fault(FaultInjectionSpec(kind="latency", latency_ms=40.0, max_latency_ms=100.0))
    backend.write_command(SimulationCommand(joint_velocities_rad_s={"left_wheel": 2.0}))
    s1 = backend.step(0.02)
    assert s1.joint_by_name("left_wheel").velocity_rad_s == 0.0
    s2 = backend.step(0.02)
    assert s2.joint_by_name("left_wheel").velocity_rad_s == pytest.approx(2.0)

    # Latency exceeding deadline triggers safe_stop().
    backend.reset()
    backend.inject_fault(FaultInjectionSpec(kind="latency", latency_ms=140.0, max_latency_ms=100.0))
    with pytest.raises(SimulationFaultTriggeredError) as err_lat:
        backend.write_command(SimulationCommand(joint_velocities_rad_s={"left_wheel": 2.0}))
    assert err_lat.value.fault_kind == "latency"
    assert backend.read_state().safe_stopped is True
    assert classify_fault(err_lat.value.reason).fault_code == "LATENCY_DEADLINE_EXCEEDED"

    # 2. Packet loss exceeding consecutive drops triggers safe_stop().
    backend.reset()
    backend.inject_fault(
        FaultInjectionSpec(kind="packet_loss", drop_every_n=1, max_consecutive_drops=2)
    )
    backend.write_command(SimulationCommand(joint_velocities_rad_s={"left_wheel": 1.0}))
    with pytest.raises(SimulationFaultTriggeredError) as err_loss:
        backend.write_command(SimulationCommand(joint_velocities_rad_s={"left_wheel": 1.0}))
    assert err_loss.value.fault_kind == "packet_loss"
    assert backend.read_state().safe_stopped is True
    assert classify_fault(err_loss.value.reason).fault_code == "PACKET_LOSS_EXCEEDED"

    # 3. Torque saturation triggers safe_stop().
    backend.reset()
    backend.inject_fault(
        FaultInjectionSpec(kind="torque_saturation", target_id="left_wheel", torque_multiplier=1.5)
    )
    with pytest.raises(SimulationFaultTriggeredError) as err_trq:
        backend.step(0.02)
    assert err_trq.value.fault_kind == "torque_saturation"
    assert backend.read_state().safe_stopped is True
    assert classify_fault(err_trq.value.reason).fault_code == "TORQUE_SATURATION"

    # 4. Sensor disconnect triggers safe_stop().
    backend.reset()
    backend.inject_fault(FaultInjectionSpec(kind="sensor_disconnect", target_id="base_imu"))
    assert backend.read_state().sensor_by_name("base_imu").connected is False
    with pytest.raises(SimulationFaultTriggeredError) as err_sens:
        backend.step(0.02)
    assert err_sens.value.fault_kind == "sensor_disconnect"
    assert backend.read_state().safe_stopped is True
    assert classify_fault(err_sens.value.reason).fault_code == "SENSOR_DISCONNECT"

    # Invalid step fails closed.
    with pytest.raises(InvalidSimulationStepError):
        backend.step(0.0)


@pytest.mark.asyncio
async def test_fault_injection_coordinates_runtime_manager_safe_stop(tmp_path: Path) -> None:
    project = init_robot_project(tmp_path / "arm", project_name="Safe Arm", template="4-dof-arm")
    config = load_robot_config(project.config_path)

    registry = ComponentRegistry()
    register_sim_presets(registry)
    manager = RuntimeManager(config, registry)
    backend = KinematicSimulationBackend.from_config(config)

    await manager.start()
    assert manager.state is RuntimeManagerState.RUNNING

    backend.inject_fault(FaultInjectionSpec(kind="torque_saturation", torque_multiplier=1.8))
    try:
        backend.step(0.02)
    except SimulationFaultTriggeredError:
        await manager.safe_stop()

    assert backend.read_state().safe_stopped is True
    await manager.shutdown()
    assert manager.state is RuntimeManagerState.STOPPED


def test_configurable_15_to_30_hz_sse_telemetry_preserves_256_ring_buffer() -> None:
    assert DEFAULT_3D_STREAM_HZ == 20.0
    assert validate_stream_rate_hz(15.0) == 15.0
    assert validate_stream_rate_hz(30.0) == 30.0
    assert interval_seconds_for_hz(20.0) == pytest.approx(0.05)
    assert interval_seconds_for_hz(30.0) == pytest.approx(1.0 / 30.0)

    with pytest.raises(ValueError):
        validate_stream_rate_hz(0.5)
    with pytest.raises(ValueError):
        validate_stream_rate_hz(60.0)

    ring: BoundedTelemetryRingBuffer[int] = BoundedTelemetryRingBuffer()
    assert ring.capacity == DEFAULT_TELEMETRY_BUFFER_LIMIT == 256
    for i in range(300):
        ring.push(i)
    assert len(ring) == 256
    assert ring.dropped_count == 44
    assert ring.snapshot()[0] == 44
    assert ring.snapshot()[-1] == 299


def test_scene_obstacle_clearance_and_collision_triggers_safe_stop(tmp_path: Path) -> None:
    project = init_robot_project(
        tmp_path / "rover-obs",
        project_name="Obstacle Rover",
        template="diff-drive",
    )
    config = load_robot_config(project.config_path)
    backend = KinematicSimulationBackend.from_config(config)

    # Far obstacle updates range sensor safely without collision.
    far_box = SceneObstacle(
        id="table_1",
        label="Test Table",
        position_xyz=(1.2, 0.0, 0.16),
        size_xyz=(0.2, 0.2, 0.2),
    )
    backend.add_obstacle(far_box)
    state = backend.step(0.02)
    assert state.safe_stopped is False
    assert state.min_obstacle_clearance_m is not None
    assert state.min_obstacle_clearance_m > 0.5
    assert state.sensor_by_name("front_range").reading[0] == pytest.approx(
        state.min_obstacle_clearance_m
    )

    # Placing an obstacle directly on the end-effector triggers obstacle_collision -> safe_stop().
    blocking_box = SceneObstacle(
        id="blocker",
        label="Blocking Box",
        position_xyz=(0.28, 0.0, 0.16),
        size_xyz=(0.2, 0.2, 0.2),
    )
    backend.add_obstacle(blocking_box)
    with pytest.raises(SimulationFaultTriggeredError) as caught:
        backend.step(0.02)
    assert caught.value.fault_kind == "obstacle_collision"
    assert backend.read_state().safe_stopped is True
    assert classify_fault(caught.value.reason).fault_code == "OBSTACLE_COLLISION"
