"""Unit & integration tests for Faz 4.1 (SO-101 bench parity) and Faz 4.2 (hil-compare & sysid)."""

from __future__ import annotations

import json
from math import pi, sin
from pathlib import Path
from typing import cast

import pytest

from hiyelx import cli
from hiyelx.acceptance import (
    FEETECH_STS3215_ACCEPTANCE_PROFILE,
    PHYSICAL_OPERATION_CONSENT,
    BenchSafetyConsent,
    HardwareAcceptanceError,
    MovementNotAuthorizedError,
    PhysicalConsentRequiredError,
    run_so101_bench_parity,
)
from hiyelx.design import (
    SO101_V2_FEETECH_BUS_IDS,
    ActuatorDynamicsProfile,
    BusLatencyProfile,
    PhysicsProfile,
    dump_physics_profile_yaml,
    generate_so101_feetech_config,
    load_physics_profile,
    load_physics_profile_from_str,
    write_lerobot_so101_twin,
)
from hiyelx.drivers.feetech import FakeFeetechBus, FeetechSyncBusTransport
from hiyelx.simulation import (
    ControllerConfig,
    HilCalibrationError,
    HilTrajectorySample,
    HilTrajectoryTrace,
    HIYELXForgeBackend,
    calibrate_physics_profile_sysid,
    compare_trace_in_forge,
    is_mujoco_available,
    load_hil_trace,
    record_trace_from_backend,
    save_hil_trace,
)

_SO101_JOINTS: tuple[str, ...] = tuple(SO101_V2_FEETECH_BUS_IDS.keys())


def _smooth_so101_frames(steps: int = 24, amplitude_rad: float = 0.25) -> list[dict[str, float]]:
    frames: list[dict[str, float]] = []
    for i in range(steps):
        phase = 2.0 * pi * (i / max(1, steps - 1))
        frames.append(
            {
                "shoulder_pan": amplitude_rad * sin(phase),
                "shoulder_lift": 0.15 * sin(phase * 0.5),
                "elbow_flex": -0.18 * sin(phase * 0.5),
                "wrist_flex": 0.10 * sin(phase),
                "wrist_roll": 0.08 * sin(phase),
                "gripper": 0.05 * (1.0 - sin(phase) * 0.5),
            }
        )
    return frames


