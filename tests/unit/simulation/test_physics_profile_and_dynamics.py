"""Tests for ``physics_profile.yaml`` schema, Design integration, and Forge Sim-to-Real dynamics."""

from __future__ import annotations

from math import isclose, pi
from pathlib import Path
from typing import cast

import pytest
import yaml

from hiyelx.config.v2.models import (
    ComponentBinding,
    ComponentDefinition,
    RobotConfig,
    RobotMetadata,
)
from hiyelx.core.types import ComponentCategory
from hiyelx.design import (
    ActuatorDynamicsProfile,
    BusLatencyProfile,
    CalibrationProvenance,
    ContactProfile,
    DesignPackageError,
    PhysicsProfile,
    PhysicsProfileError,
    SensorNoiseProfile,
    dump_physics_profile_yaml,
    load_physics_profile,
    load_physics_profile_from_str,
    load_robot_design,
    validate_robot_design,
    write_so101_reference_design,
)
from hiyelx.resources import ResourceIdentity
from hiyelx.simulation import (
    ControllerConfig,
    DomainRandomizationSpec,
    HIYELXForgeBackend,
    SimulationCommand,
    compile_robot_to_mjcf,
    create_simulation_backend,
    is_mujoco_available,
    run_domain_randomization_suite,
    verify_trajectory_in_forge,
)
from hiyelx.simulation.forge.dynamics import (
    CommandLatencyBuffer,
    ObservationLatencyBuffer,
    apply_gear_backlash,
    apply_torque_speed_envelope,
    quantize_encoder,
)


def _two_joint_arm_config(*, with_gripper: bool = False) -> RobotConfig:
    components: list[ComponentDefinition] = [
        ComponentDefinition(
            id=ResourceIdentity("j1"),
            category=ComponentCategory.ACTUATOR,
            model="sim.servo",
            settings={
                "axis": "z",
                "min_angle_deg": -120.0,
                "max_angle_deg": 120.0,
                "max_torque_nm": 12.0,
                "home_rad": 0.0,
            },
        ),
        ComponentDefinition(
            id=ResourceIdentity("j2"),
            category=ComponentCategory.ACTUATOR,
            model="sim.servo",
            settings={
                "axis": "y",
                "min_angle_deg": -120.0,
                "max_angle_deg": 120.0,
                "max_torque_nm": 12.0,
                "home_rad": 0.0,
            },
        ),
    ]
    if with_gripper:
        components.append(
            ComponentDefinition(
                id=ResourceIdentity("gripper"),
                category=ComponentCategory.ACTUATOR,
                model="sim.gripper",
                settings={
                    "min_aperture_m": 0.0,
                    "max_aperture_m": 0.08,
                    "max_force_n": 30.0,
                },
            )
        )
    return RobotConfig(
        backend="sim",
        physics_engine="mujoco",
        robot=RobotMetadata(id="sim2real-arm", name="Sim2Real Test Arm", version="2.0.0"),
        components=components,
    )


def test_physics_profile_yaml_round_trip_and_joint_merging() -> None:
    profile = PhysicsProfile(
        name="sts3215-7v4-calibrated",
        default_actuator=ActuatorDynamicsProfile(
            damping_nm_s_rad=0.14,
            armature_kg_m2=0.008,
            frictionloss_nm=0.03,
            stall_torque_nm=1.91,
            no_load_speed_rad_s=4.8,
            backlash_rad=0.015,
            torque_bandwidth_hz=35.0,
            kp_override=18.0,
            kd_override=1.4,
        ),
        joints={
            "shoulder_lift": ActuatorDynamicsProfile(
                damping_nm_s_rad=0.22,
                stall_torque_nm=2.85,
                backlash_rad=0.0,
            ),
        },
        bus=BusLatencyProfile(tx_latency_ms=4.0, rx_latency_ms=4.0, jitter_ms=1.0, seed=7),
        contact=ContactProfile(
            grasp_friction=(2.2, 0.04, 0.01),
            solref=(0.006, 1.0),
            solimp=(0.94, 0.99, 0.001),
            floor_friction=0.75,
        ),
        sensor_noise=SensorNoiseProfile(
            enabled=True,
            seed=99,
            joint_position_std_rad=0.0008,
            joint_velocity_std_rad_s=0.012,
            encoder_resolution_rad=(2.0 * pi) / 4096.0,
        ),
        provenance=CalibrationProvenance(
            source="sysid_measured",
            measured_rmse_deg=0.92,
            notes="Measured on SO-101 rev2 bench",
        ),
    )

    dumped = dump_physics_profile_yaml(profile)
    restored = load_physics_profile_from_str(dumped)
    assert restored == profile

    default_resolved = restored.for_joint("elbow_flex")
    assert default_resolved.damping_nm_s_rad == 0.14
    assert default_resolved.backlash_rad == 0.015

    # Explicit joint override replaces specified fields (including backlash_rad=0.0)
    # while inheriting unspecified fields from default_actuator.
    shoulder = restored.for_joint("shoulder_lift")
    assert shoulder.damping_nm_s_rad == 0.22
    assert shoulder.stall_torque_nm == 2.85
    assert shoulder.backlash_rad == 0.0
    assert shoulder.armature_kg_m2 == 0.008
    assert shoulder.no_load_speed_rad_s == 4.8

    # Component ID fallback lookup works when joint name is not present
    via_comp = restored.for_joint("unmatched_urdf_joint", component_id="shoulder_lift")
    assert via_comp.stall_torque_nm == 2.85


