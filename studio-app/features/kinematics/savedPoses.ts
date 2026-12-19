import type { LiveNamedPoseSlot } from "@hiyelx/api-client";
import type { KinematicChainSpec, Pose2D, RobotArchetype } from "@hiyelx/kinematics-engine";

export type SavedPoseSlotIndex = 1 | 2 | 3 | 4 | 5;

export interface SavedPoseSlotRecord {
  readonly slot: SavedPoseSlotIndex;
  readonly name: string;
  readonly jointsDeg: Readonly<Record<string, number>>;
  readonly basePose2D?: Pose2D;
  readonly updatedBy: "studio" | "python_sdk";
}

const RAD_TO_DEG = 180 / Math.PI;
const STORAGE_PREFIX = "hiyelx.savedPoses.v1:";

function clampJointDeg(chain: KinematicChainSpec, name: string, deg: number): number {
  const spec = chain.joints.find((j) => j.name === name);
  if (!spec) return Number(deg.toFixed(1));
  const lo = spec.limit.lowerRad * RAD_TO_DEG;
  const hi = spec.limit.upperRad * RAD_TO_DEG;
  return Number(Math.max(lo, Math.min(hi, deg)).toFixed(1));
}

function buildJointMap(
  chain: KinematicChainSpec,
  degs: readonly number[],
): Record<string, number> {
  const out: Record<string, number> = {};
  chain.joints.forEach((joint, idx) => {
    out[joint.name] = clampJointDeg(chain, joint.name, degs[idx] ?? 0);
  });
  return out;
}

/**
 * Generates 5 robot-specific, reachable default pose slots per robot archetype.
 * Every slot is 1-click reachable in Operate AND 2-way synced with `cell.poses` in Python.
 */
export function buildDefaultSavedPoseSlots(
  chain: KinematicChainSpec,
  archetype: RobotArchetype,
): readonly SavedPoseSlotRecord[] {
  if (archetype === "amr_diff") {
    const zeroJ = buildJointMap(chain, []);
    return [
      { slot: 1, name: "Origin", jointsDeg: zeroJ, basePose2D: { x: 0, y: 0, theta: 0 }, updatedBy: "studio" },
      { slot: 2, name: "Station A", jointsDeg: zeroJ, basePose2D: { x: 0.75, y: 0.45, theta: 0 }, updatedBy: "studio" },
      { slot: 3, name: "Station B", jointsDeg: zeroJ, basePose2D: { x: 0.75, y: -0.45, theta: -Math.PI / 2 }, updatedBy: "studio" },
      { slot: 4, name: "Charge Dock", jointsDeg: zeroJ, basePose2D: { x: -0.55, y: 0, theta: Math.PI }, updatedBy: "studio" },
      { slot: 5, name: "Inspect", jointsDeg: zeroJ, basePose2D: { x: 0.35, y: 0.0, theta: Math.PI / 4 }, updatedBy: "studio" },
    ];
  }

  if (archetype === "mobile_manipulator") {
    return [
      { slot: 1, name: "Zero", jointsDeg: buildJointMap(chain, [0, 0, 0, 0, 0, 0]), basePose2D: { x: 0, y: 0, theta: 0 }, updatedBy: "studio" },
      { slot: 2, name: "Home", jointsDeg: buildJointMap(chain, [0, -25, 45, 0, 40, 0]), basePose2D: { x: 0, y: 0, theta: 0 }, updatedBy: "studio" },
      { slot: 3, name: "Infeed", jointsDeg: buildJointMap(chain, [-15, -18, 68, 0, 52, 0]), basePose2D: { x: 0.45, y: 0.35, theta: 0 }, updatedBy: "studio" },
      { slot: 4, name: "CNC Dock", jointsDeg: buildJointMap(chain, [15, -18, 68, 0, 52, 0]), basePose2D: { x: 0.45, y: -0.35, theta: 0 }, updatedBy: "studio" },
      { slot: 5, name: "Stow", jointsDeg: buildJointMap(chain, [0, -58, 98, 0, 50, 0]), basePose2D: { x: 0, y: 0, theta: 0 }, updatedBy: "studio" },
    ];
  }

  if (archetype === "bimanual") {
    return [
      { slot: 1, name: "Zero", jointsDeg: buildJointMap(chain, [0, 0, 0, 0]), updatedBy: "studio" },
      { slot: 2, name: "Home", jointsDeg: buildJointMap(chain, [0, -20, 45, 35]), updatedBy: "studio" },
      { slot: 3, name: "Pick Ready", jointsDeg: buildJointMap(chain, [-24, -12, 65, 48]), updatedBy: "studio" },
      { slot: 4, name: "Handover", jointsDeg: buildJointMap(chain, [18, -10, 55, 40]), updatedBy: "studio" },
      { slot: 5, name: "Stow", jointsDeg: buildJointMap(chain, [0, -48, 85, 30]), updatedBy: "studio" },
    ];
  }

  // Standard 5-DOF / 6-DOF articulated manipulators (Discobolus A6, Kouros S5, custom arms)
  return [
    { slot: 1, name: "Zero", jointsDeg: buildJointMap(chain, [0, 0, 0, 0, 0, 0]), updatedBy: "studio" },
    { slot: 2, name: "Home", jointsDeg: buildJointMap(chain, [0, -25, 45, 0, 40, 0]), updatedBy: "studio" },
    { slot: 3, name: "Pick Ready", jointsDeg: buildJointMap(chain, [-22, -14, 72, 0, 56, 0]), updatedBy: "studio" },
    { slot: 4, name: "Place Ready", jointsDeg: buildJointMap(chain, [32, -18, 68, 0, 52, 0]), updatedBy: "studio" },
    { slot: 5, name: "Stow", jointsDeg: buildJointMap(chain, [0, -55, 95, 0, 48, 0]), updatedBy: "studio" },
  ];
}

