"""Strict validated settings for the opt-in Serial IMU HAL driver."""

from __future__ import annotations

from math import isfinite
from typing import Literal, Self

from pydantic import BaseModel, ConfigDict, field_validator, model_validator

ImuFrameFormat = Literal["csv", "json"]


class SerialImuSettings(BaseModel):
    """Validated serial IMU settings; validation performs no hardware I/O."""

    model_config = ConfigDict(extra="forbid", frozen=True, strict=True)

    port: str = "/dev/ttyUSB0"
    baudrate: int = 115_200
    frame_format: ImuFrameFormat = "csv"
    sample_rate_hz: float = 100.0
    timeout_s: float = 0.2
    has_orientation: bool = True

    @field_validator("port")
    @classmethod
    def _validate_port(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("port must not be blank")
        return value

    @field_validator("baudrate")
    @classmethod
    def _validate_baudrate(cls, value: int) -> int:
        if value <= 0:
            raise ValueError("baudrate must be > 0")
        return value

    @model_validator(mode="after")
    def _validate_timing(self) -> Self:
        if not isfinite(self.sample_rate_hz) or self.sample_rate_hz <= 0.0:
            raise ValueError("sample_rate_hz must be positive and finite")
        if not isfinite(self.timeout_s) or self.timeout_s <= 0.0:
            raise ValueError("timeout_s must be positive and finite")
        return self
