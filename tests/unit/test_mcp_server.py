"""Tests for capability-guarded local ``hiyelx mcp`` JSON-RPC 2.0 stdio server."""

from __future__ import annotations

import io
import json
from math import isclose
from pathlib import Path
from typing import Any, cast

import pytest

from hiyelx import cli
from hiyelx.components import Arm, ArmJointCommand, ArmState
from hiyelx.config import ResourceDefinition, RuntimeConfig
from hiyelx.design.hub_twins import write_lerobot_so101_twin
from hiyelx.drivers.camera import FakeCameraTransport, OpenCvCamera, OpenCvCameraSettings
from hiyelx.kinematics import HIYELXSolver, KinematicChain
from hiyelx.mcp import MCP_PROTOCOL_VERSION, HiyelxMcpServer, McpCapabilityPolicy
from hiyelx.models import ModelRegistry
from hiyelx.policy import PolicyShield, PolicyShieldConfig
from hiyelx.resources import ResourceIdentity
from hiyelx.runtime import CommandArbitrator, RuntimeManager


class _FakeMcpArm(Arm):
    def __init__(self, identity: ResourceIdentity, initial: dict[str, float]) -> None:
        super().__init__(identity, joint_names=tuple(initial.keys()))
        self._pos = dict(initial)

    async def _on_start(self) -> None:
        return None

    async def _on_shutdown(self) -> None:
        return None

    async def _command_joints(self, command: ArmJointCommand) -> None:
        for k, v in command.positions_rad.items():
            if k in self._pos:
                self._pos[k] = v

    async def _read_joint_states(self) -> ArmState:
        return ArmState(
            joint_positions_rad=dict(self._pos),
            joint_velocities_rad_s=dict.fromkeys(self.joint_names, 0.0),
            joint_torques_nm=dict.fromkeys(self.joint_names, 0.0),
        )


