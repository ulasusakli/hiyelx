import { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertCircle,
  ArrowUpRight,
  Building2,
  Check,
  Copy,
  Download,
  Layers,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Settings,
  Trash2,
  Upload,
  Users,
  X,
} from "lucide-react";
import type { StarterTemplate } from "@hiyelx/project-engine";
import type {
  LocationNode,
  MachineFleetRecord,
  StudioDeployMode,
  Workspace,
} from "@hiyelx/workspace-engine";
import {
  classifyProjectCategory,
  extractProjectSummary,
  formatRelativeTime,
  type ProjectCategory,
  type StoredStudioProject,
} from "./projectLibrary.ts";

type CategoryFilter = "all" | ProjectCategory;
type StatusFilter = "all" | "active" | "standby";

function getMachineRuntimeStatus(
  machine: MachineFleetRecord,
  liveSessions: readonly string[],
): { readonly active: boolean; readonly label: string; readonly tone: "online" | "sim" | "standby" } {
  const matchedLive = liveSessions.some(
    (s) => s === machine.slug || s === machine.projectId || s === machine.id,
  );
  if (matchedLive) {
    return { active: true, label: "Live · 127.0.0.1", tone: "online" };
  }
  const main = machine.parts.find((p) => p.role === "main") ?? machine.parts[0];
  if (main?.status === "online") {
    return { active: true, label: "Online", tone: "online" };
  }
  if (main?.status === "simulated") {
    return { active: true, label: "Active · Sim", tone: "sim" };
  }
  return { active: false, label: "Standby", tone: "standby" };
}

