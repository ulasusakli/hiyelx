"""Deterministic HIYELX RobotConfig + URDF + Working Environment -> MuJoCo MJCF v2 compiler.

All MuJoCo XML schema details stay strictly encapsulated inside ``hiyelx.simulation.forge``.
When a ``KinematicChain`` (parsed from URDF) is provided, joint origins, RPY orientations,
axes, limits, and ``tool_offset_xyz`` compile 1:1 to guarantee sub-millimeter FK parity
between ``HIYELXSolver`` and ``HIYELXForgeBackend``.
"""

from __future__ import annotations

import re
import struct
from dataclasses import dataclass, field
from math import cos, isfinite, pi, sin, sqrt
from pathlib import Path
from typing import TYPE_CHECKING, Literal
from xml.sax.saxutils import escape

from hiyelx.config.v2.models import ComponentDefinition, JointCalibration, RobotConfig
from hiyelx.core.types import ComponentCategory
from hiyelx.design.models import CollisionPrimitiveOverride, MountFrameSpec
from hiyelx.design.physics_profile import ActuatorDynamicsProfile, ContactProfile, PhysicsProfile
from hiyelx.design.urdf_tree import UrdfGeometry, UrdfJoint, UrdfLink
from hiyelx.kinematics.urdf import KinematicChain
from hiyelx.motion.frames import extract_frame_obstacles
from hiyelx.motion.studio_bridge import chain_from_robot_config
from hiyelx.simulation.backend import (
    DynamicBodySpec,
    SceneConveyor,
    SceneObstacle,
    SimulationBackendError,
)

if TYPE_CHECKING:
    from hiyelx.design.package import LoadedRobotDesign

ForgeArchetype = Literal["arm", "diff_drive", "generic"]
ForgeJointKind = Literal["hinge", "gripper", "wheel"]

_ACTUATOR_MODELS = frozenset({"sim.arm", "sim.servo", "sim.bldc", "sim.gripper", "mock.motor"})
_MUJOCO_MESH_SUFFIXES = frozenset({".stl", ".obj"})
_MAX_SINGLE_MESH_BYTES = 10 * 1024 * 1024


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
    bound_joint: str | None = None
    calibration: JointCalibration = field(default_factory=JointCalibration)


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
class CompiledForgeCamera:
    """Mapping between one HIYELX camera mount/view and its MuJoCo ``<camera>`` element."""

    camera_name: str
    mj_camera_name: str
    fovy_deg: float = 60.0
    mount_name: str | None = None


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
    mount_site_names: tuple[tuple[str, str], ...] = ()
    mesh_assets: tuple[tuple[str, bytes], ...] = ()
    design_ref: str | None = None
    cameras: tuple[CompiledForgeCamera, ...] = ()
    light_names: tuple[str, ...] = ()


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


def _resolve_joint_mjcf_dynamics(
    *,
    default_damping: float,
    default_armature: float,
    default_frictionloss: float,
    joint_damping_scale: float,
    actuator_profile: ActuatorDynamicsProfile | None,
) -> tuple[float, float, float]:
    """Resolve effective MJCF joint ``(damping, armature, frictionloss)``."""
    base_damping = (
        actuator_profile.damping_nm_s_rad
        if (actuator_profile is not None and actuator_profile.damping_nm_s_rad is not None)
        else default_damping
    )
    eff_damp = base_damping * joint_damping_scale
    eff_armature = (
        actuator_profile.armature_kg_m2
        if (actuator_profile is not None and actuator_profile.armature_kg_m2 is not None)
        else default_armature
    )
    eff_fric = (
        actuator_profile.frictionloss_nm
        if (actuator_profile is not None and actuator_profile.frictionloss_nm is not None)
        else default_frictionloss
    )
    return (eff_damp, eff_armature, eff_fric)


def _format_contact_attrs(
    contact: ContactProfile | None,
    *,
    default_friction: str,
    default_solimp: str,
    default_solref: str,
) -> str:
    if contact is None:
        return (
            f'friction="{default_friction}" solimp="{default_solimp}" solref="{default_solref}"'
        )
    gf = contact.grasp_friction
    si = contact.solimp
    sr = contact.solref
    return (
        f'friction="{gf[0]:g} {gf[1]:g} {gf[2]:g}" '
        f'solimp="{si[0]:g} {si[1]:g} {si[2]:g}" '
        f'solref="{sr[0]:g} {sr[1]:g}"'
    )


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
    actuator_profile: ActuatorDynamicsProfile | None = None,
) -> CompiledForgeJoint:
    deg2rad = pi / 180.0
    bound_joint = (
        comp.bind_to.joint
        if comp.bind_to is not None and comp.bind_to.joint is not None
        else None
    )
    cal = comp.calibration if comp.calibration is not None else JointCalibration()
    if kind == "gripper":
        min_m = _extract_float(comp, "min_aperture_m", 0.0)
        max_m = _extract_float(comp, "max_aperture_m", 0.08)
        max_force = max(8.0, _extract_float(comp, "max_force_n", 40.0))
        if actuator_profile is not None and actuator_profile.stall_torque_nm is not None:
            max_force = actuator_profile.stall_torque_nm
        g_vel = (
            actuator_profile.no_load_speed_rad_s
            if (actuator_profile is not None and actuator_profile.no_load_speed_rad_s is not None)
            else 0.35
        )
        g_kp = (
            actuator_profile.kp_override
            if (actuator_profile is not None and actuator_profile.kp_override is not None)
            else 420.0
        )
        g_kd = (
            actuator_profile.kd_override
            if (actuator_profile is not None and actuator_profile.kd_override is not None)
            else 24.0
        )
        return CompiledForgeJoint(
            component_id=comp.id.value,
            mj_joint_name=mj_joint_name,
            mj_actuator_name=mj_actuator_name,
            kind="gripper",
            min_rad=min_m,
            max_rad=max_m,
            max_vel_rad_s=g_vel,
            max_torque_nm=max_force,
            initial_rad=max_m,
            kp=g_kp,
            kd=g_kd,
            bound_joint=bound_joint,
            calibration=cal,
        )
    if kind == "wheel":
        max_rpm = _extract_float(comp, "max_rpm", 300.0)
        max_vel = max(1.0, (max_rpm * 2.0 * pi) / 60.0)
        max_trq = max(0.5, _extract_float(comp, "max_torque_nm", 4.0))
        if actuator_profile is not None and actuator_profile.stall_torque_nm is not None:
            max_trq = actuator_profile.stall_torque_nm
        if actuator_profile is not None and actuator_profile.no_load_speed_rad_s is not None:
            max_vel = actuator_profile.no_load_speed_rad_s
        w_kp = (
            actuator_profile.kp_override
            if (actuator_profile is not None and actuator_profile.kp_override is not None)
            else 8.0
        )
        w_kd = (
            actuator_profile.kd_override
            if (actuator_profile is not None and actuator_profile.kd_override is not None)
            else 1.2
        )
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
            kp=w_kp,
            kd=w_kd,
            bound_joint=bound_joint,
            calibration=cal,
        )
    if urdf_lower is not None and urdf_upper is not None:
        min_rad, max_rad = urdf_lower, urdf_upper
    elif "min_position_rad" in comp.settings or "max_position_rad" in comp.settings:
        min_rad = _extract_float(comp, "min_position_rad", -pi)
        max_rad = _extract_float(comp, "max_position_rad", pi)
        if not cal.is_identity:
            min_rad, max_rad = cal.hardware_limits_to_logical_rad(min_rad, max_rad)
    else:
        min_rad = _extract_float(comp, "min_angle_deg", -180.0) * deg2rad
        max_rad = _extract_float(comp, "max_angle_deg", 180.0) * deg2rad
        if not cal.is_identity:
            min_rad, max_rad = cal.hardware_limits_to_logical_rad(min_rad, max_rad)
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

    if actuator_profile is not None and actuator_profile.stall_torque_nm is not None:
        max_trq = actuator_profile.stall_torque_nm
    if actuator_profile is not None and actuator_profile.no_load_speed_rad_s is not None:
        max_vel = actuator_profile.no_load_speed_rad_s

    init_rad = _extract_float(comp, "home_rad", 0.5 * (min_rad + max_rad))
    init_rad = max(min_rad, min(max_rad, init_rad))
    eff_kp = (
        actuator_profile.kp_override
        if (actuator_profile is not None and actuator_profile.kp_override is not None)
        else max(4.5, max_trq * 3.2)
    )
    eff_kd = (
        actuator_profile.kd_override
        if (actuator_profile is not None and actuator_profile.kd_override is not None)
        else max(0.55, max_trq * 0.32)
    )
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
        kp=eff_kp,
        kd=eff_kd,
        bound_joint=bound_joint,
        calibration=cal,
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


