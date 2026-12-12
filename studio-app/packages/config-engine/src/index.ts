import {
  YAMLParseError,
  parseDocument,
  stringify as stringifyYaml,
} from "yaml";
import { z } from "zod";
import {
  RUNTIME_COMPONENT_CATEGORIES,
  type RuntimeComponentCategory,
} from "@hiyelx/graph-engine";

export const SUPPORTED_ROBOT_SCHEMA_VERSION = "2" as const;
export const SUPPORTED_MACHINE_SCHEMA_VERSION = "3" as const;

export const BACKEND_MODES = ["sim", "hardware"] as const;
export type BackendMode = (typeof BACKEND_MODES)[number];

export const PHYSICS_ENGINES = ["kinematic", "mujoco", "pybullet"] as const;
export type PhysicsEngine = (typeof PHYSICS_ENGINES)[number];

const nonBlank = z.string().refine((value) => value.trim().length > 0, "Must not be blank");

export const robotMetadataSchema = z
  .object({
    id: nonBlank,
    name: nonBlank,
    version: nonBlank.default("0.1.0"),
    description: z.string().nullable().optional(),
    design_ref: nonBlank.nullable().optional(),
  })
  .strict();

export const runtimeSettingsSchema = z
  .object({
    tick_rate_hz: z.number().finite().positive().default(100.0),
    log_level: nonBlank.default("INFO"),
    history_retention_days: z.number().int().nonnegative().default(7),
  })
  .strict();

export const componentBindingSchema = z
  .object({
    joint: nonBlank.nullable().optional(),
    mount: nonBlank.nullable().optional(),
  })
  .strict()
  .superRefine((binding, ctx) => {
    const hasJoint = typeof binding.joint === "string" && binding.joint.trim().length > 0;
    const hasMount = typeof binding.mount === "string" && binding.mount.trim().length > 0;
    if (hasJoint === hasMount) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'bind_to must specify exactly one of "joint" or "mount"',
      });
    }
  });

export const jointCalibrationSchema = z
  .object({
    zero_offset_rad: z.number().finite().default(0.0),
    direction: z.union([z.literal(1), z.literal(-1)]).default(1),
    trim_rad: z.number().finite().default(0.0),
  })
  .strict();

export type ComponentBinding = z.infer<typeof componentBindingSchema>;
export type JointCalibration = z.infer<typeof jointCalibrationSchema>;

export function logicalToHardwareRad(logicalRad: number, cal: JointCalibration): number {
  return cal.direction * logicalRad + cal.zero_offset_rad + cal.trim_rad;
}

export function hardwareToLogicalRad(hardwareRad: number, cal: JointCalibration): number {
  return (hardwareRad - cal.zero_offset_rad - cal.trim_rad) * cal.direction;
}

export const frameTranslationSchema = z
  .object({
    x: z.number().finite().default(0),
    y: z.number().finite().default(0),
    z: z.number().finite().default(0),
  })
  .strict();

export const frameOrientationOvDegreesSchema = z
  .object({
    x: z.number().finite().default(0),
    y: z.number().finite().default(0),
    z: z.number().finite().default(1),
    th: z.number().finite().default(0),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (val.x === 0 && val.y === 0 && val.z === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Orientation vector (x, y, z) must be non-zero",
      });
    }
  });

export const frameOrientationSchema = z
  .object({
    type: z.literal("ov_degrees").default("ov_degrees"),
    value: frameOrientationOvDegreesSchema.default({ x: 0, y: 0, z: 1, th: 0 }),
  })
  .strict();

export const frameGeometrySchema = z
  .object({
    type: z.enum(["box", "sphere", "capsule"]).default("box"),
    x: z.number().finite().positive().optional(),
    y: z.number().finite().positive().optional(),
    z: z.number().finite().positive().optional(),
    r: z.number().finite().positive().optional(),
    l: z.number().finite().positive().optional(),
  })
  .strict()
  .superRefine((geom, ctx) => {
    if (geom.type === "box") {
      if (geom.x === undefined || geom.y === undefined || geom.z === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Box geometry requires positive x, y, and z dimensions (mm)",
        });
      }
    } else if (geom.type === "sphere") {
      if (geom.r === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Sphere geometry requires positive radius r (mm)",
        });
      }
    } else if (geom.type === "capsule") {
      if (geom.r === undefined || geom.l === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Capsule geometry requires positive radius r and length l (mm)",
        });
      }
    }
  });

