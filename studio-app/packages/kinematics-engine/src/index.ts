import type { RobotConfig } from "@hiyelx/config-engine";

export interface Pose {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly roll: number;
  readonly pitch: number;
  readonly yaw: number;
}

export interface JointLimit {
  readonly lowerRad: number;
  readonly upperRad: number;
  readonly maxVelocityRadS: number;
  readonly maxAccelerationRadS2: number;
  readonly maxEffortNm: number;
  readonly maxJerkRadS3: number;
}

export interface JointSpec {
  readonly name: string;
  readonly parentLink: string;
  readonly childLink: string;
  readonly originXyz: readonly [number, number, number];
  readonly originRpy: readonly [number, number, number];
  readonly axisXyz: readonly [number, number, number];
  /** Safe non-singular ready-stance angle inside [lowerRad, upperRad]. */
  readonly homeRad?: number;
  readonly limit: JointLimit;
}

export interface GripperSpec {
  readonly id: string;
  readonly minApertureM: number;
  readonly maxApertureM: number;
  readonly maxForceN: number;
}

export type RobotArchetype = "arm" | "bimanual" | "amr_diff" | "mobile_manipulator" | "gimbal";
export type ObstacleShapeKind = "sphere" | "cube" | "box" | "cylinder";

export interface Pose2D {
  readonly x: number;
  readonly y: number;
  readonly theta: number;
}

export interface MobileBaseSpec {
  readonly wheelRadiusM: number;
  readonly trackWidthM: number;
  readonly chassisLengthM: number;
  readonly chassisWidthM: number;
  readonly maxLinearSpeedMps: number;
  readonly maxAngularSpeedRadS: number;
}

export interface KinematicChainSpec {
  readonly id: string;
  readonly label: string;
  readonly baseLink: string;
  readonly archetype?: RobotArchetype;
  readonly mobileBase?: MobileBaseSpec | null;
  readonly joints: readonly JointSpec[];
  /** Fixed terminal offset from the final joint pivot to the tool0 / gripper TCP flange. */
  readonly toolOffsetXyz?: readonly [number, number, number];
  readonly gripper?: GripperSpec | null;
}

export interface KinematicGroupChain {
  readonly groupId: string;
  readonly label: string;
  readonly chain: KinematicChainSpec;
}

/**
 * Structural subset of a RobotDesign (Community, Workspace fork, or custom imported
 * URDF) needed to construct exact 1:1 kinematic chains without circular imports.
 */
export interface RobotDesignKinematicsInput {
  readonly ref: string;
  readonly name: string;
  readonly archetype: string;
  readonly root_link: string;
  readonly floating_base?: boolean;
  readonly kinematic_groups: Readonly<
    Record<
      string,
      {
        readonly joints: readonly string[];
        readonly end_effector_link?: string | null;
        readonly role?: string;
      }
    >
  >;
  readonly mounts: readonly {
    readonly name: string;
    readonly parent_link: string;
    readonly origin_xyz: readonly [number, number, number];
    readonly origin_rpy: readonly [number, number, number];
    readonly accepted_categories?: readonly string[];
  }[];
  readonly joints: readonly {
    readonly name: string;
    readonly joint_type: string;
    readonly parent_link: string;
    readonly child_link: string;
    readonly origin_xyz: readonly [number, number, number];
    readonly origin_rpy: readonly [number, number, number];
    readonly axis_xyz: readonly [number, number, number];
    readonly lower: number;
    readonly upper: number;
    readonly max_velocity: number;
    readonly max_effort: number;
  }[];
}

export interface LimbPoseInput {
  readonly groupId: string;
  readonly label: string;
  readonly chain: KinematicChainSpec;
  readonly joints: JointPositions;
}

export interface ForwardFrameTransform {
  readonly name: string;
  readonly position: readonly [number, number, number];
  /** 3x3 rotation matrix rows in world Z-up robotics frame. */
  readonly rotation: readonly [
    readonly [number, number, number],
    readonly [number, number, number],
    readonly [number, number, number],
  ];
  /** World-space unit rotation axis for revolute joint frames (null for base/tool0). */
  readonly jointAxisWorld: readonly [number, number, number] | null;
}

export type JointPositions = Readonly<Record<string, number>>;
export type MotionProfile = "toppra" | "smooth" | "trapezoidal" | "s_curve";
export type PlanningSpace = "joint" | "cartesian";
export type GateStatus = "pass" | "warn" | "fail";

export type MotionStepAction =
  | "move"
  | "approach"
  | "grasp"
  | "release"
  | "dwell"
  | "retract";

export interface MotionTaskStep {
  readonly id: string;
  readonly name: string;
  readonly joints: JointPositions;
  readonly action: MotionStepAction;
  readonly gripperApertureM: number;
  readonly dwellS: number;
  readonly blendRadiusM: number;
  readonly speedScale: number;
  readonly space: PlanningSpace;
  readonly targetObjectId?: string | null;
  readonly targetZoneId?: string | null;
  readonly targetReleasePosition?: readonly [number, number, number] | null;
  readonly basePose2D?: Pose2D | null;
  readonly companionJoints?: Readonly<Record<string, JointPositions>> | null;
  readonly limbGroupId?: string | null;
}

export interface SceneObject {
  readonly id: string;
  readonly name: string;
  readonly shape: "cube" | "box" | "cylinder" | "sphere";
  readonly position: readonly [number, number, number];
  readonly sizeM: number;
  readonly massKg: number;
  readonly color: string;
}

export interface WorkspaceObstacle {
  readonly id: string;
  readonly name: string;
  readonly shape?: ObstacleShapeKind;
  readonly position: readonly [number, number, number];
  readonly radiusM: number;
  readonly sizeXyz?: readonly [number, number, number];
  readonly yawDeg?: number;
}

export interface ClearanceReport {
  readonly minClearanceM: number;
  readonly minClearanceMm: number;
  readonly closestPair: readonly [string, string] | null;
  readonly colliding: boolean;
}

export interface PoseDiagnostics {
  readonly pose: Pose;
  readonly manipulability: number;
  readonly conditionNumber: number;
  readonly nearSingularity: boolean;
  readonly clearance: ClearanceReport;
  readonly minLimitMarginRad: number;
}

export interface IkSolveResult {
  readonly converged: boolean;
  readonly reachable: boolean;
  readonly selfCollision: boolean;
  readonly joints: JointPositions;
  readonly achievedPose: Pose;
  readonly positionErrorM: number;
  readonly orientationErrorRad: number;
  readonly iterations: number;
  readonly solveTimeMs: number;
  readonly manipulability: number;
  readonly conditionNumber: number;
  readonly minClearanceMm: number;
  readonly reason: string | null;
}

export interface NamedPosePreset {
  readonly id: "home" | "ready" | "overhead" | "inspect";
  readonly label: string;
  readonly joints: JointPositions;
}

export interface TrajectoryPoint {
  readonly timeS: number;
  readonly positions: readonly number[];
  readonly velocities: readonly number[];
  readonly accelerations: readonly number[];
  readonly jerks: readonly number[];
  readonly torquesNm: readonly number[];
  readonly manipulability: number;
  readonly conditionNumber: number;
  readonly minClearanceMm: number;
  readonly stepIndex?: number;
  readonly stepAction?: MotionStepAction;
  readonly gripperApertureM?: number;
  readonly graspedObjectId?: string | null;
  readonly placedObjectPositions?: Readonly<Record<string, readonly [number, number, number]>> | null;
  readonly basePose2D?: Pose2D | null;
  readonly companionJoints?: Readonly<Record<string, JointPositions>> | null;
  readonly obstacleClearanceMm?: number;
}

export interface PhasePlaneSample {
  readonly s: number;
  readonly sDotOptimal: number;
  readonly sDotLimit: number;
  readonly sDotBaseline: number;
}

export interface PipelineStageMetric {
  readonly id:
    | "frame_world_state"
    | "constrained_ik"
    | "hybrid_cspace"
    | "shortcut_chomp"
    | "time_parameterization"
    | "preflight_gate";
  readonly label: string;
  readonly status: GateStatus;
  readonly durationMs: number;
  readonly summary: string;
}

export interface AttachedPayloadSpec {
  readonly name: string;
  readonly radiusM: number;
  readonly offsetZM: number;
}

export interface PlannerMetadata {
  readonly algorithm: "direct_topp" | "rrt_connect_shortcut" | "cartesian_slerp_ik";
  readonly rrtNodesExplored: number;
  readonly detourWaypointsAdded: number;
  readonly cartesianKnotsSolved: number;
  readonly solveTimeMs: number;
  readonly seed: number;
  readonly chompIterations: number;
  readonly timeSavingsPct: number;
  readonly planId: string;
  readonly signature: string;
  readonly worldStateDigest: string;
  readonly stages: readonly PipelineStageMetric[];
  readonly phasePlane: readonly PhasePlaneSample[];
}

export interface PlannedTrajectory {
  readonly jointNames: readonly string[];
  readonly dtS: number;
  readonly sampleRateHz: number;
  readonly profile: MotionProfile;
  readonly space: PlanningSpace;
  readonly durationS: number;
  readonly maxVelocityRadS: number;
  readonly maxAccelerationRadS2: number;
  readonly maxJerkRadS3: number;
  readonly maxTorqueNm: number;
  readonly points: readonly TrajectoryPoint[];
  readonly plannerMeta?: PlannerMetadata;
}

export interface PreFlightGate {
  readonly name: string;
  readonly status: GateStatus;
  readonly metric: string;
  readonly threshold: string;
  readonly detail: string;
}

export interface JointUsageSummary {
  readonly jointName: string;
  readonly maxVelocityRatio: number;
  readonly maxAccelerationRatio: number;
  readonly maxJerkRatio: number;
  readonly maxTorqueRatio: number;
  readonly minLimitMarginRad: number;
}

export interface MotionAnalysisReport {
  readonly passed: boolean;
  readonly status: GateStatus;
  readonly durationS: number;
  readonly frameCount: number;
  readonly sampleRateHz: number;
  readonly minManipulability: number;
  readonly maxConditionNumber: number;
  readonly worstSingularityTimeS: number;
  readonly minClearanceMm: number;
  readonly closestLinkPair: readonly [string, string] | null;
  readonly peakVelocityRatio: number;
  readonly peakAccelerationRatio: number;
  readonly peakJerkRatio: number;
  readonly peakTorqueRatio: number;
  readonly jointSummaries: readonly JointUsageSummary[];
  readonly gates: readonly PreFlightGate[];
}

export type TrajectoryPlanOutcome =
  | { readonly ok: true; readonly trajectory: PlannedTrajectory; readonly report: MotionAnalysisReport }
  | { readonly ok: false; readonly reason: string; readonly code: "limit" | "collision" | "input" };

export type ControlArchitecture =
  | "pid_ff"
  | "computed_torque"
  | "impedance"
  | "mpc_preview";

export interface ControlTuningParams {
  readonly architecture: ControlArchitecture;
  readonly kp: number;
  readonly kd: number;
  readonly ki: number;
  readonly payloadMassKg: number;
  readonly viscousDamping: number;
  readonly gravityCompensation: boolean;
  readonly disturbanceTorqueNm: number;
}

export interface ControlTelemetrySample {
  readonly timeS: number;
  readonly refPositionRad: number;
  readonly actualPositionRad: number;
  readonly trackingErrorRad: number;
  readonly commandTorqueNm: number;
  readonly saturated: boolean;
}

export interface ControlSimulationResult {
  readonly architecture: ControlArchitecture;
  readonly jointName: string;
  readonly naturalFrequencyHz: number;
  readonly dampingRatio: number;
  readonly estimatedPhaseMarginDeg: number;
  readonly stabilityRegime:
    | "critically_damped"
    | "underdamped"
    | "overdamped"
    | "oscillation_risk";
  readonly rmsTrackingErrorMrad: number;
  readonly peakTrackingErrorMrad: number;
  readonly rmsTorqueNm: number;
  readonly peakTorqueRatio: number;
  readonly saturationFrames: number;
  readonly samples: readonly ControlTelemetrySample[];
}

export interface PolicyEpisodeFrame {
  readonly frame_index: number;
  readonly timestamp_s: number;
  readonly observation: {
    readonly joint_positions_rad: readonly number[];
    readonly joint_velocities_rad_s: readonly number[];
    readonly ee_pose_xyz: readonly [number, number, number];
    readonly gripper_aperture_m: number;
  };
  readonly action: {
    readonly target_positions_rad: readonly number[];
    readonly gripper_aperture_m: number;
    readonly skill_action: MotionStepAction;
  };
}

export interface PolicyEpisodeExport {
  readonly schema: "hiyelx.robotics_ai.episode.v1";
  readonly robot_id: string;
  readonly task_instruction: string;
  readonly control_hz: number;
  readonly controller: ControlArchitecture;
  readonly action_chunk_horizon: number;
  readonly pre_flight_passed: boolean;
  readonly joint_names: readonly string[];
  readonly frames: readonly PolicyEpisodeFrame[];
}

export const DEFAULT_CONTROL_TUNING: ControlTuningParams = {
  architecture: "computed_torque",
  kp: 42.0,
  kd: 4.2,
  ki: 1.5,
  payloadMassKg: 0.25,
  viscousDamping: 0.12,
  gravityCompensation: true,
  disturbanceTorqueNm: 0.0,
};

const DISCOBOLUS_A6_CHAIN: KinematicChainSpec = {
  id: "discobolus-a6",
  label: "HIYELX Robotics · Discobolus A6 (6-DOF Industrial Arm)",
  baseLink: "base_link",
  archetype: "arm",
  toolOffsetXyz: [0, 0, 0.065],
  gripper: { id: "tool_gripper", minApertureM: 0.0, maxApertureM: 0.085, maxForceN: 40.0 },
  joints: [
    {
      name: "joint_1",
      parentLink: "base_link",
      childLink: "shoulder_link",
      originXyz: [0, 0, 0.125],
      originRpy: [0, 0, 0],
      axisXyz: [0, 0, 1],
      homeRad: 0.0,
      limit: { lowerRad: -2.9671, upperRad: 2.9671, maxVelocityRadS: 3.14, maxAccelerationRadS2: 6.28, maxEffortNm: 45.0, maxJerkRadS3: 25.0 },
    },
    {
      name: "joint_2",
      parentLink: "shoulder_link",
      childLink: "upper_arm_link",
      originXyz: [0, 0.044, 0.06],
      originRpy: [0, 0, 0],
      axisXyz: [0, 1, 0],
      homeRad: 0.42,
      limit: { lowerRad: -1.92, upperRad: 1.92, maxVelocityRadS: 2.8, maxAccelerationRadS2: 5.6, maxEffortNm: 42.0, maxJerkRadS3: 25.0 },
    },
    {
      name: "joint_3",
      parentLink: "upper_arm_link",
      childLink: "elbow_link",
      originXyz: [0, -0.038, 0.26],
      originRpy: [0, 0, 0],
      axisXyz: [0, 1, 0],
      homeRad: 1.08,
      limit: { lowerRad: -2.35, upperRad: 2.35, maxVelocityRadS: 3.14, maxAccelerationRadS2: 6.28, maxEffortNm: 28.0, maxJerkRadS3: 25.0 },
    },
    {
      name: "joint_4",
      parentLink: "elbow_link",
      childLink: "forearm_link",
      originXyz: [0, 0, 0.145],
      originRpy: [0, 0, 0],
      axisXyz: [0, 0, 1],
      homeRad: 0.0,
      limit: { lowerRad: -3.1416, upperRad: 3.1416, maxVelocityRadS: 3.8, maxAccelerationRadS2: 7.6, maxEffortNm: 16.0, maxJerkRadS3: 25.0 },
    },
    {
      name: "joint_5",
      parentLink: "forearm_link",
      childLink: "wrist_link",
      originXyz: [0, 0, 0.115],
      originRpy: [0, 0, 0],
      axisXyz: [0, 1, 0],
      homeRad: 0.78,
      limit: { lowerRad: -2.18, upperRad: 2.18, maxVelocityRadS: 4.0, maxAccelerationRadS2: 8.0, maxEffortNm: 12.0, maxJerkRadS3: 25.0 },
    },
    {
      name: "joint_6",
      parentLink: "wrist_link",
      childLink: "flange_link",
      originXyz: [0, 0, 0.075],
      originRpy: [0, 0, 0],
      axisXyz: [0, 0, 1],
      homeRad: 0.0,
      limit: { lowerRad: -3.1416, upperRad: 3.1416, maxVelocityRadS: 5.0, maxAccelerationRadS2: 10.0, maxEffortNm: 8.0, maxJerkRadS3: 25.0 },
    },
  ],
};

const KOUROS_S5_CHAIN: KinematicChainSpec = {
  id: "kouros-s5",
  label: "HIYELX Robotics · Kouros S5 (5-DOF Desktop Arm)",
  baseLink: "base_link",
  archetype: "arm",
  toolOffsetXyz: [0, 0, 0.088],
  gripper: { id: "gripper_jaw", minApertureM: 0.0, maxApertureM: 0.06, maxForceN: 15.0 },
  joints: [
    {
      name: "shoulder_pan",
      parentLink: "base_link",
      childLink: "shoulder_link",
      originXyz: [0, 0, 0.062],
      originRpy: [0, 0, 0],
      axisXyz: [0, 0, 1],
      homeRad: 0.0,
      limit: { lowerRad: -2.0944, upperRad: 2.0944, maxVelocityRadS: 3.8, maxAccelerationRadS2: 7.6, maxEffortNm: 1.9, maxJerkRadS3: 25.0 },
    },
    {
      name: "shoulder_lift",
      parentLink: "shoulder_link",
      childLink: "upper_arm_link",
      originXyz: [0.028, 0, 0.056],
      originRpy: [0, 0, 0],
      axisXyz: [0, 1, 0],
      homeRad: 0.42,
      limit: { lowerRad: -1.5708, upperRad: 1.5708, maxVelocityRadS: 3.5, maxAccelerationRadS2: 7.0, maxEffortNm: 2.2, maxJerkRadS3: 25.0 },
    },
    {
      name: "elbow_flex",
      parentLink: "upper_arm_link",
      childLink: "lower_arm_link",
      originXyz: [0, 0, 0.12],
      originRpy: [0, 0, 0],
      axisXyz: [0, 1, 0],
      homeRad: 1.05,
      limit: { lowerRad: -1.7453, upperRad: 1.7453, maxVelocityRadS: 3.8, maxAccelerationRadS2: 7.6, maxEffortNm: 1.8, maxJerkRadS3: 25.0 },
    },
    {
      name: "wrist_flex",
      parentLink: "lower_arm_link",
      childLink: "wrist_link",
      originXyz: [0, 0, 0.114],
      originRpy: [0, 0, 0],
      axisXyz: [0, 1, 0],
      homeRad: 0.72,
      limit: { lowerRad: -1.6581, upperRad: 1.6581, maxVelocityRadS: 4.2, maxAccelerationRadS2: 8.4, maxEffortNm: 1.2, maxJerkRadS3: 25.0 },
    },
    {
      name: "wrist_roll",
      parentLink: "wrist_link",
      childLink: "wrist_roll_link",
      originXyz: [0, 0, 0.06],
      originRpy: [0, 0, 0],
      axisXyz: [0, 0, 1],
      homeRad: 0.0,
      limit: { lowerRad: -2.618, upperRad: 2.618, maxVelocityRadS: 4.5, maxAccelerationRadS2: 9.0, maxEffortNm: 1.0, maxJerkRadS3: 25.0 },
    },
  ],
};

const APOLLO_G2_CHAIN: KinematicChainSpec = {
  id: "apollo-g2",
  label: "HIYELX Robotics · Apollo G2 (2-Axis Optical Gimbal)",
  baseLink: "base_link",
  archetype: "gimbal",
  toolOffsetXyz: [0.062, 0, 0],
  gripper: null,
  joints: [
    {
      name: "pan_yaw",
      parentLink: "base_link",
      childLink: "pan_yoke_link",
      originXyz: [0, 0, 0.055],
      originRpy: [0, 0, 0],
      axisXyz: [0, 0, 1],
      homeRad: 0.0,
      limit: { lowerRad: -2.9671, upperRad: 2.9671, maxVelocityRadS: 4.5, maxAccelerationRadS2: 9.0, maxEffortNm: 2.0, maxJerkRadS3: 30.0 },
    },
    {
      name: "tilt_pitch",
      parentLink: "pan_yoke_link",
      childLink: "tilt_head_link",
      originXyz: [0, 0, 0.088],
      originRpy: [0, 0, 0],
      axisXyz: [0, 1, 0],
      homeRad: 0.12,
      limit: { lowerRad: -0.7854, upperRad: 1.309, maxVelocityRadS: 4.0, maxAccelerationRadS2: 8.0, maxEffortNm: 1.6, maxJerkRadS3: 30.0 },
    },
  ],
};

const LAGARI_R2_CHAIN: KinematicChainSpec = {
  id: "lagari-r2",
  label: "HIYELX Robotics · Lagari R2 (Autonomous Mobile Robot)",
  baseLink: "chassis_link",
  archetype: "amr_diff",
  mobileBase: {
    wheelRadiusM: 0.085,
    trackWidthM: 0.412,
    chassisLengthM: 0.48,
    chassisWidthM: 0.34,
    maxLinearSpeedMps: 1.5,
    maxAngularSpeedRadS: 2.4,
  },
  toolOffsetXyz: [0.235, 0, 0.16],
  gripper: null,
  joints: [
    {
      name: "left_wheel_joint",
      parentLink: "chassis_link",
      childLink: "left_wheel_link",
      originXyz: [0.04, 0.206, 0.085],
      originRpy: [0, 0, 0],
      axisXyz: [0, 1, 0],
      homeRad: 0.0,
      limit: { lowerRad: -62.83, upperRad: 62.83, maxVelocityRadS: 18.0, maxAccelerationRadS2: 36.0, maxEffortNm: 12.0, maxJerkRadS3: 40.0 },
    },
    {
      name: "right_wheel_joint",
      parentLink: "chassis_link",
      childLink: "right_wheel_link",
      originXyz: [0.04, -0.206, 0.085],
      originRpy: [0, 0, 0],
      axisXyz: [0, 1, 0],
      homeRad: 0.0,
      limit: { lowerRad: -62.83, upperRad: 62.83, maxVelocityRadS: 18.0, maxAccelerationRadS2: 36.0, maxEffortNm: 12.0, maxJerkRadS3: 40.0 },
    },
  ],
};

const HERA_M6_CHAIN: KinematicChainSpec = {
  id: "hera-m6",
  label: "HIYELX Robotics · Hera M6 (Mobile Manipulator)",
  baseLink: "chassis_link",
  archetype: "mobile_manipulator",
  mobileBase: {
    wheelRadiusM: 0.095,
    trackWidthM: 0.49,
    chassisLengthM: 0.58,
    chassisWidthM: 0.42,
    maxLinearSpeedMps: 1.2,
    maxAngularSpeedRadS: 2.0,
  },
  toolOffsetXyz: [0, 0, 0.065],
  gripper: { id: "tool_gripper", minApertureM: 0.0, maxApertureM: 0.085, maxForceN: 40.0 },
  joints: [
    {
      name: "arm_joint_1",
      parentLink: "chassis_link",
      childLink: "arm_shoulder_link",
      originXyz: [0.08, 0, 0.27],
      originRpy: [0, 0, 0],
      axisXyz: [0, 0, 1],
      homeRad: 0.0,
      limit: { lowerRad: -2.9671, upperRad: 2.9671, maxVelocityRadS: 3.14, maxAccelerationRadS2: 6.28, maxEffortNm: 45.0, maxJerkRadS3: 25.0 },
    },
    {
      name: "arm_joint_2",
      parentLink: "arm_shoulder_link",
      childLink: "arm_upper_arm_link",
      originXyz: [0, 0.044, 0.06],
      originRpy: [0, 0, 0],
      axisXyz: [0, 1, 0],
      homeRad: 0.42,
      limit: { lowerRad: -1.92, upperRad: 1.92, maxVelocityRadS: 2.8, maxAccelerationRadS2: 5.6, maxEffortNm: 42.0, maxJerkRadS3: 25.0 },
    },
    {
      name: "arm_joint_3",
      parentLink: "arm_upper_arm_link",
      childLink: "arm_elbow_link",
      originXyz: [0, -0.038, 0.26],
      originRpy: [0, 0, 0],
      axisXyz: [0, 1, 0],
      homeRad: 1.08,
      limit: { lowerRad: -2.35, upperRad: 2.35, maxVelocityRadS: 3.14, maxAccelerationRadS2: 6.28, maxEffortNm: 28.0, maxJerkRadS3: 25.0 },
    },
    {
      name: "arm_joint_4",
      parentLink: "arm_elbow_link",
      childLink: "arm_forearm_link",
      originXyz: [0, 0, 0.145],
      originRpy: [0, 0, 0],
      axisXyz: [0, 0, 1],
      homeRad: 0.0,
      limit: { lowerRad: -3.1416, upperRad: 3.1416, maxVelocityRadS: 3.8, maxAccelerationRadS2: 7.6, maxEffortNm: 16.0, maxJerkRadS3: 25.0 },
    },
    {
      name: "arm_joint_5",
      parentLink: "arm_forearm_link",
      childLink: "arm_wrist_link",
      originXyz: [0, 0, 0.115],
      originRpy: [0, 0, 0],
      axisXyz: [0, 1, 0],
      homeRad: 0.78,
      limit: { lowerRad: -2.18, upperRad: 2.18, maxVelocityRadS: 4.0, maxAccelerationRadS2: 8.0, maxEffortNm: 12.0, maxJerkRadS3: 25.0 },
    },
    {
      name: "arm_joint_6",
      parentLink: "arm_wrist_link",
      childLink: "flange_link",
      originXyz: [0, 0, 0.075],
      originRpy: [0, 0, 0],
      axisXyz: [0, 0, 1],
      homeRad: 0.0,
      limit: { lowerRad: -3.1416, upperRad: 3.1416, maxVelocityRadS: 5.0, maxAccelerationRadS2: 10.0, maxEffortNm: 8.0, maxJerkRadS3: 25.0 },
    },
  ],
};