def _format_collision_override_geom(
    geom_name: str,
    override: CollisionPrimitiveOverride,
    *,
    is_root: bool,
    has_visual_mesh: bool,
    contact: ContactProfile | None = None,
) -> str:
    ox, oy, oz = override.origin_xyz
    qw, qx, qy, qz = _rpy_to_quat_wxyz(*override.origin_rpy)
    contact_attr = 'contype="0" conaffinity="0"' if is_root else 'contype="1" conaffinity="1"'
    rgba = "0.22 0.45 0.85 0.18" if has_visual_mesh else "0.22 0.45 0.85 0.92"
    if override.shape == "box":
        sx, sy, sz = override.size_xyz
        size_attr = f'type="box" size="{sx * 0.5:.6f} {sy * 0.5:.6f} {sz * 0.5:.6f}"'
    elif override.shape == "sphere":
        size_attr = f'type="sphere" size="{override.radius_m:.6f}"'
    elif override.shape == "cylinder":
        size_attr = f'type="cylinder" size="{override.radius_m:.6f} {override.length_m * 0.5:.6f}"'
    else:
        size_attr = f'type="capsule" size="{override.radius_m:.6f} {override.length_m * 0.5:.6f}"'
    c_attrs = _format_contact_attrs(
        contact,
        default_friction="1.1 0.02 0.005",
        default_solimp="0.95 0.99 0.001",
        default_solref="0.01 1.0",
    )
    return (
        f'<geom name="{geom_name}" {size_attr} '
        f'pos="{ox:.6f} {oy:.6f} {oz:.6f}" quat="{qw:.6f} {qx:.6f} {qy:.6f} {qz:.6f}" '
        f'{contact_attr} condim="4" {c_attrs} rgba="{rgba}"/>'
    )


def _format_urdf_primitive_geom(
    geom_name: str,
    geom: UrdfGeometry,
    *,
    is_collision: bool,
    is_root: bool,
    has_visual_mesh: bool,
    contact: ContactProfile | None = None,
) -> str | None:
    if geom.kind == "mesh":
        return None
    ox, oy, oz = geom.origin_xyz
    qw, qx, qy, qz = _rpy_to_quat_wxyz(*geom.origin_rpy)
    if geom.kind == "box":
        sx, sy, sz = geom.size_xyz
        shape_attr = f'type="box" size="{sx * 0.5:.6f} {sy * 0.5:.6f} {sz * 0.5:.6f}"'
    elif geom.kind == "sphere":
        shape_attr = f'type="sphere" size="{geom.radius_m:.6f}"'
    else:
        shape_attr = f'type="cylinder" size="{geom.radius_m:.6f} {geom.length_m * 0.5:.6f}"'
    if is_collision:
        contact_attr = 'contype="0" conaffinity="0"' if is_root else 'contype="1" conaffinity="1"'
        rgba = "0.22 0.45 0.85 0.18" if has_visual_mesh else "0.22 0.45 0.85 0.92"
        c_attrs = _format_contact_attrs(
            contact,
            default_friction="1.1 0.02 0.005",
            default_solimp="0.95 0.99 0.001",
            default_solref="0.01 1.0",
        )
        return (
            f'<geom name="{geom_name}" {shape_attr} '
            f'pos="{ox:.6f} {oy:.6f} {oz:.6f}" quat="{qw:.6f} {qx:.6f} {qy:.6f} {qz:.6f}" '
            f'{contact_attr} condim="4" {c_attrs} rgba="{rgba}"/>'
        )
    return (
        f'<geom name="{geom_name}" {shape_attr} '
        f'pos="{ox:.6f} {oy:.6f} {oz:.6f}" quat="{qw:.6f} {qx:.6f} {qy:.6f} {qz:.6f}" '
        f'contype="0" conaffinity="0" rgba="0.68 0.74 0.84 1"/>'
    )


def _select_design_ee_target(design: LoadedRobotDesign) -> tuple[str, tuple[float, float, float]]:
    for mount in design.manifest.mounts:
        if mount.name == "tool0":
            return (mount.parent_link, mount.origin_xyz)
    link_names = set(design.tree.link_names)
    for spec in design.manifest.kinematic_groups.values():
        if spec.role == "manipulator":
            if spec.end_effector_link is not None and spec.end_effector_link in link_names:
                return (spec.end_effector_link, (0.0, 0.0, 0.0))
            last_j = design.tree.joint_by_name(spec.joints[-1])
            return (last_j.child_link, (0.0, 0.0, 0.0))
    if design.tree.actuated_joints:
        return (design.tree.actuated_joints[-1].child_link, (0.0, 0.0, 0.0))
    return (design.tree.root_link, (0.0, 0.0, 0.0))


def _match_design_components(
    design: LoadedRobotDesign,
    actuators: list[ComponentDefinition],
) -> dict[str, ComponentDefinition]:
    matched: dict[str, ComponentDefinition] = {}
    joint_names = {j.name for j in design.tree.joints}
    for comp in actuators:
        if (
            comp.bind_to is not None
            and comp.bind_to.joint is not None
            and comp.bind_to.joint in joint_names
            and comp.bind_to.joint not in matched
        ):
            matched[comp.bind_to.joint] = comp
    for comp in actuators:
        if comp.bind_to is not None:
            continue
        if comp.id.value in joint_names and comp.id.value not in matched:
            matched[comp.id.value] = comp
    if not matched and len(actuators) == len(design.tree.actuated_joints):
        for urdf_j, comp in zip(design.tree.actuated_joints, actuators, strict=True):
            matched[urdf_j.name] = comp
    return matched


