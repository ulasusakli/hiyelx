import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  BadgeCheck,
  Calendar,
  CheckCircle2,
  Cpu,
  Folder,
  Globe2,
  Layers,
  Package,
  Plus,
  Scale,
  Search,
  ShieldCheck,
  Sparkles,
  Star,
  Tag,
  UserCheck,
  X,
} from "lucide-react";
import type { BuiltInModelSpec } from "@hiyelx/config-engine";
import { HardwareVisual } from "@hiyelx/ui";
import {
  HIYELX_COMPONENT_PROFILES,
  HIYELX_ROBOT_TEMPLATES,
  type BuilderFolder,
  type ComponentCatalogProfile,
  type ComponentSourceTier,
  type RobotTemplateSpec,
} from "@hiyelx/workspace-engine";

export interface AddComponentModalPayload {
  readonly spec: BuiltInModelSpec;
  readonly customId: string;
  readonly dependsOn: readonly string[];
  readonly folderId: string | null;
  readonly initialSettings: Record<string, unknown>;
}

export type CatalogModalTab = "components" | "templates";
type SourceFilter = "all" | ComponentSourceTier;
type TemplateFilter = "all" | "favorites" | ComponentSourceTier;
type CategoryFilter = "all" | ComponentCatalogProfile["category"];

function tierBadge(tier: ComponentSourceTier): {
  readonly label: string;
  readonly className: string;
} {
  if (tier === "hiyelx_official") {
    return {
      label: "HIYELX Official",
      className: "border-blue-200 bg-blue-50 text-blue-700",
    };
  }
  if (tier === "simulation") {
    return {
      label: "Simulation",
      className: "border-emerald-200 bg-emerald-50 text-emerald-700",
    };
  }
  return {
    label: "Community",
    className: "border-violet-200 bg-violet-50 text-violet-700",
  };
}

