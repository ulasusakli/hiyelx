"""Model-agnostic remote policy HTTP/JSON client (LeRobot / ACT / SmolVLA / FLUX 3 Action).

Uses only Python's standard library (zero extra core dependencies), enforces HTTPS for
non-loopback endpoints by default, redacts bearer tokens, and returns strictly validated
``PolicyActionChunk`` payloads ready for ``HIYELX Shield``.
"""

from __future__ import annotations

import base64
import json
import urllib.error
import urllib.parse
import urllib.request
from collections.abc import Callable, Mapping
from dataclasses import dataclass, field
from math import isfinite
from typing import Literal, Protocol, cast

from hiyelx.policy.contracts import PolicyActionChunk, PolicyObservation
from hiyelx.policy.cortex import RemotePolicyError

RemotePolicyProtocolKind = Literal["lerobot_http", "vla_action", "hiyelx_json"]
RemoteActionMode = Literal["absolute", "delta"]
_LOOPBACK_HOSTS = frozenset({"127.0.0.1", "localhost", "::1"})


@dataclass(frozen=True, slots=True)
class RemotePolicyConfig:
    """Validated endpoint configuration for a remote policy server."""

    endpoint_url: str
    joint_names: tuple[str, ...]
    policy_id: str = "remote-policy"
    protocol: RemotePolicyProtocolKind = "lerobot_http"
    timeout_s: float = 1.0
    dt_s: float = 0.02
    camera_keys: tuple[str, ...] = ()
    action_mode: RemoteActionMode = "absolute"
    bearer_token: str | None = field(default=None, repr=False)
    allow_insecure_remote_http: bool = False

    def __post_init__(self) -> None:
        parsed = urllib.parse.urlparse(self.endpoint_url)
        if parsed.scheme not in ("http", "https") or not parsed.hostname:
            raise RemotePolicyError(
                f"remote policy endpoint_url must be a valid http(s) URL, got {self.endpoint_url!r}"
            )
        if (
            parsed.scheme == "http"
            and parsed.hostname.lower() not in _LOOPBACK_HOSTS
            and not self.allow_insecure_remote_http
        ):
            raise RemotePolicyError(
                f"plaintext HTTP to non-loopback host {parsed.hostname!r} is rejected; "
                "use https:// or set allow_insecure_remote_http=True explicitly"
            )
        if not self.joint_names:
            raise RemotePolicyError("joint_names must not be empty")
        if not self.policy_id.strip():
            raise RemotePolicyError("policy_id must not be blank")
        if not isfinite(self.timeout_s) or self.timeout_s <= 0.0:
            raise RemotePolicyError("timeout_s must be positive and finite")
        if not isfinite(self.dt_s) or self.dt_s <= 0.0:
            raise RemotePolicyError("dt_s must be positive and finite")
        if self.protocol not in ("lerobot_http", "vla_action", "hiyelx_json"):
            raise RemotePolicyError(f"unsupported remote policy protocol {self.protocol!r}")
        if self.action_mode not in ("absolute", "delta"):
            raise RemotePolicyError(f"unsupported action_mode {self.action_mode!r}")


class RemoteHttpTransport(Protocol):
    """Narrow blocking JSON POST transport seam for remote policy servers."""

    def post_json(
        self,
        url: str,
        payload: Mapping[str, object],
        headers: Mapping[str, str],
        timeout_s: float,
    ) -> tuple[int, bytes]: ...


class StdlibHttpTransport:
    """Zero-dependency ``urllib.request`` JSON POST transport."""

    def post_json(
        self,
        url: str,
        payload: Mapping[str, object],
        headers: Mapping[str, str],
        timeout_s: float,
    ) -> tuple[int, bytes]:
        body = json.dumps(payload).encode("utf-8")
        req_headers = {
            "Content-Type": "application/json",
            "Accept": "application/json",
            **headers,
        }
        request = urllib.request.Request(url, data=body, headers=req_headers, method="POST")
        try:
            with urllib.request.urlopen(request, timeout=timeout_s) as resp:
                status = int(getattr(resp, "status", 200))
                return (status, bytes(resp.read()))
        except urllib.error.HTTPError as exc:
            err_body = exc.read() if hasattr(exc, "read") else b""
            return (int(exc.code), bytes(err_body))
        except Exception as exc:
            raise RemotePolicyError(f"remote policy request failed: {exc}") from exc


