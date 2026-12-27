"""Comprehensive unit & compliance tests for HIYELX Bridge HAL v2 contracts (Faz 2.1)."""

from __future__ import annotations

import time
from math import isclose
from pathlib import Path
from typing import cast

import pytest

from hiyelx import cli
from hiyelx.components import (
    Arm,
    ArmJointCommand,
    ArmState,
    Camera,
    CameraFrame,
    CameraIntrinsics,
    Gripper,
    GripperCommand,
    GripperState,
    Imu,
    ImuReading,
    InMemorySyncBusTransport,
    InvalidArmCommandError,
    InvalidCameraFrameError,
    InvalidGripperCommandError,
    InvalidImuReadingError,
    InvalidMotorCommandError,
    InvalidMotorStateError,
    Motor,
    MotorCommand,
    MotorControlMode,
    MotorState,
    SyncBusError,
    SyncBusTransport,
)
from hiyelx.config.v2 import JointCalibration
from hiyelx.core import ComponentCapability
from hiyelx.resources import ResourceIdentity
from hiyelx.runtime.binding import CalibratedMotor
from hiyelx.sdk import (
    HalComplianceError,
    run_arm_compliance,
    run_camera_compliance,
    run_gripper_compliance,
    run_imu_compliance,
    run_sync_bus_compliance,
)


class _MultiModeFakeMotor(Motor):
    def __init__(self, identity: ResourceIdentity) -> None:
        super().__init__(
            identity,
            capabilities=(
                ComponentCapability.CAN_SET_VELOCITY,
                ComponentCapability.CAN_SET_POSITION,
                ComponentCapability.CAN_SET_TORQUE,
                ComponentCapability.CAN_SET_IMPEDANCE,
                ComponentCapability.HAS_ANGULAR_POSITION,
                ComponentCapability.HAS_ANGULAR_VELOCITY,
            ),
        )
        self.last_command: MotorCommand | None = None
        self._motor_state = MotorState(
            angular_position_radians=0.0,
            angular_velocity_radians_per_second=0.0,
            torque_nm=0.0,
            temperature_c=36.5,
            voltage_v=7.4,
            timestamp_monotonic_s=100.0,
        )

    async def _apply_command(self, command: MotorCommand) -> None:
        self.last_command = command
        pos = (
            command.position_radians
            if command.position_radians is not None
            else self._motor_state.angular_position_radians
        )
        vel = command.angular_velocity_radians_per_second
        trq = (
            command.torque_nm
            if command.torque_nm is not None
            else command.torque_feedforward_nm
        )
        self._motor_state = MotorState(
            angular_position_radians=pos,
            angular_velocity_radians_per_second=vel,
            torque_nm=trq,
            temperature_c=37.0,
            voltage_v=7.4,
            timestamp_monotonic_s=101.0,
        )

    async def _read_state(self) -> MotorState:
        return self._motor_state


class _FakeArm(Arm):
    def __init__(self) -> None:
        super().__init__(ResourceIdentity("arm_0"), joint_names=("j1", "j2"))
        self._pos = {"j1": 0.0, "j2": 0.0}
        self._vel = {"j1": 0.0, "j2": 0.0}
        self._trq = {"j1": 0.0, "j2": 0.0}

    async def _command_joints(self, command: ArmJointCommand) -> None:
        for k, v in command.positions_rad.items():
            self._pos[k] = v
        for k, v in command.velocities_rad_s.items():
            self._vel[k] = v
        for k, v in command.torques_nm.items():
            self._trq[k] = v

    async def _read_joint_states(self) -> ArmState:
        return ArmState(
            joint_positions_rad=self._pos,
            joint_velocities_rad_s=self._vel,
            joint_torques_nm=self._trq,
            timestamp_monotonic_s=time.monotonic(),
        )


