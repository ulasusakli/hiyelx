"""Tests for HIYELX Forge RobotDesign compiler, STL visual meshes, mounts, and StudioHost routes."""

from __future__ import annotations

import asyncio
import json
from math import isfinite
from pathlib import Path
from urllib.parse import urlsplit

import pytest

from hiyelx.config.v2.models import (
    ComponentBinding,
    ComponentDefinition,
    JointCalibration,
    RobotConfig,
    RobotMetadata,
)
from hiyelx.core.types import ComponentCategory
from hiyelx.design import (
    CollisionPrimitiveOverride,
    KinematicGroupSpec,
    MountFrameSpec,
    RobotDesignManifest,
    dump_manifest_yaml,
    load_robot_design,
    validate_robot_design,
    write_so101_reference_design,
)
from hiyelx.library import LocalFsLibraryProvider
from hiyelx.resources import ResourceIdentity
from hiyelx.simulation.adapters import is_mujoco_available
from hiyelx.simulation.backend import SimulationCommand
from hiyelx.simulation.forge import HIYELXForgeBackend, compile_design_to_mjcf
from hiyelx.studio.host import CAPABILITY_HEADER, StudioHost

_VALID_ASCII_STL = """solid tetra
  facet normal 0 0 -1
    outer loop
      vertex 0.0 0.0 0.0
      vertex 0.04 0.0 0.0
      vertex 0.0 0.04 0.0
    endloop
  endfacet
  facet normal 0 -1 0
    outer loop
      vertex 0.0 0.0 0.0
      vertex 0.0 0.0 0.08
      vertex 0.04 0.0 0.0
    endloop
  endfacet
  facet normal -1 0 0
    outer loop
      vertex 0.0 0.0 0.0
      vertex 0.0 0.04 0.0
      vertex 0.0 0.0 0.08
    endloop
  endfacet
  facet normal 0.577 0.577 0.577
    outer loop
      vertex 0.04 0.0 0.0
      vertex 0.0 0.0 0.08
      vertex 0.0 0.04 0.0
    endloop
  endfacet
endsolid tetra
"""

_BIMANUAL_URDF_WITH_STL = """<?xml version="1.0"?>
<robot name="bimanual_stl_bot">
  <link name="torso_link">
    <inertial><mass value="4.0"/><origin xyz="0 0 0.2"/></inertial>
    <visual><geometry><box size="0.18 0.24 0.40"/></geometry></visual>
    <collision><geometry><box size="0.18 0.24 0.40"/></geometry></collision>
  </link>

  <link name="left_upper">
    <inertial><mass value="0.35"/><origin xyz="0 0 0.08"/></inertial>
    <visual>
      <origin xyz="0 0 0" rpy="0 0 0"/>
      <geometry><mesh filename="meshes/visual/left_upper.stl" scale="1 1 1"/></geometry>
    </visual>
    <collision>
      <geometry><mesh filename="meshes/visual/left_upper.stl" scale="1 1 1"/></geometry>
    </collision>
  </link>
  <joint name="left_shoulder" type="revolute">
    <parent link="torso_link"/>
    <child link="left_upper"/>
    <origin xyz="0.0 0.16 0.35" rpy="0 0 0"/>
    <axis xyz="0 1 0"/>
    <limit lower="-1.5" upper="1.5" velocity="3.0" effort="8.0"/>
  </joint>

  <link name="left_forearm">
    <inertial><mass value="0.22"/><origin xyz="0 0 0.06"/></inertial>
    <visual><geometry><cylinder radius="0.025" length="0.14"/></geometry></visual>
    <collision><geometry><cylinder radius="0.025" length="0.14"/></geometry></collision>
  </link>
  <joint name="left_elbow" type="revolute">
    <parent link="left_upper"/>
    <child link="left_forearm"/>
    <origin xyz="0 0 0.16" rpy="0 0 0"/>
    <axis xyz="0 1 0"/>
    <limit lower="-1.5" upper="1.5" velocity="3.0" effort="6.0"/>
  </joint>

  <link name="right_upper">
    <inertial><mass value="0.35"/><origin xyz="0 0 0.08"/></inertial>
    <visual><geometry><cylinder radius="0.028" length="0.16"/></geometry></visual>
    <collision><geometry><cylinder radius="0.028" length="0.16"/></geometry></collision>
  </link>
  <joint name="right_shoulder" type="revolute">
    <parent link="torso_link"/>
    <child link="right_upper"/>
    <origin xyz="0.0 -0.16 0.35" rpy="0 0 0"/>
    <axis xyz="0 1 0"/>
    <limit lower="-1.5" upper="1.5" velocity="3.0" effort="8.0"/>
  </joint>

  <link name="right_forearm">
    <inertial><mass value="0.22"/><origin xyz="0 0 0.06"/></inertial>
    <visual><geometry><cylinder radius="0.025" length="0.14"/></geometry></visual>
    <collision><geometry><cylinder radius="0.025" length="0.14"/></geometry></collision>
  </link>
  <joint name="right_elbow" type="revolute">
    <parent link="right_upper"/>
    <child link="right_forearm"/>
    <origin xyz="0 0 0.16" rpy="0 0 0"/>
    <axis xyz="0 1 0"/>
    <limit lower="-1.5" upper="1.5" velocity="3.0" effort="6.0"/>
  </joint>
</robot>
"""


