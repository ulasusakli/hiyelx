"""v1.0 Simulation-First project initializer (`hiyelx init <name> --template <template>`)."""

from __future__ import annotations

import re
from dataclasses import dataclass
from pathlib import Path
from typing import Final

from hiyelx.config.v2.loader import load_robot_config
from hiyelx.config.v2.models import (
    ComponentDefinition,
    PhysicsEngine,
    RobotConfig,
    RobotMetadata,
    RuntimeSettings,
)
from hiyelx.core.types import ComponentCategory
from hiyelx.project.errors import ProjectTemplateError
from hiyelx.project.loader import atomic_write_text, serialize_robot_config_yaml
from hiyelx.resources import ResourceIdentity
from hiyelx.runtime.planning import plan_startup

CANONICAL_CONFIG_FILENAME: Final = "hiyelx.yaml"

V1_INIT_TEMPLATES: Final[tuple[str, ...]] = (
    "4-dof-arm",
    "6-dof-arm",
    "diff-drive",
    "gimbal",
    "blank",
)

SUPPORTED_PHYSICS_ENGINES: Final[tuple[PhysicsEngine, ...]] = (
    "kinematic",
    "mujoco",
    "pybullet",
)

_SLUG_RE = re.compile(r"[^a-z0-9]+")


@dataclass(frozen=True, slots=True)
class InitializedRobotProject:
    """Summary of a freshly generated HIYELX v1.0 simulation-first project."""

    root: Path
    project_id: str
    template: str
    physics_engine: PhysicsEngine
    config_path: Path
    urdf_path: Path
    main_path: Path
    test_path: Path
    created_files: tuple[Path, ...]


def _slugify_project_id(project_name: str) -> str:
    slug = _SLUG_RE.sub("-", project_name.strip().lower()).strip("-")
    if not slug:
        raise ProjectTemplateError(
            f"project name {project_name!r} must contain at least one alphanumeric character"
        )
    return slug


def init_robot_project(
    target_dir: str | Path,
    *,
    project_name: str,
    template: str = "4-dof-arm",
    physics_engine: str = "kinematic",
) -> InitializedRobotProject:
    """Create a validated HIYELX v1.0 simulation-first project on disk.

    Generates ``hiyelx.yaml``, ``models/robot.urdf``, ``programs/main.py``,
    and ``tests/test_motion.py`` inside ``target_dir``. Refuses non-empty
    directories and unknown template/engine identifiers fail-closed.
    """
    if template not in V1_INIT_TEMPLATES:
        raise ProjectTemplateError(
            f"unknown init template {template!r}; expected one of {V1_INIT_TEMPLATES}"
        )
    if physics_engine not in SUPPORTED_PHYSICS_ENGINES:
        raise ProjectTemplateError(
            f"unknown physics engine {physics_engine!r}; "
            f"expected one of {SUPPORTED_PHYSICS_ENGINES}"
        )
    if not project_name.strip():
        raise ProjectTemplateError("project_name must not be blank")

    engine: PhysicsEngine = (
        "kinematic"
        if physics_engine == "kinematic"
        else "mujoco"
        if physics_engine == "mujoco"
        else "pybullet"
    )
    project_id = _slugify_project_id(project_name)
    root = Path(target_dir)
    if root.exists():
        if not root.is_dir():
            raise ProjectTemplateError(f"target {root} exists and is not a directory")
        if any(root.iterdir()):
            raise ProjectTemplateError(f"target directory {root} is not empty")
    else:
        root.mkdir(parents=True, exist_ok=True)

    robot_config = _build_robot_config(
        template=template,
        project_id=project_id,
        project_name=project_name.strip(),
        physics_engine=engine,
    )
    urdf_xml = _build_urdf(template=template, robot_id=project_id)
    main_py = _build_main_program(project_name=project_name.strip(), template=template)
    test_py = _build_motion_test(template=template)

    config_path = atomic_write_text(
        root,
        CANONICAL_CONFIG_FILENAME,
        serialize_robot_config_yaml(robot_config),
    )
    urdf_path = atomic_write_text(root, "models/robot.urdf", urdf_xml)
    main_path = atomic_write_text(root, "programs/main.py", main_py)
    test_path = atomic_write_text(root, "tests/test_motion.py", test_py)

    # Verify generated config round-trips cleanly through RobotConfig v2 & Kahn planner.
    reloaded = load_robot_config(config_path)
    plan_startup(reloaded)

    return InitializedRobotProject(
        root=root.resolve(),
        project_id=project_id,
        template=template,
        physics_engine=engine,
        config_path=config_path,
        urdf_path=urdf_path,
        main_path=main_path,
        test_path=test_path,
        created_files=(config_path, urdf_path, main_path, test_path),
    )


