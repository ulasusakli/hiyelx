"""Local ONNX policy inference adapter (``hiyelx[onnx]``) behind ``PolicyProtocol``.

All ``onnxruntime`` and ``numpy`` imports stay strictly isolated inside
``OnnxRuntimeInferenceSession`` so zero ML runtime types leak into HIYELX upper APIs.
"""

from __future__ import annotations

from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, field
from math import isfinite
from pathlib import Path
from typing import Any, Literal, Protocol, cast

from hiyelx.components.camera import CameraFrame
from hiyelx.policy.contracts import PolicyActionChunk, PolicyObservation
from hiyelx.policy.cortex import OnnxPolicyError

ActionMode = Literal["absolute", "delta"]
_BPP_MAP: dict[str, int] = {"rgb8": 3, "bgr8": 3, "gray8": 1}


@dataclass(frozen=True, slots=True)
class OnnxPolicyConfig:
    """Strict configuration for local ONNX Runtime policy inference."""

    model_path: str | Path
    joint_names: tuple[str, ...]
    policy_id: str = "onnx-policy"
    dt_s: float = 0.02
    providers: tuple[str, ...] = ("CPUExecutionProvider",)
    state_input_name: str = "observation.state"
    include_velocity_in_state: bool = False
    image_input_names: tuple[tuple[str, str], ...] = ()
    output_name: str | None = None
    action_mode: ActionMode = "absolute"

    def __post_init__(self) -> None:
        if not str(self.model_path).strip():
            raise OnnxPolicyError("model_path must not be blank")
        if not self.joint_names:
            raise OnnxPolicyError("joint_names must not be empty")
        if not self.policy_id.strip():
            raise OnnxPolicyError("policy_id must not be blank")
        if not isfinite(self.dt_s) or self.dt_s <= 0.0:
            raise OnnxPolicyError("dt_s must be positive and finite")
        if not self.providers:
            raise OnnxPolicyError("providers must contain at least one execution provider")
        if self.action_mode not in ("absolute", "delta"):
            raise OnnxPolicyError(f"unsupported action_mode {self.action_mode!r}")


class OnnxInferenceSession(Protocol):
    """Narrow blocking inference seam keeping ``onnxruntime`` behind the HAL boundary."""

    def run_inference(
        self,
        state_vector: tuple[float, ...],
        camera_frames: Mapping[str, CameraFrame],
        config: OnnxPolicyConfig,
    ) -> Sequence[Sequence[float]]: ...


class _OrtNodeArg(Protocol):
    name: str


class _OrtInferenceSession(Protocol):
    def get_inputs(self) -> Sequence[_OrtNodeArg]: ...

    def get_outputs(self) -> Sequence[_OrtNodeArg]: ...

    def run(
        self,
        output_names: Sequence[str] | None,
        input_feed: Mapping[str, Any],
    ) -> Sequence[Any]: ...


class _OrtModule(Protocol):
    def InferenceSession(
        self,
        path_or_bytes: str,
        *,
        providers: Sequence[str],
    ) -> _OrtInferenceSession: ...


def _load_onnxruntime() -> tuple[_OrtModule, Any]:
    try:
        import onnxruntime  # pyright: ignore[reportMissingImports]
    except ModuleNotFoundError as exc:
        raise ImportError(
            "Local ONNX policy inference requires the optional 'hiyelx[onnx]' extra "
            "(install with: uv add 'hiyelx[onnx]' or pip install 'hiyelx[onnx]')."
        ) from exc
    try:
        import numpy  # pyright: ignore[reportMissingImports]
    except ModuleNotFoundError as exc:
        raise ImportError(
            "Local ONNX policy inference requires numpy (installed with 'hiyelx[onnx]')."
        ) from exc
    return (cast(_OrtModule, cast(object, onnxruntime)), numpy)