export function loadSavedPoseSlots(
  machineKey: string,
  chain: KinematicChainSpec,
  archetype: RobotArchetype,
): readonly SavedPoseSlotRecord[] {
  const defaults = buildDefaultSavedPoseSlots(chain, archetype);
  if (typeof window === "undefined" || !window.localStorage) return defaults;
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${machineKey}`);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return defaults;
    const bySlot = new Map<number, SavedPoseSlotRecord>();
    for (const def of defaults) bySlot.set(def.slot, def);
    for (const item of parsed) {
      if (!item || typeof item !== "object") continue;
      const rec = item as Partial<SavedPoseSlotRecord>;
      const s = rec.slot;
      if (s !== 1 && s !== 2 && s !== 3 && s !== 4 && s !== 5) continue;
      const name = typeof rec.name === "string" && rec.name.trim() ? rec.name.trim().slice(0, 32) : `Pose ${s}`;
      const incomingMap = rec.jointsDeg && typeof rec.jointsDeg === "object" ? rec.jointsDeg : {};
      const jointsDeg: Record<string, number> = {};
      for (const j of chain.joints) {
        const val = (incomingMap as Record<string, unknown>)[j.name];
        jointsDeg[j.name] =
          typeof val === "number" && Number.isFinite(val)
            ? clampJointDeg(chain, j.name, val)
            : (bySlot.get(s)?.jointsDeg[j.name] ?? 0);
      }
      const bp = rec.basePose2D;
      const basePose2D: Pose2D | undefined =
        bp &&
        typeof bp.x === "number" &&
        typeof bp.y === "number" &&
        typeof bp.theta === "number" &&
        Number.isFinite(bp.x) &&
        Number.isFinite(bp.y) &&
        Number.isFinite(bp.theta)
          ? { x: bp.x, y: bp.y, theta: bp.theta }
          : bySlot.get(s)?.basePose2D;
      bySlot.set(s, {
        slot: s,
        name,
        jointsDeg,
        ...(basePose2D ? { basePose2D } : {}),
        updatedBy: rec.updatedBy === "python_sdk" ? "python_sdk" : "studio",
      });
    }
    return ([1, 2, 3, 4, 5] as const).map((idx) => bySlot.get(idx)!);
  } catch {
    return defaults;
  }
}

export function persistSavedPoseSlots(
  machineKey: string,
  slots: readonly SavedPoseSlotRecord[],
): void {
  if (typeof window === "undefined" || !window.localStorage) return;
  try {
    window.localStorage.setItem(`${STORAGE_PREFIX}${machineKey}`, JSON.stringify(slots));
  } catch {
    // Ignore storage quota errors in restricted browsers.
  }
}

export function mergeIncomingNamedPoses(
  current: readonly SavedPoseSlotRecord[],
  incoming: readonly LiveNamedPoseSlot[] | undefined,
  chain: KinematicChainSpec,
): { readonly slots: readonly SavedPoseSlotRecord[]; readonly changed: boolean } {
  if (!incoming || incoming.length === 0) return { slots: current, changed: false };
  const nextBySlot = new Map<number, SavedPoseSlotRecord>(current.map((s) => [s.slot, s]));
  let changed = false;

  for (const ext of incoming) {
    if (ext.updated_by !== "python_sdk") continue;
    const slotNum = ext.slot;
    if (slotNum !== 1 && slotNum !== 2 && slotNum !== 3 && slotNum !== 4 && slotNum !== 5) continue;
    const prev = nextBySlot.get(slotNum);
    const jointsDeg: Record<string, number> = {};
    const extValues = Object.values(ext.joints_deg);
    chain.joints.forEach((joint, idx) => {
      const byName = ext.joints_deg[joint.name];
      const byIdx = extValues[idx];
      const rawDeg = byName !== undefined ? byName : byIdx;
      jointsDeg[joint.name] =
        rawDeg !== undefined && Number.isFinite(rawDeg)
          ? clampJointDeg(chain, joint.name, rawDeg)
          : (prev?.jointsDeg[joint.name] ?? 0);
    });
    const nextRec: SavedPoseSlotRecord = {
      slot: slotNum,
      name: ext.name.trim().slice(0, 32) || prev?.name || `Pose ${slotNum}`,
      jointsDeg,
      ...(ext.base_pose_2d
        ? {
            basePose2D: {
              x: ext.base_pose_2d.x,
              y: ext.base_pose_2d.y,
              theta: ext.base_pose_2d.theta,
            },
          }
        : prev?.basePose2D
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
      nextBySlot.set(slotNum, nextRec);
      changed = true;
    }
  }

  if (!changed) return { slots: current, changed: false };
  return {
    slots: ([1, 2, 3, 4, 5] as const).map((idx) => nextBySlot.get(idx)!),
    changed: true,
  };
}

export function serializePoseSlotsForHost(slots: readonly SavedPoseSlotRecord[]) {
  return slots.map((s) => ({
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
    source: "studio" as const,
  }));
}

export function savedPoseSlotToJointRad(
  slot: SavedPoseSlotRecord,
  chain: KinematicChainSpec,
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const joint of chain.joints) {
    const deg = slot.jointsDeg[joint.name] ?? 0;
    const rad = (deg * Math.PI) / 180;
    out[joint.name] = Math.max(joint.limit.lowerRad, Math.min(joint.limit.upperRad, rad));
  }
  return out;
}
