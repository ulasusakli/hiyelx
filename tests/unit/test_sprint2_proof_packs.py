"""Unit tests for Sprint S2 reproducible Proof Packs (HX-205 & HX-104)."""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from scripts import verify_industrial_commissioning, verify_sim_ai_proof_pack


def test_industrial_commissioning_proof_pack_generates_verified_artifacts(
    tmp_path: Path,
    capsys: pytest.CaptureFixture[str],
) -> None:
    out_dir = tmp_path / "industrial"
    code = verify_industrial_commissioning.main(["--out-dir", str(out_dir), "--json"])
    assert code == 0

    payload = json.loads(capsys.readouterr().out)
    assert payload["all_passed"] is True
    assert payload["loop_100hz_deterministic"]["zero_cumulative_drift"] is True
    assert payload["watchdog_safe_stop"]["trip_latency_ms"] < 20.0
    assert payload["watchdog_safe_stop"]["reverse_dag_order"] == [
        "stop:motor_c",
        "stop:motor_b",
        "stop:motor_a",
    ]
    assert payload["sqlite_wal_audit"]["journal_mode"] == "wal"
    assert payload["sqlite_wal_audit"]["safe_stop_persisted"] is True
    assert payload["systemd_deploy"]["auto_rollback_on_healthcheck_failure"] is True
    assert payload["systemd_deploy"]["explicit_rollback_ok"] is True

    assert (out_dir / "industrial_commissioning_report.json").exists()
    md_text = (out_dir / "INDUSTRIAL_COMMISSIONING_REPORT.md").read_text(encoding="utf-8")
    assert "Reverse-DAG Watchdog" in md_text
    assert "`PASS`" in md_text


def test_sim_ai_proof_pack_quick_mode_and_artifacts(
    tmp_path: Path,
    capsys: pytest.CaptureFixture[str],
) -> None:
    out_dir = tmp_path / "sim_ai"
    code = verify_sim_ai_proof_pack.main(["--quick", "--out-dir", str(out_dir), "--json"])
    assert code == 0

    payload = json.loads(capsys.readouterr().out)
    assert payload["all_passed"] is True
    assert payload["seeds_per_twin"] == 3
    cs = payload["cortex_shield"]
    assert cs["nominal_completed"] is True
    assert cs["nan_blocked"] is True
    assert cs["collision_blocked"] is True
    assert cs["estop_blocked"] is True
    assert cs["lerobot_valid"] is True

    if payload["mujoco_available"]:
        assert len(payload["dr_results"]) == 2
        for dr in payload["dr_results"]:
            assert dr["passed"] is True
            assert dr["passed_runs"] == 3
        assert cs["torque_fault_blocked"] is True

    assert (out_dir / "sim_ai_proof_report.json").exists()
    assert (out_dir / "SIM_AI_PROOF_REPORT.md").exists()
    assert (out_dir / "lerobot_v21" / "meta" / "info.json").exists()


def test_sim_ai_proof_pack_fail_closed_paths(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    with pytest.raises(ValueError, match="seeds must be >= 1"):
        verify_sim_ai_proof_pack.main(["--seeds", "0"])

    # When MuJoCo is unavailable and --require-mujoco is set, the runner must fail closed (rc=1)
    monkeypatch.setattr(verify_sim_ai_proof_pack, "is_mujoco_available", lambda: False)
    code = verify_sim_ai_proof_pack.main(
        ["--quick", "--require-mujoco", "--out-dir", str(tmp_path / "no_mj")]
    )
    assert code == 1
