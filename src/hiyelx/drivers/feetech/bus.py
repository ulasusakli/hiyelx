"""Multi-actuator Feetech STS3215 ``SyncBusTransport`` over STS Protocol v0."""

from __future__ import annotations

import asyncio
import time
from collections.abc import Mapping, Sequence
from types import MappingProxyType

from hiyelx.components import MotorCommand, MotorState, SyncBusError
from hiyelx.drivers.feetech.constants import (
    ADDR_GOAL_SPEED,
    ADDR_TORQUE_ENABLE,
    DEFAULT_BAUDRATE,
    GOAL_BLOCK_ADDRESS,
    GOAL_BLOCK_LENGTH,
    PRESENT_TELEMETRY_ADDRESS,
    PRESENT_TELEMETRY_LENGTH,
    STS_CENTER_TICK,
    TORQUE_DISABLED,
)
from hiyelx.drivers.feetech.errors import FeetechDriverError
from hiyelx.drivers.feetech.protocol import (
    StsStatusPacket,
    build_ping_packet,
    build_sync_read_packet,
    build_sync_write_packet,
    decode_telemetry_block,
    pack_goal_position_block,
    parse_status_packet,
    rad_per_sec_to_sts_speed,
    radians_to_sts_tick,
)
from hiyelx.drivers.feetech.transport import (
    FeetechSerialTransport,
    PySerialFeetechTransport,
)


def read_status_packet(transport: FeetechSerialTransport) -> StsStatusPacket:
    """Read one framed STS v0 status packet from a blocking serial transport."""
    header_and_meta = transport.read_exact(4)
    length = header_and_meta[3]
    if length < 2:
        return parse_status_packet(header_and_meta)
    remainder = transport.read_exact(length)
    return parse_status_packet(header_and_meta + remainder)


