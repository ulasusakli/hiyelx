import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  BadgeCheck,
  Box,
  Check,
  Circle,
  Code2,
  Copy,
  Cylinder,
  Globe2,
  Layers,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Sparkles,
  Star,
  Trash2,
  Wand2,
  X,
} from "lucide-react";
import {
  ENVIRONMENT_ASSISTED_RECIPES,
  HIYELX_ENVIRONMENT_TEMPLATES,
  findEnvironmentTemplate,
  parseEnvironmentYaml,
  serializeEnvironmentYaml,
  type ConveyorBeltSpec,
  type DynamicWorkpiece,
  type EnvironmentSourceTier,
  type EnvironmentTemplateSpec,
  type SharedSimulationScene,
  type WorkpieceShape,
} from "../simulation/sceneTypes.ts";

export type EnvironmentAuthoringMode = "add_component" | "assisted_setup" | "write_code";
type EnvTemplateFilter = "all" | "favorites" | EnvironmentSourceTier;

const PART_COLORS = ["#2563eb", "#d97706", "#059669", "#7c3aed", "#e11d48"] as const;

function tierBadge(tier: EnvironmentSourceTier): {
  readonly label: string;
  readonly className: string;
} {
  if (tier === "hiyelx_official") {
    return { label: "HIYELX Official", className: "border-blue-200 bg-blue-50 text-blue-700" };
  }
  if (tier === "simulation") {
    return { label: "Simulation", className: "border-emerald-200 bg-emerald-50 text-emerald-700" };
  }
  return { label: "Community", className: "border-violet-200 bg-violet-50 text-violet-700" };
}

