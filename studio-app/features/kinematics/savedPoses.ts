import type { LiveNamedPoseSlot } from "@hiyelx/api-client";
import type {
  KinematicChainSpec,
  MotionTaskStep,
  Pose2D,
  RobotArchetype,
} from "@hiyelx/kinematics-engine";
import type { WorkspacePlanTier } from "@hiyelx/workspace-engine";

export const FREE_CUSTOM_POSE_LIMIT = 3;
export const MAX_HOST_SAVED_POSES = 128;

export interface SavedPoseRecord {
  /** Slot `1` is always the built-in `Zero` reference pose; custom poses start at `2+`. */
  readonly slot: number;
  readonly name: string;
  readonly builtin: boolean;
  readonly jointsDeg: Readonly<Record<string, number>>;
  readonly gripperApertureM?: number;
  readonly basePose2D?: Pose2D;
  readonly updatedBy: "studio" | "python_sdk";
}

export interface SavedMotionSequenceRecord {
  readonly id: string;
  readonly name: string;
  readonly steps: readonly MotionTaskStep[];
  readonly updatedAt: string;
}

const RAD_TO_DEG = 180 / Math.PI;
export const SAVED_POSES_STORAGE_PREFIX = "hiyelx.savedPoses.v2:";
export const WAYPOINTS_STORAGE_PREFIX = "hiyelx.waypoints.v1:";
export const SAVED_SEQUENCES_STORAGE_PREFIX = "hiyelx.savedSequences.v1:";
const STORAGE_PREFIX = SAVED_POSES_STORAGE_PREFIX;

export function isUnlimitedPosePlan(planTier: WorkspacePlanTier): boolean {
  return planTier === "pro" || planTier === "enterprise";
}

/** Returns `null` when the plan allows unlimited custom saved poses, or `3` for Free plans. */
export function getCustomPoseLimit(planTier: WorkspacePlanTier): number | null {
  return isUnlimitedPosePlan(planTier) ? null : FREE_CUSTOM_POSE_LIMIT;
}

export function getPosePlanDisplayName(planTier: WorkspacePlanTier): "Free" | "Pro" | "Enterprise" {
  if (planTier === "enterprise") return "Enterprise";
  if (planTier === "pro") return "Pro";
  return "Free";
}

export function clampPoseJointDeg(chain: KinematicChainSpec, name: string, deg: number): number {
  const spec = chain.joints.find((j) => j.name === name);
  if (!spec) return Number(deg.toFixed(1));
  const lo = spec.limit.lowerRad * RAD_TO_DEG;
  const hi = spec.limit.upperRad * RAD_TO_DEG;
  return Number(Math.max(lo, Math.min(hi, deg)).toFixed(1));
}

function buildZeroJointMap(chain: KinematicChainSpec): Record<string, number> {
  const out: Record<string, number> = {};
  for (const joint of chain.joints) {
    out[joint.name] = 0;
  }
  return out;
}

/**
 * Every HIYELX robot starts with ONLY the built-in `Zero` pose (slot 1).
 * Custom poses are user-created (Free: up to 3, Pro/Enterprise: unlimited).
 */
export function createBuiltinZeroPose(
  chain: KinematicChainSpec,
  archetype: RobotArchetype,
): SavedPoseRecord {
  const includeBase = archetype === "amr_diff" || archetype === "mobile_manipulator";
  return {
    slot: 1,
    name: "Zero",
    builtin: true,
    jointsDeg: buildZeroJointMap(chain),
    ...(includeBase ? { basePose2D: { x: 0, y: 0, theta: 0 } } : {}),
    updatedBy: "studio",
  };
}

export function nextCustomPoseSlot(poses: readonly SavedPoseRecord[]): number {
  const used = new Set(poses.map((p) => p.slot));
  let candidate = 2;
  while (used.has(candidate) && candidate <= MAX_HOST_SAVED_POSES) {
    candidate += 1;
  }
  return candidate;
}

