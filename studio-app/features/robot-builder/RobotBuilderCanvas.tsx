import { useEffect, useMemo, useState } from "react";
import {
  Background,
  Controls,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  applyNodeChanges,
  type Connection,
  type Edge,
  type Node,
  type NodeChange,
  type NodeProps,
} from "@xyflow/react";
import {
  ArrowRight,
  Code2,
  Cpu,
  GitBranch,
  LayoutGrid,
  Link2,
  Package,
  Plus,
  Sliders,
  Trash2,
} from "lucide-react";
import {
  BUILTIN_COMPONENT_CATALOG,
  type BuiltInModelSpec,
  type ComponentDefinition,
  type RobotConfig,
} from "@hiyelx/config-engine";
import {
  STUDIO_EDGE_KINDS,
  validateDependencyDag,
  type GraphEdge,
  type GraphNode,
  type RobotGraphDocument,
  type StudioEdgeKind,
} from "@hiyelx/graph-engine";
import { BUILTIN_MANIFEST_CATALOG } from "@hiyelx/manifest-engine";
import type { CanvasLayoutDocument } from "@hiyelx/project-engine";
import {
  HardwareVisual,
  MODEL_SETTING_SCHEMAS,
  StatusBadge,
  formatComponentQuickSpecs,
} from "@hiyelx/ui";

const EDGE_META: Record<
  StudioEdgeKind,
  { readonly color: string; readonly label: string; readonly hint: string }
> = {
  dependency: {
    color: "#2563eb",
    label: "dependency",
    hint: "Startup order (syncs to depends_on in YAML; acyclic DAG)",
  },
  data: {
    color: "#059669",
    label: "data",
    hint: "Sensor or telemetry data stream",
  },
  command: {
    color: "#d97706",
    label: "command",
    hint: "Control setpoint / actuator command channel",
  },
  feedback: {
    color: "#e11d48",
    label: "feedback",
    hint: "Closed-loop state feedback (cycles allowed)",
  },
  physical_connection: {
    color: "#64748b",
    label: "physical_connection",
    hint: "Mechanical / wiring mount relationship",
  },
};

const CATEGORY_ACCENT: Record<string, string> = {
  actuator: "bg-blue-500",
  feedback: "bg-emerald-500",
  spatial: "bg-violet-500",
  vision: "bg-sky-500",
  service: "bg-slate-800",
};

interface BuilderNodeData extends Record<string, unknown> {
  readonly graphNode: GraphNode;
  readonly component: ComponentDefinition | null;
  readonly inCount: number;
  readonly outCount: number;
  readonly isSelected: boolean;
}

function RobotComponentNode({ data }: NodeProps<Node<BuilderNodeData>>) {
  const { graphNode, component, inCount, outCount, isSelected } = data;
  const specs = formatComponentQuickSpecs(graphNode.model, component?.settings);
  const accent =
    graphNode.kind === "controller" || graphNode.kind === "safety"
      ? "bg-slate-900"
      : (CATEGORY_ACCENT[graphNode.category ?? ""] ?? "bg-blue-500");

  return (
    <div
      className={`relative w-[248px] overflow-hidden rounded-2xl border bg-white text-left transition ${
        isSelected
          ? "border-blue-500 shadow-[0_10px_28px_rgba(37,99,235,0.16)] ring-2 ring-blue-500/20"
          : "border-slate-200/95 shadow-[0_2px_10px_rgba(15,23,42,0.06)] hover:border-slate-300"
      }`}
    >
      <Handle
        type="target"
        position={Position.Left}
        style={{
          width: 11,
          height: 11,
          background: "#2563eb",
          border: "2px solid #ffffff",
          boxShadow: "0 0 0 1px #cbd5e1",
        }}
      />
      <Handle
        type="source"
        position={Position.Right}
        style={{
          width: 11,
          height: 11,
          background: "#0f172a",
          border: "2px solid #ffffff",
          boxShadow: "0 0 0 1px #cbd5e1",
        }}
      />

      <div className={`h-1 w-full ${accent}`} />

      <div className="flex items-start gap-2.5 p-3">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-slate-100 bg-slate-50/90">
          <HardwareVisual
            model={graphNode.model}
            category={graphNode.category}
            kind={graphNode.kind}
            size="sm"
          />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-1.5">
            <span className="truncate text-xs font-semibold text-slate-900">
              {graphNode.label}
            </span>
            <span className="shrink-0 rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[9.5px] font-medium text-slate-600">
              {graphNode.category ?? graphNode.kind}
            </span>
          </div>
          <p className="mt-0.5 truncate font-mono text-[10.5px] text-slate-500">
            {graphNode.id}
            {graphNode.model ? ` · ${graphNode.model}` : ""}
          </p>
        </div>
      </div>

      <div className="flex items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/60 px-3 py-1.5">
        <div className="flex flex-wrap gap-1">
          {specs.length > 0 ? (
            specs.slice(0, 2).map((chip) => (
              <span
                key={chip}
                className="rounded bg-white px-1.5 py-0.5 font-mono text-[9.5px] text-slate-600 ring-1 ring-slate-200/80"
              >
                {chip}
              </span>
            ))
          ) : (
            <span className="font-mono text-[9.5px] text-slate-400">
              {graphNode.component_id ? "default config" : "logical node"}
            </span>
          )}
        </div>
        <span className="shrink-0 font-mono text-[9.5px] text-slate-400">
          {inCount} in · {outCount} out
        </span>
      </div>
    </div>
  );
}

