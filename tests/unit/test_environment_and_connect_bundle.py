"""Unit & loopback E2E tests for HIYELX Paket D (`environment.yaml` v2 parity & Connect bundle)."""

from __future__ import annotations

import asyncio
import json
import os
import stat
import subprocess
import sys
from pathlib import Path

import pytest

from hiyelx import (
    EnvironmentConfigError,
    Machine,
    RobotCell,
    cli,
    dump_working_environment_yaml,
    load_working_environment,
    parse_working_environment_yaml,
)
from hiyelx.studio.host import StudioHost

SAMPLE_ENV_YAML = """schema_version: "2"
kind: hiyelx.working_environment
drop_zone_m: [-0.26, 0.16, 0.0]
zones:
  - id: zone-pick
    name: Pick Station
    kind: pick
    shape: rect
    position_m: [0.28, -0.14, 0.0]
    size_xyz_m: [0.16, 0.16, 0.014]
    yaw_deg: 0
    color: "#2563eb"
    color_name: blue
  - id: zone-place
    name: Green Place Zone
    kind: place
    shape: rect
    position_m: [-0.26, 0.16, 0.0]
    size_xyz_m: [0.18, 0.18, 0.014]
    yaw_deg: 15
    color: "#10b981"
    color_name: green
  - id: zone-operator
    name: Operator Keep-Out
    kind: keep_out
    shape: rect
    position_m: [0.0, 0.42, 0.0]
    size_xyz_m: [0.40, 0.14, 0.25]
    yaw_deg: 0
    color: "#e11d48"
    color_name: red
conveyors:
  - id: conv-infeed
    name: Main Infeed Belt
    position_m: [0.28, 0.0, 0.12]
    length_m: 0.72
    width_m: 0.15
    height_m: 0.12
    yaw_deg: 90
    running: true
    speed_mps: 0.08
workpieces:
  - id: blue-cube
    name: Blue Cube
    shape: cube
    position_m: [0.28, -0.14, 0.044]
    size_m: 0.044
    mass_kg: 0.25
    color: "#2563eb"
    color_name: blue
    conveyor_id: conv-infeed
    belt_offset_m: -0.14
  - id: brass-cyl
    name: Brass Cylinder
    shape: cylinder
    position_m: [0.22, -0.08, 0.05]
    size_m: 0.036
    size_xyz_m: [0.036, 0.036, 0.06]
    mass_kg: 0.35
    color: "#f59e0b"
obstacles:
  - id: obs-pillar
    label: Safety Guard Pillar
    shape: box
    position_m: [0.05, 0.12, 0.10]
    size_m: 0.07
    size_xyz_m: [0.07, 0.07, 0.20]
    yaw_deg: 0
    color: "#ef4444"
  - id: obs-dome
    label: Camera Dome
    shape: sphere
    x: -0.12
    y: 0.24
    z: 0.28
    size_m: 0.045
"""

ROBOT_YAML = """schema_version: "2"
backend: sim
physics_engine: kinematic
robot:
  id: env-parity-arm
  name: Env Parity Arm
  version: "2.0.0"
components:
  - id: arm-1
    category: actuator
    model: sim.arm
    frame:
      parent: world
      translation: { x: 0, y: 0, z: 0 }
      orientation: { type: ov_degrees, value: { x: 0, y: 0, z: 1, th: 0 } }
    settings:
      arm-model: discobolus-a6
  - id: gripper-1
    category: actuator
    model: sim.gripper
    frame:
      parent: arm-1
      translation: { x: 0, y: 0, z: 196 }
      orientation: { type: ov_degrees, value: { x: 0, y: 0, z: 1, th: 0 } }
    settings:
      grab_delay_ms: 150
"""


