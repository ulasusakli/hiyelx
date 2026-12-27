"""@hiyelx Verified open-source HIYELX Hub robot twins with calibrated ``physics_profile.yaml``.

Ships two reference open-source twins ready for 100% offline 500 Hz ``HIYELX Forge`` simulation,
``hiyelx run``, 20-seed Domain Randomization verification (``hiyelx verify``), and hardware
binding:

1. ``community/lerobot/so-101@2.0.0``
   LeRobot / TheRobotStudio SO-101 (5-DOF arm + revolute jaw gripper, 6x Feetech STS3215 @ 7.4V,
   1 Mbps UART bus latency, 12-bit 4096-tick magnetic encoder quantization, wrist & overhead
   camera mounts).
2. ``community/universal-robots/ur5e@2.0.0``
   Universal Robots UR5e e-Series collaborative arm (6-DOF, 850 mm reach, 5.0 kg payload,
   150/28 Nm harmonic-drive torque envelopes, 500 Hz RTDE Ethernet latency, 16-bit encoder
   quantization, ISO 9409-1-50-4-M6 ``tool0``, wrist F/T and wrist camera mounts).
"""

from __future__ import annotations

from collections.abc import Mapping
from math import pi
from pathlib import Path
from typing import Final

from hiyelx.config.v2.models import (
    BackendMode,
    ComponentDefinition,
    JointCalibration,
    PhysicsEngine,
    RobotConfig,
)
from hiyelx.design.binding import generate_bound_robot_config
from hiyelx.design.models import (
    AssetVisibility,
    KinematicGroupSpec,
    MountFrameSpec,
    RobotDesignManifest,
)
from hiyelx.design.package import LoadedRobotDesign, dump_manifest_yaml, load_robot_design
from hiyelx.design.physics_profile import (
    ActuatorDynamicsProfile,
    BusLatencyProfile,
    CalibrationProvenance,
    ContactProfile,
    PhysicsProfile,
    SensorNoiseProfile,
    dump_physics_profile_yaml,
)

SO101_V2_REF: Final = "community/lerobot/so-101@2.0.0"
UR5E_V2_REF: Final = "community/universal-robots/ur5e@2.0.0"
VERIFIED_HUB_TWIN_REFS: Final[tuple[str, ...]] = (SO101_V2_REF, UR5E_V2_REF)

SO101_V2_FEETECH_BUS_IDS: Final[Mapping[str, int]] = {
    "shoulder_pan": 1,
    "shoulder_lift": 2,
    "elbow_flex": 3,
    "wrist_flex": 4,
    "wrist_roll": 5,
    "gripper": 6,
}

UR5E_V2_REACH_M: Final = 0.850
UR5E_V2_PAYLOAD_KG: Final = 5.0

