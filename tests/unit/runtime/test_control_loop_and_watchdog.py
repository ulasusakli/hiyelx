"""Tests for HIYELX Kernel MonotonicControlLoop, RuntimeWatchdog, and unified v2/v3 operations."""

from __future__ import annotations

import asyncio
from math import isclose

import pytest

from hiyelx.components import Motor, MotorCommand, MotorState
from hiyelx.config.v2 import ComponentDefinition, RobotConfig, RobotMetadata, RuntimeSettings
from hiyelx.config.v3 import load_machine_config_v3_from_str
from hiyelx.core import ComponentCapability, ComponentCategory, ComponentRegistry
from hiyelx.presets.sim import register_sim_presets
from hiyelx.resources import ResourceIdentity
from hiyelx.runtime import (
    ControlLoopConfig,
    ControlLoopError,
    LocalEventRecorder,
    LoopTickTelemetry,
    MonotonicControlLoop,
    RuntimeEventOperation,
    RuntimeManagerState,
    RuntimeOperations,
    WatchdogTriggeredError,
)


class _FakeClock:
    def __init__(self, start_s: float = 1000.0, wake_overshoot_s: float = 0.0) -> None:
        self.now_s = start_s
        self.wake_overshoot_s = wake_overshoot_s

    def __call__(self) -> float:
        return self.now_s

    async def sleep(self, duration_s: float) -> None:
        self.now_s += max(0.0, duration_s) + self.wake_overshoot_s


class _RecordingMotor(Motor):
    def __init__(self, identity: ResourceIdentity, stop_log: list[str]) -> None:
        super().__init__(identity)
        self._stop_log = stop_log
        self._motor_state = MotorState(0.0, 0.0)

    async def _apply_command(self, command: MotorCommand) -> None:
        if command == MotorCommand.zero_velocity():
            self._stop_log.append(f"stop:{self.identity.value}")
        self._motor_state = MotorState(0.0, command.angular_velocity_radians_per_second)

    async def _read_state(self) -> MotorState:
        return self._motor_state


def test_control_loop_config_fail_closed_validation() -> None:
    with pytest.raises(ControlLoopError):
        ControlLoopConfig(rate_hz=0.0)
    with pytest.raises(ControlLoopError):
        ControlLoopConfig(rate_hz=600.0)
    with pytest.raises(ControlLoopError):
        ControlLoopConfig(max_consecutive_overruns=0)
    with pytest.raises(ControlLoopError):
        ControlLoopConfig(watchdog_timeout_ms=0.0)
    with pytest.raises(ControlLoopError):
        ControlLoopConfig(overrun_grace_ms=-0.1)
    with pytest.raises(ControlLoopError):
        ControlLoopConfig(stats_window_size=4)


@pytest.mark.asyncio
async def test_monotonic_loop_zero_cumulative_drift_at_50hz_and_100hz() -> None:
    # Simulate 0.8 ms OS wake-up overshoot on every sleep; drift must NOT accumulate!
    clock = _FakeClock(start_s=100.0, wake_overshoot_s=0.0008)
    scheduled_times: list[float] = []

    async def tick(t: LoopTickTelemetry) -> None:
        scheduled_times.append(t.scheduled_monotonic_s)
        clock.now_s += 0.002  # 2 ms callback work
        loop.pet_watchdog()

    loop = MonotonicControlLoop(
        ControlLoopConfig(rate_hz=50.0, watchdog_timeout_ms=100.0),
        tick,
        clock=clock,
        sleeper=clock.sleep,
    )
    stats = await loop.run(max_ticks=200)
    assert stats.total_ticks == 200
    assert stats.overrun_count == 0
    assert stats.watchdog_tripped is False
    # Exact anchor spacing over 200 ticks (zero cumulative drift)
    assert isclose(scheduled_times[-1] - scheduled_times[0], 199 * 0.02, abs_tol=1e-9)
    assert isclose(stats.p50_jitter_ms, 0.8, abs_tol=0.05)
    assert isclose(stats.p99_jitter_ms, 0.8, abs_tol=0.05)
    assert isclose(stats.mean_execution_ms, 2.0, abs_tol=0.05)

    # Also verify 100 Hz (10 ms period)
    clock_100 = _FakeClock(start_s=500.0, wake_overshoot_s=0.0002)
    sched_100: list[float] = []

    async def tick_100(t: LoopTickTelemetry) -> None:
        sched_100.append(t.scheduled_monotonic_s)
        clock_100.now_s += 0.001
        loop_100.pet_watchdog()

    loop_100 = MonotonicControlLoop(
        ControlLoopConfig(rate_hz=100.0, watchdog_timeout_ms=50.0),
        tick_100,
        clock=clock_100,
        sleeper=clock_100.sleep,
    )
    stats_100 = await loop_100.run(max_ticks=100)
    assert stats_100.total_ticks == 100
    assert isclose(stats_100.period_ms, 10.0)
    assert isclose(sched_100[-1] - sched_100[0], 99 * 0.01, abs_tol=1e-9)


