"""Unit tests for opt-in StudioHost CORS/PNA bridge and local disk workspace snapshot store."""

from __future__ import annotations

import asyncio
import http.client
import json
import os
import stat
from pathlib import Path

import pytest

from hiyelx.studio.host import (
    CAPABILITY_HEADER,
    StudioHost,
    StudioHostConfigurationError,
)


def _make_asset_root(tmp_path: Path) -> Path:
    root = tmp_path / "assets"
    root.mkdir(mode=0o700)
    (root / "index.html").write_text("<html><body>HIYELX</body></html>", encoding="utf-8")
    return root


def _request(
    host_addr: tuple[str, int],
    method: str,
    target: str,
    *,
    headers: dict[str, str] | None = None,
    body: bytes | None = None,
) -> tuple[int, dict[str, str], bytes]:
    conn = http.client.HTTPConnection(host_addr[0], host_addr[1], timeout=3.0)
    try:
        conn.request(method, target, body=body, headers=headers or {})
        resp = conn.getresponse()
        resp_headers = {k.lower(): v for k, v in resp.getheaders()}
        return resp.status, resp_headers, resp.read()
    finally:
        conn.close()


def test_studio_host_rejects_wildcard_or_insecure_allowed_origins(tmp_path: Path) -> None:
    asset_root = _make_asset_root(tmp_path)
    for bad_origin in ("*", "http://evil.example", "https://app.hiyelx.com/path", ""):
        with pytest.raises(StudioHostConfigurationError):
            StudioHost(asset_root, allowed_origins=(bad_origin,))


@pytest.mark.asyncio
async def test_studio_host_opt_in_cors_pna_and_strict_capability_gate(tmp_path: Path) -> None:
    asset_root = _make_asset_root(tmp_path)

    # 1. Default host (no allowed_origins) strictly rejects cross-origin requests
    async with StudioHost(asset_root) as strict_host:
        token = strict_host.export_credentials()["key"]
        status, headers, _ = await asyncio.to_thread(
            _request,
            strict_host.address,
            "GET",
            "/api/v1/meta",
            headers={
                "Origin": "https://app.hiyelx.com",
                CAPABILITY_HEADER: token,
            },
        )
        assert status == 403
        assert "access-control-allow-origin" not in headers

    # 2. Opt-in allowlisted origin supports OPTIONS PNA preflight + capability-gated GET
    async with StudioHost(
        asset_root,
        allowed_origins=("https://app.hiyelx.com",),
    ) as cors_host:
        token = cors_host.export_credentials()["key"]

        pre_status, pre_headers, _ = await asyncio.to_thread(
            _request,
            cors_host.address,
            "OPTIONS",
            "/api/v1/meta",
            headers={"Origin": "https://app.hiyelx.com"},
        )
        assert pre_status == 204
        assert pre_headers["access-control-allow-origin"] == "https://app.hiyelx.com"
        assert pre_headers["access-control-allow-private-network"] == "true"
        assert CAPABILITY_HEADER in pre_headers["access-control-allow-headers"]

        # Unlisted origin stays rejected fail-closed
        evil_status, evil_headers, _ = await asyncio.to_thread(
            _request,
            cors_host.address,
            "GET",
            "/api/v1/meta",
            headers={"Origin": "https://untrusted.example", CAPABILITY_HEADER: token},
        )
        assert evil_status == 403
        assert "access-control-allow-origin" not in evil_headers

        # Allowlisted origin WITHOUT capability token STILL returns 403
        unauth_status, _, _ = await asyncio.to_thread(
            _request,
            cors_host.address,
            "GET",
            "/api/v1/meta",
            headers={"Origin": "https://app.hiyelx.com"},
        )
        assert unauth_status == 403

        # Allowlisted origin WITH valid capability token succeeds with CORS + PNA headers
        ok_status, ok_headers, ok_body = await asyncio.to_thread(
            _request,
            cors_host.address,
            "GET",
            "/api/v1/meta",
            headers={
                "Origin": "https://app.hiyelx.com",
                CAPABILITY_HEADER: token,
            },
        )
        assert ok_status == 200
        assert ok_headers["access-control-allow-origin"] == "https://app.hiyelx.com"
        assert ok_headers["access-control-allow-private-network"] == "true"
        assert ok_headers["cross-origin-resource-policy"] == "cross-origin"
        assert json.loads(ok_body.decode("utf-8"))["ready"] is True


