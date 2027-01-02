"""Bounded local-first loopback control bridge between StudioHost and the HIYELX Python SDK."""

from __future__ import annotations

import math
import platform as _platform
import re
import uuid
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from datetime import UTC, datetime
from threading import RLock
from typing import Final, cast

from hiyelx import __version__ as _PACKAGE_VERSION
from hiyelx.config.v2 import RobotConfig, load_robot_config_from_str
from hiyelx.kinematics.solver import HIYELXSolver
from hiyelx.kinematics.types import JointTarget, Pose
from hiyelx.motion.collision import CollisionChecker
from hiyelx.motion.contracts import MotionConstraints, ObstacleGeometry, WorldState
from hiyelx.motion.frames import (
    FrameTreeError,
    extract_attached_frame_geometries,
    extract_frame_obstacles,
    list_controllable_target_frames,
    resolve_target_frame_chain,
)
from hiyelx.motion.service import HiyelxMotionService, ServiceProfile
from hiyelx.motion.studio_bridge import chain_from_preset, chain_from_robot_config
from hiyelx.motion.types import MotionCollisionError
from hiyelx.studio.replay import (
    ReplayResourceState,
    ReplayRunSummary,
    ReplayTimeline,
    ReplayTimelineFrame,
)

_MAX_ROBOT_YAML_CHARS: Final[int] = 49_152
_MAX_GRASPABLE_WORLD_OBJECT_M: Final[float] = 0.25
_GRASP_TARGET_MARGIN_M: Final[float] = 0.05
_MAX_ENV_OBSTACLES: Final[int] = 64
_MAX_RECORDED_RUNS: Final[int] = 20
_MAX_RECORDED_FRAMES_PER_RUN: Final[int] = 400
_CRITICAL_RUN_EVENT_TYPES: Final[frozenset[str]] = frozenset(
    {
        "program_start",
        "program_step",
        "program_finish",
        "safe_stop",
        "motion_collision",
    }
)
_RUN_UUID4_PATTERN: Final[re.Pattern[str]] = re.compile(
    r"^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$"
)

_IDENTIFIER_PATTERN: Final[re.Pattern[str]] = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$")
_HEX_COLOR_PATTERN: Final[re.Pattern[str]] = re.compile(r"^#[0-9a-fA-F]{6}$")
_WORLD_OBJECT_SHAPES: Final[frozenset[str]] = frozenset({"box", "sphere", "cylinder"})
_MAX_RESOURCES: Final[int] = 64
_MAX_WORLD_OBJECTS: Final[int] = 64
_MAX_WORLD_COORD_M: Final[float] = 10.0
_MIN_WORLD_SIZE_M: Final[float] = 0.005
_MAX_WORLD_SIZE_M: Final[float] = 5.0
_MAX_JOINTS: Final[int] = 32
_MAX_GRIPPERS: Final[int] = 16
_MAX_JOINT_ANGLE_DEG: Final[float] = 720.0
_MAX_JOINT_ANGLE_RAD: Final[float] = math.radians(_MAX_JOINT_ANGLE_DEG)
_MAX_GRIPPER_APERTURE_M: Final[float] = 0.5
_DEFAULT_OPEN_APERTURE_M: Final[float] = 0.08
_DEFAULT_JOINT_NAMES: Final[tuple[str, ...]] = (
    "shoulder_pan",
    "shoulder_lift",
    "elbow_flex",
    "wrist_roll",
    "wrist_pitch",
    "wrist_yaw",
)

# Bidirectional canonical joint aliases between Studio URDF chains (`joint_1..joint_6`,
# `wrist_flex`) and preset `sim.arm` models (`shoulder_pan..wrist_yaw`, `wrist_pitch`).
_JOINT_ALIAS_GROUPS: Final[tuple[tuple[str, ...], ...]] = (
    ("joint_1", "shoulder_pan", "arm_joint_1"),
    ("joint_2", "shoulder_lift", "arm_joint_2"),
    ("joint_3", "elbow_flex", "arm_joint_3"),
    ("joint_4", "wrist_roll", "arm_joint_4"),
    ("joint_5", "wrist_pitch", "wrist_flex", "arm_joint_5"),
    ("joint_6", "wrist_yaw", "arm_joint_6"),
)


def _resolve_joint_alias(
    incoming_name: str,
    active_joint_names: Sequence[str],
) -> str | None:
    """Map a known canonical alias (e.g. `shoulder_pan` -> `joint_1`) onto an active joint."""
    if incoming_name in active_joint_names:
        return incoming_name
    for group in _JOINT_ALIAS_GROUPS:
        if incoming_name in group:
            for candidate in group:
                if candidate in active_joint_names:
                    return candidate
    return None


def _build_chain_to_active_joint_map(
    chain_joint_names: Sequence[str],
    active_joint_names: Sequence[str],
) -> dict[str, str]:
    """Map solver chain joint names onto Studio's synced joint names when DOF matches."""
    if not active_joint_names or len(active_joint_names) != len(chain_joint_names):
        return {name: name for name in chain_joint_names}
    if all(name in active_joint_names for name in chain_joint_names):
        return {name: name for name in chain_joint_names}
    return {
        chain_name: active_name
        for chain_name, active_name in zip(chain_joint_names, active_joint_names, strict=True)
    }


class MachineBridgeError(Exception):
    """Sanitized, non-sensitive error mapped to StudioHost HTTP error codes."""

    def __init__(self, code: str = "invalid_request") -> None:
        super().__init__(code)
        self.code = code


def _utc_now_iso() -> str:
    return datetime.now(UTC).isoformat().replace("+00:00", "Z")


def _as_mapping(raw: object) -> Mapping[object, object] | None:
    if isinstance(raw, Mapping):
        return cast(Mapping[object, object], raw)
    return None


def _as_sequence(raw: object) -> Sequence[object] | None:
    if isinstance(raw, Sequence) and not isinstance(raw, (str, bytes)):
        return cast(Sequence[object], raw)
    return None


def _require_identifier(raw: object) -> str:
    if not isinstance(raw, str) or _IDENTIFIER_PATTERN.fullmatch(raw) is None:
        raise MachineBridgeError("invalid_request")
    return raw


def _require_optional_short_text(raw: object, *, max_len: int = 128) -> str | None:
    if raw is None:
        return None
    if not isinstance(raw, str):
        raise MachineBridgeError("invalid_request")
    cleaned = raw.strip()
    if not cleaned or len(cleaned) > max_len:
        raise MachineBridgeError("invalid_request")
    if any(ord(ch) < 32 or ord(ch) == 127 for ch in cleaned):
        raise MachineBridgeError("invalid_request")
    return cleaned


def _require_finite_number(raw: object) -> float:
    if isinstance(raw, bool) or not isinstance(raw, (int, float)):
        raise MachineBridgeError("invalid_request")
    value = float(raw)
    if not math.isfinite(value):
        raise MachineBridgeError("invalid_request")
    return value


def _validate_angle_rad(value_rad: float) -> float:
    if not math.isfinite(value_rad) or abs(value_rad) > _MAX_JOINT_ANGLE_RAD:
        raise MachineBridgeError("invalid_request")
    return round(value_rad, 6)


def _is_grasp_target_world_object(
    tx: float,
    ty: float,
    tz: float,
    pos_m: Sequence[float],
    size_m: Sequence[float],
) -> bool:
    """Return True when `(tx, ty, tz)` directly targets a small dynamic workpiece."""
    if max(size_m) > _MAX_GRASPABLE_WORLD_OBJECT_M:
        return False
    return (
        abs(tx - pos_m[0]) <= size_m[0] * 0.5 + _GRASP_TARGET_MARGIN_M
        and abs(ty - pos_m[1]) <= size_m[1] * 0.5 + _GRASP_TARGET_MARGIN_M
        and abs(tz - pos_m[2]) <= size_m[2] * 0.5 + _GRASP_TARGET_MARGIN_M
    )


def _sanitize_safe_stop_reason(raw: object, *, max_len: int = 128) -> str | None:
    """Sanitize and truncate a safe_stop reason without ever rejecting an emergency stop."""
    if raw is None:
        return None
    if not isinstance(raw, str):
        raise MachineBridgeError("invalid_request")
    cleaned = " ".join(
        "".join(ch if 32 <= ord(ch) < 127 else " " for ch in raw).split()
    )
    if not cleaned:
        return None
    return cleaned[:max_len]


def _validate_aperture_m(value_m: float) -> float:
    if not math.isfinite(value_m) or value_m < 0.0 or value_m > _MAX_GRIPPER_APERTURE_M:
        raise MachineBridgeError("invalid_request")
    return round(value_m, 6)


_MAX_NAMED_POSE_SLOTS: Final[int] = 128
_DEFAULT_NAMED_POSES: Final[tuple[tuple[int, str, tuple[float, ...]], ...]] = (
    (1, "Zero", (0.0, 0.0, 0.0, 0.0, 0.0, 0.0)),
)


def _resolve_source(payload: Mapping[str, object], *, default: str = "python_sdk") -> str:
    raw = payload.get("source")
    if isinstance(raw, str) and raw in {"studio", "python_sdk"}:
        return raw
    return default


