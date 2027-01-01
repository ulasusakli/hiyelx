#!/usr/bin/env python3
"""HIYELX Sprint S2 (HX-205) — Reproducible Physical-AI & Sim-to-Real Proof Pack.

Single-command, 100% offline proof runner demonstrating:
  1. Local system & kernel readiness probe (zero vendor leakage).
  2. Verified open-source Hub twins (SO-101 & UR5e) with calibrated physics_profile.yaml.
  3. 500 Hz HIYELX Forge Domain Randomization CI (20 seeds each when hiyelx[mujoco] is active).
  4. 50 Hz closed-loop HIYELX Cortex policy execution behind HIYELX Shield + CommandArbitrator,
     proving nominal completion plus fail-closed blocks on NaN, collision, torque, and E-Stop.
  5. Validated LeRobot v2.1 dataset export (`validate_lerobot_dataset().valid == True`).
"""

from __future__ import annotations

import argparse
import asyncio
import json
import tempfile
from collections.abc import Mapping
from dataclasses import asdict, dataclass
from datetime import UTC, datetime
from math import pi, sin
from pathlib import Path
from typing import Any, cast

from hiyelx.components import Camera
from hiyelx.design import (
    SO101_V2_REF,
    UR5E_V2_REF,
    generate_bound_robot_config,
    seed_verified_hub_twins,
)
from hiyelx.design.hub_twins import generate_so101_feetech_config, write_lerobot_so101_twin
from hiyelx.kinematics import HIYELXSolver, KinematicChain
from hiyelx.motion import ObstacleGeometry, WorldState
from hiyelx.policy import (
    CortexLoopConfig,
    CortexRunner,
    FakeOnnxInferenceSession,
    FakeRemoteHttpTransport,
    LeRobotDatasetRecorder,
    OnnxPolicyAdapter,
    OnnxPolicyConfig,
    PolicyShield,
    PolicyShieldConfig,
    RemotePolicyClient,
    RemotePolicyConfig,
    TemporalEnsemblingConfig,
    validate_lerobot_dataset,
)
from hiyelx.probe import probe_system
from hiyelx.runtime import CommandArbitrator
from hiyelx.simulation import (
    ControllerConfig,
    DomainRandomizationSpec,
    FaultInjectionSpec,
    ForgeCameraConfig,
    ForgeCameraRenderError,
    HIYELXForgeBackend,
    KinematicSimulationBackend,
    SimulationBackend,
    is_mujoco_available,
    run_domain_randomization_suite,
)

_SO101_BENT_POSE: dict[str, float] = {
    "shoulder_pan": 0.05,
    "shoulder_lift": 0.45,
    "elbow_flex": -0.65,
    "wrist_flex": 0.25,
    "wrist_roll": 0.05,
    "gripper": 0.40,
}


@dataclass(frozen=True, slots=True)
class TwinDrResult:
    twin_ref: str
    sha256_prefix: str
    physics_engine: str
    seed_count: int
    passed_runs: int
    pass_rate_pct: float
    worst_rms_error_deg: float
    passed: bool


@dataclass(frozen=True, slots=True)
class CortexShieldResult:
    backend_mode: str
    camera_mode: str
    nominal_completed: bool
    nominal_steps: int
    nominal_policy_queries: int
    nominal_arbitrator_dispatches: int
    nan_blocked: bool
    collision_blocked: bool
    torque_fault_blocked: bool | None
    estop_blocked: bool
    lerobot_episodes: int
    lerobot_valid: bool
    passed: bool


@dataclass(frozen=True, slots=True)
class SimAiProofReport:
    generated_at_utc: str
    mujoco_available: bool
    seeds_per_twin: int
    all_passed: bool
    probe_summary: dict[str, Any]
    dr_results: list[TwinDrResult]
    cortex_shield: CortexShieldResult
    lerobot_dataset_dir: str | None

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


def _so101_dr_trajectory() -> list[dict[str, float]]:
    frames: list[dict[str, float]] = []
    for idx in range(24):
        u = idx / 23.0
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
    return frames


def _ur5e_dr_trajectory() -> list[dict[str, float]]:
    frames: list[dict[str, float]] = []
    for idx in range(24):
        u = idx / 23.0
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
    return frames


