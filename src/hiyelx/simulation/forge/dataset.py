"""Deterministic synthetic episode generator for HIYELX Forge (Sim-to-Real Data Flywheel).

Runs seeded Domain Randomization rollouts inside real MuJoCo physics and emits
LeRobot-compatible synchronized 50 Hz episodes containing proprioception
(positions, velocities, torques), 6-axis wrist F/T, contact telemetry, object
6-DOF poses, commanded actions, and automatic ``success`` / ``negative_edge_case``
labels.
"""

from __future__ import annotations

import json
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from math import degrees, sqrt
from pathlib import Path
from random import Random
from typing import Literal

from hiyelx.config.v2.models import RobotConfig
from hiyelx.kinematics.urdf import KinematicChain
from hiyelx.simulation.backend import (
    ControllerConfig,
    DynamicBodySpec,
    SceneConveyor,
    SceneObstacle,
    SimulationCommand,
    SimulationFaultTriggeredError,
)
from hiyelx.simulation.forge.backend import HIYELXForgeBackend
from hiyelx.simulation.forge.verifier import DomainRandomizationSpec

EpisodeOutcomeLabel = Literal["success", "negative_edge_case"]


@dataclass(frozen=True, slots=True)
class SyntheticEpisodeFrame:
    """One synchronized 50 Hz proprioception + F/T + action transition."""

    frame_index: int
    timestamp_s: float
    joint_positions_rad: tuple[float, ...]
    joint_velocities_rad_s: tuple[float, ...]
    joint_torques_nm: tuple[float, ...]
    action_target_rad: tuple[float, ...]
    wrist_ft_force_n: tuple[float, float, float]
    wrist_ft_torque_nm: tuple[float, float, float]
    contact_count: int
    max_contact_force_n: float

    def to_dict(self) -> dict[str, object]:
        return {
            "frame_index": self.frame_index,
            "timestamp_s": self.timestamp_s,
            "observation": {
                "state_positions_rad": list(self.joint_positions_rad),
                "state_velocities_rad_s": list(self.joint_velocities_rad_s),
                "state_torques_nm": list(self.joint_torques_nm),
                "wrist_ft_force_n": list(self.wrist_ft_force_n),
                "wrist_ft_torque_nm": list(self.wrist_ft_torque_nm),
                "contact_count": self.contact_count,
                "max_contact_force_n": self.max_contact_force_n,
            },
            "action": {
                "target_positions_rad": list(self.action_target_rad),
            },
        }


@dataclass(frozen=True, slots=True)
class SyntheticEpisodeRecord:
    """Complete seeded synthetic rollout produced by HIYELX Forge."""

    episode_id: str
    seed: int
    robot_id: str
    task_instruction: str
    control_hz: float
    label: EpisodeOutcomeLabel
    passed: bool
    failure_reason: str | None
    mass_multiplier: float
    friction_multiplier: float
    damping_multiplier: float
    rms_tracking_error_deg: float
    peak_torque_ratio_pct: float
    joint_names: tuple[str, ...]
    frames: tuple[SyntheticEpisodeFrame, ...]

    def to_dict(self) -> dict[str, object]:
        return {
            "schema": "hiyelx.synthetic_episode.v2",
            "episode_id": self.episode_id,
            "seed": self.seed,
            "robot_id": self.robot_id,
            "task_instruction": self.task_instruction,
            "control_hz": self.control_hz,
            "label": self.label,
            "passed": self.passed,
            "failure_reason": self.failure_reason,
            "randomization": {
                "mass_multiplier": self.mass_multiplier,
                "friction_multiplier": self.friction_multiplier,
                "damping_multiplier": self.damping_multiplier,
            },
            "metrics": {
                "rms_tracking_error_deg": self.rms_tracking_error_deg,
                "peak_torque_ratio_pct": self.peak_torque_ratio_pct,
                "frame_count": len(self.frames),
            },
            "joint_names": list(self.joint_names),
            "frames": [f.to_dict() for f in self.frames],
        }


