"""Unit & CLI tests for HIYELX Single-Source Robot Design (model.urdf + design.yaml),
CAD URDF+Mesh Importer, RobotConfig v2 bind_to/calibration, and Scoped LibraryProvider.
"""

from __future__ import annotations

import json
import zipfile
from pathlib import Path

import pytest

from hiyelx.cli import main
from hiyelx.config import ConfigurationError
from hiyelx.config.v2 import (
    ComponentBinding,
    JointCalibration,
    load_robot_config_from_str,
)
from hiyelx.design import (
    DesignPackageError,
    UrdfTree,
    generate_bound_robot_config,
    import_urdf_design,
    load_robot_design,
    seed_verified_hiyelx_designs,
    validate_bindings_against_design,
    validate_robot_design,
    verify_robot_design_binding,
    write_so101_reference_design,
)
from hiyelx.kinematics import MultiLimbKinematics
from hiyelx.kinematics.types import URDFParseError
from hiyelx.library import (
    CompositeLibrary,
    LibraryAccessContext,
    LibraryAccessDeniedError,
    LibraryError,
    LocalFsLibraryProvider,
    StaticRegistryProvider,
)
from hiyelx.simulation import is_mujoco_available

BIMANUAL_URDF_WITH_MESH = """<?xml version="1.0"?>
<robot name="bimanual_cell">
  <link name="torso_link">
    <inertial><mass value="4.0"/></inertial>
    <visual><geometry><box size="0.3 0.3 0.5"/></geometry></visual>
  </link>

  <link name="left_upper_link">
    <inertial><mass value="0.5"/></inertial>
    <visual><geometry><mesh filename="meshes/arm.stl"/></geometry></visual>
    <collision><geometry><mesh filename="meshes/arm.stl"/></geometry></collision>
  </link>
  <joint name="left_shoulder" type="revolute">
    <parent link="torso_link"/>
    <child link="left_upper_link"/>
    <origin xyz="0 0.18 0.35"/>
    <axis xyz="0 1 0"/>
    <limit lower="-1.5" upper="1.5" velocity="3.0" effort="2.0"/>
  </joint>

  <link name="left_forearm_link">
    <inertial><mass value="0.4"/></inertial>
    <visual><geometry><cylinder radius="0.025" length="0.2"/></geometry></visual>
  </link>
  <joint name="left_elbow" type="revolute">
    <parent link="left_upper_link"/>
    <child link="left_forearm_link"/>
    <origin xyz="0 0 0.22"/>
    <axis xyz="0 1 0"/>
    <limit lower="-1.5" upper="1.5" velocity="3.0" effort="1.8"/>
  </joint>

  <link name="right_upper_link">
    <inertial><mass value="0.5"/></inertial>
    <visual><geometry><cylinder radius="0.03" length="0.22"/></geometry></visual>
  </link>
  <joint name="right_shoulder" type="revolute">
    <parent link="torso_link"/>
    <child link="right_upper_link"/>
    <origin xyz="0 -0.18 0.35"/>
    <axis xyz="0 1 0"/>
    <limit lower="-1.5" upper="1.5" velocity="3.0" effort="2.0"/>
  </joint>

  <link name="head_camera_mount"/>
  <joint name="torso_to_head_cam" type="fixed">
    <parent link="torso_link"/>
    <child link="head_camera_mount"/>
    <origin xyz="0.12 0 0.52"/>
  </joint>
</robot>
"""

CYCLIC_URDF = """<?xml version="1.0"?>
<robot name="cyclic_bot">
  <link name="a"/>
  <link name="b"/>
  <joint name="j1" type="revolute"><parent link="a"/><child link="b"/></joint>
  <joint name="j2" type="revolute"><parent link="b"/><child link="a"/></joint>
</robot>
"""


