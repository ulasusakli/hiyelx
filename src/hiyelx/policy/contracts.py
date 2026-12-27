"""Typed, immutable public contracts for HIYELX Physical-AI PolicyShield & Runtime."""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from math import isfinite
from types import MappingProxyType
from typing import TYPE_CHECKING, Literal, Protocol

if TYPE_CHECKING:
    from hiyelx.components.camera import CameraFrame

ShieldVerdictKind = Literal["allow", "clipped", "safe_stop"]

ShieldViolationCode = Literal[
    "chunk_empty",
    "joint_mismatch",
    "nan_or_inf",
    "joint_limit",
    "velocity_limit",
    "acceleration_limit",
    "torque_limit",
    "workspace_bounds",
    "collision_clearance",
    "singularity",
    "consecutive_clip_limit",
]

PolicyStressScenario = Literal[
    "nominal",
    "limit_clip",
    "collision_block",
    "torque_spike",
    "nan_attack",
]


@dataclass(frozen=True, slots=True)
class PolicyObservation:
    """One synchronized 50 Hz proprioception + F/T observation supplied to a policy."""

    timestamp_s: float
    joint_names: tuple[str, ...]
    joint_positions_rad: tuple[float, ...]
    joint_velocities_rad_s: tuple[float, ...]
    joint_torques_nm: tuple[float, ...]
    wrist_ft_force_n: tuple[float, float, float] = (0.0, 0.0, 0.0)
    wrist_ft_torque_nm: tuple[float, float, float] = (0.0, 0.0, 0.0)
    contact_count: int = 0
    max_contact_force_n: float = 0.0
    task_instruction: str = ""
    camera_frames: tuple[tuple[str, CameraFrame], ...] = ()

    @property
    def camera_frame_map(self) -> Mapping[str, CameraFrame]:
        """Return read-only mapping of synchronized HAL v2 ``CameraFrame`` payloads."""
        return MappingProxyType(dict(self.camera_frames))

    def to_dict(self) -> dict[str, object]:
        out: dict[str, object] = {
            "timestamp_s": self.timestamp_s,
            "joint_names": list(self.joint_names),
            "joint_positions_rad": list(self.joint_positions_rad),
            "joint_velocities_rad_s": list(self.joint_velocities_rad_s),
            "joint_torques_nm": list(self.joint_torques_nm),
            "wrist_ft_force_n": list(self.wrist_ft_force_n),
            "wrist_ft_torque_nm": list(self.wrist_ft_torque_nm),
            "contact_count": self.contact_count,
            "max_contact_force_n": self.max_contact_force_n,
            "task_instruction": self.task_instruction,
        }
        if self.camera_frames:
            out["camera_frames"] = {
                name: {
                    "width": frame.width,
                    "height": frame.height,
                    "pixel_format": frame.pixel_format,
                    "frame_id": frame.frame_id,
                    "timestamp_monotonic_s": frame.timestamp_monotonic_s,
                    "has_depth": frame.depth_data is not None,
                }
                for name, frame in self.camera_frames
            }
        return out


@dataclass(frozen=True, slots=True)
class PolicyActionChunk:
    """Action chunk proposed by an external VLA / Diffusion / ACT / ONNX policy."""

    joint_names: tuple[str, ...]
    actions_rad: tuple[tuple[float, ...], ...]
    dt_s: float = 0.02
    policy_id: str = "external-policy"
    step_index: int = 0
    timestamp_s: float = 0.0

    def to_dict(self) -> dict[str, object]:
        return {
            "joint_names": list(self.joint_names),
            "actions_rad": [list(step) for step in self.actions_rad],
            "dt_s": self.dt_s,
            "policy_id": self.policy_id,
            "step_index": self.step_index,
            "timestamp_s": self.timestamp_s,
        }


@dataclass(frozen=True, slots=True)
class ShieldViolation:
    """Single deterministic safety violation recorded by ``PolicyShield``."""

    code: ShieldViolationCode
    joint_name: str | None
    measured: float
    limit: float
    message: str

    def to_dict(self) -> dict[str, object]:
        return {
            "code": self.code,
            "joint_name": self.joint_name,
            "measured": self.measured if isfinite(self.measured) else None,
            "limit": self.limit if isfinite(self.limit) else None,
            "message": self.message,
        }