def test_hil_trace_formats_lerobot_v21_and_validation_errors(tmp_path: Path) -> None:
    """Verify native JSON, LeRobot v2.1 JSONL, history JSONL, and fail-closed validation."""
    trace = HilTrajectoryTrace(
        robot_id="so-101-test",
        joint_names=("j1", "j2"),
        dt_s=0.02,
        samples=(
            HilTrajectorySample(
                timestamp_s=0.0,
                command_positions_rad=(0.1, -0.1),
                measured_positions_rad=(0.0, 0.0),
                measured_velocities_rad_s=(0.0, 0.0),
                measured_torques_nm=(0.05, -0.02),
            ),
            HilTrajectorySample(
                timestamp_s=0.02,
                command_positions_rad=(0.2, -0.2),
                measured_positions_rad=(0.08, -0.08),
                measured_velocities_rad_s=(0.4, -0.4),
                measured_torques_nm=(0.1, -0.05),
            ),
        ),
        source_kind="physical_bench",
        notes="roundtrip",
    )
    saved = save_hil_trace(trace, tmp_path / "native.json")
    reloaded = load_hil_trace(saved)
    assert reloaded == trace

    # LeRobot v2.1 layout with sibling meta/info.json
    ds_root = tmp_path / "lerobot_ds"
    (ds_root / "meta").mkdir(parents=True)
    (ds_root / "data" / "chunk-000").mkdir(parents=True)
    (ds_root / "meta" / "info.json").write_text(
        json.dumps(
            {
                "fps": 50,
                "robot_type": "so101",
                "features": {
                    "observation.state": {"names": ["shoulder_pan", "shoulder_lift"]},
                },
            }
        ),
        encoding="utf-8",
    )
    ep_path = ds_root / "data" / "chunk-000" / "episode_000000.jsonl"
    ep_rows = [
        {
            "timestamp": 0.0,
            "observation.state": [0.0, 0.1],
            "action": [0.1, 0.2],
            "observation.velocity": [0.0, 0.0],
            "observation.effort": [0.02, 0.03],
        },
        {
            "timestamp": 0.02,
            "observation.state": [0.05, 0.15],
            "action": [0.15, 0.25],
            "observation.velocity": [0.5, 0.5],
            "observation.effort": [0.04, 0.05],
        },
    ]
    ep_path.write_text("\n".join(json.dumps(r) for r in ep_rows) + "\n", encoding="utf-8")
    lerobot_trace = load_hil_trace(ep_path)
    assert lerobot_trace.source_kind == "lerobot_episode"
    assert lerobot_trace.robot_id == "so101"
    assert lerobot_trace.joint_names == ("shoulder_pan", "shoulder_lift")
    assert lerobot_trace.dt_s == pytest.approx(0.02)
    assert lerobot_trace.samples[1].measured_torques_nm == (0.04, 0.05)

    # Generic history JSONL
    hist_path = tmp_path / "history.jsonl"
    hist_rows = [
        {"timestamp_s": 0.0, "command_positions_rad": [0.1], "measured_positions_rad": [0.0]},
        {"timestamp_s": 0.02, "command_positions_rad": [0.2], "measured_positions_rad": [0.09]},
    ]
    hist_path.write_text("\n".join(json.dumps(r) for r in hist_rows) + "\n", encoding="utf-8")
    hist_trace = load_hil_trace(hist_path, joint_names=("shoulder_pan",))
    assert hist_trace.source_kind == "history_jsonl"
    assert hist_trace.joint_names == ("shoulder_pan",)

    # Failure paths
    with pytest.raises(HilCalibrationError, match="not found"):
        load_hil_trace(tmp_path / "missing.json")
    empty = tmp_path / "empty.json"
    empty.write_text("  ", encoding="utf-8")
    with pytest.raises(HilCalibrationError, match="empty"):
        load_hil_trace(empty)
    with pytest.raises(HilCalibrationError, match="non-finite"):
        HilTrajectoryTrace(
            robot_id="bad",
            joint_names=("j1",),
            dt_s=0.02,
            samples=(
                HilTrajectorySample(0.0, (float("nan"),), (0.0,)),
                HilTrajectorySample(0.02, (0.0,), (0.0,)),
            ),
        )
    with pytest.raises(HilCalibrationError, match="at least 2"):
        HilTrajectoryTrace(
            robot_id="short",
            joint_names=("j1",),
            dt_s=0.02,
            samples=(HilTrajectorySample(0.0, (0.0,), (0.0,)),),
        )


@pytest.mark.skipif(not is_mujoco_available(), reason="hiyelx[mujoco] optional extra required")
def test_hil_compare_in_forge_exact_and_perturbed_profiles(tmp_path: Path) -> None:
    """Identical profile reproduces < 0.05 deg RMSE; perturbed dynamics surface clear mismatch."""
    design = write_lerobot_so101_twin(tmp_path / "so101")
    cfg = generate_so101_feetech_config(design, backend="sim")
    frames = _smooth_so101_frames(steps=20, amplitude_rad=0.28)

    ref_forge = HIYELXForgeBackend(
        cfg,
        design=design,
        physics_profile=design.physics_profile,
        controller=ControllerConfig(architecture="pid_ff"),
    )
    trace = record_trace_from_backend(
        ref_forge,
        _SO101_JOINTS,
        frames,
        dt_s=0.02,
        robot_id="so-101-ref",
        source_kind="synthetic_reference",
    )

    exact = compare_trace_in_forge(
        trace,
        cfg,
        design=design,
        physics_profile=design.physics_profile,
        max_rmse_deg=0.5,
    )
    assert exact.passed is True
    assert exact.overall_position_rmse_deg < 0.05
    assert exact.mean_estimated_lag_ms == pytest.approx(0.0)
    md = exact.to_markdown()
    assert "PASS" in md
    assert "`shoulder_pan`" in md

    # Perturbed physics profile should produce measurable Real-to-Sim RMSE and fail strict gate
    assert design.physics_profile is not None
    base_act = design.physics_profile.default_actuator
    perturbed = design.physics_profile.model_copy(
        update={
            "name": "perturbed-so101",
            "default_actuator": base_act.model_copy(
                update={
                    "damping_nm_s_rad": (base_act.damping_nm_s_rad or 0.05) * 3.0,
                    "kp_override": (base_act.kp_override or 16.0) * 0.4,
                }
            ),
            "joints": {},
            "bus": BusLatencyProfile(tx_latency_ms=22.0, rx_latency_ms=0.0, jitter_ms=0.0),
        }
    )
    mismatch = compare_trace_in_forge(
        trace,
        cfg,
        design=design,
        physics_profile=perturbed,
        max_rmse_deg=0.5,
    )
    assert mismatch.overall_position_rmse_deg > exact.overall_position_rmse_deg + 0.5
    assert mismatch.passed is False


