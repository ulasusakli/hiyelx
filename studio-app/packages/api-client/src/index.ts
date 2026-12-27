import { z } from "zod";
import {
  computeReconnectDelayMs,
  parseSseEvents,
  structuredLogRecordSchema,
  telemetryFrameSchema,
  type StructuredLogRecord,
  type TelemetryFrame,
} from "@hiyelx/telemetry";

export const CAPABILITY_HEADER = "X-HIYELX-Studio-Capability" as const;
const LOOPBACK_ORIGIN_RE = /^http:\/\/127\.0\.0\.1:([0-9]{1,5})$/;
const CAPABILITY_RE = /^[A-Za-z0-9_-]{43}$/;
const SESSION_ID_RE = /^[a-z0-9][a-z0-9_-]{0,47}$/;
const RUN_ID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export class StudioApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "StudioApiError";
    this.status = status;
    this.code = code;
  }
}

export function assertLoopbackOrigin(origin: string): string {
  const match = LOOPBACK_ORIGIN_RE.exec(origin.trim());
  if (match === null) {
    throw new StudioApiError(
      0,
      "invalid_origin",
      "Studio Host origin must strictly match http://127.0.0.1:<port>.",
    );
  }
  const port = Number(match[1]);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new StudioApiError(0, "invalid_origin", "Studio Host port is out of range (1..65535).");
  }
  return `http://127.0.0.1:${port}`;
}

export function assertCapabilityToken(token: string): string {
  const trimmed = token.trim();
  if (!CAPABILITY_RE.test(trimmed)) {
    throw new StudioApiError(
      0,
      "invalid_capability",
      "Capability token must be a 43-character base64url secret.",
    );
  }
  return trimmed;
}

export function assertSessionId(session: string): string {
  if (!SESSION_ID_RE.test(session)) {
    throw new StudioApiError(0, "invalid_request", `Invalid session id "${session}".`);
  }
  return session;
}

export function assertRunId(runId: string): string {
  if (!RUN_ID_RE.test(runId)) {
    throw new StudioApiError(0, "invalid_request", `Invalid run id "${runId}".`);
  }
  return runId;
}

export function parseStudioLaunchUrl(launchUrl: string): {
  readonly origin: string;
  readonly capability: string;
} {
  let parsed: URL;
  try {
    parsed = new URL(launchUrl.trim());
  } catch {
    throw new StudioApiError(0, "invalid_launch_url", "Launch URL could not be parsed.");
  }
  const origin = assertLoopbackOrigin(parsed.origin);
  const hash = parsed.hash;
  if (!hash.startsWith("#capability=")) {
    throw new StudioApiError(
      0,
      "invalid_capability",
      "Launch URL must include #capability=<token>.",
    );
  }
  const capability = assertCapabilityToken(hash.slice("#capability=".length));
  return { origin, capability };
}

export const hostMetaSchema = z
  .object({
    app_version: z.string().min(1),
    host_version: z.literal("1"),
    ready: z.literal(true),
    schema_version: z.literal("1"),
  })
  .strict();

export const runtimeInfoSchema = z
  .object({
    package_version: z.string().min(1),
    registered_models: z.array(
      z
        .object({
          capabilities: z.array(z.string().min(1)),
          category: z.string().min(1),
          model: z.string().min(1),
        })
        .strict(),
    ),
    schema_version: z.literal("1"),
    supported_config_schemas: z.array(z.string().min(1)).min(1),
  })
  .strict();

export const sessionsResponseSchema = z
  .object({
    schema_version: z.literal("1"),
    sessions: z.array(z.string().regex(SESSION_ID_RE)),
  })
  .strict();

export const replayResourceStateSchema = z
  .object({
    identity: z.string().min(1),
    lifecycle_state: z.string().nullable(),
    health_status: z.string().nullable(),
    last_event_type: z.string().min(1),
    last_outcome: z.string().min(1),
  })
  .strict();

export const replayRunSummarySchema = z
  .object({
    run_id: z.string().regex(RUN_ID_RE),
    session_id: z.string().min(1),
    started_at: z.string().min(1),
    ended_at: z.string().nullable(),
    result: z.string().nullable(),
    stop_reason: z.string().nullable(),
    platform: z.string().min(1),
    package_version: z.string().min(1),
    event_count: z.number().int().nonnegative(),
    duration_ms: z.number().nonnegative(),
    machine_id: z.string().min(1).nullable().optional(),
  })
  .strict();

export const historyRunsResponseSchema = z
  .object({
    schema_version: z.literal("1"),
    runs: z.array(replayRunSummarySchema),
  })
  .strict();

export const motionPlanSummarySchema = z
  .object({
    plan_id: z.string().min(1),
    robot_id: z.string().min(1),
    created_at_utc: z.string().min(1),
    seed: z.number().int(),
    profile: z.string().min(1),
    duration_s: z.number().nonnegative(),
    frame_count: z.number().int().nonnegative(),
    passed: z.boolean(),
    status: z.string().min(1),
    signature_sha256: z.string().min(1),
    world_state_digest: z.string().min(1),
    planner_algorithm: z.string().min(1),
  })
  .strict();

export const motionPlansResponseSchema = z
  .object({
    schema_version: z.literal("1"),
    plans: z.array(motionPlanSummarySchema),
  })
  .strict();

export type MotionPlanSummary = z.infer<typeof motionPlanSummarySchema>;

const replayWorldObjectSnapshotSchema = z
  .object({
    id: z.string().min(1),
    parent: z.string().min(1),
    shape: z.enum(["box", "sphere", "cylinder"]),
    position_m: z.tuple([z.number().finite(), z.number().finite(), z.number().finite()]),
    size_m: z.tuple([z.number().finite(), z.number().finite(), z.number().finite()]),
    orientation_ov_deg: z.tuple([
      z.number().finite(),
      z.number().finite(),
      z.number().finite(),
      z.number().finite(),
    ]),
    color: z.string().min(1),
    label: z.string(),
  })
  .strict();

const replayBasePose2DSnapshotSchema = z
  .object({
    x: z.number().finite(),
    y: z.number().finite(),
    theta: z.number().finite(),
  })
  .strict();

export const replayTimelineFrameSchema = z
  .object({
    sequence: z.number().int().nonnegative(),
    offset_ms: z.number().nonnegative(),
    recorded_at: z.string().min(1),
    resource_identity: z.string().nullable(),
    event_type: z.string().min(1),
    outcome: z.string().min(1),
    severity: z.enum(["info", "warning", "error"]),
    summary: z.string().min(1),
    lifecycle_state: z.string().nullable(),
    health_status: z.string().nullable(),
    fault_code: z.string().nullable(),
    active_resources: z.array(replayResourceStateSchema),
    joint_positions_rad: z.record(z.string(), z.number().finite()).optional(),
    gripper_aperture_m: z.number().finite().optional(),
    base_pose_2d: replayBasePose2DSnapshotSchema.optional(),
    world_objects: z.array(replayWorldObjectSnapshotSchema).optional(),
  })
  .strict();

export const replayTimelineSchema = z
  .object({
    schema_version: z.literal("1"),
    run: replayRunSummarySchema,
    total_duration_ms: z.number().nonnegative(),
    fault_count: z.number().int().nonnegative(),
    frames: z.array(replayTimelineFrameSchema),
  })
  .strict();

const hostErrorEnvelopeSchema = z
  .object({
    error: z
      .object({
        code: z.string().min(1),
        message: z.string().min(1),
      })
      .strict(),
    schema_version: z.literal("1"),
  })
  .strict();

export type HostMeta = z.infer<typeof hostMetaSchema>;
export type StudioRuntimeInfo = z.infer<typeof runtimeInfoSchema>;
export type SessionsResponse = z.infer<typeof sessionsResponseSchema>;
export type ReplayResourceState = z.infer<typeof replayResourceStateSchema>;
export type ReplayRunSummary = z.infer<typeof replayRunSummarySchema>;
export type ReplayTimelineFrame = z.infer<typeof replayTimelineFrameSchema>;
export type ReplayTimeline = z.infer<typeof replayTimelineSchema>;

export const simulationEngineCapabilitySchema = z
  .object({
    id: z.enum(["kinematic", "mujoco", "pybullet"]),
    brand_name: z.string().min(1),
    available: z.boolean(),
    version: z.string().nullable(),
    install_command: z.string().nullable(),
  })
  .strict();

export const simulationCapabilitiesResponseSchema = z
  .object({
    schema_version: z.literal("1"),
    default_engine: z.enum(["kinematic", "mujoco", "pybullet"]),
    engines: z.array(simulationEngineCapabilitySchema),
  })
  .strict();

export const forgeJointStateSchema = z
  .object({
    name: z.string().min(1),
    position_rad: z.number(),
    velocity_rad_s: z.number(),
    torque_nm: z.number(),
    max_torque_nm: z.number().positive(),
    saturated: z.boolean(),
  })
  .strict();

export const forgeSensorStateSchema = z
  .object({
    name: z.string().min(1),
    model: z.string().min(1),
    connected: z.boolean(),
    reading: z.array(z.number()),
  })
  .strict();

