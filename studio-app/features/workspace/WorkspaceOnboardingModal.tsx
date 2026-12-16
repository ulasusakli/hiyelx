import { useState } from "react";
import { Building2, Layers, X } from "lucide-react";
import {
  slugifyName,
  type DataRegion,
  type WorkspacePlanTier,
} from "@hiyelx/workspace-engine";

export interface CreateWorkspaceInput {
  readonly name: string;
  readonly slug: string;
  readonly dataRegion: DataRegion;
  readonly planTier: WorkspacePlanTier;
  readonly locationTemplate: "factory-floor" | "rd-lab";
}

export function WorkspaceOnboardingModal({
  open,
  onClose,
  onCreateWorkspace,
}: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly onCreateWorkspace: (input: CreateWorkspaceInput) => void;
}) {
  const [name, setName] = useState("");
  const [locationTemplate, setLocationTemplate] = useState<"factory-floor" | "rd-lab">(
    "rd-lab",
  );

  if (!open) return null;

  const slug = slugifyName(name || "my-robotics-workspace");

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const cleanName = name.trim();
    if (!cleanName) return;
    onCreateWorkspace({
      name: cleanName,
      slug: slugifyName(cleanName),
      dataRegion: "local-only",
      planTier: "local",
      locationTemplate,
    });
    setName("");
    onClose();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4 backdrop-blur-[2px]">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Create Workspace"
        className="w-full max-w-[460px] overflow-hidden rounded-3xl border border-slate-200 bg-white text-slate-900 shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
              <Building2 className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-950">Create Workspace</h2>
              <p className="text-[11px] text-slate-500">
                Organize teams and machines locally
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close create workspace modal"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-6">
          <div>
            <label htmlFor="ws-name" className="block text-xs font-semibold text-slate-700">
              Workspace Name
            </label>
            <input
              id="ws-name"
              type="text"
              required
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="e.g. Istanbul R&D Cell"
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs text-slate-900 outline-none focus:border-blue-500 focus:bg-white focus:ring-2 focus:ring-blue-500/15"
            />
            <p className="mt-1.5 font-mono text-[10.5px] text-slate-400">
              Slug: <span className="text-slate-600">/{slug}</span>
            </p>
          </div>

          <div>
            <p className="inline-flex items-center gap-1 text-xs font-semibold text-slate-700">
              <Layers className="h-3 w-3 text-slate-400" aria-hidden="true" />
              Initial Team Layout
            </p>
            <div className="mt-2 grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setLocationTemplate("rd-lab")}
                className={`rounded-2xl border p-3 text-left transition ${
                  locationTemplate === "rd-lab"
                    ? "border-blue-500 bg-blue-50/50"
                    : "border-slate-200 bg-white hover:border-slate-300"
                }`}
              >
                <p className="text-xs font-semibold text-slate-900">R&amp;D Lab</p>
                <p className="mt-1 text-[10.5px] leading-relaxed text-slate-500">
                  Single clean lab team for fast prototyping and simulation.
                </p>
              </button>

              <button
                type="button"
                onClick={() => setLocationTemplate("factory-floor")}
                className={`rounded-2xl border p-3 text-left transition ${
                  locationTemplate === "factory-floor"
                    ? "border-blue-500 bg-blue-50/50"
                    : "border-slate-200 bg-white hover:border-slate-300"
                }`}
              >
                <p className="text-xs font-semibold text-slate-900">Multi-Team Cell</p>
                <p className="mt-1 text-[10.5px] leading-relaxed text-slate-500">
                  Separate teams for assembly cells, pilot line, and testing.
                </p>
              </button>
            </div>
          </div>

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
              disabled={!name.trim()}
              className="rounded-xl bg-slate-950 px-4 py-2 text-xs font-semibold text-white transition hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-400"
            >
              Create Workspace
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