export function loadSavedPoses(
  machineKey: string,
  chain: KinematicChainSpec,
  archetype: RobotArchetype,
  legacyKeys: readonly string[] = [],
): readonly SavedPoseRecord[] {
  const zeroPose = createBuiltinZeroPose(chain, archetype);
  if (typeof window === "undefined" || !window.localStorage) return [zeroPose];
  try {
    let raw = window.localStorage.getItem(`${STORAGE_PREFIX}${machineKey}`);
    let migrated = false;
    if (!raw) {
      for (const fallbackKey of legacyKeys) {
        if (!fallbackKey || fallbackKey === machineKey) continue;
        const legacyRaw = window.localStorage.getItem(`${STORAGE_PREFIX}${fallbackKey}`);
        if (legacyRaw) {
          raw = legacyRaw;
          migrated = true;
          break;
        }
      }
    }
    if (!raw) return [zeroPose];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [zeroPose];

    const customBySlot = new Map<number, SavedPoseRecord>();
    const includeBase = archetype === "amr_diff" || archetype === "mobile_manipulator";
    const maxGrip = chain.gripper?.maxApertureM ?? 0.08;

    for (const item of parsed) {
      if (!item || typeof item !== "object") continue;
      const rec = item as Partial<SavedPoseRecord>;
      const slot = rec.slot;
      if (typeof slot !== "number" || !Number.isInteger(slot) || slot < 2 || slot > MAX_HOST_SAVED_POSES) {
        continue;
      }
      const name =
        typeof rec.name === "string" && rec.name.trim()
          ? rec.name.trim().slice(0, 40)
          : `Pose ${slot - 1}`;
      const incomingMap = rec.jointsDeg && typeof rec.jointsDeg === "object" ? rec.jointsDeg : {};
      const jointsDeg: Record<string, number> = {};
      for (const j of chain.joints) {
        const val = (incomingMap as Record<string, unknown>)[j.name];
        jointsDeg[j.name] =
          typeof val === "number" && Number.isFinite(val)
            ? clampPoseJointDeg(chain, j.name, val)
            : 0;
      }
      const gripperApertureM =
        typeof rec.gripperApertureM === "number" && Number.isFinite(rec.gripperApertureM)
          ? Number(Math.max(0, Math.min(maxGrip, rec.gripperApertureM)).toFixed(4))
          : undefined;
      const bp = rec.basePose2D;
      const basePose2D: Pose2D | undefined =
        includeBase &&
        bp &&
        typeof bp.x === "number" &&
        typeof bp.y === "number" &&
        typeof bp.theta === "number" &&
        Number.isFinite(bp.x) &&
        Number.isFinite(bp.y) &&
        Number.isFinite(bp.theta)
          ? { x: bp.x, y: bp.y, theta: bp.theta }
          : includeBase
            ? { x: 0, y: 0, theta: 0 }
            : undefined;
      customBySlot.set(slot, {
        slot,
        name,
        builtin: false,
        jointsDeg,
        ...(gripperApertureM !== undefined ? { gripperApertureM } : {}),
        ...(basePose2D ? { basePose2D } : {}),
        updatedBy: rec.updatedBy === "python_sdk" ? "python_sdk" : "studio",
      });
    }

    const sortedCustom = [...customBySlot.values()].sort((a, b) => a.slot - b.slot);
    if (migrated && sortedCustom.length > 0) {
      persistSavedPoses(machineKey, [zeroPose, ...sortedCustom]);
    }
    return [zeroPose, ...sortedCustom];
  } catch {
    return [zeroPose];
  }
}

export function persistSavedPoses(
  machineKey: string,
  poses: readonly SavedPoseRecord[],
): void {
  if (typeof window === "undefined" || !window.localStorage) return;
  try {
    const customOnly = poses.filter((p) => !p.builtin && p.slot >= 2);
    window.localStorage.setItem(`${STORAGE_PREFIX}${machineKey}`, JSON.stringify(customOnly));
  } catch {
    // Ignore storage quota errors in restricted browsers.
  }
}