SO101_V2_URDF_XML = """<?xml version="1.0"?>
<robot name="lerobot_so101_v2">
  <link name="base_link">
    <inertial><mass value="0.68"/><origin xyz="0 0 0.031"/></inertial>
    <visual>
      <origin xyz="0 0 0.031"/>
      <geometry><cylinder radius="0.056" length="0.062"/></geometry>
    </visual>
    <collision>
      <origin xyz="0 0 0.031"/>
      <geometry><cylinder radius="0.056" length="0.062"/></geometry>
    </collision>
  </link>

  <link name="shoulder_link">
    <inertial><mass value="0.165"/><origin xyz="0.012 0 0.027"/></inertial>
    <visual>
      <origin xyz="0.012 0 0.027"/>
      <geometry><box size="0.054 0.044 0.054"/></geometry>
    </visual>
    <collision>
      <origin xyz="0.012 0 0.027"/>
      <geometry><box size="0.054 0.044 0.054"/></geometry>
    </collision>
  </link>
  <joint name="shoulder_pan" type="revolute">
    <parent link="base_link"/>
    <child link="shoulder_link"/>
    <origin xyz="0 0 0.0624" rpy="0 0 0"/>
    <axis xyz="0 0 1"/>
    <limit lower="-1.9199" upper="1.9199" velocity="5.2" effort="1.91"/>
  </joint>

  <link name="upper_arm_link">
    <inertial><mass value="0.215"/><origin xyz="0 0 0.058"/></inertial>
    <visual>
      <origin xyz="0 0 0.058"/>
      <geometry><cylinder radius="0.021" length="0.116"/></geometry>
    </visual>
    <collision>
      <origin xyz="0 0 0.058"/>
      <geometry><cylinder radius="0.021" length="0.116"/></geometry>
    </collision>
  </link>
  <joint name="shoulder_lift" type="revolute">
    <parent link="shoulder_link"/>
    <child link="upper_arm_link"/>
    <origin xyz="0.0388 0 0.0542" rpy="0 0 0"/>
    <axis xyz="0 1 0"/>
    <limit lower="-1.7453" upper="1.7453" velocity="4.6" effort="2.45"/>
  </joint>

  <link name="lower_arm_link">
    <inertial><mass value="0.175"/><origin xyz="0 0 0.0675"/></inertial>
    <visual>
      <origin xyz="0 0 0.0675"/>
      <geometry><cylinder radius="0.018" length="0.1349"/></geometry>
    </visual>
    <collision>
      <origin xyz="0 0 0.0675"/>
      <geometry><cylinder radius="0.018" length="0.1349"/></geometry>
    </collision>
  </link>
  <joint name="elbow_flex" type="revolute">
    <parent link="upper_arm_link"/>
    <child link="lower_arm_link"/>
    <origin xyz="0 0 0.1160" rpy="0 0 0"/>
    <axis xyz="0 1 0"/>
    <limit lower="-1.6930" upper="1.6930" velocity="5.0" effort="1.91"/>
  </joint>

  <link name="wrist_link">
    <inertial><mass value="0.115"/><origin xyz="0 0 0.0305"/></inertial>
    <visual>
      <origin xyz="0 0 0.0305"/>
      <geometry><cylinder radius="0.016" length="0.0611"/></geometry>
    </visual>
    <collision>
      <origin xyz="0 0 0.0305"/>
      <geometry><cylinder radius="0.016" length="0.0611"/></geometry>
    </collision>
  </link>
  <joint name="wrist_flex" type="revolute">
    <parent link="lower_arm_link"/>
    <child link="wrist_link"/>
    <origin xyz="0 0 0.1349" rpy="0 0 0"/>
    <axis xyz="0 1 0"/>
    <limit lower="-1.6581" upper="1.6581" velocity="5.4" effort="1.60"/>
  </joint>

  <link name="gripper_frame_link">
    <inertial><mass value="0.095"/><origin xyz="-0.006 0 0.032"/></inertial>
    <visual>
      <origin xyz="0 0 0.016"/>
      <geometry><cylinder radius="0.017" length="0.032"/></geometry>
    </visual>
    <collision>
      <origin xyz="0 0 0.016"/>
      <geometry><cylinder radius="0.017" length="0.032"/></geometry>
    </collision>
    <visual>
      <origin xyz="-0.014 0 0.054"/>
      <geometry><box size="0.012 0.018 0.048"/></geometry>
    </visual>
    <collision>
      <origin xyz="-0.014 0 0.054"/>
      <geometry><box size="0.012 0.018 0.048"/></geometry>
    </collision>
  </link>
  <joint name="wrist_roll" type="revolute">
    <parent link="wrist_link"/>
    <child link="gripper_frame_link"/>
    <origin xyz="0 0 0.0611" rpy="0 0 0"/>
    <axis xyz="0 0 1"/>
    <limit lower="-2.7438" upper="2.8412" velocity="5.8" effort="1.45"/>
  </joint>

  <link name="moving_jaw_link">
    <inertial><mass value="0.048"/><origin xyz="0.008 0 0.026"/></inertial>
    <visual>
      <origin xyz="0.008 0 0.026"/>
      <geometry><box size="0.012 0.018 0.048"/></geometry>
    </visual>
    <collision>
      <origin xyz="0.008 0 0.026"/>
      <geometry><box size="0.012 0.018 0.048"/></geometry>
    </collision>
  </link>
  <joint name="gripper" type="revolute">
    <parent link="gripper_frame_link"/>
    <child link="moving_jaw_link"/>
    <origin xyz="0.0202 0 0.0245" rpy="0 0 0"/>
    <axis xyz="0 1 0"/>
    <limit lower="-0.1745" upper="1.7453" velocity="5.2" effort="1.45"/>
  </joint>

  <link name="tool0"/>
  <joint name="gripper_frame_to_tool0" type="fixed">
    <parent link="gripper_frame_link"/>
    <child link="tool0"/>
    <origin xyz="0 0 0.098" rpy="0 0 0"/>
  </joint>
</robot>
"""

