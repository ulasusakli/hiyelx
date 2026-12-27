"""Unit tests for single-command ``hiyelx run <target>`` and release workflow hygiene."""

from __future__ import annotations

import asyncio
import json
from pathlib import Path
from typing import cast

import pytest
import yaml

from hiyelx import cli
from hiyelx.design import write_so101_reference_design
from hiyelx.project import init_robot_project
from hiyelx.runner import (
    RunTargetError,
    execute_run_target,
    resolve_run_target,
)

REPO_ROOT = Path(__file__).resolve().parents[2]


def test_resolve_and_run_v1_config_file(capsys: pytest.CaptureFixture[str]) -> None:
    sim_motor = REPO_ROOT / "examples" / "configs" / "sim-motor.yaml"
    assert cli.main(["run", str(sim_motor)]) == cli.SUCCESS
    out = capsys.readouterr().out
    assert "runtime=running" in out
    assert "startup=succeeded" in out
    assert "shutdown=succeeded" in out


def test_resolve_and_run_v2_project_dir_and_file(tmp_path: Path) -> None:
    project_dir = tmp_path / "my-arm"
    init_robot_project(
        project_dir,
        project_name="my-arm",
        template="6-dof-arm",
        physics_engine="kinematic",
    )

    resolved_dir = resolve_run_target(project_dir, physics="auto", forge_available=False)
    assert resolved_dir.source_kind == "config_v2"
    assert resolved_dir.physics_engine == "kinematic"

    report = asyncio.run(execute_run_target(resolved_dir, duration=0.0))
    assert report.ok is True
    assert report.startup_succeeded is True
    assert report.shutdown_succeeded is True
    assert len(report.components) > 0


def test_resolve_and_run_v3_machine_config(tmp_path: Path) -> None:
    v3_yaml = tmp_path / "hiyelx.yaml"
    v3_yaml.write_text(
        """schema_version: "3"
backend: "sim"
physics_engine: "mujoco"
topology:
  workspace: "hiyelx-dev"
  location_path: ["lab-a"]
  machine_id: "cell-v3"
  machine_name: "V3 Test Cell"
parts:
  - id: "main-controller"
    role: "main"
    components:
      - id: "joint_1"
        category: "actuator"
        model: "sim.servo"
        settings:
          min_angle_deg: -90.0
          max_angle_deg: 90.0
          max_speed_deg_per_s: 120.0
          max_torque_nm: 3.0
""",
        encoding="utf-8",
    )

    resolved = resolve_run_target(v3_yaml, physics="kinematic", forge_available=False)
    assert resolved.source_kind == "config_v3"
    assert resolved.physics_engine == "kinematic"
    report = asyncio.run(execute_run_target(resolved, dry_run=True))
    assert report.ok is True
    assert report.dry_run is True
    assert report.components == ("joint_1",)


def test_resolve_and_run_local_design_directory(tmp_path: Path) -> None:
    design_dir = tmp_path / "local-so101"
    write_so101_reference_design(design_dir, visibility="local")

    resolved = resolve_run_target(design_dir, physics="auto", forge_available=False)
    assert resolved.source_kind == "design_dir"
    assert resolved.design is not None
    assert resolved.physics_engine == "kinematic"

    report = asyncio.run(execute_run_target(resolved))
    assert report.ok is True
    assert report.startup_succeeded is True
    assert report.shutdown_succeeded is True


def test_resolve_curated_aliases_and_hub_refs_with_physics_policy(tmp_path: Path) -> None:
    lib_root = tmp_path / "hub-library"

    # Auto selects Forge (mujoco) when available, Pulse (kinematic) when absent
    resolved_forge = resolve_run_target(
        "so-101",
        physics="auto",
        library_root=lib_root,
        forge_available=True,
    )
    assert resolved_forge.source_kind == "hub_ref"
    assert resolved_forge.resolved_ref == "community/lerobot/so-101@2.0.0"
    assert resolved_forge.physics_engine == "mujoco"
    assert resolved_forge.design is not None
    assert resolved_forge.design.physics_profile is not None

    resolved_ur5e = resolve_run_target(
        "community/universal-robots/ur5e",
        physics="auto",
        library_root=lib_root,
        forge_available=True,
    )
    assert resolved_ur5e.resolved_ref == "community/universal-robots/ur5e@2.0.0"
    assert resolved_ur5e.design is not None
    assert resolved_ur5e.design.physics_profile is not None

    resolved_kouros = resolve_run_target(
        "kouros-s5",
        physics="kinematic",
        library_root=lib_root,
        forge_available=False,
    )
    assert resolved_kouros.resolved_ref == "community/hiyelx/kouros-s5@1.0.0"

    resolved_pulse = resolve_run_target(
        "discobolus-a6",
        physics="auto",
        library_root=lib_root,
        forge_available=False,
    )
    assert resolved_pulse.resolved_ref == "community/hiyelx/discobolus-a6@1.0.0"
    assert resolved_pulse.physics_engine == "kinematic"

    # Versionless Hub ref resolves to seeded version
    resolved_versionless = resolve_run_target(
        "community/hiyelx/lagari-r2",
        physics="kinematic",
        library_root=lib_root,
        forge_available=False,
    )
    assert resolved_versionless.resolved_ref == "community/hiyelx/lagari-r2@1.0.0"

    # Explicit --physics mujoco fails closed when Forge is not installed
    with pytest.raises(RunTargetError, match=r"hiyelx\[mujoco\]"):
        resolve_run_target(
            "so-101",
            physics="mujoco",
            library_root=lib_root,
            forge_available=False,
        )


