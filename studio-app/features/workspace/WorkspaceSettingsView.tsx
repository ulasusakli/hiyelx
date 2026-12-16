import { useEffect, useState } from "react";
import {
  Building2,
  Check,
  Copy,
  FolderTree,
  Pencil,
  Plus,
  Settings,
  ShieldCheck,
  Trash2,
  WifiOff,
  X,
} from "lucide-react";
import type { PhysicsEngine } from "@hiyelx/config-engine";
import {
  slugifyName,
  type FragmentDefinition,
  type LocationNode,
  type MachineFleetRecord,
  type UserProfile,
  type Workspace,
} from "@hiyelx/workspace-engine";

export type WorkspaceSettingsTab = "general" | "locations" | "workspaces";

function isMachineOnlineOrSim(machine: MachineFleetRecord): boolean {
  const main = machine.parts.find((p) => p.role === "main") ?? machine.parts[0];
  return main ? main.status === "online" || main.status === "simulated" : false;
}

export function WorkspaceSettingsView({
  initialTab = "general",
  activeWorkspace,
  workspaces,
  locations,
  machines,
  fragments,
  currentUser,
  onUpdateWorkspace,
  onDeleteWorkspace,
  onSelectWorkspace,
  onOpenCreateWorkspace,
  onAddLocation,
  onUpdateLocation,
  onDeleteLocation,
  onBackToFleet,
}: {
  readonly initialTab?: WorkspaceSettingsTab;
  readonly activeWorkspace: Workspace;
  readonly workspaces: readonly Workspace[];
  readonly locations: readonly LocationNode[];
  readonly machines: Readonly<Record<string, MachineFleetRecord>>;
  readonly fragments: readonly FragmentDefinition[];
  readonly currentUser: UserProfile | null;
  readonly onUpdateWorkspace: (workspaceId: string, next: Workspace) => void;
  readonly onDeleteWorkspace: (workspaceId: string) => void;
  readonly onSelectWorkspace: (workspaceId: string) => void;
  readonly onOpenCreateWorkspace: () => void;
  readonly onAddLocation: (input: { readonly name: string; readonly description?: string }) => void;
  readonly onUpdateLocation: (
    locationId: string,
    patch: { readonly name: string; readonly description?: string },
  ) => void;
  readonly onDeleteLocation: (locationId: string) => void;
  readonly onBackToFleet: () => void;
}) {
  const [activeTab, setActiveTab] = useState<WorkspaceSettingsTab>(initialTab);
  const [name, setName] = useState(activeWorkspace.name);
  const [slug, setSlug] = useState(activeWorkspace.slug);
  const [description, setDescription] = useState(activeWorkspace.description);
  const [defaultPhysics, setDefaultPhysics] = useState<PhysicsEngine>(
    activeWorkspace.defaultPhysicsEngine === "mujoco" ? "mujoco" : "kinematic",
  );
  const [defaultMotion, setDefaultMotion] = useState<"toppra" | "s_curve" | "smooth">(
    activeWorkspace.defaultMotionProfile,
  );
  const [generalSaved, setGeneralSaved] = useState(false);
  const [copiedId, setCopiedId] = useState(false);

  // Teams / Locations management state
  const [newLocName, setNewLocName] = useState("");
  const [newLocDesc, setNewLocDesc] = useState("");
  const [editingLocId, setEditingLocId] = useState<string | null>(null);
  const [editLocName, setEditLocName] = useState("");
  const [editLocDesc, setEditLocDesc] = useState("");
  const [locStatusMsg, setLocStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    setName(activeWorkspace.name);
    setSlug(activeWorkspace.slug);
    setDescription(activeWorkspace.description);
    setDefaultPhysics(activeWorkspace.defaultPhysicsEngine === "mujoco" ? "mujoco" : "kinematic");
    setDefaultMotion(activeWorkspace.defaultMotionProfile);
    setGeneralSaved(false);
    setEditingLocId(null);
    setLocStatusMsg(null);
    // Reset local form draft only when switching workspaces
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeWorkspace.id]);

  const wsLocations = locations.filter(
    (l) => l.workspaceId === activeWorkspace.id && l.parentId === null,
  );
  const wsMachines = Object.values(machines).filter((m) => m.workspaceId === activeWorkspace.id);
  const wsActiveMachineCount = wsMachines.filter(isMachineOnlineOrSim).length;
  void fragments;

  function handleCreateLocationSubmit(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = newLocName.trim();
    if (!trimmed) return;
    onAddLocation({
      name: trimmed,
      ...(newLocDesc.trim() ? { description: newLocDesc.trim() } : {}),
    });
    setNewLocName("");
    setNewLocDesc("");
    setLocStatusMsg(`Created team "${trimmed}"`);
  }

  function handleSaveLocationEdit(event: React.FormEvent, locationId: string) {
    event.preventDefault();
    const trimmed = editLocName.trim();
    if (!trimmed) return;
    onUpdateLocation(locationId, {
      name: trimmed,
      ...(editLocDesc.trim() ? { description: editLocDesc.trim() } : {}),
    });
    setEditingLocId(null);
    setLocStatusMsg(`Updated team "${trimmed}"`);
  }

  function handleSaveGeneral(event: React.FormEvent) {
    event.preventDefault();
    const cleanName = name.trim() || activeWorkspace.name;
    const cleanSlug = slugifyName(slug.trim() || cleanName);
    onUpdateWorkspace(activeWorkspace.id, {
      ...activeWorkspace,
      name: cleanName,
      slug: cleanSlug,
      description: description.trim(),
      defaultPhysicsEngine: defaultPhysics,
      defaultMotionProfile: defaultMotion,
    });
    setGeneralSaved(true);
  }

  const tabs: readonly {
    readonly id: WorkspaceSettingsTab;
    readonly label: string;
    readonly hint: string;
    readonly icon: typeof Settings;
  }[] = [
    {
      id: "general",
      label: "General",
      hint: "Name, slug & runtime defaults",
      icon: Settings,
    },
    {
      id: "locations",
      label: "Teams / Locations",
      hint: `${wsLocations.length} team${wsLocations.length === 1 ? "" : "s"}`,
      icon: FolderTree,
    },
    {
      id: "workspaces",
      label: "Workspaces",
      hint: `${workspaces.length} workspace${workspaces.length === 1 ? "" : "s"}`,
      icon: Building2,
    },
  ];

  return (
    <section
      aria-label="HIYELX Workspace Settings"
      className="flex min-h-0 flex-1 overflow-hidden bg-[#f6f8fb] text-slate-900"
    >
      {/* Left Settings Navigation (3 Clean Real Tabs) */}
      <aside className="flex w-[248px] shrink-0 flex-col border-r border-slate-200/80 bg-white p-4">
        <div className="border-b border-slate-100 pb-3.5">
          <p className="font-mono text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
            Workspace Settings
          </p>
          <h2 className="mt-0.5 truncate text-sm font-semibold text-slate-950">
            {activeWorkspace.name}
          </h2>
          <p className="mt-0.5 truncate font-mono text-[10.5px] text-slate-400">
            /{activeWorkspace.slug}
          </p>
        </div>

        <nav
          aria-label="Workspace settings sections"
          role="tablist"
          className="mt-3.5 flex-1 space-y-1"
        >
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                className={`flex w-full items-start gap-2.5 rounded-xl px-3 py-2.5 text-left transition ${
                  active
                    ? "bg-slate-900 text-white shadow-2xs"
                    : "text-slate-700 hover:bg-slate-100"
                }`}
              >
                <Icon
                  className={`mt-0.5 h-4 w-4 shrink-0 ${active ? "text-blue-400" : "text-slate-400"}`}
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <p className="text-xs font-semibold">{tab.label}</p>
                  <p
                    className={`mt-0.5 truncate text-[10.5px] ${
                      active ? "text-slate-300" : "text-slate-400"
                    }`}
                  >
                    {tab.hint}
                  </p>
                </div>
              </button>
            );
          })}
        </nav>

        {/* Honest Local-First Pre-Seed Info Card */}
        <div
          aria-label="Local-First Pre-Seed Edition"
          className="mt-4 rounded-2xl border border-slate-200/80 bg-slate-50/80 p-3.5"
        >
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-800">
            <WifiOff className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
            Local-First Pre-Seed Edition
          </div>
          <p className="mt-1 text-[10.5px] leading-relaxed text-slate-500">
            Owner:{" "}
            <span className="font-medium text-slate-700">
              {currentUser?.fullName ?? "Local Engineer"}
            </span>
            . {wsMachines.length} machine{wsMachines.length === 1 ? "" : "s"} running locally — no
            cloud seats or billing required.
          </p>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="min-w-0 flex-1 overflow-y-auto p-7">
        <div className="mx-auto max-w-[820px] space-y-6">
          {/* TAB 1: GENERAL */}
          {activeTab === "general" && (
            <>
              <div>
                <h1 className="text-xl font-semibold tracking-tight text-slate-950">
                  General Settings
                </h1>
                <p className="mt-1 text-xs text-slate-500">
                  Manage this workspace&apos;s identity and default simulation settings for new
                  machines.
                </p>
              </div>

              <form
                onSubmit={handleSaveGeneral}
                className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-2xs"
              >
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="ws-settings-name"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Workspace Name
                    </label>
                    <input
                      id="ws-settings-name"
                      type="text"
                      required
                      value={name}
                      onChange={(event) => {
                        setName(event.target.value);
                        setGeneralSaved(false);
                      }}
                      className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs text-slate-900 outline-none focus:border-blue-500 focus:bg-white"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="ws-settings-slug"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Workspace Slug
                    </label>
                    <div className="mt-1.5 flex items-center overflow-hidden rounded-xl border border-slate-200 bg-slate-50 focus-within:border-blue-500 focus-within:bg-white">
                      <span className="border-r border-slate-200 bg-slate-100 px-2.5 py-2 font-mono text-[11px] text-slate-500">
                        /
                      </span>
                      <input
                        id="ws-settings-slug"
                        type="text"
                        value={slug}
                        onChange={(event) => {
                          setSlug(event.target.value);
                          setGeneralSaved(false);
                        }}
                        className="min-w-0 flex-1 bg-transparent px-2.5 py-2 font-mono text-xs text-slate-900 outline-none"
                      />
                    </div>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="ws-settings-desc"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Description
                  </label>
                  <textarea
                    id="ws-settings-desc"
                    rows={2}
                    value={description}
                    onChange={(event) => {
                      setDescription(event.target.value);
                      setGeneralSaved(false);
                    }}
                    className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs text-slate-900 outline-none focus:border-blue-500 focus:bg-white"
                  />
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <label className="text-xs font-semibold text-slate-700">
                    Default Simulation Engine
                    <select
                      aria-label="Workspace default simulation engine"
                      value={defaultPhysics}
                      onChange={(event) => {
                        setDefaultPhysics(event.target.value as PhysicsEngine);
                        setGeneralSaved(false);
                      }}
                      className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-normal text-slate-900"
                    >
                      <option value="kinematic">HIYELX Pulse · 50 Hz (Fast Kinematic)</option>
                      <option value="mujoco">HIYELX Forge · 500 Hz (Rigid-Body Physics)</option>
                    </select>
                  </label>

                  <label className="text-xs font-semibold text-slate-700">
                    Default Motion Profile
                    <select
                      aria-label="Workspace default motion profile"
                      value={defaultMotion}
                      onChange={(event) => {
                        setDefaultMotion(event.target.value as "toppra" | "s_curve" | "smooth");
                        setGeneralSaved(false);
                      }}
                      className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-normal text-slate-900"
                    >
                      <option value="toppra">TOPP-RA Time-Optimal</option>
                      <option value="s_curve">S-Curve Jerk-Limited</option>
                      <option value="smooth">Minimum-Jerk Quintic</option>
                    </select>
                  </label>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
                  <div className="flex items-center gap-2 font-mono text-[11px] text-slate-500">
                    <span>ID: {activeWorkspace.id}</span>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard?.writeText(activeWorkspace.id);
                        setCopiedId(true);
                        setTimeout(() => setCopiedId(false), 1500);
                      }}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-0.5 text-[10px] text-slate-600 hover:bg-slate-50"
                    >
                      {copiedId ? (
                        <Check className="h-3 w-3 text-emerald-600" aria-hidden="true" />
                      ) : (
                        <Copy className="h-3 w-3" aria-hidden="true" />
                      )}
                      {copiedId ? "Copied" : "Copy ID"}
                    </button>
                  </div>

                  <div className="flex items-center gap-3">
                    {generalSaved && (
                      <span
                        role="status"
                        className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-emerald-700"
                      >
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                        Workspace settings saved
                      </span>
                    )}
                    <button
                      type="submit"
                      className="rounded-xl bg-slate-950 px-4 py-2 text-xs font-semibold text-white transition hover:bg-slate-800"
                    >
                      Save General Settings
                    </button>
                  </div>
                </div>
              </form>

              {/* Runtime Summary Card */}
              <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white px-5 py-4 shadow-2xs">
                <div className="flex items-center gap-3">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
                    <ShieldCheck className="h-4.5 w-4.5" aria-hidden="true" />
                  </div>
                  <div>
                    <h3 className="text-xs font-semibold text-slate-950">
                      Local-First Pre-Seed Edition
                    </h3>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      Single local owner ({currentUser?.email ?? "engineer@local.hiyelx"}) · Free
                      offline runtime with unlimited local machines &amp; 3D simulation.
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-3 font-mono text-[11px] text-slate-600">
                  <span className="rounded-lg bg-slate-100 px-2.5 py-1">
                    {wsLocations.length} team{wsLocations.length === 1 ? "" : "s"}
                  </span>
                  <span className="rounded-lg bg-emerald-50 px-2.5 py-1 text-emerald-700">
                    {wsActiveMachineCount}/{wsMachines.length} active
                  </span>
                </div>
              </div>

              {/* Danger Zone */}
              <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-rose-200/80 bg-rose-50/40 p-5">
                <div>
                  <h3 className="text-xs font-semibold text-rose-900">Delete Workspace</h3>
                  <p className="mt-0.5 text-[11px] text-rose-700/90">
                    {workspaces.length <= 1
                      ? "At least one workspace is required. Create another workspace before deleting this one."
                      : "Removes this workspace metadata from Studio. Local robot.yaml files on disk remain untouched."}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={workspaces.length <= 1}
                  onClick={() => onDeleteWorkspace(activeWorkspace.id)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-rose-300 bg-white px-3.5 py-2 text-xs font-semibold text-rose-700 transition hover:bg-rose-600 hover:text-white disabled:border-slate-200 disabled:text-slate-400 disabled:hover:bg-white"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Delete Workspace
                </button>
              </div>
            </>
          )}

          {/* TAB 2: TEAMS / LOCATIONS */}
          {activeTab === "locations" && (
            <>
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h1 className="text-xl font-semibold tracking-tight text-slate-950">
                    Teams / Locations ({wsLocations.length})
                  </h1>
                  <p className="mt-1 text-xs text-slate-500">
                    Group machines in <strong>{activeWorkspace.name}</strong> by team or lab cell.
                    Deleting a team safely reassigns its machines to another team.
                  </p>
                </div>
                {locStatusMsg && (
                  <span
                    role="status"
                    className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 font-mono text-[11px] font-semibold text-emerald-700"
                  >
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    {locStatusMsg}
                  </span>
                )}
              </div>

              {/* Add Team / Location Form */}
              <form
                onSubmit={handleCreateLocationSubmit}
                className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs"
              >
                <h2 className="text-xs font-semibold text-slate-900">Add Team / Location</h2>
                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-12">
                  <div className="sm:col-span-5">
                    <label
                      htmlFor="settings-loc-name"
                      className="block text-[11px] font-medium text-slate-600"
                    >
                      Location name
                    </label>
                    <input
                      id="settings-loc-name"
                      aria-label="Location name"
                      type="text"
                      required
                      value={newLocName}
                      onChange={(event) => setNewLocName(event.target.value)}
                      placeholder="e.g. Welding Team B"
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 outline-none focus:border-blue-500 focus:bg-white"
                    />
                  </div>
                  <div className="sm:col-span-5">
                    <label
                      htmlFor="settings-loc-desc"
                      className="block text-[11px] font-medium text-slate-600"
                    >
                      Description
                    </label>
                    <input
                      id="settings-loc-desc"
                      aria-label="Location description"
                      type="text"
                      value={newLocDesc}
                      onChange={(event) => setNewLocDesc(event.target.value)}
                      placeholder="Optional note"
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700 outline-none focus:border-blue-500 focus:bg-white"
                    />
                  </div>
                  <div className="flex items-end sm:col-span-2">
                    <button
                      type="submit"
                      className="inline-flex w-full items-center justify-center gap-1 rounded-xl bg-slate-950 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-blue-600"
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      Create
                    </button>
                  </div>
                </div>
              </form>

              {/* Team / Location Cards */}
              <div className="space-y-3">
                {wsLocations.map((loc) => {
                  const locMachines = wsMachines.filter((m) => m.locationId === loc.id);
                  const activeCount = locMachines.filter(isMachineOnlineOrSim).length;
                  const isEditing = editingLocId === loc.id;

                  return (
                    <div
                      key={loc.id}
                      className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs"
                    >
                      {isEditing ? (
                        <form
                          onSubmit={(event) => handleSaveLocationEdit(event, loc.id)}
                          className="space-y-3"
                        >
                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <div>
                              <label className="block text-[11px] font-medium text-slate-600">
                                Team / Location Name
                              </label>
                              <input
                                type="text"
                                aria-label={`Edit name for ${loc.name}`}
                                required
                                value={editLocName}
                                onChange={(event) => setEditLocName(event.target.value)}
                                className="mt-1 w-full rounded-xl border border-blue-400 bg-white px-3 py-1.5 text-xs font-medium text-slate-900 outline-none"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-medium text-slate-600">
                                Description
                              </label>
                              <input
                                type="text"
                                aria-label={`Edit description for ${loc.name}`}
                                value={editLocDesc}
                                onChange={(event) => setEditLocDesc(event.target.value)}
                                placeholder="Team note..."
                                className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-700 outline-none focus:border-blue-500 focus:bg-white"
                              />
                            </div>
                          </div>
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              aria-label="Cancel location edit"
                              onClick={() => setEditingLocId(null)}
                              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
                            >
                              <X className="h-3.5 w-3.5" aria-hidden="true" />
                              Cancel
                            </button>
                            <button
                              type="submit"
                              aria-label="Save location changes"
                              className="inline-flex items-center gap-1 rounded-xl bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
                            >
                              <Check className="h-3.5 w-3.5" aria-hidden="true" />
                              Save Changes
                            </button>
                          </div>
                        </form>
                      ) : (
                        <div className="flex flex-wrap items-start justify-between gap-4">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={`h-2 w-2 rounded-full ${
                                  activeCount > 0 ? "bg-emerald-500" : "bg-slate-300"
                                }`}
                              />
                              <h3 className="text-sm font-semibold text-slate-950">{loc.name}</h3>
                              <span className="font-mono text-[10.5px] text-slate-400">
                                /{loc.slug}
                              </span>
                              <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[10px] font-medium text-slate-600">
                                {activeCount} active / {locMachines.length} machine
                                {locMachines.length === 1 ? "" : "s"}
                              </span>
                            </div>
                            {loc.description && (
                              <p className="mt-1 text-xs text-slate-500">{loc.description}</p>
                            )}
                            {locMachines.length > 0 && (
                              <div className="mt-2.5 flex flex-wrap gap-1.5">
                                {locMachines.map((m) => (
                                  <span
                                    key={m.id}
                                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200/80 bg-slate-50 px-2 py-0.5 font-mono text-[10.5px] text-slate-700"
                                  >
                                    <span
                                      className={`h-1.5 w-1.5 rounded-full ${
                                        isMachineOnlineOrSim(m) ? "bg-emerald-500" : "bg-slate-400"
                                      }`}
                                    />
                                    {m.name}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>

                          <div className="flex shrink-0 items-center gap-1.5">
                            <button
                              type="button"
                              aria-label={`Edit location ${loc.name}`}
                              onClick={() => {
                                setEditingLocId(loc.id);
                                setEditLocName(loc.name);
                                setEditLocDesc(loc.description ?? "");
                              }}
                              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700"
                            >
                              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                              Edit
                            </button>
                            <button
                              type="button"
                              disabled={wsLocations.length <= 1}
                              aria-label={`Delete location ${loc.name}`}
                              onClick={() => {
                                onDeleteLocation(loc.id);
                                setLocStatusMsg(`Deleted team "${loc.name}"`);
                              }}
                              className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-white px-2.5 py-1.5 text-xs font-medium text-rose-600 transition hover:bg-rose-600 hover:text-white disabled:border-slate-200 disabled:text-slate-400 disabled:hover:bg-white"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              Delete
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          )}

          {/* TAB 3: WORKSPACES */}
          {activeTab === "workspaces" && (
            <>
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h1 className="text-xl font-semibold tracking-tight text-slate-950">
                    Workspaces ({workspaces.length})
                  </h1>
                  <p className="mt-1 text-xs text-slate-500">
                    Switch between local robotics workspaces or create a new one for a separate cell
                    or project.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onOpenCreateWorkspace}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-slate-950 px-4 py-2 text-xs font-semibold text-white transition hover:bg-slate-800"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  Create Workspace
                </button>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {workspaces.map((ws) => {
                  const isCurrent = ws.id === activeWorkspace.id;
                  const locCount = locations.filter(
                    (l) => l.workspaceId === ws.id && l.parentId === null,
                  ).length;
                  const machList = Object.values(machines).filter((m) => m.workspaceId === ws.id);
                  const activeMachCount = machList.filter(isMachineOnlineOrSim).length;

                  return (
                    <article
                      key={ws.id}
                      className={`flex flex-col justify-between rounded-2xl border bg-white p-5 shadow-2xs transition ${
                        isCurrent ? "border-blue-400 ring-1 ring-blue-100" : "border-slate-200"
                      }`}
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2.5">
                            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-900 text-white">
                              <Building2 className="h-4 w-4" aria-hidden="true" />
                            </div>
                            <div>
                              <h3 className="text-sm font-semibold text-slate-950">{ws.name}</h3>
                              <p className="font-mono text-[10.5px] text-slate-400">/{ws.slug}</p>
                            </div>
                          </div>
                          {isCurrent && (
                            <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-700">
                              ACTIVE
                            </span>
                          )}
                        </div>

                        {ws.description && (
                          <p className="mt-3 text-xs text-slate-500">{ws.description}</p>
                        )}

                        <div className="mt-4 flex flex-wrap items-center gap-2 font-mono text-[10.5px] text-slate-600">
                          <span className="inline-flex items-center gap-1 rounded-lg bg-slate-50 px-2 py-1">
                            <FolderTree className="h-3 w-3 text-blue-600" aria-hidden="true" />
                            {locCount} team{locCount === 1 ? "" : "s"}
                          </span>
                          <span className="rounded-lg bg-slate-50 px-2 py-1">
                            {machList.length} machine{machList.length === 1 ? "" : "s"}
                          </span>
                          <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2 py-1 text-emerald-700">
                            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                            {activeMachCount} active
                          </span>
                        </div>
                      </div>

                      <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3.5">
                        <span className="font-mono text-[10px] text-slate-400">Local-First</span>
                        {!isCurrent ? (
                          <button
                            type="button"
                            onClick={() => onSelectWorkspace(ws.id)}
                            className="rounded-lg bg-slate-900 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-slate-800"
                          >
                            Switch Workspace
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={onBackToFleet}
                            className="rounded-lg bg-blue-50 px-3 py-1.5 text-[11px] font-semibold text-blue-700 hover:bg-blue-600 hover:text-white"
                          >
                            Open Fleet Console →
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
