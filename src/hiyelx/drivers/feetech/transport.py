"""Serial transport seam, isolated pyserial adapter, and stateful fake STS3215 bus."""

from __future__ import annotations

import struct
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Protocol, cast

from hiyelx.drivers.feetech.constants import (
    ADDR_GOAL_POSITION,
    ADDR_GOAL_SPEED,
    ADDR_MODEL_NUMBER,
    ADDR_OPERATING_MODE,
    ADDR_PRESENT_LOAD,
    ADDR_PRESENT_POSITION,
    ADDR_PRESENT_SPEED,
    ADDR_PRESENT_TEMPERATURE,
    ADDR_PRESENT_VOLTAGE,
    ADDR_TORQUE_ENABLE,
    EXPECTED_STS3215_MODEL_NUMBER,
    INST_PING,
    INST_READ,
    INST_SYNC_READ,
    INST_SYNC_WRITE,
    INST_WRITE,
    MODE_POSITION,
    STS_BROADCAST_ID,
    STS_CENTER_TICK,
    STS_HEADER,
)
from hiyelx.drivers.feetech.errors import FeetechCommunicationError
from hiyelx.drivers.feetech.protocol import (
    build_status_packet,
    compute_sts_checksum,
)


class FeetechSerialTransport(Protocol):
    """Small blocking byte-stream contract consumed by Feetech bus and motor drivers."""

    def open(self, port: str, baudrate: int, timeout_s: float) -> None: ...

    def close(self) -> None: ...

    def flush_input(self) -> None: ...

    def write_bytes(self, data: bytes) -> None: ...

    def read_exact(self, size: int) -> bytes: ...


class _PySerialPort(Protocol):
    is_open: bool

    def close(self) -> None: ...

    def reset_input_buffer(self) -> None: ...

    def write(self, data: bytes) -> int | None: ...

    def flush(self) -> None: ...

    def read(self, size: int) -> bytes: ...


class _PySerialModule(Protocol):
    def Serial(
        self,
        *,
        port: str,
        baudrate: int,
        timeout: float,
        write_timeout: float,
    ) -> _PySerialPort: ...


def _load_pyserial() -> _PySerialModule:
    try:
        import serial  # pyright: ignore[reportMissingModuleSource,reportMissingTypeStubs]
    except ModuleNotFoundError as exc:
        raise ImportError(
            "Feetech STS3215 hardware transport requires the optional 'hiyelx[feetech]' extra "
            "(install with: uv add 'hiyelx[feetech]' or pip install 'hiyelx[feetech]')."
        ) from exc
    return cast(_PySerialModule, cast(object, serial))


class PySerialFeetechTransport:
    """Blocking pyserial UART adapter; construction performs no I/O."""

    def __init__(self) -> None:
        self._port: _PySerialPort | None = None

    def open(self, port: str, baudrate: int, timeout_s: float) -> None:
        serial_mod = _load_pyserial()
        try:
            self._port = serial_mod.Serial(
                port=port,
                baudrate=baudrate,
                timeout=timeout_s,
                write_timeout=timeout_s,
            )
        except Exception as exc:
            raise FeetechCommunicationError(
                f"failed to open Feetech serial port {port!r}",
                operation="open",
            ) from exc

    def close(self) -> None:
        if self._port is not None:
            try:
                self._port.close()
            finally:
                self._port = None

    def flush_input(self) -> None:
        if self._port is None:
            raise FeetechCommunicationError("Feetech serial port is not open", operation="flush")
        self._port.reset_input_buffer()

    def write_bytes(self, data: bytes) -> None:
        if self._port is None:
            raise FeetechCommunicationError("Feetech serial port is not open", operation="write")
        try:
            written = self._port.write(data)
            self._port.flush()
        except Exception as exc:
            raise FeetechCommunicationError(
                "Feetech serial write failed",
                operation="write",
            ) from exc
        if written is not None and written != len(data):
            raise FeetechCommunicationError(
                f"short Feetech serial write ({written}/{len(data)} bytes)",
                operation="write",
            )

    def read_exact(self, size: int) -> bytes:
        if self._port is None:
            raise FeetechCommunicationError("Feetech serial port is not open", operation="read")
        try:
            chunk = self._port.read(size)
        except Exception as exc:
            raise FeetechCommunicationError(
                "Feetech serial read failed",
                operation="read",
            ) from exc
        if len(chunk) != size:
            raise FeetechCommunicationError(
                f"Feetech serial read timed out (expected {size} bytes, got {len(chunk)})",
                operation="read",
            )
        return chunk


