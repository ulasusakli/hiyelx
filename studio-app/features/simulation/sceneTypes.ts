import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import type {
  ControlTuningParams,
  MotionAnalysisReport,
  MotionTaskStep,
  ObstacleShapeKind,
  PlannedTrajectory,
  RobotArchetype,
  WorkspaceObstacle,
} from "@hiyelx/kinematics-engine";

export type WorkpieceShape = "cube" | "box" | "cylinder" | "sphere";
export type ObstacleShape = ObstacleShapeKind;
export type SimZoneKind = "place" | "pick" | "keep_out" | "waypoint" | "inspect";
export type SimZoneShape = "rect" | "circle";
export type EnvironmentVisibility = "community" | "workspace" | "local";

export interface SceneColorPreset {
  readonly colorName: string;
  readonly hex: string;
  readonly labelEn: string;
  readonly labelTr: string;
}

export const SCENE_COLOR_PRESETS: readonly SceneColorPreset[] = [
  { colorName: "blue", hex: "#2563eb", labelEn: "Blue", labelTr: "Mavi" },
  { colorName: "red", hex: "#dc2626", labelEn: "Red", labelTr: "Kırmızı" },
  { colorName: "green", hex: "#10b981", labelEn: "Green", labelTr: "Yeşil" },
  { colorName: "purple", hex: "#9333ea", labelEn: "Purple", labelTr: "Mor" },
  { colorName: "yellow", hex: "#eab308", labelEn: "Yellow", labelTr: "Sarı" },
  { colorName: "orange", hex: "#ea580c", labelEn: "Orange", labelTr: "Turuncu" },
  { colorName: "cyan", hex: "#0891b2", labelEn: "Cyan", labelTr: "Camgöbeği" },
  { colorName: "slate", hex: "#475569", labelEn: "Slate", labelTr: "Gri" },
];

export function inferColorNameFromHex(hex: string): string {
  const norm = hex.trim().toLowerCase();
  const exact = SCENE_COLOR_PRESETS.find((c) => c.hex.toLowerCase() === norm);
  if (exact) return exact.colorName;
  const match = /^#?([0-9a-f]{6})$/.exec(norm);
  if (!match) return "blue";
  const int = parseInt(match[1]!, 16);
  const r = (int >> 16) & 255;
  const g = (int >> 8) & 255;
  const b = int & 255;
  let best = SCENE_COLOR_PRESETS[0]!;
  let bestDist = Infinity;
  for (const preset of SCENE_COLOR_PRESETS) {
    const pInt = parseInt(preset.hex.slice(1), 16);
    const dr = r - ((pInt >> 16) & 255);
    const dg = g - ((pInt >> 8) & 255);
    const db = b - (pInt & 255);
    const dist = dr * dr + dg * dg + db * db;
    if (dist < bestDist) {
      bestDist = dist;
      best = preset;
    }
  }
  return best.colorName;
}

export type EnvironmentCategory =
  | "manipulation"
  | "assembly"
  | "mobile"
  | "mobile_manipulation"
  | "sandbox";

export interface EnvironmentTemplateSpec {
  readonly id: string;
  readonly name: string;
  readonly category?: EnvironmentCategory;
  readonly difficulty?: "Starter" | "Standard" | "Advanced";
  readonly recommendedRobots?: readonly string[];
  readonly recommendedArchetypes?: readonly RobotArchetype[];
  readonly visibility: EnvironmentVisibility;
  readonly publisher: string;
  readonly verified: boolean;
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
  /** Base world position [x, y, z] in meters (used when free-moving or stationary). */
  readonly position: readonly [number, number, number];
  /** Initial velocity [vx, vy, vz] in m/s (used when free-moving). */
  readonly velocity: readonly [number, number, number];
  /** Constant linear acceleration [ax, ay, az] in m/s² (used when free-moving). */
  readonly acceleration: readonly [number, number, number];
  readonly sizeM: number;
  /** Optional rectangular prism dimensions [widthX, depthY, heightZ] for shape === "box". */
  readonly sizeXyz?: readonly [number, number, number];
  readonly massKg: number;
  readonly color: string;
  /** Semantic color name used by HIYELX Cortex natural-language grounding (e.g. "blue", "red"). */
  readonly colorName?: string;
  /** Optional conveyor binding; when set, workpiece rides on top of that conveyor belt. */
  readonly conveyorId: string | null;
  /** Initial signed offset along the conveyor length [-length/2, +length/2]. */
  readonly beltOffsetM: number;
}

export interface SimObstacleSpec {
  readonly id: string;
  readonly label: string;
  /** Geometric shape of the obstacle; defaults to "sphere" for v1 compatibility. */
  readonly shape?: ObstacleShape;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Uniform size / diameter (sphere, cube, cylinder height/diameter fallback). */
  readonly sizeM: number;
  /** Full 3D dimensions [widthX, depthY, heightZ] for box (rectangular prism) or cylinder [dia, dia, height]. */
  readonly sizeXyz?: readonly [number, number, number];
  /** Z-axis rotation in degrees for rectangular prisms / cubes. */
  readonly yawDeg?: number;
  readonly color?: string;
}

export interface SimZoneSpec {
  readonly id: string;
  readonly name: string;
  readonly kind: SimZoneKind;
  readonly shape: SimZoneShape;
  /** World center [x, y, z] in meters (Z-up robotics frame; z is top surface / pad elevation). */
  readonly position: readonly [number, number, number];
  /** Dimensions [widthX, depthY, heightZ] in meters. For circle, widthX is diameter. */
  readonly sizeXyz: readonly [number, number, number];
  readonly yawDeg: number;
  readonly color: string;
  readonly colorName: string;
}

export interface SharedSimulationScene {
  readonly conveyors: readonly ConveyorBeltSpec[];
  readonly workpieces: readonly DynamicWorkpiece[];
  readonly obstacles: readonly SimObstacleSpec[];
  readonly zones?: readonly SimZoneSpec[];
  readonly dropZone: readonly [number, number, number];
}