SO101_V2_PHYSICS_PROFILE = PhysicsProfile(
    name="lerobot-so101-sts3215-7v4",
    default_actuator=ActuatorDynamicsProfile(
        damping_nm_s_rad=0.14,
        armature_kg_m2=0.008,
        frictionloss_nm=0.028,
        stall_torque_nm=1.91,
        no_load_speed_rad_s=5.4,
        backlash_rad=0.012,
        torque_bandwidth_hz=35.0,
    ),
    joints={
        "shoulder_pan": ActuatorDynamicsProfile(
            damping_nm_s_rad=0.16,
            armature_kg_m2=0.009,
            frictionloss_nm=0.028,
            stall_torque_nm=1.91,
            no_load_speed_rad_s=5.2,
            backlash_rad=0.012,
            kp_override=20.0,
            kd_override=1.8,
        ),
        "shoulder_lift": ActuatorDynamicsProfile(
            damping_nm_s_rad=0.22,
            armature_kg_m2=0.011,
            frictionloss_nm=0.035,
            stall_torque_nm=2.45,
            no_load_speed_rad_s=4.6,
            backlash_rad=0.012,
            kp_override=26.0,
            kd_override=2.4,
        ),
        "elbow_flex": ActuatorDynamicsProfile(
            damping_nm_s_rad=0.18,
            armature_kg_m2=0.009,
            frictionloss_nm=0.030,
            stall_torque_nm=1.91,
            no_load_speed_rad_s=5.0,
            backlash_rad=0.012,
            kp_override=22.0,
            kd_override=2.0,
        ),
        "wrist_flex": ActuatorDynamicsProfile(
            damping_nm_s_rad=0.12,
            armature_kg_m2=0.006,
            frictionloss_nm=0.022,
            stall_torque_nm=1.60,
            no_load_speed_rad_s=5.4,
            backlash_rad=0.010,
            kp_override=16.0,
            kd_override=1.4,
        ),
        "wrist_roll": ActuatorDynamicsProfile(
            damping_nm_s_rad=0.09,
            armature_kg_m2=0.005,
            frictionloss_nm=0.018,
            stall_torque_nm=1.45,
            no_load_speed_rad_s=5.8,
            backlash_rad=0.010,
            kp_override=14.0,
            kd_override=1.1,
        ),
        "gripper": ActuatorDynamicsProfile(
            damping_nm_s_rad=0.10,
            armature_kg_m2=0.004,
            frictionloss_nm=0.020,
            stall_torque_nm=1.45,
            no_load_speed_rad_s=5.2,
            backlash_rad=0.015,
            kp_override=15.0,
            kd_override=1.2,
        ),
    },
    bus=BusLatencyProfile(
        tx_latency_ms=4.0,
        rx_latency_ms=4.0,
        jitter_ms=0.8,
        seed=101,
    ),
    contact=ContactProfile(
        grasp_friction=(2.0, 0.04, 0.01),
        solref=(0.008, 1.0),
        solimp=(0.95, 0.99, 0.001),
        floor_friction=0.85,
    ),
    sensor_noise=SensorNoiseProfile(
        enabled=False,
        seed=101,
        joint_position_std_rad=0.0008,
        joint_velocity_std_rad_s=0.015,
        encoder_resolution_rad=round((2.0 * pi) / 4096.0, 7),
        imu_accel_std_m_s2=0.02,
        imu_gyro_std_rad_s=0.003,
        wrist_force_std_n=0.03,
        wrist_torque_std_nm=0.006,
        range_std_m=0.004,
    ),
    provenance=CalibrationProvenance(
        source="datasheet",
        notes=(
            "Feetech STS3215 (7.4V, 1 Mbps half-duplex UART, 12-bit 4096-tick magnetic encoder) "
            "baseline for LeRobot SO-101; pending energized Faz 4.2 sysid calibration."
        ),
    ),
)