def _normalize_raw_actions(raw: Any, expected_joints: int) -> tuple[tuple[float, ...], ...]:
    """Normalize 1D ``(D,)``, 2D ``(T, D)``, or 3D ``(1, T, D)`` outputs into ``(T, D)`` floats."""
    data: Any = raw.tolist() if hasattr(raw, "tolist") else raw
    if not isinstance(data, (list, tuple)) or not data:
        raise OnnxPolicyError("ONNX model returned an empty action tensor")
    items = cast(Sequence[object], data)
    first = items[0]
    if isinstance(first, (int, float)) and not isinstance(first, bool):
        row = tuple(float(cast(int | float, v)) for v in items)
        if len(row) != expected_joints:
            raise OnnxPolicyError(
                f"ONNX 1D output width {len(row)} != expected {expected_joints}"
            )
        return (row,)
    if isinstance(first, (list, tuple)):
        first_seq = cast(Sequence[object], first)
        if not first_seq:
            raise OnnxPolicyError("ONNX model returned an empty 2D action tensor")
        if isinstance(first_seq[0], (list, tuple)):
            # 3D batched (B, T, D) -> require B == 1 and unwrap batch dimension
            if len(items) != 1:
                raise OnnxPolicyError(
                    f"ONNX 3D action output expected batch size 1, got {len(items)}"
                )
            rows_raw = first_seq
        else:
            rows_raw = items
        rows: list[tuple[float, ...]] = []
        for step_idx, raw_step in enumerate(rows_raw):
            if not isinstance(raw_step, (list, tuple)):
                raise OnnxPolicyError(f"ONNX action step {step_idx} is not a sequence")
            vals = cast(Sequence[object], raw_step)
            if len(vals) != expected_joints:
                raise OnnxPolicyError(
                    f"ONNX action step {step_idx} width {len(vals)} != expected {expected_joints}"
                )
            parsed_row: list[float] = []
            for v in vals:
                if isinstance(v, bool) or not isinstance(v, (int, float)):
                    raise OnnxPolicyError(f"ONNX action step {step_idx} contains non-numeric entry")
                parsed_row.append(float(v))
            rows.append(tuple(parsed_row))
        return tuple(rows)
    raise OnnxPolicyError("ONNX model returned an unsupported action tensor rank")


class OnnxRuntimeInferenceSession:
    """Concrete ``onnxruntime.InferenceSession`` wrapper; lazily loads SDK on first init/run."""

    def __init__(self, config: OnnxPolicyConfig) -> None:
        self._config = config
        self._session: _OrtInferenceSession | None = None
        self._np: Any | None = None
        self._output_name: str | None = config.output_name

    def _ensure_loaded(self) -> tuple[_OrtInferenceSession, Any, str]:
        if self._session is not None and self._np is not None and self._output_name is not None:
            return (self._session, self._np, self._output_name)
        ort, np = _load_onnxruntime()
        model_path = Path(self._config.model_path)
        if not model_path.is_file():
            raise OnnxPolicyError(f"ONNX model file not found: {model_path}")
        try:
            session = ort.InferenceSession(
                str(model_path),
                providers=list(self._config.providers),
            )
        except Exception as exc:
            raise OnnxPolicyError(f"failed to initialize ONNX session: {exc}") from exc

        outputs = session.get_outputs()
        if not outputs:
            raise OnnxPolicyError("ONNX model declares zero outputs")
        out_name = self._config.output_name or outputs[0].name
        self._session = session
        self._np = np
        self._output_name = out_name
        return (session, np, out_name)

    def run_inference(
        self,
        state_vector: tuple[float, ...],
        camera_frames: Mapping[str, CameraFrame],
        config: OnnxPolicyConfig,
    ) -> Sequence[Sequence[float]]:
        session, np, out_name = self._ensure_loaded()
        feed: dict[str, Any] = {
            config.state_input_name: np.asarray([state_vector], dtype=np.float32),
        }
        for cam_key, tensor_name in config.image_input_names:
            frame = camera_frames.get(cam_key)
            if frame is None:
                raise OnnxPolicyError(
                    f"ONNX policy requires camera frame {cam_key!r} for input {tensor_name!r}"
                )
            channels = _BPP_MAP.get(frame.pixel_format)
            if channels is None:
                raise OnnxPolicyError(
                    f"unsupported camera pixel_format {frame.pixel_format!r} for ONNX input"
                )
            raw_u8 = np.frombuffer(frame.data, dtype=np.uint8)
            if channels == 1:
                chw = raw_u8.reshape(1, 1, frame.height, frame.width).astype(np.float32) / 255.0
            else:
                hwc = raw_u8.reshape(frame.height, frame.width, channels)
                chw = (
                    np.transpose(hwc, (2, 0, 1))[np.newaxis, ...].astype(np.float32) / 255.0
                )
            feed[tensor_name] = np.ascontiguousarray(chw, dtype=np.float32)

        try:
            outputs = session.run([out_name], feed)
        except Exception as exc:
            raise OnnxPolicyError(f"ONNX inference failed: {exc}") from exc
        if not outputs:
            raise OnnxPolicyError("ONNX session returned no output tensors")
        return _normalize_raw_actions(outputs[0], len(config.joint_names))


