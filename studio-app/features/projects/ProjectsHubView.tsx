import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertCircle,
  ArrowUpRight,
  AtSign,
  Building2,
  Check,
  Cloud,
  CloudOff,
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
  RefreshCw,
  Search,
  Server,
  Settings,
  Terminal,
  Trash2,
  Users,
  X,
} from "lucide-react";
import type { StarterTemplate } from "@hiyelx/project-engine";
import { studioButtonClass, StudioModalShell } from "@hiyelx/ui";
import {
  normalizeComputeTarget,
  type LocationNode,
  type MachineArchetype,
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
import type { CloudSyncStatus } from "../workspace/cloudControlPlaneSync.ts";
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

const ARCHETYPE_OPTIONS: readonly {
  readonly id: MachineArchetype;
  readonly label: string;
}[] = [
  { id: "manipulator", label: "Manipulator / Robot Arm" },
  { id: "mobile", label: "Mobile Robot (AMR / Rover)" },
  { id: "gimbal", label: "Gimbal / Pan-Tilt" },
  { id: "custom", label: "Custom / Blank Robot" },
];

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
  cloudSyncStatus = null,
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
  onEditMachine,
  onRenameMachine,
  onDeleteMachine,
  onRetryCloudSync,
  onReconnectCloudSync,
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
  readonly cloudSyncStatus?: CloudSyncStatus | null;
  readonly workspaces: readonly Workspace[];
  readonly activeWorkspace: Workspace;
  readonly locations?: readonly LocationNode[];
  readonly machines: Readonly<Record<string, MachineFleetRecord>>;
  readonly onSelectWorkspace: (workspaceId: string) => void;
  readonly onOpenWorkspaceSettings: (tab?: "general" | "members" | "workspaces") => void;
  readonly onOpenCommunity?: () => void;
  readonly onOpenDeveloperProfile?: (username: string) => void;
  readonly onPublishMachine?: (machineId: string) => void;
  readonly onOpenNewMachineModal: (defaultLocationId?: string) => void;
  readonly onMoveMachineLocation?: (machineId: string, nextLocationId: string) => void;
  readonly onEditMachine?: (
    machineId: string,
    patch: { readonly name: string; readonly archetype?: MachineArchetype; readonly host?: string },
  ) => void;
  readonly onRenameMachine: (machineId: string, nextName: string) => void;
  readonly onDeleteMachine: (machineId: string) => void;
  readonly onRetryCloudSync?: () => void;
  readonly onReconnectCloudSync?: () => void;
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
  void locations;
  void onMoveMachineLocation;
  void onCreateFromStarter;
  void onImportYaml;
  void onOpenReplay;
  void onOpenDeployments;

  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>("all");
  const [query, setQuery] = useState("");
  const [renamingMachineId, setRenamingMachineId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [editModalMachineId, setEditModalMachineId] = useState<string | null>(null);
  const [editNameDraft, setEditNameDraft] = useState("");
  const [editArchetypeDraft, setEditArchetypeDraft] = useState<MachineArchetype>("custom");
  const [editHostDraft, setEditHostDraft] = useState("127.0.0.1");
  const [confirmDeleteMachineId, setConfirmDeleteMachineId] = useState<string | null>(null);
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

  const simEngineInfo = resolveHiyelxSimEngine(activeWorkspace.defaultPhysicsEngine);
  const workspaceEngineLabel = simEngineInfo.brandName;

  const workspaceMachines = useMemo(() => {
    const isWorkspaceMember =
      !currentUserId ||
      activeWorkspace.members.length === 0 ||
      activeWorkspace.members.some((m) => m.userId === currentUserId);
    const allowedList = isWorkspaceMember
      ? Object.values(machines).filter((m) => m.workspaceId === activeWorkspace.id)
      : [];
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
    machines,
    projectById,
  ]);

  const totalActiveInWorkspace = useMemo(
    () => workspaceMachines.filter((item) => item.runtimeStatus.active).length,
    [workspaceMachines],
  );
  const totalStandbyInWorkspace = workspaceMachines.length - totalActiveInWorkspace;

  const filteredMachines = useMemo(() => {
    const q = query.trim().toLowerCase();
    return workspaceMachines.filter(({ machine, configDoc, runtimeStatus }) => {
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
      const mainPart = machine.parts.find((p) => p.role === "main") ?? machine.parts[0];
      const hostLabel = mainPart?.host.toLowerCase() ?? "";
      return (
        machine.name.toLowerCase().includes(q) ||
        machine.slug.toLowerCase().includes(q) ||
        hostLabel.includes(q) ||
        (configDoc?.manifest.project.name.toLowerCase().includes(q) ?? false)
      );
    });
  }, [categoryFilter, query, statusFilter, workspaceMachines]);

  const editModalMachine = editModalMachineId ? (machines[editModalMachineId] ?? null) : null;

  function openEditModal(machine: MachineFleetRecord) {
    const mainPart = machine.parts.find((p) => p.role === "main") ?? machine.parts[0];
    setEditModalMachineId(machine.id);
    setEditNameDraft(machine.name);
    setEditArchetypeDraft(machine.archetype);
    setEditHostDraft(mainPart?.host ?? "127.0.0.1");
    setOpenMenuMachineId(null);
    setConfirmDeleteMachineId(null);
  }

  function handleSaveMachineEditModal(event: React.FormEvent) {
    event.preventDefault();
    if (!editModalMachine) return;
    const trimmed = editNameDraft.trim();
    if (!trimmed) return;
    if (onEditMachine) {
      onEditMachine(editModalMachine.id, {
        name: trimmed,
        archetype: editArchetypeDraft,
        ...(editHostDraft.trim() ? { host: editHostDraft.trim() } : {}),
      });
    } else {
      onRenameMachine(editModalMachine.id, trimmed);
    }
    setEditModalMachineId(null);
  }

  function handleSaveMachineRename(event: React.FormEvent, machineId: string) {
    event.preventDefault();
    const trimmed = renameDraft.trim();
    if (!trimmed) return;
    onRenameMachine(machineId, trimmed);
    setRenamingMachineId(null);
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
      {/* Left Navigation Rail: Workspace -> Machines & Members */}
      <aside
        aria-label="Workspace Navigation"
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

        {/* Workspace Overview: Machines & Workspace Members */}
        <div className="flex-1 space-y-4 overflow-y-auto px-3 py-4">
          <div className="space-y-1">
            <span className="block px-2 pb-1 font-mono text-[10px] font-semibold tracking-[0.12em] text-slate-400 uppercase">
              Fleet
            </span>
            <button
              type="button"
              onClick={() => {
                setStatusFilter("all");
                setCategoryFilter("all");
                setQuery("");
              }}
              className="flex w-full items-center justify-between rounded-lg bg-[#111317] px-2.5 py-2 text-left text-xs font-medium text-white transition"
            >
              <span className="inline-flex items-center gap-2">
                <Layers className="h-3.5 w-3.5" aria-hidden="true" />
                All Machines
              </span>
              <span className="inline-flex items-center gap-1.5 rounded bg-white/12 px-1.5 py-0.5 font-mono text-[10px] text-slate-200">
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    totalActiveInWorkspace > 0 ? "bg-emerald-400" : "bg-slate-400"
                  }`}
                />
                {totalActiveInWorkspace}/{workspaceMachines.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => onOpenWorkspaceSettings("members")}
              className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs font-medium text-slate-700 transition hover:bg-[#f4f5f6] hover:text-[#111317]"
            >
              <span className="inline-flex items-center gap-2">
                <Users className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                Workspace Members
              </span>
              <span className="rounded bg-[#f4f5f6] px-1.5 py-0.5 font-mono text-[10px] text-slate-600">
                {activeWorkspace.members.length}
              </span>
            </button>
          </div>

          <div className="rounded-lg border border-[#eceef1] bg-[#fafafa] px-3 py-2.5">
            <p className="font-mono text-[9.5px] font-semibold tracking-wider text-slate-400 uppercase">
              Workspace Engine
            </p>
            <p className="mt-1 font-mono text-[11px] font-semibold text-[#111317]">
              {simEngineInfo.brandName} · {simEngineInfo.id === "forge" ? "500 Hz" : "50 Hz"}
            </p>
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
              <div className="flex flex-wrap items-center gap-2 font-mono text-[10.5px] tracking-wider text-slate-400 uppercase">
                <span>{activeWorkspace.slug}</span>
                <span>/</span>
                <span className="text-slate-600">machines</span>
                {cloudSyncStatus?.state === "synced" && (
                  <span
                    aria-label="Supabase sync status"
                    className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[9.5px] font-semibold tracking-normal text-emerald-700 normal-case"
                  >
                    <Cloud className="h-3 w-3" aria-hidden="true" />
                    Supabase Synced
                  </span>
                )}
              </div>
              <h1 className="mt-1 text-2xl font-semibold tracking-tight text-[#111317]">
                {activeWorkspace.name}
              </h1>
              <p className="mt-1 font-mono text-[11px] text-slate-500">
                {workspaceMachines.length === 0
                  ? "0 machines provisioned · Ready for hardware commissioning"
                  : `${workspaceMachines.length} machine${workspaceMachines.length === 1 ? "" : "s"} provisioned · ${totalActiveInWorkspace} active`}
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
                onClick={() => onOpenNewMachineModal()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#111317] px-4 py-2 text-xs font-semibold text-white transition hover:bg-slate-800"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                New Machine
              </button>
            </div>
          </div>

          {/* Cloud Control Plane Sync Banner (transparent error/auth status — never silent!) */}
          {cloudSyncStatus &&
            (cloudSyncStatus.state === "error" ||
              cloudSyncStatus.state === "needs_auth" ||
              cloudSyncStatus.state === "syncing") && (
              <div
                role={cloudSyncStatus.state === "error" ? "alert" : "status"}
                aria-label="Supabase cloud sync banner"
                className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs ${
                  cloudSyncStatus.state === "error"
                    ? "border-rose-200 bg-rose-50 text-rose-900"
                    : cloudSyncStatus.state === "needs_auth"
                      ? "border-amber-200 bg-amber-50 text-amber-950"
                      : "border-blue-200 bg-blue-50 text-blue-900"
                }`}
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  {cloudSyncStatus.state === "syncing" ? (
                    <RefreshCw className="h-4 w-4 shrink-0 animate-spin text-blue-600" aria-hidden="true" />
                  ) : (
                    <CloudOff
                      className={`h-4 w-4 shrink-0 ${
                        cloudSyncStatus.state === "error" ? "text-rose-600" : "text-amber-600"
                      }`}
                      aria-hidden="true"
                    />
                  )}
                  <span className="min-w-0 break-words font-medium">
                    {cloudSyncStatus.message}
                  </span>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {cloudSyncStatus.state === "needs_auth" && onReconnectCloudSync && (
                    <button
                      type="button"
                      onClick={onReconnectCloudSync}
                      className="rounded-lg bg-[#111317] px-3 py-1.5 text-[11px] font-semibold text-white transition hover:bg-slate-800"
                    >
                      Sign In &amp; Sync to Supabase
                    </button>
                  )}
                  {cloudSyncStatus.state === "error" && onRetryCloudSync && (
                    <button
                      type="button"
                      onClick={onRetryCloudSync}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-[11px] font-semibold text-rose-700 transition hover:bg-rose-600 hover:text-white"
                    >
                      <RefreshCw className="h-3 w-3" aria-hidden="true" />
                      Retry Sync
                    </button>
                  )}
                </div>
              </div>
            )}

          {/* ZERO-MACHINE COMMISSIONING WORKBENCH */}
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
                    Assign Workspace &amp; Compute Unit
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-slate-500">
                    Register a machine inside your Workspace running on your Local Runtime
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
                    placeholder="Filter by machine name or host..."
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
                      All ({workspaceMachines.length})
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
                      Active ({totalActiveInWorkspace})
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
                      Offline ({totalStandbyInWorkspace})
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
                    Clear your filter or provision a new machine in this workspace.
                  </p>
                  <button
                    type="button"
                    onClick={() => onOpenNewMachineModal()}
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
                    const isRenaming = renamingMachineId === machine.id;
                    const isConfirmingDelete = confirmDeleteMachineId === machine.id;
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
                      if (isRenaming || isConfirmingDelete) return;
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
                                value={renameDraft}
                                onChange={(event) => setRenameDraft(event.target.value)}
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
                                onClick={() => setRenamingMachineId(null)}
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

                        {/* Footer: Direct Edit & Delete Controls + Telemetry Badges + ⋯ Menu */}
                        <div
                          onClick={(event) => event.stopPropagation()}
                          className="flex flex-wrap items-center justify-between gap-2 border-t border-[#eceef1] px-4 py-2.5"
                        >
                          <div className="flex items-center gap-1.5">
                            {isConfirmingDelete ? (
                              <>
                                <button
                                  type="button"
                                  aria-label={`Confirm delete ${machine.name}`}
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    setConfirmDeleteMachineId(null);
                                    onDeleteMachine(machine.id);
                                  }}
                                  className="inline-flex items-center gap-1 rounded-md bg-rose-600 px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-rose-700"
                                >
                                  <Trash2 className="h-3 w-3" aria-hidden="true" />
                                  Confirm Delete
                                </button>
                                <button
                                  type="button"
                                  aria-label={`Cancel delete ${machine.name}`}
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    setConfirmDeleteMachineId(null);
                                  }}
                                  className="rounded-md border border-[#d6dae0] bg-white px-2 py-1 text-[11px] font-medium text-slate-600 transition hover:bg-[#f4f5f6]"
                                >
                                  Cancel
                                </button>
                              </>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  aria-label={`Edit ${machine.name}`}
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    openEditModal(machine);
                                  }}
                                  className="inline-flex items-center gap-1 rounded-md border border-[#e2e5e9] bg-[#fafafa] px-2.5 py-1 text-[11px] font-medium text-slate-700 transition hover:border-[#111317] hover:bg-white hover:text-[#111317]"
                                >
                                  <Pencil className="h-3 w-3 text-slate-400" aria-hidden="true" />
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  aria-label={`Delete ${machine.name}`}
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    setOpenMenuMachineId(null);
                                    setConfirmDeleteMachineId(machine.id);
                                  }}
                                  className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-white px-2.5 py-1 text-[11px] font-medium text-rose-600 transition hover:border-rose-500 hover:bg-rose-600 hover:text-white"
                                >
                                  <Trash2 className="h-3 w-3" aria-hidden="true" />
                                  Delete
                                </button>
                              </>
                            )}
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
                                  setConfirmDeleteMachineId(null);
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
                                    onClick={() => openEditModal(machine)}
                                    className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs font-medium text-slate-700 transition hover:bg-[#f4f5f6]"
                                  >
                                    <Settings className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                                    Edit machine
                                  </button>
                                  <button
                                    type="button"
                                    role="menuitem"
                                    onClick={() => {
                                      setOpenMenuMachineId(null);
                                      setRenamingMachineId(machine.id);
                                      setRenameDraft(machine.name);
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

      {/* Edit Machine Modal */}
      {editModalMachine && (
        <StudioModalShell
          open={true}
          ariaLabel="Edit Machine"
          title={`Edit ${editModalMachine.name}`}
          subtitle="Update machine identity, robot category, and local host address."
          icon={<Pencil className="h-4 w-4" aria-hidden="true" />}
          closeLabel="Close edit machine modal"
          maxWidthClass="max-w-md"
          onClose={() => setEditModalMachineId(null)}
        >
          <form onSubmit={handleSaveMachineEditModal} className="space-y-4 p-6">
            <div>
              <label
                htmlFor="edit-machine-name"
                className="block text-[11px] font-semibold text-slate-700"
              >
                Machine Name
              </label>
              <input
                id="edit-machine-name"
                type="text"
                required
                autoFocus
                value={editNameDraft}
                onChange={(event) => setEditNameDraft(event.target.value)}
                className="mt-1.5 w-full rounded-lg border border-[#d6dae0] bg-[#fafafa] px-3 py-2 text-xs text-[#111317] outline-none focus:border-[#111317] focus:bg-white"
              />
            </div>

            <div>
              <label
                htmlFor="edit-machine-archetype"
                className="block text-[11px] font-semibold text-slate-700"
              >
                Robot Type
              </label>
              <select
                id="edit-machine-archetype"
                value={editArchetypeDraft}
                onChange={(event) => setEditArchetypeDraft(event.target.value as MachineArchetype)}
                className="mt-1.5 w-full rounded-lg border border-[#d6dae0] bg-[#fafafa] px-3 py-2 text-xs text-[#111317] outline-none focus:border-[#111317] focus:bg-white"
              >
                {ARCHETYPE_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="edit-machine-host"
                className="block text-[11px] font-semibold text-slate-700"
              >
                Host Address
              </label>
              <input
                id="edit-machine-host"
                type="text"
                value={editHostDraft}
                onChange={(event) => setEditHostDraft(event.target.value)}
                placeholder="127.0.0.1"
                className="mt-1.5 w-full rounded-lg border border-[#d6dae0] bg-[#fafafa] px-3 py-2 font-mono text-xs text-[#111317] outline-none focus:border-[#111317] focus:bg-white"
              />
            </div>

            <div className="flex items-center justify-between gap-2 border-t border-[#eceef1] pt-4">
              <button
                type="button"
                onClick={() => {
                  const targetId = editModalMachine.id;
                  setEditModalMachineId(null);
                  onDeleteMachine(targetId);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-white px-3 py-1.5 text-xs font-semibold text-rose-600 transition hover:bg-rose-600 hover:text-white"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                Delete Machine
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setEditModalMachineId(null)}
                  className={studioButtonClass("secondary", "sm")}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className={studioButtonClass("primary", "sm", "font-semibold")}
                >
                  Save Changes
                </button>
              </div>
            </div>
          </form>
        </StudioModalShell>
      )}
    </section>
  );
}
