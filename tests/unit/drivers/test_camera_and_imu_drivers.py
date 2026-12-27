"""Fake-transport HAL v2 compliance & failure-path tests for OpenCV Camera and Serial IMU."""

from __future__ import annotations

import builtins
import json
import sys
from types import ModuleType

import pytest

from hiyelx.config import ResourceDefinition
from hiyelx.drivers.camera import (
    OPENCV_CAMERA_MODEL,
    CameraCaptureError,
    CameraOpenError,
    FakeCameraTransport,
    OpenCvCamera,
    OpenCvCameraSettings,
    OpenCvCaptureTransport,
    register_opencv_camera,
)
from hiyelx.drivers.imu import (
    SERIAL_IMU_MODEL,
    FakeSerialImuTransport,
    ImuFrameParseError,
    ImuPortOpenError,
    ImuReadError,
    PySerialLineTransport,
    SerialImu,
    SerialImuSettings,
    parse_imu_line,
    register_serial_imu,
)
from hiyelx.models import InvalidModelSettingsError, ModelCreationError, ModelRegistry
from hiyelx.resources import LifecycleState, ResourceIdentity, ResourceStartupError
from hiyelx.sdk import run_camera_compliance, run_imu_compliance


async def test_opencv_camera_passes_hal_v2_compliance_and_formats() -> None:
    for fmt, expected_bpp in (("rgb8", 3), ("bgr8", 3), ("gray8", 1)):
        fake = FakeCameraTransport()
        settings = OpenCvCameraSettings(
            device="/dev/video0",
            width=32,
            height=24,
            fps=30,
            pixel_format=fmt,  # type: ignore[arg-type]
            fx=28.0,
            fy=28.0,
        )
        cam = OpenCvCamera(ResourceIdentity(f"wrist_cam_{fmt}"), settings, fake)
        report = await run_camera_compliance(cam)
        assert report.component_kind == "camera"
        assert report.final_lifecycle is LifecycleState.STOPPED
        assert fake.open_count == 1
        assert fake.close_count == 1
        assert fake.frames_captured == 2

        # Verify frame payload, frame_id increments, and intrinsics via a fresh instance
        fresh_fake = FakeCameraTransport()
        cam2 = OpenCvCamera(ResourceIdentity(f"cam2_{fmt}"), settings, fresh_fake)
        await cam2.start()
        f0 = await cam2.capture_frame()
        f1 = await cam2.capture_frame()
        assert f0.frame_id == 0
        assert f1.frame_id == 1
        assert len(f0.data) == 32 * 24 * expected_bpp
        assert f0.intrinsics is not None
        assert f0.intrinsics.cx == pytest.approx(16.0)
        assert f0.intrinsics.cy == pytest.approx(12.0)
        await cam2.shutdown()


async def test_opencv_camera_registration_and_failure_paths() -> None:
    registry = ModelRegistry()
    fake = FakeCameraTransport()
    register_opencv_camera(registry, transport_factory=lambda _s: fake)

    cam = registry.create(
        ResourceDefinition(
            identity=ResourceIdentity("overhead_cam"),
            model=OPENCV_CAMERA_MODEL,
            settings={"device": 0, "width": 64, "height": 48, "pixel_format": "rgb8"},
        )
    )
    assert isinstance(cam, OpenCvCamera)

    with pytest.raises(ModelCreationError) as exc_info:
        registry.create(
            ResourceDefinition(
                identity=ResourceIdentity("bad_cam"),
                model=OPENCV_CAMERA_MODEL,
                settings={"device": -1},
            )
        )
    assert isinstance(exc_info.value.__cause__, InvalidModelSettingsError)

    # Open & capture failure paths
    fail_open_cam = OpenCvCamera(
        ResourceIdentity("fail_open_cam"),
        OpenCvCameraSettings(),
        FakeCameraTransport(fail_open=True),
    )
    with pytest.raises(ResourceStartupError) as cam_open_exc:
        await fail_open_cam.start()
    assert isinstance(cam_open_exc.value.__cause__, CameraOpenError)

    fail_cap_transport = FakeCameraTransport(fail_capture=True)
    fail_cap_cam = OpenCvCamera(
        ResourceIdentity("fail_cap_cam"),
        OpenCvCameraSettings(width=16, height=16),
        fail_cap_transport,
    )
    await fail_cap_cam.start()
    with pytest.raises(CameraCaptureError):
        await fail_cap_cam.capture_frame()
    await fail_cap_cam.shutdown()
    assert fail_cap_transport.is_open is False


