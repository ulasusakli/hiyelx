"""Fake-transport HAL v2 compliance & failure-path tests for Feetech STS3215."""

from __future__ import annotations

import builtins
import sys
from math import isclose
from pathlib import Path
from typing import cast

import pytest

from hiyelx.components import MotorCommand, MotorState, SyncBusError
from hiyelx.config import ResourceDefinition
from hiyelx.design.hub_twins import (
    SO101_V2_FEETECH_BUS_IDS,
    generate_so101_feetech_config,
    write_lerobot_so101_twin,
)
from hiyelx.drivers.feetech import (
    FEETECH_STS3215_MODEL,
    FakeFeetechBus,
    FeetechCommunicationError,
    FeetechDeviceError,
    FeetechDriverError,
    FeetechLimitError,
    FeetechProtocolError,
    FeetechSyncBusTransport,
    PySerialFeetechTransport,
    STS3215Motor,
    STS3215Settings,
    build_ping_packet,
    build_read_packet,
    build_sync_read_packet,
    build_sync_write_packet,
    build_write_packet,
    compute_sts_checksum,
    parse_status_packet,
    rad_per_sec_to_sts_speed,
    radians_to_sts_tick,
    register_feetech_sts3215_motor,
    sts_speed_to_rad_per_sec,
    sts_tick_to_radians,
)
from hiyelx.drivers.feetech.protocol import build_status_packet
from hiyelx.models import ModelRegistry
from hiyelx.resources import LifecycleState, ResourceIdentity, ResourceStartupError
from hiyelx.sdk import (
    MotorComplianceCheck,
    MotorComplianceFixture,
    register_motor_driver,
    run_motor_compliance,
    run_sync_bus_compliance,
)


def test_sts_v0_packet_framing_and_unit_roundtrip() -> None:
    ping = build_ping_packet(1)
    assert ping == b"\xff\xff\x01\x02\x01\xfb"
    assert compute_sts_checksum(ping[2:-1]) == ping[-1]

    read_pkt = build_read_packet(2, 56, 8)
    assert read_pkt[:4] == b"\xff\xff\x02\x04"

    write_pkt = build_write_packet(3, 40, b"\x01")
    assert write_pkt[:4] == b"\xff\xff\x03\x04"

    sync_read = build_sync_read_packet(56, 8, [1, 2, 3])
    assert sync_read[2] == 0xFE
    assert sync_read[4] == 0x82

    sync_write = build_sync_write_packet(40, 1, [(1, b"\x00"), (2, b"\x00")])
    assert sync_write[2] == 0xFE
    assert sync_write[4] == 0x83

    status_bytes = build_status_packet(4, 0, b"\x09\x03")
    decoded = parse_status_packet(status_bytes)
    assert decoded.bus_id == 4
    assert decoded.error_byte == 0
    assert decoded.params == b"\x09\x03"

    # Corrupted checksum and truncated packets fail closed
    corrupted = bytearray(status_bytes)
    corrupted[-1] ^= 0x01
    with pytest.raises(FeetechProtocolError, match="checksum"):
        parse_status_packet(bytes(corrupted))
    with pytest.raises(FeetechProtocolError, match="short"):
        parse_status_packet(b"\xff\xff\x01")

    # 12-bit tick <-> radians & sign-magnitude speed conversions
    assert radians_to_sts_tick(0.0) == 2048
    for angle in (-1.5, -0.4, 0.0, 0.75, 2.1):
        tick = radians_to_sts_tick(angle)
        assert isclose(sts_tick_to_radians(tick), angle, abs_tol=2e-3)
    with pytest.raises(FeetechProtocolError):
        radians_to_sts_tick(5.0)

    for vel in (-3.0, -0.5, 0.0, 1.25, 4.0):
        raw_speed = rad_per_sec_to_sts_speed(vel)
        assert isclose(sts_speed_to_rad_per_sec(raw_speed), vel, abs_tol=2e-3)


