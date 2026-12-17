import type { LibraryDesignDetail } from "@hiyelx/api-client";
import type { RobotConfig } from "@hiyelx/config-engine";

export type LibraryMountSpec = LibraryDesignDetail["mounts"][number];

const STORAGE_KEY = "hiyelx.studio.designs.v1";

/**
 * Legacy community design_ref aliases preserved for backward compatibility with
 * pre-v1.2 robot.yaml files.
 */
export const LEGACY_DESIGN_REF_ALIASES: Readonly<Record<string, string>> = {
  "community/hiyelx/arm-6dof@1.0.0": "community/hiyelx/discobolus-a6@1.0.0",
  "community/hiyelx/so101-arm@1.0.0": "community/hiyelx/kouros-s5@1.0.0",
  "community/hiyelx/bimanual-starter@1.0.0": "community/hiyelx/laocoon-b8@1.0.0",
  "community/hiyelx/rover-diff@1.0.0": "community/hiyelx/lagari-r2@1.0.0",
  "community/hiyelx/nike-r2@1.0.0": "community/hiyelx/lagari-r2@1.0.0",
  "community/hiyelx/pan-tilt-gimbal@1.0.0": "community/hiyelx/apollo-g2@1.0.0",
};

export function resolveCanonicalDesignRef(ref: string | null | undefined): string | null {
  if (!ref) return null;
  const trimmed = ref.trim();
  if (!trimmed) return null;
  return LEGACY_DESIGN_REF_ALIASES[trimmed] ?? trimmed;
}

/**
 * Single authoritative built-in offline catalog of the 5 curated Ancient Greek
 * Sculpture HIYELX RobotDesign packages (exact parity with Python presets.py).
 */
