"""Observe proof-surface ledger for ``StudioHost`` (``PolicyShield`` timeline & HIL RMSE).

Maintains bounded, thread-safe in-memory stores (with optional read-only disk report loading)
backing ``GET /api/v1/observe/proof`` and ``POST /api/v1/observe/hil-compare`` on ``127.0.0.1``.
Never synthesizes fake events or fake RMSE metrics.
"""

from __future__ import annotations

import json
import tempfile
import threading
from collections import deque
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import UTC, datetime
from math import isfinite
from pathlib import Path
from typing import Literal, cast

from hiyelx.design import (
    generate_bound_robot_config,
    generate_so101_feetech_config,
    write_lerobot_so101_twin,
    write_ur5e_twin,
)
from hiyelx.simulation import (
    HilCalibrationError,
    HilTrajectorySample,
    HilTrajectoryTrace,
    compare_trace_in_forge,
    is_mujoco_available,
)

MAX_SHIELD_TIMELINE_EVENTS = 100
MAX_HIL_REPORTS = 20
ShieldVerdictLiteral = Literal["allow", "clipped", "safe_stop"]


class ObserveProofError(Exception):
    """Structured error raised by Observe proof endpoints."""

    def __init__(self, message: str, *, code: str = "invalid_request") -> None:
        super().__init__(message)
        self.code = code


@dataclass(frozen=True, slots=True)
class ShieldInterventionRecord:
    """One recorded ``PolicyShield`` verdict surfaced in Studio ``Observe``."""

    event_id: str
    sequence: int
    timestamp_utc: str
    robot_id: str
    policy_id: str
    scenario: str
    verdict: ShieldVerdictLiteral
    passed: bool
    latency_ms: float
    min_clearance_m: float
    peak_torque_ratio: float
    clipped_joints: tuple[str, ...]
    violation_codes: tuple[str, ...]
    violation_messages: tuple[str, ...]

    def to_dict(self) -> dict[str, object]:
        return {
            "clipped_joints": list(self.clipped_joints),
            "event_id": self.event_id,
            "latency_ms": round(self.latency_ms, 3),
            "min_clearance_m": round(self.min_clearance_m, 4),
            "passed": self.passed,
            "peak_torque_ratio": round(self.peak_torque_ratio, 4),
            "policy_id": self.policy_id,
            "robot_id": self.robot_id,
            "scenario": self.scenario,
            "sequence": self.sequence,
            "timestamp_utc": self.timestamp_utc,
            "verdict": self.verdict,
            "violation_codes": list(self.violation_codes),
            "violation_messages": list(self.violation_messages),
        }


def _finite_float(raw: object, label: str, *, allow_none: bool = False) -> float | None:
    if raw is None and allow_none:
        return None
    if isinstance(raw, bool) or not isinstance(raw, (int, float)):
        raise ObserveProofError(f"{label} must be numeric")
    val = float(raw)
    if not isfinite(val):
        raise ObserveProofError(f"{label} must be finite")
    return val