/**
 * Loads persisted Operate waypoints (`MotionTaskStep[]`) for a machine from `localStorage`.
 * Always sanitizes joint names/limits against the active kinematic chain so waypoints survive
 * tab switches, Home/Zero, Reset Scene, and page reloads cleanly.
 */
export function loadSavedWaypoints(
  machineKey: string,
  chain: KinematicChainSpec,
  archetype: RobotArchetype,
  fallbackFirstStep: MotionTaskStep,
): readonly MotionTaskStep[] {
  if (typeof window === "undefined" || !window.localStorage) return [fallbackFirstStep];
  try {
    const raw = window.localStorage.getItem(`${WAYPOINTS_STORAGE_PREFIX}${machineKey}`);
    if (!raw) return [fallbackFirstStep];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed) || parsed.length === 0) return [fallbackFirstStep];

    const includeBase = archetype === "amr_diff" || archetype === "mobile_manipulator";
    const maxGrip = chain.gripper?.maxApertureM ?? 0.06;
    const restored: MotionTaskStep[] = [];
    for (let i = 0; i < parsed.length && restored.length < 64; i += 1) {
      const item = parsed[i];
      if (!item || typeof item !== "object") continue;
      const rec = item as Partial<MotionTaskStep>;
      const rawJoints = rec.joints && typeof rec.joints === "object" ? rec.joints : {};
      const joints: Record<string, number> = {};
      for (const j of chain.joints) {
        const v = (rawJoints as Record<string, unknown>)[j.name];
        const safeRad = typeof v === "number" && Number.isFinite(v) ? v : 0;
        joints[j.name] = Math.max(j.limit.lowerRad, Math.min(j.limit.upperRad, safeRad));
      }
      const bp = rec.basePose2D;
      const basePose2D: Pose2D | undefined =
        includeBase &&
        bp &&
        typeof bp.x === "number" &&
        typeof bp.y === "number" &&
        typeof bp.theta === "number" &&
        Number.isFinite(bp.x) &&
        Number.isFinite(bp.y) &&
        Number.isFinite(bp.theta)
          ? { x: bp.x, y: bp.y, theta: bp.theta }
          : includeBase
            ? { x: 0, y: 0, theta: 0 }
            : undefined;
      const rawAction = rec.action;
      const action: MotionTaskStep["action"] =
        rawAction === "grasp" || rawAction === "release" || rawAction === "dwell"
          ? rawAction
          : "move";
      const rawSpace = rec.space;
      const space: MotionTaskStep["space"] = rawSpace === "cartesian" ? "cartesian" : "joint";
      restored.push({
        id:
          typeof rec.id === "string" && rec.id.trim()
            ? rec.id.trim().slice(0, 64)
            : `step-${i + 1}`,
        name:
          typeof rec.name === "string" && rec.name.trim()
            ? rec.name.trim().slice(0, 48)
            : `Waypoint ${i + 1}`,
        joints,
        ...(basePose2D ? { basePose2D } : {}),
        action,
        gripperApertureM:
          typeof rec.gripperApertureM === "number" && Number.isFinite(rec.gripperApertureM)
            ? Math.max(0, Math.min(maxGrip, rec.gripperApertureM))
            : maxGrip,
        dwellS:
          typeof rec.dwellS === "number" && Number.isFinite(rec.dwellS)
            ? Math.max(0, Math.min(30, rec.dwellS))
            : 0,
        blendRadiusM:
          typeof rec.blendRadiusM === "number" && Number.isFinite(rec.blendRadiusM)
            ? Math.max(0, Math.min(0.25, rec.blendRadiusM))
            : 0,
        speedScale:
          typeof rec.speedScale === "number" && Number.isFinite(rec.speedScale)
            ? Math.max(0.1, Math.min(1, rec.speedScale))
            : 0.85,
        space,
        targetObjectId: typeof rec.targetObjectId === "string" ? rec.targetObjectId : null,
      });
    }
    return restored.length > 0 ? restored : [fallbackFirstStep];
  } catch {
    return [fallbackFirstStep];
  }
}

