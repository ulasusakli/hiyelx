import { useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertOctagon,
  ArrowRight,
  Check,
  Copy,
  Cpu,
  Download,
  Gauge,
  Pause,
  Play,
  Radio,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Terminal,
  Trash2,
  Upload,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import {
  hilComparisonReportSchema,
  type HilComparisonReport,
  type LiveMachineState,
  type ObserveProofResponse,
  type ShieldInterventionEvent,
} from "@hiyelx/api-client";
import {
  classifyFault,
  type StructuredLogRecord,
  type TelemetryFrame,
} from "@hiyelx/telemetry";
import { StatusBadge, studioButtonClass, studioCardClass } from "@hiyelx/ui";
import type { HostConnectionHealth } from "../shell/hostHealth.ts";

export type StreamConnectionStatus =
  | "disconnected"
  | "connecting"
  | "live"
  | "stale"
  | "reconnecting";

export interface LiveMachineTelemetrySample {
  readonly seq: number;
  readonly timestampMs: number;
  readonly revision: number;
  readonly commandRevision: number;
  readonly source: string;
  readonly lastCommand: string | null;
  readonly safeStopped: boolean;
  readonly jointsDeg: Readonly<Record<string, number>>;
  readonly jointVelDegPerSec: Readonly<Record<string, number>>;
  readonly gripperMm: number | null;
  readonly basePose2D: { readonly x: number; readonly y: number; readonly thetaDeg: number } | null;
  readonly latencyMs: number | null;
}

const SERIES_COLORS = [
  "#2563eb",
  "#059669",
  "#d97706",
  "#9333ea",
  "#e11d48",
  "#0891b2",
  "#4f46e5",
  "#65a30d",
] as const;

function buildScaledPolylinePoints(
  values: readonly number[],
  minVal: number,
  maxVal: number,
  width: number,
  height: number,
): string {
  if (values.length === 0) return "";
  const span = maxVal - minVal || 1;
  return values
    .map((val, idx) => {
      const x = values.length === 1 ? width / 2 : (idx / (values.length - 1)) * width;
      const y = height - ((val - minVal) / span) * (height - 20) - 10;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
}

function computeSeriesRange(seriesList: readonly (readonly number[])[]): {
  readonly min: number;
  readonly max: number;
} {
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  for (const series of seriesList) {
    for (const v of series) {
      if (Number.isFinite(v)) {
        if (v < min) min = v;
        if (v > max) max = v;
      }
    }
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) {
    return { min: -10, max: 10 };
  }
  if (Math.abs(max - min) < 1e-3) {
    return { min: min - 5, max: max + 5 };
  }
  return { min, max };
}

/**
 * Unified, clean Observe -> Monitor console:
 * 1. Real-time machine telemetry (active machine joints, gripper, base & HAL resource health).
 * 2. Embedded structured logs & guided root-cause Fault Inspector (no separate Diagnostics tab).
 */
export function MonitorView({
  machineName = "Active Machine",
  status,
  frames,
  connectedOrigin,
  hostHealth,
  liveExternalState,
  liveMachineSamples = [],
  logs = [],
  observeProof = null,
  localHilReports = [],
  onRefreshObserveProof,
  onImportHilReport,
  onClearTelemetry,
  onClearLogs,
  onOpenConnect,
  onOpenOperate,
}: {
  readonly machineName?: string;
  readonly status: StreamConnectionStatus;
  readonly frames: readonly TelemetryFrame[];
  readonly connectedOrigin: string | null;
  readonly hostHealth?: HostConnectionHealth | null;
  readonly liveExternalState?: LiveMachineState | null;
  readonly liveMachineSamples?: readonly LiveMachineTelemetrySample[];
  readonly logs?: readonly StructuredLogRecord[];
  readonly observeProof?: ObserveProofResponse | null;
  readonly localHilReports?: readonly HilComparisonReport[];
  readonly onRefreshObserveProof?: () => void;
  readonly onImportHilReport?: (report: HilComparisonReport) => void;
  readonly onClearTelemetry?: () => void;
  readonly onClearLogs?: () => void;
  readonly onOpenConnect?: () => void;
  readonly onOpenOperate?: () => void;
}) {
  const [paused, setPaused] = useState(false);
  const [frozenLiveSamples, setFrozenLiveSamples] = useState<
    readonly LiveMachineTelemetrySample[] | null
  >(null);
  const [selectedJointFilter, setSelectedJointFilter] = useState<string>("ALL");

  // Embedded Logs & Faults filter state
  const [logLevelFilter, setLogLevelFilter] = useState<"ALL" | StructuredLogRecord["level"]>("ALL");
  const [correlationFilter, setCorrelationFilter] = useState("");
  const [logQuery, setLogQuery] = useState("");
  const [copiedJsonl, setCopiedJsonl] = useState(false);

  // Observe Proof Cards (HIYELX Shield timeline & HIL Real-to-Sim RMSE)
  const [shieldVerdictFilter, setShieldVerdictFilter] = useState<
    "ALL" | ShieldInterventionEvent["verdict"]
  >("ALL");
  const [selectedHilIdx, setSelectedHilIdx] = useState(0);
  const [hilImportError, setHilImportError] = useState<string | null>(null);
  const [importedHilReports, setImportedHilReports] = useState<readonly HilComparisonReport[]>([]);
  const hilFileInputRef = useRef<HTMLInputElement | null>(null);

  const activeSamples = paused && frozenLiveSamples ? frozenLiveSamples : liveMachineSamples;
  const latestSample = activeSamples[activeSamples.length - 1] ?? null;
  const latestSse = frames[frames.length - 1] ?? null;

  const jointNames = useMemo<readonly string[]>(() => {
    if (liveExternalState?.joint_names && liveExternalState.joint_names.length > 0) {
      return liveExternalState.joint_names;
    }
    if (latestSample) return Object.keys(latestSample.jointsDeg);
    return [];
  }, [liveExternalState, latestSample]);

  const effectiveJointFilter =
    selectedJointFilter === "ALL" || jointNames.includes(selectedJointFilter)
      ? selectedJointFilter
      : "ALL";

  const plottedJointNames = useMemo(
    () =>
      effectiveJointFilter === "ALL"
        ? jointNames.slice(0, 8)
        : jointNames.filter((j) => j === effectiveJointFilter),
    [jointNames, effectiveJointFilter],
  );

  const jointSeries = useMemo(
    () =>
      plottedJointNames.map((name, idx) => ({
        name,
        color: SERIES_COLORS[idx % SERIES_COLORS.length]!,
        values: activeSamples.map((s) => s.jointsDeg[name] ?? 0),
        lastVel: latestSample?.jointVelDegPerSec[name] ?? 0,
      })),
    [plottedJointNames, activeSamples, latestSample],
  );
  const posRange = useMemo(
    () => computeSeriesRange(jointSeries.map((s) => s.values)),
    [jointSeries],
  );

  const isOnline =
    connectedOrigin !== null &&
    (hostHealth?.status === "online" || status === "live" || liveExternalState !== null);
  const isSafeStopped = Boolean(liveExternalState?.safe_stopped);

  // Embedded Logs & Fault Explorer calculations
  const logCounts = useMemo(() => {
    let error = 0;
    let warning = 0;
    let info = 0;
    for (const entry of logs) {
      if (entry.level === "ERROR") error += 1;
      else if (entry.level === "WARNING") warning += 1;
      else info += 1;
    }
    return { ALL: logs.length, ERROR: error, WARNING: warning, INFO: info };
  }, [logs]);

  const filteredLogs = useMemo(() => {
    const q = logQuery.trim().toLowerCase();
    const corr = correlationFilter.trim().toLowerCase();
    return logs.filter((entry) => {
      if (logLevelFilter !== "ALL" && entry.level !== logLevelFilter) return false;
      if (corr.length > 0 && !entry.correlation_id.toLowerCase().includes(corr)) return false;
      if (q.length > 0) {
        const hay =
          `${entry.source} ${entry.message} ${entry.fault_code ?? ""} ${entry.correlation_id}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [logs, logLevelFilter, correlationFilter, logQuery]);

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

  const shieldSummary = observeProof?.shield_timeline.summary ?? {
    total_evaluations: 0,
    allow_count: 0,
    clipped_count: 0,
    safe_stop_count: 0,
    max_latency_ms: 0,
  };
  const shieldEvents = useMemo(
    () => observeProof?.shield_timeline.events ?? [],
    [observeProof],
  );
  const filteredShieldEvents = useMemo(
    () =>
      shieldVerdictFilter === "ALL"
        ? shieldEvents
        : shieldEvents.filter((ev) => ev.verdict === shieldVerdictFilter),
    [shieldEvents, shieldVerdictFilter],
  );

  const mergedHilReports = useMemo(() => {
    const out: HilComparisonReport[] = [];
    const seen = new Set<string>();
    for (const report of [
      ...importedHilReports,
      ...localHilReports,
      ...(observeProof?.hil_reports ?? []),
    ]) {
      const key = `${report.robot_id}:${report.profile_name}:${report.sample_count}:${report.overall_position_rmse_deg}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(report);
    }
    return out;
  }, [importedHilReports, localHilReports, observeProof]);

  const activeHilReport =
    mergedHilReports[Math.min(selectedHilIdx, Math.max(0, mergedHilReports.length - 1))] ?? null;

  async function handleHilReportFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
      const text = await file.text();
      const raw: unknown = JSON.parse(text);
      const parsed = hilComparisonReportSchema.safeParse(raw);
      if (!parsed.success) {
        setHilImportError("Selected file is not a valid HIYELX hil-compare JSON report.");
        return;
      }
      setHilImportError(null);
      setImportedHilReports((prev) => [parsed.data, ...prev].slice(0, 10));
      setSelectedHilIdx(0);
      onImportHilReport?.(parsed.data);
    } catch {
      setHilImportError("Could not parse HIL report JSON file.");
    }
  }

  function handleTogglePause() {
    if (paused) {
      setPaused(false);
      setFrozenLiveSamples(null);
    } else {
      setFrozenLiveSamples(liveMachineSamples);
      setPaused(true);
    }
  }

  function handleExportCsv() {
    if (activeSamples.length === 0) return;
    if (typeof window === "undefined" || typeof URL.createObjectURL !== "function") return;
    const headers = [
      "seq",
      "timestamp_ms",
      "revision",
      "source",
      "command",
      "safe_stopped",
      ...jointNames.map((j) => `${j}_deg`),
      "gripper_mm",
    ];
    const rows = activeSamples.map((s) =>
      [
        s.seq,
        s.timestampMs,
        s.revision,
        s.source,
        `"${(s.lastCommand ?? "").replace(/"/g, '""')}"`,
        s.safeStopped,
        ...jointNames.map((j) => (s.jointsDeg[j] ?? 0).toFixed(2)),
        s.gripperMm !== null ? s.gripperMm.toFixed(1) : "",
      ].join(","),
    );
    const csv = [headers.join(","), ...rows].join("\n") + "\n";
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `hiyelx_monitor_${new Date().toISOString().replace(/[:.]/g, "-")}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  function buildLogsJsonl(): string {
    return filteredLogs.map((entry) => JSON.stringify(entry)).join("\n");
  }

  function handleCopyJsonl() {
    if (filteredLogs.length === 0) return;
    void navigator.clipboard?.writeText(buildLogsJsonl());
    setCopiedJsonl(true);
    setTimeout(() => setCopiedJsonl(false), 1400);
  }

  function handleExportJsonl() {
    if (filteredLogs.length === 0) return;
    if (typeof window === "undefined" || typeof URL.createObjectURL !== "function") return;
    const blob = new Blob([buildLogsJsonl() + "\n"], {
      type: "application/x-ndjson;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `hiyelx_logs_${new Date().toISOString().replace(/[:.]/g, "-")}.jsonl`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <section
      aria-label="Live Telemetry Monitor"
      className="min-h-0 flex-1 overflow-y-auto overscroll-contain bg-[#f4f5f6] text-xs text-[#111317]"
    >
      {/* HIYELX Obsidian Telemetry & Audit Header */}
      <div className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-[#0b0f17] px-5 py-2.5 text-white">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="grid h-6 w-6 place-items-center rounded-lg bg-[#2563eb]/20 text-sky-400 ring-1 ring-[#2563eb]/40">
            <Gauge className="h-3.5 w-3.5" aria-hidden="true" />
          </div>
          <h2 className="text-xs font-semibold tracking-tight text-white">Live Telemetry</h2>
          <span className="text-slate-600">·</span>
          <span className="font-mono text-[10.5px] text-slate-300">{machineName}</span>

          <StatusBadge tone={isOnline ? (isSafeStopped ? "error" : "success") : "neutral"}>
            {isOnline ? (
              <Wifi className="h-3 w-3" aria-hidden="true" />
            ) : (
              <WifiOff className="h-3 w-3" aria-hidden="true" />
            )}
            {isOnline
              ? isSafeStopped
                ? "SAFE-STOPPED"
                : `ONLINE${hostHealth?.latencyMs != null ? ` · ${hostHealth.latencyMs} ms` : ""}`
              : "OFFLINE"}
          </StatusBadge>

          {activeFaults.length > 0 && (
            <StatusBadge tone="error">
              <ShieldAlert className="h-3 w-3" aria-hidden="true" />
              {activeFaults.length} active fault{activeFaults.length === 1 ? "" : "s"}
            </StatusBadge>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {!isOnline && onOpenConnect && (
            <button
              type="button"
              onClick={onOpenConnect}
              className="inline-flex items-center gap-1 rounded-lg bg-[#2563eb] px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-[#1d4ed8]"
            >
              Go to Connect
              <ArrowRight className="h-3 w-3" aria-hidden="true" />
            </button>
          )}

          <button
            type="button"
            aria-label={paused ? "Resume telemetry charts" : "Pause telemetry charts"}
            aria-pressed={paused}
            disabled={activeSamples.length === 0}
            onClick={handleTogglePause}
            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10.5px] font-semibold transition disabled:opacity-40 ${
              paused
                ? "border-[#2563eb] bg-[#2563eb] text-white"
                : "border-slate-700 bg-slate-800/80 text-slate-200 hover:border-slate-500 hover:text-white"
            }`}
          >
            {paused ? (
              <Play className="h-3 w-3" aria-hidden="true" />
            ) : (
              <Pause className="h-3 w-3" aria-hidden="true" />
            )}
            {paused ? "Resume" : "Pause"}
          </button>

          <button
            type="button"
            aria-label="Export telemetry CSV"
            disabled={activeSamples.length === 0}
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800/80 px-2 py-1 text-[10.5px] font-semibold text-slate-200 transition hover:border-slate-500 hover:text-white disabled:opacity-40"
          >
            <Download className="h-3 w-3" aria-hidden="true" />
            CSV
          </button>

          {onClearTelemetry && activeSamples.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setPaused(false);
                setFrozenLiveSamples(null);
                onClearTelemetry();
              }}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[10.5px] font-medium text-slate-400 transition hover:bg-slate-800 hover:text-white"
            >
              <Trash2 className="h-3 w-3" aria-hidden="true" />
              Clear Plot
            </button>
          )}
        </div>
      </div>

      <div className="mx-auto max-w-[1440px] space-y-4 p-5">
        {/* =================================================================
            SECTION 1: LIVE ROBOT TELEMETRY (CLEAN & REAL DATA ONLY)
            ================================================================= */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Left 7 cols: Real Multi-Joint Motion Plot */}
          <div className={studioCardClass(false, "flex flex-col p-4 lg:col-span-7")}>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Activity className="h-3.5 w-3.5 text-[#2563eb]" aria-hidden="true" />
                <span className="text-xs font-semibold text-[#111317]">
                  Joint Positions (°)
                </span>
                {latestSample && (
                  <span className="rounded bg-[#f4f5f6] px-1.5 py-0.5 font-mono text-[9.5px] text-slate-500 tabular-nums">
                    {activeSamples.length} samples · rev {latestSample.revision}
                  </span>
                )}
              </div>

              {jointNames.length > 0 && (
                <div
                  role="group"
                  aria-label="Joint channel selector"
                  className="flex flex-wrap items-center gap-1"
                >
                  <button
                    type="button"
                    aria-pressed={effectiveJointFilter === "ALL"}
                    onClick={() => setSelectedJointFilter("ALL")}
                    className={`rounded-md px-1.5 py-0.5 font-mono text-[9px] font-semibold transition ${
                      effectiveJointFilter === "ALL"
                        ? "bg-[#111317] text-white"
                        : "bg-[#f4f5f6] text-slate-600 hover:bg-slate-200"
                    }`}
                  >
                    All
                  </button>
                  {jointNames.slice(0, 8).map((name, idx) => (
                    <button
                      key={name}
                      type="button"
                      aria-pressed={effectiveJointFilter === name}
                      onClick={() => setSelectedJointFilter(name)}
                      className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-mono text-[9px] font-semibold transition ${
                        effectiveJointFilter === name
                          ? "bg-[#111317] text-white"
                          : "bg-[#f4f5f6] text-slate-700 hover:bg-slate-200"
                      }`}
                    >
                      <span
                        className="h-1.5 w-1.5 rounded-full"
                        style={{ backgroundColor: SERIES_COLORS[idx % SERIES_COLORS.length] }}
                      />
                      {name}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {activeSamples.length === 0 ? (
              <div className="flex min-h-[188px] flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-[#d6dae0] bg-[#fafafa] p-6 text-center">
                <Radio className="h-5 w-5 text-slate-300" aria-hidden="true" />
                <p className="mt-2 text-xs font-semibold text-slate-700">
                  {isOnline
                    ? `Waiting for live motion from ${machineName}`
                    : `${machineName} is offline`}
                </p>
                <p className="mt-1 max-w-sm text-[11px] leading-relaxed text-slate-400">
                  {isOnline
                    ? "Run a Python SDK script or jog the robot in Operate to stream real joint angles here."
                    : "Connect local StudioHost to observe real-time joint telemetry, gripper state, and live logs."}
                </p>
                <div className="mt-3 flex items-center gap-2">
                  {!isOnline && onOpenConnect && (
                    <button
                      type="button"
                      onClick={onOpenConnect}
                      className={studioButtonClass("primary", "xs", "font-semibold")}
                    >
                      Connect Host
                    </button>
                  )}
                  {onOpenOperate && (
                    <button
                      type="button"
                      onClick={onOpenOperate}
                      className={studioButtonClass("secondary", "xs")}
                    >
                      Open Operate
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <>
                <svg
                  aria-label="Live joint positions chart"
                  viewBox="0 0 560 170"
                  className="h-44 w-full rounded-xl border border-[#eceef1] bg-[#fafafa]"
                >
                  <line x1="0" y1="42" x2="560" y2="42" stroke="#e2e8f0" strokeDasharray="3 3" />
                  <line x1="0" y1="85" x2="560" y2="85" stroke="#e2e8f0" strokeDasharray="3 3" />
                  <line x1="0" y1="128" x2="560" y2="128" stroke="#e2e8f0" strokeDasharray="3 3" />
                  {jointSeries.map((s) =>
                    s.values.length > 0 ? (
                      <polyline
                        key={s.name}
                        fill="none"
                        stroke={s.color}
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        points={buildScaledPolylinePoints(
                          s.values,
                          posRange.min,
                          posRange.max,
                          560,
                          170,
                        )}
                      />
                    ) : null,
                  )}
                </svg>
                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 font-mono text-[9.5px] text-slate-500">
                  <div className="flex flex-wrap gap-x-3 gap-y-1">
                    {jointSeries.map((s) => {
                      const val = s.values[s.values.length - 1] ?? 0;
                      return (
                        <span key={s.name} className="inline-flex items-center gap-1 tabular-nums">
                          <span
                            className="h-2 w-2 rounded-full"
                            style={{ backgroundColor: s.color }}
                          />
                          {s.name}: <strong className="text-[#111317]">{val.toFixed(1)}°</strong>
                        </span>
                      );
                    })}
                  </div>
                  <span className="tabular-nums">
                    Range {posRange.min.toFixed(1)}° .. {posRange.max.toFixed(1)}°
                  </span>
                </div>
              </>
            )}
          </div>

          {/* Right 5 cols: Instant Joint / Gripper / Base Table + HAL Health */}
          <div className={studioCardClass(false, "flex flex-col overflow-hidden lg:col-span-5")}>
            <div className="flex items-center justify-between border-b border-[#eceef1] bg-[#fafafa] px-4 py-2.5">
              <span className="inline-flex items-center gap-1.5 font-mono text-[9.5px] font-semibold tracking-wider text-slate-600 uppercase">
                <Cpu className="h-3.5 w-3.5 text-[#2563eb]" aria-hidden="true" />
                Live Machine Snapshot
              </span>
              {latestSample?.lastCommand && (
                <span className="max-w-[180px] truncate rounded bg-blue-50 px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-[#2563eb]">
                  {latestSample.lastCommand}
                </span>
              )}
            </div>

            <div className="flex-1 space-y-3 p-3.5">
              {jointNames.length > 0 && latestSample ? (
                <div className="grid grid-cols-2 gap-1.5 font-mono text-[10px]">
                  {jointNames.map((name, idx) => (
                    <div
                      key={name}
                      className="flex items-center justify-between rounded-lg border border-[#eceef1] bg-[#fafafa] px-2.5 py-1.5"
                    >
                      <span className="inline-flex min-w-0 items-center gap-1.5 truncate text-slate-600">
                        <span
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: SERIES_COLORS[idx % SERIES_COLORS.length] }}
                        />
                        <span className="truncate">{name}</span>
                      </span>
                      <span className="shrink-0 font-semibold text-[#111317] tabular-nums">
                        {(latestSample.jointsDeg[name] ?? 0).toFixed(1)}°
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="rounded-lg border border-dashed border-[#e2e5e9] bg-[#fafafa] py-4 text-center text-[11px] text-slate-400">
                  No live joint readings received yet.
                </p>
              )}

              {/* End-Effector Gripper / Mobile Base Row */}
              {(latestSample?.gripperMm !== null && latestSample?.gripperMm !== undefined) ||
              latestSample?.basePose2D ? (
                <div className="flex flex-wrap items-center gap-2 font-mono text-[10px]">
                  {latestSample.gripperMm !== null && (
                    <div className="flex flex-1 items-center justify-between rounded-lg border border-emerald-200/80 bg-emerald-50/40 px-2.5 py-1.5">
                      <span className="font-semibold text-emerald-900">Gripper</span>
                      <span className="font-semibold text-emerald-700 tabular-nums">
                        {latestSample.gripperMm.toFixed(0)} mm
                      </span>
                    </div>
                  )}
                  {latestSample.basePose2D && (
                    <div className="flex flex-1 items-center justify-between rounded-lg border border-[#e2e5e9] bg-[#fafafa] px-2.5 py-1.5">
                      <span className="text-slate-600">Base</span>
                      <span className="font-semibold text-[#111317] tabular-nums">
                        ({latestSample.basePose2D.x.toFixed(2)}, {latestSample.basePose2D.y.toFixed(2)}) m ·{" "}
                        {latestSample.basePose2D.thetaDeg.toFixed(0)}°
                      </span>
                    </div>
                  )}
                </div>
              ) : null}

              {/* Bound HAL Resource Health Pills */}
              {liveExternalState && liveExternalState.resources.length > 0 ? (
                <div className="space-y-1.5 border-t border-[#eceef1] pt-2.5">
                  <span className="block font-mono text-[9px] font-semibold tracking-wider text-slate-400 uppercase">
                    Bound HAL Components ({liveExternalState.resources.length})
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {liveExternalState.resources.map((res) => (
                      <span
                        key={res.id}
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 font-mono text-[9.5px] font-medium ${
                          isSafeStopped
                            ? "border-rose-200 bg-rose-50 text-rose-800"
                            : "border-[#e2e5e9] bg-white text-slate-700"
                        }`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            isSafeStopped ? "bg-rose-500" : "bg-emerald-500"
                          }`}
                        />
                        {res.id}
                        <span className="text-[8.5px] text-slate-400">{res.model}</span>
                      </span>
                    ))}
                  </div>
                </div>
              ) : latestSse && latestSse.resources.length > 0 ? (
                <div className="space-y-1.5 border-t border-[#eceef1] pt-2.5">
                  <span className="block font-mono text-[9px] font-semibold tracking-wider text-slate-400 uppercase">
                    Runtime Resources ({latestSse.resources.length})
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {latestSse.resources.map((res) => (
                      <span
                        key={res.identity}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#e2e5e9] bg-white px-2 py-1 font-mono text-[9.5px]"
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            res.health_status === "healthy" ? "bg-emerald-500" : "bg-rose-500"
                          }`}
                        />
                        {res.identity}
                      </span>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        </div>

        {/* =================================================================
            SECTION 1.5: HIYELX SHIELD TIMELINE & HIL REAL-TO-SIM RMSE PROOF
            ================================================================= */}
        <div
          aria-label="Safety and Sim-to-Real Verification"
          className="grid grid-cols-1 gap-4 lg:grid-cols-12"
        >
          {/* Left 6 cols: Live HIYELX Shield Intervention Timeline */}
          <div
            aria-label="HIYELX Shield Intervention Timeline"
            className={studioCardClass(false, "flex flex-col overflow-hidden lg:col-span-6")}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#eceef1] bg-[#fafafa] px-4 py-2.5">
              <div className="flex items-center gap-2">
                <ShieldCheck
                  className={`h-3.5 w-3.5 ${
                    shieldSummary.safe_stop_count > 0 ? "text-rose-600" : "text-emerald-600"
                  }`}
                  aria-hidden="true"
                />
                <span className="font-mono text-[9.5px] font-semibold tracking-wider text-slate-600 uppercase">
                  HIYELX Shield Timeline
                </span>
                <StatusBadge
                  tone={
                    shieldSummary.safe_stop_count > 0
                      ? "error"
                      : shieldSummary.clipped_count > 0
                        ? "warning"
                        : "success"
                  }
                >
                  {shieldSummary.safe_stop_count > 0
                    ? `${shieldSummary.safe_stop_count} Safe-Stop${shieldSummary.safe_stop_count === 1 ? "" : "s"}`
                    : shieldSummary.clipped_count > 0
                      ? `${shieldSummary.clipped_count} Clipped`
                      : `${shieldSummary.total_evaluations} Checked`}
                </StatusBadge>
              </div>
              {onRefreshObserveProof && (
                <button
                  type="button"
                  aria-label="Refresh Observe proof telemetry"
                  onClick={onRefreshObserveProof}
                  className={studioButtonClass("ghost", "xs")}
                >
                  <RefreshCw className="h-3 w-3" aria-hidden="true" />
                  Refresh
                </button>
              )}
            </div>

            {/* KPI Strip */}
            <div className="grid grid-cols-4 divide-x divide-[#eceef1] border-b border-[#eceef1] bg-white font-mono text-[10px]">
              <div className="px-3 py-2">
                <span className="block text-[8.5px] text-slate-400 uppercase">Allow</span>
                <strong className="text-xs text-emerald-700 tabular-nums">
                  {shieldSummary.allow_count}
                </strong>
              </div>
              <div className="px-3 py-2">
                <span className="block text-[8.5px] text-slate-400 uppercase">Clipped</span>
                <strong className="text-xs text-amber-700 tabular-nums">
                  {shieldSummary.clipped_count}
                </strong>
              </div>
              <div className="px-3 py-2">
                <span className="block text-[8.5px] text-slate-400 uppercase">Safe-Stop</span>
                <strong className="text-xs text-rose-700 tabular-nums">
                  {shieldSummary.safe_stop_count}
                </strong>
              </div>
              <div className="px-3 py-2">
                <span className="block text-[8.5px] text-slate-400 uppercase">Peak Gate</span>
                <strong className="text-xs text-[#111317] tabular-nums">
                  {shieldSummary.max_latency_ms.toFixed(2)} ms
                </strong>
              </div>
            </div>

            {/* Verdict Filter Strip */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#eceef1] bg-[#fafafa] px-3 py-1.5">
              <div role="group" aria-label="Shield verdict filters" className="flex items-center gap-1">
                {(
                  [
                    { id: "ALL" as const, label: `All (${shieldEvents.length})` },
                    { id: "safe_stop" as const, label: "Safe-Stop" },
                    { id: "clipped" as const, label: "Clipped" },
                    { id: "allow" as const, label: "Allow" },
                  ] as const
                ).map((pill) => (
                  <button
                    key={pill.id}
                    type="button"
                    aria-pressed={shieldVerdictFilter === pill.id}
                    onClick={() => setShieldVerdictFilter(pill.id)}
                    className={`rounded-md px-2 py-0.5 font-mono text-[9px] font-semibold transition ${
                      shieldVerdictFilter === pill.id
                        ? pill.id === "safe_stop"
                          ? "bg-rose-600 text-white"
                          : pill.id === "clipped"
                            ? "bg-amber-600 text-white"
                            : "bg-[#111317] text-white"
                        : "bg-white text-slate-600 hover:bg-slate-100"
                    }`}
                  >
                    {pill.label}
                  </button>
                ))}
              </div>
              <span className="text-[9.5px] text-slate-400">
                Best-effort software gate (non-certified)
              </span>
            </div>

            {/* Live Verdict Timeline */}
            <div className="max-h-[250px] min-h-[168px] flex-1 overflow-y-auto overscroll-contain p-3">
              {filteredShieldEvents.length === 0 ? (
                <div className="flex h-full min-h-[144px] flex-col items-center justify-center rounded-xl border border-dashed border-[#d6dae0] bg-[#fafafa] p-4 text-center">
                  <p className="text-xs font-semibold text-slate-700">
                    {shieldEvents.length === 0
                      ? "No HIYELX Shield verdicts recorded yet"
                      : "No verdicts match the selected filter"}
                  </p>
                  <p className="mt-1 max-w-sm text-[11px] leading-relaxed text-slate-400">
                    Run <code className="font-mono text-[10px]">hiyelx policy test</code> or invoke{" "}
                    <code className="font-mono text-[10px]">POST /api/v1/policy/shield</code> via
                    Cortex / StudioHost to audit live allow, clip, and safe-stop interventions here.
                  </p>
                </div>
              ) : (
                <ul className="space-y-2">
                  {filteredShieldEvents.map((ev) => {
                    const tone =
                      ev.verdict === "safe_stop"
                        ? "border-rose-200 bg-rose-50/40"
                        : ev.verdict === "clipped"
                          ? "border-amber-200 bg-amber-50/40"
                          : "border-emerald-200/80 bg-emerald-50/30";
                    const badge =
                      ev.verdict === "safe_stop"
                        ? "bg-rose-100 text-rose-800"
                        : ev.verdict === "clipped"
                          ? "bg-amber-100 text-amber-800"
                          : "bg-emerald-100 text-emerald-800";
                    return (
                      <li
                        key={ev.event_id}
                        className={`rounded-xl border px-3 py-2 text-[11px] ${tone}`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[9.5px]">
                          <div className="flex items-center gap-1.5">
                            <span className={`rounded px-1.5 py-0.5 font-bold uppercase ${badge}`}>
                              {ev.verdict}
                            </span>
                            <span className="font-semibold text-[#111317]">{ev.policy_id}</span>
                            <span className="text-slate-400">· {ev.scenario}</span>
                          </div>
                          <span className="text-slate-500 tabular-nums">
                            #{ev.sequence} · {ev.latency_ms.toFixed(2)} ms
                          </span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono text-[9.5px] text-slate-600 tabular-nums">
                          <span>robot: {ev.robot_id}</span>
                          <span>clearance: {(ev.min_clearance_m * 1000).toFixed(1)} mm</span>
                          <span>torque: {(ev.peak_torque_ratio * 100).toFixed(0)}%</span>
                          {ev.clipped_joints.length > 0 && (
                            <span className="text-amber-800">
                              clipped: {ev.clipped_joints.join(", ")}
                            </span>
                          )}
                        </div>
                        {ev.violation_codes.length > 0 && (
                          <div className="mt-1.5 flex flex-wrap items-center gap-1">
                            {ev.violation_codes.map((code, idx) => (
                              <span
                                key={`${ev.event_id}-${code}-${idx}`}
                                className="rounded bg-rose-100/90 px-1.5 py-0.5 font-mono text-[8.5px] font-semibold text-rose-800"
                              >
                                {code}
                              </span>
                            ))}
                            {ev.violation_messages[0] && (
                              <span className="text-[10.5px] text-rose-900">
                                {ev.violation_messages[0]}
                              </span>
                            )}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>

          {/* Right 6 cols: HIL Real-to-Sim RMSE Calibration Evidence Card */}
          <div
            aria-label="HIL Real-to-Sim RMSE Evidence"
            className={studioCardClass(false, "flex flex-col overflow-hidden lg:col-span-6")}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#eceef1] bg-[#fafafa] px-4 py-2.5">
              <div className="flex items-center gap-2">
                <SlidersHorizontal className="h-3.5 w-3.5 text-[#2563eb]" aria-hidden="true" />
                <span className="font-mono text-[9.5px] font-semibold tracking-wider text-slate-600 uppercase">
                  HIL Real-to-Sim RMSE
                </span>
                {activeHilReport && (
                  <StatusBadge tone={activeHilReport.passed ? "success" : "error"}>
                    {activeHilReport.passed ? "PASS" : "FAIL"} ·{" "}
                    {activeHilReport.overall_position_rmse_deg.toFixed(2)}°
                  </StatusBadge>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                {mergedHilReports.length > 1 && (
                  <select
                    aria-label="Select HIL comparison report"
                    className="rounded-md border border-[#e2e5e9] bg-white px-2 py-1 font-mono text-[9.5px] text-[#111317]"
                    value={Math.min(selectedHilIdx, mergedHilReports.length - 1)}
                    onChange={(e) => setSelectedHilIdx(Number(e.target.value))}
                  >
                    {mergedHilReports.map((rep, idx) => (
                      <option
                        key={`${rep.robot_id}-${rep.profile_name}-${idx}`}
                        value={idx}
                      >
                        {rep.robot_id} · {rep.overall_position_rmse_deg.toFixed(2)}°
                      </option>
                    ))}
                  </select>
                )}
                <input
                  ref={hilFileInputRef}
                  type="file"
                  accept="application/json,.json"
                  aria-label="Upload HIL comparison report JSON"
                  className="hidden"
                  onChange={handleHilReportFileChange}
                />
                <button
                  type="button"
                  onClick={() => hilFileInputRef.current?.click()}
                  className={studioButtonClass("secondary", "xs")}
                >
                  <Upload className="h-3 w-3" aria-hidden="true" />
                  Import Report JSON
                </button>
              </div>
            </div>

            {hilImportError && (
              <div className="border-b border-rose-200 bg-rose-50 px-4 py-1.5 text-[10.5px] font-medium text-rose-800">
                {hilImportError}
              </div>
            )}

            <div className="flex-1 p-3.5">
              {activeHilReport === null ? (
                <div className="flex h-full min-h-[212px] flex-col items-center justify-center rounded-xl border border-dashed border-[#d6dae0] bg-[#fafafa] p-5 text-center">
                  <p className="text-xs font-semibold text-slate-700">
                    No HIL Real-to-Sim RMSE Report Loaded
                  </p>
                  <p className="mt-1 max-w-md text-[11px] leading-relaxed text-slate-400">
                    Generate a real 500 Hz Forge comparison from a physical bench or LeRobot v2.1
                    trace, then import the JSON artifact here:
                  </p>
                  <code className="mt-2 rounded-lg border border-[#e2e5e9] bg-white px-2.5 py-1 font-mono text-[10px] text-[#111317]">
                    hiyelx hil-compare trace.json --design so-101 --out hil_report.json
                  </code>
                </div>
              ) : (
                <div className="space-y-3">
                  {/* Report Metadata & Summary Metrics */}
                  <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[9.5px] text-slate-600">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold text-[#111317]">
                        {activeHilReport.robot_id}
                      </span>
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-700">
                        {activeHilReport.profile_name}
                      </span>
                      <span
                        className={`rounded px-1.5 py-0.5 font-semibold ${
                          activeHilReport.provenance_source === "sysid_measured"
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-blue-50 text-[#2563eb]"
                        }`}
                      >
                        {activeHilReport.provenance_source}
                      </span>
                    </div>
                    <span className="tabular-nums text-slate-500">
                      {activeHilReport.trace_source_kind} · {activeHilReport.sample_count} samples @{" "}
                      {(1 / activeHilReport.dt_s).toFixed(0)} Hz
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-2 font-mono text-[10px]">
                    <div className="rounded-lg border border-[#eceef1] bg-[#fafafa] px-2.5 py-2">
                      <span className="block text-[8.5px] text-slate-400 uppercase">
                        Overall RMSE
                      </span>
                      <strong className="text-xs text-[#111317] tabular-nums">
                        {activeHilReport.overall_position_rmse_deg.toFixed(3)}°
                      </strong>
                      <span className="ml-1 text-[9px] text-slate-400 tabular-nums">
                        / {activeHilReport.max_rmse_deg_threshold.toFixed(1)}°
                      </span>
                    </div>
                    <div className="rounded-lg border border-[#eceef1] bg-[#fafafa] px-2.5 py-2">
                      <span className="block text-[8.5px] text-slate-400 uppercase">
                        Worst Joint
                      </span>
                      <strong className="block truncate text-xs text-[#111317]">
                        {activeHilReport.worst_joint}
                      </strong>
                      <span className="text-[9px] text-slate-500 tabular-nums">
                        {activeHilReport.worst_joint_rmse_deg.toFixed(3)}°
                      </span>
                    </div>
                    <div className="rounded-lg border border-[#eceef1] bg-[#fafafa] px-2.5 py-2">
                      <span className="block text-[8.5px] text-slate-400 uppercase">
                        Mean Est. Lag
                      </span>
                      <strong className="text-xs text-[#111317] tabular-nums">
                        {activeHilReport.mean_estimated_lag_ms.toFixed(1)} ms
                      </strong>
                    </div>
                  </div>

                  {/* Per-Joint RMSE Bars */}
                  <div className="max-h-[145px] space-y-1.5 overflow-y-auto overscroll-contain pr-1 font-mono text-[9.5px]">
                    {activeHilReport.joints.map((joint) => {
                      const pct = Math.min(
                        100,
                        (joint.position_rmse_deg / Math.max(0.1, activeHilReport.max_rmse_deg_threshold)) *
                          100,
                      );
                      const overLimit =
                        joint.position_rmse_deg > activeHilReport.max_rmse_deg_threshold;
                      return (
                        <div
                          key={joint.joint_name}
                          className="rounded-lg border border-[#eceef1] bg-white px-2.5 py-1.5"
                        >
                          <div className="flex items-center justify-between gap-2 tabular-nums">
                            <span className="truncate font-semibold text-[#111317]">
                              {joint.joint_name}
                            </span>
                            <span className="shrink-0 text-slate-600">
                              RMSE <strong>{joint.position_rmse_deg.toFixed(3)}°</strong> · Max{" "}
                              {joint.max_abs_error_deg.toFixed(2)}° · Lag{" "}
                              {joint.estimated_lag_ms.toFixed(1)} ms
                            </span>
                          </div>
                          <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                            <div
                              className={`h-full rounded-full ${
                                overLimit ? "bg-rose-500" : "bg-emerald-500"
                              }`}
                              style={{ width: `${Math.max(4, pct)}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <p className="text-[9.5px] text-slate-400">
                    {activeHilReport.safety_disclaimer}
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* =================================================================
            SECTION 2: EMBEDDED LOGS & FAULT INSPECTOR (UNIFIED DIAGNOSTICS)
            ================================================================= */}
        <div
          aria-label="Monitor Logs and Fault Inspector"
          className="grid grid-cols-1 gap-4 lg:grid-cols-12"
        >
          {/* Left 7 cols: Structured Log Console */}
          <div className={studioCardClass(false, "flex flex-col overflow-hidden lg:col-span-7")}>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#eceef1] bg-[#fafafa] px-4 py-2.5">
              <div className="flex items-center gap-2">
                <Terminal className="h-3.5 w-3.5 text-[#2563eb]" aria-hidden="true" />
                <span className="font-mono text-[9.5px] font-semibold tracking-wider text-slate-600 uppercase">
                  Machine Logs &amp; Events
                </span>
                <span className="rounded-full bg-slate-200/80 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-slate-700 tabular-nums">
                  {filteredLogs.length === logs.length
                    ? `${logs.length}`
                    : `${filteredLogs.length}/${logs.length}`}
                </span>
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  aria-label="Copy logs as JSONL"
                  disabled={filteredLogs.length === 0}
                  onClick={handleCopyJsonl}
                  className={studioButtonClass("secondary", "xs")}
                >
                  {copiedJsonl ? (
                    <Check className="h-3 w-3 text-emerald-600" aria-hidden="true" />
                  ) : (
                    <Copy className="h-3 w-3" aria-hidden="true" />
                  )}
                  {copiedJsonl ? "Copied" : "JSONL"}
                </button>
                <button
                  type="button"
                  aria-label="Export logs as JSONL"
                  disabled={filteredLogs.length === 0}
                  onClick={handleExportJsonl}
                  className={studioButtonClass("secondary", "xs")}
                >
                  <Download className="h-3 w-3" aria-hidden="true" />
                  Export
                </button>
                {onClearLogs && logs.length > 0 && (
                  <button
                    type="button"
                    aria-label="Clear machine logs"
                    onClick={onClearLogs}
                    className={studioButtonClass("ghost", "xs")}
                  >
                    <Trash2 className="h-3 w-3" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>

            {/* Search + Severity Filter Bar */}
            <div className="flex flex-wrap items-center gap-2 border-b border-[#eceef1] bg-white px-3 py-2">
              <div role="group" aria-label="Log severity filters" className="flex items-center gap-1">
                {(
                  [
                    { id: "ALL" as const, label: `All (${logCounts.ALL})` },
                    { id: "ERROR" as const, label: `Errors (${logCounts.ERROR})` },
                    { id: "WARNING" as const, label: `Warn (${logCounts.WARNING})` },
                    { id: "INFO" as const, label: `Info (${logCounts.INFO})` },
                  ] as const
                ).map((pill) => (
                  <button
                    key={pill.id}
                    type="button"
                    aria-pressed={logLevelFilter === pill.id}
                    onClick={() => setLogLevelFilter(pill.id)}
                    className={`rounded-md px-2 py-0.5 font-mono text-[9.5px] font-semibold transition ${
                      logLevelFilter === pill.id
                        ? pill.id === "ERROR"
                          ? "bg-rose-600 text-white"
                          : pill.id === "WARNING"
                            ? "bg-amber-600 text-white"
                            : "bg-[#111317] text-white"
                        : pill.id === "ERROR" && logCounts.ERROR > 0
                          ? "bg-rose-50 text-rose-700 hover:bg-rose-100"
                          : "bg-[#f4f5f6] text-slate-600 hover:bg-slate-200"
                    }`}
                  >
                    {pill.label}
                  </button>
                ))}
              </div>

              <div className="relative min-w-[140px] flex-1">
                <Search
                  className="pointer-events-none absolute top-1.5 left-2 h-3 w-3 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  aria-label="Search structured logs"
                  type="text"
                  placeholder="Search source, fault, message..."
                  value={logQuery}
                  onChange={(e) => setLogQuery(e.target.value)}
                  className="w-full rounded-md border border-[#e2e5e9] bg-[#fafafa] py-1 pr-2 pl-6 font-mono text-[10px] text-[#111317] outline-none focus:border-[#2563eb] focus:bg-white"
                />
              </div>

              {correlationFilter && (
                <span className="inline-flex items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-2 py-0.5 font-mono text-[9.5px] font-semibold text-[#2563eb]">
                  corr: {correlationFilter}
                  <button
                    type="button"
                    aria-label="Clear correlation ID filter"
                    onClick={() => setCorrelationFilter("")}
                    className="rounded hover:bg-blue-100"
                  >
                    <X className="h-3 w-3" aria-hidden="true" />
                  </button>
                </span>
              )}
            </div>

            {/* Dark Engineering Log Stream */}
            <div className="max-h-[340px] min-h-[220px] overflow-y-auto overscroll-contain bg-[#0f172a] font-mono text-[10px] text-slate-200">
              {filteredLogs.length === 0 ? (
                <div className="flex h-[220px] flex-col items-center justify-center p-6 text-center text-slate-400">
                  <p className="text-[11px] font-medium text-slate-300">
                    {logs.length === 0
                      ? "No logs recorded for this session yet."
                      : "No logs match the current filter."}
                  </p>
                  <p className="mt-1 text-[10px] text-slate-500">
                    Python SDK commands, safe stops, collision blocks, and correlated Replay faults
                    appear here in real time.
                  </p>
                </div>
              ) : (
                <ul className="divide-y divide-slate-800/80">
                  {filteredLogs.map((entry, idx) => {
                    const isErr = entry.level === "ERROR";
                    const isWarn = entry.level === "WARNING";
                    return (
                      <li
                        key={`${entry.sequence_number}-${entry.correlation_id}-${entry.source}-${idx}`}
                        className="px-3.5 py-2 transition hover:bg-slate-800/50"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-1.5">
                            <span
                              className={`shrink-0 rounded px-1.5 py-0.2 text-[8.5px] font-bold ${
                                isErr
                                  ? "bg-rose-500/20 text-rose-300"
                                  : isWarn
                                    ? "bg-amber-500/20 text-amber-300"
                                    : "bg-sky-500/15 text-sky-300"
                              }`}
                            >
                              {entry.level}
                            </span>
                            <span className="truncate font-semibold text-white">
                              {entry.source}
                            </span>
                          </div>
                          <div className="flex items-center gap-2 text-[9px] text-slate-400">
                            <button
                              type="button"
                              onClick={() => setCorrelationFilter(entry.correlation_id)}
                              className="rounded bg-slate-800 px-1.5 py-0.5 text-sky-300 hover:bg-slate-700"
                            >
                              {entry.correlation_id}
                            </button>
                            <span className="tabular-nums">#{entry.sequence_number}</span>
                          </div>
                        </div>
                        <p className="mt-1 font-sans text-[11px] text-slate-300">{entry.message}</p>
                        {entry.fault_code && (
                          <span className="mt-1 inline-block rounded bg-rose-500/20 px-1.5 py-0.2 text-[8.5px] font-semibold text-rose-300">
                            fault: {entry.fault_code}
                          </span>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>

          {/* Right 5 cols: Active Faults & Guided Root-Cause Inspector */}
          <div className={studioCardClass(false, "flex flex-col overflow-hidden lg:col-span-5")}>
            <div className="flex items-center justify-between border-b border-[#eceef1] bg-[#fafafa] px-4 py-2.5">
              <div className="flex items-center gap-1.5">
                <AlertOctagon
                  className={`h-3.5 w-3.5 ${activeFaults.length > 0 ? "text-rose-600" : "text-emerald-600"}`}
                  aria-hidden="true"
                />
                <span className="font-mono text-[9.5px] font-semibold tracking-wider text-slate-600 uppercase">
                  Fault Inspector ({activeFaults.length})
                </span>
              </div>
              <StatusBadge tone={activeFaults.length > 0 ? "error" : "success"}>
                {activeFaults.length > 0 ? "Attention Needed" : "Healthy"}
              </StatusBadge>
            </div>

            <div className="max-h-[390px] min-h-[220px] flex-1 overflow-y-auto overscroll-contain p-3.5">
              {activeFaults.length === 0 ? (
                <div className="flex h-full min-h-[190px] flex-col items-center justify-center rounded-xl border border-dashed border-[#d6dae0] bg-[#fafafa] p-5 text-center">
                  <p className="text-xs font-semibold text-slate-700">No Active Faults</p>
                  <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
                    When a collision, safe-stop, joint limit, or torque fault occurs, root-cause
                    guidance appears here automatically alongside the logs.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {activeFaults.map(({ record, diagnosis }) => (
                    <article
                      key={`${diagnosis.faultCode}-${record.correlation_id}`}
                      className="rounded-xl border border-rose-200/90 bg-white p-3.5 shadow-2xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 font-semibold text-rose-900">
                          <AlertOctagon
                            className="h-3.5 w-3.5 shrink-0 text-rose-600"
                            aria-hidden="true"
                          />
                          {diagnosis.title}
                        </span>
                        <StatusBadge tone={diagnosis.severity === "error" ? "error" : "warning"}>
                          {diagnosis.faultCode}
                        </StatusBadge>
                      </div>
                      <p className="mt-1 font-mono text-[9.5px] text-slate-500">
                        {record.source} · {record.correlation_id}
                      </p>

                      <div className="mt-2.5 rounded-lg border border-[#eceef1] bg-[#fafafa] p-2.5">
                        <p className="font-mono text-[9px] font-semibold tracking-wider text-slate-500 uppercase">
                          Likely Causes
                        </p>
                        <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[10.5px] text-slate-700">
                          {diagnosis.likelyCauses.map((cause, idx) => (
                            <li key={idx}>{cause}</li>
                          ))}
                        </ul>
                      </div>

                      <div className="mt-2 rounded-lg border border-emerald-200/70 bg-emerald-50/50 p-2.5">
                        <p className="font-mono text-[9px] font-semibold tracking-wider text-emerald-800 uppercase">
                          Recommended Checks
                        </p>
                        <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[10.5px] text-emerald-900">
                          {diagnosis.recommendedChecks.map((check, idx) => (
                            <li key={idx}>{check}</li>
                          ))}
                        </ul>
                      </div>

                      <div className="mt-2 flex items-center justify-end gap-1.5 border-t border-[#eceef1] pt-2">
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
                            Open Operate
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
      </div>
    </section>
  );
}