class _FakeGripper(Gripper):
    def __init__(self) -> None:
        super().__init__(ResourceIdentity("grip_0"), min_aperture_m=0.0, max_aperture_m=0.08)
        self._aperture = 0.08
        self._jaw_rad = 0.0

    async def _apply_command(self, command: GripperCommand) -> None:
        if command.aperture_m is not None:
            self._aperture = max(self.min_aperture_m, min(self.max_aperture_m, command.aperture_m))
        if command.position_rad is not None:
            self._jaw_rad = command.position_rad

    async def _read_state(self) -> GripperState:
        return GripperState(
            aperture_m=self._aperture,
            position_rad=self._jaw_rad,
            force_n=2.5,
            is_grasping=self._aperture < 0.04,
            timestamp_monotonic_s=time.monotonic(),
        )


class _FakeCamera(Camera):
    def __init__(self) -> None:
        super().__init__(ResourceIdentity("cam_0"), has_depth=True)
        self._count = 0

    async def _capture_frame(self) -> CameraFrame:
        self._count += 1
        w, h = 8, 6
        return CameraFrame(
            width=w,
            height=h,
            pixel_format="rgb8",
            data=bytes([self._count % 256]) * (w * h * 3),
            timestamp_monotonic_s=time.monotonic(),
            frame_id=self._count,
            intrinsics=CameraIntrinsics(width=w, height=h, fx=10.0, fy=10.0, cx=4.0, cy=3.0),
            depth_data=b"\x00\x01" * (w * h),
            depth_format="depth16_mm",
        )


class _FakeImu(Imu):
    def __init__(self) -> None:
        super().__init__(ResourceIdentity("imu_0"), has_orientation=True)

    async def _read_imu(self) -> ImuReading:
        return ImuReading(
            linear_acceleration_m_s2=(0.0, 0.0, 9.81),
            angular_velocity_rad_s=(0.01, -0.02, 0.0),
            orientation_wxyz=(1.0, 0.0, 0.0, 0.0),
            temperature_c=29.5,
            timestamp_monotonic_s=time.monotonic(),
        )


def test_motor_command_hal_v2_modes_and_fail_closed_validation() -> None:
    v_cmd = MotorCommand.velocity(1.25, max_torque_nm=3.0)
    assert v_cmd.mode == "velocity"
    assert isclose(v_cmd.angular_velocity_radians_per_second, 1.25)

    p_cmd = MotorCommand.position(0.75, max_velocity_rad_s=2.0, max_torque_nm=4.0)
    assert p_cmd.mode == "position"
    assert p_cmd.position_radians == 0.75

    t_cmd = MotorCommand.torque(-1.5)
    assert t_cmd.mode == "torque"
    assert t_cmd.torque_nm == -1.5

    imp_cmd = MotorCommand.impedance(
        0.5, velocity_rad_s=-0.2, kp=25.0, kd=2.0, torque_feedforward_nm=0.4
    )
    assert imp_cmd.mode == "impedance"
    assert imp_cmd.kp == 25.0
    assert imp_cmd.kd == 2.0

    # Invalid mode combinations & non-finite inputs fail closed
    with pytest.raises(InvalidMotorCommandError):
        MotorCommand(mode="position")  # missing position_radians
    with pytest.raises(InvalidMotorCommandError):
        MotorCommand(mode="torque")  # missing torque_nm
    with pytest.raises(InvalidMotorCommandError):
        MotorCommand(mode="impedance", position_radians=0.1, kp=10.0)  # missing kd
    with pytest.raises(InvalidMotorCommandError):
        MotorCommand.impedance(0.1, kp=-1.0, kd=1.0)
    with pytest.raises(InvalidMotorCommandError):
        MotorCommand.position(0.1, max_velocity_rad_s=0.0)
    with pytest.raises(InvalidMotorCommandError):
        MotorCommand.position(float("nan"))
    with pytest.raises(InvalidMotorCommandError):
        MotorCommand(mode=cast(MotorControlMode, "invalid_mode"))

    # MotorState telemetry validation
    st = MotorState(0.5, 0.1, torque_nm=1.2, temperature_c=42.0, voltage_v=7.4)
    assert st.torque_nm == 1.2
    with pytest.raises(InvalidMotorStateError):
        MotorState(0.0, 0.0, voltage_v=-1.0)
    with pytest.raises(InvalidMotorStateError):
        MotorState(0.0, 0.0, torque_nm=float("inf"))


