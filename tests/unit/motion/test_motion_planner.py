from __future__ import annotations

from pathlib import Path

import pytest

from hiyelx.kinematics import HIYELXSolver, JointTarget, KinematicChain, Pose
from hiyelx.motion import (
    DEFAULT_CONTROL_DT_S,
    HIYELXMotionPlanner,
    MotionCollisionError,
    MotionLimitViolationError,
    MotionPlanningError,
    MotionProfile,
    WorkspaceObstacle,
    plan_path,
)
from hiyelx.project import init_robot_project


@pytest.mark.parametrize("profile", ["smooth", "trapezoidal", "s_curve"])
def test_motion_planner_generates_50hz_trajectory_and_preflight_report(
    tmp_path: Path,
    profile: MotionProfile,
) -> None:
    project = init_robot_project(tmp_path / "arm4", project_name="Arm4", template="4-dof-arm")
    solver = HIYELXSolver.from_project(project.config_path)
    chain = solver.chain

    start_q = {
        "base_yaw": 0.4,
        "shoulder_pitch": 0.8,
        "elbow_pitch": 0.6,
        "wrist_pitch": 0.5,
    }
    end_q = {
        "base_yaw": 2.2,
        "shoulder_pitch": 2.1,
        "elbow_pitch": 1.8,
        "wrist_pitch": 2.0,
    }
    mid_pose = solver.solve_fk(
        {
            "base_yaw": 1.2,
            "shoulder_pitch": 1.4,
            "elbow_pitch": 1.1,
            "wrist_pitch": 1.2,
        }
    )

    traj = plan_path(
        solver,
        [JointTarget(start_q), mid_pose, JointTarget(end_q)],
        profile=profile,
        max_speed=0.6,
        max_acceleration=0.8,
        max_jerk_scale=0.85,
    )

    assert traj.dt_s == pytest.approx(DEFAULT_CONTROL_DT_S)
    assert traj.sample_rate_hz == pytest.approx(50.0)
    assert len(traj.points) >= 3
    assert traj.points[0].time_s == 0.0
    assert traj.points[-1].time_s == pytest.approx(traj.duration_s)

    for i in range(1, len(traj.points)):
        dt = traj.points[i].time_s - traj.points[i - 1].time_s
        assert dt == pytest.approx(0.02, abs=1e-6)

    for pt in traj.points:
        for k, spec in enumerate(chain.joints):
            assert spec.limit.contains(pt.positions[k], tolerance=1e-5)
            assert abs(pt.velocities[k]) <= spec.limit.max_velocity_rad_s * 0.6 + 1e-4
            assert abs(pt.accelerations[k]) <= spec.limit.max_acceleration_rad_s2 * 0.8 + 1e-4
            assert abs(pt.estimated_torques_nm[k]) <= spec.limit.max_effort_nm + 1e-4
            if profile in ("smooth", "s_curve"):
                assert abs(pt.jerks[k]) <= spec.limit.max_jerk_rad_s3 * 0.85 + 1e-3

    # Pre-flight MotionAnalysisReport validates all 4 gates cleanly.
    planner = HIYELXMotionPlanner(solver)
    report = planner.analyze(traj)
    assert report.passed is True
    assert report.frame_count == len(traj.points)
    assert report.sample_rate_hz == pytest.approx(50.0)
    assert len(report.gates) == 4
    assert len(report.joint_summaries) == chain.dof
    assert report.min_clearance_mm > 20.0

    sampled = traj.sample(traj.duration_s * 0.5)
    assert sampled.time_s >= 0.0
    serialized = traj.to_dict()
    assert serialized["sample_rate_hz"] == pytest.approx(50.0)
    assert serialized["point_count"] == len(traj.points)


