"""Capability-guarded local Model Context Protocol (MCP 2024-11-05) stdio server.

Exposes HIYELX local diagnostics, machine/arm/camera inspection, PolicyShield evaluation,
and opt-in Shield-gated mutations over line-delimited JSON-RPC 2.0 with:
- 256-bit constant-time capability token verification (never logged or echoed),
- Read-only by default (``allow_mutations=False``),
- Full Shield/Arbitrator enforcement for any mutating robot command,
- Zero third-party dependencies and 100% local-first offline execution.
"""

from __future__ import annotations

import base64
import hmac
import json
import secrets
import time
from collections import deque
from collections.abc import Mapping
from dataclasses import dataclass, field
from typing import TextIO, cast

from hiyelx import __version__
from hiyelx.components import Arm, ArmJointCommand, Camera
from hiyelx.core import Component
from hiyelx.policy.contracts import PolicyActionChunk, PolicyObservation
from hiyelx.policy.shield import PolicyShield
from hiyelx.probe import probe_system
from hiyelx.resources import LifecycleState, ResourceIdentity
from hiyelx.runtime import CommandArbitrator, RuntimeManager, RuntimeManagerState

MCP_PROTOCOL_VERSION = "2024-11-05"

_MUTATING_TOOLS = frozenset({"machine_safe_stop", "arm_command_joints"})


@dataclass(frozen=True, slots=True)
class McpCapabilityPolicy:
    """Security policy governing the local ``hiyelx mcp`` server."""

    capability_token: str = field(default_factory=lambda: secrets.token_hex(32), repr=False)
    allow_mutations: bool = False
    require_capability_for_reads: bool = True
    audit_capacity: int = 256

    def __post_init__(self) -> None:
        if len(self.capability_token.strip()) < 16:
            raise ValueError("MCP capability_token must be at least 16 non-whitespace characters")
        if self.audit_capacity < 16:
            raise ValueError("audit_capacity must be >= 16")

    @property
    def token_hint(self) -> str:
        """Return a non-secret 8-char prefix suitable for audit/status logs."""
        return f"{self.capability_token[:8]}..."


@dataclass(frozen=True, slots=True)
class McpAuditEntry:
    """Sanitized audit record for one MCP tool invocation (zero secret fields)."""

    seq: int
    timestamp_monotonic_s: float
    tool_name: str
    mutating: bool
    authorized: bool
    outcome: str
    detail: str

    def to_dict(self) -> dict[str, object]:
        return {
            "authorized": self.authorized,
            "detail": self.detail,
            "mutating": self.mutating,
            "outcome": self.outcome,
            "seq": self.seq,
            "timestamp_monotonic_s": round(self.timestamp_monotonic_s, 6),
            "tool_name": self.tool_name,
        }