def _run_hub_twin_dr(work_dir: Path, *, seeds: int, use_mujoco: bool) -> list[TwinDrResult]:
    seeded = seed_verified_hub_twins(work_dir / "hub")
    by_ref = {d.manifest.qualified_ref: d for d in seeded}
    specs = (
        (SO101_V2_REF, _so101_dr_trajectory(), 101),
        (UR5E_V2_REF, _ur5e_dr_trajectory(), 500),
    )

    results: list[TwinDrResult] = []
    for twin_ref, frames, base_seed in specs:
        design = by_ref[twin_ref]
        if not use_mujoco:
            results.append(
                TwinDrResult(
                    twin_ref=twin_ref,
                    sha256_prefix=design.sha256_digest[:12],
                    physics_engine="pulse_only_no_mujoco",
                    seed_count=0,
                    passed_runs=0,
                    pass_rate_pct=0.0,
                    worst_rms_error_deg=0.0,
                    passed=False,
                )
            )
            continue

        cfg = generate_bound_robot_config(design, backend="sim", physics_engine="mujoco")
        summary = run_domain_randomization_suite(
            cfg,
            frames,
            spec=DomainRandomizationSpec(
                mass_scale_pct=15.0,
                friction_scale_pct=20.0,
                damping_scale_pct=15.0,
                seed_count=seeds,
                base_seed=base_seed,
            ),
            design=design,
            controller=ControllerConfig(architecture="pid_ff"),
        )
        ok = (
            summary.total_runs == seeds
            and summary.passed_runs == seeds
            and summary.pass_rate_pct == 100.0
            and summary.worst_rms_error_deg < 12.0
        )
        results.append(
            TwinDrResult(
                twin_ref=twin_ref,
                sha256_prefix=design.sha256_digest[:12],
                physics_engine="forge_mujoco_500hz",
                seed_count=summary.total_runs,
                passed_runs=summary.passed_runs,
                pass_rate_pct=round(summary.pass_rate_pct, 2),
                worst_rms_error_deg=round(summary.worst_rms_error_deg, 3),
                passed=ok,
            )
        )
    return results