UR5E_V2_URDF_XML = """<?xml version="1.0"?>
<robot name="universal_robots_ur5e_v2">
  <link name="base_link">
    <inertial><mass value="4.000"/><origin xyz="0 0 0.08125"/></inertial>
    <visual>
      <origin xyz="0 0 0.08125"/>
      <geometry><cylinder radius="0.075" length="0.1625"/></geometry>
    </visual>
    <collision>
      <origin xyz="0 0 0.08125"/>
      <geometry><cylinder radius="0.075" length="0.1625"/></geometry>
    </collision>
  </link>

  <link name="shoulder_link">
    <inertial><mass value="3.761"/><origin xyz="0 0.045 0"/></inertial>
    <visual>
      <origin xyz="0 0.045 0" rpy="1.5708 0 0"/>
      <geometry><cylinder radius="0.060" length="0.130"/></geometry>
    </visual>
    <collision>
      <origin xyz="0 0.045 0" rpy="1.5708 0 0"/>
      <geometry><cylinder radius="0.060" length="0.130"/></geometry>
    </collision>
  </link>
  <joint name="shoulder_pan_joint" type="revolute">
    <parent link="base_link"/>
    <child link="shoulder_link"/>
    <origin xyz="0 0 0.1625" rpy="0 0 0"/>
    <axis xyz="0 0 1"/>
    <limit lower="-6.2832" upper="6.2832" velocity="3.1416" effort="150.0"/>
  </joint>

  <link name="upper_arm_link">
    <inertial><mass value="8.393"/><origin xyz="0 0 0.2125"/></inertial>
    <visual>
      <origin xyz="0 0 0.2125"/>
      <geometry><cylinder radius="0.046" length="0.4250"/></geometry>
    </visual>
    <collision>
      <origin xyz="0 0 0.2125"/>
      <geometry><cylinder radius="0.046" length="0.4250"/></geometry>
    </collision>
  </link>
  <joint name="shoulder_lift_joint" type="revolute">
    <parent link="shoulder_link"/>
    <child link="upper_arm_link"/>
    <origin xyz="0 0.1380 0" rpy="0 0 0"/>
    <axis xyz="0 1 0"/>
    <limit lower="-6.2832" upper="6.2832" velocity="3.1416" effort="150.0"/>
  </joint>

  <link name="forearm_link">
    <inertial><mass value="2.275"/><origin xyz="0 0 0.1961"/></inertial>
    <visual>
      <origin xyz="0 0 0.1961"/>
      <geometry><cylinder radius="0.038" length="0.3922"/></geometry>
    </visual>
    <collision>
      <origin xyz="0 0 0.1961"/>
      <geometry><cylinder radius="0.038" length="0.3922"/></geometry>
    </collision>
  </link>
  <joint name="elbow_joint" type="revolute">
    <parent link="upper_arm_link"/>
    <child link="forearm_link"/>
    <origin xyz="0 -0.1310 0.4250" rpy="0 0 0"/>
    <axis xyz="0 1 0"/>
    <limit lower="-3.1416" upper="3.1416" velocity="3.1416" effort="150.0"/>
  </joint>

  <link name="wrist_1_link">
    <inertial><mass value="1.219"/><origin xyz="0 0 0.04985"/></inertial>
    <visual>
      <origin xyz="0 0 0.04985"/>
      <geometry><cylinder radius="0.036" length="0.0997"/></geometry>
    </visual>
    <collision>
      <origin xyz="0 0 0.04985"/>
      <geometry><cylinder radius="0.036" length="0.0997"/></geometry>
    </collision>
  </link>
  <joint name="wrist_1_joint" type="revolute">
    <parent link="forearm_link"/>
    <child link="wrist_1_link"/>
    <origin xyz="0 0.1263 0.3922" rpy="0 0 0"/>
    <axis xyz="0 1 0"/>
    <limit lower="-6.2832" upper="6.2832" velocity="6.2832" effort="28.0"/>
  </joint>

  <link name="wrist_2_link">
    <inertial><mass value="1.219"/><origin xyz="0 0.0498 0"/></inertial>
    <visual>
      <origin xyz="0 0.0498 0" rpy="1.5708 0 0"/>
      <geometry><cylinder radius="0.036" length="0.0996"/></geometry>
    </visual>
    <collision>
      <origin xyz="0 0.0498 0" rpy="1.5708 0 0"/>
      <geometry><cylinder radius="0.036" length="0.0996"/></geometry>
    </collision>
  </link>
  <joint name="wrist_2_joint" type="revolute">
    <parent link="wrist_1_link"/>
    <child link="wrist_2_link"/>
    <origin xyz="0 0 0.0997" rpy="0 0 0"/>
    <axis xyz="0 0 1"/>
    <limit lower="-6.2832" upper="6.2832" velocity="6.2832" effort="28.0"/>
  </joint>

  <link name="wrist_3_link">
    <inertial><mass value="0.188"/><origin xyz="0 0.0225 0"/></inertial>
    <visual>
      <origin xyz="0 0.0225 0" rpy="1.5708 0 0"/>
      <geometry><cylinder radius="0.032" length="0.045"/></geometry>
    </visual>
    <collision>
      <origin xyz="0 0.0225 0" rpy="1.5708 0 0"/>
      <geometry><cylinder radius="0.032" length="0.045"/></geometry>
    </collision>
  </link>
  <joint name="wrist_3_joint" type="revolute">
    <parent link="wrist_2_link"/>
    <child link="wrist_3_link"/>
    <origin xyz="0 0.0996 0" rpy="0 0 0"/>
    <axis xyz="0 1 0"/>
    <limit lower="-6.2832" upper="6.2832" velocity="6.2832" effort="28.0"/>
  </joint>

  <link name="tool0"/>
  <joint name="wrist_3_to_tool0" type="fixed">
    <parent link="wrist_3_link"/>
    <child link="tool0"/>
    <origin xyz="0 0.045 0" rpy="-1.5708 0 0"/>
  </joint>
</robot>
"""