def _build_robot_config(
    *,
    template: str,
    project_id: str,
    project_name: str,
    physics_engine: PhysicsEngine,
) -> RobotConfig:
    metadata = RobotMetadata(
        id=project_id,
        name=project_name,
        version="0.1.0",
        description=f"HIYELX v1.0 simulation-first project ({template})",
    )
    runtime = RuntimeSettings(tick_rate_hz=50.0, log_level="INFO", history_retention_days=7)

    if template == "4-dof-arm":
        components = [
            ComponentDefinition(
                id=ResourceIdentity("base_yaw"),
                category=ComponentCategory.ACTUATOR,
                model="sim.servo",
                settings={
                    "profile": "MG995",
                    "min_angle_deg": 0.0,
                    "max_angle_deg": 180.0,
                    "max_speed_deg_per_s": 180.0,
                    "max_torque_nm": 1.0,
                },
            ),
            ComponentDefinition(
                id=ResourceIdentity("shoulder_pitch"),
                category=ComponentCategory.ACTUATOR,
                model="sim.servo",
                depends_on=(ResourceIdentity("base_yaw"),),
                settings={
                    "profile": "MG995",
                    "min_angle_deg": 15.0,
                    "max_angle_deg": 165.0,
                    "max_speed_deg_per_s": 150.0,
                    "max_torque_nm": 1.0,
                },
            ),
            ComponentDefinition(
                id=ResourceIdentity("elbow_pitch"),
                category=ComponentCategory.ACTUATOR,
                model="sim.servo",
                depends_on=(ResourceIdentity("shoulder_pitch"),),
                settings={
                    "profile": "MG995",
                    "min_angle_deg": 0.0,
                    "max_angle_deg": 180.0,
                    "max_speed_deg_per_s": 180.0,
                    "max_torque_nm": 1.0,
                },
            ),
            ComponentDefinition(
                id=ResourceIdentity("wrist_pitch"),
                category=ComponentCategory.ACTUATOR,
                model="sim.servo",
                depends_on=(ResourceIdentity("elbow_pitch"),),
                settings={
                    "profile": "MG995",
                    "min_angle_deg": 0.0,
                    "max_angle_deg": 180.0,
                    "max_speed_deg_per_s": 240.0,
                    "max_torque_nm": 1.0,
                },
            ),
            ComponentDefinition(
                id=ResourceIdentity("end_gripper"),
                category=ComponentCategory.ACTUATOR,
                model="sim.gripper",
                depends_on=(ResourceIdentity("wrist_pitch"),),
                settings={
                    "min_aperture_m": 0.0,
                    "max_aperture_m": 0.06,
                    "max_force_n": 25.0,
                },
            ),
        ]
    elif template == "6-dof-arm":
        joint_specs = (
            ("joint_1", -170.0, 170.0),
            ("joint_2", -100.0, 100.0),
            ("joint_3", -135.0, 135.0),
            ("joint_4", -170.0, 170.0),
            ("joint_5", -125.0, 125.0),
            ("joint_6", -180.0, 180.0),
        )
        components: list[ComponentDefinition] = []
        prev: ResourceIdentity | None = None
        for jid, min_deg, max_deg in joint_specs:
            identity = ResourceIdentity(jid)
            components.append(
                ComponentDefinition(
                    id=identity,
                    category=ComponentCategory.ACTUATOR,
                    model="sim.servo",
                    depends_on=() if prev is None else (prev,),
                    settings={
                        "profile": "XL430",
                        "min_angle_deg": min_deg,
                        "max_angle_deg": max_deg,
                        "max_speed_deg_per_s": 240.0,
                        "max_torque_nm": 1.4,
                    },
                )
            )
            prev = identity
        assert prev is not None
        components.append(
            ComponentDefinition(
                id=ResourceIdentity("wrist_imu"),
                category=ComponentCategory.SPATIAL,
                model="sim.imu",
                depends_on=(prev,),
                settings={"sample_rate_hz": 100.0},
            )
        )
        components.append(
            ComponentDefinition(
                id=ResourceIdentity("tool_gripper"),
                category=ComponentCategory.ACTUATOR,
                model="sim.gripper",
                depends_on=(ResourceIdentity("wrist_imu"),),
                settings={
                    "min_aperture_m": 0.0,
                    "max_aperture_m": 0.08,
                    "max_force_n": 40.0,
                },
            )
        )
    elif template == "diff-drive":
        components = [
            ComponentDefinition(
                id=ResourceIdentity("left_encoder"),
                category=ComponentCategory.FEEDBACK,
                model="sim.encoder",
                settings={"resolution_cpr": 4096},
            ),
            ComponentDefinition(
                id=ResourceIdentity("right_encoder"),
                category=ComponentCategory.FEEDBACK,
                model="sim.encoder",
                settings={"resolution_cpr": 4096},
            ),
            ComponentDefinition(
                id=ResourceIdentity("left_wheel"),
                category=ComponentCategory.ACTUATOR,
                model="sim.bldc",
                depends_on=(ResourceIdentity("left_encoder"),),
                settings={"max_rpm": 400.0, "max_torque_nm": 4.0},
            ),
            ComponentDefinition(
                id=ResourceIdentity("right_wheel"),
                category=ComponentCategory.ACTUATOR,
                model="sim.bldc",
                depends_on=(ResourceIdentity("right_encoder"),),
                settings={"max_rpm": 400.0, "max_torque_nm": 4.0},
            ),
            ComponentDefinition(
                id=ResourceIdentity("base_imu"),
                category=ComponentCategory.SPATIAL,
                model="sim.imu",
                settings={"sample_rate_hz": 100.0},
            ),
            ComponentDefinition(
                id=ResourceIdentity("front_range"),
                category=ComponentCategory.SPATIAL,
                model="sim.range_sensor",
                depends_on=(ResourceIdentity("base_imu"),),
                settings={"min_range_m": 0.05, "max_range_m": 5.0, "fov_deg": 20.0},
            ),
        ]
    elif template == "gimbal":
        components = [
            ComponentDefinition(
                id=ResourceIdentity("base_imu"),
                category=ComponentCategory.SPATIAL,
                model="sim.imu",
                settings={"sample_rate_hz": 200.0},
            ),
            ComponentDefinition(
                id=ResourceIdentity("pan_servo"),
                category=ComponentCategory.ACTUATOR,
                model="sim.servo",
                depends_on=(ResourceIdentity("base_imu"),),
                settings={
                    "profile": "XL430",
                    "min_angle_deg": -120.0,
                    "max_angle_deg": 120.0,
                    "max_speed_deg_per_s": 300.0,
                    "max_torque_nm": 1.4,
                },
            ),
            ComponentDefinition(
                id=ResourceIdentity("tilt_servo"),
                category=ComponentCategory.ACTUATOR,
                model="sim.servo",
                depends_on=(ResourceIdentity("pan_servo"),),
                settings={
                    "profile": "XL430",
                    "min_angle_deg": -60.0,
                    "max_angle_deg": 60.0,
                    "max_speed_deg_per_s": 300.0,
                    "max_torque_nm": 1.4,
                },
            ),
        ]
    else:
        components = []

    return RobotConfig(
        schema_version="2",
        backend="sim",
        physics_engine=physics_engine,
        robot=metadata,
        runtime=runtime,
        components=components,
    )


