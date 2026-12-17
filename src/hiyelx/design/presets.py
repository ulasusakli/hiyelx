"""Curated @hiyelx Verified Robot Design packages (Community publisher: ``@hiyelx``).

HIYELX v2.0 Flagship Robotics Lineup — zero-axis-shift URDF + manifest parity across
Python ``MultiLimbKinematics``, 500 Hz ``HIYELX Forge`` (MuJoCo), and Studio 3D WebGL:

1. ``community/hiyelx/discobolus-a6@1.0.0``  — HIYELX Discobolus A6 (6-DOF Industrial Arm)
2. ``community/hiyelx/kouros-s5@1.0.0``      — HIYELX Kouros S5 (5-DOF Desktop Arm + Jaw)
3. ``community/hiyelx/laocoon-b8@1.0.0``     — HIYELX Laocoon B8 (2x4-DOF Bimanual Workstation)
4. ``community/hiyelx/lagari-r2@1.0.0``      — HIYELX Lagari R2 (Autonomous Mobile Robot / AMR)
5. ``community/hiyelx/hera-m6@1.0.0``        — HIYELX Hera M6 (Mobile Manipulator: AMR + 6-DOF Arm)
"""

from __future__ import annotations

from pathlib import Path

from hiyelx.design.models import (
    AssetVisibility,
    KinematicGroupSpec,
    MountFrameSpec,
    RobotDesignManifest,
)
from hiyelx.design.package import LoadedRobotDesign, dump_manifest_yaml, load_robot_design

APOLLO_G2_URDF_XML = """<?xml version="1.0"?>
<robot name="hiyelx_apollo_g2">
  <link name="base_link">
    <inertial><mass value="1.20"/><origin xyz="0 0 0.026"/></inertial>
    <visual>
      <origin xyz="0 0 0.026"/>
      <geometry><cylinder radius="0.065" length="0.052"/></geometry>
    </visual>
    <collision>
      <origin xyz="0 0 0.026"/>
      <geometry><cylinder radius="0.065" length="0.052"/></geometry>
    </collision>
  </link>

  <link name="pan_yoke_link">
    <inertial><mass value="0.32"/><origin xyz="0 0 0.043"/></inertial>
    <visual>
      <origin xyz="0 0 0.043"/>
      <geometry><box size="0.052 0.088 0.086"/></geometry>
    </visual>
    <collision>
      <origin xyz="0 0 0.043"/>
      <geometry><box size="0.052 0.088 0.086"/></geometry>
    </collision>
  </link>
  <joint name="pan_yaw" type="revolute">
    <parent link="base_link"/>
    <child link="pan_yoke_link"/>
    <origin xyz="0 0 0.055" rpy="0 0 0"/>
    <axis xyz="0 0 1"/>
    <limit lower="-2.9671" upper="2.9671" velocity="4.5" effort="2.0"/>
  </joint>

  <link name="tilt_head_link">
    <inertial><mass value="0.26"/><origin xyz="0.014 0 0"/></inertial>
    <visual>
      <origin xyz="0.014 0 0"/>
      <geometry><box size="0.074 0.064 0.048"/></geometry>
    </visual>
    <collision>
      <origin xyz="0.014 0 0"/>
      <geometry><box size="0.074 0.064 0.048"/></geometry>
    </collision>
  </link>
  <joint name="tilt_pitch" type="revolute">
    <parent link="pan_yoke_link"/>
    <child link="tilt_head_link"/>
    <origin xyz="0 0 0.088" rpy="0 0 0"/>
    <axis xyz="0 1 0"/>
    <limit lower="-0.7854" upper="1.3090" velocity="4.0" effort="1.6"/>
  </joint>

  <link name="optical_tip"/>
  <joint name="head_to_optical_tip" type="fixed">
    <parent link="tilt_head_link"/>
    <child link="optical_tip"/>
    <origin xyz="0.062 0 0" rpy="0 0 0"/>
  </joint>
</robot>
"""

LAGARI_R2_URDF_XML = """<?xml version="1.0"?>
<robot name="hiyelx_lagari_r2">
  <link name="chassis_link">
    <inertial><mass value="16.50"/><origin xyz="0 0 0.115"/></inertial>
    <visual>
      <origin xyz="0 0 0.095"/>
      <geometry><box size="0.48 0.34 0.11"/></geometry>
    </visual>
    <collision>
      <origin xyz="0 0 0.095"/>
      <geometry><box size="0.48 0.34 0.11"/></geometry>
    </collision>
    <visual>
      <origin xyz="0 0 0.165"/>
      <geometry><box size="0.44 0.32 0.03"/></geometry>
    </visual>
    <collision>
      <origin xyz="0 0 0.165"/>
      <geometry><box size="0.44 0.32 0.03"/></geometry>
    </collision>
    <visual>
      <origin xyz="0.06 0 0.21"/>
      <geometry><cylinder radius="0.038" length="0.06"/></geometry>
    </visual>
    <collision>
      <origin xyz="0.06 0 0.21"/>
      <geometry><cylinder radius="0.038" length="0.06"/></geometry>
    </collision>
    <visual>
      <origin xyz="-0.18 0 0.04"/>
      <geometry><sphere radius="0.04"/></geometry>
    </visual>
    <collision>
      <origin xyz="-0.18 0 0.04"/>
      <geometry><sphere radius="0.04"/></geometry>
    </collision>
  </link>

  <link name="left_wheel_link">
    <inertial><mass value="1.45"/><origin xyz="0 0 0"/></inertial>
    <visual>
      <origin xyz="0 0 0" rpy="1.5708 0 0"/>
      <geometry><cylinder radius="0.085" length="0.052"/></geometry>
    </visual>
    <collision>
      <origin xyz="0 0 0" rpy="1.5708 0 0"/>
      <geometry><cylinder radius="0.085" length="0.052"/></geometry>
    </collision>
  </link>
  <joint name="left_wheel_joint" type="continuous">
    <parent link="chassis_link"/>
    <child link="left_wheel_link"/>
    <origin xyz="0.04 0.206 0.085" rpy="0 0 0"/>
    <axis xyz="0 1 0"/>
    <limit lower="-3.1416" upper="3.1416" velocity="18.0" effort="12.0"/>
  </joint>

  <link name="right_wheel_link">
    <inertial><mass value="1.45"/><origin xyz="0 0 0"/></inertial>
    <visual>
      <origin xyz="0 0 0" rpy="1.5708 0 0"/>
      <geometry><cylinder radius="0.085" length="0.052"/></geometry>
    </visual>
    <collision>
      <origin xyz="0 0 0" rpy="1.5708 0 0"/>
      <geometry><cylinder radius="0.085" length="0.052"/></geometry>
    </collision>
  </link>
  <joint name="right_wheel_joint" type="continuous">
    <parent link="chassis_link"/>
    <child link="right_wheel_link"/>
    <origin xyz="0.04 -0.206 0.085" rpy="0 0 0"/>
    <axis xyz="0 1 0"/>
    <limit lower="-3.1416" upper="3.1416" velocity="18.0" effort="12.0"/>
  </joint>
</robot>
"""

