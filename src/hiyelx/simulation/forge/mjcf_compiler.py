"""Deterministic HIYELX RobotConfig + URDF + Working Environment -> MuJoCo MJCF v2 compiler.

All MuJoCo XML schema details stay strictly encapsulated inside ``hiyelx.simulation.forge``.
When a ``KinematicChain`` (parsed from URDF) is provided, joint origins, RPY orientations,
axes, limits, and ``tool_offset_xyz`` compile 1:1 to guarantee sub-millimeter FK parity
between ``HIYELXSolver`` and ``HIYELXForgeBackend``.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from math import cos, isfinite, pi, sin, sqrt
from typing import Literal
from xml.sax.saxutils import escape

from hiyelx.config.v2.models import ComponentDefinition, RobotConfig
from hiyelx.kinematics.urdf import KinematicChain
from hiyelx.simulation.backend import DynamicBodySpec, SceneConveyor, SceneObstacle

ForgeArchetype = Literal["arm", "diff_drive", "generic"]
ForgeJointKind = Literal["hinge", "gripper", "wheel"]

_ACTUATOR_MODELS = frozenset({"sim.servo", "sim.bldc", "sim.gripper", "mock.motor"})


@dataclass(frozen=True, slots=True)
class CompiledForgeJoint:
    """Mapping between one HIYELX actuator component and its MuJoCo joint/actuator."""

    component_id: str
    mj_joint_name: str
    mj_actuator_name: str
    kind: ForgeJointKind
    min_rad: float
    max_rad: float
    max_vel_rad_s: float
    max_torque_nm: float
    initial_rad: float
    kp: float
    kd: float


@dataclass(frozen=True, slots=True)
class CompiledForgeSensor:
    """Mapping between one HIYELX sensor component and its MuJoCo sensor block."""

    component_id: str
    model: str
    kind: Literal["imu", "range", "encoder", "generic"]
    mj_sensor_names: tuple[str, ...]
    max_range_m: float = 4.0


@dataclass(frozen=True, slots=True)
class CompiledForgeConveyor:
    """Mapping between one HIYELX conveyor belt and its MuJoCo deck geom."""

    conveyor_id: str
    mj_geom_name: str
    spec: SceneConveyor


@dataclass(frozen=True, slots=True)
class CompiledForgeScene:
    """Immutable compiled MJCF scene ready to load into ``HIYELXForgeBackend``."""

    xml: str
    archetype: ForgeArchetype
    substep_dt: float
    joints: tuple[CompiledForgeJoint, ...]
    sensors: tuple[CompiledForgeSensor, ...]
    dynamic_body_map: tuple[tuple[str, str], ...]
    conveyors: tuple[CompiledForgeConveyor, ...] = ()
    chassis_body_name: str | None = None
    ee_site_name: str = "ee_site"
    wrist_ft_site_name: str = "wrist_ft_site"
    urdf_parity_active: bool = False


def _sanitize_name(raw: str) -> str:
    cleaned = re.sub(r"[^a-zA-Z0-9_]", "_", raw.strip())
    if not cleaned:
        return "item"
    if cleaned[0].isdigit():
        return f"n_{cleaned}"
    return cleaned


def _extract_float(comp: ComponentDefinition, key: str, default: float) -> float:
    raw = comp.settings.get(key, default)
    if isinstance(raw, (int, float)) and not isinstance(raw, bool) and isfinite(float(raw)):
        return float(raw)
    return default


def _rpy_to_quat_wxyz(
    roll: float,
    pitch: float,
    yaw: float,
) -> tuple[float, float, float, float]:
    """Convert URDF ZYX Euler (roll, pitch, yaw) to exact unit quaternion (w, x, y, z)."""
    cr, sr = cos(0.5 * roll), sin(0.5 * roll)
    cp, sp = cos(0.5 * pitch), sin(0.5 * pitch)
    cy, sy = cos(0.5 * yaw), sin(0.5 * yaw)
    w = cr * cp * cy + sr * sp * sy
    x = sr * cp * cy - cr * sp * sy
    y = cr * sp * cy + sr * cp * sy
    z = cr * cp * sy - sr * sp * cy
    norm = sqrt(w * w + x * x + y * y + z * z)
    if norm <= 1e-12:
        return (1.0, 0.0, 0.0, 0.0)
    return (w / norm, x / norm, y / norm, z / norm)


def _axis_vector(comp: ComponentDefinition, index: int) -> str:
    raw = comp.settings.get("axis")
    if isinstance(raw, str):
        norm = raw.strip().lower()
        mapping = {
            "x": "1 0 0",
            "-x": "-1 0 0",
            "y": "0 1 0",
            "-y": "0 -1 0",
            "z": "0 0 1",
            "-z": "0 0 -1",
        }
        if norm in mapping:
            return mapping[norm]
    default_axes = ("0 0 1", "0 1 0", "0 1 0", "1 0 0", "0 1 0", "0 0 1")
    return default_axes[index % len(default_axes)]


def _is_actuator_component(comp: ComponentDefinition) -> bool:
    return comp.model in _ACTUATOR_MODELS or comp.category == "actuator"


def _detect_archetype(actuators: list[ComponentDefinition]) -> ForgeArchetype:
    names = {c.id.value.lower() for c in actuators}
    if any("left_wheel" in n for n in names) and any("right_wheel" in n for n in names):
        return "diff_drive"
    if actuators:
        return "arm"
    return "generic"


def _build_joint_spec(
    comp: ComponentDefinition,
    mj_joint_name: str,
    mj_actuator_name: str,
    kind: ForgeJointKind,
    *,
    urdf_lower: float | None = None,
    urdf_upper: float | None = None,
    urdf_max_vel: float | None = None,
    urdf_max_effort: float | None = None,
) -> CompiledForgeJoint:
    deg2rad = pi / 180.0
    if kind == "gripper":
        min_m = _extract_float(comp, "min_aperture_m", 0.0)
        max_m = _extract_float(comp, "max_aperture_m", 0.08)
        max_force = max(8.0, _extract_float(comp, "max_force_n", 40.0))
        return CompiledForgeJoint(
            component_id=comp.id.value,
            mj_joint_name=mj_joint_name,
            mj_actuator_name=mj_actuator_name,
            kind="gripper",
            min_rad=min_m,
            max_rad=max_m,
            max_vel_rad_s=0.35,
            max_torque_nm=max_force,
            initial_rad=max_m,
            kp=420.0,
            kd=24.0,
        )
    if kind == "wheel":
        max_rpm = _extract_float(comp, "max_rpm", 300.0)
        max_vel = max(1.0, (max_rpm * 2.0 * pi) / 60.0)
        max_trq = max(0.5, _extract_float(comp, "max_torque_nm", 4.0))
        return CompiledForgeJoint(
            component_id=comp.id.value,
            mj_joint_name=mj_joint_name,
            mj_actuator_name=mj_actuator_name,
            kind="wheel",
            min_rad=-1e6,
            max_rad=1e6,
            max_vel_rad_s=max_vel,
            max_torque_nm=max_trq,
            initial_rad=0.0,
            kp=8.0,
            kd=1.2,
        )
    if urdf_lower is not None and urdf_upper is not None:
        min_rad, max_rad = urdf_lower, urdf_upper
    elif "min_position_rad" in comp.settings or "max_position_rad" in comp.settings:
        min_rad = _extract_float(comp, "min_position_rad", -pi)
        max_rad = _extract_float(comp, "max_position_rad", pi)
    else:
        min_rad = _extract_float(comp, "min_angle_deg", -180.0) * deg2rad
        max_rad = _extract_float(comp, "max_angle_deg", 180.0) * deg2rad
    if min_rad > max_rad:
        min_rad, max_rad = max_rad, min_rad

    if urdf_max_vel is not None:
        max_vel = urdf_max_vel
    elif "max_velocity_rad_s" in comp.settings:
        max_vel = _extract_float(comp, "max_velocity_rad_s", pi)
    elif "max_rpm" in comp.settings:
        max_vel = (_extract_float(comp, "max_rpm", 120.0) * 2.0 * pi) / 60.0
    else:
        max_vel = _extract_float(comp, "max_speed_deg_per_s", 180.0) * deg2rad

    if urdf_max_effort is not None and "max_torque_nm" not in comp.settings:
        max_trq = max(1.0, urdf_max_effort)
    else:
        max_trq = max(0.5, _extract_float(comp, "max_torque_nm", 18.0))

    init_rad = _extract_float(comp, "home_rad", 0.5 * (min_rad + max_rad))
    init_rad = max(min_rad, min(max_rad, init_rad))
    return CompiledForgeJoint(
        component_id=comp.id.value,
        mj_joint_name=mj_joint_name,
        mj_actuator_name=mj_actuator_name,
        kind="hinge",
        min_rad=min_rad,
        max_rad=max_rad,
        max_vel_rad_s=max(0.1, max_vel),
        max_torque_nm=max_trq,
        initial_rad=init_rad,
        kp=max(4.5, max_trq * 3.2),
        kd=max(0.55, max_trq * 0.32),
    )


def _format_obstacle_xml(obs: SceneObstacle) -> str:
    safe_id = _sanitize_name(obs.id)
    px, py, pz = obs.position_xyz
    hx, hy, hz = (obs.size_xyz[0] * 0.5, obs.size_xyz[1] * 0.5, obs.size_xyz[2] * 0.5)
    return (
        f'    <body name="obs_{safe_id}" pos="{px:.6f} {py:.6f} {pz:.6f}">\n'
        f'      <geom name="geom_obs_{safe_id}" type="box" size="{hx:.6f} {hy:.6f} {hz:.6f}" '
        f'condim="3" friction="0.9 0.01 0.002" rgba="0.35 0.42 0.52 1"/>\n'
        f"    </body>"
    )


def _format_conveyor_xml(conv: SceneConveyor) -> tuple[CompiledForgeConveyor, str]:
    safe_id = _sanitize_name(conv.id)
    geom_name = f"geom_conv_{safe_id}"
    cx, cy, top_z = conv.position_xyz
    sx, sy, sz = conv.size_xyz
    center_z = top_z - sz * 0.5
    qw, qx, qy, qz = _rpy_to_quat_wxyz(0.0, 0.0, conv.yaw_rad)
    xml = (
        f'    <body name="conv_{safe_id}" pos="{cx:.6f} {cy:.6f} {center_z:.6f}" '
        f'quat="{qw:.6f} {qx:.6f} {qy:.6f} {qz:.6f}">\n'
        f'      <geom name="{geom_name}" type="box" '
        f'size="{sx * 0.5:.6f} {sy * 0.5:.6f} {sz * 0.5:.6f}" '
        f'condim="4" friction="{conv.friction:.4f} 0.02 0.004" '
        f'solimp="0.95 0.99 0.001" solref="0.01 1.0" rgba="0.14 0.19 0.27 1"/>\n'
        f"    </body>"
    )
    return CompiledForgeConveyor(conveyor_id=conv.id, mj_geom_name=geom_name, spec=conv), xml


def _format_dynamic_body_xml(body: DynamicBodySpec) -> tuple[str, str]:
    safe_id = _sanitize_name(body.id)
    mj_body_name = f"dyn_{safe_id}"
    px, py, pz = body.position_xyz
    sx, sy, sz = body.size_xyz
    if body.shape == "sphere":
        radius = max(0.005, 0.5 * min(sx, sy, sz))
        geom_attr = f'type="sphere" size="{radius:.6f}"'
    elif body.shape == "cylinder":
        radius = max(0.005, 0.5 * min(sx, sy))
        half_len = max(0.005, 0.5 * sz)
        geom_attr = f'type="cylinder" size="{radius:.6f} {half_len:.6f}"'
    else:
        geom_attr = f'type="box" size="{sx * 0.5:.6f} {sy * 0.5:.6f} {sz * 0.5:.6f}"'
    fric = f"{body.friction:.4f} 0.025 0.006"
    xml = (
        f'    <body name="{mj_body_name}" pos="{px:.6f} {py:.6f} {pz:.6f}">\n'
        f'      <freejoint name="free_{safe_id}"/>\n'
        f'      <geom name="geom_{mj_body_name}" {geom_attr} mass="{body.mass_kg:.6f}" '
        f'condim="4" friction="{fric}" solimp="0.95 0.99 0.001" solref="0.008 1.0" '
        f'rgba="0.85 0.48 0.12 1"/>\n'
        f"    </body>"
    )
    return mj_body_name, xml


def _link_geom_xml(
    name: str,
    span_xyz: tuple[float, float, float],
    radius: float,
    mass: float,
) -> str:
    dx, dy, dz = span_xyz
    dist = sqrt(dx * dx + dy * dy + dz * dz)
    if dist < 0.015:
        return (
            f'<geom name="{name}" type="sphere" size="{max(0.016, radius):.4f}" '
            f'mass="{mass:.4f}" condim="3" friction="0.8 0.01 0.002" rgba="0.22 0.45 0.85 1"/>'
        )
    return (
        f'<geom name="{name}" type="capsule" '
        f'fromto="0 0 0 {dx:.6f} {dy:.6f} {dz:.6f}" size="{radius:.4f}" '
        f'mass="{mass:.4f}" condim="3" friction="0.8 0.01 0.002" rgba="0.22 0.45 0.85 1"/>'
    )


def compile_robot_to_mjcf(
    config: RobotConfig,
    *,
    kinematic_chain: KinematicChain | None = None,
    obstacles: tuple[SceneObstacle, ...] = (),
    conveyors: tuple[SceneConveyor, ...] = (),
    dynamic_bodies: tuple[DynamicBodySpec, ...] = (),
    substep_dt: float = 0.002,
    gravity_xyz: tuple[float, float, float] = (0.0, 0.0, -9.81),
    floor_friction: float = 1.0,
    joint_damping_scale: float = 1.0,
) -> CompiledForgeScene:
    """Compile a HIYELX ``RobotConfig`` (+ optional URDF chain & scene) into MJCF XML."""
    actuators = [c for c in config.components if _is_actuator_component(c)]
    sensor_comps = [c for c in config.components if not _is_actuator_component(c)]
    archetype = _detect_archetype(actuators)

    compiled_joints: list[CompiledForgeJoint] = []
    actuator_lines: list[str] = []
    equality_lines: list[str] = []
    robot_body_lines: list[str] = []
    chassis_body_name: str | None = None
    urdf_parity_active = False

    if archetype == "diff_drive":
        chassis_body_name = "rover_chassis"
        left_comp = next(c for c in actuators if "left_wheel" in c.id.value.lower())
        right_comp = next(c for c in actuators if "right_wheel" in c.id.value.lower())
        extra_actuators = [c for c in actuators if c not in (left_comp, right_comp)]

        left_j = _build_joint_spec(
            left_comp,
            f"j_{_sanitize_name(left_comp.id.value)}",
            f"act_{_sanitize_name(left_comp.id.value)}",
            "wheel",
        )
        right_j = _build_joint_spec(
            right_comp,
            f"j_{_sanitize_name(right_comp.id.value)}",
            f"act_{_sanitize_name(right_comp.id.value)}",
            "wheel",
        )
        compiled_joints.extend([left_j, right_j])
        for j in (left_j, right_j):
            actuator_lines.append(
                f'    <motor name="{j.mj_actuator_name}" joint="{j.mj_joint_name}" '
                f'ctrllimited="true" ctrlrange="{-j.max_torque_nm:.4f} {j.max_torque_nm:.4f}"/>'
            )

        wdamp = max(0.01, 0.08 * joint_damping_scale)
        robot_body_lines.append(
            '    <body name="rover_chassis" pos="0 0 0.0945">\n'
            '      <freejoint name="rover_freejoint"/>\n'
            '      <geom name="chassis_geom" type="box" size="0.16 0.12 0.045" '
            'mass="3.2" friction="0.4 0.01 0.001" rgba="0.14 0.36 0.78 1"/>\n'
            '      <geom name="caster_rear" type="sphere" pos="-0.13 0 -0.0545" size="0.04" '
            'mass="0.15" friction="0.02 0.001 0.0001" solref="0.015 1.2" rgba="0.3 0.3 0.35 1"/>\n'
            '      <geom name="caster_front" type="sphere" pos="0.13 0 -0.0545" size="0.04" '
            'mass="0.15" friction="0.02 0.001 0.0001" solref="0.015 1.2" rgba="0.3 0.3 0.35 1"/>\n'
            '      <site name="imu_site" pos="0 0 0.05"/>\n'
            '      <site name="ee_site" pos="0.18 0 0.02"/>\n'
            '      <site name="wrist_ft_site" pos="0.18 0 0.02"/>\n'
            '      <site name="range_site" pos="0.165 0 0.02" zaxis="1 0 0"/>\n'
            '      <body name="left_wheel_body" pos="0.0 0.145 -0.02">\n'
            f'        <joint name="{left_j.mj_joint_name}" type="hinge" axis="0 1 0" '
            f'damping="{wdamp:.4f}" armature="0.01"/>\n'
            '        <geom name="left_wheel_geom" type="cylinder" size="0.075 0.022" '
            'quat="0.707107 0.707107 0 0" mass="0.35" condim="4" friction="1.4 0.02 0.005" '
            'solref="0.015 1.2" rgba="0.12 0.14 0.18 1"/>\n'
            "      </body>\n"
            '      <body name="right_wheel_body" pos="0.0 -0.145 -0.02">\n'
            f'        <joint name="{right_j.mj_joint_name}" type="hinge" axis="0 1 0" '
            f'damping="{wdamp:.4f}" armature="0.01"/>\n'
            '        <geom name="right_wheel_geom" type="cylinder" size="0.075 0.022" '
            'quat="0.707107 0.707107 0 0" mass="0.35" condim="4" friction="1.4 0.02 0.005" '
            'solref="0.015 1.2" rgba="0.12 0.14 0.18 1"/>\n'
            "      </body>\n"
            "    </body>"
        )

        for idx, extra in enumerate(extra_actuators):
            j = _build_joint_spec(
                extra,
                f"j_{_sanitize_name(extra.id.value)}",
                f"act_{_sanitize_name(extra.id.value)}",
                "hinge",
            )
            compiled_joints.append(j)
            actuator_lines.append(
                f'    <motor name="{j.mj_actuator_name}" joint="{j.mj_joint_name}" '
                f'ctrllimited="true" ctrlrange="{-j.max_torque_nm:.4f} {j.max_torque_nm:.4f}"/>'
            )
            robot_body_lines.append(
                f'    <body name="aux_{idx}" pos="0 0 {0.25 + idx * 0.05:.3f}">\n'
                f'      <joint name="{j.mj_joint_name}" type="hinge" axis="0 0 1" '
                f'limited="true" range="{j.min_rad:.6f} {j.max_rad:.6f}" damping="0.3"/>\n'
                '      <geom type="sphere" size="0.015" mass="0.05" contype="0" conaffinity="0"/>\n'
                "    </body>"
            )
    else:
        arm_actuators = [c for c in actuators if c.model != "sim.gripper"]
        gripper_comps = [c for c in actuators if c.model == "sim.gripper"]
        comp_by_id = {c.id.value: c for c in arm_actuators}

        open_tags: list[str] = []
        close_count = 0

        # Use exact 1:1 URDF KinematicChain transforms when available and compatible.
        use_urdf_chain = (
            kinematic_chain is not None
            and len(kinematic_chain.joints) > 0
            and len(kinematic_chain.joints) == len(arm_actuators)
        )

        if use_urdf_chain and kinematic_chain is not None:
            urdf_parity_active = True
            open_tags.append(
                '    <body name="base_link" pos="0 0 0">\n'
                '      <geom name="base_pedestal" type="cylinder" pos="0 0 0.02" '
                'size="0.075 0.02" mass="4.0" contype="0" conaffinity="0" rgba="0.16 0.20 0.28 1"/>'
            )
            close_count += 1

            chain_joints = kinematic_chain.joints
            urdf_specs: list[CompiledForgeJoint] = []
            for idx, urdf_j in enumerate(chain_joints):
                comp = comp_by_id.get(urdf_j.name) or arm_actuators[idx]
                safe = _sanitize_name(comp.id.value)
                urdf_specs.append(
                    _build_joint_spec(
                        comp,
                        f"j_{safe}",
                        f"act_{safe}",
                        "hinge",
                        urdf_lower=urdf_j.limit.lower_rad,
                        urdf_upper=urdf_j.limit.upper_rad,
                        urdf_max_vel=urdf_j.limit.max_velocity_rad_s,
                        urdf_max_effort=urdf_j.limit.max_effort_nm,
                    )
                )
            avg_trq = sum(s.max_torque_nm for s in urdf_specs) / max(1, len(urdf_specs))
            base_link_mass = max(0.05, min(1.1, avg_trq * 0.055))
            armature_val = max(0.002, min(0.025, avg_trq * 0.0012))
            eff_damp = max(0.02, min(0.6, avg_trq * 0.025)) * joint_damping_scale
            eff_fric = max(0.002, min(0.05, avg_trq * 0.002))

            for idx, (urdf_j, j) in enumerate(zip(chain_joints, urdf_specs, strict=True)):
                safe = _sanitize_name(j.component_id)
                compiled_joints.append(j)
                actuator_lines.append(
                    f'    <motor name="{j.mj_actuator_name}" joint="{j.mj_joint_name}" '
                    f'ctrllimited="true" ctrlrange="{-j.max_torque_nm:.4f} {j.max_torque_nm:.4f}"/>'
                )
                ox, oy, oz = urdf_j.origin_xyz
                qw, qx, qy, qz = _rpy_to_quat_wxyz(*urdf_j.origin_rpy)
                ax, ay, az = urdf_j.axis_xyz
                next_span = (
                    chain_joints[idx + 1].origin_xyz
                    if idx + 1 < len(chain_joints)
                    else kinematic_chain.tool_offset_xyz
                )
                radius = max(0.014, 0.030 - idx * 0.0022)
                mass = max(0.035, base_link_mass * (1.0 - idx * 0.10))
                indent = "  " * (idx + 3)
                geom_xml = _link_geom_xml(f"geom_{safe}", next_span, radius, mass)
                open_tags.append(
                    f'{indent}<body name="link_{safe}" pos="{ox:.6f} {oy:.6f} {oz:.6f}" '
                    f'quat="{qw:.6f} {qx:.6f} {qy:.6f} {qz:.6f}">\n'
                    f'{indent}  <joint name="{j.mj_joint_name}" type="hinge" '
                    f'axis="{ax:.6f} {ay:.6f} {az:.6f}" limited="true" '
                    f'range="{j.min_rad:.6f} {j.max_rad:.6f}" '
                    f'damping="{eff_damp:.4f}" armature="{armature_val:.4f}" '
                    f'frictionloss="{eff_fric:.4f}"/>\n'
                    f"{indent}  {geom_xml}"
                )
                close_count += 1

            tip_offset_xyz = kinematic_chain.tool_offset_xyz
            tip_indent = "  " * (len(chain_joints) + 3)
        else:
            open_tags.append(
                '    <body name="base_link" pos="0 0 0.04">\n'
                '      <geom name="base_pedestal" type="cylinder" size="0.08 0.04" '
                'mass="4.0" contype="0" conaffinity="0" rgba="0.16 0.20 0.28 1"/>'
            )
            close_count += 1

            arm_specs = [
                _build_joint_spec(
                    comp,
                    f"j_{_sanitize_name(comp.id.value)}",
                    f"act_{_sanitize_name(comp.id.value)}",
                    "hinge",
                )
                for comp in arm_actuators
            ]
            avg_trq = sum(s.max_torque_nm for s in arm_specs) / max(1, len(arm_specs))
            base_link_mass = max(0.05, min(1.1, avg_trq * 0.055))
            armature_val = max(0.002, min(0.025, avg_trq * 0.0012))
            eff_damp = max(0.02, min(0.6, avg_trq * 0.025)) * joint_damping_scale
            eff_fric = max(0.002, min(0.05, avg_trq * 0.002))

            link_lengths = (0.12, 0.22, 0.20, 0.10, 0.09, 0.07)
            prev_len = 0.06
            for idx, (comp, j) in enumerate(zip(arm_actuators, arm_specs, strict=True)):
                safe = _sanitize_name(comp.id.value)
                compiled_joints.append(j)
                actuator_lines.append(
                    f'    <motor name="{j.mj_actuator_name}" joint="{j.mj_joint_name}" '
                    f'ctrllimited="true" ctrlrange="{-j.max_torque_nm:.4f} {j.max_torque_nm:.4f}"/>'
                )
                axis = _axis_vector(comp, idx)
                seg_len = link_lengths[idx % len(link_lengths)]
                radius = max(0.016, 0.032 - idx * 0.0022)
                mass = max(0.035, base_link_mass * (1.0 - idx * 0.10))
                indent = "  " * (idx + 3)
                open_tags.append(
                    f'{indent}<body name="link_{safe}" pos="0 0 {prev_len:.4f}">\n'
                    f'{indent}  <joint name="{j.mj_joint_name}" type="hinge" axis="{axis}" '
                    f'limited="true" range="{j.min_rad:.6f} {j.max_rad:.6f}" '
                    f'damping="{eff_damp:.4f}" armature="{armature_val:.4f}" '
                    f'frictionloss="{eff_fric:.4f}"/>\n'
                    f'{indent}  <geom name="geom_{safe}" type="capsule" '
                    f'fromto="0 0 0 0 0 {seg_len:.4f}" size="{radius:.4f}" '
                    f'mass="{mass:.4f}" condim="3" friction="0.8 0.01 0.002" '
                    f'rgba="0.22 0.45 0.85 1"/>'
                )
                close_count += 1
                prev_len = seg_len
            tip_offset_xyz = (0.0, 0.0, prev_len)
            tip_indent = "  " * (len(arm_actuators) + 3)

        tx, ty, tz = tip_offset_xyz
        avg_arm_trq = (
            sum(j.max_torque_nm for j in compiled_joints) / len(compiled_joints)
            if compiled_joints
            else 5.0
        )
        tool_mass_scale = max(0.12, min(1.0, avg_arm_trq / 10.0))
        flange_mass = max(0.008, 0.06 * tool_mass_scale)
        # Dedicated tool0 flange body so 6-axis Wrist F/T sensor reads exact load wrench.
        open_tags.append(
            f'{tip_indent}<body name="tool0_flange" pos="{tx:.6f} {ty:.6f} {tz:.6f}">\n'
            f'{tip_indent}  <geom name="tool0_ring" type="cylinder" size="0.022 0.006" '
            f'mass="{flange_mass:.4f}" contype="0" conaffinity="0" rgba="0.30 0.34 0.42 1"/>\n'
            f'{tip_indent}  <site name="imu_site" pos="0 0 0"/>\n'
            f'{tip_indent}  <site name="ee_site" pos="0 0 0"/>\n'
            f'{tip_indent}  <site name="wrist_ft_site" pos="0 0 0"/>\n'
            f'{tip_indent}  <site name="range_site" pos="0 0 0" zaxis="1 0 0"/>'
        )
        close_count += 1

        # Attach compliant condim="4" 2-finger parallel gripper when configured.
        if gripper_comps:
            gcomp = gripper_comps[0]
            gsafe = _sanitize_name(gcomp.id.value)
            gj = _build_joint_spec(gcomp, f"j_{gsafe}", f"act_{gsafe}", "gripper")
            compiled_joints.append(gj)
            half_min = max(0.0, gj.min_rad * 0.5)
            half_max = max(half_min + 0.005, gj.max_rad * 0.5)
            actuator_lines.append(
                f'    <motor name="{gj.mj_actuator_name}" joint="{gj.mj_joint_name}" '
                f'ctrllimited="true" ctrlrange="{-gj.max_torque_nm:.4f} {gj.max_torque_nm:.4f}"/>'
            )
            right_joint = f"j_{gsafe}_right"
            equality_lines.append(
                f'    <joint joint1="{gj.mj_joint_name}" joint2="{right_joint}" '
                'polycoef="0 1 0 0 0"/>'
            )
            palm_mass = max(0.015, 0.16 * tool_mass_scale)
            finger_mass = max(0.006, 0.055 * tool_mass_scale)
            pad_attr = (
                f'size="0.016 0.006 0.034" mass="{finger_mass:.4f}" condim="4" '
                'friction="1.8 0.03 0.008" solimp="0.95 0.99 0.001" solref="0.008 1.0" '
                'rgba="0.12 0.68 0.52 1"'
            )
            open_tags.append(
                f'{tip_indent}  <body name="gripper_palm" pos="0 0 0.012">\n'
                f'{tip_indent}    <geom name="gripper_palm_geom" type="box" '
                f'size="0.022 0.048 0.010" mass="{palm_mass:.4f}" rgba="0.25 0.28 0.34 1"/>\n'
                f'{tip_indent}    <body name="gripper_finger_left" pos="0 0.006 0.042">\n'
                f'{tip_indent}      <joint name="{gj.mj_joint_name}" type="slide" axis="0 1 0" '
                f'limited="true" range="{half_min:.6f} {half_max:.6f}" damping="3.0" '
                f'armature="0.005"/>\n'
                f'{tip_indent}      <geom name="finger_left_geom" type="box" {pad_attr}/>\n'
                f"{tip_indent}    </body>\n"
                f'{tip_indent}    <body name="gripper_finger_right" pos="0 -0.006 0.042">\n'
                f'{tip_indent}      <joint name="{right_joint}" type="slide" axis="0 -1 0" '
                f'limited="true" range="{half_min:.6f} {half_max:.6f}" damping="3.0" '
                f'armature="0.005"/>\n'
                f'{tip_indent}      <geom name="finger_right_geom" type="box" {pad_attr}/>\n'
                f"{tip_indent}    </body>\n"
                f"{tip_indent}  </body>"
            )

        for depth in range(close_count, 0, -1):
            open_tags.append(f'{"  " * (depth + 1)}</body>')
        robot_body_lines.append("\n".join(open_tags))

    # Static obstacles, conveyors, and dynamic free bodies.
    obstacle_lines = [_format_obstacle_xml(obs) for obs in obstacles]
    compiled_conveyors: list[CompiledForgeConveyor] = []
    conveyor_lines: list[str] = []
    for conv in conveyors:
        cc, cxml = _format_conveyor_xml(conv)
        compiled_conveyors.append(cc)
        conveyor_lines.append(cxml)

    dynamic_body_map: list[tuple[str, str]] = []
    dynamic_lines: list[str] = []
    for body in dynamic_bodies:
        mj_name, body_xml = _format_dynamic_body_xml(body)
        dynamic_body_map.append((body.id, mj_name))
        dynamic_lines.append(body_xml)

    # Sensors mapped from HIYELX non-actuator components + built-in 6-axis Wrist F/T.
    compiled_sensors: list[CompiledForgeSensor] = []
    sensor_xml_lines: list[str] = [
        '    <accelerometer name="hiyelx_imu_acc" site="imu_site"/>',
        '    <gyro name="hiyelx_imu_gyro" site="imu_site"/>',
        '    <rangefinder name="hiyelx_rangefinder" site="range_site"/>',
        '    <force name="hiyelx_wrist_force" site="wrist_ft_site"/>',
        '    <torque name="hiyelx_wrist_torque" site="wrist_ft_site"/>',
    ]
    for comp in sensor_comps:
        lower_model = comp.model.lower()
        if "imu" in lower_model:
            compiled_sensors.append(
                CompiledForgeSensor(
                    component_id=comp.id.value,
                    model=comp.model,
                    kind="imu",
                    mj_sensor_names=("hiyelx_imu_acc", "hiyelx_imu_gyro"),
                )
            )
        elif "range" in lower_model or "lidar" in lower_model:
            compiled_sensors.append(
                CompiledForgeSensor(
                    component_id=comp.id.value,
                    model=comp.model,
                    kind="range",
                    mj_sensor_names=("hiyelx_rangefinder",),
                    max_range_m=_extract_float(comp, "max_range_m", 4.0),
                )
            )
        elif "encoder" in lower_model:
            compiled_sensors.append(
                CompiledForgeSensor(
                    component_id=comp.id.value,
                    model=comp.model,
                    kind="encoder",
                    mj_sensor_names=(),
                )
            )
        else:
            compiled_sensors.append(
                CompiledForgeSensor(
                    component_id=comp.id.value,
                    model=comp.model,
                    kind="generic",
                    mj_sensor_names=(),
                )
            )

    gx, gy, gz = gravity_xyz
    model_name = escape(_sanitize_name(config.robot.id))
    equality_block = (
        "\n  <equality>\n" + "\n".join(equality_lines) + "\n  </equality>"
        if equality_lines
        else ""
    )
    worldbody_sections = [
        f'    <geom name="floor" type="plane" size="6 6 0.05" condim="4" '
        f'friction="{floor_friction:.4f} 0.015 0.002" rgba="0.88 0.90 0.93 1"/>',
        *robot_body_lines,
        *conveyor_lines,
        *obstacle_lines,
        *dynamic_lines,
    ]

    xml = (
        f'<mujoco model="{model_name}">\n'
        f'  <compiler angle="radian" autolimits="true"/>\n'
        f'  <option timestep="{substep_dt:.6f}" gravity="{gx:.4f} {gy:.4f} {gz:.4f}" '
        'integrator="implicitfast" solver="Newton" iterations="45"/>\n'
        "  <worldbody>\n"
        + "\n".join(worldbody_sections)
        + "\n  </worldbody>\n"
        "  <actuator>\n"
        + "\n".join(actuator_lines)
        + "\n  </actuator>"
        + equality_block
        + "\n  <sensor>\n"
        + "\n".join(sensor_xml_lines)
        + "\n  </sensor>\n"
        "</mujoco>\n"
    )

    return CompiledForgeScene(
        xml=xml,
        archetype=archetype,
        substep_dt=substep_dt,
        joints=tuple(compiled_joints),
        sensors=tuple(compiled_sensors),
        dynamic_body_map=tuple(dynamic_body_map),
        conveyors=tuple(compiled_conveyors),
        chassis_body_name=chassis_body_name,
        ee_site_name="ee_site",
        wrist_ft_site_name="wrist_ft_site",
        urdf_parity_active=urdf_parity_active,
    )