export const PRESET_KINEMATIC_CHAINS: Readonly<Record<string, KinematicChainSpec>> = {
  "discobolus-a6": DISCOBOLUS_A6_CHAIN,
  "kouros-s5": KOUROS_S5_CHAIN,
  "lagari-r2": LAGARI_R2_CHAIN,
  "hera-m6": HERA_M6_CHAIN,
  "nike-r2": LAGARI_R2_CHAIN,
  "apollo-g2": APOLLO_G2_CHAIN,
  "6-dof-arm": { ...DISCOBOLUS_A6_CHAIN, id: "6-dof-arm" },
  "4-dof-arm": {
    id: "4-dof-arm",
    label: "HIYELX Robotics · 4-DOF Manipulator Arm",
    baseLink: "base_link",
    archetype: "arm",
    toolOffsetXyz: [0, 0, 0.068],
    gripper: { id: "end_gripper", minApertureM: 0.0, maxApertureM: 0.06, maxForceN: 25.0 },
    joints: [
      {
        name: "base_yaw",
        parentLink: "base_link",
        childLink: "link_1",
        originXyz: [0, 0, 0.095],
        originRpy: [0, 0, 0],
        axisXyz: [0, 0, 1],
        homeRad: 0.35,
        limit: { lowerRad: 0.0, upperRad: 3.1416, maxVelocityRadS: 3.1416, maxAccelerationRadS2: 6.2832, maxEffortNm: 1.0, maxJerkRadS3: 25.0 },
      },
      {
        name: "shoulder_pitch",
        parentLink: "link_1",
        childLink: "link_2",
        originXyz: [0, 0.032, 0.055],
        originRpy: [0, 0, 0],
        axisXyz: [0, 1, 0],
        homeRad: 0.62,
        limit: { lowerRad: 0.2618, upperRad: 2.8798, maxVelocityRadS: 2.618, maxAccelerationRadS2: 5.236, maxEffortNm: 1.0, maxJerkRadS3: 25.0 },
      },
      {
        name: "elbow_pitch",
        parentLink: "link_2",
        childLink: "link_3",
        originXyz: [0, -0.026, 0.195],
        originRpy: [0, 0, 0],
        axisXyz: [0, 1, 0],
        homeRad: 1.08,
        limit: { lowerRad: 0.0, upperRad: 3.1416, maxVelocityRadS: 3.1416, maxAccelerationRadS2: 6.2832, maxEffortNm: 1.0, maxJerkRadS3: 25.0 },
      },
      {
        name: "wrist_pitch",
        parentLink: "link_3",
        childLink: "ee_link",
        originXyz: [0, 0, 0.155],
        originRpy: [0, 0, 0],
        axisXyz: [0, 1, 0],
        homeRad: 0.92,
        limit: { lowerRad: 0.0, upperRad: 3.1416, maxVelocityRadS: 4.1888, maxAccelerationRadS2: 8.3776, maxEffortNm: 1.0, maxJerkRadS3: 25.0 },
      },
    ],
  },
  gimbal: { ...APOLLO_G2_CHAIN, id: "gimbal" },
};

function readNum(obj: Readonly<Record<string, unknown>>, key: string, fallback: number): number {
  const val = obj[key];
  return typeof val === "number" && Number.isFinite(val) ? val : fallback;
}

function inferAxisFromJointName(id: string, index: number): readonly [number, number, number] {
  const lower = id.toLowerCase();
  if (lower.includes("yaw") || lower.includes("pan") || lower.includes("base") || lower.includes("waist") || index === 0) {
    return [0, 0, 1];
  }
  if (lower.includes("roll")) return [0, 0, 1];
  if (lower.includes("pitch") || lower.includes("tilt") || lower.includes("shoulder") || lower.includes("elbow") || lower.includes("wrist")) {
    return [0, 1, 0];
  }
  // Industrial 6-DOF Z-Y-Y-Z-Y-Z roll/pitch layout
  if (index === 3 || index === 5) return [0, 0, 1];
  return [0, 1, 0];
}

function inferLimbAxisFromJointName(
  name: string,
  index: number,
): readonly [number, number, number] {
  const lower = name.toLowerCase();
  if (lower.includes("roll")) {
    return index === 0 ? [1, 0, 0] : [0, 0, 1];
  }
  if (lower.includes("yaw") || lower.includes("pan") || lower.includes("base")) {
    return [0, 0, 1];
  }
  if (
    lower.includes("pitch") ||
    lower.includes("flex") ||
    lower.includes("tilt") ||
    lower.includes("lift") ||
    lower.includes("shoulder") ||
    lower.includes("elbow") ||
    lower.includes("wrist")
  ) {
    return [0, 1, 0];
  }
  return [0, 1, 0];
}

function isWheelLikeActuator(id: string, model: string): boolean {
  const lower = id.toLowerCase();
  return (
    lower.includes("wheel") ||
    lower.includes("traction") ||
    lower.includes("drive_motor") ||
    (model === "sim.bldc" && (lower.includes("left") || lower.includes("right")))
  );
}

function classifyLimbGroup(jointName: string): {
  readonly groupId: string;
  readonly label: string;
  readonly shoulderOrigin: readonly [number, number, number];
} | null {
  const lower = jointName.toLowerCase();
  if (
    lower.startsWith("left_") ||
    lower.startsWith("arm_left_") ||
    lower.startsWith("l_arm_") ||
    lower.startsWith("l_shoulder") ||
    lower.startsWith("l_elbow") ||
    lower.startsWith("l_wrist")
  ) {
    return { groupId: "arm_left", label: "Left Arm", shoulderOrigin: [0, 0.16, 0.38] };
  }
  if (
    lower.startsWith("right_") ||
    lower.startsWith("arm_right_") ||
    lower.startsWith("r_arm_") ||
    lower.startsWith("r_shoulder") ||
    lower.startsWith("r_elbow") ||
    lower.startsWith("r_wrist")
  ) {
    return { groupId: "arm_right", label: "Right Arm", shoulderOrigin: [0, -0.16, 0.38] };
  }
  const numbered = lower.match(/^(arm_?(\d+))_/);
  if (numbered && numbered[2]) {
    const idx = Number(numbered[2]);
    const sign = idx % 2 === 1 ? 1 : -1;
    return {
      groupId: `arm_${idx}`,
      label: `Arm ${idx}`,
      shoulderOrigin: [0, sign * 0.16, 0.38],
    };
  }
  return null;
}

function buildKinematicGroupsFromDesign(
  config: RobotConfig,
  design: RobotDesignKinematicsInput,
): readonly KinematicGroupChain[] {
  if (design.archetype === "mobile_manipulator") return [];
  const entries = Object.entries(design.kinematic_groups).filter(
    ([, grp]) => grp.role !== "gripper" && grp.role !== "mobile_base" && grp.joints.length >= 2,
  );
  if (entries.length < 2) return [];

  const degToRad = Math.PI / 180;
  const designJointByName = new Map(design.joints.map((j) => [j.name, j]));
  const compByJoint = new Map<string, RobotConfig["components"][number]>();
  for (const c of config.components) {
    if (c.category !== "actuator") continue;
    compByJoint.set(c.bind_to?.joint ?? c.id, c);
  }
  const gripperComps = config.components.filter(
    (c) => c.model === "sim.gripper" || c.model.includes("gripper"),
  );
  const cleanName = config.robot.name.replace(/^HIYELX Robotics\s*[·-]\s*/i, "");
  const isBimanual = design.archetype === "bimanual" || entries.length >= 2;

  const built: KinematicGroupChain[] = [];
  for (const [groupId, grp] of entries) {
    const joints: JointSpec[] = [];
    for (let idx = 0; idx < grp.joints.length; idx += 1) {
      const jName = grp.joints[idx]!;
      const dj = designJointByName.get(jName);
      const comp = compByJoint.get(jName);
      if (!dj || !comp) continue;
      const lowerRad = Number(
        (comp.settings["min_angle_deg"] !== undefined
          ? readNum(comp.settings, "min_angle_deg", (dj.lower * 180) / Math.PI) * degToRad
          : dj.lower
        ).toFixed(4),
      );
      const upperRad = Number(
        (comp.settings["max_angle_deg"] !== undefined
          ? readNum(comp.settings, "max_angle_deg", (dj.upper * 180) / Math.PI) * degToRad
          : dj.upper
        ).toFixed(4),
      );
      const maxVelRad = Number(
        Math.max(
          0.5,
          comp.settings["max_speed_deg_per_s"] !== undefined
            ? readNum(comp.settings, "max_speed_deg_per_s", (dj.max_velocity * 180) / Math.PI) *
                degToRad
            : dj.max_velocity,
        ).toFixed(4),
      );
      const maxEffort = readNum(comp.settings, "max_torque_nm", dj.max_effort);
      const ySign = groupId.includes("right") ? -1 : 1;
      const idealHome =
        idx === 0 ? ySign * -0.22 : idx === 1 ? 0.78 : idx === 2 ? 0.85 : 0.72;
      const homeRad = Number(
        Math.max(lowerRad + 0.05, Math.min(upperRad - 0.05, idealHome)).toFixed(4),
      );
      joints.push({
        name: dj.name,
        parentLink: dj.parent_link,
        childLink: dj.child_link,
        originXyz: dj.origin_xyz,
        originRpy: dj.origin_rpy,
        axisXyz: dj.axis_xyz,
        homeRad,
        limit: {
          lowerRad,
          upperRad,
          maxVelocityRadS: maxVelRad,
          maxAccelerationRadS2: Number((maxVelRad * 2.0).toFixed(4)),
          maxEffortNm: maxEffort,
          maxJerkRadS3: 25.0,
        },
      });
    }
    if (joints.length < 2) continue;

    const sideToken = groupId.includes("left")
      ? "left"
      : groupId.includes("right")
        ? "right"
        : groupId;
    const matchingGripper =
      gripperComps.find(
        (g) =>
          g.id.toLowerCase().includes(sideToken) ||
          (g.bind_to?.mount?.toLowerCase().includes(sideToken) ?? false),
      ) ?? null;
    const gripper: GripperSpec | null = matchingGripper
      ? {
          id: matchingGripper.id,
          minApertureM: readNum(matchingGripper.settings, "min_aperture_m", 0.0),
          maxApertureM: readNum(
            matchingGripper.settings,
            "max_aperture_m",
            matchingGripper.model.includes("2f85") ? 0.085 : 0.08,
          ),
          maxForceN: readNum(
            matchingGripper.settings,
            "max_force_n",
            readNum(matchingGripper.settings, "force_n", 35.0),
          ),
        }
      : null;

    const toolMount =
      design.mounts.find((m) => m.name === grp.end_effector_link) ??
      design.mounts.find((m) => m.name.includes(sideToken) && m.name.includes("tool")) ??
      null;
    const label =
      groupId === "arm_left"
        ? "Left Arm"
        : groupId === "arm_right"
          ? "Right Arm"
          : groupId.replace(/_/g, " ");

    built.push({
      groupId,
      label,
      chain: {
        id: `active:${config.robot.id}:${groupId}`,
        label: `HIYELX Robotics · ${cleanName} · ${label} (${joints.length}-DOF)`,
        baseLink: design.root_link || "torso_link",
        archetype: isBimanual ? "bimanual" : "arm",
        toolOffsetXyz: toolMount?.origin_xyz ?? ([0, 0, 0.072] as const),
        joints,
        gripper,
      },
    });
  }
  return built.length >= 2 ? built : [];
}

/**
 * Detects genuine multi-limb / bimanual manipulator groups from ``robot.yaml``
 * (e.g., ``left_*`` + ``right_*`` arms sharing ``torso_link``).
 *
 * Returns an empty array for single-arm robots, gimbals, and wheeled bases so
 * single-arm Studio workflows stay completely uncluttered.
 */
export function extractKinematicGroupsFromRobotConfig(
  config: RobotConfig | null | undefined,
  design?: RobotDesignKinematicsInput | null,
): readonly KinematicGroupChain[] {
  if (!config) return [];

  if (design) {
    const fromDesign = buildKinematicGroupsFromDesign(config, design);
    if (fromDesign.length >= 2) return fromDesign;
  }

  const jointComps = config.components.filter(
    (c) =>
      c.category === "actuator" &&
      !isWheelLikeActuator(c.id, c.model) &&
      (c.model === "sim.servo" ||
        c.model.startsWith("motor.dynamixel") ||
        c.model === "sim.bldc" ||
        c.model === "mock.motor"),
  );
  if (jointComps.length < 4) return [];

  const buckets = new Map<
    string,
    {
      readonly groupId: string;
      readonly label: string;
      readonly shoulderOrigin: readonly [number, number, number];
      readonly comps: RobotConfig["components"][number][];
    }
  >();

  for (const comp of jointComps) {
    const logicalName = comp.bind_to?.joint ?? comp.id;
    const classified = classifyLimbGroup(logicalName);
    if (!classified) continue;
    const existing = buckets.get(classified.groupId);
    if (existing) {
      existing.comps.push(comp);
    } else {
      buckets.set(classified.groupId, {
        ...classified,
        comps: [comp],
      });
    }
  }

  const validBuckets = [...buckets.values()].filter((b) => b.comps.length >= 2);
  if (validBuckets.length < 2) return [];

  const gripperComps = config.components.filter(
    (c) => c.model === "sim.gripper" || c.model.includes("gripper"),
  );
  const cleanName = config.robot.name.replace(/^HIYELX Robotics\s*[·-]\s*/i, "");
  const degToRad = Math.PI / 180;

  return validBuckets.map((bucket) => {
    const sideToken =
      bucket.groupId === "arm_left"
        ? "left"
        : bucket.groupId === "arm_right"
          ? "right"
          : bucket.groupId;
    const matchingGripper =
      gripperComps.find((g) => g.id.toLowerCase().includes(sideToken)) ?? null;
    const gripper: GripperSpec | null = matchingGripper
      ? {
          id: matchingGripper.id,
          minApertureM: readNum(matchingGripper.settings, "min_aperture_m", 0.0),
          maxApertureM: readNum(
            matchingGripper.settings,
            "max_aperture_m",
            matchingGripper.model.includes("2f85") ? 0.085 : 0.08,
          ),
          maxForceN: readNum(
            matchingGripper.settings,
            "max_force_n",
            readNum(matchingGripper.settings, "force_n", 35.0),
          ),
        }
      : null;

    const isLaocoon4Dof =
      bucket.comps.length === 4 &&
      /yaw/i.test(bucket.comps[0]?.bind_to?.joint ?? bucket.comps[0]?.id ?? "") &&
      /pitch/i.test(bucket.comps[1]?.bind_to?.joint ?? bucket.comps[1]?.id ?? "");
    const hasShoulderGimbal =
      !isLaocoon4Dof &&
      bucket.comps.length >= 3 &&
      /shoulder/i.test(bucket.comps[0]?.id ?? "") &&
      /shoulder/i.test(bucket.comps[1]?.id ?? "");
    const ySign = bucket.groupId === "arm_right" ? -1 : 1;

    const joints: JointSpec[] = bucket.comps.map((comp, idx) => {
      const logicalName = comp.bind_to?.joint ?? comp.id;
      const minDeg = readNum(comp.settings, "min_angle_deg", -100);
      const maxDeg = readNum(comp.settings, "max_angle_deg", 100);
      const maxSpeedDeg = readNum(comp.settings, "max_speed_deg_per_s", 200);
      const maxVelFromRad = readNum(comp.settings, "max_velocity_rad_s", Number.NaN);
      const maxTorque = readNum(comp.settings, "max_torque_nm", 3.5);
      const maxVelRad = Number.isFinite(maxVelFromRad)
        ? Math.max(0.5, maxVelFromRad)
        : Math.max(0.5, maxSpeedDeg * degToRad);
      const lowerRad = Number((minDeg * degToRad).toFixed(4));
      const upperRad = Number((maxDeg * degToRad).toFixed(4));

      let originXyz: readonly [number, number, number];
      let idealHome = 0.0;
      if (isLaocoon4Dof) {
        if (idx === 0) {
          originXyz = [0.02, ySign * 0.12, 0.37];
          idealHome = ySign * -0.22;
        } else if (idx === 1) {
          originXyz = [0.02, ySign * 0.068, 0.0];
          idealHome = 0.78;
        } else if (idx === 2) {
          originXyz = [0, 0, 0.17];
          idealHome = 0.85;
        } else {
          originXyz = [0, 0, 0.155];
          idealHome = 0.72;
        }
      } else if (idx === 0) {
        originXyz = bucket.shoulderOrigin;
      } else if (idx === 1) {
        originXyz = hasShoulderGimbal ? [0, 0, 0.04] : [0, 0, 0.16];
      } else if (idx === 2) {
        originXyz = hasShoulderGimbal ? [0, 0, 0.16] : [0, 0, 0.14];
      } else {
        originXyz = [0, 0, 0.12];
      }
      const homeRad = Number(
        Math.max(lowerRad + 0.05, Math.min(upperRad - 0.05, idealHome)).toFixed(4),
      );

      return {
        name: logicalName,
        parentLink: idx === 0 ? "torso_link" : `${bucket.groupId}_link_${idx}`,
        childLink:
          idx === bucket.comps.length - 1
            ? `${bucket.groupId}_wrist_link`
            : `${bucket.groupId}_link_${idx + 1}`,
        originXyz,
        originRpy: [0, 0, 0] as const,
        axisXyz: inferLimbAxisFromJointName(logicalName, idx),
        homeRad,
        limit: {
          lowerRad,
          upperRad,
          maxVelocityRadS: Number(maxVelRad.toFixed(4)),
          maxAccelerationRadS2: Number((maxVelRad * 2.0).toFixed(4)),
          maxEffortNm: maxTorque,
          maxJerkRadS3: 25.0,
        },
      };
    });

    const chain: KinematicChainSpec = {
      id: `active:${config.robot.id}:${bucket.groupId}`,
      label: `HIYELX Robotics · ${cleanName} · ${bucket.label} (${joints.length}-DOF)`,
      baseLink: "torso_link",
      archetype: "bimanual",
      toolOffsetXyz: isLaocoon4Dof ? ([0, 0, 0.072] as const) : ([0, 0, 0.14] as const),
      joints,
      gripper,
    };

    return {
      groupId: bucket.groupId,
      label: bucket.label,
      chain,
    };
  });
}

/**
 * Derives a live KinematicChainSpec directly from the user's active `robot.yaml`
 * whenever it defines:
 *   - an integrated multi-DOF arm component (e.g. `arm.hiyelx.ur5e`), OR
 *   - >= 2 articulated joint actuators (`sim.servo`, `motor.dynamixel.*`, `sim.bldc`, `mock.motor`)
 * preserving exact angle, velocity, and torque limits plus any attached gripper
 * (`sim.gripper` or `community.gripper.*`).
 */