export const forgeBodyPoseSchema = z
  .object({
    id: z.string().min(1),
    position_xyz: z.tuple([z.number(), z.number(), z.number()]),
    quaternion_wxyz: z.tuple([z.number(), z.number(), z.number(), z.number()]),
    linear_vel_xyz: z.tuple([z.number(), z.number(), z.number()]),
    angular_vel_xyz: z.tuple([z.number(), z.number(), z.number()]),
  })
  .strict();

export const forgeContactSchema = z
  .object({
    body_a: z.string().min(1),
    body_b: z.string().min(1),
    position_xyz: z.tuple([z.number(), z.number(), z.number()]),
    normal_xyz: z.tuple([z.number(), z.number(), z.number()]),
    normal_force_n: z.number().nonnegative(),
    tangential_force_n: z.number().nonnegative(),
  })
  .strict();

export const forgeWristFtSchema = z
  .object({
    force_xyz_n: z.tuple([z.number(), z.number(), z.number()]),
    torque_xyz_nm: z.tuple([z.number(), z.number(), z.number()]),
  })
  .strict();

export const forgeSimulationStateSchema = z
  .object({
    sim_time_s: z.number().nonnegative(),
    step_count: z.number().int().nonnegative(),
    engine_name: z.string().min(1),
    safe_stopped: z.boolean(),
    last_fault_reason: z.string().nullable(),
    active_faults: z.array(z.string()),
    min_obstacle_clearance_m: z.number().nullable(),
    tracking_rms_error_rad: z.number().nullable().optional(),
    stopping_time_ms: z.number().nullable().optional(),
    braking_overshoot_rad: z.number().nullable().optional(),
    real_time_factor: z.number().nullable().optional(),
    wrist_ft: forgeWristFtSchema.nullable().optional(),
    joints: z.array(forgeJointStateSchema),
    sensors: z.array(forgeSensorStateSchema),
    body_poses: z.array(forgeBodyPoseSchema),
    contacts: z.array(forgeContactSchema),
  })
  .strict();

export const forgeVerificationReportSchema = z
  .object({
    passed: z.boolean(),
    total_frames: z.number().int().nonnegative(),
    executed_frames: z.number().int().nonnegative(),
    rms_tracking_error_deg: z.number().nonnegative(),
    max_tracking_error_deg: z.number().nonnegative(),
    peak_torque_ratio_pct: z.number().nonnegative(),
    max_contact_force_n: z.number().nonnegative(),
    unintended_collisions: z.number().int().nonnegative(),
    safe_stopped: z.boolean(),
    stopping_time_ms: z.number().nullable(),
    braking_overshoot_rad: z.number().nullable(),
    real_time_factor: z.number().nonnegative(),
    controller_architecture: z.enum(["computed_torque", "pid_ff", "impedance"]),
    failure_reasons: z.array(z.string()),
  })
  .strict();

export const forgeDomainRandomizationSummarySchema = z
  .object({
    total_runs: z.number().int().nonnegative(),
    passed_runs: z.number().int().nonnegative(),
    pass_rate_pct: z.number().nonnegative(),
    worst_rms_error_deg: z.number().nonnegative(),
    worst_torque_ratio_pct: z.number().nonnegative(),
    reports: z.array(forgeVerificationReportSchema),
  })
  .strict();

export const forgeSyntheticDatasetSummarySchema = z
  .object({
    schema: z.literal("hiyelx.synthetic_dataset.v2"),
    robot_id: z.string(),
    task_instruction: z.string(),
    total_episodes: z.number().int().nonnegative(),
    success_count: z.number().int().nonnegative(),
    edge_case_count: z.number().int().nonnegative(),
    total_frames: z.number().int().nonnegative(),
    exported_dir: z.string().nullable(),
    episodes: z.array(
      z
        .object({
          episode_id: z.string(),
          seed: z.number().int(),
          label: z.enum(["success", "negative_edge_case"]),
          passed: z.boolean(),
          failure_reason: z.string().nullable(),
          frame_count: z.number().int().nonnegative(),
          rms_tracking_error_deg: z.number().nonnegative(),
          peak_torque_ratio_pct: z.number().nonnegative(),
          mass_multiplier: z.number(),
          friction_multiplier: z.number(),
        })
        .strict(),
    ),
  })
  .strict();

export const forgeSessionResponseSchema = z
  .object({
    schema_version: z.literal("1"),
    session_id: z.string().min(1),
    native_physics_active: z.boolean(),
    kernel_version: z.string().nullable(),
    state: forgeSimulationStateSchema,
    verification: forgeVerificationReportSchema.optional(),
    domain_randomization: forgeDomainRandomizationSummarySchema.optional(),
    synthetic_dataset: forgeSyntheticDatasetSummarySchema.optional(),
  })
  .strict();

export type SimulationEngineCapability = z.infer<typeof simulationEngineCapabilitySchema>;
export type SimulationCapabilitiesResponse = z.infer<typeof simulationCapabilitiesResponseSchema>;
export type ForgeJointState = z.infer<typeof forgeJointStateSchema>;
export type ForgeBodyPose = z.infer<typeof forgeBodyPoseSchema>;
export type ForgeContact = z.infer<typeof forgeContactSchema>;
export type ForgeWristFt = z.infer<typeof forgeWristFtSchema>;
export type ForgeSimulationState = z.infer<typeof forgeSimulationStateSchema>;
export type ForgeVerificationReport = z.infer<typeof forgeVerificationReportSchema>;
export type ForgeDomainRandomizationSummary = z.infer<typeof forgeDomainRandomizationSummarySchema>;
export type ForgeSyntheticDatasetSummary = z.infer<typeof forgeSyntheticDatasetSummarySchema>;
export type ForgeSessionResponse = z.infer<typeof forgeSessionResponseSchema>;

export interface ForgeControllerPayload {
  readonly architecture: "computed_torque" | "pid_ff" | "impedance";
  readonly kp_scale?: number;
  readonly kd_scale?: number;
  readonly ki?: number;
  readonly gravity_compensation?: boolean;
  readonly torque_bandwidth_hz?: number;
}

export interface ForgeDynamicBodyPayload {
  readonly id: string;
  readonly label: string;
  readonly shape: "box" | "cylinder" | "sphere";
  readonly position_xyz: readonly [number, number, number];
  readonly size_xyz: readonly [number, number, number];
  readonly mass_kg?: number;
  readonly friction?: number;
}

export type ForgeCommandPayload =
  | {
      readonly action: "init";
      readonly session_id: string;
      readonly robot_yaml: string;
      readonly obstacles?: readonly {
        readonly id: string;
        readonly label: string;
        readonly position_xyz: readonly [number, number, number];
        readonly size_xyz: readonly [number, number, number];
      }[];
      readonly conveyors?: readonly {
        readonly id: string;
        readonly label: string;
        readonly position_xyz: readonly [number, number, number];
        readonly size_xyz: readonly [number, number, number];
        readonly yaw_rad?: number;
        readonly speed_mps?: number;
        readonly running?: boolean;
        readonly friction?: number;
      }[];
      readonly dynamic_bodies?: readonly ForgeDynamicBodyPayload[];
      readonly controller?: ForgeControllerPayload;
      readonly gravity_z?: number;
      readonly substep_dt?: number;
      readonly floor_friction?: number;
      readonly sensor_noise_enabled?: boolean;
      readonly allow_kinematic_fallback?: boolean;
      readonly design_ref?: string;
      readonly workspace_id?: string;
    }
  | {
      readonly action: "step";
      readonly session_id: string;
      readonly dt?: number;
      readonly steps?: number;
      readonly joint_targets_rad?: Readonly<Record<string, number>>;
      readonly joint_velocities_rad_s?: Readonly<Record<string, number>>;
      readonly joint_torques_nm?: Readonly<Record<string, number>>;
    }
  | {
      readonly action: "set_controller";
      readonly session_id: string;
      readonly controller: ForgeControllerPayload;
    }
  | {
      readonly action: "set_physics";
      readonly session_id: string;
      readonly gravity_z?: number;
      readonly substep_dt?: number;
      readonly floor_friction?: number;
      readonly sensor_noise_enabled?: boolean;
    }
  | {
      readonly action: "spawn_body";
      readonly session_id: string;
      readonly body: ForgeDynamicBodyPayload;
    }
  | {
      readonly action: "inject_fault";
      readonly session_id: string;
      readonly fault_kind:
        | "latency"
        | "packet_loss"
        | "torque_saturation"
        | "sensor_disconnect"
        | "obstacle_collision";
      readonly latency_ms?: number;
      readonly torque_multiplier?: number;
    }
  | {
      readonly action: "verify_trajectory";
      readonly session_id: string;
      readonly dt?: number;
      readonly frames: readonly Readonly<Record<string, number>>[];
    }
  | {
      readonly action: "domain_randomization";
      readonly session_id: string;
      readonly dt?: number;
      readonly frames: readonly Readonly<Record<string, number>>[];
      readonly seed_count?: number;
      readonly base_seed?: number;
      readonly mass_scale_pct?: number;
      readonly friction_scale_pct?: number;
      readonly damping_scale_pct?: number;
    }
  | {
      readonly action: "generate_episodes";
      readonly session_id: string;
      readonly dt?: number;
      readonly frames: readonly Readonly<Record<string, number>>[];
      readonly seed_count?: number;
      readonly base_seed?: number;
      readonly mass_scale_pct?: number;
      readonly friction_scale_pct?: number;
      readonly damping_scale_pct?: number;
      readonly task_instruction?: string;
    }
  | {
      readonly action: "reset";
      readonly session_id: string;
    }
  | {
      readonly action: "safe_stop";
      readonly session_id: string;
      readonly reason?: string;
      readonly physical_brake?: boolean;
    };

