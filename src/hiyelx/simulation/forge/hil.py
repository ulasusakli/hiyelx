"""Real-to-Sim HIL comparison (``hiyelx hil-compare``) and SysID calibration (``hiyelx sysid``).

Replays recorded physical or reference robot trajectories inside ``HIYELX Forge`` (500 Hz
MuJoCo), computes per-joint position/velocity/torque RMSE and cross-correlation latency lag,
and performs deterministic derivative-free coordinate search to calibrate
``physics_profile.yaml`` parameters with ``provenance.source = "sysid_measured"``.
"""

from __future__ import annotations

import json
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from math import degrees, isfinite, sqrt
from pathlib import Path
from typing import TYPE_CHECKING, Literal, cast

from hiyelx.config.v2.models import RobotConfig
from hiyelx.design.physics_profile import (
    ActuatorDynamicsProfile,
    BusLatencyProfile,
    CalibrationProvenance,
    PhysicsProfile,
)
from hiyelx.simulation.backend import ControllerConfig, SimulationBackend, SimulationCommand
from hiyelx.simulation.forge.backend import HIYELXForgeBackend

if TYPE_CHECKING:
    from hiyelx.design.package import LoadedRobotDesign

HilTraceSourceKind = Literal[
    "physical_bench",
    "lerobot_episode",
    "history_jsonl",
    "synthetic_reference",
]


class HilCalibrationError(Exception):
    """Raised when a HIL trace is malformed or Real-to-Sim calibration fails."""


@dataclass(frozen=True, slots=True)
class HilTrajectorySample:
    """One synchronized control tick of commanded targets and measured robot telemetry."""

    timestamp_s: float
    command_positions_rad: tuple[float, ...]
    measured_positions_rad: tuple[float, ...]
    measured_velocities_rad_s: tuple[float, ...] | None = None
    measured_torques_nm: tuple[float, ...] | None = None

    def to_dict(self) -> dict[str, object]:
        out: dict[str, object] = {
            "command_positions_rad": list(self.command_positions_rad),
            "measured_positions_rad": list(self.measured_positions_rad),
            "timestamp_s": self.timestamp_s,
        }
        if self.measured_velocities_rad_s is not None:
            out["measured_velocities_rad_s"] = list(self.measured_velocities_rad_s)
        if self.measured_torques_nm is not None:
            out["measured_torques_nm"] = list(self.measured_torques_nm)
        return out


@dataclass(frozen=True, slots=True)
class HilTrajectoryTrace:
    """Validated multi-joint trajectory trace used for Real-to-Sim RMSE and SysID."""

    robot_id: str
    joint_names: tuple[str, ...]
    dt_s: float
    samples: tuple[HilTrajectorySample, ...]
    source_kind: HilTraceSourceKind = "physical_bench"
    notes: str = ""

    def __post_init__(self) -> None:
        if not self.robot_id.strip():
            raise HilCalibrationError("HIL trace robot_id must not be blank")
        if not self.joint_names:
            raise HilCalibrationError("HIL trace joint_names must not be empty")
        if not isfinite(self.dt_s) or self.dt_s <= 0.0:
            raise HilCalibrationError("HIL trace dt_s must be positive and finite")
        if len(self.samples) < 2:
            raise HilCalibrationError("HIL trace must contain at least 2 samples")
        n = len(self.joint_names)
        for idx, sample in enumerate(self.samples):
            if not isfinite(sample.timestamp_s):
                raise HilCalibrationError(f"sample {idx} timestamp_s must be finite")
            if len(sample.command_positions_rad) != n or len(sample.measured_positions_rad) != n:
                raise HilCalibrationError(f"sample {idx} joint width mismatch (expected {n})")
            if any(not isfinite(v) for v in sample.command_positions_rad):
                raise HilCalibrationError(f"sample {idx} contains non-finite command position")
            if any(not isfinite(v) for v in sample.measured_positions_rad):
                raise HilCalibrationError(f"sample {idx} contains non-finite measured position")
            if sample.measured_velocities_rad_s is not None and (
                len(sample.measured_velocities_rad_s) != n
                or any(not isfinite(v) for v in sample.measured_velocities_rad_s)
            ):
                raise HilCalibrationError(f"sample {idx} has invalid measured_velocities_rad_s")
            if sample.measured_torques_nm is not None and (
                len(sample.measured_torques_nm) != n
                or any(not isfinite(v) for v in sample.measured_torques_nm)
            ):
                raise HilCalibrationError(f"sample {idx} has invalid measured_torques_nm")

    def to_dict(self) -> dict[str, object]:
        return {
            "dt_s": self.dt_s,
            "joint_names": list(self.joint_names),
            "notes": self.notes,
            "robot_id": self.robot_id,
            "samples": [s.to_dict() for s in self.samples],
            "source_kind": self.source_kind,
        }


