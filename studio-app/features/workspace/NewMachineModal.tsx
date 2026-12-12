import { useState } from "react";
import { Building2, Cpu, Users, X } from "lucide-react";
import {
  slugifyName,
  type LocationNode,
  type Workspace,
} from "@hiyelx/workspace-engine";

export interface CreateMachineInput {
  readonly workspaceId: string;
  readonly locationId: string;
  readonly machineName: string;
}

/**
 * Clean 3-field New Machine modal:
 * 1. Workspace (Organization)
 * 2. Location (Team)
 * 3. Machine Name
 *
 * Zero template selection at creation time — every HIYELX machine is created bespoke
 * and configured inside Machine Configuration (Connection / Builder / Code).
 */
export function NewMachineModal({
  open,
  workspaces,
  activeWorkspaceId,
  locations,
  defaultLocationId,
  onClose,
  onCreateMachine,
}: {
  readonly open: boolean;
  readonly workspaces: readonly Workspace[];
  readonly activeWorkspaceId: string;
  readonly locations: readonly LocationNode[];
  readonly defaultLocationId: string;
  readonly onClose: () => void;
  readonly onCreateMachine: (input: CreateMachineInput) => void;
}) {
  const [workspaceId, setWorkspaceId] = useState(activeWorkspaceId);
  const [locationId, setLocationId] = useState(defaultLocationId);
  const [machineName, setMachineName] = useState("");

  if (!open) return null;

  const effectiveWorkspaceId =
    workspaces.find((w) => w.id === workspaceId)?.id ?? activeWorkspaceId;
  const wsLocations = locations.filter((l) => l.workspaceId === effectiveWorkspaceId);
  const effectiveLocationId =
    wsLocations.find((l) => l.id === locationId)?.id ??
    wsLocations.find((l) => l.id === defaultLocationId)?.id ??
    wsLocations[0]?.id ??
    "";
  const derivedSlug = slugifyName(machineName || "discobolus-cell-02");

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const cleanName = machineName.trim();
    if (!cleanName || !effectiveLocationId) return;
    onCreateMachine({
      workspaceId: effectiveWorkspaceId,
      locationId: effectiveLocationId,
      machineName: cleanName,
    });
    setMachineName("");
    onClose();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4 backdrop-blur-[2px]">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Create New Machine"
        className="w-full max-w-[460px] overflow-hidden rounded-3xl border border-slate-200 bg-white text-slate-900 shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-slate-950 text-white">
              <Cpu className="h-4 w-4 text-blue-400" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-950">New Machine</h2>
              <p className="font-mono text-[10.5px] text-slate-400">
                Bespoke HIYELX Machine · Configure after creation
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close new machine modal"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-6">
          <div>
            <label
              htmlFor="new-machine-workspace"
              className="flex items-center gap-1.5 text-xs font-semibold text-slate-700"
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
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-medium text-slate-900 outline-none focus:border-blue-500"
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
              className="flex items-center gap-1.5 text-xs font-semibold text-slate-700"
            >
              <Users className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
              Location (Team)
            </label>
            <select
              id="new-machine-location"
              value={effectiveLocationId}
              onChange={(event) => setLocationId(event.target.value)}
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-medium text-slate-900 outline-none focus:border-blue-500"
            >
              {wsLocations.map((loc) => (
                <option key={loc.id} value={loc.id}>
                  {loc.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="new-machine-name"
              className="block text-xs font-semibold text-slate-700"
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
              placeholder="e.g. Assembly Cell 05"
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 outline-none transition focus:border-blue-500 focus:bg-white focus:ring-2 focus:ring-blue-500/15"
            />
            <p className="mt-1.5 font-mono text-[10.5px] text-slate-400">
              ID: <span className="text-slate-600">{derivedSlug}</span> · Host:{" "}
              <span className="text-slate-600">{derivedSlug}.local</span>
            </p>
          </div>

          <p className="rounded-xl border border-slate-100 bg-slate-50 px-3.5 py-2.5 text-[11px] leading-relaxed text-slate-500">
            Every machine starts clean. Add <strong>Resources &amp; Frames</strong> in Builder,
            verify in <strong>3D Motion</strong> and <strong>HIYELX Pulse / Forge</strong>, and
            drive locally via <span className="font-mono text-slate-700">hiyelx.Machine</span>.
          </p>

          <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-600 transition hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!machineName.trim() || !effectiveLocationId}
              className="rounded-xl bg-slate-950 px-4 py-2 text-xs font-semibold text-white transition hover:bg-blue-600 disabled:bg-slate-200 disabled:text-slate-400"
            >
              Create Machine
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