FakeHttpHandler = Callable[[Mapping[str, object], Mapping[str, str]], tuple[int, bytes]]


def _empty_payload_list() -> list[dict[str, object]]:
    return []


def _empty_headers_list() -> list[dict[str, str]]:
    return []


@dataclass
class FakeRemoteHttpTransport:
    """In-memory HTTP transport fake for deterministic CI testing."""

    handler: FakeHttpHandler
    requests_seen: list[dict[str, object]] = field(default_factory=_empty_payload_list)
    headers_seen: list[dict[str, str]] = field(default_factory=_empty_headers_list)

    def post_json(
        self,
        url: str,
        payload: Mapping[str, object],
        headers: Mapping[str, str],
        timeout_s: float,
    ) -> tuple[int, bytes]:
        _ = (url, timeout_s)
        self.requests_seen.append(dict(payload))
        self.headers_seen.append(dict(headers))
        return self.handler(payload, headers)


def _encode_observation_payload(
    observation: PolicyObservation,
    config: RemotePolicyConfig,
    aligned_q: tuple[float, ...],
    aligned_v: tuple[float, ...],
    aligned_tau: tuple[float, ...],
) -> dict[str, object]:
    cam_map = observation.camera_frame_map
    selected_cams = config.camera_keys if config.camera_keys else tuple(sorted(cam_map.keys()))
    encoded_images: dict[str, object] = {}
    for key in selected_cams:
        frame = cam_map.get(key)
        if frame is None:
            raise RemotePolicyError(f"missing required camera frame {key!r} for remote policy")
        img_entry: dict[str, object] = {
            "width": frame.width,
            "height": frame.height,
            "pixel_format": frame.pixel_format,
            "frame_id": frame.frame_id,
            "timestamp_monotonic_s": frame.timestamp_monotonic_s,
            "data_b64": base64.b64encode(frame.data).decode("ascii"),
        }
        if frame.depth_data is not None and frame.depth_format is not None:
            img_entry["depth_format"] = frame.depth_format
            img_entry["depth_b64"] = base64.b64encode(frame.depth_data).decode("ascii")
        encoded_images[key] = img_entry

    if config.protocol == "lerobot_http":
        payload: dict[str, object] = {
            "observation.state": list(aligned_q),
            "observation.velocity": list(aligned_v),
            "observation.effort": list(aligned_tau),
            "joint_names": list(config.joint_names),
            "task": observation.task_instruction,
            "timestamp_s": observation.timestamp_s,
        }
        if encoded_images:
            payload["observation.images"] = encoded_images
        return payload

    if config.protocol == "vla_action":
        return {
            "instruction": observation.task_instruction,
            "proprioception": {
                "joint_names": list(config.joint_names),
                "positions_rad": list(aligned_q),
                "velocities_rad_s": list(aligned_v),
                "torques_nm": list(aligned_tau),
                "wrist_ft_force_n": list(observation.wrist_ft_force_n),
                "wrist_ft_torque_nm": list(observation.wrist_ft_torque_nm),
            },
            "images": encoded_images,
            "timestamp_s": observation.timestamp_s,
        }

    # hiyelx_json
    base = observation.to_dict()
    if encoded_images:
        base["images"] = encoded_images
    return base


def _parse_action_rows(raw_actions: object, expected_joints: int) -> tuple[tuple[float, ...], ...]:
    if not isinstance(raw_actions, list) or not raw_actions:
        raise RemotePolicyError("remote policy response returned an empty action payload")
    items = cast(list[object], raw_actions)
    first = items[0]
    if isinstance(first, (int, float)) and not isinstance(first, bool):
        row = tuple(float(cast(int | float, v)) for v in items)
        if len(row) != expected_joints:
            raise RemotePolicyError(
                f"remote action width {len(row)} != expected {expected_joints}"
            )
        return (row,)

    rows: list[tuple[float, ...]] = []
    for idx, entry in enumerate(items):
        if not isinstance(entry, list):
            raise RemotePolicyError(f"remote action step {idx} is not a list")
        vals = cast(list[object], entry)
        if len(vals) != expected_joints:
            raise RemotePolicyError(
                f"remote action step {idx} width {len(vals)} != expected {expected_joints}"
            )
        parsed_step: list[float] = []
        for v in vals:
            if isinstance(v, bool) or not isinstance(v, (int, float)):
                raise RemotePolicyError(f"remote action step {idx} contains non-numeric value")
            parsed_step.append(float(v))
        rows.append(tuple(parsed_step))
    return tuple(rows)