export const hostMotionPlanResponseSchema = z.object({
  schema_version: z.literal("1"),
  engine: z.string().min(1),
  ok: z.boolean(),
  reason: z.string().optional(),
  plan_id: z.string().optional(),
  signature_sha256: z.string().optional(),
  world_state_digest: z.string().optional(),
  pre_flight_passed: z.boolean().optional(),
  status: z.enum(["pass", "warn", "fail"]).optional(),
  duration_s: z.number().optional(),
  frame_count: z.number().int().optional(),
  sample_rate_hz: z.number().optional(),
  joint_names: z.array(z.string()).optional(),
  target_frame: z.string().optional(),
  frame_obstacles_count: z.number().int().nonnegative().optional(),
  diagnostics: z
    .object({
      planner_algorithm: z.string(),
      parameterizer: z.string(),
      seed: z.number().int(),
      rrt_nodes_explored: z.number().int(),
      chomp_iterations: z.number().int(),
      time_savings_pct: z.number(),
      total_planning_ms: z.number(),
      stages: z.array(
        z.object({
          id: z.string(),
          label: z.string(),
          status: z.enum(["pass", "warn", "fail"]),
          duration_ms: z.number(),
          summary: z.string(),
        }),
      ),
      phase_plane: z.array(
        z.object({
          s: z.number(),
          s_dot_optimal: z.number(),
          s_dot_limit: z.number(),
          s_dot_baseline: z.number(),
        }),
      ),
    })
    .optional(),
  gates: z
    .array(
      z.object({
        name: z.string(),
        status: z.enum(["pass", "warn", "fail"]),
        metric: z.string(),
        threshold: z.string(),
        detail: z.string(),
      }),
    )
    .optional(),
  points: z
    .array(
      z.object({
        time_s: z.number(),
        positions: z.array(z.number()),
        velocities: z.array(z.number()),
        accelerations: z.array(z.number()),
        jerks: z.array(z.number()),
        torques_nm: z.array(z.number()),
        manipulability: z.number(),
        condition_number: z.number(),
        min_clearance_mm: z.number(),
      }),
    )
    .optional(),
});

export type HostMotionPlanResponse = z.infer<typeof hostMotionPlanResponseSchema>;

export interface HostMotionPlanRequest {
  readonly robot_yaml?: string;
  readonly template?: string;
  readonly target_frame?: string;
  readonly profile: "toppra" | "s_curve" | "smooth" | "trapezoidal";
  readonly max_speed: number;
  readonly seed: number;
  readonly steps: readonly {
    readonly name: string;
    readonly action: string;
    readonly space: "joint" | "cartesian";
    readonly joints: Readonly<Record<string, number>>;
    readonly speed_scale: number;
    readonly dwell_s: number;
  }[];
  readonly obstacles?: readonly {
    readonly name: string;
    readonly position_xyz: readonly [number, number, number];
    readonly radius_m: number;
  }[];
}

export const policyShieldViolationSchema = z.object({
  code: z.string(),
  joint_name: z.string().nullable(),
  measured: z.number().nullable(),
  limit: z.number().nullable(),
  message: z.string(),
});

export const policyShieldEvaluationSchema = z.object({
  verdict: z.enum(["allow", "clipped", "safe_stop"]),
  verdict_code: z.number().int(),
  passed: z.boolean(),
  policy_id: z.string(),
  safe_action_rad: z.array(z.number()).nullable(),
  safe_chunk_steps: z.number().int(),
  clipped_joints: z.array(z.string()),
  violations: z.array(policyShieldViolationSchema),
  min_clearance_m: z.number(),
  manipulability: z.number(),
  peak_torque_ratio: z.number(),
  latency_ms: z.number(),
  consecutive_clips: z.number().int(),
});

export const hostPolicyShieldResponseSchema = z.object({
  schema_version: z.literal("1"),
  robot_id: z.string(),
  scenario: z.string(),
  joint_names: z.array(z.string()),
  evaluation: policyShieldEvaluationSchema,
});

export type PolicyShieldScenario =
  | "nominal"
  | "limit_clip"
  | "collision_block"
  | "torque_spike"
  | "nan_attack";

export type PolicyShieldEvaluation = z.infer<typeof policyShieldEvaluationSchema>;
export type HostPolicyShieldResponse = z.infer<typeof hostPolicyShieldResponseSchema>;

export const shieldInterventionEventSchema = z
  .object({
    event_id: z.string().min(1),
    sequence: z.number().int().positive(),
    timestamp_utc: z.string().min(1),
    robot_id: z.string().min(1),
    policy_id: z.string().min(1),
    scenario: z.string().min(1),
    verdict: z.enum(["allow", "clipped", "safe_stop"]),
    passed: z.boolean(),
    latency_ms: z.number().nonnegative(),
    min_clearance_m: z.number(),
    peak_torque_ratio: z.number().nonnegative(),
    clipped_joints: z.array(z.string()),
    violation_codes: z.array(z.string()),
    violation_messages: z.array(z.string()),
  })
  .strict();

export const shieldTimelineSummarySchema = z
  .object({
    total_evaluations: z.number().int().nonnegative(),
    allow_count: z.number().int().nonnegative(),
    clipped_count: z.number().int().nonnegative(),
    safe_stop_count: z.number().int().nonnegative(),
    max_latency_ms: z.number().nonnegative(),
  })
  .strict();

export const hilJointMetricSchema = z
  .object({
    joint_name: z.string().min(1),
    position_rmse_rad: z.number().nonnegative(),
    position_rmse_deg: z.number().nonnegative(),
    max_abs_error_rad: z.number().nonnegative(),
    max_abs_error_deg: z.number().nonnegative(),
    velocity_rmse_rad_s: z.number().nonnegative().nullable(),
    torque_rmse_nm: z.number().nonnegative().nullable(),
    estimated_lag_ms: z.number(),
  })
  .strict();

export const hilComparisonReportSchema = z
  .object({
    robot_id: z.string().min(1),
    profile_name: z.string().min(1),
    provenance_source: z.string().min(1),
    trace_source_kind: z.string().min(1),
    sample_count: z.number().int().min(2),
    dt_s: z.number().positive(),
    max_rmse_deg_threshold: z.number().positive(),
    overall_position_rmse_rad: z.number().nonnegative(),
    overall_position_rmse_deg: z.number().nonnegative(),
    worst_joint: z.string().min(1),
    worst_joint_rmse_deg: z.number().nonnegative(),
    mean_velocity_rmse_rad_s: z.number().nonnegative().nullable(),
    mean_torque_rmse_nm: z.number().nonnegative().nullable(),
    mean_estimated_lag_ms: z.number(),
    passed: z.boolean(),
    joints: z.array(hilJointMetricSchema).min(1),
    safety_disclaimer: z.string().min(1),
  })
  .strict();

export const observeProofResponseSchema = z
  .object({
    schema_version: z.literal("1"),
    safety_disclaimer: z.string().min(1),
    shield_timeline: z
      .object({
        summary: shieldTimelineSummarySchema,
        events: z.array(shieldInterventionEventSchema),
      })
      .strict(),
    hil_reports: z.array(hilComparisonReportSchema),
  })
  .strict();

export const observeHilCompareResponseSchema = z
  .object({
    schema_version: z.literal("1"),
    report: hilComparisonReportSchema,
  })
  .strict();

export type ShieldInterventionEvent = z.infer<typeof shieldInterventionEventSchema>;
export type ShieldTimelineSummary = z.infer<typeof shieldTimelineSummarySchema>;
export type HilJointMetric = z.infer<typeof hilJointMetricSchema>;
export type HilComparisonReport = z.infer<typeof hilComparisonReportSchema>;
export type ObserveProofResponse = z.infer<typeof observeProofResponseSchema>;
export type ObserveHilCompareResponse = z.infer<typeof observeHilCompareResponseSchema>;

export interface HostPolicyShieldRequest {
  readonly mode?: "probe" | "evaluate";
  readonly scenario?: PolicyShieldScenario;
  readonly robot_yaml?: string;
  readonly template?: string;
  readonly current_positions?: readonly number[];
  readonly current_velocities?: readonly number[];
  readonly current_torques?: readonly number[];
  readonly actions_rad?: readonly (readonly number[])[];
  readonly dt_s?: number;
  readonly policy_id?: string;
  readonly max_velocity_scale?: number;
  readonly max_torque_ratio?: number;
  readonly min_clearance_m?: number;
  readonly clip_soft_violations?: boolean;
  readonly obstacles?: readonly {
    readonly name: string;
    readonly shape?: "sphere" | "box";
    readonly position: readonly [number, number, number];
    readonly radius_m?: number;
    readonly size_xyz_m?: readonly [number, number, number];
  }[];
}

export const libraryVisibilitySchema = z.enum(["local", "workspace", "community"]);
export type LibraryVisibility = z.infer<typeof libraryVisibilitySchema>;

