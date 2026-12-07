import { type ChangeEvent, type DragEvent, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Compass,
  Cpu,
  FileArchive,
  GitFork,
  Globe,
  HardDrive,
  Layers,
  Link2,
  Lock,
  RefreshCw,
  Sliders,
  Sparkles,
  Upload,
  UploadCloud,
  X,
} from "lucide-react";
import { stringify as stringifyYaml } from "yaml";
import type {
  BindingVerificationReport,
  LibraryDesignDetail,
  LibraryVisibility,
  StudioApiClient,
} from "@hiyelx/api-client";
import {
  logicalToHardwareRad,
  type BackendMode,
  type JointCalibration,
  type PhysicsEngine,
  type RobotConfig,
} from "@hiyelx/config-engine";
import type { Workspace } from "@hiyelx/workspace-engine";
import { GuidedCalibrationWizard } from "./GuidedCalibrationWizard.tsx";

type ScopeFilter = "all" | LibraryVisibility;
type ImportVisibility = "workspace" | "local";

interface CalibrationDraft {
  readonly zero_offset_rad: number;
  readonly direction: 1 | -1;
  readonly trim_rad: number;
}

const DEFAULT_CAL: CalibrationDraft = {
  zero_offset_rad: 0,
  direction: 1,
  trim_rad: 0,
};

const MAX_BROWSER_IMPORT_BYTES = 16 * 1024 * 1024; // 16 MiB cap matching StudioHost

const ACTUATOR_PRESETS = [
  { id: "", label: "Design Default (sim.servo / gripper)" },
  { id: "sim.servo", label: "sim.servo (HIYELX Forge Sim)" },
  { id: "sts3215.servo", label: "sts3215.servo (SO-101 Serial Bus)" },
  { id: "dynamixel.xl430", label: "dynamixel.xl430 (ROBOTIS Protocol 2.0)" },
  { id: "pwm.mg996r", label: "pwm.mg996r (Bench PCA9685 PWM)" },
] as const;

const ARCHETYPE_LABELS: Readonly<Record<string, string>> = {
  arm: "Robotic Arm",
  bimanual: "Dual-Arm",
  amr_diff: "Mobile Base",
  amr_skid: "Skid-Steer Base",
  mobile_manipulator: "Mobile Arm",
  gimbal: "Gimbal",
  custom: "Custom Robot",
};

const OFFLINE_STARTER_DESIGNS: readonly LibraryDesignDetail[] = [
  {
    ref: "community/so101-arm@1.0.0",
    id: "so101-arm",
    name: "SO-101 Desktop Manipulator (5-DOF + Gripper)",
    version: "1.0.0",
    archetype: "arm",
    visibility: "community",
    owner_workspace_id: null,
    forked_from: null,
    author: "hiyelx",
    license: "Apache-2.0",
    sha256: "so101ref0001",
    verified: true,
    source_provider: "builtin_offline",
    description:
      "LeRobot-compatible 5-DOF desktop arm + gripper ready for HIYELX Forge simulation and STS3215/MG996R bench calibration.",
    root_link: "base_link",
    floating_base: false,
    mesh_url_prefix: "/api/v1/library/mesh/community/so101-arm/1.0.0",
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
        accepted_categories: ["vision"],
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
        origin_xyz: [0, 0, 0.062],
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
        origin_xyz: [0.03, 0, 0.055],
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
        origin_xyz: [0, 0, 0.116],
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
        origin_xyz: [0, 0, 0.112],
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
        origin_xyz: [0, 0, 0.061],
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
        origin_xyz: [0.015, 0, 0.045],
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
    ref: "community/hiyelx-bimanual-starter@1.0.0",
    id: "hiyelx-bimanual-starter",
    name: "HIYELX Dual-Arm Bimanual Starter (4-DOF)",
    version: "1.0.0",
    archetype: "bimanual",
    visibility: "community",
    owner_workspace_id: null,
    forked_from: null,
    author: "hiyelx",
    license: "Apache-2.0",
    sha256: "bimanual0001",
    verified: true,
    source_provider: "builtin_offline",
    description:
      "Dual-arm URDF starter for multi-chain kinematics, head vision mount, and bimanual HIYELX Forge physics.",
    root_link: "torso_link",
    floating_base: false,
    mesh_url_prefix: "/api/v1/library/mesh/community/hiyelx-bimanual-starter/1.0.0",
    kinematic_groups: {
      arm_left: {
        joints: ["left_shoulder_pitch", "left_elbow_flex"],
        end_effector_link: "left_forearm_link",
        role: "manipulator",
      },
      arm_right: {
        joints: ["right_shoulder_pitch", "right_elbow_flex"],
        end_effector_link: "right_forearm_link",
        role: "manipulator",
      },
    },
    mounts: [
      {
        name: "head_camera_mount",
        parent_link: "torso_link",
        origin_xyz: [0.085, 0, 0.44],
        origin_rpy: [0, 0.25, 0],
        accepted_categories: ["vision"],
      },
      {
        name: "left_tool0",
        parent_link: "left_forearm_link",
        origin_xyz: [0, 0, 0.14],
        origin_rpy: [0, 0, 0],
        accepted_categories: ["actuator", "feedback"],
      },
      {
        name: "right_tool0",
        parent_link: "right_forearm_link",
        origin_xyz: [0, 0, 0.14],
        origin_rpy: [0, 0, 0],
        accepted_categories: ["actuator", "feedback"],
      },
    ],
    links: [],
    joints: [
      {
        name: "left_shoulder_pitch",
        joint_type: "revolute",
        parent_link: "torso_link",
        child_link: "left_upper_link",
        origin_xyz: [0, 0.16, 0.38],
        origin_rpy: [0, 0, 0],
        axis_xyz: [0, 1, 0],
        lower: -1.65,
        upper: 1.65,
        max_velocity: 3.2,
        max_effort: 4.5,
      },
      {
        name: "left_elbow_flex",
        joint_type: "revolute",
        parent_link: "left_upper_link",
        child_link: "left_forearm_link",
        origin_xyz: [0, 0, 0.16],
        origin_rpy: [0, 0, 0],
        axis_xyz: [0, 1, 0],
        lower: -1.75,
        upper: 1.75,
        max_velocity: 3.6,
        max_effort: 3.0,
      },
      {
        name: "right_shoulder_pitch",
        joint_type: "revolute",
        parent_link: "torso_link",
        child_link: "right_upper_link",
        origin_xyz: [0, -0.16, 0.38],
        origin_rpy: [0, 0, 0],
        axis_xyz: [0, 1, 0],
        lower: -1.65,
        upper: 1.65,
        max_velocity: 3.2,
        max_effort: 4.5,
      },
      {
        name: "right_elbow_flex",
        joint_type: "revolute",
        parent_link: "right_upper_link",
        child_link: "right_forearm_link",
        origin_xyz: [0, 0, 0.16],
        origin_rpy: [0, 0, 0],
        axis_xyz: [0, 1, 0],
        lower: -1.75,
        upper: 1.75,
        max_velocity: 3.6,
        max_effort: 3.0,
      },
    ],
    default_bindings: {
      left_shoulder_pitch: "sim.servo",
      left_elbow_flex: "sim.servo",
      right_shoulder_pitch: "sim.servo",
      right_elbow_flex: "sim.servo",
    },
  },
];

