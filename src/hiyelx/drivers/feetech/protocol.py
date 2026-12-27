"""Pure-Python Feetech STS Protocol v0 packet codec and SI unit conversions."""

from __future__ import annotations

import struct
from collections.abc import Sequence
from dataclasses import dataclass
from math import floor, isfinite

from hiyelx.components import MotorState
from hiyelx.drivers.feetech.constants import (
    INST_PING,
    INST_READ,
    INST_SYNC_READ,
    INST_SYNC_WRITE,
    INST_WRITE,
    PRESENT_TELEMETRY_LENGTH,
    RADIANS_PER_TICK,
    STS_BROADCAST_ID,
    STS_CENTER_TICK,
    STS_HEADER,
    STS_LOAD_FULL_SCALE,
    STS_LOAD_SIGN_BIT,
    STS_MAX_BUS_ID,
    STS_MAX_RAW_SPEED,
    STS_MAX_TICK,
    STS_MIN_BUS_ID,
    STS_SPEED_SIGN_BIT,
    STS_VOLTAGE_UNIT_V,
)
from hiyelx.drivers.feetech.errors import FeetechProtocolError


@dataclass(frozen=True, slots=True)
class StsStatusPacket:
    """Decoded Feetech STS v0 status packet."""

    bus_id: int
    error_byte: int
    params: bytes


def _validate_bus_id(bus_id: int, *, allow_broadcast: bool = False) -> None:
    if isinstance(bus_id, bool):
        raise FeetechProtocolError("bus_id must be an integer", bus_id=int(bus_id))
    if allow_broadcast and bus_id == STS_BROADCAST_ID:
        return
    if not STS_MIN_BUS_ID <= bus_id <= STS_MAX_BUS_ID:
        raise FeetechProtocolError(
            f"bus_id {bus_id} outside valid range {STS_MIN_BUS_ID}..{STS_MAX_BUS_ID}",
            bus_id=bus_id,
        )


def compute_sts_checksum(body: bytes) -> int:
    """Compute STS/SCS Protocol v0 8-bit inverted sum checksum."""
    return (~sum(body)) & 0xFF


def build_packet(bus_id: int, instruction: int, params: bytes = b"") -> bytes:
    """Encode a complete STS v0 wire packet with header, length, and checksum."""
    _validate_bus_id(bus_id, allow_broadcast=True)
    length = len(params) + 2
    if length > 255:
        raise FeetechProtocolError("STS packet payload exceeds 253 bytes", bus_id=bus_id)
    body = bytes((bus_id, length, instruction & 0xFF)) + params
    checksum = compute_sts_checksum(body)
    return STS_HEADER + body + bytes((checksum,))


def build_ping_packet(bus_id: int) -> bytes:
    """Build an STS v0 PING instruction frame."""
    _validate_bus_id(bus_id)
    return build_packet(bus_id, INST_PING)


def build_read_packet(bus_id: int, address: int, length: int) -> bytes:
    """Build an STS v0 READ instruction frame."""
    _validate_bus_id(bus_id)
    if not 0 <= address <= 255 or not 1 <= length <= 250:
        raise FeetechProtocolError("invalid READ address or length", bus_id=bus_id)
    return build_packet(bus_id, INST_READ, bytes((address, length)))


def build_write_packet(bus_id: int, address: int, data: bytes) -> bytes:
    """Build an STS v0 WRITE instruction frame."""
    _validate_bus_id(bus_id, allow_broadcast=True)
    if not 0 <= address <= 255 or not data:
        raise FeetechProtocolError("invalid WRITE address or empty payload", bus_id=bus_id)
    return build_packet(bus_id, INST_WRITE, bytes((address,)) + data)


def build_sync_read_packet(address: int, length: int, bus_ids: Sequence[int]) -> bytes:
    """Build an STS v0 SYNC_READ broadcast frame targeting ``bus_ids``."""
    if not bus_ids:
        raise FeetechProtocolError("SYNC_READ requires at least one bus_id")
    if not 0 <= address <= 255 or not 1 <= length <= 250:
        raise FeetechProtocolError("invalid SYNC_READ address or length")
    for bid in bus_ids:
        _validate_bus_id(bid)
    params = bytes((address, length, *bus_ids))
    return build_packet(STS_BROADCAST_ID, INST_SYNC_READ, params)