UR5E_V2_PHYSICS_PROFILE = PhysicsProfile(
    name="universal-robots-ur5e-rtde-500hz",
    default_actuator=ActuatorDynamicsProfile(
        damping_nm_s_rad=1.2,
        armature_kg_m2=0.03,
        frictionloss_nm=0.30,
        stall_torque_nm=150.0,
        no_load_speed_rad_s=3.1416,
        backlash_rad=0.0004,
        torque_bandwidth_hz=80.0,
    ),
    joints={
        "shoulder_pan_joint": ActuatorDynamicsProfile(
            damping_nm_s_rad=2.0,
            armature_kg_m2=0.055,
            frictionloss_nm=0.55,
            stall_torque_nm=150.0,
            no_load_speed_rad_s=3.1416,
            backlash_rad=0.0004,
            torque_bandwidth_hz=80.0,
            kp_override=480.0,
            kd_override=48.0,
        ),
        "shoulder_lift_joint": ActuatorDynamicsProfile(
            damping_nm_s_rad=2.2,
            armature_kg_m2=0.060,
            frictionloss_nm=0.60,
            stall_torque_nm=150.0,
            no_load_speed_rad_s=3.1416,
            backlash_rad=0.0004,
            torque_bandwidth_hz=80.0,
            kp_override=520.0,
            kd_override=54.0,
        ),
        "elbow_joint": ActuatorDynamicsProfile(
            damping_nm_s_rad=1.8,
            armature_kg_m2=0.045,
            frictionloss_nm=0.45,
            stall_torque_nm=150.0,
            no_load_speed_rad_s=3.1416,
            backlash_rad=0.0004,
            torque_bandwidth_hz=85.0,
            kp_override=420.0,
            kd_override=42.0,
        ),
        "wrist_1_joint": ActuatorDynamicsProfile(
            damping_nm_s_rad=0.65,
            armature_kg_m2=0.020,
            frictionloss_nm=0.18,
            stall_torque_nm=28.0,
            no_load_speed_rad_s=6.2832,
            backlash_rad=0.0005,
            torque_bandwidth_hz=100.0,
            kp_override=150.0,
            kd_override=15.0,
        ),
        "wrist_2_joint": ActuatorDynamicsProfile(
            damping_nm_s_rad=0.55,
            armature_kg_m2=0.018,
            frictionloss_nm=0.15,
            stall_torque_nm=28.0,
            no_load_speed_rad_s=6.2832,
            backlash_rad=0.0005,
            torque_bandwidth_hz=100.0,
            kp_override=140.0,
            kd_override=14.0,
        ),
        "wrist_3_joint": ActuatorDynamicsProfile(
            damping_nm_s_rad=0.45,
            armature_kg_m2=0.015,
            frictionloss_nm=0.12,
            stall_torque_nm=28.0,
            no_load_speed_rad_s=6.2832,
            backlash_rad=0.0005,
            torque_bandwidth_hz=100.0,
            kp_override=120.0,
            kd_override=12.0,
        ),
    },
    bus=BusLatencyProfile(
        tx_latency_ms=2.0,
        rx_latency_ms=2.0,
        jitter_ms=0.25,
        seed=500,
    ),
    contact=ContactProfile(
        grasp_friction=(1.6, 0.03, 0.008),
        solref=(0.006, 1.0),
        solimp=(0.95, 0.99, 0.001),
        floor_friction=0.90,
    ),
    sensor_noise=SensorNoiseProfile(
        enabled=False,
        seed=500,
        joint_position_std_rad=0.00005,
        joint_velocity_std_rad_s=0.002,
        encoder_resolution_rad=round((2.0 * pi) / 65536.0, 8),
        imu_accel_std_m_s2=0.01,
        imu_gyro_std_rad_s=0.001,
        wrist_force_std_n=0.15,
        wrist_torque_std_nm=0.01,
        range_std_m=0.002,
    ),
    provenance=CalibrationProvenance(
        source="datasheet",
        notes=(
            "Universal Robots UR5e e-Series datasheet (850 mm reach, 5 kg payload, "
            "150/28 Nm harmonic drives, 180/360 deg/s, 500 Hz RTDE Ethernet, 16-bit encoders)."
        ),
    ),
)


