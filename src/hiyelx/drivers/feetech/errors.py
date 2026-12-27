"""Typed domain-facing failures for the Feetech STS3215 HAL driver."""

from __future__ import annotations

from hiyelx.components import MotorError
from hiyelx.resources import BackendUnavailableError, ResourceIdentity


class FeetechDriverError(MotorError):
    """Base class for errors translated at the Feetech HAL boundary."""

    def __init__(
        self,
        message: str,
        *,
        identity: ResourceIdentity | None = None,
        bus_id: int | None = None,
        operation: str = "feetech",
    ) -> None:
        self.identity = identity
        self.bus_id = bus_id
        self.operation = operation
        super().__init__(message)


class FeetechProtocolError(FeetechDriverError):
    """Raised when an STS v0 packet is malformed, truncated, or fails checksum."""


class FeetechCommunicationError(FeetechDriverError, BackendUnavailableError):
    """Raised when serial I/O fails without leaking pyserial objects."""


class FeetechDeviceError(FeetechDriverError, BackendUnavailableError):
    """Raised when a Feetech servo returns a non-zero hardware status error byte."""

    def __init__(
        self,
        error_byte: int,
        *,
        identity: ResourceIdentity | None = None,
        bus_id: int | None = None,
        operation: str = "status",
    ) -> None:
        self.error_byte = error_byte
        super().__init__(
            f"Feetech servo {bus_id} reported status error 0x{error_byte:02x}",
            identity=identity,
            bus_id=bus_id,
            operation=operation,
        )


class FeetechLimitError(FeetechDriverError):
    """Raised before bus I/O when a command exceeds configured software bounds."""
