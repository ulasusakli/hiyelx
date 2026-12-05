"""Unit & integration tests for HIYELX PolicyShield, PolicyRunner, LeRobot v2.1
runtime data pipeline, CLI commands, and StudioHost ``/api/v1/policy/shield`` RPC.
"""

from __future__ import annotations

import asyncio
import json
from pathlib import Path
from typing import Any, cast

import pytest

from hiyelx.cli import main
from hiyelx.config.v2.loader import load_robot_config
from hiyelx.core import ComponentRegistry
from hiyelx.kinematics import HIYELXSolver
from hiyelx.motion import ObstacleGeometry, WorldState
from hiyelx.policy import (
    LEROBOT_CODEBASE_VERSION,
    LeRobotDatasetRecorder,
    PolicyActionChunk,
    PolicyObservation,
    PolicyRunner,
    PolicyShield,
    PolicyShieldConfig,
    build_policy_shield_probe,
    validate_lerobot_dataset,
)
from hiyelx.presets.sim import register_sim_presets
from hiyelx.project import init_robot_project
from hiyelx.runtime import (
    RuntimeEvent,
    RuntimeEventOperation,
    RuntimeManager,
    RuntimeManagerState,
)
from hiyelx.simulation import (
    KinematicSimulationBackend,
    is_mujoco_available,
)
from hiyelx.simulation.forge import HIYELXForgeBackend
from hiyelx.studio.host import StudioHost

requires_mujoco = pytest.mark.skipif(
    not is_mujoco_available(),
    reason="optional hiyelx[mujoco] extra is not installed",
)


class _SmoothTestPolicy:
    def __init__(self, policy_id: str = "smooth-test-policy", delta: float = 0.003) -> None:
        self._policy_id = policy_id
        self._delta = delta

    @property
    def policy_id(self) -> str:
        return self._policy_id

    def predict(self, observation: PolicyObservation) -> PolicyActionChunk:
        target = tuple(
            pos + (self._delta if idx % 2 == 0 else -self._delta * 0.5)
            for idx, pos in enumerate(observation.joint_positions_rad)
        )
        return PolicyActionChunk(
            joint_names=observation.joint_names,
            actions_rad=(target,),
            dt_s=0.02,
            policy_id=self._policy_id,
            timestamp_s=observation.timestamp_s,
        )


class _RogueNanPolicy:
    def __init__(self, fail_on_step: int = 2) -> None:
        self._fail_on_step = fail_on_step
        self._calls = 0

    @property
    def policy_id(self) -> str:
        return "rogue-nan-policy"

    def predict(self, observation: PolicyObservation) -> PolicyActionChunk:
        step = self._calls
        self._calls += 1
        vals = list(observation.joint_positions_rad)
        if step >= self._fail_on_step:
            vals[0] = float("nan")
        else:
            vals[0] += 0.003
        return PolicyActionChunk(
            joint_names=observation.joint_names,
            actions_rad=(tuple(vals),),
            dt_s=0.02,
            policy_id=self.policy_id,
            step_index=step,
            timestamp_s=observation.timestamp_s,
        )


def _create_temp_assets(root: Path) -> Path:
    assets_dir = root / "studio_assets"
    assets_dir.mkdir(parents=True, exist_ok=True)
    (assets_dir / "index.html").write_text("<html><body>studio</body></html>", encoding="utf-8")
    return assets_dir


async def _post_policy_shield(
    host: StudioHost,
    payload: dict[str, object],
    *,
    include_capability: bool = True,
) -> tuple[int, dict[str, Any]]:
    host_ip, port = host.address
    capability = host.launch_url.split("#capability=", 1)[1]
    body_bytes = json.dumps(payload).encode("utf-8")
    reader, writer = await asyncio.open_connection(host_ip, port)
    try:
        headers = [
            "POST /api/v1/policy/shield HTTP/1.1",
            f"Host: {host_ip}:{port}",
            "Content-Type: application/json",
            f"Content-Length: {len(body_bytes)}",
            "Connection: close",
        ]
        if include_capability:
            headers.insert(2, f"X-Hiyelx-Studio-Capability: {capability}")
        writer.write(("\r\n".join(headers) + "\r\n\r\n").encode("utf-8") + body_bytes)
        await writer.drain()
        raw = await reader.read()
    finally:
        writer.close()
        await writer.wait_closed()

    header_block, _, body_block = raw.partition(b"\r\n\r\n")
    status_line = header_block.decode("utf-8", errors="replace").splitlines()[0]
    status_code = int(status_line.split(" ", 2)[1])
    doc = cast(dict[str, Any], json.loads(body_block.decode("utf-8")))
    return status_code, doc


