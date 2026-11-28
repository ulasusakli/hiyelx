import { useState } from "react";
import { Blocks, Cpu, Globe, Plus, Server, Trash2 } from "lucide-react";
import {
  slugifyName,
  type MachineFleetRecord,
  type MachinePart,
  type PartRole,
} from "@hiyelx/workspace-engine";

function roleBadgeStyle(role: PartRole): string {
  if (role === "main") return "bg-blue-600 text-white";
  if (role === "sub_part") return "bg-slate-800 text-white";
  return "bg-emerald-600 text-white";
}

function roleLabel(role: PartRole): string {
  if (role === "main") return "MAIN";
  if (role === "sub_part") return "SUB";
  return "REMOTE";
}

export function PartTreeBar({
  machine,
  locationBreadcrumb,
  onSelectPart,
  onAddPart,
  onRemovePart,
  onOpenFragments,
}: {
  readonly machine: MachineFleetRecord;
  readonly locationBreadcrumb: string;
  readonly onSelectPart: (partId: string) => void;
  readonly onAddPart: (part: MachinePart) => void;
  readonly onRemovePart: (partId: string) => void;
  readonly onOpenFragments: () => void;
}) {
  const [adding, setAdding] = useState(false);
  const [partName, setPartName] = useState("");
  const [partRole, setPartRole] = useState<"sub_part" | "remote_part">("sub_part");
  const [hostOrRemote, setHostOrRemote] = useState("edge-node-02.local");
  const [prefix, setPrefix] = useState("edge");

  const activePart =
    machine.parts.find((p) => p.id === machine.activePartId) ?? machine.parts[0]!;
  const mainPartId = machine.parts.find((p) => p.role === "main")?.id ?? "main-controller";

  function handleAddSubmit(event: React.FormEvent) {
    event.preventDefault();
    const cleanName = partName.trim();
    if (!cleanName) return;
    const baseId = slugifyName(cleanName);
    const existingIds = new Set(machine.parts.map((p) => p.id));
    let id = baseId;
    let suffix = 2;
    while (existingIds.has(id)) {
      id = `${baseId}-${suffix}`;
      suffix += 1;
    }

    const created: MachinePart =
      partRole === "sub_part"
        ? {
            id,
            name: cleanName,
            role: "sub_part",
            parentPartId: mainPartId,
            host: hostOrRemote.trim() || `${id}.local`,
            remoteMachineRef: null,
            accessMode: "read_write",
            prefix: prefix.trim(),
            status: "simulated",
            tickRateHz: 30,
            heartbeatTimeoutMs: 750,
            fragmentAttachments: [],
          }
        : {
            id,
            name: cleanName,
            role: "remote_part",
            parentPartId: null,
            host: `${id}.local`,
            remoteMachineRef: hostOrRemote.trim() || "production/shared-vision-hub",
            accessMode: "read_only",
            prefix: prefix.trim() || "remote",
            status: "online",
            tickRateHz: 20,
            heartbeatTimeoutMs: 1000,
            fragmentAttachments: [],
          };

    onAddPart(created);
    setPartName("");
    setAdding(false);
  }

  return (
    <div
      aria-label="Machine Multi-Part Tree Bar"
      className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/70 bg-slate-50/90 px-5 py-1.5 text-xs"
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="mr-1 font-mono text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
          Parts ({machine.parts.length})
        </span>

        {machine.parts.map((part) => {
          const active = part.id === activePart.id;
          return (
            <div key={part.id} className="inline-flex items-center">
              <button
                type="button"
                aria-pressed={active}
                onClick={() => onSelectPart(part.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
                  active
                    ? "border-blue-300 bg-white text-slate-950 shadow-2xs"
                    : "border-transparent bg-transparent text-slate-600 hover:border-slate-200 hover:bg-white/70"
                }`}
              >
                <span
                  className={`rounded px-1 py-0.5 font-mono text-[8.5px] font-bold ${roleBadgeStyle(part.role)}`}
                >
                  {roleLabel(part.role)}
                </span>
                {part.role === "remote_part" ? (
                  <Globe className="h-3 w-3 text-emerald-600" aria-hidden="true" />
                ) : part.role === "sub_part" ? (
                  <Server className="h-3 w-3 text-slate-500" aria-hidden="true" />
                ) : (
                  <Cpu className="h-3 w-3 text-blue-600" aria-hidden="true" />
                )}
                <span>{part.name}</span>
                {part.fragmentAttachments.length > 0 && (
                  <span className="font-mono text-[9.5px] text-blue-600">
                    +{part.fragmentAttachments.length}f
                  </span>
                )}
              </button>
              {part.role !== "main" && (
                <button
                  type="button"
                  aria-label={`Remove part ${part.name}`}
                  onClick={() => onRemovePart(part.id)}
                  className="ml-0.5 rounded p-1 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                >
                  <Trash2 className="h-3 w-3" aria-hidden="true" />
                </button>
              )}
            </div>
          );
        })}

        <button
          type="button"
          onClick={() => setAdding((prev) => !prev)}
          className="inline-flex items-center gap-1 rounded-lg border border-dashed border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 transition hover:border-blue-400 hover:text-blue-700"
        >
          <Plus className="h-3 w-3" aria-hidden="true" />
          Add Part
        </button>

        <button
          type="button"
          onClick={onOpenFragments}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 transition hover:border-blue-300 hover:text-blue-700"
        >
          <Blocks className="h-3 w-3 text-blue-600" aria-hidden="true" />
          Attach Fragment
        </button>
      </div>

      <div className="flex items-center gap-2 font-mono text-[10px] text-slate-500">
        <span>{locationBreadcrumb}</span>
        <span>·</span>
        <span>
          {activePart.role === "remote_part"
            ? `remote=${activePart.remoteMachineRef} (${activePart.accessMode})`
            : `host=${activePart.host} · ${activePart.tickRateHz} Hz`}
        </span>
      </div>

      {adding && (
        <form
          onSubmit={handleAddSubmit}
          className="mt-1 flex w-full flex-wrap items-center gap-2 rounded-xl border border-blue-200 bg-white p-2.5 shadow-xs"
        >
          <select
            aria-label="New part role"
            value={partRole}
            onChange={(event) => {
              const nextRole = event.target.value as "sub_part" | "remote_part";
              setPartRole(nextRole);
              setHostOrRemote(
                nextRole === "sub_part"
                  ? "jetson-edge-02.local"
                  : "production/bursa-factory/overhead-hub",
              );
            }}
            className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-medium text-slate-800"
          >
            <option value="sub_part">Sub-Part (Fault-Isolated Edge Node)</option>
            <option value="remote_part">Remote Part (Shared Machine Resource)</option>
          </select>

          <input
            type="text"
            aria-label="Part name"
            value={partName}
            onChange={(event) => setPartName(event.target.value)}
            placeholder={partRole === "sub_part" ? "e.g. Force Sensor MCU" : "e.g. Cell Lidar Hub"}
            className="min-w-[180px] flex-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs text-slate-900 outline-none focus:border-blue-500 focus:bg-white"
          />

          <input
            type="text"
            aria-label="Part host or remote machine"
            value={hostOrRemote}
            onChange={(event) => setHostOrRemote(event.target.value)}
            placeholder={partRole === "sub_part" ? "hostname.local" : "site/machine-id"}
            className="min-w-[190px] rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono text-[11px] text-slate-900 outline-none focus:border-blue-500 focus:bg-white"
          />

          <input
            type="text"
            aria-label="Part namespace prefix"
            value={prefix}
            onChange={(event) => setPrefix(event.target.value)}
            placeholder="prefix"
            className="w-24 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-[11px] text-slate-900 outline-none focus:border-blue-500 focus:bg-white"
          />

          <button
            type="submit"
            className="rounded-lg bg-slate-900 px-3 py-1 text-xs font-semibold text-white hover:bg-slate-800"
          >
            Save Part
          </button>
          <button
            type="button"
            onClick={() => setAdding(false)}
            className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs text-slate-600 hover:bg-slate-50"
          >
            Cancel
          </button>
        </form>
      )}
    </div>
  );
}
