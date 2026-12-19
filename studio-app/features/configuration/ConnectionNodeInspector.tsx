import { useState } from "react";
import {
  Activity,
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronRight,
  CloudOff,
  Copy,
  Cpu,
  GitBranch,
  Globe,
  Laptop,
  Link2,
  Lock,
  Plus,
  Server,
  Sparkles,
  Trash2,
  Unplug,
  Wifi,
} from "lucide-react";
import type { StudioApiClient } from "@hiyelx/api-client";
import type { BackendMode, PhysicsEngine, RobotConfig } from "@hiyelx/config-engine";
import {
  slugifyName,
  type MachineComputeTarget,
  type MachinePart,
} from "@hiyelx/workspace-engine";
import {
  formatHostCheckedTime,
  resolveEffectiveHostState,
  type HostConnectionHealth,
} from "../shell/hostHealth.ts";
import type { ConnectionNodeSelection } from "./ConnectionTopologyCanvas.tsx";
import {
  formatSimulationHost,
  resolveHiyelxSimEngine,
  type ForgeKernelStatus,
} from "./simulationEngines.ts";

export interface WorkspaceRemoteMachineOption {
  readonly id: string;
  readonly name: string;
  readonly slug: string;
  readonly locationName: string;
  readonly ref: string;
}

interface ConnectionNodeInspectorProps {
  readonly machineSlug: string;
  readonly computeTarget: MachineComputeTarget;
  readonly workspacePhysicsEngine: PhysicsEngine;
  readonly mainPartId: string;
  readonly mainTickRateHz: number;
  readonly selectedNode: ConnectionNodeSelection;
  readonly selectedPart: MachinePart | null;
  readonly locationBreadcrumb: string;
  readonly workspaceRemoteMachines: readonly WorkspaceRemoteMachineOption[];
  readonly robotConfig: RobotConfig | null;
  readonly connectedOrigin: string | null;
  readonly hostHealth?: HostConnectionHealth | null;
  readonly connectionError: string | null;
  readonly apiClient?: StudioApiClient | null;
  readonly forgeKernelStatus?: ForgeKernelStatus | null;
  readonly cliStartCommand: string;
  readonly onPingHost?: () => Promise<{
    readonly ok: boolean;
    readonly latencyMs?: number;
    readonly hostVersion?: string;
    readonly error?: string;
  }>;
  readonly onConnectLaunchUrl: (url: string) => void;
  readonly onDisconnectLiveHost: () => void;
  readonly onChangeComputeTarget?: (target: MachineComputeTarget) => void;
  readonly onOpenWorkspaceSettings?: () => void;
  readonly onUpdateRobotMetadata: (patch: {
    backend?: BackendMode;
    physics_engine?: PhysicsEngine;
    tick_rate_hz?: number;
  }) => void;
  readonly onAddPart: (part: MachinePart) => void;
  readonly onUpdatePart: (
    partId: string,
    patch: Partial<
      Pick<
        MachinePart,
        | "name"
        | "host"
        | "status"
        | "tickRateHz"
        | "heartbeatTimeoutMs"
        | "prefix"
        | "remoteMachineRef"
        | "accessMode"
      >
    >,
  ) => void;
  readonly onRemovePart: (partId: string) => void;
  readonly onSelectNode: (node: ConnectionNodeSelection) => void;
  readonly onStatusMessage: (message: string) => void;
}

const CUSTOM_REMOTE_VALUE = "__custom__";

