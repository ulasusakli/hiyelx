"""HIYELX Cortex — Temporal ensembling, observation timestamp sync, and closed-loop runner.

Couples any ``PolicyProtocol`` (local ONNX, remote LeRobot/ACT/SmolVLA/FLUX-3 server, or
Python policy) with HAL v2 ``Camera`` sensors (``ForgeCamera`` or physical ``OpenCvCamera``),
``HIYELX Shield`` (``PolicyShield`` + optional ``CommandArbitrator``), and ``LeRobot v2.1``
episode recording at 50 Hz.
"""

from __future__ import annotations

import asyncio
import time
from collections import deque
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from math import exp, isfinite
from time import perf_counter
from typing import TYPE_CHECKING

from hiyelx.components.camera import Camera, CameraFrame
from hiyelx.policy.contracts import (
    PolicyActionChunk,
    PolicyObservation,
    PolicyProtocol,
    ShieldEvaluation,
    ShieldViolation,
)
from hiyelx.policy.shield import (
    PolicyRolloutReport,
    PolicyRolloutStep,
    PolicyShield,
    observation_from_simulation_state,
)
from hiyelx.simulation.backend import (
    SimulationBackend,
    SimulationCommand,
    SimulationFaultTriggeredError,
)

if TYPE_CHECKING:
    from hiyelx.policy.lerobot import LeRobotDatasetRecorder
    from hiyelx.runtime.arbitrator import CommandArbitrator, ControlLease


class CortexError(Exception):
    """Base error for HIYELX Cortex policy execution."""


class ObservationSyncError(CortexError):
    """Raised when camera frames exceed configured timestamp skew or fail capture."""


class PolicyAdapterError(CortexError):
    """Base error for model-agnostic policy inference adapters (ONNX / Remote)."""


class OnnxPolicyError(PolicyAdapterError):
    """Raised when local ONNX inference or tensor shape validation fails."""


class RemotePolicyError(PolicyAdapterError):
    """Raised when a remote VLA / LeRobot policy server fails, times out, or returns bad data."""


@dataclass(frozen=True, slots=True)
class ObservationSyncConfig:
    """Timestamp synchronization bounds between proprioception and HAL v2 cameras."""

    max_camera_skew_ms: float = 100.0
    capture_parallel: bool = True

    def __post_init__(self) -> None:
        if not isfinite(self.max_camera_skew_ms) or self.max_camera_skew_ms <= 0.0:
            raise CortexError("max_camera_skew_ms must be positive and finite")


@dataclass(frozen=True, slots=True)
class TemporalEnsemblingConfig:
    """Configuration for exponential temporal ensembling over multi-step action chunks.

    When ``enabled=True``, overlapping chunk predictions for tick ``t`` are combined with
    exponential weights ``w_i = exp(-decay_k * age_i)`` (ACT-style temporal aggregation).
    ``query_stride`` controls how often the policy is queried (1 = every control tick).
    """

    enabled: bool = True
    decay_k: float = 0.01
    query_stride: int = 1
    max_history_chunks: int = 64

    def __post_init__(self) -> None:
        if not isfinite(self.decay_k) or self.decay_k < 0.0:
            raise CortexError("temporal ensembling decay_k must be finite and >= 0.0")
        if self.query_stride < 1:
            raise CortexError("temporal ensembling query_stride must be >= 1")
        if self.max_history_chunks < 1:
            raise CortexError("temporal ensembling max_history_chunks must be >= 1")


@dataclass(frozen=True, slots=True)
class _BufferedChunk:
    start_step: int
    chunk: PolicyActionChunk


