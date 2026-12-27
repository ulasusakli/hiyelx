"""Concrete USB / V4L2 / OpenCV HAL v2 ``Camera`` driver and explicit registration."""

from __future__ import annotations

import asyncio
import time
from collections.abc import Callable
from contextlib import suppress
from typing import Final

from pydantic import ValidationError

from hiyelx.components import Camera, CameraFrame, CameraIntrinsics
from hiyelx.config import ResourceDefinition
from hiyelx.drivers.camera.settings import OpenCvCameraSettings
from hiyelx.drivers.camera.transport import (
    CameraCaptureTransport,
    OpenCvCaptureTransport,
)
from hiyelx.models import InvalidModelSettingsError, ModelRegistry
from hiyelx.resources import (
    DEFAULT_OPERATION_DEADLINES,
    OperationDeadlinePolicy,
    Resource,
    ResourceIdentity,
)

OPENCV_CAMERA_MODEL: Final = "camera.opencv"
CameraTransportFactory = Callable[[OpenCvCameraSettings], CameraCaptureTransport]


class OpenCvCamera(Camera):
    """USB / V4L2 camera backend implementing HAL v2 ``Camera`` without SDK leakage."""

    def __init__(
        self,
        identity: ResourceIdentity,
        settings: OpenCvCameraSettings,
        transport: CameraCaptureTransport | None = None,
        *,
        deadline_policy: OperationDeadlinePolicy = DEFAULT_OPERATION_DEADLINES,
    ) -> None:
        super().__init__(identity, has_depth=False, deadline_policy=deadline_policy)
        self._settings = settings
        self._transport: CameraCaptureTransport = transport or OpenCvCaptureTransport()
        self._intrinsics: CameraIntrinsics | None = settings.to_intrinsics()
        self._operation_lock = asyncio.Lock()
        self._frame_counter = 0

    @property
    def settings(self) -> OpenCvCameraSettings:
        return self._settings

    async def _on_start(self) -> None:
        async with self._operation_lock:
            try:
                await asyncio.to_thread(self._transport.open, self._settings)
            except Exception:
                with suppress(Exception):
                    await asyncio.to_thread(self._transport.close)
                raise

    async def _capture_frame(self) -> CameraFrame:
        async with self._operation_lock:
            raw = await asyncio.to_thread(self._transport.read_frame)
            frame_id = self._frame_counter
            self._frame_counter += 1
            intrinsics = (
                self._intrinsics
                if (
                    self._intrinsics is not None
                    and self._intrinsics.width == raw.width
                    and self._intrinsics.height == raw.height
                )
                else None
            )
            return CameraFrame(
                width=raw.width,
                height=raw.height,
                pixel_format=raw.pixel_format,
                data=raw.data,
                timestamp_monotonic_s=time.monotonic(),
                frame_id=frame_id,
                intrinsics=intrinsics,
            )

    async def _on_shutdown(self) -> None:
        async with self._operation_lock:
            await asyncio.to_thread(self._transport.close)


def _default_camera_transport_factory(_settings: OpenCvCameraSettings) -> CameraCaptureTransport:
    return OpenCvCaptureTransport()


def register_opencv_camera(
    registry: ModelRegistry,
    *,
    transport_factory: CameraTransportFactory | None = None,
) -> None:
    """Explicitly register the ``camera.opencv`` factory with strict settings validation."""
    factory: CameraTransportFactory = transport_factory or _default_camera_transport_factory

    def create(definition: ResourceDefinition) -> Resource:
        try:
            settings = OpenCvCameraSettings.model_validate(definition.settings, strict=True)
        except ValidationError as error:
            raise InvalidModelSettingsError(OPENCV_CAMERA_MODEL) from error
        return OpenCvCamera(definition.identity, settings, factory(settings))

    registry.register(OPENCV_CAMERA_MODEL, create)