export const componentFrameSchema = z
  .object({
    parent: nonBlank.default("world"),
    translation: frameTranslationSchema.default({ x: 0, y: 0, z: 0 }),
    orientation: frameOrientationSchema.default({
      type: "ov_degrees",
      value: { x: 0, y: 0, z: 1, th: 0 },
    }),
    geometry: frameGeometrySchema.nullable().optional(),
  })
  .strict();

export type FrameTranslationMm = z.infer<typeof frameTranslationSchema>;
export type FrameOrientation = z.infer<typeof frameOrientationSchema>;
export type FrameGeometryMm = z.infer<typeof frameGeometrySchema>;
export type ComponentFrame = z.infer<typeof componentFrameSchema>;

export function createDefaultComponentFrame(parent = "world"): ComponentFrame {
  return {
    parent,
    translation: { x: 0, y: 0, z: 0 },
    orientation: {
      type: "ov_degrees",
      value: { th: 0, x: 0, y: 0, z: 1 },
    },
  };
}

export const componentDefinitionSchema = z
  .object({
    id: nonBlank,
    category: z.enum(RUNTIME_COMPONENT_CATEGORIES),
    model: nonBlank,
    driver: nonBlank.nullable().optional(),
    bind_to: componentBindingSchema.nullable().optional(),
    calibration: jointCalibrationSchema.nullable().optional(),
    frame: componentFrameSchema.nullable().optional(),
    settings: z.record(z.string(), z.unknown()).default({}),
    depends_on: z.array(nonBlank).default([]),
  })
  .strict();

export const robotConfigSchema = z
  .object({
    schema_version: z.literal(SUPPORTED_ROBOT_SCHEMA_VERSION),
    backend: z.enum(BACKEND_MODES).default("sim"),
    physics_engine: z.enum(PHYSICS_ENGINES).default("kinematic"),
    robot: robotMetadataSchema,
    runtime: runtimeSettingsSchema.default({
      tick_rate_hz: 100.0,
      log_level: "INFO",
      history_retention_days: 7,
    }),
    components: z.array(componentDefinitionSchema),
  })
  .strict()
  .superRefine((config, ctx) => {
    const ids = new Set<string>();
    const boundJoints = new Set<string>();
    for (const [index, comp] of config.components.entries()) {
      if (ids.has(comp.id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["components", index, "id"],
          message: `Duplicate component identity "${comp.id}"`,
        });
      }
      ids.add(comp.id);
      const boundJoint = comp.bind_to?.joint?.trim();
      if (boundJoint) {
        if (boundJoints.has(boundJoint)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["components", index, "bind_to", "joint"],
            message: `Multiple components bind to the same URDF joint "${boundJoint}"`,
          });
        }
        boundJoints.add(boundJoint);
      }
    }

    for (const [index, comp] of config.components.entries()) {
      const seenDeps = new Set<string>();
      for (const dep of comp.depends_on) {
        if (dep === comp.id) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["components", index, "depends_on"],
            message: `Component "${comp.id}" cannot depend on itself`,
          });
        } else if (!ids.has(dep)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["components", index, "depends_on"],
            message: `Component "${comp.id}" depends on unknown component "${dep}"`,
          });
        } else if (seenDeps.has(dep)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["components", index, "depends_on"],
            message: `Component "${comp.id}" lists duplicate dependency "${dep}"`,
          });
        }
        seenDeps.add(dep);
      }

      validateSimPresetSettings(comp, index, ctx);

      if (comp.frame) {
        const parent = comp.frame.parent.trim();
        if (parent === comp.id) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["components", index, "frame", "parent"],
            message: `Component "${comp.id}" frame parent cannot reference itself`,
          });
        } else if (parent !== "world" && !ids.has(parent)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["components", index, "frame", "parent"],
            message: `Component "${comp.id}" frame parent "${parent}" must be "world" or an existing component id`,
          });
        }
      }
    }

    const frameParents = new Map<string, string>();
    for (const comp of config.components) {
      if (comp.frame) frameParents.set(comp.id, comp.frame.parent.trim());
    }
    for (const startId of frameParents.keys()) {
      const visited = new Set<string>([startId]);
      let cursor = frameParents.get(startId);
      while (cursor && cursor !== "world") {
        if (visited.has(cursor)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["components"],
            message: `Frame parent cycle detected involving component "${cursor}"`,
          });
          break;
        }
        visited.add(cursor);
        cursor = frameParents.get(cursor);
      }
    }

    const cycle = detectComponentDependencyCycle(config.components);
    if (cycle !== null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["components"],
        message: `Lifecycle dependency cycle detected: ${cycle.join(" -> ")}`,
      });
    }
  });

