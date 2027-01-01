"""High-level local-first HIYELX Python Client SDK (`hiyelx.Machine`).

Connects cleanly to either:
1. A live loopback HIYELX Studio Host (`http://127.0.0.1:<port>`) so Python scripts
   run in your terminal or IDE and animate HIYELX Studio's 3D Scene in real time.
2. A local `robot.yaml` / `hiyelx.yaml` file directly in-process via `RuntimeManager`
   with 100% API parity and zero external services.
"""

from __future__ import annotations

import asyncio
import http.client
import json
import math
import os
import re
import time
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Literal, cast
from urllib.parse import urlsplit

from hiyelx.components.mock import MockCamera, MockIMU, register_mock_components
from hiyelx.config.v2 import RobotConfig, load_robot_config
from hiyelx.core import ComponentRegistry
from hiyelx.environment import (
    WorkingEnvironmentSpec,
    load_working_environment,
    parse_working_environment_yaml,
)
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
from hiyelx.motion.routes import (
    MotionRouteSpec,
    RouteExecutionReport,
    execute_motion_route,
)
from hiyelx.motion.service import HiyelxMotionService, ServiceProfile
from hiyelx.motion.studio_bridge import chain_from_robot_config
from hiyelx.presets.sim import SimArm, SimGripper, SimIMU, SimServo, register_sim_presets
from hiyelx.resources import ResourceIdentity
from hiyelx.runtime import RuntimeManager

_CAPABILITY_HEADER = "X-HIYELX-Studio-Capability"
_TOKEN_PATTERN = re.compile(r"^[A-Za-z0-9_-]{43}$")
_LOOPBACK_HOST = "127.0.0.1"


def _as_mapping(raw: object) -> Mapping[object, object] | None:
    if isinstance(raw, Mapping):
        return cast(Mapping[object, object], raw)
    return None


def _as_sequence(raw: object) -> Sequence[object] | None:
    if isinstance(raw, Sequence) and not isinstance(raw, (str, bytes)):
        return cast(Sequence[object], raw)
    return None


class MachineClientError(Exception):
    """Base error raised by the high-level HIYELX Machine client."""


class MachineConnectionError(MachineClientError):
    """Raised when connecting to a local Studio Host or loading a robot config fails."""


class MachineCommandError(MachineClientError):
    """Raised when a machine command is rejected or contains invalid arguments."""


@dataclass(frozen=True, slots=True)
class MachineResourceInfo:
    """One declared resource exposed by a connected HIYELX machine."""

    id: str
    model: str
    category: str
    parent: str = "world"


@dataclass(frozen=True, slots=True)
class WorldObjectState:
    """One dynamic 3D object rendered in the live scene (world or attached to a frame)."""

    id: str
    parent: str
    shape: Literal["box", "sphere", "cylinder"]
    position_m: tuple[float, float, float]
    size_m: tuple[float, float, float]
    orientation_ov_deg: tuple[float, float, float, float] = (0.0, 0.0, 1.0, 0.0)
    color: str = "#3b82f6"
    label: str = ""


@dataclass(frozen=True, slots=True)
class BasePose2D:
    """Planar 2D pose (meters, radians) for differential-drive mobile robots."""

    x: float = 0.0
    y: float = 0.0
    theta: float = 0.0


@dataclass(frozen=True, slots=True)
class CameraFrame:
    """Metadata and optional payload bytes from a HAL-isolated camera capture."""

    component: str
    width: int
    height: int
    fps: int
    frame_index: int
    format: str
    byte_length: int
    source_frame: str
    timestamp_utc: str
    data: bytes | None = None


@dataclass(frozen=True, slots=True)
class ImuReading:
    """9-DOF inertial measurement snapshot (quaternion xyzw, rad/s, m/s^2)."""

    component: str
    orientation_xyzw: tuple[float, float, float, float]
    angular_velocity_rad_s: tuple[float, float, float]
    linear_acceleration_mps2: tuple[float, float, float]
    sample_rate_hz: float
    source_frame: str
    timestamp_utc: str


@dataclass(frozen=True, slots=True)
class StreamedMotionReport:
    """Structured result returned after 50 Hz collision-free trajectory streaming."""

    plan_id: str
    signature_sha256: str
    target_frame: str
    profile: str
    duration_s: float
    planned_frames: int
    streamed_frames: int
    passed: bool
    final_state: MachineLiveState


@dataclass(frozen=True, slots=True)
class SavedPoseSlot:
    """One of 5 user-editable named pose slots synchronized with HIYELX Studio Operate."""

    slot: int
    name: str
    joints_deg: dict[str, float]
    base_pose_2d: BasePose2D | None = None
    updated_by: str = "studio"


@dataclass(frozen=True, slots=True)
class MachineLiveState:
    """Typed snapshot of a connected HIYELX machine's live kinematic and safety state."""

    machine_id: str
    machine_name: str
    revision: int
    command_revision: int
    resources: tuple[MachineResourceInfo, ...]
    joint_names: tuple[str, ...]
    joint_positions_rad: dict[str, float]
    joint_positions_deg: dict[str, float]
    gripper_apertures_m: dict[str, float]
    safe_stopped: bool
    last_command: str | None
    last_source: str
    updated_at_utc: str
    target_frames: tuple[str, ...] = ("tool0",)
    world_objects: tuple[WorldObjectState, ...] = ()
    base_pose_2d: BasePose2D = BasePose2D()
    named_poses: tuple[SavedPoseSlot, ...] = ()


def parse_api_key_file_details(path: str | Path) -> tuple[str, str | None]:
    """Return `(key, optional_address)` from `api-key.json` or a plain-text token file."""
    file_path = Path(path).expanduser()
    try:
        raw_text = file_path.read_text(encoding="utf-8").strip()
    except OSError as exc:
        raise MachineConnectionError(f"Could not read API key file: {file_path}") from exc
    if not raw_text:
        raise MachineConnectionError(f"API key file is empty: {file_path}")
    if raw_text.startswith("{"):
        try:
            decoded: object = json.loads(raw_text)
        except json.JSONDecodeError as exc:
            raise MachineConnectionError(f"API key file is not valid JSON: {file_path}") from exc
        decoded_map = _as_mapping(decoded)
        if decoded_map is None:
            raise MachineConnectionError("API key JSON must be an object.")
        candidate = (
            decoded_map.get("key")
            or decoded_map.get("api_key")
            or decoded_map.get("capability")
        )
        if not isinstance(candidate, str) or not candidate.strip():
            raise MachineConnectionError(
                "API key JSON must include a non-empty 'key' string."
            )
        cleaned_key = candidate.strip()
        if "paste-your" in cleaned_key.lower() or "<your-" in cleaned_key.lower():
            raise MachineConnectionError(
                f"{file_path} still holds placeholder credentials. Copy your live api-key.json "
                "from HIYELX Studio (ONLINE menu or Configure -> Connection)."
            )
        raw_addr = decoded_map.get("address") or decoded_map.get("machine_address")
        cleaned_addr = (
            raw_addr.strip() if isinstance(raw_addr, str) and raw_addr.strip() else None
        )
        return (cleaned_key, cleaned_addr)
    return (raw_text, None)


_parse_api_key_file_details = parse_api_key_file_details


def _parse_api_key_file(path: str | Path) -> str:
    return _parse_api_key_file_details(path)[0]


def _parse_loopback_target(
    address: str,
    *,
    api_key: str | None,
    api_key_file: str | Path | None,
) -> tuple[str, int, str]:
    parsed = urlsplit(address.strip())
    if parsed.scheme != "http" or parsed.hostname != _LOOPBACK_HOST:
        raise MachineConnectionError(
            "HIYELX Studio Host connections must use IPv4 loopback (http://127.0.0.1:<port>)."
        )
    if parsed.port is None or not (1 <= parsed.port <= 65535):
        raise MachineConnectionError("Studio Host address must include an explicit loopback port.")
    if parsed.username is not None or parsed.password is not None:
        raise MachineConnectionError("Credentials must not appear in URL userinfo.")

    fragment_token: str | None = None
    if parsed.fragment and parsed.fragment.startswith("capability="):
        fragment_token = parsed.fragment[len("capability=") :].strip()

    resolved_key = api_key.strip() if isinstance(api_key, str) and api_key.strip() else None
    if resolved_key is None and fragment_token:
        resolved_key = fragment_token
    if resolved_key is None and api_key_file is not None:
        resolved_key = _parse_api_key_file(api_key_file)
    if resolved_key is None:
        env_key = os.environ.get("HIYELX_API_KEY", "").strip()
        if env_key:
            resolved_key = env_key

    if resolved_key is None:
        raise MachineConnectionError(
            "Missing local API key. Pass api_key=..., api_key_file='api-key.json', "
            "a full Studio launch URL (#capability=...), or set HIYELX_API_KEY."
        )
    if _TOKEN_PATTERN.fullmatch(resolved_key) is None:
        raise MachineConnectionError(
            "Invalid local API key format (expected 43-character Studio Host capability token). "
            "Run 'uv run hiyelx studio --web --port 8765 --write-credentials api-key.json' "
            "inside this project folder, or download api-key.json after attaching StudioHost "
            "in Connect Step 01."
        )
    return (_LOOPBACK_HOST, parsed.port, resolved_key)