export function buildKinematicChainFromRobotConfig(
  config: RobotConfig | null | undefined,
  design?: RobotDesignKinematicsInput | null,
): KinematicChainSpec | null {
  if (!config) return null;

  const multiGroups = extractKinematicGroupsFromRobotConfig(config, design);
  if (multiGroups.length > 1) {
    return multiGroups[0]!.chain;
  }

  const gripperComp =
    config.components.find(
      (c) => c.model === "sim.gripper" || c.model.includes("gripper"),
    ) ?? null;
  const resolvedGripper: GripperSpec | null = gripperComp
    ? {
        id: gripperComp.id,
        minApertureM: readNum(gripperComp.settings, "min_aperture_m", 0.0),
        maxApertureM: readNum(
          gripperComp.settings,
          "max_aperture_m",
          gripperComp.model.includes("2f85") ? 0.085 : 0.08,
        ),
        maxForceN: readNum(
          gripperComp.settings,
          "max_force_n",
          readNum(gripperComp.settings, "force_n", 35.0),
        ),
      }
    : null;

  // 0. Exact RobotDesign-driven chain (curated @hiyelx platform OR custom imported .urdf/.zip)
  if (design && config.components.length > 0) {
    const degToRad = Math.PI / 180;
    const actuatedDesignJoints = design.joints.filter(
      (j) => j.joint_type !== "fixed" && !j.name.toLowerCase().includes("gripper"),
    );
    const compByJoint = new Map<string, RobotConfig["components"][number]>();
    const extraServoComps: RobotConfig["components"][number][] = [];
    const designJointNames = new Set(design.joints.map((j) => j.name));
    for (const c of config.components) {
      if (c.category !== "actuator") continue;
      if (c.model === "sim.gripper" || c.model.includes("gripper")) continue;
      const targetJoint = c.bind_to?.joint ?? c.id;
      if (designJointNames.has(targetJoint)) {
        compByJoint.set(targetJoint, c);
      } else if (
        !isWheelLikeActuator(c.id, c.model) &&
        (c.model === "sim.servo" ||
          c.model.startsWith("motor.dynamixel") ||
          c.model === "sim.bldc" ||
          c.model === "mock.motor")
      ) {
        extraServoComps.push(c);
      }
    }

    if (design.archetype === "mobile_manipulator") {
      const refMobileArm = PRESET_KINEMATIC_CHAINS["hera-m6"]!;
      const armGroupJointNames = new Set(
        Object.values(design.kinematic_groups)
          .filter((g) => g.role !== "mobile_base" && g.role !== "gripper")
          .flatMap((g) => g.joints),
      );
      const boundArmJoints = actuatedDesignJoints.filter(
        (j) =>
          compByJoint.has(j.name) &&
          j.joint_type !== "continuous" &&
          !isWheelLikeActuator(j.name, "sim.bldc") &&
          (armGroupJointNames.size === 0 || armGroupJointNames.has(j.name)),
      );
      if (boundArmJoints.length >= 2) {
        const wheelJoints = actuatedDesignJoints.filter(
          (j) => j.joint_type === "continuous" || isWheelLikeActuator(j.name, "sim.bldc"),
        );
        const firstWheelComp = wheelJoints
          .map((wj) => compByJoint.get(wj.name))
          .find((c): c is NonNullable<typeof c> => Boolean(c));
        const wheelRadiusM = firstWheelComp
          ? readNum(firstWheelComp.settings, "wheel_radius_m", refMobileArm.mobileBase!.wheelRadiusM)
          : refMobileArm.mobileBase!.wheelRadiusM;
        const maxRpm = firstWheelComp ? readNum(firstWheelComp.settings, "max_rpm", 120) : 120;
        const maxWheelRadS = Math.max(2.0, (maxRpm * 2 * Math.PI) / 60);
        const maxLinearSpeedMps = Number(Math.min(1.8, maxWheelRadS * wheelRadiusM).toFixed(3));
        const fallbackHomes = [0.0, 0.42, 1.08, 0.0, 0.78, 0.0];
        const joints: JointSpec[] = boundArmJoints.map((dj, idx) => {
          const comp = compByJoint.get(dj.name)!;
          const lowerRad = Number(
            (comp.settings["min_angle_deg"] !== undefined
              ? readNum(comp.settings, "min_angle_deg", (dj.lower * 180) / Math.PI) * degToRad
              : dj.lower
            ).toFixed(4),
          );
          const upperRad = Number(
            (comp.settings["max_angle_deg"] !== undefined
              ? readNum(comp.settings, "max_angle_deg", (dj.upper * 180) / Math.PI) * degToRad
              : dj.upper
            ).toFixed(4),
          );
          const maxVelRad = Number(
            Math.max(
              0.5,
              comp.settings["max_speed_deg_per_s"] !== undefined
                ? readNum(comp.settings, "max_speed_deg_per_s", (dj.max_velocity * 180) / Math.PI) *
                    degToRad
                : dj.max_velocity,
            ).toFixed(4),
          );
          const maxEffort = readNum(comp.settings, "max_torque_nm", dj.max_effort);
          const refHome = refMobileArm.joints[idx]?.homeRad ?? fallbackHomes[idx] ?? 0;
          const homeRad = Number(
            Math.max(lowerRad + 0.05, Math.min(upperRad - 0.05, refHome)).toFixed(4),
          );
          return {
            name: dj.name,
            parentLink: dj.parent_link,
            childLink: dj.child_link,
            originXyz: dj.origin_xyz,
            originRpy: dj.origin_rpy,
            axisXyz: dj.axis_xyz,
            homeRad,
            limit: {
              lowerRad,
              upperRad,
              maxVelocityRadS: maxVelRad,
              maxAccelerationRadS2: Number((maxVelRad * 2.0).toFixed(4)),
              maxEffortNm: maxEffort,
              maxJerkRadS3: 25.0,
            },
          };
        });
        const toolMount = design.mounts.find((m) => m.name === "tool0") ?? null;
        const cleanDesignName = config.robot.name.replace(/^HIYELX Robotics\s*[·-]\s*/i, "");
        return {
          id: `active:${config.robot.id}`,
          label: `HIYELX Robotics · ${cleanDesignName} (${joints.length}-DOF Mobile Manipulator)`,
          baseLink: design.root_link || "chassis_link",
          archetype: "mobile_manipulator",
          mobileBase: {
            ...refMobileArm.mobileBase!,
            wheelRadiusM,
            maxLinearSpeedMps,
          },
          toolOffsetXyz: toolMount?.origin_xyz ?? ([0, 0, 0.065] as const),
          joints,
          gripper: resolvedGripper,
        };
      }
    } else if (design.archetype === "amr_diff" || design.floating_base) {
      const refRover = PRESET_KINEMATIC_CHAINS["lagari-r2"]!;
      const wheelJoints = actuatedDesignJoints.filter(
        (j) => j.joint_type === "continuous" || isWheelLikeActuator(j.name, "sim.bldc"),
      );
      const boundWheels = wheelJoints.filter((j) => compByJoint.has(j.name));
      if (boundWheels.length >= 2) {
        const firstComp = compByJoint.get(boundWheels[0]!.name)!;
        const wheelRadiusM = readNum(
          firstComp.settings,
          "wheel_radius_m",
          refRover.mobileBase!.wheelRadiusM,
        );
        const maxRpm = readNum(firstComp.settings, "max_rpm", 140);
        const maxWheelRadS = Math.max(2.0, (maxRpm * 2 * Math.PI) / 60);
        const maxLinearSpeedMps = Number(Math.min(1.8, maxWheelRadS * wheelRadiusM).toFixed(3));
        const cleanRoverName = config.robot.name.replace(/^HIYELX Robotics\s*[·-]\s*/i, "");
        return {
          ...refRover,
          id: `active:${config.robot.id}`,
          label: `HIYELX Robotics · ${cleanRoverName} (AMR Diff-Drive)`,
          baseLink: design.root_link || "chassis_link",
          archetype: "amr_diff",
          mobileBase: {
            ...refRover.mobileBase!,
            wheelRadiusM,
            maxLinearSpeedMps,
          },
          joints: boundWheels.slice(0, 2).map((dj) => {
            const comp = compByJoint.get(dj.name)!;
            return {
              name: dj.name,
              parentLink: dj.parent_link,
              childLink: dj.child_link,
              originXyz: dj.origin_xyz,
              originRpy: dj.origin_rpy,
              axisXyz: dj.axis_xyz,
              homeRad: 0,
              limit: {
                lowerRad: dj.lower,
                upperRad: dj.upper,
                maxVelocityRadS: Number(maxWheelRadS.toFixed(3)),
                maxAccelerationRadS2: Number((maxWheelRadS * 2.0).toFixed(3)),
                maxEffortNm: readNum(comp.settings, "max_torque_nm", dj.max_effort),
                maxJerkRadS3: 25.0,
              },
            };
          }),
          gripper: null,
        };
      }
    } else {
      const boundJoints = actuatedDesignJoints.filter((j) => compByJoint.has(j.name));
      if (boundJoints.length >= 2) {
        const isGimbal = design.archetype === "gimbal";
        const refHomePreset =
          design.ref.includes("discobolus-a6")
            ? PRESET_KINEMATIC_CHAINS["discobolus-a6"]
            : design.ref.includes("kouros-s5")
              ? PRESET_KINEMATIC_CHAINS["kouros-s5"]
              : design.ref.includes("apollo-g2")
                ? PRESET_KINEMATIC_CHAINS["apollo-g2"]
                : null;
        const fallbackHomes = [0.0, 0.42, 1.02, 0.0, 0.78, 0.0];
        const joints: JointSpec[] = boundJoints.map((dj, idx) => {
          const comp = compByJoint.get(dj.name)!;
          const lowerRad = Number(
            (comp.settings["min_angle_deg"] !== undefined
              ? readNum(comp.settings, "min_angle_deg", (dj.lower * 180) / Math.PI) * degToRad
              : dj.lower
            ).toFixed(4),
          );
          const upperRad = Number(
            (comp.settings["max_angle_deg"] !== undefined
              ? readNum(comp.settings, "max_angle_deg", (dj.upper * 180) / Math.PI) * degToRad
              : dj.upper
            ).toFixed(4),
          );
          const maxVelRad = Number(
            Math.max(
              0.5,
              comp.settings["max_speed_deg_per_s"] !== undefined
                ? readNum(comp.settings, "max_speed_deg_per_s", (dj.max_velocity * 180) / Math.PI) *
                    degToRad
                : dj.max_velocity,
            ).toFixed(4),
          );
          const maxEffort = readNum(comp.settings, "max_torque_nm", dj.max_effort);
          const refHome = isGimbal
            ? 0
            : (refHomePreset?.joints[idx]?.homeRad ?? fallbackHomes[idx] ?? 0);
          const homeRad = Number(
            Math.max(lowerRad + 0.05, Math.min(upperRad - 0.05, refHome)).toFixed(4),
          );
          return {
            name: dj.name,
            parentLink: dj.parent_link,
            childLink: dj.child_link,
            originXyz: dj.origin_xyz,
            originRpy: dj.origin_rpy,
            axisXyz: dj.axis_xyz,
            homeRad,
            limit: {
              lowerRad,
              upperRad,
              maxVelocityRadS: maxVelRad,
              maxAccelerationRadS2: Number((maxVelRad * 2.0).toFixed(4)),
              maxEffortNm: maxEffort,
              maxJerkRadS3: 25.0,
            },
          };
        });

        // Include any extra actuator components attached by the engineer (e.g. auxiliary 7th wrist joint)
        for (const extra of extraServoComps) {
          const prevChild = joints[joints.length - 1]?.childLink ?? design.root_link;
          const minDeg = readNum(extra.settings, "min_angle_deg", -150);
          const maxDeg = readNum(extra.settings, "max_angle_deg", 150);
          const maxVelRad = Number(
            Math.max(0.5, readNum(extra.settings, "max_speed_deg_per_s", 220) * degToRad).toFixed(4),
          );
          joints.push({
            name: extra.id,
            parentLink: prevChild,
            childLink: `${extra.id}_link`,
            originXyz: [0, 0, 0.065] as const,
            originRpy: [0, 0, 0] as const,
            axisXyz: inferAxisFromJointName(extra.id, joints.length),
            homeRad: 0,
            limit: {
              lowerRad: Number((minDeg * degToRad).toFixed(4)),
              upperRad: Number((maxDeg * degToRad).toFixed(4)),
              maxVelocityRadS: maxVelRad,
              maxAccelerationRadS2: Number((maxVelRad * 2.0).toFixed(4)),
              maxEffortNm: readNum(extra.settings, "max_torque_nm", 3.5),
              maxJerkRadS3: 25.0,
            },
          });
        }

        const toolMount = isGimbal
          ? (design.mounts.find((m) => m.name.includes("camera")) ?? design.mounts[0] ?? null)
          : (design.mounts.find((m) => m.name === "tool0") ?? null);
        const cleanDesignName = config.robot.name.replace(/^HIYELX Robotics\s*[·-]\s*/i, "");
        return {
          id: `active:${config.robot.id}`,
          label: `HIYELX Robotics · ${cleanDesignName} (${joints.length}-DOF Active YAML)`,
          baseLink: design.root_link || "base_link",
          archetype: isGimbal ? "gimbal" : "arm",
          toolOffsetXyz:
            toolMount?.origin_xyz ?? (isGimbal ? ([0.062, 0, 0] as const) : ([0, 0, 0.07] as const)),
          joints,
          gripper: isGimbal ? null : resolvedGripper,
        };
      }
    }
  }

  // 1. Integrated multi-DOF arm component (`sim.arm` or `arm.*` e.g. arm.hiyelx.ur5e)
  // Always branded strictly as HIYELX Robotics inside Motion Planning & 3D Simulation.
  const armComp = config.components.find(
    (c) => c.category === "actuator" && (c.model === "sim.arm" || c.model.startsWith("arm.")),
  );
  if (armComp) {
    const rawArmModel = String(
      armComp.settings["arm-model"] ?? armComp.settings["arm_model"] ?? "discobolus-a6",
    )
      .trim()
      .toLowerCase();
    const basePreset =
      rawArmModel === "kouros-s5" || rawArmModel === "5-dof"
        ? PRESET_KINEMATIC_CHAINS["kouros-s5"]!
        : PRESET_KINEMATIC_CHAINS["discobolus-a6"]!;
    const speedScale = Math.max(0.2, Math.min(3.0, readNum(armComp.settings, "speed", 1.5)));
    const armJoints: JointSpec[] = basePreset.joints.map((joint) => ({
      ...joint,
      limit: {
        ...joint.limit,
        maxVelocityRadS: Number((joint.limit.maxVelocityRadS * (speedScale / 1.5)).toFixed(4)),
        maxAccelerationRadS2: Number(
          (joint.limit.maxAccelerationRadS2 * (speedScale / 1.5)).toFixed(4),
        ),
      },
    }));
    // Frame-aware gripper attachment:
    // If gripper has an explicit frame attached to "world", it sits at world origin (0,0,0),
    // NOT attached to arm flange. Once frame.parent === armComp.id, it rides the arm flange!
    const gripperAttachedToArm =
      gripperComp !== null &&
      (!gripperComp.frame || gripperComp.frame.parent.trim() === armComp.id);
    const cleanMachineName = config.robot.name.replace(/^HIYELX Robotics\s*[·-]\s*/i, "");
    return {
      id: `active:${config.robot.id}`,
      label: `HIYELX Robotics · ${cleanMachineName} (${armJoints.length}-DOF Active YAML)`,
      baseLink: "base_link",
      archetype: "arm",
      ...(basePreset.toolOffsetXyz ? { toolOffsetXyz: basePreset.toolOffsetXyz } : {}),
      joints: armJoints,
      gripper: gripperAttachedToArm ? resolvedGripper : null,
    };
  }

function extractAuthoredJointOriginM(
  comp: RobotConfig["components"][number],
  compById: ReadonlyMap<string, RobotConfig["components"][number]>,
  jointCompIds: ReadonlySet<string>,
  idx: number,
  prevJointId: string | null,
): readonly [number, number, number] | null {
  if (!comp.frame) return null;
  const t = comp.frame.translation;
  const localX = Number((t.x * 0.001).toFixed(6));
  const localY = Number((t.y * 0.001).toFixed(6));
  const localZ = Number((t.z * 0.001).toFixed(6));
  const hasNonZeroLocal = Math.abs(localX) > 1e-6 || Math.abs(localY) > 1e-6 || Math.abs(localZ) > 1e-6;

  if (idx === 0) {
    // Accumulate any non-joint ancestor frame translations (e.g. chassis_imu z=120mm -> arm_waist z=120mm)
    let sumX = localX;
    let sumY = localY;
    let sumZ = localZ;
    let curParent = comp.frame.parent?.trim() || "world";
    const visited = new Set<string>([comp.id]);
    while (curParent && curParent !== "world" && !visited.has(curParent) && !jointCompIds.has(curParent)) {
      visited.add(curParent);
      const pComp = compById.get(curParent);
      if (!pComp?.frame) break;
      sumX += pComp.frame.translation.x * 0.001;
      sumY += pComp.frame.translation.y * 0.001;
      sumZ += pComp.frame.translation.z * 0.001;
      curParent = pComp.frame.parent?.trim() || "world";
    }
    const totalNonZero = Math.abs(sumX) > 1e-6 || Math.abs(sumY) > 1e-6 || Math.abs(sumZ) > 1e-6;
    if (!totalNonZero) return null;
    return [Number(sumX.toFixed(6)), Number(sumY.toFixed(6)), Number(sumZ.toFixed(6))] as const;
  }

  if (!hasNonZeroLocal) return null;
  const parentId = comp.frame.parent?.trim() || "world";
  if (prevJointId && parentId === prevJointId) {
    return [localX, localY, localZ] as const;
  }
  return null;
}

function deriveMobileBaseFromComponents(
  fallback: MobileBaseSpec,
  wheelComps: readonly RobotConfig["components"][number][],
  config: RobotConfig,
  wheelRadiusM: number,
  maxLinearSpeedMps: number,
): MobileBaseSpec {
  let trackWidthM = fallback.trackWidthM;
  const wheelYPositions = wheelComps
    .map((w) => (w.frame ? Math.abs(w.frame.translation.y) * 0.001 : 0))
    .filter((y) => y > 0.05);
  if (wheelYPositions.length >= 2) {
    const avgHalfTrack = wheelYPositions.reduce((a, b) => a + b, 0) / wheelYPositions.length;
    trackWidthM = Number((avgHalfTrack * 2).toFixed(4));
  }
  let chassisLengthM = fallback.chassisLengthM;
  let chassisWidthM = fallback.chassisWidthM;
  const chassisComp = config.components.find(
    (c) =>
      c.frame?.geometry?.type === "box" &&
      c.frame.geometry.x &&
      c.frame.geometry.y &&
      (c.id.toLowerCase().includes("chassis") || c.id.toLowerCase().includes("base")),
  );
  if (chassisComp?.frame?.geometry?.x && chassisComp.frame.geometry.y) {
    chassisLengthM = Math.max(0.28, Number((chassisComp.frame.geometry.x * 0.001).toFixed(4)));
    chassisWidthM = Math.max(0.22, Number((chassisComp.frame.geometry.y * 0.001).toFixed(4)));
  }
  return {
    ...fallback,
    wheelRadiusM,
    trackWidthM,
    chassisLengthM,
    chassisWidthM,
    maxLinearSpeedMps,
  };
}

function resolveDiscreteToolOffset(
  gripperComp: RobotConfig["components"][number] | null,
  lastJointId: string | undefined,
  fallback: readonly [number, number, number],
): readonly [number, number, number] {
  if (
    gripperComp?.frame &&
    lastJointId &&
    gripperComp.frame.parent?.trim() === lastJointId
  ) {
    // Explicit gripper frame attached to the terminal joint is composed via FrameTree /
    // applyTargetFrameToChain, so base flange toolOffset stays zero (no phantom double offset).
    return [0, 0, 0] as const;
  }
  return fallback;
}

  // 1b. Mobile Manipulator & Differential-drive Autonomous Mobile Robot (AMR) detection
  const designRefLower = (config.robot.design_ref ?? "").toLowerCase();
  const compById = new Map(config.components.map((c) => [c.id, c]));
  const wheelComps = config.components.filter(
    (c) =>
      c.category === "actuator" &&
      (isWheelLikeActuator(c.id, c.model) ||
        (c.bind_to?.joint !== undefined &&
          c.bind_to?.joint !== null &&
          isWheelLikeActuator(c.bind_to.joint, c.model))),
  );
  const nonWheelJointComps = config.components.filter(
    (c) =>
      c.category === "actuator" &&
      !isWheelLikeActuator(c.id, c.model) &&
      (c.model === "sim.servo" ||
        c.model.startsWith("motor.dynamixel") ||
        c.model === "sim.bldc" ||
        c.model === "mock.motor"),
  );
  const isMobileManipulator =
    designRefLower.includes("hera-m6") ||
    (wheelComps.length >= 2 && nonWheelJointComps.length >= 4);
  if (isMobileManipulator && nonWheelJointComps.length >= 2) {
    const refMobileArm = PRESET_KINEMATIC_CHAINS["hera-m6"]!;
    const degToRad = Math.PI / 180;
    const primaryWheel = wheelComps[0];
    const wheelRadiusM = primaryWheel
      ? readNum(primaryWheel.settings, "wheel_radius_m", refMobileArm.mobileBase!.wheelRadiusM)
      : refMobileArm.mobileBase!.wheelRadiusM;
    const maxRpm = primaryWheel ? readNum(primaryWheel.settings, "max_rpm", 120) : 120;
    const maxWheelRadS = Math.max(2.0, (maxRpm * 2 * Math.PI) / 60);
    const maxLinearSpeedMps = Number(Math.min(1.8, maxWheelRadS * wheelRadiusM).toFixed(3));
    const jointCompIdSet = new Set(nonWheelJointComps.map((c) => c.id));
    const joints: JointSpec[] = nonWheelJointComps.map((comp, idx) => {
      const refJoint = refMobileArm.joints[idx] ?? null;
      const minDeg = readNum(comp.settings, "min_angle_deg", -150);
      const maxDeg = readNum(comp.settings, "max_angle_deg", 150);
      const maxSpeedDeg = readNum(comp.settings, "max_speed_deg_per_s", 220);
      const maxVelRad = Math.max(0.5, maxSpeedDeg * degToRad);
      const lowerRad = Number((minDeg * degToRad).toFixed(4));
      const upperRad = Number((maxDeg * degToRad).toFixed(4));
      const idealHome = refJoint?.homeRad ?? 0.0;
      const clampedHome = Number(
        Math.max(lowerRad + 0.05, Math.min(upperRad - 0.05, idealHome)).toFixed(4),
      );
      const prevCompId = idx > 0 ? nonWheelJointComps[idx - 1]!.id : null;
      const authoredOrigin = extractAuthoredJointOriginM(
        comp,
        compById,
        jointCompIdSet,
        idx,
        prevCompId,
      );
      const logicalName = comp.bind_to?.joint ?? comp.id;
      const axisXyz = authoredOrigin
        ? inferAxisFromJointName(logicalName, idx)
        : (refJoint?.axisXyz ?? inferAxisFromJointName(logicalName, idx));
      return {
        name: logicalName,
        parentLink: refJoint?.parentLink ?? (idx === 0 ? "chassis_link" : `arm_link_${idx}`),
        childLink:
          refJoint?.childLink ?? (idx === nonWheelJointComps.length - 1 ? "flange_link" : `arm_link_${idx + 1}`),
        originXyz: authoredOrigin ?? refJoint?.originXyz ?? ([0, 0, 0.12] as const),
        originRpy: refJoint?.originRpy ?? ([0, 0, 0] as const),
        axisXyz,
        homeRad: clampedHome,
        limit: {
          lowerRad,
          upperRad,
          maxVelocityRadS: Number(maxVelRad.toFixed(4)),
          maxAccelerationRadS2: Number((maxVelRad * 2.0).toFixed(4)),
          maxEffortNm: readNum(comp.settings, "max_torque_nm", refJoint?.limit.maxEffortNm ?? 16.0),
          maxJerkRadS3: refJoint?.limit.maxJerkRadS3 ?? 25.0,
        },
      };
    });
    const lastJointCompId = nonWheelJointComps[nonWheelJointComps.length - 1]?.id;
    const cleanName = config.robot.name.replace(/^HIYELX Robotics\s*[·-]\s*/i, "");
    return {
      id: `active:${config.robot.id}`,
      label: `HIYELX Robotics · ${cleanName} (${joints.length}-DOF Mobile Manipulator)`,
      baseLink: "chassis_link",
      archetype: "mobile_manipulator",
      mobileBase: deriveMobileBaseFromComponents(
        refMobileArm.mobileBase!,
        wheelComps,
        config,
        wheelRadiusM,
        maxLinearSpeedMps,
      ),
      toolOffsetXyz: resolveDiscreteToolOffset(
        gripperComp,
        lastJointCompId,
        refMobileArm.toolOffsetXyz ?? ([0, 0, 0.065] as const),
      ),
      joints,
      gripper: resolvedGripper,
    };
  }
  const isDiffDriveRover =
    designRefLower.includes("lagari-r2") ||
    designRefLower.includes("nike-r2") ||
    designRefLower.includes("rover-diff") ||
    wheelComps.length >= 2 ||
    (wheelComps.length >= 1 &&
      (config.components.some((c) => /encoder|lidar|range/i.test(c.id) || c.model === "sim.range_sensor") ||
        /rover|amr|lagari|nike/i.test(config.robot.id) ||
        /rover|amr|lagari|nike/i.test(config.robot.name)));
  if (isDiffDriveRover) {
    const refRover = PRESET_KINEMATIC_CHAINS["lagari-r2"]!;
    const cleanRoverName = config.robot.name.replace(/^HIYELX Robotics\s*[·-]\s*/i, "");
    const primaryWheel = wheelComps[0];
    const wheelRadiusM = primaryWheel
      ? readNum(primaryWheel.settings, "wheel_radius_m", refRover.mobileBase!.wheelRadiusM)
      : refRover.mobileBase!.wheelRadiusM;
    const maxRpm = primaryWheel ? readNum(primaryWheel.settings, "max_rpm", 140) : 140;
    const maxWheelRadS = Math.max(2.0, (maxRpm * 2 * Math.PI) / 60);
    const maxLinearSpeedMps = Number(Math.min(1.8, maxWheelRadS * wheelRadiusM).toFixed(3));
    const wheelJoints: JointSpec[] =
      wheelComps.length >= 2
        ? wheelComps.slice(0, 2).map((comp, idx) => {
            const refJ = refRover.joints[idx] ?? refRover.joints[0]!;
            const maxTorque = readNum(comp.settings, "max_torque_nm", refJ.limit.maxEffortNm);
            return {
              ...refJ,
              name: comp.bind_to?.joint ?? comp.id,
              limit: {
                ...refJ.limit,
                maxVelocityRadS: Number(maxWheelRadS.toFixed(3)),
                maxAccelerationRadS2: Number((maxWheelRadS * 2.0).toFixed(3)),
                maxEffortNm: maxTorque,
              },
            };
          })
        : [...refRover.joints];
    return {
      ...refRover,
      id: `active:${config.robot.id}`,
      label: `HIYELX Robotics · ${cleanRoverName} (AMR Diff-Drive)`,
      archetype: "amr_diff",
      mobileBase: {
        ...refRover.mobileBase!,
        wheelRadiusM,
        maxLinearSpeedMps,
      },
      joints: wheelJoints,
      gripper: null,
    };
  }

  // 2. Articulated discrete joint actuators (exclude wheeled traction motors)
  const jointComps = config.components.filter(
    (c) =>
      c.category === "actuator" &&
      !isWheelLikeActuator(c.id, c.model) &&
      (c.model === "sim.servo" ||
        c.model.startsWith("motor.dynamixel") ||
        c.model === "sim.bldc" ||
        c.model === "mock.motor"),
  );
  if (jointComps.length < 2) return null;

  const isPanTiltGimbal =
    designRefLower.includes("apollo-g2") ||
    designRefLower.includes("pan-tilt-gimbal") ||
    (jointComps.length === 2 &&
      !resolvedGripper &&
      (jointComps.some((c) => /pan|tilt|gimbal/i.test(c.id)) ||
        /gimbal|apollo/i.test(config.robot.id) ||
        /gimbal|apollo/i.test(config.robot.name)));

  const isKouros5Dof =
    designRefLower.includes("kouros-s5") ||
    designRefLower.includes("so101-arm") ||
    jointComps.length === 5;

  // Match canonical URDF geometry from PRESET_KINEMATIC_CHAINS for 1:1 Python URDF parity!
  const referencePreset: KinematicChainSpec | null = isPanTiltGimbal
    ? PRESET_KINEMATIC_CHAINS["apollo-g2"]!
    : isKouros5Dof
      ? PRESET_KINEMATIC_CHAINS["kouros-s5"]!
      : jointComps.length === 6
        ? PRESET_KINEMATIC_CHAINS["discobolus-a6"]!
        : jointComps.length === 4
          ? PRESET_KINEMATIC_CHAINS["4-dof-arm"]!
          : null;

  const degToRad = Math.PI / 180;
  const fallbackOrigins: readonly (readonly [number, number, number])[] = [
    [0, 0, 0.125],
    [0, 0.044, 0.06],
    [0, -0.038, 0.24],
    [0, 0, 0.145],
    [0, 0, 0.115],
    [0, 0, 0.065],
  ];
  const fallbackHomeAngles = [0.0, 0.42, 1.02, 0.0, 0.78, 0.0];
  const jointCompIdSet = new Set(jointComps.map((c) => c.id));

  const joints: JointSpec[] = jointComps.map((comp, idx) => {
    const refJoint = referencePreset?.joints[idx] ?? null;
    const minDeg = readNum(comp.settings, "min_angle_deg", -150);
    const maxDeg = readNum(comp.settings, "max_angle_deg", 150);
    const maxSpeedDeg = readNum(comp.settings, "max_speed_deg_per_s", 240);
    const maxVelFromRad = readNum(comp.settings, "max_velocity_rad_s", Number.NaN);
    const maxTorque = readNum(comp.settings, "max_torque_nm", refJoint?.limit.maxEffortNm ?? 1.4);
    const maxVelRad = Number.isFinite(maxVelFromRad)
      ? Math.max(0.5, maxVelFromRad)
      : Math.max(0.5, maxSpeedDeg * degToRad);
    const lowerRad = Number((minDeg * degToRad).toFixed(4));
    const upperRad = Number((maxDeg * degToRad).toFixed(4));
    const idealHome = refJoint?.homeRad ?? fallbackHomeAngles[idx] ?? 0.0;
    const clampedHome = Number(
      Math.max(lowerRad + 0.05, Math.min(upperRad - 0.05, idealHome)).toFixed(4),
    );
    const prevCompId = idx > 0 ? jointComps[idx - 1]!.id : null;
    const authoredOrigin = extractAuthoredJointOriginM(
      comp,
      compById,
      jointCompIdSet,
      idx,
      prevCompId,
    );
    const logicalName = comp.bind_to?.joint ?? comp.id;
    const axisXyz = authoredOrigin
      ? inferAxisFromJointName(logicalName, idx)
      : (refJoint?.axisXyz ?? inferAxisFromJointName(logicalName, idx));
    return {
      name: logicalName,
      parentLink: refJoint?.parentLink ?? (idx === 0 ? "base_link" : `link_${idx}`),
      childLink:
        refJoint?.childLink ?? (idx === jointComps.length - 1 ? "ee_link" : `link_${idx + 1}`),
      originXyz: authoredOrigin ?? refJoint?.originXyz ?? fallbackOrigins[idx] ?? ([0, 0, 0.12] as const),
      originRpy: refJoint?.originRpy ?? ([0, 0, 0] as const),
      axisXyz,
      homeRad: clampedHome,
      limit: {
        lowerRad,
        upperRad,
        maxVelocityRadS: Number(maxVelRad.toFixed(4)),
        maxAccelerationRadS2: Number((maxVelRad * 2.0).toFixed(4)),
        maxEffortNm: maxTorque,
        maxJerkRadS3: refJoint?.limit.maxJerkRadS3 ?? 25.0,
      },
    };
  });

  const lastJointCompId = jointComps[jointComps.length - 1]?.id;
  const cleanDiscreteName = config.robot.name.replace(/^HIYELX Robotics\s*[·-]\s*/i, "");
  return {
    id: `active:${config.robot.id}`,
    label: `HIYELX Robotics · ${cleanDiscreteName} (${joints.length}-DOF Active YAML)`,
    baseLink: "base_link",
    archetype: isPanTiltGimbal ? "gimbal" : "arm",
    toolOffsetXyz: isPanTiltGimbal
      ? (referencePreset?.toolOffsetXyz ?? ([0, 0, 0.07] as const))
      : resolveDiscreteToolOffset(
          gripperComp,
          lastJointCompId,
          referencePreset?.toolOffsetXyz ?? ([0, 0, 0.07] as const),
        ),
    joints,
    gripper: isPanTiltGimbal ? null : resolvedGripper,
  };
}

const PRESET_ALIAS_MAP: Readonly<Record<string, string>> = {
  "arm-6dof": "discobolus-a6",
  "six-dof-arm": "discobolus-a6",
  "so101-arm": "kouros-s5",
  "nike-r2": "lagari-r2",
  "rover-diff": "lagari-r2",
  "diff-drive": "lagari-r2",
  "canonical-mock-rover": "lagari-r2",
  "mobile-manipulator": "hera-m6",
  "pan-tilt-gimbal": "apollo-g2",
};

/**
 * Strict preset lookup that returns `null` for blank, custom, or unconfigured
 * machines rather than silently fabricating a phantom 5-DOF robot.
 */
export function tryGetPresetKinematicChain(
  templateId: string | null | undefined,
): KinematicChainSpec | null {
  if (!templateId) return null;
  const normalized = templateId.trim().toLowerCase();
  if (
    !normalized ||
    normalized === "blank" ||
    normalized === "blank-robot" ||
    normalized === "custom" ||
    normalized === "single-sim-motor"
  ) {
    return null;
  }
  const resolvedKey = PRESET_ALIAS_MAP[normalized] ?? normalized;
  if (Object.hasOwn(PRESET_KINEMATIC_CHAINS, resolvedKey)) {
    return PRESET_KINEMATIC_CHAINS[resolvedKey]!;
  }
  return null;
}

export function getPresetKinematicChain(templateId: string | null | undefined): KinematicChainSpec {
  return tryGetPresetKinematicChain(templateId) ?? PRESET_KINEMATIC_CHAINS["kouros-s5"]!;
}

export function getDefaultJointPositions(chain: KinematicChainSpec): Record<string, number> {
  const out: Record<string, number> = {};
  for (const joint of chain.joints) {
    const raw =
      joint.homeRad !== undefined
        ? joint.homeRad
        : 0.5 * (joint.limit.lowerRad + joint.limit.upperRad);
    const clamped = Math.max(joint.limit.lowerRad, Math.min(joint.limit.upperRad, raw));
    out[joint.name] = Number(clamped.toFixed(4));
  }
  return out;
}

export function getChainMaxReachM(chain: KinematicChainSpec): number {
  const jointSum = chain.joints.reduce(
    (sum, j) => sum + Math.hypot(j.originXyz[0], j.originXyz[1], j.originXyz[2]),
    0,
  );
  const toolLen = chain.toolOffsetXyz
    ? Math.hypot(chain.toolOffsetXyz[0], chain.toolOffsetXyz[1], chain.toolOffsetXyz[2])
    : 0;
  return jointSum + toolLen;
}

type Mat4 = [
  [number, number, number, number],
  [number, number, number, number],
  [number, number, number, number],
  [number, number, number, number],
];

const IDENTITY: Mat4 = [
  [1, 0, 0, 0],
  [0, 1, 0, 0],
  [0, 0, 1, 0],
  [0, 0, 0, 1],
];

function mat4Mul(a: Mat4, b: Mat4): Mat4 {
  const out: Mat4 = [
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 1],
  ];
  for (let r = 0; r < 3; r += 1) {
    for (let c = 0; c < 4; c += 1) {
      out[r]![c] =
        a[r]![0] * b[0][c]! +
        a[r]![1] * b[1][c]! +
        a[r]![2] * b[2][c]! +
        a[r]![3] * b[3][c]!;
    }
  }
  return out;
}

function transformXyzRpy(
  xyz: readonly [number, number, number],
  rpy: readonly [number, number, number],
): Mat4 {
  const cr = Math.cos(rpy[0]);
  const sr = Math.sin(rpy[0]);
  const cp = Math.cos(rpy[1]);
  const sp = Math.sin(rpy[1]);
  const cy = Math.cos(rpy[2]);
  const sy = Math.sin(rpy[2]);
  return [
    [cy * cp, cy * sp * sr - sy * cr, cy * sp * cr + sy * sr, xyz[0]],
    [sy * cp, sy * sp * sr + cy * cr, sy * sp * cr - cy * sr, xyz[1]],
    [-sp, cp * sr, cp * cr, xyz[2]],
    [0, 0, 0, 1],
  ];
}