@dataclass(frozen=True, slots=True)
class HilJointMetrics:
    """Real-to-Sim residual metrics for one actuated robot joint."""

    joint_name: str
    position_rmse_rad: float
    position_rmse_deg: float
    max_abs_error_rad: float
    max_abs_error_deg: float
    velocity_rmse_rad_s: float | None
    torque_rmse_nm: float | None
    estimated_lag_ms: float

    def to_dict(self) -> dict[str, object]:
        return {
            "estimated_lag_ms": round(self.estimated_lag_ms, 2),
            "joint_name": self.joint_name,
            "max_abs_error_deg": round(self.max_abs_error_deg, 4),
            "max_abs_error_rad": round(self.max_abs_error_rad, 6),
            "position_rmse_deg": round(self.position_rmse_deg, 4),
            "position_rmse_rad": round(self.position_rmse_rad, 6),
            "torque_rmse_nm": (
                round(self.torque_rmse_nm, 5) if self.torque_rmse_nm is not None else None
            ),
            "velocity_rmse_rad_s": (
                round(self.velocity_rmse_rad_s, 5)
                if self.velocity_rmse_rad_s is not None
                else None
            ),
        }


@dataclass(frozen=True, slots=True)
class HilComparisonReport:
    """Structured Real-to-Sim comparison report emitted by ``hiyelx hil-compare``."""

    robot_id: str
    profile_name: str
    provenance_source: str
    trace_source_kind: HilTraceSourceKind
    sample_count: int
    dt_s: float
    max_rmse_deg_threshold: float
    overall_position_rmse_rad: float
    overall_position_rmse_deg: float
    worst_joint: str
    worst_joint_rmse_deg: float
    mean_velocity_rmse_rad_s: float | None
    mean_torque_rmse_nm: float | None
    mean_estimated_lag_ms: float
    passed: bool
    joints: tuple[HilJointMetrics, ...]
    safety_disclaimer: str = (
        "HIYELX Real-to-Sim metrics quantify engineering dynamics fidelity and do not "
        "constitute certified functional safety."
    )

    def to_dict(self) -> dict[str, object]:
        return {
            "dt_s": self.dt_s,
            "joints": [j.to_dict() for j in self.joints],
            "max_rmse_deg_threshold": self.max_rmse_deg_threshold,
            "mean_estimated_lag_ms": round(self.mean_estimated_lag_ms, 2),
            "mean_torque_rmse_nm": (
                round(self.mean_torque_rmse_nm, 5)
                if self.mean_torque_rmse_nm is not None
                else None
            ),
            "mean_velocity_rmse_rad_s": (
                round(self.mean_velocity_rmse_rad_s, 5)
                if self.mean_velocity_rmse_rad_s is not None
                else None
            ),
            "overall_position_rmse_deg": round(self.overall_position_rmse_deg, 4),
            "overall_position_rmse_rad": round(self.overall_position_rmse_rad, 6),
            "passed": self.passed,
            "profile_name": self.profile_name,
            "provenance_source": self.provenance_source,
            "robot_id": self.robot_id,
            "safety_disclaimer": self.safety_disclaimer,
            "sample_count": self.sample_count,
            "trace_source_kind": self.trace_source_kind,
            "worst_joint": self.worst_joint,
            "worst_joint_rmse_deg": round(self.worst_joint_rmse_deg, 4),
        }

    def to_markdown(self) -> str:
        """Render a concise engineering Real-to-Sim RMSE summary table."""
        status = "PASS" if self.passed else "FAIL"
        lines = [
            f"# HIYELX Real-to-Sim HIL Report — `{self.robot_id}` ({status})",
            "",
            f"- **Profile:** `{self.profile_name}` (`{self.provenance_source}`)",
            f"- **Trace:** `{self.trace_source_kind}` ({self.sample_count} samples @ "
            f"{1.0 / self.dt_s:.1f} Hz)",
            f"- **Overall Position RMSE:** **{self.overall_position_rmse_deg:.3f}°** "
            f"({self.overall_position_rmse_rad:.5f} rad; limit {self.max_rmse_deg_threshold:.2f}°)",
            f"- **Worst Joint:** `{self.worst_joint}` ({self.worst_joint_rmse_deg:.3f}°)",
            f"- **Mean Estimated Lag:** {self.mean_estimated_lag_ms:.2f} ms",
            "",
            "| Joint | Pos RMSE (deg) | Max Err (deg) | Vel RMSE (rad/s) | Torque RMSE (Nm) | "
            "Est. Lag (ms) |",
            "|---|---:|---:|---:|---:|---:|",
        ]
        for j in self.joints:
            vel_str = f"{j.velocity_rmse_rad_s:.4f}" if j.velocity_rmse_rad_s is not None else "—"
            trq_str = f"{j.torque_rmse_nm:.4f}" if j.torque_rmse_nm is not None else "—"
            lines.append(
                f"| `{j.joint_name}` | {j.position_rmse_deg:.3f} | {j.max_abs_error_deg:.3f} | "
                f"{vel_str} | {trq_str} | {j.estimated_lag_ms:.1f} |"
            )
        return "\n".join(lines) + "\n"


