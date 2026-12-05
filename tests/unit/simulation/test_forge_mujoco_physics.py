"""Real-physics verification tests for HIYELX Forge (MuJoCo behind HAL) and StudioHost Forge API."""

from __future__ import annotations

import asyncio
import json
from pathlib import Path
from typing import Any, cast

import pytest

from hiyelx.config.v2 import load_robot_config
from hiyelx.kinematics import HIYELXSolver, KinematicChain
from hiyelx.project import init_robot_project
from hiyelx.simulation import (
    ControllerConfig,
    DomainRandomizationSpec,
    DynamicBodySpec,
    FaultInjectionSpec,
    HIYELXForgeBackend,
    MuJoCoSimulationBackend,
    SceneConveyor,
    SceneObstacle,
    SimulationCommand,
    SimulationFaultTriggeredError,
    compile_robot_to_mjcf,
    create_simulation_backend,
    get_forge_kernel_info,
    is_mujoco_available,
    run_domain_randomization_suite,
    verify_trajectory_in_forge,
)
from hiyelx.studio.host import CAPABILITY_HEADER, StudioHost

pytestmark = pytest.mark.skipif(
    not is_mujoco_available(),
    reason="HIYELX Forge native physics tests require optional 'hiyelx[mujoco]' extra",
)


def _create_temp_assets(tmp_path: Path) -> Path:
    root = tmp_path / "studio-assets"
    root.mkdir()
    for name in (
        "index.html",
        "studio.css",
        "fixtures.js",
        "app.js",
        "host-client.js",
        "live.html",
        "live-app.js",
    ):
        (root / name).write_text("/* test asset */\n", encoding="utf-8")
    return root


async def _raw_http_exchange(
    host: StudioHost,
    *,
    method: str,
    target: str,
    body: bytes = b"",
    include_capability: bool = True,
) -> tuple[int, dict[str, Any]]:
    ip, port = host.address
    capability = host.launch_url.split("#capability=", 1)[1]
    reader, writer = await asyncio.open_connection(ip, port)
    try:
        headers = [
            f"{method} {target} HTTP/1.1",
            f"Host: {ip}:{port}",
        ]
        if include_capability:
            headers.append(f"{CAPABILITY_HEADER}: {capability}")
        if body:
            headers.append("Content-Type: application/json")
            headers.append(f"Content-Length: {len(body)}")
        raw = ("\r\n".join(headers) + "\r\n\r\n").encode("ascii") + body
        writer.write(raw)
        await writer.drain()
        response_bytes = await reader.read()
    finally:
        writer.close()
        await writer.wait_closed()
    head, _, payload = response_bytes.partition(b"\r\n\r\n")
    status_line = head.split(b"\r\n", 1)[0].decode("ascii")
    status_code = int(status_line.split(" ")[1])
    return status_code, json.loads(payload.decode("utf-8"))


def test_forge_free_fall_gravity_and_floor_contact_force(tmp_path: Path) -> None:
    project = init_robot_project(
        tmp_path / "arm6",
        project_name="Gravity Arm",
        template="6-dof-arm",
        physics_engine="mujoco",
    )
    config = load_robot_config(project.config_path)

    mass_kg = 0.5
    box_size = 0.06
    start_z = 0.60
    box = DynamicBodySpec(
        id="payload_box",
        label="Payload Box",
        shape="box",
        position_xyz=(0.45, 0.25, start_z),
        size_xyz=(box_size, box_size, box_size),
        mass_kg=mass_kg,
        friction=0.85,
    )

    backend = MuJoCoSimulationBackend(config, dynamic_bodies=(box,))
    assert backend.native_physics_active is True
    assert backend.engine_name == "hiyelx-forge"
    assert backend.kernel_version is not None

    # Step 0.20 s (10 x 20 ms): box should follow z(t) = z0 - 0.5 * g * t^2 closely in free fall.
    state = backend.read_state()
    for _ in range(10):
        state = backend.step(0.02)
    pose_air = state.body_pose_by_id("payload_box")
    expected_z = start_z - 0.5 * 9.81 * (0.20**2)
    assert pose_air.position_xyz[2] == pytest.approx(expected_z, abs=0.015)
    assert pose_air.linear_vel_xyz[2] < -1.5

    # Continue stepping to t = 0.90 s so box impacts floor and settles at z ~= half height (0.03 m).
    for _ in range(35):
        state = backend.step(0.02)
    pose_rest = state.body_pose_by_id("payload_box")
    assert pose_rest.position_xyz[2] == pytest.approx(box_size * 0.5, abs=0.008)
    assert abs(pose_rest.linear_vel_xyz[2]) < 0.05

    # Floor contact normal force must support the weight m * g ~= 4.905 N.
    box_contacts = [
        c for c in state.contacts if "payload_box" in (c.body_a, c.body_b)
    ]
    assert len(box_contacts) >= 1
    total_normal_n = sum(c.normal_force_n for c in box_contacts)
    assert total_normal_n == pytest.approx(mass_kg * 9.81, rel=0.18)