def test_policy_shield_verdicts_allow_clip_and_fail_closed_safe_stop(tmp_path: Path) -> None:
    project = init_robot_project(
        tmp_path / "shield-arm",
        project_name="Shield Arm",
        template="6-dof-arm",
        physics_engine="kinematic",
    )
    solver = HIYELXSolver.from_project(project.config_path)

    # 1. Nominal -> ALLOW
    obs_nom, chunk_nom, ws_nom = build_policy_shield_probe(solver, "nominal")
    shield = PolicyShield(solver, world_state=ws_nom)
    res_nom = shield.evaluate(chunk_nom, obs_nom)
    assert res_nom.verdict == "allow"
    assert res_nom.passed is True
    assert res_nom.safe_action_rad is not None
    assert res_nom.violations == ()

    # 2. Soft limit & velocity overshoot -> CLIPPED deterministically
    obs_clip, chunk_clip, ws_clip = build_policy_shield_probe(solver, "limit_clip")
    res_clip = shield.evaluate(chunk_clip, obs_clip, world_state=ws_clip)
    assert res_clip.verdict == "clipped"
    assert res_clip.passed is True
    assert res_clip.safe_action_rad is not None
    assert solver.chain.joints[0].name in res_clip.clipped_joints
    assert solver.chain.joints[0].limit.contains(res_clip.safe_action_rad[0])

    # 3. Consecutive clip escalation -> SAFE-STOP
    strict_clip_shield = PolicyShield(
        solver,
        config=PolicyShieldConfig(max_consecutive_clips=2),
    )
    assert strict_clip_shield.evaluate(chunk_clip, obs_clip).verdict == "clipped"
    assert strict_clip_shield.evaluate(chunk_clip, obs_clip).verdict == "clipped"
    escalated = strict_clip_shield.evaluate(chunk_clip, obs_clip)
    assert escalated.verdict == "safe_stop"
    assert escalated.safe_action_rad is None
    assert any(v.code == "consecutive_clip_limit" for v in escalated.violations)

    # 4. Clip disabled -> soft violation fails closed immediately
    no_clip_shield = PolicyShield(
        solver,
        config=PolicyShieldConfig(clip_soft_violations=False),
    )
    res_no_clip = no_clip_shield.evaluate(chunk_clip, obs_clip)
    assert res_no_clip.verdict == "safe_stop"
    assert any(v.code == "joint_limit" for v in res_no_clip.violations)

    # 5. Collision clearance breach -> SAFE-STOP
    obs_col, chunk_col, ws_col = build_policy_shield_probe(solver, "collision_block")
    res_col = shield.evaluate(chunk_col, obs_col, world_state=ws_col)
    assert res_col.verdict == "safe_stop"
    assert res_col.safe_action_rad is None
    assert any(v.code == "collision_clearance" for v in res_col.violations)

    # 6. Measured torque spike -> SAFE-STOP
    obs_trq, chunk_trq, _ = build_policy_shield_probe(solver, "torque_spike")
    res_trq = shield.evaluate(chunk_trq, obs_trq)
    assert res_trq.verdict == "safe_stop"
    assert any(v.code == "torque_limit" for v in res_trq.violations)

    # 7. NaN attack -> SAFE-STOP
    obs_nan, chunk_nan, _ = build_policy_shield_probe(solver, "nan_attack")
    res_nan = shield.evaluate(chunk_nan, obs_nan)
    assert res_nan.verdict == "safe_stop"
    assert any(v.code == "nan_or_inf" for v in res_nan.violations)

    # 8. Empty chunk & joint mismatch -> SAFE-STOP
    empty_chunk = PolicyActionChunk(joint_names=solver.chain.joint_names, actions_rad=())
    res_empty = shield.evaluate(empty_chunk, obs_nom)
    assert res_empty.verdict == "safe_stop"
    assert any(v.code == "chunk_empty" for v in res_empty.violations)

    bad_names_chunk = PolicyActionChunk(
        joint_names=("wrong_joint",),
        actions_rad=((0.0,),),
    )
    res_bad = shield.evaluate(bad_names_chunk, obs_nom)
    assert res_bad.verdict == "safe_stop"
    assert any(v.code == "joint_mismatch" for v in res_bad.violations)


