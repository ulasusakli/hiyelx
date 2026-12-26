import type { ReplayTimeline, StudioApiClient } from "@hiyelx/api-client";
import type { RobotConfig } from "@hiyelx/config-engine";
import type { KinematicChainSpec, RobotArchetype } from "@hiyelx/kinematics-engine";
import {
  SAVED_POSES_STORAGE_PREFIX,
  WAYPOINTS_STORAGE_PREFIX,
  loadSavedPoses,
  serializePosesForHost,
} from "../kinematics/savedPoses.ts";
import {
  createDefaultSharedScene,
  findEnvironmentTemplate,
  toWorkspaceObstacles,
  type SharedSimulationScene,
} from "../simulation/sceneTypes.ts";

export const ENVIRONMENTS_STORAGE_KEY = "hiyelx.studio.environments.v2";
export const LOCAL_REPLAYS_STORAGE_KEY = "hiyelx.studio.localReplays.v1";

const MAX_LOCAL_REPLAYS_PER_MACHINE = 12;
const MAX_LOCAL_REPLAY_MACHINES = 16;

/**
 * Canonical storage key sanitizer shared by Environments, Saved Poses, Waypoints, and Local Replays.
 */
export function sanitizeMachineStorageKey(id: string): string {
  const cleaned = id.trim().replace(/[^a-z0-9_-]/gi, "_");
  return cleaned || "default-machine";
}

export function createDefaultEnvironmentsByMachine(): Readonly<
  Record<string, SharedSimulationScene>
> {
  return {
    "hiyelx-discobolus-a6":
      findEnvironmentTemplate("env-tpl-industrial-sort")?.buildScene(0.78) ??
      createDefaultSharedScene(0.78),
    "hiyelx-kouros-s5":
      findEnvironmentTemplate("env-tpl-industrial-sort")?.buildScene(0.46) ??
      createDefaultSharedScene(0.46),
    "hiyelx-laocoon-b8":
      findEnvironmentTemplate("env-tpl-bimanual-workbench")?.buildScene(0.56) ??
      createDefaultSharedScene(0.56),
    "hiyelx-nike-r2":
      findEnvironmentTemplate("env-tpl-amr-arena")?.buildScene(1.2) ??
      createDefaultSharedScene(1.2),
    "hiyelx-apollo-g2":
      findEnvironmentTemplate("env-tpl-optical-range")?.buildScene(0.42) ??
      createDefaultSharedScene(0.42),
  };
}

