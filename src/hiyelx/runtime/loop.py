"""Monotonic drift-compensated 50/100 Hz control loop and fail-closed RuntimeWatchdog.

Part of ``HIYELX Kernel`` (``ADR 0009``). Provides:
- Drift-compensated periodic scheduling anchored to ``time.monotonic()``
- Rolling jitter/overrun telemetry (``p50_jitter_ms``, ``p99_jitter_ms``, ``overrun_count``)
- Two-layer ``RuntimeWatchdog`` (heartbeat freshness + consecutive overrun budget + tick
  exception guard) that triggers reverse-DAG ``safe_stop()`` deterministically.

Note: This is a best-effort software engineering baseline on general-purpose OS kernels,
not certified functional safety (ISO 13849 / IEC 61508).
"""

from __future__ import annotations

import asyncio
import time
from collections import deque
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from math import isfinite
from typing import Literal

from hiyelx.runtime.errors import RuntimeManagerError, SafeStopReport

WatchdogTripReason = Literal[
    "heartbeat_timeout",
    "overrun_budget_exceeded",
    "tick_exception",
    "manual_fault",
]

type MonotonicClock = Callable[[], float]
type AsyncSleeper = Callable[[float], Awaitable[None]]
type TickCallback = Callable[["LoopTickTelemetry"], Awaitable[None]]
type WatchdogTripCallback = Callable[[WatchdogTripReason, str], Awaitable[SafeStopReport | None]]


class ControlLoopError(RuntimeManagerError):
    """Raised when a control loop configuration or lifecycle state is invalid."""


class WatchdogTriggeredError(ControlLoopError):
    """Raised when ``RuntimeWatchdog`` trips and triggers fail-closed ``safe_stop()``."""

    def __init__(
        self,
        reason: WatchdogTripReason,
        detail: str,
        *,
        trip_latency_ms: float,
        safe_stop_report: SafeStopReport | None = None,
    ) -> None:
        self.reason = reason
        self.detail = detail
        self.trip_latency_ms = trip_latency_ms
        self.safe_stop_report = safe_stop_report
        super().__init__(
            f"runtime watchdog tripped ({reason}): {detail} "
            f"[safe_stop latency={trip_latency_ms:.2f} ms]"
        )


@dataclass(frozen=True, slots=True)
class ControlLoopConfig:
    """Immutable configuration for one ``MonotonicControlLoop`` instance."""

    rate_hz: float = 50.0
    max_consecutive_overruns: int = 3
    watchdog_timeout_ms: float | None = 100.0
    overrun_grace_ms: float = 0.5
    stats_window_size: int = 256
    stop_on_watchdog: bool = True

    def __post_init__(self) -> None:
        if not isfinite(self.rate_hz) or not (0.5 <= self.rate_hz <= 500.0):
            raise ControlLoopError("rate_hz must be finite and within [0.5, 500.0] Hz")
        if self.max_consecutive_overruns < 1:
            raise ControlLoopError("max_consecutive_overruns must be >= 1")
        if self.watchdog_timeout_ms is not None and (
            not isfinite(self.watchdog_timeout_ms) or self.watchdog_timeout_ms <= 0.0
        ):
            raise ControlLoopError("watchdog_timeout_ms must be finite and > 0.0")
        if not isfinite(self.overrun_grace_ms) or self.overrun_grace_ms < 0.0:
            raise ControlLoopError("overrun_grace_ms must be finite and >= 0.0")
        if self.stats_window_size < 8:
            raise ControlLoopError("stats_window_size must be >= 8")

    @property
    def period_s(self) -> float:
        return 1.0 / self.rate_hz

    @property
    def period_ms(self) -> float:
        return 1000.0 / self.rate_hz


@dataclass(frozen=True, slots=True)
class LoopTickTelemetry:
    """Immutable timing record emitted for each control-loop iteration."""

    tick_index: int
    scheduled_monotonic_s: float
    actual_monotonic_s: float
    execution_duration_ms: float
    jitter_ms: float
    overrun: bool