export function ConnectionNodeInspector({
  machineSlug,
  computeTarget,
  workspacePhysicsEngine,
  mainPartId,
  mainTickRateHz,
  selectedNode,
  selectedPart,
  locationBreadcrumb,
  workspaceRemoteMachines,
  robotConfig,
  connectedOrigin,
  hostHealth = null,
  connectionError,
  apiClient = null,
  forgeKernelStatus = null,
  cliStartCommand,
  onPingHost,
  onConnectLaunchUrl,
  onDisconnectLiveHost,
  onChangeComputeTarget,
  onOpenWorkspaceSettings,
  onUpdateRobotMetadata,
  onAddPart,
  onUpdatePart,
  onRemovePart,
  onSelectNode,
  onStatusMessage,
}: ConnectionNodeInspectorProps) {
  void computeTarget;
  void robotConfig;
  const [launchUrlInput, setLaunchUrlInput] = useState("");
  const [mainLaunchUrlInput, setMainLaunchUrlInput] = useState("");
  const [externalHostOpen, setExternalHostOpen] = useState(false);
  const [advancedTimingOpen, setAdvancedTimingOpen] = useState(false);
  const [copiedCli, setCopiedCli] = useState(false);
  const [pingResult, setPingResult] = useState<{
    readonly ok: boolean;
    readonly text: string;
  } | null>(null);
  const [pinging, setPinging] = useState(false);

  // Inline Add Part form state (stays inside Connection tab)
  const [newPartRole, setNewPartRole] = useState<"sub_part" | "remote_part">("sub_part");
  const [newPartName, setNewPartName] = useState("");
  const [newPartHost, setNewPartHost] = useState("");
  const [selectedRemoteMachineRef, setSelectedRemoteMachineRef] = useState<string>(
    workspaceRemoteMachines[0]?.ref ?? CUSTOM_REMOTE_VALUE,
  );
  const [newPartAccess, setNewPartAccess] = useState<"read_only" | "read_write">("read_only");

  // Pre-Seed lock: Edge Hardware is locked; all machines execute locally on 127.0.0.1.
  const isHardware = false;
  const hostState = resolveEffectiveHostState(connectedOrigin, hostHealth);
  const isOnline = hostState === "online";
  const isBusy = hostState === "connecting" || hostState === "reconnecting";
  const activeSimEngine = resolveHiyelxSimEngine(workspacePhysicsEngine);

  async function handlePingHost(part: MachinePart) {
    setPinging(true);
    const start = typeof performance !== "undefined" ? performance.now() : Date.now();
    try {
      if (onPingHost) {
        const res = await onPingHost();
        if (res.ok) {
          onUpdatePart(part.id, { status: "online" });
          const msg = `Host reachable${res.hostVersion ? ` · v${res.hostVersion}` : ""}${res.latencyMs != null ? ` (${res.latencyMs} ms)` : ""}`;
          setPingResult({ ok: true, text: msg });
          onStatusMessage(msg);
        } else {
          onUpdatePart(part.id, { status: "offline" });
          const msg = `OFFLINE — ${res.error ?? "StudioHost not connected."}`;
          setPingResult({ ok: false, text: msg });
          onStatusMessage(msg);
        }
        return;
      }
      if (apiClient && connectedOrigin) {
        const meta = await apiClient.fetchMeta();
        const elapsed = Math.max(
          1,
          Math.round((typeof performance !== "undefined" ? performance.now() : Date.now()) - start),
        );
        onUpdatePart(part.id, { status: "online" });
        const msg = `Host reachable · v${meta.host_version} (${elapsed} ms)`;
        setPingResult({ ok: true, text: msg });
        onStatusMessage(msg);
      } else {
        onUpdatePart(part.id, { status: "offline" });
        const msg =
          "OFFLINE — StudioHost not connected. Start hiyelx studio --web and attach the Launch URL.";
        setPingResult({ ok: false, text: msg });
        onStatusMessage(msg);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Host health ping failed";
      setPingResult({ ok: false, text: `OFFLINE — ${msg}` });
      onUpdatePart(part.id, { status: "offline" });
      onStatusMessage(msg);
    } finally {
      setPinging(false);
    }
  }

  function handleCopyCli() {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      void navigator.clipboard.writeText(cliStartCommand);
    }
    setCopiedCli(true);
    window.setTimeout(() => setCopiedCli(false), 1400);
  }

  function handleCreatePart(event: React.FormEvent) {
    event.preventDefault();

    if (newPartRole === "sub_part") {
      const cleanName = newPartName.trim();
      if (!cleanName) return;
      const slug = slugifyName(cleanName) || "part";
      const id = `sub-${slug}-${Date.now().toString(36).slice(-3)}`;
      const hardwareHost = newPartHost.trim() || `${slug}.local`;
      const displayHost = isHardware
        ? hardwareHost
        : formatSimulationHost(machineSlug, slug);

      onAddPart({
        id,
        name: cleanName,
        role: "sub_part",
        parentPartId: mainPartId,
        host: hardwareHost,
        remoteMachineRef: null,
        accessMode: "read_write",
        prefix: slug,
        status: isOnline ? "online" : "offline",
        tickRateHz: mainTickRateHz,
        heartbeatTimeoutMs: 600,
        fragmentAttachments: [],
        services: [],
        triggers: [],
        jobs: [],
      });
      onStatusMessage(`Attached Sub-Part "${cleanName}" (${displayHost}).`);
      setNewPartName("");
      setNewPartHost("");
      onSelectNode(id);
      return;
    }

    // Remote Part: either pick an existing Workspace machine or use a custom reference
    const matchedMachine = workspaceRemoteMachines.find(
      (m) => m.ref === selectedRemoteMachineRef,
    );
    const cleanName = newPartName.trim() || matchedMachine?.name || "";
    if (!cleanName) return;
    const slug = slugifyName(cleanName) || "remote";
    const id = `remote-${slug}-${Date.now().toString(36).slice(-3)}`;
    const remoteRef =
      selectedRemoteMachineRef !== CUSTOM_REMOTE_VALUE && matchedMachine
        ? matchedMachine.ref
        : newPartHost.trim() || `local/${slug}`;

    onAddPart({
      id,
      name: cleanName,
      role: "remote_part",
      parentPartId: mainPartId,
      host: `${slug}.local`,
      remoteMachineRef: remoteRef,
      accessMode: newPartAccess,
      prefix: slug,
      status: isOnline ? "online" : "offline",
      tickRateHz: mainTickRateHz,
      heartbeatTimeoutMs: 1000,
      fragmentAttachments: [],
      services: [],
      triggers: [],
      jobs: [],
    });
    onStatusMessage(`Linked Remote Part "${cleanName}" (${remoteRef}).`);
    setNewPartName("");
    setNewPartHost("");
    onSelectNode(id);
  }

  const showExternalHostForm = externalHostOpen || Boolean(connectionError);
  const newPartPreviewSlug = slugifyName(newPartName.trim()) || "sub-node";
  const useCustomRemoteInput =
    workspaceRemoteMachines.length === 0 || selectedRemoteMachineRef === CUSTOM_REMOTE_VALUE;

  return (
    <div
      aria-label="Connection Node Inspector"
      className="flex-1 space-y-4 overflow-y-auto p-4 text-xs"
    >
      {/* NODE 1: HIYELX Studio */}
      {selectedNode === "studio" && (
        <div className="space-y-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-slate-950 text-blue-400">
              <Laptop className="h-3.5 w-3.5" aria-hidden="true" />
            </div>
            <div>
              <h3 className="text-xs font-semibold text-slate-950">HIYELX Studio</h3>
              <p className="font-mono text-[10px] text-slate-400">Local Loopback Console</p>
            </div>
          </div>

          {isOnline && connectedOrigin ? (
            <div className="space-y-2.5 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3">
              <div className="flex items-center justify-between gap-1.5">
                <div className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-emerald-500" aria-hidden="true" />
                  <p className="font-mono text-[10.5px] font-semibold text-emerald-800">
                    SSE Connected
                  </p>
                </div>
                {hostHealth?.latencyMs != null && (
                  <span className="font-mono text-[9.5px] font-semibold text-emerald-700">
                    {hostHealth.latencyMs} ms
                  </span>
                )}
              </div>
              <p className="break-all font-mono text-[10.5px] text-emerald-700">
                {connectedOrigin}
              </p>
              <button
                type="button"
                onClick={onDisconnectLiveHost}
                className="w-full rounded-lg border border-emerald-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-emerald-800 transition hover:bg-emerald-50"
              >
                Disconnect Runtime
              </button>
            </div>
          ) : (
            <div
              className={`rounded-xl border p-3 ${
                isBusy
                  ? "border-amber-200 bg-amber-50/70"
                  : "border-slate-200 bg-slate-50/80"
              }`}
            >
              <div className="flex items-center gap-1.5">
                <span
                  className={`h-2 w-2 rounded-full ${isBusy ? "bg-amber-500" : "bg-rose-500"}`}
                  aria-hidden="true"
                />
                <p className="text-[11px] font-semibold text-slate-900">
                  {hostState === "connecting"
                    ? "Connecting to StudioHost…"
                    : hostState === "reconnecting"
                      ? "Reconnecting to StudioHost…"
                      : "StudioHost Offline"}
                </p>
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
                Studio UI runs locally on <span className="font-mono text-slate-700">127.0.0.1</span>{" "}
                with zero cloud requirement. Start <span className="font-mono text-slate-700">hiyelx studio --web</span>{" "}
                to attach a live runtime.
              </p>
            </div>
          )}

          {!connectedOrigin && (
            <div className="rounded-xl border border-slate-200/80 bg-white">
              <button
                type="button"
                aria-expanded={showExternalHostForm}
                onClick={() => setExternalHostOpen((prev) => !prev)}
                className="flex w-full items-center justify-between px-3 py-2 text-[11px] font-semibold text-slate-700 hover:text-slate-950"
              >
                <span>Attach External Local Host</span>
                {showExternalHostForm ? (
                  <ChevronDown className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                )}
              </button>

              {showExternalHostForm && (
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (launchUrlInput.trim()) onConnectLaunchUrl(launchUrlInput.trim());
                  }}
                  className="space-y-2 border-t border-slate-100 p-3"
                >
                  <label
                    htmlFor="conn-launch-url"
                    className="block text-[10.5px] font-medium text-slate-600"
                  >
                    StudioHost Launch URL
                  </label>
                  <input
                    id="conn-launch-url"
                    type="text"
                    value={launchUrlInput}
                    onChange={(event) => setLaunchUrlInput(event.target.value)}
                    placeholder="http://127.0.0.1:8765/app/#capability=..."
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-[10.5px] text-slate-900 outline-none focus:border-blue-500 focus:bg-white"
                  />
                  {connectionError && (
                    <p className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[10.5px] text-rose-700">
                      {connectionError}
                    </p>
                  )}
                  <button
                    type="submit"
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-[11px] font-semibold text-white transition hover:bg-blue-700"
                  >
                    <Wifi className="h-3.5 w-3.5" aria-hidden="true" />
                    Connect Host
                  </button>
                </form>
              )}
            </div>
          )}
        </div>
      )}

      {/* NODE 2: HIYELX Cloud (Bypassed) */}
      {selectedNode === "cloud" && (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CloudOff className="h-4 w-4 text-slate-400" aria-hidden="true" />
              <h3 className="text-xs font-semibold text-slate-950">HIYELX Cloud</h3>
            </div>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 font-mono text-[9.5px] font-semibold text-slate-600">
              v2.0 Roadmap
            </span>
          </div>
          <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-3 text-[11px] leading-relaxed text-slate-600">
            <strong className="text-slate-800">Local-First Active.</strong> Cloud relay is
            bypassed. Robot runtimes operate 100% locally without internet or external control
            planes.
          </div>
        </div>
      )}

      {/* NODE 3 & 4: Main Part / Sub-Part / Remote Part */}
      {selectedNode !== "add_part" && selectedPart && (
        <div className="space-y-3.5">
          <div className="flex items-center gap-2.5">
            <div
              className={`flex h-7 w-7 items-center justify-center rounded-lg text-white ${
                selectedPart.role === "main"
                  ? "bg-blue-600"
                  : selectedPart.role === "sub_part"
                    ? "bg-emerald-600"
                    : "bg-indigo-600"
              }`}
            >
              {selectedPart.role === "main" ? (
                <Server className="h-3.5 w-3.5" aria-hidden="true" />
              ) : selectedPart.role === "sub_part" ? (
                <GitBranch className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Globe className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </div>
            <div className="min-w-0">
              <h3 className="truncate text-xs font-semibold text-slate-950">
                {selectedPart.name}
              </h3>
              <p className="truncate font-mono text-[10px] text-slate-400">
                {selectedPart.role === "main"
                  ? "Main Part"
                  : selectedPart.role === "sub_part"
                    ? "Sub-Part"
                    : "Remote Part"}{" "}
                · {locationBreadcrumb}
              </p>
            </div>
          </div>

          {/* MAIN PART: Compute Host + Live Status + Read-Only Workspace Simulation Engine */}
          {selectedPart.role === "main" && (
            <div className="space-y-3">
              {/* 1. Compute Host (Pre-Seed: Local Runtime locked, Edge Hardware post Pre-Seed) */}
              <div>
                <p className="text-[11px] font-semibold text-slate-700">Compute Host</p>
                <div
                  role="group"
                  aria-label="Compute Host"
                  className="mt-1 grid grid-cols-2 gap-1 rounded-xl border border-slate-200 bg-slate-100/80 p-0.5"
                >
                  {(
                    [
                      {
                        id: "local-runtime" as const,
                        label: "Local Runtime",
                        hint: "127.0.0.1",
                      },
                      {
                        id: "edge-hardware" as const,
                        label: "Edge Hardware",
                        hint: "Locked · Pre-Seed",
                      },
                    ] as const
                  ).map((target) => {
                    const locked = target.id === "edge-hardware";
                    const active = !locked;
                    return (
                      <button
                        key={target.id}
                        type="button"
                        aria-pressed={active}
                        aria-disabled={locked}
                        disabled={locked}
                        title={
                          locked
                            ? "Edge Hardware is locked during Pre-Seed. Run locally on 127.0.0.1."
                            : undefined
                        }
                        onClick={() => {
                          if (locked) return;
                          setPingResult(null);
                          if (onChangeComputeTarget) {
                            onChangeComputeTarget("local-runtime");
                          } else {
                            onUpdateRobotMetadata({ backend: "sim" });
                          }
                          onStatusMessage("Using Local Runtime (127.0.0.1).");
                        }}
                        className={`rounded-lg px-2 py-1.5 text-center transition ${
                          locked
                            ? "cursor-not-allowed bg-slate-100/70 text-slate-400 opacity-70"
                            : "bg-white text-[#111317] shadow-2xs"
                        }`}
                      >
                        <span className="inline-flex items-center justify-center gap-1 text-[11px] font-semibold">
                          {target.label}
                          {locked && <Lock className="h-2.5 w-2.5" aria-hidden="true" />}
                        </span>
                        <span className="block font-mono text-[9px] text-slate-400">
                          {target.hint}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 2. Real Host Health Monitor (Verified against StudioHost — zero fake toggles) */}
              <div
                aria-label="Host health monitor"
                className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase">
                    <span className="relative flex h-2 w-2" aria-hidden="true">
                      {(isOnline || isBusy) && (
                        <span
                          className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-60 ${
                            isOnline ? "bg-emerald-500" : "bg-amber-500"
                          }`}
                        />
                      )}
                      <span
                        className={`relative inline-flex h-2 w-2 rounded-full ${
                          isOnline ? "bg-emerald-500" : isBusy ? "bg-amber-500" : "bg-rose-500"
                        }`}
                      />
                    </span>
                    <span
                      className={
                        isOnline
                          ? "text-emerald-700"
                          : isBusy
                            ? "text-amber-800"
                            : "text-rose-700"
                      }
                    >
                      {isOnline
                        ? "ONLINE"
                        : hostState === "connecting"
                          ? "CONNECTING"
                          : hostState === "reconnecting"
                            ? "RECONNECTING"
                            : "OFFLINE"}
                    </span>
                  </span>
                  <button
                    type="button"
                    disabled={pinging}
                    onClick={() => {
                      void handlePingHost(selectedPart);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-700 transition hover:border-[#111317] hover:text-[#111317] disabled:opacity-50"
                  >
                    <Activity
                      className={`h-3 w-3 ${isOnline ? "text-emerald-600" : "text-slate-500"}`}
                      aria-hidden="true"
                    />
                    {pinging ? "Pinging…" : "Ping Host"}
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-1.5 font-mono text-[9.5px]">
                  <div className="rounded-lg border border-slate-200/80 bg-white px-2 py-1">
                    <span className="block text-[8.5px] text-slate-400 uppercase">Latency</span>
                    <span className="mt-0.5 block truncate font-semibold text-[#111317]">
                      {isOnline && hostHealth?.latencyMs != null ? `${hostHealth.latencyMs} ms` : "—"}
                    </span>
                  </div>
                  <div className="rounded-lg border border-slate-200/80 bg-white px-2 py-1">
                    <span className="block text-[8.5px] text-slate-400 uppercase">Host Ver</span>
                    <span className="mt-0.5 block truncate font-semibold text-[#111317]">
                      {isOnline && hostHealth?.hostVersion ? `v${hostHealth.hostVersion}` : "—"}
                    </span>
                  </div>
                  <div className="rounded-lg border border-slate-200/80 bg-white px-2 py-1">
                    <span className="block text-[8.5px] text-slate-400 uppercase">Checked</span>
                    <span className="mt-0.5 block truncate font-semibold text-[#111317]">
                      {formatHostCheckedTime(hostHealth?.lastCheckedAt ?? null)}
                    </span>
                  </div>
                </div>

                {isOnline && connectedOrigin ? (
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50/70 px-2.5 py-1.5">
                    <span className="truncate font-mono text-[9.5px] font-medium text-emerald-800">
                      {connectedOrigin.replace(/^https?:\/\//, "")}
                    </span>
                    <button
                      type="button"
                      onClick={onDisconnectLiveHost}
                      className="inline-flex shrink-0 items-center gap-1 rounded border border-emerald-300 bg-white px-1.5 py-0.5 font-mono text-[9px] font-semibold text-emerald-800 hover:bg-emerald-100"
                    >
                      <Unplug className="h-2.5 w-2.5" aria-hidden="true" />
                      Disconnect
                    </button>
                  </div>
                ) : (
                  <form
                    onSubmit={(event) => {
                      event.preventDefault();
                      if (mainLaunchUrlInput.trim()) {
                        onConnectLaunchUrl(mainLaunchUrlInput.trim());
                      }
                    }}
                    className="space-y-1.5"
                  >
                    <p className="text-[10px] leading-snug text-slate-500">
                      Run the CLI below and paste the Launch URL to verify connectivity.
                    </p>
                    <div className="flex items-center gap-1">
                      <input
                        type="text"
                        aria-label="Main host launch URL"
                        value={mainLaunchUrlInput}
                        onChange={(event) => setMainLaunchUrlInput(event.target.value)}
                        placeholder="http://127.0.0.1:8765/app/#capability=..."
                        className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2 py-1 font-mono text-[9.5px] text-slate-900 outline-none focus:border-[#111317]"
                      />
                      <button
                        type="submit"
                        disabled={!mainLaunchUrlInput.trim()}
                        className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#111317] px-2 py-1 text-[10px] font-semibold text-white transition hover:bg-blue-600 disabled:bg-slate-300"
                      >
                        <Link2 className="h-2.5 w-2.5" aria-hidden="true" />
                        Attach
                      </button>
                    </div>
                  </form>
                )}

                {connectionError && !isOnline && (
                  <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-2 py-1 font-mono text-[9.5px] text-rose-700">
                    {connectionError}
                  </p>
                )}

                {pingResult && (
                  <p
                    role="status"
                    className={`rounded-lg border px-2 py-1 font-mono text-[10px] ${
                      pingResult.ok
                        ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                        : "border-rose-200 bg-rose-50 text-rose-800"
                    }`}
                  >
                    {pingResult.text}
                  </p>
                )}
              </div>

              {/* 3. Inherited Workspace Simulation Engine (Single Source of Truth — Read-Only) */}
              <div
                aria-label="Inherited Workspace Simulation Engine"
                className="rounded-xl border border-slate-200 bg-white p-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[9.5px] font-semibold tracking-wider text-slate-500 uppercase">
                    Workspace Engine
                  </span>
                  <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-slate-600">
                    Inherited
                  </span>
                </div>
                <div className="mt-1.5 flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-[#111317]">
                    {activeSimEngine.id === "pulse" ? (
                      <Cpu className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
                    ) : (
                      <Sparkles className="h-3.5 w-3.5 text-indigo-600" aria-hidden="true" />
                    )}
                    {activeSimEngine.brandName}
                  </span>
                  <span className="font-mono text-[10px] text-slate-500">
                    {activeSimEngine.id === "forge" ? "500 Hz" : "50 Hz"}
                  </span>
                </div>
                {activeSimEngine.id === "forge" && forgeKernelStatus?.available === false && (
                  <p className="mt-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2 py-1 font-mono text-[9.5px] text-amber-900">
                    Install kernel: {forgeKernelStatus.installCommand ?? "uv add 'hiyelx[mujoco]'"}
                  </p>
                )}
                {onOpenWorkspaceSettings && (
                  <button
                    type="button"
                    onClick={onOpenWorkspaceSettings}
                    className="mt-2 inline-flex items-center gap-1 text-[10.5px] font-semibold text-blue-600 hover:underline"
                  >
                    Change in Workspace Settings
                    <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Part Name (editable for Sub & Remote Parts) */}
          {selectedPart.role !== "main" && (
            <div>
              <label
                htmlFor="conn-part-name"
                className="block text-[11px] font-semibold text-slate-700"
              >
                Part Name
              </label>
              <input
                id="conn-part-name"
                type="text"
                value={selectedPart.name}
                onChange={(event) =>
                  onUpdatePart(selectedPart.id, { name: event.target.value })
                }
                className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-[11px] text-slate-900 outline-none focus:border-blue-500"
              />
            </div>
          )}

          {/* Sub-Part in Simulation: Auto-assigned Virtual Host pill (no manual hostname/timing!) */}
          {selectedPart.role === "sub_part" && !isHardware && (
            <div className="rounded-xl border border-emerald-200/70 bg-emerald-50/40 p-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-semibold text-emerald-800 uppercase">
                  Virtual Sim Node
                </span>
                <span className="rounded bg-emerald-100/80 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-emerald-700">
                  Synced
                </span>
              </div>
              <p className="mt-1 truncate font-mono text-[10.5px] text-emerald-900">
                {formatSimulationHost(
                  machineSlug,
                  selectedPart.prefix || slugifyName(selectedPart.name) || "part",
                )}
              </p>
            </div>
          )}

          {/* Hostname / Local IP (Always visible for Main Part & Hardware Sub-Parts) */}
          {(selectedPart.role === "main" || (selectedPart.role === "sub_part" && isHardware)) && (
            <div>
              <label
                htmlFor="conn-part-host"
                className="block text-[11px] font-semibold text-slate-700"
              >
                {isHardware ? "Hostname / LAN IP" : "Local Host Address"}
              </label>
              <input
                id="conn-part-host"
                type="text"
                value={selectedPart.host}
                onChange={(event) =>
                  onUpdatePart(selectedPart.id, { host: event.target.value })
                }
                className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 font-mono text-[11px] text-slate-900 outline-none focus:border-blue-500"
              />
            </div>
          )}

          {/* Remote Part: Target Machine / Address + Access Mode */}
          {selectedPart.role === "remote_part" && (
            <>
              <div>
                <label
                  htmlFor="conn-part-host"
                  className="block text-[11px] font-semibold text-slate-700"
                >
                  Remote Machine Address
                </label>
                <input
                  id="conn-part-host"
                  type="text"
                  value={selectedPart.remoteMachineRef ?? ""}
                  onChange={(event) =>
                    onUpdatePart(selectedPart.id, {
                      remoteMachineRef: event.target.value,
                    })
                  }
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 font-mono text-[11px] text-slate-900 outline-none focus:border-blue-500"
                />
              </div>

              <div>
                <label
                  htmlFor="conn-access-mode"
                  className="block text-[11px] font-semibold text-slate-700"
                >
                  Access Mode
                </label>
                <select
                  id="conn-access-mode"
                  value={selectedPart.accessMode}
                  onChange={(event) =>
                    onUpdatePart(selectedPart.id, {
                      accessMode: event.target.value as "read_only" | "read_write",
                    })
                  }
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-900 outline-none focus:border-blue-500"
                >
                  <option value="read_only">read_only (Safe Telemetry)</option>
                  <option value="read_write">read_write (Coordinated Control)</option>
                </select>
              </div>
            </>
          )}

          {/* Runtime Timing Controls (Always accessible on Main & Sub-Parts) */}
          {selectedPart.role !== "remote_part" && (
            <div className="rounded-xl border border-slate-200/80 bg-slate-50/50">
              <button
                type="button"
                aria-expanded={advancedTimingOpen}
                onClick={() => setAdvancedTimingOpen((prev) => !prev)}
                className="flex w-full items-center justify-between px-3 py-2 text-[11px] font-semibold text-slate-600 hover:text-slate-950"
              >
                <span>
                  Timing ({selectedPart.tickRateHz} Hz · {selectedPart.heartbeatTimeoutMs} ms)
                </span>
                {advancedTimingOpen ? (
                  <ChevronDown className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                )}
              </button>

              {advancedTimingOpen && (
                <div className="grid grid-cols-2 gap-2.5 border-t border-slate-200/70 p-3">
                  <div>
                    <label
                      htmlFor="conn-tick-hz"
                      className="block text-[10.5px] font-semibold text-slate-600"
                    >
                      Tick Rate (Hz)
                    </label>
                    <input
                      id="conn-tick-hz"
                      type="number"
                      min={1}
                      value={selectedPart.tickRateHz}
                      onChange={(event) => {
                        const v = Number(event.target.value);
                        if (Number.isFinite(v) && v > 0) {
                          onUpdatePart(selectedPart.id, { tickRateHz: v });
                          if (selectedPart.role === "main") {
                            onUpdateRobotMetadata({ tick_rate_hz: v });
                          }
                        }
                      }}
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-900 outline-none focus:border-blue-500"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="conn-hb-ms"
                      className="block text-[10.5px] font-semibold text-slate-600"
                    >
                      Heartbeat (ms)
                    </label>
                    <input
                      id="conn-hb-ms"
                      type="number"
                      min={50}
                      step={50}
                      value={selectedPart.heartbeatTimeoutMs}
                      onChange={(event) => {
                        const v = Number(event.target.value);
                        if (Number.isFinite(v) && v >= 50) {
                          onUpdatePart(selectedPart.id, { heartbeatTimeoutMs: v });
                        }
                      }}
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-900 outline-none focus:border-blue-500"
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Local / Edge Runtime CLI Snippet (Always visible on Main Part) */}
          {selectedPart.role === "main" && (
            <div className="rounded-xl border border-slate-200 bg-[#111317] p-3 text-slate-100">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[9.5px] font-semibold text-blue-300 uppercase">
                  {isHardware ? "Edge Host Agent CLI" : "Local StudioHost CLI"}
                </span>
                <button
                  type="button"
                  onClick={handleCopyCli}
                  className="inline-flex items-center gap-1 rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[9.5px] text-slate-200 transition hover:bg-slate-700"
                >
                  {copiedCli ? (
                    <Check className="h-3 w-3 text-emerald-400" aria-hidden="true" />
                  ) : (
                    <Copy className="h-3 w-3" aria-hidden="true" />
                  )}
                  {copiedCli ? "Copied" : "Copy"}
                </button>
              </div>
              <p className="mt-1.5 break-all font-mono text-[10.5px] text-emerald-300">
                {cliStartCommand}
              </p>
            </div>
          )}

          {/* Detach Button for Sub & Remote Parts */}
          {selectedPart.role !== "main" && (
            <button
              type="button"
              onClick={() => {
                onRemovePart(selectedPart.id);
                onSelectNode("main");
              }}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-[11px] font-semibold text-rose-700 transition hover:bg-rose-100"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              Detach {selectedPart.role === "sub_part" ? "Sub-Part" : "Remote Part"}
            </button>
          )}
        </div>
      )}

      {/* INLINE PART CREATOR (Sim-First Zero-Friction + Workspace Remote Machine Picker) */}
      {selectedNode === "add_part" && (
        <form onSubmit={handleCreatePart} className="space-y-3.5">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold text-slate-950">Attach Machine Part</h3>
            <button
              type="button"
              onClick={() => onSelectNode("main")}
              className="text-[10.5px] font-medium text-slate-400 hover:text-slate-700"
            >
              Cancel
            </button>
          </div>

          <div
            role="group"
            aria-label="New part type"
            className="grid grid-cols-2 gap-1 rounded-xl border border-slate-200 bg-slate-100/80 p-0.5"
          >
            <button
              type="button"
              aria-pressed={newPartRole === "sub_part"}
              onClick={() => setNewPartRole("sub_part")}
              className={`inline-flex items-center justify-center gap-1 rounded-lg py-1.5 text-[11px] font-semibold transition ${
                newPartRole === "sub_part"
                  ? "bg-white text-emerald-700 shadow-2xs"
                  : "text-slate-500 hover:text-slate-900"
              }`}
            >
              <GitBranch className="h-3 w-3" aria-hidden="true" />
              Sub-Part
            </button>
            <button
              type="button"
              aria-pressed={newPartRole === "remote_part"}
              onClick={() => setNewPartRole("remote_part")}
              className={`inline-flex items-center justify-center gap-1 rounded-lg py-1.5 text-[11px] font-semibold transition ${
                newPartRole === "remote_part"
                  ? "bg-white text-indigo-700 shadow-2xs"
                  : "text-slate-500 hover:text-slate-900"
              }`}
            >
              <Globe className="h-3 w-3" aria-hidden="true" />
              Remote Part
            </button>
          </div>

          {/* SUB-PART FORM */}
          {newPartRole === "sub_part" && (
            <>
              <div>
                <label
                  htmlFor="conn-new-part-name"
                  className="block text-[11px] font-semibold text-slate-700"
                >
                  Part Name
                </label>
                <input
                  id="conn-new-part-name"
                  type="text"
                  required
                  value={newPartName}
                  onChange={(event) => setNewPartName(event.target.value)}
                  placeholder="e.g. Wrist Vision Edge"
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-[11px] text-slate-900 outline-none focus:border-blue-500"
                />
              </div>

              {isHardware ? (
                <div>
                  <label
                    htmlFor="conn-new-part-host"
                    className="block text-[11px] font-semibold text-slate-700"
                  >
                    Hostname / Local IP
                  </label>
                  <input
                    id="conn-new-part-host"
                    type="text"
                    value={newPartHost}
                    onChange={(event) => setNewPartHost(event.target.value)}
                    placeholder={`e.g. ${newPartPreviewSlug}.local`}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 font-mono text-[11px] text-slate-900 outline-none focus:border-blue-500"
                  />
                  <p className="mt-1 text-[10px] text-slate-400">
                    Inherits {mainTickRateHz} Hz loop timing from Main Part.
                  </p>
                </div>
              ) : (
                <div className="rounded-xl border border-emerald-200/70 bg-emerald-50/40 p-2.5 text-[10.5px] text-emerald-800">
                  <p className="font-mono text-[10px] font-semibold">
                    {formatSimulationHost(machineSlug, newPartPreviewSlug)}
                  </p>
                  <p className="mt-0.5 text-[10px] text-emerald-700/80">
                    Auto-assigned virtual host &amp; synced timing in Simulation.
                  </p>
                </div>
              )}
            </>
          )}

          {/* REMOTE PART FORM (Workspace Machine Picker + Custom Option) */}
          {newPartRole === "remote_part" && (
            <>
              {workspaceRemoteMachines.length > 0 && (
                <div>
                  <label
                    htmlFor="conn-remote-machine-select"
                    className="block text-[11px] font-semibold text-slate-700"
                  >
                    Target Machine
                  </label>
                  <select
                    id="conn-remote-machine-select"
                    value={selectedRemoteMachineRef}
                    onChange={(event) => setSelectedRemoteMachineRef(event.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] text-slate-900 outline-none focus:border-blue-500"
                  >
                    {workspaceRemoteMachines.map((option) => (
                      <option key={option.id} value={option.ref}>
                        {option.name} ({option.locationName})
                      </option>
                    ))}
                    <option value={CUSTOM_REMOTE_VALUE}>Custom address…</option>
                  </select>
                </div>
              )}

              <div>
                <label
                  htmlFor="conn-new-part-name"
                  className="block text-[11px] font-semibold text-slate-700"
                >
                  Part Name
                </label>
                <input
                  id="conn-new-part-name"
                  type="text"
                  required={useCustomRemoteInput}
                  value={newPartName}
                  onChange={(event) => setNewPartName(event.target.value)}
                  placeholder={
                    workspaceRemoteMachines.find((m) => m.ref === selectedRemoteMachineRef)
                      ?.name ?? "e.g. Overhead Cell Camera"
                  }
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-[11px] text-slate-900 outline-none focus:border-blue-500"
                />
              </div>

              {useCustomRemoteInput && (
                <div>
                  <label
                    htmlFor="conn-new-part-host"
                    className="block text-[11px] font-semibold text-slate-700"
                  >
                    Remote Machine Reference
                  </label>
                  <input
                    id="conn-new-part-host"
                    type="text"
                    value={newPartHost}
                    onChange={(event) => setNewPartHost(event.target.value)}
                    placeholder="e.g. production/cell-a/overhead-cam"
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 font-mono text-[11px] text-slate-900 outline-none focus:border-blue-500"
                  />
                </div>
              )}

              <div>
                <label
                  htmlFor="conn-new-part-access"
                  className="block text-[11px] font-semibold text-slate-700"
                >
                  Access Mode
                </label>
                <select
                  id="conn-new-part-access"
                  value={newPartAccess}
                  onChange={(event) =>
                    setNewPartAccess(event.target.value as "read_only" | "read_write")
                  }
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-900 outline-none focus:border-blue-500"
                >
                  <option value="read_only">read_only (Safe Telemetry)</option>
                  <option value="read_write">read_write (Coordinated Control)</option>
                </select>
              </div>
            </>
          )}

          <button
            type="submit"
            className={`inline-flex w-full items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-[11px] font-semibold text-white transition ${
              newPartRole === "sub_part"
                ? "bg-emerald-600 hover:bg-emerald-700"
                : "bg-indigo-600 hover:bg-indigo-700"
            }`}
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            {newPartRole === "sub_part" ? "Attach Sub-Part" : "Link Remote Part"}
          </button>
        </form>
      )}
    </div>
  );
}