def test_forge_6dof_arm_and_gripper_tracking_torque_and_safe_stop(tmp_path: Path) -> None:
    project = init_robot_project(
        tmp_path / "arm6-grip",
        project_name="Forge Manipulator",
        template="6-dof-arm",
        physics_engine="mujoco",
    )
    config = load_robot_config(project.config_path)

    backend = create_simulation_backend(config, engine_override="mujoco")
    assert isinstance(backend, MuJoCoSimulationBackend)
    assert backend.native_physics_active is True

    init_state = backend.reset()
    first_joint = init_state.joints[0].name
    gripper_joint = next(j.name for j in init_state.joints if "grip" in j.name.lower())
    target_angle = 0.65
    backend.write_command(
        SimulationCommand(joint_targets_rad={first_joint: target_angle, gripper_joint: 0.015})
    )

    state = init_state
    for _ in range(25):
        state = backend.step(0.02)

    moved_joint = state.joint_by_name(first_joint)
    assert moved_joint.position_rad > init_state.joint_by_name(first_joint).position_rad + 0.15
    assert abs(moved_joint.torque_nm) <= moved_joint.max_torque_nm + 1e-6

    # Gripper must close toward 0.015 m from its open initial aperture.
    grip = state.joint_by_name(gripper_joint)
    assert grip.position_rad < init_state.joint_by_name(gripper_joint).position_rad

    # Safe stop zeroes velocities and torques deterministically.
    stopped = backend.safe_stop("forge emergency halt")
    assert stopped.safe_stopped is True
    for j in stopped.joints:
        assert j.velocity_rad_s == 0.0
        assert j.torque_nm == 0.0


def test_forge_diff_drive_rover_wheel_ground_traction_and_imu(tmp_path: Path) -> None:
    project = init_robot_project(
        tmp_path / "rover-forge",
        project_name="Forge Rover",
        template="diff-drive",
        physics_engine="mujoco",
    )
    config = load_robot_config(project.config_path)
    backend = HIYELXForgeBackend(
        config,
        obstacles=(
            SceneObstacle(
                id="wall_ahead",
                label="Front Wall",
                position_xyz=(1.5, 0.0, 0.25),
                size_xyz=(0.2, 1.0, 0.5),
            ),
        ),
    )
    assert backend.archetype == "diff_drive"

    init_state = backend.reset()
    start_x = init_state.body_pose_by_id("rover_chassis").position_xyz[0]

    # Drive both wheels forward at +6 rad/s for 0.8 seconds -> chassis moves forward via traction.
    backend.write_command(
        SimulationCommand(joint_velocities_rad_s={"left_wheel": 6.0, "right_wheel": 6.0})
    )
    state = init_state
    for _ in range(40):
        state = backend.step(0.02)

    end_x = state.body_pose_by_id("rover_chassis").position_xyz[0]
    assert end_x > start_x + 0.12

    # Real MuJoCo IMU accelerometer reads ~9.81 m/s^2 gravity vector along +Z on level ground.
    imu = state.sensor_by_name("base_imu")
    assert imu.connected is True
    assert len(imu.reading) == 6
    assert imu.reading[2] == pytest.approx(9.81, abs=1.5)

    # Real MuJoCo rangefinder detects the obstacle wall ahead (< 4.0 m).
    rng = state.sensor_by_name("front_range")
    assert 0.05 < rng.reading[0] < 2.0