def test_opencv_transport_cv2_boundary_and_missing_extra_hint(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # 1. Missing cv2 gives clear hiyelx[camera] hint
    real_import = builtins.__import__

    def fake_missing_cv2(name: str, *args: object, **kwargs: object) -> object:
        if name == "cv2":
            raise ModuleNotFoundError("No module named 'cv2'")
        return real_import(name, *args, **kwargs)  # type: ignore[arg-type]

    monkeypatch.delitem(sys.modules, "cv2", raising=False)
    monkeypatch.setattr(builtins, "__import__", fake_missing_cv2)
    transport = OpenCvCaptureTransport()
    with pytest.raises(ImportError, match=r"hiyelx\[camera\]"):
        transport.open(OpenCvCameraSettings())

    # 2. Synthetic stub cv2 exercises color conversion and guarantees pure bytes output
    class _StubImage:
        def __init__(self, shape: tuple[int, ...], raw: bytes) -> None:
            self.shape = shape
            self._raw = raw

        def tobytes(self) -> bytes:
            return self._raw

    class _StubCap:
        def __init__(self) -> None:
            self.released = False

        def isOpened(self) -> bool:
            return True

        def set(self, _prop_id: int, _value: float) -> bool:
            return True

        def read(self) -> tuple[bool, _StubImage]:
            return (True, _StubImage((2, 2, 3), b"\x01\x02\x03" * 4))

        def release(self) -> None:
            self.released = True

    stub_cv2 = ModuleType("cv2")
    stub_cv2.CAP_PROP_FRAME_WIDTH = 3  # type: ignore[attr-defined]
    stub_cv2.CAP_PROP_FRAME_HEIGHT = 4  # type: ignore[attr-defined]
    stub_cv2.CAP_PROP_FPS = 5  # type: ignore[attr-defined]
    stub_cv2.COLOR_BGR2RGB = 4  # type: ignore[attr-defined]
    stub_cv2.COLOR_BGR2GRAY = 6  # type: ignore[attr-defined]
    stub_cap = _StubCap()
    def _stub_video_capture(_dev: int | str) -> _StubCap:
        return stub_cap

    def _stub_cvt_color(_img: _StubImage, code: int) -> _StubImage:
        if code == 4:
            return _StubImage((2, 2, 3), b"\x03\x02\x01" * 4)
        return _StubImage((2, 2), b"\x02" * 4)

    stub_cv2.VideoCapture = _stub_video_capture  # type: ignore[attr-defined]
    stub_cv2.cvtColor = _stub_cvt_color  # type: ignore[attr-defined]

    monkeypatch.setattr(builtins, "__import__", real_import)
    monkeypatch.setitem(sys.modules, "cv2", stub_cv2)

    t2 = OpenCvCaptureTransport()
    t2.open(OpenCvCameraSettings(width=2, height=2, pixel_format="rgb8"))
    frame = t2.read_frame()
    assert type(frame.data) is bytes
    assert frame.data == b"\x03\x02\x01" * 4
    t2.close()
    assert stub_cap.released is True


async def test_serial_imu_passes_hal_v2_compliance_csv_and_json() -> None:
    # CSV 11-column stream with orientation & temperature
    csv_fake = FakeSerialImuTransport()
    imu_csv = SerialImu(
        ResourceIdentity("base_imu_csv"),
        SerialImuSettings(port="/dev/ttyUSB1", frame_format="csv", has_orientation=True),
        csv_fake,
    )
    report = await run_imu_compliance(imu_csv)
    assert report.component_kind == "imu"
    assert report.final_lifecycle is LifecycleState.STOPPED
    assert csv_fake.open_count == 1
    assert csv_fake.close_count == 1

    # JSON stream
    json_line = (
        json.dumps(
            {
                "accel": [0.1, -0.2, 9.81],
                "gyro": [0.0, 0.01, -0.01],
                "quat": [1.0, 0.0, 0.0, 0.0],
                "temp_c": 30.2,
            }
        ).encode("utf-8")
        + b"\n"
    )
    json_fake = FakeSerialImuTransport(lines=(json_line,))
    imu_json = SerialImu(
        ResourceIdentity("base_imu_json"),
        SerialImuSettings(port="/dev/ttyUSB2", frame_format="json", has_orientation=True),
        json_fake,
    )
    await imu_json.start()
    reading = await imu_json.read_imu()
    assert reading.linear_acceleration_m_s2 == pytest.approx((0.1, -0.2, 9.81))
    assert reading.angular_velocity_rad_s == pytest.approx((0.0, 0.01, -0.01))
    assert reading.orientation_wxyz == pytest.approx((1.0, 0.0, 0.0, 0.0))
    assert reading.temperature_c == pytest.approx(30.2)
    await imu_json.shutdown()

    # 6-DOF CSV stream without orientation
    six_dof = parse_imu_line(
        b"0.0,0.0,9.81,0.0,0.0,0.0\n",
        frame_format="csv",
        require_orientation=False,
        timestamp_monotonic_s=1.0,
    )
    assert six_dof.orientation_wxyz is None


async def test_serial_imu_registration_faults_and_missing_extra_hint(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    registry = ModelRegistry()
    register_serial_imu(registry, transport_factory=lambda _s: FakeSerialImuTransport())
    imu = registry.create(
        ResourceDefinition(
            identity=ResourceIdentity("wrist_imu"),
            model=SERIAL_IMU_MODEL,
            settings={"port": "/dev/ttyACM1", "baudrate": 115200, "frame_format": "csv"},
        )
    )
    assert isinstance(imu, SerialImu)

    with pytest.raises(ModelCreationError) as exc_info:
        registry.create(
            ResourceDefinition(
                identity=ResourceIdentity("bad_imu"),
                model=SERIAL_IMU_MODEL,
                settings={"port": "   "},
            )
        )
    assert isinstance(exc_info.value.__cause__, InvalidModelSettingsError)

    # Parser fail-closed checks
    for bad_line, fmt in (
        (b"\xff\xfe", "csv"),
        (b"\n", "csv"),
        (b"1,2,3\n", "csv"),
        (b"nan,0,9.8,0,0,0,1,0,0,0\n", "csv"),
        (b"0,0,9.8,0,0,0,0,0,0,0\n", "csv"),  # zero-norm quaternion
        (b"0,0,9.8,0,0,0\n", "csv"),  # missing required orientation
        (b"{bad json\n", "json"),
        (b'{"accel":[0,0,9.8],"gyro":[0,0,0]}\n', "json"),  # missing required quat
    ):
        with pytest.raises(ImuFrameParseError):
            parse_imu_line(
                bad_line,
                frame_format=fmt,  # type: ignore[arg-type]
                require_orientation=True,
                timestamp_monotonic_s=1.0,
            )

    # Open & read failures
    fail_open_imu = SerialImu(
        ResourceIdentity("imu_open_err"),
        SerialImuSettings(),
        FakeSerialImuTransport(fail_open=True),
    )
    with pytest.raises(ResourceStartupError) as imu_open_exc:
        await fail_open_imu.start()
    assert isinstance(imu_open_exc.value.__cause__, ImuPortOpenError)

    fail_read_imu = SerialImu(
        ResourceIdentity("imu_read_err"),
        SerialImuSettings(),
        FakeSerialImuTransport(fail_read=True),
    )
    await fail_read_imu.start()
    with pytest.raises(ImuReadError):
        await fail_read_imu.read_imu()
    await fail_read_imu.shutdown()

    # Missing pyserial gives clear hiyelx[imu] hint
    real_import = builtins.__import__

    def fake_missing_serial(name: str, *args: object, **kwargs: object) -> object:
        if name == "serial":
            raise ModuleNotFoundError("No module named 'serial'")
        return real_import(name, *args, **kwargs)  # type: ignore[arg-type]

    monkeypatch.delitem(sys.modules, "serial", raising=False)
    monkeypatch.setattr(builtins, "__import__", fake_missing_serial)
    with pytest.raises(ImportError, match=r"hiyelx\[imu\]"):
        PySerialLineTransport().open("/dev/ttyUSB0", 115200, 0.2)