HERA_M6_URDF_XML = """<?xml version="1.0"?>
<robot name="hiyelx_hera_m6">
  <link name="chassis_link">
    <inertial><mass value="32.00"/><origin xyz="0 0 0.125"/></inertial>
    <visual>
      <origin xyz="0 0 0.115"/>
      <geometry><box size="0.58 0.42 0.15"/></geometry>
    </visual>
    <collision>
      <origin xyz="0 0 0.115"/>
      <geometry><box size="0.58 0.42 0.15"/></geometry>
    </collision>
    <visual>
      <origin xyz="0.08 0 0.23"/>
      <geometry><cylinder radius="0.082" length="0.08"/></geometry>
    </visual>
    <collision>
      <origin xyz="0.08 0 0.23"/>
      <geometry><cylinder radius="0.082" length="0.08"/></geometry>
    </collision>
    <visual>
      <origin xyz="-0.22 0 0.04"/>
      <geometry><sphere radius="0.04"/></geometry>
    </visual>
    <collision>
      <origin xyz="-0.22 0 0.04"/>
      <geometry><sphere radius="0.04"/></geometry>
    </collision>
  </link>

  <!-- MOBILE BASE TRACTION (2-Wheel Industrial Diff-Drive) -->
  <link name="left_wheel_link">
    <inertial><mass value="2.10"/><origin xyz="0 0 0"/></inertial>
    <visual>
      <origin xyz="0 0 0" rpy="1.5708 0 0"/>
      <geometry><cylinder radius="0.095" length="0.056"/></geometry>
    </visual>
    <collision>
      <origin xyz="0 0 0" rpy="1.5708 0 0"/>
      <geometry><cylinder radius="0.095" length="0.056"/></geometry>
    </collision>
  </link>
  <joint name="left_wheel_joint" type="continuous">
    <parent link="chassis_link"/>
    <child link="left_wheel_link"/>
    <origin xyz="0.04 0.245 0.095" rpy="0 0 0"/>
    <axis xyz="0 1 0"/>
    <limit lower="-3.1416" upper="3.1416" velocity="12.6" effort="18.0"/>
  </joint>

  <link name="right_wheel_link">
    <inertial><mass value="2.10"/><origin xyz="0 0 0"/></inertial>
    <visual>
      <origin xyz="0 0 0" rpy="1.5708 0 0"/>
      <geometry><cylinder radius="0.095" length="0.056"/></geometry>
    </visual>
    <collision>
      <origin xyz="0 0 0" rpy="1.5708 0 0"/>
      <geometry><cylinder radius="0.095" length="0.056"/></geometry>
    </collision>
  </link>
  <joint name="right_wheel_joint" type="continuous">
    <parent link="chassis_link"/>
    <child link="right_wheel_link"/>
    <origin xyz="0.04 -0.245 0.095" rpy="0 0 0"/>
    <axis xyz="0 1 0"/>
    <limit lower="-3.1416" upper="3.1416" velocity="12.6" effort="18.0"/>
  </joint>

  <!-- 6-DOF SPHERICAL-WRIST MANIPULATOR MOUNTED ON MOBILE DECK -->
  <link name="arm_shoulder_link">
    <inertial><mass value="1.65"/><origin xyz="0 0 0.0325"/></inertial>
    <visual>
      <origin xyz="0 0 0.0325"/>
      <geometry><cylinder radius="0.052" length="0.065"/></geometry>
    </visual>
    <collision>
      <origin xyz="0 0 0.0325"/>
      <geometry><cylinder radius="0.052" length="0.065"/></geometry>
    </collision>
  </link>
  <joint name="arm_joint_1" type="revolute">
    <parent link="chassis_link"/>
    <child link="arm_shoulder_link"/>
    <origin xyz="0.08 0 0.27" rpy="0 0 0"/>
    <axis xyz="0 0 1"/>
    <limit lower="-2.9671" upper="2.9671" velocity="3.14" effort="45.0"/>
  </joint>

  <link name="arm_upper_arm_link">
    <inertial><mass value="2.10"/><origin xyz="0 0 0.13"/></inertial>
    <visual>
      <origin xyz="0 0 0.13"/>
      <geometry><cylinder radius="0.040" length="0.26"/></geometry>
    </visual>
    <collision>
      <origin xyz="0 0 0.13"/>
      <geometry><cylinder radius="0.040" length="0.26"/></geometry>
    </collision>
  </link>
  <joint name="arm_joint_2" type="revolute">
    <parent link="arm_shoulder_link"/>
    <child link="arm_upper_arm_link"/>
    <origin xyz="0 0.044 0.06" rpy="0 0 0"/>
    <axis xyz="0 1 0"/>
    <limit lower="-1.92" upper="1.92" velocity="2.8" effort="42.0"/>
  </joint>

  <link name="arm_elbow_link">
    <inertial><mass value="1.30"/><origin xyz="0 0 0.0725"/></inertial>
    <visual>
      <origin xyz="0 0 0.0725"/>
      <geometry><cylinder radius="0.034" length="0.145"/></geometry>
    </visual>
    <collision>
      <origin xyz="0 0 0.0725"/>
      <geometry><cylinder radius="0.034" length="0.145"/></geometry>
    </collision>
  </link>
  <joint name="arm_joint_3" type="revolute">
    <parent link="arm_upper_arm_link"/>
    <child link="arm_elbow_link"/>
    <origin xyz="0 -0.038 0.26" rpy="0 0 0"/>
    <axis xyz="0 1 0"/>
    <limit lower="-2.35" upper="2.35" velocity="3.14" effort="28.0"/>
  </joint>

  <link name="arm_forearm_link">
    <inertial><mass value="0.95"/><origin xyz="0 0 0.0575"/></inertial>
    <visual>
      <origin xyz="0 0 0.0575"/>
      <geometry><cylinder radius="0.029" length="0.115"/></geometry>
    </visual>
    <collision>
      <origin xyz="0 0 0.0575"/>
      <geometry><cylinder radius="0.029" length="0.115"/></geometry>
    </collision>
  </link>
  <joint name="arm_joint_4" type="revolute">
    <parent link="arm_elbow_link"/>
    <child link="arm_forearm_link"/>
    <origin xyz="0 0 0.145" rpy="0 0 0"/>
    <axis xyz="0 0 1"/>
    <limit lower="-3.1416" upper="3.1416" velocity="3.8" effort="16.0"/>
  </joint>

  <link name="arm_wrist_link">
    <inertial><mass value="0.60"/><origin xyz="0 0 0.0375"/></inertial>
    <visual>
      <origin xyz="0 0 0.0375"/>
      <geometry><cylinder radius="0.025" length="0.075"/></geometry>
    </visual>
    <collision>
      <origin xyz="0 0 0.0375"/>
      <geometry><cylinder radius="0.025" length="0.075"/></geometry>
    </collision>
  </link>
  <joint name="arm_joint_5" type="revolute">
    <parent link="arm_forearm_link"/>
    <child link="arm_wrist_link"/>
    <origin xyz="0 0 0.115" rpy="0 0 0"/>
    <axis xyz="0 1 0"/>
    <limit lower="-2.18" upper="2.18" velocity="4.0" effort="12.0"/>
  </joint>

  <link name="flange_link">
    <inertial><mass value="0.28"/><origin xyz="0 0 0.015"/></inertial>
    <visual>
      <origin xyz="0 0 0.015"/>
      <geometry><cylinder radius="0.028" length="0.030"/></geometry>
    </visual>
    <collision>
      <origin xyz="0 0 0.015"/>
      <geometry><cylinder radius="0.028" length="0.030"/></geometry>
    </collision>
  </link>
  <joint name="arm_joint_6" type="revolute">
    <parent link="arm_wrist_link"/>
    <child link="flange_link"/>
    <origin xyz="0 0 0.075" rpy="0 0 0"/>
    <axis xyz="0 0 1"/>
    <limit lower="-3.1416" upper="3.1416" velocity="5.0" effort="8.0"/>
  </joint>
</robot>
"""

