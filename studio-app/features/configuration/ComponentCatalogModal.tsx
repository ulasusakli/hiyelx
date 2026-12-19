import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Box,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  FileCode2,
  Globe2,
  Layers,
  Link2,
  Package,
  Scale,
  Search,
  ShieldCheck,
  Sparkles,
  Star,
  Tag,
  Upload,
  UserCheck,
  Wrench,
} from "lucide-react";
import type { LibraryDesignDetail, StudioApiClient } from "@hiyelx/api-client";
import { YamlCodeEditor } from "@hiyelx/code-editor";
import {
  validateRobotConfigYaml,
  type BuiltInModelSpec,
  type ComponentFrame,
  type RobotConfig,
} from "@hiyelx/config-engine";
import {
  HardwareVisual,
  STUDIO_DOCS_URL,
  studioButtonClass,
  studioCardClass,
  StudioModalShell,
  StudioTabBar,
} from "@hiyelx/ui";
import {
  HIYELX_ROBOT_TEMPLATES,
  type BuilderFolder,
  type CatalogVisibility,
  type RobotTemplateSpec,
  type Workspace,
} from "@hiyelx/workspace-engine";
import { buildProjectSnapshotFromRobotTemplate } from "../projects/projectLibrary.ts";
import { UrdfLightStage } from "../simulation/UrdfLightStage.tsx";
import { WebGLRobotStage } from "../simulation/WebGLRobotStage.tsx";
import { findEnvironmentTemplate } from "../simulation/sceneTypes.ts";
import { DesignLibraryPanel } from "./DesignLibraryPanel.tsx";
import {
  RobotPlatformMotionPreview,
  RobotPlatformThumb,
} from "./RobotPlatformMotionPreview.tsx";
import {
  buildRobotPreviewFromYaml,
  parseUrdfDocument,
  STARTER_URDF_TEMPLATES,
} from "./urdfPreview.ts";

export interface AddComponentModalPayload {
  readonly spec: BuiltInModelSpec;
  readonly customId: string;
  readonly dependsOn: readonly string[];
  readonly folderId: string | null;
  readonly initialSettings: Record<string, unknown>;
  readonly frame?: ComponentFrame;
  readonly bindTo?: {
    readonly joint?: string;
    readonly mount?: string;
  };
}

export type CatalogModalTab = "designs" | "components" | "yaml" | "templates";
type PreSeedTab = "designs" | "custom";
type CustomSubMode = "urdf" | "yaml";
type DesignsSubMode = "platforms" | "urdf_bind";
type TemplateFilter = "all" | "favorites" | "community";

function normalizeTab(tab: CatalogModalTab, subMode: DesignsSubMode): {
  readonly tab: PreSeedTab;
  readonly customMode: CustomSubMode;
} {
  if (subMode === "urdf_bind") {
    return { tab: "custom", customMode: "urdf" };
  }
  if (tab === "yaml" || tab === "components") {
    return { tab: "custom", customMode: "yaml" };
  }
  return { tab: "designs", customMode: "urdf" };
}

function visibilityBadge(visibility: CatalogVisibility, publisher: string, verified: boolean) {
  if (verified && publisher === "hiyelx") {
    return {
      label: "Official",
      className: "border-emerald-200 bg-emerald-50 text-emerald-700",
    };
  }
  if (visibility === "community") {
    return {
      label: "Community",
      className: "border-blue-200 bg-blue-50 text-blue-700",
    };
  }
  return {
    label: "Workspace",
    className: "border-slate-200 bg-slate-100 text-slate-700",
  };
}

/**
 * HIYELX Registry Modal (Pre-Seed 2-Tab Standard):
 * 1. `Robot Designs` — Browse the 5 curated HIYELX flagship platforms with real light-mode 3D previews.
 * 2. `Custom Robot` — Author/upload your own `URDF` (3D physical body & joints, rendered live)
 *    or `robot.yaml` (HIYELX runtime configuration & HAL bindings, previewed live).
 *
 * Standalone HAL component picking is intentionally deferred post Pre-Seed because each
 * curated platform bundles its full validated HAL topology and custom nodes live in `robot.yaml`.
 */
