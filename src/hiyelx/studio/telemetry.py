"""Bounded telemetry buffering, fault taxonomy, and SSE framing for Studio P7."""

from __future__ import annotations

import json
import time
from collections import deque
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import UTC, datetime
from math import isfinite
from typing import Final

from hiyelx.simulation import SimulationPreviewSnapshot

TELEMETRY_SCHEMA_VERSION: Final = "1"
DEFAULT_TELEMETRY_BUFFER_LIMIT: Final = 256
DEFAULT_TELEMETRY_SAMPLE_HZ: Final = 2.0
MIN_STUDIO_STREAM_HZ: Final = 1.0
MAX_STUDIO_STREAM_HZ: Final = 30.0
DEFAULT_3D_STREAM_HZ: Final = 20.0


def validate_stream_rate_hz(rate_hz: float) -> float:
    """Validate configurable Studio SSE stream frequency within [1.0, 30.0] Hz."""
    if not isfinite(rate_hz) or not (MIN_STUDIO_STREAM_HZ <= rate_hz <= MAX_STUDIO_STREAM_HZ):
        msg = (
            f"stream_rate_hz must be within "
            f"[{MIN_STUDIO_STREAM_HZ:.1f}, {MAX_STUDIO_STREAM_HZ:.1f}] Hz"
        )
        raise ValueError(msg)
    return float(rate_hz)


def interval_seconds_for_hz(rate_hz: float) -> float:
    """Return the SSE polling interval in seconds for a validated Hz rate."""
    return 1.0 / validate_stream_rate_hz(rate_hz)


@dataclass(frozen=True, slots=True)
class FaultDiagnosis:
    """Deterministic best-effort fault diagnosis for Studio Diagnostics (M11)."""

    fault_code: str
    severity: str
    title: str
    likely_causes: tuple[str, ...]
    recommended_checks: tuple[str, ...]


@dataclass(frozen=True, slots=True)
class TelemetryFrame:
    """One sequenced, timestamped telemetry sample emitted over SSE."""

    schema_version: str
    session: str
    sequence_number: int
    timestamp_monotonic_ms: float
    timestamp_utc: str
    sampling_rate_hz: float
    buffer_limit: int
    dropped_frames: int
    correlation_id: str
    runtime_state: str
    resources: tuple[Mapping[str, object], ...]

    def to_document(self) -> dict[str, object]:
        return {
            "buffer_limit": self.buffer_limit,
            "correlation_id": self.correlation_id,
            "dropped_frames": self.dropped_frames,
            "resources": list(self.resources),
            "runtime_state": self.runtime_state,
            "sampling_rate_hz": self.sampling_rate_hz,
            "schema_version": self.schema_version,
            "sequence_number": self.sequence_number,
            "session": self.session,
            "timestamp_monotonic_ms": self.timestamp_monotonic_ms,
            "timestamp_utc": self.timestamp_utc,
        }


@dataclass(frozen=True, slots=True)
class StructuredLogRecord:
    """One structured diagnostic/log entry correlated to a stream frame or fault."""

    schema_version: str
    sequence_number: int
    timestamp_utc: str
    level: str
    source: str
    correlation_id: str
    fault_code: str | None
    message: str

    def to_document(self) -> dict[str, object]:
        return {
            "correlation_id": self.correlation_id,
            "fault_code": self.fault_code,
            "level": self.level,
            "message": self.message,
            "schema_version": self.schema_version,
            "sequence_number": self.sequence_number,
            "source": self.source,
            "timestamp_utc": self.timestamp_utc,
        }


class BoundedTelemetryRingBuffer[T]:
    """Fixed-capacity ring buffer with deterministic drop-oldest backpressure."""

    def __init__(self, capacity: int = DEFAULT_TELEMETRY_BUFFER_LIMIT) -> None:
        if capacity <= 0:
            msg = "buffer capacity must be positive"
            raise ValueError(msg)
        self._capacity = capacity
        self._items: deque[T] = deque()
        self._dropped_count = 0

    @property
    def capacity(self) -> int:
        return self._capacity

    @property
    def dropped_count(self) -> int:
        return self._dropped_count

    def __len__(self) -> int:
        return len(self._items)

    def push(self, item: T) -> bool:
        """Append one item, dropping the oldest if at capacity.

        Returns True if an older item was dropped due to backpressure.
        """
        dropped = False
        if len(self._items) >= self._capacity:
            self._items.popleft()
            self._dropped_count += 1
            dropped = True
        self._items.append(item)
        return dropped

    def snapshot(self) -> tuple[T, ...]:
        return tuple(self._items)