def _decode_live_state(document: Mapping[str, object]) -> MachineLiveState:
    raw_resources = _as_sequence(document.get("resources", []))
    resources: list[MachineResourceInfo] = []
    if raw_resources is not None:
        for item_raw in raw_resources:
            item = _as_mapping(item_raw)
            if item is not None:
                resources.append(
                    MachineResourceInfo(
                        id=str(item.get("id", "")),
                        model=str(item.get("model", "")),
                        category=str(item.get("category", "actuator")),
                        parent=str(item.get("parent", "world")),
                    )
                )

    raw_joint_names = _as_sequence(document.get("joint_names", []))
    joint_names = (
        tuple(str(name) for name in raw_joint_names) if raw_joint_names is not None else ()
    )

    raw_rad = _as_mapping(document.get("joint_positions_rad", {}))
    joint_positions_rad: dict[str, float] = {}
    if raw_rad is not None:
        for k, v in raw_rad.items():
            if isinstance(v, (int, float)) and not isinstance(v, bool):
                joint_positions_rad[str(k)] = float(v)

    raw_deg = _as_mapping(document.get("joint_positions_deg", {}))
    joint_positions_deg: dict[str, float] = {}
    if raw_deg is not None:
        for k, v in raw_deg.items():
            if isinstance(v, (int, float)) and not isinstance(v, bool):
                joint_positions_deg[str(k)] = float(v)

    raw_grippers = _as_mapping(document.get("gripper_apertures_m", {}))
    gripper_apertures_m: dict[str, float] = {}
    if raw_grippers is not None:
        for k, v in raw_grippers.items():
            if isinstance(v, (int, float)) and not isinstance(v, bool):
                gripper_apertures_m[str(k)] = float(v)

    raw_rev = document.get("revision", 0)
    raw_cmd_rev = document.get("command_revision", 0)
    raw_target_frames = _as_sequence(document.get("target_frames"))
    target_frames = (
        tuple(str(item) for item in raw_target_frames)
        if raw_target_frames is not None and len(raw_target_frames) > 0
        else ("tool0",)
    )
    raw_world_objects = _as_sequence(document.get("world_objects", []))
    world_objects: list[WorldObjectState] = []
    if raw_world_objects is not None:
        for obj_raw in raw_world_objects:
            obj_map = _as_mapping(obj_raw)
            if obj_map is None:
                continue
            raw_pos = _as_sequence(obj_map.get("position_m"))
            raw_size = _as_sequence(obj_map.get("size_m"))
            raw_ov = _as_sequence(obj_map.get("orientation_ov_deg"))
            if raw_pos is None or len(raw_pos) != 3 or raw_size is None or len(raw_size) != 3:
                continue
            pos_vals = [
                float(v) for v in raw_pos if isinstance(v, (int, float)) and not isinstance(v, bool)
            ]
            size_vals = [
                float(v)
                for v in raw_size
                if isinstance(v, (int, float)) and not isinstance(v, bool)
            ]
            if len(pos_vals) != 3 or len(size_vals) != 3:
                continue
            ov_vals = (
                [
                    float(v)
                    for v in raw_ov
                    if isinstance(v, (int, float)) and not isinstance(v, bool)
                ]
                if raw_ov is not None and len(raw_ov) == 4
                else [0.0, 0.0, 1.0, 0.0]
            )
            if len(ov_vals) != 4:
                ov_vals = [0.0, 0.0, 1.0, 0.0]
            raw_shape = str(obj_map.get("shape", "box"))
            shape_lit: Literal["box", "sphere", "cylinder"] = (
                "sphere"
                if raw_shape == "sphere"
                else ("cylinder" if raw_shape == "cylinder" else "box")
            )
            world_objects.append(
                WorldObjectState(
                    id=str(obj_map.get("id", "")),
                    parent=str(obj_map.get("parent", "world")),
                    shape=shape_lit,
                    position_m=(pos_vals[0], pos_vals[1], pos_vals[2]),
                    size_m=(size_vals[0], size_vals[1], size_vals[2]),
                    orientation_ov_deg=(ov_vals[0], ov_vals[1], ov_vals[2], ov_vals[3]),
                    color=str(obj_map.get("color", "#3b82f6")),
                    label=str(obj_map.get("label", obj_map.get("id", ""))),
                )
            )

    raw_base_pose = _as_mapping(document.get("base_pose_2d"))
    base_pose = BasePose2D()
    if raw_base_pose is not None:
        bx = raw_base_pose.get("x", 0.0)
        by = raw_base_pose.get("y", 0.0)
        bt = raw_base_pose.get("theta", 0.0)
        base_pose = BasePose2D(
            x=float(bx) if isinstance(bx, (int, float)) and not isinstance(bx, bool) else 0.0,
            y=float(by) if isinstance(by, (int, float)) and not isinstance(by, bool) else 0.0,
            theta=float(bt) if isinstance(bt, (int, float)) and not isinstance(bt, bool) else 0.0,
        )

    raw_named_poses = _as_sequence(document.get("named_poses", []))
    named_poses: list[SavedPoseSlot] = []
    if raw_named_poses is not None:
        for item_raw in raw_named_poses:
            item_map = _as_mapping(item_raw)
            if item_map is None:
                continue
            raw_slot = item_map.get("slot")
            if isinstance(raw_slot, bool) or not isinstance(raw_slot, int):
                continue
            j_deg: dict[str, float] = {}
            raw_jmap = _as_mapping(item_map.get("joints_deg"))
            if raw_jmap is not None:
                for jk, jv in raw_jmap.items():
                    if isinstance(jv, (int, float)) and not isinstance(jv, bool):
                        j_deg[str(jk)] = float(jv)
            pose_base: BasePose2D | None = None
            raw_pb = _as_mapping(item_map.get("base_pose_2d"))
            if raw_pb is not None:
                pbx = raw_pb.get("x", 0.0)
                pby = raw_pb.get("y", 0.0)
                pbt = raw_pb.get("theta", 0.0)
                pose_base = BasePose2D(
                    x=(
                        float(pbx)
                        if isinstance(pbx, (int, float)) and not isinstance(pbx, bool)
                        else 0.0
                    ),
                    y=(
                        float(pby)
                        if isinstance(pby, (int, float)) and not isinstance(pby, bool)
                        else 0.0
                    ),
                    theta=(
                        float(pbt)
                        if isinstance(pbt, (int, float)) and not isinstance(pbt, bool)
                        else 0.0
                    ),
                )
            named_poses.append(
                SavedPoseSlot(
                    slot=raw_slot,
                    name=str(item_map.get("name", f"Pose {raw_slot}")),
                    joints_deg=j_deg,
                    base_pose_2d=pose_base,
                    updated_by=str(item_map.get("updated_by", "studio")),
                )
            )
    named_poses.sort(key=lambda p: p.slot)

    last_command = document.get("last_command")
    return MachineLiveState(
        machine_id=str(document.get("machine_id", "local-machine")),
        machine_name=str(document.get("machine_name", "HIYELX Local Machine")),
        revision=int(raw_rev) if isinstance(raw_rev, int) and not isinstance(raw_rev, bool) else 0,
        command_revision=(
            int(raw_cmd_rev)
            if isinstance(raw_cmd_rev, int) and not isinstance(raw_cmd_rev, bool)
            else 0
        ),
        resources=tuple(resources),
        joint_names=joint_names,
        joint_positions_rad=joint_positions_rad,
        joint_positions_deg=joint_positions_deg,
        gripper_apertures_m=gripper_apertures_m,
        safe_stopped=bool(document.get("safe_stopped", False)),
        last_command=str(last_command) if isinstance(last_command, str) else None,
        last_source=str(document.get("last_source", "studio")),
        updated_at_utc=str(document.get("updated_at_utc", "")),
        target_frames=target_frames,
        world_objects=tuple(world_objects),
        base_pose_2d=base_pose,
        named_poses=tuple(named_poses),
    )


