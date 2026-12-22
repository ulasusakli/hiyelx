"""Read-only history.sqlite3 replay timeline projection for HIYELX Studio."""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path

from hiyelx.runtime.history import (
    EventRecord,
    RunRecord,
    get_run,
    list_events,
    list_runs,
    validate_run_id,
)
from hiyelx.studio.telemetry import classify_fault

REPLAY_SCHEMA_VERSION = "1"
DEFAULT_REPLAY_RUN_LIMIT = 20
DEFAULT_REPLAY_EVENT_LIMIT = 200


@dataclass(frozen=True, slots=True)
class ReplayResourceState:
    """Reconstructed per-resource lifecycle and health state at a replay frame."""

    identity: str
    lifecycle_state: str | None
    health_status: str | None
    last_event_type: str
    last_outcome: str

    def to_document(self) -> dict[str, object]:
        return {
            "health_status": self.health_status,
            "identity": self.identity,
            "last_event_type": self.last_event_type,
            "last_outcome": self.last_outcome,
            "lifecycle_state": self.lifecycle_state,
        }


@dataclass(frozen=True, slots=True)
class ReplayRunSummary:
    """Sanitized metadata for one persisted local runtime run."""

    run_id: str
    session_id: str
    started_at: str
    ended_at: str | None
    result: str | None
    stop_reason: str | None
    platform: str
    package_version: str
    event_count: int
    duration_ms: float
    machine_id: str | None = None

    def to_document(self) -> dict[str, object]:
        doc: dict[str, object] = {
            "duration_ms": self.duration_ms,
            "ended_at": self.ended_at,
            "event_count": self.event_count,
            "package_version": self.package_version,
            "platform": self.platform,
            "result": self.result,
            "run_id": self.run_id,
            "session_id": self.session_id,
            "started_at": self.started_at,
            "stop_reason": self.stop_reason,
        }
        if self.machine_id is not None:
            doc["machine_id"] = self.machine_id
        return doc


@dataclass(frozen=True, slots=True)
class ReplayTimelineFrame:
    """One deterministic replay frame reconstructed from a persisted event."""

    sequence: int
    offset_ms: float
    recorded_at: str
    resource_identity: str | None
    event_type: str
    outcome: str
    severity: str
    summary: str
    lifecycle_state: str | None
    health_status: str | None
    fault_code: str | None
    active_resources: tuple[ReplayResourceState, ...]
    joint_positions_rad: Mapping[str, float] | None = None
    gripper_aperture_m: float | None = None
    base_pose_2d: Mapping[str, float] | None = None
    world_objects: tuple[Mapping[str, object], ...] | None = None

    def to_document(self) -> dict[str, object]:
        doc: dict[str, object] = {
            "active_resources": [item.to_document() for item in self.active_resources],
            "event_type": self.event_type,
            "fault_code": self.fault_code,
            "health_status": self.health_status,
            "lifecycle_state": self.lifecycle_state,
            "offset_ms": self.offset_ms,
            "outcome": self.outcome,
            "recorded_at": self.recorded_at,
            "resource_identity": self.resource_identity,
            "sequence": self.sequence,
            "severity": self.severity,
            "summary": self.summary,
        }
        if self.joint_positions_rad is not None:
            doc["joint_positions_rad"] = dict(self.joint_positions_rad)
        if self.gripper_aperture_m is not None:
            doc["gripper_aperture_m"] = self.gripper_aperture_m
        if self.base_pose_2d is not None:
            doc["base_pose_2d"] = dict(self.base_pose_2d)
        if self.world_objects is not None:
            doc["world_objects"] = [dict(obj) for obj in self.world_objects]
        return doc


@dataclass(frozen=True, slots=True)
class ReplayTimeline:
    """Complete read-only replay payload for one persisted runtime run."""

    schema_version: str
    run: ReplayRunSummary
    total_duration_ms: float
    fault_count: int
    frames: tuple[ReplayTimelineFrame, ...]

    def to_document(self) -> dict[str, object]:
        return {
            "fault_count": self.fault_count,
            "frames": [frame.to_document() for frame in self.frames],
            "run": self.run.to_document(),
            "schema_version": self.schema_version,
            "total_duration_ms": self.total_duration_ms,
        }