async def test_feetech_sync_bus_passes_hal_v2_compliance_and_fault_paths() -> None:
    bus_ids = [1, 2, 3, 4, 5, 6]
    fake = FakeFeetechBus(bus_ids=bus_ids)
    bus = FeetechSyncBusTransport("/dev/ttyUSB0", baudrate=1_000_000, transport=fake)

    report = await run_sync_bus_compliance(bus, bus_ids=bus_ids)
    assert report.component_kind == "sync_bus"
    assert "sync_read" in report.checks
    assert "sync_write" in report.checks
    assert "sync_disable_torque" in report.checks
    assert fake.opened_baudrate == 1_000_000
    assert all(not fake.is_torque_enabled(bid) for bid in bus_ids)

    # Re-open and verify synced position + velocity commands & telemetry
    await bus.open()
    targets = {bid: MotorCommand.position(0.1 * bid, max_velocity_rad_s=1.0) for bid in bus_ids}
    await bus.sync_write_commands(targets)
    states = await bus.sync_read_states(bus_ids)
    for bid in bus_ids:
        assert isclose(states[bid].angular_position_radians, 0.1 * bid, abs_tol=2e-3)
        assert states[bid].voltage_v == pytest.approx(7.4)
        assert states[bid].temperature_c == pytest.approx(31.0)

    # Unsupported control mode fails closed
    with pytest.raises(SyncBusError, match="does not support mode"):
        await bus.sync_write_commands({1: MotorCommand.torque(0.5)})

    # Corrupted checksum, dropped frame, and device error byte fail closed
    fake.corrupt_next_checksum = True
    with pytest.raises(SyncBusError):
        await bus.sync_read_states([1])

    fake.drop_next_response = True
    with pytest.raises(SyncBusError):
        await bus.sync_read_states([1])

    fake.set_servo_error(2, 0x04)
    with pytest.raises(SyncBusError, match="device error"):
        await bus.sync_read_states([1, 2])
    fake.set_servo_error(2, 0)

    # Unknown bus ID ping returns False
    assert await bus.ping(99) is False

    await bus.close()
    with pytest.raises(SyncBusError, match="not open"):
        await bus.sync_read_states([1])


async def test_sts3215_motor_passes_sdk_motor_compliance() -> None:
    identity = ResourceIdentity("shoulder_pan")
    fake = FakeFeetechBus(bus_ids=(1,))
    registry = ModelRegistry()
    register_feetech_sts3215_motor(registry, transport_factory=lambda _s: fake)

    def create_motor() -> STS3215Motor:
        return cast(
            STS3215Motor,
            registry.create(
                ResourceDefinition(
                    identity=identity,
                    model=FEETECH_STS3215_MODEL,
                    settings={"bus_id": 1, "port": "/dev/ttyUSB0", "baudrate": 1_000_000},
                )
            ),
        )

    def reject_invalid_settings() -> None:
        registry.create(
            ResourceDefinition(
                identity=identity,
                model=FEETECH_STS3215_MODEL,
                settings={"bus_id": 1, "unknown_key": True},
            )
        )

    def reject_non_motor_builder() -> None:
        bad_registry = ModelRegistry()
        register_motor_driver(
            bad_registry,
            model_name="feetech.invalid_builder",
            settings_type=STS3215Settings,
            builder=cast(object, lambda _id, _s: "not-a-motor"),  # type: ignore[arg-type]
        )
        bad_registry.create(
            ResourceDefinition(
                identity=identity,
                model="feetech.invalid_builder",
                settings={"bus_id": 1},
            )
        )

    fixture = MotorComplianceFixture(
        software_only=True,
        expected_identity=identity,
        motor_factory=create_motor,
        command=MotorCommand.velocity(1.0),
        verify_command_effect=lambda s: isclose(
            s.angular_velocity_radians_per_second, 1.0, abs_tol=2e-3
        ),
        verify_stopped=lambda s: isclose(s.angular_velocity_radians_per_second, 0.0, abs_tol=1e-3),
        reject_invalid_settings=reject_invalid_settings,
        reject_non_motor_builder=reject_non_motor_builder,
        event_snapshot=lambda: tuple(fake.events),
    )

    report = await run_motor_compliance(fixture)
    assert MotorComplianceCheck.SHUTDOWN in report.checks
    assert report.final_lifecycle is LifecycleState.STOPPED
    assert fake.is_open is False
    assert fake.is_torque_enabled(1) is False


