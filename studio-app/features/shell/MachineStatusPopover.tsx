import { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Cpu,
  ExternalLink,
  FileJson2,
  Link2,
  Terminal,
  Unplug,
} from "lucide-react";
import type { LiveMachineState } from "@hiyelx/api-client";
import type { PhysicsEngine } from "@hiyelx/config-engine";
import { normalizeComputeTarget, type MachineFleetRecord } from "@hiyelx/workspace-engine";

export interface MachineStatusPopoverProps {
  readonly machine: MachineFleetRecord;
  readonly connectedOrigin: string | null;
  readonly capabilityToken: string | null;
  readonly connectionError: string | null;
  readonly physicsEngine: PhysicsEngine;
  readonly resourceCount: number;
  readonly frameCount: number;
  readonly liveExternalState: LiveMachineState | null;
  readonly onOpenSetupInstructions: () => void;
  readonly onConnectLaunchUrl: (launchUrl: string) => Promise<void> | void;
  readonly onDisconnectHost: () => void;
}

const LIVE_HOST_CLI_COMMAND =
  "uv run hiyelx studio --web --port 8765 --write-credentials api-key.json";

export function MachineStatusPopover({
  machine,
  connectedOrigin,
  capabilityToken,
  connectionError,
  physicsEngine,
  resourceCount,
  frameCount,
  liveExternalState,
  onOpenSetupInstructions,
  onConnectLaunchUrl,
  onDisconnectHost,
}: MachineStatusPopoverProps) {
  const [open, setOpen] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [launchUrlDraft, setLaunchUrlDraft] = useState("");
  const containerRef = useRef<HTMLDivElement | null>(null);

  const mainPart = machine.parts.find((p) => p.role === "main") ?? machine.parts[0] ?? null;
  const computeTarget = normalizeComputeTarget(machine.computeTarget);
  const isLive = connectedOrigin !== null || mainPart?.status === "online";
  const isOffline = !isLive && mainPart?.status === "offline";
  const partName = `${machine.slug}-main`;
  const worldObjectCount = liveExternalState?.world_objects?.length ?? 0;
  const displayHost = connectedOrigin
    ? connectedOrigin.replace("http://", "")
    : mainPart?.host ?? (computeTarget === "edge-hardware" ? `${machine.slug}.local` : "127.0.0.1");

  const engineLabel =
    physicsEngine === "mujoco"
      ? "HIYELX Forge · 500 Hz"
      : physicsEngine === "pybullet"
        ? "HIYELX PyBullet"
        : "HIYELX Pulse · 50 Hz";

  const apiKeyJsonPayload = useMemo(() => {
    if (connectedOrigin && capabilityToken) {
      return JSON.stringify(
        {
          address: connectedOrigin,
          key_id: "machine-default",
          key: capabilityToken,
        },
        null,
        2,
      );
    }
    return JSON.stringify(
      {
        address: "http://127.0.0.1:8765",
        key_id: "machine-default",
        key: "<launch with --write-credentials api-key.json>",
      },
      null,
      2,
    );
  }, [capabilityToken, connectedOrigin]);

  useEffect(() => {
    if (!open) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
      }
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

  function handleAttachSubmit() {
    const trimmed = launchUrlDraft.trim();
    if (!trimmed) return;
    void onConnectLaunchUrl(trimmed);
  }

  return (
    <div ref={containerRef} className="relative inline-flex items-center">
      <button
        type="button"
        aria-label="Toggle machine connection status"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-0.5 font-mono text-[10.5px] font-semibold tracking-wide transition ${
          isLive
            ? "border-emerald-300/90 bg-emerald-50 text-emerald-800 hover:bg-emerald-100/90"
            : isOffline
              ? "border-rose-300/90 bg-rose-50 text-rose-800 hover:bg-rose-100/90"
              : "border-slate-200 bg-slate-100/90 text-slate-700 hover:border-slate-300 hover:bg-slate-200/70"
        }`}
      >
        <Cpu
          className={`h-3 w-3 ${
            isLive ? "text-emerald-600" : isOffline ? "text-rose-600" : "text-slate-500"
          }`}
          aria-hidden="true"
        />
        <span>{isLive ? "ONLINE" : isOffline ? "OFFLINE" : "LOCAL UI"}</span>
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
          className="absolute top-full left-0 z-40 mt-2 w-[456px] max-w-[92vw] rounded-2xl border border-slate-200/95 bg-white p-4 text-xs text-slate-900 shadow-[0_18px_48px_rgba(15,23,42,0.14)]"
        >
          {/* Top row: Part Name + main badge + Live / UI Preview pill */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <span className="truncate font-mono text-sm font-bold text-slate-950">
                {partName}
              </span>
              <span className="rounded-md border border-slate-200 bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-medium text-slate-600">
                {computeTarget === "edge-hardware" ? "edge" : "local"}
              </span>
            </div>

            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[10.5px] font-semibold ${
                isLive
                  ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                  : isOffline
                    ? "border-rose-200 bg-rose-50 text-rose-700"
                    : "border-slate-200 bg-slate-100 text-slate-600"
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  isLive ? "bg-emerald-500" : isOffline ? "bg-rose-500" : "bg-slate-400"
                }`}
              />
              {isLive ? "Live" : isOffline ? "Edge Offline" : "UI Preview"}
            </span>
          </div>

          {/* 4-Column Telemetry Metadata Grid */}
          <div className="mt-3 grid grid-cols-2 gap-2.5 rounded-xl border border-slate-100 bg-slate-50/70 p-2.5 sm:grid-cols-4">
            <div>
              <span className="block text-[10px] font-medium text-slate-400">Engine</span>
              <span className="mt-0.5 block truncate font-mono text-[10.5px] font-semibold text-slate-800">
                {engineLabel}
              </span>
            </div>
            <div>
              <span className="block text-[10px] font-medium text-slate-400">Host</span>
              <span className="mt-0.5 block truncate font-mono text-[10.5px] font-semibold text-slate-800">
                {displayHost}
              </span>
            </div>
            <div>
              <span className="block text-[10px] font-medium text-slate-400">Graph</span>
              <span className="mt-0.5 block truncate font-mono text-[10.5px] font-semibold text-slate-800">
                {resourceCount} res · {frameCount} tf
              </span>
            </div>
            <div>
              <span className="block text-[10px] font-medium text-slate-400">Last SDK Cmd</span>
              <span className="mt-0.5 block truncate font-mono text-[10.5px] font-semibold text-blue-700">
                {liveExternalState?.last_command ?? (isLive ? "Ready" : "—")}
              </span>
            </div>
          </div>

          {/* Transport Health or Standalone Launch Guidance */}
          {isLive ? (
            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200/70 bg-emerald-50/50 px-3 py-1.5 font-mono text-[10px] text-emerald-800">
              <span>✓ Loopback 127.0.0.1</span>
              <span>✓ 256-bit Capability</span>
              <span>✓ World ({worldObjectCount} obj)</span>
            </div>
          ) : (
            <div className="mt-2.5 space-y-2 rounded-xl border border-amber-200/80 bg-amber-50/60 p-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1 font-mono text-[10px] font-semibold text-amber-900">
                  <Terminal className="h-3 w-3 text-amber-700" aria-hidden="true" />
                  Start local StudioHost for live Python 3D control
                </span>
                <button
                  type="button"
                  aria-label="Copy StudioHost launch command"
                  onClick={() => copyValue("cli", LIVE_HOST_CLI_COMMAND)}
                  className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-white px-2 py-0.5 font-mono text-[9.5px] font-semibold text-amber-900 hover:bg-amber-100/60"
                >
                  {copiedKey === "cli" ? (
                    <Check className="h-2.5 w-2.5 text-emerald-600" aria-hidden="true" />
                  ) : (
                    <Copy className="h-2.5 w-2.5" aria-hidden="true" />
                  )}
                  {copiedKey === "cli" ? "Copied" : "Copy CLI"}
                </button>
              </div>
              <pre className="overflow-x-auto rounded-lg bg-slate-950 px-2.5 py-1.5 font-mono text-[10px] text-emerald-300">
                {LIVE_HOST_CLI_COMMAND}
              </pre>
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  aria-label="StudioHost launch URL"
                  value={launchUrlDraft}
                  onChange={(e) => setLaunchUrlDraft(e.target.value)}
                  placeholder="http://127.0.0.1:8765/app/#capability=..."
                  className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-mono text-[10.5px] text-slate-800 outline-none focus:border-blue-400"
                />
                <button
                  type="button"
                  onClick={handleAttachSubmit}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1 text-[10.5px] font-semibold text-white transition hover:bg-blue-600"
                >
                  <Link2 className="h-3 w-3" aria-hidden="true" />
                  Attach
                </button>
              </div>
              {connectionError && (
                <p role="alert" className="font-mono text-[10px] text-rose-700">
                  {connectionError}
                </p>
              )}
            </div>
          )}

          {/* 1-Click Copy Strip (Loopback Address · Part ID · Machine api-key.json) */}
          <div className="mt-3 grid grid-cols-3 gap-1.5">
            <button
              type="button"
              onClick={() => copyValue("address", connectedOrigin ?? "robot/robot.yaml")}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50/70 px-2 py-1.5 text-[10.5px] font-medium text-slate-700 transition hover:border-slate-300 hover:bg-slate-100 hover:text-slate-950"
            >
              {copiedKey === "address" ? (
                <Check className="h-3 w-3 text-emerald-600" aria-hidden="true" />
              ) : (
                <Copy className="h-3 w-3 text-slate-400" aria-hidden="true" />
              )}
              <span className="truncate">
                {copiedKey === "address" ? "Copied" : "Loopback address"}
              </span>
            </button>

            <button
              type="button"
              onClick={() => copyValue("part", partName)}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50/70 px-2 py-1.5 text-[10.5px] font-medium text-slate-700 transition hover:border-slate-300 hover:bg-slate-100 hover:text-slate-950"
            >
              {copiedKey === "part" ? (
                <Check className="h-3 w-3 text-emerald-600" aria-hidden="true" />
              ) : (
                <Copy className="h-3 w-3 text-slate-400" aria-hidden="true" />
              )}
              <span className="truncate">{copiedKey === "part" ? "Copied" : "Part ID"}</span>
            </button>

            <button
              type="button"
              onClick={() => copyValue("creds", apiKeyJsonPayload)}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50/70 px-2 py-1.5 text-[10.5px] font-medium text-slate-700 transition hover:border-slate-300 hover:bg-slate-100 hover:text-slate-950"
            >
              {copiedKey === "creds" ? (
                <Check className="h-3 w-3 text-emerald-600" aria-hidden="true" />
              ) : (
                <FileJson2 className="h-3 w-3 text-blue-600" aria-hidden="true" />
              )}
              <span className="truncate">{copiedKey === "creds" ? "Copied" : "api-key.json"}</span>
            </button>
          </div>

          {/* Footer CTA Row */}
          <div className="mt-3 flex items-center gap-2 border-t border-slate-100 pt-2.5">
            {isLive && (
              <button
                type="button"
                onClick={() => {
                  onDisconnectHost();
                  setOpen(false);
                }}
                className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-medium text-slate-600 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700"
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
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-slate-950 px-3 py-1.5 text-[11px] font-semibold text-white transition hover:bg-blue-600"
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
