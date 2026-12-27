"""Loopback tests for expanded ``hiyelx.v1`` gRPC services (Machine/Arm/Camera/Policy)."""

from __future__ import annotations

from math import isclose
from pathlib import Path

import grpc
import pytest

from hiyelx.components import Arm, ArmJointCommand, ArmState
from hiyelx.config import ResourceDefinition, RuntimeConfig
from hiyelx.design.hub_twins import write_lerobot_so101_twin
from hiyelx.drivers.camera import FakeCameraTransport, OpenCvCamera, OpenCvCameraSettings
from hiyelx.kinematics import HIYELXSolver, KinematicChain
from hiyelx.models import ModelRegistry
from hiyelx.policy import PolicyShield, PolicyShieldConfig
from hiyelx.resources import ResourceIdentity
from hiyelx.rpc import RuntimeGrpcServer
from hiyelx.rpc.generated import motor_pb2, motor_pb2_grpc, runtime_pb2, runtime_pb2_grpc
from hiyelx.runtime import CommandArbitrator, RuntimeManager
from hiyelx.simulation import SimulatedMotor


class _InMemoryTestArm(Arm):
    """Deterministic software-only HAL v2 Arm for gRPC/MCP tests."""

    def __init__(self, identity: ResourceIdentity, initial_pose: dict[str, float]) -> None:
        super().__init__(identity, joint_names=tuple(initial_pose.keys()))
        self._positions = dict(initial_pose)
        self.stopped_count = 0

    async def _on_start(self) -> None:
        return None

    async def _on_shutdown(self) -> None:
        return None

    async def _command_joints(self, command: ArmJointCommand) -> None:
        for name, val in command.positions_rad.items():
            if name in self._positions:
                self._positions[name] = val

    async def _read_joint_states(self) -> ArmState:
        return ArmState(
            joint_positions_rad=dict(self._positions),
            joint_velocities_rad_s=dict.fromkeys(self.joint_names, 0.0),
            joint_torques_nm=dict.fromkeys(self.joint_names, 0.0),
        )

    async def safe_stop(self) -> None:
        self.stopped_count += 1


def test_runtime_proto_descriptors_are_versioned() -> None:
    assert runtime_pb2.DESCRIPTOR.package == "hiyelx.v1"
    for svc in ("MachineService", "ArmService", "CameraService", "PolicyService"):
        assert svc in runtime_pb2.DESCRIPTOR.services_by_name
        assert runtime_pb2.DESCRIPTOR.services_by_name[svc].full_name == f"hiyelx.v1.{svc}"


