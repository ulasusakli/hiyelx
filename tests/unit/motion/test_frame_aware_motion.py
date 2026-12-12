"""Tests for v1.24 Frame-Aware Motion Planning, frame.geometry obstacles, Forge & Machine SDK."""

from __future__ import annotations

from pathlib import Path

import pytest

from hiyelx import Machine, MachineCommandError
from hiyelx.config.v2.loader import load_robot_config_from_str
from hiyelx.kinematics.solver import HIYELXSolver
from hiyelx.kinematics.types import Pose
from hiyelx.motion.frames import (
    FrameTree,
    FrameTreeError,
    extract_attached_frame_geometries,
    extract_frame_obstacles,
    list_controllable_target_frames,
    resolve_target_frame_chain,
)
from hiyelx.motion.studio_bridge import (
    MotionBridgeError,
    chain_from_robot_config,
    plan_motion_from_studio_payload,
)
from hiyelx.simulation.forge.mjcf_compiler import compile_robot_to_mjcf
from hiyelx.studio.host import StudioHost
from hiyelx.studio.launcher import STUDIO_ASSET_NAMES

_COMPOSABLE_PALLETIZER_YAML = """schema_version: "2"
robot:
  id: palletizer-101
  name: Palletizer 101
  version: "1.0.0"
backend: sim
physics_engine: kinematic
runtime:
  tick_rate_hz: 50
  log_level: INFO
components:
  - id: arm-1
    category: actuator
    model: sim.arm
    depends_on: []
    frame:
      parent: world
      translation: { x: 0, y: 0, z: 0 }
      orientation:
        type: ov_degrees
        value: { x: 0, y: 0, z: 1, th: 0 }
    settings:
      arm-model: discobolus-a6
      simulate-time: true
      speed: 1.5
  - id: gripper-1
    category: actuator
    model: sim.gripper
    depends_on: []
    frame:
      parent: arm-1
      translation: { x: 0, y: 0, z: 196 }
      orientation:
        type: ov_degrees
        value: { x: 0, y: 0, z: 1, th: 0 }
      geometry:
        type: box
        x: 70
        y: 90
        z: 120
    settings:
      min_aperture_m: 0.0
      max_aperture_m: 0.08
      max_force_n: 40.0
      grab_delay_ms: 250
  - id: safety-column
    category: spatial
    model: sim.range_sensor
    depends_on: []
    frame:
      parent: world
      translation: { x: 380, y: 0, z: 250 }
      orientation:
        type: ov_degrees
        value: { x: 0, y: 0, z: 1, th: 0 }
      geometry:
        type: box
        x: 120
        y: 120
        z: 500
    settings:
      max_range_m: 4.0
"""


def _create_asset_root(tmp_path: Path) -> Path:
    root = tmp_path / "studio_assets"
    root.mkdir(mode=0o700)
    for name in STUDIO_ASSET_NAMES:
        (root / name).write_bytes(b"/* test */\n")
    return root


