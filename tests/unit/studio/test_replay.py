"""Tests for read-only history.sqlite3 Replay API and StudioHost replay endpoints."""

from __future__ import annotations

import asyncio
import json
import uuid
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest

from hiyelx.resources import HealthStatus, LifecycleState, ResourceIdentity
from hiyelx.runtime.events import (
    RuntimeEvent,
    RuntimeEventOperation,
    RuntimeEventOutcome,
)
from hiyelx.runtime.history import (
    RunResult,
    StopReason,
    open_writer,
)
from hiyelx.studio.application import (
    StudioApplicationError,
    StudioErrorCode,
    get_run_replay,
    list_history_runs,
)
from hiyelx.studio.host import CAPABILITY_HEADER, StudioHost
from hiyelx.studio.replay import (
    REPLAY_SCHEMA_VERSION,
    list_replay_runs,
    load_replay_timeline,
)


def _seed_history_store(root: Path) -> str:
    """Create a realistic local history.sqlite3 run with nominal + fault/safe-stop events."""
    base_time = datetime(2026, 11, 26, 12, 0, 0, tzinfo=UTC)
    ticks = iter(
        [
            base_time,
            base_time + timedelta(milliseconds=10),
            base_time + timedelta(milliseconds=45),
            base_time + timedelta(milliseconds=180),
            base_time + timedelta(milliseconds=310),
            base_time + timedelta(milliseconds=420),
            base_time + timedelta(milliseconds=500),
        ]
    )
    run_uuid = uuid.UUID("11111111-2222-4333-8444-555555555555")
    with open_writer(
        root=root,
        run_id_factory=lambda: run_uuid,
        clock=lambda: next(ticks),
    ) as store:
        run = store.create_run(
            session_id="arm-sim",
            config_fingerprint="a" * 64,
            package_version="0.2.0a1",
        )
        events = (
            RuntimeEvent(
                sequence=0,
                operation=RuntimeEventOperation.RUNTIME_START,
                outcome=RuntimeEventOutcome.REQUESTED,
                summary="runtime start requested",
            ),
            RuntimeEvent(
                sequence=1,
                operation=RuntimeEventOperation.RESOURCE_START,
                outcome=RuntimeEventOutcome.SUCCEEDED,
                summary="resource start succeeded",
                identity=ResourceIdentity("shoulder_servo"),
                lifecycle_state=LifecycleState.RUNNING,
                health_status=HealthStatus.HEALTHY,
            ),
            RuntimeEvent(
                sequence=2,
                operation=RuntimeEventOperation.RUNTIME_RUNNING,
                outcome=RuntimeEventOutcome.SUCCEEDED,
                summary="runtime running",
            ),
            RuntimeEvent(
                sequence=3,
                operation=RuntimeEventOperation.SAFE_STOP,
                outcome=RuntimeEventOutcome.FAILED,
                summary="motor safe-stop failed",
                identity=ResourceIdentity("shoulder_servo"),
                lifecycle_state=LifecycleState.FAILED,
                health_status=HealthStatus.DEGRADED,
            ),
            RuntimeEvent(
                sequence=4,
                operation=RuntimeEventOperation.RUNTIME_STOPPED,
                outcome=RuntimeEventOutcome.SUCCEEDED,
                summary="runtime stopped",
            ),
        )
        watermark = store.persist_events(run.run_id, events)
        store.finalize_run(
            run.run_id,
            result=RunResult.RUNTIME_FAILED,
            stop_reason=StopReason.RUNTIME_FAILURE,
            event_high_water_mark=watermark,
        )
        return run.run_id


def test_list_and_load_replay_timeline_reconstructs_state_and_faults(tmp_path: Path) -> None:
    history_root = tmp_path / "runtime-history"
    assert list_replay_runs(root=history_root) == ()

    run_id = _seed_history_store(history_root)
    runs = list_replay_runs(root=history_root)
    assert len(runs) == 1
    assert runs[0].run_id == run_id
    assert runs[0].session_id == "arm-sim"
    assert runs[0].event_count == 5
    assert runs[0].result == "runtime_failed"
    assert runs[0].duration_ms == pytest.approx(500.0)

    timeline = load_replay_timeline(run_id, root=history_root)
    assert timeline.schema_version == REPLAY_SCHEMA_VERSION
    assert timeline.fault_count == 1
    assert len(timeline.frames) == 5

    # Frame 1 brings shoulder_servo RUNNING + HEALTHY
    assert timeline.frames[1].offset_ms == pytest.approx(45.0)
    assert len(timeline.frames[1].active_resources) == 1
    assert timeline.frames[1].active_resources[0].identity == "shoulder_servo"
    assert timeline.frames[1].active_resources[0].lifecycle_state == "running"
    assert timeline.frames[1].fault_code is None

    # Frame 3 records safe-stop failure and transitions shoulder_servo to FAILED/DEGRADED
    assert timeline.frames[3].fault_code == "SAFE_STOP_FAILED"
    assert timeline.frames[3].active_resources[0].lifecycle_state == "failed"
    assert timeline.frames[3].active_resources[0].health_status == "degraded"


