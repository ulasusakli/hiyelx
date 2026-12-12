"""Unit and integration tests for v1.23 hiyelx.Machine SDK & StudioHost loopback bridge."""

from __future__ import annotations

import json
import math
from pathlib import Path
from urllib.parse import urlsplit

import pytest

from hiyelx import (
    Machine,
    MachineCommandError,
    MachineConnectionError,
)
from hiyelx.studio.host import CAPABILITY_HEADER, StudioHost
from hiyelx.studio.launcher import STUDIO_ASSET_NAMES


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
