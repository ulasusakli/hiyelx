"""Consent-gated ``Pulse -> Forge -> Physical SO-101`` bench parity validation harness.

Executes one unchanged joint-space program across ``HIYELX Pulse`` (50 Hz kinematic twin),
``HIYELX Forge`` (500 Hz MuJoCo dynamics), and a Feetech STS3215 ``SyncBusTransport``
(real energized bench or deterministic ``FakeFeetechBus``), gating every hardware write
through ``PolicyShield`` + ``CommandArbitrator`` and guaranteeing torque-disable cleanup.

Note: HIYELX bench gates are best-effort engineering controls and do not replace a
physical hardware E-Stop or certified functional safety system.
"""

from __future__ import annotations

import asyncio
from collections.abc import Mapping, Sequence
from contextlib import suppress
from dataclasses import dataclass
from math import isfinite
from typing import TYPE_CHECKING

from hiyelx.acceptance.config import PHYSICAL_OPERATION_CONSENT
from hiyelx.acceptance.errors import (
    HardwareAcceptanceError,
    MovementNotAuthorizedError,
    PhysicalConsentRequiredError,
)
from hiyelx.components import MotorCommand, SyncBusTransport
from hiyelx.design.hub_twins import (
    SO101_V2_FEETECH_BUS_IDS,
    generate_so101_feetech_config,
)
from hiyelx.kinematics import HIYELXSolver, KinematicChain
from hiyelx.policy.contracts import PolicyObservation
from hiyelx.policy.shield import PolicyShield, PolicyShieldConfig
from hiyelx.runtime import CommandArbitrator
from hiyelx.simulation.backend import (
    InvalidSimulationStepError,
    KinematicSimulationBackend,
)
from hiyelx.simulation.forge.hil import (
    HilComparisonReport,
    HilTraceSourceKind,
    HilTrajectorySample,
    HilTrajectoryTrace,
    compare_trace_in_forge,
    record_trace_from_backend,
)

if TYPE_CHECKING:
    from hiyelx.design.package import LoadedRobotDesign


@dataclass(frozen=True, slots=True)
class BenchSafetyConsent:
    """Explicit operator consent and physical cutoff prerequisites before energized motion."""

    physical_operation_consent: str | None
    secured_workspace_confirmed: bool = False
    hardware_cutoff_accessible: bool = False
    max_joint_step_rad: float = 0.25

    def verify(self) -> None:
        if self.physical_operation_consent != PHYSICAL_OPERATION_CONSENT:
            raise PhysicalConsentRequiredError()
        if not self.secured_workspace_confirmed or not self.hardware_cutoff_accessible:
            raise MovementNotAuthorizedError()
        if not isfinite(self.max_joint_step_rad) or not (0.01 <= self.max_joint_step_rad <= 0.35):
            raise HardwareAcceptanceError(
                "bench max_joint_step_rad must be finite and within [0.01, 0.35] rad"
            )


@dataclass(frozen=True, slots=True)
class BenchParityReport:
    """Evidence bundle comparing unchanged program execution across Pulse, Forge, and Hardware."""

    robot_id: str
    steps_executed: int
    pulse_completed: bool
    forge_completed: bool
    hardware_completed: bool
    torque_disabled_on_exit: bool
    shield_allow_count: int
    shield_clipped_count: int
    shield_blocked: bool
    stop_reason: str | None
    hardware_trace: HilTrajectoryTrace | None
    hil_comparison: HilComparisonReport | None
    safety_disclaimer: str = (
        "Best-effort engineering validation baseline; not certified functional safety."
    )

    def to_dict(self) -> dict[str, object]:
        return {
            "forge_completed": self.forge_completed,
            "hardware_completed": self.hardware_completed,
            "hil_comparison": (
                self.hil_comparison.to_dict() if self.hil_comparison is not None else None
            ),
            "pulse_completed": self.pulse_completed,
            "robot_id": self.robot_id,
            "safety_disclaimer": self.safety_disclaimer,
            "shield_allow_count": self.shield_allow_count,
            "shield_blocked": self.shield_blocked,
            "shield_clipped_count": self.shield_clipped_count,
            "steps_executed": self.steps_executed,
            "stop_reason": self.stop_reason,
            "torque_disabled_on_exit": self.torque_disabled_on_exit,
        }


