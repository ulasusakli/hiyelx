"""Live 50 Hz RuntimeManager Motion Executor with fail-closed safe_stop() enforcement.

Bridges signed ``MotionPlanSnapshot`` trajectories directly to running ``RuntimeManager``
actuators (``SimServo`` and ``Motor``) without modifying ``src/hiyelx/runtime/``.
"""

from __future__ import annotations

from collections.abc import Callable
from math import degrees, radians

from hiyelx.components.motor import Motor, MotorCommand
from hiyelx.motion.contracts import MotionPlanSnapshot
from hiyelx.motion.service import MotionExecutionReport
from hiyelx.motion.types import MotionPlanningError
from hiyelx.presets.sim.actuators import SimServo
from hiyelx.runtime.manager import RuntimeManager
from hiyelx.runtime.state import RuntimeManagerState


class RuntimeMotionExecutor:
    """Executes verified ``MotionPlanSnapshot`` trajectories on a live ``RuntimeManager``."""

    def __init__(
        self,
        runtime_manager: RuntimeManager,
        *,
        max_tracking_error_rad: float = 0.25,
        max_torque_ratio: float = 1.05,
        torque_override_fn: Callable[[int, str], float] | None = None,
    ) -> None:
        self._runtime = runtime_manager
        self._max_tracking_error_rad = max_tracking_error_rad
        self._max_torque_ratio = max_torque_ratio
        self._torque_override_fn = torque_override_fn

    async def execute_snapshot(
        self,
        snapshot: MotionPlanSnapshot,
    ) -> MotionExecutionReport:
        """Stream a verified 50 Hz snapshot to owned actuators; call safe_stop() on fault."""
        if not snapshot.verify_signature():
            raise MotionPlanningError("refusing to execute tampered MotionPlanSnapshot")
        if not snapshot.report.passed:
            raise MotionPlanningError("refusing to execute MotionPlanSnapshot failing Pre-Flight")
        if self._runtime.state is not RuntimeManagerState.RUNNING:
            raise MotionPlanningError(
                f"RuntimeManager must be RUNNING to execute motion "
                f"(current state: {self._runtime.state.value})"
            )

        joint_names = snapshot.trajectory.joint_names
        dt_s = snapshot.trajectory.dt_s
        total = len(snapshot.trajectory.points)
        max_err = 0.0
        max_tq_ratio = 0.0

        # Seed initial servo positions to match trajectory start frame cleanly
        if snapshot.trajectory.points:
            first_pt = snapshot.trajectory.points[0]
            for k, name in enumerate(joint_names):
                bound = self._runtime.resolve_joint_binding(name)
                if bound is None:
                    continue
                res, cal = bound
                if isinstance(res, SimServo):
                    hw_rad = cal.logical_to_hardware_rad(first_pt.positions[k])
                    target_deg = max(
                        res.min_angle_deg,
                        min(res.max_angle_deg, degrees(hw_rad)),
                    )
                    res.set_target_angle(target_deg)
                    res.step(10.0)

        for frame_idx, pt in enumerate(snapshot.trajectory.points):
            for k, name in enumerate(joint_names):
                bound = self._runtime.resolve_joint_binding(name)
                if bound is None:
                    continue
                res, cal = bound
                target_rad = pt.positions[k]
                target_vel = pt.velocities[k]
                est_torque = (
                    self._torque_override_fn(frame_idx, name)
                    if self._torque_override_fn is not None
                    else pt.estimated_torques_nm[k]
                )

                measured_rad = target_rad
                max_effort_nm = 2.0

                try:
                    if isinstance(res, SimServo):
                        max_effort_nm = res.max_torque_nm
                        hw_target_rad = cal.logical_to_hardware_rad(target_rad)
                        res.set_target_angle(degrees(hw_target_rad))
                        achieved_hw_deg = res.step(dt_s)
                        measured_rad = cal.hardware_to_logical_rad(radians(achieved_hw_deg))
                    elif isinstance(res, Motor):
                        # Motor resources with non-identity calibration are wrapped in
                        # CalibratedMotor by RuntimeManager, so logical commands & feedback
                        # convert transparently without double-applying calibration.
                        await res.apply_command(
                            MotorCommand(angular_velocity_radians_per_second=target_vel)
                        )
                        state = await res.read_state()
                        measured_rad = state.angular_position_radians
                except Exception as error:
                    reason = f"actuator_command_failed on {name!r} at frame {frame_idx}: {error}"
                    await self._runtime.safe_stop()
                    return MotionExecutionReport(
                        plan_id=snapshot.plan_id,
                        completed=False,
                        executed_frames=frame_idx + 1,
                        total_frames=total,
                        safe_stop_triggered=True,
                        fault_reason=reason,
                        max_tracking_error_rad=max_err,
                        max_torque_ratio=max_tq_ratio,
                    )

                err = abs(measured_rad - target_rad)
                tq_ratio = abs(est_torque) / max(1e-6, max_effort_nm)
                if err > max_err:
                    max_err = err
                if tq_ratio > max_tq_ratio:
                    max_tq_ratio = tq_ratio

                if err > self._max_tracking_error_rad:
                    reason = (
                        f"tracking_error on {name!r}: {err:.3f} rad > "
                        f"{self._max_tracking_error_rad:.3f} rad at frame {frame_idx}"
                    )
                    await self._runtime.safe_stop()
                    return MotionExecutionReport(
                        plan_id=snapshot.plan_id,
                        completed=False,
                        executed_frames=frame_idx + 1,
                        total_frames=total,
                        safe_stop_triggered=True,
                        fault_reason=reason,
                        max_tracking_error_rad=max_err,
                        max_torque_ratio=max_tq_ratio,
                    )

                if tq_ratio > self._max_torque_ratio:
                    reason = (
                        f"torque_saturation on {name!r}: {tq_ratio * 100.0:.1f}% > "
                        f"{self._max_torque_ratio * 100.0:.1f}% at frame {frame_idx}"
                    )
                    await self._runtime.safe_stop()
                    return MotionExecutionReport(
                        plan_id=snapshot.plan_id,
                        completed=False,
                        executed_frames=frame_idx + 1,
                        total_frames=total,
                        safe_stop_triggered=True,
                        fault_reason=reason,
                        max_tracking_error_rad=max_err,
                        max_torque_ratio=max_tq_ratio,
                    )

        return MotionExecutionReport(
            plan_id=snapshot.plan_id,
            completed=True,
            executed_frames=total,
            total_frames=total,
            safe_stop_triggered=False,
            fault_reason=None,
            max_tracking_error_rad=round(max_err, 6),
            max_torque_ratio=round(max_tq_ratio, 4),
        )