def validate_hil_report_document(raw: Mapping[str, object]) -> dict[str, object]:
    """Validate and normalize a ``HilComparisonReport`` JSON document for Studio Observe."""
    robot_id = raw.get("robot_id")
    profile_name = raw.get("profile_name")
    provenance_source = raw.get("provenance_source")
    trace_source_kind = raw.get("trace_source_kind")
    worst_joint = raw.get("worst_joint")
    passed = raw.get("passed")
    sample_count = raw.get("sample_count")
    joints_raw = raw.get("joints")

    if not isinstance(robot_id, str) or not robot_id.strip():
        raise ObserveProofError("hil report requires non-empty robot_id")
    if not isinstance(profile_name, str) or not profile_name.strip():
        raise ObserveProofError("hil report requires non-empty profile_name")
    if not isinstance(provenance_source, str) or not provenance_source.strip():
        raise ObserveProofError("hil report requires non-empty provenance_source")
    if not isinstance(trace_source_kind, str) or not trace_source_kind.strip():
        raise ObserveProofError("hil report requires non-empty trace_source_kind")
    if not isinstance(worst_joint, str) or not worst_joint.strip():
        raise ObserveProofError("hil report requires non-empty worst_joint")
    if not isinstance(passed, bool):
        raise ObserveProofError("hil report passed must be boolean")
    if isinstance(sample_count, bool) or not isinstance(sample_count, int) or sample_count < 2:
        raise ObserveProofError("hil report sample_count must be an int >= 2")
    if not isinstance(joints_raw, list) or not joints_raw:
        raise ObserveProofError("hil report joints must be a non-empty list")

    dt_s = _finite_float(raw.get("dt_s"), "dt_s")
    max_rmse_deg = _finite_float(raw.get("max_rmse_deg_threshold"), "max_rmse_deg_threshold")
    overall_rad = _finite_float(raw.get("overall_position_rmse_rad"), "overall_position_rmse_rad")
    overall_deg = _finite_float(raw.get("overall_position_rmse_deg"), "overall_position_rmse_deg")
    worst_deg = _finite_float(raw.get("worst_joint_rmse_deg"), "worst_joint_rmse_deg")
    mean_vel = _finite_float(
        raw.get("mean_velocity_rmse_rad_s"), "mean_velocity_rmse_rad_s", allow_none=True
    )
    mean_trq = _finite_float(
        raw.get("mean_torque_rmse_nm"), "mean_torque_rmse_nm", allow_none=True
    )
    mean_lag = _finite_float(raw.get("mean_estimated_lag_ms"), "mean_estimated_lag_ms")
    assert dt_s is not None and max_rmse_deg is not None
    assert overall_rad is not None and overall_deg is not None
    assert worst_deg is not None and mean_lag is not None
    if dt_s <= 0.0 or max_rmse_deg <= 0.0:
        raise ObserveProofError("dt_s and max_rmse_deg_threshold must be > 0")

    normalized_joints: list[dict[str, object]] = []
    for idx, item in enumerate(cast(list[object], joints_raw)):
        if not isinstance(item, Mapping):
            raise ObserveProofError(f"joints[{idx}] must be an object")
        jmap = cast(Mapping[str, object], item)
        jname = jmap.get("joint_name")
        if not isinstance(jname, str) or not jname.strip():
            raise ObserveProofError(f"joints[{idx}].joint_name must be non-empty")
        j_rad = _finite_float(jmap.get("position_rmse_rad"), f"joints[{idx}].position_rmse_rad")
        j_deg = _finite_float(jmap.get("position_rmse_deg"), f"joints[{idx}].position_rmse_deg")
        j_max_rad = _finite_float(jmap.get("max_abs_error_rad"), f"joints[{idx}].max_abs_error_rad")
        j_max_deg = _finite_float(jmap.get("max_abs_error_deg"), f"joints[{idx}].max_abs_error_deg")
        j_vel = _finite_float(
            jmap.get("velocity_rmse_rad_s"), f"joints[{idx}].velocity_rmse_rad_s", allow_none=True
        )
        j_trq = _finite_float(
            jmap.get("torque_rmse_nm"), f"joints[{idx}].torque_rmse_nm", allow_none=True
        )
        j_lag = _finite_float(jmap.get("estimated_lag_ms"), f"joints[{idx}].estimated_lag_ms")
        assert j_rad is not None and j_deg is not None
        assert j_max_rad is not None and j_max_deg is not None and j_lag is not None
        normalized_joints.append(
            {
                "estimated_lag_ms": round(j_lag, 2),
                "joint_name": jname.strip(),
                "max_abs_error_deg": round(j_max_deg, 4),
                "max_abs_error_rad": round(j_max_rad, 6),
                "position_rmse_deg": round(j_deg, 4),
                "position_rmse_rad": round(j_rad, 6),
                "torque_rmse_nm": round(j_trq, 5) if j_trq is not None else None,
                "velocity_rmse_rad_s": round(j_vel, 5) if j_vel is not None else None,
            }
        )

    disclaimer_raw = raw.get("safety_disclaimer")
    disclaimer = (
        disclaimer_raw
        if isinstance(disclaimer_raw, str) and disclaimer_raw.strip()
        else (
            "HIYELX Real-to-Sim metrics quantify engineering dynamics fidelity and do not "
            "constitute certified functional safety."
        )
    )
    return {
        "dt_s": dt_s,
        "joints": normalized_joints,
        "max_rmse_deg_threshold": max_rmse_deg,
        "mean_estimated_lag_ms": round(mean_lag, 2),
        "mean_torque_rmse_nm": round(mean_trq, 5) if mean_trq is not None else None,
        "mean_velocity_rmse_rad_s": round(mean_vel, 5) if mean_vel is not None else None,
        "overall_position_rmse_deg": round(overall_deg, 4),
        "overall_position_rmse_rad": round(overall_rad, 6),
        "passed": passed,
        "profile_name": profile_name.strip(),
        "provenance_source": provenance_source.strip(),
        "robot_id": robot_id.strip(),
        "safety_disclaimer": disclaimer,
        "sample_count": sample_count,
        "trace_source_kind": trace_source_kind.strip(),
        "worst_joint": worst_joint.strip(),
        "worst_joint_rmse_deg": round(worst_deg, 4),
    }