function finiteNumberOrUndefined(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function validateSimPresetSettings(
  comp: ComponentDefinition,
  index: number,
  ctx: z.RefinementCtx,
): void {
  const settings = comp.settings;
  if (comp.model === "sim.servo") {
    const minAngle = finiteNumberOrUndefined(settings["min_angle_deg"]);
    const maxAngle = finiteNumberOrUndefined(settings["max_angle_deg"]);
    const maxSpeed = finiteNumberOrUndefined(settings["max_speed_deg_per_s"]);
    const maxTorque = finiteNumberOrUndefined(settings["max_torque_nm"]);
    if (minAngle !== undefined && maxAngle !== undefined && minAngle >= maxAngle) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["components", index, "settings"],
        message: `SimServo "${comp.id}" min_angle_deg (${minAngle}) must be less than max_angle_deg (${maxAngle})`,
      });
    }
    if (maxSpeed !== undefined && maxSpeed <= 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["components", index, "settings", "max_speed_deg_per_s"],
        message: `SimServo "${comp.id}" max_speed_deg_per_s must be positive`,
      });
    }
    if (maxTorque !== undefined && maxTorque <= 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["components", index, "settings", "max_torque_nm"],
        message: `SimServo "${comp.id}" max_torque_nm must be positive`,
      });
    }
  } else if (comp.model === "sim.bldc") {
    const maxRpm = finiteNumberOrUndefined(settings["max_rpm"]);
    const maxTorque = finiteNumberOrUndefined(settings["max_torque_nm"]);
    if (maxRpm !== undefined && maxRpm <= 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["components", index, "settings", "max_rpm"],
        message: `SimBLDC "${comp.id}" max_rpm must be positive`,
      });
    }
    if (maxTorque !== undefined && maxTorque <= 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["components", index, "settings", "max_torque_nm"],
        message: `SimBLDC "${comp.id}" max_torque_nm must be positive`,
      });
    }
  } else if (comp.model === "sim.arm") {
    const speed = finiteNumberOrUndefined(settings["speed"]);
    if (speed !== undefined && speed <= 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["components", index, "settings", "speed"],
        message: `SimArm "${comp.id}" speed must be positive`,
      });
    }
  } else if (comp.model === "sim.gripper") {
    const minAp = finiteNumberOrUndefined(settings["min_aperture_m"]);
    const maxAp = finiteNumberOrUndefined(settings["max_aperture_m"]);
    const maxForce = finiteNumberOrUndefined(settings["max_force_n"]);
    const grabDelay = finiteNumberOrUndefined(settings["grab_delay_ms"]);
    if (minAp !== undefined && minAp < 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["components", index, "settings", "min_aperture_m"],
        message: `SimGripper "${comp.id}" min_aperture_m must be non-negative`,
      });
    }
    if (minAp !== undefined && maxAp !== undefined && minAp >= maxAp) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["components", index, "settings"],
        message: `SimGripper "${comp.id}" max_aperture_m must exceed min_aperture_m`,
      });
    }
    if (maxForce !== undefined && maxForce <= 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["components", index, "settings", "max_force_n"],
        message: `SimGripper "${comp.id}" max_force_n must be positive`,
      });
    }
    if (grabDelay !== undefined && grabDelay < 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["components", index, "settings", "grab_delay_ms"],
        message: `SimGripper "${comp.id}" grab_delay_ms must be non-negative`,
      });
    }
  } else if (comp.model === "sim.range_sensor") {
    const minRange = finiteNumberOrUndefined(settings["min_range_m"]);
    const maxRange = finiteNumberOrUndefined(settings["max_range_m"]);
    const fov = finiteNumberOrUndefined(settings["fov_deg"]);
    if (minRange !== undefined && minRange < 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["components", index, "settings", "min_range_m"],
        message: `SimRangeSensor "${comp.id}" min_range_m must be non-negative`,
      });
    }
    if (minRange !== undefined && maxRange !== undefined && minRange >= maxRange) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["components", index, "settings"],
        message: `SimRangeSensor "${comp.id}" max_range_m must exceed min_range_m`,
      });
    }
    if (fov !== undefined && (fov <= 0 || fov > 360)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["components", index, "settings", "fov_deg"],
        message: `SimRangeSensor "${comp.id}" fov_deg must be within (0, 360]`,
      });
    }
  } else if (comp.model === "sim.encoder") {
    const cpr = finiteNumberOrUndefined(settings["resolution_cpr"]);
    if (cpr !== undefined && (!Number.isInteger(cpr) || cpr <= 0)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["components", index, "settings", "resolution_cpr"],
        message: `SimEncoder "${comp.id}" resolution_cpr must be a positive integer`,
      });
    }
  } else if (comp.model === "sim.imu") {
    const hz = finiteNumberOrUndefined(settings["sample_rate_hz"]);
    if (hz !== undefined && hz <= 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["components", index, "settings", "sample_rate_hz"],
        message: `SimIMU "${comp.id}" sample_rate_hz must be positive`,
      });
    }
  }
}