@dataclass(frozen=True, slots=True)
class SyntheticDatasetBundle:
    """Batch of randomized synthetic episodes with aggregate quality counts."""

    robot_id: str
    task_instruction: str
    total_episodes: int
    success_count: int
    edge_case_count: int
    total_frames: int
    episodes: tuple[SyntheticEpisodeRecord, ...]
    exported_dir: str | None = None

    def to_summary_dict(self) -> dict[str, object]:
        return {
            "schema": "hiyelx.synthetic_dataset.v2",
            "robot_id": self.robot_id,
            "task_instruction": self.task_instruction,
            "total_episodes": self.total_episodes,
            "success_count": self.success_count,
            "edge_case_count": self.edge_case_count,
            "total_frames": self.total_frames,
            "exported_dir": self.exported_dir,
            "episodes": [
                {
                    "episode_id": ep.episode_id,
                    "seed": ep.seed,
                    "label": ep.label,
                    "passed": ep.passed,
                    "failure_reason": ep.failure_reason,
                    "frame_count": len(ep.frames),
                    "rms_tracking_error_deg": ep.rms_tracking_error_deg,
                    "peak_torque_ratio_pct": ep.peak_torque_ratio_pct,
                    "mass_multiplier": ep.mass_multiplier,
                    "friction_multiplier": ep.friction_multiplier,
                }
                for ep in self.episodes
            ],
        }