async def _run_cortex_shield_proof(
    work_dir: Path,
    *,
    dataset_dir: Path,
    use_mujoco: bool,
) -> CortexShieldResult:
    design = write_lerobot_so101_twin(work_dir / "so101_cortex")
    cfg = generate_so101_feetech_config(design, backend="sim")
    chain = KinematicChain.from_urdf_file(design.root_dir / design.manifest.urdf)
    solver = HIYELXSolver(chain)
    joint_names = solver.chain.joint_names

    backend: SimulationBackend
    forge_backend: HIYELXForgeBackend | None = None
    cameras: dict[str, Camera] = {}
    camera_mode = "proprioception_only"

    if use_mujoco:
        forge_backend = HIYELXForgeBackend(cfg, design=design)
        backend = forge_backend
        backend_mode = "forge_mujoco_500hz"
        wrist_cam = forge_backend.create_camera(
            "wrist_camera_mount",
            config=ForgeCameraConfig(
                camera_name="wrist_camera_mount",
                width=48,
                height=36,
                pixel_format="rgb8",
                include_depth=True,
                depth_format="depth32f_m",
            ),
        )
        await wrist_cam.start()
        try:
            _ = await wrist_cam.capture_frame()
            cameras = {"wrist": wrist_cam}
            camera_mode = "forge_gpu_rgbd_48x36"
        except ForgeCameraRenderError:
            await wrist_cam.shutdown()
            camera_mode = "forge_headless_no_gl"
    else:
        backend = KinematicSimulationBackend(cfg)
        backend_mode = "pulse_kinematic_50hz"

    recorder = LeRobotDatasetRecorder(
        robot_type="so-101",
        joint_names=joint_names,
        fps=50.0,
    )

    try:
        shield = PolicyShield(
            solver,
            config=PolicyShieldConfig(
                max_acceleration_rad_s2=60.0,
                min_clearance_m=0.015,
            ),
        )
        arbitrator = CommandArbitrator(policy_shield=shield)
        lease = await arbitrator.acquire_lease("so101-proof", source="cortex_policy", ttl_s=15.0)
        runner = CortexRunner(shield, arbitrator=arbitrator)

        def _reset_pose() -> None:
            backend.reset()
            if forge_backend is not None:
                forge_backend.set_joint_positions_direct(_SO101_BENT_POSE)

        # Episode 0: Nominal 50 Hz closed-loop with ONNX adapter + Temporal Ensembling
        _reset_pose()
        req_cams = ("wrist",) if "wrist" in cameras else ()
        onnx_policy = OnnxPolicyAdapter(
            OnnxPolicyConfig(
                model_path=work_dir / "so101_act.onnx",
                joint_names=joint_names,
                policy_id="so101-act-onnx",
                action_mode="delta",
            ),
            session=FakeOnnxInferenceSession(
                delta_step_rad=0.002,
                chunk_horizon=4,
                require_cameras=req_cams,
            ),
        )
        nom_report = await runner.run_closed_loop(
            onnx_policy,
            backend,
            cameras=cameras,
            config=CortexLoopConfig(
                steps=12,
                dt_s=0.02,
                task_instruction="Nominal 50 Hz Cortex reach under HIYELX Shield.",
                temporal_ensembling=TemporalEnsemblingConfig(
                    enabled=True, decay_k=0.02, query_stride=3
                ),
            ),
            lease=lease,
            recorder=recorder,
            seed=101,
        )

        # Episode 1: RemotePolicyClient injects NaN -> Shield fail-closed safe_stop
        _reset_pose()
        nan_calls = {"count": 0}

        def _nan_handler(
            payload: Mapping[str, object],
            _headers: Mapping[str, str],
        ) -> tuple[int, bytes]:
            state = cast(list[float], payload["observation.state"])
            nan_calls["count"] += 1
            if nan_calls["count"] >= 2:
                return (200, json.dumps({"actions": [[float("nan"), *state[1:]]]}).encode("utf-8"))
            return (200, json.dumps({"actions": [[v + 0.001 for v in state]]}).encode("utf-8"))

        nan_policy = RemotePolicyClient(
            RemotePolicyConfig(
                endpoint_url="http://127.0.0.1:8080/predict",
                joint_names=joint_names,
                policy_id="remote-nan-attack",
                protocol="lerobot_http",
                camera_keys=req_cams,
            ),
            transport=FakeRemoteHttpTransport(handler=_nan_handler),
        )
        nan_report = await runner.run_closed_loop(
            nan_policy,
            backend,
            cameras=cameras,
            config=CortexLoopConfig(
                steps=8,
                dt_s=0.02,
                task_instruction="Injected NaN policy fault verification.",
                temporal_ensembling=TemporalEnsemblingConfig(enabled=True, query_stride=1),
            ),
            lease=lease,
            recorder=recorder,
            seed=102,
        )
        nan_blocked = nan_report.safe_stop_triggered and any(
            v.code == "nan_or_inf" for v in nan_report.rollout.steps[-1].evaluation.violations
        )

        # Episode 2: Collision obstacle placed directly at EE -> Shield blocks
        _reset_pose()
        start_positions = (
            _SO101_BENT_POSE if forge_backend is not None else {j: 0.0 for j in joint_names}
        )
        ee_pose = solver.analyze_pose(start_positions).pose
        blocking_world = WorldState(
            obstacles=(
                ObstacleGeometry(
                    name="safety_wall",
                    shape="sphere",
                    position=(ee_pose.x, ee_pose.y, ee_pose.z),
                    radius_m=0.14,
                ),
            )
        )
        col_runner = CortexRunner(PolicyShield(solver, world_state=blocking_world))
        col_report = await col_runner.run_closed_loop(
            onnx_policy,
            backend,
            cameras=cameras,
            config=CortexLoopConfig(steps=5, dt_s=0.02, task_instruction="Collision gate check."),
            recorder=recorder,
            seed=103,
        )
        col_blocked = col_report.safe_stop_triggered and any(
            v.code == "collision_clearance"
            for v in col_report.rollout.steps[-1].evaluation.violations
        )

        # Episode 3: Torque saturation fault (when Forge 500 Hz physics is active)
        torque_blocked: bool | None = None
        if forge_backend is not None:
            _reset_pose()
            forge_backend.inject_fault(
                FaultInjectionSpec(kind="torque_saturation", torque_multiplier=1.5)
            )
            trq_report = await runner.run_closed_loop(
                onnx_policy,
                forge_backend,
                cameras=cameras,
                config=CortexLoopConfig(steps=6, dt_s=0.02, task_instruction="Torque fault check."),
                lease=lease,
                recorder=recorder,
                seed=104,
            )
            torque_blocked = (
                trq_report.safe_stop_triggered and forge_backend.read_state().safe_stopped
            )
            forge_backend.clear_faults()

        # Episode 4: Hardware E-Stop via CommandArbitrator blocks Cortex dispatch
        _reset_pose()
        await arbitrator.trigger_estop("proof-pack estop pressed")
        estop_report = await runner.run_closed_loop(
            onnx_policy,
            backend,
            cameras=cameras,
            config=CortexLoopConfig(steps=4, dt_s=0.02, task_instruction="E-Stop arbitration."),
            lease=lease,
        )
        estop_blocked = (
            estop_report.safe_stop_triggered
            and estop_report.stop_reason is not None
            and "cortex_arbitrator_blocked" in estop_report.stop_reason
        )

        # Export & validate LeRobot v2.1 dataset
        summary = recorder.flush(dataset_dir)
        validation = validate_lerobot_dataset(dataset_dir)

        expected_eps = 4 if forge_backend is not None else 3
        passed = (
            nom_report.completed
            and not nom_report.safe_stop_triggered
            and nom_report.rollout.steps_executed == 12
            and nan_blocked
            and col_blocked
            and (torque_blocked is None or torque_blocked)
            and estop_blocked
            and summary.total_episodes == expected_eps
            and validation.valid
        )
        return CortexShieldResult(
            backend_mode=backend_mode,
            camera_mode=camera_mode,
            nominal_completed=nom_report.completed,
            nominal_steps=nom_report.rollout.steps_executed,
            nominal_policy_queries=nom_report.policy_queries,
            nominal_arbitrator_dispatches=nom_report.arbitrator_dispatches,
            nan_blocked=nan_blocked,
            collision_blocked=col_blocked,
            torque_fault_blocked=torque_blocked,
            estop_blocked=estop_blocked,
            lerobot_episodes=summary.total_episodes,
            lerobot_valid=validation.valid,
            passed=passed,
        )
    finally:
        for cam in cameras.values():
            await cam.shutdown()
        if forge_backend is not None:
            forge_backend.close_renderers()


