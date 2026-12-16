"""Phase 4 (v1.3.4) tests: 50 Hz trajectory streaming, Camera/IMU/Base SDK & portable routes."""

from __future__ import annotations

import asyncio
import json
import math
from pathlib import Path

import pytest

from hiyelx import BasePose2D, Machine, cli
from hiyelx.motion import (
    MotionRouteError,
    MotionRouteSpec,
    dump_motion_route_yaml,
    load_motion_route,
    load_motion_route_from_str,
)
from hiyelx.studio.host import StudioHost

FULL_MACHINE_YAML = """schema_version: "2"
backend: sim
physics_engine: kinematic
robot:
  id: palletizer-101
  name: Palletizer 101
  version: "1.0.0"
components:
  - id: arm-1
    category: actuator
    model: sim.arm
    frame:
      parent: world
      translation: { x: 0, y: 0, z: 0 }
      orientation: { type: ov_degrees, value: { x: 0, y: 0, z: 1, th: 0 } }
    settings:
      arm-model: discobolus-a6
  - id: gripper-1
    category: actuator
    model: sim.gripper
    frame:
      parent: arm-1
      translation: { x: 0, y: 0, z: 196 }
      orientation: { type: ov_degrees, value: { x: 0, y: 0, z: 1, th: 0 } }
    settings:
      grab_delay_ms: 250
  - id: wrist_cam
    category: vision
    model: mock.camera
    frame:
      parent: arm-1
      translation: { x: 40, y: 0, z: 60 }
      orientation: { type: ov_degrees, value: { x: 0, y: 0, z: 1, th: 0 } }
    settings:
      width: 320
      height: 240
      fps: 30
  - id: base_imu
    category: spatial
    model: sim.imu
    frame:
      parent: world
      translation: { x: 0, y: 0, z: 50 }
      orientation: { type: ov_degrees, value: { x: 0, y: 0, z: 1, th: 0 } }
    settings:
      sample_rate_hz: 100.0
"""


@pytest.mark.asyncio
async def test_in_process_camera_imu_base_and_50hz_streaming_parity(tmp_path: Path) -> None:
    robot_yaml = tmp_path / "robot.yaml"
    robot_yaml.write_text(FULL_MACHINE_YAML, encoding="utf-8")

    async with await Machine.connect(robot_yaml) as machine:
        # 1. CameraClient captures deterministic RGB frame via HAL MockCamera
        frame = await machine.camera("wrist_cam").capture()
        assert frame.component == "wrist_cam"
        assert frame.width == 320
        assert frame.height == 240
        assert frame.frame_index == 1
        assert frame.byte_length == 320 * 240 * 3
        assert frame.data is not None and len(frame.data) == frame.byte_length

        # 2. ImuClient reads 9-DOF measurement via HAL SimIMU
        imu = await machine.imu("base_imu").read()
        assert imu.component == "base_imu"
        assert imu.sample_rate_hz == pytest.approx(100.0)
        assert imu.linear_acceleration_mps2[2] == pytest.approx(9.81, abs=0.05)

        # 3. BaseClient updates planar 2D pose cleanly (straight -> spin -> straight -> stop)
        base = machine.base("nike_base")
        assert await base.pose() == BasePose2D(0.0, 0.0, 0.0)
        await base.move_straight(0.5)
        await base.spin(90.0)
        await base.move_straight(0.25)
        pose = await base.pose()
        assert pose.x == pytest.approx(0.5, abs=1e-4)
        assert pose.y == pytest.approx(0.25, abs=1e-4)
        assert pose.theta == pytest.approx(math.pi / 2.0, abs=1e-4)
        stopped = await base.stop()
        assert stopped.last_command == "nike_base.stop"

        # 4. Move to non-singular ready stance, then stream a 50 Hz collision-free trajectory
        await machine.arm("arm-1").move_joints([0, -25, 50, 0, 35, 0], label="ready")
        report = await machine.motion.plan_and_execute(
            0.30,
            0.05,
            0.36,
            frame="gripper-1",
            profile="toppra",
            max_speed=0.75,
            max_stream_points=12,
        )
        assert report.passed is True
        assert report.target_frame == "gripper-1"
        assert report.planned_frames >= 2
        assert 2 <= report.streamed_frames <= 12
        assert len(report.signature_sha256) == 64

        # 5. Backwards-compatible move_to(..., stream=True) also streams cleanly
        final_state = await machine.motion.move_to(
            0.28,
            -0.04,
            0.34,
            frame="gripper-1",
            stream=True,
            max_stream_points=8,
        )
        assert final_state.safe_stopped is False

        # 6. Portable routes/*.yaml execution directly via machine.motion.run_route()
        demo_route = Path("examples/routes/palletizer_demo.yaml")
        route_report = await machine.motion.run_route(demo_route)
        assert route_report.passed is True
        assert route_report.route_id == "palletizer-demo"
        assert route_report.steps_executed == route_report.total_steps == 9
        obj_ids = {obj.id for obj in route_report.final_state.world_objects}
        assert {"pallet-box-0", "pallet-box-1"}.issubset(obj_ids)