def generate_synthetic_episodes(
    config: RobotConfig,
    frames: Sequence[Mapping[str, float]],
    *,
    spec: DomainRandomizationSpec | None = None,
    dt: float = 0.02,
    kinematic_chain: KinematicChain | None = None,
    obstacles: tuple[SceneObstacle, ...] = (),
    conveyors: tuple[SceneConveyor, ...] = (),
    dynamic_bodies: tuple[DynamicBodySpec, ...] = (),
    controller: ControllerConfig | None = None,
    task_instruction: str = "Execute verified 50 Hz trajectory under physical randomization.",
    sensor_noise_enabled: bool = True,
    max_rms_error_deg: float = 12.0,
    max_torque_ratio_pct: float = 99.5,
    output_dir: Path | None = None,
) -> SyntheticDatasetBundle:
    """Roll out a trajectory across randomized Forge seeds and capture labeled episodes."""
    dr = spec or DomainRandomizationSpec()
    active_ctrl = controller or ControllerConfig()
    control_hz = round(1.0 / max(1e-4, dt), 2)
    records: list[SyntheticEpisodeRecord] = []

    for i in range(max(1, dr.seed_count)):
        seed = dr.base_seed + i
        rng = Random(seed)
        mass_mult = round(1.0 + rng.uniform(-dr.mass_scale_pct, dr.mass_scale_pct) / 100.0, 4)
        fric_mult = round(
            1.0 + rng.uniform(-dr.friction_scale_pct, dr.friction_scale_pct) / 100.0, 4
        )
        damp_mult = round(
            1.0 + rng.uniform(-dr.damping_scale_pct, dr.damping_scale_pct) / 100.0, 4
        )

        perturbed_bodies = tuple(
            DynamicBodySpec(
                id=b.id,
                label=b.label,
                shape=b.shape,
                position_xyz=(
                    b.position_xyz[0] + rng.uniform(-0.015, 0.015),
                    b.position_xyz[1] + rng.uniform(-0.015, 0.015),
                    b.position_xyz[2],
                ),
                size_xyz=b.size_xyz,
                mass_kg=max(0.02, b.mass_kg * mass_mult),
                friction=max(0.1, b.friction * fric_mult),
            )
            for b in dynamic_bodies
        )

        backend = HIYELXForgeBackend(
            config,
            kinematic_chain=kinematic_chain,
            obstacles=obstacles,
            conveyors=conveyors,
            dynamic_bodies=perturbed_bodies,
            controller=active_ctrl,
            floor_friction=max(0.2, 1.0 * fric_mult),
            joint_damping_scale=max(0.25, damp_mult),
            sensor_noise_enabled=sensor_noise_enabled,
            sensor_noise_seed=seed,
        )
        if frames:
            backend.set_joint_positions_direct(dict(frames[0]))

        ep_frames: list[SyntheticEpisodeFrame] = []
        sq_errors: list[float] = []
        peak_trq_ratio = 0.0
        failure_reason: str | None = None
        joint_names: tuple[str, ...] = ()

        for idx, target_frame in enumerate(frames):
            backend.write_command(SimulationCommand(joint_targets_rad=target_frame))
            try:
                state = backend.step(dt)
            except SimulationFaultTriggeredError as fault_err:
                failure_reason = f"fault:{fault_err.fault_kind}:{fault_err.reason}"
                break

            if not joint_names:
                joint_names = tuple(j.name for j in state.joints)

            pos_vec = tuple(round(j.position_rad, 6) for j in state.joints)
            vel_vec = tuple(round(j.velocity_rad_s, 6) for j in state.joints)
            trq_vec = tuple(round(j.torque_nm, 5) for j in state.joints)
            act_vec = tuple(
                round(target_frame.get(j.name, j.position_rad), 6) for j in state.joints
            )

            for j in state.joints:
                if j.name in target_frame:
                    err = abs(target_frame[j.name] - j.position_rad)
                    sq_errors.append(err * err)
                ratio = (abs(j.torque_nm) / max(1e-6, j.max_torque_nm)) * 100.0
                if ratio > peak_trq_ratio:
                    peak_trq_ratio = ratio

            wrist_force = (
                state.wrist_ft.force_xyz_n if state.wrist_ft is not None else (0.0, 0.0, 0.0)
            )
            wrist_torque = (
                state.wrist_ft.torque_xyz_nm if state.wrist_ft is not None else (0.0, 0.0, 0.0)
            )
            max_contact_n = max((c.normal_force_n for c in state.contacts), default=0.0)

            ep_frames.append(
                SyntheticEpisodeFrame(
                    frame_index=idx,
                    timestamp_s=round(state.sim_time_s, 5),
                    joint_positions_rad=pos_vec,
                    joint_velocities_rad_s=vel_vec,
                    joint_torques_nm=trq_vec,
                    action_target_rad=act_vec,
                    wrist_ft_force_n=wrist_force,
                    wrist_ft_torque_nm=wrist_torque,
                    contact_count=len(state.contacts),
                    max_contact_force_n=round(max_contact_n, 3),
                )
            )

        rms_deg = degrees(sqrt(sum(sq_errors) / len(sq_errors))) if sq_errors else 0.0
        if failure_reason is None:
            if rms_deg > max_rms_error_deg:
                failure_reason = f"rms_tracking_error {rms_deg:.2f} deg > {max_rms_error_deg:.2f}"
            elif peak_trq_ratio > max_torque_ratio_pct:
                failure_reason = (
                    f"peak_torque_ratio {peak_trq_ratio:.1f}% > {max_torque_ratio_pct:.1f}%"
                )

        passed = failure_reason is None
        label: EpisodeOutcomeLabel = "success" if passed else "negative_edge_case"
        records.append(
            SyntheticEpisodeRecord(
                episode_id=f"ep-{i:04d}-seed-{seed}",
                seed=seed,
                robot_id=config.robot.id,
                task_instruction=task_instruction,
                control_hz=control_hz,
                label=label,
                passed=passed,
                failure_reason=failure_reason,
                mass_multiplier=mass_mult,
                friction_multiplier=fric_mult,
                damping_multiplier=damp_mult,
                rms_tracking_error_deg=round(rms_deg, 3),
                peak_torque_ratio_pct=round(peak_trq_ratio, 2),
                joint_names=joint_names,
                frames=tuple(ep_frames),
            )
        )

    exported_str: str | None = None
    if output_dir is not None:
        out = Path(output_dir)
        ep_dir = out / "episodes"
        ep_dir.mkdir(parents=True, exist_ok=True)
        for idx, rec in enumerate(records):
            ep_path = ep_dir / f"episode_{idx:04d}.json"
            ep_path.write_text(
                json.dumps(rec.to_dict(), indent=2) + "\n",
                encoding="utf-8",
            )
        exported_str = str(out)

    success_count = sum(1 for r in records if r.passed)
    edge_count = len(records) - success_count
    total_frames = sum(len(r.frames) for r in records)
    bundle = SyntheticDatasetBundle(
        robot_id=config.robot.id,
        task_instruction=task_instruction,
        total_episodes=len(records),
        success_count=success_count,
        edge_case_count=edge_count,
        total_frames=total_frames,
        episodes=tuple(records),
        exported_dir=exported_str,
    )
    if output_dir is not None:
        (Path(output_dir) / "manifest.json").write_text(
            json.dumps(bundle.to_summary_dict(), indent=2) + "\n",
            encoding="utf-8",
        )
    return bundle
