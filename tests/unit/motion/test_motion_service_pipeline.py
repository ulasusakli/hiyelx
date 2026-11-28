from __future__ import annotations

from dataclasses import replace
from math import pi
from pathlib import Path

import pytest

from hiyelx.config.v2.loader import load_robot_config
from hiyelx.kinematics import HIYELXSolver, JointTarget, Pose
from hiyelx.motion import (
    AttachedGeometry,
    CollisionChecker,
    FrameTransform,
    FrameTree,
    FrameTreeError,
    HiyelxMotionService,
    MotionCollisionError,
    MotionConstraints,
    MotionPlanningError,
    ObstacleGeometry,
    ToppraParameterizer,
    WorldState,
)
from hiyelx.project import init_robot_project


def test_frame_tree_transforms_and_rejects_cycles_and_unknown_frames(tmp_path: Path) -> None:
    tree = FrameTree(
        [
            FrameTransform("world", "cell_table", Pose(x=0.5, y=0.0, z=0.2, yaw=pi / 2.0)),
            FrameTransform("cell_table", "conveyor", Pose(x=0.2, y=0.0, z=0.1)),
        ]
    )
    # Conveyor origin in world: (0.5, 0.2, 0.3) because cell_table is rotated +90 deg around Z
    conv_world = tree.world_pose("conveyor")
    assert conv_world.x == pytest.approx(0.5, abs=1e-6)
    assert conv_world.y == pytest.approx(0.2, abs=1e-6)
    assert conv_world.z == pytest.approx(0.3, abs=1e-6)

    # Round-trip transform_pose world <-> conveyor
    local_pose = Pose(x=0.1, y=-0.05, z=0.04)
    in_world = tree.transform_pose(local_pose, "conveyor", "world")
    back_local = tree.transform_pose(in_world, "world", "conveyor")
    assert back_local.distance_to(local_pose) == pytest.approx(0.0, abs=1e-6)

    # Cyclic frame definition must fail closed
    with pytest.raises(FrameTreeError, match="cyclic"):
        FrameTree(
            [
                FrameTransform("frame_b", "frame_a", Pose(0.0, 0.0, 0.0)),
                FrameTransform("frame_a", "frame_b", Pose(0.0, 0.0, 0.0)),
            ]
        )

    # Unknown frame lookup must fail closed
    with pytest.raises(FrameTreeError, match="unknown"):
        tree.world_pose("missing_frame")

    # Factory from config/v2 RobotConfig builds rooted tree cleanly
    project = init_robot_project(tmp_path / "arm_ft", project_name="ArmFT", template="4-dof-arm")
    cfg = load_robot_config(project.config_path)
    cfg_tree = FrameTree.from_robot_config(cfg)
    assert cfg_tree.has_frame("world")
    assert cfg_tree.has_frame("base_link")
    assert cfg_tree.has_frame("base_yaw")


def test_collision_checker_detects_box_obstacles_and_attached_payload_collisions(
    tmp_path: Path,
) -> None:
    project = init_robot_project(tmp_path / "arm_col", project_name="ArmCol", template="4-dof-arm")
    solver = HIYELXSolver.from_project(project.config_path)
    checker = CollisionChecker(solver)

    q_test = (1.5, 1.1, 1.0, 1.0)
    q_map = dict(zip(solver.chain.joint_names, q_test, strict=True))
    ee_pose = solver.solve_fk(q_map)

    # 1. Box obstacle directly at EE violates clearance
    box_ws = WorldState(
        obstacles=(
            ObstacleGeometry(
                name="fixture_wall",
                shape="box",
                position=(ee_pose.x, ee_pose.y, ee_pose.z),
                size_xyz_m=(0.08, 0.08, 0.08),
            ),
        )
    )
    box_violation = checker.check_state(q_test, box_ws, obstacle_margin_m=0.01)
    assert box_violation is not None
    assert box_violation.body_b == "fixture_wall"

    # 2. Obstacle safely below EE clears bare arm, but collides with attached gripped payload
    low_obstacle = ObstacleGeometry(
        name="conveyor_lip",
        shape="sphere",
        position=(ee_pose.x, ee_pose.y, ee_pose.z - 0.065),
        radius_m=0.025,
    )
    bare_ws = WorldState(obstacles=(low_obstacle,))
    assert checker.check_state(q_test, bare_ws, obstacle_margin_m=0.01) is None

    payload_ws = WorldState(
        obstacles=(low_obstacle,),
        attached_geometries=(
            AttachedGeometry(
                name="steel_block",
                local_offset_xyz=(0.0, 0.0, -0.055),
                radius_m=0.03,
            ),
        ),
    )
    att_violation = checker.check_state(q_test, payload_ws, obstacle_margin_m=0.01)
    assert att_violation is not None
    assert att_violation.body_a == "attached:steel_block"
    assert att_violation.body_b == "conveyor_lip"