export function loadEnvironmentsByMachine(): Readonly<Record<string, SharedSimulationScene>> {
  const defaults = createDefaultEnvironmentsByMachine();
  try {
    if (typeof window === "undefined" || !window.localStorage) return defaults;
    const raw = window.localStorage.getItem(ENVIRONMENTS_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return defaults;
    return {
      ...defaults,
      ...(parsed as Record<string, SharedSimulationScene>),
    };
  } catch {
    return defaults;
  }
}

export function saveEnvironmentsByMachine(
  scenes: Readonly<Record<string, SharedSimulationScene>>,
): void {
  try {
    if (typeof window === "undefined" || !window.localStorage) return;
    window.localStorage.setItem(ENVIRONMENTS_STORAGE_KEY, JSON.stringify(scenes));
  } catch {
    // Ignore storage quota / private mode failures cleanly.
  }
}

/**
 * Resolves a machine's Working Environment using canonical `machineId` first, with transparent
 * read-through fallback to legacy `projectId` keys so pre-existing environments are preserved.
 */
export function resolveMachineEnvironment(
  scenes: Readonly<Record<string, SharedSimulationScene>>,
  options: {
    readonly machineId: string;
    readonly projectId: string;
    readonly template: string | null | undefined;
  },
): SharedSimulationScene {
  const byMachine = scenes[options.machineId];
  if (byMachine) return byMachine;
  const byProject = scenes[options.projectId];
  if (byProject) return byProject;
  if (
    options.template === "blank" ||
    options.template === "blank-robot" ||
    options.template === "custom"
  ) {
    return (
      findEnvironmentTemplate("env-tpl-clean-bench")?.buildScene() ??
      createDefaultSharedScene()
    );
  }
  return createDefaultSharedScene();
}

function isValidReplayTimeline(raw: unknown): raw is ReplayTimeline {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return false;
  const candidate = raw as Partial<ReplayTimeline>;
  if (!candidate.run || typeof candidate.run !== "object") return false;
  if (typeof candidate.run.run_id !== "string" || !candidate.run.run_id.trim()) return false;
  if (typeof candidate.run.session_id !== "string") return false;
  if (!Array.isArray(candidate.frames)) return false;
  return true;
}

export function loadLocalReplayTimelinesByMachine(): Readonly<
  Record<string, readonly ReplayTimeline[]>
> {
  try {
    if (typeof window === "undefined" || !window.localStorage) return {};
    const raw = window.localStorage.getItem(LOCAL_REPLAYS_STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: Record<string, readonly ReplayTimeline[]> = {};
    for (const [machineKey, listRaw] of Object.entries(parsed as Record<string, unknown>)) {
      if (!machineKey.trim() || !Array.isArray(listRaw)) continue;
      const valid = listRaw.filter(isValidReplayTimeline).slice(0, MAX_LOCAL_REPLAYS_PER_MACHINE);
      if (valid.length > 0) {
        out[machineKey] = valid;
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function saveLocalReplayTimelinesByMachine(
  byMachine: Readonly<Record<string, readonly ReplayTimeline[]>>,
): void {
  try {
    if (typeof window === "undefined" || !window.localStorage) return;
    const bounded: Record<string, readonly ReplayTimeline[]> = {};
    const entries = Object.entries(byMachine).slice(-MAX_LOCAL_REPLAY_MACHINES);
    for (const [machineId, list] of entries) {
      if (list.length === 0) continue;
      bounded[machineId] = list.slice(0, MAX_LOCAL_REPLAYS_PER_MACHINE);
    }
    window.localStorage.setItem(LOCAL_REPLAYS_STORAGE_KEY, JSON.stringify(bounded));
  } catch {
    // Ignore storage quota / private mode failures cleanly.
  }
}

export function recordLocalReplayTimelineForMachine(
  prev: Readonly<Record<string, readonly ReplayTimeline[]>>,
  machineId: string,
  timeline: ReplayTimeline,
): Readonly<Record<string, readonly ReplayTimeline[]>> {
  const existing = prev[machineId] ?? [];
  const stamped: ReplayTimeline = {
    ...timeline,
    run: {
      ...timeline.run,
      machine_id: machineId,
    },
  };
  const deduped = [
    stamped,
    ...existing.filter((item) => item.run.run_id !== stamped.run.run_id),
  ].slice(0, MAX_LOCAL_REPLAYS_PER_MACHINE);
  return {
    ...prev,
    [machineId]: deduped,
  };
}

export function removeMachineKeysFromMap<T>(
  map: Readonly<Record<string, T>>,
  machineId: string,
  legacyProjectId?: string,
): Readonly<Record<string, T>> {
  const hasMachine = machineId in map;
  const hasLegacy = Boolean(legacyProjectId && legacyProjectId in map);
  if (!hasMachine && !hasLegacy) return map;
  const next: Record<string, T> = { ...map };
  delete next[machineId];
  if (legacyProjectId) {
    delete next[legacyProjectId];
  }
  return next;
}

/**
 * Removes all per-machine persisted `localStorage` keys (Saved Poses + Waypoints) when a machine
 * is deleted from Fleet so deleted machines leave zero orphaned state behind.
 */
export function purgeMachineLocalStorage(options: {
  readonly machineId: string;
  readonly projectId?: string;
}): void {
  if (typeof window === "undefined" || !window.localStorage) return;
  const keysToPurge = new Set<string>([sanitizeMachineStorageKey(options.machineId)]);
  if (options.projectId && options.projectId.trim()) {
    keysToPurge.add(sanitizeMachineStorageKey(options.projectId));
  }
  try {
    for (const key of keysToPurge) {
      window.localStorage.removeItem(`${SAVED_POSES_STORAGE_PREFIX}${key}`);
      window.localStorage.removeItem(`${WAYPOINTS_STORAGE_PREFIX}${key}`);
    }
  } catch {
    // Ignore storage restrictions cleanly.
  }
}

export interface StudioHostSyncInput {
  readonly client: StudioApiClient;
  readonly machineId: string;
  readonly machineName: string;
  readonly robotYaml: string;
  readonly robotConfig: RobotConfig;
  readonly chain: KinematicChainSpec | null;
  readonly archetype: RobotArchetype;
  readonly sharedScene: SharedSimulationScene;
  readonly legacyPoseKeys: readonly string[];
}

export interface StudioHostSyncPayloads {
  readonly configKey: string;
  readonly envKey: string;
  readonly posesKey: string;
  readonly configCommand: {
    readonly action: "sync_config";
    readonly machine_id: string;
    readonly machine_name: string;
    readonly robot_yaml: string;
    readonly resources: readonly {
      readonly id: string;
      readonly model: string;
      readonly category: string;
      readonly parent: string;
    }[];
    readonly joint_names?: readonly string[];
  };
  readonly envCommand: {
    readonly action: "sync_environment";
    readonly obstacles: readonly {
      readonly id: string;
      readonly name: string;
      readonly shape: "box" | "sphere" | "cylinder" | "cube";
      readonly position_m: readonly [number, number, number];
      readonly size_m?: readonly [number, number, number];
      readonly radius_m?: number;
    }[];
  };
  readonly posesCommand: {
    readonly action: "sync_named_poses";
    readonly poses: ReturnType<typeof serializePosesForHost>;
  } | null;
}

export function buildStudioHostSyncPayloads(
  input: Omit<StudioHostSyncInput, "client">,
): StudioHostSyncPayloads {
  const resources = input.robotConfig.components.map((c) => ({
    id: c.id,
    model: c.model,
    category: c.category ?? "actuator",
    parent: c.frame?.parent ?? "world",
  }));
  const jointNames =
    input.chain && input.chain.joints.length > 0
      ? input.chain.joints.map((j) => j.name)
      : undefined;

  const configCommand = {
    action: "sync_config" as const,
    machine_id: input.machineId,
    machine_name: input.machineName || input.robotConfig.robot.name || input.machineId,
    robot_yaml: input.robotYaml,
    resources,
    ...(jointNames ? { joint_names: jointNames } : {}),
  };

  const obstacles = toWorkspaceObstacles(input.sharedScene).map((obs) => ({
    id: obs.id,
    name: obs.name,
    shape: obs.shape ?? ("box" as const),
    position_m: [obs.position[0], obs.position[1], obs.position[2]] as const,
    ...(obs.sizeXyz
      ? { size_m: [obs.sizeXyz[0], obs.sizeXyz[1], obs.sizeXyz[2]] as const }
      : {}),
    radius_m: obs.radiusM,
  }));
  const envCommand = {
    action: "sync_environment" as const,
    obstacles,
  };

  const poseKey = sanitizeMachineStorageKey(input.machineId);
  const posesCommand = input.chain
    ? {
        action: "sync_named_poses" as const,
        poses: serializePosesForHost(
          loadSavedPoses(poseKey, input.chain, input.archetype, input.legacyPoseKeys),
        ),
      }
    : null;

  return {
    configKey: JSON.stringify(configCommand),
    envKey: `${input.machineId}|${JSON.stringify(envCommand)}`,
    posesKey: posesCommand ? `${input.machineId}|${JSON.stringify(posesCommand)}` : "",
    configCommand,
    envCommand,
    posesCommand,
  };
}

export interface StudioHostSyncTracker {
  configKey: string | null;
  envKey: string | null;
  posesKey: string | null;
}

/**
 * Single authoritative, strictly ordered `StudioHost` synchronization pipeline:
 *   1. `sync_config`      (canonical `machine_id`, resources, joint names, `robot.yaml`)
 *   2. `sync_environment` (active Working Environment obstacles & keep-out zones)
 *   3. `sync_named_poses` (machine's persisted Quick Locations / Saved Poses)
 *
 * Guarantees `sync_config` always completes BEFORE `sync_named_poses` (preventing host-side
 * machine-switch reset races) and avoids redundant network calls when unchanged.
 */
export async function executeOrderedStudioHostSync(
  input: StudioHostSyncInput,
  tracker: StudioHostSyncTracker,
  isCancelled: () => boolean,
): Promise<void> {
  const payloads = buildStudioHostSyncPayloads(input);
  const configChanged = tracker.configKey !== payloads.configKey;

  if (configChanged) {
    if (isCancelled()) return;
    try {
      await input.client.sendMachineCommand(payloads.configCommand);
      tracker.configKey = payloads.configKey;
    } catch {
      // Older hosts without the v1.23 machine bridge stay functional.
      return;
    }
  }

  if (configChanged || tracker.envKey !== payloads.envKey) {
    if (isCancelled()) return;
    try {
      await input.client.sendMachineCommand(payloads.envCommand);
      tracker.envKey = payloads.envKey;
    } catch {
      // Continue cleanly if environment sync is unsupported.
    }
  }

  if (payloads.posesCommand && (configChanged || tracker.posesKey !== payloads.posesKey)) {
    if (isCancelled()) return;
    try {
      await input.client.sendMachineCommand(payloads.posesCommand);
      tracker.posesKey = payloads.posesKey;
    } catch {
      // Continue cleanly if named poses sync is unsupported.
    }
  }
}
