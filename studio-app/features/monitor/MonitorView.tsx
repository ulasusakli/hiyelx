import { useState } from "react";
import { Activity, AlertTriangle, Link2, PlugZap, Radio } from "lucide-react";
import type { TelemetryFrame } from "@hiyelx/telemetry";
import { StatusBadge } from "@hiyelx/ui";

export type StreamConnectionStatus =
  | "disconnected"
  | "connecting"
  | "live"
  | "stale"
  | "reconnecting";

function buildPolylinePoints(values: readonly number[], width: number, height: number): string {
  if (values.length === 0) return "";
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  return values
    .map((val, idx) => {
      const x = values.length === 1 ? width / 2 : (idx / (values.length - 1)) * width;
      const y = height - ((val - min) / span) * (height - 16) - 8;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
}

export function MonitorView({
  status,
  frames,
  bufferCapacity,
  droppedFrames,
  missingSequenceCount,
  connectedOrigin,
  liveSessions,
  selectedLiveSession,
  connectionError,
  onConnectLaunchUrl,
  onSelectLiveSession,
  onDisconnect,
  onInjectDiagnosticSample,
  onClearBuffer,
}: {
  readonly status: StreamConnectionStatus;
  readonly frames: readonly TelemetryFrame[];
  readonly bufferCapacity: number;
  readonly droppedFrames: number;
  readonly missingSequenceCount: number;
  readonly connectedOrigin: string | null;
  readonly liveSessions: readonly string[];
  readonly selectedLiveSession: string | null;
  readonly connectionError: string | null;
  readonly onConnectLaunchUrl: (launchUrl: string) => void;
  readonly onSelectLiveSession: (session: string) => void;
  readonly onDisconnect: () => void;
  readonly onInjectDiagnosticSample: (withFault: boolean) => void;
  readonly onClearBuffer: () => void;
}) {
  const [launchUrlInput, setLaunchUrlInput] = useState("");
  const latest = frames[frames.length - 1] ?? null;
  const positions = frames.map(
    (frame) => frame.resources[0]?.state.angular_position_radians ?? 0,
  );
  const velocities = frames.map(
    (frame) => frame.resources[0]?.state.angular_velocity_radians_per_second ?? 0,
  );

  const badgeTone =
    status === "live"
      ? "success"
      : status === "stale" || status === "reconnecting"
        ? "warning"
        : "neutral";

  return (
    <section
      aria-label="Live Telemetry Monitor"
      className="flex min-h-0 flex-1 flex-col overflow-y-auto bg-[#f6f8fb] p-6 text-slate-900"
    >
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold tracking-wider text-blue-600 uppercase">
              Live Telemetry Monitor · Local SSE
            </p>
            <h2 className="mt-0.5 text-lg font-semibold tracking-tight text-slate-900">
              Bounded Time-Series &amp; Runtime Health
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge tone={badgeTone}>
              <Radio className="h-3 w-3" aria-hidden="true" />
              {status === "live"
                ? "SSE Connected"
                : status === "disconnected"
                  ? "Awaiting 127.0.0.1 SSE"
                  : status}
            </StatusBadge>

            <button
              type="button"
              className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-2xs transition hover:bg-slate-50"
              onClick={() => onInjectDiagnosticSample(false)}
            >
              Sample Frame (Test)
            </button>

            <button
              type="button"
              className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-800 transition hover:bg-amber-100"
              onClick={() => onInjectDiagnosticSample(true)}
            >
              Simulate Deadline Fault
            </button>

            <button
              type="button"
              className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-500 transition hover:bg-slate-50 hover:text-slate-800"
              onClick={onClearBuffer}
            >
              Clear Buffer
            </button>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/90 bg-white p-4 text-xs shadow-2xs">
          <div className="flex flex-wrap items-center gap-2.5">
            <Link2 className="h-4 w-4 text-blue-600" aria-hidden="true" />
            <input
              aria-label="Local Studio Host launch URL"
              type="password"
              className="min-w-[260px] flex-1 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 font-mono text-xs text-slate-800 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:ring-2 focus:ring-blue-500/15 focus:outline-none"
              placeholder="http://127.0.0.1:<port>/live#capability=<token> (in-memory only)"
              value={launchUrlInput}
              onChange={(event) => setLaunchUrlInput(event.target.value)}
            />
            <button
              type="button"
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 font-medium text-white shadow-2xs transition hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-400"
              disabled={launchUrlInput.trim().length === 0}
              onClick={() => {
                const raw = launchUrlInput.trim();
                setLaunchUrlInput("");
                onConnectLaunchUrl(raw);
              }}
            >
              <PlugZap className="h-3.5 w-3.5" aria-hidden="true" />
              Connect 127.0.0.1
            </button>
            {connectedOrigin !== null && (
              <button
                type="button"
                className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 font-medium text-rose-700 transition hover:bg-rose-100"
                onClick={onDisconnect}
              >
                Disconnect
              </button>
            )}
          </div>

          {connectedOrigin !== null && (
            <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-slate-100 pt-2.5 text-slate-600">
              <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 font-mono text-[11px] font-medium text-emerald-700">
                Host: {connectedOrigin}
              </span>
              {liveSessions.length > 0 ? (
                <label className="inline-flex items-center gap-1.5">
                  <span className="text-slate-500">Session:</span>
                  <select
                    aria-label="Live Runtime session"
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-mono text-xs text-slate-800"
                    value={selectedLiveSession ?? ""}
                    onChange={(event) => onSelectLiveSession(event.target.value)}
                  >
                    {liveSessions.map((sessionId) => (
                      <option key={sessionId} value={sessionId}>
                        {sessionId}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <span className="text-slate-500">No active local sessions reported by Host.</span>
              )}
            </div>
          )}

          {connectionError !== null && (
            <p role="alert" className="mt-2.5 rounded-lg bg-rose-50 px-3 py-2 font-mono text-rose-700">
              {connectionError}
            </p>
          )}
        </div>

        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs">
            <p className="text-xs font-medium text-slate-500">Buffer Occupancy</p>
            <p className="mt-1.5 font-mono text-xl font-semibold tracking-tight text-slate-900">
              {frames.length} / {bufferCapacity}
            </p>
            <p className="mt-1 text-[11px] text-slate-400">Drop-oldest backpressure</p>
          </div>

          <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs">
            <p className="text-xs font-medium text-slate-500">Dropped Frames</p>
            <p className="mt-1.5 font-mono text-xl font-semibold tracking-tight text-slate-900">
              {droppedFrames}
            </p>
            <p className="mt-1 text-[11px] text-slate-400">Bounded ring buffer evictions</p>
          </div>

          <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs">
            <p className="text-xs font-medium text-slate-500">Missing Sequences</p>
            <p
              className={`mt-1.5 font-mono text-xl font-semibold tracking-tight ${
                missingSequenceCount > 0 ? "text-amber-600" : "text-emerald-600"
              }`}
            >
              {missingSequenceCount}
            </p>
            <p className="mt-1 text-[11px] text-slate-400">Never silently interpolated</p>
          </div>

          <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs">
            <p className="text-xs font-medium text-slate-500">Sampling Rate</p>
            <p className="mt-1.5 font-mono text-xl font-semibold tracking-tight text-slate-900">
              {latest ? `${latest.sampling_rate_hz.toFixed(1)} Hz` : "—"}
            </p>
            <p className="mt-1 font-mono text-[11px] text-slate-400">
              {latest ? `seq #${latest.sequence_number}` : "No stream sample"}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs">
            <div className="mb-3 flex items-center justify-between text-xs">
              <span className="inline-flex items-center gap-1.5 font-semibold text-blue-700">
                <Activity className="h-3.5 w-3.5" aria-hidden="true" />
                Angular Position (rad)
              </span>
              <span className="font-mono font-medium text-slate-700">
                {latest
                  ? `${(latest.resources[0]?.state.angular_position_radians ?? 0).toFixed(3)} rad`
                  : "—"}
              </span>
            </div>
            <svg
              aria-label="Angular position chart"
              viewBox="0 0 400 120"
              className="h-36 w-full rounded-xl border border-slate-100 bg-slate-50/80"
            >
              <line x1="0" y1="30" x2="400" y2="30" stroke="#e2e8f0" strokeDasharray="3 3" />
              <line x1="0" y1="60" x2="400" y2="60" stroke="#e2e8f0" strokeDasharray="3 3" />
              <line x1="0" y1="90" x2="400" y2="90" stroke="#e2e8f0" strokeDasharray="3 3" />
              {positions.length > 0 && (
                <polyline
                  fill="none"
                  stroke="#2563eb"
                  strokeWidth="2.25"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  points={buildPolylinePoints(positions, 400, 120)}
                />
              )}
            </svg>
          </div>

          <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs">
            <div className="mb-3 flex items-center justify-between text-xs">
              <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700">
                <Activity className="h-3.5 w-3.5" aria-hidden="true" />
                Angular Velocity (rad/s)
              </span>
              <span className="font-mono font-medium text-slate-700">
                {latest
                  ? `${(latest.resources[0]?.state.angular_velocity_radians_per_second ?? 0).toFixed(3)} rad/s`
                  : "—"}
              </span>
            </div>
            <svg
              aria-label="Angular velocity chart"
              viewBox="0 0 400 120"
              className="h-36 w-full rounded-xl border border-slate-100 bg-slate-50/80"
            >
              <line x1="0" y1="30" x2="400" y2="30" stroke="#e2e8f0" strokeDasharray="3 3" />
              <line x1="0" y1="60" x2="400" y2="60" stroke="#e2e8f0" strokeDasharray="3 3" />
              <line x1="0" y1="90" x2="400" y2="90" stroke="#e2e8f0" strokeDasharray="3 3" />
              {velocities.length > 0 && (
                <polyline
                  fill="none"
                  stroke="#059669"
                  strokeWidth="2.25"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  points={buildPolylinePoints(velocities, 400, 120)}
                />
              )}
            </svg>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-2xs">
          <h3 className="mb-3 text-xs font-semibold text-slate-700">
            2D Runtime Component Health Topology
          </h3>
          {latest && latest.resources.length > 0 ? (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {latest.resources.map((resource) => (
                <div
                  key={resource.identity}
                  className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-semibold text-slate-900">
                      {resource.identity}
                    </span>
                    <StatusBadge
                      tone={
                        resource.health_status === "healthy"
                          ? "success"
                          : resource.health_status === "degraded"
                            ? "warning"
                            : "error"
                      }
                    >
                      {resource.health_status}
                    </StatusBadge>
                  </div>
                  <p className="mt-1.5 font-mono text-slate-500">
                    lifecycle: {resource.lifecycle_state} · rev: {resource.state.revision}
                  </p>
                  {resource.health_summary && (
                    <p className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-amber-50 px-2.5 py-1 text-amber-800">
                      <AlertTriangle className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />
                      {resource.health_summary}
                    </p>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50/60 p-6 text-center text-xs text-slate-500">
              No telemetry samples received yet. Connect to{" "}
              <code className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-700">
                /api/v1/sessions/&lt;session&gt;/stream
              </code>{" "}
              over 127.0.0.1 or inject a local diagnostic sample above.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
