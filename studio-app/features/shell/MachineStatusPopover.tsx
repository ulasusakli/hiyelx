import { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  Check,
  ChevronDown,
  ChevronUp,
  Code2,
  Copy,
  Download,
  ExternalLink,
  FileJson2,
  KeyRound,
  Link2,
  Terminal,
  Unplug,
} from "lucide-react";
import type { LiveMachineState } from "@hiyelx/api-client";
import type { PhysicsEngine } from "@hiyelx/config-engine";
import type { MachineFleetRecord } from "@hiyelx/workspace-engine";
import {
  formatHostCheckedTime,
  resolveEffectiveHostState,
  type HostConnectionHealth,
} from "./hostHealth.ts";

export interface MachineStatusPopoverProps {
  readonly machine: MachineFleetRecord;
  readonly connectedOrigin: string | null;
  readonly hostHealth?: HostConnectionHealth | null;
  readonly capabilityToken: string | null;
  readonly connectionError: string | null;
  readonly physicsEngine: PhysicsEngine;
  readonly resourceCount: number;
  readonly frameCount: number;
  readonly liveExternalState: LiveMachineState | null;
  readonly onPingHost?: () => Promise<{
    readonly ok: boolean;
    readonly latencyMs?: number;
    readonly hostVersion?: string;
    readonly error?: string;
  }>;
  readonly onOpenSetupInstructions: () => void;
  readonly onConnectLaunchUrl: (launchUrl: string) => Promise<void> | void;
  readonly onDisconnectHost: () => void;
}

type IdeSnippetTab = "apikey" | "env" | "python";

const LIVE_HOST_CLI_COMMAND =
  "uv run hiyelx studio --web --port 8765 --write-credentials api-key.json";