class _LoopbackHttpBackend:
    """Strict IPv4 127.0.0.1 HTTP client for StudioHost's machine bridge."""

    def __init__(self, host: str, port: int, capability: str, timeout_s: float) -> None:
        self._host = host
        self._port = port
        self._capability = capability
        self._timeout_s = timeout_s

    @property
    def origin(self) -> str:
        return f"http://{self._host}:{self._port}"

    def _request_sync(
        self,
        method: Literal["GET", "POST"],
        path: str,
        payload: Mapping[str, object] | None = None,
    ) -> dict[str, object]:
        body_bytes = b""
        headers = {
            "Accept": "application/json",
            "Host": f"{self._host}:{self._port}",
            _CAPABILITY_HEADER: self._capability,
        }
        if payload is not None:
            try:
                body_bytes = json.dumps(payload, allow_nan=False).encode("utf-8")
            except (TypeError, ValueError) as exc:
                raise MachineCommandError("Command payload contains non-finite values.") from exc
            headers["Content-Type"] = "application/json"

        conn = http.client.HTTPConnection(self._host, self._port, timeout=self._timeout_s)
        try:
            conn.request(
                method,
                path,
                body=body_bytes if method == "POST" else None,
                headers=headers,
            )
            response = conn.getresponse()
            raw_body = response.read()
        except OSError as exc:
            raise MachineConnectionError(
                f"Could not reach HIYELX Studio Host at {self.origin}."
            ) from exc
        finally:
            conn.close()

        try:
            decoded: object = json.loads(raw_body.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            raise MachineConnectionError(
                f"Studio Host returned non-JSON response (HTTP {response.status})."
            ) from exc

        if not isinstance(decoded, dict):
            raise MachineConnectionError("Studio Host returned unexpected JSON root.")

        typed_doc = cast(dict[str, object], decoded)
        if response.status >= 400:
            error_block = _as_mapping(typed_doc.get("error"))
            code = "request_rejected"
            message = f"Studio Host returned HTTP {response.status}."
            if error_block is not None:
                raw_code = error_block.get("code")
                raw_msg = error_block.get("message")
                if isinstance(raw_code, str):
                    code = raw_code
                if isinstance(raw_msg, str):
                    message = raw_msg
            if response.status in {401, 403, 421}:
                raise MachineConnectionError(f"{code}: {message}")
            raise MachineCommandError(f"{code}: {message}")

        return typed_doc

    async def ping(self) -> dict[str, object]:
        return await asyncio.to_thread(self._request_sync, "GET", "/api/v1/meta", None)

    async def fetch_state(self) -> MachineLiveState:
        doc = await asyncio.to_thread(self._request_sync, "GET", "/api/v1/machine/state", None)
        return _decode_live_state(doc)

    async def send_command_envelope(
        self,
        payload: Mapping[str, object],
    ) -> tuple[MachineLiveState, dict[str, object]]:
        doc = await asyncio.to_thread(
            self._request_sync,
            "POST",
            "/api/v1/machine/command",
            payload,
        )
        return (_decode_live_state(doc), doc)

    async def send_command(self, payload: Mapping[str, object]) -> MachineLiveState:
        state, _ = await self.send_command_envelope(payload)
        return state

    async def close(self) -> None:
        return None


class _LocalRuntimeBackend:
    """In-process local `RuntimeManager` backend with 100% API parity."""

    def __init__(self, config: RobotConfig, manager: RuntimeManager) -> None:
        self._config = config
        self._manager = manager
        self._revision = 1
        self._command_revision = 0
        self._safe_stopped = False
        self._last_command: str | None = None
        self._updated_at_utc = datetime.now(UTC).isoformat().replace("+00:00", "Z")
        self._world_objects: dict[str, WorldObjectState] = {}
        self._environment_obstacles: list[ObstacleGeometry] = []
        self._named_poses: dict[int, SavedPoseSlot] = {}
        self._base_pose_2d: BasePose2D = BasePose2D()
        self._camera_frame_counters: dict[str, int] = {}
        self._closed = False
        self._seed_default_named_poses()

    def _seed_default_named_poses(self) -> None:
        joint_names = self._snapshot().joint_names
        jmap = {jname: 0.0 for jname in joint_names}
        self._named_poses[1] = SavedPoseSlot(
            slot=1,
            name="Zero",
            joints_deg=jmap,
            updated_by="studio",
        )

    def _touch(self, command: str) -> None:
        self._revision += 1
        self._command_revision += 1
        self._last_command = command
        self._updated_at_utc = datetime.now(UTC).isoformat().replace("+00:00", "Z")

    def _snapshot(self) -> MachineLiveState:
        resources: list[MachineResourceInfo] = []
        joint_names: list[str] = []
        joint_positions_rad: dict[str, float] = {}
        gripper_apertures_m: dict[str, float] = {}

        for comp in self._config.components:
            parent = comp.frame.parent if comp.frame is not None else "world"
            resources.append(
                MachineResourceInfo(
                    id=comp.id.value,
                    model=comp.model,
                    category="actuator",
                    parent=parent,
                )
            )
            instance = self._manager.get_resource(comp.id)
            if isinstance(instance, SimArm):
                pos = instance.get_joint_positions()
                for j_name in instance.joint_names:
                    if j_name not in joint_positions_rad:
                        joint_names.append(j_name)
                    joint_positions_rad[j_name] = round(pos.get(j_name, 0.0), 6)
            elif isinstance(instance, SimServo):
                j_name = comp.id.value
                joint_names.append(j_name)
                joint_positions_rad[j_name] = round(math.radians(instance.angle_deg), 6)
            elif isinstance(instance, SimGripper):
                gripper_apertures_m[comp.id.value] = round(instance.aperture_m, 6)

        joint_positions_deg = {
            name: round(math.degrees(val), 4) for name, val in joint_positions_rad.items()
        }
        return MachineLiveState(
            machine_id=self._config.robot.id,
            machine_name=self._config.robot.name,
            revision=self._revision,
            command_revision=self._command_revision,
            resources=tuple(resources),
            joint_names=tuple(joint_names),
            joint_positions_rad=joint_positions_rad,
            joint_positions_deg=joint_positions_deg,
            gripper_apertures_m=gripper_apertures_m,
            safe_stopped=self._safe_stopped,
            last_command=self._last_command,
            last_source="python_sdk",
            updated_at_utc=self._updated_at_utc,
            target_frames=list_controllable_target_frames(self._config),
            world_objects=tuple(self._world_objects.values()),
            base_pose_2d=self._base_pose_2d,
            named_poses=tuple(self._named_poses[k] for k in sorted(self._named_poses)),
        )

    async def fetch_state(self) -> MachineLiveState:
        return self._snapshot()

    async def send_command_envelope(
        self,
        payload: Mapping[str, object],
    ) -> tuple[MachineLiveState, dict[str, object]]:
        action = str(payload.get("action", "")).strip().lower()
        if action == "plan_move_to_frame":
            planned = self._handle_local_plan_move_to_frame(payload)
            return (self._snapshot(), {"planned_trajectory": planned})
        if action == "capture_camera":
            reading = self._handle_local_capture_camera(payload)
            return (self._snapshot(), {"sensor_reading": reading})
        if action == "read_imu":
            reading = self._handle_local_read_imu(payload)
            return (self._snapshot(), {"sensor_reading": reading})
        state = await self.send_command(payload)
        return (state, {})

    def _handle_local_plan_move_to_frame(self, payload: Mapping[str, object]) -> dict[str, object]:
        raw_x = payload.get("x")
        raw_y = payload.get("y")
        raw_z = payload.get("z")
        if (
            isinstance(raw_x, bool)
            or isinstance(raw_y, bool)
            or isinstance(raw_z, bool)
            or not isinstance(raw_x, (int, float))
            or not isinstance(raw_y, (int, float))
            or not isinstance(raw_z, (int, float))
        ):
            raise MachineCommandError("Target coordinates x, y, z must be finite numbers.")
        tx, ty, tz = float(raw_x), float(raw_y), float(raw_z)
        if not (math.isfinite(tx) and math.isfinite(ty) and math.isfinite(tz)):
            raise MachineCommandError("Target coordinates x, y, z must be finite.")

        raw_roll = payload.get("roll")
        raw_pitch = payload.get("pitch")
        raw_yaw = payload.get("yaw")
        has_orient = any(val is not None for val in (raw_roll, raw_pitch, raw_yaw))
        roll = (
            float(raw_roll)
            if isinstance(raw_roll, (int, float)) and not isinstance(raw_roll, bool)
            else 0.0
        )
        pitch = (
            float(raw_pitch)
            if isinstance(raw_pitch, (int, float)) and not isinstance(raw_pitch, bool)
            else 0.0
        )
        yaw = (
            float(raw_yaw)
            if isinstance(raw_yaw, (int, float)) and not isinstance(raw_yaw, bool)
            else 0.0
        )

        raw_frame = payload.get("frame")
        frame_name = str(raw_frame).strip() if isinstance(raw_frame, str) else None
        raw_profile = payload.get("profile", "toppra")
        if raw_profile not in {"toppra", "s_curve", "smooth", "trapezoidal"}:
            raise MachineCommandError("profile must be toppra, s_curve, smooth, or trapezoidal.")
        profile: ServiceProfile = cast(ServiceProfile, raw_profile)

        raw_speed = payload.get("max_speed", 0.75)
        if isinstance(raw_speed, bool) or not isinstance(raw_speed, (int, float)):
            raise MachineCommandError("max_speed must be a finite number.")
        max_speed = float(raw_speed)
        if not math.isfinite(max_speed) or max_speed <= 0.05 or max_speed > 1.0:
            raise MachineCommandError("max_speed must be in (0.05, 1.0].")

        base_chain = chain_from_robot_config(self._config)
        try:
            resolved = resolve_target_frame_chain(self._config, base_chain, frame_name)
        except FrameTreeError as exc:
            raise MachineCommandError(str(exc)) from exc

        current_state = self._snapshot()
        seed_joints = {
            j.name: current_state.joint_positions_rad.get(j.name, 0.0)
            for j in resolved.chain.joints
        }
        solver = HIYELXSolver(resolved.chain)
        start_tip = solver.solve_fk(seed_joints)
        ik_res = solver.solve_ik(
            Pose(x=tx, y=ty, z=tz, roll=roll, pitch=pitch, yaw=yaw),
            initial_joints=seed_joints,
            position_tolerance_m=0.006,
            orientation_weight=0.35 if has_orient else 0.0,
            multi_seed=True,
            avoid_collision=True,
        )
        if not ik_res.converged:
            raise MachineCommandError(
                ik_res.reason
                or f"Target pose for frame {resolved.target_frame!r} is unreachable."
            )

        obstacles: list[ObstacleGeometry] = [
            *extract_frame_obstacles(self._config),
            *self._environment_obstacles,
        ]
        for obj in self._world_objects.values():
            if obj.parent != "world":
                continue
            # Mirror StudioHost grasp/retract exemption for small manipulable workpieces.
            goal_near = (
                abs(tx - obj.position_m[0]) <= obj.size_m[0] * 0.5 + 0.05
                and abs(ty - obj.position_m[1]) <= obj.size_m[1] * 0.5 + 0.05
                and abs(tz - obj.position_m[2]) <= obj.size_m[2] * 0.5 + 0.05
            )
            start_near = (
                abs(start_tip.x - obj.position_m[0]) <= obj.size_m[0] * 0.5 + 0.05
                and abs(start_tip.y - obj.position_m[1]) <= obj.size_m[1] * 0.5 + 0.05
                and abs(start_tip.z - obj.position_m[2]) <= obj.size_m[2] * 0.5 + 0.05
            )
            if max(obj.size_m) <= 0.25 and (goal_near or start_near):
                continue
            if obj.shape == "sphere":
                obstacles.append(
                    ObstacleGeometry(
                        name=obj.id,
                        shape="sphere",
                        position=obj.position_m,
                        radius_m=max(0.01, obj.size_m[0] * 0.5),
                    )
                )
            else:
                obstacles.append(
                    ObstacleGeometry(
                        name=obj.id,
                        shape="box",
                        position=obj.position_m,
                        size_xyz_m=obj.size_m,
                    )
                )

        attached_geoms = extract_attached_frame_geometries(
            self._config,
            target_frame=resolved.target_frame,
        )
        ws = WorldState(obstacles=tuple(obstacles), attached_geometries=attached_geoms)
        svc = HiyelxMotionService(solver, robot_id=self._config.robot.id)
        try:
            plan_snap = svc.plan_move(
                JointTarget(seed_joints),
                ik_res.joint_target,
                world_state=ws,
                constraints=MotionConstraints(max_speed_scale=max_speed),
                profile=profile,
            )
        except Exception as exc:
            raise MachineCommandError(f"50 Hz motion planning failed: {exc}") from exc

        return {
            "dt_s": plan_snap.trajectory.dt_s,
            "duration_s": round(plan_snap.trajectory.duration_s, 4),
            "frame_count": len(plan_snap.trajectory.points),
            "joint_names": list(plan_snap.trajectory.joint_names),
            "passed": bool(plan_snap.report.passed),
            "plan_id": plan_snap.plan_id,
            "points": [
                [round(val, 6) for val in pt.positions] for pt in plan_snap.trajectory.points
            ],
            "profile": profile,
            "signature_sha256": plan_snap.signature_sha256,
            "target_frame": resolved.target_frame,
        }

    def _handle_local_capture_camera(self, payload: Mapping[str, object]) -> dict[str, object]:
        comp_name = str(payload.get("component", "camera-1")).strip() or "camera-1"
        now_iso = datetime.now(UTC).isoformat().replace("+00:00", "Z")
        try:
            inst = self._manager.get_resource(ResourceIdentity(comp_name))
        except Exception as exc:
            raise MachineCommandError(f"Camera {comp_name!r} not found.") from exc
        if isinstance(inst, MockCamera):
            raw_bytes = inst.capture_frame()
            width, height = inst.resolution
            self._touch(f"{comp_name}.capture")
            return {
                "byte_length": len(raw_bytes),
                "component": comp_name,
                "data": raw_bytes,
                "format": "rgb24",
                "fps": inst.fps,
                "frame_index": inst.frame_count,
                "height": height,
                "source_frame": comp_name,
                "timestamp_utc": now_iso,
                "width": width,
            }
        raise MachineCommandError(f"Component {comp_name!r} is not a camera.")

    def _handle_local_read_imu(self, payload: Mapping[str, object]) -> dict[str, object]:
        comp_name = str(payload.get("component", "imu-1")).strip() or "imu-1"
        now_iso = datetime.now(UTC).isoformat().replace("+00:00", "Z")
        try:
            inst = self._manager.get_resource(ResourceIdentity(comp_name))
        except Exception as exc:
            raise MachineCommandError(f"IMU {comp_name!r} not found.") from exc
        if isinstance(inst, (SimIMU, MockIMU)):
            return {
                "angular_velocity_rad_s": list(inst.angular_velocity),
                "component": comp_name,
                "linear_acceleration_mps2": list(inst.linear_acceleration),
                "orientation_xyzw": list(inst.orientation),
                "sample_rate_hz": float(inst.sample_rate_hz),
                "source_frame": comp_name,
                "timestamp_utc": now_iso,
            }
        raise MachineCommandError(f"Component {comp_name!r} is not an IMU.")

    async def send_command(self, payload: Mapping[str, object]) -> MachineLiveState:
        action = str(payload.get("action", "")).strip().lower()
        if action == "move_joints":
            component_name = payload.get("component")
            units = str(payload.get("units", "deg"))
            is_deg = units == "deg"
            raw_values = payload.get("values")
            seq_values = _as_sequence(raw_values)
            map_values = _as_mapping(raw_values)

            target_arm: SimArm | None = None
            if isinstance(component_name, str):
                try:
                    candidate = self._manager.get_resource(ResourceIdentity(component_name))
                except Exception:
                    candidate = None
                if isinstance(candidate, SimArm):
                    target_arm = candidate
            if target_arm is None:
                for comp in self._config.components:
                    inst = self._manager.get_resource(comp.id)
                    if isinstance(inst, SimArm):
                        target_arm = inst
                        break

            if target_arm is not None:
                rad_map: dict[str, float] = {}
                if seq_values is not None:
                    if len(seq_values) == 0 or len(seq_values) > len(target_arm.joint_names):
                        raise MachineCommandError("Joint vector length does not match arm DOF.")
                    for idx, raw_v in enumerate(seq_values):
                        if isinstance(raw_v, bool) or not isinstance(raw_v, (int, float)):
                            raise MachineCommandError("Joint value must be numeric.")
                        val = float(raw_v)
                        if not math.isfinite(val):
                            raise MachineCommandError("Joint value must be finite.")
                        rad_map[target_arm.joint_names[idx]] = (
                            math.radians(val) if is_deg else val
                        )
                elif map_values is not None:
                    for k, raw_v in map_values.items():
                        if isinstance(raw_v, bool) or not isinstance(raw_v, (int, float)):
                            raise MachineCommandError("Joint value must be numeric.")
                        val = float(raw_v)
                        if not math.isfinite(val):
                            raise MachineCommandError("Joint value must be finite.")
                        rad_map[str(k)] = math.radians(val) if is_deg else val
                else:
                    raise MachineCommandError("values must be a sequence or mapping.")
                try:
                    target_arm.move_to_joint_positions(rad_map)
                except Exception as exc:
                    raise MachineCommandError(str(exc)) from exc
            else:
                servos: list[tuple[str, SimServo]] = []
                for comp in self._config.components:
                    inst = self._manager.get_resource(comp.id)
                    if isinstance(inst, SimServo):
                        servos.append((comp.id.value, inst))
                if not servos:
                    raise MachineCommandError("No arm or servo components exist in this config.")
                if seq_values is not None:
                    if len(seq_values) == 0 or len(seq_values) > len(servos):
                        raise MachineCommandError("Joint vector length exceeds servo count.")
                    for idx, raw_v in enumerate(seq_values):
                        if isinstance(raw_v, bool) or not isinstance(raw_v, (int, float)):
                            raise MachineCommandError("Joint value must be numeric.")
                        val = float(raw_v)
                        if not math.isfinite(val):
                            raise MachineCommandError("Joint value must be finite.")
                        deg = val if is_deg else math.degrees(val)
                        try:
                            servos[idx][1].set_target_angle(deg)
                            servos[idx][1].step(10.0)
                        except Exception as exc:
                            raise MachineCommandError(str(exc)) from exc
                elif map_values is not None:
                    by_id = dict(servos)
                    for k, raw_v in map_values.items():
                        servo = by_id.get(str(k))
                        if servo is None:
                            raise MachineCommandError(f"Unknown joint/servo {k!r}.")
                        if isinstance(raw_v, bool) or not isinstance(raw_v, (int, float)):
                            raise MachineCommandError("Joint value must be numeric.")
                        val = float(raw_v)
                        if not math.isfinite(val):
                            raise MachineCommandError("Joint value must be finite.")
                        deg = val if is_deg else math.degrees(val)
                        try:
                            servo.set_target_angle(deg)
                            servo.step(10.0)
                        except Exception as exc:
                            raise MachineCommandError(str(exc)) from exc
                else:
                    raise MachineCommandError("values must be a sequence or mapping.")

            self._safe_stopped = False
            label = payload.get("label")
            self._touch(
                str(label)
                if isinstance(label, str) and label
                else f"{component_name or 'arm'}.move_joints"
            )
            return self._snapshot()

        if action == "move_to_frame":
            raw_x = payload.get("x")
            raw_y = payload.get("y")
            raw_z = payload.get("z")
            if (
                isinstance(raw_x, bool)
                or isinstance(raw_y, bool)
                or isinstance(raw_z, bool)
                or not isinstance(raw_x, (int, float))
                or not isinstance(raw_y, (int, float))
                or not isinstance(raw_z, (int, float))
            ):
                raise MachineCommandError("Target coordinates x, y, z must be finite numbers.")
            tx, ty, tz = float(raw_x), float(raw_y), float(raw_z)
            if not (math.isfinite(tx) and math.isfinite(ty) and math.isfinite(tz)):
                raise MachineCommandError("Target coordinates x, y, z must be finite.")

            raw_roll = payload.get("roll")
            raw_pitch = payload.get("pitch")
            raw_yaw = payload.get("yaw")
            has_orient = any(val is not None for val in (raw_roll, raw_pitch, raw_yaw))
            roll = (
                float(raw_roll)
                if isinstance(raw_roll, (int, float)) and not isinstance(raw_roll, bool)
                else 0.0
            )
            pitch = (
                float(raw_pitch)
                if isinstance(raw_pitch, (int, float)) and not isinstance(raw_pitch, bool)
                else 0.0
            )
            yaw = (
                float(raw_yaw)
                if isinstance(raw_yaw, (int, float)) and not isinstance(raw_yaw, bool)
                else 0.0
            )

            raw_frame = payload.get("frame")
            frame_name = str(raw_frame).strip() if isinstance(raw_frame, str) else None

            base_chain = chain_from_robot_config(self._config)
            try:
                resolved = resolve_target_frame_chain(self._config, base_chain, frame_name)
            except FrameTreeError as exc:
                raise MachineCommandError(str(exc)) from exc

            current_state = self._snapshot()
            seed_joints = {
                j.name: current_state.joint_positions_rad.get(j.name, 0.0)
                for j in resolved.chain.joints
            }
            solver = HIYELXSolver(resolved.chain)
            ik_res = solver.solve_ik(
                Pose(x=tx, y=ty, z=tz, roll=roll, pitch=pitch, yaw=yaw),
                initial_joints=seed_joints,
                position_tolerance_m=0.006,
                orientation_weight=0.35 if has_orient else 0.0,
                multi_seed=True,
                avoid_collision=True,
            )
            if not ik_res.converged:
                raise MachineCommandError(
                    ik_res.reason
                    or f"Target pose for frame {resolved.target_frame!r} is unreachable."
                )

            solved_map = ik_res.joint_target.as_dict()
            frame_obstacles = extract_frame_obstacles(self._config)
            attached_geoms = extract_attached_frame_geometries(
                self._config,
                target_frame=resolved.target_frame,
            )
            if frame_obstacles or attached_geoms:
                checker = CollisionChecker(solver)
                world = WorldState(obstacles=frame_obstacles, attached_geometries=attached_geoms)
                q_vec = [solved_map[j.name] for j in resolved.chain.joints]
                violation = checker.check_state(q_vec, world)
                if violation is not None:
                    raise MachineCommandError(
                        f"Target pose collides with {violation.body_b}: {violation.detail}"
                    )

            applied = False
            for comp in self._config.components:
                inst = self._manager.get_resource(comp.id)
                if isinstance(inst, SimArm):
                    inst.move_to_joint_positions(
                        {j: solved_map[j] for j in inst.joint_names if j in solved_map}
                    )
                    applied = True
                    break
            if not applied:
                for comp in self._config.components:
                    inst = self._manager.get_resource(comp.id)
                    if isinstance(inst, SimServo) and comp.id.value in solved_map:
                        inst.set_target_angle(math.degrees(solved_map[comp.id.value]))
                        inst.step(10.0)
                        applied = True
            if not applied:
                raise MachineCommandError("No arm or servo components exist in this config.")

            self._safe_stopped = False
            label = payload.get("label")
            self._touch(
                str(label)
                if isinstance(label, str) and label
                else f"move_to:{resolved.target_frame}"
            )
            return self._snapshot()

        if action == "zero":
            for comp in self._config.components:
                inst = self._manager.get_resource(comp.id)
                if isinstance(inst, SimArm):
                    inst.move_to_joint_positions({j: 0.0 for j in inst.joint_names})
                elif isinstance(inst, SimServo):
                    inst.set_target_angle(0.0)
                    inst.step(10.0)
            self._safe_stopped = False
            comp_name = payload.get("component")
            self._touch(f"{comp_name}.zero" if isinstance(comp_name, str) else "zero")
            return self._snapshot()

        if action == "set_gripper":
            comp_name = str(payload.get("component", "gripper-1"))
            mode = str(payload.get("mode", "aperture"))
            try:
                inst = self._manager.get_resource(ResourceIdentity(comp_name))
            except Exception as exc:
                raise MachineCommandError(f"Gripper {comp_name!r} not found.") from exc
            if not isinstance(inst, SimGripper):
                raise MachineCommandError(f"Component {comp_name!r} is not a gripper.")
            try:
                if mode == "open":
                    inst.open()
                elif mode == "close":
                    inst.close()
                elif mode == "aperture":
                    raw_ap = payload.get("aperture_m")
                    if isinstance(raw_ap, bool) or not isinstance(raw_ap, (int, float)):
                        raise MachineCommandError("aperture_m must be numeric.")
                    inst.set_aperture(float(raw_ap))
                else:
                    raise MachineCommandError(f"Unknown gripper mode {mode!r}.")
            except MachineCommandError:
                raise
            except Exception as exc:
                raise MachineCommandError(str(exc)) from exc
            self._safe_stopped = False
            self._touch(f"{comp_name}.{mode}")
            return self._snapshot()

        if action == "set_world_object":
            obj_id = str(payload.get("id", "")).strip()
            parent = str(payload.get("parent", "world")).strip() or "world"
            raw_shape = str(payload.get("shape", "box"))
            if not obj_id or raw_shape not in {"box", "sphere", "cylinder"}:
                raise MachineCommandError("Invalid world object id or shape.")
            raw_pos = _as_sequence(payload.get("position_m"))
            raw_size = _as_sequence(payload.get("size_m", (0.08, 0.08, 0.08)))
            raw_ov = _as_sequence(payload.get("orientation_ov_deg", (0.0, 0.0, 1.0, 0.0)))
            if (
                raw_pos is None
                or len(raw_pos) != 3
                or raw_size is None
                or len(raw_size) != 3
                or raw_ov is None
                or len(raw_ov) != 4
            ):
                raise MachineCommandError("World object position_m/size_m/orientation invalid.")
            pos_vals = [
                float(v)
                for v in raw_pos
                if isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)
            ]
            size_vals = [
                float(v)
                for v in raw_size
                if isinstance(v, (int, float))
                and not isinstance(v, bool)
                and math.isfinite(v)
                and v > 0
            ]
            ov_vals = [
                float(v)
                for v in raw_ov
                if isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)
            ]
            if len(pos_vals) != 3 or len(size_vals) != 3 or len(ov_vals) != 4:
                raise MachineCommandError("World object coordinates and dimensions must be finite.")
            shape_lit: Literal["box", "sphere", "cylinder"] = (
                "sphere"
                if raw_shape == "sphere"
                else ("cylinder" if raw_shape == "cylinder" else "box")
            )
            self._world_objects[obj_id] = WorldObjectState(
                id=obj_id,
                parent=parent,
                shape=shape_lit,
                position_m=(pos_vals[0], pos_vals[1], pos_vals[2]),
                size_m=(size_vals[0], size_vals[1], size_vals[2]),
                orientation_ov_deg=(ov_vals[0], ov_vals[1], ov_vals[2], ov_vals[3]),
                color=str(payload.get("color", "#3b82f6")),
                label=str(payload.get("label") or obj_id),
            )
            self._touch(f"world.set:{obj_id}")
            return self._snapshot()

        if action == "remove_world_object":
            obj_id = str(payload.get("id", "")).strip()
            if not obj_id:
                raise MachineCommandError("World object id is required.")
            self._world_objects.pop(obj_id, None)
            self._touch(f"world.remove:{obj_id}")
            return self._snapshot()

        if action == "clear_world_objects":
            self._world_objects.clear()
            self._touch("world.clear")
            return self._snapshot()

        if action == "sync_environment":
            raw_obs = _as_sequence(payload.get("obstacles", []))
            if raw_obs is None or len(raw_obs) > 64:
                raise MachineCommandError("Environment obstacle list is invalid.")
            parsed_obs: list[ObstacleGeometry] = []
            for idx, item_raw in enumerate(raw_obs):
                item = _as_mapping(item_raw)
                if item is None:
                    raise MachineCommandError("Invalid obstacle item.")
                name = str(item.get("name") or item.get("id") or f"env-obs-{idx + 1}")
                pos_seq = _as_sequence(item.get("position_m"))
                if pos_seq is None or len(pos_seq) != 3:
                    raise MachineCommandError("Obstacle position_m must have 3 coordinates.")
                pos = (float(pos_seq[0]), float(pos_seq[1]), float(pos_seq[2]))  # type: ignore[arg-type]
                shape = str(item.get("shape", "box")).strip().lower()
                if shape == "sphere":
                    rad = float(item.get("radius_m", 0.05))  # type: ignore[arg-type]
                    parsed_obs.append(
                        ObstacleGeometry(
                            name=name,
                            shape="sphere",
                            position=pos,
                            radius_m=max(0.01, rad),
                        )
                    )
                else:
                    size_seq = _as_sequence(item.get("size_m"))
                    if size_seq is None or len(size_seq) != 3:
                        rad = float(item.get("radius_m", 0.05))  # type: ignore[arg-type]
                        size = (rad * 2.0, rad * 2.0, rad * 2.0)
                    else:
                        size = (
                            float(size_seq[0]),  # type: ignore[arg-type]
                            float(size_seq[1]),  # type: ignore[arg-type]
                            float(size_seq[2]),  # type: ignore[arg-type]
                        )
                    parsed_obs.append(
                        ObstacleGeometry(
                            name=name,
                            shape="box",
                            position=pos,
                            size_xyz_m=size,
                        )
                    )
            self._environment_obstacles = parsed_obs
            return self._snapshot()

        if action == "record_run_event":
            return self._snapshot()

        if action == "set_named_pose":
            raw_name = str(payload.get("name", "")).strip()
            if not raw_name:
                raise MachineCommandError("Named pose name must not be blank.")
            raw_slot = payload.get("slot")
            if raw_slot is None:
                needle = raw_name.lower()
                matched_slot: int | None = None
                for existing_slot, existing_pose in self._named_poses.items():
                    if existing_slot == 1:
                        continue
                    if existing_pose.name.strip().lower() == needle:
                        matched_slot = existing_slot
                        break
                if matched_slot is None:
                    next_slot = 2
                    while next_slot in self._named_poses and next_slot <= 128:
                        next_slot += 1
                    if next_slot > 128:
                        raise MachineCommandError("Named pose limit reached (max 128).")
                    matched_slot = next_slot
                resolved_slot = matched_slot
            else:
                if (
                    isinstance(raw_slot, bool)
                    or not isinstance(raw_slot, int)
                    or not (1 <= raw_slot <= 128)
                ):
                    raise MachineCommandError("Named pose slot must be an integer 1..128.")
                resolved_slot = raw_slot
            jmap: dict[str, float] = {}
            raw_joints = payload.get("joints_deg")
            snap = self._snapshot()
            seq_vals = _as_sequence(raw_joints)
            map_vals = _as_mapping(raw_joints)
            if seq_vals is not None:
                names = list(snap.joint_names) or [f"joint_{i + 1}" for i in range(len(seq_vals))]
                for idx, val in enumerate(seq_vals):
                    if (
                        idx < len(names)
                        and isinstance(val, (int, float))
                        and not isinstance(val, bool)
                    ):
                        jmap[names[idx]] = round(float(val), 4)
            elif map_vals is not None:
                for jk, jv in map_vals.items():
                    if isinstance(jv, (int, float)) and not isinstance(jv, bool):
                        jmap[str(jk)] = round(float(jv), 4)
            pose_base: BasePose2D | None = None
            raw_pb = _as_mapping(payload.get("base_pose_2d"))
            if raw_pb is not None:
                pbx = raw_pb.get("x", 0.0)
                pby = raw_pb.get("y", 0.0)
                pbt = raw_pb.get("theta", 0.0)
                pose_base = BasePose2D(
                    x=(
                        float(pbx)
                        if isinstance(pbx, (int, float)) and not isinstance(pbx, bool)
                        else 0.0
                    ),
                    y=(
                        float(pby)
                        if isinstance(pby, (int, float)) and not isinstance(pby, bool)
                        else 0.0
                    ),
                    theta=(
                        float(pbt)
                        if isinstance(pbt, (int, float)) and not isinstance(pbt, bool)
                        else 0.0
                    ),
                )
            self._named_poses[resolved_slot] = SavedPoseSlot(
                slot=resolved_slot,
                name=raw_name,
                joints_deg=jmap,
                base_pose_2d=pose_base,
                updated_by=str(payload.get("source", "python_sdk")),
            )
            self._touch(f"pose.save:{resolved_slot}:{raw_name}")
            return self._snapshot()

        if action == "delete_named_pose":
            raw_slot = payload.get("slot")
            raw_name = payload.get("name")
            target_slot: int | None = None
            if raw_slot is not None:
                if isinstance(raw_slot, bool) or not isinstance(raw_slot, int):
                    raise MachineCommandError("Named pose slot must be an integer.")
                target_slot = raw_slot
            elif raw_name is not None:
                needle = str(raw_name).strip().lower()
                for existing_slot, existing_pose in self._named_poses.items():
                    if existing_pose.name.strip().lower() == needle:
                        target_slot = existing_slot
                        break
            if target_slot is None or target_slot <= 1 or target_slot not in self._named_poses:
                raise MachineCommandError("Cannot delete built-in Zero or unknown pose.")
            removed = self._named_poses.pop(target_slot)
            self._touch(f"pose.delete:{target_slot}:{removed.name}")
            return self._snapshot()

        if action == "set_base_pose":
            comp_name = str(payload.get("component", "base")).strip() or "base"
            mode = str(payload.get("mode", "absolute")).strip().lower()
            cur = self._base_pose_2d
            nx, ny, ntheta = cur.x, cur.y, cur.theta
            if mode == "absolute":
                for name_k, val_k in (
                    ("x", payload.get("x", cur.x)),
                    ("y", payload.get("y", cur.y)),
                    ("theta", payload.get("theta", cur.theta)),
                ):
                    if (
                        isinstance(val_k, bool)
                        or not isinstance(val_k, (int, float))
                        or not math.isfinite(float(val_k))
                    ):
                        raise MachineCommandError(f"Base pose {name_k!r} must be finite.")
                nx = float(cast(float, payload.get("x", cur.x)))
                ny = float(cast(float, payload.get("y", cur.y)))
                ntheta = float(cast(float, payload.get("theta", cur.theta)))
            elif mode == "straight":
                raw_d = payload.get("distance_m")
                if (
                    isinstance(raw_d, bool)
                    or not isinstance(raw_d, (int, float))
                    or not math.isfinite(float(raw_d))
                ):
                    raise MachineCommandError("distance_m must be finite.")
                dist = float(raw_d)
                nx = cur.x + dist * math.cos(cur.theta)
                ny = cur.y + dist * math.sin(cur.theta)
            elif mode == "spin":
                raw_a = payload.get("angle_deg")
                if (
                    isinstance(raw_a, bool)
                    or not isinstance(raw_a, (int, float))
                    or not math.isfinite(float(raw_a))
                ):
                    raise MachineCommandError("angle_deg must be finite.")
                ntheta = cur.theta + math.radians(float(raw_a))
            elif mode == "velocity":
                raw_l = payload.get("linear_mps", 0.0)
                raw_w = payload.get("angular_rad_s", 0.0)
                raw_t = payload.get("duration_s", 0.5)
                if (
                    isinstance(raw_l, bool)
                    or isinstance(raw_w, bool)
                    or isinstance(raw_t, bool)
                    or not isinstance(raw_l, (int, float))
                    or not isinstance(raw_w, (int, float))
                    or not isinstance(raw_t, (int, float))
                ):
                    raise MachineCommandError("Base velocity arguments must be numeric.")
                lin, ang, dur = float(raw_l), float(raw_w), float(raw_t)
                if (
                    not (math.isfinite(lin) and math.isfinite(ang) and math.isfinite(dur))
                    or dur < 0.0
                ):
                    raise MachineCommandError("Base velocity arguments must be finite.")
                mid = cur.theta + 0.5 * ang * dur
                nx = cur.x + lin * dur * math.cos(mid)
                ny = cur.y + lin * dur * math.sin(mid)
                ntheta = cur.theta + ang * dur
            elif mode == "stop":
                pass
            else:
                raise MachineCommandError(f"Unknown base mode {mode!r}.")

            self._base_pose_2d = BasePose2D(
                x=round(nx, 6),
                y=round(ny, 6),
                theta=round(ntheta, 6),
            )
            self._safe_stopped = False
            label = payload.get("label")
            self._touch(str(label) if isinstance(label, str) and label else f"{comp_name}.{mode}")
            return self._snapshot()

        if action == "safe_stop":
            await self._manager.safe_stop()
            self._safe_stopped = True
            self._touch("safe_stop")
            return self._snapshot()

        if action == "clear_safe_stop":
            self._safe_stopped = False
            self._touch("clear_safe_stop")
            return self._snapshot()

        raise MachineCommandError(f"Unsupported local command action {action!r}.")

    async def close(self) -> None:
        if self._closed:
            return
        self._closed = True
        await self._manager.safe_stop()
        await self._manager.shutdown()


