"""Unit and integration tests for v1.23 hiyelx.Machine SDK & StudioHost loopback bridge."""

from __future__ import annotations

import asyncio
import json
import math
import socket
import stat
from pathlib import Path
from typing import Any, cast
from urllib.parse import urlsplit
from urllib.request import Request, urlopen

import pytest

from hiyelx import (
    Machine,
    MachineCommandError,
    MachineConnectionError,
    WorldObjectState,
)
from hiyelx.studio.host import CAPABILITY_HEADER, StudioHost, StudioHostConfigurationError
from hiyelx.studio.launcher import STUDIO_ASSET_NAMES, launch_studio


def _fetch_host_json(url: str, token: str) -> dict[str, Any]:
    req = Request(url, headers={CAPABILITY_HEADER: token})
    with urlopen(req, timeout=5.0) as resp:  # noqa: S310
        return json.loads(resp.read().decode("utf-8"))


def _create_asset_root(tmp_path: Path) -> Path:
    root = tmp_path / "studio_assets"
    root.mkdir(mode=0o700)
    for name in STUDIO_ASSET_NAMES:
        (root / name).write_bytes(b"/* test */\n")
    return root


def _extract_token(launch_url: str) -> str:
    fragment = urlsplit(launch_url).fragment
    assert fragment.startswith("capability=")
    return fragment[len("capability=") :]