@pytest.mark.parametrize(
    "bad_yaml",
    [
        "not_a_mapping_list:\n- 1\n",  # unknown top-level field
        "- just\n- a\n- list\n",  # non-mapping root
        "name: '   '\n",  # blank name
        "default_actuator:\n  damping_nm_s_rad: -0.1\n",  # negative damping
        "default_actuator:\n  stall_torque_nm: 0.0\n",  # non-positive stall torque
        "default_actuator:\n  backlash_rad: 0.8\n",  # backlash > 0.5 rad
        "bus:\n  tx_latency_ms: 600.0\n",  # > 500 ms
        "bus:\n  jitter_ms: -1.0\n",  # negative jitter
        "contact:\n  grasp_friction: [0.0, 0.02, 0.01]\n",  # zero friction
        "contact:\n  solimp: [0.99, 0.90, 0.001]\n",  # dmin > dmax
        "contact:\n  floor_friction: -0.5\n",  # negative floor friction
        "sensor_noise:\n  encoder_resolution_rad: -0.01\n",  # negative resolution
        "joints:\n  '  ':\n    damping_nm_s_rad: 0.1\n",  # blank joint key
        "default_actuator:\n  unknown_key: 1.0\n",  # extra="forbid"
    ],
)
def test_physics_profile_fail_closed_validation(bad_yaml: str) -> None:
    with pytest.raises(PhysicsProfileError):
        load_physics_profile_from_str(bad_yaml)


def test_load_physics_profile_missing_file_raises(tmp_path: Path) -> None:
    with pytest.raises(PhysicsProfileError, match="not found"):
        load_physics_profile(tmp_path / "does_not_exist.yaml")


def test_robot_design_loads_and_cross_validates_physics_profile(tmp_path: Path) -> None:
    design_dir = tmp_path / "so101_cal"
    write_so101_reference_design(design_dir)

    base_design = load_robot_design(design_dir)
    assert base_design.physics_profile is None
    assert base_design.to_summary_dict()["has_physics_profile"] is False

    profile = PhysicsProfile(
        name="so101-sts3215-profile",
        default_actuator=ActuatorDynamicsProfile(
            damping_nm_s_rad=0.12,
            armature_kg_m2=0.006,
            frictionloss_nm=0.02,
            stall_torque_nm=1.91,
            no_load_speed_rad_s=5.0,
            backlash_rad=0.01,
        ),
        joints={
            "shoulder_lift": ActuatorDynamicsProfile(
                damping_nm_s_rad=0.18,
                stall_torque_nm=2.8,
            ),
        },
        bus=BusLatencyProfile(tx_latency_ms=4.0, rx_latency_ms=4.0, jitter_ms=0.5),
    )
    (design_dir / "physics_profile.yaml").write_text(
        dump_physics_profile_yaml(profile),
        encoding="utf-8",
    )
    manifest_path = design_dir / "design.yaml"
    manifest_raw = cast(
        dict[str, object],
        yaml.safe_load(manifest_path.read_text(encoding="utf-8")),
    )
    manifest_raw["physics_profile"] = "physics_profile.yaml"
    manifest_path.write_text(yaml.safe_dump(manifest_raw, sort_keys=False), encoding="utf-8")

    loaded = load_robot_design(design_dir)
    assert loaded.physics_profile == profile
    assert loaded.to_summary_dict()["has_physics_profile"] is True
    assert loaded.sha256_digest != base_design.sha256_digest

    # Editing physics_profile.yaml deterministically updates package SHA-256 digest.
    updated_profile = profile.model_copy(
        update={"provenance": CalibrationProvenance(source="sysid_measured", measured_rmse_deg=1.1)}
    )
    (design_dir / "physics_profile.yaml").write_text(
        dump_physics_profile_yaml(updated_profile),
        encoding="utf-8",
    )
    reloaded = load_robot_design(design_dir)
    assert reloaded.sha256_digest != loaded.sha256_digest

    report = validate_robot_design(design_dir, run_forge_smoke=is_mujoco_available())
    assert report.valid, f"unexpected validation errors: {report.errors}"
    if is_mujoco_available():
        assert report.forge_smoke_passed is True