def test_environment_yaml_round_trip_and_sync_obstacles(tmp_path: Path) -> None:
    spec = parse_working_environment_yaml(SAMPLE_ENV_YAML)
    assert spec.schema_version == "2"
    assert spec.kind == "hiyelx.working_environment"
    assert len(spec.zones) == 3
    assert len(spec.conveyors) == 1
    assert len(spec.workpieces) == 2
    assert len(spec.obstacles) == 2

    # Helper lookups & geometry normalization
    blue_cube = spec.get_workpiece("blue-cube")
    assert blue_cube is not None
    assert blue_cube.world_shape == "box"
    assert blue_cube.resolved_size_m == (0.044, 0.044, 0.044)
    assert blue_cube.conveyor_id == "conv-infeed"

    brass = spec.get_workpiece("Brass Cylinder")
    assert brass is not None
    assert brass.world_shape == "cylinder"
    assert brass.resolved_size_m == (0.036, 0.036, 0.06)

    assert spec.get_zone("Green Place Zone") is not None
    assert spec.get_zone("zone-operator") is not None

    # Sync obstacles include explicit obstacles AND keep_out zones (2 obstacles + 1 keep_out = 3)
    sync_obs = spec.to_sync_obstacles()
    assert len(sync_obs) == 3
    obs_ids = [str(item["id"]) for item in sync_obs]
    assert "obs-pillar" in obs_ids
    assert "obs-dome" in obs_ids
    assert "zone-zone-operator" in obs_ids

    # Dump -> reload round-trip preserves exact counts and legacy x/y/z migrated to position_m
    env_file = tmp_path / "environment.yaml"
    dumped = dump_working_environment_yaml(spec)
    env_file.write_text(dumped, encoding="utf-8")
    reloaded = load_working_environment(env_file)
    assert reloaded.drop_zone_m == spec.drop_zone_m
    assert len(reloaded.zones) == 3
    assert len(reloaded.workpieces) == 2
    assert len(reloaded.obstacles) == 2
    assert reloaded.obstacles[1].position_m == (-0.12, 0.24, 0.28)


def test_environment_yaml_fails_closed_on_malformed_input(tmp_path: Path) -> None:
    with pytest.raises(EnvironmentConfigError):
        load_working_environment(tmp_path / "does-not-exist.yaml")

    with pytest.raises(EnvironmentConfigError):
        parse_working_environment_yaml("kind: wrong.kind\nworkpieces: []\n")

    with pytest.raises(EnvironmentConfigError):
        parse_working_environment_yaml(
            "kind: hiyelx.working_environment\nworkpieces:\n  - id: bad\n    position_m: [1, 2]\n"
        )

    with pytest.raises(EnvironmentConfigError):
        parse_working_environment_yaml(
            "kind: hiyelx.working_environment\n"
            "obstacles:\n"
            "  - id: bad\n"
            "    position_m: [0, 0, .nan]\n"
        )


@pytest.mark.asyncio
async def test_world_and_robot_cell_load_environment_offline_and_live_host(tmp_path: Path) -> None:
    env_file = tmp_path / "environment.yaml"
    env_file.write_text(SAMPLE_ENV_YAML, encoding="utf-8")
    robot_file = tmp_path / "robot.yaml"
    robot_file.write_text(ROBOT_YAML, encoding="utf-8")

    # 1. Offline local_yaml transport via RobotCell.load_environment
    async with await Machine.connect(robot_file) as offline_machine:
        cell = await RobotCell.from_machine(offline_machine, realtime=False, verbose=False)
        loaded = await cell.load_environment(env_file)
        assert len(loaded.workpieces) == 2
        objs = await cell.world.objects()
        ids = {obj.id for obj in objs}
        assert ids == {"blue-cube", "brass-cyl"}

    # 2. Live StudioHost loopback transport
    web_root = tmp_path / "web"
    web_root.mkdir()
    (web_root / "index.html").write_text("<html><body>Studio</body></html>", encoding="utf-8")

    host = StudioHost(asset_root=web_root)
    await host.start()
    try:
        key_file = tmp_path / "api-key.json"
        key_file.write_text(json.dumps(host.export_credentials(), indent=2), encoding="utf-8")

        async with await Machine.connect(api_key_file=key_file) as live_machine:
            live_cell = await RobotCell.from_machine(live_machine, realtime=False, verbose=False)
            loaded_live = await live_cell.load_environment(env_file)
            assert len(loaded_live.obstacles) == 2
            state = await live_machine.state()
            assert {o.id for o in state.world_objects} == {"blue-cube", "brass-cyl"}
    finally:
        await host.close()


