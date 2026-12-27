"""Expanded gRPC v1 servicers for Machine, Arm, Camera, and Policy."""

from __future__ import annotations

import time
from collections.abc import Awaitable, Callable, Mapping
from typing import cast

import grpc

from hiyelx.components import Arm, ArmJointCommand, ArmState, Camera, CameraFrame
from hiyelx.core import Component
from hiyelx.policy.contracts import PolicyActionChunk, PolicyObservation
from hiyelx.policy.shield import PolicyShield
from hiyelx.resources import LifecycleState, ResourceIdentity
from hiyelx.rpc.errors import (
    InvalidRpcIdentityError,
    ResourceNotArmError,
    ResourceNotCameraError,
    RpcServiceFeatureUnavailableError,
    RuntimeNotRunningError,
)
from hiyelx.rpc.generated import runtime_pb2, runtime_pb2_grpc
from hiyelx.rpc.status import status_for_error
from hiyelx.runtime import (
    ArbitratorError,
    CommandArbitrator,
    LeaseSource,
    RuntimeManager,
    RuntimeManagerState,
)

_VALID_LEASE_SOURCES = frozenset(
    {"operator_jog", "sdk_program", "motion_executor", "cortex_policy"}
)

_LIFECYCLE_MAP = {
    LifecycleState.CREATED: runtime_pb2.RUNTIME_LIFECYCLE_STATE_CREATED,
    LifecycleState.STARTING: runtime_pb2.RUNTIME_LIFECYCLE_STATE_STARTING,
    LifecycleState.RUNNING: runtime_pb2.RUNTIME_LIFECYCLE_STATE_RUNNING,
    LifecycleState.STOPPING: runtime_pb2.RUNTIME_LIFECYCLE_STATE_STOPPING,
    LifecycleState.STOPPED: runtime_pb2.RUNTIME_LIFECYCLE_STATE_STOPPED,
    LifecycleState.FAILED: runtime_pb2.RUNTIME_LIFECYCLE_STATE_FAILED,
}


async def _handle_rpc[RequestT, ResponseT](
    context: grpc.aio.ServicerContext[RequestT, ResponseT],
    operation: Callable[[], Awaitable[ResponseT]],
) -> ResponseT:
    try:
        return await operation()
    except Exception as error:
        status = status_for_error(error)
        await context.abort(status.code, status.detail)
        raise AssertionError("gRPC abort returned unexpectedly") from error