export type ComponentDefinition = z.infer<typeof componentDefinitionSchema>;
export type RobotConfig = z.infer<typeof robotConfigSchema>;

function detectComponentDependencyCycle(
  components: readonly ComponentDefinition[],
): string[] | null {
  const depsById = new Map<string, readonly string[]>();
  for (const comp of components) {
    depsById.set(comp.id, comp.depends_on);
  }
  const visited = new Set<string>();
  const active = new Map<string, number>();
  const stack: string[] = [];

  function dfs(id: string): string[] | null {
    const existing = active.get(id);
    if (existing !== undefined) return [...stack.slice(existing), id];
    if (visited.has(id)) return null;
    active.set(id, stack.length);
    stack.push(id);
    for (const dep of [...(depsById.get(id) ?? [])].sort()) {
      if (!depsById.has(dep)) continue;
      const found = dfs(dep);
      if (found !== null) return found;
    }
    stack.pop();
    active.delete(id);
    visited.add(id);
    return null;
  }

  for (const id of [...depsById.keys()].sort()) {
    const found = dfs(id);
    if (found !== null) return found;
  }
  return null;
}

export interface ConfigValidationDiagnostic {
  readonly path: string;
  readonly message: string;
  readonly line: number | null;
  readonly column: number | null;
}

export type RobotConfigValidationResult =
  | { readonly ok: true; readonly config: RobotConfig; readonly diagnostics: readonly [] }
  | { readonly ok: false; readonly config: null; readonly diagnostics: readonly ConfigValidationDiagnostic[] };

/**
 * Fail-closed RobotConfig v2 parser & validator with line/column diagnostics.
 */