export const libraryDesignSummarySchema = z.object({
  ref: z.string().min(1),
  id: z.string().min(1),
  name: z.string().min(1),
  version: z.string().min(1),
  archetype: z.string().min(1),
  visibility: libraryVisibilitySchema,
  owner_workspace_id: z.string().nullable(),
  author: z.string(),
  publisher: z.string().optional(),
  tags: z.array(z.string()).optional(),
  license: z.string(),
  sha256: z.string(),
  verified: z.boolean().optional(),
  source_provider: z.string().optional(),
  description: z.string().optional(),
});

export const libraryDesignVisualSchema = z.object({
  kind: z.enum(["box", "cylinder", "sphere", "mesh"]),
  origin_xyz: z.tuple([z.number(), z.number(), z.number()]),
  origin_rpy: z.tuple([z.number(), z.number(), z.number()]),
  size_xyz: z.tuple([z.number(), z.number(), z.number()]).optional(),
  radius_m: z.number().optional(),
  length_m: z.number().optional(),
  mesh_filename: z.string().nullable().optional(),
  mesh_scale: z.tuple([z.number(), z.number(), z.number()]).optional(),
  mesh_url: z.string().optional(),
  mesh_format: z.enum(["stl", "glb", "gltf", "obj"]).optional(),
});

export const libraryDesignLinkSchema = z.object({
  name: z.string().min(1),
  visuals: z.array(libraryDesignVisualSchema),
  has_collision_override: z.boolean(),
  mass_kg: z.number().nullable(),
});

export const libraryDesignJointSchema = z.object({
  name: z.string().min(1),
  joint_type: z.enum(["revolute", "continuous", "prismatic", "fixed"]),
  parent_link: z.string().min(1),
  child_link: z.string().min(1),
  origin_xyz: z.tuple([z.number(), z.number(), z.number()]),
  origin_rpy: z.tuple([z.number(), z.number(), z.number()]),
  axis_xyz: z.tuple([z.number(), z.number(), z.number()]),
  lower: z.number(),
  upper: z.number(),
  max_velocity: z.number(),
  max_effort: z.number(),
});

export const libraryDesignMountSchema = z.object({
  name: z.string().min(1),
  parent_link: z.string().min(1),
  origin_xyz: z.tuple([z.number(), z.number(), z.number()]),
  origin_rpy: z.tuple([z.number(), z.number(), z.number()]),
  accepted_categories: z.array(z.string()),
});

export const libraryDesignDetailSchema = libraryDesignSummarySchema.extend({
  forked_from: z.string().nullable().optional(),
  root_link: z.string().min(1),
  floating_base: z.boolean(),
  mesh_url_prefix: z.string(),
  kinematic_groups: z.record(
    z.string(),
    z.object({
      joints: z.array(z.string()),
      end_effector_link: z.string().nullable(),
      role: z.string(),
    }),
  ),
  mounts: z.array(libraryDesignMountSchema),
  links: z.array(libraryDesignLinkSchema),
  joints: z.array(libraryDesignJointSchema),
  default_bindings: z.record(z.string(), z.string()),
});

export const libraryDesignListResponseSchema = z.object({
  schema_version: z.literal("1"),
  action: z.enum(["list", "seed_starters"]),
  workspace_id: z.string().nullable(),
  count: z.number().int().nonnegative(),
  designs: z.array(libraryDesignSummarySchema),
});

export const libraryDesignDetailResponseSchema = z.object({
  schema_version: z.literal("1"),
  action: z.enum(["detail", "init_so101", "fork", "publish", "import_bundle"]),
  design: libraryDesignDetailSchema,
  registry_entry: z.record(z.string(), z.unknown()).optional(),
  warnings: z.array(z.string()).optional(),
});

export const bindingVerificationReportSchema = z.object({
  valid: z.boolean(),
  design_ref: z.string(),
  bound_joints: z.array(z.string()),
  unbound_actuated_joints: z.array(z.string()),
  bound_mounts: z.array(z.string()),
  calibrated_components: z.array(z.string()),
  errors: z.array(z.string()),
  warnings: z.array(z.string()),
});

export const libraryScaffoldConfigResponseSchema = z.object({
  schema_version: z.literal("1"),
  action: z.literal("scaffold_config"),
  design_ref: z.string().min(1),
  robot_yaml: z.string().min(1),
  verification: bindingVerificationReportSchema,
});

export type LibraryDesignSummary = z.infer<typeof libraryDesignSummarySchema>;
export type LibraryDesignDetail = z.infer<typeof libraryDesignDetailSchema>;
export type LibraryDesignMount = z.infer<typeof libraryDesignMountSchema>;
export type LibraryDesignListResponse = z.infer<typeof libraryDesignListResponseSchema>;
export type LibraryDesignDetailResponse = z.infer<typeof libraryDesignDetailResponseSchema>;
export type BindingVerificationReport = z.infer<typeof bindingVerificationReportSchema>;
export type LibraryScaffoldConfigResponse = z.infer<typeof libraryScaffoldConfigResponseSchema>;

export const liveMachineResourceSchema = z
  .object({
    id: z.string().min(1),
    model: z.string().min(1),
    category: z.string().min(1),
    parent: z.string().min(1),
  })
  .strict();

export const liveWorldObjectSchema = z
  .object({
    id: z.string().min(1),
    parent: z.string().min(1),
    shape: z.enum(["box", "sphere", "cylinder"]),
    position_m: z.tuple([z.number().finite(), z.number().finite(), z.number().finite()]),
    size_m: z.tuple([z.number().finite(), z.number().finite(), z.number().finite()]),
    orientation_ov_deg: z.tuple([
      z.number().finite(),
      z.number().finite(),
      z.number().finite(),
      z.number().finite(),
    ]),
    color: z.string().min(1),
    label: z.string(),
  })
  .strict();

export const liveBasePose2DSchema = z
  .object({
    x: z.number().finite(),
    y: z.number().finite(),
    theta: z.number().finite(),
  })
  .strict();

export const liveNamedPoseSlotSchema = z
  .object({
    slot: z.number().int().min(1).max(128),
    name: z.string().min(1),
    joints_deg: z.record(z.string(), z.number().finite()),
    base_pose_2d: liveBasePose2DSchema.optional(),
    updated_by: z.string().min(1).optional(),
  })
  .strict();

export const liveMachineStateSchema = z
  .object({
    schema_version: z.literal("1"),
    machine_id: z.string().min(1),
    machine_name: z.string().min(1),
    revision: z.number().int().nonnegative(),
    command_revision: z.number().int().nonnegative(),
    resources: z.array(liveMachineResourceSchema),
    joint_names: z.array(z.string().min(1)),
    joint_positions_rad: z.record(z.string(), z.number().finite()),
    joint_positions_deg: z.record(z.string(), z.number().finite()),
    gripper_apertures_m: z.record(z.string(), z.number().finite()),
    safe_stopped: z.boolean(),
    last_command: z.string().nullable(),
    last_source: z.string().min(1),
    target_frames: z.array(z.string().min(1)).optional(),
    world_objects: z.array(liveWorldObjectSchema).optional(),
    base_pose_2d: liveBasePose2DSchema.optional(),
    named_poses: z.array(liveNamedPoseSlotSchema).optional(),
    environment_obstacle_count: z.number().int().nonnegative().optional(),
    recorded_run_count: z.number().int().nonnegative().optional(),
    sensor_reading: z.record(z.string(), z.unknown()).optional(),
    planned_trajectory: z.record(z.string(), z.unknown()).optional(),
    updated_at_utc: z.string().min(1),
  })
  .strict();

export type LiveMachineResource = z.infer<typeof liveMachineResourceSchema>;
export type LiveWorldObject = z.infer<typeof liveWorldObjectSchema>;
export type LiveBasePose2D = z.infer<typeof liveBasePose2DSchema>;
export type LiveNamedPoseSlot = z.infer<typeof liveNamedPoseSlotSchema>;
export type LiveMachineState = z.infer<typeof liveMachineStateSchema>;

export const projectFileEntrySchema = z
  .object({
    name: z.string().min(1),
    exists: z.boolean(),
    sha256: z.string().nullable(),
    size_bytes: z.number().int().nonnegative(),
    mtime_ns: z.number().int().nonnegative().nullable(),
    valid: z.boolean(),
    error: z.string().nullable(),
    content: z.string().nullable(),
  })
  .strict();

export const writtenProjectFileSchema = z
  .object({
    name: z.string().min(1),
    sha256: z.string().min(1),
    size_bytes: z.number().int().nonnegative(),
    mtime_ns: z.number().int().nonnegative(),
  })
  .strict();

export const projectRouteSummarySchema = z
  .object({
    path: z.string().min(1),
    route_id: z.string().min(1),
    name: z.string().min(1),
    step_count: z.number().int().nonnegative(),
    profile: z.string().nullable(),
    valid: z.boolean(),
    error: z.string().nullable(),
    sha256: z.string().nullable(),
    mtime_ns: z.number().int().nonnegative().nullable(),
  })
  .strict();

export const projectSceneSummarySchema = z
  .object({
    id: z.string().min(1),
    file: z.string().min(1),
    symbol: z.string(),
    name: z.string().min(1),
    description: z.string(),
    kind: z.enum(["scene_fn", "program_class"]),
    line: z.number().int().nonnegative(),
    is_async: z.boolean(),
    valid: z.boolean(),
    error: z.string().nullable(),
  })
  .strict();