export const CURATED_ROBOT_DESIGNS: readonly LibraryDesignDetail[] = [
  {
    ref: "community/hiyelx/discobolus-a6@1.0.0",
    id: "discobolus-a6",
    name: "HIYELX Discobolus A6",
    version: "1.0.0",
    archetype: "arm",
    visibility: "community",
    owner_workspace_id: null,
    forked_from: null,
    author: "hiyelx",
    publisher: "hiyelx",
    tags: ["professional", "6-dof", "industrial", "se3", "verified"],
    license: "Apache-2.0",
    sha256: "discobolus601",
    verified: true,
    source_provider: "builtin_offline",
    description:
      "6-DOF spherical-wrist industrial reference arm (Z-Y-Y-Z-Y-Z) with ISO-9409 tool0 flange, wrist RGB-D camera mount, and 6-axis F/T mount.",
    root_link: "base_link",
    floating_base: false,
    mesh_url_prefix: "/api/v1/library/mesh/community/hiyelx/discobolus-a6/1.0.0",
    kinematic_groups: {
      arm: {
        joints: ["joint_1", "joint_2", "joint_3", "joint_4", "joint_5", "joint_6"],
        end_effector_link: "flange_link",
        role: "manipulator",
      },
    },
    mounts: [
      {
        name: "tool0",
        parent_link: "flange_link",
        origin_xyz: [0, 0, 0.065],
        origin_rpy: [0, 0, 0],
        accepted_categories: ["actuator", "feedback", "vision"],
      },
      {
        name: "wrist_camera_mount",
        parent_link: "wrist_link",
        origin_xyz: [0.042, 0, 0.045],
        origin_rpy: [0, 0.25, 0],
        accepted_categories: ["vision", "spatial"],
      },
      {
        name: "wrist_ft_mount",
        parent_link: "flange_link",
        origin_xyz: [0, 0, 0.03],
        origin_rpy: [0, 0, 0],
        accepted_categories: ["feedback", "spatial"],
      },
    ],
    links: [],
    joints: [
      {
        name: "joint_1",
        joint_type: "revolute",
        parent_link: "base_link",
        child_link: "shoulder_link",
        origin_xyz: [0, 0, 0.125],
        origin_rpy: [0, 0, 0],
        axis_xyz: [0, 0, 1],
        lower: -2.9671,
        upper: 2.9671,
        max_velocity: 3.14,
        max_effort: 45,
      },
      {
        name: "joint_2",
        joint_type: "revolute",
        parent_link: "shoulder_link",
        child_link: "upper_arm_link",
        origin_xyz: [0, 0.044, 0.06],
        origin_rpy: [0, 0, 0],
        axis_xyz: [0, 1, 0],
        lower: -1.92,
        upper: 1.92,
        max_velocity: 2.8,
        max_effort: 42,
      },
      {
        name: "joint_3",
        joint_type: "revolute",
        parent_link: "upper_arm_link",
        child_link: "elbow_link",
        origin_xyz: [0, -0.038, 0.26],
        origin_rpy: [0, 0, 0],
        axis_xyz: [0, 1, 0],
        lower: -2.35,
        upper: 2.35,
        max_velocity: 3.14,
        max_effort: 28,
      },
      {
        name: "joint_4",
        joint_type: "revolute",
        parent_link: "elbow_link",
        child_link: "forearm_link",
        origin_xyz: [0, 0, 0.145],
        origin_rpy: [0, 0, 0],
        axis_xyz: [0, 0, 1],
        lower: -3.1416,
        upper: 3.1416,
        max_velocity: 3.8,
        max_effort: 16,
      },
      {
        name: "joint_5",
        joint_type: "revolute",
        parent_link: "forearm_link",
        child_link: "wrist_link",
        origin_xyz: [0, 0, 0.115],
        origin_rpy: [0, 0, 0],
        axis_xyz: [0, 1, 0],
        lower: -2.18,
        upper: 2.18,
        max_velocity: 4.0,
        max_effort: 12,
      },
      {
        name: "joint_6",
        joint_type: "revolute",
        parent_link: "wrist_link",
        child_link: "flange_link",
        origin_xyz: [0, 0, 0.075],
        origin_rpy: [0, 0, 0],
        axis_xyz: [0, 0, 1],
        lower: -3.1416,
        upper: 3.1416,
        max_velocity: 5.0,
        max_effort: 8,
      },
    ],
    default_bindings: {
      joint_1: "sim.servo",
      joint_2: "sim.servo",
      joint_3: "sim.servo",
      joint_4: "sim.servo",
      joint_5: "sim.servo",
      joint_6: "sim.servo",
    },
  },
  {
    ref: "community/hiyelx/kouros-s5@1.0.0",
    id: "kouros-s5",
    name: "HIYELX Kouros S5",
    version: "1.0.0",
    archetype: "arm",
    visibility: "community",
    owner_workspace_id: null,
    forked_from: null,
    author: "hiyelx",
    publisher: "hiyelx",
    tags: ["academy-t2", "desktop", "physical-ai", "lerobot", "verified"],
    license: "Apache-2.0",
    sha256: "kouross50001",
    verified: true,
    source_provider: "builtin_offline",
    description:
      "5-DOF LeRobot/SO-101 compatible desktop manipulation arm + parallel jaw gripper with flush link geometry and wrist camera mount.",
    root_link: "base_link",
    floating_base: false,
    mesh_url_prefix: "/api/v1/library/mesh/community/hiyelx/kouros-s5/1.0.0",
    kinematic_groups: {
      arm: {
        joints: ["shoulder_pan", "shoulder_lift", "elbow_flex", "wrist_flex", "wrist_roll"],
        end_effector_link: "tool0",
        role: "manipulator",
      },
      gripper: {
        joints: ["gripper_jaw"],
        end_effector_link: "jaw_link",
        role: "gripper",
      },
    },
    mounts: [
      {
        name: "wrist_camera_mount",
        parent_link: "wrist_roll_link",
        origin_xyz: [0.032, 0, 0.025],
        origin_rpy: [0, 0.35, 0],
        accepted_categories: ["vision", "spatial"],
      },
      {
        name: "tool0",
        parent_link: "wrist_roll_link",
        origin_xyz: [0, 0, 0.095],
        origin_rpy: [0, 0, 0],
        accepted_categories: ["actuator", "feedback", "vision"],
      },
    ],
    links: [],
    joints: [
      {
        name: "shoulder_pan",
        joint_type: "revolute",
        parent_link: "base_link",
        child_link: "shoulder_link",
        origin_xyz: [0, 0, 0.064],
        origin_rpy: [0, 0, 0],
        axis_xyz: [0, 0, 1],
        lower: -2.0944,
        upper: 2.0944,
        max_velocity: 3.8,
        max_effort: 1.9,
      },
      {
        name: "shoulder_lift",
        joint_type: "revolute",
        parent_link: "shoulder_link",
        child_link: "upper_arm_link",
        origin_xyz: [0.028, 0, 0.056],
        origin_rpy: [0, 0, 0],
        axis_xyz: [0, 1, 0],
        lower: -1.5708,
        upper: 1.5708,
        max_velocity: 3.5,
        max_effort: 2.2,
      },
      {
        name: "elbow_flex",
        joint_type: "revolute",
        parent_link: "upper_arm_link",
        child_link: "lower_arm_link",
        origin_xyz: [0, 0, 0.132],
        origin_rpy: [0, 0, 0],
        axis_xyz: [0, 1, 0],
        lower: -1.7453,
        upper: 1.7453,
        max_velocity: 3.8,
        max_effort: 1.8,
      },
      {
        name: "wrist_flex",
        joint_type: "revolute",
        parent_link: "lower_arm_link",
        child_link: "wrist_link",
        origin_xyz: [0, 0, 0.124],
        origin_rpy: [0, 0, 0],
        axis_xyz: [0, 1, 0],
        lower: -1.6581,
        upper: 1.6581,
        max_velocity: 4.2,
        max_effort: 1.2,
      },
      {
        name: "wrist_roll",
        joint_type: "revolute",
        parent_link: "wrist_link",
        child_link: "wrist_roll_link",
        origin_xyz: [0, 0, 0.062],
        origin_rpy: [0, 0, 0],
        axis_xyz: [0, 0, 1],
        lower: -2.618,
        upper: 2.618,
        max_velocity: 4.5,
        max_effort: 1.0,
      },
      {
        name: "gripper_jaw",
        joint_type: "revolute",
        parent_link: "wrist_roll_link",
        child_link: "jaw_link",
        origin_xyz: [0.014, 0, 0.044],
        origin_rpy: [0, 0, 0],
        axis_xyz: [0, 1, 0],
        lower: 0,
        upper: 1.05,
        max_velocity: 4.0,
        max_effort: 0.9,
      },
    ],
    default_bindings: {
      shoulder_pan: "sim.servo",
      shoulder_lift: "sim.servo",
      elbow_flex: "sim.servo",
      wrist_flex: "sim.servo",
      wrist_roll: "sim.servo",
      gripper_jaw: "sim.gripper",
    },
  },
  {
    ref: "community/hiyelx/laocoon-b8@1.0.0",
    id: "laocoon-b8",
    name: "HIYELX Laocoon B8",
    version: "1.0.0",
    archetype: "bimanual",
    visibility: "community",
    owner_workspace_id: null,
    forked_from: null,
    author: "hiyelx",
    publisher: "hiyelx",
    tags: ["academy-t3", "bimanual", "2x4-dof", "multi-limb", "verified"],
    license: "Apache-2.0",
    sha256: "laocoonb8001",
    verified: true,
    source_provider: "builtin_offline",
    description:
      "2×4-DOF synchronized dual-arm bimanual platform with zero-shift flush torso shoulders, dual parallel grippers, head RGB-D visor, and cross-arm collision checking.",
    root_link: "torso_link",
    floating_base: false,
    mesh_url_prefix: "/api/v1/library/mesh/community/hiyelx/laocoon-b8/1.0.0",
    kinematic_groups: {
      arm_left: {
        joints: [
          "left_shoulder_yaw",
          "left_shoulder_pitch",
          "left_elbow_pitch",
          "left_wrist_pitch",
        ],
        end_effector_link: "left_tool0",
        role: "manipulator",
      },
      arm_right: {
        joints: [
          "right_shoulder_yaw",
          "right_shoulder_pitch",
          "right_elbow_pitch",
          "right_wrist_pitch",
        ],
        end_effector_link: "right_tool0",
        role: "manipulator",
      },
    },
    mounts: [
      {
        name: "head_camera_mount",
        parent_link: "torso_link",
        origin_xyz: [0.04, 0, 0.44],
        origin_rpy: [0, 0.28, 0],
        accepted_categories: ["vision", "spatial"],
      },
      {
        name: "left_tool0",
        parent_link: "left_wrist_link",
        origin_xyz: [0, 0, 0.072],
        origin_rpy: [0, 0, 0],
        accepted_categories: ["actuator", "feedback", "vision"],
      },
      {
        name: "right_tool0",
        parent_link: "right_wrist_link",
        origin_xyz: [0, 0, 0.072],
        origin_rpy: [0, 0, 0],
        accepted_categories: ["actuator", "feedback", "vision"],
      },
      {
        name: "left_wrist_camera_mount",
        parent_link: "left_wrist_link",
        origin_xyz: [0.032, 0, 0.028],
        origin_rpy: [0, 0.3, 0],
        accepted_categories: ["vision", "spatial"],
      },
      {
        name: "right_wrist_camera_mount",
        parent_link: "right_wrist_link",
        origin_xyz: [0.032, 0, 0.028],
        origin_rpy: [0, 0.3, 0],
        accepted_categories: ["vision", "spatial"],
      },
    ],
    links: [],
    joints: [
      {
        name: "left_shoulder_yaw",
        joint_type: "revolute",
        parent_link: "torso_link",
        child_link: "left_shoulder_hub",
        origin_xyz: [0.02, 0.12, 0.37],
        origin_rpy: [0, 0, 0],
        axis_xyz: [0, 0, 1],
        lower: -1.22,
        upper: 1.22,
        max_velocity: 3.2,
        max_effort: 6.0,
      },
      {
        name: "left_shoulder_pitch",
        joint_type: "revolute",
        parent_link: "left_shoulder_hub",
        child_link: "left_upper_arm_link",
        origin_xyz: [0.02, 0.068, 0],
        origin_rpy: [0, 0, 0],
        axis_xyz: [0, 1, 0],
        lower: -1.65,
        upper: 1.83,
        max_velocity: 3.2,
        max_effort: 6.0,
      },
      {
        name: "left_elbow_pitch",
        joint_type: "revolute",
        parent_link: "left_upper_arm_link",
        child_link: "left_forearm_link",
        origin_xyz: [0, 0, 0.17],
        origin_rpy: [0, 0, 0],
        axis_xyz: [0, 1, 0],
        lower: -2.0,
        upper: 2.0,
        max_velocity: 3.6,
        max_effort: 4.5,
      },
      {
        name: "left_wrist_pitch",
        joint_type: "revolute",
        parent_link: "left_forearm_link",
        child_link: "left_wrist_link",
        origin_xyz: [0, 0, 0.155],
        origin_rpy: [0, 0, 0],
        axis_xyz: [0, 1, 0],
        lower: -1.75,
        upper: 1.75,
        max_velocity: 4.0,
        max_effort: 2.8,
      },
      {
        name: "right_shoulder_yaw",
        joint_type: "revolute",
        parent_link: "torso_link",
        child_link: "right_shoulder_hub",
        origin_xyz: [0.02, -0.12, 0.37],
        origin_rpy: [0, 0, 0],
        axis_xyz: [0, 0, 1],
        lower: -1.22,
        upper: 1.22,
        max_velocity: 3.2,
        max_effort: 6.0,
      },
      {
        name: "right_shoulder_pitch",
        joint_type: "revolute",
        parent_link: "right_shoulder_hub",
        child_link: "right_upper_arm_link",
        origin_xyz: [0.02, -0.068, 0],
        origin_rpy: [0, 0, 0],
        axis_xyz: [0, 1, 0],
        lower: -1.65,
        upper: 1.83,
        max_velocity: 3.2,
        max_effort: 6.0,
      },
      {
        name: "right_elbow_pitch",
        joint_type: "revolute",
        parent_link: "right_upper_arm_link",
        child_link: "right_forearm_link",
        origin_xyz: [0, 0, 0.17],
        origin_rpy: [0, 0, 0],
        axis_xyz: [0, 1, 0],
        lower: -2.0,
        upper: 2.0,
        max_velocity: 3.6,
        max_effort: 4.5,
      },
      {
        name: "right_wrist_pitch",
        joint_type: "revolute",
        parent_link: "right_forearm_link",
        child_link: "right_wrist_link",
        origin_xyz: [0, 0, 0.155],
        origin_rpy: [0, 0, 0],
        axis_xyz: [0, 1, 0],
        lower: -1.75,
        upper: 1.75,
        max_velocity: 4.0,
        max_effort: 2.8,
      },
    ],
    default_bindings: {
      left_shoulder_yaw: "sim.servo",
      left_shoulder_pitch: "sim.servo",
      left_elbow_pitch: "sim.servo",
      left_wrist_pitch: "sim.servo",
      right_shoulder_yaw: "sim.servo",
      right_shoulder_pitch: "sim.servo",
      right_elbow_pitch: "sim.servo",
      right_wrist_pitch: "sim.servo",
    },
  },
  {
    ref: "community/hiyelx/lagari-r2@1.0.0",
    id: "lagari-r2",
    name: "HIYELX Lagari R2",
    version: "1.0.0",
    archetype: "amr_diff",
    visibility: "community",
    owner_workspace_id: null,
    forked_from: null,
    author: "hiyelx",
    publisher: "hiyelx",
    tags: ["lagari", "amr", "mobile", "lidar", "verified"],
    license: "Apache-2.0",
    sha256: "lagarir20001",
    verified: true,
    source_provider: "builtin_offline",
    description:
      "Industrial Clearpath-class differential-drive AMR (1.5 m/s, 40 kg deck payload) with dual BLDC hub drives, 4096 CPR encoders, 360° LiDAR mast, front stereo RGB-D, and 9-DOF IMU.",
    root_link: "chassis_link",
    floating_base: true,
    mesh_url_prefix: "/api/v1/library/mesh/community/hiyelx/lagari-r2/1.0.0",
    kinematic_groups: {
      drive: {
        joints: ["left_wheel_joint", "right_wheel_joint"],
        end_effector_link: "chassis_link",
        role: "mobile_base",
      },
    },
    mounts: [
      {
        name: "lidar_mount",
        parent_link: "chassis_link",
        origin_xyz: [0.06, 0, 0.24],
        origin_rpy: [0, 0, 0],
        accepted_categories: ["spatial"],
      },
      {
        name: "front_camera_mount",
        parent_link: "chassis_link",
        origin_xyz: [0.235, 0, 0.16],
        origin_rpy: [0, 0.08, 0],
        accepted_categories: ["vision", "spatial"],
      },
      {
        name: "imu_mount",
        parent_link: "chassis_link",
        origin_xyz: [0, 0, 0.18],
        origin_rpy: [0, 0, 0],
        accepted_categories: ["spatial", "feedback"],
      },
      {
        name: "payload_deck_mount",
        parent_link: "chassis_link",
        origin_xyz: [-0.04, 0, 0.18],
        origin_rpy: [0, 0, 0],
        accepted_categories: ["actuator", "spatial", "feedback"],
      },
    ],
    links: [],
    joints: [
      {
        name: "left_wheel_joint",
        joint_type: "continuous",
        parent_link: "chassis_link",
        child_link: "left_wheel_link",
        origin_xyz: [0.04, 0.206, 0.085],
        origin_rpy: [0, 0, 0],
        axis_xyz: [0, 1, 0],
        lower: -3.1416,
        upper: 3.1416,
        max_velocity: 18,
        max_effort: 12.0,
      },
      {
        name: "right_wheel_joint",
        joint_type: "continuous",
        parent_link: "chassis_link",
        child_link: "right_wheel_link",
        origin_xyz: [0.04, -0.206, 0.085],
        origin_rpy: [0, 0, 0],
        axis_xyz: [0, 1, 0],
        lower: -3.1416,
        upper: 3.1416,
        max_velocity: 18,
        max_effort: 12.0,
      },
    ],
    default_bindings: {
      left_wheel_joint: "sim.bldc",
      right_wheel_joint: "sim.bldc",
    },
  },
  {
    ref: "community/hiyelx/hera-m6@1.0.0",
    id: "hera-m6",
    name: "HIYELX Hera M6",
    version: "1.0.0",
    archetype: "mobile_manipulator",
    visibility: "community",
    owner_workspace_id: null,
    forked_from: null,
    author: "hiyelx",
    publisher: "hiyelx",
    tags: ["hera", "mobile-manipulator", "6-dof", "amr", "industrial", "verified"],
    license: "Apache-2.0",
    sha256: "heram6000001",
    verified: true,
    source_provider: "builtin_offline",
    description:
      "Autonomous mobile manipulator combining an industrial diff-drive AMR chassis (1.2 m/s) with a deck-mounted 6-DOF spherical-wrist arm (750 mm reach, 3.5 kg payload), ISO tool0 gripper flange, 360° LiDAR, and wrist RGB-D.",
    root_link: "chassis_link",
    floating_base: true,
    mesh_url_prefix: "/api/v1/library/mesh/community/hiyelx/hera-m6/1.0.0",
    kinematic_groups: {
      arm: {
        joints: [
          "arm_joint_1",
          "arm_joint_2",
          "arm_joint_3",
          "arm_joint_4",
          "arm_joint_5",
          "arm_joint_6",
        ],
        end_effector_link: "flange_link",
        role: "manipulator",
      },
      drive: {
        joints: ["left_wheel_joint", "right_wheel_joint"],
        end_effector_link: "chassis_link",
        role: "mobile_base",
      },
    },
    mounts: [
      {
        name: "tool0",
        parent_link: "flange_link",
        origin_xyz: [0, 0, 0.065],
        origin_rpy: [0, 0, 0],
        accepted_categories: ["actuator", "feedback", "vision"],
      },
      {
        name: "wrist_camera_mount",
        parent_link: "arm_wrist_link",
        origin_xyz: [0.042, 0, 0.045],
        origin_rpy: [0, 0.25, 0],
        accepted_categories: ["vision", "spatial"],
      },
      {
        name: "lidar_mount",
        parent_link: "chassis_link",
        origin_xyz: [0.24, 0, 0.22],
        origin_rpy: [0, 0, 0],
        accepted_categories: ["spatial"],
      },
      {
        name: "front_camera_mount",
        parent_link: "chassis_link",
        origin_xyz: [0.29, 0, 0.14],
        origin_rpy: [0, 0.08, 0],
        accepted_categories: ["vision", "spatial"],
      },
      {
        name: "imu_mount",
        parent_link: "chassis_link",
        origin_xyz: [0, 0, 0.19],
        origin_rpy: [0, 0, 0],
        accepted_categories: ["spatial", "feedback"],
      },
    ],
    links: [],
    joints: [
      {
        name: "left_wheel_joint",
        joint_type: "continuous",
        parent_link: "chassis_link",
        child_link: "left_wheel_link",
        origin_xyz: [0.04, 0.245, 0.095],
        origin_rpy: [0, 0, 0],
        axis_xyz: [0, 1, 0],
        lower: -3.1416,
        upper: 3.1416,
        max_velocity: 12.6,
        max_effort: 18.0,
      },
      {
        name: "right_wheel_joint",
        joint_type: "continuous",
        parent_link: "chassis_link",
        child_link: "right_wheel_link",
        origin_xyz: [0.04, -0.245, 0.095],
        origin_rpy: [0, 0, 0],
        axis_xyz: [0, 1, 0],
        lower: -3.1416,
        upper: 3.1416,
        max_velocity: 12.6,
        max_effort: 18.0,
      },
      {
        name: "arm_joint_1",
        joint_type: "revolute",
        parent_link: "chassis_link",
        child_link: "arm_shoulder_link",
        origin_xyz: [0.08, 0, 0.27],
        origin_rpy: [0, 0, 0],
        axis_xyz: [0, 0, 1],
        lower: -2.9671,
        upper: 2.9671,
        max_velocity: 3.14,
        max_effort: 45,
      },
      {
        name: "arm_joint_2",
        joint_type: "revolute",
        parent_link: "arm_shoulder_link",
        child_link: "arm_upper_arm_link",
        origin_xyz: [0, 0.044, 0.06],
        origin_rpy: [0, 0, 0],
        axis_xyz: [0, 1, 0],
        lower: -1.92,
        upper: 1.92,
        max_velocity: 2.8,
        max_effort: 42,
      },
      {
        name: "arm_joint_3",
        joint_type: "revolute",
        parent_link: "arm_upper_arm_link",
        child_link: "arm_elbow_link",
        origin_xyz: [0, -0.038, 0.26],
        origin_rpy: [0, 0, 0],
        axis_xyz: [0, 1, 0],
        lower: -2.35,
        upper: 2.35,
        max_velocity: 3.14,
        max_effort: 28,
      },
      {
        name: "arm_joint_4",
        joint_type: "revolute",
        parent_link: "arm_elbow_link",
        child_link: "arm_forearm_link",
        origin_xyz: [0, 0, 0.145],
        origin_rpy: [0, 0, 0],
        axis_xyz: [0, 0, 1],
        lower: -3.1416,
        upper: 3.1416,
        max_velocity: 3.8,
        max_effort: 16,
      },
      {
        name: "arm_joint_5",
        joint_type: "revolute",
        parent_link: "arm_forearm_link",
        child_link: "arm_wrist_link",
        origin_xyz: [0, 0, 0.115],
        origin_rpy: [0, 0, 0],
        axis_xyz: [0, 1, 0],
        lower: -2.18,
        upper: 2.18,
        max_velocity: 4.0,
        max_effort: 12,
      },
      {
        name: "arm_joint_6",
        joint_type: "revolute",
        parent_link: "arm_wrist_link",
        child_link: "flange_link",
        origin_xyz: [0, 0, 0.075],
        origin_rpy: [0, 0, 0],
        axis_xyz: [0, 0, 1],
        lower: -3.1416,
        upper: 3.1416,
        max_velocity: 5.0,
        max_effort: 8,
      },
    ],
    default_bindings: {
      left_wheel_joint: "sim.bldc",
      right_wheel_joint: "sim.bldc",
      arm_joint_1: "sim.servo",
      arm_joint_2: "sim.servo",
      arm_joint_3: "sim.servo",
      arm_joint_4: "sim.servo",
      arm_joint_5: "sim.servo",
      arm_joint_6: "sim.servo",
    },
  },
];

