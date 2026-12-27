"""Tests for HIYELX Shield lease-based CommandArbitrator & safety precedence (Faz 2.3)."""

from __future__ import annotations

import asyncio
from collections.abc import Mapping
from math import isclose
from pathlib import Path

import pytest

from hiyelx.components import MotorCommand
from hiyelx.config.v2 import ComponentDefinition, RobotConfig, RobotMetadata
from hiyelx.core import ComponentCategory, ComponentRegistry
from hiyelx.design import write_lerobot_so101_twin
from hiyelx.kinematics import HIYELXSolver
from hiyelx.policy import (
    PolicyObservation,
    PolicyShield,
    PolicyShieldConfig,
)
from hiyelx.presets.sim import register_sim_presets
from hiyelx.resources import ResourceIdentity
from hiyelx.runtime import (
    ArbitratorError,
    CommandArbitrator,
    ControlLease,
    EStopActiveError,
    LeaseConflictError,
    LeaseExpiredError,
    LeasePreemptionDeniedError,
    LeaseRejectedError,
    LeaseSource,
    RuntimeOperations,
    RuntimeWatchdog,
    ShieldBlockedError,
    WatchdogBlockedError,
)


class _ManualClock:
    def __init__(self, start_s: float = 100.0) -> None:
        self.now_s = start_s

    def __call__(self) -> float:
        return self.now_s


@pytest.mark.asyncio
async def test_concurrent_lease_race_grants_single_active_writer() -> None:
    arb = CommandArbitrator()
    sources: tuple[LeaseSource, ...] = (
        "operator_jog",
        "sdk_program",
        "motion_executor",
        "cortex_policy",
    )

    async def _try_acquire(idx: int) -> ControlLease | None:
        try:
            return await arb.acquire_lease(
                f"writer-{idx}",
                sources[idx % len(sources)],
                ttl_s=5.0,
                preempt=False,
            )
        except LeaseConflictError:
            return None

    results = await asyncio.gather(*(_try_acquire(i) for i in range(12)))
    winners = [r for r in results if r is not None]
    assert len(winners) == 1
    assert winners[0].generation == 1
    assert arb.status().rejected_count == 11

    dispatched: list[tuple[str, MotorCommand]] = []

    async def _dispatch_motor(mid: str, cmd: MotorCommand) -> None:
        dispatched.append((mid, cmd))

    # Non-holder fails closed
    with pytest.raises(LeaseRejectedError):
        await arb.dispatch_motor_command(
            "forged-token",
            "j1",
            MotorCommand.position(0.2),
            dispatch_callback=_dispatch_motor,
        )
    assert dispatched == []

    # Sole winner dispatches cleanly
    res = await arb.dispatch_motor_command(
        winners[0].token,
        "j1",
        MotorCommand.position(0.2),
        dispatch_callback=_dispatch_motor,
    )
    assert res.owner_id == winners[0].owner_id
    assert len(dispatched) == 1


@pytest.mark.asyncio
async def test_preemption_priority_hierarchy_and_stale_lease_rejection() -> None:
    arb = CommandArbitrator()
    policy_lease = await arb.acquire_lease("act-vla", "cortex_policy", ttl_s=5.0)

    # Lower or equal non-preempt fails closed
    with pytest.raises(LeaseConflictError):
        await arb.acquire_lease("prog-1", "sdk_program", ttl_s=5.0, preempt=False)

    # Operator jog preempts policy cleanly (priority 80 > 30)
    op_lease = await arb.acquire_lease("studio-op", "operator_jog", ttl_s=5.0, preempt=True)
    assert op_lease.generation == policy_lease.generation + 1

    # Revoked policy token fails closed immediately
    async def _noop(_targets: Mapping[str, float]) -> None:
        return None

    with pytest.raises(LeaseRejectedError):
        await arb.dispatch_joint_targets(
            policy_lease.token,
            {"j1": 0.1},
            dispatch_callback=_noop,
        )

    # Policy CANNOT preempt human operator jog (priority 30 < 80)
    with pytest.raises(LeasePreemptionDeniedError):
        await arb.acquire_lease("act-vla", "cortex_policy", ttl_s=5.0, preempt=True)

    # Clean release frees ownership
    assert await arb.release_lease("wrong-token") is False
    assert await arb.release_lease(op_lease.token) is True
    assert arb.status().active_owner_id is None


