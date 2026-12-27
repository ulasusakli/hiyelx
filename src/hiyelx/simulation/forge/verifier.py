"""Dynamic trajectory verification and seeded Domain Randomization for HIYELX Forge."""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from math import degrees, sqrt
from random import Random
from time import perf_counter
from typing import TYPE_CHECKING

from hiyelx.config.v2.models import RobotConfig
from hiyelx.design.physics_profile import PhysicsProfile
from hiyelx.kinematics.urdf import KinematicChain

if TYPE_CHECKING:
    from hiyelx.design.package import LoadedRobotDesign
from hiyelx.simulation.backend import (
    ControllerConfig,
    DynamicBodySpec,
    ForgeControllerKind,
    SceneConveyor,
    SceneObstacle,
    SimulationCommand,
    SimulationFaultTriggeredError,
)
from hiyelx.simulation.forge.backend import HIYELXForgeBackend


@dataclass(frozen=True, slots=True)
class DomainRandomizationSpec:
    """Seeded physical parameter perturbation bounds for sim-to-real verification."""

    mass_scale_pct: float = 15.0
    friction_scale_pct: float = 20.0
    damping_scale_pct: float = 15.0
    seed_count: int = 5
    base_seed: int = 42


@dataclass(frozen=True, slots=True)
class ForgeVerificationReport:
    """Dynamic feasibility scorecard produced by running a trajectory in HIYELX Forge."""

    passed: bool
    total_frames: int
    executed_frames: int
    rms_tracking_error_deg: float
    max_tracking_error_deg: float
    peak_torque_ratio_pct: float
    max_contact_force_n: float
    unintended_collisions: int
    safe_stopped: bool
    stopping_time_ms: float | None
    braking_overshoot_rad: float | None
    real_time_factor: float
    controller_architecture: ForgeControllerKind
    failure_reasons: tuple[str, ...] = ()

    def to_dict(self) -> dict[str, object]:
        return {
            "passed": self.passed,
            "total_frames": self.total_frames,
            "executed_frames": self.executed_frames,
            "rms_tracking_error_deg": self.rms_tracking_error_deg,
            "max_tracking_error_deg": self.max_tracking_error_deg,
            "peak_torque_ratio_pct": self.peak_torque_ratio_pct,
            "max_contact_force_n": self.max_contact_force_n,
            "unintended_collisions": self.unintended_collisions,
            "safe_stopped": self.safe_stopped,
            "stopping_time_ms": self.stopping_time_ms,
            "braking_overshoot_rad": self.braking_overshoot_rad,
            "real_time_factor": self.real_time_factor,
            "controller_architecture": self.controller_architecture,
            "failure_reasons": list(self.failure_reasons),
        }


@dataclass(frozen=True, slots=True)
class DomainRandomizationSummary:
    """Aggregated sim-to-real robustness summary across randomized Forge seeds."""

    total_runs: int
    passed_runs: int
    pass_rate_pct: float
    worst_rms_error_deg: float
    worst_torque_ratio_pct: float
    reports: tuple[ForgeVerificationReport, ...]

    def to_dict(self) -> dict[str, object]:
        return {
            "total_runs": self.total_runs,
            "passed_runs": self.passed_runs,
            "pass_rate_pct": self.pass_rate_pct,
            "worst_rms_error_deg": self.worst_rms_error_deg,
            "worst_torque_ratio_pct": self.worst_torque_ratio_pct,
            "reports": [r.to_dict() for r in self.reports],
        }


