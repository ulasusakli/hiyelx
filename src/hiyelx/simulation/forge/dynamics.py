"""Pure-Python Sim-to-Real actuator dynamics, latency buffers, and quantization helpers.

Used inside ``HIYELX Forge`` (and testable independently without installing MuJoCo) to model:
- Linear DC/BLDC actuator torque-speed envelopes
- Gearbox backlash deadband
- Deterministic FIFO command (TX) and observation (RX) bus latency with seeded jitter
- Magnetic/optical encoder angle quantization
"""

from __future__ import annotations

from collections import deque
from math import copysign
from random import Random

from hiyelx.simulation.backend import SimulationCommand


def apply_gear_backlash(pos_error_rad: float, backlash_rad: float) -> float:
    """Apply symmetric gear-mesh backlash deadband to a joint position error."""
    if backlash_rad <= 0.0:
        return pos_error_rad
    half_play = backlash_rad * 0.5
    magnitude = abs(pos_error_rad)
    if magnitude <= half_play:
        return 0.0
    return copysign(magnitude - half_play, pos_error_rad)


def apply_torque_speed_envelope(
    raw_torque_nm: float,
    velocity_rad_s: float,
    *,
    stall_torque_nm: float,
    no_load_speed_rad_s: float | None = None,
) -> tuple[float, bool]:
    """Clamp desired actuator torque against stall torque and optional torque-speed curve.

    When motoring (torque and angular velocity share the same sign), available torque
    derates linearly from ``stall_torque_nm`` at 0 rad/s to ``0`` at ``no_load_speed_rad_s``.
    When braking (opposing velocity), full ``stall_torque_nm`` remains available.
    """
    limit = max(0.0, stall_torque_nm)
    if (
        no_load_speed_rad_s is not None
        and no_load_speed_rad_s > 0.0
        and raw_torque_nm * velocity_rad_s > 0.0
    ):
        speed_ratio = abs(velocity_rad_s) / no_load_speed_rad_s
        limit = limit * max(0.0, 1.0 - speed_ratio)

    clamped = max(-limit, min(limit, raw_torque_nm))
    saturated = abs(raw_torque_nm) > limit + 1e-6
    return (clamped, saturated)


def quantize_encoder(angle_rad: float, resolution_rad: float) -> float:
    """Quantize a continuous joint angle to discrete encoder ticks."""
    if resolution_rad <= 0.0:
        return angle_rad
    return round(angle_rad / resolution_rad) * resolution_rad


class CommandLatencyBuffer:
    """Monotonic FIFO TX latency queue modeling serial/CAN command transport delay."""

    def __init__(
        self,
        *,
        tx_latency_ms: float = 0.0,
        jitter_ms: float = 0.0,
        seed: int = 42,
    ) -> None:
        self._base_delay_s = max(0.0, tx_latency_ms) / 1000.0
        self._jitter_s = max(0.0, jitter_ms) / 1000.0
        self._seed = seed
        self._rng = Random(seed)
        self._queue: deque[tuple[float, SimulationCommand]] = deque()
        self._last_deliver_at = 0.0

    @property
    def active(self) -> bool:
        return self._base_delay_s > 0.0 or self._jitter_s > 0.0

    @property
    def pending_count(self) -> int:
        return len(self._queue)

    def reset(self) -> None:
        self._queue.clear()
        self._last_deliver_at = 0.0
        self._rng = Random(self._seed)

    def enqueue(self, sim_time_s: float, command: SimulationCommand) -> float:
        """Schedule ``command`` for delivery while preserving non-reordering FIFO order."""
        jitter = self._rng.uniform(-self._jitter_s, self._jitter_s) if self._jitter_s > 0.0 else 0.0
        delay_s = max(0.0, self._base_delay_s + jitter)
        deliver_at = max(self._last_deliver_at, sim_time_s + delay_s)
        self._last_deliver_at = deliver_at
        self._queue.append((deliver_at, command))
        return deliver_at

    def pop_ready(self, sim_time_s: float) -> list[SimulationCommand]:
        """Return all commands whose delivery timestamp is <= ``sim_time_s``."""
        ready: list[SimulationCommand] = []
        while self._queue and self._queue[0][0] <= sim_time_s + 1e-12:
            _, cmd = self._queue.popleft()
            ready.append(cmd)
        return ready


class ObservationLatencyBuffer:
    """Bounded RX telemetry history buffer modeling delayed joint-state feedback."""

    def __init__(self, *, rx_latency_ms: float = 0.0, max_samples: int = 256) -> None:
        self._delay_s = max(0.0, rx_latency_ms) / 1000.0
        self._history: deque[tuple[float, dict[str, tuple[float, float]]]] = deque(
            maxlen=max(8, max_samples)
        )

    @property
    def active(self) -> bool:
        return self._delay_s > 0.0

    def reset(self) -> None:
        self._history.clear()

    def record(self, sim_time_s: float, joint_pv: dict[str, tuple[float, float]]) -> None:
        """Append one true joint ``(pos_rad, vel_rad_s)`` snapshot at ``sim_time_s``."""
        self._history.append((sim_time_s, dict(joint_pv)))

    def sample(self, sim_time_s: float) -> dict[str, tuple[float, float]] | None:
        """Return the latest snapshot recorded at or before ``sim_time_s - rx_latency``."""
        if not self._history:
            return None
        target_t = sim_time_s - self._delay_s
        chosen = self._history[0][1]
        for ts, snapshot in self._history:
            if ts <= target_t + 1e-12:
                chosen = snapshot
            else:
                break
        return chosen