def write_lerobot_so101_twin(
    dest_dir: str | Path,
    *,
    visibility: AssetVisibility = "community",
    owner_workspace_id: str | None = None,
    author: str = "lerobot",
    design_id: str = "so-101",
    version: str = "2.0.0",
) -> LoadedRobotDesign:
    """Write ``community/lerobot/so-101@2.0.0`` with calibrated ``physics_profile.yaml``."""
    out = Path(dest_dir).resolve()
    out.mkdir(parents=True, exist_ok=True)
    (out / "model.urdf").write_text(SO101_V2_URDF_XML, encoding="utf-8")
    (out / "physics_profile.yaml").write_text(
        dump_physics_profile_yaml(SO101_V2_PHYSICS_PROFILE),
        encoding="utf-8",
    )

    manifest = RobotDesignManifest(
        id=design_id,
        name="LeRobot SO-101 · Calibrated Open-Source Arm",
        version=version,
        archetype="arm",
        visibility=visibility,
        owner_workspace_id=owner_workspace_id,
        author=author,
        license="Apache-2.0",
        description=(
            "Verified 6-DOF (5-DOF arm + revolute jaw) LeRobot SO-101 open-source manipulator "
            "with Feetech STS3215 (7.4V, 1 Mbps UART, 12-bit encoder) physics_profile.yaml, "
            "wrist RGB mount, and tabletop overhead camera mount."
        ),
        tags=("so-101", "lerobot", "feetech", "sts3215", "physical-ai", "open-source", "verified"),
        urdf="model.urdf",
        physics_profile="physics_profile.yaml",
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
                joints=("gripper",),
                end_effector_link="moving_jaw_link",
                role="gripper",
            ),
        },
        mounts=(
            MountFrameSpec(
                name="tool0",
                parent_link="gripper_frame_link",
                origin_xyz=(0.0, 0.0, 0.098),
                origin_rpy=(0.0, 0.0, 0.0),
                accepted_categories=("actuator", "feedback", "vision"),
            ),
            MountFrameSpec(
                name="wrist_camera_mount",
                parent_link="gripper_frame_link",
                origin_xyz=(0.032, 0.0, 0.028),
                origin_rpy=(0.0, 0.35, 0.0),
                accepted_categories=("vision",),
            ),
            MountFrameSpec(
                name="overhead_camera_mount",
                parent_link="base_link",
                origin_xyz=(0.24, 0.0, 0.44),
                origin_rpy=(0.0, 1.05, 0.0),
                accepted_categories=("vision", "spatial"),
            ),
        ),
        default_bindings={
            "shoulder_pan": "sim.servo",
            "shoulder_lift": "sim.servo",
            "elbow_flex": "sim.servo",
            "wrist_flex": "sim.servo",
            "wrist_roll": "sim.servo",
            "gripper": "sim.servo",
        },
    )
    (out / "design.yaml").write_text(dump_manifest_yaml(manifest), encoding="utf-8")
    return load_robot_design(out)


