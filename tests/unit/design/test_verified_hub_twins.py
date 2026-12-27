"""Verification suite for @hiyelx Verified open-source Hub twins (SO-101 & UR5e v2.0.0)."""

from __future__ import annotations

import asyncio
from math import isclose, pi, sin
from pathlib import Path

import pytest

from hiyelx.design import (
    SO101_V2_FEETECH_BUS_IDS,
    SO101_V2_PHYSICS_PROFILE,
    SO101_V2_REF,
    UR5E_V2_PHYSICS_PROFILE,
    UR5E_V2_REF,
    VERIFIED_HUB_TWIN_REFS,
    generate_bound_robot_config,
    generate_so101_feetech_config,
    seed_verified_hub_twins,
    validate_robot_design,
    verify_robot_design_binding,
)
from hiyelx.design.studio_bridge import build_design_detail_document
from hiyelx.kinematics import MultiLimbKinematics
from hiyelx.runner import execute_run_target, resolve_run_target
from hiyelx.simulation import (
    ControllerConfig,
    DomainRandomizationSpec,
    HIYELXForgeBackend,
    is_mujoco_available,
    run_domain_randomization_suite,
)


def test_seed_verified_hub_twins_validates_geometry_profiles_and_bindings(
    tmp_path: Path,
) -> None:
    lib_root = tmp_path / "hub_lib"
    seeded = seed_verified_hub_twins(lib_root, overwrite=False)
    assert len(seeded) == 2

    by_ref = {d.manifest.qualified_ref: d for d in seeded}
    assert tuple(sorted(by_ref)) == tuple(sorted(VERIFIED_HUB_TWIN_REFS))

    # --- Twin #1: community/lerobot/so-101@2.0.0 ---
    so101 = by_ref[SO101_V2_REF]
    assert so101.manifest.visibility == "community"
    assert so101.manifest.publisher_slug == "lerobot"
    assert so101.manifest.version == "2.0.0"
    assert so101.manifest.license == "Apache-2.0"
    assert [j.name for j in so101.tree.actuated_joints] == [
        "shoulder_pan",
        "shoulder_lift",
        "elbow_flex",
        "wrist_flex",
        "wrist_roll",
        "gripper",
    ]
    assert set(so101.manifest.kinematic_groups) == {"arm", "gripper"}
    assert {m.name for m in so101.manifest.mounts} == {
        "tool0",
        "wrist_camera_mount",
        "overhead_camera_mount",
    }
    assert so101.physics_profile == SO101_V2_PHYSICS_PROFILE
    assert so101.physics_profile is not None
    assert isclose(
        so101.physics_profile.sensor_noise.encoder_resolution_rad,
        (2.0 * pi) / 4096.0,
        abs_tol=1e-6,
    )
    assert so101.physics_profile.bus.tx_latency_ms == 4.0

    so101_report = validate_robot_design(
        so101.root_dir,
        run_forge_smoke=is_mujoco_available(),
    )
    assert so101_report.valid, f"SO-101 validation errors: {so101_report.errors}"
    if is_mujoco_available():
        assert so101_report.forge_smoke_passed is True

    # Hardware Feetech STS3215 binding maps all 6 joints to Bus IDs 1..6 at 1 Mbps
    hw_cfg = generate_so101_feetech_config(so101, port="/dev/ttyACM0", backend="hardware")
    hw_bind = verify_robot_design_binding(hw_cfg, so101)
    assert hw_bind.valid, f"SO-101 hardware binding errors: {hw_bind.errors}"
    assert hw_bind.unbound_actuated_joints == ()
    for jname, expected_bus_id in SO101_V2_FEETECH_BUS_IDS.items():
        comp = next(c for c in hw_cfg.components if c.id.value == jname)
        assert comp.model == "feetech.sts3215"
        assert comp.settings["bus_id"] == expected_bus_id
        assert comp.settings["port"] == "/dev/ttyACM0"
        assert comp.settings["baudrate"] == 1_000_000

    # --- Twin #2: community/universal-robots/ur5e@2.0.0 ---
    ur5e = by_ref[UR5E_V2_REF]
    assert ur5e.manifest.visibility == "community"
    assert ur5e.manifest.publisher_slug == "universal-robots"
    assert ur5e.manifest.version == "2.0.0"
    assert ur5e.manifest.license == "BSD-3-Clause"
    assert [j.name for j in ur5e.tree.actuated_joints] == [
        "shoulder_pan_joint",
        "shoulder_lift_joint",
        "elbow_joint",
        "wrist_1_joint",
        "wrist_2_joint",
        "wrist_3_joint",
    ]
    assert {m.name for m in ur5e.manifest.mounts} == {
        "tool0",
        "wrist_ft_mount",
        "wrist_camera_mount",
    }
    assert ur5e.physics_profile == UR5E_V2_PHYSICS_PROFILE
    assert ur5e.physics_profile is not None
    assert ur5e.physics_profile.for_joint("shoulder_lift_joint").stall_torque_nm == 150.0
    assert ur5e.physics_profile.for_joint("wrist_3_joint").stall_torque_nm == 28.0
    assert ur5e.physics_profile.bus.tx_latency_ms == 2.0

    total_mass = sum(
        lk.inertial.mass_kg for lk in ur5e.tree.links if lk.inertial is not None
    )
    assert 20.0 <= total_mass <= 22.0

    ur5e_report = validate_robot_design(
        ur5e.root_dir,
        run_forge_smoke=is_mujoco_available(),
    )
    assert ur5e_report.valid, f"UR5e validation errors: {ur5e_report.errors}"
    if is_mujoco_available():
        assert ur5e_report.forge_smoke_passed is True

    # Cross-branch self-collision clearance & Studio detail document for both twins
    for twin in (so101, ur5e):
        ml = MultiLimbKinematics.from_design(twin)
        clear = ml.compute_cross_branch_clearance(ml.default_joint_positions())
        assert clear.colliding is False, f"{twin.manifest.qualified_ref} collided at rest: {clear}"

        detail = build_design_detail_document(twin)
        assert detail["has_physics_profile"] is True
        assert isinstance(detail["physics_profile"], dict)

    # Idempotent re-seed preserves identical SHA-256 digests
    reseeded = seed_verified_hub_twins(lib_root, overwrite=False)
    assert {d.manifest.qualified_ref: d.sha256_digest for d in reseeded} == {
        d.manifest.qualified_ref: d.sha256_digest for d in seeded
    }


