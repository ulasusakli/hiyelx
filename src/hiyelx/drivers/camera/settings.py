"""Strict validated settings for the opt-in OpenCV / V4L2 camera driver."""

from __future__ import annotations

from math import isfinite
from typing import Literal, Self

from pydantic import BaseModel, ConfigDict, field_validator, model_validator

from hiyelx.components import CameraIntrinsics

CameraColorFormat = Literal["rgb8", "bgr8", "gray8"]


class OpenCvCameraSettings(BaseModel):
    """Validated USB / V4L2 camera settings; validation performs no hardware I/O."""

    model_config = ConfigDict(extra="forbid", frozen=True, strict=True)

    device: int | str = 0
    width: int = 640
    height: int = 480
    fps: int = 30
    pixel_format: CameraColorFormat = "rgb8"
    fx: float | None = None
    fy: float | None = None
    cx: float | None = None
    cy: float | None = None
    distortion_coeffs: tuple[float, ...] = ()

    @field_validator("device")
    @classmethod
    def _validate_device(cls, value: int | str) -> int | str:
        if isinstance(value, bool):
            raise ValueError("device must be a non-negative integer index or device path string")
        if isinstance(value, int):
            if value < 0:
                raise ValueError("device index must be >= 0")
            return value
        if not value.strip():
            raise ValueError("device path must not be blank")
        return value

    @model_validator(mode="after")
    def _validate_geometry_and_intrinsics(self) -> Self:
        if self.width <= 0 or self.height <= 0:
            raise ValueError("width and height must be > 0")
        if self.fps <= 0:
            raise ValueError("fps must be > 0")
        if (self.fx is None) != (self.fy is None):
            raise ValueError("fx and fy must either both be provided or both be None")
        for label, val in (
            ("fx", self.fx),
            ("fy", self.fy),
            ("cx", self.cx),
            ("cy", self.cy),
        ):
            if val is not None and not isfinite(val):
                raise ValueError(f"{label} must be finite")
        if self.fx is not None and self.fx <= 0.0:
            raise ValueError("fx must be > 0.0")
        if self.fy is not None and self.fy <= 0.0:
            raise ValueError("fy must be > 0.0")
        if any(not isfinite(c) for c in self.distortion_coeffs):
            raise ValueError("distortion_coeffs must contain only finite floats")
        return self

    def to_intrinsics(self) -> CameraIntrinsics | None:
        """Build optional validated ``CameraIntrinsics`` when focal lengths are configured."""
        if self.fx is None or self.fy is None:
            return None
        return CameraIntrinsics(
            width=self.width,
            height=self.height,
            fx=self.fx,
            fy=self.fy,
            cx=self.cx if self.cx is not None else self.width / 2.0,
            cy=self.cy if self.cy is not None else self.height / 2.0,
            distortion_coeffs=self.distortion_coeffs,
        )
