import { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Code2,
  Compass,
  Copy,
  Download,
  Layers,
  Play,
  Plus,
  Sparkles,
} from "lucide-react";
import type { LiveWorldObject } from "@hiyelx/api-client";
import {
  generateHiyelxProgramCode,
  getCortexSamplePrompts,
  type CortexMissingEntitySuggestion,
  type CortexPlanResult,
  type KinematicChainSpec,
  type MotionTaskStep,
  type RobotArchetype,
} from "@hiyelx/kinematics-engine";
import { studioButtonClass, studioCardClass } from "@hiyelx/ui";
import type { SharedSimulationScene } from "../simulation/sceneTypes.ts";
import { getSceneZones } from "../simulation/sceneTypes.ts";

export interface PraxisPlannerPanelProps {
  readonly archetype: RobotArchetype;
  readonly chain: KinematicChainSpec;
  readonly machineName: string;
  readonly targetFrameId: string;
  readonly scene: SharedSimulationScene;
  readonly liveWorldObjects: readonly LiveWorldObject[];
  readonly steps: readonly MotionTaskStep[];
  readonly prompt: string;
  readonly lastResult: CortexPlanResult | null;
  readonly onChangePrompt: (next: string) => void;
  readonly onCompileAndRun: (promptOverride?: string) => void;
  readonly onAddMissingEntity?: (entity: CortexMissingEntitySuggestion) => void;
  readonly onOpenBuilderEnvironment?: () => void;
}

function slugifyFilename(raw: string): string {
  return (
    raw
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 42) || "praxis-task"
  );
}

/**
 * Compiles a HIYELX Praxis (SI) plan or active waypoint sequence into runnable
 * standard `HiyelxProgram` Python SDK code (compatible with `uv run python ...`).
 */
export function compilePraxisPythonProgram(params: {
  readonly machineName: string;
  readonly archetype: RobotArchetype;
  readonly chain: KinematicChainSpec;
  readonly targetFrameId: string;
  readonly prompt: string;
  readonly planResult: CortexPlanResult | null;
  readonly steps: readonly MotionTaskStep[];
  readonly scene: SharedSimulationScene;
}): string {
  const { machineName, archetype, chain, targetFrameId, prompt, planResult, steps, scene } = params;
  const effectiveSteps = planResult && planResult.steps.length > 0 ? planResult.steps : steps;
  const cleanPrompt = prompt.trim() || "HIYELX Praxis spatial motion task";

  return generateHiyelxProgramCode({
    machineName,
    chain,
    steps: effectiveSteps,
    archetype,
    targetFrameId,
    programName: `${machineName}-praxis`,
    intentSummary: cleanPrompt,
    preferCartesian: true,
    workpieces: scene.workpieces.map((wp) => ({
      id: wp.id,
      position: wp.position,
      sizeM: wp.sizeM,
      ...(wp.sizeXyz ? { sizeXyz: wp.sizeXyz } : {}),
      color: wp.color,
      label: wp.name,
      shape: wp.shape,
    })),
  });
}

/**
 * HIYELX Praxis — Spatial Intelligence (SI) Motion Planner & Code Generator.
 * Translates natural-language intent into 50 Hz collision-checked trajectories and
 * runnable `HiyelxProgram` Python code grounded in Configure's Working Environment.
 */