class TemporalEnsembler:
    """Bounded ACT-style exponential temporal ensembler preserving NaN fail-closed safety."""

    def __init__(self, config: TemporalEnsemblingConfig | None = None) -> None:
        self._config = config or TemporalEnsemblingConfig()
        self._history: deque[_BufferedChunk] = deque(maxlen=self._config.max_history_chunks)
        self._joint_names: tuple[str, ...] | None = None
        self._dt_s: float = 0.02
        self._policy_id: str = "external-policy"

    @property
    def config(self) -> TemporalEnsemblingConfig:
        return self._config

    @property
    def buffered_chunk_count(self) -> int:
        return len(self._history)

    def reset(self) -> None:
        """Clear buffered chunks between episodes."""
        self._history.clear()
        self._joint_names = None

    def should_query(self, step_index: int) -> bool:
        """Return True if the policy should be queried on ``step_index``."""
        if step_index < 0:
            raise CortexError("step_index must be >= 0")
        if not self._history:
            return True
        if not self._has_prediction_for(step_index):
            return True
        return step_index % self._config.query_stride == 0

    def push_chunk(self, step_index: int, chunk: PolicyActionChunk) -> None:
        """Register one newly predicted ``PolicyActionChunk`` anchored at ``step_index``."""
        if step_index < 0:
            raise CortexError("step_index must be >= 0")
        if not chunk.actions_rad:
            raise CortexError("cannot push empty PolicyActionChunk into TemporalEnsembler")
        if self._joint_names is None:
            self._joint_names = chunk.joint_names
        elif chunk.joint_names != self._joint_names:
            raise CortexError(
                f"chunk joint_names {chunk.joint_names} do not match ensembler "
                f"joint_names {self._joint_names}"
            )
        self._dt_s = chunk.dt_s
        self._policy_id = chunk.policy_id
        self._history.append(_BufferedChunk(start_step=step_index, chunk=chunk))

    def resolve_chunk(self, step_index: int) -> PolicyActionChunk:
        """Return a 1-step ensembled ``PolicyActionChunk`` ready for ``PolicyShield``."""
        action = self.resolve_action(step_index)
        assert self._joint_names is not None
        return PolicyActionChunk(
            joint_names=self._joint_names,
            actions_rad=(action,),
            dt_s=self._dt_s,
            policy_id=self._policy_id,
            step_index=step_index,
            timestamp_s=round(step_index * self._dt_s, 6),
        )

    def resolve_action(self, step_index: int) -> tuple[float, ...]:
        """Compute the blended SI joint action for ``step_index`` across overlapping chunks.

        Safety invariant: if any overlapping prediction contains non-finite values
        (``NaN`` / ``Inf``), the non-finite value propagates verbatim so ``PolicyShield``
        always catches it and triggers fail-closed ``safe_stop()``.
        """
        candidates: list[tuple[int, tuple[float, ...]]] = []
        for entry in self._history:
            offset = step_index - entry.start_step
            if 0 <= offset < len(entry.chunk.actions_rad):
                candidates.append((offset, entry.chunk.actions_rad[offset]))

        if not candidates:
            raise CortexError(f"no buffered action available for step_index={step_index}")

        if not self._config.enabled or len(candidates) == 1:
            return candidates[-1][1]

        # Preserve any non-finite fault verbatim for fail-closed PolicyShield detection
        for _, vec in candidates:
            if any(not isfinite(v) for v in vec):
                return vec

        n_dims = len(candidates[-1][1])
        accum = [0.0] * n_dims
        weight_sum = 0.0
        # Newer chunks have smaller offset (more recent observation) -> larger weight
        for offset, vec in candidates:
            if len(vec) != n_dims:
                raise CortexError("inconsistent action vector width in TemporalEnsembler")
            weight = exp(-self._config.decay_k * float(offset))
            weight_sum += weight
            for j in range(n_dims):
                accum[j] += weight * vec[j]

        return tuple(v / weight_sum for v in accum)

    def _has_prediction_for(self, step_index: int) -> bool:
        return any(
            0 <= (step_index - entry.start_step) < len(entry.chunk.actions_rad)
            for entry in self._history
        )


async def capture_synchronized_cameras(
    cameras: Mapping[str, Camera],
    *,
    sync_config: ObservationSyncConfig | None = None,
) -> tuple[tuple[tuple[str, CameraFrame], ...], float]:
    """Capture one synchronized frame from each HAL v2 ``Camera`` and measure skew (ms)."""
    if not cameras:
        return ((), 0.0)
    cfg = sync_config or ObservationSyncConfig()
    ordered_names = tuple(sorted(cameras.keys()))
    anchor_s = time.monotonic()

    if cfg.capture_parallel and len(ordered_names) > 1:
        results = await asyncio.gather(*(cameras[name].capture_frame() for name in ordered_names))
        frames = tuple(zip(ordered_names, results, strict=True))
    else:
        collected: list[tuple[str, CameraFrame]] = []
        for name in ordered_names:
            collected.append((name, await cameras[name].capture_frame()))
        frames = tuple(collected)

    timestamps = [frame.timestamp_monotonic_s for _, frame in frames]
    # Measure both inter-camera spread and drift from capture anchor
    spread_ms = (max(timestamps) - min(timestamps)) * 1000.0 if len(timestamps) > 1 else 0.0
    anchor_skew_ms = max(abs(ts - anchor_s) * 1000.0 for ts in timestamps)
    effective_skew_ms = max(spread_ms, anchor_skew_ms)
    if effective_skew_ms > cfg.max_camera_skew_ms:
        raise ObservationSyncError(
            f"camera timestamp skew {effective_skew_ms:.2f} ms exceeds limit "
            f"{cfg.max_camera_skew_ms:.2f} ms"
        )
    return (frames, effective_skew_ms)


