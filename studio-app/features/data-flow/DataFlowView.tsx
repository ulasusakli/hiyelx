import { useMemo, useState } from "react";
import { ArrowRight, Cpu, Plus, RefreshCw, Trash2, Waves } from "lucide-react";
import type { GraphNode, RobotGraphDocument, StudioEdgeKind } from "@hiyelx/graph-engine";
import type { ComponentManifest } from "@hiyelx/manifest-engine";
import { StatusBadge } from "@hiyelx/ui";

type FlowEdgeKind = Extract<StudioEdgeKind, "data" | "command" | "feedback">;
const FLOW_EDGE_KINDS: readonly FlowEdgeKind[] = ["data", "command", "feedback"];

const CHANNEL_COLORS: Record<StudioEdgeKind, string> = {
  data: "#059669",
  command: "#d97706",
  feedback: "#e11d48",
  dependency: "#2563eb",
  physical_connection: "#64748b",
};

function columnForNode(node: GraphNode): 0 | 1 | 2 {
  if (node.kind === "sensor" || node.category === "feedback" || node.category === "spatial" || node.category === "vision") {
    return 0;
  }
  if (node.kind === "actuator" || node.category === "actuator") {
    return 2;
  }
  return 1;
}

export function DataFlowView({
  graph,
  catalog,
  liveSamplingHz,
  latestSequence,
  onAddFlowEdge,
  onRemoveFlowEdge,
  onAddStructuralNode,
}: {
  readonly graph: RobotGraphDocument;
  readonly catalog: readonly ComponentManifest[];
  readonly liveSamplingHz: number | null;
  readonly latestSequence: number | null;
  readonly onAddFlowEdge: (
    source: string,
    target: string,
    kind: FlowEdgeKind,
    topic: string,
  ) => void;
  readonly onRemoveFlowEdge: (edgeId: string) => void;
  readonly onAddStructuralNode: (label: string, kind: "controller" | "safety") => void;
}) {
  const [mode, setMode] = useState<"design" | "live">("design");
  const [channelFilter, setChannelFilter] = useState<"all" | FlowEdgeKind>("all");
  const [source, setSource] = useState<string>(graph.nodes[0]?.id ?? "");
  const [target, setTarget] = useState<string>(graph.nodes[1]?.id ?? graph.nodes[0]?.id ?? "");
  const [kind, setKind] = useState<FlowEdgeKind>("data");
  const [topic, setTopic] = useState("robot/topic");

  const flowEdges = useMemo(
    () =>
      graph.edges.filter(
        (edge) => edge.kind === "data" || edge.kind === "command" || edge.kind === "feedback",
      ),
    [graph.edges],
  );

  const visibleFlowEdges = useMemo(
    () =>
      channelFilter === "all"
        ? flowEdges
        : flowEdges.filter((edge) => edge.kind === channelFilter),
    [flowEdges, channelFilter],
  );

  const hasFeedbackLoop = useMemo(
    () => flowEdges.some((edge) => edge.kind === "feedback"),
    [flowEdges],
  );

  const resolvedSource = graph.nodes.some((n) => n.id === source)
    ? source
    : (graph.nodes[0]?.id ?? "");
  const resolvedTarget = graph.nodes.some((n) => n.id === target)
    ? target
    : (graph.nodes[1]?.id ?? graph.nodes[0]?.id ?? "");

  const sourceNode = graph.nodes.find((n) => n.id === resolvedSource) ?? null;
  const targetNode = graph.nodes.find((n) => n.id === resolvedTarget) ?? null;
  const sourceManifest = sourceNode?.model
    ? (catalog.find((m) => m.model === sourceNode.model) ?? null)
    : null;
  const targetManifest = targetNode?.model
    ? (catalog.find((m) => m.model === targetNode.model) ?? null)
    : null;

  const suggestedTopics = useMemo(() => {
    const out: string[] = [];
    if (sourceNode) {
      const primaryOut = sourceManifest?.interfaces.find((i) => i.direction !== "input")?.name;
      out.push(`${sourceNode.id}/${primaryOut ?? kind}`);
    }
    if (targetNode) {
      const primaryIn = targetManifest?.interfaces.find((i) => i.direction !== "output")?.name;
      out.push(`${targetNode.id}/${primaryIn ?? (kind === "command" ? "cmd" : "state")}`);
    }
    out.push(`robot/${kind}`);
    return [...new Set(out)];
  }, [sourceNode, targetNode, sourceManifest, targetManifest, kind]);

  // Compute deterministic 3-stage SVG pipeline positions (Sensors -> Controllers -> Actuators).
  const diagramLayout = useMemo(() => {
    const cols: [GraphNode[], GraphNode[], GraphNode[]] = [[], [], []];
    for (const node of graph.nodes) {
      cols[columnForNode(node)].push(node);
    }
    const maxRows = Math.max(1, cols[0].length, cols[1].length, cols[2].length);
    const svgWidth = 860;
    const svgHeight = Math.max(210, 64 + maxRows * 64);
    const colX = [36, 332, 628] as const;
    const boxW = 196;
    const boxH = 44;

    const coords = new Map<string, { x: number; y: number; cx: number; cy: number; col: number }>();
    cols.forEach((list, colIdx) => {
      const totalH = list.length * 58;
      const startY = Math.max(46, (svgHeight - totalH) / 2 + 8);
      list.forEach((node, rowIdx) => {
        const x = colX[colIdx]!;
        const y = startY + rowIdx * 58;
        coords.set(node.id, { x, y, cx: x + boxW / 2, cy: y + boxH / 2, col: colIdx });
      });
    });

    return { svgWidth, svgHeight, boxW, boxH, coords, colX };
  }, [graph.nodes]);

  return (
    <section
      aria-label="Connection and Data Flow Designer"
      className="flex min-h-0 flex-1 flex-col overflow-y-auto bg-[#f6f8fb] p-6 text-slate-900"
    >
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-5">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold tracking-wider text-blue-600 uppercase">
              Connection &amp; Data Flow Designer
            </p>
            <h2 className="mt-0.5 text-lg font-semibold tracking-tight text-slate-900">
              Signal Routing, Control Loops &amp; Runtime Channels
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {hasFeedbackLoop && (
              <StatusBadge tone="success">
                <RefreshCw className="h-3 w-3" aria-hidden="true" />
                Closed-loop feedback active (non-DAG valid)
              </StatusBadge>
            )}
            <button
              type="button"
              onClick={() => onAddStructuralNode("Control Loop", "controller")}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-2xs transition hover:bg-slate-50"
            >
              <Cpu className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
              + Add Controller Node
            </button>
            <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100/80 p-1">
              <button
                type="button"
                className={`rounded-lg px-3 py-1 text-xs font-medium transition ${
                  mode === "design"
                    ? "bg-white text-slate-900 shadow-2xs"
                    : "text-slate-500 hover:text-slate-800"
                }`}
                onClick={() => setMode("design")}
              >
                Design Mode
              </button>
              <button
                type="button"
                className={`rounded-lg px-3 py-1 text-xs font-medium transition ${
                  mode === "live"
                    ? "bg-white text-emerald-700 shadow-2xs"
                    : "text-slate-500 hover:text-slate-800"
                }`}
                onClick={() => setMode("live")}
              >
                Live Overlay
              </button>
            </div>
          </div>
        </div>

        {/* Visual 3-Stage Signal Flow Pipeline Map */}
        <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/70 px-5 py-3 text-xs">
            <span className="font-semibold text-slate-700">
              Visual Signal Pipeline (Sensors → Controllers → Actuators)
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {(["all", ...FLOW_EDGE_KINDS] as const).map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => setChannelFilter(item)}
                  className={`rounded-lg px-2.5 py-1 font-mono text-[11px] transition ${
                    channelFilter === item
                      ? "bg-slate-900 font-medium text-white"
                      : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  {item}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto bg-[#fafbfd] p-4">
            <svg
              aria-label="Data flow signal topology diagram"
              viewBox={`0 0 ${diagramLayout.svgWidth} ${diagramLayout.svgHeight}`}
              className="mx-auto w-full max-w-[860px]"
            >
              <defs>
                {(["data", "command", "feedback"] as const).map((k) => (
                  <marker
                    key={k}
                    id={`arrow-${k}`}
                    viewBox="0 0 10 10"
                    refX="9"
                    refY="5"
                    markerWidth="6"
                    markerHeight="6"
                    orient="auto-start-reverse"
                  >
                    <path d="M 0 1 L 10 5 L 0 9 z" fill={CHANNEL_COLORS[k]} />
                  </marker>
                ))}
              </defs>

              {/* Column headers */}
              {[
                { label: "SENSORS & FEEDBACK", x: diagramLayout.colX[0] },
                { label: "CONTROLLERS & SERVICES", x: diagramLayout.colX[1] },
                { label: "ACTUATORS", x: diagramLayout.colX[2] },
              ].map((hdr) => (
                <text
                  key={hdr.label}
                  x={hdr.x + diagramLayout.boxW / 2}
                  y={22}
                  textAnchor="middle"
                  fill="#94a3b8"
                  fontSize="10"
                  fontWeight="700"
                  letterSpacing="0.08em"
                >
                  {hdr.label}
                </text>
              ))}

              {/* Curved Bézier signal channels */}
              {visibleFlowEdges.map((edge, idx) => {
                const src = diagramLayout.coords.get(edge.source);
                const tgt = diagramLayout.coords.get(edge.target);
                if (!src || !tgt) return null;
                const color = CHANNEL_COLORS[edge.kind];
                const forward = tgt.col >= src.col;
                const startX = forward ? src.x + diagramLayout.boxW : src.x;
                const endX = forward ? tgt.x : tgt.x + diagramLayout.boxW;
                const startY = src.cy + ((idx % 3) - 1) * 6;
                const endY = tgt.cy + ((idx % 3) - 1) * 6;
                const curveOffset =
                  src.col === tgt.col
                    ? 60 + (idx % 3) * 18
                    : Math.max(45, Math.abs(endX - startX) * 0.45);
                const cp1x = forward ? startX + curveOffset : startX - curveOffset;
                const cp2x = forward ? endX - curveOffset : endX + curveOffset;
                const pathD =
                  src.col === tgt.col
                    ? `M ${src.x + diagramLayout.boxW} ${startY} C ${src.x + diagramLayout.boxW + curveOffset} ${startY}, ${tgt.x + diagramLayout.boxW + curveOffset} ${endY}, ${tgt.x + diagramLayout.boxW} ${endY}`
                    : `M ${startX} ${startY} C ${cp1x} ${startY}, ${cp2x} ${endY}, ${endX} ${endY}`;
                const midX =
                  src.col === tgt.col
                    ? src.x + diagramLayout.boxW + curveOffset * 0.72
                    : (startX + endX) / 2;
                const midY = (startY + endY) / 2 - (forward ? 6 : -12);

                return (
                  <g key={edge.id}>
                    <path
                      d={pathD}
                      fill="none"
                      stroke={color}
                      strokeWidth="2.2"
                      strokeDasharray={edge.kind === "feedback" ? "6 4" : undefined}
                      markerEnd={`url(#arrow-${edge.kind})`}
                    />
                    {edge.topic && (
                      <text
                        x={midX}
                        y={midY}
                        textAnchor="middle"
                        fill={color}
                        fontSize="9.5"
                        fontFamily="ui-monospace, SFMono-Regular, monospace"
                        fontWeight="600"
                      >
                        {edge.topic}
                      </text>
                    )}
                  </g>
                );
              })}

              {/* Node boxes */}
              {graph.nodes.map((node) => {
                const pos = diagramLayout.coords.get(node.id);
                if (!pos) return null;
                const isController = node.kind === "controller" || node.kind === "safety";
                return (
                  <g key={node.id} transform={`translate(${pos.x}, ${pos.y})`}>
                    <rect
                      width={diagramLayout.boxW}
                      height={diagramLayout.boxH}
                      rx="11"
                      fill={isController ? "#0f172a" : "#ffffff"}
                      stroke={isController ? "#2563eb" : "#cbd5e1"}
                      strokeWidth="1.5"
                    />
                    <text
                      x="12"
                      y="19"
                      fill={isController ? "#f8fafc" : "#0f172a"}
                      fontSize="11.5"
                      fontWeight="600"
                    >
                      {node.id}
                    </text>
                    <text
                      x="12"
                      y="33"
                      fill={isController ? "#94a3b8" : "#64748b"}
                      fontSize="9.5"
                      fontFamily="ui-monospace, SFMono-Regular, monospace"
                    >
                      {node.model ?? node.kind}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        </div>

        {/* Smart Channel Builder */}
        <div className="rounded-2xl border border-slate-200/90 bg-white p-5 text-xs shadow-2xs">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <p className="font-semibold text-slate-800">
              Create Data / Command / Feedback Channel
            </p>
            <span className="text-[11px] text-slate-500">
              Closed-loop cycles are permitted on runtime channels; startup{" "}
              <code className="font-mono">depends_on</code> remains an acyclic DAG.
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <select
              aria-label="Flow source node"
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-800 shadow-2xs focus:border-blue-500 focus:outline-none"
              value={resolvedSource}
              onChange={(event) => setSource(event.target.value)}
            >
              {graph.nodes.map((node) => (
                <option key={node.id} value={node.id}>
                  {node.id}
                </option>
              ))}
            </select>

            <ArrowRight className="h-4 w-4 text-slate-400" aria-hidden="true" />

            <select
              aria-label="Flow target node"
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-800 shadow-2xs focus:border-blue-500 focus:outline-none"
              value={resolvedTarget}
              onChange={(event) => setTarget(event.target.value)}
            >
              {graph.nodes.map((node) => (
                <option key={node.id} value={node.id}>
                  {node.id}
                </option>
              ))}
            </select>

            <select
              aria-label="Flow edge kind"
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-800 shadow-2xs focus:border-blue-500 focus:outline-none"
              value={kind}
              onChange={(event) => setKind(event.target.value as FlowEdgeKind)}
            >
              {FLOW_EDGE_KINDS.map((edgeKind) => (
                <option key={edgeKind} value={edgeKind}>
                  {edgeKind}
                </option>
              ))}
            </select>

            <input
              aria-label="Channel topic name"
              type="text"
              className="min-w-[180px] flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-800 shadow-2xs placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 focus:outline-none"
              placeholder="topic/name"
              value={topic}
              onChange={(event) => setTopic(event.target.value)}
            />

            <button
              type="button"
              disabled={!resolvedSource || !resolvedTarget || topic.trim().length === 0}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 font-medium text-white shadow-2xs transition hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-400"
              onClick={() => {
                onAddFlowEdge(resolvedSource, resolvedTarget, kind, topic.trim());
              }}
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Add Channel
            </button>
          </div>

          {/* Manifest-aware port info + 1-click topic suggestions */}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-slate-400">Suggested topics:</span>
              {suggestedTopics.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setTopic(preset)}
                  className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[10.5px] text-slate-600 transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700"
                >
                  {preset}
                </button>
              ))}
            </div>
            {(sourceManifest || targetManifest) && (
              <span className="font-mono text-[10.5px] text-slate-400">
                {sourceManifest
                  ? `out: ${sourceManifest.interfaces.map((i) => i.type).join(", ")}`
                  : "source: custom"}{" "}
                →{" "}
                {targetManifest
                  ? `in: ${targetManifest.interfaces.map((i) => i.type).join(", ")}`
                  : "target: custom"}
              </span>
            )}
          </div>
        </div>

        {/* Active Data Flow Channels Table */}
        <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-2xs">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="inline-flex items-center gap-2 font-semibold text-slate-800">
              <Waves className="h-4 w-4 text-blue-600" aria-hidden="true" />
              Active Data Flow Channels ({visibleFlowEdges.length})
            </span>
            {mode === "live" && (
              <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 font-mono text-[11px] font-medium text-emerald-700">
                {liveSamplingHz !== null
                  ? `Live stream: ${liveSamplingHz.toFixed(1)} Hz · seq #${latestSequence ?? 0}`
                  : "No live SSE stream active"}
              </span>
            )}
          </div>

          {visibleFlowEdges.length === 0 ? (
            <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50/60 py-8 text-center text-xs text-slate-500">
              No data, command, or feedback edges match the current filter.
            </p>
          ) : (
            <ul className="space-y-2 font-mono text-xs">
              {visibleFlowEdges.map((edge) => (
                <li
                  key={edge.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3.5 py-2.5"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge
                      tone={
                        edge.kind === "feedback"
                          ? "warning"
                          : edge.kind === "data"
                            ? "success"
                            : "neutral"
                      }
                    >
                      {edge.kind}
                    </StatusBadge>
                    <span className="font-semibold text-slate-800">{edge.source}</span>
                    <ArrowRight className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                    <span className="font-semibold text-slate-800">{edge.target}</span>
                    {edge.topic && (
                      <span className="rounded-md border border-blue-200/80 bg-blue-50 px-2 py-0.5 text-blue-700">
                        {edge.topic}
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    aria-label={`Remove channel ${edge.id}`}
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1 text-rose-600 transition hover:bg-rose-50"
                    onClick={() => onRemoveFlowEdge(edge.id)}
                  >
                    <Trash2 className="h-3 w-3" aria-hidden="true" />
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