@pytest.mark.asyncio
async def test_calibrated_motor_transforms_all_four_hal_v2_modes() -> None:
    inner = _MultiModeFakeMotor(ResourceIdentity("shoulder_pan"))
    assert inner.supported_control_modes == frozenset(
        {"velocity", "position", "torque", "impedance"}
    )

    cal = JointCalibration(zero_offset_rad=0.15, direction=-1, trim_rad=-0.02)
    cal_motor = CalibratedMotor(inner, cal)
    await cal_motor.start()
    try:
        # Position mode: q_hw = -1 * 0.40 + 0.15 - 0.02 = -0.27
        await cal_motor.apply_command(MotorCommand.position(0.40, max_velocity_rad_s=3.0))
        assert inner.last_command is not None
        assert inner.last_command.mode == "position"
        assert inner.last_command.position_radians is not None
        assert isclose(inner.last_command.position_radians, -0.27, abs_tol=1e-9)
        state = await cal_motor.read_state()
        assert isclose(state.angular_position_radians, 0.40, abs_tol=1e-9)
        assert state.temperature_c == 37.0
        assert state.voltage_v == 7.4

        # Torque mode: direction=-1 negates torque to hardware and back to logical
        await cal_motor.apply_command(MotorCommand.torque(1.8))
        assert inner.last_command.mode == "torque"
        assert inner.last_command.torque_nm is not None
        assert isclose(inner.last_command.torque_nm, -1.8, abs_tol=1e-9)
        t_state = await cal_motor.read_state()
        assert t_state.torque_nm is not None
        assert isclose(t_state.torque_nm, 1.8, abs_tol=1e-9)

        # Impedance mode: pos, vel, torque_ff transformed; kp & kd stay positive
        await cal_motor.apply_command(
            MotorCommand.impedance(
                0.20, velocity_rad_s=0.5, kp=30.0, kd=2.5, torque_feedforward_nm=0.6
            )
        )
        assert inner.last_command.mode == "impedance"
        assert inner.last_command.position_radians is not None
        assert isclose(inner.last_command.position_radians, -0.07, abs_tol=1e-9)
        assert isclose(inner.last_command.angular_velocity_radians_per_second, -0.5, abs_tol=1e-9)
        assert isclose(inner.last_command.torque_feedforward_nm, -0.6, abs_tol=1e-9)
        assert inner.last_command.kp == 30.0
        assert inner.last_command.kd == 2.5
    finally:
        await cal_motor.shutdown()


@pytest.mark.asyncio
async def test_sync_bus_transport_contract_and_failure_paths() -> None:
    bus = InMemorySyncBusTransport([1, 2, 3, 4, 5, 6])
    assert isinstance(bus, SyncBusTransport)

    # Operations before open fail closed
    with pytest.raises(SyncBusError, match="not open"):
        await bus.sync_read_states([1])

    report = await run_sync_bus_compliance(bus, bus_ids=[1, 2, 3, 4, 5, 6], software_only=True)
    assert "sync_write" in report.checks
    assert "sync_disable_torque" in report.checks
    assert not bus.is_torque_enabled(1)

    await bus.open()
    await bus.sync_write_commands(
        {
            1: MotorCommand.position(0.5),
            2: MotorCommand.velocity(1.0),
            3: MotorCommand.torque(0.8),
            4: MotorCommand.impedance(0.3, kp=10.0, kd=1.0),
        }
    )
    states = await bus.sync_read_states([1, 2, 3, 4])
    assert isclose(states[1].angular_position_radians, 0.5)
    assert isclose(states[2].angular_velocity_radians_per_second, 1.0)
    assert states[3].torque_nm is not None and isclose(states[3].torque_nm, 0.8)
    # Compliance step left bus_id 4 at 0.25 rad, so kp=10 * (0.30 - 0.25) = 0.50 Nm
    assert states[4].torque_nm is not None and isclose(states[4].torque_nm, 0.5, abs_tol=1e-9)

    with pytest.raises(SyncBusError, match="unknown bus_id"):
        await bus.sync_read_states([99])
    await bus.close()