def test_run_target_fail_closed_error_paths(tmp_path: Path) -> None:
    with pytest.raises(RunTargetError, match="non-empty"):
        resolve_run_target("   ")

    with pytest.raises(RunTargetError, match="target path not found"):
        resolve_run_target("./nonexistent-robot.yaml")

    empty_dir = tmp_path / "empty-dir"
    empty_dir.mkdir()
    with pytest.raises(RunTargetError, match="does not contain"):
        resolve_run_target(empty_dir)

    with pytest.raises(RunTargetError, match="unknown HIYELX target"):
        resolve_run_target("community/unknown/ghost@9.9.9", library_root=tmp_path / "lib")

    resolved = resolve_run_target(
        "so-101",
        physics="kinematic",
        library_root=tmp_path / "lib2",
        forge_available=False,
    )
    with pytest.raises(RunTargetError, match="duration must be finite"):
        asyncio.run(execute_run_target(resolved, duration=-1.0))


def test_cli_run_alias_dry_run_live_json_and_error(
    tmp_path: Path,
    capsys: pytest.CaptureFixture[str],
) -> None:
    lib_root = tmp_path / "cli-hub"

    code = cli.main(
        [
            "run",
            "so-101",
            "--library-root",
            str(lib_root),
            "--physics",
            "kinematic",
            "--dry-run",
            "--json",
        ]
    )
    assert code == cli.SUCCESS
    dry_payload = json.loads(capsys.readouterr().out)
    assert dry_payload["ok"] is True
    assert dry_payload["dry_run"] is True
    assert dry_payload["source_kind"] == "hub_ref"
    assert dry_payload["resolved_ref"] == "community/lerobot/so-101@2.0.0"
    assert dry_payload["startup_succeeded"] is False

    code_live = cli.main(
        [
            "run",
            "so-101",
            "--library-root",
            str(lib_root),
            "--physics",
            "kinematic",
            "--json",
        ]
    )
    assert code_live == cli.SUCCESS
    live_payload = json.loads(capsys.readouterr().out)
    assert live_payload["ok"] is True
    assert live_payload["dry_run"] is False
    assert live_payload["startup_succeeded"] is True
    assert live_payload["shutdown_succeeded"] is True

    code_err = cli.main(
        [
            "run",
            "unknown-ghost-bot",
            "--library-root",
            str(lib_root),
            "--json",
        ]
    )
    assert code_err == cli.FAILURE
    err_payload = json.loads(capsys.readouterr().out)
    assert err_payload["ok"] is False
    assert "unknown HIYELX target" in err_payload["error"]


def test_release_workflow_yaml_is_valid_and_bundles_studio() -> None:
    workflow_path = REPO_ROOT / ".github" / "workflows" / "release.yml"
    assert workflow_path.is_file()
    raw = workflow_path.read_text(encoding="utf-8")
    parsed: object = yaml.safe_load(raw)
    assert isinstance(parsed, dict)
    doc = cast(dict[str, object], parsed)
    jobs_raw = doc.get("jobs")
    assert isinstance(jobs_raw, dict)
    jobs = cast(dict[str, object], jobs_raw)
    assert set(jobs) == {"verify-and-build", "publish-testpypi", "publish-pypi"}
    assert "scripts/bundle_studio_web.py" in raw
    assert "hiyelx/studio/web_dist/index.html" in raw
    assert "pypa/gh-action-pypi-publish" in raw