@pytest.mark.asyncio
async def test_machine_sdk_controls_studio_host_loopback_end_to_end(tmp_path: Path) -> None:
    asset_root = _create_asset_root(tmp_path)
    async with StudioHost(asset_root) as host:
        token = _extract_token(host.launch_url)
        key_file = tmp_path / "api-key.json"
        key_file.write_text(
            json.dumps({"key_id": "machine-default", "key": token}),
            encoding="utf-8",
        )

        # Connect using launch_url fragment auto-extraction first and sync active Studio config.
        async with await Machine.connect(host.launch_url) as studio_sync_client:
            synced = await studio_sync_client.send_raw_command(
                {
                    "action": "sync_config",
                    "machine_id": "palletizer-101",
                    "machine_name": "palletizer-101",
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
            assert synced.revision == 1
            # sync_config must NOT advance command_revision (prevents Studio feedback loops).
            assert synced.command_revision == 0

        # Connect as an external Python developer script using origin + api-key.json.
        async with await Machine.connect(host.origin, api_key_file=key_file) as machine:
            assert await machine.resources() == ["arm-1", "gripper-1"]
            details = await machine.resource_details()
            assert details[1].id == "gripper-1"
            assert details[1].parent == "arm-1"

            arm = machine.arm("arm-1")
            after_wave = await arm.move_joints([0, -45, -30, 0, 60, 0], label="wave")
            assert after_wave.command_revision == 1
            assert after_wave.last_command == "wave"
            assert after_wave.last_source == "python_sdk"
            assert after_wave.joint_positions_deg["shoulder_lift"] == pytest.approx(-45.0, abs=0.05)
            assert after_wave.joint_positions_deg["elbow_flex"] == pytest.approx(-30.0, abs=0.05)
            assert after_wave.joint_positions_deg["wrist_pitch"] == pytest.approx(60.0, abs=0.05)
            assert after_wave.joint_positions_rad["elbow_flex"] == pytest.approx(
                math.radians(-30.0),
                abs=1e-4,
            )

            deg_pos = await arm.joint_positions(units="deg")
            assert deg_pos["wrist_pitch"] == pytest.approx(60.0, abs=0.05)

            gripper = machine.gripper("gripper-1")
            closed = await gripper.close()
            assert closed.gripper_apertures_m["gripper-1"] == pytest.approx(0.0)
            assert closed.last_command == "gripper-1.close"

            mid = await gripper.set_aperture(0.035)
            assert mid.gripper_apertures_m["gripper-1"] == pytest.approx(0.035)

            opened = await gripper.open()
            assert opened.gripper_apertures_m["gripper-1"] == pytest.approx(0.08)

            zeroed = await arm.zero()
            assert all(v == 0.0 for v in zeroed.joint_positions_rad.values())
            assert zeroed.last_command == "arm-1.zero"

            stopped = await machine.safe_stop(reason="operator_test")
            assert stopped.safe_stopped is True
            assert stopped.last_command == "safe_stop:operator_test"


@pytest.mark.asyncio
async def test_machine_sdk_and_host_bridge_fail_closed_on_invalid_inputs(tmp_path: Path) -> None:
    # Reject non-loopback or credentialed URLs before any socket opens.
    with pytest.raises(MachineConnectionError):
        await Machine.connect("https://app.hiyelx.com:443", api_key="a" * 43)

    with pytest.raises(MachineConnectionError):
        await Machine.connect("http://localhost:8080", api_key="a" * 43)

    asset_root = _create_asset_root(tmp_path)
    async with StudioHost(asset_root) as host:
        # Reject wrong 43-char capability token (HTTP 403).
        with pytest.raises(MachineConnectionError, match="request_rejected"):
            await Machine.connect(host.origin, api_key="x" * 43)

        # Verify raw HTTP method/capability enforcement on new bridge routes.
        reader, writer = await __import__("asyncio").open_connection(*host.address)
        try:
            raw_get_cmd = (
                f"GET /api/v1/machine/command HTTP/1.1\r\n"
                f"Host: 127.0.0.1:{host.address[1]}\r\n"
                f"{CAPABILITY_HEADER}: {_extract_token(host.launch_url)}\r\n"
                f"\r\n"
            ).encode("ascii")
            writer.write(raw_get_cmd)
            await writer.drain()
            raw_resp = await reader.read()
            assert raw_resp.startswith(b"HTTP/1.1 405 Method Not Allowed")
            assert b"Allow: POST\r\n" in raw_resp
        finally:
            writer.close()
            await writer.wait_closed()

        reader2, writer2 = await __import__("asyncio").open_connection(*host.address)
        try:
            raw_unauth = (
                f"GET /api/v1/machine/state HTTP/1.1\r\n"
                f"Host: 127.0.0.1:{host.address[1]}\r\n"
                f"\r\n"
            ).encode("ascii")
            writer2.write(raw_unauth)
            await writer2.drain()
            raw_resp2 = await reader2.read()
            assert raw_resp2.startswith(b"HTTP/1.1 403 Forbidden")
        finally:
            writer2.close()
            await writer2.wait_closed()

        async with await Machine.connect(host.launch_url) as machine:
            arm = machine.arm("arm-1")
            with pytest.raises(MachineCommandError):
                await arm.move_joints([float("nan"), 0, 0, 0, 0, 0])
            with pytest.raises(MachineCommandError):
                await arm.move_joints([9999.0, 0, 0, 0, 0, 0])
            with pytest.raises(MachineCommandError):
                await machine.gripper("gripper-1").set_aperture(-0.05)


@pytest.mark.asyncio
async def test_machine_sdk_runs_local_robot_yaml_in_process_with_parity(tmp_path: Path) -> None:
    robot_yaml = tmp_path / "robot.yaml"
    robot_yaml.write_text(
        """schema_version: "2"
robot:
  id: palletizer-101
  name: Palletizer 101
  version: "1.0.0"
backend: sim
physics_engine: kinematic
runtime:
  tick_rate_hz: 50
  log_level: INFO
components:
  - id: arm-1
    category: actuator
    model: sim.arm
    depends_on: []
    frame:
      parent: world
      translation: { x: 0, y: 0, z: 0 }
      orientation:
        type: ov_degrees
        value: { x: 0, y: 0, z: 1, th: 0 }
    settings:
      arm-model: discobolus-a6
      simulate-time: true
      speed: 1.5
  - id: gripper-1
    category: actuator
    model: sim.gripper
    depends_on: []
    frame:
      parent: arm-1
      translation: { x: 0, y: 0, z: 196 }
      orientation:
        type: ov_degrees
        value: { x: 0, y: 0, z: 1, th: 0 }
    settings:
      min_aperture_m: 0.0
      max_aperture_m: 0.08
      max_force_n: 40.0
      grab_delay_ms: 250
""",
        encoding="utf-8",
    )

    async with await Machine.connect(robot_yaml) as machine:
        assert await machine.resources() == ["arm-1", "gripper-1"]
        arm = machine.arm("arm-1")
        moved = await arm.move_joints([10, -45, -30, 0, 60, 0])
        assert moved.joint_positions_deg["shoulder_pan"] == pytest.approx(10.0, abs=0.05)
        assert moved.joint_positions_deg["shoulder_lift"] == pytest.approx(-45.0, abs=0.05)

        gripper = machine.gripper("gripper-1")
        closed = await gripper.close()
        assert closed.gripper_apertures_m["gripper-1"] == pytest.approx(0.0)
        opened = await gripper.open()
        assert opened.gripper_apertures_m["gripper-1"] == pytest.approx(0.08)

        zeroed = await arm.zero()
        assert all(v == 0.0 for v in zeroed.joint_positions_rad.values())

        stopped = await machine.safe_stop()
        assert stopped.safe_stopped is True

        # Verify in-process WorldClient parity (set_box -> attach_box -> remove -> clear).
        after_spawn = await machine.world.set_box(
            "box-0",
            0.35,
            0.0,
            0.04,
            size_m=(0.08, 0.08, 0.08),
            color="#2563eb",
        )
        assert len(after_spawn.world_objects) == 1
        assert after_spawn.world_objects[0].parent == "world"

        after_attach = await machine.world.attach_box("box-0", parent="gripper-1", z_offset_m=0.04)
        assert after_attach.world_objects[0].parent == "gripper-1"
        assert after_attach.world_objects[0].position_m == pytest.approx((0.0, 0.0, 0.04))

        after_clear = await machine.world.clear()
        assert after_clear.world_objects == ()


@pytest.mark.asyncio
async def test_world_client_and_credentials_export_end_to_end(tmp_path: Path) -> None:
    # Reserve one free loopback port so fixed-port binding is deterministic.
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
        probe.bind(("127.0.0.1", 0))
        free_port = int(probe.getsockname()[1])

    creds_path = tmp_path / "api-key.json"
    ready_event = asyncio.Event()
    stop_event = asyncio.Event()

    async def wait_for_stop() -> None:
        await stop_event.wait()

    async def run_launcher() -> None:
        await launch_studio(
            browser_opener=lambda _url: True,
            ready_callback=ready_event.set,
            shutdown_waiter=wait_for_stop,
            port=free_port,
            credentials_path=creds_path,
        )

    launcher_task = asyncio.create_task(run_launcher())
    try:
        await asyncio.wait_for(ready_event.wait(), timeout=5.0)
        assert creds_path.is_file()
        mode = stat.S_IMODE(creds_path.stat().st_mode)
        assert mode == 0o600
        creds_doc = json.loads(creds_path.read_text(encoding="utf-8"))
        assert creds_doc["address"] == f"http://127.0.0.1:{free_port}"
        assert creds_doc["key_id"] == "machine-default"
        assert len(creds_doc["key"]) == 43

        # Zero-boilerplate connect using ONLY api_key_file (address read from api-key.json).
        async with await Machine.connect(api_key_file=creds_path) as machine:
            assert machine.address == f"http://127.0.0.1:{free_port}"

            spawned = await machine.world.set_box(
                "box-1",
                0.42,
                -0.12,
                0.05,
                size_m=(0.09, 0.09, 0.09),
                color="#10b981",
                label="Blue Crate",
            )
            assert spawned.last_command == "world.set:box-1"
            assert spawned.last_source == "python_sdk"
            assert len(spawned.world_objects) == 1
            box = spawned.world_objects[0]
            assert isinstance(box, WorldObjectState)
            assert box.id == "box-1"
            assert box.parent == "world"
            assert box.position_m == pytest.approx((0.42, -0.12, 0.05))
            assert box.color == "#10b981"

            attached = await machine.world.attach_box(
                "box-1",
                parent="gripper-1",
                z_offset_m=0.045,
                size_m=(0.09, 0.09, 0.09),
                color="#10b981",
            )
            assert attached.world_objects[0].parent == "gripper-1"
            assert attached.world_objects[0].position_m == pytest.approx((0.0, 0.0, 0.045))

            listed = await machine.world.objects()
            assert len(listed) == 1 and listed[0].id == "box-1"

            # Fail-closed validation on invalid world object arguments.
            with pytest.raises(MachineCommandError):
                await machine.world.set_box("bad-box", float("nan"), 0.0, 0.0)
            with pytest.raises(MachineCommandError):
                await machine.world.set_box("bad-size", 0.1, 0.0, 0.1, size_m=(0.0, 0.1, 0.1))
            with pytest.raises(MachineCommandError):
                await machine.world.set_box("bad-color", 0.1, 0.0, 0.1, color="not-a-hex")

            removed = await machine.world.remove("box-1")
            assert removed.world_objects == ()

            await machine.world.set_box("box-2", 0.2, 0.2, 0.04)
            cleared = await machine.world.clear()
            assert cleared.world_objects == ()
    finally:
        stop_event.set()
        await asyncio.wait_for(launcher_task, timeout=5.0)


@pytest.mark.asyncio
async def test_machine_connect_rejects_placeholder_api_key_and_invalid_host_port(
    tmp_path: Path,
) -> None:
    placeholder_key = tmp_path / "api-key.json"
    placeholder_key.write_text(
        json.dumps(
            {
                "address": "http://127.0.0.1:8765",
                "key_id": "machine-default",
                "key": "paste-your-key-here",
            }
        ),
        encoding="utf-8",
    )
    with pytest.raises(MachineConnectionError, match="placeholder"):
        await Machine.connect(api_key_file=placeholder_key)

    legacy_fake_key = tmp_path / "legacy-key.json"
    legacy_fake_key.write_text(
        json.dumps(
            {
                "address": "http://127.0.0.1:8765",
                "key_id": "machine-default",
                "key": "hx_local_machine_12345678",
            }
        ),
        encoding="utf-8",
    )
    with pytest.raises(MachineConnectionError, match="--write-credentials api-key.json"):
        await Machine.connect(api_key_file=legacy_fake_key)

    asset_root = _create_asset_root(tmp_path)
    with pytest.raises(StudioHostConfigurationError):
        StudioHost(asset_root, port=70000)


@pytest.mark.asyncio
async def test_loopback_pick_and_place_grasp_exemption_error_codes_and_long_safe_stop(
    tmp_path: Path,
) -> None:
    """Verify full servo-chain Pick & Place, grasp exemption, sanitized errors, and safe_stop."""
    asset_root = _create_asset_root(tmp_path)
    disco_yaml = """schema_version: "2"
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
    async with StudioHost(asset_root) as host:
        machine = await Machine.connect(host.launch_url)
        async with machine:
            await machine.send_raw_command(
                {
                    "action": "sync_config",
                    "machine_id": "discobolus-a6-01",
                    "machine_name": "HIYELX Discobolus A6",
                    "robot_yaml": disco_yaml,
                    "resources": [
                        {
                            "id": f"joint_{idx}",
                            "model": "sim.servo",
                            "category": "actuator",
                            "parent": "world",
                        }
                        for idx in range(1, 7)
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
            assert await machine.motion.frames() == ("tool0",)

            pick_pos = (0.28, -0.10, 0.16)
            place_pos = (-0.24, 0.14, 0.12)
            safe_z = 0.32

            await machine.world.set_box(
                "blue-cube",
                *pick_pos,
                size_m=(0.048, 0.048, 0.048),
                color="#2563eb",
            )
            await machine.gripper("tool_gripper").open()
            await machine.motion.move_to(
                pick_pos[0], pick_pos[1], safe_z, frame="tool0", stream=True, label="pre-pick"
            )
            # Moving directly to the small graspable workpiece succeeds without false self-block.
            await machine.motion.move_to(*pick_pos, frame="tool0", stream=True, label="pick")
            await machine.gripper("tool_gripper").close()
            await machine.world.attach_box(
                "blue-cube",
                parent="tool_gripper",
                z_offset_m=0.04,
                size_m=(0.048, 0.048, 0.048),
            )
            await machine.motion.move_to(
                pick_pos[0], pick_pos[1], safe_z, frame="tool0", stream=True, label="lift"
            )
            await machine.motion.move_to(
                place_pos[0], place_pos[1], safe_z, frame="tool0", stream=True, label="pre-place"
            )
            await machine.motion.move_to(*place_pos, frame="tool0", stream=True, label="place")
            await machine.gripper("tool_gripper").open()
            await machine.world.set_box(
                "blue-cube",
                *place_pos,
                size_m=(0.048, 0.048, 0.048),
                color="#10b981",
            )
            final = await machine.arm("arm-1").zero()
            assert final.safe_stopped is False

            # Large barrier world objects still fail closed with motion_collision.
            await machine.world.set_box(
                "safety-wall",
                0.28,
                -0.10,
                0.20,
                size_m=(0.35, 0.35, 0.35),
                color="#ef4444",
            )
            with pytest.raises(MachineCommandError, match="motion_collision"):
                await machine.motion.move_to(0.28, -0.10, 0.20, frame="tool0", stream=True)

            # Invalid frame & unreachable pose return clear sanitized error codes.
            with pytest.raises(MachineCommandError, match="invalid_frame"):
                await machine.motion.move_to(0.28, -0.10, 0.32, frame="joint_1", stream=True)
            with pytest.raises(MachineCommandError, match="target_unreachable"):
                await machine.motion.move_to(4.0, 0.0, 0.5, frame="tool0", stream=True)

            # Emergency safe_stop must never reject long/multiline reason strings.
            long_reason = "pick_and_place error: " + ("detail " * 25) + "\nsecond line"
            stopped = await machine.safe_stop(reason=long_reason)
            assert stopped.safe_stopped is True
            assert stopped.last_command is not None
            assert stopped.last_command.startswith("safe_stop:pick_and_place error:")

            # Recorded live runs carry machine_id and 3D pose/gripper/world snapshots for Replay.
            await machine.clear_safe_stop()
            await machine.send_raw_command(
                {
                    "action": "record_run_event",
                    "event": "start",
                    "program_name": "discobolus-demo",
                }
            )
            await machine.arm("arm-1").move_joints({"joint_1": 25.0}, units="deg", label="step-1")
            await machine.gripper("tool_gripper").close()
            await machine.send_raw_command(
                {
                    "action": "record_run_event",
                    "event": "finish",
                    "program_name": "discobolus-demo",
                    "status": "completed",
                }
            )
            token = _extract_token(host.launch_url)
            runs_doc = await asyncio.to_thread(
                _fetch_host_json, f"{host.origin}/api/v1/history/runs", token
            )
            runs_list = cast(list[dict[str, Any]], runs_doc["runs"])
            demo_run = next(r for r in runs_list if r["session_id"] == "discobolus-demo")
            assert demo_run["machine_id"] == "discobolus-a6-01"
            replay_doc = await asyncio.to_thread(
                _fetch_host_json,
                f"{host.origin}/api/v1/history/runs/{demo_run['run_id']}/replay",
                token,
            )
            frames = cast(list[dict[str, Any]], replay_doc["frames"])
            assert len(frames) >= 3
            assert any(
                isinstance(f.get("joint_positions_rad"), dict)
                and abs(float(cast(dict[str, float], f["joint_positions_rad"]).get("joint_1", 0.0)))
                > 0.3
                for f in frames
            )
            assert any(f.get("gripper_aperture_m") == 0.0 for f in frames)


@pytest.mark.asyncio
async def test_sim_arm_joint_alias_parity_moves_synced_studio_joints(tmp_path: Path) -> None:
    """Studio syncs Discobolus A6 (`joint_1..joint_6`) with `sim.arm` + `gripper-1`;
    `plan_and_execute` and dict `move_joints` must drive `joint_1..joint_6` directly
    without freezing them at 0.0 behind duplicate `shoulder_pan..wrist_yaw` ghost keys.
    """
    asset_root = _create_asset_root(tmp_path)
    key_file = tmp_path / "api-key.json"
    robot_yaml = """schema_version: "2"
physics_engine: mujoco
robot:
  id: uyas
  name: Uyaş
  version: "2.0.0"
  design_ref: community/hiyelx/discobolus-a6@1.0.0
runtime:
  tick_rate_hz: 50
  log_level: INFO
  history_retention_days: 14
components:
  - id: arm-1
    category: actuator
    model: sim.arm
    depends_on: []
    frame:
      parent: world
      translation: { x: 0, y: 0, z: 0 }
      orientation: { type: ov_degrees, value: { x: 0, y: 0, z: 1, th: 0 } }
    settings:
      arm-model: discobolus-a6
  - id: gripper-1
    category: actuator
    model: sim.gripper
    depends_on: [arm-1]
    frame:
      parent: arm-1
      translation: { x: 0, y: 0, z: 196 }
      orientation: { type: ov_degrees, value: { x: 0, y: 0, z: 1, th: 0 } }
    settings:
      min_aperture_m: 0.0
      max_aperture_m: 0.08
      max_force_n: 36.0
"""
    studio_joints = ["joint_1", "joint_2", "joint_3", "joint_4", "joint_5", "joint_6"]

    async with StudioHost(asset_root) as host:
        key_file.write_text(json.dumps(host.export_credentials()), encoding="utf-8")

        async with await Machine.connect(host.origin, api_key_file=key_file) as sync_client:
            await sync_client.send_raw_command(
                {
                    "action": "sync_config",
                    "machine_id": "machine-uyas",
                    "machine_name": "Uyaş",
                    "robot_yaml": robot_yaml,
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
                    ],
                    "joint_names": studio_joints,
                }
            )

        async with await Machine.connect(host.origin, api_key_file=key_file) as machine:
            report = await machine.motion.plan_and_execute(
                0.24,
                -0.12,
                0.184,
                frame="gripper-1",
                realtime=False,
                label="approach-pick",
            )
            assert report.streamed_frames >= 2
            snap = await machine.state()
            assert list(snap.joint_names) == studio_joints
            assert "shoulder_pan" not in snap.joint_positions_rad
            assert any(abs(snap.joint_positions_rad[j]) > 0.05 for j in studio_joints)

            # Explicit dict move_joints using preset alias names must also update joint_1..joint_6.
            alias_moved = await machine.arm("arm-1").move_joints(
                {
                    "shoulder_pan": 20.0,
                    "shoulder_lift": -30.0,
                    "elbow_flex": 55.0,
                    "wrist_roll": 0.0,
                    "wrist_pitch": 45.0,
                    "wrist_yaw": 0.0,
                },
                units="deg",
                label="alias-wave",
            )
            assert list(alias_moved.joint_names) == studio_joints
            assert alias_moved.joint_positions_deg["joint_1"] == pytest.approx(20.0, abs=0.05)
            assert alias_moved.joint_positions_deg["joint_2"] == pytest.approx(-30.0, abs=0.05)
            assert alias_moved.joint_positions_deg["joint_3"] == pytest.approx(55.0, abs=0.05)
            assert alias_moved.joint_positions_deg["joint_5"] == pytest.approx(45.0, abs=0.05)

            # Programmatic saved pose management stays aligned with the active joint_names.
            saved = await machine.poses.add("Ready", [0.0, -30.0, 55.0, 0.0, 45.0, 0.0])
            assert saved.name == "Ready"
            assert saved.joints_deg["joint_2"] == pytest.approx(-30.0, abs=0.05)
            listed = await machine.poses.list()
            assert any(p.name == "Ready" for p in listed)


@pytest.mark.asyncio
async def test_discrete_mobile_manipulator_world_ik_and_large_observe_replay(
    tmp_path: Path,
) -> None:
    """Discrete mobile manipulators honor authored frame.translation & world-to-base IK,
    and long 200+ frame IDE runs serialize cleanly over /api/v1/history/runs/<id>/replay
    without hitting 503 payload limits or dropping program_finish.
    """
    from hiyelx.config.v2 import load_robot_config_from_str
    from hiyelx.motion.frames import extract_frame_obstacles, list_controllable_target_frames
    from hiyelx.motion.studio_bridge import chain_from_robot_config

    asset_root = tmp_path / "assets"
    asset_root.mkdir()
    key_file = tmp_path / "orion.key.json"

    orion_yaml = """schema_version: "2"
backend: sim
physics_engine: mujoco
robot:
  id: orion-m6-logistics
  name: Orion M6 Mobile Logistics
  version: "1.0.0"
runtime:
  tick_rate_hz: 50
  log_level: INFO
  history_retention_days: 7
components:
  - id: chassis_imu
    category: spatial
    model: sim.imu
    depends_on: []
    frame:
      parent: world
      translation: { x: 0, y: 0, z: 140 }
      orientation: { type: ov_degrees, value: { x: 0, y: 0, z: 1, th: 0 } }
      geometry: { type: box, x: 560, y: 420, z: 200 }
    settings: {}
  - id: wheel_left
    category: actuator
    model: sim.bldc
    depends_on: [chassis_imu]
    frame:
      parent: chassis_imu
      translation: { x: 0, y: 210, z: -45 }
      orientation: { type: ov_degrees, value: { x: 0, y: 0, z: 1, th: 0 } }
      geometry: { type: box, x: 180, y: 55, z: 180 }
    settings: { wheel_radius_m: 0.095, max_rpm: 120 }
  - id: wheel_right
    category: actuator
    model: sim.bldc
    depends_on: [chassis_imu]
    frame:
      parent: chassis_imu
      translation: { x: 0, y: -210, z: -45 }
      orientation: { type: ov_degrees, value: { x: 0, y: 0, z: 1, th: 0 } }
      geometry: { type: box, x: 180, y: 55, z: 180 }
    settings: { wheel_radius_m: 0.095, max_rpm: 120 }
  - id: arm_waist
    category: actuator
    model: sim.servo
    depends_on: [chassis_imu]
    frame:
      parent: chassis_imu
      translation: { x: 90, y: 0, z: 120 }
      orientation: { type: ov_degrees, value: { x: 0, y: 0, z: 1, th: 0 } }
      geometry: { type: box, x: 110, y: 110, z: 95 }
    settings:
      min_angle_deg: -170
      max_angle_deg: 170
      max_speed_deg_per_s: 150
      max_torque_nm: 28
  - id: arm_shoulder
    category: actuator
    model: sim.servo
    depends_on: [arm_waist]
    frame:
      parent: arm_waist
      translation: { x: 0, y: 0, z: 110 }
      orientation: { type: ov_degrees, value: { x: 0, y: 0, z: 1, th: 0 } }
    settings:
      min_angle_deg: -115
      max_angle_deg: 115
      max_speed_deg_per_s: 130
      max_torque_nm: 34
  - id: arm_elbow
    category: actuator
    model: sim.servo
    depends_on: [arm_shoulder]
    frame:
      parent: arm_shoulder
      translation: { x: 0, y: 0, z: 260 }
      orientation: { type: ov_degrees, value: { x: 0, y: 0, z: 1, th: 0 } }
    settings:
      min_angle_deg: -135
      max_angle_deg: 135
      max_speed_deg_per_s: 160
      max_torque_nm: 24
  - id: arm_forearm_roll
    category: actuator
    model: sim.servo
    depends_on: [arm_elbow]
    frame:
      parent: arm_elbow
      translation: { x: 0, y: 0, z: 195 }
      orientation: { type: ov_degrees, value: { x: 0, y: 0, z: 1, th: 0 } }
    settings:
      min_angle_deg: -180
      max_angle_deg: 180
      max_speed_deg_per_s: 200
      max_torque_nm: 14
  - id: arm_wrist_pitch
    category: actuator
    model: sim.servo
    depends_on: [arm_forearm_roll]
    frame:
      parent: arm_forearm_roll
      translation: { x: 0, y: 0, z: 95 }
      orientation: { type: ov_degrees, value: { x: 0, y: 0, z: 1, th: 0 } }
    settings:
      min_angle_deg: -120
      max_angle_deg: 120
      max_speed_deg_per_s: 200
      max_torque_nm: 12
  - id: arm_wrist_yaw
    category: actuator
    model: sim.servo
    depends_on: [arm_wrist_pitch]
    frame:
      parent: arm_wrist_pitch
      translation: { x: 0, y: 0, z: 75 }
      orientation: { type: ov_degrees, value: { x: 0, y: 0, z: 1, th: 0 } }
    settings:
      min_angle_deg: -180
      max_angle_deg: 180
      max_speed_deg_per_s: 240
      max_torque_nm: 8
  - id: tool_gripper
    category: actuator
    model: sim.gripper
    depends_on: [arm_wrist_yaw]
    frame:
      parent: arm_wrist_yaw
      translation: { x: 0, y: 0, z: 115 }
      orientation: { type: ov_degrees, value: { x: 0, y: 0, z: 1, th: 0 } }
      geometry: { type: box, x: 90, y: 50, z: 110 }
    settings: { min_aperture_m: 0.0, max_aperture_m: 0.088, max_force_n: 40 }
"""
    cfg = load_robot_config_from_str(orion_yaml)
    chain = chain_from_robot_config(cfg)
    assert chain.joints[0].origin_xyz == pytest.approx((0.09, 0.0, 0.26), abs=1e-5)
    assert chain.tool_offset_xyz == (0.0, 0.0, 0.0)
    assert list_controllable_target_frames(cfg) == ("tool0", "tool_gripper")
    assert extract_frame_obstacles(cfg) == ()

    async with StudioHost(asset_root) as host:
        key_file.write_text(json.dumps(host.export_credentials()), encoding="utf-8")
        token = _extract_token(host.launch_url)

        async with await Machine.connect(host.origin, api_key_file=key_file) as machine:
            # 1. Start a run BEFORE sync_config (tagged local-machine), then verify sync re-tags it
            await machine.send_raw_command(
                {
                    "action": "record_run_event",
                    "event": "start",
                    "program_name": "orion-long-mission",
                }
            )
            await machine.send_raw_command(
                {
                    "action": "sync_config",
                    "machine_id": "orion-m6-logistics",
                    "machine_name": "Orion M6 Mobile Logistics",
                    "robot_yaml": orion_yaml,
                    "resources": [
                        {
                            "id": comp.id.value,
                            "model": comp.model,
                            "category": comp.category.value,
                            "parent": comp.frame.parent if comp.frame else "world",
                        }
                        for comp in cfg.components
                    ],
                }
            )

            # 2. Drive base to (0.85, 0.10) and solve world-frame IK for tool_gripper
            await machine.send_raw_command(
                {
                    "action": "set_base_pose",
                    "mode": "absolute",
                    "x": 0.85,
                    "y": 0.10,
                    "theta": 0.0,
                }
            )
            moved = await machine.send_raw_command(
                {
                    "action": "move_to_frame",
                    "x": 1.20,
                    "y": 0.10,
                    "z": 0.62,
                    "frame": "tool_gripper",
                }
            )
            assert any(abs(v) > 0.05 for v in moved.joint_positions_rad.values())

            # 3. Record 240+ frames (>128 KB legacy limit) and confirm clean finish
            for i in range(245):
                await machine.gripper("tool_gripper").set_aperture(0.08 if i % 2 == 0 else 0.02)
            await machine.send_raw_command(
                {
                    "action": "record_run_event",
                    "event": "finish",
                    "program_name": "orion-long-mission",
                    "status": "completed",
                }
            )

            runs_doc = await asyncio.to_thread(
                _fetch_host_json, f"{host.origin}/api/v1/history/runs", token
            )
            runs_list = cast(list[dict[str, Any]], runs_doc["runs"])
            orion_run = next(r for r in runs_list if r["session_id"] == "orion-long-mission")
            assert orion_run["machine_id"] == "orion-m6-logistics"
            assert orion_run["result"] == "completed"

            replay_doc = await asyncio.to_thread(
                _fetch_host_json,
                f"{host.origin}/api/v1/history/runs/{orion_run['run_id']}/replay",
                token,
            )
            frames = cast(list[dict[str, Any]], replay_doc["frames"])
            assert len(frames) >= 200
            assert frames[0]["event_type"] == "program_start"
            assert frames[-1]["event_type"] == "program_finish"