KOUROS_S5_URDF_XML = """<?xml version="1.0"?>
<robot name="hiyelx_kouros_s5">
  <link name="base_link">
    <inertial><mass value="0.72"/><origin xyz="0 0 0.03"/></inertial>
    <visual>
      <origin xyz="0 0 0.03"/>
      <geometry><cylinder radius="0.056" length="0.06"/></geometry>
    </visual>
    <collision>
      <origin xyz="0 0 0.03"/>
      <geometry><cylinder radius="0.056" length="0.06"/></geometry>
    </collision>
  </link>

  <link name="shoulder_link">
    <inertial><mass value="0.22"/><origin xyz="0 0 0.033"/></inertial>
    <visual>
      <origin xyz="0 0 0.033"/>
      <geometry><box size="0.050 0.048 0.066"/></geometry>
    </visual>
    <collision>
      <origin xyz="0 0 0.033"/>
      <geometry><box size="0.050 0.048 0.066"/></geometry>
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
    <inertial><mass value="0.24"/><origin xyz="0 0 0.060"/></inertial>
    <visual>
      <origin xyz="0 0 0.060"/>
      <geometry><cylinder radius="0.022" length="0.120"/></geometry>
    </visual>
    <collision>
      <origin xyz="0 0 0.060"/>
      <geometry><cylinder radius="0.022" length="0.120"/></geometry>
    </collision>
  </link>
  <joint name="shoulder_lift" type="revolute">
    <parent link="shoulder_link"/>
    <child link="upper_arm_link"/>
    <origin xyz="0.028 0 0.056" rpy="0 0 0"/>
    <axis xyz="0 1 0"/>
    <limit lower="-1.5708" upper="1.5708" velocity="3.5" effort="2.2"/>
  </joint>

  <link name="lower_arm_link">
    <inertial><mass value="0.18"/><origin xyz="0 0 0.057"/></inertial>
    <visual>
      <origin xyz="0 0 0.057"/>
      <geometry><cylinder radius="0.019" length="0.114"/></geometry>
    </visual>
    <collision>
      <origin xyz="0 0 0.057"/>
      <geometry><cylinder radius="0.019" length="0.114"/></geometry>
    </collision>
  </link>
  <joint name="elbow_flex" type="revolute">
    <parent link="upper_arm_link"/>
    <child link="lower_arm_link"/>
    <origin xyz="0 0 0.120" rpy="0 0 0"/>
    <axis xyz="0 1 0"/>
    <limit lower="-1.7453" upper="1.7453" velocity="3.8" effort="1.8"/>
  </joint>

  <link name="wrist_link">
    <inertial><mass value="0.12"/><origin xyz="0 0 0.030"/></inertial>
    <visual>
      <origin xyz="0 0 0.030"/>
      <geometry><cylinder radius="0.016" length="0.060"/></geometry>
    </visual>
    <collision>
      <origin xyz="0 0 0.030"/>
      <geometry><cylinder radius="0.016" length="0.060"/></geometry>
    </collision>
  </link>
  <joint name="wrist_flex" type="revolute">
    <parent link="lower_arm_link"/>
    <child link="wrist_link"/>
    <origin xyz="0 0 0.114" rpy="0 0 0"/>
    <axis xyz="0 1 0"/>
    <limit lower="-1.6581" upper="1.6581" velocity="4.2" effort="1.2"/>
  </joint>

  <link name="wrist_roll_link">
    <inertial><mass value="0.09"/><origin xyz="0 0 0.023"/></inertial>
    <visual>
      <origin xyz="0 0 0.023"/>
      <geometry><cylinder radius="0.016" length="0.046"/></geometry>
    </visual>
    <collision>
      <origin xyz="0 0 0.023"/>
      <geometry><cylinder radius="0.016" length="0.046"/></geometry>
    </collision>
  </link>
  <joint name="wrist_roll" type="revolute">
    <parent link="wrist_link"/>
    <child link="wrist_roll_link"/>
    <origin xyz="0 0 0.060" rpy="0 0 0"/>
    <axis xyz="0 0 1"/>
    <limit lower="-2.6180" upper="2.6180" velocity="4.5" effort="1.0"/>
  </joint>

  <link name="jaw_link">
    <inertial><mass value="0.06"/><origin xyz="0.012 0 0.022"/></inertial>
    <visual>
      <origin xyz="0.012 0 0.022"/>
      <geometry><box size="0.024 0.014 0.044"/></geometry>
    </visual>
    <collision>
      <origin xyz="0.012 0 0.022"/>
      <geometry><box size="0.024 0.014 0.044"/></geometry>
    </collision>
  </link>
  <joint name="gripper_jaw" type="revolute">
    <parent link="wrist_roll_link"/>
    <child link="jaw_link"/>
    <origin xyz="0.015 0 0.044" rpy="0 0 0"/>
    <axis xyz="0 1 0"/>
    <limit lower="0.0" upper="1.05" velocity="4.0" effort="0.9"/>
  </joint>

  <link name="tool0"/>
  <joint name="wrist_to_tool0" type="fixed">
    <parent link="wrist_roll_link"/>
    <child link="tool0"/>
    <origin xyz="0 0 0.088" rpy="0 0 0"/>
  </joint>
</robot>
"""