@dataclass(frozen=True, slots=True)
class CortexLoopConfig:
    """Configuration for a 50 Hz closed-loop ``HIYELX Cortex`` execution run."""

    steps: int = 50
    dt_s: float = 0.02
    task_instruction: str = "Execute Cortex shielded policy rollout."
    temporal_ensembling: TemporalEnsemblingConfig = field(
        default_factory=TemporalEnsemblingConfig
    )
    observation_sync: ObservationSyncConfig = field(default_factory=ObservationSyncConfig)
    record_to_lerobot: bool = True

    def __post_init__(self) -> None:
        if self.steps < 1:
            raise CortexError("steps must be >= 1")
        if not isfinite(self.dt_s) or self.dt_s <= 0.0:
            raise CortexError("dt_s must be positive and finite")


@dataclass(frozen=True, slots=True)
class CortexRolloutReport:
    """Auditable closed-loop report combining ``PolicyRolloutReport`` with Cortex metrics."""

    rollout: PolicyRolloutReport
    policy_queries: int
    mean_inference_ms: float
    max_camera_skew_ms: float
    camera_frames_captured: int
    temporal_ensembling_active: bool
    arbitrator_dispatches: int = 0

    @property
    def completed(self) -> bool:
        return self.rollout.completed

    @property
    def safe_stop_triggered(self) -> bool:
        return self.rollout.safe_stop_triggered

    @property
    def stop_reason(self) -> str | None:
        return self.rollout.stop_reason

    def to_summary_dict(self) -> dict[str, object]:
        out = self.rollout.to_summary_dict()
        out.update(
            {
                "policy_queries": self.policy_queries,
                "mean_inference_ms": round(self.mean_inference_ms, 3),
                "max_camera_skew_ms": round(self.max_camera_skew_ms, 3),
                "camera_frames_captured": self.camera_frames_captured,
                "temporal_ensembling_active": self.temporal_ensembling_active,
                "arbitrator_dispatches": self.arbitrator_dispatches,
            }
        )
        return out