function suggestUniqueId(model: string, existingIds: readonly string[]): string {
  const existing = new Set(existingIds);
  const shortBase = model
    .replace(/^(sim|mock|community|arm\.hiyelx|motor\.dynamixel)\./, "")
    .replace(/[^a-zA-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .toLowerCase();
  const base = shortBase || "component";
  if (!existing.has(base)) return base;
  let suffix = 2;
  while (existing.has(`${base}_${suffix}`)) {
    suffix += 1;
  }
  return `${base}_${suffix}`;
}

export function ComponentCatalogModal({
  open,
  initialTab = "components",
  existingComponentIds,
  folders,
  defaultFolderId = null,
  favoriteTemplateIds = [],
  onToggleFavoriteTemplate,
  onApplyRobotTemplate,
  onClose,
  onAddComponent,
}: {
  readonly open: boolean;
  readonly initialTab?: CatalogModalTab;
  readonly existingComponentIds: readonly string[];
  readonly folders: readonly BuilderFolder[];
  readonly defaultFolderId?: string | null;
  readonly favoriteTemplateIds?: readonly string[];
  readonly onToggleFavoriteTemplate?: (templateId: string) => void;
  readonly onApplyRobotTemplate?: (template: RobotTemplateSpec) => void;
  readonly onClose: () => void;
  readonly onAddComponent: (payload: AddComponentModalPayload) => void;
}) {
  const [activeTab, setActiveTab] = useState<CatalogModalTab>(initialTab);
  const [search, setSearch] = useState("");
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>("all");
  const [templateFilter, setTemplateFilter] = useState<TemplateFilter>("all");
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>("all");
  const [selectedModel, setSelectedModel] = useState<string>(
    HIYELX_COMPONENT_PROFILES[0]?.model ?? "arm.hiyelx.ur5e",
  );
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(
    HIYELX_ROBOT_TEMPLATES[0]?.id ?? "tpl-abb-irb120-6dof",
  );
  const [customId, setCustomId] = useState("");
  const [folderId, setFolderId] = useState<string>(defaultFolderId ?? "");
  const [dependsOn, setDependsOn] = useState<readonly string[]>([]);
  const [settingsJson, setSettingsJson] = useState("{}");

  useEffect(() => {
    if (open) {
      setActiveTab(initialTab);
    }
  }, [initialTab, open]);

  const favoriteSet = useMemo(() => new Set(favoriteTemplateIds), [favoriteTemplateIds]);

  const filteredTemplates = useMemo(() => {
    const q = search.trim().toLowerCase();
    return HIYELX_ROBOT_TEMPLATES.filter((tpl) => {
      if (templateFilter === "favorites" && !favoriteSet.has(tpl.id)) return false;
      if (
        templateFilter !== "all" &&
        templateFilter !== "favorites" &&
        tpl.sourceTier !== templateFilter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        tpl.name.toLowerCase().includes(q) ||
        tpl.id.toLowerCase().includes(q) ||
        tpl.publisher.toLowerCase().includes(q) ||
        tpl.summary.toLowerCase().includes(q) ||
        tpl.components.some((c) => c.model.toLowerCase().includes(q))
      );
    });
  }, [favoriteSet, search, templateFilter]);

  const activeTemplate = useMemo(
    () =>
      filteredTemplates.find((t) => t.id === selectedTemplateId) ??
      filteredTemplates[0] ??
      HIYELX_ROBOT_TEMPLATES[0]!,
    [filteredTemplates, selectedTemplateId],
  );

  const filteredProfiles = useMemo(() => {
    const q = search.trim().toLowerCase();
    return HIYELX_COMPONENT_PROFILES.filter((profile) => {
      if (sourceFilter !== "all" && profile.sourceTier !== sourceFilter) return false;
      if (categoryFilter !== "all" && profile.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        profile.name.toLowerCase().includes(q) ||
        profile.model.toLowerCase().includes(q) ||
        profile.publisher.toLowerCase().includes(q) ||
        profile.summary.toLowerCase().includes(q) ||
        profile.capabilities.some((cap) => cap.toLowerCase().includes(q))
      );
    });
  }, [categoryFilter, search, sourceFilter]);

  const activeProfile = useMemo(
    () =>
      filteredProfiles.find((p) => p.model === selectedModel) ??
      filteredProfiles[0] ??
      HIYELX_COMPONENT_PROFILES[0]!,
    [filteredProfiles, selectedModel],
  );

  // Reset form defaults whenever modal opens or user switches selected component profile
  useEffect(() => {
    if (!open) return;
    setCustomId(suggestUniqueId(activeProfile.model, existingComponentIds));
    setSettingsJson(JSON.stringify(activeProfile.defaultSettings, null, 2));
    setDependsOn([]);
  }, [activeProfile, existingComponentIds, open]);

  useEffect(() => {
    if (open) {
      setFolderId(defaultFolderId ?? "");
    }
  }, [defaultFolderId, open]);

  const parsedSettingsResult = useMemo(() => {
    try {
      const parsed: unknown = JSON.parse(settingsJson);
      if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
        return { ok: false as const, error: "JSON config must be an object ({ ... })." };
      }
      return { ok: true as const, value: parsed as Record<string, unknown> };
    } catch (err) {
      return {
        ok: false as const,
        error: err instanceof Error ? err.message : "Invalid JSON syntax.",
      };
    }
  }, [settingsJson]);

  const trimmedId = customId.trim();
  const idCollision = existingComponentIds.includes(trimmedId);
  const canInstall = trimmedId.length > 0 && !idCollision && parsedSettingsResult.ok;

  useEffect(() => {
    if (!open) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose, open]);

  if (!open) return null;

  function toggleDependency(depId: string) {
    setDependsOn((prev) =>
      prev.includes(depId) ? prev.filter((id) => id !== depId) : [...prev, depId],
    );
  }

  function handleConfirmInstall(event: React.FormEvent) {
    event.preventDefault();
    if (!canInstall || !parsedSettingsResult.ok) return;
    onAddComponent({
      spec: {
        model: activeProfile.model,
        label: activeProfile.name,
        category: activeProfile.category,
        defaultSettings: activeProfile.defaultSettings,
        capabilities: activeProfile.capabilities,
      },
      customId: trimmedId,
      dependsOn,
      folderId: folderId || null,
      initialSettings: parsedSettingsResult.value,
    });
    onClose();
  }

  const tierCounts = {
    all: HIYELX_COMPONENT_PROFILES.length,
    hiyelx_official: HIYELX_COMPONENT_PROFILES.filter((p) => p.sourceTier === "hiyelx_official")
      .length,
    simulation: HIYELX_COMPONENT_PROFILES.filter((p) => p.sourceTier === "simulation").length,
    community: HIYELX_COMPONENT_PROFILES.filter((p) => p.sourceTier === "community").length,
  };

  const templateCounts = {
    all: HIYELX_ROBOT_TEMPLATES.length,
    favorites: HIYELX_ROBOT_TEMPLATES.filter((t) => favoriteSet.has(t.id)).length,
    hiyelx_official: HIYELX_ROBOT_TEMPLATES.filter((t) => t.sourceTier === "hiyelx_official")
      .length,
    simulation: HIYELX_ROBOT_TEMPLATES.filter((t) => t.sourceTier === "simulation").length,
    community: HIYELX_ROBOT_TEMPLATES.filter((t) => t.sourceTier === "community").length,
  };

  const activeTier = tierBadge(activeProfile.sourceTier);
  const activeTplTier = tierBadge(activeTemplate.sourceTier);

  return (
    <div
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-[2px]"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Component Catalog Modal"
        className="flex h-[min(86vh,760px)] w-full max-w-[1060px] flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white text-slate-900 shadow-2xl"
      >
        {/* Top Modal Header with Apple-style Top-Left Close Button */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 px-5 py-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              aria-label="Close Component Catalog"
              title="Close (Esc)"
              onClick={onClose}
              className="group flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-rose-400/70 bg-rose-500 text-rose-950/75 shadow-2xs transition hover:bg-rose-600 hover:text-white focus:outline-none focus:ring-2 focus:ring-rose-400/50"
            >
              <X className="h-3.5 w-3.5 stroke-[2.5]" aria-hidden="true" />
            </button>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-950 text-white shadow-2xs">
              <Package className="h-4.5 w-4.5 text-blue-400" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-950">
                HIYELX Component &amp; Template Registry
              </h2>
              <p className="text-[11px] text-slate-500">
                Install individual HAL drivers or apply complete Community / Official Robot
                Templates with unique IDs &amp; Favorites
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* Mode Switcher: Components | Templates & Favorites */}
            <div
              role="tablist"
              aria-label="Registry browse mode"
              className="inline-flex rounded-xl border border-slate-200 bg-slate-100/80 p-0.5"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "components"}
                onClick={() => setActiveTab("components")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-[11px] font-semibold transition ${
                  activeTab === "components"
                    ? "bg-white text-slate-950 shadow-2xs"
                    : "text-slate-500 hover:text-slate-900"
                }`}
              >
                <Cpu className="h-3.5 w-3.5" aria-hidden="true" />
                Components ({HIYELX_COMPONENT_PROFILES.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "templates"}
                onClick={() => setActiveTab("templates")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-[11px] font-semibold transition ${
                  activeTab === "templates"
                    ? "bg-white text-slate-950 shadow-2xs"
                    : "text-slate-500 hover:text-slate-900"
                }`}
              >
                <Star className="h-3.5 w-3.5 text-amber-500" aria-hidden="true" />
                Templates &amp; Favorites ({HIYELX_ROBOT_TEMPLATES.length})
              </button>
            </div>

            <div className="relative w-56">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                type="search"
                aria-label="Search component registry"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search ABB, KUKA, UR5e, ID..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50/70 py-1.5 pr-3 pl-8 text-xs text-slate-900 outline-none transition focus:border-blue-500 focus:bg-white"
              />
            </div>
            <button
              type="button"
              aria-label="Close component catalog modal"
              onClick={onClose}
              className="rounded-xl p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-800"
            >
              <X className="h-4.5 w-4.5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* =====================================================================
            TAB A: INDIVIDUAL COMPONENTS REGISTRY
            ===================================================================== */}
        {activeTab === "components" && (
          <>
        {/* Filter Bar: HIYELX Official / Simulation / Community + Categories */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-slate-50/70 px-6 py-2.5">
          <div
            role="group"
            aria-label="Filter components by source"
            className="flex flex-wrap items-center gap-1.5"
          >
            {(
              [
                { id: "all" as const, label: `All (${tierCounts.all})`, icon: Layers },
                {
                  id: "hiyelx_official" as const,
                  label: `HIYELX Official (${tierCounts.hiyelx_official})`,
                  icon: BadgeCheck,
                },
                {
                  id: "simulation" as const,
                  label: `Simulation (${tierCounts.simulation})`,
                  icon: Sparkles,
                },
                {
                  id: "community" as const,
                  label: `Community (${tierCounts.community})`,
                  icon: Globe2,
                },
              ] as const
            ).map((pill) => {
              const Icon = pill.icon;
              const active = sourceFilter === pill.id;
              return (
                <button
                  key={pill.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setSourceFilter(pill.id)}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-semibold transition ${
                    active
                      ? "border-slate-950 bg-slate-950 text-white shadow-2xs"
                      : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-950"
                  }`}
                >
                  <Icon className="h-3 w-3" aria-hidden="true" />
                  {pill.label}
                </button>
              );
            })}
          </div>

          <div
            role="group"
            aria-label="Filter components by category"
            className="flex items-center gap-1 rounded-xl border border-slate-200/80 bg-white p-0.5"
          >
            {(["all", "actuator", "spatial", "feedback", "vision"] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                aria-pressed={categoryFilter === cat}
                onClick={() => setCategoryFilter(cat)}
                className={`rounded-lg px-2.5 py-1 text-[10.5px] font-medium capitalize transition ${
                  categoryFilter === cat
                    ? "bg-blue-600 text-white"
                    : "text-slate-500 hover:text-slate-900"
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        {/* 2-Column Split: Left Component List | Right Profile & Controlled Add Form */}
        <div className="grid min-h-0 flex-1 grid-cols-1 divide-y divide-slate-200/80 md:grid-cols-12 md:divide-x md:divide-y-0">
          {/* Left Scrollable Catalog Cards */}
          <div className="flex min-h-0 flex-col overflow-y-auto bg-[#f8fafd] p-4 md:col-span-5">
            {filteredProfiles.length === 0 ? (
              <div className="my-auto rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-center">
                <p className="text-xs font-semibold text-slate-800">No matching components</p>
                <p className="mt-1 text-[11px] text-slate-500">
                  Adjust your source filter or search query.
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                {filteredProfiles.map((profile) => {
                  const selected = profile.model === activeProfile.model;
                  const badge = tierBadge(profile.sourceTier);
                  return (
                    <button
                      key={profile.model}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => setSelectedModel(profile.model)}
                      className={`flex w-full items-start gap-3 rounded-2xl border p-3 text-left transition ${
                        selected
                          ? "border-blue-500 bg-white ring-2 ring-blue-500/15"
                          : "border-slate-200/80 bg-white/90 hover:border-slate-300 hover:bg-white"
                      }`}
                    >
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-100 bg-slate-50">
                        <HardwareVisual
                          model={profile.model}
                          category={profile.category}
                          size="sm"
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-xs font-semibold text-slate-950">
                            {profile.name}
                          </span>
                          <span className="shrink-0 font-mono text-[9.5px] text-slate-400">
                            v{profile.version}
                          </span>
                        </div>
                        <p className="mt-0.5 truncate font-mono text-[10.5px] text-blue-600">
                          {profile.model}
                        </p>
                        <div className="mt-2 flex flex-wrap items-center gap-1.5">
                          <span
                            className={`rounded-full border px-2 py-0.5 font-mono text-[9px] font-semibold ${badge.className}`}
                          >
                            {badge.label}
                          </span>
                          <span className="truncate text-[10px] text-slate-500">
                            by {profile.publisher}
                          </span>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            <div className="mt-4 rounded-2xl border border-violet-200/70 bg-violet-50/50 p-3 text-[10.5px] text-violet-900">
              <p className="font-semibold">Community Registry Extensibility</p>
              <p className="mt-0.5 leading-relaxed text-violet-800/85">
                Community drivers are packaged via{" "}
                <span className="font-mono">hiyelx.manifest.yaml</span> and run behind the same
                vendor-neutral HAL boundary.
              </p>
            </div>
          </div>

          {/* Right Comprehensive Component Profile + Controlled Add Form */}
          <form
            onSubmit={handleConfirmInstall}
            className="flex min-h-0 flex-col justify-between overflow-y-auto bg-white p-5 md:col-span-7"
          >
            <div className="space-y-4">
              {/* Profile Header */}
              <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
                <div className="flex items-start gap-3.5">
                  <div className="flex h-13 w-13 shrink-0 items-center justify-center rounded-2xl border border-slate-200 bg-slate-50">
                    <HardwareVisual
                      model={activeProfile.model}
                      category={activeProfile.category}
                      size="md"
                    />
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-base font-semibold tracking-tight text-slate-950">
                        {activeProfile.name}
                      </h3>
                      <span
                        className={`rounded-full border px-2.5 py-0.5 font-mono text-[9.5px] font-semibold ${activeTier.className}`}
                      >
                        {activeTier.label}
                      </span>
                    </div>
                    <p className="mt-0.5 font-mono text-xs text-blue-600">{activeProfile.model}</p>
                    <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                      {activeProfile.summary}
                    </p>
                  </div>
                </div>
              </div>

              {/* Publisher / Published Date / Version / License Metadata Grid */}
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <div className="rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2">
                  <p className="flex items-center gap-1 text-[10px] font-medium text-slate-400 uppercase">
                    <UserCheck className="h-3 w-3" aria-hidden="true" />
                    Publisher
                  </p>
                  <p className="mt-0.5 truncate text-[11.5px] font-semibold text-slate-900">
                    {activeProfile.publisher}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2">
                  <p className="flex items-center gap-1 text-[10px] font-medium text-slate-400 uppercase">
                    <Calendar className="h-3 w-3" aria-hidden="true" />
                    Published
                  </p>
                  <p className="mt-0.5 font-mono text-[11.5px] font-semibold text-slate-900">
                    {activeProfile.publishedAt}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2">
                  <p className="flex items-center gap-1 text-[10px] font-medium text-slate-400 uppercase">
                    <Tag className="h-3 w-3" aria-hidden="true" />
                    Version
                  </p>
                  <p className="mt-0.5 font-mono text-[11.5px] font-semibold text-slate-900">
                    v{activeProfile.version}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2">
                  <p className="flex items-center gap-1 text-[10px] font-medium text-slate-400 uppercase">
                    <Scale className="h-3 w-3" aria-hidden="true" />
                    License
                  </p>
                  <p className="mt-0.5 font-mono text-[11.5px] font-semibold text-slate-900">
                    {activeProfile.license}
                  </p>
                </div>
              </div>

              {/* Package Contents & Capabilities */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-2xl border border-slate-200/80 bg-slate-50/50 p-3">
                  <p className="text-[10.5px] font-semibold tracking-wider text-slate-500 uppercase">
                    Package Contents
                  </p>
                  <ul className="mt-2 space-y-1">
                    {activeProfile.contents.map((item) => (
                      <li
                        key={item}
                        className="flex items-center gap-1.5 text-[11px] text-slate-700"
                      >
                        <CheckCircle2
                          className="h-3.5 w-3.5 shrink-0 text-emerald-600"
                          aria-hidden="true"
                        />
                        {item}
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="rounded-2xl border border-slate-200/80 bg-slate-50/50 p-3">
                  <p className="text-[10.5px] font-semibold tracking-wider text-slate-500 uppercase">
                    HAL Capabilities
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {activeProfile.capabilities.map((cap) => (
                      <span
                        key={cap}
                        className="rounded-md border border-slate-200 bg-white px-2 py-0.5 font-mono text-[10px] text-slate-700"
                      >
                        {cap}
                      </span>
                    ))}
                  </div>
                </div>
              </div>

              {/* Publisher README & Preset Examples */}
              {activeProfile.documentation && (
                <div className="space-y-2 rounded-2xl border border-blue-200/70 bg-blue-50/35 p-3.5 text-[11px]">
                  <p className="font-mono text-[10px] font-semibold tracking-wider text-blue-700 uppercase">
                    Publisher README · {activeProfile.publisher}
                  </p>
                  <p className="leading-relaxed text-slate-700">
                    {activeProfile.documentation.overview}
                  </p>
                  {activeProfile.documentation.examples.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      <span className="text-[10px] font-semibold text-slate-500">
                        Quick Examples:
                      </span>
                      {activeProfile.documentation.examples.map((ex) => (
                        <button
                          key={ex.title}
                          type="button"
                          onClick={() => setSettingsJson(JSON.stringify(ex.jsonConfig, null, 2))}
                          className="rounded-lg border border-blue-200 bg-white px-2 py-0.5 text-[10.5px] font-semibold text-blue-700 transition hover:bg-blue-600 hover:text-white"
                        >
                          {ex.title}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Controlled Component Configuration Form */}
              <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/40 p-4">
                <p className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-800">
                  <Cpu className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
                  Configure Component Instance
                </p>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="catalog-component-id"
                      className="block text-[11px] font-semibold text-slate-700"
                    >
                      Component ID
                    </label>
                    <input
                      id="catalog-component-id"
                      aria-label="New component ID"
                      type="text"
                      required
                      value={customId}
                      onChange={(event) => setCustomId(event.target.value)}
                      className={`mt-1 w-full rounded-xl border bg-white px-3 py-1.5 font-mono text-xs text-slate-900 outline-none focus:border-blue-500 ${
                        idCollision ? "border-rose-400" : "border-slate-200"
                      }`}
                    />
                    {idCollision && (
                      <p className="mt-1 text-[10.5px] font-medium text-rose-600">
                        Component ID &quot;{trimmedId}&quot; already exists in this machine.
                      </p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="catalog-component-folder"
                      className="flex items-center gap-1 text-[11px] font-semibold text-slate-700"
                    >
                      <Folder className="h-3 w-3 text-slate-400" aria-hidden="true" />
                      Builder Folder (optional)
                    </label>
                    <select
                      id="catalog-component-folder"
                      aria-label="New component folder"
                      value={folderId}
                      onChange={(event) => setFolderId(event.target.value)}
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 outline-none focus:border-blue-500"
                    >
                      <option value="">Root (No folder)</option>
                      {folders.map((folder) => (
                        <option key={folder.id} value={folder.id}>
                          {folder.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {existingComponentIds.length > 0 && (
                  <div>
                    <p className="text-[11px] font-semibold text-slate-700">
                      Dependencies (depends_on)
                    </p>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {existingComponentIds.map((depId) => {
                        const checked = dependsOn.includes(depId);
                        return (
                          <button
                            key={depId}
                            type="button"
                            aria-pressed={checked}
                            onClick={() => toggleDependency(depId)}
                            className={`rounded-lg border px-2 py-0.5 font-mono text-[10.5px] transition ${
                              checked
                                ? "border-blue-500 bg-blue-50 font-semibold text-blue-700"
                                : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"
                            }`}
                          >
                            {checked ? "✓ " : "+ "}
                            {depId}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div>
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="catalog-initial-json"
                      className="text-[11px] font-semibold text-slate-700"
                    >
                      Component JSON Configuration
                    </label>
                    {parsedSettingsResult.ok ? (
                      <span className="font-mono text-[10px] font-semibold text-emerald-700">
                        Valid JSON
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 font-mono text-[10px] font-semibold text-rose-600">
                        <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                        {parsedSettingsResult.error}
                      </span>
                    )}
                  </div>
                  <textarea
                    id="catalog-initial-json"
                    aria-label="Initial component JSON configuration"
                    rows={5}
                    value={settingsJson}
                    onChange={(event) => setSettingsJson(event.target.value)}
                    spellCheck={false}
                    className="mt-1.5 w-full rounded-xl border border-slate-800 bg-slate-950 p-3 font-mono text-xs leading-relaxed text-emerald-300 outline-none focus:border-blue-500"
                  />
                </div>
              </div>
            </div>

            {/* Footer Action Bar */}
            <div className="mt-4 flex items-center justify-end gap-2 border-t border-slate-100 pt-4">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-600 transition hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!canInstall}
                className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white shadow-2xs transition hover:bg-blue-700 disabled:bg-slate-200 disabled:text-slate-400"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Add Component to Machine
              </button>
            </div>
          </form>
        </div>
          </>
        )}

        {/* =====================================================================
            TAB B: COMMUNITY & OFFICIAL ROBOT TEMPLATES WITH UNIQUE IDs & FAVORITES
            ===================================================================== */}
        {activeTab === "templates" && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-slate-50/70 px-6 py-2.5">
              <div
                role="group"
                aria-label="Filter templates by source"
                className="flex flex-wrap items-center gap-1.5"
              >
                {(
                  [
                    { id: "all" as const, label: `All (${templateCounts.all})`, icon: Layers },
                    {
                      id: "favorites" as const,
                      label: `★ Favorites (${templateCounts.favorites})`,
                      icon: Star,
                    },
                    {
                      id: "community" as const,
                      label: `Community (${templateCounts.community})`,
                      icon: Globe2,
                    },
                    {
                      id: "hiyelx_official" as const,
                      label: `HIYELX Official (${templateCounts.hiyelx_official})`,
                      icon: BadgeCheck,
                    },
                    {
                      id: "simulation" as const,
                      label: `Simulation (${templateCounts.simulation})`,
                      icon: Sparkles,
                    },
                  ] as const
                ).map((pill) => {
                  const Icon = pill.icon;
                  const active = templateFilter === pill.id;
                  return (
                    <button
                      key={pill.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setTemplateFilter(pill.id)}
                      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-semibold transition ${
                        active
                          ? "border-slate-950 bg-slate-950 text-white shadow-2xs"
                          : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-950"
                      }`}
                    >
                      <Icon className="h-3 w-3" aria-hidden="true" />
                      {pill.label}
                    </button>
                  );
                })}
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-blue-200 bg-blue-50 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-blue-700">
                <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                Sim Twin: 100% HIYELX Robotics Branded
              </span>
            </div>

            <div className="grid min-h-0 flex-1 grid-cols-1 divide-y divide-slate-200/80 md:grid-cols-12 md:divide-x md:divide-y-0">
              {/* Left Template List */}
              <div className="flex min-h-0 flex-col overflow-y-auto bg-[#f8fafd] p-4 md:col-span-5">
                {filteredTemplates.length === 0 ? (
                  <div className="my-auto rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-center">
                    <p className="text-xs font-semibold text-slate-800">No matching templates</p>
                    <p className="mt-1 text-[11px] text-slate-500">
                      Star a template or adjust your filter to browse community blueprints.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {filteredTemplates.map((tpl) => {
                      const selected = tpl.id === activeTemplate.id;
                      const badge = tierBadge(tpl.sourceTier);
                      const isFav = favoriteSet.has(tpl.id);
                      return (
                        <div
                          key={tpl.id}
                          className={`flex items-start gap-2.5 rounded-2xl border p-3 transition ${
                            selected
                              ? "border-blue-500 bg-white ring-2 ring-blue-500/15"
                              : "border-slate-200/80 bg-white/90 hover:border-slate-300 hover:bg-white"
                          }`}
                        >
                          <button
                            type="button"
                            aria-pressed={selected}
                            onClick={() => setSelectedTemplateId(tpl.id)}
                            className="min-w-0 flex-1 text-left"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate text-xs font-semibold text-slate-950">
                                {tpl.name}
                              </span>
                              <span className="shrink-0 font-mono text-[9.5px] text-slate-400">
                                {tpl.dofCount}-DOF
                              </span>
                            </div>
                            <p className="mt-0.5 truncate font-mono text-[10px] text-blue-600">
                              ID: {tpl.id}
                            </p>
                            <div className="mt-2 flex flex-wrap items-center gap-1.5">
                              <span
                                className={`rounded-full border px-2 py-0.5 font-mono text-[9px] font-semibold ${badge.className}`}
                              >
                                {badge.label}
                              </span>
                              <span className="truncate text-[10px] text-slate-500">
                                by {tpl.publisher}
                              </span>
                            </div>
                          </button>
                          {onToggleFavoriteTemplate && (
                            <button
                              type="button"
                              aria-label={`Toggle favorite template ${tpl.id}`}
                              aria-pressed={isFav}
                              onClick={() => onToggleFavoriteTemplate(tpl.id)}
                              className={`shrink-0 rounded-xl border p-1.5 transition ${
                                isFav
                                  ? "border-amber-300 bg-amber-50 text-amber-500"
                                  : "border-slate-200 bg-white text-slate-400 hover:text-amber-500"
                              }`}
                            >
                              <Star
                                className={`h-3.5 w-3.5 ${isFav ? "fill-amber-400" : ""}`}
                                aria-hidden="true"
                              />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Right Template Detail & 1-Click Apply */}
              <div className="flex min-h-0 flex-col justify-between overflow-y-auto bg-white p-5 md:col-span-7">
                <div className="space-y-4">
                  <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-4">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-semibold tracking-tight text-slate-950">
                          {activeTemplate.name}
                        </h3>
                        <span
                          className={`rounded-full border px-2.5 py-0.5 font-mono text-[9.5px] font-semibold ${activeTplTier.className}`}
                        >
                          {activeTplTier.label}
                        </span>
                      </div>
                      <p className="mt-0.5 font-mono text-xs text-blue-600">
                        Template ID: {activeTemplate.id}
                      </p>
                      <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                        {activeTemplate.summary}
                      </p>
                    </div>
                    {onToggleFavoriteTemplate && (
                      <button
                        type="button"
                        aria-label={`Star active template ${activeTemplate.id}`}
                        aria-pressed={favoriteSet.has(activeTemplate.id)}
                        onClick={() => onToggleFavoriteTemplate(activeTemplate.id)}
                        className={`inline-flex shrink-0 items-center gap-1 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                          favoriteSet.has(activeTemplate.id)
                            ? "border-amber-300 bg-amber-50 text-amber-700"
                            : "border-slate-200 bg-white text-slate-600 hover:border-amber-300"
                        }`}
                      >
                        <Star
                          className={`h-3.5 w-3.5 ${favoriteSet.has(activeTemplate.id) ? "fill-amber-400 text-amber-500" : ""}`}
                          aria-hidden="true"
                        />
                        {favoriteSet.has(activeTemplate.id) ? "Favorited" : "Favorite"}
                      </button>
                    )}
                  </div>

                  {/* Metadata Grid */}
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                    <div className="rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2">
                      <p className="flex items-center gap-1 text-[10px] font-medium text-slate-400 uppercase">
                        <UserCheck className="h-3 w-3" aria-hidden="true" />
                        Publisher
                      </p>
                      <p className="mt-0.5 truncate text-[11px] font-semibold text-slate-900">
                        {activeTemplate.publisher}
                      </p>
                    </div>
                    <div className="rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2">
                      <p className="flex items-center gap-1 text-[10px] font-medium text-slate-400 uppercase">
                        <Calendar className="h-3 w-3" aria-hidden="true" />
                        Published
                      </p>
                      <p className="mt-0.5 font-mono text-[11px] font-semibold text-slate-900">
                        {activeTemplate.publishedAt}
                      </p>
                    </div>
                    <div className="rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2">
                      <p className="flex items-center gap-1 text-[10px] font-medium text-slate-400 uppercase">
                        <Tag className="h-3 w-3" aria-hidden="true" />
                        Version
                      </p>
                      <p className="mt-0.5 font-mono text-[11px] font-semibold text-slate-900">
                        v{activeTemplate.version}
                      </p>
                    </div>
                    <div className="rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2">
                      <p className="flex items-center gap-1 text-[10px] font-medium text-slate-400 uppercase">
                        <Scale className="h-3 w-3" aria-hidden="true" />
                        License
                      </p>
                      <p className="mt-0.5 font-mono text-[11px] font-semibold text-slate-900">
                        {activeTemplate.license}
                      </p>
                    </div>
                  </div>

                  {/* HIYELX Robotics Simulation Twin Guarantee */}
                  <div className="rounded-2xl border border-blue-200/80 bg-blue-50/45 p-3.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-blue-900">
                        <ShieldCheck className="h-4 w-4 text-blue-600" aria-hidden="true" />
                        Simulation Twin: {activeTemplate.simDisplayName}
                      </span>
                      <span className="rounded-md bg-white px-2 py-0.5 font-mono text-[10px] font-semibold text-blue-700">
                        HAL Isolated
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
                      {activeTemplate.readme}
                    </p>
                  </div>

                  {/* Included Components Blueprint */}
                  <div className="space-y-2">
                    <p className="font-mono text-[10.5px] font-semibold tracking-wider text-slate-500 uppercase">
                      Included Components &amp; Pre-Wired DAG ({activeTemplate.components.length})
                    </p>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {activeTemplate.components.map((comp) => (
                        <div
                          key={comp.suggestedId}
                          className="flex items-center gap-2.5 rounded-xl border border-slate-200/80 bg-slate-50/50 px-3 py-2"
                        >
                          <HardwareVisual
                            model={comp.model}
                            category={comp.category}
                            size="sm"
                          />
                          <div className="min-w-0 flex-1">
                            <p className="truncate font-mono text-[11px] font-semibold text-slate-900">
                              {comp.suggestedId}
                            </p>
                            <p className="truncate font-mono text-[10px] text-blue-600">
                              {comp.model}
                            </p>
                            {comp.dependsOn.length > 0 && (
                              <p className="truncate font-mono text-[9.5px] text-slate-400">
                                depends_on: {comp.dependsOn.join(", ")}
                              </p>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Footer Apply Button */}
                <div className="mt-4 flex items-center justify-between gap-2 border-t border-slate-100 pt-4">
                  <span className="font-mono text-[10.5px] text-slate-500">
                    Installs {activeTemplate.components.length} components · Undo supported
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={onClose}
                      className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-600 transition hover:bg-slate-50"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onApplyRobotTemplate?.(activeTemplate);
                        onClose();
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white shadow-2xs transition hover:bg-blue-700"
                    >
                      <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                      Apply Template to Machine
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