export const projectRunStatusSchema = z
  .object({
    schema_version: z.literal("1"),
    status: z.enum(["idle", "running", "completed", "failed", "stopped"]),
    kind: z.enum(["route", "scene"]).nullable(),
    target_id: z.string().nullable(),
    label: z.string().nullable(),
    run_seq: z.number().int().nonnegative(),
    started_at_utc: z.string().nullable(),
    ended_at_utc: z.string().nullable(),
    duration_ms: z.number().nonnegative().nullable(),
    error: z.string().nullable(),
    output_tail: z.string(),
  })
  .strict();

export const projectFilesSnapshotSchema = z
  .object({
    schema_version: z.literal("1"),
    enabled: z.boolean(),
    project_dir_name: z.string().min(1).nullable(),
    files: z.record(z.string(), projectFileEntrySchema),
    routes: z.array(projectRouteSummarySchema).default([]),
    scenes: z.array(projectSceneSummarySchema).default([]),
    written_file: writtenProjectFileSchema.optional(),
    read_file: projectFileEntrySchema.optional(),
  })
  .strict();

export type ProjectFileEntry = z.infer<typeof projectFileEntrySchema>;
export type WrittenProjectFile = z.infer<typeof writtenProjectFileSchema>;
export type ProjectRouteSummary = z.infer<typeof projectRouteSummarySchema>;
export type ProjectSceneSummary = z.infer<typeof projectSceneSummarySchema>;
export type ProjectRunStatus = z.infer<typeof projectRunStatusSchema>;
export type ProjectFilesSnapshot = z.infer<typeof projectFilesSnapshotSchema>;

export interface WriteProjectFilePayload {
  readonly filename: string;
  readonly content: string;
  readonly expected_sha256?: string | null;
  readonly overwrite?: boolean;
}

export type ProjectRunPayload =
  | { readonly action: "run_route"; readonly path: string; readonly realtime?: boolean }
  | {
      readonly action: "run_scene";
      readonly file: string;
      readonly symbol: string;
      readonly realtime?: boolean;
    }
  | { readonly action: "stop" };

export type LiveMachineCommandPayload =
  | {
      readonly action: "sync_config";
      readonly machine_id: string;
      readonly machine_name?: string;
      readonly robot_yaml?: string;
      readonly resources: readonly LiveMachineResource[];
      readonly joint_names?: readonly string[];
      readonly joint_positions_rad?: Readonly<Record<string, number>>;
      readonly gripper_apertures_m?: Readonly<Record<string, number>>;
    }
  | {
      readonly action: "move_joints";
      readonly component?: string;
      readonly units?: "deg" | "rad";
      readonly values: readonly number[] | Readonly<Record<string, number>>;
      readonly label?: string;
      readonly source?: "studio" | "python_sdk";
    }
  | {
      readonly action: "move_to_frame";
      readonly x: number;
      readonly y: number;
      readonly z: number;
      readonly frame?: string;
      readonly roll?: number;
      readonly pitch?: number;
      readonly yaw?: number;
      readonly label?: string;
      readonly source?: "studio" | "python_sdk";
    }
  | {
      readonly action: "zero";
      readonly component?: string;
      readonly source?: "studio" | "python_sdk";
    }
  | {
      readonly action: "set_gripper";
      readonly component?: string;
      readonly mode: "open" | "close" | "aperture";
      readonly aperture_m?: number;
      readonly source?: "studio" | "python_sdk";
    }
  | {
      readonly action: "set_world_object";
      readonly id: string;
      readonly parent?: string;
      readonly shape?: "box" | "sphere" | "cylinder";
      readonly position_m?: readonly [number, number, number];
      readonly size_m?: readonly [number, number, number];
      readonly orientation_ov_deg?: readonly [number, number, number, number];
      readonly color?: string;
      readonly label?: string;
    }
  | {
      readonly action: "remove_world_object";
      readonly id: string;
    }
  | {
      readonly action: "clear_world_objects";
      readonly source?: "studio" | "python_sdk";
    }
  | {
      readonly action: "sync_environment";
      readonly obstacles: readonly {
        readonly id: string;
        readonly name: string;
        readonly shape: "box" | "cube" | "sphere" | "cylinder";
        readonly position_m: readonly [number, number, number];
        readonly size_m?: readonly [number, number, number];
        readonly radius_m?: number;
      }[];
    }
  | {
      readonly action: "set_base_pose";
      readonly component?: string;
      readonly mode?: "absolute" | "straight" | "spin" | "velocity" | "stop";
      readonly x?: number;
      readonly y?: number;
      readonly theta?: number;
      readonly label?: string;
      readonly source?: "studio" | "python_sdk";
    }
  | {
      readonly action: "set_named_pose";
      readonly slot?: number;
      readonly name: string;
      readonly joints_deg?: readonly number[] | Readonly<Record<string, number>>;
      readonly base_pose_2d?: { readonly x: number; readonly y: number; readonly theta: number };
      readonly source?: "studio" | "python_sdk";
    }
  | {
      readonly action: "delete_named_pose";
      readonly slot?: number;
      readonly name?: string;
      readonly source?: "studio" | "python_sdk";
    }
  | {
      readonly action: "sync_named_poses";
      readonly poses: readonly {
        readonly slot: number;
        readonly name: string;
        readonly joints_deg: Readonly<Record<string, number>>;
        readonly base_pose_2d?: { readonly x: number; readonly y: number; readonly theta: number };
        readonly source?: "studio" | "python_sdk";
      }[];
    }
  | {
      readonly action: "safe_stop";
      readonly reason?: string;
      readonly source?: "studio" | "python_sdk";
    }
  | {
      readonly action: "clear_safe_stop";
      readonly source?: "studio" | "python_sdk";
    };

export interface StudioApiClientOptions {
  readonly origin: string;
  readonly capability: string;
  readonly fetchImpl?: typeof fetch;
}

export interface SessionStreamCallbacks {
  readonly onStatus?: (status: "connecting" | "live" | "reconnecting" | "disconnected") => void;
  readonly onTelemetry: (frame: TelemetryFrame) => void;
  readonly onDiagnostic?: (record: StructuredLogRecord) => void;
  readonly onError?: (error: StudioApiError) => void;
}

export interface SessionStreamOptions {
  readonly signal?: AbortSignal;
  readonly maxReconnectAttempts?: number;
  readonly reconnectBaseMs?: number;
  readonly reconnectMaxMs?: number;
}

const NON_RETRYABLE_ERROR_CODES = new Set([
  "request_rejected",
  "host_rejected",
  "invalid_request",
  "session_not_running",
  "preview_unsupported",
  "schema_unsupported",
  "method_not_allowed",
]);

export class StudioApiClient {
  readonly origin: string;
  private readonly capability: string;
  private readonly fetchImpl: typeof fetch;

  constructor(options: StudioApiClientOptions) {
    this.origin = assertLoopbackOrigin(options.origin);
    this.capability = assertCapabilityToken(options.capability);
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
  }

  /**
   * Returns the active in-memory 256-bit Studio Host capability token so local
   * Python SDK tooling (`api-key.json`) can connect to the same loopback host.
   */
  getCapabilityToken(): string {
    return this.capability;
  }

  private async getJson<T>(
    path: string,
    schema: z.ZodType<T, z.ZodTypeDef, unknown>,
    signal?: AbortSignal,
  ): Promise<T> {
    let response: Response;
    try {
      response = await this.fetchImpl(`${this.origin}${path}`, {
        method: "GET",
        cache: "no-store",
        credentials: "omit",
        referrerPolicy: "no-referrer",
        headers: {
          [CAPABILITY_HEADER]: this.capability,
        },
        signal,
      });
    } catch {
      throw new StudioApiError(0, "host_disconnected", "Connection to local Studio Host failed.");
    }

    let document: unknown;
    try {
      document = await response.json();
    } catch {
      throw new StudioApiError(
        response.status,
        "invalid_response",
        "Studio Host returned malformed JSON.",
      );
    }

    if (!response.ok) {
      const parsedError = hostErrorEnvelopeSchema.safeParse(document);
      if (parsedError.success) {
        throw new StudioApiError(
          response.status,
          parsedError.data.error.code,
          parsedError.data.error.message,
        );
      }
      throw new StudioApiError(
        response.status,
        "application_error",
        `Studio Host returned HTTP ${response.status}.`,
      );
    }

    const parsed = schema.safeParse(document);
    if (!parsed.success) {
      const version =
        document !== null && typeof document === "object" && "schema_version" in document
          ? (document as Record<string, unknown>)["schema_version"]
          : undefined;
      if (version !== undefined && version !== "1") {
        throw new StudioApiError(
          422,
          "schema_unsupported",
          `Unsupported Studio API schema_version "${String(version)}".`,
        );
      }
      throw new StudioApiError(
        response.status,
        "invalid_response",
        "Studio Host response failed strict schema validation.",
      );
    }
    return parsed.data;
  }

  async fetchMeta(signal?: AbortSignal): Promise<HostMeta> {
    return this.getJson("/api/v1/meta", hostMetaSchema, signal);
  }

  async fetchRuntimeInfo(signal?: AbortSignal): Promise<StudioRuntimeInfo> {
    return this.getJson("/api/v1/runtime/info", runtimeInfoSchema, signal);
  }

