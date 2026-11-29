import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import { z } from "zod";

export const SUPPORTED_PROJECT_SCHEMA_VERSION = "1" as const;
export const SUPPORTED_LAYOUT_SCHEMA_VERSION = "1" as const;

export const STARTER_TEMPLATES = [
  "canonical-mock-rover",
  "single-sim-motor",
  "blank-robot",
] as const;

export type StarterTemplate = (typeof STARTER_TEMPLATES)[number];

export const V1_ROBOT_TEMPLATES = [
  "4-dof-arm",
  "6-dof-arm",
  "diff-drive",
  "gimbal",
  "blank",
] as const;

export type V1RobotTemplate = (typeof V1_ROBOT_TEMPLATES)[number];

export const V1_PHYSICS_ENGINES = ["kinematic", "mujoco", "pybullet"] as const;
export type V1PhysicsEngine = (typeof V1_PHYSICS_ENGINES)[number];

export interface V1TemplateInfo {
  readonly id: V1RobotTemplate;
  readonly label: string;
  readonly summary: string;
  readonly componentSummary: string;
}

export const V1_TEMPLATE_CATALOG: readonly V1TemplateInfo[] = [
  {
    id: "4-dof-arm",
    label: "4-DOF Manipulator Arm",
    summary: "4 revolute SimServo joints (MG995 profile) + parallel SimGripper.",
    componentSummary: "4× sim.servo + 1× sim.gripper",
  },
  {
    id: "6-dof-arm",
    label: "6-DOF Articulated Arm",
    summary: "6 revolute SimServo joints (XL430 profile) + wrist SimIMU + SimGripper.",
    componentSummary: "6× sim.servo + 1× sim.imu + 1× sim.gripper",
  },
  {
    id: "diff-drive",
    label: "Differential Drive Mobile Base",
    summary: "Dual SimBLDC wheels with SimEncoder feedback, SimIMU, and front SimRangeSensor.",
    componentSummary: "2× sim.bldc + 2× sim.encoder + sim.imu + sim.range_sensor",
  },
  {
    id: "gimbal",
    label: "2-Axis Stabilized Gimbal",
    summary: "Stabilized pan/tilt SimServo platform driven by a base SimIMU.",
    componentSummary: "2× sim.servo + 1× sim.imu",
  },
  {
    id: "blank",
    label: "Blank Simulation Canvas",
    summary: "Minimal valid hiyelx.yaml (backend: sim) ready for custom topology design.",
    componentSummary: "0 components",
  },
];

export class ProjectPathError extends Error {
  readonly path: string;

  constructor(path: string, reason: string) {
    super(`Unsafe workspace path "${path}": ${reason}`);
    this.name = "ProjectPathError";
    this.path = path;
  }
}

export class UnsupportedProjectSchemaError extends Error {
  readonly found: unknown;
  readonly expected: string;

  constructor(found: unknown, expected: string) {
    super(`Unsupported schema_version "${String(found)}"; expected "${expected}"`);
    this.name = "UnsupportedProjectSchemaError";
    this.found = found;
    this.expected = expected;
  }
}

export function assertSafeRelativePath(value: string): string {
  if (value.trim().length === 0) {
    throw new ProjectPathError(value, "path must not be blank");
  }
  if (value.includes("\\") || value.startsWith("/")) {
    throw new ProjectPathError(value, "path must be relative POSIX");
  }
  const parts = value.split("/");
  if (parts.some((part) => part === "" || part === "." || part === "..")) {
    throw new ProjectPathError(value, "path must not contain traversal segments");
  }
  return value;
}

const safeRelativePathSchema = z.string().superRefine((val, ctx) => {
  try {
    assertSafeRelativePath(val);
  } catch (error) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: error instanceof Error ? error.message : "Invalid relative workspace path",
    });
  }
});

const nonBlankStringSchema = z
  .string()
  .refine((value) => value.trim().length > 0, "Field must not be blank");

export const projectMetadataSchema = z
  .object({
    id: nonBlankStringSchema,
    name: nonBlankStringSchema,
    version: nonBlankStringSchema.default("0.1.0"),
    description: z.string().nullable().optional(),
    template: z.string().nullable().optional(),
  })
  .strict();