@dataclass(frozen=True, slots=True)
class ControlLoopStats:
    """Immutable rolling-window scheduling & watchdog health summary."""

    rate_hz: float
    period_ms: float
    total_ticks: int
    overrun_count: int
    consecutive_overruns: int
    p50_jitter_ms: float
    p99_jitter_ms: float
    max_jitter_ms: float
    mean_execution_ms: float
    max_execution_ms: float
    watchdog_tripped: bool
    watchdog_reason: WatchdogTripReason | None
    watchdog_trip_latency_ms: float | None
    running: bool

    def to_dict(self) -> dict[str, object]:
        return {
            "consecutive_overruns": self.consecutive_overruns,
            "max_execution_ms": self.max_execution_ms,
            "max_jitter_ms": self.max_jitter_ms,
            "mean_execution_ms": self.mean_execution_ms,
            "overrun_count": self.overrun_count,
            "p50_jitter_ms": self.p50_jitter_ms,
            "p99_jitter_ms": self.p99_jitter_ms,
            "period_ms": self.period_ms,
            "rate_hz": self.rate_hz,
            "running": self.running,
            "total_ticks": self.total_ticks,
            "watchdog_reason": self.watchdog_reason,
            "watchdog_trip_latency_ms": self.watchdog_trip_latency_ms,
            "watchdog_tripped": self.watchdog_tripped,
        }


def _percentile(sorted_values: list[float], pct: float) -> float:
    if not sorted_values:
        return 0.0
    if len(sorted_values) == 1:
        return sorted_values[0]
    rank = (pct / 100.0) * (len(sorted_values) - 1)
    lo = int(rank)
    hi = min(lo + 1, len(sorted_values) - 1)
    frac = rank - lo
    return sorted_values[lo] + frac * (sorted_values[hi] - sorted_values[lo])


class RuntimeWatchdog:
    """Fail-closed software watchdog triggering ``safe_stop()`` on stall or overrun."""

    def __init__(
        self,
        *,
        timeout_ms: float | None = 100.0,
        max_consecutive_overruns: int = 3,
        on_trip: WatchdogTripCallback | None = None,
        clock: MonotonicClock = time.monotonic,
    ) -> None:
        if timeout_ms is not None and (not isfinite(timeout_ms) or timeout_ms <= 0.0):
            raise ControlLoopError("watchdog timeout_ms must be finite and > 0.0")
        if max_consecutive_overruns < 1:
            raise ControlLoopError("max_consecutive_overruns must be >= 1")
        self._timeout_s: float | None = timeout_ms / 1000.0 if timeout_ms is not None else None
        self._max_consecutive_overruns = max_consecutive_overruns
        self._on_trip = on_trip
        self._clock = clock

        self._armed = False
        self._tripped = False
        self._trip_reason: WatchdogTripReason | None = None
        self._trip_detail: str | None = None
        self._trip_latency_ms: float | None = None
        self._safe_stop_report: SafeStopReport | None = None
        self._last_heartbeat_s = 0.0
        self._consecutive_overruns = 0
        self._lock = asyncio.Lock()

    @property
    def armed(self) -> bool:
        return self._armed

    @property
    def tripped(self) -> bool:
        return self._tripped

    @property
    def trip_reason(self) -> WatchdogTripReason | None:
        return self._trip_reason

    @property
    def trip_detail(self) -> str | None:
        return self._trip_detail

    @property
    def trip_latency_ms(self) -> float | None:
        return self._trip_latency_ms

    @property
    def safe_stop_report(self) -> SafeStopReport | None:
        return self._safe_stop_report

    @property
    def consecutive_overruns(self) -> int:
        return self._consecutive_overruns

    def arm(self) -> None:
        """Arm the watchdog and record the initial heartbeat timestamp."""
        self._armed = True
        self._tripped = False
        self._trip_reason = None
        self._trip_detail = None
        self._trip_latency_ms = None
        self._safe_stop_report = None
        self._consecutive_overruns = 0
        self._last_heartbeat_s = self._clock()

    def disarm(self) -> None:
        """Disarm the watchdog cleanly during normal shutdown."""
        self._armed = False

    def pet(self) -> None:
        """Refresh the heartbeat timestamp while armed and not tripped."""
        if self._armed and not self._tripped:
            self._last_heartbeat_s = self._clock()

    def record_tick_overrun(self, overrun: bool) -> bool:
        """Update consecutive overrun counter; return True when budget is exceeded."""
        if overrun:
            self._consecutive_overruns += 1
        else:
            self._consecutive_overruns = 0
        return self._consecutive_overruns >= self._max_consecutive_overruns

    async def check_heartbeat(self) -> bool:
        """Check command/heartbeat freshness and trip fail-closed if stale."""
        if not self._armed or self._tripped or self._timeout_s is None:
            return self._tripped
        elapsed_s = self._clock() - self._last_heartbeat_s
        if elapsed_s > self._timeout_s:
            await self.trip(
                "heartbeat_timeout",
                f"no heartbeat for {elapsed_s * 1000.0:.2f} ms > {self._timeout_s * 1000.0:.2f} ms",
            )
            return True
        return False

    async def trip(self, reason: WatchdogTripReason, detail: str) -> float:
        """Trip the watchdog idempotently and invoke the bound ``safe_stop()`` callback."""
        async with self._lock:
            if self._tripped:
                return self._trip_latency_ms or 0.0
            self._tripped = True
            self._trip_reason = reason
            self._trip_detail = detail
            t0 = self._clock()
            if self._on_trip is not None:
                try:
                    self._safe_stop_report = await self._on_trip(reason, detail)
                except Exception:
                    # Preserve watchdog trip state even if a faulty actuator fails safe_stop.
                    self._safe_stop_report = None
            latency_ms = max(0.0, (self._clock() - t0) * 1000.0)
            self._trip_latency_ms = latency_ms
            return latency_ms


