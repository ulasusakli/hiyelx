"""Bounded JSON bridge from StudioHost ``POST /api/v1/motion/plan`` to ``HiyelxMotionService``."""

from __future__ import annotations

from collections.abc import Mapping
from math import isfinite, pi
from typing import Literal, cast

from hiyelx.config.v2.loader import load_robot_config_from_str
from hiyelx.config.v2.models import ComponentDefinition, RobotConfig
from hiyelx.kinematics.solver import HIYELXSolver
from hiyelx.kinematics.types import JointLimit, JointSpec, JointTarget
from hiyelx.kinematics.urdf import KinematicChain
from hiyelx.motion.contracts import (
    AttachedGeometry,
    MotionActionKind,
    MotionConstraints,
    MotionStepSpec,
    ObstacleGeometry,
    WorldState,
)
from hiyelx.motion.frames import (
    FrameTreeError,
    extract_attached_frame_geometries,
    extract_frame_obstacles,
    resolve_target_frame_chain,
)
from hiyelx.motion.service import HiyelxMotionService, ServiceProfile
from hiyelx.motion.types import MotionPlanningError
from hiyelx.presets.sim.actuators import ARM_MODELS

MAX_MOTION_STEPS = 32
MAX_MOTION_OBSTACLES = 32
MAX_RETURNED_POINTS = 400

_VALID_PROFILES: frozenset[str] = frozenset({"toppra", "s_curve", "smooth", "trapezoidal"})
_VALID_ACTIONS: frozenset[str] = frozenset(
    {"move", "approach", "grasp", "release", "retract", "dwell"}
)

_PRESET_6DOF_ORIGINS: tuple[tuple[tuple[float, float, float], tuple[float, float, float]], ...] = (
    ((0.0, 0.0, 0.135), (0.0, 0.0, 1.0)),
    ((0.0, 0.052, 0.065), (0.0, 1.0, 0.0)),
    ((0.0, -0.044, 0.275), (0.0, 1.0, 0.0)),
    ((0.0, 0.0, 0.145), (0.0, 0.0, 1.0)),
    ((0.0, 0.0, 0.115), (0.0, 1.0, 0.0)),
    ((0.0, 0.0, 0.065), (0.0, 0.0, 1.0)),
)

_PRESET_4DOF_ORIGINS: tuple[tuple[tuple[float, float, float], tuple[float, float, float]], ...] = (
    ((0.0, 0.0, 0.095), (0.0, 0.0, 1.0)),
    ((0.0, 0.032, 0.055), (0.0, 1.0, 0.0)),
    ((0.0, -0.026, 0.195), (0.0, 1.0, 0.0)),
    ((0.0, 0.0, 0.155), (0.0, 1.0, 0.0)),
)


class MotionBridgeError(Exception):
    """Structured error surfaced by ``plan_motion_from_studio_payload``."""

    def __init__(self, message: str, *, code: str = "invalid_request") -> None:
        super().__init__(message)
        self.code = code


def _read_float(mapping: Mapping[str, object], key: str, default: float) -> float:
    raw = mapping.get(key)
    if isinstance(raw, (int, float)) and not isinstance(raw, bool) and isfinite(float(raw)):
        return float(raw)
    return default


def _is_wheel_component(comp: ComponentDefinition) -> bool:
    lower = comp.id.value.lower()
    return (
        "wheel" in lower
        or "traction" in lower
        or "drive_motor" in lower
        or (comp.model == "sim.bldc" and ("left" in lower or "right" in lower))
    )


