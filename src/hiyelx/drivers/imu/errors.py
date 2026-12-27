"""Typed domain-facing failures for the opt-in Serial IMU HAL driver."""

from __future__ import annotations

from hiyelx.components import ImuError
from hiyelx.resources import BackendUnavailableError, ResourceIdentity


class ImuDriverError(ImuError):
    """Base class for errors translated at the serial IMU HAL boundary."""

    def __init__(
        self,
        message: str,
        *,
        identity: ResourceIdentity | None = None,
        operation: str = "imu",
    ) -> None:
        self.identity = identity
        self.operation = operation
        super().__init__(message)


class ImuPortOpenError(ImuDriverError, BackendUnavailableError):
    """Raised when the configured serial IMU port cannot be opened."""


class ImuReadError(ImuDriverError, BackendUnavailableError):
    """Raised when reading a serial IMU frame fails or times out."""


class ImuFrameParseError(ImuDriverError):
    """Raised when an incoming serial IMU frame is malformed or non-SI/non-finite."""
