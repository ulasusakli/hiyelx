"""Concrete Feetech STS3215 HAL v2 ``Motor`` driver and explicit registration."""

from __future__ import annotations

import asyncio
import struct
import time
from collections.abc import Callable
from contextlib import suppress
from math import isfinite, radians
from typing import Literal, Self

from pydantic import BaseModel, ConfigDict, field_validator, model_validator

from hiyelx.components import Motor, MotorCommand, MotorState
from hiyelx.core import ComponentCapability
from hiyelx.drivers.feetech.bus import read_status_packet
from hiyelx.drivers.feetech.constants import (
    ADDR_GOAL_SPEED,
    ADDR_MODEL_NUMBER,
    ADDR_OPERATING_MODE,
    ADDR_TORQUE_ENABLE,
    DEFAULT_BAUDRATE,
    EXPECTED_STS3215_MODEL_NUMBER,
    FEETECH_STS3215_MODEL,
    GOAL_BLOCK_ADDRESS,
    MODE_POSITION,
    MODE_VELOCITY,
    PRESENT_TELEMETRY_ADDRESS,
    PRESENT_TELEMETRY_LENGTH,
    SIZE_MODEL_NUMBER,
    STS_CENTER_TICK,
    STS_MAX_BUS_ID,
    STS_MAX_TICK,
    STS_MIN_BUS_ID,
    SUPPORTED_BAUDRATES,
    TORQUE_DISABLED,
    TORQUE_ENABLED,
)
from hiyelx.drivers.feetech.errors import (
    FeetechDeviceError,
    FeetechDriverError,
    FeetechLimitError,
)
from hiyelx.drivers.feetech.protocol import (
    StsStatusPacket,
    build_ping_packet,
    build_read_packet,
    build_write_packet,
    decode_telemetry_block,
    pack_goal_position_block,
    rad_per_sec_to_sts_speed,
    radians_to_sts_tick,
)
from hiyelx.drivers.feetech.transport import (
    FeetechSerialTransport,
    PySerialFeetechTransport,
)
from hiyelx.models import ModelRegistry
from hiyelx.resources import (
    DEFAULT_OPERATION_DEADLINES,
    LifecycleState,
    OperationDeadlinePolicy,
    ResourceIdentity,
)
from hiyelx.sdk import register_motor_driver

FeetechTransportFactory = Callable[["STS3215Settings"], FeetechSerialTransport]


