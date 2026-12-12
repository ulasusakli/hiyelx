import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Box,
  Check,
  Circle,
  Code2,
  Copy,
  Cylinder,
  Globe2,
  Layers,
  MapPin,
  Pause,
  Play,
  Plus,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Square,
  Star,
  Trash2,
  Wand2,
  X,
} from "lucide-react";
import {
  ENVIRONMENT_ASSISTED_RECIPES,
  HIYELX_ENVIRONMENT_TEMPLATES,
  SCENE_COLOR_PRESETS,
  getSceneZones,
  parseEnvironmentYaml,
  serializeEnvironmentYaml,
  syncPrimaryDropZone,
  type ConveyorBeltSpec,
  type DynamicWorkpiece,
  type EnvironmentTemplateSpec,
  type EnvironmentVisibility,
  type ObstacleShape,
  type SharedSimulationScene,
  type SimObstacleSpec,
  type SimZoneKind,
  type SimZoneSpec,
  type WorkpieceShape,
} from "../simulation/sceneTypes.ts";

export type EnvironmentAuthoringMode = "add_component" | "assisted_setup" | "write_code";
type EnvTemplateFilter = "all" | "favorites" | EnvironmentVisibility;

function envVisibilityBadge(
  visibility: EnvironmentVisibility,
  publisher: string,
  verified: boolean,
): {
  readonly label: string;
  readonly className: string;
} {
  if (visibility === "community" && verified && publisher === "hiyelx") {
    return { label: "@hiyelx · Verified", className: "border-blue-200 bg-blue-50 text-blue-700" };
  }
  if (visibility === "community") {
    return { label: "Community", className: "border-violet-200 bg-violet-50 text-violet-700" };
  }
  if (visibility === "workspace") {
    return { label: "Workspace", className: "border-indigo-200 bg-indigo-50 text-indigo-700" };
  }
  return { label: "Local", className: "border-slate-200 bg-slate-100 text-slate-700" };
}