@pytest.mark.asyncio
async def test_lease_ttl_expiration_renewal_and_auto_safe_stop() -> None:
    clock = _ManualClock(start_s=50.0)
    safe_stops: list[str] = []

    async def _on_stop(reason: str) -> None:
        safe_stops.append(reason)

    arb = CommandArbitrator(
        safe_stop_callback=_on_stop,
        clock=clock,
        safe_stop_on_lease_expiry=True,
    )
    lease = await arb.acquire_lease("motion-exec", "motion_executor", ttl_s=1.0)

    # Renew extends deadline before expiry
    clock.now_s = 50.8
    renewed = await arb.renew_lease(lease.token, ttl_s=1.0)
    assert isclose(renewed.expires_monotonic_s, 51.8)

    # Advance past renewed deadline -> auto-revokes & calls safe_stop
    clock.now_s = 52.0

    async def _noop(_targets: Mapping[str, float]) -> None:
        return None

    with pytest.raises(LeaseExpiredError):
        await arb.dispatch_joint_targets(
            renewed.token,
            {"j1": 0.1},
            dispatch_callback=_noop,
        )
    assert len(safe_stops) == 1
    assert "expired" in safe_stops[0]
    assert any(rec.action == "lease_expired" for rec in arb.audit_log)


@pytest.mark.asyncio
async def test_estop_and_watchdog_override_active_leases() -> None:
    clock = _ManualClock(start_s=10.0)
    stop_events: list[str] = []

    async def _arb_stop(reason: str) -> None:
        stop_events.append(f"arb:{reason}")

    async def _wd_stop(reason: str, _detail: str) -> None:
        stop_events.append(f"wd:{reason}")

    wd = RuntimeWatchdog(timeout_ms=50.0, on_trip=_wd_stop, clock=clock)
    wd.arm()
    arb = CommandArbitrator(watchdog=wd, safe_stop_callback=_arb_stop, clock=clock)

    lease = await arb.acquire_lease("op-1", "operator_jog", ttl_s=10.0)

    # Active dispatch pets watchdog
    clock.now_s = 10.03

    async def _noop_motor(_mid: str, _cmd: MotorCommand) -> None:
        return None

    await arb.dispatch_motor_command(
        lease.token, "j1", MotorCommand.position(0.1), dispatch_callback=_noop_motor
    )
    assert not wd.tripped

    # Hardware E-Stop latches highest priority and revokes lease
    await arb.trigger_estop("operator hit E-Stop button")
    assert arb.estop_active is True
    assert any("E-Stop" in e for e in stop_events)

    with pytest.raises(EStopActiveError):
        await arb.dispatch_motor_command(
            lease.token, "j1", MotorCommand.position(0.2), dispatch_callback=_noop_motor
        )
    with pytest.raises(EStopActiveError):
        await arb.acquire_lease("op-2", "operator_jog", ttl_s=5.0)

    # Explicit clear restores normal operation
    await arb.clear_estop(operator_id="alice")
    assert arb.estop_active is False
    lease2 = await arb.acquire_lease("op-2", "operator_jog", ttl_s=10.0)

    # Advance past watchdog heartbeat timeout (50 ms) -> Watchdog blocks dispatch
    clock.now_s = 10.20
    with pytest.raises(WatchdogBlockedError):
        await arb.dispatch_motor_command(
            lease2.token, "j1", MotorCommand.position(0.3), dispatch_callback=_noop_motor
        )
    assert wd.tripped is True

    # Cannot clear E-Stop while watchdog remains tripped
    await arb.trigger_estop("secondary stop")
    with pytest.raises(WatchdogBlockedError):
        await arb.clear_estop(operator_id="alice")