@pytest.mark.skipif(not is_mujoco_available(), reason="hiyelx[mujoco] optional extra required")
def test_sysid_calibrates_mismatched_physics_profile_and_reduces_rmse(tmp_path: Path) -> None:
    """SysID reduces Real-to-Sim RMSE against a perturbed physical trace and stamps provenance."""
    design = write_lerobot_so101_twin(tmp_path / "so101")
    cfg = generate_so101_feetech_config(design, backend="sim")
    frames = _smooth_so101_frames(steps=24, amplitude_rad=0.35)

    # Synthetic "measured hardware" dynamics: heavier damping + softer gain + 12 ms UART lag
    base_profile = PhysicsProfile(
        name="baseline-datasheet-so101",
        default_actuator=ActuatorDynamicsProfile(
            stall_torque_nm=1.65,
            no_load_speed_rad_s=5.6,
            damping_nm_s_rad=0.06,
            frictionloss_nm=0.03,
            armature_kg_m2=0.004,
            kp_override=16.0,
            kd_override=0.6,
        ),
        bus=BusLatencyProfile(tx_latency_ms=2.0, rx_latency_ms=0.0, jitter_ms=0.0),
    )
    ground_truth_profile = base_profile.model_copy(
        update={
            "name": "physical-bench-so101",
            "default_actuator": base_profile.default_actuator.model_copy(
                update={
                    "damping_nm_s_rad": 0.14,
                    "kp_override": 9.5,
                }
            ),
            "bus": BusLatencyProfile(tx_latency_ms=14.0, rx_latency_ms=0.0, jitter_ms=0.0),
        }
    )

    hw_sim = HIYELXForgeBackend(
        cfg,
        design=design,
        physics_profile=ground_truth_profile,
        controller=ControllerConfig(architecture="pid_ff"),
    )
    hw_trace = record_trace_from_backend(
        hw_sim,
        _SO101_JOINTS,
        frames,
        dt_s=0.02,
        robot_id="so-101-bench",
        source_kind="physical_bench",
    )

    result = calibrate_physics_profile_sysid(
        hw_trace,
        cfg,
        design=design,
        baseline_profile=base_profile,
        max_iterations=4,
        max_rmse_deg=5.0,
    )
    assert result.improved is True
    assert (
        result.calibrated_report.overall_position_rmse_deg
        < result.baseline_report.overall_position_rmse_deg
    )
    assert result.rmse_reduction_pct > 25.0
    assert result.calibrated_profile.provenance.source == "sysid_measured"
    assert result.calibrated_profile.provenance.measured_rmse_deg is not None
    assert result.evaluations_run > 2

    # Serialized YAML must validate cleanly through the strict Pydantic v2 loader
    yaml_text = dump_physics_profile_yaml(result.calibrated_profile)
    roundtripped = load_physics_profile_from_str(yaml_text)
    assert roundtripped.provenance.source == "sysid_measured"
    assert roundtripped.provenance.measured_rmse_deg == pytest.approx(
        result.calibrated_profile.provenance.measured_rmse_deg
    )