export function persistSavedWaypoints(
  machineKey: string,
  steps: readonly MotionTaskStep[],
): void {
  if (typeof window === "undefined" || !window.localStorage) return;
  try {
    window.localStorage.setItem(
      `${WAYPOINTS_STORAGE_PREFIX}${machineKey}`,
      JSON.stringify(steps.slice(0, 64)),
    );
  } catch {
    // Ignore storage quota errors in restricted browsers.
  }
}

/**
 * Merges incoming named poses pushed by Python SDK (`cell.add_pose`, `cell.save_pose`, `cell.delete_pose`).
 * Studio-originated poses are authoritative locally so polling never wipes user edits.
 */
export function mergeIncomingNamedPoses(
  current: readonly SavedPoseRecord[],
  incoming: readonly LiveNamedPoseSlot[] | undefined,
  chain: KinematicChainSpec,
  archetype: RobotArchetype,
  lastCommand?: string | null,
  lastSource?: string | null,
): { readonly poses: readonly SavedPoseRecord[]; readonly changed: boolean } {
  if (!incoming) return { poses: current, changed: false };

  const zeroPose = current.find((p) => p.builtin || p.slot === 1) ?? createBuiltinZeroPose(chain, archetype);
  const customBySlot = new Map<number, SavedPoseRecord>(
    current.filter((p) => !p.builtin && p.slot >= 2).map((p) => [p.slot, p]),
  );
  let changed = false;

  // Handle ONLY explicit Python-SDK-initiated deletions (`pose.delete:<slot>:<name>`).
  // Never wipe unrelated local Studio poses when polling or remounting!
  if (
    lastCommand &&
    lastCommand.startsWith("pose.delete:") &&
    lastSource !== "studio"
  ) {
    const slotToken = lastCommand.slice("pose.delete:".length).split(":")[0];
    const deletedSlot = Number.parseInt(slotToken ?? "", 10);
    if (Number.isInteger(deletedSlot) && deletedSlot >= 2 && customBySlot.has(deletedSlot)) {
      const incomingHasSlot = incoming.some((e) => e.slot === deletedSlot);
      if (!incomingHasSlot) {
        customBySlot.delete(deletedSlot);
        changed = true;
      }
    }
  }

  const includeBase = archetype === "amr_diff" || archetype === "mobile_manipulator";

  for (const ext of incoming) {
    if (ext.updated_by !== "python_sdk") continue;
    const slotNum = ext.slot;
    if (!Number.isInteger(slotNum) || slotNum < 2 || slotNum > MAX_HOST_SAVED_POSES) continue;
    const prev = customBySlot.get(slotNum);
    const jointsDeg: Record<string, number> = {};
    const extValues = Object.values(ext.joints_deg);
    chain.joints.forEach((joint, idx) => {
      const byName = ext.joints_deg[joint.name];
      const byIdx = extValues[idx];
      const rawDeg = byName !== undefined ? byName : byIdx;
      jointsDeg[joint.name] =
        rawDeg !== undefined && Number.isFinite(rawDeg)
          ? clampPoseJointDeg(chain, joint.name, rawDeg)
          : (prev?.jointsDeg[joint.name] ?? 0);
    });
    const nextRec: SavedPoseRecord = {
      slot: slotNum,
      name: ext.name.trim().slice(0, 40) || prev?.name || `Pose ${slotNum - 1}`,
      builtin: false,
      jointsDeg,
      ...(ext.base_pose_2d
        ? {
            basePose2D: {
              x: ext.base_pose_2d.x,
              y: ext.base_pose_2d.y,
              theta: ext.base_pose_2d.theta,
            },
          }
        : includeBase && prev?.basePose2D
          ? { basePose2D: prev.basePose2D }
          : {}),
      updatedBy: "python_sdk",
    };
    if (
      !prev ||
      prev.name !== nextRec.name ||
      prev.updatedBy !== nextRec.updatedBy ||
      JSON.stringify(prev.jointsDeg) !== JSON.stringify(nextRec.jointsDeg) ||
      JSON.stringify(prev.basePose2D ?? null) !== JSON.stringify(nextRec.basePose2D ?? null)
    ) {
      customBySlot.set(slotNum, nextRec);
      changed = true;
    }
  }

  if (!changed) return { poses: current, changed: false };
  const sortedCustom = [...customBySlot.values()].sort((a, b) => a.slot - b.slot);
  return {
    poses: [zeroPose, ...sortedCustom],
    changed: true,
  };
}

