import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  BookmarkPlus,
  Calendar,
  CheckCircle2,
  Cpu,
  Folder,
  Globe2,
  Layers,
  Link2,
  Lock,
  Package,
  Plus,
  Scale,
  Search,
  ShieldCheck,
  Sparkles,
  Star,
  Tag,
  Trash2,
  Upload,
  UserCheck,
  X,
} from "lucide-react";
import type { LibraryDesignDetail, StudioApiClient } from "@hiyelx/api-client";
import {
  createDefaultComponentFrame,
  type BuiltInModelSpec,
  type ComponentFrame,
  type RobotConfig,
} from "@hiyelx/config-engine";
import { HardwareVisual } from "@hiyelx/ui";
import {
  HIYELX_COMPONENT_PROFILES,
  HIYELX_ROBOT_TEMPLATES,
  type BuilderFolder,
  type CatalogVisibility,
  type ComponentCatalogProfile,
  type RobotTemplateSpec,
  type Workspace,
} from "@hiyelx/workspace-engine";
import { findEnvironmentTemplate } from "../simulation/sceneTypes.ts";
import { DesignLibraryPanel } from "./DesignLibraryPanel.tsx";
import {
  getCompatibleMountsForCategory,
  getJointBindingSlots,
  resolveRobotDesignForConfig,
} from "./designCatalogStore.ts";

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

export type CatalogModalTab = "components" | "designs" | "templates";
type NormalizedTab = "components" | "designs";
type DesignsSubMode = "platforms" | "urdf_bind";
type SourceFilter = "all" | "workspace" | "community";
type TemplateFilter = "all" | "favorites" | "community";
type CategoryFilter = "all" | ComponentCatalogProfile["category"];

const WORKSPACE_COMPONENTS_STORAGE_PREFIX = "hiyelx.workspace-components.v1.";

function loadWorkspaceComponents(workspaceId: string | undefined): ComponentCatalogProfile[] {
  if (!workspaceId || typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(`${WORKSPACE_COMPONENTS_STORAGE_PREFIX}${workspaceId}`);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ComponentCatalogProfile[]) : [];
  } catch {
    return [];
  }
}

function saveWorkspaceComponents(
  workspaceId: string | undefined,
  profiles: readonly ComponentCatalogProfile[],
): void {
  if (!workspaceId || typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      `${WORKSPACE_COMPONENTS_STORAGE_PREFIX}${workspaceId}`,
      JSON.stringify(profiles),
    );
  } catch {
    // Ignore storage quota errors in restricted environments
  }
}

function normalizeTab(tab: CatalogModalTab): NormalizedTab {
  return tab === "components" ? "components" : "designs";
}

function visibilityBadge(
  visibility: CatalogVisibility,
  publisher: string,
  verified: boolean,
): {
  readonly label: string;
  readonly className: string;
} {
  if (visibility === "community" && verified && publisher === "hiyelx") {
    return {
      label: "@hiyelx · Verified",
      className: "border-blue-200 bg-blue-50 text-blue-700",
    };
  }
  if (visibility === "community") {
    return {
      label: "Community",
      className: "border-violet-200 bg-violet-50 text-violet-700",
    };
  }
  if (visibility === "workspace") {
    return {
      label: "Workspace",
      className: "border-indigo-200 bg-indigo-50 text-indigo-700",
    };
  }
  return {
    label: "Local",
    className: "border-slate-200 bg-slate-100 text-slate-700",
  };
}