async def test_so101_bench_parity_consent_gates_nominal_run_and_shield_safety(
    tmp_path: Path,
) -> None:
    """Verify Faz 4.1 consent gating, Pulse->Forge->FakeFeetechBus parity, and Shield blocking."""
    assert FEETECH_STS3215_ACCEPTANCE_PROFILE.driver_identity == "feetech.sts3215"
    assert 1_000_000 in FEETECH_STS3215_ACCEPTANCE_PROFILE.supported_baud_rates

    design = write_lerobot_so101_twin(tmp_path / "so101")
    bus_ids = [1, 2, 3, 4, 5, 6]
    gentle_frames = [
        {
            "shoulder_pan": 0.05 * sin(2.0 * pi * (i / 9.0)),
            "shoulder_lift": 0.0,
            "elbow_flex": 0.0,
            "wrist_flex": 0.0,
            "wrist_roll": 0.0,
            "gripper": 0.0,
        }
        for i in range(10)
    ]

    # 1. Missing consent must fail closed BEFORE opening hardware bus
    fake_unopened = FakeFeetechBus(bus_ids=bus_ids)
    bus_unopened = FeetechSyncBusTransport("/dev/ttyACM0", transport=fake_unopened)
    with pytest.raises(PhysicalConsentRequiredError):
        await run_so101_bench_parity(
            design,
            bus_unopened,
            gentle_frames,
            consent=BenchSafetyConsent(
                physical_operation_consent="wrong-phrase",
                secured_workspace_confirmed=True,
                hardware_cutoff_accessible=True,
            ),
        )
    assert bus_unopened.is_open is False

    # 2. Missing physical workspace/cutoff confirmation fails closed
    with pytest.raises(MovementNotAuthorizedError):
        await run_so101_bench_parity(
            design,
            bus_unopened,
            gentle_frames,
            consent=BenchSafetyConsent(
                physical_operation_consent=PHYSICAL_OPERATION_CONSENT,
                secured_workspace_confirmed=False,
                hardware_cutoff_accessible=True,
            ),
        )

    # 3. Excessive max_joint_step_rad fails closed
    with pytest.raises(HardwareAcceptanceError, match="max_joint_step_rad"):
        await run_so101_bench_parity(
            design,
            bus_unopened,
            gentle_frames,
            consent=BenchSafetyConsent(
                physical_operation_consent=PHYSICAL_OPERATION_CONSENT,
                secured_workspace_confirmed=True,
                hardware_cutoff_accessible=True,
                max_joint_step_rad=0.90,
            ),
        )

    valid_consent = BenchSafetyConsent(
        physical_operation_consent=PHYSICAL_OPERATION_CONSENT,
        secured_workspace_confirmed=True,
        hardware_cutoff_accessible=True,
        max_joint_step_rad=0.15,
    )

    # 4. Nominal Pulse -> Forge -> FakeFeetechBus parity run
    fake_ok = FakeFeetechBus(bus_ids=bus_ids)
    bus_ok = FeetechSyncBusTransport("/dev/ttyACM0", transport=fake_ok)
    if is_mujoco_available():
        report = await run_so101_bench_parity(
            design,
            bus_ok,
            gentle_frames,
            consent=valid_consent,
            dt_s=0.02,
            max_rmse_deg=15.0,
            trace_source_kind="synthetic_reference",
        )
        assert report.pulse_completed is True
        assert report.hardware_completed is True
        assert report.forge_completed is True
        assert report.torque_disabled_on_exit is True
        assert report.steps_executed == len(gentle_frames)
        assert report.shield_blocked is False
        assert report.hil_comparison is not None
        assert all(not fake_ok.is_torque_enabled(bid) for bid in bus_ids)
        doc = report.to_dict()
        assert doc["hil_comparison"] is not None

    # 5a. Pulse preflight blocks NaN trajectory BEFORE hardware bus is ever opened
    faulty_frames = [
        gentle_frames[0],
        gentle_frames[1],
        {**gentle_frames[2], "shoulder_pan": float("nan")},
        gentle_frames[3],
    ]
    fake_preflight = FakeFeetechBus(bus_ids=bus_ids)
    bus_preflight = FeetechSyncBusTransport("/dev/ttyACM0", transport=fake_preflight)
    preflight_report = await run_so101_bench_parity(
        design,
        bus_preflight,
        faulty_frames,
        consent=valid_consent,
        dt_s=0.02,
        trace_source_kind="synthetic_reference",
    )
    assert preflight_report.pulse_completed is False
    assert preflight_report.shield_blocked is True
    assert preflight_report.steps_executed == 0
    assert bus_preflight.is_open is False

    # 5b. Live PolicyShield blocks mid-stream NaN on hardware and still disables all 6 servos
    fake_fault = FakeFeetechBus(bus_ids=bus_ids)
    bus_fault = FeetechSyncBusTransport("/dev/ttyACM0", transport=fake_fault)
    if is_mujoco_available():
        fault_report = await run_so101_bench_parity(
            design,
            bus_fault,
            faulty_frames,
            consent=valid_consent,
            dt_s=0.02,
            max_rmse_deg=15.0,
            run_pulse_preflight=False,
            trace_source_kind="synthetic_reference",
        )
        assert fault_report.shield_blocked is True
        assert fault_report.hardware_completed is False
        assert fault_report.steps_executed == 2
        assert fault_report.torque_disabled_on_exit is True
        assert all(not fake_fault.is_torque_enabled(bid) for bid in bus_ids)

    # 5c. PolicyShield clips sudden excessive joint jump without crashing hardware
    jumpy_frames = [
        gentle_frames[0],
        {**gentle_frames[0], "shoulder_pan": 0.45},
        {**gentle_frames[0], "shoulder_pan": 0.45},
    ]
    fake_clip = FakeFeetechBus(bus_ids=bus_ids)
    bus_clip = FeetechSyncBusTransport("/dev/ttyACM0", transport=fake_clip)
    if is_mujoco_available():
        clip_report = await run_so101_bench_parity(
            design,
            bus_clip,
            jumpy_frames,
            consent=BenchSafetyConsent(
                physical_operation_consent=PHYSICAL_OPERATION_CONSENT,
                secured_workspace_confirmed=True,
                hardware_cutoff_accessible=True,
                max_joint_step_rad=0.10,
            ),
            dt_s=0.02,
            max_rmse_deg=25.0,
            trace_source_kind="synthetic_reference",
        )
        assert clip_report.shield_clipped_count >= 1
        assert clip_report.torque_disabled_on_exit is True
        assert all(not fake_clip.is_torque_enabled(bid) for bid in bus_ids)