export const workspacePathsSchema = z
  .object({
    robot_config: safeRelativePathSchema.default("robot/robot.yaml"),
    graph_file: safeRelativePathSchema.default("robot/connections/graph.yaml"),
    layout_file: safeRelativePathSchema.default("robot/connections/layout.yaml"),
    default_profile: nonBlankStringSchema.default("sim"),
  })
  .strict();

export const profileDefinitionSchema = z
  .object({
    description: nonBlankStringSchema,
    overrides: safeRelativePathSchema,
  })
  .strict();

export const projectRuntimeContractSchema = z
  .object({
    min_version: nonBlankStringSchema.default("1.0.0"),
    robot_schema_version: z.literal("2").default("2"),
  })
  .strict();

export const projectManifestSchema = z
  .object({
    schema_version: z.literal(SUPPORTED_PROJECT_SCHEMA_VERSION),
    project: projectMetadataSchema,
    workspace: workspacePathsSchema.default({
      robot_config: "robot/robot.yaml",
      graph_file: "robot/connections/graph.yaml",
      layout_file: "robot/connections/layout.yaml",
      default_profile: "sim",
    }),
    profiles: z.record(z.string(), profileDefinitionSchema).default({}),
    runtime: projectRuntimeContractSchema.default({
      min_version: "1.0.0",
      robot_schema_version: "2",
    }),
  })
  .strict()
  .superRefine((manifest, ctx) => {
    const profileNames = Object.keys(manifest.profiles);
    if (profileNames.length > 0 && !Object.hasOwn(manifest.profiles, manifest.workspace.default_profile)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["workspace", "default_profile"],
        message: `default_profile "${manifest.workspace.default_profile}" is not defined in profiles`,
      });
    }
  });

export type ProjectManifest = z.infer<typeof projectManifestSchema>;

export const nodePositionSchema = z
  .object({
    x: z.number().finite(),
    y: z.number().finite(),
  })
  .strict();

export const canvasLayoutDocumentSchema = z
  .object({
    schema_version: z.literal(SUPPORTED_LAYOUT_SCHEMA_VERSION),
    positions: z.record(z.string(), nodePositionSchema).default({}),
  })
  .strict();

export type NodePosition = z.infer<typeof nodePositionSchema>;
export type CanvasLayoutDocument = z.infer<typeof canvasLayoutDocumentSchema>;

export function parseProjectManifestYaml(source: string): ProjectManifest {
  const raw: unknown = parseYaml(source);
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("Project manifest root must be a YAML mapping");
  }
  const version = (raw as Record<string, unknown>)["schema_version"];
  if (version !== SUPPORTED_PROJECT_SCHEMA_VERSION) {
    throw new UnsupportedProjectSchemaError(version ?? "missing", SUPPORTED_PROJECT_SCHEMA_VERSION);
  }
  return projectManifestSchema.parse(raw);
}

export function serializeProjectManifestYaml(manifest: ProjectManifest): string {
  const validated = projectManifestSchema.parse(manifest);
  return stringifyYaml(validated);
}

export interface ProjectWorkspaceSnapshot {
  readonly manifest: ProjectManifest;
  readonly robotYaml: string;
  readonly graphYaml: string;
  readonly layout: CanvasLayoutDocument;
}

