"""Unit & integration tests for P2.2 multi-limb/bimanual kinematics, motion, and policy safety."""

from __future__ import annotations

from math import pi, radians
from pathlib import Path

import pytest

from hiyelx.config.v2.loader import load_robot_config_from_str
from hiyelx.core import ComponentRegistry
from hiyelx.design import (
    dump_robot_config_v2_yaml,
    generate_bound_robot_config,
    write_bimanual_starter_design,
)
from hiyelx.kinematics import (
    HIYELXSolver,
    InvalidKinematicsInputError,
    JointTarget,
    MultiLimbKinematics,
)
from hiyelx.motion import (
    HiyelxMotionService,
    MotionCollisionError,
    MotionConstraints,
    RuntimeMotionExecutor,
)
from hiyelx.policy import (
    MultiLimbPolicyShield,
    PolicyActionChunk,
    PolicyObservation,
    PolicyShield,
    PolicyShieldConfig,
)
from hiyelx.presets.sim import SimServo, register_sim_presets
from hiyelx.runtime import RuntimeManager
from hiyelx.simulation import (
    SimulationCommand,
    is_mujoco_available,
)
from hiyelx.simulation.forge import HIYELXForgeBackend

# Dual-arm 6-DOF URDF with shoulder roll (X axis) so left & right arms can cross midline (y=0)
# and test true cross-arm self-collision detection, planning rejection, and PolicyShield safe_stop.
DUAL_ARM_CROSSING_URDF_XML = """<?xml version="1.0"?>
<robot name="hiyelx_dual_arm_6dof">
  <link name="torso_link">
    <collision>
      <origin xyz="0 0 0.22"/>
      <geometry><box size="0.14 0.22 0.44"/></geometry>
    </collision>
  </link>

  <link name="left_shoulder_hub"/>
  <joint name="left_shoulder_roll" type="revolute">
    <parent link="torso_link"/>
    <child link="left_shoulder_hub"/>
    <origin xyz="0.0 0.16 0.38" rpy="0 0 0"/>
    <axis xyz="1 0 0"/>
    <limit lower="-1.4" upper="1.4" velocity="3.2" effort="4.5"/>
  </joint>

  <link name="left_upper_link">
    <collision>
      <origin xyz="0 0 0.08"/>
      <geometry><cylinder radius="0.024" length="0.16"/></geometry>
    </collision>
  </link>
  <joint name="left_shoulder_pitch" type="revolute">
    <parent link="left_shoulder_hub"/>
    <child link="left_upper_link"/>
    <origin xyz="0 0 0" rpy="0 0 0"/>
    <axis xyz="0 1 0"/>
    <limit lower="-1.6" upper="1.6" velocity="3.2" effort="4.5"/>
  </joint>

  <link name="left_forearm_link">
    <collision>
      <origin xyz="0 0 0.08"/>
      <geometry><cylinder radius="0.022" length="0.16"/></geometry>
    </collision>
  </link>
  <joint name="left_elbow_flex" type="revolute">
    <parent link="left_upper_link"/>
    <child link="left_forearm_link"/>
    <origin xyz="0 0 0.16" rpy="0 0 0"/>
    <axis xyz="0 1 0"/>
    <limit lower="-1.7" upper="1.7" velocity="3.6" effort="3.0"/>
  </joint>

  <link name="right_shoulder_hub"/>
  <joint name="right_shoulder_roll" type="revolute">
    <parent link="torso_link"/>
    <child link="right_shoulder_hub"/>
    <origin xyz="0.0 -0.16 0.38" rpy="0 0 0"/>
    <axis xyz="1 0 0"/>
    <limit lower="-1.4" upper="1.4" velocity="3.2" effort="4.5"/>
  </joint>

  <link name="right_upper_link">
    <collision>
      <origin xyz="0 0 0.08"/>
      <geometry><cylinder radius="0.024" length="0.16"/></geometry>
    </collision>
  </link>
  <joint name="right_shoulder_pitch" type="revolute">
    <parent link="right_shoulder_hub"/>
    <child link="right_upper_link"/>
    <origin xyz="0 0 0" rpy="0 0 0"/>
    <axis xyz="0 1 0"/>
    <limit lower="-1.6" upper="1.6" velocity="3.2" effort="4.5"/>
  </joint>

  <link name="right_forearm_link">
    <collision>
      <origin xyz="0 0 0.08"/>
      <geometry><cylinder radius="0.022" length="0.16"/></geometry>
    </collision>
  </link>
  <joint name="right_elbow_flex" type="revolute">
    <parent link="right_upper_link"/>
    <child link="right_forearm_link"/>
    <origin xyz="0 0 0.16" rpy="0 0 0"/>
    <axis xyz="0 1 0"/>
    <limit lower="-1.7" upper="1.7" velocity="3.6" effort="3.0"/>
  </joint>
</robot>
"""


