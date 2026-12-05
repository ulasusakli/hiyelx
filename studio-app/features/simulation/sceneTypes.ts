import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import type {
  ControlTuningParams,
  MotionAnalysisReport,
  MotionTaskStep,
  PlannedTrajectory,
} from "@hiyelx/kinematics-engine";

export type WorkpieceShape = "box" | "cylinder" | "sphere";
export type EnvironmentSourceTier = "hiyelx_official" | "simulation" | "community";

export interface EnvironmentTemplateSpec {
  readonly id: string;
  readonly name: string;
  readonly sourceTier: EnvironmentSourceTier;
  readonly publisher: string;
  readonly publishedAt: string;
  readonly version: string;
  readonly summary: string;
  readonly readme: string;
  readonly buildScene: (reachM?: number) => SharedSimulationScene;
}

export interface EnvironmentAssistedRecipe {
  readonly id: string;
  readonly title: string;
  readonly badge: string;
  readonly description: string;
  readonly templateId: string;
}

export interface ConveyorBeltSpec {
  readonly id: string;
  readonly name: string;
  /** World center of the top belt surface [x, y, z] in meters (Z-up robotics frame). */
  readonly position: readonly [number, number, number];
  readonly lengthM: number;
  readonly widthM: number;
  readonly heightM: number;
  /** Belt travel direction yaw in degrees (0 = +X, 90 = +Y). */
  readonly yawDeg: number;
  readonly running: boolean;
  /** Initial / steady belt speed in m/s. */
  readonly speedMps: number;
  /** Linear belt acceleration in m/s² (0 = constant velocity, >0 = accelerating). */
  readonly accelMps2: number;
  readonly maxSpeedMps: number;
  readonly loopRespawn: boolean;
}

export interface DynamicWorkpiece {
  readonly id: string;
  readonly name: string;
  readonly shape: WorkpieceShape;
  /** Base world position [x, y, z] in meters (used when free-moving). */
  readonly position: readonly [number, number, number];
  /** Initial velocity [vx, vy, vz] in m/s (used when free-moving). */
  readonly velocity: readonly [number, number, number];
  /** Constant linear acceleration [ax, ay, az] in m/s² (used when free-moving). */
  readonly acceleration: readonly [number, number, number];
  readonly sizeM: number;
  readonly massKg: number;
  readonly color: string;
  /** Optional conveyor binding; when set, workpiece rides on top of that conveyor belt. */
  readonly conveyorId: string | null;
  /** Initial signed offset along the conveyor length [-length/2, +length/2]. */
  readonly beltOffsetM: number;
}

export interface SimObstacleSpec {
  readonly id: string;
  readonly label: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly sizeM: number;
}

export interface SharedSimulationScene {
  readonly conveyors: readonly ConveyorBeltSpec[];
  readonly workpieces: readonly DynamicWorkpiece[];
  readonly obstacles: readonly SimObstacleSpec[];
  readonly dropZone: readonly [number, number, number];
}

export interface SharedMotionHandoff {
  readonly chainId: string;
  readonly planId?: string;
  readonly signature?: string;
  readonly trajectory: PlannedTrajectory;
  readonly report: MotionAnalysisReport;
  readonly steps: readonly MotionTaskStep[];
  readonly controlTuning: ControlTuningParams;
  readonly updatedAt: string;
}

export type RealToSimFaultKind =
  | "torque_saturation"
  | "latency"
  | "packet_loss"
  | "sensor_disconnect"
  | "obstacle_collision";

export interface RealToSimHandoff {
  readonly runId: string;
  readonly sessionId: string;
  readonly sequence: number;
  readonly offsetMs: number;
  readonly faultCode: string | null;
  readonly resourceIdentity: string | null;
  readonly summary: string;
  readonly suggestedFaultKind: RealToSimFaultKind | null;
  readonly createdAt: string;
}

export interface EvaluatedConveyorState {
  readonly spec: ConveyorBeltSpec;
  readonly instantSpeedMps: number;
  readonly displacementM: number;
  readonly dirX: number;
  readonly dirY: number;
}