function downloadSnippet(filename: string, content: string, mime = "text/plain;charset=utf-8") {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  const blob = new Blob([content], { type: mime });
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
 * Modern Precision Industrial Navbar Host Status Dropdown.
 * Strictly honest: displays ONLINE only when verified against a live StudioHost heartbeat.
 * Provides 1-click copy/download IDE files (`api-key.json`, `.env`, `connect.py`).
 */
export function MachineStatusPopover({
  machine,
  connectedOrigin,
  hostHealth = null,
  capabilityToken,
  connectionError,
  physicsEngine,
  resourceCount,
  frameCount,
  liveExternalState,
  onPingHost,
  onOpenSetupInstructions,
  onConnectLaunchUrl,
  onDisconnectHost,
}: MachineStatusPopoverProps) {
  const [open, setOpen] = useState(false);
  const [snippetTab, setSnippetTab] = useState<IdeSnippetTab>("apikey");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [launchUrlDraft, setLaunchUrlDraft] = useState("");
  const [pinging, setPinging] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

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
  const displayHost = connectedOrigin ? connectedOrigin.replace(/^https?:\/\//, "") : "127.0.0.1:8765";

  const engineLabel =
    physicsEngine === "mujoco"
      ? "HIYELX Forge · 500 Hz"
      : physicsEngine === "pybullet"
        ? "HIYELX PyBullet"
        : "HIYELX Pulse · 50 Hz";

  const resolvedAddress = connectedOrigin ?? "http://127.0.0.1:8765";
  const resolvedKey = capabilityToken ?? "<run-hiyelx-studio-with-write-credentials>";

  const ideSnippets = useMemo(() => {
    const apiKeyJson = JSON.stringify(
      {
        address: resolvedAddress,
        key_id: "machine-default",
        key: resolvedKey,
      },
      null,
      2,
    );
    const envFile = [
      `# HIYELX StudioHost credentials for ${machine.name}`,
      `HIYELX_MACHINE_ADDRESS="${resolvedAddress}"`,
      `HIYELX_API_KEY="${resolvedKey}"`,
      `HIYELX_PART_ID="${partName}"`,
    ].join("\n");
    const pythonFile = [
      `"""Quick connect to ${machine.name} — place next to api-key.json."""`,
      "import asyncio",
      "from hiyelx import Machine",
      "",
      "async def main() -> None:",
      '    async with await Machine.connect(api_key_file="api-key.json") as machine:',
      '        print("Connected resources:", await machine.resources())',
      "",
      'asyncio.run(main())',
    ].join("\n");
    return {
      apikey: { filename: "api-key.json", content: apiKeyJson, mime: "application/json" },
      env: { filename: ".env", content: envFile, mime: "text/plain;charset=utf-8" },
      python: { filename: "connect.py", content: pythonFile, mime: "text/x-python" },
    } as const;
  }, [machine.name, partName, resolvedAddress, resolvedKey]);

  const activeSnippet = ideSnippets[snippetTab];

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
    void onConnectLaunchUrl(trimmed);
  }

  async function handlePingClick() {
    if (!onPingHost) return;
    setPinging(true);
    try {
      await onPingHost();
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
              : "Local StudioHost is offline — click to connect"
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
          className="absolute top-full left-0 z-50 mt-2 w-[490px] max-w-[94vw] overflow-hidden rounded-2xl border border-[#d6dae0] bg-white text-xs text-[#111317] shadow-[0_22px_56px_rgba(15,23,42,0.18)]"
        >
          {/* Header */}
          <div className="flex items-center justify-between gap-2 border-b border-[#eceef1] bg-[#fafafa] px-4 py-3">
            <div className="flex min-w-0 items-center gap-2">
              <span className="truncate font-mono text-xs font-bold text-[#111317]">
                {partName}
              </span>
              <span className="rounded border border-[#e2e5e9] bg-white px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-slate-600">
                LOCAL · 127.0.0.1
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              {onPingHost && (
                <button
                  type="button"
                  disabled={pinging}
                  onClick={() => void handlePingClick()}
                  className="inline-flex items-center gap-1 rounded-md border border-[#e2e5e9] bg-white px-2 py-0.5 font-mono text-[9.5px] font-semibold text-slate-600 transition hover:border-[#111317] hover:text-[#111317] disabled:opacity-50"
                >
                  <Activity className="h-2.5 w-2.5" aria-hidden="true" />
                  {pinging ? "Pinging…" : "Ping"}
                </button>
              )}
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold ${
                  isOnline
                    ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                    : isBusy
                      ? "border-amber-200 bg-amber-50 text-amber-800"
                      : "border-rose-200 bg-rose-50 text-rose-700"
                }`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${ledColor}`} />
                {isOnline
                  ? `Live${hostHealth?.latencyMs ? ` · ${hostHealth.latencyMs} ms` : ""}`
                  : isBusy
                    ? triggerLabel
                    : "Disconnected"}
              </span>
            </div>
          </div>

          <div className="space-y-3 p-4">
            {/* Live Telemetry Grid */}
            <div className="grid grid-cols-3 gap-2 font-mono text-[10px]">
              <div className="rounded-lg border border-[#eceef1] bg-[#fafafa] px-2.5 py-1.5">
                <span className="block text-[9px] text-slate-400 uppercase">Host</span>
                <span className="mt-0.5 block truncate font-semibold text-[#111317]">
                  {displayHost}
                </span>
              </div>
              <div className="rounded-lg border border-[#eceef1] bg-[#fafafa] px-2.5 py-1.5">
                <span className="block text-[9px] text-slate-400 uppercase">Engine</span>
                <span className="mt-0.5 block truncate font-semibold text-[#111317]">
                  {engineLabel}
                </span>
              </div>
              <div className="rounded-lg border border-[#eceef1] bg-[#fafafa] px-2.5 py-1.5">
                <span className="block text-[9px] text-slate-400 uppercase">Graph / Checked</span>
                <span className="mt-0.5 block truncate font-semibold text-[#111317]">
                  {resourceCount}r · {frameCount}tf ·{" "}
                  {isOnline
                    ? formatHostCheckedTime(hostHealth?.lastCheckedAt ?? null)
                    : "Offline"}
                </span>
              </div>
            </div>

            {/* Connection Health or Launch & Attach */}
            {isOnline ? (
              <div
                className={`space-y-1.5 rounded-xl border px-3 py-2 font-mono text-[10px] ${
                  isSafeStopped
                    ? "border-rose-200 bg-rose-50/75 text-rose-800"
                    : "border-emerald-200/80 bg-emerald-50/60 text-emerald-800"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    {isSafeStopped ? "⚠ Software Safe-Stop Latched" : "✓ Verified Loopback"}
                  </span>
                  <span>
                    {hostHealth?.hostVersion ? `Host v${hostHealth.hostVersion}` : "256-bit Token"}
                  </span>
                  <span>
                    {worldObjectCount} obj · {recordedRunCount} run{recordedRunCount === 1 ? "" : "s"}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 border-t border-current/10 pt-1 text-[9.5px] opacity-90">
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
              </div>
            ) : (
              <div className="space-y-2 rounded-xl border border-amber-200/90 bg-amber-50/60 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[10.5px] font-semibold text-amber-950">
                    <Terminal className="h-3.5 w-3.5 text-amber-700" aria-hidden="true" />
                    Not connected — start StudioHost locally to go ONLINE
                  </span>
                  <button
                    type="button"
                    aria-label="Copy StudioHost launch command"
                    onClick={() => copyValue("cli", LIVE_HOST_CLI_COMMAND)}
                    className="inline-flex shrink-0 items-center gap-1 rounded-md border border-amber-300 bg-white px-2 py-0.5 font-mono text-[9.5px] font-semibold text-amber-900 hover:bg-amber-100"
                  >
                    {copiedKey === "cli" ? (
                      <Check className="h-2.5 w-2.5 text-emerald-600" aria-hidden="true" />
                    ) : (
                      <Copy className="h-2.5 w-2.5" aria-hidden="true" />
                    )}
                    {copiedKey === "cli" ? "Copied" : "Copy CLI"}
                  </button>
                </div>
                <pre className="overflow-x-auto rounded-lg bg-[#0d1117] px-2.5 py-1.5 font-mono text-[10px] text-emerald-300">
                  {LIVE_HOST_CLI_COMMAND}
                </pre>
                <form onSubmit={handleAttachSubmit} className="flex items-center gap-1.5">
                  <input
                    type="text"
                    aria-label="StudioHost launch URL"
                    value={launchUrlDraft}
                    onChange={(e) => setLaunchUrlDraft(e.target.value)}
                    placeholder="http://127.0.0.1:8765/app/#capability=..."
                    className="min-w-0 flex-1 rounded-lg border border-amber-300 bg-white px-2.5 py-1 font-mono text-[10px] text-slate-900 outline-none focus:border-[#111317]"
                  />
                  <button
                    type="submit"
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#111317] px-2.5 py-1 text-[10.5px] font-semibold text-white transition hover:bg-blue-600"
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

            {/* IDE Copy-Paste Snippets (`api-key.json` | `.env` | `connect.py`) */}
            <div className="overflow-hidden rounded-xl border border-slate-800 bg-[#0d1117]">
              <div className="flex items-center justify-between gap-2 border-b border-slate-800 bg-[#161b22] px-2.5 py-1.5">
                <div
                  role="tablist"
                  aria-label="IDE connection files"
                  className="flex items-center gap-1"
                >
                  {(
                    [
                      { id: "apikey" as const, label: "api-key.json", icon: FileJson2 },
                      { id: "env" as const, label: ".env", icon: KeyRound },
                      { id: "python" as const, label: "connect.py", icon: Code2 },
                    ] as const
                  ).map((tab) => {
                    const Icon = tab.icon;
                    const active = snippetTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => setSnippetTab(tab.id)}
                        className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-mono text-[10px] font-semibold transition ${
                          active
                            ? "bg-blue-600 text-white"
                            : "text-slate-400 hover:bg-slate-800 hover:text-slate-100"
                        }`}
                      >
                        <Icon className="h-2.5 w-2.5" aria-hidden="true" />
                        {tab.label}
                      </button>
                    );
                  })}
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    aria-label={`Copy ${activeSnippet.filename}`}
                    onClick={() => copyValue(`ide-${snippetTab}`, activeSnippet.content)}
                    className="inline-flex items-center gap-1 rounded bg-slate-800 px-2 py-0.5 font-mono text-[9.5px] font-semibold text-slate-200 hover:bg-slate-700"
                  >
                    {copiedKey === `ide-${snippetTab}` ? (
                      <Check className="h-2.5 w-2.5 text-emerald-400" aria-hidden="true" />
                    ) : (
                      <Copy className="h-2.5 w-2.5" aria-hidden="true" />
                    )}
                    {copiedKey === `ide-${snippetTab}` ? "Copied" : "Copy"}
                  </button>
                  <button
                    type="button"
                    aria-label={`Download ${activeSnippet.filename}`}
                    onClick={() =>
                      downloadSnippet(activeSnippet.filename, activeSnippet.content, activeSnippet.mime)
                    }
                    className="inline-flex items-center gap-1 rounded border border-slate-700 px-1.5 py-0.5 font-mono text-[9.5px] text-slate-300 hover:bg-slate-800"
                  >
                    <Download className="h-2.5 w-2.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
              <pre
                aria-label="IDE snippet preview"
                className="max-h-36 overflow-auto px-3 py-2.5 font-mono text-[10px] leading-relaxed text-emerald-300"
              >
                {activeSnippet.content}
              </pre>
            </div>
          </div>

          {/* Footer CTA Row */}
          <div className="flex items-center gap-2 border-t border-[#eceef1] bg-[#fafafa] px-4 py-2.5">
            {isOnline && (
              <button
                type="button"
                onClick={() => {
                  onDisconnectHost();
                  setOpen(false);
                }}
                className="inline-flex items-center justify-center gap-1 rounded-lg border border-[#d6dae0] bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-600 transition hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700"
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
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#111317] px-3 py-1.5 text-[11px] font-semibold text-white transition hover:bg-blue-600"
            >
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
              View setup instructions
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
