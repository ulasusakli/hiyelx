"""Built-in reference Robot Design packages (starting with canonical SO-101 arm)."""

from __future__ import annotations

from pathlib import Path

from hiyelx.design.models import (
    AssetVisibility,
    KinematicGroupSpec,
    MountFrameSpec,
    RobotDesignManifest,
)
from hiyelx.design.package import LoadedRobotDesign, dump_manifest_yaml, load_robot_design

SO101_URDF_XML = """<?xml version="1.0"?>
<robot name="so101_arm">
  <link name="base_link">
    <inertial><mass value="0.65"/><origin xyz="0 0 0.03"/></inertial>
    <visual>
      <origin xyz="0 0 0.03"/>
      <geometry><cylinder radius="0.055" length="0.06"/></geometry>
    </visual>
    <collision>
      <origin xyz="0 0 0.03"/>
      <geometry><cylinder radius="0.055" length="0.06"/></geometry>
    </collision>
  </link>

  <link name="shoulder_link">
    <inertial><mass value="0.22"/><origin xyz="0 0 0.035"/></inertial>
    <visual>
      <origin xyz="0 0 0.035"/>
      <geometry><box size="0.05 0.045 0.07"/></geometry>
    </visual>
    <collision>
      <origin xyz="0 0 0.035"/>
      <geometry><box size="0.05 0.045 0.07"/></geometry>
    </collision>
  </link>
  <joint name="shoulder_pan" type="revolute">
    <parent link="base_link"/>
    <child link="shoulder_link"/>
    <origin xyz="0 0 0.062" rpy="0 0 0"/>
    <axis xyz="0 0 1"/>
    <limit lower="-2.0944" upper="2.0944" velocity="3.8" effort="1.9"/>
  </joint>

  <link name="upper_arm_link">
    <inertial><mass value="0.24"/><origin xyz="0 0 0.065"/></inertial>
    <visual>
      <origin xyz="0 0 0.065"/>
      <geometry><box size="0.036 0.034 0.13"/></geometry>
    </visual>
    <collision>
      <origin xyz="0 0 0.065"/>
      <geometry><box size="0.036 0.034 0.13"/></geometry>
    </collision>
  </link>
  <joint name="shoulder_lift" type="revolute">
    <parent link="shoulder_link"/>
    <child link="upper_arm_link"/>
    <origin xyz="0.030 0 0.055" rpy="0 0 0"/>
    <axis xyz="0 1 0"/>
    <limit lower="-1.5708" upper="1.5708" velocity="3.5" effort="2.2"/>
  </joint>

  <link name="lower_arm_link">
    <inertial><mass value="0.18"/><origin xyz="0 0 0.060"/></inertial>
    <visual>
      <origin xyz="0 0 0.060"/>
      <geometry><box size="0.032 0.030 0.12"/></geometry>
    </visual>
    <collision>
      <origin xyz="0 0 0.060"/>
      <geometry><box size="0.032 0.030 0.12"/></geometry>
    </collision>
  </link>
  <joint name="elbow_flex" type="revolute">
    <parent link="upper_arm_link"/>
    <child link="lower_arm_link"/>
    <origin xyz="0 0 0.116" rpy="0 0 0"/>
    <axis xyz="0 1 0"/>
    <limit lower="-1.7453" upper="1.7453" velocity="3.8" effort="1.8"/>
  </joint>

  <link name="wrist_link">
    <inertial><mass value="0.12"/><origin xyz="0 0 0.030"/></inertial>
    <visual>
      <origin xyz="0 0 0.030"/>
      <geometry><box size="0.028 0.028 0.06"/></geometry>
    </visual>
    <collision>
      <origin xyz="0 0 0.030"/>
      <geometry><box size="0.028 0.028 0.06"/></geometry>
    </collision>
  </link>
  <joint name="wrist_flex" type="revolute">
    <parent link="lower_arm_link"/>
    <child link="wrist_link"/>
    <origin xyz="0 0 0.112" rpy="0 0 0"/>
    <axis xyz="0 1 0"/>
    <limit lower="-1.6581" upper="1.6581" velocity="4.2" effort="1.2"/>
  </joint>

  <link name="wrist_roll_link">
    <inertial><mass value="0.09"/><origin xyz="0 0 0.025"/></inertial>
    <visual>
      <origin xyz="0 0 0.025"/>
      <geometry><cylinder radius="0.022" length="0.045"/></geometry>
    </visual>
    <collision>
      <origin xyz="0 0 0.025"/>
      <geometry><cylinder radius="0.022" length="0.045"/></geometry>
    </collision>
  </link>
  <joint name="wrist_roll" type="revolute">
    <parent link="wrist_link"/>
    <child link="wrist_roll_link"/>
    <origin xyz="0 0 0.061" rpy="0 0 0"/>
    <axis xyz="0 0 1"/>
    <limit lower="-2.7925" upper="2.7925" velocity="4.5" effort="1.0"/>
  </joint>

  <link name="jaw_link">
    <inertial><mass value="0.05"/><origin xyz="0.015 0 0.025"/></inertial>
    <visual>
      <origin xyz="0.015 0 0.025"/>
      <geometry><box size="0.012 0.022 0.055"/></geometry>
    </visual>
    <collision>
      <origin xyz="0.015 0 0.025"/>
      <geometry><box size="0.012 0.022 0.055"/></geometry>
    </collision>
  </link>
  <joint name="gripper_jaw" type="revolute">
    <parent link="wrist_roll_link"/>
    <child link="jaw_link"/>
    <origin xyz="0.020 0 0.045" rpy="0 0 0"/>
    <axis xyz="0 1 0"/>
    <limit lower="-0.15" upper="1.25" velocity="5.0" effort="0.9"/>
  </joint>

  <link name="tool0"/>
  <joint name="flange_to_tool0" type="fixed">
    <parent link="wrist_roll_link"/>
    <child link="tool0"/>
    <origin xyz="0 0 0.095" rpy="0 0 0"/>
  </joint>
</robot>
"""