class MonotonicControlLoop:
    """Drift-compensated periodic ``50/100 Hz`` loop with rolling telemetry & watchdog."""

    def __init__(
        self,
        config: ControlLoopConfig,
        tick_callback: TickCallback,
        *,
        safe_stop_callback: WatchdogTripCallback | None = None,
        clock: MonotonicClock = time.monotonic,
        sleeper: AsyncSleeper = asyncio.sleep,
    ) -> None:
        self._config = config
        self._tick_callback = tick_callback
        self._clock = clock
        self._sleeper = sleeper
        self._watchdog = RuntimeWatchdog(
            timeout_ms=config.watchdog_timeout_ms,
            max_consecutive_overruns=config.max_consecutive_overruns,
            on_trip=safe_stop_callback,
            clock=clock,
        )

        self._running = False
        self._stop_requested = False
        self._task: asyncio.Task[ControlLoopStats] | None = None
        self._total_ticks = 0
        self._overrun_count = 0
        self._abs_jitters_ms: deque[float] = deque(maxlen=config.stats_window_size)
        self._exec_durations_ms: deque[float] = deque(maxlen=config.stats_window_size)
        self._recent_ticks: deque[LoopTickTelemetry] = deque(maxlen=config.stats_window_size)

    @property
    def config(self) -> ControlLoopConfig:
        return self._config

    @property
    def watchdog(self) -> RuntimeWatchdog:
        return self._watchdog

    @property
    def running(self) -> bool:
        return self._running

    @property
    def recent_ticks(self) -> tuple[LoopTickTelemetry, ...]:
        return tuple(self._recent_ticks)

    def pet_watchdog(self) -> None:
        """Refresh the loop's watchdog heartbeat from an active writer or tick callback."""
        self._watchdog.pet()

    def request_stop(self) -> None:
        """Signal the loop to exit cleanly after the current tick."""
        self._stop_requested = True

    def stats(self) -> ControlLoopStats:
        """Return an immutable snapshot of scheduling jitter, overrun, and watchdog metrics."""
        jitters = sorted(self._abs_jitters_ms)
        execs = list(self._exec_durations_ms)
        mean_exec = sum(execs) / len(execs) if execs else 0.0
        max_exec = max(execs) if execs else 0.0
        max_jit = jitters[-1] if jitters else 0.0
        return ControlLoopStats(
            rate_hz=self._config.rate_hz,
            period_ms=round(self._config.period_ms, 4),
            total_ticks=self._total_ticks,
            overrun_count=self._overrun_count,
            consecutive_overruns=self._watchdog.consecutive_overruns,
            p50_jitter_ms=round(_percentile(jitters, 50.0), 4),
            p99_jitter_ms=round(_percentile(jitters, 99.0), 4),
            max_jitter_ms=round(max_jit, 4),
            mean_execution_ms=round(mean_exec, 4),
            max_execution_ms=round(max_exec, 4),
            watchdog_tripped=self._watchdog.tripped,
            watchdog_reason=self._watchdog.trip_reason,
            watchdog_trip_latency_ms=(
                round(self._watchdog.trip_latency_ms, 4)
                if self._watchdog.trip_latency_ms is not None
                else None
            ),
            running=self._running,
        )

    async def run(
        self,
        *,
        max_ticks: int | None = None,
        raise_on_watchdog: bool = False,
    ) -> ControlLoopStats:
        """Execute the drift-compensated monotonic loop until stopped, capped, or tripped."""
        if self._running:
            raise ControlLoopError("control loop is already running")
        if max_ticks is not None and max_ticks < 0:
            raise ControlLoopError("max_ticks must be >= 0")

        self._running = True
        self._stop_requested = False
        self._total_ticks = 0
        self._overrun_count = 0
        self._abs_jitters_ms.clear()
        self._exec_durations_ms.clear()
        self._recent_ticks.clear()
        self._watchdog.arm()

        period_s = self._config.period_s
        period_ms = self._config.period_ms
        grace_ms = self._config.overrun_grace_ms
        anchor_t = self._clock()
        slot_index = 0

        try:
            while not self._stop_requested:
                if max_ticks is not None and self._total_ticks >= max_ticks:
                    break

                scheduled_t = anchor_t + slot_index * period_s
                now = self._clock()
                sleep_s = scheduled_t - now
                if sleep_s > 0.0:
                    await self._sleeper(sleep_s)
                    now = self._clock()

                if self._stop_requested:
                    break

                # Check watchdog heartbeat freshness before executing the tick
                if await self._watchdog.check_heartbeat() and self._config.stop_on_watchdog:
                    break

                actual_t = now
                jitter_ms = (actual_t - scheduled_t) * 1000.0
                tick_index = self._total_ticks
                preliminary = LoopTickTelemetry(
                    tick_index=tick_index,
                    scheduled_monotonic_s=scheduled_t,
                    actual_monotonic_s=actual_t,
                    execution_duration_ms=0.0,
                    jitter_ms=jitter_ms,
                    overrun=False,
                )

                try:
                    await self._tick_callback(preliminary)
                except Exception as err:
                    await self._watchdog.trip(
                        "tick_exception",
                        f"unhandled exception on tick {tick_index}: {type(err).__name__}",
                    )
                    if self._config.stop_on_watchdog:
                        break
                    raise

                finish_t = self._clock()
                exec_ms = max(0.0, (finish_t - actual_t) * 1000.0)
                next_scheduled_t = anchor_t + (slot_index + 1) * period_s
                overrun = (
                    exec_ms > period_ms + grace_ms
                    or (finish_t - next_scheduled_t) * 1000.0 > grace_ms
                )

                record = LoopTickTelemetry(
                    tick_index=tick_index,
                    scheduled_monotonic_s=scheduled_t,
                    actual_monotonic_s=actual_t,
                    execution_duration_ms=exec_ms,
                    jitter_ms=jitter_ms,
                    overrun=overrun,
                )
                self._total_ticks += 1
                self._abs_jitters_ms.append(abs(jitter_ms))
                self._exec_durations_ms.append(exec_ms)
                self._recent_ticks.append(record)

                if overrun:
                    self._overrun_count += 1
                    if finish_t > next_scheduled_t + period_s:
                        # Severe stall: re-anchor cleanly so we don't fire catch-up bursts.
                        anchor_t = finish_t
                        slot_index = 1
                    else:
                        slot_index += 1
                else:
                    slot_index += 1

                budget_exceeded = self._watchdog.record_tick_overrun(overrun)
                if budget_exceeded:
                    await self._watchdog.trip(
                        "overrun_budget_exceeded",
                        f"{self._watchdog.consecutive_overruns} consecutive tick overruns "
                        f"(budget={self._config.max_consecutive_overruns})",
                    )
                    if self._config.stop_on_watchdog:
                        break

                if await self._watchdog.check_heartbeat() and self._config.stop_on_watchdog:
                    break
        finally:
            self._running = False
            self._watchdog.disarm()

        final_stats = self.stats()
        if raise_on_watchdog and self._watchdog.tripped and self._watchdog.trip_reason is not None:
            raise WatchdogTriggeredError(
                self._watchdog.trip_reason,
                self._watchdog.trip_detail or "watchdog tripped",
                trip_latency_ms=self._watchdog.trip_latency_ms or 0.0,
                safe_stop_report=self._watchdog.safe_stop_report,
            )
        return final_stats

    def start_background(
        self,
        *,
        max_ticks: int | None = None,
    ) -> asyncio.Task[ControlLoopStats]:
        """Launch ``run()`` as a managed background asyncio task."""
        if self._task is not None and not self._task.done():
            raise ControlLoopError("background control loop task is already active")
        self._task = asyncio.create_task(self.run(max_ticks=max_ticks))
        return self._task

    async def stop(self) -> ControlLoopStats:
        """Request stop and await completion of any active background loop task."""
        self._stop_requested = True
        if self._task is not None:
            try:
                return await self._task
            finally:
                self._task = None
        return self.stats()
