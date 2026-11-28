import { useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  Blocks,
  Building2,
  Check,
  ChevronRight,
  Copy,
  Cpu,
  Download,
  Globe,
  History,
  Layers,
  Pencil,
  Plus,
  Rocket,
  Search,
  Settings,
  Trash2,
  Upload,
  Users,
  WifiOff,
  X,
} from "lucide-react";
import type { ReplayRunSummary } from "@hiyelx/api-client";
import { STARTER_TEMPLATES, type StarterTemplate } from "@hiyelx/project-engine";
import {
  type FragmentDefinition,
  type LocationNode,
  type MachineFleetRecord,
  type RolloutTag,
  type StudioDeployMode,
  type Workspace,
} from "@hiyelx/workspace-engine";
import {
  classifyProjectCategory,
  extractProjectSummary,
  formatRelativeTime,
  type ProjectCategory,
  type StoredStudioProject,
} from "./projectLibrary.ts";

type HubFilter = "all" | ProjectCategory;

function RobotSilhouette({ template }: { readonly template: string | null | undefined }) {
  if (template === "diff-drive" || template === "canonical-mock-rover") {
    return (
      <svg width="132" height="66" viewBox="0 0 176 92" fill="none" aria-hidden="true">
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
  if (template === "gimbal") {
    return (
      <svg width="132" height="66" viewBox="0 0 176 92" fill="none" aria-hidden="true">
        <ellipse cx="88" cy="74" rx="38" ry="7.5" fill="#cbd5e1" fillOpacity="0.45" />
        <line x1="88" y1="71" x2="88" y2="50" stroke="#334155" strokeWidth="6" strokeLinecap="round" />
        <path d="M 64 31 A 24 24 0 0 0 112 31" stroke="#475569" strokeWidth="2.8" fill="none" />
        <rect x="74" y="23" width="28" height="19" rx="5" fill="#ffffff" stroke="#2563eb" strokeWidth="1.6" />
        <circle cx="88" cy="32.5" r="4.8" fill="#1e293b" />
      </svg>
    );
  }
  return (
    <svg width="132" height="66" viewBox="0 0 176 92" fill="none" aria-hidden="true">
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

function rolloutTone(tag: RolloutTag): string {
  if (tag === "stable") return "border-emerald-200 bg-emerald-50 text-emerald-700";
  if (tag === "staging") return "border-amber-200 bg-amber-50 text-amber-700";
  return "border-sky-200 bg-sky-50 text-sky-700";
}

export function ProjectsHubView({
  projects,
  activeProjectId,
  liveHistoryRuns,
  deployMode,
  workspaces,
  activeWorkspace,
  locations,
  machines,
  fragments,
  onSelectWorkspace,
  onOpenCreateWorkspace,
  onOpenWorkspaceSettings,
  onOpenNewMachineModal,
  onAddLocation,
  onUpdateLocation,
  onDeleteLocation,
  onMoveMachineLocation,
  onRenameMachine,
  onDeleteMachine,
  onOpenProject,
  onCreateFromStarter,
  onDuplicateProject,
  onImportYaml,
  onExportYaml,
  onOpenReplay,
  onOpenFragments,
  onOpenDeployments,
}: {
  readonly projects: readonly StoredStudioProject[];
  readonly activeProjectId: string;
  readonly liveHistoryRuns: readonly ReplayRunSummary[];
  readonly deployMode: StudioDeployMode;
  readonly workspaces: readonly Workspace[];
  readonly activeWorkspace: Workspace;
  readonly locations: readonly LocationNode[];
  readonly machines: Readonly<Record<string, MachineFleetRecord>>;
  readonly fragments: readonly FragmentDefinition[];
  readonly onSelectWorkspace: (workspaceId: string) => void;
  readonly onOpenCreateWorkspace: () => void;
  readonly onOpenWorkspaceSettings: (
    tab?: "general" | "billing" | "members" | "workspaces",
  ) => void;
  readonly onOpenNewMachineModal: (defaultLocationId?: string) => void;
  readonly onAddLocation: (input: { readonly name: string; readonly description?: string }) => void;
  readonly onUpdateLocation: (
    locationId: string,
    patch: { readonly name: string; readonly description?: string },
  ) => void;
  readonly onDeleteLocation: (locationId: string) => void;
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
  readonly onOpenFragments: () => void;
  readonly onOpenDeployments: () => void;
}) {
  const [filter, setFilter] = useState<HubFilter>("all");
  const [selectedLocationId, setSelectedLocationId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [addingLocation, setAddingLocation] = useState(false);
  const [newLocName, setNewLocName] = useState("");
  const [newLocDesc, setNewLocDesc] = useState("");
  const [editingLocationId, setEditingLocationId] = useState<string | null>(null);
  const [editLocName, setEditLocName] = useState("");
  const [editLocDesc, setEditLocDesc] = useState("");
  const [editingMachineId, setEditingMachineId] = useState<string | null>(null);
  const [editMachineName, setEditMachineName] = useState("");
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const projectById = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);

  // Flat Locations = Teams (zero sub-locations)
  const wsLocations = useMemo(
    () => locations.filter((loc) => loc.workspaceId === activeWorkspace.id && loc.parentId === null),
    [activeWorkspace.id, locations],
  );

  const wsFragments = useMemo(
    () => fragments.filter((f) => f.workspaceId === activeWorkspace.id),
    [activeWorkspace.id, fragments],
  );

  const workspaceMachines = useMemo(
    () => Object.values(machines).filter((m) => m.workspaceId === activeWorkspace.id),
    [activeWorkspace.id, machines],
  );

  const activeLocation = wsLocations.find((l) => l.id === selectedLocationId) ?? null;

  const filteredMachines = useMemo(() => {
    const q = query.trim().toLowerCase();
    return workspaceMachines
      .map((machine) => ({
        machine,
        configDoc: projectById.get(machine.projectId) ?? null,
      }))
      .filter(({ machine, configDoc }) => {
        if (selectedLocationId && machine.locationId !== selectedLocationId) {
          return false;
        }
        if (
          filter !== "all" &&
          configDoc &&
          classifyProjectCategory(configDoc.manifest.project.template) !== filter
        ) {
          return false;
        }
        if (!q) return true;
        const locName = wsLocations.find((l) => l.id === machine.locationId)?.name.toLowerCase() ?? "";
        return (
          machine.name.toLowerCase().includes(q) ||
          machine.slug.toLowerCase().includes(q) ||
          locName.includes(q) ||
          (configDoc?.manifest.project.name.toLowerCase().includes(q) ?? false)
        );
      });
  }, [filter, projectById, query, selectedLocationId, workspaceMachines, wsLocations]);

  function countMachinesInLocation(locationId: string): number {
    return workspaceMachines.filter((m) => m.locationId === locationId).length;
  }

  async function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    const text = await file.text();
    const baseName = file.name.replace(/\.ya?ml$/i, "") || "Imported Machine";
    onImportYaml(baseName, text);
  }

  function handleCreateLocationSubmit(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = newLocName.trim();
    if (!trimmed) return;
    onAddLocation({ name: trimmed, ...(newLocDesc.trim() ? { description: newLocDesc.trim() } : {}) });
    setNewLocName("");
    setNewLocDesc("");
    setAddingLocation(false);
  }

  function handleSaveLocationEdit(event: React.FormEvent, locationId: string) {
    event.preventDefault();
    const trimmed = editLocName.trim();
    if (!trimmed) return;
    onUpdateLocation(locationId, {
      name: trimmed,
      ...(editLocDesc.trim() ? { description: editLocDesc.trim() } : {}),
    });
    setEditingLocationId(null);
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
      {/* Left Sidebar: Workspace + Flat Locations (Teams) with Full CRUD */}
      <aside
        aria-label="Workspace and Location Teams"
        className="hidden w-[276px] shrink-0 flex-col border-r border-slate-200/80 bg-white lg:flex"
      >
        {/* Workspace Selector */}
        <div className="border-b border-slate-100 p-4">
          <div className="flex items-center justify-between">
            <span className="font-mono text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
              Workspace
            </span>
            <button
              type="button"
              onClick={onOpenCreateWorkspace}
              className="inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[10.5px] font-semibold text-blue-600 transition hover:bg-blue-50"
            >
              <Plus className="h-3 w-3" aria-hidden="true" />
              New
            </button>
          </div>

          <div className="mt-2 flex items-center gap-2">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-slate-950 text-white">
              <Building2 className="h-4 w-4" aria-hidden="true" />
            </div>
            <select
              aria-label="Active Workspace"
              value={activeWorkspace.id}
              onChange={(event) => {
                setSelectedLocationId(null);
                onSelectWorkspace(event.target.value);
              }}
              className="min-w-0 flex-1 truncate rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs font-semibold text-slate-900 outline-none focus:border-blue-500"
            >
              {workspaces.map((ws) => (
                <option key={ws.id} value={ws.id}>
                  {ws.name}
                </option>
              ))}
            </select>
          </div>

          <div className="mt-2 flex items-center justify-between gap-1.5">
            <span className="truncate font-mono text-[10px] text-slate-400">
              app.hiyelx.com/w/{activeWorkspace.slug}
            </span>
            <button
              type="button"
              onClick={() => onOpenWorkspaceSettings("general")}
              className="inline-flex shrink-0 items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-semibold text-slate-700 transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700"
            >
              <Settings className="h-2.5 w-2.5" aria-hidden="true" />
              Settings
            </button>
          </div>
        </div>

        {/* Flat Locations (Teams) — Create / Edit / Delete, NO Sub-Locations */}
        <div className="flex-1 overflow-y-auto p-3">
          <div className="flex items-center justify-between px-1.5 py-1">
            <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
              <Users className="h-3 w-3 text-blue-600" aria-hidden="true" />
              Locations / Teams ({wsLocations.length})
            </span>
            <button
              type="button"
              aria-label="Add Location"
              onClick={() => {
                setAddingLocation((prev) => !prev);
                setEditingLocationId(null);
              }}
              className="rounded-md p-1 text-slate-400 transition hover:bg-slate-100 hover:text-blue-600"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          {addingLocation && (
            <form
              onSubmit={handleCreateLocationSubmit}
              className="mb-2.5 space-y-2 rounded-xl border border-blue-200 bg-blue-50/40 p-2.5"
            >
              <input
                type="text"
                aria-label="Location name"
                required
                value={newLocName}
                onChange={(event) => setNewLocName(event.target.value)}
                placeholder="Team / Location name"
                className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-blue-500"
              />
              <input
                type="text"
                aria-label="Location description"
                value={newLocDesc}
                onChange={(event) => setNewLocDesc(event.target.value)}
                placeholder="Team access scope (optional)"
                className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] text-slate-700 outline-none focus:border-blue-500"
              />
              <div className="flex justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => setAddingLocation(false)}
                  className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-600"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-slate-950 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-600"
                >
                  Create
                </button>
              </div>
            </form>
          )}

          <div className="mt-1 space-y-1">
            <button
              type="button"
              onClick={() => setSelectedLocationId(null)}
              className={`flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left text-xs font-medium transition ${
                selectedLocationId === null
                  ? "bg-slate-950 text-white"
                  : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              }`}
            >
              <span className="inline-flex items-center gap-2">
                <Layers className="h-3.5 w-3.5" aria-hidden="true" />
                All Locations
              </span>
              <span
                className={`font-mono text-[10px] ${
                  selectedLocationId === null ? "text-slate-300" : "text-slate-400"
                }`}
              >
                {workspaceMachines.length}
              </span>
            </button>

            {wsLocations.map((loc) => {
              const active = selectedLocationId === loc.id;
              const isEditing = editingLocationId === loc.id;
              const count = countMachinesInLocation(loc.id);

              if (isEditing) {
                return (
                  <form
                    key={loc.id}
                    onSubmit={(event) => handleSaveLocationEdit(event, loc.id)}
                    className="space-y-1.5 rounded-xl border border-blue-300 bg-blue-50/40 p-2"
                  >
                    <input
                      type="text"
                      aria-label={`Edit name for ${loc.name}`}
                      value={editLocName}
                      onChange={(event) => setEditLocName(event.target.value)}
                      className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-900 outline-none focus:border-blue-500"
                    />
                    <input
                      type="text"
                      aria-label={`Edit description for ${loc.name}`}
                      value={editLocDesc}
                      onChange={(event) => setEditLocDesc(event.target.value)}
                      placeholder="Team scope..."
                      className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-[10.5px] text-slate-600 outline-none focus:border-blue-500"
                    />
                    <div className="flex justify-end gap-1">
                      <button
                        type="button"
                        onClick={() => setEditingLocationId(null)}
                        className="rounded-md p-1 text-slate-400 hover:bg-white hover:text-slate-700"
                        aria-label="Cancel location edit"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="submit"
                        aria-label="Save location changes"
                        className="inline-flex items-center gap-1 rounded-md bg-blue-600 px-2 py-1 text-[10.5px] font-semibold text-white"
                      >
                        <Check className="h-3 w-3" aria-hidden="true" />
                        Save
                      </button>
                    </div>
                  </form>
                );
              }

              return (
                <div
                  key={loc.id}
                  className={`group flex items-center justify-between gap-1 rounded-xl px-2.5 py-1.5 transition ${
                    active ? "bg-blue-50 text-blue-700" : "text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setSelectedLocationId(loc.id)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <p className={`truncate text-xs ${active ? "font-semibold" : "font-medium"}`}>
                      {loc.name}
                    </p>
                    {loc.description && (
                      <p className="truncate text-[10px] text-slate-400">{loc.description}</p>
                    )}
                  </button>

                  <div className="flex shrink-0 items-center gap-0.5">
                    <span className="mr-1 font-mono text-[10px] text-slate-400">{count}</span>
                    <button
                      type="button"
                      aria-label={`Edit location ${loc.name}`}
                      onClick={() => {
                        setEditingLocationId(loc.id);
                        setEditLocName(loc.name);
                        setEditLocDesc(loc.description ?? "");
                      }}
                      className="rounded p-1 text-slate-400 opacity-70 transition hover:bg-white hover:text-blue-600 hover:opacity-100"
                    >
                      <Pencil className="h-3 w-3" aria-hidden="true" />
                    </button>
                    {wsLocations.length > 1 && (
                      <button
                        type="button"
                        aria-label={`Delete location ${loc.name}`}
                        onClick={() => {
                          if (selectedLocationId === loc.id) setSelectedLocationId(null);
                          onDeleteLocation(loc.id);
                        }}
                        className="rounded p-1 text-slate-400 opacity-70 transition hover:bg-rose-50 hover:text-rose-600 hover:opacity-100"
                      >
                        <Trash2 className="h-3 w-3" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Workspace Modules */}
          <div className="mt-5 border-t border-slate-100 pt-4">
            <span className="px-1.5 font-mono text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
              Workspace Modules
            </span>
            <div className="mt-2 space-y-1">
              <button
                type="button"
                onClick={onOpenFragments}
                className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left text-xs font-medium text-slate-700 transition hover:bg-slate-100"
              >
                <span className="inline-flex items-center gap-2">
                  <Blocks className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
                  Fragments Library
                </span>
                <span className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600">
                  {wsFragments.length}
                </span>
              </button>

              <button
                type="button"
                onClick={onOpenDeployments}
                className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left text-xs font-medium text-slate-700 transition hover:bg-slate-100"
              >
                <span className="inline-flex items-center gap-2">
                  <Rocket className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                  Deployments & Canary
                </span>
                <ChevronRight className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={onOpenReplay}
                className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left text-xs font-medium text-slate-700 transition hover:bg-slate-100"
              >
                <span className="inline-flex items-center gap-2">
                  <History className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                  history.sqlite3 Replay
                </span>
                <ChevronRight className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={() => onOpenWorkspaceSettings("general")}
                className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left text-xs font-medium text-slate-700 transition hover:bg-slate-100"
              >
                <span className="inline-flex items-center gap-2">
                  <Settings className="h-3.5 w-3.5 text-slate-600" aria-hidden="true" />
                  Workspace Settings
                </span>
                <ChevronRight className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>

        <div className="border-t border-slate-100 bg-slate-50/70 p-3.5">
          <div className="flex items-center gap-2 text-[11px] font-semibold text-slate-800">
            <WifiOff className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
            Local-First Runtime Active
          </div>
          <p className="mt-0.5 text-[10.5px] leading-relaxed text-slate-500">
            Locations isolate team access · Robots run offline indefinitely.
          </p>
        </div>
      </aside>

      {/* Main Clean Machine Fleet Console */}
      <div className="min-w-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-[1120px] flex-col gap-6 px-7 py-7">
          {/* Calm Header — 1 Primary CTA ("New Machine") */}
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 font-mono text-[11px]">
                <span className="inline-flex items-center gap-1 font-semibold tracking-wider text-blue-600 uppercase">
                  <Globe className="h-3 w-3" aria-hidden="true" />
                  {deployMode === "cloud" ? "app.hiyelx.com" : "HIYELX Local-First"}
                </span>
                <span className="text-slate-300">/</span>
                <span className="text-slate-600">{activeWorkspace.slug}</span>
                {activeLocation && (
                  <>
                    <span className="text-slate-300">/</span>
                    <span className="text-slate-500">{activeLocation.slug}</span>
                  </>
                )}
              </div>
              <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-950">
                {activeLocation ? activeLocation.name : activeWorkspace.name}
              </h1>
              <p className="mt-1 text-xs text-slate-500">
                {activeLocation?.description ||
                  "Select a Location (Team) or open any Machine to configure Connection, Builder, and Code."}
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

          {/* Filter Pills + Search */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200/80 bg-white p-1 shadow-2xs"
              role="group"
              aria-label="Filter machines"
            >
              {(
                [
                  { id: "all" as const, label: `All Machines (${workspaceMachines.length})` },
                  { id: "arm" as const, label: "Manipulators" },
                  { id: "mobile" as const, label: "Mobile" },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={filter === item.id}
                  onClick={() => setFilter(item.id)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                    filter === item.id
                      ? "bg-slate-950 text-white shadow-2xs"
                      : "text-slate-500 hover:text-slate-900"
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <div className="relative min-w-[240px]">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                type="search"
                aria-label="Search machines"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search machines or teams..."
                className="w-full rounded-xl border border-slate-200 bg-white py-2 pr-3 pl-9 text-xs text-slate-900 shadow-2xs placeholder:text-slate-400 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15"
              />
            </div>
          </div>

          {/* Clean 1-Layer Machine Cards (ZERO nested Project sub-cards!) */}
          {filteredMachines.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-slate-300 bg-white py-14 text-center">
              <p className="text-sm font-semibold text-slate-800">No machines in this Location</p>
              <p className="max-w-sm text-xs text-slate-500">
                Create a bespoke machine in this Location (Team) and configure it via Connection,
                Builder, or Code.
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
              {filteredMachines.map(({ machine, configDoc }) => {
                const summary = configDoc ? extractProjectSummary(configDoc) : null;
                const isCurrent = machine.projectId === activeProjectId;
                const isRenaming = editingMachineId === machine.id;
                const subCount = machine.parts.filter((p) => p.role === "sub_part").length;
                const remoteCount = machine.parts.filter((p) => p.role === "remote_part").length;

                return (
                  <article
                    key={machine.id}
                    aria-label={`Machine ${machine.name}`}
                    className={`group flex flex-col overflow-hidden rounded-2xl border bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition hover:border-blue-300 hover:shadow-[0_8px_24px_rgba(37,99,235,0.06)] ${
                      isCurrent ? "border-blue-200" : "border-slate-200/90"
                    }`}
                  >
                    {/* Top Visual & Identity */}
                    <div
                      className="flex items-center justify-between gap-4 border-b border-slate-100 px-5 py-4"
                      style={{
                        background:
                          "radial-gradient(80% 100% at 88% 50%, #eff6ff 0%, #f8fafc 60%, #ffffff 100%)",
                      }}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`rounded-full border px-2 py-0.5 font-mono text-[9.5px] font-semibold uppercase ${rolloutTone(machine.rolloutTag)}`}
                          >
                            {machine.rolloutTag}
                          </span>
                          <span className="font-mono text-[10px] text-slate-400">
                            {machine.slug}
                          </span>
                        </div>

                        {isRenaming ? (
                          <form
                            onSubmit={(event) => handleSaveMachineRename(event, machine.id)}
                            className="mt-1.5 flex items-center gap-1.5"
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
                              onClick={() => setEditingMachineId(null)}
                              className="rounded-lg border border-slate-200 bg-white p-1 text-slate-500"
                            >
                              <X className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </form>
                        ) : (
                          <button
                            type="button"
                            onClick={() => onOpenProject(machine.projectId, "configurator")}
                            className="mt-1.5 block max-w-full truncate text-left text-sm font-semibold text-slate-950 transition hover:text-blue-600"
                          >
                            {machine.name}
                          </button>
                        )}

                        <p className="mt-1 font-mono text-[10.5px] text-slate-400">
                          {summary ? `${summary.componentCount} components · ` : ""}
                          1 Main{subCount > 0 ? ` · ${subCount} Sub` : ""}
                          {remoteCount > 0 ? ` · ${remoteCount} Remote` : ""}
                          {configDoc ? ` · ${formatRelativeTime(configDoc.updatedAt)}` : ""}
                        </p>
                      </div>

                      <div className="shrink-0">
                        <RobotSilhouette template={configDoc?.manifest.project.template} />
                      </div>
                    </div>

                    {/* Location (Team) Move Strip & Actions */}
                    <div className="flex flex-col gap-3 p-4">
                      <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50/80 px-3 py-1.5">
                        <div className="flex min-w-0 items-center gap-1.5 text-[11px] text-slate-600">
                          <Users className="h-3 w-3 shrink-0 text-blue-600" aria-hidden="true" />
                          <select
                            aria-label={`Location for ${machine.name}`}
                            value={machine.locationId}
                            onChange={(event) =>
                              onMoveMachineLocation(machine.id, event.target.value)
                            }
                            className="max-w-[190px] truncate bg-transparent text-[11px] font-medium text-slate-700 outline-none"
                          >
                            {wsLocations.map((loc) => (
                              <option key={loc.id} value={loc.id}>
                                {loc.name}
                              </option>
                            ))}
                          </select>
                        </div>

                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[9.5px] font-medium ${
                            summary?.valid !== false
                              ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                              : "border-rose-200 bg-rose-50 text-rose-700"
                          }`}
                        >
                          <Cpu className="h-2.5 w-2.5" aria-hidden="true" />
                          {summary?.valid !== false ? "Valid" : "Error"}
                        </span>
                      </div>

                      <div className="flex items-center justify-between pt-0.5">
                        <div className="flex items-center gap-0.5">
                          <button
                            type="button"
                            title="Rename machine"
                            aria-label={`Edit machine ${machine.name}`}
                            onClick={() => {
                              setEditingMachineId(machine.id);
                              setEditMachineName(machine.name);
                            }}
                            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                          >
                            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            title="Duplicate machine"
                            aria-label={`Duplicate ${machine.name}`}
                            onClick={() => onDuplicateProject(machine.projectId)}
                            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                          >
                            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                          {configDoc && (
                            <button
                              type="button"
                              title="Export hiyelx.yaml"
                              aria-label={`Export ${machine.name}`}
                              onClick={() => onExportYaml(configDoc)}
                              className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                            >
                              <Download className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          )}
                          {workspaceMachines.length > 1 && (
                            <button
                              type="button"
                              title="Delete machine"
                              aria-label={`Delete machine ${machine.name}`}
                              onClick={() => onDeleteMachine(machine.id)}
                              className="rounded-lg p-1.5 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onOpenProject(machine.projectId, "simulation")}
                            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-700 transition hover:border-slate-300"
                          >
                            Simulate
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenProject(machine.projectId, "configurator")}
                            className="inline-flex items-center gap-1 rounded-lg bg-slate-950 px-3 py-1.5 text-[11px] font-semibold text-white transition hover:bg-blue-600"
                          >
                            Open Machine
                            <ArrowRight className="h-3 w-3" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {/* Compact history.sqlite3 Replay Strip + Quick Starters */}
          <div className="flex flex-col gap-3 pt-1">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white px-5 py-3 shadow-2xs">
              <div className="flex flex-wrap items-center gap-4 text-xs">
                <span className="inline-flex items-center gap-1.5 font-mono text-[10.5px] font-semibold tracking-wider text-slate-400 uppercase">
                  <History className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
                  history.sqlite3
                </span>
                {liveHistoryRuns.length > 0 ? (
                  liveHistoryRuns.slice(0, 2).map((run) => (
                    <span
                      key={run.run_id}
                      className="inline-flex items-center gap-1.5 font-mono text-[11px] text-slate-600"
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          run.result === "completed" ? "bg-emerald-500" : "bg-rose-500"
                        }`}
                      />
                      {run.session_id} · {run.result ?? "active"}
                    </span>
                  ))
                ) : (
                  <>
                    <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-slate-600">
                      <span className="h-1.5 w-1.5 rounded-full bg-rose-500" />
                      arm-6dof-sim · safe_stop
                    </span>
                    <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-slate-600">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                      rover-sim · completed
                    </span>
                  </>
                )}
              </div>

              <button
                type="button"
                onClick={onOpenReplay}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-[11px] font-medium text-slate-700 transition hover:border-slate-300 hover:bg-slate-100 hover:text-slate-950"
              >
                Open Replay
                <ArrowRight className="h-3 w-3" aria-hidden="true" />
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] text-slate-400">
              <span>Quick local demos:</span>
              <div className="flex flex-wrap items-center gap-1.5">
                {STARTER_TEMPLATES.map((template) => (
                  <button
                    key={template}
                    type="button"
                    onClick={() => onCreateFromStarter(template)}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-mono text-[10.5px] text-slate-600 transition hover:border-slate-300 hover:text-slate-900"
                  >
                    + {template}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