  async fetchSessions(signal?: AbortSignal): Promise<readonly string[]> {
    const doc = await this.getJson("/api/v1/sessions", sessionsResponseSchema, signal);
    return doc.sessions;
  }

  async fetchHistoryRuns(signal?: AbortSignal): Promise<readonly ReplayRunSummary[]> {
    const doc = await this.getJson("/api/v1/history/runs", historyRunsResponseSchema, signal);
    return doc.runs;
  }

  async fetchRunReplay(runId: string, signal?: AbortSignal): Promise<ReplayTimeline> {
    const validId = assertRunId(runId);
    return this.getJson(`/api/v1/history/runs/${validId}/replay`, replayTimelineSchema, signal);
  }

  async fetchMotionPlans(signal?: AbortSignal): Promise<readonly MotionPlanSummary[]> {
    const doc = await this.getJson("/api/v1/motion/plans", motionPlansResponseSchema, signal);
    return doc.plans;
  }

  async fetchSimulationCapabilities(signal?: AbortSignal): Promise<SimulationCapabilitiesResponse> {
    return this.getJson(
      "/api/v1/simulation/capabilities",
      simulationCapabilitiesResponseSchema,
      signal,
    );
  }

  /**
   * Reads the live local loopback machine state shared with external Python SDK clients.
   */
  async fetchMachineState(signal?: AbortSignal): Promise<LiveMachineState> {
    return this.getJson("/api/v1/machine/state", liveMachineStateSchema, signal);
  }

  /**
   * Reads the local IDE project folder sync snapshot (`GET /api/v1/project/files`, ADR 0011).
   */
  async fetchProjectFiles(signal?: AbortSignal): Promise<ProjectFilesSnapshot> {
    return this.getJson("/api/v1/project/files", projectFilesSnapshotSchema, signal);
  }

  /**
   * Atomically writes one strictly allowlisted file into the bound local IDE project folder
   * (`POST /api/v1/project/files`, ADR 0011).
   */
  async writeProjectFile(
    payload: WriteProjectFilePayload,
    signal?: AbortSignal,
  ): Promise<ProjectFilesSnapshot> {
    let response: Response;
    try {
      response = await this.fetchImpl(`${this.origin}/api/v1/project/files`, {
        method: "POST",
        cache: "no-store",
        credentials: "omit",
        referrerPolicy: "no-referrer",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
          [CAPABILITY_HEADER]: this.capability,
        },
        body: JSON.stringify({
          action: "write",
          filename: payload.filename,
          content: payload.content,
          ...(payload.expected_sha256 !== undefined
            ? { expected_sha256: payload.expected_sha256 }
            : {}),
          ...(payload.overwrite !== undefined ? { overwrite: payload.overwrite } : {}),
        }),
        signal,
      });
    } catch {
      throw new StudioApiError(
        0,
        "host_disconnected",
        "Could not reach local Studio Host project folder sync bridge.",
      );
    }

    let document: unknown;
    try {
      document = await response.json();
    } catch {
      throw new StudioApiError(
        response.status,
        "invalid_response",
        "Studio Host project sync returned a non-JSON response.",
      );
    }

    if (!response.ok) {
      const parsedError = hostErrorEnvelopeSchema.safeParse(document);
      if (parsedError.success) {
        throw new StudioApiError(
          response.status,
          parsedError.data.error.code,
          parsedError.data.error.message,
        );
      }
      throw new StudioApiError(
        response.status,
        "application_error",
        `Studio Host returned HTTP ${response.status}.`,
      );
    }