async def run_so101_bench_parity(
    design: LoadedRobotDesign,
    bus: SyncBusTransport,
    command_frames: Sequence[Mapping[str, float]],
    *,
    consent: BenchSafetyConsent,
    dt_s: float = 0.02,
    bus_id_map: Mapping[str, int] = SO101_V2_FEETECH_BUS_IDS,
    max_rmse_deg: float = 5.0,
    pace_realtime: bool = False,
    run_pulse_preflight: bool = True,
    trace_source_kind: HilTraceSourceKind = "physical_bench",
) -> BenchParityReport:
    """Run one unchanged trajectory across ``Pulse -> Forge -> SO-101 Hardware SyncBus``."""
    consent.verify()
    if len(command_frames) < 2:
        raise HardwareAcceptanceError("bench parity requires at least 2 trajectory frames")

    chain = KinematicChain.from_urdf_file(design.root_dir / design.manifest.urdf)
    solver = HIYELXSolver(chain)
    joint_names = chain.joint_names
    ordered_bus_ids = [bus_id_map[name] for name in joint_names]

    sim_cfg = generate_so101_feetech_config(design, backend="sim")

    # 1. Execute unchanged trajectory in HIYELX Pulse (50 Hz zero-dependency kinematic twin)
    pulse_completed = False
    if run_pulse_preflight:
        pulse = KinematicSimulationBackend.from_config(sim_cfg, design=design)
        try:
            _ = record_trace_from_backend(
                pulse,
                joint_names,
                command_frames,
                dt_s=dt_s,
                robot_id="so-101-pulse",
                source_kind="synthetic_reference",
            )
            pulse_completed = True
        except InvalidSimulationStepError as exc:
            return BenchParityReport(
                robot_id="so-101",
                steps_executed=0,
                pulse_completed=False,
                forge_completed=False,
                hardware_completed=False,
                torque_disabled_on_exit=True,
                shield_allow_count=0,
                shield_clipped_count=0,
                shield_blocked=True,
                stop_reason=f"pulse preflight rejected trajectory before hardware open: {exc}",
                hardware_trace=None,
                hil_comparison=None,
            )

    # 2. Execute unchanged trajectory on hardware SyncBus gated by PolicyShield + CommandArbitrator
    shield = PolicyShield(
        solver,
        config=PolicyShieldConfig(
            max_joint_step_rad=consent.max_joint_step_rad,
            max_acceleration_rad_s2=60.0,
            min_clearance_m=0.015,
        ),
    )
    arbitrator = CommandArbitrator(policy_shield=shield)
    lease = await arbitrator.acquire_lease("so101-bench", source="sdk_program", ttl_s=30.0)

    samples: list[HilTrajectorySample] = []
    steps_executed = 0
    allow_count = 0
    clipped_count = 0
    shield_blocked = False
    stop_reason: str | None = None
    torque_disabled = False
    last_dispatched_tuple: tuple[float, ...] | None = None

    await bus.open()
    try:
        for bid in ordered_bus_ids:
            if not await bus.ping(bid):
                raise HardwareAcceptanceError(
                    f"SO-101 actuator bus_id={bid} did not answer ping"
                )

        for idx, frame in enumerate(command_frames):
            states_before = await bus.sync_read_states(ordered_bus_ids)
            obs = PolicyObservation(
                timestamp_s=round(idx * dt_s, 6),
                joint_names=joint_names,
                joint_positions_rad=tuple(
                    states_before[bus_id_map[n]].angular_position_radians for n in joint_names
                ),
                joint_velocities_rad_s=tuple(
                    states_before[bus_id_map[n]].angular_velocity_radians_per_second
                    for n in joint_names
                ),
                joint_torques_nm=tuple(
                    states_before[bus_id_map[n]].torque_nm or 0.0 for n in joint_names
                ),
            )
            requested = {
                n: float(frame.get(n, obs.joint_positions_rad[i]))
                for i, n in enumerate(joint_names)
            }

            async def _write_bus(safe_targets: Mapping[str, float]) -> None:
                cmds = {
                    bus_id_map[n]: MotorCommand.position(safe_targets[n], max_velocity_rad_s=2.0)
                    for n in joint_names
                }
                await bus.sync_write_commands(cmds)

            try:
                dispatch_res = await arbitrator.dispatch_joint_targets(
                    lease.token,
                    requested,
                    dispatch_callback=_write_bus,
                    observation=obs,
                    dt_s=dt_s,
                )
            except Exception as exc:
                shield_blocked = True
                stop_reason = str(exc)
                break

            if dispatch_res.verdict == "allow":
                allow_count += 1
            else:
                clipped_count += 1
            steps_executed += 1
            last_dispatched_tuple = tuple(
                dispatch_res.dispatched_targets_rad[n] for n in joint_names
            )
            samples.append(
                HilTrajectorySample(
                    timestamp_s=round(idx * dt_s, 6),
                    command_positions_rad=last_dispatched_tuple,
                    measured_positions_rad=obs.joint_positions_rad,
                    measured_velocities_rad_s=obs.joint_velocities_rad_s,
                    measured_torques_nm=obs.joint_torques_nm,
                )
            )

            if pace_realtime:
                await asyncio.sleep(dt_s)

        if steps_executed >= 1 and last_dispatched_tuple is not None:
            states_final = await bus.sync_read_states(ordered_bus_ids)
            samples.append(
                HilTrajectorySample(
                    timestamp_s=round(steps_executed * dt_s, 6),
                    command_positions_rad=last_dispatched_tuple,
                    measured_positions_rad=tuple(
                        states_final[bus_id_map[n]].angular_position_radians for n in joint_names
                    ),
                    measured_velocities_rad_s=tuple(
                        states_final[bus_id_map[n]].angular_velocity_radians_per_second
                        for n in joint_names
                    ),
                    measured_torques_nm=tuple(
                        states_final[bus_id_map[n]].torque_nm or 0.0 for n in joint_names
                    ),
                )
            )
    finally:
        with suppress(Exception):
            await bus.sync_disable_torque(ordered_bus_ids)
            torque_disabled = True
        with suppress(Exception):
            await bus.close()

    # 3. Replay recorded hardware trace inside 500 Hz HIYELX Forge to produce Real-to-Sim RMSE
    hw_trace: HilTrajectoryTrace | None = None
    hil_report: HilComparisonReport | None = None
    forge_completed = False
    if len(samples) >= 2:
        hw_trace = HilTrajectoryTrace(
            robot_id="so-101-bench",
            joint_names=joint_names,
            dt_s=dt_s,
            samples=tuple(samples),
            source_kind=trace_source_kind,
            notes="Recorded via consent-gated SO-101 bench parity harness.",
        )
        hil_report = compare_trace_in_forge(
            hw_trace,
            sim_cfg,
            design=design,
            physics_profile=design.physics_profile,
            max_rmse_deg=max_rmse_deg,
        )
        forge_completed = True

    return BenchParityReport(
        robot_id="so-101",
        steps_executed=steps_executed,
        pulse_completed=pulse_completed,
        forge_completed=forge_completed,
        hardware_completed=not shield_blocked and steps_executed == len(command_frames),
        torque_disabled_on_exit=torque_disabled,
        shield_allow_count=allow_count,
        shield_clipped_count=clipped_count,
        shield_blocked=shield_blocked,
        stop_reason=stop_reason,
        hardware_trace=hw_trace,
        hil_comparison=hil_report,
    )