LAOCOON_B8_URDF_XML = """<?xml version="1.0"?>
<robot name="hiyelx_laocoon_b8">
  <link name="torso_link">
    <inertial><mass value="5.40"/><origin xyz="0 0 0.22"/></inertial>
    <visual>
      <origin xyz="0 0 0.015"/>
      <geometry><box size="0.22 0.28 0.03"/></geometry>
    </visual>
    <collision>
      <origin xyz="0 0 0.015"/>
      <geometry><box size="0.22 0.28 0.03"/></geometry>
    </collision>
    <visual>
      <origin xyz="0 0 0.225"/>
      <geometry><box size="0.14 0.24 0.39"/></geometry>
    </visual>
    <collision>
      <origin xyz="0 0 0.225"/>
      <geometry><box size="0.14 0.24 0.39"/></geometry>
    </collision>
    <visual>
      <origin xyz="0.02 0 0.455"/>
      <geometry><box size="0.10 0.14 0.07"/></geometry>
    </visual>
    <collision>
      <origin xyz="0.02 0 0.455"/>
      <geometry><box size="0.10 0.14 0.07"/></geometry>
    </collision>
  </link>

  <!-- LEFT ARM (4-DOF: shoulder_yaw/pitch, elbow_pitch, wrist_pitch + left_tool0) -->
  <link name="left_shoulder_hub">
    <inertial><mass value="0.22"/><origin xyz="0.01 0.034 0"/></inertial>
    <visual>
      <origin xyz="0 0.034 0" rpy="1.5708 0 0"/>
      <geometry><cylinder radius="0.026" length="0.068"/></geometry>
    </visual>
    <collision>
      <origin xyz="0 0.034 0" rpy="1.5708 0 0"/>
      <geometry><cylinder radius="0.026" length="0.068"/></geometry>
    </collision>
  </link>
  <joint name="left_shoulder_yaw" type="revolute">
    <parent link="torso_link"/>
    <child link="left_shoulder_hub"/>
    <origin xyz="0.02 0.12 0.37" rpy="0 0 0"/>
    <axis xyz="0 0 1"/>
    <limit lower="-1.5708" upper="1.5708" velocity="3.2" effort="6.0"/>
  </joint>

  <link name="left_upper_arm_link">
    <inertial><mass value="0.34"/><origin xyz="0 0 0.085"/></inertial>
    <visual>
      <origin xyz="0 0 0.085"/>
      <geometry><cylinder radius="0.022" length="0.170"/></geometry>
    </visual>
    <collision>
      <origin xyz="0 0 0.085"/>
      <geometry><cylinder radius="0.022" length="0.170"/></geometry>
    </collision>
  </link>
  <joint name="left_shoulder_pitch" type="revolute">
    <parent link="left_shoulder_hub"/>
    <child link="left_upper_arm_link"/>
    <origin xyz="0.02 0.068 0" rpy="0 0 0"/>
    <axis xyz="0 1 0"/>
    <limit lower="-1.5708" upper="2.0944" velocity="3.2" effort="6.0"/>
  </joint>

  <link name="left_forearm_link">
    <inertial><mass value="0.24"/><origin xyz="0 0 0.0775"/></inertial>
    <visual>
      <origin xyz="0 0 0.0775"/>
      <geometry><cylinder radius="0.020" length="0.155"/></geometry>
    </visual>
    <collision>
      <origin xyz="0 0 0.0775"/>
      <geometry><cylinder radius="0.020" length="0.155"/></geometry>
    </collision>
  </link>
  <joint name="left_elbow_pitch" type="revolute">
    <parent link="left_upper_arm_link"/>
    <child link="left_forearm_link"/>
    <origin xyz="0 0 0.170" rpy="0 0 0"/>
    <axis xyz="0 1 0"/>
    <limit lower="-1.92" upper="1.92" velocity="3.6" effort="4.2"/>
  </joint>

  <link name="left_wrist_link">
    <inertial><mass value="0.14"/><origin xyz="0 0 0.024"/></inertial>
    <visual>
      <origin xyz="0 0 0.024"/>
      <geometry><cylinder radius="0.017" length="0.048"/></geometry>
    </visual>
    <collision>
      <origin xyz="0 0 0.024"/>
      <geometry><cylinder radius="0.017" length="0.048"/></geometry>
    </collision>
  </link>
  <joint name="left_wrist_pitch" type="revolute">
    <parent link="left_forearm_link"/>
    <child link="left_wrist_link"/>
    <origin xyz="0 0 0.155" rpy="0 0 0"/>
    <axis xyz="0 1 0"/>
    <limit lower="-1.7453" upper="1.7453" velocity="4.2" effort="2.6"/>
  </joint>

  <link name="left_tool0"/>
  <joint name="left_wrist_to_tool0" type="fixed">
    <parent link="left_wrist_link"/>
    <child link="left_tool0"/>
    <origin xyz="0 0 0.072" rpy="0 0 0"/>
  </joint>

  <!-- RIGHT ARM (Mirrored 4-DOF: shoulder_yaw/pitch, elbow_pitch, wrist_pitch + right_tool0) -->
  <link name="right_shoulder_hub">
    <inertial><mass value="0.22"/><origin xyz="0.01 -0.034 0"/></inertial>
    <visual>
      <origin xyz="0 -0.034 0" rpy="1.5708 0 0"/>
      <geometry><cylinder radius="0.026" length="0.068"/></geometry>
    </visual>
    <collision>
      <origin xyz="0 -0.034 0" rpy="1.5708 0 0"/>
      <geometry><cylinder radius="0.026" length="0.068"/></geometry>
    </collision>
  </link>
  <joint name="right_shoulder_yaw" type="revolute">
    <parent link="torso_link"/>
    <child link="right_shoulder_hub"/>
    <origin xyz="0.02 -0.12 0.37" rpy="0 0 0"/>
    <axis xyz="0 0 1"/>
    <limit lower="-1.5708" upper="1.5708" velocity="3.2" effort="6.0"/>
  </joint>

  <link name="right_upper_arm_link">
    <inertial><mass value="0.34"/><origin xyz="0 0 0.085"/></inertial>
    <visual>
      <origin xyz="0 0 0.085"/>
      <geometry><cylinder radius="0.022" length="0.170"/></geometry>
    </visual>
    <collision>
      <origin xyz="0 0 0.085"/>
      <geometry><cylinder radius="0.022" length="0.170"/></geometry>
    </collision>
  </link>
  <joint name="right_shoulder_pitch" type="revolute">
    <parent link="right_shoulder_hub"/>
    <child link="right_upper_arm_link"/>
    <origin xyz="0.02 -0.068 0" rpy="0 0 0"/>
    <axis xyz="0 1 0"/>
    <limit lower="-1.5708" upper="2.0944" velocity="3.2" effort="6.0"/>
  </joint>

  <link name="right_forearm_link">
    <inertial><mass value="0.24"/><origin xyz="0 0 0.0775"/></inertial>
    <visual>
      <origin xyz="0 0 0.0775"/>
      <geometry><cylinder radius="0.020" length="0.155"/></geometry>
    </visual>
    <collision>
      <origin xyz="0 0 0.0775"/>
      <geometry><cylinder radius="0.020" length="0.155"/></geometry>
    </collision>
  </link>
  <joint name="right_elbow_pitch" type="revolute">
    <parent link="right_upper_arm_link"/>
    <child link="right_forearm_link"/>
    <origin xyz="0 0 0.170" rpy="0 0 0"/>
    <axis xyz="0 1 0"/>
    <limit lower="-1.92" upper="1.92" velocity="3.6" effort="4.2"/>
  </joint>

  <link name="right_wrist_link">
    <inertial><mass value="0.14"/><origin xyz="0 0 0.024"/></inertial>
    <visual>
      <origin xyz="0 0 0.024"/>
      <geometry><cylinder radius="0.017" length="0.048"/></geometry>
    </visual>
    <collision>
      <origin xyz="0 0 0.024"/>
      <geometry><cylinder radius="0.017" length="0.048"/></geometry>
    </collision>
  </link>
  <joint name="right_wrist_pitch" type="revolute">
    <parent link="right_forearm_link"/>
    <child link="right_wrist_link"/>
    <origin xyz="0 0 0.155" rpy="0 0 0"/>
    <axis xyz="0 1 0"/>
    <limit lower="-1.7453" upper="1.7453" velocity="4.2" effort="2.6"/>
  </joint>

  <link name="right_tool0"/>
  <joint name="right_wrist_to_tool0" type="fixed">
    <parent link="right_wrist_link"/>
    <child link="right_tool0"/>
    <origin xyz="0 0 0.072" rpy="0 0 0"/>
  </joint>
</robot>
"""