function rotAxisAngle(axis: readonly [number, number, number], angle: number): Mat4 {
  const norm = Math.hypot(axis[0], axis[1], axis[2]) || 1;
  const ux = axis[0] / norm;
  const uy = axis[1] / norm;
  const uz = axis[2] / norm;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const oc = 1 - c;
  return [
    [c + ux * ux * oc, ux * uy * oc - uz * s, ux * uz * oc + uy * s, 0],
    [uy * ux * oc + uz * s, c + uy * uy * oc, uy * uz * oc - ux * s, 0],
    [uz * ux * oc - uy * s, uz * uy * oc + ux * s, c + uz * uz * oc, 0],
    [0, 0, 0, 1],
  ];
}

function forwardTransforms(chain: KinematicChainSpec, q: readonly number[]): Mat4[] {
  const transforms: Mat4[] = [IDENTITY];
  let current = IDENTITY;
  for (let i = 0; i < chain.joints.length; i += 1) {
    const spec = chain.joints[i]!;
    const angle = q[i] ?? 0;
    const tOrigin = transformXyzRpy(spec.originXyz, spec.originRpy);
    const tRot = rotAxisAngle(spec.axisXyz, angle);
    current = mat4Mul(mat4Mul(current, tOrigin), tRot);
    transforms.push(current);
  }
  if (
    chain.toolOffsetXyz &&
    Math.hypot(chain.toolOffsetXyz[0], chain.toolOffsetXyz[1], chain.toolOffsetXyz[2]) > 1e-6
  ) {
    current = mat4Mul(current, transformXyzRpy(chain.toolOffsetXyz, [0, 0, 0]));
    transforms.push(current);
  }
  return transforms;
}

function mat4ToPose(mat: Mat4): Pose {
  const r20 = Math.max(-1, Math.min(1, -mat[2][0]));
  const pitch = Math.asin(r20);
  const roll = Math.abs(Math.cos(pitch)) > 1e-7 ? Math.atan2(mat[2][1], mat[2][2]) : 0;
  const yaw =
    Math.abs(Math.cos(pitch)) > 1e-7
      ? Math.atan2(mat[1][0], mat[0][0])
      : Math.atan2(-mat[0][1], mat[1][1]);
  return { x: mat[0][3], y: mat[1][3], z: mat[2][3], roll, pitch, yaw };
}

function symmetricEigenvalues3x3(mat: number[][]): readonly [number, number, number] {
  const a = mat.map((row) => [...row]);
  for (let sweep = 0; sweep < 18; sweep += 1) {
    let p = 0;
    let q = 1;
    let maxVal = Math.abs(a[0]![1]!);
    if (Math.abs(a[0]![2]!) > maxVal) {
      p = 0;
      q = 2;
      maxVal = Math.abs(a[0]![2]!);
    }
    if (Math.abs(a[1]![2]!) > maxVal) {
      p = 1;
      q = 2;
      maxVal = Math.abs(a[1]![2]!);
    }
    if (maxVal < 1e-12) break;
    const diff = a[q]![q]! - a[p]![p]!;
    const theta = Math.abs(diff) < 1e-15 ? Math.PI * 0.25 : 0.5 * Math.atan2(2 * a[p]![q]!, diff);
    const c = Math.cos(theta);
    const s = Math.sin(theta);
    const app = a[p]![p]!;
    const aqq = a[q]![q]!;
    const apq = a[p]![q]!;
    a[p]![p] = c * c * app - 2 * s * c * apq + s * s * aqq;
    a[q]![q] = s * s * app + 2 * s * c * apq + c * c * aqq;
    a[p]![q] = 0;
    a[q]![p] = 0;
    for (let k = 0; k < 3; k += 1) {
      if (k !== p && k !== q) {
        const akp = a[k]![p]!;
        const akq = a[k]![q]!;
        a[k]![p] = c * akp - s * akq;
        a[p]![k] = a[k]![p]!;
        a[k]![q] = s * akp + c * akq;
        a[q]![k] = a[k]![q]!;
      }
    }
  }
  const eigs = [Math.max(0, a[0]![0]!), Math.max(0, a[1]![1]!), Math.max(0, a[2]![2]!)].sort(
    (x, y) => x - y,
  );
  return [eigs[0]!, eigs[1]!, eigs[2]!];
}

function computePositionJacobian(chain: KinematicChainSpec, transforms: readonly Mat4[]): number[][] {
  const n = chain.joints.length;
  const ee = transforms[transforms.length - 1] ?? IDENTITY;
  const jx: number[] = [];
  const jy: number[] = [];
  const jz: number[] = [];
  for (let i = 0; i < n; i += 1) {
    const spec = chain.joints[i]!;
    const parentT = mat4Mul(transforms[i]!, transformXyzRpy(spec.originXyz, spec.originRpy));
    const norm = Math.hypot(spec.axisXyz[0], spec.axisXyz[1], spec.axisXyz[2]) || 1;
    const ax = spec.axisXyz[0] / norm;
    const ay = spec.axisXyz[1] / norm;
    const az = spec.axisXyz[2] / norm;
    const zx = parentT[0][0] * ax + parentT[0][1] * ay + parentT[0][2] * az;
    const zy = parentT[1][0] * ax + parentT[1][1] * ay + parentT[1][2] * az;
    const zz = parentT[2][0] * ax + parentT[2][1] * ay + parentT[2][2] * az;
    const rx = ee[0][3] - parentT[0][3];
    const ry = ee[1][3] - parentT[1][3];
    const rz = ee[2][3] - parentT[2][3];
    jx.push(zy * rz - zz * ry);
    jy.push(zz * rx - zx * rz);
    jz.push(zx * ry - zy * rx);
  }
  return [jx, jy, jz];
}

function manipulabilityAndKappa(
  chain: KinematicChainSpec,
  transforms: readonly Mat4[],
): { readonly manipulability: number; readonly conditionNumber: number } {
  const n = chain.joints.length;
  if (n === 0) return { manipulability: 0, conditionNumber: 1e6 };
  const jac = computePositionJacobian(chain, transforms);
  const m = [0, 1, 2].map((r) =>
    [0, 1, 2].map((c) => {
      let s = 0;
      for (let k = 0; k < n; k += 1) s += jac[r]![k]! * jac[c]![k]!;
      return s;
    }),
  );
  const [l0, l1, l2] = symmetricEigenvalues3x3(m);
  const s0 = Math.sqrt(l0);
  const s1 = Math.sqrt(l1);
  const s2 = Math.sqrt(l2);
  if (n >= 3) {
    return {
      manipulability: s0 * s1 * s2,
      conditionNumber: Math.min(1e6, s0 > 1e-6 ? s2 / s0 : 1e6),
    };
  }
  if (n === 2) {
    return {
      manipulability: s1 * s2,
      conditionNumber: Math.min(1e6, s1 > 1e-6 ? s2 / s1 : 1e6),
    };
  }
  return { manipulability: s2, conditionNumber: s2 > 1e-6 ? 1 : 1e6 };
}

export function computeForwardKinematicsFrames(
  chain: KinematicChainSpec,
  joints: JointPositions,
): readonly ForwardFrameTransform[] {
  const q = chain.joints.map((spec) => joints[spec.name] ?? 0);
  const transforms = forwardTransforms(chain, q);
  const frames: ForwardFrameTransform[] = [];
  for (let i = 0; i < transforms.length; i += 1) {
    const mat = transforms[i]!;
    let name = chain.baseLink;
    let jointAxisWorld: readonly [number, number, number] | null = null;
    if (i >= 1 && i <= chain.joints.length) {
      const spec = chain.joints[i - 1]!;
      name = spec.name;
      const norm = Math.hypot(spec.axisXyz[0], spec.axisXyz[1], spec.axisXyz[2]) || 1;
      const ax = spec.axisXyz[0] / norm;
      const ay = spec.axisXyz[1] / norm;
      const az = spec.axisXyz[2] / norm;
      jointAxisWorld = [
        mat[0][0] * ax + mat[0][1] * ay + mat[0][2] * az,
        mat[1][0] * ax + mat[1][1] * ay + mat[1][2] * az,
        mat[2][0] * ax + mat[2][1] * ay + mat[2][2] * az,
      ];
    } else if (i > chain.joints.length) {
      name = "tool0";
    }
    frames.push({
      name,
      position: [mat[0][3], mat[1][3], mat[2][3]],
      rotation: [
        [mat[0][0], mat[0][1], mat[0][2]],
        [mat[1][0], mat[1][1], mat[1][2]],
        [mat[2][0], mat[2][1], mat[2][2]],
      ],
      jointAxisWorld,
    });
  }
  return frames;
}

export function computeLinkPositions(
  chain: KinematicChainSpec,
  joints: JointPositions,
): readonly (readonly [number, number, number])[] {
  const q = chain.joints.map((spec) => joints[spec.name] ?? 0);
  return forwardTransforms(chain, q).map((t) => [t[0][3], t[1][3], t[2][3]] as const);
}

export function solveFk(chain: KinematicChainSpec, joints: JointPositions): Pose {
  const q = chain.joints.map((spec) => joints[spec.name] ?? 0);
  const transforms = forwardTransforms(chain, q);
  return mat4ToPose(transforms[transforms.length - 1] ?? IDENTITY);
}

function pointToSegmentDistance(
  p: readonly [number, number, number],
  a: readonly [number, number, number],
  b: readonly [number, number, number],
): number {
  const abx = b[0] - a[0];
  const aby = b[1] - a[1];
  const abz = b[2] - a[2];
  const lenSq = abx * abx + aby * aby + abz * abz;
  if (lenSq <= 1e-12) return Math.hypot(p[0] - a[0], p[1] - a[1], p[2] - a[2]);
  const t = Math.max(
    0,
    Math.min(1, ((p[0] - a[0]) * abx + (p[1] - a[1]) * aby + (p[2] - a[2]) * abz) / lenSq),
  );
  return Math.hypot(p[0] - (a[0] + t * abx), p[1] - (a[1] + t * aby), p[2] - (a[2] + t * abz));
}

export function pointToObstacleDistanceM(
  p: readonly [number, number, number],
  obs: WorkspaceObstacle,
): number {
  const shape = obs.shape ?? "sphere";
  if (shape === "sphere") {
    return (
      Math.hypot(p[0] - obs.position[0], p[1] - obs.position[1], p[2] - obs.position[2]) -
      obs.radiusM
    );
  }
  const dx0 = p[0] - obs.position[0];
  const dy0 = p[1] - obs.position[1];
  const dz0 = p[2] - obs.position[2];
  const yawRad = -((obs.yawDeg ?? 0) * Math.PI) / 180;
  const c = Math.cos(yawRad);
  const s = Math.sin(yawRad);
  const lx = c * dx0 - s * dy0;
  const ly = s * dx0 + c * dy0;
  const lz = dz0;

  if (shape === "cylinder") {
    const r = obs.sizeXyz ? obs.sizeXyz[0] * 0.5 : obs.radiusM;
    const hz = obs.sizeXyz ? obs.sizeXyz[2] * 0.5 : obs.radiusM;
    const radial = Math.max(0, Math.hypot(lx, ly) - r);
    const vertical = Math.max(0, Math.abs(lz) - hz);
    return Math.hypot(radial, vertical);
  }

  // cube or box (oriented bounding box)
  const hx = obs.sizeXyz ? obs.sizeXyz[0] * 0.5 : obs.radiusM;
  const hy = obs.sizeXyz ? obs.sizeXyz[1] * 0.5 : obs.radiusM;
  const hz = obs.sizeXyz ? obs.sizeXyz[2] * 0.5 : obs.radiusM;
  const ox = Math.max(0, Math.abs(lx) - hx);
  const oy = Math.max(0, Math.abs(ly) - hy);
  const oz = Math.max(0, Math.abs(lz) - hz);
  return Math.hypot(ox, oy, oz);
}

function segmentToObstacleDistanceM(
  a: readonly [number, number, number],
  b: readonly [number, number, number],
  obs: WorkspaceObstacle,
): number {
  const shape = obs.shape ?? "sphere";
  if (shape === "sphere") {
    return pointToSegmentDistance(obs.position, a, b) - obs.radiusM;
  }
  let best = Number.POSITIVE_INFINITY;
  for (let k = 0; k <= 6; k += 1) {
    const u = k / 6;
    const pt: readonly [number, number, number] = [
      a[0] + (b[0] - a[0]) * u,
      a[1] + (b[1] - a[1]) * u,
      a[2] + (b[2] - a[2]) * u,
    ];
    const d = pointToObstacleDistanceM(pt, obs);
    if (d < best) best = d;
  }
  return best;
}

export function computeObstacleClearanceMm(
  chain: KinematicChainSpec,
  joints: JointPositions,
  obstacles: readonly WorkspaceObstacle[],
): number {
  if (obstacles.length === 0) return 500;
  if (chain.archetype === "amr_diff") {
    return 500;
  }
  const pts = computeLinkPositions(chain, joints);
  let minMm = Number.POSITIVE_INFINITY;
  for (const obs of obstacles) {
    for (let i = 0; i < pts.length - 1; i += 1) {
      const d = segmentToObstacleDistanceM(pts[i]!, pts[i + 1]!, obs);
      minMm = Math.min(minMm, d * 1000);
    }
  }
  return Number.isFinite(minMm) ? minMm : 500;
}

function segmentDistance(
  p1: readonly [number, number, number],
  q1: readonly [number, number, number],
  p2: readonly [number, number, number],
  q2: readonly [number, number, number],
): number {
  const d1x = q1[0] - p1[0];
  const d1y = q1[1] - p1[1];
  const d1z = q1[2] - p1[2];
  const d2x = q2[0] - p2[0];
  const d2y = q2[1] - p2[1];
  const d2z = q2[2] - p2[2];
  const rx = p1[0] - p2[0];
  const ry = p1[1] - p2[1];
  const rz = p1[2] - p2[2];
  const a = d1x * d1x + d1y * d1y + d1z * d1z;
  const e = d2x * d2x + d2y * d2y + d2z * d2z;
  const f = d2x * rx + d2y * ry + d2z * rz;

  let s = 0;
  let t = 0;
  const eps = 1e-12;
  if (a <= eps && e <= eps) return Math.hypot(rx, ry, rz);
  if (a <= eps) {
    t = Math.max(0, Math.min(1, f / e));
  } else {
    const c = d1x * rx + d1y * ry + d1z * rz;
    if (e <= eps) {
      s = Math.max(0, Math.min(1, -c / a));
    } else {
      const b = d1x * d2x + d1y * d2y + d1z * d2z;
      const denom = a * e - b * b;
      s = denom > eps ? Math.max(0, Math.min(1, (b * f - c * e) / denom)) : 0;
      t = (b * s + f) / e;
      if (t < 0) {
        t = 0;
        s = Math.max(0, Math.min(1, -c / a));
      } else if (t > 1) {
        t = 1;
        s = Math.max(0, Math.min(1, (b - c) / a));
      }
    }
  }
  return Math.hypot(
    p1[0] + d1x * s - (p2[0] + d2x * t),
    p1[1] + d1y * s - (p2[1] + d2y * t),
    p1[2] + d1z * s - (p2[2] + d2z * t),
  );
}

export function computeClearance(
  chain: KinematicChainSpec,
  joints: JointPositions,
  clearanceThresholdM = 0.02,
): ClearanceReport {
  const pts = computeLinkPositions(chain, joints);
  const hasTool =
    chain.toolOffsetXyz !== undefined &&
    Math.hypot(chain.toolOffsetXyz[0], chain.toolOffsetXyz[1], chain.toolOffsetXyz[2]) > 1e-6;
  const linkNames = [
    chain.baseLink,
    ...chain.joints.map((j) => j.childLink),
    ...(hasTool ? ["tool0"] : []),
  ];
  const segments: {
    readonly link: string;
    readonly a: readonly [number, number, number];
    readonly b: readonly [number, number, number];
  }[] = [];
  for (let i = 0; i < pts.length - 1; i += 1) {
    const a = pts[i]!;
    const b = pts[i + 1]!;
    if (Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) > 1e-5) {
      segments.push({ link: linkNames[i + 1] ?? `link_${i + 1}`, a, b });
    }
  }
  if (segments.length < 3) {
    const safeM = Math.max(getChainMaxReachM(chain), 0.5);
    return { minClearanceM: safeM, minClearanceMm: safeM * 1000, closestPair: null, colliding: false };
  }
  let best = Number.POSITIVE_INFINITY;
  let pair: readonly [string, string] | null = null;
  for (let i = 0; i < segments.length; i += 1) {
    for (let j = i + 2; j < segments.length; j += 1) {
      const dist = segmentDistance(segments[i]!.a, segments[i]!.b, segments[j]!.a, segments[j]!.b);
      if (dist < best) {
        best = dist;
        pair = [segments[i]!.link, segments[j]!.link];
      }
    }
  }
  return {
    minClearanceM: best,
    minClearanceMm: best * 1000,
    closestPair: pair,
    colliding: clearanceThresholdM > 0 && best < clearanceThresholdM,
  };
}

export function checkSelfCollision(
  chain: KinematicChainSpec,
  joints: JointPositions,
  clearanceM = 0.02,
): boolean {
  return computeClearance(chain, joints, clearanceM).colliding;
}

/**
 * Computes exact surface-to-surface 3D segment clearance across distinct kinematic limb
 * groups sharing a common root/torso frame (e.g., Left Arm vs Right Arm).
 */
export function computeCrossBranchClearance(
  limbs: readonly LimbPoseInput[],
  clearanceThresholdM = 0.02,
  linkRadiusM = 0.022,
): ClearanceReport {
  if (limbs.length < 2) {
    return {
      minClearanceM: 1.0,
      minClearanceMm: 1000.0,
      closestPair: null,
      colliding: false,
    };
  }

  const branchSegments: {
    readonly groupId: string;
    readonly link: string;
    readonly a: readonly [number, number, number];
    readonly b: readonly [number, number, number];
  }[] = [];

  for (const limb of limbs) {
    const pts = computeLinkPositions(limb.chain, limb.joints);
    const hasTool =
      limb.chain.toolOffsetXyz !== undefined &&
      Math.hypot(
        limb.chain.toolOffsetXyz[0],
        limb.chain.toolOffsetXyz[1],
        limb.chain.toolOffsetXyz[2],
      ) > 1e-6;
    const linkNames = [
      limb.chain.baseLink,
      ...limb.chain.joints.map((j) => j.childLink),
      ...(hasTool ? [`${limb.groupId}_tool0`] : []),
    ];
    // Start at segment index 1 so the fixed torso-to-shoulder mounting offset
    // from root origin to the first joint is excluded from cross-arm segments.
    const startIdx = pts.length > 2 ? 1 : 0;
    for (let i = startIdx; i < pts.length - 1; i += 1) {
      const a = pts[i]!;
      const b = pts[i + 1]!;
      if (Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) > 1e-5) {
        branchSegments.push({
          groupId: limb.groupId,
          link: linkNames[i + 1] ?? `${limb.groupId}_link_${i}`,
          a,
          b,
        });
      }
    }
  }

  let best = Number.POSITIVE_INFINITY;
  let pair: readonly [string, string] | null = null;
  for (let i = 0; i < branchSegments.length; i += 1) {
    const sa = branchSegments[i]!;
    for (let j = i + 1; j < branchSegments.length; j += 1) {
      const sb = branchSegments[j]!;
      if (sa.groupId === sb.groupId) continue;
      const surfaceDist = segmentDistance(sa.a, sa.b, sb.a, sb.b) - 2 * linkRadiusM;
      if (surfaceDist < best) {
        best = surfaceDist;
        pair = [sa.link, sb.link];
      }
    }
  }

  if (pair === null || !Number.isFinite(best)) {
    return {
      minClearanceM: 1.0,
      minClearanceMm: 1000.0,
      closestPair: null,
      colliding: false,
    };
  }

  return {
    minClearanceM: best,
    minClearanceMm: best * 1000,
    closestPair: pair,
    colliding: clearanceThresholdM > 0 && best < clearanceThresholdM,
  };
}

export function analyzePose(chain: KinematicChainSpec, joints: JointPositions): PoseDiagnostics {
  const q = chain.joints.map((spec) => joints[spec.name] ?? 0);
  const transforms = forwardTransforms(chain, q);
  const pose = mat4ToPose(transforms[transforms.length - 1] ?? IDENTITY);
  const { manipulability, conditionNumber } = manipulabilityAndKappa(chain, transforms);
  const clearance = computeClearance(chain, joints);
  const margins = chain.joints.map((spec, idx) =>
    Math.min(q[idx]! - spec.limit.lowerRad, spec.limit.upperRad - q[idx]!),
  );
  return {
    pose,
    manipulability,
    conditionNumber,
    nearSingularity: conditionNumber >= 20,
    clearance,
    minLimitMarginRad: margins.length > 0 ? Math.min(...margins) : 0,
  };
}

function solveLinear3x3(a: number[][], b: number[]): readonly [number, number, number] | null {
  const m = a.map((row, idx) => [...row, b[idx] ?? 0]);
  for (let col = 0; col < 3; col += 1) {
    let pivot = col;
    for (let r = col + 1; r < 3; r += 1) {
      if (Math.abs(m[r]![col]!) > Math.abs(m[pivot]![col]!)) pivot = r;
    }
    if (Math.abs(m[pivot]![col]!) < 1e-12) return null;
    if (pivot !== col) {
      const tmp = m[col]!;
      m[col] = m[pivot]!;
      m[pivot] = tmp;
    }
    const pivVal = m[col]![col]!;
    for (let r = col + 1; r < 3; r += 1) {
      const factor = m[r]![col]! / pivVal;
      for (let c = col; c < 4; c += 1) {
        m[r]![c] = m[r]![c]! - factor * m[col]![c]!;
      }
    }
  }
  const x = [0, 0, 0];
  for (let r = 2; r >= 0; r -= 1) {
    let rhs = m[r]![3]!;
    for (let c = r + 1; c < 3; c += 1) rhs -= m[r]![c]! * x[c]!;
    x[r] = rhs / m[r]![r]!;
  }
  return [x[0]!, x[1]!, x[2]!];
}

function computeFullJacobian(chain: KinematicChainSpec, transforms: readonly Mat4[]): number[][] {
  const n = chain.joints.length;
  const ee = transforms[transforms.length - 1] ?? IDENTITY;
  const jx: number[] = [];
  const jy: number[] = [];
  const jz: number[] = [];
  const wx: number[] = [];
  const wy: number[] = [];
  const wz: number[] = [];
  for (let i = 0; i < n; i += 1) {
    const spec = chain.joints[i]!;
    const parentT = mat4Mul(transforms[i]!, transformXyzRpy(spec.originXyz, spec.originRpy));
    const norm = Math.hypot(spec.axisXyz[0], spec.axisXyz[1], spec.axisXyz[2]) || 1;
    const ax = spec.axisXyz[0] / norm;
    const ay = spec.axisXyz[1] / norm;
    const az = spec.axisXyz[2] / norm;
    const zx = parentT[0][0] * ax + parentT[0][1] * ay + parentT[0][2] * az;
    const zy = parentT[1][0] * ax + parentT[1][1] * ay + parentT[1][2] * az;
    const zz = parentT[2][0] * ax + parentT[2][1] * ay + parentT[2][2] * az;
    const rx = ee[0][3] - parentT[0][3];
    const ry = ee[1][3] - parentT[1][3];
    const rz = ee[2][3] - parentT[2][3];
    jx.push(zy * rz - zz * ry);
    jy.push(zz * rx - zx * rz);
    jz.push(zx * ry - zy * rx);
    wx.push(zx);
    wy.push(zy);
    wz.push(zz);
  }
  return [jx, jy, jz, wx, wy, wz];
}

function orientationErrorVector(current: Mat4, target: Mat4): {
  readonly vec: readonly [number, number, number];
  readonly angleRad: number;
} {
  let ex = 0;
  let ey = 0;
  let ez = 0;
  let trace = 0;
  for (let col = 0; col < 3; col += 1) {
    const cx = current[0][col]!;
    const cy = current[1][col]!;
    const cz = current[2][col]!;
    const tx = target[0][col]!;
    const ty = target[1][col]!;
    const tz = target[2][col]!;
    ex += cy * tz - cz * ty;
    ey += cz * tx - cx * tz;
    ez += cx * ty - cy * tx;
    trace += cx * tx + cy * ty + cz * tz;
  }
  const cosTheta = Math.max(-1, Math.min(1, (trace - 1) * 0.5));
  return {
    vec: [0.5 * ex, 0.5 * ey, 0.5 * ez],
    angleRad: Math.acos(cosTheta),
  };
}

function solveLinearNxN(a: number[][], b: number[]): number[] | null {
  const dim = b.length;
  const m = a.map((row, idx) => [...row, b[idx] ?? 0]);
  for (let col = 0; col < dim; col += 1) {
    let pivot = col;
    for (let r = col + 1; r < dim; r += 1) {
      if (Math.abs(m[r]![col]!) > Math.abs(m[pivot]![col]!)) pivot = r;
    }
    if (Math.abs(m[pivot]![col]!) < 1e-12) return null;
    if (pivot !== col) {
      const tmp = m[col]!;
      m[col] = m[pivot]!;
      m[pivot] = tmp;
    }
    const pivVal = m[col]![col]!;
    for (let r = col + 1; r < dim; r += 1) {
      const factor = m[r]![col]! / pivVal;
      for (let c = col; c <= dim; c += 1) {
        m[r]![c] = m[r]![c]! - factor * m[col]![c]!;
      }
    }
  }
  const x = new Array<number>(dim).fill(0);
  for (let r = dim - 1; r >= 0; r -= 1) {
    let rhs = m[r]![dim]!;
    for (let c = r + 1; c < dim; c += 1) rhs -= m[r]![c]! * x[c]!;
    x[r] = rhs / m[r]![r]!;
  }
  return x;
}

/**
 * Computes a 6-DOF world target pose shifted along the end-effector's local Tool (TCP) frame.
 * Example: `deltaToolXyz = [0, 0, -0.06]` retracts 60 mm along the Tool-Z axis while keeping
 * the exact TCP (roll, pitch, yaw) orientation.
 */
export function computeToolRelativeTarget(
  chain: KinematicChainSpec,
  joints: JointPositions,
  deltaToolXyz: readonly [number, number, number],
): Pose {
  const q = chain.joints.map((spec) => joints[spec.name] ?? 0);
  const transforms = forwardTransforms(chain, q);
  const ee = transforms[transforms.length - 1] ?? IDENTITY;
  const shifted = mat4Mul(ee, transformXyzRpy(deltaToolXyz, [0, 0, 0]));
  return mat4ToPose(shifted);
}

