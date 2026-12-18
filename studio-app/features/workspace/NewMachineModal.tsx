import { useRef, useState } from "react";
import {
  BadgeCheck,
  Box,
  Building2,
  Cpu,
  Laptop,
  Server,
  Upload,
  Users,
  X,
} from "lucide-react";
import type { StarterTemplate } from "@hiyelx/project-engine";
import {
  HIYELX_ROBOT_TEMPLATES,
  slugifyName,
  type LocationNode,
  type MachineComputeTarget,
  type Workspace,
} from "@hiyelx/workspace-engine";

export interface CreateMachineInput {
  readonly workspaceId: string;
  readonly locationId: string;
  readonly machineName: string;
  readonly computeTarget: MachineComputeTarget;
  /** Selected HIYELX robot template ID, or null for an empty/blank machine. */
  readonly robotTemplateId: string | null;
}

const COMPUTE_TARGETS: readonly {
  readonly id: MachineComputeTarget;
  readonly label: string;
  readonly endpointHint: string;
  readonly detail: string;
  readonly icon: typeof Laptop;
}[] = [
  {
    id: "local-runtime",
    label: "Local Runtime",
    endpointHint: "127.0.0.1 · SIM / USB",
    detail: "Runs on this computer for instant 3D Operate, Python SDK loopback, or USB desktop arms.",
    icon: Laptop,
  },
  {
    id: "edge-hardware",
    label: "Edge Hardware",
    endpointHint: "LINUX / JETSON · AGENT",
    detail: "Connects to a physical robot computer (Jetson Orin, IPC, Raspberry Pi) via hiyelx-agent.",
    icon: Server,
  },
];

function shortPlatformSpec(templateId: string): string {
  const tpl = HIYELX_ROBOT_TEMPLATES.find((t) => t.id === templateId);
  const s = tpl?.mechanicalSpecs;
  if (!tpl || !s) return "Custom / Blank";
  if (tpl.id === "tpl-hiyelx-hera-m6") return `AMR + 6-DOF · ${s.reachMm} mm · ${s.maxSpeedMps} m/s`;
  if (tpl.id === "tpl-hiyelx-lagari-r2") return `Diff-Drive AMR · ${s.maxSpeedMps} m/s · ${s.payloadKg} kg`;
  if (tpl.id === "tpl-hiyelx-laocoon-b8") return `2×4-DOF Bimanual · ${s.reachMm} mm`;
  return `${tpl.dofCount}-DOF Arm · ${s.reachMm} mm · ${s.payloadKg} kg`;
}

/**
 * Single-flow Machine Creation modal:
 * 1. Machine Name & Team
 * 2. Robot Platform (5 Flagship HIYELX platforms or Blank)
 * 3. Compute Host (Local Runtime vs Edge Hardware — synced live with Configure -> Topology & Connect)
 * Simulation Engine is strictly inherited from Workspace Settings (Single Source of Truth).
 */