def test_bimanual_starter_multilimb_kinematics_and_from_design(tmp_path: Path) -> None:
    design = write_bimanual_starter_design(tmp_path / "bimanual")
    ml = MultiLimbKinematics.from_design(design)

    assert ml.group_names == ("arm_left", "arm_right")
    assert ml.manipulator_group_names == ("arm_left", "arm_right")
    assert ml.is_multi_limb is True
    assert ml.joint_names == (
        "left_shoulder_yaw",
        "left_shoulder_pitch",
        "left_elbow_pitch",
        "left_wrist_pitch",
        "right_shoulder_yaw",
        "right_shoulder_pitch",
        "right_elbow_pitch",
        "right_wrist_pitch",
    )

    left_solver = HIYELXSolver.from_design(design, group_name="arm_left")
    right_solver = HIYELXSolver.from_design(design, group_name="arm_right")

    left_pose = left_solver.solve_fk(
        {
            "left_shoulder_yaw": 0.0,
            "left_shoulder_pitch": 0.0,
            "left_elbow_pitch": 0.0,
            "left_wrist_pitch": 0.0,
        }
    )
    right_pose = right_solver.solve_fk(
        {
            "right_shoulder_yaw": 0.0,
            "right_shoulder_pitch": 0.0,
            "right_elbow_pitch": 0.0,
            "right_wrist_pitch": 0.0,
        }
    )
    assert left_pose.y == pytest.approx(0.188, abs=1e-5)
    assert right_pose.y == pytest.approx(-0.188, abs=1e-5)
    assert left_pose.z == pytest.approx(right_pose.z, abs=1e-5)

    # Clear upright pose has generous surface clearance across torso & opposite arm
    clear = ml.compute_cross_branch_clearance(ml.default_joint_positions())
    assert clear.colliding is False
    assert clear.min_clearance_m > 0.03

    # Unknown group fails closed with explicit error
    with pytest.raises(InvalidKinematicsInputError, match="unknown kinematic group"):
        ml.solver_for_group("arm_center")
    with pytest.raises(InvalidKinematicsInputError, match="unknown kinematic group"):
        HIYELXSolver.from_design(design, group_name="arm_center")

    # Config limit merge respects explicit bind_to joint overrides
    cfg = load_robot_config_from_str(
        """
schema_version: "2"
robot:
  id: bimanual-bench
  name: Bimanual Bench
  design_ref: community/hiyelx/laocoon-b8@1.0.0
components:
  - id: motor_l1
    category: actuator
    model: sim.servo
    bind_to:
      joint: left_shoulder_pitch
    settings:
      min_angle_deg: -60
      max_angle_deg: 60
      max_torque_nm: 6.5
"""
    )
    bound_left = HIYELXSolver.from_design(design, group_name="arm_left", config=cfg)
    pitch_spec = bound_left.chain.joints[1]
    assert pitch_spec.name == "left_shoulder_pitch"
    assert pitch_spec.limit.lower_rad == pytest.approx(-pi / 3.0, abs=1e-4)
    assert pitch_spec.limit.upper_rad == pytest.approx(pi / 3.0, abs=1e-4)
    assert pitch_spec.limit.max_effort_nm == pytest.approx(6.5, abs=1e-4)


def test_cross_branch_self_collision_detection_dual_arm() -> None:
    ml = MultiLimbKinematics.from_urdf_xml(
        DUAL_ARM_CROSSING_URDF_XML,
        min_self_collision_clearance_m=0.02,
    )
    assert ml.group_names == ("arm_left", "arm_right")
    assert ml.is_multi_limb is True

    # Upright arms at y=+0.16 and y=-0.16 are >250 mm apart
    safe_q = ml.default_joint_positions()
    safe_report = ml.compute_cross_branch_clearance(safe_q)
    assert safe_report.colliding is False
    assert safe_report.min_clearance_m > 0.05

    # Rotate left arm inward (+X roll tilts +Z toward -Y) and right arm inward (-X roll -> +Y)
    colliding_q = {
        "left_shoulder_roll": 0.95,
        "left_shoulder_pitch": 0.0,
        "left_elbow_flex": 0.0,
        "right_shoulder_roll": -0.95,
        "right_shoulder_pitch": 0.0,
        "right_elbow_flex": 0.0,
    }
    hit = ml.compute_cross_branch_clearance(colliding_q)
    assert hit.colliding is True
    assert hit.closest_pair is not None
    pair_set = set(hit.closest_pair)
    assert any(name.startswith("left_") for name in pair_set)
    assert any(name.startswith("right_") for name in pair_set)
    assert hit.min_clearance_m < 0.02