def _build_urdf(*, template: str, robot_id: str) -> str:
    if template == "4-dof-arm":
        joints = (
            ("base_yaw", "base_link", "link_1", "0 0 0.095", "0 0 1", 0.0, 3.1416),
            ("shoulder_pitch", "link_1", "link_2", "0 0.032 0.055", "0 1 0", 0.2618, 2.8798),
            ("elbow_pitch", "link_2", "link_3", "0 -0.026 0.195", "0 1 0", 0.0, 3.1416),
            ("wrist_pitch", "link_3", "ee_link", "0 0 0.155", "0 1 0", 0.0, 3.1416),
        )
        return _render_chain_urdf(robot_id, joints, tool_offset_xyz="0 0 0.068")

    if template == "6-dof-arm":
        joints = (
            ("joint_1", "base_link", "link_1", "0 0 0.135", "0 0 1", -2.967, 2.967),
            ("joint_2", "link_1", "link_2", "0 0.052 0.065", "0 1 0", -1.75, 1.75),
            ("joint_3", "link_2", "link_3", "0 -0.044 0.275", "0 1 0", -2.35, 2.35),
            ("joint_4", "link_3", "link_4", "0 0 0.145", "0 0 1", -2.967, 2.967),
            ("joint_5", "link_4", "link_5", "0 0 0.115", "0 1 0", -2.18, 2.18),
            ("joint_6", "link_5", "ee_link", "0 0 0.065", "0 0 1", -3.1416, 3.1416),
        )
        return _render_chain_urdf(robot_id, joints, tool_offset_xyz="0 0 0.075")

    if template == "diff-drive":
        return f"""<?xml version="1.0"?>
<robot name="{robot_id}">
  <link name="base_link">
    <visual>
      <geometry><box size="0.40 0.30 0.12"/></geometry>
    </visual>
  </link>
  <link name="left_wheel_link">
    <visual>
      <geometry><cylinder radius="0.08" length="0.04"/></geometry>
    </visual>
  </link>
  <link name="right_wheel_link">
    <visual>
      <geometry><cylinder radius="0.08" length="0.04"/></geometry>
    </visual>
  </link>
  <joint name="left_wheel" type="continuous">
    <parent link="base_link"/>
    <child link="left_wheel_link"/>
    <origin xyz="0 0.17 0" rpy="1.5708 0 0"/>
    <axis xyz="0 0 1"/>
  </joint>
  <joint name="right_wheel" type="continuous">
    <parent link="base_link"/>
    <child link="right_wheel_link"/>
    <origin xyz="0 -0.17 0" rpy="1.5708 0 0"/>
    <axis xyz="0 0 1"/>
  </joint>
</robot>
"""

    if template == "gimbal":
        joints = (
            ("pan_servo", "base_link", "pan_link", "0 0 0.06", "0 0 1", -2.094, 2.094),
            ("tilt_servo", "pan_link", "camera_link", "0 0 0.05", "0 1 0", -1.047, 1.047),
        )
        return _render_chain_urdf(robot_id, joints)

    return f"""<?xml version="1.0"?>
<robot name="{robot_id}">
  <link name="base_link">
    <visual>
      <geometry><box size="0.20 0.20 0.10"/></geometry>
    </visual>
  </link>
</robot>
"""


