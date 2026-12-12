import { useMemo } from "react";
import {
  AlertTriangle,
  BrainCircuit,
  CheckCircle2,
  Play,
  Plus,
  Sparkles,
  Wand2,
} from "lucide-react";
import {
  getCortexSamplePrompts,
  type CortexMissingEntitySuggestion,
  type CortexPlanResult,
  type RobotArchetype,
} from "@hiyelx/kinematics-engine";

export function CortexPlannerPanel({
  archetype,
  prompt,
  onChangePrompt,
  lastResult,
  onCompileAndRun,
  onAddMissingEntity,
}: {
  readonly archetype: RobotArchetype;
  readonly prompt: string;
  readonly onChangePrompt: (next: string) => void;
  readonly lastResult: CortexPlanResult | null;
  readonly onCompileAndRun: (promptOverride?: string) => void;
  readonly onAddMissingEntity: (entity: CortexMissingEntitySuggestion) => void;
}) {
  const samplePrompts = useMemo(() => getCortexSamplePrompts(archetype), [archetype]);

  return (
    <div aria-label="HIYELX Cortex VLA Task Planner" className="space-y-3">
      {/* Header Banner */}
      <div className="rounded-2xl border border-indigo-200/80 bg-gradient-to-br from-indigo-50/80 via-white to-blue-50/60 p-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <div className="grid h-6 w-6 place-items-center rounded-lg bg-slate-950 text-blue-400">
              <BrainCircuit className="h-3.5 w-3.5" aria-hidden="true" />
            </div>
            <div>
              <h3 className="text-[11.5px] font-bold tracking-tight text-slate-950">
                HIYELX Cortex
              </h3>
              <p className="font-mono text-[9px] text-indigo-700">
                Local-First VLA · TR / EN Task Planner
              </p>
            </div>
          </div>
          <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-mono text-[9px] font-semibold text-emerald-700">
            OFFLINE
          </span>
        </div>
        <p className="mt-1.5 text-[10.5px] leading-relaxed text-slate-600">
          Write multi-step commands in <strong>Turkish</strong> or <strong>English</strong> using
          live objects &amp; colored zones in your Working Environment.
        </p>
      </div>

      {/* Prompt Input Box */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onCompileAndRun();
        }}
        className="space-y-2"
      >
        <label htmlFor="hiyelx-cortex-prompt" className="block text-[10.5px] font-semibold text-slate-700">
          Task Instruction
        </label>
        <textarea
          id="hiyelx-cortex-prompt"
          aria-label="HIYELX Cortex task instruction"
          rows={3}
          value={prompt}
          onChange={(e) => onChangePrompt(e.target.value)}
          placeholder='e.g. "Mavi küpü al yeşil alana bırak, ardından kırmızı silindiri al mor alana bırak"'
          className="w-full resize-none rounded-xl border border-slate-200 bg-white p-2.5 text-[11.5px] leading-relaxed text-slate-900 shadow-2xs outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15"
        />
        <button
          type="submit"
          className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-slate-950 px-3 py-2 text-[11.5px] font-semibold text-white shadow-xs transition hover:bg-blue-600"
        >
          <Play className="h-3.5 w-3.5" aria-hidden="true" />
          Compile &amp; Run with HIYELX Cortex
        </button>
      </form>

      {/* Quick Example Prompts tailored to active robot archetype */}
      <div className="space-y-1.5">
        <span className="inline-flex items-center gap-1 font-mono text-[9.5px] font-semibold tracking-wider text-slate-400 uppercase">
          <Sparkles className="h-3 w-3 text-blue-500" aria-hidden="true" />
          Quick Prompts
        </span>
        <div className="space-y-1">
          {samplePrompts.map((sample) => (
            <button
              key={sample.label}
              type="button"
              onClick={() => {
                onChangePrompt(sample.prompt);
                onCompileAndRun(sample.prompt);
              }}
              className="flex w-full flex-col rounded-xl border border-slate-200/80 bg-slate-50/70 px-2.5 py-1.5 text-left transition hover:border-blue-300 hover:bg-blue-50/50"
            >
              <span className="font-mono text-[9.5px] font-semibold text-blue-700">
                {sample.label}
              </span>
              <span className="mt-0.5 text-[10.5px] leading-snug text-slate-700">
                {sample.prompt}
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* Compiled Action Graph & Missing Entity Suggestions */}
      {lastResult && (
        <div
          aria-label="HIYELX Cortex plan result"
          className="space-y-2 rounded-2xl border border-slate-200 bg-white p-3"
        >
          <div className="flex items-start justify-between gap-2">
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
              {lastResult.ok ? "Plan Compiled" : "Needs Scene Setup"}
            </span>
            <span className="font-mono text-[9px] text-slate-400">
              {lastResult.steps.length} steps
            </span>
          </div>
          <p className="text-[10.5px] text-slate-600">{lastResult.summary}</p>

          {/* Visual Action Cards */}
          {lastResult.actions.length > 0 && (
            <ol aria-label="Cortex compiled actions" className="space-y-1.5">
              {lastResult.actions.map((act) => (
                <li
                  key={act.index}
                  className={`rounded-xl border px-2.5 py-2 text-[10.5px] ${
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
                    <span className="rounded bg-white/80 px-1.5 py-0.5 font-mono text-[8.5px] uppercase">
                      {act.intent.replace(/_/g, " ")}
                    </span>
                  </div>
                  {act.detail && (
                    <p className="mt-0.5 text-[10px] opacity-80">{act.detail}</p>
                  )}
                </li>
              ))}
            </ol>
          )}

          {/* 1-Click Missing Entity Quick-Add Buttons */}
          {lastResult.missingEntities.length > 0 && (
            <div className="space-y-1.5 border-t border-slate-100 pt-2">
              <p className="font-mono text-[9.5px] font-semibold text-rose-700 uppercase">
                Quick-Add Missing Scene Items
              </p>
              <div className="flex flex-wrap gap-1.5">
                {lastResult.missingEntities.map((item) => (
                  <button
                    key={`${item.kind}-${item.colorName}-${item.shape}`}
                    type="button"
                    onClick={() => onAddMissingEntity(item)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-[10.5px] font-semibold text-blue-800 transition hover:bg-blue-600 hover:text-white"
                  >
                    <span
                      className="h-2.5 w-2.5 rounded-full border border-white/70"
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

      {/* Adapter Architecture Note */}
      <div className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50/70 px-2.5 py-1.5 font-mono text-[9px] text-slate-500">
        <span className="inline-flex items-center gap-1">
          <Wand2 className="h-3 w-3 text-indigo-500" aria-hidden="true" />
          Backend: {lastResult?.backendId ?? "hiyelx-cortex-local-v1"}
        </span>
        <span>LeRobot v2.1 tag synced</span>
      </div>
    </div>
  );
}