export function validateRobotConfigYaml(source: string): RobotConfigValidationResult {
  const doc = parseDocument(source, { prettyErrors: true });
  if (doc.errors.length > 0) {
    return {
      ok: false,
      config: null,
      diagnostics: doc.errors.map((err) => {
        const pos = err instanceof YAMLParseError ? err.linePos?.[0] : undefined;
        return {
          path: "<yaml>",
          message: err.message,
          line: pos?.line ?? null,
          column: pos?.col ?? null,
        };
      }),
    };
  }

  const raw: unknown = doc.toJS();
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return {
      ok: false,
      config: null,
      diagnostics: [
        {
          path: "<root>",
          message: "Document root must be a YAML mapping",
          line: 1,
          column: 1,
        },
      ],
    };
  }

  const rawRecord = raw as Record<string, unknown>;
  const version = rawRecord["schema_version"];
  if (
    version !== SUPPORTED_ROBOT_SCHEMA_VERSION &&
    version !== SUPPORTED_MACHINE_SCHEMA_VERSION
  ) {
    return {
      ok: false,
      config: null,
      diagnostics: [
        {
          path: "schema_version",
          message: `Unsupported schema_version "${String(version ?? "missing")}"; expected "${SUPPORTED_ROBOT_SCHEMA_VERSION}" or "${SUPPORTED_MACHINE_SCHEMA_VERSION}"`,
          line: 1,
          column: 1,
        },
      ],
    };
  }

  let candidateV2: unknown = rawRecord;
  if (version === SUPPORTED_MACHINE_SCHEMA_VERSION) {
    const rawParts = rawRecord["parts"];
    if (!Array.isArray(rawParts) || rawParts.length === 0) {
      return {
        ok: false,
        config: null,
        diagnostics: [
          {
            path: "parts",
            message: 'Schema v3 requires a non-empty "parts" list with a "main" part',
            line: null,
            column: null,
          },
        ],
      };
    }

    const mainPart = rawParts.find(
      (item): item is Record<string, unknown> =>
        item !== null && typeof item === "object" && (item as Record<string, unknown>)["role"] === "main",
    );
    if (!mainPart) {
      return {
        ok: false,
        config: null,
        diagnostics: [
          {
            path: "parts",
            message: 'Schema v3 requires at least one part with role: "main"',
            line: null,
            column: null,
          },
        ],
      };
    }

    const topology =
      rawRecord["topology"] !== null && typeof rawRecord["topology"] === "object"
        ? (rawRecord["topology"] as Record<string, unknown>)
        : {};
    const mainRuntime =
      mainPart["runtime"] !== null && typeof mainPart["runtime"] === "object"
        ? (mainPart["runtime"] as Record<string, unknown>)
        : {};
    const machineId =
      typeof topology["machine_id"] === "string" && topology["machine_id"].trim().length > 0
        ? topology["machine_id"]
        : typeof mainPart["id"] === "string" && mainPart["id"].trim().length > 0
          ? mainPart["id"]
          : "hiyelx-machine";
    const machineName =
      typeof topology["machine_name"] === "string" && topology["machine_name"].trim().length > 0
        ? topology["machine_name"]
        : machineId;

    candidateV2 = {
      schema_version: SUPPORTED_ROBOT_SCHEMA_VERSION,
      backend: rawRecord["backend"] ?? "sim",
      physics_engine: rawRecord["physics_engine"] ?? "kinematic",
      robot: {
        id: machineId,
        name: machineName,
        version: "0.1.0",
      },
      runtime: {
        tick_rate_hz: mainRuntime["tick_rate_hz"] ?? 50.0,
        log_level: mainRuntime["log_level"] ?? "INFO",
        history_retention_days: mainRuntime["history_retention_days"] ?? 7,
      },
      components: Array.isArray(mainPart["components"]) ? mainPart["components"] : [],
    };
  }

  const parsed = robotConfigSchema.safeParse(candidateV2);
  if (!parsed.success) {
    return {
      ok: false,
      config: null,
      diagnostics: parsed.error.issues.map((issue) => ({
        path: issue.path.length > 0 ? issue.path.join(".") : "<root>",
        message: issue.message,
        line: null,
        column: null,
      })),
    };
  }

  return { ok: true, config: parsed.data, diagnostics: [] };
}

/**
 * Updates `robot.yaml` (v2) or `hiyelx.yaml` (v3) while preserving existing YAML comments
 * and formatting via the `yaml` Document CST whenever `baseYaml` parses cleanly.
 */
