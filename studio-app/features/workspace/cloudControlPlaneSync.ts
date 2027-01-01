import { validateRobotConfigYaml } from "@hiyelx/config-engine";
import {
  parseRobotGraphYaml,
  reconcileGraphFromComponents,
  serializeRobotGraphYaml,
} from "@hiyelx/graph-engine";
import { createStarterProjectSnapshot } from "@hiyelx/project-engine";
import {
  PRESEED_WORKSPACE_SEAT_LIMIT,
  createDefaultMaintenanceWindow,
  createMachineRecord,
  generateControlPlaneUuid,
  isUuid,
  normalizeComputeTarget,
  normalizeControlPlaneSlug,
  type LocationNode,
  type MachineFleetRecord,
  type RemoteControlPlaneSnapshot,
  type RemoteMachineRecord,
  type UpsertRemoteMachineInput,
  type UserProfile,
  type Workspace,
  type WorkspaceMember,
} from "@hiyelx/workspace-engine";
import {
  makeUniqueProjectId,
  type StoredStudioProject,
} from "../projects/projectLibrary.ts";
import {
  parseEnvironmentYaml,
  serializeEnvironmentYaml,
  type SharedSimulationScene,
} from "../simulation/sceneTypes.ts";

export type CloudSyncState = "idle" | "syncing" | "synced" | "needs_auth" | "error";

export interface CloudSyncStatus {
  readonly state: CloudSyncState;
  readonly message: string | null;
  readonly requiresMigration0003?: boolean;
  readonly unsyncedLocalMachineCount?: number;
}

const PENDING_UPSERT_KEY = "hiyelx.control-plane.pending-upserts.v1";

export function loadPendingCloudMachineIds(): ReadonlySet<string> {
  try {
    if (typeof window === "undefined") return new Set();
    const raw = window.localStorage.getItem(PENDING_UPSERT_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((item): item is string => typeof item === "string" && item.length > 0));
  } catch {
    return new Set();
  }
}

export function markMachinePendingCloudUpsert(machineId: string): void {
  try {
    if (typeof window === "undefined" || !machineId) return;
    const next = new Set(loadPendingCloudMachineIds());
    next.add(machineId);
    window.localStorage.setItem(PENDING_UPSERT_KEY, JSON.stringify(Array.from(next)));
  } catch {
    // Ignore storage quota errors.
  }
}

export function clearMachinePendingCloudUpsert(machineId: string): void {
  try {
    if (typeof window === "undefined" || !machineId) return;
    const next = new Set(loadPendingCloudMachineIds());
    if (!next.delete(machineId)) return;
    window.localStorage.setItem(PENDING_UPSERT_KEY, JSON.stringify(Array.from(next)));
  } catch {
    // Ignore storage errors.
  }
}

