import { useMemo } from "react";
import { CheckCircle2, GitCompareArrows, RotateCcw } from "lucide-react";
import { computeLineDiff } from "@hiyelx/config-engine";

export function DiffPanel({
  savedYaml,
  workingYaml,
  onDiscardChanges,
}: {
  readonly savedYaml: string;
  readonly workingYaml: string;
  readonly onDiscardChanges?: () => void;
}) {
  const lines = useMemo(() => computeLineDiff(savedYaml, workingYaml), [savedYaml, workingYaml]);
  const addedCount = lines.filter((line) => line.kind === "add").length;
  const removedCount = lines.filter((line) => line.kind === "remove").length;
  const changedCount = addedCount + removedCount;

  return (
    <section
      aria-label="Configuration Diff"
      className="flex min-h-0 flex-1 flex-col bg-[#0d1117] text-slate-100"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-[#161b22] px-5 py-2.5 text-xs">
        <div className="flex items-center gap-2.5">
          <GitCompareArrows className="h-3.5 w-3.5 text-blue-400" aria-hidden="true" />
          <span className="font-mono text-[11px] font-medium text-slate-200">
            Saved disk state ↔ Working robot.yaml
          </span>
          {changedCount === 0 ? (
            <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-300">
              <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
              No unsaved changes
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-semibold">
              <span className="rounded-md bg-emerald-500/15 px-2 py-0.5 text-emerald-300">
                +{addedCount}
              </span>
              <span className="rounded-md bg-rose-500/20 px-2 py-0.5 text-rose-300">
                -{removedCount}
              </span>
              <span className="text-slate-400">({changedCount} changed lines)</span>
            </span>
          )}
        </div>

        {changedCount > 0 && onDiscardChanges && (
          <button
            type="button"
            onClick={onDiscardChanges}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800/80 px-2.5 py-1 text-[11px] font-medium text-slate-200 transition hover:border-rose-500/60 hover:bg-rose-950/60 hover:text-rose-200"
          >
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
            Revert to Saved
          </button>
        )}
      </div>

      {changedCount === 0 ? (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center p-8 text-center">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-emerald-500/25 bg-emerald-500/10 text-emerald-400">
            <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
          </div>
          <p className="mt-3 text-sm font-semibold text-slate-100">Working tree clean</p>
          <p className="mt-1 max-w-sm text-xs text-slate-400">
            <span className="font-mono text-slate-300">robot.yaml</span> matches the last saved disk
            state. Edit parameters in Builder or YAML in Code to preview changes here.
          </p>
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-auto py-2 font-mono text-xs leading-6">
          {lines.map((line, index) => {
            const rowClass =
              line.kind === "add"
                ? "bg-emerald-500/12 text-emerald-200"
                : line.kind === "remove"
                  ? "bg-rose-500/15 text-rose-200"
                  : "text-slate-400";
            const prefix = line.kind === "add" ? "+" : line.kind === "remove" ? "-" : " ";
            const prefixClass =
              line.kind === "add"
                ? "text-emerald-400"
                : line.kind === "remove"
                  ? "text-rose-400"
                  : "text-slate-600";
            return (
              <div key={index} className={`flex gap-3 px-4 py-0.5 ${rowClass}`}>
                <span className="w-8 shrink-0 select-none text-right text-slate-600">
                  {line.oldLine ?? ""}
                </span>
                <span className="w-8 shrink-0 select-none text-right text-slate-600">
                  {line.newLine ?? ""}
                </span>
                <span className={`w-3 shrink-0 select-none font-semibold ${prefixClass}`}>
                  {prefix}
                </span>
                <span className="whitespace-pre">{line.text}</span>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