def test_branching_urdf_tree_bimanual_extraction_and_cycle_rejection() -> None:
    tree = UrdfTree.from_urdf_xml(BIMANUAL_URDF_WITH_MESH)
    assert tree.root_link == "torso_link"
    assert len(tree.links) == 5
    assert len(tree.actuated_joints) == 3
    assert len(tree.fixed_joints) == 1

    branches = tree.detect_serial_branches()
    assert branches["arm_left"] == ("left_shoulder", "left_elbow")
    assert branches["arm_right"] == ("right_shoulder",)

    left_chain = tree.extract_kinematic_chain(branches["arm_left"], chain_name="left")
    assert left_chain.dof == 2
    assert left_chain.joint_names == ("left_shoulder", "left_elbow")

    with pytest.raises(URDFParseError, match="cycle"):
        UrdfTree.from_urdf_xml(CYCLIC_URDF)


def test_import_urdf_zip_auto_groups_safe_collision_overrides_and_zip_slip_block(
    tmp_path: Path,
) -> None:
    # Build a CAD export ZIP containing URDF + STL mesh with raw concave collision
    cad_zip = tmp_path / "bimanual_cad.zip"
    with zipfile.ZipFile(cad_zip, "w") as zf:
        zf.writestr("cad/robot.urdf", BIMANUAL_URDF_WITH_MESH)
        zf.writestr("cad/meshes/arm.stl", b"solid arm\nendsolid arm\n")

    imported_dir = tmp_path / "imported_bimanual"
    loaded = import_urdf_design(
        cad_zip,
        imported_dir,
        design_id="bimanual-cell",
        name="Bimanual Test Cell",
    )

    assert loaded.manifest.id == "bimanual-cell"
    assert loaded.manifest.archetype == "bimanual"
    assert "arm_left" in loaded.manifest.kinematic_groups
    assert "arm_right" in loaded.manifest.kinematic_groups
    assert loaded.visual_mesh_files == ("meshes/visual/arm.stl",)
    assert (imported_dir / "meshes" / "visual" / "arm.stl").is_file()
    # Concave mesh collision auto-mitigated with convex primitive override
    assert "left_upper_link" in loaded.manifest.collision_overrides
    assert any(m.name == "head_camera_mount" for m in loaded.manifest.mounts)

    val_report = validate_robot_design(imported_dir)
    assert val_report.valid is True
    assert val_report.errors == ()

    # Malicious zip-slip archive fails closed
    bad_zip = tmp_path / "evil.zip"
    with zipfile.ZipFile(bad_zip, "w") as zf:
        zf.writestr("../escape.urdf", "<robot name='evil'><link name='a'/></robot>")
    with pytest.raises(DesignPackageError, match="unsafe zip entry"):
        import_urdf_design(bad_zip, tmp_path / "evil_out")


def test_robot_config_v2_design_ref_bind_to_and_calibration_separation(tmp_path: Path) -> None:
    so101_dir = tmp_path / "so101"
    design = write_so101_reference_design(so101_dir)
    assert design.manifest.id == "so101-arm"
    assert set(design.manifest.kinematic_groups.keys()) == {"arm", "gripper"}

    yaml_text = """
schema_version: "2"
backend: sim
physics_engine: kinematic
robot:
  id: bench-so101-01
  name: Bench SO-101 #1
  design_ref: local/so101-arm@1.0.0
components:
  - id: shoulder_pan
    category: actuator
    model: sim.servo
    bind_to:
      joint: shoulder_pan
    calibration:
      zero_offset_rad: 0.05
      direction: -1
      trim_rad: 0.01
  - id: wrist_cam
    category: vision
    model: mock.camera
    bind_to:
      mount: wrist_camera_mount
"""
    cfg = load_robot_config_from_str(yaml_text)
    assert cfg.robot.design_ref == "local/so101-arm@1.0.0"
    pan = cfg.components[0]
    assert pan.bind_to == ComponentBinding(joint="shoulder_pan")
    assert pan.calibration is not None
    assert pan.calibration == JointCalibration(zero_offset_rad=0.05, direction=-1, trim_rad=0.01)

    # Calibration math round-trip
    hw_angle = pan.calibration.logical_to_hardware_rad(0.4)
    assert hw_angle == pytest.approx(-0.34, abs=1e-9)
    assert pan.calibration.hardware_to_logical_rad(hw_angle) == pytest.approx(0.4, abs=1e-9)

    # Binding cross-validation passes cleanly
    assert validate_bindings_against_design(cfg, design) == ()

    # Unknown joint binding caught cleanly
    bad_yaml = yaml_text.replace("joint: shoulder_pan", "joint: nonexistent_joint")
    bad_cfg = load_robot_config_from_str(bad_yaml)
    bind_errors = validate_bindings_against_design(bad_cfg, design)
    assert len(bind_errors) == 1
    assert "nonexistent_joint" in bind_errors[0]

    # Specifying both joint and mount fails closed in Pydantic
    with pytest.raises(ConfigurationError):
        load_robot_config_from_str(
            """
schema_version: "2"
robot:
  id: bad-bind
  name: Bad Bind
components:
  - id: m1
    category: actuator
    model: sim.servo
    bind_to:
      joint: shoulder_pan
      mount: tool0
"""
        )