def _parse_iso_utc(raw: str) -> datetime:
    return datetime.fromisoformat(raw.replace("Z", "+00:00"))


def _world_to_base_local(
    tx: float,
    ty: float,
    tz: float,
    yaw: float,
    base_pose_2d: Mapping[str, float],
) -> tuple[float, float, float, float]:
    """Transform a world-frame SE(3) target into the robot's mobile-base-local frame."""
    bx = float(base_pose_2d.get("x", 0.0))
    by = float(base_pose_2d.get("y", 0.0))
    bt = float(base_pose_2d.get("theta", 0.0))
    if abs(bx) <= 1e-6 and abs(by) <= 1e-6 and abs(bt) <= 1e-6:
        return tx, ty, tz, yaw
    dx = tx - bx
    dy = ty - by
    c = math.cos(-bt)
    s = math.sin(-bt)
    return c * dx - s * dy, s * dx + c * dy, tz, yaw - bt


def _obstacle_to_base_local(
    obs: ObstacleGeometry,
    base_pose_2d: Mapping[str, float],
) -> ObstacleGeometry:
    """Transform a world-frame obstacle into the robot's mobile-base-local frame."""
    bx = float(base_pose_2d.get("x", 0.0))
    by = float(base_pose_2d.get("y", 0.0))
    bt = float(base_pose_2d.get("theta", 0.0))
    if abs(bx) <= 1e-6 and abs(by) <= 1e-6 and abs(bt) <= 1e-6:
        return obs
    ox, oy, oz = obs.position
    lx, ly, lz, lyaw = _world_to_base_local(ox, oy, oz, obs.orientation_rpy[2], base_pose_2d)
    return ObstacleGeometry(
        name=obs.name,
        shape=obs.shape,
        position=(round(lx, 6), round(ly, 6), round(lz, 6)),
        radius_m=obs.radius_m,
        size_xyz_m=obs.size_xyz_m,
        orientation_rpy=(obs.orientation_rpy[0], obs.orientation_rpy[1], round(lyaw, 6)),
        frame_id=obs.frame_id,
    )


def _env_obstacle_to_geometry(obs: Mapping[str, object]) -> ObstacleGeometry:
    pos = cast(list[float], obs["position_m"])
    shape = str(obs.get("shape", "box"))
    name = str(obs.get("name") or obs.get("id") or "env-obstacle")
    if shape == "sphere":
        radius = float(cast(float, obs.get("radius_m", 0.05)))
        return ObstacleGeometry(
            name=name,
            shape="sphere",
            position=(pos[0], pos[1], pos[2]),
            radius_m=max(0.01, radius),
        )
    size = cast(list[float], obs["size_m"])
    return ObstacleGeometry(
        name=name,
        shape="box",
        position=(pos[0], pos[1], pos[2]),
        size_xyz_m=(size[0], size[1], size[2]),
    )


def _empty_replay_frames() -> list[ReplayTimelineFrame]:
    return []


@dataclass
class _LiveRecordedRun:
    run_id: str
    session_id: str
    started_at: str
    machine_id: str = "local-machine"
    ended_at: str | None = None
    result: str | None = "running"
    stop_reason: str | None = None
    frames: list[ReplayTimelineFrame] = field(default_factory=_empty_replay_frames)
    fault_count: int = 0
    last_motion_frame_ts: float = 0.0


def _build_default_named_poses(joint_names: Sequence[str]) -> dict[int, dict[str, object]]:
    """Every robot starts with only the built-in `Zero` pose (slot 1)."""
    out: dict[int, dict[str, object]] = {}
    for slot, label, degs in _DEFAULT_NAMED_POSES:
        jmap = {
            name: degs[idx] if idx < len(degs) else 0.0
            for idx, name in enumerate(joint_names)
        }
        out[slot] = {
            "joints_deg": jmap,
            "name": label,
            "slot": slot,
            "updated_by": "studio",
        }
    return out