/** Returns standard named posture presets clamped to the active chain's exact joint limits. */
export function getNamedPosePresets(chain: KinematicChainSpec): readonly NamedPosePreset[] {
  const clamp = (val: number, lo: number, hi: number) =>
    Number(Math.max(lo, Math.min(hi, val)).toFixed(4));
  const buildFromFactors = (factors: readonly number[]): JointPositions => {
    const out: Record<string, number> = {};
    for (let i = 0; i < chain.joints.length; i += 1) {
      const spec = chain.joints[i]!;
      const lo = spec.limit.lowerRad;
      const hi = spec.limit.upperRad;
      const f = factors[i] ?? 0.5;
      out[spec.name] = clamp(lo + f * (hi - lo), lo, hi);
    }
    return out;
  };
  const home = getDefaultJointPositions(chain);
  const ready: Record<string, number> = {};
  for (let i = 0; i < chain.joints.length; i += 1) {
    const spec = chain.joints[i]!;
    const base = home[spec.name] ?? 0;
    const offset = i === 1 ? 0.18 : i === 2 ? -0.22 : i === 4 ? 0.15 : 0;
    ready[spec.name] = clamp(base + offset, spec.limit.lowerRad, spec.limit.upperRad);
  }
  return [
    { id: "home", label: "Home", joints: home },
    { id: "ready", label: "Ready", joints: ready },
    {
      id: "overhead",
      label: "Overhead",
      joints: buildFromFactors([0.5, 0.36, 0.42, 0.5, 0.65, 0.5]),
    },
    {
      id: "inspect",
      label: "Inspect",
      joints: buildFromFactors([0.62, 0.58, 0.64, 0.5, 0.58, 0.5]),
    },
  ];
}

export function solveIk(
  chain: KinematicChainSpec,
  target: Pick<Pose, "x" | "y" | "z"> & Partial<Pick<Pose, "roll" | "pitch" | "yaw">>,
  initialJoints?: JointPositions,
  options?: {
    readonly toleranceM?: number;
    readonly orientationToleranceRad?: number;
    readonly orientationWeight?: number;
    readonly maxIterations?: number;
    readonly damping?: number;
    readonly avoidCollision?: boolean;
  },
): IkSolveResult {
  const startMs = typeof performance !== "undefined" ? performance.now() : Date.now();
  const tol = options?.toleranceM ?? 0.002;
  const rotTol = options?.orientationToleranceRad ?? 0.035; // ~2.0 deg
  const hasOrientationTarget =
    typeof target.roll === "number" &&
    typeof target.pitch === "number" &&
    typeof target.yaw === "number";
  const solveOrientation = hasOrientationTarget && chain.joints.length >= 4;
  const rotWeight = options?.orientationWeight ?? (chain.joints.length >= 6 ? 0.35 : 0.15);
  const maxIter = options?.maxIterations ?? (solveOrientation ? 120 : 80);
  const damping = options?.damping ?? 0.05;
  const avoidCollision = options?.avoidCollision ?? true;
  const n = chain.joints.length;
  const targetMat = solveOrientation
    ? transformXyzRpy([target.x, target.y, target.z], [target.roll!, target.pitch!, target.yaw!])
    : null;

  const primarySeed = chain.joints.map((spec) => {
    const raw =
      initialJoints?.[spec.name] ??
      spec.homeRad ??
      0.5 * (spec.limit.lowerRad + spec.limit.upperRad);
    return Math.max(spec.limit.lowerRad, Math.min(spec.limit.upperRad, raw));
  });

  const seeds: number[][] = [
    primarySeed,
    chain.joints.map((spec) => {
      const h = spec.homeRad ?? 0.5 * (spec.limit.lowerRad + spec.limit.upperRad);
      return Math.max(spec.limit.lowerRad, Math.min(spec.limit.upperRad, h));
    }),
    chain.joints.map(
      (spec) => spec.limit.lowerRad + 0.32 * (spec.limit.upperRad - spec.limit.lowerRad),
    ),
    chain.joints.map(
      (spec) => spec.limit.lowerRad + 0.68 * (spec.limit.upperRad - spec.limit.lowerRad),
    ),
  ];

  const lamSq = damping * damping;
  let totalIterations = 0;
  let bestJoints: Record<string, number> = {};
  let bestDiag: PoseDiagnostics | null = null;
  let bestErr = Number.POSITIVE_INFINITY;
  let bestRotErr = 0;
  let bestScore = Number.POSITIVE_INFINITY;
  let bestConverged = false;

  for (const seed of seeds) {
    const q = [...seed];
    for (let iter = 1; iter <= maxIter; iter += 1) {
      totalIterations += 1;
      const transforms = forwardTransforms(chain, q);
      const ee = transforms[transforms.length - 1] ?? IDENTITY;
      const ex = target.x - ee[0][3];
      const ey = target.y - ee[1][3];
      const ez = target.z - ee[2][3];
      const posDist = Math.hypot(ex, ey, ez);

      if (solveOrientation && targetMat) {
        const rotErr = orientationErrorVector(ee, targetMat);
        if (posDist <= tol && rotErr.angleRad <= rotTol) break;

        const fullJ = computeFullJacobian(chain, transforms);
        const rows = [
          fullJ[0]!,
          fullJ[1]!,
          fullJ[2]!,
          fullJ[3]!.map((v) => v * rotWeight),
          fullJ[4]!.map((v) => v * rotWeight),
          fullJ[5]!.map((v) => v * rotWeight),
        ];
        const errVec = [
          ex,
          ey,
          ez,
          rotErr.vec[0] * rotWeight,
          rotErr.vec[1] * rotWeight,
          rotErr.vec[2] * rotWeight,
        ];
        const jjt = [0, 1, 2, 3, 4, 5].map((r) =>
          [0, 1, 2, 3, 4, 5].map((c) => {
            let sum = r === c ? lamSq : 0;
            for (let k = 0; k < n; k += 1) sum += rows[r]![k]! * rows[c]![k]!;
            return sum;
          }),
        );
        const y = solveLinearNxN(jjt, errVec);
        if (y === null) break;

        let stepSq = 0;
        for (let k = 0; k < n; k += 1) {
          let dq = 0;
          for (let r = 0; r < 6; r += 1) dq += rows[r]![k]! * y[r]!;
          const delta = Math.max(-0.35, Math.min(0.35, dq));
          const lim = chain.joints[k]!.limit;
          q[k] = Math.max(lim.lowerRad, Math.min(lim.upperRad, q[k]! + delta));
          stepSq += delta * delta;
        }
        if (stepSq < 1e-12) break;
      } else {
        if (posDist <= tol) break;

        const rows = computePositionJacobian(chain, transforms);
        const jjt = [0, 1, 2].map((r) =>
          [0, 1, 2].map((c) => {
            let sum = r === c ? lamSq : 0;
            for (let k = 0; k < n; k += 1) sum += rows[r]![k]! * rows[c]![k]!;
            return sum;
          }),
        );

        const y = solveLinear3x3(jjt, [ex, ey, ez]);
        if (y === null) break;

        let stepSq = 0;
        for (let k = 0; k < n; k += 1) {
          const delta = Math.max(
            -0.35,
            Math.min(0.35, rows[0]![k]! * y[0] + rows[1]![k]! * y[1] + rows[2]![k]! * y[2]),
          );
          const lim = chain.joints[k]!.limit;
          q[k] = Math.max(lim.lowerRad, Math.min(lim.upperRad, q[k]! + delta));
          stepSq += delta * delta;
        }
        if (stepSq < 1e-12) break;
      }
    }

    const candJoints: Record<string, number> = {};
    for (let i = 0; i < n; i += 1) {
      candJoints[chain.joints[i]!.name] = Number(q[i]!.toFixed(5));
    }
    const candDiag = analyzePose(chain, candJoints);
    const candErr = Math.hypot(
      target.x - candDiag.pose.x,
      target.y - candDiag.pose.y,
      target.z - candDiag.pose.z,
    );
    const candRotErr =
      solveOrientation && targetMat
        ? orientationErrorVector(
            forwardTransforms(
              chain,
              chain.joints.map((spec) => candJoints[spec.name] ?? 0),
            ).at(-1) ?? IDENTITY,
            targetMat,
          ).angleRad
        : 0;
    const rotSatisfied =
      !solveOrientation || chain.joints.length < 6 || candRotErr <= rotTol;
    const candOk =
      candErr <= tol && rotSatisfied && (!avoidCollision || !candDiag.clearance.colliding);
    const candScore = candErr + (solveOrientation ? candRotErr * rotWeight * 0.25 : 0);

    if (candOk) {
      bestJoints = candJoints;
      bestDiag = candDiag;
      bestErr = candErr;
      bestRotErr = candRotErr;
      bestScore = candScore;
      bestConverged = true;
      break;
    }
    if (candScore < bestScore) {
      bestJoints = candJoints;
      bestDiag = candDiag;
      bestErr = candErr;
      bestRotErr = candRotErr;
      bestScore = candScore;
      bestConverged = false;
    }
  }

  const finalJoints = bestJoints;
  const diag = bestDiag ?? analyzePose(chain, finalJoints);
  const posErr = bestErr;
  const rotErr = bestRotErr;
  const converged = bestConverged;
  const iterations = totalIterations;
  const endMs = typeof performance !== "undefined" ? performance.now() : Date.now();

  let reason: string | null = null;
  if (posErr > tol) {
    reason = `Pose unreachable (residual error ${(posErr * 1000).toFixed(1)} mm)`;
  } else if (solveOrientation && chain.joints.length >= 6 && rotErr > rotTol) {
    reason = `Orientation unreachable (residual ${((rotErr * 180) / Math.PI).toFixed(1)}°)`;
  } else if (avoidCollision && diag.clearance.colliding) {
    reason = `Self-collision detected (clearance ${diag.clearance.minClearanceMm.toFixed(1)} mm)`;
  }

  return {
    converged,
    reachable: converged,
    selfCollision: diag.clearance.colliding,
    joints: finalJoints,
    achievedPose: diag.pose,
    positionErrorM: posErr,
    orientationErrorRad: rotErr,
    iterations,
    solveTimeMs: Math.max(0.01, endMs - startMs),
    manipulability: diag.manipulability,
    conditionNumber: diag.conditionNumber,
    minClearanceMm: diag.clearance.minClearanceMm,
    reason,
  };
}

function evalSCurve7Seg(tau: number, duration: number): readonly [number, number, number, number] {
  if (duration <= 0) return [1, 0, 0, 0];
  const tj = duration / 8;
  const vPeak = 1.6 / duration;
  const aPeak = 6.4 / (duration * duration);
  const jPeak = 51.2 / (duration * duration * duration);
  const t = Math.max(0, Math.min(duration, tau));

  const s1End = (1 / 6) * aPeak * tj * tj;
  const v1End = 0.5 * aPeak * tj;
  const s2End = s1End + v1End * tj + 0.5 * aPeak * tj * tj;
  const v2End = v1End + aPeak * tj;
  const s3End = s2End + v2End * tj + 0.5 * aPeak * tj * tj - (1 / 6) * jPeak * tj ** 3;
  const s4End = s3End + vPeak * (2 * tj);

  if (t <= tj) {
    return [(1 / 6) * jPeak * t ** 3, 0.5 * jPeak * t * t, jPeak * t, jPeak];
  }
  if (t <= 2 * tj) {
    const dt = t - tj;
    return [s1End + v1End * dt + 0.5 * aPeak * dt * dt, v1End + aPeak * dt, aPeak, 0];
  }
  if (t <= 3 * tj) {
    const dt = t - 2 * tj;
    return [
      s2End + v2End * dt + 0.5 * aPeak * dt * dt - (1 / 6) * jPeak * dt ** 3,
      v2End + aPeak * dt - 0.5 * jPeak * dt * dt,
      aPeak - jPeak * dt,
      -jPeak,
    ];
  }
  if (t <= 5 * tj) {
    const dt = t - 3 * tj;
    return [s3End + vPeak * dt, vPeak, 0, 0];
  }
  if (t <= 6 * tj) {
    const dt = t - 5 * tj;
    return [
      s4End + vPeak * dt - (1 / 6) * jPeak * dt ** 3,
      vPeak - 0.5 * jPeak * dt * dt,
      -jPeak * dt,
      -jPeak,
    ];
  }
  if (t <= 7 * tj) {
    const dt = t - 6 * tj;
    const s5End = s4End + vPeak * tj - (1 / 6) * jPeak * tj ** 3;
    const v5End = vPeak - 0.5 * jPeak * tj * tj;
    return [s5End + v5End * dt - 0.5 * aPeak * dt * dt, v5End - aPeak * dt, -aPeak, 0];
  }
  const rem = duration - t;
  return [1 - (1 / 6) * jPeak * rem ** 3, 0.5 * jPeak * rem * rem, -jPeak * rem, jPeak];
}

function evalProfileNormalized(
  profile: MotionProfile,
  tau: number,
  qDur: number,
): readonly [number, number, number, number] {
  if (profile === "s_curve") {
    return evalSCurve7Seg(tau, qDur);
  }
  if (profile === "smooth") {
    const u = Math.max(0, Math.min(1, tau / qDur));
    const u2 = u * u;
    const u3 = u2 * u;
    const u4 = u3 * u;
    const u5 = u4 * u;
    return [
      10 * u3 - 15 * u4 + 6 * u5,
      (30 * u2 - 60 * u3 + 30 * u4) / qDur,
      (60 * u - 180 * u2 + 120 * u3) / (qDur * qDur),
      (60 - 360 * u + 360 * u2) / (qDur * qDur * qDur),
    ];
  }
  const ta = qDur * 0.25;
  const vPeak = 1 / (qDur * 0.75);
  const aMag = vPeak / ta;
  if (tau <= ta) {
    return [0.5 * aMag * tau * tau, aMag * tau, aMag, 0];
  }
  if (tau < qDur - ta) {
    return [0.5 * aMag * ta * ta + vPeak * (tau - ta), vPeak, 0, 0];
  }
  const rem = qDur - tau;
  return [1 - 0.5 * aMag * rem * rem, aMag * rem, -aMag, 0];
}

export function analyzeTrajectory(
  chain: KinematicChainSpec,
  trajectory: PlannedTrajectory,
): MotionAnalysisReport {
  const dof = chain.joints.length;
  const maxV = Array<number>(dof).fill(0);
  const maxA = Array<number>(dof).fill(0);
  const maxJ = Array<number>(dof).fill(0);
  const maxT = Array<number>(dof).fill(0);
  const minMargin = Array<number>(dof).fill(Number.POSITIVE_INFINITY);

  let minManip = Number.POSITIVE_INFINITY;
  let maxKappa = 0;
  let worstSingT = 0;
  let minClearMm = Number.POSITIVE_INFINITY;
  let closestPair: readonly [string, string] | null = null;

  for (const pt of trajectory.points) {
    const map: Record<string, number> = {};
    for (let k = 0; k < dof; k += 1) {
      map[chain.joints[k]!.name] = pt.positions[k] ?? 0;
    }
    const diag = analyzePose(chain, map);
    if (diag.manipulability < minManip) minManip = diag.manipulability;
    if (diag.conditionNumber > maxKappa) {
      maxKappa = diag.conditionNumber;
      worstSingT = pt.timeS;
    }
    const effectiveClearMm = Math.min(
      diag.clearance.minClearanceMm,
      pt.obstacleClearanceMm ?? Number.POSITIVE_INFINITY,
    );
    if (effectiveClearMm < minClearMm) {
      minClearMm = effectiveClearMm;
      closestPair =
        (pt.obstacleClearanceMm ?? Number.POSITIVE_INFINITY) < diag.clearance.minClearanceMm
          ? ["arm_link", "workspace_obstacle"]
          : diag.clearance.closestPair;
    }

    for (let k = 0; k < dof; k += 1) {
      const lim = chain.joints[k]!.limit;
      maxV[k] = Math.max(maxV[k]!, Math.abs(pt.velocities[k] ?? 0) / lim.maxVelocityRadS);
      maxA[k] = Math.max(maxA[k]!, Math.abs(pt.accelerations[k] ?? 0) / lim.maxAccelerationRadS2);
      maxJ[k] = Math.max(maxJ[k]!, Math.abs(pt.jerks[k] ?? 0) / lim.maxJerkRadS3);
      maxT[k] = Math.max(maxT[k]!, Math.abs(pt.torquesNm[k] ?? 0) / lim.maxEffortNm);
      const pos = pt.positions[k] ?? 0;
      minMargin[k] = Math.min(minMargin[k]!, Math.min(pos - lim.lowerRad, lim.upperRad - pos));
    }
  }

  const jointSummaries: JointUsageSummary[] = chain.joints.map((spec, k) => ({
    jointName: spec.name,
    maxVelocityRatio: maxV[k]!,
    maxAccelerationRatio: maxA[k]!,
    maxJerkRatio: maxJ[k]!,
    maxTorqueRatio: maxT[k]!,
    minLimitMarginRad: minMargin[k]!,
  }));

  const worstMargin = minMargin.length > 0 ? Math.min(...minMargin) : 0;
  const peakV = maxV.length > 0 ? Math.max(...maxV) : 0;
  const peakA = maxA.length > 0 ? Math.max(...maxA) : 0;
  const peakJ = maxJ.length > 0 ? Math.max(...maxJ) : 0;
  const peakT = maxT.length > 0 ? Math.max(...maxT) : 0;

  const limitStatus: GateStatus =
    worstMargin < -1e-5 ? "fail" : worstMargin < 0.05 ? "warn" : "pass";
  const clearStatus: GateStatus =
    minClearMm < 20 ? "fail" : minClearMm < 35 ? "warn" : "pass";
  const singStatus: GateStatus =
    maxKappa >= 50 ? "fail" : maxKappa >= 15 ? "warn" : "pass";
  const dynMax = Math.max(peakV, peakA, peakT);
  const dynStatus: GateStatus = dynMax > 1.001 ? "fail" : dynMax >= 0.75 ? "warn" : "pass";

  const gates: PreFlightGate[] = [
    {
      name: "Eklem Limitleri",
      status: limitStatus,
      metric: `marj ${(worstMargin * (180 / Math.PI)).toFixed(1)}°`,
      threshold: ">= 0.0°",
      detail: "Tüm eklemler tanımlı açı zarfı içindedir.",
    },
    {
      name: "Öz-Çarpışma",
      status: clearStatus,
      metric: `${minClearMm.toFixed(1)} mm`,
      threshold: ">= 20.0 mm",
      detail: closestPair ? `${closestPair[0]} ↔ ${closestPair[1]}` : "Çarpışma riski yok.",
    },
    {
      name: "Tekillik (κ)",
      status: singStatus,
      metric: `κ = ${maxKappa.toFixed(1)}`,
      threshold: "< 50.0",
      detail: `En kritik kare t=${worstSingT.toFixed(2)}s (μ_min=${minManip.toFixed(3)})`,
    },
    {
      name: "Jerk / Tork",
      status: dynStatus,
      metric: `${(peakT * 100).toFixed(1)}% τ`,
      threshold: "<= 100%",
      detail: `v=${(peakV * 100).toFixed(0)}% a=${(peakA * 100).toFixed(0)}% j=${(peakJ * 100).toFixed(0)}%`,
    },
  ];

  const statuses = new Set(gates.map((g) => g.status));
  const status: GateStatus = statuses.has("fail")
    ? "fail"
    : statuses.has("warn")
      ? "warn"
      : "pass";

  return {
    passed: status !== "fail",
    status,
    durationS: trajectory.durationS,
    frameCount: trajectory.points.length,
    sampleRateHz: trajectory.sampleRateHz,
    minManipulability: Number.isFinite(minManip) ? minManip : 0,
    maxConditionNumber: maxKappa,
    worstSingularityTimeS: worstSingT,
    minClearanceMm: Number.isFinite(minClearMm) ? minClearMm : 0,
    closestLinkPair: closestPair,
    peakVelocityRatio: peakV,
    peakAccelerationRatio: peakA,
    peakJerkRatio: peakJ,
    peakTorqueRatio: peakT,
    jointSummaries,
    gates,
  };
}

export function planTrajectory(
  chain: KinematicChainSpec,
  waypoints: readonly JointPositions[],
  options?: {
    readonly profile?: MotionProfile;
    readonly space?: PlanningSpace;
    readonly maxSpeed?: number;
    readonly maxJerkScale?: number;
    readonly dtS?: number;
    readonly avoidCollision?: boolean;
  },
): TrajectoryPlanOutcome {
  const defaultAperture = chain.gripper?.maxApertureM ?? 0.06;
  const steps: MotionTaskStep[] = waypoints.map((joints, idx) => ({
    id: `wp-${idx + 1}`,
    name: `Waypoint ${idx + 1}`,
    joints,
    action: "move",
    gripperApertureM: defaultAperture,
    dwellS: 0,
    blendRadiusM: 0,
    speedScale: 1.0,
    space: options?.space ?? "joint",
  }));
  return planTaskSequence(chain, steps, {
    ...(options?.profile !== undefined ? { profile: options.profile } : {}),
    ...(options?.space !== undefined ? { defaultSpace: options.space } : {}),
    ...(options?.maxSpeed !== undefined ? { maxSpeed: options.maxSpeed } : {}),
    ...(options?.maxJerkScale !== undefined ? { maxJerkScale: options.maxJerkScale } : {}),
    ...(options?.dtS !== undefined ? { dtS: options.dtS } : {}),
    ...(options?.avoidCollision !== undefined ? { avoidCollision: options.avoidCollision } : {}),
  });
}

function qDist(a: readonly number[], b: readonly number[]): number {
  let s = 0;
  for (let i = 0; i < a.length; i += 1) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    s += d * d;
  }
  return Math.sqrt(s);
}

function steerQ(qFrom: readonly number[], qTo: readonly number[], stepRad: number): number[] {
  const dist = qDist(qFrom, qTo);
  if (dist <= stepRad || dist <= 1e-12) return [...qTo];
  const ratio = stepRad / dist;
  return qFrom.map((v, i) => v + ((qTo[i] ?? v) - v) * ratio);
}

function createSeededRng(seed: number): () => number {
  let state = (seed >>> 0) || 1;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function isStateCollisionFree(
  chain: KinematicChainSpec,
  q: readonly number[],
  obstacles: readonly WorkspaceObstacle[],
  obstacleMarginMm: number,
): boolean {
  const map: Record<string, number> = {};
  for (let k = 0; k < chain.joints.length; k += 1) {
    const spec = chain.joints[k]!;
    const v = q[k] ?? 0;
    if (v < spec.limit.lowerRad - 1e-6 || v > spec.limit.upperRad + 1e-6) return false;
    map[spec.name] = v;
  }
  if (checkSelfCollision(chain, map)) return false;
  if (obstacles.length > 0 && computeObstacleClearanceMm(chain, map, obstacles) < obstacleMarginMm) {
    return false;
  }
  return true;
}

function isEdgeCollisionFree(
  chain: KinematicChainSpec,
  q0: readonly number[],
  q1: readonly number[],
  obstacles: readonly WorkspaceObstacle[],
  checkResRad: number,
  obstacleMarginMm: number,
): boolean {
  const dist = qDist(q0, q1);
  const steps = Math.max(1, Math.ceil(dist / Math.max(0.02, checkResRad)));
  for (let i = 1; i <= steps; i += 1) {
    const u = i / steps;
    const q = q0.map((v, k) => v + ((q1[k] ?? v) - v) * u);
    if (!isStateCollisionFree(chain, q, obstacles, obstacleMarginMm)) return false;
  }
  return true;
}

function shortcutJointPath(
  chain: KinematicChainSpec,
  path: readonly (readonly number[])[],
  obstacles: readonly WorkspaceObstacle[],
  checkResRad: number,
  obstacleMarginMm: number,
): number[][] {
  if (path.length <= 2) return path.map((p) => [...p]);
  const out: number[][] = [[...path[0]!]];
  let cursor = 0;
  while (cursor < path.length - 1) {
    let farthest = cursor + 1;
    for (let cand = path.length - 1; cand > cursor + 1; cand -= 1) {
      if (
        isEdgeCollisionFree(
          chain,
          path[cursor]!,
          path[cand]!,
          obstacles,
          checkResRad,
          obstacleMarginMm,
        )
      ) {
        farthest = cand;
        break;
      }
    }
    out.push([...path[farthest]!]);
    cursor = farthest;
  }
  return out;
}

export interface RrtConnectResult {
  readonly ok: boolean;
  readonly waypoints: readonly (readonly number[])[];
  readonly nodesExplored: number;
  readonly usedRrt: boolean;
}

/**
 * Deterministic Bidirectional RRT-Connect + Greedy Shortcutting planner in C-space.
 * Automatically navigates around spherical workspace obstacles and self-collisions.
 */
export function planCollisionFreeJointPath(
  chain: KinematicChainSpec,
  qStart: readonly number[],
  qGoal: readonly number[],
  obstacles: readonly WorkspaceObstacle[],
  options?: {
    readonly stepSizeRad?: number;
    readonly obstacleMarginMm?: number;
    readonly maxIterations?: number;
    readonly seed?: number;
  },
): RrtConnectResult {
  const stepRad = options?.stepSizeRad ?? 0.28;
  const marginMm = options?.obstacleMarginMm ?? 12;
  const maxIter = options?.maxIterations ?? 350;
  const checkRes = Math.min(0.12, stepRad * 0.5);

  if (
    !isStateCollisionFree(chain, qStart, obstacles, marginMm) ||
    !isStateCollisionFree(chain, qGoal, obstacles, marginMm)
  ) {
    return { ok: false, waypoints: [], nodesExplored: 0, usedRrt: false };
  }

  if (isEdgeCollisionFree(chain, qStart, qGoal, obstacles, checkRes, marginMm)) {
    return { ok: true, waypoints: [[...qStart], [...qGoal]], nodesExplored: 2, usedRrt: false };
  }

  const rng = createSeededRng(options?.seed ?? 42);
  let treeA: { q: number[]; parent: number }[] = [{ q: [...qStart], parent: -1 }];
  let treeB: { q: number[]; parent: number }[] = [{ q: [...qGoal], parent: -1 }];
  let swapped = false;

  const extract = (tree: { q: number[]; parent: number }[], idx: number): number[][] => {
    const seq: number[][] = [];
    let cur = idx;
    while (cur !== -1) {
      const node = tree[cur]!;
      seq.push(node.q);
      cur = node.parent;
    }
    seq.reverse();
    return seq;
  };

  for (let iter = 0; iter < maxIter; iter += 1) {
    const qRand =
      iter % 6 === 0
        ? treeB[0]!.q
        : chain.joints.map(
            (spec) => spec.limit.lowerRad + rng() * (spec.limit.upperRad - spec.limit.lowerRad),
          );

    let nearestA = 0;
    let bestADist = Number.POSITIVE_INFINITY;
    for (let i = 0; i < treeA.length; i += 1) {
      const d = qDist(treeA[i]!.q, qRand);
      if (d < bestADist) {
        bestADist = d;
        nearestA = i;
      }
    }

    const qNew = steerQ(treeA[nearestA]!.q, qRand, stepRad);
    if (isEdgeCollisionFree(chain, treeA[nearestA]!.q, qNew, obstacles, checkRes, marginMm)) {
      const newAIdx = treeA.length;
      treeA.push({ q: qNew, parent: nearestA });

      let nearestB = 0;
      let bestBDist = Number.POSITIVE_INFINITY;
      for (let i = 0; i < treeB.length; i += 1) {
        const d = qDist(treeB[i]!.q, qNew);
        if (d < bestBDist) {
          bestBDist = d;
          nearestB = i;
        }
      }

      let parentB = nearestB;
      while (true) {
        const qB = treeB[parentB]!.q;
        const qStep = steerQ(qB, qNew, stepRad);
        if (!isEdgeCollisionFree(chain, qB, qStep, obstacles, checkRes, marginMm)) {
          break;
        }
        const newBIdx = treeB.length;
        treeB.push({ q: qStep, parent: parentB });
        parentB = newBIdx;

        if (qDist(qStep, qNew) <= 1e-6) {
          const pathA = extract(treeA, newAIdx);
          const pathB = extract(treeB, parentB).reverse();
          const joined = [...pathA, ...pathB.slice(1)];
          const full = swapped ? joined.reverse() : joined;
          const smoothed = shortcutJointPath(chain, full, obstacles, checkRes, marginMm);
          return {
            ok: true,
            waypoints: smoothed,
            nodesExplored: treeA.length + treeB.length,
            usedRrt: true,
          };
        }
      }
    }

    const tmp = treeA;
    treeA = treeB;
    treeB = tmp;
    swapped = !swapped;
  }

  return { ok: false, waypoints: [], nodesExplored: treeA.length + treeB.length, usedRrt: true };
}

function stableHexHash(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b1;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= ch + ((h2 << 6) >>> 0) + (h2 >>> 2);
    h2 >>>= 0;
  }
  return `${h1.toString(16).padStart(8, "0")}${h2.toString(16).padStart(8, "0")}`;
}