def test_frame_tree_and_target_frame_ik_honors_196mm_gripper_offset() -> None:
    config = load_robot_config_from_str(_COMPOSABLE_PALLETIZER_YAML)
    tree = FrameTree.from_robot_config(config)

    assert tree.world_pose("gripper-1").z == pytest.approx(0.196, abs=1e-6)
    assert tree.world_pose("safety-column").x == pytest.approx(0.38, abs=1e-6)
    assert list_controllable_target_frames(config) == ("arm-1", "gripper-1")

    base_chain = chain_from_robot_config(config)
    flange_res = resolve_target_frame_chain(config, base_chain, "arm-1")
    gripper_res = resolve_target_frame_chain(config, base_chain, "gripper-1")

    assert gripper_res.target_frame == "gripper-1"
    assert gripper_res.parent_chain == ("arm-1", "gripper-1")
    assert gripper_res.tool_offset_from_flange_xyz == pytest.approx((0.0, 0.0, 0.196), abs=1e-6)
    assert gripper_res.attached_geometry_radius_m == pytest.approx(0.06, abs=1e-6)

    zero_q = {j.name: 0.0 for j in base_chain.joints}
    flange_fk = HIYELXSolver(flange_res.chain).solve_fk(zero_q)
    gripper_fk = HIYELXSolver(gripper_res.chain).solve_fk(zero_q)
    assert gripper_fk.z - flange_fk.z == pytest.approx(0.196, abs=1e-5)

    # Solve IK specifically for gripper-1 tip at world target (0.25, 0.25, 0.45)
    target = Pose(x=0.25, y=0.25, z=0.45)
    gripper_solver = HIYELXSolver(gripper_res.chain)
    ik = gripper_solver.solve_ik(target, position_tolerance_m=0.005)
    assert ik.converged is True
    achieved = gripper_solver.solve_fk(ik.joint_target)
    assert achieved.distance_to(target) < 0.005

    # Bare flange at those same joints must NOT equal gripper-1 tip (offset by 196 mm along tool Z)
    flange_at_same_q = HIYELXSolver(flange_res.chain).solve_fk(ik.joint_target)
    assert achieved.distance_to(flange_at_same_q) == pytest.approx(0.196, abs=1e-4)

    # Fail-closed on static world sensor or unknown frame
    with pytest.raises(FrameTreeError, match="not attached"):
        resolve_target_frame_chain(config, base_chain, "safety-column")
    with pytest.raises(FrameTreeError, match="unknown target frame"):
        resolve_target_frame_chain(config, base_chain, "nonexistent-frame")


def test_frame_obstacles_and_studio_motion_bridge_plan_with_target_frame() -> None:
    config = load_robot_config_from_str(_COMPOSABLE_PALLETIZER_YAML)
    obstacles = extract_frame_obstacles(config)
    assert len(obstacles) == 1
    assert obstacles[0].name == "frame:safety-column"
    assert obstacles[0].shape == "box"
    assert obstacles[0].size_xyz_m == pytest.approx((0.12, 0.12, 0.5), abs=1e-6)

    attached = extract_attached_frame_geometries(config, target_frame="gripper-1")
    assert len(attached) == 1
    assert attached[0].name == "frame:gripper-1"
    # Centered at gripper-1 when target_frame == "gripper-1" (zero double-offset!)
    assert attached[0].local_offset_xyz == pytest.approx((0.0, 0.0, 0.0), abs=1e-6)

    result = plan_motion_from_studio_payload(
        {
            "robot_yaml": _COMPOSABLE_PALLETIZER_YAML,
            "target_frame": "gripper-1",
            "profile": "s_curve",
            "max_speed": 0.7,
            "seed": 42,
            "steps": [
                {
                    "name": "Home",
                    "action": "move",
                    "space": "joint",
                    "joints": {
                        "shoulder_pan": -1.2,
                        "shoulder_lift": -0.35,
                        "elbow_flex": 0.45,
                        "wrist_roll": 0.0,
                        "wrist_pitch": 0.2,
                        "wrist_yaw": 0.0,
                    },
                    "speed_scale": 0.7,
                    "dwell_s": 0.0,
                },
                {
                    "name": "Target",
                    "action": "move",
                    "space": "joint",
                    "joints": {
                        "shoulder_pan": -0.8,
                        "shoulder_lift": -0.25,
                        "elbow_flex": 0.35,
                        "wrist_roll": 0.0,
                        "wrist_pitch": 0.15,
                        "wrist_yaw": 0.0,
                    },
                    "speed_scale": 0.7,
                    "dwell_s": 0.0,
                },
            ],
        }
    )
    assert result["ok"] is True
    assert result["target_frame"] == "gripper-1"
    assert result["frame_obstacles_count"] == 1
    assert result["pre_flight_passed"] is True

    bad_payload: dict[str, object] = {
        "robot_yaml": _COMPOSABLE_PALLETIZER_YAML,
        "target_frame": "safety-column",
        "profile": "s_curve",
        "steps": [
            {"name": "A", "action": "move", "space": "joint", "joints": {}},
            {"name": "B", "action": "move", "space": "joint", "joints": {}},
        ],
    }
    with pytest.raises(MotionBridgeError):
        plan_motion_from_studio_payload(bad_payload)