class RemotePolicyClient:
    """``PolicyProtocol`` client for ``lerobot-policy-server``, ACT, SmolVLA, & FLUX 3 Action."""

    def __init__(
        self,
        config: RemotePolicyConfig,
        transport: RemoteHttpTransport | None = None,
    ) -> None:
        self._config = config
        self._transport: RemoteHttpTransport = transport or StdlibHttpTransport()
        self._step_counter = 0

    @property
    def policy_id(self) -> str:
        return self._config.policy_id

    @property
    def config(self) -> RemotePolicyConfig:
        return self._config

    def predict(self, observation: PolicyObservation) -> PolicyActionChunk:
        """Send synchronized proprioception + images and decode a ``PolicyActionChunk``."""
        pos_map = dict(zip(observation.joint_names, observation.joint_positions_rad, strict=True))
        vel_map = dict(
            zip(observation.joint_names, observation.joint_velocities_rad_s, strict=True)
        )
        trq_map = dict(zip(observation.joint_names, observation.joint_torques_nm, strict=True))
        try:
            aligned_q = tuple(float(pos_map[name]) for name in self._config.joint_names)
            aligned_v = tuple(float(vel_map[name]) for name in self._config.joint_names)
            aligned_tau = tuple(float(trq_map[name]) for name in self._config.joint_names)
        except KeyError as exc:
            raise RemotePolicyError(
                f"observation missing joint {exc.args[0]!r} required by remote policy"
            ) from exc

        payload = _encode_observation_payload(
            observation, self._config, aligned_q, aligned_v, aligned_tau
        )
        headers: dict[str, str] = {}
        if self._config.bearer_token is not None:
            headers["Authorization"] = f"Bearer {self._config.bearer_token}"

        status, raw_body = self._transport.post_json(
            self._config.endpoint_url,
            payload,
            headers,
            self._config.timeout_s,
        )
        if not 200 <= status < 300:
            raise RemotePolicyError(f"remote policy server returned HTTP {status}")

        try:
            parsed_obj: object = json.loads(raw_body.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            raise RemotePolicyError("remote policy response is not valid JSON") from exc

        if not isinstance(parsed_obj, dict):
            raise RemotePolicyError("remote policy JSON response must be an object")
        doc = cast(dict[str, object], parsed_obj)

        raw_actions = doc.get("actions", doc.get("action_chunk", doc.get("action")))
        rows = _parse_action_rows(raw_actions, len(self._config.joint_names))

        resp_names_obj = doc.get("joint_names")
        if resp_names_obj is not None:
            if not isinstance(resp_names_obj, list):
                raise RemotePolicyError("remote policy response joint_names must be a list")
            resp_names = tuple(str(x) for x in cast(list[object], resp_names_obj))
            if resp_names != self._config.joint_names:
                raise RemotePolicyError(
                    f"remote policy joint_names {resp_names} != expected "
                    f"{self._config.joint_names}"
                )

        dt_s = self._config.dt_s
        resp_dt = doc.get("dt_s")
        if isinstance(resp_dt, (int, float)) and not isinstance(resp_dt, bool):
            dt_val = float(resp_dt)
            if not isfinite(dt_val) or dt_val <= 0.0:
                raise RemotePolicyError(f"remote policy returned invalid dt_s={dt_val}")
            dt_s = dt_val

        if self._config.action_mode == "delta":
            actions = tuple(
                tuple(aligned_q[j] + step[j] for j in range(len(aligned_q)))
                for step in rows
            )
        else:
            actions = rows

        step_idx = self._step_counter
        self._step_counter += 1
        return PolicyActionChunk(
            joint_names=self._config.joint_names,
            actions_rad=actions,
            dt_s=dt_s,
            policy_id=self._config.policy_id,
            step_index=step_idx,
            timestamp_s=observation.timestamp_s,
        )