const NODE_TYPES = {
  hiyelxComponent: RobotComponentNode,
};

export function RobotBuilderCanvas({
  graph,
  layout,
  robotConfig,
  selectedNodeId,
  activeEdgeKind,
  onSelectNode,
  onChangeEdgeKind,
  onAddComponent,
  onAddStructuralNode,
  onUpdateComponentSettings,
  onToggleComponentDependency,
  onDeleteSelectedNode,
  onConnectEdge,
  onRemoveEdge,
  onUpdateEdge,
  onNodePositionChange,
  onAutoLayout,
  onOpenInYaml,
  onOpenCatalog,
}: {
  readonly graph: RobotGraphDocument;
  readonly layout: CanvasLayoutDocument;
  readonly robotConfig: RobotConfig | null;
  readonly selectedNodeId: string | null;
  readonly activeEdgeKind: StudioEdgeKind;
  readonly onSelectNode: (nodeId: string | null) => void;
  readonly onChangeEdgeKind: (kind: StudioEdgeKind) => void;
  readonly onAddComponent: (spec: BuiltInModelSpec) => void;
  readonly onAddStructuralNode: (label: string, kind: "controller" | "safety") => void;
  readonly onUpdateComponentSettings: (
    componentId: string,
    settings: Record<string, unknown>,
  ) => void;
  readonly onToggleComponentDependency: (componentId: string, dependencyId: string) => void;
  readonly onDeleteSelectedNode: () => void;
  readonly onConnectEdge: (
    source: string,
    target: string,
    kind: StudioEdgeKind,
    topic?: string,
  ) => void;
  readonly onRemoveEdge: (edgeId: string) => void;
  readonly onUpdateEdge: (
    edgeId: string,
    patch: { kind?: StudioEdgeKind; topic?: string | null },
  ) => void;
  readonly onNodePositionChange: (nodeId: string, position: { x: number; y: number }) => void;
  readonly onAutoLayout: () => void;
  readonly onOpenInYaml: () => void;
  readonly onOpenCatalog: () => void;
}) {
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [connectTargetId, setConnectTargetId] = useState<string>("");
  const [connectTopic, setConnectTopic] = useState<string>("");
  const [newSettingKey, setNewSettingKey] = useState<string>("");
  const [newSettingValue, setNewSettingValue] = useState<string>("");
  const [paletteExpanded, setPaletteExpanded] = useState<boolean>(false);

  const dagValidation = useMemo(() => validateDependencyDag(graph), [graph]);

  const componentById = useMemo(() => {
    const map = new Map<string, ComponentDefinition>();
    for (const comp of robotConfig?.components ?? []) {
      map.set(comp.id, comp);
    }
    return map;
  }, [robotConfig]);

  const derivedRfNodes: Node<BuilderNodeData>[] = useMemo(() => {
    const inCounts = new Map<string, number>();
    const outCounts = new Map<string, number>();
    for (const edge of graph.edges) {
      outCounts.set(edge.source, (outCounts.get(edge.source) ?? 0) + 1);
      inCounts.set(edge.target, (inCounts.get(edge.target) ?? 0) + 1);
    }
    return graph.nodes.map((node, index) => {
      const pos = layout.positions[node.id] ?? {
        x: 60 + (index % 3) * 300,
        y: 80 + Math.floor(index / 3) * 190,
      };
      const isSelected = node.id === selectedNodeId;
      return {
        id: node.id,
        type: "hiyelxComponent",
        position: pos,
        selected: isSelected,
        data: {
          graphNode: node,
          component: node.component_id ? (componentById.get(node.component_id) ?? null) : null,
          inCount: inCounts.get(node.id) ?? 0,
          outCount: outCounts.get(node.id) ?? 0,
          isSelected,
        },
      };
    });
  }, [graph.nodes, graph.edges, layout.positions, selectedNodeId, componentById]);

  const [rfNodes, setRfNodes] = useState<Node<BuilderNodeData>[]>(derivedRfNodes);
  useEffect(() => {
    setRfNodes(derivedRfNodes);
  }, [derivedRfNodes]);

  const rfEdges: Edge[] = useMemo(
    () =>
      graph.edges.map((edge) => {
        const meta = EDGE_META[edge.kind];
        const isSelected = edge.id === selectedEdgeId;
        return {
          id: edge.id,
          source: edge.source,
          target: edge.target,
          selected: isSelected,
          label: edge.topic ? `${edge.kind}: ${edge.topic}` : edge.kind,
          animated: edge.kind === "feedback" || edge.kind === "data",
          markerEnd: {
            type: MarkerType.ArrowClosed,
            color: meta.color,
            width: 18,
            height: 18,
          },
          style: {
            stroke: meta.color,
            strokeWidth: isSelected ? 3 : 2,
            strokeDasharray: edge.kind === "feedback" ? "6 4" : undefined,
          },
          labelStyle: {
            fill: isSelected ? "#0f172a" : "#334155",
            fontSize: 10,
            fontWeight: isSelected ? 700 : 500,
          },
          labelBgStyle: { fill: "#ffffff", fillOpacity: 0.94 },
          labelBgPadding: [6, 3] as [number, number],
          labelBgBorderRadius: 6,
        };
      }),
    [graph.edges, selectedEdgeId],
  );

  const selectedNode = useMemo(
    () => graph.nodes.find((n) => n.id === selectedNodeId) ?? null,
    [graph.nodes, selectedNodeId],
  );
  const selectedComponent = useMemo(
    () =>
      selectedNode?.component_id ? (componentById.get(selectedNode.component_id) ?? null) : null,
    [selectedNode, componentById],
  );
  const selectedManifest = useMemo(
    () =>
      selectedNode?.model
        ? (BUILTIN_MANIFEST_CATALOG.find((m) => m.model === selectedNode.model) ?? null)
        : null,
    [selectedNode],
  );
  const selectedEdge: GraphEdge | null = useMemo(
    () => graph.edges.find((e) => e.id === selectedEdgeId) ?? null,
    [graph.edges, selectedEdgeId],
  );

  const selectedNodeEdges = useMemo(
    () =>
      selectedNode
        ? graph.edges.filter((e) => e.source === selectedNode.id || e.target === selectedNode.id)
        : [],
    [graph.edges, selectedNode],
  );

  const otherNodes = useMemo(
    () => graph.nodes.filter((n) => n.id !== selectedNodeId),
    [graph.nodes, selectedNodeId],
  );
  const resolvedConnectTarget = otherNodes.some((n) => n.id === connectTargetId)
    ? connectTargetId
    : (otherNodes[0]?.id ?? "");

  const isJsdom = typeof navigator !== "undefined" && navigator.userAgent.includes("jsdom");

  function handleNodesChange(changes: NodeChange<Node<BuilderNodeData>>[]) {
    setRfNodes((prev) => applyNodeChanges(changes, prev));
  }

  function handleConnect(connection: Connection) {
    if (connection.source && connection.target) {
      const topic =
        activeEdgeKind === "dependency" || activeEdgeKind === "physical_connection"
          ? undefined
          : `${connection.source}/${activeEdgeKind}`;
      onConnectEdge(connection.source, connection.target, activeEdgeKind, topic);
    }
  }

  function wouldCreateDependencyCycle(componentId: string, candidateDepId: string): boolean {
    if (componentId === candidateDepId) return true;
    const simulatedEdges: GraphEdge[] = [
      ...graph.edges,
      {
        id: "__sim_dep__",
        source: candidateDepId,
        target: componentId,
        kind: "dependency",
      },
    ];
    return !validateDependencyDag({ ...graph, edges: simulatedEdges }).ok;
  }

  function handleSettingFieldChange(key: string, nextVal: unknown) {
    if (!selectedComponent) return;
    onUpdateComponentSettings(selectedComponent.id, {
      ...selectedComponent.settings,
      [key]: nextVal,
    });
  }

  function handleAddCustomSetting() {
    if (!selectedComponent || newSettingKey.trim().length === 0) return;
    const trimmedKey = newSettingKey.trim();
    const raw = newSettingValue.trim();
    let parsedVal: unknown = raw;
    if (raw === "true") parsedVal = true;
    else if (raw === "false") parsedVal = false;
    else if (raw.length > 0 && Number.isFinite(Number(raw))) parsedVal = Number(raw);
    onUpdateComponentSettings(selectedComponent.id, {
      ...selectedComponent.settings,
      [trimmedKey]: parsedVal,
    });
    setNewSettingKey("");
    setNewSettingValue("");
  }

  const schemaFields = selectedComponent
    ? (MODEL_SETTING_SCHEMAS[selectedComponent.model] ?? [])
    : [];
  const schemaFieldKeys = new Set(schemaFields.map((f) => f.key));
  const extraSettingsEntries = selectedComponent
    ? Object.entries(selectedComponent.settings).filter(([k]) => !schemaFieldKeys.has(k))
    : [];

  return (
    <section
      aria-label="Visual Robot Builder"
      className="flex min-h-0 flex-1 flex-col bg-[#f6f8fb] text-slate-900"
    >
      {/* Top Action & Quick-Add Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-200/80 bg-white px-5 py-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-xs font-medium text-slate-500">Quick add</span>
          {(paletteExpanded
            ? BUILTIN_COMPONENT_CATALOG
            : BUILTIN_COMPONENT_CATALOG.slice(0, 7)
          ).map((spec) => (
            <button
              key={spec.model}
              type="button"
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50/80 px-2.5 py-1 font-mono text-[11.5px] text-slate-700 transition hover:border-blue-300 hover:bg-blue-50/70 hover:text-blue-700"
              onClick={() => {
                setSelectedEdgeId(null);
                onAddComponent(spec);
              }}
            >
              <Plus className="h-3 w-3 text-blue-600" aria-hidden="true" />
              {spec.model}
            </button>
          ))}
          <button
            type="button"
            className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-500 transition hover:bg-slate-50 hover:text-slate-900"
            onClick={() => setPaletteExpanded((prev) => !prev)}
          >
            {paletteExpanded ? "Less" : `+${BUILTIN_COMPONENT_CATALOG.length - 7} more`}
          </button>
          <button
            type="button"
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-white transition hover:bg-slate-800"
            onClick={() => {
              setSelectedEdgeId(null);
              onAddStructuralNode("Motion Controller", "controller");
            }}
          >
            <Cpu className="h-3 w-3 text-sky-300" aria-hidden="true" />
            + Controller
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="edge-kind-select" className="text-xs font-medium text-slate-500">
            Edge type
          </label>
          <select
            id="edge-kind-select"
            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 shadow-2xs focus:border-blue-500 focus:outline-none"
            value={activeEdgeKind}
            onChange={(event) => onChangeEdgeKind(event.target.value as StudioEdgeKind)}
          >
            {STUDIO_EDGE_KINDS.map((kind) => (
              <option key={kind} value={kind}>
                {kind}
              </option>
            ))}
          </select>

          <button
            type="button"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 shadow-2xs transition hover:bg-slate-50"
            onClick={onAutoLayout}
          >
            <LayoutGrid className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
            Auto-Layout (ELK)
          </button>

          <button
            type="button"
            disabled={selectedNodeId === null}
            className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-medium text-rose-700 transition hover:bg-rose-100 disabled:opacity-40"
            onClick={onDeleteSelectedNode}
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            Remove node
          </button>
        </div>
      </div>

      {/* Architecture Status Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/70 bg-slate-50/90 px-5 py-1.5 text-xs">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1.5 text-slate-600">
            <GitBranch className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
            {graph.nodes.length} nodes · {graph.edges.length} connections
          </span>
          <span className="hidden items-center gap-2 text-[11px] text-slate-400 md:inline-flex">
            {STUDIO_EDGE_KINDS.map((kind) => (
              <span key={kind} className="inline-flex items-center gap-1">
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: EDGE_META[kind].color }}
                />
                {kind}
              </span>
            ))}
          </span>
        </div>
        {dagValidation.ok ? (
          <StatusBadge tone="success">Lifecycle depends_on DAG valid</StatusBadge>
        ) : (
          <StatusBadge tone="error">{dagValidation.message}</StatusBadge>
        )}
      </div>

      {/* Main Split: Interactive Visual Canvas + Right Viam-Style Live Inspector */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <div className="relative min-h-[340px] flex-1 bg-[#f6f8fb]">
          {isJsdom ? (
            <div className="grid grid-cols-2 gap-3 p-5" data-testid="robot-builder-node-list">
              {graph.nodes.map((node) => {
                const comp = node.component_id ? componentById.get(node.component_id) : undefined;
                const specs = formatComponentQuickSpecs(node.model, comp?.settings);
                return (
                  <button
                    key={node.id}
                    type="button"
                    className={`flex items-start gap-3 rounded-2xl border p-3.5 text-left transition ${
                      node.id === selectedNodeId
                        ? "border-blue-500 bg-blue-50/50 shadow-xs ring-2 ring-blue-100"
                        : "border-slate-200 bg-white shadow-2xs hover:border-slate-300"
                    }`}
                    onClick={() => {
                      setSelectedEdgeId(null);
                      onSelectNode(node.id);
                    }}
                  >
                    <HardwareVisual
                      model={node.model}
                      category={node.category}
                      kind={node.kind}
                      size="sm"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-xs font-semibold text-slate-900">
                          {node.label}
                        </span>
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600">
                          {node.category ?? node.kind}
                        </span>
                      </div>
                      <p className="mt-0.5 font-mono text-[11px] text-slate-500">
                        {node.id} · {node.model ?? "structural node"}
                      </p>
                      {specs.length > 0 && (
                        <div className="mt-1.5 flex flex-wrap gap-1">
                          {specs.map((chip) => (
                            <span
                              key={chip}
                              className="rounded bg-slate-50 px-1.5 py-0.5 font-mono text-[10px] text-slate-600 ring-1 ring-slate-200/80"
                            >
                              {chip}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          ) : (
            <ReactFlow
              nodes={rfNodes}
              edges={rfEdges}
              nodeTypes={NODE_TYPES}
              fitView
              onNodesChange={handleNodesChange}
              onNodeDragStop={(_event, node) => {
                onNodePositionChange(node.id, {
                  x: Math.round(node.position.x),
                  y: Math.round(node.position.y),
                });
              }}
              onNodeClick={(_event, node) => {
                setSelectedEdgeId(null);
                onSelectNode(node.id);
              }}
              onEdgeClick={(_event, edge) => {
                onSelectNode(null);
                setSelectedEdgeId(edge.id);
              }}
              onPaneClick={() => {
                onSelectNode(null);
                setSelectedEdgeId(null);
              }}
              onConnect={handleConnect}
            >
              <Background color="#cbd5e1" gap={22} size={1.5} />
              <Controls />
            </ReactFlow>
          )}
        </div>

        {/* Right Viam-Style Live Component & Routing Inspector */}
        <aside
          aria-label="Builder Live Inspector"
          className="flex w-[360px] shrink-0 flex-col overflow-y-auto border-l border-slate-200/80 bg-white p-5"
        >
          {selectedNode !== null ? (
            <div className="space-y-5 text-xs">
              {/* Hardware Visual Card */}
              <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white">
                <div
                  className="relative flex h-28 items-center justify-center border-b border-slate-100"
                  style={{
                    background:
                      "radial-gradient(65% 85% at 50% 80%, #eff6ff 0%, #f8fafc 60%, #f1f5f9 100%)",
                  }}
                >
                  <span className="absolute top-2.5 right-2.5 rounded-full border border-slate-200 bg-white/90 px-2 py-0.5 font-mono text-[10px] font-medium text-slate-600">
                    {selectedNode.category ?? selectedNode.kind}
                  </span>
                  <HardwareVisual
                    model={selectedNode.model}
                    category={selectedNode.category}
                    kind={selectedNode.kind}
                    size="lg"
                  />
                </div>
                <div className="p-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900">{selectedNode.label}</h3>
                      <p className="mt-0.5 font-mono text-[11px] text-blue-600">
                        {selectedNode.id}
                        {selectedNode.model ? ` · ${selectedNode.model}` : ""}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={onOpenInYaml}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                    >
                      <Code2 className="h-3 w-3" aria-hidden="true" />
                      YAML
                    </button>
                  </div>
                  {selectedManifest && selectedManifest.capabilities.length > 0 && (
                    <div className="mt-2.5 flex flex-wrap gap-1">
                      {selectedManifest.capabilities.slice(0, 4).map((cap) => (
                        <span
                          key={cap}
                          className="rounded-md border border-emerald-200/80 bg-emerald-50 px-1.5 py-0.5 font-mono text-[10px] text-emerald-700"
                        >
                          {cap}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Live Parameters / Settings Editor (syncs straight to robot.yaml) */}
              {selectedComponent !== null && (
                <div className="space-y-3 rounded-2xl border border-slate-200/90 bg-slate-50/60 p-4">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
                      <Sliders className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
                      Live Parameters (YAML Sync)
                    </span>
                    <span className="font-mono text-[10px] text-emerald-700">Live</span>
                  </div>

                  <div className="space-y-2.5">
                    {schemaFields.map((field) => {
                      const currentVal = selectedComponent.settings[field.key];
                      const inputId = `builder-setting-${selectedComponent.id}-${field.key}`;
                      return (
                        <div key={field.key}>
                          <label
                            htmlFor={inputId}
                            className="mb-1 flex items-center justify-between text-[11px] font-medium text-slate-600"
                          >
                            <span>{field.label}</span>
                            {field.unit && (
                              <span className="font-mono text-[10px] text-slate-400">
                                {field.unit}
                              </span>
                            )}
                          </label>
                          {field.type === "select" && field.options ? (
                            <select
                              id={inputId}
                              aria-label={`${selectedComponent.id} ${field.key}`}
                              value={String(currentVal ?? field.options[0] ?? "")}
                              onChange={(event) =>
                                handleSettingFieldChange(field.key, event.target.value)
                              }
                              className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-blue-500 focus:outline-none"
                            >
                              {field.options.map((opt) => (
                                <option key={opt} value={opt}>
                                  {opt}
                                </option>
                              ))}
                            </select>
                          ) : field.type === "number" ? (
                            <input
                              id={inputId}
                              aria-label={`${selectedComponent.id} ${field.key}`}
                              type="number"
                              step={field.step ?? 1}
                              value={typeof currentVal === "number" ? currentVal : ""}
                              onChange={(event) => {
                                const parsed = Number(event.target.value);
                                if (Number.isFinite(parsed)) {
                                  handleSettingFieldChange(field.key, parsed);
                                }
                              }}
                              className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-blue-500 focus:outline-none"
                            />
                          ) : (
                            <input
                              id={inputId}
                              aria-label={`${selectedComponent.id} ${field.key}`}
                              type="text"
                              value={String(currentVal ?? "")}
                              onChange={(event) =>
                                handleSettingFieldChange(field.key, event.target.value)
                              }
                              className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-blue-500 focus:outline-none"
                            />
                          )}
                        </div>
                      );
                    })}

                    {extraSettingsEntries.map(([key, value]) => (
                      <div key={key} className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[11px] text-slate-600">{key}</span>
                        <input
                          aria-label={`${selectedComponent.id} ${key}`}
                          type="text"
                          value={String(value ?? "")}
                          onChange={(event) => {
                            const raw = event.target.value;
                            const num = Number(raw);
                            handleSettingFieldChange(
                              key,
                              raw.trim() !== "" && Number.isFinite(num) ? num : raw,
                            );
                          }}
                          className="w-36 rounded-lg border border-slate-200 bg-white px-2 py-1 font-mono text-[11px] text-slate-800"
                        />
                      </div>
                    ))}
                  </div>

                  {/* Add Custom Setting */}
                  <div className="flex items-center gap-1.5 border-t border-slate-200/80 pt-2.5">
                    <input
                      aria-label="New parameter key"
                      type="text"
                      placeholder="key"
                      value={newSettingKey}
                      onChange={(e) => setNewSettingKey(e.target.value)}
                      className="w-24 rounded-lg border border-slate-200 bg-white px-2 py-1 font-mono text-[11px] text-slate-800 placeholder:text-slate-400"
                    />
                    <input
                      aria-label="New parameter value"
                      type="text"
                      placeholder="value"
                      value={newSettingValue}
                      onChange={(e) => setNewSettingValue(e.target.value)}
                      className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2 py-1 font-mono text-[11px] text-slate-800 placeholder:text-slate-400"
                    />
                    <button
                      type="button"
                      disabled={newSettingKey.trim().length === 0}
                      onClick={handleAddCustomSetting}
                      className="rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-400"
                    >
                      Set
                    </button>
                  </div>
                </div>
              )}

              {/* Lifecycle Dependencies (depends_on) */}
              {selectedComponent !== null && robotConfig !== null && (
                <div className="space-y-2.5 rounded-2xl border border-slate-200/90 bg-white p-4">
                  <div>
                    <p className="font-semibold text-slate-800">Lifecycle Dependencies (depends_on)</p>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      Components that must start before{" "}
                      <code className="font-mono text-slate-700">{selectedComponent.id}</code>.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {robotConfig.components
                      .filter((c) => c.id !== selectedComponent.id)
                      .map((candidate) => {
                        const isDep = selectedComponent.depends_on.includes(candidate.id);
                        const blockedByCycle =
                          !isDep && wouldCreateDependencyCycle(selectedComponent.id, candidate.id);
                        return (
                          <button
                            key={candidate.id}
                            type="button"
                            disabled={blockedByCycle}
                            title={
                              blockedByCycle
                                ? "Adding this dependency would create a startup cycle"
                                : undefined
                            }
                            onClick={() =>
                              onToggleComponentDependency(selectedComponent.id, candidate.id)
                            }
                            className={`rounded-lg border px-2.5 py-1 font-mono text-[11px] transition ${
                              isDep
                                ? "border-blue-500 bg-blue-50 font-semibold text-blue-700"
                                : blockedByCycle
                                  ? "border-slate-100 bg-slate-50 text-slate-300 line-through"
                                  : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50"
                            }`}
                          >
                            {isDep ? "✓ " : "+ "}
                            {candidate.id}
                          </button>
                        );
                      })}
                    {robotConfig.components.length <= 1 && (
                      <span className="text-[11px] text-slate-400">
                        Add another component to define dependencies.
                      </span>
                    )}
                  </div>
                </div>
              )}

              {/* Quick Connect / Route Signal */}
              {otherNodes.length > 0 && (
                <div className="space-y-2.5 rounded-2xl border border-slate-200/90 bg-white p-4">
                  <p className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
                    <Link2 className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
                    Route Connection From {selectedNode.id}
                  </p>
                  <div className="space-y-2">
                    <div className="flex items-center gap-2">
                      <select
                        aria-label="Inspector target node"
                        value={resolvedConnectTarget}
                        onChange={(e) => setConnectTargetId(e.target.value)}
                        className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-800"
                      >
                        {otherNodes.map((node) => (
                          <option key={node.id} value={node.id}>
                            → {node.id}
                          </option>
                        ))}
                      </select>
                      <select
                        aria-label="Inspector edge kind"
                        value={activeEdgeKind}
                        onChange={(e) => onChangeEdgeKind(e.target.value as StudioEdgeKind)}
                        className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 font-mono text-[11px] text-slate-800"
                      >
                        {STUDIO_EDGE_KINDS.map((kind) => (
                          <option key={kind} value={kind}>
                            {kind}
                          </option>
                        ))}
                      </select>
                    </div>
                    {activeEdgeKind !== "dependency" && activeEdgeKind !== "physical_connection" && (
                      <input
                        aria-label="Inspector route topic"
                        type="text"
                        placeholder={`Topic (e.g. ${selectedNode.id}/${activeEdgeKind})`}
                        value={connectTopic}
                        onChange={(e) => setConnectTopic(e.target.value)}
                        className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-800 placeholder:text-slate-400"
                      />
                    )}
                    <button
                      type="button"
                      disabled={!resolvedConnectTarget}
                      onClick={() => {
                        if (!resolvedConnectTarget) return;
                        const topic =
                          activeEdgeKind === "dependency" || activeEdgeKind === "physical_connection"
                            ? undefined
                            : connectTopic.trim() || `${selectedNode.id}/${activeEdgeKind}`;
                        onConnectEdge(selectedNode.id, resolvedConnectTarget, activeEdgeKind, topic);
                        setConnectTopic("");
                      }}
                      className="w-full rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-400"
                    >
                      Connect ({activeEdgeKind})
                    </button>
                  </div>

                  {selectedNodeEdges.length > 0 && (
                    <ul className="space-y-1.5 border-t border-slate-100 pt-2.5">
                      {selectedNodeEdges.map((edge) => (
                        <li
                          key={edge.id}
                          className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-2.5 py-1.5 font-mono text-[10.5px]"
                        >
                          <span className="truncate text-slate-700">
                            <span
                              className="mr-1.5 inline-block h-2 w-2 rounded-full"
                              style={{ backgroundColor: EDGE_META[edge.kind].color }}
                            />
                            {edge.source} → {edge.target}
                            {edge.topic ? ` (${edge.topic})` : ""}
                          </span>
                          <button
                            type="button"
                            aria-label={`Remove connection ${edge.id}`}
                            onClick={() => onRemoveEdge(edge.id)}
                            className="shrink-0 text-slate-400 hover:text-rose-600"
                          >
                            <Trash2 className="h-3 w-3" aria-hidden="true" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
          ) : selectedEdge !== null ? (
            <div className="space-y-4 text-xs">
              <div>
                <p className="text-[11px] font-semibold tracking-wider text-blue-600 uppercase">
                  Connection Inspector
                </p>
                <h3 className="mt-1 flex items-center gap-1.5 font-mono text-sm font-semibold text-slate-900">
                  {selectedEdge.source}
                  <ArrowRight className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                  {selectedEdge.target}
                </h3>
              </div>

              <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
                <div>
                  <label className="mb-1 block font-medium text-slate-600">Connection Type</label>
                  <select
                    aria-label="Selected edge kind"
                    value={selectedEdge.kind}
                    onChange={(e) =>
                      onUpdateEdge(selectedEdge.id, { kind: e.target.value as StudioEdgeKind })
                    }
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-800"
                  >
                    {STUDIO_EDGE_KINDS.map((kind) => (
                      <option key={kind} value={kind}>
                        {kind}
                      </option>
                    ))}
                  </select>
                  <p className="mt-1 text-[11px] text-slate-500">
                    {EDGE_META[selectedEdge.kind].hint}
                  </p>
                </div>

                {selectedEdge.kind !== "dependency" && (
                  <div>
                    <label className="mb-1 block font-medium text-slate-600">Topic / Channel</label>
                    <input
                      aria-label="Selected edge topic"
                      type="text"
                      value={selectedEdge.topic ?? ""}
                      onChange={(e) =>
                        onUpdateEdge(selectedEdge.id, { topic: e.target.value || null })
                      }
                      placeholder="robot/topic"
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-800"
                    />
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => {
                    onRemoveEdge(selectedEdge.id);
                    setSelectedEdgeId(null);
                  }}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 font-medium text-rose-700 hover:bg-rose-100"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Remove Connection
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-5 text-xs">
              <div>
                <p className="text-[11px] font-semibold tracking-wider text-blue-600 uppercase">
                  Robot Architecture
                </p>
                <h3 className="mt-0.5 text-sm font-semibold text-slate-900">
                  Topology &amp; Startup Order
                </h3>
                <p className="mt-1 leading-relaxed text-slate-500">
                  Select any component on the canvas to inspect its hardware visual, edit live YAML
                  parameters, or drag between handles to route signals.
                </p>
              </div>

              {dagValidation.ok && dagValidation.order.length > 0 && (
                <div className="rounded-2xl border border-slate-200/90 bg-slate-50/70 p-4">
                  <p className="mb-2 font-semibold text-slate-700">
                    Deterministic Startup Sequence ({dagValidation.order.length})
                  </p>
                  <ol className="space-y-1.5">
                    {dagValidation.order.map((nodeId, idx) => {
                      const node = graph.nodes.find((n) => n.id === nodeId);
                      return (
                        <li key={nodeId}>
                          <button
                            type="button"
                            onClick={() => onSelectNode(nodeId)}
                            className="flex w-full items-center justify-between rounded-lg border border-slate-200/80 bg-white px-2.5 py-1.5 text-left transition hover:border-blue-300 hover:bg-blue-50/40"
                          >
                            <span className="inline-flex items-center gap-2 font-mono text-[11px] font-medium text-slate-800">
                              <span className="grid h-4 w-4 place-items-center rounded-full bg-slate-100 text-[10px] text-slate-500">
                                {idx + 1}
                              </span>
                              {nodeId}
                            </span>
                            <span className="font-mono text-[10px] text-slate-400">
                              {node?.model ?? node?.kind}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ol>
                </div>
              )}

              <div className="flex flex-col gap-2">
                <button
                  type="button"
                  onClick={onOpenCatalog}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 font-medium text-slate-700 shadow-2xs transition hover:bg-slate-50"
                >
                  <Package className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
                  Browse Full Component Catalog
                </button>
                <button
                  type="button"
                  onClick={onOpenInYaml}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 font-medium text-slate-700 shadow-2xs transition hover:bg-slate-50"
                >
                  <Code2 className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
                  Edit Raw hiyelx.yaml
                </button>
              </div>
            </div>
          )}
        </aside>
      </div>
    </section>
  );
}