function suggestUniqueId(model: string, existingIds: readonly string[]): string {
  const existing = new Set(existingIds);
  const friendlyPrefix: Record<string, string> = {
    "sim.arm": "arm",
    "sim.gripper": "gripper",
    "mock.camera": "camera",
    "sim.imu": "imu",
    "sim.range_sensor": "lidar",
    "sim.servo": "servo",
    "sim.bldc": "motor",
  };
  const base =
    friendlyPrefix[model] ??
    (model
      .replace(/^(sim|mock|community|arm\.hiyelx|motor\.dynamixel)\./, "")
      .replace(/[^a-zA-Z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .toLowerCase() ||
      "component");
  const hyphenPrefix = model in friendlyPrefix;
  if (hyphenPrefix) {
    let idx = 1;
    while (existing.has(`${base}-${idx}`)) {
      idx += 1;
    }
    return `${base}-${idx}`;
  }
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
  initialDesignsSubMode = "platforms",
  existingComponentIds,
  folders,
  defaultFolderId = null,
  favoriteTemplateIds = [],
  workspace,
  apiClient = null,
  activeDesignRef = null,
  currentRobotConfig = null,
  customDesigns = [],
  onRegisterDesign,
  onToggleFavoriteTemplate,
  onApplyRobotTemplate,
  onApplyBoundRobotYaml,
  onStatusMessage,
  onClose,
  onAddComponent,
}: {
  readonly open: boolean;
  readonly initialTab?: CatalogModalTab;
  readonly initialDesignsSubMode?: DesignsSubMode;
  readonly existingComponentIds: readonly string[];
  readonly folders: readonly BuilderFolder[];
  readonly defaultFolderId?: string | null;
  readonly favoriteTemplateIds?: readonly string[];
  readonly workspace?: Workspace;
  readonly apiClient?: StudioApiClient | null;
  readonly activeDesignRef?: string | null;
  readonly currentRobotConfig?: RobotConfig | null;
  readonly customDesigns?: readonly LibraryDesignDetail[];
  readonly onRegisterDesign?: (design: LibraryDesignDetail) => void;
  readonly onToggleFavoriteTemplate?: (templateId: string) => void;
  readonly onApplyRobotTemplate?: (
    template: RobotTemplateSpec,
    options?: { readonly applyRecommendedEnvironment: boolean },
  ) => void;
  readonly onApplyBoundRobotYaml?: (
    robotYaml: string,
    designRef: string,
    design?: LibraryDesignDetail,
  ) => void;
  readonly onStatusMessage?: (message: string) => void;
  readonly onClose: () => void;
  readonly onAddComponent: (payload: AddComponentModalPayload) => void;
}) {
  const activeDesign = useMemo(
    () => resolveRobotDesignForConfig(currentRobotConfig, customDesigns),
    [currentRobotConfig, customDesigns],
  );

  const [activeTab, setActiveTab] = useState<NormalizedTab>(normalizeTab(initialTab));
  const [designsSubMode, setDesignsSubMode] = useState<DesignsSubMode>(initialDesignsSubMode);
  const [applyMatchingEnv, setApplyMatchingEnv] = useState(true);
  const [showInternalStubs, setShowInternalStubs] = useState(false);
  const [search, setSearch] = useState("");
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>("all");
  const [templateFilter, setTemplateFilter] = useState<TemplateFilter>("all");
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>("all");
  const [workspaceProfiles, setWorkspaceProfiles] = useState<ComponentCatalogProfile[]>(() =>
    loadWorkspaceComponents(workspace?.id),
  );
  const [selectedProfileKey, setSelectedProfileKey] = useState<string>(
    HIYELX_COMPONENT_PROFILES[0]?.model ?? "sim.arm",
  );
  const [savePresetOpen, setSavePresetOpen] = useState(false);
  const [presetNameDraft, setPresetNameDraft] = useState("");
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(
    HIYELX_ROBOT_TEMPLATES[0]?.id ?? "tpl-hiyelx-discobolus-a6",
  );
  const [customId, setCustomId] = useState("");
  const [folderId, setFolderId] = useState<string>(defaultFolderId ?? "");
  const [dependsOn, setDependsOn] = useState<readonly string[]>([]);
  const [settingsJson, setSettingsJson] = useState("{}");
  const [bindingValue, setBindingValue] = useState<string>("");
  const [frameParent, setFrameParent] = useState<string>("world");

  useEffect(() => {
    setWorkspaceProfiles(loadWorkspaceComponents(workspace?.id));
  }, [workspace?.id, open]);

  useEffect(() => {
    if (open) {
      setActiveTab(normalizeTab(initialTab));
      setDesignsSubMode(initialDesignsSubMode);
      setFrameParent("world");
      setSavePresetOpen(false);
    }
  }, [initialDesignsSubMode, initialTab, open]);

  const favoriteSet = useMemo(() => new Set(favoriteTemplateIds), [favoriteTemplateIds]);

  const getProfileKey = (profile: ComponentCatalogProfile) =>
    profile.visibility === "workspace"
      ? `ws::${profile.partNumber ?? profile.name}::${profile.model}`
      : profile.model;

  const visibleComponentPool = useMemo(
    () => [
      ...workspaceProfiles,
      ...HIYELX_COMPONENT_PROFILES.filter(
        (profile) => showInternalStubs || !profile.internalStub,
      ),
    ],
    [showInternalStubs, workspaceProfiles],
  );

  const filteredTemplates = useMemo(() => {
    const q = search.trim().toLowerCase();
    return HIYELX_ROBOT_TEMPLATES.filter((tpl) => {
      if (templateFilter === "favorites" && !favoriteSet.has(tpl.id)) return false;
      if (
        templateFilter !== "all" &&
        templateFilter !== "favorites" &&
        tpl.visibility !== templateFilter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        tpl.name.toLowerCase().includes(q) ||
        tpl.id.toLowerCase().includes(q) ||
        (tpl.designRef?.toLowerCase().includes(q) ?? false) ||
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

  const activeTemplateEnvName = useMemo(
    () =>
      findEnvironmentTemplate(activeTemplate.recommendedEnvTemplateId)?.name ??
      "Matching Working Environment",
    [activeTemplate.recommendedEnvTemplateId],
  );

  const filteredProfiles = useMemo(() => {
    const q = search.trim().toLowerCase();
    return visibleComponentPool.filter((profile) => {
      if (sourceFilter !== "all" && profile.visibility !== sourceFilter) return false;
      if (categoryFilter !== "all" && profile.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        profile.name.toLowerCase().includes(q) ||
        profile.model.toLowerCase().includes(q) ||
        (profile.partNumber?.toLowerCase().includes(q) ?? false) ||
        profile.publisher.toLowerCase().includes(q) ||
        profile.summary.toLowerCase().includes(q) ||
        profile.capabilities.some((cap) => cap.toLowerCase().includes(q))
      );
    });
  }, [categoryFilter, search, sourceFilter, visibleComponentPool]);

  const activeProfile = useMemo(
    () =>
      filteredProfiles.find((p) => getProfileKey(p) === selectedProfileKey) ??
      filteredProfiles[0] ??
      visibleComponentPool[0] ??
      HIYELX_COMPONENT_PROFILES[0]!,
    [filteredProfiles, selectedProfileKey, visibleComponentPool],
  );

  const compatibleMounts = useMemo(
    () => getCompatibleMountsForCategory(activeDesign, activeProfile.category),
    [activeDesign, activeProfile.category],
  );
  const jointSlots = useMemo(
    () => getJointBindingSlots(activeDesign, currentRobotConfig),
    [activeDesign, currentRobotConfig],
  );

  useEffect(() => {
    if (!open) return;
    setCustomId(suggestUniqueId(activeProfile.model, existingComponentIds));
    setSettingsJson(JSON.stringify(activeProfile.defaultSettings, null, 2));
    setDependsOn([]);

    // Smart default URDF binding: sensors/cameras/grippers bind to compatible mount ports;
    // joint actuators bind to first unbound joint slot (or auxiliary if all joints are bound).
    if (!activeDesign) {
      setBindingValue("");
      return;
    }
    const isGripper = activeProfile.model === "sim.gripper" || activeProfile.model.includes("gripper");
    if (isGripper || activeProfile.category !== "actuator") {
      const preferredMount = isGripper
        ? (compatibleMounts.find((m) => m.name.includes("tool")) ?? compatibleMounts[0])
        : compatibleMounts[0];
      setBindingValue(preferredMount ? `mount:${preferredMount.name}` : "");
    } else {
      const freeJoint = jointSlots.find((j) => j.boundComponentId === null);
      setBindingValue(freeJoint ? `joint:${freeJoint.jointName}` : "");
    }
  }, [activeDesign, activeProfile, compatibleMounts, existingComponentIds, jointSlots, open]);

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
    let bindTo: { readonly joint?: string; readonly mount?: string } | undefined;
    if (bindingValue.startsWith("mount:")) {
      bindTo = { mount: bindingValue.slice("mount:".length) };
    } else if (bindingValue.startsWith("joint:")) {
      bindTo = { joint: bindingValue.slice("joint:".length) };
    }
    const resolvedParent =
      frameParent !== "world" && existingComponentIds.includes(frameParent)
        ? frameParent
        : "world";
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
      frame: createDefaultComponentFrame(resolvedParent),
      ...(bindTo ? { bindTo } : {}),
    });
    onClose();
  }

  function handleSaveToWorkspaceRegistry() {
    if (!parsedSettingsResult.ok) return;
    const cleanName = presetNameDraft.trim() || `${activeProfile.name} (${workspace?.name ?? "Workspace"})`;
    const partCode = `WS-${Date.now().toString(36).slice(-4).toUpperCase()}`;
    const saved: ComponentCatalogProfile = {
      ...activeProfile,
      name: cleanName,
      partNumber: partCode,
      visibility: "workspace",
      publisher: workspace?.slug ?? "workspace",
      verified: false,
      publishedAt: new Date().toISOString().slice(0, 10),
      defaultSettings: parsedSettingsResult.value,
      summary: `Workspace-scoped preset for ${workspace?.name ?? "this workspace"} based on ${activeProfile.model}.`,
    };
    const next = [saved, ...workspaceProfiles];
    setWorkspaceProfiles(next);
    saveWorkspaceComponents(workspace?.id, next);
    setSelectedProfileKey(getProfileKey(saved));
    setSourceFilter("workspace");
    setSavePresetOpen(false);
    setPresetNameDraft("");
    onStatusMessage?.(`Saved "${cleanName}" to ${workspace?.name ?? "Workspace"} Registry.`);
  }

  function handleDeleteWorkspaceProfile(profile: ComponentCatalogProfile) {
    const keyToDelete = getProfileKey(profile);
    const next = workspaceProfiles.filter((p) => getProfileKey(p) !== keyToDelete);
    setWorkspaceProfiles(next);
    saveWorkspaceComponents(workspace?.id, next);
    if (selectedProfileKey === keyToDelete) {
      setSelectedProfileKey(HIYELX_COMPONENT_PROFILES[0]?.model ?? "sim.arm");
    }
    onStatusMessage?.(`Removed "${profile.name}" from Workspace Registry.`);
  }

  const tierCounts = {
    all: visibleComponentPool.length,
    workspace: visibleComponentPool.filter((p) => p.visibility === "workspace").length,
    community: visibleComponentPool.filter((p) => p.visibility === "community").length,
  };

  const templateCounts = {
    all: HIYELX_ROBOT_TEMPLATES.length,
    favorites: HIYELX_ROBOT_TEMPLATES.filter((t) => favoriteSet.has(t.id)).length,
    community: HIYELX_ROBOT_TEMPLATES.filter((t) => t.visibility === "community").length,
  };

  const activeTier = visibilityBadge(
    activeProfile.visibility,
    activeProfile.publisher,
    activeProfile.verified,
  );
  const activeTplTier = visibilityBadge(
    activeTemplate.visibility,
    activeTemplate.publisher,
    activeTemplate.verified,
  );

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
        aria-label="HIYELX Registry Modal"
        className="flex h-[min(88vh,790px)] w-full max-w-[1100px] flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white text-slate-900 shadow-2xl"
      >
        {/* Top Modal Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 px-5 py-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              aria-label="Close HIYELX Registry"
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
              <h2 className="text-sm font-semibold text-slate-950">HIYELX Registry</h2>
              <p className="text-[11px] text-slate-500">
                Resources = <strong>Components</strong> (arms, grippers, sensors) +{" "}
                <strong>Services</strong> (motion, vision) implemented by <strong>Modules</strong> ·
                Connected via the Frame Tree
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* Unified 2-Tab Switcher: HAL Components | Robot Designs & URDF */}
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
                HAL Components ({visibleComponentPool.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "designs"}
                onClick={() => setActiveTab("designs")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-[11px] font-semibold transition ${
                  activeTab === "designs"
                    ? "bg-white text-slate-950 shadow-2xs"
                    : "text-slate-500 hover:text-slate-900"
                }`}
              >
                <Link2 className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
                Robot Designs ({HIYELX_ROBOT_TEMPLATES.length})
              </button>
            </div>

            {designsSubMode === "platforms" || activeTab === "components" ? (
              <div className="relative w-56">
                <Search
                  className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  aria-label="Search HIYELX registry"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Search Discobolus, Kouros, Laocoon, servo..."
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/70 py-1.5 pr-3 pl-8 text-xs text-slate-900 outline-none transition focus:border-blue-500 focus:bg-white"
                />
              </div>
            ) : null}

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
            TAB A: HAL COMPONENTS REGISTRY
            ===================================================================== */}
        {activeTab === "components" && (
          <>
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
                      id: "workspace" as const,
                      label: `Workspace (${tierCounts.workspace})`,
                      icon: Lock,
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

              <div className="flex flex-wrap items-center gap-2.5">
                <label className="inline-flex cursor-pointer items-center gap-1.5 text-[10.5px] font-medium text-slate-500">
                  <input
                    type="checkbox"
                    checked={showInternalStubs}
                    onChange={(event) => setShowInternalStubs(event.target.checked)}
                    className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600"
                  />
                  Show CI stubs
                </label>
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
            </div>

            <div className="grid min-h-0 flex-1 grid-cols-1 divide-y divide-slate-200/80 md:grid-cols-12 md:divide-x md:divide-y-0">
              {/* Left Scrollable HAL Component Cards */}
              <div className="flex min-h-0 flex-col overflow-y-auto bg-[#f8fafd] p-4 md:col-span-5">
                {filteredProfiles.length === 0 ? (
                  <div className="my-auto rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-center">
                    <p className="text-xs font-semibold text-slate-800">
                      {sourceFilter === "workspace"
                        ? `No Workspace records in ${workspace?.name ?? "this workspace"} yet`
                        : "No matching components"}
                    </p>
                    <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
                      {sourceFilter === "workspace"
                        ? "Pick any Community HAL component, tune its JSON config, and click “Save to Workspace” to store a reusable preset for your team."
                        : "Adjust your category filter or search query."}
                    </p>
                    {sourceFilter === "workspace" && (
                      <button
                        type="button"
                        onClick={() => setSourceFilter("community")}
                        className="mt-3 rounded-lg bg-[#111317] px-3 py-1.5 text-[11px] font-semibold text-white transition hover:bg-slate-800"
                      >
                        Browse Community HAL
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="space-y-2">
                    {filteredProfiles.map((profile) => {
                      const profileKey = getProfileKey(profile);
                      const selected = profileKey === getProfileKey(activeProfile);
                      const badge = visibilityBadge(
                        profile.visibility,
                        profile.publisher,
                        profile.verified,
                      );
                      return (
                        <div
                          key={profileKey}
                          className={`flex w-full items-start gap-2 rounded-2xl border p-3 text-left transition ${
                            selected
                              ? "border-blue-500 bg-white ring-2 ring-blue-500/15"
                              : "border-slate-200/80 bg-white/90 hover:border-slate-300 hover:bg-white"
                          }`}
                        >
                          <button
                            type="button"
                            aria-pressed={selected}
                            onClick={() => setSelectedProfileKey(profileKey)}
                            className="flex min-w-0 flex-1 items-start gap-3 text-left"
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
                                {profile.partNumber && (
                                  <span className="shrink-0 font-mono text-[9px] text-slate-400">
                                    {profile.partNumber}
                                  </span>
                                )}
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
                                <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[9px] text-slate-600 capitalize">
                                  {profile.category}
                                </span>
                              </div>
                            </div>
                          </button>
                          {profile.visibility === "workspace" && (
                            <button
                              type="button"
                              aria-label={`Delete workspace preset ${profile.name}`}
                              title="Delete from Workspace Registry"
                              onClick={() => handleDeleteWorkspaceProfile(profile)}
                              className="rounded-lg p-1 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Right Datasheet & Controlled Add Form */}
              <form
                onSubmit={handleConfirmInstall}
                className="flex min-h-0 flex-col justify-between overflow-y-auto bg-white p-5 md:col-span-7"
              >
                <div className="space-y-4">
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
                        <p className="mt-0.5 font-mono text-xs text-blue-600">
                          {activeProfile.model}
                          {activeProfile.partNumber ? ` · ${activeProfile.partNumber}` : ""}
                        </p>
                        <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                          {activeProfile.summary}
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Datasheet Key Specs */}
                  {activeProfile.specs && Object.keys(activeProfile.specs).length > 0 && (
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                      {Object.entries(activeProfile.specs).map(([label, val]) => (
                        <div
                          key={label}
                          className="rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2"
                        >
                          <p className="text-[9.5px] font-medium text-slate-400 uppercase">
                            {label}
                          </p>
                          <p className="mt-0.5 truncate font-mono text-[11px] font-semibold text-slate-900">
                            {val}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Package Contents & Capabilities */}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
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

                    <div className="rounded-2xl border border-slate-200/80 bg-slate-50/50 p-3">
                      <p className="text-[10.5px] font-semibold tracking-wider text-slate-500 uppercase">
                        Included Runtime Contract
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
                  </div>

                  {/* Quick Examples */}
                  {activeProfile.documentation &&
                    activeProfile.documentation.examples.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-blue-200/70 bg-blue-50/35 px-3 py-2 text-[11px]">
                        <span className="text-[10px] font-semibold text-blue-800">
                          Preset Profiles:
                        </span>
                        {activeProfile.documentation.examples.map((ex) => (
                          <button
                            key={ex.title}
                            type="button"
                            onClick={() =>
                              setSettingsJson(JSON.stringify(ex.jsonConfig, null, 2))
                            }
                            className="rounded-lg border border-blue-200 bg-white px-2 py-0.5 text-[10.5px] font-semibold text-blue-700 transition hover:bg-blue-600 hover:text-white"
                          >
                            {ex.title}
                          </button>
                        ))}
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

                    <div>
                      <label
                        htmlFor="catalog-frame-parent"
                        className="flex items-center gap-1 text-[11px] font-semibold text-slate-700"
                      >
                        <Link2 className="h-3 w-3 text-indigo-600" aria-hidden="true" />
                        Initial Frame Parent (default: world origin 0, 0, 0)
                      </label>
                      <select
                        id="catalog-frame-parent"
                        aria-label="Initial frame parent"
                        value={frameParent}
                        onChange={(event) => setFrameParent(event.target.value)}
                        className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 font-mono text-[11px] text-slate-900 outline-none focus:border-indigo-500"
                      >
                        <option value="world">world (0, 0, 0 mm — attach in Frame editor later)</option>
                        {existingComponentIds.map((compId) => (
                          <option key={compId} value={compId}>
                            {compId} (mount relative to {compId})
                          </option>
                        ))}
                      </select>
                    </div>

                    {activeDesign && (
                      <div>
                        <label
                          htmlFor="catalog-component-binding"
                          className="flex items-center gap-1 text-[11px] font-semibold text-slate-700"
                        >
                          <Link2 className="h-3 w-3 text-blue-600" aria-hidden="true" />
                          URDF Mount Port / Joint Binding (
                          <span className="font-mono text-[10px] text-blue-700">
                            {activeDesign.name}
                          </span>
                          )
                        </label>
                        <select
                          id="catalog-component-binding"
                          aria-label="Component mount or joint binding"
                          value={bindingValue}
                          onChange={(event) => setBindingValue(event.target.value)}
                          className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 font-mono text-[11px] text-slate-900 outline-none focus:border-blue-500"
                        >
                          <option value="">Auxiliary / Unbound Extension</option>
                          {compatibleMounts.length > 0 && (
                            <optgroup label="Compatible Mount Ports">
                              {compatibleMounts.map((m) => (
                                <option key={`mount:${m.name}`} value={`mount:${m.name}`}>
                                  mount: {m.name} (on {m.parent_link})
                                </option>
                              ))}
                            </optgroup>
                          )}
                          {activeProfile.category === "actuator" && jointSlots.length > 0 && (
                            <optgroup label="URDF Joint Slots">
                              {jointSlots.map((slot) => (
                                <option key={`joint:${slot.jointName}`} value={`joint:${slot.jointName}`}>
                                  joint: {slot.jointName}
                                  {slot.boundComponentId ? ` (bound: ${slot.boundComponentId})` : " (free)"}
                                </option>
                              ))}
                            </optgroup>
                          )}
                        </select>
                      </div>
                    )}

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
                        rows={4}
                        value={settingsJson}
                        onChange={(event) => setSettingsJson(event.target.value)}
                        spellCheck={false}
                        className="mt-1.5 w-full rounded-xl border border-slate-800 bg-slate-950 p-3 font-mono text-xs leading-relaxed text-emerald-300 outline-none focus:border-blue-500"
                      />
                    </div>
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-4">
                  <div className="flex items-center gap-2">
                    {savePresetOpen ? (
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          aria-label="Workspace preset name"
                          value={presetNameDraft}
                          onChange={(e) => setPresetNameDraft(e.target.value)}
                          placeholder={`${activeProfile.name} Preset`}
                          className="w-48 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-indigo-500 focus:bg-white"
                        />
                        <button
                          type="button"
                          disabled={!parsedSettingsResult.ok}
                          onClick={handleSaveToWorkspaceRegistry}
                          className="rounded-lg bg-indigo-600 px-2.5 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-40"
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={() => setSavePresetOpen(false)}
                          className="rounded-lg border border-slate-200 px-2 py-1.5 text-xs text-slate-500 hover:bg-slate-50"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={!parsedSettingsResult.ok}
                        onClick={() => {
                          setPresetNameDraft(`${activeProfile.name} (${workspace?.name ?? "Workspace"})`);
                          setSavePresetOpen(true);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50/70 px-3 py-2 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100 disabled:opacity-40"
                      >
                        <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
                        Save to Workspace
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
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
                </div>
              </form>
            </div>
          </>
        )}

        {/* =====================================================================
            TAB B: UNIFIED ROBOT DESIGNS (PLATFORMS + URDF IMPORT & CALIBRATION)
            ===================================================================== */}
        {activeTab === "designs" && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-slate-50/70 px-6 py-2.5">
              {/* Sub-mode switch: Curated HIYELX Platforms vs URDF Import / Bind & Calibrate */}
              <div className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white p-0.5">
                <button
                  type="button"
                  aria-pressed={designsSubMode === "platforms"}
                  onClick={() => setDesignsSubMode("platforms")}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                    designsSubMode === "platforms"
                      ? "bg-slate-950 text-white"
                      : "text-slate-600 hover:text-slate-950"
                  }`}
                >
                  <Sparkles className="h-3 w-3" aria-hidden="true" />
                  HIYELX Platforms ({HIYELX_ROBOT_TEMPLATES.length})
                </button>
                {workspace && onApplyBoundRobotYaml && (
                  <button
                    type="button"
                    aria-pressed={designsSubMode === "urdf_bind"}
                    onClick={() => setDesignsSubMode("urdf_bind")}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                      designsSubMode === "urdf_bind"
                        ? "bg-slate-950 text-white"
                        : "text-slate-600 hover:text-slate-950"
                    }`}
                  >
                    <Upload className="h-3 w-3" aria-hidden="true" />
                    Import URDF / Bind &amp; Calibrate
                  </button>
                )}
              </div>

              {designsSubMode === "platforms" ? (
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
                        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10.5px] font-semibold transition ${
                          active
                            ? "border-blue-600 bg-blue-600 text-white"
                            : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-950"
                        }`}
                      >
                        <Icon className="h-3 w-3" aria-hidden="true" />
                        {pill.label}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <span className="font-mono text-[10px] text-slate-500">
                  Import .urdf / .zip · Hardware Joint Binding · Guided Calibration Wizard
                </span>
              )}
            </div>

            {designsSubMode === "urdf_bind" && workspace && onApplyBoundRobotYaml ? (
              <div className="min-h-0 flex-1 overflow-y-auto p-6">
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
            ) : (
              <div className="grid min-h-0 flex-1 grid-cols-1 divide-y divide-slate-200/80 md:grid-cols-12 md:divide-x md:divide-y-0">
                {/* Left Platform List */}
                <div className="flex min-h-0 flex-col overflow-y-auto bg-[#f8fafd] p-4 md:col-span-5">
                  {filteredTemplates.length === 0 ? (
                    <div className="my-auto rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-center">
                      <p className="text-xs font-semibold text-slate-800">No matching designs</p>
                      <p className="mt-1 text-[11px] text-slate-500">
                        Star a platform or adjust your filter.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {filteredTemplates.map((tpl) => {
                        const selected = tpl.id === activeTemplate.id;
                        const badge = visibilityBadge(tpl.visibility, tpl.publisher, tpl.verified);
                        const isFav = favoriteSet.has(tpl.id);
                        const isCurrentlyBound =
                          Boolean(activeDesignRef && tpl.designRef && activeDesignRef === tpl.designRef);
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
                                <span className="shrink-0 font-mono text-[9.5px] font-semibold text-slate-500">
                                  {tpl.dofCount > 0 ? `${tpl.dofCount}-DOF` : "Empty"}
                                </span>
                              </div>
                              <p className="mt-0.5 truncate font-mono text-[10px] text-blue-600">
                                {tpl.designRef ?? tpl.id}
                              </p>
                              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                                <span
                                  className={`rounded-full border px-2 py-0.5 font-mono text-[9px] font-semibold ${badge.className}`}
                                >
                                  {badge.label}
                                </span>
                                {isCurrentlyBound && (
                                  <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-mono text-[9px] font-semibold text-emerald-700">
                                    Active
                                  </span>
                                )}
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

                {/* Right Platform Detail & 1-Click Apply */}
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
                          {activeTemplate.designRef ?? activeTemplate.id}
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

                    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                      <div className="rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2">
                        <p className="flex items-center gap-1 text-[10px] font-medium text-slate-400 uppercase">
                          <UserCheck className="h-3 w-3" aria-hidden="true" />
                          Publisher
                        </p>
                        <p className="mt-0.5 truncate text-[11px] font-semibold text-slate-900">
                          @{activeTemplate.publisher}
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

                    {activeTemplate.mechanicalSpecs && (
                      <div className="space-y-2 rounded-xl border border-[#e2e5e9] bg-[#f8f9fa] p-3">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-[10px] font-semibold tracking-wider text-slate-500 uppercase">
                            Hardware Datasheet · {activeTemplate.mechanicalSpecs.platformClass}
                          </span>
                          <span className="font-mono text-[10px] text-slate-500">
                            {activeTemplate.mechanicalSpecs.flangeOrDeck}
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                          <div className="rounded-lg border border-[#e2e5e9] bg-white px-2.5 py-1.5">
                            <p className="font-mono text-[9px] text-slate-400 uppercase">
                              {activeTemplate.mechanicalSpecs.reachMm ? "Reach" : "Max Speed"}
                            </p>
                            <p className="mt-0.5 font-mono text-xs font-semibold tabular-nums text-[#111317]">
                              {activeTemplate.mechanicalSpecs.reachMm
                                ? `${activeTemplate.mechanicalSpecs.reachMm} mm`
                                : `${(activeTemplate.mechanicalSpecs.maxSpeedMps ?? 0).toFixed(1)} m/s`}
                            </p>
                          </div>
                          <div className="rounded-lg border border-[#e2e5e9] bg-white px-2.5 py-1.5">
                            <p className="font-mono text-[9px] text-slate-400 uppercase">Payload</p>
                            <p className="mt-0.5 font-mono text-xs font-semibold tabular-nums text-[#111317]">
                              {activeTemplate.mechanicalSpecs.payloadKg.toFixed(1)} kg
                            </p>
                          </div>
                          <div className="rounded-lg border border-[#e2e5e9] bg-white px-2.5 py-1.5">
                            <p className="font-mono text-[9px] text-slate-400 uppercase">
                              {activeTemplate.mechanicalSpecs.repeatabilityMm
                                ? "Repeatability"
                                : "Base Speed"}
                            </p>
                            <p className="mt-0.5 font-mono text-xs font-semibold tabular-nums text-[#111317]">
                              {activeTemplate.mechanicalSpecs.repeatabilityMm
                                ? `±${activeTemplate.mechanicalSpecs.repeatabilityMm} mm`
                                : `${(activeTemplate.mechanicalSpecs.maxSpeedMps ?? 0).toFixed(1)} m/s`}
                            </p>
                          </div>
                          <div className="rounded-lg border border-[#e2e5e9] bg-white px-2.5 py-1.5">
                            <p className="font-mono text-[9px] text-slate-400 uppercase">Mass</p>
                            <p className="mt-0.5 font-mono text-xs font-semibold tabular-nums text-[#111317]">
                              {activeTemplate.mechanicalSpecs.massKg.toFixed(1)} kg
                            </p>
                          </div>
                        </div>
                      </div>
                    )}

                    <div className="rounded-2xl border border-[#e2e5e9] bg-[#f8f9fa] p-3.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 font-semibold text-[#111317]">
                          <ShieldCheck className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                          Simulation Twin: {activeTemplate.simDisplayName}
                        </span>
                        <span className="rounded-md border border-[#e2e5e9] bg-white px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-700">
                          HAL Isolated
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
                        {activeTemplate.readme}
                      </p>
                    </div>

                    <div className="space-y-2">
                      <p className="font-mono text-[10.5px] font-semibold tracking-wider text-slate-500 uppercase">
                        Included HAL Topology ({activeTemplate.components.length} components)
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
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Footer Apply Bar + Auto-Match Working Environment Option */}
                  <div className="mt-4 space-y-2.5 border-t border-slate-100 pt-3.5">
                    <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-emerald-200/70 bg-emerald-50/50 px-3 py-2 text-[11px] text-emerald-950">
                      <input
                        type="checkbox"
                        checked={applyMatchingEnv}
                        onChange={(event) => setApplyMatchingEnv(event.target.checked)}
                        className="h-3.5 w-3.5 rounded border-emerald-400 text-emerald-600"
                      />
                      <span>
                        Also apply matching Working Environment:{" "}
                        <strong className="font-semibold">{activeTemplateEnvName}</strong>
                      </span>
                    </label>
                    <div className="flex items-center justify-between gap-2">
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
                            onApplyRobotTemplate?.(activeTemplate, {
                              applyRecommendedEnvironment: applyMatchingEnv,
                            });
                            onClose();
                          }}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white shadow-2xs transition hover:bg-blue-700"
                        >
                          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                          Apply Robot Design
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