FakeOnnxPredictFn = Callable[
    [tuple[float, ...], Mapping[str, CameraFrame]],
    Sequence[Sequence[float]],
]


def _empty_cam_keys_list() -> list[tuple[str, ...]]:
    return []


@dataclass
class FakeOnnxInferenceSession:
    """Zero-dependency deterministic ONNX session fake for CI and Cortex testing."""

    predict_fn: FakeOnnxPredictFn | None = None
    delta_step_rad: float = 0.004
    chunk_horizon: int = 4
    require_cameras: tuple[str, ...] = ()
    fail_on_call: int | None = None
    calls: int = 0
    seen_camera_keys: list[tuple[str, ...]] = field(default_factory=_empty_cam_keys_list)

    def run_inference(
        self,
        state_vector: tuple[float, ...],
        camera_frames: Mapping[str, CameraFrame],
        config: OnnxPolicyConfig,
    ) -> Sequence[Sequence[float]]:
        call_idx = self.calls
        self.calls += 1
        self.seen_camera_keys.append(tuple(sorted(camera_frames.keys())))
        if self.fail_on_call is not None and call_idx >= self.fail_on_call:
            raise OnnxPolicyError(f"simulated ONNX inference failure on call {call_idx}")
        for req_cam in self.require_cameras:
            if req_cam not in camera_frames:
                raise OnnxPolicyError(f"missing required camera frame {req_cam!r}")
        if self.predict_fn is not None:
            return self.predict_fn(state_vector, camera_frames)
        n_joints = len(config.joint_names)
        base_q = state_vector[:n_joints]
        if config.action_mode == "delta":
            return tuple(
                tuple(
                    self.delta_step_rad * (h + 1) if j % 2 == 0 else -self.delta_step_rad * 0.5
                    for j in range(n_joints)
                )
                for h in range(self.chunk_horizon)
            )
        return tuple(
            tuple(
                base_q[j] + (self.delta_step_rad if j % 2 == 0 else -self.delta_step_rad * 0.5)
                * (h + 1)
                for j in range(n_joints)
            )
            for h in range(self.chunk_horizon)
        )


class OnnxPolicyAdapter:
    """Vendor-neutral ``PolicyProtocol`` backed by local ONNX Runtime (`hiyelx[onnx]`)."""

    def __init__(
        self,
        config: OnnxPolicyConfig,
        session: OnnxInferenceSession | None = None,
    ) -> None:
        self._config = config
        self._session: OnnxInferenceSession = session or OnnxRuntimeInferenceSession(config)
        self._step_counter = 0

    @property
    def policy_id(self) -> str:
        return self._config.policy_id

    @property
    def config(self) -> OnnxPolicyConfig:
        return self._config

    def predict(self, observation: PolicyObservation) -> PolicyActionChunk:
        """Align observation, run local ONNX inference, and emit a SI ``PolicyActionChunk``."""
        obs_by_name = dict(
            zip(observation.joint_names, observation.joint_positions_rad, strict=True)
        )
        vel_by_name = dict(
            zip(observation.joint_names, observation.joint_velocities_rad_s, strict=True)
        )
        try:
            aligned_q = tuple(float(obs_by_name[name]) for name in self._config.joint_names)
            aligned_v = tuple(float(vel_by_name[name]) for name in self._config.joint_names)
        except KeyError as exc:
            raise OnnxPolicyError(
                f"observation missing joint {exc.args[0]!r} required by ONNX policy"
            ) from exc

        state_vec = aligned_q + aligned_v if self._config.include_velocity_in_state else aligned_q
        raw_steps = self._session.run_inference(
            state_vec,
            observation.camera_frame_map,
            self._config,
        )
        normalized = _normalize_raw_actions(raw_steps, len(self._config.joint_names))

        if self._config.action_mode == "delta":
            actions = tuple(
                tuple(aligned_q[j] + step[j] for j in range(len(aligned_q)))
                for step in normalized
            )
        else:
            actions = normalized

        step_idx = self._step_counter
        self._step_counter += 1
        return PolicyActionChunk(
            joint_names=self._config.joint_names,
            actions_rad=actions,
            dt_s=self._config.dt_s,
            policy_id=self._config.policy_id,
            step_index=step_idx,
            timestamp_s=observation.timestamp_s,
        )