def _write_bimanual_stl_design(dest: Path) -> Path:
    dest.mkdir(parents=True, exist_ok=True)
    mesh_dir = dest / "meshes" / "visual"
    mesh_dir.mkdir(parents=True, exist_ok=True)
    (mesh_dir / "left_upper.stl").write_text(_VALID_ASCII_STL, encoding="utf-8")
    (dest / "model.urdf").write_text(_BIMANUAL_URDF_WITH_STL, encoding="utf-8")
    manifest = RobotDesignManifest(
        id="bimanual-stl",
        name="Bimanual STL Reference",
        version="1.0.0",
        archetype="bimanual",
        visibility="local",
        kinematic_groups={
            "arm_left": KinematicGroupSpec(
                joints=("left_shoulder", "left_elbow"),
                end_effector_link="left_forearm",
                role="manipulator",
            ),
            "arm_right": KinematicGroupSpec(
                joints=("right_shoulder", "right_elbow"),
                end_effector_link="right_forearm",
                role="manipulator",
            ),
        },
        mounts=(
            MountFrameSpec(
                name="head_camera",
                parent_link="torso_link",
                origin_xyz=(0.08, 0.0, 0.42),
                origin_rpy=(0.0, 0.25, 0.0),
                accepted_categories=("vision",),
            ),
            MountFrameSpec(
                name="left_tool0",
                parent_link="left_forearm",
                origin_xyz=(0.0, 0.0, 0.14),
                accepted_categories=("actuator",),
            ),
        ),
        collision_overrides={
            "left_upper": CollisionPrimitiveOverride(
                shape="capsule",
                origin_xyz=(0.0, 0.0, 0.08),
                radius_m=0.028,
                length_m=0.14,
            )
        },
    )
    (dest / "design.yaml").write_text(dump_manifest_yaml(manifest), encoding="utf-8")
    return dest


async def _raw_http_exchange(
    host: StudioHost,
    method: str,
    target: str,
    *,
    token: str | None = None,
    json_body: dict[str, object] | None = None,
) -> tuple[int, dict[str, str], bytes]:
    ip, port = host.address
    reader, writer = await asyncio.open_connection(ip, port)
    try:
        payload = b""
        headers = [f"Host: {ip}:{port}", "Connection: close"]
        if token is not None:
            headers.append(f"{CAPABILITY_HEADER}: {token}")
        if json_body is not None:
            payload = json.dumps(json_body).encode("utf-8")
            headers.append("Content-Type: application/json")
            headers.append(f"Content-Length: {len(payload)}")
        raw_req = f"{method} {target} HTTP/1.1\r\n" + "\r\n".join(headers) + "\r\n\r\n"
        writer.write(raw_req.encode("ascii") + payload)
        await writer.drain()
        raw_resp = await reader.read()
    finally:
        writer.close()
        await writer.wait_closed()

    head, _, body = raw_resp.partition(b"\r\n\r\n")
    lines = head.decode("iso-8859-1").split("\r\n")
    status = int(lines[0].split(" ", 2)[1])
    resp_headers: dict[str, str] = {}
    for line in lines[1:]:
        k, _, v = line.partition(":")
        resp_headers[k.strip().lower()] = v.strip()
    return status, resp_headers, body


