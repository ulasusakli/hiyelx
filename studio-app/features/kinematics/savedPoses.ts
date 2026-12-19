import type { LiveNamedPoseSlot } from "@hiyelx/api-client";
import type { KinematicChainSpec, Pose2D, RobotArchetype } from "@hiyelx/kinematics-engine";
import type { WorkspacePlanTier } from "@hiyelx/workspace-engine";

export const FREE_CUSTOM_POSE_LIMIT = 3;
export const MAX_HOST_SAVED_POSES = 128;

export interface SavedPoseRecord {
  /** Slot `1` is always the built-in `Zero` reference pose; custom poses start at `2+`. */
  readonly slot: number;
  readonly name: string;
  readonly builtin: boolean;
  readonly jointsDeg: Readonly<Record<string, number>>;
  readonly basePose2D?: Pose2D;
  readonly updatedBy: "studio" | "python_sdk";
}

const RAD_TO_DEG = 180 / Math.PI;
const STORAGE_PREFIX = "hiyelx.savedPoses.v2:";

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
): readonly SavedPoseRecord[] {
  const zeroPose = createBuiltinZeroPose(chain, archetype);
  if (typeof window === "undefined" || !window.localStorage) return [zeroPose];
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${machineKey}`);
    if (!raw) return [zeroPose];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [zeroPose];

    const customBySlot = new Map<number, SavedPoseRecord>();
    const includeBase = archetype === "amr_diff" || archetype === "mobile_manipulator";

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
        ...(basePose2D ? { basePose2D } : {}),
        updatedBy: rec.updatedBy === "python_sdk" ? "python_sdk" : "studio",
      });
    }

    const sortedCustom = [...customBySlot.values()].sort((a, b) => a.slot - b.slot);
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
 * Merges incoming named poses pushed by Python SDK (`cell.add_pose`, `cell.save_pose`, `cell.delete_pose`).
 * Studio-originated poses are authoritative locally so polling never wipes user edits.
 */
export function mergeIncomingNamedPoses(
  current: readonly SavedPoseRecord[],
  incoming: readonly LiveNamedPoseSlot[] | undefined,
  chain: KinematicChainSpec,
  archetype: RobotArchetype,
  lastCommand?: string | null,
): { readonly poses: readonly SavedPoseRecord[]; readonly changed: boolean } {
  if (!incoming) return { poses: current, changed: false };

  const zeroPose = current.find((p) => p.builtin || p.slot === 1) ?? createBuiltinZeroPose(chain, archetype);
  const customBySlot = new Map<number, SavedPoseRecord>(
    current.filter((p) => !p.builtin && p.slot >= 2).map((p) => [p.slot, p]),
  );
  let changed = false;

  // Handle Python-initiated deletions (`pose.delete:<slot>:<name>`)
  if (lastCommand && lastCommand.startsWith("pose.delete:")) {
    const incomingSlots = new Set(incoming.map((e) => e.slot));
    for (const [slot] of [...customBySlot.entries()]) {
      if (!incomingSlots.has(slot)) {
        customBySlot.delete(slot);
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