export function PraxisPlannerPanel({
  archetype,
  chain,
  machineName,
  targetFrameId,
  scene,
  liveWorldObjects,
  steps,
  prompt,
  lastResult,
  onChangePrompt,
  onCompileAndRun,
  onAddMissingEntity,
  onOpenBuilderEnvironment,
}: PraxisPlannerPanelProps) {
  const [copiedCode, setCopiedCode] = useState(false);
  const [codeExpanded, setCodeExpanded] = useState(true);

  const samplePrompts = useMemo(() => getCortexSamplePrompts(archetype), [archetype]);
  const sceneZones = useMemo(() => getSceneZones(scene), [scene]);

  const compiledPython = useMemo(
    () =>
      compilePraxisPythonProgram({
        machineName,
        archetype,
        chain,
        targetFrameId,
        prompt,
        planResult: lastResult,
        steps,
        scene,
      }),
    [machineName, archetype, chain, targetFrameId, prompt, lastResult, steps, scene],
  );

  function handleCopyCode() {
    void navigator.clipboard?.writeText(compiledPython);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 1500);
  }

  function handleDownloadCode() {
    if (typeof window === "undefined" || typeof URL.createObjectURL !== "function") return;
    const blob = new Blob([compiledPython], { type: "text/x-python;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${slugifyFilename(machineName)}_praxis.py`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div aria-label="HIYELX Praxis Spatial Intelligence Planner" className="space-y-3">
      {/* Brand Header Card */}
      <div className="rounded-xl border border-indigo-200/80 bg-gradient-to-br from-slate-950 via-[#111827] to-[#1e1b4b] p-3 text-white shadow-xs">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-white/10 text-sky-300 ring-1 ring-white/15">
              <Compass className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <div className="flex items-center gap-1.5">
                <h3 className="text-[12px] font-bold tracking-tight text-white">HIYELX Praxis</h3>
                <span className="rounded bg-sky-500/20 px-1.5 py-0.5 font-mono text-[8.5px] font-semibold tracking-wider text-sky-300 uppercase">
                  HIYELX SI
                </span>
              </div>
              <p className="font-mono text-[9.5px] text-slate-300">
                Spatial Intent → 50 Hz Motion &amp; Python Code
              </p>
            </div>
          </div>
          <span className="shrink-0 rounded-full border border-emerald-400/30 bg-emerald-500/15 px-2 py-0.5 font-mono text-[8.5px] font-semibold text-emerald-300">
            LOCAL SI
          </span>
        </div>

        {/* Grounded Environment Context Strip (Single Source of Truth in Configure) */}
        <div className="mt-2.5 flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 font-mono text-[9.5px] text-slate-300">
          <span className="inline-flex min-w-0 items-center gap-1.5 truncate">
            <Layers className="h-3 w-3 shrink-0 text-sky-400" aria-hidden="true" />
            <span className="truncate">
              {scene.workpieces.length + liveWorldObjects.length} obj · {sceneZones.length} zones ·{" "}
              {scene.obstacles.length} obs
            </span>
          </span>
          {onOpenBuilderEnvironment && (
            <button
              type="button"
              onClick={onOpenBuilderEnvironment}
              className="inline-flex shrink-0 items-center gap-0.5 text-sky-300 transition hover:text-white"
            >
              Configure
              <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* Natural Language Motion Prompt */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onCompileAndRun();
        }}
        className={studioCardClass(false, "space-y-2 p-3")}
      >
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor="hiyelx-praxis-prompt"
            className="font-mono text-[9.5px] font-semibold tracking-wider text-slate-500 uppercase"
          >
            Motion Intent (TR / EN)
          </label>
          <span className="font-mono text-[9px] text-slate-400">⌘↵ to plan</span>
        </div>
        <textarea
          id="hiyelx-praxis-prompt"
          aria-label="HIYELX Praxis task instruction"
          rows={3}
          value={prompt}
          onChange={(e) => onChangePrompt(e.target.value)}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
              e.preventDefault();
              onCompileAndRun();
            }
          }}
          placeholder='e.g. "Mavi küpü al yeşil alana bırak" or "Pick the blue cube and place it in the green zone"'
          className="w-full resize-none rounded-lg border border-[#d6dae0] bg-[#fafafa] p-2 text-[11px] leading-relaxed text-[#111317] outline-none transition focus:border-[#2563eb] focus:bg-white"
        />
        <button
          type="submit"
          className={studioButtonClass("primary", "sm", "w-full font-semibold")}
        >
          <Play className="h-3.5 w-3.5" aria-hidden="true" />
          Plan Motion &amp; Generate Python
        </button>
      </form>

      {/* Quick Archetype Prompts */}
      <div className={studioCardClass(false, "space-y-2 p-3")}>
        <span className="inline-flex items-center gap-1 font-mono text-[9.5px] font-semibold tracking-wider text-slate-500 uppercase">
          <Sparkles className="h-3 w-3 text-[#2563eb]" aria-hidden="true" />
          Quick Spatial Tasks
        </span>
        <div className="space-y-1.5">
          {samplePrompts.map((sample) => (
            <button
              key={sample.label}
              type="button"
              onClick={() => {
                onChangePrompt(sample.prompt);
                onCompileAndRun(sample.prompt);
              }}
              className="flex w-full flex-col rounded-lg border border-[#e2e5e9] bg-[#fafafa] px-2.5 py-1.5 text-left transition hover:border-[#2563eb]/50 hover:bg-blue-50/40"
            >
              <span className="font-mono text-[9px] font-semibold text-[#2563eb]">
                {sample.label}
              </span>
              <span className="mt-0.5 text-[10.5px] leading-snug text-slate-700">
                {sample.prompt}
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* Compiled Spatial Plan Steps */}
      {lastResult && (
        <div
          aria-label="HIYELX Praxis plan result"
          className={studioCardClass(false, "space-y-2 p-3")}
        >
          <div className="flex items-center justify-between gap-2">
            <span
              className={`inline-flex items-center gap-1 font-mono text-[10px] font-semibold ${
                lastResult.ok ? "text-emerald-700" : "text-amber-700"
              }`}
            >
              {lastResult.ok ? (
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              ) : (
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              )}
              {lastResult.ok ? "50 Hz Plan Compiled" : "Environment Missing Item"}
            </span>
            <span className="font-mono text-[9.5px] text-slate-400">
              {lastResult.steps.length} steps
            </span>
          </div>
          <p className="text-[10.5px] leading-snug text-slate-600">{lastResult.summary}</p>

          {lastResult.actions.length > 0 && (
            <ol aria-label="Praxis compiled actions" className="space-y-1.5">
              {lastResult.actions.map((act) => (
                <li
                  key={act.index}
                  className={`rounded-lg border px-2.5 py-1.5 text-[10.5px] ${
                    act.status === "ready"
                      ? "border-emerald-200/80 bg-emerald-50/40 text-slate-800"
                      : act.status === "warning"
                        ? "border-amber-200 bg-amber-50/50 text-amber-950"
                        : "border-rose-200 bg-rose-50/50 text-rose-950"
                  }`}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="font-semibold">
                      {act.index}. {act.summary}
                    </span>
                    <span className="shrink-0 rounded bg-white/80 px-1.5 py-0.5 font-mono text-[8.5px] uppercase">
                      {act.intent.replace(/_/g, " ")}
                    </span>
                  </div>
                  {act.detail && <p className="mt-0.5 text-[10px] opacity-80">{act.detail}</p>}
                </li>
              ))}
            </ol>
          )}

          {lastResult.missingEntities.length > 0 && onAddMissingEntity && (
            <div className="space-y-1.5 border-t border-[#eceef1] pt-2">
              <p className="font-mono text-[9px] font-semibold tracking-wider text-rose-700 uppercase">
                Quick-Add to Working Environment
              </p>
              <div className="flex flex-wrap gap-1.5">
                {lastResult.missingEntities.map((item) => (
                  <button
                    key={`${item.kind}-${item.colorName}-${item.shape}`}
                    type="button"
                    onClick={() => onAddMissingEntity(item)}
                    className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2 py-1 text-[10px] font-semibold text-blue-800 transition hover:bg-[#2563eb] hover:text-white"
                  >
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: item.colorHex }}
                    />
                    <Plus className="h-3 w-3" aria-hidden="true" />
                    Add {item.label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Generated HiyelxProgram Python Code Card */}
      <div
        aria-label="HIYELX Praxis generated Python code"
        className={studioCardClass(false, "overflow-hidden")}
      >
        <div className="flex items-center justify-between gap-2 border-b border-[#eceef1] bg-[#fafafa] px-3 py-2">
          <button
            type="button"
            onClick={() => setCodeExpanded((v) => !v)}
            className="inline-flex items-center gap-1.5 font-mono text-[9.5px] font-semibold tracking-wider text-slate-600 uppercase hover:text-[#111317]"
          >
            <Code2 className="h-3.5 w-3.5 text-[#2563eb]" aria-hidden="true" />
            Generated HiyelxProgram
          </button>
          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label="Copy Praxis Python code"
              onClick={handleCopyCode}
              className="inline-flex items-center gap-1 rounded border border-[#e2e5e9] bg-white px-1.5 py-0.5 font-mono text-[9px] font-semibold text-slate-700 transition hover:border-[#2563eb] hover:text-[#2563eb]"
            >
              {copiedCode ? (
                <Check className="h-2.5 w-2.5 text-emerald-600" aria-hidden="true" />
              ) : (
                <Copy className="h-2.5 w-2.5" aria-hidden="true" />
              )}
              {copiedCode ? "Copied" : "Copy"}
            </button>
            <button
              type="button"
              aria-label="Download Praxis Python file"
              title="Download runnable .py script"
              onClick={handleDownloadCode}
              className="inline-flex items-center gap-1 rounded border border-[#e2e5e9] bg-white px-1.5 py-0.5 font-mono text-[9px] font-semibold text-slate-700 transition hover:border-[#111317] hover:text-[#111317]"
            >
              <Download className="h-2.5 w-2.5" aria-hidden="true" />
              .py
            </button>
          </div>
        </div>
        {codeExpanded && (
          <pre className="max-h-56 overflow-auto bg-[#0f172a] p-2.5 font-mono text-[9.5px] leading-relaxed text-slate-100">
            <code>{compiledPython}</code>
          </pre>
        )}
      </div>
    </div>
  );
}
