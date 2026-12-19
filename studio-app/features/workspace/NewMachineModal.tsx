import { useRef, useState } from "react";
import {
  BadgeCheck,
  Box,
  Building2,
  Cpu,
  Laptop,
  Lock,
  Server,
  Upload,
  Users,
} from "lucide-react";
import type { StarterTemplate } from "@hiyelx/project-engine";
import { studioButtonClass, studioCardClass, StudioModalShell } from "@hiyelx/ui";
import {
  HIYELX_ROBOT_TEMPLATES,
  type LocationNode,
  type MachineComputeTarget,
  type Workspace,
} from "@hiyelx/workspace-engine";
import {
  RobotPlatformMotionPreview,
  RobotPlatformThumb,
} from "../configuration/RobotPlatformMotionPreview.tsx";
import { findEnvironmentTemplate } from "../simulation/sceneTypes.ts";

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
  const derivedEndpoint = "127.0.0.1";
  const inheritedEngineLabel =
    activeWs?.defaultPhysicsEngine === "mujoco"
      ? "HIYELX Forge · 500 Hz"
      : "HIYELX Pulse · 50 Hz";
  const flagshipPlatforms = HIYELX_ROBOT_TEMPLATES.filter((t) => t.designRef !== null);
  const selectedTemplate =
    flagshipPlatforms.find((t) => t.id === robotTemplateId) ?? null;
  const selectedEnvName = selectedTemplate
    ? (findEnvironmentTemplate(selectedTemplate.recommendedEnvTemplateId)?.name ?? null)
    : null;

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
    <StudioModalShell
      open={open}
      ariaLabel="Create New Machine"
      title="New Machine"
      subtitle="Select a robot platform, assign your local compute host, and connect."
      icon={<Server className="h-4 w-4" aria-hidden="true" />}
      closeLabel="Close new machine modal"
      maxWidthClass="max-w-5xl"
      heightClass="max-h-[92vh]"
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <div className="grid min-h-0 flex-1 grid-cols-1 divide-y divide-[#e2e5e9] overflow-y-auto lg:grid-cols-12 lg:divide-x lg:divide-y-0 lg:overflow-hidden">
          <div className="space-y-4 px-6 py-5 lg:col-span-7 lg:overflow-y-auto">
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
                      className={`flex items-center gap-2.5 rounded-xl border px-3 py-2 text-left transition ${
                        selected
                          ? "border-[#111317] bg-[#fafafa] ring-1 ring-[#111317]"
                          : "border-[#e2e5e9] bg-white hover:border-slate-400"
                      }`}
                    >
                      <RobotPlatformThumb templateId={tpl.id} className="h-10 w-10" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="inline-flex min-w-0 items-center gap-1 truncate text-xs font-semibold text-[#111317]">
                            <span className="truncate">{tpl.name}</span>
                            <BadgeCheck
                              className="h-3.5 w-3.5 shrink-0 text-emerald-600"
                              aria-hidden="true"
                            />
                          </span>
                          <span className="shrink-0 font-mono text-[9.5px] font-semibold text-slate-500">
                            {tpl.dofCount}-DOF
                          </span>
                        </div>
                        <p className="mt-0.5 truncate font-mono text-[9.5px] text-slate-500">
                          {shortPlatformSpec(tpl.id)}
                        </p>
                      </div>
                    </button>
                  );
                })}

                <button
                  type="button"
                  role="radio"
                  aria-checked={robotTemplateId === null}
                  onClick={() => setRobotTemplateId(null)}
                  className={`flex items-center gap-2.5 rounded-xl border border-dashed px-3 py-2 text-left transition ${
                    robotTemplateId === null
                      ? "border-[#111317] bg-[#fafafa] ring-1 ring-[#111317]"
                      : "border-[#d6dae0] bg-white hover:border-slate-400"
                  }`}
                >
                  <RobotPlatformThumb templateId={null} className="h-10 w-10" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="truncate text-xs font-semibold text-[#111317]">
                        Blank Machine (Custom)
                      </span>
                      <span className="shrink-0 font-mono text-[9.5px] text-slate-400">0-DOF</span>
                    </div>
                    <p className="mt-0.5 truncate font-mono text-[9.5px] text-slate-500">
                      Start empty for robot.yaml or URDF
                    </p>
                  </div>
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
                  const locked = target.id === "edge-hardware";
                  const selected = !locked && computeTarget === target.id;
                  const Icon = target.icon;
                  return (
                    <button
                      key={target.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      aria-disabled={locked}
                      disabled={locked}
                      title={
                        locked
                          ? "Edge Hardware is locked during Pre-Seed. Run locally on 127.0.0.1."
                          : undefined
                      }
                      onClick={() => {
                        if (!locked) setComputeTarget(target.id);
                      }}
                      className={`rounded-lg border p-3 text-left transition ${
                        locked
                          ? "cursor-not-allowed border-dashed border-[#d6dae0] bg-[#f8f9fa] opacity-65"
                          : selected
                            ? "border-[#111317] bg-[#fafafa] ring-1 ring-[#111317]"
                            : "border-[#e2e5e9] bg-white hover:border-slate-400"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#111317]">
                          <Icon className="h-3.5 w-3.5 text-slate-600" aria-hidden="true" />
                          {target.label}
                          {locked && (
                            <Lock className="h-3 w-3 text-slate-400" aria-hidden="true" />
                          )}
                        </span>
                        <span
                          className={`rounded px-1.5 py-0.5 font-mono text-[9px] font-semibold ${
                            locked
                              ? "bg-slate-200/80 text-slate-500"
                              : selected
                                ? "bg-[#111317] text-white"
                                : "bg-[#f4f5f6] text-slate-500"
                          }`}
                        >
                          {locked ? "LOCKED · PRE-SEED" : target.endpointHint}
                        </span>
                      </div>
                      <p className="mt-1 text-[10.5px] leading-relaxed text-slate-500">
                        {locked
                          ? "Available post Pre-Seed. During Pre-Seed all machines run locally on 127.0.0.1."
                          : target.detail}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Right Column: Light-Mode 3D Studio Preview */}
          <div className="flex flex-col justify-between gap-3 bg-[#f4f5f6] p-5 lg:col-span-5 lg:overflow-y-auto">
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[10px] font-semibold tracking-wider text-slate-500 uppercase">
                  3D Studio Preview
                </span>
                <span className="rounded-md border border-[#d6dae0] bg-white px-2 py-0.5 font-mono text-[9.5px] font-medium text-slate-600">
                  Real-Time PBR
                </span>
              </div>
              <RobotPlatformMotionPreview
                template={selectedTemplate}
                recommendedEnvName={selectedEnvName}
                showSpecs
              />
              {selectedTemplate ? (
                <div className={studioCardClass(false, "p-3")}>
                  <p className="text-[11px] leading-relaxed text-slate-600">
                    {selectedTemplate.summary}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1.5 font-mono text-[9.5px] text-slate-600">
                    <span className="rounded-md border border-[#eceef1] bg-[#fafafa] px-1.5 py-0.5">
                      {selectedTemplate.components.length} bundled HAL nodes
                    </span>
                    {selectedTemplate.designRef && (
                      <span className="truncate rounded-md border border-blue-200 bg-blue-50 px-1.5 py-0.5 text-blue-700">
                        {selectedTemplate.designRef}
                      </span>
                    )}
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-[#cfd5dd] bg-white p-3 text-[11px] leading-relaxed text-slate-600">
                  Starts with an empty <span className="font-mono text-[#111317]">robot.yaml</span>.
                  Add a HIYELX design or paste/upload a custom URDF anytime via{" "}
                  <strong className="text-[#111317]">Configure → Add Registry</strong>.
                </div>
              )}
            </div>
            <p className="font-mono text-[9.5px] text-slate-400">
              Local-first runtime · Zero cloud dependency · Switch platform anytime
            </p>
          </div>
          </div>

          {/* Footer: Secondary YAML Import + Primary Create Machine */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#e2e5e9] bg-[#fafafa] px-5 py-3">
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
                    className={studioButtonClass("secondary", "sm")}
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
                className={studioButtonClass("secondary", "sm")}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!machineName.trim() || !effectiveLocationId}
                className={studioButtonClass("primary", "sm", "font-semibold")}
              >
                Create Machine
              </button>
            </div>
          </div>
        </form>
    </StudioModalShell>
  );
}