def classify_fault(reason: str) -> FaultDiagnosis:
    """Map sanitized Runtime health/error strings to actionable best-effort diagnostics."""
    normalized = reason.strip().lower()
    if "motion_collision" in normalized or "motion collision" in normalized:
        return FaultDiagnosis(
            fault_code="MOTION_COLLISION",
            severity="error",
            title="Planned motion collided with a safety obstacle or robot link",
            likely_causes=(
                "A synced Working Environment obstacle or keep-out zone intersected the path.",
                "Robot link or attached payload violated minimum self-collision clearance.",
            ),
            recommended_checks=(
                "Inspect obstacle placement in Configure -> Environment and verify clearance.",
                "Add a higher approach/retract waypoint or enable BiRRT* detour before retrying.",
            ),
        )
    if "obstacle_collision" in normalized or "obstacle collision" in normalized:
        return FaultDiagnosis(
            fault_code="OBSTACLE_COLLISION",
            severity="error",
            title="Scene obstacle collision clearance violated; safe_stop() enforced",
            likely_causes=(
                "End-effector or link entered minimum safety clearance around a scene obstacle.",
            ),
            recommended_checks=(
                "Re-plan path in Operate with obstacle clearance enabled.",
                "Adjust scene obstacle placement or reduce approach speed.",
            ),
        )
    if "joint_limit" in normalized or "joint limit" in normalized:
        return FaultDiagnosis(
            fault_code="JOINT_LIMIT_EXCEEDED",
            severity="error",
            title="Commanded angle exceeded configured joint soft limits",
            likely_causes=(
                "Target pose or Python SDK JointPose command fell outside lower/upper rad bounds.",
            ),
            recommended_checks=(
                "Inspect joint limit utilization bars in Operate -> Live Telemetry.",
                "Clamp target angles or verify robot.yaml calibration offsets.",
            ),
        )
    if (
        "ik_unreachable" in normalized
        or "out of reach" in normalized
        or "unreachable" in normalized
    ):
        return FaultDiagnosis(
            fault_code="IK_UNREACHABLE",
            severity="warning",
            title="Cartesian target pose is outside kinematic workspace reach",
            likely_causes=(
                "Commanded Pose3D exceeds maximum link reach or requires a singular wrist pose.",
            ),
            recommended_checks=(
                "Enable the Reach dome overlay in Operate to verify workspace bounds.",
                "Unlock RPY orientation or adjust the target Pose3D closer to the robot base.",
            ),
        )
    if "torque_saturation" in normalized or "torque saturation" in normalized:
        return FaultDiagnosis(
            fault_code="TORQUE_SATURATION",
            severity="error",
            title="Actuator torque saturation triggered safe_stop()",
            likely_causes=(
                "Payload, contact, or acceleration exceeded actuator max_torque_nm.",
                "Injected torque saturation fault scenario active in simulation.",
            ),
            recommended_checks=(
                "Inspect peak torque % in Kinematics & Motion Lab Pre-Flight Analysis.",
                "Reduce max_speed or acceleration scale before resetting safe_stop.",
            ),
        )
    if "sensor_disconnect" in normalized or "sensor disconnect" in normalized:
        return FaultDiagnosis(
            fault_code="SENSOR_DISCONNECT",
            severity="error",
            title="Sensor feed disconnected; safe_stop() enforced",
            likely_causes=(
                "Required feedback or spatial sensor stopped producing frames.",
                "Injected sensor disconnect fault scenario active in simulation.",
            ),
            recommended_checks=(
                "Verify sensor lifecycle health and dependency order in Robot Builder.",
                "Clear fault condition and re-run pre-flight checks before restarting.",
            ),
        )
    if "packet_loss" in normalized or "packet loss" in normalized:
        return FaultDiagnosis(
            fault_code="PACKET_LOSS_EXCEEDED",
            severity="error",
            title="Consecutive command packet loss exceeded threshold",
            likely_causes=(
                "Transport link dropped consecutive actuator command frames.",
                "Injected packet loss fault scenario active in simulation.",
            ),
            recommended_checks=(
                "Check sequence gap counters and bus congestion metrics in Monitor (M10).",
                "Verify watchdog timeout margin before resuming.",
            ),
        )
    if "latency" in normalized and "exceeded" in normalized:
        return FaultDiagnosis(
            fault_code="LATENCY_DEADLINE_EXCEEDED",
            severity="error",
            title="Command latency exceeded control-loop deadline",
            likely_causes=(
                "Control command arrived later than the configured latency budget.",
                "Injected artificial latency fault scenario active in simulation.",
            ),
            recommended_checks=(
                "Reduce control-loop jitter or adjust physics/telemetry decimation rates.",
            ),
        )
    if "deadline exceeded" in normalized:
        return FaultDiagnosis(
            fault_code="OPERATION_DEADLINE_EXCEEDED",
            severity="error",
            title="Runtime operation deadline exceeded",
            likely_causes=(
                "Backend driver or device I/O blocked longer than the configured RB-1 deadline.",
                "Host CPU contention or stalled serial/bus response.",
            ),
            recommended_checks=(
                "Inspect Runtime event history for the resource correlation ID.",
                "Verify driver timeout policy and device responsiveness before restarting.",
            ),
        )
    if "backend unavailable" in normalized:
        return FaultDiagnosis(
            fault_code="BACKEND_UNAVAILABLE",
            severity="error",
            title="Resource backend unavailable",
            likely_causes=(
                "Underlying device disconnected or driver initialization failed.",
                "OS permission error on serial/USB/CAN interface.",
            ),
            recommended_checks=(
                "Check Runtime process logs and physical device connection.",
                "Run device preflight checks before re-enabling the component.",
            ),
        )
    if "safe-stop failed" in normalized:
        return FaultDiagnosis(
            fault_code="SAFE_STOP_FAILED",
            severity="error",
            title="Best-effort software safe-stop failed",
            likely_causes=(
                "Actuator stopped responding during shutdown or safe-stop command.",
                "Bus link dropped before zero-velocity command was acknowledged.",
            ),
            recommended_checks=(
                "Verify physical hardware is in a safe state using external hardware E-stop.",
                "Inspect fault events before powering or commanding actuators again.",
            ),
        )
    if (
        "safe_stop_engaged" in normalized
        or "safe_stop:" in normalized
        or "safe stop" in normalized
        or "e-stop" in normalized
        or "estop" in normalized
    ):
        return FaultDiagnosis(
            fault_code="SAFE_STOP_ENGAGED",
            severity="error",
            title="Software safe_stop() engaged; motion commands latched off",
            likely_causes=(
                "Operator triggered Safe Stop (Space / E-Stop) in Operate or via Python SDK.",
                "A PolicyShield or runtime guard halted motion to prevent unsafe actuation.",
            ),
            recommended_checks=(
                "Inspect the preceding frame in Observe -> Replay to confirm the stop trigger.",
                "Clear workspace hazards before resuming in Operate.",
            ),
        )
    if "session_not_running" in normalized or "session stopped" in normalized:
        return FaultDiagnosis(
            fault_code="RUNTIME_SESSION_STOPPED",
            severity="warning",
            title="Observed Runtime session stopped",
            likely_causes=(
                "The foreground `hiyelx runtime start` process exited or was stopped.",
            ),
            recommended_checks=(
                "Start a new local session or select another active session.",
            ),
        )
    return FaultDiagnosis(
        fault_code="RUNTIME_DIAGNOSTIC_WARNING",
        severity="warning",
        title="Runtime diagnostic condition reported",
        likely_causes=("Sanitized runtime condition or transient observation failure.",),
        recommended_checks=("Review structured logs and Runtime health snapshot.",),
    )