function RobotSilhouette({
  template,
  designRef,
  componentCount,
}: {
  readonly template: string | null | undefined;
  readonly designRef?: string | null | undefined;
  readonly componentCount?: number | undefined;
}) {
  const refLower = (designRef ?? "").toLowerCase();
  const isUnconfiguredBlank =
    !designRef &&
    (componentCount ?? 0) === 0 &&
    (!template || template === "blank" || template === "blank-robot" || template === "custom");

  if (isUnconfiguredBlank) {
    return (
      <svg width="112" height="56" viewBox="0 0 176 92" fill="none" aria-hidden="true">
        <ellipse cx="88" cy="74" rx="44" ry="7.5" fill="#cbd5e1" fillOpacity="0.35" />
        <rect
          x="52"
          y="26"
          width="72"
          height="38"
          rx="10"
          fill="#ffffff"
          stroke="#94a3b8"
          strokeWidth="1.6"
          strokeDasharray="5 4"
        />
        <line x1="88" y1="37" x2="88" y2="53" stroke="#64748b" strokeWidth="1.8" strokeLinecap="round" />
        <line x1="80" y1="45" x2="96" y2="45" stroke="#64748b" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
    );
  }
  if (
    refLower.includes("nike-r2") ||
    refLower.includes("rover") ||
    template === "nike-r2" ||
    template === "diff-drive" ||
    template === "canonical-mock-rover"
  ) {
    return (
      <svg width="112" height="56" viewBox="0 0 176 92" fill="none" aria-hidden="true">
        <ellipse cx="88" cy="72" rx="54" ry="8.5" fill="#cbd5e1" fillOpacity="0.45" />
        <rect x="52" y="36" width="72" height="24" rx="7" fill="#ffffff" stroke="#334155" strokeWidth="1.6" />
        <rect x="60" y="42" width="56" height="5" rx="2.5" fill="#e2e8f0" />
        <circle cx="64" cy="63" r="8" fill="#1e293b" stroke="#2563eb" strokeWidth="1.8" />
        <circle cx="64" cy="63" r="2.6" fill="#ffffff" />
        <circle cx="112" cy="63" r="8" fill="#1e293b" stroke="#2563eb" strokeWidth="1.8" />
        <circle cx="112" cy="63" r="2.6" fill="#ffffff" />
        <line x1="88" y1="36" x2="88" y2="22" stroke="#475569" strokeWidth="2.4" strokeLinecap="round" />
        <circle cx="88" cy="19" r="3.5" fill="#2563eb" />
      </svg>
    );
  }
  if (
    refLower.includes("apollo-g2") ||
    refLower.includes("gimbal") ||
    template === "apollo-g2" ||
    template === "gimbal"
  ) {
    return (
      <svg width="112" height="56" viewBox="0 0 176 92" fill="none" aria-hidden="true">
        <ellipse cx="88" cy="74" rx="38" ry="7.5" fill="#cbd5e1" fillOpacity="0.45" />
        <line x1="88" y1="71" x2="88" y2="50" stroke="#334155" strokeWidth="6" strokeLinecap="round" />
        <path d="M 64 31 A 24 24 0 0 0 112 31" stroke="#475569" strokeWidth="2.8" fill="none" />
        <rect x="74" y="23" width="28" height="19" rx="5" fill="#ffffff" stroke="#2563eb" strokeWidth="1.6" />
        <circle cx="88" cy="32.5" r="4.8" fill="#1e293b" />
      </svg>
    );
  }
  if (
    refLower.includes("laocoon-b8") ||
    refLower.includes("bimanual") ||
    template === "laocoon-b8"
  ) {
    return (
      <svg width="112" height="56" viewBox="0 0 176 92" fill="none" aria-hidden="true">
        <ellipse cx="88" cy="75" rx="56" ry="8" fill="#cbd5e1" fillOpacity="0.45" />
        <rect x="72" y="42" width="32" height="30" rx="6" fill="#ffffff" stroke="#334155" strokeWidth="1.8" />
        <line x1="72" y1="48" x2="46" y2="28" stroke="#1e293b" strokeWidth="4.4" strokeLinecap="round" />
        <line x1="46" y1="28" x2="32" y2="44" stroke="#64748b" strokeWidth="3.6" strokeLinecap="round" />
        <line x1="104" y1="48" x2="130" y2="28" stroke="#1e293b" strokeWidth="4.4" strokeLinecap="round" />
        <line x1="130" y1="28" x2="144" y2="44" stroke="#64748b" strokeWidth="3.6" strokeLinecap="round" />
        <circle cx="72" cy="48" r="4" fill="#ffffff" stroke="#2563eb" strokeWidth="1.6" />
        <circle cx="104" cy="48" r="4" fill="#ffffff" stroke="#2563eb" strokeWidth="1.6" />
        <circle cx="46" cy="28" r="3.6" fill="#ffffff" stroke="#2563eb" strokeWidth="1.6" />
        <circle cx="130" cy="28" r="3.6" fill="#ffffff" stroke="#2563eb" strokeWidth="1.6" />
        <circle cx="32" cy="44" r="2.8" fill="#2563eb" />
        <circle cx="144" cy="44" r="2.8" fill="#2563eb" />
      </svg>
    );
  }
  return (
    <svg width="112" height="56" viewBox="0 0 176 92" fill="none" aria-hidden="true">
      <ellipse cx="64" cy="76" rx="36" ry="7.5" fill="#cbd5e1" fillOpacity="0.45" />
      <line x1="64" y1="74" x2="64" y2="44" stroke="#475569" strokeWidth="6.5" strokeLinecap="round" />
      <line x1="64" y1="44" x2="98" y2="20" stroke="#1e293b" strokeWidth="5.2" strokeLinecap="round" />
      <line x1="98" y1="20" x2="128" y2="36" stroke="#64748b" strokeWidth="4" strokeLinecap="round" />
      <circle cx="64" cy="44" r="5" fill="#ffffff" stroke="#2563eb" strokeWidth="1.8" />
      <circle cx="98" cy="20" r="4.5" fill="#ffffff" stroke="#2563eb" strokeWidth="1.8" />
      <circle cx="128" cy="36" r="3" fill="#2563eb" />
    </svg>
  );
}

