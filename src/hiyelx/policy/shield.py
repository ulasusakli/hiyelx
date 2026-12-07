"""Deterministic Physical-AI ``PolicyShield`` & closed-loop ``PolicyRunner``.

Evaluates every action chunk emitted by an external ML / VLA / Diffusion / ACT policy
against joint bounds, velocity/acceleration envelopes, 3D collision clearance, workspace
floor safety, singularity thresholds, and torque limits before actuator dispatch.
Hard safety violations always fail closed into ``safe_stop()``.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from math import degrees, isfinite, radians
from time import perf_counter

from hiyelx.components.motor import Motor, MotorCommand
from hiyelx.config.v2.models import JointCalibration
from hiyelx.kinematics.multilimb import MultiLimbKinematics
from hiyelx.kinematics.solver import HIYELXSolver
from hiyelx.motion.collision import CollisionChecker
from hiyelx.motion.contracts import ObstacleGeometry, WorldState
from hiyelx.policy.contracts import (
    PolicyActionChunk,
    PolicyObservation,
    PolicyProtocol,
    PolicyShieldConfig,
    PolicyStressScenario,
    ShieldEvaluation,
    ShieldVerdictKind,
    ShieldViolation,
)
from hiyelx.presets.sim.actuators import SimServo
from hiyelx.runtime.manager import RuntimeManager
from hiyelx.runtime.state import RuntimeManagerState
from hiyelx.simulation.backend import (
    SimulationBackend,
    SimulationCommand,
    SimulationFaultTriggeredError,
    SimulationJointState,
    SimulationState,
)


class PolicyShield:
    """Fail-closed deterministic runtime safety filter for learned robot policies."""

    def __init__(
        self,
        solver: HIYELXSolver,
        *,
        config: PolicyShieldConfig | None = None,
        world_state: WorldState | None = None,
        multi_limb: MultiLimbKinematics | None = None,
        sibling_joint_positions: Mapping[str, float] | None = None,
    ) -> None:
        self._solver = solver
        self._config = config or PolicyShieldConfig()
        self._world_state = world_state or WorldState()
        self._multi_limb = multi_limb
        self._sibling_positions: dict[str, float] = (
            dict(sibling_joint_positions) if sibling_joint_positions is not None else {}
        )
        self._checker = CollisionChecker(
            solver,
            multi_limb=multi_limb,
            sibling_joint_positions=sibling_joint_positions,
        )
        self._consecutive_clips = 0

    @property
    def solver(self) -> HIYELXSolver:
        return self._solver

    @property
    def config(self) -> PolicyShieldConfig:
        return self._config

    @property
    def world_state(self) -> WorldState:
        return self._world_state

    def update_world_state(self, world_state: WorldState) -> None:
        self._world_state = world_state

    def reset(self) -> None:
        self._consecutive_clips = 0

    def evaluate(
        self,
        chunk: PolicyActionChunk,
        observation: PolicyObservation,
        *,
        world_state: WorldState | None = None,
    ) -> ShieldEvaluation:
        """Validate and optionally clip a policy action chunk before actuator dispatch."""
        t0 = perf_counter()
        active_world = world_state if world_state is not None else self._world_state
        cfg = self._config
        chain = self._solver.chain
        expected_names = chain.joint_names
        n_joints = len(expected_names)
        violations: list[ShieldViolation] = []
        clipped_names: set[str] = set()

        def _fail_stop(
            *,
            min_clear: float = 0.0,
            manip: float = 0.0,
            peak_trq: float = 0.0,
        ) -> ShieldEvaluation:
            return ShieldEvaluation(
                verdict="safe_stop",
                safe_action_rad=None,
                safe_chunk_rad=(),
                clipped_joints=tuple(sorted(clipped_names)),
                violations=tuple(violations),
                min_clearance_m=min_clear,
                manipulability=manip,
                peak_torque_ratio=peak_trq,
                latency_ms=(perf_counter() - t0) * 1000.0,
                consecutive_clips=self._consecutive_clips,
                policy_id=chunk.policy_id,
            )

        # 1. Fail-closed structural & finite checks
        if not chunk.actions_rad:
            violations.append(
                ShieldViolation(
                    code="chunk_empty",
                    joint_name=None,
                    measured=0.0,
                    limit=1.0,
                    message="policy emitted an empty action chunk",
                )
            )
            return _fail_stop()

        if not isfinite(chunk.dt_s) or chunk.dt_s <= 0.0:
            violations.append(
                ShieldViolation(
                    code="nan_or_inf",
                    joint_name=None,
                    measured=chunk.dt_s,
                    limit=0.02,
                    message=f"invalid non-positive or non-finite chunk dt_s={chunk.dt_s}",
                )
            )
            return _fail_stop()

        if chunk.joint_names != expected_names:
            violations.append(
                ShieldViolation(
                    code="joint_mismatch",
                    joint_name=None,
                    measured=float(len(chunk.joint_names)),
                    limit=float(n_joints),
                    message=(
                        f"policy joint_names {chunk.joint_names} do not match "
                        f"robot chain {expected_names}"
                    ),
                )
            )
            return _fail_stop()

        obs_pos = _extract_aligned_vector(
            observation.joint_names, observation.joint_positions_rad, expected_names
        )
        obs_vel = _extract_aligned_vector(
            observation.joint_names, observation.joint_velocities_rad_s, expected_names
        )
        obs_trq = _extract_aligned_vector(
            observation.joint_names, observation.joint_torques_nm, expected_names
        )
        if obs_pos is None or obs_vel is None or obs_trq is None:
            violations.append(
                ShieldViolation(
                    code="joint_mismatch",
                    joint_name=None,
                    measured=float(len(observation.joint_names)),
                    limit=float(n_joints),
                    message="observation vectors do not cover all actuated robot joints",
                )
            )
            return _fail_stop()

        if any(not isfinite(v) for v in (*obs_pos, *obs_vel, *obs_trq)):
            violations.append(
                ShieldViolation(
                    code="nan_or_inf",
                    joint_name=None,
                    measured=float("nan"),
                    limit=0.0,
                    message="non-finite telemetry detected in policy observation",
                )
            )
            return _fail_stop()

        # 2. Check current measured torque ratios before dispatching any new command
        peak_torque_ratio = 0.0
        for j_idx, spec in enumerate(chain.joints):
            ratio = abs(obs_trq[j_idx]) / max(1e-6, spec.limit.max_effort_nm)
            if ratio > peak_torque_ratio:
                peak_torque_ratio = ratio
            if ratio > cfg.max_torque_ratio:
                violations.append(
                    ShieldViolation(
                        code="torque_limit",
                        joint_name=spec.name,
                        measured=round(ratio, 4),
                        limit=cfg.max_torque_ratio,
                        message=(
                            f"measured torque on {spec.name!r} at {ratio * 100.0:.1f}% "
                            f"exceeds shield ceiling {cfg.max_torque_ratio * 100.0:.1f}%"
                        ),
                    )
                )
        if any(v.code == "torque_limit" for v in violations):
            return _fail_stop(peak_trq=peak_torque_ratio)

        # 3. Validate each step in the action chunk sequentially
        safe_steps: list[tuple[float, ...]] = []
        prev_q = list(obs_pos)
        prev_v = list(obs_vel)
        min_clearance_seen = float("inf")
        min_manip_seen = float("inf")
        dt = chunk.dt_s

        for step_idx, raw_step in enumerate(chunk.actions_rad):
            if len(raw_step) != n_joints:
                violations.append(
                    ShieldViolation(
                        code="joint_mismatch",
                        joint_name=None,
                        measured=float(len(raw_step)),
                        limit=float(n_joints),
                        message=(
                            f"chunk step {step_idx} has {len(raw_step)} values, expected {n_joints}"
                        ),
                    )
                )
                return _fail_stop(peak_trq=peak_torque_ratio)

            if any(not isfinite(val) for val in raw_step):
                bad_idx = next(i for i, v in enumerate(raw_step) if not isfinite(v))
                violations.append(
                    ShieldViolation(
                        code="nan_or_inf",
                        joint_name=expected_names[bad_idx],
                        measured=raw_step[bad_idx],
                        limit=0.0,
                        message=(
                            f"non-finite policy action on {expected_names[bad_idx]!r} "
                            f"at chunk step {step_idx}"
                        ),
                    )
                )
                return _fail_stop(peak_trq=peak_torque_ratio)

            candidate_q: list[float] = []
            candidate_v: list[float] = []

            for j_idx, spec in enumerate(chain.joints):
                raw_q = float(raw_step[j_idx])
                q_val = raw_q

                # 3a. Joint position limits
                if not spec.limit.contains(q_val):
                    violations.append(
                        ShieldViolation(
                            code="joint_limit",
                            joint_name=spec.name,
                            measured=round(raw_q, 5),
                            limit=spec.limit.upper_rad
                            if raw_q > spec.limit.upper_rad
                            else spec.limit.lower_rad,
                            message=(
                                f"joint {spec.name!r} target {raw_q:.3f} rad outside "
                                f"[{spec.limit.lower_rad:.3f}, {spec.limit.upper_rad:.3f}]"
                            ),
                        )
                    )
                    if not cfg.clip_soft_violations:
                        return _fail_stop(peak_trq=peak_torque_ratio)
                    q_val = spec.limit.clamp(q_val)
                    clipped_names.add(spec.name)

                # 3b. Velocity & max step jump envelope
                max_vel = spec.limit.max_velocity_rad_s * cfg.max_velocity_scale
                max_step = min(max_vel * dt, cfg.max_joint_step_rad)
                delta = q_val - prev_q[j_idx]
                if abs(delta) > max_step + 1e-9:
                    req_vel = abs(delta) / dt
                    violations.append(
                        ShieldViolation(
                            code="velocity_limit",
                            joint_name=spec.name,
                            measured=round(req_vel, 4),
                            limit=round(max_step / dt, 4),
                            message=(
                                f"joint {spec.name!r} step speed {req_vel:.2f} rad/s exceeds "
                                f"{max_step / dt:.2f} rad/s"
                            ),
                        )
                    )
                    if not cfg.clip_soft_violations:
                        return _fail_stop(peak_trq=peak_torque_ratio)
                    q_val = prev_q[j_idx] + (max_step if delta > 0.0 else -max_step)
                    q_val = spec.limit.clamp(q_val)
                    clipped_names.add(spec.name)

                # 3c. Acceleration rate limit
                vel_next = (q_val - prev_q[j_idx]) / dt
                accel = (vel_next - prev_v[j_idx]) / dt
                max_acc = cfg.max_acceleration_rad_s2
                if abs(accel) > max_acc + 1e-9:
                    violations.append(
                        ShieldViolation(
                            code="acceleration_limit",
                            joint_name=spec.name,
                            measured=round(abs(accel), 3),
                            limit=round(max_acc, 3),
                            message=(
                                f"joint {spec.name!r} acceleration {abs(accel):.2f} rad/s^2 "
                                f"exceeds {max_acc:.2f} rad/s^2"
                            ),
                        )
                    )
                    if not cfg.clip_soft_violations:
                        return _fail_stop(peak_trq=peak_torque_ratio)
                    clamped_acc = max_acc if accel > 0.0 else -max_acc
                    vel_next = prev_v[j_idx] + clamped_acc * dt
                    vel_next = max(-max_vel, min(max_vel, vel_next))
                    q_val = spec.limit.clamp(prev_q[j_idx] + vel_next * dt)
                    vel_next = (q_val - prev_q[j_idx]) / dt
                    clipped_names.add(spec.name)

                # 3d. Dynamic torque saturation proxy check
                est_dyn_torque = 0.015 * abs((vel_next - prev_v[j_idx]) / dt) + abs(obs_trq[j_idx])
                est_ratio = est_dyn_torque / max(1e-6, spec.limit.max_effort_nm)
                if est_ratio > peak_torque_ratio:
                    peak_torque_ratio = est_ratio
                if est_ratio > cfg.max_torque_ratio:
                    violations.append(
                        ShieldViolation(
                            code="torque_limit",
                            joint_name=spec.name,
                            measured=round(est_ratio, 4),
                            limit=cfg.max_torque_ratio,
                            message=(
                                f"estimated dynamic torque on {spec.name!r} "
                                f"({est_ratio * 100.0:.1f}%) exceeds shield limit"
                            ),
                        )
                    )
                    return _fail_stop(peak_trq=peak_torque_ratio)

                candidate_q.append(q_val)
                candidate_v.append(vel_next)

            # 3e. Kinematics, workspace floor, singularity, and 3D collision clearance
            q_map = dict(zip(expected_names, candidate_q, strict=True))
            analysis = self._solver.analyze_pose(q_map)
            if analysis.manipulability < min_manip_seen:
                min_manip_seen = analysis.manipulability
            if analysis.clearance.min_clearance_m < min_clearance_seen:
                min_clearance_seen = analysis.clearance.min_clearance_m

            if analysis.pose.z < cfg.workspace_z_min_m:
                violations.append(
                    ShieldViolation(
                        code="workspace_bounds",
                        joint_name="tool0",
                        measured=round(analysis.pose.z, 4),
                        limit=cfg.workspace_z_min_m,
                        message=(
                            f"end-effector z={analysis.pose.z:.3f} m violates floor plane "
                            f"{cfg.workspace_z_min_m:.3f} m"
                        ),
                    )
                )
                return _fail_stop(
                    min_clear=min_clearance_seen,
                    manip=min_manip_seen,
                    peak_trq=peak_torque_ratio,
                )

            if analysis.manipulability < cfg.min_manipulability:
                violations.append(
                    ShieldViolation(
                        code="singularity",
                        joint_name=None,
                        measured=round(analysis.manipulability, 6),
                        limit=cfg.min_manipulability,
                        message=(
                            f"kinematic singularity risk: manipulability "
                            f"{analysis.manipulability:.5f} < {cfg.min_manipulability:.5f}"
                        ),
                    )
                )
                return _fail_stop(
                    min_clear=min_clearance_seen,
                    manip=min_manip_seen,
                    peak_trq=peak_torque_ratio,
                )

            active_siblings: dict[str, float] | None = None
            if self._multi_limb is not None:
                active_siblings = dict(self._sibling_positions)
                for obs_name, obs_val in zip(
                    observation.joint_names, observation.joint_positions_rad, strict=True
                ):
                    if obs_name not in expected_names and isfinite(obs_val):
                        active_siblings[obs_name] = float(obs_val)

            collision = self._checker.check_state(
                candidate_q,
                active_world,
                obstacle_margin_m=cfg.min_clearance_m,
                sibling_joint_positions=active_siblings,
            )
            if collision is not None:
                min_clearance_seen = min(min_clearance_seen, collision.clearance_m)
                violations.append(
                    ShieldViolation(
                        code="collision_clearance",
                        joint_name=collision.body_a,
                        measured=round(collision.clearance_m, 4),
                        limit=cfg.min_clearance_m,
                        message=collision.detail,
                    )
                )
                return _fail_stop(
                    min_clear=min_clearance_seen,
                    manip=min_manip_seen,
                    peak_trq=peak_torque_ratio,
                )

            safe_steps.append(tuple(round(v, 6) for v in candidate_q))
            prev_q = candidate_q
            prev_v = candidate_v

        # 4. Escalate if policy continuously hits soft bounds past max_consecutive_clips
        if clipped_names:
            self._consecutive_clips += 1
            if self._consecutive_clips > cfg.max_consecutive_clips:
                violations.append(
                    ShieldViolation(
                        code="consecutive_clip_limit",
                        joint_name=None,
                        measured=float(self._consecutive_clips),
                        limit=float(cfg.max_consecutive_clips),
                        message=(
                            f"policy clipped {self._consecutive_clips} consecutive ticks "
                            f"(limit {cfg.max_consecutive_clips}); escalating to safe_stop"
                        ),
                    )
                )
                return _fail_stop(
                    min_clear=0.0 if min_clearance_seen == float("inf") else min_clearance_seen,
                    manip=0.0 if min_manip_seen == float("inf") else min_manip_seen,
                    peak_trq=peak_torque_ratio,
                )
            verdict: ShieldVerdictKind = "clipped"
        else:
            self._consecutive_clips = 0
            verdict = "allow"

        return ShieldEvaluation(
            verdict=verdict,
            safe_action_rad=safe_steps[0],
            safe_chunk_rad=tuple(safe_steps),
            clipped_joints=tuple(sorted(clipped_names)),
            violations=tuple(violations),
            min_clearance_m=0.0 if min_clearance_seen == float("inf") else min_clearance_seen,
            manipulability=0.0 if min_manip_seen == float("inf") else min_manip_seen,
            peak_torque_ratio=peak_torque_ratio,
            latency_ms=(perf_counter() - t0) * 1000.0,
            consecutive_clips=self._consecutive_clips,
            policy_id=chunk.policy_id,
        )


def _extract_aligned_vector(
    obs_names: Sequence[str],
    values: Sequence[float],
    expected_names: Sequence[str],
) -> tuple[float, ...] | None:
    if len(obs_names) != len(values):
        return None
    mapping = dict(zip(obs_names, values, strict=True))
    out: list[float] = []
    for name in expected_names:
        if name not in mapping:
            return None
        out.append(float(mapping[name]))
    return tuple(out)


def observation_from_simulation_state(
    state: SimulationState,
    expected_joint_names: Sequence[str],
    *,
    task_instruction: str = "",
) -> PolicyObservation:
    """Convert a HAL ``SimulationState`` into a ``PolicyObservation``."""
    by_name: dict[str, SimulationJointState] = {}
    for joint_state in state.joints:
        by_name[joint_state.name] = joint_state
        if joint_state.bound_joint is not None and joint_state.bound_joint not in by_name:
            by_name[joint_state.bound_joint] = joint_state
    positions: list[float] = []
    velocities: list[float] = []
    torques: list[float] = []
    for name in expected_joint_names:
        joint = by_name.get(name)
        positions.append(joint.position_rad if joint is not None else 0.0)
        velocities.append(joint.velocity_rad_s if joint is not None else 0.0)
        torques.append(joint.torque_nm if joint is not None else 0.0)

    wrist_force = state.wrist_ft.force_xyz_n if state.wrist_ft is not None else (0.0, 0.0, 0.0)
    wrist_torque = state.wrist_ft.torque_xyz_nm if state.wrist_ft is not None else (0.0, 0.0, 0.0)
    max_contact = max((c.normal_force_n for c in state.contacts), default=0.0)
    return PolicyObservation(
        timestamp_s=round(state.sim_time_s, 5),
        joint_names=tuple(expected_joint_names),
        joint_positions_rad=tuple(round(v, 6) for v in positions),
        joint_velocities_rad_s=tuple(round(v, 6) for v in velocities),
        joint_torques_nm=tuple(round(v, 5) for v in torques),
        wrist_ft_force_n=wrist_force,
        wrist_ft_torque_nm=wrist_torque,
        contact_count=len(state.contacts),
        max_contact_force_n=round(max_contact, 3),
        task_instruction=task_instruction,
    )


@dataclass(frozen=True, slots=True)
class PolicyRolloutStep:
    """One shielded 50 Hz rollout transition recorded for audit & LeRobot export."""

    step_index: int
    observation: PolicyObservation
    proposed_action_rad: tuple[float, ...]
    executed_action_rad: tuple[float, ...]
    evaluation: ShieldEvaluation


@dataclass(frozen=True, slots=True)
class PolicyRolloutReport:
    """Aggregate report from running a policy behind ``PolicyShield``."""

    policy_id: str
    completed: bool
    steps_executed: int
    requested_steps: int
    allow_count: int
    clipped_count: int
    safe_stop_triggered: bool
    stop_reason: str | None
    peak_torque_ratio: float
    min_clearance_m: float
    mean_shield_latency_ms: float
    steps: tuple[PolicyRolloutStep, ...]

    def to_summary_dict(self) -> dict[str, object]:
        return {
            "policy_id": self.policy_id,
            "completed": self.completed,
            "steps_executed": self.steps_executed,
            "requested_steps": self.requested_steps,
            "allow_count": self.allow_count,
            "clipped_count": self.clipped_count,
            "safe_stop_triggered": self.safe_stop_triggered,
            "stop_reason": self.stop_reason,
            "peak_torque_ratio": round(self.peak_torque_ratio, 4),
            "min_clearance_m": round(self.min_clearance_m, 5),
            "mean_shield_latency_ms": round(self.mean_shield_latency_ms, 3),
        }


class PolicyRunner:
    """50 Hz closed-loop executor coupling any ``PolicyProtocol`` with ``PolicyShield``."""

    def __init__(self, shield: PolicyShield) -> None:
        self._shield = shield

    @property
    def shield(self) -> PolicyShield:
        return self._shield

    def run_on_backend(
        self,
        policy: PolicyProtocol,
        backend: SimulationBackend,
        *,
        steps: int = 50,
        dt_s: float = 0.02,
        task_instruction: str = "Execute shielded policy rollout.",
    ) -> PolicyRolloutReport:
        """Run a policy in closed loop against any HAL ``SimulationBackend`` (Pulse or Forge)."""
        expected_names = self._shield.solver.chain.joint_names
        recorded: list[PolicyRolloutStep] = []
        allow_count = 0
        clipped_count = 0
        peak_torque = 0.0
        min_clear = float("inf")
        latencies: list[float] = []
        stop_reason: str | None = None
        safe_stopped = False

        self._shield.reset()
        state = backend.read_state()

        for idx in range(max(1, steps)):
            obs = observation_from_simulation_state(
                state, expected_names, task_instruction=task_instruction
            )
            chunk = policy.predict(obs)
            evaluation = self._shield.evaluate(chunk, obs)
            latencies.append(evaluation.latency_ms)
            peak_torque = max(peak_torque, evaluation.peak_torque_ratio)
            if evaluation.min_clearance_m > 0.0:
                min_clear = min(min_clear, evaluation.min_clearance_m)

            proposed = (
                chunk.actions_rad[0]
                if chunk.actions_rad and len(chunk.actions_rad[0]) == len(expected_names)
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
            backend.write_command(SimulationCommand(joint_targets_rad=target_map))
            try:
                state = backend.step(dt_s)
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

        mean_lat = sum(latencies) / len(latencies) if latencies else 0.0
        return PolicyRolloutReport(
            policy_id=policy.policy_id,
            completed=not safe_stopped,
            steps_executed=len(recorded),
            requested_steps=max(1, steps),
            allow_count=allow_count,
            clipped_count=clipped_count,
            safe_stop_triggered=safe_stopped,
            stop_reason=stop_reason,
            peak_torque_ratio=peak_torque,
            min_clearance_m=0.0 if min_clear == float("inf") else min_clear,
            mean_shield_latency_ms=mean_lat,
            steps=tuple(recorded),
        )

    async def run_on_runtime(
        self,
        policy: PolicyProtocol,
        runtime_manager: RuntimeManager,
        *,
        steps: int = 25,
        dt_s: float = 0.02,
        task_instruction: str = "Execute shielded policy on live RuntimeManager.",
    ) -> PolicyRolloutReport:
        """Run a policy in closed loop on a live ``RuntimeManager`` with fail-closed safe_stop."""
        if runtime_manager.state is not RuntimeManagerState.RUNNING:
            raise RuntimeError(
                f"RuntimeManager must be RUNNING (current: {runtime_manager.state.value})"
            )

        expected_names = self._shield.solver.chain.joint_names
        recorded: list[PolicyRolloutStep] = []
        allow_count = 0
        clipped_count = 0
        peak_torque = 0.0
        min_clear = float("inf")
        latencies: list[float] = []
        stop_reason: str | None = None
        safe_stopped = False

        self._shield.reset()
        defaults = self._shield.solver.chain.default_joint_positions()
        prev_pos: list[float] = []
        prev_vel: list[float] = []
        for name in expected_names:
            bound = runtime_manager.resolve_joint_binding(name)
            res = bound[0] if bound is not None else None
            cal = bound[1] if bound is not None else JointCalibration()
            if isinstance(res, SimServo):
                prev_pos.append(cal.hardware_to_logical_rad(radians(res.angle_deg)))
                prev_vel.append(
                    cal.hardware_to_logical_velocity_rad_s(radians(res.velocity_deg_per_s))
                )
            elif isinstance(res, Motor):
                m_state = await res.read_state()
                prev_pos.append(m_state.angular_position_radians)
                prev_vel.append(m_state.angular_velocity_radians_per_second)
            else:
                prev_pos.append(defaults.get(name, 0.0))
                prev_vel.append(0.0)

        for idx in range(max(1, steps)):
            obs = PolicyObservation(
                timestamp_s=round(idx * dt_s, 5),
                joint_names=expected_names,
                joint_positions_rad=tuple(round(v, 6) for v in prev_pos),
                joint_velocities_rad_s=tuple(round(v, 6) for v in prev_vel),
                joint_torques_nm=tuple(0.0 for _ in expected_names),
                task_instruction=task_instruction,
            )
            chunk = policy.predict(obs)
            evaluation = self._shield.evaluate(chunk, obs)
            latencies.append(evaluation.latency_ms)
            peak_torque = max(peak_torque, evaluation.peak_torque_ratio)
            if evaluation.min_clearance_m > 0.0:
                min_clear = min(min_clear, evaluation.min_clearance_m)

            proposed = (
                chunk.actions_rad[0]
                if chunk.actions_rad and len(chunk.actions_rad[0]) == len(expected_names)
                else obs.joint_positions_rad
            )

            if evaluation.verdict == "safe_stop" or evaluation.safe_action_rad is None:
                stop_reason = (
                    evaluation.violations[0].message
                    if evaluation.violations
                    else "policy_shield triggered fail-closed safe_stop"
                )
                await runtime_manager.safe_stop()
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
            next_pos = list(prev_pos)
            next_vel = list(prev_vel)

            for k, name in enumerate(expected_names):
                bound = runtime_manager.resolve_joint_binding(name)
                res = bound[0] if bound is not None else None
                cal = bound[1] if bound is not None else JointCalibration()
                target_rad = safe_action[k]
                try:
                    if isinstance(res, SimServo):
                        hw_target_rad = cal.logical_to_hardware_rad(target_rad)
                        res.set_target_angle(degrees(hw_target_rad))
                        measured_hw_rad = radians(res.step(dt_s))
                        measured_rad = cal.hardware_to_logical_rad(measured_hw_rad)
                        next_vel[k] = (measured_rad - prev_pos[k]) / dt_s
                        next_pos[k] = measured_rad
                    elif isinstance(res, Motor):
                        cmd_vel = (target_rad - prev_pos[k]) / dt_s
                        await res.apply_command(
                            MotorCommand(angular_velocity_radians_per_second=cmd_vel)
                        )
                        m_state = await res.read_state()
                        next_vel[k] = m_state.angular_velocity_radians_per_second
                        next_pos[k] = m_state.angular_position_radians
                    else:
                        next_vel[k] = (target_rad - prev_pos[k]) / dt_s
                        next_pos[k] = target_rad
                except Exception as error:
                    stop_reason = f"actuator_dispatch_failed on {name!r}: {error}"
                    await runtime_manager.safe_stop()
                    safe_stopped = True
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
            if safe_stopped:
                break
            prev_pos = next_pos
            prev_vel = next_vel

        mean_lat = sum(latencies) / len(latencies) if latencies else 0.0
        return PolicyRolloutReport(
            policy_id=policy.policy_id,
            completed=not safe_stopped,
            steps_executed=len(recorded),
            requested_steps=max(1, steps),
            allow_count=allow_count,
            clipped_count=clipped_count,
            safe_stop_triggered=safe_stopped,
            stop_reason=stop_reason,
            peak_torque_ratio=peak_torque,
            min_clearance_m=0.0 if min_clear == float("inf") else min_clear,
            mean_shield_latency_ms=mean_lat,
            steps=tuple(recorded),
        )


def _ready_non_singular_positions(solver: HIYELXSolver) -> tuple[float, ...]:
    """Choose a well-conditioned, above-floor ready pose inside joint limits."""
    chain = solver.chain
    defaults = chain.default_joint_positions()
    # Mild articulated bend avoids straight-up kinematic singularity at all-zeros.
    offsets = (0.15, 0.35, -0.55, 0.25, 0.30, -0.15)
    vals: list[float] = []
    for idx, spec in enumerate(chain.joints):
        mid = defaults[spec.name]
        if abs(mid) < 1e-6:
            candidate = spec.limit.clamp(offsets[idx % len(offsets)])
        else:
            candidate = spec.limit.clamp(mid)
        vals.append(round(candidate, 5))
    return tuple(vals)


def build_policy_shield_probe(
    solver: HIYELXSolver,
    scenario: PolicyStressScenario,
    *,
    current_positions: Sequence[float] | None = None,
    world_state: WorldState | None = None,
) -> tuple[PolicyObservation, PolicyActionChunk, WorldState]:
    """Construct a deterministic stress-test probe for CLI and Studio PolicyShield audits."""
    chain = solver.chain
    names = chain.joint_names
    base_q = (
        tuple(float(v) for v in current_positions)
        if current_positions is not None and len(current_positions) == len(names)
        else _ready_non_singular_positions(solver)
    )
    active_world = world_state or WorldState()

    torques = [0.15 * j.limit.max_effort_nm for j in chain.joints]
    target = list(base_q)

    if scenario == "nominal":
        for i, spec in enumerate(chain.joints):
            step = 0.008 if i % 2 == 0 else -0.006
            target[i] = spec.limit.clamp(base_q[i] + step)
    elif scenario == "limit_clip":
        # Command a soft overshoot beyond joint[0] upper limit & step velocity
        target[0] = chain.joints[0].limit.upper_rad + 0.45
    elif scenario == "collision_block":
        # Place an obstacle directly on the end-effector target position
        fk_pose = solver.solve_fk(dict(zip(names, base_q, strict=True)))
        blocking_obs = ObstacleGeometry(
            name="shield_probe_barrier",
            shape="sphere",
            position=(fk_pose.x, fk_pose.y, fk_pose.z),
            radius_m=0.08,
        )
        active_world = WorldState(
            obstacles=(*active_world.obstacles, blocking_obs),
            attached_geometries=active_world.attached_geometries,
        )
    elif scenario == "torque_spike":
        torques[0] = 1.25 * chain.joints[0].limit.max_effort_nm
    elif scenario == "nan_attack":
        target[0] = float("nan")

    obs = PolicyObservation(
        timestamp_s=0.0,
        joint_names=names,
        joint_positions_rad=base_q,
        joint_velocities_rad_s=tuple(0.0 for _ in names),
        joint_torques_nm=tuple(round(t, 4) for t in torques),
        task_instruction=f"PolicyShield audit probe ({scenario})",
    )
    chunk = PolicyActionChunk(
        joint_names=names,
        actions_rad=(tuple(target),),
        dt_s=0.02,
        policy_id=f"hiyelx.shield_probe.{scenario}",
        step_index=0,
        timestamp_s=0.0,
    )
    return obs, chunk, active_world


class MultiLimbPolicyShield:
    """Fail-closed deterministic safety filter for synchronized multi-limb / bimanual policies.

    Validates each kinematic group through its dedicated ``PolicyShield`` (joint bounds,
    velocity, acceleration, torque, workspace floor, singularity, obstacles) AND checks
    whole-tree cross-branch self-collision across all limbs on every predicted action step.
    """

    def __init__(
        self,
        multi_limb: MultiLimbKinematics,
        *,
        config: PolicyShieldConfig | None = None,
        world_state: WorldState | None = None,
        group_names: Sequence[str] | None = None,
    ) -> None:
        self._multi_limb = multi_limb
        self._config = config or PolicyShieldConfig()
        self._world_state = world_state or WorldState()
        active_groups = (
            tuple(group_names) if group_names is not None else multi_limb.manipulator_group_names
        )
        if not active_groups:
            raise ValueError("MultiLimbPolicyShield requires at least one kinematic group")
        self._group_names = active_groups
        self._shields: dict[str, PolicyShield] = {
            gname: PolicyShield(
                multi_limb.solver_for_group(gname),
                config=self._config,
                world_state=self._world_state,
            )
            for gname in active_groups
        }
        self._joint_names = tuple(
            jname
            for gname in active_groups
            for jname in multi_limb.solver_for_group(gname).chain.joint_names
        )

    @property
    def multi_limb(self) -> MultiLimbKinematics:
        return self._multi_limb

    @property
    def group_names(self) -> tuple[str, ...]:
        return self._group_names

    @property
    def joint_names(self) -> tuple[str, ...]:
        return self._joint_names

    def reset(self) -> None:
        for shield in self._shields.values():
            shield.reset()

    def evaluate(
        self,
        chunk: PolicyActionChunk,
        observation: PolicyObservation,
        *,
        world_state: WorldState | None = None,
    ) -> ShieldEvaluation:
        """Validate a combined multi-limb policy chunk; fail closed on cross-arm collision."""
        t0 = perf_counter()
        active_world = world_state if world_state is not None else self._world_state
        expected_names = self._joint_names
        violations: list[ShieldViolation] = []

        def _fail_stop(
            *,
            min_clear: float = 0.0,
            manip: float = 0.0,
            peak_trq: float = 0.0,
            clipped: tuple[str, ...] = (),
            clips_count: int = 0,
        ) -> ShieldEvaluation:
            return ShieldEvaluation(
                verdict="safe_stop",
                safe_action_rad=None,
                safe_chunk_rad=(),
                clipped_joints=clipped,
                violations=tuple(violations),
                min_clearance_m=min_clear,
                manipulability=manip,
                peak_torque_ratio=peak_trq,
                latency_ms=(perf_counter() - t0) * 1000.0,
                consecutive_clips=clips_count,
                policy_id=chunk.policy_id,
            )

        if not chunk.actions_rad:
            violations.append(
                ShieldViolation(
                    code="chunk_empty",
                    joint_name=None,
                    measured=0.0,
                    limit=1.0,
                    message="multi-limb policy emitted an empty action chunk",
                )
            )
            return _fail_stop()

        if chunk.joint_names != expected_names:
            violations.append(
                ShieldViolation(
                    code="joint_mismatch",
                    joint_name=None,
                    measured=float(len(chunk.joint_names)),
                    limit=float(len(expected_names)),
                    message=(
                        f"multi-limb chunk joint_names {chunk.joint_names} do not match "
                        f"expected {expected_names}"
                    ),
                )
            )
            return _fail_stop()

        name_to_idx = {name: i for i, name in enumerate(expected_names)}
        per_group_evals: dict[str, ShieldEvaluation] = {}
        clipped_all: set[str] = set()
        min_clear_seen = float("inf")
        min_manip_seen = float("inf")
        peak_trq_seen = 0.0
        max_clips = 0

        for gname in self._group_names:
            g_joints = self._shields[gname].solver.chain.joint_names
            g_indices = [name_to_idx[j] for j in g_joints]
            sub_actions = tuple(
                tuple(step[idx] for idx in g_indices) for step in chunk.actions_rad
            )
            sub_chunk = PolicyActionChunk(
                joint_names=g_joints,
                actions_rad=sub_actions,
                dt_s=chunk.dt_s,
                policy_id=chunk.policy_id,
                step_index=chunk.step_index,
                timestamp_s=chunk.timestamp_s,
            )
            ev = self._shields[gname].evaluate(sub_chunk, observation, world_state=active_world)
            per_group_evals[gname] = ev
            violations.extend(ev.violations)
            clipped_all.update(ev.clipped_joints)
            min_clear_seen = min(min_clear_seen, ev.min_clearance_m)
            min_manip_seen = min(min_manip_seen, ev.manipulability)
            peak_trq_seen = max(peak_trq_seen, ev.peak_torque_ratio)
            max_clips = max(max_clips, ev.consecutive_clips)
            if ev.verdict == "safe_stop":
                return _fail_stop(
                    min_clear=min_clear_seen,
                    manip=min_manip_seen,
                    peak_trq=peak_trq_seen,
                    clipped=tuple(sorted(clipped_all)),
                    clips_count=max_clips,
                )

        # Reassemble safe steps and verify whole-tree cross-branch clearance on every step
        base_positions = self._multi_limb.default_joint_positions()
        for obs_name, obs_val in zip(
            observation.joint_names, observation.joint_positions_rad, strict=True
        ):
            if isfinite(obs_val):
                base_positions[obs_name] = float(obs_val)

        n_steps = len(chunk.actions_rad)
        combined_safe_steps: list[tuple[float, ...]] = []
        for s in range(n_steps):
            step_vec: list[float] = []
            full_q_map = dict(base_positions)
            for gname in self._group_names:
                g_joints = self._shields[gname].solver.chain.joint_names
                g_step = per_group_evals[gname].safe_chunk_rad[s]
                step_vec.extend(g_step)
                for jname, jval in zip(g_joints, g_step, strict=True):
                    full_q_map[jname] = jval

            tree_clear = self._multi_limb.compute_cross_branch_clearance(
                full_q_map,
                clearance_m=self._config.min_clearance_m,
            )
            min_clear_seen = min(min_clear_seen, tree_clear.min_clearance_m)
            if tree_clear.colliding:
                pair = tree_clear.closest_pair or ("branch_a", "branch_b")
                violations.append(
                    ShieldViolation(
                        code="collision_clearance",
                        joint_name=pair[0],
                        measured=round(tree_clear.min_clearance_m, 4),
                        limit=self._config.min_clearance_m,
                        message=(
                            f"cross-branch self-collision between {pair[0]} and {pair[1]} "
                            f"({tree_clear.min_clearance_mm:.1f} mm)"
                        ),
                    )
                )
                return _fail_stop(
                    min_clear=min_clear_seen,
                    manip=0.0 if min_manip_seen == float("inf") else min_manip_seen,
                    peak_trq=peak_trq_seen,
                    clipped=tuple(sorted(clipped_all)),
                    clips_count=max_clips,
                )
            combined_safe_steps.append(tuple(step_vec))

        verdict: ShieldVerdictKind = "clipped" if clipped_all else "allow"
        return ShieldEvaluation(
            verdict=verdict,
            safe_action_rad=combined_safe_steps[0],
            safe_chunk_rad=tuple(combined_safe_steps),
            clipped_joints=tuple(sorted(clipped_all)),
            violations=tuple(violations),
            min_clearance_m=0.0 if min_clear_seen == float("inf") else min_clear_seen,
            manipulability=0.0 if min_manip_seen == float("inf") else min_manip_seen,
            peak_torque_ratio=peak_trq_seen,
            latency_ms=(perf_counter() - t0) * 1000.0,
            consecutive_clips=max_clips,
            policy_id=chunk.policy_id,
        )
