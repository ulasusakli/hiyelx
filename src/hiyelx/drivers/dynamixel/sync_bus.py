"""Multi-actuator DYNAMIXEL XL430 ``SyncBusTransport`` (position & velocity)."""

from __future__ import annotations

import asyncio
import time
from collections.abc import Mapping, Sequence
from types import MappingProxyType

from hiyelx.components import MotorCommand, MotorState, SyncBusError
from hiyelx.drivers.dynamixel.constants import (
    EXPECTED_MODEL_NUMBER,
    EXTENDED_POSITION_CONTROL_MODE,
    GOAL_POSITION_ADDRESS,
    GOAL_POSITION_SIZE,
    GOAL_VELOCITY_ADDRESS,
    GOAL_VELOCITY_SIZE,
    OPERATING_MODE_ADDRESS,
    OPERATING_MODE_SIZE,
    POSITION_CONTROL_MODE,
    PRESENT_POSITION_ADDRESS,
    PRESENT_POSITION_SIZE,
    PRESENT_VELOCITY_ADDRESS,
    PRESENT_VELOCITY_SIZE,
    PROFILE_VELOCITY_ADDRESS,
    PROFILE_VELOCITY_SIZE,
    SUPPORTED_BAUD_RATES,
    TORQUE_DISABLED,
    TORQUE_ENABLE_ADDRESS,
    TORQUE_ENABLE_SIZE,
    TORQUE_ENABLED,
    VELOCITY_CONTROL_MODE,
)
from hiyelx.drivers.dynamixel.conversion import (
    PositionNotRepresentableError,
    VelocityNotRepresentableError,
    encode_signed_32,
    radians_per_second_to_raw,
    radians_to_raw_position,
    raw_position_to_radians,
    raw_velocity_to_radians_per_second,
)
from hiyelx.drivers.dynamixel.settings import XL430OperatingMode
from hiyelx.drivers.dynamixel.transport import (
    DynamixelTransport,
    DynamixelTransportError,
    SdkDynamixelTransport,
)

_OPERATING_MODE_CODES: dict[XL430OperatingMode, int] = {
    "velocity": VELOCITY_CONTROL_MODE,
    "position": POSITION_CONTROL_MODE,
    "extended_position": EXTENDED_POSITION_CONTROL_MODE,
}