def _quintic_ease(progress01: float) -> float:
    """Minimum-jerk quintic S-curve (zero velocity & acceleration at start and end)."""
    t = max(0.0, min(1.0, progress01))
    return t * t * t * (10.0 + t * (-15.0 + 6.0 * t))


def _shortest_angle_delta(start_rad: float, target_rad: float) -> float:
    """Return signed shortest angular delta in `[-pi, pi]` radians."""
    return ((target_rad - start_rad + math.pi) % (2.0 * math.pi)) - math.pi


class ArmClient:
    """Ergonomic high-level handle for controlling a robotic arm resource."""

    def __init__(self, machine: Machine, name: str) -> None:
        self._machine = machine
        self._name = name

    @property
    def name(self) -> str:
        return self._name

    async def move_joints(
        self,
        values: Sequence[float] | Mapping[str, float],
        *,
        units: Literal["deg", "rad"] = "deg",
        label: str | None = None,
        smooth: bool = False,
        duration_s: float | None = None,
        speed: float = 0.45,
        rate_hz: float = 25.0,
        realtime: bool = True,
    ) -> MachineLiveState:
        """Move arm joints by ordered vector (degrees by default) or joint-name mapping.

        Pass ``smooth=True`` to interpolate via a minimum-jerk quintic S-curve from the
        current joint state instead of snapping in one step.
        """
        if units not in {"deg", "rad"}:
            raise MachineCommandError("units must be 'deg' or 'rad'.")
        if isinstance(speed, bool) or not math.isfinite(speed) or speed <= 0.0 or speed > 1.0:
            raise MachineCommandError("speed must be within (0.0, 1.0].")
        if isinstance(rate_hz, bool) or not math.isfinite(rate_hz) or rate_hz <= 0.0:
            raise MachineCommandError("rate_hz must be a positive finite number.")
        if duration_s is not None and (
            isinstance(duration_s, bool) or not math.isfinite(duration_s) or duration_s < 0.0
        ):
            raise MachineCommandError("duration_s must be a non-negative finite number.")

        payload_values: list[float] | dict[str, float]
        if isinstance(values, Mapping):
            payload_values = {}
            for k, v in values.items():
                if isinstance(v, bool) or not math.isfinite(v):
                    raise MachineCommandError(f"Joint value for {k!r} must be finite.")
                payload_values[str(k)] = float(v)
        else:
            payload_values = []
            for v in values:
                if isinstance(v, bool) or not math.isfinite(v):
                    raise MachineCommandError("All joint values must be finite numbers.")
                payload_values.append(float(v))

        if not smooth:
            cmd: dict[str, object] = {
                "action": "move_joints",
                "component": self._name,
                "units": units,
                "values": payload_values,
            }
            if label is not None:
                cmd["label"] = label
            return await self._machine.send_raw_command(cmd)

        current_state = await self._machine.state()
        target_rad: dict[str, float] = {}
        start_rad: dict[str, float] = {}
        if isinstance(payload_values, dict):
            for jname, raw_val in payload_values.items():
                tgt = math.radians(raw_val) if units == "deg" else raw_val
                target_rad[jname] = tgt
                start_rad[jname] = current_state.joint_positions_rad.get(jname, 0.0)
        else:
            joint_names = (
                list(current_state.joint_names)
                if current_state.joint_names
                else [f"joint_{i + 1}" for i in range(len(payload_values))]
            )
            for idx, raw_val in enumerate(payload_values):
                if idx >= len(joint_names):
                    break
                jname = joint_names[idx]
                tgt = math.radians(raw_val) if units == "deg" else raw_val
                target_rad[jname] = tgt
                start_rad[jname] = current_state.joint_positions_rad.get(jname, 0.0)

        max_delta_deg = max(
            (abs(math.degrees(target_rad[j] - start_rad[j])) for j in target_rad),
            default=0.0,
        )
        effective_duration = (
            duration_s
            if duration_s is not None
            else max(0.65, min(3.5, max_delta_deg / (85.0 * max(0.1, speed))))
        )
        if max_delta_deg < 0.05 or effective_duration <= 0.0:
            step_cmd: dict[str, object] = {
                "action": "move_joints",
                "component": self._name,
                "units": "rad",
                "values": target_rad,
            }
            if label is not None:
                step_cmd["label"] = label
            return await self._machine.send_raw_command(step_cmd)

        steps = max(2, min(120, round(effective_duration * rate_hz)))
        start_t = time.perf_counter()
        latest_state = current_state
        step_label = label or f"{self._name}.move_joints"
        for idx in range(1, steps + 1):
            frac = idx / float(steps)
            s = _quintic_ease(frac)
            interp = {
                jname: round(start_rad[jname] + (target_rad[jname] - start_rad[jname]) * s, 6)
                for jname in target_rad
            }
            if realtime:
                wait_s = (start_t + frac * effective_duration) - time.perf_counter()
                if wait_s > 0.002:
                    await asyncio.sleep(wait_s)
            latest_state = await self._machine.send_raw_command(
                {
                    "action": "move_joints",
                    "component": self._name,
                    "units": "rad",
                    "values": interp,
                    "label": step_label,
                }
            )
        return latest_state

    async def zero(
        self,
        *,
        smooth: bool = False,
        duration_s: float | None = None,
        speed: float = 0.45,
        rate_hz: float = 25.0,
        realtime: bool = True,
        label: str | None = None,
    ) -> MachineLiveState:
        """Return all arm joints cleanly to 0 degrees (optionally with S-curve glide)."""
        if smooth:
            current_state = await self._machine.state()
            names = current_state.joint_names or tuple(current_state.joint_positions_rad.keys())
            if names:
                await self.move_joints(
                    {name: 0.0 for name in names},
                    units="rad",
                    label=label or f"{self._name}.home",
                    smooth=True,
                    duration_s=duration_s,
                    speed=speed,
                    rate_hz=rate_hz,
                    realtime=realtime,
                )
        return await self._machine.send_raw_command(
            {"action": "zero", "component": self._name}
        )

    async def joint_positions(
        self,
        *,
        units: Literal["deg", "rad"] = "deg",
    ) -> dict[str, float]:
        """Read current arm joint positions in degrees (default) or radians."""
        if units not in {"deg", "rad"}:
            raise MachineCommandError("units must be 'deg' or 'rad'.")
        state = await self._machine.state()
        return dict(state.joint_positions_deg if units == "deg" else state.joint_positions_rad)