def test_cartesian_straight_line_slerp_path_tracks_line_closely(tmp_path: Path) -> None:
    project = init_robot_project(tmp_path / "arm6", project_name="Arm6", template="6-dof-arm")
    solver = HIYELXSolver.from_project(project.config_path)
    planner = HIYELXMotionPlanner(solver)

    q_a = {
        "joint_1": 0.2,
        "joint_2": -0.4,
        "joint_3": 0.9,
        "joint_4": 0.0,
        "joint_5": 0.3,
        "joint_6": 0.0,
    }
    q_b = {
        "joint_1": 0.7,
        "joint_2": -0.3,
        "joint_3": 0.7,
        "joint_4": 0.2,
        "joint_5": 0.4,
        "joint_6": 0.2,
    }
    p_a = solver.solve_fk(q_a)
    p_b = solver.solve_fk(q_b)

    cart_traj = planner.plan_cartesian_path(
        [p_a, p_b],
        profile="s_curve",
        linear_speed_m_s=0.15,
        orientation_weight=0.2,
        initial_joints=JointTarget(q_a),
    )
    assert cart_traj.space == "cartesian"
    assert len(cart_traj.points) >= 5

    # Verify endpoints match p_a and p_b within 2 mm.
    start_fk = solver.solve_fk(
        dict(zip(cart_traj.joint_names, cart_traj.points[0].positions, strict=True))
    )
    end_fk = solver.solve_fk(
        dict(zip(cart_traj.joint_names, cart_traj.points[-1].positions, strict=True))
    )
    assert start_fk.distance_to(p_a) <= 2e-3
    assert end_fk.distance_to(p_b) <= 2e-3

    report = planner.analyze(cart_traj)
    assert report.passed is True


def test_motion_planner_blocks_limit_violations_unreachable_and_collisions(tmp_path: Path) -> None:
    project = init_robot_project(tmp_path / "arm4", project_name="Arm4", template="4-dof-arm")
    chain = KinematicChain.from_urdf_file(project.urdf_path)
    solver = HIYELXSolver(chain)
    planner = HIYELXMotionPlanner(solver)

    with pytest.raises(MotionPlanningError):
        planner.plan_path([JointTarget(chain.default_joint_positions())])

    with pytest.raises(MotionLimitViolationError):
        planner.plan_path(
            [
                JointTarget(chain.default_joint_positions()),
                JointTarget(chain.default_joint_positions()),
            ],
            max_speed=1.5,
        )

    bad_target = chain.default_joint_positions()
    bad_target["shoulder_pitch"] = 5.0
    with pytest.raises(MotionLimitViolationError):
        planner.plan_path(
            [
                JointTarget(chain.default_joint_positions()),
                JointTarget(bad_target),
            ]
        )

    with pytest.raises(MotionPlanningError):
        planner.plan_path(
            [
                JointTarget(chain.default_joint_positions()),
                Pose(x=10.0, y=0.0, z=0.0),
            ]
        )

    folding_urdf = """<?xml version="1.0"?>
<robot name="folding_arm">
  <link name="base_link"/>
  <link name="link_1"/>
  <link name="link_2"/>
  <link name="ee_link"/>
  <joint name="j1" type="revolute">
    <parent link="base_link"/>
    <child link="link_1"/>
    <origin xyz="0 0 0.20" rpy="0 0 0"/>
    <axis xyz="0 1 0"/>
    <limit lower="-3.1416" upper="3.1416" effort="2.0" velocity="3.0"/>
  </joint>
  <joint name="j2" type="revolute">
    <parent link="link_1"/>
    <child link="link_2"/>
    <origin xyz="0 0 0.20" rpy="0 0 0"/>
    <axis xyz="0 1 0"/>
    <limit lower="-3.1416" upper="3.1416" effort="2.0" velocity="3.0"/>
  </joint>
  <joint name="j3" type="revolute">
    <parent link="link_2"/>
    <child link="ee_link"/>
    <origin xyz="0 0 0.20" rpy="0 0 0"/>
    <axis xyz="0 1 0"/>
    <limit lower="-3.1416" upper="3.1416" effort="2.0" velocity="3.0"/>
  </joint>
</robot>
"""
    fold_chain = KinematicChain.from_urdf_xml(folding_urdf)
    fold_solver = HIYELXSolver(fold_chain, min_self_collision_clearance_m=0.03)
    fold_planner = HIYELXMotionPlanner(fold_solver)
    with pytest.raises(MotionCollisionError):
        fold_planner.plan_path(
            [
                JointTarget({"j1": 0.0, "j2": 0.2, "j3": 0.0}),
                JointTarget({"j1": 0.0, "j2": 3.14, "j3": 0.0}),
            ],
            avoid_collision=True,
        )