class MachineRpcService(runtime_pb2_grpc.MachineServiceServicer):
    """Translate ``hiyelx.v1.MachineService`` RPCs to ``RuntimeManager`` & ``CommandArbitrator``."""

    def __init__(
        self,
        runtime: RuntimeManager,
        *,
        arbitrator: CommandArbitrator | None = None,
    ) -> None:
        self._runtime = runtime
        self._arbitrator = arbitrator

    async def GetMachineStatus(
        self,
        request: runtime_pb2.GetMachineStatusRequest,
        context: grpc.aio.ServicerContext[
            runtime_pb2.GetMachineStatusRequest, runtime_pb2.GetMachineStatusResponse
        ],
    ) -> runtime_pb2.GetMachineStatusResponse:
        del request

        async def operation() -> runtime_pb2.GetMachineStatusResponse:
            entries: list[runtime_pb2.ResourceEntry] = []
            for identity in sorted(self._runtime.startup_plan, key=str):
                res = self._runtime.get_resource(identity)
                kind = res.category.value if isinstance(res, Component) else type(res).__name__
                entries.append(
                    runtime_pb2.ResourceEntry(
                        identity=identity.value,
                        kind=kind,
                        lifecycle_state=_LIFECYCLE_MAP[res.state],
                    )
                )
            arb_msg: runtime_pb2.ArbitratorSnapshot | None = None
            if self._arbitrator is not None:
                st = self._arbitrator.status()
                arb_msg = runtime_pb2.ArbitratorSnapshot(
                    estop_active=st.estop_active,
                    estop_reason=st.estop_reason or "",
                    watchdog_tripped=st.watchdog_tripped,
                    active_owner_id=st.active_owner_id or "",
                    active_source=st.active_source or "",
                    active_generation=st.active_generation or 0,
                    active_token_hint=st.active_token_hint or "",
                    dispatched_count=st.dispatched_count,
                    rejected_count=st.rejected_count,
                    shield_block_count=st.shield_block_count,
                )
            return runtime_pb2.GetMachineStatusResponse(
                runtime_state=self._runtime.state.value,
                resource_count=len(entries),
                resources=entries,
                arbitrator=arb_msg,
            )

        return await _handle_rpc(context, operation)

    async def SafeStopMachine(
        self,
        request: runtime_pb2.SafeStopMachineRequest,
        context: grpc.aio.ServicerContext[
            runtime_pb2.SafeStopMachineRequest, runtime_pb2.SafeStopMachineResponse
        ],
    ) -> runtime_pb2.SafeStopMachineResponse:
        async def operation() -> runtime_pb2.SafeStopMachineResponse:
            reason = request.reason.strip() or "grpc safe_stop requested"
            if self._arbitrator is not None:
                await self._arbitrator.trigger_estop(reason)
            if self._runtime.state is RuntimeManagerState.RUNNING:
                await self._runtime.safe_stop()
            return runtime_pb2.SafeStopMachineResponse(
                safe_stopped=True,
                runtime_state=self._runtime.state.value,
            )

        return await _handle_rpc(context, operation)

    async def AcquireControlLease(
        self,
        request: runtime_pb2.AcquireControlLeaseRequest,
        context: grpc.aio.ServicerContext[
            runtime_pb2.AcquireControlLeaseRequest, runtime_pb2.AcquireControlLeaseResponse
        ],
    ) -> runtime_pb2.AcquireControlLeaseResponse:
        async def operation() -> runtime_pb2.AcquireControlLeaseResponse:
            if self._arbitrator is None:
                raise RpcServiceFeatureUnavailableError("CommandArbitrator is not attached")
            source_str = request.source.strip()
            if source_str not in _VALID_LEASE_SOURCES:
                raise ArbitratorError(f"unsupported lease source {source_str!r}")
            ttl = request.ttl_seconds if request.ttl_seconds > 0.0 else 2.0
            lease = await self._arbitrator.acquire_lease(
                request.owner_id,
                source=cast(LeaseSource, source_str),
                ttl_s=ttl,
                preempt=request.preempt,
            )
            return runtime_pb2.AcquireControlLeaseResponse(
                token=lease.token,
                token_hint=lease.token_hint,
                owner_id=lease.owner_id,
                source=lease.source,
                generation=lease.generation,
                expires_monotonic_s=lease.expires_monotonic_s,
            )

        return await _handle_rpc(context, operation)

    async def ReleaseControlLease(
        self,
        request: runtime_pb2.ReleaseControlLeaseRequest,
        context: grpc.aio.ServicerContext[
            runtime_pb2.ReleaseControlLeaseRequest, runtime_pb2.ReleaseControlLeaseResponse
        ],
    ) -> runtime_pb2.ReleaseControlLeaseResponse:
        async def operation() -> runtime_pb2.ReleaseControlLeaseResponse:
            if self._arbitrator is None:
                raise RpcServiceFeatureUnavailableError("CommandArbitrator is not attached")
            released = await self._arbitrator.release_lease(request.token)
            return runtime_pb2.ReleaseControlLeaseResponse(released=released)

        return await _handle_rpc(context, operation)