def _parse_trace_from_payload(raw_trace: Mapping[str, object]) -> HilTrajectoryTrace:
    robot_id = str(raw_trace.get("robot_id", "so-101")).strip() or "so-101"
    jnames_obj = raw_trace.get("joint_names")
    if not isinstance(jnames_obj, list) or not jnames_obj:
        raise ObserveProofError("trace.joint_names must be a non-empty list")
    joint_names = tuple(str(x) for x in cast(list[object], jnames_obj))
    dt_s = _finite_float(raw_trace.get("dt_s", 0.02), "trace.dt_s")
    assert dt_s is not None
    samples_obj = raw_trace.get("samples")
    if not isinstance(samples_obj, list) or len(cast(list[object], samples_obj)) < 2:
        raise ObserveProofError("trace.samples must be a list of at least 2 samples")
    samples: list[HilTrajectorySample] = []
    for idx, entry in enumerate(cast(list[object], samples_obj)):
        if not isinstance(entry, Mapping):
            raise ObserveProofError(f"trace.samples[{idx}] must be an object")
        smap = cast(Mapping[str, object], entry)
        ts = _finite_float(smap.get("timestamp_s", idx * dt_s), f"trace.samples[{idx}].timestamp_s")
        assert ts is not None
        cmd_raw = smap.get("command_positions_rad")
        meas_raw = smap.get("measured_positions_rad")
        if not isinstance(cmd_raw, list) or not isinstance(meas_raw, list):
            raise ObserveProofError(
                f"trace.samples[{idx}] requires command_positions_rad and measured_positions_rad"
            )
        cmd = tuple(
            float(_finite_float(v, f"cmd[{i}]") or 0.0)
            for i, v in enumerate(cast(list[object], cmd_raw))
        )
        meas = tuple(
            float(_finite_float(v, f"meas[{i}]") or 0.0)
            for i, v in enumerate(cast(list[object], meas_raw))
        )
        samples.append(
            HilTrajectorySample(
                timestamp_s=ts,
                command_positions_rad=cmd,
                measured_positions_rad=meas,
            )
        )
    src_raw = str(raw_trace.get("source_kind", "physical_bench"))
    source_kind: Literal[
        "physical_bench", "lerobot_episode", "history_jsonl", "synthetic_reference"
    ] = (
        cast(
            Literal["physical_bench", "lerobot_episode", "history_jsonl", "synthetic_reference"],
            src_raw,
        )
        if src_raw in {"physical_bench", "lerobot_episode", "history_jsonl", "synthetic_reference"}
        else "physical_bench"
    )
    try:
        return HilTrajectoryTrace(
            robot_id=robot_id,
            joint_names=joint_names,
            dt_s=dt_s,
            samples=tuple(samples),
            source_kind=source_kind,
        )
    except HilCalibrationError as exc:
        raise ObserveProofError(str(exc)) from exc


