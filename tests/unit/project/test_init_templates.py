from __future__ import annotations

import xml.etree.ElementTree as ET
from pathlib import Path

import pytest

from hiyelx.cli import FAILURE, SUCCESS, main
from hiyelx.config.v2 import load_robot_config
from hiyelx.core import ComponentRegistry
from hiyelx.presets.sim import register_sim_presets
from hiyelx.project import (
    CANONICAL_CONFIG_FILENAME,
    SUPPORTED_PHYSICS_ENGINES,
    V1_INIT_TEMPLATES,
    ProjectTemplateError,
    init_robot_project,
)
from hiyelx.runtime import RuntimeManager, RuntimeManagerState
from hiyelx.runtime.planning import plan_startup


@pytest.mark.parametrize("template", V1_INIT_TEMPLATES)
@pytest.mark.asyncio
async def test_init_robot_project_all_v1_templates_validate_and_run(
    tmp_path: Path,
    template: str,
) -> None:
    target = tmp_path / f"proj-{template}"
    project = init_robot_project(
        target,
        project_name=f"Demo {template}",
        template=template,
        physics_engine="kinematic",
    )

    assert project.root == target.resolve()
    assert project.template == template
    assert project.physics_engine == "kinematic"
    assert project.config_path == target.resolve() / CANONICAL_CONFIG_FILENAME
    assert project.urdf_path.is_file()
    assert project.main_path.is_file()
    assert project.test_path.is_file()

    # Validate generated hiyelx.yaml via RobotConfig v2 & Kahn planner.
    config = load_robot_config(project.config_path)
    assert config.backend == "sim"
    assert config.physics_engine == "kinematic"
    order = plan_startup(config)
    assert len(order) == len(config.components)

    # Validate generated URDF is well-formed XML with <robot> root.
    urdf_root = ET.fromstring(project.urdf_path.read_text(encoding="utf-8"))
    assert urdf_root.tag == "robot"
    assert urdf_root.attrib["name"] == project.project_id

    # Verify generated config boots cleanly with register_sim_presets().
    registry = ComponentRegistry()
    register_sim_presets(registry)
    manager = RuntimeManager(config, registry)
    await manager.start()
    assert manager.state is RuntimeManagerState.RUNNING
    await manager.safe_stop()
    await manager.shutdown()
    assert manager.state is RuntimeManagerState.STOPPED


@pytest.mark.parametrize("engine", SUPPORTED_PHYSICS_ENGINES)
def test_init_robot_project_respects_physics_engine(tmp_path: Path, engine: str) -> None:
    target = tmp_path / f"arm-{engine}"
    project = init_robot_project(
        target,
        project_name="Physics Test Arm",
        template="4-dof-arm",
        physics_engine=engine,
    )
    config = load_robot_config(project.config_path)
    assert config.physics_engine == engine


def test_init_robot_project_failure_paths(tmp_path: Path) -> None:
    with pytest.raises(ProjectTemplateError, match="unknown init template"):
        init_robot_project(tmp_path / "bad", project_name="X", template="quadruped")

    with pytest.raises(ProjectTemplateError, match="unknown physics engine"):
        init_robot_project(tmp_path / "bad-eng", project_name="X", physics_engine="gazebo")

    with pytest.raises(ProjectTemplateError, match="must not be blank"):
        init_robot_project(tmp_path / "blank-name", project_name="   ")

    with pytest.raises(ProjectTemplateError, match="alphanumeric"):
        init_robot_project(tmp_path / "punct-name", project_name="---")

    occupied = tmp_path / "occupied"
    occupied.mkdir()
    (occupied / "existing.txt").write_text("keep", encoding="utf-8")
    with pytest.raises(ProjectTemplateError, match="not empty"):
        init_robot_project(occupied, project_name="Occupied", template="blank")


def test_cli_init_validate_and_run_workflow(
    tmp_path: Path,
    capsys: pytest.CaptureFixture[str],
) -> None:
    target = tmp_path / "my-arm"
    exit_code = main(
        [
            "init",
            "My 4DOF Arm",
            "--template",
            "4-dof-arm",
            "--physics",
            "mujoco",
            "--output",
            str(target),
        ]
    )
    assert exit_code == SUCCESS
    out = capsys.readouterr().out
    assert "project=my-4dof-arm" in out
    assert "template=4-dof-arm" in out
    assert "backend=sim" in out
    assert "physics=mujoco" in out

    # Validate generated hiyelx.yaml via CLI.
    assert main(["validate-config", str(target / "hiyelx.yaml")]) == SUCCESS
    assert "configuration=valid" in capsys.readouterr().out

    # Run generated hiyelx.yaml via CLI (duration=0 immediate start -> safe_stop -> shutdown).
    assert main(["run", str(target / "hiyelx.yaml")]) == SUCCESS
    run_out = capsys.readouterr().out
    assert "startup=succeeded" in run_out
    assert "shutdown=succeeded" in run_out

    # Refuses non-empty directory cleanly on re-init.
    assert (
        main(["init", "My 4DOF Arm", "--template", "4-dof-arm", "--output", str(target)])
        == FAILURE
    )
    assert "error: project initialization failed" in capsys.readouterr().err