export function serializePosesForHost(poses: readonly SavedPoseRecord[]) {
  return poses.map((s) => ({
    slot: s.slot,
    name: s.name,
    joints_deg: { ...s.jointsDeg },
    ...(s.basePose2D
      ? {
          base_pose_2d: {
            x: s.basePose2D.x,
            y: s.basePose2D.y,
            theta: s.basePose2D.theta,
          },
        }
      : {}),
    source: s.updatedBy,
  }));
}

export function savedPoseToJointRad(
  pose: SavedPoseRecord,
  chain: KinematicChainSpec,
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const joint of chain.joints) {
    const deg = pose.jointsDeg[joint.name] ?? 0;
    const rad = (deg * Math.PI) / 180;
    out[joint.name] = Math.max(joint.limit.lowerRad, Math.min(joint.limit.upperRad, rad));
  }
  return out;
}

function sanitizeStepsArray(
  rawSteps: unknown,
  chain: KinematicChainSpec,
  archetype: RobotArchetype,
): readonly MotionTaskStep[] {
  if (!Array.isArray(rawSteps) || rawSteps.length === 0) return [];
  const includeBase = archetype === "amr_diff" || archetype === "mobile_manipulator";
  const maxGrip = chain.gripper?.maxApertureM ?? 0.06;
  const restored: MotionTaskStep[] = [];
  for (let i = 0; i < rawSteps.length && restored.length < 64; i += 1) {
    const item = rawSteps[i];
    if (!item || typeof item !== "object") continue;
    const rec = item as Partial<MotionTaskStep>;
    const rawJoints = rec.joints && typeof rec.joints === "object" ? rec.joints : {};
    const joints: Record<string, number> = {};
    for (const j of chain.joints) {
      const v = (rawJoints as Record<string, unknown>)[j.name];
      const safeRad = typeof v === "number" && Number.isFinite(v) ? v : 0;
      joints[j.name] = Math.max(j.limit.lowerRad, Math.min(j.limit.upperRad, safeRad));
    }
    const bp = rec.basePose2D;
    const basePose2D: Pose2D | undefined =
      includeBase &&
      bp &&
      typeof bp.x === "number" &&
      typeof bp.y === "number" &&
      typeof bp.theta === "number" &&
      Number.isFinite(bp.x) &&
      Number.isFinite(bp.y) &&
      Number.isFinite(bp.theta)
        ? { x: bp.x, y: bp.y, theta: bp.theta }
        : includeBase
          ? { x: 0, y: 0, theta: 0 }
          : undefined;
    const rawAction = rec.action;
    const action: MotionTaskStep["action"] =
      rawAction === "grasp" || rawAction === "release" || rawAction === "dwell"
        ? rawAction
        : "move";
    const space: MotionTaskStep["space"] = rec.space === "cartesian" ? "cartesian" : "joint";
    restored.push({
      id:
        typeof rec.id === "string" && rec.id.trim()
          ? rec.id.trim().slice(0, 64)
          : `step-${i + 1}`,
      name:
        typeof rec.name === "string" && rec.name.trim()
          ? rec.name.trim().slice(0, 48)
          : `Waypoint ${i + 1}`,
      joints,
      ...(basePose2D ? { basePose2D } : {}),
      action,
      gripperApertureM:
        typeof rec.gripperApertureM === "number" && Number.isFinite(rec.gripperApertureM)
          ? Math.max(0, Math.min(maxGrip, rec.gripperApertureM))
          : maxGrip,
      dwellS:
        typeof rec.dwellS === "number" && Number.isFinite(rec.dwellS)
          ? Math.max(0, Math.min(30, rec.dwellS))
          : 0,
      blendRadiusM:
        typeof rec.blendRadiusM === "number" && Number.isFinite(rec.blendRadiusM)
          ? Math.max(0, Math.min(0.25, rec.blendRadiusM))
          : 0,
      speedScale:
        typeof rec.speedScale === "number" && Number.isFinite(rec.speedScale)
          ? Math.max(0.1, Math.min(1, rec.speedScale))
          : 0.85,
      space,
      targetObjectId: typeof rec.targetObjectId === "string" ? rec.targetObjectId : null,
    });
  }
  return restored;
}