def test_policy_runner_and_lerobot_v21_export_and_validation(tmp_path: Path) -> None:
    project = init_robot_project(
        tmp_path / "runner-arm",
        project_name="Runner Arm",
        template="4-dof-arm",
        physics_engine="kinematic",
    )
    config = load_robot_config(project.config_path)
    solver = HIYELXSolver.from_project(project.config_path)
    shield = PolicyShield(solver)
    runner = PolicyRunner(shield)

    # Run nominal policy on KinematicSimulationBackend (HIYELX Pulse)
    backend_ok = KinematicSimulationBackend(config)
    rep_ok = runner.run_on_backend(
        _SmoothTestPolicy(),
        backend_ok,
        steps=10,
        task_instruction="Move arm smoothly along nominal trajectory.",
    )
    assert rep_ok.completed is True
    assert rep_ok.safe_stop_triggered is False
    assert rep_ok.steps_executed == 10
    assert rep_ok.allow_count == 10

    # Run rogue NaN policy -> triggers fail-closed backend.safe_stop()
    backend_rogue = KinematicSimulationBackend(config)
    rep_rogue = runner.run_on_backend(
        _RogueNanPolicy(fail_on_step=3),
        backend_rogue,
        steps=10,
        task_instruction="Detect non-finite policy fault and safe_stop.",
    )
    assert rep_rogue.completed is False
    assert rep_rogue.safe_stop_triggered is True
    assert rep_rogue.steps_executed == 4
    assert backend_rogue.read_state().safe_stopped is True

    # Record both episodes into LeRobot v2.1 dataset
    recorder = LeRobotDatasetRecorder(
        robot_type=config.robot.id,
        joint_names=solver.chain.joint_names,
        fps=50.0,
    )
    recorder.record_policy_rollout(rep_ok)
    recorder.record_policy_rollout(rep_rogue)
    out_dir = tmp_path / "lerobot_ds"
    export_summary = recorder.flush(out_dir)

    assert export_summary.codebase_version == LEROBOT_CODEBASE_VERSION
    assert export_summary.total_episodes == 2
    assert export_summary.total_frames == 14
    assert export_summary.success_episodes == 1
    assert export_summary.edge_case_episodes == 1
    assert (out_dir / "meta" / "info.json").is_file()
    assert (out_dir / "meta" / "tasks.jsonl").is_file()
    assert (out_dir / "meta" / "episodes.jsonl").is_file()
    assert (out_dir / "meta" / "stats.json").is_file()
    assert (out_dir / "data" / "chunk-000" / "episode_000000.jsonl").is_file()
    assert (out_dir / "data" / "chunk-000" / "episode_000001.jsonl").is_file()

    # Validate dataset passes cleanly
    val_ok = validate_lerobot_dataset(out_dir)
    assert val_ok.valid is True
    assert val_ok.total_episodes == 2
    assert val_ok.total_frames == 14
    assert val_ok.errors == ()

    # Fail-closed validation: corrupt episode file -> valid=False
    (out_dir / "data" / "chunk-000" / "episode_000001.jsonl").unlink()
    val_bad = validate_lerobot_dataset(out_dir)
    assert val_bad.valid is False
    assert any("missing episode data file" in err for err in val_bad.errors)