def test_forge_bit_level_determinism_and_fault_injection_parity(tmp_path: Path) -> None:
    project = init_robot_project(
        tmp_path / "det-arm",
        project_name="Deterministic Forge",
        template="4-dof-arm",
        physics_engine="mujoco",
    )
    config = load_robot_config(project.config_path)
    box = DynamicBodySpec(id="cube", label="Cube", position_xyz=(0.35, 0.1, 0.4))

    xml_a = compile_robot_to_mjcf(config, dynamic_bodies=(box,)).xml
    xml_b = compile_robot_to_mjcf(config, dynamic_bodies=(box,)).xml
    assert xml_a == xml_b

    run_a = HIYELXForgeBackend(config, dynamic_bodies=(box,))
    run_b = HIYELXForgeBackend(config, dynamic_bodies=(box,))
    cmd = SimulationCommand(joint_targets_rad={"base_yaw": 0.9, "shoulder_pitch": -0.4})
    run_a.write_command(cmd)
    run_b.write_command(cmd)
    state_a = run_a.read_state()
    state_b = run_b.read_state()
    for _ in range(25):
        state_a = run_a.step(0.02)
        state_b = run_b.step(0.02)

    assert state_a.joints == state_b.joints
    assert state_a.body_poses == state_b.body_poses
    assert state_a.contacts == state_b.contacts

    # Fault parity: torque saturation triggers SimulationFaultTriggeredError + safe_stop().
    run_a.inject_fault(
        FaultInjectionSpec(kind="torque_saturation", target_id="base_yaw", torque_multiplier=1.6)
    )
    with pytest.raises(SimulationFaultTriggeredError) as err:
        run_a.step(0.02)
    assert err.value.fault_kind == "torque_saturation"
    assert run_a.read_state().safe_stopped is True