export interface EvaluatedWorkpieceState {
  readonly spec: DynamicWorkpiece;
  readonly worldPos: readonly [number, number, number];
  readonly worldVel: readonly [number, number, number];
  readonly worldQuatWxyz?: readonly [number, number, number, number];
  readonly inContact?: boolean;
  readonly grasped: boolean;
  readonly placed: boolean;
}

export function createDefaultSharedScene(reachM = 0.52): SharedSimulationScene {
  const convX = Number(Math.min(0.32, Math.max(0.22, reachM * 0.48)).toFixed(2));
  const dropX = Number((-Math.min(0.26, Math.max(0.16, reachM * 0.42))).toFixed(2));
  return {
    conveyors: [
      {
        id: "conv-main",
        name: "Main Infeed Conveyor",
        position: [convX, 0.0, 0.14],
        lengthM: 0.78,
        widthM: 0.15,
        heightM: 0.14,
        yawDeg: 90,
        running: true,
        speedMps: 0.08,
        accelMps2: 0.0,
        maxSpeedMps: 0.45,
        loopRespawn: true,
      },
    ],
    workpieces: [
      {
        id: "part-1",
        name: "Calibration Block",
        shape: "box",
        position: [convX, -0.18, 0.162],
        velocity: [0, 0, 0],
        acceleration: [0, 0, 0],
        sizeM: 0.044,
        massKg: 0.25,
        color: "#2563eb",
        conveyorId: "conv-main",
        beltOffsetM: -0.22,
      },
      {
        id: "part-2",
        name: "Alloy Cylinder",
        shape: "cylinder",
        position: [convX, 0.12, 0.16],
        velocity: [0, 0, 0],
        acceleration: [0, 0, 0],
        sizeM: 0.04,
        massKg: 0.18,
        color: "#d97706",
        conveyorId: "conv-main",
        beltOffsetM: 0.08,
      },
      {
        id: "part-3",
        name: "Free Test Sphere",
        shape: "sphere",
        position: [0.06, -0.24, 0.022],
        velocity: [0.04, 0.0, 0.0],
        acceleration: [0.02, 0.0, 0.0],
        sizeM: 0.042,
        massKg: 0.12,
        color: "#059669",
        conveyorId: null,
        beltOffsetM: 0,
      },
    ],
    obstacles: [
      {
        id: "obs-1",
        label: "Obstacle #1",
        x: -0.22,
        y: -0.22,
        z: 0.14,
        sizeM: 0.09,
      },
    ],
    dropZone: [dropX, 0.06, 0.14],
  };
}

/**
 * Evaluates exact deterministic 3D positions and instantaneous velocities of every
 * conveyor belt (supporting constant velocity AND linear acceleration) and every
 * dynamic workpiece (conveyor-bound, free constant-velocity/accelerated, grasped, or placed).
 */
