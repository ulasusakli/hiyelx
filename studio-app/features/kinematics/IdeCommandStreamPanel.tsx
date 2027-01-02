import { useMemo, useState } from "react";
import {
  Activity,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  Pause,
  Play,
  Search,
  Trash2,
} from "lucide-react";

export type LiveLogLevel = "ok" | "info" | "warn" | "error";
export type LiveLogCategory = "motion" | "gripper" | "pose" | "scene" | "safety" | "system";

export interface OperateLiveCommandEvent {
  readonly id: string;
  readonly seq: number;
  readonly revision: number;
  readonly commandRevision: number;
  readonly command: string;
  readonly source: string;
  readonly level: LiveLogLevel;
  readonly category: LiveLogCategory;
  readonly timestampMs: number;
  readonly time: string;
  readonly deltaMs: number | null;
  readonly count: number;
  readonly summary?: string;
  readonly jointsSnapshotDeg?: Readonly<Record<string, number>>;
  readonly safeStopped: boolean;
}

export function formatLogTimestampMs(tsMs: number): string {
  const d = new Date(tsMs);
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  const ss = String(d.getSeconds()).padStart(2, "0");
  const ms = String(d.getMilliseconds()).padStart(3, "0");
  return `${hh}:${mm}:${ss}.${ms}`;
}

export function formatDeltaMs(deltaMs: number | null): string {
  if (deltaMs === null || !Number.isFinite(deltaMs) || deltaMs < 0) return "";
  if (deltaMs < 1000) return `+${Math.round(deltaMs)}ms`;
  if (deltaMs < 60_000) return `+${(deltaMs / 1000).toFixed(1)}s`;
  return `+${Math.round(deltaMs / 60_000)}m`;
}

export function classifyLiveCommand(
  command: string,
  safeStopped: boolean,
): { readonly level: LiveLogLevel; readonly category: LiveLogCategory } {
  const lower = command.toLowerCase();
  if (
    safeStopped ||
    lower.includes("collision") ||
    lower.includes("error") ||
    lower.includes("failed") ||
    lower.includes("fault")
  ) {
    return { level: "error", category: "safety" };
  }
  if (lower.includes("safe_stop") || lower.includes("estop") || lower.includes("warn")) {
    return { level: "warn", category: "safety" };
  }
  if (lower.startsWith("pose.") || lower.startsWith("pose:") || lower === "zero") {
    return { level: "ok", category: "pose" };
  }
  if (
    lower.includes("grip") ||
    lower.includes("grasp") ||
    lower.includes("release") ||
    lower.includes("aperture")
  ) {
    return { level: "ok", category: "gripper" };
  }
  if (
    lower.includes("world") ||
    lower.includes("spawn") ||
    lower.includes("environment") ||
    lower.includes("obstacle") ||
    lower.includes("reset.scene")
  ) {
    return { level: "info", category: "scene" };
  }
  if (
    lower.includes("move") ||
    lower.includes("jog") ||
    lower.includes("plan") ||
    lower.includes("approach") ||
    lower.includes("transfer") ||
    lower.includes("navigate") ||
    lower.includes("amr") ||
    lower.includes("step")
  ) {
    return { level: "info", category: "motion" };
  }
  return { level: "info", category: "system" };
}

type LogFilterKind = "all" | "sdk" | "motion" | "errors";

interface IdeCommandStreamPanelProps {
  readonly events: readonly OperateLiveCommandEvent[];
  readonly recordedRunCount?: number;
  readonly onClear: () => void;
  readonly onOpenObserve?: () => void;
}

const LEVEL_BADGE_STYLE: Record<LiveLogLevel, string> = {
  ok: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  info: "bg-sky-500/15 text-sky-300 border-sky-500/30",
  warn: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  error: "bg-rose-500/20 text-rose-300 border-rose-500/40",
};

const LEVEL_LABEL: Record<LiveLogLevel, string> = {
  ok: "OK",
  info: "INF",
  warn: "WRN",
  error: "ERR",
};

function formatSourceTag(source: string): { readonly label: string; readonly className: string } {
  if (source === "python_sdk") {
    return { label: "SDK", className: "bg-indigo-500/20 text-indigo-300" };
  }
  if (source === "studio") {
    return { label: "UI", className: "bg-slate-700 text-slate-300" };
  }
  return { label: source.slice(0, 6).toUpperCase(), className: "bg-slate-700 text-slate-300" };
}