export function ProjectsHubView({
  projects,
  activeProjectId,
  deployMode,
  liveSessions = [],
  workspaces,
  activeWorkspace,
  locations,
  machines,
  onSelectWorkspace,
  onOpenWorkspaceSettings,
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
  readonly deployMode: StudioDeployMode;
  readonly liveSessions?: readonly string[];
  readonly workspaces: readonly Workspace[];
  readonly activeWorkspace: Workspace;
  readonly locations: readonly LocationNode[];
  readonly machines: Readonly<Record<string, MachineFleetRecord>>;
  readonly onSelectWorkspace: (workspaceId: string) => void;
  readonly onOpenWorkspaceSettings: (
    tab?: "general" | "locations" | "workspaces",
  ) => void;
  readonly onOpenNewMachineModal: (defaultLocationId?: string) => void;
  readonly onMoveMachineLocation: (machineId: string, nextLocationId: string) => void;
  readonly onRenameMachine: (machineId: string, nextName: string) => void;
  readonly onDeleteMachine: (machineId: string) => void;
  readonly onOpenProject: (
    projectId: string,
    targetView?: "configurator" | "builder" | "kinematics" | "simulation",
  ) => void;
  readonly onCreateFromStarter: (template: StarterTemplate) => void;
  readonly onDuplicateProject: (projectId: string) => void;
  readonly onImportYaml: (name: string, yamlText: string) => void;
  readonly onExportYaml: (project: StoredStudioProject) => void;
  readonly onOpenReplay: () => void;
  readonly onOpenDeployments: () => void;
}) {
  void deployMode;
  void onCreateFromStarter;
  void onOpenReplay;
  void onOpenDeployments;

  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>("all");
  const [selectedLocationId, setSelectedLocationId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [editingMachineId, setEditingMachineId] = useState<string | null>(null);
  const [editMachineName, setEditMachineName] = useState("");
  const [openMenuMachineId, setOpenMenuMachineId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!openMenuMachineId) return;
    function handleWindowClick() {
      setOpenMenuMachineId(null);
    }
    window.addEventListener("click", handleWindowClick);
    return () => window.removeEventListener("click", handleWindowClick);
  }, [openMenuMachineId]);

  const projectById = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);

  const wsLocations = useMemo(
    () => locations.filter((loc) => loc.workspaceId === activeWorkspace.id && loc.parentId === null),
    [activeWorkspace.id, locations],
  );

  const workspaceMachines = useMemo(
    () =>
      Object.values(machines)
        .filter((m) => m.workspaceId === activeWorkspace.id)
        .map((machine) => ({
          machine,
          configDoc: projectById.get(machine.projectId) ?? null,
          runtimeStatus: getMachineRuntimeStatus(machine, liveSessions),
        })),
    [activeWorkspace.id, liveSessions, machines, projectById],
  );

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

  async function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    const text = await file.text();
    const baseName = file.name.replace(/\.ya?ml$/i, "") || "Imported Machine";
    onImportYaml(baseName, text);
  }

  function handleSaveMachineRename(event: React.FormEvent, machineId: string) {
    event.preventDefault();
    const trimmed = editMachineName.trim();
    if (!trimmed) return;
    onRenameMachine(machineId, trimmed);
    setEditingMachineId(null);
  }

  return (
    <section
      aria-label="HIYELX Studio Projects Hub"
      className="flex min-h-0 flex-1 overflow-hidden bg-[#f8fafc] text-slate-900"
    >
      {/* Lean Left Sidebar: Workspace Switcher + Teams/Locations + Workspace Settings */}
      <aside
        aria-label="Workspace and Location Teams"
        className="hidden w-[256px] shrink-0 flex-col border-r border-slate-200/80 bg-white lg:flex"
      >
        {/* Workspace Switcher */}
        <div className="border-b border-slate-100 px-4 py-4">
          <span className="font-mono text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
            Workspace
          </span>
          <div className="mt-2 flex items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-slate-950 text-white">
              <Building2 className="h-3.5 w-3.5" aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <select
                aria-label="Active Workspace"
                value={activeWorkspace.id}
                onChange={(event) => {
                  setSelectedLocationId(null);
                  onSelectWorkspace(event.target.value);
                }}
                className="w-full truncate rounded-lg border border-slate-200/90 bg-slate-50/80 px-2.5 py-1.5 text-xs font-semibold text-slate-900 outline-none transition hover:border-slate-300 focus:border-blue-500 focus:bg-white"
              >
                {workspaces.map((ws) => (
                  <option key={ws.id} value={ws.id}>
                    {ws.name}
                  </option>
                ))}
              </select>
              <p className="mt-1 truncate font-mono text-[10px] text-slate-400">
                /{activeWorkspace.slug}
              </p>
            </div>
          </div>
        </div>

        {/* Teams / Locations Navigation */}
        <div className="flex-1 overflow-y-auto px-3 py-4">
          <div className="flex items-center justify-between px-2 pb-2">
            <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
              <Users className="h-3 w-3 text-slate-400" aria-hidden="true" />
              Teams / Locations
            </span>
            <span className="font-mono text-[10px] text-slate-400">
              {totalActiveInWorkspace}/{workspaceMachines.length}
            </span>
          </div>

          <div className="space-y-1">
            <button
              type="button"
              onClick={() => setSelectedLocationId(null)}
              className={`flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left text-xs font-medium transition ${
                selectedLocationId === null
                  ? "bg-slate-950 text-white shadow-2xs"
                  : "text-slate-700 hover:bg-slate-100/80 hover:text-slate-950"
              }`}
            >
              <span className="inline-flex items-center gap-2">
                <Layers className="h-3.5 w-3.5" aria-hidden="true" />
                All Teams
              </span>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 font-mono text-[10px] ${
                  selectedLocationId === null
                    ? "bg-white/15 text-slate-100"
                    : "bg-slate-100 text-slate-600"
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
                  className={`group flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left transition ${
                    isSelected
                      ? "border border-blue-200/90 bg-blue-50/90 text-blue-900 shadow-2xs"
                      : "border border-transparent text-slate-700 hover:bg-slate-100/75 hover:text-slate-950"
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      title={hasActive ? `${active} active` : "No active machines"}
                      className={`h-2 w-2 shrink-0 rounded-full ${
                        hasActive
                          ? "bg-emerald-500 ring-2 ring-emerald-500/20"
                          : "bg-slate-300"
                      }`}
                    />
                    <span
                      className={`truncate text-xs ${
                        isSelected ? "font-semibold text-blue-900" : "font-medium"
                      }`}
                    >
                      {loc.name}
                    </span>
                  </div>

                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 font-mono text-[10px] font-medium ${
                      hasActive
                        ? isSelected
                          ? "bg-blue-100 text-blue-800"
                          : "bg-emerald-50 text-emerald-700"
                        : "bg-slate-100 text-slate-500"
                    }`}
                  >
                    {active}/{total}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Bottom Pinned Workspace Settings Link */}
        <div className="mt-auto border-t border-slate-100 p-3">
          <button
            type="button"
            onClick={() => onOpenWorkspaceSettings("general")}
            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-950"
          >
            <Settings className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
            Workspace Settings
          </button>
        </div>
      </aside>

      {/* Main Fleet Content */}
      <div className="min-w-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-[1120px] flex-col gap-5 px-7 py-7">
          {/* Header Row */}
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="font-mono text-[10.5px] text-slate-400">
                {activeWorkspace.slug}
                {activeLocation ? ` / ${activeLocation.slug}` : ""}
              </p>
              <h1 className="mt-0.5 text-2xl font-semibold tracking-tight text-slate-950">
                {activeLocation ? activeLocation.name : activeWorkspace.name}
              </h1>
              <p className="mt-1 text-xs text-slate-500">
                {activeLocation?.description ||
                  `${scopedMachines.length} machine${scopedMachines.length === 1 ? "" : "s"} · ${scopedActiveCount} active`}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept=".yaml,.yml"
                aria-label="Import hiyelx.yaml file"
                className="hidden"
                onChange={(event) => {
                  void handleFileChange(event);
                }}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 shadow-2xs transition hover:border-slate-300 hover:bg-slate-50"
              >
                <Upload className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                Import YAML
              </button>
              <button
                type="button"
                onClick={() => onOpenNewMachineModal(selectedLocationId ?? undefined)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-950 px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-blue-600"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                New Machine
              </button>
            </div>
          </div>

          {/* Unified Single-Row Search & Filter Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white px-3.5 py-2.5 shadow-2xs">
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
                placeholder="Search machines or teams..."
                className="w-full rounded-lg bg-transparent py-1.5 pr-3 pl-8 text-xs text-slate-900 placeholder:text-slate-400 outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div
                className="inline-flex items-center gap-0.5 rounded-xl bg-slate-100/80 p-0.5"
                role="group"
                aria-label="Filter machines by status"
              >
                <button
                  type="button"
                  aria-pressed={statusFilter === "all"}
                  onClick={() => setStatusFilter("all")}
                  className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                    statusFilter === "all"
                      ? "bg-white text-slate-950 shadow-2xs"
                      : "text-slate-500 hover:text-slate-900"
                  }`}
                >
                  All ({scopedMachines.length})
                </button>
                <button
                  type="button"
                  aria-pressed={statusFilter === "active"}
                  onClick={() => setStatusFilter("active")}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                    statusFilter === "active"
                      ? "bg-white text-emerald-700 shadow-2xs"
                      : "text-slate-500 hover:text-slate-900"
                  }`}
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                  Active ({scopedActiveCount})
                </button>
                <button
                  type="button"
                  aria-pressed={statusFilter === "standby"}
                  onClick={() => setStatusFilter("standby")}
                  className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                    statusFilter === "standby"
                      ? "bg-white text-slate-900 shadow-2xs"
                      : "text-slate-500 hover:text-slate-900"
                  }`}
                >
                  Standby ({scopedStandbyCount})
                </button>
              </div>

              <div className="h-4 w-px bg-slate-200" aria-hidden="true" />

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
                    className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                      categoryFilter === item.id
                        ? "bg-blue-50 text-blue-700"
                        : "text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Machine Cards Grid */}
          {filteredMachines.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-slate-300 bg-white py-14 text-center">
              <p className="text-sm font-semibold text-slate-800">No matching machines</p>
              <p className="max-w-sm text-xs text-slate-500">
                Adjust your search or filter, or create a new machine in this workspace.
              </p>
              <button
                type="button"
                onClick={() => onOpenNewMachineModal(selectedLocationId ?? undefined)}
                className="mt-1 inline-flex items-center gap-1.5 rounded-xl bg-slate-950 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-600"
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
                    className={`group flex cursor-pointer flex-col rounded-2xl border bg-white text-left shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition hover:-translate-y-0.5 hover:border-blue-400 hover:shadow-[0_10px_28px_rgba(37,99,235,0.08)] focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none ${
                      isCurrent ? "border-blue-200" : "border-slate-200/90"
                    }`}
                  >
                    {/* Card Header & Robot Silhouette */}
                    <div
                      className="flex items-center justify-between gap-4 rounded-t-2xl border-b border-slate-100 px-5 py-4"
                      style={{
                        background:
                          "radial-gradient(80% 100% at 88% 50%, #eff6ff 0%, #f8fafc 60%, #ffffff 100%)",
                      }}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[9.5px] font-semibold ${
                              runtimeStatus.tone === "online"
                                ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                                : runtimeStatus.tone === "sim"
                                  ? "border-blue-200 bg-blue-50 text-blue-700"
                                  : "border-slate-200 bg-slate-100 text-slate-500"
                            }`}
                          >
                            <Activity className="h-2.5 w-2.5" aria-hidden="true" />
                            {runtimeStatus.label}
                          </span>
                          {summary && (
                            <span className="rounded-full border border-slate-200 bg-white/90 px-2 py-0.5 font-mono text-[9.5px] font-medium text-slate-600">
                              {summary.engineLabel}
                            </span>
                          )}
                          {summary?.valid === false && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 font-mono text-[9.5px] font-semibold text-rose-700">
                              <AlertCircle className="h-2.5 w-2.5" aria-hidden="true" />
                              Error
                            </span>
                          )}
                        </div>

                        {isRenaming ? (
                          <form
                            onClick={(event) => event.stopPropagation()}
                            onSubmit={(event) => handleSaveMachineRename(event, machine.id)}
                            className="mt-2 flex items-center gap-1.5"
                          >
                            <input
                              type="text"
                              aria-label={`Rename ${machine.name}`}
                              value={editMachineName}
                              onChange={(event) => setEditMachineName(event.target.value)}
                              className="min-w-0 flex-1 rounded-lg border border-blue-400 bg-white px-2 py-1 text-xs font-semibold text-slate-950 outline-none"
                            />
                            <button
                              type="submit"
                              aria-label="Confirm machine rename"
                              className="rounded-lg bg-blue-600 p-1 text-white"
                            >
                              <Check className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              aria-label="Cancel machine rename"
                              onClick={() => setEditingMachineId(null)}
                              className="rounded-lg border border-slate-200 bg-white p-1 text-slate-500"
                            >
                              <X className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </form>
                        ) : (
                          <div className="mt-2 flex items-center gap-1.5">
                            <h2 className="truncate text-[14.5px] font-semibold text-slate-950 transition group-hover:text-blue-600">
                              {machine.name}
                            </h2>
                            <ArrowUpRight
                              className="h-3.5 w-3.5 shrink-0 text-slate-300 transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-blue-600"
                              aria-hidden="true"
                            />
                          </div>
                        )}

                        <p className="mt-1 font-mono text-[10.5px] text-slate-400">
                          {summary
                            ? summary.componentCount > 0
                              ? `${summary.templateLabel} · ${summary.componentCount} resources${
                                  summary.frameCount > 0 ? ` · ${summary.frameCount} frames` : ""
                                }`
                              : "Blank machine · ready to configure"
                            : "Local machine"}
                          {configDoc ? ` · ${formatRelativeTime(configDoc.updatedAt)}` : ""}
                        </p>
                      </div>

                      <div className="shrink-0">
                        <RobotSilhouette
                          template={configDoc?.manifest.project.template}
                          designRef={summary?.designRef}
                          componentCount={summary?.componentCount}
                        />
                      </div>
                    </div>

                    {/* Clean Footer: Team Assignment + Single ⋯ Action Menu */}
                    <div
                      onClick={(event) => event.stopPropagation()}
                      className="flex items-center justify-between gap-2 px-4 py-2.5"
                    >
                      <div className="flex min-w-0 items-center gap-1.5 rounded-lg border border-slate-200/80 bg-slate-50/80 px-2.5 py-1 text-[11px] text-slate-600">
                        <Users className="h-3 w-3 shrink-0 text-slate-400" aria-hidden="true" />
                        <select
                          aria-label={`Location for ${machine.name}`}
                          value={machine.locationId}
                          onChange={(event) =>
                            onMoveMachineLocation(machine.id, event.target.value)
                          }
                          className="max-w-[180px] truncate bg-transparent text-[11px] font-medium text-slate-700 outline-none"
                        >
                          {wsLocations.map((loc) => (
                            <option key={loc.id} value={loc.id}>
                              {loc.name}
                            </option>
                          ))}
                        </select>
                      </div>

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
                          className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                        >
                          <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                        </button>

                        {isMenuOpen && (
                          <div
                            role="menu"
                            aria-label={`Machine actions for ${machine.name}`}
                            onClick={(event) => event.stopPropagation()}
                            className="absolute right-0 bottom-9 z-30 w-44 rounded-xl border border-slate-200 bg-white p-1 shadow-lg"
                          >
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setOpenMenuMachineId(null);
                                setEditingMachineId(machine.id);
                                setEditMachineName(machine.name);
                              }}
                              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-slate-700 transition hover:bg-slate-100"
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
                              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-slate-700 transition hover:bg-slate-100"
                            >
                              <Copy className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                              Duplicate
                            </button>
                            {configDoc && (
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setOpenMenuMachineId(null);
                                  onExportYaml(configDoc);
                                }}
                                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-slate-700 transition hover:bg-slate-100"
                              >
                                <Download
                                  className="h-3.5 w-3.5 text-slate-400"
                                  aria-hidden="true"
                                />
                                Export robot.yaml
                              </button>
                            )}
                            {workspaceMachines.length > 1 && (
                              <>
                                <div className="my-1 border-t border-slate-100" />
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    setOpenMenuMachineId(null);
                                    onDeleteMachine(machine.id);
                                  }}
                                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-rose-600 transition hover:bg-rose-50"
                                >
                                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                  Delete machine
                                </button>
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
