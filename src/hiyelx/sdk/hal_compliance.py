"""Deterministic software-only HAL v2 compliance checks for Arm, Gripper, Camera, Imu, SyncBus."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass

from hiyelx.components import (
    Arm,
    ArmJointCommand,
    ArmUnavailableError,
    Camera,
    CameraUnavailableError,
    Gripper,
    GripperCommand,
    GripperUnavailableError,
    Imu,
    ImuUnavailableError,
    MotorCommand,
    SyncBusTransport,
)
from hiyelx.resources import LifecycleState, Resource, ResourceIdentity
from hiyelx.sdk.errors import DriverSdkError


class HalComplianceError(DriverSdkError):
    """Raised when a HAL v2 component or bus fails a contract compliance check."""


def _require_state(resource: Resource, expected: LifecycleState, message: str) -> None:
    if resource.state is not expected:
        raise HalComplianceError(message)


@dataclass(frozen=True, slots=True)
class HalComplianceReport:
    """Immutable compliance evidence returned after all required HAL v2 checks pass."""

    component_kind: str
    identity: ResourceIdentity | None
    checks: tuple[str, ...]
    final_lifecycle: LifecycleState | None


async def run_arm_compliance(
    arm: Arm,
    *,
    command: ArmJointCommand,
    software_only: bool = True,
) -> HalComplianceReport:
    """Verify the HAL v2 ``Arm`` lifecycle, command, safe_stop, and shutdown contract."""
    if not software_only:
        raise HalComplianceError("HAL compliance requires software_only=True")
    checks: list[str] = ["software_only"]
    _require_state(arm, LifecycleState.CREATED, "arm must begin in CREATED lifecycle state")
    checks.append("initial_lifecycle")

    # Reject commands before startup
    try:
        await arm.command_joints(command)
    except ArmUnavailableError:
        checks.append("reject_before_start")
    else:
        raise HalComplianceError("arm accepted command before start()")

    await arm.start()
    _require_state(arm, LifecycleState.RUNNING, "arm did not transition to RUNNING on start()")
    checks.append("startup")

    initial = await arm.read_joint_states()
    if not initial.joint_positions_rad:
        raise HalComplianceError("arm read_joint_states returned empty joint_positions_rad")
    checks.append("initial_state")

    await arm.command_joints(command)
    checks.append("command_joints")

    await arm.safe_stop()
    checks.append("safe_stop")

    await arm.shutdown()
    _require_state(arm, LifecycleState.STOPPED, "arm did not transition to STOPPED on shutdown()")
    checks.append("shutdown")

    try:
        await arm.command_joints(command)
    except ArmUnavailableError:
        checks.append("reject_after_shutdown")
    else:
        raise HalComplianceError("arm accepted command after shutdown()")

    return HalComplianceReport(
        component_kind="arm",
        identity=arm.identity,
        checks=tuple(checks),
        final_lifecycle=arm.state,
    )


async def run_gripper_compliance(
    gripper: Gripper,
    *,
    command: GripperCommand | None = None,
    software_only: bool = True,
) -> HalComplianceReport:
    """Verify the HAL v2 ``Gripper`` lifecycle, open/close/command, and shutdown contract."""
    if not software_only:
        raise HalComplianceError("HAL compliance requires software_only=True")
    checks: list[str] = ["software_only"]
    _require_state(
        gripper, LifecycleState.CREATED, "gripper must begin in CREATED lifecycle state"
    )
    checks.append("initial_lifecycle")

    mid_aperture = 0.5 * (gripper.min_aperture_m + gripper.max_aperture_m)
    cmd = command or GripperCommand.aperture(mid_aperture)
    try:
        await gripper.apply_command(cmd)
    except GripperUnavailableError:
        checks.append("reject_before_start")
    else:
        raise HalComplianceError("gripper accepted command before start()")

    await gripper.start()
    _require_state(
        gripper, LifecycleState.RUNNING, "gripper did not transition to RUNNING on start()"
    )
    checks.append("startup")

    await gripper.open()
    await gripper.apply_command(cmd)
    await gripper.close()
    _ = await gripper.read_state()
    checks.extend(["open", "apply_command", "close", "read_state"])

    await gripper.safe_stop()
    checks.append("safe_stop")

    await gripper.shutdown()
    _require_state(
        gripper, LifecycleState.STOPPED, "gripper did not transition to STOPPED on shutdown()"
    )
    checks.append("shutdown")

    return HalComplianceReport(
        component_kind="gripper",
        identity=gripper.identity,
        checks=tuple(checks),
        final_lifecycle=gripper.state,
    )


async def run_camera_compliance(
    camera: Camera,
    *,
    software_only: bool = True,
) -> HalComplianceReport:
    """Verify the HAL v2 ``Camera`` lifecycle, frame capture, and shutdown contract."""
    if not software_only:
        raise HalComplianceError("HAL compliance requires software_only=True")
    checks: list[str] = ["software_only"]
    _require_state(camera, LifecycleState.CREATED, "camera must begin in CREATED lifecycle state")
    checks.append("initial_lifecycle")

    try:
        await camera.capture_frame()
    except CameraUnavailableError:
        checks.append("reject_before_start")
    else:
        raise HalComplianceError("camera captured frame before start()")

    await camera.start()
    _require_state(
        camera, LifecycleState.RUNNING, "camera did not transition to RUNNING on start()"
    )
    checks.append("startup")

    frame1 = await camera.capture_frame()
    frame2 = await camera.capture_frame()
    if frame2.timestamp_monotonic_s < frame1.timestamp_monotonic_s:
        raise HalComplianceError("camera frame timestamps must be monotonic")
    checks.append("capture_frame")

    await camera.safe_stop()
    checks.append("safe_stop")

    await camera.shutdown()
    _require_state(
        camera, LifecycleState.STOPPED, "camera did not transition to STOPPED on shutdown()"
    )
    checks.append("shutdown")

    try:
        await camera.capture_frame()
    except CameraUnavailableError:
        checks.append("reject_after_shutdown")
    else:
        raise HalComplianceError("camera captured frame after shutdown()")

    return HalComplianceReport(
        component_kind="camera",
        identity=camera.identity,
        checks=tuple(checks),
        final_lifecycle=camera.state,
    )


async def run_imu_compliance(
    imu: Imu,
    *,
    software_only: bool = True,
) -> HalComplianceReport:
    """Verify the HAL v2 ``Imu`` lifecycle, SI reading, and shutdown contract."""
    if not software_only:
        raise HalComplianceError("HAL compliance requires software_only=True")
    checks: list[str] = ["software_only"]
    _require_state(imu, LifecycleState.CREATED, "imu must begin in CREATED lifecycle state")
    checks.append("initial_lifecycle")

    try:
        await imu.read_imu()
    except ImuUnavailableError:
        checks.append("reject_before_start")
    else:
        raise HalComplianceError("imu returned reading before start()")

    await imu.start()
    _require_state(imu, LifecycleState.RUNNING, "imu did not transition to RUNNING on start()")
    checks.append("startup")

    _ = await imu.read_imu()
    checks.append("read_imu")

    await imu.safe_stop()
    checks.append("safe_stop")

    await imu.shutdown()
    _require_state(imu, LifecycleState.STOPPED, "imu did not transition to STOPPED on shutdown()")
    checks.append("shutdown")

    try:
        await imu.read_imu()
    except ImuUnavailableError:
        checks.append("reject_after_shutdown")
    else:
        raise HalComplianceError("imu returned reading after shutdown()")

    return HalComplianceReport(
        component_kind="imu",
        identity=imu.identity,
        checks=tuple(checks),
        final_lifecycle=imu.state,
    )


async def run_sync_bus_compliance(
    bus: SyncBusTransport,
    *,
    bus_ids: Sequence[int],
    software_only: bool = True,
) -> HalComplianceReport:
    """Verify the ``SyncBusTransport`` open, ping, sync_read, sync_write, disable, close flow."""
    if not software_only:
        raise HalComplianceError("HAL compliance requires software_only=True")
    if not bus_ids:
        raise HalComplianceError("bus_ids must be non-empty")
    checks: list[str] = ["software_only"]

    await bus.open()
    checks.append("open")

    for bid in bus_ids:
        if not await bus.ping(bid):
            raise HalComplianceError(f"sync bus failed ping for bus_id {bid}")
    checks.append("ping")

    states = await bus.sync_read_states(bus_ids)
    if set(states.keys()) != set(bus_ids):
        raise HalComplianceError("sync_read_states did not return all requested bus_ids")
    checks.append("sync_read")

    await bus.sync_write_commands({bid: MotorCommand.position(0.25) for bid in bus_ids})
    checks.append("sync_write")

    await bus.sync_disable_torque(bus_ids)
    checks.append("sync_disable_torque")

    await bus.close()
    checks.append("close")

    return HalComplianceReport(
        component_kind="sync_bus",
        identity=None,
        checks=tuple(checks),
        final_lifecycle=None,
    )