export function createStarterProjectSnapshot(
  template: StarterTemplate,
  projectId: string,
  projectName: string,
): ProjectWorkspaceSnapshot {
  const manifest = projectManifestSchema.parse({
    schema_version: "1",
    project: {
      id: projectId,
      name: projectName,
      version: "0.1.0",
      description: `HIYELX Studio project (${template})`,
      template,
    },
    workspace: {
      robot_config: "robot/robot.yaml",
      graph_file: "robot/connections/graph.yaml",
      layout_file: "robot/connections/layout.yaml",
      default_profile: "sim",
    },
    profiles: {
      sim: {
        description: "Deterministic local simulation profile",
        overrides: "configs/sim.yaml",
      },
      dev: {
        description: "Local developer profile",
        overrides: "configs/dev.yaml",
      },
    },
    runtime: {
      min_version: "1.0.0",
      robot_schema_version: "2",
    },
  });

  if (template === "canonical-mock-rover") {
    return {
      manifest,
      robotYaml: [
        "# HIYELX Canonical Simulation Rover",
        'schema_version: "2"',
        'backend: "sim"',
        'physics_engine: "kinematic"',
        "robot:",
        `  id: "${projectId}"`,
        `  name: "${projectName}"`,
        '  version: "0.1.0"',
        "runtime:",
        "  tick_rate_hz: 50.0",
        '  log_level: "INFO"',
        "  history_retention_days: 7",
        "components:",
        '  - id: "wheel_encoder"',
        '    category: "feedback"',
        '    model: "mock.encoder"',
        "    settings:",
        "      resolution: 4096",
        '  - id: "drive_motor"',
        '    category: "actuator"',
        '    model: "mock.motor"',
        "    depends_on:",
        '      - "wheel_encoder"',
        "    settings:",
        "      max_rpm: 300.0",
        '  - id: "base_imu"',
        '    category: "spatial"',
        '    model: "mock.imu"',
        "    depends_on:",
        '      - "drive_motor"',
        "    settings:",
        "      sample_rate_hz: 100.0",
        '  - id: "front_camera"',
        '    category: "vision"',
        '    model: "mock.camera"',
        "    depends_on:",
        '      - "base_imu"',
        "    settings:",
        "      width: 640",
        "      height: 480",
        "      fps: 30",
        "",
      ].join("\n"),
      graphYaml: stringifyYaml({
        schema_version: "1",
        nodes: [
          {
            id: "wheel_encoder",
            kind: "sensor",
            label: "Wheel Encoder",
            component_id: "wheel_encoder",
            category: "feedback",
            model: "mock.encoder",
          },
          {
            id: "motion_controller",
            kind: "controller",
            label: "Motion Controller",
          },
          {
            id: "drive_motor",
            kind: "actuator",
            label: "Drive Motor",
            component_id: "drive_motor",
            category: "actuator",
            model: "mock.motor",
          },
          {
            id: "base_imu",
            kind: "sensor",
            label: "Base IMU",
            component_id: "base_imu",
            category: "spatial",
            model: "mock.imu",
          },
          {
            id: "front_camera",
            kind: "sensor",
            label: "Front Camera",
            component_id: "front_camera",
            category: "vision",
            model: "mock.camera",
          },
        ],
        edges: [
          { id: "dep-enc-motor", source: "wheel_encoder", target: "drive_motor", kind: "dependency" },
          { id: "dep-motor-imu", source: "drive_motor", target: "base_imu", kind: "dependency" },
          { id: "dep-imu-cam", source: "base_imu", target: "front_camera", kind: "dependency" },
          { id: "data-enc-ctrl", source: "wheel_encoder", target: "motion_controller", kind: "data", topic: "encoder/ticks" },
          { id: "cmd-ctrl-motor", source: "motion_controller", target: "drive_motor", kind: "command", topic: "motor/velocity_cmd" },
          { id: "fb-motor-ctrl", source: "drive_motor", target: "motion_controller", kind: "feedback", topic: "motor/state" },
        ],
      }),
      layout: {
        schema_version: "1",
        positions: {
          wheel_encoder: { x: 80, y: 120 },
          motion_controller: { x: 340, y: 120 },
          drive_motor: { x: 600, y: 120 },
          base_imu: { x: 340, y: 300 },
          front_camera: { x: 600, y: 300 },
        },
      },
    };
  }

  if (template === "single-sim-motor") {
    return {
      manifest,
      robotYaml: [
        'schema_version: "2"',
        "robot:",
        `  id: "${projectId}"`,
        `  name: "${projectName}"`,
        '  version: "0.1.0"',
        "runtime:",
        "  tick_rate_hz: 50.0",
        '  log_level: "INFO"',
        "  history_retention_days: 7",
        "components:",
        '  - id: "sim_motor"',
        '    category: "actuator"',
        '    model: "mock.motor"',
        "    settings:",
        "      max_rpm: 300.0",
        "",
      ].join("\n"),
      graphYaml: stringifyYaml({
        schema_version: "1",
        nodes: [
          {
            id: "sim_motor",
            kind: "actuator",
            label: "Simulated Motor",
            component_id: "sim_motor",
            category: "actuator",
            model: "mock.motor",
          },
        ],
        edges: [],
      }),
      layout: {
        schema_version: "1",
        positions: { sim_motor: { x: 240, y: 160 } },
      },
    };
  }

  return {
    manifest,
    robotYaml: [
      'schema_version: "2"',
      "robot:",
      `  id: "${projectId}"`,
      `  name: "${projectName}"`,
      '  version: "0.1.0"',
      "runtime:",
      "  tick_rate_hz: 100.0",
      '  log_level: "INFO"',
      "  history_retention_days: 7",
      "components: []",
      "",
    ].join("\n"),
    graphYaml: stringifyYaml({ schema_version: "1", nodes: [], edges: [] }),
    layout: { schema_version: "1", positions: {} },
  };
}