def write_so101_reference_design(
    dest_dir: str | Path,
    *,
    visibility: AssetVisibility = "local",
    owner_workspace_id: str | None = None,
    author: str = "hiyelx",
) -> LoadedRobotDesign:
    """Write the canonical SO-101 5-DOF Arm + Jaw Gripper design package to ``dest_dir``."""
    out = Path(dest_dir).resolve()
    out.mkdir(parents=True, exist_ok=True)
    (out / "model.urdf").write_text(SO101_URDF_XML, encoding="utf-8")

    manifest = RobotDesignManifest(
        id="so101-arm",
        name="SO-101 Desktop Manipulator (5-DOF + Gripper)",
        version="1.0.0",
        archetype="arm",
        visibility=visibility,
        owner_workspace_id=owner_workspace_id,
        author=author,
        license="Apache-2.0",
        description=(
            "Canonical LeRobot-compatible 5-DOF desktop arm + single-jaw gripper "
            "ready for HIYELX Forge simulation and STS3215/MG996R bench calibration."
        ),
        urdf="model.urdf",
        floating_base=False,
        kinematic_groups={
            "arm": KinematicGroupSpec(
                joints=(
                    "shoulder_pan",
                    "shoulder_lift",
                    "elbow_flex",
                    "wrist_flex",
                    "wrist_roll",
                ),
                end_effector_link="tool0",
                role="manipulator",
            ),
            "gripper": KinematicGroupSpec(
                joints=("gripper_jaw",),
                end_effector_link="jaw_link",
                role="gripper",
            ),
        },
        mounts=(
            MountFrameSpec(
                name="wrist_camera_mount",
                parent_link="wrist_roll_link",
                origin_xyz=(0.032, 0.0, 0.025),
                origin_rpy=(0.0, 0.35, 0.0),
                accepted_categories=("vision",),
            ),
            MountFrameSpec(
                name="tool0",
                parent_link="wrist_roll_link",
                origin_xyz=(0.0, 0.0, 0.095),
                origin_rpy=(0.0, 0.0, 0.0),
                accepted_categories=("actuator", "feedback", "vision"),
            ),
        ),
        default_bindings={
            "shoulder_pan": "sim.servo",
            "shoulder_lift": "sim.servo",
            "elbow_flex": "sim.servo",
            "wrist_flex": "sim.servo",
            "wrist_roll": "sim.servo",
            "gripper_jaw": "sim.gripper",
        },
    )
    (out / "design.yaml").write_text(dump_manifest_yaml(manifest), encoding="utf-8")
    return load_robot_design(out)