def test_robot_design_rejects_unknown_joint_or_missing_profile(tmp_path: Path) -> None:
    design_dir = tmp_path / "so101_bad_profile"
    write_so101_reference_design(design_dir)

    manifest_path = design_dir / "design.yaml"
    manifest_raw = cast(
        dict[str, object],
        yaml.safe_load(manifest_path.read_text(encoding="utf-8")),
    )
    manifest_raw["physics_profile"] = "physics_profile.yaml"
    manifest_path.write_text(yaml.safe_dump(manifest_raw, sort_keys=False), encoding="utf-8")

    # Missing file fails closed
    with pytest.raises(DesignPackageError, match="not found"):
        load_robot_design(design_dir)

    # Unknown URDF joint fails closed
    bad_profile = PhysicsProfile(
        name="bad-joints",
        joints={"nonexistent_urdf_joint": ActuatorDynamicsProfile(damping_nm_s_rad=0.1)},
    )
    (design_dir / "physics_profile.yaml").write_text(
        dump_physics_profile_yaml(bad_profile),
        encoding="utf-8",
    )
    with pytest.raises(DesignPackageError, match="unknown URDF joint"):
        load_robot_design(design_dir)

    # Path traversal in design.yaml fails closed
    manifest_raw["physics_profile"] = "../escape.yaml"
    manifest_path.write_text(yaml.safe_dump(manifest_raw, sort_keys=False), encoding="utf-8")
    with pytest.raises(DesignPackageError, match="invalid design.yaml"):
        load_robot_design(design_dir)


def test_pure_python_dynamics_helpers() -> None:
    # Backlash deadband
    assert apply_gear_backlash(0.03, 0.0) == 0.03
    assert apply_gear_backlash(0.015, 0.04) == 0.0
    assert apply_gear_backlash(-0.019, 0.04) == 0.0
    assert isclose(apply_gear_backlash(0.05, 0.04), 0.03, abs_tol=1e-9)
    assert isclose(apply_gear_backlash(-0.05, 0.04), -0.03, abs_tol=1e-9)

    # Linear torque-speed envelope
    tau, sat = apply_torque_speed_envelope(
        5.0, 0.0, stall_torque_nm=10.0, no_load_speed_rad_s=4.0
    )
    assert isclose(tau, 5.0) and not sat

    # Motoring at 50% no-load speed -> available torque drops to 50% (5.0 Nm)
    tau, sat = apply_torque_speed_envelope(
        8.0, 2.0, stall_torque_nm=10.0, no_load_speed_rad_s=4.0
    )
    assert isclose(tau, 5.0, abs_tol=1e-9) and sat

    # Motoring at >= no-load speed -> 0 Nm available
    tau, sat = apply_torque_speed_envelope(
        3.0, 4.5, stall_torque_nm=10.0, no_load_speed_rad_s=4.0
    )
    assert isclose(tau, 0.0, abs_tol=1e-9) and sat

    # Braking (torque opposes velocity) -> full stall torque remains available
    tau, sat = apply_torque_speed_envelope(
        -9.0, 3.0, stall_torque_nm=10.0, no_load_speed_rad_s=4.0
    )
    assert isclose(tau, -9.0, abs_tol=1e-9) and not sat

    # Encoder quantization
    res = (2.0 * pi) / 4096.0
    q = quantize_encoder(0.123456, res)
    assert isclose(q / res, round(q / res), abs_tol=1e-9)
    assert quantize_encoder(0.123456, 0.0) == 0.123456


