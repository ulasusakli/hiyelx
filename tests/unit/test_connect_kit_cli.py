"""Unit and end-to-end tests for HIYELX Phase 3 Connect Kit (`hiyelx connect init` / `check`)."""

from __future__ import annotations

import asyncio
import json
import os
import stat
import subprocess
import sys
from pathlib import Path

import pytest

from hiyelx import Machine, cli
from hiyelx.studio.host import StudioHost

PALLETIZER_YAML = """schema_version: "2"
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
"""


def test_connect_init_scaffolds_workspace_and_refuses_overwrite_by_default(
    tmp_path: Path,
    capsys: pytest.CaptureFixture[str],
) -> None:
    out_dir = tmp_path / "palletizer-app"
    rc = cli.main(
        [
            "connect",
            "init",
            str(out_dir),
            "--machine-name",
            "Palletizer 101",
            "--address",
            "http://127.0.0.1:8765",
            "--json",
        ]
    )
    assert rc == cli.SUCCESS
    payload = json.loads(capsys.readouterr().out)
    assert payload["ok"] is True
    assert payload["machine_name"] == "Palletizer 101"
    assert payload["address"] == "http://127.0.0.1:8765"
    assert payload["has_live_credentials"] is False

    api_key_path = out_dir / "api-key.json"
    assert api_key_path.is_file()
    assert (out_dir / "pyproject.toml").is_file()
    assert (out_dir / "environment.yaml").is_file()
    assert (out_dir / "helpers.py").is_file()
    assert (out_dir / "machine_app.py").is_file()
    assert (out_dir / ".gitignore").is_file()
    assert (out_dir / "README.md").is_file()
    assert "api-key.json" in (out_dir / ".gitignore").read_text(encoding="utf-8")

    if os.name == "posix":
        mode = stat.S_IMODE(api_key_path.stat().st_mode)
        assert mode == 0o600

    # Refuses overwrite without --overwrite (fail-closed)
    rc_dup = cli.main(["connect", "init", str(out_dir)])
    assert rc_dup == cli.FAILURE
    err = capsys.readouterr().err
    assert "already contains" in err

    # Succeeds when --overwrite is explicitly supplied
    rc_overwrite = cli.main(["connect", "init", str(out_dir), "--overwrite"])
    assert rc_overwrite == cli.SUCCESS
    out_text = capsys.readouterr().out
    assert "credentials=placeholder" in out_text
    assert "files=7" in out_text


def test_connect_init_overwrite_preserves_live_api_key_and_synced_environment(
    tmp_path: Path,
    capsys: pytest.CaptureFixture[str],
) -> None:
    ws_dir = tmp_path / "live-workspace"
    ws_dir.mkdir()
    live_key = "k" * 43
    (ws_dir / "api-key.json").write_text(
        json.dumps(
            {
                "address": "http://127.0.0.1:9123",
                "key": live_key,
                "key_id": "machine-default",
            },
            indent=2,
        ),
        encoding="utf-8",
    )
    custom_env = """schema_version: "2"
kind: hiyelx.working_environment
drop_zone_m: [0.1, 0.2, 0.0]
zones: []
conveyors: []
workpieces:
  - id: custom-part
    name: Custom Part
    shape: cube
    position_m: [0.25, 0.0, 0.04]
    size_m: 0.04
    mass_kg: 0.2
    color: "#2563eb"
    color_name: blue
obstacles: []
"""
    (ws_dir / "environment.yaml").write_text(custom_env, encoding="utf-8")

    rc = cli.main(
        [
            "connect",
            "init",
            str(ws_dir),
            "--machine-name",
            "Live Cell",
            "--install-source",
            "github",
            "--overwrite",
            "--json",
        ]
    )
    assert rc == cli.SUCCESS
    payload = json.loads(capsys.readouterr().out)
    assert payload["has_live_credentials"] is True
    assert payload["address"] == "http://127.0.0.1:9123"

    saved_key = json.loads((ws_dir / "api-key.json").read_text(encoding="utf-8"))
    assert saved_key["key"] == live_key
    assert saved_key["address"] == "http://127.0.0.1:9123"
    assert "custom-part" in (ws_dir / "environment.yaml").read_text(encoding="utf-8")


def test_connect_check_fails_closed_on_placeholder_credentials(
    tmp_path: Path,
    capsys: pytest.CaptureFixture[str],
) -> None:
    out_dir = tmp_path / "placeholder-app"
    assert cli.main(["connect", "init", str(out_dir)]) == cli.SUCCESS
    capsys.readouterr()

    assert cli.main(["connect", "check", str(out_dir)]) == cli.FAILURE
    err = capsys.readouterr().err
    assert "not connected:" in err
    assert "placeholder" in err.lower()

    assert cli.main(["connect", "check", str(out_dir), "--json"]) == cli.FAILURE
    doc = json.loads(capsys.readouterr().out)
    assert doc["connected"] is False
    assert "placeholder" in str(doc["error"]).lower()


