from __future__ import annotations

from pathlib import Path

import pytest

from hiyelx.kinematics import (
    HIYELXSolver,
    InvalidKinematicsInputError,
    JointLimitViolationError,
    JointTarget,
    KinematicChain,
    Pose,
    SelfCollisionError,
    UnreachablePoseError,
    URDFParseError,
    check_reachability,
    solve_fk,
    solve_ik,
)
from hiyelx.project import init_robot_project


@pytest.mark.parametrize("template,expected_dof", [("4-dof-arm", 4), ("6-dof-arm", 6)])
def test_urdf_fk_ik_round_trip_and_under_5ms_budget(
    tmp_path: Path,
    template: str,
    expected_dof: int,
) -> None:
    project = init_robot_project(
        tmp_path / template,
        project_name=f"Kin {template}",
        template=template,
    )
    solver = HIYELXSolver.from_project(project.config_path)
    chain = solver.chain
    assert chain.dof == expected_dof

    seed = {
        spec.name: spec.limit.lower_rad + 0.35 * (spec.limit.upper_rad - spec.limit.lower_rad)
        for spec in chain.joints
    }
    target_pose = solver.solve_fk(seed)
    assert isinstance(target_pose, Pose)

    # Position IK converges within 1 mm & < 5 ms with positive manipulability.
    result = solver.solve_ik(target_pose, avoid_collision=True)
    assert result.converged is True
    assert result.reachable is True
    assert result.self_collision is False
    assert result.position_error_m <= 1e-3
    assert result.solve_time_ms < 5.0
    assert result.manipulability > 0.0
    assert result.condition_number >= 1.0

    # Full pose analysis returns Jacobian, manipulability, clearance, and margins.
    jac = solver.compute_jacobian(result.joint_target)
    assert len(jac) == 6
    assert len(jac[0]) == expected_dof
    analysis = solver.analyze_pose(result.joint_target)
    assert analysis.manipulability > 0.0
    assert analysis.clearance.min_clearance_mm > 0.0
    assert analysis.min_limit_margin_rad >= 0.0

    fk_check = solve_fk(chain, result.joint_target)
    assert fk_check.distance_to(target_pose) <= 1e-3
    assert solve_ik(chain, target_pose).converged is True

    reach = check_reachability(chain, target_pose)
    assert reach.reachable is True
    assert reach.self_collision is False
    assert reach.manipulability > 0.0


def test_full_6dof_se3_ik_matches_position_and_orientation(tmp_path: Path) -> None:
    project = init_robot_project(tmp_path / "arm6", project_name="Arm6", template="6-dof-arm")
    solver = HIYELXSolver.from_project(project.config_path)
    target_q = {
        "joint_1": 0.45,
        "joint_2": -0.55,
        "joint_3": 0.85,
        "joint_4": 0.30,
        "joint_5": -0.40,
        "joint_6": 0.25,
    }
    target_pose = solver.solve_fk(target_q)
    near_seed = {name: val - 0.15 for name, val in target_q.items()}

    se3 = solver.solve_ik(
        target_pose,
        initial_joints=near_seed,
        orientation_weight=0.25,
        position_tolerance_m=1e-3,
        orientation_tolerance_rad=0.02,
        avoid_collision=True,
    )
    assert se3.converged is True
    assert se3.position_error_m <= 1e-3
    assert se3.orientation_error_rad <= 0.02


def test_unreachable_pose_limit_violation_and_urdf_failure_paths(tmp_path: Path) -> None:
    project = init_robot_project(tmp_path / "arm4", project_name="Arm4", template="4-dof-arm")
    chain = KinematicChain.from_urdf_file(project.urdf_path)
    solver = HIYELXSolver(chain)

    far_pose = Pose(x=5.0, y=5.0, z=5.0)
    reach = solver.check_reachability(far_pose)
    assert reach.reachable is False
    assert reach.reason is not None

    with pytest.raises(UnreachablePoseError):
        solver.solve_ik(far_pose, raise_on_failure=True)

    out_of_range = chain.default_joint_positions()
    out_of_range["base_yaw"] = 10.0
    with pytest.raises(JointLimitViolationError):
        solver.solve_fk(JointTarget(out_of_range))

    with pytest.raises(InvalidKinematicsInputError):
        Pose(x=float("nan"), y=0.0, z=0.0)

    with pytest.raises(URDFParseError):
        KinematicChain.from_urdf_xml("<not-a-robot/>")