def test_single_group_motion_service_respects_held_sibling_arm() -> None:
    ml = MultiLimbKinematics.from_urdf_xml(
        DUAL_ARM_CROSSING_URDF_XML,
        min_self_collision_clearance_m=0.02,
    )
    # Park right arm pitched forward (clear of torso) and rolled inward toward midline y=0
    right_parked = {
        "right_shoulder_roll": -0.75,
        "right_shoulder_pitch": 0.65,
        "right_elbow_flex": 0.2,
    }
    svc_left = HiyelxMotionService(
        ml.solver_for_group("arm_left"),
        multi_limb=ml,
        sibling_joint_positions=right_parked,
    )

    start_left = JointTarget(
        {
            "left_shoulder_roll": -0.35,
            "left_shoulder_pitch": 0.65,
            "left_elbow_flex": 0.2,
        }
    )

    # Goal reaching inward into parked right arm MUST fail closed
    colliding_goal = JointTarget(
        {
            "left_shoulder_roll": 0.75,
            "left_shoulder_pitch": 0.65,
            "left_elbow_flex": 0.2,
        }
    )
    with pytest.raises(MotionCollisionError, match="cross-branch self-collision"):
        svc_left.plan_move(
            start_left,
            colliding_goal,
            constraints=MotionConstraints(obstacle_margin_m=0.02),
            profile="s_curve",
        )

    # Safe outward goal clears both torso and parked right arm cleanly
    safe_goal = JointTarget(
        {
            "left_shoulder_roll": -0.6,
            "left_shoulder_pitch": 0.8,
            "left_elbow_flex": 0.35,
        }
    )
    snap = svc_left.plan_move(
        start_left,
        safe_goal,
        constraints=MotionConstraints(obstacle_margin_m=0.02),
        profile="s_curve",
    )
    assert snap.verify_signature() is True
    assert snap.report.passed is True