@dataclass
class _SimulatedStsServo:
    bus_id: int
    registers: bytearray
    error_byte: int = 0

    @classmethod
    def create(
        cls,
        bus_id: int,
        *,
        model_number: int = EXPECTED_STS3215_MODEL_NUMBER,
        initial_tick: int = STS_CENTER_TICK,
        voltage_deci_v: int = 74,
        temperature_c: int = 31,
    ) -> _SimulatedStsServo:
        regs = bytearray(72)
        struct.pack_into("<H", regs, ADDR_MODEL_NUMBER, model_number)
        regs[ADDR_OPERATING_MODE] = MODE_POSITION
        regs[ADDR_TORQUE_ENABLE] = 0
        struct.pack_into("<H", regs, ADDR_GOAL_POSITION, initial_tick)
        struct.pack_into("<H", regs, ADDR_PRESENT_POSITION, initial_tick)
        struct.pack_into("<H", regs, ADDR_PRESENT_SPEED, 0)
        struct.pack_into("<H", regs, ADDR_PRESENT_LOAD, 0)
        regs[ADDR_PRESENT_VOLTAGE] = voltage_deci_v
        regs[ADDR_PRESENT_TEMPERATURE] = temperature_c
        return cls(bus_id=bus_id, registers=regs)


class FakeFeetechBus:
    """Stateful in-memory STS3215 wire-protocol responder for deterministic CI testing.

    Parses real STS v0 frames (PING, READ, WRITE, SYNC_READ, SYNC_WRITE), maintains
    per-servo control-table registers, and produces checksummed status reply frames.
    """

    def __init__(
        self,
        bus_ids: Sequence[int] = (1,),
        *,
        model_number: int = EXPECTED_STS3215_MODEL_NUMBER,
        initial_tick: int = STS_CENTER_TICK,
        fail_open: bool = False,
    ) -> None:
        self._servos: dict[int, _SimulatedStsServo] = {
            bid: _SimulatedStsServo.create(
                bid,
                model_number=model_number,
                initial_tick=initial_tick,
            )
            for bid in bus_ids
        }
        self.fail_open = fail_open
        self.corrupt_next_checksum = False
        self.drop_next_response = False
        self.is_open = False
        self.opened_port: str | None = None
        self.opened_baudrate: int | None = None
        self.events: list[str] = []
        self._rx_buffer = bytearray()

    def set_servo_error(self, bus_id: int, error_byte: int) -> None:
        self._servos[bus_id].error_byte = error_byte & 0xFF

    def is_torque_enabled(self, bus_id: int) -> bool:
        return bool(self._servos[bus_id].registers[ADDR_TORQUE_ENABLE])

    def present_position_tick(self, bus_id: int) -> int:
        regs = self._servos[bus_id].registers
        return int(struct.unpack_from("<H", regs, ADDR_PRESENT_POSITION)[0])

    def open(self, port: str, baudrate: int, timeout_s: float) -> None:
        _ = timeout_s
        if self.fail_open:
            raise FeetechCommunicationError(f"simulated open failure on {port!r}", operation="open")
        self.is_open = True
        self.opened_port = port
        self.opened_baudrate = baudrate
        self.events.append("open")

    def close(self) -> None:
        self.is_open = False
        self._rx_buffer.clear()
        self.events.append("close")

    def flush_input(self) -> None:
        if not self.is_open:
            raise FeetechCommunicationError("fake Feetech bus is closed", operation="flush")
        self._rx_buffer.clear()

    def write_bytes(self, data: bytes) -> None:
        if not self.is_open:
            raise FeetechCommunicationError("fake Feetech bus is closed", operation="write")
        self._handle_tx_frame(data)

    def read_exact(self, size: int) -> bytes:
        if not self.is_open:
            raise FeetechCommunicationError("fake Feetech bus is closed", operation="read")
        if len(self._rx_buffer) < size:
            raise FeetechCommunicationError(
                f"timeout reading {size} bytes from fake Feetech bus (have {len(self._rx_buffer)})",
                operation="read",
            )
        out = bytes(self._rx_buffer[:size])
        del self._rx_buffer[:size]
        return out

    def _enqueue_reply(self, frame: bytes) -> None:
        if self.drop_next_response:
            self.drop_next_response = False
            return
        if self.corrupt_next_checksum:
            self.corrupt_next_checksum = False
            mutated = bytearray(frame)
            mutated[-1] ^= 0xFF
            self._rx_buffer.extend(mutated)
            return
        self._rx_buffer.extend(frame)

    def _handle_tx_frame(self, frame: bytes) -> None:
        if len(frame) < 6 or frame[0:2] != STS_HEADER:
            return
        bus_id = frame[2]
        length = frame[3]
        if len(frame) != 4 + length:
            return
        if compute_sts_checksum(frame[2:-1]) != frame[-1]:
            return
        instruction = frame[4]
        params = frame[5:-1]

        if instruction == INST_PING:
            self.events.append(f"ping:{bus_id}")
            servo = self._servos.get(bus_id)
            if servo is not None:
                self._enqueue_reply(build_status_packet(bus_id, servo.error_byte))
            return

        if instruction == INST_READ and len(params) == 2:
            address, read_len = params[0], params[1]
            self.events.append(f"read:{bus_id}@{address}:{read_len}")
            servo = self._servos.get(bus_id)
            if servo is not None:
                payload = bytes(servo.registers[address : address + read_len])
                self._enqueue_reply(build_status_packet(bus_id, servo.error_byte, payload))
            return

        if instruction == INST_WRITE and len(params) >= 2:
            address = params[0]
            payload = params[1:]
            self.events.append(f"write:{bus_id}@{address}:{len(payload)}")
            if bus_id == STS_BROADCAST_ID:
                for servo in self._servos.values():
                    self._apply_register_write(servo, address, payload)
                return
            servo = self._servos.get(bus_id)
            if servo is not None:
                self._apply_register_write(servo, address, payload)
                self._enqueue_reply(build_status_packet(bus_id, servo.error_byte))
            return

        if instruction == INST_SYNC_READ and len(params) >= 3:
            address, read_len = params[0], params[1]
            target_ids = params[2:]
            self.events.append(f"sync_read@{address}:{read_len}x{len(target_ids)}")
            for tid in target_ids:
                servo = self._servos.get(tid)
                if servo is not None:
                    payload = bytes(servo.registers[address : address + read_len])
                    self._enqueue_reply(build_status_packet(tid, servo.error_byte, payload))
            return

        if instruction == INST_SYNC_WRITE and len(params) >= 2:
            address, data_len = params[0], params[1]
            cursor = 2
            count = 0
            while cursor + 1 + data_len <= len(params):
                tid = params[cursor]
                payload = params[cursor + 1 : cursor + 1 + data_len]
                cursor += 1 + data_len
                servo = self._servos.get(tid)
                if servo is not None:
                    self._apply_register_write(servo, address, payload)
                    count += 1
            self.events.append(f"sync_write@{address}:{data_len}x{count}")

    @staticmethod
    def _apply_register_write(servo: _SimulatedStsServo, address: int, payload: bytes) -> None:
        end = address + len(payload)
        if end > len(servo.registers):
            return
        servo.registers[address:end] = payload

        # Mirror commanded goal position/speed into present telemetry in simulation
        if address <= ADDR_GOAL_POSITION and end >= ADDR_GOAL_POSITION + 2:
            goal_pos = struct.unpack_from("<H", servo.registers, ADDR_GOAL_POSITION)[0]
            struct.pack_into("<H", servo.registers, ADDR_PRESENT_POSITION, goal_pos & 0x0FFF)
        if address <= ADDR_GOAL_SPEED and end >= ADDR_GOAL_SPEED + 2:
            goal_spd = struct.unpack_from("<H", servo.registers, ADDR_GOAL_SPEED)[0]
            struct.pack_into("<H", servo.registers, ADDR_PRESENT_SPEED, goal_spd)
        if address <= ADDR_TORQUE_ENABLE < end and servo.registers[ADDR_TORQUE_ENABLE] == 0:
            struct.pack_into("<H", servo.registers, ADDR_PRESENT_SPEED, 0)
            struct.pack_into("<H", servo.registers, ADDR_PRESENT_LOAD, 0)