    const parsed = projectFilesSnapshotSchema.safeParse(document);
    if (!parsed.success) {
      throw new StudioApiError(
        response.status,
        "invalid_response",
        "Studio Host project files response failed strict schema validation.",
      );
    }
    return parsed.data;
  }

  /**
   * Reads one strictly allowlisted file (e.g. `scenes/*.py`, `routes/*.yaml`, `poses.yaml`)
   * from the bound local IDE project folder (`POST /api/v1/project/files` `action: "read"`).
   */
  async readProjectFile(
    filename: string,
    signal?: AbortSignal,
  ): Promise<ProjectFilesSnapshot> {
    let response: Response;
    try {
      response = await this.fetchImpl(`${this.origin}/api/v1/project/files`, {
        method: "POST",
        cache: "no-store",
        credentials: "omit",
        referrerPolicy: "no-referrer",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
          [CAPABILITY_HEADER]: this.capability,
        },
        body: JSON.stringify({
          action: "read",
          filename,
        }),
        signal,
      });
    } catch {
      throw new StudioApiError(
        0,
        "host_disconnected",
        "Could not reach local Studio Host project folder sync bridge.",
      );
    }

    let document: unknown;
    try {
      document = await response.json();
    } catch {
      throw new StudioApiError(
        response.status,
        "invalid_response",
        "Studio Host project sync returned a non-JSON response.",
      );
    }

    if (!response.ok) {
      const parsedError = hostErrorEnvelopeSchema.safeParse(document);
      if (parsedError.success) {
        throw new StudioApiError(
          response.status,
          parsedError.data.error.code,
          parsedError.data.error.message,
        );
      }
      throw new StudioApiError(
        response.status,
        "application_error",
        `Studio Host returned HTTP ${response.status}.`,
      );
    }

    const parsed = projectFilesSnapshotSchema.safeParse(document);
    if (!parsed.success) {
      throw new StudioApiError(
        response.status,
        "invalid_response",
        "Studio Host project file read response failed strict schema validation.",
      );
    }
    return parsed.data;
  }

  /**
   * Reads the current/last local project scene or route run status (`GET /api/v1/project/run`).
   */
  async fetchProjectRunStatus(signal?: AbortSignal): Promise<ProjectRunStatus> {
    return this.getJson("/api/v1/project/run", projectRunStatusSchema, signal);
  }

  /**
   * Starts or stops a verified local `routes/*.yaml` or `scenes/*.py` run (`POST /api/v1/project/run`).
   */
  async runProjectTarget(
    payload: ProjectRunPayload,
    signal?: AbortSignal,
  ): Promise<ProjectRunStatus> {
    let response: Response;
    try {
      response = await this.fetchImpl(`${this.origin}/api/v1/project/run`, {
        method: "POST",
        cache: "no-store",
        credentials: "omit",
        referrerPolicy: "no-referrer",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
          [CAPABILITY_HEADER]: this.capability,
        },
        body: JSON.stringify(payload),
        signal,
      });
    } catch {
      throw new StudioApiError(
        0,
        "host_disconnected",
        "Could not reach local Studio Host project runner.",
      );
    }

    let document: unknown;
    try {
      document = await response.json();
    } catch {
      throw new StudioApiError(
        response.status,
        "invalid_response",
        "Studio Host project runner returned a non-JSON response.",
      );
    }

    if (!response.ok) {
      const parsedError = hostErrorEnvelopeSchema.safeParse(document);
      if (parsedError.success) {
        throw new StudioApiError(
          response.status,
          parsedError.data.error.code,
          parsedError.data.error.message,
        );
      }
      throw new StudioApiError(
        response.status,
        "application_error",
        `Studio Host returned HTTP ${response.status}.`,
      );
    }

    const parsed = projectRunStatusSchema.safeParse(document);
    if (!parsed.success) {
      throw new StudioApiError(
        response.status,
        "invalid_response",
        "Studio Host project run response failed strict schema validation.",
      );
    }
    return parsed.data;
  }

  /**
   * Sends a validated command or config sync envelope to `POST /api/v1/machine/command`.
   */
  async sendMachineCommand(
    payload: LiveMachineCommandPayload,
    signal?: AbortSignal,
  ): Promise<LiveMachineState> {
    let response: Response;
    try {
      response = await this.fetchImpl(`${this.origin}/api/v1/machine/command`, {
        method: "POST",
        cache: "no-store",
        credentials: "omit",
        referrerPolicy: "no-referrer",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
          [CAPABILITY_HEADER]: this.capability,
        },
        body: JSON.stringify(payload),
        signal,
      });
    } catch {
      throw new StudioApiError(
        0,
        "host_disconnected",
        "Could not reach local Studio Host machine control bridge.",
      );
    }

    let document: unknown;
    try {
      document = await response.json();
    } catch {
      throw new StudioApiError(
        response.status,
        "invalid_response",
        "Studio Host machine bridge returned non-JSON response.",
      );
    }

    if (!response.ok) {
      const parsedError = hostErrorEnvelopeSchema.safeParse(document);
      if (parsedError.success) {
        throw new StudioApiError(
          response.status,
          parsedError.data.error.code,
          parsedError.data.error.message,
        );
      }
      throw new StudioApiError(
        response.status,
        "application_error",
        `Studio Host returned HTTP ${response.status}.`,
      );
    }

    const parsed = liveMachineStateSchema.safeParse(document);
    if (!parsed.success) {
      throw new StudioApiError(
        response.status,
        "invalid_response",
        "Studio Host machine state failed strict schema validation.",
      );
    }
    return parsed.data;
  }

  async sendForgeCommand(
    payload: ForgeCommandPayload,
    signal?: AbortSignal,
  ): Promise<ForgeSessionResponse> {
    let response: Response;
    try {
      response = await this.fetchImpl(`${this.origin}/api/v1/simulation/forge`, {
        method: "POST",
        cache: "no-store",
        credentials: "omit",
        referrerPolicy: "no-referrer",
        headers: {
          [CAPABILITY_HEADER]: this.capability,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
        signal,
      });
    } catch {
      throw new StudioApiError(0, "host_disconnected", "Connection to local Studio Host failed.");
    }

    let document: unknown;
    try {
      document = await response.json();
    } catch {
      throw new StudioApiError(
        response.status,
        "invalid_response",
        "Studio Host returned malformed JSON.",
      );
    }

    if (!response.ok) {
      const parsedError = hostErrorEnvelopeSchema.safeParse(document);
      if (parsedError.success) {
        throw new StudioApiError(
          response.status,
          parsedError.data.error.code,
          parsedError.data.error.message,
        );
      }
      throw new StudioApiError(
        response.status,
        "application_error",
        `Studio Host returned HTTP ${response.status}.`,
      );
    }

    const parsed = forgeSessionResponseSchema.safeParse(document);
    if (!parsed.success) {
      throw new StudioApiError(
        response.status,
        "invalid_response",
        "Forge simulation response failed strict schema validation.",
      );
    }
    return parsed.data;
  }

  /**
   * Plans a multi-step 50 Hz trajectory using the local Python `HiyelxMotionService`
   * via `POST /api/v1/motion/plan`, returning a SHA-256 signed `MotionPlanSnapshot`.
   */
  async planMotionInHost(
    payload: HostMotionPlanRequest,
    signal?: AbortSignal,
  ): Promise<HostMotionPlanResponse> {
    let response: Response;
    try {
      response = await this.fetchImpl(`${this.origin}/api/v1/motion/plan`, {
        method: "POST",
        cache: "no-store",
        credentials: "omit",
        referrerPolicy: "no-referrer",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
          [CAPABILITY_HEADER]: this.capability,
        },
        body: JSON.stringify(payload),
        signal,
      });
    } catch {
      throw new StudioApiError(
        0,
        "host_disconnected",
        "Could not reach the local HIYELX Motion service.",
      );
    }

    let document: unknown;
    try {
      document = await response.json();
    } catch {
      throw new StudioApiError(
        response.status,
        "invalid_response",
        "Motion service returned a non-JSON response.",
      );
    }

    if (!response.ok) {
      const parsedError = hostErrorEnvelopeSchema.safeParse(document);
      if (parsedError.success) {
        throw new StudioApiError(
          response.status,
          parsedError.data.error.code,
          parsedError.data.error.message,
        );
      }
      throw new StudioApiError(
        response.status,
        "application_error",
        `Studio Host returned HTTP ${response.status}.`,
      );
    }

    const parsed = hostMotionPlanResponseSchema.safeParse(document);
    if (!parsed.success) {
      throw new StudioApiError(
        response.status,
        "invalid_response",
        "Motion plan response failed strict schema validation.",
      );
    }
    return parsed.data;
  }

  /**
   * Calls `POST /api/v1/policy/shield` on local Studio Host to evaluate a policy action
   * chunk or deterministic stress probe through Python ``PolicyShield``.
   */
  async evaluatePolicyShield(
    payload: HostPolicyShieldRequest,
    signal?: AbortSignal,
  ): Promise<HostPolicyShieldResponse> {
    let response: Response;
    try {
      response = await this.fetchImpl(`${this.origin}/api/v1/policy/shield`, {
        method: "POST",
        cache: "no-store",
        credentials: "omit",
        referrerPolicy: "no-referrer",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
          [CAPABILITY_HEADER]: this.capability,
        },
        body: JSON.stringify(payload),
        signal,
      });
    } catch {
      throw new StudioApiError(
        0,
        "host_disconnected",
        "Could not reach the local HIYELX PolicyShield service.",
      );
    }

    let document: unknown;
    try {
      document = await response.json();
    } catch {
      throw new StudioApiError(
        response.status,
        "invalid_response",
        "PolicyShield returned a non-JSON response.",
      );
    }

    if (!response.ok) {
      const parsedError = hostErrorEnvelopeSchema.safeParse(document);
      if (parsedError.success) {
        throw new StudioApiError(
          response.status,
          parsedError.data.error.code,
          parsedError.data.error.message,
        );
      }
      throw new StudioApiError(
        response.status,
        "application_error",
        `Studio Host returned HTTP ${response.status}.`,
      );
    }

    const parsed = hostPolicyShieldResponseSchema.safeParse(document);
    if (!parsed.success) {
      throw new StudioApiError(
        response.status,
        "invalid_response",
        "PolicyShield response failed strict schema validation.",
      );
    }
    return parsed.data;
  }

  /**
   * Fetches live PolicyShield intervention timeline and HIL Real-to-Sim RMSE reports
   * from `GET /api/v1/observe/proof` on local Studio Host.
   */
  async getObserveProof(signal?: AbortSignal): Promise<ObserveProofResponse> {
    return this.getJson("/api/v1/observe/proof", observeProofResponseSchema, signal);
  }

  /**
   * Ingests a validated `hiyelx hil-compare` JSON report or executes a live Forge HIL
   * comparison on `POST /api/v1/observe/hil-compare`.
   */
  async submitObserveHilCompare(
    payload:
      | { readonly mode: "ingest"; readonly report: HilComparisonReport }
      | {
          readonly mode: "compare";
          readonly design?: string;
          readonly max_rmse_deg?: number;
          readonly trace: Readonly<Record<string, unknown>>;
        },
    signal?: AbortSignal,
  ): Promise<ObserveHilCompareResponse> {
    let response: Response;
    try {
      response = await this.fetchImpl(`${this.origin}/api/v1/observe/hil-compare`, {
        method: "POST",
        cache: "no-store",
        credentials: "omit",
        referrerPolicy: "no-referrer",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
          [CAPABILITY_HEADER]: this.capability,
        },
        body: JSON.stringify(payload),
        signal,
      });
    } catch {
      throw new StudioApiError(
        0,
        "host_disconnected",
        "Could not reach the local HIYELX Observe HIL service.",
      );
    }

    let document: unknown;
    try {
      document = await response.json();
    } catch {
      throw new StudioApiError(
        response.status,
        "invalid_response",
        "Observe HIL endpoint returned a non-JSON response.",
      );
    }

    if (!response.ok) {
      const parsedError = hostErrorEnvelopeSchema.safeParse(document);
      if (parsedError.success) {
        throw new StudioApiError(
          response.status,
          parsedError.data.error.code,
          parsedError.data.error.message,
        );
      }
      throw new StudioApiError(
        response.status,
        "application_error",
        `Studio Host returned HTTP ${response.status}.`,
      );
    }

    const parsed = observeHilCompareResponseSchema.safeParse(document);
    if (!parsed.success) {
      throw new StudioApiError(
        response.status,
        "invalid_response",
        "Observe HIL response failed strict schema validation.",
      );
    }
    return parsed.data;
  }

  /**
   * Lists accessible Robot Designs from local StudioHost (`/api/v1/library/designs`).
   */
  async listLibraryDesigns(
    options: {
      readonly workspace_id?: string;
      readonly visibility?: LibraryVisibility;
      readonly archetype?: string;
    } = {},
    signal?: AbortSignal,
  ): Promise<LibraryDesignListResponse> {
    return this.postLibraryDesigns(
      { action: "list", ...options },
      libraryDesignListResponseSchema,
      signal,
    );
  }

  /**
   * Loads full URDF tree, visual mesh URLs, and named mounts for one Robot Design.
   */
  async getLibraryDesignDetail(
    ref: string,
    workspaceId?: string,
    signal?: AbortSignal,
  ): Promise<LibraryDesignDetailResponse> {
    return this.postLibraryDesigns(
      { action: "detail", ref, ...(workspaceId ? { workspace_id: workspaceId } : {}) },
      libraryDesignDetailResponseSchema,
      signal,
    );
  }

  /**
   * Installs or refreshes the canonical SO-101 reference design in the local library.
   */
  async initSo101Design(
    options: {
      readonly visibility?: LibraryVisibility;
      readonly workspace_id?: string;
    } = {},
    signal?: AbortSignal,
  ): Promise<LibraryDesignDetailResponse> {
    return this.postLibraryDesigns(
      { action: "init_so101", ...options },
      libraryDesignDetailResponseSchema,
      signal,
    );
  }

  /**
   * Seeds canonical community starter designs (SO-101 arm + Bimanual dual-arm) locally.
   */
  async seedStarterDesigns(
    workspaceId?: string,
    signal?: AbortSignal,
  ): Promise<LibraryDesignListResponse> {
    return this.postLibraryDesigns(
      { action: "seed_starters", ...(workspaceId ? { workspace_id: workspaceId } : {}) },
      libraryDesignListResponseSchema,
      signal,
    );
  }

  /**
   * Forks an accessible Robot Design into a private workspace or local copy.
   */
  async forkLibraryDesign(
    options: {
      readonly ref: string;
      readonly workspace_id?: string;
      readonly target_visibility?: LibraryVisibility;
      readonly target_workspace_id?: string;
      readonly new_id?: string;
    },
    signal?: AbortSignal,
  ): Promise<LibraryDesignDetailResponse> {
    return this.postLibraryDesigns(
      { action: "fork", ...options },
      libraryDesignDetailResponseSchema,
      signal,
    );
  }

  /**
   * Validates and publishes a Robot Design into workspace or community scope.
   */
  async publishLibraryDesign(
    options: {
      readonly ref: string;
      readonly workspace_id?: string;
      readonly target_visibility: "workspace" | "community";
      readonly target_workspace_id?: string;
      readonly run_forge_smoke?: boolean;
    },
    signal?: AbortSignal,
  ): Promise<LibraryDesignDetailResponse> {
    return this.postLibraryDesigns(
      { action: "publish", ...options },
      libraryDesignDetailResponseSchema,
      signal,
    );
  }

  /**
   * Imports a user-supplied `.urdf` or `.zip` (URDF + STL/GLB/OBJ meshes) into the
   * scoped local or workspace design library.
   */
  async importLibraryDesignBundle(
    options: {
      readonly filename: string;
      readonly content_base64: string;
      readonly workspace_id?: string;
      readonly target_visibility?: "local" | "workspace";
      readonly target_workspace_id?: string;
      readonly design_id?: string;
      readonly name?: string;
      readonly overwrite?: boolean;
    },
    signal?: AbortSignal,
  ): Promise<LibraryDesignDetailResponse> {
    return this.postLibraryDesigns(
      { action: "import_bundle", ...options },
      libraryDesignDetailResponseSchema,
      signal,
    );
  }

  /**
   * Generates a bound `hiyelx.yaml` v2 (`design_ref` + `bind_to` + `calibration`) for a design.
   */
  async scaffoldDesignConfig(
    options: {
      readonly ref: string;
      readonly workspace_id?: string;
      readonly backend?: "sim" | "hardware";
      readonly physics_engine?: "kinematic" | "mujoco" | "pybullet";
      readonly actuator_model?: string;
      readonly robot_id?: string;
      readonly robot_name?: string;
      readonly include_mounts?: boolean;
      readonly calibrations?: Readonly<
        Record<
          string,
          {
            readonly zero_offset_rad: number;
            readonly direction: 1 | -1;
            readonly trim_rad: number;
          }
        >
      >;
    },
    signal?: AbortSignal,
  ): Promise<LibraryScaffoldConfigResponse> {
    return this.postLibraryDesigns(
      { action: "scaffold_config", ...options },
      libraryScaffoldConfigResponseSchema,
      signal,
    );
  }

  /**
   * Fetches binary visual CAD mesh bytes (`.stl`/`.glb`/`.gltf`) from capability-protected
   * `StudioHost` `/api/v1/library/mesh/...` without putting credentials in URLs.
   */
  async fetchLibraryMeshBuffer(meshPath: string, signal?: AbortSignal): Promise<ArrayBuffer> {
    if (!meshPath.startsWith("/api/v1/library/mesh/") || meshPath.includes("..")) {
      throw new StudioApiError(400, "invalid_request", "Invalid library mesh path.");
    }
    let response: Response;
    try {
      response = await this.fetchImpl(`${this.origin}${meshPath}`, {
        method: "GET",
        cache: "no-store",
        credentials: "omit",
        referrerPolicy: "no-referrer",
        headers: {
          [CAPABILITY_HEADER]: this.capability,
        },
        signal,
      });
    } catch {
      throw new StudioApiError(
        0,
        "host_disconnected",
        "Could not fetch 3D visual mesh from local Studio Host.",
      );
    }
    if (!response.ok) {
      throw new StudioApiError(
        response.status,
        response.status === 404 ? "not_found" : "request_rejected",
        `Studio Host returned HTTP ${response.status} while loading visual mesh.`,
      );
    }
    return response.arrayBuffer();
  }

  private async postLibraryDesigns<T>(
    payload: Readonly<Record<string, unknown>>,
    schema: z.ZodType<T>,
    signal?: AbortSignal,
  ): Promise<T> {
    let response: Response;
    try {
      response = await this.fetchImpl(`${this.origin}/api/v1/library/designs`, {
        method: "POST",
        cache: "no-store",
        credentials: "omit",
        referrerPolicy: "no-referrer",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
          [CAPABILITY_HEADER]: this.capability,
        },
        body: JSON.stringify(payload),
        signal,
      });
    } catch {
      throw new StudioApiError(
        0,
        "host_disconnected",
        "Could not reach the local HIYELX Design Library service.",
      );
    }

    let document: unknown;
    try {
      document = await response.json();
    } catch {
      throw new StudioApiError(
        response.status,
        "invalid_response",
        "Design Library returned a non-JSON response.",
      );
    }

    if (!response.ok) {
      const parsedError = hostErrorEnvelopeSchema.safeParse(document);
      if (parsedError.success) {
        throw new StudioApiError(
          response.status,
          parsedError.data.error.code,
          parsedError.data.error.message,
        );
      }
      throw new StudioApiError(
        response.status,
        "application_error",
        `Studio Host returned HTTP ${response.status}.`,
      );
    }

    const parsed = schema.safeParse(document);
    if (!parsed.success) {
      throw new StudioApiError(
        response.status,
        "invalid_response",
        "Design Library response failed strict schema validation.",
      );
    }
    return parsed.data;
  }

  /**
   * Connects to `GET /api/v1/sessions/{session}/stream` via authenticated `fetch` streaming
   * (sending `X-HIYELX-Studio-Capability` in headers, never in URL query strings).
   */
  async subscribeSessionStream(
    session: string,
    callbacks: SessionStreamCallbacks,
    options: SessionStreamOptions = {},
  ): Promise<void> {
    const validSession = assertSessionId(session);
    const maxAttempts = options.maxReconnectAttempts ?? 3;
    const baseMs = options.reconnectBaseMs ?? 500;
    const maxMs = options.reconnectMaxMs ?? 10_000;
    const signal = options.signal;

    let attempt = 0;

    while (!signal?.aborted) {
      callbacks.onStatus?.(attempt === 0 ? "connecting" : "reconnecting");
      let response: Response;
      try {
        response = await this.fetchImpl(
          `${this.origin}/api/v1/sessions/${validSession}/stream`,
          {
            method: "GET",
            cache: "no-store",
            credentials: "omit",
            referrerPolicy: "no-referrer",
            headers: {
              Accept: "text/event-stream",
              [CAPABILITY_HEADER]: this.capability,
            },
            signal,
          },
        );
      } catch {
        if (signal?.aborted) {
          callbacks.onStatus?.("disconnected");
          return;
        }
        const disconnectErr = new StudioApiError(
          0,
          "host_disconnected",
          "Lost connection to Studio Host SSE stream.",
        );
        callbacks.onError?.(disconnectErr);
        if (attempt >= maxAttempts) {
          callbacks.onStatus?.("disconnected");
          return;
        }
        await waitWithAbort(computeReconnectDelayMs(attempt, baseMs, maxMs), signal);
        attempt += 1;
        continue;
      }

      if (!response.ok) {
        let errorCode = "application_error";
        let errorMessage = `Studio Host returned HTTP ${response.status}.`;
        try {
          const doc: unknown = await response.json();
          const parsedErr = hostErrorEnvelopeSchema.safeParse(doc);
          if (parsedErr.success) {
            errorCode = parsedErr.data.error.code;
            errorMessage = parsedErr.data.error.message;
          }
        } catch {
          // Keep sanitized fallback message.
        }
        const apiError = new StudioApiError(response.status, errorCode, errorMessage);
        callbacks.onError?.(apiError);
        if (NON_RETRYABLE_ERROR_CODES.has(errorCode) || attempt >= maxAttempts) {
          callbacks.onStatus?.("disconnected");
          return;
        }
        await waitWithAbort(computeReconnectDelayMs(attempt, baseMs, maxMs), signal);
        attempt += 1;
        continue;
      }

      if (!response.body) {
        callbacks.onError?.(
          new StudioApiError(500, "invalid_response", "SSE response had no readable stream body."),
        );
        callbacks.onStatus?.("disconnected");
        return;
      }

      attempt = 0;
      callbacks.onStatus?.("live");
      const reader = response.body.getReader();
      const decoder = new TextDecoder("utf-8");
      let buffer = "";

      try {
        while (!signal?.aborted) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const { events, remainder } = parseSseEvents(buffer);
          buffer = remainder;

          for (const sseEvent of events) {
            let parsedJson: unknown;
            try {
              parsedJson = JSON.parse(sseEvent.data);
            } catch {
              continue;
            }
            if (sseEvent.event === "telemetry") {
              const frame = telemetryFrameSchema.safeParse(parsedJson);
              if (frame.success) {
                callbacks.onTelemetry(frame.data);
              }
            } else if (sseEvent.event === "diagnostic") {
              const log = structuredLogRecordSchema.safeParse(parsedJson);
              if (log.success) {
                callbacks.onDiagnostic?.(log.data);
              }
            }
          }
        }
      } catch {
        if (signal?.aborted) {
          callbacks.onStatus?.("disconnected");
          return;
        }
      } finally {
        reader.releaseLock();
      }

      // Clean EOF from server (e.g., session stopped or bounded stream finished).
      callbacks.onStatus?.("disconnected");
      return;
    }

    callbacks.onStatus?.("disconnected");
  }
}

function waitWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve();
      return;
    }
    const timer = globalThis.setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    function onAbort() {
      globalThis.clearTimeout(timer);
      resolve();
    }
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}