@pytest.mark.skipif(not is_mujoco_available(), reason="requires optional hiyelx[mujoco]")
def test_forge_compiles_so101_design_with_mounts_and_bind_to(tmp_path: Path) -> None:
    so101 = write_so101_reference_design(tmp_path / "so101")
    joint_names = (
        "shoulder_pan",
        "shoulder_lift",
        "elbow_flex",
        "wrist_flex",
        "wrist_roll",
        "gripper_jaw",
    )
    cfg = RobotConfig(
        backend="sim",
        physics_engine="mujoco",
        robot=RobotMetadata(
            id="so101-bench",
            name="SO-101 Bench",
            version="1.0.0",
            design_ref=so101.manifest.qualified_ref,
        ),
        components=[
            ComponentDefinition(
                id=ResourceIdentity(f"m_{jname}"),
                category=ComponentCategory.ACTUATOR,
                model="sim.servo",
                bind_to=ComponentBinding(joint=jname),
                calibration=JointCalibration(zero_offset_rad=0.05, direction=1),
                settings={"max_torque_nm": 2.5},
            )
            for jname in joint_names
        ],
    )

    scene = compile_design_to_mjcf(so101, cfg)
    assert scene.design_ref == "local/so101-arm@1.0.0"
    assert len(scene.joints) == 6
    assert {name for name, _ in scene.mount_site_names} == {"wrist_camera_mount", "tool0"}

    backend = HIYELXForgeBackend(cfg, design=so101)
    assert backend.design_ref == "local/so101-arm@1.0.0"
    assert set(backend.mount_names) == {"wrist_camera_mount", "tool0"}

    cam_before = backend.mount_position_xyz("wrist_camera_mount")
    assert all(isfinite(v) for v in cam_before)

    backend.write_command(
        SimulationCommand(
            joint_targets_rad={
                "m_shoulder_pan": 0.65,
                "m_shoulder_lift": 0.35,
                "m_elbow_flex": -0.4,
                "m_wrist_flex": 0.2,
                "m_wrist_roll": 0.1,
                "m_gripper_jaw": 0.5,
            }
        )
    )
    state = backend.read_state()
    for _ in range(25):
        state = backend.step(0.02)
    assert not state.safe_stopped
    assert len(state.joints) == 6
    assert all(isfinite(j.position_rad) and isfinite(j.velocity_rad_s) for j in state.joints)

    cam_after = backend.mount_position_xyz("wrist_camera_mount")
    moved = sum((a - b) ** 2 for a, b in zip(cam_before, cam_after, strict=True)) ** 0.5
    assert moved > 0.02


@pytest.mark.skipif(not is_mujoco_available(), reason="requires optional hiyelx[mujoco]")
def test_forge_compiles_bimanual_design_with_stl_visual_and_convex_collision(
    tmp_path: Path,
) -> None:
    design_dir = _write_bimanual_stl_design(tmp_path / "bimanual")
    report = validate_robot_design(design_dir, run_forge_smoke=True)
    assert report.valid, f"expected valid bimanual STL design, got errors={report.errors}"
    assert report.forge_smoke_passed is True

    loaded = load_robot_design(design_dir)
    cfg = RobotConfig(
        backend="sim",
        physics_engine="mujoco",
        robot=RobotMetadata(
            id="bimanual-sim",
            name="Bimanual Sim",
            version="1.0.0",
            design_ref=loaded.manifest.qualified_ref,
        ),
        components=[
            ComponentDefinition(
                id=ResourceIdentity(j.name),
                category=ComponentCategory.ACTUATOR,
                model="sim.servo",
                bind_to=ComponentBinding(joint=j.name),
                settings={"max_torque_nm": 8.0},
            )
            for j in loaded.tree.actuated_joints
        ],
    )

    scene = compile_design_to_mjcf(loaded, cfg)
    assert "<asset>" in scene.xml
    assert len(scene.mesh_assets) == 1
    assert scene.mesh_assets[0][0].endswith(".stl")
    # Visual STL mesh is strictly visual-only (contype="0" conaffinity="0")
    assert 'type="mesh"' in scene.xml
    assert 'contype="0" conaffinity="0"' in scene.xml
    # Explicit convex capsule override is active for physics collision (contype="1")
    assert 'name="col_left_upper" type="capsule"' in scene.xml
    assert 'contype="1" conaffinity="1"' in scene.xml

    backend = HIYELXForgeBackend(cfg, design=loaded)
    assert set(backend.mount_names) == {"head_camera", "left_tool0"}

    backend.write_command(
        SimulationCommand(
            joint_targets_rad={
                "left_shoulder": 0.45,
                "left_elbow": -0.35,
                "right_shoulder": -0.45,
                "right_elbow": 0.35,
            }
        )
    )
    state = backend.read_state()
    for _ in range(25):
        state = backend.step(0.02)
    assert not state.safe_stopped
    by_name = {j.name: j.position_rad for j in state.joints}
    assert by_name["left_shoulder"] > 0.15
    assert by_name["right_shoulder"] < -0.15