class MotionClient:
    """Frame-aware Motion Planning client handle (`machine.motion`)."""

    def __init__(self, machine: Machine) -> None:
        self._machine = machine

    async def frames(self) -> tuple[str, ...]:
        """List all controllable target frames attached to the active arm tip chain."""
        state = await self._machine.state()
        return state.target_frames

    async def move_to(
        self,
        x: float,
        y: float,
        z: float,
        *,
        frame: str | None = None,
        roll: float | None = None,
        pitch: float | None = None,
        yaw: float | None = None,
        label: str | None = None,
        stream: bool = False,
        profile: ServiceProfile = "s_curve",
        max_speed: float = 0.55,
        realtime: bool = False,
        max_stream_points: int | None = None,
        duration_scale: float = 1.0,
    ) -> MachineLiveState:
        """Solve frame-aware IK (and optional 50 Hz collision-free trajectory streaming)."""
        if stream:
            report = await self.plan_and_execute(
                x,
                y,
                z,
                frame=frame,
                roll=roll,
                pitch=pitch,
                yaw=yaw,
                profile=profile,
                max_speed=max_speed,
                label=label,
                realtime=realtime,
                max_stream_points=max_stream_points,
                duration_scale=duration_scale,
            )
            return report.final_state

        for axis_name, val in (("x", x), ("y", y), ("z", z)):
            if isinstance(val, bool) or not math.isfinite(val):
                raise MachineCommandError(f"Coordinate {axis_name!r} must be a finite number.")
        cmd: dict[str, object] = {
            "action": "move_to_frame",
            "x": float(x),
            "y": float(y),
            "z": float(z),
        }
        if frame is not None:
            cmd["frame"] = frame
        for angle_name, angle_val in (("roll", roll), ("pitch", pitch), ("yaw", yaw)):
            if angle_val is not None:
                if isinstance(angle_val, bool) or not math.isfinite(angle_val):
                    raise MachineCommandError(
                        f"Orientation angle {angle_name!r} must be a finite number."
                    )
                cmd[angle_name] = float(angle_val)
        if label is not None:
            cmd["label"] = label
        return await self._machine.send_raw_command(cmd)

    async def plan_and_execute(
        self,
        x: float,
        y: float,
        z: float,
        *,
        frame: str | None = None,
        roll: float | None = None,
        pitch: float | None = None,
        yaw: float | None = None,
        profile: ServiceProfile = "s_curve",
        max_speed: float = 0.55,
        label: str | None = None,
        realtime: bool = False,
        max_stream_points: int | None = None,
        duration_scale: float = 1.0,
    ) -> StreamedMotionReport:
        """Plan a 6-stage 50 Hz collision-free trajectory and stream waypoints to the machine."""
        for axis_name, val in (("x", x), ("y", y), ("z", z)):
            if isinstance(val, bool) or not math.isfinite(val):
                raise MachineCommandError(f"Coordinate {axis_name!r} must be a finite number.")
        if (
            isinstance(duration_scale, bool)
            or not math.isfinite(duration_scale)
            or duration_scale <= 0.0
        ):
            raise MachineCommandError("duration_scale must be a positive finite number.")

        cmd: dict[str, object] = {
            "action": "plan_move_to_frame",
            "x": float(x),
            "y": float(y),
            "z": float(z),
            "profile": profile,
            "max_speed": float(max_speed),
        }
        if frame is not None:
            cmd["frame"] = frame
        for angle_name, angle_val in (("roll", roll), ("pitch", pitch), ("yaw", yaw)):
            if angle_val is not None:
                if isinstance(angle_val, bool) or not math.isfinite(angle_val):
                    raise MachineCommandError(
                        f"Orientation angle {angle_name!r} must be a finite number."
                    )
                cmd[angle_name] = float(angle_val)

        latest_state, envelope = await self._machine.send_raw_command_envelope(cmd)
        raw_plan = _as_mapping(envelope.get("planned_trajectory"))
        if raw_plan is None:
            raise MachineCommandError("Machine did not return a planned 50 Hz trajectory.")

        raw_points = _as_sequence(raw_plan.get("points")) or ()
        raw_jnames = _as_sequence(raw_plan.get("joint_names")) or ()
        joint_names = [str(name) for name in raw_jnames]
        dt_raw = raw_plan.get("dt_s", 0.02)
        dt_s = float(dt_raw) if isinstance(dt_raw, (int, float)) else 0.02

        total_points = len(raw_points)
        if total_points == 0 or not joint_names:
            raise MachineCommandError("Planned trajectory contained no valid 50 Hz waypoints.")

        default_budget = 60 if realtime else 25
        budget = max(2, int(max_stream_points if max_stream_points is not None else default_budget))
        if total_points <= budget:
            sample_indices = list(range(total_points))
        else:
            stride = (total_points - 1) / float(budget - 1)
            sample_indices = sorted({round(i * stride) for i in range(budget)})
            if sample_indices[-1] != total_points - 1:
                sample_indices.append(total_points - 1)

        target_frame_name = str(raw_plan.get("target_frame", frame or "tool0"))
        step_label = label or f"stream:{target_frame_name}"
        start_clock = time.perf_counter()
        streamed = 0
        for pt_idx in sample_indices:
            pt_seq = _as_sequence(raw_points[pt_idx])
            if pt_seq is None or len(pt_seq) != len(joint_names):
                continue
            rad_map = {
                jname: float(val)
                for jname, val in zip(joint_names, pt_seq, strict=True)
                if isinstance(val, (int, float)) and not isinstance(val, bool)
            }
            if realtime and streamed > 0:
                target_t = start_clock + (pt_idx * dt_s * duration_scale)
                remaining_s = target_t - time.perf_counter()
                if remaining_s > 0.002:
                    await asyncio.sleep(remaining_s)
            latest_state = await self._machine.send_raw_command(
                {
                    "action": "move_joints",
                    "units": "rad",
                    "values": rad_map,
                    "label": step_label,
                }
            )
            streamed += 1

        dur_raw = raw_plan.get("duration_s", 0.0)
        duration_s = float(dur_raw) if isinstance(dur_raw, (int, float)) else 0.0
        return StreamedMotionReport(
            plan_id=str(raw_plan.get("plan_id", "")),
            signature_sha256=str(raw_plan.get("signature_sha256", "")),
            target_frame=target_frame_name,
            profile=str(raw_plan.get("profile", profile)),
            duration_s=round(duration_s * duration_scale, 4),
            planned_frames=total_points,
            streamed_frames=streamed,
            passed=bool(raw_plan.get("passed", True)),
            final_state=latest_state,
        )

    async def run_route(
        self,
        route: MotionRouteSpec | str | Path,
        *,
        realtime: bool = False,
    ) -> RouteExecutionReport:
        """Execute a portable `routes/*.yaml` motion routine on this machine."""
        return await execute_motion_route(self._machine, route, realtime=realtime)