export function WorkingEnvironmentPanel({
  scene,
  onChangeScene,
  favoriteTemplateIds = [],
  onToggleFavoriteTemplate,
  reachM = 0.56,
  compact = false,
  onClose,
  onStatusMessage,
}: {
  readonly scene: SharedSimulationScene;
  readonly onChangeScene: (next: SharedSimulationScene) => void;
  readonly favoriteTemplateIds?: readonly string[];
  readonly onToggleFavoriteTemplate?: (templateId: string) => void;
  readonly reachM?: number;
  readonly compact?: boolean;
  readonly onClose?: () => void;
  readonly onStatusMessage?: (msg: string) => void;
}) {
  const [mode, setMode] = useState<EnvironmentAuthoringMode>("add_component");
  const [tplFilter, setTplFilter] = useState<EnvTemplateFilter>("all");
  const [yamlDraft, setYamlDraft] = useState<string>(() => serializeEnvironmentYaml(scene));
  const [yamlDirty, setYamlDirty] = useState(false);
  const [copied, setCopied] = useState(false);

  const canonicalYaml = useMemo(() => serializeEnvironmentYaml(scene), [scene]);
  useEffect(() => {
    if (!yamlDirty) {
      setYamlDraft(canonicalYaml);
    }
  }, [canonicalYaml, yamlDirty]);

  const yamlValidation = useMemo(() => parseEnvironmentYaml(yamlDraft), [yamlDraft]);
  const yamlLineCount = useMemo(() => Math.max(10, yamlDraft.split("\n").length), [yamlDraft]);

  const favoriteSet = useMemo(() => new Set(favoriteTemplateIds), [favoriteTemplateIds]);

  const filteredTemplates = useMemo(() => {
    return HIYELX_ENVIRONMENT_TEMPLATES.filter((tpl) => {
      if (tplFilter === "all") return true;
      if (tplFilter === "favorites") return favoriteSet.has(tpl.id);
      return tpl.sourceTier === tplFilter;
    });
  }, [favoriteSet, tplFilter]);

  function notify(msg: string) {
    onStatusMessage?.(msg);
  }

  function handleApplyTemplate(tpl: EnvironmentTemplateSpec) {
    const next = tpl.buildScene(reachM);
    onChangeScene(next);
    setYamlDirty(false);
    notify(`Applied Working Environment template "${tpl.name}" (${tpl.id}).`);
  }

  function handleAddConveyor() {
    const idx = scene.conveyors.length + 1;
    const conv: ConveyorBeltSpec = {
      id: `conv-${Date.now().toString(36)}-${idx}`,
      name: `Conveyor Belt #${idx}`,
      position: [Number((idx % 2 === 1 ? 0.28 : -0.28).toFixed(2)), 0.0, 0.14],
      lengthM: 0.78,
      widthM: 0.15,
      heightM: 0.14,
      yawDeg: 90,
      running: true,
      speedMps: 0.09,
      accelMps2: 0.0,
      maxSpeedMps: 0.45,
      loopRespawn: true,
    };
    onChangeScene({ ...scene, conveyors: [...scene.conveyors, conv] });
    notify(`Added conveyor "${conv.name}" to Working Environment.`);
  }

  function handleUpdateConveyor(id: string, patch: Partial<ConveyorBeltSpec>) {
    onChangeScene({
      ...scene,
      conveyors: scene.conveyors.map((c) => (c.id === id ? { ...c, ...patch } : c)),
    });
  }

  function handleRemoveConveyor(id: string) {
    onChangeScene({
      ...scene,
      conveyors: scene.conveyors.filter((c) => c.id !== id),
      workpieces: scene.workpieces.map((w) => (w.conveyorId === id ? { ...w, conveyorId: null } : w)),
    });
  }

  function handleAddWorkpiece(shape: WorkpieceShape) {
    const idx = scene.workpieces.length + 1;
    const defaultConv = scene.conveyors[0] ?? null;
    const names: Record<WorkpieceShape, string> = {
      box: "Product Crate",
      cylinder: "Alloy Cylinder",
      sphere: "Test Sphere",
    };
    const nextItem: DynamicWorkpiece = {
      id: `prod-${Date.now().toString(36)}-${idx}`,
      name: `${names[shape]} #${idx}`,
      shape,
      position: [defaultConv ? defaultConv.position[0] : 0.22, -0.1 + (idx % 3) * 0.1, 0.16],
      velocity: defaultConv ? [0, 0, 0] : [0.03, 0, 0],
      acceleration: [0, 0, 0],
      sizeM: 0.044,
      massKg: 0.25,
      color: PART_COLORS[idx % PART_COLORS.length]!,
      conveyorId: defaultConv ? defaultConv.id : null,
      beltOffsetM: Number((-0.24 + ((idx * 0.12) % 0.44)).toFixed(2)),
    };
    onChangeScene({ ...scene, workpieces: [...scene.workpieces, nextItem] });
    notify(`Added ${names[shape]} "${nextItem.name}" to Working Environment.`);
  }

  function handleUpdateWorkpiece(id: string, patch: Partial<DynamicWorkpiece>) {
    onChangeScene({
      ...scene,
      workpieces: scene.workpieces.map((w) => (w.id === id ? { ...w, ...patch } : w)),
    });
  }

  function handleRemoveWorkpiece(id: string) {
    onChangeScene({
      ...scene,
      workpieces: scene.workpieces.filter((w) => w.id !== id),
    });
  }

  function handleAddObstacle() {
    const idx = scene.obstacles.length + 1;
    onChangeScene({
      ...scene,
      obstacles: [
        ...scene.obstacles,
        {
          id: `obs-${Date.now().toString(36)}-${idx}`,
          label: `Cell Obstacle #${idx}`,
          x: Number((-0.16 + (idx % 3) * 0.14).toFixed(2)),
          y: Number((0.14 - (idx % 2) * 0.24).toFixed(2)),
          z: 0.18,
          sizeM: 0.09,
        },
      ],
    });
  }

  function handleApplyEnvironmentCode() {
    if (!yamlValidation.ok) return;
    onChangeScene(yamlValidation.scene);
    setYamlDirty(false);
    notify("Updated Working Environment from environment/environment.yaml.");
  }

  return (
    <div
      aria-label="Working Environment Studio"
      className="flex min-h-0 flex-1 flex-col space-y-3.5 text-xs"
    >
      {/* Header (Shown in Builder Drawer; Motion tab renders inline without close button) */}
      {!compact && (
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-semibold text-slate-950">Working Environment</h3>
              <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-mono text-[9.5px] font-semibold text-emerald-700">
                HIYELX Robotics Twin
              </span>
            </div>
            <p className="mt-0.5 text-[11px] text-slate-500">
              Configure the external cell around your robot (conveyors, products, obstacles, drop
              zone) via Add Component, Assisted Setup, or Write Code. Synced live to Motion &amp;
              Simulate.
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

      {/* 3 Authoring Mode Tabs: Add Component | Assisted Setup | Write Code */}
      <div
        role="tablist"
        aria-label="Working environment authoring modes"
        className="grid grid-cols-3 gap-1 rounded-xl border border-slate-200/80 bg-slate-100/80 p-1"
      >
        {(
          [
            { id: "add_component" as const, label: "Add Component", icon: Plus },
            { id: "assisted_setup" as const, label: "Assisted Setup", icon: Wand2 },
            { id: "write_code" as const, label: "Write Code", icon: Code2 },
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
              className={`inline-flex items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-semibold transition ${
                active
                  ? "bg-white text-slate-950 shadow-2xs"
                  : "text-slate-500 hover:text-slate-900"
              }`}
            >
              <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* =====================================================================
          MODE 1: ADD COMPONENT (Templates + Conveyors + Products + Obstacles)
          ===================================================================== */}
      {mode === "add_component" && (
        <div className="space-y-4">
          {/* 1A. Environment Templates & Favorites */}
          <div className="space-y-2 rounded-2xl border border-slate-200 bg-slate-50/70 p-3">
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <span className="font-mono text-[10px] font-semibold tracking-wider text-slate-600 uppercase">
                Environment Templates ({HIYELX_ENVIRONMENT_TEMPLATES.length})
              </span>
              <div className="flex flex-wrap items-center gap-1">
                {(
                  [
                    { id: "all" as const, label: "All", icon: Layers },
                    { id: "favorites" as const, label: "★ Fav", icon: Star },
                    { id: "hiyelx_official" as const, label: "Official", icon: BadgeCheck },
                    { id: "community" as const, label: "Community", icon: Globe2 },
                  ] as const
                ).map((pill) => {
                  const active = tplFilter === pill.id;
                  return (
                    <button
                      key={pill.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setTplFilter(pill.id)}
                      className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold transition ${
                        active
                          ? "border-slate-950 bg-slate-950 text-white"
                          : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"
                      }`}
                    >
                      {pill.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {filteredTemplates.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-300 bg-white p-3 text-center text-[11px] text-slate-500">
                No environment templates match this filter. Star a template to add it to Favorites.
              </p>
            ) : (
              <div className="space-y-1.5">
                {filteredTemplates.map((tpl) => {
                  const badge = tierBadge(tpl.sourceTier);
                  const isFav = favoriteSet.has(tpl.id);
                  return (
                    <div
                      key={tpl.id}
                      className="rounded-xl border border-slate-200/90 bg-white p-2.5 transition hover:border-blue-300"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[11.5px] font-semibold text-slate-950">
                              {tpl.name}
                            </span>
                            <span
                              className={`rounded-full border px-1.5 py-0.5 font-mono text-[8.5px] font-semibold ${badge.className}`}
                            >
                              {badge.label}
                            </span>
                          </div>
                          <p className="mt-0.5 font-mono text-[9.5px] text-blue-600">
                            ID: {tpl.id} · by {tpl.publisher}
                          </p>
                          <p className="mt-1 text-[10.5px] leading-relaxed text-slate-500">
                            {tpl.summary}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          {onToggleFavoriteTemplate && (
                            <button
                              type="button"
                              aria-label={`Toggle favorite environment template ${tpl.id}`}
                              aria-pressed={isFav}
                              onClick={() => onToggleFavoriteTemplate(tpl.id)}
                              className={`rounded-lg border p-1 transition ${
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
                          <button
                            type="button"
                            aria-label={`Apply environment template ${tpl.name}`}
                            onClick={() => handleApplyTemplate(tpl)}
                            className="rounded-lg bg-slate-950 px-2.5 py-1 text-[10.5px] font-semibold text-white transition hover:bg-blue-600"
                          >
                            Apply
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* 1B. Conveyor Belts Editor */}
          <div className="space-y-2 rounded-2xl border border-slate-200 bg-white p-3">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[10px] font-semibold tracking-wider text-slate-600 uppercase">
                Conveyor Belts ({scene.conveyors.length})
              </span>
              <button
                type="button"
                aria-label="Add environment conveyor belt"
                onClick={handleAddConveyor}
                className="inline-flex items-center gap-1 rounded-lg bg-blue-50 px-2 py-1 text-[10.5px] font-semibold text-blue-700 hover:bg-blue-600 hover:text-white"
              >
                <Plus className="h-3 w-3" aria-hidden="true" />
                Conveyor
              </button>
            </div>

            {scene.conveyors.length === 0 ? (
              <p className="text-[11px] text-slate-400 italic">
                No conveyors placed. Add a conveyor belt to simulate moving production lines.
              </p>
            ) : (
              <div className="space-y-2">
                {scene.conveyors.map((conv) => (
                  <div
                    key={conv.id}
                    className="space-y-2 rounded-xl border border-slate-200/80 bg-slate-50/70 p-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-semibold text-slate-900">{conv.name}</span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleUpdateConveyor(conv.id, { running: !conv.running })}
                          className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-mono text-[10px] font-semibold ${
                            conv.running
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-slate-200 text-slate-600"
                          }`}
                        >
                          {conv.running ? (
                            <Pause className="h-2.5 w-2.5" aria-hidden="true" />
                          ) : (
                            <Play className="h-2.5 w-2.5" aria-hidden="true" />
                          )}
                          {conv.running ? "Run" : "Stop"}
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete conveyor ${conv.name}`}
                          onClick={() => handleRemoveConveyor(conv.id)}
                          className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        >
                          <Trash2 className="h-3 w-3" aria-hidden="true" />
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-1.5 font-mono text-[10px]">
                      <label className="flex flex-col gap-0.5 text-slate-500">
                        Speed (m/s)
                        <input
                          aria-label={`Conveyor ${conv.id} speed`}
                          type="number"
                          step="0.02"
                          value={conv.speedMps}
                          onChange={(e) =>
                            handleUpdateConveyor(conv.id, { speedMps: Number(e.target.value) || 0 })
                          }
                          className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-slate-900"
                        />
                      </label>
                      <label className="flex flex-col gap-0.5 text-slate-500">
                        Accel (m/s²)
                        <input
                          aria-label={`Conveyor ${conv.id} accel`}
                          type="number"
                          step="0.01"
                          value={conv.accelMps2}
                          onChange={(e) =>
                            handleUpdateConveyor(conv.id, { accelMps2: Number(e.target.value) || 0 })
                          }
                          className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-slate-900"
                        />
                      </label>
                      <label className="flex flex-col gap-0.5 text-slate-500">
                        Yaw (deg)
                        <input
                          aria-label={`Conveyor ${conv.id} yaw`}
                          type="number"
                          step="15"
                          value={conv.yawDeg}
                          onChange={(e) =>
                            handleUpdateConveyor(conv.id, { yawDeg: Number(e.target.value) || 0 })
                          }
                          className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-slate-900"
                        />
                      </label>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 1C. Products & Workpieces Editor */}
          <div className="space-y-2 rounded-2xl border border-slate-200 bg-white p-3">
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <span className="font-mono text-[10px] font-semibold tracking-wider text-slate-600 uppercase">
                Products &amp; Workpieces ({scene.workpieces.length})
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  aria-label="Add box product"
                  onClick={() => handleAddWorkpiece("box")}
                  className="inline-flex items-center gap-0.5 rounded-lg border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-semibold text-slate-700 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700"
                >
                  <Box className="h-3 w-3" aria-hidden="true" />+ Box
                </button>
                <button
                  type="button"
                  aria-label="Add cylinder product"
                  onClick={() => handleAddWorkpiece("cylinder")}
                  className="inline-flex items-center gap-0.5 rounded-lg border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-semibold text-slate-700 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700"
                >
                  <Cylinder className="h-3 w-3" aria-hidden="true" />+ Cyl
                </button>
                <button
                  type="button"
                  aria-label="Add sphere product"
                  onClick={() => handleAddWorkpiece("sphere")}
                  className="inline-flex items-center gap-0.5 rounded-lg border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-semibold text-slate-700 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700"
                >
                  <Circle className="h-3 w-3" aria-hidden="true" />+ Sph
                </button>
              </div>
            </div>

            {scene.workpieces.length === 0 ? (
              <p className="text-[11px] text-slate-400 italic">
                No products placed. Add Box, Cylinder, or Sphere workpieces to pick &amp; place.
              </p>
            ) : (
              <div className="space-y-2">
                {scene.workpieces.map((wp) => (
                  <div
                    key={wp.id}
                    className="space-y-1.5 rounded-xl border border-slate-200/80 bg-slate-50/70 p-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: wp.color }}
                        />
                        <span className="truncate font-semibold text-slate-900">{wp.name}</span>
                        <span className="rounded bg-white px-1.5 py-0.5 font-mono text-[9px] text-slate-500 uppercase">
                          {wp.shape}
                        </span>
                      </div>
                      <button
                        type="button"
                        aria-label={`Delete product ${wp.name}`}
                        onClick={() => handleRemoveWorkpiece(wp.id)}
                        className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      >
                        <Trash2 className="h-3 w-3" aria-hidden="true" />
                      </button>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5 font-mono text-[10px]">
                      <label className="col-span-2 flex flex-col gap-0.5 text-slate-500">
                        Belt Binding
                        <select
                          aria-label={`Product ${wp.id} conveyor`}
                          value={wp.conveyorId ?? ""}
                          onChange={(e) =>
                            handleUpdateWorkpiece(wp.id, {
                              conveyorId: e.target.value || null,
                            })
                          }
                          className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-slate-900"
                        >
                          <option value="">Free Physics (Table/Floor)</option>
                          {scene.conveyors.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="flex flex-col gap-0.5 text-slate-500">
                        Mass (kg)
                        <input
                          aria-label={`Product ${wp.id} mass`}
                          type="number"
                          min={0.05}
                          step={0.05}
                          value={wp.massKg}
                          onChange={(e) =>
                            handleUpdateWorkpiece(wp.id, {
                              massKg: Math.max(0.05, Number(e.target.value) || 0.2),
                            })
                          }
                          className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-slate-900"
                        />
                      </label>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 1D. Obstacles & Drop Pallet Zone */}
          <div className="space-y-2.5 rounded-2xl border border-slate-200 bg-white p-3">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[10px] font-semibold tracking-wider text-slate-600 uppercase">
                Obstacles ({scene.obstacles.length}) &amp; Drop Zone
              </span>
              <button
                type="button"
                aria-label="Add environment obstacle"
                onClick={handleAddObstacle}
                className="rounded-lg border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-700 hover:bg-rose-100"
              >
                + Obstacle
              </button>
            </div>

            <div className="grid grid-cols-3 gap-1.5 font-mono text-[10px]">
              {(["X", "Y", "Z"] as const).map((axis, idx) => (
                <label key={axis} className="flex flex-col gap-0.5 text-slate-500">
                  Drop {axis} (m)
                  <input
                    aria-label={`Drop zone ${axis}`}
                    type="number"
                    step="0.02"
                    value={scene.dropZone[idx]}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      if (!Number.isFinite(v)) return;
                      const next: [number, number, number] = [
                        scene.dropZone[0],
                        scene.dropZone[1],
                        scene.dropZone[2],
                      ];
                      next[idx] = v;
                      onChangeScene({ ...scene, dropZone: next });
                    }}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-slate-900"
                  />
                </label>
              ))}
            </div>

            {scene.obstacles.length > 0 && (
              <div className="space-y-1">
                {scene.obstacles.map((obs) => (
                  <div
                    key={obs.id}
                    className="flex items-center justify-between rounded-lg border border-rose-200/70 bg-rose-50/40 px-2.5 py-1 font-mono text-[10px] text-rose-800"
                  >
                    <span>
                      {obs.label} ({obs.x.toFixed(2)}, {obs.y.toFixed(2)}, {obs.z.toFixed(2)})
                    </span>
                    <button
                      type="button"
                      aria-label={`Delete obstacle ${obs.label}`}
                      onClick={() =>
                        onChangeScene({
                          ...scene,
                          obstacles: scene.obstacles.filter((o) => o.id !== obs.id),
                        })
                      }
                      className="text-rose-600 hover:text-rose-800"
                    >
                      <Trash2 className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* =====================================================================
          MODE 2: ASSISTED SETUP (Guided Industrial Workcell Recipes)
          ===================================================================== */}
      {mode === "assisted_setup" && (
        <div className="space-y-2.5">
          <p className="text-[11px] leading-relaxed text-slate-500">
            Select a guided industrial workcell recipe to instantly place conveyors, workpieces,
            pallet zones, and safety obstacles around your HIYELX Robotics twin.
          </p>
          {ENVIRONMENT_ASSISTED_RECIPES.map((recipe) => {
            const tpl = findEnvironmentTemplate(recipe.templateId);
            return (
              <div
                key={recipe.id}
                className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5"
              >
                <span className="rounded-full bg-blue-50 px-2 py-0.5 font-mono text-[9.5px] font-semibold text-blue-700">
                  {recipe.badge}
                </span>
                <h4 className="mt-1.5 text-xs font-semibold text-slate-950">{recipe.title}</h4>
                <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
                  {recipe.description}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    if (tpl) handleApplyTemplate(tpl);
                  }}
                  className="mt-2.5 inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-slate-950 px-3 py-1.5 text-[11px] font-semibold text-white transition hover:bg-blue-600"
                >
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  Apply Environment Recipe
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* =====================================================================
          MODE 3: WRITE CODE (Live environment/environment.yaml Dark IDE)
          ===================================================================== */}
      {mode === "write_code" && (
        <div className="flex flex-col overflow-hidden rounded-2xl border border-slate-800 bg-[#0d1117] shadow-sm">
          <div className="flex items-center justify-between border-b border-slate-800 bg-[#161b22] px-3 py-2">
            <div className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-emerald-400" />
              <span className="font-mono text-[10.5px] font-semibold text-slate-200">
                environment/environment.yaml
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

          <div className="flex min-h-[240px]">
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
              rows={Math.max(12, Math.min(24, yamlLineCount))}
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

          <div className="flex items-center justify-between border-t border-slate-800 bg-[#161b22] px-3 py-2">
            <span className="text-[10px] text-slate-400">
              Syncs live to Motion &amp; 3D Simulate
            </span>
            <button
              type="button"
              disabled={!yamlValidation.ok}
              onClick={handleApplyEnvironmentCode}
              className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-blue-500 disabled:bg-slate-800 disabled:text-slate-500"
            >
              <Check className="h-3 w-3" aria-hidden="true" />
              Apply Environment YAML
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