@pytest.mark.asyncio
async def test_synchronized_bimanual_move_executes_on_runtime_and_forge(tmp_path: Path) -> None:
    design = write_bimanual_starter_design(tmp_path / "bimanual")
    ml = MultiLimbKinematics.from_design(design)

    snapshot = HiyelxMotionService.plan_multi_group_move(
        ml,
        group_starts={
            "arm_left": JointTarget(
                {
                    "left_shoulder_yaw": -0.15,
                    "left_shoulder_pitch": 0.55,
                    "left_elbow_pitch": 0.55,
                    "left_wrist_pitch": 0.45,
                }
            ),
            "arm_right": JointTarget(
                {
                    "right_shoulder_yaw": 0.15,
                    "right_shoulder_pitch": 0.45,
                    "right_elbow_pitch": 0.55,
                    "right_wrist_pitch": 0.45,
                }
            ),
        },
        group_goals={
            "arm_left": JointTarget(
                {
                    "left_shoulder_yaw": -0.35,
                    "left_shoulder_pitch": 0.75,
                    "left_elbow_pitch": 0.70,
                    "left_wrist_pitch": 0.60,
                }
            ),
            "arm_right": JointTarget(
                {
                    "right_shoulder_yaw": 0.35,
                    "right_shoulder_pitch": 0.65,
                    "right_elbow_pitch": 0.70,
                    "right_wrist_pitch": 0.55,
                }
            ),
        },
        constraints=MotionConstraints(obstacle_margin_m=0.015),
        profile="s_curve",
    )

    assert snapshot.verify_signature() is True
    assert snapshot.report.passed is True
    assert snapshot.trajectory.joint_names == (
        "left_shoulder_yaw",
        "left_shoulder_pitch",
        "left_elbow_pitch",
        "left_wrist_pitch",
        "right_shoulder_yaw",
        "right_shoulder_pitch",
        "right_elbow_pitch",
        "right_wrist_pitch",
    )
    gate_names = {g.name for g in snapshot.report.gates}
    assert {"group:arm_left", "group:arm_right", "cross_branch_clearance"} <= gate_names

    # Execute synchronized snapshot on RuntimeManager with P2.1 calibration on right_shoulder_pitch
    bound_cfg = generate_bound_robot_config(
        design,
        robot_id="bimanual-sync-bench",
        robot_name="Bimanual Sync Bench",
    )
    yaml_text = dump_robot_config_v2_yaml(bound_cfg)
    yaml_text = yaml_text.replace(
        "  - id: right_shoulder_pitch\n",
        "  - id: right_shoulder_pitch\n"
        "    calibration:\n"
        "      zero_offset_rad: 0.12\n"
        "      direction: -1\n"
        "      trim_rad: -0.02\n",
    )
    cfg = load_robot_config_from_str(yaml_text)
    registry = ComponentRegistry()
    register_sim_presets(registry)
    manager = RuntimeManager(cfg, registry)
    await manager.start()
    try:
        executor = RuntimeMotionExecutor(manager, max_tracking_error_rad=0.25)
        report = await executor.execute_snapshot(snapshot)
        assert report.completed is True
        assert report.safe_stop_triggered is False
        assert report.executed_frames == len(snapshot.trajectory.points)

        # Verify right_shoulder_pitch hardware servo applied calibration:
        # q_hw = -1 * (0.65) + 0.12 - 0.02 = -0.55 rad
        res_cal = manager.resolve_joint_binding("right_shoulder_pitch")
        assert res_cal is not None
        servo, cal = res_cal
        assert isinstance(servo, SimServo)
        logical_achieved = cal.hardware_to_logical_rad(radians(servo.angle_deg))
        assert logical_achieved == pytest.approx(0.65, abs=0.05)
    finally:
        await manager.shutdown()

    # Also verify synchronized bimanual trajectory runs cleanly in HIYELX Forge (MuJoCo)
    if is_mujoco_available():
        forge = HIYELXForgeBackend(cfg, design=design)
        first_positions = snapshot.trajectory.points[0].positions
        initial_map = dict(zip(snapshot.trajectory.joint_names, first_positions, strict=True))
        forge.set_joint_positions_direct(initial_map)
        for pt in snapshot.trajectory.points:
            targets = dict(zip(snapshot.trajectory.joint_names, pt.positions, strict=True))
            forge.write_command(SimulationCommand(joint_targets_rad=targets))
            forge.step(snapshot.trajectory.dt_s)
        final_state = forge.read_state()
        assert final_state.joint_by_name("left_shoulder_pitch").position_rad == pytest.approx(
            0.75, abs=0.12
        )
        assert final_state.joint_by_name("right_shoulder_pitch").position_rad == pytest.approx(
            0.65, abs=0.12
        )


def test_synchronized_multi_group_move_fails_closed_on_collision() -> None:
    ml = MultiLimbKinematics.from_urdf_xml(
        DUAL_ARM_CROSSING_URDF_XML,
        min_self_collision_clearance_m=0.02,
    )

    # Case 1: Colliding goal poses fail closed immediately
    with pytest.raises(MotionCollisionError, match="multi-group goal pose"):
        HiyelxMotionService.plan_multi_group_move(
            ml,
            group_starts={
                "arm_left": JointTarget(
                    {
                        "left_shoulder_roll": -0.3,
                        "left_shoulder_pitch": 0.65,
                        "left_elbow_flex": 0.2,
                    }
                ),
                "arm_right": JointTarget(
                    {
                        "right_shoulder_roll": 0.3,
                        "right_shoulder_pitch": 0.65,
                        "right_elbow_flex": 0.2,
                    }
                ),
            },
            group_goals={
                "arm_left": JointTarget(
                    {
                        "left_shoulder_roll": 0.85,
                        "left_shoulder_pitch": 0.65,
                        "left_elbow_flex": 0.2,
                    }
                ),
                "arm_right": JointTarget(
                    {
                        "right_shoulder_roll": -0.85,
                        "right_shoulder_pitch": 0.65,
                        "right_elbow_flex": 0.2,
                    }
                ),
            },
            constraints=MotionConstraints(obstacle_margin_m=0.02),
            profile="s_curve",
        )

    # Case 2: Safe start (left arm high, right arm low — well clear of torso and each other)
    # AND safe goal (left arm low, right arm high), sweeping simultaneously through the exact
    # same midline point at t ≈ 0.5 -> fail closed!
    with pytest.raises(MotionCollisionError, match="synchronized cross-branch self-collision"):
        HiyelxMotionService.plan_multi_group_move(
            ml,
            group_starts={
                "arm_left": JointTarget(
                    {
                        "left_shoulder_roll": 0.85,
                        "left_shoulder_pitch": 0.35,
                        "left_elbow_flex": 0.25,
                    }
                ),
                "arm_right": JointTarget(
                    {
                        "right_shoulder_roll": -0.85,
                        "right_shoulder_pitch": 1.15,
                        "right_elbow_flex": 0.25,
                    }
                ),
            },
            group_goals={
                "arm_left": JointTarget(
                    {
                        "left_shoulder_roll": 0.85,
                        "left_shoulder_pitch": 1.15,
                        "left_elbow_flex": 0.25,
                    }
                ),
                "arm_right": JointTarget(
                    {
                        "right_shoulder_roll": -0.85,
                        "right_shoulder_pitch": 0.35,
                        "right_elbow_flex": 0.25,
                    }
                ),
            },
            constraints=MotionConstraints(obstacle_margin_m=0.02),
            profile="s_curve",
        )