def verify_trajectory_in_forge(
    config: RobotConfig,
    frames: Sequence[Mapping[str, float]],
    *,
    dt: float = 0.02,
    kinematic_chain: KinematicChain | None = None,
    design: LoadedRobotDesign | None = None,
    physics_profile: PhysicsProfile | None = None,
    obstacles: tuple[SceneObstacle, ...] = (),
    conveyors: tuple[SceneConveyor, ...] = (),
    dynamic_bodies: tuple[DynamicBodySpec, ...] = (),
    controller: ControllerConfig | None = None,
    floor_friction: float = 1.0,
    joint_damping_scale: float = 1.0,
    max_rms_error_deg: float = 12.0,
    max_torque_ratio_pct: float = 99.5,
    measure_brake_stop: bool = True,
) -> ForgeVerificationReport:
    """Execute a planned joint trajectory through real MuJoCo dynamics and score feasibility."""
    active_ctrl = controller or ControllerConfig()
    backend = HIYELXForgeBackend(
        config,
        kinematic_chain=kinematic_chain,
        design=design,
        physics_profile=physics_profile,
        obstacles=obstacles,
        conveyors=conveyors,
        dynamic_bodies=dynamic_bodies,
        controller=active_ctrl,
        floor_friction=floor_friction,
        joint_damping_scale=joint_damping_scale,
    )
    if frames:
        backend.set_joint_positions_direct(dict(frames[0]))

    sq_errors: list[float] = []
    max_err_rad = 0.0
    peak_trq_ratio = 0.0
    max_contact_n = 0.0
    unintended_collisions = 0
    executed = 0
    safe_stopped = False
    failure_reasons: list[str] = []

    t_wall_start = perf_counter()
    for target_frame in frames:
        backend.write_command(SimulationCommand(joint_targets_rad=target_frame))
        try:
            state = backend.step(dt)
        except SimulationFaultTriggeredError as fault_err:
            safe_stopped = True
            failure_reasons.append(f"fault:{fault_err.fault_kind}:{fault_err.reason}")
            break
        executed += 1

        for j in state.joints:
            if j.name in target_frame:
                err = abs(target_frame[j.name] - j.position_rad)
                sq_errors.append(err * err)
                if err > max_err_rad:
                    max_err_rad = err
            ratio = (abs(j.torque_nm) / max(1e-6, j.max_torque_nm)) * 100.0
            if ratio > peak_trq_ratio:
                peak_trq_ratio = ratio

        for con in state.contacts:
            if con.normal_force_n > max_contact_n:
                max_contact_n = con.normal_force_n
            if con.body_a.startswith("obs_") or con.body_b.startswith("obs_"):
                unintended_collisions += 1

    wall_elapsed = max(1e-6, perf_counter() - t_wall_start)
    sim_duration = max(dt, executed * dt)
    rtf = round(sim_duration / wall_elapsed, 2)

    stopping_time_ms: float | None = None
    braking_overshoot_rad: float | None = None
    if measure_brake_stop and not safe_stopped:
        stopped_state = backend.safe_stop("verification brake check", physical_brake=True)
        stopping_time_ms = stopped_state.stopping_time_ms
        braking_overshoot_rad = stopped_state.braking_overshoot_rad

    rms_deg = degrees(sqrt(sum(sq_errors) / len(sq_errors))) if sq_errors else 0.0
    max_deg = degrees(max_err_rad)

    if rms_deg > max_rms_error_deg:
        failure_reasons.append(
            f"rms_tracking_error {rms_deg:.2f} deg > limit {max_rms_error_deg:.2f} deg"
        )
    if peak_trq_ratio > max_torque_ratio_pct:
        failure_reasons.append(
            f"peak_torque_ratio {peak_trq_ratio:.1f}% > limit {max_torque_ratio_pct:.1f}%"
        )
    if unintended_collisions > 0:
        failure_reasons.append(f"detected {unintended_collisions} obstacle contact events")

    return ForgeVerificationReport(
        passed=len(failure_reasons) == 0 and not safe_stopped,
        total_frames=len(frames),
        executed_frames=executed,
        rms_tracking_error_deg=round(rms_deg, 3),
        max_tracking_error_deg=round(max_deg, 3),
        peak_torque_ratio_pct=round(peak_trq_ratio, 2),
        max_contact_force_n=round(max_contact_n, 3),
        unintended_collisions=unintended_collisions,
        safe_stopped=safe_stopped,
        stopping_time_ms=stopping_time_ms,
        braking_overshoot_rad=braking_overshoot_rad,
        real_time_factor=rtf,
        controller_architecture=active_ctrl.architecture,
        failure_reasons=tuple(failure_reasons),
    )


def run_domain_randomization_suite(
    config: RobotConfig,
    frames: Sequence[Mapping[str, float]],
    *,
    spec: DomainRandomizationSpec | None = None,
    dt: float = 0.02,
    kinematic_chain: KinematicChain | None = None,
    design: LoadedRobotDesign | None = None,
    physics_profile: PhysicsProfile | None = None,
    obstacles: tuple[SceneObstacle, ...] = (),
    conveyors: tuple[SceneConveyor, ...] = (),
    dynamic_bodies: tuple[DynamicBodySpec, ...] = (),
    controller: ControllerConfig | None = None,
) -> DomainRandomizationSummary:
    """Verify trajectory robustness across deterministic randomized physics seeds."""
    dr = spec or DomainRandomizationSpec()
    eff_profile = (
        physics_profile
        if physics_profile is not None
        else (design.physics_profile if design is not None else None)
    )
    base_floor = (
        eff_profile.contact.floor_friction
        if (eff_profile is not None and eff_profile.contact.floor_friction is not None)
        else 1.0
    )
    reports: list[ForgeVerificationReport] = []

    for i in range(max(1, dr.seed_count)):
        rng = Random(dr.base_seed + i)
        mass_mult = 1.0 + rng.uniform(-dr.mass_scale_pct, dr.mass_scale_pct) / 100.0
        fric_mult = 1.0 + rng.uniform(-dr.friction_scale_pct, dr.friction_scale_pct) / 100.0
        damp_mult = 1.0 + rng.uniform(-dr.damping_scale_pct, dr.damping_scale_pct) / 100.0

        perturbed_bodies = tuple(
            DynamicBodySpec(
                id=b.id,
                label=b.label,
                shape=b.shape,
                position_xyz=b.position_xyz,
                size_xyz=b.size_xyz,
                mass_kg=max(0.02, b.mass_kg * mass_mult),
                friction=max(0.1, b.friction * fric_mult),
            )
            for b in dynamic_bodies
        )
        report = verify_trajectory_in_forge(
            config,
            frames,
            dt=dt,
            kinematic_chain=kinematic_chain,
            design=design,
            physics_profile=physics_profile,
            obstacles=obstacles,
            conveyors=conveyors,
            dynamic_bodies=perturbed_bodies,
            controller=controller,
            floor_friction=max(0.2, base_floor * fric_mult),
            joint_damping_scale=max(0.25, damp_mult),
            measure_brake_stop=(i == 0),
        )
        reports.append(report)

    passed_runs = sum(1 for r in reports if r.passed)
    total = len(reports)
    return DomainRandomizationSummary(
        total_runs=total,
        passed_runs=passed_runs,
        pass_rate_pct=round((passed_runs / total) * 100.0, 1) if total > 0 else 0.0,
        worst_rms_error_deg=max((r.rms_tracking_error_deg for r in reports), default=0.0),
        worst_torque_ratio_pct=max((r.peak_torque_ratio_pct for r in reports), default=0.0),
        reports=tuple(reports),
    )
