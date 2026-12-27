import { useEffect, useState } from "react";
import {
  ArrowLeft,
  Building2,
  Check,
  Copy,
  FolderTree,
  Pencil,
  Plus,
  Settings,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import type { PhysicsEngine } from "@hiyelx/config-engine";
import {
  addOrUpdateWorkspaceMember,
  getMemberEffectiveTeamIds,
  isWorkspaceAdminRole,
  normalizeUsername,
  removeWorkspaceMember,
  slugifyName,
  type FragmentDefinition,
  type LocationNode,
  type MachineFleetRecord,
  type RbacRole,
  type UserProfile,
  type Workspace,
  type WorkspaceMember,
} from "@hiyelx/workspace-engine";

export type WorkspaceSettingsTab = "general" | "locations" | "members" | "workspaces";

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

  // Teams management state
  const [newLocName, setNewLocName] = useState("");
  const [newLocDesc, setNewLocDesc] = useState("");
  const [editingLocId, setEditingLocId] = useState<string | null>(null);
  const [editLocName, setEditLocName] = useState("");
  const [editLocDesc, setEditLocDesc] = useState("");
  const [locStatusMsg, setLocStatusMsg] = useState<string | null>(null);

  // Members & Team RBAC state
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteUsername, setInviteUsername] = useState("");
  const [inviteName, setInviteName] = useState("");
  const [inviteRole, setInviteRole] = useState<RbacRole>("robotics_engineer");
  const [inviteAllTeams, setInviteAllTeams] = useState(false);
  const [inviteTeamIds, setInviteTeamIds] = useState<readonly string[]>([]);
  const [memberStatusMsg, setMemberStatusMsg] = useState<string | null>(null);
  const [memberErrorMsg, setMemberErrorMsg] = useState<string | null>(null);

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
      hint: "Identity, slug & runtime defaults",
      icon: Settings,
    },
    {
      id: "locations",
      label: "Teams",
      hint: `${wsLocations.length} team${wsLocations.length === 1 ? "" : "s"} · machine boundaries`,
      icon: FolderTree,
    },
    {
      id: "members",
      label: "Members & Access",
      hint: `${activeWorkspace.members.length} member${activeWorkspace.members.length === 1 ? "" : "s"} · team RBAC`,
      icon: Users,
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
      className="flex min-h-0 flex-1 overflow-hidden bg-[#f4f5f6] text-[#111317]"
    >
      {/* Left Workspace Settings Rail */}
      <aside className="flex w-[256px] shrink-0 flex-col border-r border-[#e2e5e9] bg-white">
        <div className="border-b border-[#eceef1] px-4 py-4">
          <p className="font-mono text-[10px] font-semibold tracking-[0.12em] text-slate-400 uppercase">
            Workspace Settings
          </p>
          <h2 className="mt-1 truncate text-sm font-semibold text-[#111317]">
            {activeWorkspace.name}
          </h2>
          <p className="mt-0.5 truncate font-mono text-[10.5px] text-slate-400">
            app.hiyelx.com/w/{activeWorkspace.slug}
          </p>
        </div>

        <nav
          aria-label="Workspace settings sections"
          role="tablist"
          className="flex-1 space-y-1 p-3"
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
                className={`flex w-full items-start gap-2.5 rounded-lg px-3 py-2 text-left transition ${
                  active
                    ? "bg-[#111317] text-white"
                    : "text-slate-700 hover:bg-[#f4f5f6] hover:text-[#111317]"
                }`}
              >
                <Icon
                  className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${active ? "text-slate-300" : "text-slate-400"}`}
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <p className="text-xs font-semibold">{tab.label}</p>
                  <p className="mt-0.5 truncate text-[10.5px] text-slate-400">{tab.hint}</p>
                </div>
              </button>
            );
          })}
        </nav>

        <div className="mt-auto space-y-2 border-t border-[#eceef1] p-3">
          <div
            aria-label="Local-First Pre-Seed Edition"
            className="rounded-lg border border-[#eceef1] bg-[#fafafa] px-3 py-2.5"
          >
            <p className="font-mono text-[9.5px] font-semibold tracking-wider text-slate-500 uppercase">
              Local-First Pre-Seed Edition
            </p>
            <p className="mt-1 text-[10.5px] leading-relaxed text-slate-500">
              Owner:{" "}
              <span className="font-medium text-[#111317]">
                {currentUser?.fullName ?? "Local Engineer"}
              </span>{" "}
              · {wsMachines.length} machine{wsMachines.length === 1 ? "" : "s"}
            </p>
          </div>
          <button
            type="button"
            onClick={onBackToFleet}
            className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-slate-600 transition hover:bg-[#f4f5f6] hover:text-[#111317]"
          >
            <ArrowLeft className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
            Back to Workspace
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="min-w-0 flex-1 overflow-y-auto px-8 py-7">
        <div className="mx-auto max-w-[820px] space-y-6">
          {/* TAB 1: GENERAL */}
          {activeTab === "general" && (
            <>
              <div className="border-b border-[#e2e5e9] pb-4">
                <p className="font-mono text-[10px] font-semibold tracking-[0.12em] text-slate-400 uppercase">
                  Workspace · Organization Configuration
                </p>
                <h1 className="mt-1 text-xl font-semibold tracking-tight text-[#111317]">
                  General Settings
                </h1>
                <p className="mt-1 text-xs text-slate-500">
                  Workspace identity and default runtime policies for all Teams and Machines inside
                  this organization. Personal identity lives under Account Settings.
                </p>
              </div>

              <form
                onSubmit={handleSaveGeneral}
                className="space-y-4 rounded-xl border border-[#e2e5e9] bg-white p-6"
              >
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="ws-settings-name"
                      className="block text-[11px] font-semibold text-slate-700"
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
                      className="mt-1.5 w-full rounded-lg border border-[#d6dae0] bg-[#fafafa] px-3 py-2 text-xs text-[#111317] outline-none focus:border-[#111317] focus:bg-white"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="ws-settings-slug"
                      className="block text-[11px] font-semibold text-slate-700"
                    >
                      Workspace URL Slug
                    </label>
                    <div className="mt-1.5 flex items-center overflow-hidden rounded-lg border border-[#d6dae0] bg-[#fafafa] focus-within:border-[#111317] focus-within:bg-white">
                      <span className="border-r border-[#e2e5e9] bg-[#f4f5f6] px-2.5 py-2 font-mono text-[10.5px] text-slate-500">
                        app.hiyelx.com/w/
                      </span>
                      <input
                        id="ws-settings-slug"
                        type="text"
                        value={slug}
                        onChange={(event) => {
                          setSlug(event.target.value);
                          setGeneralSaved(false);
                        }}
                        className="min-w-0 flex-1 bg-transparent px-2.5 py-2 font-mono text-xs text-[#111317] outline-none"
                      />
                    </div>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="ws-settings-desc"
                    className="block text-[11px] font-semibold text-slate-700"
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
                    className="mt-1.5 w-full rounded-lg border border-[#d6dae0] bg-[#fafafa] px-3 py-2 text-xs text-[#111317] outline-none focus:border-[#111317] focus:bg-white"
                  />
                </div>

                <div className="space-y-2.5 border-t border-[#eceef1] pt-4">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="ws-sim-engine-select"
                      className="text-[11px] font-semibold text-slate-700"
                    >
                      Workspace Simulation Engine
                    </label>
                    <span className="font-mono text-[10px] text-slate-400">
                      SINGLE SOURCE OF TRUTH · ALL MACHINES INHERIT
                    </span>
                  </div>
                  <div
                    role="radiogroup"
                    aria-label="Workspace default simulation engine"
                    className="grid grid-cols-1 gap-2.5 sm:grid-cols-2"
                  >
                    {(
                      [
                        {
                          id: "kinematic" as const,
                          name: "HIYELX Pulse",
                          spec: "50 HZ · KINEMATIC",
                          detail: "Instant zero-setup local twin, FK/IK, and Python SDK loopback.",
                        },
                        {
                          id: "mujoco" as const,
                          name: "HIYELX Forge",
                          spec: "500 HZ · RIGID-BODY",
                          detail: "Full rigid-body contact dynamics, payload mass & torque limits.",
                        },
                      ] as const
                    ).map((eng) => {
                      const checked =
                        (defaultPhysics === "mujoco" ? "mujoco" : "kinematic") === eng.id;
                      return (
                        <button
                          key={eng.id}
                          type="button"
                          role="radio"
                          aria-checked={checked}
                          onClick={() => {
                            setDefaultPhysics(eng.id);
                            setGeneralSaved(false);
                          }}
                          className={`rounded-lg border p-3 text-left transition ${
                            checked
                              ? "border-[#111317] bg-[#fafafa] ring-1 ring-[#111317]"
                              : "border-[#e2e5e9] bg-white hover:border-slate-400"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-[#111317]">{eng.name}</span>
                            <span
                              className={`rounded px-1.5 py-0.5 font-mono text-[9.5px] font-semibold ${
                                checked
                                  ? "bg-[#111317] text-white"
                                  : "bg-[#f4f5f6] text-slate-500"
                              }`}
                            >
                              {eng.spec}
                            </span>
                          </div>
                          <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
                            {eng.detail}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <label className="text-[11px] font-semibold text-slate-700">
                    Default Motion Profile
                    <select
                      aria-label="Workspace default motion profile"
                      value={defaultMotion}
                      onChange={(event) => {
                        setDefaultMotion(event.target.value as "toppra" | "s_curve" | "smooth");
                        setGeneralSaved(false);
                      }}
                      className="mt-1.5 w-full rounded-lg border border-[#d6dae0] bg-[#fafafa] px-3 py-2 text-xs font-normal text-[#111317] outline-none focus:border-[#111317] focus:bg-white"
                    >
                      <option value="toppra">TOPP-RA Time-Optimal</option>
                      <option value="s_curve">S-Curve Jerk-Limited</option>
                      <option value="smooth">Minimum-Jerk Quintic</option>
                    </select>
                  </label>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#eceef1] pt-4">
                  <div className="flex items-center gap-2 font-mono text-[11px] text-slate-500">
                    <span>ID: {activeWorkspace.id}</span>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard?.writeText(activeWorkspace.id);
                        setCopiedId(true);
                        setTimeout(() => setCopiedId(false), 1500);
                      }}
                      className="inline-flex items-center gap-1 rounded border border-[#d6dae0] px-2 py-0.5 text-[10px] text-slate-600 hover:bg-[#f4f5f6]"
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
                      className="rounded-lg bg-[#111317] px-4 py-2 text-xs font-semibold text-white transition hover:bg-slate-800"
                    >
                      Save General Settings
                    </button>
                  </div>
                </div>
              </form>

              {/* Runtime Summary Plate */}
              <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#e2e5e9] bg-white px-5 py-4">
                <div className="flex items-center gap-3">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#f4f5f6] text-[#111317]">
                    <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <div>
                    <h3 className="text-xs font-semibold text-[#111317]">
                      Local-First Pre-Seed Workspace
                    </h3>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      Runs offline on local loopback with full 3D simulation, Python SDK, and
                      determinism gates.
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 font-mono text-[10.5px] text-slate-600">
                  <span className="rounded bg-[#f4f5f6] px-2 py-1">
                    {wsLocations.length} team{wsLocations.length === 1 ? "" : "s"}
                  </span>
                  <span className="rounded bg-emerald-50 px-2 py-1 text-emerald-700">
                    {wsActiveMachineCount}/{wsMachines.length} active
                  </span>
                </div>
              </div>

              {/* Danger Zone */}
              <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-rose-200 bg-rose-50/30 p-5">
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
                  className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-white px-3.5 py-2 text-xs font-semibold text-rose-700 transition hover:bg-rose-600 hover:text-white disabled:border-[#e2e5e9] disabled:text-slate-400 disabled:hover:bg-white"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Delete Workspace
                </button>
              </div>
            </>
          )}

          {/* TAB 2: TEAMS */}
          {activeTab === "locations" && (
            <>
              <div className="flex flex-wrap items-end justify-between gap-3 border-b border-[#e2e5e9] pb-4">
                <div>
                  <p className="font-mono text-[10px] font-semibold tracking-[0.12em] text-slate-400 uppercase">
                    Workspace · Team Boundaries
                  </p>
                  <h1 className="mt-1 text-xl font-semibold tracking-tight text-[#111317]">
                    Teams ({wsLocations.length})
                  </h1>
                  <p className="mt-1 text-xs text-slate-500">
                    Organize machines in <strong>{activeWorkspace.name}</strong> by engineering
                    team or robotics cell. Deleting a team reassigns its machines safely.
                  </p>
                </div>
                {locStatusMsg && (
                  <span
                    role="status"
                    className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 font-mono text-[11px] font-semibold text-emerald-700"
                  >
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    {locStatusMsg}
                  </span>
                )}
              </div>

              {/* Add Team Form */}
              <form
                onSubmit={handleCreateLocationSubmit}
                className="rounded-xl border border-[#e2e5e9] bg-white p-5"
              >
                <h2 className="text-xs font-semibold text-[#111317]">Create Team</h2>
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
                      placeholder="e.g. Manipulation Cell A"
                      className="mt-1 w-full rounded-lg border border-[#d6dae0] bg-[#fafafa] px-3 py-2 text-xs text-[#111317] outline-none focus:border-[#111317] focus:bg-white"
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
                      placeholder="Optional team scope"
                      className="mt-1 w-full rounded-lg border border-[#d6dae0] bg-[#fafafa] px-3 py-2 text-xs text-slate-700 outline-none focus:border-[#111317] focus:bg-white"
                    />
                  </div>
                  <div className="flex items-end sm:col-span-2">
                    <button
                      type="submit"
                      className="inline-flex w-full items-center justify-center gap-1 rounded-lg bg-[#111317] px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-slate-800"
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      Create
                    </button>
                  </div>
                </div>
              </form>

              {/* Team Cards */}
              <div className="space-y-3">
                {wsLocations.map((loc) => {
                  const locMachines = wsMachines.filter((m) => m.locationId === loc.id);
                  const activeCount = locMachines.filter(isMachineOnlineOrSim).length;
                  const isEditing = editingLocId === loc.id;

                  return (
                    <div
                      key={loc.id}
                      className="rounded-xl border border-[#e2e5e9] bg-white p-5"
                    >
                      {isEditing ? (
                        <form
                          onSubmit={(event) => handleSaveLocationEdit(event, loc.id)}
                          className="space-y-3"
                        >
                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <div>
                              <label className="block text-[11px] font-medium text-slate-600">
                                Team Name
                              </label>
                              <input
                                type="text"
                                aria-label={`Edit name for ${loc.name}`}
                                required
                                value={editLocName}
                                onChange={(event) => setEditLocName(event.target.value)}
                                className="mt-1 w-full rounded-lg border border-[#111317] bg-white px-3 py-1.5 text-xs font-medium text-[#111317] outline-none"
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
                                placeholder="Team scope..."
                                className="mt-1 w-full rounded-lg border border-[#d6dae0] bg-[#fafafa] px-3 py-1.5 text-xs text-slate-700 outline-none focus:border-[#111317] focus:bg-white"
                              />
                            </div>
                          </div>
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              aria-label="Cancel location edit"
                              onClick={() => setEditingLocId(null)}
                              className="inline-flex items-center gap-1 rounded-lg border border-[#d6dae0] bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-[#f4f5f6]"
                            >
                              <X className="h-3.5 w-3.5" aria-hidden="true" />
                              Cancel
                            </button>
                            <button
                              type="submit"
                              aria-label="Save location changes"
                              className="inline-flex items-center gap-1 rounded-lg bg-[#111317] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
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
                              <h3 className="text-sm font-semibold text-[#111317]">{loc.name}</h3>
                              <span className="font-mono text-[10.5px] text-slate-400">
                                /{loc.slug}
                              </span>
                              <span className="rounded bg-[#f4f5f6] px-2 py-0.5 font-mono text-[10px] font-medium text-slate-600">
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
                                    className="inline-flex items-center gap-1.5 rounded border border-[#e2e5e9] bg-[#fafafa] px-2 py-0.5 font-mono text-[10.5px] text-slate-700"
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
                              className="inline-flex items-center gap-1 rounded-lg border border-[#d6dae0] bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:border-[#111317] hover:text-[#111317]"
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
                              className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-xs font-medium text-rose-600 transition hover:bg-rose-600 hover:text-white disabled:border-[#e2e5e9] disabled:text-slate-400 disabled:hover:bg-white"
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

          {/* TAB 3: MEMBERS & TEAM RBAC */}
          {activeTab === "members" && (
            <>
              <div className="flex flex-wrap items-end justify-between gap-3 border-b border-[#e2e5e9] pb-4">
                <div>
                  <p className="font-mono text-[10px] font-semibold tracking-[0.12em] text-slate-400 uppercase">
                    Workspace · Team-Scoped RBAC
                  </p>
                  <h1 className="mt-1 text-xl font-semibold tracking-tight text-[#111317]">
                    Members &amp; Access ({activeWorkspace.members.length})
                  </h1>
                  <p className="mt-1 text-xs text-slate-500">
                    Machines belong strictly to <strong>{activeWorkspace.name}</strong>. Owners and
                    Admins see all Teams; Engineers, Operators, and Viewers see only the Teams
                    assigned to them.
                  </p>
                </div>
                {memberStatusMsg && (
                  <span
                    role="status"
                    className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 font-mono text-[11px] font-semibold text-emerald-700"
                  >
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    {memberStatusMsg}
                  </span>
                )}
              </div>

              {memberErrorMsg && (
                <div
                  role="alert"
                  className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs text-rose-700"
                >
                  {memberErrorMsg}
                </div>
              )}

              <form
                aria-label="Add workspace member form"
                onSubmit={(event) => {
                  event.preventDefault();
                  setMemberErrorMsg(null);
                  const cleanEmail = inviteEmail.trim().toLowerCase();
                  if (!cleanEmail.includes("@")) {
                    setMemberErrorMsg("Please enter a valid member email address.");
                    return;
                  }
                  const cleanHandle = normalizeUsername(
                    inviteUsername.trim() || cleanEmail.split("@")[0] || "member",
                  );
                  const resolvedName =
                    inviteName.trim() ||
                    cleanHandle
                      .replace(/[-_]+/g, " ")
                      .replace(/\b\w/g, (c) => c.toUpperCase());
                  const adminRole = isWorkspaceAdminRole(inviteRole);
                  const effectiveTeams =
                    adminRole || inviteAllTeams
                      ? wsLocations.map((t) => t.id)
                      : inviteTeamIds.length > 0
                        ? inviteTeamIds
                        : wsLocations[0]
                          ? [wsLocations[0].id]
                          : [];

                  const newMember: WorkspaceMember = {
                    userId: `usr-member-${slugifyName(cleanHandle)}-${Date.now().toString(36).slice(-3)}`,
                    username: cleanHandle,
                    fullName: resolvedName,
                    email: cleanEmail,
                    role: inviteRole,
                    locationScopeId: adminRole || inviteAllTeams ? null : (effectiveTeams[0] ?? null),
                    teamIds: adminRole || inviteAllTeams ? [] : effectiveTeams,
                    allTeamsAccess: adminRole || inviteAllTeams,
                  };
                  onUpdateWorkspace(
                    activeWorkspace.id,
                    addOrUpdateWorkspaceMember(activeWorkspace, newMember),
                  );
                  setInviteEmail("");
                  setInviteUsername("");
                  setInviteName("");
                  setInviteTeamIds([]);
                  setMemberStatusMsg(`Added @${cleanHandle} (${inviteRole})`);
                }}
                className="space-y-3 rounded-xl border border-[#e2e5e9] bg-white p-5"
              >
                <div className="flex items-center gap-2">
                  <UserPlus className="h-3.5 w-3.5 text-[#2563eb]" aria-hidden="true" />
                  <h2 className="text-xs font-semibold text-[#111317]">Add Member to Workspace</h2>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                  <div className="sm:col-span-4">
                    <label
                      htmlFor="member-invite-email"
                      className="block text-[11px] font-medium text-slate-600"
                    >
                      Email
                    </label>
                    <input
                      id="member-invite-email"
                      type="email"
                      required
                      value={inviteEmail}
                      onChange={(e) => setInviteEmail(e.target.value)}
                      placeholder="engineer@company.com"
                      className="mt-1 w-full rounded-lg border border-[#d6dae0] bg-[#fafafa] px-3 py-1.5 text-xs text-[#111317] outline-none focus:border-[#111317] focus:bg-white"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label
                      htmlFor="member-invite-username"
                      className="block text-[11px] font-medium text-slate-600"
                    >
                      @Username
                    </label>
                    <input
                      id="member-invite-username"
                      type="text"
                      value={inviteUsername}
                      onChange={(e) => setInviteUsername(e.target.value.toLowerCase())}
                      placeholder="selin"
                      className="mt-1 w-full rounded-lg border border-[#d6dae0] bg-[#fafafa] px-3 py-1.5 font-mono text-xs text-[#111317] outline-none focus:border-[#111317] focus:bg-white"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label
                      htmlFor="member-invite-role"
                      className="block text-[11px] font-medium text-slate-600"
                    >
                      Role
                    </label>
                    <select
                      id="member-invite-role"
                      value={inviteRole}
                      onChange={(e) => setInviteRole(e.target.value as RbacRole)}
                      className="mt-1 w-full rounded-lg border border-[#d6dae0] bg-[#fafafa] px-2.5 py-1.5 text-xs text-[#111317] outline-none focus:border-[#111317] focus:bg-white"
                    >
                      <option value="workspace_owner">Owner (All Teams)</option>
                      <option value="workspace_admin">Admin (All Teams)</option>
                      <option value="robotics_engineer">Robotics Engineer</option>
                      <option value="fleet_operator">Fleet Operator</option>
                      <option value="viewer">Read-Only Viewer</option>
                    </select>
                  </div>
                  <div className="flex items-end sm:col-span-2">
                    <button
                      type="submit"
                      className="inline-flex w-full items-center justify-center gap-1 rounded-lg bg-[#111317] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-slate-800"
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      Add
                    </button>
                  </div>
                </div>

                {!isWorkspaceAdminRole(inviteRole) && (
                  <div className="flex flex-wrap items-center gap-2 border-t border-[#eceef1] pt-2.5 text-[11px]">
                    <span className="font-mono text-[10px] font-semibold tracking-wider text-slate-500 uppercase">
                      Allowed Teams:
                    </span>
                    <label className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-[#d6dae0] bg-[#fafafa] px-2 py-0.5 text-[11px]">
                      <input
                        type="checkbox"
                        checked={inviteAllTeams}
                        onChange={(e) => setInviteAllTeams(e.target.checked)}
                      />
                      All Teams
                    </label>
                    {!inviteAllTeams &&
                      wsLocations.map((team) => {
                        const checked = inviteTeamIds.includes(team.id);
                        return (
                          <label
                            key={team.id}
                            className={`inline-flex cursor-pointer items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] ${
                              checked
                                ? "border-[#111317] bg-[#111317] text-white"
                                : "border-[#d6dae0] bg-white text-slate-700"
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setInviteTeamIds((prev) =>
                                  prev.includes(team.id)
                                    ? prev.filter((id) => id !== team.id)
                                    : [...prev, team.id],
                                )
                              }
                              className="sr-only"
                            />
                            {team.name}
                          </label>
                        );
                      })}
                  </div>
                )}
              </form>

              <div className="space-y-2.5">
                {activeWorkspace.members.map((member) => {
                  const isAdmin = isWorkspaceAdminRole(member.role);
                  const effectiveTeamIds = new Set(getMemberEffectiveTeamIds(member, wsLocations));
                  return (
                    <div
                      key={member.userId}
                      aria-label={`Workspace member ${member.email}`}
                      className="rounded-xl border border-[#e2e5e9] bg-white p-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-semibold text-[#111317]">
                              {member.fullName}
                            </span>
                            {member.username && (
                              <span className="font-mono text-[10.5px] text-[#2563eb]">
                                @{member.username}
                              </span>
                            )}
                            <span className="font-mono text-[10.5px] text-slate-400">
                              {member.email}
                            </span>
                          </div>
                          <p className="mt-1 font-mono text-[10px] text-slate-500">
                            {isAdmin || member.allTeamsAccess
                              ? `Full workspace access (${wsLocations.length} team${wsLocations.length === 1 ? "" : "s"})`
                              : `Scoped to ${effectiveTeamIds.size} of ${wsLocations.length} team(s)`}
                          </p>
                        </div>

                        <div className="flex items-center gap-2">
                          <select
                            aria-label={`Role for ${member.email}`}
                            value={member.role}
                            onChange={(e) => {
                              const nextRole = e.target.value as RbacRole;
                              const nextAdmin = isWorkspaceAdminRole(nextRole);
                              onUpdateWorkspace(
                                activeWorkspace.id,
                                addOrUpdateWorkspaceMember(activeWorkspace, {
                                  ...member,
                                  role: nextRole,
                                  allTeamsAccess: nextAdmin ? true : (member.allTeamsAccess ?? false),
                                }),
                              );
                              setMemberStatusMsg(`Updated role for ${member.email}`);
                            }}
                            className="rounded-lg border border-[#d6dae0] bg-[#fafafa] px-2.5 py-1 text-[11px] font-medium text-[#111317]"
                          >
                            <option value="workspace_owner">Owner</option>
                            <option value="workspace_admin">Admin</option>
                            <option value="robotics_engineer">Engineer</option>
                            <option value="fleet_operator">Operator</option>
                            <option value="viewer">Viewer</option>
                          </select>

                          <button
                            type="button"
                            aria-label={`Remove member ${member.email}`}
                            onClick={() => {
                              setMemberErrorMsg(null);
                              const res = removeWorkspaceMember(activeWorkspace, member.userId);
                              if (!res.ok) {
                                setMemberErrorMsg(res.error);
                                return;
                              }
                              onUpdateWorkspace(activeWorkspace.id, res.workspace);
                              setMemberStatusMsg(`Removed ${member.email}`);
                            }}
                            className="rounded-lg border border-rose-200 bg-white p-1.5 text-rose-600 transition hover:bg-rose-600 hover:text-white"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>

                      {!isAdmin && wsLocations.length > 0 && (
                        <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-[#eceef1] pt-2.5">
                          <span className="font-mono text-[9.5px] font-semibold tracking-wider text-slate-400 uppercase">
                            Teams:
                          </span>
                          {wsLocations.map((team) => {
                            const granted = effectiveTeamIds.has(team.id);
                            return (
                              <button
                                key={team.id}
                                type="button"
                                aria-pressed={granted}
                                aria-label={`Toggle team ${team.name} for ${member.email}`}
                                onClick={() => {
                                  const nextSet = new Set(effectiveTeamIds);
                                  if (granted) {
                                    nextSet.delete(team.id);
                                  } else {
                                    nextSet.add(team.id);
                                  }
                                  const nextIds = Array.from(nextSet);
                                  onUpdateWorkspace(
                                    activeWorkspace.id,
                                    addOrUpdateWorkspaceMember(activeWorkspace, {
                                      ...member,
                                      allTeamsAccess: false,
                                      teamIds: nextIds,
                                      locationScopeId: nextIds[0] ?? null,
                                    }),
                                  );
                                  setMemberStatusMsg(`Updated team scope for ${member.email}`);
                                }}
                                className={`rounded-md border px-2 py-0.5 text-[10.5px] font-medium transition ${
                                  granted
                                    ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                                    : "border-[#e2e5e9] bg-[#fafafa] text-slate-500 hover:border-slate-400"
                                }`}
                              >
                                {granted ? "✓ " : "+ "}
                                {team.name}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          )}

          {/* TAB 4: WORKSPACES */}
          {activeTab === "workspaces" && (
            <>
              <div className="flex flex-wrap items-end justify-between gap-3 border-b border-[#e2e5e9] pb-4">
                <div>
                  <p className="font-mono text-[10px] font-semibold tracking-[0.12em] text-slate-400 uppercase">
                    Organizations
                  </p>
                  <h1 className="mt-1 text-xl font-semibold tracking-tight text-[#111317]">
                    Workspaces ({workspaces.length})
                  </h1>
                  <p className="mt-1 text-xs text-slate-500">
                    Switch between engineering workspaces or create a new isolated organization.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onOpenCreateWorkspace}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#111317] px-4 py-2 text-xs font-semibold text-white transition hover:bg-slate-800"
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
                      className={`flex flex-col justify-between rounded-xl border bg-white p-5 transition ${
                        isCurrent ? "border-[#111317]" : "border-[#e2e5e9]"
                      }`}
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2.5">
                            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#111317] text-white">
                              <Building2 className="h-4 w-4" aria-hidden="true" />
                            </div>
                            <div>
                              <h3 className="text-sm font-semibold text-[#111317]">{ws.name}</h3>
                              <p className="font-mono text-[10.5px] text-slate-400">
                                app.hiyelx.com/w/{ws.slug}
                              </p>
                            </div>
                          </div>
                          {isCurrent && (
                            <span className="rounded bg-[#111317] px-2 py-0.5 font-mono text-[9.5px] font-semibold text-white">
                              ACTIVE
                            </span>
                          )}
                        </div>

                        {ws.description && (
                          <p className="mt-3 text-xs text-slate-500">{ws.description}</p>
                        )}

                        <div className="mt-4 flex flex-wrap items-center gap-2 font-mono text-[10.5px] text-slate-600">
                          <span className="rounded bg-[#f4f5f6] px-2 py-1">
                            {locCount} team{locCount === 1 ? "" : "s"}
                          </span>
                          <span className="rounded bg-[#f4f5f6] px-2 py-1">
                            {machList.length} machine{machList.length === 1 ? "" : "s"}
                          </span>
                          <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-2 py-1 text-emerald-700">
                            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                            {activeMachCount} active
                          </span>
                        </div>
                      </div>

                      <div className="mt-4 flex items-center justify-between border-t border-[#eceef1] pt-3.5">
                        <span className="font-mono text-[10px] text-slate-400">LOCAL-FIRST</span>
                        {!isCurrent ? (
                          <button
                            type="button"
                            onClick={() => onSelectWorkspace(ws.id)}
                            className="rounded-lg bg-[#111317] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-slate-800"
                          >
                            Switch Workspace
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={onBackToFleet}
                            className="rounded-lg border border-[#d6dae0] bg-[#fafafa] px-3 py-1.5 text-[11px] font-semibold text-[#111317] hover:bg-[#111317] hover:text-white"
                          >
                            Open Workspace →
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