async def test_mcp_server_capability_auth_read_only_and_shield_gated_mutations(
    tmp_path: Path,
) -> None:
    secret_token = "hiyelx_test_cap_token_9f8e7d6c5b4a3210"
    policy_ro = McpCapabilityPolicy(capability_token=secret_token, allow_mutations=False)
    assert secret_token not in repr(policy_ro)
    assert policy_ro.token_hint == "hiyelx_t..."

    with pytest.raises(ValueError, match="at least 16"):
        McpCapabilityPolicy(capability_token="too-short")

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
    arm = _FakeMcpArm(ResourceIdentity("arm_main"), bent_pose)
    cam = OpenCvCamera(
        ResourceIdentity("wrist_cam"),
        OpenCvCameraSettings(width=16, height=12, pixel_format="rgb8"),
        FakeCameraTransport(),
    )
    registry = ModelRegistry()
    registry.register("test.arm", lambda _d: arm)
    registry.register("test.cam", lambda _d: cam)
    manager = RuntimeManager(
        RuntimeConfig(
            schema_version="1",
            resources=[
                ResourceDefinition(
                    identity=ResourceIdentity("arm_main"), model="test.arm", settings={}
                ),
                ResourceDefinition(
                    identity=ResourceIdentity("wrist_cam"), model="test.cam", settings={}
                ),
            ],
        ),
        registry,
    )
    await manager.start()

    shield = PolicyShield(solver, config=PolicyShieldConfig(max_acceleration_rad_s2=60.0))
    arbitrator = CommandArbitrator(policy_shield=shield)

    try:
        # 1. Read-only server over NDJSON stdio streams
        ro_server = HiyelxMcpServer(
            runtime=manager,
            arbitrator=arbitrator,
            policy_shield=shield,
            policy=policy_ro,
        )
        ordered_q = [bent_pose[j] for j in solver.chain.joint_names]
        requests: list[dict[str, object]] = [
            {"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {}},
            {"jsonrpc": "2.0", "method": "notifications/initialized"},
            {"jsonrpc": "2.0", "id": 2, "method": "tools/list"},
            # Unauthorized read (missing token) -> -32001
            {
                "jsonrpc": "2.0",
                "id": 3,
                "method": "tools/call",
                "params": {"name": "machine_status", "arguments": {}},
            },
            # Authorized reads
            {
                "jsonrpc": "2.0",
                "id": 4,
                "method": "tools/call",
                "params": {"name": "hiyelx_probe", "arguments": {"_capability": secret_token}},
            },
            {
                "jsonrpc": "2.0",
                "id": 5,
                "method": "tools/call",
                "params": {"name": "list_arms", "arguments": {"_capability": secret_token}},
            },
            {
                "jsonrpc": "2.0",
                "id": 6,
                "method": "tools/call",
                "params": {
                    "name": "list_cameras",
                    "arguments": {"_capability": secret_token, "include_preview": True},
                },
            },
            {
                "jsonrpc": "2.0",
                "id": 7,
                "method": "tools/call",
                "params": {
                    "name": "evaluate_policy_shield",
                    "arguments": {
                        "_capability": secret_token,
                        "joint_names": list(solver.chain.joint_names),
                        "observed_positions_rad": ordered_q,
                        "target_positions_rad": [ordered_q[0] + 0.005, *ordered_q[1:]],
                    },
                },
            },
            # Mutating tool blocked in read-only mode -> -32002
            {
                "jsonrpc": "2.0",
                "id": 8,
                "method": "tools/call",
                "params": {
                    "name": "machine_safe_stop",
                    "arguments": {"_capability": secret_token, "reason": "test"},
                },
            },
        ]
        stdin = io.StringIO("\n".join(json.dumps(r) for r in requests) + "\n")
        stdout = io.StringIO()
        handled = await ro_server.serve_text_streams(stdin, stdout)
        assert handled == len(requests)

        replies = [
            cast(dict[str, Any], json.loads(line))
            for line in stdout.getvalue().splitlines()
            if line.strip()
        ]
        by_id = {r["id"]: r for r in replies}
        assert by_id[1]["result"]["protocolVersion"] == MCP_PROTOCOL_VERSION
        assert len(by_id[2]["result"]["tools"]) == 8
        assert by_id[3]["error"]["code"] == -32001
        probe_data = json.loads(by_id[4]["result"]["content"][0]["text"])
        assert "hiyelx_version" in probe_data
        arms_data = json.loads(by_id[5]["result"]["content"][0]["text"])
        assert arms_data["arms"][0]["identity"] == "arm_main"
        cams_data = json.loads(by_id[6]["result"]["content"][0]["text"])
        assert cams_data["cameras"][0]["width"] == 16
        assert "data_b64" in cams_data["cameras"][0]
        shield_data = json.loads(by_id[7]["result"]["content"][0]["text"])
        assert shield_data["verdict"] == "allow"
        assert by_id[8]["error"]["code"] == -32002

        # Secret token must NEVER leak into audit log
        audit_str = json.dumps([e.to_dict() for e in ro_server.audit_log])
        assert secret_token not in audit_str

        # 2. Server with allow_mutations=True gates mutations through CommandArbitrator + Shield
        rw_server = HiyelxMcpServer(
            runtime=manager,
            arbitrator=arbitrator,
            policy_shield=shield,
            policy=McpCapabilityPolicy(capability_token=secret_token, allow_mutations=True),
        )
        lease = await arbitrator.acquire_lease("mcp-agent", source="sdk_program", ttl_s=5.0)
        cmd_reply = await rw_server.handle_message(
            {
                "jsonrpc": "2.0",
                "id": 10,
                "method": "tools/call",
                "params": {
                    "name": "arm_command_joints",
                    "arguments": {
                        "_capability": secret_token,
                        "arm_id": "arm_main",
                        "joint_targets_rad": {"shoulder_pan": 0.06},
                        "lease_token": lease.token,
                    },
                },
            }
        )
        assert cmd_reply is not None
        cmd_result = cast(dict[str, Any], cmd_reply["result"])
        assert cmd_result["isError"] is False
        cmd_payload = json.loads(cmd_result["content"][0]["text"])
        assert cmd_payload["shield_verdict"] == "allow"
        assert isclose(cmd_payload["joint_positions_rad"][0], 0.06, abs_tol=1e-5)

        stop_reply = await rw_server.handle_message(
            {
                "jsonrpc": "2.0",
                "id": 11,
                "method": "tools/call",
                "params": {
                    "name": "machine_safe_stop",
                    "arguments": {"_capability": secret_token, "reason": "mcp estop"},
                },
            }
        )
        assert stop_reply is not None
        assert arbitrator.estop_active is True
    finally:
        await manager.shutdown()


def test_cli_mcp_print_tools_json(capsys: pytest.CaptureFixture[str]) -> None:
    assert cli.main(["mcp", "--print-tools", "--json"]) == cli.SUCCESS
    doc = json.loads(capsys.readouterr().out)
    assert doc["allow_mutations"] is False
    names = {t["name"] for t in doc["tools"]}
    expected_tools = {
        "hiyelx_probe",
        "machine_status",
        "evaluate_policy_shield",
        "machine_safe_stop",
    }
    assert expected_tools <= names
