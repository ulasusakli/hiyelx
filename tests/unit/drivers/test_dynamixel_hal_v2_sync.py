"""Fake-transport HAL v2 position mode & SyncBus tests for DYNAMIXEL XL430."""

from __future__ import annotations

from math import isclose

import pytest

from hiyelx.components import MotorCommand, SyncBusError
from hiyelx.drivers.dynamixel import (
    DynamixelSyncBusTransport,
    PositionNotRepresentableError,
    PositionRepresentationError,
    UnsupportedControlModeError,
    VelocityLimitError,
    XL430Motor,
    XL430MotorSettings,
    radians_to_raw_position,
)
from hiyelx.drivers.dynamixel.constants import (
    EXPECTED_MODEL_NUMBER,
    EXTENDED_POSITION_CONTROL_MODE,
    GOAL_POSITION_ADDRESS,
    GOAL_VELOCITY_ADDRESS,
    HARDWARE_ERROR_STATUS_ADDRESS,
    OPERATING_MODE_ADDRESS,
    POSITION_CONTROL_MODE,
    PRESENT_POSITION_ADDRESS,
    PRESENT_VELOCITY_ADDRESS,
    PROFILE_VELOCITY_ADDRESS,
    TORQUE_ENABLE_ADDRESS,
)
from hiyelx.drivers.dynamixel.conversion import (
    encode_signed_32,
    raw_position_to_radians,
)
from hiyelx.drivers.dynamixel.transport import TransportCommunicationError
from hiyelx.resources import ResourceIdentity
from hiyelx.sdk import run_sync_bus_compliance


class _FakeMultiDynamixelTransport:
    """In-memory multi-motor Protocol 2.0 transport implementing ``DynamixelTransport``."""

    def __init__(
        self,
        motor_ids: tuple[int, ...] = (1, 2, 3, 4),
        *,
        model_number: int = EXPECTED_MODEL_NUMBER,
    ) -> None:
        self._model_number = model_number
        self.is_open = False
        self.baud_rate: int | None = None
        self.registers: dict[int, dict[int, int]] = {
            mid: {
                OPERATING_MODE_ADDRESS: 1,
                TORQUE_ENABLE_ADDRESS: 0,
                HARDWARE_ERROR_STATUS_ADDRESS: 0,
                GOAL_VELOCITY_ADDRESS: 0,
                PROFILE_VELOCITY_ADDRESS: 0,
                GOAL_POSITION_ADDRESS: 2048,
                PRESENT_POSITION_ADDRESS: 2048,
                PRESENT_VELOCITY_ADDRESS: 0,
            }
            for mid in motor_ids
        }
        self.writes: list[tuple[int, int, int, int]] = []

    def open_port(self) -> None:
        self.is_open = True

    def set_baud_rate(self, baud_rate: int) -> None:
        self.baud_rate = baud_rate

    def ping(self, motor_id: int) -> int:
        if motor_id not in self.registers:
            raise TransportCommunicationError("ping", -3001)
        return self._model_number

    def read(self, motor_id: int, address: int, size: int) -> int:
        _ = size
        if motor_id not in self.registers:
            raise TransportCommunicationError("read", -3001, address)
        return self.registers[motor_id].get(address, 0)

    def write(self, motor_id: int, address: int, size: int, value: int) -> None:
        if motor_id not in self.registers:
            raise TransportCommunicationError("write", -3001, address)
        self.registers[motor_id][address] = value
        self.writes.append((motor_id, address, size, value))
        if address == GOAL_POSITION_ADDRESS:
            self.registers[motor_id][PRESENT_POSITION_ADDRESS] = value
        elif address == GOAL_VELOCITY_ADDRESS:
            self.registers[motor_id][PRESENT_VELOCITY_ADDRESS] = value
        elif address == TORQUE_ENABLE_ADDRESS and value == 0:
            self.registers[motor_id][PRESENT_VELOCITY_ADDRESS] = 0

    def close_port(self) -> None:
        self.is_open = False


def test_xl430_radians_to_raw_position_roundtrip_and_bounds() -> None:
    for angle in (-10.0, -1.5, 0.0, 0.75, 6.28):
        raw = radians_to_raw_position(angle, extended=True)
        recovered = raw_position_to_radians(encode_signed_32(raw))
        assert isclose(recovered, angle, abs_tol=2e-3)

    # Standard single-turn position mode rejects negative angles and > 4095 ticks
    assert radians_to_raw_position(0.0, extended=False) == 0
    with pytest.raises(PositionNotRepresentableError):
        radians_to_raw_position(-0.1, extended=False)
    with pytest.raises(PositionNotRepresentableError):
        radians_to_raw_position(7.0, extended=False)
    with pytest.raises(PositionNotRepresentableError):
        radians_to_raw_position(float("nan"), extended=True)


