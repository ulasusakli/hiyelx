"""Unit & loopback integration tests for the HIYELX Python Coding Standard & smooth motion SDK."""

from __future__ import annotations

import json
import math
from pathlib import Path

import pytest

from hiyelx import (
    HiyelxProgram,
    JointPose,
    Machine,
    MachineCommandError,
    MotionSpeed,
    Pose2D,
    Pose3D,
    RobotCell,
    Workpiece,
)
from hiyelx.studio.host import StudioHost

_DISCOBOLUS_YAML = """schema_version: "2"
robot:
  id: discobolus-a6-01
  name: HIYELX Discobolus A6
  design_ref: community/hiyelx/discobolus-a6@1.0.0
components:
  - id: joint_1
    category: actuator
    model: sim.servo
    bind_to: { joint: joint_1 }
  - id: joint_2
    category: actuator
    model: sim.servo
    depends_on: [joint_1]
    bind_to: { joint: joint_2 }
  - id: joint_3
    category: actuator
    model: sim.servo
    depends_on: [joint_2]
    bind_to: { joint: joint_3 }
  - id: joint_4
    category: actuator
    model: sim.servo
    depends_on: [joint_3]
    bind_to: { joint: joint_4 }
  - id: joint_5
    category: actuator
    model: sim.servo
    depends_on: [joint_4]
    bind_to: { joint: joint_5 }
  - id: joint_6
    category: actuator
    model: sim.servo
    depends_on: [joint_5]
    bind_to: { joint: joint_6 }
  - id: tool_gripper
    category: actuator
    model: sim.gripper
    depends_on: [joint_6]
    bind_to: { mount: tool0 }
"""


def _create_web_root(tmp_path: Path) -> Path:
    root = tmp_path / "web"
    root.mkdir(exist_ok=True)
    (root / "index.html").write_text("<html><body>HIYELX</body></html>", encoding="utf-8")
    return root


def test_spatial_and_speed_value_objects_and_validation() -> None:
    pick = Pose3D(x=0.28, y=-0.10, z=0.16)
    above = pick.above(0.16)
    assert above == Pose3D(x=0.28, y=-0.10, z=0.32)
    assert above.below(0.16) == pick
    assert pick.distance_to(above) == pytest.approx(0.16)

    oriented = pick.with_orientation(pitch_deg=90.0)
    r, p, y = oriented.orientation_rad()
    assert r is None and y is None
    assert p == pytest.approx(math.pi / 2.0)

    wp = Pose2D(x=1.0, y=-0.5, heading_deg=90.0)
    assert wp.heading_rad == pytest.approx(math.pi / 2.0)
    assert wp.offset(dx=0.2, dheading_deg=-90.0) == Pose2D(x=1.2, y=-0.5, heading_deg=0.0)

    jp = JointPose.degrees(0, -30, 45)
    assert jp.as_payload() == [0.0, -30.0, 45.0]
    named = JointPose.from_map({"joint_1": 15.0})
    assert named.as_payload() == {"joint_1": 15.0}

    assert MotionSpeed.PRECISION.max_speed < MotionSpeed.NOMINAL.max_speed
    assert MotionSpeed.NOMINAL.max_speed < MotionSpeed.CRUISE.max_speed
    half = MotionSpeed.NOMINAL.scaled(0.5)
    assert half.max_speed < MotionSpeed.NOMINAL.max_speed
    assert half.duration_scale > MotionSpeed.NOMINAL.duration_scale
    custom = MotionSpeed.custom(0.35, profile="s_curve")
    assert custom.max_speed == pytest.approx(0.35)

    # Validation failure paths
    with pytest.raises(ValueError):
        Pose3D(float("nan"), 0.0, 0.0)
    with pytest.raises(ValueError):
        Pose2D(0.0, float("inf"))
    with pytest.raises(ValueError):
        JointPose()
    with pytest.raises(ValueError):
        Workpiece(id="cube", color="blue")
    with pytest.raises(ValueError):
        Workpiece(id="cube", size_m=(0.0, 0.05, 0.05))
    with pytest.raises(ValueError):
        MotionSpeed.NOMINAL.scaled(0.0)


