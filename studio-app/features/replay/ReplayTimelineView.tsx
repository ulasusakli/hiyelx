import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Box,
  History,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  SkipBack,
  SkipForward,
} from "lucide-react";
import type { ReplayRunSummary, ReplayTimeline } from "@hiyelx/api-client";
import type { StructuredLogRecord } from "@hiyelx/telemetry";
import type { RealToSimFaultKind, RealToSimHandoff } from "../simulation/sceneTypes.ts";

function mapFaultCodeToSimKind(faultCode: string | null): RealToSimFaultKind | null {
  if (!faultCode) return null;
  const upper = faultCode.toUpperCase();
  if (upper.includes("TORQUE")) return "torque_saturation";
  if (upper.includes("LATENCY") || upper.includes("DEADLINE")) return "latency";
  if (upper.includes("PACKET")) return "packet_loss";
  if (upper.includes("SENSOR") || upper.includes("DISCONNECT")) return "sensor_disconnect";
  if (upper.includes("COLLISION") || upper.includes("OBSTACLE")) return "obstacle_collision";
  return null;
}

const SPEED_OPTIONS = [0.5, 1.0, 2.0] as const;

const SAMPLE_TIMELINES: readonly ReplayTimeline[] = [
  {
    schema_version: "1",
    total_duration_ms: 1420,
    fault_count: 1,
    run: {
      run_id: "11111111-2222-4333-8444-555555555555",
      session_id: "arm-6dof-sim",
      started_at: "2026-11-26T10:15:00.000000Z",
      ended_at: "2026-11-26T10:15:01.420000Z",
      result: "runtime_failed",
      stop_reason: "runtime_failure",
      platform: "darwin",
      package_version: "1.0.0",
      event_count: 6,
      duration_ms: 1420,
    },
    frames: [
      {
        sequence: 0,
        offset_ms: 0,
        recorded_at: "2026-11-26T10:15:00.000000Z",
        resource_identity: null,
        event_type: "runtime_start",
        outcome: "requested",
        severity: "info",
        summary: "runtime start requested",
        lifecycle_state: null,
        health_status: null,
        fault_code: null,
        active_resources: [],
      },
      {
        sequence: 1,
        offset_ms: 42,
        recorded_at: "2026-11-26T10:15:00.042000Z",
        resource_identity: "base_imu",
        event_type: "resource_start",
        outcome: "succeeded",
        severity: "info",
        summary: "resource start succeeded",
        lifecycle_state: "running",
        health_status: "healthy",
        fault_code: null,
        active_resources: [
          {
            identity: "base_imu",
            lifecycle_state: "running",
            health_status: "healthy",
            last_event_type: "resource_start",
            last_outcome: "succeeded",
          },
        ],
      },
      {
        sequence: 2,
        offset_ms: 118,
        recorded_at: "2026-11-26T10:15:00.118000Z",
        resource_identity: "shoulder_servo",
        event_type: "resource_start",
        outcome: "succeeded",
        severity: "info",
        summary: "resource start succeeded",
        lifecycle_state: "running",
        health_status: "healthy",
        fault_code: null,
        active_resources: [
          {
            identity: "base_imu",
            lifecycle_state: "running",
            health_status: "healthy",
            last_event_type: "resource_start",
            last_outcome: "succeeded",
          },
          {
            identity: "shoulder_servo",
            lifecycle_state: "running",
            health_status: "healthy",
            last_event_type: "resource_start",
            last_outcome: "succeeded",
          },
        ],
      },
      {
        sequence: 3,
        offset_ms: 210,
        recorded_at: "2026-11-26T10:15:00.210000Z",
        resource_identity: null,
        event_type: "runtime_running",
        outcome: "succeeded",
        severity: "info",
        summary: "runtime running (50 Hz sim loop)",
        lifecycle_state: null,
        health_status: null,
        fault_code: null,
        active_resources: [
          {
            identity: "base_imu",
            lifecycle_state: "running",
            health_status: "healthy",
            last_event_type: "resource_start",
            last_outcome: "succeeded",
          },
          {
            identity: "shoulder_servo",
            lifecycle_state: "running",
            health_status: "healthy",
            last_event_type: "resource_start",
            last_outcome: "succeeded",
          },
        ],
      },
      {
        sequence: 4,
        offset_ms: 980,
        recorded_at: "2026-11-26T10:15:00.980000Z",
        resource_identity: "shoulder_servo",
        event_type: "safe_stop",
        outcome: "failed",
        severity: "error",
        summary: "torque_saturation on shoulder_servo: 162% of max_torque_nm",
        lifecycle_state: "failed",
        health_status: "degraded",
        fault_code: "TORQUE_SATURATION",
        active_resources: [
          {
            identity: "base_imu",
            lifecycle_state: "running",
            health_status: "healthy",
            last_event_type: "resource_start",
            last_outcome: "succeeded",
          },
          {
            identity: "shoulder_servo",
            lifecycle_state: "failed",
            health_status: "degraded",
            last_event_type: "safe_stop",
            last_outcome: "failed",
          },
        ],
      },
      {
        sequence: 5,
        offset_ms: 1420,
        recorded_at: "2026-11-26T10:15:01.420000Z",
        resource_identity: null,
        event_type: "runtime_stopped",
        outcome: "succeeded",
        severity: "info",
        summary: "runtime stopped safely after deterministic rollback",
        lifecycle_state: null,
        health_status: null,
        fault_code: null,
        active_resources: [
          {
            identity: "base_imu",
            lifecycle_state: "stopped",
            health_status: "healthy",
            last_event_type: "resource_shutdown",
            last_outcome: "succeeded",
          },
          {
            identity: "shoulder_servo",
            lifecycle_state: "stopped",
            health_status: "degraded",
            last_event_type: "safe_stop",
            last_outcome: "failed",
          },
        ],
      },
    ],
  },
  {
    schema_version: "1",
    total_duration_ms: 860,
    fault_count: 0,
    run: {
      run_id: "22222222-3333-4444-8555-666666666666",
      session_id: "rover-sim",
      started_at: "2026-11-26T09:40:00.000000Z",
      ended_at: "2026-11-26T09:40:00.860000Z",
      result: "completed",
      stop_reason: "cli_stop",
      platform: "linux",
      package_version: "1.0.0",
      event_count: 4,
      duration_ms: 860,
    },
    frames: [
      {
        sequence: 0,
        offset_ms: 0,
        recorded_at: "2026-11-26T09:40:00.000000Z",
        resource_identity: null,
        event_type: "runtime_start",
        outcome: "requested",
        severity: "info",
        summary: "runtime start requested",
        lifecycle_state: null,
        health_status: null,
        fault_code: null,
        active_resources: [],
      },
      {
        sequence: 1,
        offset_ms: 85,
        recorded_at: "2026-11-26T09:40:00.085000Z",
        resource_identity: "drive_motor",
        event_type: "resource_start",
        outcome: "succeeded",
        severity: "info",
        summary: "resource start succeeded",
        lifecycle_state: "running",
        health_status: "healthy",
        fault_code: null,
        active_resources: [
          {
            identity: "drive_motor",
            lifecycle_state: "running",
            health_status: "healthy",
            last_event_type: "resource_start",
            last_outcome: "succeeded",
          },
        ],
      },
      {
        sequence: 2,
        offset_ms: 240,
        recorded_at: "2026-11-26T09:40:00.240000Z",
        resource_identity: null,
        event_type: "runtime_running",
        outcome: "succeeded",
        severity: "info",
        summary: "runtime running",
        lifecycle_state: null,
        health_status: null,
        fault_code: null,
        active_resources: [
          {
            identity: "drive_motor",
            lifecycle_state: "running",
            health_status: "healthy",
            last_event_type: "resource_start",
            last_outcome: "succeeded",
          },
        ],
      },
      {
        sequence: 3,
        offset_ms: 860,
        recorded_at: "2026-11-26T09:40:00.860000Z",
        resource_identity: null,
        event_type: "runtime_stopped",
        outcome: "succeeded",
        severity: "info",
        summary: "runtime stopped cleanly",
        lifecycle_state: null,
        health_status: null,
        fault_code: null,
        active_resources: [
          {
            identity: "drive_motor",
            lifecycle_state: "stopped",
            health_status: "healthy",
            last_event_type: "resource_shutdown",
            last_outcome: "succeeded",
          },
        ],
      },
    ],
  },
];