def _render_chain_urdf(
    robot_id: str,
    joints: tuple[tuple[str, str, str, str, str, float, float], ...],
    *,
    tool_offset_xyz: str | None = None,
) -> str:
    links: list[str] = ['  <link name="base_link"/>']
    joint_blocks: list[str] = []
    last_link = "base_link"
    for name, parent, child, xyz, axis, lower, upper in joints:
        links.append(f'  <link name="{child}"/>')
        last_link = child
        joint_blocks.append(
            f"""  <joint name="{name}" type="revolute">
    <parent link="{parent}"/>
    <child link="{child}"/>
    <origin xyz="{xyz}" rpy="0 0 0"/>
    <axis xyz="{axis}"/>
    <limit lower="{lower:.4f}" upper="{upper:.4f}" effort="2.0" velocity="3.1416"/>
  </joint>"""
        )
    if tool_offset_xyz is not None:
        links.append('  <link name="tool0"/>')
        joint_blocks.append(
            f"""  <joint name="flange_to_tool0" type="fixed">
    <parent link="{last_link}"/>
    <child link="tool0"/>
    <origin xyz="{tool_offset_xyz}" rpy="0 0 0"/>
  </joint>"""
        )
    body = "\n".join(links + joint_blocks)
    return f'<?xml version="1.0"?>\n<robot name="{robot_id}">\n{body}\n</robot>\n'


def _build_main_program(*, project_name: str, template: str) -> str:
    return f'''"""Starter HIYELX v1.0 simulation program for {project_name} ({template})."""

from __future__ import annotations

import asyncio
from pathlib import Path

from hiyelx.config.v2 import load_robot_config
from hiyelx.core import ComponentRegistry
from hiyelx.presets.sim import register_sim_presets
from hiyelx.runtime import RuntimeManager


CONFIG_PATH = Path(__file__).resolve().parents[1] / "hiyelx.yaml"


async def main() -> None:
    """Validate, start, inspect, and safely shut down the simulated robot."""
    config = load_robot_config(CONFIG_PATH)

    registry = ComponentRegistry()
    register_sim_presets(registry)

    manager = RuntimeManager(config, registry)
    await manager.start()
    try:
        order = ", ".join(identity.value for identity in manager.startup_plan)
        print(f"HIYELX sim running ({{config.robot.name}}, backend={{config.backend}}): {{order}}")
    finally:
        await manager.safe_stop()
        await manager.shutdown()


if __name__ == "__main__":
    asyncio.run(main())
'''


def _build_motion_test(*, template: str) -> str:
    return f'''"""Deterministic simulation smoke tests for HIYELX template ({template})."""

from __future__ import annotations

import asyncio
from pathlib import Path

from hiyelx.config.v2 import load_robot_config
from hiyelx.core import ComponentRegistry
from hiyelx.presets.sim import register_sim_presets
from hiyelx.runtime import RuntimeManager, RuntimeManagerState
from hiyelx.runtime.planning import plan_startup

PROJECT_ROOT = Path(__file__).resolve().parents[1]


def test_hiyelx_config_loads_and_plans_startup() -> None:
    config = load_robot_config(PROJECT_ROOT / "hiyelx.yaml")
    assert config.backend == "sim"
    startup_order = plan_startup(config)
    assert len(startup_order) == len(config.components)


def test_simulation_runtime_starts_and_safe_stops() -> None:
    config = load_robot_config(PROJECT_ROOT / "hiyelx.yaml")
    registry = ComponentRegistry()
    register_sim_presets(registry)
    manager = RuntimeManager(config, registry)

    async def _run() -> None:
        await manager.start()
        assert manager.state is RuntimeManagerState.RUNNING
        await manager.safe_stop()
        await manager.shutdown()
        assert manager.state is RuntimeManagerState.STOPPED

    asyncio.run(_run())
'''