def build_sync_write_packet(
    address: int,
    data_length: int,
    items: Sequence[tuple[int, bytes]],
) -> bytes:
    """Build an STS v0 SYNC_WRITE broadcast frame for multiple actuators."""
    if not items:
        raise FeetechProtocolError("SYNC_WRITE requires at least one item")
    if not 0 <= address <= 255 or not 1 <= data_length <= 64:
        raise FeetechProtocolError("invalid SYNC_WRITE address or data_length")
    chunks: list[bytes] = [bytes((address, data_length))]
    for bid, payload in items:
        _validate_bus_id(bid)
        if len(payload) != data_length:
            raise FeetechProtocolError(
                f"SYNC_WRITE payload length {len(payload)} != expected {data_length}",
                bus_id=bid,
            )
        chunks.append(bytes((bid,)) + payload)
    return build_packet(STS_BROADCAST_ID, INST_SYNC_WRITE, b"".join(chunks))


def build_status_packet(bus_id: int, error_byte: int = 0, params: bytes = b"") -> bytes:
    """Encode an STS v0 status reply frame (used by software simulators/fakes)."""
    _validate_bus_id(bus_id)
    length = len(params) + 2
    body = bytes((bus_id, length, error_byte & 0xFF)) + params
    return STS_HEADER + body + bytes((compute_sts_checksum(body),))


def parse_status_packet(frame: bytes) -> StsStatusPacket:
    """Decode and verify header, length, and checksum of an STS v0 status frame."""
    if len(frame) < 6:
        raise FeetechProtocolError(f"STS status frame too short ({len(frame)} bytes)")
    if frame[0:2] != STS_HEADER:
        raise FeetechProtocolError("STS status frame missing 0xFF 0xFF header")
    bus_id = frame[2]
    length = frame[3]
    expected_total = 4 + length
    if len(frame) != expected_total or length < 2:
        raise FeetechProtocolError(
            f"STS status frame length mismatch (declared={length}, total={len(frame)})",
            bus_id=bus_id,
        )
    body = frame[2:-1]
    expected_checksum = compute_sts_checksum(body)
    actual_checksum = frame[-1]
    if actual_checksum != expected_checksum:
        raise FeetechProtocolError(
            f"STS status checksum mismatch (got=0x{actual_checksum:02x}, "
            f"expected=0x{expected_checksum:02x})",
            bus_id=bus_id,
        )
    return StsStatusPacket(bus_id=bus_id, error_byte=frame[4], params=frame[5:-1])


def encode_sign_magnitude_16(value: int, *, sign_bit: int = STS_SPEED_SIGN_BIT) -> int:
    """Encode a signed integer into Feetech 16-bit sign-magnitude representation."""
    max_mag = (1 << sign_bit) - 1
    magnitude = abs(value)
    if magnitude > max_mag:
        raise FeetechProtocolError(
            f"sign-magnitude value {value} exceeds max magnitude {max_mag}"
        )
    if value < 0:
        return (1 << sign_bit) | magnitude
    return magnitude


def decode_sign_magnitude_16(raw: int, *, sign_bit: int = STS_SPEED_SIGN_BIT) -> int:
    """Decode a Feetech 16-bit sign-magnitude register value into a signed int."""
    if not 0 <= raw <= 0xFFFF:
        raise FeetechProtocolError(f"raw 16-bit value {raw} out of range")
    mask = (1 << sign_bit) - 1
    magnitude = raw & mask
    return -magnitude if (raw & (1 << sign_bit)) else magnitude


