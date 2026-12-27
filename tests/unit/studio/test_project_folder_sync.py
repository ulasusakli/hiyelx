"""Tests for ADR 0011 Phase A: local-first bidirectional Studio <-> IDE project folder sync."""

from __future__ import annotations

import asyncio
import json
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any, cast
from urllib.parse import urlparse

import pytest

import hiyelx
from hiyelx.client import Machine
from hiyelx.studio.host import CAPABILITY_HEADER, StudioHost
from hiyelx.studio.project_sync import MAX_PROJECT_FILE_BYTES, parse_saved_poses_yaml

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


VALID_POSES_YAML = """schema_version: "1"
kind: hiyelx.saved_poses
poses:
  - slot: 2
    name: Pick Ready
    joints_deg:
      shoulder_pan: 15.0
      shoulder_lift: -30.0
      elbow_flex: 60.0
      wrist_pitch: -30.0
      wrist_roll: 0.0
      wrist_yaw: 0.0
    gripper_aperture_m: 0.055
"""

VALID_ROUTE_YAML = """schema_version: "1"
route_id: pick-demo
name: "Pick Demo"
profile: s_curve
max_speed: 0.65
target_frame: tool0
steps:
  - name: "Move Ready"
    action: move_joints
    units: deg
    gripper_aperture_m: 0.042
    values:
      joint_1: 22.5
      joint_2: -15.0
  - name: "Dwell"
    action: wait
    duration_s: 0.01
"""


async def _wait_for_project_run_done(
    origin: str,
    token: str,
    *,
    timeout_s: float = 15.0,
) -> dict[str, Any]:
    deadline = time.monotonic() + timeout_s
    while time.monotonic() < deadline:
        status, doc, _ = await asyncio.to_thread(
            _http_json,
            f"{origin}/api/v1/project/run",
            token=token,
        )
        assert status == 200
        if doc["status"] != "running":
            return doc
        await asyncio.sleep(0.05)
    raise AssertionError("Timed out waiting for project run to finish.")


@pytest.mark.asyncio
async def test_phase_b_poses_yaml_startup_seed_validation_and_sdk_persistence(
    tmp_path: Path,
) -> None:
    asset_root = _create_asset_root(tmp_path)
    project_dir = tmp_path / "cell-poses"
    project_dir.mkdir()
    (project_dir / "poses.yaml").write_text(VALID_POSES_YAML, encoding="utf-8")

    async with StudioHost(asset_root, project_dir=project_dir) as host:
        token = _extract_token(host.launch_url)

        # Startup seeded poses.yaml into StudioHost live state automatically.
        st_code, state_doc, _ = await asyncio.to_thread(
            _http_json,
            f"{host.origin}/api/v1/machine/state",
            token=token,
        )
        assert st_code == 200
        slot_names = {entry["slot"]: entry["name"] for entry in state_doc["named_poses"]}
        assert slot_names[1] == "Zero"
        assert slot_names[2] == "Pick Ready"

        # Invalid poses.yaml (duplicate slot) fails closed with HTTP 400.
        bad_poses = """schema_version: "1"
kind: hiyelx.saved_poses
poses:
  - slot: 2
    name: A
    joints_deg: { joint_1: 10.0 }
  - slot: 2
    name: B
    joints_deg: { joint_1: 20.0 }
"""
        bad_code, _, _ = await asyncio.to_thread(
            _http_json,
            f"{host.origin}/api/v1/project/files",
            token=token,
            method="POST",
            payload={
                "action": "write",
                "filename": "poses.yaml",
                "content": bad_poses,
                "overwrite": True,
            },
        )
        assert bad_code == 400

        # Python SDK adding a pose automatically persists poses.yaml on disk.
        machine = await Machine.connect(host.origin, api_key=token)
        async with machine:
            saved = await machine.poses.add("Place Drop", joints_deg={"joint_1": -40.0})
            assert saved.slot == 3

        disk_poses = parse_saved_poses_yaml(
            (project_dir / "poses.yaml").read_text(encoding="utf-8")
        )
        by_name = {entry["name"]: entry for entry in disk_poses}
        assert "Pick Ready" in by_name
        assert "Place Drop" in by_name
        assert by_name["Place Drop"]["slot"] == 3