class GripperClient:
    """Ergonomic high-level handle for controlling a gripper resource."""

    def __init__(self, machine: Machine, name: str) -> None:
        self._machine = machine
        self._name = name

    @property
    def name(self) -> str:
        return self._name

    async def _glide_aperture(
        self,
        target_m: float,
        *,
        duration_s: float,
        rate_hz: float,
        realtime: bool,
    ) -> None:
        if duration_s <= 0.0:
            return
        state = await self._machine.state()
        start_m = state.gripper_apertures_m.get(self._name, 0.08 if target_m == 0.0 else 0.0)
        if abs(target_m - start_m) < 0.001:
            return
        steps = max(2, min(25, round(duration_s * rate_hz)))
        start_t = time.perf_counter()
        for idx in range(1, steps):
            frac = idx / float(steps)
            val = round(start_m + (target_m - start_m) * _quintic_ease(frac), 6)
            if realtime:
                wait_s = (start_t + frac * duration_s) - time.perf_counter()
                if wait_s > 0.002:
                    await asyncio.sleep(wait_s)
            await self._machine.send_raw_command(
                {
                    "action": "set_gripper",
                    "component": self._name,
                    "mode": "aperture",
                    "aperture_m": max(0.0, val),
                }
            )
        if realtime:
            wait_s = (start_t + duration_s) - time.perf_counter()
            if wait_s > 0.002:
                await asyncio.sleep(wait_s)

    async def open(
        self,
        *,
        smooth: bool = False,
        duration_s: float = 0.45,
        rate_hz: float = 20.0,
        realtime: bool = True,
    ) -> MachineLiveState:
        """Open gripper jaws to configured open aperture."""
        if smooth:
            await self._glide_aperture(
                0.08, duration_s=duration_s, rate_hz=rate_hz, realtime=realtime
            )
        return await self._machine.send_raw_command(
            {"action": "set_gripper", "component": self._name, "mode": "open"}
        )

    async def close(
        self,
        *,
        smooth: bool = False,
        duration_s: float = 0.45,
        rate_hz: float = 20.0,
        realtime: bool = True,
    ) -> MachineLiveState:
        """Close gripper jaws."""
        if smooth:
            await self._glide_aperture(
                0.0, duration_s=duration_s, rate_hz=rate_hz, realtime=realtime
            )
        return await self._machine.send_raw_command(
            {"action": "set_gripper", "component": self._name, "mode": "close"}
        )

    async def set_aperture(
        self,
        aperture_m: float,
        *,
        smooth: bool = False,
        duration_s: float = 0.45,
        rate_hz: float = 20.0,
        realtime: bool = True,
    ) -> MachineLiveState:
        """Command an explicit gripper jaw opening in meters."""
        if isinstance(aperture_m, bool) or not math.isfinite(aperture_m):
            raise MachineCommandError("aperture_m must be a finite number.")
        if smooth:
            await self._glide_aperture(
                float(aperture_m), duration_s=duration_s, rate_hz=rate_hz, realtime=realtime
            )
        return await self._machine.send_raw_command(
            {
                "action": "set_gripper",
                "component": self._name,
                "mode": "aperture",
                "aperture_m": float(aperture_m),
            }
        )