@dataclass(frozen=True, slots=True)
class SysIdCalibrationReport:
    """Outcome of derivative-free ``hiyelx sysid`` parameter identification."""

    baseline_report: HilComparisonReport
    calibrated_report: HilComparisonReport
    calibrated_profile: PhysicsProfile
    rmse_reduction_deg: float
    rmse_reduction_pct: float
    evaluations_run: int
    improved: bool

    def to_dict(self) -> dict[str, object]:
        return {
            "baseline_report": self.baseline_report.to_dict(),
            "calibrated_profile": self.calibrated_profile.model_dump(
                mode="json", exclude_none=True
            ),
            "calibrated_report": self.calibrated_report.to_dict(),
            "evaluations_run": self.evaluations_run,
            "improved": self.improved,
            "rmse_reduction_deg": round(self.rmse_reduction_deg, 4),
            "rmse_reduction_pct": round(self.rmse_reduction_pct, 2),
        }


def save_hil_trace(trace: HilTrajectoryTrace, path: str | Path) -> Path:
    """Persist a validated ``HilTrajectoryTrace`` as canonical JSON."""
    out = Path(path)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(trace.to_dict(), indent=2, sort_keys=True) + "\n", encoding="utf-8")
    return out


def _as_float_tuple(raw: object, label: str) -> tuple[float, ...]:
    if not isinstance(raw, list) or not raw:
        raise HilCalibrationError(f"HIL trace field {label!r} must be a non-empty list of numbers")
    items = cast(list[object], raw)
    out: list[float] = []
    for elem in items:
        if isinstance(elem, bool) or not isinstance(elem, (int, float)):
            raise HilCalibrationError(f"HIL trace field {label!r} contains non-numeric entry")
        out.append(float(elem))
    return tuple(out)


def _infer_lerobot_meta(episode_path: Path) -> tuple[str, tuple[str, ...], float] | None:
    """Locate sibling ``meta/info.json`` when loading a LeRobot v2.1 episode JSONL."""
    parents = (
        episode_path.parent,
        episode_path.parent.parent,
        episode_path.parent.parent.parent,
    )
    for parent in parents:
        info_path = parent / "meta" / "info.json"
        if info_path.is_file():
            try:
                raw: object = json.loads(info_path.read_text(encoding="utf-8"))
            except (OSError, json.JSONDecodeError):
                return None
            if not isinstance(raw, dict):
                return None
            doc = cast(dict[str, object], raw)
            robot_type = str(doc.get("robot_type", "lerobot-robot"))
            fps_val = doc.get("fps", 50.0)
            fps = float(fps_val) if isinstance(fps_val, (int, float)) and fps_val > 0 else 50.0
            features = doc.get("features")
            if isinstance(features, dict):
                obs_state = cast(dict[str, object], features).get("observation.state")
                if isinstance(obs_state, dict):
                    names_obj = cast(dict[str, object], obs_state).get("names")
                    if isinstance(names_obj, list) and names_obj:
                        names = tuple(str(x) for x in cast(list[object], names_obj))
                        return (robot_type, names, round(1.0 / fps, 6))
    return None