BIMANUAL_STARTER_URDF_XML = """<?xml version="1.0"?>
<robot name="hiyelx_bimanual_starter">
  <link name="torso_link">
    <inertial><mass value="4.2"/><origin xyz="0 0 0.22"/></inertial>
    <visual>
      <origin xyz="0 0 0.22"/>
      <geometry><box size="0.16 0.26 0.44"/></geometry>
    </visual>
    <collision>
      <origin xyz="0 0 0.22"/>
      <geometry><box size="0.16 0.26 0.44"/></geometry>
    </collision>
  </link>

  <link name="left_upper_link">
    <inertial><mass value="0.32"/><origin xyz="0 0 0.08"/></inertial>
    <visual>
      <origin xyz="0 0 0.08"/>
      <geometry><cylinder radius="0.026" length="0.16"/></geometry>
    </visual>
    <collision>
      <origin xyz="0 0 0.08"/>
      <geometry><cylinder radius="0.026" length="0.16"/></geometry>
    </collision>
  </link>
  <joint name="left_shoulder_pitch" type="revolute">
    <parent link="torso_link"/>
    <child link="left_upper_link"/>
    <origin xyz="0.0 0.16 0.38" rpy="0 0 0"/>
    <axis xyz="0 1 0"/>
    <limit lower="-1.65" upper="1.65" velocity="3.2" effort="4.5"/>
  </joint>

  <link name="left_forearm_link">
    <inertial><mass value="0.20"/><origin xyz="0 0 0.07"/></inertial>
    <visual>
      <origin xyz="0 0 0.07"/>
      <geometry><cylinder radius="0.022" length="0.14"/></geometry>
    </visual>
    <collision>
      <origin xyz="0 0 0.07"/>
      <geometry><cylinder radius="0.022" length="0.14"/></geometry>
    </collision>
  </link>
  <joint name="left_elbow_flex" type="revolute">
    <parent link="left_upper_link"/>
    <child link="left_forearm_link"/>
    <origin xyz="0 0 0.16" rpy="0 0 0"/>
    <axis xyz="0 1 0"/>
    <limit lower="-1.75" upper="1.75" velocity="3.6" effort="3.0"/>
  </joint>

  <link name="right_upper_link">
    <inertial><mass value="0.32"/><origin xyz="0 0 0.08"/></inertial>
    <visual>
      <origin xyz="0 0 0.08"/>
      <geometry><cylinder radius="0.026" length="0.16"/></geometry>
    </visual>
    <collision>
      <origin xyz="0 0 0.08"/>
      <geometry><cylinder radius="0.026" length="0.16"/></geometry>
    </collision>
  </link>
  <joint name="right_shoulder_pitch" type="revolute">
    <parent link="torso_link"/>
    <child link="right_upper_link"/>
    <origin xyz="0.0 -0.16 0.38" rpy="0 0 0"/>
    <axis xyz="0 1 0"/>
    <limit lower="-1.65" upper="1.65" velocity="3.2" effort="4.5"/>
  </joint>

  <link name="right_forearm_link">
    <inertial><mass value="0.20"/><origin xyz="0 0 0.07"/></inertial>
    <visual>
      <origin xyz="0 0 0.07"/>
      <geometry><cylinder radius="0.022" length="0.14"/></geometry>
    </visual>
    <collision>
      <origin xyz="0 0 0.07"/>
      <geometry><cylinder radius="0.022" length="0.14"/></geometry>
    </collision>
  </link>
  <joint name="right_elbow_flex" type="revolute">
    <parent link="right_upper_link"/>
    <child link="right_forearm_link"/>
    <origin xyz="0 0 0.16" rpy="0 0 0"/>
    <axis xyz="0 1 0"/>
    <limit lower="-1.75" upper="1.75" velocity="3.6" effort="3.0"/>
  </joint>
</robot>
"""


def write_bimanual_starter_design(
    dest_dir: str | Path,
    *,
    visibility: AssetVisibility = "community",
    owner_workspace_id: str | None = None,
    author: str = "hiyelx",
) -> LoadedRobotDesign:
    """Write a branching Dual-Arm Bimanual reference Robot Design package to ``dest_dir``."""
    out = Path(dest_dir).resolve()
    out.mkdir(parents=True, exist_ok=True)
    (out / "model.urdf").write_text(BIMANUAL_STARTER_URDF_XML, encoding="utf-8")

    manifest = RobotDesignManifest(
        id="hiyelx-bimanual-starter",
        name="HIYELX Dual-Arm Bimanual Starter (4-DOF)",
        version="1.0.0",
        archetype="bimanual",
        visibility=visibility,
        owner_workspace_id=owner_workspace_id,
        author=author,
        license="Apache-2.0",
        description=(
            "Branching dual-arm URDF starter validating multi-chain kinematics, "
            "head vision mount, and bimanual HIYELX Forge physics."
        ),
        urdf="model.urdf",
        floating_base=False,
        kinematic_groups={
            "arm_left": KinematicGroupSpec(
                joints=("left_shoulder_pitch", "left_elbow_flex"),
                end_effector_link="left_forearm_link",
                role="manipulator",
            ),
            "arm_right": KinematicGroupSpec(
                joints=("right_shoulder_pitch", "right_elbow_flex"),
                end_effector_link="right_forearm_link",
                role="manipulator",
            ),
        },
        mounts=(
            MountFrameSpec(
                name="head_camera_mount",
                parent_link="torso_link",
                origin_xyz=(0.085, 0.0, 0.44),
                origin_rpy=(0.0, 0.25, 0.0),
                accepted_categories=("vision",),
            ),
            MountFrameSpec(
                name="left_tool0",
                parent_link="left_forearm_link",
                origin_xyz=(0.0, 0.0, 0.14),
                accepted_categories=("actuator", "feedback"),
            ),
            MountFrameSpec(
                name="right_tool0",
                parent_link="right_forearm_link",
                origin_xyz=(0.0, 0.0, 0.14),
                accepted_categories=("actuator", "feedback"),
            ),
        ),
        default_bindings={
            "left_shoulder_pitch": "sim.servo",
            "left_elbow_flex": "sim.servo",
            "right_shoulder_pitch": "sim.servo",
            "right_elbow_flex": "sim.servo",
        },
    )
    (out / "design.yaml").write_text(dump_manifest_yaml(manifest), encoding="utf-8")
    return load_robot_design(out)