export function NewMachineModal({
  open,
  workspaces,
  activeWorkspaceId,
  locations,
  defaultLocationId,
  onClose,
  onCreateMachine,
  onImportYaml,
}: {
  readonly open: boolean;
  readonly workspaces: readonly Workspace[];
  readonly activeWorkspaceId: string;
  readonly locations: readonly LocationNode[];
  readonly defaultLocationId: string;
  readonly onClose: () => void;
  readonly onCreateMachine: (input: CreateMachineInput) => void;
  readonly onImportYaml?: (name: string, yamlText: string) => void;
  readonly onCreateFromStarter?: (template: StarterTemplate) => void;
}) {
  const [workspaceId, setWorkspaceId] = useState(activeWorkspaceId);
  const [locationId, setLocationId] = useState(defaultLocationId);
  const [machineName, setMachineName] = useState("");
  const [robotTemplateId, setRobotTemplateId] = useState<string | null>(
    HIYELX_ROBOT_TEMPLATES[0]?.id ?? "tpl-hiyelx-discobolus-a6",
  );
  const [computeTarget, setComputeTarget] = useState<MachineComputeTarget>("local-runtime");
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  if (!open) return null;

  const activeWs =
    workspaces.find((w) => w.id === workspaceId) ??
    workspaces.find((w) => w.id === activeWorkspaceId) ??
    workspaces[0];
  const effectiveWorkspaceId = activeWs?.id ?? activeWorkspaceId;
  const wsLocations = locations.filter((l) => l.workspaceId === effectiveWorkspaceId);
  const effectiveLocationId =
    wsLocations.find((l) => l.id === locationId)?.id ??
    wsLocations.find((l) => l.id === defaultLocationId)?.id ??
    wsLocations[0]?.id ??
    "";
  const derivedSlug = slugifyName(machineName || "cell-01-robot");
  const derivedEndpoint = computeTarget === "local-runtime" ? "127.0.0.1" : `${derivedSlug}.local`;
  const inheritedEngineLabel =
    activeWs?.defaultPhysicsEngine === "mujoco"
      ? "HIYELX Forge · 500 Hz"
      : "HIYELX Pulse · 50 Hz";
  const flagshipPlatforms = HIYELX_ROBOT_TEMPLATES.filter((t) => t.designRef !== null);

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const cleanName = machineName.trim();
    if (!cleanName || !effectiveLocationId) return;
    onCreateMachine({
      workspaceId: effectiveWorkspaceId,
      locationId: effectiveLocationId,
      machineName: cleanName,
      computeTarget,
      robotTemplateId,
    });
    setMachineName("");
    setRobotTemplateId(HIYELX_ROBOT_TEMPLATES[0]?.id ?? "tpl-hiyelx-discobolus-a6");
    setComputeTarget("local-runtime");
    onClose();
  }

  async function handleYamlFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !onImportYaml) return;
    const text = await file.text();
    const cleanName = file.name.replace(/\.(ya?ml|hiyelx)$/i, "") || "Imported Machine";
    onImportYaml(cleanName, text);
    onClose();
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Create New Machine"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-[2px]"
    >
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-[#d6dae0] bg-white shadow-2xl">
        {/* Top Hardware Header */}
        <div className="flex items-center justify-between border-b border-[#e2e5e9] bg-[#fafafa] px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#111317] text-white">
              <Server className="h-4.5 w-4.5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-[#111317]">New Machine</h2>
              <p className="font-mono text-[10.5px] text-slate-500">
                SELECT ROBOT PLATFORM · ASSIGN COMPUTE HOST · READY TO CONNECT
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close new machine modal"
            onClick={onClose}
            className="rounded-md p-1.5 text-slate-400 transition hover:bg-[#eef0f3] hover:text-[#111317]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Single-Flow Form */}
        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
            {/* Row 1: Machine Name + Team (+ Workspace if > 1) */}
            <div className={`grid grid-cols-1 gap-3 ${workspaces.length > 1 ? "sm:grid-cols-3" : "sm:grid-cols-2"}`}>
              <div className={workspaces.length > 1 ? "sm:col-span-1" : "sm:col-span-1"}>
                <label
                  htmlFor="new-machine-name"
                  className="block text-[11px] font-semibold text-slate-700"
                >
                  Machine Name
                </label>
                <input
                  id="new-machine-name"
                  type="text"
                  required
                  autoFocus
                  value={machineName}
                  onChange={(event) => setMachineName(event.target.value)}
                  placeholder="e.g. Assembly Cell 01"
                  className="mt-1.5 w-full rounded-lg border border-[#d6dae0] bg-[#fafafa] px-3 py-2 text-xs text-[#111317] outline-none placeholder:text-slate-400 focus:border-[#111317] focus:bg-white"
                />
              </div>

              <div>
                <label
                  htmlFor="new-machine-location"
                  className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-700"
                >
                  <Users className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                  Team
                </label>
                <select
                  id="new-machine-location"
                  value={effectiveLocationId}
                  onChange={(event) => setLocationId(event.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-[#d6dae0] bg-[#fafafa] px-3 py-2 text-xs text-[#111317] outline-none focus:border-[#111317] focus:bg-white"
                >
                  {wsLocations.map((loc) => (
                    <option key={loc.id} value={loc.id}>
                      {loc.name}
                    </option>
                  ))}
                </select>
              </div>

              {workspaces.length > 1 && (
                <div>
                  <label
                    htmlFor="new-machine-workspace"
                    className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-700"
                  >
                    <Building2 className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                    Workspace
                  </label>
                  <select
                    id="new-machine-workspace"
                    value={effectiveWorkspaceId}
                    onChange={(event) => {
                      const nextWs = event.target.value;
                      setWorkspaceId(nextWs);
                      const firstLoc = locations.find((l) => l.workspaceId === nextWs);
                      if (firstLoc) setLocationId(firstLoc.id);
                    }}
                    className="mt-1.5 w-full rounded-lg border border-[#d6dae0] bg-[#fafafa] px-3 py-2 text-xs text-[#111317] outline-none focus:border-[#111317] focus:bg-white"
                  >
                    {workspaces.map((ws) => (
                      <option key={ws.id} value={ws.id}>
                        {ws.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            {/* Derived Hardware Spec Strip */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#eceef1] bg-[#fafafa] px-3 py-2 font-mono text-[10.5px] text-slate-500">
              <span>
                HOST: <strong className="text-[#111317]">{derivedEndpoint}</strong>
              </span>
              <span>
                ENGINE:{" "}
                <strong className="text-[#111317]">{inheritedEngineLabel}</strong>{" "}
                <span className="text-slate-400">(Workspace)</span>
              </span>
            </div>

            {/* Row 2: Robot Platform Selection (5 HIYELX Robots + Blank) */}
            <div>
              <div className="flex items-center justify-between gap-2">
                <p className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-700">
                  <Box className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                  Robot Platform
                </p>
                <span className="font-mono text-[10px] text-slate-400">
                  Can be changed anytime via Configure → Registry
                </span>
              </div>
              <div
                role="radiogroup"
                aria-label="Robot platform selection"
                className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2"
              >
                {flagshipPlatforms.map((tpl) => {
                  const selected = robotTemplateId === tpl.id;
                  return (
                    <button
                      key={tpl.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => setRobotTemplateId(tpl.id)}
                      className={`flex flex-col rounded-lg border px-3 py-2.5 text-left transition ${
                        selected
                          ? "border-[#111317] bg-[#fafafa] ring-1 ring-[#111317]"
                          : "border-[#e2e5e9] bg-white hover:border-slate-400"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#111317]">
                          {tpl.name}
                          <BadgeCheck
                            className="h-3.5 w-3.5 shrink-0 text-emerald-600"
                            aria-hidden="true"
                          />
                        </span>
                        <span className="font-mono text-[9.5px] font-semibold text-slate-500">
                          {tpl.dofCount}-DOF
                        </span>
                      </div>
                      <p className="mt-0.5 font-mono text-[10px] text-slate-500">
                        {shortPlatformSpec(tpl.id)}
                      </p>
                    </button>
                  );
                })}

                <button
                  type="button"
                  role="radio"
                  aria-checked={robotTemplateId === null}
                  onClick={() => setRobotTemplateId(null)}
                  className={`flex flex-col rounded-lg border border-dashed px-3 py-2.5 text-left transition ${
                    robotTemplateId === null
                      ? "border-[#111317] bg-[#fafafa] ring-1 ring-[#111317]"
                      : "border-[#d6dae0] bg-white hover:border-slate-400"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#111317]">
                      Blank Machine (Custom)
                    </span>
                    <span className="font-mono text-[9.5px] text-slate-400">0-DOF</span>
                  </div>
                  <p className="mt-0.5 font-mono text-[10px] text-slate-500">
                    Start empty for custom URDF or manual HAL setup
                  </p>
                </button>
              </div>
            </div>

            {/* Row 3: Compute Host (2 Clear Standard Modes) */}
            <div>
              <div className="flex items-center justify-between gap-2">
                <p className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-700">
                  <Cpu className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                  Compute Host
                </p>
                <span className="font-mono text-[10px] text-slate-400">
                  Synced with Configure → Topology &amp; Connect
                </span>
              </div>
              <div
                role="radiogroup"
                aria-label="Compute host target"
                className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2"
              >
                {COMPUTE_TARGETS.map((target) => {
                  const selected = computeTarget === target.id;
                  const Icon = target.icon;
                  return (
                    <button
                      key={target.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => setComputeTarget(target.id)}
                      className={`rounded-lg border p-3 text-left transition ${
                        selected
                          ? "border-[#111317] bg-[#fafafa] ring-1 ring-[#111317]"
                          : "border-[#e2e5e9] bg-white hover:border-slate-400"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#111317]">
                          <Icon className="h-3.5 w-3.5 text-slate-600" aria-hidden="true" />
                          {target.label}
                        </span>
                        <span
                          className={`rounded px-1.5 py-0.5 font-mono text-[9px] font-semibold ${
                            selected ? "bg-[#111317] text-white" : "bg-[#f4f5f6] text-slate-500"
                          }`}
                        >
                          {target.endpointHint}
                        </span>
                      </div>
                      <p className="mt-1 text-[10.5px] leading-relaxed text-slate-500">
                        {target.detail}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Footer: Secondary YAML Import + Primary Create Machine */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#e2e5e9] bg-[#fafafa] px-6 py-3.5">
            <div>
              {onImportYaml && (
                <>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".yaml,.yml"
                    onChange={(event) => void handleYamlFileChange(event)}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#d6dae0] bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:border-[#111317] hover:text-[#111317]"
                  >
                    <Upload className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                    Import robot.yaml
                  </button>
                </>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-[#d6dae0] bg-white px-3.5 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-[#f4f5f6]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!machineName.trim() || !effectiveLocationId}
                className="rounded-lg bg-[#111317] px-4 py-1.5 text-xs font-semibold text-white transition hover:bg-slate-800 disabled:bg-slate-300"
              >
                Create Machine
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
