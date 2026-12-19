import {
  CloudOff,
  GitBranch,
  Globe,
  Laptop,
  Plus,
  Server,
  ShieldCheck,
} from "lucide-react";
import type { PhysicsEngine, RobotConfig } from "@hiyelx/config-engine";
import {
  slugifyName,
  type MachineFleetRecord,
  type MachinePart,
} from "@hiyelx/workspace-engine";
import {
  resolveEffectiveHostState,
  type HostConnectionHealth,
} from "../shell/hostHealth.ts";
import { formatSimulationHost, resolveHiyelxSimEngine } from "./simulationEngines.ts";

export type ConnectionNodeSelection = "studio" | "cloud" | "main" | "add_part" | string;

interface ConnectionTopologyCanvasProps {
  readonly machine: MachineFleetRecord;
  readonly mainPart: MachinePart;
  readonly subParts: readonly MachinePart[];
  readonly remoteParts: readonly MachinePart[];
  readonly robotConfig: RobotConfig | null;
  readonly workspacePhysicsEngine?: PhysicsEngine;
  readonly connectedOrigin: string | null;
  readonly hostHealth?: HostConnectionHealth | null;
  readonly selectedNode: ConnectionNodeSelection;
  readonly onSelectNode: (node: ConnectionNodeSelection) => void;
}

const STUDIO_X = 28;
const STUDIO_W = 214;
const STUDIO_H = 148;

const BRIDGE_X = 288;
const BRIDGE_W = 212;
const CLOUD_H = 92;

const MAIN_X = 546;
const MAIN_W = 228;
const MAIN_H = 160;

const PARTS_X = 834;
const PARTS_W = 226;
const PART_CARD_H = 82;
const PART_GAP = 12;
const ADD_PART_H = 44;

const CANVAS_W = PARTS_X + PARTS_W + 28;
const PAD_Y = 34;