export function patchRobotConfigYamlRoundTrip(
  baseYaml: string,
  nextConfig: RobotConfig,
): string {
  const validated = robotConfigSchema.parse(nextConfig);
  const doc = parseDocument(baseYaml);
  if (doc.errors.length > 0 || !doc.contents) {
    return stringifyYaml(validated);
  }

  const normalizedComponents = validated.components.map((comp) => {
    const out: Record<string, unknown> = {
      id: comp.id,
      category: comp.category,
      model: comp.model,
    };
    if (comp.driver !== undefined && comp.driver !== null) out["driver"] = comp.driver;
    if (comp.bind_to !== undefined && comp.bind_to !== null) {
      out["bind_to"] =
        comp.bind_to.joint !== undefined && comp.bind_to.joint !== null
          ? { joint: comp.bind_to.joint }
          : { mount: comp.bind_to.mount };
    }
    if (comp.calibration !== undefined && comp.calibration !== null) {
      out["calibration"] = {
        zero_offset_rad: comp.calibration.zero_offset_rad,
        direction: comp.calibration.direction,
        trim_rad: comp.calibration.trim_rad,
      };
    }
    if (comp.frame !== undefined && comp.frame !== null) {
      const frameOut: Record<string, unknown> = {
        parent: comp.frame.parent,
        translation: {
          x: comp.frame.translation.x,
          y: comp.frame.translation.y,
          z: comp.frame.translation.z,
        },
        orientation: {
          type: comp.frame.orientation.type,
          value: {
            th: comp.frame.orientation.value.th,
            x: comp.frame.orientation.value.x,
            y: comp.frame.orientation.value.y,
            z: comp.frame.orientation.value.z,
          },
        },
      };
      if (comp.frame.geometry !== undefined && comp.frame.geometry !== null) {
        frameOut["geometry"] = { ...comp.frame.geometry };
      }
      out["frame"] = frameOut;
    }
    if (comp.depends_on.length > 0) out["depends_on"] = [...comp.depends_on];
    out["settings"] = { ...comp.settings };
    return out;
  });

  if (doc.get("schema_version") === SUPPORTED_MACHINE_SCHEMA_VERSION) {
    doc.setIn(["backend"], validated.backend);
    doc.setIn(["physics_engine"], validated.physics_engine);
    if (doc.hasIn(["topology", "machine_name"])) {
      doc.setIn(["topology", "machine_name"], validated.robot.name);
    }
    const rawJs = doc.toJS() as Record<string, unknown>;
    const rawParts = Array.isArray(rawJs["parts"]) ? rawJs["parts"] : [];
    const mainIdx = rawParts.findIndex(
      (part) => part !== null && typeof part === "object" && (part as Record<string, unknown>)["role"] === "main",
    );
    if (mainIdx >= 0) {
      doc.setIn(["parts", mainIdx, "runtime", "tick_rate_hz"], validated.runtime.tick_rate_hz);
      doc.setIn(["parts", mainIdx, "runtime", "log_level"], validated.runtime.log_level);
      doc.setIn(
        ["parts", mainIdx, "runtime", "history_retention_days"],
        validated.runtime.history_retention_days,
      );
      doc.setIn(["parts", mainIdx, "components"], normalizedComponents);
    }
    return doc.toString();
  }

  doc.setIn(["schema_version"], validated.schema_version);
  doc.setIn(["backend"], validated.backend);
  doc.setIn(["physics_engine"], validated.physics_engine);
  doc.setIn(["robot", "id"], validated.robot.id);
  doc.setIn(["robot", "name"], validated.robot.name);
  doc.setIn(["robot", "version"], validated.robot.version);
  if (validated.robot.description !== undefined && validated.robot.description !== null) {
    doc.setIn(["robot", "description"], validated.robot.description);
  }
  if (validated.robot.design_ref !== undefined && validated.robot.design_ref !== null) {
    doc.setIn(["robot", "design_ref"], validated.robot.design_ref);
  }
  doc.setIn(["runtime", "tick_rate_hz"], validated.runtime.tick_rate_hz);
  doc.setIn(["runtime", "log_level"], validated.runtime.log_level);
  doc.setIn(["runtime", "history_retention_days"], validated.runtime.history_retention_days);
  doc.setIn(["components"], normalizedComponents);
  return doc.toString();
}

export interface BuiltInModelSpec {
  readonly model: string;
  readonly label: string;
  readonly category: RuntimeComponentCategory;
  readonly defaultSettings: Readonly<Record<string, unknown>>;
  readonly capabilities: readonly string[];
}