export function IdeCommandStreamPanel({
  events,
  recordedRunCount,
  onClear,
  onOpenObserve,
}: IdeCommandStreamPanelProps) {
  const [filter, setFilter] = useState<LogFilterKind>("all");
  const [query, setQuery] = useState("");
  const [paused, setPaused] = useState(false);
  const [frozenEvents, setFrozenEvents] = useState<readonly OperateLiveCommandEvent[] | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [copiedJsonl, setCopiedJsonl] = useState(false);
  const [collapsed, setCollapsed] = useState(false);

  const sourceEvents = paused && frozenEvents ? frozenEvents : events;

  const errorCount = useMemo(
    () => sourceEvents.filter((e) => e.level === "error" || e.level === "warn" || e.safeStopped).length,
    [sourceEvents],
  );

  const filteredEvents = useMemo(() => {
    const q = query.trim().toLowerCase();
    return sourceEvents.filter((ev) => {
      if (filter === "sdk" && ev.source !== "python_sdk") return false;
      if (filter === "motion" && ev.category !== "motion" && ev.category !== "pose" && ev.category !== "gripper") {
        return false;
      }
      if (filter === "errors" && ev.level !== "error" && ev.level !== "warn" && !ev.safeStopped) {
        return false;
      }
      if (q) {
        const hay = `${ev.command} ${ev.source} ${ev.category} ${ev.summary ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [sourceEvents, filter, query]);

  function togglePause() {
    if (paused) {
      setPaused(false);
      setFrozenEvents(null);
    } else {
      setFrozenEvents(events);
      setPaused(true);
    }
  }

  function buildJsonl(): string {
    return filteredEvents
      .map((ev) =>
        JSON.stringify({
          seq: ev.seq,
          time: ev.time,
          level: ev.level,
          category: ev.category,
          source: ev.source,
          command: ev.command,
          revision: ev.revision,
          command_revision: ev.commandRevision,
          frames: ev.count,
          delta_ms: ev.deltaMs,
          safe_stopped: ev.safeStopped,
          ...(ev.summary ? { summary: ev.summary } : {}),
          ...(ev.jointsSnapshotDeg ? { joints_deg: ev.jointsSnapshotDeg } : {}),
        }),
      )
      .join("\n");
  }

  function handleCopyLogs() {
    void navigator.clipboard?.writeText(buildJsonl());
    setCopiedJsonl(true);
    setTimeout(() => setCopiedJsonl(false), 1400);
  }

  function handleDownloadLogs() {
    if (typeof window === "undefined" || typeof URL.createObjectURL !== "function") return;
    const blob = new Blob([buildJsonl() + "\n"], { type: "application/x-ndjson;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `hiyelx_command_stream_${new Date().toISOString().replace(/[:.]/g, "-")}.jsonl`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div
      aria-label="Live IDE command stream"
      className="overflow-hidden rounded-xl border border-slate-800 bg-[#0b0f17] text-slate-100 shadow-xs"
    >
      {/* HIYELX Obsidian Console Header Toolbar */}
      <div className="flex items-center justify-between gap-1.5 border-b border-slate-800 bg-[#0f1624] px-3 py-2">
        <button
          type="button"
          aria-expanded={!collapsed}
          onClick={() => setCollapsed((v) => !v)}
          className="flex min-w-0 items-center gap-1.5 text-left"
        >
          {collapsed ? (
            <ChevronRight className="h-3 w-3 shrink-0 text-slate-400" aria-hidden="true" />
          ) : (
            <ChevronDown className="h-3 w-3 shrink-0 text-slate-400" aria-hidden="true" />
          )}
          <Activity className="h-3.5 w-3.5 shrink-0 text-sky-400" aria-hidden="true" />
          <span className="truncate font-mono text-[9.5px] font-semibold tracking-wider text-slate-200 uppercase">
            Execution Trace
          </span>
          <span className="rounded-full border border-slate-700 bg-slate-800/90 px-1.5 py-0.2 font-mono text-[8.5px] font-semibold text-slate-300 tabular-nums">
            {filteredEvents.length === sourceEvents.length
              ? `${sourceEvents.length} event${sourceEvents.length === 1 ? "" : "s"}`
              : `${filteredEvents.length}/${sourceEvents.length}`}
          </span>
        </button>

        <div className="flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            aria-label={paused ? "Resume command stream" : "Pause command stream"}
            aria-pressed={paused}
            title={paused ? "Resume live log tail" : "Freeze log view while inspecting"}
            onClick={togglePause}
            className={`rounded p-1 transition ${
              paused
                ? "bg-amber-500/20 text-amber-300"
                : "text-slate-400 hover:bg-slate-800 hover:text-white"
            }`}
          >
            {paused ? <Play className="h-3 w-3" aria-hidden="true" /> : <Pause className="h-3 w-3" aria-hidden="true" />}
          </button>
          <button
            type="button"
            aria-label="Copy command stream as JSONL"
            title="Copy filtered events as JSONL"
            disabled={filteredEvents.length === 0}
            onClick={handleCopyLogs}
            className="rounded p-1 text-slate-400 transition hover:bg-slate-800 hover:text-white disabled:opacity-35"
          >
            {copiedJsonl ? (
              <Check className="h-3 w-3 text-emerald-400" aria-hidden="true" />
            ) : (
              <Copy className="h-3 w-3" aria-hidden="true" />
            )}
          </button>
          <button
            type="button"
            aria-label="Download command stream log"
            title="Export filtered events (.jsonl)"
            disabled={filteredEvents.length === 0}
            onClick={handleDownloadLogs}
            className="rounded p-1 text-slate-400 transition hover:bg-slate-800 hover:text-white disabled:opacity-35"
          >
            <Download className="h-3 w-3" aria-hidden="true" />
          </button>
          {sourceEvents.length > 0 && (
            <button
              type="button"
              aria-label="Clear IDE command stream"
              title="Clear log buffer"
              onClick={() => {
                setPaused(false);
                setFrozenEvents(null);
                setExpandedId(null);
                onClear();
              }}
              className="rounded p-1 text-slate-400 transition hover:bg-rose-500/20 hover:text-rose-300"
            >
              <Trash2 className="h-3 w-3" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {!collapsed && (
        <>
          {/* Filter Pills + Search Row */}
          {sourceEvents.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-slate-800 bg-[#0d131f] px-2.5 py-1.5">
              <div role="group" aria-label="Command stream filters" className="flex items-center gap-1">
                {(
                  [
                    { id: "all" as const, label: "All" },
                    { id: "sdk" as const, label: "SDK" },
                    { id: "motion" as const, label: "Motion" },
                    { id: "errors" as const, label: errorCount > 0 ? `Err (${errorCount})` : "Err" },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    aria-pressed={filter === f.id}
                    onClick={() => setFilter(f.id)}
                    className={`rounded-md px-1.5 py-0.5 font-mono text-[9px] font-semibold transition ${
                      filter === f.id
                        ? f.id === "errors" && errorCount > 0
                          ? "bg-rose-600 text-white"
                          : "bg-[#2563eb] text-white"
                        : f.id === "errors" && errorCount > 0
                          ? "bg-rose-500/15 text-rose-300 hover:bg-rose-500/25"
                          : "bg-slate-800/80 text-slate-400 hover:bg-slate-700 hover:text-slate-100"
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              <label className="relative flex min-w-[96px] flex-1 items-center">
                <Search className="pointer-events-none absolute left-1.5 h-2.5 w-2.5 text-slate-500" aria-hidden="true" />
                <input
                  type="text"
                  aria-label="Filter command stream"
                  placeholder="Filter..."
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  className="w-full rounded-md border border-slate-700/80 bg-[#0b0f17] py-0.5 pr-1.5 pl-5 font-mono text-[9.5px] text-slate-100 outline-none placeholder:text-slate-500 focus:border-[#2563eb]"
                />
              </label>
            </div>
          )}

          {/* Console Log Body */}
          {sourceEvents.length === 0 ? (
            <div className="bg-[#0b0f17] px-3 py-3 font-mono text-[10px] leading-relaxed text-slate-400">
              Awaiting telemetry stream. Run a Python SDK script or jog the robot to inspect live step commands and faults.
            </div>
          ) : filteredEvents.length === 0 ? (
            <div className="bg-[#0b0f17] px-3 py-4 text-center font-mono text-[10px] text-slate-400">
              No log entries match the active filter.
            </div>
          ) : (
            <ul className="max-h-60 divide-y divide-slate-800/70 overflow-y-auto bg-[#0b0f17] font-mono text-[9.5px] text-slate-200">
              {filteredEvents.map((ev) => {
                const expanded = expandedId === ev.id;
                const src = formatSourceTag(ev.source);
                const deltaText = formatDeltaMs(ev.deltaMs);
                return (
                  <li key={ev.id} className="transition-colors hover:bg-slate-800/45">
                    <button
                      type="button"
                      aria-expanded={expanded}
                      onClick={() => setExpandedId((prev) => (prev === ev.id ? null : ev.id))}
                      className="flex w-full items-start gap-1.5 px-2.5 py-1.5 text-left"
                    >
                      <span className="mt-0.5 shrink-0 text-slate-500">
                        {expanded ? (
                          <ChevronDown className="h-2.5 w-2.5" aria-hidden="true" />
                        ) : (
                          <ChevronRight className="h-2.5 w-2.5" aria-hidden="true" />
                        )}
                      </span>

                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex items-center justify-between gap-1.5">
                          <div className="flex min-w-0 items-center gap-1">
                            <span
                              className={`shrink-0 rounded border px-1 py-0.2 text-[8px] font-bold ${LEVEL_BADGE_STYLE[ev.level]}`}
                            >
                              {LEVEL_LABEL[ev.level]}
                            </span>
                            <span
                              className={`shrink-0 rounded px-1 py-0.2 text-[8px] font-semibold ${src.className}`}
                            >
                              {src.label}
                            </span>
                            <span
                              className={`truncate font-semibold ${
                                ev.safeStopped || ev.level === "error" ? "text-rose-300" : "text-white"
                              }`}
                            >
                              {ev.command}
                            </span>
                            {ev.count > 1 && (
                              <span className="shrink-0 rounded bg-slate-800 px-1 text-[8px] text-sky-300">
                                ×{ev.count}
                              </span>
                            )}
                          </div>
                          <span className="shrink-0 text-[8.5px] text-slate-500 tabular-nums">
                            {ev.time}
                          </span>
                        </div>

                        <div className="flex items-center justify-between gap-2 text-[8.5px] text-slate-400">
                          <span className="truncate">
                            {ev.summary ? `${ev.summary} · ` : ""}
                            rev {ev.revision}
                          </span>
                          {deltaText && (
                            <span className="shrink-0 text-slate-500 tabular-nums">{deltaText}</span>
                          )}
                        </div>
                      </div>
                    </button>

                    {expanded && (
                      <div className="border-t border-slate-800 bg-slate-950/90 px-3 py-2 text-[9px] text-slate-300">
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-slate-400">
                          <span>seq #{ev.seq}</span>
                          <span>cmd_rev {ev.commandRevision}</span>
                          <span>cat {ev.category}</span>
                          <span>frames {ev.count}</span>
                        </div>
                        {ev.jointsSnapshotDeg && Object.keys(ev.jointsSnapshotDeg).length > 0 && (
                          <div className="mt-1.5 flex flex-wrap gap-1">
                            {Object.entries(ev.jointsSnapshotDeg).map(([jn, deg]) => (
                              <span
                                key={jn}
                                className="rounded border border-slate-800 bg-slate-900 px-1.5 py-0.5 text-[8.5px] text-sky-200 tabular-nums"
                              >
                                {jn}: {deg.toFixed(1)}°
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}

      {/* Footer Bridge to Observe */}
      {onOpenObserve && (
        <div className="flex items-center justify-between gap-2 border-t border-slate-800 bg-[#0f1624] px-3 py-2">
          <span className="font-mono text-[9.5px] text-slate-400">
            {recordedRunCount
              ? `${recordedRunCount} recorded run${recordedRunCount === 1 ? "" : "s"}`
              : "Program runs auto-record to Observe"}
          </span>
          <button
            type="button"
            aria-label="Open live runs in Observe"
            onClick={onOpenObserve}
            className="inline-flex items-center gap-1 rounded-md bg-[#2563eb]/20 px-2 py-0.5 font-mono text-[9.5px] font-semibold text-sky-300 transition hover:bg-[#2563eb] hover:text-white"
          >
            Open in Observe
            <ArrowRight className="h-3 w-3" aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}
