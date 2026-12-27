"""Tests for ADR 0011 Phase A: local-first bidirectional Studio <-> IDE project folder sync."""

from __future__ import annotations

import asyncio
import json
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any, cast
from urllib.parse import urlparse

import pytest

from hiyelx.studio.host import CAPABILITY_HEADER, StudioHost
from hiyelx.studio.project_sync import MAX_PROJECT_FILE_BYTES

VALID_ROBOT_YAML = """schema_version: "2"
physics_engine: kinematic
robot:
  id: uyas
  name: Uyaş
  version: "2.0.0"
  design_ref: community/hiyelx/discobolus-a6@1.0.0
runtime:
  tick_rate_hz: 50
  log_level: INFO
  history_retention_days: 14
components:
  - id: arm-1
    category: actuator
    model: sim.arm
    depends_on: []
    frame:
      parent: world
      translation: { x: 0, y: 0, z: 0 }
      orientation: { type: ov_degrees, value: { x: 0, y: 0, z: 1, th: 0 } }
    settings:
      arm-model: discobolus-a6
"""

VALID_ENV_YAML = """schema_version: "2"
kind: hiyelx.working_environment
drop_zone_m: [-0.22, 0.14, 0.0]
zones:
  - id: zone-place
    name: Green Place Zone
    kind: place
    shape: rect
    position_m: [-0.22, 0.14, 0.0]
    size_xyz_m: [0.16, 0.16, 0.014]
    yaw_deg: 0
    color: "#10b981"
    color_name: green
conveyors: []
workpieces:
  - id: blue-cube
    name: Blue Cube
    shape: cube
    position_m: [0.24, -0.12, 0.044]
    size_m: 0.044
    mass_kg: 0.25
    color: "#2563eb"
    color_name: blue
obstacles: []
"""


def _create_asset_root(tmp_path: Path) -> Path:
    root = tmp_path / "assets"
    root.mkdir()
    root.chmod(0o700)
    (root / "index.html").write_text("<html></html>", encoding="utf-8")
    (root / "index.html").chmod(0o600)
    return root


def _extract_token(launch_url: str) -> str:
    parsed = urlparse(launch_url)
    return parsed.fragment.split("capability=", 1)[1]


def _http_json(
    url: str,
    *,
    token: str,
    method: str = "GET",
    payload: dict[str, object] | None = None,
    origin: str | None = None,
) -> tuple[int, dict[str, Any], dict[str, str]]:
    headers: dict[str, str] = {CAPABILITY_HEADER: token}
    if origin is not None:
        headers["Origin"] = origin
    data: bytes | None = None
    if payload is not None:
        headers["Content-Type"] = "application/json"
        data = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req) as resp:
            body = json.loads(resp.read().decode("utf-8"))
            resp_headers = {k.lower(): v for k, v in resp.headers.items()}
            return resp.status, cast(dict[str, Any], body), resp_headers
    except urllib.error.HTTPError as err:
        body = json.loads(err.read().decode("utf-8"))
        resp_headers = {k.lower(): v for k, v in err.headers.items()}
        return err.code, cast(dict[str, Any], body), resp_headers


@pytest.mark.asyncio
async def test_project_sync_disabled_by_default_preserves_readonly_host(tmp_path: Path) -> None:
    asset_root = _create_asset_root(tmp_path)
    async with StudioHost(asset_root) as host:
        token = _extract_token(host.launch_url)
        status, doc, _ = await asyncio.to_thread(
            _http_json,
            f"{host.origin}/api/v1/project/files",
            token=token,
        )
        assert status == 200
        assert doc["enabled"] is False
        assert doc["project_dir_name"] is None
        assert doc["files"] == {}

        w_status, w_doc, _ = await asyncio.to_thread(
            _http_json,
            f"{host.origin}/api/v1/project/files",
            token=token,
            method="POST",
            payload={"action": "write", "filename": "robot.yaml", "content": VALID_ROBOT_YAML},
        )
        assert w_status == 403
        assert w_doc["error"]["code"] == "project_sync_disabled"


