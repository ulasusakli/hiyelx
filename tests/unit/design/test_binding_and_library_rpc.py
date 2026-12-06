"""Tests for RobotDesign binding/calibration engine, CLI bind, and StudioHost library RPCs."""

from __future__ import annotations

import asyncio
import json
from math import isclose
from pathlib import Path
from urllib.parse import urlsplit

import pytest

from hiyelx.cli import main
from hiyelx.config.v2 import (
    JointCalibration,
    load_robot_config,
    load_robot_config_from_str,
)
from hiyelx.design import (
    dump_robot_config_v2_yaml,
    generate_bound_robot_config,
    verify_robot_design_binding,
    write_so101_reference_design,
)
from hiyelx.simulation.adapters import is_mujoco_available
from hiyelx.studio.host import CAPABILITY_HEADER, StudioHost


async def _post_json(
    host: StudioHost,
    target: str,
    token: str,
    payload: dict[str, object],
) -> tuple[int, bytes]:
    ip, port = host.address
    reader, writer = await asyncio.open_connection(ip, port)
    try:
        raw_body = json.dumps(payload).encode("utf-8")
        req = (
            f"POST {target} HTTP/1.1\r\n"
            f"Host: {ip}:{port}\r\n"
            f"{CAPABILITY_HEADER}: {token}\r\n"
            "Content-Type: application/json\r\n"
            f"Content-Length: {len(raw_body)}\r\n"
            "Connection: close\r\n\r\n"
        ).encode("ascii") + raw_body
        writer.write(req)
        await writer.drain()
        raw_resp = await reader.read()
    finally:
        writer.close()
        await writer.wait_closed()
    head, _, body = raw_resp.partition(b"\r\n\r\n")
    status = int(head.decode("iso-8859-1").split("\r\n", 1)[0].split(" ", 2)[1])
    return status, body


def test_generate_and_verify_bound_robot_config_with_calibration(tmp_path: Path) -> None:
    so101 = write_so101_reference_design(tmp_path / "so101")
    pan_cal = JointCalibration(zero_offset_rad=0.12, direction=-1, trim_rad=-0.03)

    cfg = generate_bound_robot_config(
        so101,
        backend="hardware",
        actuator_model="sts3215.servo",
        calibrations={"shoulder_pan": pan_cal},
    )
    report = verify_robot_design_binding(cfg, so101)
    assert report.valid
    assert len(report.bound_joints) == 6
    assert report.unbound_actuated_joints == ()
    assert report.bound_mounts == ("wrist_camera_mount",)
    assert len(report.calibrated_components) == 6

    yaml_text = dump_robot_config_v2_yaml(cfg)
    reloaded = load_robot_config_from_str(yaml_text)
    assert reloaded.robot.design_ref == "local/so101-arm@1.0.0"
    pan = next(c for c in reloaded.components if c.id.value == "shoulder_pan")
    assert pan.model == "sts3215.servo"
    assert pan.bind_to is not None and pan.bind_to.joint == "shoulder_pan"
    assert pan.calibration is not None
    assert pan.calibration.direction == -1
    assert isclose(pan.calibration.zero_offset_rad, 0.12)
    assert isclose(pan.calibration.trim_rad, -0.03)
    hw = pan.calibration.logical_to_hardware_rad(0.5)
    assert isclose(pan.calibration.hardware_to_logical_rad(hw), 0.5, abs_tol=1e-9)

    cam = next(c for c in reloaded.components if c.id.value == "wrist_camera_mount")
    assert cam.bind_to is not None and cam.bind_to.mount == "wrist_camera_mount"


def test_cli_design_bind_writes_valid_hiyelx_yaml(
    tmp_path: Path,
    capsys: pytest.CaptureFixture[str],
) -> None:
    so101_dir = tmp_path / "so101_pkg"
    write_so101_reference_design(so101_dir)
    out_yaml = tmp_path / "bench" / "hiyelx.yaml"

    rc = main(
        [
            "design",
            "bind",
            str(so101_dir),
            "--out",
            str(out_yaml),
            "--backend",
            "hardware",
            "--actuator-model",
            "pwm.mg996r",
            "--json",
        ]
    )
    assert rc == 0
    doc = json.loads(capsys.readouterr().out)
    assert doc["design_ref"] == "local/so101-arm@1.0.0"
    assert doc["verification"]["valid"] is True
    assert len(doc["verification"]["bound_joints"]) == 6

    loaded_cfg = load_robot_config(out_yaml)
    assert loaded_cfg.backend == "hardware"
    assert loaded_cfg.robot.design_ref == "local/so101-arm@1.0.0"
    assert any(c.model == "pwm.mg996r" for c in loaded_cfg.components)