class CortexRunner:
    """Closed-loop 50 Hz ``HIYELX Cortex`` executor bridging cameras, policies, and Shield."""

    def __init__(
        self,
        shield: PolicyShield,
        *,
        arbitrator: CommandArbitrator | None = None,
    ) -> None:
        self._shield = shield
        self._arbitrator = arbitrator

    @property
    def shield(self) -> PolicyShield:
        return self._shield

    async def run_closed_loop(
        self,
        policy: PolicyProtocol,
        backend: SimulationBackend,
        *,
        cameras: Mapping[str, Camera] | None = None,
        config: CortexLoopConfig | None = None,
        lease: ControlLease | None = None,
        recorder: LeRobotDatasetRecorder | None = None,
        seed: int | None = None,
    ) -> CortexRolloutReport:
        """Execute a closed-loop rollout from HAL v2 cameras through ``PolicyShield`` at 50 Hz."""
        cfg = config or CortexLoopConfig()
        expected_names: Sequence[str] = self._shield.solver.chain.joint_names
        ensembler = TemporalEnsembler(cfg.temporal_ensembling)
        active_cameras = dict(cameras) if cameras is not None else {}

        recorded: list[PolicyRolloutStep] = []
        allow_count = 0
        clipped_count = 0
        peak_torque = 0.0
        min_clear = float("inf")
        shield_latencies: list[float] = []
        inference_latencies: list[float] = []
        policy_queries = 0
        max_skew_ms = 0.0
        frames_captured = 0
        arbitrator_dispatches = 0
        stop_reason: str | None = None
        safe_stopped = False

        self._shield.reset()
        state = backend.read_state()

        for idx in range(cfg.steps):
            base_obs = observation_from_simulation_state(
                state,
                expected_names,
                task_instruction=cfg.task_instruction,
            )

            # 1. Capture synchronized HAL v2 camera frames (Forge GPU or physical OpenCV)
            try:
                cam_frames, skew_ms = await capture_synchronized_cameras(
                    active_cameras,
                    sync_config=cfg.observation_sync,
                )
            except Exception as cam_err:
                stop_reason = f"cortex_camera_fault:{cam_err}"
                backend.safe_stop(stop_reason)
                safe_stopped = True
                recorded.append(
                    _synthetic_fault_step(
                        idx,
                        base_obs,
                        policy.policy_id,
                        stop_reason,
                    )
                )
                break

            frames_captured += len(cam_frames)
            if skew_ms > max_skew_ms:
                max_skew_ms = skew_ms

            obs = PolicyObservation(
                timestamp_s=base_obs.timestamp_s,
                joint_names=base_obs.joint_names,
                joint_positions_rad=base_obs.joint_positions_rad,
                joint_velocities_rad_s=base_obs.joint_velocities_rad_s,
                joint_torques_nm=base_obs.joint_torques_nm,
                wrist_ft_force_n=base_obs.wrist_ft_force_n,
                wrist_ft_torque_nm=base_obs.wrist_ft_torque_nm,
                contact_count=base_obs.contact_count,
                max_contact_force_n=base_obs.max_contact_force_n,
                task_instruction=base_obs.task_instruction,
                camera_frames=cam_frames,
            )

            # 2. Query policy adapter when stride requires it and fuse via TemporalEnsembler
            if ensembler.should_query(idx):
                t_inf = perf_counter()
                try:
                    raw_chunk = await asyncio.to_thread(policy.predict, obs)
                except Exception as inf_err:
                    stop_reason = f"cortex_policy_fault:{inf_err}"
                    backend.safe_stop(stop_reason)
                    safe_stopped = True
                    recorded.append(
                        _synthetic_fault_step(
                            idx,
                            obs,
                            policy.policy_id,
                            stop_reason,
                        )
                    )
                    break
                inference_latencies.append((perf_counter() - t_inf) * 1000.0)
                policy_queries += 1

                if not raw_chunk.actions_rad or raw_chunk.joint_names != tuple(expected_names):
                    # Pass structural faults straight to PolicyShield for formal violation audit
                    eval_chunk = raw_chunk
                else:
                    ensembler.push_chunk(idx, raw_chunk)
                    eval_chunk = ensembler.resolve_chunk(idx)
            else:
                eval_chunk = ensembler.resolve_chunk(idx)

            # 3. Gate action through HIYELX Shield (PolicyShield + optional Lease Arbitrator)
            evaluation = self._shield.evaluate(eval_chunk, obs)
            shield_latencies.append(evaluation.latency_ms)
            peak_torque = max(peak_torque, evaluation.peak_torque_ratio)
            if evaluation.min_clearance_m > 0.0:
                min_clear = min(min_clear, evaluation.min_clearance_m)

            proposed = (
                eval_chunk.actions_rad[0]
                if eval_chunk.actions_rad and len(eval_chunk.actions_rad[0]) == len(expected_names)
                else obs.joint_positions_rad
            )

            if evaluation.verdict == "safe_stop" or evaluation.safe_action_rad is None:
                stop_reason = (
                    evaluation.violations[0].message
                    if evaluation.violations
                    else "policy_shield triggered fail-closed safe_stop"
                )
                backend.safe_stop(stop_reason)
                safe_stopped = True
                recorded.append(
                    PolicyRolloutStep(
                        step_index=idx,
                        observation=obs,
                        proposed_action_rad=tuple(
                            v if isfinite(v) else 0.0 for v in proposed
                        ),
                        executed_action_rad=obs.joint_positions_rad,
                        evaluation=evaluation,
                    )
                )
                break

            if evaluation.verdict == "allow":
                allow_count += 1
            else:
                clipped_count += 1

            safe_action = evaluation.safe_action_rad
            target_map = dict(zip(expected_names, safe_action, strict=True))

            # Optional CommandArbitrator lease check (Hardware E-Stop > Watchdog > Shield > Lease)
            if self._arbitrator is not None:
                if lease is None:
                    stop_reason = "cortex_arbitrator_fault:active cortex_policy lease is required"
                    backend.safe_stop(stop_reason)
                    safe_stopped = True
                    recorded.append(
                        _synthetic_fault_step(idx, obs, policy.policy_id, stop_reason)
                    )
                    break

                async def _dispatch_to_backend(targets: Mapping[str, float]) -> None:
                    backend.write_command(SimulationCommand(joint_targets_rad=dict(targets)))

                try:
                    await self._arbitrator.dispatch_joint_targets(
                        lease.token,
                        target_map,
                        dispatch_callback=_dispatch_to_backend,
                        observation=obs,
                        dt_s=cfg.dt_s,
                    )
                    arbitrator_dispatches += 1
                except Exception as arb_err:
                    stop_reason = f"cortex_arbitrator_blocked:{arb_err}"
                    backend.safe_stop(stop_reason)
                    safe_stopped = True
                    recorded.append(
                        _synthetic_fault_step(idx, obs, policy.policy_id, stop_reason)
                    )
                    break
            else:
                backend.write_command(SimulationCommand(joint_targets_rad=target_map))

            # 4. Step simulation at 50 Hz
            try:
                state = backend.step(cfg.dt_s)
            except SimulationFaultTriggeredError as fault_err:
                stop_reason = f"backend_fault:{fault_err.fault_kind}:{fault_err.reason}"
                safe_stopped = True
                recorded.append(
                    PolicyRolloutStep(
                        step_index=idx,
                        observation=obs,
                        proposed_action_rad=proposed,
                        executed_action_rad=safe_action,
                        evaluation=evaluation,
                    )
                )
                break

            recorded.append(
                PolicyRolloutStep(
                    step_index=idx,
                    observation=obs,
                    proposed_action_rad=proposed,
                    executed_action_rad=safe_action,
                    evaluation=evaluation,
                )
            )

        mean_shield = sum(shield_latencies) / len(shield_latencies) if shield_latencies else 0.0
        mean_inf = (
            sum(inference_latencies) / len(inference_latencies) if inference_latencies else 0.0
        )
        rollout = PolicyRolloutReport(
            policy_id=policy.policy_id,
            completed=not safe_stopped,
            steps_executed=len(recorded),
            requested_steps=cfg.steps,
            allow_count=allow_count,
            clipped_count=clipped_count,
            safe_stop_triggered=safe_stopped,
            stop_reason=stop_reason,
            peak_torque_ratio=peak_torque,
            min_clearance_m=0.0 if min_clear == float("inf") else min_clear,
            mean_shield_latency_ms=mean_shield,
            steps=tuple(recorded),
        )
        if recorder is not None and cfg.record_to_lerobot and rollout.steps:
            recorder.record_policy_rollout(rollout, task_instruction=cfg.task_instruction)

        return CortexRolloutReport(
            rollout=rollout,
            policy_queries=policy_queries,
            mean_inference_ms=mean_inf,
            max_camera_skew_ms=max_skew_ms,
            camera_frames_captured=frames_captured,
            temporal_ensembling_active=cfg.temporal_ensembling.enabled,
            arbitrator_dispatches=arbitrator_dispatches,
        )


def _synthetic_fault_step(
    step_index: int,
    obs: PolicyObservation,
    policy_id: str,
    reason: str,
) -> PolicyRolloutStep:
    evaluation = ShieldEvaluation(
        verdict="safe_stop",
        safe_action_rad=None,
        safe_chunk_rad=(),
        clipped_joints=(),
        violations=(
            ShieldViolation(
                code="chunk_empty",
                joint_name=None,
                measured=0.0,
                limit=1.0,
                message=reason,
            ),
        ),
        min_clearance_m=0.0,
        manipulability=0.0,
        peak_torque_ratio=0.0,
        latency_ms=0.0,
        consecutive_clips=0,
        policy_id=policy_id,
    )
    return PolicyRolloutStep(
        step_index=step_index,
        observation=obs,
        proposed_action_rad=obs.joint_positions_rad,
        executed_action_rad=obs.joint_positions_rad,
        evaluation=evaluation,
    )