@dataclass(frozen=True, slots=True)
class PolicyShieldConfig:
    """Best-effort engineering baseline bounds enforced before actuator dispatch.

    Note: HIYELX ``PolicyShield`` is a deterministic software engineering baseline
    and does not represent certified functional safety (e.g. ISO 13849 / IEC 61508).
    """

    max_velocity_scale: float = 1.0
    max_acceleration_rad_s2: float = 40.0
    max_torque_ratio: float = 0.95
    min_clearance_m: float = 0.02
    min_manipulability: float = 1e-4
    workspace_z_min_m: float = -0.02
    max_joint_step_rad: float = 0.35
    clip_soft_violations: bool = True
    max_consecutive_clips: int = 10

    def __post_init__(self) -> None:
        if not isfinite(self.max_velocity_scale) or self.max_velocity_scale <= 0.0:
            raise ValueError("max_velocity_scale must be positive and finite")
        if not isfinite(self.max_acceleration_rad_s2) or self.max_acceleration_rad_s2 <= 0.0:
            raise ValueError("max_acceleration_rad_s2 must be positive and finite")
        if not isfinite(self.max_torque_ratio) or self.max_torque_ratio <= 0.0:
            raise ValueError("max_torque_ratio must be positive and finite")
        if not isfinite(self.min_clearance_m) or self.min_clearance_m < 0.0:
            raise ValueError("min_clearance_m must be non-negative and finite")
        if not isfinite(self.min_manipulability) or self.min_manipulability < 0.0:
            raise ValueError("min_manipulability must be non-negative and finite")
        if not isfinite(self.workspace_z_min_m):
            raise ValueError("workspace_z_min_m must be finite")
        if not isfinite(self.max_joint_step_rad) or self.max_joint_step_rad <= 0.0:
            raise ValueError("max_joint_step_rad must be positive and finite")
        if self.max_consecutive_clips < 1:
            raise ValueError("max_consecutive_clips must be >= 1")


@dataclass(frozen=True, slots=True)
class ShieldEvaluation:
    """Auditable outcome of evaluating one ``PolicyActionChunk`` through ``PolicyShield``."""

    verdict: ShieldVerdictKind
    safe_action_rad: tuple[float, ...] | None
    safe_chunk_rad: tuple[tuple[float, ...], ...]
    clipped_joints: tuple[str, ...]
    violations: tuple[ShieldViolation, ...]
    min_clearance_m: float
    manipulability: float
    peak_torque_ratio: float
    latency_ms: float
    consecutive_clips: int = 0
    policy_id: str = "external-policy"

    @property
    def passed(self) -> bool:
        return self.verdict != "safe_stop"

    @property
    def verdict_code(self) -> int:
        if self.verdict == "allow":
            return 0
        if self.verdict == "clipped":
            return 1
        return 2

    def to_dict(self) -> dict[str, object]:
        return {
            "verdict": self.verdict,
            "verdict_code": self.verdict_code,
            "passed": self.passed,
            "policy_id": self.policy_id,
            "safe_action_rad": list(self.safe_action_rad) if self.safe_action_rad else None,
            "safe_chunk_steps": len(self.safe_chunk_rad),
            "clipped_joints": list(self.clipped_joints),
            "violations": [v.to_dict() for v in self.violations],
            "min_clearance_m": round(self.min_clearance_m, 5),
            "manipulability": round(self.manipulability, 6),
            "peak_torque_ratio": round(self.peak_torque_ratio, 4),
            "latency_ms": round(self.latency_ms, 3),
            "consecutive_clips": self.consecutive_clips,
        }


class PolicyProtocol(Protocol):
    """Vendor-neutral protocol implemented by local ONNX, PyTorch, VLA, or mock policies."""

    @property
    def policy_id(self) -> str: ...

    def predict(self, observation: PolicyObservation) -> PolicyActionChunk: ...