def test_scoped_library_visibility_isolation_fork_and_static_registry(tmp_path: Path) -> None:
    lib_root = tmp_path / "library"
    local_lib = LocalFsLibraryProvider(lib_root)

    # Create SO-101 draft and save into private workspace ws-acme (restricted to team-lab)
    draft_dir = tmp_path / "so101_draft"
    write_so101_reference_design(draft_dir)

    ws_design = local_lib.save_design(
        draft_dir,
        visibility="workspace",
        owner_workspace_id="ws-acme",
        allowed_locations=("team-lab",),
    )
    assert ws_design.manifest.qualified_ref == "workspace/ws-acme/so101-arm@1.0.0"

    # Publish a community version too and capture registry entry
    reg_entry_path = tmp_path / "registry" / "so101_entry.json"
    comm_design, comm_entry = local_lib.publish_design(
        draft_dir,
        target_visibility="community",
        run_forge_smoke=is_mujoco_available(),
        registry_entry_out=reg_entry_path,
    )
    assert comm_design.manifest.qualified_ref == "community/hiyelx/so101-arm@1.0.0"
    assert reg_entry_path.is_file()
    assert comm_entry["verified"] is True

    # Isolation check 1: ws-acme + team-lab sees BOTH workspace private + community
    ctx_acme_lab = LibraryAccessContext(workspace_id="ws-acme", location_ids=("team-lab",))
    acme_refs = {e.ref for e in local_lib.list_entries(ctx_acme_lab)}
    assert "workspace/ws-acme/so101-arm@1.0.0" in acme_refs
    assert "community/hiyelx/so101-arm@1.0.0" in acme_refs

    # Isolation check 2: ws-acme in another team ('team-prod') CANNOT see team-lab private design
    ctx_acme_prod = LibraryAccessContext(workspace_id="ws-acme", location_ids=("team-prod",))
    prod_refs = {e.ref for e in local_lib.list_entries(ctx_acme_prod)}
    assert "workspace/ws-acme/so101-arm@1.0.0" not in prod_refs
    assert "community/hiyelx/so101-arm@1.0.0" in prod_refs

    # Isolation check 3: rival workspace ws-other gets LibraryAccessDeniedError on direct resolve
    ctx_other = LibraryAccessContext(workspace_id="ws-other", location_ids=("team-lab",))
    other_refs = {e.ref for e in local_lib.list_entries(ctx_other)}
    assert "workspace/ws-acme/so101-arm@1.0.0" not in other_refs
    with pytest.raises(LibraryAccessDeniedError):
        local_lib.resolve_design("workspace/ws-acme/so101-arm@1.0.0", ctx_other)

    # Legacy 2-segment community/<id>@<version> resolves cleanly for backwards compatibility
    legacy_resolved = local_lib.resolve_design("community/so101-arm@1.0.0", ctx_other)
    assert legacy_resolved is not None
    assert legacy_resolved.manifest.qualified_ref == "community/hiyelx/so101-arm@1.0.0"

    # Fork community design into ws-other private workspace (author transitions cleanly to ws-other)
    forked = local_lib.fork_design(
        "community/hiyelx/so101-arm@1.0.0",
        ctx_other,
        target_visibility="workspace",
        target_workspace_id="ws-other",
        new_id="so101-custom",
    )
    assert forked.manifest.qualified_ref == "workspace/ws-other/so101-custom@1.0.0"
    assert forked.manifest.forked_from == "community/hiyelx/so101-arm@1.0.0"
    assert forked.manifest.author == "ws-other"

    # StaticRegistryProvider + CompositeLibrary merge cleanly
    index_file = tmp_path / "index.json"
    index_file.write_text(
        json.dumps(
            {
                "entries": [
                    {
                        **comm_entry,
                        "ref": "community/ur5e-demo@1.0.0",
                        "id": "ur5e-demo",
                        "name": "UR5e Community Demo",
                    }
                ]
            }
        ),
        encoding="utf-8",
    )
    composite = CompositeLibrary([local_lib, StaticRegistryProvider(index_file)])
    merged_refs = {e.ref for e in composite.list_entries(ctx_other)}
    assert "community/ur5e-demo@1.0.0" in merged_refs
    assert "workspace/ws-other/so101-custom@1.0.0" in merged_refs
    assert "workspace/ws-acme/so101-arm@1.0.0" not in merged_refs

    # Publishing a broken design without override fails closed
    bad_dir = tmp_path / "bad_design"
    bad_dir.mkdir()
    with pytest.raises(LibraryError, match="refusing to publish invalid design"):
        local_lib.publish_design(bad_dir, target_visibility="community")