class ArmRpcService(runtime_pb2_grpc.ArmServiceServicer):
    """Translate ``hiyelx.v1.ArmService`` RPCs to HAL v2 ``Arm`` resources."""

    def __init__(
        self,
        runtime: RuntimeManager,
        *,
        arbitrator: CommandArbitrator | None = None,
    ) -> None:
        self._runtime = runtime
        self._arbitrator = arbitrator

    def _require_running(self) -> None:
        if self._runtime.state is not RuntimeManagerState.RUNNING:
            raise RuntimeNotRunningError(self._runtime.state)

    def _get_arm(self, value: str) -> Arm:
        try:
            identity = ResourceIdentity(value)
        except ValueError as error:
            raise InvalidRpcIdentityError(value) from error
        res = self._runtime.get_resource(identity)
        if not isinstance(res, Arm):
            raise ResourceNotArmError(identity)
        return res

    @staticmethod
    def _arm_state_msg(arm: Arm, state: ArmState) -> runtime_pb2.ArmStateMessage:
        names = arm.joint_names
        return runtime_pb2.ArmStateMessage(
            identity=arm.identity.value,
            joint_names=list(names),
            joint_positions_rad=[state.joint_positions_rad.get(j, 0.0) for j in names],
            joint_velocities_rad_s=[state.joint_velocities_rad_s.get(j, 0.0) for j in names],
            joint_torques_nm=[state.joint_torques_nm.get(j, 0.0) for j in names],
            lifecycle_state=_LIFECYCLE_MAP[arm.state],
        )

    async def ListArms(
        self,
        request: runtime_pb2.ListArmsRequest,
        context: grpc.aio.ServicerContext[
            runtime_pb2.ListArmsRequest, runtime_pb2.ListArmsResponse
        ],
    ) -> runtime_pb2.ListArmsResponse:
        del request

        async def operation() -> runtime_pb2.ListArmsResponse:
            self._require_running()
            arms: list[runtime_pb2.ArmSummary] = []
            for identity in sorted(self._runtime.startup_plan, key=str):
                res = self._runtime.get_resource(identity)
                if isinstance(res, Arm):
                    arms.append(
                        runtime_pb2.ArmSummary(
                            identity=identity.value,
                            joint_names=list(res.joint_names),
                            lifecycle_state=_LIFECYCLE_MAP[res.state],
                        )
                    )
            return runtime_pb2.ListArmsResponse(arms=arms)

        return await _handle_rpc(context, operation)

    async def GetArmState(
        self,
        request: runtime_pb2.GetArmStateRequest,
        context: grpc.aio.ServicerContext[
            runtime_pb2.GetArmStateRequest, runtime_pb2.GetArmStateResponse
        ],
    ) -> runtime_pb2.GetArmStateResponse:
        async def operation() -> runtime_pb2.GetArmStateResponse:
            self._require_running()
            arm = self._get_arm(request.identity)
            st = await arm.read_joint_states()
            return runtime_pb2.GetArmStateResponse(state=self._arm_state_msg(arm, st))

        return await _handle_rpc(context, operation)

    async def CommandArmJoints(
        self,
        request: runtime_pb2.CommandArmJointsRequest,
        context: grpc.aio.ServicerContext[
            runtime_pb2.CommandArmJointsRequest, runtime_pb2.CommandArmJointsResponse
        ],
    ) -> runtime_pb2.CommandArmJointsResponse:
        async def operation() -> runtime_pb2.CommandArmJointsResponse:
            self._require_running()
            arm = self._get_arm(request.identity)
            targets = dict(request.joint_targets_rad)
            verdict = "allow"
            if self._arbitrator is not None:
                st_before = await arm.read_joint_states()
                arm_jnames = arm.joint_names
                obs = PolicyObservation(
                    timestamp_s=time.monotonic(),
                    joint_names=arm_jnames,
                    joint_positions_rad=tuple(
                        st_before.joint_positions_rad.get(j, 0.0) for j in arm_jnames
                    ),
                    joint_velocities_rad_s=tuple(
                        st_before.joint_velocities_rad_s.get(j, 0.0) for j in arm_jnames
                    ),
                    joint_torques_nm=tuple(
                        st_before.joint_torques_nm.get(j, 0.0) for j in arm_jnames
                    ),
                )
                dt_s = request.dt_seconds if request.dt_seconds > 0.0 else 0.02

                async def _apply_safe(safe_targets: Mapping[str, float]) -> None:
                    await arm.command_joints(ArmJointCommand.positions(safe_targets))

                res = await self._arbitrator.dispatch_joint_targets(
                    request.lease_token,
                    targets,
                    dispatch_callback=_apply_safe,
                    observation=obs,
                    dt_s=dt_s,
                )
                verdict = res.verdict
            else:
                await arm.command_joints(ArmJointCommand.positions(targets))

            st_after = await arm.read_joint_states()
            return runtime_pb2.CommandArmJointsResponse(
                state=self._arm_state_msg(arm, st_after),
                shield_verdict=verdict,
            )

        return await _handle_rpc(context, operation)

    async def StopArm(
        self,
        request: runtime_pb2.StopArmRequest,
        context: grpc.aio.ServicerContext[runtime_pb2.StopArmRequest, runtime_pb2.StopArmResponse],
    ) -> runtime_pb2.StopArmResponse:
        async def operation() -> runtime_pb2.StopArmResponse:
            self._require_running()
            arm = self._get_arm(request.identity)
            await arm.safe_stop()
            st = await arm.read_joint_states()
            return runtime_pb2.StopArmResponse(state=self._arm_state_msg(arm, st))

        return await _handle_rpc(context, operation)