def test_toppra_parameterizer_computes_50hz_phase_plane_within_dynamic_limits(
    tmp_path: Path,
) -> None:
    project = init_robot_project(
        tmp_path / "arm_toppra",
        project_name="ArmToppra",
        template="4-dof-arm",
    )
    solver = HIYELXSolver.from_project(project.config_path)
    param = ToppraParameterizer(solver, dt_s=0.02)

    waypoints = [
        (0.4, 0.8, 0.7, 0.6),
        (1.3, 1.6, 1.2, 1.3),
        (2.4, 1.0, 1.6, 1.8),
    ]
    constraints = MotionConstraints(
        max_speed_scale=0.75,
        max_acceleration_scale=0.8,
        max_torque_scale=0.85,
    )
    result = param.parameterize(waypoints, constraints)

    traj = result.trajectory
    assert traj.profile == "toppra"
    assert traj.dt_s == pytest.approx(0.02)
    assert len(traj.points) >= 5
    assert len(result.phase_plane) >= 10
    assert result.phase_plane[0].s == pytest.approx(0.0)
    assert result.phase_plane[-1].s == pytest.approx(1.0)
    assert result.phase_plane[0].s_dot_optimal == pytest.approx(0.0, abs=1e-4)
    assert result.phase_plane[-1].s_dot_optimal == pytest.approx(0.0, abs=1e-4)

    # Every 50 Hz frame obeys velocity, acceleration, and torque limits
    for pt in traj.points:
        for k, spec in enumerate(solver.chain.joints):
            assert abs(pt.velocities[k]) <= spec.limit.max_velocity_rad_s * 0.75 + 1e-2
            assert abs(pt.accelerations[k]) <= spec.limit.max_acceleration_rad_s2 * 0.8 + 5e-2
            assert abs(pt.estimated_torques_nm[k]) <= spec.limit.max_effort_nm + 1e-2


def test_hiyelx_motion_service_six_stage_plan_preview_execute_and_safe_stop(
    tmp_path: Path,
) -> None:
    project = init_robot_project(tmp_path / "arm_svc", project_name="ArmSvc", template="4-dof-arm")
    solver = HIYELXSolver.from_project(project.config_path)
    service = HiyelxMotionService(solver, robot_id="arm-svc-01")

    start_q = JointTarget(
        {"base_yaw": 0.35, "shoulder_pitch": 1.1, "elbow_pitch": 1.0, "wrist_pitch": 1.0}
    )
    goal_q = JointTarget(
        {"base_yaw": 2.65, "shoulder_pitch": 1.1, "elbow_pitch": 1.0, "wrist_pitch": 1.0}
    )
    mid_pose = solver.solve_fk(
        {"base_yaw": 1.5, "shoulder_pitch": 1.1, "elbow_pitch": 1.0, "wrist_pitch": 1.0}
    )
    ws = WorldState(
        obstacles=(
            ObstacleGeometry(
                name="center_pillar",
                shape="sphere",
                position=(mid_pose.x, mid_pose.y, mid_pose.z),
                radius_m=0.065,
            ),
        )
    )
    constraints = MotionConstraints(seed=77, max_speed_scale=0.75, enable_chomp_smoothing=True)

    snap_a = service.plan_move(start_q, goal_q, world_state=ws, constraints=constraints)
    snap_b = service.plan_move(start_q, goal_q, world_state=ws, constraints=constraints)

    # Bit-deterministic seeded planning & valid SHA-256 signature
    assert snap_a.verify_signature() is True
    assert snap_a.signature_sha256 == snap_b.signature_sha256
    assert snap_a.world_state_digest == ws.digest_sha256()
    assert snap_a.report.passed is True
    assert len(snap_a.diagnostics.stages) == 6
    assert snap_a.diagnostics.planner_algorithm == "birrt_connect"
    assert snap_a.diagnostics.chomp_iterations > 0
    assert len(snap_a.diagnostics.phase_plane) >= 10

    # Preview returns auditable dict without actuating any motor
    preview_payload = service.preview(snap_a)
    assert preview_payload["plan_id"] == snap_a.plan_id
    assert preview_payload["passed"] is True

    # Clean execution succeeds across all 50 Hz frames
    exec_ok = service.execute(
        snap_a,
        step_callback=lambda pt: (pt.positions, pt.estimated_torques_nm),
    )
    assert exec_ok.completed is True
    assert exec_ok.safe_stop_triggered is False
    assert exec_ok.executed_frames == len(snap_a.trajectory.points)

    # Tampered signature fails closed before executing a single frame
    tampered = replace(snap_a, signature_sha256="0" * 64)
    with pytest.raises(MotionPlanningError, match="tampered"):
        service.execute(tampered)

    # Runtime fault (torque saturation) triggers safe_stop immediately
    safe_stop_reasons: list[str] = []
    exec_fault = service.execute(
        snap_a,
        step_callback=lambda pt: (pt.positions, (99.0,) * len(pt.positions)),
        on_safe_stop=safe_stop_reasons.append,
        max_torque_ratio=1.0,
    )
    assert exec_fault.completed is False
    assert exec_fault.safe_stop_triggered is True
    assert exec_fault.executed_frames == 1
    assert len(safe_stop_reasons) == 1
    assert "torque_saturation" in safe_stop_reasons[0]

    # Failure path: obstacle engulfing goal fails closed in Stage 2
    goal_pose = solver.solve_fk(goal_q)
    blocked_ws = WorldState(
        obstacles=(
            ObstacleGeometry(
                name="goal_blocker",
                shape="sphere",
                position=(goal_pose.x, goal_pose.y, goal_pose.z),
                radius_m=0.09,
            ),
        )
    )
    with pytest.raises(MotionCollisionError):
        service.plan_move(start_q, goal_q, world_state=blocked_ws)
