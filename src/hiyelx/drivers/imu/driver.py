"""Concrete Serial IMU HAL v2 ``Imu`` driver and explicit registration."""

from __future__ import annotations

import asyncio
import time
from collections.abc import Callable
from contextlib import suppress
from typing import Final

from pydantic import ValidationError

from hiyelx.components import Imu, ImuReading
from hiyelx.config import ResourceDefinition
from hiyelx.drivers.imu.parser import parse_imu_line
from hiyelx.drivers.imu.settings import SerialImuSettings
from hiyelx.drivers.imu.transport import (
    PySerialLineTransport,
    SerialLineTransport,
)
from hiyelx.models import InvalidModelSettingsError, ModelRegistry
from hiyelx.resources import (
    DEFAULT_OPERATION_DEADLINES,
    OperationDeadlinePolicy,
    Resource,
    ResourceIdentity,
)

SERIAL_IMU_MODEL: Final = "imu.serial"
ImuTransportFactory = Callable[[SerialImuSettings], SerialLineTransport]


class SerialImu(Imu):
    """Line-oriented serial IMU driver implementing HAL v2 ``Imu`` in SI units."""

    def __init__(
        self,
        identity: ResourceIdentity,
        settings: SerialImuSettings,
        transport: SerialLineTransport | None = None,
        *,
        deadline_policy: OperationDeadlinePolicy = DEFAULT_OPERATION_DEADLINES,
    ) -> None:
        super().__init__(
            identity,
            has_orientation=settings.has_orientation,
            deadline_policy=deadline_policy,
        )
        self._settings = settings
        self._transport: SerialLineTransport = transport or PySerialLineTransport()
        self._operation_lock = asyncio.Lock()

    @property
    def settings(self) -> SerialImuSettings:
        return self._settings

    async def _on_start(self) -> None:
        async with self._operation_lock:
            try:
                await asyncio.to_thread(
                    self._transport.open,
                    self._settings.port,
                    self._settings.baudrate,
                    self._settings.timeout_s,
                )
            except Exception:
                with suppress(Exception):
                    await asyncio.to_thread(self._transport.close)
                raise

    async def _read_imu(self) -> ImuReading:
        async with self._operation_lock:
            raw_line = await asyncio.to_thread(self._transport.readline)
            return parse_imu_line(
                raw_line,
                frame_format=self._settings.frame_format,
                require_orientation=self._settings.has_orientation,
                timestamp_monotonic_s=time.monotonic(),
            )

    async def _on_shutdown(self) -> None:
        async with self._operation_lock:
            await asyncio.to_thread(self._transport.close)


def _default_imu_transport_factory(_settings: SerialImuSettings) -> SerialLineTransport:
    return PySerialLineTransport()


def register_serial_imu(
    registry: ModelRegistry,
    *,
    transport_factory: ImuTransportFactory | None = None,
) -> None:
    """Explicitly register the ``imu.serial`` factory with strict settings validation."""
    factory: ImuTransportFactory = transport_factory or _default_imu_transport_factory

    def create(definition: ResourceDefinition) -> Resource:
        try:
            settings = SerialImuSettings.model_validate(definition.settings, strict=True)
        except ValidationError as error:
            raise InvalidModelSettingsError(SERIAL_IMU_MODEL) from error
        return SerialImu(definition.identity, settings, factory(settings))

    registry.register(SERIAL_IMU_MODEL, create)
