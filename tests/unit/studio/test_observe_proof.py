"""Tests for StudioHost Observe proof surfaces (PolicyShield timeline & HIL Real-to-Sim RMSE)."""

from __future__ import annotations

import asyncio
import json
from math import pi, sin
from pathlib import Path
from typing import cast

import pytest

from hiyelx.design import (
    SO101_V2_FEETECH_BUS_IDS,
    generate_so101_feetech_config,
    write_lerobot_so101_twin,
)
from hiyelx.simulation import (
    ControllerConfig,
    HIYELXForgeBackend,
    is_mujoco_available,
    record_trace_from_backend,
)
from hiyelx.studio.host import CAPABILITY_HEADER, StudioHost


def _minimal_assets(tmp_path: Path) -> Path:
    root = tmp_path / "assets"
    root.mkdir(parents=True, exist_ok=True)
    for name in (
        "index.html",
        "studio.css",
        "fixtures.js",
        "app.js",
        "host-client.js",
        "live.html",
        "live-app.js",
    ):
        (root / name).write_text("ok", encoding="utf-8")
    return root


async def _http_call(
    host: StudioHost,
    method: str,
    target: str,
    *,
    token: str | None = None,
    payload: dict[str, object] | None = None,
) -> tuple[int, dict[str, object]]:
    body_bytes = json.dumps(payload).encode("utf-8") if payload is not None else b""
    ip, port = host.address
    reader, writer = await asyncio.open_connection(ip, port)
    try:
        headers = [
            f"{method} {target} HTTP/1.1",
            f"Host: {ip}:{port}",
            "Connection: close",
        ]
        if token is not None:
            headers.append(f"{CAPABILITY_HEADER}: {token}")
        if body_bytes:
            headers.append("Content-Type: application/json")
            headers.append(f"Content-Length: {len(body_bytes)}")
        raw_req = ("\r\n".join(headers) + "\r\n\r\n").encode("ascii") + body_bytes
        writer.write(raw_req)
        await writer.drain()
        raw_resp = await reader.read()
    finally:
        writer.close()
        await writer.wait_closed()

    head_bytes, _, resp_body = raw_resp.partition(b"\r\n\r\n")
    status_line = head_bytes.split(b"\r\n", 1)[0].decode("ascii")
    status_code = int(status_line.split(" ")[1])
    doc = cast(dict[str, object], json.loads(resp_body.decode("utf-8"))) if resp_body else {}
    return (status_code, doc)


def _sample_hil_report_dict() -> dict[str, object]:
    return {
        "dt_s": 0.02,
        "joints": [
            {
                "estimated_lag_ms": 4.0,
                "joint_name": "shoulder_pan",
                "max_abs_error_deg": 1.25,
                "max_abs_error_rad": 0.021817,
                "position_rmse_deg": 0.62,
                "position_rmse_rad": 0.010821,
                "torque_rmse_nm": 0.04,
                "velocity_rmse_rad_s": 0.08,
            },
            {
                "estimated_lag_ms": 6.0,
                "joint_name": "elbow_flex",
                "max_abs_error_deg": 1.80,
                "max_abs_error_rad": 0.031416,
                "position_rmse_deg": 0.91,
                "position_rmse_rad": 0.015882,
                "torque_rmse_nm": 0.05,
                "velocity_rmse_rad_s": 0.11,
            },
        ],
        "max_rmse_deg_threshold": 5.0,
        "mean_estimated_lag_ms": 5.0,
        "mean_torque_rmse_nm": 0.045,
        "mean_velocity_rmse_rad_s": 0.095,
        "overall_position_rmse_deg": 0.78,
        "overall_position_rmse_rad": 0.013614,
        "passed": True,
        "profile_name": "so-101-sts3215-sysid",
        "provenance_source": "sysid_measured",
        "robot_id": "so-101-bench",
        "safety_disclaimer": "Engineering dynamics fidelity baseline; not certified safety.",
        "sample_count": 25,
        "trace_source_kind": "physical_bench",
        "worst_joint": "elbow_flex",
        "worst_joint_rmse_deg": 0.91,
    }