export function evaluateDynamicWorld(
  simTimeS: number,
  scene: SharedSimulationScene,
  options?: {
    readonly graspedPartId?: string | null;
    readonly eeWorld?: readonly [number, number, number];
    readonly placedPartIds?: ReadonlySet<string>;
  },
): {
  readonly conveyors: readonly EvaluatedConveyorState[];
  readonly workpieces: readonly EvaluatedWorkpieceState[];
} {
  const t = Math.max(0, simTimeS);
  const convMap = new Map<string, EvaluatedConveyorState>();

  const evaluatedConveyors: EvaluatedConveyorState[] = scene.conveyors.map((spec) => {
    const yawRad = (spec.yawDeg * Math.PI) / 180;
    const dirX = Math.cos(yawRad);
    const dirY = Math.sin(yawRad);
    if (!spec.running) {
      const state: EvaluatedConveyorState = {
        spec,
        instantSpeedMps: 0,
        displacementM: 0,
        dirX,
        dirY,
      };
      convMap.set(spec.id, state);
      return state;
    }

    const v0 = spec.speedMps;
    const a = spec.accelMps2;
    const vmax = Math.max(0.05, Math.abs(spec.maxSpeedMps));
    let instantSpeed = v0 + a * t;
    let disp = 0;

    if (Math.abs(a) < 1e-6) {
      instantSpeed = Math.max(-vmax, Math.min(vmax, v0));
      disp = instantSpeed * t;
    } else if (Math.abs(instantSpeed) <= vmax) {
      disp = v0 * t + 0.5 * a * t * t;
    } else {
      const vCap = Math.sign(instantSpeed) * vmax;
      const tSat = Math.max(0, (vCap - v0) / a);
      disp = v0 * tSat + 0.5 * a * tSat * tSat + vCap * (t - tSat);
      instantSpeed = vCap;
    }

    const state: EvaluatedConveyorState = {
      spec,
      instantSpeedMps: instantSpeed,
      displacementM: disp,
      dirX,
      dirY,
    };
    convMap.set(spec.id, state);
    return state;
  });

  const graspedId = options?.graspedPartId ?? null;
  const eeWorld = options?.eeWorld ?? ([0, 0, 0.25] as const);
  const placedIds = options?.placedPartIds ?? new Set<string>();

  const evaluatedWorkpieces: EvaluatedWorkpieceState[] = scene.workpieces.map((spec, idx) => {
    if (graspedId === spec.id) {
      return {
        spec,
        worldPos: [eeWorld[0], eeWorld[1], eeWorld[2] - spec.sizeM * 0.55],
        worldVel: [0, 0, 0],
        grasped: true,
        placed: false,
      };
    }

    if (placedIds.has(spec.id)) {
      const stackOffset = (idx % 3) * 0.032 - 0.032;
      return {
        spec,
        worldPos: [
          scene.dropZone[0] + stackOffset,
          scene.dropZone[1],
          scene.dropZone[2] + spec.sizeM * 0.5,
        ],
        worldVel: [0, 0, 0],
        grasped: false,
        placed: true,
      };
    }

    const conv = spec.conveyorId ? convMap.get(spec.conveyorId) : undefined;
    if (conv) {
      const halfLen = conv.spec.lengthM * 0.46;
      const span = halfLen * 2;
      let s = spec.beltOffsetM + conv.displacementM;
      if (conv.spec.loopRespawn && span > 1e-4) {
        s = ((((s + halfLen) % span) + span) % span) - halfLen;
      } else {
        s = Math.max(-halfLen, Math.min(halfLen, s));
      }
      const wx = conv.spec.position[0] + conv.dirX * s;
      const wy = conv.spec.position[1] + conv.dirY * s;
      const wz = conv.spec.position[2] + spec.sizeM * 0.5;
      return {
        spec,
        worldPos: [wx, wy, wz],
        worldVel: [conv.dirX * conv.instantSpeedMps, conv.dirY * conv.instantSpeedMps, 0],
        grasped: false,
        placed: false,
      };
    }

    // Free-moving workpiece with independent constant velocity + linear acceleration
    const [x0, y0, z0] = spec.position;
    const [vx0, vy0, vz0] = spec.velocity;
    const [ax, ay, az] = spec.acceleration;
    const rawX = x0 + vx0 * t + 0.5 * ax * t * t;
    const rawY = y0 + vy0 * t + 0.5 * ay * t * t;
    const rawZ = Math.max(spec.sizeM * 0.5, z0 + vz0 * t + 0.5 * az * t * t);
    // Keep free test objects inside a reasonable 1.2m studio cell boundary
    const bound = 0.72;
    const x = Math.max(-bound, Math.min(bound, rawX));
    const y = Math.max(-bound, Math.min(bound, rawY));
    return {
      spec,
      worldPos: [x, y, rawZ],
      worldVel: [vx0 + ax * t, vy0 + ay * t, rawZ > spec.sizeM * 0.5 ? vz0 + az * t : 0],
      grasped: false,
      placed: false,
    };
  });

  return { conveyors: evaluatedConveyors, workpieces: evaluatedWorkpieces };
}