@pytest.mark.asyncio
async def test_studio_host_forge_capabilities_and_live_session_rpc(tmp_path: Path) -> None:
    available, version = get_forge_kernel_info()
    assert available is True
    assert version is not None

    project = init_robot_project(
        tmp_path / "host-arm",
        project_name="Host Forge Arm",
        template="4-dof-arm",
        physics_engine="mujoco",
    )
    robot_yaml = project.config_path.read_text(encoding="utf-8")

    host = StudioHost(_create_temp_assets(tmp_path))
    await host.start()
    try:
        # 1. Capabilities endpoint requires capability token and reports HIYELX Forge active.
        unauth_status, _ = await _raw_http_exchange(
            host,
            method="GET",
            target="/api/v1/simulation/capabilities",
            include_capability=False,
        )
        assert unauth_status == 403

        cap_status, cap_doc = await _raw_http_exchange(
            host,
            method="GET",
            target="/api/v1/simulation/capabilities",
        )
        assert cap_status == 200
        assert cap_doc["schema_version"] == "1"
        engines = cast(list[dict[str, Any]], cap_doc["engines"])
        forge_entry = next(e for e in engines if e["id"] == "mujoco")
        assert forge_entry["brand_name"] == "HIYELX Forge"
        assert forge_entry["available"] is True
        assert forge_entry["version"] == version

        # 2. POST /api/v1/simulation/forge initializes and steps real MuJoCo session.
        init_payload = json.dumps(
            {
                "action": "init",
                "session_id": "test-forge-1",
                "robot_yaml": robot_yaml,
                "dynamic_bodies": [
                    {
                        "id": "part_1",
                        "label": "Part 1",
                        "shape": "box",
                        "position_xyz": [0.4, 0.2, 0.5],
                        "size_xyz": [0.06, 0.06, 0.06],
                        "mass_kg": 0.3,
                    }
                ],
            }
        ).encode("utf-8")
        init_status, init_doc = await _raw_http_exchange(
            host,
            method="POST",
            target="/api/v1/simulation/forge",
            body=init_payload,
        )
        assert init_status == 200
        assert init_doc["native_physics_active"] is True

        step_payload = json.dumps(
            {
                "action": "step",
                "session_id": "test-forge-1",
                "dt": 0.02,
                "steps": 5,
                "joint_targets_rad": {"base_yaw": 0.8},
            }
        ).encode("utf-8")
        step_status, step_doc = await _raw_http_exchange(
            host,
            method="POST",
            target="/api/v1/simulation/forge",
            body=step_payload,
        )
        assert step_status == 200
        state_doc = cast(dict[str, Any], step_doc["state"])
        assert state_doc["step_count"] == 5
        # Gravity lowered part_1 from z = 0.50 during the 0.10 s step window.
        poses = cast(list[dict[str, Any]], state_doc["body_poses"])
        part_pose = poses[0]
        assert part_pose["id"] == "part_1"
        assert part_pose["position_xyz"][2] < 0.48

        # 3. Safe stop over RPC halts Forge cleanly.
        stop_payload = json.dumps({"action": "safe_stop", "session_id": "test-forge-1"}).encode(
            "utf-8"
        )
        stop_status, stop_doc = await _raw_http_exchange(
            host,
            method="POST",
            target="/api/v1/simulation/forge",
            body=stop_payload,
        )
        assert stop_status == 200
        assert isinstance(stop_doc["state"], dict)
        assert stop_doc["state"]["safe_stopped"] is True

        # 4. Security invariant preserved: GET on /api/v1/simulation/forge returns 405.
        bad_method_status, _ = await _raw_http_exchange(
            host,
            method="GET",
            target="/api/v1/simulation/forge",
        )
        assert bad_method_status == 405

        # 5. Dynamic trajectory verification RPC returns full ForgeVerificationReport.
        verify_payload = json.dumps(
            {
                "action": "verify_trajectory",
                "session_id": "test-forge-1",
                "dt": 0.02,
                "frames": [
                    {"base_yaw": 1.2 + 0.02 * i, "shoulder_pitch": 1.4}
                    for i in range(15)
                ],
            }
        ).encode("utf-8")
        verify_status, verify_doc = await _raw_http_exchange(
            host,
            method="POST",
            target="/api/v1/simulation/forge",
            body=verify_payload,
        )
        assert verify_status == 200
        report = cast(dict[str, Any], verify_doc["verification"])
        assert report["total_frames"] == 15
        assert report["executed_frames"] == 15
        assert report["passed"] is True
        assert report["stopping_time_ms"] is not None
    finally:
        await host.close()


def test_forge_urdf_fk_parity_within_one_millimeter(tmp_path: Path) -> None:
    project = init_robot_project(
        tmp_path / "parity6",
        project_name="URDF Parity Arm",
        template="6-dof-arm",
        physics_engine="mujoco",
    )
    config = load_robot_config(project.config_path)
    chain = KinematicChain.from_urdf_file(project.urdf_path)
    solver = HIYELXSolver(chain)

    backend = HIYELXForgeBackend(config, kinematic_chain=chain)
    assert backend.urdf_parity_active is True

    test_poses = (
        {j.name: 0.0 for j in chain.joints},
        {j.name: (0.25 if idx % 2 == 0 else -0.3) for idx, j in enumerate(chain.joints)},
        {j.name: (-0.4 + 0.15 * idx) for idx, j in enumerate(chain.joints)},
    )
    for q in test_poses:
        fk_pose = solver.solve_fk(q)
        backend.set_joint_positions_direct(q)
        mj_xyz = backend.end_effector_position_xyz()
        err_m = (
            (fk_pose.x - mj_xyz[0]) ** 2
            + (fk_pose.y - mj_xyz[1]) ** 2
            + (fk_pose.z - mj_xyz[2]) ** 2
        ) ** 0.5
        assert err_m < 0.001, f"URDF FK vs MuJoCo ee_site mismatch: {err_m * 1000:.3f} mm"


