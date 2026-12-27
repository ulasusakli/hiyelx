"""Opt-in Serial IMU HAL v2 driver (``hiyelx[imu]``)."""

from hiyelx.drivers.imu.driver import (
    SERIAL_IMU_MODEL,
    SerialImu,
    register_serial_imu,
)
from hiyelx.drivers.imu.errors import (
    ImuDriverError,
    ImuFrameParseError,
    ImuPortOpenError,
    ImuReadError,
)
from hiyelx.drivers.imu.parser import parse_imu_line
from hiyelx.drivers.imu.settings import ImuFrameFormat, SerialImuSettings
from hiyelx.drivers.imu.transport import (
    FakeSerialImuTransport,
    PySerialLineTransport,
    SerialLineTransport,
)

__all__ = [
    "FakeSerialImuTransport",
    "ImuDriverError",
    "ImuFrameFormat",
    "ImuFrameParseError",
    "ImuPortOpenError",
    "ImuReadError",
    "PySerialLineTransport",
    "SERIAL_IMU_MODEL",
    "SerialImu",
    "SerialImuSettings",
    "SerialLineTransport",
    "parse_imu_line",
    "register_serial_imu",
]
