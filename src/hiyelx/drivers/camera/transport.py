"""Capture transport seam, isolated OpenCV adapter, and deterministic fake camera."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Protocol, cast

from hiyelx.drivers.camera.errors import CameraCaptureError, CameraOpenError
from hiyelx.drivers.camera.settings import CameraColorFormat, OpenCvCameraSettings

_BPP: dict[CameraColorFormat, int] = {
    "rgb8": 3,
    "bgr8": 3,
    "gray8": 1,
}


@dataclass(frozen=True, slots=True)
class RawCameraFrame:
    """Vendor-neutral byte frame returned by a concrete capture transport."""

    width: int
    height: int
    pixel_format: CameraColorFormat
    data: bytes


class CameraCaptureTransport(Protocol):
    """Small blocking capture contract consumed by the async ``OpenCvCamera`` driver."""

    def open(self, settings: OpenCvCameraSettings) -> None: ...

    def read_frame(self) -> RawCameraFrame: ...

    def close(self) -> None: ...


class _Cv2Image(Protocol):
    shape: tuple[int, ...]

    def tobytes(self) -> bytes: ...


class _Cv2VideoCapture(Protocol):
    def isOpened(self) -> bool: ...

    def set(self, prop_id: int, value: float) -> bool: ...

    def read(self) -> tuple[bool, _Cv2Image | None]: ...

    def release(self) -> None: ...


class _Cv2Module(Protocol):
    CAP_PROP_FRAME_WIDTH: int
    CAP_PROP_FRAME_HEIGHT: int
    CAP_PROP_FPS: int
    COLOR_BGR2RGB: int
    COLOR_BGR2GRAY: int

    def VideoCapture(self, device: int | str) -> _Cv2VideoCapture: ...

    def cvtColor(self, src: _Cv2Image, code: int) -> _Cv2Image: ...


def _load_cv2() -> _Cv2Module:
    try:
        import cv2  # pyright: ignore[reportMissingImports]
    except ModuleNotFoundError as exc:
        raise ImportError(
            "USB / V4L2 OpenCV camera transport requires the optional 'hiyelx[camera]' extra "
            "(install with: uv add 'hiyelx[camera]' or pip install 'hiyelx[camera]')."
        ) from exc
    return cast(_Cv2Module, cast(object, cv2))


class OpenCvCaptureTransport:
    """Blocking OpenCV VideoCapture adapter; zero cv2/numpy objects escape this class."""

    def __init__(self) -> None:
        self._cv2: _Cv2Module | None = None
        self._cap: _Cv2VideoCapture | None = None
        self._pixel_format: CameraColorFormat = "rgb8"

    def open(self, settings: OpenCvCameraSettings) -> None:
        cv2 = _load_cv2()
        cap = cv2.VideoCapture(settings.device)
        if not cap.isOpened():
            cap.release()
            raise CameraOpenError(
                f"failed to open camera device {settings.device!r}",
                operation="open",
            )
        cap.set(cv2.CAP_PROP_FRAME_WIDTH, float(settings.width))
        cap.set(cv2.CAP_PROP_FRAME_HEIGHT, float(settings.height))
        cap.set(cv2.CAP_PROP_FPS, float(settings.fps))
        self._cv2 = cv2
        self._cap = cap
        self._pixel_format = settings.pixel_format

    def read_frame(self) -> RawCameraFrame:
        if self._cap is None or self._cv2 is None:
            raise CameraCaptureError("camera transport is not open", operation="capture")
        ok, frame = self._cap.read()
        if not ok or frame is None:
            raise CameraCaptureError("camera device returned an empty frame", operation="capture")
        converted = frame
        if self._pixel_format == "rgb8":
            converted = self._cv2.cvtColor(frame, self._cv2.COLOR_BGR2RGB)
        elif self._pixel_format == "gray8":
            converted = self._cv2.cvtColor(frame, self._cv2.COLOR_BGR2GRAY)
        height = int(converted.shape[0])
        width = int(converted.shape[1])
        return RawCameraFrame(
            width=width,
            height=height,
            pixel_format=self._pixel_format,
            data=converted.tobytes(),
        )

    def close(self) -> None:
        if self._cap is not None:
            try:
                self._cap.release()
            finally:
                self._cap = None
                self._cv2 = None


class FakeCameraTransport:
    """Deterministic software-only camera transport for CI and HAL compliance testing."""

    def __init__(
        self,
        *,
        fail_open: bool = False,
        fail_capture: bool = False,
    ) -> None:
        self.fail_open = fail_open
        self.fail_capture = fail_capture
        self.is_open = False
        self.open_count = 0
        self.close_count = 0
        self.frames_captured = 0
        self._settings: OpenCvCameraSettings | None = None

    def open(self, settings: OpenCvCameraSettings) -> None:
        if self.fail_open:
            raise CameraOpenError(
                f"simulated camera open failure on {settings.device!r}",
                operation="open",
            )
        self._settings = settings
        self.is_open = True
        self.open_count += 1

    def read_frame(self) -> RawCameraFrame:
        if not self.is_open or self._settings is None:
            raise CameraCaptureError("fake camera transport is not open", operation="capture")
        if self.fail_capture:
            raise CameraCaptureError("simulated camera capture failure", operation="capture")
        self.frames_captured += 1
        bpp = _BPP[self._settings.pixel_format]
        pixel_byte = (self.frames_captured * 17) & 0xFF
        payload = bytes((pixel_byte,)) * (self._settings.width * self._settings.height * bpp)
        return RawCameraFrame(
            width=self._settings.width,
            height=self._settings.height,
            pixel_format=self._settings.pixel_format,
            data=payload,
        )

    def close(self) -> None:
        if self.is_open:
            self.is_open = False
            self.close_count += 1