@pytest.mark.asyncio
async def test_smooth_quintic_arm_gripper_base_streaming_on_studio_host(tmp_path: Path) -> None:
    asset_root = _create_web_root(tmp_path)
    async with StudioHost(asset_root) as host:
        machine = await Machine.connect(host.launch_url)
        async with machine:
            assert machine.is_loopback is True
            before = await machine.state()

            # Smooth joint motion emits multiple interpolated S-curve frames
            after_wave = await machine.arm("arm-1").move_joints(
                [0, -45, -30, 0, 60, 0],
                smooth=True,
                duration_s=0.4,
                rate_hz=20.0,
                realtime=False,
                label="smooth-wave",
            )
            assert after_wave.command_revision >= before.command_revision + 4
            assert after_wave.last_command == "smooth-wave"
            assert after_wave.joint_positions_deg["shoulder_lift"] == pytest.approx(-45.0, abs=0.2)

            # Smooth gripper open/close emits intermediate aperture states
            after_close = await machine.gripper("gripper-1").close(
                smooth=True,
                duration_s=0.25,
                rate_hz=20.0,
                realtime=False,
            )
            assert after_close.gripper_apertures_m["gripper-1"] == pytest.approx(0.0)
            assert after_close.command_revision > after_wave.command_revision + 2

            # Smooth 2D base navigation uses shortest-angle interpolation
            after_drive = await machine.base("mobile-base").move_to(
                0.8,
                -0.4,
                math.radians(-90.0),
                smooth=True,
                duration_s=0.3,
                rate_hz=20.0,
                realtime=False,
                label="dock-a",
            )
            assert after_drive.base_pose_2d.x == pytest.approx(0.8, abs=1e-4)
            assert after_drive.base_pose_2d.y == pytest.approx(-0.4, abs=1e-4)
            assert after_drive.base_pose_2d.theta == pytest.approx(-math.pi / 2.0, abs=1e-4)
            assert after_drive.command_revision > after_close.command_revision + 2

            # Smooth home glides back to 0.0 rad
            after_zero = await machine.arm("arm-1").zero(
                smooth=True,
                duration_s=0.25,
                rate_hz=20.0,
                realtime=False,
            )
            assert all(abs(v) < 1e-5 for v in after_zero.joint_positions_rad.values())

            # Clear safe stop round-trip
            stopped = await machine.safe_stop(reason="operator check")
            assert stopped.safe_stopped is True
            resumed = await machine.clear_safe_stop()
            assert resumed.safe_stopped is False

            # Invalid speed fails closed
            with pytest.raises(MachineCommandError):
                await machine.arm("arm-1").move_joints([0, 0, 0, 0, 0, 0], smooth=True, speed=0.0)


@pytest.mark.asyncio
async def test_hiyelx_program_lifecycle_cli_and_fail_closed_safe_stop(tmp_path: Path) -> None:
    asset_root = _create_web_root(tmp_path)

    pick = Pose3D(x=0.28, y=-0.10, z=0.16)
    place = Pose3D(x=-0.24, y=0.14, z=0.12)
    cube = Workpiece(id="blue-cube", size_m=(0.048, 0.048, 0.048), color="#2563eb")

    class DemoPickPlace(HiyelxProgram):
        name = "demo-pick-and-place"
        default_speed = MotionSpeed.NOMINAL

        async def setup(self, cell: RobotCell) -> None:
            await cell.spawn(cube, at=pick)
            await cell.open_gripper()

        async def run(self, cell: RobotCell) -> None:
            async with cell.step("approach-pick"):
                await cell.move_to(pick.above(0.16), speed=MotionSpeed.CRUISE)
            async with cell.step("grasp-cube"):
                await cell.move_to(pick, speed=MotionSpeed.PRECISION)
                await cell.grasp(cube)
                await cell.dwell(0.1)
            async with cell.step("release-cube"):
                await cell.move_to(place, speed=MotionSpeed.PRECISION)
                await cell.release(cube, at=place, color="#10b981")
                # Regression check: retracting immediately after releasing must not collide
                # with the just-released workpiece at the start pose.
                await cell.move_to(place.above(0.16), speed=MotionSpeed.NOMINAL)

        async def teardown(self, cell: RobotCell) -> None:
            await cell.home(speed=MotionSpeed.NOMINAL)

    error_hook_called = False

    class FailingProgram(HiyelxProgram):
        name = "failing-program"

        async def run(self, cell: RobotCell) -> None:
            async with cell.step("unreachable-move"):
                await cell.move_to(Pose3D(x=4.5, y=0.0, z=0.5))

        async def on_error(self, cell: RobotCell, exc: BaseException) -> None:
            nonlocal error_hook_called
            error_hook_called = True

    async with StudioHost(asset_root) as host:
        key_file = tmp_path / "api-key.json"
        key_file.write_text(json.dumps(host.export_credentials(), indent=2), encoding="utf-8")

        # Sync Discobolus servo-chain config so RobotCell auto-discovers tool_gripper & tool0
        machine = await Machine.connect(api_key_file=key_file)
        async with machine:
            await machine.send_raw_command(
                {
                    "action": "sync_config",
                    "machine_id": "discobolus-a6-01",
                    "machine_name": "HIYELX Discobolus A6",
                    "robot_yaml": _DISCOBOLUS_YAML,
                    "resources": [
                        {
                            "id": f"joint_{i}",
                            "model": "sim.servo",
                            "category": "actuator",
                            "parent": "world",
                        }
                        for i in range(1, 7)
                    ]
                    + [
                        {
                            "id": "tool_gripper",
                            "model": "sim.gripper",
                            "category": "actuator",
                            "parent": "world",
                        }
                    ],
                }
            )

        # 1. Execute via CLI runner (`execute_async`) with --key, --speed, --fast
        report = await DemoPickPlace.execute_async(
            ["--key", str(key_file), "--speed", "0.8", "--fast", "--quiet"]
        )
        assert report.status == "completed"
        assert report.safe_stopped is False
        assert [s.name for s in report.steps] == [
            "approach-pick",
            "grasp-cube",
            "release-cube",
        ]
        assert all(s.status == "ok" for s in report.steps)

        # Verify world object moved to place pose & green color
        verify_machine = await Machine.connect(api_key_file=key_file)
        async with verify_machine:
            live = await verify_machine.state()
            assert live.safe_stopped is False
            placed = next(o for o in live.world_objects if o.id == "blue-cube")
            assert placed.parent == "world"
            assert placed.color == "#10b981"
            assert placed.position_m == pytest.approx((place.x, place.y, place.z))

            # 2. Failing program automatically engages fail-closed safe_stop() and calls on_error()
            fail_report = await FailingProgram().run_program(
                verify_machine,
                realtime=False,
                verbose=False,
            )
            assert fail_report.status == "failed"
            assert fail_report.safe_stopped is True
            assert error_hook_called is True
            assert fail_report.steps[0].name == "unreachable-move"
            assert fail_report.steps[0].status == "failed"
            after_fail = await verify_machine.state()
            assert after_fail.safe_stopped is True