def _ensure_binary_stl(raw: bytes) -> bytes | None:
    """Normalize binary or ASCII STL bytes into valid binary STL for MuJoCo ``stl_decoder``."""
    if len(raw) >= 84:
        tri_count = int(struct.unpack_from("<I", raw, 80)[0])
        if 1 <= tri_count <= 200_000 and len(raw) == 84 + 50 * tri_count:
            return raw

    try:
        text = raw.decode("utf-8", errors="strict")
    except UnicodeDecodeError:
        return None
    if "vertex" not in text.lower():
        return None

    triangles: list[tuple[tuple[float, float, float], list[tuple[float, float, float]]]] = []
    cur_normal: tuple[float, float, float] = (0.0, 0.0, 0.0)
    cur_verts: list[tuple[float, float, float]] = []
    for line in text.splitlines():
        parts = line.strip().split()
        if not parts:
            continue
        head = parts[0].lower()
        if head == "facet" and len(parts) >= 5 and parts[1].lower() == "normal":
            try:
                cur_normal = (float(parts[2]), float(parts[3]), float(parts[4]))
            except ValueError:
                cur_normal = (0.0, 0.0, 0.0)
            cur_verts = []
        elif head == "vertex" and len(parts) >= 4:
            try:
                v = (float(parts[1]), float(parts[2]), float(parts[3]))
            except ValueError:
                continue
            if all(isfinite(c) for c in v):
                cur_verts.append(v)
                if len(cur_verts) == 3:
                    triangles.append((cur_normal, list(cur_verts)))
                    cur_verts = []

    if not (1 <= len(triangles) <= 200_000):
        return None
    header = b"HIYELX Forge normalized binary STL".ljust(80, b"\x00")[:80]
    chunks = [header, struct.pack("<I", len(triangles))]
    for normal, verts in triangles:
        chunks.append(
            struct.pack(
                "<12fH",
                normal[0],
                normal[1],
                normal[2],
                verts[0][0],
                verts[0][1],
                verts[0][2],
                verts[1][0],
                verts[1][1],
                verts[1][2],
                verts[2][0],
                verts[2][1],
                verts[2][2],
                0,
            )
        )
    return b"".join(chunks)


