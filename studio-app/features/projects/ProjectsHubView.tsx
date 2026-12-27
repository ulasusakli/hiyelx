import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertCircle,
  ArrowUpRight,
  AtSign,
  Building2,
  Check,
  Compass,
  Copy,
  Cpu,
  Download,
  GitFork,
  Globe,
  History,
  Layers,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Server,
  Settings,
  Terminal,
  Trash2,
  Users,
  X,
} from "lucide-react";
import type { StarterTemplate } from "@hiyelx/project-engine";
import {
  getVisibleMachinesForUser,
  getVisibleTeamsForUser,
  normalizeComputeTarget,
  type LocationNode,
  type MachineComputeTarget,
  type MachineFleetRecord,
  type StudioDeployMode,
  type Workspace,
} from "@hiyelx/workspace-engine";
import {
  resolveEffectiveHostState,
  type HostConnectionHealth,
} from "../shell/hostHealth.ts";
import { resolveHiyelxSimEngine } from "../configuration/simulationEngines.ts";
import {
  classifyProjectCategory,
  extractProjectSummary,
  formatRelativeTime,
  type ProjectCategory,
  type StoredStudioProject,
} from "./projectLibrary.ts";

type CategoryFilter = "all" | ProjectCategory;
type StatusFilter = "all" | "active" | "standby";

const COMPUTE_LABELS: Readonly<Record<MachineComputeTarget, string>> = {
  "local-runtime": "LOCAL · 127.0.0.1",
  "edge-hardware": "EDGE · LOCKED",
};

function getMachineRuntimeStatus(
  machine: MachineFleetRecord,
  activeProjectId: string,
  activeMachineId: string | null,
  liveSessions: readonly string[],
  connectedOrigin: string | null,
  hostHealth: HostConnectionHealth | null,
): { readonly active: boolean; readonly label: string; readonly tone: "online" | "busy" | "offline" } {
  const hostState = resolveEffectiveHostState(connectedOrigin, hostHealth);
  const isActiveTarget =
    (activeMachineId !== null && machine.id === activeMachineId) ||
    machine.projectId === activeProjectId;
  if (hostState === "online") {
    const matchedLive = liveSessions.some(
      (s) => s === machine.slug || s === machine.projectId || s === machine.id,
    );
    if (matchedLive || isActiveTarget) {
      const latencyLabel =
        hostHealth?.latencyMs !== null && hostHealth?.latencyMs !== undefined
          ? `ONLINE · ${hostHealth.latencyMs} ms`
          : "ONLINE · 127.0.0.1";
      return { active: true, label: latencyLabel, tone: "online" };
    }
  }
  if ((hostState === "connecting" || hostState === "reconnecting") && isActiveTarget) {
    return {
      active: false,
      label: hostState === "connecting" ? "CONNECTING" : "RECONNECTING",
      tone: "busy",
    };
  }
  return { active: false, label: "OFFLINE", tone: "offline" };
}

