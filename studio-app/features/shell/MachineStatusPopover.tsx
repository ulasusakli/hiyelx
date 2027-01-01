import { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  FileJson2,
  Link2,
  RefreshCw,
  Terminal,
  Unplug,
  XCircle,
} from "lucide-react";
import type { LiveMachineState } from "@hiyelx/api-client";
import type { PhysicsEngine } from "@hiyelx/config-engine";
import type { MachineFleetRecord } from "@hiyelx/workspace-engine";
import {
  buildStudioHostCliCommand,
  formatHostCheckedTime,
  resolveEffectiveHostState,
  type HostConnectionHealth,
} from "./hostHealth.ts";
import type { ProjectFolderSyncState, SyncedProjectFilename } from "./projectFolderSync.ts";

export interface MachineStatusPopoverProps {
  readonly machine: MachineFleetRecord;
  readonly connectedOrigin: string | null;
  readonly hostHealth?: HostConnectionHealth | null;
  readonly capabilityToken: string | null;
  readonly lastLaunchUrl?: string | null;
  readonly connectionError: string | null;
  readonly physicsEngine: PhysicsEngine;
  readonly resourceCount: number;
  readonly frameCount: number;
  readonly liveExternalState: LiveMachineState | null;
  readonly projectSync?: ProjectFolderSyncState | null;
  readonly lastSyncedProjectDir?: string | null;
  readonly offlinePendingFiles?: readonly SyncedProjectFilename[];
  readonly onPingHost?: () => Promise<{
    readonly ok: boolean;
    readonly latencyMs?: number;
    readonly hostVersion?: string;
    readonly error?: string;
  }>;
  readonly onReconnectHost?: () => Promise<void> | void;
  readonly onOpenSetupInstructions: () => void;
  readonly onConnectLaunchUrl: (launchUrl: string) => Promise<void> | void;
  readonly onDisconnectHost: () => void;
}

interface PingFeedback {
  readonly ok: boolean;
  readonly summary: string;
  readonly checkedAt: string;
}

