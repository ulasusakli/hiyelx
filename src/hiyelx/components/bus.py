"""Vendor-neutral multi-actuator ``SyncBusTransport`` contract for serial/CAN buses."""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from types import MappingProxyType
from typing import Protocol, runtime_checkable

from hiyelx.components.motor import MotorCommand, MotorState


class SyncBusError(Exception):
    """Raised when a synchronized actuator bus operation fails or targets an unknown ID."""


@runtime_checkable
class SyncBusTransport(Protocol):
    """Protocol for single-frame multi-actuator ``SyncRead`` / ``SyncWrite`` hardware buses."""

    async def open(self) -> None:
        """Open the underlying serial/CAN bus connection."""
        ...

    async def close(self) -> None:
        """Close the underlying bus connection cleanly."""
        ...

    async def ping(self, bus_id: int) -> bool:
        """Return True if actuator ``bus_id`` responds on the bus."""
        ...

    async def sync_read_states(self, bus_ids: Sequence[int]) -> Mapping[int, MotorState]:
        """Read synchronized SI ``MotorState`` snapshots for every requested ``bus_id``."""
        ...

    async def sync_write_commands(self, commands: Mapping[int, MotorCommand]) -> None:
        """Write synchronized SI ``MotorCommand`` payloads to every actuator in ``commands``."""
        ...

    async def sync_disable_torque(self, bus_ids: Sequence[int]) -> None:
        """Disable torque / output stage on every requested ``bus_id`` for safe stop."""
        ...


class InMemorySyncBusTransport:
    """Deterministic software-only ``SyncBusTransport`` for testing and HAL compliance."""

    def __init__(self, bus_ids: Sequence[int]) -> None:
        unique = tuple(sorted(set(bus_ids)))
        if not unique or any(bid < 0 for bid in unique):
            raise SyncBusError("bus_ids must contain at least one non-negative integer ID")
        self._bus_ids = unique
        self._is_open = False
        self._states: dict[int, MotorState] = {
            bid: MotorState(0.0, 0.0, torque_nm=0.0) for bid in unique
        }
        self._torque_enabled: dict[int, bool] = dict.fromkeys(unique, True)
        self._last_commands: dict[int, MotorCommand] = {}
        self._events: list[str] = []

    @property
    def is_open(self) -> bool:
        return self._is_open

    @property
    def bus_ids(self) -> tuple[int, ...]:
        return self._bus_ids

    @property
    def events(self) -> tuple[str, ...]:
        return tuple(self._events)

    @property
    def last_commands(self) -> Mapping[int, MotorCommand]:
        return MappingProxyType(dict(self._last_commands))

    def is_torque_enabled(self, bus_id: int) -> bool:
        if bus_id not in self._torque_enabled:
            raise SyncBusError(f"unknown bus_id {bus_id}")
        return self._torque_enabled[bus_id]

    async def open(self) -> None:
        self._is_open = True
        self._events.append("open")

    async def close(self) -> None:
        self._is_open = False
        self._events.append("close")

    async def ping(self, bus_id: int) -> bool:
        self._require_open()
        return bus_id in self._states

    async def sync_read_states(self, bus_ids: Sequence[int]) -> Mapping[int, MotorState]:
        self._require_open()
        out: dict[int, MotorState] = {}
        for bid in bus_ids:
            if bid not in self._states:
                raise SyncBusError(f"unknown bus_id {bid}")
            out[bid] = self._states[bid]
        self._events.append(f"sync_read:{len(out)}")
        return MappingProxyType(out)

    async def sync_write_commands(self, commands: Mapping[int, MotorCommand]) -> None:
        self._require_open()
        for bid in commands:
            if bid not in self._states:
                raise SyncBusError(f"unknown bus_id {bid}")
        for bid, cmd in commands.items():
            prev = self._states[bid]
            self._torque_enabled[bid] = True
            self._last_commands[bid] = cmd
            if cmd.mode == "position" and cmd.position_radians is not None:
                self._states[bid] = MotorState(
                    angular_position_radians=cmd.position_radians,
                    angular_velocity_radians_per_second=0.0,
                    torque_nm=cmd.torque_feedforward_nm,
                )
            elif cmd.mode == "torque" and cmd.torque_nm is not None:
                self._states[bid] = MotorState(
                    angular_position_radians=prev.angular_position_radians,
                    angular_velocity_radians_per_second=prev.angular_velocity_radians_per_second,
                    torque_nm=cmd.torque_nm,
                )
            elif cmd.mode == "impedance" and cmd.position_radians is not None:
                kp = cmd.kp or 0.0
                kd = cmd.kd or 0.0
                tau = (
                    kp * (cmd.position_radians - prev.angular_position_radians)
                    + kd * (
                        cmd.angular_velocity_radians_per_second
                        - prev.angular_velocity_radians_per_second
                    )
                    + cmd.torque_feedforward_nm
                )
                self._states[bid] = MotorState(
                    angular_position_radians=cmd.position_radians,
                    angular_velocity_radians_per_second=cmd.angular_velocity_radians_per_second,
                    torque_nm=tau,
                )
            else:
                self._states[bid] = MotorState(
                    angular_position_radians=prev.angular_position_radians,
                    angular_velocity_radians_per_second=cmd.angular_velocity_radians_per_second,
                    torque_nm=0.0,
                )
        self._events.append(f"sync_write:{len(commands)}")

    async def sync_disable_torque(self, bus_ids: Sequence[int]) -> None:
        self._require_open()
        for bid in bus_ids:
            if bid not in self._states:
                raise SyncBusError(f"unknown bus_id {bid}")
            self._torque_enabled[bid] = False
            prev = self._states[bid]
            self._states[bid] = MotorState(
                angular_position_radians=prev.angular_position_radians,
                angular_velocity_radians_per_second=0.0,
                torque_nm=0.0,
            )
        self._events.append(f"sync_disable:{len(bus_ids)}")

    def _require_open(self) -> None:
        if not self._is_open:
            raise SyncBusError("sync bus transport is not open")
