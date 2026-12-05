"""Bounded JSON bridge from StudioHost ``POST /api/v1/policy/shield`` to ``PolicyShield``."""

from __future__ import annotations

from collections.abc import Mapping
from math import isfinite
from typing import cast

from hiyelx.config.v2.loader import load_robot_config_from_str
from hiyelx.kinematics.solver import HIYELXSolver
from hiyelx.motion.contracts import ObstacleGeometry, WorldState
from hiyelx.motion.studio_bridge import chain_from_preset, chain_from_robot_config
from hiyelx.policy.contracts import (
    PolicyActionChunk,
    PolicyObservation,
    PolicyShieldConfig,
    PolicyStressScenario,
)
from hiyelx.policy.shield import PolicyShield, build_policy_shield_probe

_VALID_SCENARIOS: frozenset[str] = frozenset(
    {"nominal", "limit_clip", "collision_block", "torque_spike", "nan_attack"}
)
MAX_SHIELD_OBSTACLES = 32
MAX_ACTION_CHUNK_STEPS = 32


class PolicyBridgeError(Exception):
    """Structured error surfaced by ``evaluate_policy_shield_from_studio_payload``."""

    def __init__(self, message: str, *, code: str = "invalid_request") -> None:
        super().__init__(message)
        self.code = code


def _read_float(mapping: Mapping[str, object], key: str, default: float) -> float:
    raw = mapping.get(key)
    if isinstance(raw, (int, float)) and not isinstance(raw, bool) and isfinite(float(raw)):
        return float(raw)
    return default


def _parse_obstacles(raw_obj: object) -> tuple[ObstacleGeometry, ...]:
    if raw_obj is None:
        return ()
    if not isinstance(raw_obj, list):
        raise PolicyBridgeError("obstacles must be a list")
    raw_list = cast(list[object], raw_obj)
    if len(raw_list) > MAX_SHIELD_OBSTACLES:
        raise PolicyBridgeError(f"obstacles exceeds limit of {MAX_SHIELD_OBSTACLES}")
    out: list[ObstacleGeometry] = []
    for idx, entry in enumerate(raw_list):
        if not isinstance(entry, Mapping):
            raise PolicyBridgeError(f"obstacles[{idx}] must be an object")
        m = cast(Mapping[str, object], entry)
        name_raw = m.get("name") or m.get("id") or f"obs_{idx}"
        name = str(name_raw)
        pos_raw = m.get("position")
        if not isinstance(pos_raw, list) or len(cast(list[object], pos_raw)) != 3:
            raise PolicyBridgeError(f"obstacles[{idx}].position must be [x, y, z]")
        pos_vals = cast(list[object], pos_raw)
        pos = (
            float(pos_vals[0]) if isinstance(pos_vals[0], (int, float)) else 0.0,
            float(pos_vals[1]) if isinstance(pos_vals[1], (int, float)) else 0.0,
            float(pos_vals[2]) if isinstance(pos_vals[2], (int, float)) else 0.0,
        )
        shape_raw = m.get("shape", "sphere")
        if shape_raw == "box":
            sz_raw = m.get("size_xyz_m", [0.1, 0.1, 0.1])
            sz_list = cast(list[object], sz_raw) if isinstance(sz_raw, list) else [0.1, 0.1, 0.1]
            if len(sz_list) != 3:
                raise PolicyBridgeError(f"obstacles[{idx}].size_xyz_m must be [sx, sy, sz]")
            size_xyz = (
                max(0.01, float(sz_list[0]) if isinstance(sz_list[0], (int, float)) else 0.1),
                max(0.01, float(sz_list[1]) if isinstance(sz_list[1], (int, float)) else 0.1),
                max(0.01, float(sz_list[2]) if isinstance(sz_list[2], (int, float)) else 0.1),
            )
            out.append(
                ObstacleGeometry(name=name, shape="box", position=pos, size_xyz_m=size_xyz)
            )
        else:
            radius = max(0.01, _read_float(m, "radius_m", 0.06))
            out.append(ObstacleGeometry(name=name, shape="sphere", position=pos, radius_m=radius))
    return tuple(out)


def _parse_float_sequence(
    raw_obj: object,
    field_name: str,
    *,
    allow_non_finite: bool = False,
) -> tuple[float, ...]:
    if not isinstance(raw_obj, list):
        raise PolicyBridgeError(f"{field_name} must be a list of numbers")
    items = cast(list[object], raw_obj)
    out: list[float] = []
    for idx, val in enumerate(items):
        if isinstance(val, str) and allow_non_finite and val.lower() in {"nan", "inf", "-inf"}:
            out.append(float(val))
            continue
        if not isinstance(val, (int, float)) or isinstance(val, bool):
            raise PolicyBridgeError(f"{field_name}[{idx}] must be numeric")
        fval = float(val)
        if not allow_non_finite and not isfinite(fval):
            raise PolicyBridgeError(f"{field_name}[{idx}] must be finite")
        out.append(fval)
    return tuple(out)