export function ConnectionTopologyCanvas({
  machine,
  mainPart,
  subParts,
  remoteParts,
  robotConfig,
  workspacePhysicsEngine,
  connectedOrigin,
  hostHealth = null,
  selectedNode,
  onSelectNode,
}: ConnectionTopologyCanvasProps) {
  const attachedParts: readonly MachinePart[] = [...subParts, ...remoteParts];
  const partsStackH =
    attachedParts.length * PART_CARD_H +
    attachedParts.length * PART_GAP +
    ADD_PART_H;
  const contentH = Math.max(MAIN_H + 36, partsStackH);
  const canvasH = contentH + PAD_Y * 2;
  const centerY = Math.round(canvasH / 2);

  const studioTop = centerY - Math.round(STUDIO_H / 2);
  const mainTop = centerY - Math.round(MAIN_H / 2);
  const cloudTop = Math.max(PAD_Y - 4, centerY - 104);
  const localLinkY = centerY + 34;
  const partsStartY = Math.round((canvasH - partsStackH) / 2);

  const studioRightX = STUDIO_X + STUDIO_W;
  const mainLeftX = MAIN_X;
  const mainRightX = MAIN_X + MAIN_W;
  const cloudLeftX = BRIDGE_X;
  const cloudRightX = BRIDGE_X + BRIDGE_W;
  const cloudCenterY = cloudTop + Math.round(CLOUD_H / 2);

  // Pre-Seed lock: all machines execute on Local Runtime (127.0.0.1).
  const isHardware = false;
  const hostState = resolveEffectiveHostState(connectedOrigin, hostHealth);
  const isOnline = hostState === "online";
  const isBusy = hostState === "connecting" || hostState === "reconnecting";
  const simEngine = resolveHiyelxSimEngine(workspacePhysicsEngine ?? robotConfig?.physics_engine);
  const mainDisplayHost =
    isOnline && connectedOrigin
      ? connectedOrigin.replace(/^https?:\/\//, "")
      : mainPart.host || "127.0.0.1";
  const statusLabel =
    isOnline
      ? "ONLINE"
      : hostState === "connecting"
        ? "CONNECTING"
        : hostState === "reconnecting"
          ? "RECONNECTING"
          : "OFFLINE";
  const statusDotClass =
    isOnline ? "bg-emerald-500" : isBusy ? "bg-amber-500" : "bg-rose-500";
  const statusPillClass =
    isOnline
      ? "border-emerald-200 bg-emerald-50 text-emerald-700"
      : isBusy
        ? "border-amber-200 bg-amber-50 text-amber-800"
        : "border-rose-200 bg-rose-50 text-rose-700";

  return (
    <div
      aria-label="Connection Topology Canvas"
      className="overflow-hidden rounded-2xl border border-[#e2e5e9] bg-white shadow-2xs"
    >
      {/* Subtle Engineering Canvas Header Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#eceef1] bg-[#fafafa] px-5 py-2.5">
        <div className="flex items-center gap-2.5">
          <span className="relative flex h-2 w-2" aria-hidden="true">
            {(isOnline || isBusy) && (
              <span
                className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-60 ${statusDotClass}`}
              />
            )}
            <span className={`relative inline-flex h-2 w-2 rounded-full ${statusDotClass}`} />
          </span>
          <span className="font-mono text-[10.5px] font-semibold tracking-wider text-slate-700 uppercase">
            Local Runtime Host
          </span>
          <span className="h-3 w-px bg-slate-200" aria-hidden="true" />
          <span className="font-mono text-[10.5px] text-slate-500">
            {isOnline && connectedOrigin
              ? `Direct SSE · ${connectedOrigin}`
              : isBusy
                ? `${mainDisplayHost} · ${statusLabel}…`
                : `${mainDisplayHost} · Not connected (${simEngine.brandName})`}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <span className="rounded-full border border-slate-200/80 bg-white px-2.5 py-0.5 font-mono text-[10px] font-medium text-slate-600">
            1 Main
            {subParts.length > 0 ? ` · ${subParts.length} Sub` : ""}
            {remoteParts.length > 0 ? ` · ${remoteParts.length} Remote` : ""}
          </span>
          <button
            type="button"
            onClick={() => onSelectNode("add_part")}
            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10.5px] font-semibold transition ${
              selectedNode === "add_part"
                ? "border-blue-500 bg-blue-600 text-white"
                : "border-slate-200 bg-white text-slate-700 hover:border-blue-300 hover:text-blue-700"
            }`}
          >
            <Plus className="h-3 w-3" aria-hidden="true" />
            Add Part
          </button>
        </div>
      </div>

      {/* Dot-Grid Interactive SVG + Node Topology Stage */}
      <div
        className="overflow-x-auto"
        style={{
          backgroundImage:
            "radial-gradient(circle, rgba(148, 163, 184, 0.28) 1px, transparent 1px)",
          backgroundSize: "20px 20px",
        }}
      >
        <div
          className="relative mx-auto"
          style={{ width: CANVAS_W, height: canvasH }}
        >
          {/* Precision SVG Connector Layer */}
          <svg
            aria-hidden="true"
            width={CANVAS_W}
            height={canvasH}
            viewBox={`0 0 ${CANVAS_W} ${canvasH}`}
            className="pointer-events-none absolute inset-0"
          >
            <defs>
              <marker
                id="conn-arrow-emerald"
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto"
              >
                <path d="M 1 1.5 L 8.5 5 L 1 8.5 z" fill="#10b981" />
              </marker>
              <marker
                id="conn-arrow-indigo"
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto"
              >
                <path d="M 1 1.5 L 8.5 5 L 1 8.5 z" fill="#6366f1" />
              </marker>
              <marker
                id="conn-arrow-slate"
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="5"
                markerHeight="5"
                orient="auto"
              >
                <path d="M 1 2 L 8 5 L 1 8 z" fill="#cbd5e1" />
              </marker>
            </defs>

            {/* Bypassed Cloud Relay Arcs (Studio -> Cloud -> Main Part) */}
            <path
              d={`M ${studioRightX} ${centerY - 30} C ${studioRightX + 26} ${centerY - 30}, ${cloudLeftX - 24} ${cloudCenterY}, ${cloudLeftX} ${cloudCenterY}`}
              fill="none"
              stroke="#cbd5e1"
              strokeWidth="1.5"
              strokeDasharray="4 4"
            />
            <path
              d={`M ${cloudRightX} ${cloudCenterY} C ${cloudRightX + 24} ${cloudCenterY}, ${mainLeftX - 26} ${centerY - 30}, ${mainLeftX - 4} ${centerY - 30}`}
              fill="none"
              stroke="#cbd5e1"
              strokeWidth="1.5"
              strokeDasharray="4 4"
              markerEnd="url(#conn-arrow-slate)"
            />

            {/* Primary Active Direct Local Link (Studio -> Main Part) */}
            <path
              d={`M ${studioRightX} ${localLinkY} C ${studioRightX + 34} ${localLinkY}, ${mainLeftX - 34} ${localLinkY}, ${mainLeftX - 5} ${localLinkY}`}
              fill="none"
              stroke={isOnline ? "#10b981" : isBusy ? "#f59e0b" : "#94a3b8"}
              strokeWidth="2.25"
              strokeDasharray={isOnline ? undefined : "6 4"}
              markerEnd={
                isOnline
                  ? "url(#conn-arrow-emerald)"
                  : "url(#conn-arrow-slate)"
              }
            />

            {/* Branching Curves: Main Part -> Each Sub-Part & Remote Part */}
            {attachedParts.map((part, idx) => {
              const targetY =
                partsStartY + idx * (PART_CARD_H + PART_GAP) + Math.round(PART_CARD_H / 2);
              const isRemote = part.role === "remote_part";
              const isSelected = selectedNode === part.id;
              const midX = Math.round((mainRightX + PARTS_X) / 2);
              const strokeColor = isRemote
                ? isSelected
                  ? "#4f46e5"
                  : "#818cf8"
                : isSelected
                  ? "#059669"
                  : "#34d399";

              return (
                <path
                  key={`edge-main-${part.id}`}
                  d={`M ${mainRightX} ${centerY} C ${midX} ${centerY}, ${midX} ${targetY}, ${PARTS_X - 5} ${targetY}`}
                  fill="none"
                  stroke={strokeColor}
                  strokeWidth={isSelected ? 2.4 : 1.75}
                  strokeDasharray={isRemote ? "5 4" : undefined}
                  markerEnd={isRemote ? "url(#conn-arrow-indigo)" : "url(#conn-arrow-emerald)"}
                />
              );
            })}

            {/* Subtle Dashed Branch to "+ Add Sub / Remote Part" when no parts attached */}
            {attachedParts.length === 0 && (
              <path
                d={`M ${mainRightX} ${centerY} C ${Math.round((mainRightX + PARTS_X) / 2)} ${centerY}, ${Math.round((mainRightX + PARTS_X) / 2)} ${partsStartY + Math.round(ADD_PART_H / 2)}, ${PARTS_X - 4} ${partsStartY + Math.round(ADD_PART_H / 2)}`}
                fill="none"
                stroke="#cbd5e1"
                strokeWidth="1.5"
                strokeDasharray="4 4"
                markerEnd="url(#conn-arrow-slate)"
              />
            )}
          </svg>

          {/* NODE 1: HIYELX Studio */}
          <div
            style={{
              position: "absolute",
              left: STUDIO_X,
              top: studioTop,
              width: STUDIO_W,
              height: STUDIO_H,
            }}
          >
            <button
              type="button"
              aria-label="Inspect HIYELX Studio node"
              onClick={() => onSelectNode("studio")}
              className={`relative flex h-full w-full flex-col justify-between rounded-2xl border-2 p-4 text-left shadow-sm transition ${
                selectedNode === "studio"
                  ? "border-blue-600 bg-blue-50/45 ring-4 ring-blue-500/12"
                  : "border-slate-200 bg-white hover:border-blue-300"
              }`}
            >
              {/* Output port anchor */}
              <span
                aria-hidden="true"
                className={`absolute -right-[5px] top-1/2 h-2.5 w-2.5 -translate-y-1/2 rounded-full border-2 border-white shadow-2xs ${
                  isOnline ? "bg-emerald-500" : isBusy ? "bg-amber-500" : "bg-slate-400"
                }`}
              />
              <div className="flex items-center justify-between gap-2">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-950 text-white shadow-2xs">
                  <Laptop className="h-4.5 w-4.5 text-blue-400" aria-hidden="true" />
                </div>
                <span
                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[9.5px] font-semibold ${
                    isOnline
                      ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                      : isBusy
                        ? "border-amber-200 bg-amber-50 text-amber-800"
                        : "border-slate-200 bg-slate-100 text-slate-600"
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      isOnline ? "bg-emerald-500" : isBusy ? "bg-amber-500" : "bg-slate-400"
                    }`}
                    aria-hidden="true"
                  />
                  {isOnline ? "SSE LIVE" : isBusy ? "SYNCING" : "IDLE"}
                </span>
              </div>
              <div>
                <p className="text-xs font-semibold text-slate-950">HIYELX Studio</p>
                <p
                  title={connectedOrigin ?? "127.0.0.1 · Local Host"}
                  className="mt-0.5 truncate font-mono text-[10px] text-slate-500"
                >
                  {connectedOrigin ?? "127.0.0.1 · Local Host"}
                </p>
              </div>
              <p className="text-[10px] leading-snug text-slate-400">
                Direct loopback console &amp; live telemetry link.
              </p>
            </button>
          </div>

          {/* NODE 2A: HIYELX Cloud (Bypassed Relay) */}
          <div
            style={{
              position: "absolute",
              left: BRIDGE_X,
              top: cloudTop,
              width: BRIDGE_W,
              height: CLOUD_H,
            }}
          >
            <button
              type="button"
              aria-label="Inspect HIYELX Cloud node"
              onClick={() => onSelectNode("cloud")}
              className={`flex h-full w-full flex-col justify-between rounded-2xl border-2 border-dashed p-3.5 text-left transition ${
                selectedNode === "cloud"
                  ? "border-blue-500 bg-blue-50/35 ring-4 ring-blue-500/10"
                  : "border-slate-300/90 bg-slate-50/90 hover:border-slate-400"
              }`}
            >
              <div className="flex items-center justify-between gap-1.5">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-600">
                  <CloudOff className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                  HIYELX Cloud
                </span>
                <span className="rounded-full bg-slate-200/80 px-2 py-0.5 font-mono text-[9px] font-semibold text-slate-600">
                  Not Active
                </span>
              </div>
              <p className="text-[10px] leading-relaxed text-slate-500">
                Post-Seed remote fleet relay. Bypassed in Local-First mode.
              </p>
            </button>
          </div>

          {/* NODE 2B: Direct Local Link Pill centered directly on the green SVG link */}
          <div
            style={{
              position: "absolute",
              left: BRIDGE_X,
              top: localLinkY - 14,
              width: BRIDGE_W,
            }}
            className="pointer-events-none flex flex-col items-center gap-1"
          >
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-0.5 font-mono text-[10px] font-semibold shadow-2xs ${
                isOnline
                  ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                  : isBusy
                    ? "border-amber-200 bg-amber-50 text-amber-800"
                    : "border-slate-200 bg-slate-100 text-slate-600"
              }`}
            >
              <ShieldCheck className="h-3 w-3 shrink-0" aria-hidden="true" />
              Direct Local Link
            </span>
            <span className="rounded bg-white/85 px-1.5 font-mono text-[9.5px] text-slate-400">
              {isOnline ? "Live SSE · Zero Cloud Relay" : "Offline-First · Not Attached"}
            </span>
          </div>

          {/* NODE 3: Main Part (Primary Controller) */}
          <div
            style={{
              position: "absolute",
              left: MAIN_X,
              top: mainTop,
              width: MAIN_W,
              height: MAIN_H,
            }}
          >
            <button
              type="button"
              aria-label={`Inspect Main Part ${machine.name}`}
              onClick={() => onSelectNode("main")}
              className={`relative flex h-full w-full flex-col justify-between rounded-2xl border-2 p-4 text-left shadow-sm transition ${
                selectedNode === "main"
                  ? "border-blue-600 bg-blue-50/40 ring-4 ring-blue-500/12"
                  : "border-slate-300 bg-white hover:border-blue-400"
              }`}
            >
              {/* Input & Output port anchors */}
              <span
                aria-hidden="true"
                className={`absolute -left-[5px] top-1/2 h-2.5 w-2.5 -translate-y-1/2 rounded-full border-2 border-white shadow-2xs ${
                  isOnline ? "bg-emerald-500" : isBusy ? "bg-amber-500" : "bg-slate-400"
                }`}
              />
              <span
                aria-hidden="true"
                className="absolute -right-[5px] top-1/2 h-2.5 w-2.5 -translate-y-1/2 rounded-full border-2 border-white bg-blue-600 shadow-2xs"
              />

              <div className="flex items-center justify-between gap-2">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#111317] text-white shadow-2xs">
                  <Server className="h-4.5 w-4.5" aria-hidden="true" />
                </div>
                <span
                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[9.5px] font-semibold uppercase ${statusPillClass}`}
                >
                  <span className={`h-1.5 w-1.5 rounded-full ${statusDotClass}`} aria-hidden="true" />
                  {statusLabel}
                </span>
              </div>

              <div className="min-w-0">
                <p title={machine.name} className="truncate text-xs font-semibold text-slate-950">
                  {machine.name}
                </p>
                <p
                  title={mainDisplayHost}
                  className="mt-0.5 truncate font-mono text-[10.5px] text-blue-600"
                >
                  {mainDisplayHost}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 font-mono text-[9.5px]">
                <span
                  className={`rounded-md px-1.5 py-0.5 font-semibold ${
                    isHardware
                      ? "bg-amber-50 text-amber-700 ring-1 ring-amber-200/80"
                      : "bg-slate-100 text-slate-700"
                  }`}
                >
                  {isHardware ? "Edge Hardware" : "Local Runtime"}
                </span>
                <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-slate-600">
                  {mainPart.tickRateHz} Hz
                </span>
              </div>
            </button>
          </div>

          {/* NODE 4: Stacked Sub-Parts, Remote Parts, and "+ Add Sub / Remote Part" */}
          {attachedParts.map((part, idx) => {
            const top = partsStartY + idx * (PART_CARD_H + PART_GAP);
            const isRemote = part.role === "remote_part";
            const isSelected = selectedNode === part.id;
            const partSlug = part.prefix || slugifyName(part.name) || "part";
            const subtitle = isRemote
              ? (part.remoteMachineRef ?? part.host)
              : isHardware
                ? part.host
                : formatSimulationHost(machine.slug, partSlug);

            return (
              <div
                key={part.id}
                style={{
                  position: "absolute",
                  left: PARTS_X,
                  top,
                  width: PARTS_W,
                  height: PART_CARD_H,
                }}
              >
                <button
                  type="button"
                  aria-label={`Inspect ${isRemote ? "Remote Part" : "Sub-Part"} ${part.name}`}
                  onClick={() => onSelectNode(part.id)}
                  className={`relative flex h-full w-full flex-col justify-between rounded-2xl border p-3 text-left shadow-2xs transition ${
                    isRemote
                      ? isSelected
                        ? "border-indigo-500 bg-indigo-50/55 ring-4 ring-indigo-500/12"
                        : "border-slate-200 bg-white hover:border-indigo-300"
                      : isSelected
                        ? "border-emerald-500 bg-emerald-50/55 ring-4 ring-emerald-500/12"
                        : "border-slate-200 bg-white hover:border-emerald-300"
                  }`}
                >
                  {/* Input port anchor */}
                  <span
                    aria-hidden="true"
                    className={`absolute -left-[5px] top-1/2 h-2.5 w-2.5 -translate-y-1/2 rounded-full border-2 border-white shadow-2xs ${
                      isRemote ? "bg-indigo-500" : "bg-emerald-500"
                    }`}
                  />

                  <div className="flex items-center justify-between gap-1.5">
                    <span
                      className={`inline-flex items-center gap-1 font-mono text-[9.5px] font-semibold uppercase ${
                        isRemote ? "text-indigo-700" : "text-emerald-700"
                      }`}
                    >
                      {isRemote ? (
                        <Globe className="h-3 w-3 shrink-0" aria-hidden="true" />
                      ) : (
                        <GitBranch className="h-3 w-3 shrink-0" aria-hidden="true" />
                      )}
                      {isRemote ? "Remote Part" : "Sub-Part"}
                    </span>
                    {isRemote ? (
                      <span className="rounded bg-indigo-50 px-1.5 py-0.5 font-mono text-[9px] font-medium text-indigo-700">
                        {part.accessMode}
                      </span>
                    ) : isHardware ? (
                      <span className="font-mono text-[9.5px] text-slate-400">
                        {part.tickRateHz} Hz
                      </span>
                    ) : (
                      <span className="rounded bg-emerald-50 px-1.5 py-0.5 font-mono text-[9px] font-medium text-emerald-700">
                        Auto-Sim
                      </span>
                    )}
                  </div>

                  <div className="min-w-0">
                    <p
                      title={part.name}
                      className="truncate text-[11.5px] font-semibold text-slate-900"
                    >
                      {part.name}
                    </p>
                    <p
                      title={subtitle}
                      className="mt-0.5 truncate font-mono text-[10px] text-slate-500"
                    >
                      {subtitle}
                    </p>
                  </div>
                </button>
              </div>
            );
          })}

          {/* Inline "+ Add Sub / Remote Part" Canvas Trigger (stays in Connection!) */}
          <div
            style={{
              position: "absolute",
              left: PARTS_X,
              top: partsStartY + attachedParts.length * (PART_CARD_H + PART_GAP),
              width: PARTS_W,
              height: ADD_PART_H,
            }}
          >
            <button
              type="button"
              onClick={() => onSelectNode("add_part")}
              className={`flex h-full w-full items-center justify-center gap-1.5 rounded-2xl border border-dashed px-3 text-[11px] font-semibold transition ${
                selectedNode === "add_part"
                  ? "border-blue-500 bg-blue-50/70 text-blue-700 ring-4 ring-blue-500/10"
                  : "border-slate-300 bg-slate-50/85 text-slate-600 hover:border-blue-400 hover:bg-blue-50/40 hover:text-blue-700"
              }`}
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Add Sub / Remote Part
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
