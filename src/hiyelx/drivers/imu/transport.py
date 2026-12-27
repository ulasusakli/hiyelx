"""Line-oriented serial transport seam, isolated pyserial adapter, and fake IMU stream."""

from __future__ import annotations

from collections.abc import Sequence
from typing import Protocol, cast

from hiyelx.drivers.imu.errors import ImuPortOpenError, ImuReadError


class SerialLineTransport(Protocol):
    """Small blocking line-reader contract consumed by ``SerialImu``."""

    def open(self, port: str, baudrate: int, timeout_s: float) -> None: ...

    def readline(self) -> bytes: ...

    def close(self) -> None: ...


class _PySerialLinePort(Protocol):
    def readline(self) -> bytes: ...

    def close(self) -> None: ...


class _PySerialModule(Protocol):
    def Serial(
        self,
        *,
        port: str,
        baudrate: int,
        timeout: float,
    ) -> _PySerialLinePort: ...


def _load_pyserial() -> _PySerialModule:
    try:
        import serial  # pyright: ignore[reportMissingModuleSource,reportMissingTypeStubs]
    except ModuleNotFoundError as exc:
        raise ImportError(
            "Serial IMU hardware transport requires the optional 'hiyelx[imu]' extra "
            "(install with: uv add 'hiyelx[imu]' or pip install 'hiyelx[imu]')."
        ) from exc
    return cast(_PySerialModule, cast(object, serial))


class PySerialLineTransport:
    """Blocking pyserial line reader; construction performs no I/O."""

    def __init__(self) -> None:
        self._port: _PySerialLinePort | None = None

    def open(self, port: str, baudrate: int, timeout_s: float) -> None:
        serial_mod = _load_pyserial()
        try:
            self._port = serial_mod.Serial(port=port, baudrate=baudrate, timeout=timeout_s)
        except Exception as exc:
            raise ImuPortOpenError(
                f"failed to open serial IMU port {port!r}",
                operation="open",
            ) from exc

    def readline(self) -> bytes:
        if self._port is None:
            raise ImuReadError("serial IMU port is not open", operation="read")
        try:
            line = self._port.readline()
        except Exception as exc:
            raise ImuReadError("serial IMU read failed", operation="read") from exc
        if not line:
            raise ImuReadError("serial IMU read timed out without a line", operation="read")
        return line

    def close(self) -> None:
        if self._port is not None:
            try:
                self._port.close()
            finally:
                self._port = None


_DEFAULT_CSV_LINE = b"0.0,0.0,9.80665,0.01,-0.02,0.005,1.0,0.0,0.0,0.0,28.5\n"


class FakeSerialImuTransport:
    """Deterministic software-only serial IMU line stream for CI and compliance tests."""

    def __init__(
        self,
        lines: Sequence[bytes] | None = None,
        *,
        fail_open: bool = False,
        fail_read: bool = False,
    ) -> None:
        self._lines = tuple(lines) if lines is not None else (_DEFAULT_CSV_LINE,)
        self.fail_open = fail_open
        self.fail_read = fail_read
        self.is_open = False
        self.open_count = 0
        self.close_count = 0
        self.read_count = 0

    def open(self, port: str, baudrate: int, timeout_s: float) -> None:
        _ = (baudrate, timeout_s)
        if self.fail_open:
            raise ImuPortOpenError(
                f"simulated serial IMU open failure on {port!r}",
                operation="open",
            )
        self.is_open = True
        self.open_count += 1

    def readline(self) -> bytes:
        if not self.is_open:
            raise ImuReadError("fake serial IMU port is not open", operation="read")
        if self.fail_read:
            raise ImuReadError("simulated serial IMU read failure", operation="read")
        if not self._lines:
            raise ImuReadError("fake serial IMU stream has no lines", operation="read")
        line = self._lines[self.read_count % len(self._lines)]
        self.read_count += 1
        return line

    def close(self) -> None:
        if self.is_open:
            self.is_open = False
            self.close_count += 1