def evaluate_policy_shield_from_studio_payload(
    payload: Mapping[str, object],
    *,
    schema_version: str = "1",
) -> dict[str, object]:
    """Run a deterministic ``PolicyShield`` evaluation for StudioHost RPC."""
    robot_yaml_raw = payload.get("robot_yaml")
    template_raw = payload.get("template")
    if isinstance(robot_yaml_raw, str) and robot_yaml_raw.strip():
        try:
            config = load_robot_config_from_str(robot_yaml_raw)
        except Exception as error:
            raise PolicyBridgeError(f"invalid robot_yaml: {error}") from error
        chain = chain_from_robot_config(config)
        robot_id = config.robot.id
    else:
        template = (
            template_raw
            if isinstance(template_raw, str) and template_raw.strip()
            else "6-dof-arm"
        )
        chain = chain_from_preset(template, template)
        robot_id = template

    solver = HIYELXSolver(chain)
    obstacles = _parse_obstacles(payload.get("obstacles"))
    world_state = WorldState(obstacles=obstacles)

    shield_cfg = PolicyShieldConfig(
        max_velocity_scale=max(0.1, min(1.5, _read_float(payload, "max_velocity_scale", 1.0))),
        max_torque_ratio=max(0.2, min(1.2, _read_float(payload, "max_torque_ratio", 0.95))),
        min_clearance_m=max(0.0, min(0.5, _read_float(payload, "min_clearance_m", 0.02))),
        clip_soft_violations=bool(payload.get("clip_soft_violations", True)),
    )

    mode = payload.get("mode", "probe")
    if mode == "evaluate":
        raw_obs_pos = _parse_float_sequence(
            payload.get("current_positions"), "current_positions"
        )
        if len(raw_obs_pos) != len(chain.joint_names):
            raise PolicyBridgeError(
                f"current_positions length {len(raw_obs_pos)} != {len(chain.joint_names)}"
            )
        raw_vel_obj = payload.get("current_velocities")
        obs_vel = (
            _parse_float_sequence(raw_vel_obj, "current_velocities")
            if raw_vel_obj is not None
            else tuple(0.0 for _ in chain.joint_names)
        )
        raw_trq_obj = payload.get("current_torques")
        obs_trq = (
            _parse_float_sequence(raw_trq_obj, "current_torques")
            if raw_trq_obj is not None
            else tuple(0.0 for _ in chain.joint_names)
        )
        raw_actions_obj = payload.get("actions_rad")
        if not isinstance(raw_actions_obj, list):
            raise PolicyBridgeError("actions_rad must be a list of joint target vectors")
        raw_actions = cast(list[object], raw_actions_obj)
        if len(raw_actions) > MAX_ACTION_CHUNK_STEPS:
            raise PolicyBridgeError(
                f"actions_rad exceeds maximum chunk size {MAX_ACTION_CHUNK_STEPS}"
            )
        actions = tuple(
            _parse_float_sequence(step, f"actions_rad[{idx}]", allow_non_finite=True)
            for idx, step in enumerate(raw_actions)
        )
        dt_s = max(0.002, min(0.1, _read_float(payload, "dt_s", 0.02)))
        policy_id_raw = payload.get("policy_id", "studio-external-policy")
        policy_id = (
            policy_id_raw.strip()
            if isinstance(policy_id_raw, str) and policy_id_raw.strip()
            else "studio-external-policy"
        )
        obs = PolicyObservation(
            timestamp_s=0.0,
            joint_names=chain.joint_names,
            joint_positions_rad=raw_obs_pos,
            joint_velocities_rad_s=obs_vel,
            joint_torques_nm=obs_trq,
            task_instruction="Studio PolicyShield evaluation",
        )
        chunk = PolicyActionChunk(
            joint_names=chain.joint_names,
            actions_rad=actions,
            dt_s=dt_s,
            policy_id=policy_id,
        )
        shield = PolicyShield(solver, config=shield_cfg, world_state=world_state)
        evaluation = shield.evaluate(chunk, obs)
        return {
            "schema_version": schema_version,
            "robot_id": robot_id,
            "scenario": "custom",
            "joint_names": list(chain.joint_names),
            "evaluation": evaluation.to_dict(),
        }

    # Default mode: deterministic stress probe
    scen_raw = payload.get("scenario", "nominal")
    if not isinstance(scen_raw, str) or scen_raw not in _VALID_SCENARIOS:
        raise PolicyBridgeError(f"unsupported PolicyShield scenario {scen_raw!r}")
    scenario = cast(PolicyStressScenario, scen_raw)

    current_positions: tuple[float, ...] | None = None
    raw_curr = payload.get("current_positions")
    if raw_curr is not None:
        current_positions = _parse_float_sequence(raw_curr, "current_positions")

    obs, chunk, active_world = build_policy_shield_probe(
        solver,
        scenario,
        current_positions=current_positions,
        world_state=world_state,
    )
    shield = PolicyShield(solver, config=shield_cfg, world_state=active_world)
    evaluation = shield.evaluate(chunk, obs)
    return {
        "schema_version": schema_version,
        "robot_id": robot_id,
        "scenario": scenario,
        "joint_names": list(chain.joint_names),
        "evaluation": evaluation.to_dict(),
    }
