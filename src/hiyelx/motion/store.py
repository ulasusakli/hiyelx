"""Local-first atomic JSON persistence & SHA-256 verification for MotionPlanSnapshot."""

from __future__ import annotations

import json
import os
import re
from pathlib import Path
from typing import Literal, cast

from hiyelx.motion.contracts import (
    MotionPlanSnapshot,
    PhasePlaneSample,
    PipelineStageName,
    PlanningDiagnostics,
    StageDiagnostic,
)
from hiyelx.motion.types import (
    GateStatus,
    JointUsageSummary,
    MotionAnalysisReport,
    MotionPlanningError,
    MotionProfile,
    PreFlightGate,
    Trajectory,
    TrajectoryPoint,
)

MOTION_PLAN_DIR_ENV = "HIYELX_MOTION_PLAN_DIR"
_PLAN_ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,95}$")


class MotionPlanStoreError(MotionPlanningError):
    """Raised when a persisted MotionPlanSnapshot is missing, malformed, or tampered."""


def default_plan_directory() -> Path:
    env_dir = os.environ.get(MOTION_PLAN_DIR_ENV)
    if env_dir and env_dir.strip():
        return Path(env_dir).expanduser()
    return Path.home() / ".hiyelx" / "plans"


def validate_plan_id(plan_id: str) -> str:
    if not _PLAN_ID_RE.match(plan_id):
        raise MotionPlanStoreError(f"invalid motion plan_id {plan_id!r}")
    return plan_id


def save_plan_snapshot(
    snapshot: MotionPlanSnapshot,
    destination: Path | None = None,
    *,
    plan_dir: Path | None = None,
) -> Path:
    """Persist a verified ``MotionPlanSnapshot`` atomically to JSON (mode 0600)."""
    if not snapshot.verify_signature():
        raise MotionPlanStoreError("refusing to persist MotionPlanSnapshot with invalid signature")
    safe_id = validate_plan_id(snapshot.plan_id)
    if destination is not None:
        target = destination
        target.parent.mkdir(parents=True, exist_ok=True)
    else:
        root = plan_dir or default_plan_directory()
        root.mkdir(parents=True, exist_ok=True)
        target = root / f"{safe_id}.json"

    payload = snapshot.to_dict()
    payload["report_summary"] = {
        "duration_s": snapshot.report.duration_s,
        "frame_count": snapshot.report.frame_count,
        "sample_rate_hz": snapshot.report.sample_rate_hz,
        "min_manipulability": snapshot.report.min_manipulability,
        "max_condition_number": snapshot.report.max_condition_number,
        "worst_singularity_time_s": snapshot.report.worst_singularity_time_s,
        "min_clearance_m": snapshot.report.min_clearance_m,
        "closest_link_pair": (
            list(snapshot.report.closest_link_pair)
            if snapshot.report.closest_link_pair is not None
            else None
        ),
        "peak_velocity_ratio": snapshot.report.peak_velocity_ratio,
        "peak_acceleration_ratio": snapshot.report.peak_acceleration_ratio,
        "peak_jerk_ratio": snapshot.report.peak_jerk_ratio,
        "peak_torque_ratio": snapshot.report.peak_torque_ratio,
        "joint_summaries": [
            {
                "joint_name": js.joint_name,
                "max_velocity_ratio": js.max_velocity_ratio,
                "max_acceleration_ratio": js.max_acceleration_ratio,
                "max_jerk_ratio": js.max_jerk_ratio,
                "max_torque_ratio": js.max_torque_ratio,
                "min_limit_margin_rad": js.min_limit_margin_rad,
            }
            for js in snapshot.report.joint_summaries
        ],
    }

    tmp_path = target.with_suffix(target.suffix + ".tmp")
    encoded = json.dumps(payload, indent=2, sort_keys=True).encode("utf-8")
    tmp_path.write_bytes(encoded)
    os.replace(tmp_path, target)
    return target


def _as_dict(value: object, label: str) -> dict[str, object]:
    if not isinstance(value, dict):
        raise MotionPlanStoreError(f"expected object for {label}")
    return cast(dict[str, object], value)