@pytest.mark.asyncio
async def test_watchdog_heartbeat_timeout_triggers_reverse_dag_safe_stop_under_20ms() -> None:
    stop_log: list[str] = []
    registry = ComponentRegistry()
    caps = (
        ComponentCapability.CAN_SET_VELOCITY,
        ComponentCapability.HAS_ANGULAR_POSITION,
        ComponentCapability.HAS_ANGULAR_VELOCITY,
    )
    registry.register(
        "test.rec_motor",
        ComponentCategory.ACTUATOR,
        caps,
        lambda d: _RecordingMotor(d.id, stop_log),
    )

    cfg = RobotConfig(
        backend="sim",
        physics_engine="kinematic",
        robot=RobotMetadata(id="wd-bot", name="Watchdog Test Bot", version="2.0.0"),
        runtime=RuntimeSettings(tick_rate_hz=50),
        components=[
            ComponentDefinition(
                id=ResourceIdentity("motor_a"),
                category=ComponentCategory.ACTUATOR,
                model="test.rec_motor",
            ),
            ComponentDefinition(
                id=ResourceIdentity("motor_b"),
                category=ComponentCategory.ACTUATOR,
                model="test.rec_motor",
                depends_on=(ResourceIdentity("motor_a"),),
            ),
        ],
    )
    ext_sink = LocalEventRecorder()
    ops = RuntimeOperations(cfg, registry, event_sink=ext_sink)
    await ops.start()

    tick_count = 0

    async def tick(_t: LoopTickTelemetry) -> None:
        nonlocal tick_count
        tick_count += 1
        # Pet only on first tick, then simulate stalled controller writer
        if tick_count == 1:
            loop.pet_watchdog()

    loop = ops.create_control_loop(
        tick,
        config=ControlLoopConfig(
            rate_hz=100.0,
            watchdog_timeout_ms=35.0,
            max_consecutive_overruns=5,
        ),
    )
    stats = await loop.run(max_ticks=30)

    assert stats.watchdog_tripped is True
    assert stats.watchdog_reason == "heartbeat_timeout"
    assert stats.watchdog_trip_latency_ms is not None
    # Exit criterion: watchdog triggers reverse-DAG safe_stop() in < 20 ms
    assert stats.watchdog_trip_latency_ms < 20.0
    assert stop_log == ["stop:motor_b", "stop:motor_a"]

    snap = ops.snapshot()
    assert snap.config_schema_version == "2"
    assert snap.loop_stats is not None
    assert snap.loop_stats.watchdog_tripped is True
    assert any(e.operation is RuntimeEventOperation.SAFE_STOP for e in snap.events)
    assert len(ext_sink.events) == len(snap.events)

    await ops.shutdown()