def _chain_from_preset(template: str, robot_id: str) -> KinematicChain:
    if template == "4-dof-arm":
        specs = tuple(
            JointSpec(
                name=name,
                parent_link=f"link_{i}" if i > 0 else "base_link",
                child_link="ee_link" if i == 3 else f"link_{i + 1}",
                origin_xyz=origin,
                origin_rpy=(0.0, 0.0, 0.0),
                axis_xyz=axis,
                limit=JointLimit(
                    lower_rad=lo,
                    upper_rad=hi,
                    max_velocity_rad_s=3.1416,
                    max_acceleration_rad_s2=6.2832,
                    max_effort_nm=1.0,
                ),
            )
            for i, (name, (origin, axis), (lo, hi)) in enumerate(
                zip(
                    ("base_yaw", "shoulder_pitch", "elbow_pitch", "wrist_pitch"),
                    _PRESET_4DOF_ORIGINS,
                    ((0.0, 3.1416), (0.2618, 2.8798), (0.0, 3.1416), (0.0, 3.1416)),
                    strict=True,
                )
            )
        )
        return KinematicChain(
            robot_name=robot_id,
            base_link="base_link",
            end_effector_link="ee_link",
            joints=specs,
            tool_offset_xyz=(0.0, 0.0, 0.068),
        )

    if template == "gimbal":
        specs = (
            JointSpec(
                name="pan_servo",
                parent_link="base_link",
                child_link="pan_link",
                origin_xyz=(0.0, 0.0, 0.085),
                origin_rpy=(0.0, 0.0, 0.0),
                axis_xyz=(0.0, 0.0, 1.0),
                limit=JointLimit(lower_rad=-2.094, upper_rad=2.094, max_velocity_rad_s=5.236),
            ),
            JointSpec(
                name="tilt_servo",
                parent_link="pan_link",
                child_link="camera_link",
                origin_xyz=(0.0, 0.0, 0.065),
                origin_rpy=(0.0, 0.0, 0.0),
                axis_xyz=(0.0, 1.0, 0.0),
                limit=JointLimit(lower_rad=-1.047, upper_rad=1.047, max_velocity_rad_s=5.236),
            ),
        )
        return KinematicChain(
            robot_name=robot_id,
            base_link="base_link",
            end_effector_link="camera_link",
            joints=specs,
            tool_offset_xyz=(0.0, 0.0, 0.055),
        )

    # Default canonical 6-DOF articulated arm
    specs = tuple(
        JointSpec(
            name=f"joint_{i + 1}",
            parent_link=f"link_{i}" if i > 0 else "base_link",
            child_link="ee_link" if i == 5 else f"link_{i + 1}",
            origin_xyz=origin,
            origin_rpy=(0.0, 0.0, 0.0),
            axis_xyz=axis,
            limit=JointLimit(
                lower_rad=lo,
                upper_rad=hi,
                max_velocity_rad_s=3.1416,
                max_acceleration_rad_s2=6.2832,
                max_effort_nm=1.8,
            ),
        )
        for i, ((origin, axis), (lo, hi)) in enumerate(
            zip(
                _PRESET_6DOF_ORIGINS,
                (
                    (-2.967, 2.967),
                    (-1.75, 1.75),
                    (-2.35, 2.35),
                    (-2.967, 2.967),
                    (-2.18, 2.18),
                    (-3.1416, 3.1416),
                ),
                strict=True,
            )
        )
    )
    return KinematicChain(
        robot_name=robot_id,
        base_link="base_link",
        end_effector_link="ee_link",
        joints=specs,
        tool_offset_xyz=(0.0, 0.0, 0.075),
    )


def _infer_joint_axis(name: str, index: int) -> tuple[float, float, float]:
    lower = name.lower()
    if (
        index == 0
        or "yaw" in lower
        or "pan" in lower
        or "waist" in lower
        or "base" in lower
    ):
        return (0.0, 0.0, 1.0)
    if "roll" in lower:
        return (0.0, 0.0, 1.0)
    if (
        "pitch" in lower
        or "tilt" in lower
        or "shoulder" in lower
        or "elbow" in lower
        or "wrist" in lower
        or "lift" in lower
        or "flex" in lower
    ):
        return (0.0, 1.0, 0.0)
    if index in {3, 5}:
        return (0.0, 0.0, 1.0)
    return (0.0, 1.0, 0.0)


def _extract_authored_joint_origin_m(
    comp: ComponentDefinition,
    comp_by_id: Mapping[str, ComponentDefinition],
    joint_ids: frozenset[str],
    idx: int,
    prev_joint_id: str | None,
) -> tuple[float, float, float] | None:
    if comp.frame is None:
        return None
    t = comp.frame.translation
    lx = round(t.x * 0.001, 6)
    ly = round(t.y * 0.001, 6)
    lz = round(t.z * 0.001, 6)
    has_local = abs(lx) > 1e-6 or abs(ly) > 1e-6 or abs(lz) > 1e-6

    if idx == 0:
        sx, sy, sz = lx, ly, lz
        cur_parent = comp.frame.parent.strip() if comp.frame.parent else "world"
        visited: set[str] = {comp.id.value}
        while (
            cur_parent
            and cur_parent != "world"
            and cur_parent not in visited
            and cur_parent not in joint_ids
        ):
            visited.add(cur_parent)
            p_comp = comp_by_id.get(cur_parent)
            if p_comp is None or p_comp.frame is None:
                break
            sx += p_comp.frame.translation.x * 0.001
            sy += p_comp.frame.translation.y * 0.001
            sz += p_comp.frame.translation.z * 0.001
            cur_parent = p_comp.frame.parent.strip() if p_comp.frame.parent else "world"
        if abs(sx) <= 1e-6 and abs(sy) <= 1e-6 and abs(sz) <= 1e-6:
            return None
        return (round(sx, 6), round(sy, 6), round(sz, 6))

    if not has_local:
        return None
    parent_id = comp.frame.parent.strip() if comp.frame.parent else "world"
    if prev_joint_id is not None and parent_id == prev_joint_id:
        return (lx, ly, lz)
    return None