DISCOBOLUS_A6_URDF_XML = """<?xml version="1.0"?>
<robot name="hiyelx_discobolus_a6">
  <link name="base_link">
    <inertial><mass value="5.50"/><origin xyz="0 0 0.06"/></inertial>
    <visual>
      <origin xyz="0 0 0.06"/>
      <geometry><cylinder radius="0.085" length="0.12"/></geometry>
    </visual>
    <collision>
      <origin xyz="0 0 0.06"/>
      <geometry><cylinder radius="0.085" length="0.12"/></geometry>
    </collision>
  </link>

  <link name="shoulder_link">
    <inertial><mass value="1.80"/><origin xyz="0 0 0.0325"/></inertial>
    <visual>
      <origin xyz="0 0 0.0325"/>
      <geometry><cylinder radius="0.055" length="0.065"/></geometry>
    </visual>
    <collision>
      <origin xyz="0 0 0.0325"/>
      <geometry><cylinder radius="0.055" length="0.065"/></geometry>
    </collision>
  </link>
  <joint name="joint_1" type="revolute">
    <parent link="base_link"/>
    <child link="shoulder_link"/>
    <origin xyz="0 0 0.125" rpy="0 0 0"/>
    <axis xyz="0 0 1"/>
    <limit lower="-2.9671" upper="2.9671" velocity="3.14" effort="45.0"/>
  </joint>

  <link name="upper_arm_link">
    <inertial><mass value="2.40"/><origin xyz="0 0 0.13"/></inertial>
    <visual>
      <origin xyz="0 0 0.13"/>
      <geometry><cylinder radius="0.042" length="0.26"/></geometry>
    </visual>
    <collision>
      <origin xyz="0 0 0.13"/>
      <geometry><cylinder radius="0.042" length="0.26"/></geometry>
    </collision>
  </link>
  <joint name="joint_2" type="revolute">
    <parent link="shoulder_link"/>
    <child link="upper_arm_link"/>
    <origin xyz="0 0.044 0.06" rpy="0 0 0"/>
    <axis xyz="0 1 0"/>
    <limit lower="-1.92" upper="1.92" velocity="2.8" effort="42.0"/>
  </joint>

  <link name="elbow_link">
    <inertial><mass value="1.40"/><origin xyz="0 0 0.0725"/></inertial>
    <visual>
      <origin xyz="0 0 0.0725"/>
      <geometry><cylinder radius="0.035" length="0.145"/></geometry>
    </visual>
    <collision>
      <origin xyz="0 0 0.0725"/>
      <geometry><cylinder radius="0.035" length="0.145"/></geometry>
    </collision>
  </link>
  <joint name="joint_3" type="revolute">
    <parent link="upper_arm_link"/>
    <child link="elbow_link"/>
    <origin xyz="0 -0.038 0.26" rpy="0 0 0"/>
    <axis xyz="0 1 0"/>
    <limit lower="-2.35" upper="2.35" velocity="3.14" effort="28.0"/>
  </joint>

  <link name="forearm_link">
    <inertial><mass value="1.00"/><origin xyz="0 0 0.0575"/></inertial>
    <visual>
      <origin xyz="0 0 0.0575"/>
      <geometry><cylinder radius="0.030" length="0.115"/></geometry>
    </visual>
    <collision>
      <origin xyz="0 0 0.0575"/>
      <geometry><cylinder radius="0.030" length="0.115"/></geometry>
    </collision>
  </link>
  <joint name="joint_4" type="revolute">
    <parent link="elbow_link"/>
    <child link="forearm_link"/>
    <origin xyz="0 0 0.145" rpy="0 0 0"/>
    <axis xyz="0 0 1"/>
    <limit lower="-3.1416" upper="3.1416" velocity="3.8" effort="16.0"/>
  </joint>

  <link name="wrist_link">
    <inertial><mass value="0.65"/><origin xyz="0 0 0.0375"/></inertial>
    <visual>
      <origin xyz="0 0 0.0375"/>
      <geometry><cylinder radius="0.026" length="0.075"/></geometry>
    </visual>
    <collision>
      <origin xyz="0 0 0.0375"/>
      <geometry><cylinder radius="0.026" length="0.075"/></geometry>
    </collision>
  </link>
  <joint name="joint_5" type="revolute">
    <parent link="forearm_link"/>
    <child link="wrist_link"/>
    <origin xyz="0 0 0.115" rpy="0 0 0"/>
    <axis xyz="0 1 0"/>
    <limit lower="-2.18" upper="2.18" velocity="4.0" effort="12.0"/>
  </joint>

  <link name="flange_link">
    <inertial><mass value="0.30"/><origin xyz="0 0 0.015"/></inertial>
    <visual>
      <origin xyz="0 0 0.015"/>
      <geometry><cylinder radius="0.030" length="0.030"/></geometry>
    </visual>
    <collision>
      <origin xyz="0 0 0.015"/>
      <geometry><cylinder radius="0.030" length="0.030"/></geometry>
    </collision>
  </link>
  <joint name="joint_6" type="revolute">
    <parent link="wrist_link"/>
    <child link="flange_link"/>
    <origin xyz="0 0 0.075" rpy="0 0 0"/>
    <axis xyz="0 0 1"/>
    <limit lower="-3.1416" upper="3.1416" velocity="5.0" effort="8.0"/>
  </joint>
</robot>
"""

# Backward-compatible XML constant aliases
PAN_TILT_GIMBAL_URDF_XML = APOLLO_G2_URDF_XML
NIKE_R2_URDF_XML = LAGARI_R2_URDF_XML
ROVER_DIFF_URDF_XML = LAGARI_R2_URDF_XML
SO101_URDF_XML = KOUROS_S5_URDF_XML
BIMANUAL_STARTER_URDF_XML = LAOCOON_B8_URDF_XML
ARM_6DOF_PRO_URDF_XML = DISCOBOLUS_A6_URDF_XML