async def test_xl430_motor_extended_position_and_standard_position_modes() -> None:
    fake = _FakeMultiDynamixelTransport(motor_ids=(1,))
    motor = XL430Motor(
        ResourceIdentity("arm_joint_1"),
        XL430MotorSettings(
            device="/dev/ttyUSB0",
            motor_id=1,
            baud_rate=1_000_000,
            max_abs_velocity_rad_s=2.0,
            operating_mode="extended_position",
        ),
        fake,
    )
    assert motor.supported_control_modes == frozenset({"position"})

    await motor.start()
    assert fake.registers[1][OPERATING_MODE_ADDRESS] == EXTENDED_POSITION_CONTROL_MODE
    assert fake.registers[1][TORQUE_ENABLE_ADDRESS] == 1

    # Position command with profile velocity
    await motor.apply_command(MotorCommand.position(-1.25, max_velocity_rad_s=1.0))
    state = await motor.read_state()
    assert isclose(state.angular_position_radians, -1.25, abs_tol=2e-3)
    assert any(addr == PROFILE_VELOCITY_ADDRESS for _, addr, _, _ in fake.writes)

    # Profile velocity above software cap fails closed before I/O
    with pytest.raises(VelocityLimitError):
        await motor.apply_command(MotorCommand.position(0.0, max_velocity_rad_s=5.0))

    # Non-zero velocity or torque command fails closed in position mode
    with pytest.raises(UnsupportedControlModeError):
        await motor.apply_command(MotorCommand.velocity(0.5))
    with pytest.raises(UnsupportedControlModeError):
        await motor.apply_command(MotorCommand.torque(0.2))

    # stop() / safe_stop() holds current position cleanly in position mode
    await motor.stop()
    held_state = await motor.read_state()
    assert isclose(held_state.angular_position_radians, -1.25, abs_tol=2e-3)

    await motor.shutdown()
    assert fake.registers[1][TORQUE_ENABLE_ADDRESS] == 0
    assert fake.is_open is False

    # Standard single-turn position mode configures mode=3 and rejects negative radians
    fake_pos = _FakeMultiDynamixelTransport(motor_ids=(2,))
    pos_motor = XL430Motor(
        ResourceIdentity("arm_joint_2"),
        XL430MotorSettings(device="/dev/ttyUSB0", motor_id=2, operating_mode="position"),
        fake_pos,
    )
    await pos_motor.start()
    assert fake_pos.registers[2][OPERATING_MODE_ADDRESS] == POSITION_CONTROL_MODE
    with pytest.raises(PositionRepresentationError):
        await pos_motor.apply_command(MotorCommand.position(-0.5))
    await pos_motor.shutdown()


async def test_dynamixel_sync_bus_passes_hal_v2_compliance_and_fault_paths() -> None:
    bus_ids = (1, 2, 3, 4)
    fake = _FakeMultiDynamixelTransport(motor_ids=bus_ids)
    bus = DynamixelSyncBusTransport(
        "/dev/ttyUSB0",
        baud_rate=1_000_000,
        bus_ids=bus_ids,
        operating_mode="extended_position",
        transport=fake,
    )

    report = await run_sync_bus_compliance(bus, bus_ids=bus_ids)
    assert report.component_kind == "sync_bus"
    assert "sync_read" in report.checks
    assert "sync_write" in report.checks
    assert "sync_disable_torque" in report.checks
    assert all(fake.registers[mid][TORQUE_ENABLE_ADDRESS] == 0 for mid in bus_ids)

    # Re-open and verify multi-motor synchronized positions
    await bus.open()
    await bus.sync_write_commands(
        {mid: MotorCommand.position(-0.25 * mid, max_velocity_rad_s=1.5) for mid in bus_ids}
    )
    states = await bus.sync_read_states(bus_ids)
    for mid in bus_ids:
        assert isclose(states[mid].angular_position_radians, -0.25 * mid, abs_tol=2e-3)
    assert await bus.ping(99) is False

    # Mode mismatch fails closed
    with pytest.raises(SyncBusError, match="rejected"):
        await bus.sync_write_commands({1: MotorCommand.velocity(0.5)})

    await bus.close()
    with pytest.raises(SyncBusError, match="not open"):
        await bus.sync_read_states([1])

    # Velocity sync bus works end-to-end
    vel_fake = _FakeMultiDynamixelTransport(motor_ids=(1, 2))
    vel_bus = DynamixelSyncBusTransport(
        "/dev/ttyUSB0",
        baud_rate=1_000_000,
        bus_ids=(1, 2),
        operating_mode="velocity",
        transport=vel_fake,
    )
    await vel_bus.open()
    await vel_bus.sync_write_commands(
        {1: MotorCommand.velocity(0.5), 2: MotorCommand.velocity(-0.5)}
    )
    vel_states = await vel_bus.sync_read_states([1, 2])
    assert isclose(vel_states[1].angular_velocity_radians_per_second, 0.5, abs_tol=0.03)
    assert isclose(vel_states[2].angular_velocity_radians_per_second, -0.5, abs_tol=0.03)
    await vel_bus.close()

    # Invalid baud rate and wrong model number fail closed
    with pytest.raises(SyncBusError, match="unsupported"):
        DynamixelSyncBusTransport("/dev/ttyUSB0", baud_rate=12345)

    bad_model_fake = _FakeMultiDynamixelTransport(motor_ids=(1,), model_number=999)
    bad_bus = DynamixelSyncBusTransport(
        "/dev/ttyUSB0",
        bus_ids=(1,),
        transport=bad_model_fake,
    )
    with pytest.raises(SyncBusError, match="unexpected DYNAMIXEL model"):
        await bad_bus.open()
    assert bad_model_fake.is_open is False