def test_forge_mjcf_compiler_has_1_to_1_parity_for_sim_arm_gripper_frame_and_obstacles() -> None:
    config = load_robot_config_from_str(_COMPOSABLE_PALLETIZER_YAML)
    compiled = compile_robot_to_mjcf(config)

    # 6 articulated Discobolus joints + 1 parallel jaw gripper joint
    assert len(compiled.joints) == 7
    assert compiled.urdf_parity_active is True
    assert 'body name="gripper_palm" pos="0.000000 0.000000 0.196000"' in compiled.xml
    assert 'site name="frame_gripper_1" pos="0 0 0"' in compiled.xml
    assert (
        'body name="obs_frame_geom_safety_column" pos="0.380000 0.000000 0.250000"'
        in compiled.xml
    )


@pytest.mark.asyncio
async def test_machine_motion_move_to_frame_parity_loopback_and_in_process(tmp_path: Path) -> None:
    # 1. In-process local robot.yaml execution
    robot_yaml_path = tmp_path / "robot.yaml"
    robot_yaml_path.write_text(_COMPOSABLE_PALLETIZER_YAML, encoding="utf-8")

    config = load_robot_config_from_str(_COMPOSABLE_PALLETIZER_YAML)
    gripper_chain = resolve_target_frame_chain(
        config,
        chain_from_robot_config(config),
        "gripper-1",
    ).chain
    gripper_solver = HIYELXSolver(gripper_chain)

    target_xyz = (-0.22, 0.28, 0.48)
    async with await Machine.connect(robot_yaml_path) as local_machine:
        assert await local_machine.motion.frames() == ("arm-1", "gripper-1")
        moved_local = await local_machine.motion.move_to(
            *target_xyz,
            frame="gripper-1",
            label="pick_approach",
        )
        assert moved_local.last_command == "pick_approach"
        fk_local = gripper_solver.solve_fk(moved_local.joint_positions_rad)
        assert fk_local.distance_to(Pose(*target_xyz)) < 0.006

        # Fail-closed when target is unreachable
        with pytest.raises(MachineCommandError):
            await local_machine.motion.move_to(3.5, 0.0, 0.5, frame="gripper-1")

        # Fail-closed when target collides directly with safety-column frame.geometry box
        with pytest.raises(MachineCommandError, match="collides"):
            await local_machine.motion.move_to(0.38, 0.0, 0.25, frame="gripper-1")

    # 2. Live Loopback StudioHost bridge execution
    asset_root = _create_asset_root(tmp_path)
    async with StudioHost(asset_root) as host:
        machine = await Machine.connect(host.launch_url)
        async with machine:
            await machine.send_raw_command(
                {
                    "action": "sync_config",
                    "machine_id": "palletizer-101",
                    "machine_name": "Palletizer 101",
                    "robot_yaml": _COMPOSABLE_PALLETIZER_YAML,
                    "resources": [
                        {
                            "id": "arm-1",
                            "model": "sim.arm",
                            "category": "actuator",
                            "parent": "world",
                        },
                        {
                            "id": "gripper-1",
                            "model": "sim.gripper",
                            "category": "actuator",
                            "parent": "arm-1",
                        },
                    ],
                }
            )
            assert await machine.motion.frames() == ("arm-1", "gripper-1")
            moved_live = await machine.motion.move_to(
                *target_xyz,
                frame="gripper-1",
                label="live_frame_move",
            )
            assert moved_live.last_command == "live_frame_move"
            assert moved_live.command_revision == 1
            fk_live = gripper_solver.solve_fk(moved_live.joint_positions_rad)
            assert fk_live.distance_to(Pose(*target_xyz)) < 0.006

            # Reject static world frame or colliding target fail-closed on host
            with pytest.raises(MachineCommandError):
                await machine.motion.move_to(*target_xyz, frame="safety-column")
            with pytest.raises(MachineCommandError):
                await machine.motion.move_to(0.38, 0.0, 0.25, frame="gripper-1")