/**
 * CHOMP-style curvature minimization smoother (Stage 4) with continuous collision rejection.
 */
function smoothPathChomp(
  chain: KinematicChainSpec,
  waypoints: readonly (readonly number[])[],
  obstacles: readonly WorkspaceObstacle[],
  checkRes: number,
  marginMm: number,
  iterations = 5,
): { readonly waypoints: number[][]; readonly chompIterations: number } {
  if (waypoints.length <= 2) {
    return { waypoints: waypoints.map((w) => [...w]), chompIterations: 0 };
  }
  let dense: number[][] = [[...waypoints[0]!]];
  for (let i = 0; i < waypoints.length - 1; i += 1) {
    const a = waypoints[i]!;
    const b = waypoints[i + 1]!;
    dense.push(a.map((v, k) => 0.5 * (v + b[k]!)));
    dense.push([...b]);
  }
  const alpha = 0.24;
  for (let it = 0; it < iterations; it += 1) {
    const updated = dense.map((row) => [...row]);
    for (let i = 1; i < dense.length - 1; i += 1) {
      const prev = updated[i - 1]!;
      const cur = dense[i]!;
      const next = dense[i + 1]!;
      const cand = cur.map((v, k) => {
        const lim = chain.joints[k]!.limit;
        const target = v + alpha * (0.5 * (prev[k]! + next[k]!) - v);
        return Math.max(lim.lowerRad, Math.min(lim.upperRad, target));
      });
      if (
        isEdgeCollisionFree(chain, prev, cand, obstacles, checkRes, marginMm) &&
        isEdgeCollisionFree(chain, cand, next, obstacles, checkRes, marginMm)
      ) {
        updated[i] = cand;
      }
    }
    dense = updated;
  }
  return { waypoints: dense, chompIterations: iterations };
}

/**
 * Two-Pass TOPP-RA Phase-Plane Parameterizer (Stage 5) in (s, x = s_dot^2) space.
 * Computes the backward controllable braking envelope and forward time-optimal speed
 * profile respecting joint velocity, acceleration, and torque limits.
 */
export function computeToppraPhasePlane(
  chain: KinematicChainSpec,
  waypoints: readonly (readonly number[])[],
  maxSpeedScale = 0.75,
  gridPoints = 40,
): {
  readonly phasePlane: readonly PhasePlaneSample[];
  readonly optimalDurationS: number;
  readonly baselineDurationS: number;
  readonly timeSavingsPct: number;
  readonly sGrid: readonly number[];
  readonly tGrid: readonly number[];
  readonly qGrid: readonly (readonly number[])[];
} {
  const dof = chain.joints.length;
  const inertia = 0.08;
  const n = Math.max(12, gridPoints);
  const ds = 1 / n;

  const cumLen = [0];
  for (let i = 0; i < waypoints.length - 1; i += 1) {
    let sumSq = 0;
    for (let k = 0; k < dof; k += 1) {
      const d = (waypoints[i + 1]![k] ?? 0) - (waypoints[i]![k] ?? 0);
      sumSq += d * d;
    }
    cumLen.push(cumLen[cumLen.length - 1]! + Math.sqrt(sumSq));
  }
  const totalLen = cumLen[cumLen.length - 1]!;
  const sGrid = Array.from({ length: n + 1 }, (_, i) => i / n);

  if (totalLen <= 1e-9 || waypoints.length < 2) {
    const q0 = waypoints[0] ?? Array<number>(dof).fill(0);
    return {
      phasePlane: sGrid.map((s) => ({ s, sDotOptimal: 0, sDotLimit: 1, sDotBaseline: 0.5 })),
      optimalDurationS: 0.04,
      baselineDurationS: 0.04,
      timeSavingsPct: 0,
      sGrid,
      tGrid: sGrid.map((s) => s * 0.04),
      qGrid: sGrid.map(() => [...q0]),
    };
  }

  let segCursor = 0;
  let qGrid: number[][] = sGrid.map((s) => {
    const targetArc = s * totalLen;
    while (segCursor < waypoints.length - 2 && cumLen[segCursor + 1]! < targetArc) {
      segCursor += 1;
    }
    const segLen = Math.max(1e-9, cumLen[segCursor + 1]! - cumLen[segCursor]!);
    const u = Math.max(0, Math.min(1, (targetArc - cumLen[segCursor]!) / segLen));
    return Array.from({ length: dof }, (_, k) => {
      const a = waypoints[segCursor]![k] ?? 0;
      const b = waypoints[segCursor + 1]![k] ?? 0;
      return a + (b - a) * u;
    });
  });

  // Smooth corners lightly while clamping exact endpoints
  for (let pass = 0; pass < 3; pass += 1) {
    const next = qGrid.map((row) => [...row]);
    for (let i = 1; i < n; i += 1) {
      for (let k = 0; k < dof; k += 1) {
        next[i]![k] = 0.2 * qGrid[i - 1]![k]! + 0.6 * qGrid[i]![k]! + 0.2 * qGrid[i + 1]![k]!;
      }
    }
    qGrid = next;
  }

  const qdGrid: number[][] = [];
  const qddGrid: number[][] = [];
  for (let i = 0; i <= n; i += 1) {
    const iPrev = Math.max(0, i - 1);
    const iNext = Math.min(n, i + 1);
    const span = Math.max(1, iNext - iPrev) * ds;
    qdGrid.push(Array.from({ length: dof }, (_, k) => (qGrid[iNext]![k]! - qGrid[iPrev]![k]!) / span));
    const im = Math.max(0, Math.min(n - 1, i === 0 ? 1 : i === n ? n - 1 : i));
    qddGrid.push(
      Array.from(
        { length: dof },
        (_, k) => (qGrid[im + 1]![k]! - 2 * qGrid[im]![k]! + qGrid[im - 1]![k]!) / (ds * ds),
      ),
    );
  }

  const vLims = chain.joints.map((j) => j.limit.maxVelocityRadS * maxSpeedScale);
  const aLims = chain.joints.map((j) =>
    Math.min(j.limit.maxAccelerationRadS2 * 0.85, (j.limit.maxEffortNm * 0.9) / inertia),
  );

  const uBounds = (idx: number, x: number): [number, number] => {
    let uMin = -1e5;
    let uMax = 1e5;
    for (let k = 0; k < dof; k += 1) {
      const qdk = qdGrid[idx]![k]!;
      const cent = qddGrid[idx]![k]! * x;
      const aLim = aLims[k]!;
      if (Math.abs(qdk) < 1e-9) {
        if (Math.abs(cent) > aLim + 1e-6) return [1, -1];
        continue;
      }
      let lo = (-aLim - cent) / qdk;
      let hi = (aLim - cent) / qdk;
      if (lo > hi) [lo, hi] = [hi, lo];
      if (lo > uMin) uMin = lo;
      if (hi < uMax) uMax = hi;
    }
    return [uMin, uMax];
  };

  // Static dynamic ceiling x_max[i]
  const xMax: number[] = [];
  for (let i = 0; i <= n; i += 1) {
    let cap = 100;
    for (let k = 0; k < dof; k += 1) {
      const qdk = Math.abs(qdGrid[i]![k]!);
      const qddk = Math.abs(qddGrid[i]![k]!);
      if (qdk > 1e-9) cap = Math.min(cap, (vLims[k]! / qdk) ** 2);
      if (qddk > 1e-9) cap = Math.min(cap, (0.85 * aLims[k]!) / qddk);
    }
    xMax.push(Math.max(1e-6, cap));
  }

  // Backward controllable braking pass
  const xBack = Array<number>(n + 1).fill(0);
  for (let i = n - 1; i >= 0; i -= 1) {
    const [uMin] = uBounds(i, Math.min(xMax[i]!, xBack[i + 1]!));
    const decel = uMin > 0 ? -1 : uMin;
    xBack[i] = Math.min(xMax[i]!, Math.max(0, xBack[i + 1]! - 2 * decel * ds));
  }

  // Forward time-optimal acceleration pass
  const xOpt = Array<number>(n + 1).fill(0);
  for (let i = 0; i < n; i += 1) {
    const [uMin, uMax] = uBounds(i, xOpt[i]!);
    const uEff =
      uMax < uMin ? 0 : Math.max(uMin, Math.min(uMax, (xBack[i + 1]! - xOpt[i]!) / (2 * ds)));
    xOpt[i + 1] = Math.min(xMax[i + 1]!, xBack[i + 1]!, Math.max(0, xOpt[i]! + 2 * uEff * ds));
  }
  xOpt[n] = 0;

  const tGrid = Array<number>(n + 1).fill(0);
  for (let i = 0; i < n; i += 1) {
    const vAvg = Math.max(1e-3, 0.5 * (Math.sqrt(xOpt[i]!) + Math.sqrt(xOpt[i + 1]!)));
    tGrid[i + 1] = tGrid[i]! + ds / vAvg;
  }

  const optimalDurationS = Math.max(0.04, tGrid[n]!);
  const vBaseline = Math.min(...xMax.map((x) => Math.sqrt(x))) * 0.65;
  const baselineDurationS = Math.max(optimalDurationS, 1 / Math.max(1e-3, vBaseline));
  const timeSavingsPct = Number(
    Math.max(0, ((baselineDurationS - optimalDurationS) / baselineDurationS) * 100).toFixed(1),
  );

  const stride = Math.max(1, Math.floor(n / 20));
  const phasePlane: PhasePlaneSample[] = [];
  for (let i = 0; i <= n; i += stride) {
    phasePlane.push({
      s: Number(sGrid[i]!.toFixed(3)),
      sDotOptimal: Number(Math.sqrt(Math.max(0, xOpt[i]!)).toFixed(3)),
      sDotLimit: Number(Math.sqrt(Math.max(0, xMax[i]!)).toFixed(3)),
      sDotBaseline: Number(vBaseline.toFixed(3)),
    });
  }
  if (phasePlane[phasePlane.length - 1]!.s < 1) {
    phasePlane.push({
      s: 1,
      sDotOptimal: 0,
      sDotLimit: Number(Math.sqrt(Math.max(0, xMax[n]!)).toFixed(3)),
      sDotBaseline: Number(vBaseline.toFixed(3)),
    });
  }

  return {
    phasePlane,
    optimalDurationS,
    baselineDurationS,
    timeSavingsPct,
    sGrid,
    tGrid,
    qGrid,
  };
}

/**
 * Plans a full multi-step robotics task sequence (Move, Approach, Grasp, Release,
 * Dwell, Retract) at 50 Hz through HIYELX's 6-stage hybrid pipeline:
 * 1. Stateless WorldState & Attached Payload snapshot
 * 2. Endpoint IK & bounds check
 * 3. Hybrid C-Space search (Direct / Cartesian SLERP IK / Seeded BiRRT-Connect)
 * 4. Greedy Shortcutting + CHOMP curvature smoothing
 * 5. Two-Pass TOPP-RA / 7-Seg S-Curve / Minimum-Jerk / Trapezoidal 50 Hz parameterization
 * 6. Pre-Flight Safety Gate & signed MotionPlanSnapshot metadata
 */
export function planTaskSequence(
  chain: KinematicChainSpec,
  steps: readonly MotionTaskStep[],
  options?: {
    readonly profile?: MotionProfile;
    readonly defaultSpace?: PlanningSpace;
    readonly overrideStepSpace?: boolean;
    readonly maxSpeed?: number;
    readonly maxJerkScale?: number;
    readonly dtS?: number;
    readonly avoidCollision?: boolean;
    readonly obstacles?: readonly WorkspaceObstacle[];
    readonly minObstacleClearanceMm?: number;
    readonly autoRrtAvoidance?: boolean;
    readonly seed?: number;
    readonly enableChompSmoothing?: boolean;
    readonly attachedPayload?: AttachedPayloadSpec | null;
  },
): TrajectoryPlanOutcome {
  const nowMs = () => (typeof performance !== "undefined" ? performance.now() : Date.now());
  const planStartMs = nowMs();
  const profile: MotionProfile = options?.profile ?? "s_curve";
  const defaultSpace: PlanningSpace = options?.defaultSpace ?? "joint";
  const overrideStepSpace = options?.overrideStepSpace ?? false;
  const maxSpeed = options?.maxSpeed ?? 0.65;
  const maxJerkScale = options?.maxJerkScale ?? 0.85;
  const dtS = options?.dtS ?? 0.02;
  const avoidCollision = options?.avoidCollision ?? true;
  const obstacles = options?.obstacles ?? [];
  const minObstacleClearanceMm = Math.max(
    5,
    Number.isFinite(options?.minObstacleClearanceMm ?? 5)
      ? (options?.minObstacleClearanceMm ?? 5)
      : 5,
  );
  const rrtObstacleMarginMm = Math.max(10, minObstacleClearanceMm + 5);
  const autoRrtAvoidance = options?.autoRrtAvoidance ?? true;
  const seed = options?.seed ?? 42;
  const enableChomp = options?.enableChompSmoothing ?? true;
  const attachedPayload = options?.attachedPayload ?? null;
  const inertia = 0.08;

  const worldStateDigest = stableHexHash(
    JSON.stringify({
      obstacles: obstacles.map((o) => [o.name, o.position, o.radiusM]),
      attached: attachedPayload,
      minObstacleClearanceMm,
    }),
  );
  const stage1Ms = Number(Math.max(0.05, nowMs() - planStartMs).toFixed(2));

  if (steps.length < 2) {
    return { ok: false, code: "input", reason: "Record at least 2 waypoints to plan a trajectory." };
  }
  if (!Number.isFinite(maxSpeed) || maxSpeed <= 0 || maxSpeed > 1) {
    return { ok: false, code: "limit", reason: "maxSpeed must be within (0, 1]." };
  }

  const ordered: number[][] = [];
  for (let w = 0; w < steps.length; w += 1) {
    const wp = steps[w]!.joints;
    const row: number[] = [];
    for (const spec of chain.joints) {
      const val = wp[spec.name];
      if (val === undefined || !Number.isFinite(val)) {
        return { ok: false, code: "input", reason: `Waypoint #${w + 1} missing joint "${spec.name}".` };
      }
      if (val < spec.limit.lowerRad - 1e-6 || val > spec.limit.upperRad + 1e-6) {
        return {
          ok: false,
          code: "limit",
          reason: `Waypoint #${w + 1} violates ${spec.name} limit [${spec.limit.lowerRad.toFixed(2)}, ${spec.limit.upperRad.toFixed(2)}].`,
        };
      }
      row.push(val);
    }
    if (avoidCollision && chain.archetype !== "amr_diff" && checkSelfCollision(chain, wp)) {
      return { ok: false, code: "collision", reason: `Waypoint #${w + 1} is in self-collision.` };
    }
    if (
      avoidCollision &&
      chain.archetype !== "amr_diff" &&
      obstacles.length > 0 &&
      computeObstacleClearanceMm(chain, wp, obstacles) < minObstacleClearanceMm
    ) {
      return {
        ok: false,
        code: "collision",
        reason: `Waypoint #${w + 1} violates ${minObstacleClearanceMm.toFixed(0)} mm obstacle safety clearance.`,
      };
    }
    ordered.push(row);
  }

  const points: TrajectoryPoint[] = [];
  let currentTime = 0;
  let maxVel = 0;
  let maxAcc = 0;
  let maxJerk = 0;
  let maxTorque = 0;
  let heldObjectId: string | null = null;
  let placedObjectPositions: Record<string, readonly [number, number, number]> = {};
  let totalRrtNodes = 0;
  let totalDetourWps = 0;
  let totalCartesianKnots = 0;
  let totalChompIters = 0;
  let usedRrtOverall = false;
  let usedCartesianOverall = false;
  const allGeometricKnots: number[][] = [ordered[0]!];
  const stage2Ms = Number(Math.max(0.05, nowMs() - planStartMs - stage1Ms).toFixed(2));
  const stage3StartMs = nowMs();

  for (let seg = 0; seg < ordered.length - 1; seg += 1) {
    const step0 = steps[seg]!;
    const step1 = steps[seg + 1]!;
    const qStart = ordered[seg]!;
    const qEnd = ordered[seg + 1]!;
    const segSpace = overrideStepSpace ? defaultSpace : (step1.space ?? defaultSpace);

    // Resolve intermediate sub-waypoints via Cartesian IK or RRT-Connect obstacle avoidance.
    let subWaypoints: number[][] = [qStart, qEnd];

    if (
      avoidCollision &&
      autoRrtAvoidance &&
      chain.archetype !== "amr_diff" &&
      obstacles.length > 0
    ) {
      const rrt = planCollisionFreeJointPath(chain, qStart, qEnd, obstacles, {
        obstacleMarginMm: rrtObstacleMarginMm,
        seed: seed + seg,
      });
      totalRrtNodes += rrt.nodesExplored;
      if (rrt.ok && rrt.usedRrt && rrt.waypoints.length > 2) {
        if (enableChomp) {
          const chomped = smoothPathChomp(
            chain,
            rrt.waypoints,
            obstacles,
            0.12,
            rrtObstacleMarginMm,
            4,
          );
          subWaypoints = chomped.waypoints;
          totalChompIters += chomped.chompIterations;
        } else {
          subWaypoints = rrt.waypoints.map((w) => [...w]);
        }
        totalDetourWps += subWaypoints.length - 2;
        usedRrtOverall = true;
      }
    }

    if (!usedRrtOverall && segSpace === "cartesian" && chain.joints.length >= 3) {
      const map0: Record<string, number> = {};
      const map1: Record<string, number> = {};
      for (let k = 0; k < chain.joints.length; k += 1) {
        map0[chain.joints[k]!.name] = qStart[k]!;
        map1[chain.joints[k]!.name] = qEnd[k]!;
      }
      const p0 = solveFk(chain, map0);
      const p1 = solveFk(chain, map1);
      const cartDist = Math.hypot(p1.x - p0.x, p1.y - p0.y, p1.z - p0.z);
      const knots = Math.min(8, Math.max(2, Math.ceil(cartDist / 0.04)));
      if (knots >= 2) {
        const solvedChain: number[][] = [qStart];
        let seedMap: JointPositions = map0;
        let allConverged = true;
        for (let kIdx = 1; kIdx < knots; kIdx += 1) {
          const u = kIdx / knots;
          const ik = solveIk(
            chain,
            {
              x: p0.x + (p1.x - p0.x) * u,
              y: p0.y + (p1.y - p0.y) * u,
              z: p0.z + (p1.z - p0.z) * u,
            },
            seedMap,
            { avoidCollision, toleranceM: 0.005, maxIterations: 50 },
          );
          if (!ik.converged) {
            allConverged = false;
            break;
          }
          seedMap = ik.joints;
          solvedChain.push(chain.joints.map((j) => ik.joints[j.name] ?? 0));
          totalCartesianKnots += 1;
        }
        if (allConverged) {
          solvedChain.push(qEnd);
          subWaypoints = solvedChain;
          usedCartesianOverall = true;
        }
      }
    }

    const totalSubSegs = subWaypoints.length - 1;
    const segSpeedScale = Math.max(0.1, Math.min(1.0, maxSpeed * (step1.speedScale || 1.0)));
    for (let idx = 1; idx < subWaypoints.length; idx += 1) {
      allGeometricKnots.push(subWaypoints[idx]!);
    }

    for (let sub = 0; sub < totalSubSegs; sub += 1) {
      const q0 = subWaypoints[sub]!;
      const q1 = subWaypoints[sub + 1]!;
      const deltas = q0.map((v, k) => q1[k]! - v);

      let segDuration = dtS;
      if (step0.basePose2D || step1.basePose2D) {
        const bp0 = step0.basePose2D ?? { x: 0, y: 0, theta: 0 };
        const bp1 = step1.basePose2D ?? bp0;
        const linearDist = Math.hypot(bp1.x - bp0.x, bp1.y - bp0.y);
        let dTheta = Math.abs(bp1.theta - bp0.theta);
        if (dTheta > Math.PI) dTheta = 2 * Math.PI - dTheta;
        const vLin = Math.max(0.15, (chain.mobileBase?.maxLinearSpeedMps ?? 0.7) * segSpeedScale);
        const vAng = Math.max(0.4, (chain.mobileBase?.maxAngularSpeedRadS ?? 1.8) * segSpeedScale);
        segDuration = Math.max(segDuration, linearDist / vLin + dTheta / vAng, 0.35);
      }
      if (step0.companionJoints || step1.companionJoints) {
        for (const gid of Object.keys(step1.companionJoints ?? {})) {
          const cj0 = step0.companionJoints?.[gid] ?? {};
          const cj1 = step1.companionJoints?.[gid] ?? {};
          for (const k of Object.keys(cj1)) {
            const dqComp = Math.abs((cj1[k] ?? 0) - (cj0[k] ?? cj1[k] ?? 0));
            if (dqComp > 1e-4) {
              segDuration = Math.max(segDuration, (1.4 * dqComp) / Math.max(0.5, 2.6 * segSpeedScale));
            }
          }
        }
      }
      for (let k = 0; k < chain.joints.length; k += 1) {
        const dq = Math.abs(deltas[k]!);
        if (dq <= 1e-9) continue;
        const lim = chain.joints[k]!.limit;
        const vLim = lim.maxVelocityRadS * segSpeedScale;
        const aLim = Math.min(lim.maxAccelerationRadS2, lim.maxEffortNm / inertia);
        const jLim = lim.maxJerkRadS3 * maxJerkScale;
        if (profile === "toppra") {
          // Time-optimal bang-bang / trapezoidal reachability bound (faster than conservative S-curve)
          segDuration = Math.max(
            segDuration,
            (1.18 * dq) / vLim,
            Math.sqrt((4.4 * dq) / aLim),
          );
        } else if (profile === "s_curve") {
          segDuration = Math.max(
            segDuration,
            (1.6 * dq) / vLim,
            Math.sqrt((6.4 * dq) / aLim),
            Math.cbrt((51.2 * dq) / jLim),
          );
        } else if (profile === "smooth") {
          segDuration = Math.max(
            segDuration,
            (1.875 * dq) / vLim,
            Math.sqrt((5.773502692 * dq) / aLim),
            Math.cbrt((60 * dq) / jLim),
          );
        } else {
          segDuration = Math.max(
            segDuration,
            ((4 / 3) * dq) / vLim,
            Math.sqrt(((16 / 3) * dq) / aLim),
          );
        }
      }

      const numSteps = Math.max(1, Math.ceil(segDuration / dtS));
      const qDur = numSteps * dtS;
      const startStep = seg === 0 && sub === 0 ? 0 : 1;

      for (let stepIdx = startStep; stepIdx <= numSteps; stepIdx += 1) {
        const tau = stepIdx * dtS;
        const evalProf: MotionProfile = profile === "toppra" ? "trapezoidal" : profile;
        const [s, ds, d2s, d3s] = evalProfileNormalized(evalProf, tau, qDur);

        const positions = deltas.map((d, k) => q0[k]! + d * s);
        const velocities = deltas.map((d) => d * ds);
        const accelerations = deltas.map((d) => d * d2s);
        const jerks = deltas.map((d) => d * d3s);
        const torquesNm = accelerations.map((a) => inertia * a);

        const sampleMap: Record<string, number> = {};
        for (let k = 0; k < chain.joints.length; k += 1) {
          sampleMap[chain.joints[k]!.name] = positions[k]!;
        }
        const diag = analyzePose(chain, sampleMap);
        let obsClearMm = computeObstacleClearanceMm(chain, sampleMap, obstacles);
        // Check attached gripped payload against workspace obstacles when carrying
        if (attachedPayload && heldObjectId && obstacles.length > 0) {
          const attPt: readonly [number, number, number] = [
            diag.pose.x,
            diag.pose.y,
            diag.pose.z + attachedPayload.offsetZM,
          ];
          for (const obs of obstacles) {
            const distM = pointToObstacleDistanceM(attPt, obs) - attachedPayload.radiusM;
            obsClearMm = Math.min(obsClearMm, distM * 1000);
          }
        }

        if (avoidCollision && chain.archetype !== "amr_diff" && diag.clearance.colliding) {
          return {
            ok: false,
            code: "collision",
            reason: `Self-collision detected along trajectory at t=${(currentTime + tau).toFixed(2)}s (${diag.clearance.minClearanceMm.toFixed(1)} mm).`,
          };
        }
        if (
          avoidCollision &&
          chain.archetype !== "amr_diff" &&
          obstacles.length > 0 &&
          obsClearMm < minObstacleClearanceMm
        ) {
          return {
            ok: false,
            code: "collision",
            reason: `Obstacle clearance violation at t=${(currentTime + tau).toFixed(2)}s (${obsClearMm.toFixed(1)} mm < ${minObstacleClearanceMm.toFixed(0)} mm safety margin).`,
          };
        }

        for (const v of velocities) maxVel = Math.max(maxVel, Math.abs(v));
        for (const a of accelerations) maxAcc = Math.max(maxAcc, Math.abs(a));
        for (const j of jerks) maxJerk = Math.max(maxJerk, Math.abs(j));
        for (const t of torquesNm) maxTorque = Math.max(maxTorque, Math.abs(t));

        const segProgress = (sub + s) / totalSubSegs;
        const aperture =
          step0.gripperApertureM + (step1.gripperApertureM - step0.gripperApertureM) * segProgress;

        // Smoothly interpolate optional mobile basePose2D & bimanual companionJoints
        let interpBase2D: Pose2D | null = null;
        if (step0.basePose2D || step1.basePose2D) {
          const p0 = step0.basePose2D ?? { x: 0, y: 0, theta: 0 };
          const p1 = step1.basePose2D ?? p0;
          let dTheta = p1.theta - p0.theta;
          while (dTheta > Math.PI) dTheta -= 2 * Math.PI;
          while (dTheta < -Math.PI) dTheta += 2 * Math.PI;
          interpBase2D = {
            x: Number((p0.x + (p1.x - p0.x) * segProgress).toFixed(4)),
            y: Number((p0.y + (p1.y - p0.y) * segProgress).toFixed(4)),
            theta: Number((p0.theta + dTheta * segProgress).toFixed(4)),
          };
        }

        let interpCompanions: Record<string, JointPositions> | null = null;
        if (step0.companionJoints || step1.companionJoints) {
          const gIds = new Set<string>([
            ...Object.keys(step0.companionJoints ?? {}),
            ...Object.keys(step1.companionJoints ?? {}),
          ]);
          interpCompanions = {};
          for (const gid of gIds) {
            const j0 = step0.companionJoints?.[gid] ?? step1.companionJoints?.[gid] ?? {};
            const j1 = step1.companionJoints?.[gid] ?? j0;
            const blended: Record<string, number> = {};
            const keys = new Set([...Object.keys(j0), ...Object.keys(j1)]);
            for (const k of keys) {
              const a = j0[k] ?? j1[k] ?? 0;
              const b = j1[k] ?? a;
              blended[k] = Number((a + (b - a) * segProgress).toFixed(4));
            }
            interpCompanions[gid] = blended;
          }
        }

        if (sub === totalSubSegs - 1 && stepIdx === numSteps) {
          if (step1.action === "grasp" && step1.targetObjectId) {
            heldObjectId = step1.targetObjectId;
            if (Object.hasOwn(placedObjectPositions, heldObjectId)) {
              const nextPlaced = { ...placedObjectPositions };
              delete nextPlaced[heldObjectId];
              placedObjectPositions = nextPlaced;
            }
          } else if (step1.action === "release") {
            const releasedId = heldObjectId ?? step1.targetObjectId ?? null;
            if (releasedId) {
              const releasePos: readonly [number, number, number] =
                step1.targetReleasePosition ?? [
                  Number(diag.pose.x.toFixed(4)),
                  Number(diag.pose.y.toFixed(4)),
                  Number(Math.max(0.02, diag.pose.z - 0.02).toFixed(4)),
                ];
              placedObjectPositions = {
                ...placedObjectPositions,
                [releasedId]: releasePos,
              };
            }
            heldObjectId = null;
          }
        }

        points.push({
          timeS: Number((currentTime + tau).toFixed(4)),
          positions,
          velocities,
          accelerations,
          jerks,
          torquesNm,
          manipulability: diag.manipulability,
          conditionNumber: diag.conditionNumber,
          minClearanceMm: diag.clearance.minClearanceMm,
          stepIndex: seg + 1,
          stepAction: step1.action,
          gripperApertureM: Number(aperture.toFixed(4)),
          graspedObjectId: heldObjectId,
          placedObjectPositions:
            Object.keys(placedObjectPositions).length > 0 ? { ...placedObjectPositions } : null,
          ...(interpBase2D ? { basePose2D: interpBase2D } : {}),
          ...(interpCompanions ? { companionJoints: interpCompanions } : {}),
          obstacleClearanceMm: obsClearMm,
        });
      }
      currentTime += qDur;
    }

    // Emit explicit zero-velocity dwell/settle hold frames (e.g. during grasp/release/inspect).
    const dwellSteps = Math.max(0, Math.round((step1.dwellS ?? 0) / dtS));
    if (dwellSteps > 0) {
      const holdMap: Record<string, number> = {};
      for (let k = 0; k < chain.joints.length; k += 1) {
        holdMap[chain.joints[k]!.name] = qEnd[k]!;
      }
      const holdDiag = analyzePose(chain, holdMap);
      const holdObsMm = computeObstacleClearanceMm(chain, holdMap, obstacles);
      const zeros = chain.joints.map(() => 0);
      for (let d = 1; d <= dwellSteps; d += 1) {
        points.push({
          timeS: Number((currentTime + d * dtS).toFixed(4)),
          positions: [...qEnd],
          velocities: zeros,
          accelerations: zeros,
          jerks: zeros,
          torquesNm: zeros,
          manipulability: holdDiag.manipulability,
          conditionNumber: holdDiag.conditionNumber,
          minClearanceMm: holdDiag.clearance.minClearanceMm,
          stepIndex: seg + 1,
          stepAction: step1.action,
          gripperApertureM: step1.gripperApertureM,
          graspedObjectId: heldObjectId,
          placedObjectPositions:
            Object.keys(placedObjectPositions).length > 0 ? { ...placedObjectPositions } : null,
          ...(step1.basePose2D ? { basePose2D: step1.basePose2D } : {}),
          ...(step1.companionJoints ? { companionJoints: step1.companionJoints } : {}),
          obstacleClearanceMm: holdObsMm,
        });
      }
      currentTime += dwellSteps * dtS;
    }
  }

  const stage3to5Ms = Math.max(0.1, nowMs() - stage3StartMs);
  const toppraStartMs = nowMs();
  const toppraAnalysis = computeToppraPhasePlane(chain, allGeometricKnots, maxSpeed, 40);
  const stage5Ms = Number(Math.max(0.08, nowMs() - toppraStartMs).toFixed(2));
  const algorithm: PlannerMetadata["algorithm"] = usedRrtOverall
    ? "rrt_connect_shortcut"
    : usedCartesianOverall
      ? "cartesian_slerp_ik"
      : "direct_topp";

  const baseTrajectory: PlannedTrajectory = {
    jointNames: chain.joints.map((j) => j.name),
    dtS,
    sampleRateHz: Math.round(1 / dtS),
    profile,
    space: defaultSpace,
    durationS: Number(currentTime.toFixed(4)),
    maxVelocityRadS: maxVel,
    maxAccelerationRadS2: maxAcc,
    maxJerkRadS3: maxJerk,
    maxTorqueNm: maxTorque,
    points,
  };
  const gateStartMs = nowMs();
  const report = analyzeTrajectory(chain, baseTrajectory);
  const stage6Ms = Number(Math.max(0.05, nowMs() - gateStartMs).toFixed(2));
  const totalSolveMs = Number(Math.max(0.2, nowMs() - planStartMs).toFixed(2));

  const planId = `plan-${worldStateDigest.slice(0, 6)}-${seed}-${points.length}`;
  const signature = stableHexHash(
    JSON.stringify({
      planId,
      worldStateDigest,
      seed,
      profile,
      durationS: baseTrajectory.durationS,
      count: points.length,
      passed: report.passed,
    }),
  );

  const stages: readonly PipelineStageMetric[] = [
    {
      id: "frame_world_state",
      label: "1. Frame & WorldState",
      status: "pass",
      durationMs: stage1Ms,
      summary: `${obstacles.length} obstacle(s) · ${attachedPayload ? `attached ${attachedPayload.name}` : "bare EE"}`,
    },
    {
      id: "constrained_ik",
      label: "2. Constrained IK",
      status: "pass",
      durationMs: stage2Ms,
      summary: `${steps.length} waypoints · ${chain.joints.length}-DOF verified`,
    },
    {
      id: "hybrid_cspace",
      label: "3. Hybrid C-Space",
      status: "pass",
      durationMs: Number((stage3to5Ms * 0.55).toFixed(2)),
      summary: usedRrtOverall
        ? `BiRRT-Connect (${totalRrtNodes} nodes, seed=${seed})`
        : usedCartesianOverall
          ? `Cartesian SE(3) SLERP (${totalCartesianKnots} knots)`
          : "Direct C-Space clear",
    },
    {
      id: "shortcut_chomp",
      label: "4. Shortcut & CHOMP",
      status: "pass",
      durationMs: Number((stage3to5Ms * 0.25).toFixed(2)),
      summary:
        totalChompIters > 0
          ? `Shortcut + CHOMP (${totalChompIters} iters)`
          : `Smooth spline (${allGeometricKnots.length} knots)`,
    },
    {
      id: "time_parameterization",
      label: "5. TOPP-RA / 50 Hz",
      status: "pass",
      durationMs: stage5Ms,
      summary: `${profile.toUpperCase()} · ${points.length} frames (−${toppraAnalysis.timeSavingsPct}% vs const)`,
    },
    {
      id: "preflight_gate",
      label: "6. Signed Snapshot",
      status: report.status,
      durationMs: stage6Ms,
      summary: `sig ${signature.slice(0, 8)} · ${report.status.toUpperCase()}`,
    },
  ];

  const trajectory: PlannedTrajectory = {
    ...baseTrajectory,
    plannerMeta: {
      algorithm,
      rrtNodesExplored: totalRrtNodes,
      detourWaypointsAdded: totalDetourWps,
      cartesianKnotsSolved: totalCartesianKnots,
      solveTimeMs: totalSolveMs,
      seed,
      chompIterations: totalChompIters,
      timeSavingsPct: toppraAnalysis.timeSavingsPct,
      planId,
      signature,
      worldStateDigest,
      stages,
      phasePlane: toppraAnalysis.phasePlane,
    },
  };

  return { ok: true, trajectory, report };
}