export function ProjectsHubView({
  projects,
  activeProjectId,
  activeMachineId = null,
  currentUserId = null,
  currentUsername = null,
  deployMode,
  connectedOrigin = null,
  hostHealth = null,
  liveSessions = [],
  machineRunCountsById = {},
  machineFaultCountsById = {},
  dirtyMachineId = null,
  workspaces,
  activeWorkspace,
  locations,
  machines,
  onSelectWorkspace,
  onOpenWorkspaceSettings,
  onOpenCommunity,
  onOpenDeveloperProfile,
  onPublishMachine,
  onOpenNewMachineModal,
  onMoveMachineLocation,
  onRenameMachine,
  onDeleteMachine,
  onOpenProject,
  onCreateFromStarter,
  onDuplicateProject,
  onImportYaml,
  onExportYaml,
  onOpenReplay,
  onOpenDeployments,
}: {
  readonly projects: readonly StoredStudioProject[];
  readonly activeProjectId: string;
  readonly activeMachineId?: string | null;
  readonly currentUserId?: string | null;
  readonly currentUsername?: string | null;
  readonly deployMode: StudioDeployMode;
  readonly connectedOrigin?: string | null;
  readonly hostHealth?: HostConnectionHealth | null;
  readonly liveSessions?: readonly string[];
  readonly machineRunCountsById?: Readonly<Record<string, number>>;
  readonly machineFaultCountsById?: Readonly<Record<string, number>>;
  readonly dirtyMachineId?: string | null;
  readonly workspaces: readonly Workspace[];
  readonly activeWorkspace: Workspace;
  readonly locations: readonly LocationNode[];
  readonly machines: Readonly<Record<string, MachineFleetRecord>>;
  readonly onSelectWorkspace: (workspaceId: string) => void;
  readonly onOpenWorkspaceSettings: (tab?: "general" | "locations" | "members" | "workspaces") => void;
  readonly onOpenCommunity?: () => void;
  readonly onOpenDeveloperProfile?: (username: string) => void;
  readonly onPublishMachine?: (machineId: string) => void;
  readonly onOpenNewMachineModal: (defaultLocationId?: string) => void;
  readonly onMoveMachineLocation: (machineId: string, nextLocationId: string) => void;
  readonly onRenameMachine: (machineId: string, nextName: string) => void;
  readonly onDeleteMachine: (machineId: string) => void;
  readonly onOpenProject: (
    projectId: string,
    targetView?: "configurator" | "builder" | "kinematics" | "simulation" | "replay" | "monitor",
  ) => void;
  readonly onCreateFromStarter: (template: StarterTemplate) => void;
  readonly onDuplicateProject: (projectId: string) => void;
  readonly onImportYaml: (name: string, yamlText: string) => void;
  readonly onExportYaml: (project: StoredStudioProject) => void;
  readonly onOpenReplay: () => void;
  readonly onOpenDeployments: () => void;
}) {
  void onCreateFromStarter;
  void onImportYaml;
  void onOpenReplay;
  void onOpenDeployments;

  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>("all");
  const [selectedLocationId, setSelectedLocationId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [editingMachineId, setEditingMachineId] = useState<string | null>(null);
  const [editMachineName, setEditMachineName] = useState("");
  const [openMenuMachineId, setOpenMenuMachineId] = useState<string | null>(null);

  useEffect(() => {
    if (!openMenuMachineId) return;
    function handleWindowClick() {
      setOpenMenuMachineId(null);
    }
    window.addEventListener("click", handleWindowClick);
    return () => window.removeEventListener("click", handleWindowClick);
  }, [openMenuMachineId]);

  const projectById = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);

  const wsLocations = useMemo(() => {
    if (currentUserId && activeWorkspace.members.some((m) => m.userId === currentUserId)) {
      return getVisibleTeamsForUser(currentUserId, activeWorkspace, locations);
    }
    return locations.filter((loc) => loc.workspaceId === activeWorkspace.id && loc.parentId === null);
  }, [activeWorkspace, currentUserId, locations]);

  const workspaceEngineLabel = resolveHiyelxSimEngine(
    activeWorkspace.defaultPhysicsEngine,
  ).brandName;

  const workspaceMachines = useMemo(() => {
    const allowedList =
      currentUserId && activeWorkspace.members.some((m) => m.userId === currentUserId)
        ? getVisibleMachinesForUser(currentUserId, machines, activeWorkspace, locations)
        : Object.values(machines).filter((m) => m.workspaceId === activeWorkspace.id);
    return allowedList.map((machine) => ({
      machine,
      configDoc: projectById.get(machine.projectId) ?? null,
      runtimeStatus: getMachineRuntimeStatus(
        machine,
        activeProjectId,
        activeMachineId,
        liveSessions,
        connectedOrigin,
        hostHealth,
      ),
    }));
  }, [
    activeMachineId,
    activeProjectId,
    activeWorkspace,
    connectedOrigin,
    currentUserId,
    hostHealth,
    liveSessions,
    locations,
    machines,
    projectById,
  ]);

  const activeLocation = wsLocations.find((l) => l.id === selectedLocationId) ?? null;

  const scopedMachines = useMemo(
    () =>
      selectedLocationId
        ? workspaceMachines.filter((item) => item.machine.locationId === selectedLocationId)
        : workspaceMachines,
    [selectedLocationId, workspaceMachines],
  );

  const totalActiveInWorkspace = useMemo(
    () => workspaceMachines.filter((item) => item.runtimeStatus.active).length,
    [workspaceMachines],
  );

  const scopedActiveCount = useMemo(
    () => scopedMachines.filter((item) => item.runtimeStatus.active).length,
    [scopedMachines],
  );

  const scopedStandbyCount = scopedMachines.length - scopedActiveCount;

  const filteredMachines = useMemo(() => {
    const q = query.trim().toLowerCase();
    return scopedMachines.filter(({ machine, configDoc, runtimeStatus }) => {
      if (statusFilter === "active" && !runtimeStatus.active) return false;
      if (statusFilter === "standby" && runtimeStatus.active) return false;
      if (
        categoryFilter !== "all" &&
        configDoc &&
        classifyProjectCategory(configDoc.manifest.project.template) !== categoryFilter
      ) {
        return false;
      }
      if (!q) return true;
      const locName =
        wsLocations.find((l) => l.id === machine.locationId)?.name.toLowerCase() ?? "";
      return (
        machine.name.toLowerCase().includes(q) ||
        machine.slug.toLowerCase().includes(q) ||
        locName.includes(q) ||
        (configDoc?.manifest.project.name.toLowerCase().includes(q) ?? false)
      );
    });
  }, [categoryFilter, query, scopedMachines, statusFilter, wsLocations]);

  function getLocationStats(locationId: string): {
    readonly total: number;
    readonly active: number;
  } {
    let total = 0;
    let active = 0;
    for (const item of workspaceMachines) {
      if (item.machine.locationId === locationId) {
        total += 1;
        if (item.runtimeStatus.active) active += 1;
      }
    }
    return { total, active };
  }

  function handleSaveMachineRename(event: React.FormEvent, machineId: string) {
    event.preventDefault();
    const trimmed = editMachineName.trim();
    if (!trimmed) return;
    onRenameMachine(machineId, trimmed);
    setEditingMachineId(null);
  }

  const workspaceMonogram = activeWorkspace.name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0] ?? "")
    .join("")
    .toUpperCase();

  return (
    <section
      aria-label="HIYELX Studio Projects Hub"
      className="flex min-h-0 flex-1 overflow-hidden bg-[#f4f5f6] text-[#111317]"
    >
      {/* Left Navigation Rail: Workspace -> Teams -> Machines */}
      <aside
        aria-label="Workspace and Location Teams"
        className="hidden w-[260px] shrink-0 flex-col border-r border-[#e2e5e9] bg-white lg:flex"
      >
        {/* Workspace Switcher */}
        <div className="border-b border-[#eceef1] px-4 py-4">
          <span className="font-mono text-[10px] font-semibold tracking-[0.12em] text-slate-400 uppercase">
            Workspace
          </span>
          <div className="mt-2 flex items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#111317] font-mono text-[11px] font-bold text-white">
              {workspaceMonogram || <Building2 className="h-3.5 w-3.5" aria-hidden="true" />}
            </div>
            <div className="min-w-0 flex-1">
              <select
                aria-label="Active Workspace"
                value={activeWorkspace.id}
                onChange={(event) => {
                  setSelectedLocationId(null);
                  onSelectWorkspace(event.target.value);
                }}
                className="w-full truncate rounded-lg border border-[#d6dae0] bg-[#fafafa] px-2.5 py-1.5 text-xs font-semibold text-[#111317] outline-none transition hover:border-slate-400 focus:border-[#111317] focus:bg-white"
              >
                {workspaces.map((ws) => (
                  <option key={ws.id} value={ws.id}>
                    {ws.name}
                  </option>
                ))}
              </select>
              <p className="mt-1 truncate font-mono text-[10px] text-slate-400">
                {deployMode === "cloud"
                  ? `app.hiyelx.com/w/${activeWorkspace.slug}`
                  : `/${activeWorkspace.slug}`}
              </p>
            </div>
          </div>
        </div>

        {/* Teams List */}
        <div className="flex-1 overflow-y-auto px-3 py-4">
          <div className="flex items-center justify-between px-2 pb-2">
            <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-semibold tracking-[0.12em] text-slate-400 uppercase">
              <Users className="h-3 w-3 text-slate-400" aria-hidden="true" />
              Teams
            </span>
            <button
              type="button"
              onClick={() => onOpenWorkspaceSettings("locations")}
              className="font-mono text-[10px] font-medium text-slate-400 transition hover:text-[#111317]"
            >
              Manage
            </button>
          </div>

          <div className="space-y-1">
            <button
              type="button"
              onClick={() => setSelectedLocationId(null)}
              className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs font-medium transition ${
                selectedLocationId === null
                  ? "bg-[#111317] text-white"
                  : "text-slate-700 hover:bg-[#f4f5f6] hover:text-[#111317]"
              }`}
            >
              <span className="inline-flex items-center gap-2">
                <Layers className="h-3.5 w-3.5" aria-hidden="true" />
                All Machines
              </span>
              <span
                className={`inline-flex items-center gap-1.5 rounded px-1.5 py-0.5 font-mono text-[10px] ${
                  selectedLocationId === null
                    ? "bg-white/12 text-slate-200"
                    : "bg-[#f4f5f6] text-slate-600"
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    totalActiveInWorkspace > 0 ? "bg-emerald-400" : "bg-slate-400"
                  }`}
                />
                {totalActiveInWorkspace}/{workspaceMachines.length}
              </span>
            </button>

            {wsLocations.map((loc) => {
              const isSelected = selectedLocationId === loc.id;
              const { total, active } = getLocationStats(loc.id);
              const hasActive = active > 0;

              return (
                <button
                  key={loc.id}
                  type="button"
                  onClick={() => setSelectedLocationId(loc.id)}
                  aria-label={`${loc.name} — ${active} active of ${total} machines`}
                  className={`group flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left transition ${
                    isSelected
                      ? "border border-[#d6dae0] bg-[#f4f5f6] text-[#111317]"
                      : "border border-transparent text-slate-700 hover:bg-[#f4f5f6] hover:text-[#111317]"
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      title={hasActive ? `${active} active` : "No active machines"}
                      className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                        hasActive ? "bg-emerald-500" : "bg-slate-300"
                      }`}
                    />
                    <span
                      className={`truncate text-xs ${
                        isSelected ? "font-semibold text-[#111317]" : "font-medium"
                      }`}
                    >
                      {loc.name}
                    </span>
                  </div>

                  <span
                    className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] font-medium ${
                      hasActive
                        ? "bg-emerald-50 text-emerald-700"
                        : "bg-[#f4f5f6] text-slate-500"
                    }`}
                  >
                    {active}/{total}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Bottom Community, Profile & Workspace Settings */}
        <div className="mt-auto space-y-1 border-t border-[#eceef1] p-3">
          {onOpenCommunity && (
            <button
              type="button"
              onClick={onOpenCommunity}
              className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium text-slate-700 transition hover:bg-[#f4f5f6] hover:text-[#111317]"
            >
              <Compass className="h-3.5 w-3.5 text-[#2563eb]" aria-hidden="true" />
              Community Hub
            </button>
          )}
          {onOpenDeveloperProfile && currentUsername && (
            <button
              type="button"
              onClick={() => onOpenDeveloperProfile(currentUsername)}
              className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium text-slate-700 transition hover:bg-[#f4f5f6] hover:text-[#111317]"
            >
              <AtSign className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
              <span className="truncate font-mono text-[11px]">@{currentUsername}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => onOpenWorkspaceSettings("general")}
            className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium text-slate-700 transition hover:bg-[#f4f5f6] hover:text-[#111317]"
          >
            <Settings className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
            Workspace Settings
          </button>
          <div className="mt-2 flex items-center justify-between border-t border-[#eceef1] px-3 pt-2.5 font-mono text-[9.5px] tracking-wider text-slate-400 uppercase">
            <span>HIYELX RSI</span>
            <span>PULSE 50 · FORGE 500</span>
          </div>
        </div>
      </aside>

      {/* Main Fleet Console */}
      <div className="min-w-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-[1140px] flex-col gap-6 px-8 py-7">
          {/* Header Row */}
          <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#e2e5e9] pb-5">
            <div>
              <div className="flex items-center gap-1.5 font-mono text-[10.5px] tracking-wider text-slate-400 uppercase">
                <span>{activeWorkspace.slug}</span>
                <span>/</span>
                <span className="text-slate-600">
                  {activeLocation ? activeLocation.slug : "all-teams"}
                </span>
              </div>
              <h1 className="mt-1 text-2xl font-semibold tracking-tight text-[#111317]">
                {activeLocation ? activeLocation.name : activeWorkspace.name}
              </h1>
              <p className="mt-1 font-mono text-[11px] text-slate-500">
                {scopedMachines.length === 0
                  ? "0 machines provisioned · Ready for hardware commissioning"
                  : `${scopedMachines.length} machine${scopedMachines.length === 1 ? "" : "s"} provisioned · ${scopedActiveCount} active`}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {onOpenCommunity && (
                <button
                  type="button"
                  onClick={onOpenCommunity}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#d6dae0] bg-white px-3 py-2 text-xs font-medium text-slate-700 transition hover:border-[#111317] hover:text-[#111317]"
                >
                  <Compass className="h-3.5 w-3.5 text-[#2563eb]" aria-hidden="true" />
                  Explore Community
                </button>
              )}
              <button
                type="button"
                onClick={() => onOpenNewMachineModal(selectedLocationId ?? undefined)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#111317] px-4 py-2 text-xs font-semibold text-white transition hover:bg-slate-800"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                New Machine
              </button>
            </div>
          </div>

          {/* ZERO-MACHINE COMMISSIONING WORKBENCH (Fresh Workspace — single clear New Machine flow) */}
          {workspaceMachines.length === 0 ? (
            <div
              aria-label="Empty workspace machine commissioning"
              className="overflow-hidden rounded-xl border border-[#e2e5e9] bg-white"
            >
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#eceef1] bg-[#fafafa] px-6 py-4">
                <div className="flex items-center gap-3">
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#111317] text-white">
                    <Server className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <div>
                    <h2 className="text-sm font-semibold text-[#111317]">
                      Provision Your First Machine
                    </h2>
                    <p className="text-xs text-slate-500">
                      No machines are registered in{" "}
                      <span className="font-medium text-[#111317]">{activeWorkspace.name}</span>{" "}
                      yet. Click <strong className="text-[#111317]">New Machine</strong> above to
                      pick an official platform, import a Community robot, or upload{" "}
                      <span className="font-mono text-[#111317]">robot.yaml</span>.
                    </p>
                  </div>
                </div>
                {onOpenCommunity && (
                  <button
                    type="button"
                    onClick={onOpenCommunity}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#d6dae0] bg-white px-3.5 py-2 text-xs font-semibold text-[#111317] transition hover:border-[#111317]"
                  >
                    <Compass className="h-3.5 w-3.5 text-[#2563eb]" aria-hidden="true" />
                    Browse Community Hub
                  </button>
                )}
              </div>

              {/* 3-Stage Physical Commissioning Pipeline */}
              <div className="grid grid-cols-1 divide-y divide-[#eceef1] md:grid-cols-3 md:divide-x md:divide-y-0">
                <div className="p-6">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[10px] font-semibold tracking-[0.14em] text-slate-400">
                      01 · HOST PROVISIONING
                    </span>
                    <Server className="h-4 w-4 text-slate-400" aria-hidden="true" />
                  </div>
                  <h3 className="mt-2.5 text-[13px] font-semibold text-[#111317]">
                    Assign Team &amp; Compute Unit
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-slate-500">
                    Register a machine under a Team boundary running on your Local Runtime
                    (127.0.0.1). Edge Hardware unlocks post Pre-Seed.
                  </p>
                </div>

                <div className="p-6">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[10px] font-semibold tracking-[0.14em] text-slate-400">
                      02 · ROBOT PLATFORM BINDING
                    </span>
                    <Cpu className="h-4 w-4 text-slate-400" aria-hidden="true" />
                  </div>
                  <h3 className="mt-2.5 text-[13px] font-semibold text-[#111317]">
                    Import a HIYELX Robot
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-slate-500">
                    Inside Configure, bind one of the 5 engineered HIYELX Robot Platforms — or
                    import a custom URDF — with full kinematic chain, mounts, and{" "}
                    <span className="font-mono text-[#111317]">robot.yaml</span>.
                  </p>
                </div>

                <div className="p-6">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[10px] font-semibold tracking-[0.14em] text-slate-400">
                      03 · VERIFY &amp; DRIVE
                    </span>
                    <Terminal className="h-4 w-4 text-slate-400" aria-hidden="true" />
                  </div>
                  <h3 className="mt-2.5 text-[13px] font-semibold text-[#111317]">
                    Simulate &amp; Connect SDK
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-slate-500">
                    Verify 50 Hz trajectories in 3D Motion &amp; HIYELX Forge (500 Hz), then drive
                    the exact same machine live from Python via{" "}
                    <span className="font-mono text-[#111317]">hiyelx.Machine</span>.
                  </p>
                </div>
              </div>
            </div>
          ) : (
            <>
              {/* Unified Single-Row Search & Filter Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#e2e5e9] bg-white px-3.5 py-2">
                <div className="relative min-w-[220px] flex-1">
                  <Search
                    className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    aria-label="Search machines"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder="Filter by machine name, host, or team..."
                    className="w-full bg-transparent py-1.5 pr-3 pl-8 text-xs text-[#111317] placeholder:text-slate-400 outline-none"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div
                    className="inline-flex items-center gap-0.5 rounded-lg bg-[#f4f5f6] p-0.5"
                    role="group"
                    aria-label="Filter machines by status"
                  >
                    <button
                      type="button"
                      aria-pressed={statusFilter === "all"}
                      onClick={() => setStatusFilter("all")}
                      className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                        statusFilter === "all"
                          ? "bg-white text-[#111317] shadow-2xs"
                          : "text-slate-500 hover:text-[#111317]"
                      }`}
                    >
                      All ({scopedMachines.length})
                    </button>
                    <button
                      type="button"
                      aria-pressed={statusFilter === "active"}
                      onClick={() => setStatusFilter("active")}
                      className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition ${
                        statusFilter === "active"
                          ? "bg-white text-emerald-700 shadow-2xs"
                          : "text-slate-500 hover:text-[#111317]"
                      }`}
                    >
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                      Active ({scopedActiveCount})
                    </button>
                    <button
                      type="button"
                      aria-pressed={statusFilter === "standby"}
                      onClick={() => setStatusFilter("standby")}
                      className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                        statusFilter === "standby"
                          ? "bg-white text-[#111317] shadow-2xs"
                          : "text-slate-500 hover:text-[#111317]"
                      }`}
                    >
                      Offline ({scopedStandbyCount})
                    </button>
                  </div>

                  <div className="h-4 w-px bg-[#e2e5e9]" aria-hidden="true" />

                  <div
                    className="inline-flex items-center gap-0.5"
                    role="group"
                    aria-label="Filter machines by type"
                  >
                    {(
                      [
                        { id: "all" as const, label: "All Types" },
                        { id: "arm" as const, label: "Manipulators" },
                        { id: "mobile" as const, label: "Mobile" },
                      ] as const
                    ).map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        aria-pressed={categoryFilter === item.id}
                        onClick={() => setCategoryFilter(item.id)}
                        className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                          categoryFilter === item.id
                            ? "bg-[#111317] text-white"
                            : "text-slate-500 hover:bg-[#f4f5f6] hover:text-[#111317]"
                        }`}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Industrial Hardware Machine Plates */}
              {filteredMachines.length === 0 ? (
                <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-[#cbd0d8] bg-white py-14 text-center">
                  <p className="text-sm font-semibold text-[#111317]">No matching machines</p>
                  <p className="max-w-sm text-xs text-slate-500">
                    Clear your filter or provision a new machine in this team.
                  </p>
                  <button
                    type="button"
                    onClick={() => onOpenNewMachineModal(selectedLocationId ?? undefined)}
                    className="mt-1 inline-flex items-center gap-1.5 rounded-lg bg-[#111317] px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    New Machine
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  {filteredMachines.map(({ machine, configDoc, runtimeStatus }) => {
                    const summary = configDoc ? extractProjectSummary(configDoc) : null;
                    const isCurrent = machine.projectId === activeProjectId;
                    const isRenaming = editingMachineId === machine.id;
                    const isMenuOpen = openMenuMachineId === machine.id;
                    const mainPart =
                      machine.parts.find((p) => p.role === "main") ?? machine.parts[0];
                    const hostLabel = mainPart?.host ?? `${machine.slug}.local`;
                    const computeLabel =
                      COMPUTE_LABELS[normalizeComputeTarget(machine.computeTarget)];
                    const isBound = Boolean(summary && summary.componentCount > 0);
                    const runCount = machineRunCountsById[machine.id] ?? 0;
                    const faultCount = machineFaultCountsById[machine.id] ?? 0;
                    const hasUnsavedDraft = dirtyMachineId === machine.id;

                    function openThisMachine() {
                      if (isRenaming) return;
                      onOpenProject(machine.projectId, "configurator");
                    }

                    return (
                      <article
                        key={machine.id}
                        role="button"
                        tabIndex={0}
                        aria-label={machine.name}
                        onClick={openThisMachine}
                        onKeyDown={(event) => {
                          if (event.target !== event.currentTarget) return;
                          if (event.key === "Enter" || event.key === " ") {
                            event.preventDefault();
                            openThisMachine();
                          }
                        }}
                        className={`group flex cursor-pointer flex-col rounded-xl border bg-white text-left transition hover:border-[#111317] focus-visible:ring-2 focus-visible:ring-[#111317] focus-visible:outline-none ${
                          isCurrent ? "border-slate-400" : "border-[#e2e5e9]"
                        }`}
                      >
                        {/* Top Hardware Telemetry Strip */}
                        <div className="flex items-center justify-between gap-2 rounded-t-xl border-b border-[#eceef1] bg-[#fafafa] px-4 py-2 font-mono text-[10px]">
                          <div className="flex items-center gap-2">
                            <span
                              className={`h-2 w-2 rounded-full ${
                                runtimeStatus.tone === "online"
                                  ? "bg-emerald-500"
                                  : runtimeStatus.tone === "busy"
                                    ? "bg-amber-500"
                                    : "bg-rose-500"
                              }`}
                            />
                            <span className="font-semibold tracking-wider text-slate-700">
                              {runtimeStatus.label}
                            </span>
                            {summary?.valid === false && (
                              <span className="inline-flex items-center gap-1 rounded bg-rose-50 px-1.5 py-0.5 font-semibold text-rose-700">
                                <AlertCircle className="h-2.5 w-2.5" aria-hidden="true" />
                                CONFIG ERROR
                              </span>
                            )}
                            {hasUnsavedDraft && (
                              <span className="inline-flex items-center rounded bg-amber-50 px-1.5 py-0.5 font-semibold text-amber-800 ring-1 ring-amber-200">
                                DRAFT
                              </span>
                            )}
                          </div>
                          <span className="rounded bg-[#eef0f3] px-1.5 py-0.5 font-semibold tracking-wider text-slate-600">
                            {computeLabel}
                          </span>
                        </div>

                        {/* Machine Identity & Robot Binding Plate */}
                        <div className="px-4 py-4">
                          {isRenaming ? (
                            <form
                              onClick={(event) => event.stopPropagation()}
                              onSubmit={(event) => handleSaveMachineRename(event, machine.id)}
                              className="flex items-center gap-1.5"
                            >
                              <input
                                type="text"
                                aria-label={`Rename ${machine.name}`}
                                value={editMachineName}
                                onChange={(event) => setEditMachineName(event.target.value)}
                                className="min-w-0 flex-1 rounded-lg border border-[#111317] bg-white px-2.5 py-1 text-xs font-semibold text-[#111317] outline-none"
                              />
                              <button
                                type="submit"
                                aria-label="Confirm machine rename"
                                className="rounded-lg bg-[#111317] p-1.5 text-white"
                              >
                                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                aria-label="Cancel machine rename"
                                onClick={() => setEditingMachineId(null)}
                                className="rounded-lg border border-[#d6dae0] bg-white p-1.5 text-slate-500"
                              >
                                <X className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            </form>
                          ) : (
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <h2 className="truncate text-[15px] font-semibold tracking-tight text-[#111317]">
                                  {machine.name}
                                </h2>
                                <p className="mt-0.5 font-mono text-[11px] text-slate-500">
                                  {isBound && summary
                                    ? `${summary.templateLabel} · ${summary.componentCount} resources${
                                        summary.frameCount > 0
                                          ? ` · ${summary.frameCount} frames`
                                          : ""
                                      }`
                                    : "No robot bound · Open Configure to import platform"}
                                </p>
                                {(machine.forkedFromRef || machine.publishedCommunityRef) && (
                                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5 font-mono text-[9.5px]">
                                    {machine.publishedCommunityRef && (
                                      <span className="inline-flex items-center gap-1 rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-emerald-700">
                                        <Globe className="h-2.5 w-2.5" aria-hidden="true" />
                                        Public · {machine.publishedCommunityRef}
                                      </span>
                                    )}
                                    {machine.forkedFromRef && (
                                      <span className="inline-flex items-center gap-1 rounded border border-blue-200 bg-blue-50 px-1.5 py-0.5 text-blue-700">
                                        <GitFork className="h-2.5 w-2.5" aria-hidden="true" />
                                        Forked · {machine.forkedFromRef}
                                      </span>
                                    )}
                                  </div>
                                )}
                              </div>
                              <ArrowUpRight
                                className="mt-0.5 h-4 w-4 shrink-0 text-slate-300 transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[#111317]"
                                aria-hidden="true"
                              />
                            </div>
                          )}

                          {/* 3-Cell Technical Datasheet Grid */}
                          <div className="mt-4 grid grid-cols-3 divide-x divide-[#eceef1] rounded-lg border border-[#eceef1] bg-[#fafafa] font-mono">
                            <div className="px-2.5 py-2">
                              <p className="text-[9px] tracking-wider text-slate-400 uppercase">
                                Host
                              </p>
                              <p className="mt-0.5 truncate text-[10.5px] font-medium text-[#111317]">
                                {hostLabel}
                              </p>
                            </div>
                            <div className="px-2.5 py-2">
                              <p className="text-[9px] tracking-wider text-slate-400 uppercase">
                                Engine
                              </p>
                              <p className="mt-0.5 truncate text-[10.5px] font-medium text-[#111317]">
                                {workspaceEngineLabel}
                              </p>
                            </div>
                            <div className="px-2.5 py-2">
                              <p className="text-[9px] tracking-wider text-slate-400 uppercase">
                                Updated
                              </p>
                              <p className="mt-0.5 truncate text-[10.5px] font-medium text-[#111317]">
                                {configDoc ? formatRelativeTime(configDoc.updatedAt) : "just now"}
                              </p>
                            </div>
                          </div>
                        </div>

                        {/* Footer: Team Assignment + Single ⋯ Action Menu */}
                        <div
                          onClick={(event) => event.stopPropagation()}
                          className="flex items-center justify-between gap-2 border-t border-[#eceef1] px-4 py-2.5"
                        >
                          <div className="flex min-w-0 items-center gap-1.5 rounded-md border border-[#e2e5e9] bg-[#fafafa] px-2 py-1 text-[11px] text-slate-600">
                            <Users className="h-3 w-3 shrink-0 text-slate-400" aria-hidden="true" />
                            <select
                              aria-label={`Location for ${machine.name}`}
                              value={machine.locationId}
                              onChange={(event) =>
                                onMoveMachineLocation(machine.id, event.target.value)
                              }
                              className="max-w-[180px] truncate bg-transparent text-[11px] font-medium text-[#111317] outline-none"
                            >
                              {wsLocations.map((loc) => (
                                <option key={loc.id} value={loc.id}>
                                  {loc.name}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div className="flex items-center gap-1.5">
                            {runCount > 0 && (
                              <button
                                type="button"
                                aria-label={`Open ${machine.name} recorded runs (${runCount})`}
                                onClick={(event) => {
                                  event.stopPropagation();
                                  onOpenProject(machine.projectId, "replay");
                                }}
                                className="inline-flex items-center gap-1 rounded-md border border-[#e2e5e9] bg-[#fafafa] px-2 py-1 font-mono text-[10px] font-medium text-slate-700 transition hover:border-[#111317] hover:bg-white hover:text-[#111317]"
                              >
                                <History className="h-3 w-3 text-slate-400" aria-hidden="true" />
                                {runCount} {runCount === 1 ? "run" : "runs"}
                              </button>
                            )}
                            {faultCount > 0 && (
                              <button
                                type="button"
                                aria-label={`Open ${machine.name} faults (${faultCount})`}
                                onClick={(event) => {
                                  event.stopPropagation();
                                  onOpenProject(machine.projectId, "monitor");
                                }}
                                className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2 py-1 font-mono text-[10px] font-semibold text-rose-700 transition hover:border-rose-400 hover:bg-rose-100"
                              >
                                <Activity className="h-3 w-3" aria-hidden="true" />
                                {faultCount} {faultCount === 1 ? "fault" : "faults"}
                              </button>
                            )}
                            <div className="relative">
                            <button
                              type="button"
                              aria-label={`Actions for ${machine.name}`}
                              aria-haspopup="menu"
                              aria-expanded={isMenuOpen}
                              onClick={(event) => {
                                event.stopPropagation();
                                setOpenMenuMachineId((prev) =>
                                  prev === machine.id ? null : machine.id,
                                );
                              }}
                              className="rounded-md p-1.5 text-slate-400 transition hover:bg-[#f4f5f6] hover:text-[#111317]"
                            >
                              <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                            </button>

                            {isMenuOpen && (
                              <div
                                role="menu"
                                aria-label={`Machine actions for ${machine.name}`}
                                onClick={(event) => event.stopPropagation()}
                                className="absolute right-0 bottom-9 z-30 w-44 rounded-lg border border-[#d6dae0] bg-white p-1 shadow-lg"
                              >
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    setOpenMenuMachineId(null);
                                    setEditingMachineId(machine.id);
                                    setEditMachineName(machine.name);
                                  }}
                                  className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs font-medium text-slate-700 transition hover:bg-[#f4f5f6]"
                                >
                                  <Pencil className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                                  Rename
                                </button>
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    setOpenMenuMachineId(null);
                                    onDuplicateProject(machine.projectId);
                                  }}
                                  className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs font-medium text-slate-700 transition hover:bg-[#f4f5f6]"
                                >
                                  <Copy className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                                  Duplicate
                                </button>
                                {onPublishMachine && (
                                  <button
                                    type="button"
                                    role="menuitem"
                                    onClick={() => {
                                      setOpenMenuMachineId(null);
                                      onPublishMachine(machine.id);
                                    }}
                                    className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs font-medium text-[#2563eb] transition hover:bg-blue-50"
                                  >
                                    <Globe className="h-3.5 w-3.5" aria-hidden="true" />
                                    {machine.publishedCommunityRef
                                      ? "Update Community Release"
                                      : "Publish to Community"}
                                  </button>
                                )}
                                {configDoc && (
                                  <button
                                    type="button"
                                    role="menuitem"
                                    onClick={() => {
                                      setOpenMenuMachineId(null);
                                      onExportYaml(configDoc);
                                    }}
                                    className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs font-medium text-slate-700 transition hover:bg-[#f4f5f6]"
                                  >
                                    <Download
                                      className="h-3.5 w-3.5 text-slate-400"
                                      aria-hidden="true"
                                    />
                                    Export robot.yaml
                                  </button>
                                )}
                                <div className="my-1 border-t border-[#eceef1]" />
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    setOpenMenuMachineId(null);
                                    onDeleteMachine(machine.id);
                                  }}
                                  className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs font-medium text-rose-600 transition hover:bg-rose-50"
                                >
                                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                  Delete machine
                                </button>
                              </div>
                            )}
                          </div>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </section>
  );
}