@pytest.mark.asyncio
async def test_studio_host_library_seed_fork_publish_and_scaffold_config(tmp_path: Path) -> None:
    lib_root = tmp_path / "library"
    asset_root = tmp_path / "studio_assets"
    asset_root.mkdir(mode=0o700, parents=True, exist_ok=True)
    host = StudioHost(asset_root, library_root=lib_root)
    await host.start()
    try:
        token = urlsplit(host.launch_url).fragment.removeprefix("capability=")

        # 1. Seed canonical SO-101 + Bimanual community starters
        st_seed, body_seed = await _post_json(
            host,
            "/api/v1/library/designs",
            token,
            {"action": "seed_starters", "workspace_id": "ws_lab"},
        )
        assert st_seed == 200
        seed_doc = json.loads(body_seed)
        seeded_refs = {d["ref"] for d in seed_doc["designs"]}
        assert "community/so101-arm@1.0.0" in seeded_refs
        assert "community/hiyelx-bimanual-starter@1.0.0" in seeded_refs

        # 2. Fork SO-101 from community into private workspace ws_lab
        st_fork, body_fork = await _post_json(
            host,
            "/api/v1/library/designs",
            token,
            {
                "action": "fork",
                "ref": "community/so101-arm@1.0.0",
                "workspace_id": "ws_lab",
                "target_visibility": "workspace",
                "target_workspace_id": "ws_lab",
                "new_id": "so101-bench",
            },
        )
        assert st_fork == 200
        fork_doc = json.loads(body_fork)
        assert fork_doc["design"]["ref"] == "workspace/ws_lab/so101-bench@1.0.0"
        assert fork_doc["design"]["forked_from"] == "community/so101-arm@1.0.0"

        # 3. Cross-workspace access denied on forked private design
        st_denied, _ = await _post_json(
            host,
            "/api/v1/library/designs",
            token,
            {
                "action": "detail",
                "ref": "workspace/ws_lab/so101-bench@1.0.0",
                "workspace_id": "ws_other",
            },
        )
        assert st_denied == 403

        # 4. Publish forked design to community (with 20-step Forge smoke when MuJoCo installed)
        st_pub, body_pub = await _post_json(
            host,
            "/api/v1/library/designs",
            token,
            {
                "action": "publish",
                "ref": "workspace/ws_lab/so101-bench@1.0.0",
                "workspace_id": "ws_lab",
                "target_visibility": "community",
                "run_forge_smoke": is_mujoco_available(),
            },
        )
        assert st_pub == 200
        pub_doc = json.loads(body_pub)
        assert pub_doc["design"]["ref"] == "community/so101-bench@1.0.0"
        assert pub_doc["registry_entry"]["verified"] is True

        # 5. Scaffold bound hardware hiyelx.yaml with per-joint physical calibration
        st_scaf, body_scaf = await _post_json(
            host,
            "/api/v1/library/designs",
            token,
            {
                "action": "scaffold_config",
                "ref": "workspace/ws_lab/so101-bench@1.0.0",
                "workspace_id": "ws_lab",
                "backend": "hardware",
                "physics_engine": "mujoco",
                "actuator_model": "sts3215.servo",
                "calibrations": {
                    "shoulder_pan": {
                        "zero_offset_rad": 0.15,
                        "direction": -1,
                        "trim_rad": 0.02,
                    }
                },
            },
        )
        assert st_scaf == 200
        scaf_doc = json.loads(body_scaf)
        assert scaf_doc["verification"]["valid"] is True
        reloaded = load_robot_config_from_str(scaf_doc["robot_yaml"])
        assert reloaded.robot.design_ref == "workspace/ws_lab/so101-bench@1.0.0"
        pan = next(c for c in reloaded.components if c.id.value == "shoulder_pan")
        assert pan.calibration is not None
        assert pan.calibration.direction == -1
        assert isclose(pan.calibration.zero_offset_rad, 0.15)
        assert isclose(pan.calibration.trim_rad, 0.02)
    finally:
        await host.close()