@pytest.mark.asyncio
async def test_watchdog_overrun_budget_transient_recovery_and_tick_exception() -> None:
    clock = _FakeClock(start_s=10.0)
    safe_stop_reasons: list[str] = []

    async def on_safe_stop(reason: str, _detail: str) -> None:
        safe_stop_reasons.append(reason)

    # 1. Transient single overrun recovers without tripping when budget=3
    idx_transient = 0

    async def transient_tick(_t: LoopTickTelemetry) -> None:
        nonlocal idx_transient
        idx_transient += 1
        if idx_transient == 2:
            clock.now_s += 0.025  # 25 ms > 20 ms period (1 overrun)
        else:
            clock.now_s += 0.002
        loop_ok.pet_watchdog()

    loop_ok = MonotonicControlLoop(
        ControlLoopConfig(rate_hz=50.0, max_consecutive_overruns=3, watchdog_timeout_ms=200.0),
        transient_tick,
        safe_stop_callback=on_safe_stop,
        clock=clock,
        sleeper=clock.sleep,
    )
    ok_stats = await loop_ok.run(max_ticks=6)
    assert ok_stats.overrun_count == 1
    assert ok_stats.consecutive_overruns == 0
    assert ok_stats.watchdog_tripped is False
    assert safe_stop_reasons == []

    # 2. Three consecutive overruns exceed budget -> trips watchdog
    async def slow_tick(_t: LoopTickTelemetry) -> None:
        clock.now_s += 0.025  # 25 ms > 20 ms period
        loop_slow.pet_watchdog()

    loop_slow = MonotonicControlLoop(
        ControlLoopConfig(rate_hz=50.0, max_consecutive_overruns=3, watchdog_timeout_ms=500.0),
        slow_tick,
        safe_stop_callback=on_safe_stop,
        clock=clock,
        sleeper=clock.sleep,
    )
    slow_stats = await loop_slow.run(max_ticks=10)
    assert slow_stats.watchdog_tripped is True
    assert slow_stats.watchdog_reason == "overrun_budget_exceeded"
    assert slow_stats.total_ticks == 3
    assert safe_stop_reasons == ["overrun_budget_exceeded"]

    # 3. Unhandled tick exception triggers watchdog & raises WatchdogTriggeredError when requested
    async def boom_tick(_t: LoopTickTelemetry) -> None:
        raise RuntimeError("encoder bus frame CRC error")

    loop_boom = MonotonicControlLoop(
        ControlLoopConfig(rate_hz=50.0, watchdog_timeout_ms=None),
        boom_tick,
        safe_stop_callback=on_safe_stop,
        clock=clock,
        sleeper=clock.sleep,
    )
    with pytest.raises(WatchdogTriggeredError) as exc_info:
        await loop_boom.run(max_ticks=5, raise_on_watchdog=True)
    assert exc_info.value.reason == "tick_exception"
    assert safe_stop_reasons[-1] == "tick_exception"


@pytest.mark.asyncio
async def test_unified_runtime_operations_with_config_v3_and_background_loop() -> None:
    v3_yaml = """
schema_version: "3"
backend: "sim"
physics_engine: "kinematic"
topology:
  workspace: "hiyelx-dev"
  location_path: ["lab-1"]
  machine_id: "so101-cell"
  machine_name: "SO-101 Lab Cell"
parts:
  - id: "main-host"
    role: "main"
    components:
      - id: "joint_1"
        category: "actuator"
        model: "sim.servo"
        settings:
          min_angle_deg: -90.0
          max_angle_deg: 90.0
          max_speed_deg_per_s: 120.0
          max_torque_nm: 2.5
"""
    v3_cfg = load_machine_config_v3_from_str(v3_yaml)
    registry = ComponentRegistry()
    register_sim_presets(registry)

    ops = RuntimeOperations(v3_cfg, registry)
    assert ops.config_schema_version == "3"
    assert ops.robot_id is not None
    assert ops.default_tick_rate_hz == 50.0

    await ops.start()
    ticks_seen = 0

    async def bg_tick(_t: LoopTickTelemetry) -> None:
        nonlocal ticks_seen
        ticks_seen += 1
        bg_loop.pet_watchdog()

    bg_loop = ops.create_control_loop(
        bg_tick,
        config=ControlLoopConfig(rate_hz=100.0, watchdog_timeout_ms=200.0),
    )
    bg_loop.start_background()
    await asyncio.sleep(0.05)

    snap_running = ops.snapshot()
    assert snap_running.manager_state is RuntimeManagerState.RUNNING
    assert snap_running.config_schema_version == "3"
    assert snap_running.loop_stats is not None
    assert snap_running.loop_stats.total_ticks >= 2
    assert ticks_seen >= 2

    # shutdown() cleanly stops the background loop before shutting down owned resources
    await ops.shutdown()
    assert not bg_loop.running
    assert ops.snapshot().manager_state is RuntimeManagerState.STOPPED