def _tool_definitions() -> list[dict[str, object]]:
    return [
        {
            "name": "hiyelx_probe",
            "description": "Inspect local Python, CPU/GPU, Pulse/Forge kernels, and HAL extras.",
            "annotations": {"readOnlyHint": True, "destructiveHint": False},
            "inputSchema": {
                "type": "object",
                "properties": {
                    "_capability": {"type": "string", "description": "HIYELX capability token"},
                },
                "additionalProperties": False,
            },
        },
        {
            "name": "machine_status",
            "description": "Read RuntimeManager lifecycle, owned resources, and Arbitrator status.",
            "annotations": {"readOnlyHint": True, "destructiveHint": False},
            "inputSchema": {
                "type": "object",
                "properties": {"_capability": {"type": "string"}},
                "additionalProperties": False,
            },
        },
        {
            "name": "list_arms",
            "description": "List HAL v2 Arm resources and their latest SI joint telemetry.",
            "annotations": {"readOnlyHint": True, "destructiveHint": False},
            "inputSchema": {
                "type": "object",
                "properties": {"_capability": {"type": "string"}},
                "additionalProperties": False,
            },
        },
        {
            "name": "list_cameras",
            "description": "List HAL v2 Camera resources and capture latest frame metadata.",
            "annotations": {"readOnlyHint": True, "destructiveHint": False},
            "inputSchema": {
                "type": "object",
                "properties": {
                    "_capability": {"type": "string"},
                    "include_preview": {"type": "boolean"},
                },
                "additionalProperties": False,
            },
        },
        {
            "name": "evaluate_policy_shield",
            "description": "Evaluate candidate SI joint targets against HIYELX PolicyShield.",
            "annotations": {"readOnlyHint": True, "destructiveHint": False},
            "inputSchema": {
                "type": "object",
                "required": ["joint_names", "observed_positions_rad", "target_positions_rad"],
                "properties": {
                    "_capability": {"type": "string"},
                    "joint_names": {"type": "array", "items": {"type": "string"}},
                    "observed_positions_rad": {"type": "array", "items": {"type": "number"}},
                    "observed_velocities_rad_s": {"type": "array", "items": {"type": "number"}},
                    "observed_torques_nm": {"type": "array", "items": {"type": "number"}},
                    "target_positions_rad": {"type": "array", "items": {"type": "number"}},
                    "dt_s": {"type": "number"},
                },
                "additionalProperties": False,
            },
        },
        {
            "name": "machine_safe_stop",
            "description": "Trigger reverse-DAG safe_stop and latch E-Stop (requires mutations).",
            "annotations": {"readOnlyHint": False, "destructiveHint": True},
            "inputSchema": {
                "type": "object",
                "properties": {
                    "_capability": {"type": "string"},
                    "reason": {"type": "string"},
                },
                "additionalProperties": False,
            },
        },
        {
            "name": "arm_command_joints",
            "description": "Dispatch Shield-gated SI joint targets to a HAL v2 Arm.",
            "annotations": {"readOnlyHint": False, "destructiveHint": True},
            "inputSchema": {
                "type": "object",
                "required": ["arm_id", "joint_targets_rad"],
                "properties": {
                    "_capability": {"type": "string"},
                    "arm_id": {"type": "string"},
                    "joint_targets_rad": {
                        "type": "object",
                        "additionalProperties": {"type": "number"},
                    },
                    "lease_token": {"type": "string"},
                    "dt_s": {"type": "number"},
                },
                "additionalProperties": False,
            },
        },
        {
            "name": "audit_log",
            "description": "Return sanitized MCP tool invocation audit records.",
            "annotations": {"readOnlyHint": True, "destructiveHint": False},
            "inputSchema": {
                "type": "object",
                "properties": {"_capability": {"type": "string"}},
                "additionalProperties": False,
            },
        },
    ]