export function ComponentCatalogModal({
  open,
  initialTab = "designs",
  initialDesignsSubMode = "platforms",
  favoriteTemplateIds = [],
  workspace,
  apiClient = null,
  activeDesignRef = null,
  currentRobotConfig = null,
  currentRobotYaml = "",
  customDesigns = [],
  onRegisterDesign,
  onToggleFavoriteTemplate,
  onApplyRobotTemplate,
  onApplyRobotYaml,
  onApplyBoundRobotYaml,
  onStatusMessage,
  onClose,
}: {
  readonly open: boolean;
  readonly initialTab?: CatalogModalTab;
  readonly initialDesignsSubMode?: DesignsSubMode;
  readonly existingComponentIds?: readonly string[];
  readonly folders?: readonly BuilderFolder[];
  readonly defaultFolderId?: string | null;
  readonly favoriteTemplateIds?: readonly string[];
  readonly workspace?: Workspace;
  readonly apiClient?: StudioApiClient | null;
  readonly activeDesignRef?: string | null;
  readonly currentRobotConfig?: RobotConfig | null;
  readonly currentRobotYaml?: string;
  readonly customDesigns?: readonly LibraryDesignDetail[];
  readonly onRegisterDesign?: (design: LibraryDesignDetail) => void;
  readonly onToggleFavoriteTemplate?: (templateId: string) => void;
  readonly onApplyRobotTemplate?: (
    template: RobotTemplateSpec,
    options?: { readonly applyRecommendedEnvironment: boolean },
  ) => void;
  readonly onApplyRobotYaml?: (robotYaml: string) => void;
  readonly onApplyBoundRobotYaml?: (
    robotYaml: string,
    designRef: string,
    design?: LibraryDesignDetail,
  ) => void;
  readonly onStatusMessage?: (message: string) => void;
  readonly onClose: () => void;
  readonly onAddComponent?: (payload: AddComponentModalPayload) => void;
}) {
  const initial = normalizeTab(initialTab, initialDesignsSubMode);
  const [activeTab, setActiveTab] = useState<PreSeedTab>(initial.tab);
  const [customMode, setCustomMode] = useState<CustomSubMode>(initial.customMode);
  const [search, setSearch] = useState("");
  const [templateFilter, setTemplateFilter] = useState<TemplateFilter>("all");
  const [applyMatchingEnv, setApplyMatchingEnv] = useState(true);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(
    HIYELX_ROBOT_TEMPLATES[0]?.id ?? "tpl-hiyelx-discobolus-a6",
  );

  // Custom URDF state
  const [urdfName, setUrdfName] = useState("Custom Arm 3-DOF");
  const [urdfDraft, setUrdfDraft] = useState<string>(STARTER_URDF_TEMPLATES[0]!.xml);
  const [urdfFilename, setUrdfFilename] = useState<string>("custom_arm_3dof.urdf");
  const [urdfUploadError, setUrdfUploadError] = useState<string | null>(null);
  const [zipPackageOpen, setZipPackageOpen] = useState(false);
  const urdfFileInputRef = useRef<HTMLInputElement | null>(null);

  // Custom robot.yaml state
  const [yamlDraft, setYamlDraft] = useState<string>(currentRobotYaml);
  const [yamlUploadError, setYamlUploadError] = useState<string | null>(null);
  const yamlFileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const next = normalizeTab(initialTab, initialDesignsSubMode);
    setActiveTab(next.tab);
    setCustomMode(next.customMode);
    setYamlDraft(currentRobotYaml);
    setYamlUploadError(null);
    setUrdfUploadError(null);
    setZipPackageOpen(false);
    setSearch("");
    setApplyMatchingEnv(true);
    if (activeDesignRef) {
      const matched = HIYELX_ROBOT_TEMPLATES.find((t) => t.designRef === activeDesignRef);
      if (matched) setSelectedTemplateId(matched.id);
    }
  }, [open, initialTab, initialDesignsSubMode, currentRobotYaml, activeDesignRef]);

  const favoriteSet = useMemo(() => new Set(favoriteTemplateIds), [favoriteTemplateIds]);

  const filteredTemplates = useMemo(() => {
    const q = search.trim().toLowerCase();
    return HIYELX_ROBOT_TEMPLATES.filter((tpl) => {
      if (templateFilter === "favorites" && !favoriteSet.has(tpl.id)) return false;
      if (templateFilter === "community" && tpl.visibility !== "community") return false;
      if (!q) return true;
      return (
        tpl.name.toLowerCase().includes(q) ||
        tpl.summary.toLowerCase().includes(q) ||
        (tpl.designRef ?? "").toLowerCase().includes(q) ||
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

  const activeTemplateEnvName = useMemo(
    () =>
      findEnvironmentTemplate(activeTemplate.recommendedEnvTemplateId)?.name ??
      "Default Workcell",
    [activeTemplate.recommendedEnvTemplateId],
  );

  const parsedUrdf = useMemo(
    () =>
      parseUrdfDocument(urdfDraft, {
        friendlyName: urdfName,
        workspaceSlug: workspace?.slug ?? "workspace",
        filename: urdfFilename,
        physicsEngine: workspace?.defaultPhysicsEngine ?? "kinematic",
      }),
    [urdfDraft, urdfFilename, urdfName, workspace?.defaultPhysicsEngine, workspace?.slug],
  );

  const yamlValidation = useMemo(() => {
    if (!yamlDraft.trim()) return null;
    return validateRobotConfigYaml(yamlDraft);
  }, [yamlDraft]);

  const yamlErrorLines = useMemo(() => {
    const set = new Set<number>();
    if (yamlValidation && !yamlValidation.ok) {
      for (const diag of yamlValidation.diagnostics) {
        if (typeof diag.line === "number" && diag.line > 0) set.add(diag.line);
      }
    }
    return set;
  }, [yamlValidation]);

  const yamlPreview = useMemo(() => {
    if (!yamlDraft.trim()) return null;
    return buildRobotPreviewFromYaml(yamlDraft, customDesigns);
  }, [yamlDraft, customDesigns]);

  const templateCounts = {
    all: HIYELX_ROBOT_TEMPLATES.length,
    favorites: HIYELX_ROBOT_TEMPLATES.filter((t) => favoriteSet.has(t.id)).length,
    community: HIYELX_ROBOT_TEMPLATES.filter((t) => t.visibility === "community").length,
  };

  const activeTplTier = visibilityBadge(
    activeTemplate.visibility,
    activeTemplate.publisher,
    activeTemplate.verified,
  );

  function handleBindUrdf() {
    if (!parsedUrdf.ok) return;
    onRegisterDesign?.(parsedUrdf.design);
    if (onApplyBoundRobotYaml) {
      onApplyBoundRobotYaml(parsedUrdf.generatedRobotYaml, parsedUrdf.design.ref, parsedUrdf.design);
    } else if (onApplyRobotYaml) {
      onApplyRobotYaml(parsedUrdf.generatedRobotYaml);
    }
    onStatusMessage?.(
      `Bound custom URDF "${parsedUrdf.design.name}" (${parsedUrdf.actuatedCount}-DOF) and generated robot.yaml.`,
    );
    onClose();
  }

  return (
    <StudioModalShell
      open={open}
      ariaLabel="HIYELX Registry Modal"
      title="HIYELX Registry"
      subtitle="Choose a curated HIYELX robot platform or bring your own URDF / robot.yaml with live 3D preview."
      icon={<Package className="h-4 w-4" aria-hidden="true" />}
      closeLabel="Close HIYELX Registry"
      maxWidthClass="max-w-[1220px]"
      heightClass="h-[min(90vh,830px)]"
      onClose={onClose}
      tabBar={
        <StudioTabBar<PreSeedTab>
          ariaLabel="Registry browse mode"
          activeId={activeTab}
          onChange={setActiveTab}
          tabs={[
            {
              id: "designs",
              label: "Robot Designs",
              count: HIYELX_ROBOT_TEMPLATES.length,
              icon: <Link2 className="h-3.5 w-3.5" aria-hidden="true" />,
            },
            {
              id: "custom",
              label: "Custom Robot",
              icon: <Wrench className="h-3.5 w-3.5" aria-hidden="true" />,
            },
          ]}
        />
      }
      headerUtility={
        activeTab === "designs" ? (
          <div className="relative w-56">
            <Search
              className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="search"
              aria-label="Search HIYELX registry"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search Discobolus, Kouros…"
              className="w-full rounded-lg border border-[#d6dae0] bg-[#fafafa] py-1 pr-3 pl-8 text-xs text-[#111317] outline-none transition-colors duration-150 focus:border-[#2563eb] focus:bg-white"
            />
          </div>
        ) : (
          <div className="flex items-center gap-2">
            <StudioTabBar<CustomSubMode>
              ariaLabel="Custom robot authoring format"
              size="xs"
              activeId={customMode}
              onChange={setCustomMode}
              tabs={[
                {
                  id: "urdf",
                  label: "URDF (Body & 3D)",
                  icon: <Box className="h-3 w-3" aria-hidden="true" />,
                },
                {
                  id: "yaml",
                  label: "robot.yaml (Config)",
                  icon: <FileCode2 className="h-3 w-3" aria-hidden="true" />,
                },
              ]}
            />
            <a
              href={STUDIO_DOCS_URL}
              target="_blank"
              rel="noreferrer"
              className={studioButtonClass("ghost", "xs")}
            >
              Docs
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </a>
          </div>
        )
      }
    >
      {/* =====================================================================
          TAB 1: ROBOT DESIGNS (5 Curated HIYELX Platforms)
          ===================================================================== */}
      {activeTab === "designs" && (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[#eceef1] bg-[#fafafa] px-5 py-2">
            <div
              role="group"
              aria-label="Filter robot designs"
              className="flex flex-wrap items-center gap-1.5"
            >
              {(
                [
                  { id: "all" as const, label: `All (${templateCounts.all})`, icon: Layers },
                  {
                    id: "favorites" as const,
                    label: `Favorites (${templateCounts.favorites})`,
                    icon: Star,
                  },
                  {
                    id: "community" as const,
                    label: `Community (${templateCounts.community})`,
                    icon: Globe2,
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
                    className={studioButtonClass(active ? "primary" : "secondary", "xs")}
                  >
                    <Icon className="h-3 w-3" aria-hidden="true" />
                    {pill.label}
                  </button>
                );
              })}
            </div>
            <span className="font-mono text-[10px] text-slate-500">
              Each platform includes its validated HAL topology
            </span>
          </div>

          <div className="grid min-h-0 flex-1 grid-cols-1 divide-y divide-[#e2e5e9] md:grid-cols-12 md:divide-x md:divide-y-0">
            {/* Left Platform List */}
            <div className="flex min-h-0 flex-col overflow-y-auto bg-[#f4f5f6] p-4 md:col-span-4">
              {filteredTemplates.length === 0 ? (
                <div className="my-auto rounded-xl border border-dashed border-[#cfd5dd] bg-white p-6 text-center">
                  <p className="text-xs font-semibold text-[#111317]">No matching designs</p>
                  <p className="mt-1 text-[11px] text-slate-500">
                    Clear your search or star a platform.
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  {filteredTemplates.map((tpl) => {
                    const selected = tpl.id === activeTemplate.id;
                    const badge = visibilityBadge(tpl.visibility, tpl.publisher, tpl.verified);
                    const isFav = favoriteSet.has(tpl.id);
                    const isCurrentlyBound = Boolean(
                      activeDesignRef && tpl.designRef && activeDesignRef === tpl.designRef,
                    );
                    return (
                      <div
                        key={tpl.id}
                        className={`flex items-start gap-2 rounded-xl border p-2.5 transition-colors duration-150 ${
                          selected
                            ? "border-[#2563eb] bg-white ring-1 ring-[#2563eb]"
                            : "border-[#e2e5e9] bg-white hover:border-slate-400"
                        }`}
                      >
                        <button
                          type="button"
                          aria-pressed={selected}
                          onClick={() => setSelectedTemplateId(tpl.id)}
                          className="flex min-w-0 flex-1 items-start gap-2.5 text-left"
                        >
                          <RobotPlatformThumb templateId={tpl.id} className="h-10 w-10" />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-1.5">
                              <span className="truncate text-xs font-semibold text-[#111317]">
                                {tpl.name}
                              </span>
                              <span className="shrink-0 font-mono text-[9.5px] text-slate-500">
                                {tpl.dofCount > 0 ? `${tpl.dofCount}-DOF` : "Empty"}
                              </span>
                            </div>
                            <p className="mt-0.5 truncate font-mono text-[9.5px] text-slate-500">
                              {tpl.designRef ?? tpl.id}
                            </p>
                            <div className="mt-1.5 flex flex-wrap items-center gap-1">
                              <span
                                className={`rounded-md border px-1.5 py-px font-mono text-[8.5px] font-medium ${badge.className}`}
                              >
                                {badge.label}
                              </span>
                              {isCurrentlyBound && (
                                <span className="rounded-md border border-emerald-200 bg-emerald-50 px-1.5 py-px font-mono text-[8.5px] font-semibold text-emerald-700">
                                  Active
                                </span>
                              )}
                            </div>
                          </div>
                        </button>
                        {onToggleFavoriteTemplate && (
                          <button
                            type="button"
                            aria-label={`Toggle favorite template ${tpl.id}`}
                            aria-pressed={isFav}
                            onClick={() => onToggleFavoriteTemplate(tpl.id)}
                            className={`shrink-0 rounded-lg border p-1.5 transition-colors duration-150 ${
                              isFav
                                ? "border-amber-300 bg-amber-50 text-amber-500"
                                : "border-transparent text-slate-400 hover:bg-[#f4f5f6] hover:text-amber-500"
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

            {/* Right Platform Detail */}
            <div className="flex min-h-0 flex-col bg-white md:col-span-8">
              <div className="shrink-0 space-y-2 border-b border-[#e2e5e9] bg-[#fafafa] px-5 py-3.5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-base font-semibold tracking-tight text-[#111317]">
                        {activeTemplate.name}
                      </h3>
                      <span
                        className={`rounded-md border px-1.5 py-0.5 font-mono text-[9.5px] font-medium ${activeTplTier.className}`}
                      >
                        {activeTplTier.label}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate font-mono text-[10.5px] text-slate-500">
                      {activeTemplate.designRef ?? activeTemplate.id} ·{" "}
                      {activeTemplate.components.length} HAL nodes · Undo supported
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {onToggleFavoriteTemplate && (
                      <button
                        type="button"
                        aria-label={`Star active template ${activeTemplate.id}`}
                        aria-pressed={favoriteSet.has(activeTemplate.id)}
                        onClick={() => onToggleFavoriteTemplate(activeTemplate.id)}
                        className={studioButtonClass("secondary", "sm")}
                      >
                        <Star
                          className={`h-3.5 w-3.5 ${favoriteSet.has(activeTemplate.id) ? "fill-amber-400 text-amber-500" : "text-slate-400"}`}
                          aria-hidden="true"
                        />
                        {favoriteSet.has(activeTemplate.id) ? "Favorited" : "Favorite"}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        onApplyRobotTemplate?.(activeTemplate, {
                          applyRecommendedEnvironment: applyMatchingEnv,
                        });
                        onClose();
                      }}
                      className={studioButtonClass("primary", "sm", "font-semibold")}
                    >
                      <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                      Apply Robot Design
                    </button>
                  </div>
                </div>
                <label className="inline-flex cursor-pointer items-center gap-2 text-[11px] text-slate-600">
                  <input
                    type="checkbox"
                    checked={applyMatchingEnv}
                    onChange={(event) => setApplyMatchingEnv(event.target.checked)}
                    className="h-3.5 w-3.5 rounded border-slate-300 text-[#111317]"
                  />
                  <span>
                    Also apply matching Working Environment:{" "}
                    <strong className="font-medium text-[#111317]">{activeTemplateEnvName}</strong>
                  </span>
                </label>
              </div>

              <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
                <RobotPlatformMotionPreview
                  template={activeTemplate}
                  recommendedEnvName={activeTemplateEnvName}
                  showSpecs
                />

                <p className="text-xs leading-relaxed text-slate-600">{activeTemplate.summary}</p>

                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <div className={studioCardClass(false, "bg-[#fafafa] px-3 py-2")}>
                    <p className="flex items-center gap-1 text-[9.5px] font-medium text-slate-400 uppercase">
                      <UserCheck className="h-3 w-3" aria-hidden="true" />
                      Publisher
                    </p>
                    <p className="mt-0.5 truncate text-[11px] font-semibold text-[#111317]">
                      @{activeTemplate.publisher}
                    </p>
                  </div>
                  <div className={studioCardClass(false, "bg-[#fafafa] px-3 py-2")}>
                    <p className="flex items-center gap-1 text-[9.5px] font-medium text-slate-400 uppercase">
                      <Calendar className="h-3 w-3" aria-hidden="true" />
                      Published
                    </p>
                    <p className="mt-0.5 font-mono text-[11px] font-semibold text-[#111317]">
                      {activeTemplate.publishedAt}
                    </p>
                  </div>
                  <div className={studioCardClass(false, "bg-[#fafafa] px-3 py-2")}>
                    <p className="flex items-center gap-1 text-[9.5px] font-medium text-slate-400 uppercase">
                      <Tag className="h-3 w-3" aria-hidden="true" />
                      Version
                    </p>
                    <p className="mt-0.5 font-mono text-[11px] font-semibold text-[#111317]">
                      v{activeTemplate.version}
                    </p>
                  </div>
                  <div className={studioCardClass(false, "bg-[#fafafa] px-3 py-2")}>
                    <p className="flex items-center gap-1 text-[9.5px] font-medium text-slate-400 uppercase">
                      <Scale className="h-3 w-3" aria-hidden="true" />
                      License
                    </p>
                    <p className="mt-0.5 font-mono text-[11px] font-semibold text-[#111317]">
                      {activeTemplate.license}
                    </p>
                  </div>
                </div>

                <div className={studioCardClass(false, "bg-[#fafafa] p-3.5 text-xs")}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-[#111317]">
                      <ShieldCheck className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                      Simulation Twin: {activeTemplate.simDisplayName}
                    </span>
                    <span className="rounded-md border border-[#e2e5e9] bg-white px-2 py-0.5 font-mono text-[9.5px] text-slate-600">
                      HAL Isolated
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
                    {activeTemplate.readme}
                  </p>
                </div>

                <div className="space-y-2">
                  <p className="font-mono text-[10px] font-semibold tracking-wider text-slate-500 uppercase">
                    Included HAL Topology ({activeTemplate.components.length})
                  </p>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {activeTemplate.components.map((comp) => (
                      <div
                        key={comp.suggestedId}
                        className="flex items-center gap-2.5 rounded-xl border border-[#eceef1] bg-[#fafafa] px-2.5 py-2"
                      >
                        <HardwareVisual model={comp.model} category={comp.category} size="sm" />
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-mono text-[10.5px] font-semibold text-[#111317]">
                            {comp.suggestedId}
                          </p>
                          <p className="truncate font-mono text-[9.5px] text-slate-500">
                            {comp.model}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          TAB 2: CUSTOM ROBOT (URDF Live 3D Studio + robot.yaml Config)
          ===================================================================== */}
      {activeTab === "custom" && customMode === "urdf" && (
        <div className="flex min-h-0 flex-1 flex-col bg-[#f4f5f6]">
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-[#e2e5e9] bg-white px-5 py-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-md border border-blue-200 bg-blue-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-[#1d4ed8]">
                URDF = 3D Body &amp; Joints
              </span>
              <span className="text-[11px] text-slate-500">
                Edit or upload XML below — HIYELX renders your robot live and generates{" "}
                <span className="font-mono text-[#111317]">robot.yaml</span>.
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={urdfFileInputRef}
                type="file"
                accept=".urdf,.xml"
                aria-label="Upload URDF XML file"
                className="hidden"
                onChange={async (event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  if (!file) return;
                  try {
                    const text = await file.text();
                    setUrdfDraft(text);
                    setUrdfFilename(file.name);
                    setUrdfName(file.name.replace(/\.(urdf|xml)$/i, "").replace(/[_-]+/g, " "));
                    setUrdfUploadError(null);
                  } catch (err) {
                    setUrdfUploadError(err instanceof Error ? err.message : "Failed to read URDF.");
                  }
                }}
              />
              <button
                type="button"
                onClick={() => urdfFileInputRef.current?.click()}
                className={studioButtonClass("secondary", "xs")}
              >
                <Upload className="h-3 w-3" aria-hidden="true" />
                Upload .urdf
              </button>
              <button
                type="button"
                disabled={!parsedUrdf.ok}
                onClick={handleBindUrdf}
                className={studioButtonClass("primary", "sm", "font-semibold")}
              >
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                Bind URDF &amp; Generate robot.yaml
              </button>
            </div>
          </div>

          <div className="grid min-h-0 flex-1 grid-cols-1 divide-y divide-[#e2e5e9] overflow-y-auto lg:grid-cols-12 lg:divide-x lg:divide-y-0 lg:overflow-hidden">
            {/* Left: Starter Picker + Name + Live XML Editor */}
            <div className="flex min-h-0 flex-col bg-white lg:col-span-7">
              <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[#eceef1] bg-[#fafafa] px-4 py-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-mono text-[9.5px] font-semibold text-slate-400 uppercase">
                    Starters:
                  </span>
                  {STARTER_URDF_TEMPLATES.map((starter) => (
                    <button
                      key={starter.id}
                      type="button"
                      onClick={() => {
                        setUrdfDraft(starter.xml);
                        setUrdfName(starter.name);
                        setUrdfFilename(`${starter.id}.urdf`);
                        setUrdfUploadError(null);
                      }}
                      className={studioButtonClass(
                        urdfFilename === `${starter.id}.urdf` ? "primary" : "secondary",
                        "xs",
                      )}
                    >
                      {starter.name}
                    </button>
                  ))}
                </div>
                <input
                  type="text"
                  aria-label="Custom robot design name"
                  value={urdfName}
                  onChange={(event) => setUrdfName(event.target.value)}
                  placeholder="Design display name"
                  className="w-44 rounded-lg border border-[#d6dae0] bg-white px-2.5 py-1 text-[11px] text-[#111317] outline-none focus:border-[#2563eb]"
                />
              </div>

              {urdfUploadError && (
                <div
                  role="alert"
                  className="flex shrink-0 items-center gap-2 border-b border-rose-200 bg-rose-50 px-4 py-2 text-[11px] text-rose-700"
                >
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  {urdfUploadError}
                </div>
              )}

              <div className="min-h-[300px] flex-1 overflow-hidden">
                <YamlCodeEditor
                  ariaLabel="Custom robot URDF editor"
                  language="xml"
                  theme="light"
                  value={urdfDraft}
                  onChange={setUrdfDraft}
                  placeholder="<robot name=&quot;my_robot&quot;>...</robot>"
                />
              </div>

              {/* Validation Footer */}
              <div className="shrink-0 border-t border-[#e2e5e9] bg-[#fafafa] px-4 py-2 font-mono text-[10.5px]">
                {parsedUrdf.ok ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-emerald-700">
                    <span className="inline-flex items-center gap-1.5 font-medium">
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      Valid URDF · {parsedUrdf.robotName} · {parsedUrdf.links.length} links ·{" "}
                      {parsedUrdf.actuatedCount} actuated · {parsedUrdf.mountCount} mount(s)
                    </span>
                    <span className="text-slate-400">root: {parsedUrdf.rootLink}</span>
                  </div>
                ) : (
                  <span role="alert" className="inline-flex items-center gap-1.5 text-rose-700">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    {parsedUrdf.error}
                  </span>
                )}
              </div>
            </div>

            {/* Right: Live Light-Mode 3D URDF Preview + Optional .zip Mesh Package */}
            <div className="flex min-h-0 flex-col gap-3 overflow-y-auto bg-[#f4f5f6] p-4 lg:col-span-5">
              <div className={studioCardClass(false, "overflow-hidden")}>
                <div className="flex items-center justify-between border-b border-[#eceef1] bg-[#fafafa] px-3 py-2">
                  <span className="font-mono text-[10px] font-semibold tracking-wider text-slate-600 uppercase">
                    Live 3D URDF Preview
                  </span>
                  <span className="font-mono text-[9.5px] text-slate-400">
                    Drag to orbit · Light Studio
                  </span>
                </div>
                {parsedUrdf.ok ? (
                  <UrdfLightStage parsed={parsedUrdf} className="h-72 w-full" />
                ) : (
                  <div className="flex h-72 flex-col items-center justify-center gap-2 bg-[#f4f6f9] p-6 text-center">
                    <AlertTriangle className="h-5 w-5 text-rose-500" aria-hidden="true" />
                    <p className="text-xs font-medium text-[#111317]">Fix URDF XML to render 3D</p>
                    <p className="max-w-xs text-[11px] text-slate-500">{parsedUrdf.error}</p>
                  </div>
                )}
              </div>

              {parsedUrdf.ok && (
                <div className={studioCardClass(false, "space-y-2 p-3")}>
                  <p className="font-mono text-[9.5px] font-semibold tracking-wider text-slate-400 uppercase">
                    Detected Kinematic Joints
                  </p>
                  {parsedUrdf.joints.filter((j) => j.type !== "fixed").length === 0 ? (
                    <p className="text-[11px] text-slate-500">
                      No actuated joints yet. Add a <span className="font-mono">revolute</span>,{" "}
                      <span className="font-mono">continuous</span>, or{" "}
                      <span className="font-mono">prismatic</span> joint.
                    </p>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {parsedUrdf.joints
                        .filter((j) => j.type !== "fixed")
                        .map((j) => (
                          <span
                            key={j.name}
                            className="rounded-md border border-[#e2e5e9] bg-[#fafafa] px-2 py-0.5 font-mono text-[10px] text-[#111317]"
                          >
                            {j.name} <span className="text-slate-400">({j.type})</span>
                          </span>
                        ))}
                    </div>
                  )}
                  {parsedUrdf.warnings.map((w, idx) => (
                    <p
                      key={idx}
                      className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[10.5px] text-amber-800"
                    >
                      {w}
                    </p>
                  ))}
                  <p className="text-[10.5px] leading-relaxed text-slate-500">
                    Clicking <strong className="text-[#111317]">Bind URDF &amp; Generate robot.yaml</strong>{" "}
                    registers <span className="font-mono">{parsedUrdf.design.ref}</span> in your workspace
                    and wires one HAL actuator per joint.
                  </p>
                </div>
              )}

              {workspace && onApplyBoundRobotYaml && (
                <div className={studioCardClass(false, "overflow-hidden")}>
                  <button
                    type="button"
                    aria-expanded={zipPackageOpen}
                    onClick={() => setZipPackageOpen((prev) => !prev)}
                    className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left text-[11.5px] font-medium text-[#111317] transition-colors duration-150 hover:bg-[#fafafa]"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <Upload className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                      Upload .zip package with STL / GLB meshes
                    </span>
                    {zipPackageOpen ? (
                      <ChevronDown className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                    )}
                  </button>
                  {zipPackageOpen && (
                    <div className="border-t border-[#e2e5e9] p-3">
                      <DesignLibraryPanel
                        embedded
                        workspace={workspace}
                        apiClient={apiClient}
                        activeDesignRef={activeDesignRef}
                        currentRobotConfig={currentRobotConfig}
                        customDesigns={customDesigns}
                        {...(onRegisterDesign ? { onRegisterDesign } : {})}
                        onApplyBoundRobotYaml={(nextYaml, designRef, design) => {
                          onApplyBoundRobotYaml(nextYaml, designRef, design);
                          onClose();
                        }}
                        onClose={onClose}
                        {...(onStatusMessage ? { onStatusMessage } : {})}
                      />
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {activeTab === "custom" && customMode === "yaml" && (
        <div className="flex min-h-0 flex-1 flex-col bg-[#f4f5f6]">
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-[#e2e5e9] bg-white px-5 py-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-700">
                robot.yaml = Runtime Config
              </span>
              <span className="text-[11px] text-slate-500">
                Defines <span className="font-mono text-[#111317]">design_ref</span>, HAL actuators, sensors, and joint limits (Schema v2).
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={yamlFileInputRef}
                type="file"
                accept=".yaml,.yml,text/yaml,application/x-yaml"
                aria-label="Upload robot YAML file"
                className="hidden"
                onChange={async (event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  if (!file) return;
                  try {
                    const text = await file.text();
                    setYamlDraft(text);
                    setYamlUploadError(null);
                    onStatusMessage?.(`Loaded "${file.name}" into YAML editor.`);
                  } catch (err) {
                    setYamlUploadError(err instanceof Error ? err.message : "Failed to read file.");
                  }
                }}
              />
              <button
                type="button"
                onClick={() => yamlFileInputRef.current?.click()}
                className={studioButtonClass("secondary", "xs")}
              >
                <Upload className="h-3 w-3" aria-hidden="true" />
                Upload .yaml
              </button>
              <select
                aria-label="Load starter robot YAML"
                defaultValue=""
                onChange={(event) => {
                  const tpl = HIYELX_ROBOT_TEMPLATES.find((t) => t.id === event.target.value);
                  event.target.value = "";
                  if (!tpl) return;
                  const snap = buildProjectSnapshotFromRobotTemplate({
                    projectId: currentRobotConfig?.robot.id ?? tpl.id.replace(/^tpl-hiyelx-/, ""),
                    projectName: currentRobotConfig?.robot.name ?? tpl.name,
                    templateSlug: tpl.id.replace(/^tpl-hiyelx-/, ""),
                    template: tpl,
                    updatedAt: new Date().toISOString(),
                  });
                  setYamlDraft(snap.robotYaml);
                  setYamlUploadError(null);
                }}
                className="rounded-lg border border-[#d6dae0] bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 outline-none focus:border-[#2563eb]"
              >
                <option value="">Load starter template…</option>
                {HIYELX_ROBOT_TEMPLATES.map((tpl) => (
                  <option key={tpl.id} value={tpl.id}>
                    {tpl.name} ({tpl.dofCount}-DOF)
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={!yamlValidation?.ok || !onApplyRobotYaml}
                onClick={() => {
                  if (!yamlValidation?.ok || !onApplyRobotYaml) return;
                  onApplyRobotYaml(yamlDraft);
                  onClose();
                }}
                className={studioButtonClass("primary", "sm", "font-semibold")}
              >
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                Apply robot.yaml
              </button>
            </div>
          </div>

          <div className="grid min-h-0 flex-1 grid-cols-1 divide-y divide-[#e2e5e9] overflow-y-auto lg:grid-cols-12 lg:divide-x lg:divide-y-0 lg:overflow-hidden">
            {/* Left: Syntax-Highlighted robot.yaml Editor */}
            <div className="flex min-h-0 flex-col bg-white lg:col-span-7">
              {yamlUploadError && (
                <div
                  role="alert"
                  className="flex shrink-0 items-center gap-2 border-b border-rose-200 bg-rose-50 px-4 py-2 text-[11px] text-rose-700"
                >
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  {yamlUploadError}
                </div>
              )}

              <div className="min-h-[300px] flex-1 overflow-hidden">
                <YamlCodeEditor
                  ariaLabel="Registry robot YAML editor"
                  language="yaml"
                  theme="light"
                  value={yamlDraft}
                  onChange={setYamlDraft}
                  errorLines={yamlErrorLines}
                  placeholder={"schema_version: '2'\nbackend: sim\n..."}
                />
              </div>

              <div className="shrink-0 border-t border-[#e2e5e9] bg-[#fafafa] px-4 py-2 font-mono text-[10.5px]">
                {yamlValidation === null ? (
                  <span className="text-slate-400">Paste or upload robot.yaml to validate</span>
                ) : yamlValidation.ok ? (
                  <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700">
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Valid · {yamlValidation.config.components.length} component
                    {yamlValidation.config.components.length === 1 ? "" : "s"}
                    {yamlValidation.config.robot.design_ref
                      ? ` · ${yamlValidation.config.robot.design_ref}`
                      : ""}
                  </span>
                ) : (
                  <div role="alert" className="max-h-20 space-y-0.5 overflow-y-auto text-rose-700">
                    {yamlValidation.diagnostics.slice(0, 4).map((diag, idx) => (
                      <p key={`${diag.path}-${idx}`}>
                        {diag.line !== null ? `L${diag.line} ` : ""}
                        <strong>{diag.path}:</strong> {diag.message}
                      </p>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Right: Live Light-Mode 3D Preview of Resolved robot.yaml */}
            <div className="flex min-h-0 flex-col gap-3 overflow-y-auto bg-[#f4f5f6] p-4 lg:col-span-5">
              <div className={studioCardClass(false, "overflow-hidden")}>
                <div className="flex items-center justify-between border-b border-[#eceef1] bg-[#fafafa] px-3 py-2">
                  <span className="font-mono text-[10px] font-semibold tracking-wider text-slate-600 uppercase">
                    Live 3D Preview
                  </span>
                  <span className="font-mono text-[9.5px] text-slate-400">
                    {yamlPreview?.ok ? `${yamlPreview.dofCount}-DOF` : "Waiting for valid chain"}
                  </span>
                </div>
                {yamlPreview?.ok ? (
                  <div className="h-72 w-full">
                    <WebGLRobotStage
                      ariaLabel={`${yamlPreview.designName} YAML live 3D preview`}
                      theme="light"
                      compact
                      chain={yamlPreview.chain}
                      maxReachM={yamlPreview.maxReachM}
                      activeJoints={yamlPreview.baseJoints}
                      companionLimbs={yamlPreview.companionLimbs}
                      frameTree={yamlPreview.frameTree}
                      gripperApertureM={0.04}
                      cameraPreset="iso"
                      showDome={false}
                      showTrail={false}
                      showObstacles={false}
                      showWorldAxes={false}
                      autoRotate
                      autoRotateSpeed={0.9}
                    />
                  </div>
                ) : (
                  <div className="flex h-72 flex-col items-center justify-center gap-2 bg-[#f4f6f9] p-6 text-center">
                    <Box className="h-5 w-5 text-slate-400" aria-hidden="true" />
                    <p className="text-xs font-medium text-[#111317]">
                      {yamlPreview?.error
                        ? "Fix YAML errors to preview"
                        : "No 3D robot geometry resolved yet"}
                    </p>
                    <p className="max-w-xs text-[11px] text-slate-500">
                      {yamlPreview?.error ??
                        "Reference a HIYELX design_ref, load a starter, or switch to URDF (Body & 3D) to author custom geometry."}
                    </p>
                  </div>
                )}
              </div>

              <div className={studioCardClass(false, "p-3 text-[11px] leading-relaxed text-slate-600")}>
                <p className="font-semibold text-[#111317]">URDF vs robot.yaml</p>
                <p className="mt-1">
                  Use <strong className="text-[#111317]">URDF</strong> to describe physical 3D
                  links, joints, and CAD meshes. Use{" "}
                  <strong className="text-[#111317]">robot.yaml</strong> to bind actuators, sensors,
                  and runtime settings to that body.
                </p>
              </div>
            </div>
          </div>
        </div>
      )}
    </StudioModalShell>
  );
}