def _chain_from_robot_config(config: RobotConfig) -> KinematicChain:
    arm_comp = next(
        (
            c
            for c in config.components
            if c.category.value == "actuator"
            and (c.model == "sim.arm" or c.model.startswith("arm."))
        ),
        None,
    )
    if arm_comp is not None:
        raw_model = arm_comp.settings.get(
            "arm-model",
            arm_comp.settings.get("arm_model", "discobolus-a6"),
        )
        model_key = (
            raw_model.strip().lower() if isinstance(raw_model, str) else "discobolus-a6"
        )
        joint_names = ARM_MODELS.get(model_key, ARM_MODELS["discobolus-a6"])
        speed_scale = max(0.2, min(3.0, _read_float(arm_comp.settings, "speed", 1.5)))
        vel_scale = speed_scale / 1.5
        base_6dof = _chain_from_preset("6-dof-arm", config.robot.id)
        specs: list[JointSpec] = []
        for idx, jname in enumerate(joint_names):
            ref = base_6dof.joints[idx] if idx < len(base_6dof.joints) else base_6dof.joints[-1]
            specs.append(
                JointSpec(
                    name=jname,
                    parent_link="base_link" if idx == 0 else f"link_{idx}",
                    child_link="ee_link" if idx == len(joint_names) - 1 else f"link_{idx + 1}",
                    origin_xyz=ref.origin_xyz,
                    origin_rpy=ref.origin_rpy,
                    axis_xyz=ref.axis_xyz,
                    limit=JointLimit(
                        lower_rad=ref.limit.lower_rad,
                        upper_rad=ref.limit.upper_rad,
                        max_velocity_rad_s=round(ref.limit.max_velocity_rad_s * vel_scale, 4),
                        max_acceleration_rad_s2=round(
                            ref.limit.max_acceleration_rad_s2 * vel_scale, 4
                        ),
                        max_effort_nm=ref.limit.max_effort_nm,
                    ),
                )
            )
        return KinematicChain(
            robot_name=config.robot.id,
            base_link="base_link",
            end_effector_link="ee_link",
            joints=tuple(specs),
            tool_offset_xyz=base_6dof.tool_offset_xyz,
        )

    wheel_comps = [
        c
        for c in config.components
        if c.category.value == "actuator" and _is_wheel_component(c)
    ]
    joint_comps = [
        c
        for c in config.components
        if c.category.value == "actuator"
        and not _is_wheel_component(c)
        and (
            c.model in {"sim.servo", "sim.bldc", "mock.motor"}
            or c.model.startswith("motor.dynamixel")
        )
    ]
    if len(joint_comps) < 2:
        return _chain_from_preset("6-dof-arm", config.robot.id)

    comp_by_id = {c.id.value: c for c in config.components}
    joint_ids = frozenset(c.id.value for c in joint_comps)
    is_mobile_manipulator = len(wheel_comps) >= 2 and len(joint_comps) >= 4
    gripper_comp = next(
        (c for c in config.components if c.model == "sim.gripper" or "gripper" in c.model),
        None,
    )

    deg_to_rad = pi / 180.0
    preset_origins = _PRESET_4DOF_ORIGINS if len(joint_comps) == 4 else _PRESET_6DOF_ORIGINS
    specs: list[JointSpec] = []
    for idx, comp in enumerate(joint_comps):
        fallback_origin, fallback_axis = (
            preset_origins[idx]
            if idx < len(preset_origins)
            else ((0.0, 0.0, 0.12), (0.0, 1.0, 0.0))
        )
        if is_mobile_manipulator and idx == 0:
            fallback_origin = (0.08, 0.0, 0.27)
        prev_id = joint_comps[idx - 1].id.value if idx > 0 else None
        authored_origin = _extract_authored_joint_origin_m(
            comp,
            comp_by_id,
            joint_ids,
            idx,
            prev_id,
        )
        origin = authored_origin if authored_origin is not None else fallback_origin
        axis = (
            _infer_joint_axis(comp.id.value, idx)
            if authored_origin is not None
            else fallback_axis
        )
        lo_deg = _read_float(comp.settings, "min_angle_deg", -150.0)
        hi_deg = _read_float(comp.settings, "max_angle_deg", 150.0)
        lo = min(lo_deg, hi_deg) * deg_to_rad
        hi = max(lo_deg, hi_deg) * deg_to_rad
        if hi - lo < 0.05:
            lo, hi = -2.618, 2.618
        max_vel = max(0.3, _read_float(comp.settings, "max_speed_deg_per_s", 180.0) * deg_to_rad)
        max_trq = max(0.5, _read_float(comp.settings, "max_torque_nm", 1.8))
        specs.append(
            JointSpec(
                name=comp.id.value,
                parent_link=(
                    ("chassis_link" if is_mobile_manipulator else "base_link")
                    if idx == 0
                    else f"link_{idx}"
                ),
                child_link="ee_link" if idx == len(joint_comps) - 1 else f"link_{idx + 1}",
                origin_xyz=origin,
                origin_rpy=(0.0, 0.0, 0.0),
                axis_xyz=axis,
                limit=JointLimit(
                    lower_rad=lo,
                    upper_rad=hi,
                    max_velocity_rad_s=max_vel,
                    max_acceleration_rad_s2=max_vel * 2.0,
                    max_effort_nm=max_trq,
                ),
            )
        )
    last_joint_id = joint_comps[-1].id.value
    if (
        gripper_comp is not None
        and gripper_comp.frame is not None
        and gripper_comp.frame.parent == last_joint_id
    ):
        tool_offset = (0.0, 0.0, 0.0)
    elif is_mobile_manipulator:
        tool_offset = (0.0, 0.0, 0.065)
    else:
        tool_offset = (0.0, 0.0, 0.068) if len(joint_comps) == 4 else (0.0, 0.0, 0.075)
    return KinematicChain(
        robot_name=config.robot.id,
        base_link="chassis_link" if is_mobile_manipulator else "base_link",
        end_effector_link="ee_link",
        joints=tuple(specs),
        tool_offset_xyz=tool_offset,
    )