def test_connect_check_succeeds_against_local_robot_yaml(
    tmp_path: Path,
    capsys: pytest.CaptureFixture[str],
) -> None:
    robot_yaml = tmp_path / "robot.yaml"
    robot_yaml.write_text(PALLETIZER_YAML, encoding="utf-8")

    assert cli.main(["connect", "check", str(robot_yaml), "--json"]) == cli.SUCCESS
    doc = json.loads(capsys.readouterr().out)
    assert doc["connected"] is True
    assert doc["transport"] == "local_yaml"
    assert doc["machine_id"] == "palletizer-101"
    assert "arm-1" in doc["resources"]
    assert "gripper-1" in doc["resources"]
    assert "gripper-1" in doc["target_frames"]

    # Directory containing robot.yaml (without api-key.json) also resolves cleanly
    assert cli.main(["connect", "check", str(tmp_path)]) == cli.SUCCESS
    stdout = capsys.readouterr().out
    assert "connected to" in stdout
    assert "transport=local_yaml" in stdout


@pytest.mark.asyncio
async def test_connect_kit_end_to_end_with_live_studio_host_and_generated_scripts(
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
        exported_key = tmp_path / "live-api-key.json"
        exported_key.write_text(
            json.dumps(host.export_credentials(), indent=2),
            encoding="utf-8",
        )

        # Sync palletizer robot.yaml onto the live StudioHost bridge over loopback
        async with await Machine.connect(api_key_file=exported_key) as setup_client:
            await setup_client.send_raw_command(
                {
                    "action": "sync_config",
                    "machine_id": "palletizer-101",
                    "machine_name": "Palletizer 101",
                    "robot_yaml": PALLETIZER_YAML,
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
                        "joint_1",
                        "joint_2",
                        "joint_3",
                        "joint_4",
                        "joint_5",
                        "joint_6",
                    ],
                }
            )

        ws_dir = tmp_path / "live-palletizer-app"
        rc_init = await asyncio.to_thread(
            cli.main,
            [
                "connect",
                "init",
                str(ws_dir),
                "--machine-name",
                "Palletizer 101",
                "--key-file",
                str(exported_key),
                "--json",
            ],
        )
        assert rc_init == cli.SUCCESS
        init_doc = json.loads(capsys.readouterr().out)
        assert init_doc["has_live_credentials"] is True
        assert init_doc["address"] == host.origin

        # 1. Verify `hiyelx connect check <dir> --json` against live StudioHost
        rc_check = await asyncio.to_thread(
            cli.main,
            ["connect", "check", str(ws_dir), "--json"],
        )
        assert rc_check == cli.SUCCESS
        check_doc = json.loads(capsys.readouterr().out)
        assert check_doc["connected"] is True
        assert check_doc["transport"] == "loopback"
        assert check_doc["address"] == host.origin
        assert check_doc["machine_id"] == "palletizer-101"
        assert "arm-1" in check_doc["resources"]

        # 2. Run generated `helpers.py` directly in a subprocess
        helpers_proc = await asyncio.to_thread(
            subprocess.run,
            [sys.executable, str(ws_dir / "helpers.py")],
            cwd=str(ws_dir),
            capture_output=True,
            text=True,
            check=False,
        )
        assert helpers_proc.returncode == 0, helpers_proc.stderr
        assert f"connected to {host.origin}" in helpers_proc.stdout

        # 3. Run generated `machine_app.py wave` -> verifies live joint angles update
        wave_proc = await asyncio.to_thread(
            subprocess.run,
            [sys.executable, str(ws_dir / "machine_app.py"), "wave"],
            cwd=str(ws_dir),
            capture_output=True,
            text=True,
            check=False,
        )
        assert wave_proc.returncode == 0, wave_proc.stderr
        async with await Machine.connect(api_key_file=ws_dir / "api-key.json") as observer:
            snap_after_wave = await observer.state()
            assert snap_after_wave.last_command == "wave"
            assert snap_after_wave.joint_positions_deg["joint_2"] == pytest.approx(-45.0, abs=0.2)

            # 4. Run generated `machine_app.py stack` -> verifies live world_objects appear
            stack_proc = await asyncio.to_thread(
                subprocess.run,
                [sys.executable, str(ws_dir / "machine_app.py"), "stack"],
                cwd=str(ws_dir),
                capture_output=True,
                text=True,
                check=False,
            )
            assert stack_proc.returncode == 0, stack_proc.stderr
            snap_after_stack = await observer.state()
            obj_ids = {obj.id for obj in snap_after_stack.world_objects}
            assert {"box-0", "box-1"}.issubset(obj_ids)

            # 5. Run generated `machine_app.py clear` and `zero` -> verifies cleanup
            clear_proc = await asyncio.to_thread(
                subprocess.run,
                [sys.executable, str(ws_dir / "machine_app.py"), "clear"],
                cwd=str(ws_dir),
                capture_output=True,
                text=True,
                check=False,
            )
            assert clear_proc.returncode == 0, clear_proc.stderr
            assert (await observer.state()).world_objects == ()

            zero_proc = await asyncio.to_thread(
                subprocess.run,
                [sys.executable, str(ws_dir / "machine_app.py"), "zero"],
                cwd=str(ws_dir),
                capture_output=True,
                text=True,
                check=False,
            )
            assert zero_proc.returncode == 0, zero_proc.stderr
            snap_after_zero = await observer.state()
            assert snap_after_zero.joint_positions_deg["joint_2"] == pytest.approx(0.0, abs=0.1)
    finally:
        await host.close()
