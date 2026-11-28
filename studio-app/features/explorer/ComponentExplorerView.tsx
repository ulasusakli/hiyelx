import { useMemo, useState } from "react";
import {
  ArrowUpRight,
  CheckCircle2,
  Layers,
  Package,
  Plus,
  Search,
  ShieldAlert,
  Sliders,
  TerminalSquare,
  Trash2,
} from "lucide-react";
import type { ComponentDefinition, RobotConfig } from "@hiyelx/config-engine";
import {
  RUNTIME_COMPONENT_CATEGORIES,
  type RuntimeComponentCategory,
} from "@hiyelx/graph-engine";
import {
  COMPONENT_CAPABILITIES,
  evaluateManifestCompatibility,
  filterManifests,
  type ComponentCapability,
  type ComponentManifest,
} from "@hiyelx/manifest-engine";
import {
  HardwareVisual,
  MODEL_SETTING_SCHEMAS,
  StatusBadge,
  formatComponentQuickSpecs,
} from "@hiyelx/ui";

export function ComponentExplorerView({
  catalog,
  runtimeVersion,
  robotConfig,
  canAddToRobot,
  onAddManifestComponent,
  onUpdateComponentSettings,
  onRemoveComponent,
  onInspectInBuilder,
}: {
  readonly catalog: readonly ComponentManifest[];
  readonly runtimeVersion: string;
  readonly robotConfig: RobotConfig | null;
  readonly canAddToRobot: boolean;
  readonly onAddManifestComponent: (
    manifest: ComponentManifest,
    options?: {
      readonly customId?: string;
      readonly dependsOn?: readonly string[];
      readonly navigateToBuilder?: boolean;
    },
  ) => void;
  readonly onUpdateComponentSettings: (
    componentId: string,
    settings: Record<string, unknown>,
  ) => void;
  readonly onRemoveComponent: (componentId: string) => void;
  readonly onInspectInBuilder: (componentId: string) => void;
}) {
  const [subMode, setSubMode] = useState<"catalog" | "installed">("catalog");
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<RuntimeComponentCategory | "all">("all");
  const [capability, setCapability] = useState<ComponentCapability | "all">("all");
  const [compatibleOnly, setCompatibleOnly] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(catalog[0]?.id ?? null);
  const [customComponentId, setCustomComponentId] = useState("");
  const [selectedDependency, setSelectedDependency] = useState("");
  const [selectedInstalledId, setSelectedInstalledId] = useState<string | null>(
    robotConfig?.components[0]?.id ?? null,
  );
  const [addedFeedback, setAddedFeedback] = useState<string | null>(null);

  const installedComponents = robotConfig?.components ?? [];

  const installedCountByModel = useMemo(() => {
    const counts = new Map<string, number>();
    for (const comp of installedComponents) {
      counts.set(comp.model, (counts.get(comp.model) ?? 0) + 1);
    }
    return counts;
  }, [installedComponents]);

  const filtered = useMemo(
    () =>
      filterManifests(catalog, {
        query,
        category,
        capability,
        compatibleOnly,
        runtimeVersion,
      }),
    [catalog, query, category, capability, compatibleOnly, runtimeVersion],
  );

  const selected = filtered.find((item) => item.id === selectedId) ?? filtered[0] ?? null;

  const selectedReport = useMemo(
    () =>
      selected !== null
        ? evaluateManifestCompatibility(selected, runtimeVersion, catalog)
        : null,
    [selected, runtimeVersion, catalog],
  );

  const selectedInstalled: ComponentDefinition | null = useMemo(
    () =>
      installedComponents.find((c) => c.id === selectedInstalledId) ??
      installedComponents[0] ??
      null,
    [installedComponents, selectedInstalledId],
  );

  const selectedInstalledManifest = useMemo(
    () =>
      selectedInstalled
        ? (catalog.find((m) => m.model === selectedInstalled.model) ?? null)
        : null,
    [catalog, selectedInstalled],
  );

  function triggerAdd(navigateToBuilder: boolean) {
    if (!selected || !selectedReport?.compatible || !canAddToRobot) return;
    const cleanCustomId = customComponentId
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_]+/g, "_")
      .replace(/^_+|_+$/g, "");
    onAddManifestComponent(selected, {
      ...(cleanCustomId.length > 0 ? { customId: cleanCustomId } : {}),
      ...(selectedDependency.length > 0 ? { dependsOn: [selectedDependency] } : {}),
      navigateToBuilder,
    });
    setCustomComponentId("");
    setSelectedDependency("");
    if (!navigateToBuilder) {
      setAddedFeedback(`Added ${cleanCustomId || selected.model} to robot.yaml`);
    }
  }

  return (
    <section
      aria-label="Component and Driver Explorer"
      className="flex min-h-0 flex-1 flex-col overflow-hidden bg-[#f6f8fb] text-slate-900"
    >
      {/* Top Mode Switcher: Catalog vs In This Robot */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 bg-white px-6 py-3">
        <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100/80 p-1">
          <button
            type="button"
            aria-pressed={subMode === "catalog"}
            onClick={() => setSubMode("catalog")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-medium transition ${
              subMode === "catalog"
                ? "bg-white text-slate-900 shadow-2xs"
                : "text-slate-500 hover:text-slate-900"
            }`}
          >
            <Package className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
            HIYELX Catalog ({catalog.length})
          </button>
          <button
            type="button"
            aria-pressed={subMode === "installed"}
            onClick={() => setSubMode("installed")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-medium transition ${
              subMode === "installed"
                ? "bg-white text-slate-900 shadow-2xs"
                : "text-slate-500 hover:text-slate-900"
            }`}
          >
            <Layers className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
            In This Robot ({installedComponents.length})
          </button>
        </div>

        <div className="flex items-center gap-2 text-xs text-slate-500">
          {addedFeedback && (
            <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 font-mono text-[11px] font-medium text-emerald-700">
              {addedFeedback}
            </span>
          )}
          <span className="font-mono text-[11px] text-slate-400">
            Runtime target v{runtimeVersion}
          </span>
        </div>
      </div>

      {subMode === "catalog" ? (
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-5 overflow-hidden p-6 lg:grid-cols-12">
          {/* Left Visual Hardware Catalog */}
          <div className="flex min-h-0 flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xs lg:col-span-7">
            <div className="flex flex-wrap items-center gap-2.5 border-b border-slate-100 bg-slate-50/70 p-4">
              <div className="relative min-w-[200px] flex-1">
                <Search
                  className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  aria-label="Search components and drivers"
                  type="text"
                  className="w-full rounded-xl border border-slate-200 bg-white py-1.5 pr-3 pl-8 text-xs text-slate-900 placeholder:text-slate-400 outline-none focus:border-blue-500"
                  placeholder="Search id, model, or driver name..."
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
              </div>

              <select
                aria-label="Filter by category"
                className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700"
                value={category}
                onChange={(event) =>
                  setCategory(event.target.value as RuntimeComponentCategory | "all")
                }
              >
                <option value="all">All categories</option>
                {RUNTIME_COMPONENT_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter by capability"
                className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-700"
                value={capability}
                onChange={(event) =>
                  setCapability(event.target.value as ComponentCapability | "all")
                }
              >
                <option value="all">All capabilities</option>
                {COMPONENT_CAPABILITIES.map((cap) => (
                  <option key={cap} value={cap}>
                    {cap}
                  </option>
                ))}
              </select>

              <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600">
                <input
                  type="checkbox"
                  checked={compatibleOnly}
                  onChange={(event) => setCompatibleOnly(event.target.checked)}
                  className="accent-blue-600"
                />
                Compatible only
              </label>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto p-4">
              <p className="mb-3 text-xs text-slate-500">
                Showing {filtered.length} of {catalog.length} manifests (Runtime target v
                {runtimeVersion})
              </p>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {filtered.map((item) => {
                  const report = evaluateManifestCompatibility(item, runtimeVersion, catalog);
                  const isSelected = selected?.id === item.id;
                  const countInRobot = installedCountByModel.get(item.model) ?? 0;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      className={`group flex flex-col overflow-hidden rounded-2xl border text-left transition ${
                        isSelected
                          ? "border-blue-500 bg-blue-50/30 ring-2 ring-blue-500/12"
                          : "border-slate-200 bg-white hover:border-slate-300 hover:shadow-xs"
                      }`}
                      onClick={() => {
                        setSelectedId(item.id);
                        setAddedFeedback(null);
                      }}
                    >
                      <div
                        className="relative flex h-20 items-center justify-center border-b border-slate-100"
                        style={{
                          background:
                            "radial-gradient(65% 85% at 50% 80%, #eff6ff 0%, #f8fafc 60%, #f1f5f9 100%)",
                        }}
                      >
                        <HardwareVisual model={item.model} category={item.category} size="md" />
                        <div className="absolute top-2 right-2 flex items-center gap-1">
                          {countInRobot > 0 && (
                            <span className="rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-blue-700">
                              ×{countInRobot} active
                            </span>
                          )}
                          <StatusBadge tone={report.compatible ? "success" : "error"}>
                            {report.compatible ? "Compatible" : "Incompatible"}
                          </StatusBadge>
                        </div>
                      </div>
                      <div className="p-3.5">
                        <span className="text-xs font-semibold text-slate-900">{item.name}</span>
                        <p className="mt-0.5 font-mono text-[11px] text-blue-600">{item.model}</p>
                        <p className="mt-1 line-clamp-2 text-[11.5px] leading-relaxed text-slate-500">
                          {item.description ?? item.id}
                        </p>
                        <div className="mt-2.5 flex flex-wrap gap-1.5">
                          <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[10px] text-slate-600">
                            {item.type}
                          </span>
                          <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[10px] text-slate-600">
                            {item.category}
                          </span>
                          <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[10px] text-slate-500">
                            v{item.version}
                          </span>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
              {filtered.length === 0 && (
                <p className="py-12 text-center text-xs text-slate-400">
                  No manifests match the active filters.
                </p>
              )}
            </div>
          </div>

          {/* Right Hardware Spec Sheet & Quick Provisioner */}
          <div className="flex min-h-0 flex-col overflow-y-auto rounded-2xl border border-slate-200/90 bg-white p-5 shadow-2xs lg:col-span-5">
            {selected !== null && selectedReport !== null ? (
              <div className="space-y-5">
                {/* Large Studio Hardware Visual */}
                <div className="overflow-hidden rounded-2xl border border-slate-200/80">
                  <div
                    className="relative flex h-32 items-center justify-center border-b border-slate-100"
                    style={{
                      background:
                        "radial-gradient(65% 85% at 50% 80%, #eff6ff 0%, #f8fafc 60%, #f1f5f9 100%)",
                    }}
                  >
                    <HardwareVisual model={selected.model} category={selected.category} size="lg" />
                    <span className="absolute top-3 left-3 rounded-full border border-slate-200 bg-white/90 px-2.5 py-0.5 font-mono text-[10.5px] font-medium text-slate-600">
                      {selected.category} · {selected.type}
                    </span>
                  </div>
                  <div className="bg-white p-4">
                    <p className="text-[10.5px] font-semibold tracking-wider text-blue-600 uppercase">
                      Manifest &amp; Hardware Spec Sheet
                    </p>
                    <h2 className="mt-0.5 text-base font-semibold text-slate-900">
                      {selected.name}
                    </h2>
                    <p className="font-mono text-xs text-slate-500">
                      {selected.id} · manifest v{selected.manifest_version}
                    </p>
                    {selected.description && (
                      <p className="mt-2 text-xs leading-relaxed text-slate-600">
                        {selected.description}
                      </p>
                    )}
                  </div>
                </div>

                {/* Provision to Robot Form */}
                <div className="space-y-3 rounded-2xl border border-blue-200/80 bg-blue-50/40 p-4 text-xs">
                  <p className="font-semibold text-slate-800">Add Component to Active Robot</p>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="explorer-custom-id"
                        className="mb-1 block text-[11px] font-medium text-slate-600"
                      >
                        Component ID (optional)
                      </label>
                      <input
                        id="explorer-custom-id"
                        type="text"
                        value={customComponentId}
                        onChange={(e) => setCustomComponentId(e.target.value)}
                        placeholder={`auto (${selected.model.replaceAll(".", "_")}_N)`}
                        className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="explorer-depends-on"
                        className="mb-1 block text-[11px] font-medium text-slate-600"
                      >
                        Depends On (optional)
                      </label>
                      <select
                        id="explorer-depends-on"
                        value={selectedDependency}
                        onChange={(e) => setSelectedDependency(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-800 focus:border-blue-500 focus:outline-none"
                      >
                        <option value="">None (root)</option>
                        {installedComponents.map((comp) => (
                          <option key={comp.id} value={comp.id}>
                            {comp.id}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      disabled={!selectedReport.compatible || !canAddToRobot}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white shadow-2xs transition hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-400"
                      onClick={() => triggerAdd(true)}
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      Add to Robot Builder
                    </button>
                    <button
                      type="button"
                      disabled={!selectedReport.compatible || !canAddToRobot}
                      className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-40"
                      onClick={() => triggerAdd(false)}
                    >
                      Add &amp; Stay
                    </button>
                  </div>
                </div>

                {/* Compatibility Check */}
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-700">Compatibility Check</span>
                    {selectedReport.compatible ? (
                      <StatusBadge tone="success">
                        <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                        Runtime &gt;= {selected.runtime.min_version}
                      </StatusBadge>
                    ) : (
                      <StatusBadge tone="error">
                        <ShieldAlert className="h-3 w-3" aria-hidden="true" />
                        {selectedReport.status}
                      </StatusBadge>
                    )}
                  </div>
                  {selectedReport.issues.length > 0 && (
                    <ul className="mt-2 list-disc space-y-1 pl-4 text-rose-600">
                      {selectedReport.issues.map((issue, idx) => (
                        <li key={idx}>{issue.message}</li>
                      ))}
                    </ul>
                  )}
                </div>

                {/* Capabilities */}
                <div>
                  <h3 className="mb-2 text-xs font-semibold text-slate-500">
                    Declared Capabilities ({selected.capabilities.length})
                  </h3>
                  <div className="flex flex-wrap gap-1.5">
                    {selected.capabilities.map((cap) => (
                      <span
                        key={cap}
                        className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 font-mono text-[11px] text-emerald-700"
                      >
                        {cap}
                      </span>
                    ))}
                  </div>
                </div>

                {/* Interfaces */}
                <div>
                  <h3 className="mb-2 text-xs font-semibold text-slate-500">
                    Interfaces ({selected.interfaces.length})
                  </h3>
                  <ul className="space-y-1.5 font-mono text-xs text-slate-700">
                    {selected.interfaces.map((iface) => (
                      <li
                        key={iface.name}
                        className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50/60 px-3 py-2"
                      >
                        <span className="font-medium text-slate-900">{iface.name}</span>
                        <span className="text-slate-500">
                          {iface.direction} · {iface.type}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>

                {/* Default Settings Table */}
                {Object.keys(selected.configuration.defaults).length > 0 && (
                  <div>
                    <h3 className="mb-2 text-xs font-semibold text-slate-500">
                      Default Hardware Settings
                    </h3>
                    <div className="overflow-hidden rounded-xl border border-slate-200">
                      <dl className="divide-y divide-slate-100 font-mono text-xs">
                        {Object.entries(selected.configuration.defaults).map(([key, val]) => (
                          <div
                            key={key}
                            className="flex items-center justify-between bg-white px-3 py-1.5"
                          >
                            <dt className="text-slate-500">{key}</dt>
                            <dd className="font-semibold text-slate-800">{String(val)}</dd>
                          </div>
                        ))}
                      </dl>
                    </div>
                  </div>
                )}

                {selected.scaffold_command && (
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                    <p className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-blue-600">
                      <TerminalSquare className="h-3.5 w-3.5" aria-hidden="true" />
                      External Driver SDK Scaffold (CLI)
                    </p>
                    <code className="block overflow-x-auto font-mono text-[11px] text-slate-800">
                      {selected.scaffold_command}
                    </code>
                  </div>
                )}
              </div>
            ) : (
              <p className="text-xs text-slate-400">Select a manifest to inspect its contract.</p>
            )}
          </div>
        </div>
      ) : (
        /* Installed Robot Inventory View */
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-5 overflow-hidden p-6 lg:grid-cols-12">
          <div className="flex min-h-0 flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xs lg:col-span-7">
            <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/70 px-5 py-3.5">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Configured Robot Components ({installedComponents.length})
                </h2>
                <p className="text-xs text-slate-500">
                  Synced directly with <code className="font-mono">hiyelx.yaml</code> and Visual
                  Robot Builder.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSubMode("catalog")}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Add from Catalog
              </button>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto p-4">
              {installedComponents.length === 0 ? (
                <div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-slate-200 py-14 text-center">
                  <p className="text-sm font-semibold text-slate-700">No components in robot</p>
                  <p className="text-xs text-slate-500">
                    Add actuators or sensors from the HIYELX Catalog or type them in Config &amp;
                    YAML.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {installedComponents.map((comp) => {
                    const isSelected = selectedInstalled?.id === comp.id;
                    const specs = formatComponentQuickSpecs(comp.model, comp.settings);
                    return (
                      <button
                        key={comp.id}
                        type="button"
                        onClick={() => setSelectedInstalledId(comp.id)}
                        className={`flex flex-col overflow-hidden rounded-2xl border text-left transition ${
                          isSelected
                            ? "border-blue-500 bg-blue-50/35 ring-2 ring-blue-500/12"
                            : "border-slate-200 bg-white hover:border-slate-300"
                        }`}
                      >
                        <div
                          className="relative flex h-20 items-center justify-center border-b border-slate-100"
                          style={{
                            background:
                              "radial-gradient(65% 85% at 50% 80%, #eff6ff 0%, #f8fafc 60%, #f1f5f9 100%)",
                          }}
                        >
                          <HardwareVisual model={comp.model} category={comp.category} size="md" />
                          <span className="absolute top-2 right-2 rounded-full border border-slate-200 bg-white px-2 py-0.5 font-mono text-[10px] text-slate-600">
                            {comp.category}
                          </span>
                        </div>
                        <div className="p-3.5">
                          <div className="font-mono text-xs font-semibold text-slate-900">
                            {comp.id}
                          </div>
                          <p className="mt-0.5 font-mono text-[11px] text-blue-600">{comp.model}</p>
                          <div className="mt-2 flex flex-wrap gap-1">
                            {specs.map((chip) => (
                              <span
                                key={chip}
                                className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600"
                              >
                                {chip}
                              </span>
                            ))}
                            {comp.depends_on.length > 0 && (
                              <span className="rounded bg-blue-50 px-1.5 py-0.5 font-mono text-[10px] text-blue-700">
                                deps: {comp.depends_on.join(", ")}
                              </span>
                            )}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Right Live Installed Component Inspector */}
          <div className="flex min-h-0 flex-col overflow-y-auto rounded-2xl border border-slate-200/90 bg-white p-5 shadow-2xs lg:col-span-5">
            {selectedInstalled ? (
              <div className="space-y-5 text-xs">
                <div className="overflow-hidden rounded-2xl border border-slate-200/80">
                  <div
                    className="flex h-28 items-center justify-center border-b border-slate-100"
                    style={{
                      background:
                        "radial-gradient(65% 85% at 50% 80%, #eff6ff 0%, #f8fafc 60%, #f1f5f9 100%)",
                    }}
                  >
                    <HardwareVisual
                      model={selectedInstalled.model}
                      category={selectedInstalled.category}
                      size="lg"
                    />
                  </div>
                  <div className="flex items-start justify-between gap-2 p-4">
                    <div>
                      <h3 className="font-mono text-sm font-semibold text-slate-900">
                        {selectedInstalled.id}
                      </h3>
                      <p className="font-mono text-xs text-blue-600">
                        {selectedInstalled.model} · {selectedInstalled.category}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onInspectInBuilder(selectedInstalled.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 font-medium text-blue-700 hover:bg-blue-100"
                    >
                      Open in Builder
                      <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                {/* Inline Live Parameter Editor */}
                <div className="space-y-3 rounded-2xl border border-slate-200/90 bg-slate-50/70 p-4">
                  <p className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
                    <Sliders className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
                    Live Settings (Syncs to YAML)
                  </p>
                  <div className="space-y-2.5">
                    {(MODEL_SETTING_SCHEMAS[selectedInstalled.model] ?? []).map((field) => {
                      const val = selectedInstalled.settings[field.key];
                      return (
                        <div key={field.key}>
                          <label className="mb-1 flex justify-between text-[11px] font-medium text-slate-600">
                            <span>{field.label}</span>
                            {field.unit && (
                              <span className="font-mono text-slate-400">{field.unit}</span>
                            )}
                          </label>
                          {field.type === "select" && field.options ? (
                            <select
                              value={String(val ?? field.options[0] ?? "")}
                              onChange={(e) =>
                                onUpdateComponentSettings(selectedInstalled.id, {
                                  ...selectedInstalled.settings,
                                  [field.key]: e.target.value,
                                })
                              }
                              className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900"
                            >
                              {field.options.map((opt) => (
                                <option key={opt} value={opt}>
                                  {opt}
                                </option>
                              ))}
                            </select>
                          ) : field.type === "number" ? (
                            <input
                              type="number"
                              step={field.step ?? 1}
                              value={typeof val === "number" ? val : ""}
                              onChange={(e) => {
                                const num = Number(e.target.value);
                                if (Number.isFinite(num)) {
                                  onUpdateComponentSettings(selectedInstalled.id, {
                                    ...selectedInstalled.settings,
                                    [field.key]: num,
                                  });
                                }
                              }}
                              className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900"
                            />
                          ) : (
                            <input
                              type="text"
                              value={String(val ?? "")}
                              onChange={(e) =>
                                onUpdateComponentSettings(selectedInstalled.id, {
                                  ...selectedInstalled.settings,
                                  [field.key]: e.target.value,
                                })
                              }
                              className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900"
                            />
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {selectedInstalledManifest && (
                  <div>
                    <h4 className="mb-2 font-semibold text-slate-500">Capabilities</h4>
                    <div className="flex flex-wrap gap-1.5">
                      {selectedInstalledManifest.capabilities.map((cap) => (
                        <span
                          key={cap}
                          className="rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-mono text-[10.5px] text-emerald-700"
                        >
                          {cap}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => onRemoveComponent(selectedInstalled.id)}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 font-medium text-rose-700 hover:bg-rose-100"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Remove {selectedInstalled.id} from Robot
                </button>
              </div>
            ) : (
              <p className="text-xs text-slate-400">
                Select a configured component to inspect or edit its live settings.
              </p>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