function extractHostLabel(rawUrl: string): string {
  try {
    return new URL(rawUrl).host;
  } catch {
    return rawUrl.replace(/^https?:\/\//, "").split("/")[0] || "127.0.0.1";
  }
}

function downloadJsonFile(filename: string, content: string) {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  const blob = new Blob([content], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Clean, Precision Industrial Navbar Host Status Dropdown.
 * Aligned 1:1 with the Connect tab: shows honest StudioHost reachability, explicit
 * Ping RTT verification feedback, 1-click Reconnect when disconnected, and compact
 * `api-key.json` copy/download controls (no redundant `.env` or `connect.py` bloat).
 */
export function MachineStatusPopover({
  machine,
  connectedOrigin,
  hostHealth = null,
  capabilityToken,
  lastLaunchUrl = null,
  connectionError,
  physicsEngine,
  resourceCount,
  frameCount,
  liveExternalState,
  projectSync = null,
  lastSyncedProjectDir = null,
  offlinePendingFiles = [],
  onPingHost,
  onReconnectHost,
  onOpenSetupInstructions,
  onConnectLaunchUrl,
  onDisconnectHost,
}: MachineStatusPopoverProps) {
  const [open, setOpen] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [launchUrlDraft, setLaunchUrlDraft] = useState("");
  const [pinging, setPinging] = useState(false);
  const [pingFeedback, setPingFeedback] = useState<PingFeedback | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const liveHostCliCommand = buildStudioHostCliCommand();

  const hostState = resolveEffectiveHostState(connectedOrigin, hostHealth);
  const isOnline = hostState === "online";
  const isBusy = hostState === "connecting" || hostState === "reconnecting";
  const isSafeStopped = Boolean(isOnline && liveExternalState?.safe_stopped);
  const isPythonSdkActive = Boolean(
    isOnline &&
      liveExternalState?.last_source === "python_sdk" &&
      (liveExternalState.command_revision ?? 0) > 0,
  );
  const partName = `${machine.slug}-main`;
  const worldObjectCount = liveExternalState?.world_objects?.length ?? 0;
  const recordedRunCount = liveExternalState?.recorded_run_count ?? 0;
  const displayHost = connectedOrigin ? connectedOrigin.replace(/^https?:\/\//, "") : "Not attached";
  const reconnectHostLabel = lastLaunchUrl ? extractHostLabel(lastLaunchUrl) : null;

  const engineLabel =
    physicsEngine === "mujoco" ? "HIYELX Forge · 500 Hz" : "HIYELX Pulse · 50 Hz";

  const resolvedAddress = connectedOrigin ?? "http://127.0.0.1:8765";
  const resolvedKey = capabilityToken ?? "<start-hiyelx-studio-to-issue-token>";
  const maskedKey = capabilityToken
    ? `${capabilityToken.slice(0, 8)}••••${capabilityToken.slice(-4)}`
    : "No live token";

  const apiKeyJson = useMemo(
    () =>
      JSON.stringify(
        {
          address: resolvedAddress,
          key_id: "machine-default",
          key: resolvedKey,
        },
        null,
        2,
      ),
    [resolvedAddress, resolvedKey],
  );

  useEffect(() => {
    setPingFeedback(null);
  }, [connectedOrigin, hostState]);

  useEffect(() => {
    if (!open) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    function handlePointerDown(event: MouseEvent) {
      if (
        containerRef.current &&
        event.target instanceof Node &&
        !containerRef.current.contains(event.target)
      ) {
        setOpen(false);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("mousedown", handlePointerDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("mousedown", handlePointerDown);
    };
  }, [open]);

  function copyValue(id: string, value: string) {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      void navigator.clipboard.writeText(value);
    }
    setCopiedKey(id);
    window.setTimeout(() => {
      setCopiedKey((prev) => (prev === id ? null : prev));
    }, 1400);
  }

  function handleAttachSubmit(event?: React.FormEvent) {
    event?.preventDefault();
    const trimmed = launchUrlDraft.trim();
    if (!trimmed) return;
    setPingFeedback(null);
    void onConnectLaunchUrl(trimmed);
  }

  async function handlePingClick() {
    if (!onPingHost) return;
    setPinging(true);
    try {
      const result = await onPingHost();
      const checkedAt = formatHostCheckedTime(new Date().toISOString());
      if (result.ok) {
        setPingFeedback({
          ok: true,
          summary: `Pong${result.latencyMs != null ? ` · ${result.latencyMs} ms RTT` : ""}${result.hostVersion ? ` · Host v${result.hostVersion}` : ""}`,
          checkedAt,
        });
      } else {
        setPingFeedback({
          ok: false,
          summary: result.error ?? "StudioHost unreachable — reconnect or attach a Launch URL.",
          checkedAt,
        });
      }
    } finally {
      setPinging(false);
    }
  }

  const triggerLabel =
    hostState === "online"
      ? "ONLINE"
      : hostState === "connecting"
        ? "CONNECTING"
        : hostState === "reconnecting"
          ? "RECONNECTING"
          : "OFFLINE";

  const triggerStyle = isSafeStopped
    ? "border-rose-300 bg-rose-50 text-rose-800 hover:bg-rose-100/90"
    : isOnline
      ? "border-emerald-300/90 bg-emerald-50 text-emerald-800 hover:bg-emerald-100/90"
      : isBusy
        ? "border-amber-300/90 bg-amber-50 text-amber-800 hover:bg-amber-100/90"
        : "border-[#d6dae0] bg-[#fafafa] text-slate-700 hover:border-slate-400 hover:bg-slate-100";

  const ledColor = isSafeStopped
    ? "bg-rose-500"
    : isOnline
      ? "bg-emerald-500"
      : isBusy
        ? "bg-amber-500"
        : "bg-slate-400";

  return (
    <div ref={containerRef} className="relative inline-flex items-center">
      <button
        type="button"
        aria-label="Toggle machine connection status"
        aria-expanded={open}
        title={
          isSafeStopped
            ? "StudioHost connected — Software Safe-Stop is latched active"
            : isOnline
              ? `StudioHost verified online at ${displayHost}${hostHealth?.latencyMs != null ? ` (${hostHealth.latencyMs} ms RTT)` : ""}`
              : "Local StudioHost is offline — click to reconnect or attach"
        }
        onClick={() => setOpen((prev) => !prev)}
        className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-0.5 font-mono text-[10.5px] font-semibold tracking-wide transition ${triggerStyle}`}
      >
        <span className="relative flex h-2 w-2" aria-hidden="true">
          {(isOnline || isBusy) && (
            <span
              className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-65 ${ledColor}`}
            />
          )}
          <span className={`relative inline-flex h-2 w-2 rounded-full ${ledColor}`} />
        </span>
        <span>{triggerLabel}</span>
        {isOnline && hostHealth?.latencyMs != null && (
          <span className="border-l border-current/20 pl-1.5 text-[9.5px] font-medium tabular-nums opacity-85">
            {hostHealth.latencyMs} ms
          </span>
        )}
        {isSafeStopped ? (
          <span className="rounded bg-rose-600 px-1 py-0.2 text-[8.5px] font-bold text-white">
            SAFE-STOP
          </span>
        ) : (
          isPythonSdkActive && (
            <span className="rounded bg-emerald-600/15 px-1 py-0.2 text-[8.5px] font-bold text-emerald-800">
              SDK
            </span>
          )
        )}
        {open ? (
          <ChevronUp className="h-3 w-3 opacity-75" aria-hidden="true" />
        ) : (
          <ChevronDown className="h-3 w-3 opacity-75" aria-hidden="true" />
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Machine live connection status"
          className="absolute top-full left-0 z-50 mt-2 w-[420px] max-w-[94vw] overflow-hidden rounded-2xl border border-[#d6dae0] bg-white text-xs text-[#111317] shadow-[0_20px_50px_rgba(15,23,42,0.16)]"
        >
          {/* Clean Header */}
          <div className="flex items-center justify-between gap-2 border-b border-[#eceef1] bg-[#fafafa] px-4 py-3">
            <div className="flex min-w-0 items-center gap-2">
              <span className="truncate font-mono text-xs font-semibold text-[#111317]">
                {partName}
              </span>
              <span
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-0.5 font-mono text-[9.5px] font-semibold ${
                  isOnline
                    ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                    : isBusy
                      ? "border-amber-200 bg-amber-50 text-amber-800"
                      : "border-slate-200 bg-slate-100 text-slate-600"
                }`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${ledColor}`} />
                {isOnline
                  ? `Live${hostHealth?.latencyMs != null ? ` · ${hostHealth.latencyMs} ms` : ""}`
                  : isBusy
                    ? triggerLabel
                    : "Disconnected"}
              </span>
            </div>

            {onPingHost && (
              <button
                type="button"
                disabled={pinging}
                title="Verify live HTTP RTT and host health (/api/v1/meta)"
                onClick={() => void handlePingClick()}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#d6dae0] bg-white px-2.5 py-1 font-mono text-[10px] font-semibold text-slate-700 transition hover:border-[#111317] hover:text-[#111317] disabled:opacity-50"
              >
                <Activity
                  className={`h-3 w-3 ${pinging ? "animate-pulse text-blue-600" : isOnline ? "text-emerald-600" : "text-slate-400"}`}
                  aria-hidden="true"
                />
                {pinging ? "Checking…" : "Ping"}
              </button>
            )}
          </div>

          <div className="space-y-3 p-4">
            {/* Explicit Ping Feedback Banner */}
            {pingFeedback && (
              <div
                role="status"
                aria-label="Host ping feedback"
                className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-[11px] ${
                  pingFeedback.ok
                    ? "border-emerald-200 bg-emerald-50/80 text-emerald-900"
                    : "border-rose-200 bg-rose-50/80 text-rose-900"
                }`}
              >
                <span className="inline-flex min-w-0 items-center gap-1.5 font-medium">
                  {pingFeedback.ok ? (
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" aria-hidden="true" />
                  ) : (
                    <XCircle className="h-3.5 w-3.5 shrink-0 text-rose-600" aria-hidden="true" />
                  )}
                  <span className="truncate font-mono text-[10.5px]">{pingFeedback.summary}</span>
                </span>
                <span className="shrink-0 font-mono text-[9.5px] opacity-75">
                  {pingFeedback.checkedAt}
                </span>
              </div>
            )}

            {/* 2x2 Clean Zero-Truncation Metadata Grid */}
            <div className="grid grid-cols-2 gap-2 text-[11px]">
              <div className="rounded-xl border border-[#eceef1] bg-[#fafafa] px-3 py-2">
                <span className="block font-mono text-[9px] tracking-wider text-slate-400 uppercase">
                  Endpoint
                </span>
                <span className="mt-0.5 block truncate font-mono text-[11px] font-semibold text-[#111317]">
                  {displayHost}
                </span>
              </div>
              <div className="rounded-xl border border-[#eceef1] bg-[#fafafa] px-3 py-2">
                <span className="block font-mono text-[9px] tracking-wider text-slate-400 uppercase">
                  Physics Engine
                </span>
                <span className="mt-0.5 block font-mono text-[11px] font-semibold text-[#111317]">
                  {engineLabel}
                </span>
              </div>
              <div className="rounded-xl border border-[#eceef1] bg-[#fafafa] px-3 py-2">
                <span className="block font-mono text-[9px] tracking-wider text-slate-400 uppercase">
                  Configuration
                </span>
                <span className="mt-0.5 block font-mono text-[11px] font-semibold text-[#111317]">
                  {resourceCount} {resourceCount === 1 ? "resource" : "resources"} · {frameCount}{" "}
                  {frameCount === 1 ? "frame" : "frames"}
                </span>
              </div>
              <div className="rounded-xl border border-[#eceef1] bg-[#fafafa] px-3 py-2">
                <span className="block font-mono text-[9px] tracking-wider text-slate-400 uppercase">
                  Last Verified
                </span>
                <span className="mt-0.5 block font-mono text-[11px] font-semibold text-[#111317]">
                  {isOnline
                    ? formatHostCheckedTime(hostHealth?.lastCheckedAt ?? null)
                    : "Offline"}
                </span>
              </div>
            </div>

            {/* Live Runtime Strip OR Offline Reconnect / Attach */}
            {isOnline ? (
              <div
                className={`space-y-1.5 rounded-xl border px-3 py-2.5 font-mono text-[10.5px] ${
                  isSafeStopped
                    ? "border-rose-200 bg-rose-50/75 text-rose-900"
                    : "border-emerald-200/80 bg-emerald-50/55 text-emerald-900"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold">
                    {isSafeStopped ? "⚠ Software Safe-Stop Active" : "✓ Verified Loopback"}
                  </span>
                  <span className="text-[10px] opacity-80">
                    {hostHealth?.hostVersion ? `Host v${hostHealth.hostVersion}` : "Local Host"} ·{" "}
                    {worldObjectCount} obj · {recordedRunCount} run{recordedRunCount === 1 ? "" : "s"}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 border-t border-current/10 pt-1.5 text-[10px] opacity-90">
                  <span className="truncate">
                    Source:{" "}
                    <strong>
                      {isPythonSdkActive
                        ? "Python SDK"
                        : liveExternalState?.last_source === "studio"
                          ? "Studio UI"
                          : "Idle"}
                    </strong>
                    {liveExternalState?.last_command ? ` · ${liveExternalState.last_command}` : ""}
                  </span>
                  {liveExternalState && (
                    <span className="shrink-0 tabular-nums">rev {liveExternalState.revision}</span>
                  )}
                </div>
                {projectSync?.enabled && (
                  <div className="flex items-center justify-between gap-2 border-t border-current/10 pt-1.5 text-[10px]">
                    <span className="truncate">
                      IDE Folder:{" "}
                      <strong>./{projectSync.projectDirName ?? "workspace"}/</strong>
                    </span>
                    <span
                      className={`shrink-0 rounded px-1.5 py-0.2 font-semibold ${
                        projectSync.conflicts.length > 0
                          ? "bg-amber-200/90 text-amber-950"
                          : "bg-emerald-600/15 text-emerald-800"
                      }`}
                    >
                      {projectSync.conflicts.length > 0
                        ? `${projectSync.conflicts.length} conflict${projectSync.conflicts.length === 1 ? "" : "s"}`
                        : "2-Way Synced"}
                    </span>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-2.5 rounded-xl border border-[#e2e5e9] bg-[#fafafa] p-3">
                {offlinePendingFiles.length > 0 && lastSyncedProjectDir && (
                  <div
                    role="status"
                    aria-label="Offline edits pending IDE sync"
                    className="rounded-lg border border-amber-200 bg-amber-50/80 px-2.5 py-2 text-[10.5px] text-amber-950"
                  >
                    <p className="font-semibold">
                      {offlinePendingFiles.length} offline edit
                      {offlinePendingFiles.length === 1 ? "" : "s"} tracked for{" "}
                      <span className="font-mono">{lastSyncedProjectDir}/</span>
                    </p>
                    <p className="mt-0.5 font-mono text-[9.5px] text-amber-800">
                      {offlinePendingFiles.join(", ")} — reconciles automatically on reconnect
                      without overwriting IDE edits.
                    </p>
                  </div>
                )}
                {/* 1-Click Reconnect when previous session URL is available */}
                {lastLaunchUrl && reconnectHostLabel && (
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-blue-200 bg-blue-50/70 px-2.5 py-2">
                    <div className="min-w-0">
                      <p className="text-[11px] font-semibold text-blue-950">
                        Previous session available
                      </p>
                      <p className="truncate font-mono text-[10px] text-blue-700">
                        {reconnectHostLabel}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => {
                        setPingFeedback(null);
                        if (onReconnectHost) {
                          void onReconnectHost();
                        } else {
                          void onConnectLaunchUrl(lastLaunchUrl);
                        }
                      }}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#111317] px-2.5 py-1.5 text-[10.5px] font-semibold text-white transition hover:bg-blue-600 disabled:opacity-50"
                    >
                      <RefreshCw className="h-3 w-3" aria-hidden="true" />
                      Reconnect
                    </button>
                  </div>
                )}

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[10.5px] font-semibold text-slate-700">
                      <Terminal className="h-3 w-3 text-slate-400" aria-hidden="true" />
                      Start StudioHost locally or paste Launch URL
                    </span>
                    <button
                      type="button"
                      aria-label="Copy StudioHost launch command"
                      onClick={() => copyValue("cli", liveHostCliCommand)}
                      className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[#d6dae0] bg-white px-2 py-0.5 font-mono text-[9.5px] font-medium text-slate-700 transition hover:border-[#111317] hover:text-[#111317]"
                    >
                      {copiedKey === "cli" ? (
                        <Check className="h-2.5 w-2.5 text-emerald-600" aria-hidden="true" />
                      ) : (
                        <Copy className="h-2.5 w-2.5" aria-hidden="true" />
                      )}
                      {copiedKey === "cli" ? "Copied" : "Copy CLI"}
                    </button>
                  </div>
                  <code className="block overflow-x-auto rounded-lg border border-[#e2e5e9] bg-white px-2.5 py-1.5 font-mono text-[10px] text-slate-700">
                    {liveHostCliCommand}
                  </code>
                </div>

                <form onSubmit={handleAttachSubmit} className="flex items-center gap-1.5">
                  <input
                    type="text"
                    aria-label="StudioHost launch URL"
                    value={launchUrlDraft}
                    onChange={(e) => setLaunchUrlDraft(e.target.value)}
                    placeholder="http://127.0.0.1:8765/app/#capability=..."
                    className="min-w-0 flex-1 rounded-lg border border-[#d6dae0] bg-white px-2.5 py-1.5 font-mono text-[10px] text-[#111317] outline-none focus:border-[#111317]"
                  />
                  <button
                    type="submit"
                    disabled={!launchUrlDraft.trim() || isBusy}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#111317] px-2.5 py-1.5 text-[10.5px] font-semibold text-white transition hover:bg-blue-600 disabled:bg-slate-300"
                  >
                    <Link2 className="h-3 w-3" aria-hidden="true" />
                    Attach
                  </button>
                </form>

                {connectionError && (
                  <p role="alert" className="font-mono text-[10px] text-rose-700">
                    {connectionError}
                  </p>
                )}
              </div>
            )}

            {/* Compact Canonical api-key.json Strip (100% aligned with Connect tab) */}
            <div className="flex items-center justify-between gap-2 rounded-xl border border-[#e2e5e9] bg-[#fafafa] px-3 py-2">
              <div className="flex min-w-0 items-center gap-2">
                <FileJson2 className="h-4 w-4 shrink-0 text-[#2563eb]" aria-hidden="true" />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono text-[11px] font-semibold text-[#111317]">
                      api-key.json
                    </span>
                    <span
                      className={`rounded px-1.5 py-0.2 font-mono text-[9px] font-semibold ${
                        isOnline && capabilityToken
                          ? "bg-emerald-100 text-emerald-800"
                          : "bg-slate-200/80 text-slate-600"
                      }`}
                    >
                      {isOnline && capabilityToken ? "Live Token" : "Offline"}
                    </span>
                  </div>
                  <p className="truncate font-mono text-[9.5px] text-slate-500">{maskedKey}</p>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  aria-label="Copy api-key.json"
                  onClick={() => copyValue("apikey", apiKeyJson)}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#d6dae0] bg-white px-2 py-1 font-mono text-[10px] font-medium text-slate-700 transition hover:border-[#111317] hover:text-[#111317]"
                >
                  {copiedKey === "apikey" ? (
                    <Check className="h-3 w-3 text-emerald-600" aria-hidden="true" />
                  ) : (
                    <Copy className="h-3 w-3" aria-hidden="true" />
                  )}
                  {copiedKey === "apikey" ? "Copied" : "Copy"}
                </button>
                <button
                  type="button"
                  aria-label="Download api-key.json"
                  title="Download api-key.json"
                  onClick={() => downloadJsonFile("api-key.json", apiKeyJson)}
                  className="inline-flex items-center justify-center rounded-lg border border-[#d6dae0] bg-white p-1 text-slate-600 transition hover:border-[#111317] hover:text-[#111317]"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>

          {/* Clean Footer CTA */}
          <div className="flex items-center gap-2 border-t border-[#eceef1] bg-[#fafafa] px-4 py-2.5">
            {isOnline && (
              <button
                type="button"
                onClick={() => {
                  onDisconnectHost();
                  setPingFeedback(null);
                }}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#d6dae0] bg-white px-3 py-1.5 text-[11px] font-medium text-slate-700 transition hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700"
              >
                <Unplug className="h-3 w-3" aria-hidden="true" />
                Disconnect
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onOpenSetupInstructions();
              }}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#111317] px-3 py-1.5 text-[11px] font-semibold text-white transition hover:bg-slate-800"
            >
              Open Connect
              <ArrowRight className="h-3 w-3" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