@pytest.mark.asyncio
async def test_studio_host_design_library_mesh_serving_and_workspace_isolation(
    tmp_path: Path,
) -> None:
    lib_root = tmp_path / "library"
    provider = LocalFsLibraryProvider(lib_root)

    # Save a local STL design and a private workspace design
    bimanual_src = _write_bimanual_stl_design(tmp_path / "src_bimanual")
    provider.save_design(bimanual_src, visibility="local")
    so101_ws_src = write_so101_reference_design(
        tmp_path / "src_ws_so101",
        visibility="workspace",
        owner_workspace_id="ws_secret",
    )
    provider.save_design(
        so101_ws_src.root_dir,
        visibility="workspace",
        owner_workspace_id="ws_secret",
    )

    asset_root = tmp_path / "studio_assets"
    asset_root.mkdir(mode=0o700, parents=True, exist_ok=True)
    host = StudioHost(asset_root, library_root=lib_root)
    await host.start()
    try:
        token = urlsplit(host.launch_url).fragment.removeprefix("capability=")

        # 1. Init canonical SO-101 in local scope via POST RPC
        st_init, _, body_init = await _raw_http_exchange(
            host,
            "POST",
            "/api/v1/library/designs",
            token=token,
            json_body={"action": "init_so101", "visibility": "local"},
        )
        assert st_init == 200
        init_doc = json.loads(body_init)
        assert init_doc["design"]["ref"] == "local/so101-arm@1.0.0"
        assert len(init_doc["design"]["mounts"]) == 2

        # 2. List without workspace_id must NOT expose ws_secret private design
        st_list_pub, _, body_list_pub = await _raw_http_exchange(
            host,
            "GET",
            "/api/v1/library/designs",
            token=token,
        )
        assert st_list_pub == 200
        pub_refs = {d["ref"] for d in json.loads(body_list_pub)["designs"]}
        assert "local/bimanual-stl@1.0.0" in pub_refs
        assert "local/so101-arm@1.0.0" in pub_refs
        assert "workspace/ws_secret/so101-arm@1.0.0" not in pub_refs

        # 3. Detail for private workspace design without matching workspace_id -> 403
        st_denied, _, _ = await _raw_http_exchange(
            host,
            "POST",
            "/api/v1/library/designs",
            token=token,
            json_body={
                "action": "detail",
                "ref": "workspace/ws_secret/so101-arm@1.0.0",
                "workspace_id": "ws_other",
            },
        )
        assert st_denied == 403

        # 4. Detail for local STL design returns capability-protected mesh_url
        st_det, _, body_det = await _raw_http_exchange(
            host,
            "POST",
            "/api/v1/library/designs",
            token=token,
            json_body={"action": "detail", "ref": "local/bimanual-stl@1.0.0"},
        )
        assert st_det == 200
        det_doc = json.loads(body_det)
        left_link = next(
            lnk for lnk in det_doc["design"]["links"] if lnk["name"] == "left_upper"
        )
        mesh_url: str = left_link["visuals"][0]["mesh_url"]
        expected_url = "/api/v1/library/mesh/local/bimanual-stl/1.0.0/meshes/visual/left_upper.stl"
        assert mesh_url == expected_url

        # 5. Fetch STL bytes with capability -> 200 model/stl
        st_mesh, mesh_headers, mesh_bytes = await _raw_http_exchange(
            host, "GET", mesh_url, token=token
        )
        assert st_mesh == 200
        assert mesh_headers["content-type"] == "model/stl"
        assert b"solid tetra" in mesh_bytes

        # 6. Fetch STL without capability -> 403
        st_noauth, _, _ = await _raw_http_exchange(host, "GET", mesh_url, token=None)
        assert st_noauth == 403

        # 7. Path traversal attempt -> 400
        st_trav, _, _ = await _raw_http_exchange(
            host,
            "GET",
            "/api/v1/library/mesh/local/bimanual-stl/1.0.0/../../secret.stl",
            token=token,
        )
        assert st_trav == 400

        # 8. Forge session init with design_ref loads RobotDesign directly into MuJoCo
        if is_mujoco_available():
            robot_yaml = (
                'schema_version: "2"\n'
                "backend: sim\n"
                "physics_engine: mujoco\n"
                "robot:\n"
                "  id: so101-studio\n"
                "  name: SO-101 Studio\n"
                "  version: 1.0.0\n"
                "components:\n"
                "  - id: shoulder_pan\n"
                "    category: actuator\n"
                "    model: sim.servo\n"
                "    bind_to:\n"
                "      joint: shoulder_pan\n"
                "    settings:\n"
                "      max_torque_nm: 2.0\n"
            )
            st_forge, _, body_forge = await _raw_http_exchange(
                host,
                "POST",
                "/api/v1/simulation/forge",
                token=token,
                json_body={
                    "action": "init",
                    "session_id": "design-test",
                    "robot_yaml": robot_yaml,
                    "design_ref": "local/so101-arm@1.0.0",
                },
            )
            assert st_forge == 200
            forge_doc = json.loads(body_forge)
            assert forge_doc["design_ref"] == "local/so101-arm@1.0.0"
            assert set(forge_doc["mount_names"]) == {"wrist_camera_mount", "tool0"}
    finally:
        await host.close()