def _as_list(value: object, label: str) -> list[object]:
    if not isinstance(value, list):
        raise MotionPlanStoreError(f"expected list for {label}")
    return cast(list[object], value)


def _as_str(value: object, label: str) -> str:
    if not isinstance(value, str):
        raise MotionPlanStoreError(f"expected string for {label}")
    return value


def _as_float(value: object, label: str) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise MotionPlanStoreError(f"expected float for {label}")
    return float(value)


def _as_int(value: object, label: str) -> int:
    if isinstance(value, bool) or not isinstance(value, int):
        raise MotionPlanStoreError(f"expected int for {label}")
    return value


def _as_float_tuple(value: object, label: str) -> tuple[float, ...]:
    items = _as_list(value, label)
    return tuple(_as_float(v, f"{label}[]") for v in items)


def load_plan_snapshot(path: Path, *, verify: bool = True) -> MotionPlanSnapshot:
    """Load a persisted ``MotionPlanSnapshot`` JSON file and fail closed on tampering."""
    if not path.is_file():
        raise MotionPlanStoreError(f"motion plan file not found: {path}")
    try:
        raw_obj: object = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as error:
        raise MotionPlanStoreError(f"could not read motion plan JSON: {error}") from error

    data = _as_dict(raw_obj, "root")
    traj_raw = _as_dict(data.get("trajectory"), "trajectory")
    diag_raw = _as_dict(data.get("diagnostics"), "diagnostics")
    gates_raw = _as_list(data.get("gates"), "gates")
    rep_raw = (
        _as_dict(data.get("report_summary"), "report_summary")
        if data.get("report_summary") is not None
        else {}
    )

    points_raw = _as_list(traj_raw.get("points"), "trajectory.points")
    points: list[TrajectoryPoint] = []
    for idx, p_obj in enumerate(points_raw):
        p = _as_dict(p_obj, f"trajectory.points[{idx}]")
        points.append(
            TrajectoryPoint(
                time_s=_as_float(p.get("time_s"), "time_s"),
                positions=_as_float_tuple(p.get("positions"), "positions"),
                velocities=_as_float_tuple(p.get("velocities"), "velocities"),
                accelerations=_as_float_tuple(p.get("accelerations"), "accelerations"),
                jerks=_as_float_tuple(p.get("jerks"), "jerks"),
                estimated_torques_nm=_as_float_tuple(
                    p.get("estimated_torques_nm"), "estimated_torques_nm"
                ),
                manipulability=_as_float(p.get("manipulability", 0.0), "manipulability"),
                condition_number=_as_float(p.get("condition_number", 1.0), "condition_number"),
                min_clearance_m=_as_float(p.get("min_clearance_m", 0.0), "min_clearance_m"),
            )
        )

    joint_names = tuple(
        _as_str(n, "joint_names[]") for n in _as_list(traj_raw.get("joint_names"), "joint_names")
    )
    profile = cast(MotionProfile, _as_str(traj_raw.get("profile"), "trajectory.profile"))
    space_raw = _as_str(traj_raw.get("space", "joint"), "trajectory.space")
    space_lit = "cartesian" if space_raw == "cartesian" else "joint"

    trajectory = Trajectory(
        joint_names=joint_names,
        dt_s=_as_float(traj_raw.get("dt_s"), "dt_s"),
        profile=profile,
        points=tuple(points),
        duration_s=_as_float(traj_raw.get("duration_s"), "duration_s"),
        max_velocity_rad_s=_as_float(traj_raw.get("max_velocity_rad_s"), "max_velocity_rad_s"),
        max_acceleration_rad_s2=_as_float(
            traj_raw.get("max_acceleration_rad_s2"), "max_acceleration_rad_s2"
        ),
        max_jerk_rad_s3=_as_float(traj_raw.get("max_jerk_rad_s3"), "max_jerk_rad_s3"),
        max_torque_nm=_as_float(traj_raw.get("max_torque_nm"), "max_torque_nm"),
        space=space_lit,
    )

    gates: list[PreFlightGate] = []
    for g_obj in gates_raw:
        g = _as_dict(g_obj, "gate")
        gates.append(
            PreFlightGate(
                name=_as_str(g.get("name"), "gate.name"),
                status=cast(GateStatus, _as_str(g.get("status"), "gate.status")),
                metric=_as_str(g.get("metric"), "gate.metric"),
                threshold=_as_str(g.get("threshold"), "gate.threshold"),
                detail=_as_str(g.get("detail"), "gate.detail"),
            )
        )

    joint_summaries: list[JointUsageSummary] = []
    if "joint_summaries" in rep_raw:
        for js_obj in _as_list(rep_raw["joint_summaries"], "joint_summaries"):
            js = _as_dict(js_obj, "joint_summary")
            joint_summaries.append(
                JointUsageSummary(
                    joint_name=_as_str(js.get("joint_name"), "joint_name"),
                    max_velocity_ratio=_as_float(
                        js.get("max_velocity_ratio"), "max_velocity_ratio"
                    ),
                    max_acceleration_ratio=_as_float(
                        js.get("max_acceleration_ratio"), "max_acceleration_ratio"
                    ),
                    max_jerk_ratio=_as_float(js.get("max_jerk_ratio"), "max_jerk_ratio"),
                    max_torque_ratio=_as_float(js.get("max_torque_ratio"), "max_torque_ratio"),
                    min_limit_margin_rad=_as_float(
                        js.get("min_limit_margin_rad"), "min_limit_margin_rad"
                    ),
                )
            )

    closest_pair_raw = rep_raw.get("closest_link_pair")
    closest_pair: tuple[str, str] | None = None
    if closest_pair_raw is not None:
        pair_items = _as_list(closest_pair_raw, "closest_link_pair")
        if len(pair_items) == 2:
            closest_pair = (
                _as_str(pair_items[0], "pair[0]"),
                _as_str(pair_items[1], "pair[1]"),
            )

    passed_raw = data.get("passed")
    if not isinstance(passed_raw, bool):
        raise MotionPlanStoreError("expected bool for passed")
    report = MotionAnalysisReport(
        passed=passed_raw,
        status=cast(GateStatus, _as_str(data.get("status", "pass"), "status")),
        duration_s=_as_float(rep_raw.get("duration_s", trajectory.duration_s), "duration_s"),
        frame_count=_as_int(rep_raw.get("frame_count", len(points)), "frame_count"),
        sample_rate_hz=_as_float(
            rep_raw.get("sample_rate_hz", trajectory.sample_rate_hz), "sample_rate_hz"
        ),
        min_manipulability=_as_float(rep_raw.get("min_manipulability", 0.0), "min_manipulability"),
        max_condition_number=_as_float(
            rep_raw.get("max_condition_number", 1.0), "max_condition_number"
        ),
        worst_singularity_time_s=_as_float(
            rep_raw.get("worst_singularity_time_s", 0.0), "worst_singularity_time_s"
        ),
        min_clearance_m=_as_float(rep_raw.get("min_clearance_m", 0.1), "min_clearance_m"),
        closest_link_pair=closest_pair,
        peak_velocity_ratio=_as_float(
            rep_raw.get("peak_velocity_ratio", 0.0), "peak_velocity_ratio"
        ),
        peak_acceleration_ratio=_as_float(
            rep_raw.get("peak_acceleration_ratio", 0.0), "peak_acceleration_ratio"
        ),
        peak_jerk_ratio=_as_float(rep_raw.get("peak_jerk_ratio", 0.0), "peak_jerk_ratio"),
        peak_torque_ratio=_as_float(rep_raw.get("peak_torque_ratio", 0.0), "peak_torque_ratio"),
        joint_summaries=tuple(joint_summaries),
        gates=tuple(gates),
    )

    stages: list[StageDiagnostic] = []
    for st_obj in _as_list(diag_raw.get("stages", []), "stages"):
        st = _as_dict(st_obj, "stage")
        st_status = _as_str(st.get("status"), "stage.status")
        resolved_status: GateStatus | Literal["skipped"] = (
            "pass"
            if st_status == "pass"
            else "warn"
            if st_status == "warn"
            else "fail"
            if st_status == "fail"
            else "skipped"
        )
        stages.append(
            StageDiagnostic(
                stage=cast(PipelineStageName, _as_str(st.get("stage"), "stage.stage")),
                status=resolved_status,
                duration_ms=_as_float(st.get("duration_ms"), "stage.duration_ms"),
                summary=_as_str(st.get("summary"), "stage.summary"),
            )
        )

    phase_plane: list[PhasePlaneSample] = []
    for pp_obj in _as_list(diag_raw.get("phase_plane", []), "phase_plane"):
        pp = _as_dict(pp_obj, "phase_plane_sample")
        phase_plane.append(
            PhasePlaneSample(
                s=_as_float(pp.get("s"), "s"),
                s_dot_optimal=_as_float(pp.get("s_dot_optimal"), "s_dot_optimal"),
                s_dot_limit=_as_float(pp.get("s_dot_limit"), "s_dot_limit"),
                s_dot_baseline=_as_float(pp.get("s_dot_baseline"), "s_dot_baseline"),
            )
        )

    diagnostics = PlanningDiagnostics(
        planner_algorithm=_as_str(diag_raw.get("planner_algorithm", "direct_cspace"), "algorithm"),
        parameterizer=_as_str(diag_raw.get("parameterizer", "toppra"), "parameterizer"),
        seed=_as_int(diag_raw.get("seed", 42), "seed"),
        rrt_nodes_explored=_as_int(diag_raw.get("rrt_nodes_explored", 0), "rrt_nodes_explored"),
        raw_waypoint_count=_as_int(diag_raw.get("raw_waypoint_count", 0), "raw_waypoint_count"),
        smoothed_waypoint_count=_as_int(
            diag_raw.get("smoothed_waypoint_count", 0), "smoothed_waypoint_count"
        ),
        chomp_iterations=_as_int(diag_raw.get("chomp_iterations", 0), "chomp_iterations"),
        time_savings_pct=_as_float(diag_raw.get("time_savings_pct", 0.0), "time_savings_pct"),
        total_planning_ms=_as_float(diag_raw.get("total_planning_ms", 0.0), "total_planning_ms"),
        stages=tuple(stages),
        phase_plane=tuple(phase_plane),
    )

    snapshot = MotionPlanSnapshot(
        plan_id=_as_str(data.get("plan_id"), "plan_id"),
        robot_id=_as_str(data.get("robot_id"), "robot_id"),
        created_at_utc=_as_str(data.get("created_at_utc"), "created_at_utc"),
        seed=_as_int(data.get("seed"), "seed"),
        world_state_digest=_as_str(data.get("world_state_digest"), "world_state_digest"),
        trajectory=trajectory,
        report=report,
        diagnostics=diagnostics,
        signature_sha256=_as_str(data.get("signature_sha256"), "signature_sha256"),
    )
    if verify and not snapshot.verify_signature():
        raise MotionPlanStoreError(
            f"SHA-256 signature verification failed for plan {snapshot.plan_id!r}"
        )
    return snapshot


