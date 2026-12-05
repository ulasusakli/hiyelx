"""Tests for StudioHost ``POST /api/v1/motion/plan`` Python ``HiyelxMotionService`` bridge."""

from __future__ import annotations

import asyncio
import json
from pathlib import Path
from typing import Any, cast

import pytest

from hiyelx.motion.studio_bridge import MotionBridgeError, plan_motion_from_studio_payload
from hiyelx.project.init_templates import init_robot_project
from hiyelx.studio.host import CAPABILITY_HEADER, StudioHost


def _create_temp_assets(tmp_path: Path) -> Path:
    root = tmp_path / "studio-assets"
    root.mkdir(exist_ok=True)
    for name in (
        "index.html",
        "studio.css",
        "fixtures.js",
        "app.js",
        "host-client.js",
        "live.html",
        "live-app.js",
    ):
        (root / name).write_text("/* test asset */\n", encoding="utf-8")
    return root


async def _raw_http_exchange(
    host: StudioHost,
    *,
    method: str,
    target: str,
    body: bytes = b"",
    include_capability: bool = True,
) -> tuple[int, dict[str, Any]]:
    ip, port = host.address
    capability = host.launch_url.split("#capability=", 1)[1]
    reader, writer = await asyncio.open_connection(ip, port)
    try:
        headers = [
            f"{method} {target} HTTP/1.1",
            f"Host: {ip}:{port}",
            f"Origin: {host.origin}",
        ]
        if include_capability:
            headers.append(f"{CAPABILITY_HEADER}: {capability}")
        if body:
            headers.append("Content-Type: application/json")
            headers.append(f"Content-Length: {len(body)}")
        raw = ("\r\n".join(headers) + "\r\n\r\n").encode("ascii") + body
        writer.write(raw)
        await writer.drain()

        status_line = (await reader.readline()).decode("ascii")
        status_code = int(status_line.split(" ")[1])
        content_length = 0
        while True:
            line = (await reader.readline()).decode("iso-8859-1")
            if line in {"\r\n", ""}:
                break
            if line.lower().startswith("content-length:"):
                content_length = int(line.split(":", 1)[1].strip())
        resp_body = await reader.readexactly(content_length) if content_length > 0 else b"{}"
        return status_code, cast(dict[str, Any], json.loads(resp_body.decode("utf-8")))
    finally:
        writer.close()
        await writer.wait_closed()


def test_plan_motion_from_studio_payload_signs_toppra_sequence(tmp_path: Path) -> None:
    project = init_robot_project(
        tmp_path / "motion-arm6",
        project_name="Studio Motion 6-DOF",
        template="6-dof-arm",
        physics_engine="kinematic",
    )
    robot_yaml = project.config_path.read_text(encoding="utf-8")

    result = plan_motion_from_studio_payload(
        {
            "robot_yaml": robot_yaml,
            "profile": "toppra",
            "max_speed": 0.7,
            "seed": 77,
            "steps": [
                {
                    "name": "Home",
                    "action": "move",
                    "space": "joint",
                    "joints": {
                        "joint_1": 0.0,
                        "joint_2": 0.35,
                        "joint_3": 0.9,
                        "joint_4": 0.0,
                        "joint_5": 0.65,
                        "joint_6": 0.0,
                    },
                    "speed_scale": 0.85,
                    "dwell_s": 0.0,
                },
                {
                    "name": "Pick",
                    "action": "grasp",
                    "space": "joint",
                    "joints": {
                        "joint_1": 0.45,
                        "joint_2": 0.55,
                        "joint_3": 1.15,
                        "joint_4": 0.1,
                        "joint_5": 0.75,
                        "joint_6": 0.2,
                    },
                    "speed_scale": 0.7,
                    "dwell_s": 0.2,
                },
            ],
            "obstacles": [
                {"name": "pillar_1", "position_xyz": [-0.45, -0.35, 0.25], "radius_m": 0.06}
            ],
        }
    )

    assert result["ok"] is True
    assert result["engine"] == "hiyelx.motion.service"
    assert result["pre_flight_passed"] is True
    assert isinstance(result["plan_id"], str) and result["plan_id"].startswith(("seq-", "plan-"))
    assert isinstance(result["signature_sha256"], str) and len(result["signature_sha256"]) == 64
    diag = cast(dict[str, Any], result["diagnostics"])
    assert diag["seed"] == 77
    assert len(cast(list[Any], diag["stages"])) == 6
    assert len(cast(list[Any], diag["phase_plane"])) >= 2
    assert len(cast(list[Any], result["points"])) >= 5


def test_plan_motion_from_studio_payload_rejects_too_few_steps() -> None:
    empty_joints: dict[str, float] = {}
    with pytest.raises(MotionBridgeError):
        plan_motion_from_studio_payload(
            {
                "template": "6-dof-arm",
                "profile": "toppra",
                "steps": [{"name": "Only One", "joints": empty_joints}],
            }
        )


@pytest.mark.asyncio
async def test_studio_host_motion_plan_rpc_auth_and_execution(tmp_path: Path) -> None:
    project = init_robot_project(
        tmp_path / "host-motion",
        project_name="Host Motion Arm",
        template="4-dof-arm",
        physics_engine="kinematic",
    )
    robot_yaml = project.config_path.read_text(encoding="utf-8")

    host = StudioHost(_create_temp_assets(tmp_path))
    await host.start()
    try:
        # 1. GET on /api/v1/motion/plan returns 405 Method Not Allowed
        get_status, _ = await _raw_http_exchange(
            host,
            method="GET",
            target="/api/v1/motion/plan",
        )
        assert get_status == 405

        payload = json.dumps(
            {
                "robot_yaml": robot_yaml,
                "profile": "toppra",
                "max_speed": 0.65,
                "seed": 42,
                "steps": [
                    {
                        "name": "Home",
                        "action": "move",
                        "space": "joint",
                        "joints": {
                            "base_yaw": 0.4,
                            "shoulder_pitch": 0.7,
                            "elbow_pitch": 1.0,
                            "wrist_pitch": 0.9,
                        },
                        "speed_scale": 0.85,
                        "dwell_s": 0.0,
                    },
                    {
                        "name": "Target",
                        "action": "move",
                        "space": "joint",
                        "joints": {
                            "base_yaw": 1.1,
                            "shoulder_pitch": 0.95,
                            "elbow_pitch": 1.25,
                            "wrist_pitch": 1.1,
                        },
                        "speed_scale": 0.8,
                        "dwell_s": 0.0,
                    },
                ],
            }
        ).encode("utf-8")

        # 2. Missing capability token returns 403
        unauth_status, _ = await _raw_http_exchange(
            host,
            method="POST",
            target="/api/v1/motion/plan",
            body=payload,
            include_capability=False,
        )
        assert unauth_status == 403

        # 3. Authenticated POST runs Python HiyelxMotionService and signs snapshot
        ok_status, doc = await _raw_http_exchange(
            host,
            method="POST",
            target="/api/v1/motion/plan",
            body=payload,
        )
        assert ok_status == 200
        assert doc["ok"] is True
        assert doc["engine"] == "hiyelx.motion.service"
        assert doc["pre_flight_passed"] is True
        assert len(cast(str, doc["signature_sha256"])) == 64
        assert cast(int, doc["frame_count"]) >= 10
    finally:
        await host.close()