function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

async function readFileBytes(file: File): Promise<Uint8Array> {
  if (typeof file.arrayBuffer === "function") {
    return new Uint8Array(await file.arrayBuffer());
  }
  return new Promise<Uint8Array>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (reader.result instanceof ArrayBuffer) {
        resolve(new Uint8Array(reader.result));
      } else {
        resolve(new TextEncoder().encode(String(reader.result ?? "")));
      }
    };
    reader.onerror = () => reject(new Error("Could not read file bytes."));
    reader.readAsArrayBuffer(file);
  });
}

async function readFileText(file: File): Promise<string> {
  if (typeof file.text === "function") {
    return file.text();
  }
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(new Error("Could not read URDF file text."));
    reader.readAsText(file, "utf-8");
  });
}

function parseVec3(raw: string | null, fallback: [number, number, number]): [number, number, number] {
  if (!raw) return fallback;
  const parts = raw
    .trim()
    .split(/\s+/)
    .map((v) => Number(v));
  if (parts.length !== 3 || parts.some((v) => !Number.isFinite(v))) {
    return fallback;
  }
  return [parts[0]!, parts[1]!, parts[2]!];
}

function slugifyDesignId(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/\.(urdf|zip)$/i, "")
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return cleaned.length >= 2 ? cleaned.slice(0, 60) : "custom-robot";
}

function parseStandaloneUrdfOffline(
  xmlText: string,
  opts: {
    readonly filename: string;
    readonly friendlyName: string;
    readonly visibility: ImportVisibility;
    readonly workspaceSlug: string;
  },
): LibraryDesignDetail {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, "application/xml");
  if (doc.querySelector("parsererror")) {
    throw new Error("URDF XML could not be parsed. Verify the file is valid XML.");
  }
  const robotEl = doc.querySelector("robot");
  if (!robotEl) {
    throw new Error("Missing <robot> root element in URDF file.");
  }
  const linkEls = Array.from(robotEl.children).filter((el) => el.tagName.toLowerCase() === "link");
  if (linkEls.length === 0) {
    throw new Error("URDF defines no <link> elements.");
  }

  const linkNames = linkEls
    .map((el) => el.getAttribute("name")?.trim() ?? "")
    .filter((n) => n.length > 0);
  const childLinks = new Set<string>();
  const joints: LibraryDesignDetail["joints"] = [];
  const mounts: LibraryDesignDetail["mounts"] = [];
  const defaultBindings: Record<string, string> = {};

  const jointEls = Array.from(robotEl.children).filter(
    (el) => el.tagName.toLowerCase() === "joint",
  );
  for (const jel of jointEls) {
    const jname = jel.getAttribute("name")?.trim();
    const rawType = (jel.getAttribute("type") ?? "fixed").trim().toLowerCase();
    const jtype =
      rawType === "revolute" ||
      rawType === "continuous" ||
      rawType === "prismatic" ||
      rawType === "fixed"
        ? rawType
        : "fixed";
    const parent = jel.querySelector("parent")?.getAttribute("link")?.trim() ?? "";
    const child = jel.querySelector("child")?.getAttribute("link")?.trim() ?? "";
    if (!jname || !parent || !child) continue;
    childLinks.add(child);

    const originEl = jel.querySelector("origin");
    const axisEl = jel.querySelector("axis");
    const limitEl = jel.querySelector("limit");
    const originXyz = parseVec3(originEl?.getAttribute("xyz") ?? null, [0, 0, 0]);
    const originRpy = parseVec3(originEl?.getAttribute("rpy") ?? null, [0, 0, 0]);
    const axisXyz = parseVec3(axisEl?.getAttribute("xyz") ?? null, [0, 0, 1]);

    const lower = Number(limitEl?.getAttribute("lower") ?? "-3.1416");
    const upper = Number(limitEl?.getAttribute("upper") ?? "3.1416");
    const maxVel = Number(limitEl?.getAttribute("velocity") ?? "3.1416");
    const maxEffort = Number(limitEl?.getAttribute("effort") ?? "2.0");

    joints.push({
      name: jname,
      joint_type: jtype,
      parent_link: parent,
      child_link: child,
      origin_xyz: originXyz,
      origin_rpy: originRpy,
      axis_xyz: axisXyz,
      lower: Number.isFinite(lower) ? lower : -3.1416,
      upper: Number.isFinite(upper) ? upper : 3.1416,
      max_velocity: Number.isFinite(maxVel) && maxVel > 0 ? maxVel : 3.1416,
      max_effort: Number.isFinite(maxEffort) && maxEffort > 0 ? maxEffort : 2.0,
    });

    if (jtype === "fixed") {
      mounts.push({
        name: child,
        parent_link: parent,
        origin_xyz: originXyz,
        origin_rpy: originRpy,
        accepted_categories: ["vision", "spatial", "feedback"],
      });
    } else {
      const lowered = jname.toLowerCase();
      defaultBindings[jname] = lowered.includes("wheel")
        ? "sim.bldc"
        : lowered.includes("gripper") || lowered.includes("jaw")
          ? "sim.gripper"
          : "sim.servo";
    }
  }

  const rootLink = linkNames.find((n) => !childLinks.has(n)) ?? linkNames[0]!;
  const actuated = joints.filter((j) => j.joint_type !== "fixed");
  const hasLeft = actuated.some((j) => j.name.toLowerCase().includes("left"));
  const hasRight = actuated.some((j) => j.name.toLowerCase().includes("right"));
  const hasWheel = actuated.some((j) => j.name.toLowerCase().includes("wheel"));
  const archetype = hasWheel
    ? "amr_diff"
    : hasLeft && hasRight
      ? "bimanual"
      : "arm";

  const urdfRobotName = robotEl.getAttribute("name")?.trim() || opts.filename;
  const designId = slugifyDesignId(opts.friendlyName || urdfRobotName);
  const displayName = opts.friendlyName.trim() || urdfRobotName;
  const ref =
    opts.visibility === "workspace"
      ? `workspace/${opts.workspaceSlug}/${designId}@1.0.0`
      : `local/${designId}@1.0.0`;

  const kinematicGroups: LibraryDesignDetail["kinematic_groups"] =
    actuated.length > 0
      ? {
          primary: {
            joints: actuated.map((j) => j.name),
            end_effector_link: actuated[actuated.length - 1]!.child_link,
            role: hasWheel ? "mobile_base" : "manipulator",
          },
        }
      : {};

  return {
    ref,
    id: designId,
    name: displayName,
    version: "1.0.0",
    archetype,
    visibility: opts.visibility,
    owner_workspace_id: opts.visibility === "workspace" ? opts.workspaceSlug : null,
    forked_from: null,
    author: opts.visibility === "workspace" ? opts.workspaceSlug : "local",
    license: "Apache-2.0",
    sha256: `urdf${Date.now().toString(16).slice(-8)}`,
    verified: true,
    source_provider: "browser_urdf_import",
    description: `Imported from ${opts.filename} (${linkNames.length} links, ${actuated.length} actuated joints).`,
    root_link: rootLink,
    floating_base: hasWheel,
    mesh_url_prefix:
      opts.visibility === "workspace"
        ? `/api/v1/library/mesh/workspace/${opts.workspaceSlug}/${designId}/1.0.0`
        : `/api/v1/library/mesh/local/${designId}/1.0.0`,
    kinematic_groups: kinematicGroups,
    mounts,
    links: linkNames.map((n) => ({
      name: n,
      visuals: [],
      has_collision_override: false,
      mass_kg: null,
    })),
    joints,
    default_bindings: defaultBindings,
  };
}