def load_hil_trace(
    path: str | Path,
    *,
    joint_names: Sequence[str] | None = None,
    robot_id: str | None = None,
    dt_s: float | None = None,
) -> HilTrajectoryTrace:
    """Load a ``HilTrajectoryTrace`` from native HIL JSON, LeRobot v2.1 JSONL, or trace JSONL."""
    trace_path = Path(path)
    if not trace_path.is_file():
        raise HilCalibrationError(f"HIL trace file not found: {trace_path}")
    text = trace_path.read_text(encoding="utf-8").strip()
    if not text:
        raise HilCalibrationError(f"HIL trace file is empty: {trace_path}")

    # 1. Native JSON object format
    first_line = text.splitlines()[0].strip()
    if (text.startswith("{") and "\n" not in first_line) or trace_path.suffix == ".json":
        try:
            parsed_obj: object = json.loads(text)
        except json.JSONDecodeError:
            parsed_obj = None
        if isinstance(parsed_obj, dict):
            doc = cast(dict[str, object], parsed_obj)
            if "samples" in doc and "joint_names" in doc:
                jnames_raw = doc["joint_names"]
                if not isinstance(jnames_raw, list) or not jnames_raw:
                    raise HilCalibrationError("HIL trace joint_names must be a non-empty list")
                resolved_names = tuple(str(x) for x in cast(list[object], jnames_raw))
                raw_dt = doc.get("dt_s", dt_s or 0.02)
                resolved_dt = float(raw_dt) if isinstance(raw_dt, (int, float)) else 0.02
                raw_samples = doc["samples"]
                if not isinstance(raw_samples, list):
                    raise HilCalibrationError("HIL trace samples must be a list")
                samples: list[HilTrajectorySample] = []
                for idx, entry in enumerate(cast(list[object], raw_samples)):
                    if not isinstance(entry, dict):
                        raise HilCalibrationError(f"sample {idx} must be an object")
                    sdoc = cast(dict[str, object], entry)
                    ts_raw = sdoc.get("timestamp_s", idx * resolved_dt)
                    ts = float(ts_raw) if isinstance(ts_raw, (int, float)) else idx * resolved_dt
                    cmd = _as_float_tuple(
                        sdoc.get("command_positions_rad"), "command_positions_rad"
                    )
                    meas = _as_float_tuple(
                        sdoc.get("measured_positions_rad"), "measured_positions_rad"
                    )
                    vel = (
                        _as_float_tuple(
                            sdoc.get("measured_velocities_rad_s"), "measured_velocities_rad_s"
                        )
                        if sdoc.get("measured_velocities_rad_s") is not None
                        else None
                    )
                    trq = (
                        _as_float_tuple(sdoc.get("measured_torques_nm"), "measured_torques_nm")
                        if sdoc.get("measured_torques_nm") is not None
                        else None
                    )
                    samples.append(
                        HilTrajectorySample(
                            timestamp_s=ts,
                            command_positions_rad=cmd,
                            measured_positions_rad=meas,
                            measured_velocities_rad_s=vel,
                            measured_torques_nm=trq,
                        )
                    )
                src_raw = str(doc.get("source_kind", "physical_bench"))
                src: HilTraceSourceKind = (
                    cast(HilTraceSourceKind, src_raw)
                    if src_raw
                    in {"physical_bench", "lerobot_episode", "history_jsonl", "synthetic_reference"}
                    else "physical_bench"
                )
                return HilTrajectoryTrace(
                    robot_id=str(robot_id or doc.get("robot_id", trace_path.stem)),
                    joint_names=resolved_names,
                    dt_s=resolved_dt,
                    samples=tuple(samples),
                    source_kind=src,
                    notes=str(doc.get("notes", "")),
                )

    # 2. Line-delimited JSONL (LeRobot v2.1 episode or HIYELX history JSONL)
    rows: list[dict[str, object]] = []
    for line_no, raw_line in enumerate(text.splitlines(), start=1):
        stripped = raw_line.strip()
        if not stripped:
            continue
        try:
            row_obj: object = json.loads(stripped)
        except json.JSONDecodeError as exc:
            raise HilCalibrationError(
                f"malformed JSONL at {trace_path}:{line_no}: {exc}"
            ) from exc
        if not isinstance(row_obj, dict):
            raise HilCalibrationError(f"JSONL row {line_no} must be an object")
        rows.append(cast(dict[str, object], row_obj))

    if len(rows) < 2:
        raise HilCalibrationError("JSONL HIL trace must contain at least 2 rows")

    meta_info = _infer_lerobot_meta(trace_path)
    is_lerobot = "observation.state" in rows[0] and "action" in rows[0]
    resolved_dt = dt_s if dt_s is not None else (meta_info[2] if meta_info is not None else 0.02)
    if joint_names is not None:
        resolved_names = tuple(joint_names)
    elif meta_info is not None:
        resolved_names = meta_info[1]
    else:
        first_vec = _as_float_tuple(
            rows[0].get("observation.state", rows[0].get("measured_positions_rad")),
            "observation.state",
        )
        resolved_names = tuple(f"joint_{i}" for i in range(len(first_vec)))

    samples = []
    for idx, row in enumerate(rows):
        ts_val = row.get("timestamp", row.get("timestamp_s", idx * resolved_dt))
        ts = float(ts_val) if isinstance(ts_val, (int, float)) else idx * resolved_dt
        if is_lerobot:
            meas = _as_float_tuple(row.get("observation.state"), "observation.state")
            cmd = _as_float_tuple(row.get("action"), "action")
            vel = (
                _as_float_tuple(row.get("observation.velocity"), "observation.velocity")
                if row.get("observation.velocity") is not None
                else None
            )
            trq = (
                _as_float_tuple(row.get("observation.effort"), "observation.effort")
                if row.get("observation.effort") is not None
                else None
            )
        else:
            meas = _as_float_tuple(row.get("measured_positions_rad"), "measured_positions_rad")
            cmd = _as_float_tuple(row.get("command_positions_rad"), "command_positions_rad")
            vel = (
                _as_float_tuple(
                    row.get("measured_velocities_rad_s"), "measured_velocities_rad_s"
                )
                if row.get("measured_velocities_rad_s") is not None
                else None
            )
            trq = (
                _as_float_tuple(row.get("measured_torques_nm"), "measured_torques_nm")
                if row.get("measured_torques_nm") is not None
                else None
            )
        samples.append(
            HilTrajectorySample(
                timestamp_s=ts,
                command_positions_rad=cmd,
                measured_positions_rad=meas,
                measured_velocities_rad_s=vel,
                measured_torques_nm=trq,
            )
        )

    return HilTrajectoryTrace(
        robot_id=robot_id or (meta_info[0] if meta_info is not None else trace_path.stem),
        joint_names=resolved_names,
        dt_s=resolved_dt,
        samples=tuple(samples),
        source_kind="lerobot_episode" if is_lerobot else "history_jsonl",
    )