export function buildWorkspacesAndLocationsFromRemoteSnapshot(options: {
  readonly snapshot: RemoteControlPlaneSnapshot;
  readonly currentProfile: UserProfile | null;
  readonly existingWorkspaces: readonly Workspace[];
}): {
  readonly workspaces: readonly Workspace[];
  readonly locations: readonly LocationNode[];
  readonly defaultLocationByWorkspace: Readonly<Record<string, string>>;
} {
  const existingById = new Map(options.existingWorkspaces.map((ws) => [ws.id, ws]));
  const workspaces: Workspace[] = [];
  const locations: LocationNode[] = [];
  const defaultLocationByWorkspace: Record<string, string> = {};

  for (const remoteWs of options.snapshot.workspaces) {
    const existing = existingById.get(remoteWs.id);
    const remoteMembers: WorkspaceMember[] = options.snapshot.members
      .filter((m) => m.workspaceId === remoteWs.id)
      .map((m) => ({
        userId: m.userId,
        ...(m.username ? { username: m.username } : {}),
        fullName: m.displayName || m.username || m.email || "Workspace Member",
        email: m.email,
        role: m.role,
        locationScopeId: null,
        teamIds: [],
        allTeamsAccess: true,
      }));

    if (remoteMembers.length === 0 && options.currentProfile) {
      remoteMembers.push({
        userId: options.currentProfile.userId,
        ...(options.currentProfile.username ? { username: options.currentProfile.username } : {}),
        fullName: options.currentProfile.fullName,
        email: options.currentProfile.email,
        role: "workspace_owner",
        locationScopeId: null,
        teamIds: [],
        allTeamsAccess: true,
      });
    }

    const ws: Workspace = {
      id: remoteWs.id,
      name: remoteWs.name,
      slug: remoteWs.slug,
      description: remoteWs.description || existing?.description || "HIYELX Robotics Workspace",
      planTier: existing?.planTier ?? "local",
      dataRegion: existing?.dataRegion ?? "local-only",
      seatLimit: existing?.seatLimit ?? PRESEED_WORKSPACE_SEAT_LIMIT,
      invitePolicy: existing?.invitePolicy ?? "post_seed_locked",
      defaultPhysicsEngine:
        remoteWs.defaultSimEngine === "forge_500hz" ? "mujoco" : "kinematic",
      defaultMotionProfile: remoteWs.defaultMotionProfile,
      billing: existing?.billing ?? {
        planName: "Pre-Seed Cloud Control Plane",
        billingEmail: options.currentProfile?.email ?? "",
        companyName: remoteWs.name,
        taxId: "",
        country: "TR",
        monthlyUsd: 0,
        paymentStatus: "preseed_free",
        cardLast4: null,
      },
      createdAt: remoteWs.createdAt,
      members: remoteMembers,
    };
    workspaces.push(ws);

    const defaultLocId =
      options.snapshot.defaultTeamIdsByWorkspace[remoteWs.id] ?? `${remoteWs.id}-loc-default`;
    defaultLocationByWorkspace[remoteWs.id] = defaultLocId;
    locations.push({
      id: defaultLocId,
      workspaceId: remoteWs.id,
      parentId: null,
      name: remoteWs.name,
      slug: remoteWs.slug,
      description: "Default workspace scope",
      environment: "lab",
      depth: 1,
      maintenanceWindow: createDefaultMaintenanceWindow("lab"),
    });
  }

  return { workspaces, locations, defaultLocationByWorkspace };
}

function buildProjectFromRemoteMachine(
  remote: RemoteMachineRecord,
  existingProjects: readonly StoredStudioProject[],
  matchedExisting: StoredStudioProject | null,
): StoredStudioProject {
  if (matchedExisting) {
    const nextRobotYaml = remote.robotYaml.trim() ? remote.robotYaml : matchedExisting.robotYaml;
    const parsed = validateRobotConfigYaml(nextRobotYaml);
    if (parsed.ok) {
      const reconciled = reconcileGraphFromComponents(
        parseRobotGraphYaml(matchedExisting.graphYaml),
        matchedExisting.layout.positions,
        parsed.config.components,
      );
      return {
        ...matchedExisting,
        manifest: {
          ...matchedExisting.manifest,
          project: {
            ...matchedExisting.manifest.project,
            name: remote.name,
          },
        },
        robotYaml: nextRobotYaml,
        graphYaml: serializeRobotGraphYaml(reconciled.graph),
        layout: { schema_version: "1", positions: reconciled.positions },
        updatedAt: remote.updatedAt,
      };
    }
    return {
      ...matchedExisting,
      manifest: {
        ...matchedExisting.manifest,
        project: {
          ...matchedExisting.manifest.project,
          name: remote.name,
        },
      },
      robotYaml: nextRobotYaml,
      updatedAt: remote.updatedAt,
    };
  }

  const projectId = makeUniqueProjectId(remote.slug || remote.name, existingProjects);
  const base = createStarterProjectSnapshot("blank-robot", projectId, remote.name);
  if (!remote.robotYaml.trim()) {
    return {
      id: projectId,
      ...base,
      updatedAt: remote.updatedAt,
    };
  }
  const parsed = validateRobotConfigYaml(remote.robotYaml);
  if (!parsed.ok) {
    return {
      id: projectId,
      ...base,
      robotYaml: remote.robotYaml,
      updatedAt: remote.updatedAt,
    };
  }
  const reconciled = reconcileGraphFromComponents(
    parseRobotGraphYaml(base.graphYaml),
    base.layout.positions,
    parsed.config.components,
  );
  return {
    id: projectId,
    manifest: {
      ...base.manifest,
      project: {
        ...base.manifest.project,
        name: remote.name,
      },
    },
    robotYaml: remote.robotYaml,
    graphYaml: serializeRobotGraphYaml(reconciled.graph),
    layout: { schema_version: "1", positions: reconciled.positions },
    updatedAt: remote.updatedAt,
  };
}