def radians_to_sts_tick(
    angle_rad: float,
    *,
    center_tick: int = STS_CENTER_TICK,
) -> int:
    """Convert SI angle (radians) to 12-bit STS3215 encoder ticks (0..4095)."""
    if not isfinite(angle_rad):
        raise FeetechProtocolError("position angle_rad must be finite")
    scaled = angle_rad / RADIANS_PER_TICK
    offset = floor(abs(scaled) + 0.5)
    signed_offset = offset if scaled >= 0.0 else -offset
    tick = center_tick + signed_offset
    if not 0 <= tick <= STS_MAX_TICK:
        raise FeetechProtocolError(
            f"position {angle_rad:.4f} rad maps to tick {tick} outside 0..{STS_MAX_TICK}"
        )
    return tick


def sts_tick_to_radians(
    tick: int,
    *,
    center_tick: int = STS_CENTER_TICK,
) -> float:
    """Convert a 12-bit STS3215 tick value (0..4095) into SI radians."""
    if not 0 <= tick <= STS_MAX_TICK:
        raise FeetechProtocolError(f"STS tick {tick} outside 0..{STS_MAX_TICK}")
    return (tick - center_tick) * RADIANS_PER_TICK


def rad_per_sec_to_sts_speed(velocity_rad_s: float) -> int:
    """Convert SI angular velocity (rad/s) to STS3215 sign-magnitude speed register."""
    if not isfinite(velocity_rad_s):
        raise FeetechProtocolError("angular velocity must be finite")
    scaled = velocity_rad_s / RADIANS_PER_TICK
    magnitude = floor(abs(scaled) + 0.5)
    if magnitude > STS_MAX_RAW_SPEED:
        raise FeetechProtocolError(
            f"velocity {velocity_rad_s:.3f} rad/s exceeds STS3215 max speed"
        )
    signed_steps = magnitude if scaled >= 0.0 else -magnitude
    return encode_sign_magnitude_16(signed_steps, sign_bit=STS_SPEED_SIGN_BIT)


def sts_speed_to_rad_per_sec(raw_u16: int) -> float:
    """Convert STS3215 sign-magnitude speed register to SI rad/s."""
    signed_steps = decode_sign_magnitude_16(raw_u16, sign_bit=STS_SPEED_SIGN_BIT)
    return signed_steps * RADIANS_PER_TICK


def pack_goal_position_block(
    position_tick: int,
    *,
    speed_raw: int = 0,
    time_ms: int = 0,
) -> bytes:
    """Pack contiguous 6-byte Goal Position + Goal Time + Goal Speed block (addr 42..47)."""
    if not 0 <= position_tick <= STS_MAX_TICK:
        raise FeetechProtocolError(f"goal position tick {position_tick} outside 0..{STS_MAX_TICK}")
    return struct.pack("<HHH", position_tick, time_ms & 0xFFFF, speed_raw & 0xFFFF)


def decode_telemetry_block(
    data: bytes,
    *,
    max_torque_nm: float = 1.65,
    center_tick: int = STS_CENTER_TICK,
    timestamp_monotonic_s: float | None = None,
) -> MotorState:
    """Decode contiguous 8-byte STS3215 telemetry block (addr 56..63) into SI ``MotorState``."""
    if len(data) != PRESENT_TELEMETRY_LENGTH:
        raise FeetechProtocolError(
            f"expected {PRESENT_TELEMETRY_LENGTH}-byte telemetry block, got {len(data)}"
        )
    raw_pos, raw_speed, raw_load, raw_volt, raw_temp = struct.unpack("<HHHBB", data)
    pos_tick = raw_pos & 0x0FFF
    load_signed = decode_sign_magnitude_16(raw_load, sign_bit=STS_LOAD_SIGN_BIT)
    torque_nm = (load_signed / STS_LOAD_FULL_SCALE) * max_torque_nm
    return MotorState(
        angular_position_radians=sts_tick_to_radians(pos_tick, center_tick=center_tick),
        angular_velocity_radians_per_second=sts_speed_to_rad_per_sec(raw_speed),
        torque_nm=torque_nm,
        voltage_v=raw_volt * STS_VOLTAGE_UNIT_V,
        temperature_c=float(raw_temp),
        timestamp_monotonic_s=timestamp_monotonic_s,
    )