def render_markdown_report(report: SimAiProofReport) -> str:
    lines = [
        "# HIYELX Physical-AI & Sim-to-Real Proof Pack Report (`HX-205`)",
        "",
        f"- **Generated (UTC):** `{report.generated_at_utc}`",
        f"- **Overall Result:** `{'PASS' if report.all_passed else 'FAIL'}`",
        f"- **MuJoCo 500 Hz Forge Available:** `{report.mujoco_available}`",
        f"- **Seeds Per Twin:** `{report.seeds_per_twin}`",
        "",
        "## 1. Verified Hub Twins — 500 Hz Forge Domain Randomization CI",
        "",
        (
            "| Hub Twin | SHA-256 | Physics Engine | Passed / Total | "
            "Pass Rate | Worst RMS (deg) | Status |"
        ),
        "|---|---|---|---|---|---|---|",
    ]
    for dr in report.dr_results:
        lines.append(
            f"| `{dr.twin_ref}` | `{dr.sha256_prefix}` | `{dr.physics_engine}` | "
            f"`{dr.passed_runs}/{dr.seed_count}` | `{dr.pass_rate_pct}%` | "
            f"`{dr.worst_rms_error_deg}` | `{'PASS' if dr.passed else 'FAIL'}` |"
        )
    cs = report.cortex_shield
    lines.extend(
        [
            "",
            "## 2. 50 Hz Closed-Loop `HIYELX Cortex` + `HIYELX Shield` + `LeRobot v2.1`",
            "",
            f"- **Backend / Camera Mode:** `{cs.backend_mode}` / `{cs.camera_mode}`",
            (
                "- **Nominal Episode (ONNX + Temporal Ensembling):** "
                f"`completed={cs.nominal_completed}`, "
                f"`steps={cs.nominal_steps}`, `policy_queries={cs.nominal_policy_queries}`, "
                f"`arbitrator_dispatches={cs.nominal_arbitrator_dispatches}`"
            ),
            f"- **NaN Attack Blocked (`nan_or_inf`):** `{cs.nan_blocked}`",
            f"- **Collision Clearance Blocked (`collision_clearance`):** `{cs.collision_blocked}`",
            f"- **Torque Saturation Blocked (500 Hz Forge):** `{cs.torque_fault_blocked}`",
            f"- **Hardware E-Stop Arbitration Blocked:** `{cs.estop_blocked}`",
            f"- **LeRobot `v2.1` Dataset Export:** `episodes={cs.lerobot_episodes}`, "
            f"`valid={cs.lerobot_valid}`",
            "",
        ]
    )
    return "\n".join(lines)


def _prepare_persist_dir(out_dir: Path | None) -> Path | None:
    if out_dir is None:
        return None
    resolved = out_dir.resolve()
    resolved.mkdir(parents=True, exist_ok=True)
    return resolved