@requires_mujoco
def test_policy_runner_hal_parity_on_hiyelx_forge_backend(tmp_path: Path) -> None:
    project = init_robot_project(
        tmp_path / "forge-policy-arm",
        project_name="Forge Policy Arm",
        template="6-dof-arm",
        physics_engine="mujoco",
    )
    config = load_robot_config(project.config_path)
    solver = HIYELXSolver.from_project(project.config_path)
    backend = HIYELXForgeBackend(config, kinematic_chain=solver.chain)
    obs_ready, _, _ = build_policy_shield_probe(solver, "nominal")
    backend.set_joint_positions_direct(
        dict(zip(obs_ready.joint_names, obs_ready.joint_positions_rad, strict=True))
    )
    runner = PolicyRunner(PolicyShield(solver))

    report = runner.run_on_backend(_SmoothTestPolicy(delta=0.003), backend, steps=8)
    assert report.completed is True
    assert report.safe_stop_triggered is False
    assert report.steps_executed == 8


@pytest.mark.asyncio
async def test_policy_runner_on_live_runtime_manager_calls_safe_stop(tmp_path: Path) -> None:
    project = init_robot_project(
        tmp_path / "rt-policy-arm",
        project_name="Runtime Policy Arm",
        template="4-dof-arm",
        physics_engine="kinematic",
    )
    config = load_robot_config(project.config_path)
    solver = HIYELXSolver.from_project(project.config_path)
    registry = ComponentRegistry()
    register_sim_presets(registry)

    class _ListSink:
        def __init__(self) -> None:
            self.events: list[RuntimeEvent] = []

        def record(self, event: RuntimeEvent) -> None:
            self.events.append(event)

    sink = _ListSink()
    manager = RuntimeManager(config, registry, event_sink=sink)
    await manager.start()
    try:
        runner = PolicyRunner(PolicyShield(solver))
        ok_report = await runner.run_on_runtime(_SmoothTestPolicy(delta=0.003), manager, steps=5)
        assert ok_report.completed is True
        assert manager.state is RuntimeManagerState.RUNNING
        assert not any(ev.operation is RuntimeEventOperation.SAFE_STOP for ev in sink.events)

        rogue_report = await runner.run_on_runtime(
            _RogueNanPolicy(fail_on_step=1),
            manager,
            steps=5,
        )
        assert rogue_report.completed is False
        assert rogue_report.safe_stop_triggered is True
        assert any(ev.operation is RuntimeEventOperation.SAFE_STOP for ev in sink.events)
    finally:
        await manager.shutdown()


def test_cli_policy_test_and_dataset_validate(
    tmp_path: Path,
    capsys: pytest.CaptureFixture[str],
) -> None:
    project = init_robot_project(
        tmp_path / "cli-policy-arm",
        project_name="CLI Policy Arm",
        template="6-dof-arm",
        physics_engine="kinematic",
    )

    for scenario, expected in (
        ("nominal", "allow"),
        ("limit_clip", "clipped"),
        ("collision_block", "safe_stop"),
        ("torque_spike", "safe_stop"),
        ("nan_attack", "safe_stop"),
    ):
        code = main(["policy", "test", str(project.root), "--scenario", scenario, "--json"])
        out = capsys.readouterr().out
        assert code == 0
        doc = json.loads(out)
        assert doc["audit_passed"] is True
        assert doc["evaluation"]["verdict"] == expected

    # Invalid dataset directory fails closed
    bad_dir = tmp_path / "empty_ds"
    bad_dir.mkdir()
    code_bad = main(["dataset", "validate", str(bad_dir), "--json"])
    doc_bad = json.loads(capsys.readouterr().out)
    assert code_bad == 1
    assert doc_bad["valid"] is False

    # End-to-end verify --lerobot-out + dataset validate when MuJoCo is available
    if is_mujoco_available():
        lr_dir = tmp_path / "ci_lerobot"
        code_v = main(
            [
                "verify",
                str(project.root),
                "--seeds",
                "2",
                "--lerobot-out",
                str(lr_dir),
                "--json",
            ]
        )
        v_doc = json.loads(capsys.readouterr().out)
        assert code_v == 0
        assert v_doc["lerobot_dataset"]["codebase_version"] == LEROBOT_CODEBASE_VERSION
        assert v_doc["lerobot_dataset"]["total_episodes"] == 2

        code_val = main(["dataset", "validate", str(lr_dir), "--json"])
        val_doc = json.loads(capsys.readouterr().out)
        assert code_val == 0
        assert val_doc["valid"] is True
        assert val_doc["total_episodes"] == 2