export function loadSavedSequences(
  machineKey: string,
  chain: KinematicChainSpec,
  archetype: RobotArchetype,
): readonly SavedMotionSequenceRecord[] {
  if (typeof window === "undefined" || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(`${SAVED_SEQUENCES_STORAGE_PREFIX}${machineKey}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const out: SavedMotionSequenceRecord[] = [];
    const seen = new Set<string>();
    for (const item of parsed) {
      if (!item || typeof item !== "object" || out.length >= 32) continue;
      const rec = item as Partial<SavedMotionSequenceRecord>;
      const id =
        typeof rec.id === "string" && rec.id.trim()
          ? rec.id.trim().slice(0, 64)
          : `seq-${out.length + 1}`;
      if (seen.has(id)) continue;
      const steps = sanitizeStepsArray(rec.steps, chain, archetype);
      if (steps.length === 0) continue;
      seen.add(id);
      out.push({
        id,
        name:
          typeof rec.name === "string" && rec.name.trim()
            ? rec.name.trim().slice(0, 48)
            : `Sequence ${out.length + 1}`,
        steps,
        updatedAt:
          typeof rec.updatedAt === "string" && rec.updatedAt.trim()
            ? rec.updatedAt
            : new Date().toISOString(),
      });
    }
    return out;
  } catch {
    return [];
  }
}

export function persistSavedSequences(
  machineKey: string,
  sequences: readonly SavedMotionSequenceRecord[],
): void {
  if (typeof window === "undefined" || !window.localStorage) return;
  try {
    window.localStorage.setItem(
      `${SAVED_SEQUENCES_STORAGE_PREFIX}${machineKey}`,
      JSON.stringify(sequences.slice(0, 32)),
    );
  } catch {
    // Ignore storage quota errors in restricted browsers.
  }
}

/**
 * Serializes a named Motion Sequence into portable `routes/<slug>.yaml` format compatible
 * with `hiyelx route validate` / `hiyelx route run` and Git version control.
 */
export function serializeSequenceToRouteYaml(
  name: string,
  steps: readonly MotionTaskStep[],
  options?: {
    readonly profile?: string;
    readonly maxSpeed?: number;
    readonly targetFrame?: string;
  },
): string {
  const routeId =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "motion-sequence";
  const lines = [
    'schema_version: "1"',
    `route_id: ${routeId}`,
    `name: ${JSON.stringify(name)}`,
    `profile: ${options?.profile ?? "s_curve"}`,
    `max_speed: ${(options?.maxSpeed ?? 0.68).toFixed(2)}`,
    `target_frame: ${options?.targetFrame ?? "tool0"}`,
    "steps:",
  ];
  for (const step of steps) {
    lines.push(`  - name: ${JSON.stringify(step.name)}`);
    lines.push(`    space: ${step.space}`);
    lines.push(`    action: ${step.action}`);
    lines.push(`    gripper_aperture_m: ${step.gripperApertureM.toFixed(4)}`);
    lines.push(`    speed_scale: ${step.speedScale.toFixed(2)}`);
    if (step.dwellS > 0) {
      lines.push(`    dwell_s: ${step.dwellS.toFixed(2)}`);
    }
    lines.push("    joints_rad:");
    for (const [jName, rad] of Object.entries(step.joints)) {
      lines.push(`      ${jName}: ${rad.toFixed(5)}`);
    }
  }
  return lines.join("\n") + "\n";
}