const ZONE_KIND_LABELS: Readonly<Record<SimZoneKind, string>> = {
  place: "Place",
  pick: "Pick",
  keep_out: "Keep-Out",
  waypoint: "Waypoint",
  inspect: "Inspect",
};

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

  const zones = useMemo(() => getSceneZones(scene), [scene]);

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
      return tpl.visibility === tplFilter;
    });
  }, [favoriteSet, tplFilter]);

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
    notify(`Applied Working Environment template "${tpl.name}" (${tpl.id}).`);
  }

  // ---- Semantic Zones ----
  function handleAddZone(kind: SimZoneKind) {
    const idx = zones.length + 1;
    const defaultPresets: Record<
      SimZoneKind,
      { readonly color: string; readonly colorName: string; readonly name: string; readonly pos: readonly [number, number, number]; readonly size: readonly [number, number, number] }
    > = {
      place: {
        color: idx % 2 === 0 ? "#9333ea" : "#10b981",
        colorName: idx % 2 === 0 ? "purple" : "green",
        name: idx % 2 === 0 ? `Purple Place Zone #${idx}` : `Green Place Zone #${idx}`,
        pos: [-0.22, Number((-0.14 + (idx % 3) * 0.14).toFixed(2)), 0.02],
        size: [0.16, 0.16, 0.016],
      },
      pick: {
        color: "#2563eb",
        colorName: "blue",
        name: `Blue Pick Zone #${idx}`,
        pos: [0.24, 0.0, 0.02],
        size: [0.16, 0.22, 0.014],
      },
      keep_out: {
        color: "#dc2626",
        colorName: "red",
        name: `Red Keep-Out #${idx}`,
        pos: [0.0, 0.28, 0.01],
        size: [0.22, 0.18, 0.22],
      },
      waypoint: {
        color: "#0891b2",
        colorName: "cyan",
        name: `Station Waypoint #${idx}`,
        pos: [Number((0.55 + (idx % 2) * 0.3).toFixed(2)), Number((0.35 - (idx % 3) * 0.35).toFixed(2)), 0.01],
        size: [0.3, 0.3, 0.012],
      },
      inspect: {
        color: "#eab308",
        colorName: "yellow",
        name: `Yellow Inspect Zone #${idx}`,
        pos: [0.34, 0.0, 0.02],
        size: [0.16, 0.16, 0.012],
      },
    };
    const preset = defaultPresets[kind];
    const nextZone: SimZoneSpec = {
      id: `zone-${Date.now().toString(36)}-${idx}`,
      name: preset.name,
      kind,
      shape: kind === "inspect" ? "circle" : "rect",
      position: preset.pos,
      sizeXyz: preset.size,
      yawDeg: 0,
      color: preset.color,
      colorName: preset.colorName,
    };
    updateScene({ ...scene, zones: [...zones, nextZone] });
    notify(`Added ${ZONE_KIND_LABELS[kind]} zone "${nextZone.name}".`);
  }

  function handleUpdateZone(id: string, patch: Partial<SimZoneSpec>) {
    updateScene({
      ...scene,
      zones: zones.map((z) => (z.id === id ? { ...z, ...patch } : z)),
    });
  }

  function handleRemoveZone(id: string) {
    updateScene({
      ...scene,
      zones: zones.filter((z) => z.id !== id),
    });
  }

  // ---- Multi-Shape Obstacles ----
  function handleAddObstacle(shape: ObstacleShape) {
    const idx = scene.obstacles.length + 1;
    const labels: Record<ObstacleShape, string> = {
      sphere: `Safety Sphere #${idx}`,
      cube: `Barrier Cube #${idx}`,
      box: `Divider Prism #${idx}`,
      cylinder: `Fixture Column #${idx}`,
    };
    const obs: SimObstacleSpec = {
      id: `obs-${Date.now().toString(36)}-${idx}`,
      label: labels[shape],
      shape,
      x: Number((-0.1 + (idx % 3) * 0.14).toFixed(2)),
      y: Number((0.18 - (idx % 2) * 0.32).toFixed(2)),
      z: shape === "box" || shape === "cylinder" ? 0.11 : 0.14,
      sizeM: shape === "box" ? 0.12 : 0.09,
      ...(shape === "box"
        ? { sizeXyz: [0.06, 0.18, 0.22] as const }
        : shape === "cylinder"
          ? { sizeXyz: [0.09, 0.09, 0.22] as const }
          : shape === "cube"
            ? { sizeXyz: [0.09, 0.09, 0.09] as const }
            : {}),
      yawDeg: 0,
      color: "#f43f5e",
    };
    updateScene({ ...scene, obstacles: [...scene.obstacles, obs] });
    notify(`Added ${shape} obstacle "${obs.label}".`);
  }

  function handleUpdateObstacle(id: string, patch: Partial<SimObstacleSpec>) {
    updateScene({
      ...scene,
      obstacles: scene.obstacles.map((o) => (o.id === id ? { ...o, ...patch } : o)),
    });
  }

  function handleRemoveObstacle(id: string) {
    updateScene({
      ...scene,
      obstacles: scene.obstacles.filter((o) => o.id !== id),
    });
  }

  // ---- Color-Tagged Workpieces ----
  function handleAddWorkpiece(shape: WorkpieceShape) {
    const idx = scene.workpieces.length + 1;
    const colorPreset = SCENE_COLOR_PRESETS[(idx - 1) % SCENE_COLOR_PRESETS.length]!;
    const shapeLabel: Record<WorkpieceShape, string> = {
      cube: "Cube",
      box: "Box",
      cylinder: "Cylinder",
      sphere: "Sphere",
    };
    const nextItem: DynamicWorkpiece = {
      id: `${colorPreset.colorName}-${shape}-${Date.now().toString(36).slice(-3)}`,
      name: `${colorPreset.labelEn} ${shapeLabel[shape]}`,
      shape,
      position: [
        Number((0.22 + (idx % 2) * 0.05).toFixed(2)),
        Number((-0.14 + (idx % 3) * 0.12).toFixed(2)),
        0.024,
      ],
      velocity: [0, 0, 0],
      acceleration: [0, 0, 0],
      sizeM: 0.044,
      ...(shape === "box" ? { sizeXyz: [0.065, 0.044, 0.04] as const } : {}),
      massKg: 0.22,
      color: colorPreset.hex,
      colorName: colorPreset.colorName,
      conveyorId: null,
      beltOffsetM: 0,
    };
    updateScene({ ...scene, workpieces: [...scene.workpieces, nextItem] });
    notify(`Added ${nextItem.name} to Working Environment.`);
  }

  function handleUpdateWorkpiece(id: string, patch: Partial<DynamicWorkpiece>) {
    updateScene({
      ...scene,
      workpieces: scene.workpieces.map((w) => (w.id === id ? { ...w, ...patch } : w)),
    });
  }

  function handleRemoveWorkpiece(id: string) {
    updateScene({
      ...scene,
      workpieces: scene.workpieces.filter((w) => w.id !== id),
    });
  }

  // ---- Conveyors ----
  function handleAddConveyor() {
    const idx = scene.conveyors.length + 1;
    const conv: ConveyorBeltSpec = {
      id: `conv-${Date.now().toString(36)}-${idx}`,
      name: `Conveyor Belt #${idx}`,
      position: [Number((idx % 2 === 1 ? 0.26 : -0.26).toFixed(2)), 0.0, 0.12],
      lengthM: 0.72,
      widthM: 0.15,
      heightM: 0.12,
      yawDeg: 90,
      running: false,
      speedMps: 0.06,
      accelMps2: 0.0,
      maxSpeedMps: 0.45,
      loopRespawn: true,
    };
    updateScene({ ...scene, conveyors: [...scene.conveyors, conv] });
    notify(`Added conveyor "${conv.name}".`);
  }

  function handleUpdateConveyor(id: string, patch: Partial<ConveyorBeltSpec>) {
    updateScene({
      ...scene,
      conveyors: scene.conveyors.map((c) => (c.id === id ? { ...c, ...patch } : c)),
    });
  }

  function handleRemoveConveyor(id: string) {
    updateScene({
      ...scene,
      conveyors: scene.conveyors.filter((c) => c.id !== id),
      workpieces: scene.workpieces.map((w) =>
        w.conveyorId === id ? { ...w, conveyorId: null } : w,
      ),
    });
  }

  function handleApplyEnvironmentCode() {
    if (!yamlValidation.ok) return;
    updateScene(yamlValidation.scene);
    setYamlDirty(false);
    notify("Updated Working Environment from environment/environment.yaml.");
  }

  return (
    <div
      aria-label="Working Environment Studio"
      className="flex min-h-0 flex-1 flex-col space-y-3.5 text-xs"
    >
      {!compact && (
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-semibold text-slate-950">Working Environment v2</h3>
              <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-mono text-[9.5px] font-semibold text-emerald-700">
                Zones · Multi-Shape · Cortex Ready
              </span>
            </div>
            <p className="mt-0.5 text-[11px] text-slate-500">
              Author semantic colored zones, multi-shape obstacles (sphere, cube, box prism,
              cylinder), workpieces, and conveyors. Synced live across Builder, Motion &amp;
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

      {/* 3 Authoring Mode Tabs */}
      <div
        role="tablist"
        aria-label="Working environment authoring modes"
        className="grid grid-cols-3 gap-1 rounded-xl border border-slate-200/80 bg-slate-100/80 p-1"
      >
        {(
          [
            { id: "add_component" as const, label: "Scene Items", icon: Plus },
            { id: "assisted_setup" as const, label: "Templates", icon: Wand2 },
            { id: "write_code" as const, label: "YAML v2", icon: Code2 },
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
          MODE 1: INTERACTIVE SCENE AUTHORING (Zones, Workpieces, Obstacles, Conveyors)
          ===================================================================== */}
      {mode === "add_component" && (
        <div className="space-y-3.5">
          {/* 1A. Semantic Zones (Place / Pick / Waypoint / Inspect / Keep-Out) */}
          <div className="space-y-2 rounded-2xl border border-slate-200 bg-white p-3">
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <span className="inline-flex items-center gap-1 font-mono text-[10px] font-semibold tracking-wider text-slate-600 uppercase">
                <MapPin className="h-3 w-3 text-emerald-600" aria-hidden="true" />
                Semantic Zones ({zones.length})
              </span>
              <div className="flex flex-wrap items-center gap-1">
                <button
                  type="button"
                  aria-label="Add place zone"
                  onClick={() => handleAddZone("place")}
                  className="rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 hover:bg-emerald-600 hover:text-white"
                >
                  + Place
                </button>
                <button
                  type="button"
                  aria-label="Add waypoint zone"
                  onClick={() => handleAddZone("waypoint")}
                  className="rounded-lg border border-cyan-200 bg-cyan-50 px-2 py-0.5 text-[10px] font-semibold text-cyan-700 hover:bg-cyan-600 hover:text-white"
                >
                  + Waypoint
                </button>
                <button
                  type="button"
                  aria-label="Add keep-out zone"
                  onClick={() => handleAddZone("keep_out")}
                  className="rounded-lg border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-700 hover:bg-rose-600 hover:text-white"
                >
                  + Keep-Out
                </button>
              </div>
            </div>

            {zones.length === 0 ? (
              <p className="text-[11px] text-slate-400 italic">
                No semantic zones defined. Add a colored Place, Waypoint, or Keep-Out zone.
              </p>
            ) : (
              <div className="space-y-2">
                {zones.map((zone) => (
                  <div
                    key={zone.id}
                    className="space-y-2 rounded-xl border border-slate-200/80 bg-slate-50/70 p-2.5"
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <div className="flex min-w-0 flex-1 items-center gap-1.5">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-sm"
                          style={{ backgroundColor: zone.color }}
                        />
                        <input
                          type="text"
                          aria-label={`Zone ${zone.id} name`}
                          value={zone.name}
                          onChange={(e) => handleUpdateZone(zone.id, { name: e.target.value })}
                          className="min-w-0 flex-1 rounded border border-transparent bg-transparent px-1 py-0.5 text-[11px] font-semibold text-slate-900 hover:border-slate-200 focus:border-blue-400 focus:bg-white focus:outline-none"
                        />
                      </div>
                      <select
                        aria-label={`Zone ${zone.id} kind`}
                        value={zone.kind}
                        onChange={(e) =>
                          handleUpdateZone(zone.id, { kind: e.target.value as SimZoneKind })
                        }
                        className="rounded-md border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-slate-700"
                      >
                        <option value="place">Place</option>
                        <option value="pick">Pick</option>
                        <option value="waypoint">Waypoint</option>
                        <option value="inspect">Inspect</option>
                        <option value="keep_out">Keep-Out</option>
                      </select>
                      <button
                        type="button"
                        aria-label={`Delete zone ${zone.name}`}
                        onClick={() => handleRemoveZone(zone.id)}
                        className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      >
                        <Trash2 className="h-3 w-3" aria-hidden="true" />
                      </button>
                    </div>

                    {/* Color Swatch Picker */}
                    <div className="flex flex-wrap items-center gap-1">
                      {SCENE_COLOR_PRESETS.map((c) => (
                        <button
                          key={c.colorName}
                          type="button"
                          title={`${c.labelEn} / ${c.labelTr}`}
                          onClick={() =>
                            handleUpdateZone(zone.id, {
                              color: c.hex,
                              colorName: c.colorName,
                            })
                          }
                          className={`h-4 w-4 rounded-full border-2 transition ${
                            zone.colorName === c.colorName
                              ? "scale-110 border-slate-950"
                              : "border-white shadow-2xs"
                          }`}
                          style={{ backgroundColor: c.hex }}
                        />
                      ))}
                      <span className="ml-auto font-mono text-[9px] text-slate-500">
                        {zone.colorName} · {zone.shape}
                      </span>
                    </div>

                    <div className="grid grid-cols-3 gap-1 font-mono text-[9.5px]">
                      {(["X", "Y", "Z"] as const).map((ax, i) => (
                        <label key={ax} className="flex flex-col gap-0.5 text-slate-500">
                          {ax} (m)
                          <input
                            aria-label={`Zone ${zone.id} ${ax}`}
                            type="number"
                            step="0.02"
                            value={zone.position[i]}
                            onChange={(e) => {
                              const v = Number(e.target.value);
                              if (!Number.isFinite(v)) return;
                              const next: [number, number, number] = [
                                zone.position[0],
                                zone.position[1],
                                zone.position[2],
                              ];
                              next[i] = v;
                              handleUpdateZone(zone.id, { position: next });
                            }}
                            className="rounded-md border border-slate-200 bg-white px-1.5 py-0.5 text-slate-900"
                          />
                        </label>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 1B. Color-Tagged Workpieces & Objects */}
          <div className="space-y-2 rounded-2xl border border-slate-200 bg-white p-3">
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <span className="font-mono text-[10px] font-semibold tracking-wider text-slate-600 uppercase">
                Workpieces &amp; Objects ({scene.workpieces.length})
              </span>
              <div className="flex flex-wrap items-center gap-1">
                <button
                  type="button"
                  aria-label="Add cube product"
                  onClick={() => handleAddWorkpiece("cube")}
                  className="inline-flex items-center gap-0.5 rounded-lg border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-semibold text-slate-700 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700"
                >
                  <Box className="h-3 w-3" aria-hidden="true" />+ Cube
                </button>
                <button
                  type="button"
                  aria-label="Add box product"
                  onClick={() => handleAddWorkpiece("box")}
                  className="inline-flex items-center gap-0.5 rounded-lg border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-semibold text-slate-700 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700"
                >
                  <Square className="h-3 w-3" aria-hidden="true" />+ Box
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
                No workpieces placed. Add colored Cubes, Boxes, Cylinders, or Spheres.
              </p>
            ) : (
              <div className="space-y-2">
                {scene.workpieces.map((wp) => (
                  <div
                    key={wp.id}
                    className="space-y-1.5 rounded-xl border border-slate-200/80 bg-slate-50/70 p-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 flex-1 items-center gap-1.5">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: wp.color }}
                        />
                        <input
                          type="text"
                          aria-label={`Product ${wp.id} name`}
                          value={wp.name}
                          onChange={(e) => handleUpdateWorkpiece(wp.id, { name: e.target.value })}
                          className="min-w-0 flex-1 rounded border border-transparent bg-transparent px-1 py-0.5 text-[11px] font-semibold text-slate-900 hover:border-slate-200 focus:border-blue-400 focus:bg-white focus:outline-none"
                        />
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

                    {/* Color Swatch Picker for Cortex Grounding */}
                    <div className="flex flex-wrap items-center gap-1">
                      {SCENE_COLOR_PRESETS.map((c) => (
                        <button
                          key={c.colorName}
                          type="button"
                          title={`${c.labelEn} / ${c.labelTr}`}
                          onClick={() =>
                            handleUpdateWorkpiece(wp.id, {
                              color: c.hex,
                              colorName: c.colorName,
                            })
                          }
                          className={`h-3.5 w-3.5 rounded-full border-2 transition ${
                            (wp.colorName ?? "") === c.colorName
                              ? "scale-110 border-slate-950"
                              : "border-white shadow-2xs"
                          }`}
                          style={{ backgroundColor: c.hex }}
                        />
                      ))}
                      <span className="ml-auto font-mono text-[9px] text-slate-400">
                        {wp.colorName ?? "custom"}
                      </span>
                    </div>

                    {!wp.conveyorId && (
                      <div className="grid grid-cols-3 gap-1 font-mono text-[9.5px]">
                        {(["X", "Y", "Z"] as const).map((ax, i) => (
                          <label key={ax} className="flex flex-col gap-0.5 text-slate-500">
                            {ax} (m)
                            <input
                              aria-label={`Product ${wp.id} ${ax}`}
                              type="number"
                              step="0.02"
                              value={wp.position[i]}
                              onChange={(e) => {
                                const v = Number(e.target.value);
                                if (!Number.isFinite(v)) return;
                                const next: [number, number, number] = [
                                  wp.position[0],
                                  wp.position[1],
                                  wp.position[2],
                                ];
                                next[i] = v;
                                handleUpdateWorkpiece(wp.id, { position: next });
                              }}
                              className="rounded-md border border-slate-200 bg-white px-1.5 py-0.5 text-slate-900"
                            />
                          </label>
                        ))}
                      </div>
                    )}

                    <div className="grid grid-cols-3 gap-1.5 font-mono text-[9.5px]">
                      <label className="col-span-2 flex flex-col gap-0.5 text-slate-500">
                        Surface / Belt
                        <select
                          aria-label={`Product ${wp.id} conveyor`}
                          value={wp.conveyorId ?? ""}
                          onChange={(e) =>
                            handleUpdateWorkpiece(wp.id, {
                              conveyorId: e.target.value || null,
                            })
                          }
                          className="rounded-md border border-slate-200 bg-white px-1.5 py-0.5 text-slate-900"
                        >
                          <option value="">Free Floor / Workbench</option>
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
                          className="rounded-md border border-slate-200 bg-white px-1.5 py-0.5 text-slate-900"
                        />
                      </label>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 1C. Multi-Shape Obstacles (Sphere / Cube / Rectangular Box Prism / Cylinder) */}
          <div className="space-y-2 rounded-2xl border border-slate-200 bg-white p-3">
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <span className="inline-flex items-center gap-1 font-mono text-[10px] font-semibold tracking-wider text-slate-600 uppercase">
                <ShieldAlert className="h-3 w-3 text-rose-600" aria-hidden="true" />
                Multi-Shape Obstacles ({scene.obstacles.length})
              </span>
              <div className="flex flex-wrap items-center gap-1">
                {(
                  [
                    { shape: "box" as const, label: "+ Prism" },
                    { shape: "cube" as const, label: "+ Cube" },
                    { shape: "cylinder" as const, label: "+ Cyl" },
                    { shape: "sphere" as const, label: "+ Sphere" },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.shape}
                    type="button"
                    aria-label={`Add ${item.shape} obstacle`}
                    onClick={() => handleAddObstacle(item.shape)}
                    className="rounded-lg border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-700 hover:bg-rose-600 hover:text-white"
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            {scene.obstacles.length === 0 ? (
              <p className="text-[11px] text-slate-400 italic">
                No obstacles placed. Add a Rectangular Prism wall, Cube, Cylinder, or Sphere.
              </p>
            ) : (
              <div className="space-y-2">
                {scene.obstacles.map((obs) => {
                  const shape = obs.shape ?? "sphere";
                  const sx = obs.sizeXyz?.[0] ?? obs.sizeM;
                  const sy = obs.sizeXyz?.[1] ?? obs.sizeM;
                  const sz = obs.sizeXyz?.[2] ?? obs.sizeM;
                  return (
                    <div
                      key={obs.id}
                      className="space-y-1.5 rounded-xl border border-rose-200/70 bg-rose-50/35 p-2.5"
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="truncate font-semibold text-rose-950">{obs.label}</span>
                        <div className="flex items-center gap-1">
                          <select
                            aria-label={`Obstacle ${obs.id} shape`}
                            value={shape}
                            onChange={(e) => {
                              const nextShape = e.target.value as ObstacleShape;
                              handleUpdateObstacle(obs.id, {
                                shape: nextShape,
                                sizeXyz:
                                  nextShape === "box"
                                    ? [0.06, 0.18, 0.22]
                                    : nextShape === "cylinder"
                                      ? [obs.sizeM, obs.sizeM, 0.22]
                                      : [obs.sizeM, obs.sizeM, obs.sizeM],
                              });
                            }}
                            className="rounded border border-rose-200 bg-white px-1.5 py-0.5 font-mono text-[9.5px] text-rose-900"
                          >
                            <option value="box">Box Prism</option>
                            <option value="cube">Cube</option>
                            <option value="cylinder">Cylinder</option>
                            <option value="sphere">Sphere</option>
                          </select>
                          <button
                            type="button"
                            aria-label={`Delete obstacle ${obs.label}`}
                            onClick={() => handleRemoveObstacle(obs.id)}
                            className="rounded p-1 text-rose-500 hover:bg-rose-100 hover:text-rose-800"
                          >
                            <Trash2 className="h-3 w-3" aria-hidden="true" />
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-1 font-mono text-[9.5px]">
                        <label className="flex flex-col gap-0.5 text-slate-600">
                          X (m)
                          <input
                            aria-label={`Obstacle ${obs.id} X`}
                            type="number"
                            step="0.02"
                            value={obs.x}
                            onChange={(e) =>
                              handleUpdateObstacle(obs.id, { x: Number(e.target.value) || 0 })
                            }
                            className="rounded border border-slate-200 bg-white px-1.5 py-0.5 text-slate-900"
                          />
                        </label>
                        <label className="flex flex-col gap-0.5 text-slate-600">
                          Y (m)
                          <input
                            aria-label={`Obstacle ${obs.id} Y`}
                            type="number"
                            step="0.02"
                            value={obs.y}
                            onChange={(e) =>
                              handleUpdateObstacle(obs.id, { y: Number(e.target.value) || 0 })
                            }
                            className="rounded border border-slate-200 bg-white px-1.5 py-0.5 text-slate-900"
                          />
                        </label>
                        <label className="flex flex-col gap-0.5 text-slate-600">
                          Z (m)
                          <input
                            aria-label={`Obstacle ${obs.id} Z`}
                            type="number"
                            step="0.02"
                            value={obs.z}
                            onChange={(e) =>
                              handleUpdateObstacle(obs.id, { z: Number(e.target.value) || 0 })
                            }
                            className="rounded border border-slate-200 bg-white px-1.5 py-0.5 text-slate-900"
                          />
                        </label>
                      </div>

                      {shape === "box" ? (
                        <div className="grid grid-cols-4 gap-1 font-mono text-[9.5px]">
                          {(
                            [
                              { label: "W (m)", idx: 0, val: sx },
                              { label: "D (m)", idx: 1, val: sy },
                              { label: "H (m)", idx: 2, val: sz },
                            ] as const
                          ).map((dim) => (
                            <label key={dim.label} className="flex flex-col gap-0.5 text-slate-600">
                              {dim.label}
                              <input
                                type="number"
                                min="0.02"
                                step="0.02"
                                value={dim.val}
                                onChange={(e) => {
                                  const v = Math.max(0.02, Number(e.target.value) || 0.06);
                                  const next: [number, number, number] = [sx, sy, sz];
                                  next[dim.idx] = v;
                                  handleUpdateObstacle(obs.id, { sizeXyz: next, sizeM: Math.max(...next) });
                                }}
                                className="rounded border border-slate-200 bg-white px-1 py-0.5 text-slate-900"
                              />
                            </label>
                          ))}
                          <label className="flex flex-col gap-0.5 text-slate-600">
                            Yaw°
                            <input
                              type="number"
                              step="15"
                              value={obs.yawDeg ?? 0}
                              onChange={(e) =>
                                handleUpdateObstacle(obs.id, { yawDeg: Number(e.target.value) || 0 })
                              }
                              className="rounded border border-slate-200 bg-white px-1 py-0.5 text-slate-900"
                            />
                          </label>
                        </div>
                      ) : shape === "cylinder" ? (
                        <div className="grid grid-cols-2 gap-1 font-mono text-[9.5px]">
                          <label className="flex flex-col gap-0.5 text-slate-600">
                            Dia (m)
                            <input
                              type="number"
                              min="0.03"
                              step="0.01"
                              value={sx}
                              onChange={(e) => {
                                const d = Math.max(0.03, Number(e.target.value) || 0.09);
                                handleUpdateObstacle(obs.id, { sizeM: d, sizeXyz: [d, d, sz] });
                              }}
                              className="rounded border border-slate-200 bg-white px-1.5 py-0.5 text-slate-900"
                            />
                          </label>
                          <label className="flex flex-col gap-0.5 text-slate-600">
                            Height (m)
                            <input
                              type="number"
                              min="0.04"
                              step="0.02"
                              value={sz}
                              onChange={(e) => {
                                const h = Math.max(0.04, Number(e.target.value) || 0.22);
                                handleUpdateObstacle(obs.id, { sizeXyz: [sx, sx, h] });
                              }}
                              className="rounded border border-slate-200 bg-white px-1.5 py-0.5 text-slate-900"
                            />
                          </label>
                        </div>
                      ) : (
                        <div className="grid grid-cols-2 gap-1 font-mono text-[9.5px]">
                          <label className="flex flex-col gap-0.5 text-slate-600">
                            Size (m)
                            <input
                              type="number"
                              min="0.03"
                              step="0.01"
                              value={obs.sizeM}
                              onChange={(e) => {
                                const s = Math.max(0.03, Number(e.target.value) || 0.09);
                                handleUpdateObstacle(obs.id, {
                                  sizeM: s,
                                  ...(shape === "cube" ? { sizeXyz: [s, s, s] } : {}),
                                });
                              }}
                              className="rounded border border-slate-200 bg-white px-1.5 py-0.5 text-slate-900"
                            />
                          </label>
                          {shape === "cube" && (
                            <label className="flex flex-col gap-0.5 text-slate-600">
                              Yaw°
                              <input
                                type="number"
                                step="15"
                                value={obs.yawDeg ?? 0}
                                onChange={(e) =>
                                  handleUpdateObstacle(obs.id, {
                                    yawDeg: Number(e.target.value) || 0,
                                  })
                                }
                                className="rounded border border-slate-200 bg-white px-1.5 py-0.5 text-slate-900"
                              />
                            </label>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* 1D. Optional Conveyor Belts */}
          <div className="space-y-2 rounded-2xl border border-slate-200 bg-white p-3">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[10px] font-semibold tracking-wider text-slate-600 uppercase">
                Conveyor Belts ({scene.conveyors.length})
              </span>
              <button
                type="button"
                aria-label="Add environment conveyor belt"
                onClick={handleAddConveyor}
                className="inline-flex items-center gap-1 rounded-lg bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-blue-700 hover:bg-blue-600 hover:text-white"
              >
                <Plus className="h-3 w-3" aria-hidden="true" />
                Conveyor
              </button>
            </div>
            {scene.conveyors.length === 0 ? (
              <p className="text-[11px] text-slate-400 italic">
                Optional: add a conveyor belt for moving-part interception cells.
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
                          {conv.running ? "Run" : "Paused"}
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
                    <div className="grid grid-cols-3 gap-1.5 font-mono text-[9.5px]">
                      <label className="flex flex-col gap-0.5 text-slate-500">
                        Speed (m/s)
                        <input
                          aria-label={`Conveyor ${conv.id} speed`}
                          type="number"
                          step="0.02"
                          value={conv.speedMps}
                          onChange={(e) =>
                            handleUpdateConveyor(conv.id, {
                              speedMps: Number(e.target.value) || 0,
                            })
                          }
                          className="rounded border border-slate-200 bg-white px-1.5 py-0.5 text-slate-900"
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
                            handleUpdateConveyor(conv.id, {
                              accelMps2: Number(e.target.value) || 0,
                            })
                          }
                          className="rounded border border-slate-200 bg-white px-1.5 py-0.5 text-slate-900"
                        />
                      </label>
                      <label className="flex flex-col gap-0.5 text-slate-500">
                        Yaw°
                        <input
                          aria-label={`Conveyor ${conv.id} yaw`}
                          type="number"
                          step="15"
                          value={conv.yawDeg}
                          onChange={(e) =>
                            handleUpdateConveyor(conv.id, {
                              yawDeg: Number(e.target.value) || 0,
                            })
                          }
                          className="rounded border border-slate-200 bg-white px-1.5 py-0.5 text-slate-900"
                        />
                      </label>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* =====================================================================
          MODE 2: VERIFIED ENVIRONMENT TEMPLATES (5 Robot-Matched Scenes)
          ===================================================================== */}
      {mode === "assisted_setup" && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <span className="font-mono text-[10px] font-semibold tracking-wider text-slate-600 uppercase">
              @hiyelx Verified Environments ({HIYELX_ENVIRONMENT_TEMPLATES.length})
            </span>
            <div className="flex flex-wrap items-center gap-1">
              {(
                [
                  { id: "all" as const, label: "All", icon: Layers },
                  { id: "favorites" as const, label: "★ Fav", icon: Star },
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

          <div className="space-y-2">
            {filteredTemplates.map((tpl) => {
              const badge = envVisibilityBadge(tpl.visibility, tpl.publisher, tpl.verified);
              const isFav = favoriteSet.has(tpl.id);
              return (
                <div
                  key={tpl.id}
                  className="rounded-2xl border border-slate-200/90 bg-white p-3 transition hover:border-blue-300"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs font-semibold text-slate-950">{tpl.name}</span>
                        <span
                          className={`rounded-full border px-1.5 py-0.5 font-mono text-[8.5px] font-semibold ${badge.className}`}
                        >
                          {badge.label}
                        </span>
                      </div>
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
                        className="inline-flex items-center gap-1 rounded-lg bg-slate-950 px-2.5 py-1 text-[10.5px] font-semibold text-white transition hover:bg-blue-600"
                      >
                        <Sparkles className="h-3 w-3" aria-hidden="true" />
                        Apply
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {ENVIRONMENT_ASSISTED_RECIPES.length > 0 && (
            <div className="rounded-2xl border border-blue-100 bg-blue-50/40 p-2.5 text-[10.5px] text-blue-900">
              Tip: Every environment uses <span className="font-mono">environment.yaml v2</span> and
              binds automatically to <span className="font-semibold">HIYELX Cortex</span> commands.
            </div>
          )}
        </div>
      )}

      {/* =====================================================================
          MODE 3: LIVE environment/environment.yaml v2 CODE EDITOR
          ===================================================================== */}
      {mode === "write_code" && (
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
      )}
    </div>
  );
}