class DynamixelSyncBusTransport:
    """HAL v2 ``SyncBusTransport`` coordinating multiple XL430 servos on one TTL bus."""

    def __init__(
        self,
        device: str = "/dev/ttyUSB0",
        *,
        baud_rate: int = 1_000_000,
        bus_ids: Sequence[int] = (),
        operating_mode: XL430OperatingMode = "extended_position",
        verify_model_number: bool = True,
        transport: DynamixelTransport | None = None,
    ) -> None:
        if baud_rate not in SUPPORTED_BAUD_RATES:
            raise SyncBusError(f"unsupported DYNAMIXEL baud_rate {baud_rate}")
        self._device = device
        self._baud_rate = baud_rate
        self._configured_ids = tuple(bus_ids)
        self._operating_mode: XL430OperatingMode = operating_mode
        self._verify_model_number = verify_model_number
        self._transport = transport
        self._is_open = False
        self._lock = asyncio.Lock()

    @property
    def is_open(self) -> bool:
        return self._is_open

    @property
    def operating_mode(self) -> XL430OperatingMode:
        return self._operating_mode

    def _get_transport(self) -> DynamixelTransport:
        if self._transport is None:
            self._transport = SdkDynamixelTransport(self._device)
        return self._transport

    async def open(self) -> None:
        async with self._lock:
            transport = self._get_transport()
            try:
                await asyncio.to_thread(self._open_and_configure_blocking, transport)
            except SyncBusError:
                raise
            except Exception as exc:
                raise SyncBusError(
                    f"failed to open DYNAMIXEL sync bus on {self._device!r}: {exc}"
                ) from exc
            self._is_open = True

    async def close(self) -> None:
        async with self._lock:
            self._is_open = False
            if self._transport is not None:
                await asyncio.to_thread(self._transport.close_port)

    async def ping(self, bus_id: int) -> bool:
        async with self._lock:
            self._require_open()
            transport = self._get_transport()
            try:
                model_num = await asyncio.to_thread(transport.ping, bus_id)
            except (DynamixelTransportError, OSError):
                return False
            return not (self._verify_model_number and model_num != EXPECTED_MODEL_NUMBER)

    async def sync_read_states(self, bus_ids: Sequence[int]) -> Mapping[int, MotorState]:
        async with self._lock:
            self._require_open()
            if not bus_ids:
                raise SyncBusError("sync_read_states requires at least one bus_id")
            transport = self._get_transport()
            try:
                states = await asyncio.to_thread(self._read_batch_blocking, transport, bus_ids)
            except Exception as exc:
                raise SyncBusError(f"DYNAMIXEL sync_read_states failed: {exc}") from exc
            return MappingProxyType(states)

    async def sync_write_commands(self, commands: Mapping[int, MotorCommand]) -> None:
        async with self._lock:
            self._require_open()
            if not commands:
                raise SyncBusError("sync_write_commands requires at least one command")
            transport = self._get_transport()
            encoded_writes: list[tuple[int, int, int, int]] = []
            is_extended = self._operating_mode == "extended_position"
            for bid, cmd in commands.items():
                if self._operating_mode == "velocity":
                    if cmd.mode != "velocity":
                        raise SyncBusError(
                            f"DYNAMIXEL sync bus in velocity mode rejected "
                            f"{cmd.mode!r} for ID {bid}"
                        )
                    try:
                        raw_vel = radians_per_second_to_raw(
                            cmd.angular_velocity_radians_per_second
                        )
                    except VelocityNotRepresentableError as exc:
                        raise SyncBusError(str(exc)) from exc
                    encoded_writes.append(
                        (bid, GOAL_VELOCITY_ADDRESS, GOAL_VELOCITY_SIZE, encode_signed_32(raw_vel))
                    )
                else:
                    if cmd.mode != "position" or cmd.position_radians is None:
                        raise SyncBusError(
                            f"DYNAMIXEL sync bus in {self._operating_mode} mode rejected "
                            f"{cmd.mode!r} for ID {bid}"
                        )
                    if cmd.max_velocity_rad_s is not None:
                        try:
                            raw_profile = abs(radians_per_second_to_raw(cmd.max_velocity_rad_s))
                        except VelocityNotRepresentableError as exc:
                            raise SyncBusError(str(exc)) from exc
                        encoded_writes.append(
                            (
                                bid,
                                PROFILE_VELOCITY_ADDRESS,
                                PROFILE_VELOCITY_SIZE,
                                encode_signed_32(raw_profile),
                            )
                        )
                    try:
                        raw_pos = radians_to_raw_position(
                            cmd.position_radians,
                            extended=is_extended,
                        )
                    except PositionNotRepresentableError as exc:
                        raise SyncBusError(str(exc)) from exc
                    encoded_writes.append(
                        (bid, GOAL_POSITION_ADDRESS, GOAL_POSITION_SIZE, encode_signed_32(raw_pos))
                    )
            try:
                await asyncio.to_thread(self._write_batch_blocking, transport, encoded_writes)
            except Exception as exc:
                raise SyncBusError(f"DYNAMIXEL sync_write_commands failed: {exc}") from exc

    async def sync_disable_torque(self, bus_ids: Sequence[int]) -> None:
        async with self._lock:
            self._require_open()
            if not bus_ids:
                raise SyncBusError("sync_disable_torque requires at least one bus_id")
            transport = self._get_transport()
            writes = [
                (bid, TORQUE_ENABLE_ADDRESS, TORQUE_ENABLE_SIZE, TORQUE_DISABLED)
                for bid in bus_ids
            ]
            try:
                await asyncio.to_thread(self._write_batch_blocking, transport, writes)
            except Exception as exc:
                raise SyncBusError(f"DYNAMIXEL sync_disable_torque failed: {exc}") from exc

    def _require_open(self) -> None:
        if not self._is_open:
            raise SyncBusError("DYNAMIXEL sync bus transport is not open")

    def _open_and_configure_blocking(self, transport: DynamixelTransport) -> None:
        transport.open_port()
        try:
            transport.set_baud_rate(self._baud_rate)
            mode_code = _OPERATING_MODE_CODES[self._operating_mode]
            for bid in self._configured_ids:
                model_num = transport.ping(bid)
                if self._verify_model_number and model_num != EXPECTED_MODEL_NUMBER:
                    raise SyncBusError(
                        f"unexpected DYNAMIXEL model {model_num} on ID {bid} "
                        f"(expected {EXPECTED_MODEL_NUMBER})"
                    )
                transport.write(bid, TORQUE_ENABLE_ADDRESS, TORQUE_ENABLE_SIZE, TORQUE_DISABLED)
                transport.write(bid, OPERATING_MODE_ADDRESS, OPERATING_MODE_SIZE, mode_code)
                if self._operating_mode == "velocity":
                    transport.write(bid, GOAL_VELOCITY_ADDRESS, GOAL_VELOCITY_SIZE, 0)
                else:
                    current_pos = transport.read(
                        bid, PRESENT_POSITION_ADDRESS, PRESENT_POSITION_SIZE
                    )
                    transport.write(bid, GOAL_POSITION_ADDRESS, GOAL_POSITION_SIZE, current_pos)
                transport.write(bid, TORQUE_ENABLE_ADDRESS, TORQUE_ENABLE_SIZE, TORQUE_ENABLED)
        except Exception:
            transport.close_port()
            raise

    @staticmethod
    def _read_batch_blocking(
        transport: DynamixelTransport,
        bus_ids: Sequence[int],
    ) -> dict[int, MotorState]:
        now = time.monotonic()
        out: dict[int, MotorState] = {}
        for bid in bus_ids:
            raw_pos = transport.read(bid, PRESENT_POSITION_ADDRESS, PRESENT_POSITION_SIZE)
            raw_vel = transport.read(bid, PRESENT_VELOCITY_ADDRESS, PRESENT_VELOCITY_SIZE)
            out[bid] = MotorState(
                angular_position_radians=raw_position_to_radians(raw_pos),
                angular_velocity_radians_per_second=raw_velocity_to_radians_per_second(raw_vel),
                timestamp_monotonic_s=now,
            )
        return out

    @staticmethod
    def _write_batch_blocking(
        transport: DynamixelTransport,
        writes: Sequence[tuple[int, int, int, int]],
    ) -> None:
        for bid, address, size, value in writes:
            transport.write(bid, address, size, value)