class WorldClient:
    """Live 3D WorldState handle (`machine.world`) for spawning, moving, and attaching objects."""

    def __init__(self, machine: Machine) -> None:
        self._machine = machine

    async def objects(self) -> tuple[WorldObjectState, ...]:
        """Return all dynamic 3D objects currently present in the live machine world."""
        state = await self._machine.state()
        return state.world_objects

    async def set_box(
        self,
        object_id: str,
        x: float,
        y: float,
        z: float,
        *,
        size_m: tuple[float, float, float] = (0.08, 0.08, 0.08),
        parent: str = "world",
        shape: Literal["box", "sphere", "cylinder"] = "box",
        orientation_ov_deg: tuple[float, float, float, float] = (0.0, 0.0, 1.0, 0.0),
        color: str = "#3b82f6",
        label: str | None = None,
    ) -> MachineLiveState:
        """Spawn or move a 3D object in `world` or relative to any component frame."""
        if not object_id.strip():
            raise MachineCommandError("object_id must be a non-empty identifier.")
        for name, val in (("x", x), ("y", y), ("z", z)):
            if isinstance(val, bool) or not math.isfinite(val):
                raise MachineCommandError(f"Coordinate {name!r} must be finite.")
        if any(isinstance(v, bool) or not math.isfinite(v) or v <= 0.0 for v in size_m):
            raise MachineCommandError("size_m entries must be finite positive meters.")
        cmd: dict[str, object] = {
            "action": "set_world_object",
            "id": object_id.strip(),
            "parent": parent.strip() or "world",
            "shape": shape,
            "position_m": [float(x), float(y), float(z)],
            "size_m": [float(size_m[0]), float(size_m[1]), float(size_m[2])],
            "orientation_ov_deg": [float(v) for v in orientation_ov_deg],
            "color": color,
        }
        if label is not None:
            cmd["label"] = label
        return await self._machine.send_raw_command(cmd)

    async def attach_box(
        self,
        object_id: str,
        *,
        parent: str = "gripper-1",
        z_offset_m: float = 0.04,
        size_m: tuple[float, float, float] = (0.08, 0.08, 0.08),
        color: str = "#3b82f6",
        label: str | None = None,
    ) -> MachineLiveState:
        """Attach a 3D box directly to a gripper or tool frame so it rides the robot live."""
        return await self.set_box(
            object_id,
            0.0,
            0.0,
            z_offset_m,
            size_m=size_m,
            parent=parent,
            color=color,
            label=label,
        )

    async def remove(self, object_id: str) -> MachineLiveState:
        """Remove one dynamic 3D world object by id."""
        if not object_id.strip():
            raise MachineCommandError("object_id must be non-empty.")
        return await self._machine.send_raw_command(
            {"action": "remove_world_object", "id": object_id.strip()}
        )

    async def clear(self) -> MachineLiveState:
        """Remove all dynamic 3D world objects from the live scene."""
        return await self._machine.send_raw_command({"action": "clear_world_objects"})

    async def load_environment(
        self,
        source: str | Path | WorkingEnvironmentSpec = "environment.yaml",
        *,
        clear_existing: bool = True,
    ) -> WorkingEnvironmentSpec:
        """Load an `environment.yaml` v2 workcell into the live 3D world & collision scene.

        Accepts a file path (`str | Path`), raw YAML string, or pre-parsed
        `WorkingEnvironmentSpec`. Spawns every declared workpiece via `set_box(...)` and
        syncs all obstacles + `keep_out` zones via `sync_environment`.
        """
        if isinstance(source, WorkingEnvironmentSpec):
            spec = source
        elif isinstance(source, Path):
            spec = load_working_environment(source)
        elif "\n" in source:
            spec = parse_working_environment_yaml(source)
        else:
            spec = load_working_environment(source)

        if clear_existing:
            await self.clear()

        for wp in spec.workpieces:
            await self.set_box(
                wp.id,
                wp.position_m[0],
                wp.position_m[1],
                wp.position_m[2],
                size_m=wp.resolved_size_m,
                parent="world",
                shape=wp.world_shape,
                color=wp.color,
                label=wp.name,
            )

        await self._machine.send_raw_command(
            {
                "action": "sync_environment",
                "obstacles": spec.to_sync_obstacles(),
            }
        )
        return spec


class PosesClient:
    """2-way synchronized named pose library (`machine.poses`: built-in Zero + custom poses)."""

    def __init__(self, machine: Machine) -> None:
        self._machine = machine

    async def list(self) -> tuple[SavedPoseSlot, ...]:
        """Return built-in `Zero` (slot 1) and all custom saved poses synced with Studio Operate."""
        return (await self._machine.state()).named_poses

    async def get(self, slot_or_name: int | str) -> SavedPoseSlot:
        """Look up one saved pose by integer slot or case-insensitive name."""
        poses = await self.list()
        if isinstance(slot_or_name, int) and not isinstance(slot_or_name, bool):
            for entry in poses:
                if entry.slot == slot_or_name:
                    return entry
            raise MachineCommandError(f"Pose slot {slot_or_name} is not defined.")
        target = str(slot_or_name).strip().lower()
        for entry in poses:
            if entry.name.strip().lower() == target:
                return entry
        available = ", ".join(f"{p.slot}:{p.name}" for p in poses) or "(none)"
        raise MachineCommandError(
            f"Pose {slot_or_name!r} was not found. Available poses: {available}."
        )

    async def save(
        self,
        slot: int,
        name: str,
        joints_deg: Sequence[float] | Mapping[str, float] | None = None,
        *,
        base_pose_2d: BasePose2D | None = None,
    ) -> SavedPoseSlot:
        """Save or update a named pose slot (`1..128`) and broadcast it to Studio Operate."""
        if isinstance(slot, bool) or not (1 <= slot <= 128):
            raise MachineCommandError("Pose slot must be an integer between 1 and 128.")
        cleaned_name = name.strip()
        if not cleaned_name:
            raise MachineCommandError("Pose name must not be blank.")
        cmd: dict[str, object] = {
            "action": "set_named_pose",
            "slot": slot,
            "name": cleaned_name,
            "source": "python_sdk",
        }
        if joints_deg is not None:
            if isinstance(joints_deg, Mapping):
                cmd["joints_deg"] = {str(k): float(v) for k, v in joints_deg.items()}
            else:
                cmd["joints_deg"] = [float(v) for v in joints_deg]
        if base_pose_2d is not None:
            cmd["base_pose_2d"] = {
                "x": float(base_pose_2d.x),
                "y": float(base_pose_2d.y),
                "theta": float(base_pose_2d.theta),
            }
        state = await self._machine.send_raw_command(cmd)
        for entry in state.named_poses:
            if entry.slot == slot:
                return entry
        raise MachineCommandError(f"Saved pose slot {slot} could not be confirmed.")

    async def add(
        self,
        name: str,
        joints_deg: Sequence[float] | Mapping[str, float] | None = None,
        *,
        base_pose_2d: BasePose2D | None = None,
    ) -> SavedPoseSlot:
        """Create a new custom saved pose (or update an existing custom pose with the same name)."""
        cleaned_name = name.strip()
        if not cleaned_name:
            raise MachineCommandError("Pose name must not be blank.")
        if joints_deg is None and base_pose_2d is None:
            live = await self._machine.state()
            joints_deg = dict(live.joint_positions_deg)
            base_pose_2d = live.base_pose_2d
        cmd: dict[str, object] = {
            "action": "set_named_pose",
            "name": cleaned_name,
            "source": "python_sdk",
        }
        if joints_deg is not None:
            if isinstance(joints_deg, Mapping):
                cmd["joints_deg"] = {str(k): float(v) for k, v in joints_deg.items()}
            else:
                cmd["joints_deg"] = [float(v) for v in joints_deg]
        if base_pose_2d is not None:
            cmd["base_pose_2d"] = {
                "x": float(base_pose_2d.x),
                "y": float(base_pose_2d.y),
                "theta": float(base_pose_2d.theta),
            }
        state = await self._machine.send_raw_command(cmd)
        needle = cleaned_name.lower()
        for entry in state.named_poses:
            if entry.slot > 1 and entry.name.strip().lower() == needle:
                return entry
        raise MachineCommandError(f"Saved pose {cleaned_name!r} could not be confirmed.")

    async def save_current(self, slot: int, name: str) -> SavedPoseSlot:
        """Capture the machine's current live joint & base pose into `slot`."""
        live = await self._machine.state()
        return await self.save(
            slot,
            name,
            joints_deg=dict(live.joint_positions_deg),
            base_pose_2d=live.base_pose_2d,
        )

    async def delete(self, slot_or_name: int | str) -> MachineLiveState:
        """Delete one custom saved pose by slot (`>= 2`) or name (built-in `Zero` is protected)."""
        cmd: dict[str, object] = {"action": "delete_named_pose", "source": "python_sdk"}
        if isinstance(slot_or_name, int) and not isinstance(slot_or_name, bool):
            cmd["slot"] = slot_or_name
        else:
            cleaned = str(slot_or_name).strip()
            if not cleaned:
                raise MachineCommandError("Pose name must not be blank.")
            cmd["name"] = cleaned
        return await self._machine.send_raw_command(cmd)


class CameraClient:
    """HAL-isolated Vision client (`machine.camera("wrist_cam")`)."""

    def __init__(self, machine: Machine, name: str) -> None:
        self._machine = machine
        self._name = name

    @property
    def name(self) -> str:
        return self._name

    async def capture(self) -> CameraFrame:
        """Capture one frame from the camera resource (works on local YAML & loopback)."""
        _, envelope = await self._machine.send_raw_command_envelope(
            {"action": "capture_camera", "component": self._name}
        )
        reading = _as_mapping(envelope.get("sensor_reading"))
        if reading is None:
            raise MachineCommandError(f"Camera {self._name!r} returned no frame payload.")
        raw_w = reading.get("width", 640)
        raw_h = reading.get("height", 480)
        raw_fps = reading.get("fps", 30)
        raw_idx = reading.get("frame_index", 1)
        raw_len = reading.get("byte_length", 0)
        raw_data = reading.get("data")
        return CameraFrame(
            component=str(reading.get("component", self._name)),
            width=int(raw_w) if isinstance(raw_w, int) and not isinstance(raw_w, bool) else 640,
            height=int(raw_h) if isinstance(raw_h, int) and not isinstance(raw_h, bool) else 480,
            fps=int(raw_fps) if isinstance(raw_fps, int) and not isinstance(raw_fps, bool) else 30,
            frame_index=(
                int(raw_idx) if isinstance(raw_idx, int) and not isinstance(raw_idx, bool) else 1
            ),
            format=str(reading.get("format", "rgb24")),
            byte_length=(
                int(raw_len) if isinstance(raw_len, int) and not isinstance(raw_len, bool) else 0
            ),
            source_frame=str(reading.get("source_frame", self._name)),
            timestamp_utc=str(reading.get("timestamp_utc", "")),
            data=raw_data if isinstance(raw_data, bytes) else None,
        )


class ImuClient:
    """HAL-isolated 9-DOF IMU client (`machine.imu("base_imu")`)."""

    def __init__(self, machine: Machine, name: str) -> None:
        self._machine = machine
        self._name = name

    @property
    def name(self) -> str:
        return self._name

    async def read(self) -> ImuReading:
        """Read orientation quaternion, angular velocity, and linear acceleration."""
        _, envelope = await self._machine.send_raw_command_envelope(
            {"action": "read_imu", "component": self._name}
        )
        reading = _as_mapping(envelope.get("sensor_reading"))
        if reading is None:
            raise MachineCommandError(f"IMU {self._name!r} returned no measurement payload.")
        raw_ori = _as_sequence(reading.get("orientation_xyzw")) or (0.0, 0.0, 0.0, 1.0)
        raw_ang = _as_sequence(reading.get("angular_velocity_rad_s")) or (0.0, 0.0, 0.0)
        raw_acc = _as_sequence(reading.get("linear_acceleration_mps2")) or (0.0, 0.0, 9.81)
        ori = [
            float(v)
            for v in raw_ori
            if isinstance(v, (int, float)) and not isinstance(v, bool)
        ]
        ang = [
            float(v)
            for v in raw_ang
            if isinstance(v, (int, float)) and not isinstance(v, bool)
        ]
        acc = [
            float(v)
            for v in raw_acc
            if isinstance(v, (int, float)) and not isinstance(v, bool)
        ]
        raw_sr = reading.get("sample_rate_hz", 100.0)
        sr = (
            float(raw_sr)
            if isinstance(raw_sr, (int, float)) and not isinstance(raw_sr, bool)
            else 100.0
        )
        return ImuReading(
            component=str(reading.get("component", self._name)),
            orientation_xyzw=(
                (ori[0], ori[1], ori[2], ori[3]) if len(ori) == 4 else (0.0, 0.0, 0.0, 1.0)
            ),
            angular_velocity_rad_s=(
                (ang[0], ang[1], ang[2]) if len(ang) == 3 else (0.0, 0.0, 0.0)
            ),
            linear_acceleration_mps2=(
                (acc[0], acc[1], acc[2]) if len(acc) == 3 else (0.0, 0.0, 9.81)
            ),
            sample_rate_hz=sr,
            source_frame=str(reading.get("source_frame", self._name)),
            timestamp_utc=str(reading.get("timestamp_utc", "")),
        )