export const HIYELX_ENVIRONMENT_TEMPLATES: readonly EnvironmentTemplateSpec[] = [
  {
    id: "env-tpl-conveyor-pick",
    name: "Industrial Conveyor Pick & Place Cell",
    sourceTier: "hiyelx_official",
    publisher: "HIYELX Simulation Lab",
    publishedAt: "2026-11-25",
    version: "1.0.0",
    summary:
      "Single infeed conveyor carrying industrial boxes & alloy cylinders past the robot base with a dedicated drop pallet and safety pillar.",
    readme:
      "Standard industrial line setup representing the external workcell around your HIYELX robot. Adjust conveyor speed, linear acceleration, product shapes, or obstacle coordinates live.",
    buildScene: (reachM = 0.52) => createDefaultSharedScene(reachM),
  },
  {
    id: "env-tpl-dual-palletize",
    name: "Dual-Line 2×2 Heavy Palletizing Cell",
    sourceTier: "hiyelx_official",
    publisher: "HIYELX Automation Team",
    publishedAt: "2026-11-27",
    version: "1.0.0",
    summary:
      "Two synchronized conveyors (infeed + outfeed) carrying 4 color-coded crates into a high-density 2×2 palletizing zone.",
    readme:
      "Designed for multi-product sorting and 2×2 palletizing cycles. Pairs directly with the `2×2 Palletizing` sample motion route in Motion Lab.",
    buildScene: (reachM = 0.58) => {
      const sideX = Number(Math.min(0.34, Math.max(0.24, reachM * 0.48)).toFixed(2));
      return {
        conveyors: [
          {
            id: "conv-infeed",
            name: "Infeed Sorting Belt",
            position: [sideX, 0.0, 0.14],
            lengthM: 0.86,
            widthM: 0.16,
            heightM: 0.14,
            yawDeg: 90,
            running: true,
            speedMps: 0.09,
            accelMps2: 0.0,
            maxSpeedMps: 0.5,
            loopRespawn: true,
          },
          {
            id: "conv-outfeed",
            name: "Outfeed Pallet Belt",
            position: [-sideX, 0.04, 0.14],
            lengthM: 0.72,
            widthM: 0.16,
            heightM: 0.14,
            yawDeg: 90,
            running: false,
            speedMps: 0.06,
            accelMps2: 0.0,
            maxSpeedMps: 0.4,
            loopRespawn: true,
          },
        ],
        workpieces: [
          {
            id: "crate-a1",
            name: "Crate A1 (Blue)",
            shape: "box",
            position: [sideX, -0.24, 0.164],
            velocity: [0, 0, 0],
            acceleration: [0, 0, 0],
            sizeM: 0.046,
            massKg: 0.35,
            color: "#2563eb",
            conveyorId: "conv-infeed",
            beltOffsetM: -0.26,
          },
          {
            id: "crate-a2",
            name: "Crate A2 (Amber)",
            shape: "box",
            position: [sideX, -0.06, 0.164],
            velocity: [0, 0, 0],
            acceleration: [0, 0, 0],
            sizeM: 0.046,
            massKg: 0.35,
            color: "#d97706",
            conveyorId: "conv-infeed",
            beltOffsetM: -0.06,
          },
          {
            id: "cyl-b1",
            name: "Canister B1 (Emerald)",
            shape: "cylinder",
            position: [sideX, 0.14, 0.162],
            velocity: [0, 0, 0],
            acceleration: [0, 0, 0],
            sizeM: 0.042,
            massKg: 0.28,
            color: "#059669",
            conveyorId: "conv-infeed",
            beltOffsetM: 0.14,
          },
          {
            id: "crate-a3",
            name: "Crate A3 (Violet)",
            shape: "box",
            position: [sideX, 0.3, 0.164],
            velocity: [0, 0, 0],
            acceleration: [0, 0, 0],
            sizeM: 0.046,
            massKg: 0.35,
            color: "#7c3aed",
            conveyorId: "conv-infeed",
            beltOffsetM: 0.28,
          },
        ],
        obstacles: [
          {
            id: "obs-guard-post",
            label: "Cell Guard Column",
            x: 0.0,
            y: -0.3,
            z: 0.18,
            sizeM: 0.085,
          },
        ],
        dropZone: [-sideX, 0.04, 0.14],
      };
    },
  },
  {
    id: "env-tpl-vision-bench",
    name: "QA Vision Inspection Bench",
    sourceTier: "community",
    publisher: "Anatolia Automation Labs",
    publishedAt: "2026-11-27",
    version: "1.0.0",
    summary:
      "Stationary precision inspection table holding three multi-shape test parts (box, cylinder, sphere) for 360° camera orbit QA.",
    readme:
      "Community workcell calibrated for wrist-camera visual inspection orbits and gentle desktop manipulation without moving belts.",
    buildScene: (reachM = 0.52) => {
      const r = Number(Math.min(0.24, Math.max(0.16, reachM * 0.4)).toFixed(2));
      return {
        conveyors: [],
        workpieces: [
          {
            id: "qa-pcb-box",
            name: "PCB Housing Sample",
            shape: "box",
            position: [r, 0.0, 0.08],
            velocity: [0, 0, 0],
            acceleration: [0, 0, 0],
            sizeM: 0.048,
            massKg: 0.18,
            color: "#2563eb",
            conveyorId: null,
            beltOffsetM: 0,
          },
          {
            id: "qa-bearing-cyl",
            name: "Machined Bearing",
            shape: "cylinder",
            position: [r * 0.6, 0.16, 0.08],
            velocity: [0, 0, 0],
            acceleration: [0, 0, 0],
            sizeM: 0.042,
            massKg: 0.22,
            color: "#059669",
            conveyorId: null,
            beltOffsetM: 0,
          },
          {
            id: "qa-calib-sphere",
            name: "Optical Calibration Sphere",
            shape: "sphere",
            position: [-r * 0.6, 0.14, 0.08],
            velocity: [0, 0, 0],
            acceleration: [0, 0, 0],
            sizeM: 0.04,
            massKg: 0.1,
            color: "#d97706",
            conveyorId: null,
            beltOffsetM: 0,
          },
        ],
        obstacles: [],
        dropZone: [-r, -0.06, 0.08],
      };
    },
  },
  {
    id: "env-tpl-obstacle-course",
    name: "BiRRT* Obstacle-Avoidance Cell",
    sourceTier: "community",
    publisher: "EuroFab Robotics Community",
    publishedAt: "2026-11-27",
    version: "1.0.0",
    summary:
      "Conveyor cell populated with two strategic workspace pillars designed to test BiRRT-Connect detouring and CHOMP clearance smoothing.",
    readme:
      "Stress-tests 6-stage collision-free planning and attached-payload clearance around rigid cell fixtures.",
    buildScene: (reachM = 0.56) => {
      const base = createDefaultSharedScene(reachM);
      return {
        ...base,
        obstacles: [
          {
            id: "obs-center-pillar",
            label: "Center Fixture Pillar",
            x: 0.02,
            y: 0.18,
            z: 0.22,
            sizeM: 0.095,
          },
          {
            id: "obs-side-guard",
            label: "Sensor Mast Guard",
            x: -0.18,
            y: -0.16,
            z: 0.18,
            sizeM: 0.085,
          },
        ],
      };
    },
  },
  {
    id: "env-tpl-empty-cell",
    name: "Clean Empty Lab Floor",
    sourceTier: "simulation",
    publisher: "HIYELX Simulation Lab",
    publishedAt: "2026-11-25",
    version: "1.0.0",
    summary:
      "Unobstructed free-space floor with zero conveyors or obstacles — ideal for custom layout authoring from scratch.",
    readme: "Start from an empty workspace and add your own conveyors, products, or obstacles.",
    buildScene: () => ({
      conveyors: [],
      workpieces: [],
      obstacles: [],
      dropZone: [-0.22, 0.06, 0.12],
    }),
  },
];

