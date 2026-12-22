import { useMemo, useState } from "react";
import {
  AlertOctagon,
  ArrowRight,
  Check,
  Copy,
  Download,
  Filter,
  History,
  Search,
  Trash2,
  X,
} from "lucide-react";
import {
  classifyFault,
  type StructuredLogRecord,
} from "@hiyelx/telemetry";
import { StatusBadge, studioButtonClass, studioCardClass } from "@hiyelx/ui";

export function DiagnosticsView({
  logs,
  onClearLogs,
  onOpenOperate,
  onOpenReplay,
}: {
  readonly logs: readonly StructuredLogRecord[];
  readonly onClearLogs?: () => void;
  readonly onOpenOperate?: () => void;
  readonly onOpenReplay?: () => void;
}) {
  const [levelFilter, setLevelFilter] = useState<"ALL" | StructuredLogRecord["level"]>("ALL");
  const [correlationFilter, setCorrelationFilter] = useState("");
  const [query, setQuery] = useState("");
  const [copiedJsonl, setCopiedJsonl] = useState(false);

  const levelCounts = useMemo(() => {
    let error = 0;
    let warning = 0;
    let info = 0;
    let debug = 0;
    for (const entry of logs) {
      if (entry.level === "ERROR") error += 1;
      else if (entry.level === "WARNING") warning += 1;
      else if (entry.level === "INFO") info += 1;
      else debug += 1;
    }
    return { ALL: logs.length, ERROR: error, WARNING: warning, INFO: info, DEBUG: debug };
  }, [logs]);

  const filteredLogs = useMemo(() => {
    const q = query.trim().toLowerCase();
    const corr = correlationFilter.trim().toLowerCase();
    return logs.filter((entry) => {
      if (levelFilter !== "ALL" && entry.level !== levelFilter) return false;
      if (corr.length > 0 && !entry.correlation_id.toLowerCase().includes(corr)) return false;
      if (q.length > 0) {
        const hay =
          `${entry.source} ${entry.message} ${entry.fault_code ?? ""} ${entry.correlation_id}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [logs, levelFilter, correlationFilter, query]);

  const activeFaults = useMemo(() => {
    const seen = new Set<string>();
    const list: { record: StructuredLogRecord; diagnosis: ReturnType<typeof classifyFault> }[] = [];
    for (const entry of logs) {
      if (!entry.fault_code && entry.level !== "ERROR" && entry.level !== "WARNING") continue;
      const diagnosis = classifyFault(entry.fault_code ?? entry.message);
      const key = `${diagnosis.faultCode}:${entry.correlation_id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      list.push({ record: entry, diagnosis });
    }
    return list;
  }, [logs]);

  function buildJsonl(): string {
    return filteredLogs.map((entry) => JSON.stringify(entry)).join("\n");
  }

  function handleCopyJsonl() {
    if (filteredLogs.length === 0) return;
    void navigator.clipboard?.writeText(buildJsonl());
    setCopiedJsonl(true);
    setTimeout(() => setCopiedJsonl(false), 1400);
  }

  function handleExportJsonl() {
    if (filteredLogs.length === 0) return;
    if (typeof window === "undefined" || typeof URL.createObjectURL !== "function") return;
    const blob = new Blob([buildJsonl() + "\n"], { type: "application/x-ndjson;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `hiyelx_diagnostics_${new Date().toISOString().replace(/[:.]/g, "-")}.jsonl`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <section
      aria-label="Diagnostics and Debugging"
      className="flex min-h-0 flex-1 flex-col overflow-hidden bg-[#f4f5f6] text-xs text-[#111317]"
    >
      {/* Top Bar */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[#e2e5e9] bg-white px-5 py-2.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <AlertOctagon className="h-4 w-4 text-[#2563eb]" aria-hidden="true" />
          <span className="text-xs font-semibold text-[#111317]">Diagnostics</span>
          <span className="text-slate-300">·</span>
          <span className="font-mono text-[10.5px] text-slate-500 tabular-nums">
            {filteredLogs.length === logs.length
              ? `${logs.length} event${logs.length === 1 ? "" : "s"}`
              : `${filteredLogs.length} / ${logs.length} events`}
          </span>
          <StatusBadge tone={activeFaults.length > 0 ? "error" : "success"}>
            {activeFaults.length > 0
              ? `${activeFaults.length} active fault${activeFaults.length === 1 ? "" : "s"}`
              : "No active faults"}
          </StatusBadge>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            aria-label="Copy diagnostics JSONL"
            disabled={filteredLogs.length === 0}
            onClick={handleCopyJsonl}
            className={studioButtonClass("secondary", "xs")}
          >
            {copiedJsonl ? (
              <Check className="h-3 w-3 text-emerald-600" aria-hidden="true" />
            ) : (
              <Copy className="h-3 w-3" aria-hidden="true" />
            )}
            {copiedJsonl ? "Copied" : "Copy JSONL"}
          </button>
          <button
            type="button"
            aria-label="Export diagnostics JSONL"
            disabled={filteredLogs.length === 0}
            onClick={handleExportJsonl}
            className={studioButtonClass("secondary", "xs")}
          >
            <Download className="h-3 w-3" aria-hidden="true" />
            Export JSONL
          </button>
          {onClearLogs && logs.length > 0 && (
            <button
              type="button"
              aria-label="Clear diagnostic logs"
              onClick={onClearLogs}
              className={studioButtonClass("ghost", "xs")}
            >
              <Trash2 className="h-3 w-3" aria-hidden="true" />
              Clear
            </button>
          )}
        </div>
      </div>

      {/* Main Two-Column Surface */}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 p-4 lg:grid-cols-12">
        {/* Left Structured Log Stream */}
        <div className={studioCardClass(false, "flex min-h-0 flex-col overflow-hidden lg:col-span-7")}>
          <div className="shrink-0 space-y-2 border-b border-[#eceef1] bg-[#fafafa] p-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-[160px] flex-1">
                <Search
                  className="pointer-events-none absolute top-2 left-2.5 h-3.5 w-3.5 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  aria-label="Search structured logs"
                  type="text"
                  className="w-full rounded-lg border border-[#e2e5e9] bg-white py-1.5 pr-3 pl-8 text-xs text-[#111317] placeholder:text-slate-400 focus:border-[#2563eb] focus:outline-none"
                  placeholder="Search message, source, fault code..."
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
              </div>

              <div className="relative flex items-center">
                <input
                  aria-label="Filter by correlation ID"
                  type="text"
                  className="w-40 rounded-lg border border-[#e2e5e9] bg-white py-1.5 pr-6 pl-2.5 font-mono text-[11px] text-[#111317] placeholder:text-slate-400 focus:border-[#2563eb] focus:outline-none"
                  placeholder="Correlation-ID"
                  value={correlationFilter}
                  onChange={(event) => setCorrelationFilter(event.target.value)}
                />
                {correlationFilter && (
                  <button
                    type="button"
                    aria-label="Clear correlation ID filter"
                    onClick={() => setCorrelationFilter("")}
                    className="absolute right-1.5 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                  >
                    <X className="h-3 w-3" aria-hidden="true" />
                  </button>
                )}
              </div>

              <div className="inline-flex items-center gap-1">
                <Filter className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                <select
                  aria-label="Filter by log level"
                  className="rounded-lg border border-[#e2e5e9] bg-white px-2 py-1.5 font-mono text-[11px] text-[#111317] focus:border-[#2563eb] focus:outline-none"
                  value={levelFilter}
                  onChange={(event) =>
                    setLevelFilter(event.target.value as "ALL" | StructuredLogRecord["level"])
                  }
                >
                  {(["ALL", "ERROR", "WARNING", "INFO", "DEBUG"] as const).map((lvl) => (
                    <option key={lvl} value={lvl}>
                      {lvl} ({levelCounts[lvl]})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Quick Level Pill Strip */}
            <div role="group" aria-label="Diagnostic severity pills" className="flex flex-wrap items-center gap-1">
              {(["ALL", "ERROR", "WARNING", "INFO", "DEBUG"] as const).map((lvl) => {
                const count = levelCounts[lvl];
                const active = levelFilter === lvl;
                return (
                  <button
                    key={lvl}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setLevelFilter(lvl)}
                    className={`rounded-md px-2 py-0.5 font-mono text-[9.5px] font-semibold transition ${
                      active
                        ? lvl === "ERROR"
                          ? "bg-rose-600 text-white"
                          : lvl === "WARNING"
                            ? "bg-amber-600 text-white"
                            : "bg-[#111317] text-white"
                        : lvl === "ERROR" && count > 0
                          ? "bg-rose-50 text-rose-700 hover:bg-rose-100"
                          : lvl === "WARNING" && count > 0
                            ? "bg-amber-50 text-amber-800 hover:bg-amber-100"
                            : "bg-white text-slate-600 hover:bg-slate-100"
                    }`}
                  >
                    {lvl} · {count}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3 font-mono text-[11px]">
            {filteredLogs.length === 0 ? (
              <div className="flex h-full min-h-[180px] flex-col items-center justify-center rounded-xl border border-dashed border-[#d6dae0] bg-[#fafafa] p-6 text-center font-sans text-slate-500">
                <p className="text-xs font-medium text-slate-700">
                  {logs.length === 0
                    ? "No diagnostic events recorded yet."
                    : "No structured logs match the active filters."}
                </p>
                <p className="mt-1 text-[11px] text-slate-400">
                  Safe stops, collision blocks, Runtime faults, and Replay correlations appear here automatically.
                </p>
              </div>
            ) : (
              <ul className="space-y-2">
                {filteredLogs.map((entry, idx) => {
                  const levelTone =
                    entry.level === "ERROR"
                      ? "border-rose-200 bg-rose-50/40"
                      : entry.level === "WARNING"
                        ? "border-amber-200 bg-amber-50/40"
                        : "border-[#e2e5e9] bg-[#fafafa]/70";
                  const levelBadge =
                    entry.level === "ERROR"
                      ? "bg-rose-100 text-rose-800"
                      : entry.level === "WARNING"
                        ? "bg-amber-100 text-amber-800"
                        : entry.level === "INFO"
                          ? "bg-blue-100 text-blue-800"
                          : "bg-slate-200 text-slate-700";
                  return (
                    <li
                      key={`${entry.sequence_number}-${entry.correlation_id}-${entry.source}-${idx}`}
                      className={`rounded-xl border p-3 ${levelTone}`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-1.5">
                          <span className={`rounded px-1.5 py-0.5 text-[9px] font-bold ${levelBadge}`}>
                            [{entry.level}]
                          </span>
                          <span className="truncate font-semibold text-[#111317]">
                            {entry.source}
                          </span>
                        </div>
                        <button
                          type="button"
                          title="Filter log stream by this correlation ID"
                          className="rounded-md border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10px] font-medium text-[#2563eb] transition hover:bg-blue-100"
                          onClick={() => setCorrelationFilter(entry.correlation_id)}
                        >
                          corr: {entry.correlation_id}
                        </button>
                      </div>
                      <p className="mt-1.5 font-sans text-[11.5px] leading-snug text-slate-800">
                        {entry.message}
                      </p>
                      <p className="mt-1 text-[9.5px] text-slate-400 tabular-nums">
                        seq #{entry.sequence_number} · {entry.timestamp_utc}
                        {entry.fault_code ? ` · fault: ${entry.fault_code}` : ""}
                      </p>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>

        {/* Right Root-Cause Fault Explorer */}
        <div className={studioCardClass(false, "flex min-h-0 flex-col overflow-hidden lg:col-span-5")}>
          <div className="flex shrink-0 items-center justify-between border-b border-[#eceef1] bg-[#fafafa] px-4 py-3">
            <div>
              <p className="font-mono text-[9.5px] font-semibold tracking-wider text-[#2563eb] uppercase">
                Fault Explorer
              </p>
              <h2 className="mt-0.5 text-sm font-semibold tracking-tight text-[#111317]">
                Root-Cause Analysis ({activeFaults.length})
              </h2>
            </div>
            <div className="flex items-center gap-1.5">
              {onOpenReplay && (
                <button
                  type="button"
                  onClick={onOpenReplay}
                  className={studioButtonClass("secondary", "xs")}
                >
                  <History className="h-3 w-3" aria-hidden="true" />
                  Replay
                </button>
              )}
              {onOpenOperate && (
                <button
                  type="button"
                  onClick={onOpenOperate}
                  className={studioButtonClass("secondary", "xs")}
                >
                  Operate
                  <ArrowRight className="h-3 w-3" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4">
            {activeFaults.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#d6dae0] bg-[#fafafa] p-6 text-center text-xs text-slate-500">
                <p className="font-semibold text-slate-700">System Healthy — No Active Faults</p>
                <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
                  Collision blocks, Safe-Stop events, deadline violations, and correlated Replay
                  incidents automatically generate guided root-cause cards here.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {activeFaults.map(({ record, diagnosis }) => (
                  <article
                    key={`${diagnosis.faultCode}-${record.correlation_id}`}
                    className="rounded-xl border border-rose-200/90 bg-white p-3.5 text-xs shadow-2xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-rose-900">
                        <AlertOctagon className="h-4 w-4 shrink-0 text-rose-600" aria-hidden="true" />
                        {diagnosis.title}
                      </span>
                      <StatusBadge tone={diagnosis.severity === "error" ? "error" : "warning"}>
                        {diagnosis.faultCode}
                      </StatusBadge>
                    </div>
                    <p className="mt-1.5 font-mono text-[10px] text-slate-500">
                      source: {record.source} · correlation: {record.correlation_id}
                    </p>

                    <div className="mt-2.5 rounded-lg border border-[#eceef1] bg-[#fafafa] p-2.5">
                      <p className="font-mono text-[9.5px] font-semibold tracking-wider text-slate-500 uppercase">
                        Likely causes
                      </p>
                      <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[11px] text-slate-700">
                        {diagnosis.likelyCauses.map((cause, idx) => (
                          <li key={idx}>{cause}</li>
                        ))}
                      </ul>
                    </div>

                    <div className="mt-2 rounded-lg border border-emerald-200/70 bg-emerald-50/50 p-2.5">
                      <p className="font-mono text-[9.5px] font-semibold tracking-wider text-emerald-800 uppercase">
                        Recommended checks
                      </p>
                      <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[11px] text-emerald-900">
                        {diagnosis.recommendedChecks.map((check, idx) => (
                          <li key={idx}>{check}</li>
                        ))}
                      </ul>
                    </div>

                    <div className="mt-2.5 flex flex-wrap items-center justify-end gap-1.5 border-t border-[#eceef1] pt-2">
                      <button
                        type="button"
                        onClick={() => setCorrelationFilter(record.correlation_id)}
                        className={studioButtonClass("ghost", "xs")}
                      >
                        Filter Logs
                      </button>
                      {onOpenOperate && (
                        <button
                          type="button"
                          onClick={onOpenOperate}
                          className={studioButtonClass("secondary", "xs")}
                        >
                          Inspect in Operate
                          <ArrowRight className="h-3 w-3" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