def test_cli_design_workflow_end_to_end(
    tmp_path: Path,
    capsys: pytest.CaptureFixture[str],
) -> None:
    so101_out = tmp_path / "cli_so101"
    lib_root = tmp_path / "cli_lib"
    reg_out = tmp_path / "entry.json"

    # 1. init-so101
    assert main(["design", "init-so101", str(so101_out), "--json"]) == 0
    init_doc = json.loads(capsys.readouterr().out)
    assert init_doc["id"] == "so101-arm"
    assert init_doc["actuated_joint_count"] == 6

    # 2. check (with --forge-smoke when MuJoCo is available)
    check_args = ["design", "check", str(so101_out), "--json"]
    if is_mujoco_available():
        check_args.insert(3, "--forge-smoke")
    assert main(check_args) == 0
    chk_doc = json.loads(capsys.readouterr().out)
    assert chk_doc["valid"] is True
    if is_mujoco_available():
        assert chk_doc["forge_smoke_passed"] is True

    # 3. publish to workspace + community
    assert (
        main(
            [
                "design",
                "publish",
                str(so101_out),
                "--visibility",
                "workspace",
                "--workspace",
                "ws-founder",
                "--root",
                str(lib_root),
                "--json",
            ]
        )
        == 0
    )
    pub_ws = json.loads(capsys.readouterr().out)
    assert pub_ws["ref"] == "workspace/ws-founder/so101-arm@1.0.0"

    assert (
        main(
            [
                "design",
                "publish",
                str(so101_out),
                "--visibility",
                "community",
                "--root",
                str(lib_root),
                "--registry-out",
                str(reg_out),
                "--json",
            ]
        )
        == 0
    )
    pub_comm = json.loads(capsys.readouterr().out)
    assert pub_comm["ref"] == "community/hiyelx/so101-arm@1.0.0"
    assert reg_out.is_file()

    # 4. list with isolation
    assert (
        main(["design", "list", "--root", str(lib_root), "--workspace", "ws-founder", "--json"])
        == 0
    )
    ls_founder = json.loads(capsys.readouterr().out)
    assert ls_founder["count"] == 2

    assert (
        main(["design", "list", "--root", str(lib_root), "--workspace", "ws-guest", "--json"])
        == 0
    )
    ls_guest = json.loads(capsys.readouterr().out)
    assert ls_guest["count"] == 1
    assert ls_guest["entries"][0]["visibility"] == "community"

    # 5. import standalone URDF via CLI
    urdf_src = tmp_path / "raw_cad"
    urdf_src.mkdir()
    (urdf_src / "meshes").mkdir()
    (urdf_src / "meshes" / "arm.stl").write_bytes(b"solid a\nendsolid a\n")
    (urdf_src / "bimanual.urdf").write_text(BIMANUAL_URDF_WITH_MESH, encoding="utf-8")
    imp_out = tmp_path / "cli_imported"
    assert main(["design", "import", str(urdf_src), "--out", str(imp_out), "--json"]) == 0
    imp_doc = json.loads(capsys.readouterr().out)
    assert imp_doc["archetype"] == "bimanual"
    assert imp_doc["visual_mesh_count"] == 1
    assert imp_doc["collision_override_count"] == 1
    assert load_robot_design(imp_out).manifest.id == "bimanual_cell"