def chain_from_preset(template: str, robot_id: str) -> KinematicChain:
    """Build a canonical preset ``KinematicChain`` for Studio RPC bridges."""
    return _chain_from_preset(template, robot_id)


def chain_from_robot_config(config: RobotConfig) -> KinematicChain:
    """Build a ``KinematicChain`` from a parsed ``RobotConfig`` for Studio RPC bridges."""
    return _chain_from_robot_config(config)


def plan_motion_from_studio_payload(
    payload: Mapping[str, object],
    *,
    schema_version: str = "1",
) -> dict[str, object]:
    """Plan a multi-step 50 Hz trajectory with Python ``HiyelxMotionService``."""
    robot_yaml_raw = payload.get("robot_yaml")
    template_raw = payload.get("template")
    target_frame_raw = payload.get("target_frame")
    requested_target_frame = (
        target_frame_raw.strip()
        if isinstance(target_frame_raw, str) and target_frame_raw.strip()
        else None
    )
    parsed_config: RobotConfig | None = None
    resolved_target_frame = requested_target_frame or "tool0"
    frame_obstacles: tuple[ObstacleGeometry, ...] = ()
    attached_geometries: tuple[AttachedGeometry, ...] = ()
    if isinstance(robot_yaml_raw, str) and robot_yaml_raw.strip():
        try:
            parsed_config = load_robot_config_from_str(robot_yaml_raw)
        except Exception as error:
            raise MotionBridgeError(f"invalid robot_yaml: {error}") from error
        base_chain = _chain_from_robot_config(parsed_config)
        try:
            frame_target = resolve_target_frame_chain(
                parsed_config,
                base_chain,
                requested_target_frame,
            )
        except FrameTreeError as error:
            raise MotionBridgeError(str(error)) from error
        chain = frame_target.chain
        resolved_target_frame = frame_target.target_frame
        frame_obstacles = extract_frame_obstacles(parsed_config)
        attached_geometries = extract_attached_frame_geometries(
            parsed_config,
            target_frame=resolved_target_frame,
        )
        robot_id = parsed_config.robot.id
    else:
        template = (
            template_raw
            if isinstance(template_raw, str) and template_raw.strip()
            else "6-dof-arm"
        )
        chain = _chain_from_preset(template, template)
        robot_id = template

    raw_steps_obj = payload.get("steps")
    if not isinstance(raw_steps_obj, list):
        raise MotionBridgeError(
            f"steps must contain between 2 and {MAX_MOTION_STEPS} entries"
        )
    raw_steps = cast(list[object], raw_steps_obj)
    if len(raw_steps) < 2 or len(raw_steps) > MAX_MOTION_STEPS:
        raise MotionBridgeError(
            f"steps must contain between 2 and {MAX_MOTION_STEPS} entries"
        )

    profile_raw = payload.get("profile", "toppra")
    if not isinstance(profile_raw, str) or profile_raw not in _VALID_PROFILES:
        raise MotionBridgeError(f"unsupported profile {profile_raw!r}")
    profile = cast(ServiceProfile, profile_raw)

    max_speed = max(0.05, min(1.0, _read_float(payload, "max_speed", 0.65)))
    raw_seed = payload.get("seed", 42)
    seed = int(raw_seed) if isinstance(raw_seed, int) and not isinstance(raw_seed, bool) else 42
    seed = max(0, min(999_999, seed))

    obstacles: list[ObstacleGeometry] = []
    raw_obstacles_obj = payload.get("obstacles", [])
    if isinstance(raw_obstacles_obj, list):
        raw_obstacles = cast(list[object], raw_obstacles_obj)
        for idx, raw_obs in enumerate(raw_obstacles[:MAX_MOTION_OBSTACLES]):
            if not isinstance(raw_obs, Mapping):
                continue
            obs_map = cast(Mapping[str, object], raw_obs)
            pos_raw_obj = obs_map.get("position_xyz")
            if not isinstance(pos_raw_obj, list):
                continue
            pos_raw = cast(list[object], pos_raw_obj)
            if len(pos_raw) != 3:
                continue
            coords: list[float] = []
            valid_coords = True
            for item in pos_raw:
                if (
                    isinstance(item, (int, float))
                    and not isinstance(item, bool)
                    and isfinite(float(item))
                ):
                    coords.append(float(item))
                else:
                    valid_coords = False
                    break
            if not valid_coords:
                continue
            pos = (coords[0], coords[1], coords[2])
            radius = max(0.015, _read_float(obs_map, "radius_m", 0.05))
            name_raw = obs_map.get("name")
            name = (
                name_raw.strip()
                if isinstance(name_raw, str) and name_raw.strip()
                else f"obs_{idx + 1}"
            )
            obstacles.append(
                ObstacleGeometry(name=name, shape="sphere", position=pos, radius_m=radius)
            )

    defaults = chain.default_joint_positions()
    step_specs: list[MotionStepSpec] = []
    for idx, raw_step in enumerate(raw_steps):
        if not isinstance(raw_step, Mapping):
            raise MotionBridgeError(f"steps[{idx}] must be an object")
        step_map = cast(Mapping[str, object], raw_step)
        name_raw = step_map.get("name")
        step_name = (
            name_raw.strip()
            if isinstance(name_raw, str) and name_raw.strip()
            else f"Step {idx + 1}"
        )
        action_raw = step_map.get("action", "move")
        action: MotionActionKind = (
            cast(MotionActionKind, action_raw)
            if isinstance(action_raw, str) and action_raw in _VALID_ACTIONS
            else "move"
        )
        space_raw = step_map.get("space", "joint")
        linear = space_raw == "cartesian"
        speed_scale = max(0.1, min(1.0, _read_float(step_map, "speed_scale", 0.85)))
        dwell_s = max(0.0, min(5.0, _read_float(step_map, "dwell_s", 0.0)))

        raw_joints = step_map.get("joints")
        joints_dict: dict[str, float] = {}
        empty_joints: Mapping[str, object] = {}
        raw_joint_map: Mapping[str, object] = (
            cast(Mapping[str, object], raw_joints)
            if isinstance(raw_joints, Mapping)
            else empty_joints
        )
        for jspec in chain.joints:
            val = _read_float(raw_joint_map, jspec.name, defaults[jspec.name])
            clamped = max(jspec.limit.lower_rad, min(jspec.limit.upper_rad, val))
            joints_dict[jspec.name] = clamped

        step_specs.append(
            MotionStepSpec(
                name=step_name,
                target=JointTarget(joints_dict),
                action=action,
                dwell_s=dwell_s,
                speed_scale=speed_scale,
                linear_constraint=linear,
            )
        )

    existing_obstacle_names = {obs.name for obs in obstacles}
    merged_obstacles = list(obstacles)
    for f_obs in frame_obstacles:
        if f_obs.name not in existing_obstacle_names:
            merged_obstacles.append(f_obs)
            existing_obstacle_names.add(f_obs.name)

    solver = HIYELXSolver(chain)
    service = HiyelxMotionService(solver, robot_id=robot_id)
    constraints = MotionConstraints(
        max_speed_scale=max_speed,
        seed=seed,
        enable_chomp_smoothing=True,
    )
    world_state = WorldState(
        obstacles=tuple(merged_obstacles),
        attached_geometries=attached_geometries,
    )

    try:
        snapshot = service.plan_sequence(
            step_specs,
            world_state=world_state,
            constraints=constraints,
            profile=profile,
        )
    except MotionPlanningError as error:
        return {
            "schema_version": schema_version,
            "engine": "hiyelx.motion.service",
            "ok": False,
            "reason": str(error),
        }

    traj = snapshot.trajectory
    stride = max(1, len(traj.points) // MAX_RETURNED_POINTS)
    sampled_points = [
        {
            "time_s": pt.time_s,
            "positions": list(pt.positions),
            "velocities": list(pt.velocities),
            "accelerations": list(pt.accelerations),
            "jerks": list(pt.jerks),
            "torques_nm": list(pt.estimated_torques_nm),
            "manipulability": pt.manipulability,
            "condition_number": pt.condition_number,
            "min_clearance_mm": round(pt.min_clearance_m * 1000.0, 2),
        }
        for pt in traj.points[::stride]
    ]
    if traj.points and (len(traj.points) - 1) % stride != 0:
        last_pt = traj.points[-1]
        sampled_points.append(
            {
                "time_s": last_pt.time_s,
                "positions": list(last_pt.positions),
                "velocities": list(last_pt.velocities),
                "accelerations": list(last_pt.accelerations),
                "jerks": list(last_pt.jerks),
                "torques_nm": list(last_pt.estimated_torques_nm),
                "manipulability": last_pt.manipulability,
                "condition_number": last_pt.condition_number,
                "min_clearance_mm": round(last_pt.min_clearance_m * 1000.0, 2),
            }
        )

    diag = snapshot.diagnostics
    rep = snapshot.report
    status_lit: Literal["pass", "warn", "fail"] = rep.status
    return {
        "schema_version": schema_version,
        "engine": "hiyelx.motion.service",
        "ok": True,
        "plan_id": snapshot.plan_id,
        "signature_sha256": snapshot.signature_sha256,
        "world_state_digest": snapshot.world_state_digest,
        "pre_flight_passed": rep.passed,
        "status": status_lit,
        "duration_s": traj.duration_s,
        "frame_count": len(traj.points),
        "sample_rate_hz": traj.sample_rate_hz,
        "joint_names": list(traj.joint_names),
        "target_frame": resolved_target_frame,
        "frame_obstacles_count": len(frame_obstacles),
        "diagnostics": {
            "planner_algorithm": diag.planner_algorithm,
            "parameterizer": diag.parameterizer,
            "seed": diag.seed,
            "rrt_nodes_explored": diag.rrt_nodes_explored,
            "chomp_iterations": diag.chomp_iterations,
            "time_savings_pct": diag.time_savings_pct,
            "total_planning_ms": diag.total_planning_ms,
            "stages": [
                {
                    "id": st.stage,
                    "label": st.stage.replace("_", " ").title(),
                    "status": st.status,
                    "duration_ms": st.duration_ms,
                    "summary": st.summary,
                }
                for st in diag.stages
            ],
            "phase_plane": [
                {
                    "s": p.s,
                    "s_dot_optimal": p.s_dot_optimal,
                    "s_dot_limit": p.s_dot_limit,
                    "s_dot_baseline": p.s_dot_baseline,
                }
                for p in diag.phase_plane
            ],
        },
        "gates": [
            {
                "name": g.name,
                "status": g.status,
                "metric": g.metric,
                "threshold": g.threshold,
                "detail": g.detail,
            }
            for g in rep.gates
        ],
        "points": sampled_points,
    }