async def test_sts3215_position_limits_faults_and_so101_config_parity(tmp_path: Path) -> None:
    # 1. Position commands, software limit enforcement, and fault paths
    fake = FakeFeetechBus(bus_ids=(1,))
    motor = STS3215Motor(
        ResourceIdentity("elbow_flex"),
        STS3215Settings(
            bus_id=1,
            port="/dev/ttyUSB0",
            min_angle_deg=-90.0,
            max_angle_deg=90.0,
            max_speed_deg_per_s=180.0,
        ),
        fake,
    )
    await motor.start()
    assert motor.supported_control_modes == frozenset({"position", "velocity"})

    await motor.apply_command(MotorCommand.position(0.5, max_velocity_rad_s=1.0))
    state: MotorState = await motor.read_state()
    assert isclose(state.angular_position_radians, 0.5, abs_tol=2e-3)

    with pytest.raises(FeetechLimitError):
        await motor.apply_command(MotorCommand.position(2.5))
    with pytest.raises(FeetechLimitError):
        await motor.apply_command(MotorCommand.velocity(5.0))
    with pytest.raises(FeetechDriverError, match="does not support"):
        await motor.apply_command(MotorCommand.torque(0.2))

    fake.set_servo_error(1, 0x08)
    with pytest.raises(FeetechDeviceError):
        await motor.read_state()
    fake.set_servo_error(1, 0)
    await motor.shutdown()

    # Wrong model number cleans up and closes port on startup failure
    wrong_model_bus = FakeFeetechBus(bus_ids=(1,), model_number=999)
    bad_motor = STS3215Motor(
        ResourceIdentity("bad_model"), STS3215Settings(bus_id=1), wrong_model_bus
    )
    with pytest.raises(ResourceStartupError) as bad_exc:
        await bad_motor.start()
    assert isinstance(bad_exc.value.__cause__, FeetechDriverError)
    assert "expected STS3215 model 777" in str(bad_exc.value.__cause__)
    assert wrong_model_bus.is_open is False

    # Open failure surfaces FeetechCommunicationError as startup cause
    fail_bus = FakeFeetechBus(bus_ids=(1,), fail_open=True)
    fail_motor = STS3215Motor(ResourceIdentity("fail_open"), STS3215Settings(bus_id=1), fail_bus)
    with pytest.raises(ResourceStartupError) as open_exc:
        await fail_motor.start()
    assert isinstance(open_exc.value.__cause__, FeetechCommunicationError)

    # 2. Direct compatibility with Faz 1.2 Verified Hub Twin SO-101 hardware config!
    so101_design = write_lerobot_so101_twin(tmp_path / "so101")
    hw_config = generate_so101_feetech_config(so101_design, port="/dev/ttyACM0", backend="hardware")
    registry = ModelRegistry()
    shared_bus = FakeFeetechBus(bus_ids=tuple(SO101_V2_FEETECH_BUS_IDS.values()))
    register_feetech_sts3215_motor(registry, transport_factory=lambda _s: shared_bus)

    created_ids: dict[str, int] = {}
    for comp in hw_config.components:
        if comp.model == FEETECH_STS3215_MODEL:
            inst = registry.create(
                ResourceDefinition(identity=comp.id, model=comp.model, settings=comp.settings)
            )
            assert isinstance(inst, STS3215Motor)
            created_ids[comp.id.value] = inst.settings.bus_id
            assert inst.settings.port == "/dev/ttyACM0"
            assert inst.settings.baudrate == 1_000_000
    assert created_ids == dict(SO101_V2_FEETECH_BUS_IDS)


def test_pyserial_feetech_transport_gives_clear_extra_hint_when_missing(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    real_import = builtins.__import__

    def fake_import(name: str, *args: object, **kwargs: object) -> object:
        if name == "serial":
            raise ModuleNotFoundError("No module named 'serial'")
        return real_import(name, *args, **kwargs)  # type: ignore[arg-type]

    monkeypatch.delitem(sys.modules, "serial", raising=False)
    monkeypatch.setattr(builtins, "__import__", fake_import)

    transport = PySerialFeetechTransport()
    with pytest.raises(ImportError, match=r"hiyelx\[feetech\]"):
        transport.open("/dev/ttyUSB0", 1_000_000, 0.05)
