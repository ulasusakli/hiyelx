import { useMemo, useState } from "react";
import { AlertOctagon, Filter, Search } from "lucide-react";
import {
  classifyFault,
  type StructuredLogRecord,
} from "@hiyelx/telemetry";
import { StatusBadge } from "@hiyelx/ui";

export function DiagnosticsView({
  logs,
}: {
  readonly logs: readonly StructuredLogRecord[];
}) {
  const [levelFilter, setLevelFilter] = useState<"ALL" | StructuredLogRecord["level"]>("ALL");
  const [correlationFilter, setCorrelationFilter] = useState("");
  const [query, setQuery] = useState("");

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

  return (
    <section
      aria-label="Diagnostics and Debugging"
      className="flex min-h-0 flex-1 flex-col bg-[#f6f8fb] text-slate-900"
    >
      <div className="flex items-center justify-between border-b border-slate-200/80 bg-white px-6 py-2.5">
        <div className="flex items-center gap-2.5">
          <AlertOctagon className="h-4 w-4 text-blue-600" aria-hidden="true" />
          <span className="text-xs font-semibold text-slate-900">Diagnostics</span>
          <span className="text-slate-300">·</span>
          <span className="font-mono text-[11px] text-slate-500">
            {logs.length} event{logs.length === 1 ? "" : "s"}
          </span>
        </div>
        <StatusBadge tone={activeFaults.length > 0 ? "error" : "success"}>
          {activeFaults.length > 0
            ? `${activeFaults.length} active fault${activeFaults.length === 1 ? "" : "s"}`
            : "No active faults"}
        </StatusBadge>
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-1 divide-y divide-slate-200/80 lg:grid-cols-12 lg:divide-x lg:divide-y-0">
      <div className="flex min-h-0 flex-col bg-white lg:col-span-7">
        <div className="flex flex-wrap items-center gap-2.5 border-b border-slate-200/80 bg-slate-50/80 p-3.5">
          <div className="relative min-w-[180px] flex-1">
            <Search
              className="pointer-events-none absolute top-2.5 left-3 h-3.5 w-3.5 text-slate-400"
              aria-hidden="true"
            />
            <input
              aria-label="Search structured logs"
              type="text"
              className="w-full rounded-xl border border-slate-200 bg-white py-2 pr-3 pl-9 text-xs text-slate-800 shadow-2xs placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 focus:outline-none"
              placeholder="Search message, source, fault code..."
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>

          <input
            aria-label="Filter by correlation ID"
            type="text"
            className="w-40 rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-800 shadow-2xs placeholder:text-slate-400 focus:border-blue-500 focus:outline-none"
            placeholder="Correlation-ID"
            value={correlationFilter}
            onChange={(event) => setCorrelationFilter(event.target.value)}
          />

          <div className="inline-flex items-center gap-1.5">
            <Filter className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
            <select
              aria-label="Filter by log level"
              className="rounded-xl border border-slate-200 bg-white px-2.5 py-2 font-mono text-xs text-slate-800 shadow-2xs focus:border-blue-500 focus:outline-none"
              value={levelFilter}
              onChange={(event) =>
                setLevelFilter(event.target.value as "ALL" | StructuredLogRecord["level"])
              }
            >
              {["ALL", "ERROR", "WARNING", "INFO", "DEBUG"].map((lvl) => (
                <option key={lvl} value={lvl}>
                  {lvl}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-4 font-mono text-xs">
          {filteredLogs.length === 0 ? (
            <p className="py-12 text-center text-slate-500">
              No structured logs match the active filters.
            </p>
          ) : (
            <ul className="space-y-2">
              {filteredLogs.map((entry) => {
                const levelTone =
                  entry.level === "ERROR"
                    ? "border-rose-200 bg-rose-50/40"
                    : entry.level === "WARNING"
                      ? "border-amber-200 bg-amber-50/40"
                      : "border-slate-200/80 bg-slate-50/60";
                return (
                  <li
                    key={`${entry.sequence_number}-${entry.correlation_id}-${entry.source}`}
                    className={`rounded-xl border p-3 ${levelTone}`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900">
                        [{entry.level}] {entry.source}
                      </span>
                      <button
                        type="button"
                        className="rounded-md border border-blue-200/80 bg-blue-50 px-2 py-0.5 text-[11px] text-blue-700 transition hover:bg-blue-100"
                        onClick={() => setCorrelationFilter(entry.correlation_id)}
                      >
                        corr: {entry.correlation_id}
                      </button>
                    </div>
                    <p className="mt-1.5 text-slate-700">{entry.message}</p>
                    <p className="mt-1 text-[10px] text-slate-400">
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

      <div className="flex min-h-0 flex-col overflow-y-auto p-5 lg:col-span-5">
        <div className="mb-4">
          <p className="text-[11px] font-semibold tracking-wider text-blue-600 uppercase">
            Fault Explorer
          </p>
          <h2 className="mt-0.5 text-base font-semibold tracking-tight text-slate-900">
            Root-Cause Analysis Cards ({activeFaults.length})
          </h2>
        </div>

        {activeFaults.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-200 bg-white p-6 text-center text-xs text-slate-500">
            No active faults detected. Trigger a diagnostic fault sample in Monitor or connect a
            degraded Runtime session to inspect root-cause guidance.
          </div>
        ) : (
          <div className="space-y-3.5">
            {activeFaults.map(({ record, diagnosis }) => (
              <article
                key={`${diagnosis.faultCode}-${record.correlation_id}`}
                className="rounded-2xl border border-rose-200/90 bg-white p-4 text-xs shadow-2xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-rose-800">
                    <AlertOctagon className="h-4 w-4 text-rose-600" aria-hidden="true" />
                    {diagnosis.title}
                  </span>
                  <StatusBadge tone={diagnosis.severity === "error" ? "error" : "warning"}>
                    {diagnosis.faultCode}
                  </StatusBadge>
                </div>
                <p className="mt-1.5 font-mono text-[11px] text-slate-500">
                  source: {record.source} · correlation: {record.correlation_id}
                </p>

                <div className="mt-3 rounded-xl bg-slate-50 p-3">
                  <p className="font-semibold text-slate-700">Likely causes</p>
                  <ul className="mt-1 list-disc space-y-0.5 pl-4 text-slate-600">
                    {diagnosis.likelyCauses.map((cause, idx) => (
                      <li key={idx}>{cause}</li>
                    ))}
                  </ul>
                </div>

                <div className="mt-2.5 rounded-xl bg-emerald-50/60 p-3">
                  <p className="font-semibold text-emerald-900">Recommended checks</p>
                  <ul className="mt-1 list-disc space-y-0.5 pl-4 text-emerald-800">
                    {diagnosis.recommendedChecks.map((check, idx) => (
                      <li key={idx}>{check}</li>
                    ))}
                  </ul>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
      </div>
    </section>
  );
}