def write_apollo_g2_design(
    dest_dir: str | Path,
    *,
    visibility: AssetVisibility = "community",
    owner_workspace_id: str | None = None,
    author: str = "hiyelx",
    design_id: str = "apollo-g2",
) -> LoadedRobotDesign:
    """Write HIYELX Apollo G2 (2-Axis Optical Pan-Tilt Gimbal) Robot Design to ``dest_dir``."""
    out = Path(dest_dir).resolve()
    out.mkdir(parents=True, exist_ok=True)
    (out / "model.urdf").write_text(APOLLO_G2_URDF_XML, encoding="utf-8")

    manifest = RobotDesignManifest(
        id=design_id,
        name="HIYELX Apollo G2 · 2-Axis Optical Gimbal",
        version="1.0.0",
        archetype="gimbal",
        visibility=visibility,
        owner_workspace_id=owner_workspace_id,
        author=author,
        license="Apache-2.0",
        description=(
            "Balanced 2-DOF optical pan-tilt platform (pan_yaw + tilt_pitch) with forward +X "
            "RGB-D camera_mount and head imu_mount for visual tracking and stabilization labs."
        ),
        tags=("apollo", "gimbal", "optics", "2-axis", "verified"),
        urdf="model.urdf",
        floating_base=False,
        kinematic_groups={
            "gimbal": KinematicGroupSpec(
                joints=("pan_yaw", "tilt_pitch"),
                end_effector_link="optical_tip",
                role="gimbal",
            ),
        },
        mounts=(
            MountFrameSpec(
                name="camera_mount",
                parent_link="tilt_head_link",
                origin_xyz=(0.062, 0.0, 0.0),
                origin_rpy=(0.0, 0.0, 0.0),
                accepted_categories=("vision", "spatial"),
            ),
            MountFrameSpec(
                name="imu_mount",
                parent_link="tilt_head_link",
                origin_xyz=(0.0, 0.0, 0.032),
                origin_rpy=(0.0, 0.0, 0.0),
                accepted_categories=("spatial", "feedback"),
            ),
        ),
        default_bindings={
            "pan_yaw": "sim.servo",
            "tilt_pitch": "sim.servo",
        },
    )
    (out / "design.yaml").write_text(dump_manifest_yaml(manifest), encoding="utf-8")
    return load_robot_design(out)


def write_lagari_r2_design(
    dest_dir: str | Path,
    *,
    visibility: AssetVisibility = "community",
    owner_workspace_id: str | None = None,
    author: str = "hiyelx",
    design_id: str = "lagari-r2",
) -> LoadedRobotDesign:
    """Write HIYELX Lagari R2 (Industrial Differential-Drive AMR) design to ``dest_dir``."""
    out = Path(dest_dir).resolve()
    out.mkdir(parents=True, exist_ok=True)
    (out / "model.urdf").write_text(LAGARI_R2_URDF_XML, encoding="utf-8")

    manifest = RobotDesignManifest(
        id=design_id,
        name="HIYELX Lagari R2 · Autonomous Mobile Robot",
        version="1.0.0",
        archetype="amr_diff",
        visibility=visibility,
        owner_workspace_id=owner_workspace_id,
        author=author,
        license="Apache-2.0",
        description=(
            "Industrial Clearpath-class differential-drive AMR (1.5 m/s, 40 kg deck payload) "
            "with dual BLDC hub drives, 4096 CPR encoders, 360-deg LiDAR mast, front stereo "
            "RGB-D, and 9-DOF IMU."
        ),
        tags=("lagari", "amr", "mobile", "lidar", "verified"),
        urdf="model.urdf",
        floating_base=True,
        kinematic_groups={
            "drive": KinematicGroupSpec(
                joints=("left_wheel_joint", "right_wheel_joint"),
                end_effector_link="chassis_link",
                role="mobile_base",
            ),
        },
        mounts=(
            MountFrameSpec(
                name="lidar_mount",
                parent_link="chassis_link",
                origin_xyz=(0.06, 0.0, 0.24),
                origin_rpy=(0.0, 0.0, 0.0),
                accepted_categories=("spatial",),
            ),
            MountFrameSpec(
                name="front_camera_mount",
                parent_link="chassis_link",
                origin_xyz=(0.235, 0.0, 0.16),
                origin_rpy=(0.0, 0.08, 0.0),
                accepted_categories=("vision",),
            ),
            MountFrameSpec(
                name="imu_mount",
                parent_link="chassis_link",
                origin_xyz=(0.0, 0.0, 0.18),
                origin_rpy=(0.0, 0.0, 0.0),
                accepted_categories=("spatial", "feedback"),
            ),
            MountFrameSpec(
                name="payload_deck_mount",
                parent_link="chassis_link",
                origin_xyz=(-0.04, 0.0, 0.18),
                origin_rpy=(0.0, 0.0, 0.0),
                accepted_categories=("actuator", "spatial", "feedback"),
            ),
        ),
        default_bindings={
            "left_wheel_joint": "sim.bldc",
            "right_wheel_joint": "sim.bldc",
        },
    )
    (out / "design.yaml").write_text(dump_manifest_yaml(manifest), encoding="utf-8")
    return load_robot_design(out)


