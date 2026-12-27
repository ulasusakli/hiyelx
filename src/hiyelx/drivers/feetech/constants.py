"""Feetech STS3215 half-duplex UART (STS Protocol v0) register and unit constants."""

from __future__ import annotations

from math import pi
from typing import Final

FEETECH_STS3215_MODEL: Final = "feetech.sts3215"

# STS Protocol v0 framing & instructions
STS_HEADER: Final = b"\xff\xff"
STS_BROADCAST_ID: Final = 0xFE
STS_MIN_BUS_ID: Final = 0
STS_MAX_BUS_ID: Final = 253

INST_PING: Final = 0x01
INST_READ: Final = 0x02
INST_WRITE: Final = 0x03
INST_SYNC_READ: Final = 0x82
INST_SYNC_WRITE: Final = 0x83

# STS3215 control table (little-endian multi-byte registers)
EXPECTED_STS3215_MODEL_NUMBER: Final = 777  # 0x0309
ADDR_MODEL_NUMBER: Final = 3
SIZE_MODEL_NUMBER: Final = 2

ADDR_OPERATING_MODE: Final = 33
SIZE_OPERATING_MODE: Final = 1
MODE_POSITION: Final = 0
MODE_VELOCITY: Final = 1

ADDR_TORQUE_ENABLE: Final = 40
SIZE_TORQUE_ENABLE: Final = 1
TORQUE_DISABLED: Final = 0
TORQUE_ENABLED: Final = 1

ADDR_GOAL_POSITION: Final = 42
SIZE_GOAL_POSITION: Final = 2
ADDR_GOAL_TIME: Final = 44
SIZE_GOAL_TIME: Final = 2
ADDR_GOAL_SPEED: Final = 46
SIZE_GOAL_SPEED: Final = 2
GOAL_BLOCK_ADDRESS: Final = ADDR_GOAL_POSITION
GOAL_BLOCK_LENGTH: Final = 6  # goal_position(2) + goal_time(2) + goal_speed(2)

ADDR_PRESENT_POSITION: Final = 56
ADDR_PRESENT_SPEED: Final = 58
ADDR_PRESENT_LOAD: Final = 60
ADDR_PRESENT_VOLTAGE: Final = 62
ADDR_PRESENT_TEMPERATURE: Final = 63
PRESENT_TELEMETRY_ADDRESS: Final = ADDR_PRESENT_POSITION
PRESENT_TELEMETRY_LENGTH: Final = 8  # pos(2) + speed(2) + load(2) + volt(1) + temp(1)

# 12-bit magnetic encoder & speed units
STS_RESOLUTION_TICKS: Final = 4096
STS_MAX_TICK: Final = 4095
STS_CENTER_TICK: Final = 2048
RADIANS_PER_TICK: Final = (2.0 * pi) / STS_RESOLUTION_TICKS
STS_MAX_RAW_SPEED: Final = 3400
STS_SPEED_SIGN_BIT: Final = 15
STS_LOAD_SIGN_BIT: Final = 10
STS_LOAD_FULL_SCALE: Final = 1000.0
STS_VOLTAGE_UNIT_V: Final = 0.1

DEFAULT_BAUDRATE: Final = 1_000_000
SUPPORTED_BAUDRATES: Final = frozenset(
    {38_400, 57_600, 115_200, 250_000, 500_000, 1_000_000}
)