export const ENVIRONMENT_ASSISTED_RECIPES: readonly EnvironmentAssistedRecipe[] = [
  {
    id: "env-assist-conveyor-sort",
    title: "High-Speed Conveyor Sorting Cell",
    badge: "Conveyor · Dynamic Intercept",
    description:
      "Configures an active moving infeed belt with calibration block, alloy cylinder, drop zone, and safety pillar.",
    templateId: "env-tpl-conveyor-pick",
  },
  {
    id: "env-assist-dual-palletize",
    title: "Dual-Belt 2×2 Heavy Palletizer",
    badge: "Dual Conveyor · 4 Products",
    description:
      "Places synchronized infeed & outfeed conveyors with 4 industrial crates ready for palletizing cycles.",
    templateId: "env-tpl-dual-palletize",
  },
  {
    id: "env-assist-obstacle-rrt",
    title: "Collision-Avoidance BiRRT* Stress Cell",
    badge: "Obstacles · CHOMP Clearance",
    description:
      "Adds central fixture obstacles plus active conveyor workpieces to validate detour planning and Pre-Flight clearance gates.",
    templateId: "env-tpl-obstacle-course",
  },
];

export function findEnvironmentTemplate(id: string): EnvironmentTemplateSpec | null {
  return HIYELX_ENVIRONMENT_TEMPLATES.find((tpl) => tpl.id === id) ?? null;
}