def record_trace_from_backend(
    backend: SimulationBackend,
    joint_names: Sequence[str],
    command_frames: Sequence[Mapping[str, float]],
    *,
    dt_s: float = 0.02,
    robot_id: str = "hiyelx-robot",
    source_kind: HilTraceSourceKind = "synthetic_reference",
    notes: str = "",
) -> HilTrajectoryTrace:
    """Run ``command_frames`` on a ``SimulationBackend`` and capture a ``HilTrajectoryTrace``."""
    names = tuple(joint_names)
    if not names or len(command_frames) < 2:
        raise HilCalibrationError("record_trace_from_backend requires >= 2 command_frames")

    def _extract_state(
        st_obj: object,
    ) -> tuple[tuple[float, ...], tuple[float, ...], tuple[float, ...]]:
        # Avoid circular type noise while staying strictly typed via backend.read_state()
        from hiyelx.simulation.backend import SimulationState

        assert isinstance(st_obj, SimulationState)
        by_name = {j.name: j for j in st_obj.joints}
        for j in st_obj.joints:
            if j.bound_joint is not None and j.bound_joint not in by_name:
                by_name[j.bound_joint] = j
        meas_pos = tuple(by_name[name].position_rad if name in by_name else 0.0 for name in names)
        meas_vel = tuple(
            by_name[name].velocity_rad_s if name in by_name else 0.0 for name in names
        )
        meas_trq = tuple(by_name[name].torque_nm if name in by_name else 0.0 for name in names)
        return (meas_pos, meas_vel, meas_trq)

    samples: list[HilTrajectorySample] = []
    current_state = backend.read_state()
    last_cmd_tuple: tuple[float, ...] = tuple(0.0 for _ in names)

    for idx, frame in enumerate(command_frames):
        cmd_map = {name: float(frame.get(name, 0.0)) for name in names}
        last_cmd_tuple = tuple(cmd_map[name] for name in names)
        meas_pos, meas_vel, meas_trq = _extract_state(current_state)
        samples.append(
            HilTrajectorySample(
                timestamp_s=round(idx * dt_s, 6),
                command_positions_rad=last_cmd_tuple,
                measured_positions_rad=meas_pos,
                measured_velocities_rad_s=meas_vel,
                measured_torques_nm=meas_trq,
            )
        )
        backend.write_command(SimulationCommand(joint_targets_rad=cmd_map))
        current_state = backend.step(dt_s)

    final_pos, final_vel, final_trq = _extract_state(current_state)
    samples.append(
        HilTrajectorySample(
            timestamp_s=round(len(command_frames) * dt_s, 6),
            command_positions_rad=last_cmd_tuple,
            measured_positions_rad=final_pos,
            measured_velocities_rad_s=final_vel,
            measured_torques_nm=final_trq,
        )
    )

    return HilTrajectoryTrace(
        robot_id=robot_id,
        joint_names=names,
        dt_s=dt_s,
        samples=tuple(samples),
        source_kind=source_kind,
        notes=notes,
    )


