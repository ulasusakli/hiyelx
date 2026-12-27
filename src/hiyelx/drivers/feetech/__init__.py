"""Feetech STS3215 half-duplex UART HAL v2 motor and SyncBus driver."""

from hiyelx.drivers.feetech.bus import FeetechSyncBusTransport
from hiyelx.drivers.feetech.constants import (
    DEFAULT_BAUDRATE,
    EXPECTED_STS3215_MODEL_NUMBER,
    FEETECH_STS3215_MODEL,
)
from hiyelx.drivers.feetech.errors import (
    FeetechCommunicationError,
    FeetechDeviceError,
    FeetechDriverError,
    FeetechLimitError,
    FeetechProtocolError,
)
from hiyelx.drivers.feetech.motor import (
    STS3215Motor,
    STS3215Settings,
    register_feetech_sts3215_motor,
)
from hiyelx.drivers.feetech.protocol import (
    StsStatusPacket,
    build_ping_packet,
    build_read_packet,
    build_sync_read_packet,
    build_sync_write_packet,
    build_write_packet,
    compute_sts_checksum,
    decode_telemetry_block,
    parse_status_packet,
    rad_per_sec_to_sts_speed,
    radians_to_sts_tick,
    sts_speed_to_rad_per_sec,
    sts_tick_to_radians,
)
from hiyelx.drivers.feetech.transport import (
    FakeFeetechBus,
    FeetechSerialTransport,
    PySerialFeetechTransport,
)

__all__ = [
    "DEFAULT_BAUDRATE",
    "EXPECTED_STS3215_MODEL_NUMBER",
    "FEETECH_STS3215_MODEL",
    "FakeFeetechBus",
    "FeetechCommunicationError",
    "FeetechDeviceError",
    "FeetechDriverError",
    "FeetechLimitError",
    "FeetechProtocolError",
    "FeetechSerialTransport",
    "FeetechSyncBusTransport",
    "PySerialFeetechTransport",
    "STS3215Motor",
    "STS3215Settings",
    "StsStatusPacket",
    "build_ping_packet",
    "build_read_packet",
    "build_sync_read_packet",
    "build_sync_write_packet",
    "build_write_packet",
    "compute_sts_checksum",
    "decode_telemetry_block",
    "parse_status_packet",
    "rad_per_sec_to_sts_speed",
    "radians_to_sts_tick",
    "register_feetech_sts3215_motor",
    "sts_speed_to_rad_per_sec",
    "sts_tick_to_radians",
]
