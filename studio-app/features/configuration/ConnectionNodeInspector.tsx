import { useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronRight,
  CloudOff,
  Copy,
  Cpu,
  GitBranch,
  Globe,
  Laptop,
  Plus,
  Server,
  Sparkles,
  Trash2,
  Wifi,
} from "lucide-react";
import type { BackendMode, PhysicsEngine, RobotConfig } from "@hiyelx/config-engine";
import { slugifyName, type MachinePart } from "@hiyelx/workspace-engine";
import type { ConnectionNodeSelection } from "./ConnectionTopologyCanvas.tsx";
import {
  formatSimulationHost,
  HIYELX_SIM_ENGINES,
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
  readonly mainPartId: string;
  readonly mainTickRateHz: number;
  readonly selectedNode: ConnectionNodeSelection;
  readonly selectedPart: MachinePart | null;
  readonly locationBreadcrumb: string;
  readonly workspaceRemoteMachines: readonly WorkspaceRemoteMachineOption[];
  readonly robotConfig: RobotConfig | null;
  readonly connectedOrigin: string | null;
  readonly connectionError: string | null;
  readonly forgeKernelStatus?: ForgeKernelStatus | null;
  readonly cliStartCommand: string;
  readonly onConnectLaunchUrl: (url: string) => void;
  readonly onDisconnectLiveHost: () => void;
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
  mainPartId,
  mainTickRateHz,
  selectedNode,
  selectedPart,
  locationBreadcrumb,
  workspaceRemoteMachines,
  robotConfig,
  connectedOrigin,
  connectionError,
  forgeKernelStatus = null,
  cliStartCommand,
  onConnectLaunchUrl,
  onDisconnectLiveHost,
  onUpdateRobotMetadata,
  onAddPart,
  onUpdatePart,
  onRemovePart,
  onSelectNode,
  onStatusMessage,
}: ConnectionNodeInspectorProps) {
  const [launchUrlInput, setLaunchUrlInput] = useState("");
  const [externalHostOpen, setExternalHostOpen] = useState(false);
  const [advancedTimingOpen, setAdvancedTimingOpen] = useState(false);
  const [copiedCli, setCopiedCli] = useState(false);

  // Inline Add Part form state (stays inside Connection tab)
  const [newPartRole, setNewPartRole] = useState<"sub_part" | "remote_part">("sub_part");
  const [newPartName, setNewPartName] = useState("");
  const [newPartHost, setNewPartHost] = useState("");
  const [selectedRemoteMachineRef, setSelectedRemoteMachineRef] = useState<string>(
    workspaceRemoteMachines[0]?.ref ?? CUSTOM_REMOTE_VALUE,
  );
  const [newPartAccess, setNewPartAccess] = useState<"read_only" | "read_write">("read_only");

  const isHardware = (robotConfig?.backend ?? "sim") === "hardware";
  const activeSimEngine = resolveHiyelxSimEngine(robotConfig?.physics_engine);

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
        status: isHardware ? "offline" : "simulated",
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
      status: isHardware ? "offline" : "simulated",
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

          {connectedOrigin ? (
            <div className="space-y-2.5 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3">
              <div className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-emerald-500" aria-hidden="true" />
                <p className="font-mono text-[10.5px] font-semibold text-emerald-800">
                  SSE Connected
                </p>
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
            <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3">
              <div className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-emerald-500" aria-hidden="true" />
                <p className="text-[11px] font-semibold text-slate-900">
                  Local Loopback Ready
                </p>
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
                Studio runs offline on <span className="font-mono text-slate-700">127.0.0.1</span>{" "}
                with zero cloud requirement.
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

          {/* MAIN PART: Execution Mode Switch + Branded HIYELX Simulation Engines */}
          {selectedPart.role === "main" && robotConfig && (
            <div className="space-y-3">
              <div>
                <p className="text-[11px] font-semibold text-slate-700">Execution Mode</p>
                <div
                  role="group"
                  aria-label="Execution Mode"
                  className="mt-1 grid grid-cols-2 gap-1 rounded-xl border border-slate-200 bg-slate-100/80 p-0.5"
                >
                  {(
                    [
                      { id: "sim" as const, label: "Simulation" },
                      { id: "hardware" as const, label: "Hardware" },
                    ] as const
                  ).map((mode) => {
                    const active = robotConfig.backend === mode.id;
                    return (
                      <button
                        key={mode.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => onUpdateRobotMetadata({ backend: mode.id })}
                        className={`rounded-lg py-1.5 text-[11px] font-semibold transition ${
                          active
                            ? "bg-white text-slate-950 shadow-2xs"
                            : "text-slate-500 hover:text-slate-900"
                        }`}
                      >
                        {mode.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 2-Tier HIYELX Branded Simulation Engine Selector (Simulation Mode ONLY) */}
              {!isHardware && (
                <div className="space-y-2">
                  <p className="text-[11px] font-semibold text-slate-700">Simulation Engine</p>
                  <div
                    role="radiogroup"
                    aria-label="HIYELX Simulation Engine"
                    className="space-y-2"
                  >
                    {HIYELX_SIM_ENGINES.map((engine) => {
                      const active = activeSimEngine.id === engine.id;
                      const isForge = engine.id === "forge";
                      const forgeReady = isForge && forgeKernelStatus?.available === true;
                      const forgeMissing = isForge && forgeKernelStatus?.available === false;
                      const badgeText = forgeReady
                        ? `Active · v${forgeKernelStatus.version ?? "3+"}`
                        : forgeMissing
                          ? "Install Kernel"
                          : engine.statusBadge;
                      const badgeClass =
                        engine.readyNow || forgeReady
                          ? "bg-emerald-50 text-emerald-700"
                          : forgeMissing
                            ? "bg-amber-50 text-amber-700"
                            : "bg-indigo-50 text-indigo-700";

                      return (
                        <div key={engine.id} className="space-y-1.5">
                          <button
                            type="button"
                            role="radio"
                            aria-checked={active}
                            onClick={() =>
                              onUpdateRobotMetadata({ physics_engine: engine.configValue })
                            }
                            className={`w-full rounded-xl border p-2.5 text-left transition ${
                              active
                                ? "border-blue-600 bg-blue-50/50 ring-2 ring-blue-500/12"
                                : "border-slate-200 bg-white hover:border-blue-300"
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-slate-950">
                                {engine.id === "pulse" ? (
                                  <Cpu className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
                                ) : (
                                  <Sparkles
                                    className="h-3.5 w-3.5 text-indigo-600"
                                    aria-hidden="true"
                                  />
                                )}
                                {engine.brandName}
                              </span>
                              <span
                                className={`rounded-full px-1.5 py-0.5 font-mono text-[9px] font-semibold ${badgeClass}`}
                              >
                                {badgeText}
                              </span>
                            </div>
                            <p className="mt-1 text-[10.5px] leading-snug text-slate-500">
                              {engine.description}
                            </p>
                          </button>

                          {isForge && active && forgeMissing && (
                            <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/70 px-2.5 py-1.5">
                              <code className="truncate font-mono text-[10px] text-amber-900">
                                {forgeKernelStatus.installCommand ?? "uv add 'hiyelx[mujoco]'"}
                              </code>
                              <button
                                type="button"
                                onClick={() => {
                                  const cmd =
                                    forgeKernelStatus.installCommand ?? "uv add 'hiyelx[mujoco]'";
                                  if (typeof navigator !== "undefined" && navigator.clipboard) {
                                    void navigator.clipboard.writeText(cmd);
                                  }
                                  onStatusMessage(`Copied Forge install command: ${cmd}`);
                                }}
                                className="shrink-0 rounded-md border border-amber-300 bg-white px-2 py-0.5 text-[10px] font-semibold text-amber-800 hover:bg-amber-100"
                              >
                                Copy
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {/* Auto-Managed HIYELX Virtual Simulation Address (Zero Hostname/Timing Clutter!) */}
                  <div className="rounded-xl border border-slate-200/80 bg-slate-50/80 p-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-semibold text-slate-500 uppercase">
                        Virtual Sim Host
                      </span>
                      <span className="rounded bg-blue-50 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-blue-700">
                        Auto
                      </span>
                    </div>
                    <p className="mt-1 truncate font-mono text-[10.5px] text-slate-700">
                      {formatSimulationHost(machineSlug)}
                    </p>
                  </div>
                </div>
              )}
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

          {/* Hostname / Local IP (Hardware Mode for Main & Sub-Parts) */}
          {selectedPart.role !== "remote_part" && isHardware && (
            <div>
              <label
                htmlFor="conn-part-host"
                className="block text-[11px] font-semibold text-slate-700"
              >
                Hostname / Local IP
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

          {/* Hardware-Only Timing Controls (Hidden completely in Simulation!) */}
          {isHardware && (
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

          {/* Hardware-Only Local Runtime CLI Snippet (for Main Part) */}
          {selectedPart.role === "main" && isHardware && (
            <div className="rounded-xl border border-slate-200 bg-slate-950 p-3 text-slate-100">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[9.5px] font-semibold text-blue-300 uppercase">
                  Hardware Runtime CLI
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