@pytest.mark.asyncio
async def test_phase_b_routes_yaml_discovery_validation_and_live_execution(
    tmp_path: Path,
) -> None:
    asset_root = _create_asset_root(tmp_path)
    project_dir = tmp_path / "cell-routes"
    project_dir.mkdir()

    async with StudioHost(asset_root, project_dir=project_dir) as host:
        token = _extract_token(host.launch_url)
        files_url = f"{host.origin}/api/v1/project/files"
        run_url = f"{host.origin}/api/v1/project/run"

        # Traversal or invalid route YAML is rejected fail-closed.
        for bad_path in ("routes/../escape.yaml", "routes/nested/a.yaml", "routes/.hidden.yaml"):
            code, _, _ = await asyncio.to_thread(
                _http_json,
                files_url,
                token=token,
                method="POST",
                payload={"action": "write", "filename": bad_path, "content": VALID_ROUTE_YAML},
            )
            assert code == 400

        bad_route_code, _, _ = await asyncio.to_thread(
            _http_json,
            files_url,
            token=token,
            method="POST",
            payload={
                "action": "write",
                "filename": "routes/broken.yaml",
                "content": "schema_version: '1'\nsteps: []\n",
            },
        )
        assert bad_route_code == 400

        # Valid route write creates routes/ dir safely and appears in snapshot discovery.
        w_code, w_doc, _ = await asyncio.to_thread(
            _http_json,
            files_url,
            token=token,
            method="POST",
            payload={
                "action": "write",
                "filename": "routes/pick-demo.yaml",
                "content": VALID_ROUTE_YAML,
                "overwrite": True,
            },
        )
        assert w_code == 200
        assert len(w_doc["routes"]) == 1
        assert w_doc["routes"][0]["path"] == "routes/pick-demo.yaml"
        assert w_doc["routes"][0]["step_count"] == 2
        assert w_doc["routes"][0]["valid"] is True

        # Execute discovered route live against StudioHost -> updates joints & gripper!
        r_code, r_doc, _ = await asyncio.to_thread(
            _http_json,
            run_url,
            token=token,
            method="POST",
            payload={"action": "run_route", "path": "routes/pick-demo.yaml", "realtime": False},
        )
        assert r_code == 200
        assert r_doc["kind"] == "route"

        final_run = await _wait_for_project_run_done(host.origin, token)
        assert final_run["status"] == "completed"
        assert final_run["error"] is None

        _, state_doc, _ = await asyncio.to_thread(
            _http_json,
            f"{host.origin}/api/v1/machine/state",
            token=token,
        )
        assert state_doc["joint_positions_deg"]["shoulder_pan"] == pytest.approx(22.5, abs=0.2)
        assert state_doc["joint_positions_deg"]["shoulder_lift"] == pytest.approx(-15.0, abs=0.2)
        assert state_doc["gripper_apertures_m"]["gripper-1"] == pytest.approx(0.042, abs=0.002)


@pytest.mark.asyncio
async def test_phase_b_scenes_ast_discovery_never_executes_and_runs_safely_with_stop(
    tmp_path: Path,
) -> None:
    @hiyelx.scene(name="Decorator Check", description="Verify @hiyelx.scene metadata")
    async def _sample_fn(_cell: object) -> None:
        return None

    meta = getattr(_sample_fn, "__hiyelx_scene__", None)
    assert meta is not None
    assert meta.name == "Decorator Check"

    asset_root = _create_asset_root(tmp_path)
    project_dir = tmp_path / "cell-scenes"
    project_dir.mkdir()
    scenes_dir = project_dir / "scenes"
    scenes_dir.mkdir()

    # Side-effect sentinel file proves AST discovery NEVER imports or executes user code.
    sentinel = project_dir / "must_not_exist.txt"
    (scenes_dir / "side_effect_guard.py").write_text(
        f"""from pathlib import Path
import hiyelx

Path({str(sentinel)!r}).write_text("executed!", encoding="utf-8")

@hiyelx.scene(name="Guarded Scene", description="Should be AST-discovered without import.")
async def guarded_scene(cell):
    pass
""",
        encoding="utf-8",
    )

    # Syntax-broken scene surfaces cleanly as valid=False without breaking discovery.
    (scenes_dir / "broken_syntax.py").write_text("def oops(:\n    pass\n", encoding="utf-8")

    # Runnable @scene + slow scene for concurrency 409 & Stop/Safe-Stop verification.
    (scenes_dir / "demo_scenes.py").write_text(
        """import asyncio
import hiyelx
from hiyelx import JointPose, RobotCell

@hiyelx.scene(name="Wave Demo", description="Moves joint_1 to 35 deg.")
async def wave_demo(cell: RobotCell) -> None:
    await cell.move_joints(JointPose.from_map({"joint_1": 35.0}), label="wave-demo")
    print("WAVE_DEMO_DONE", flush=True)

async def scene_long_wait(cell: RobotCell) -> None:
    await asyncio.sleep(30.0)
""",
        encoding="utf-8",
    )

    async with StudioHost(asset_root, project_dir=project_dir) as host:
        token = _extract_token(host.launch_url)
        files_url = f"{host.origin}/api/v1/project/files"
        run_url = f"{host.origin}/api/v1/project/run"

        code, doc, _ = await asyncio.to_thread(_http_json, files_url, token=token)
        assert code == 200
        # Discovery MUST NOT execute side_effect_guard.py!
        assert not sentinel.exists()

        by_id = {entry["id"]: entry for entry in doc["scenes"]}
        assert "scenes/side_effect_guard.py::guarded_scene" in by_id
        assert by_id["scenes/side_effect_guard.py::guarded_scene"]["name"] == "Guarded Scene"
        assert "scenes/demo_scenes.py::wave_demo" in by_id
        assert "scenes/demo_scenes.py::scene_long_wait" in by_id
        assert by_id["scenes/broken_syntax.py::<syntax_error>"]["valid"] is False

        # Run verified @scene live in child subprocess -> moves robot & captures output tail!
        start_code, start_doc, _ = await asyncio.to_thread(
            _http_json,
            run_url,
            token=token,
            method="POST",
            payload={
                "action": "run_scene",
                "file": "scenes/demo_scenes.py",
                "symbol": "wave_demo",
                "realtime": False,
            },
        )
        assert start_code == 200
        assert start_doc["kind"] == "scene"

        finished = await _wait_for_project_run_done(host.origin, token)
        assert finished["status"] == "completed", finished
        assert "WAVE_DEMO_DONE" in finished["output_tail"]

        _, state_doc, _ = await asyncio.to_thread(
            _http_json,
            f"{host.origin}/api/v1/machine/state",
            token=token,
        )
        assert state_doc["joint_positions_deg"]["shoulder_pan"] == pytest.approx(35.0, abs=0.2)

        # Start slow scene -> concurrent run gets HTTP 409 -> Stop engages Safe-Stop!
        slow_code, _, _ = await asyncio.to_thread(
            _http_json,
            run_url,
            token=token,
            method="POST",
            payload={
                "action": "run_scene",
                "file": "scenes/demo_scenes.py",
                "symbol": "scene_long_wait",
                "realtime": False,
            },
        )
        assert slow_code == 200

        busy_code, busy_doc, _ = await asyncio.to_thread(
            _http_json,
            run_url,
            token=token,
            method="POST",
            payload={
                "action": "run_scene",
                "file": "scenes/demo_scenes.py",
                "symbol": "wave_demo",
                "realtime": False,
            },
        )
        assert busy_code == 409
        assert busy_doc["error"]["code"] == "project_run_busy"

        stop_code, stop_doc, _ = await asyncio.to_thread(
            _http_json,
            run_url,
            token=token,
            method="POST",
            payload={"action": "stop"},
        )
        assert stop_code == 200
        assert stop_doc["status"] == "stopped"

        _, stopped_state, _ = await asyncio.to_thread(
            _http_json,
            f"{host.origin}/api/v1/machine/state",
            token=token,
        )
        assert stopped_state["safe_stopped"] is True