export function loadCustomRobotDesigns(): readonly LibraryDesignDetail[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is LibraryDesignDetail =>
        typeof item === "object" &&
        item !== null &&
        typeof (item as LibraryDesignDetail).ref === "string" &&
        Array.isArray((item as LibraryDesignDetail).joints),
    );
  } catch {
    return [];
  }
}

export function saveCustomRobotDesigns(designs: readonly LibraryDesignDetail[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(designs));
  } catch {
    // Non-fatal in private browsing or quota-constrained sandboxes
  }
}

export function upsertCustomRobotDesign(
  existing: readonly LibraryDesignDetail[],
  next: LibraryDesignDetail,
): readonly LibraryDesignDetail[] {
  const withoutPrev = existing.filter((d) => d.ref !== next.ref);
  return [next, ...withoutPrev];
}

export function getAllAvailableRobotDesigns(
  customDesigns: readonly LibraryDesignDetail[] = [],
  workspaceSlug?: string | null,
): readonly LibraryDesignDetail[] {
  const map = new Map<string, LibraryDesignDetail>();
  for (const d of CURATED_ROBOT_DESIGNS) {
    map.set(d.ref, d);
  }
  for (const d of customDesigns) {
    if (
      d.visibility === "workspace" &&
      workspaceSlug &&
      d.owner_workspace_id &&
      d.owner_workspace_id !== workspaceSlug
    ) {
      continue;
    }
    map.set(d.ref, d);
  }
  return Array.from(map.values());
}