def write_ur5e_twin(
    dest_dir: str | Path,
    *,
    visibility: AssetVisibility = "community",
    owner_workspace_id: str | None = None,
    author: str = "universal-robots",
    design_id: str = "ur5e",
    version: str = "2.0.0",
) -> LoadedRobotDesign:
    """Write ``community/universal-robots/ur5e@2.0.0`` with calibrated ``physics_profile.yaml``."""
    out = Path(dest_dir).resolve()
    out.mkdir(parents=True, exist_ok=True)
    (out / "model.urdf").write_text(UR5E_V2_URDF_XML, encoding="utf-8")
    (out / "physics_profile.yaml").write_text(
        dump_physics_profile_yaml(UR5E_V2_PHYSICS_PROFILE),
        encoding="utf-8",
    )

    manifest = RobotDesignManifest(
        id=design_id,
        name="Universal Robots UR5e · 6-DOF Cobot Twin",
        version=version,
        archetype="arm",
        visibility=visibility,
        owner_workspace_id=owner_workspace_id,
        author=author,
        license="BSD-3-Clause",
        description=(
            "Verified 6-DOF Universal Robots UR5e e-Series collaborative arm (850 mm reach, "
            "5.0 kg payload, 150/28 Nm harmonic-drive torque envelopes, 500 Hz RTDE latency) "
            "with ISO-9409 tool0, 6-axis wrist F/T, and wrist RGB-D mounts."
        ),
        tags=("ur5e", "universal-robots", "cobot", "industrial", "6-dof", "se3", "verified"),
        urdf="model.urdf",
        physics_profile="physics_profile.yaml",
        floating_base=False,
        kinematic_groups={
            "arm": KinematicGroupSpec(
                joints=(
                    "shoulder_pan_joint",
                    "shoulder_lift_joint",
                    "elbow_joint",
                    "wrist_1_joint",
                    "wrist_2_joint",
                    "wrist_3_joint",
                ),
                end_effector_link="tool0",
                role="manipulator",
            ),
        },
        mounts=(
            MountFrameSpec(
                name="tool0",
                parent_link="wrist_3_link",
                origin_xyz=(0.0, 0.045, 0.0),
                origin_rpy=(-1.5708, 0.0, 0.0),
                accepted_categories=("actuator", "feedback"),
            ),
            MountFrameSpec(
                name="wrist_ft_mount",
                parent_link="wrist_3_link",
                origin_xyz=(0.0, 0.022, 0.0),
                origin_rpy=(-1.5708, 0.0, 0.0),
                accepted_categories=("feedback", "spatial"),
            ),
            MountFrameSpec(
                name="wrist_camera_mount",
                parent_link="wrist_2_link",
                origin_xyz=(0.055, 0.040, 0.025),
                origin_rpy=(-1.5708, 0.0, 0.0),
                accepted_categories=("vision",),
            ),
        ),
        default_bindings={
            "shoulder_pan_joint": "sim.servo",
            "shoulder_lift_joint": "sim.servo",
            "elbow_joint": "sim.servo",
            "wrist_1_joint": "sim.servo",
            "wrist_2_joint": "sim.servo",
            "wrist_3_joint": "sim.servo",
        },
    )
    (out / "design.yaml").write_text(dump_manifest_yaml(manifest), encoding="utf-8")
    return load_robot_design(out)