@pytest.mark.skipif(not is_mujoco_available(), reason="hiyelx[mujoco] optional extra required")
def test_cli_hil_compare_and_sysid_end_to_end(
    tmp_path: Path,
    capsys: pytest.CaptureFixture[str],
) -> None:
    """Exercise `hiyelx hil-compare` and `hiyelx sysid` CLI commands end-to-end."""
    design = write_lerobot_so101_twin(tmp_path / "so101")
    cfg = generate_so101_feetech_config(design, backend="sim")
    frames = _smooth_so101_frames(steps=16, amplitude_rad=0.22)

    ref_forge = HIYELXForgeBackend(
        cfg,
        design=design,
        physics_profile=design.physics_profile,
        controller=ControllerConfig(architecture="pid_ff"),
    )
    trace = record_trace_from_backend(ref_forge, _SO101_JOINTS, frames, dt_s=0.02)
    trace_file = save_hil_trace(trace, tmp_path / "so101_trace.json")
    md_out = tmp_path / "hil_report.md"

    rc = cli.main(
        [
            "hil-compare",
            str(trace_file),
            "--design",
            "so-101",
            "--max-rmse-deg",
            "0.5",
            "--out",
            str(md_out),
            "--json",
        ]
    )
    assert rc == 0
    hil_doc = cast(dict[str, object], json.loads(capsys.readouterr().out))
    assert hil_doc["passed"] is True
    assert float(cast(float, hil_doc["overall_position_rmse_deg"])) < 0.1
    assert md_out.is_file()
    assert "# HIYELX Real-to-Sim HIL Report" in md_out.read_text(encoding="utf-8")

    # Missing trace returns non-zero exit code with JSON error
    rc_err = cli.main(["hil-compare", str(tmp_path / "missing.json"), "--json"])
    assert rc_err == 1
    err_doc = cast(dict[str, object], json.loads(capsys.readouterr().out))
    assert err_doc["passed"] is False

    # SysID CLI writes a strict calibrated physics_profile.yaml and JSON report
    out_profile = tmp_path / "calibrated_physics_profile.yaml"
    out_report = tmp_path / "sysid_report.json"
    rc_sysid = cli.main(
        [
            "sysid",
            str(trace_file),
            "--design",
            "so-101",
            "--iterations",
            "1",
            "--out-profile",
            str(out_profile),
            "--out-report",
            str(out_report),
            "--json",
        ]
    )
    assert rc_sysid == 0
    sysid_doc = cast(dict[str, object], json.loads(capsys.readouterr().out))
    assert "calibrated_report" in sysid_doc
    loaded_profile = load_physics_profile(out_profile)
    assert loaded_profile.provenance.source == "sysid_measured"
    assert out_report.is_file()