async def test_runtime_grpc_server_machine_arm_camera_policy_and_motor(tmp_path: Path) -> None:
    design = write_lerobot_so101_twin(tmp_path / "so101")
    chain = KinematicChain.from_urdf_file(design.root_dir / design.manifest.urdf)
    solver = HIYELXSolver(chain)
    bent_pose = {
        "shoulder_pan": 0.05,
        "shoulder_lift": 0.45,
        "elbow_flex": -0.65,
        "wrist_flex": 0.25,
        "wrist_roll": 0.05,
        "gripper": 0.40,
    }

    arm = _InMemoryTestArm(ResourceIdentity("so101_arm"), bent_pose)
    cam = OpenCvCamera(
        ResourceIdentity("wrist_cam"),
        OpenCvCameraSettings(width=16, height=12, pixel_format="rgb8", fx=14.0, fy=14.0),
        FakeCameraTransport(),
    )
    motor = SimulatedMotor(ResourceIdentity("aux_motor"))

    registry = ModelRegistry()
    registry.register("test.arm", lambda _d: arm)
    registry.register("test.cam", lambda _d: cam)
    registry.register("test.motor", lambda _d: motor)
    cfg = RuntimeConfig(
        schema_version="1",
        resources=[
            ResourceDefinition(
                identity=ResourceIdentity("so101_arm"), model="test.arm", settings={}
            ),
            ResourceDefinition(
                identity=ResourceIdentity("wrist_cam"), model="test.cam", settings={}
            ),
            ResourceDefinition(
                identity=ResourceIdentity("aux_motor"), model="test.motor", settings={}
            ),
        ],
    )
    manager = RuntimeManager(cfg, registry)
    await manager.start()

    shield = PolicyShield(solver, config=PolicyShieldConfig(max_acceleration_rad_s2=60.0))
    arbitrator = CommandArbitrator(policy_shield=shield)
    server = RuntimeGrpcServer(manager, arbitrator=arbitrator, policy_shield=shield)
    await server.start_transport()

    try:
        async with grpc.aio.insecure_channel(server.target) as channel:
            machine_stub = runtime_pb2_grpc.MachineServiceStub(channel)
            arm_stub = runtime_pb2_grpc.ArmServiceStub(channel)
            cam_stub = runtime_pb2_grpc.CameraServiceStub(channel)
            policy_stub = runtime_pb2_grpc.PolicyServiceStub(channel)
            motor_stub = motor_pb2_grpc.MotorServiceStub(channel)

            # 1. Existing MotorService remains mounted & operational
            motors_resp = await motor_stub.ListMotors(motor_pb2.ListMotorsRequest())
            assert [m.identity for m in motors_resp.motors] == ["aux_motor"]

            # 2. MachineService status + lease acquire/release
            status_resp = await machine_stub.GetMachineStatus(
                runtime_pb2.GetMachineStatusRequest()
            )
            assert status_resp.runtime_state == "running"
            assert status_resp.resource_count == 3
            assert status_resp.arbitrator.estop_active is False

            lease_resp = await machine_stub.AcquireControlLease(
                runtime_pb2.AcquireControlLeaseRequest(
                    owner_id="grpc-operator",
                    source="sdk_program",
                    ttl_seconds=5.0,
                )
            )
            assert len(lease_resp.token) >= 16
            assert lease_resp.generation == 1

            # 3. ArmService: list, state, lease-gated command, & reject missing token
            arms_resp = await arm_stub.ListArms(runtime_pb2.ListArmsRequest())
            assert [a.identity for a in arms_resp.arms] == ["so101_arm"]

            with pytest.raises(grpc.aio.AioRpcError) as denied_err:
                await arm_stub.CommandArmJoints(
                    runtime_pb2.CommandArmJointsRequest(
                        identity="so101_arm",
                        joint_targets_rad={"shoulder_pan": 0.06},
                        lease_token="wrong-token",
                    )
                )
            assert denied_err.value.code() is grpc.StatusCode.PERMISSION_DENIED

            cmd_resp = await arm_stub.CommandArmJoints(
                runtime_pb2.CommandArmJointsRequest(
                    identity="so101_arm",
                    joint_targets_rad={"shoulder_pan": 0.06},
                    lease_token=lease_resp.token,
                    dt_seconds=0.02,
                )
            )
            assert cmd_resp.shield_verdict == "allow"
            assert isclose(cmd_resp.state.joint_positions_rad[0], 0.06, abs_tol=1e-5)

            stop_resp = await arm_stub.StopArm(runtime_pb2.StopArmRequest(identity="so101_arm"))
            assert stop_resp.state.identity == "so101_arm"
            assert arm.stopped_count >= 1

            # 4. CameraService: list & capture validated RGB frame with intrinsics
            cams_resp = await cam_stub.ListCameras(runtime_pb2.ListCamerasRequest())
            assert [c.identity for c in cams_resp.cameras] == ["wrist_cam"]

            frame_resp = await cam_stub.CaptureFrame(
                runtime_pb2.CaptureFrameRequest(identity="wrist_cam")
            )
            assert frame_resp.frame.width == 16
            assert frame_resp.frame.height == 12
            assert frame_resp.frame.pixel_format == "rgb8"
            assert len(frame_resp.frame.data) == 16 * 12 * 3
            assert frame_resp.frame.has_intrinsics is True
            assert isclose(frame_resp.frame.intrinsics.fx, 14.0)

            # Non-camera identity rejected cleanly
            with pytest.raises(grpc.aio.AioRpcError) as not_cam_err:
                await cam_stub.CaptureFrame(runtime_pb2.CaptureFrameRequest(identity="so101_arm"))
            assert not_cam_err.value.code() is grpc.StatusCode.FAILED_PRECONDITION

            # 5. PolicyService: nominal ALLOW and NaN attack SAFE_STOP
            ordered_q = [bent_pose[j] for j in solver.chain.joint_names]
            ok_eval = await policy_stub.EvaluatePolicyChunk(
                runtime_pb2.EvaluatePolicyChunkRequest(
                    policy_id="grpc-test",
                    dt_seconds=0.02,
                    joint_names=list(solver.chain.joint_names),
                    observed_positions_rad=ordered_q,
                    action_chunk=[
                        runtime_pb2.JointActionStep(
                            positions_rad=[ordered_q[0] + 0.005, *ordered_q[1:]]
                        )
                    ],
                )
            )
            assert ok_eval.verdict == "allow"
            assert ok_eval.passed is True

            nan_eval = await policy_stub.EvaluatePolicyChunk(
                runtime_pb2.EvaluatePolicyChunkRequest(
                    policy_id="grpc-nan",
                    dt_seconds=0.02,
                    joint_names=list(solver.chain.joint_names),
                    observed_positions_rad=ordered_q,
                    action_chunk=[
                        runtime_pb2.JointActionStep(positions_rad=[float("nan"), *ordered_q[1:]])
                    ],
                )
            )
            assert nan_eval.verdict == "safe_stop"
            assert nan_eval.passed is False
            assert any(v.code == "nan_or_inf" for v in nan_eval.violations)

            # 6. Release lease and trigger Machine SafeStop
            rel_resp = await machine_stub.ReleaseControlLease(
                runtime_pb2.ReleaseControlLeaseRequest(token=lease_resp.token)
            )
            assert rel_resp.released is True

            safe_resp = await machine_stub.SafeStopMachine(
                runtime_pb2.SafeStopMachineRequest(reason="operator grpc estop")
            )
            assert safe_resp.safe_stopped is True
            assert arbitrator.estop_active is True
    finally:
        await server.stop_transport()
        await manager.shutdown()
