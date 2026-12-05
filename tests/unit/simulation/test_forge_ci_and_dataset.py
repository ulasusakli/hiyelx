"""Unit & integration tests for HIYELX Forge CI/CD (`hiyelx verify`), Synthetic
Episode Generation, and StudioHost DR / Synthetic Data RPC endpoints.
"""

from __future__ import annotations

import asyncio
import json
from pathlib import Path
from typing import Any, cast

import pytest

from hiyelx.cli import main
from hiyelx.config.v2.loader import load_robot_config
from hiyelx.kinematics import HIYELXSolver, JointTarget
from hiyelx.motion import HiyelxMotionService, MotionConstraints, save_plan_snapshot
from hiyelx.project import init_robot_project
from hiyelx.simulation import is_mujoco_available
from hiyelx.simulation.backend import ControllerConfig, DynamicBodySpec
from hiyelx.simulation.forge import (
    DomainRandomizationSpec,
    generate_synthetic_episodes,
)
from hiyelx.studio.host import StudioHost

requires_mujoco = pytest.mark.skipif(
    not is_mujoco_available(),
    reason="optional hiyelx[mujoco] extra is not installed",
)


def _create_temp_assets(root: Path) -> Path:
    assets_dir = root / "studio_assets"
    assets_dir.mkdir(parents=True, exist_ok=True)
    (assets_dir / "index.html").write_text("<html><body>studio</body></html>", encoding="utf-8")
    return assets_dir


async def _post_forge(
    host: StudioHost,
    payload: dict[str, object],
) -> tuple[int, dict[str, Any]]:
    host_ip, port = host.address
    capability = host.launch_url.split("#capability=", 1)[1]
    body_bytes = json.dumps(payload).encode("utf-8")
    reader, writer = await asyncio.open_connection(host_ip, port)
    try:
        headers = [
            "POST /api/v1/simulation/forge HTTP/1.1",
            f"Host: {host_ip}:{port}",
            f"X-Hiyelx-Studio-Capability: {capability}",
            "Content-Type: application/json",
            f"Content-Length: {len(body_bytes)}",
            "Connection: close",
        ]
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


def _build_smooth_arm_frames(config_path: Path, count: int = 20) -> list[dict[str, float]]:
    solver = HIYELXSolver.from_project(config_path)
    defaults = solver.chain.default_joint_positions()
    frames: list[dict[str, float]] = []
    for idx in range(count):
        alpha = idx / max(1, count - 1)
        smooth = alpha * alpha * (3.0 - 2.0 * alpha)
        frames.append(
            {
                name: val + (0.12 if j_idx % 2 == 0 else -0.10) * smooth
                for j_idx, (name, val) in enumerate(defaults.items())
            }
        )
    return frames


@requires_mujoco
def test_generate_synthetic_episodes_deterministic_and_disk_export(tmp_path: Path) -> None:
    project = init_robot_project(
        tmp_path / "synth-arm",
        project_name="Synthetic Arm",
        template="6-dof-arm",
        physics_engine="mujoco",
    )
    config = load_robot_config(project.config_path)
    chain = HIYELXSolver.from_project(project.config_path).chain
    frames = _build_smooth_arm_frames(project.config_path, count=15)
    out_dir = tmp_path / "exported_episodes"

    bundle_a = generate_synthetic_episodes(
        config,
        frames,
        spec=DomainRandomizationSpec(
            mass_scale_pct=15.0,
            friction_scale_pct=20.0,
            damping_scale_pct=10.0,
            seed_count=3,
            base_seed=100,
        ),
        kinematic_chain=chain,
        dynamic_bodies=(
            DynamicBodySpec(id="part_1", label="Part 1", position_xyz=(0.32, 0.05, 0.25)),
        ),
        controller=ControllerConfig(architecture="computed_torque"),
        task_instruction="Pick and place precision cylinder.",
        output_dir=out_dir,
    )
    bundle_b = generate_synthetic_episodes(
        config,
        frames,
        spec=DomainRandomizationSpec(
            mass_scale_pct=15.0,
            friction_scale_pct=20.0,
            damping_scale_pct=10.0,
            seed_count=3,
            base_seed=100,
        ),
        kinematic_chain=chain,
        dynamic_bodies=(
            DynamicBodySpec(id="part_1", label="Part 1", position_xyz=(0.32, 0.05, 0.25)),
        ),
        controller=ControllerConfig(architecture="computed_torque"),
        task_instruction="Pick and place precision cylinder.",
    )

    assert bundle_a.total_episodes == 3
    assert bundle_a.success_count + bundle_a.edge_case_count == 3
    assert bundle_a.success_count >= 1
    assert bundle_a.total_frames == 3 * len(frames)
    assert bundle_a.episodes == bundle_b.episodes

    first_ep = bundle_a.episodes[0]
    assert first_ep.episode_id == "ep-0000-seed-100"
    assert len(first_ep.frames) == len(frames)
    sample_frame = first_ep.frames[-1]
    assert len(sample_frame.joint_positions_rad) == len(first_ep.joint_names)
    assert len(sample_frame.joint_positions_rad) >= 6
    assert len(sample_frame.joint_velocities_rad_s) == len(first_ep.joint_names)
    assert len(sample_frame.joint_torques_nm) == len(first_ep.joint_names)
    assert len(sample_frame.action_target_rad) == len(first_ep.joint_names)
    assert len(sample_frame.wrist_ft_force_n) == 3
    assert len(sample_frame.wrist_ft_torque_nm) == 3

    manifest_path = out_dir / "manifest.json"
    ep0_path = out_dir / "episodes" / "episode_0000.json"
    assert manifest_path.is_file()
    assert ep0_path.is_file()
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    assert manifest["schema"] == "hiyelx.synthetic_dataset.v2"
    assert manifest["total_episodes"] == 3
    ep0 = json.loads(ep0_path.read_text(encoding="utf-8"))
    assert ep0["schema"] == "hiyelx.synthetic_episode.v2"
    assert len(ep0["frames"]) == len(frames)