class HiyelxMcpServer:
    """Local capability-guarded JSON-RPC 2.0 MCP server for HIYELX Runtime."""

    def __init__(
        self,
        *,
        runtime: RuntimeManager | None = None,
        arbitrator: CommandArbitrator | None = None,
        policy_shield: PolicyShield | None = None,
        policy: McpCapabilityPolicy | None = None,
    ) -> None:
        self._runtime = runtime
        self._arbitrator = arbitrator
        self._policy_shield = policy_shield
        self._policy = policy or McpCapabilityPolicy()
        self._audit_seq = 0
        self._audit: deque[McpAuditEntry] = deque(maxlen=self._policy.audit_capacity)

    @property
    def policy(self) -> McpCapabilityPolicy:
        return self._policy

    @property
    def audit_log(self) -> tuple[McpAuditEntry, ...]:
        return tuple(self._audit)

    def list_tools(self) -> list[dict[str, object]]:
        return _tool_definitions()

    def _record_audit(
        self,
        *,
        tool_name: str,
        mutating: bool,
        authorized: bool,
        outcome: str,
        detail: str,
    ) -> None:
        self._audit_seq += 1
        self._audit.append(
            McpAuditEntry(
                seq=self._audit_seq,
                timestamp_monotonic_s=time.monotonic(),
                tool_name=tool_name,
                mutating=mutating,
                authorized=authorized,
                outcome=outcome,
                detail=detail,
            )
        )

    def _verify_token(self, provided: object) -> bool:
        if not isinstance(provided, str) or not provided:
            return False
        return hmac.compare_digest(provided, self._policy.capability_token)

    async def handle_message(
        self,
        message: Mapping[str, object],
        *,
        session_capability_token: str | None = None,
    ) -> dict[str, object] | None:
        """Process one JSON-RPC 2.0 MCP request and return the response dict (or None)."""
        req_id = message.get("id")
        if message.get("jsonrpc") != "2.0":
            return _jsonrpc_error(req_id, -32600, "invalid JSON-RPC version; expected '2.0'")
        method = message.get("method")
        if not isinstance(method, str) or not method.strip():
            return _jsonrpc_error(req_id, -32600, "missing JSON-RPC method")

        if method == "notifications/initialized":
            return None
        if method == "ping":
            return _jsonrpc_result(req_id, {})
        if method == "initialize":
            return _jsonrpc_result(
                req_id,
                {
                    "protocolVersion": MCP_PROTOCOL_VERSION,
                    "capabilities": {"tools": {"listChanged": False}},
                    "serverInfo": {
                        "name": "hiyelx-mcp",
                        "version": __version__,
                    },
                    "hiyelx": {
                        "allow_mutations": self._policy.allow_mutations,
                        "token_hint": self._policy.token_hint,
                    },
                },
            )
        if method == "tools/list":
            return _jsonrpc_result(req_id, {"tools": self.list_tools()})
        if method == "tools/call":
            return await self._handle_tool_call(
                req_id,
                message.get("params"),
                session_capability_token=session_capability_token,
            )
        return _jsonrpc_error(req_id, -32601, f"unknown MCP method {method!r}")

    async def _handle_tool_call(
        self,
        req_id: object,
        raw_params: object,
        *,
        session_capability_token: str | None,
    ) -> dict[str, object]:
        if not isinstance(raw_params, dict):
            return _jsonrpc_error(req_id, -32602, "tools/call params must be an object")
        params = cast(dict[str, object], raw_params)
        tool_name = params.get("name")
        if not isinstance(tool_name, str) or not tool_name:
            return _jsonrpc_error(req_id, -32602, "tools/call requires string tool 'name'")

        raw_args = params.get("arguments", {})
        if not isinstance(raw_args, dict):
            return _jsonrpc_error(req_id, -32602, "tools/call arguments must be an object")
        args = dict(cast(dict[str, object], raw_args))

        # Pop secret token immediately so it can never appear in logs or downstream dicts
        provided_token = args.pop("_capability", params.get("_capability"))
        if provided_token is None and session_capability_token is not None:
            provided_token = session_capability_token

        mutating = tool_name in _MUTATING_TOOLS
        needs_token = mutating or self._policy.require_capability_for_reads
        if needs_token and not self._verify_token(provided_token):
            self._record_audit(
                tool_name=tool_name,
                mutating=mutating,
                authorized=False,
                outcome="unauthorized",
                detail="missing or invalid capability token",
            )
            return _jsonrpc_error(
                req_id,
                -32001,
                "unauthorized: valid HIYELX capability token required",
            )

        if mutating and not self._policy.allow_mutations:
            self._record_audit(
                tool_name=tool_name,
                mutating=True,
                authorized=False,
                outcome="denied_read_only",
                detail="mutating tools disabled by read-only policy",
            )
            return _jsonrpc_error(
                req_id,
                -32002,
                "forbidden: mutating MCP tools are disabled (read-only mode)",
            )

        try:
            payload = await self._dispatch_tool(tool_name, args)
        except KeyError:
            self._record_audit(
                tool_name=tool_name,
                mutating=mutating,
                authorized=True,
                outcome="unknown_tool",
                detail=f"unknown tool {tool_name!r}",
            )
            return _jsonrpc_error(req_id, -32601, f"unknown MCP tool {tool_name!r}")
        except Exception as exc:
            self._record_audit(
                tool_name=tool_name,
                mutating=mutating,
                authorized=True,
                outcome="error",
                detail=str(exc),
            )
            return _jsonrpc_result(
                req_id,
                {
                    "content": [
                        {
                            "type": "text",
                            "text": json.dumps({"ok": False, "error": str(exc)}, sort_keys=True),
                        }
                    ],
                    "isError": True,
                },
            )

        self._record_audit(
            tool_name=tool_name,
            mutating=mutating,
            authorized=True,
            outcome="ok",
            detail="succeeded",
        )
        return _jsonrpc_result(
            req_id,
            {
                "content": [
                    {
                        "type": "text",
                        "text": json.dumps(payload, sort_keys=True),
                    }
                ],
                "isError": False,
            },
        )

    async def _dispatch_tool(
        self,
        tool_name: str,
        args: Mapping[str, object],
    ) -> dict[str, object]:
        if tool_name == "hiyelx_probe":
            return probe_system().to_dict()

        if tool_name == "audit_log":
            return {"entries": [entry.to_dict() for entry in self._audit]}

        if tool_name == "machine_status":
            if self._runtime is None:
                return {
                    "runtime_attached": False,
                    "runtime_state": "unattached",
                    "resources": [],
                    "arbitrator": (
                        self._arbitrator.status().to_dict()
                        if self._arbitrator is not None
                        else None
                    ),
                }
            resources: list[dict[str, object]] = []
            for identity in sorted(self._runtime.startup_plan, key=str):
                res = self._runtime.get_resource(identity)
                kind = res.category.value if isinstance(res, Component) else type(res).__name__
                resources.append(
                    {
                        "identity": identity.value,
                        "kind": kind,
                        "lifecycle_state": res.state.value,
                    }
                )
            return {
                "runtime_attached": True,
                "runtime_state": self._runtime.state.value,
                "resource_count": len(resources),
                "resources": resources,
                "arbitrator": (
                    self._arbitrator.status().to_dict() if self._arbitrator is not None else None
                ),
            }

        if tool_name == "list_arms":
            if self._runtime is None:
                return {"arms": []}
            arms_out: list[dict[str, object]] = []
            for identity in sorted(self._runtime.startup_plan, key=str):
                res = self._runtime.get_resource(identity)
                if isinstance(res, Arm):
                    entry: dict[str, object] = {
                        "identity": identity.value,
                        "joint_names": list(res.joint_names),
                        "lifecycle_state": res.state.value,
                    }
                    if res.state is LifecycleState.RUNNING:
                        st = await res.read_joint_states()
                        entry["joint_positions_rad"] = [
                            st.joint_positions_rad.get(j, 0.0) for j in res.joint_names
                        ]
                        entry["joint_velocities_rad_s"] = [
                            st.joint_velocities_rad_s.get(j, 0.0) for j in res.joint_names
                        ]
                    arms_out.append(entry)
            return {"arms": arms_out}

        if tool_name == "list_cameras":
            if self._runtime is None:
                return {"cameras": []}
            include_preview = bool(args.get("include_preview", False))
            cams_out: list[dict[str, object]] = []
            for identity in sorted(self._runtime.startup_plan, key=str):
                res = self._runtime.get_resource(identity)
                if isinstance(res, Camera):
                    cam_entry: dict[str, object] = {
                        "identity": identity.value,
                        "lifecycle_state": res.state.value,
                    }
                    if res.state is LifecycleState.RUNNING:
                        frame = await res.capture_frame()
                        cam_entry.update(
                            {
                                "width": frame.width,
                                "height": frame.height,
                                "pixel_format": frame.pixel_format,
                                "frame_id": frame.frame_id,
                                "has_depth": frame.depth_data is not None,
                                "timestamp_monotonic_s": frame.timestamp_monotonic_s,
                            }
                        )
                        if include_preview:
                            cam_entry["data_b64"] = base64.b64encode(frame.data[:4096]).decode(
                                "ascii"
                            )
                    cams_out.append(cam_entry)
            return {"cameras": cams_out}

        if tool_name == "evaluate_policy_shield":
            if self._policy_shield is None:
                raise RuntimeError("no PolicyShield is attached to this MCP server")
            jnames = _parse_str_tuple(args.get("joint_names"), "joint_names")
            obs_pos = _parse_float_tuple(
                args.get("observed_positions_rad"), "observed_positions_rad"
            )
            target_tuple = _parse_float_tuple(
                args.get("target_positions_rad"), "target_positions_rad"
            )
            obs_vel = (
                _parse_float_tuple(args.get("observed_velocities_rad_s"), "observed_velocities")
                if "observed_velocities_rad_s" in args
                else tuple(0.0 for _ in jnames)
            )
            obs_trq = (
                _parse_float_tuple(args.get("observed_torques_nm"), "observed_torques_nm")
                if "observed_torques_nm" in args
                else tuple(0.0 for _ in jnames)
            )
            raw_dt = args.get("dt_s", 0.02)
            dt_s = float(raw_dt) if isinstance(raw_dt, (int, float)) else 0.02
            obs = PolicyObservation(
                timestamp_s=time.monotonic(),
                joint_names=jnames,
                joint_positions_rad=obs_pos,
                joint_velocities_rad_s=obs_vel,
                joint_torques_nm=obs_trq,
            )
            chunk = PolicyActionChunk(
                joint_names=jnames,
                actions_rad=(target_tuple,),
                dt_s=dt_s,
                policy_id="mcp-probe",
            )
            return self._policy_shield.evaluate(chunk, obs).to_dict()

        if tool_name == "machine_safe_stop":
            reason_obj = args.get("reason", "mcp safe_stop requested")
            reason = str(reason_obj) if isinstance(reason_obj, str) else "mcp safe_stop requested"
            if self._arbitrator is not None:
                await self._arbitrator.trigger_estop(reason)
            if self._runtime is not None and self._runtime.state is RuntimeManagerState.RUNNING:
                await self._runtime.safe_stop()
            return {
                "safe_stopped": True,
                "reason": reason,
                "runtime_state": (
                    self._runtime.state.value if self._runtime is not None else "unattached"
                ),
            }

        if tool_name == "arm_command_joints":
            if self._runtime is None or self._runtime.state is not RuntimeManagerState.RUNNING:
                raise RuntimeError("runtime is not running")
            arm_id_obj = args.get("arm_id")
            if not isinstance(arm_id_obj, str) or not arm_id_obj.strip():
                raise ValueError("arm_id must be a non-blank string")
            raw_targets = args.get("joint_targets_rad")
            if not isinstance(raw_targets, dict) or not raw_targets:
                raise ValueError("joint_targets_rad must be a non-empty object")
            targets: dict[str, float] = {}
            for k, v in cast(dict[object, object], raw_targets).items():
                if not isinstance(k, str) or isinstance(v, bool) or not isinstance(v, (int, float)):
                    raise ValueError("joint_targets_rad entries must map joint names to floats")
                targets[k] = float(v)
            res = self._runtime.get_resource(ResourceIdentity(arm_id_obj))
            if not isinstance(res, Arm):
                raise RuntimeError(f"resource {arm_id_obj!r} is not an Arm")

            verdict = "allow"
            if self._arbitrator is not None:
                lease_tok = args.get("lease_token")
                if not isinstance(lease_tok, str) or not lease_tok:
                    raise RuntimeError("lease_token is required when CommandArbitrator is active")
                arm_state = await res.read_joint_states()
                arm_jnames = res.joint_names
                obs = PolicyObservation(
                    timestamp_s=time.monotonic(),
                    joint_names=arm_jnames,
                    joint_positions_rad=tuple(
                        arm_state.joint_positions_rad.get(j, 0.0) for j in arm_jnames
                    ),
                    joint_velocities_rad_s=tuple(
                        arm_state.joint_velocities_rad_s.get(j, 0.0) for j in arm_jnames
                    ),
                    joint_torques_nm=tuple(
                        arm_state.joint_torques_nm.get(j, 0.0) for j in arm_jnames
                    ),
                )
                raw_dt = args.get("dt_s", 0.02)
                dt_s = float(raw_dt) if isinstance(raw_dt, (int, float)) else 0.02

                async def _apply_safe(safe_targets: Mapping[str, float]) -> None:
                    await res.command_joints(ArmJointCommand.positions(safe_targets))

                result = await self._arbitrator.dispatch_joint_targets(
                    lease_tok,
                    targets,
                    dispatch_callback=_apply_safe,
                    observation=obs,
                    dt_s=dt_s,
                )
                verdict = result.verdict
            else:
                await res.command_joints(ArmJointCommand.positions(targets))

            new_state = await res.read_joint_states()
            return {
                "arm_id": arm_id_obj,
                "shield_verdict": verdict,
                "joint_names": list(res.joint_names),
                "joint_positions_rad": [
                    new_state.joint_positions_rad.get(j, 0.0) for j in res.joint_names
                ],
            }

        raise KeyError(tool_name)

    async def serve_text_streams(
        self,
        stdin: TextIO,
        stdout: TextIO,
        *,
        session_capability_token: str | None = None,
    ) -> int:
        """Serve line-delimited JSON-RPC 2.0 messages until EOF; return handled count."""
        handled = 0
        for raw_line in stdin:
            line = raw_line.strip()
            if not line:
                continue
            try:
                parsed: object = json.loads(line)
            except json.JSONDecodeError:
                reply: dict[str, object] | None = _jsonrpc_error(None, -32700, "parse error")
            else:
                if not isinstance(parsed, dict):
                    reply = _jsonrpc_error(None, -32600, "JSON-RPC payload must be an object")
                else:
                    reply = await self.handle_message(
                        cast(dict[str, object], parsed),
                        session_capability_token=session_capability_token,
                    )
            handled += 1
            if reply is not None:
                stdout.write(json.dumps(reply, separators=(",", ":"), sort_keys=True) + "\n")
                stdout.flush()
        return handled