def test_command_and_observation_latency_buffers() -> None:
    tx = CommandLatencyBuffer(tx_latency_ms=10.0, jitter_ms=4.0, seed=123)
    assert tx.active
    t1 = tx.enqueue(0.000, SimulationCommand(joint_targets_rad={"j1": 0.1}))
    t2 = tx.enqueue(0.002, SimulationCommand(joint_targets_rad={"j1": 0.2}))
    t3 = tx.enqueue(0.004, SimulationCommand(joint_targets_rad={"j1": 0.3}))
    # FIFO non-reordering invariant under jitter
    assert t1 <= t2 <= t3
    assert tx.pending_count == 3
    assert tx.pop_ready(0.005) == []
    delivered = tx.pop_ready(t3 + 0.001)
    assert [c.joint_targets_rad for c in delivered] == [{"j1": 0.1}, {"j1": 0.2}, {"j1": 0.3}]

    # Deterministic after reset
    tx.reset()
    t1_repeat = tx.enqueue(0.000, SimulationCommand(joint_targets_rad={"j1": 0.1}))
    assert isclose(t1_repeat, t1, abs_tol=1e-12)

    # RX observation delay buffer
    rx = ObservationLatencyBuffer(rx_latency_ms=10.0)
    assert rx.active
    rx.record(0.000, {"j1": (0.0, 0.0)})
    rx.record(0.010, {"j1": (0.5, 1.0)})
    rx.record(0.020, {"j1": (1.0, 2.0)})
    assert rx.sample(0.005) == {"j1": (0.0, 0.0)}
    assert rx.sample(0.015) == {"j1": (0.0, 0.0)}
    assert rx.sample(0.020) == {"j1": (0.5, 1.0)}
    assert rx.sample(0.030) == {"j1": (1.0, 2.0)}


@pytest.mark.skipif(not is_mujoco_available(), reason="mujoco not installed")
def test_mjcf_compiler_applies_physics_profile_overrides() -> None:
    cfg = _two_joint_arm_config(with_gripper=True)
    profile = PhysicsProfile(
        name="forge-xml-test",
        default_actuator=ActuatorDynamicsProfile(
            damping_nm_s_rad=0.275,
            armature_kg_m2=0.0123,
            frictionloss_nm=0.045,
            stall_torque_nm=6.5,
            kp_override=35.0,
            kd_override=2.5,
        ),
        joints={
            "j2": ActuatorDynamicsProfile(
                damping_nm_s_rad=0.41,
                stall_torque_nm=3.25,
            )
        },
        contact=ContactProfile(
            grasp_friction=(2.4, 0.05, 0.012),
            solref=(0.005, 1.1),
            solimp=(0.92, 0.98, 0.002),
            floor_friction=0.62,
        ),
    )

    scene = compile_robot_to_mjcf(cfg, physics_profile=profile)
    assert 'damping="0.2750" armature="0.0123" frictionloss="0.0450"' in scene.xml
    assert 'damping="0.4100" armature="0.0123" frictionloss="0.0450"' in scene.xml
    assert 'ctrlrange="-6.5000 6.5000"' in scene.xml
    assert 'ctrlrange="-3.2500 3.2500"' in scene.xml
    assert 'friction="2.4 0.05 0.012" solimp="0.92 0.98 0.002" solref="0.005 1.1"' in scene.xml
    assert 'friction="0.6200 0.015 0.002"' in scene.xml

    j1_spec = next(j for j in scene.joints if j.component_id == "j1")
    j2_spec = next(j for j in scene.joints if j.component_id == "j2")
    assert isclose(j1_spec.max_torque_nm, 6.5)
    assert isclose(j1_spec.kp, 35.0)
    assert isclose(j1_spec.kd, 2.5)
    assert isclose(j2_spec.max_torque_nm, 3.25)


