import { useMemo, useState } from "react";
import {
  Blocks,
  CheckCircle2,
  Link2,
  Plus,
  ShieldAlert,
  Tag,
  ToggleLeft,
  ToggleRight,
  Trash2,
} from "lucide-react";
import {
  slugifyName,
  type FragmentAttachment,
  type FragmentDefinition,
  type MachineFleetRecord,
  type RolloutTag,
  type Workspace,
} from "@hiyelx/workspace-engine";

export function FragmentsView({
  workspace,
  fragments,
  activeMachine,
  activeProjectName,
  onCreateFragment,
  onAttachFragmentToActivePart,
  onToggleAttachmentDisabled,
  onRemoveAttachment,
  onOpenDeployments,
}: {
  readonly workspace: Workspace;
  readonly fragments: readonly FragmentDefinition[];
  readonly activeMachine: MachineFleetRecord;
  readonly activeProjectName: string;
  readonly onCreateFragment: (fragment: FragmentDefinition) => void;
  readonly onAttachFragmentToActivePart: (attachment: FragmentAttachment) => void;
  readonly onToggleAttachmentDisabled: (attachmentId: string) => void;
  readonly onRemoveAttachment: (attachmentId: string) => void;
  readonly onOpenDeployments: () => void;
}) {
  const wsFragments = useMemo(
    () => fragments.filter((f) => f.workspaceId === workspace.id),
    [fragments, workspace.id],
  );
  const [selectedId, setSelectedId] = useState<string>(wsFragments[0]?.id ?? "");
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");
  const [newCategory, setNewCategory] = useState<FragmentDefinition["category"]>("manipulator");
  const [newDescription, setNewDescription] = useState("");

  // Attachment customization form
  const [attachTag, setAttachTag] = useState<RolloutTag>("stable");
  const [attachPrefix, setAttachPrefix] = useState("cell");
  const [varOverrides, setVarOverrides] = useState<Record<string, string>>({});

  const selectedFragment =
    wsFragments.find((f) => f.id === selectedId) ?? wsFragments[0] ?? null;
  const activePart =
    activeMachine.parts.find((p) => p.id === activeMachine.activePartId) ??
    activeMachine.parts[0]!;

  function handleCreateSubmit(event: React.FormEvent) {
    event.preventDefault();
    const clean = newName.trim();
    if (!clean) return;
    const slug = slugifyName(clean);
    const id = `frag-${slug}-${Date.now().toString(36).slice(-3)}`;
    const created: FragmentDefinition = {
      id,
      workspaceId: workspace.id,
      name: clean,
      ref: `${workspace.slug}/${slug}`,
      category: newCategory,
      description:
        newDescription.trim() ||
        "Reusable fleet Fragment template validated before stable rollout.",
      variablesSchema: [
        { key: "bus_port", defaultValue: "can0", description: "Hardware bus interface" },
      ],
      revisions: [
        {
          revision: "rev-1",
          createdAt: new Date().toISOString(),
          author: "Workspace Engineer",
          notes: "Initial fragment baseline",
          preflightPassed: true,
          simVerified: true,
          components: [
            {
              id: "servo_joint_1",
              category: "actuator",
              model: "sim.servo",
              depends_on: [],
              settings: { bus: "${bus_port}", max_speed_deg_per_s: 240.0, max_torque_nm: 2.5 },
            },
          ],
        },
      ],
      tags: { dev: "rev-1", staging: "rev-1", stable: "rev-1" },
    };
    onCreateFragment(created);
    setSelectedId(created.id);
    setNewName("");
    setNewDescription("");
    setCreating(false);
  }

  function handleAttach() {
    if (!selectedFragment) return;
    const resolvedVars: Record<string, string | number | boolean> = {};
    for (const v of selectedFragment.variablesSchema) {
      const userVal = varOverrides[v.key];
      if (userVal !== undefined && userVal.trim() !== "") {
        const asNum = Number(userVal);
        resolvedVars[v.key] = Number.isFinite(asNum) && userVal.trim() !== "" ? asNum : userVal;
      } else {
        resolvedVars[v.key] = v.defaultValue;
      }
    }
    onAttachFragmentToActivePart({
      id: `att-${selectedFragment.id}-${Date.now().toString(36)}`,
      fragmentId: selectedFragment.id,
      ref: selectedFragment.ref,
      tag: attachTag,
      prefix: attachPrefix.trim(),
      disabled: false,
      variables: resolvedVars,
      overrides: {},
    });
  }

  return (
    <section
      aria-label="HIYELX Fleet Fragments Library"
      className="flex min-h-0 flex-1 overflow-hidden bg-[#f6f8fb] text-slate-900"
    >
      {/* Left List */}
      <aside className="flex w-[300px] shrink-0 flex-col border-r border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3.5">
          <div>
            <p className="font-mono text-[10px] font-semibold tracking-wider text-blue-600 uppercase">
              {workspace.slug} / Fragments
            </p>
            <h2 className="text-sm font-semibold text-slate-950">
              Reusable Templates ({wsFragments.length})
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setCreating((prev) => !prev)}
            className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-slate-800"
          >
            <Plus className="h-3 w-3" aria-hidden="true" />
            New
          </button>
        </div>

        {creating && (
          <form
            onSubmit={handleCreateSubmit}
            className="space-y-2 border-b border-blue-200 bg-blue-50/40 p-3.5"
          >
            <input
              type="text"
              aria-label="Fragment name"
              required
              value={newName}
              onChange={(event) => setNewName(event.target.value)}
              placeholder="e.g. Conveyor Gripper Pack"
              className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-blue-500"
            />
            <select
              aria-label="Fragment category"
              value={newCategory}
              onChange={(event) =>
                setNewCategory(event.target.value as FragmentDefinition["category"])
              }
              className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs text-slate-800"
            >
              <option value="manipulator">Manipulator</option>
              <option value="vision">Vision Edge</option>
              <option value="mobile">Mobile / AMR</option>
              <option value="safety">Safety Envelope</option>
            </select>
            <input
              type="text"
              aria-label="Fragment description"
              value={newDescription}
              onChange={(event) => setNewDescription(event.target.value)}
              placeholder="Short summary..."
              className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-blue-500"
            />
            <div className="flex justify-end gap-1.5">
              <button
                type="button"
                onClick={() => setCreating(false)}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] text-slate-600"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-blue-600 px-3 py-1 text-[11px] font-semibold text-white"
              >
                Create Fragment
              </button>
            </div>
          </form>
        )}

        <div className="flex-1 space-y-1.5 overflow-y-auto p-3">
          {wsFragments.map((frag) => {
            const active = frag.id === selectedFragment?.id;
            return (
              <button
                key={frag.id}
                type="button"
                onClick={() => {
                  setSelectedId(frag.id);
                  setVarOverrides({});
                }}
                className={`w-full rounded-xl border p-3 text-left transition ${
                  active
                    ? "border-blue-300 bg-blue-50/60"
                    : "border-slate-200/80 bg-white hover:border-slate-300"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-900">{frag.name}</span>
                  <span className="rounded bg-emerald-50 px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-emerald-700">
                    stable:{frag.tags.stable}
                  </span>
                </div>
                <p className="mt-0.5 font-mono text-[10.5px] text-slate-400">{frag.ref}</p>
                <p className="mt-1 line-clamp-2 text-[11px] text-slate-500">{frag.description}</p>
              </button>
            );
          })}
        </div>
      </aside>

      {/* Main Inspector */}
      <div className="min-w-0 flex-1 overflow-y-auto p-7">
        {selectedFragment ? (
          <div className="mx-auto max-w-[920px] space-y-6">
            <div className="flex flex-wrap items-start justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
              <div>
                <div className="flex items-center gap-2">
                  <Blocks className="h-4 w-4 text-blue-600" aria-hidden="true" />
                  <h1 className="text-lg font-semibold text-slate-950">{selectedFragment.name}</h1>
                </div>
                <p className="mt-1 font-mono text-xs text-slate-500">{selectedFragment.ref}</p>
                <p className="mt-2 text-xs text-slate-600">{selectedFragment.description}</p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {(["stable", "staging", "dev"] as const).map((tag) => (
                  <span
                    key={tag}
                    className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono text-[10.5px] text-slate-700"
                  >
                    <Tag className="h-3 w-3 text-blue-600" aria-hidden="true" />
                    {tag}: <strong>{selectedFragment.tags[tag]}</strong>
                  </span>
                ))}
                <button
                  type="button"
                  onClick={onOpenDeployments}
                  className="rounded-lg bg-slate-900 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-slate-800"
                >
                  Promote Tags →
                </button>
              </div>
            </div>

            {/* Attach Fragment to Active Machine / Part */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                    <Link2 className="h-4 w-4 text-blue-600" aria-hidden="true" />
                    Attach to Active Machine Part
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Target: <strong>{activeProjectName}</strong> ›{" "}
                    <span className="font-mono text-blue-700">{activePart.id}</span> (
                    {activePart.role})
                  </p>
                </div>
                <button
                  type="button"
                  disabled={activePart.role === "remote_part"}
                  onClick={handleAttach}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white shadow-2xs transition hover:bg-blue-700 disabled:bg-slate-200 disabled:text-slate-400"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  Attach Fragment to Part
                </button>
              </div>

              <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
                <label className="text-[11px] font-semibold text-slate-600">
                  Rollout Tag
                  <select
                    aria-label="Attachment rollout tag"
                    value={attachTag}
                    onChange={(event) => setAttachTag(event.target.value as RolloutTag)}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 font-mono text-xs text-slate-900"
                  >
                    <option value="stable">stable ({selectedFragment.tags.stable})</option>
                    <option value="staging">staging ({selectedFragment.tags.staging})</option>
                    <option value="dev">dev ({selectedFragment.tags.dev})</option>
                  </select>
                </label>

                <label className="text-[11px] font-semibold text-slate-600">
                  Namespace Prefix (prevents ID collisions)
                  <input
                    type="text"
                    aria-label="Attachment namespace prefix"
                    value={attachPrefix}
                    onChange={(event) => setAttachPrefix(event.target.value)}
                    placeholder="arm"
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 font-mono text-xs text-slate-900"
                  />
                </label>

                {selectedFragment.variablesSchema.map((variable) => (
                  <label key={variable.key} className="text-[11px] font-semibold text-slate-600">
                    ${"{"}
                    {variable.key}
                    {"}"}
                    <input
                      type="text"
                      aria-label={`Variable ${variable.key}`}
                      value={varOverrides[variable.key] ?? String(variable.defaultValue)}
                      onChange={(event) =>
                        setVarOverrides((prev) => ({
                          ...prev,
                          [variable.key]: event.target.value,
                        }))
                      }
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 font-mono text-xs text-slate-900"
                    />
                  </label>
                ))}
              </div>
            </div>

            {/* Currently Attached Fragments on Active Part */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
              <h3 className="text-sm font-semibold text-slate-900">
                Attached on {activePart.name} ({activePart.fragmentAttachments.length})
              </h3>
              {activePart.fragmentAttachments.length === 0 ? (
                <p className="mt-2 text-xs text-slate-400">
                  No fragments attached to this part yet.
                </p>
              ) : (
                <div className="mt-3 space-y-2">
                  {activePart.fragmentAttachments.map((att) => (
                    <div
                      key={att.id}
                      className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 ${
                        att.disabled
                          ? "border-slate-200 bg-slate-50 opacity-60"
                          : "border-slate-200 bg-white"
                      }`}
                    >
                      <div>
                        <p className="font-mono text-xs font-semibold text-slate-900">
                          {att.ref}{" "}
                          <span className="rounded bg-blue-50 px-1.5 py-0.5 text-[10px] text-blue-700">
                            @{att.tag}
                          </span>
                          {att.prefix && (
                            <span className="ml-1.5 text-[10.5px] text-slate-500">
                              prefix: {att.prefix}_
                            </span>
                          )}
                        </p>
                        <p className="mt-0.5 font-mono text-[10.5px] text-slate-500">
                          vars: {JSON.stringify(att.variables)}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          aria-label={`Toggle ${att.ref}`}
                          onClick={() => onToggleAttachmentDisabled(att.id)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                        >
                          {att.disabled ? (
                            <ToggleLeft className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                          ) : (
                            <ToggleRight className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                          )}
                          {att.disabled ? "Disabled" : "Enabled"}
                        </button>
                        <button
                          type="button"
                          aria-label={`Detach ${att.ref}`}
                          onClick={() => onRemoveAttachment(att.id)}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Revision Matrix */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
              <h3 className="text-sm font-semibold text-slate-900">
                Immutable Revision History ({selectedFragment.revisions.length})
              </h3>
              <div className="mt-3 space-y-2.5">
                {selectedFragment.revisions.map((rev) => (
                  <div
                    key={rev.revision}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 px-4 py-3"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-bold text-slate-900">
                          {rev.revision}
                        </span>
                        <span className="text-xs text-slate-600">{rev.notes}</span>
                      </div>
                      <p className="mt-0.5 font-mono text-[10.5px] text-slate-400">
                        by {rev.author} · {rev.components.length} components
                      </p>
                    </div>
                    <div className="flex items-center gap-2 font-mono text-[10.5px]">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 ${
                          rev.preflightPassed
                            ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                            : "border-rose-200 bg-rose-50 text-rose-700"
                        }`}
                      >
                        {rev.preflightPassed ? (
                          <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                        ) : (
                          <ShieldAlert className="h-3 w-3" aria-hidden="true" />
                        )}
                        Pre-Flight
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 ${
                          rev.simVerified
                            ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                            : "border-amber-200 bg-amber-50 text-amber-700"
                        }`}
                      >
                        {rev.simVerified ? (
                          <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                        ) : (
                          <ShieldAlert className="h-3 w-3" aria-hidden="true" />
                        )}
                        {rev.simVerified ? "3D Sim Verified" : "3D Sim Pending"}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <p className="text-xs text-slate-500">Create your first reusable Fragment.</p>
        )}
      </div>
    </section>
  );
}