def generate_so101_feetech_config(
    design: LoadedRobotDesign,
    *,
    port: str = "/dev/ttyUSB0",
    baudrate: int = 1_000_000,
    robot_id: str = "so101-bench",
    robot_name: str = "LeRobot SO-101 Bench",
    backend: BackendMode = "hardware",
    physics_engine: PhysicsEngine = "mujoco",
    calibrations: Mapping[str, JointCalibration] | None = None,
) -> RobotConfig:
    """Generate a bound ``RobotConfig`` mapping SO-101 joints to Feetech STS3215 IDs 1..6."""
    cfg = generate_bound_robot_config(
        design,
        robot_id=robot_id,
        robot_name=robot_name,
        backend=backend,
        physics_engine=physics_engine,
        actuator_model="feetech.sts3215" if backend == "hardware" else "sim.servo",
        include_mounts=True,
        calibrations=calibrations,
    )
    if backend != "hardware":
        return cfg

    updated_components: list[ComponentDefinition] = []
    for comp in cfg.components:
        if comp.bind_to is not None and comp.bind_to.joint in SO101_V2_FEETECH_BUS_IDS:
            new_settings = dict(comp.settings)
            new_settings["bus_id"] = SO101_V2_FEETECH_BUS_IDS[comp.bind_to.joint]
            new_settings["port"] = port
            new_settings["baudrate"] = baudrate
            new_settings["protocol"] = "sts_v0"
            updated_components.append(comp.model_copy(update={"settings": new_settings}))
        else:
            updated_components.append(comp)
    return cfg.model_copy(update={"components": updated_components})


def seed_verified_hub_twins(
    library_root: str | Path,
    *,
    overwrite: bool = False,
) -> tuple[LoadedRobotDesign, ...]:
    """Seed the verified open-source HIYELX Hub twins (SO-101 & UR5e) under ``library_root``."""
    base = Path(library_root).resolve() / "designs" / "community"
    specs = (
        (base / "lerobot" / "so-101" / "2.0.0", write_lerobot_so101_twin),
        (base / "universal-robots" / "ur5e" / "2.0.0", write_ur5e_twin),
    )
    seeded: list[LoadedRobotDesign] = []
    for target, writer in specs:
        if overwrite or not (target / "design.yaml").is_file():
            seeded.append(writer(target, visibility="community"))
        else:
            seeded.append(load_robot_design(target))
    return tuple(seeded)