VALID_HIYELX_V3_YAML = """schema_version: "3"
backend: sim
physics_engine: mujoco
machine:
  id: iyke
  name: Iyke Cell
parts:
  - id: main
    role: main
    host: 127.0.0.1
    components:
      - id: arm-1
        category: actuator
        model: sim.arm
        depends_on: []
        settings:
          arm-model: discobolus-a6
"""


@pytest.mark.asyncio
async def test_phase_b_hiyelx_yaml_sync_and_allowlisted_file_read(tmp_path: Path) -> None:
    asset_root = _create_asset_root(tmp_path)
    project_dir = tmp_path / "iyke-app"
    project_dir.mkdir()
    scenes_dir = project_dir / "scenes"
    scenes_dir.mkdir()
    (scenes_dir / "pick_task.py").write_text("# live scene\n", encoding="utf-8")

    async with StudioHost(asset_root, project_dir=project_dir) as host:
        token = _extract_token(host.launch_url)
        files_url = f"{host.origin}/api/v1/project/files"

        # Valid hiyelx.yaml v3 writes and appears in synced files snapshot.
        ok_code, ok_doc, _ = await asyncio.to_thread(
            _http_json,
            files_url,
            token=token,
            method="POST",
            payload={
                "action": "write",
                "filename": "hiyelx.yaml",
                "content": VALID_HIYELX_V3_YAML,
                "overwrite": True,
            },
        )
        assert ok_code == 200
        assert ok_doc["files"]["hiyelx.yaml"]["valid"] is True
        assert (project_dir / "hiyelx.yaml").read_text(encoding="utf-8") == VALID_HIYELX_V3_YAML

        # Invalid hiyelx.yaml fails closed (HTTP 400).
        bad_code, _, _ = await asyncio.to_thread(
            _http_json,
            files_url,
            token=token,
            method="POST",
            payload={
                "action": "write",
                "filename": "hiyelx.yaml",
                "content": 'schema_version: "2"\nparts: []\n',
                "overwrite": True,
            },
        )
        assert bad_code == 400

        # action="read" reads allowlisted scenes/*.py cleanly and rejects api-key.json / missing.
        read_code, read_doc, _ = await asyncio.to_thread(
            _http_json,
            files_url,
            token=token,
            method="POST",
            payload={"action": "read", "filename": "scenes/pick_task.py"},
        )
        assert read_code == 200
        assert read_doc["read_file"]["name"] == "scenes/pick_task.py"
        assert read_doc["read_file"]["content"] == "# live scene\n"

        secret_code, _, _ = await asyncio.to_thread(
            _http_json,
            files_url,
            token=token,
            method="POST",
            payload={"action": "read", "filename": "api-key.json"},
        )
        assert secret_code == 400

        missing_code, _, _ = await asyncio.to_thread(
            _http_json,
            files_url,
            token=token,
            method="POST",
            payload={"action": "read", "filename": "scenes/does_not_exist.py"},
        )
        assert missing_code == 404