function buildOfflineBoundYaml(
  design: LibraryDesignDetail,
  opts: {
    readonly backend: BackendMode;
    readonly physicsEngine: PhysicsEngine;
    readonly actuatorModel: string;
    readonly includeMounts: boolean;
    readonly calibrations: Readonly<Record<string, CalibrationDraft>>;
  },
): { readonly robotYaml: string; readonly verification: BindingVerificationReport } {
  const actuatedJoints = design.joints.filter((j) => j.joint_type !== "fixed");
  const components: Record<string, unknown>[] = actuatedJoints.map((j, idx) => {
    const model =
      opts.actuatorModel.trim() ||
      (opts.backend === "hardware"
        ? "dynamixel.xl430"
        : (design.default_bindings[j.name] ?? "sim.servo"));
    const cal = opts.calibrations[j.name] ?? DEFAULT_CAL;
    const hwA = logicalToHardwareRad(j.lower, cal);
    const hwB = logicalToHardwareRad(j.upper, cal);
    const hwLowerDeg = Number(((Math.min(hwA, hwB) * 180) / Math.PI).toFixed(2));
    const hwUpperDeg = Number(((Math.max(hwA, hwB) * 180) / Math.PI).toFixed(2));
    const maxSpeedDeg = Number(Math.max(10, (j.max_velocity * 180) / Math.PI).toFixed(2));
    const settings: Record<string, unknown> =
      model === "sim.gripper"
        ? {
            min_aperture_m: 0.0,
            max_aperture_m: 0.08,
            max_force_n: Number(Math.max(10, j.max_effort * 12).toFixed(2)),
          }
        : {
            ...(opts.backend === "hardware" || model !== "sim.servo" ? { bus_id: idx + 1 } : {}),
            min_angle_deg: hwLowerDeg < hwUpperDeg ? hwLowerDeg : -180,
            max_angle_deg: hwLowerDeg < hwUpperDeg ? hwUpperDeg : 180,
            max_speed_deg_per_s: maxSpeedDeg,
            max_torque_nm: Number(Math.max(0.25, j.max_effort).toFixed(3)),
          };
    return {
      id: j.name,
      category: "actuator",
      model,
      bind_to: { joint: j.name },
      calibration: {
        zero_offset_rad: cal.zero_offset_rad,
        direction: cal.direction,
        trim_rad: cal.trim_rad,
      },
      settings,
    };
  });

  const boundMounts: string[] = [];
  if (opts.includeMounts) {
    for (const mount of design.mounts) {
      if (mount.name === "tool0") continue;
      const isSpatial =
        mount.accepted_categories.includes("vision") ||
        mount.accepted_categories.includes("spatial");
      components.push({
        id: mount.name,
        category: isSpatial ? "spatial" : "feedback",
        model: isSpatial ? "sim.range_sensor" : "sim.imu",
        bind_to: { mount: mount.name },
        settings: isSpatial
          ? { min_range_m: 0.03, max_range_m: 2.5, fov_deg: 60.0 }
          : { sample_rate_hz: 100.0 },
      });
      boundMounts.push(mount.name);
    }
  }

  const doc = {
    schema_version: "2",
    backend: opts.backend,
    physics_engine: opts.physicsEngine,
    robot: {
      id: `${design.id}-robot`,
      name: `${design.name} Instance`,
      version: design.version,
      design_ref: design.ref,
    },
    runtime: {
      tick_rate_hz: 100.0,
      log_level: "INFO",
      history_retention_days: 7,
    },
    components,
  };

  return {
    robotYaml: stringifyYaml(doc),
    verification: {
      valid: true,
      design_ref: design.ref,
      bound_joints: actuatedJoints.map((j) => j.name),
      unbound_actuated_joints: [],
      bound_mounts: boundMounts,
      calibrated_components: actuatedJoints.map((j) => j.name),
      errors: [],
      warnings: [],
    },
  };
}

function visibilityBadgeClass(vis: LibraryVisibility): string {
  if (vis === "community") return "border-emerald-200 bg-emerald-50 text-emerald-700";
  if (vis === "workspace") return "border-indigo-200 bg-indigo-50 text-indigo-700";
  return "border-slate-200 bg-slate-100 text-slate-700";
}

function friendlyArchetype(archetype: string): string {
  return ARCHETYPE_LABELS[archetype] ?? archetype;
}

