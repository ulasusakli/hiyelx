import { useRef, useState } from "react";
import { Building2, Cpu, FileCode2, Server, Upload, Users, X } from "lucide-react";
import type { PhysicsEngine } from "@hiyelx/config-engine";
import { STARTER_TEMPLATES, type StarterTemplate } from "@hiyelx/project-engine";
import {
  slugifyName,
  type LocationNode,
  type MachineComputeTarget,
  type Workspace,
} from "@hiyelx/workspace-engine";

export interface CreateMachineInput {
  readonly workspaceId: string;
  readonly locationId: string;
  readonly machineName: string;
  readonly computeTarget?: MachineComputeTarget;
  readonly physicsEngine?: PhysicsEngine;
}

type CreationMode = "provision" | "import";

const COMPUTE_TARGETS: readonly {
  readonly id: MachineComputeTarget;
  readonly label: string;
  readonly arch: string;
  readonly detail: string;
}[] = [
  {
    id: "local-sim",
    label: "Local Simulation Host",
    arch: "127.0.0.1 · SIM",
    detail: "Instant 3D twin & Python SDK loopback on this workstation.",
  },
  {
    id: "jetson-orin",
    label: "NVIDIA Jetson Orin",
    arch: "AARCH64 · EDGE",
    detail: "Physical robot controller running HIYELX Edge Agent over Linux.",
  },
  {
    id: "linux-edge",
    label: "Industrial Linux Edge",
    arch: "X86_64 · CAN/ETH",
    detail: "x86_64 workcell IPC connected to fieldbus actuators & cameras.",
  },
];

