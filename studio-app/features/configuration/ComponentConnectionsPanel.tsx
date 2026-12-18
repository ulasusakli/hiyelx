import { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  Check,
  Cpu,
  ExternalLink,
  Link2,
  Pencil,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import type { RobotConfig } from "@hiyelx/config-engine";
import type { StudioEdgeKind } from "@hiyelx/graph-engine";

function wouldCreateDependencyCycle(
  sourceId: string,
  targetId: string,
  allComponents: RobotConfig["components"],
): boolean {
  if (sourceId === targetId) return true;
  // Adding targetId.depends_on.push(sourceId) creates a cycle iff sourceId already transitively depends on targetId.
  const depMap = new Map<string, readonly string[]>();
  for (const comp of allComponents) {
    depMap.set(comp.id, comp.depends_on);
  }
  const visited = new Set<string>();
  const stack = [sourceId];
  while (stack.length > 0) {
    const cur = stack.pop()!;
    if (cur === targetId) return true;
    if (visited.has(cur)) continue;
    visited.add(cur);
    for (const parent of depMap.get(cur) ?? []) {
      stack.push(parent);
    }
  }
  return false;
}

export interface ComponentRenderedEdge {
  readonly id: string;
  readonly source: string;
  readonly target: string;
  readonly kind: StudioEdgeKind;
  readonly topic?: string;
  readonly graphEdgeId?: string;
}

interface ComponentConnectionsPanelProps {
  readonly component: RobotConfig["components"][number];
  readonly allComponents: RobotConfig["components"];
  readonly renderedEdges: readonly ComponentRenderedEdge[];
  readonly onSelectComponent: (componentId: string) => void;
  readonly onToggleDependency: (componentId: string, dependencyId: string) => void;
  readonly onConnectEdge: (
    source: string,
    target: string,
    kind: StudioEdgeKind,
    topic?: string,
  ) => void;
  readonly onRemoveEdge: (edge: ComponentRenderedEdge) => void;
}

const EDGE_KIND_LABELS: Record<StudioEdgeKind, string> = {
  dependency: "depends_on",
  data: "channel",
  command: "channel",
  feedback: "channel",
  physical_connection: "channel",
};

export function ComponentConnectionsPanel({
  component,
  allComponents,
  renderedEdges,
  onSelectComponent,
  onToggleDependency,
  onConnectEdge,
  onRemoveEdge,
}: ComponentConnectionsPanelProps) {
  const otherComponents = allComponents.filter((c) => c.id !== component.id);

  // Add Link Form State
  const [direction, setDirection] = useState<"upstream" | "downstream">("upstream");
  const [peerId, setPeerId] = useState<string>(otherComponents[0]?.id ?? "");
  const [linkKind, setLinkKind] = useState<StudioEdgeKind>("dependency");
  const [linkTopic, setLinkTopic] = useState("");

  // Inline Edit Link State (Click any link card -> manage/edit right here without jumping!)
  const [editingEdgeId, setEditingEdgeId] = useState<string | null>(null);
  const [editKind, setEditKind] = useState<StudioEdgeKind>("dependency");
  const [editTopic, setEditTopic] = useState("");

  const resolvedPeerId = otherComponents.some((c) => c.id === peerId)
    ? peerId
    : (otherComponents[0]?.id ?? "");

  const incomingEdges = renderedEdges.filter((e) => e.target === component.id);
  const outgoingEdges = renderedEdges.filter((e) => e.source === component.id);

  const pendingSource = direction === "upstream" ? resolvedPeerId : component.id;
  const pendingTarget = direction === "upstream" ? component.id : resolvedPeerId;
  const pendingWouldCycle = useMemo(
    () =>
      linkKind === "dependency" && resolvedPeerId
        ? wouldCreateDependencyCycle(pendingSource, pendingTarget, allComponents)
        : false,
    [allComponents, linkKind, pendingSource, pendingTarget, resolvedPeerId],
  );

  function handleQuickLinkSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!resolvedPeerId || pendingWouldCycle) return;
    const source = pendingSource;
    const target = pendingTarget;

    if (linkKind === "dependency") {
      const targetComp = allComponents.find((c) => c.id === target);
      if (targetComp && !targetComp.depends_on.includes(source)) {
        onToggleDependency(target, source);
      }
    } else {
      const topic = linkTopic.trim() || `/${source}/${linkKind}`;
      onConnectEdge(source, target, linkKind, topic);
      setLinkTopic("");
    }
  }

  function startEditEdge(edge: ComponentRenderedEdge) {
    if (editingEdgeId === edge.id) {
      setEditingEdgeId(null);
      return;
    }
    setEditingEdgeId(edge.id);
    setEditKind(edge.kind === "dependency" ? "dependency" : "data");
    setEditTopic(edge.topic ?? `/${edge.source}/stream`);
  }

  function handleSaveEdgeEdit(edge: ComponentRenderedEdge, event: React.FormEvent) {
    event.preventDefault();
    const trimmedTopic = editTopic.trim() || `/${edge.source}/stream`;
    const isCurrentlyChannel = edge.kind !== "dependency";
    const wantsChannel = editKind !== "dependency";
    const unchanged =
      isCurrentlyChannel === wantsChannel && (!wantsChannel || trimmedTopic === (edge.topic ?? ""));
    if (unchanged) {
      setEditingEdgeId(null);
      return;
    }

    // Remove the previous edge cleanly, then create the updated edge
    onRemoveEdge(edge);
    if (!wantsChannel) {
      const targetComp = allComponents.find((c) => c.id === edge.target);
      if (targetComp && !targetComp.depends_on.includes(edge.source)) {
        onToggleDependency(edge.target, edge.source);
      }
    } else {
      onConnectEdge(edge.source, edge.target, "data", trimmedTopic);
    }
    setEditingEdgeId(null);
  }

  function renderEdgeRow(edge: ComponentRenderedEdge, role: "incoming" | "outgoing") {
    const peerName = role === "incoming" ? edge.source : edge.target;
    const isEditing = editingEdgeId === edge.id;
    const isDep = edge.kind === "dependency";

    return (
      <div
        key={`${role}-${edge.id}`}
        className={`rounded-xl border bg-white transition ${
          isEditing
            ? "border-blue-500 ring-2 ring-blue-500/15"
            : "border-slate-200 hover:border-blue-300"
        }`}
      >
        <div className="flex items-center justify-between gap-2 px-2.5 py-2">
          {/* Clicking the link row toggles the inline Link Manager (does NOT jump away!) */}
          <button
            type="button"
            aria-expanded={isEditing}
            aria-label={`Manage link ${edge.source} to ${edge.target}`}
            onClick={() => startEditEdge(edge)}
            className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5 text-left"
          >
            <Cpu className="h-3 w-3 shrink-0 text-slate-400" aria-hidden="true" />
            <span className="truncate font-mono text-[11px] font-semibold text-slate-900">
              {peerName}
            </span>
            <span
              className={`rounded px-1.5 py-0.5 font-mono text-[9px] font-semibold ${
                isDep ? "bg-blue-50 text-blue-700" : "bg-emerald-50 text-emerald-700"
              }`}
            >
              {EDGE_KIND_LABELS[edge.kind]}
            </span>
            {!isDep && edge.topic && (
              <span className="truncate rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[9px] text-slate-600">
                {edge.topic}
              </span>
            )}
          </button>

          <div className="flex shrink-0 items-center gap-0.5">
            <button
              type="button"
              aria-label={`Edit link ${edge.source} to ${edge.target}`}
              title="Edit link type & topic"
              onClick={() => startEditEdge(edge)}
              className={`rounded-md p-1 transition ${
                isEditing
                  ? "bg-blue-50 text-blue-600"
                  : "text-slate-400 hover:bg-blue-50 hover:text-blue-600"
              }`}
            >
              <Pencil className="h-3 w-3" aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label={`Open component ${peerName}`}
              title={`Inspect ${peerName}`}
              onClick={() => onSelectComponent(peerName)}
              className="rounded-md p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
            >
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label={`Unlink ${edge.source} from ${edge.target}`}
              title="Delete link"
              onClick={() => {
                if (editingEdgeId === edge.id) setEditingEdgeId(null);
                onRemoveEdge(edge);
              }}
              className="rounded-md p-1 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
            >
              <X className="h-3 w-3" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Inline Link Editor */}
        {isEditing && (
          <form
            onSubmit={(event) => handleSaveEdgeEdit(edge, event)}
            className="space-y-2 border-t border-slate-100 bg-slate-50/80 p-2.5"
          >
            <div className="flex items-center justify-between text-[10px] text-slate-500">
              <span className="font-mono font-semibold text-slate-700">
                {edge.source} → {edge.target}
              </span>
              <span>Edit Link</span>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <div>
                <label
                  htmlFor={`edit-link-kind-${edge.id}`}
                  className="block text-[9.5px] font-semibold text-slate-500 uppercase"
                >
                  Link Type
                </label>
                <select
                  id={`edit-link-kind-${edge.id}`}
                  aria-label="Edit link type"
                  value={editKind === "dependency" ? "dependency" : "data"}
                  onChange={(e) => setEditKind(e.target.value as StudioEdgeKind)}
                  className="mt-0.5 w-full rounded-lg border border-slate-200 bg-white px-2 py-1 font-mono text-[10.5px] text-slate-900 outline-none focus:border-blue-500"
                >
                  <option value="dependency">Depends On</option>
                  <option value="data">Channel</option>
                </select>
              </div>
              {editKind !== "dependency" && (
                <div>
                  <label
                    htmlFor={`edit-link-topic-${edge.id}`}
                    className="block text-[9.5px] font-semibold text-slate-500 uppercase"
                  >
                    Topic
                  </label>
                  <input
                    id={`edit-link-topic-${edge.id}`}
                    type="text"
                    aria-label="Edit link topic"
                    value={editTopic}
                    onChange={(e) => setEditTopic(e.target.value)}
                    placeholder="/imu/orientation"
                    className="mt-0.5 w-full rounded-lg border border-slate-200 bg-white px-2 py-1 font-mono text-[10.5px] text-slate-900 outline-none focus:border-blue-500"
                  />
                </div>
              )}
            </div>

            <div className="flex items-center justify-between gap-1.5 pt-0.5">
              <button
                type="button"
                onClick={() => {
                  setEditingEdgeId(null);
                  onRemoveEdge(edge);
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2 py-1 text-[10px] font-semibold text-rose-700 hover:bg-rose-100"
              >
                <Trash2 className="h-3 w-3" aria-hidden="true" />
                Delete Link
              </button>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setEditingEdgeId(null)}
                  className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[10px] font-semibold text-slate-600 hover:bg-slate-100"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1 text-[10px] font-semibold text-white hover:bg-blue-700"
                >
                  <Check className="h-3 w-3" aria-hidden="true" />
                  Save Link
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    );
  }

  return (
    <div
      aria-label="Component connections and joint links"
      className="space-y-3 rounded-2xl border border-[#e2e5e9] bg-white p-3.5 shadow-2xs"
    >
      <div className="flex items-center justify-between gap-2">
        <div>
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#111317]">
            <Link2 className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
            04 · Connections &amp; Links
          </span>
          <p className="mt-0.5 text-[10.5px] text-slate-500">
            Startup order (<span className="font-mono">depends_on</span>) and live telemetry channels between components.
          </p>
        </div>
        <span className="shrink-0 rounded-full border border-[#e2e5e9] bg-[#fafafa] px-2 py-0.5 font-mono text-[10px] font-medium text-slate-600">
          {incomingEdges.length} in · {outgoingEdges.length} out
        </span>
      </div>

      {/* Visual Directional Signal-Flow Diagram Strip */}
      <div className="grid grid-cols-11 items-center gap-1 rounded-xl border border-[#eceef1] bg-[#fafafa] px-2.5 py-2 text-center font-mono text-[9.5px]">
        <div className="col-span-3 rounded-lg border border-blue-200/80 bg-blue-50/70 px-1.5 py-1 text-blue-800">
          <span className="block font-semibold">Upstream</span>
          <span className="text-[9px] text-blue-600">{incomingEdges.length} linked</span>
        </div>
        <div className="col-span-1 flex justify-center text-slate-400">
          <ArrowRight className="h-3 w-3" aria-hidden="true" />
        </div>
        <div className="col-span-3 truncate rounded-lg bg-[#111317] px-1.5 py-1 font-semibold text-white">
          {component.id}
        </div>
        <div className="col-span-1 flex justify-center text-slate-400">
          <ArrowRight className="h-3 w-3" aria-hidden="true" />
        </div>
        <div className="col-span-3 rounded-lg border border-emerald-200/80 bg-emerald-50/70 px-1.5 py-1 text-emerald-800">
          <span className="block font-semibold">Downstream</span>
          <span className="text-[9px] text-emerald-600">{outgoingEdges.length} linked</span>
        </div>
      </div>

        {/* Quick Link Builder right inside Drawer with Cycle Guard */}
        {otherComponents.length > 0 && (
          <form
            onSubmit={handleQuickLinkSubmit}
            className="space-y-2 rounded-xl border border-[#e2e5e9] bg-[#fafafa] p-2.5"
          >
            <div className="grid grid-cols-12 gap-1.5">
              <select
                aria-label="Drawer link direction"
                value={direction}
                onChange={(e) => setDirection(e.target.value as "upstream" | "downstream")}
                className="col-span-5 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[10.5px] font-semibold text-slate-700 outline-none focus:border-blue-500"
              >
                <option value="upstream">← Incoming</option>
                <option value="downstream">→ Outgoing</option>
              </select>
              <select
                aria-label="Drawer link peer component"
                value={resolvedPeerId}
                onChange={(e) => setPeerId(e.target.value)}
                className="col-span-7 rounded-lg border border-slate-200 bg-white px-2 py-1 font-mono text-[10.5px] text-slate-900 outline-none focus:border-blue-500"
              >
                {otherComponents.map((other) => (
                  <option key={other.id} value={other.id}>
                    {other.id}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-1.5">
              <select
                aria-label="Drawer link kind"
                value={linkKind === "dependency" ? "dependency" : "data"}
                onChange={(e) => setLinkKind(e.target.value as StudioEdgeKind)}
                className="rounded-lg border border-slate-200 bg-white px-2 py-1 font-mono text-[10.5px] text-slate-800 outline-none focus:border-blue-500"
              >
                <option value="dependency">Startup Order (depends_on)</option>
                <option value="data">Data Channel (/topic)</option>
              </select>
              {linkKind !== "dependency" && (
                <input
                  type="text"
                  aria-label="Drawer link topic"
                  value={linkTopic}
                  onChange={(e) => setLinkTopic(e.target.value)}
                  placeholder="/topic"
                  className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2 py-1 font-mono text-[10.5px] outline-none focus:border-blue-500"
                />
              )}
              <button
                type="submit"
                disabled={pendingWouldCycle}
                className="ml-auto inline-flex items-center gap-1 rounded-lg bg-[#111317] px-2.5 py-1 text-[10.5px] font-semibold text-white transition hover:bg-blue-600 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400"
              >
                <Plus className="h-3 w-3" aria-hidden="true" />
                Link
              </button>
            </div>

            {pendingWouldCycle && (
              <p
                role="alert"
                className="flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2 py-1 text-[10px] font-medium text-amber-800"
              >
                <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
                Cycle blocked: {pendingTarget} → {pendingSource} already exists in startup DAG.
              </p>
            )}
          </form>
        )}

        {/* Upstream (Incoming) Links */}
        <div className="space-y-1.5">
          <p className="flex items-center gap-1 font-mono text-[9.5px] font-semibold tracking-wider text-slate-400 uppercase">
            <ArrowDownLeft className="h-3 w-3 text-blue-500" aria-hidden="true" />
            Upstream Inputs ({incomingEdges.length})
          </p>
          {incomingEdges.length === 0 ? (
            <p className="rounded-lg border border-dashed border-slate-200 bg-white/70 px-2.5 py-1.5 text-[10.5px] text-slate-400">
              Root node — no upstream parent or input link.
            </p>
          ) : (
            incomingEdges.map((edge) => renderEdgeRow(edge, "incoming"))
          )}
        </div>

        {/* Downstream (Outgoing) Links */}
        <div className="space-y-1.5">
          <p className="flex items-center gap-1 font-mono text-[9.5px] font-semibold tracking-wider text-slate-400 uppercase">
            <ArrowUpRight className="h-3 w-3 text-emerald-500" aria-hidden="true" />
            Downstream Outputs ({outgoingEdges.length})
          </p>
          {outgoingEdges.length === 0 ? (
            <p className="rounded-lg border border-dashed border-slate-200 bg-white/70 px-2.5 py-1.5 text-[10.5px] text-slate-400">
              Terminal node — no downstream children or subscribers.
            </p>
          ) : (
            outgoingEdges.map((edge) => renderEdgeRow(edge, "outgoing"))
          )}
        </div>
    </div>
  );
}