@pytest.mark.skipif(not is_mujoco_available(), reason="mujoco not installed")
def test_forge_tx_and_rx_bus_latency_end_to_end() -> None:
    cfg = _two_joint_arm_config()
    tx_profile = PhysicsProfile(
        name="tx-delay-20ms",
        bus=BusLatencyProfile(tx_latency_ms=20.0, rx_latency_ms=0.0, jitter_ms=0.0),
    )
    backend = HIYELXForgeBackend(
        cfg,
        physics_profile=tx_profile,
        gravity_xyz=(0.0, 0.0, 0.0),
    )
    backend.set_joint_positions_direct({"j1": 0.0, "j2": 0.0})
    backend.write_command(SimulationCommand(joint_targets_rad={"j1": 0.6, "j2": 0.0}))

    # During [0.00, 0.02), command scheduled for t=0.020 has not yet arrived.
    st1 = backend.step(0.02)
    j1_t1 = next(j for j in st1.joints if j.name == "j1")
    assert abs(j1_t1.position_rad) < 1e-4

    # During [0.02, 0.04), command arrives at t=0.020 and drives j1 toward 0.6 rad.
    st2 = backend.step(0.02)
    j1_t2 = next(j for j in st2.joints if j.name == "j1")
    assert j1_t2.position_rad > 0.02

    # RX telemetry latency delays observed position behind true physics state
    rx_profile = PhysicsProfile(
        name="rx-delay-20ms",
        bus=BusLatencyProfile(tx_latency_ms=0.0, rx_latency_ms=20.0, jitter_ms=0.0),
    )
    rx_backend = HIYELXForgeBackend(
        cfg,
        physics_profile=rx_profile,
        gravity_xyz=(0.0, 0.0, 0.0),
    )
    rx_backend.set_joint_positions_direct({"j1": 0.0, "j2": 0.0})
    rx_backend.write_command(SimulationCommand(joint_targets_rad={"j1": 0.8, "j2": 0.0}))
    st_rx1 = rx_backend.step(0.02)
    # At t=0.02, rx_latency=20 ms reports the t=0.00 snapshot (still 0.0 rad)
    j1_obs1 = next(j for j in st_rx1.joints if j.name == "j1")
    assert abs(j1_obs1.position_rad) < 1e-4
    # After another 20 ms, observation advances to the t=0.02 moved pose
    st_rx2 = rx_backend.step(0.02)
    j1_obs2 = next(j for j in st_rx2.joints if j.name == "j1")
    assert j1_obs2.position_rad > 0.02


@pytest.mark.skipif(not is_mujoco_available(), reason="mujoco not installed")
def test_forge_encoder_quantization_seeded_noise_backlash_and_speed_derating() -> None:
    cfg = _two_joint_arm_config()
    enc_res = (2.0 * pi) / 1024.0
    noisy_profile = PhysicsProfile(
        name="noisy-quantized",
        sensor_noise=SensorNoiseProfile(
            enabled=True,
            seed=77,
            joint_position_std_rad=0.005,
            joint_velocity_std_rad_s=0.02,
            encoder_resolution_rad=enc_res,
        ),
    )
    b1 = HIYELXForgeBackend(cfg, physics_profile=noisy_profile, gravity_xyz=(0.0, 0.0, 0.0))
    b2 = HIYELXForgeBackend(cfg, physics_profile=noisy_profile, gravity_xyz=(0.0, 0.0, 0.0))
    b1.set_joint_positions_direct({"j1": 0.25, "j2": 0.0})
    b2.set_joint_positions_direct({"j1": 0.25, "j2": 0.0})
    s1 = b1.step(0.02)
    s2 = b2.step(0.02)

    j1_s1 = next(j for j in s1.joints if j.name == "j1")
    j1_s2 = next(j for j in s2.joints if j.name == "j1")
    # Deterministic with same seed, and quantized to exact encoder ticks
    assert isclose(j1_s1.position_rad, j1_s2.position_rad, abs_tol=1e-12)
    assert isclose(j1_s1.position_rad / enc_res, round(j1_s1.position_rad / enc_res), abs_tol=1e-9)

    # Backlash deadband suppresses restoring torque inside half-backlash window
    backlash_prof = PhysicsProfile(
        name="high-backlash",
        default_actuator=ActuatorDynamicsProfile(backlash_rad=0.12),
    )
    b_backlash = HIYELXForgeBackend(
        cfg, physics_profile=backlash_prof, gravity_xyz=(0.0, 0.0, 0.0)
    )
    b_backlash.set_joint_positions_direct({"j1": 0.0, "j2": 0.0})
    b_backlash.write_command(SimulationCommand(joint_targets_rad={"j1": 0.04, "j2": 0.0}))
    st_bl = b_backlash.step(0.02)
    j1_bl = next(j for j in st_bl.joints if j.name == "j1")
    assert abs(j1_bl.torque_nm) < 1e-4

    # Torque-speed derating constrains peak speed relative to high-speed actuator
    slow_prof = PhysicsProfile(
        name="slow-dc",
        default_actuator=ActuatorDynamicsProfile(
            stall_torque_nm=6.0,
            no_load_speed_rad_s=1.2,
            damping_nm_s_rad=0.05,
        ),
    )
    fast_prof = PhysicsProfile(
        name="fast-bldc",
        default_actuator=ActuatorDynamicsProfile(
            stall_torque_nm=6.0,
            no_load_speed_rad_s=12.0,
            damping_nm_s_rad=0.05,
        ),
    )
    b_slow = HIYELXForgeBackend(cfg, physics_profile=slow_prof, gravity_xyz=(0.0, 0.0, 0.0))
    b_fast = HIYELXForgeBackend(cfg, physics_profile=fast_prof, gravity_xyz=(0.0, 0.0, 0.0))
    b_slow.set_joint_positions_direct({"j1": 0.0, "j2": 0.0})
    b_fast.set_joint_positions_direct({"j1": 0.0, "j2": 0.0})
    cmd = SimulationCommand(joint_targets_rad={"j1": 1.2, "j2": 0.0})
    b_slow.write_command(cmd)
    b_fast.write_command(cmd)
    peak_v_slow = 0.0
    peak_v_fast = 0.0
    for _ in range(15):
        s_slow = b_slow.step(0.02)
        s_fast = b_fast.step(0.02)
        v_slow = abs(next(j for j in s_slow.joints if j.name == "j1").velocity_rad_s)
        v_fast = abs(next(j for j in s_fast.joints if j.name == "j1").velocity_rad_s)
        peak_v_slow = max(peak_v_slow, v_slow)
        peak_v_fast = max(peak_v_fast, v_fast)
    assert peak_v_slow < peak_v_fast
    assert peak_v_slow <= 1.35