def write_hera_m6_design(
    dest_dir: str | Path,
    *,
    visibility: AssetVisibility = "community",
    owner_workspace_id: str | None = None,
    author: str = "hiyelx",
    design_id: str = "hera-m6",
) -> LoadedRobotDesign:
    """Write HIYELX Hera M6 (Mobile Manipulator: AMR Base + 6-DOF Arm) design to ``dest_dir``."""
    out = Path(dest_dir).resolve()
    out.mkdir(parents=True, exist_ok=True)
    (out / "model.urdf").write_text(HERA_M6_URDF_XML, encoding="utf-8")

    manifest = RobotDesignManifest(
        id=design_id,
        name="HIYELX Hera M6 · Mobile Manipulator",
        version="1.0.0",
        archetype="mobile_manipulator",
        visibility=visibility,
        owner_workspace_id=owner_workspace_id,
        author=author,
        license="Apache-2.0",
        description=(
            "Autonomous mobile manipulator combining a ruggedized diff-drive AMR base (1.2 m/s) "
            "with a deck-mounted 6-DOF spherical-wrist arm (750 mm reach, 3.5 kg payload), "
            "ISO tool0 gripper flange, 360-deg LiDAR, and wrist RGB-D camera."
        ),
        tags=("hera", "mobile-manipulator", "6-dof", "amr", "industrial", "verified"),
        urdf="model.urdf",
        floating_base=True,
        kinematic_groups={
            "arm": KinematicGroupSpec(
                joints=(
                    "arm_joint_1",
                    "arm_joint_2",
                    "arm_joint_3",
                    "arm_joint_4",
                    "arm_joint_5",
                    "arm_joint_6",
                ),
                end_effector_link="flange_link",
                role="manipulator",
            ),
            "drive": KinematicGroupSpec(
                joints=("left_wheel_joint", "right_wheel_joint"),
                end_effector_link="chassis_link",
                role="mobile_base",
            ),
        },
        mounts=(
            MountFrameSpec(
                name="tool0",
                parent_link="flange_link",
                origin_xyz=(0.0, 0.0, 0.065),
                origin_rpy=(0.0, 0.0, 0.0),
                accepted_categories=("actuator", "feedback"),
            ),
            MountFrameSpec(
                name="wrist_camera_mount",
                parent_link="arm_wrist_link",
                origin_xyz=(0.042, 0.0, 0.045),
                origin_rpy=(0.0, 0.25, 0.0),
                accepted_categories=("vision",),
            ),
            MountFrameSpec(
                name="lidar_mount",
                parent_link="chassis_link",
                origin_xyz=(0.24, 0.0, 0.22),
                origin_rpy=(0.0, 0.0, 0.0),
                accepted_categories=("spatial",),
            ),
            MountFrameSpec(
                name="front_camera_mount",
                parent_link="chassis_link",
                origin_xyz=(0.29, 0.0, 0.14),
                origin_rpy=(0.0, 0.08, 0.0),
                accepted_categories=("vision",),
            ),
            MountFrameSpec(
                name="imu_mount",
                parent_link="chassis_link",
                origin_xyz=(0.0, 0.0, 0.19),
                origin_rpy=(0.0, 0.0, 0.0),
                accepted_categories=("spatial", "feedback"),
            ),
        ),
        default_bindings={
            "left_wheel_joint": "sim.bldc",
            "right_wheel_joint": "sim.bldc",
            "arm_joint_1": "sim.servo",
            "arm_joint_2": "sim.servo",
            "arm_joint_3": "sim.servo",
            "arm_joint_4": "sim.servo",
            "arm_joint_5": "sim.servo",
            "arm_joint_6": "sim.servo",
        },
    )
    (out / "design.yaml").write_text(dump_manifest_yaml(manifest), encoding="utf-8")
    return load_robot_design(out)


def write_nike_r2_design(
    dest_dir: str | Path,
    *,
    visibility: AssetVisibility = "community",
    owner_workspace_id: str | None = None,
    author: str = "hiyelx",
    design_id: str = "lagari-r2",
) -> LoadedRobotDesign:
    """Backward-compatible wrapper forwarding Nike R2 calls to HIYELX Lagari R2."""
    return write_lagari_r2_design(
        dest_dir,
        visibility=visibility,
        owner_workspace_id=owner_workspace_id,
        author=author,
        design_id=design_id,
    )


