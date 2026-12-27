import type { LibraryDesignDetail, ReplayTimeline } from "@hiyelx/api-client";
import {
  createFreshPersonalWorkspaceState,
  resolveAccountStorageScope,
  type AuthSession,
  type FragmentDefinition,
  type LocationNode,
  type MachineFleetRecord,
  type RolloutAuditEntry,
  type StudioRuntimeEnv,
  type Workspace,
} from "@hiyelx/workspace-engine";
import type { StoredStudioProject } from "../projects/projectLibrary.ts";
import type { SharedSimulationScene } from "../simulation/sceneTypes.ts";
import { createDefaultEnvironmentsByMachine } from "./machineStateStore.ts";

const TENANT_STORAGE_PREFIX = "hiyelx.studio.tenant.";
const TENANT_STORAGE_SUFFIX = ".v1";

export interface TenantAccountSnapshot {
  readonly scope: string;
  readonly workspaces: readonly Workspace[];
  readonly activeWorkspaceId: string;
  readonly locations: readonly LocationNode[];
  readonly machines: Readonly<Record<string, MachineFleetRecord>>;
  readonly fragments: readonly FragmentDefinition[];
  readonly rolloutAudit: readonly RolloutAuditEntry[];
  readonly favoriteTemplateIds: readonly string[];
  readonly starredCommunityIds: readonly string[];
  readonly projects: readonly StoredStudioProject[];
  readonly environmentsByMachine: Readonly<Record<string, SharedSimulationScene>>;
  readonly localReplayTimelinesByMachine: Readonly<Record<string, readonly ReplayTimeline[]>>;
  readonly customDesigns: readonly LibraryDesignDetail[];
  readonly savedAt: string;
}

export function tenantStorageKeyForScope(scope: string): string {
  const clean = scope.trim().toLowerCase().replace(/[^a-z0-9_-]/g, "_") || "anonymous";
  return `${TENANT_STORAGE_PREFIX}${clean}${TENANT_STORAGE_SUFFIX}`;
}

export function buildFreshTenantSnapshot(
  session: AuthSession,
  runtimeEnv: StudioRuntimeEnv,
): TenantAccountSnapshot {
  const scope = resolveAccountStorageScope(session.profile);
  const fresh = createFreshPersonalWorkspaceState(session, runtimeEnv);
  return {
    scope,
    workspaces: fresh.workspaces,
    activeWorkspaceId: fresh.activeWorkspaceId,
    locations: fresh.locations,
    machines: fresh.machines,
    fragments: fresh.fragments,
    rolloutAudit: fresh.rolloutAudit,
    favoriteTemplateIds: fresh.favoriteTemplateIds,
    starredCommunityIds: fresh.starredCommunityIds,
    projects: [],
    environmentsByMachine: createDefaultEnvironmentsByMachine(),
    localReplayTimelinesByMachine: {},
    customDesigns: [],
    savedAt: new Date().toISOString(),
  };
}

export function loadTenantAccountSnapshot(scope: string): TenantAccountSnapshot | null {
  if (!scope || scope === "anonymous") return null;
  if (typeof window === "undefined" || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(tenantStorageKeyForScope(scope));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<TenantAccountSnapshot>;
    if (
      !parsed ||
      typeof parsed !== "object" ||
      !Array.isArray(parsed.workspaces) ||
      parsed.workspaces.length === 0 ||
      typeof parsed.activeWorkspaceId !== "string"
    ) {
      return null;
    }
    return {
      scope,
      workspaces: parsed.workspaces,
      activeWorkspaceId: parsed.activeWorkspaceId,
      locations: Array.isArray(parsed.locations) ? parsed.locations : [],
      machines:
        parsed.machines && typeof parsed.machines === "object" && !Array.isArray(parsed.machines)
          ? parsed.machines
          : {},
      fragments: Array.isArray(parsed.fragments) ? parsed.fragments : [],
      rolloutAudit: Array.isArray(parsed.rolloutAudit) ? parsed.rolloutAudit : [],
      favoriteTemplateIds: Array.isArray(parsed.favoriteTemplateIds)
        ? parsed.favoriteTemplateIds
        : [],
      starredCommunityIds: Array.isArray(parsed.starredCommunityIds)
        ? parsed.starredCommunityIds
        : [],
      projects: Array.isArray(parsed.projects) ? parsed.projects : [],
      environmentsByMachine:
        parsed.environmentsByMachine &&
        typeof parsed.environmentsByMachine === "object" &&
        !Array.isArray(parsed.environmentsByMachine)
          ? { ...createDefaultEnvironmentsByMachine(), ...parsed.environmentsByMachine }
          : createDefaultEnvironmentsByMachine(),
      localReplayTimelinesByMachine:
        parsed.localReplayTimelinesByMachine &&
        typeof parsed.localReplayTimelinesByMachine === "object" &&
        !Array.isArray(parsed.localReplayTimelinesByMachine)
          ? parsed.localReplayTimelinesByMachine
          : {},
      customDesigns: Array.isArray(parsed.customDesigns) ? parsed.customDesigns : [],
      savedAt: typeof parsed.savedAt === "string" ? parsed.savedAt : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function saveTenantAccountSnapshot(
  scope: string,
  snapshot: Omit<TenantAccountSnapshot, "scope" | "savedAt">,
): void {
  if (!scope || scope === "anonymous") return;
  if (typeof window === "undefined" || !window.localStorage) return;
  try {
    const payload: TenantAccountSnapshot = {
      ...snapshot,
      scope,
      savedAt: new Date().toISOString(),
    };
    window.localStorage.setItem(tenantStorageKeyForScope(scope), JSON.stringify(payload));
  } catch {
    // Ignore storage quota or private browsing restrictions cleanly.
  }
}
