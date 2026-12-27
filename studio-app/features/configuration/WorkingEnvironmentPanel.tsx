import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  BookOpen,
  Check,
  Code2,
  Copy,
  Download,
  FileCode2,
  LayoutGrid,
  Plus,
  RotateCcw,
  Sparkles,
  Star,
  Upload,
  X,
} from "lucide-react";
import { YamlCodeEditor } from "@hiyelx/code-editor";
import { studioButtonClass, studioCardClass } from "@hiyelx/ui";
import {
  HIYELX_ENVIRONMENT_TEMPLATES,
  getSceneZones,
  parseEnvironmentYaml,
  serializeEnvironmentYaml,
  syncPrimaryDropZone,
  type EnvironmentTemplateSpec,
  type SharedSimulationScene,
} from "../simulation/sceneTypes.ts";
import { EnvironmentTemplatePreview } from "./EnvironmentTemplatePreview.tsx";

export type EnvironmentAuthoringMode = "templates" | "write_code";

const FLAGSHIP_ROBOT_FILTERS = [
  "Discobolus A6",
  "Kouros S5",
  "Laocoon B8",
  "Lagari R2",
  "Hera M6",
] as const;

type RobotFilter = "all" | "favorites" | (typeof FLAGSHIP_ROBOT_FILTERS)[number];

export function resolveFlagshipRobotLabel(designRef: string | null | undefined): string | null {
  if (!designRef) return null;
  const lower = designRef.toLowerCase();
  if (lower.includes("discobolus")) return "Discobolus A6";
  if (lower.includes("kouros")) return "Kouros S5";
  if (lower.includes("laocoon")) return "Laocoon B8";
  if (lower.includes("lagari")) return "Lagari R2";
  if (lower.includes("hera")) return "Hera M6";
  return null;
}

const DIFFICULTY_STYLES: Readonly<Record<"Starter" | "Standard" | "Advanced", string>> = {
  Starter: "border-emerald-200 bg-emerald-50 text-emerald-700",
  Standard: "border-blue-200 bg-blue-50 text-blue-700",
  Advanced: "border-amber-200 bg-amber-50 text-amber-800",
};

/**
 * Working Environment Studio — strictly Templates + Code (YAML v2 edit / upload).
 * Individual object/component authoring is intentionally excluded to keep scenes
 * reproducible, version-controlled, and aligned across all 5 HIYELX robots.
 */