def test_policy_shield_and_multilimb_policy_shield_block_cross_arm_collision() -> None:
    ml = MultiLimbKinematics.from_urdf_xml(
        DUAL_ARM_CROSSING_URDF_XML,
        min_self_collision_clearance_m=0.02,
    )
    cfg = PolicyShieldConfig(
        min_clearance_m=0.02,
        min_manipulability=0.0,
        workspace_z_min_m=0.0,
    )

    # 1. Single-group PolicyShield reads live sibling angles from full-robot observation
    left_shield = PolicyShield(
        ml.solver_for_group("arm_left"),
        config=cfg,
        multi_limb=ml,
    )
    obs_with_right_inward = PolicyObservation(
        timestamp_s=0.0,
        joint_names=ml.joint_names,
        joint_positions_rad=(0.88, 0.25, 0.25, -0.95, 0.25, 0.25),
        joint_velocities_rad_s=(0.0,) * 6,
        joint_torques_nm=(0.2,) * 6,
    )
    # Stepping left_shoulder_roll further inward (+0.93) collides with right arm at -0.95
    colliding_left_chunk = PolicyActionChunk(
        joint_names=("left_shoulder_roll", "left_shoulder_pitch", "left_elbow_flex"),
        actions_rad=((0.93, 0.25, 0.25),),
        dt_s=0.02,
        policy_id="test.left_arm",
    )
    eval_left_hit = left_shield.evaluate(colliding_left_chunk, obs_with_right_inward)
    assert eval_left_hit.verdict == "safe_stop"
    assert eval_left_hit.safe_action_rad is None
    assert any(v.code == "collision_clearance" for v in eval_left_hit.violations)

    # 2. MultiLimbPolicyShield validates synchronized 6-DOF bimanual chunks
    bi_shield = MultiLimbPolicyShield(ml, config=cfg)

    obs_spread = PolicyObservation(
        timestamp_s=0.0,
        joint_names=ml.joint_names,
        joint_positions_rad=(-0.2, 0.55, 0.3, 0.2, 0.55, 0.3),
        joint_velocities_rad_s=(0.0,) * 6,
        joint_torques_nm=(0.2,) * 6,
    )
    safe_chunk = PolicyActionChunk(
        joint_names=ml.joint_names,
        actions_rad=((-0.205, 0.554, 0.304, 0.205, 0.554, 0.304),),
        dt_s=0.02,
        policy_id="test.bimanual_vla",
    )
    eval_ok = bi_shield.evaluate(safe_chunk, obs_spread)
    assert eval_ok.verdict == "allow"
    assert eval_ok.safe_action_rad is not None
    assert len(eval_ok.safe_action_rad) == 6

    # Both arms converge into collision on the next step -> fail-closed safe_stop
    obs_near_midline = PolicyObservation(
        timestamp_s=0.02,
        joint_names=ml.joint_names,
        joint_positions_rad=(0.82, 0.65, 0.2, -0.82, 0.65, 0.2),
        joint_velocities_rad_s=(0.0,) * 6,
        joint_torques_nm=(0.2,) * 6,
    )
    colliding_bi_chunk = PolicyActionChunk(
        joint_names=ml.joint_names,
        actions_rad=((0.825, 0.65, 0.2, -0.825, 0.65, 0.2),),
        dt_s=0.02,
        policy_id="test.bimanual_vla",
    )
    eval_bi_hit = bi_shield.evaluate(colliding_bi_chunk, obs_near_midline)
    assert eval_bi_hit.verdict == "safe_stop"
    assert eval_bi_hit.safe_action_rad is None
    assert any(
        v.code == "collision_clearance" and "cross-branch" in v.message
        for v in eval_bi_hit.violations
    )