/**
 * Resolves the authoritative RobotDesign (Community, Workspace fork, or custom
 * imported URDF) for a given RobotConfig's `robot.design_ref`.
 */
export function resolveRobotDesignForConfig(
  config: RobotConfig | null | undefined,
  customDesigns: readonly LibraryDesignDetail[] = [],
): LibraryDesignDetail | null {
  const rawRef = config?.robot.design_ref;
  const canonicalRef = resolveCanonicalDesignRef(rawRef);
  if (!canonicalRef) return null;

  const customMatch =
    customDesigns.find((d) => d.ref === rawRef || d.ref === canonicalRef) ?? null;
  if (customMatch) return customMatch;

  return CURATED_ROBOT_DESIGNS.find((d) => d.ref === canonicalRef) ?? null;
}

function mountPriorityForCategory(mount: LibraryMountSpec, category: string): number {
  const lower = mount.name.toLowerCase();
  if (category === "vision") {
    if (lower.includes("camera") || lower.includes("cam") || lower.includes("optic")) return 0;
    if (lower.includes("head") || lower.includes("wrist")) return 1;
    if (lower.includes("tool")) return 3;
    return 2;
  }
  if (category === "spatial") {
    if (lower.includes("lidar") || lower.includes("range") || lower.includes("depth")) return 0;
    if (lower.includes("imu")) return 1;
    if (lower.includes("tool")) return 3;
    return 2;
  }
  if (category === "feedback") {
    if (lower.includes("imu") || lower.includes("force") || lower.includes("sensor")) return 0;
    if (lower.includes("tool")) return 1;
    return 2;
  }
  if (category === "actuator") {
    if (lower.includes("tool")) return 0;
    return 1;
  }
  return 1;
}

