"""Typed domain-facing failures for the opt-in USB / V4L2 / OpenCV camera driver."""

from __future__ import annotations

from hiyelx.components import CameraError
from hiyelx.resources import BackendUnavailableError, ResourceIdentity


class CameraDriverError(CameraError):
    """Base class for errors translated at the physical camera HAL boundary."""

    def __init__(
        self,
        message: str,
        *,
        identity: ResourceIdentity | None = None,
        operation: str = "camera",
    ) -> None:
        self.identity = identity
        self.operation = operation
        super().__init__(message)


class CameraOpenError(CameraDriverError, BackendUnavailableError):
    """Raised when a USB / V4L2 camera device cannot be opened."""


class CameraCaptureError(CameraDriverError, BackendUnavailableError):
    """Raised when reading a frame from a camera device fails."""