class BaseClient:
    """HAL-isolated differential-drive mobile base client (`machine.base("nike_base")`)."""

    def __init__(self, machine: Machine, name: str) -> None:
        self._machine = machine
        self._name = name

    @property
    def name(self) -> str:
        return self._name

    async def pose(self) -> BasePose2D:
        """Read current planar 2D pose (x, y meters, theta radians)."""
        return (await self._machine.state()).base_pose_2d

    async def move_to(
        self,
        x: float,
        y: float,
        theta: float = 0.0,
        *,
        label: str | None = None,
        smooth: bool = False,
        speed_mps: float = 0.35,
        angular_speed_deg_s: float = 65.0,
        duration_s: float | None = None,
        rate_hz: float = 20.0,
        realtime: bool = True,
    ) -> MachineLiveState:
        """Move planar 2D base pose in world coordinates (optionally S-curve interpolated)."""
        if not smooth:
            cmd: dict[str, object] = {
                "action": "set_base_pose",
                "component": self._name,
                "mode": "absolute",
                "x": float(x),
                "y": float(y),
                "theta": float(theta),
            }
            if label is not None:
                cmd["label"] = label
            return await self._machine.send_raw_command(cmd)

        start = await self.pose()
        dx = float(x) - start.x
        dy = float(y) - start.y
        dtheta = _shortest_angle_delta(start.theta, float(theta))
        dist = math.hypot(dx, dy)
        rot_deg = abs(math.degrees(dtheta))
        effective_duration = (
            duration_s
            if duration_s is not None
            else max(
                0.65,
                min(
                    5.0,
                    max(
                        dist / max(0.05, speed_mps),
                        rot_deg / max(10.0, angular_speed_deg_s),
                    ),
                ),
            )
        )
        steps = max(2, min(100, round(effective_duration * rate_hz)))
        start_t = time.perf_counter()
        latest_state = await self._machine.state()
        step_label = label or f"{self._name}.move_to"
        for idx in range(1, steps + 1):
            frac = idx / float(steps)
            s = _quintic_ease(frac)
            if realtime:
                wait_s = (start_t + frac * effective_duration) - time.perf_counter()
                if wait_s > 0.002:
                    await asyncio.sleep(wait_s)
            latest_state = await self._machine.send_raw_command(
                {
                    "action": "set_base_pose",
                    "component": self._name,
                    "mode": "absolute",
                    "x": round(start.x + dx * s, 6),
                    "y": round(start.y + dy * s, 6),
                    "theta": round(start.theta + dtheta * s, 6),
                    "label": step_label,
                }
            )
        return latest_state

    async def move_straight(
        self,
        distance_m: float,
        *,
        label: str | None = None,
    ) -> MachineLiveState:
        """Drive forward/backward along the current heading by `distance_m` meters."""
        if isinstance(distance_m, bool) or not math.isfinite(distance_m):
            raise MachineCommandError("distance_m must be finite.")
        cmd: dict[str, object] = {
            "action": "set_base_pose",
            "component": self._name,
            "mode": "straight",
            "distance_m": float(distance_m),
        }
        if label is not None:
            cmd["label"] = label
        return await self._machine.send_raw_command(cmd)

    async def spin(
        self,
        angle_deg: float,
        *,
        label: str | None = None,
    ) -> MachineLiveState:
        """Rotate the mobile base in place by `angle_deg` degrees."""
        if isinstance(angle_deg, bool) or not math.isfinite(angle_deg):
            raise MachineCommandError("angle_deg must be finite.")
        cmd: dict[str, object] = {
            "action": "set_base_pose",
            "component": self._name,
            "mode": "spin",
            "angle_deg": float(angle_deg),
        }
        if label is not None:
            cmd["label"] = label
        return await self._machine.send_raw_command(cmd)

    async def set_velocity(
        self,
        linear_mps: float,
        angular_rad_s: float,
        *,
        duration_s: float = 0.5,
        label: str | None = None,
    ) -> MachineLiveState:
        """Integrate planar velocity `(linear_mps, angular_rad_s)` for `duration_s` seconds."""
        cmd: dict[str, object] = {
            "action": "set_base_pose",
            "component": self._name,
            "mode": "velocity",
            "linear_mps": float(linear_mps),
            "angular_rad_s": float(angular_rad_s),
            "duration_s": float(duration_s),
        }
        if label is not None:
            cmd["label"] = label
        return await self._machine.send_raw_command(cmd)

    async def stop(self) -> MachineLiveState:
        """Halt mobile base motion cleanly."""
        return await self._machine.send_raw_command(
            {"action": "set_base_pose", "component": self._name, "mode": "stop"}
        )


def _is_local_config_target(address: str | Path) -> bool:
    if isinstance(address, Path):
        return True
    cleaned = address.strip()
    if cleaned.startswith(("http://", "https://")):
        return False
    if cleaned.endswith((".yaml", ".yml")):
        return True
    return Path(cleaned).expanduser().is_file()


def _load_local_config_sync(config_path: str | Path) -> tuple[RobotConfig, str]:
    resolved = Path(config_path).expanduser()
    try:
        config = load_robot_config(resolved)
    except Exception as exc:
        raise MachineConnectionError(f"Could not load robot config {resolved}: {exc}") from exc
    return (config, str(resolved))


class Machine:
    """Primary local-first HIYELX Python client for controlling simulated or local machines."""

    def __init__(
        self,
        backend: _LoopbackHttpBackend | _LocalRuntimeBackend,
        *,
        address: str,
    ) -> None:
        self._backend = backend
        self._address = address

    @property
    def address(self) -> str:
        return self._address

    @property
    def is_loopback(self) -> bool:
        """True when connected over HTTP loopback to a live HIYELX StudioHost."""
        return isinstance(self._backend, _LoopbackHttpBackend)

    @classmethod
    async def connect(
        cls,
        address: str | Path | None = None,
        *,
        api_key: str | None = None,
        api_key_file: str | Path | None = None,
        timeout_s: float = 5.0,
    ) -> Machine:
        """Connect to a live loopback Studio Host URL or boot a local `robot.yaml` directly.

        When `address` is omitted, reads `"address"` from `api_key_file` (defaulting to
        `./api-key.json` if present) or `HIYELX_MACHINE_ADDRESS`.
        """
        resolved_address: str | Path | None = address
        resolved_key_file: str | Path | None = api_key_file

        if resolved_address is None:
            env_addr = os.environ.get("HIYELX_MACHINE_ADDRESS", "").strip()
            if resolved_key_file is None:
                default_key_path = Path("api-key.json")
                if await asyncio.to_thread(default_key_path.is_file):
                    resolved_key_file = default_key_path
            if resolved_key_file is not None:
                _, file_addr = await asyncio.to_thread(
                    _parse_api_key_file_details,
                    resolved_key_file,
                )
                if file_addr is not None:
                    resolved_address = file_addr
            if resolved_address is None and env_addr:
                resolved_address = env_addr
            if resolved_address is None:
                raise MachineConnectionError(
                    "No machine address provided. Pass a loopback URL ('http://127.0.0.1:<port>'), "
                    "a robot.yaml path, an api-key.json containing 'address', or set "
                    "HIYELX_MACHINE_ADDRESS."
                )

        if await asyncio.to_thread(_is_local_config_target, resolved_address):
            return await cls.from_config(resolved_address)

        if not isinstance(resolved_address, str):
            raise MachineConnectionError("Machine address must be a loopback URL or YAML path.")

        host, port, token = await asyncio.to_thread(
            _parse_loopback_target,
            resolved_address,
            api_key=api_key,
            api_key_file=resolved_key_file,
        )
        backend = _LoopbackHttpBackend(host, port, token, timeout_s=max(0.5, float(timeout_s)))
        await backend.ping()
        return cls(backend, address=backend.origin)

    @classmethod
    async def from_config(cls, config_path: str | Path) -> Machine:
        """Boot an in-process local HIYELX `RuntimeManager` directly from `robot.yaml`."""
        config, resolved_label = await asyncio.to_thread(_load_local_config_sync, config_path)
        registry = ComponentRegistry()
        register_mock_components(registry)
        register_sim_presets(registry)
        manager = RuntimeManager(config, registry)
        try:
            await manager.start()
        except Exception as exc:
            raise MachineConnectionError(
                f"Could not start local HIYELX runtime for {resolved_label}: {exc}"
            ) from exc
        return cls(_LocalRuntimeBackend(config, manager), address=resolved_label)

    def arm(self, name: str = "arm-1") -> ArmClient:
        """Return a typed client handle for an arm resource."""
        return ArmClient(self, name)

    def gripper(self, name: str = "gripper-1") -> GripperClient:
        """Return a typed client handle for a gripper resource."""
        return GripperClient(self, name)

    def camera(self, name: str = "camera-1") -> CameraClient:
        """Return a typed HAL-isolated client handle for a camera resource."""
        return CameraClient(self, name)

    def imu(self, name: str = "imu-1") -> ImuClient:
        """Return a typed HAL-isolated client handle for an IMU resource."""
        return ImuClient(self, name)

    def base(self, name: str = "mobile-base") -> BaseClient:
        """Return a typed HAL-isolated client handle for a mobile rover base."""
        return BaseClient(self, name)

    @property
    def motion(self) -> MotionClient:
        """Return the frame-aware Motion Planning client handle."""
        return MotionClient(self)

    @property
    def world(self) -> WorldClient:
        """Return the live 3D WorldState client handle (`set_box`, `attach_box`, `clear`)."""
        return WorldClient(self)

    @property
    def poses(self) -> PosesClient:
        """Return the 2-way 5-slot named pose library (`list`, `get`, `save`, `save_current`)."""
        return PosesClient(self)

    async def resources(self) -> list[str]:
        """List declared resource identifiers on this machine."""
        live = await self.state()
        return [item.id for item in live.resources]

    async def resource_details(self) -> tuple[MachineResourceInfo, ...]:
        """Return full resource metadata (id, model, category, frame parent)."""
        live = await self.state()
        return live.resources

    async def state(self) -> MachineLiveState:
        """Read current live state snapshot from the machine."""
        return await self._backend.fetch_state()

    async def safe_stop(self, *, reason: str | None = None) -> MachineLiveState:
        """Engage immediate best-effort safe-stop on the connected machine."""
        cmd: dict[str, object] = {"action": "safe_stop"}
        if reason is not None:
            cmd["reason"] = reason
        return await self.send_raw_command(cmd)

    async def clear_safe_stop(self) -> MachineLiveState:
        """Clear an engaged best-effort safe-stop state when operator-authorized."""
        return await self.send_raw_command({"action": "clear_safe_stop"})

    async def close(self) -> None:
        """Close the client handle (and safely shut down in-process local runtime if owned)."""
        await self._backend.close()

    async def send_raw_command(self, payload: Mapping[str, object]) -> MachineLiveState:
        """Send a validated command envelope to the connected machine backend."""
        return await self._backend.send_command(payload)

    async def send_raw_command_envelope(
        self,
        payload: Mapping[str, object],
    ) -> tuple[MachineLiveState, dict[str, object]]:
        """Send a command and return both decoded live state and auxiliary response fields."""
        return await self._backend.send_command_envelope(payload)

    async def __aenter__(self) -> Machine:
        return self

    async def __aexit__(
        self,
        _exc_type: type[BaseException] | None,
        _exc: BaseException | None,
        _tb: object,
    ) -> None:
        await self.close()


__all__ = [
    "ArmClient",
    "BaseClient",
    "BasePose2D",
    "CameraClient",
    "CameraFrame",
    "GripperClient",
    "ImuClient",
    "ImuReading",
    "Machine",
    "MachineClientError",
    "MachineCommandError",
    "MachineConnectionError",
    "MachineLiveState",
    "MachineResourceInfo",
    "MotionClient",
    "PosesClient",
    "SavedPoseSlot",
    "StreamedMotionReport",
    "WorldClient",
    "WorldObjectState",
]