@pytest.mark.asyncio
async def test_project_sync_bidirectional_roundtrip_concurrency_and_security(
    tmp_path: Path,
) -> None:
    asset_root = _create_asset_root(tmp_path)
    project_dir = tmp_path / "uyas-app"
    project_dir.mkdir()

    async with StudioHost(
        asset_root,
        project_dir=project_dir,
        allowed_origins=("https://hiyelx.vercel.app",),
    ) as host:
        token = _extract_token(host.launch_url)
        endpoint = f"{host.origin}/api/v1/project/files"

        # Unauthenticated request fails closed (403).
        unauth_status, _, _ = await asyncio.to_thread(
            _http_json,
            endpoint,
            token="x" * 43,
        )
        assert unauth_status == 403

        # Fresh project folder reports basename only (never full OS path) and missing configs.
        status, doc, headers = await asyncio.to_thread(
            _http_json,
            endpoint,
            token=token,
            origin="https://hiyelx.vercel.app",
        )
        assert status == 200
        assert headers.get("access-control-allow-origin") == "https://hiyelx.vercel.app"
        assert doc["enabled"] is True
        assert doc["project_dir_name"] == "uyas-app"
        assert str(tmp_path) not in json.dumps(doc)
        assert doc["files"]["robot.yaml"]["exists"] is False
        assert doc["files"]["environment.yaml"]["exists"] is False

        # Studio -> IDE atomic writes validate YAML schema and persist cleanly.
        w_status, w_doc, _ = await asyncio.to_thread(
            _http_json,
            endpoint,
            token=token,
            method="POST",
            payload={
                "action": "write",
                "filename": "robot.yaml",
                "content": VALID_ROBOT_YAML,
                "expected_sha256": None,
                "overwrite": True,
            },
        )
        assert w_status == 200
        robot_sha = w_doc["written_file"]["sha256"]
        assert (project_dir / "robot.yaml").read_text(encoding="utf-8") == VALID_ROBOT_YAML
        assert w_doc["files"]["robot.yaml"]["valid"] is True
        assert w_doc["files"]["robot.yaml"]["sha256"] == robot_sha

        env_status, env_doc, _ = await asyncio.to_thread(
            _http_json,
            endpoint,
            token=token,
            method="POST",
            payload={
                "action": "write",
                "filename": "environment.yaml",
                "content": VALID_ENV_YAML,
                "expected_sha256": None,
                "overwrite": True,
            },
        )
        assert env_status == 200
        assert env_doc["files"]["environment.yaml"]["valid"] is True

        # IDE edits robot.yaml directly -> Studio detects new sha256 & optimistic write gets 409.
        ide_edited = VALID_ROBOT_YAML.replace("name: Uyaş", "name: Uyaş IDE")
        (project_dir / "robot.yaml").write_text(ide_edited, encoding="utf-8")

        stale_status, stale_doc, _ = await asyncio.to_thread(
            _http_json,
            endpoint,
            token=token,
            method="POST",
            payload={
                "action": "write",
                "filename": "robot.yaml",
                "content": VALID_ROBOT_YAML,
                "expected_sha256": robot_sha,
                "overwrite": True,
            },
        )
        assert stale_status == 409
        assert stale_doc["error"]["code"] == "conflict"
        # IDE edit must remain untouched on disk!
        assert (project_dir / "robot.yaml").read_text(encoding="utf-8") == ide_edited

        # Starter script direct save protects existing files unless overwrite=True.
        py_status, _, _ = await asyncio.to_thread(
            _http_json,
            endpoint,
            token=token,
            method="POST",
            payload={
                "action": "write",
                "filename": "pick_and_place.py",
                "content": "print('v1')\n",
                "overwrite": False,
            },
        )
        assert py_status == 200
        assert (project_dir / "pick_and_place.py").read_text(encoding="utf-8") == "print('v1')\n"

        dup_status, dup_doc, _ = await asyncio.to_thread(
            _http_json,
            endpoint,
            token=token,
            method="POST",
            payload={
                "action": "write",
                "filename": "pick_and_place.py",
                "content": "print('v2')\n",
                "overwrite": False,
            },
        )
        assert dup_status == 409
        assert dup_doc["error"]["code"] == "file_exists"

        ov_status, _, _ = await asyncio.to_thread(
            _http_json,
            endpoint,
            token=token,
            method="POST",
            payload={
                "action": "write",
                "filename": "pick_and_place.py",
                "content": "print('v2')\n",
                "overwrite": True,
            },
        )
        assert ov_status == 200
        assert (project_dir / "pick_and_place.py").read_text(encoding="utf-8") == "print('v2')\n"

        # Fail-closed rejections: invalid YAML, secret/traversal paths, oversized files, symlinks.
        bad_yaml_status, _, _ = await asyncio.to_thread(
            _http_json,
            endpoint,
            token=token,
            method="POST",
            payload={
                "action": "write",
                "filename": "robot.yaml",
                "content": "schema_version: '999'\nnot_valid: true\n",
                "overwrite": True,
            },
        )
        assert bad_yaml_status == 400

        for forbidden in ("api-key.json", ".env", "../escape.yaml", "sub/robot.yaml", "run.sh"):
            f_status, _, _ = await asyncio.to_thread(
                _http_json,
                endpoint,
                token=token,
                method="POST",
                payload={
                    "action": "write",
                    "filename": forbidden,
                    "content": "x",
                    "overwrite": True,
                },
            )
            assert f_status == 400, f"expected 400 for {forbidden}"

        oversized_status, _, _ = await asyncio.to_thread(
            _http_json,
            endpoint,
            token=token,
            method="POST",
            payload={
                "action": "write",
                "filename": "pick_and_place.py",
                "content": "#" * (MAX_PROJECT_FILE_BYTES + 10),
                "overwrite": True,
            },
        )
        assert oversized_status == 413

        # Symlink target outside project_dir must never be read or overwritten.
        outside_file = tmp_path / "secret.yaml"
        outside_file.write_text(VALID_ENV_YAML, encoding="utf-8")
        (project_dir / "environment.yaml").unlink()
        (project_dir / "environment.yaml").symlink_to(outside_file)

        sym_get_status, sym_doc, _ = await asyncio.to_thread(
            _http_json,
            endpoint,
            token=token,
        )
        assert sym_get_status == 200
        assert sym_doc["files"]["environment.yaml"]["valid"] is False
        assert sym_doc["files"]["environment.yaml"]["content"] is None

        sym_write_status, _, _ = await asyncio.to_thread(
            _http_json,
            endpoint,
            token=token,
            method="POST",
            payload={
                "action": "write",
                "filename": "environment.yaml",
                "content": VALID_ENV_YAML,
                "overwrite": True,
            },
        )
        assert sym_write_status == 400