@pytest.mark.asyncio
async def test_application_replay_sanitizes_missing_and_invalid_run_ids(tmp_path: Path) -> None:
    history_root = tmp_path / "empty-history"
    assert await list_history_runs(history_root=history_root) == ()

    with pytest.raises(StudioApplicationError) as bad_id:
        await get_run_replay("not-a-uuid", history_root=history_root)
    assert bad_id.value.code is StudioErrorCode.INVALID_REQUEST

    with pytest.raises(StudioApplicationError) as missing:
        await get_run_replay(
            "00000000-0000-4000-8000-000000000000",
            history_root=history_root,
        )
    assert missing.value.code is StudioErrorCode.RUN_NOT_FOUND


@pytest.mark.asyncio
async def test_studio_host_serves_capability_gated_history_replay_routes(tmp_path: Path) -> None:
    history_root = tmp_path / "history"
    run_id = _seed_history_store(history_root)

    asset_root = tmp_path / "assets"
    asset_root.mkdir(mode=0o700)
    (asset_root / "index.html").write_text("<!doctype html>", encoding="utf-8")

    async def _runs():
        return await list_history_runs(history_root=history_root)

    async def _replay(target_run_id: str):
        return await get_run_replay(target_run_id, history_root=history_root)

    host = StudioHost(
        asset_root,
        list_history_runs_fn=_runs,
        get_run_replay_fn=_replay,
    )
    await host.start()
    try:
        token = host.launch_url.split("#capability=", 1)[1]
        port = host.address[1]

        async def _http(method: str, target: str, *, include_cap: bool = True) -> tuple[int, bytes]:
            reader, writer = await asyncio.open_connection("127.0.0.1", port)
            try:
                lines = [
                    f"{method} {target} HTTP/1.1",
                    f"Host: 127.0.0.1:{port}",
                ]
                if include_cap:
                    lines.append(f"{CAPABILITY_HEADER}: {token}")
                writer.write(("\r\n".join(lines) + "\r\n\r\n").encode("ascii"))
                await writer.drain()
                raw = await reader.read()
                head, _, body = raw.partition(b"\r\n\r\n")
                status = int(head.splitlines()[0].split()[1])
                return status, body
            finally:
                writer.close()
                await writer.wait_closed()

        # Capability required (403 without token)
        status, body = await _http("GET", "/api/v1/history/runs", include_cap=False)
        assert status == 403
        assert json.loads(body)["error"]["code"] == "request_rejected"

        # List runs
        status, body = await _http("GET", "/api/v1/history/runs")
        assert status == 200
        runs_doc = json.loads(body)
        assert runs_doc["schema_version"] == "1"
        assert len(runs_doc["runs"]) == 1
        assert runs_doc["runs"][0]["run_id"] == run_id

        # Fetch replay timeline
        status, body = await _http("GET", f"/api/v1/history/runs/{run_id}/replay")
        assert status == 200
        replay_doc = json.loads(body)
        assert replay_doc["schema_version"] == "1"
        assert replay_doc["fault_count"] == 1
        assert len(replay_doc["frames"]) == 5
        assert replay_doc["frames"][3]["fault_code"] == "SAFE_STOP_FAILED"

        # HEAD supported cleanly
        status, body = await _http("HEAD", f"/api/v1/history/runs/{run_id}/replay")
        assert status == 200
        assert body == b""

        # Malformed run_id -> 400 invalid_request
        status, body = await _http("GET", "/api/v1/history/runs/bad-id/replay")
        assert status == 400
        assert json.loads(body)["error"]["code"] == "invalid_request"

        # Unknown canonical UUID4 -> 404 run_not_found
        status, body = await _http(
            "GET",
            "/api/v1/history/runs/00000000-0000-4000-8000-000000000000/replay",
        )
        assert status == 404
        assert json.loads(body)["error"]["code"] == "run_not_found"
    finally:
        await host.close()
