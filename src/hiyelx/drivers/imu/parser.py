"""Pure-Python fail-closed CSV/JSON parser turning serial lines into SI ``ImuReading``."""

from __future__ import annotations

import json
from typing import cast

from hiyelx.components import ImuReading, InvalidImuReadingError
from hiyelx.drivers.imu.errors import ImuFrameParseError
from hiyelx.drivers.imu.settings import ImuFrameFormat


def _as_float(value: object, label: str) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise ImuFrameParseError(f"IMU field {label!r} must be numeric", operation="parse")
    return float(value)


def _as_vec3(value: object, label: str) -> tuple[float, float, float]:
    if not isinstance(value, list):
        raise ImuFrameParseError(f"IMU field {label!r} must be a 3-element list", operation="parse")
    items = cast(list[object], value)
    if len(items) != 3:
        raise ImuFrameParseError(f"IMU field {label!r} must have length 3", operation="parse")
    return (
        _as_float(items[0], f"{label}[0]"),
        _as_float(items[1], f"{label}[1]"),
        _as_float(items[2], f"{label}[2]"),
    )


def _as_quat4(value: object, label: str) -> tuple[float, float, float, float]:
    if not isinstance(value, list):
        raise ImuFrameParseError(f"IMU field {label!r} must be a 4-element list", operation="parse")
    items = cast(list[object], value)
    if len(items) != 4:
        raise ImuFrameParseError(f"IMU field {label!r} must have length 4", operation="parse")
    return (
        _as_float(items[0], f"{label}[0]"),
        _as_float(items[1], f"{label}[1]"),
        _as_float(items[2], f"{label}[2]"),
        _as_float(items[3], f"{label}[3]"),
    )


def parse_imu_line(
    raw_line: bytes,
    *,
    frame_format: ImuFrameFormat,
    require_orientation: bool,
    timestamp_monotonic_s: float,
) -> ImuReading:
    """Parse one CSV or JSON serial line into a validated SI ``ImuReading``."""
    try:
        text = raw_line.decode("utf-8").strip()
    except UnicodeDecodeError as exc:
        raise ImuFrameParseError("IMU serial frame is not valid UTF-8", operation="parse") from exc

    if not text:
        raise ImuFrameParseError("IMU serial frame is empty", operation="parse")

    if frame_format == "csv":
        return _parse_csv(
            text,
            require_orientation=require_orientation,
            timestamp_monotonic_s=timestamp_monotonic_s,
        )
    return _parse_json(
        text,
        require_orientation=require_orientation,
        timestamp_monotonic_s=timestamp_monotonic_s,
    )


def _parse_csv(
    text: str,
    *,
    require_orientation: bool,
    timestamp_monotonic_s: float,
) -> ImuReading:
    parts = [segment.strip() for segment in text.split(",")]
    if len(parts) not in (6, 10, 11):
        raise ImuFrameParseError(
            f"CSV IMU frame expected 6, 10, or 11 fields, got {len(parts)}",
            operation="parse",
        )
    try:
        nums = [float(p) for p in parts]
    except ValueError as exc:
        raise ImuFrameParseError(
            "CSV IMU frame contains non-numeric field", operation="parse"
        ) from exc

    accel = (nums[0], nums[1], nums[2])
    gyro = (nums[3], nums[4], nums[5])
    quat: tuple[float, float, float, float] | None = None
    temp_c: float | None = None
    if len(nums) >= 10:
        quat = (nums[6], nums[7], nums[8], nums[9])
    if len(nums) == 11:
        temp_c = nums[10]
    if require_orientation and quat is None:
        raise ImuFrameParseError(
            "CSV IMU frame missing required orientation quaternion",
            operation="parse",
        )
    try:
        return ImuReading(
            linear_acceleration_m_s2=accel,
            angular_velocity_rad_s=gyro,
            orientation_wxyz=quat,
            temperature_c=temp_c,
            timestamp_monotonic_s=timestamp_monotonic_s,
        )
    except InvalidImuReadingError as exc:
        raise ImuFrameParseError(str(exc), operation="parse") from exc


def _parse_json(
    text: str,
    *,
    require_orientation: bool,
    timestamp_monotonic_s: float,
) -> ImuReading:
    try:
        parsed_obj: object = json.loads(text)
    except json.JSONDecodeError as exc:
        raise ImuFrameParseError("JSON IMU frame is malformed", operation="parse") from exc
    if not isinstance(parsed_obj, dict):
        raise ImuFrameParseError("JSON IMU frame must be an object", operation="parse")
    payload = cast(dict[str, object], parsed_obj)

    accel_raw = payload.get("linear_acceleration_m_s2", payload.get("accel"))
    gyro_raw = payload.get("angular_velocity_rad_s", payload.get("gyro"))
    quat_raw = payload.get("orientation_wxyz", payload.get("quat"))
    temp_raw = payload.get("temperature_c", payload.get("temp_c"))

    accel = _as_vec3(accel_raw, "accel")
    gyro = _as_vec3(gyro_raw, "gyro")
    quat = _as_quat4(quat_raw, "quat") if quat_raw is not None else None
    temp_c = _as_float(temp_raw, "temp_c") if temp_raw is not None else None
    if require_orientation and quat is None:
        raise ImuFrameParseError(
            "JSON IMU frame missing required orientation quaternion",
            operation="parse",
        )
    try:
        return ImuReading(
            linear_acceleration_m_s2=accel,
            angular_velocity_rad_s=gyro,
            orientation_wxyz=quat,
            temperature_c=temp_c,
            timestamp_monotonic_s=timestamp_monotonic_s,
        )
    except InvalidImuReadingError as exc:
        raise ImuFrameParseError(str(exc), operation="parse") from exc