def _estimate_lag_ms(measured: Sequence[float], simulated: Sequence[float], dt_s: float) -> float:
    """Estimate signed lag (ms) minimizing MSE between measured and shifted simulated series."""
    n = len(measured)
    if n < 4:
        return 0.0
    max_shift = min(5, n // 3)
    best_shift = 0
    best_mse = float("inf")
    for shift in range(-max_shift, max_shift + 1):
        sq_err = 0.0
        count = 0
        for i in range(n):
            j = i - shift
            if 0 <= j < n:
                diff = measured[i] - simulated[j]
                sq_err += diff * diff
                count += 1
        if count == 0:
            continue
        mse = sq_err / count
        is_tie = abs(mse - best_mse) <= 1e-12 and abs(shift) < abs(best_shift)
        if mse < best_mse - 1e-12 or is_tie:
            best_mse = mse
            best_shift = shift
    return best_shift * dt_s * 1000.0


def compare_trace_in_forge(
    trace: HilTrajectoryTrace,
    config: RobotConfig,
    *,
    design: LoadedRobotDesign | None = None,
    physics_profile: PhysicsProfile | None = None,
    controller: ControllerConfig | None = None,
    max_rmse_deg: float = 5.0,
) -> HilComparisonReport:
    """Replay ``trace`` inside 500 Hz ``HIYELXForgeBackend`` and compute Real-to-Sim RMSE."""
    if not isfinite(max_rmse_deg) or max_rmse_deg <= 0.0:
        raise HilCalibrationError("max_rmse_deg must be positive and finite")

    effective_profile: PhysicsProfile = (
        physics_profile
        if physics_profile is not None
        else (
            design.physics_profile
            if design is not None and design.physics_profile is not None
            else PhysicsProfile()
        )
    )
    forge = HIYELXForgeBackend(
        config,
        design=design,
        physics_profile=effective_profile,
        controller=controller or ControllerConfig(architecture="pid_ff"),
    )

    # Align starting pose to t_0 measured state; compare causal transitions k -> k+1.
    init_pose = dict(
        zip(trace.joint_names, trace.samples[0].measured_positions_rad, strict=True)
    )
    forge.set_joint_positions_direct(init_pose)

    sim_pos_cols: list[list[float]] = [[] for _ in trace.joint_names]
    sim_vel_cols: list[list[float]] = [[] for _ in trace.joint_names]
    sim_trq_cols: list[list[float]] = [[] for _ in trace.joint_names]
    target_samples = trace.samples[1:]

    for idx in range(len(trace.samples) - 1):
        sample = trace.samples[idx]
        cmd_map = dict(zip(trace.joint_names, sample.command_positions_rad, strict=True))
        forge.write_command(SimulationCommand(joint_targets_rad=cmd_map))
        st = forge.step(trace.dt_s)
        by_name = {j.name: j for j in st.joints}
        for j in st.joints:
            if j.bound_joint is not None and j.bound_joint not in by_name:
                by_name[j.bound_joint] = j
        for j_idx, name in enumerate(trace.joint_names):
            js = by_name.get(name)
            sim_pos_cols[j_idx].append(js.position_rad if js is not None else 0.0)
            sim_vel_cols[j_idx].append(js.velocity_rad_s if js is not None else 0.0)
            sim_trq_cols[j_idx].append(js.torque_nm if js is not None else 0.0)

    joint_metrics: list[HilJointMetrics] = []
    total_pos_sq = 0.0
    total_pos_count = 0
    vel_rmses: list[float] = []
    trq_rmses: list[float] = []
    lags: list[float] = []

    for j_idx, name in enumerate(trace.joint_names):
        meas_p = [s.measured_positions_rad[j_idx] for s in target_samples]
        sim_p = sim_pos_cols[j_idx]
        errs = [abs(m - s) for m, s in zip(meas_p, sim_p, strict=True)]
        sq_sum = sum(e * e for e in errs)
        total_pos_sq += sq_sum
        total_pos_count += len(errs)
        pos_rmse_rad = sqrt(sq_sum / len(errs))
        max_err_rad = max(errs)

        vel_pairs = [
            (s.measured_velocities_rad_s[j_idx], sim_vel_cols[j_idx][i])
            for i, s in enumerate(target_samples)
            if s.measured_velocities_rad_s is not None
        ]
        vel_rmse = (
            sqrt(sum((m - s) ** 2 for m, s in vel_pairs) / len(vel_pairs))
            if vel_pairs
            else None
        )
        if vel_rmse is not None:
            vel_rmses.append(vel_rmse)

        trq_pairs = [
            (s.measured_torques_nm[j_idx], sim_trq_cols[j_idx][i])
            for i, s in enumerate(target_samples)
            if s.measured_torques_nm is not None
        ]
        trq_rmse = (
            sqrt(sum((m - s) ** 2 for m, s in trq_pairs) / len(trq_pairs))
            if trq_pairs
            else None
        )
        if trq_rmse is not None:
            trq_rmses.append(trq_rmse)

        lag_ms = _estimate_lag_ms(meas_p, sim_p, trace.dt_s)
        lags.append(lag_ms)
        joint_metrics.append(
            HilJointMetrics(
                joint_name=name,
                position_rmse_rad=pos_rmse_rad,
                position_rmse_deg=degrees(pos_rmse_rad),
                max_abs_error_rad=max_err_rad,
                max_abs_error_deg=degrees(max_err_rad),
                velocity_rmse_rad_s=vel_rmse,
                torque_rmse_nm=trq_rmse,
                estimated_lag_ms=lag_ms,
            )
        )

    overall_rmse_rad = sqrt(total_pos_sq / max(1, total_pos_count))
    overall_rmse_deg = degrees(overall_rmse_rad)
    worst = max(joint_metrics, key=lambda jm: jm.position_rmse_deg)
    mean_vel = sum(vel_rmses) / len(vel_rmses) if vel_rmses else None
    mean_trq = sum(trq_rmses) / len(trq_rmses) if trq_rmses else None
    mean_lag = sum(lags) / len(lags) if lags else 0.0

    return HilComparisonReport(
        robot_id=trace.robot_id,
        profile_name=effective_profile.name,
        provenance_source=effective_profile.provenance.source,
        trace_source_kind=trace.source_kind,
        sample_count=len(trace.samples),
        dt_s=trace.dt_s,
        max_rmse_deg_threshold=max_rmse_deg,
        overall_position_rmse_rad=overall_rmse_rad,
        overall_position_rmse_deg=overall_rmse_deg,
        worst_joint=worst.joint_name,
        worst_joint_rmse_deg=worst.position_rmse_deg,
        mean_velocity_rmse_rad_s=mean_vel,
        mean_torque_rmse_nm=mean_trq,
        mean_estimated_lag_ms=mean_lag,
        passed=overall_rmse_deg <= max_rmse_deg,
        joints=tuple(joint_metrics),
    )


def _scale_actuator_profile(
    base: ActuatorDynamicsProfile,
    *,
    damping_scale: float,
    friction_scale: float,
    armature_scale: float,
    kp_scale: float,
    kd_scale: float,
) -> ActuatorDynamicsProfile:
    def _scaled_opt(val: float | None, scale: float, *, floor_val: float) -> float | None:
        if val is None:
            return None
        return round(max(floor_val, val * scale), 6)

    return base.model_copy(
        update={
            "damping_nm_s_rad": _scaled_opt(base.damping_nm_s_rad, damping_scale, floor_val=0.0),
            "frictionloss_nm": _scaled_opt(base.frictionloss_nm, friction_scale, floor_val=0.0),
            "armature_kg_m2": _scaled_opt(base.armature_kg_m2, armature_scale, floor_val=0.0001),
            "kp_override": _scaled_opt(base.kp_override, kp_scale, floor_val=0.5),
            "kd_override": _scaled_opt(base.kd_override, kd_scale, floor_val=0.05),
        }
    )


def _apply_sysid_vector(
    base_profile: PhysicsProfile,
    params: tuple[float, float, float, float, float, float],
) -> PhysicsProfile:
    damp_s, fric_s, arm_s, kp_s, kd_s, tx_ms = params
    new_default = _scale_actuator_profile(
        base_profile.default_actuator,
        damping_scale=damp_s,
        friction_scale=fric_s,
        armature_scale=arm_s,
        kp_scale=kp_s,
        kd_scale=kd_s,
    )
    new_joints = {
        jname: _scale_actuator_profile(
            jprof,
            damping_scale=damp_s,
            friction_scale=fric_s,
            armature_scale=arm_s,
            kp_scale=kp_s,
            kd_scale=kd_s,
        )
        for jname, jprof in base_profile.joints.items()
    }
    new_bus = BusLatencyProfile(
        tx_latency_ms=round(max(0.0, min(60.0, tx_ms)), 3),
        rx_latency_ms=base_profile.bus.rx_latency_ms,
        jitter_ms=base_profile.bus.jitter_ms,
        seed=base_profile.bus.seed,
    )
    return base_profile.model_copy(
        update={
            "default_actuator": new_default,
            "joints": new_joints,
            "bus": new_bus,
        }
    )


def calibrate_physics_profile_sysid(
    trace: HilTrajectoryTrace,
    config: RobotConfig,
    *,
    design: LoadedRobotDesign | None = None,
    baseline_profile: PhysicsProfile | None = None,
    controller: ControllerConfig | None = None,
    max_iterations: int = 8,
    max_rmse_deg: float = 5.0,
) -> SysIdCalibrationReport:
    """Calibrate ``PhysicsProfile`` parameters against ``trace`` via pattern search."""
    if max_iterations < 1:
        raise HilCalibrationError("max_iterations must be >= 1")

    base: PhysicsProfile = (
        baseline_profile
        if baseline_profile is not None
        else (
            design.physics_profile
            if design is not None and design.physics_profile is not None
            else PhysicsProfile()
        )
    )
    baseline_report = compare_trace_in_forge(
        trace,
        config,
        design=design,
        physics_profile=base,
        controller=controller,
        max_rmse_deg=max_rmse_deg,
    )

    # Parameter vector: (damping_scale, friction_scale, armature_scale, kp_scale, kd_scale, tx_ms)
    current: list[float] = [1.0, 1.0, 1.0, 1.0, 1.0, float(base.bus.tx_latency_ms)]
    bounds: tuple[tuple[float, float], ...] = (
        (0.25, 3.5),
        (0.0, 3.5),
        (0.3, 3.0),
        (0.35, 2.5),
        (0.35, 2.5),
        (0.0, 40.0),
    )
    step_sizes: list[float] = [0.35, 0.35, 0.30, 0.30, 0.30, 4.0]

    best_report = baseline_report
    best_rmse = baseline_report.overall_position_rmse_deg
    evaluations = 1

    for _iteration in range(max_iterations):
        improved_this_round = False
        for dim in range(len(current)):
            step = step_sizes[dim]
            if step < 1e-3:
                continue
            lo, hi = bounds[dim]
            for direction in (-1.0, 1.0):
                candidate_val = max(lo, min(hi, current[dim] + direction * step))
                if abs(candidate_val - current[dim]) < 1e-6:
                    continue
                trial_vec = list(current)
                trial_vec[dim] = candidate_val
                trial_profile = _apply_sysid_vector(
                    base,
                    (
                        trial_vec[0],
                        trial_vec[1],
                        trial_vec[2],
                        trial_vec[3],
                        trial_vec[4],
                        trial_vec[5],
                    ),
                )
                trial_report = compare_trace_in_forge(
                    trace,
                    config,
                    design=design,
                    physics_profile=trial_profile,
                    controller=controller,
                    max_rmse_deg=max_rmse_deg,
                )
                evaluations += 1
                if trial_report.overall_position_rmse_deg + 1e-4 < best_rmse:
                    best_rmse = trial_report.overall_position_rmse_deg
                    best_report = trial_report
                    current = trial_vec
                    improved_this_round = True
                    break
        if not improved_this_round:
            step_sizes = [s * 0.5 for s in step_sizes]
            if max(step_sizes) < 0.03:
                break

    final_profile_raw = _apply_sysid_vector(
        base,
        (current[0], current[1], current[2], current[3], current[4], current[5]),
    )
    calibrated_profile = final_profile_raw.model_copy(
        update={
            "provenance": CalibrationProvenance(
                source="sysid_measured",
                measured_rmse_deg=round(best_rmse, 4),
                notes=(
                    f"Calibrated via HIYELX SysID from {trace.source_kind} trace "
                    f"({len(trace.samples)} samples @ {1.0 / trace.dt_s:.1f} Hz); "
                    f"RMSE {baseline_report.overall_position_rmse_deg:.3f} deg -> "
                    f"{best_rmse:.3f} deg."
                ),
            )
        }
    )
    calibrated_report = HilComparisonReport(
        robot_id=best_report.robot_id,
        profile_name=calibrated_profile.name,
        provenance_source=calibrated_profile.provenance.source,
        trace_source_kind=best_report.trace_source_kind,
        sample_count=best_report.sample_count,
        dt_s=best_report.dt_s,
        max_rmse_deg_threshold=best_report.max_rmse_deg_threshold,
        overall_position_rmse_rad=best_report.overall_position_rmse_rad,
        overall_position_rmse_deg=best_report.overall_position_rmse_deg,
        worst_joint=best_report.worst_joint,
        worst_joint_rmse_deg=best_report.worst_joint_rmse_deg,
        mean_velocity_rmse_rad_s=best_report.mean_velocity_rmse_rad_s,
        mean_torque_rmse_nm=best_report.mean_torque_rmse_nm,
        mean_estimated_lag_ms=best_report.mean_estimated_lag_ms,
        passed=best_report.passed,
        joints=best_report.joints,
    )

    reduction_deg = max(0.0, baseline_report.overall_position_rmse_deg - best_rmse)
    reduction_pct = (
        (reduction_deg / baseline_report.overall_position_rmse_deg) * 100.0
        if baseline_report.overall_position_rmse_deg > 1e-9
        else 0.0
    )
    return SysIdCalibrationReport(
        baseline_report=baseline_report,
        calibrated_report=calibrated_report,
        calibrated_profile=calibrated_profile,
        rmse_reduction_deg=reduction_deg,
        rmse_reduction_pct=reduction_pct,
        evaluations_run=evaluations,
        improved=reduction_deg > 1e-4,
    )
