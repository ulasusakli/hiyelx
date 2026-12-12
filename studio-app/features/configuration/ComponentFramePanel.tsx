import { useEffect, useMemo, useState } from "react";
import { Box, Check, Code2, Compass, RotateCcw, Sliders } from "lucide-react";
import {
  componentFrameSchema,
  createDefaultComponentFrame,
  type ComponentFrame,
  type FrameGeometryMm,
  type RobotConfig,
} from "@hiyelx/config-engine";

interface ComponentFramePanelProps {
  readonly component: RobotConfig["components"][number];
  readonly allComponents: RobotConfig["components"];
  readonly onUpdateFrame: (nextFrame: ComponentFrame) => void;
}

type FrameEditorTab = "form" | "json";
type GeometryKind = "none" | "box" | "sphere" | "capsule";

function wouldCreateCycle(
  componentId: string,
  candidateParent: string,
  allComponents: RobotConfig["components"],
): boolean {
  if (candidateParent === "world") return false;
  if (candidateParent === componentId) return true;
  const parentMap = new Map<string, string>();
  for (const c of allComponents) {
    if (c.frame?.parent) parentMap.set(c.id, c.frame.parent);
  }
  const visited = new Set<string>([componentId]);
  let cursor: string | undefined = candidateParent;
  while (cursor && cursor !== "world") {
    if (visited.has(cursor)) return true;
    visited.add(cursor);
    cursor = parentMap.get(cursor);
  }
  return false;
}

function formatFrameJson(frame: ComponentFrame): string {
  const ordered: Record<string, unknown> = {
    orientation: {
      type: frame.orientation.type,
      value: {
        th: frame.orientation.value.th,
        x: frame.orientation.value.x,
        y: frame.orientation.value.y,
        z: frame.orientation.value.z,
      },
    },
    parent: frame.parent,
    translation: {
      x: frame.translation.x,
      y: frame.translation.y,
      z: frame.translation.z,
    },
  };
  if (frame.geometry) {
    ordered["geometry"] = frame.geometry;
  }
  return JSON.stringify(ordered, null, 2);
}

function buildFrameChainText(
  componentId: string,
  currentFrame: ComponentFrame,
  allComponents: RobotConfig["components"],
): string {
  const parentMap = new Map<string, string>();
  for (const c of allComponents) {
    parentMap.set(c.id, c.frame?.parent ?? "world");
  }
  parentMap.set(componentId, currentFrame.parent);

  const chain: string[] = [componentId];
  const seen = new Set<string>([componentId]);
  let cursor = currentFrame.parent;
  while (cursor && cursor !== "world" && !seen.has(cursor)) {
    chain.unshift(cursor);
    seen.add(cursor);
    cursor = parentMap.get(cursor) ?? "world";
  }
  chain.unshift("world");
  return chain.join(" → ");
}

/**
 * Viam-inspired Component Frame & Collision Geometry section with seamless Form / JSON toggle.
 * Every update syncs straight into robot.yaml, 3D Scene (World -> Parent -> Child), and Motion Planner.
 */
