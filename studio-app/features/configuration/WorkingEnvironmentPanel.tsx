import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  Code2,
  Copy,
  Download,
  FileCode2,
  LayoutGrid,
  RotateCcw,
  Sparkles,
  Star,
  Upload,
  X,
} from "lucide-react";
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
  readonly onStatusMessage?: (msg: string) => void;
}) {
  const [mode, setMode] = useState<EnvironmentAuthoringMode>("templates");
  const [robotFilter, setRobotFilter] = useState<RobotFilter>("all");
  const [yamlDraft, setYamlDraft] = useState<string>(() => serializeEnvironmentYaml(scene));
  const [yamlDirty, setYamlDirty] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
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
  const yamlLineCount = useMemo(() => Math.max(12, yamlDraft.split("\n").length), [yamlDraft]);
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
              <span className="rounded-full border border-[#e2e5e9] bg-[#fafafa] px-2 py-0.5 font-mono text-[9.5px] font-semibold text-slate-600">
                Templates &amp; YAML v2 Only
              </span>
            </div>
            <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500">
              Choose a verified scene template calibrated for your HIYELX robot or upload/edit{" "}
              <span className="font-mono text-slate-700">environment.yaml</span> directly. Synced
              live with the 3D Stage &amp; Python SDK.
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
                <span className="shrink-0 rounded-md border border-blue-200 bg-blue-50 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-blue-700">
                  {activeRobotName}
                </span>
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
          ) : (
            <div className={`grid grid-cols-1 gap-3 ${compact ? "" : "sm:grid-cols-2"}`}>
              {filteredTemplates.map((tpl) => {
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
                          className={`absolute bottom-2 left-2 rounded-lg border p-1 backdrop-blur-xs transition ${
                            isFav
                              ? "border-amber-300 bg-amber-50/95 text-amber-500"
                              : "border-slate-700 bg-slate-900/75 text-slate-300 hover:text-amber-400"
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
                          <button
                            type="button"
                            aria-label={`Apply environment template ${tpl.name}`}
                            onClick={() => handleApplyTemplate(tpl)}
                            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[10.5px] font-semibold transition ${
                              isApplied
                                ? "bg-blue-600 text-white"
                                : "bg-[#111317] text-white hover:bg-blue-600"
                            }`}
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
                  </article>
                );
              })}
            </div>
          )}

          {/* Subtle CTA for custom YAML upload */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-slate-300 bg-[#fafafa] px-3 py-2 text-[10.5px] text-slate-600">
            <span className="inline-flex items-center gap-1.5">
              <FileCode2 className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
              Need a custom cell layout? Upload or write{" "}
              <span className="font-mono font-semibold text-slate-800">environment.yaml</span>.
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
          MODE 2: CODE & FILE UPLOAD (environment/environment.yaml v2)
          ===================================================================== */}
      {mode === "write_code" && (
        <div className="space-y-2.5">
          {/* File Upload & Quick Actions Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#e2e5e9] bg-[#fafafa] px-3 py-2">
            <div className="flex items-center gap-2">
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
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#111317] px-3 py-1.5 text-[11px] font-semibold text-white transition hover:bg-slate-800"
              >
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                Upload environment.yaml
              </button>
              <button
                type="button"
                onClick={handleDownloadYaml}
                className="inline-flex items-center gap-1 rounded-lg border border-[#d6dae0] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 transition hover:border-[#111317]"
              >
                <Download className="h-3 w-3" aria-hidden="true" />
                Download
              </button>
            </div>
            <span className="font-mono text-[9.5px] text-slate-500">
              schema_version: &quot;2&quot; · Z-up meters
            </span>
          </div>

          {uploadError && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] font-medium text-rose-800"
            >
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-600" aria-hidden="true" />
              {uploadError}
            </div>
          )}

          {/* Dark Code Editor */}
          <div className="flex flex-col overflow-hidden rounded-2xl border border-slate-800 bg-[#0d1117] shadow-sm">
            <div className="flex items-center justify-between border-b border-slate-800 bg-[#161b22] px-3 py-2">
              <div className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-emerald-400" />
                <span className="font-mono text-[10.5px] font-semibold text-slate-200">
                  environment/environment.yaml (v2)
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                {yamlValidation.ok ? (
                  <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-emerald-300">
                    {yamlDirty ? "Unsaved" : "Valid YAML"}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded bg-rose-500/20 px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-rose-300">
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
                  className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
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
                  className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
                >
                  {copied ? (
                    <Check className="h-3 w-3 text-emerald-400" aria-hidden="true" />
                  ) : (
                    <Copy className="h-3 w-3" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            <div className="flex min-h-[260px]">
              <div
                aria-hidden="true"
                className="w-9 shrink-0 select-none border-r border-slate-800/80 py-2.5 pr-2 text-right font-mono text-[10.5px] leading-5 text-slate-600"
              >
                {Array.from({ length: yamlLineCount }, (_, idx) => (
                  <div key={idx + 1}>{idx + 1}</div>
                ))}
              </div>
              <textarea
                aria-label="Working environment YAML editor"
                rows={Math.max(14, Math.min(26, yamlLineCount))}
                value={yamlDraft}
                onChange={(e) => {
                  setYamlDraft(e.target.value);
                  setYamlDirty(true);
                }}
                spellCheck={false}
                className="w-full resize-y bg-[#0d1117] p-2.5 font-mono text-[11.5px] leading-5 text-emerald-300 outline-none"
              />
            </div>

            {!yamlValidation.ok && (
              <div className="border-t border-rose-900/60 bg-rose-950/60 px-3 py-1.5 font-mono text-[10px] text-rose-300">
                {yamlValidation.error}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 border-t border-slate-800 bg-[#161b22] px-3 py-2">
              <button
                type="button"
                disabled={!yamlDirty || !yamlValidation.ok}
                onClick={handleApplyEnvironmentCode}
                className="rounded-lg bg-blue-600 px-3 py-1 text-[11px] font-semibold text-white transition hover:bg-blue-700 disabled:bg-slate-700 disabled:text-slate-400"
              >
                Apply environment.yaml
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