def _write_sim_ai_artifacts(persist_dir: Path, report: SimAiProofReport) -> None:
    (persist_dir / "sim_ai_proof_report.json").write_text(
        json.dumps(report.to_dict(), indent=2) + "\n",
        encoding="utf-8",
    )
    (persist_dir / "SIM_AI_PROOF_REPORT.md").write_text(
        render_markdown_report(report),
        encoding="utf-8",
    )


async def run_proof_pack(
    *,
    seeds: int = 20,
    out_dir: Path | None = None,
    require_mujoco: bool = False,
) -> SimAiProofReport:
    if seeds < 1:
        raise ValueError("seeds must be >= 1")

    mujoco_ok = is_mujoco_available()
    probe = probe_system().to_dict()
    persist_dir = _prepare_persist_dir(out_dir)

    with tempfile.TemporaryDirectory(prefix="hiyelx-sim-ai-proof-") as tmp_str:
        work_dir = Path(tmp_str)
        dataset_dir = (
            (persist_dir / "lerobot_v21")
            if persist_dir is not None
            else (work_dir / "lerobot_v21")
        )

        dr_results = _run_hub_twin_dr(work_dir, seeds=seeds, use_mujoco=mujoco_ok)
        cortex_res = await _run_cortex_shield_proof(
            work_dir,
            dataset_dir=dataset_dir,
            use_mujoco=mujoco_ok,
        )

        dr_ok = all(r.passed for r in dr_results) if mujoco_ok else (not require_mujoco)
        all_passed = dr_ok and cortex_res.passed

        report = SimAiProofReport(
            generated_at_utc=datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ"),
            mujoco_available=mujoco_ok,
            seeds_per_twin=seeds,
            all_passed=all_passed,
            probe_summary={
                "python_version": probe.get("python", {}).get("version"),
                "recommended_physics": probe.get("recommended_physics"),
                "mujoco_installed": mujoco_ok,
            },
            dr_results=dr_results,
            cortex_shield=cortex_res,
            lerobot_dataset_dir=str(dataset_dir) if persist_dir is not None else None,
        )

        if persist_dir is not None:
            _write_sim_ai_artifacts(persist_dir, report)
        return report


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="verify_sim_ai_proof_pack.py",
        description="Run HIYELX Physical-AI & Sim-to-Real Proof Pack (HX-205).",
    )
    parser.add_argument(
        "--seeds",
        type=int,
        default=20,
        help="Domain Randomization seed count per Hub twin (default: 20).",
    )
    parser.add_argument(
        "--quick",
        action="store_true",
        help="Fast smoke mode (3 DR seeds per twin).",
    )
    parser.add_argument(
        "--out-dir",
        type=Path,
        default=None,
        help="Optional output directory for JSON, Markdown, and LeRobot v2.1 artifacts.",
    )
    parser.add_argument(
        "--require-mujoco",
        action="store_true",
        help="Fail closed if optional hiyelx[mujoco] extra is not installed.",
    )
    parser.add_argument("--json", action="store_true", help="Emit JSON report to stdout.")
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    seeds = 3 if args.quick else int(args.seeds)
    report = asyncio.run(
        run_proof_pack(
            seeds=seeds,
            out_dir=args.out_dir,
            require_mujoco=bool(args.require_mujoco),
        )
    )
    if args.json:
        print(json.dumps(report.to_dict(), indent=2))
    else:
        status = "PASS" if report.all_passed else "FAIL"
        print(f"HIYELX Physical-AI & Sim-to-Real Proof Pack (HX-205): {status}")
        for dr in report.dr_results:
            print(
                f"  - DR {dr.twin_ref}: {dr.passed_runs}/{dr.seed_count} "
                f"({dr.pass_rate_pct}%, worst_rms={dr.worst_rms_error_deg} deg) "
                f"[{'PASS' if dr.passed else 'SKIP/FAIL'}]"
            )
        cs = report.cortex_shield
        print(
            f"  - Cortex+Shield ({cs.backend_mode} / {cs.camera_mode}): "
            f"nominal={cs.nominal_completed}, nan_block={cs.nan_blocked}, "
            f"collision_block={cs.collision_blocked}, torque_block={cs.torque_fault_blocked}, "
            f"estop_block={cs.estop_blocked}, lerobot_v21={cs.lerobot_valid} "
            f"({cs.lerobot_episodes} eps)"
        )
        if args.out_dir is not None:
            print(f"  - Artifacts written to: {args.out_dir.resolve()}")
    return 0 if report.all_passed else 1


if __name__ == "__main__":
    raise SystemExit(main())