export function slugifyProjectId(name: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug.length > 0 ? slug : "hiyelx-robot";
}

export function createV1ProjectSnapshot(options: {
  readonly template: V1RobotTemplate;
  readonly projectId: string;
  readonly projectName: string;
  readonly physicsEngine: V1PhysicsEngine;
  readonly tickRateHz?: number;
  readonly description?: string;
}): ProjectWorkspaceSnapshot {
  const { template, projectId, projectName, physicsEngine } = options;
  const tickRateHz = options.tickRateHz ?? 50.0;
  const projectDescription =
    options.description?.trim() ||
    `HIYELX v1.0 simulation-first project (${template} · ${physicsEngine})`;
  const manifest = projectManifestSchema.parse({
    schema_version: "1",
    project: {
      id: projectId,
      name: projectName,
      version: "0.1.0",
      description: projectDescription,
      template,
    },
    workspace: {
      robot_config: "hiyelx.yaml",
      graph_file: "robot/connections/graph.yaml",
      layout_file: "robot/connections/layout.yaml",
      default_profile: "sim",
    },
    profiles: {
      sim: {
        description: `Simulation profile (${physicsEngine})`,
        overrides: "configs/sim.yaml",
      },
      dev: {
        description: "Local developer profile",
        overrides: "configs/dev.yaml",
      },
    },
    runtime: {
      min_version: "1.0.0",
      robot_schema_version: "2",
    },
  });

  type CompRow = {
    readonly id: string;
    readonly label: string;
    readonly nodeKind: "actuator" | "sensor";
    readonly category: "actuator" | "feedback" | "spatial" | "vision";
    readonly model: string;
    readonly depends_on: readonly string[];
    readonly settings: Readonly<Record<string, unknown>>;
  };

  let rows: CompRow[] = [];
  if (template === "4-dof-arm") {
    rows = [
      {
        id: "base_yaw",
        label: "Base Yaw Servo",
        nodeKind: "actuator",
        category: "actuator",
        model: "sim.servo",
        depends_on: [],
        settings: { profile: "MG995", min_angle_deg: 0, max_angle_deg: 180, max_speed_deg_per_s: 180, max_torque_nm: 1.0 },
      },
      {
        id: "shoulder_pitch",
        label: "Shoulder Pitch Servo",
        nodeKind: "actuator",
        category: "actuator",
        model: "sim.servo",
        depends_on: ["base_yaw"],
        settings: { profile: "MG995", min_angle_deg: 15, max_angle_deg: 165, max_speed_deg_per_s: 150, max_torque_nm: 1.0 },
      },
      {
        id: "elbow_pitch",
        label: "Elbow Pitch Servo",
        nodeKind: "actuator",
        category: "actuator",
        model: "sim.servo",
        depends_on: ["shoulder_pitch"],
        settings: { profile: "MG995", min_angle_deg: 0, max_angle_deg: 180, max_speed_deg_per_s: 180, max_torque_nm: 1.0 },
      },
      {
        id: "wrist_pitch",
        label: "Wrist Pitch Servo",
        nodeKind: "actuator",
        category: "actuator",
        model: "sim.servo",
        depends_on: ["elbow_pitch"],
        settings: { profile: "MG995", min_angle_deg: 0, max_angle_deg: 180, max_speed_deg_per_s: 240, max_torque_nm: 1.0 },
      },
      {
        id: "end_gripper",
        label: "End Gripper",
        nodeKind: "actuator",
        category: "actuator",
        model: "sim.gripper",
        depends_on: ["wrist_pitch"],
        settings: { min_aperture_m: 0.0, max_aperture_m: 0.06, max_force_n: 25.0 },
      },
    ];
  } else if (template === "6-dof-arm") {
    // Floor-safe industrial 6-DOF joint envelope matching Python init_templates.py & URDF Z-Y-Y-Z-Y-Z chain.
    const jointSpecs = [
      { id: "joint_1", label: "Joint 1 · Base Yaw", min: -170, max: 170, speed: 240, torque: 1.8 },
      { id: "joint_2", label: "Joint 2 · Shoulder Pitch", min: -100, max: 100, speed: 180, torque: 1.8 },
      { id: "joint_3", label: "Joint 3 · Elbow Pitch", min: -135, max: 135, speed: 180, torque: 1.6 },
      { id: "joint_4", label: "Joint 4 · Forearm Roll", min: -170, max: 170, speed: 200, torque: 1.4 },
      { id: "joint_5", label: "Joint 5 · Wrist Pitch", min: -125, max: 125, speed: 200, torque: 1.4 },
      { id: "joint_6", label: "Joint 6 · Tool Roll", min: -180, max: 180, speed: 240, torque: 1.2 },
    ] as const;
    rows = jointSpecs.map((spec, idx) => ({
      id: spec.id,
      label: spec.label,
      nodeKind: "actuator" as const,
      category: "actuator" as const,
      model: "sim.servo",
      depends_on: idx === 0 ? [] : [jointSpecs[idx - 1]!.id],
      settings: {
        profile: "XL430",
        min_angle_deg: spec.min,
        max_angle_deg: spec.max,
        max_speed_deg_per_s: spec.speed,
        max_torque_nm: spec.torque,
      },
    }));
    rows.push(
      {
        id: "wrist_imu",
        label: "Wrist IMU",
        nodeKind: "sensor",
        category: "spatial",
        model: "sim.imu",
        depends_on: ["joint_6"],
        settings: { sample_rate_hz: 100.0 },
      },
      {
        id: "tool_gripper",
        label: "Tool Gripper",
        nodeKind: "actuator",
        category: "actuator",
        model: "sim.gripper",
        depends_on: ["joint_6"],
        settings: { min_aperture_m: 0.0, max_aperture_m: 0.08, max_force_n: 40.0 },
      },
    );
  } else if (template === "diff-drive") {
    rows = [
      {
        id: "left_encoder",
        label: "Left Encoder",
        nodeKind: "sensor",
        category: "feedback",
        model: "sim.encoder",
        depends_on: [],
        settings: { resolution_cpr: 4096 },
      },
      {
        id: "right_encoder",
        label: "Right Encoder",
        nodeKind: "sensor",
        category: "feedback",
        model: "sim.encoder",
        depends_on: [],
        settings: { resolution_cpr: 4096 },
      },
      {
        id: "left_wheel",
        label: "Left Wheel BLDC",
        nodeKind: "actuator",
        category: "actuator",
        model: "sim.bldc",
        depends_on: ["left_encoder"],
        settings: { max_rpm: 400.0, max_torque_nm: 4.0 },
      },
      {
        id: "right_wheel",
        label: "Right Wheel BLDC",
        nodeKind: "actuator",
        category: "actuator",
        model: "sim.bldc",
        depends_on: ["right_encoder"],
        settings: { max_rpm: 400.0, max_torque_nm: 4.0 },
      },
      {
        id: "base_imu",
        label: "Base IMU",
        nodeKind: "sensor",
        category: "spatial",
        model: "sim.imu",
        depends_on: [],
        settings: { sample_rate_hz: 100.0 },
      },
      {
        id: "front_range",
        label: "Front Range Sensor",
        nodeKind: "sensor",
        category: "spatial",
        model: "sim.range_sensor",
        depends_on: ["base_imu"],
        settings: { min_range_m: 0.05, max_range_m: 5.0, fov_deg: 20.0 },
      },
    ];
  } else if (template === "gimbal") {
    rows = [
      {
        id: "base_imu",
        label: "Stabilizer IMU",
        nodeKind: "sensor",
        category: "spatial",
        model: "sim.imu",
        depends_on: [],
        settings: { sample_rate_hz: 200.0 },
      },
      {
        id: "pan_servo",
        label: "Pan Servo (XL430)",
        nodeKind: "actuator",
        category: "actuator",
        model: "sim.servo",
        depends_on: ["base_imu"],
        settings: { profile: "XL430", min_angle_deg: -120, max_angle_deg: 120, max_speed_deg_per_s: 300, max_torque_nm: 1.4 },
      },
      {
        id: "tilt_servo",
        label: "Tilt Servo (XL430)",
        nodeKind: "actuator",
        category: "actuator",
        model: "sim.servo",
        depends_on: ["pan_servo"],
        settings: { profile: "XL430", min_angle_deg: -60, max_angle_deg: 60, max_speed_deg_per_s: 300, max_torque_nm: 1.4 },
      },
      {
        id: "inspection_cam",
        label: "Optical RGB-D Camera",
        nodeKind: "sensor",
        category: "vision",
        model: "mock.camera",
        depends_on: ["tilt_servo"],
        settings: { width: 1280, height: 720, fps: 60 },
      },
    ];
  }

  const robotDoc = {
    schema_version: "2",
    backend: "sim",
    physics_engine: physicsEngine,
    robot: {
      id: projectId,
      name: projectName,
      version: "0.1.0",
      description: projectDescription,
    },
    runtime: {
      tick_rate_hz: tickRateHz,
      log_level: "INFO",
      history_retention_days: 7,
    },
    components: rows.map((row) => ({
      id: row.id,
      category: row.category,
      model: row.model,
      ...(row.depends_on.length > 0 ? { depends_on: [...row.depends_on] } : {}),
      settings: { ...row.settings },
    })),
  };

  type GraphEdgeRow = {
    readonly id: string;
    readonly source: string;
    readonly target: string;
    readonly kind: "dependency" | "data" | "command" | "feedback" | "physical_connection";
    readonly topic?: string;
  };
  const edges: GraphEdgeRow[] = [];
  for (const row of rows) {
    for (const dep of row.depends_on) {
      edges.push({
        id: `dep-${dep}-${row.id}`,
        source: dep,
        target: row.id,
        kind: "dependency",
      });
    }
  }

  // Add realistic out-of-the-box signal channels so Data Flow and Builder immediately
  // illustrate closed-loop physical robotics routing.
  if (template === "6-dof-arm") {
    edges.push(
      { id: "fb-wrist-imu-j6", source: "wrist_imu", target: "joint_6", kind: "feedback", topic: "wrist_imu/orientation" },
      { id: "cmd-j6-gripper", source: "joint_6", target: "tool_gripper", kind: "command", topic: "tool_gripper/aperture_cmd" },
    );
  } else if (template === "4-dof-arm") {
    edges.push(
      { id: "cmd-wrist-gripper", source: "wrist_pitch", target: "end_gripper", kind: "command", topic: "end_gripper/aperture_cmd" },
      { id: "fb-gripper-wrist", source: "end_gripper", target: "wrist_pitch", kind: "feedback", topic: "end_gripper/force_state" },
    );
  } else if (template === "diff-drive") {
    edges.push(
      { id: "fb-lenc-lwheel", source: "left_encoder", target: "left_wheel", kind: "feedback", topic: "left_encoder/ticks" },
      { id: "fb-renc-rwheel", source: "right_encoder", target: "right_wheel", kind: "feedback", topic: "right_encoder/ticks" },
      { id: "data-range-imu", source: "front_range", target: "base_imu", kind: "data", topic: "perception/front_range_m" },
    );
  } else if (template === "gimbal") {
    edges.push(
      { id: "data-imu-pan", source: "base_imu", target: "pan_servo", kind: "data", topic: "stabilizer/imu_quat" },
      { id: "data-imu-tilt", source: "base_imu", target: "tilt_servo", kind: "data", topic: "stabilizer/imu_quat" },
      { id: "fb-tilt-imu", source: "tilt_servo", target: "base_imu", kind: "feedback", topic: "gimbal/tilt_state" },
      { id: "data-cam-tilt", source: "inspection_cam", target: "tilt_servo", kind: "data", topic: "optics/target_centroid" },
    );
  }

  const positions: Record<string, NodePosition> = {};
  for (const [idx, row] of rows.entries()) {
    positions[row.id] = { x: 60 + (idx % 3) * 300, y: 80 + Math.floor(idx / 3) * 190 };
  }

  return {
    manifest,
    robotYaml: `# HIYELX v1.0 Simulation-First Config (${template})\n${stringifyYaml(robotDoc)}`,
    graphYaml: stringifyYaml({
      schema_version: "1",
      nodes: rows.map((row) => ({
        id: row.id,
        kind: row.nodeKind,
        label: row.label,
        component_id: row.id,
        category: row.category,
        model: row.model,
      })),
      edges,
    }),
    layout: {
      schema_version: "1",
      positions,
    },
  };
}