class FeetechSyncBusTransport:
    """HAL v2 ``SyncBusTransport`` implementing STS3215 SyncRead / SyncWrite frames."""

    def __init__(
        self,
        port: str = "/dev/ttyUSB0",
        *,
        baudrate: int = DEFAULT_BAUDRATE,
        timeout_s: float = 0.05,
        center_tick: int = STS_CENTER_TICK,
        max_torque_nm: float = 1.65,
        transport: FeetechSerialTransport | None = None,
    ) -> None:
        self._port = port
        self._baudrate = baudrate
        self._timeout_s = timeout_s
        self._center_tick = center_tick
        self._max_torque_nm = max_torque_nm
        self._transport: FeetechSerialTransport = transport or PySerialFeetechTransport()
        self._is_open = False
        self._lock = asyncio.Lock()

    @property
    def is_open(self) -> bool:
        return self._is_open

    async def open(self) -> None:
        async with self._lock:
            try:
                await asyncio.to_thread(
                    self._transport.open,
                    self._port,
                    self._baudrate,
                    self._timeout_s,
                )
            except Exception as exc:
                raise SyncBusError(f"failed to open Feetech sync bus on {self._port!r}") from exc
            self._is_open = True

    async def close(self) -> None:
        async with self._lock:
            self._is_open = False
            await asyncio.to_thread(self._transport.close)

    async def ping(self, bus_id: int) -> bool:
        async with self._lock:
            self._require_open()
            try:
                packet = build_ping_packet(bus_id)
                reply = await asyncio.to_thread(self._exchange_single, packet)
            except (FeetechDriverError, OSError):
                return False
            return reply.bus_id == bus_id and reply.error_byte == 0

    async def sync_read_states(self, bus_ids: Sequence[int]) -> Mapping[int, MotorState]:
        async with self._lock:
            self._require_open()
            if not bus_ids:
                raise SyncBusError("sync_read_states requires at least one bus_id")
            try:
                packet = build_sync_read_packet(
                    PRESENT_TELEMETRY_ADDRESS,
                    PRESENT_TELEMETRY_LENGTH,
                    bus_ids,
                )
                replies = await asyncio.to_thread(self._exchange_multi, packet, len(bus_ids))
            except FeetechDriverError as exc:
                raise SyncBusError(f"Feetech sync_read_states failed: {exc}") from exc

            now = time.monotonic()
            expected = set(bus_ids)
            out: dict[int, MotorState] = {}
            for reply in replies:
                if reply.error_byte != 0:
                    raise SyncBusError(
                        f"Feetech servo {reply.bus_id} reported device error "
                        f"0x{reply.error_byte:02x}"
                    )
                try:
                    out[reply.bus_id] = decode_telemetry_block(
                        reply.params,
                        max_torque_nm=self._max_torque_nm,
                        center_tick=self._center_tick,
                        timestamp_monotonic_s=now,
                    )
                except FeetechDriverError as exc:
                    raise SyncBusError(str(exc)) from exc

            if set(out.keys()) != expected:
                raise SyncBusError(
                    f"Feetech sync_read_states missing responses "
                    f"(expected={sorted(expected)}, got={sorted(out.keys())})"
                )
            return MappingProxyType(out)

    async def sync_write_commands(self, commands: Mapping[int, MotorCommand]) -> None:
        async with self._lock:
            self._require_open()
            if not commands:
                raise SyncBusError("sync_write_commands requires at least one command")

            position_items: list[tuple[int, bytes]] = []
            velocity_items: list[tuple[int, bytes]] = []
            try:
                for bid, cmd in commands.items():
                    if cmd.mode == "position" and cmd.position_radians is not None:
                        tick = radians_to_sts_tick(
                            cmd.position_radians,
                            center_tick=self._center_tick,
                        )
                        speed_raw = (
                            rad_per_sec_to_sts_speed(cmd.max_velocity_rad_s)
                            if cmd.max_velocity_rad_s is not None
                            else 0
                        )
                        position_items.append(
                            (bid, pack_goal_position_block(tick, speed_raw=speed_raw))
                        )
                    elif cmd.mode == "velocity":
                        speed_raw = rad_per_sec_to_sts_speed(
                            cmd.angular_velocity_radians_per_second
                        )
                        velocity_items.append((bid, speed_raw.to_bytes(2, "little")))
                    else:
                        raise SyncBusError(
                            f"Feetech STS3215 sync bus does not support mode {cmd.mode!r}"
                        )

                if position_items:
                    frame = build_sync_write_packet(
                        GOAL_BLOCK_ADDRESS,
                        GOAL_BLOCK_LENGTH,
                        position_items,
                    )
                    await asyncio.to_thread(self._send_broadcast, frame)
                if velocity_items:
                    frame = build_sync_write_packet(
                        ADDR_GOAL_SPEED,
                        2,
                        velocity_items,
                    )
                    await asyncio.to_thread(self._send_broadcast, frame)
            except FeetechDriverError as exc:
                raise SyncBusError(f"Feetech sync_write_commands failed: {exc}") from exc

    async def sync_disable_torque(self, bus_ids: Sequence[int]) -> None:
        async with self._lock:
            self._require_open()
            if not bus_ids:
                raise SyncBusError("sync_disable_torque requires at least one bus_id")
            try:
                items = [(bid, bytes((TORQUE_DISABLED,))) for bid in bus_ids]
                frame = build_sync_write_packet(ADDR_TORQUE_ENABLE, 1, items)
                await asyncio.to_thread(self._send_broadcast, frame)
            except FeetechDriverError as exc:
                raise SyncBusError(f"Feetech sync_disable_torque failed: {exc}") from exc

    def _require_open(self) -> None:
        if not self._is_open:
            raise SyncBusError("Feetech sync bus transport is not open")

    def _exchange_single(self, packet: bytes) -> StsStatusPacket:
        self._transport.flush_input()
        self._transport.write_bytes(packet)
        return read_status_packet(self._transport)

    def _exchange_multi(self, packet: bytes, count: int) -> list[StsStatusPacket]:
        self._transport.flush_input()
        self._transport.write_bytes(packet)
        return [read_status_packet(self._transport) for _ in range(count)]

    def _send_broadcast(self, packet: bytes) -> None:
        self._transport.write_bytes(packet)