def test_all_five_verified_hiyelx_community_designs_validate_bind_and_clear(
    tmp_path: Path,
) -> None:
    lib_root = tmp_path / "library"
    seeded = seed_verified_hiyelx_designs(lib_root, overwrite=False)
    assert len(seeded) == 5

    by_ref = {d.manifest.qualified_ref: d for d in seeded}
    expected_joints = {
        "community/hiyelx/discobolus-a6@1.0.0": 6,
        "community/hiyelx/kouros-s5@1.0.0": 6,
        "community/hiyelx/laocoon-b8@1.0.0": 8,
        "community/hiyelx/lagari-r2@1.0.0": 2,
        "community/hiyelx/hera-m6@1.0.0": 8,
    }
    assert set(by_ref.keys()) == set(expected_joints.keys())

    for ref, expected_dof in expected_joints.items():
        design = by_ref[ref]
        assert design.manifest.visibility == "community"
        assert design.manifest.publisher_slug == "hiyelx"
        assert len(design.tree.actuated_joints) == expected_dof

        report = validate_robot_design(
            design.root_dir,
            run_forge_smoke=is_mujoco_available(),
        )
        assert report.valid is True, f"{ref} validation failed: {report.errors}"
        assert report.errors == ()
        if is_mujoco_available():
            assert report.forge_smoke_passed is True, f"{ref} Forge smoke failed"

        cfg = generate_bound_robot_config(design)
        bind_report = verify_robot_design_binding(cfg, design)
        assert bind_report.valid is True, f"{ref} binding failed: {bind_report.errors}"
        assert bind_report.unbound_actuated_joints == ()
        assert len(bind_report.bound_joints) == expected_dof

        ml = MultiLimbKinematics.from_design(design)
        clear = ml.compute_cross_branch_clearance(ml.default_joint_positions())
        assert clear.colliding is False, f"{ref} collided at rest: {clear}"
        assert clear.min_clearance_m > 0.03

    # Verify floating base on Lagari R2 AMR and combined mobile_manipulator groups on Hera M6
    assert by_ref["community/hiyelx/lagari-r2@1.0.0"].manifest.floating_base is True
    hera = by_ref["community/hiyelx/hera-m6@1.0.0"]
    assert hera.manifest.archetype == "mobile_manipulator"
    assert hera.manifest.floating_base is True
    assert hera.manifest.kinematic_groups["arm"].role == "manipulator"
    assert hera.manifest.kinematic_groups["drive"].role == "mobile_base"

    # Verify cross-arm self-collision triggers directly on the redesigned 2x4-DOF Laocoon B8
    bimanual = by_ref["community/hiyelx/laocoon-b8@1.0.0"]
    ml_bi = MultiLimbKinematics.from_design(bimanual, min_self_collision_clearance_m=0.02)
    hit = ml_bi.compute_cross_branch_clearance(
        {
            "left_shoulder_yaw": -1.25,
            "left_shoulder_pitch": 1.25,
            "left_elbow_pitch": 0.35,
            "left_wrist_pitch": 0.15,
            "right_shoulder_yaw": 1.25,
            "right_shoulder_pitch": 1.25,
            "right_elbow_pitch": 0.35,
            "right_wrist_pitch": 0.15,
        }
    )
    assert hit.colliding is True
    assert hit.closest_pair is not None
    assert any(link.startswith("left_") for link in hit.closest_pair)
    assert any(link.startswith("right_") for link in hit.closest_pair)

    # Idempotent re-seed without overwrite keeps all 5 packages intact
    reseeded = seed_verified_hiyelx_designs(lib_root, overwrite=False)
    assert {d.manifest.qualified_ref for d in reseeded} == set(expected_joints.keys())