@requires_mujoco
def test_hiyelx_verify_cli_ci_gate_and_episode_export(
    tmp_path: Path,
    capsys: pytest.CaptureFixture[str],
) -> None:
    project = init_robot_project(
        tmp_path / "ci-arm",
        project_name="CI Arm",
        template="6-dof-arm",
        physics_engine="mujoco",
    )
    export_dir = tmp_path / "ci_episodes"

    code = main(
        [
            "verify",
            str(project.root),
            "--seeds",
            "3",
            "--base-seed",
            "42",
            "--controller",
            "computed_torque",
            "--export-episodes",
            str(export_dir),
            "--json",
        ]
    )
    out = capsys.readouterr().out
    assert code == 0
    report = json.loads(out)
    assert report["engine"] == "hiyelx.forge"
    assert report["gate_passed"] is True
    assert report["controller"] == "computed_torque"
    assert report["summary"]["total_runs"] == 3
    assert report["summary"]["passed_runs"] == 3
    assert report["summary"]["pass_rate_pct"] == 100.0
    assert report["synthetic_dataset"]["total_episodes"] == 3
    assert (export_dir / "manifest.json").is_file()

    # Verify with an explicit signed MotionPlanSnapshot (--plan)
    solver = HIYELXSolver.from_project(project.config_path)
    service = HiyelxMotionService(solver)
    start_q = solver.chain.default_joint_positions()
    goal_q = {k: v + (0.1 if i % 2 == 0 else -0.08) for i, (k, v) in enumerate(start_q.items())}
    snapshot = service.plan_move(
        JointTarget(positions=start_q),
        JointTarget(positions=goal_q),
        constraints=MotionConstraints(seed=7),
    )
    plan_file = tmp_path / "verified_plan.json"
    save_plan_snapshot(snapshot, plan_file)

    code_plan = main(
        [
            "verify",
            str(project.config_path),
            "--plan",
            str(plan_file),
            "--seeds",
            "2",
            "--json",
        ]
    )
    plan_report = json.loads(capsys.readouterr().out)
    assert code_plan == 0
    assert plan_report["gate_passed"] is True
    assert plan_report["plan_id"] == snapshot.plan_id
    assert plan_report["summary"]["total_runs"] == 2


def test_hiyelx_verify_cli_fails_closed_without_mujoco_or_bad_config(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    missing = tmp_path / "nonexistent.yaml"
    code_missing = main(["verify", str(missing)])
    err_missing = capsys.readouterr().err
    assert code_missing == 1
    assert "error:" in err_missing

    monkeypatch.setattr("hiyelx.cli.is_mujoco_available", lambda: False)
    code_no_mj = main(["verify", str(tmp_path)])
    err_no_mj = capsys.readouterr().err
    assert code_no_mj == 1
    assert "hiyelx[mujoco]" in err_no_mj


@requires_mujoco
@pytest.mark.asyncio
async def test_studio_host_forge_dr_and_generate_episodes_rpc(tmp_path: Path) -> None:
    project = init_robot_project(
        tmp_path / "rpc-arm",
        project_name="RPC Forge Arm",
        template="4-dof-arm",
        physics_engine="mujoco",
    )
    robot_yaml = project.config_path.read_text(encoding="utf-8")
    frames = _build_smooth_arm_frames(project.config_path, count=12)

    host = StudioHost(_create_temp_assets(tmp_path))
    await host.start()
    try:
        init_status, init_doc = await _post_forge(
            host,
            {
                "action": "init",
                "session_id": "forge-dr-rpc",
                "robot_yaml": robot_yaml,
            },
        )
        assert init_status == 200
        assert init_doc["native_physics_active"] is True

        dr_status, dr_doc = await _post_forge(
            host,
            {
                "action": "domain_randomization",
                "session_id": "forge-dr-rpc",
                "frames": frames,
                "dt": 0.02,
                "seed_count": 3,
                "base_seed": 42,
                "mass_scale_pct": 15.0,
                "friction_scale_pct": 20.0,
                "damping_scale_pct": 10.0,
            },
        )
        assert dr_status == 200
        dr_summary = cast(dict[str, Any], dr_doc["domain_randomization"])
        assert dr_summary["total_runs"] == 3
        assert dr_summary["passed_runs"] == 3
        assert dr_summary["pass_rate_pct"] == 100.0
        assert len(cast(list[object], dr_summary["reports"])) == 3

        ep_status, ep_doc = await _post_forge(
            host,
            {
                "action": "generate_episodes",
                "session_id": "forge-dr-rpc",
                "frames": frames,
                "dt": 0.02,
                "seed_count": 3,
                "base_seed": 42,
                "task_instruction": "Studio RPC synthetic episode check.",
            },
        )
        assert ep_status == 200
        dataset = cast(dict[str, Any], ep_doc["synthetic_dataset"])
        assert dataset["schema"] == "hiyelx.synthetic_dataset.v2"
        assert dataset["total_episodes"] == 3
        assert dataset["total_frames"] == 3 * len(frames)
        assert dataset["success_count"] + dataset["edge_case_count"] == 3
    finally:
        await host.close()
