import { useEffect, useState } from "react";
import {
  Building2,
  Check,
  Copy,
  CreditCard,
  FolderTree,
  Globe,
  Lock,
  Plus,
  Receipt,
  Settings,
  ShieldCheck,
  Sparkles,
  Trash2,
  Users,
  WifiOff,
} from "lucide-react";
import type { PhysicsEngine } from "@hiyelx/config-engine";
import {
  slugifyName,
  type DataRegion,
  type FragmentDefinition,
  type LocationNode,
  type MachineFleetRecord,
  type UserProfile,
  type Workspace,
  type WorkspaceBillingProfile,
} from "@hiyelx/workspace-engine";

export type WorkspaceSettingsTab = "general" | "billing" | "members" | "workspaces";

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
  readonly onBackToFleet: () => void;
}) {
  const [activeTab, setActiveTab] = useState<WorkspaceSettingsTab>(initialTab);
  const [name, setName] = useState(activeWorkspace.name);
  const [slug, setSlug] = useState(activeWorkspace.slug);
  const [description, setDescription] = useState(activeWorkspace.description);
  const [dataRegion, setDataRegion] = useState<DataRegion>(activeWorkspace.dataRegion);
  const [defaultPhysics, setDefaultPhysics] = useState<PhysicsEngine>(
    activeWorkspace.defaultPhysicsEngine,
  );
  const [defaultMotion, setDefaultMotion] = useState<"toppra" | "s_curve" | "smooth">(
    activeWorkspace.defaultMotionProfile,
  );
  const [generalSaved, setGeneralSaved] = useState(false);
  const [copiedId, setCopiedId] = useState(false);

  // Billing state
  const [billingEmail, setBillingEmail] = useState(activeWorkspace.billing.billingEmail);
  const [companyName, setCompanyName] = useState(activeWorkspace.billing.companyName);
  const [taxId, setTaxId] = useState(activeWorkspace.billing.taxId);
  const [country, setCountry] = useState(activeWorkspace.billing.country);
  const [billingSaved, setBillingSaved] = useState(false);

  // Post-seed invite preview input (locked)
  const [inviteEmailPreview, setInviteEmailPreview] = useState("");

  useEffect(() => {
    setName(activeWorkspace.name);
    setSlug(activeWorkspace.slug);
    setDescription(activeWorkspace.description);
    setDataRegion(activeWorkspace.dataRegion);
    setDefaultPhysics(activeWorkspace.defaultPhysicsEngine);
    setDefaultMotion(activeWorkspace.defaultMotionProfile);
    setBillingEmail(activeWorkspace.billing.billingEmail);
    setCompanyName(activeWorkspace.billing.companyName);
    setTaxId(activeWorkspace.billing.taxId);
    setCountry(activeWorkspace.billing.country);
    setGeneralSaved(false);
    setBillingSaved(false);
    // Only reset local form draft & saved confirmation when switching to another workspace
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeWorkspace.id]);

  const wsLocations = locations.filter((l) => l.workspaceId === activeWorkspace.id);
  const wsMachines = Object.values(machines).filter((m) => m.workspaceId === activeWorkspace.id);
  const wsProjectCount = wsMachines.reduce((sum, m) => sum + m.projectIds.length, 0);
  const wsPartCount = wsMachines.reduce((sum, m) => sum + m.parts.length, 0);
  const wsFragments = fragments.filter((f) => f.workspaceId === activeWorkspace.id);

  function handleSaveGeneral(event: React.FormEvent) {
    event.preventDefault();
    const cleanName = name.trim() || activeWorkspace.name;
    const cleanSlug = slugifyName(slug.trim() || cleanName);
    onUpdateWorkspace(activeWorkspace.id, {
      ...activeWorkspace,
      name: cleanName,
      slug: cleanSlug,
      description: description.trim(),
      dataRegion,
      defaultPhysicsEngine: defaultPhysics,
      defaultMotionProfile: defaultMotion,
    });
    setGeneralSaved(true);
  }

  function handleSaveBilling(event: React.FormEvent) {
    event.preventDefault();
    const nextBilling: WorkspaceBillingProfile = {
      ...activeWorkspace.billing,
      billingEmail: billingEmail.trim() || activeWorkspace.billing.billingEmail,
      companyName: companyName.trim() || activeWorkspace.name,
      taxId: taxId.trim(),
      country: country.trim() || "TR",
    };
    onUpdateWorkspace(activeWorkspace.id, {
      ...activeWorkspace,
      billing: nextBilling,
    });
    setBillingSaved(true);
  }

  const tabs: readonly {
    readonly id: WorkspaceSettingsTab;
    readonly label: string;
    readonly hint: string;
    readonly icon: typeof Settings;
  }[] = [
    {
      id: "general",
      label: "General Settings",
      hint: "Identity, URL slug & runtime defaults",
      icon: Settings,
    },
    {
      id: "billing",
      label: "Payments & Billing",
      hint: "Pre-Seed plan, usage & invoices",
      icon: CreditCard,
    },
    {
      id: "members",
      label: "Members & Invites",
      hint: "1/1 Owner · Post-Seed RBAC",
      icon: Users,
    },
    {
      id: "workspaces",
      label: "My Workspaces",
      hint: `${workspaces.length} connected workspace${workspaces.length === 1 ? "" : "s"}`,
      icon: Building2,
    },
  ];

  return (
    <section
      aria-label="HIYELX Workspace Settings"
      className="flex min-h-0 flex-1 overflow-hidden bg-[#f6f8fb] text-slate-900"
    >
      {/* Left Settings Navigation */}
      <aside className="flex w-[268px] shrink-0 flex-col border-r border-slate-200/80 bg-white p-4">
        <div className="border-b border-slate-100 pb-3.5">
          <p className="font-mono text-[10px] font-semibold tracking-wider text-blue-600 uppercase">
            HIYELX Workspace Settings
          </p>
          <h2 className="mt-0.5 truncate text-sm font-semibold text-slate-950">
            {activeWorkspace.name}
          </h2>
          <p className="mt-0.5 truncate font-mono text-[10.5px] text-slate-400">
            app.hiyelx.com/w/{activeWorkspace.slug}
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

        <div className="mt-4 rounded-2xl border border-emerald-200/80 bg-emerald-50/70 p-3">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-800">
            <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
            Single-User Pre-Seed Mode
          </div>
          <p className="mt-1 text-[10.5px] leading-relaxed text-emerald-700/90">
            1 local Owner per Workspace · Identical Location › Machine › Project blueprint across
            all Workspaces.
          </p>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="min-w-0 flex-1 overflow-y-auto p-7">
        <div className="mx-auto max-w-[860px] space-y-6">
          {/* TAB 1: GENERAL SETTINGS */}
          {activeTab === "general" && (
            <>
              <div>
                <p className="font-mono text-[10.5px] font-semibold tracking-wider text-blue-600 uppercase">
                  Workspace Configuration
                </p>
                <h1 className="mt-1 text-xl font-semibold tracking-tight text-slate-950">
                  General Settings
                </h1>
                <p className="mt-1 text-xs text-slate-500">
                  Configure Workspace identity, routing slug on{" "}
                  <span className="font-mono text-slate-700">app.hiyelx.com</span>, and default
                  simulation/runtime policies for every Machine inside this Workspace.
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
                      Workspace URL Slug
                    </label>
                    <div className="mt-1.5 flex items-center overflow-hidden rounded-xl border border-slate-200 bg-slate-50 focus-within:border-blue-500 focus-within:bg-white">
                      <span className="border-r border-slate-200 bg-slate-100 px-2.5 py-2 font-mono text-[10.5px] text-slate-500">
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
                    Workspace Description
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

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <label className="text-xs font-semibold text-slate-700">
                    Data Region
                    <select
                      aria-label="General data region"
                      value={dataRegion}
                      onChange={(event) => {
                        setDataRegion(event.target.value as DataRegion);
                        setGeneralSaved(false);
                      }}
                      className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-normal text-slate-900"
                    >
                      <option value="local-only">Local-Only (Air-Gapped)</option>
                      <option value="eu-central">EU-Central (Frankfurt)</option>
                      <option value="us-east">US-East (Virginia)</option>
                    </select>
                  </label>

                  <label className="text-xs font-semibold text-slate-700">
                    Default Physics Engine
                    <select
                      aria-label="Workspace default physics engine"
                      value={defaultPhysics}
                      onChange={(event) => {
                        setDefaultPhysics(event.target.value as PhysicsEngine);
                        setGeneralSaved(false);
                      }}
                      className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-normal text-slate-900"
                    >
                      <option value="kinematic">Kinematic (50 Hz)</option>
                      <option value="mujoco">MuJoCo Rigid-Body</option>
                      <option value="pybullet">PyBullet</option>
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
                      <option value="toppra">TOPP-RA Optimal</option>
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

              {/* Danger Zone */}
              <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-rose-200/80 bg-rose-50/40 p-5">
                <div>
                  <h3 className="text-xs font-semibold text-rose-900">Delete Workspace</h3>
                  <p className="mt-0.5 text-[11px] text-rose-700/90">
                    {workspaces.length <= 1
                      ? "At least one active Workspace is required. Create another Workspace before deleting this one."
                      : "Removes this Workspace metadata from Studio. Local hiyelx.yaml files on disk remain untouched."}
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

          {/* TAB 2: PAYMENTS & BILLING */}
          {activeTab === "billing" && (
            <>
              <div>
                <p className="font-mono text-[10.5px] font-semibold tracking-wider text-blue-600 uppercase">
                  Subscription & Financial Profile
                </p>
                <h1 className="mt-1 text-xl font-semibold tracking-tight text-slate-950">
                  Payments & Billing
                </h1>
                <p className="mt-1 text-xs text-slate-500">
                  HIYELX Local-First runtime is free forever. Cloud fleet seats, multi-site OTA, and
                  managed telemetry tiers activate post-seed.
                </p>
              </div>

              {/* Active Plan Banner */}
              <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-blue-200 bg-gradient-to-r from-slate-950 to-slate-900 p-6 text-white shadow-sm">
                <div>
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/30 bg-emerald-500/15 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-300 uppercase">
                    <Sparkles className="h-3 w-3" aria-hidden="true" />
                    Active Pre-Seed Plan
                  </span>
                  <h2 className="mt-2.5 text-lg font-semibold">{activeWorkspace.billing.planName}</h2>
                  <p className="mt-1 text-xs text-slate-300">
                    1 Owner Seat · Unlimited Local Machines, Multi-Part Topologies, 3D Simulation &
                    history.sqlite3 Replay.
                  </p>
                </div>
                <div className="text-right">
                  <p className="font-mono text-3xl font-bold text-white">
                    ${activeWorkspace.billing.monthlyUsd}
                    <span className="text-xs font-normal text-slate-400"> / mo</span>
                  </p>
                  <p className="mt-1 font-mono text-[10.5px] text-emerald-300">
                    No credit card required
                  </p>
                </div>
              </div>

              {/* Live Resource Usage Grid */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {[
                  { label: "Locations (3-Level)", value: `${wsLocations.length} / ∞` },
                  { label: "Machines", value: `${wsMachines.length} / ∞` },
                  { label: "Machine Projects", value: `${wsProjectCount} / ∞` },
                  { label: "Compute Parts", value: `${wsPartCount} · ${wsFragments.length} frag` },
                ].map((metric) => (
                  <div
                    key={metric.label}
                    className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs"
                  >
                    <p className="font-mono text-[10px] font-semibold text-slate-400 uppercase">
                      {metric.label}
                    </p>
                    <p className="mt-1.5 font-mono text-lg font-semibold text-slate-950">
                      {metric.value}
                    </p>
                  </div>
                ))}
              </div>

              {/* Tier Comparison */}
              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                <div className="rounded-2xl border-2 border-blue-600 bg-white p-4 shadow-2xs">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-semibold text-slate-950">Local Developer</h3>
                    <span className="rounded-full bg-blue-50 px-2 py-0.5 font-mono text-[9.5px] font-semibold text-blue-700">
                      CURRENT
                    </span>
                  </div>
                  <p className="mt-2 font-mono text-lg font-bold text-slate-950">$0 / mo</p>
                  <p className="mt-1 text-[11px] text-slate-500">
                    1 Owner · Local-first runtime · Full 3D Simulation & TOPP-RA Motion Studio.
                  </p>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-4 opacity-90">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-semibold text-slate-950">Pro Fleet Cloud</h3>
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 font-mono text-[9.5px] font-semibold text-slate-500">
                      POST-SEED
                    </span>
                  </div>
                  <p className="mt-2 font-mono text-lg font-bold text-slate-950">Coming Soon</p>
                  <p className="mt-1 text-[11px] text-slate-500">
                    Team RBAC invites, managed OTA Canary Rollouts, cloud telemetry archive.
                  </p>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-4 opacity-90">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-semibold text-slate-950">Enterprise Multi-Site</h3>
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 font-mono text-[9.5px] font-semibold text-slate-500">
                      POST-SEED
                    </span>
                  </div>
                  <p className="mt-2 font-mono text-lg font-bold text-slate-950">Custom</p>
                  <p className="mt-1 text-[11px] text-slate-500">
                    SAML/OIDC Org SSO, dedicated region, SLA & air-gapped factory appliance.
                  </p>
                </div>
              </div>

              {/* Billing Contact & Invoice Profile */}
              <form
                onSubmit={handleSaveBilling}
                className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-2xs"
              >
                <div className="flex items-center justify-between">
                  <h3 className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-950">
                    <Receipt className="h-4 w-4 text-blue-600" aria-hidden="true" />
                    Billing Contact & Legal Entity
                  </h3>
                  <span className="font-mono text-[10.5px] text-slate-400">
                    Payment Method: None required (Pre-Seed)
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="billing-email"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Billing Email
                    </label>
                    <input
                      id="billing-email"
                      type="email"
                      value={billingEmail}
                      onChange={(event) => {
                        setBillingEmail(event.target.value);
                        setBillingSaved(false);
                      }}
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 outline-none focus:border-blue-500 focus:bg-white"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="billing-company"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Company / Organization Legal Name
                    </label>
                    <input
                      id="billing-company"
                      type="text"
                      value={companyName}
                      onChange={(event) => {
                        setCompanyName(event.target.value);
                        setBillingSaved(false);
                      }}
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 outline-none focus:border-blue-500 focus:bg-white"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="billing-tax"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Tax / VAT ID (Optional)
                    </label>
                    <input
                      id="billing-tax"
                      type="text"
                      value={taxId}
                      onChange={(event) => {
                        setTaxId(event.target.value);
                        setBillingSaved(false);
                      }}
                      placeholder="TR-0000000000"
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-900 outline-none focus:border-blue-500 focus:bg-white"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="billing-country"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Country Code
                    </label>
                    <input
                      id="billing-country"
                      type="text"
                      value={country}
                      onChange={(event) => {
                        setCountry(event.target.value);
                        setBillingSaved(false);
                      }}
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-900 outline-none focus:border-blue-500 focus:bg-white"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between border-t border-slate-100 pt-4">
                  <span className="text-[11px] text-slate-400">
                    Invoices: 0 statements issued (Pre-Seed $0 tier)
                  </span>
                  <div className="flex items-center gap-3">
                    {billingSaved && (
                      <span
                        role="status"
                        className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-emerald-700"
                      >
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                        Billing details saved
                      </span>
                    )}
                    <button
                      type="submit"
                      className="rounded-xl bg-slate-950 px-4 py-2 text-xs font-semibold text-white transition hover:bg-slate-800"
                    >
                      Save Billing Profile
                    </button>
                  </div>
                </div>
              </form>
            </>
          )}

          {/* TAB 3: MEMBERS & INVITES */}
          {activeTab === "members" && (
            <>
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <p className="font-mono text-[10.5px] font-semibold tracking-wider text-blue-600 uppercase">
                    Access Control & Seats
                  </p>
                  <h1 className="mt-1 text-xl font-semibold tracking-tight text-slate-950">
                    Members & Invites
                  </h1>
                  <p className="mt-1 text-xs text-slate-500">
                    Pre-Seed Workspaces operate in <strong>Single-User Local Owner Mode</strong>.
                    Team invitations and multi-user RBAC unlock post-seed.
                  </p>
                </div>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-blue-200 bg-blue-50 px-3 py-1 font-mono text-[11px] font-semibold text-blue-700">
                  {activeWorkspace.members.length} / {activeWorkspace.seatLimit} Seat Active
                </span>
              </div>

              {/* Active Owner List */}
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
                <h3 className="text-xs font-semibold text-slate-900">
                  Workspace Owner ({activeWorkspace.members.length})
                </h3>
                <div className="mt-3 divide-y divide-slate-100">
                  {activeWorkspace.members.map((member) => (
                    <div
                      key={member.userId}
                      className="flex flex-wrap items-center justify-between gap-3 py-3"
                    >
                      <div className="flex items-center gap-3">
                        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-900 font-mono text-xs font-bold text-white">
                          {currentUser && currentUser.userId === member.userId
                            ? currentUser.avatarInitials
                            : member.fullName.slice(0, 2).toUpperCase()}
                        </div>
                        <div>
                          <p className="text-xs font-semibold text-slate-950">
                            {member.fullName}
                            {currentUser?.userId === member.userId && (
                              <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[9.5px] text-slate-600">
                                YOU
                              </span>
                            )}
                          </p>
                          <p className="font-mono text-[11px] text-slate-500">{member.email}</p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 font-mono text-[10.5px]">
                        <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 font-semibold text-emerald-700">
                          {member.role}
                        </span>
                        <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-slate-600">
                          All Locations
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Post-Seed Locked Invite Card */}
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Lock className="h-4 w-4 text-amber-600" aria-hidden="true" />
                    <h3 className="text-sm font-semibold text-slate-950">
                      Team Invitations (Post-Seed Roadmap)
                    </h3>
                  </div>
                  <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-amber-700 uppercase">
                    Unlocks Post-Seed
                  </span>
                </div>
                <p className="mt-1.5 text-xs text-slate-500">
                  During Pre-Seed, each Workspace is bound to 1 single owner to keep setup fast and
                  local-first. Post-Seed enables email invites scoped to any Location in your 3-level
                  tree.
                </p>

                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <input
                    type="email"
                    aria-label="Invite member email (post-seed)"
                    value={inviteEmailPreview}
                    onChange={(event) => setInviteEmailPreview(event.target.value)}
                    placeholder="teammate@company.com"
                    className="min-w-[220px] flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700"
                  />
                  <select
                    aria-label="Planned invite role"
                    disabled
                    defaultValue="robotics_engineer"
                    className="rounded-xl border border-slate-200 bg-slate-100 px-3 py-2 text-xs text-slate-500"
                  >
                    <option value="robotics_engineer">Robotics Engineer</option>
                    <option value="fleet_operator">Fleet Operator</option>
                  </select>
                  <button
                    type="button"
                    disabled
                    className="inline-flex items-center gap-1.5 rounded-xl bg-slate-200 px-4 py-2 text-xs font-semibold text-slate-500"
                  >
                    <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                    Invite (Post-Seed)
                  </button>
                </div>

                {/* RBAC Architecture Blueprint */}
                <div className="mt-5 grid grid-cols-1 gap-2.5 border-t border-slate-100 pt-4 sm:grid-cols-2">
                  {[
                    {
                      role: "Workspace Owner",
                      scope: "Entire Workspace (Active now)",
                      desc: "Full Machine Configuration, Locations, Fragments, Billing & Rollouts.",
                    },
                    {
                      role: "Robotics Engineer",
                      scope: "Location Subtree (Post-Seed)",
                      desc: "Edit hiyelx.yaml, Motion Planning, 3D Simulation & Staging Rollouts.",
                    },
                    {
                      role: "Fleet Operator",
                      scope: "Production Location (Post-Seed)",
                      desc: "Read-only telemetry, history.sqlite3 Replay & emergency safe_stop().",
                    },
                    {
                      role: "Machine Token",
                      scope: "Single Machine / Part",
                      desc: "Headless config pull & Remote Part cross-machine authorization.",
                    },
                  ].map((item) => (
                    <div
                      key={item.role}
                      className="rounded-xl border border-slate-100 bg-slate-50/70 p-3"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-slate-900">{item.role}</span>
                        <span className="font-mono text-[9.5px] text-slate-400">{item.scope}</span>
                      </div>
                      <p className="mt-1 text-[11px] text-slate-500">{item.desc}</p>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}

          {/* TAB 4: MY WORKSPACES (CONNECTED WORKSPACES) */}
          {activeTab === "workspaces" && (
            <>
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <p className="font-mono text-[10.5px] font-semibold tracking-wider text-blue-600 uppercase">
                    Connected Account Workspaces
                  </p>
                  <h1 className="mt-1 text-xl font-semibold tracking-tight text-slate-950">
                    My Workspaces ({workspaces.length})
                  </h1>
                  <p className="mt-1 text-xs text-slate-500">
                    All Workspaces linked to{" "}
                    <span className="font-mono text-slate-700">
                      {currentUser?.email ?? "founder@hiyelx.com"}
                    </span>
                    . Every Workspace follows the identical HIYELX{" "}
                    <strong>Location › Machine › Projects</strong> architecture.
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
                  const locCount = locations.filter((l) => l.workspaceId === ws.id).length;
                  const machList = Object.values(machines).filter((m) => m.workspaceId === ws.id);
                  const projCount = machList.reduce((sum, m) => sum + m.projectIds.length, 0);
                  const fragCount = fragments.filter((f) => f.workspaceId === ws.id).length;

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
                              <p className="font-mono text-[10.5px] text-slate-400">
                                app.hiyelx.com/w/{ws.slug}
                              </p>
                            </div>
                          </div>
                          {isCurrent ? (
                            <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-700">
                              ACTIVE
                            </span>
                          ) : (
                            <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[10px] text-slate-500">
                              OWNER
                            </span>
                          )}
                        </div>

                        <p className="mt-3 text-xs text-slate-500">{ws.description}</p>

                        <div className="mt-4 flex flex-wrap items-center gap-2 font-mono text-[10.5px] text-slate-600">
                          <span className="inline-flex items-center gap-1 rounded-lg bg-slate-50 px-2 py-1">
                            <FolderTree className="h-3 w-3 text-blue-600" aria-hidden="true" />
                            {locCount} Locations
                          </span>
                          <span className="rounded-lg bg-slate-50 px-2 py-1">
                            {machList.length} Machines
                          </span>
                          <span className="rounded-lg bg-slate-50 px-2 py-1">
                            {projCount} Projects
                          </span>
                          <span className="rounded-lg bg-slate-50 px-2 py-1">
                            {fragCount} Fragments
                          </span>
                          <span className="inline-flex items-center gap-1 rounded-lg bg-slate-50 px-2 py-1 uppercase">
                            <Globe className="h-3 w-3 text-slate-400" aria-hidden="true" />
                            {ws.dataRegion}
                          </span>
                        </div>
                      </div>

                      <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3.5">
                        <span className="inline-flex items-center gap-1 font-mono text-[10px] text-slate-400">
                          <ShieldCheck className="h-3 w-3 text-emerald-600" aria-hidden="true" />
                          {ws.billing.planName}
                        </span>
                        <div className="flex items-center gap-2">
                          {!isCurrent ? (
                            <button
                              type="button"
                              onClick={() => {
                                onSelectWorkspace(ws.id);
                              }}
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