@pytest.mark.asyncio
async def test_hiyelx_program_local_yaml_parity_and_clear_safe_stop(tmp_path: Path) -> None:
    robot_yaml = tmp_path / "robot.yaml"
    robot_yaml.write_text(_DISCOBOLUS_YAML, encoding="utf-8")

    class LocalWaveProgram(HiyelxProgram):
        name = "local-wave"

        async def run(self, cell: RobotCell) -> None:
            async with cell.step("wave"):
                await cell.move_joints(JointPose.degrees(0, -25, 45, 0, 35, 0), duration_s=0.1)
            async with cell.step("home"):
                await cell.home(duration_s=0.1)

    report = await LocalWaveProgram.execute_async(
        ["--config", str(robot_yaml), "--fast", "--quiet"]
    )
    assert report.status == "completed"
    assert [s.name for s in report.steps] == ["wave", "home"]

    async with await Machine.connect(robot_yaml) as local_machine:
        assert local_machine.is_loopback is False
        stopped = await local_machine.safe_stop()
        assert stopped.safe_stopped is True
        resumed = await local_machine.clear_safe_stop()
        assert resumed.safe_stopped is False


@pytest.mark.asyncio
async def test_saved_pose_slots_two_way_sync_and_validation(tmp_path: Path) -> None:
    """Every robot starts with only built-in `Zero` and supports dynamic custom poses 2-way."""
    asset_root = _create_web_root(tmp_path)
    async with StudioHost(asset_root) as host:
        machine = await Machine.connect(host.launch_url)
        async with machine:
            # 1. Only built-in Zero exists by default (clean list, zero dummy poses)
            slots = await machine.poses.list()
            assert [s.slot for s in slots] == [1]
            assert [s.name for s in slots] == ["Zero"]

            # 2. Add a custom pose via high-level RobotCell and glide smoothly to it by name
            cell = await RobotCell.from_machine(machine, realtime=False, verbose=False)
            saved = await cell.add_pose(
                "Conveyor Pick",
                JointPose.degrees(25.0, -40.0, 62.0, 0.0, 58.0, 0.0),
            )
            assert saved.slot == 2
            assert saved.name == "Conveyor Pick"
            assert saved.updated_by == "python_sdk"
            assert saved.joints_deg["shoulder_pan"] == pytest.approx(25.0)
            assert saved.joints_deg["shoulder_lift"] == pytest.approx(-40.0)
            assert saved.joints_deg["elbow_flex"] == pytest.approx(62.0)

            after_pick = await cell.go_to_pose("Conveyor Pick", duration_s=0.1)
            assert after_pick.joint_positions_deg["shoulder_pan"] == pytest.approx(25.0, abs=0.2)
            assert after_pick.joint_positions_deg["shoulder_lift"] == pytest.approx(-40.0, abs=0.2)
            assert after_pick.joint_positions_deg["elbow_flex"] == pytest.approx(62.0, abs=0.2)

            # 3. Capture current live pose into a new custom pose without passing angles
            captured = await cell.add_pose("Captured Drop")
            assert captured.slot == 3
            assert captured.name == "Captured Drop"
            assert captured.joints_deg["shoulder_pan"] == pytest.approx(25.0, abs=0.2)

            # 4. Pro-scale unlimited custom poses (6+ custom poses supported on StudioHost)
            for idx in range(4, 9):
                extra = await cell.add_pose(
                    f"Station {idx}",
                    JointPose.degrees(float(idx * 5), -20.0, 40.0, 0.0, 30.0, 0.0),
                )
                assert extra.slot == idx
            assert len(await machine.poses.list()) == 8

            # 5. Delete custom pose cleanly; built-in Zero stays protected
            await cell.delete_pose("Captured Drop")
            with pytest.raises(MachineCommandError):
                await machine.poses.get("Captured Drop")
            with pytest.raises(MachineCommandError):
                await cell.delete_pose("Zero")
            with pytest.raises(MachineCommandError):
                await cell.delete_pose(1)

            # 6. Glide back to built-in Zero
            after_zero = await cell.go_to_pose("Zero", duration_s=0.1)
            assert all(abs(v) < 1e-4 for v in after_zero.joint_positions_rad.values())

            # 7. Studio UI sync (`sync_named_poses`) round-trips cleanly & preserves Zero
            await machine.send_raw_command(
                {
                    "action": "sync_named_poses",
                    "poses": [
                        {
                            "slot": 1,
                            "name": "Zero",
                            "joints_deg": [0, 0, 0, 0, 0, 0],
                            "source": "studio",
                        },
                        {
                            "slot": 2,
                            "name": "Bench Home",
                            "joints_deg": [0, -30, 45, 0, 45, 0],
                            "source": "studio",
                        },
                    ],
                }
            )
            studio_slot = await machine.poses.get("Bench Home")
            assert studio_slot.slot == 2
            assert studio_slot.updated_by == "studio"

            # 8. Validation failure paths fail closed
            with pytest.raises(MachineCommandError):
                await machine.poses.save(0, "Invalid", [0, 0, 0, 0, 0, 0])
            with pytest.raises(MachineCommandError):
                await machine.poses.save(200, "Invalid", [0, 0, 0, 0, 0, 0])
            with pytest.raises(MachineCommandError):
                await machine.poses.save(2, "   ", [0, 0, 0, 0, 0, 0])
            with pytest.raises(MachineCommandError):
                await machine.poses.get("Nonexistent Pose")

    # 9. Offline local robot.yaml parity (Zero-only default, add/go_to/delete, protect Zero)
    robot_yaml = tmp_path / "robot.yaml"
    robot_yaml.write_text(_DISCOBOLUS_YAML, encoding="utf-8")
    async with await Machine.connect(robot_yaml) as local_machine:
        local_cell = await RobotCell.from_machine(local_machine, realtime=False, verbose=False)
        local_slots = await local_cell.poses.list()
        assert [s.name for s in local_slots] == ["Zero"]
        await local_cell.add_pose(
            "Local Inspect",
            JointPose.degrees(10.0, -20.0, 35.0, 0.0, 40.0, 0.0),
        )
        local_after = await local_cell.go_to_pose("Local Inspect", duration_s=0.1)
        assert local_after.joint_positions_deg["joint_1"] == pytest.approx(10.0, abs=0.2)
        assert local_after.joint_positions_deg["joint_2"] == pytest.approx(-20.0, abs=0.2)
        await local_cell.delete_pose("Local Inspect")
        assert [s.name for s in await local_cell.poses.list()] == ["Zero"]
        with pytest.raises(MachineCommandError):
            await local_cell.delete_pose("Zero")


