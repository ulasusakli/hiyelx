"""Read-only local Runtime Operations snapshots and unified v1/v2/v3 lifecycle façade."""

from __future__ import annotations

import asyncio
import time
from dataclasses import dataclass
from typing import TYPE_CHECKING

from hiyelx.config import RuntimeConfig
from hiyelx.config.v2 import RobotConfig
from hiyelx.config.v3 import MachineConfigV3, compile_part_to_robot_config
from hiyelx.core import ComponentRegistry
from hiyelx.models import ModelRegistry
from hiyelx.resources import (
    HealthStatus,
    LifecycleState,
    ResourceIdentity,
    ResourceOperation,
)
from hiyelx.runtime.arbitrator import ArbitratorStatus, CommandArbitrator
from hiyelx.runtime.errors import SafeStopReport
from hiyelx.runtime.events import LocalEventRecorder, RuntimeEvent, RuntimeEventSink
from hiyelx.runtime.loop import (
    AsyncSleeper,
    ControlLoopConfig,
    ControlLoopStats,
    MonotonicClock,
    MonotonicControlLoop,
    TickCallback,
    WatchdogTripReason,
)
from hiyelx.runtime.manager import RuntimeManager
from hiyelx.runtime.state import RuntimeManagerState

if TYPE_CHECKING:
    from hiyelx.design.package import LoadedRobotDesign
    from hiyelx.policy.shield import PolicyShield
    from hiyelx.simulation.preview import SimulationPreviewSnapshot


class _FanoutEventSink:
    """Forward sanitized runtime events to both local recorder and optional external sink."""

    def __init__(self, primary: RuntimeEventSink, secondary: RuntimeEventSink | None) -> None:
        self._primary = primary
        self._secondary = secondary

    def record(self, event: RuntimeEvent) -> None:
        self._primary.record(event)
        if self._secondary is not None:
            self._secondary.record(event)


@dataclass(frozen=True, slots=True)
class RuntimeResourceSnapshot:
    """Immutable user-facing state for one runtime-owned resource."""

    identity: ResourceIdentity
    lifecycle_state: LifecycleState
    health_status: HealthStatus
    health_summary: str | None


@dataclass(frozen=True, slots=True)
class RuntimeOperationsSnapshot:
    """Complete immutable point-in-operation view of one local runtime."""

    manager_state: RuntimeManagerState
    resources: tuple[RuntimeResourceSnapshot, ...]
    startup_plan: tuple[ResourceIdentity, ...]
    successful_start_order: tuple[ResourceIdentity, ...]
    active_resource_order: tuple[ResourceIdentity, ...]
    event_high_water_mark: int | None
    events: tuple[RuntimeEvent, ...]
    config_schema_version: str = "1"
    loop_stats: ControlLoopStats | None = None
    arbitrator_status: ArbitratorStatus | None = None