export function serializeEnvironmentYaml(scene: SharedSimulationScene): string {
  const doc = {
    schema_version: "1",
    kind: "hiyelx.working_environment",
    drop_zone_m: [
      Number(scene.dropZone[0].toFixed(3)),
      Number(scene.dropZone[1].toFixed(3)),
      Number(scene.dropZone[2].toFixed(3)),
    ],
    conveyors: scene.conveyors.map((c) => ({
      id: c.id,
      name: c.name,
      position_m: [
        Number(c.position[0].toFixed(3)),
        Number(c.position[1].toFixed(3)),
        Number(c.position[2].toFixed(3)),
      ],
      length_m: c.lengthM,
      width_m: c.widthM,
      height_m: c.heightM,
      yaw_deg: c.yawDeg,
      running: c.running,
      speed_mps: c.speedMps,
      accel_mps2: c.accelMps2,
      max_speed_mps: c.maxSpeedMps,
      loop_respawn: c.loopRespawn,
    })),
    workpieces: scene.workpieces.map((w) => ({
      id: w.id,
      name: w.name,
      shape: w.shape,
      position_m: [
        Number(w.position[0].toFixed(3)),
        Number(w.position[1].toFixed(3)),
        Number(w.position[2].toFixed(3)),
      ],
      velocity_mps: [...w.velocity],
      acceleration_mps2: [...w.acceleration],
      size_m: w.sizeM,
      mass_kg: w.massKg,
      color: w.color,
      conveyor_id: w.conveyorId,
      belt_offset_m: w.beltOffsetM,
    })),
    obstacles: scene.obstacles.map((o) => ({
      id: o.id,
      label: o.label,
      position_m: [Number(o.x.toFixed(3)), Number(o.y.toFixed(3)), Number(o.z.toFixed(3))],
      size_m: o.sizeM,
    })),
  };
  return `# HIYELX Machine Working Environment (environment/environment.yaml)\n# Synced live across Builder, Motion Planning, and 3D Simulation\n${stringifyYaml(doc)}`;
}

function asVec3(val: unknown, fallback: readonly [number, number, number]): readonly [number, number, number] {
  if (
    Array.isArray(val) &&
    val.length === 3 &&
    val.every((n) => typeof n === "number" && Number.isFinite(n))
  ) {
    return [val[0] as number, val[1] as number, val[2] as number];
  }
  return fallback;
}

function asFinite(val: unknown, fallback: number): number {
  return typeof val === "number" && Number.isFinite(val) ? val : fallback;
}

