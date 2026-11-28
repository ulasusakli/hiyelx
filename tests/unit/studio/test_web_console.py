"""Tests for serving the HIYELX Studio Web Console (/app/) from StudioHost."""

from __future__ import annotations

import asyncio
from pathlib import Path

import pytest

from hiyelx.studio.host import StudioHost, StudioHostLifecycleError
from hiyelx.studio.launcher import launch_studio, resolve_web_app_root


@pytest.mark.asyncio
async def test_studio_host_serves_web_console_and_preserves_p1_security(tmp_path: Path) -> None:
    asset_root = tmp_path / "p1-assets"
    asset_root.mkdir(mode=0o700)
    (asset_root / "index.html").write_text("<!doctype html>p1", encoding="utf-8")

    web_root = tmp_path / "web-dist"
    web_root.mkdir(mode=0o700)
    assets_dir = web_root / "assets"
    assets_dir.mkdir(mode=0o700)
    (web_root / "index.html").write_text(
        "<!doctype html><script type='module' src='./assets/app.js'></script>",
        encoding="utf-8",
    )
    (assets_dir / "app.js").write_text("console.log('hiyelx-web');", encoding="utf-8")
    (assets_dir / "app.css").write_text("body { background: #090b0f; }", encoding="utf-8")

    assert resolve_web_app_root(web_root) == web_root.resolve()
    assert resolve_web_app_root(tmp_path / "missing") is None

    host = StudioHost(asset_root, web_app_root=web_root)
    await host.start()
    try:
        assert host.web_launch_url.startswith(f"{host.origin}/app/#capability=")
        port = host.address[1]

        async def _get(target: str, method: str = "GET") -> tuple[int, dict[str, str], bytes]:
            reader, writer = await asyncio.open_connection("127.0.0.1", port)
            try:
                req = f"{method} {target} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\n\r\n"
                writer.write(req.encode("ascii"))
                await writer.drain()
                raw = await reader.read()
                head_raw, _, body = raw.partition(b"\r\n\r\n")
                lines = head_raw.decode("iso-8859-1").splitlines()
                status = int(lines[0].split()[1])
                headers: dict[str, str] = {}
                for line in lines[1:]:
                    name, _, value = line.partition(":")
                    headers[name.lower()] = value.strip()
                return status, headers, body
            finally:
                writer.close()
                await writer.wait_closed()

        # /app/ serves web console HTML with React-compatible style CSP
        status, headers, body = await _get("/app/")
        assert status == 200
        assert b"hiyelx" in body or b"app.js" in body
        assert "style-src 'self' 'unsafe-inline'" in headers["content-security-policy"]
        assert headers["x-frame-options"] == "DENY"

        # /app/assets/app.js & app.css served with exact MIME types
        status, headers, body = await _get("/app/assets/app.js")
        assert status == 200
        assert headers["content-type"] == "text/javascript; charset=utf-8"
        assert b"hiyelx-web" in body

        status, headers, body = await _get("/app/assets/app.css")
        assert status == 200
        assert headers["content-type"] == "text/css; charset=utf-8"

        # Path traversal & disallowed extension rejected (404)
        status, _, _ = await _get("/app/assets/../index.html")
        assert status == 404
        status, _, _ = await _get("/app/assets/secret.txt")
        assert status == 404

        # P1 "/" keeps strict CSP without unsafe-inline
        status, p1_headers, p1_body = await _get("/")
        assert status == 200
        assert p1_body == b"<!doctype html>p1"
        assert "unsafe-inline" not in p1_headers["content-security-policy"]
    finally:
        await host.close()


@pytest.mark.asyncio
async def test_web_launch_url_raises_when_web_app_root_not_configured(tmp_path: Path) -> None:
    asset_root = tmp_path / "p1-assets"
    asset_root.mkdir(mode=0o700)
    host = StudioHost(asset_root)
    await host.start()
    try:
        with pytest.raises(StudioHostLifecycleError):
            _ = host.web_launch_url
    finally:
        await host.close()


@pytest.mark.asyncio
async def test_launch_studio_web_opens_app_url_from_editable_checkout(tmp_path: Path) -> None:
    web_root = tmp_path / "web-dist"
    web_root.mkdir(mode=0o700)
    (web_root / "index.html").write_text("<!doctype html>hiyelx-web", encoding="utf-8")

    opened: list[str] = []
    ready: list[bool] = []

    async def _stop_now() -> None:
        return None

    await launch_studio(
        browser_opener=lambda url: (opened.append(url) or True),
        ready_callback=lambda: ready.append(True),
        shutdown_waiter=_stop_now,
        web_app_root=web_root,
    )
    assert ready == [True]
    assert len(opened) == 1
    assert opened[0].startswith("http://127.0.0.1:")
    assert "/app/#capability=" in opened[0]