def _compile_design_tree_bodies(
    design: LoadedRobotDesign,
    actuators: list[ComponentDefinition],
    *,
    joint_damping_scale: float,
    physics_profile: PhysicsProfile | None = None,
) -> tuple[
    list[str],
    list[str],
    list[str],
    list[CompiledForgeJoint],
    list[tuple[str, str]],
    list[tuple[str, bytes]],
    str | None,
    list[CompiledForgeCamera],
]:
    """Recursively compile a branching ``LoadedRobotDesign`` into MuJoCo MJCF bodies."""
    matched_comps = _match_design_components(design, actuators)
    mobile_base_joints: set[str] = set()
    gripper_links: set[str] = set()
    for gspec in design.manifest.kinematic_groups.values():
        if gspec.role == "mobile_base":
            mobile_base_joints.update(gspec.joints)
        elif gspec.role == "gripper":
            for jname in gspec.joints:
                gripper_links.add(design.tree.joint_by_name(jname).child_link)
            if gspec.end_effector_link is not None:
                gripper_links.add(gspec.end_effector_link)

    mounts_by_link: dict[str, list[MountFrameSpec]] = {}
    for mount in design.manifest.mounts:
        mounts_by_link.setdefault(mount.parent_link, []).append(mount)

    ee_link, ee_offset = _select_design_ee_target(design)

    compiled_joints: list[CompiledForgeJoint] = []
    actuator_lines: list[str] = []
    asset_lines: list[str] = []
    mesh_assets: list[tuple[str, bytes]] = []
    mesh_asset_registry: dict[str, tuple[str, str]] = {}
    mount_site_names: list[tuple[str, str]] = []
    compiled_cameras: list[CompiledForgeCamera] = []
    body_lines: list[str] = []
    used_body_names: set[str] = set()
    used_geom_names: set[str] = set()
    used_cam_names: set[str] = set()
    chassis_body_name: str | None = None

    def _unique_name(base: str, used: set[str]) -> str:
        candidate = _sanitize_name(base)
        if candidate not in used:
            used.add(candidate)
            return candidate
        idx = 2
        while f"{candidate}_{idx}" in used:
            idx += 1
        final = f"{candidate}_{idx}"
        used.add(final)
        return final

    def _register_visual_mesh(rel_posix: str, scale: tuple[float, float, float]) -> str | None:
        resolved_path = (design.root_dir / rel_posix).resolve()
        if not resolved_path.is_file():
            return None
        suffix = resolved_path.suffix.lower()
        if suffix not in _MUJOCO_MESH_SUFFIXES:
            return None
        size_bytes = resolved_path.stat().st_size
        if size_bytes <= 0 or size_bytes > _MAX_SINGLE_MESH_BYTES:
            return None
        cache_key = f"{rel_posix}|{scale[0]:.6f},{scale[1]:.6f},{scale[2]:.6f}"
        existing = mesh_asset_registry.get(cache_key)
        if existing is not None:
            return existing[0]
        idx = len(mesh_asset_registry)
        stem = _sanitize_name(Path(rel_posix).stem)
        mj_mesh_name = f"m_{idx}_{stem}"
        asset_file = f"mesh_{idx}_{stem}{suffix}"
        raw_bytes = resolved_path.read_bytes()
        if suffix == ".stl":
            normalized_stl = _ensure_binary_stl(raw_bytes)
            if normalized_stl is None:
                return None
            raw_bytes = normalized_stl
        mesh_assets.append((asset_file, raw_bytes))
        sx, sy, sz = scale
        asset_lines.append(
            f'    <mesh name="{mj_mesh_name}" file="{asset_file}" '
            f'scale="{sx:.6f} {sy:.6f} {sz:.6f}"/>'
        )
        mesh_asset_registry[cache_key] = (mj_mesh_name, asset_file)
        return mj_mesh_name

    def _emit_link(
        link: UrdfLink,
        incoming_joint: UrdfJoint | None,
        depth: int,
    ) -> None:
        nonlocal chassis_body_name
        indent = "  " * depth
        is_root = incoming_joint is None
        mj_body = _unique_name(f"link_{link.name}", used_body_names)
        if is_root and design.manifest.floating_base:
            chassis_body_name = mj_body

        if incoming_joint is None:
            pos_str = "0.000000 0.000000 0.000000"
            quat_str = "1.000000 0.000000 0.000000 0.000000"
        else:
            ox, oy, oz = incoming_joint.origin_xyz
            qw, qx, qy, qz = _rpy_to_quat_wxyz(*incoming_joint.origin_rpy)
            pos_str = f"{ox:.6f} {oy:.6f} {oz:.6f}"
            quat_str = f"{qw:.6f} {qx:.6f} {qy:.6f} {qz:.6f}"

        body_lines.append(f'{indent}<body name="{mj_body}" pos="{pos_str}" quat="{quat_str}">')

        if is_root and design.manifest.floating_base:
            body_lines.append(f'{indent}  <freejoint name="design_freejoint"/>')

        # Explicit positive-definite inertial keeps MuJoCo stable even with open STL shells.
        mass = (
            max(0.015, link.inertial.mass_kg)
            if link.inertial is not None
            else (2.0 if is_root else 0.15)
        )
        com_x, com_y, com_z = (
            link.inertial.origin_xyz if link.inertial is not None else (0.0, 0.0, 0.0)
        )
        diag_i = max(1e-5, mass * 0.0012)
        body_lines.append(
            f'{indent}  <inertial pos="{com_x:.6f} {com_y:.6f} {com_z:.6f}" '
            f'mass="{mass:.4f}" diaginertia="{diag_i:.6f} {diag_i:.6f} {diag_i:.6f}"/>'
        )

        # Actuated or passive URDF joint
        if incoming_joint is not None and incoming_joint.is_actuated:
            comp = matched_comps.get(incoming_joint.name)
            ax, ay, az = incoming_joint.axis_xyz
            mj_jtype = "slide" if incoming_joint.joint_type == "prismatic" else "hinge"
            if comp is not None:
                safe_c = _sanitize_name(comp.id.value)
                is_wheel = incoming_joint.joint_type == "continuous" and (
                    incoming_joint.name in mobile_base_joints
                    or "wheel" in incoming_joint.name.lower()
                    or "wheel" in comp.id.value.lower()
                )
                j_kind: ForgeJointKind = "wheel" if is_wheel else "hinge"
                urdf_lo = (
                    None
                    if incoming_joint.joint_type == "continuous"
                    else incoming_joint.lower
                )
                urdf_hi = (
                    None
                    if incoming_joint.joint_type == "continuous"
                    else incoming_joint.upper
                )
                act_prof = (
                    physics_profile.for_joint(incoming_joint.name, component_id=comp.id.value)
                    if physics_profile is not None
                    else None
                )
                spec = _build_joint_spec(
                    comp,
                    f"j_{safe_c}",
                    f"act_{safe_c}",
                    j_kind,
                    urdf_lower=urdf_lo,
                    urdf_upper=urdf_hi,
                    urdf_max_vel=incoming_joint.max_velocity,
                    urdf_max_effort=incoming_joint.max_effort,
                    actuator_profile=act_prof,
                )
                compiled_joints.append(spec)
                actuator_lines.append(
                    f'    <motor name="{spec.mj_actuator_name}" joint="{spec.mj_joint_name}" '
                    f'ctrllimited="true" ctrlrange="{-spec.max_torque_nm:.4f} '
                    f'{spec.max_torque_nm:.4f}"/>'
                )
                eff_damp, armature_val, eff_fric = _resolve_joint_mjcf_dynamics(
                    default_damping=max(0.02, min(0.5, spec.max_torque_nm * 0.025)),
                    default_armature=max(0.002, min(0.025, spec.max_torque_nm * 0.0012)),
                    default_frictionloss=max(0.002, min(0.05, spec.max_torque_nm * 0.002)),
                    joint_damping_scale=joint_damping_scale,
                    actuator_profile=act_prof,
                )
                limit_attr = (
                    'limited="false"'
                    if incoming_joint.joint_type == "continuous"
                    else f'limited="true" range="{spec.min_rad:.6f} {spec.max_rad:.6f}"'
                )
                body_lines.append(
                    f'{indent}  <joint name="{spec.mj_joint_name}" type="{mj_jtype}" '
                    f'axis="{ax:.6f} {ay:.6f} {az:.6f}" {limit_attr} '
                    f'damping="{eff_damp:.4f}" armature="{armature_val:.4f}" '
                    f'frictionloss="{eff_fric:.4f}"/>'
                )
            else:
                passive_j = _sanitize_name(f"passive_{incoming_joint.name}")
                passive_prof = (
                    physics_profile.joints.get(incoming_joint.name)
                    if physics_profile is not None
                    else None
                )
                p_damp, p_arm, p_fric = _resolve_joint_mjcf_dynamics(
                    default_damping=0.25,
                    default_armature=0.005,
                    default_frictionloss=0.0,
                    joint_damping_scale=joint_damping_scale,
                    actuator_profile=passive_prof,
                )
                p_fric_attr = f' frictionloss="{p_fric:.4f}"' if p_fric > 0.0 else ""
                limit_attr = (
                    'limited="false"'
                    if incoming_joint.joint_type == "continuous"
                    else f'limited="true" range="{incoming_joint.lower:.6f} '
                    f'{incoming_joint.upper:.6f}"'
                )
                body_lines.append(
                    f'{indent}  <joint name="{passive_j}" type="{mj_jtype}" '
                    f'axis="{ax:.6f} {ay:.6f} {az:.6f}" {limit_attr} '
                    f'damping="{p_damp:.4f}" armature="{p_arm:.4f}"{p_fric_attr}/>'
                )

        # Visual STL/OBJ meshes (STRICTLY contype="0" conaffinity="0", never collision!)
        visual_mesh_emitted = False
        for v_idx, vgeom in enumerate(link.visuals):
            if vgeom.kind == "mesh" and vgeom.mesh_filename is not None:
                mj_mesh_name = _register_visual_mesh(vgeom.mesh_filename, vgeom.mesh_scale)
                if mj_mesh_name is not None:
                    gname = _unique_name(f"vis_{link.name}_{v_idx}", used_geom_names)
                    vox, voy, voz = vgeom.origin_xyz
                    vqw, vqx, vqy, vqz = _rpy_to_quat_wxyz(*vgeom.origin_rpy)
                    body_lines.append(
                        f'{indent}  <geom name="{gname}" type="mesh" mesh="{mj_mesh_name}" '
                        f'pos="{vox:.6f} {voy:.6f} {voz:.6f}" '
                        f'quat="{vqw:.6f} {vqx:.6f} {vqy:.6f} {vqz:.6f}" '
                        f'contype="0" conaffinity="0" rgba="0.72 0.78 0.88 1"/>'
                    )
                    visual_mesh_emitted = True

        # Collision geometry: ALWAYS convex primitives (override > primitive URDF > safe fallback)
        override = design.manifest.collision_overrides.get(link.name)
        is_gripper_link = link.name in gripper_links or any(
            tok in link.name.lower() for tok in ("jaw", "finger", "gripper", "pad")
        )
        link_contact = (
            physics_profile.contact if (physics_profile is not None and is_gripper_link) else None
        )
        collision_emitted = False
        if override is not None:
            cname = _unique_name(f"col_{link.name}", used_geom_names)
            body_lines.append(
                f"{indent}  "
                + _format_collision_override_geom(
                    cname,
                    override,
                    is_root=is_root and not design.manifest.floating_base,
                    has_visual_mesh=visual_mesh_emitted,
                    contact=link_contact,
                )
            )
            collision_emitted = True
        else:
            for c_idx, cgeom in enumerate(link.collisions):
                cname = _unique_name(f"col_{link.name}_{c_idx}", used_geom_names)
                cxml = _format_urdf_primitive_geom(
                    cname,
                    cgeom,
                    is_collision=True,
                    is_root=is_root and not design.manifest.floating_base,
                    has_visual_mesh=visual_mesh_emitted,
                    contact=link_contact,
                )
                if cxml is not None:
                    body_lines.append(f"{indent}  {cxml}")
                    collision_emitted = True

        if not collision_emitted:
            # Primitive visual fallback or safe convex capsule toward first child
            children = design.tree.children_of(link.name)
            span = children[0].origin_xyz if children else (0.0, 0.0, 0.0)
            cname = _unique_name(f"col_{link.name}", used_geom_names)
            dx, dy, dz = span
            dist = sqrt(dx * dx + dy * dy + dz * dz)
            contact_attr = (
                'contype="0" conaffinity="0"'
                if (is_root and not design.manifest.floating_base)
                else 'contype="1" conaffinity="1"'
            )
            rgba = "0.22 0.45 0.85 0.18" if visual_mesh_emitted else "0.22 0.45 0.85 0.92"
            if dist >= 0.015:
                body_lines.append(
                    f'{indent}  <geom name="{cname}" type="capsule" '
                    f'fromto="0 0 0 {dx:.6f} {dy:.6f} {dz:.6f}" size="0.018" '
                    f'{contact_attr} condim="4" friction="1.0 0.02 0.005" rgba="{rgba}"/>'
                )
            else:
                body_lines.append(
                    f'{indent}  <geom name="{cname}" type="sphere" size="0.016" '
                    f'{contact_attr} condim="4" friction="1.0 0.02 0.005" rgba="{rgba}"/>'
                )

        # Named HIYELX mount sites (and offscreen <camera> nodes for vision mounts)
        for mount in mounts_by_link.get(link.name, ()):
            site_name = f"mount_{_sanitize_name(mount.name)}"
            mox, moy, moz = mount.origin_xyz
            mqw, mqx, mqy, mqz = _rpy_to_quat_wxyz(*mount.origin_rpy)
            body_lines.append(
                f'{indent}  <site name="{site_name}" pos="{mox:.6f} {moy:.6f} {moz:.6f}" '
                f'quat="{mqw:.6f} {mqx:.6f} {mqy:.6f} {mqz:.6f}" '
                f'size="0.008" rgba="0.10 0.80 0.52 0.9"/>'
            )
            mount_site_names.append((mount.name, site_name))
            if "vision" in mount.accepted_categories:
                mj_cam_name = _unique_name(f"cam_{mount.name}", used_cam_names)
                body_lines.append(
                    f'{indent}  <camera name="{mj_cam_name}" '
                    f'pos="{mox:.6f} {moy:.6f} {moz:.6f}" '
                    f'quat="{mqw:.6f} {mqx:.6f} {mqy:.6f} {mqz:.6f}" fovy="60"/>'
                )
                compiled_cameras.append(
                    CompiledForgeCamera(
                        camera_name=mount.name,
                        mj_camera_name=mj_cam_name,
                        fovy_deg=60.0,
                        mount_name=mount.name,
                    )
                )

        # Core HIYELX sensor & end-effector sites on the selected EE link
        if link.name == ee_link:
            ex, ey, ez = ee_offset
            body_lines.append(f'{indent}  <site name="imu_site" pos="{ex:.6f} {ey:.6f} {ez:.6f}"/>')
            body_lines.append(f'{indent}  <site name="ee_site" pos="{ex:.6f} {ey:.6f} {ez:.6f}"/>')
            body_lines.append(
                f'{indent}  <site name="wrist_ft_site" pos="{ex:.6f} {ey:.6f} {ez:.6f}"/>'
            )
            body_lines.append(
                f'{indent}  <site name="range_site" pos="{ex:.6f} {ey:.6f} {ez:.6f}" '
                'zaxis="1 0 0"/>'
            )
            ee_cam_name = _unique_name("cam_ee", used_cam_names)
            body_lines.append(
                f'{indent}  <camera name="{ee_cam_name}" pos="{ex:.6f} {ey:.6f} {ez:.6f}" '
                'fovy="60"/>'
            )
            compiled_cameras.append(
                CompiledForgeCamera(
                    camera_name="ee_camera",
                    mj_camera_name=ee_cam_name,
                    fovy_deg=60.0,
                )
            )

        for child_joint in design.tree.children_of(link.name):
            child_link = design.tree.link_by_name(child_joint.child_link)
            _emit_link(child_link, child_joint, depth + 1)

        body_lines.append(f"{indent}</body>")

    root_link = design.tree.link_by_name(design.tree.root_link)
    _emit_link(root_link, None, depth=2)
    return (
        body_lines,
        actuator_lines,
        asset_lines,
        compiled_joints,
        mount_site_names,
        mesh_assets,
        chassis_body_name,
        compiled_cameras,
    )


