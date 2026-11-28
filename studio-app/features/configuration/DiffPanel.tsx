import { useMemo } from "react";
import { GitCompareArrows } from "lucide-react";
import { computeLineDiff } from "@hiyelx/config-engine";

export function DiffPanel({
  savedYaml,
  workingYaml,
}: {
  readonly savedYaml: string;
  readonly workingYaml: string;
}) {
  const lines = useMemo(() => computeLineDiff(savedYaml, workingYaml), [savedYaml, workingYaml]);
  const changedCount = lines.filter((line) => line.kind !== "context").length;

  return (
    <section
      aria-label="Configuration Diff"
      className="flex min-h-0 flex-1 flex-col bg-[#f6f8fb] p-6 text-slate-900"
    >
      <div className="mx-auto flex min-h-0 w-full max-w-5xl flex-1 flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xs">
        <div className="flex items-center justify-between border-b border-slate-200/80 bg-slate-50/80 px-5 py-3 text-xs">
          <span className="inline-flex items-center gap-2 font-mono font-medium text-slate-700">
            <GitCompareArrows className="h-4 w-4 text-blue-600" aria-hidden="true" />
            Saved disk state ↔ Working robot.yaml
          </span>
          <span
            className={`rounded-full border px-2.5 py-0.5 font-medium ${
              changedCount === 0
                ? "border-slate-200 bg-white text-slate-600"
                : "border-amber-200 bg-amber-50 text-amber-700"
            }`}
          >
            {changedCount === 0 ? "No unsaved changes" : `${changedCount} changed lines`}
          </span>
        </div>

        <div className="min-h-0 flex-1 overflow-auto p-3 font-mono text-xs leading-6">
          {lines.map((line, index) => {
            const rowClass =
              line.kind === "add"
                ? "bg-emerald-50 text-emerald-800"
                : line.kind === "remove"
                  ? "bg-rose-50 text-rose-800"
                  : "text-slate-600";
            const prefix = line.kind === "add" ? "+" : line.kind === "remove" ? "-" : " ";
            return (
              <div key={index} className={`flex gap-3 rounded-sm px-2.5 py-0.5 ${rowClass}`}>
                <span className="w-8 shrink-0 text-right text-slate-400">{line.oldLine ?? ""}</span>
                <span className="w-8 shrink-0 text-right text-slate-400">{line.newLine ?? ""}</span>
                <span className="w-3 shrink-0 select-none font-semibold">{prefix}</span>
                <span className="whitespace-pre">{line.text}</span>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