export function parseEnvironmentYaml(
  yamlText: string,
): { readonly ok: true; readonly scene: SharedSimulationScene } | { readonly ok: false; readonly error: string } {
  try {
    const raw: unknown = parseYaml(yamlText);
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      return { ok: false, error: "Environment YAML root must be a mapping object." };
    }
    const obj = raw as Record<string, unknown>;
    const rawConveyors = Array.isArray(obj["conveyors"]) ? obj["conveyors"] : [];
    const rawWorkpieces = Array.isArray(obj["workpieces"]) ? obj["workpieces"] : [];
    const rawObstacles = Array.isArray(obj["obstacles"]) ? obj["obstacles"] : [];

    const conveyors: ConveyorBeltSpec[] = rawConveyors.map((item, idx) => {
      const rec = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
      return {
        id: typeof rec["id"] === "string" && rec["id"].trim() ? rec["id"].trim() : `conv-${idx + 1}`,
        name:
          typeof rec["name"] === "string" && rec["name"].trim()
            ? rec["name"].trim()
            : `Conveyor #${idx + 1}`,
        position: asVec3(rec["position_m"] ?? rec["position"], [0.26, 0, 0.14]),
        lengthM: Math.max(0.2, asFinite(rec["length_m"] ?? rec["lengthM"], 0.78)),
        widthM: Math.max(0.06, asFinite(rec["width_m"] ?? rec["widthM"], 0.15)),
        heightM: Math.max(0.04, asFinite(rec["height_m"] ?? rec["heightM"], 0.14)),
        yawDeg: asFinite(rec["yaw_deg"] ?? rec["yawDeg"], 90),
        running: typeof rec["running"] === "boolean" ? rec["running"] : true,
        speedMps: asFinite(rec["speed_mps"] ?? rec["speedMps"], 0.08),
        accelMps2: asFinite(rec["accel_mps2"] ?? rec["accelMps2"], 0.0),
        maxSpeedMps: Math.max(0.05, asFinite(rec["max_speed_mps"] ?? rec["maxSpeedMps"], 0.45)),
        loopRespawn: typeof rec["loop_respawn"] === "boolean" ? rec["loop_respawn"] : true,
      };
    });

    const convIds = new Set(conveyors.map((c) => c.id));
    const workpieces: DynamicWorkpiece[] = rawWorkpieces.map((item, idx) => {
      const rec = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
      const rawShape = rec["shape"];
      const shape: WorkpieceShape =
        rawShape === "cylinder" || rawShape === "sphere" ? rawShape : "box";
      const rawConvId = rec["conveyor_id"] ?? rec["conveyorId"];
      const conveyorId =
        typeof rawConvId === "string" && convIds.has(rawConvId) ? rawConvId : null;
      return {
        id: typeof rec["id"] === "string" && rec["id"].trim() ? rec["id"].trim() : `part-${idx + 1}`,
        name:
          typeof rec["name"] === "string" && rec["name"].trim()
            ? rec["name"].trim()
            : `Workpiece #${idx + 1}`,
        shape,
        position: asVec3(rec["position_m"] ?? rec["position"], [0.24, 0, 0.16]),
        velocity: asVec3(rec["velocity_mps"] ?? rec["velocity"], [0, 0, 0]),
        acceleration: asVec3(rec["acceleration_mps2"] ?? rec["acceleration"], [0, 0, 0]),
        sizeM: Math.max(0.015, asFinite(rec["size_m"] ?? rec["sizeM"], 0.044)),
        massKg: Math.max(0.01, asFinite(rec["mass_kg"] ?? rec["massKg"], 0.25)),
        color:
          typeof rec["color"] === "string" && rec["color"].trim() ? rec["color"].trim() : "#2563eb",
        conveyorId,
        beltOffsetM: asFinite(rec["belt_offset_m"] ?? rec["beltOffsetM"], 0),
      };
    });

    const obstacles: SimObstacleSpec[] = rawObstacles.map((item, idx) => {
      const rec = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
      const pos = asVec3(rec["position_m"], [
        asFinite(rec["x"], -0.2),
        asFinite(rec["y"], -0.2),
        asFinite(rec["z"], 0.14),
      ]);
      return {
        id: typeof rec["id"] === "string" && rec["id"].trim() ? rec["id"].trim() : `obs-${idx + 1}`,
        label:
          typeof rec["label"] === "string" && rec["label"].trim()
            ? rec["label"].trim()
            : `Obstacle #${idx + 1}`,
        x: pos[0],
        y: pos[1],
        z: pos[2],
        sizeM: Math.max(0.03, asFinite(rec["size_m"] ?? rec["sizeM"], 0.09)),
      };
    });

    const dropZone = asVec3(obj["drop_zone_m"] ?? obj["dropZone"], [-0.22, 0.06, 0.14]);
    return {
      ok: true,
      scene: { conveyors, workpieces, obstacles, dropZone },
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Invalid environment YAML syntax.",
    };
  }
}
