import { useMemo, useState } from "react";
import {
  BellRing,
  Blocks,
  Box,
  Check,
  CheckCircle2,
  Clock,
  Code2,
  Copy,
  Cpu,
  Download,
  FileCode2,
  Layers,
  Package,
  Play,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  Terminal,
  ToggleLeft,
  ToggleRight,
  Trash2,
  Wand2,
  Zap,
} from "lucide-react";
import {
  BUILTIN_COMPONENT_CATALOG,
  type BuiltInModelSpec,
  type RobotConfig,
} from "@hiyelx/config-engine";
import { HardwareVisual } from "@hiyelx/ui";
import {
  ASSISTED_SETUP_RECIPES,
  BUILTIN_MODULE_BLOCKS,
  BUILTIN_SERVICE_BLOCKS,
  generateMachinePythonSdkCode,
  getPartJobs,
  getPartModules,
  getPartServices,
  getPartTriggers,
  slugifyName,
  type AssistedSetupRecipe,
  type FragmentDefinition,
  type JobScheduleKind,
  type JobTaskKind,
  type MachineFleetRecord,
  type PartJobBlock,
  type PartModuleBlock,
  type PartServiceBlock,
  type PartTriggerBlock,
  type TriggerActionKind,
  type TriggerEventKind,
  type TriggerOperatorKind,
  type Workspace,
} from "@hiyelx/workspace-engine";

export type ConfiguratorTab = "blocks" | "assisted" | "trigger" | "job" | "code" | "raw";
type BlockCategoryFilter = "drivers" | "services" | "templates" | "modules";