export const BUILTIN_COMPONENT_CATALOG: readonly BuiltInModelSpec[] = [
  {
    model: "sim.arm",
    label: "HIYELX Simulated Arm (Discobolus A6 / Kouros S5)",
    category: "actuator",
    defaultSettings: {
      "arm-model": "discobolus-a6",
      "simulate-time": true,
      speed: 1.5,
    },
    capabilities: [
      "can_set_position",
      "can_set_velocity",
      "has_angular_position",
      "has_angular_velocity",
    ],
  },
  {
    model: "sim.gripper",
    label: "SimGripper",
    category: "actuator",
    defaultSettings: {
      grab_delay_ms: 250,
      min_aperture_m: 0.0,
      max_aperture_m: 0.08,
      max_force_n: 40.0,
    },
    capabilities: ["can_set_aperture", "can_set_torque"],
  },
  {
    model: "sim.servo",
    label: "SimServo (MG995/XL430)",
    category: "actuator",
    defaultSettings: {
      profile: "MG995",
      min_angle_deg: 0.0,
      max_angle_deg: 180.0,
      max_speed_deg_per_s: 300.0,
      max_torque_nm: 1.0,
    },
    capabilities: [
      "can_set_position",
      "can_set_velocity",
      "has_angular_position",
      "has_angular_velocity",
    ],
  },
  {
    model: "sim.bldc",
    label: "SimBLDC Brushless",
    category: "actuator",
    defaultSettings: { max_rpm: 1200.0, max_torque_nm: 5.0 },
    capabilities: [
      "can_set_velocity",
      "can_set_torque",
      "has_angular_position",
      "has_angular_velocity",
    ],
  },
  {
    model: "sim.imu",
    label: "SimIMU 9-DOF",
    category: "spatial",
    defaultSettings: { sample_rate_hz: 100.0 },
    capabilities: [
      "has_orientation_quaternion",
      "has_angular_velocity_3d",
      "has_linear_acceleration_3d",
    ],
  },
  {
    model: "sim.encoder",
    label: "SimEncoder",
    category: "feedback",
    defaultSettings: { resolution_cpr: 4096 },
    capabilities: ["has_encoder_ticks", "has_angular_position", "has_angular_velocity"],
  },
  {
    model: "sim.range_sensor",
    label: "SimRangeSensor",
    category: "spatial",
    defaultSettings: { min_range_m: 0.02, max_range_m: 4.0, fov_deg: 15.0 },
    capabilities: ["has_range_meters"],
  },
  {
    model: "mock.motor",
    label: "Simulated / Mock Motor",
    category: "actuator",
    defaultSettings: { max_rpm: 300.0 },
    capabilities: ["can_set_velocity", "has_angular_position", "has_angular_velocity"],
  },
  {
    model: "mock.encoder",
    label: "Mock Wheel Encoder",
    category: "feedback",
    defaultSettings: { resolution: 4096 },
    capabilities: ["has_encoder_ticks", "has_angular_position", "has_angular_velocity"],
  },
  {
    model: "mock.imu",
    label: "Mock 9-DOF IMU",
    category: "spatial",
    defaultSettings: { sample_rate_hz: 100.0 },
    capabilities: [
      "has_orientation_quaternion",
      "has_angular_velocity_3d",
      "has_linear_acceleration_3d",
    ],
  },
  {
    model: "mock.camera",
    label: "Mock RGB Camera",
    category: "vision",
    defaultSettings: { width: 640, height: 480, fps: 30 },
    capabilities: ["can_stream_frames", "has_rgb_frame"],
  },
];

export interface DiffLine {
  readonly kind: "context" | "add" | "remove";
  readonly oldLine: number | null;
  readonly newLine: number | null;
  readonly text: string;
}

/**
 * Deterministic LCS line diff for Studio Configuration Diff View (M05).
 */
export function computeLineDiff(before: string, after: string): DiffLine[] {
  const a = before.split("\n");
  const b = after.split("\n");
  const n = a.length;
  const m = b.length;

  const dp: number[][] = Array.from({ length: n + 1 }, () => Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      const row = dp[i];
      const nextRow = dp[i + 1];
      if (!row || !nextRow) continue;
      if (a[i] === b[j]) {
        row[j] = (nextRow[j + 1] ?? 0) + 1;
      } else {
        row[j] = Math.max(nextRow[j] ?? 0, row[j + 1] ?? 0);
      }
    }
  }

  const result: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      result.push({ kind: "context", oldLine: i + 1, newLine: j + 1, text: a[i] ?? "" });
      i += 1;
      j += 1;
    } else if ((dp[i + 1]?.[j] ?? 0) >= (dp[i]?.[j + 1] ?? 0)) {
      result.push({ kind: "remove", oldLine: i + 1, newLine: null, text: a[i] ?? "" });
      i += 1;
    } else {
      result.push({ kind: "add", oldLine: null, newLine: j + 1, text: b[j] ?? "" });
      j += 1;
    }
  }
  while (i < n) {
    result.push({ kind: "remove", oldLine: i + 1, newLine: null, text: a[i] ?? "" });
    i += 1;
  }
  while (j < m) {
    result.push({ kind: "add", oldLine: null, newLine: j + 1, text: b[j] ?? "" });
    j += 1;
  }
  return result;
}