export function reconcileRemoteAndLocalMachines(options: {
  readonly snapshot: RemoteControlPlaneSnapshot;
  readonly localMachines: Readonly<Record<string, MachineFleetRecord>>;
  readonly localProjects: readonly StoredStudioProject[];
  readonly localEnvironments: Readonly<Record<string, SharedSimulationScene>>;
  readonly primaryWorkspaceId: string;
  readonly validWorkspaceIds: ReadonlySet<string>;
  readonly defaultLocationByWorkspace: Readonly<Record<string, string>>;
  readonly pendingCloudUpsertIds: ReadonlySet<string>;
}): {
  readonly machines: Readonly<Record<string, MachineFleetRecord>>;
  readonly projects: readonly StoredStudioProject[];
  readonly environmentsByMachine: Readonly<Record<string, SharedSimulationScene>>;
  readonly backfillUploads: readonly UpsertRemoteMachineInput[];
} {
  const nextMachines: Record<string, MachineFleetRecord> = {};
  const nextProjects: StoredStudioProject[] = [];
  const nextEnvironments: Record<string, SharedSimulationScene> = { ...options.localEnvironments };
  const localProjectById = new Map(options.localProjects.map((p) => [p.id, p]));
  const localMachineList = Object.values(options.localMachines);
  const remoteMachineIds = new Set(options.snapshot.machines.map((m) => m.id));
  const remoteSlugsByWorkspace = new Map<string, Set<string>>();
  const matchedLocalIds = new Set<string>();

  // 1. Hydrate authoritative remote Supabase machines
  for (const remote of options.snapshot.machines) {
    const slugSet = remoteSlugsByWorkspace.get(remote.workspaceId) ?? new Set<string>();
    slugSet.add(remote.slug.toLowerCase());
    remoteSlugsByWorkspace.set(remote.workspaceId, slugSet);

    const existingLocal =
      options.localMachines[remote.id] ??
      localMachineList.find(
        (m) =>
          !matchedLocalIds.has(m.id) &&
          m.slug.toLowerCase() === remote.slug.toLowerCase() &&
          (m.workspaceId === remote.workspaceId || !isUuid(m.workspaceId)),
      ) ??
      null;
    if (existingLocal) {
      matchedLocalIds.add(existingLocal.id);
    }

    const matchedProject = existingLocal
      ? (localProjectById.get(existingLocal.projectId) ?? null)
      : null;
    const project = buildProjectFromRemoteMachine(remote, nextProjects, matchedProject);
    nextProjects.push(project);

    const fallbackLocId =
      remote.teamId ??
      options.defaultLocationByWorkspace[remote.workspaceId] ??
      `${remote.workspaceId}-loc-default`;

    const machineRecord = createMachineRecord({
      id: remote.id,
      machineName: remote.name,
      workspaceId: remote.workspaceId,
      locationId: fallbackLocId,
      archetype: remote.archetype,
      computeTarget: remote.computeTarget,
      primaryProjectId: project.id,
      existingMachines: nextMachines,
    });

    nextMachines[remote.id] = {
      ...machineRecord,
      slug: remote.slug,
      createdAt: remote.createdAt,
      ...(remote.forkedFromRef ? { forkedFromRef: remote.forkedFromRef } : {}),
      ...(remote.publishedCommunityRef
        ? { publishedCommunityRef: remote.publishedCommunityRef }
        : {}),
      ...(existingLocal?.parts ? { parts: existingLocal.parts } : {}),
    };

    if (remote.environmentYaml.trim()) {
      const parsedEnv = parseEnvironmentYaml(remote.environmentYaml);
      if (parsedEnv.ok) {
        nextEnvironments[remote.id] = parsedEnv.scene;
      }
    } else if (existingLocal && options.localEnvironments[existingLocal.id]) {
      nextEnvironments[remote.id] = options.localEnvironments[existingLocal.id]!;
    }
  }

  // 2. Backfill legacy local-only machines (non-UUID IDs created before cloud sync)
  //    or machines created while temporarily offline (tracked in pendingCloudUpsertIds).
  const backfillUploads: UpsertRemoteMachineInput[] = [];
  for (const localMachine of localMachineList) {
    if (matchedLocalIds.has(localMachine.id) || remoteMachineIds.has(localMachine.id)) {
      continue;
    }
    const isLegacyLocalMachine = !isUuid(localMachine.id) || !isUuid(localMachine.workspaceId);
    const isPendingUpload = options.pendingCloudUpsertIds.has(localMachine.id);
    if (!isLegacyLocalMachine && !isPendingUpload) {
      // Previously synced UUID machine that no longer exists on Supabase (deleted remotely).
      continue;
    }

    const targetWorkspaceId =
      isUuid(localMachine.workspaceId) && options.validWorkspaceIds.has(localMachine.workspaceId)
        ? localMachine.workspaceId
        : options.primaryWorkspaceId;
    if (!isUuid(targetWorkspaceId)) continue;

    const existingSlugs = remoteSlugsByWorkspace.get(targetWorkspaceId) ?? new Set<string>();
    const normalizedSlug = normalizeControlPlaneSlug(localMachine.slug || localMachine.name, "machine");
    if (existingSlugs.has(normalizedSlug)) {
      continue;
    }
    existingSlugs.add(normalizedSlug);
    remoteSlugsByWorkspace.set(targetWorkspaceId, existingSlugs);

    const cloudMachineId = isUuid(localMachine.id) ? localMachine.id : generateControlPlaneUuid();
    const localProject = localProjectById.get(localMachine.projectId);
    const fallbackProjectId = makeUniqueProjectId(localMachine.name, nextProjects);
    const project: StoredStudioProject =
      localProject ?? {
        id: fallbackProjectId,
        ...createStarterProjectSnapshot("blank-robot", fallbackProjectId, localMachine.name),
        updatedAt: localMachine.createdAt,
      };
    nextProjects.push(project);

    const envScene =
      options.localEnvironments[localMachine.id] ??
      options.localEnvironments[localMachine.projectId] ??
      null;
    const envYaml = envScene ? serializeEnvironmentYaml(envScene) : "";
    if (envScene) {
      nextEnvironments[cloudMachineId] = envScene;
    }

    const defaultLocId =
      options.defaultLocationByWorkspace[targetWorkspaceId] ?? `${targetWorkspaceId}-loc-default`;
    const teamId = options.snapshot.defaultTeamIdsByWorkspace[targetWorkspaceId] ?? null;

    nextMachines[cloudMachineId] = {
      ...localMachine,
      id: cloudMachineId,
      slug: normalizedSlug,
      workspaceId: targetWorkspaceId,
      locationId: defaultLocId,
      projectId: project.id,
      projectIds: [project.id],
    };

    backfillUploads.push({
      id: cloudMachineId,
      workspaceId: targetWorkspaceId,
      teamId,
      name: localMachine.name,
      slug: normalizedSlug,
      archetype: localMachine.archetype,
      computeTarget: normalizeComputeTarget(localMachine.computeTarget),
      robotYaml: project.robotYaml,
      environmentYaml: envYaml,
      forkedFromRef: localMachine.forkedFromRef ?? null,
      publishedCommunityRef: localMachine.publishedCommunityRef ?? null,
    });
  }

  return {
    machines: nextMachines,
    projects: nextProjects,
    environmentsByMachine: nextEnvironments,
    backfillUploads,
  };
}