def test_forge_conveyor_belt_coulomb_traction_transports_workpiece(tmp_path: Path) -> None:
    project = init_robot_project(
        tmp_path / "conv-cell",
        project_name="Conveyor Cell",
        template="4-dof-arm",
        physics_engine="mujoco",
    )
    config = load_robot_config(project.config_path)
    belt_top_z = 0.14
    box_h = 0.06
    conveyor = SceneConveyor(
        id="infeed_belt",
        label="Infeed Belt",
        position_xyz=(0.55, 0.25, belt_top_z),
        size_xyz=(0.80, 0.24, 0.06),
        yaw_rad=0.0,
        speed_mps=0.22,
        running=True,
        friction=1.2,
    )
    workpiece = DynamicBodySpec(
        id="carton_a",
        label="Carton A",
        shape="box",
        position_xyz=(0.30, 0.25, belt_top_z + box_h * 0.5 + 0.004),
        size_xyz=(0.06, 0.06, box_h),
        mass_kg=0.30,
        friction=1.0,
    )
    backend = HIYELXForgeBackend(
        config,
        conveyors=(conveyor,),
        dynamic_bodies=(workpiece,),
    )
    start_x = backend.read_state().body_pose_by_id("carton_a").position_xyz[0]
    state = backend.read_state()
    for _ in range(50):  # 1.0 second of real conveyor physics
        state = backend.step(0.02)
    pose_end = state.body_pose_by_id("carton_a")
    # Box rides smoothly on the belt surface (+X direction) without falling through deck.
    assert pose_end.position_xyz[0] > start_x + 0.12
    assert pose_end.position_xyz[2] == pytest.approx(belt_top_z + box_h * 0.5, abs=0.01)


def test_forge_controllers_wrist_ft_physical_brake_and_domain_randomization(
    tmp_path: Path,
) -> None:
    project = init_robot_project(
        tmp_path / "ctrl-arm",
        project_name="Control Forge Arm",
        template="4-dof-arm",
        physics_engine="mujoco",
    )
    config = load_robot_config(project.config_path)
    chain = KinematicChain.from_urdf_file(project.urdf_path)

    # 1. Verify Computed Torque, PID+FF, and Impedance all track smoothly in upright workspace.
    j0 = chain.joints[0].name
    j1 = chain.joints[1].name
    j2 = chain.joints[2].name
    j3 = chain.joints[3].name
    smooth_frames = [
        {
            j0: 1.40 + 0.35 * (i / 29.0),
            j1: 0.65 + 0.15 * (i / 29.0),
            j2: 0.55,
            j3: 0.45,
        }
        for i in range(30)
    ]
    for arch in ("computed_torque", "pid_ff", "impedance"):
        report = verify_trajectory_in_forge(
            config,
            smooth_frames,
            dt=0.02,
            kinematic_chain=chain,
            controller=ControllerConfig(architecture=arch),
        )
        assert report.passed is True
        assert report.executed_frames == 30
        assert report.real_time_factor > 1.0
        assert report.stopping_time_ms is not None
        assert report.braking_overshoot_rad is not None

    # 2. Verify live Wrist F/T and physical braking metrics directly on HIYELXForgeBackend.
    backend = HIYELXForgeBackend(
        config,
        kinematic_chain=chain,
        controller=ControllerConfig(architecture="computed_torque", torque_bandwidth_hz=60.0),
    )
    backend.write_command(SimulationCommand(joint_targets_rad={chain.joints[0].name: 1.1}))
    state = backend.read_state()
    for _ in range(10):
        state = backend.step(0.02)
    assert state.wrist_ft is not None
    assert len(state.wrist_ft.force_xyz_n) == 3
    assert state.real_time_factor is not None and state.real_time_factor > 0.0

    stopped = backend.safe_stop("physical brake test", physical_brake=True)
    assert stopped.safe_stopped is True
    assert stopped.stopping_time_ms is not None and stopped.stopping_time_ms >= 0.0
    assert stopped.braking_overshoot_rad is not None and stopped.braking_overshoot_rad >= 0.0
    assert stopped.joint_by_name(chain.joints[0].name).velocity_rad_s == 0.0

    # 3. Verify 5-seed Domain Randomization batch suite passes cleanly.
    dr_summary = run_domain_randomization_suite(
        config,
        smooth_frames,
        spec=DomainRandomizationSpec(seed_count=5, base_seed=101),
        kinematic_chain=chain,
    )
    assert dr_summary.total_runs == 5
    assert dr_summary.passed_runs == 5
    assert dr_summary.pass_rate_pct == 100.0