@pytest.mark.skipif(not is_mujoco_available(), reason="mujoco not installed")
def test_forge_verifier_and_adapter_forward_physics_profile(tmp_path: Path) -> None:
    design_dir = tmp_path / "so101_verify"
    write_so101_reference_design(design_dir)
    profile = PhysicsProfile(
        name="so101-verify-profile",
        default_actuator=ActuatorDynamicsProfile(
            damping_nm_s_rad=0.10,
            armature_kg_m2=0.005,
            frictionloss_nm=0.01,
            stall_torque_nm=3.5,
            no_load_speed_rad_s=6.0,
        ),
        bus=BusLatencyProfile(tx_latency_ms=2.0, rx_latency_ms=2.0),
    )
    (design_dir / "physics_profile.yaml").write_text(
        dump_physics_profile_yaml(profile), encoding="utf-8"
    )
    m_path = design_dir / "design.yaml"
    m_raw = cast(dict[str, object], yaml.safe_load(m_path.read_text(encoding="utf-8")))
    m_raw["physics_profile"] = "physics_profile.yaml"
    m_path.write_text(yaml.safe_dump(m_raw, sort_keys=False), encoding="utf-8")

    design = load_robot_design(design_dir)
    cfg = RobotConfig(
        backend="sim",
        physics_engine="mujoco",
        robot=RobotMetadata(id="so101", name="SO-101", version="2.0.0"),
        components=[
            ComponentDefinition(
                id=ResourceIdentity(j.name),
                category=ComponentCategory.ACTUATOR,
                model="sim.servo",
                bind_to=ComponentBinding(joint=j.name),
                settings={"min_angle_deg": -150.0, "max_angle_deg": 150.0, "max_torque_nm": 3.5},
            )
            for j in design.tree.actuated_joints
        ],
    )

    # create_simulation_backend forwards design & physics_profile cleanly
    backend = create_simulation_backend(cfg, design=design, physics_profile=profile)
    st = backend.step(0.02)
    assert not st.safe_stopped

    # Verifier & domain randomization execute cleanly with PhysicsProfile
    frames = [
        {
            j.name: (0.05 * step_idx / 10.0 if j.name == "shoulder_pan" else 0.0)
            for j in design.tree.actuated_joints
        }
        for step_idx in range(12)
    ]
    report = verify_trajectory_in_forge(
        cfg,
        frames,
        design=design,
        controller=ControllerConfig(architecture="pid_ff"),
    )
    assert report.passed, f"unexpected verification failure: {report.failure_reasons}"

    dr_summary = run_domain_randomization_suite(
        cfg,
        frames,
        spec=DomainRandomizationSpec(seed_count=2, base_seed=11),
        design=design,
    )
    assert dr_summary.total_runs == 2
    assert dr_summary.passed_runs == 2