export interface SharedMotionHandoff {
  readonly chainId: string;
  readonly planId?: string;
  readonly signature?: string;
  readonly taskInstruction?: string;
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

export function getSceneZones(scene: SharedSimulationScene): readonly SimZoneSpec[] {
  if (scene.zones && scene.zones.length > 0) return scene.zones;
  return [
    {
      id: "zone-green-place",
      name: "Green Place Zone",
      kind: "place",
      shape: "rect",
      position: scene.dropZone,
      sizeXyz: [0.18, 0.18, 0.014],
      yawDeg: 0,
      color: "#10b981",
      colorName: "green",
    },
  ];
}

export function syncPrimaryDropZone(scene: SharedSimulationScene): SharedSimulationScene {
  const zones = scene.zones ?? [];
  const primaryPlace = zones.find((z) => z.kind === "place");
  if (!primaryPlace) return scene;
  return {
    ...scene,
    dropZone: [primaryPlace.position[0], primaryPlace.position[1], primaryPlace.position[2]],
  };
}

/** Converts scene obstacles and keep-out zones into unified kinematics-engine collision obstacles. */
export function toWorkspaceObstacles(scene: SharedSimulationScene): readonly WorkspaceObstacle[] {
  const result: WorkspaceObstacle[] = scene.obstacles.map((obs) => {
    const shape: ObstacleShape = obs.shape ?? "sphere";
    const radiusM =
      shape === "sphere"
        ? obs.sizeM * 0.55
        : shape === "cylinder"
          ? (obs.sizeXyz?.[0] ?? obs.sizeM) * 0.5
          : obs.sizeM * 0.5;
    return {
      id: obs.id,
      name: obs.label,
      shape,
      position: [obs.x, obs.y, obs.z] as const,
      radiusM,
      ...(obs.sizeXyz
        ? { sizeXyz: obs.sizeXyz }
        : shape === "cube"
          ? { sizeXyz: [obs.sizeM, obs.sizeM, obs.sizeM] as const }
          : {}),
      ...(obs.yawDeg !== undefined ? { yawDeg: obs.yawDeg } : {}),
    };
  });

  for (const zone of scene.zones ?? []) {
    if (zone.kind !== "keep_out") continue;
    const h = Math.max(0.18, zone.sizeXyz[2]);
    result.push({
      id: `keepout-${zone.id}`,
      name: `${zone.name} (Keep-Out)`,
      shape: zone.shape === "circle" ? "cylinder" : "box",
      position: [zone.position[0], zone.position[1], zone.position[2] + h * 0.5] as const,
      radiusM: zone.sizeXyz[0] * 0.5,
      sizeXyz: [zone.sizeXyz[0], zone.sizeXyz[1], h],
      yawDeg: zone.yawDeg,
    });
  }
  return result;
}

export function createIndustrialSortScene(reachM = 0.56): SharedSimulationScene {
  const scale = Math.min(1.15, Math.max(0.74, reachM / 0.56));
  const pickX = Number((0.26 * scale).toFixed(2));
  const greenPos: readonly [number, number, number] = [
    Number((-0.24 * scale).toFixed(2)),
    Number((0.14 * scale).toFixed(2)),
    0.02,
  ];
  const purplePos: readonly [number, number, number] = [
    Number((-0.24 * scale).toFixed(2)),
    Number((-0.14 * scale).toFixed(2)),
    0.02,
  ];

  return {
    conveyors: [
      {
        id: "conv-main",
        name: "Infeed Sorting Conveyor",
        position: [pickX, 0.0, 0.12],
        lengthM: 0.72,
        widthM: 0.15,
        heightM: 0.12,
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
        id: "blue-cube",
        name: "Blue Cube",
        shape: "cube",
        position: [pickX, -0.14, 0.142],
        velocity: [0, 0, 0],
        acceleration: [0, 0, 0],
        sizeM: 0.044,
        massKg: 0.22,
        color: "#2563eb",
        colorName: "blue",
        conveyorId: "conv-main",
        beltOffsetM: -0.14,
      },
      {
        id: "red-cylinder",
        name: "Red Cylinder",
        shape: "cylinder",
        position: [pickX, 0.12, 0.142],
        velocity: [0, 0, 0],
        acceleration: [0, 0, 0],
        sizeM: 0.044,
        massKg: 0.18,
        color: "#dc2626",
        colorName: "red",
        conveyorId: "conv-main",
        beltOffsetM: 0.12,
      },
      {
        id: "yellow-cube",
        name: "Yellow Cube",
        shape: "cube",
        position: [Number((0.16 * scale).toFixed(2)), Number((-0.24 * scale).toFixed(2)), 0.022],
        velocity: [0, 0, 0],
        acceleration: [0, 0, 0],
        sizeM: 0.044,
        massKg: 0.16,
        color: "#eab308",
        colorName: "yellow",
        conveyorId: null,
        beltOffsetM: 0,
      },
    ],
    obstacles: [
      {
        id: "obs-divider-wall",
        label: "Safety Divider Prism",
        shape: "box",
        x: 0.0,
        y: 0.25 * scale,
        z: 0.09,
        sizeM: 0.12,
        sizeXyz: [0.055, 0.16, 0.18],
        yawDeg: 0,
        color: "#f43f5e",
      },
    ],
    zones: [
      {
        id: "zone-green-place",
        name: "Green Place Zone",
        kind: "place",
        shape: "rect",
        position: greenPos,
        sizeXyz: [0.16, 0.16, 0.016],
        yawDeg: 0,
        color: "#10b981",
        colorName: "green",
      },
      {
        id: "zone-purple-place",
        name: "Purple Place Zone",
        kind: "place",
        shape: "rect",
        position: purplePos,
        sizeXyz: [0.16, 0.16, 0.016],
        yawDeg: 0,
        color: "#9333ea",
        colorName: "purple",
      },
      {
        id: "zone-infeed-pick",
        name: "Infeed Pick Zone",
        kind: "pick",
        shape: "rect",
        position: [pickX, 0.0, 0.125],
        sizeXyz: [0.14, 0.34, 0.008],
        yawDeg: 0,
        color: "#2563eb",
        colorName: "blue",
      },
    ],
    dropZone: greenPos,
  };
}

export function createBimanualWorkbenchScene(): SharedSimulationScene {
  const greenPos: readonly [number, number, number] = [0.24, 0.28, 0.24];
  const purplePos: readonly [number, number, number] = [0.24, -0.28, 0.24];
  return {
    conveyors: [],
    workpieces: [
      {
        id: "blue-cube",
        name: "Blue Cube",
        shape: "cube",
        position: [0.26, 0.18, 0.262],
        velocity: [0, 0, 0],
        acceleration: [0, 0, 0],
        sizeM: 0.044,
        massKg: 0.18,
        color: "#2563eb",
        colorName: "blue",
        conveyorId: null,
        beltOffsetM: 0,
      },
      {
        id: "red-cylinder",
        name: "Red Cylinder",
        shape: "cylinder",
        position: [0.26, -0.18, 0.262],
        velocity: [0, 0, 0],
        acceleration: [0, 0, 0],
        sizeM: 0.044,
        massKg: 0.18,
        color: "#dc2626",
        colorName: "red",
        conveyorId: null,
        beltOffsetM: 0,
      },
    ],
    obstacles: [
      {
        id: "obs-table-riser",
        label: "Workbench Center Fixture",
        shape: "box",
        x: 0.36,
        y: 0.0,
        z: 0.11,
        sizeM: 0.12,
        sizeXyz: [0.12, 0.12, 0.22],
        yawDeg: 0,
        color: "#64748b",
      },
    ],
    zones: [
      {
        id: "zone-handover",
        name: "Center Handover Zone",
        kind: "inspect",
        shape: "circle",
        position: [0.26, 0.0, 0.32],
        sizeXyz: [0.14, 0.14, 0.012],
        yawDeg: 0,
        color: "#0891b2",
        colorName: "cyan",
      },
      {
        id: "zone-green-place",
        name: "Green Place Zone (Left)",
        kind: "place",
        shape: "rect",
        position: greenPos,
        sizeXyz: [0.15, 0.15, 0.014],
        yawDeg: 0,
        color: "#10b981",
        colorName: "green",
      },
      {
        id: "zone-purple-place",
        name: "Purple Place Zone (Right)",
        kind: "place",
        shape: "rect",
        position: purplePos,
        sizeXyz: [0.15, 0.15, 0.014],
        yawDeg: 0,
        color: "#9333ea",
        colorName: "purple",
      },
    ],
    dropZone: greenPos,
  };
}

export function createAmrNavigationArenaScene(): SharedSimulationScene {
  const dockPos: readonly [number, number, number] = [0.0, 0.0, 0.008];
  return {
    conveyors: [],
    workpieces: [
      {
        id: "pallet-beacon",
        name: "Blue Cargo Crate",
        shape: "box",
        position: [0.85, 0.52, 0.04],
        velocity: [0, 0, 0],
        acceleration: [0, 0, 0],
        sizeM: 0.08,
        sizeXyz: [0.12, 0.09, 0.08],
        massKg: 1.5,
        color: "#2563eb",
        colorName: "blue",
        conveyorId: null,
        beltOffsetM: 0,
      },
    ],
    obstacles: [
      {
        id: "obs-corridor-wall",
        label: "Corridor Partition Wall",
        shape: "box",
        x: 0.42,
        y: 0.12,
        z: 0.14,
        sizeM: 0.14,
        sizeXyz: [0.08, 0.46, 0.28],
        yawDeg: 0,
        color: "#f43f5e",
      },
      {
        id: "obs-column-north",
        label: "Warehouse Column",
        shape: "cylinder",
        x: -0.35,
        y: 0.48,
        z: 0.16,
        sizeM: 0.16,
        sizeXyz: [0.16, 0.16, 0.32],
        yawDeg: 0,
        color: "#f43f5e",
      },
    ],
    zones: [
      {
        id: "zone-station-a",
        name: "Green Station A",
        kind: "waypoint",
        shape: "rect",
        position: [0.88, 0.55, 0.008],
        sizeXyz: [0.34, 0.34, 0.012],
        yawDeg: 0,
        color: "#10b981",
        colorName: "green",
      },
      {
        id: "zone-station-b",
        name: "Purple Station B",
        kind: "waypoint",
        shape: "rect",
        position: [0.82, -0.58, 0.008],
        sizeXyz: [0.34, 0.34, 0.012],
        yawDeg: 0,
        color: "#9333ea",
        colorName: "purple",
      },
      {
        id: "zone-charging-dock",
        name: "Blue Charging Dock",
        kind: "waypoint",
        shape: "rect",
        position: [-0.62, -0.38, 0.008],
        sizeXyz: [0.32, 0.32, 0.012],
        yawDeg: 0,
        color: "#2563eb",
        colorName: "blue",
      },
      {
        id: "zone-hazard-keepout",
        name: "Red Hazard Keep-Out",
        kind: "keep_out",
        shape: "rect",
        position: [0.12, -0.52, 0.008],
        sizeXyz: [0.32, 0.26, 0.24],
        yawDeg: 0,
        color: "#dc2626",
        colorName: "red",
      },
    ],
    dropZone: dockPos,
  };
}

export function createOpticalRangeScene(): SharedSimulationScene {
  return {
    conveyors: [],
    workpieces: [
      {
        id: "target-blue",
        name: "Blue Optical Beacon",
        shape: "sphere",
        position: [0.46, 0.22, 0.28],
        velocity: [0, 0, 0],
        acceleration: [0, 0, 0],
        sizeM: 0.052,
        massKg: 0.1,
        color: "#2563eb",
        colorName: "blue",
        conveyorId: null,
        beltOffsetM: 0,
      },
      {
        id: "target-red",
        name: "Red Inspection Target",
        shape: "cube",
        position: [0.48, -0.24, 0.18],
        velocity: [0, 0, 0],
        acceleration: [0, 0, 0],
        sizeM: 0.052,
        massKg: 0.1,
        color: "#dc2626",
        colorName: "red",
        conveyorId: null,
        beltOffsetM: 0,
      },
      {
        id: "target-yellow",
        name: "Yellow Calibration Cylinder",
        shape: "cylinder",
        position: [0.52, 0.0, 0.34],
        velocity: [0, 0, 0],
        acceleration: [0, 0, 0],
        sizeM: 0.05,
        massKg: 0.1,
        color: "#eab308",
        colorName: "yellow",
        conveyorId: null,
        beltOffsetM: 0,
      },
    ],
    obstacles: [],
    zones: [
      {
        id: "zone-inspect-left",
        name: "Green Sector Left",
        kind: "inspect",
        shape: "circle",
        position: [0.46, 0.22, 0.01],
        sizeXyz: [0.16, 0.16, 0.01],
        yawDeg: 0,
        color: "#10b981",
        colorName: "green",
      },
      {
        id: "zone-inspect-right",
        name: "Purple Sector Right",
        kind: "inspect",
        shape: "circle",
        position: [0.48, -0.24, 0.01],
        sizeXyz: [0.16, 0.16, 0.01],
        yawDeg: 0,
        color: "#9333ea",
        colorName: "purple",
      },
    ],
    dropZone: [0.46, 0.22, 0.01],
  };
}

export function createDesktopKittingScene(reachM = 0.46): SharedSimulationScene {
  const s = Math.min(1.1, Math.max(0.8, reachM / 0.46));
  const trayA: readonly [number, number, number] = [
    Number((-0.18 * s).toFixed(2)),
    Number((0.12 * s).toFixed(2)),
    0.014,
  ];
  const trayB: readonly [number, number, number] = [
    Number((-0.18 * s).toFixed(2)),
    Number((-0.12 * s).toFixed(2)),
    0.014,
  ];
  return {
    conveyors: [],
    workpieces: [
      {
        id: "blue-kit-1",
        name: "Blue Module A",
        shape: "cube",
        position: [Number((0.22 * s).toFixed(2)), Number((0.1 * s).toFixed(2)), 0.02],
        velocity: [0, 0, 0],
        acceleration: [0, 0, 0],
        sizeM: 0.036,
        massKg: 0.12,
        color: "#2563eb",
        colorName: "blue",
        conveyorId: null,
        beltOffsetM: 0,
      },
      {
        id: "red-kit-2",
        name: "Red Module B",
        shape: "cube",
        position: [Number((0.22 * s).toFixed(2)), Number((-0.1 * s).toFixed(2)), 0.02],
        velocity: [0, 0, 0],
        acceleration: [0, 0, 0],
        sizeM: 0.036,
        massKg: 0.12,
        color: "#dc2626",
        colorName: "red",
        conveyorId: null,
        beltOffsetM: 0,
      },
      {
        id: "yellow-peg-3",
        name: "Yellow Pin C",
        shape: "cylinder",
        position: [Number((0.28 * s).toFixed(2)), 0.0, 0.02],
        velocity: [0, 0, 0],
        acceleration: [0, 0, 0],
        sizeM: 0.034,
        massKg: 0.09,
        color: "#eab308",
        colorName: "yellow",
        conveyorId: null,
        beltOffsetM: 0,
      },
    ],
    obstacles: [],
    zones: [
      {
        id: "zone-kit-pick",
        name: "Blue Feeder Tray",
        kind: "pick",
        shape: "rect",
        position: [Number((0.24 * s).toFixed(2)), 0.0, 0.01],
        sizeXyz: [0.16, 0.28, 0.01],
        yawDeg: 0,
        color: "#2563eb",
        colorName: "blue",
      },
      {
        id: "zone-green-place",
        name: "Green Kit Slot A",
        kind: "place",
        shape: "rect",
        position: trayA,
        sizeXyz: [0.14, 0.14, 0.012],
        yawDeg: 0,
        color: "#10b981",
        colorName: "green",
      },
      {
        id: "zone-purple-place",
        name: "Purple Kit Slot B",
        kind: "place",
        shape: "rect",
        position: trayB,
        sizeXyz: [0.14, 0.14, 0.012],
        yawDeg: 0,
        color: "#9333ea",
        colorName: "purple",
      },
    ],
    dropZone: trayA,
  };
}

export function createPalletizingBayScene(reachM = 0.85): SharedSimulationScene {
  const s = Math.min(1.2, Math.max(0.85, reachM / 0.85));
  const palletPos: readonly [number, number, number] = [
    Number((-0.34 * s).toFixed(2)),
    0.0,
    0.02,
  ];
  return {
    conveyors: [
      {
        id: "conv-pallet-infeed",
        name: "Carton Infeed Line",
        position: [Number((0.36 * s).toFixed(2)), 0.0, 0.16],
        lengthM: 0.9,
        widthM: 0.22,
        heightM: 0.16,
        yawDeg: 90,
        running: false,
        speedMps: 0.08,
        accelMps2: 0.0,
        maxSpeedMps: 0.45,
        loopRespawn: true,
      },
    ],
    workpieces: [
      {
        id: "carton-01",
        name: "Blue Carton #1",
        shape: "box",
        position: [Number((0.36 * s).toFixed(2)), -0.18, 0.19],
        velocity: [0, 0, 0],
        acceleration: [0, 0, 0],
        sizeM: 0.08,
        sizeXyz: [0.11, 0.08, 0.06],
        massKg: 0.85,
        color: "#2563eb",
        colorName: "blue",
        conveyorId: "conv-pallet-infeed",
        beltOffsetM: -0.18,
      },
      {
        id: "carton-02",
        name: "Orange Carton #2",
        shape: "box",
        position: [Number((0.36 * s).toFixed(2)), 0.14, 0.19],
        velocity: [0, 0, 0],
        acceleration: [0, 0, 0],
        sizeM: 0.08,
        sizeXyz: [0.11, 0.08, 0.06],
        massKg: 0.85,
        color: "#ea580c",
        colorName: "orange",
        conveyorId: "conv-pallet-infeed",
        beltOffsetM: 0.14,
      },
    ],
    obstacles: [
      {
        id: "obs-light-curtain",
        label: "Safety Light-Curtain Post",
        shape: "cylinder",
        x: 0.0,
        y: Number((0.42 * s).toFixed(2)),
        z: 0.28,
        sizeM: 0.08,
        sizeXyz: [0.08, 0.08, 0.56],
        yawDeg: 0,
        color: "#f43f5e",
      },
    ],
    zones: [
      {
        id: "zone-green-place",
        name: "Green Euro-Pallet Bay",
        kind: "place",
        shape: "rect",
        position: palletPos,
        sizeXyz: [0.34, 0.42, 0.02],
        yawDeg: 0,
        color: "#10b981",
        colorName: "green",
      },
      {
        id: "zone-pallet-pick",
        name: "Carton Pick Station",
        kind: "pick",
        shape: "rect",
        position: [Number((0.36 * s).toFixed(2)), 0.0, 0.165],
        sizeXyz: [0.18, 0.46, 0.01],
        yawDeg: 0,
        color: "#2563eb",
        colorName: "blue",
      },
      {
        id: "zone-operator-keepout",
        name: "Red Operator Curtain",
        kind: "keep_out",
        shape: "rect",
        position: [0.0, Number((0.48 * s).toFixed(2)), 0.01],
        sizeXyz: [0.5, 0.14, 0.45],
        yawDeg: 0,
        color: "#dc2626",
        colorName: "red",
      },
    ],
    dropZone: palletPos,
  };
}

export function createPcbInspectionBenchScene(): SharedSimulationScene {
  const passPos: readonly [number, number, number] = [-0.2, 0.16, 0.015];
  return {
    conveyors: [],
    workpieces: [
      {
        id: "pcb-unit-1",
        name: "Green PCB Assembly",
        shape: "box",
        position: [0.24, 0.0, 0.02],
        velocity: [0, 0, 0],
        acceleration: [0, 0, 0],
        sizeM: 0.07,
        sizeXyz: [0.09, 0.07, 0.018],
        massKg: 0.1,
        color: "#10b981",
        colorName: "green",
        conveyorId: null,
        beltOffsetM: 0,
      },
      {
        id: "pcb-unit-2",
        name: "Yellow Test Board",
        shape: "box",
        position: [0.24, -0.14, 0.02],
        velocity: [0, 0, 0],
        acceleration: [0, 0, 0],
        sizeM: 0.07,
        sizeXyz: [0.09, 0.07, 0.018],
        massKg: 0.1,
        color: "#eab308",
        colorName: "yellow",
        conveyorId: null,
        beltOffsetM: 0,
      },
    ],
    obstacles: [
      {
        id: "obs-camera-gantry",
        label: "Overhead Ring-Light Pillar",
        shape: "cylinder",
        x: 0.36,
        y: 0.16,
        z: 0.16,
        sizeM: 0.055,
        sizeXyz: [0.055, 0.055, 0.32],
        yawDeg: 0,
        color: "#64748b",
      },
    ],
    zones: [
      {
        id: "zone-qc-stage",
        name: "Yellow Vision QC Stage",
        kind: "inspect",
        shape: "circle",
        position: [0.24, 0.0, 0.01],
        sizeXyz: [0.16, 0.16, 0.01],
        yawDeg: 0,
        color: "#eab308",
        colorName: "yellow",
      },
      {
        id: "zone-green-place",
        name: "Green Pass Bin",
        kind: "place",
        shape: "rect",
        position: passPos,
        sizeXyz: [0.14, 0.14, 0.014],
        yawDeg: 0,
        color: "#10b981",
        colorName: "green",
      },
      {
        id: "zone-reject-bin",
        name: "Purple Rework Bin",
        kind: "place",
        shape: "rect",
        position: [-0.2, -0.16, 0.015],
        sizeXyz: [0.14, 0.14, 0.014],
        yawDeg: 0,
        color: "#9333ea",
        colorName: "purple",
      },
    ],
    dropZone: passPos,
  };
}

export function createDualArmAssemblyScene(): SharedSimulationScene {
  const outPos: readonly [number, number, number] = [0.34, 0.0, 0.24];
  return {
    conveyors: [],
    workpieces: [
      {
        id: "housing-left",
        name: "Blue Housing Shell",
        shape: "box",
        position: [0.22, 0.24, 0.26],
        velocity: [0, 0, 0],
        acceleration: [0, 0, 0],
        sizeM: 0.052,
        sizeXyz: [0.068, 0.05, 0.036],
        massKg: 0.18,
        color: "#2563eb",
        colorName: "blue",
        conveyorId: null,
        beltOffsetM: 0,
      },
      {
        id: "core-right",
        name: "Orange Actuator Core",
        shape: "cylinder",
        position: [0.22, -0.24, 0.26],
        velocity: [0, 0, 0],
        acceleration: [0, 0, 0],
        sizeM: 0.042,
        massKg: 0.16,
        color: "#ea580c",
        colorName: "orange",
        conveyorId: null,
        beltOffsetM: 0,
      },
      {
        id: "cap-left",
        name: "Red Top Cap",
        shape: "cube",
        position: [0.32, 0.24, 0.26],
        velocity: [0, 0, 0],
        acceleration: [0, 0, 0],
        sizeM: 0.04,
        massKg: 0.09,
        color: "#dc2626",
        colorName: "red",
        conveyorId: null,
        beltOffsetM: 0,
      },
    ],
    obstacles: [
      {
        id: "obs-center-jig",
        label: "Central Assembly Fixture",
        shape: "box",
        x: 0.26,
        y: 0.0,
        z: 0.12,
        sizeM: 0.1,
        sizeXyz: [0.1, 0.1, 0.2],
        yawDeg: 0,
        color: "#64748b",
      },
    ],
    zones: [
      {
        id: "zone-left-feeder",
        name: "Left Arm Feeder",
        kind: "pick",
        shape: "rect",
        position: [0.26, 0.24, 0.23],
        sizeXyz: [0.18, 0.14, 0.012],
        yawDeg: 0,
        color: "#2563eb",
        colorName: "blue",
      },
      {
        id: "zone-right-feeder",
        name: "Right Arm Feeder",
        kind: "pick",
        shape: "rect",
        position: [0.26, -0.24, 0.23],
        sizeXyz: [0.18, 0.14, 0.012],
        yawDeg: 0,
        color: "#0891b2",
        colorName: "cyan",
      },
      {
        id: "zone-green-place",
        name: "Green Finished Assembly",
        kind: "place",
        shape: "rect",
        position: outPos,
        sizeXyz: [0.16, 0.16, 0.014],
        yawDeg: 0,
        color: "#10b981",
        colorName: "green",
      },
    ],
    dropZone: outPos,
  };
}

export function createWarehouseAislesScene(): SharedSimulationScene {
  return {
    conveyors: [],
    workpieces: [
      {
        id: "tote-aisle-a",
        name: "Blue Logistics Tote",
        shape: "box",
        position: [1.05, 0.72, 0.05],
        velocity: [0, 0, 0],
        acceleration: [0, 0, 0],
        sizeM: 0.1,
        sizeXyz: [0.14, 0.1, 0.09],
        massKg: 2.0,
        color: "#2563eb",
        colorName: "blue",
        conveyorId: null,
        beltOffsetM: 0,
      },
      {
        id: "tote-aisle-b",
        name: "Orange Dispatch Tote",
        shape: "box",
        position: [1.05, -0.72, 0.05],
        velocity: [0, 0, 0],
        acceleration: [0, 0, 0],
        sizeM: 0.1,
        sizeXyz: [0.14, 0.1, 0.09],
        massKg: 1.8,
        color: "#ea580c",
        colorName: "orange",
        conveyorId: null,
        beltOffsetM: 0,
      },
    ],
    obstacles: [
      {
        id: "obs-rack-north",
        label: "North Shelving Rack",
        shape: "box",
        x: 0.35,
        y: 0.42,
        z: 0.22,
        sizeM: 0.2,
        sizeXyz: [0.76, 0.18, 0.44],
        yawDeg: 0,
        color: "#475569",
      },
      {
        id: "obs-rack-south",
        label: "South Shelving Rack",
        shape: "box",
        x: 0.35,
        y: -0.42,
        z: 0.22,
        sizeM: 0.2,
        sizeXyz: [0.76, 0.18, 0.44],
        yawDeg: 0,
        color: "#475569",
      },
      {
        id: "obs-pallet-pillar",
        label: "End-Cap Support Column",
        shape: "cylinder",
        x: -0.68,
        y: 0.0,
        z: 0.22,
        sizeM: 0.16,
        sizeXyz: [0.16, 0.16, 0.44],
        yawDeg: 0,
        color: "#f43f5e",
      },
    ],
    zones: [
      {
        id: "zone-wp-aisle-north",
        name: "North Rack Dock",
        kind: "waypoint",
        shape: "rect",
        position: [1.05, 0.72, 0.008],
        sizeXyz: [0.36, 0.32, 0.012],
        yawDeg: 0,
        color: "#10b981",
        colorName: "green",
      },
      {
        id: "zone-wp-aisle-south",
        name: "South Rack Dock",
        kind: "waypoint",
        shape: "rect",
        position: [1.05, -0.72, 0.008],
        sizeXyz: [0.36, 0.32, 0.012],
        yawDeg: 0,
        color: "#9333ea",
        colorName: "purple",
      },
      {
        id: "zone-wp-home",
        name: "Home Charging Pad",
        kind: "waypoint",
        shape: "rect",
        position: [-0.95, 0.0, 0.008],
        sizeXyz: [0.34, 0.34, 0.012],
        yawDeg: 0,
        color: "#2563eb",
        colorName: "blue",
      },
      {
        id: "zone-forklift-keepout",
        name: "Red Forklift Lane",
        kind: "keep_out",
        shape: "rect",
        position: [0.35, 0.96, 0.008],
        sizeXyz: [0.7, 0.22, 0.3],
        yawDeg: 0,
        color: "#dc2626",
        colorName: "red",
      },
    ],
    dropZone: [-0.95, 0.0, 0.008],
  };
}

export function createMobileTendingFloorScene(): SharedSimulationScene {
  const dropPos: readonly [number, number, number] = [0.85, -0.45, 0.38];
  return {
    conveyors: [],
    workpieces: [
      {
        id: "billet-blue",
        name: "Blue Machined Billet",
        shape: "cylinder",
        position: [0.82, 0.45, 0.42],
        velocity: [0, 0, 0],
        acceleration: [0, 0, 0],
        sizeM: 0.052,
        massKg: 0.65,
        color: "#2563eb",
        colorName: "blue",
        conveyorId: null,
        beltOffsetM: 0,
      },
      {
        id: "tote-yellow",
        name: "Yellow Calibration Block",
        shape: "cube",
        position: [0.82, 0.32, 0.42],
        velocity: [0, 0, 0],
        acceleration: [0, 0, 0],
        sizeM: 0.05,
        massKg: 0.45,
        color: "#eab308",
        colorName: "yellow",
        conveyorId: null,
        beltOffsetM: 0,
      },
    ],
    obstacles: [
      {
        id: "obs-center-barrier",
        label: "Cell Divider Guard",
        shape: "box",
        x: 0.42,
        y: 0.0,
        z: 0.2,
        sizeM: 0.16,
        sizeXyz: [0.08, 0.36, 0.4],
        yawDeg: 0,
        color: "#f43f5e",
      },
      {
        id: "obs-cnc-pedestal",
        label: "CNC Pedestal Column",
        shape: "box",
        x: 1.05,
        y: -0.45,
        z: 0.18,
        sizeM: 0.22,
        sizeXyz: [0.24, 0.32, 0.36],
        yawDeg: 0,
        color: "#475569",
      },
      {
        id: "obs-infeed-pedestal",
        label: "Infeed Shelf Table",
        shape: "box",
        x: 1.05,
        y: 0.42,
        z: 0.18,
        sizeM: 0.22,
        sizeXyz: [0.24, 0.36, 0.36],
        yawDeg: 0,
        color: "#475569",
      },
    ],
    zones: [
      {
        id: "zone-hera-pick",
        name: "Infeed Shelf Pick",
        kind: "pick",
        shape: "rect",
        position: [0.82, 0.42, 0.38],
        sizeXyz: [0.24, 0.32, 0.015],
        yawDeg: 0,
        color: "#2563eb",
        colorName: "blue",
      },
      {
        id: "zone-green-place",
        name: "Green CNC Chuck Drop",
        kind: "place",
        shape: "rect",
        position: dropPos,
        sizeXyz: [0.24, 0.3, 0.015],
        yawDeg: 0,
        color: "#10b981",
        colorName: "green",
      },
      {
        id: "zone-hera-dock",
        name: "Hera Home Dock",
        kind: "waypoint",
        shape: "rect",
        position: [-0.45, 0.0, 0.01],
        sizeXyz: [0.42, 0.42, 0.012],
        yawDeg: 0,
        color: "#0891b2",
        colorName: "cyan",
      },
    ],
    dropZone: dropPos,
  };
}

export function createDefaultSharedScene(reachM = 0.56): SharedSimulationScene {
  return createIndustrialSortScene(reachM);
}

export function createDefaultSceneForRobotArchetype(
  archetype: RobotArchetype,
  reachM = 0.56,
): SharedSimulationScene {
  if (archetype === "bimanual") return createBimanualWorkbenchScene();
  if (archetype === "amr_diff") return createAmrNavigationArenaScene();
  if (archetype === "mobile_manipulator") return createMobileTendingFloorScene();
  if (archetype === "gimbal") return createOpticalRangeScene();
  return createIndustrialSortScene(reachM);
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
    readonly placedObjectPositions?: Readonly<Record<string, readonly [number, number, number]>>;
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
  const placedPositions = options?.placedObjectPositions;

  const evaluatedWorkpieces: EvaluatedWorkpieceState[] = scene.workpieces.map((spec, idx) => {
    const halfH = (spec.sizeXyz?.[2] ?? spec.sizeM) * 0.5;
    if (graspedId === spec.id) {
      return {
        spec,
        worldPos: [eeWorld[0], eeWorld[1], eeWorld[2] - halfH * 1.05],
        worldVel: [0, 0, 0],
        grasped: true,
        placed: false,
      };
    }

    const explicitPlacedPos = placedPositions?.[spec.id];
    if (explicitPlacedPos) {
      return {
        spec,
        worldPos: [
          explicitPlacedPos[0],
          explicitPlacedPos[1],
          Math.max(halfH, explicitPlacedPos[2]),
        ],
        worldVel: [0, 0, 0],
        grasped: false,
        placed: true,
      };
    }

    if (placedIds.has(spec.id)) {
      const stackOffset = (idx % 3) * 0.032 - 0.032;
      return {
        spec,
        worldPos: [
          scene.dropZone[0] + stackOffset,
          scene.dropZone[1],
          scene.dropZone[2] + halfH,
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
      // Support both top-surface Z (position[2] >= heightM * 0.5) and floor-anchored Z (position[2] = 0).
      const beltTopZ =
        conv.spec.position[2] < conv.spec.heightM * 0.5
          ? conv.spec.position[2] + conv.spec.heightM
          : conv.spec.position[2];
      const wz = beltTopZ + halfH;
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
    const rawZ = Math.max(halfH, z0 + vz0 * t + 0.5 * az * t * t);
    const bound = 10.0;
    const x = Math.max(-bound, Math.min(bound, rawX));
    const y = Math.max(-bound, Math.min(bound, rawY));
    return {
      spec,
      worldPos: [x, y, rawZ],
      worldVel: [vx0 + ax * t, vy0 + ay * t, rawZ > halfH ? vz0 + az * t : 0],
      grasped: false,
      placed: false,
    };
  });

  return { conveyors: evaluatedConveyors, workpieces: evaluatedWorkpieces };
}

export const HIYELX_ENVIRONMENT_TEMPLATES: readonly EnvironmentTemplateSpec[] = [
  {
    id: "env-tpl-industrial-sort",
    name: "Industrial Pick & Sort Cell",
    category: "manipulation",
    difficulty: "Standard",
    recommendedRobots: ["Discobolus A6", "Kouros S5"],
    recommendedArchetypes: ["arm"],
    visibility: "community",
    publisher: "hiyelx",
    verified: true,
    publishedAt: "2026-12-18",
    version: "2.1.0",
    summary:
      "Color-tagged Blue Cube, Red Cylinder, and Yellow Cube with Green & Purple Place Zones, infeed conveyor, and rectangular safety barrier.",
    readme:
      "Verified @hiyelx workcell designed for Discobolus A6, Kouros S5, and multi-step pick-and-place Python SDK workflows.",
    buildScene: (reachM = 0.56) => createIndustrialSortScene(reachM),
  },
  {
    id: "env-tpl-desktop-kitting",
    name: "Precision Desktop Kitting Tray",
    category: "manipulation",
    difficulty: "Starter",
    recommendedRobots: ["Kouros S5", "Discobolus A6"],
    recommendedArchetypes: ["arm"],
    visibility: "community",
    publisher: "hiyelx",
    verified: true,
    publishedAt: "2026-12-18",
    version: "2.1.0",
    summary:
      "Compact 460 mm benchtop layout with feeder tray, 3 small color-coded modules, and dual Green/Purple kit slots. Ideal for first-time Pick & Place.",
    readme:
      "Beginner-friendly obstacle-free tabletop workspace tailored to HIYELX Kouros S5 and Discobolus A6 Python quickstarts.",
    buildScene: (reachM = 0.46) => createDesktopKittingScene(reachM),
  },
  {
    id: "env-tpl-palletizing-bay",
    name: "CNC & Palletizing Bay",
    category: "manipulation",
    difficulty: "Advanced",
    recommendedRobots: ["Discobolus A6", "Hera M6"],
    recommendedArchetypes: ["arm", "mobile_manipulator"],
    visibility: "community",
    publisher: "hiyelx",
    verified: true,
    publishedAt: "2026-12-18",
    version: "2.1.0",
    summary:
      "Heavy-duty 850 mm reach cell with carton infeed conveyor, Euro-pallet drop bay, safety light-curtain pillar, and operator keep-out zone.",
    readme:
      "Full-reach industrial palletizing scene calibrated for Discobolus A6 (5 kg payload) and Hera M6.",
    buildScene: (reachM = 0.85) => createPalletizingBayScene(reachM),
  },
  {
    id: "env-tpl-pcb-inspection",
    name: "Optical QC & Inspection Bench",
    category: "assembly",
    difficulty: "Standard",
    recommendedRobots: ["Kouros S5", "Discobolus A6"],
    recommendedArchetypes: ["arm"],
    visibility: "community",
    publisher: "hiyelx",
    verified: true,
    publishedAt: "2026-12-18",
    version: "2.1.0",
    summary:
      "PCB visual inspection station featuring Yellow QC stage, overhead ring-light pillar obstacle, and Pass / Rework sorting bins.",
    readme:
      "Designed for wrist RGB-D camera capture (`camera.capture()`) and automated pass/reject sorting with Kouros S5 or Discobolus A6.",
    buildScene: () => createPcbInspectionBenchScene(),
  },
  {
    id: "env-tpl-bimanual-workbench",
    name: "Bimanual Tabletop Workbench",
    category: "assembly",
    difficulty: "Standard",
    recommendedRobots: ["Laocoon B8"],
    recommendedArchetypes: ["bimanual"],
    visibility: "community",
    publisher: "hiyelx",
    verified: true,
    publishedAt: "2026-12-18",
    version: "2.1.0",
    summary:
      "Dual-arm bench layout with symmetric left/right workpieces, Center Handover Zone, and dual Green & Purple Place Zones.",
    readme:
      "Verified @hiyelx workbench tailored for HIYELX Laocoon B8 synchronized dual-arm sorting and center handover tasks.",
    buildScene: () => createBimanualWorkbenchScene(),
  },
  {
    id: "env-tpl-dual-arm-assembly",
    name: "Dual-Arm Electronics Assembly",
    category: "assembly",
    difficulty: "Advanced",
    recommendedRobots: ["Laocoon B8"],
    recommendedArchetypes: ["bimanual"],
    visibility: "community",
    publisher: "hiyelx",
    verified: true,
    publishedAt: "2026-12-18",
    version: "2.1.0",
    summary:
      "Left/right arm feeder trays, central assembly fixture jig, 3 mating enclosure parts, and finished-assembly output pad.",
    readme:
      "Coordinated bimanual mating benchmark for HIYELX Laocoon B8 dual-arm assembly and 500 Hz Forge contact physics.",
    buildScene: () => createDualArmAssemblyScene(),
  },
  {
    id: "env-tpl-amr-arena",
    name: "AMR Navigation Arena",
    category: "mobile",
    difficulty: "Starter",
    recommendedRobots: ["Lagari R2", "Hera M6"],
    recommendedArchetypes: ["amr_diff", "mobile_manipulator"],
    visibility: "community",
    publisher: "hiyelx",
    verified: true,
    publishedAt: "2026-12-18",
    version: "2.1.0",
    summary:
      "Open 2.6 m × 2.6 m navigation arena with corridor partition wall, cylindrical column, Station A/B/Dock waypoints, and Red Keep-Out Zone.",
    readme:
      "Verified @hiyelx mobile navigation floor tailored for HIYELX Lagari R2 waypoint patrols and keep-out avoidance.",
    buildScene: () => createAmrNavigationArenaScene(),
  },
  {
    id: "env-tpl-warehouse-aisles",
    name: "Warehouse Aisle & Rack Corridor",
    category: "mobile",
    difficulty: "Advanced",
    recommendedRobots: ["Lagari R2", "Hera M6"],
    recommendedArchetypes: ["amr_diff", "mobile_manipulator"],
    visibility: "community",
    publisher: "hiyelx",
    verified: true,
    publishedAt: "2026-12-18",
    version: "2.1.0",
    summary:
      "Parallel shelving rack corridors, end-cap support column, North/South rack docks, Home Charging Pad, and Red Forklift Keep-Out Lane.",
    readme:
      "Structured intralogistics corridor scene for HIYELX Lagari R2 and Hera M6 multi-waypoint navigation routines.",
    buildScene: () => createWarehouseAislesScene(),
  },
  {
    id: "env-tpl-mobile-tending",
    name: "Mobile Machine-Tending Floor",
    category: "mobile_manipulation",
    difficulty: "Standard",
    recommendedRobots: ["Hera M6"],
    recommendedArchetypes: ["mobile_manipulator"],
    visibility: "community",
    publisher: "hiyelx",
    verified: true,
    publishedAt: "2026-12-18",
    version: "2.1.0",
    summary:
      "Dual-station tending floor with Infeed Shelf Pick table, CNC Chuck Drop pedestal, divider guard, graspable billets, and Hera Home Dock.",
    readme:
      "Purpose-built for HIYELX Hera M6 (AMR + 6-DOF arm): drive to infeed shelf, pick billet, transit around divider, and load CNC chuck.",
    buildScene: () => createMobileTendingFloorScene(),
  },
  {
    id: "env-tpl-clean-bench",
    name: "Clean Lab Floor",
    category: "sandbox",
    difficulty: "Starter",
    recommendedRobots: ["Discobolus A6", "Kouros S5", "Laocoon B8", "Lagari R2", "Hera M6"],
    recommendedArchetypes: ["arm", "bimanual", "amr_diff", "mobile_manipulator", "gimbal"],
    visibility: "community",
    publisher: "hiyelx",
    verified: true,
    publishedAt: "2026-12-18",
    version: "2.1.0",
    summary:
      "Unobstructed free-space floor with a single Green Place Zone — ideal for baseline calibration or importing a custom environment.yaml.",
    readme:
      "Verified @hiyelx clean baseline floor. Switch to the Code tab to upload or edit your own environment.yaml v2 file.",
    buildScene: () => ({
      conveyors: [],
      workpieces: [],
      obstacles: [],
      zones: [
        {
          id: "zone-green-place",
          name: "Green Place Zone",
          kind: "place",
          shape: "rect",
          position: [-0.24, 0.08, 0.02],
          sizeXyz: [0.16, 0.16, 0.016],
          yawDeg: 0,
          color: "#10b981",
          colorName: "green",
        },
      ],
      dropZone: [-0.24, 0.08, 0.02],
    }),
  },
];

const LEGACY_ENV_TEMPLATE_MAP: Readonly<Record<string, string>> = {
  "env-tpl-conveyor-pick": "env-tpl-industrial-sort",
  "env-tpl-obstacle-course": "env-tpl-amr-arena",
  "env-tpl-optical-range": "env-tpl-pcb-inspection",
};

export const ENVIRONMENT_ASSISTED_RECIPES: readonly EnvironmentAssistedRecipe[] = [
  {
    id: "env-assist-industrial-sort",
    title: "Industrial Pick & Sort Cell",
    badge: "Discobolus A6 · Multi-Zone",
    description:
      "Blue Cube, Red Cylinder, Yellow Cube, Green & Purple Place Zones, infeed conveyor, and rectangular barrier.",
    templateId: "env-tpl-industrial-sort",
  },
  {
    id: "env-assist-desktop-kitting",
    title: "Precision Desktop Kitting Tray",
    badge: "Kouros S5 · Starter",
    description:
      "Compact tabletop feeder tray with 3 modules and dual kit slots for first-time Python Pick & Place.",
    templateId: "env-tpl-desktop-kitting",
  },
  {
    id: "env-assist-bimanual-bench",
    title: "Bimanual Handover Workbench",
    badge: "Laocoon B8 · Dual-Arm",
    description:
      "Symmetric left/right workpieces, Center Handover Zone, and dual Green/Purple drop zones for Laocoon B8.",
    templateId: "env-tpl-bimanual-workbench",
  },
  {
    id: "env-assist-amr-arena",
    title: "AMR Corridor & Waypoint Arena",
    badge: "Lagari R2 · Mobile",
    description:
      "Corridor partition walls, Station A/B/Dock waypoints, and Red Keep-Out zone for Lagari R2.",
    templateId: "env-tpl-amr-arena",
  },
  {
    id: "env-assist-mobile-tending",
    title: "Mobile Machine-Tending Floor",
    badge: "Hera M6 · AMR + Arm",
    description:
      "Infeed shelf pick table, CNC chuck drop pedestal, divider barrier, and Hera Home Dock for mobile manipulation.",
    templateId: "env-tpl-mobile-tending",
  },
];

export function findEnvironmentTemplate(id: string): EnvironmentTemplateSpec | null {
  const canonicalId = LEGACY_ENV_TEMPLATE_MAP[id] ?? id;
  return HIYELX_ENVIRONMENT_TEMPLATES.find((tpl) => tpl.id === canonicalId) ?? null;
}

export function serializeEnvironmentYaml(scene: SharedSimulationScene): string {
  const zones = getSceneZones(scene);
  const doc = {
    schema_version: "2",
    kind: "hiyelx.working_environment",
    drop_zone_m: [
      Number(scene.dropZone[0].toFixed(3)),
      Number(scene.dropZone[1].toFixed(3)),
      Number(scene.dropZone[2].toFixed(3)),
    ],
    zones: zones.map((z) => ({
      id: z.id,
      name: z.name,
      kind: z.kind,
      shape: z.shape,
      position_m: [
        Number(z.position[0].toFixed(3)),
        Number(z.position[1].toFixed(3)),
        Number(z.position[2].toFixed(3)),
      ],
      size_xyz_m: [
        Number(z.sizeXyz[0].toFixed(3)),
        Number(z.sizeXyz[1].toFixed(3)),
        Number(z.sizeXyz[2].toFixed(3)),
      ],
      yaw_deg: z.yawDeg,
      color: z.color,
      color_name: z.colorName,
    })),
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
      ...(w.sizeXyz
        ? {
            size_xyz_m: [
              Number(w.sizeXyz[0].toFixed(3)),
              Number(w.sizeXyz[1].toFixed(3)),
              Number(w.sizeXyz[2].toFixed(3)),
            ],
          }
        : {}),
      mass_kg: w.massKg,
      color: w.color,
      color_name: w.colorName ?? inferColorNameFromHex(w.color),
      conveyor_id: w.conveyorId,
      belt_offset_m: w.beltOffsetM,
    })),
    obstacles: scene.obstacles.map((o) => ({
      id: o.id,
      label: o.label,
      shape: o.shape ?? "sphere",
      position_m: [Number(o.x.toFixed(3)), Number(o.y.toFixed(3)), Number(o.z.toFixed(3))],
      size_m: o.sizeM,
      ...(o.sizeXyz
        ? {
            size_xyz_m: [
              Number(o.sizeXyz[0].toFixed(3)),
              Number(o.sizeXyz[1].toFixed(3)),
              Number(o.sizeXyz[2].toFixed(3)),
            ],
          }
        : {}),
      yaw_deg: o.yawDeg ?? 0,
      ...(o.color ? { color: o.color } : {}),
    })),
  };
  return `# HIYELX Machine Working Environment v2 (environment/environment.yaml)\n# Synced live across Builder, Motion Studio (HIYELX Cortex), and 3D Simulation\n${stringifyYaml(doc)}`;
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
    const rawZones = Array.isArray(obj["zones"]) ? obj["zones"] : [];

    const conveyors: ConveyorBeltSpec[] = rawConveyors.map((item, idx) => {
      const rec = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
      return {
        id: typeof rec["id"] === "string" && rec["id"].trim() ? rec["id"].trim() : `conv-${idx + 1}`,
        name:
          typeof rec["name"] === "string" && rec["name"].trim()
            ? rec["name"].trim()
            : `Conveyor #${idx + 1}`,
        position: asVec3(rec["position_m"] ?? rec["position"], [0.26, 0, 0.12]),
        lengthM: Math.max(0.2, asFinite(rec["length_m"] ?? rec["lengthM"], 0.72)),
        widthM: Math.max(0.06, asFinite(rec["width_m"] ?? rec["widthM"], 0.15)),
        heightM: Math.max(0.04, asFinite(rec["height_m"] ?? rec["heightM"], 0.12)),
        yawDeg: asFinite(rec["yaw_deg"] ?? rec["yawDeg"], 90),
        running: typeof rec["running"] === "boolean" ? rec["running"] : false,
        speedMps: asFinite(rec["speed_mps"] ?? rec["speedMps"], 0.06),
        accelMps2: asFinite(rec["accel_mps2"] ?? rec["accelMps2"], 0.0),
        maxSpeedMps: Math.max(0.05, asFinite(rec["max_speed_mps"] ?? rec["maxSpeedMps"], 0.4)),
        loopRespawn: typeof rec["loop_respawn"] === "boolean" ? rec["loop_respawn"] : true,
      };
    });

    const convIds = new Set(conveyors.map((c) => c.id));
    const workpieces: DynamicWorkpiece[] = rawWorkpieces.map((item, idx) => {
      const rec = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
      const rawShape = rec["shape"];
      const shape: WorkpieceShape =
        rawShape === "cube" || rawShape === "cylinder" || rawShape === "sphere" || rawShape === "box"
          ? rawShape
          : "cube";
      const rawConvId = rec["conveyor_id"] ?? rec["conveyorId"];
      const conveyorId =
        typeof rawConvId === "string" && convIds.has(rawConvId) ? rawConvId : null;
      const color =
        typeof rec["color"] === "string" && rec["color"].trim() ? rec["color"].trim() : "#2563eb";
      const sizeM = Math.max(0.015, asFinite(rec["size_m"] ?? rec["sizeM"], 0.044));
      const rawSizeXyz = rec["size_xyz_m"] ?? rec["sizeXyz"];
      const sizeXyz =
        Array.isArray(rawSizeXyz) && rawSizeXyz.length === 3
          ? asVec3(rawSizeXyz, [sizeM, sizeM, sizeM])
          : undefined;
      return {
        id: typeof rec["id"] === "string" && rec["id"].trim() ? rec["id"].trim() : `part-${idx + 1}`,
        name:
          typeof rec["name"] === "string" && rec["name"].trim()
            ? rec["name"].trim()
            : `Workpiece #${idx + 1}`,
        shape,
        position: asVec3(rec["position_m"] ?? rec["position"], [0.24, 0, 0.14]),
        velocity: asVec3(rec["velocity_mps"] ?? rec["velocity"], [0, 0, 0]),
        acceleration: asVec3(rec["acceleration_mps2"] ?? rec["acceleration"], [0, 0, 0]),
        sizeM,
        ...(sizeXyz ? { sizeXyz } : {}),
        massKg: Math.max(0.01, asFinite(rec["mass_kg"] ?? rec["massKg"], 0.22)),
        color,
        colorName:
          typeof rec["color_name"] === "string" && rec["color_name"].trim()
            ? rec["color_name"].trim().toLowerCase()
            : inferColorNameFromHex(color),
        conveyorId,
        beltOffsetM: asFinite(rec["belt_offset_m"] ?? rec["beltOffsetM"], 0),
      };
    });

    const obstacles: SimObstacleSpec[] = rawObstacles.map((item, idx) => {
      const rec = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
      const rawShape = rec["shape"];
      const shape: ObstacleShape =
        rawShape === "cube" || rawShape === "box" || rawShape === "cylinder" || rawShape === "sphere"
          ? rawShape
          : "sphere";
      const pos = asVec3(rec["position_m"], [
        asFinite(rec["x"], -0.2),
        asFinite(rec["y"], -0.2),
        asFinite(rec["z"], 0.14),
      ]);
      const sizeM = Math.max(0.03, asFinite(rec["size_m"] ?? rec["sizeM"], 0.09));
      const rawSizeXyz = rec["size_xyz_m"] ?? rec["sizeXyz"];
      const sizeXyz =
        Array.isArray(rawSizeXyz) && rawSizeXyz.length === 3
          ? asVec3(rawSizeXyz, [sizeM, sizeM, sizeM])
          : shape === "box"
            ? ([sizeM, sizeM * 1.6, sizeM * 1.4] as const)
            : undefined;
      return {
        id: typeof rec["id"] === "string" && rec["id"].trim() ? rec["id"].trim() : `obs-${idx + 1}`,
        label:
          typeof rec["label"] === "string" && rec["label"].trim()
            ? rec["label"].trim()
            : `Obstacle #${idx + 1}`,
        shape,
        x: pos[0],
        y: pos[1],
        z: pos[2],
        sizeM,
        ...(sizeXyz ? { sizeXyz } : {}),
        yawDeg: asFinite(rec["yaw_deg"] ?? rec["yawDeg"], 0),
        ...(typeof rec["color"] === "string" && rec["color"].trim()
          ? { color: rec["color"].trim() }
          : {}),
      };
    });

    const dropZone = asVec3(obj["drop_zone_m"] ?? obj["dropZone"], [-0.24, 0.08, 0.02]);

    const zones: SimZoneSpec[] =
      rawZones.length > 0
        ? rawZones.map((item, idx) => {
            const rec = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
            const rawKind = rec["kind"];
            const kind: SimZoneKind =
              rawKind === "place" ||
              rawKind === "pick" ||
              rawKind === "keep_out" ||
              rawKind === "waypoint" ||
              rawKind === "inspect"
                ? rawKind
                : "place";
            const shape: SimZoneShape = rec["shape"] === "circle" ? "circle" : "rect";
            const color =
              typeof rec["color"] === "string" && rec["color"].trim()
                ? rec["color"].trim()
                : kind === "keep_out"
                  ? "#dc2626"
                  : "#10b981";
            return {
              id: typeof rec["id"] === "string" && rec["id"].trim() ? rec["id"].trim() : `zone-${idx + 1}`,
              name:
                typeof rec["name"] === "string" && rec["name"].trim()
                  ? rec["name"].trim()
                  : `Zone #${idx + 1}`,
              kind,
              shape,
              position: asVec3(rec["position_m"] ?? rec["position"], dropZone),
              sizeXyz: asVec3(rec["size_xyz_m"] ?? rec["sizeXyz"], [0.16, 0.16, 0.016]),
              yawDeg: asFinite(rec["yaw_deg"] ?? rec["yawDeg"], 0),
              color,
              colorName:
                typeof rec["color_name"] === "string" && rec["color_name"].trim()
                  ? rec["color_name"].trim().toLowerCase()
                  : inferColorNameFromHex(color),
            };
          })
        : [
            {
              id: "zone-green-place",
              name: "Green Place Zone",
              kind: "place",
              shape: "rect",
              position: dropZone,
              sizeXyz: [0.16, 0.16, 0.016],
              yawDeg: 0,
              color: "#10b981",
              colorName: "green",
            },
          ];

    const primaryPlace = zones.find((z) => z.kind === "place");
    return {
      ok: true,
      scene: {
        conveyors,
        workpieces,
        obstacles,
        zones,
        dropZone: primaryPlace ? primaryPlace.position : dropZone,
      },
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Invalid environment YAML syntax.",
    };
  }
}