@pytest.mark.asyncio
async def test_loopback_studio_host_50hz_streaming_sensors_base_and_route_cli(
    tmp_path: Path,
    capsys: pytest.CaptureFixture[str],
) -> None:
    web_root = tmp_path / "web"
    web_root.mkdir()
    (web_root / "index.html").write_text(
        "<html><body>HIYELX Studio</body></html>",
        encoding="utf-8",
    )

    host = StudioHost(asset_root=web_root)
    await host.start()
    try:
        key_file = tmp_path / "api-key.json"
        key_file.write_text(json.dumps(host.export_credentials(), indent=2), encoding="utf-8")

        async with await Machine.connect(api_key_file=key_file) as machine:
            await machine.send_raw_command(
                {
                    "action": "sync_config",
                    "machine_id": "palletizer-101",
                    "machine_name": "Palletizer 101",
                    "robot_yaml": FULL_MACHINE_YAML,
                    "resources": [
                        {
                            "id": "arm-1",
                            "model": "sim.arm",
                            "category": "actuator",
                            "parent": "world",
                        },
                        {
                            "id": "gripper-1",
                            "model": "sim.gripper",
                            "category": "actuator",
                            "parent": "arm-1",
                        },
                        {
                            "id": "wrist_cam",
                            "model": "mock.camera",
                            "category": "vision",
                            "parent": "arm-1",
                        },
                        {
                            "id": "base_imu",
                            "model": "sim.imu",
                            "category": "spatial",
                            "parent": "world",
                        },
                    ],
                    "joint_names": [
                        "shoulder_pan",
                        "shoulder_lift",
                        "elbow_flex",
                        "wrist_roll",
                        "wrist_pitch",
                        "wrist_yaw",
                    ],
                }
            )

            # Loopback Camera, IMU & Base parity
            cam = await machine.camera("wrist_cam").capture()
            assert cam.width == 320 and cam.height == 240 and cam.frame_index == 1

            await machine.base("nike_base").move_straight(1.0)
            await machine.base("nike_base").spin(180.0)
            pose = await machine.base("nike_base").pose()
            assert pose.x == pytest.approx(1.0, abs=1e-4)
            assert pose.theta == pytest.approx(math.pi, abs=1e-4)

            imu = await machine.imu("base_imu").read()
            assert imu.orientation_xyzw[2] == pytest.approx(math.sin(math.pi / 2), abs=1e-3)

            # Loopback 50 Hz collision-free streaming from non-singular ready stance
            await machine.arm("arm-1").move_joints([0, -25, 50, 0, 35, 0], label="ready")
            stream_rep = await machine.motion.plan_and_execute(
                0.30,
                0.04,
                0.35,
                frame="gripper-1",
                max_stream_points=10,
            )
            assert stream_rep.passed is True
            assert stream_rep.streamed_frames >= 2

        # CLI `hiyelx route run` against the live loopback StudioHost
        rc_run = await asyncio.to_thread(
            cli.main,
            [
                "route",
                "run",
                "examples/routes/palletizer_demo.yaml",
                str(key_file),
                "--json",
            ],
        )
        assert rc_run == cli.SUCCESS
        run_doc = json.loads(capsys.readouterr().out)
        assert run_doc["passed"] is True
        assert run_doc["transport"] == "loopback"
        assert run_doc["steps_executed"] == 9
        assert run_doc["world_object_count"] == 2
    finally:
        await host.close()


def test_route_validation_schema_roundtrip_and_fail_closed_errors(
    tmp_path: Path,
    capsys: pytest.CaptureFixture[str],
) -> None:
    demo_path = Path("examples/routes/palletizer_demo.yaml")
    spec = load_motion_route(demo_path)
    assert isinstance(spec, MotionRouteSpec)
    assert spec.route_id == "palletizer-demo"
    reparsed = load_motion_route_from_str(dump_motion_route_yaml(spec))
    assert reparsed == spec

    # CLI validate succeeds on canonical example route
    assert cli.main(["route", "validate", str(demo_path), "--json"]) == cli.SUCCESS
    val_doc = json.loads(capsys.readouterr().out)
    assert val_doc["valid"] is True
    assert val_doc["step_count"] == 9

    # Fail-closed on unknown YAML fields
    bad_route = tmp_path / "bad_route.yaml"
    bad_route.write_text(
        """schema_version: "1"
route_id: invalid-extra
name: Bad Route
unexpected_key: true
steps:
  - name: step1
    action: zero
""",
        encoding="utf-8",
    )
    with pytest.raises(MotionRouteError):
        load_motion_route(bad_route)

    assert cli.main(["route", "validate", str(bad_route), "--json"]) == cli.FAILURE
    bad_doc = json.loads(capsys.readouterr().out)
    assert bad_doc["valid"] is False

    # Fail-closed on missing coordinates in move_to step
    missing_xyz = tmp_path / "missing_xyz.yaml"
    missing_xyz.write_text(
        """schema_version: "1"
route_id: missing-xyz
name: Missing XYZ
steps:
  - name: broken_move
    action: move_to
    x: 0.3
""",
        encoding="utf-8",
    )
    assert cli.main(["route", "validate", str(missing_xyz)]) == cli.FAILURE
    assert "route validation failed" in capsys.readouterr().err