class STS3215Settings(BaseModel):
    """Strict settings for one Feetech STS3215 actuator (matches SO-101 Hub config)."""

    model_config = ConfigDict(extra="forbid", frozen=True, strict=True)

    bus_id: int = 1
    port: str = "/dev/ttyUSB0"
    baudrate: int = DEFAULT_BAUDRATE
    protocol: Literal["sts_v0"] = "sts_v0"
    min_angle_deg: float = -180.0
    max_angle_deg: float = 180.0
    max_speed_deg_per_s: float = 360.0
    max_torque_nm: float = 1.65
    center_tick: int = STS_CENTER_TICK
    timeout_s: float = 0.05

    @field_validator("bus_id")
    @classmethod
    def _validate_bus_id(cls, value: int) -> int:
        if not STS_MIN_BUS_ID <= value <= STS_MAX_BUS_ID:
            raise ValueError(f"bus_id must be in {STS_MIN_BUS_ID}..{STS_MAX_BUS_ID}")
        return value

    @field_validator("port")
    @classmethod
    def _validate_port(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("port must not be blank")
        return value

    @field_validator("baudrate")
    @classmethod
    def _validate_baudrate(cls, value: int) -> int:
        if value not in SUPPORTED_BAUDRATES:
            raise ValueError(f"baudrate {value} is not supported by STS3215")
        return value

    @field_validator("center_tick")
    @classmethod
    def _validate_center_tick(cls, value: int) -> int:
        if not 0 <= value <= STS_MAX_TICK:
            raise ValueError(f"center_tick must be in 0..{STS_MAX_TICK}")
        return value

    @model_validator(mode="after")
    def _validate_limits(self) -> Self:
        for label, val in (
            ("min_angle_deg", self.min_angle_deg),
            ("max_angle_deg", self.max_angle_deg),
            ("max_speed_deg_per_s", self.max_speed_deg_per_s),
            ("max_torque_nm", self.max_torque_nm),
            ("timeout_s", self.timeout_s),
        ):
            if not isfinite(val):
                raise ValueError(f"{label} must be finite")
        if self.min_angle_deg >= self.max_angle_deg:
            raise ValueError("min_angle_deg must be < max_angle_deg")
        if self.max_speed_deg_per_s <= 0.0:
            raise ValueError("max_speed_deg_per_s must be > 0")
        if self.max_torque_nm <= 0.0:
            raise ValueError("max_torque_nm must be > 0")
        if self.timeout_s <= 0.0:
            raise ValueError("timeout_s must be > 0")
        return self


class STS3215Motor(Motor):
    """Feetech STS3215 actuator driver exposing HAL v2 position & velocity control."""

    def __init__(
        self,
        identity: ResourceIdentity,
        settings: STS3215Settings,
        transport: FeetechSerialTransport | None = None,
        *,
        owns_transport: bool = True,
        deadline_policy: OperationDeadlinePolicy = DEFAULT_OPERATION_DEADLINES,
    ) -> None:
        super().__init__(
            identity,
            capabilities=(
                ComponentCapability.CAN_SET_POSITION,
                ComponentCapability.CAN_SET_VELOCITY,
                ComponentCapability.HAS_ANGULAR_POSITION,
                ComponentCapability.HAS_ANGULAR_VELOCITY,
                ComponentCapability.HAS_ENCODER_TICKS,
            ),
            deadline_policy=deadline_policy,
        )
        self._settings = settings
        self._transport: FeetechSerialTransport = transport or PySerialFeetechTransport()
        self._owns_transport = owns_transport
        self._operation_lock = asyncio.Lock()
        self._port_open = False
        self._active_mode: int | None = None
        self._last_motor_state = MotorState(0.0, 0.0, torque_nm=0.0)

    @property
    def settings(self) -> STS3215Settings:
        return self._settings

    async def _on_start(self) -> None:
        async with self._operation_lock:
            try:
                if self._owns_transport:
                    await asyncio.to_thread(
                        self._transport.open,
                        self._settings.port,
                        self._settings.baudrate,
                        self._settings.timeout_s,
                    )
                self._port_open = True
                ping_reply = await self._tx_rx(build_ping_packet(self._settings.bus_id), "ping")
                if ping_reply.bus_id != self._settings.bus_id:
                    raise FeetechDriverError(
                        f"unexpected ping reply from ID {ping_reply.bus_id}",
                        identity=self.identity,
                        bus_id=self._settings.bus_id,
                        operation="ping",
                    )

                model_reply = await self._tx_rx(
                    build_read_packet(
                        self._settings.bus_id,
                        ADDR_MODEL_NUMBER,
                        SIZE_MODEL_NUMBER,
                    ),
                    "read_model_number",
                )
                if len(model_reply.params) != SIZE_MODEL_NUMBER:
                    raise FeetechDriverError(
                        "unexpected STS3215 model register payload size",
                        identity=self.identity,
                        bus_id=self._settings.bus_id,
                        operation="read_model_number",
                    )
                model_num = int(struct.unpack("<H", model_reply.params)[0])
                if model_num != EXPECTED_STS3215_MODEL_NUMBER:
                    raise FeetechDriverError(
                        f"expected STS3215 model {EXPECTED_STS3215_MODEL_NUMBER}, got {model_num}",
                        identity=self.identity,
                        bus_id=self._settings.bus_id,
                        operation="verify_model",
                    )

                await self._write_register(ADDR_TORQUE_ENABLE, bytes((TORQUE_DISABLED,)), "torque")
                await self._write_register(ADDR_OPERATING_MODE, bytes((MODE_POSITION,)), "mode")
                self._active_mode = MODE_POSITION
                await self._write_register(ADDR_TORQUE_ENABLE, bytes((TORQUE_ENABLED,)), "torque")
                self._last_motor_state = await self._read_telemetry_locked()
            except Exception:
                await self._cleanup_locked()
                raise

    async def _on_shutdown(self) -> None:
        async with self._operation_lock:
            await self._cleanup_locked()

    async def _apply_command(self, command: MotorCommand) -> None:
        max_vel_rad_s = radians(self._settings.max_speed_deg_per_s)
        async with self._operation_lock:
            if command.mode == "position" and command.position_radians is not None:
                min_rad = radians(self._settings.min_angle_deg)
                max_rad = radians(self._settings.max_angle_deg)
                if not min_rad <= command.position_radians <= max_rad:
                    raise FeetechLimitError(
                        f"position {command.position_radians:.4f} rad outside "
                        f"[{min_rad:.4f}, {max_rad:.4f}]",
                        identity=self.identity,
                        bus_id=self._settings.bus_id,
                        operation="validate_position",
                    )
                speed_rad_s = command.max_velocity_rad_s
                if speed_rad_s is not None and speed_rad_s > max_vel_rad_s:
                    raise FeetechLimitError(
                        f"max_velocity_rad_s {speed_rad_s:.4f} exceeds cap {max_vel_rad_s:.4f}",
                        identity=self.identity,
                        bus_id=self._settings.bus_id,
                        operation="validate_velocity",
                    )
                await self._ensure_mode_locked(MODE_POSITION)
                tick = radians_to_sts_tick(
                    command.position_radians,
                    center_tick=self._settings.center_tick,
                )
                speed_raw = (
                    rad_per_sec_to_sts_speed(speed_rad_s)
                    if speed_rad_s is not None
                    else 0
                )
                block = pack_goal_position_block(tick, speed_raw=speed_raw)
                await self._write_register(GOAL_BLOCK_ADDRESS, block, "write_goal_position")
                return

            if command.mode == "velocity":
                vel = command.angular_velocity_radians_per_second
                if abs(vel) > max_vel_rad_s:
                    raise FeetechLimitError(
                        f"velocity {vel:.4f} rad/s exceeds software cap {max_vel_rad_s:.4f}",
                        identity=self.identity,
                        bus_id=self._settings.bus_id,
                        operation="validate_velocity",
                    )
                await self._ensure_mode_locked(MODE_VELOCITY)
                speed_raw = rad_per_sec_to_sts_speed(vel)
                await self._write_register(
                    ADDR_GOAL_SPEED,
                    speed_raw.to_bytes(2, "little"),
                    "write_goal_speed",
                )
                return

            raise FeetechDriverError(
                f"STS3215 does not support motor control mode {command.mode!r}",
                identity=self.identity,
                bus_id=self._settings.bus_id,
                operation="apply_command",
            )

    async def _read_state(self) -> MotorState:
        async with self._operation_lock:
            if not self._port_open or self.state is not LifecycleState.RUNNING:
                return self._last_motor_state
            self._last_motor_state = await self._read_telemetry_locked()
            return self._last_motor_state

    async def _ensure_mode_locked(self, target_mode: int) -> None:
        if self._active_mode == target_mode:
            return
        await self._write_register(ADDR_TORQUE_ENABLE, bytes((TORQUE_DISABLED,)), "torque")
        await self._write_register(ADDR_OPERATING_MODE, bytes((target_mode,)), "mode")
        await self._write_register(ADDR_TORQUE_ENABLE, bytes((TORQUE_ENABLED,)), "torque")
        self._active_mode = target_mode

    async def _read_telemetry_locked(self) -> MotorState:
        reply = await self._tx_rx(
            build_read_packet(
                self._settings.bus_id,
                PRESENT_TELEMETRY_ADDRESS,
                PRESENT_TELEMETRY_LENGTH,
            ),
            "read_telemetry",
        )
        return decode_telemetry_block(
            reply.params,
            max_torque_nm=self._settings.max_torque_nm,
            center_tick=self._settings.center_tick,
            timestamp_monotonic_s=time.monotonic(),
        )

    async def _write_register(self, address: int, payload: bytes, operation: str) -> None:
        packet = build_write_packet(self._settings.bus_id, address, payload)
        await self._tx_rx(packet, operation)

    async def _tx_rx(self, packet: bytes, operation: str) -> StsStatusPacket:
        def _run() -> StsStatusPacket:
            self._transport.flush_input()
            self._transport.write_bytes(packet)
            return read_status_packet(self._transport)

        reply = await asyncio.to_thread(_run)
        if reply.error_byte != 0:
            raise FeetechDeviceError(
                reply.error_byte,
                identity=self.identity,
                bus_id=self._settings.bus_id,
                operation=operation,
            )
        return reply

    async def _cleanup_locked(self) -> None:
        if self._port_open:
            with suppress(Exception):
                await self._write_register(ADDR_GOAL_SPEED, b"\x00\x00", "cleanup_zero_speed")
            with suppress(Exception):
                await self._write_register(
                    ADDR_TORQUE_ENABLE,
                    bytes((TORQUE_DISABLED,)),
                    "cleanup_disable_torque",
                )
            if self._owns_transport:
                with suppress(Exception):
                    await asyncio.to_thread(self._transport.close)
            self._port_open = False
        self._active_mode = None
        self._last_motor_state = MotorState(
            angular_position_radians=self._last_motor_state.angular_position_radians,
            angular_velocity_radians_per_second=0.0,
            torque_nm=0.0,
            temperature_c=self._last_motor_state.temperature_c,
            voltage_v=self._last_motor_state.voltage_v,
            timestamp_monotonic_s=self._last_motor_state.timestamp_monotonic_s,
        )


def _default_feetech_transport_factory(_settings: STS3215Settings) -> FeetechSerialTransport:
    return PySerialFeetechTransport()


def register_feetech_sts3215_motor(
    registry: ModelRegistry,
    *,
    transport_factory: FeetechTransportFactory | None = None,
) -> None:
    """Explicitly register the Feetech STS3215 motor factory without opening hardware."""
    factory: FeetechTransportFactory = transport_factory or _default_feetech_transport_factory

    def create(identity: ResourceIdentity, settings: STS3215Settings) -> STS3215Motor:
        return STS3215Motor(identity, settings, factory(settings))

    register_motor_driver(
        registry,
        model_name=FEETECH_STS3215_MODEL,
        settings_type=STS3215Settings,
        builder=create,
    )
