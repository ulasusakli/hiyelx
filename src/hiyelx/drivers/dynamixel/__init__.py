"""DYNAMIXEL XL430-W250-T HAL v2 motor and multi-actuator SyncBus backend."""

from hiyelx.drivers.dynamixel.conversion import (
    PositionNotRepresentableError,
    radians_to_raw_position,
)
from hiyelx.drivers.dynamixel.errors import (
    BaudRateConfigurationError,
    CleanupFailure,
    DeviceReportedError,
    DynamixelCommunicationError,
    DynamixelDriverError,
    OperatingModeConfigurationError,
    PingError,
    PortOpenError,
    PositionRepresentationError,
    PositionWriteError,
    ShutdownCleanupError,
    StateReadError,
    TorqueOperationError,
    UnexpectedModelError,
    UnsupportedControlModeError,
    VelocityLimitError,
    VelocityRepresentationError,
    VelocityWriteError,
)
from hiyelx.drivers.dynamixel.registration import (
    XL430_W250_T_MODEL,
    register_dynamixel_xl430_motor,
)
from hiyelx.drivers.dynamixel.settings import XL430MotorSettings, XL430OperatingMode
from hiyelx.drivers.dynamixel.sync_bus import DynamixelSyncBusTransport
from hiyelx.drivers.dynamixel.transport import DynamixelTransport
from hiyelx.drivers.dynamixel.xl430_motor import XL430Motor

__all__ = [
    "BaudRateConfigurationError",
    "CleanupFailure",
    "DeviceReportedError",
    "DynamixelCommunicationError",
    "DynamixelDriverError",
    "DynamixelSyncBusTransport",
    "DynamixelTransport",
    "OperatingModeConfigurationError",
    "PingError",
    "PortOpenError",
    "PositionNotRepresentableError",
    "PositionRepresentationError",
    "PositionWriteError",
    "ShutdownCleanupError",
    "StateReadError",
    "TorqueOperationError",
    "UnexpectedModelError",
    "UnsupportedControlModeError",
    "VelocityLimitError",
    "VelocityRepresentationError",
    "VelocityWriteError",
    "XL430Motor",
    "XL430MotorSettings",
    "XL430OperatingMode",
    "XL430_W250_T_MODEL",
    "radians_to_raw_position",
    "register_dynamixel_xl430_motor",
]