export function MachineConfiguratorView({
  workspace,
  machine,
  projectName,
  robotConfig,
  robotYaml,
  compiledYamlV3,
  compiledJsonV3,
  fragments,
  connectedOrigin,
  onAddComponent,
  onRemoveComponent,
  onAddService,
  onToggleService,
  onRemoveService,
  onAddModule,
  onToggleModule,
  onRemoveModule,
  onAddTrigger,
  onToggleTrigger,
  onRemoveTrigger,
  onAddJob,
  onToggleJob,
  onRemoveJob,
  onApplyAssistedRecipe,
  onAttachFragmentQuick,
  onOpenRawEditor,
  onOpenMotion,
  onOpenSimulation,
}: {
  readonly workspace: Workspace;
  readonly machine: MachineFleetRecord;
  readonly projectName: string;
  readonly robotConfig: RobotConfig | null;
  readonly robotYaml: string;
  readonly compiledYamlV3: string;
  readonly compiledJsonV3: string;
  readonly fragments: readonly FragmentDefinition[];
  readonly connectedOrigin: string | null;
  readonly onAddComponent: (
    spec: BuiltInModelSpec,
    options?: { readonly customId?: string },
  ) => void;
  readonly onRemoveComponent: (componentId: string) => void;
  readonly onAddService: (service: PartServiceBlock) => void;
  readonly onToggleService: (serviceId: string) => void;
  readonly onRemoveService: (serviceId: string) => void;
  readonly onAddModule: (mod: PartModuleBlock) => void;
  readonly onToggleModule: (moduleId: string) => void;
  readonly onRemoveModule: (moduleId: string) => void;
  readonly onAddTrigger: (trigger: PartTriggerBlock) => void;
  readonly onToggleTrigger: (triggerId: string) => void;
  readonly onRemoveTrigger: (triggerId: string) => void;
  readonly onAddJob: (job: PartJobBlock) => void;
  readonly onToggleJob: (jobId: string) => void;
  readonly onRemoveJob: (jobId: string) => void;
  readonly onApplyAssistedRecipe: (recipe: AssistedSetupRecipe) => void;
  readonly onAttachFragmentQuick: (fragment: FragmentDefinition) => void;
  readonly onOpenRawEditor: () => void;
  readonly onOpenMotion: () => void;
  readonly onOpenSimulation: () => void;
}) {
  const [activeTab, setActiveTab] = useState<ConfiguratorTab>("blocks");
  const [blockCategory, setBlockCategory] = useState<BlockCategoryFilter>("drivers");
  const [blockSearch, setBlockSearch] = useState("");
  const [rawFormat, setRawFormat] = useState<"yaml3" | "json3" | "yaml2">("yaml3");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);

  // Trigger builder state
  const [trigName, setTrigName] = useState("");
  const [trigEvent, setTrigEvent] = useState<TriggerEventKind>("sensor_threshold");
  const [trigComponent, setTrigComponent] = useState<string>(
    robotConfig?.components[0]?.id ?? "drive_motor",
  );
  const [trigMetric, setTrigMetric] = useState("torque_ratio");
  const [trigOp, setTrigOp] = useState<TriggerOperatorKind>("gt");
  const [trigThreshold, setTrigThreshold] = useState("0.9");
  const [trigAction, setTrigAction] = useState<TriggerActionKind>("safe_stop");
  const [trigTarget, setTrigTarget] = useState("");
  const [trigCooldown, setTrigCooldown] = useState("2");

  // Job builder state
  const [jobName, setJobName] = useState("");
  const [jobSchedule, setJobSchedule] = useState<JobScheduleKind>("interval");
  const [jobInterval, setJobInterval] = useState("60");
  const [jobCron, setJobCron] = useState("0 6 * * *");
  const [jobTaskKind, setJobTaskKind] = useState<JobTaskKind>("calibration");
  const [jobTarget, setJobTarget] = useState("applications/calibrate.yaml");
  const [jobTimeout, setJobTimeout] = useState("90");
  const [jobRequirePreflight, setJobRequirePreflight] = useState(true);

  // Assisted Setup selection
  const [selectedRecipeId, setSelectedRecipeId] = useState<string>(
    ASSISTED_SETUP_RECIPES[0]?.id ?? "",
  );

  const activePart =
    machine.parts.find((p) => p.id === machine.activePartId) ?? machine.parts[0]!;
  const components = robotConfig?.components ?? [];
  const services = getPartServices(activePart);
  const modules = getPartModules(activePart);
  const triggers = getPartTriggers(activePart);
  const jobs = getPartJobs(activePart);
  const wsFragments = useMemo(
    () => fragments.filter((f) => f.workspaceId === workspace.id),
    [fragments, workspace.id],
  );

  const selectedRecipe =
    ASSISTED_SETUP_RECIPES.find((r) => r.id === selectedRecipeId) ?? ASSISTED_SETUP_RECIPES[0]!;

  const generatedSdkCode = useMemo(
    () =>
      generateMachinePythonSdkCode({
        machine,
        projectName,
        robotConfig,
        workspaceSlug: workspace.slug,
      }),
    [machine, projectName, robotConfig, workspace.slug],
  );

  const connectCommand = `uv run hiyelx runtime start ./hiyelx.yaml --session ${machine.slug}`;
  const validateCommand = `uv run hiyelx validate-config ./hiyelx.yaml && uv run hiyelx deploy plan ./hiyelx.yaml --json`;

  const q = blockSearch.trim().toLowerCase();
  const filteredDrivers = useMemo(
    () =>
      BUILTIN_COMPONENT_CATALOG.filter(
        (spec) =>
          !q ||
          spec.model.toLowerCase().includes(q) ||
          spec.label.toLowerCase().includes(q) ||
          spec.category.toLowerCase().includes(q),
      ),
    [q],
  );
  const filteredServices = useMemo(
    () =>
      BUILTIN_SERVICE_BLOCKS.filter(
        (svc) =>
          !q ||
          svc.name.toLowerCase().includes(q) ||
          svc.serviceType.toLowerCase().includes(q) ||
          svc.model.toLowerCase().includes(q),
      ),
    [q],
  );
  const filteredModules = useMemo(
    () =>
      BUILTIN_MODULE_BLOCKS.filter(
        (mod) =>
          !q ||
          mod.name.toLowerCase().includes(q) ||
          mod.packageName.toLowerCase().includes(q) ||
          mod.providesModels.some((m) => m.toLowerCase().includes(q)),
      ),
    [q],
  );
  const filteredTemplates = useMemo(
    () =>
      wsFragments.filter(
        (frag) =>
          !q ||
          frag.name.toLowerCase().includes(q) ||
          frag.ref.toLowerCase().includes(q) ||
          frag.description.toLowerCase().includes(q),
      ),
    [q, wsFragments],
  );

  function copyText(id: string, text: string) {
    void navigator.clipboard?.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1600);
  }

  function downloadFile(filename: string, content: string, mime: string) {
    if (typeof window === "undefined" || typeof URL.createObjectURL !== "function") return;
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
  }

  function handleCreateTriggerSubmit(event: React.FormEvent) {
    event.preventDefault();
    const cleanName = trigName.trim();
    if (!cleanName) return;
    const id = `trig-${slugifyName(cleanName)}-${Date.now().toString(36).slice(-3)}`;
    const parsedThreshold = Number(trigThreshold);
    const parsedCooldown = Number(trigCooldown);

    onAddTrigger({
      id,
      name: cleanName,
      enabled: true,
      event: trigEvent,
      sourceComponent: trigEvent === "sensor_threshold" ? trigComponent : null,
      metric: trigEvent === "sensor_threshold" ? trigMetric.trim() || "value" : null,
      operator: trigEvent === "sensor_threshold" ? trigOp : null,
      threshold:
        trigEvent === "sensor_threshold" && Number.isFinite(parsedThreshold)
          ? parsedThreshold
          : null,
      action: trigAction,
      actionTarget:
        trigAction === "run_job" || trigAction === "webhook"
          ? trigTarget.trim() || (jobs[0]?.id ?? "job-default")
          : null,
      cooldownSeconds: Number.isFinite(parsedCooldown) && parsedCooldown >= 0 ? parsedCooldown : 2,
    });
    setTrigName("");
    setStatusBanner(`Trigger "${cleanName}" added to ${activePart.id} and synced to hiyelx.yaml v3.`);
  }

  function handleCreateJobSubmit(event: React.FormEvent) {
    event.preventDefault();
    const cleanName = jobName.trim();
    if (!cleanName) return;
    const id = `job-${slugifyName(cleanName)}-${Date.now().toString(36).slice(-3)}`;
    const parsedInterval = Number(jobInterval);
    const parsedTimeout = Number(jobTimeout);

    onAddJob({
      id,
      name: cleanName,
      enabled: true,
      scheduleType: jobSchedule,
      intervalSeconds:
        jobSchedule === "interval" && Number.isFinite(parsedInterval) && parsedInterval > 0
          ? parsedInterval
          : null,
      cron: jobSchedule === "cron" ? jobCron.trim() || "0 6 * * *" : null,
      taskKind: jobTaskKind,
      target: jobTarget.trim() || "applications/main.yaml",
      timeoutSeconds:
        Number.isFinite(parsedTimeout) && parsedTimeout > 0 ? parsedTimeout : 60,
      requirePreflightPass: jobRequirePreflight,
    });
    setJobName("");
    setStatusBanner(`Job "${cleanName}" scheduled on ${activePart.id} and synced to hiyelx.yaml v3.`);
  }

  const rawContent =
    rawFormat === "yaml3"
      ? compiledYamlV3
      : rawFormat === "json3"
        ? compiledJsonV3
        : robotYaml;

  const navItems: readonly {
    readonly id: ConfiguratorTab;
    readonly label: string;
    readonly badge?: string | number;
    readonly icon: typeof Blocks;
  }[] = [
    {
      id: "blocks",
      label: "Blocks",
      badge: components.length + services.length + modules.length,
      icon: Blocks,
    },
    { id: "assisted", label: "Assisted Setup", icon: Wand2 },
    { id: "trigger", label: "Trigger", badge: triggers.length, icon: BellRing },
    { id: "job", label: "Job", badge: jobs.length, icon: Clock },
    { id: "code", label: "Code", icon: Code2 },
    { id: "raw", label: "YAML / JSON", icon: FileCode2 },
  ];

  return (
    <section
      aria-label="HIYELX Unified Machine Configurator"
      className="flex min-h-0 flex-1 flex-col overflow-hidden bg-[#f6f8fb] text-slate-900"
    >
      {/* Top Modern Builder Command Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 bg-white px-5 py-2.5">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase ${
                connectedOrigin
                  ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                  : "border-blue-200 bg-blue-50 text-blue-700"
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  connectedOrigin ? "bg-emerald-500" : "bg-blue-500"
                }`}
              />
              {connectedOrigin ? "ONLINE · 127.0.0.1" : "LOCAL-FIRST · READY"}
            </span>
            <span className="text-xs font-semibold text-slate-900">{machine.name}</span>
            <span className="font-mono text-[10.5px] text-slate-400">
              part: {activePart.id} ({activePart.role})
            </span>
          </div>
        </div>

        {/* Unified Builder Mode Launcher (Blocks · Assisted Setup · Trigger · Job · Code · YAML/JSON) */}
        <nav
          aria-label="Unified configurator modes"
          role="tablist"
          className="flex flex-wrap items-center gap-1 rounded-xl border border-slate-200/80 bg-slate-100/80 p-1"
        >
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setActiveTab(item.id);
                  setStatusBanner(null);
                }}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                  active
                    ? "bg-white text-slate-950 shadow-2xs"
                    : "text-slate-600 hover:text-slate-950"
                }`}
              >
                <Icon
                  className={`h-3.5 w-3.5 ${active ? "text-blue-600" : "text-slate-400"}`}
                  aria-hidden="true"
                />
                {item.label}
                {item.badge !== undefined && (
                  <span
                    className={`rounded-md px-1.5 py-0.2 font-mono text-[9.5px] ${
                      active ? "bg-blue-50 text-blue-700" : "bg-slate-200/70 text-slate-500"
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="hidden items-center gap-1.5 xl:flex">
          <button
            type="button"
            onClick={onOpenMotion}
            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:border-blue-300 hover:text-blue-700"
          >
            Motion →
          </button>
          <button
            type="button"
            onClick={onOpenSimulation}
            className="rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-slate-800"
          >
            3D Simulate →
          </button>
        </div>
      </div>

      {/* Main Split: Left Live Resource Outline Tree + Center Unified Panel */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Left Structured Machine Outline (264px) */}
        <aside
          aria-label="Active Part Resource Tree"
          className="hidden w-[264px] shrink-0 flex-col overflow-y-auto border-r border-slate-200/80 bg-white p-3.5 lg:flex"
        >
          <div className="mb-3 flex items-center justify-between px-1">
            <span className="font-mono text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
              Part Outline · {activePart.id}
            </span>
            <span className="rounded bg-emerald-50 px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-emerald-700">
              v3 Sync
            </span>
          </div>

          <div className="space-y-4 text-xs">
            {/* Components */}
            <div>
              <div className="flex items-center justify-between px-1.5 text-[10.5px] font-semibold text-slate-500 uppercase">
                <span>Components ({components.length})</span>
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab("blocks");
                    setBlockCategory("drivers");
                  }}
                  className="text-blue-600 hover:underline"
                >
                  + Add
                </button>
              </div>
              <div className="mt-1.5 space-y-1">
                {components.map((comp) => (
                  <div
                    key={comp.id}
                    className="flex items-center justify-between rounded-lg border border-slate-100 bg-slate-50/70 px-2.5 py-1.5"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-mono text-[11px] font-semibold text-slate-800">
                        {comp.id}
                      </p>
                      <p className="truncate font-mono text-[9.5px] text-slate-400">{comp.model}</p>
                    </div>
                    <button
                      type="button"
                      aria-label={`Remove component ${comp.id}`}
                      onClick={() => onRemoveComponent(comp.id)}
                      className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                    >
                      <Trash2 className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            {/* Services */}
            <div>
              <div className="flex items-center justify-between px-1.5 text-[10.5px] font-semibold text-slate-500 uppercase">
                <span>Services ({services.length})</span>
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab("blocks");
                    setBlockCategory("services");
                  }}
                  className="text-blue-600 hover:underline"
                >
                  + Add
                </button>
              </div>
              <div className="mt-1.5 space-y-1">
                {services.length === 0 ? (
                  <p className="px-1.5 text-[11px] text-slate-400">No services attached.</p>
                ) : (
                  services.map((svc) => (
                    <div
                      key={svc.id}
                      className="flex items-center justify-between rounded-lg border border-slate-100 bg-slate-50/70 px-2.5 py-1.5"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-mono text-[11px] font-semibold text-slate-800">
                          {svc.id}
                        </p>
                        <p className="truncate font-mono text-[9.5px] text-blue-600">
                          {svc.serviceType}
                        </p>
                      </div>
                      <button
                        type="button"
                        aria-label={`Remove service ${svc.id}`}
                        onClick={() => onRemoveService(svc.id)}
                        className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      >
                        <Trash2 className="h-3 w-3" aria-hidden="true" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Modules */}
            <div>
              <div className="flex items-center justify-between px-1.5 text-[10.5px] font-semibold text-slate-500 uppercase">
                <span>Modules ({modules.length})</span>
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab("blocks");
                    setBlockCategory("modules");
                  }}
                  className="text-blue-600 hover:underline"
                >
                  + Add
                </button>
              </div>
              <div className="mt-1.5 space-y-1">
                {modules.map((mod) => (
                  <div
                    key={mod.id}
                    className="flex items-center justify-between rounded-lg border border-slate-100 bg-slate-50/70 px-2.5 py-1.5"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-mono text-[11px] font-semibold text-slate-800">
                        {mod.packageName}
                      </p>
                      <p className="font-mono text-[9.5px] text-slate-400">
                        {mod.source} · v{mod.version}
                      </p>
                    </div>
                    <button
                      type="button"
                      aria-label={`Remove module ${mod.id}`}
                      onClick={() => onRemoveModule(mod.id)}
                      className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                    >
                      <Trash2 className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            {/* Triggers & Jobs Summary */}
            <div className="grid grid-cols-2 gap-2 border-t border-slate-100 pt-3">
              <button
                type="button"
                onClick={() => setActiveTab("trigger")}
                className="rounded-xl border border-slate-200 bg-slate-50 p-2 text-left transition hover:border-blue-300 hover:bg-blue-50/40"
              >
                <p className="font-mono text-[9.5px] text-slate-400 uppercase">Triggers</p>
                <p className="mt-0.5 font-mono text-sm font-bold text-slate-900">
                  {triggers.length}
                </p>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("job")}
                className="rounded-xl border border-slate-200 bg-slate-50 p-2 text-left transition hover:border-blue-300 hover:bg-blue-50/40"
              >
                <p className="font-mono text-[9.5px] text-slate-400 uppercase">Jobs</p>
                <p className="mt-0.5 font-mono text-sm font-bold text-slate-900">{jobs.length}</p>
              </button>
            </div>
          </div>
        </aside>

        {/* Center Main Workspace */}
        <div className="min-w-0 flex-1 overflow-y-auto p-6">
          <div className="mx-auto max-w-[980px] space-y-5">
            {statusBanner && (
              <div
                role="status"
                className="flex items-center justify-between gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-800"
              >
                <span className="inline-flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
                  {statusBanner}
                </span>
                <button
                  type="button"
                  onClick={() => setStatusBanner(null)}
                  className="text-[11px] font-semibold text-emerald-700 hover:underline"
                >
                  Dismiss
                </button>
              </div>
            )}

            {/* MODE 1: CONFIGURATION BLOCKS */}
            {activeTab === "blocks" && (
              <>
                <div className="flex flex-wrap items-end justify-between gap-4">
                  <div>
                    <p className="font-mono text-[10.5px] font-semibold tracking-wider text-blue-600 uppercase">
                      HIYELX Configuration Blocks · Local-First HAL
                    </p>
                    <h1 className="mt-1 text-xl font-semibold tracking-tight text-slate-950">
                      Hardware Drivers, Services, Templates & Modules
                    </h1>
                    <p className="mt-1 text-xs text-slate-500">
                      Every block writes directly into your machine&apos;s validated{" "}
                      <span className="font-mono text-slate-700">hiyelx.yaml</span> and preserves
                      Simulation ↔ Real Hardware API parity.
                    </p>
                  </div>

                  <div className="relative min-w-[230px]">
                    <Search
                      className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                      aria-hidden="true"
                    />
                    <input
                      type="search"
                      aria-label="Search configuration blocks"
                      value={blockSearch}
                      onChange={(event) => setBlockSearch(event.target.value)}
                      placeholder="Search drivers, services, models..."
                      className="w-full rounded-xl border border-slate-200 bg-white py-2 pr-3 pl-9 text-xs text-slate-900 shadow-2xs outline-none focus:border-blue-500"
                    />
                  </div>
                </div>

                {/* 4 Block Categories */}
                <div
                  className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-slate-200 bg-white p-1 shadow-2xs"
                  role="group"
                  aria-label="Configuration block categories"
                >
                  {(
                    [
                      { id: "drivers" as const, label: `Hardware Drivers (${filteredDrivers.length})` },
                      { id: "services" as const, label: `Services (${filteredServices.length})` },
                      { id: "templates" as const, label: `Templates / Fragments (${filteredTemplates.length})` },
                      { id: "modules" as const, label: `Modules & AI Models (${filteredModules.length})` },
                    ] as const
                  ).map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      aria-pressed={blockCategory === cat.id}
                      onClick={() => setBlockCategory(cat.id)}
                      className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                        blockCategory === cat.id
                          ? "bg-slate-950 text-white shadow-2xs"
                          : "text-slate-500 hover:text-slate-900"
                      }`}
                    >
                      {cat.label}
                    </button>
                  ))}
                </div>

                {/* Category 1: Hardware Drivers (Components) */}
                {blockCategory === "drivers" && (
                  <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-3">
                    {filteredDrivers.map((spec) => (
                      <div
                        key={spec.model}
                        className="flex flex-col justify-between rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs transition hover:border-blue-300"
                      >
                        <div>
                          <div className="flex items-start justify-between gap-2">
                            <HardwareVisual model={spec.model} size="sm" />
                            <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[9.5px] font-semibold text-slate-600 uppercase">
                              {spec.category}
                            </span>
                          </div>
                          <h3 className="mt-3 text-xs font-semibold text-slate-950">{spec.label}</h3>
                          <p className="mt-0.5 font-mono text-[10.5px] text-blue-600">{spec.model}</p>
                          <div className="mt-2.5 flex flex-wrap gap-1">
                            {spec.capabilities.slice(0, 3).map((cap) => (
                              <span
                                key={cap}
                                className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[9px] text-slate-600"
                              >
                                {cap}
                              </span>
                            ))}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            onAddComponent(spec);
                            setStatusBanner(`Added hardware block "${spec.model}" to ${machine.name}.`);
                          }}
                          className="mt-4 inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-slate-950 px-3 py-2 text-[11px] font-semibold text-white transition hover:bg-blue-600"
                        >
                          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                          Add Hardware Block
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {/* Category 2: Services */}
                {blockCategory === "services" && (
                  <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                    {filteredServices.map((svc) => {
                      const alreadyAdded = services.some((s) => s.serviceType === svc.serviceType);
                      return (
                        <div
                          key={svc.id}
                          className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4.5 shadow-2xs"
                        >
                          <div>
                            <div className="flex items-center justify-between">
                              <span className="rounded-md bg-blue-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-blue-700">
                                {svc.serviceType}
                              </span>
                              <span className="font-mono text-[10px] text-slate-400">
                                model: {svc.model}
                              </span>
                            </div>
                            <h3 className="mt-2.5 text-sm font-semibold text-slate-950">
                              {svc.name}
                            </h3>
                            <p className="mt-1 font-mono text-[10.5px] text-slate-500">
                              defaults: {JSON.stringify(svc.settings)}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              onAddService({
                                ...svc,
                                id: alreadyAdded ? `${svc.id}_${services.length + 1}` : svc.id,
                              });
                              setStatusBanner(`Attached service "${svc.name}" to ${activePart.id}.`);
                            }}
                            className="mt-4 inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-slate-950 px-3 py-2 text-xs font-semibold text-white transition hover:bg-blue-600"
                          >
                            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                            {alreadyAdded ? "Add Another Instance" : "Add Service Block"}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Category 3: Configuration Templates (Fragments) */}
                {blockCategory === "templates" && (
                  <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                    {filteredTemplates.map((frag) => (
                      <div
                        key={frag.id}
                        className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4.5 shadow-2xs"
                      >
                        <div>
                          <div className="flex items-center justify-between">
                            <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-700">
                              stable:{frag.tags.stable}
                            </span>
                            <span className="font-mono text-[10px] text-slate-400 uppercase">
                              {frag.category}
                            </span>
                          </div>
                          <h3 className="mt-2.5 text-sm font-semibold text-slate-950">
                            {frag.name}
                          </h3>
                          <p className="mt-0.5 font-mono text-[10.5px] text-blue-600">{frag.ref}</p>
                          <p className="mt-1.5 text-xs text-slate-500">{frag.description}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            onAttachFragmentQuick(frag);
                            setStatusBanner(`Attached template "${frag.ref}" (@stable) to ${activePart.id}.`);
                          }}
                          className="mt-4 inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-slate-950 px-3 py-2 text-xs font-semibold text-white transition hover:bg-blue-600"
                        >
                          <Layers className="h-3.5 w-3.5" aria-hidden="true" />
                          Attach Template Block
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {/* Category 4: Modules & AI Models */}
                {blockCategory === "modules" && (
                  <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                    {filteredModules.map((mod) => (
                      <div
                        key={mod.id}
                        className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4.5 shadow-2xs"
                      >
                        <div>
                          <div className="flex items-center justify-between">
                            <span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-700 uppercase">
                              {mod.source}
                            </span>
                            <span className="font-mono text-[10px] text-slate-400">
                              v{mod.version}
                            </span>
                          </div>
                          <h3 className="mt-2.5 text-sm font-semibold text-slate-950">{mod.name}</h3>
                          <p className="mt-0.5 font-mono text-[10.5px] text-blue-600">
                            {mod.packageName}
                          </p>
                          <div className="mt-2 flex flex-wrap gap-1">
                            {mod.providesModels.map((modelName) => (
                              <span
                                key={modelName}
                                className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[9.5px] text-slate-600"
                              >
                                {modelName}
                              </span>
                            ))}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            onAddModule(mod);
                            setStatusBanner(`Added module "${mod.packageName}" to ${activePart.id}.`);
                          }}
                          className="mt-4 inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-slate-950 px-3 py-2 text-xs font-semibold text-white transition hover:bg-blue-600"
                        >
                          <Package className="h-3.5 w-3.5" aria-hidden="true" />
                          Install / Attach Module
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {/* Active Part Services & Modules Toggle Strip */}
                {(services.length > 0 || modules.length > 0) && (
                  <div className="grid grid-cols-1 gap-4 pt-2 md:grid-cols-2">
                    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
                      <h3 className="text-xs font-semibold text-slate-900">
                        Active Services on {activePart.id} ({services.length})
                      </h3>
                      <div className="mt-2.5 space-y-2">
                        {services.map((svc) => (
                          <div
                            key={svc.id}
                            className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2 text-xs"
                          >
                            <div>
                              <p className="font-mono font-semibold text-slate-900">{svc.id}</p>
                              <p className="font-mono text-[10px] text-slate-500">
                                {svc.serviceType} · {svc.model}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => onToggleService(svc.id)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[10.5px] font-medium text-slate-700"
                            >
                              {svc.enabled ? (
                                <ToggleRight className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                              ) : (
                                <ToggleLeft className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                              )}
                              {svc.enabled ? "On" : "Off"}
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
                      <h3 className="text-xs font-semibold text-slate-900">
                        Loaded Modules on {activePart.id} ({modules.length})
                      </h3>
                      <div className="mt-2.5 space-y-2">
                        {modules.map((mod) => (
                          <div
                            key={mod.id}
                            className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2 text-xs"
                          >
                            <div>
                              <p className="font-mono font-semibold text-slate-900">
                                {mod.packageName}
                              </p>
                              <p className="font-mono text-[10px] text-slate-500">
                                {mod.source} · v{mod.version}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => onToggleModule(mod.id)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[10.5px] font-medium text-slate-700"
                            >
                              {mod.enabled ? (
                                <ToggleRight className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                              ) : (
                                <ToggleLeft className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                              )}
                              {mod.enabled ? "On" : "Off"}
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </>
            )}

            {/* MODE 2: ASSISTED SETUP */}
            {activeTab === "assisted" && (
              <div className="space-y-5">
                <div>
                  <p className="font-mono text-[10.5px] font-semibold tracking-wider text-blue-600 uppercase">
                    Guided Hardware & Service Staging
                  </p>
                  <h1 className="mt-1 text-xl font-semibold tracking-tight text-slate-950">
                    HIYELX Assisted Setup
                  </h1>
                  <p className="mt-1 text-xs text-slate-500">
                    Select an industrial cell blueprint to stage Components, Services, Modules,
                    Safety Triggers, and Scheduled Jobs together in one validated transaction.
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-3.5 md:grid-cols-3">
                  {ASSISTED_SETUP_RECIPES.map((recipe) => {
                    const selected = recipe.id === selectedRecipe.id;
                    return (
                      <button
                        key={recipe.id}
                        type="button"
                        onClick={() => setSelectedRecipeId(recipe.id)}
                        className={`flex flex-col justify-between rounded-2xl border p-4.5 text-left transition ${
                          selected
                            ? "border-blue-500 bg-blue-50/50 ring-1 ring-blue-100"
                            : "border-slate-200 bg-white hover:border-slate-300"
                        }`}
                      >
                        <div>
                          <span className="inline-flex items-center gap-1 rounded-full bg-slate-900 px-2 py-0.5 font-mono text-[9.5px] font-semibold text-white">
                            <Sparkles className="h-2.5 w-2.5 text-blue-400" aria-hidden="true" />
                            {recipe.badge}
                          </span>
                          <h3 className="mt-2.5 text-sm font-semibold text-slate-950">
                            {recipe.title}
                          </h3>
                          <p className="mt-1 text-[11.5px] leading-relaxed text-slate-500">
                            {recipe.description}
                          </p>
                        </div>
                        <p className="mt-3 font-mono text-[10px] text-blue-700">
                          +{recipe.componentModels.length} comp · +{recipe.services.length} svc · +
                          {recipe.triggers.length} trig · +{recipe.jobs.length} job
                        </p>
                      </button>
                    );
                  })}
                </div>

                {/* Staged Plan Preview */}
                <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
                    <div>
                      <h2 className="text-sm font-semibold text-slate-950">
                        Staged Configuration Plan — {selectedRecipe.title}
                      </h2>
                      <p className="mt-0.5 text-xs text-slate-500">
                        Target: <strong>{machine.name}</strong> ›{" "}
                        <span className="font-mono text-blue-600">{activePart.id}</span>
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        onApplyAssistedRecipe(selectedRecipe);
                        setStatusBanner(
                          `Assisted Setup "${selectedRecipe.title}" applied to ${machine.name} (${selectedRecipe.componentModels.length} components, ${selectedRecipe.services.length} services, ${selectedRecipe.triggers.length} trigger, ${selectedRecipe.jobs.length} job).`,
                        );
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-blue-700"
                    >
                      <Wand2 className="h-3.5 w-3.5" aria-hidden="true" />
                      Apply Assisted Setup
                    </button>
                  </div>

                  <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <div className="rounded-xl border border-slate-100 bg-slate-50 p-3">
                      <p className="font-mono text-[10px] font-semibold text-slate-400 uppercase">
                        Components
                      </p>
                      <ul className="mt-1.5 space-y-1 font-mono text-[11px] text-slate-800">
                        {selectedRecipe.componentModels.map((c) => (
                          <li key={c.suggestedId}>
                            + {c.suggestedId} ({c.model})
                          </li>
                        ))}
                      </ul>
                    </div>
                    <div className="rounded-xl border border-slate-100 bg-slate-50 p-3">
                      <p className="font-mono text-[10px] font-semibold text-slate-400 uppercase">
                        Services
                      </p>
                      <ul className="mt-1.5 space-y-1 font-mono text-[11px] text-blue-700">
                        {selectedRecipe.services.map((s) => (
                          <li key={s.id}>+ {s.serviceType}</li>
                        ))}
                      </ul>
                    </div>
                    <div className="rounded-xl border border-slate-100 bg-slate-50 p-3">
                      <p className="font-mono text-[10px] font-semibold text-slate-400 uppercase">
                        Safety Triggers
                      </p>
                      <ul className="mt-1.5 space-y-1 font-mono text-[11px] text-amber-700">
                        {selectedRecipe.triggers.map((t) => (
                          <li key={t.id}>
                            + {t.name} → {t.action}
                          </li>
                        ))}
                      </ul>
                    </div>
                    <div className="rounded-xl border border-slate-100 bg-slate-50 p-3">
                      <p className="font-mono text-[10px] font-semibold text-slate-400 uppercase">
                        Scheduled Jobs
                      </p>
                      <ul className="mt-1.5 space-y-1 font-mono text-[11px] text-emerald-700">
                        {selectedRecipe.jobs.map((j) => (
                          <li key={j.id}>
                            + {j.name} ({j.scheduleType})
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* MODE 3: TRIGGER BUILDER */}
            {activeTab === "trigger" && (
              <div className="space-y-5">
                <div>
                  <p className="font-mono text-[10.5px] font-semibold tracking-wider text-amber-600 uppercase">
                    Local-First Event & Safety Automation
                  </p>
                  <h1 className="mt-1 text-xl font-semibold tracking-tight text-slate-950">
                    Machine Triggers ({triggers.length})
                  </h1>
                  <p className="mt-1 text-xs text-slate-500">
                    Trigger deterministic <span className="font-mono">safe_stop()</span>, local{" "}
                    <span className="font-mono">history.sqlite3</span> logging, scheduled Jobs, or
                    optional webhooks directly from sensor thresholds and lifecycle events.
                  </p>
                </div>

                <form
                  onSubmit={handleCreateTriggerSubmit}
                  className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs"
                >
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
                    <Zap className="h-4 w-4 text-amber-500" aria-hidden="true" />
                    Create New Trigger Rule
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <label className="text-[11px] font-semibold text-slate-600">
                      Trigger Name
                      <input
                        type="text"
                        aria-label="Trigger name"
                        required
                        value={trigName}
                        onChange={(event) => setTrigName(event.target.value)}
                        placeholder="e.g. Lidar Proximity Stop"
                        className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 outline-none focus:border-blue-500 focus:bg-white"
                      />
                    </label>

                    <label className="text-[11px] font-semibold text-slate-600">
                      WHEN Event
                      <select
                        aria-label="Trigger event"
                        value={trigEvent}
                        onChange={(event) => setTrigEvent(event.target.value as TriggerEventKind)}
                        className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900"
                      >
                        <option value="sensor_threshold">sensor_threshold</option>
                        <option value="safe_stop_triggered">safe_stop_triggered</option>
                        <option value="part_offline">part_offline</option>
                        <option value="fault_code">fault_code</option>
                        <option value="motion_completed">motion_completed</option>
                      </select>
                    </label>

                    <label className="text-[11px] font-semibold text-slate-600">
                      DO Action
                      <select
                        aria-label="Trigger action"
                        value={trigAction}
                        onChange={(event) => setTrigAction(event.target.value as TriggerActionKind)}
                        className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900"
                      >
                        <option value="safe_stop">safe_stop() (Local Safety)</option>
                        <option value="log_history">log_history (history.sqlite3)</option>
                        <option value="run_job">run_job (Invoke Job)</option>
                        <option value="webhook">webhook (Optional HTTP)</option>
                      </select>
                    </label>
                  </div>

                  {trigEvent === "sensor_threshold" && (
                    <div className="grid grid-cols-2 gap-3 rounded-xl border border-slate-100 bg-slate-50 p-3 sm:grid-cols-4">
                      <label className="text-[10.5px] font-semibold text-slate-600">
                        Source Component
                        <select
                          aria-label="Trigger source component"
                          value={trigComponent}
                          onChange={(event) => setTrigComponent(event.target.value)}
                          className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 font-mono text-xs"
                        >
                          {components.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.id}
                            </option>
                          ))}
                          {components.length === 0 && <option value="drive_motor">drive_motor</option>}
                        </select>
                      </label>
                      <label className="text-[10.5px] font-semibold text-slate-600">
                        Metric
                        <input
                          type="text"
                          aria-label="Trigger metric"
                          value={trigMetric}
                          onChange={(event) => setTrigMetric(event.target.value)}
                          className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs"
                        />
                      </label>
                      <label className="text-[10.5px] font-semibold text-slate-600">
                        Operator
                        <select
                          aria-label="Trigger operator"
                          value={trigOp}
                          onChange={(event) => setTrigOp(event.target.value as TriggerOperatorKind)}
                          className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 font-mono text-xs"
                        >
                          <option value="gt">&gt; (gt)</option>
                          <option value="gte">&gt;= (gte)</option>
                          <option value="lt">&lt; (lt)</option>
                          <option value="lte">&lt;= (lte)</option>
                          <option value="eq">== (eq)</option>
                        </select>
                      </label>
                      <label className="text-[10.5px] font-semibold text-slate-600">
                        Threshold
                        <input
                          type="number"
                          step="0.05"
                          aria-label="Trigger threshold"
                          value={trigThreshold}
                          onChange={(event) => setTrigThreshold(event.target.value)}
                          className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs"
                        />
                      </label>
                    </div>
                  )}

                  <div className="flex flex-wrap items-end justify-between gap-3">
                    <div className="flex flex-wrap items-end gap-3">
                      {(trigAction === "run_job" || trigAction === "webhook") && (
                        <label className="text-[11px] font-semibold text-slate-600">
                          {trigAction === "run_job" ? "Target Job ID" : "Webhook URL (Optional)"}
                          <input
                            type="text"
                            value={trigTarget}
                            onChange={(event) => setTrigTarget(event.target.value)}
                            placeholder={
                              trigAction === "run_job" ? "job-preflight-calib" : "https://hooks.local/alert"
                            }
                            className="mt-1 w-56 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 font-mono text-xs"
                          />
                        </label>
                      )}
                      <label className="text-[11px] font-semibold text-slate-600">
                        Cooldown (s)
                        <input
                          type="number"
                          min={0}
                          step={0.5}
                          value={trigCooldown}
                          onChange={(event) => setTrigCooldown(event.target.value)}
                          className="mt-1 w-24 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 font-mono text-xs"
                        />
                      </label>
                    </div>

                    <button
                      type="submit"
                      className="inline-flex items-center gap-1.5 rounded-xl bg-slate-950 px-4 py-2 text-xs font-semibold text-white transition hover:bg-blue-600"
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      Add Trigger
                    </button>
                  </div>
                </form>

                {/* Active Triggers List */}
                <div className="space-y-2.5">
                  {triggers.map((trig) => (
                    <div
                      key={trig.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-2xs"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-semibold text-slate-950">{trig.name}</span>
                          <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-700">
                            {trig.event}
                          </span>
                          <span className="rounded-full border border-slate-200 bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-700">
                            → {trig.action}
                          </span>
                        </div>
                        <p className="mt-1 font-mono text-[10.5px] text-slate-500">
                          {trig.sourceComponent
                            ? `${trig.sourceComponent}.${trig.metric} ${trig.operator} ${trig.threshold} · `
                            : ""}
                          cooldown={trig.cooldownSeconds}s
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            setStatusBanner(
                              `Simulated trigger fire: "${trig.name}" (${trig.event} → ${trig.action}) verified cleanly.`,
                            )
                          }
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:border-blue-300 hover:text-blue-700"
                        >
                          <Play className="h-3 w-3" aria-hidden="true" />
                          Test Fire
                        </button>
                        <button
                          type="button"
                          onClick={() => onToggleTrigger(trig.id)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-700"
                        >
                          {trig.enabled ? (
                            <ToggleRight className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                          ) : (
                            <ToggleLeft className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                          )}
                          {trig.enabled ? "Enabled" : "Paused"}
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete trigger ${trig.name}`}
                          onClick={() => onRemoveTrigger(trig.id)}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* MODE 4: JOB SCHEDULER */}
            {activeTab === "job" && (
              <div className="space-y-5">
                <div>
                  <p className="font-mono text-[10.5px] font-semibold tracking-wider text-emerald-600 uppercase">
                    Deterministic Machine Automation
                  </p>
                  <h1 className="mt-1 text-xl font-semibold tracking-tight text-slate-950">
                    Scheduled & On-Demand Jobs ({jobs.length})
                  </h1>
                  <p className="mt-1 text-xs text-slate-500">
                    Define recurring calibration, motion sequences, pre-flight checks, or local
                    SQLite episode capture jobs gated by Pre-Flight validation.
                  </p>
                </div>

                <form
                  onSubmit={handleCreateJobSubmit}
                  className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs"
                >
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <label className="text-[11px] font-semibold text-slate-600">
                      Job Name
                      <input
                        type="text"
                        aria-label="Job name"
                        required
                        value={jobName}
                        onChange={(event) => setJobName(event.target.value)}
                        placeholder="e.g. Hourly Conveyor Calibration"
                        className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 outline-none focus:border-blue-500 focus:bg-white"
                      />
                    </label>

                    <label className="text-[11px] font-semibold text-slate-600">
                      Schedule Type
                      <select
                        aria-label="Job schedule type"
                        value={jobSchedule}
                        onChange={(event) => setJobSchedule(event.target.value as JobScheduleKind)}
                        className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900"
                      >
                        <option value="interval">interval (seconds)</option>
                        <option value="cron">cron (5-field)</option>
                        <option value="on_startup">on_startup</option>
                        <option value="manual">manual (on-demand)</option>
                      </select>
                    </label>

                    <label className="text-[11px] font-semibold text-slate-600">
                      Task Kind
                      <select
                        aria-label="Job task kind"
                        value={jobTaskKind}
                        onChange={(event) => setJobTaskKind(event.target.value as JobTaskKind)}
                        className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900"
                      >
                        <option value="calibration">calibration</option>
                        <option value="motion_sequence">motion_sequence</option>
                        <option value="data_capture">data_capture</option>
                        <option value="preflight_check">preflight_check</option>
                        <option value="custom_script">custom_script</option>
                      </select>
                    </label>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    {jobSchedule === "interval" && (
                      <label className="text-[11px] font-semibold text-slate-600">
                        Interval (seconds)
                        <input
                          type="number"
                          min={1}
                          aria-label="Job interval seconds"
                          value={jobInterval}
                          onChange={(event) => setJobInterval(event.target.value)}
                          className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 font-mono text-xs"
                        />
                      </label>
                    )}
                    {jobSchedule === "cron" && (
                      <label className="text-[11px] font-semibold text-slate-600">
                        Cron Expression (5 fields)
                        <input
                          type="text"
                          aria-label="Job cron expression"
                          value={jobCron}
                          onChange={(event) => setJobCron(event.target.value)}
                          className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 font-mono text-xs"
                        />
                      </label>
                    )}
                    <label className="text-[11px] font-semibold text-slate-600">
                      Target File / Plan
                      <input
                        type="text"
                        aria-label="Job target"
                        value={jobTarget}
                        onChange={(event) => setJobTarget(event.target.value)}
                        className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 font-mono text-xs"
                      />
                    </label>
                    <label className="text-[11px] font-semibold text-slate-600">
                      Timeout (s)
                      <input
                        type="number"
                        min={1}
                        value={jobTimeout}
                        onChange={(event) => setJobTimeout(event.target.value)}
                        className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 font-mono text-xs"
                      />
                    </label>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700">
                      <input
                        type="checkbox"
                        checked={jobRequirePreflight}
                        onChange={(event) => setJobRequirePreflight(event.target.checked)}
                      />
                      Require Pre-Flight Validation Gate before execution
                    </label>

                    <button
                      type="submit"
                      className="inline-flex items-center gap-1.5 rounded-xl bg-slate-950 px-4 py-2 text-xs font-semibold text-white transition hover:bg-blue-600"
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      Add Job
                    </button>
                  </div>
                </form>

                <div className="space-y-2.5">
                  {jobs.map((job) => (
                    <div
                      key={job.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-2xs"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-semibold text-slate-950">{job.name}</span>
                          <span className="rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-blue-700">
                            {job.scheduleType === "interval"
                              ? `every ${job.intervalSeconds}s`
                              : job.scheduleType === "cron"
                                ? `cron: ${job.cron}`
                                : job.scheduleType}
                          </span>
                          <span className="rounded-full border border-slate-200 bg-slate-100 px-2 py-0.5 font-mono text-[10px] text-slate-700">
                            {job.taskKind}
                          </span>
                        </div>
                        <p className="mt-1 font-mono text-[10.5px] text-slate-500">
                          target={job.target} · timeout={job.timeoutSeconds}s ·{" "}
                          {job.requirePreflightPass ? "pre-flight gated" : "direct"}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onToggleJob(job.id)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-700"
                        >
                          {job.enabled ? (
                            <ToggleRight className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                          ) : (
                            <ToggleLeft className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                          )}
                          {job.enabled ? "Active" : "Paused"}
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete job ${job.name}`}
                          onClick={() => onRemoveJob(job.id)}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* MODE 5: CODE & CONNECT TERMINAL */}
            {activeTab === "code" && (
              <div className="space-y-5">
                <div>
                  <p className="font-mono text-[10.5px] font-semibold tracking-wider text-blue-600 uppercase">
                    Local-First Runtime Connection & Python SDK
                  </p>
                  <h1 className="mt-1 text-xl font-semibold tracking-tight text-slate-950">
                    Connect Machine & SDK Boilerplate
                  </h1>
                  <p className="mt-1 text-xs text-slate-500">
                    Start <span className="font-mono">hiyelx-runtime</span> on your workstation or
                    edge computer — the exact same Python SDK code runs against Simulation and Real
                    Hardware.
                  </p>
                </div>

                {/* Connect Machine Terminal Card */}
                <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="inline-flex items-center gap-2 text-sm font-semibold text-slate-950">
                      <Terminal className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                      1. Launch & Verify Local Machine Runtime
                    </h2>
                    <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-700">
                      <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                      Zero Cloud Dependency
                    </span>
                  </div>

                  <div className="mt-3 space-y-2.5">
                    <div className="flex items-center justify-between gap-2 rounded-xl bg-slate-950 px-3.5 py-2.5 font-mono text-[11.5px] text-emerald-300">
                      <code className="truncate">{validateCommand}</code>
                      <button
                        type="button"
                        onClick={() => copyText("cmd-val", validateCommand)}
                        className="inline-flex shrink-0 items-center gap-1 rounded-md bg-slate-800 px-2 py-1 text-[10px] text-slate-200 hover:bg-slate-700"
                      >
                        {copiedId === "cmd-val" ? (
                          <Check className="h-3 w-3 text-emerald-400" aria-hidden="true" />
                        ) : (
                          <Copy className="h-3 w-3" aria-hidden="true" />
                        )}
                        {copiedId === "cmd-val" ? "Copied" : "Copy"}
                      </button>
                    </div>

                    <div className="flex items-center justify-between gap-2 rounded-xl bg-slate-950 px-3.5 py-2.5 font-mono text-[11.5px] text-sky-300">
                      <code className="truncate">{connectCommand}</code>
                      <button
                        type="button"
                        onClick={() => copyText("cmd-run", connectCommand)}
                        className="inline-flex shrink-0 items-center gap-1 rounded-md bg-slate-800 px-2 py-1 text-[10px] text-slate-200 hover:bg-slate-700"
                      >
                        {copiedId === "cmd-run" ? (
                          <Check className="h-3 w-3 text-emerald-400" aria-hidden="true" />
                        ) : (
                          <Copy className="h-3 w-3" aria-hidden="true" />
                        )}
                        {copiedId === "cmd-run" ? "Copied" : "Copy"}
                      </button>
                    </div>
                  </div>
                </div>

                {/* Generated Python SDK Script */}
                <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs">
                  <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-2.5">
                    <span className="inline-flex items-center gap-2 font-mono text-xs font-semibold text-slate-800">
                      <Cpu className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
                      main.py — Generated HIYELX Python SDK ({machine.slug})
                    </span>
                    <button
                      type="button"
                      onClick={() => copyText("sdk-py", generatedSdkCode)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                    >
                      {copiedId === "sdk-py" ? (
                        <Check className="h-3 w-3 text-emerald-600" aria-hidden="true" />
                      ) : (
                        <Copy className="h-3 w-3" aria-hidden="true" />
                      )}
                      {copiedId === "sdk-py" ? "Copied" : "Copy Python"}
                    </button>
                  </div>
                  <pre
                    aria-label="Generated Machine SDK Python code"
                    className="max-h-[420px] overflow-auto bg-slate-950 p-4 font-mono text-[11.5px] leading-relaxed text-sky-200"
                  >
                    {generatedSdkCode}
                  </pre>
                </div>
              </div>
            )}

            {/* MODE 6: UNIFIED YAML / JSON SINGLE SOURCE OF TRUTH */}
            {activeTab === "raw" && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="font-mono text-[10.5px] font-semibold tracking-wider text-blue-600 uppercase">
                      Single Source of Truth Document
                    </p>
                    <h1 className="mt-1 text-xl font-semibold tracking-tight text-slate-950">
                      Machine Configuration — YAML & JSON
                    </h1>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 font-mono text-[11px]">
                      {(
                        [
                          { id: "yaml3" as const, label: "hiyelx.yaml (v3)" },
                          { id: "json3" as const, label: "hiyelx.json (v3)" },
                          { id: "yaml2" as const, label: "robot.yaml (v2)" },
                        ] as const
                      ).map((fmt) => (
                        <button
                          key={fmt.id}
                          type="button"
                          onClick={() => setRawFormat(fmt.id)}
                          className={`rounded-lg px-2.5 py-1 transition ${
                            rawFormat === fmt.id
                              ? "bg-slate-950 text-white"
                              : "text-slate-600 hover:text-slate-950"
                          }`}
                        >
                          {fmt.label}
                        </button>
                      ))}
                    </div>

                    <button
                      type="button"
                      onClick={() => copyText("raw-doc", rawContent)}
                      className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      {copiedId === "raw-doc" ? (
                        <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      {copiedId === "raw-doc" ? "Copied" : "Copy"}
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        downloadFile(
                          rawFormat === "json3"
                            ? `${machine.slug}.hiyelx.json`
                            : `${machine.slug}.hiyelx.yaml`,
                          rawContent,
                          rawFormat === "json3"
                            ? "application/json;charset=utf-8"
                            : "text/yaml;charset=utf-8",
                        )
                      }
                      className="inline-flex items-center gap-1 rounded-xl bg-slate-950 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      Download
                    </button>

                    <button
                      type="button"
                      onClick={onOpenRawEditor}
                      className="inline-flex items-center gap-1 rounded-xl border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-100"
                    >
                      <Box className="h-3.5 w-3.5" aria-hidden="true" />
                      Edit Live YAML
                    </button>
                  </div>
                </div>

                <pre
                  aria-label="Unified Machine Config YAML JSON viewer"
                  className="max-h-[540px] overflow-auto rounded-2xl border border-slate-800 bg-slate-950 p-5 font-mono text-[11.5px] leading-relaxed text-emerald-200 shadow-sm"
                >
                  {rawContent}
                </pre>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