class RuntimeOperations:
    """Instance-local owner and unified v1/v2/v3 lifecycle façade for one runtime."""

    def __init__(
        self,
        config: RuntimeConfig | RobotConfig | MachineConfigV3,
        registry: ModelRegistry | ComponentRegistry,
        *,
        design: LoadedRobotDesign | None = None,
        part_id: str | None = None,
        event_sink: RuntimeEventSink | None = None,
    ) -> None:
        self._event_recorder = LocalEventRecorder()
        sink: RuntimeEventSink = (
            _FanoutEventSink(self._event_recorder, event_sink)
            if event_sink is not None
            else self._event_recorder
        )

        if isinstance(config, MachineConfigV3):
            resolved_config: RuntimeConfig | RobotConfig = compile_part_to_robot_config(
                config,
                part_id=part_id,
            )
            self._config_schema_version = "3"
            self._robot_id: str | None = resolved_config.robot.id
            self._default_tick_rate_hz = float(resolved_config.runtime.tick_rate_hz)
        elif isinstance(config, RobotConfig):
            resolved_config = config
            self._config_schema_version = "2"
            self._robot_id = config.robot.id
            self._default_tick_rate_hz = float(config.runtime.tick_rate_hz)
        else:
            resolved_config = config
            self._config_schema_version = "1"
            self._robot_id = None
            self._default_tick_rate_hz = 50.0

        self._manager = RuntimeManager(
            resolved_config,
            registry,
            event_sink=sink,
            design=design,
        )
        self._control_loop: MonotonicControlLoop | None = None
        self._arbitrator: CommandArbitrator | None = None

    @property
    def config_schema_version(self) -> str:
        """Return the source schema version (``'1'``, ``'2'``, or ``'3'``)."""
        return self._config_schema_version

    @property
    def robot_id(self) -> str | None:
        """Return the configured robot ID for v2/v3 configs, or ``None`` for v1."""
        return self._robot_id

    @property
    def default_tick_rate_hz(self) -> float:
        """Return the configured control loop rate in Hz (default 50.0 Hz)."""
        return self._default_tick_rate_hz

    @property
    def control_loop(self) -> MonotonicControlLoop | None:
        """Return the attached ``MonotonicControlLoop``, if created."""
        return self._control_loop

    @property
    def command_arbitrator(self) -> CommandArbitrator | None:
        """Return the attached ``CommandArbitrator``, if created."""
        return self._arbitrator

    def create_control_loop(
        self,
        tick_callback: TickCallback,
        *,
        config: ControlLoopConfig | None = None,
        clock: MonotonicClock = time.monotonic,
        sleeper: AsyncSleeper = asyncio.sleep,
    ) -> MonotonicControlLoop:
        """Create and bind a ``MonotonicControlLoop`` whose watchdog triggers ``safe_stop()``."""
        effective_cfg = config or ControlLoopConfig(rate_hz=self._default_tick_rate_hz)

        async def _watchdog_safe_stop(
            _reason: WatchdogTripReason,
            _detail: str,
        ) -> SafeStopReport | None:
            if self._manager.state is RuntimeManagerState.RUNNING:
                return await self._manager.safe_stop()
            return None

        loop = MonotonicControlLoop(
            effective_cfg,
            tick_callback,
            safe_stop_callback=_watchdog_safe_stop,
            clock=clock,
            sleeper=sleeper,
        )
        self._control_loop = loop
        if self._arbitrator is not None:
            self._arbitrator.bind_watchdog(loop.watchdog)
        return loop

    def create_command_arbitrator(
        self,
        *,
        policy_shield: PolicyShield | None = None,
        clock: MonotonicClock = time.monotonic,
        safe_stop_on_lease_expiry: bool = True,
    ) -> CommandArbitrator:
        """Create and bind a ``CommandArbitrator`` wired to ``safe_stop()`` and active watchdog."""

        async def _arb_safe_stop(_reason: str) -> SafeStopReport | None:
            if self._manager.state is RuntimeManagerState.RUNNING:
                return await self._manager.safe_stop()
            return None

        arbitrator = CommandArbitrator(
            policy_shield=policy_shield,
            watchdog=self._control_loop.watchdog if self._control_loop is not None else None,
            safe_stop_callback=_arb_safe_stop,
            clock=clock,
            safe_stop_on_lease_expiry=safe_stop_on_lease_expiry,
        )
        self._arbitrator = arbitrator
        return arbitrator

    def snapshot(self) -> RuntimeOperationsSnapshot:
        """Return a deterministic view without invoking lifecycle work or I/O."""
        resources = tuple(
            self._resource_snapshot(identity) for identity in self._manager.startup_plan
        )
        events = self._event_recorder.events
        return RuntimeOperationsSnapshot(
            manager_state=self._manager.state,
            resources=resources,
            startup_plan=self._manager.startup_plan,
            successful_start_order=self._manager.successful_start_order,
            active_resource_order=self._manager.active_resource_order,
            event_high_water_mark=self._event_recorder.high_water_mark,
            events=events,
            config_schema_version=self._config_schema_version,
            loop_stats=self._control_loop.stats() if self._control_loop is not None else None,
            arbitrator_status=(
                self._arbitrator.status() if self._arbitrator is not None else None
            ),
        )

    def simulation_preview_snapshot(self) -> SimulationPreviewSnapshot:
        """Return the typed simulation preview without exposing the manager."""
        from hiyelx.simulation.preview import SimulationPreviewProvider

        return SimulationPreviewProvider(self._manager).snapshot()

    async def start(self) -> None:
        """Explicitly delegate startup to the owned Runtime Manager."""
        await self._manager.start()

    async def safe_stop(
        self,
        *,
        primary_failure: Exception | None = None,
    ) -> SafeStopReport:
        """Explicitly delegate best-effort safe-stop to the owned manager."""
        return await self._manager.safe_stop(primary_failure=primary_failure)

    async def shutdown(self) -> None:
        """Stop any active control loop and shut down the owned Runtime Manager."""
        if self._control_loop is not None and self._control_loop.running:
            await self._control_loop.stop()
        await self._manager.shutdown()

    def _resource_snapshot(self, identity: ResourceIdentity) -> RuntimeResourceSnapshot:
        resource = self._manager.get_resource(identity)
        return RuntimeResourceSnapshot(
            identity=resource.identity,
            lifecycle_state=resource.state,
            health_status=resource.health.status,
            health_summary=sanitize_health_summary(resource.health.detail),
        )


_SANITIZED_HEALTH_SUMMARIES = frozenset(
    f"{prefix} during {operation.value}"
    for prefix in (
        "deadline exceeded",
        "backend unavailable",
        "safe-stop failed",
        "lifecycle cleanup failed",
    )
    for operation in ResourceOperation
)


def sanitize_health_summary(detail: str | None) -> str | None:
    """Return only fixed HIYELX-owned health wording."""
    if detail in _SANITIZED_HEALTH_SUMMARIES:
        return detail
    return None