@pytest.mark.skipif(not is_mujoco_available(), reason="mujoco not installed")
def test_so101_v2_passes_20_seed_forge_domain_randomization(tmp_path: Path) -> None:
    seeded = seed_verified_hub_twins(tmp_path / "hub")
    so101 = next(d for d in seeded if d.manifest.qualified_ref == SO101_V2_REF)
    cfg = generate_bound_robot_config(so101, backend="sim", physics_engine="mujoco")

    # Verify MJCF compiles calibrated STS3215 torque envelopes & jaw contact parameters
    backend = HIYELXForgeBackend(cfg, design=so101)
    assert backend.physics_profile == SO101_V2_PHYSICS_PROFILE
    assert 'ctrlrange="-2.4500 2.4500"' in backend.compiled_mjcf_xml
    assert 'friction="2 0.04 0.01"' in backend.compiled_mjcf_xml

    # Smooth 24-frame tabletop pick-approach trajectory (0.48 s at 50 Hz)
    frames: list[dict[str, float]] = []
    for i in range(24):
        u = i / 23.0
        s = 0.5 * (1.0 - sin((0.5 - u) * pi))
        frames.append(
            {
                "shoulder_pan": 0.25 * s,
                "shoulder_lift": 0.18 * s,
                "elbow_flex": -0.22 * s,
                "wrist_flex": 0.12 * s,
                "wrist_roll": 0.20 * s,
                "gripper": 0.35 * s,
            }
        )

    summary = run_domain_randomization_suite(
        cfg,
        frames,
        spec=DomainRandomizationSpec(
            mass_scale_pct=15.0,
            friction_scale_pct=20.0,
            damping_scale_pct=15.0,
            seed_count=20,
            base_seed=101,
        ),
        design=so101,
        controller=ControllerConfig(architecture="pid_ff"),
    )
    assert summary.total_runs == 20
    assert summary.passed_runs == 20, [
        r.failure_reasons for r in summary.reports if not r.passed
    ]
    assert summary.pass_rate_pct == 100.0
    assert summary.worst_rms_error_deg < 12.0


@pytest.mark.skipif(not is_mujoco_available(), reason="mujoco not installed")
def test_ur5e_v2_passes_20_seed_forge_domain_randomization(tmp_path: Path) -> None:
    seeded = seed_verified_hub_twins(tmp_path / "hub")
    ur5e = next(d for d in seeded if d.manifest.qualified_ref == UR5E_V2_REF)
    cfg = generate_bound_robot_config(ur5e, backend="sim", physics_engine="mujoco")

    # Verify MJCF compiles calibrated 150 Nm / 28 Nm harmonic-drive torque envelopes
    backend = HIYELXForgeBackend(cfg, design=ur5e)
    assert backend.physics_profile == UR5E_V2_PHYSICS_PROFILE
    assert 'ctrlrange="-150.0000 150.0000"' in backend.compiled_mjcf_xml
    assert 'ctrlrange="-28.0000 28.0000"' in backend.compiled_mjcf_xml

    # Smooth 24-frame industrial SE(3) sweep trajectory (0.48 s at 50 Hz)
    frames: list[dict[str, float]] = []
    for i in range(24):
        u = i / 23.0
        s = 0.5 * (1.0 - sin((0.5 - u) * pi))
        frames.append(
            {
                "shoulder_pan_joint": 0.30 * s,
                "shoulder_lift_joint": -0.22 * s,
                "elbow_joint": 0.28 * s,
                "wrist_1_joint": -0.15 * s,
                "wrist_2_joint": 0.25 * s,
                "wrist_3_joint": 0.35 * s,
            }
        )

    summary = run_domain_randomization_suite(
        cfg,
        frames,
        spec=DomainRandomizationSpec(
            mass_scale_pct=15.0,
            friction_scale_pct=20.0,
            damping_scale_pct=15.0,
            seed_count=20,
            base_seed=500,
        ),
        design=ur5e,
        controller=ControllerConfig(architecture="pid_ff"),
    )
    assert summary.total_runs == 20
    assert summary.passed_runs == 20, [
        r.failure_reasons for r in summary.reports if not r.passed
    ]
    assert summary.pass_rate_pct == 100.0
    assert summary.worst_rms_error_deg < 12.0


def test_hiyelx_run_executes_both_verified_hub_twins_offline(tmp_path: Path) -> None:
    lib_root = tmp_path / "run_hub"
    for target, expected_ref in (
        ("community/lerobot/so-101", SO101_V2_REF),
        ("ur5e", UR5E_V2_REF),
    ):
        resolved = resolve_run_target(
            target,
            physics="auto",
            library_root=lib_root,
            forge_available=is_mujoco_available(),
        )
        assert resolved.resolved_ref == expected_ref
        assert resolved.design is not None
        assert resolved.design.physics_profile is not None
        report = asyncio.run(execute_run_target(resolved, duration=0.0))
        assert report.ok is True
        assert report.startup_succeeded is True
        assert report.shutdown_succeeded is True