@pytest.mark.asyncio
async def test_environment_obstacle_sync_and_live_observe_run_recording(tmp_path: Path) -> None:
    """Working Environment obstacles block colliding paths and programs record to Observe."""
    import asyncio
    from typing import Any, cast
    from urllib.request import Request, urlopen

    def _fetch_json(url: str, headers: dict[str, str]) -> dict[str, Any]:
        with urlopen(Request(url, headers=headers), timeout=5.0) as resp:
            return cast(dict[str, Any], json.loads(resp.read().decode("utf-8")))

    asset_root = _create_web_root(tmp_path)
    async with StudioHost(asset_root) as host:
        machine = await Machine.connect(host.launch_url)
        async with machine:
            # 1. Sync a blocking Working Environment obstacle directly at target (0.28, -0.10, 0.16)
            await machine.send_raw_command(
                {
                    "action": "sync_environment",
                    "obstacles": [
                        {
                            "id": "obs-blocker",
                            "name": "Safety Wall Blocker",
                            "shape": "box",
                            "position_m": [0.28, -0.10, 0.16],
                            "size_m": [0.20, 0.20, 0.20],
                        }
                    ],
                }
            )
            with pytest.raises(MachineCommandError, match="motion_collision"):
                await machine.motion.plan_and_execute(
                    0.28,
                    -0.10,
                    0.16,
                    frame="tool0",
                    realtime=False,
                )

            # 2. Switch to a clear divider; HiyelxProgram succeeds & auto-records to Observe
            await machine.send_raw_command(
                {
                    "action": "sync_environment",
                    "obstacles": [
                        {
                            "id": "obs-divider-wall",
                            "name": "Safety Divider Prism",
                            "shape": "box",
                            "position_m": [0.0, 0.29, 0.09],
                            "size_m": [0.055, 0.16, 0.18],
                        }
                    ],
                }
            )

            class RecordedCellProgram(HiyelxProgram):
                name = "observe-recorded-cycle"

                async def run(self, cell: RobotCell) -> None:
                    async with cell.step("reach-clear"):
                        await cell.move_to(Pose3D(x=0.28, y=-0.10, z=0.24))
                    async with cell.step("return-zero"):
                        await cell.go_to_pose("Zero", duration_s=0.1)

            report = await RecordedCellProgram().run_program(
                machine,
                realtime=False,
                verbose=False,
            )
            assert report.status == "completed"

            # 3. Verify GET /api/v1/history/runs + /replay expose live program & collision fault
            token = str(host.export_credentials()["key"])
            headers = {"X-HIYELX-Studio-Capability": token}
            runs_doc = await asyncio.to_thread(
                _fetch_json,
                f"{host.origin}/api/v1/history/runs",
                headers,
            )
            runs = cast(list[dict[str, Any]], runs_doc["runs"])
            assert len(runs) >= 2
            latest_run = next(r for r in runs if r["session_id"] == "observe-recorded-cycle")
            assert latest_run["result"] == "completed"
            assert latest_run["event_count"] >= 4

            timeline_doc = await asyncio.to_thread(
                _fetch_json,
                f"{host.origin}/api/v1/history/runs/{latest_run['run_id']}/replay",
                headers,
            )
            assert timeline_doc["fault_count"] == 0
            frames = cast(list[dict[str, Any]], timeline_doc["frames"])
            event_types = [str(f["event_type"]) for f in frames]
            assert "program_start" in event_types
            assert "program_step" in event_types
            assert "program_finish" in event_types

            # Verify the earlier collision fault was recorded too
            fault_run = next(r for r in runs if r["result"] == "runtime_failed")
            fault_timeline = await asyncio.to_thread(
                _fetch_json,
                f"{host.origin}/api/v1/history/runs/{fault_run['run_id']}/replay",
                headers,
            )
            assert int(fault_timeline["fault_count"]) >= 1
            fault_frames = cast(list[dict[str, Any]], fault_timeline["frames"])
            assert any(f["fault_code"] == "MOTION_COLLISION" for f in fault_frames)

    # 4. Offline local robot.yaml parity for sync_environment collision enforcement
    robot_yaml = tmp_path / "robot.yaml"
    robot_yaml.write_text(_DISCOBOLUS_YAML, encoding="utf-8")
    async with await Machine.connect(robot_yaml) as local_machine:
        await local_machine.send_raw_command(
            {
                "action": "sync_environment",
                "obstacles": [
                    {
                        "id": "local-blocker",
                        "name": "Local Blocker",
                        "shape": "box",
                        "position_m": [0.28, -0.10, 0.16],
                        "size_m": [0.20, 0.20, 0.20],
                    }
                ],
            }
        )
        with pytest.raises(MachineCommandError):
            await local_machine.motion.plan_and_execute(
                0.28,
                -0.10,
                0.16,
                frame="tool0",
                realtime=False,
            )