def build_telemetry_frame(
    *,
    session: str,
    snapshot: SimulationPreviewSnapshot,
    sequence_number: int,
    sampling_rate_hz: float,
    buffer_limit: int = DEFAULT_TELEMETRY_BUFFER_LIMIT,
    dropped_frames: int = 0,
    correlation_id: str | None = None,
) -> TelemetryFrame:
    """Build one canonical schema-v1 TelemetryFrame from a SimulationPreviewSnapshot."""
    now_mono_ms = round(time.monotonic() * 1000.0, 3)
    now_utc = datetime.now(UTC).isoformat().replace("+00:00", "Z")
    corr = correlation_id or f"{session}-seq-{sequence_number}"
    resources = tuple(
        {
            "health_status": resource.health_status.value,
            "health_summary": resource.health_summary,
            "identity": resource.identity.value,
            "kind": resource.kind,
            "lifecycle_state": resource.lifecycle_state.value,
            "state": {
                "angular_position_radians": resource.state.angular_position_radians,
                "angular_velocity_radians_per_second": (
                    resource.state.angular_velocity_radians_per_second
                ),
                "revision": resource.state.revision,
                "simulation_time_seconds": resource.state.simulation_time_seconds,
            },
        }
        for resource in snapshot.resources
    )
    return TelemetryFrame(
        schema_version=TELEMETRY_SCHEMA_VERSION,
        session=session,
        sequence_number=sequence_number,
        timestamp_monotonic_ms=now_mono_ms,
        timestamp_utc=now_utc,
        sampling_rate_hz=sampling_rate_hz,
        buffer_limit=buffer_limit,
        dropped_frames=dropped_frames,
        correlation_id=corr,
        runtime_state=snapshot.runtime_state.value,
        resources=resources,
    )


def format_sse_event(
    event: str,
    event_id: int,
    payload: Mapping[str, object],
) -> bytes:
    """Encode one compact UTF-8 Server-Sent Events frame."""
    encoded = json.dumps(
        payload,
        allow_nan=False,
        ensure_ascii=False,
        separators=(",", ":"),
        sort_keys=True,
    )
    return f"id: {event_id}\nevent: {event}\ndata: {encoded}\n\n".encode()