def compile_design_to_mjcf(
    design: LoadedRobotDesign,
    config: RobotConfig,
    *,
    physics_profile: PhysicsProfile | None = None,
    obstacles: tuple[SceneObstacle, ...] = (),
    conveyors: tuple[SceneConveyor, ...] = (),
    dynamic_bodies: tuple[DynamicBodySpec, ...] = (),
    substep_dt: float = 0.002,
    gravity_xyz: tuple[float, float, float] = (0.0, 0.0, -9.81),
    floor_friction: float = 1.0,
    joint_damping_scale: float = 1.0,
) -> CompiledForgeScene:
    """Compile a single-source ``LoadedRobotDesign`` + ``RobotConfig`` into MJCF XML."""
    return compile_robot_to_mjcf(
        config,
        design=design,
        physics_profile=physics_profile,
        obstacles=obstacles,
        conveyors=conveyors,
        dynamic_bodies=dynamic_bodies,
        substep_dt=substep_dt,
        gravity_xyz=gravity_xyz,
        floor_friction=floor_friction,
        joint_damping_scale=joint_damping_scale,
    )


def compile_robot_to_mjcf(
    config: RobotConfig,
    *,
    kinematic_chain: KinematicChain | None = None,
    design: LoadedRobotDesign | None = None,
    physics_profile: PhysicsProfile | None = None,
    obstacles: tuple[SceneObstacle, ...] = (),
    conveyors: tuple[SceneConveyor, ...] = (),
    dynamic_bodies: tuple[DynamicBodySpec, ...] = (),
    substep_dt: float = 0.002,
    gravity_xyz: tuple[float, float, float] = (0.0, 0.0, -9.81),
    floor_friction: float = 1.0,
    joint_damping_scale: float = 1.0,
) -> CompiledForgeScene:
    """Compile a HIYELX ``RobotConfig`` (+ optional RobotDesign or URDF chain) into MJCF XML."""
    effective_profile: PhysicsProfile | None = (
        physics_profile
        if physics_profile is not None
        else (design.physics_profile if design is not None else None)
    )
    actuators = [c for c in config.components if _is_actuator_component(c)]
    sensor_comps = [c for c in config.components if not _is_actuator_component(c)]
    archetype = _detect_archetype(actuators)

    compiled_joints: list[CompiledForgeJoint] = []
    actuator_lines: list[str] = []
    asset_lines: list[str] = []
    equality_lines: list[str] = []
    robot_body_lines: list[str] = []
    mount_site_names: list[tuple[str, str]] = []
    mesh_assets: list[tuple[str, bytes]] = []
    compiled_cameras: list[CompiledForgeCamera] = []
    chassis_body_name: str | None = None
    urdf_parity_active = False
    design_ref: str | None = None

    if design is not None:
        from hiyelx.design.package import validate_bindings_against_design

        bind_errors = list(validate_bindings_against_design(config, design))
        actuated_set = {j.name for j in design.tree.actuated_joints}
        all_set = {j.name for j in design.tree.joints}
        for comp in config.components:
            if (
                comp.bind_to is not None
                and comp.bind_to.joint is not None
                and comp.bind_to.joint in all_set
                and comp.category is ComponentCategory.ACTUATOR
                and comp.bind_to.joint not in actuated_set
            ):
                bind_errors.append(
                    f"actuator component {comp.id.value!r} cannot bind to non-actuated "
                    f"URDF joint {comp.bind_to.joint!r}"
                )
        if bind_errors:
            raise SimulationBackendError("; ".join(bind_errors))
        urdf_parity_active = True
        design_ref = design.manifest.qualified_ref
        if design.manifest.archetype in {"amr_diff", "amr_skid"}:
            archetype = "diff_drive"
        elif design.manifest.archetype in {"arm", "bimanual", "mobile_manipulator", "gimbal"}:
            archetype = "arm"
        else:
            archetype = _detect_archetype(actuators)
        (
            robot_body_lines,
            actuator_lines,
            asset_lines,
            compiled_joints,
            mount_site_names,
            mesh_assets,
            chassis_body_name,
            compiled_cameras,
        ) = _compile_design_tree_bodies(
            design,
            actuators,
            joint_damping_scale=joint_damping_scale,
            physics_profile=effective_profile,
        )
    elif archetype == "diff_drive":
        chassis_body_name = "rover_chassis"
        left_comp = next(c for c in actuators if "left_wheel" in c.id.value.lower())
        right_comp = next(c for c in actuators if "right_wheel" in c.id.value.lower())
        extra_actuators = [c for c in actuators if c not in (left_comp, right_comp)]

        left_prof = (
            effective_profile.for_joint(
                (left_comp.bind_to.joint if left_comp.bind_to else None) or left_comp.id.value,
                component_id=left_comp.id.value,
            )
            if effective_profile is not None
            else None
        )
        right_prof = (
            effective_profile.for_joint(
                (right_comp.bind_to.joint if right_comp.bind_to else None) or right_comp.id.value,
                component_id=right_comp.id.value,
            )
            if effective_profile is not None
            else None
        )
        left_j = _build_joint_spec(
            left_comp,
            f"j_{_sanitize_name(left_comp.id.value)}",
            f"act_{_sanitize_name(left_comp.id.value)}",
            "wheel",
            actuator_profile=left_prof,
        )
        right_j = _build_joint_spec(
            right_comp,
            f"j_{_sanitize_name(right_comp.id.value)}",
            f"act_{_sanitize_name(right_comp.id.value)}",
            "wheel",
            actuator_profile=right_prof,
        )
        compiled_joints.extend([left_j, right_j])
        for j in (left_j, right_j):
            actuator_lines.append(
                f'    <motor name="{j.mj_actuator_name}" joint="{j.mj_joint_name}" '
                f'ctrllimited="true" ctrlrange="{-j.max_torque_nm:.4f} {j.max_torque_nm:.4f}"/>'
            )

        l_damp, l_arm, l_fric = _resolve_joint_mjcf_dynamics(
            default_damping=0.08,
            default_armature=0.01,
            default_frictionloss=0.0,
            joint_damping_scale=joint_damping_scale,
            actuator_profile=left_prof,
        )
        r_damp, r_arm, r_fric = _resolve_joint_mjcf_dynamics(
            default_damping=0.08,
            default_armature=0.01,
            default_frictionloss=0.0,
            joint_damping_scale=joint_damping_scale,
            actuator_profile=right_prof,
        )
        l_damp = max(0.01, l_damp) if left_prof is None else l_damp
        r_damp = max(0.01, r_damp) if right_prof is None else r_damp
        l_fric_attr = f' frictionloss="{l_fric:.4f}"' if l_fric > 0.0 else ""
        r_fric_attr = f' frictionloss="{r_fric:.4f}"' if r_fric > 0.0 else ""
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
            '      <camera name="cam_ee" pos="0.18 0 0.06" xyaxes="0 -1 0 0 0 1" fovy="60"/>\n'
            '      <body name="left_wheel_body" pos="0.0 0.145 -0.02">\n'
            f'        <joint name="{left_j.mj_joint_name}" type="hinge" axis="0 1 0" '
            f'damping="{l_damp:.4f}" armature="{l_arm:g}"{l_fric_attr}/>\n'
            '        <geom name="left_wheel_geom" type="cylinder" size="0.075 0.022" '
            'quat="0.707107 0.707107 0 0" mass="0.35" condim="4" friction="1.4 0.02 0.005" '
            'solref="0.015 1.2" rgba="0.12 0.14 0.18 1"/>\n'
            "      </body>\n"
            '      <body name="right_wheel_body" pos="0.0 -0.145 -0.02">\n'
            f'        <joint name="{right_j.mj_joint_name}" type="hinge" axis="0 1 0" '
            f'damping="{r_damp:.4f}" armature="{r_arm:g}"{r_fric_attr}/>\n'
            '        <geom name="right_wheel_geom" type="cylinder" size="0.075 0.022" '
            'quat="0.707107 0.707107 0 0" mass="0.35" condim="4" friction="1.4 0.02 0.005" '
            'solref="0.015 1.2" rgba="0.12 0.14 0.18 1"/>\n'
            "      </body>\n"
            "    </body>"
        )

        for idx, extra in enumerate(extra_actuators):
            extra_prof = (
                effective_profile.for_joint(
                    (extra.bind_to.joint if extra.bind_to else None) or extra.id.value,
                    component_id=extra.id.value,
                )
                if effective_profile is not None
                else None
            )
            j = _build_joint_spec(
                extra,
                f"j_{_sanitize_name(extra.id.value)}",
                f"act_{_sanitize_name(extra.id.value)}",
                "hinge",
                actuator_profile=extra_prof,
            )
            compiled_joints.append(j)
            actuator_lines.append(
                f'    <motor name="{j.mj_actuator_name}" joint="{j.mj_joint_name}" '
                f'ctrllimited="true" ctrlrange="{-j.max_torque_nm:.4f} {j.max_torque_nm:.4f}"/>'
            )
            e_damp, e_arm, e_fric = _resolve_joint_mjcf_dynamics(
                default_damping=0.3,
                default_armature=0.0,
                default_frictionloss=0.0,
                joint_damping_scale=joint_damping_scale,
                actuator_profile=extra_prof,
            )
            e_extra = ""
            if e_arm > 0.0:
                e_extra += f' armature="{e_arm:.4f}"'
            if e_fric > 0.0:
                e_extra += f' frictionloss="{e_fric:.4f}"'
            robot_body_lines.append(
                f'    <body name="aux_{idx}" pos="0 0 {0.25 + idx * 0.05:.3f}">\n'
                f'      <joint name="{j.mj_joint_name}" type="hinge" axis="0 0 1" '
                f'limited="true" range="{j.min_rad:.6f} {j.max_rad:.6f}" '
                f'damping="{e_damp:g}"{e_extra}/>\n'
                '      <geom type="sphere" size="0.015" mass="0.05" contype="0" conaffinity="0"/>\n'
                "    </body>"
            )
    else:
        arm_actuators = [c for c in actuators if c.model != "sim.gripper"]
        gripper_comps = [
            c
            for c in actuators
            if c.model == "sim.gripper" and (c.frame is None or c.frame.parent != "world")
        ]
        comp_by_id = {c.id.value: c for c in arm_actuators}
        is_integrated_arm = len(arm_actuators) == 1 and (
            arm_actuators[0].model == "sim.arm" or arm_actuators[0].model.startswith("arm.")
        )
        effective_chain = (
            kinematic_chain
            if kinematic_chain is not None
            else (chain_from_robot_config(config) if is_integrated_arm else None)
        )

        open_tags: list[str] = []
        close_count = 0

        # Use exact 1:1 URDF KinematicChain transforms when available and compatible.
        use_urdf_chain = (
            effective_chain is not None
            and len(effective_chain.joints) > 0
            and (len(effective_chain.joints) == len(arm_actuators) or is_integrated_arm)
        )

        if use_urdf_chain and effective_chain is not None:
            urdf_parity_active = True
            base_pos_str = "0 0 0"
            if is_integrated_arm and arm_actuators[0].frame is not None:
                bt = arm_actuators[0].frame.translation
                base_pos_str = f"{bt.x * 0.001:.6f} {bt.y * 0.001:.6f} {bt.z * 0.001:.6f}"
            open_tags.append(
                f'    <body name="base_link" pos="{base_pos_str}">\n'
                '      <geom name="base_pedestal" type="cylinder" pos="0 0 0.02" '
                'size="0.075 0.02" mass="4.0" contype="0" conaffinity="0" rgba="0.16 0.20 0.28 1"/>'
            )
            close_count += 1

            chain_joints = effective_chain.joints
            urdf_specs: list[CompiledForgeJoint] = []
            urdf_act_profiles: list[ActuatorDynamicsProfile | None] = []
            for idx, urdf_j in enumerate(chain_joints):
                comp = (
                    arm_actuators[0]
                    if is_integrated_arm
                    else (comp_by_id.get(urdf_j.name) or arm_actuators[idx])
                )
                joint_label = urdf_j.name if is_integrated_arm else comp.id.value
                safe = _sanitize_name(joint_label)
                act_prof = (
                    effective_profile.for_joint(urdf_j.name, component_id=joint_label)
                    if effective_profile is not None
                    else None
                )
                urdf_act_profiles.append(act_prof)
                spec = _build_joint_spec(
                    comp,
                    f"j_{safe}",
                    f"act_{safe}",
                    "hinge",
                    urdf_lower=urdf_j.limit.lower_rad,
                    urdf_upper=urdf_j.limit.upper_rad,
                    urdf_max_vel=urdf_j.limit.max_velocity_rad_s,
                    urdf_max_effort=urdf_j.limit.max_effort_nm,
                    actuator_profile=act_prof,
                )
                if is_integrated_arm:
                    spec = CompiledForgeJoint(
                        component_id=urdf_j.name,
                        mj_joint_name=spec.mj_joint_name,
                        mj_actuator_name=spec.mj_actuator_name,
                        kind=spec.kind,
                        min_rad=spec.min_rad,
                        max_rad=spec.max_rad,
                        max_vel_rad_s=spec.max_vel_rad_s,
                        max_torque_nm=spec.max_torque_nm,
                        initial_rad=spec.initial_rad,
                        kp=spec.kp,
                        kd=spec.kd,
                        bound_joint=urdf_j.name,
                        calibration=spec.calibration,
                    )
                urdf_specs.append(spec)
            avg_trq = sum(s.max_torque_nm for s in urdf_specs) / max(1, len(urdf_specs))
            base_link_mass = max(0.05, min(1.1, avg_trq * 0.055))
            default_armature = max(0.002, min(0.025, avg_trq * 0.0012))
            default_damp = max(0.02, min(0.6, avg_trq * 0.025))
            default_fric = max(0.002, min(0.05, avg_trq * 0.002))

            for idx, (urdf_j, j, act_prof) in enumerate(
                zip(chain_joints, urdf_specs, urdf_act_profiles, strict=True)
            ):
                safe = _sanitize_name(j.component_id)
                compiled_joints.append(j)
                actuator_lines.append(
                    f'    <motor name="{j.mj_actuator_name}" joint="{j.mj_joint_name}" '
                    f'ctrllimited="true" ctrlrange="{-j.max_torque_nm:.4f} {j.max_torque_nm:.4f}"/>'
                )
                eff_damp, armature_val, eff_fric = _resolve_joint_mjcf_dynamics(
                    default_damping=default_damp,
                    default_armature=default_armature,
                    default_frictionloss=default_fric,
                    joint_damping_scale=joint_damping_scale,
                    actuator_profile=act_prof,
                )
                ox, oy, oz = urdf_j.origin_xyz
                qw, qx, qy, qz = _rpy_to_quat_wxyz(*urdf_j.origin_rpy)
                ax, ay, az = urdf_j.axis_xyz
                next_span = (
                    chain_joints[idx + 1].origin_xyz
                    if idx + 1 < len(chain_joints)
                    else effective_chain.tool_offset_xyz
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

            tip_offset_xyz = effective_chain.tool_offset_xyz
            tip_indent = "  " * (len(chain_joints) + 3)
        else:
            open_tags.append(
                '    <body name="base_link" pos="0 0 0.04">\n'
                '      <geom name="base_pedestal" type="cylinder" size="0.08 0.04" '
                'mass="4.0" contype="0" conaffinity="0" rgba="0.16 0.20 0.28 1"/>'
            )
            close_count += 1

            arm_act_profiles: list[ActuatorDynamicsProfile | None] = []
            arm_specs: list[CompiledForgeJoint] = []
            for comp in arm_actuators:
                act_prof = (
                    effective_profile.for_joint(
                        (comp.bind_to.joint if comp.bind_to else None) or comp.id.value,
                        component_id=comp.id.value,
                    )
                    if effective_profile is not None
                    else None
                )
                arm_act_profiles.append(act_prof)
                arm_specs.append(
                    _build_joint_spec(
                        comp,
                        f"j_{_sanitize_name(comp.id.value)}",
                        f"act_{_sanitize_name(comp.id.value)}",
                        "hinge",
                        actuator_profile=act_prof,
                    )
                )
            avg_trq = sum(s.max_torque_nm for s in arm_specs) / max(1, len(arm_specs))
            base_link_mass = max(0.05, min(1.1, avg_trq * 0.055))
            default_armature = max(0.002, min(0.025, avg_trq * 0.0012))
            default_damp = max(0.02, min(0.6, avg_trq * 0.025))
            default_fric = max(0.002, min(0.05, avg_trq * 0.002))

            link_lengths = (0.12, 0.22, 0.20, 0.10, 0.09, 0.07)
            prev_len = 0.06
            for idx, (comp, j, act_prof) in enumerate(
                zip(arm_actuators, arm_specs, arm_act_profiles, strict=True)
            ):
                safe = _sanitize_name(comp.id.value)
                compiled_joints.append(j)
                actuator_lines.append(
                    f'    <motor name="{j.mj_actuator_name}" joint="{j.mj_joint_name}" '
                    f'ctrllimited="true" ctrlrange="{-j.max_torque_nm:.4f} {j.max_torque_nm:.4f}"/>'
                )
                eff_damp, armature_val, eff_fric = _resolve_joint_mjcf_dynamics(
                    default_damping=default_damp,
                    default_armature=default_armature,
                    default_frictionloss=default_fric,
                    joint_damping_scale=joint_damping_scale,
                    actuator_profile=act_prof,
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
            f'{tip_indent}  <site name="range_site" pos="0 0 0" zaxis="1 0 0"/>\n'
            f'{tip_indent}  <camera name="cam_ee" pos="0 0 0.02" fovy="60"/>'
        )
        close_count += 1

        # Attach compliant condim="4" 2-finger parallel gripper when configured.
        if gripper_comps:
            gcomp = gripper_comps[0]
            gsafe = _sanitize_name(gcomp.id.value)
            g_prof = (
                effective_profile.for_joint(
                    (gcomp.bind_to.joint if gcomp.bind_to else None) or gcomp.id.value,
                    component_id=gcomp.id.value,
                )
                if effective_profile is not None
                else None
            )
            gj = _build_joint_spec(
                gcomp,
                f"j_{gsafe}",
                f"act_{gsafe}",
                "gripper",
                actuator_profile=g_prof,
            )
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
            g_contact_attrs = _format_contact_attrs(
                effective_profile.contact if effective_profile is not None else None,
                default_friction="1.8 0.03 0.008",
                default_solimp="0.95 0.99 0.001",
                default_solref="0.008 1.0",
            )
            pad_attr = (
                f'size="0.016 0.006 0.034" mass="{finger_mass:.4f}" condim="4" '
                f'{g_contact_attrs} rgba="0.12 0.68 0.52 1"'
            )
            g_damp, g_arm, g_fric = _resolve_joint_mjcf_dynamics(
                default_damping=3.0,
                default_armature=0.005,
                default_frictionloss=0.0,
                joint_damping_scale=1.0 if g_prof is None else joint_damping_scale,
                actuator_profile=g_prof,
            )
            g_fric_attr = f' frictionloss="{g_fric:.4f}"' if g_fric > 0.0 else ""
            palm_pos = "0 0 0.012"
            if gcomp.frame is not None:
                gt = gcomp.frame.translation
                palm_pos = f"{gt.x * 0.001:.6f} {gt.y * 0.001:.6f} {gt.z * 0.001:.6f}"
            open_tags.append(
                f'{tip_indent}  <body name="gripper_palm" pos="{palm_pos}">\n'
                f'{tip_indent}    <site name="frame_{gsafe}" pos="0 0 0"/>\n'
                f'{tip_indent}    <geom name="gripper_palm_geom" type="box" '
                f'size="0.022 0.048 0.010" mass="{palm_mass:.4f}" rgba="0.25 0.28 0.34 1"/>\n'
                f'{tip_indent}    <body name="gripper_finger_left" pos="0 0.006 0.042">\n'
                f'{tip_indent}      <joint name="{gj.mj_joint_name}" type="slide" axis="0 1 0" '
                f'limited="true" range="{half_min:.6f} {half_max:.6f}" damping="{g_damp:g}" '
                f'armature="{g_arm:g}"{g_fric_attr}/>\n'
                f'{tip_indent}      <geom name="finger_left_geom" type="box" {pad_attr}/>\n'
                f"{tip_indent}    </body>\n"
                f'{tip_indent}    <body name="gripper_finger_right" pos="0 -0.006 0.042">\n'
                f'{tip_indent}      <joint name="{right_joint}" type="slide" axis="0 -1 0" '
                f'limited="true" range="{half_min:.6f} {half_max:.6f}" damping="{g_damp:g}" '
                f'armature="{g_arm:g}"{g_fric_attr}/>\n'
                f'{tip_indent}      <geom name="finger_right_geom" type="box" {pad_attr}/>\n'
                f"{tip_indent}    </body>\n"
                f"{tip_indent}  </body>"
            )

        for depth in range(close_count, 0, -1):
            open_tags.append(f'{"  " * (depth + 1)}</body>')
        robot_body_lines.append("\n".join(open_tags))

    # Static obstacles (scene obstacles + world-attached component frame.geometry volumes).
    existing_obs_ids = {obs.id for obs in obstacles}
    merged_scene_obstacles = list(obstacles)
    for f_obs in extract_frame_obstacles(config):
        obs_id = f"frame_geom_{_sanitize_name(f_obs.name.removeprefix('frame:'))}"
        if obs_id in existing_obs_ids:
            continue
        existing_obs_ids.add(obs_id)
        size_xyz = (
            f_obs.size_xyz_m
            if f_obs.shape == "box"
            else (f_obs.radius_m * 2.0, f_obs.radius_m * 2.0, f_obs.radius_m * 2.0)
        )
        merged_scene_obstacles.append(
            SceneObstacle(
                id=obs_id,
                label=f_obs.name,
                position_xyz=f_obs.position,
                size_xyz=size_xyz,
            )
        )
    obstacle_lines = [_format_obstacle_xml(obs) for obs in merged_scene_obstacles]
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

    # Register built-in cameras + explicit VISION component cameras
    if design is None and archetype in {"diff_drive", "arm"}:
        compiled_cameras.append(
            CompiledForgeCamera(
                camera_name="ee_camera",
                mj_camera_name="cam_ee",
                fovy_deg=60.0,
            )
        )

    world_camera_lines: list[str] = [
        '    <camera name="cam_world_overview" pos="0.95 -0.95 0.78" '
        'xyaxes="0.7071 0.7071 0 -0.35 0.35 0.868" fovy="55"/>',
    ]
    compiled_cameras.append(
        CompiledForgeCamera(
            camera_name="world_overview",
            mj_camera_name="cam_world_overview",
            fovy_deg=55.0,
        )
    )
    existing_cam_by_mount = {
        c.mount_name: c for c in compiled_cameras if c.mount_name is not None
    }
    existing_cam_names = {c.camera_name for c in compiled_cameras}
    used_world_mj_cams = {c.mj_camera_name for c in compiled_cameras}
    for comp in sensor_comps:
        is_vision = comp.category is ComponentCategory.VISION or "camera" in comp.model.lower()
        if not is_vision or comp.id.value in existing_cam_names:
            continue
        if (
            comp.bind_to is not None
            and comp.bind_to.mount is not None
            and comp.bind_to.mount in existing_cam_by_mount
        ):
            bound_cam = existing_cam_by_mount[comp.bind_to.mount]
            compiled_cameras.append(
                CompiledForgeCamera(
                    camera_name=comp.id.value,
                    mj_camera_name=bound_cam.mj_camera_name,
                    fovy_deg=bound_cam.fovy_deg,
                    mount_name=bound_cam.mount_name,
                )
            )
            existing_cam_names.add(comp.id.value)
            continue
        mj_cam = f"cam_{_sanitize_name(comp.id.value)}"
        suffix = 2
        while mj_cam in used_world_mj_cams:
            mj_cam = f"cam_{_sanitize_name(comp.id.value)}_{suffix}"
            suffix += 1
        used_world_mj_cams.add(mj_cam)
        fovy_deg = max(15.0, min(140.0, _extract_float(comp, "fovy_deg", 60.0)))
        if comp.frame is not None:
            ct = comp.frame.translation
            cpos = f"{ct.x * 0.001:.6f} {ct.y * 0.001:.6f} {ct.z * 0.001:.6f}"
            world_camera_lines.append(
                f'    <camera name="{mj_cam}" pos="{cpos}" fovy="{fovy_deg:.2f}"/>'
            )
        else:
            world_camera_lines.append(
                f'    <camera name="{mj_cam}" pos="0.65 -0.65 0.65" '
                f'xyaxes="0.7071 0.7071 0 -0.40 0.40 0.82" fovy="{fovy_deg:.2f}"/>'
            )
        compiled_cameras.append(
            CompiledForgeCamera(
                camera_name=comp.id.value,
                mj_camera_name=mj_cam,
                fovy_deg=fovy_deg,
            )
        )
        existing_cam_names.add(comp.id.value)

    studio_light_names = ("forge_key_light", "forge_fill_light")
    studio_light_lines = [
        '    <light name="forge_key_light" pos="0.8 -0.9 2.2" dir="-0.3 0.35 -0.88" '
        'diffuse="0.82 0.80 0.78" specular="0.25 0.25 0.25" castshadow="true"/>',
        '    <light name="forge_fill_light" pos="-1.0 1.0 1.8" dir="0.45 -0.45 -0.76" '
        'diffuse="0.38 0.42 0.48" specular="0.08 0.08 0.08" castshadow="false"/>',
    ]

    gx, gy, gz = gravity_xyz
    model_name = escape(_sanitize_name(config.robot.id))
    asset_block = (
        "\n  <asset>\n" + "\n".join(asset_lines) + "\n  </asset>"
        if asset_lines
        else ""
    )
    equality_block = (
        "\n  <equality>\n" + "\n".join(equality_lines) + "\n  </equality>"
        if equality_lines
        else ""
    )
    effective_floor_friction = (
        effective_profile.contact.floor_friction
        if (
            effective_profile is not None
            and effective_profile.contact.floor_friction is not None
            and floor_friction == 1.0
        )
        else floor_friction
    )
    worldbody_sections = [
        *studio_light_lines,
        *world_camera_lines,
        f'    <geom name="floor" type="plane" size="6 6 0.05" condim="4" '
        f'friction="{effective_floor_friction:.4f} 0.015 0.002" rgba="0.88 0.90 0.93 1"/>',
        *robot_body_lines,
        *conveyor_lines,
        *obstacle_lines,
        *dynamic_lines,
    ]

    xml = (
        f'<mujoco model="{model_name}">\n'
        f'  <compiler angle="radian" autolimits="true"/>\n'
        '  <visual>\n'
        '    <global offwidth="1280" offheight="720"/>\n'
        '    <headlight diffuse="0.55 0.55 0.55" ambient="0.28 0.28 0.28" '
        'specular="0.12 0.12 0.12"/>\n'
        '  </visual>\n'
        f'  <option timestep="{substep_dt:.6f}" gravity="{gx:.4f} {gy:.4f} {gz:.4f}" '
        'integrator="implicitfast" solver="Newton" iterations="45"/>'
        + asset_block
        + "\n  <worldbody>\n"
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
        mount_site_names=tuple(mount_site_names),
        mesh_assets=tuple(mesh_assets),
        design_ref=design_ref,
        cameras=tuple(compiled_cameras),
        light_names=studio_light_names,
    )
