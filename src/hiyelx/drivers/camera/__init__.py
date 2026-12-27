"""Opt-in USB / V4L2 / OpenCV HAL v2 camera driver (``hiyelx[camera]``)."""

from hiyelx.drivers.camera.driver import (
    OPENCV_CAMERA_MODEL,
    OpenCvCamera,
    register_opencv_camera,
)
from hiyelx.drivers.camera.errors import (
    CameraCaptureError,
    CameraDriverError,
    CameraOpenError,
)
from hiyelx.drivers.camera.settings import CameraColorFormat, OpenCvCameraSettings
from hiyelx.drivers.camera.transport import (
    CameraCaptureTransport,
    FakeCameraTransport,
    OpenCvCaptureTransport,
    RawCameraFrame,
)

__all__ = [
    "CameraCaptureError",
    "CameraCaptureTransport",
    "CameraColorFormat",
    "CameraDriverError",
    "CameraOpenError",
    "FakeCameraTransport",
    "OPENCV_CAMERA_MODEL",
    "OpenCvCamera",
    "OpenCvCameraSettings",
    "OpenCvCaptureTransport",
    "RawCameraFrame",
    "register_opencv_camera",
]