class CameraRpcService(runtime_pb2_grpc.CameraServiceServicer):
    """Translate ``hiyelx.v1.CameraService`` RPCs to HAL v2 ``Camera`` resources."""

    def __init__(self, runtime: RuntimeManager) -> None:
        self._runtime = runtime

    def _require_running(self) -> None:
        if self._runtime.state is not RuntimeManagerState.RUNNING:
            raise RuntimeNotRunningError(self._runtime.state)

    def _get_camera(self, value: str) -> Camera:
        try:
            identity = ResourceIdentity(value)
        except ValueError as error:
            raise InvalidRpcIdentityError(value) from error
        res = self._runtime.get_resource(identity)
        if not isinstance(res, Camera):
            raise ResourceNotCameraError(identity)
        return res

    @staticmethod
    def _frame_msg(cam: Camera, frame: CameraFrame) -> runtime_pb2.CameraFrameMessage:
        intr_msg: runtime_pb2.CameraIntrinsicsMessage | None = None
        if frame.intrinsics is not None:
            intr_msg = runtime_pb2.CameraIntrinsicsMessage(
                width=frame.intrinsics.width,
                height=frame.intrinsics.height,
                fx=frame.intrinsics.fx,
                fy=frame.intrinsics.fy,
                cx=frame.intrinsics.cx,
                cy=frame.intrinsics.cy,
                distortion_coeffs=list(frame.intrinsics.distortion_coeffs),
            )
        return runtime_pb2.CameraFrameMessage(
            identity=cam.identity.value,
            width=frame.width,
            height=frame.height,
            pixel_format=frame.pixel_format,
            data=frame.data,
            timestamp_monotonic_s=frame.timestamp_monotonic_s,
            frame_id=frame.frame_id,
            has_intrinsics=intr_msg is not None,
            intrinsics=intr_msg,
            depth_data=frame.depth_data or b"",
            depth_format=frame.depth_format or "",
        )

    async def ListCameras(
        self,
        request: runtime_pb2.ListCamerasRequest,
        context: grpc.aio.ServicerContext[
            runtime_pb2.ListCamerasRequest, runtime_pb2.ListCamerasResponse
        ],
    ) -> runtime_pb2.ListCamerasResponse:
        del request

        async def operation() -> runtime_pb2.ListCamerasResponse:
            self._require_running()
            cams: list[runtime_pb2.CameraSummary] = []
            for identity in sorted(self._runtime.startup_plan, key=str):
                res = self._runtime.get_resource(identity)
                if isinstance(res, Camera):
                    has_depth = any(c.value == "has_depth_frame" for c in res.capabilities)
                    cams.append(
                        runtime_pb2.CameraSummary(
                            identity=identity.value,
                            has_depth=has_depth,
                            lifecycle_state=_LIFECYCLE_MAP[res.state],
                        )
                    )
            return runtime_pb2.ListCamerasResponse(cameras=cams)

        return await _handle_rpc(context, operation)

    async def CaptureFrame(
        self,
        request: runtime_pb2.CaptureFrameRequest,
        context: grpc.aio.ServicerContext[
            runtime_pb2.CaptureFrameRequest, runtime_pb2.CaptureFrameResponse
        ],
    ) -> runtime_pb2.CaptureFrameResponse:
        async def operation() -> runtime_pb2.CaptureFrameResponse:
            self._require_running()
            cam = self._get_camera(request.identity)
            frame = await cam.capture_frame()
            return runtime_pb2.CaptureFrameResponse(frame=self._frame_msg(cam, frame))

        return await _handle_rpc(context, operation)