/**
 * Lists valid mount ports on the active RobotDesign filtered by HAL component category,
 * ranked so dedicated semantic mounts (e.g. `wrist_camera_mount`, `lidar_mount`, `tool0`)
 * are always selected first. Falls back to all declared mounts if no category-specific mount exists.
 */
export function getCompatibleMountsForCategory(
  design: LibraryDesignDetail | null,
  category: string,
): readonly LibraryMountSpec[] {
  if (!design || design.mounts.length === 0) return [];
  const exact = design.mounts.filter((m) => m.accepted_categories.includes(category));
  const pool = exact.length > 0 ? exact : design.mounts;
  return [...pool].sort(
    (a, b) => mountPriorityForCategory(a, category) - mountPriorityForCategory(b, category),
  );
}

/**
 * Lists actuated joints on the active RobotDesign along with whether they already
 * have a bound component in `robot.yaml`.
 */
export function getJointBindingSlots(
  design: LibraryDesignDetail | null,
  config: RobotConfig | null | undefined,
): readonly {
  readonly jointName: string;
  readonly jointType: string;
  readonly boundComponentId: string | null;
}[] {
  if (!design) return [];
  const boundByJoint = new Map<string, string>();
  for (const comp of config?.components ?? []) {
    const j = comp.bind_to?.joint;
    if (j) boundByJoint.set(j, comp.id);
  }
  return design.joints
    .filter((j) => j.joint_type !== "fixed")
    .map((j) => ({
      jointName: j.name,
      jointType: j.joint_type,
      boundComponentId: boundByJoint.get(j.name) ?? null,
    }));
}