/**
 * Hardware-grade Machine Provisioning modal:
 * 1. Provision Host (Workspace, Team, Machine Name, Compute Target, Simulation Engine)
 * 2. Import YAML (Upload existing robot.yaml)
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
  onCreateFromStarter,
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
  const [mode, setMode] = useState<CreationMode>("provision");
  const [workspaceId, setWorkspaceId] = useState(activeWorkspaceId);
  const [locationId, setLocationId] = useState(defaultLocationId);
  const [machineName, setMachineName] = useState("");
  const [computeTarget, setComputeTarget] = useState<MachineComputeTarget>("local-sim");
  const [physicsEngine, setPhysicsEngine] = useState<PhysicsEngine>("kinematic");
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  if (!open) return null;

  const effectiveWorkspaceId =
    workspaces.find((w) => w.id === workspaceId)?.id ?? activeWorkspaceId;
  const wsLocations = locations.filter((l) => l.workspaceId === effectiveWorkspaceId);
  const effectiveLocationId =
    wsLocations.find((l) => l.id === locationId)?.id ??
    wsLocations.find((l) => l.id === defaultLocationId)?.id ??
    wsLocations[0]?.id ??
    "";
  const derivedSlug = slugifyName(machineName || "cell-01-manipulator");
  const supportsImportTab = Boolean(onImportYaml || onCreateFromStarter);

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const cleanName = machineName.trim();
    if (!cleanName || !effectiveLocationId) return;
    onCreateMachine({
      workspaceId: effectiveWorkspaceId,
      locationId: effectiveLocationId,
      machineName: cleanName,
      computeTarget,
      physicsEngine,
    });
    setMachineName("");
    setMode("provision");
    onClose();
  }

  async function handleYamlFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !onImportYaml) return;
    const text = await file.text();
    const baseName = file.name.replace(/\.ya?ml$/i, "") || "Imported Machine";
    onImportYaml(baseName, text);
    setMode("provision");
    onClose();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-[2px]">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Create New Machine"
        className="w-full max-w-[540px] overflow-hidden rounded-xl border border-[#d6dae0] bg-white text-[#111317] shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#eceef1] bg-[#fafafa] px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#111317] text-white">
              <Server className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-[#111317]">Provision New Machine</h2>
              <p className="font-mono text-[10.5px] text-slate-500">
                HOST IDENTITY · COMPUTE TARGET · ROBOT BINDING READY
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close new machine modal"
            onClick={() => {
              setMode("provision");
              onClose();
            }}
            className="rounded-md p-1.5 text-slate-400 transition hover:bg-[#eef0f3] hover:text-[#111317]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Mode Switcher */}
        {supportsImportTab && (
          <div className="border-b border-[#eceef1] px-6 py-2.5">
            <div
              role="tablist"
              aria-label="Machine creation mode"
              className="grid grid-cols-2 gap-1 rounded-lg bg-[#f4f5f6] p-0.5"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mode === "provision"}
                onClick={() => setMode("provision")}
                className={`inline-flex items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                  mode === "provision"
                    ? "bg-white text-[#111317] shadow-2xs"
                    : "text-slate-500 hover:text-[#111317]"
                }`}
              >
                <Cpu className="h-3.5 w-3.5" aria-hidden="true" />
                Provision Host
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === "import"}
                onClick={() => setMode("import")}
                className={`inline-flex items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                  mode === "import"
                    ? "bg-white text-[#111317] shadow-2xs"
                    : "text-slate-500 hover:text-[#111317]"
                }`}
              >
                <FileCode2 className="h-3.5 w-3.5" aria-hidden="true" />
                Import YAML / Starter
              </button>
            </div>
          </div>
        )}

        {mode === "provision" ? (
          <form onSubmit={handleSubmit} className="space-y-4 p-6">
            {/* Row 1: Workspace & Team Boundary */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="new-machine-workspace"
                  className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-700"
                >
                  <Building2 className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                  Workspace (Organization)
                </label>
                <select
                  id="new-machine-workspace"
                  value={effectiveWorkspaceId}
                  onChange={(event) => {
                    setWorkspaceId(event.target.value);
                    setLocationId("");
                  }}
                  className="mt-1.5 w-full rounded-lg border border-[#d6dae0] bg-[#fafafa] px-3 py-2 text-xs font-medium text-[#111317] outline-none focus:border-[#111317] focus:bg-white"
                >
                  {workspaces.map((ws) => (
                    <option key={ws.id} value={ws.id}>
                      {ws.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="new-machine-location"
                  className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-700"
                >
                  <Users className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                  Location (Team)
                </label>
                <select
                  id="new-machine-location"
                  value={effectiveLocationId}
                  onChange={(event) => setLocationId(event.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-[#d6dae0] bg-[#fafafa] px-3 py-2 text-xs font-medium text-[#111317] outline-none focus:border-[#111317] focus:bg-white"
                >
                  {wsLocations.map((loc) => (
                    <option key={loc.id} value={loc.id}>
                      {loc.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Row 2: Machine Name & Generated Hardware Identifiers */}
            <div>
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
                className="mt-1.5 w-full rounded-lg border border-[#d6dae0] bg-[#fafafa] px-3 py-2 text-xs font-medium text-[#111317] outline-none transition focus:border-[#111317] focus:bg-white"
              />
              <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border border-[#eceef1] bg-[#fafafa] px-3 py-1.5 font-mono text-[10px] text-slate-500">
                <span>
                  ID: <strong className="text-[#111317]">{derivedSlug}</strong>
                </span>
                <span>
                  HOST: <strong className="text-[#111317]">{derivedSlug}.local</strong>
                </span>
              </div>
            </div>

            {/* Row 3: Target Compute Host */}
            <div>
              <span className="block text-[11px] font-semibold text-slate-700">
                Target Compute Host
              </span>
              <div
                role="radiogroup"
                aria-label="Target compute host"
                className="mt-1.5 grid grid-cols-1 gap-2 sm:grid-cols-3"
              >
                {COMPUTE_TARGETS.map((target) => {
                  const selected = computeTarget === target.id;
                  return (
                    <button
                      key={target.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => setComputeTarget(target.id)}
                      className={`rounded-lg border p-2.5 text-left transition ${
                        selected
                          ? "border-[#111317] bg-[#fafafa] ring-1 ring-[#111317]"
                          : "border-[#e2e5e9] bg-white hover:border-slate-400"
                      }`}
                    >
                      <p className="text-[11px] font-semibold text-[#111317]">{target.label}</p>
                      <p className="mt-0.5 font-mono text-[9.5px] font-semibold text-slate-400">
                        {target.arch}
                      </p>
                      <p className="mt-1 text-[10px] leading-snug text-slate-500">
                        {target.detail}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Row 4: Simulation Engine */}
            <div className="flex items-center justify-between gap-3 rounded-lg border border-[#eceef1] bg-[#fafafa] px-3.5 py-2.5">
              <div>
                <p className="text-[11px] font-semibold text-[#111317]">Simulation Engine</p>
                <p className="text-[10.5px] text-slate-500">
                  Bind your HIYELX robot platform inside Configure right after provisioning.
                </p>
              </div>
              <div
                role="radiogroup"
                aria-label="Machine simulation engine"
                className="inline-flex shrink-0 rounded-lg border border-[#d6dae0] bg-white p-0.5 font-mono text-[10.5px]"
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={physicsEngine === "kinematic"}
                  onClick={() => setPhysicsEngine("kinematic")}
                  className={`rounded-md px-2.5 py-1 font-semibold transition ${
                    physicsEngine === "kinematic"
                      ? "bg-[#111317] text-white"
                      : "text-slate-600 hover:text-[#111317]"
                  }`}
                >
                  Pulse · 50Hz
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={physicsEngine === "mujoco"}
                  onClick={() => setPhysicsEngine("mujoco")}
                  className={`rounded-md px-2.5 py-1 font-semibold transition ${
                    physicsEngine === "mujoco"
                      ? "bg-[#111317] text-white"
                      : "text-slate-600 hover:text-[#111317]"
                  }`}
                >
                  Forge · 500Hz
                </button>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-[#eceef1] pt-4">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-[#d6dae0] bg-white px-4 py-2 text-xs font-medium text-slate-600 transition hover:bg-[#f4f5f6]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!machineName.trim() || !effectiveLocationId}
                className="rounded-lg bg-[#111317] px-4 py-2 text-xs font-semibold text-white transition hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-400"
              >
                Create Machine
              </button>
            </div>
          </form>
        ) : (
          <div className="space-y-4 p-6">
            {onImportYaml && (
              <div className="rounded-xl border border-dashed border-[#cbd0d8] bg-[#fafafa] p-5 text-center">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".yaml,.yml"
                  aria-label="Upload robot.yaml file"
                  className="hidden"
                  onChange={(event) => {
                    void handleYamlFileChange(event);
                  }}
                />
                <p className="text-xs font-semibold text-[#111317]">
                  Import existing <span className="font-mono">robot.yaml</span>
                </p>
                <p className="mt-1 text-[11px] text-slate-500">
                  Provision a machine directly from a local configuration file.
                </p>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-[#111317] px-4 py-2 text-xs font-semibold text-white transition hover:bg-slate-800"
                >
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  Choose YAML File
                </button>
              </div>
            )}

            {onCreateFromStarter && (
              <div className="space-y-2">
                <p className="font-mono text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
                  Minimal Reference Configs
                </p>
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  {STARTER_TEMPLATES.map((template) => (
                    <button
                      key={template}
                      type="button"
                      onClick={() => {
                        onCreateFromStarter(template);
                        setMode("provision");
                        onClose();
                      }}
                      className="flex items-center justify-between rounded-lg border border-[#e2e5e9] bg-white px-3 py-2 text-left font-mono text-[11px] font-medium text-slate-700 transition hover:border-[#111317] hover:text-[#111317]"
                    >
                      <span>+ {template}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="flex justify-end border-t border-[#eceef1] pt-4">
              <button
                type="button"
                onClick={() => {
                  setMode("provision");
                  onClose();
                }}
                className="rounded-lg border border-[#d6dae0] bg-white px-4 py-2 text-xs font-medium text-slate-600 transition hover:bg-[#f4f5f6]"
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
