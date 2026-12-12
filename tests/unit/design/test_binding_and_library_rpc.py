"""Tests for RobotDesign binding/calibration engine, CLI bind, and StudioHost library RPCs."""

from __future__ import annotations

import asyncio
import base64
import io
import json
import zipfile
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
        assert {
            "community/hiyelx/discobolus-a6@1.0.0",
            "community/hiyelx/kouros-s5@1.0.0",
            "community/hiyelx/laocoon-b8@1.0.0",
            "community/hiyelx/nike-r2@1.0.0",
            "community/hiyelx/apollo-g2@1.0.0",
        } <= seeded_refs

        # Legacy alias ref resolves seamlessly to canonical sculpture design
        st_alias, body_alias = await _post_json(
            host,
            "/api/v1/library/designs",
            token,
            {
                "action": "detail",
                "ref": "community/hiyelx/bimanual-starter@1.0.0",
                "workspace_id": "ws_lab",
            },
        )
        assert st_alias == 200
        assert json.loads(body_alias)["design"]["ref"] == "community/hiyelx/laocoon-b8@1.0.0"

        # 2. Fork Kouros S5 from @hiyelx community into private workspace ws_lab
        st_fork, body_fork = await _post_json(
            host,
            "/api/v1/library/designs",
            token,
            {
                "action": "fork",
                "ref": "community/hiyelx/kouros-s5@1.0.0",
                "workspace_id": "ws_lab",
                "target_visibility": "workspace",
                "target_workspace_id": "ws_lab",
                "new_id": "kouros-bench",
            },
        )
        assert st_fork == 200
        fork_doc = json.loads(body_fork)
        assert fork_doc["design"]["ref"] == "workspace/ws_lab/kouros-bench@1.0.0"
        assert fork_doc["design"]["forked_from"] == "community/hiyelx/kouros-s5@1.0.0"

        # 3. Cross-workspace access denied on forked private design
        st_denied, _ = await _post_json(
            host,
            "/api/v1/library/designs",
            token,
            {
                "action": "detail",
                "ref": "workspace/ws_lab/kouros-bench@1.0.0",
                "workspace_id": "ws_other",
            },
        )
        assert st_denied == 403

        # 4. Publish forked design to community under ws_lab's own publisher namespace
        st_pub, body_pub = await _post_json(
            host,
            "/api/v1/library/designs",
            token,
            {
                "action": "publish",
                "ref": "workspace/ws_lab/kouros-bench@1.0.0",
                "workspace_id": "ws_lab",
                "target_visibility": "community",
                "run_forge_smoke": is_mujoco_available(),
            },
        )
        assert st_pub == 200
        pub_doc = json.loads(body_pub)
        assert pub_doc["design"]["ref"] == "community/ws_lab/kouros-bench@1.0.0"
        assert pub_doc["registry_entry"]["verified"] is True

        # 5. Scaffold bound hardware hiyelx.yaml with per-joint physical calibration
        st_scaf, body_scaf = await _post_json(
            host,
            "/api/v1/library/designs",
            token,
            {
                "action": "scaffold_config",
                "ref": "workspace/ws_lab/kouros-bench@1.0.0",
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
        assert reloaded.robot.design_ref == "workspace/ws_lab/kouros-bench@1.0.0"
        pan = next(c for c in reloaded.components if c.id.value == "shoulder_pan")
        assert pan.calibration is not None
        assert pan.calibration.direction == -1
        assert isclose(pan.calibration.zero_offset_rad, 0.15)
        assert isclose(pan.calibration.trim_rad, 0.02)
    finally:
        await host.close()


_SAMPLE_CUSTOM_URDF = """<?xml version="1.0"?>
<robot name="bench_two_dof">
  <link name="base_link">
    <inertial><mass value="1.5"/></inertial>
    <visual><geometry><box size="0.12 0.12 0.06"/></geometry></visual>
  </link>
  <link name="upper_link">
    <inertial><mass value="0.4"/></inertial>
    <visual><geometry><mesh filename="meshes/upper.stl"/></geometry></visual>
    <collision><geometry><mesh filename="meshes/upper.stl"/></geometry></collision>
  </link>
  <joint name="joint_1" type="revolute">
    <parent link="base_link"/>
    <child link="upper_link"/>
    <origin xyz="0 0 0.08"/>
    <axis xyz="0 0 1"/>
    <limit lower="-1.5" upper="1.5" velocity="3.0" effort="2.0"/>
  </joint>
  <link name="wrist_cam"/>
  <joint name="upper_to_cam" type="fixed">
    <parent link="upper_link"/>
    <child link="wrist_cam"/>
    <origin xyz="0 0 0.15"/>
  </joint>
</robot>
"""

_STANDALONE_NO_MESH_URDF = """<?xml version="1.0"?>
<robot name="mini_arm">
  <link name="base_link"><inertial><mass value="1.0"/></inertial></link>
  <link name="link1"><inertial><mass value="0.3"/></inertial></link>
  <joint name="j1" type="revolute">
    <parent link="base_link"/>
    <child link="link1"/>
    <origin xyz="0 0 0.1"/>
    <axis xyz="0 1 0"/>
    <limit lower="-1.2" upper="1.2" velocity="2.5" effort="1.5"/>
  </joint>
</robot>
"""


async def _get_raw(host: StudioHost, target: str, token: str) -> tuple[int, bytes]:
    ip, port = host.address
    reader, writer = await asyncio.open_connection(ip, port)
    try:
        req = (
            f"GET {target} HTTP/1.1\r\n"
            f"Host: {ip}:{port}\r\n"
            f"{CAPABILITY_HEADER}: {token}\r\n"
            "Connection: close\r\n\r\n"
        ).encode("ascii")
        writer.write(req)
        await writer.drain()
        raw_resp = await reader.read()
    finally:
        writer.close()
        await writer.wait_closed()
    head, _, body = raw_resp.partition(b"\r\n\r\n")
    status = int(head.decode("iso-8859-1").split("\r\n", 1)[0].split(" ", 2)[1])
    return status, body


@pytest.mark.asyncio
async def test_studio_host_library_import_urdf_and_zip_bundle_with_security_checks(
    tmp_path: Path,
) -> None:
    lib_root = tmp_path / "library"
    asset_root = tmp_path / "studio_assets"
    asset_root.mkdir(mode=0o700, parents=True, exist_ok=True)
    host = StudioHost(asset_root, library_root=lib_root)
    await host.start()
    try:
        token = urlsplit(host.launch_url).fragment.removeprefix("capability=")

        # 1. Import standalone .urdf into private workspace ws_lab
        urdf_b64 = base64.b64encode(_STANDALONE_NO_MESH_URDF.encode("utf-8")).decode("ascii")
        st_urdf, body_urdf = await _post_json(
            host,
            "/api/v1/library/designs",
            token,
            {
                "action": "import_bundle",
                "filename": "mini_arm.urdf",
                "content_base64": urdf_b64,
                "workspace_id": "ws_lab",
                "target_visibility": "workspace",
                "name": "Lab Mini Arm",
            },
        )
        assert st_urdf == 200
        urdf_doc = json.loads(body_urdf)
        assert urdf_doc["action"] == "import_bundle"
        assert urdf_doc["design"]["ref"] == "workspace/ws_lab/mini_arm@1.0.0"
        assert urdf_doc["design"]["name"] == "Lab Mini Arm"
        assert len(urdf_doc["design"]["joints"]) == 1

        # Cross-workspace access denied on imported private robot
        st_denied, _ = await _post_json(
            host,
            "/api/v1/library/designs",
            token,
            {
                "action": "detail",
                "ref": "workspace/ws_lab/mini_arm@1.0.0",
                "workspace_id": "ws_rival",
            },
        )
        assert st_denied == 403

        # 2. Import .zip bundle containing URDF + STL visual mesh & fetch mesh over StudioHost
        zip_buf = io.BytesIO()
        with zipfile.ZipFile(zip_buf, "w") as zf:
            zf.writestr("cad/bench_two_dof.urdf", _SAMPLE_CUSTOM_URDF)
            zf.writestr("cad/meshes/upper.stl", b"solid upper\nendsolid upper\n")
        zip_b64 = base64.b64encode(zip_buf.getvalue()).decode("ascii")

        st_zip, body_zip = await _post_json(
            host,
            "/api/v1/library/designs",
            token,
            {
                "action": "import_bundle",
                "filename": "bench_two_dof.zip",
                "content_base64": zip_b64,
                "workspace_id": "ws_lab",
                "target_visibility": "workspace",
                "design_id": "bench-two-dof",
                "name": "Bench 2-DOF Custom",
            },
        )
        assert st_zip == 200
        zip_doc = json.loads(body_zip)
        assert zip_doc["design"]["ref"] == "workspace/ws_lab/bench-two-dof@1.0.0"
        upper_link = next(
            lk for lk in zip_doc["design"]["links"] if lk["name"] == "upper_link"
        )
        assert upper_link["has_collision_override"] is True
        mesh_url = upper_link["visuals"][0]["mesh_url"]
        assert mesh_url.startswith("/api/v1/library/mesh/workspace/ws_lab/bench-two-dof/1.0.0/")
        st_mesh, mesh_bytes = await _get_raw(host, mesh_url, token)
        assert st_mesh == 200
        assert b"solid upper" in mesh_bytes

        # 3. Failure paths fail closed with 400 invalid_request
        # 3a. Unsupported extension
        st_ext, _ = await _post_json(
            host,
            "/api/v1/library/designs",
            token,
            {
                "action": "import_bundle",
                "filename": "notes.txt",
                "content_base64": urdf_b64,
                "workspace_id": "ws_lab",
            },
        )
        assert st_ext == 400

        # 3b. Invalid base64
        st_b64, _ = await _post_json(
            host,
            "/api/v1/library/designs",
            token,
            {
                "action": "import_bundle",
                "filename": "broken.urdf",
                "content_base64": "%%%not-base64%%%",
                "workspace_id": "ws_lab",
            },
        )
        assert st_b64 == 400

        # 3c. Corrupt ZIP bytes
        st_corrupt, _ = await _post_json(
            host,
            "/api/v1/library/designs",
            token,
            {
                "action": "import_bundle",
                "filename": "corrupt.zip",
                "content_base64": base64.b64encode(b"not a real zip").decode("ascii"),
                "workspace_id": "ws_lab",
            },
        )
        assert st_corrupt == 400

        # 3d. Malicious zip-slip archive blocked fail-closed
        evil_buf = io.BytesIO()
        with zipfile.ZipFile(evil_buf, "w") as zf:
            zf.writestr("../escape.urdf", _STANDALONE_NO_MESH_URDF)
        st_slip, _ = await _post_json(
            host,
            "/api/v1/library/designs",
            token,
            {
                "action": "import_bundle",
                "filename": "evil.zip",
                "content_base64": base64.b64encode(evil_buf.getvalue()).decode("ascii"),
                "workspace_id": "ws_lab",
            },
        )
        assert st_slip == 400

        # 3e. Direct import into community scope blocked
        st_comm, _ = await _post_json(
            host,
            "/api/v1/library/designs",
            token,
            {
                "action": "import_bundle",
                "filename": "mini.urdf",
                "content_base64": urdf_b64,
                "workspace_id": "ws_lab",
                "target_visibility": "community",
            },
        )
        assert st_comm == 400
    finally:
        await host.close()