class ObserveProofStore:
    """Thread-safe StudioHost store for live ``PolicyShield`` verdicts and HIL RMSE reports."""

    def __init__(
        self,
        *,
        hil_reports_dir: Path | None = None,
        max_shield_events: int = MAX_SHIELD_TIMELINE_EVENTS,
        max_hil_reports: int = MAX_HIL_REPORTS,
    ) -> None:
        self._lock = threading.Lock()
        self._shield_events: deque[ShieldInterventionRecord] = deque(maxlen=max_shield_events)
        self._hil_reports: deque[dict[str, object]] = deque(maxlen=max_hil_reports)
        self._sequence = 0
        self._allow_total = 0
        self._clipped_total = 0
        self._safe_stop_total = 0
        self._max_latency_ms = 0.0
        if hil_reports_dir is not None:
            self._load_reports_from_dir(hil_reports_dir)

    def _load_reports_from_dir(self, directory: Path) -> None:
        if not directory.is_dir() or directory.is_symlink():
            return
        for path in sorted(directory.glob("*.json")):
            if path.is_symlink() or not path.is_file():
                continue
            try:
                raw: object = json.loads(path.read_text(encoding="utf-8"))
            except (OSError, json.JSONDecodeError):
                continue
            if not isinstance(raw, Mapping):
                continue
            try:
                normalized = validate_hil_report_document(cast(Mapping[str, object], raw))
            except ObserveProofError:
                continue
            self._hil_reports.appendleft(normalized)

    def record_shield_rpc_result(self, result: Mapping[str, object]) -> ShieldInterventionRecord:
        """Record a real ``POST /api/v1/policy/shield`` evaluation into the live timeline."""
        eval_obj = result.get("evaluation")
        if not isinstance(eval_obj, Mapping):
            raise ObserveProofError("policy shield payload missing evaluation block")
        ev = cast(Mapping[str, object], eval_obj)
        verdict_raw = str(ev.get("verdict", "safe_stop"))
        verdict: ShieldVerdictLiteral = (
            cast(ShieldVerdictLiteral, verdict_raw)
            if verdict_raw in {"allow", "clipped", "safe_stop"}
            else "safe_stop"
        )
        violations_raw = ev.get("violations")
        codes: list[str] = []
        messages: list[str] = []
        if isinstance(violations_raw, list):
            for entry in cast(list[object], violations_raw):
                if isinstance(entry, Mapping):
                    emap = cast(Mapping[str, object], entry)
                    code_val = emap.get("code")
                    msg_val = emap.get("message")
                    if isinstance(code_val, str) and code_val:
                        codes.append(code_val)
                    if isinstance(msg_val, str) and msg_val:
                        messages.append(msg_val)
        clipped_raw = ev.get("clipped_joints")
        clipped = (
            tuple(str(x) for x in cast(list[object], clipped_raw))
            if isinstance(clipped_raw, list)
            else ()
        )
        latency_raw = ev.get("latency_ms", 0.0)
        latency_ms = float(latency_raw) if isinstance(latency_raw, (int, float)) else 0.0
        clearance_raw = ev.get("min_clearance_m", 0.0)
        clearance_m = float(clearance_raw) if isinstance(clearance_raw, (int, float)) else 0.0
        torque_raw = ev.get("peak_torque_ratio", 0.0)
        torque_ratio = float(torque_raw) if isinstance(torque_raw, (int, float)) else 0.0

        with self._lock:
            self._sequence += 1
            seq = self._sequence
            if verdict == "allow":
                self._allow_total += 1
            elif verdict == "clipped":
                self._clipped_total += 1
            else:
                self._safe_stop_total += 1
            if latency_ms > self._max_latency_ms:
                self._max_latency_ms = latency_ms
            record = ShieldInterventionRecord(
                event_id=f"shield-{seq:05d}",
                sequence=seq,
                timestamp_utc=datetime.now(UTC).isoformat().replace("+00:00", "Z"),
                robot_id=str(result.get("robot_id", "active-robot")),
                policy_id=str(ev.get("policy_id", "policy")),
                scenario=str(result.get("scenario", "evaluate")),
                verdict=verdict,
                passed=bool(ev.get("passed", False)),
                latency_ms=latency_ms,
                min_clearance_m=clearance_m,
                peak_torque_ratio=torque_ratio,
                clipped_joints=clipped,
                violation_codes=tuple(codes),
                violation_messages=tuple(messages),
            )
            self._shield_events.appendleft(record)
            return record

    def handle_hil_compare_rpc(
        self,
        payload: Mapping[str, object],
        *,
        schema_version: str = "1",
    ) -> dict[str, object]:
        """Ingest a validated HIL report or run live ``compare_trace_in_forge`` for Studio."""
        mode = str(payload.get("mode", "ingest")).strip().lower()
        if mode == "ingest":
            report_raw = payload.get("report")
            if not isinstance(report_raw, Mapping):
                raise ObserveProofError("mode='ingest' requires a 'report' JSON object")
            normalized = validate_hil_report_document(cast(Mapping[str, object], report_raw))
        elif mode == "compare":
            if not is_mujoco_available():
                raise ObserveProofError(
                    "HIYELX Forge (hiyelx[mujoco]) is required for live HIL trace replay",
                    code="runtime_unavailable",
                )
            trace_raw = payload.get("trace")
            if not isinstance(trace_raw, Mapping):
                raise ObserveProofError("mode='compare' requires a 'trace' JSON object")
            trace = _parse_trace_from_payload(cast(Mapping[str, object], trace_raw))
            design_alias = str(payload.get("design", "so-101")).strip().lower()
            max_rmse_deg = _finite_float(payload.get("max_rmse_deg", 5.0), "max_rmse_deg")
            assert max_rmse_deg is not None
            try:
                with tempfile.TemporaryDirectory(prefix="hiyelx_studio_hil_") as tmp:
                    tmp_path = Path(tmp)
                    if design_alias in {"ur5e", "community/universal-robots/ur5e@2.0.0"}:
                        design = write_ur5e_twin(tmp_path / "ur5e")
                        cfg = generate_bound_robot_config(
                            design, backend="sim", physics_engine="mujoco"
                        )
                    else:
                        design = write_lerobot_so101_twin(tmp_path / "so-101")
                        cfg = generate_so101_feetech_config(design, backend="sim")
                    report = compare_trace_in_forge(
                        trace,
                        cfg,
                        design=design,
                        max_rmse_deg=max_rmse_deg,
                    )
            except HilCalibrationError as exc:
                raise ObserveProofError(str(exc)) from exc
            normalized = validate_hil_report_document(report.to_dict())
        else:
            raise ObserveProofError("mode must be 'ingest' or 'compare'")

        with self._lock:
            self._hil_reports.appendleft(normalized)

        return {
            "report": normalized,
            "schema_version": schema_version,
        }

    def snapshot(self, *, schema_version: str = "1") -> dict[str, object]:
        """Return sanitized JSON document for ``GET /api/v1/observe/proof``."""
        with self._lock:
            events = [ev.to_dict() for ev in self._shield_events]
            reports = list(self._hil_reports)
            summary: dict[str, object] = {
                "allow_count": self._allow_total,
                "clipped_count": self._clipped_total,
                "max_latency_ms": round(self._max_latency_ms, 3),
                "safe_stop_count": self._safe_stop_total,
                "total_evaluations": self._sequence,
            }
        return {
            "hil_reports": reports,
            "safety_disclaimer": (
                "HIYELX Shield and Real-to-Sim RMSE metrics are a best-effort software "
                "engineering baseline and do not constitute certified functional safety."
            ),
            "schema_version": schema_version,
            "shield_timeline": {
                "events": events,
                "summary": summary,
            },
        }