export function WorkingEnvironmentPanel({
  scene,
  onChangeScene,
  favoriteTemplateIds = [],
  onToggleFavoriteTemplate,
  activeRobotName = null,
  reachM = 0.56,
  compact = false,
  onClose,
  onOpenOperate,
  onStatusMessage,
}: {
  readonly scene: SharedSimulationScene;
  readonly onChangeScene: (next: SharedSimulationScene) => void;
  readonly favoriteTemplateIds?: readonly string[];
  readonly onToggleFavoriteTemplate?: (templateId: string) => void;
  readonly activeRobotName?: string | null;
  readonly reachM?: number;
  readonly compact?: boolean;
  readonly onClose?: () => void;
  readonly onOpenOperate?: () => void;
  readonly onStatusMessage?: (msg: string) => void;
}) {
  const [mode, setMode] = useState<EnvironmentAuthoringMode>("templates");
  const [robotFilter, setRobotFilter] = useState<RobotFilter>("all");
  const [yamlDraft, setYamlDraft] = useState<string>(() => serializeEnvironmentYaml(scene));
  const [yamlDirty, setYamlDirty] = useState(false);
  const [autoSync, setAutoSync] = useState(true);
  const [schemaDocsOpen, setSchemaDocsOpen] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [copiedSnippet, setCopiedSnippet] = useState<string | null>(null);
  const [lastAppliedId, setLastAppliedId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const zones = useMemo(() => getSceneZones(scene), [scene]);
  const canonicalYaml = useMemo(() => serializeEnvironmentYaml(scene), [scene]);

  useEffect(() => {
    if (!yamlDirty) {
      setYamlDraft(canonicalYaml);
    }
  }, [canonicalYaml, yamlDirty]);

  const yamlValidation = useMemo(() => parseEnvironmentYaml(yamlDraft), [yamlDraft]);
  const livePreviewScene = yamlValidation.ok ? yamlValidation.scene : scene;
  const livePreviewZones = useMemo(() => getSceneZones(livePreviewScene), [livePreviewScene]);
  const favoriteSet = useMemo(() => new Set(favoriteTemplateIds), [favoriteTemplateIds]);

  const previewScenesById = useMemo(() => {
    const map = new Map<string, SharedSimulationScene>();
    for (const tpl of HIYELX_ENVIRONMENT_TEMPLATES) {
      map.set(tpl.id, tpl.buildScene());
    }
    return map;
  }, []);

  const filteredTemplates = useMemo(() => {
    const base = HIYELX_ENVIRONMENT_TEMPLATES.filter((tpl) => {
      if (robotFilter === "all") return true;
      if (robotFilter === "favorites") return favoriteSet.has(tpl.id);
      return tpl.recommendedRobots?.includes(robotFilter) ?? false;
    });
    if (!activeRobotName) return base;
    return [...base].sort((a, b) => {
      const aRec = a.recommendedRobots?.includes(activeRobotName) ? 0 : 1;
      const bRec = b.recommendedRobots?.includes(activeRobotName) ? 0 : 1;
      if (aRec !== bRec) return aRec - bRec;
      return 0;
    });
  }, [activeRobotName, favoriteSet, robotFilter]);

  const { matchedTemplates, otherTemplates, shouldGroupByRobot } = useMemo(() => {
    if (!activeRobotName || robotFilter !== "all") {
      return {
        matchedTemplates: filteredTemplates,
        otherTemplates: [] as readonly EnvironmentTemplateSpec[],
        shouldGroupByRobot: false,
      };
    }
    const matched = filteredTemplates.filter((tpl) =>
      tpl.recommendedRobots?.includes(activeRobotName),
    );
    const other = filteredTemplates.filter(
      (tpl) => !tpl.recommendedRobots?.includes(activeRobotName),
    );
    return {
      matchedTemplates: matched,
      otherTemplates: other,
      shouldGroupByRobot: matched.length > 0 && other.length > 0,
    };
  }, [activeRobotName, filteredTemplates, robotFilter]);

  const appliedTemplate = useMemo(
    () => (lastAppliedId ? HIYELX_ENVIRONMENT_TEMPLATES.find((t) => t.id === lastAppliedId) ?? null : null),
    [lastAppliedId],
  );
  const appliedMatchesActiveRobot = Boolean(
    activeRobotName && appliedTemplate?.recommendedRobots?.includes(activeRobotName),
  );

  function notify(msg: string) {
    onStatusMessage?.(msg);
  }

  function updateScene(next: SharedSimulationScene) {
    onChangeScene(syncPrimaryDropZone(next));
  }

  function handleApplyTemplate(tpl: EnvironmentTemplateSpec) {
    const next = tpl.buildScene(reachM);
    updateScene(next);
    setYamlDirty(false);
    setUploadError(null);
    setLastAppliedId(tpl.id);
    notify(`Applied Working Environment template "${tpl.name}".`);
  }

  function handleEditTemplateInCode(tpl: EnvironmentTemplateSpec) {
    const next = tpl.buildScene(reachM);
    setYamlDraft(serializeEnvironmentYaml(next));
    setYamlDirty(true);
    setUploadError(null);
    setMode("write_code");
    notify(`Loaded "${tpl.name}" into YAML editor. Review and apply to update the 3D stage.`);
  }

  function handleYamlDraftChange(nextText: string) {
    setYamlDraft(nextText);
    if (autoSync) {
      const parsed = parseEnvironmentYaml(nextText);
      if (parsed.ok) {
        updateScene(parsed.scene);
        setYamlDirty(false);
        setUploadError(null);
        setLastAppliedId(null);
        return;
      }
    }
    setYamlDirty(true);
  }

  function handleInsertSnippetIntoYaml(
    sectionKey: "zones" | "workpieces" | "obstacles" | "conveyors",
    itemSnippet: string,
  ) {
    const indentedItem = itemSnippet
      .split("\n")
      .map((line) => `  ${line}`)
      .join("\n");
    const emptyPattern = new RegExp(`^${sectionKey}:\\s*\\[\\s*\\]\\s*$`, "m");
    const headerPattern = new RegExp(`^${sectionKey}:\\s*$`, "m");
    let nextYaml: string;
    if (emptyPattern.test(yamlDraft)) {
      nextYaml = yamlDraft.replace(emptyPattern, `${sectionKey}:\n${indentedItem}`);
    } else if (headerPattern.test(yamlDraft)) {
      nextYaml = yamlDraft.replace(headerPattern, `${sectionKey}:\n${indentedItem}`);
    } else {
      nextYaml = `${yamlDraft.trimEnd()}\n${sectionKey}:\n${indentedItem}\n`;
    }
    handleYamlDraftChange(nextYaml);
    notify(`Inserted ${sectionKey.slice(0, -1)} into environment.yaml.`);
  }

  function handleCopyExampleSnippet(key: string, snippet: string) {
    void navigator.clipboard?.writeText(snippet);
    setCopiedSnippet(key);
    notify(`Copied ${key} YAML snippet to clipboard.`);
    setTimeout(() => setCopiedSnippet((prev) => (prev === key ? null : prev)), 1400);
  }

  function handleApplyEnvironmentCode() {
    if (!yamlValidation.ok) return;
    updateScene(yamlValidation.scene);
    setYamlDirty(false);
    setUploadError(null);
    setLastAppliedId(null);
    notify("Updated Working Environment from environment/environment.yaml.");
  }

  async function handleYamlFileSelected(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
      const text = await file.text();
      setYamlDraft(text);
      const parsed = parseEnvironmentYaml(text);
      if (!parsed.ok) {
        setYamlDirty(true);
        setUploadError(`Could not load "${file.name}": ${parsed.error}`);
        return;
      }
      setUploadError(null);
      updateScene(parsed.scene);
      setYamlDirty(false);
      setLastAppliedId(null);
      setMode("write_code");
      notify(`Loaded Working Environment from "${file.name}".`);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "Failed to read YAML file.");
    }
  }

  function handleDownloadYaml() {
    if (typeof window === "undefined" || typeof document === "undefined") return;
    const blob = new Blob([yamlDraft], { type: "text/yaml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "environment.yaml";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    notify("Downloaded environment.yaml.");
  }

  return (
    <div
      aria-label="Working Environment Studio"
      className="flex min-h-0 flex-1 flex-col space-y-3.5 text-xs"
    >
      {!compact && (
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-semibold text-[#111317]">Working Environment</h3>
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-mono text-[9px] font-semibold text-emerald-700">
                Environment as Code · Live Operate Sync
              </span>
            </div>
            <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500">
              Choose a verified scene template or author{" "}
              <span className="font-mono text-slate-700">environment.yaml</span> directly. Every
              edit syncs live to the Operate 3D Stage and Python SDK (
              <span className="font-mono text-slate-700">cell.load_environment</span>).
            </p>
          </div>
          {onClose && (
            <button
              type="button"
              aria-label="Close working environment panel"
              onClick={onClose}
              className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>
      )}

      {/* Active Environment Live Blueprint Summary */}
      <div className="overflow-hidden rounded-2xl border border-[#e2e5e9] bg-white shadow-2xs">
        <div className="grid grid-cols-1 sm:grid-cols-12">
          <div className="sm:col-span-5">
            <EnvironmentTemplatePreview
              scene={yamlDirty && yamlValidation.ok ? yamlValidation.scene : scene}
              label="Active working environment blueprint"
              reachM={reachM}
              className="h-28 w-full sm:h-full"
            />
          </div>
          <div className="flex flex-col justify-between gap-2.5 p-3 sm:col-span-7">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="font-mono text-[9.5px] font-semibold tracking-wider text-slate-400 uppercase">
                  Active Scene Layout
                </p>
                <p className="mt-0.5 text-xs font-semibold text-[#111317]">
                  {lastAppliedId
                    ? (HIYELX_ENVIRONMENT_TEMPLATES.find((t) => t.id === lastAppliedId)?.name ??
                      "Custom YAML Scene")
                    : "Loaded environment.yaml"}
                </p>
              </div>
              {activeRobotName && (
                <div className="flex shrink-0 flex-col items-end gap-1">
                  <span className="rounded-md border border-blue-200 bg-blue-50 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-blue-700">
                    {activeRobotName}
                  </span>
                  {appliedTemplate && (
                    <span
                      className={`rounded-md border px-1.5 py-0.5 font-mono text-[8.5px] font-semibold ${
                        appliedMatchesActiveRobot
                          ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                          : "border-amber-200 bg-amber-50 text-amber-800"
                      }`}
                    >
                      {appliedMatchesActiveRobot ? "Exact Robot Match" : "Other Robot Scene"}
                    </span>
                  )}
                </div>
              )}
            </div>

            <div className="grid grid-cols-4 gap-1.5 font-mono text-[10px]">
              {[
                { label: "Zones", value: zones.length },
                { label: "Objects", value: scene.workpieces.length },
                { label: "Conveyors", value: scene.conveyors.length },
                { label: "Obstacles", value: scene.obstacles.length },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className="rounded-lg border border-[#eceef1] bg-[#fafafa] px-2 py-1 text-center"
                >
                  <span className="block text-[11px] font-bold text-[#111317]">{stat.value}</span>
                  <span className="text-[8.5px] text-slate-500 uppercase">{stat.label}</span>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[9.5px] text-slate-500">
              <div className="flex flex-wrap items-center gap-2 font-mono">
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-xs bg-blue-500/70" />
                  Pick
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-xs bg-emerald-500/70" />
                  Place
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-xs bg-cyan-500/70" />
                  Waypoint
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-xs bg-rose-500/70" />
                  Obstacle
                </span>
              </div>
              <button
                type="button"
                onClick={handleDownloadYaml}
                className="inline-flex items-center gap-1 rounded-md border border-[#e2e5e9] bg-white px-2 py-0.5 font-mono text-[9.5px] font-semibold text-slate-600 transition hover:border-[#111317] hover:text-[#111317]"
              >
                <Download className="h-2.5 w-2.5" aria-hidden="true" />
                Export YAML
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* 2 Authoring Mode Tabs: Templates | Code (YAML v2) — NO manual object/component addition */}
      <div
        role="tablist"
        aria-label="Working environment authoring modes"
        className="grid grid-cols-2 gap-1 rounded-xl border border-[#e2e5e9] bg-[#f4f5f6] p-1"
      >
        {(
          [
            { id: "templates" as const, label: "Templates", icon: LayoutGrid },
            { id: "write_code" as const, label: "Code · YAML v2", icon: Code2 },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = mode === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setMode(tab.id)}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition ${
                active
                  ? "bg-white text-[#111317] shadow-2xs"
                  : "text-slate-500 hover:text-[#111317]"
              }`}
            >
              <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              {tab.label}
              {tab.id === "templates" && (
                <span className="rounded bg-slate-100 px-1.5 py-0.2 font-mono text-[9.5px] text-slate-500">
                  {HIYELX_ENVIRONMENT_TEMPLATES.length}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* =====================================================================
          MODE 1: VISUAL ENVIRONMENT TEMPLATES (10 Scenes for All 5 Robots)
          ===================================================================== */}
      {mode === "templates" && (
        <div className="space-y-3">
          {/* Robot Platform Filter Pills */}
          <div
            role="group"
            aria-label="Filter environment templates by robot"
            className="flex flex-wrap items-center gap-1"
          >
            {(
              [
                { id: "all" as const, label: `All (${HIYELX_ENVIRONMENT_TEMPLATES.length})` },
                { id: "favorites" as const, label: `★ Fav (${favoriteSet.size})` },
                ...FLAGSHIP_ROBOT_FILTERS.map((name) => ({ id: name, label: name })),
              ] as const
            ).map((pill) => {
              const active = robotFilter === pill.id;
              return (
                <button
                  key={pill.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setRobotFilter(pill.id)}
                  className={`rounded-full border px-2.5 py-0.5 text-[10px] font-semibold transition ${
                    active
                      ? "border-[#111317] bg-[#111317] text-white"
                      : "border-[#e2e5e9] bg-white text-slate-600 hover:border-slate-400 hover:text-[#111317]"
                  }`}
                >
                  {pill.label}
                </button>
              );
            })}
          </div>

          {filteredTemplates.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-center">
              <p className="text-xs font-semibold text-slate-800">No favorite templates yet</p>
              <p className="mt-1 text-[11px] text-slate-500">
                Star any scene template to pin it here for quick access.
              </p>
            </div>
          ) : (() => {
            const renderTemplateCard = (tpl: EnvironmentTemplateSpec) => {
              const tplScene = previewScenesById.get(tpl.id) ?? tpl.buildScene();
              const tplZones = getSceneZones(tplScene);
              const isFav = favoriteSet.has(tpl.id);
              const isRecommended = Boolean(
                activeRobotName && tpl.recommendedRobots?.includes(activeRobotName),
              );
              const isApplied = lastAppliedId === tpl.id;
              const difficulty = tpl.difficulty ?? "Standard";

              return (
                <article
                  key={tpl.id}
                  className={`flex flex-col overflow-hidden rounded-2xl border bg-white transition ${
                    isApplied
                      ? "border-blue-500 ring-2 ring-blue-500/15"
                      : isRecommended
                        ? "border-blue-200/90 hover:border-blue-400 hover:shadow-xs"
                        : "border-[#e2e5e9] hover:border-slate-300 hover:shadow-xs"
                  }`}
                >
                  {/* Bespoke CAD Blueprint Visual */}
                  <div className="relative">
                    <EnvironmentTemplatePreview
                      scene={tplScene}
                      label={`${tpl.name} blueprint illustration`}
                      className="h-32 w-full"
                    />
                    <div className="absolute top-2 right-2 flex items-center gap-1">
                      {isRecommended && (
                        <span className="rounded-full bg-blue-600/95 px-2 py-0.5 font-mono text-[8.5px] font-semibold text-white shadow-2xs">
                          Recommended
                        </span>
                      )}
                      <span
                        className={`rounded-full border px-1.5 py-0.5 font-mono text-[8.5px] font-semibold ${DIFFICULTY_STYLES[difficulty]}`}
                      >
                        {difficulty}
                      </span>
                    </div>
                    {onToggleFavoriteTemplate && (
                      <button
                        type="button"
                        aria-label={`Toggle favorite environment template ${tpl.id}`}
                        aria-pressed={isFav}
                        onClick={() => onToggleFavoriteTemplate(tpl.id)}
                        className={`absolute bottom-2 left-2 rounded-lg border p-1 backdrop-blur-xs transition-colors duration-150 ${
                          isFav
                            ? "border-amber-300 bg-amber-50/95 text-amber-500"
                            : "border-[#dce1e8] bg-white/90 text-slate-500 hover:text-amber-500"
                        }`}
                      >
                        <Star
                          className={`h-3 w-3 ${isFav ? "fill-amber-400" : ""}`}
                          aria-hidden="true"
                        />
                      </button>
                    )}
                  </div>

                  {/* Template Details */}
                  <div className="flex flex-1 flex-col justify-between gap-2.5 p-3">
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <h4 className="text-xs font-semibold text-[#111317]">{tpl.name}</h4>
                        <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[8.5px] font-semibold text-slate-600">
                          @hiyelx
                        </span>
                      </div>
                      <p className="mt-1 text-[10.5px] leading-relaxed text-slate-500">
                        {tpl.summary}
                      </p>
                    </div>

                    <div className="space-y-2">
                      {/* Robot Compatibility Pills */}
                      {tpl.recommendedRobots && tpl.recommendedRobots.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                          {tpl.recommendedRobots.slice(0, 3).map((robot) => (
                            <span
                              key={robot}
                              className={`rounded border px-1.5 py-0.2 font-mono text-[8.5px] font-medium ${
                                robot === activeRobotName
                                  ? "border-blue-200 bg-blue-50 text-blue-700"
                                  : "border-[#eceef1] bg-[#fafafa] text-slate-600"
                              }`}
                            >
                              {robot}
                            </span>
                          ))}
                          {tpl.recommendedRobots.length > 3 && (
                            <span className="rounded border border-[#eceef1] bg-[#fafafa] px-1.5 py-0.2 font-mono text-[8.5px] text-slate-500">
                              +{tpl.recommendedRobots.length - 3} robots
                            </span>
                          )}
                        </div>
                      )}

                      <div className="flex items-center justify-between gap-2 border-t border-[#eceef1] pt-2">
                        <span className="font-mono text-[9.5px] text-slate-500">
                          {tplZones.length}z · {tplScene.workpieces.length}obj ·{" "}
                          {tplScene.conveyors.length}conv · {tplScene.obstacles.length}obs
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            aria-label={`Edit ${tpl.name} in YAML`}
                            onClick={() => handleEditTemplateInCode(tpl)}
                            className={studioButtonClass("secondary", "xs")}
                          >
                            <Code2 className="h-3 w-3" aria-hidden="true" />
                            Code
                          </button>
                          <button
                            type="button"
                            aria-label={`Apply environment template ${tpl.name}`}
                            onClick={() => handleApplyTemplate(tpl)}
                            className={studioButtonClass("primary", "xs", "font-semibold")}
                          >
                            {isApplied ? (
                              <Check className="h-3 w-3" aria-hidden="true" />
                            ) : (
                              <Sparkles className="h-3 w-3" aria-hidden="true" />
                            )}
                            {isApplied ? "Applied" : "Apply"}
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                </article>
              );
            };

            if (shouldGroupByRobot && activeRobotName) {
              return (
                <div className="space-y-4">
                  <div aria-label={`Matched environments for ${activeRobotName}`} className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-semibold tracking-wider text-blue-700 uppercase">
                        <Sparkles className="h-3 w-3" aria-hidden="true" />
                        Matched for {activeRobotName}
                      </span>
                      <span className="rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 font-mono text-[9px] font-semibold text-blue-700">
                        {matchedTemplates.length} calibrated
                      </span>
                    </div>
                    <div className={`grid grid-cols-1 gap-3 ${compact ? "" : "sm:grid-cols-2"}`}>
                      {matchedTemplates.map(renderTemplateCard)}
                    </div>
                  </div>

                  <div aria-label="Other working environments" className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#e2e5e9] pt-3">
                      <span className="font-mono text-[10px] font-semibold tracking-wider text-slate-500 uppercase">
                        All Other Environments ({otherTemplates.length})
                      </span>
                      <span className="font-mono text-[9px] text-slate-400">
                        Built for other platforms · editable via YAML v2
                      </span>
                    </div>
                    <div className={`grid grid-cols-1 gap-3 ${compact ? "" : "sm:grid-cols-2"}`}>
                      {otherTemplates.map(renderTemplateCard)}
                    </div>
                  </div>
                </div>
              );
            }

            return (
              <div className={`grid grid-cols-1 gap-3 ${compact ? "" : "sm:grid-cols-2"}`}>
                {filteredTemplates.map(renderTemplateCard)}
              </div>
            );
          })()}

          {/* Open Code authoring note */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-slate-300 bg-[#fafafa] px-3 py-2 text-[10.5px] text-slate-600">
            <span className="inline-flex items-center gap-1.5">
              <FileCode2 className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
              Need a custom cell? Author, upload, or share{" "}
              <span className="font-mono font-semibold text-slate-800">environment.yaml</span> with
              live Operate sync &amp; built-in Schema Docs.
            </span>
            <button
              type="button"
              onClick={() => setMode("write_code")}
              className="font-semibold text-blue-600 hover:underline"
            >
              Open Code Editor →
            </button>
          </div>
        </div>
      )}

      {/* =====================================================================
          MODE 2: LIVE SPLIT CODE & SIMULATION PREVIEW (environment.yaml v2)
          ===================================================================== */}
      {mode === "write_code" && (
        <div className="space-y-3">
          {/* File Upload & Quick Actions Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#e2e5e9] bg-[#fafafa] px-3 py-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <input
                ref={fileInputRef}
                type="file"
                accept=".yaml,.yml,text/yaml,application/x-yaml"
                aria-label="Upload environment YAML file"
                onChange={(e) => {
                  void handleYamlFileSelected(e);
                }}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className={studioButtonClass("secondary", "xs")}
              >
                <Upload className="h-3 w-3" aria-hidden="true" />
                Upload environment.yaml
              </button>
              <button
                type="button"
                onClick={handleDownloadYaml}
                className={studioButtonClass("secondary", "xs")}
              >
                <Download className="h-3 w-3" aria-hidden="true" />
                Download
              </button>
              <button
                type="button"
                aria-expanded={schemaDocsOpen}
                onClick={() => setSchemaDocsOpen((v) => !v)}
                className={studioButtonClass(schemaDocsOpen ? "primary" : "secondary", "xs")}
              >
                <BookOpen className="h-3 w-3" aria-hidden="true" />
                Schema Docs
              </button>
            </div>
            <label className="inline-flex cursor-pointer items-center gap-1.5 font-mono text-[10px] text-slate-600">
              <input
                type="checkbox"
                checked={autoSync}
                onChange={(event) => {
                  const checked = event.target.checked;
                  setAutoSync(checked);
                  if (checked && yamlValidation.ok && yamlDirty) {
                    handleApplyEnvironmentCode();
                  }
                }}
                className="h-3.5 w-3.5 rounded border-slate-300 text-[#111317]"
              />
              Auto-sync to Operate (3D)
            </label>
          </div>

          {/* Built-in Offline Interactive Schema Reference Drawer */}
          {schemaDocsOpen && (
            <div
              aria-label="Working environment schema documentation"
              className="space-y-2.5 rounded-xl border border-blue-200/80 bg-blue-50/40 p-3.5 text-[11px]"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <BookOpen className="h-3.5 w-3.5 text-[#2563eb]" aria-hidden="true" />
                  <span className="font-mono text-[10px] font-semibold tracking-wider text-[#111317] uppercase">
                    environment.yaml v2 Schema Reference (Z-Up SI Meters)
                  </span>
                </div>
                <button
                  type="button"
                  aria-label="Close schema documentation"
                  onClick={() => setSchemaDocsOpen(false)}
                  className="rounded p-0.5 text-slate-400 hover:bg-white hover:text-slate-700"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
              <div className="grid grid-cols-1 gap-2 font-mono text-[9.5px] sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-lg border border-[#e2e5e9] bg-white p-2">
                  <p className="font-semibold text-[#111317]">workpieces[]</p>
                  <p className="mt-0.5 text-slate-500">
                    id, name, shape (cube|box|cylinder|sphere), position_m: [x,y,z], size_m,
                    size_xyz_m, mass_kg, color
                  </p>
                </div>
                <div className="rounded-lg border border-[#e2e5e9] bg-white p-2">
                  <p className="font-semibold text-[#111317]">obstacles[]</p>
                  <p className="mt-0.5 text-slate-500">
                    id, label, shape (box|cube|cylinder|sphere), position_m: [x,y,z], size_m,
                    size_xyz_m, yaw_deg, color
                  </p>
                </div>
                <div className="rounded-lg border border-[#e2e5e9] bg-white p-2">
                  <p className="font-semibold text-[#111317]">zones[]</p>
                  <p className="mt-0.5 text-slate-500">
                    id, name, kind (pick|place|keep_out|waypoint|inspect), shape (rect|circle),
                    position_m: [x,y,z], size_xyz_m
                  </p>
                </div>
                <div className="rounded-lg border border-[#e2e5e9] bg-white p-2">
                  <p className="font-semibold text-[#111317]">conveyors[]</p>
                  <p className="mt-0.5 text-slate-500">
                    id, name, position_m: [x,y,z], length_m, width_m, height_m, yaw_deg,
                    speed_mps, running
                  </p>
                </div>
              </div>
              <p className="font-mono text-[9.5px] text-slate-600">
                Python SDK parity:{" "}
                <code className="rounded bg-white px-1.5 py-0.5 text-[#111317]">
                  await cell.load_environment(&quot;environment.yaml&quot;)
                </code>{" "}
                loads workpieces and obstacle guards identically in IDE &amp; Operate.
              </p>
            </div>
          )}

          {uploadError && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] font-medium text-rose-800"
            >
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-600" aria-hidden="true" />
              {uploadError}
            </div>
          )}

          <div className={`grid grid-cols-1 gap-3 ${compact ? "" : "lg:grid-cols-12"}`}>
            {/* Syntax-Highlighted Light YAML Editor */}
            <div
              className={`${studioCardClass(false, "flex flex-col overflow-hidden")} ${compact ? "" : "lg:col-span-7"}`}
            >
              <div className="flex items-center justify-between border-b border-[#eceef1] bg-[#fafafa] px-3 py-2">
                <span className="font-mono text-[10.5px] font-semibold text-[#111317]">
                  environment/environment.yaml
                </span>
                <div className="flex items-center gap-1.5">
                  {yamlValidation.ok ? (
                    <span className="rounded-md border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 font-mono text-[9.5px] font-medium text-emerald-700">
                      {yamlDirty ? "Unsaved" : "Valid YAML"}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-1.5 py-0.5 font-mono text-[9.5px] font-medium text-rose-700">
                      <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                      Invalid
                    </span>
                  )}
                  <button
                    type="button"
                    title="Reset YAML"
                    onClick={() => {
                      setYamlDraft(canonicalYaml);
                      setYamlDirty(false);
                      setUploadError(null);
                    }}
                    className={studioButtonClass("ghost", "xs", "p-1")}
                  >
                    <RotateCcw className="h-3 w-3" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    title="Copy YAML"
                    onClick={() => {
                      void navigator.clipboard?.writeText(yamlDraft);
                      setCopied(true);
                      setTimeout(() => setCopied(false), 1200);
                    }}
                    className={studioButtonClass("ghost", "xs", "p-1")}
                  >
                    {copied ? (
                      <Check className="h-3 w-3 text-emerald-600" aria-hidden="true" />
                    ) : (
                      <Copy className="h-3 w-3" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>

              <div className="h-72 overflow-hidden">
                <YamlCodeEditor
                  ariaLabel="Working environment YAML editor"
                  language="yaml"
                  theme="light"
                  value={yamlDraft}
                  onChange={handleYamlDraftChange}
                  onSave={handleApplyEnvironmentCode}
                />
              </div>

              {!yamlValidation.ok && (
                <div
                  role="alert"
                  className="border-t border-rose-200 bg-rose-50 px-3 py-1.5 font-mono text-[10px] text-rose-700"
                >
                  {yamlValidation.error}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#eceef1] bg-[#fafafa] px-3 py-2">
                <span className="font-mono text-[9.5px] text-slate-400">
                  schema_version: &quot;2&quot; · Z-up meters · Cmd/Ctrl+S
                </span>
                <button
                  type="button"
                  disabled={!yamlDirty || !yamlValidation.ok}
                  onClick={handleApplyEnvironmentCode}
                  className={studioButtonClass("primary", "xs", "font-semibold")}
                >
                  Apply environment.yaml
                </button>
              </div>
            </div>

            {/* Real-Time Simulation Blueprint Preview */}
            <div
              className={`${studioCardClass(false, "flex flex-col overflow-hidden")} ${compact ? "" : "lg:col-span-5"}`}
            >
              <div className="flex items-center justify-between border-b border-[#eceef1] bg-[#fafafa] px-3 py-2">
                <span className="font-mono text-[10px] font-semibold tracking-wider text-slate-600 uppercase">
                  Live Scene Preview
                </span>
                <span className="font-mono text-[9.5px] text-slate-400">
                  {yamlValidation.ok ? "Synced to editor" : "Last valid"}
                </span>
              </div>
              <EnvironmentTemplatePreview
                scene={livePreviewScene}
                label="Live environment YAML preview"
                reachM={reachM}
                className="h-44 w-full"
              />
              <div className="grid grid-cols-4 gap-1 border-t border-[#eceef1] bg-[#fafafa] px-2.5 py-2 text-center font-mono text-[9.5px]">
                <div>
                  <span className="block font-semibold text-[#111317]">{livePreviewZones.length}</span>
                  <span className="text-[8px] text-slate-400 uppercase">Zones</span>
                </div>
                <div>
                  <span className="block font-semibold text-[#111317]">
                    {livePreviewScene.workpieces.length}
                  </span>
                  <span className="text-[8px] text-slate-400 uppercase">Objects</span>
                </div>
                <div>
                  <span className="block font-semibold text-[#111317]">
                    {livePreviewScene.conveyors.length}
                  </span>
                  <span className="text-[8px] text-slate-400 uppercase">Conv.</span>
                </div>
                <div>
                  <span className="block font-semibold text-[#111317]">
                    {livePreviewScene.obstacles.length}
                  </span>
                  <span className="text-[8px] text-slate-400 uppercase">Obst.</span>
                </div>
              </div>
              <div className="flex flex-1 flex-col justify-between gap-2 border-t border-[#eceef1] p-2.5">
                <div>
                  <p className="font-mono text-[9px] font-semibold tracking-wider text-slate-400 uppercase">
                    Insert or Copy YAML Snippets (position_m)
                  </p>
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {(
                      [
                        {
                          key: "zone",
                          section: "zones" as const,
                          label: "Zone",
                          code: `- id: zone_pick_2\n  name: Pick Bay 2\n  kind: pick\n  shape: rect\n  position_m: [0.32, 0.18, 0.01]\n  size_xyz_m: [0.16, 0.16, 0.016]\n  yaw_deg: 0\n  color: "#2563eb"\n  color_name: blue`,
                        },
                        {
                          key: "workpiece",
                          section: "workpieces" as const,
                          label: "Workpiece",
                          code: `- id: part_blue_1\n  name: Blue Block\n  shape: box\n  position_m: [0.32, 0.18, 0.03]\n  size_m: 0.045\n  mass_kg: 0.2\n  color: "#2563eb"`,
                        },
                        {
                          key: "obstacle",
                          section: "obstacles" as const,
                          label: "Obstacle",
                          code: `- id: guard_post\n  label: Guard Post\n  shape: box\n  position_m: [0.18, -0.24, 0.08]\n  size_m: 0.08\n  size_xyz_m: [0.08, 0.08, 0.16]\n  yaw_deg: 0\n  color: "#e11d48"`,
                        },
                        {
                          key: "conveyor",
                          section: "conveyors" as const,
                          label: "Conveyor",
                          code: `- id: conv_infeed_2\n  name: Auxiliary Belt\n  position_m: [0.34, 0.0, 0.12]\n  length_m: 0.65\n  width_m: 0.16\n  height_m: 0.12\n  yaw_deg: 90\n  running: false\n  speed_mps: 0.08`,
                        },
                      ] as const
                    ).map((item) => (
                      <div key={item.key} className="inline-flex items-center">
                        <button
                          type="button"
                          aria-label={`Insert ${item.label} YAML snippet`}
                          onClick={() => handleInsertSnippetIntoYaml(item.section, item.code)}
                          className={studioButtonClass("secondary", "xs", "rounded-r-none border-r-0")}
                        >
                          <Plus className="h-2.5 w-2.5 text-[#2563eb]" aria-hidden="true" />
                          {item.label}
                        </button>
                        <button
                          type="button"
                          aria-label={`Copy ${item.label} YAML snippet`}
                          title={`Copy ${item.label} snippet`}
                          onClick={() => handleCopyExampleSnippet(item.key, item.code)}
                          className={studioButtonClass("secondary", "xs", "rounded-l-none px-1.5")}
                        >
                          {copiedSnippet === item.key ? (
                            <Check className="h-2.5 w-2.5 text-emerald-600" aria-hidden="true" />
                          ) : (
                            <Copy className="h-2.5 w-2.5 text-slate-400" aria-hidden="true" />
                          )}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
                {onOpenOperate && (
                  <button
                    type="button"
                    onClick={() => {
                      if (yamlDirty && yamlValidation.ok) handleApplyEnvironmentCode();
                      onOpenOperate();
                    }}
                    className={studioButtonClass("secondary", "xs", "w-full justify-center")}
                  >
                    {yamlDirty && yamlValidation.ok
                      ? "Apply & Open in Operate"
                      : "Inspect in Operate (3D)"}
                    <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