@pytest.mark.asyncio
async def test_studio_host_disk_workspace_snapshot_persists_across_restarts(
    tmp_path: Path,
) -> None:
    asset_root = _make_asset_root(tmp_path)
    store_file = tmp_path / "studio" / "workspace.json"

    snapshot_payload = {
        "activeWorkspaceId": "ws-hiyelx-robotics",
        "machines": {
            "mach-01": {
                "id": "mach-01",
                "name": "SO-101 Bench",
                "workspaceId": "ws-hiyelx-robotics",
            }
        },
    }

    # First ephemeral host saves workspace snapshot
    async with StudioHost(asset_root, workspace_store_path=store_file) as host_a:
        token_a = host_a.export_credentials()["key"]
        empty_status, _, empty_body = await asyncio.to_thread(
            _request,
            host_a.address,
            "GET",
            "/api/v1/workspace-snapshot",
            headers={CAPABILITY_HEADER: token_a},
        )
        assert empty_status == 200
        assert json.loads(empty_body.decode("utf-8"))["exists"] is False

        save_status, _, save_body = await asyncio.to_thread(
            _request,
            host_a.address,
            "POST",
            "/api/v1/workspace-snapshot",
            headers={
                CAPABILITY_HEADER: token_a,
                "Content-Type": "application/json",
            },
            body=json.dumps(snapshot_payload).encode("utf-8"),
        )
        assert save_status == 200
        assert json.loads(save_body.decode("utf-8"))["saved"] is True
        if os.name == "posix":
            assert stat.S_IMODE(store_file.stat().st_mode) == 0o600

    # Second host on a completely different ephemeral port reads the exact saved machines back!
    async with StudioHost(asset_root, workspace_store_path=store_file) as host_b:
        token_b = host_b.export_credentials()["key"]
        load_status, _, load_body = await asyncio.to_thread(
            _request,
            host_b.address,
            "GET",
            "/api/v1/workspace-snapshot",
            headers={CAPABILITY_HEADER: token_b},
        )
        assert load_status == 200
        doc = json.loads(load_body.decode("utf-8"))
        assert doc["exists"] is True
        assert doc["snapshot"]["machines"]["mach-01"]["name"] == "SO-101 Bench"


def test_studio_web_cli_works_without_prebuilt_web_dist_and_prints_launch_url(
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
    tmp_path: Path,
) -> None:
    """GitHub installs omit built `web_dist`; `--web --allow-origin` must still start cleanly."""
    from hiyelx import cli
    from hiyelx.studio import launcher as studio_launcher

    creds_path = tmp_path / "api-key.json"
    browser_calls: list[str] = []

    async def stop_immediately() -> None:
        return None

    def fail_if_browser_opened(url: str) -> bool:
        browser_calls.append(url)
        return True

    def _missing_bundle(_app_dir: Path | None = None) -> Path | None:
        return None

    monkeypatch.setattr(cli, "resolve_web_app_root", _missing_bundle)
    monkeypatch.setattr(studio_launcher, "_wait_forever", stop_immediately)
    monkeypatch.setattr(studio_launcher, "_open_default_browser", fail_if_browser_opened)

    rc = cli.main(
        [
            "studio",
            "--web",
            "--port",
            "0",
            "--allow-origin",
            "https://hiyelx.vercel.app",
            "--write-credentials",
            str(creds_path),
        ]
    )
    captured = capsys.readouterr()
    assert rc == cli.SUCCESS, captured.err
    assert browser_calls == []
    assert "launch_url=http://127.0.0.1:" in captured.out
    assert "#capability=" in captured.out
    assert f"credentials_file={creds_path}" in captured.out
    assert "allowed_origins=https://hiyelx.vercel.app" in captured.out
    assert "studio=running" in captured.out
    assert "studio=stopped" in captured.out
    assert creds_path.is_file()
    creds_doc = json.loads(creds_path.read_text(encoding="utf-8"))
    assert creds_doc["address"].startswith("http://127.0.0.1:")
    assert len(creds_doc["key"]) == 43

    # Explicit `--app-dir` pointing to a nonexistent directory must still fail closed.
    bad_rc = cli.main(["studio", "--app-dir", str(tmp_path / "missing-web-dist")])
    bad_captured = capsys.readouterr()
    assert bad_rc == cli.FAILURE
    assert "web bundle not found" in bad_captured.err