@pytest.mark.asyncio
async def test_hal_v2_arm_gripper_camera_imu_compliance_and_validation() -> None:
    arm = _FakeArm()
    arm_report = await run_arm_compliance(
        arm,
        command=ArmJointCommand.positions({"j1": 0.25, "j2": -0.15}),
        software_only=True,
    )
    assert "reject_before_start" in arm_report.checks
    assert "reject_after_shutdown" in arm_report.checks

    # Arm unknown joint & empty command fail closed
    with pytest.raises(InvalidArmCommandError):
        ArmJointCommand()
    arm2 = _FakeArm()
    await arm2.start()
    with pytest.raises(InvalidArmCommandError, match="unknown joint"):
        await arm2.command_joints(ArmJointCommand.positions({"ghost_joint": 0.1}))
    await arm2.shutdown()

    gripper = _FakeGripper()
    grip_report = await run_gripper_compliance(
        gripper,
        command=GripperCommand.jaw_angle(0.45, max_force_n=12.0),
        software_only=True,
    )
    assert "close" in grip_report.checks
    with pytest.raises(InvalidGripperCommandError):
        GripperCommand()
    with pytest.raises(InvalidGripperCommandError):
        GripperCommand.aperture(-0.01)

    camera = _FakeCamera()
    cam_report = await run_camera_compliance(camera, software_only=True)
    assert "capture_frame" in cam_report.checks
    with pytest.raises(InvalidCameraFrameError, match="byte length"):
        CameraFrame(
            width=4, height=4, pixel_format="rgb8", data=b"short", timestamp_monotonic_s=1.0
        )
    with pytest.raises(InvalidCameraFrameError, match="depth_data and depth_format"):
        CameraFrame(
            width=2,
            height=2,
            pixel_format="gray8",
            data=b"\x00" * 4,
            timestamp_monotonic_s=1.0,
            depth_data=b"\x00" * 8,
        )

    imu = _FakeImu()
    imu_report = await run_imu_compliance(imu, software_only=True)
    assert "read_imu" in imu_report.checks
    with pytest.raises(InvalidImuReadingError, match="non-zero norm"):
        ImuReading(
            linear_acceleration_m_s2=(0.0, 0.0, 9.81),
            angular_velocity_rad_s=(0.0, 0.0, 0.0),
            orientation_wxyz=(0.0, 0.0, 0.0, 0.0),
        )

    # Compliance runners fail closed when software_only=False
    with pytest.raises(HalComplianceError):
        await run_imu_compliance(_FakeImu(), software_only=False)


def test_cli_multi_type_hal_v2_scaffolds(
    tmp_path: Path,
    capsys: pytest.CaptureFixture[str],
) -> None:
    cam_out = tmp_path / "usb_cam_driver"
    rc_cam = cli.main(
        [
            "scaffold",
            "camera-driver",
            str(cam_out),
            "--package-name",
            "acme_usb_camera",
            "--model-name",
            "acme.usb_cam",
        ]
    )
    assert rc_cam == cli.SUCCESS
    out_cam = capsys.readouterr().out
    assert "scaffold=camera-driver" in out_cam
    cam_py = cam_out / "acme_usb_camera" / "acme_usb_camera.py"
    assert cam_py.is_file()
    compile(cam_py.read_text(encoding="utf-8"), str(cam_py), "exec")

    imu_out = tmp_path / "serial_imu_driver"
    rc_imu = cli.main(
        [
            "scaffold",
            "imu-driver",
            str(imu_out),
            "--package-name",
            "acme_serial_imu",
            "--model-name",
            "acme.imu9",
        ]
    )
    assert rc_imu == cli.SUCCESS
    out_imu = capsys.readouterr().out
    assert "scaffold=imu-driver" in out_imu
    imu_py = imu_out / "acme_serial_imu" / "acme_serial_imu.py"
    assert imu_py.is_file()
    compile(imu_py.read_text(encoding="utf-8"), str(imu_py), "exec")

    # Non-overwriting guard fails closed on duplicate target
    rc_dup = cli.main(
        [
            "scaffold",
            "camera-driver",
            str(cam_out),
            "--package-name",
            "acme_usb_camera",
            "--model-name",
            "acme.usb_cam",
        ]
    )
    assert rc_dup == cli.FAILURE