def list_saved_plans(
    *,
    plan_dir: Path | None = None,
    limit: int = 20,
) -> tuple[dict[str, object], ...]:
    """List verified locally persisted MotionPlanSnapshot summaries (newest first)."""
    root = plan_dir or default_plan_directory()
    if not root.is_dir():
        return ()
    candidates = sorted(
        (p for p in root.glob("*.json") if p.is_file()),
        key=lambda p: p.stat().st_mtime,
        reverse=True,
    )
    summaries: list[dict[str, object]] = []
    for path in candidates:
        if len(summaries) >= max(1, limit):
            break
        try:
            snap = load_plan_snapshot(path, verify=True)
        except MotionPlanStoreError:
            continue
        summaries.append(
            {
                "plan_id": snap.plan_id,
                "robot_id": snap.robot_id,
                "created_at_utc": snap.created_at_utc,
                "seed": snap.seed,
                "profile": snap.trajectory.profile,
                "duration_s": snap.trajectory.duration_s,
                "frame_count": len(snap.trajectory.points),
                "passed": snap.report.passed,
                "status": snap.report.status,
                "signature_sha256": snap.signature_sha256,
                "world_state_digest": snap.world_state_digest,
                "planner_algorithm": snap.diagnostics.planner_algorithm,
            }
        )
    return tuple(summaries)