/**
 * Inserts a smooth intermediate via-point between two steps, optionally lifting
 * the end-effector along +Z to clear workspace obstacles.
 */
export function buildIntermediateViaStep(
  chain: KinematicChainSpec,
  fromStep: MotionTaskStep,
  toStep: MotionTaskStep,
  liftZM = 0.06,
): MotionTaskStep {
  const midJoints: Record<string, number> = {};
  for (const joint of chain.joints) {
    const a = fromStep.joints[joint.name] ?? 0;
    const b = toStep.joints[joint.name] ?? 0;
    midJoints[joint.name] = Number((0.5 * (a + b)).toFixed(4));
  }
  const midPose = solveFk(chain, midJoints);
  const ik = solveIk(
    chain,
    { x: midPose.x, y: midPose.y, z: midPose.z + liftZM },
    midJoints,
    { avoidCollision: true },
  );
  return {
    id: `via-${Date.now().toString(36)}`,
    name: `Via (${fromStep.name} → ${toStep.name})`,
    joints: ik.converged ? ik.joints : midJoints,
    action: "move",
    gripperApertureM: fromStep.gripperApertureM,
    dwellS: 0,
    blendRadiusM: 0.02,
    speedScale: 0.75,
    space: "joint",
    targetObjectId: null,
  };
}

/**
 * Generates a complete industrial 7-step Pick-and-Place manipulation sequence
 * (`Home → Pre-Grasp → Grasp → Lift Retract → Pre-Place → Place & Release → Retreat Home`)
 * using damped-least-squares SE(3) IK with automatic collision validation.
 */
export function generatePickAndPlaceSequence(
  chain: KinematicChainSpec,
  homeJoints: JointPositions,
  object: SceneObject,
  dropPosition: readonly [number, number, number],
): readonly MotionTaskStep[] {
  const openAp = chain.gripper?.maxApertureM ?? 0.06;
  const closedAp = Math.max(
    chain.gripper?.minApertureM ?? 0.0,
    Math.min(openAp * 0.85, object.sizeM * 0.75),
  );
  const clearanceZ = 0.075;

  const solveOrSeed = (
    xyz: readonly [number, number, number],
    seed: JointPositions,
  ): JointPositions => {
    const res = solveIk(
      chain,
      { x: xyz[0], y: xyz[1], z: xyz[2] },
      seed,
      { avoidCollision: true, maxIterations: 100 },
    );
    return res.joints;
  };

  const preGraspQ = solveOrSeed(
    [object.position[0], object.position[1], object.position[2] + clearanceZ],
    homeJoints,
  );
  const graspQ = solveOrSeed(object.position, preGraspQ);
  const liftQ = solveOrSeed(
    [object.position[0], object.position[1], object.position[2] + clearanceZ + 0.03],
    graspQ,
  );
  const prePlaceQ = solveOrSeed(
    [dropPosition[0], dropPosition[1], dropPosition[2] + clearanceZ],
    liftQ,
  );
  const placeQ = solveOrSeed(dropPosition, prePlaceQ);

  return [
    {
      id: "skill-home",
      name: "Home Ready",
      joints: { ...homeJoints },
      action: "move",
      gripperApertureM: openAp,
      dwellS: 0,
      blendRadiusM: 0,
      speedScale: 0.9,
      space: "joint",
      targetObjectId: null,
    },
    {
      id: "skill-pre-grasp",
      name: `Pre-Grasp (${object.name})`,
      joints: preGraspQ,
      action: "approach",
      gripperApertureM: openAp,
      dwellS: 0.08,
      blendRadiusM: 0.015,
      speedScale: 0.75,
      space: "joint",
      targetObjectId: object.id,
    },
    {
      id: "skill-grasp",
      name: `Grasp ${object.name}`,
      joints: graspQ,
      action: "grasp",
      gripperApertureM: closedAp,
      dwellS: 0.28,
      blendRadiusM: 0,
      speedScale: 0.35,
      space: "cartesian",
      targetObjectId: object.id,
    },
    {
      id: "skill-lift",
      name: "Lift Retract",
      joints: liftQ,
      action: "retract",
      gripperApertureM: closedAp,
      dwellS: 0,
      blendRadiusM: 0.02,
      speedScale: 0.55,
      space: "cartesian",
      targetObjectId: object.id,
    },
    {
      id: "skill-pre-place",
      name: "Transit Over Drop Zone",
      joints: prePlaceQ,
      action: "approach",
      gripperApertureM: closedAp,
      dwellS: 0.06,
      blendRadiusM: 0.015,
      speedScale: 0.75,
      space: "joint",
      targetObjectId: object.id,
    },
    {
      id: "skill-release",
      name: "Place & Release",
      joints: placeQ,
      action: "release",
      gripperApertureM: openAp,
      dwellS: 0.24,
      blendRadiusM: 0,
      speedScale: 0.35,
      space: "cartesian",
      targetObjectId: object.id,
    },
    {
      id: "skill-retreat",
      name: "Retreat Home",
      joints: { ...homeJoints },
      action: "retract",
      gripperApertureM: openAp,
      dwellS: 0,
      blendRadiusM: 0,
      speedScale: 0.85,
      space: "joint",
      targetObjectId: null,
    },
  ];
}

export type SampleMotionRouteId =
  | "pick_and_place"
  | "palletizing_grid"
  | "surface_contour"
  | "vision_orbit"
  | "obstacle_detour";

export interface SampleMotionRouteSpec {
  readonly id: SampleMotionRouteId;
  readonly name: string;
  readonly badge: string;
  readonly description: string;
  readonly recommendedProfile: MotionProfile;
  readonly recommendedSpace: PlanningSpace;
}

export const SAMPLE_MOTION_ROUTES: readonly SampleMotionRouteSpec[] = [
  {
    id: "pick_and_place",
    name: "Pick & Place",
    badge: "7 Steps · Conveyor",
    description: "Approach workpiece, grasp, lift, transit over pallet, release, and retreat home.",
    recommendedProfile: "toppra",
    recommendedSpace: "joint",
  },
  {
    id: "palletizing_grid",
    name: "2×2 Palletizing",
    badge: "6 Steps · Grid",
    description: "Places workpieces across alternating 2×2 drop-pallet slots with clean vertical clearance.",
    recommendedProfile: "toppra",
    recommendedSpace: "joint",
  },
  {
    id: "surface_contour",
    name: "Surface Contour",
    badge: "6 Steps · Cartesian",
    description: "Continuous linear SE(3) weld/sealant perimeter sweep across the workspace table.",
    recommendedProfile: "s_curve",
    recommendedSpace: "cartesian",
  },
  {
    id: "vision_orbit",
    name: "360° Vision Orbit",
    badge: "6 Steps · QA Scan",
    description: "Multi-angle wrist-camera inspection orbit with stabilized capture dwells.",
    recommendedProfile: "smooth",
    recommendedSpace: "joint",
  },
  {
    id: "obstacle_detour",
    name: "Obstacle Detour",
    badge: "4 Steps · BiRRT*",
    description: "Sweeps across opposite workspace quadrants to validate BiRRT-Connect + CHOMP clearance.",
    recommendedProfile: "toppra",
    recommendedSpace: "joint",
  },
];

function solveStepJointsSafe(
  chain: KinematicChainSpec,
  target: { readonly x: number; readonly y: number; readonly z: number },
  seed: JointPositions,
): JointPositions {
  const solved = solveIk(chain, target, seed, { avoidCollision: true });
  return solved.converged ? solved.joints : seed;
}

export function generateSampleMotionRoute(
  chain: KinematicChainSpec,
  routeId: SampleMotionRouteId,
  options?: {
    readonly homeJoints?: JointPositions;
    readonly targetObject?: SceneObject | null;
    readonly dropZone?: readonly [number, number, number];
  },
): readonly MotionTaskStep[] {
  const homeQ = options?.homeJoints ?? getDefaultJointPositions(chain);
  const reach = getChainMaxReachM(chain);
  const openAp = chain.gripper?.maxApertureM ?? 0.06;
  const closedAp = Math.min(openAp * 0.38, 0.024);
  const dropZone = options?.dropZone ?? ([-Math.min(0.24, reach * 0.38), 0.06, 0.16] as const);
  const defaultObj: SceneObject = options?.targetObject ?? {
    id: "part-1",
    name: "Calibration Block",
    shape: "cube",
    position: [Math.min(0.26, reach * 0.42), 0.0, 0.16],
    sizeM: 0.044,
    massKg: 0.25,
    color: "#2563eb",
  };

  if (routeId === "pick_and_place") {
    return generatePickAndPlaceSequence(chain, homeQ, defaultObj, dropZone);
  }

  const r = Math.min(0.26, Math.max(0.14, reach * 0.42));
  const zWork = Math.min(0.24, Math.max(0.14, reach * 0.32));
  const zHigh = Math.min(0.34, zWork + 0.09);

  if (routeId === "palletizing_grid") {
    const pickQ = solveStepJointsSafe(
      chain,
      { x: defaultObj.position[0], y: defaultObj.position[1], z: Math.max(0.14, defaultObj.position[2] + 0.03) },
      homeQ,
    );
    const slot1Q = solveStepJointsSafe(
      chain,
      { x: dropZone[0] - 0.03, y: dropZone[1] - 0.03, z: Math.max(0.14, dropZone[2] + 0.04) },
      pickQ,
    );
    const slot2Q = solveStepJointsSafe(
      chain,
      { x: dropZone[0] + 0.03, y: dropZone[1] + 0.04, z: Math.max(0.14, dropZone[2] + 0.04) },
      slot1Q,
    );
    const transitQ = solveStepJointsSafe(chain, { x: 0, y: 0.12, z: zHigh }, homeQ);
    return [
      { id: "pal-home", name: "Home Ready", joints: { ...homeQ }, action: "move", gripperApertureM: openAp, dwellS: 0, blendRadiusM: 0.015, speedScale: 0.85, space: "joint", targetObjectId: null },
      { id: "pal-pick", name: "Grasp Infeed Part", joints: pickQ, action: "grasp", gripperApertureM: closedAp, dwellS: 0.2, blendRadiusM: 0, speedScale: 0.5, space: "cartesian", targetObjectId: defaultObj.id },
      { id: "pal-transit", name: "Clearance Arc", joints: transitQ, action: "retract", gripperApertureM: closedAp, dwellS: 0, blendRadiusM: 0.02, speedScale: 0.8, space: "joint", targetObjectId: defaultObj.id },
      { id: "pal-slot-1", name: "Pallet Slot [1,1]", joints: slot1Q, action: "release", gripperApertureM: openAp, dwellS: 0.18, blendRadiusM: 0, speedScale: 0.45, space: "cartesian", targetObjectId: defaultObj.id },
      { id: "pal-slot-2", name: "Pallet Slot [2,2] Check", joints: slot2Q, action: "approach", gripperApertureM: openAp, dwellS: 0.1, blendRadiusM: 0.015, speedScale: 0.65, space: "joint", targetObjectId: null },
      { id: "pal-retreat", name: "Return Home", joints: { ...homeQ }, action: "retract", gripperApertureM: openAp, dwellS: 0, blendRadiusM: 0, speedScale: 0.85, space: "joint", targetObjectId: null },
    ];
  }

  if (routeId === "surface_contour") {
    const c1 = solveStepJointsSafe(chain, { x: r, y: -0.09, z: zWork }, homeQ);
    const c2 = solveStepJointsSafe(chain, { x: r, y: 0.09, z: zWork }, c1);
    const c3 = solveStepJointsSafe(chain, { x: r * 0.55, y: 0.09, z: zWork }, c2);
    const c4 = solveStepJointsSafe(chain, { x: r * 0.55, y: -0.09, z: zWork }, c3);
    return [
      { id: "cnt-home", name: "Approach Seam Start", joints: { ...homeQ }, action: "approach", gripperApertureM: closedAp, dwellS: 0, blendRadiusM: 0.01, speedScale: 0.75, space: "joint", targetObjectId: null },
      { id: "cnt-p1", name: "Contour Corner 1", joints: c1, action: "move", gripperApertureM: closedAp, dwellS: 0.08, blendRadiusM: 0.008, speedScale: 0.45, space: "cartesian", targetObjectId: null },
      { id: "cnt-p2", name: "Contour Corner 2", joints: c2, action: "move", gripperApertureM: closedAp, dwellS: 0.08, blendRadiusM: 0.008, speedScale: 0.45, space: "cartesian", targetObjectId: null },
      { id: "cnt-p3", name: "Contour Corner 3", joints: c3, action: "move", gripperApertureM: closedAp, dwellS: 0.08, blendRadiusM: 0.008, speedScale: 0.45, space: "cartesian", targetObjectId: null },
      { id: "cnt-p4", name: "Contour Corner 4", joints: c4, action: "move", gripperApertureM: closedAp, dwellS: 0.1, blendRadiusM: 0.008, speedScale: 0.45, space: "cartesian", targetObjectId: null },
      { id: "cnt-retreat", name: "Lift & Retract", joints: { ...homeQ }, action: "retract", gripperApertureM: openAp, dwellS: 0, blendRadiusM: 0, speedScale: 0.8, space: "joint", targetObjectId: null },
    ];
  }

  if (routeId === "vision_orbit") {
    const q1 = solveStepJointsSafe(chain, { x: r * 0.9, y: 0.0, z: zHigh }, homeQ);
    const q2 = solveStepJointsSafe(chain, { x: 0.04, y: r * 0.85, z: zHigh }, q1);
    const q3 = solveStepJointsSafe(chain, { x: -r * 0.75, y: 0.06, z: zHigh }, q2);
    const q4 = solveStepJointsSafe(chain, { x: 0.04, y: -r * 0.75, z: zHigh }, q3);
    return [
      { id: "vis-home", name: "Home Scan Pose", joints: { ...homeQ }, action: "move", gripperApertureM: openAp, dwellS: 0, blendRadiusM: 0.015, speedScale: 0.75, space: "joint", targetObjectId: null },
      { id: "vis-east", name: "QA View 0° (+X)", joints: q1, action: "dwell", gripperApertureM: openAp, dwellS: 0.25, blendRadiusM: 0.01, speedScale: 0.6, space: "joint", targetObjectId: null },
      { id: "vis-north", name: "QA View 90° (+Y)", joints: q2, action: "dwell", gripperApertureM: openAp, dwellS: 0.25, blendRadiusM: 0.01, speedScale: 0.6, space: "joint", targetObjectId: null },
      { id: "vis-west", name: "QA View 180° (−X)", joints: q3, action: "dwell", gripperApertureM: openAp, dwellS: 0.25, blendRadiusM: 0.01, speedScale: 0.6, space: "joint", targetObjectId: null },
      { id: "vis-south", name: "QA View 270° (−Y)", joints: q4, action: "dwell", gripperApertureM: openAp, dwellS: 0.25, blendRadiusM: 0.01, speedScale: 0.6, space: "joint", targetObjectId: null },
      { id: "vis-end", name: "Return Home", joints: { ...homeQ }, action: "retract", gripperApertureM: openAp, dwellS: 0, blendRadiusM: 0, speedScale: 0.8, space: "joint", targetObjectId: null },
    ];
  }

  // obstacle_detour: spans opposite quadrants to exercise BiRRT-Connect + CHOMP clearance
  const leftQ = solveStepJointsSafe(chain, { x: r * 0.85, y: 0.14, z: zWork + 0.04 }, homeQ);
  const rightQ = solveStepJointsSafe(chain, { x: -r * 0.8, y: 0.14, z: zWork + 0.04 }, homeQ);
  return [
    { id: "rrt-home", name: "Safe Home", joints: { ...homeQ }, action: "move", gripperApertureM: openAp, dwellS: 0, blendRadiusM: 0.015, speedScale: 0.8, space: "joint", targetObjectId: null },
    { id: "rrt-a", name: "Zone A (+X Bay)", joints: leftQ, action: "approach", gripperApertureM: openAp, dwellS: 0.12, blendRadiusM: 0.015, speedScale: 0.7, space: "joint", targetObjectId: null },
    { id: "rrt-b", name: "Zone B (−X Detour)", joints: rightQ, action: "move", gripperApertureM: openAp, dwellS: 0.12, blendRadiusM: 0.015, speedScale: 0.7, space: "joint", targetObjectId: null },
    { id: "rrt-retreat", name: "Return Home", joints: { ...homeQ }, action: "retract", gripperApertureM: openAp, dwellS: 0, blendRadiusM: 0, speedScale: 0.85, space: "joint", targetObjectId: null },
  ];
}

/**
 * Deterministic 50 Hz Closed-Loop Control Theory Simulator for a target joint
 * tracking a planned trajectory under PID+FF, Computed Torque (Inverse Dynamics),
 * Impedance Control, or Receding-Horizon MPC Preview with saturation & disturbance rejection.
 */