@pytest.mark.asyncio
async def test_studio_host_policy_shield_rpc_auth_and_evaluations(tmp_path: Path) -> None:
    project = init_robot_project(
        tmp_path / "rpc-policy-arm",
        project_name="RPC Policy Arm",
        template="6-dof-arm",
        physics_engine="kinematic",
    )
    robot_yaml = project.config_path.read_text(encoding="utf-8")

    host = StudioHost(_create_temp_assets(tmp_path))
    await host.start()
    try:
        # 1. Missing capability token -> 403
        unauth_status, _ = await _post_policy_shield(
            host,
            {"mode": "probe", "scenario": "nominal", "robot_yaml": robot_yaml},
            include_capability=False,
        )
        assert unauth_status == 403

        # 2. Deterministic probe scenarios
        for scenario, expected in (
            ("nominal", "allow"),
            ("limit_clip", "clipped"),
            ("collision_block", "safe_stop"),
            ("torque_spike", "safe_stop"),
            ("nan_attack", "safe_stop"),
        ):
            status, doc = await _post_policy_shield(
                host,
                {"mode": "probe", "scenario": scenario, "robot_yaml": robot_yaml},
            )
            assert status == 200
            assert doc["schema_version"] == "1"
            assert doc["evaluation"]["verdict"] == expected

        # 3. Custom live evaluation mode with WorldState obstacle collision
        solver_rpc = HIYELXSolver.from_project(project.config_path)
        obs_probe, _, _ = build_policy_shield_probe(solver_rpc, "nominal")
        ee_pose = solver_rpc.solve_fk(
            dict(zip(obs_probe.joint_names, obs_probe.joint_positions_rad, strict=True))
        )
        status_custom, doc_custom = await _post_policy_shield(
            host,
            {
                "mode": "evaluate",
                "robot_yaml": robot_yaml,
                "current_positions": list(obs_probe.joint_positions_rad),
                "actions_rad": [list(obs_probe.joint_positions_rad)],
                "obstacles": [
                    {
                        "name": "ee_barrier",
                        "shape": "sphere",
                        "position": [ee_pose.x, ee_pose.y, ee_pose.z],
                        "radius_m": 0.12,
                    }
                ],
            },
        )
        assert status_custom == 200
        assert doc_custom["evaluation"]["verdict"] == "safe_stop"
        assert any(
            v["code"] == "collision_clearance"
            for v in cast(list[dict[str, Any]], doc_custom["evaluation"]["violations"])
        )
    finally:
        await host.close()


def test_world_state_obstacle_attached_geometry_in_shield(tmp_path: Path) -> None:
    project = init_robot_project(
        tmp_path / "ws-arm",
        project_name="WS Arm",
        template="4-dof-arm",
        physics_engine="kinematic",
    )
    solver = HIYELXSolver.from_project(project.config_path)
    q0 = solver.chain.default_joint_positions()
    fk = solver.solve_fk(q0)
    obs = PolicyObservation(
        timestamp_s=0.0,
        joint_names=solver.chain.joint_names,
        joint_positions_rad=tuple(q0[n] for n in solver.chain.joint_names),
        joint_velocities_rad_s=tuple(0.0 for _ in solver.chain.joint_names),
        joint_torques_nm=tuple(0.0 for _ in solver.chain.joint_names),
    )
    chunk = PolicyActionChunk(
        joint_names=solver.chain.joint_names,
        actions_rad=(obs.joint_positions_rad,),
    )
    shield = PolicyShield(
        solver,
        world_state=WorldState(
            obstacles=(
                ObstacleGeometry(
                    name="box_guard",
                    shape="box",
                    position=(fk.x, fk.y, fk.z),
                    size_xyz_m=(0.12, 0.12, 0.12),
                ),
            )
        ),
    )
    res = shield.evaluate(chunk, obs)
    assert res.verdict == "safe_stop"
    assert any(v.code == "collision_clearance" for v in res.violations)