def test_self_collision_clearance_reports_closest_link_pair() -> None:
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
    chain = KinematicChain.from_urdf_xml(folding_urdf)
    solver = HIYELXSolver(chain, min_self_collision_clearance_m=0.03)

    straight = {"j1": 0.0, "j2": 0.0, "j3": 0.0}
    folded = {"j1": 0.0, "j2": 3.14159, "j3": 0.0}
    c_straight = solver.compute_clearance(straight)
    c_folded = solver.compute_clearance(folded)
    assert c_straight.colliding is False
    assert c_straight.min_clearance_mm > 30.0
    assert c_folded.colliding is True
    assert c_folded.closest_pair == ("link_1", "ee_link")

    folded_pose = solver.solve_fk(folded)
    with pytest.raises(SelfCollisionError):
        solver.solve_ik(
            folded_pose,
            initial_joints=folded,
            multi_seed=False,
            avoid_collision=True,
            raise_on_failure=True,
        )


def test_industrial_templates_parse_tool0_flange_and_have_valid_wrist_jacobian(
    tmp_path: Path,
) -> None:
    # 4-DOF arm parses terminal fixed flange_to_tool0 so wrist_pitch has real TCP leverage.
    proj4 = init_robot_project(
        tmp_path / "arm4_tool0", project_name="Arm4 Tool0", template="4-dof-arm"
    )
    solver4 = HIYELXSolver.from_project(proj4.config_path)
    assert solver4.chain.end_effector_link == "tool0"
    assert solver4.chain.tool_offset_xyz == (0.0, 0.0, 0.068)
    ready4 = {"base_yaw": 0.35, "shoulder_pitch": 0.62, "elbow_pitch": 1.08, "wrist_pitch": 0.92}
    p4_a = solver4.solve_fk(ready4)
    p4_b = solver4.solve_fk({**ready4, "wrist_pitch": 1.62})
    assert p4_a.distance_to(p4_b) > 0.03
    jac4 = solver4.compute_jacobian(ready4)
    wrist_lin_norm4 = (jac4[0][3] ** 2 + jac4[1][3] ** 2 + jac4[2][3] ** 2) ** 0.5
    assert wrist_lin_norm4 > 0.04

    # 6-DOF arm uses industrial Z-Y-Y-Z-Y-Z axes (joint_4 inline forearm roll) + tool0 flange.
    proj6 = init_robot_project(
        tmp_path / "arm6_tool0", project_name="Arm6 Tool0", template="6-dof-arm"
    )
    solver6 = HIYELXSolver.from_project(proj6.config_path)
    assert solver6.chain.end_effector_link == "tool0"
    assert solver6.chain.tool_offset_xyz == (0.0, 0.0, 0.075)
    assert [j.axis_xyz for j in solver6.chain.joints] == [
        (0.0, 0.0, 1.0),
        (0.0, 1.0, 0.0),
        (0.0, 1.0, 0.0),
        (0.0, 0.0, 1.0),
        (0.0, 1.0, 0.0),
        (0.0, 0.0, 1.0),
    ]
    ready6 = {
        "joint_1": 0.0,
        "joint_2": 0.42,
        "joint_3": 1.05,
        "joint_4": 0.0,
        "joint_5": 0.78,
        "joint_6": 0.0,
    }
    p6_a = solver6.solve_fk(ready6)
    p6_b = solver6.solve_fk({**ready6, "joint_5": 1.48})
    assert p6_a.distance_to(p6_b) > 0.04
    jac6 = solver6.compute_jacobian(ready6)
    wrist_lin_norm6 = (jac6[0][4] ** 2 + jac6[1][4] ** 2 + jac6[2][4] ** 2) ** 0.5
    assert wrist_lin_norm6 > 0.05