async def test_observe_proof_records_live_shield_verdicts_and_hil_reports(tmp_path: Path) -> None:
    """StudioHost records real PolicyShield verdicts and HIL reports with zero fake data."""
    reports_dir = tmp_path / "hil_reports"
    reports_dir.mkdir()
    # Invalid JSON file should be silently ignored without crashing startup
    (reports_dir / "broken.json").write_text("{not-json", encoding="utf-8")

    host = StudioHost(_minimal_assets(tmp_path), hil_reports_dir=reports_dir)
    await host.start()
    try:
        token = host.launch_url.split("#capability=", 1)[1]

        # Capability protection enforced fail-closed
        unauth_status, _ = await _http_call(host, "GET", "/api/v1/observe/proof")
        assert unauth_status == 403

        # Starts empty with zero synthetic/fake data
        status, initial = await _http_call(host, "GET", "/api/v1/observe/proof", token=token)
        assert status == 200
        assert initial["hil_reports"] == []
        tl = cast(dict[str, object], initial["shield_timeline"])
        summary = cast(dict[str, object], tl["summary"])
        assert summary["total_evaluations"] == 0
        assert tl["events"] == []

        # Run two real PolicyShield evaluations (nominal allow + nan_attack safe_stop)
        s1, _ = await _http_call(
            host,
            "POST",
            "/api/v1/policy/shield",
            token=token,
            payload={"mode": "probe", "scenario": "nominal", "template": "6-dof-arm"},
        )
        assert s1 == 200
        s2, _ = await _http_call(
            host,
            "POST",
            "/api/v1/policy/shield",
            token=token,
            payload={"mode": "probe", "scenario": "nan_attack", "template": "6-dof-arm"},
        )
        assert s2 == 200

        # Ingest one validated HIL report and reject a malformed one
        bad_status, _ = await _http_call(
            host,
            "POST",
            "/api/v1/observe/hil-compare",
            token=token,
            payload={"mode": "ingest", "report": {"robot_id": "bad"}},
        )
        assert bad_status == 400

        ing_status, ing_doc = await _http_call(
            host,
            "POST",
            "/api/v1/observe/hil-compare",
            token=token,
            payload={"mode": "ingest", "report": _sample_hil_report_dict()},
        )
        assert ing_status == 200
        assert cast(dict[str, object], ing_doc["report"])["robot_id"] == "so-101-bench"

        # Verify GET /api/v1/observe/proof reflects both live Shield verdicts and HIL report
        _, updated = await _http_call(host, "GET", "/api/v1/observe/proof", token=token)
        tl_after = cast(dict[str, object], updated["shield_timeline"])
        sum_after = cast(dict[str, object], tl_after["summary"])
        events_after = cast(list[dict[str, object]], tl_after["events"])
        assert sum_after["total_evaluations"] == 2
        assert sum_after["allow_count"] == 1
        assert sum_after["safe_stop_count"] == 1
        assert len(events_after) == 2
        assert events_after[0]["verdict"] == "safe_stop"
        assert events_after[1]["verdict"] == "allow"

        reports_after = cast(list[dict[str, object]], updated["hil_reports"])
        assert len(reports_after) == 1
        assert reports_after[0]["provenance_source"] == "sysid_measured"
    finally:
        await host.close()


@pytest.mark.skipif(not is_mujoco_available(), reason="hiyelx[mujoco] optional extra required")
async def test_observe_hil_compare_live_forge_replay_endpoint(tmp_path: Path) -> None:
    """POST /api/v1/observe/hil-compare mode='compare' executes real 500 Hz Forge comparison."""
    design = write_lerobot_so101_twin(tmp_path / "so101")
    cfg = generate_so101_feetech_config(design, backend="sim")
    joints = tuple(SO101_V2_FEETECH_BUS_IDS.keys())
    frames = [
        {
            "shoulder_pan": 0.18 * sin(2.0 * pi * (i / 11.0)),
            "shoulder_lift": 0.05 * sin(pi * (i / 11.0)),
            "elbow_flex": -0.05 * sin(pi * (i / 11.0)),
            "wrist_flex": 0.0,
            "wrist_roll": 0.0,
            "gripper": 0.0,
        }
        for i in range(12)
    ]
    forge = HIYELXForgeBackend(
        cfg,
        design=design,
        physics_profile=design.physics_profile,
        controller=ControllerConfig(architecture="pid_ff"),
    )
    trace = record_trace_from_backend(forge, joints, frames, dt_s=0.02, robot_id="so-101-live")

    host = StudioHost(_minimal_assets(tmp_path))
    await host.start()
    try:
        token = host.launch_url.split("#capability=", 1)[1]
        status, doc = await _http_call(
            host,
            "POST",
            "/api/v1/observe/hil-compare",
            token=token,
            payload={
                "design": "so-101",
                "max_rmse_deg": 1.0,
                "mode": "compare",
                "trace": trace.to_dict(),
            },
        )
        assert status == 200
        report = cast(dict[str, object], doc["report"])
        assert report["passed"] is True
        assert float(cast(float, report["overall_position_rmse_deg"])) < 0.1
    finally:
        await host.close()