def test_rrt_connect_plans_collision_free_path_around_workspace_obstacle(tmp_path: Path) -> None:
    project = init_robot_project(
        tmp_path / "arm4_rrt",
        project_name="Arm4RRT",
        template="4-dof-arm",
    )
    solver = HIYELXSolver.from_project(project.config_path)
    planner = HIYELXMotionPlanner(solver)

    start_q = JointTarget(
        {"base_yaw": 0.35, "shoulder_pitch": 1.1, "elbow_pitch": 1.0, "wrist_pitch": 1.0}
    )
    goal_q = JointTarget(
        {"base_yaw": 2.65, "shoulder_pitch": 1.1, "elbow_pitch": 1.0, "wrist_pitch": 1.0}
    )
    # Place an obstacle directly at the straight-line midpoint EE pose to force RRT-Connect detour.
    mid_q = {"base_yaw": 1.5, "shoulder_pitch": 1.1, "elbow_pitch": 1.0, "wrist_pitch": 1.0}
    mid_pose = solver.solve_fk(mid_q)
    blocking_obstacle = WorkspaceObstacle(
        name="mid_pillar",
        position=(mid_pose.x, mid_pose.y, mid_pose.z),
        radius_m=0.07,
    )

    traj_a = planner.plan_collision_free_path(
        start_q,
        goal_q,
        obstacles=[blocking_obstacle],
        profile="s_curve",
        max_speed=0.7,
        seed=42,
    )
    traj_b = planner.plan_collision_free_path(
        start_q,
        goal_q,
        obstacles=[blocking_obstacle],
        profile="s_curve",
        max_speed=0.7,
        seed=42,
    )

    # Deterministic seeded RRT-Connect produces identical trajectories.
    assert traj_a.duration_s == pytest.approx(traj_b.duration_s)
    assert len(traj_a.points) == len(traj_b.points)
    assert planner.analyze(traj_a).passed is True

    # Every single 50 Hz frame keeps all arm links outside the obstacle sphere.
    for pt in traj_a.points:
        q_map = dict(zip(traj_a.joint_names, pt.positions, strict=True))
        pts = solver.link_positions(q_map)
        for p in pts[1:]:
            dx = p[0] - blocking_obstacle.position[0]
            dy = p[1] - blocking_obstacle.position[1]
            dz = p[2] - blocking_obstacle.position[2]
            assert (dx * dx + dy * dy + dz * dz) ** 0.5 >= blocking_obstacle.radius_m - 1e-3

    # Failure path: obstacle engulfing the goal state fails closed with MotionCollisionError.
    goal_pose = solver.solve_fk(goal_q)
    goal_blocker = WorkspaceObstacle(
        name="goal_blocker",
        position=(goal_pose.x, goal_pose.y, goal_pose.z),
        radius_m=0.09,
    )
    with pytest.raises(MotionCollisionError):
        planner.plan_collision_free_path(start_q, goal_q, obstacles=[goal_blocker])

    with pytest.raises(MotionLimitViolationError):
        WorkspaceObstacle(name="", position=(0.0, 0.0, 0.1), radius_m=0.05)
    with pytest.raises(MotionLimitViolationError):
        WorkspaceObstacle(name="bad_r", position=(0.0, 0.0, 0.1), radius_m=-0.01)