def write_kouros_s5_design(
    dest_dir: str | Path,
    *,
    visibility: AssetVisibility = "community",
    owner_workspace_id: str | None = None,
    author: str = "hiyelx",
    design_id: str = "kouros-s5",
) -> LoadedRobotDesign:
    """Write HIYELX Kouros S5 (5-DOF Desktop Arm + Jaw Gripper, SO-101 compatible)."""
    out = Path(dest_dir).resolve()
    out.mkdir(parents=True, exist_ok=True)
    (out / "model.urdf").write_text(KOUROS_S5_URDF_XML, encoding="utf-8")

    manifest = RobotDesignManifest(
        id=design_id,
        name="HIYELX Kouros S5 · 5-DOF Desktop Arm",
        version="1.0.0",
        archetype="arm",
        visibility=visibility,
        owner_workspace_id=owner_workspace_id,
        author=author,
        license="Apache-2.0",
        description=(
            "5-DOF + parallel jaw desktop Physical-AI manipulator (450 mm reach, 0.8 kg payload, "
            "SO-101 / LeRobot v2.1 compatible) with 1 Mbps bus actuators and wrist RGB-D mount."
        ),
        tags=("kouros", "desktop", "physical-ai", "lerobot", "5-dof", "verified"),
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
                origin_xyz=(0.030, 0.0, 0.024),
                origin_rpy=(0.0, 0.35, 0.0),
                accepted_categories=("vision",),
            ),
            MountFrameSpec(
                name="tool0",
                parent_link="wrist_roll_link",
                origin_xyz=(0.0, 0.0, 0.088),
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


def write_laocoon_b8_design(
    dest_dir: str | Path,
    *,
    visibility: AssetVisibility = "community",
    owner_workspace_id: str | None = None,
    author: str = "hiyelx",
    design_id: str = "laocoon-b8",
) -> LoadedRobotDesign:
    """Write HIYELX Laocoon B8 (2x4-DOF Dual-Arm Bimanual Platform + Dual Grippers)."""
    out = Path(dest_dir).resolve()
    out.mkdir(parents=True, exist_ok=True)
    (out / "model.urdf").write_text(LAOCOON_B8_URDF_XML, encoding="utf-8")

    manifest = RobotDesignManifest(
        id=design_id,
        name="HIYELX Laocoon B8 · Bimanual Workstation",
        version="1.0.0",
        archetype="bimanual",
        visibility=visibility,
        owner_workspace_id=owner_workspace_id,
        author=author,
        license="Apache-2.0",
        description=(
            "ALOHA-class 2x4-DOF synchronized bimanual Physical-AI workstation on anodized gantry "
            "torso with dual parallel grippers, overhead stereo visor, dual wrist cameras, and "
            "cross-arm collision checking."
        ),
        tags=("laocoon", "bimanual", "physical-ai", "multi-limb", "verified"),
        urdf="model.urdf",
        floating_base=False,
        kinematic_groups={
            "arm_left": KinematicGroupSpec(
                joints=(
                    "left_shoulder_yaw",
                    "left_shoulder_pitch",
                    "left_elbow_pitch",
                    "left_wrist_pitch",
                ),
                end_effector_link="left_tool0",
                role="manipulator",
            ),
            "arm_right": KinematicGroupSpec(
                joints=(
                    "right_shoulder_yaw",
                    "right_shoulder_pitch",
                    "right_elbow_pitch",
                    "right_wrist_pitch",
                ),
                end_effector_link="right_tool0",
                role="manipulator",
            ),
        },
        mounts=(
            MountFrameSpec(
                name="head_camera_mount",
                parent_link="torso_link",
                origin_xyz=(0.075, 0.0, 0.46),
                origin_rpy=(0.0, 0.35, 0.0),
                accepted_categories=("vision",),
            ),
            MountFrameSpec(
                name="left_tool0",
                parent_link="left_wrist_link",
                origin_xyz=(0.0, 0.0, 0.072),
                accepted_categories=("actuator", "feedback"),
            ),
            MountFrameSpec(
                name="right_tool0",
                parent_link="right_wrist_link",
                origin_xyz=(0.0, 0.0, 0.072),
                accepted_categories=("actuator", "feedback"),
            ),
            MountFrameSpec(
                name="left_wrist_camera_mount",
                parent_link="left_wrist_link",
                origin_xyz=(0.032, 0.0, 0.028),
                origin_rpy=(0.0, 0.30, 0.0),
                accepted_categories=("vision",),
            ),
            MountFrameSpec(
                name="right_wrist_camera_mount",
                parent_link="right_wrist_link",
                origin_xyz=(0.032, 0.0, 0.028),
                origin_rpy=(0.0, 0.30, 0.0),
                accepted_categories=("vision",),
            ),
        ),
        default_bindings={
            "left_shoulder_yaw": "sim.servo",
            "left_shoulder_pitch": "sim.servo",
            "left_elbow_pitch": "sim.servo",
            "left_wrist_pitch": "sim.servo",
            "right_shoulder_yaw": "sim.servo",
            "right_shoulder_pitch": "sim.servo",
            "right_elbow_pitch": "sim.servo",
            "right_wrist_pitch": "sim.servo",
        },
    )
    (out / "design.yaml").write_text(dump_manifest_yaml(manifest), encoding="utf-8")
    return load_robot_design(out)


def write_discobolus_a6_design(
    dest_dir: str | Path,
    *,
    visibility: AssetVisibility = "community",
    owner_workspace_id: str | None = None,
    author: str = "hiyelx",
    design_id: str = "discobolus-a6",
) -> LoadedRobotDesign:
    """Write HIYELX Discobolus A6 (6-DOF Spherical-Wrist Industrial Arm)."""
    out = Path(dest_dir).resolve()
    out.mkdir(parents=True, exist_ok=True)
    (out / "model.urdf").write_text(DISCOBOLUS_A6_URDF_XML, encoding="utf-8")

    manifest = RobotDesignManifest(
        id=design_id,
        name="HIYELX Discobolus A6 · 6-DOF Industrial Arm",
        version="1.0.0",
        archetype="arm",
        visibility=visibility,
        owner_workspace_id=owner_workspace_id,
        author=author,
        license="Apache-2.0",
        description=(
            "UR5e-class 6-DOF spherical-wrist industrial collaborative arm (850 mm reach, 5.0 kg "
            "payload, +/-0.03 mm repeatability) with ISO-9409 tool0, wrist RGB-D, and 6-axis F/T."
        ),
        tags=("discobolus", "industrial", "6-dof", "collaborative", "se3", "verified"),
        urdf="model.urdf",
        floating_base=False,
        kinematic_groups={
            "arm": KinematicGroupSpec(
                joints=("joint_1", "joint_2", "joint_3", "joint_4", "joint_5", "joint_6"),
                end_effector_link="flange_link",
                role="manipulator",
            ),
        },
        mounts=(
            MountFrameSpec(
                name="tool0",
                parent_link="flange_link",
                origin_xyz=(0.0, 0.0, 0.065),
                origin_rpy=(0.0, 0.0, 0.0),
                accepted_categories=("actuator", "feedback"),
            ),
            MountFrameSpec(
                name="wrist_camera_mount",
                parent_link="wrist_link",
                origin_xyz=(0.042, 0.0, 0.045),
                origin_rpy=(0.0, 0.25, 0.0),
                accepted_categories=("vision",),
            ),
            MountFrameSpec(
                name="wrist_ft_mount",
                parent_link="flange_link",
                origin_xyz=(0.0, 0.0, 0.030),
                origin_rpy=(0.0, 0.0, 0.0),
                accepted_categories=("feedback", "spatial"),
            ),
        ),
        default_bindings={
            "joint_1": "sim.servo",
            "joint_2": "sim.servo",
            "joint_3": "sim.servo",
            "joint_4": "sim.servo",
            "joint_5": "sim.servo",
            "joint_6": "sim.servo",
        },
    )
    (out / "design.yaml").write_text(dump_manifest_yaml(manifest), encoding="utf-8")
    return load_robot_design(out)


# Backward-compatible factory wrappers
def write_pan_tilt_gimbal_design(
    dest_dir: str | Path,
    *,
    visibility: AssetVisibility = "community",
    owner_workspace_id: str | None = None,
    author: str = "hiyelx",
) -> LoadedRobotDesign:
    return write_apollo_g2_design(
        dest_dir,
        visibility=visibility,
        owner_workspace_id=owner_workspace_id,
        author=author,
    )


def write_rover_diff_design(
    dest_dir: str | Path,
    *,
    visibility: AssetVisibility = "community",
    owner_workspace_id: str | None = None,
    author: str = "hiyelx",
) -> LoadedRobotDesign:
    return write_nike_r2_design(
        dest_dir,
        visibility=visibility,
        owner_workspace_id=owner_workspace_id,
        author=author,
    )


def write_so101_reference_design(
    dest_dir: str | Path,
    *,
    visibility: AssetVisibility = "local",
    owner_workspace_id: str | None = None,
    author: str = "hiyelx",
) -> LoadedRobotDesign:
    """Backward-compatible SO-101 initializer writing the Kouros S5 5-DOF URDF."""
    return write_kouros_s5_design(
        dest_dir,
        visibility=visibility,
        owner_workspace_id=owner_workspace_id,
        author=author,
        design_id="so101-arm",
    )


def write_bimanual_starter_design(
    dest_dir: str | Path,
    *,
    visibility: AssetVisibility = "community",
    owner_workspace_id: str | None = None,
    author: str = "hiyelx",
) -> LoadedRobotDesign:
    return write_laocoon_b8_design(
        dest_dir,
        visibility=visibility,
        owner_workspace_id=owner_workspace_id,
        author=author,
    )


def write_arm_6dof_pro_design(
    dest_dir: str | Path,
    *,
    visibility: AssetVisibility = "community",
    owner_workspace_id: str | None = None,
    author: str = "hiyelx",
) -> LoadedRobotDesign:
    return write_discobolus_a6_design(
        dest_dir,
        visibility=visibility,
        owner_workspace_id=owner_workspace_id,
        author=author,
    )


def seed_verified_hiyelx_designs(
    library_root: str | Path,
    *,
    overwrite: bool = False,
) -> tuple[LoadedRobotDesign, ...]:
    """Seed all 5 curated ``@hiyelx`` Flagship Robot designs under ``library_root``."""
    root = Path(library_root).resolve() / "designs" / "community" / "hiyelx"
    specs = (
        ("discobolus-a6", write_discobolus_a6_design),
        ("kouros-s5", write_kouros_s5_design),
        ("laocoon-b8", write_laocoon_b8_design),
        ("lagari-r2", write_lagari_r2_design),
        ("hera-m6", write_hera_m6_design),
    )
    seeded: list[LoadedRobotDesign] = []
    for design_id, writer in specs:
        target = root / design_id / "1.0.0"
        if overwrite or not (target / "design.yaml").is_file():
            seeded.append(writer(target, visibility="community", author="hiyelx"))
        else:
            seeded.append(load_robot_design(target))
    return tuple(seeded)