@pytest.mark.asyncio
async def test_connect_init_project_bundle_install_sources_and_env_cli(
    tmp_path: Path,
    capsys: pytest.CaptureFixture[str],
) -> None:
    env_file = tmp_path / "source-env.yaml"
    env_file.write_text(SAMPLE_ENV_YAML, encoding="utf-8")
    robot_file = tmp_path / "source-robot.yaml"
    robot_file.write_text(ROBOT_YAML, encoding="utf-8")

    # 1. GitHub install source + bundled environment.yaml + robot.yaml
    gh_dir = tmp_path / "github-app"
    rc_gh = cli.main(
        [
            "connect",
            "init",
            str(gh_dir),
            "--machine-name",
            "Discobolus Cell",
            "--install-source",
            "github",
            "--env-file",
            str(env_file),
            "--robot-config",
            str(robot_file),
            "--json",
        ]
    )
    assert rc_gh == cli.SUCCESS
    gh_payload = json.loads(capsys.readouterr().out)
    assert gh_payload["install_source"] == "github"
    assert (gh_dir / "pyproject.toml").is_file()
    assert (gh_dir / "environment.yaml").is_file()
    assert (gh_dir / "robot.yaml").is_file()
    assert (gh_dir / "api-key.json").is_file()
    pyproject_gh = (gh_dir / "pyproject.toml").read_text(encoding="utf-8")
    assert "hiyelx @ git+https://github.com/ulasusakli/hiyelx.git" in pyproject_gh
    reloaded_env = load_working_environment(gh_dir / "environment.yaml")
    assert len(reloaded_env.workpieces) == 2
    assert len(reloaded_env.obstacles) == 2
    if os.name == "posix":
        assert stat.S_IMODE((gh_dir / "api-key.json").stat().st_mode) == 0o600

    # 2. Local editable install source writes [tool.uv.sources]
    local_dir = tmp_path / "local-app"
    rc_local = cli.main(
        [
            "connect",
            "init",
            str(local_dir),
            "--machine-name",
            "Local Bench",
            "--install-source",
            "local",
            "--local-path",
            "/workspace/hiyelx",
            "--json",
        ]
    )
    assert rc_local == cli.SUCCESS
    capsys.readouterr()
    pyproject_local = (local_dir / "pyproject.toml").read_text(encoding="utf-8")
    assert "[tool.uv.sources]" in pyproject_local
    assert 'hiyelx = { path = "/workspace/hiyelx", editable = true }' in pyproject_local

    # 3. PyPI install source pins hiyelx>=2.0.0
    pypi_dir = tmp_path / "pypi-app"
    rc_pypi = cli.main(
        [
            "connect",
            "init",
            str(pypi_dir),
            "--install-source",
            "pypi",
        ]
    )
    assert rc_pypi == cli.SUCCESS
    capsys.readouterr()
    assert '"hiyelx>=2.0.0"' in (pypi_dir / "pyproject.toml").read_text(encoding="utf-8")

    # 4. Invalid --env-file fails closed
    bad_env = tmp_path / "bad-env.yaml"
    bad_env.write_text("kind: not_hiyelx\n", encoding="utf-8")
    rc_bad = cli.main(
        [
            "connect",
            "init",
            str(tmp_path / "bad-app"),
            "--env-file",
            str(bad_env),
        ]
    )
    assert rc_bad == cli.FAILURE
    assert "Invalid environment file" in capsys.readouterr().err

    # 5. Generated `machine_app.py env` loads bundled environment.yaml into a live StudioHost
    web_root = tmp_path / "web-cli"
    web_root.mkdir()
    (web_root / "index.html").write_text("<html><body>Studio</body></html>", encoding="utf-8")
    host = StudioHost(asset_root=web_root)
    await host.start()
    try:
        live_key = tmp_path / "live-key.json"
        live_key.write_text(json.dumps(host.export_credentials(), indent=2), encoding="utf-8")
        live_ws = tmp_path / "live-env-app"
        rc_live = await asyncio.to_thread(
            cli.main,
            [
                "connect",
                "init",
                str(live_ws),
                "--key-file",
                str(live_key),
                "--env-file",
                str(env_file),
            ],
        )
        assert rc_live == cli.SUCCESS
        capsys.readouterr()

        env_proc = await asyncio.to_thread(
            subprocess.run,
            [sys.executable, str(live_ws / "machine_app.py"), "env"],
            cwd=str(live_ws),
            capture_output=True,
            text=True,
            check=False,
        )
        assert env_proc.returncode == 0, env_proc.stderr
        expected_msg = "loaded environment.yaml: 2 workpiece(s), 2 obstacle(s), 3 zone(s)"
        assert expected_msg in env_proc.stdout
        async with await Machine.connect(api_key_file=live_ws / "api-key.json") as observer:
            snap = await observer.state()
            assert {obj.id for obj in snap.world_objects} == {"blue-cube", "brass-cyl"}
    finally:
        await host.close()