function extractCalibrationsFromConfig(
  config: RobotConfig | null | undefined,
): Record<string, CalibrationDraft> {
  if (!config) return {};
  const map: Record<string, CalibrationDraft> = {};
  for (const comp of config.components) {
    if (!comp.calibration) continue;
    const jointKey = comp.bind_to?.joint?.trim() || comp.id;
    map[jointKey] = {
      zero_offset_rad: comp.calibration.zero_offset_rad,
      direction: comp.calibration.direction,
      trim_rad: comp.calibration.trim_rad,
    };
  }
  return map;
}

export function DesignLibraryPanel({
  workspace,
  apiClient = null,
  activeDesignRef = null,
  currentRobotConfig = null,
  onApplyBoundRobotYaml,
  onClose,
  onStatusMessage,
}: {
  readonly workspace: Workspace;
  readonly apiClient?: StudioApiClient | null;
  readonly activeDesignRef?: string | null;
  readonly currentRobotConfig?: RobotConfig | null;
  readonly onApplyBoundRobotYaml: (robotYaml: string, designRef: string) => void;
  readonly onClose: () => void;
  readonly onStatusMessage?: (message: string) => void;
}) {
  const [scopeFilter, setScopeFilter] = useState<ScopeFilter>("all");
  const [designs, setDesigns] = useState<readonly LibraryDesignDetail[]>(OFFLINE_STARTER_DESIGNS);
  const [selectedRef, setSelectedRef] = useState<string>(
    activeDesignRef ?? OFFLINE_STARTER_DESIGNS[0]!.ref,
  );
  const [loading, setLoading] = useState(false);
  const [actionBusy, setActionBusy] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ readonly kind: "ok" | "error"; readonly text: string } | null>(null);
  const [lastVerification, setLastVerification] = useState<BindingVerificationReport | null>(null);

  // One-click URDF / ZIP import drawer state
  const [importOpen, setImportOpen] = useState(false);
  const [importName, setImportName] = useState("");
  const [importVisibility, setImportVisibility] = useState<ImportVisibility>("workspace");
  const [dragActive, setDragActive] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Machine-local binding & progressive-disclosure advanced calibration state
  const [backendMode, setBackendMode] = useState<BackendMode>(
    currentRobotConfig?.backend ?? "sim",
  );
  const [physicsEngine, setPhysicsEngine] = useState<PhysicsEngine>(
    currentRobotConfig?.physics_engine ?? "mujoco",
  );
  const [actuatorModel, setActuatorModel] = useState<string>("");
  const [includeMounts, setIncludeMounts] = useState<boolean>(true);
  const [calibrations, setCalibrations] = useState<Readonly<Record<string, CalibrationDraft>>>(() =>
    extractCalibrationsFromConfig(currentRobotConfig),
  );
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [wizardOpen, setWizardOpen] = useState(false);

  async function refreshFromHost(seedIfEmpty = false) {
    if (!apiClient) return;
    setLoading(true);
    try {
      let listed = await apiClient.listLibraryDesigns({ workspace_id: workspace.slug });
      if (seedIfEmpty && listed.count === 0) {
        listed = await apiClient.seedStarterDesigns(workspace.slug);
      }
      const details: LibraryDesignDetail[] = [];
      for (const item of listed.designs) {
        try {
          const det = await apiClient.getLibraryDesignDetail(item.ref, workspace.slug);
          details.push(det.design);
        } catch {
          // Skip unreadable item
        }
      }
      if (details.length > 0) {
        setDesigns(details);
        setSelectedRef((prev) =>
          details.some((d) => d.ref === prev) ? prev : details[0]!.ref,
        );
      }
    } catch {
      setFeedback({
        kind: "ok",
        text: "Offline catalog active (local StudioHost unreachable).",
      });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refreshFromHost(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiClient, workspace.slug]);

  const filteredDesigns = useMemo(
    () =>
      scopeFilter === "all"
        ? designs
        : designs.filter((d) => d.visibility === scopeFilter),
    [designs, scopeFilter],
  );

  const selectedDesign = useMemo(
    () =>
      filteredDesigns.find((d) => d.ref === selectedRef) ??
      designs.find((d) => d.ref === selectedRef) ??
      filteredDesigns[0] ??
      null,
    [designs, filteredDesigns, selectedRef],
  );

  const actuatedJoints = useMemo(
    () => (selectedDesign ? selectedDesign.joints.filter((j) => j.joint_type !== "fixed") : []),
    [selectedDesign],
  );

  function handleBackendChange(next: BackendMode) {
    setBackendMode(next);
    if (next === "hardware") {
      setShowAdvanced(true);
    }
  }

  function updateCalibration(jointName: string, patch: Partial<CalibrationDraft>) {
    setCalibrations((prev) => {
      const current = prev[jointName] ?? DEFAULT_CAL;
      return {
        ...prev,
        [jointName]: { ...current, ...patch },
      };
    });
  }

  async function handleImportFile(file: File | null | undefined) {
    if (!file) return;
    const lowerName = file.name.toLowerCase();
    if (!lowerName.endsWith(".urdf") && !lowerName.endsWith(".zip")) {
      setFeedback({
        kind: "error",
        text: "Please select a .urdf file or a .zip archive containing URDF + meshes.",
      });
      return;
    }
    if (file.size > MAX_BROWSER_IMPORT_BYTES) {
      setFeedback({
        kind: "error",
        text: "File exceeds the 16 MiB import limit. Reduce mesh size and try again.",
      });
      return;
    }

    setActionBusy("import");
    setFeedback(null);
    setLastVerification(null);
    try {
      if (apiClient) {
        const bytes = await readFileBytes(file);
        const res = await apiClient.importLibraryDesignBundle({
          filename: file.name,
          content_base64: bytesToBase64(bytes),
          workspace_id: workspace.slug,
          target_visibility: importVisibility,
          ...(importVisibility === "workspace" ? { target_workspace_id: workspace.slug } : {}),
          ...(importName.trim() ? { name: importName.trim() } : {}),
          overwrite: true,
        });
        await refreshFromHost(false);
        setDesigns((prev) => [res.design, ...prev.filter((d) => d.ref !== res.design.ref)]);
        setSelectedRef(res.design.ref);
        setScopeFilter(res.design.visibility);
        setImportOpen(false);
        setImportName("");
        const msg = `Imported ${res.design.name} (${res.design.joints.filter((j) => j.joint_type !== "fixed").length} joints) into ${res.design.visibility}.`;
        setFeedback({ kind: "ok", text: msg });
        onStatusMessage?.(msg);
      } else {
        if (lowerName.endsWith(".zip")) {
          setFeedback({
            kind: "error",
            text: "ZIP bundles with 3D meshes require local StudioHost (uv run hiyelx studio --web). Standalone .urdf files can be imported directly offline.",
          });
          return;
        }
        const xmlText = await readFileText(file);
        const imported = parseStandaloneUrdfOffline(xmlText, {
          filename: file.name,
          friendlyName: importName,
          visibility: importVisibility,
          workspaceSlug: workspace.slug,
        });
        setDesigns((prev) => [imported, ...prev.filter((d) => d.ref !== imported.ref)]);
        setSelectedRef(imported.ref);
        setScopeFilter(imported.visibility);
        setImportOpen(false);
        setImportName("");
        const msg = `Imported ${imported.name} (${imported.joints.filter((j) => j.joint_type !== "fixed").length} joints) into ${imported.visibility}.`;
        setFeedback({ kind: "ok", text: msg });
        onStatusMessage?.(msg);
      }
    } catch (err) {
      const detail = err instanceof Error && err.message ? err.message : "Import failed — verify the URDF/ZIP package is valid.";
      setFeedback({ kind: "error", text: detail });
    } finally {
      setActionBusy(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  }

  function handleFileInputChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    void handleImportFile(file);
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragActive(false);
    const file = event.dataTransfer.files?.[0];
    void handleImportFile(file);
  }

  async function handleSeedStarters() {
    setActionBusy("seed");
    try {
      if (apiClient) {
        await apiClient.seedStarterDesigns(workspace.slug);
        await refreshFromHost(false);
        setFeedback({
          kind: "ok",
          text: "Loaded SO-101 & Dual-Arm starter robots into your library.",
        });
      } else {
        setDesigns((prev) => {
          const refs = new Set(prev.map((d) => d.ref));
          const missing = OFFLINE_STARTER_DESIGNS.filter((d) => !refs.has(d.ref));
          return [...prev, ...missing];
        });
        setFeedback({
          kind: "ok",
          text: "Loaded built-in SO-101 & Dual-Arm starter robots.",
        });
      }
    } finally {
      setActionBusy(null);
    }
  }

  async function handleFork(targetVisibility: "workspace" | "local") {
    if (!selectedDesign) return;
    setActionBusy(`fork-${targetVisibility}`);
    setFeedback(null);
    try {
      if (apiClient) {
        const res = await apiClient.forkLibraryDesign({
          ref: selectedDesign.ref,
          workspace_id: workspace.slug,
          target_visibility: targetVisibility,
          ...(targetVisibility === "workspace" ? { target_workspace_id: workspace.slug } : {}),
        });
        await refreshFromHost(false);
        setSelectedRef(res.design.ref);
        setScopeFilter(targetVisibility);
        const msg = `Forked ${selectedDesign.name} → ${res.design.ref}`;
        setFeedback({ kind: "ok", text: msg });
        onStatusMessage?.(msg);
      } else {
        const newId = `${selectedDesign.id}-${targetVisibility === "workspace" ? "ws" : "local"}`;
        const newRef =
          targetVisibility === "workspace"
            ? `workspace/${workspace.slug}/${newId}@${selectedDesign.version}`
            : `local/${newId}@${selectedDesign.version}`;
        const forked: LibraryDesignDetail = {
          ...selectedDesign,
          id: newId,
          ref: newRef,
          visibility: targetVisibility,
          owner_workspace_id: targetVisibility === "workspace" ? workspace.slug : null,
          forked_from: selectedDesign.ref,
        };
        setDesigns((prev) => [forked, ...prev.filter((d) => d.ref !== newRef)]);
        setSelectedRef(newRef);
        setScopeFilter(targetVisibility);
        const msg = `Forked ${selectedDesign.name} → ${newRef}`;
        setFeedback({ kind: "ok", text: msg });
        onStatusMessage?.(msg);
      }
    } catch {
      setFeedback({
        kind: "error",
        text: "Fork failed — check workspace access permissions.",
      });
    } finally {
      setActionBusy(null);
    }
  }

  async function handlePublishCommunity() {
    if (!selectedDesign) return;
    setActionBusy("publish");
    setFeedback(null);
    try {
      if (apiClient) {
        const res = await apiClient.publishLibraryDesign({
          ref: selectedDesign.ref,
          workspace_id: workspace.slug,
          target_visibility: "community",
          run_forge_smoke: true,
        });
        await refreshFromHost(false);
        setSelectedRef(res.design.ref);
        setScopeFilter("community");
        const msg = `Published ${res.design.ref} after Forge physics check.`;
        setFeedback({ kind: "ok", text: msg });
        onStatusMessage?.(msg);
      } else {
        const pubRef = `community/${selectedDesign.id}@${selectedDesign.version}`;
        const published: LibraryDesignDetail = {
          ...selectedDesign,
          ref: pubRef,
          visibility: "community",
          owner_workspace_id: null,
        };
        setDesigns((prev) => [published, ...prev.filter((d) => d.ref !== pubRef)]);
        setSelectedRef(pubRef);
        setScopeFilter("community");
        const msg = `Published ${pubRef} to local community catalog.`;
        setFeedback({ kind: "ok", text: msg });
        onStatusMessage?.(msg);
      }
    } catch {
      setFeedback({
        kind: "error",
        text: "Publish rejected — robot design did not pass validation.",
      });
    } finally {
      setActionBusy(null);
    }
  }

  async function handleBindAndApply(
    overrideCalibrations?: Readonly<Record<string, CalibrationDraft>>,
  ) {
    if (!selectedDesign) return;
    setActionBusy("bind");
    setFeedback(null);
    const effectiveCals = overrideCalibrations ?? calibrations;
    try {
      const activeCalMap: Record<string, JointCalibration> = {};
      for (const j of actuatedJoints) {
        const cal = effectiveCals[j.name] ?? DEFAULT_CAL;
        activeCalMap[j.name] = {
          zero_offset_rad: cal.zero_offset_rad,
          direction: cal.direction,
          trim_rad: cal.trim_rad,
        };
      }
      if (apiClient) {
        const res = await apiClient.scaffoldDesignConfig({
          ref: selectedDesign.ref,
          workspace_id: workspace.slug,
          backend: backendMode,
          physics_engine: physicsEngine,
          ...(actuatorModel ? { actuator_model: actuatorModel } : {}),
          include_mounts: includeMounts,
          calibrations: activeCalMap,
        });
        setLastVerification(res.verification);
        onApplyBoundRobotYaml(res.robot_yaml, res.design_ref);
        const msg = `Applied ${selectedDesign.name} (${res.verification.bound_joints.length} joints, ${res.verification.bound_mounts.length} mounts) to robot.yaml.`;
        setFeedback({ kind: "ok", text: msg });
        onStatusMessage?.(msg);
      } else {
        const built = buildOfflineBoundYaml(selectedDesign, {
          backend: backendMode,
          physicsEngine,
          actuatorModel,
          includeMounts,
          calibrations: effectiveCals,
        });
        setLastVerification(built.verification);
        onApplyBoundRobotYaml(built.robotYaml, selectedDesign.ref);
        const msg = `Applied ${selectedDesign.name} (${built.verification.bound_joints.length} joints, ${built.verification.bound_mounts.length} mounts) to robot.yaml.`;
        setFeedback({ kind: "ok", text: msg });
        onStatusMessage?.(msg);
      }
    } catch {
      setFeedback({
        kind: "error",
        text: "Could not apply this robot design to robot.yaml.",
      });
    } finally {
      setActionBusy(null);
    }
  }

  async function handleSaveWizardCalibration(
    saved: Readonly<Record<string, JointCalibration>>,
  ) {
    setCalibrations(saved);
    setWizardOpen(false);
    await handleBindAndApply(saved);
  }

  const scopeCounts = useMemo(
    () => ({
      all: designs.length,
      local: designs.filter((d) => d.visibility === "local").length,
      workspace: designs.filter((d) => d.visibility === "workspace").length,
      community: designs.filter((d) => d.visibility === "community").length,
    }),
    [designs],
  );

  const advancedExpanded = showAdvanced || backendMode === "hardware";

  return (
    <div aria-label="Robot Design Library Panel" className="flex flex-col gap-3.5">
      {/* Calm Header */}
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-slate-950">Robot Design Library</h3>
          <p className="mt-0.5 text-[11px] text-slate-500">
            Pick a ready robot or import your own <span className="font-mono">.urdf</span> /{" "}
            <span className="font-mono">.zip</span>, then apply it to this machine.
          </p>
        </div>
        <button
          type="button"
          aria-label="Close Robot Design Library"
          onClick={onClose}
          className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      {/* Scope Tabs + 1-Click Import URDF / ZIP */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          role="tablist"
          aria-label="Design visibility scope filter"
          className="inline-flex rounded-xl border border-slate-200 bg-slate-100/80 p-0.5"
        >
          {(
            [
              { id: "all" as const, label: "All", icon: Layers },
              { id: "local" as const, label: "Local", icon: HardDrive },
              { id: "workspace" as const, label: "Workspace", icon: Lock },
              { id: "community" as const, label: "Community", icon: Globe },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = scopeFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setScopeFilter(tab.id)}
                className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[10.5px] font-medium transition ${
                  active
                    ? "bg-white text-slate-900 shadow-2xs"
                    : "text-slate-500 hover:text-slate-900"
                }`}
              >
                <Icon className="h-3 w-3" aria-hidden="true" />
                {tab.label}
                <span className="font-mono text-[9.5px] text-slate-400">
                  {scopeCounts[tab.id]}
                </span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          disabled={actionBusy === "import"}
          aria-expanded={importOpen}
          onClick={() => setImportOpen((prev) => !prev)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-[10.5px] font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-50"
        >
          <Upload className="h-3 w-3" aria-hidden="true" />
          Import URDF / ZIP
        </button>
      </div>

      {/* Clean 1-Click Import URDF / ZIP Card */}
      {importOpen && (
        <div
          aria-label="Import URDF or ZIP Robot Design"
          onDragOver={(e) => {
            e.preventDefault();
            setDragActive(true);
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={handleDrop}
          className={`space-y-2.5 rounded-2xl border p-3.5 transition ${
            dragActive
              ? "border-indigo-500 bg-indigo-50/70"
              : "border-indigo-200 bg-indigo-50/35"
          }`}
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <h4 className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-950">
                <FileArchive className="h-3.5 w-3.5 text-indigo-600" aria-hidden="true" />
                Import Your Robot
              </h4>
              <p className="mt-0.5 text-[10.5px] text-slate-600">
                Drop a <span className="font-mono">.urdf</span> or CAD{" "}
                <span className="font-mono">.zip</span> (Onshape, Fusion 360, SolidWorks) with{" "}
                <span className="font-mono">.stl</span>/<span className="font-mono">.glb</span>{" "}
                meshes.
              </p>
            </div>
            <button
              type="button"
              aria-label="Close Import URDF panel"
              onClick={() => setImportOpen(false)}
              className="rounded p-0.5 text-slate-400 hover:text-slate-700"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1 text-[10px] font-medium text-slate-700">
              Robot Name (optional)
              <input
                type="text"
                aria-label="Imported robot display name"
                placeholder="e.g. Custom 6-DOF Arm"
                value={importName}
                onChange={(e) => setImportName(e.target.value)}
                className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-900 placeholder:text-slate-400"
              />
            </label>
            <label className="flex flex-col gap-1 text-[10px] font-medium text-slate-700">
              Save To
              <select
                aria-label="Import target visibility"
                value={importVisibility}
                onChange={(e) => setImportVisibility(e.target.value as ImportVisibility)}
                className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-900"
              >
                <option value="workspace">Workspace ({workspace.slug})</option>
                <option value="local">Local Only</option>
              </select>
            </label>
          </div>

          <div className="flex flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-indigo-300 bg-white/85 px-3 py-3 text-center">
            <input
              ref={fileInputRef}
              type="file"
              accept=".urdf,.zip"
              aria-label="Choose URDF or ZIP robot file"
              onChange={handleFileInputChange}
              className="sr-only"
              id="hiyelx-urdf-import-input"
            />
            <label
              htmlFor="hiyelx-urdf-import-input"
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-slate-950 px-3 py-1.5 text-[11px] font-semibold text-white transition hover:bg-indigo-600"
            >
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              {actionBusy === "import" ? "Importing…" : "Choose .urdf or .zip File"}
            </label>
            <span className="text-[10px] text-slate-500">
              Max 16 MiB · Validated automatically before adding to your library
            </span>
          </div>
        </div>
      )}

      {/* Clean Robot Catalog Cards */}
      <div className="space-y-2">
        {filteredDesigns.length === 0 ? (
          <div className="space-y-2 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4 text-center text-[11px] text-slate-500">
            <p>
              No robots in <span className="font-semibold text-slate-700">{scopeFilter}</span> yet.
              Import your own URDF/ZIP or fork a starter robot.
            </p>
            <div className="flex justify-center gap-2">
              <button
                type="button"
                onClick={() => setImportOpen(true)}
                className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 text-[10.5px] font-semibold text-white hover:bg-indigo-700"
              >
                <Upload className="h-3 w-3" aria-hidden="true" />
                Import URDF / ZIP
              </button>
              <button
                type="button"
                disabled={loading || actionBusy === "seed"}
                onClick={() => void handleSeedStarters()}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[10.5px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
              >
                <RefreshCw className={`h-3 w-3 ${loading ? "animate-spin" : ""}`} aria-hidden="true" />
                Seed Starters
              </button>
            </div>
          </div>
        ) : (
          filteredDesigns.map((design) => {
            const isSelected = selectedDesign?.ref === design.ref;
            const isActiveMachineRef = activeDesignRef === design.ref;
            const jointCount = design.joints.filter((j) => j.joint_type !== "fixed").length;
            return (
              <button
                key={design.ref}
                type="button"
                onClick={() => setSelectedRef(design.ref)}
                className={`w-full rounded-xl border p-3 text-left transition ${
                  isSelected
                    ? "border-indigo-400 bg-indigo-50/45 ring-1 ring-indigo-200"
                    : "border-slate-200 bg-white hover:border-slate-300"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="truncate text-xs font-semibold text-slate-900">
                        {design.name}
                      </span>
                      {isActiveMachineRef && (
                        <span className="rounded-full bg-blue-600 px-1.5 py-0.5 text-[9px] font-semibold text-white">
                          Active
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 truncate font-mono text-[10px] text-slate-500">
                      {design.ref}
                    </p>
                  </div>
                  <span
                    className={`shrink-0 rounded-full border px-2 py-0.5 text-[9.5px] font-medium capitalize ${visibilityBadgeClass(design.visibility)}`}
                  >
                    {design.visibility}
                  </span>
                </div>

                <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[10.5px] text-slate-500">
                  <span>{friendlyArchetype(design.archetype)}</span>
                  <span>·</span>
                  <span>{jointCount} joints</span>
                  <span>·</span>
                  <span>{design.mounts.length} mounts</span>
                  {design.forked_from && (
                    <>
                      <span>·</span>
                      <span className="truncate text-indigo-700">Customized copy</span>
                    </>
                  )}
                </div>
              </button>
            );
          })
        )}
      </div>

      {/* Focused Selected Robot Setup Card (or distraction-free 3-Step Calibration Wizard) */}
      {selectedDesign && wizardOpen && (
        <GuidedCalibrationWizard
          design={selectedDesign}
          initialCalibrations={calibrations}
          saving={actionBusy === "bind"}
          onSave={(saved) => void handleSaveWizardCalibration(saved)}
          onCancel={() => setWizardOpen(false)}
        />
      )}

      {selectedDesign && !wizardOpen && (
        <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-3.5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <h4 className="text-xs font-semibold text-slate-950">{selectedDesign.name}</h4>
              {selectedDesign.description && (
                <p className="mt-0.5 text-[11px] text-slate-500">{selectedDesign.description}</p>
              )}
            </div>
            <button
              type="button"
              disabled={actionBusy !== null}
              onClick={() => void handleFork("workspace")}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[10.5px] font-semibold text-indigo-700 transition hover:bg-indigo-600 hover:text-white disabled:opacity-50"
            >
              <GitFork className="h-3 w-3" aria-hidden="true" />
              Fork to Workspace
            </button>
          </div>

          {/* Simple 2-Step Action: Choose Mode -> Apply */}
          <div className="space-y-2.5 border-t border-slate-100 pt-3">
            <label className="flex flex-col gap-1 text-[10.5px] font-medium text-slate-700">
              Where will this robot run?
              <select
                aria-label="Binding runtime backend"
                value={backendMode}
                onChange={(e) => handleBackendChange(e.target.value as BackendMode)}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-medium text-slate-900"
              >
                <option value="sim">Simulation (HIYELX Forge)</option>
                <option value="hardware">Real Hardware (Physical Bench)</option>
              </select>
            </label>

            <div className="flex flex-col gap-2">
              <button
                type="button"
                disabled={actionBusy !== null}
                onClick={() => void handleBindAndApply()}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-slate-950 px-3 py-2 text-[11.5px] font-semibold text-white transition hover:bg-blue-600 disabled:opacity-50"
              >
                <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                {actionBusy === "bind" ? "Applying…" : "Bind & Apply to robot.yaml"}
              </button>

              {actuatedJoints.length > 0 && (
                <button
                  type="button"
                  disabled={actionBusy !== null}
                  onClick={() => setWizardOpen(true)}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50/70 px-3 py-1.5 text-[11px] font-semibold text-indigo-700 transition hover:bg-indigo-600 hover:text-white disabled:opacity-50"
                >
                  <Compass className="h-3.5 w-3.5" aria-hidden="true" />
                  Guided Calibration Wizard (3 Steps)
                </button>
              )}
            </div>
          </div>

          {/* Progressive Disclosure: Advanced Hardware, Calibration & Library Tools */}
          <div className="border-t border-slate-100 pt-2.5">
            <button
              type="button"
              aria-expanded={advancedExpanded}
              onClick={() => setShowAdvanced((prev) => !prev)}
              className="flex w-full items-center justify-between rounded-lg px-1 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50 hover:text-slate-900"
            >
              <span className="inline-flex items-center gap-1.5">
                <Sliders className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                Advanced Settings &amp; Calibration
              </span>
              {advancedExpanded ? (
                <ChevronDown className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
              )}
            </button>

            {advancedExpanded && (
              <div className="mt-2.5 space-y-3">
                <div className="grid grid-cols-2 gap-2">
                  <label className="flex flex-col gap-1 text-[10px] font-medium text-slate-600">
                    Actuator Driver
                    <select
                      aria-label="Actuator driver preset"
                      value={actuatorModel}
                      onChange={(e) => setActuatorModel(e.target.value)}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-[10.5px] text-slate-900"
                    >
                      {ACTUATOR_PRESETS.map((preset) => (
                        <option key={preset.id} value={preset.id}>
                          {preset.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="flex flex-col gap-1 text-[10px] font-medium text-slate-600">
                    Physics Engine
                    <select
                      aria-label="Binding physics engine"
                      value={physicsEngine}
                      onChange={(e) => setPhysicsEngine(e.target.value as PhysicsEngine)}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-[10.5px] text-slate-900"
                    >
                      <option value="mujoco">mujoco (HIYELX Forge)</option>
                      <option value="kinematic">kinematic (HIYELX Pulse)</option>
                      <option value="pybullet">pybullet</option>
                    </select>
                  </label>
                </div>

                <label className="flex items-center gap-2 text-[10.5px] font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={includeMounts}
                    onChange={(e) => setIncludeMounts(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  Auto-bind camera &amp; sensor mounts
                </label>

                {/* Per-Joint Calibration Matrix (strictly written to machine robot.yaml) */}
                {actuatedJoints.length > 0 && (
                  <div className="space-y-1.5 rounded-xl border border-slate-200 bg-slate-50/80 p-2.5">
                    <div className="flex items-center justify-between text-[9.5px] font-semibold text-slate-500 uppercase">
                      <span className="inline-flex items-center gap-1">
                        <Cpu className="h-3 w-3" aria-hidden="true" />
                        Per-Joint Calibration
                      </span>
                      <span className="font-mono normal-case">hw = dir·q + zero + trim</span>
                    </div>
                    <div className="grid grid-cols-[1fr_62px_48px_58px] gap-1.5 px-2 text-[9px] font-medium text-slate-400">
                      <span>Joint</span>
                      <span>Zero (rad)</span>
                      <span>Dir</span>
                      <span>Trim</span>
                    </div>
                    <div className="space-y-1.5">
                      {actuatedJoints.map((joint) => {
                        const cal = calibrations[joint.name] ?? DEFAULT_CAL;
                        const sampleHw = logicalToHardwareRad(0.5, cal);
                        return (
                          <div
                            key={joint.name}
                            className="grid grid-cols-[1fr_62px_48px_58px] items-center gap-1.5 rounded-lg border border-slate-200/80 bg-white px-2 py-1"
                          >
                            <div className="min-w-0">
                              <span className="block truncate font-mono text-[10px] font-semibold text-slate-800">
                                {joint.name}
                              </span>
                              <span className="block font-mono text-[8.5px] text-slate-400">
                                hw(0.5)={sampleHw.toFixed(2)}
                              </span>
                            </div>
                            <input
                              type="number"
                              step="0.05"
                              aria-label={`Zero offset for ${joint.name}`}
                              title="zero_offset_rad"
                              value={cal.zero_offset_rad}
                              onChange={(e) => {
                                const v = Number(e.target.value);
                                if (Number.isFinite(v)) {
                                  updateCalibration(joint.name, { zero_offset_rad: v });
                                }
                              }}
                              className="w-full rounded border border-slate-200 px-1 py-0.5 font-mono text-[10px] text-slate-800"
                            />
                            <button
                              type="button"
                              aria-label={`Invert direction for ${joint.name}`}
                              onClick={() =>
                                updateCalibration(joint.name, {
                                  direction: cal.direction === 1 ? -1 : 1,
                                })
                              }
                              className={`rounded border px-1 py-0.5 font-mono text-[10px] font-semibold ${
                                cal.direction === 1
                                  ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                                  : "border-amber-200 bg-amber-50 text-amber-800"
                              }`}
                            >
                              {cal.direction === 1 ? "+1" : "-1"}
                            </button>
                            <input
                              type="number"
                              step="0.01"
                              aria-label={`Trim offset for ${joint.name}`}
                              title="trim_rad"
                              value={cal.trim_rad}
                              onChange={(e) => {
                                const v = Number(e.target.value);
                                if (Number.isFinite(v)) {
                                  updateCalibration(joint.name, { trim_rad: v });
                                }
                              }}
                              className="w-full rounded border border-slate-200 px-1 py-0.5 font-mono text-[10px] text-slate-800"
                            />
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Kinematic Groups & Mounts Summary */}
                <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-50 p-2.5 text-[10px]">
                  <div>
                    <span className="block font-mono text-[9px] font-semibold text-slate-400 uppercase">
                      Kinematic Groups
                    </span>
                    <div className="mt-1 space-y-0.5 font-mono text-slate-700">
                      {Object.keys(selectedDesign.kinematic_groups).length === 0 ? (
                        <span className="text-slate-400">auto</span>
                      ) : (
                        Object.entries(selectedDesign.kinematic_groups).map(([gname, gspec]) => (
                          <div key={gname} className="truncate">
                            {gname}: {gspec.joints.length}j ({gspec.role})
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                  <div>
                    <span className="block font-mono text-[9px] font-semibold text-slate-400 uppercase">
                      Sensor Mounts
                    </span>
                    <div className="mt-1 space-y-0.5 font-mono text-slate-700">
                      {selectedDesign.mounts.length === 0 ? (
                        <span className="text-slate-400">none</span>
                      ) : (
                        selectedDesign.mounts.map((m) => (
                          <div key={m.name} className="truncate">
                            {m.name} → {m.parent_link}
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>

                {/* Secondary Library Actions */}
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <button
                    type="button"
                    disabled={actionBusy !== null}
                    onClick={() => void handleFork("local")}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[10px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                  >
                    <GitFork className="h-3 w-3" aria-hidden="true" />
                    Fork Local
                  </button>
                  {selectedDesign.visibility !== "community" && (
                    <button
                      type="button"
                      disabled={actionBusy !== null}
                      onClick={() => void handlePublishCommunity()}
                      className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1 text-[10px] font-semibold text-emerald-700 hover:bg-emerald-600 hover:text-white disabled:opacity-50"
                    >
                      <UploadCloud className="h-3 w-3" aria-hidden="true" />
                      Publish Community
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={loading || actionBusy === "seed"}
                    onClick={() => void handleSeedStarters()}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[10px] font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`h-3 w-3 ${loading ? "animate-spin" : ""}`}
                      aria-hidden="true"
                    />
                    Seed Starters
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Status & Validation Banner */}
      {feedback && (
        <div
          role={feedback.kind === "error" ? "alert" : "status"}
          className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-[10.5px] ${
            feedback.kind === "error"
              ? "border-rose-200 bg-rose-50 text-rose-900"
              : "border-emerald-200 bg-emerald-50 text-emerald-900"
          }`}
        >
          {feedback.kind === "error" ? (
            <AlertCircle
              className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-600"
              aria-hidden="true"
            />
          ) : (
            <Sparkles
              className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600"
              aria-hidden="true"
            />
          )}
          <div className="min-w-0">
            <p className="font-medium">{feedback.text}</p>
            {feedback.kind === "ok" && lastVerification && (
              <p className="mt-0.5 inline-flex items-center gap-1 font-mono text-[9.5px] text-emerald-700">
                <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                {lastVerification.bound_joints.length} joints ·{" "}
                {lastVerification.bound_mounts.length} mounts bound cleanly
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