export function ComponentFramePanel({
  component,
  allComponents,
  onUpdateFrame,
}: ComponentFramePanelProps) {
  const currentFrame: ComponentFrame = useMemo(
    () => component.frame ?? createDefaultComponentFrame("world"),
    [component.frame],
  );

  const [mode, setMode] = useState<FrameEditorTab>("form");
  const [jsonDraft, setJsonDraft] = useState<string>(() => formatFrameJson(currentFrame));
  const [jsonDirty, setJsonDirty] = useState(false);

  useEffect(() => {
    setJsonDraft(formatFrameJson(currentFrame));
    setJsonDirty(false);
  }, [component.id, currentFrame]);

  const validParentOptions = useMemo(
    () =>
      allComponents.filter(
        (c) =>
          c.id !== component.id &&
          !wouldCreateCycle(component.id, c.id, allComponents),
      ),
    [allComponents, component.id],
  );

  const availableArm = useMemo(
    () =>
      validParentOptions.find(
        (c) => c.category === "actuator" && (c.model === "sim.arm" || c.model.startsWith("arm.")),
      ) ?? null,
    [validParentOptions],
  );

  const isGripper =
    component.model === "sim.gripper" || component.model.toLowerCase().includes("gripper");

  const jsonValidation = useMemo(() => {
    try {
      const raw: unknown = JSON.parse(jsonDraft);
      const parsed = componentFrameSchema.safeParse(raw);
      if (!parsed.success) {
        return {
          ok: false as const,
          error: parsed.error.issues[0]?.message ?? "Invalid Frame schema",
        };
      }
      const nextParent = parsed.data.parent.trim();
      if (
        nextParent !== "world" &&
        !allComponents.some((c) => c.id === nextParent)
      ) {
        return {
          ok: false as const,
          error: `Unknown parent "${nextParent}". Use "world" or an existing component ID.`,
        };
      }
      if (wouldCreateCycle(component.id, nextParent, allComponents)) {
        return {
          ok: false as const,
          error: `Parent "${nextParent}" would create a circular frame tree.`,
        };
      }
      return { ok: true as const, value: parsed.data };
    } catch (err) {
      return {
        ok: false as const,
        error: err instanceof Error ? err.message : "Invalid JSON syntax",
      };
    }
  }, [allComponents, component.id, jsonDraft]);

  function commitFrame(next: ComponentFrame) {
    onUpdateFrame(next);
    setJsonDraft(formatFrameJson(next));
    setJsonDirty(false);
  }

  function handleGeometryKindChange(kind: GeometryKind) {
    if (kind === "none") {
      const { geometry: _removed, ...rest } = currentFrame;
      commitFrame(rest);
      return;
    }
    let nextGeom: FrameGeometryMm;
    if (kind === "box") {
      nextGeom = { type: "box", x: 80, y: 80, z: 120 };
    } else if (kind === "sphere") {
      nextGeom = { type: "sphere", r: 60 };
    } else {
      nextGeom = { type: "capsule", r: 35, l: 160 };
    }
    commitFrame({ ...currentFrame, geometry: nextGeom });
  }

  const geometryKind: GeometryKind = currentFrame.geometry?.type ?? "none";
  const pathText = buildFrameChainText(component.id, currentFrame, allComponents);

  return (
    <div
      aria-label="Component Frame section"
      className="space-y-3 rounded-2xl border border-indigo-200/80 bg-indigo-50/35 p-3.5"
    >
      {/* Header with Form | JSON toggle (matching Viam Frame section ergonomics) */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Compass className="h-3.5 w-3.5 text-indigo-600" aria-hidden="true" />
          <span className="text-[11px] font-semibold text-slate-950">
            03 · Frame &amp; Geometry
          </span>
        </div>

        <div
          role="tablist"
          aria-label="Frame editor mode"
          className="inline-flex rounded-lg border border-indigo-200 bg-white p-0.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === "form"}
            onClick={() => setMode("form")}
            className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-semibold transition ${
              mode === "form"
                ? "bg-indigo-600 text-white"
                : "text-slate-600 hover:text-slate-950"
            }`}
          >
            <Sliders className="h-2.5 w-2.5" aria-hidden="true" />
            Form
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "json"}
            onClick={() => setMode("json")}
            className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-semibold transition ${
              mode === "json"
                ? "bg-slate-950 text-white"
                : "text-slate-600 hover:text-slate-950"
            }`}
          >
            <Code2 className="h-2.5 w-2.5" aria-hidden="true" />
            JSON
          </button>
        </div>
      </div>

      {/* Live Resolved Frame Path Pill */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-200/70 bg-white px-2.5 py-1.5">
        <span className="font-mono text-[10px] font-semibold text-indigo-700">{pathText}</span>
        <span className="font-mono text-[9.5px] text-slate-500">
          t=({currentFrame.translation.x}, {currentFrame.translation.y}, {currentFrame.translation.z}
          ) mm
        </span>
      </div>

      {/* One-click ergonomic helper when a gripper is still sitting at world origin */}
      {isGripper && availableArm && currentFrame.parent === "world" && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-blue-200 bg-blue-50/75 px-2.5 py-2 text-[10.5px] text-blue-900">
          <span>
            Currently at <strong className="font-mono">world</strong> origin. Mount on{" "}
            <strong className="font-mono">{availableArm.id}</strong> flange?
          </span>
          <button
            type="button"
            onClick={() =>
              commitFrame({
                ...currentFrame,
                parent: availableArm.id,
                translation: { x: 0, y: 0, z: 196 },
              })
            }
            className="shrink-0 rounded-lg bg-blue-600 px-2.5 py-1 text-[10px] font-semibold text-white transition hover:bg-blue-700"
          >
            Attach to {availableArm.id} (+196 mm)
          </button>
        </div>
      )}

      {mode === "form" ? (
        <div className="space-y-3">
          {/* Parent Frame Selector */}
          <div>
            <label
              htmlFor={`frame-parent-${component.id}`}
              className="block text-[10.5px] font-semibold text-slate-700"
            >
              Parent Frame
            </label>
            <select
              id={`frame-parent-${component.id}`}
              aria-label="Component frame parent"
              value={currentFrame.parent}
              onChange={(event) =>
                commitFrame({
                  ...currentFrame,
                  parent: event.target.value,
                })
              }
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[11px] font-semibold text-slate-900 outline-none focus:border-indigo-500"
            >
              <option value="world">world (fixed cell root)</option>
              {validParentOptions.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.id} ({opt.model})
                </option>
              ))}
            </select>
          </div>

          {/* Translation (mm) */}
          <div>
            <p className="font-mono text-[9.5px] font-semibold tracking-wider text-slate-500 uppercase">
              Translation (mm)
            </p>
            <div className="mt-1 grid grid-cols-3 gap-2">
              {(["x", "y", "z"] as const).map((axis) => (
                <div
                  key={axis}
                  className="rounded-xl border border-slate-200 bg-white px-2 py-1.5"
                >
                  <label
                    htmlFor={`frame-t-${axis}-${component.id}`}
                    className="block font-mono text-[9.5px] font-semibold text-slate-500 uppercase"
                  >
                    {axis} (mm)
                  </label>
                  <input
                    id={`frame-t-${axis}-${component.id}`}
                    aria-label={`Frame translation ${axis.toUpperCase()} (mm)`}
                    type="number"
                    step={1}
                    value={currentFrame.translation[axis]}
                    onChange={(event) => {
                      const n = Number(event.target.value);
                      if (!Number.isFinite(n)) return;
                      commitFrame({
                        ...currentFrame,
                        translation: {
                          ...currentFrame.translation,
                          [axis]: n,
                        },
                      });
                    }}
                    className="mt-0.5 w-full rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[11px] text-slate-900 outline-none focus:border-indigo-500 focus:bg-white"
                  />
                </div>
              ))}
            </div>
          </div>

          {/* Orientation (ov_degrees) */}
          <div>
            <p className="font-mono text-[9.5px] font-semibold tracking-wider text-slate-500 uppercase">
              Orientation (ov_degrees)
            </p>
            <div className="mt-1 grid grid-cols-4 gap-1.5">
              {(
                [
                  { key: "x" as const, label: "OX" },
                  { key: "y" as const, label: "OY" },
                  { key: "z" as const, label: "OZ" },
                  { key: "th" as const, label: "θ°" },
                ] as const
              ).map(({ key, label }) => (
                <div
                  key={key}
                  className="rounded-xl border border-slate-200 bg-white px-2 py-1.5"
                >
                  <label
                    htmlFor={`frame-ov-${key}-${component.id}`}
                    className="block font-mono text-[9.5px] font-semibold text-slate-500"
                  >
                    {label}
                  </label>
                  <input
                    id={`frame-ov-${key}-${component.id}`}
                    aria-label={`Frame orientation ${key}`}
                    type="number"
                    step={key === "th" ? 5 : 0.1}
                    value={currentFrame.orientation.value[key]}
                    onChange={(event) => {
                      const n = Number(event.target.value);
                      if (!Number.isFinite(n)) return;
                      const nextVal = {
                        ...currentFrame.orientation.value,
                        [key]: n,
                      };
                      if (nextVal.x === 0 && nextVal.y === 0 && nextVal.z === 0) return;
                      commitFrame({
                        ...currentFrame,
                        orientation: {
                          type: "ov_degrees",
                          value: nextVal,
                        },
                      });
                    }}
                    className="mt-0.5 w-full rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[11px] text-slate-900 outline-none focus:border-indigo-500 focus:bg-white"
                  />
                </div>
              ))}
            </div>
          </div>

          {/* Optional Collision Geometry (Box / Sphere / Capsule in mm) */}
          <div className="space-y-2 rounded-xl border border-slate-200/80 bg-white p-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-slate-700">
                <Box className="h-3 w-3 text-indigo-600" aria-hidden="true" />
                Collision Geometry (mm)
              </span>
              <select
                aria-label="Frame geometry shape"
                value={geometryKind}
                onChange={(event) =>
                  handleGeometryKindChange(event.target.value as GeometryKind)
                }
                className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[10.5px] text-slate-800 outline-none focus:border-indigo-500"
              >
                <option value="none">None</option>
                <option value="box">Box</option>
                <option value="sphere">Sphere</option>
                <option value="capsule">Capsule</option>
              </select>
            </div>

            {currentFrame.geometry?.type === "box" && (
              <div className="grid grid-cols-3 gap-2">
                {(["x", "y", "z"] as const).map((dim) => (
                  <div key={dim}>
                    <label
                      htmlFor={`frame-geom-${dim}-${component.id}`}
                      className="block font-mono text-[9.5px] text-slate-500 uppercase"
                    >
                      {dim} (mm)
                    </label>
                    <input
                      id={`frame-geom-${dim}-${component.id}`}
                      type="number"
                      min={1}
                      step={5}
                      value={currentFrame.geometry?.[dim] ?? 80}
                      onChange={(event) => {
                        const n = Number(event.target.value);
                        if (!Number.isFinite(n) || n <= 0) return;
                        commitFrame({
                          ...currentFrame,
                          geometry: {
                            ...currentFrame.geometry!,
                            [dim]: n,
                          },
                        });
                      }}
                      className="mt-0.5 w-full rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[11px] text-slate-900"
                    />
                  </div>
                ))}
              </div>
            )}

            {currentFrame.geometry?.type === "sphere" && (
              <div>
                <label
                  htmlFor={`frame-geom-r-${component.id}`}
                  className="block font-mono text-[9.5px] text-slate-500"
                >
                  Radius r (mm)
                </label>
                <input
                  id={`frame-geom-r-${component.id}`}
                  type="number"
                  min={1}
                  step={5}
                  value={currentFrame.geometry.r ?? 60}
                  onChange={(event) => {
                    const n = Number(event.target.value);
                    if (!Number.isFinite(n) || n <= 0) return;
                    commitFrame({
                      ...currentFrame,
                      geometry: { type: "sphere", r: n },
                    });
                  }}
                  className="mt-0.5 w-full rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[11px] text-slate-900"
                />
              </div>
            )}

            {currentFrame.geometry?.type === "capsule" && (
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label
                    htmlFor={`frame-geom-cap-r-${component.id}`}
                    className="block font-mono text-[9.5px] text-slate-500"
                  >
                    Radius r (mm)
                  </label>
                  <input
                    id={`frame-geom-cap-r-${component.id}`}
                    type="number"
                    min={1}
                    step={5}
                    value={currentFrame.geometry.r ?? 35}
                    onChange={(event) => {
                      const n = Number(event.target.value);
                      if (!Number.isFinite(n) || n <= 0) return;
                      commitFrame({
                        ...currentFrame,
                        geometry: {
                          type: "capsule",
                          r: n,
                          l: currentFrame.geometry?.l ?? 160,
                        },
                      });
                    }}
                    className="mt-0.5 w-full rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[11px] text-slate-900"
                  />
                </div>
                <div>
                  <label
                    htmlFor={`frame-geom-cap-l-${component.id}`}
                    className="block font-mono text-[9.5px] text-slate-500"
                  >
                    Length l (mm)
                  </label>
                  <input
                    id={`frame-geom-cap-l-${component.id}`}
                    type="number"
                    min={1}
                    step={5}
                    value={currentFrame.geometry.l ?? 160}
                    onChange={(event) => {
                      const n = Number(event.target.value);
                      if (!Number.isFinite(n) || n <= 0) return;
                      commitFrame({
                        ...currentFrame,
                        geometry: {
                          type: "capsule",
                          r: currentFrame.geometry?.r ?? 35,
                          l: n,
                        },
                      });
                    }}
                    className="mt-0.5 w-full rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[11px] text-slate-900"
                  />
                </div>
              </div>
            )}

            <p className="text-[10px] text-slate-500">
              3D Scene and Motion Planner both read this exact Frame &amp; Geometry data.
            </p>
          </div>
        </div>
      ) : (
        /* JSON Mode (Exact Viam-style editable Frame JSON block) */
        <div className="overflow-hidden rounded-xl border border-slate-800 bg-[#0d1117]">
          <div className="flex items-center justify-between gap-2 border-b border-slate-800 bg-[#161b22] px-3 py-1.5">
            <span className="font-mono text-[10px] font-semibold text-slate-200">
              {component.id}.frame.json
            </span>
            <div className="flex items-center gap-1.5">
              <span
                className={`rounded px-1.5 py-0.5 font-mono text-[9.5px] font-semibold ${
                  jsonValidation.ok
                    ? "bg-emerald-500/15 text-emerald-300"
                    : "bg-rose-500/20 text-rose-300"
                }`}
              >
                {jsonValidation.ok ? (jsonDirty ? "Unsaved" : "Valid") : "Error"}
              </span>
              <button
                type="button"
                title="Reset frame JSON"
                onClick={() => {
                  setJsonDraft(formatFrameJson(currentFrame));
                  setJsonDirty(false);
                }}
                className="rounded p-0.5 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <RotateCcw className="h-3 w-3" aria-hidden="true" />
              </button>
            </div>
          </div>

          <textarea
            aria-label="Component frame JSON editor"
            spellCheck={false}
            rows={9}
            value={jsonDraft}
            onChange={(event) => {
              setJsonDraft(event.target.value);
              setJsonDirty(true);
            }}
            className="w-full resize-y bg-[#0d1117] px-3 py-2 font-mono text-[11px] leading-relaxed text-[#e6edf3] outline-none"
          />

          {!jsonValidation.ok && (
            <p className="border-t border-rose-500/30 bg-rose-950/50 px-3 py-1.5 font-mono text-[10px] text-rose-300">
              {jsonValidation.error}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 border-t border-slate-800 bg-[#161b22] px-3 py-2">
            <button
              type="button"
              disabled={!jsonValidation.ok || !jsonDirty}
              onClick={() => {
                if (!jsonValidation.ok) return;
                commitFrame(jsonValidation.value);
              }}
              className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1 text-[10.5px] font-semibold text-white transition hover:bg-indigo-500 disabled:bg-slate-800 disabled:text-slate-500"
            >
              <Check className="h-3 w-3" aria-hidden="true" />
              Apply Frame JSON
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