export function ReplayTimelineView({
  connectedOrigin,
  liveRuns,
  liveTimeline,
  onSelectRun,
  onRefreshRuns,
  onCorrelateFault,
  onReplayInForge,
}: {
  readonly connectedOrigin: string | null;
  readonly liveRuns: readonly ReplayRunSummary[];
  readonly liveTimeline: ReplayTimeline | null;
  readonly onSelectRun: (runId: string) => void;
  readonly onRefreshRuns: () => void;
  readonly onCorrelateFault: (record: StructuredLogRecord) => void;
  readonly onReplayInForge?: (handoff: RealToSimHandoff) => void;
}) {
  const isLive = connectedOrigin !== null && liveRuns.length > 0;
  const availableRuns: readonly ReplayRunSummary[] = useMemo(
    () => (isLive ? liveRuns : SAMPLE_TIMELINES.map((item) => item.run)),
    [isLive, liveRuns],
  );

  const [selectedRunId, setSelectedRunId] = useState<string>(
    () => availableRuns[0]?.run_id ?? "",
  );
  const [frameIndex, setFrameIndex] = useState<number>(0);
  const [playing, setPlaying] = useState<boolean>(false);
  const [speedMult, setSpeedMult] = useState<(typeof SPEED_OPTIONS)[number]>(1.0);

  useEffect(() => {
    if (
      availableRuns.length > 0 &&
      !availableRuns.some((item) => item.run_id === selectedRunId)
    ) {
      setSelectedRunId(availableRuns[0]!.run_id);
      setFrameIndex(0);
      setPlaying(false);
    }
  }, [availableRuns, selectedRunId]);

  const activeTimeline: ReplayTimeline | null = useMemo(() => {
    if (isLive && liveTimeline !== null && liveTimeline.run.run_id === selectedRunId) {
      return liveTimeline;
    }
    return SAMPLE_TIMELINES.find((item) => item.run.run_id === selectedRunId) ?? SAMPLE_TIMELINES[0] ?? null;
  }, [isLive, liveTimeline, selectedRunId]);

  const frames = activeTimeline?.frames ?? [];
  const safeIndex = Math.min(Math.max(0, frameIndex), Math.max(0, frames.length - 1));
  const currentFrame = frames[safeIndex] ?? null;

  useEffect(() => {
    if (!playing || frames.length <= 1) return;
    const intervalMs = Math.max(120, Math.round(520 / speedMult));
    const timer = window.setInterval(() => {
      setFrameIndex((prev) => {
        if (prev >= frames.length - 1) {
          setPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [frames.length, playing, speedMult]);

  function handleSelectRun(runId: string) {
    setSelectedRunId(runId);
    setFrameIndex(0);
    setPlaying(false);
    if (isLive) {
      onSelectRun(runId);
    }
  }

  function handleJumpToFault() {
    const faultIdx = frames.findIndex(
      (f, idx) => idx > safeIndex && (f.fault_code !== null || f.severity === "error"),
    );
    if (faultIdx !== -1) {
      setFrameIndex(faultIdx);
      setPlaying(false);
      return;
    }
    const firstFault = frames.findIndex((f) => f.fault_code !== null || f.severity === "error");
    if (firstFault !== -1) {
      setFrameIndex(firstFault);
      setPlaying(false);
    }
  }

  function handleCycleSpeed() {
    const idx = SPEED_OPTIONS.indexOf(speedMult);
    setSpeedMult(SPEED_OPTIONS[(idx + 1) % SPEED_OPTIONS.length]!);
  }

  function handleSendCurrentToDiagnostics() {
    if (!currentFrame || !activeTimeline) return;
    onCorrelateFault({
      schema_version: "1",
      sequence_number: currentFrame.sequence,
      timestamp_utc: currentFrame.recorded_at,
      level: currentFrame.severity === "error" ? "ERROR" : "WARNING",
      source: currentFrame.resource_identity ?? `replay.${activeTimeline.run.session_id}`,
      correlation_id: `replay-${activeTimeline.run.run_id.slice(0, 8)}-seq-${currentFrame.sequence}`,
      fault_code: currentFrame.fault_code,
      message: currentFrame.summary,
    });
  }

  function handleSendCurrentToForge() {
    if (!currentFrame || !activeTimeline || !onReplayInForge) return;
    onReplayInForge({
      runId: activeTimeline.run.run_id,
      sessionId: activeTimeline.run.session_id,
      sequence: currentFrame.sequence,
      offsetMs: currentFrame.offset_ms,
      faultCode: currentFrame.fault_code,
      resourceIdentity: currentFrame.resource_identity,
      summary: currentFrame.summary,
      suggestedFaultKind: mapFaultCodeToSimKind(currentFrame.fault_code),
      createdAt: new Date().toISOString(),
    });
  }

  const totalDurationMs = activeTimeline?.total_duration_ms ?? 0;

  return (
    <section
      aria-label="History SQLite Replay Timeline Player"
      className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-[#f6f8fb] text-xs text-slate-900"
    >
      {/* Clean Minimal Light Context Strip */}
      <div className="flex items-center justify-between border-b border-slate-200/80 bg-white px-6 py-3">
        <div className="flex items-center gap-3">
          <History className="h-4 w-4 text-blue-600" aria-hidden="true" />
          <span className="font-semibold tracking-[0.04em] text-slate-900">HIYELX Replay</span>
          <span className="text-slate-300">/</span>
          <span className="font-mono text-[11px] text-slate-500">history.sqlite3 · Read-Only</span>
        </div>

        <div className="flex items-center gap-2.5">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono text-[10.5px] text-slate-600">
            <span
              className={`h-1.5 w-1.5 rounded-full ${isLive ? "bg-emerald-500" : "bg-blue-600"}`}
            />
            {isLive ? `Host · ${connectedOrigin}` : "Sample SQLite Runs"}
          </span>

          {connectedOrigin && (
            <button
              type="button"
              onClick={onRefreshRuns}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 transition hover:bg-slate-50"
            >
              <RefreshCw className="h-3 w-3" aria-hidden="true" />
              Refresh
            </button>
          )}
        </div>
      </div>

      {/* Spacious Two-Column Layout */}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-5 p-6 lg:grid-cols-12">
        {/* Left White Run List Card */}
        <aside
          aria-label="Persisted runtime runs"
          className="flex min-h-0 flex-col gap-3 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs lg:col-span-4"
        >
          <div className="flex items-center justify-between text-[11px] font-medium text-slate-500">
            <span>Recorded Runs</span>
            <span className="font-mono text-[10.5px] text-slate-400">{availableRuns.length}</span>
          </div>

          <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto">
            {availableRuns.map((run) => {
              const selected = run.run_id === selectedRunId;
              const isFault = run.result !== null && run.result !== "completed";
              return (
                <button
                  key={run.run_id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => handleSelectRun(run.run_id)}
                  className={`flex flex-col gap-1.5 rounded-xl border p-3.5 text-left transition ${
                    selected
                      ? "border-blue-500 bg-blue-50/50 ring-2 ring-blue-500/10"
                      : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/60"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-900">{run.session_id}</span>
                    <span
                      className={`rounded-full border px-2 py-0.5 font-mono text-[10px] font-medium ${
                        isFault
                          ? "border-rose-200 bg-rose-50 text-rose-700"
                          : "border-emerald-200 bg-emerald-50 text-emerald-700"
                      }`}
                    >
                      {run.result ?? "active"}
                    </span>
                  </div>
                  <div className="flex items-center justify-between font-mono text-[10.5px] text-slate-500">
                    <span>{run.run_id.slice(0, 8)}</span>
                    <span>
                      {run.event_count} events · {run.duration_ms.toFixed(0)} ms
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </aside>

        {/* Right Primary Timeline & State Reconstruction Surface */}
        <div className="flex min-h-0 flex-col gap-5 rounded-2xl border border-slate-200/90 bg-white p-6 shadow-xs lg:col-span-8">
          {activeTimeline && currentFrame ? (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[11px] font-semibold text-blue-600">
                      seq #{currentFrame.sequence}
                    </span>
                    <span className="text-slate-300">·</span>
                    <span className="font-mono text-[11px] text-slate-500">
                      +{currentFrame.offset_ms.toFixed(1)} ms
                    </span>
                    {currentFrame.fault_code && (
                      <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-rose-700">
                        <ShieldAlert className="h-3 w-3" aria-hidden="true" />
                        {currentFrame.fault_code}
                      </span>
                    )}
                  </div>
                  <h2 className="text-sm font-semibold text-slate-900">{currentFrame.summary}</h2>
                  <p className="font-mono text-[11px] text-slate-500">
                    {currentFrame.event_type} · {currentFrame.outcome}
                    {currentFrame.resource_identity ? ` · ${currentFrame.resource_identity}` : ""}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {onReplayInForge && (
                    <button
                      type="button"
                      onClick={handleSendCurrentToForge}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-[11px] font-semibold text-indigo-700 transition hover:bg-indigo-600 hover:text-white"
                    >
                      <Box className="h-3.5 w-3.5" aria-hidden="true" />
                      Replay in Forge
                    </button>
                  )}
                  {currentFrame.fault_code && (
                    <button
                      type="button"
                      onClick={handleSendCurrentToDiagnostics}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-[11px] font-medium text-rose-700 transition hover:bg-rose-600 hover:text-white"
                    >
                      <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                      Inspect in Diagnostics
                    </button>
                  )}
                </div>
              </div>

              <div className="flex min-h-0 flex-1 flex-col gap-3">
                <div className="flex items-center justify-between text-[11px] font-medium text-slate-500">
                  <span>Reconstructed Resource State at +{currentFrame.offset_ms.toFixed(0)} ms</span>
                  <span className="font-mono text-[10.5px] text-slate-400">
                    {currentFrame.active_resources.length} resources
                  </span>
                </div>

                {currentFrame.active_resources.length === 0 ? (
                  <div className="flex flex-1 items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/60 text-slate-400">
                    No resources active at sequence #{currentFrame.sequence}.
                  </div>
                ) : (
                  <div className="flex flex-col gap-2">
                    {currentFrame.active_resources.map((res) => (
                      <div
                        key={res.identity}
                        className="flex items-center justify-between rounded-xl border border-slate-200/80 bg-slate-50/60 px-4 py-3"
                      >
                        <div>
                          <div className="font-mono text-[12px] font-semibold text-slate-900">
                            {res.identity}
                          </div>
                          <div className="font-mono text-[10.5px] text-slate-500">
                            last: {res.last_event_type} ({res.last_outcome})
                          </div>
                        </div>
                        <div className="flex items-center gap-2 font-mono text-[10.5px]">
                          <span className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-slate-700">
                            {res.lifecycle_state ?? "unknown"}
                          </span>
                          <span
                            className={`rounded-md border px-2 py-0.5 font-medium ${
                              res.health_status === "degraded"
                                ? "border-rose-200 bg-rose-50 text-rose-700"
                                : "border-emerald-200 bg-emerald-50 text-emerald-700"
                            }`}
                          >
                            {res.health_status ?? "unknown"}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex flex-col gap-3 border-t border-slate-100 pt-4">
                <div className="flex items-center gap-1.5">
                  {frames.map((frame, idx) => {
                    const active = idx === safeIndex;
                    const isErr = frame.fault_code !== null || frame.severity === "error";
                    return (
                      <button
                        key={frame.sequence}
                        type="button"
                        aria-label={`Jump to sequence ${frame.sequence}`}
                        onClick={() => {
                          setFrameIndex(idx);
                          setPlaying(false);
                        }}
                        className={`h-2 flex-1 rounded-full transition ${
                          active
                            ? isErr
                              ? "bg-rose-500"
                              : "bg-blue-600"
                            : isErr
                              ? "bg-rose-300 hover:bg-rose-400"
                              : "bg-slate-200 hover:bg-slate-300"
                        }`}
                      />
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      aria-label={playing ? "Pause Replay" : "Play Replay"}
                      onClick={() => {
                        if (safeIndex >= frames.length - 1) setFrameIndex(0);
                        setPlaying((p) => !p);
                      }}
                      className="grid h-8 w-8 place-items-center rounded-lg bg-slate-900 text-white transition hover:bg-slate-800"
                    >
                      {playing ? (
                        <Pause className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                      ) : (
                        <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                      )}
                    </button>

                    <button
                      type="button"
                      aria-label="Step back"
                      disabled={safeIndex <= 0}
                      onClick={() => {
                        setPlaying(false);
                        setFrameIndex((i) => Math.max(0, i - 1));
                      }}
                      className="grid h-8 w-8 place-items-center rounded-lg text-slate-600 transition hover:bg-slate-100 disabled:opacity-30"
                    >
                      <SkipBack className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>

                    <button
                      type="button"
                      aria-label="Step forward"
                      disabled={safeIndex >= frames.length - 1}
                      onClick={() => {
                        setPlaying(false);
                        setFrameIndex((i) => Math.min(frames.length - 1, i + 1));
                      }}
                      className="grid h-8 w-8 place-items-center rounded-lg text-slate-600 transition hover:bg-slate-100 disabled:opacity-30"
                    >
                      <SkipForward className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>

                    <button
                      type="button"
                      aria-label="Reset replay"
                      onClick={() => {
                        setPlaying(false);
                        setFrameIndex(0);
                      }}
                      className="grid h-8 w-8 place-items-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
                    >
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>

                    <input
                      aria-label="Replay timeline scrubber"
                      type="range"
                      min={0}
                      max={Math.max(0, frames.length - 1)}
                      step={1}
                      value={safeIndex}
                      onChange={(event) => {
                        setPlaying(false);
                        setFrameIndex(Number(event.target.value));
                      }}
                      className="mx-2 w-40 accent-blue-600"
                    />

                    <span className="font-mono text-[11px] font-medium text-slate-500 tabular-nums">
                      {currentFrame.offset_ms.toFixed(0)} / {totalDurationMs.toFixed(0)} ms
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleCycleSpeed}
                      className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-mono text-[11px] font-medium text-slate-700 transition hover:bg-slate-50"
                    >
                      {speedMult.toFixed(1)}×
                    </button>
                    {activeTimeline.fault_count > 0 && (
                      <button
                        type="button"
                        onClick={handleJumpToFault}
                        className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-1 text-[11px] font-medium text-rose-700 transition hover:bg-rose-600 hover:text-white"
                      >
                        Jump to Fault ({activeTimeline.fault_count})
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </>
          ) : (
            <div className="flex flex-1 items-center justify-center text-slate-400">
              Select a local history.sqlite3 run to inspect its timeline.
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