def _jsonrpc_result(req_id: object, result: dict[str, object]) -> dict[str, object]:
    return {"jsonrpc": "2.0", "id": req_id, "result": result}


def _jsonrpc_error(req_id: object, code: int, message: str) -> dict[str, object]:
    return {"jsonrpc": "2.0", "id": req_id, "error": {"code": code, "message": message}}


def _parse_str_tuple(raw: object, field_name: str) -> tuple[str, ...]:
    if not isinstance(raw, list) or not raw:
        raise ValueError(f"{field_name} must be a non-empty list of strings")
    items = cast(list[object], raw)
    out: list[str] = []
    for elem in items:
        if not isinstance(elem, str) or not elem.strip():
            raise ValueError(f"{field_name} elements must be non-blank strings")
        out.append(elem)
    return tuple(out)


def _parse_float_tuple(raw: object, field_name: str) -> tuple[float, ...]:
    if not isinstance(raw, list) or not raw:
        raise ValueError(f"{field_name} must be a non-empty list of numbers")
    items = cast(list[object], raw)
    out: list[float] = []
    for elem in items:
        if isinstance(elem, bool) or not isinstance(elem, (int, float)):
            raise ValueError(f"{field_name} elements must be numbers")
        out.append(float(elem))
    return tuple(out)