class PolicyRpcService(runtime_pb2_grpc.PolicyServiceServicer):
    """Translate ``hiyelx.v1.PolicyService`` RPCs to ``PolicyShield``."""

    def __init__(self, policy_shield: PolicyShield | None = None) -> None:
        self._policy_shield = policy_shield

    async def EvaluatePolicyChunk(
        self,
        request: runtime_pb2.EvaluatePolicyChunkRequest,
        context: grpc.aio.ServicerContext[
            runtime_pb2.EvaluatePolicyChunkRequest, runtime_pb2.EvaluatePolicyChunkResponse
        ],
    ) -> runtime_pb2.EvaluatePolicyChunkResponse:
        async def operation() -> runtime_pb2.EvaluatePolicyChunkResponse:
            if self._policy_shield is None:
                raise RpcServiceFeatureUnavailableError("PolicyShield is not attached")
            names = tuple(request.joint_names)
            obs_pos = tuple(request.observed_positions_rad)
            obs_vel = (
                tuple(request.observed_velocities_rad_s)
                if request.observed_velocities_rad_s
                else tuple(0.0 for _ in names)
            )
            obs_trq = (
                tuple(request.observed_torques_nm)
                if request.observed_torques_nm
                else tuple(0.0 for _ in names)
            )
            obs = PolicyObservation(
                timestamp_s=time.monotonic(),
                joint_names=names,
                joint_positions_rad=obs_pos,
                joint_velocities_rad_s=obs_vel,
                joint_torques_nm=obs_trq,
            )
            actions = tuple(tuple(step.positions_rad) for step in request.action_chunk)
            chunk = PolicyActionChunk(
                joint_names=names,
                actions_rad=actions,
                dt_s=request.dt_seconds if request.dt_seconds > 0.0 else 0.02,
                policy_id=request.policy_id or "grpc-policy",
            )
            ev = self._policy_shield.evaluate(chunk, obs)
            violations = [
                runtime_pb2.ShieldViolationMessage(
                    code=v.code,
                    joint_name=v.joint_name or "",
                    measured=v.measured,
                    limit=v.limit,
                    message=v.message,
                )
                for v in ev.violations
            ]
            return runtime_pb2.EvaluatePolicyChunkResponse(
                verdict=ev.verdict,
                passed=ev.passed,
                safe_action_rad=list(ev.safe_action_rad or ()),
                clipped_joints=list(ev.clipped_joints),
                violations=violations,
                min_clearance_m=ev.min_clearance_m,
                manipulability=ev.manipulability,
                peak_torque_ratio=ev.peak_torque_ratio,
                latency_ms=ev.latency_ms,
            )

        return await _handle_rpc(context, operation)