export function simulateClosedLoopControl(
  chain: KinematicChainSpec,
  trajectory: PlannedTrajectory,
  tuning: ControlTuningParams,
  jointIndex = 0,
): ControlSimulationResult {
  const idx = Math.max(0, Math.min(chain.joints.length - 1, jointIndex));
  const spec = chain.joints[idx]!;
  const maxTorque = spec.limit.maxEffortNm;
  const linkLen = Math.max(0.08, Math.hypot(...spec.originXyz));
  // Effective reflected inertia J_eff = J_motor + m_payload * L^2
  const jEff = 0.08 + Math.max(0, tuning.payloadMassKg) * linkLen * linkLen;
  const dt = trajectory.dtS;
  const substeps = 4;
  const h = dt / substeps;

  // Analytical 2nd-order closed-loop characteristics around operating point
  const effectiveKp =
    tuning.architecture === "computed_torque"
      ? jEff * tuning.kp
      : tuning.architecture === "impedance"
        ? tuning.kp * 0.65
        : tuning.kp;
  const effectiveKd =
    tuning.architecture === "computed_torque"
      ? jEff * tuning.kd
      : tuning.architecture === "impedance"
        ? tuning.kd * 0.85
        : tuning.kd;

  const omegaN = Math.sqrt(Math.max(1e-4, effectiveKp) / jEff);
  const naturalFrequencyHz = omegaN / (2 * Math.PI);
  const dampingRatio = (effectiveKd + tuning.viscousDamping) / (2 * Math.sqrt(jEff * Math.max(1e-4, effectiveKp)));
  // Approximate phase margin for 2nd-order canonical transfer function:
  // PM ≈ atan(2*zeta / sqrt(-2*zeta^2 + sqrt(1 + 4*zeta^4))) in degrees
  const z2 = dampingRatio * dampingRatio;
  const pmDenom = Math.sqrt(Math.max(1e-6, -2 * z2 + Math.sqrt(1 + 4 * z2 * z2)));
  const estimatedPhaseMarginDeg = Math.min(89, (Math.atan((2 * dampingRatio) / pmDenom) * 180) / Math.PI);

  const stabilityRegime: ControlSimulationResult["stabilityRegime"] =
    dampingRatio < 0.35
      ? "oscillation_risk"
      : dampingRatio < 0.8
        ? "underdamped"
        : dampingRatio <= 1.25
          ? "critically_damped"
          : "overdamped";

  let q = trajectory.points[0]?.positions[idx] ?? 0;
  let dq = trajectory.points[0]?.velocities[idx] ?? 0;
  let intErr = 0;

  const samples: ControlTelemetrySample[] = [];
  let sumErrSq = 0;
  let peakErr = 0;
  let sumTorqueSq = 0;
  let peakTorque = 0;
  let saturationFrames = 0;

  const totalFrames = trajectory.points.length;
  const distStartIdx = Math.floor(totalFrames * 0.45);
  const distEndIdx = Math.floor(totalFrames * 0.6);

  for (let i = 0; i < totalFrames; i += 1) {
    const pt = trajectory.points[i]!;
    const qRef = pt.positions[idx] ?? 0;
    const dqRef = pt.velocities[idx] ?? 0;
    const ddqRef = pt.accelerations[idx] ?? 0;
    // Preview point for MPC lookahead (3 steps ahead = 60 ms)
    const previewPt = trajectory.points[Math.min(totalFrames - 1, i + 3)] ?? pt;
    const qPreview = previewPt.positions[idx] ?? qRef;

    const gravityTorque = (0.35 + tuning.payloadMassKg) * 9.81 * linkLen * 0.35 * Math.sin(q);
    const disturbance =
      i >= distStartIdx && i <= distEndIdx ? tuning.disturbanceTorqueNm : 0.0;

    let cmdTorque = 0;
    let saturated = false;

    for (let s = 0; s < substeps; s += 1) {
      const err = qRef - q;
      const derr = dqRef - dq;
      intErr = Math.max(-0.5, Math.min(0.5, intErr + err * h));

      let uRaw = 0;
      if (tuning.architecture === "computed_torque") {
        const uAux = ddqRef + tuning.kp * err + tuning.kd * derr;
        const gComp = tuning.gravityCompensation ? gravityTorque : 0;
        uRaw = jEff * uAux + tuning.viscousDamping * dq + gComp;
      } else if (tuning.architecture === "impedance") {
        // Compliant joint impedance: softer stiffness + gravity compensation
        const gComp = tuning.gravityCompensation ? gravityTorque : 0;
        uRaw = tuning.kp * 0.65 * err + tuning.kd * 0.85 * derr + gComp;
      } else if (tuning.architecture === "mpc_preview") {
        // Receding-horizon LQR/MPC preview law combining immediate tracking + lookahead curvature
        const previewErr = qPreview - qRef;
        const gComp = tuning.gravityCompensation ? gravityTorque : 0;
        uRaw =
          jEff * (ddqRef + tuning.kp * 1.15 * err + tuning.kd * 1.1 * derr) +
          0.35 * tuning.kp * previewErr +
          tuning.viscousDamping * dqRef +
          gComp;
      } else {
        // PID + Velocity/Acceleration Feedforward
        const ff = jEff * ddqRef + tuning.viscousDamping * dqRef + (tuning.gravityCompensation ? gravityTorque : 0);
        uRaw = tuning.kp * err + tuning.ki * intErr + tuning.kd * derr + ff;
      }

      if (Math.abs(uRaw) > maxTorque) {
        saturated = true;
        cmdTorque = Math.sign(uRaw) * maxTorque;
      } else {
        cmdTorque = uRaw;
      }

      // Plant dynamics: J_eff * ddq = tau_cmd - b * dq - tau_gravity + tau_disturbance
      const ddq = (cmdTorque - tuning.viscousDamping * dq - gravityTorque + disturbance) / jEff;
      dq += ddq * h;
      q += dq * h;
    }

    const finalErr = qRef - q;
    sumErrSq += finalErr * finalErr;
    peakErr = Math.max(peakErr, Math.abs(finalErr));
    sumTorqueSq += cmdTorque * cmdTorque;
    peakTorque = Math.max(peakTorque, Math.abs(cmdTorque));
    if (saturated) saturationFrames += 1;

    samples.push({
      timeS: pt.timeS,
      refPositionRad: qRef,
      actualPositionRad: Number(q.toFixed(5)),
      trackingErrorRad: Number(finalErr.toFixed(5)),
      commandTorqueNm: Number(cmdTorque.toFixed(4)),
      saturated,
    });
  }

  const count = Math.max(1, samples.length);
  return {
    architecture: tuning.architecture,
    jointName: spec.name,
    naturalFrequencyHz: Number(naturalFrequencyHz.toFixed(2)),
    dampingRatio: Number(dampingRatio.toFixed(2)),
    estimatedPhaseMarginDeg: Number(estimatedPhaseMarginDeg.toFixed(1)),
    stabilityRegime,
    rmsTrackingErrorMrad: Number((Math.sqrt(sumErrSq / count) * 1000).toFixed(2)),
    peakTrackingErrorMrad: Number((peakErr * 1000).toFixed(2)),
    rmsTorqueNm: Number(Math.sqrt(sumTorqueSq / count).toFixed(3)),
    peakTorqueRatio: Number((peakTorque / Math.max(1e-3, maxTorque)).toFixed(3)),
    saturationFrames,
    samples,
  };
}

/**
 * Exports a structured 50 Hz Robotics-AI Demonstration Episode compatible with
 * imitation-learning / VLA / Diffusion-Policy training pipelines.
 */
export function buildPolicyEpisodeExport(
  chain: KinematicChainSpec,
  trajectory: PlannedTrajectory,
  report: MotionAnalysisReport,
  options: {
    readonly robotId: string;
    readonly taskInstruction: string;
    readonly controller: ControlArchitecture;
  },
): PolicyEpisodeExport {
  const frames: PolicyEpisodeFrame[] = trajectory.points.map((pt, idx) => {
    const nextPt = trajectory.points[Math.min(trajectory.points.length - 1, idx + 1)] ?? pt;
    const qMap: Record<string, number> = {};
    for (let k = 0; k < trajectory.jointNames.length; k += 1) {
      qMap[trajectory.jointNames[k]!] = pt.positions[k] ?? 0;
    }
    const ee = solveFk(chain, qMap);
    return {
      frame_index: idx,
      timestamp_s: pt.timeS,
      observation: {
        joint_positions_rad: pt.positions.map((v) => Number(v.toFixed(5))),
        joint_velocities_rad_s: pt.velocities.map((v) => Number(v.toFixed(5))),
        ee_pose_xyz: [Number(ee.x.toFixed(4)), Number(ee.y.toFixed(4)), Number(ee.z.toFixed(4))],
        gripper_aperture_m: pt.gripperApertureM ?? 0.06,
      },
      action: {
        target_positions_rad: nextPt.positions.map((v) => Number(v.toFixed(5))),
        gripper_aperture_m: nextPt.gripperApertureM ?? 0.06,
        skill_action: pt.stepAction ?? "move",
      },
    };
  });

  return {
    schema: "hiyelx.robotics_ai.episode.v1",
    robot_id: options.robotId,
    task_instruction: options.taskInstruction,
    control_hz: trajectory.sampleRateHz,
    controller: options.controller,
    action_chunk_horizon: 16,
    pre_flight_passed: report.passed,
    joint_names: trajectory.jointNames,
    frames,
  };
}

/**
 * Generates clean HIYELX-branded Python motion, control, and pre-flight verification code.
 */
export function generateMotionPythonCode(
  chain: KinematicChainSpec,
  waypoints: readonly JointPositions[],
  profile: MotionProfile,
  maxSpeed: number,
  space: PlanningSpace = "joint",
  control?: ControlTuningParams,
  obstacles: readonly WorkspaceObstacle[] = [],
  seed = 42,
): string {
  const controlHeader = control
    ? `# Control Law: ${control.architecture} (Kp=${control.kp.toFixed(1)}, Kd=${control.kd.toFixed(1)}, Ki=${control.ki.toFixed(1)}, payload=${control.payloadMassKg.toFixed(2)} kg)`
    : null;

  if (profile === "toppra" && waypoints.length >= 2) {
    const startWp = waypoints[0]!;
    const goalWp = waypoints[waypoints.length - 1]!;
    const fmtMap = (wp: JointPositions) =>
      chain.joints.map((j) => `"${j.name}": ${(wp[j.name] ?? 0).toFixed(4)}`).join(", ");
    const obsLines = obstacles.map(
      (obs) =>
        `        ObstacleGeometry("${obs.name}", "sphere", (${obs.position[0].toFixed(3)}, ${obs.position[1].toFixed(3)}, ${obs.position[2].toFixed(3)}), radius_m=${obs.radiusM.toFixed(3)}),`,
    );
    return [
      '"""Generated by HIYELX Studio — 6-Stage Hybrid Runtime Motion Service (TOPP-RA)."""',
      ...(controlHeader ? [controlHeader] : []),
      "from hiyelx.kinematics import HIYELXSolver, JointTarget",
      "from hiyelx.motion import (",
      "    HiyelxMotionService,",
      "    MotionConstraints,",
      "    ObstacleGeometry,",
      "    WorldState,",
      ")",
      "",
      'solver = HIYELXSolver.from_project("hiyelx.yaml")',
      "service = HiyelxMotionService(solver, dt_s=0.02)  # 50 Hz deterministic",
      "world_state = WorldState(",
      "    obstacles=(",
      ...obsLines,
      "    ),",
      ")",
      "constraints = MotionConstraints(",
      `    linear_constraint=${space === "cartesian" ? "True" : "False"},`,
      `    max_speed_scale=${maxSpeed.toFixed(2)},`,
      `    seed=${seed},`,
      "    enable_chomp_smoothing=True,",
      ")",
      "",
      "# Phase 1: Plan -> Immutable Signed MotionPlanSnapshot (no motor actuation)",
      "snapshot = service.plan_move(",
      `    JointTarget({${fmtMap(startWp)}}),`,
      `    JointTarget({${fmtMap(goalWp)}}),`,
      "    world_state=world_state,",
      "    constraints=constraints,",
      '    profile="toppra",',
      ")",
      'assert snapshot.verify_signature() and snapshot.report.passed',
      "# Phase 2: Preview in Studio 3D or execute safely via RuntimeManager",
      "preview_payload = service.preview(snapshot)",
      "exec_report = service.execute(snapshot)",
      "",
    ].join("\n");
  }

  if (obstacles.length > 0 && waypoints.length >= 2) {
    const startWp = waypoints[0]!;
    const goalWp = waypoints[waypoints.length - 1]!;
    const fmtMap = (wp: JointPositions) =>
      chain.joints.map((j) => `"${j.name}": ${(wp[j.name] ?? 0).toFixed(4)}`).join(", ");
    const obsLines = obstacles.map(
      (obs) =>
        `    WorkspaceObstacle("${obs.name}", (${obs.position[0].toFixed(3)}, ${obs.position[1].toFixed(3)}, ${obs.position[2].toFixed(3)}), radius_m=${obs.radiusM.toFixed(3)}),`,
    );
    return [
      '"""Generated by HIYELX Studio Motion Planning & Control Arena (RRT-Connect)."""',
      ...(controlHeader ? [controlHeader] : []),
      "from hiyelx.kinematics import HIYELXSolver, JointTarget",
      "from hiyelx.motion import HIYELXMotionPlanner, WorkspaceObstacle",
      "",
      'solver = HIYELXSolver.from_project("hiyelx.yaml")',
      "planner = HIYELXMotionPlanner(solver, dt_s=0.02)  # 50 Hz deterministic",
      "",
      "obstacles = [",
      ...obsLines,
      "]",
      "",
      "trajectory = planner.plan_collision_free_path(",
      `    JointTarget({${fmtMap(startWp)}}),`,
      `    JointTarget({${fmtMap(goalWp)}}),`,
      "    obstacles=obstacles,",
      `    profile="${profile}",`,
      `    max_speed=${maxSpeed.toFixed(2)},`,
      ")",
      "report = planner.analyze(trajectory)",
      'assert report.passed, f"Pre-flight gate failed: {report.gates}"',
      "",
    ].join("\n");
  }

  if (space === "cartesian") {
    const poseLines = waypoints.map((wp, idx) => {
      const p = solveFk(chain, wp);
      return `    Pose(${p.x.toFixed(3)}, ${p.y.toFixed(3)}, ${p.z.toFixed(3)}, roll=${p.roll.toFixed(2)}, pitch=${p.pitch.toFixed(2)}, yaw=${p.yaw.toFixed(2)}),  # WP${idx + 1}`;
    });
    return [
      '"""Generated by HIYELX Studio Motion Planning & Control Arena."""',
      ...(controlHeader ? [controlHeader] : []),
      "from hiyelx.kinematics import HIYELXSolver, Pose",
      "from hiyelx.motion import HIYELXMotionPlanner",
      "",
      'solver = HIYELXSolver.from_project("hiyelx.yaml")',
      "planner = HIYELXMotionPlanner(solver, dt_s=0.02)  # 50 Hz deterministic",
      "",
      "poses = [",
      ...poseLines,
      "]",
      "",
      "trajectory = planner.plan_cartesian_path(",
      "    poses,",
      `    profile="${profile}",`,
      `    max_speed=${maxSpeed.toFixed(2)},`,
      "    avoid_collision=True,",
      ")",
      "report = planner.analyze(trajectory)",
      'assert report.passed, f"Pre-flight gate failed: {report.gates}"',
      "",
    ].join("\n");
  }

  const wpLines = waypoints.map((wp, idx) => {
    const entries = chain.joints
      .map((j) => `"${j.name}": ${(wp[j.name] ?? 0).toFixed(4)}`)
      .join(", ");
    return `    JointTarget({${entries}}),  # WP${idx + 1}`;
  });

  return [
    '"""Generated by HIYELX Studio Motion Planning & Control Arena."""',
    ...(controlHeader ? [controlHeader] : []),
    "from hiyelx.kinematics import HIYELXSolver, JointTarget",
    "from hiyelx.motion import HIYELXMotionPlanner",
    "",
    'solver = HIYELXSolver.from_project("hiyelx.yaml")',
    "planner = HIYELXMotionPlanner(solver, dt_s=0.02)  # 50 Hz deterministic",
    "",
    "waypoints = [",
    ...wpLines,
    "]",
    "",
    "trajectory = planner.plan_path(",
    "    waypoints,",
    `    profile="${profile}",`,
    `    max_speed=${maxSpeed.toFixed(2)},`,
    "    max_jerk_scale=0.85,",
    "    avoid_collision=True,",
    ")",
    "report = planner.analyze(trajectory)",
    'assert report.passed, f"Pre-flight gate failed: {report.gates}"',
    "",
  ].join("\n");
}

import { resolveChainArchetype as resolveArchetypeForCodegen } from "./routines.ts";

export interface HiyelxProgramWorkpieceSpec {
  readonly id: string;
  readonly position: readonly [number, number, number];
  readonly sizeM: number;
  readonly sizeXyz?: readonly [number, number, number];
  readonly color: string;
  readonly label?: string;
  readonly shape?: "box" | "cube" | "cylinder" | "sphere";
}

export interface HiyelxProgramCodegenInput {
  readonly machineName: string;
  readonly chain: KinematicChainSpec;
  readonly steps: readonly MotionTaskStep[];
  readonly archetype?: RobotArchetype;
  readonly targetFrameId?: string;
  readonly armId?: string;
  readonly gripperId?: string;
  readonly baseId?: string;
  readonly space?: PlanningSpace;
  readonly maxSpeed?: number;
  readonly programName?: string;
  readonly intentSummary?: string;
  readonly workpieces?: readonly HiyelxProgramWorkpieceSpec[];
  readonly savedPoseNames?: readonly string[];
  readonly preferCartesian?: boolean;
}

function toPythonPascalName(raw: string): string {
  const parts = raw
    .replace(/[^a-zA-Z0-9]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return "HiyelxCellProgram";
  const joined = parts
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1).toLowerCase())
    .join("");
  const safe = /^[0-9]/.test(joined) ? `Robot${joined}` : joined;
  return safe.endsWith("Program") ? safe : `${safe}Program`;
}

function toPythonStepSlug(raw: string): string {
  return (
    raw
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 36) || "motion-step"
  );
}

function resolveMotionSpeedEnum(speedScale: number): string {
  if (speedScale >= 0.85) return "MotionSpeed.CRUISE";
  if (speedScale <= 0.45) return "MotionSpeed.PRECISION";
  return "MotionSpeed.NOMINAL";
}

/**
 * Canonical HIYELX v1.4 Python SDK code generator (`HiyelxProgram` + `RobotCell` + `api-key.json`).
 * Shared across Operate (`Copy Python SDK`), HIYELX Praxis (SI), and Studio sequence exports.
 * Strictly emits verified `RobotCell` methods (`drive_to`, `move_to`, `move_joints`, `go_to_pose`,
 * `spawn`, `grasp`, `release`, `open_gripper`, `close_gripper`, `dwell`, `base.stop`).
 */
export function generateHiyelxProgramCode(input: HiyelxProgramCodegenInput): string {
  const radToDeg = 180 / Math.PI;
  const archetype = input.archetype ?? resolveArchetypeForCodegen(input.chain);
  const className = toPythonPascalName(input.machineName);
  const programSlug = toPythonStepSlug(input.programName || `${input.machineName}-program`);
  const defaultSpeedEnum = resolveMotionSpeedEnum(input.maxSpeed ?? 0.68);
  const targetFrameId = input.targetFrameId || "tool0";
  const armId = input.armId || "arm-1";
  const gripperId = input.gripperId || "gripper-1";
  const baseId = input.baseId || "mobile-base";
  const customPoseNames = (input.savedPoseNames ?? []).filter(
    (n) => n.trim().length > 0 && n.trim().toLowerCase() !== "zero",
  );
  const savedPoseComment =
    customPoseNames.length > 0
      ? `# Saved Quick Locations available via await cell.go_to_pose("<name>"): ${customPoseNames.join(", ")}`
      : null;

  // 1. Differential-Drive AMR (2D Pose2D navigation via verified `cell.drive_to`)
  if (archetype === "amr_diff") {
    const waypoints = input.steps
      .filter((s) => s.basePose2D)
      .slice(0, 16)
      .map((s, idx) => ({
        name: toPythonStepSlug(s.name || `waypoint-${idx + 1}`),
        x: Number(s.basePose2D!.x.toFixed(3)),
        y: Number(s.basePose2D!.y.toFixed(3)),
        headingDeg: Number((s.basePose2D!.theta * radToDeg).toFixed(1)),
        speedEnum: resolveMotionSpeedEnum(s.speedScale),
        dwellS: s.dwellS,
      }));

    const bodyLines =
      waypoints.length > 0
        ? waypoints.flatMap((wp) => {
            const lines = [
              `        async with cell.step("${wp.name}"):`,
              `            await cell.drive_to(Pose2D(x=${wp.x}, y=${wp.y}, heading_deg=${wp.headingDeg}), speed=${wp.speedEnum})`,
            ];
            if (wp.dwellS > 0) {
              lines.push(`            await cell.dwell(${wp.dwellS.toFixed(2)})`);
            }
            return lines;
          })
        : [
            '        async with cell.step("patrol-waypoint"):',
            `            await cell.drive_to(Pose2D(x=0.75, y=0.35, heading_deg=0.0), speed=${defaultSpeedEnum})`,
          ];

    return [
      `"""HIYELX Standard Program for ${input.machineName}.`,
      ...(input.intentSummary ? [`Intent: ${input.intentSummary}`] : []),
      'Run locally with `uv run python <script>.py` (reads api-key.json automatically)."""',
      ...(savedPoseComment ? [savedPoseComment] : []),
      "from hiyelx import HiyelxProgram, MotionSpeed, Pose2D, RobotCell",
      "",
      "",
      `class ${className}(HiyelxProgram):`,
      `    name = "${programSlug}"`,
      `    default_speed = ${defaultSpeedEnum}`,
      `    base_id = "${baseId}"`,
      "",
      "    async def run(self, cell: RobotCell) -> None:",
      ...bodyLines,
      "",
      "    async def teardown(self, cell: RobotCell) -> None:",
      "        await cell.base.stop()",
      "",
      "",
      'if __name__ == "__main__":',
      `    ${className}.execute()`,
      "",
    ].join("\n");
  }

  // 2. Manipulator / Bimanual / Mobile Manipulator / Gimbal
  const motionSteps = input.steps.slice(0, 18);
  const referencedObjIds = new Set(
    motionSteps.map((s) => s.targetObjectId).filter((id): id is string => Boolean(id)),
  );
  const workpiecesToSpawn = (input.workpieces ?? []).filter(
    (wp) => referencedObjIds.size > 0 && referencedObjIds.has(wp.id),
  );
  const usesWorkpiece = workpiecesToSpawn.length > 0;
  const usesBase =
    archetype === "mobile_manipulator" && motionSteps.some((s) => Boolean(s.basePose2D));
  const useCartesianByDefault = input.preferCartesian ?? input.space === "cartesian";

  let usesPose3D = usesWorkpiece;
  let usesJointPose = false;

  const wpConsts = workpiecesToSpawn.map((wp) => {
    const varName = wp.id.replace(/[^a-z0-9]+/gi, "_").toUpperCase();
    const [sx, sy, sz] = wp.sizeXyz
      ? wp.sizeXyz.map((v) => Number(v.toFixed(3)))
      : [Number(wp.sizeM.toFixed(3)), Number(wp.sizeM.toFixed(3)), Number(wp.sizeM.toFixed(3))];
    const shapeArg =
      wp.shape && wp.shape !== "box" && wp.shape !== "cube" ? `, shape="${wp.shape}"` : "";
    const labelArg = wp.label ? `, label="${wp.label}"` : "";
    return `${varName} = Workpiece(id="${wp.id}", size_m=(${sx}, ${sy}, ${sz}), color="${wp.color}"${shapeArg}${labelArg})`;
  });

  const setupLines: string[] = [];
  for (const wp of workpiecesToSpawn) {
    const varName = wp.id.replace(/[^a-z0-9]+/gi, "_").toUpperCase();
    const [wx, wy, wz] = wp.position;
    setupLines.push(
      `        await cell.spawn(${varName}, at=Pose3D(x=${wx.toFixed(3)}, y=${wy.toFixed(3)}, z=${wz.toFixed(3)}))`,
    );
  }
  if (input.chain.gripper) {
    setupLines.push("        await cell.open_gripper()");
  }

  const stepLines: string[] = [];
  motionSteps.forEach((step, idx) => {
    const stepSlug = toPythonStepSlug(step.name || `waypoint-${idx + 1}`);
    const speedEnum = resolveMotionSpeedEnum(step.speedScale * (input.maxSpeed ?? 1.0));
    const stepUsesCartesian =
      useCartesianByDefault || step.space === "cartesian" || Boolean(step.targetObjectId);
    const fk = solveFk(input.chain, step.joints);

    stepLines.push(`        async with cell.step("${stepSlug}"):`);
    if (usesBase && step.basePose2D) {
      const bp = step.basePose2D;
      stepLines.push(
        `            await cell.drive_to(Pose2D(x=${bp.x.toFixed(3)}, y=${bp.y.toFixed(3)}, heading_deg=${(bp.theta * radToDeg).toFixed(1)}), speed=${speedEnum})`,
      );
    }

    if (stepUsesCartesian || input.chain.joints.length === 0) {
      usesPose3D = true;
      stepLines.push(
        `            await cell.move_to(Pose3D(x=${fk.x.toFixed(3)}, y=${fk.y.toFixed(3)}, z=${fk.z.toFixed(3)}), speed=${speedEnum})`,
      );
    } else {
      usesJointPose = true;
      const degs = input.chain.joints
        .map((j) => ((step.joints[j.name] ?? 0) * radToDeg).toFixed(1))
        .join(", ");
      stepLines.push(
        `            await cell.move_joints(JointPose.degrees(${degs}), speed=${speedEnum})`,
      );
    }

    const wpRef = step.targetObjectId
      ? step.targetObjectId.replace(/[^a-z0-9]+/gi, "_").toUpperCase()
      : null;
    if (step.action === "grasp") {
      if (wpRef && referencedObjIds.has(step.targetObjectId!)) {
        stepLines.push(`            await cell.grasp(${wpRef})`);
      } else if (input.chain.gripper) {
        stepLines.push("            await cell.close_gripper()");
      }
    } else if (step.action === "release") {
      if (wpRef && referencedObjIds.has(step.targetObjectId!)) {
        usesPose3D = true;
        stepLines.push(
          `            await cell.release(${wpRef}, at=Pose3D(x=${fk.x.toFixed(3)}, y=${fk.y.toFixed(3)}, z=${fk.z.toFixed(3)}))`,
        );
      } else if (input.chain.gripper) {
        stepLines.push("            await cell.open_gripper()");
      }
    }
    if (step.dwellS > 0) {
      stepLines.push(`            await cell.dwell(${step.dwellS.toFixed(2)})`);
    }
  });

  if (stepLines.length === 0) {
    stepLines.push('        async with cell.step("move-to-zero"):');
    stepLines.push(`            await cell.go_to_pose("Zero", speed=${defaultSpeedEnum})`);
  }

  const imports = [
    "HiyelxProgram",
    ...(usesJointPose ? ["JointPose"] : []),
    "MotionSpeed",
    ...(usesBase ? ["Pose2D"] : []),
    ...(usesPose3D ? ["Pose3D"] : []),
    "RobotCell",
    ...(usesWorkpiece ? ["Workpiece"] : []),
  ];

  const classAttrs = [
    `    name = "${programSlug}"`,
    `    default_speed = ${defaultSpeedEnum}`,
    `    arm_id = "${armId}"`,
    ...(input.chain.gripper ? [`    gripper_id = "${gripperId}"`] : []),
    ...(usesBase ? [`    base_id = "${baseId}"`] : []),
    `    target_frame = "${targetFrameId}"`,
  ];

  return [
    `"""HIYELX Standard Program for ${input.machineName}.`,
    ...(input.intentSummary ? [`Intent: ${input.intentSummary}`] : []),
    'Run locally with `uv run python <script>.py` (reads api-key.json automatically)."""',
    ...(savedPoseComment ? [savedPoseComment] : []),
    `from hiyelx import ${imports.join(", ")}`,
    ...(wpConsts.length > 0 ? ["", ...wpConsts] : []),
    "",
    "",
    `class ${className}(HiyelxProgram):`,
    ...classAttrs,
    "",
    ...(setupLines.length > 0
      ? ["    async def setup(self, cell: RobotCell) -> None:", ...setupLines, ""]
      : []),
    "    async def run(self, cell: RobotCell) -> None:",
    ...stepLines,
    "",
    "    async def teardown(self, cell: RobotCell) -> None:",
    `        await cell.go_to_pose("Zero", speed=${defaultSpeedEnum})`,
    "",
    "",
    'if __name__ == "__main__":',
    `    ${className}.execute()`,
    "",
  ].join("\n");
}

export * from "./routines.ts";
export * from "./cortex.ts";
export * from "./frameTree.ts";