@pytest.mark.asyncio
async def test_arbitrator_integrates_live_policy_shield_allow_clip_and_block(
    tmp_path: Path,
) -> None:
    so101 = write_lerobot_so101_twin(tmp_path / "so101")
    chain = so101.extract_group_chain("arm")
    solver = HIYELXSolver(chain)
    shield = PolicyShield(
        solver,
        config=PolicyShieldConfig(
            max_joint_step_rad=0.15,
            clip_soft_violations=True,
            max_consecutive_clips=5,
        ),
    )

    safe_stops: list[str] = []

    async def _on_stop(reason: str) -> None:
        safe_stops.append(reason)

    arb = CommandArbitrator(policy_shield=shield, safe_stop_callback=_on_stop)
    lease = await arb.acquire_lease("smolvla-policy", "cortex_policy", ttl_s=5.0)

    joint_names = chain.joint_names
    home_q = (0.10, 0.45, -0.65, 0.30, 0.05)
    obs = PolicyObservation(
        timestamp_s=0.0,
        joint_names=joint_names,
        joint_positions_rad=home_q,
        joint_velocities_rad_s=(0.0,) * len(joint_names),
        joint_torques_nm=(0.0,) * len(joint_names),
    )
    dispatched: list[dict[str, float]] = []

    async def _apply(targets: Mapping[str, float]) -> None:
        dispatched.append(dict(targets))

    # 1. Missing observation fails closed when PolicyShield is attached
    with pytest.raises(ArbitratorError, match="PolicyObservation is required"):
        await arb.dispatch_joint_targets(
            lease.token,
            dict(zip(joint_names, home_q, strict=True)),
            dispatch_callback=_apply,
        )

    # 2. Nominal small motion from non-singular pose -> allowed verbatim
    nominal = {
        name: (home_q[i] + (0.01 if i == 0 else 0.0))
        for i, name in enumerate(joint_names)
    }
    r_allow = await arb.dispatch_joint_targets(
        lease.token, nominal, dispatch_callback=_apply, observation=obs
    )
    assert r_allow.verdict == "allow"
    assert isclose(dispatched[-1][joint_names[0]], home_q[0] + 0.01, abs_tol=1e-6)

    # 3. Oversized step (> 0.15 rad) -> clipped safely by PolicyShield
    oversized = {
        name: (home_q[i] + (0.45 if i == 0 else 0.0))
        for i, name in enumerate(joint_names)
    }
    r_clip = await arb.dispatch_joint_targets(
        lease.token, oversized, dispatch_callback=_apply, observation=obs
    )
    assert r_clip.verdict == "clipped"
    assert dispatched[-1][joint_names[0]] < home_q[0] + 0.45
    assert arb.status().shield_clip_count == 1

    # 4. Hard torque violation in observation -> PolicyShield blocks & triggers safe_stop
    bad_obs = PolicyObservation(
        timestamp_s=0.02,
        joint_names=joint_names,
        joint_positions_rad=home_q,
        joint_velocities_rad_s=(0.0,) * len(joint_names),
        joint_torques_nm=(99.0,) * len(joint_names),
    )
    with pytest.raises(ShieldBlockedError) as caught:
        await arb.dispatch_joint_targets(
            lease.token, nominal, dispatch_callback=_apply, observation=bad_obs
        )
    assert caught.value.evaluation.verdict == "safe_stop"
    assert arb.status().shield_block_count == 1
    assert arb.status().active_owner_id is None
    assert len(safe_stops) == 1


@pytest.mark.asyncio
async def test_runtime_operations_binds_arbitrator_without_leaking_tokens() -> None:
    registry = ComponentRegistry()
    register_sim_presets(registry)
    cfg = RobotConfig(
        backend="sim",
        physics_engine="kinematic",
        robot=RobotMetadata(id="arb-bot", name="Arbitrated Bot", version="2.0.0"),
        components=[
            ComponentDefinition(
                id=ResourceIdentity("j1"),
                category=ComponentCategory.ACTUATOR,
                model="sim.servo",
                settings={
                    "min_angle_deg": -90.0,
                    "max_angle_deg": 90.0,
                    "max_speed_deg_per_s": 120.0,
                    "max_torque_nm": 2.0,
                },
            )
        ],
    )
    ops = RuntimeOperations(cfg, registry)
    arb = ops.create_command_arbitrator()
    await ops.start()
    lease = await arb.acquire_lease("sdk-app", "sdk_program", ttl_s=10.0)

    snap = ops.snapshot()
    assert snap.arbitrator_status is not None
    assert snap.arbitrator_status.active_owner_id == "sdk-app"
    assert snap.arbitrator_status.active_token_hint == lease.token_hint
    # Secret bearer token must NEVER leak into read-only snapshot repr
    assert lease.token not in repr(snap)

    await arb.trigger_estop("test stop")
    snap2 = ops.snapshot()
    assert snap2.arbitrator_status is not None
    assert snap2.arbitrator_status.estop_active is True
    await ops.shutdown()