class LiveMachineControlStore:
    """Thread-safe in-memory machine state shared between Studio UI and local Python SDK."""

    def __init__(self) -> None:
        self._lock = RLock()
        self._machine_id: str = "local-machine"
        self._machine_name: str = "HIYELX Local Machine"
        self._revision: int = 0
        self._command_revision: int = 0
        self._resources: list[dict[str, str]] = []
        self._joint_names: list[str] = list(_DEFAULT_JOINT_NAMES)
        self._joint_positions_rad: dict[str, float] = {
            name: 0.0 for name in _DEFAULT_JOINT_NAMES
        }
        self._gripper_apertures_m: dict[str, float] = {}
        self._world_objects: dict[str, dict[str, object]] = {}
        self._environment_obstacles: list[dict[str, object]] = []
        self._recorded_runs: list[_LiveRecordedRun] = []
        self._active_run_id: str | None = None
        self._named_poses: dict[int, dict[str, object]] = _build_default_named_poses(
            _DEFAULT_JOINT_NAMES
        )
        self._base_pose_2d: dict[str, float] = {"theta": 0.0, "x": 0.0, "y": 0.0}
        self._camera_frame_counters: dict[str, int] = {}
        self._safe_stopped: bool = False
        self._last_command: str | None = None
        self._last_source: str = "studio"
        self._updated_at_utc: str = _utc_now_iso()
        self._robot_config: RobotConfig | None = None

    def snapshot(self, *, schema_version: str = "1") -> dict[str, object]:
        """Return a JSON-serializable snapshot of live machine state."""
        with self._lock:
            joint_positions_rad = {
                name: self._joint_positions_rad.get(name, 0.0)
                for name in self._joint_names
            }
            for extra_name, extra_val in self._joint_positions_rad.items():
                if extra_name not in joint_positions_rad:
                    joint_positions_rad[extra_name] = extra_val
            joint_positions_deg = {
                name: round(math.degrees(val), 4)
                for name, val in joint_positions_rad.items()
            }
            target_frames = (
                list(list_controllable_target_frames(self._robot_config))
                if self._robot_config is not None
                else ["tool0"]
            )
            named_poses_out: list[dict[str, object]] = []
            for slot in sorted(self._named_poses):
                entry = self._named_poses[slot]
                copied: dict[str, object] = {
                    "joints_deg": dict(cast(dict[str, float], entry["joints_deg"])),
                    "name": entry["name"],
                    "slot": entry["slot"],
                    "updated_by": entry.get("updated_by", "studio"),
                }
                if "base_pose_2d" in entry and entry["base_pose_2d"] is not None:
                    copied["base_pose_2d"] = dict(cast(dict[str, float], entry["base_pose_2d"]))
                named_poses_out.append(copied)

            return {
                "base_pose_2d": dict(self._base_pose_2d),
                "command_revision": self._command_revision,
                "environment_obstacle_count": len(self._environment_obstacles),
                "gripper_apertures_m": dict(self._gripper_apertures_m),
                "joint_names": list(self._joint_names),
                "joint_positions_deg": joint_positions_deg,
                "joint_positions_rad": joint_positions_rad,
                "last_command": self._last_command,
                "last_source": self._last_source,
                "machine_id": self._machine_id,
                "machine_name": self._machine_name,
                "named_poses": named_poses_out,
                "recorded_run_count": len(self._recorded_runs),
                "resources": [dict(item) for item in self._resources],
                "revision": self._revision,
                "safe_stopped": self._safe_stopped,
                "schema_version": schema_version,
                "target_frames": target_frames,
                "updated_at_utc": self._updated_at_utc,
                "world_objects": [
                    {
                        "color": obj["color"],
                        "id": obj["id"],
                        "label": obj["label"],
                        "orientation_ov_deg": list(cast(list[float], obj["orientation_ov_deg"])),
                        "parent": obj["parent"],
                        "position_m": list(cast(list[float], obj["position_m"])),
                        "shape": obj["shape"],
                        "size_m": list(cast(list[float], obj["size_m"])),
                    }
                    for obj in self._world_objects.values()
                ],
            }

    def handle_command(
        self,
        payload: Mapping[str, object],
        *,
        schema_version: str = "1",
    ) -> dict[str, object]:
        """Validate and execute one loopback machine bridge command."""
        raw_action = payload.get("action")
        if not isinstance(raw_action, str):
            raise MachineBridgeError("invalid_request")
        action = raw_action.strip().lower()
        if action == "sync_config":
            self._handle_sync_config(payload)
        elif action == "move_joints":
            self._handle_move_joints(payload)
        elif action == "move_to_frame":
            self._handle_move_to_frame(payload)
        elif action == "plan_move_to_frame":
            planned = self._handle_plan_move_to_frame(payload)
            snap = self.snapshot(schema_version=schema_version)
            snap["planned_trajectory"] = planned
            return snap
        elif action == "zero":
            self._handle_zero(payload)
        elif action == "set_gripper":
            self._handle_set_gripper(payload)
        elif action == "set_base_pose":
            self._handle_set_base_pose(payload)
        elif action == "capture_camera":
            reading = self._handle_capture_camera(payload)
            snap = self.snapshot(schema_version=schema_version)
            snap["sensor_reading"] = reading
            return snap
        elif action == "read_imu":
            reading = self._handle_read_imu(payload)
            snap = self.snapshot(schema_version=schema_version)
            snap["sensor_reading"] = reading
            return snap
        elif action == "set_world_object":
            self._handle_set_world_object(payload)
        elif action == "remove_world_object":
            self._handle_remove_world_object(payload)
        elif action == "clear_world_objects":
            self._handle_clear_world_objects(payload)
        elif action == "sync_environment":
            self._handle_sync_environment(payload)
        elif action == "record_run_event":
            self._handle_record_run_event(payload)
        elif action == "set_named_pose":
            self._handle_set_named_pose(payload)
        elif action == "delete_named_pose":
            self._handle_delete_named_pose(payload)
        elif action == "sync_named_poses":
            self._handle_sync_named_poses(payload)
        elif action == "safe_stop":
            self._handle_safe_stop(payload)
        elif action == "clear_safe_stop":
            self._handle_clear_safe_stop(payload)
        else:
            raise MachineBridgeError("invalid_request")
        if action in {
            "move_joints",
            "move_to_frame",
            "zero",
            "set_gripper",
            "set_base_pose",
            "set_world_object",
            "remove_world_object",
        }:
            self._maybe_record_active_motion_frame(action)
        return self.snapshot(schema_version=schema_version)

    def _handle_sync_config(self, payload: Mapping[str, object]) -> None:
        machine_id = _require_identifier(payload.get("machine_id"))
        machine_name = _require_optional_short_text(payload.get("machine_name")) or machine_id

        raw_resources = _as_sequence(payload.get("resources", []))
        if raw_resources is None or len(raw_resources) > _MAX_RESOURCES:
            raise MachineBridgeError("invalid_request")
        parsed_resources: list[dict[str, str]] = []
        seen_ids: set[str] = set()
        for item_raw in raw_resources:
            item = _as_mapping(item_raw)
            if item is None:
                raise MachineBridgeError("invalid_request")
            res_id = _require_identifier(item.get("id"))
            if res_id in seen_ids:
                raise MachineBridgeError("invalid_request")
            seen_ids.add(res_id)
            model = _require_optional_short_text(item.get("model"), max_len=96)
            if model is None:
                raise MachineBridgeError("invalid_request")
            category = _require_optional_short_text(item.get("category"), max_len=48) or "actuator"
            parent = _require_optional_short_text(item.get("parent"), max_len=64) or "world"
            parsed_resources.append(
                {
                    "category": category,
                    "id": res_id,
                    "model": model,
                    "parent": parent,
                }
            )

        raw_joint_names = payload.get("joint_names")
        parsed_joint_names: list[str] | None = None
        if raw_joint_names is not None:
            joint_seq = _as_sequence(raw_joint_names)
            if joint_seq is None or len(joint_seq) > _MAX_JOINTS:
                raise MachineBridgeError("invalid_request")
            parsed_joint_names = []
            seen_joints: set[str] = set()
            for entry in joint_seq:
                j_name = _require_identifier(entry)
                if j_name in seen_joints:
                    raise MachineBridgeError("invalid_request")
                seen_joints.add(j_name)
                parsed_joint_names.append(j_name)

        raw_initial_joints = payload.get("joint_positions_rad")
        parsed_initial_joints: dict[str, float] | None = None
        if raw_initial_joints is not None:
            joint_map = _as_mapping(raw_initial_joints)
            if joint_map is None or len(joint_map) > _MAX_JOINTS:
                raise MachineBridgeError("invalid_request")
            parsed_initial_joints = {}
            for j_key, j_val in joint_map.items():
                j_name = _require_identifier(j_key)
                parsed_initial_joints[j_name] = _validate_angle_rad(_require_finite_number(j_val))

        raw_grippers = payload.get("gripper_apertures_m")
        parsed_grippers: dict[str, float] | None = None
        if raw_grippers is not None:
            gripper_map = _as_mapping(raw_grippers)
            if gripper_map is None or len(gripper_map) > _MAX_GRIPPERS:
                raise MachineBridgeError("invalid_request")
            parsed_grippers = {}
            for g_key, g_val in gripper_map.items():
                g_name = _require_identifier(g_key)
                parsed_grippers[g_name] = _validate_aperture_m(_require_finite_number(g_val))

        raw_robot_yaml = payload.get("robot_yaml")
        parsed_robot_config: RobotConfig | None = None
        if raw_robot_yaml is not None:
            if not isinstance(raw_robot_yaml, str) or len(raw_robot_yaml) > _MAX_ROBOT_YAML_CHARS:
                raise MachineBridgeError("invalid_request")
            if raw_robot_yaml.strip():
                try:
                    parsed_robot_config = load_robot_config_from_str(raw_robot_yaml)
                except Exception as exc:
                    raise MachineBridgeError("invalid_request") from exc

        if parsed_joint_names is None and parsed_robot_config is not None:
            parsed_joint_names = [
                j.name for j in chain_from_robot_config(parsed_robot_config).joints
            ]

        with self._lock:
            switched_machine = machine_id != self._machine_id
            prev_machine_id = self._machine_id
            self._machine_id = machine_id
            self._machine_name = machine_name
            if machine_id != "local-machine" and prev_machine_id == "local-machine":
                for recorded in self._recorded_runs:
                    if recorded.machine_id == "local-machine":
                        recorded.machine_id = machine_id
            self._resources = parsed_resources
            if parsed_robot_config is not None:
                self._robot_config = parsed_robot_config
            elif switched_machine:
                self._robot_config = None
            if parsed_joint_names is not None:
                self._joint_names = parsed_joint_names
                next_joints: dict[str, float] = {}
                for name in parsed_joint_names:
                    if not switched_machine and name in self._joint_positions_rad:
                        next_joints[name] = self._joint_positions_rad[name]
                    elif parsed_initial_joints is not None and name in parsed_initial_joints:
                        next_joints[name] = parsed_initial_joints[name]
                    else:
                        next_joints[name] = 0.0
                self._joint_positions_rad = next_joints
                if switched_machine:
                    self._named_poses = _build_default_named_poses(self._joint_names)
                else:
                    self._named_poses[1] = _build_default_named_poses(self._joint_names)[1]
            elif switched_machine and parsed_initial_joints is not None:
                self._joint_positions_rad = dict(parsed_initial_joints)
                self._named_poses = _build_default_named_poses(self._joint_names)

            if parsed_grippers is not None:
                if switched_machine:
                    self._gripper_apertures_m = dict(parsed_grippers)
                else:
                    for g_name, g_val in parsed_grippers.items():
                        self._gripper_apertures_m.setdefault(g_name, g_val)
            else:
                for res in parsed_resources:
                    if "gripper" in res["model"] or "gripper" in res["id"]:
                        self._gripper_apertures_m.setdefault(res["id"], _DEFAULT_OPEN_APERTURE_M)

            self._revision += 1
            self._updated_at_utc = _utc_now_iso()

    def _handle_move_joints(self, payload: Mapping[str, object]) -> None:
        raw_component = payload.get("component")
        component = _require_identifier(raw_component) if raw_component is not None else None
        raw_units = payload.get("units", "deg")
        if raw_units not in {"deg", "rad"}:
            raise MachineBridgeError("invalid_request")
        is_degrees = raw_units == "deg"
        raw_values = payload.get("values")
        label = _require_optional_short_text(payload.get("label"), max_len=64)

        seq_values = _as_sequence(raw_values)
        map_values = _as_mapping(raw_values)

        with self._lock:
            updates: dict[str, float] = {}
            if seq_values is not None:
                if len(seq_values) == 0 or len(seq_values) > _MAX_JOINTS:
                    raise MachineBridgeError("invalid_request")
                if len(self._joint_names) == 0:
                    self._joint_names = [f"joint_{i + 1}" for i in range(len(seq_values))]
                if len(seq_values) > len(self._joint_names):
                    raise MachineBridgeError("invalid_request")
                for idx, entry in enumerate(seq_values):
                    num = _require_finite_number(entry)
                    rad_val = math.radians(num) if is_degrees else num
                    updates[self._joint_names[idx]] = _validate_angle_rad(rad_val)
            elif map_values is not None:
                if len(map_values) == 0 or len(map_values) > _MAX_JOINTS:
                    raise MachineBridgeError("invalid_request")
                incoming_entries: list[tuple[str, float]] = []
                for raw_key, entry in map_values.items():
                    j_name = _require_identifier(raw_key)
                    num = _require_finite_number(entry)
                    rad_val = math.radians(num) if is_degrees else num
                    incoming_entries.append((j_name, _validate_angle_rad(rad_val)))
                # If a full-DOF dict uses alternate canonical joint names (e.g.
                # `shoulder_pan..wrist_yaw` while Studio synced `joint_1..joint_6`),
                # map onto the active joint names so Operate animates cleanly.
                positional_alias = (
                    bool(self._joint_names)
                    and len(incoming_entries) == len(self._joint_names)
                    and all(name not in self._joint_names for name, _ in incoming_entries)
                    and all(
                        _resolve_joint_alias(name, self._joint_names) is not None
                        for name, _ in incoming_entries
                    )
                )
                for idx, (j_name, validated_rad) in enumerate(incoming_entries):
                    resolved_name = (
                        self._joint_names[idx]
                        if positional_alias
                        else (_resolve_joint_alias(j_name, self._joint_names) or j_name)
                    )
                    updates[resolved_name] = validated_rad
                    if resolved_name not in self._joint_names:
                        if len(self._joint_names) >= _MAX_JOINTS:
                            raise MachineBridgeError("invalid_request")
                        self._joint_names.append(resolved_name)
            else:
                raise MachineBridgeError("invalid_request")

            for j_name, rad_val in updates.items():
                self._joint_positions_rad[j_name] = rad_val
            self._safe_stopped = False
            self._last_command = (
                label
                if label is not None
                else (f"{component}.move_joints" if component else "move_joints")
            )
            self._last_source = _resolve_source(payload)
            self._revision += 1
            self._command_revision += 1
            self._updated_at_utc = _utc_now_iso()

    def _handle_move_to_frame(self, payload: Mapping[str, object]) -> None:
        tx = _require_finite_number(payload.get("x"))
        ty = _require_finite_number(payload.get("y"))
        tz = _require_finite_number(payload.get("z"))
        if max(abs(tx), abs(ty), abs(tz)) > _MAX_WORLD_COORD_M:
            raise MachineBridgeError("invalid_request")

        raw_roll = payload.get("roll")
        raw_pitch = payload.get("pitch")
        raw_yaw = payload.get("yaw")
        has_orient = any(val is not None for val in (raw_roll, raw_pitch, raw_yaw))
        roll = _require_finite_number(raw_roll) if raw_roll is not None else 0.0
        pitch = _require_finite_number(raw_pitch) if raw_pitch is not None else 0.0
        yaw = _require_finite_number(raw_yaw) if raw_yaw is not None else 0.0

        raw_frame = payload.get("frame")
        frame_name = _require_identifier(raw_frame) if raw_frame is not None else None
        label = _require_optional_short_text(payload.get("label"), max_len=64)

        with self._lock:
            config = self._robot_config
            base_pose_snapshot = dict(self._base_pose_2d)
            if config is not None:
                base_chain = chain_from_robot_config(config)
                try:
                    resolved = resolve_target_frame_chain(config, base_chain, frame_name)
                except FrameTreeError as exc:
                    raise MachineBridgeError("invalid_frame") from exc
                effective_chain = resolved.chain
                resolved_frame_name = resolved.target_frame
                frame_obstacles = extract_frame_obstacles(config)
                attached_geoms = extract_attached_frame_geometries(
                    config,
                    target_frame=resolved_frame_name,
                )
            else:
                if frame_name is not None and frame_name not in {"tool0", "ee_link"}:
                    raise MachineBridgeError("invalid_frame")
                effective_chain = chain_from_preset("6-dof-arm", self._machine_id)
                resolved_frame_name = "tool0"
                frame_obstacles = ()
                attached_geoms = ()

            chain_names = [j.name for j in effective_chain.joints]
            chain_to_active = _build_chain_to_active_joint_map(chain_names, self._joint_names)
            seed_joints = {
                j.name: self._joint_positions_rad.get(
                    chain_to_active[j.name],
                    self._joint_positions_rad.get(j.name, 0.0),
                )
                for j in effective_chain.joints
            }
            solver = HIYELXSolver(effective_chain)
            ltx, lty, ltz, lyaw = _world_to_base_local(tx, ty, tz, yaw, base_pose_snapshot)
            target_pose = Pose(x=ltx, y=lty, z=ltz, roll=roll, pitch=pitch, yaw=lyaw)
            ik_result = solver.solve_ik(
                target_pose,
                initial_joints=seed_joints,
                position_tolerance_m=0.006,
                orientation_weight=0.35 if has_orient else 0.0,
                multi_seed=True,
                avoid_collision=True,
            )
            if not ik_result.converged:
                raise MachineBridgeError("target_unreachable")

            solved_map = ik_result.joint_target.as_dict()
            env_obs = tuple(
                _obstacle_to_base_local(_env_obstacle_to_geometry(obs), base_pose_snapshot)
                for obs in self._environment_obstacles
            )
            local_frame_obs = tuple(
                _obstacle_to_base_local(obs, base_pose_snapshot) for obs in frame_obstacles
            )
            all_static_obs = (*local_frame_obs, *env_obs)
            if all_static_obs or attached_geoms:
                checker = CollisionChecker(solver)
                world = WorldState(obstacles=all_static_obs, attached_geometries=attached_geoms)
                q_vec = [solved_map[j.name] for j in effective_chain.joints]
                violation = checker.check_state(q_vec, world)
                if violation is not None:
                    self._record_fault_locked(
                        event_type="motion_collision",
                        fault_code="MOTION_COLLISION",
                        summary=f"move_to_frame blocked by obstacle ({resolved_frame_name})",
                    )
                    raise MachineBridgeError("motion_collision")

            output_names = [chain_to_active[j.name] for j in effective_chain.joints]
            self._joint_names = output_names
            for j_name, rad_val in solved_map.items():
                target_key = chain_to_active.get(j_name, j_name)
                self._joint_positions_rad[target_key] = _validate_angle_rad(rad_val)
            self._safe_stopped = False
            self._last_command = label if label is not None else f"move_to:{resolved_frame_name}"
            self._last_source = _resolve_source(payload)
            self._revision += 1
            self._command_revision += 1
            self._updated_at_utc = _utc_now_iso()

    def _handle_zero(self, payload: Mapping[str, object]) -> None:
        raw_component = payload.get("component")
        component = _require_identifier(raw_component) if raw_component is not None else None
        with self._lock:
            for name in self._joint_names:
                self._joint_positions_rad[name] = 0.0
            for name in tuple(self._joint_positions_rad):
                self._joint_positions_rad[name] = 0.0
            self._safe_stopped = False
            self._last_command = f"{component}.zero" if component else "zero"
            self._last_source = _resolve_source(payload)
            self._revision += 1
            self._command_revision += 1
            self._updated_at_utc = _utc_now_iso()

    def _handle_set_gripper(self, payload: Mapping[str, object]) -> None:
        raw_component = payload.get("component", "gripper-1")
        component = _require_identifier(raw_component)
        raw_mode = payload.get("mode", "aperture")
        if raw_mode not in {"open", "close", "aperture"}:
            raise MachineBridgeError("invalid_request")

        if raw_mode == "open":
            raw_ap = payload.get("aperture_m", _DEFAULT_OPEN_APERTURE_M)
            aperture_m = _validate_aperture_m(_require_finite_number(raw_ap))
        elif raw_mode == "close":
            raw_ap = payload.get("aperture_m", 0.0)
            aperture_m = _validate_aperture_m(_require_finite_number(raw_ap))
        else:
            if "aperture_m" not in payload:
                raise MachineBridgeError("invalid_request")
            aperture_m = _validate_aperture_m(_require_finite_number(payload["aperture_m"]))

        with self._lock:
            if (
                component not in self._gripper_apertures_m
                and len(self._gripper_apertures_m) >= _MAX_GRIPPERS
            ):
                raise MachineBridgeError("invalid_request")
            self._gripper_apertures_m[component] = aperture_m
            self._safe_stopped = False
            self._last_command = f"{component}.{raw_mode}"
            self._last_source = _resolve_source(payload)
            self._revision += 1
            self._command_revision += 1
            self._updated_at_utc = _utc_now_iso()

    def _handle_safe_stop(self, payload: Mapping[str, object]) -> None:
        reason = _sanitize_safe_stop_reason(payload.get("reason"), max_len=128)
        with self._lock:
            self._safe_stopped = True
            self._last_command = f"safe_stop:{reason}" if reason else "safe_stop"
            self._last_source = _resolve_source(payload)
            self._revision += 1
            self._command_revision += 1
            self._updated_at_utc = _utc_now_iso()
            self._record_fault_locked(
                event_type="safe_stop",
                fault_code="SAFE_STOP_ENGAGED",
                summary=f"safe_stop triggered{f': {reason}' if reason else ''}",
            )

    def _handle_clear_safe_stop(self, payload: Mapping[str, object]) -> None:
        with self._lock:
            self._safe_stopped = False
            self._last_command = "clear_safe_stop"
            self._last_source = _resolve_source(payload)
            self._revision += 1
            self._command_revision += 1
            self._updated_at_utc = _utc_now_iso()

    def _handle_set_world_object(self, payload: Mapping[str, object]) -> None:
        obj_id = _require_identifier(payload.get("id"))
        raw_parent = payload.get("parent", "world")
        parent = _require_identifier(raw_parent)
        raw_shape = payload.get("shape", "box")
        if not isinstance(raw_shape, str) or raw_shape not in _WORLD_OBJECT_SHAPES:
            raise MachineBridgeError("invalid_request")

        raw_pos = _as_sequence(payload.get("position_m"))
        if raw_pos is None or len(raw_pos) != 3:
            raise MachineBridgeError("invalid_request")
        pos_m = [round(_require_finite_number(v), 6) for v in raw_pos]
        if any(abs(v) > _MAX_WORLD_COORD_M for v in pos_m):
            raise MachineBridgeError("invalid_request")

        raw_size = _as_sequence(payload.get("size_m", (0.08, 0.08, 0.08)))
        if raw_size is None or len(raw_size) != 3:
            raise MachineBridgeError("invalid_request")
        size_m = [round(_require_finite_number(v), 6) for v in raw_size]
        if any(v < _MIN_WORLD_SIZE_M or v > _MAX_WORLD_SIZE_M for v in size_m):
            raise MachineBridgeError("invalid_request")

        raw_ov = _as_sequence(payload.get("orientation_ov_deg", (0.0, 0.0, 1.0, 0.0)))
        if raw_ov is None or len(raw_ov) != 4:
            raise MachineBridgeError("invalid_request")
        ov_deg = [round(_require_finite_number(v), 6) for v in raw_ov]
        if math.hypot(ov_deg[0], ov_deg[1], ov_deg[2]) < 1e-9 or abs(ov_deg[3]) > 720.0:
            raise MachineBridgeError("invalid_request")

        raw_color = payload.get("color", "#3b82f6")
        if not isinstance(raw_color, str) or _HEX_COLOR_PATTERN.fullmatch(raw_color) is None:
            raise MachineBridgeError("invalid_request")

        label = _require_optional_short_text(payload.get("label"), max_len=64) or obj_id

        with self._lock:
            if (
                obj_id not in self._world_objects
                and len(self._world_objects) >= _MAX_WORLD_OBJECTS
            ):
                raise MachineBridgeError("invalid_request")
            self._world_objects[obj_id] = {
                "color": raw_color,
                "id": obj_id,
                "label": label,
                "orientation_ov_deg": ov_deg,
                "parent": parent,
                "position_m": pos_m,
                "shape": raw_shape,
                "size_m": size_m,
            }
            self._last_command = f"world.set:{obj_id}"
            self._last_source = _resolve_source(payload)
            self._revision += 1
            self._command_revision += 1
            self._updated_at_utc = _utc_now_iso()

    def _handle_remove_world_object(self, payload: Mapping[str, object]) -> None:
        obj_id = _require_identifier(payload.get("id"))
        with self._lock:
            self._world_objects.pop(obj_id, None)
            self._last_command = f"world.remove:{obj_id}"
            self._last_source = _resolve_source(payload)
            self._revision += 1
            self._command_revision += 1
            self._updated_at_utc = _utc_now_iso()

    def _parse_named_pose_entry(
        self,
        raw: Mapping[object, object],
        *,
        joint_names: Sequence[str],
    ) -> dict[str, object]:
        raw_slot = raw.get("slot")
        if isinstance(raw_slot, bool) or not isinstance(raw_slot, int):
            raise MachineBridgeError("invalid_request")
        if raw_slot < 1 or raw_slot > _MAX_NAMED_POSE_SLOTS:
            raise MachineBridgeError("invalid_request")
        name = _require_optional_short_text(raw.get("name"), max_len=48)
        if name is None:
            raise MachineBridgeError("invalid_request")

        joints_deg: dict[str, float] = {}
        raw_joints = raw.get("joints_deg")
        if raw_joints is not None:
            seq_vals = _as_sequence(raw_joints)
            map_vals = _as_mapping(raw_joints)
            if seq_vals is not None:
                if len(seq_vals) > _MAX_JOINTS:
                    raise MachineBridgeError("invalid_request")
                names = list(joint_names) if joint_names else [
                    f"joint_{i + 1}" for i in range(len(seq_vals))
                ]
                for idx, val in enumerate(seq_vals):
                    if idx >= len(names):
                        break
                    deg = _require_finite_number(val)
                    _validate_angle_rad(math.radians(deg))
                    joints_deg[names[idx]] = round(deg, 4)
            elif map_vals is not None:
                if len(map_vals) > _MAX_JOINTS:
                    raise MachineBridgeError("invalid_request")
                for raw_key, val in map_vals.items():
                    jname = _require_identifier(raw_key)
                    deg = _require_finite_number(val)
                    _validate_angle_rad(math.radians(deg))
                    joints_deg[jname] = round(deg, 4)
            else:
                raise MachineBridgeError("invalid_request")

        base_pose_2d: dict[str, float] | None = None
        raw_base = raw.get("base_pose_2d")
        if raw_base is not None:
            base_map = _as_mapping(raw_base)
            if base_map is None:
                raise MachineBridgeError("invalid_request")
            bx = _require_finite_number(base_map.get("x", 0.0))
            by = _require_finite_number(base_map.get("y", 0.0))
            bt = _require_finite_number(base_map.get("theta", 0.0))
            if abs(bx) > 100.0 or abs(by) > 100.0 or abs(bt) > 1000.0:
                raise MachineBridgeError("invalid_request")
            base_pose_2d = {"theta": round(bt, 6), "x": round(bx, 6), "y": round(by, 6)}

        raw_source = raw.get("source")
        updated_by = (
            raw_source
            if isinstance(raw_source, str) and raw_source in {"studio", "python_sdk"}
            else "python_sdk"
        )
        entry: dict[str, object] = {
            "joints_deg": joints_deg,
            "name": name,
            "slot": raw_slot,
            "updated_by": updated_by,
        }
        if base_pose_2d is not None:
            entry["base_pose_2d"] = base_pose_2d
        return entry

    def _handle_set_named_pose(self, payload: Mapping[str, object]) -> None:
        with self._lock:
            resolved_payload: dict[object, object] = dict(cast(Mapping[object, object], payload))
            if resolved_payload.get("slot") is None:
                raw_name = _require_optional_short_text(resolved_payload.get("name"), max_len=48)
                if raw_name is None:
                    raise MachineBridgeError("invalid_request")
                target_lower = raw_name.lower()
                matched_slot: int | None = None
                for existing_slot, existing_entry in self._named_poses.items():
                    if existing_slot == 1:
                        continue
                    if str(existing_entry.get("name", "")).strip().lower() == target_lower:
                        matched_slot = existing_slot
                        break
                if matched_slot is None:
                    next_slot = 2
                    while next_slot in self._named_poses and next_slot <= _MAX_NAMED_POSE_SLOTS:
                        next_slot += 1
                    if next_slot > _MAX_NAMED_POSE_SLOTS:
                        raise MachineBridgeError("invalid_request")
                    matched_slot = next_slot
                resolved_payload["slot"] = matched_slot

            entry = self._parse_named_pose_entry(
                resolved_payload,
                joint_names=self._joint_names,
            )
            slot = cast(int, entry["slot"])
            self._named_poses[slot] = entry
            self._last_command = f"pose.save:{slot}:{entry['name']}"
            self._last_source = str(entry["updated_by"])
            self._revision += 1
            self._command_revision += 1
            self._updated_at_utc = _utc_now_iso()

    def _handle_delete_named_pose(self, payload: Mapping[str, object]) -> None:
        raw_slot = payload.get("slot")
        raw_name = payload.get("name")
        with self._lock:
            target_slot: int | None = None
            if raw_slot is not None:
                if isinstance(raw_slot, bool) or not isinstance(raw_slot, int):
                    raise MachineBridgeError("invalid_request")
                target_slot = raw_slot
            elif raw_name is not None:
                name = _require_optional_short_text(raw_name, max_len=48)
                if name is None:
                    raise MachineBridgeError("invalid_request")
                needle = name.lower()
                for existing_slot, existing_entry in self._named_poses.items():
                    if str(existing_entry.get("name", "")).strip().lower() == needle:
                        target_slot = existing_slot
                        break
            else:
                raise MachineBridgeError("invalid_request")

            if target_slot is None or target_slot <= 1 or target_slot not in self._named_poses:
                raise MachineBridgeError("invalid_request")

            removed_name = str(self._named_poses[target_slot].get("name", f"Pose {target_slot}"))
            del self._named_poses[target_slot]
            raw_source = payload.get("source")
            self._last_source = (
                raw_source
                if isinstance(raw_source, str) and raw_source in {"studio", "python_sdk"}
                else "python_sdk"
            )
            self._last_command = f"pose.delete:{target_slot}:{removed_name}"
            self._revision += 1
            self._command_revision += 1
            self._updated_at_utc = _utc_now_iso()

    def _handle_sync_named_poses(self, payload: Mapping[str, object]) -> None:
        raw_poses = _as_sequence(payload.get("poses"))
        if raw_poses is None or len(raw_poses) > _MAX_NAMED_POSE_SLOTS:
            raise MachineBridgeError("invalid_request")
        with self._lock:
            parsed: dict[int, dict[str, object]] = _build_default_named_poses(self._joint_names)
            for item_raw in raw_poses:
                item_map = _as_mapping(item_raw)
                if item_map is None:
                    raise MachineBridgeError("invalid_request")
                copied_item: dict[object, object] = dict(item_map)
                copied_item.setdefault("source", "studio")
                entry = self._parse_named_pose_entry(copied_item, joint_names=self._joint_names)
                slot = cast(int, entry["slot"])
                if slot == 1:
                    # Keep built-in Zero pose pinned at slot 1
                    continue
                parsed[slot] = entry
            self._named_poses = parsed
            self._revision += 1
            self._updated_at_utc = _utc_now_iso()

    def _handle_clear_world_objects(self, payload: Mapping[str, object]) -> None:
        with self._lock:
            self._world_objects.clear()
            self._last_command = "world.clear"
            self._last_source = _resolve_source(payload)
            self._revision += 1
            self._command_revision += 1
            self._updated_at_utc = _utc_now_iso()

    def _handle_sync_environment(self, payload: Mapping[str, object]) -> None:
        raw_obs = _as_sequence(payload.get("obstacles", []))
        if raw_obs is None or len(raw_obs) > _MAX_ENV_OBSTACLES:
            raise MachineBridgeError("invalid_request")
        parsed: list[dict[str, object]] = []
        for idx, item_raw in enumerate(raw_obs):
            item = _as_mapping(item_raw)
            if item is None:
                raise MachineBridgeError("invalid_request")
            obs_id = _require_identifier(item.get("id", f"env-obs-{idx + 1}"))
            obs_name = _require_optional_short_text(item.get("name"), max_len=64) or obs_id
            raw_shape = str(item.get("shape", "box")).strip().lower()
            if raw_shape not in {"box", "cube", "sphere", "cylinder"}:
                raise MachineBridgeError("invalid_request")
            shape = "sphere" if raw_shape == "sphere" else "box"
            raw_pos = _as_sequence(item.get("position_m"))
            if raw_pos is None or len(raw_pos) != 3:
                raise MachineBridgeError("invalid_request")
            pos_m = [round(_require_finite_number(v), 6) for v in raw_pos]
            if any(abs(v) > _MAX_WORLD_COORD_M for v in pos_m):
                raise MachineBridgeError("invalid_request")
            if shape == "sphere":
                radius_m = _require_finite_number(item.get("radius_m", 0.05))
                if radius_m < _MIN_WORLD_SIZE_M or radius_m > _MAX_WORLD_SIZE_M:
                    raise MachineBridgeError("invalid_request")
                parsed.append(
                    {
                        "id": obs_id,
                        "name": obs_name,
                        "position_m": pos_m,
                        "radius_m": round(radius_m, 6),
                        "shape": "sphere",
                        "size_m": [round(radius_m * 2.0, 6)] * 3,
                    }
                )
            else:
                raw_size = _as_sequence(item.get("size_m"))
                if raw_size is None or len(raw_size) != 3:
                    rad_fallback = _require_finite_number(item.get("radius_m", 0.05))
                    size_m = [round(rad_fallback * 2.0, 6)] * 3
                else:
                    size_m = [round(_require_finite_number(v), 6) for v in raw_size]
                if any(v < _MIN_WORLD_SIZE_M or v > _MAX_WORLD_SIZE_M for v in size_m):
                    raise MachineBridgeError("invalid_request")
                parsed.append(
                    {
                        "id": obs_id,
                        "name": obs_name,
                        "position_m": pos_m,
                        "shape": "box",
                        "size_m": size_m,
                    }
                )
        with self._lock:
            self._environment_obstacles = parsed
            self._revision += 1
            self._updated_at_utc = _utc_now_iso()

    def _active_resource_states_locked(
        self,
        *,
        event_type: str,
        outcome: str,
        health_status: str = "healthy",
    ) -> tuple[ReplayResourceState, ...]:
        items: list[ReplayResourceState] = []
        for res in self._resources[:16]:
            res_id = res.get("id")
            if not res_id:
                continue
            items.append(
                ReplayResourceState(
                    identity=res_id,
                    lifecycle_state="safe_stopped" if self._safe_stopped else "running",
                    health_status=health_status,
                    last_event_type=event_type,
                    last_outcome=outcome,
                )
            )
        if not items:
            items.append(
                ReplayResourceState(
                    identity=self._machine_id,
                    lifecycle_state="safe_stopped" if self._safe_stopped else "running",
                    health_status=health_status,
                    last_event_type=event_type,
                    last_outcome=outcome,
                )
            )
        return tuple(items)

    def _find_run_locked(self, run_id: str | None) -> _LiveRecordedRun | None:
        if run_id is None:
            return None
        for run in self._recorded_runs:
            if run.run_id == run_id:
                return run
        return None

    def _capture_3d_state_locked(
        self,
    ) -> tuple[
        dict[str, float],
        float | None,
        dict[str, float],
        tuple[dict[str, object], ...],
    ]:
        joints = {
            name: round(self._joint_positions_rad.get(name, 0.0), 5)
            for name in self._joint_names
        }
        for extra_name, extra_val in self._joint_positions_rad.items():
            if extra_name not in joints:
                joints[extra_name] = round(extra_val, 5)
        grip_vals = list(self._gripper_apertures_m.values())
        gripper_ap = round(grip_vals[0], 5) if grip_vals else None
        base_2d = {
            "theta": round(self._base_pose_2d.get("theta", 0.0), 5),
            "x": round(self._base_pose_2d.get("x", 0.0), 5),
            "y": round(self._base_pose_2d.get("y", 0.0), 5),
        }
        world_objs = tuple(
            {
                "color": obj["color"],
                "id": obj["id"],
                "label": obj["label"],
                "orientation_ov_deg": list(cast(Sequence[float], obj["orientation_ov_deg"])),
                "parent": obj["parent"],
                "position_m": list(cast(Sequence[float], obj["position_m"])),
                "shape": obj["shape"],
                "size_m": list(cast(Sequence[float], obj["size_m"])),
            }
            for obj in self._world_objects.values()
        )
        return joints, gripper_ap, base_2d, world_objs

    def _maybe_record_active_motion_frame(self, action: str) -> None:
        with self._lock:
            run = self._find_run_locked(self._active_run_id)
            if run is None or run.ended_at is not None:
                return
            now_ts = _parse_iso_utc(_utc_now_iso()).timestamp()
            immediate = action in {"set_gripper", "set_world_object", "remove_world_object", "zero"}
            if not immediate and (now_ts - run.last_motion_frame_ts) < 0.12:
                return
            run.last_motion_frame_ts = now_ts
            cmd = self._last_command or action
            self._append_run_frame_locked(
                run,
                event_type=f"motion.{action}",
                outcome="succeeded",
                severity="info",
                summary=f"{cmd} ({self._last_source})",
            )

    def _append_run_frame_locked(
        self,
        run: _LiveRecordedRun,
        *,
        event_type: str,
        outcome: str,
        severity: str,
        summary: str,
        fault_code: str | None = None,
        resource_identity: str | None = None,
    ) -> None:
        is_critical = (
            event_type in _CRITICAL_RUN_EVENT_TYPES
            or fault_code is not None
            or severity == "error"
        )
        if len(run.frames) >= _MAX_RECORDED_FRAMES_PER_RUN:
            if not is_critical:
                return
            # Evict one intermediate streamed motion frame so program_step / program_finish /
            # faults are NEVER dropped on long IDE runs.
            evict_idx = next(
                (
                    idx
                    for idx in range(1, len(run.frames))
                    if run.frames[idx].event_type.startswith("motion.")
                    and run.frames[idx].fault_code is None
                ),
                None,
            )
            if evict_idx is None:
                return
            del run.frames[evict_idx]
        now_iso = _utc_now_iso()
        offset_ms = round(
            max(0.0, (_parse_iso_utc(now_iso) - _parse_iso_utc(run.started_at)).total_seconds())
            * 1000.0,
            3,
        )
        health = (
            "faulted"
            if severity == "error"
            else "degraded"
            if severity == "warning"
            else "healthy"
        )
        if fault_code is not None:
            run.fault_count += 1
        joints_snap, gripper_snap, base_snap, world_snap = self._capture_3d_state_locked()
        next_seq = (run.frames[-1].sequence + 1) if run.frames else 0
        run.frames.append(
            ReplayTimelineFrame(
                sequence=next_seq,
                offset_ms=offset_ms,
                recorded_at=now_iso,
                resource_identity=resource_identity or self._machine_id,
                event_type=event_type,
                outcome=outcome,
                severity=severity,
                summary=summary,
                lifecycle_state="safe_stopped" if self._safe_stopped else "running",
                health_status=health,
                fault_code=fault_code,
                active_resources=self._active_resource_states_locked(
                    event_type=event_type,
                    outcome=outcome,
                    health_status=health,
                ),
                joint_positions_rad=joints_snap,
                gripper_aperture_m=gripper_snap,
                base_pose_2d=base_snap,
                world_objects=world_snap,
            )
        )

    def _record_fault_locked(
        self,
        *,
        event_type: str,
        fault_code: str,
        summary: str,
    ) -> None:
        run = self._find_run_locked(self._active_run_id)
        if run is None or run.ended_at is not None:
            now_iso = _utc_now_iso()
            run_id = str(uuid.uuid4())
            run = _LiveRecordedRun(
                run_id=run_id,
                session_id=self._machine_id[:48] or "local-machine",
                started_at=now_iso,
                machine_id=self._machine_id,
                ended_at=now_iso,
                result="runtime_failed",
                stop_reason=event_type,
            )
            self._recorded_runs.insert(0, run)
            del self._recorded_runs[_MAX_RECORDED_RUNS:]
            self._active_run_id = run_id
        self._append_run_frame_locked(
            run,
            event_type=event_type,
            outcome="failed",
            severity="error",
            summary=summary,
            fault_code=fault_code,
        )

    def _handle_record_run_event(self, payload: Mapping[str, object]) -> None:
        event = str(payload.get("event", "")).strip().lower()
        if event not in {"start", "step_ok", "step_failed", "finish"}:
            raise MachineBridgeError("invalid_request")
        raw_run_id = payload.get("run_id")
        run_id: str | None = None
        if isinstance(raw_run_id, str) and _RUN_UUID4_PATTERN.fullmatch(raw_run_id):
            run_id = raw_run_id
        program_name = (
            _require_optional_short_text(payload.get("program_name"), max_len=48)
            or self._machine_id
        )
        step_name = _require_optional_short_text(payload.get("step_name"), max_len=64)
        summary = _require_optional_short_text(payload.get("summary"), max_len=160)
        fault_code = _require_optional_short_text(payload.get("fault_code"), max_len=64)

        with self._lock:
            now_iso = _utc_now_iso()
            if event == "start":
                assigned_id = run_id or str(uuid.uuid4())
                run = _LiveRecordedRun(
                    run_id=assigned_id,
                    session_id=program_name,
                    started_at=now_iso,
                    machine_id=self._machine_id,
                    ended_at=None,
                    result="running",
                    stop_reason=None,
                )
                self._recorded_runs.insert(0, run)
                del self._recorded_runs[_MAX_RECORDED_RUNS:]
                self._active_run_id = assigned_id
                self._append_run_frame_locked(
                    run,
                    event_type="program_start",
                    outcome="succeeded",
                    severity="info",
                    summary=summary or f"HIYELX program '{program_name}' started",
                )
            else:
                run = self._find_run_locked(run_id or self._active_run_id)
                if run is None:
                    assigned_id = run_id or str(uuid.uuid4())
                    run = _LiveRecordedRun(
                        run_id=assigned_id,
                        session_id=program_name,
                        started_at=now_iso,
                        machine_id=self._machine_id,
                    )
                    self._recorded_runs.insert(0, run)
                    del self._recorded_runs[_MAX_RECORDED_RUNS:]
                    self._active_run_id = assigned_id

                if event == "step_ok":
                    self._append_run_frame_locked(
                        run,
                        event_type="program_step",
                        outcome="succeeded",
                        severity="info",
                        summary=summary or f"step '{step_name or 'step'}' completed",
                    )
                elif event == "step_failed":
                    self._append_run_frame_locked(
                        run,
                        event_type="program_step",
                        outcome="failed",
                        severity="error",
                        summary=summary or f"step '{step_name or 'step'}' failed",
                        fault_code=fault_code or "PROGRAM_STEP_FAILED",
                    )
                elif event == "finish":
                    status = str(payload.get("status", "completed")).strip().lower()
                    failed = status != "completed"
                    run.ended_at = now_iso
                    run.result = "runtime_failed" if failed else "completed"
                    run.stop_reason = (
                        fault_code or "program_error" if failed else "program_completed"
                    )
                    self._append_run_frame_locked(
                        run,
                        event_type="program_finish",
                        outcome="failed" if failed else "succeeded",
                        severity="error" if failed else "info",
                        summary=summary
                        or (
                            f"HIYELX program '{program_name}' failed"
                            if failed
                            else f"HIYELX program '{program_name}' completed cleanly"
                        ),
                        fault_code=fault_code if failed else None,
                    )
                    if self._active_run_id == run.run_id:
                        self._active_run_id = None
            self._revision += 1
            self._updated_at_utc = now_iso

    def _summarize_live_run_locked(self, run: _LiveRecordedRun) -> ReplayRunSummary:
        end_iso = run.ended_at or (run.frames[-1].recorded_at if run.frames else run.started_at)
        duration_ms = round(
            max(0.0, (_parse_iso_utc(end_iso) - _parse_iso_utc(run.started_at)).total_seconds())
            * 1000.0,
            3,
        )
        return ReplayRunSummary(
            run_id=run.run_id,
            session_id=run.session_id,
            started_at=run.started_at,
            ended_at=run.ended_at,
            result=run.result,
            stop_reason=run.stop_reason,
            platform=_platform.system().lower() or "local",
            package_version=_PACKAGE_VERSION,
            event_count=len(run.frames),
            duration_ms=duration_ms,
            machine_id=run.machine_id,
        )

    def list_replay_runs(self) -> tuple[ReplayRunSummary, ...]:
        """Return recent live Operate / Python SDK runs formatted for Observe Replay."""
        with self._lock:
            return tuple(self._summarize_live_run_locked(run) for run in self._recorded_runs)

    def get_replay_timeline(
        self,
        run_id: str,
        *,
        schema_version: str = "1",
    ) -> ReplayTimeline | None:
        """Return a complete Observe ReplayTimeline for one live recorded run, if present."""
        with self._lock:
            run = self._find_run_locked(run_id)
            if run is None:
                return None
            summary = self._summarize_live_run_locked(run)
            return ReplayTimeline(
                schema_version=schema_version,
                run=summary,
                total_duration_ms=summary.duration_ms,
                fault_count=run.fault_count,
                frames=tuple(run.frames),
            )

    def _handle_plan_move_to_frame(self, payload: Mapping[str, object]) -> dict[str, object]:
        tx = _require_finite_number(payload.get("x"))
        ty = _require_finite_number(payload.get("y"))
        tz = _require_finite_number(payload.get("z"))
        if max(abs(tx), abs(ty), abs(tz)) > _MAX_WORLD_COORD_M:
            raise MachineBridgeError("invalid_request")

        raw_roll = payload.get("roll")
        raw_pitch = payload.get("pitch")
        raw_yaw = payload.get("yaw")
        has_orient = any(val is not None for val in (raw_roll, raw_pitch, raw_yaw))
        roll = _require_finite_number(raw_roll) if raw_roll is not None else 0.0
        pitch = _require_finite_number(raw_pitch) if raw_pitch is not None else 0.0
        yaw = _require_finite_number(raw_yaw) if raw_yaw is not None else 0.0

        raw_frame = payload.get("frame")
        frame_name = _require_identifier(raw_frame) if raw_frame is not None else None
        raw_profile = payload.get("profile", "toppra")
        if raw_profile not in {"toppra", "s_curve", "smooth", "trapezoidal"}:
            raise MachineBridgeError("invalid_request")
        profile: ServiceProfile = cast(ServiceProfile, raw_profile)

        raw_speed = payload.get("max_speed", 0.75)
        max_speed = _require_finite_number(raw_speed)
        if max_speed <= 0.05 or max_speed > 1.0:
            raise MachineBridgeError("invalid_request")

        # Snapshot immutable inputs under lock, then run IK + 50 Hz planning unlocked so
        # concurrent GET /api/v1/machine/state polls stay sub-millisecond with zero stutter.
        with self._lock:
            config = self._robot_config
            machine_id = self._machine_id
            synced_joint_names = list(self._joint_names)
            current_joints_snapshot = dict(self._joint_positions_rad)
            base_pose_snapshot = dict(self._base_pose_2d)
            world_objects_snapshot = [dict(obj) for obj in self._world_objects.values()]
            env_obstacles_snapshot = [dict(obs) for obs in self._environment_obstacles]

        if config is not None:
            base_chain = chain_from_robot_config(config)
            try:
                resolved = resolve_target_frame_chain(config, base_chain, frame_name)
            except FrameTreeError as exc:
                raise MachineBridgeError("invalid_frame") from exc
            effective_chain = resolved.chain
            resolved_frame_name = resolved.target_frame
            frame_obstacles = extract_frame_obstacles(config)
            attached_geoms = extract_attached_frame_geometries(
                config,
                target_frame=resolved_frame_name,
            )
        else:
            if frame_name is not None and frame_name not in {"tool0", "ee_link"}:
                raise MachineBridgeError("invalid_frame")
            effective_chain = chain_from_preset("6-dof-arm", machine_id)
            resolved_frame_name = "tool0"
            frame_obstacles = ()
            attached_geoms = ()

        chain_names = [j.name for j in effective_chain.joints]
        chain_to_active = _build_chain_to_active_joint_map(chain_names, synced_joint_names)
        seed_joints = {
            j.name: current_joints_snapshot.get(
                chain_to_active[j.name],
                current_joints_snapshot.get(j.name, 0.0),
            )
            for j in effective_chain.joints
        }
        solver = HIYELXSolver(effective_chain)
        start_tip_local = solver.solve_fk(seed_joints)
        ltx, lty, ltz, lyaw = _world_to_base_local(tx, ty, tz, yaw, base_pose_snapshot)
        target_pose = Pose(x=ltx, y=lty, z=ltz, roll=roll, pitch=pitch, yaw=lyaw)
        ik_result = solver.solve_ik(
            target_pose,
            initial_joints=seed_joints,
            position_tolerance_m=0.006,
            orientation_weight=0.35 if has_orient else 0.0,
            multi_seed=True,
            avoid_collision=True,
        )
        if not ik_result.converged:
            raise MachineBridgeError("target_unreachable")

        # Include robot frame obstacles, synced Working Environment obstacles/keep-out zones
        # (never exempt), and static world_objects (exempting only a small dynamic workpiece
        # that either the goal `(tx, ty, tz)` or start tip directly contacts).
        bx = base_pose_snapshot.get("x", 0.0)
        by = base_pose_snapshot.get("y", 0.0)
        bt = base_pose_snapshot.get("theta", 0.0)
        start_tip_world_x = bx + math.cos(bt) * start_tip_local.x - math.sin(bt) * start_tip_local.y
        start_tip_world_y = by + math.sin(bt) * start_tip_local.x + math.cos(bt) * start_tip_local.y
        start_tip_world_z = start_tip_local.z

        world_obstacles: list[ObstacleGeometry] = [
            _obstacle_to_base_local(obs, base_pose_snapshot) for obs in frame_obstacles
        ]
        for env_obs in env_obstacles_snapshot:
            world_obstacles.append(
                _obstacle_to_base_local(_env_obstacle_to_geometry(env_obs), base_pose_snapshot)
            )
        for obj in world_objects_snapshot:
            if obj.get("parent") != "world":
                continue
            pos = cast(list[float], obj["position_m"])
            size = cast(list[float], obj["size_m"])
            if _is_grasp_target_world_object(tx, ty, tz, pos, size) or (
                _is_grasp_target_world_object(
                    start_tip_world_x,
                    start_tip_world_y,
                    start_tip_world_z,
                    pos,
                    size,
                )
            ):
                continue
            shape_val = str(obj.get("shape", "box"))
            if shape_val == "sphere":
                raw_geom = ObstacleGeometry(
                    name=str(obj["id"]),
                    shape="sphere",
                    position=(pos[0], pos[1], pos[2]),
                    radius_m=max(0.01, size[0] * 0.5),
                )
            else:
                raw_geom = ObstacleGeometry(
                    name=str(obj["id"]),
                    shape="box",
                    position=(pos[0], pos[1], pos[2]),
                    size_xyz_m=(size[0], size[1], size[2]),
                )
            world_obstacles.append(_obstacle_to_base_local(raw_geom, base_pose_snapshot))

        ws = WorldState(
            obstacles=tuple(world_obstacles),
            attached_geometries=attached_geoms,
        )
        svc = HiyelxMotionService(solver, robot_id=machine_id)
        try:
            plan_snap = svc.plan_move(
                JointTarget(seed_joints),
                ik_result.joint_target,
                world_state=ws,
                constraints=MotionConstraints(max_speed_scale=max_speed),
                profile=profile,
            )
        except MotionCollisionError as exc:
            with self._lock:
                self._record_fault_locked(
                    event_type="motion_collision",
                    fault_code="MOTION_COLLISION",
                    summary=(
                        f"plan_move_to_frame blocked by obstacle ({resolved_frame_name}): {exc}"
                    ),
                )
            raise MachineBridgeError("motion_collision") from exc
        except Exception as exc:
            raise MachineBridgeError("invalid_request") from exc

        return {
            "dt_s": plan_snap.trajectory.dt_s,
            "duration_s": round(plan_snap.trajectory.duration_s, 4),
            "frame_count": len(plan_snap.trajectory.points),
            "joint_names": [
                chain_to_active.get(name, name) for name in plan_snap.trajectory.joint_names
            ],
            "passed": bool(plan_snap.report.passed),
            "plan_id": plan_snap.plan_id,
            "points": [
                [round(val, 6) for val in pt.positions]
                for pt in plan_snap.trajectory.points
            ],
            "profile": profile,
            "signature_sha256": plan_snap.signature_sha256,
            "target_frame": resolved_frame_name,
        }

    def _handle_set_base_pose(self, payload: Mapping[str, object]) -> None:
        raw_component = payload.get("component")
        component = _require_identifier(raw_component) if raw_component is not None else "base"
        mode = str(payload.get("mode", "absolute")).strip().lower()
        label = _require_optional_short_text(payload.get("label"), max_len=64)

        with self._lock:
            cur_x = self._base_pose_2d["x"]
            cur_y = self._base_pose_2d["y"]
            cur_theta = self._base_pose_2d["theta"]

            if mode == "absolute":
                nx = _require_finite_number(payload.get("x", cur_x))
                ny = _require_finite_number(payload.get("y", cur_y))
                ntheta = _require_finite_number(payload.get("theta", cur_theta))
            elif mode == "straight":
                dist = _require_finite_number(payload.get("distance_m"))
                if abs(dist) > 50.0:
                    raise MachineBridgeError("invalid_request")
                nx = cur_x + dist * math.cos(cur_theta)
                ny = cur_y + dist * math.sin(cur_theta)
                ntheta = cur_theta
            elif mode == "spin":
                angle_deg = _require_finite_number(payload.get("angle_deg"))
                if abs(angle_deg) > 3600.0:
                    raise MachineBridgeError("invalid_request")
                nx = cur_x
                ny = cur_y
                ntheta = cur_theta + math.radians(angle_deg)
            elif mode == "velocity":
                lin = _require_finite_number(payload.get("linear_mps", 0.0))
                ang = _require_finite_number(payload.get("angular_rad_s", 0.0))
                dur = _require_finite_number(payload.get("duration_s", 0.5))
                if abs(lin) > 10.0 or abs(ang) > 20.0 or dur < 0.0 or dur > 60.0:
                    raise MachineBridgeError("invalid_request")
                mid_theta = cur_theta + 0.5 * ang * dur
                nx = cur_x + lin * dur * math.cos(mid_theta)
                ny = cur_y + lin * dur * math.sin(mid_theta)
                ntheta = cur_theta + ang * dur
            elif mode == "stop":
                nx, ny, ntheta = cur_x, cur_y, cur_theta
            else:
                raise MachineBridgeError("invalid_request")

            if abs(nx) > 100.0 or abs(ny) > 100.0 or abs(ntheta) > 1000.0:
                raise MachineBridgeError("invalid_request")

            self._base_pose_2d = {
                "theta": round(ntheta, 6),
                "x": round(nx, 6),
                "y": round(ny, 6),
            }
            self._safe_stopped = False
            self._last_command = label if label is not None else f"{component}.{mode}"
            self._last_source = _resolve_source(payload)
            self._revision += 1
            self._command_revision += 1
            self._updated_at_utc = _utc_now_iso()

    def _handle_capture_camera(self, payload: Mapping[str, object]) -> dict[str, object]:
        component = _require_identifier(payload.get("component", "camera-1"))
        with self._lock:
            width = 640
            height = 480
            fps = 30
            source_frame = component
            if self._robot_config is not None:
                for comp in self._robot_config.components:
                    if comp.id.value == component:
                        raw_w = comp.settings.get("width", 640)
                        raw_h = comp.settings.get("height", 480)
                        raw_fps = comp.settings.get("fps", 30)
                        if isinstance(raw_w, int) and not isinstance(raw_w, bool) and raw_w > 0:
                            width = raw_w
                        if isinstance(raw_h, int) and not isinstance(raw_h, bool) and raw_h > 0:
                            height = raw_h
                        if (
                            isinstance(raw_fps, int)
                            and not isinstance(raw_fps, bool)
                            and raw_fps > 0
                        ):
                            fps = raw_fps
                        break
            count = self._camera_frame_counters.get(component, 0) + 1
            self._camera_frame_counters[component] = count
            now_iso = _utc_now_iso()
            self._last_command = f"{component}.capture"
            self._last_source = "python_sdk"
            self._revision += 1
            self._updated_at_utc = now_iso
            return {
                "byte_length": width * height * 3,
                "component": component,
                "format": "rgb24",
                "fps": fps,
                "frame_index": count,
                "height": height,
                "source_frame": source_frame,
                "timestamp_utc": now_iso,
                "width": width,
            }

    def _handle_read_imu(self, payload: Mapping[str, object]) -> dict[str, object]:
        component = _require_identifier(payload.get("component", "imu-1"))
        with self._lock:
            sample_rate_hz = 100.0
            if self._robot_config is not None:
                for comp in self._robot_config.components:
                    if comp.id.value == component:
                        raw_sr = comp.settings.get("sample_rate_hz", 100.0)
                        if (
                            isinstance(raw_sr, (int, float))
                            and not isinstance(raw_sr, bool)
                            and float(raw_sr) > 0.0
                        ):
                            sample_rate_hz = float(raw_sr)
                        break
            theta = self._base_pose_2d["theta"]
            half = theta * 0.5
            now_iso = _utc_now_iso()
            return {
                "angular_velocity_rad_s": [0.0, 0.0, 0.0],
                "component": component,
                "linear_acceleration_mps2": [0.0, 0.0, 9.81],
                "orientation_xyzw": [0.0, 0.0, round(math.sin(half), 6), round(math.cos(half), 6)],
                "sample_rate_hz": sample_rate_hz,
                "source_frame": component,
                "timestamp_utc": now_iso,
            }
