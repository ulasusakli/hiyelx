"""Vendor-neutral HAL v2 ``Camera`` contract with zero OpenCV/NumPy SDK leakage.

Shared identically by physical USB/V4L2 cameras (Faz 2.4) and local GPU offscreen
RGB-D cameras inside ``HIYELX Forge`` (Faz 3.1) to guarantee 100% Sim-to-Real parity.
"""

from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass
from math import isfinite
from typing import Literal, final

from hiyelx.core import Component, ComponentCapability, ComponentCategory
from hiyelx.resources import (
    DEFAULT_OPERATION_DEADLINES,
    LifecycleState,
    OperationDeadlinePolicy,
    ResourceIdentity,
    ResourceOperation,
)
from hiyelx.resources.reliability import await_with_deadline

PixelFormat = Literal["rgb8", "bgr8", "gray8", "depth16_mm", "depth32f_m"]
DepthPixelFormat = Literal["depth16_mm", "depth32f_m"]

_BYTES_PER_PIXEL: dict[str, int] = {
    "rgb8": 3,
    "bgr8": 3,
    "gray8": 1,
    "depth16_mm": 2,
    "depth32f_m": 4,
}


class CameraError(Exception):
    """Base class for typed camera contract errors."""


class InvalidCameraFrameError(CameraError):
    """Raised when camera intrinsics or frame payloads fail strict validation."""


class CameraUnavailableError(CameraError):
    """Raised when a camera frame is captured outside ``RUNNING``."""

    def __init__(self, identity: ResourceIdentity, lifecycle_state: LifecycleState) -> None:
        self.identity = identity
        self.lifecycle_state = lifecycle_state
        super().__init__(
            f"camera {identity!s} cannot capture frames while {lifecycle_state.value}"
        )


@dataclass(frozen=True, slots=True)
class CameraIntrinsics:
    """Pinhole camera intrinsic calibration parameters in pixel units."""

    width: int
    height: int
    fx: float
    fy: float
    cx: float
    cy: float
    distortion_coeffs: tuple[float, ...] = ()

    def __post_init__(self) -> None:
        if self.width <= 0 or self.height <= 0:
            raise InvalidCameraFrameError("camera intrinsics width and height must be > 0")
        for label, value in (
            ("fx", self.fx),
            ("fy", self.fy),
            ("cx", self.cx),
            ("cy", self.cy),
        ):
            if not isfinite(value):
                raise InvalidCameraFrameError(f"camera intrinsics {label} must be finite")
        if self.fx <= 0.0 or self.fy <= 0.0:
            raise InvalidCameraFrameError("camera focal lengths fx and fy must be > 0.0")
        if any(not isfinite(c) for c in self.distortion_coeffs):
            raise InvalidCameraFrameError("camera distortion_coeffs must be finite")


@dataclass(frozen=True, slots=True)
class CameraFrame:
    """Immutable vendor-neutral RGB / RGB-D frame snapshot."""

    width: int
    height: int
    pixel_format: PixelFormat
    data: bytes
    timestamp_monotonic_s: float
    frame_id: int = 0
    intrinsics: CameraIntrinsics | None = None
    depth_data: bytes | None = None
    depth_format: DepthPixelFormat | None = None

    def __post_init__(self) -> None:
        if self.width <= 0 or self.height <= 0:
            raise InvalidCameraFrameError("camera frame width and height must be > 0")
        if self.pixel_format not in _BYTES_PER_PIXEL:
            raise InvalidCameraFrameError(f"unsupported pixel_format {self.pixel_format!r}")
        if not isfinite(self.timestamp_monotonic_s):
            raise InvalidCameraFrameError("camera frame timestamp_monotonic_s must be finite")
        if self.frame_id < 0:
            raise InvalidCameraFrameError("camera frame_id must be >= 0")

        expected_len = self.width * self.height * _BYTES_PER_PIXEL[self.pixel_format]
        if len(self.data) != expected_len:
            raise InvalidCameraFrameError(
                f"camera frame byte length {len(self.data)} does not match "
                f"{self.width}x{self.height} {self.pixel_format} ({expected_len} bytes)"
            )

        if (self.depth_data is None) != (self.depth_format is None):
            raise InvalidCameraFrameError(
                "depth_data and depth_format must either both be set or both be None"
            )
        if self.depth_data is not None and self.depth_format is not None:
            if self.depth_format not in ("depth16_mm", "depth32f_m"):
                raise InvalidCameraFrameError(f"unsupported depth_format {self.depth_format!r}")
            expected_depth = self.width * self.height * _BYTES_PER_PIXEL[self.depth_format]
            if len(self.depth_data) != expected_depth:
                raise InvalidCameraFrameError(
                    f"depth_data byte length {len(self.depth_data)} does not match "
                    f"{self.width}x{self.height} {self.depth_format} ({expected_depth} bytes)"
                )

        if self.intrinsics is not None and (
            self.intrinsics.width != self.width or self.intrinsics.height != self.height
        ):
            raise InvalidCameraFrameError(
                "camera intrinsics dimensions must match frame width and height"
            )


class Camera(Component, ABC):
    """Application-level vision sensor abstraction with lifecycle & deadline guards."""

    def __init__(
        self,
        identity: ResourceIdentity,
        *,
        has_depth: bool = False,
        capabilities: tuple[ComponentCapability, ...] | None = None,
        deadline_policy: OperationDeadlinePolicy = DEFAULT_OPERATION_DEADLINES,
    ) -> None:
        if capabilities is not None:
            resolved_caps = capabilities
        elif has_depth:
            resolved_caps = (
                ComponentCapability.CAN_STREAM_FRAMES,
                ComponentCapability.HAS_RGB_FRAME,
                ComponentCapability.HAS_DEPTH_FRAME,
            )
        else:
            resolved_caps = (
                ComponentCapability.CAN_STREAM_FRAMES,
                ComponentCapability.HAS_RGB_FRAME,
            )
        super().__init__(
            identity,
            category=ComponentCategory.VISION,
            capabilities=resolved_caps,
            deadline_policy=deadline_policy,
        )

    @final
    async def capture_frame(self) -> CameraFrame:
        """Capture one validated ``CameraFrame`` while the camera is RUNNING."""
        self._require_running()
        try:
            return await await_with_deadline(
                self._capture_frame(),
                identity=self.identity,
                operation_name="camera_capture",
                timeout_seconds=self.deadline_policy.transport_operation_seconds,
                lifecycle_state=self.state,
            )
        except Exception as error:
            self._record_reliability_failure(error, ResourceOperation.COMPONENT_STATE_READ)
            raise

    @abstractmethod
    async def _capture_frame(self) -> CameraFrame:
        """Acquire one frame from a concrete camera or simulation backend."""

    @final
    def _require_running(self) -> None:
        if self.state is not LifecycleState.RUNNING:
            raise CameraUnavailableError(self.identity, self.state)