def _parse_utc(timestamp: str) -> datetime:
    return datetime.fromisoformat(timestamp.replace("Z", "+00:00"))


def _duration_ms(start_iso: str, end_iso: str | None) -> float:
    if end_iso is None:
        return 0.0
    delta = (_parse_utc(end_iso) - _parse_utc(start_iso)).total_seconds() * 1000.0
    return round(max(0.0, delta), 3)


def summarize_run(record: RunRecord) -> ReplayRunSummary:
    """Project one persisted RunRecord into a sanitized ReplayRunSummary."""
    event_count = 0 if record.event_high_water_mark is None else record.event_high_water_mark + 1
    return ReplayRunSummary(
        run_id=record.run_id,
        session_id=record.session_id,
        started_at=record.started_at,
        ended_at=record.ended_at,
        result=None if record.result is None else record.result.value,
        stop_reason=None if record.stop_reason is None else record.stop_reason.value,
        platform=record.platform,
        package_version=record.package_version,
        event_count=event_count,
        duration_ms=_duration_ms(record.started_at, record.ended_at),
    )


def build_replay_timeline(
    run: RunRecord,
    events: tuple[EventRecord, ...],
) -> ReplayTimeline:
    """Build a deterministic replay timeline with reconstructed per-frame state."""
    run_start = _parse_utc(run.started_at)
    resources: dict[str, ReplayResourceState] = {}
    frames: list[ReplayTimelineFrame] = []
    fault_count = 0

    for event in events:
        offset_ms = round(
            max(0.0, (_parse_utc(event.recorded_at) - run_start).total_seconds() * 1000.0),
            3,
        )
        identity = None if event.resource_identity is None else event.resource_identity.value
        lifecycle = None if event.lifecycle_state is None else event.lifecycle_state.value
        health = None if event.health_status is None else event.health_status.value
        if identity is not None:
            previous = resources.get(identity)
            resources[identity] = ReplayResourceState(
                identity=identity,
                lifecycle_state=lifecycle if lifecycle is not None else (
                    None if previous is None else previous.lifecycle_state
                ),
                health_status=health if health is not None else (
                    None if previous is None else previous.health_status
                ),
                last_event_type=event.event_type.value,
                last_outcome=event.outcome.value,
            )

        is_fault = event.severity == "error" or event.outcome.value == "failed"
        fault_code = classify_fault(event.summary).fault_code if is_fault else None
        if fault_code is not None:
            fault_count += 1

        ordered_resources = tuple(resources[name] for name in sorted(resources))
        frames.append(
            ReplayTimelineFrame(
                sequence=event.sequence,
                offset_ms=offset_ms,
                recorded_at=event.recorded_at,
                resource_identity=identity,
                event_type=event.event_type.value,
                outcome=event.outcome.value,
                severity=event.severity,
                summary=event.summary,
                lifecycle_state=lifecycle,
                health_status=health,
                fault_code=fault_code,
                active_resources=ordered_resources,
            )
        )

    summary = summarize_run(run)
    max_frame_offset = frames[-1].offset_ms if frames else 0.0
    total_duration_ms = max(summary.duration_ms, max_frame_offset)
    return ReplayTimeline(
        schema_version=REPLAY_SCHEMA_VERSION,
        run=summary,
        total_duration_ms=total_duration_ms,
        fault_count=fault_count,
        frames=tuple(frames),
    )


def list_replay_runs(
    *,
    root: Path | None = None,
    limit: int = DEFAULT_REPLAY_RUN_LIMIT,
) -> tuple[ReplayRunSummary, ...]:
    """List persisted history.sqlite3 runs strictly read-only for Studio Replay."""
    records = list_runs(root=root, limit=limit)
    return tuple(summarize_run(record) for record in records)


def load_replay_timeline(
    run_id: str,
    *,
    root: Path | None = None,
    limit: int = DEFAULT_REPLAY_EVENT_LIMIT,
) -> ReplayTimeline:
    """Load one persisted run and its ordered event timeline strictly read-only."""
    validated_id = validate_run_id(run_id)
    run = get_run(validated_id, root=root)
    events = list_events(validated_id, root=root, after=-1, limit=limit)
    return build_replay_timeline(run, events)
