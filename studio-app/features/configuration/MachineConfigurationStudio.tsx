import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  BadgeCheck,
  BellRing,
  Blocks,
  BookOpen,
  Box,
  Calendar,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  CloudOff,
  Code2,
  Compass,
  Copy,
  Cpu,
  Download,
  Eye,
  EyeOff,
  FileCode2,
  Folder,
  FolderOpen,
  FolderPlus,
  GitBranch,
  GitCompare,
  Globe,
  Info,
  Laptop,
  Link2,
  Network,
  Plug,
  Plus,
  Redo2,
  RotateCcw,
  Scale,
  Server,
  ShieldCheck,
  Sliders,
  Sparkles,
  Star,
  Tag,
  Terminal,
  Trash2,
  Undo2,
  UserCheck,
  Wand2,
  Wifi,
  X,
} from "lucide-react";
import { YamlCodeEditor } from "@hiyelx/code-editor";
import {
  BACKEND_MODES,
  PHYSICS_ENGINES,
  type BackendMode,
  type ConfigValidationDiagnostic,
  type PhysicsEngine,
  type RobotConfig,
} from "@hiyelx/config-engine";
import type {
  RobotGraphDocument,
  StudioEdgeKind,
  validateDependencyDag,
} from "@hiyelx/graph-engine";
import { HardwareVisual } from "@hiyelx/ui";
import {
  ASSISTED_SETUP_RECIPES,
  BUILTIN_SERVICE_BLOCKS,
  findComponentProfile,
  generateMachinePythonSdkCode,
  getPartJobs,
  getPartServices,
  getPartTriggers,
  slugifyName,
  type AssistedSetupRecipe,
  type BuilderFolder,
  type JobScheduleKind,
  type JobTaskKind,
  type LocationNode,
  type MachineFleetRecord,
  type MachinePart,
  type MaintenanceWindow,
  type PartJobBlock,
  type PartServiceBlock,
  type PartTriggerBlock,
  type RobotTemplateSpec,
  type TriggerActionKind,
  type TriggerEventKind,
  type TriggerOperatorKind,
  type WeekdayCode,
  type Workspace,
} from "@hiyelx/workspace-engine";
import {
  serializeEnvironmentYaml,
  type SharedSimulationScene,
} from "../simulation/sceneTypes.ts";
import {
  ComponentCatalogModal,
  type AddComponentModalPayload,
  type CatalogModalTab,
} from "./ComponentCatalogModal.tsx";
import { DiffPanel } from "./DiffPanel.tsx";
import { WorkingEnvironmentPanel } from "./WorkingEnvironmentPanel.tsx";

export type MachineConfigMode = "connection" | "builder" | "code";

type ConnectionNodeSelection = "studio" | "cloud" | "main" | string;
type ComponentDrawerTab = "json" | "docs";
type BuilderInspectorPanel =
  | { readonly kind: "component"; readonly componentId: string }
  | { readonly kind: "environment" }
  | { readonly kind: "services" }
  | { readonly kind: "triggers" }
  | { readonly kind: "jobs" }
  | { readonly kind: "assisted" }
  | { readonly kind: "maintenance" }
  | { readonly kind: "sub_parts" }
  | { readonly kind: "remote_parts" };

type CodeEditorTab =
  | "robot_v2"
  | "graph_yaml"
  | "environment_yaml"
  | "machine_v3_yaml"
  | "machine_v3_json"
  | "diff"
  | "python_sdk";

const WEEKDAYS: readonly WeekdayCode[] = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];

interface FlowchartPositionedNode {
  readonly id: string;
  readonly model: string;
  readonly category: string;
  readonly dependsOn: readonly string[];
  readonly settings: Readonly<Record<string, unknown>>;
  readonly folderName: string | null;
  readonly level: number;
  readonly x: number;
  readonly y: number;
}

const NODE_WIDTH = 228;
const NODE_HEIGHT = 104;
const COL_GAP = 84;
const ROW_GAP = 32;
const CANVAS_PAD_X = 44;
const CANVAS_PAD_Y = 36;

function computeComponentFlowchartLayout(
  components: RobotConfig["components"],
  folders: readonly BuilderFolder[],
  componentFolders: Readonly<Record<string, string>>,
): {
  readonly nodes: readonly FlowchartPositionedNode[];
  readonly width: number;
  readonly height: number;
} {
  const folderById = new Map(folders.map((f) => [f.id, f.name]));
  const compById = new Map(components.map((c) => [c.id, c]));
  const levelCache = new Map<string, number>();

  function resolveLevel(id: string, visiting = new Set<string>()): number {
    const cached = levelCache.get(id);
    if (cached !== undefined) return cached;
    if (visiting.has(id)) return 0;
    visiting.add(id);
    const comp = compById.get(id);
    if (!comp || comp.depends_on.length === 0) {
      levelCache.set(id, 0);
      return 0;
    }
    let maxDepLevel = 0;
    for (const dep of comp.depends_on) {
      if (compById.has(dep)) {
        maxDepLevel = Math.max(maxDepLevel, resolveLevel(dep, visiting) + 1);
      }
    }
    levelCache.set(id, maxDepLevel);
    return maxDepLevel;
  }

  const columns = new Map<number, RobotConfig["components"][number][]>();
  for (const comp of components) {
    const lvl = resolveLevel(comp.id);
    const bucket = columns.get(lvl) ?? [];
    bucket.push(comp);
    columns.set(lvl, bucket);
  }

  const sortedLevels = [...columns.keys()].sort((a, b) => a - b);
  const nodes: FlowchartPositionedNode[] = [];
  let maxRows = 1;

  for (const lvl of sortedLevels) {
    const colItems = columns.get(lvl) ?? [];
    maxRows = Math.max(maxRows, colItems.length);
    colItems.forEach((comp, rowIdx) => {
      const fId = componentFolders[comp.id];
      nodes.push({
        id: comp.id,
        model: comp.model,
        category: comp.category,
        dependsOn: comp.depends_on,
        settings: comp.settings,
        folderName: fId ? (folderById.get(fId) ?? null) : null,
        level: lvl,
        x: CANVAS_PAD_X + lvl * (NODE_WIDTH + COL_GAP),
        y: CANVAS_PAD_Y + rowIdx * (NODE_HEIGHT + ROW_GAP),
      });
    });
  }

  const colCount = Math.max(1, sortedLevels.length);
  const width = Math.max(
    660,
    CANVAS_PAD_X * 2 + colCount * NODE_WIDTH + Math.max(0, colCount - 1) * COL_GAP,
  );
  const height = Math.max(
    320,
    CANVAS_PAD_Y * 2 + maxRows * NODE_HEIGHT + Math.max(0, maxRows - 1) * ROW_GAP,
  );

  return { nodes, width, height };
}

export function MachineConfigurationStudio({
  initialMode = "connection",
  workspace,
  location,
  locationBreadcrumb,
  machine,
  projectName,
  robotConfig,
  robotYaml,
  savedRobotYaml,
  graphYaml,
  compiledYamlV3,
  compiledJsonV3,
  environmentScene,
  onChangeEnvironmentScene,
  favoriteTemplateIds = [],
  onToggleFavoriteTemplate,
  onApplyRobotTemplate,
  diagnostics,
  graph,
  dagValidation,
  connectedOrigin,
  connectionError,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onConnectLaunchUrl,
  onDisconnectLiveHost,
  onYamlChange,
  onUpdateRobotMetadata,
  onAddComponentFromModal,
  onUpdateComponentSettings,
  onToggleComponentDependency,
  onRemoveComponent,
  onConnectEdge,
  onRemoveEdge,
  onAddFolder,
  onDeleteFolder,
  onAssignComponentFolder,
  onAddService,
  onToggleService,
  onRemoveService,
  onAddTrigger,
  onToggleTrigger,
  onRemoveTrigger,
  onAddJob,
  onToggleJob,
  onRemoveJob,
  onApplyAssistedRecipe,
  onUpdateMaintenanceWindow,
  onAddPart,
  onUpdatePart,
  onRemovePart,
  onOpenMotion,
  onOpenSimulation,
}: {
  readonly initialMode?: MachineConfigMode;
  readonly workspace: Workspace;
  readonly location: LocationNode | null;
  readonly locationBreadcrumb: string;
  readonly machine: MachineFleetRecord;
  readonly projectName: string;
  readonly robotConfig: RobotConfig | null;
  readonly robotYaml: string;
  readonly savedRobotYaml: string;
  readonly graphYaml: string;
  readonly compiledYamlV3: string;
  readonly compiledJsonV3: string;
  readonly environmentScene: SharedSimulationScene;
  readonly onChangeEnvironmentScene: (next: SharedSimulationScene) => void;
  readonly favoriteTemplateIds?: readonly string[];
  readonly onToggleFavoriteTemplate?: (templateId: string) => void;
  readonly onApplyRobotTemplate?: (template: RobotTemplateSpec) => void;
  readonly diagnostics: readonly ConfigValidationDiagnostic[];
  readonly graph: RobotGraphDocument;
  readonly dagValidation: ReturnType<typeof validateDependencyDag>;
  readonly connectedOrigin: string | null;
  readonly connectionError: string | null;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly onUndo: () => void;
  readonly onRedo: () => void;
  readonly onConnectLaunchUrl: (url: string) => void;
  readonly onDisconnectLiveHost: () => void;
  readonly onYamlChange: (nextYaml: string) => void;
  readonly onUpdateRobotMetadata: (patch: {
    name?: string;
    backend?: BackendMode;
    physics_engine?: PhysicsEngine;
    tick_rate_hz?: number;
    log_level?: string;
  }) => void;
  readonly onAddComponentFromModal: (payload: AddComponentModalPayload) => void;
  readonly onUpdateComponentSettings: (
    componentId: string,
    settings: Record<string, unknown>,
  ) => void;
  readonly onToggleComponentDependency: (componentId: string, dependencyId: string) => void;
  readonly onRemoveComponent: (componentId: string) => void;
  readonly onConnectEdge: (
    source: string,
    target: string,
    kind: StudioEdgeKind,
    topic?: string,
  ) => void;
  readonly onRemoveEdge: (edgeId: string) => void;
  readonly onAddFolder: (name: string) => void;
  readonly onDeleteFolder: (folderId: string) => void;
  readonly onAssignComponentFolder: (componentId: string, folderId: string | null) => void;
  readonly onAddService: (service: PartServiceBlock) => void;
  readonly onToggleService: (serviceId: string) => void;
  readonly onRemoveService: (serviceId: string) => void;
  readonly onAddTrigger: (trigger: PartTriggerBlock) => void;
  readonly onToggleTrigger: (triggerId: string) => void;
  readonly onRemoveTrigger: (triggerId: string) => void;
  readonly onAddJob: (job: PartJobBlock) => void;
  readonly onToggleJob: (jobId: string) => void;
  readonly onRemoveJob: (jobId: string) => void;
  readonly onApplyAssistedRecipe: (recipe: AssistedSetupRecipe) => void;
  readonly onUpdateMaintenanceWindow: (locationId: string, next: MaintenanceWindow) => void;
  readonly onAddPart: (part: MachinePart) => void;
  readonly onUpdatePart: (
    partId: string,
    patch: Partial<
      Pick<
        MachinePart,
        | "name"
        | "host"
        | "tickRateHz"
        | "heartbeatTimeoutMs"
        | "prefix"
        | "remoteMachineRef"
        | "accessMode"
      >
    >,
  ) => void;
  readonly onRemovePart: (partId: string) => void;
  readonly onOpenMotion: () => void;
  readonly onOpenSimulation: () => void;
}) {
  const [activeMode, setActiveMode] = useState<MachineConfigMode>(initialMode);
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [catalogInitialTab, setCatalogInitialTab] = useState<CatalogModalTab>("components");
  const [catalogDefaultFolderId, setCatalogDefaultFolderId] = useState<string | null>(null);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    setActiveMode(initialMode);
  }, [initialMode]);

  // Keyboard shortcuts for Undo / Redo on Builder Flowchart
  useEffect(() => {
    if (activeMode !== "builder") return;
    function handleKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      const isEditingText =
        target !== null &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);
      if (isEditingText) return;
      if (event.key === "Escape") {
        setLinkingSourceId(null);
        return;
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "z") {
        event.preventDefault();
        if (event.shiftKey) {
          if (canRedo) onRedo();
        } else {
          if (canUndo) onUndo();
        }
      } else if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "y") {
        event.preventDefault();
        if (canRedo) onRedo();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [activeMode, canRedo, canUndo, onRedo, onUndo]);

  // Connection mode state
  const [selectedConnectionNode, setSelectedConnectionNode] =
    useState<ConnectionNodeSelection>("main");
  const [launchUrlInput, setLaunchUrlInput] = useState("");

  // Builder mode state
  const [inspector, setInspector] = useState<BuilderInspectorPanel | null>(null);
  const [componentDrawerTab, setComponentDrawerTab] = useState<ComponentDrawerTab>("json");
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [machineRootExpanded, setMachineRootExpanded] = useState(true);
  const [componentsBranchExpanded, setComponentsBranchExpanded] = useState(true);
  const [collapsedFolders, setCollapsedFolders] = useState<Readonly<Record<string, boolean>>>({});
  const [blocksExpanded, setBlocksExpanded] = useState(true);
  const [advancedExpanded, setAdvancedExpanded] = useState(true);

  // Direct Flowchart Port-to-Port Linking & Show/Hide Active Links
  const [linkingSourceId, setLinkingSourceId] = useState<string | null>(null);
  const [linkingKind, setLinkingKind] = useState<StudioEdgeKind>("dependency");
  const [linkingTopic, setLinkingTopic] = useState("");
  const [showActiveLinks, setShowActiveLinks] = useState(true);

  // Component JSON code block editor state
  const [jsonDraft, setJsonDraft] = useState("{}");
  const [jsonDirty, setJsonDirty] = useState(false);

  // Trigger creator state
  const [trigName, setTrigName] = useState("");
  const [trigEvent, setTrigEvent] = useState<TriggerEventKind>("sensor_threshold");
  const [trigSourceComp, setTrigSourceComp] = useState("");
  const [trigMetric, setTrigMetric] = useState("torque_ratio");
  const [trigOp, setTrigOp] = useState<TriggerOperatorKind>("gt");
  const [trigThreshold, setTrigThreshold] = useState("0.9");
  const [trigAction, setTrigAction] = useState<TriggerActionKind>("safe_stop");

  // Job creator state
  const [jobName, setJobName] = useState("");
  const [jobSchedule, setJobSchedule] = useState<JobScheduleKind>("interval");
  const [jobInterval, setJobInterval] = useState("60");
  const [jobCron, setJobCron] = useState("0 6 * * *");
  const [jobTaskKind, setJobTaskKind] = useState<JobTaskKind>("calibration");
  const [jobTarget, setJobTarget] = useState("applications/calibrate.yaml");

  // Sub-Part & Remote-Part forms
  const [subName, setSubName] = useState("");
  const [subHost, setSubHost] = useState("");
  const [subPrefix, setSubPrefix] = useState("");
  const [subTickHz, setSubTickHz] = useState("30");

  const [remName, setRemName] = useState("");
  const [remMachineRef, setRemMachineRef] = useState("");
  const [remPrefix, setRemPrefix] = useState("");
  const [remAccess, setRemAccess] = useState<"read_only" | "read_write">("read_only");

  // Code mode file organization tree state
  const [codeTab, setCodeTab] = useState<CodeEditorTab>("robot_v2");
  const [codeFoldersOpen, setCodeFoldersOpen] = useState<Readonly<Record<string, boolean>>>({
    root: true,
    robot: true,
    environment: true,
    sdk: true,
    hiyelxMeta: true,
  });

  const environmentYaml = useMemo(
    () => serializeEnvironmentYaml(environmentScene),
    [environmentScene],
  );

  const mainPart = machine.parts.find((p) => p.role === "main") ?? machine.parts[0]!;
  const subParts = useMemo(
    () => machine.parts.filter((p) => p.role === "sub_part"),
    [machine.parts],
  );
  const remoteParts = useMemo(
    () => machine.parts.filter((p) => p.role === "remote_part"),
    [machine.parts],
  );
  const components = useMemo(() => robotConfig?.components ?? [], [robotConfig]);
  const folders = useMemo(() => machine.folders ?? [], [machine.folders]);
  const componentFolders = useMemo(
    () => machine.componentFolders ?? {},
    [machine.componentFolders],
  );
  const services = getPartServices(mainPart);
  const triggers = getPartTriggers(mainPart);
  const jobs = getPartJobs(mainPart);

  const selectedComponent = useMemo(() => {
    if (inspector?.kind !== "component") return null;
    return components.find((c) => c.id === inspector.componentId) ?? null;
  }, [components, inspector]);

  const selectedComponentProfile = useMemo(
    () => (selectedComponent ? findComponentProfile(selectedComponent.model) : null),
    [selectedComponent],
  );

  useEffect(() => {
    if (selectedComponent) {
      setJsonDraft(JSON.stringify(selectedComponent.settings, null, 2));
      setJsonDirty(false);
    }
  }, [selectedComponent]);

  useEffect(() => {
    if (components.length > 0 && !trigSourceComp) {
      setTrigSourceComp(components[0]!.id);
    }
    if (linkingSourceId && !components.some((c) => c.id === linkingSourceId)) {
      setLinkingSourceId(null);
    }
  }, [components, linkingSourceId, trigSourceComp]);

  const jsonValidation = useMemo(() => {
    try {
      const parsed: unknown = JSON.parse(jsonDraft);
      if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
        return { ok: false as const, error: "Root config must be a JSON object { ... }" };
      }
      return { ok: true as const, value: parsed as Record<string, unknown> };
    } catch (err) {
      return {
        ok: false as const,
        error: err instanceof Error ? err.message : "Invalid JSON",
      };
    }
  }, [jsonDraft]);

  const jsonLineCount = useMemo(
    () => Math.max(8, jsonDraft.split("\n").length),
    [jsonDraft],
  );

  const flowchartLayout = useMemo(
    () => computeComponentFlowchartLayout(components, folders, componentFolders),
    [componentFolders, components, folders],
  );
  const nodePositionById = useMemo(
    () => new Map(flowchartLayout.nodes.map((n) => [n.id, n])),
    [flowchartLayout.nodes],
  );

  const renderedEdges = useMemo(() => {
    const list: {
      readonly id: string;
      readonly source: string;
      readonly target: string;
      readonly kind: StudioEdgeKind;
      readonly topic?: string;
      readonly graphEdgeId?: string;
    }[] = [];

    const seenDepPairs = new Set<string>();
    for (const comp of components) {
      for (const dep of comp.depends_on) {
        if (nodePositionById.has(dep) && nodePositionById.has(comp.id)) {
          seenDepPairs.add(`${dep}->${comp.id}`);
          const matchingGraphEdge = graph.edges.find(
            (e) => e.kind === "dependency" && e.source === dep && e.target === comp.id,
          );
          list.push({
            id: `dep-${dep}-${comp.id}`,
            source: dep,
            target: comp.id,
            kind: "dependency",
            ...(matchingGraphEdge ? { graphEdgeId: matchingGraphEdge.id } : {}),
          });
        }
      }
    }

    for (const edge of graph.edges) {
      if (edge.kind === "dependency") {
        if (seenDepPairs.has(`${edge.source}->${edge.target}`)) continue;
      }
      if (nodePositionById.has(edge.source) && nodePositionById.has(edge.target)) {
        list.push({
          id: edge.id,
          source: edge.source,
          target: edge.target,
          kind: edge.kind,
          ...(edge.topic ? { topic: edge.topic } : {}),
          graphEdgeId: edge.id,
        });
      }
    }
    return list;
  }, [components, graph.edges, nodePositionById]);

  const pythonSdkCode = useMemo(
    () =>
      generateMachinePythonSdkCode({
        machine,
        projectName,
        robotConfig,
        workspaceSlug: workspace.slug,
      }),
    [machine, projectName, robotConfig, workspace.slug],
  );

  const rootComponents = useMemo(() => {
    const validFolderIds = new Set(folders.map((f) => f.id));
    return components.filter((c) => {
      const assigned = componentFolders[c.id];
      return !assigned || !validFolderIds.has(assigned);
    });
  }, [componentFolders, components, folders]);

  function copySnippet(key: string, value: string) {
    void navigator.clipboard?.writeText(value);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1500);
  }

  function downloadFile(filename: string, content: string, mime: string) {
    if (typeof window === "undefined" || typeof URL.createObjectURL !== "function") return;
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
  }

  function handleApplyComponentJson() {
    if (!selectedComponent || !jsonValidation.ok) return;
    onUpdateComponentSettings(selectedComponent.id, jsonValidation.value);
    setJsonDirty(false);
    setStatusBanner(`Updated JSON configuration for "${selectedComponent.id}" in robot.yaml.`);
  }

  function handleCreateFolderSubmit(event: React.FormEvent) {
    event.preventDefault();
    const clean = newFolderName.trim();
    if (!clean) return;
    onAddFolder(clean);
    setNewFolderName("");
    setCreatingFolder(false);
    setStatusBanner(`Created folder "${clean}".`);
  }

  function handleStartPortLink(sourceId: string) {
    if (linkingSourceId === sourceId) {
      setLinkingSourceId(null);
      return;
    }
    setLinkingSourceId(sourceId);
  }

  function handleCompletePortLink(targetId: string) {
    if (!linkingSourceId || linkingSourceId === targetId) return;
    if (linkingKind === "dependency") {
      const targetComp = components.find((c) => c.id === targetId);
      if (targetComp && !targetComp.depends_on.includes(linkingSourceId)) {
        onToggleComponentDependency(targetId, linkingSourceId);
      }
      setStatusBanner(`Linked dependency: ${linkingSourceId} → ${targetId} (depends_on).`);
    } else {
      const topic = linkingTopic.trim() || `/${linkingSourceId}/${linkingKind}`;
      onConnectEdge(linkingSourceId, targetId, linkingKind, topic);
      setStatusBanner(`Linked ${linkingKind} channel: ${linkingSourceId} → ${targetId} (${topic}).`);
    }
    setLinkingSourceId(null);
    setLinkingTopic("");
  }

  function handleRemoveRenderedEdge(edge: (typeof renderedEdges)[number]) {
    if (edge.kind === "dependency") {
      onToggleComponentDependency(edge.target, edge.source);
    } else if (edge.graphEdgeId) {
      onRemoveEdge(edge.graphEdgeId);
    }
    setStatusBanner(`Removed link ${edge.source} → ${edge.target}.`);
  }

  function handleAddSubPartSubmit(event: React.FormEvent) {
    event.preventDefault();
    const cleanName = subName.trim();
    if (!cleanName) return;
    const slug = slugifyName(cleanName);
    const parsedHz = Number(subTickHz);
    onAddPart({
      id: `sub-${slug}-${Date.now().toString(36).slice(-3)}`,
      name: cleanName,
      role: "sub_part",
      parentPartId: mainPart.id,
      host: subHost.trim() || `${slug}.local`,
      remoteMachineRef: null,
      accessMode: "read_write",
      prefix: subPrefix.trim() || slug.slice(0, 8),
      status: "simulated",
      tickRateHz: Number.isFinite(parsedHz) && parsedHz > 0 ? parsedHz : 30,
      heartbeatTimeoutMs: 750,
      fragmentAttachments: [],
    });
    setSubName("");
    setSubHost("");
    setSubPrefix("");
    setStatusBanner(`Attached Sub-Part "${cleanName}" to ${machine.name}.`);
  }

  function handleAddRemotePartSubmit(event: React.FormEvent) {
    event.preventDefault();
    const cleanName = remName.trim();
    if (!cleanName) return;
    const slug = slugifyName(cleanName);
    onAddPart({
      id: `remote-${slug}-${Date.now().toString(36).slice(-3)}`,
      name: cleanName,
      role: "remote_part",
      parentPartId: null,
      host: `${slug}.local`,
      remoteMachineRef: remMachineRef.trim() || `${workspace.slug}/${slug}`,
      accessMode: remAccess,
      prefix: remPrefix.trim() || slug.slice(0, 8),
      status: "online",
      tickRateHz: 20,
      heartbeatTimeoutMs: 1000,
      fragmentAttachments: [],
    });
    setRemName("");
    setRemMachineRef("");
    setRemPrefix("");
    setStatusBanner(`Linked Remote Part "${cleanName}" (${remAccess}).`);
  }

  function handleCreateTriggerSubmit(event: React.FormEvent) {
    event.preventDefault();
    const clean = trigName.trim();
    if (!clean) return;
    const parsedThreshold = Number(trigThreshold);
    onAddTrigger({
      id: `trig-${slugifyName(clean)}-${Date.now().toString(36).slice(-3)}`,
      name: clean,
      enabled: true,
      event: trigEvent,
      sourceComponent: trigEvent === "sensor_threshold" ? trigSourceComp || null : null,
      metric: trigEvent === "sensor_threshold" ? trigMetric.trim() || "value" : null,
      operator: trigEvent === "sensor_threshold" ? trigOp : null,
      threshold:
        trigEvent === "sensor_threshold" && Number.isFinite(parsedThreshold)
          ? parsedThreshold
          : null,
      action: trigAction,
      actionTarget: null,
      cooldownSeconds: 2,
    });
    setTrigName("");
    setStatusBanner(`Added Trigger "${clean}" to ${mainPart.id}.`);
  }

  function handleCreateJobSubmit(event: React.FormEvent) {
    event.preventDefault();
    const clean = jobName.trim();
    if (!clean) return;
    const parsedInt = Number(jobInterval);
    onAddJob({
      id: `job-${slugifyName(clean)}-${Date.now().toString(36).slice(-3)}`,
      name: clean,
      enabled: true,
      scheduleType: jobSchedule,
      intervalSeconds:
        jobSchedule === "interval" && Number.isFinite(parsedInt) && parsedInt > 0
          ? parsedInt
          : null,
      cron: jobSchedule === "cron" ? jobCron.trim() || "0 6 * * *" : null,
      taskKind: jobTaskKind,
      target: jobTarget.trim() || "applications/calibrate.yaml",
      timeoutSeconds: 90,
      requirePreflightPass: true,
    });
    setJobName("");
    setStatusBanner(`Scheduled Job "${clean}" on ${mainPart.id}.`);
  }

  const selectedConnectionPart =
    selectedConnectionNode === "main"
      ? mainPart
      : machine.parts.find((p) => p.id === selectedConnectionNode) ?? null;

  const cliStartCommand = `uv run hiyelx runtime start ./hiyelx.yaml --session ${machine.slug}`;

  const codeFileMeta: Record<
    CodeEditorTab,
    { readonly path: string; readonly badge: string; readonly description: string }
  > = {
    robot_v2: {
      path: `${machine.slug}/robot/robot.yaml`,
      badge: "Editable · v2 / v3",
      description:
        "Live bidirectional source of truth synced with Robot Builder, Motion Lab, and 3D Simulation.",
    },
    graph_yaml: {
      path: `${machine.slug}/robot/graph.yaml`,
      badge: "Topology Graph",
      description:
        "Visual flowchart nodes, dependency edges, and closed-loop data/command/feedback channels.",
    },
    environment_yaml: {
      path: `${machine.slug}/environment/environment.yaml`,
      badge: "Working Environment",
      description:
        "External cell layout (conveyors, products, obstacles, drop zone) synced live with Builder, Motion & 3D Simulation.",
    },
    machine_v3_yaml: {
      path: `${machine.slug}/hiyelx.yaml`,
      badge: "Compiled v3 YAML",
      description:
        "Multi-Part fleet manifest bundling Main Part, Sub-Parts, Remote Parts, Services, Triggers, Jobs & Maintenance Window.",
    },
    machine_v3_json: {
      path: `${machine.slug}/hiyelx.json`,
      badge: "Compiled v3 JSON",
      description:
        "Exact JSON representation of hiyelx.yaml v3 for CI pipelines, APIs, and external tooling.",
    },
    python_sdk: {
      path: `${machine.slug}/sdk/machine_sdk.py`,
      badge: "Local-First SDK",
      description:
        "Ready-to-run async Python script driving RuntimeManager + HiyelxMotionService completely offline.",
    },
    diff: {
      path: `${machine.slug}/.hiyelx/diff.patch`,
      badge: "Saved ↔ Working",
      description: "Line-by-line audit comparing last saved disk state against current working edits.",
    },
  };

  return (
    <section
      aria-label="Machine Configuration Studio"
      className="flex min-h-0 flex-1 overflow-hidden bg-[#f6f8fb] text-slate-900"
    >
      {/* =========================================================================
          LEFT CONTEXT SIDEBAR (296px) — Connection | Machine Tree | Code File Tree
          ========================================================================= */}
      <aside
        aria-label="Configuration Sidebar"
        className="flex w-[296px] shrink-0 flex-col border-r border-slate-200/80 bg-white"
      >
        {/* Clean Sidebar Mode Header */}
        <div className="border-b border-slate-100 px-4 py-3">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="font-mono text-[9.5px] font-semibold tracking-wider text-blue-600 uppercase">
                {activeMode === "connection"
                  ? "Mode 1 · Connection"
                  : activeMode === "builder"
                    ? "Mode 2 · Robot Builder"
                    : "Mode 3 · Code"}
              </p>
              <h2 className="truncate text-xs font-semibold text-slate-950">{machine.name}</h2>
            </div>
            <span
              className={`shrink-0 rounded-full border px-2 py-0.5 font-mono text-[9.5px] font-semibold ${
                connectedOrigin
                  ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                  : "border-slate-200 bg-slate-50 text-slate-500"
              }`}
            >
              {connectedOrigin ? "ONLINE" : "LOCAL"}
            </span>
          </div>

          {/* Compact Mode Switcher Mirror in Left Sidebar */}
          <div
            role="tablist"
            aria-label="Sidebar configuration mode switcher"
            className="mt-2.5 grid grid-cols-3 gap-1 rounded-xl border border-slate-200/80 bg-slate-100/80 p-0.5"
          >
            {(
              [
                { id: "connection" as const, label: "Connection" },
                { id: "builder" as const, label: "Builder" },
                { id: "code" as const, label: "Code" },
              ] as const
            ).map((tab) => {
              const active = activeMode === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveMode(tab.id)}
                  className={`rounded-lg py-1 text-[11px] font-semibold transition ${
                    active
                      ? "bg-white text-slate-950 shadow-2xs"
                      : "text-slate-500 hover:text-slate-900"
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* LEFT SIDEBAR BODY — MODE 1: CONNECTION SETTINGS */}
        {activeMode === "connection" && (
          <div className="flex-1 space-y-4 overflow-y-auto p-4 text-xs">
            {selectedConnectionNode === "studio" && (
              <div className="space-y-3">
                <div className="flex items-center gap-2">
                  <Laptop className="h-4 w-4 text-blue-600" aria-hidden="true" />
                  <h3 className="text-xs font-semibold text-slate-950">
                    HIYELX Studio (Local Console)
                  </h3>
                </div>
                <p className="text-[11px] leading-relaxed text-slate-500">
                  Connect directly to a running local{" "}
                  <span className="font-mono text-slate-700">hiyelx studio</span> host over{" "}
                  <span className="font-mono text-slate-700">127.0.0.1</span> loopback with
                  capability-token SSE authentication.
                </p>

                {connectedOrigin ? (
                  <div className="space-y-2 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3">
                    <p className="font-mono text-[10.5px] font-semibold text-emerald-800">
                      Connected · {connectedOrigin}
                    </p>
                    <button
                      type="button"
                      onClick={onDisconnectLiveHost}
                      className="w-full rounded-lg border border-emerald-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-50"
                    >
                      Disconnect Local Runtime
                    </button>
                  </div>
                ) : (
                  <form
                    onSubmit={(event) => {
                      event.preventDefault();
                      if (launchUrlInput.trim()) onConnectLaunchUrl(launchUrlInput.trim());
                    }}
                    className="space-y-2"
                  >
                    <label
                      htmlFor="conn-launch-url"
                      className="block text-[11px] font-semibold text-slate-700"
                    >
                      Local StudioHost Launch URL
                    </label>
                    <input
                      id="conn-launch-url"
                      type="text"
                      value={launchUrlInput}
                      onChange={(event) => setLaunchUrlInput(event.target.value)}
                      placeholder="http://127.0.0.1:8765/app/#capability=..."
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-[11px] text-slate-900 outline-none focus:border-blue-500 focus:bg-white"
                    />
                    {connectionError && (
                      <p className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[10.5px] text-rose-700">
                        {connectionError}
                      </p>
                    )}
                    <button
                      type="submit"
                      className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-3 py-2 text-[11px] font-semibold text-white hover:bg-blue-700"
                    >
                      <Wifi className="h-3.5 w-3.5" aria-hidden="true" />
                      Connect Local Host
                    </button>
                  </form>
                )}
              </div>
            )}

            {selectedConnectionNode === "cloud" && (
              <div className="space-y-3">
                <div className="flex items-center gap-2">
                  <CloudOff className="h-4 w-4 text-slate-400" aria-hidden="true" />
                  <h3 className="text-xs font-semibold text-slate-950">
                    HIYELX Cloud Relay (Post-Seed)
                  </h3>
                </div>
                <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-3 text-[11px] leading-relaxed text-slate-600">
                  HIYELX Cloud is <strong>intentionally inactive</strong> in Pre-Seed. Your robot
                  runtime stays 100% local-first and offline-authoritative with zero cloud
                  dependency.
                </div>
                <div className="space-y-1.5 text-[11px] text-slate-500">
                  <p className="font-semibold text-slate-700">Planned for Post-Seed Cloud:</p>
                  <p>• Encrypted mTLS WebRTC / gRPC fleet tunnel</p>
                  <p>• Remote canary fragment push across teams</p>
                  <p>• Multi-user team RBAC &amp; audit trail sync</p>
                </div>
              </div>
            )}

            {selectedConnectionPart && (
              <div className="space-y-3.5">
                <div className="flex items-center gap-2">
                  <Server className="h-4 w-4 text-blue-600" aria-hidden="true" />
                  <div className="min-w-0">
                    <h3 className="truncate text-xs font-semibold text-slate-950">
                      {selectedConnectionPart.name}
                    </h3>
                    <p className="truncate font-mono text-[10px] text-slate-400">
                      {selectedConnectionPart.role} · {locationBreadcrumb}
                    </p>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="conn-part-host"
                    className="block text-[11px] font-semibold text-slate-700"
                  >
                    {selectedConnectionPart.role === "remote_part"
                      ? "Remote Machine Address"
                      : "Hostname / Local IP"}
                  </label>
                  <input
                    id="conn-part-host"
                    type="text"
                    value={
                      selectedConnectionPart.role === "remote_part"
                        ? (selectedConnectionPart.remoteMachineRef ?? "")
                        : selectedConnectionPart.host
                    }
                    onChange={(event) => {
                      if (selectedConnectionPart.role === "remote_part") {
                        onUpdatePart(selectedConnectionPart.id, {
                          remoteMachineRef: event.target.value,
                        });
                      } else {
                        onUpdatePart(selectedConnectionPart.id, { host: event.target.value });
                      }
                    }}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 font-mono text-[11px] text-slate-900 outline-none focus:border-blue-500"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label
                      htmlFor="conn-tick-hz"
                      className="block text-[11px] font-semibold text-slate-700"
                    >
                      Tick Rate (Hz)
                    </label>
                    <input
                      id="conn-tick-hz"
                      type="number"
                      min={1}
                      value={selectedConnectionPart.tickRateHz}
                      onChange={(event) => {
                        const v = Number(event.target.value);
                        if (Number.isFinite(v) && v > 0) {
                          onUpdatePart(selectedConnectionPart.id, { tickRateHz: v });
                          if (selectedConnectionPart.role === "main") {
                            onUpdateRobotMetadata({ tick_rate_hz: v });
                          }
                        }
                      }}
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-900 outline-none focus:border-blue-500"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="conn-hb-ms"
                      className="block text-[11px] font-semibold text-slate-700"
                    >
                      Heartbeat (ms)
                    </label>
                    <input
                      id="conn-hb-ms"
                      type="number"
                      min={50}
                      step={50}
                      value={selectedConnectionPart.heartbeatTimeoutMs}
                      onChange={(event) => {
                        const v = Number(event.target.value);
                        if (Number.isFinite(v) && v >= 50) {
                          onUpdatePart(selectedConnectionPart.id, { heartbeatTimeoutMs: v });
                        }
                      }}
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-900 outline-none focus:border-blue-500"
                    />
                  </div>
                </div>

                {selectedConnectionPart.role === "main" && robotConfig && (
                  <div className="grid grid-cols-2 gap-2.5 border-t border-slate-100 pt-3">
                    <div>
                      <label
                        htmlFor="conn-backend-select"
                        className="block text-[11px] font-semibold text-slate-700"
                      >
                        Runtime Backend
                      </label>
                      <select
                        id="conn-backend-select"
                        value={robotConfig.backend}
                        onChange={(event) =>
                          onUpdateRobotMetadata({ backend: event.target.value as BackendMode })
                        }
                        className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-900 outline-none focus:border-blue-500"
                      >
                        {BACKEND_MODES.map((m) => (
                          <option key={m} value={m}>
                            {m}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label
                        htmlFor="conn-physics-select"
                        className="block text-[11px] font-semibold text-slate-700"
                      >
                        Physics Engine
                      </label>
                      <select
                        id="conn-physics-select"
                        value={robotConfig.physics_engine}
                        onChange={(event) =>
                          onUpdateRobotMetadata({
                            physics_engine: event.target.value as PhysicsEngine,
                          })
                        }
                        className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-900 outline-none focus:border-blue-500"
                      >
                        {PHYSICS_ENGINES.map((engine) => (
                          <option key={engine} value={engine}>
                            {engine}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}

                {selectedConnectionPart.role === "remote_part" && (
                  <div>
                    <label
                      htmlFor="conn-access-mode"
                      className="block text-[11px] font-semibold text-slate-700"
                    >
                      Access Mode
                    </label>
                    <select
                      id="conn-access-mode"
                      value={selectedConnectionPart.accessMode}
                      onChange={(event) =>
                        onUpdatePart(selectedConnectionPart.id, {
                          accessMode: event.target.value as "read_only" | "read_write",
                        })
                      }
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-900 outline-none focus:border-blue-500"
                    >
                      <option value="read_only">read_only (Safe Telemetry)</option>
                      <option value="read_write">read_write (Coordinated Control)</option>
                    </select>
                  </div>
                )}

                {selectedConnectionPart.role !== "main" && (
                  <button
                    type="button"
                    onClick={() => {
                      onRemovePart(selectedConnectionPart.id);
                      setSelectedConnectionNode("main");
                    }}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-[11px] font-semibold text-rose-700 hover:bg-rose-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Detach {selectedConnectionPart.role === "sub_part" ? "Sub-Part" : "Remote Part"}
                  </button>
                )}

                <div className="rounded-xl border border-slate-200 bg-slate-950 p-3 text-slate-100">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[9.5px] font-semibold text-blue-300 uppercase">
                      Local Runtime CLI
                    </span>
                    <button
                      type="button"
                      onClick={() => copySnippet("cli-start", cliStartCommand)}
                      className="inline-flex items-center gap-1 rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[9.5px] text-slate-200 hover:bg-slate-700"
                    >
                      {copiedKey === "cli-start" ? (
                        <Check className="h-3 w-3 text-emerald-400" aria-hidden="true" />
                      ) : (
                        <Copy className="h-3 w-3" aria-hidden="true" />
                      )}
                      {copiedKey === "cli-start" ? "Copied" : "Copy"}
                    </button>
                  </div>
                  <p className="mt-1.5 break-all font-mono text-[10.5px] text-emerald-300">
                    {cliStartCommand}
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setActiveMode("builder")}
                    className="inline-flex items-center justify-center gap-1 rounded-xl bg-slate-950 px-2.5 py-2 text-[11px] font-semibold text-white transition hover:bg-blue-600"
                  >
                    Builder
                    <ArrowRight className="h-3 w-3" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={onOpenMotion}
                    className="inline-flex items-center justify-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-[11px] font-semibold text-slate-700 transition hover:border-blue-300 hover:text-blue-700"
                  >
                    <Compass className="h-3.5 w-3.5" aria-hidden="true" />
                    Motion Lab
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* LEFT SIDEBAR BODY — MODE 2: HIERARCHICAL MACHINE COMPONENT TREE */}
        {activeMode === "builder" && (
          <div
            aria-label="Robot Builder Component Tree"
            className="flex min-h-0 flex-1 flex-col overflow-hidden"
          >
            {/* Primary Actions: + Add Component, Folder & Robot Templates ★ */}
            <div className="space-y-1.5 border-b border-slate-100 p-3">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setCatalogDefaultFolderId(null);
                    setCatalogInitialTab("components");
                    setCatalogOpen(true);
                  }}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-3 py-2 text-[11px] font-semibold text-white shadow-2xs transition hover:bg-blue-700"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  Add Component
                </button>
                <button
                  type="button"
                  aria-label="Create Folder"
                  onClick={() => setCreatingFolder((prev) => !prev)}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-[11px] font-semibold text-slate-700 transition hover:border-blue-300 hover:text-blue-700"
                  title="Create Component Folder"
                >
                  <FolderPlus className="h-3.5 w-3.5" aria-hidden="true" />
                  Folder
                </button>
              </div>
              <button
                type="button"
                onClick={() => {
                  setCatalogDefaultFolderId(null);
                  setCatalogInitialTab("templates");
                  setCatalogOpen(true);
                }}
                className="inline-flex w-full items-center justify-between rounded-xl border border-amber-200/80 bg-amber-50/50 px-3 py-1.5 text-[11px] font-semibold text-slate-800 transition hover:border-amber-300 hover:bg-amber-50"
              >
                <span className="inline-flex items-center gap-1.5">
                  <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-500" aria-hidden="true" />
                  Robot Templates &amp; Favorites
                </span>
                <span className="font-mono text-[9.5px] text-amber-700">ABB · KUKA · HIYELX</span>
              </button>
            </div>

            {creatingFolder && (
              <form
                onSubmit={handleCreateFolderSubmit}
                className="flex items-center gap-1.5 border-b border-slate-100 bg-slate-50 px-3 py-2"
              >
                <input
                  type="text"
                  aria-label="New folder name"
                  value={newFolderName}
                  onChange={(event) => setNewFolderName(event.target.value)}
                  placeholder="Folder name (e.g. Grippers)"
                  className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] text-slate-900 outline-none focus:border-blue-500"
                  autoFocus
                />
                <button
                  type="submit"
                  className="rounded-lg bg-slate-950 px-2.5 py-1 text-[10.5px] font-semibold text-white hover:bg-blue-600"
                >
                  Add
                </button>
                <button
                  type="button"
                  onClick={() => setCreatingFolder(false)}
                  className="rounded-lg p-1 text-slate-400 hover:text-slate-700"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </form>
            )}

            {/* Machine-Rooted Tree Hierarchy */}
            <div className="flex-1 overflow-y-auto p-3 text-xs">
              <div role="tree" aria-label="Machine organization tree" className="space-y-1">
                {/* Machine Root Node */}
                <button
                  type="button"
                  onClick={() => setMachineRootExpanded((prev) => !prev)}
                  className="flex w-full items-center gap-1.5 rounded-xl bg-slate-900 px-2.5 py-2 text-left text-white shadow-2xs transition hover:bg-slate-800"
                >
                  {machineRootExpanded ? (
                    <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                  )}
                  <Server className="h-3.5 w-3.5 shrink-0 text-blue-400" aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate text-[11.5px] font-semibold">
                    {machine.name}
                  </span>
                  <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[9.5px] text-slate-300">
                    {components.length}
                  </span>
                </button>

                {machineRootExpanded && (
                  <div className="ml-3 space-y-2 border-l border-slate-200 pl-2.5 pt-1.5">
                    {/* Branch 1: Components & Folders */}
                    <div>
                      <button
                        type="button"
                        onClick={() => setComponentsBranchExpanded((prev) => !prev)}
                        className="flex w-full items-center justify-between rounded-lg px-1.5 py-1 text-left font-mono text-[10px] font-semibold tracking-wider text-slate-500 uppercase hover:bg-slate-100 hover:text-slate-900"
                      >
                        <span className="inline-flex items-center gap-1">
                          {componentsBranchExpanded ? (
                            <ChevronDown className="h-3 w-3" aria-hidden="true" />
                          ) : (
                            <ChevronRight className="h-3 w-3" aria-hidden="true" />
                          )}
                          Components ({components.length})
                        </span>
                        <span className="text-[9.5px] text-slate-400">{folders.length} folders</span>
                      </button>

                      {componentsBranchExpanded && (
                        <div className="mt-1 ml-2 space-y-1 border-l border-slate-200/80 pl-2">
                          {/* Folders */}
                          {folders.map((folder) => {
                            const folderComps = components.filter(
                              (c) => componentFolders[c.id] === folder.id,
                            );
                            const isCollapsed = collapsedFolders[folder.id] ?? false;
                            return (
                              <div key={folder.id}>
                                <div className="group flex items-center justify-between gap-1 rounded-lg px-1.5 py-1 hover:bg-slate-100/80">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setCollapsedFolders((prev) => ({
                                        ...prev,
                                        [folder.id]: !isCollapsed,
                                      }))
                                    }
                                    className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                                  >
                                    {isCollapsed ? (
                                      <ChevronRight
                                        className="h-3 w-3 shrink-0 text-slate-400"
                                        aria-hidden="true"
                                      />
                                    ) : (
                                      <ChevronDown
                                        className="h-3 w-3 shrink-0 text-slate-400"
                                        aria-hidden="true"
                                      />
                                    )}
                                    {isCollapsed ? (
                                      <Folder
                                        className="h-3.5 w-3.5 shrink-0 text-amber-500"
                                        aria-hidden="true"
                                      />
                                    ) : (
                                      <FolderOpen
                                        className="h-3.5 w-3.5 shrink-0 text-amber-500"
                                        aria-hidden="true"
                                      />
                                    )}
                                    <span className="truncate text-[11px] font-semibold text-slate-800">
                                      {folder.name}
                                    </span>
                                    <span className="font-mono text-[9.5px] text-slate-400">
                                      ({folderComps.length})
                                    </span>
                                  </button>
                                  <div className="flex items-center gap-0.5 opacity-75 group-hover:opacity-100">
                                    <button
                                      type="button"
                                      aria-label={`Add component to folder ${folder.name}`}
                                      onClick={() => {
                                        setCatalogDefaultFolderId(folder.id);
                                        setCatalogOpen(true);
                                      }}
                                      className="rounded p-0.5 text-slate-400 hover:bg-blue-50 hover:text-blue-600"
                                    >
                                      <Plus className="h-3 w-3" aria-hidden="true" />
                                    </button>
                                    <button
                                      type="button"
                                      aria-label={`Delete folder ${folder.name}`}
                                      onClick={() => onDeleteFolder(folder.id)}
                                      className="rounded p-0.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                                    >
                                      <Trash2 className="h-3 w-3" aria-hidden="true" />
                                    </button>
                                  </div>
                                </div>

                                {!isCollapsed && (
                                  <div className="ml-3 space-y-0.5 border-l border-slate-200/80 pl-2 pt-0.5">
                                    {folderComps.length === 0 ? (
                                      <p className="px-1.5 py-1 text-[10px] text-slate-400 italic">
                                        Empty folder
                                      </p>
                                    ) : (
                                      folderComps.map((comp) => {
                                        const selected =
                                          inspector?.kind === "component" &&
                                          inspector.componentId === comp.id;
                                        return (
                                          <div
                                            key={comp.id}
                                            className={`group flex items-center justify-between gap-1 rounded-lg px-2 py-1.5 transition ${
                                              selected
                                                ? "bg-blue-50 text-blue-800 ring-1 ring-blue-200"
                                                : "hover:bg-slate-100/80"
                                            }`}
                                          >
                                            <button
                                              type="button"
                                              onClick={() => {
                                                setInspector({
                                                  kind: "component",
                                                  componentId: comp.id,
                                                });
                                                setComponentDrawerTab("json");
                                              }}
                                              className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                                            >
                                              <Cpu
                                                className={`h-3 w-3 shrink-0 ${
                                                  selected ? "text-blue-600" : "text-slate-400"
                                                }`}
                                                aria-hidden="true"
                                              />
                                              <div className="min-w-0">
                                                <p className="truncate font-mono text-[11px] font-semibold">
                                                  {comp.id}
                                                </p>
                                                <p className="truncate font-mono text-[9.5px] text-slate-400">
                                                  {comp.model}
                                                </p>
                                              </div>
                                            </button>
                                            <button
                                              type="button"
                                              aria-label={`Delete component ${comp.id} from tree`}
                                              onClick={() => {
                                                onRemoveComponent(comp.id);
                                                if (
                                                  inspector?.kind === "component" &&
                                                  inspector.componentId === comp.id
                                                ) {
                                                  setInspector(null);
                                                }
                                              }}
                                              className="rounded p-1 text-slate-400 opacity-0 transition group-hover:opacity-100 hover:bg-rose-50 hover:text-rose-600 focus:opacity-100"
                                            >
                                              <Trash2 className="h-3 w-3" aria-hidden="true" />
                                            </button>
                                          </div>
                                        );
                                      })
                                    )}
                                  </div>
                                )}
                              </div>
                            );
                          })}

                          {/* Uncategorized Root Components */}
                          {rootComponents.map((comp) => {
                            const selected =
                              inspector?.kind === "component" && inspector.componentId === comp.id;
                            return (
                              <div
                                key={comp.id}
                                className={`group flex items-center justify-between gap-1 rounded-lg px-2 py-1.5 transition ${
                                  selected
                                    ? "bg-blue-50 text-blue-800 ring-1 ring-blue-200"
                                    : "hover:bg-slate-100/80"
                                }`}
                              >
                                <button
                                  type="button"
                                  onClick={() => {
                                    setInspector({ kind: "component", componentId: comp.id });
                                    setComponentDrawerTab("json");
                                  }}
                                  className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                                >
                                  <Cpu
                                    className={`h-3 w-3 shrink-0 ${
                                      selected ? "text-blue-600" : "text-slate-400"
                                    }`}
                                    aria-hidden="true"
                                  />
                                  <div className="min-w-0">
                                    <p className="truncate font-mono text-[11px] font-semibold">
                                      {comp.id}
                                    </p>
                                    <p className="truncate font-mono text-[9.5px] text-slate-400">
                                      {comp.model}
                                    </p>
                                  </div>
                                </button>
                                <button
                                  type="button"
                                  aria-label={`Delete component ${comp.id} from tree`}
                                  onClick={() => {
                                    onRemoveComponent(comp.id);
                                    if (
                                      inspector?.kind === "component" &&
                                      inspector.componentId === comp.id
                                    ) {
                                      setInspector(null);
                                    }
                                  }}
                                  className="rounded p-1 text-slate-400 opacity-0 transition group-hover:opacity-100 hover:bg-rose-50 hover:text-rose-600 focus:opacity-100"
                                >
                                  <Trash2 className="h-3 w-3" aria-hidden="true" />
                                </button>
                              </div>
                            );
                          })}

                          {components.length === 0 && (
                            <p className="px-2 py-1.5 text-[10.5px] text-slate-400 italic">
                              No components yet. Click + Add Component.
                            </p>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Branch 2: Working Environment (External Cell: Conveyors, Products, Obstacles) */}
                    <div>
                      <button
                        type="button"
                        onClick={() => setInspector({ kind: "environment" })}
                        className={`flex w-full items-center justify-between rounded-xl border px-2.5 py-2 text-left transition ${
                          inspector?.kind === "environment"
                            ? "border-emerald-300 bg-emerald-50 font-semibold text-emerald-800"
                            : "border-slate-200/80 bg-slate-50/70 text-slate-700 hover:border-emerald-300 hover:bg-emerald-50/40"
                        }`}
                      >
                        <span className="inline-flex items-center gap-2 text-[11px] font-semibold">
                          <Box className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                          Working Environment
                        </span>
                        <span className="rounded bg-white px-1.5 py-0.5 font-mono text-[9px] text-slate-600">
                          {environmentScene.conveyors.length}c · {environmentScene.workpieces.length}p
                        </span>
                      </button>
                    </div>

                    {/* Branch 3: Blocks & Automation */}
                    <div>
                      <button
                        type="button"
                        onClick={() => setBlocksExpanded((prev) => !prev)}
                        className="flex w-full items-center justify-between rounded-lg px-1.5 py-1 text-left font-mono text-[10px] font-semibold tracking-wider text-slate-500 uppercase hover:bg-slate-100 hover:text-slate-900"
                      >
                        <span className="inline-flex items-center gap-1">
                          {blocksExpanded ? (
                            <ChevronDown className="h-3 w-3" aria-hidden="true" />
                          ) : (
                            <ChevronRight className="h-3 w-3" aria-hidden="true" />
                          )}
                          Blocks
                        </span>
                      </button>
                      {blocksExpanded && (
                        <div className="mt-1 ml-2 space-y-0.5 border-l border-slate-200/80 pl-2">
                          {(
                            [
                              {
                                id: "services" as const,
                                label: "Services",
                                count: services.length,
                                icon: Blocks,
                              },
                              {
                                id: "triggers" as const,
                                label: "Triggers",
                                count: triggers.length,
                                icon: BellRing,
                              },
                              {
                                id: "jobs" as const,
                                label: "Jobs",
                                count: jobs.length,
                                icon: Clock,
                              },
                              {
                                id: "assisted" as const,
                                label: "Assisted Setup",
                                count: ASSISTED_SETUP_RECIPES.length,
                                icon: Wand2,
                              },
                            ] as const
                          ).map((item) => {
                            const Icon = item.icon;
                            const active = inspector?.kind === item.id;
                            return (
                              <button
                                key={item.id}
                                type="button"
                                onClick={() => setInspector({ kind: item.id })}
                                className={`flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left transition ${
                                  active
                                    ? "bg-blue-50 font-semibold text-blue-700"
                                    : "text-slate-600 hover:bg-slate-100 hover:text-slate-950"
                                }`}
                              >
                                <span className="inline-flex items-center gap-2 text-[11px]">
                                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                                  {item.label}
                                </span>
                                <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[9.5px] text-slate-500">
                                  {item.count}
                                </span>
                              </button>
                            );
                          })}
                          <button
                            type="button"
                            onClick={() => {
                              setActiveMode("code");
                              setCodeTab("python_sdk");
                            }}
                            className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-slate-600 transition hover:bg-slate-100 hover:text-slate-950"
                          >
                            <span className="inline-flex items-center gap-2 text-[11px]">
                              <Code2 className="h-3.5 w-3.5" aria-hidden="true" />
                              Code (YAML / SDK)
                            </span>
                            <ArrowRight className="h-3 w-3 text-slate-400" aria-hidden="true" />
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Branch 3: Advanced (Maintenance Window, Sub-Parts, Remote Parts) */}
                    <div>
                      <button
                        type="button"
                        onClick={() => setAdvancedExpanded((prev) => !prev)}
                        className="flex w-full items-center justify-between rounded-lg px-1.5 py-1 text-left font-mono text-[10px] font-semibold tracking-wider text-slate-500 uppercase hover:bg-slate-100 hover:text-slate-900"
                      >
                        <span className="inline-flex items-center gap-1">
                          {advancedExpanded ? (
                            <ChevronDown className="h-3 w-3" aria-hidden="true" />
                          ) : (
                            <ChevronRight className="h-3 w-3" aria-hidden="true" />
                          )}
                          Advanced
                        </span>
                      </button>
                      {advancedExpanded && (
                        <div className="mt-1 ml-2 space-y-0.5 border-l border-slate-200/80 pl-2">
                          <button
                            type="button"
                            onClick={() => setInspector({ kind: "maintenance" })}
                            className={`flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left transition ${
                              inspector?.kind === "maintenance"
                                ? "bg-blue-50 font-semibold text-blue-700"
                                : "text-slate-600 hover:bg-slate-100 hover:text-slate-950"
                            }`}
                          >
                            <span className="inline-flex items-center gap-2 text-[11px]">
                              <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
                              Maintenance Window
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setInspector({ kind: "sub_parts" })}
                            className={`flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left transition ${
                              inspector?.kind === "sub_parts"
                                ? "bg-blue-50 font-semibold text-blue-700"
                                : "text-slate-600 hover:bg-slate-100 hover:text-slate-950"
                            }`}
                          >
                            <span className="inline-flex items-center gap-2 text-[11px]">
                              <GitBranch className="h-3.5 w-3.5" aria-hidden="true" />
                              Sub-Parts
                            </span>
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[9.5px] text-slate-500">
                              {subParts.length}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setInspector({ kind: "remote_parts" })}
                            className={`flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left transition ${
                              inspector?.kind === "remote_parts"
                                ? "bg-blue-50 font-semibold text-blue-700"
                                : "text-slate-600 hover:bg-slate-100 hover:text-slate-950"
                            }`}
                          >
                            <span className="inline-flex items-center gap-2 text-[11px]">
                              <Globe className="h-3.5 w-3.5" aria-hidden="true" />
                              Remote Parts
                            </span>
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[9.5px] text-slate-500">
                              {remoteParts.length}
                            </span>
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* LEFT SIDEBAR BODY — MODE 3: REPOSITORY FILE ORGANIZATION TREE */}
        {activeMode === "code" && (
          <div className="flex-1 space-y-4 overflow-y-auto p-3.5 text-xs">
            <div role="tree" aria-label="Machine file organization tree" className="space-y-1">
              {/* Root Repository Folder */}
              <button
                type="button"
                onClick={() =>
                  setCodeFoldersOpen((prev) => ({ ...prev, root: !(prev["root"] ?? true) }))
                }
                className="flex w-full items-center gap-1.5 rounded-xl bg-slate-900 px-2.5 py-2 text-left text-white"
              >
                {codeFoldersOpen["root"] ? (
                  <ChevronDown className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                )}
                <FolderOpen className="h-3.5 w-3.5 text-blue-400" aria-hidden="true" />
                <span className="truncate font-mono text-[11px] font-semibold">
                  {machine.slug}/
                </span>
              </button>

              {codeFoldersOpen["root"] && (
                <div className="ml-3 space-y-1.5 border-l border-slate-200 pl-2.5 pt-1">
                  {/* Root Fleet Manifest Files */}
                  {(
                    [
                      {
                        id: "machine_v3_yaml" as const,
                        label: "hiyelx.yaml",
                        tag: "v3",
                        icon: FileCode2,
                      },
                      {
                        id: "machine_v3_json" as const,
                        label: "hiyelx.json",
                        tag: "v3",
                        icon: Code2,
                      },
                    ] as const
                  ).map((file) => {
                    const Icon = file.icon;
                    const active = codeTab === file.id;
                    return (
                      <button
                        key={file.id}
                        type="button"
                        onClick={() => setCodeTab(file.id)}
                        className={`flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left transition ${
                          active
                            ? "bg-blue-50 font-semibold text-blue-800 ring-1 ring-blue-200"
                            : "text-slate-700 hover:bg-slate-100"
                        }`}
                      >
                        <span className="inline-flex min-w-0 items-center gap-1.5 font-mono text-[11px]">
                          <Icon
                            className={`h-3.5 w-3.5 shrink-0 ${active ? "text-blue-600" : "text-slate-400"}`}
                            aria-hidden="true"
                          />
                          <span className="truncate">{file.label}</span>
                        </span>
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[9px] text-slate-500">
                          {file.tag}
                        </span>
                      </button>
                    );
                  })}

                  {/* robot/ folder */}
                  <div>
                    <button
                      type="button"
                      onClick={() =>
                        setCodeFoldersOpen((prev) => ({
                          ...prev,
                          robot: !(prev["robot"] ?? true),
                        }))
                      }
                      className="flex w-full items-center gap-1.5 rounded-lg px-1.5 py-1 text-left font-mono text-[10.5px] font-semibold text-slate-600 hover:bg-slate-100"
                    >
                      {codeFoldersOpen["robot"] ? (
                        <ChevronDown className="h-3 w-3 text-slate-400" aria-hidden="true" />
                      ) : (
                        <ChevronRight className="h-3 w-3 text-slate-400" aria-hidden="true" />
                      )}
                      <Folder className="h-3.5 w-3.5 text-amber-500" aria-hidden="true" />
                      robot/
                    </button>
                    {codeFoldersOpen["robot"] && (
                      <div className="ml-3 space-y-0.5 border-l border-slate-200/80 pl-2 pt-0.5">
                        <button
                          type="button"
                          onClick={() => setCodeTab("robot_v2")}
                          className={`flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left transition ${
                            codeTab === "robot_v2"
                              ? "bg-blue-50 font-semibold text-blue-800 ring-1 ring-blue-200"
                              : "text-slate-700 hover:bg-slate-100"
                          }`}
                        >
                          <span className="inline-flex items-center gap-1.5 font-mono text-[11px]">
                            <FileCode2
                              className={`h-3.5 w-3.5 ${codeTab === "robot_v2" ? "text-blue-600" : "text-slate-400"}`}
                              aria-hidden="true"
                            />
                            robot.yaml
                          </span>
                          <span className="rounded bg-emerald-50 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-emerald-700">
                            edit
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setCodeTab("graph_yaml")}
                          className={`flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left transition ${
                            codeTab === "graph_yaml"
                              ? "bg-blue-50 font-semibold text-blue-800 ring-1 ring-blue-200"
                              : "text-slate-700 hover:bg-slate-100"
                          }`}
                        >
                          <span className="inline-flex items-center gap-1.5 font-mono text-[11px]">
                            <Network
                              className={`h-3.5 w-3.5 ${codeTab === "graph_yaml" ? "text-blue-600" : "text-slate-400"}`}
                              aria-hidden="true"
                            />
                            graph.yaml
                          </span>
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[9px] text-slate-500">
                            dag
                          </span>
                        </button>
                      </div>
                    )}
                  </div>

                  {/* environment/ folder */}
                  <div>
                    <button
                      type="button"
                      onClick={() =>
                        setCodeFoldersOpen((prev) => ({
                          ...prev,
                          environment: !(prev["environment"] ?? true),
                        }))
                      }
                      className="flex w-full items-center gap-1.5 rounded-lg px-1.5 py-1 text-left font-mono text-[10.5px] font-semibold text-slate-600 hover:bg-slate-100"
                    >
                      {codeFoldersOpen["environment"] ? (
                        <ChevronDown className="h-3 w-3 text-slate-400" aria-hidden="true" />
                      ) : (
                        <ChevronRight className="h-3 w-3 text-slate-400" aria-hidden="true" />
                      )}
                      <Folder className="h-3.5 w-3.5 text-emerald-500" aria-hidden="true" />
                      environment/
                    </button>
                    {codeFoldersOpen["environment"] && (
                      <div className="ml-3 space-y-0.5 border-l border-slate-200/80 pl-2 pt-0.5">
                        <button
                          type="button"
                          onClick={() => setCodeTab("environment_yaml")}
                          className={`flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left transition ${
                            codeTab === "environment_yaml"
                              ? "bg-blue-50 font-semibold text-blue-800 ring-1 ring-blue-200"
                              : "text-slate-700 hover:bg-slate-100"
                          }`}
                        >
                          <span className="inline-flex items-center gap-1.5 font-mono text-[11px]">
                            <Box
                              className={`h-3.5 w-3.5 ${codeTab === "environment_yaml" ? "text-blue-600" : "text-slate-400"}`}
                              aria-hidden="true"
                            />
                            environment.yaml
                          </span>
                          <span className="rounded bg-emerald-50 px-1.5 py-0.5 font-mono text-[9px] text-emerald-700">
                            cell
                          </span>
                        </button>
                      </div>
                    )}
                  </div>

                  {/* sdk/ folder */}
                  <div>
                    <button
                      type="button"
                      onClick={() =>
                        setCodeFoldersOpen((prev) => ({
                          ...prev,
                          sdk: !(prev["sdk"] ?? true),
                        }))
                      }
                      className="flex w-full items-center gap-1.5 rounded-lg px-1.5 py-1 text-left font-mono text-[10.5px] font-semibold text-slate-600 hover:bg-slate-100"
                    >
                      {codeFoldersOpen["sdk"] ? (
                        <ChevronDown className="h-3 w-3 text-slate-400" aria-hidden="true" />
                      ) : (
                        <ChevronRight className="h-3 w-3 text-slate-400" aria-hidden="true" />
                      )}
                      <Folder className="h-3.5 w-3.5 text-blue-500" aria-hidden="true" />
                      sdk/
                    </button>
                    {codeFoldersOpen["sdk"] && (
                      <div className="ml-3 space-y-0.5 border-l border-slate-200/80 pl-2 pt-0.5">
                        <button
                          type="button"
                          onClick={() => setCodeTab("python_sdk")}
                          className={`flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left transition ${
                            codeTab === "python_sdk"
                              ? "bg-blue-50 font-semibold text-blue-800 ring-1 ring-blue-200"
                              : "text-slate-700 hover:bg-slate-100"
                          }`}
                        >
                          <span className="inline-flex items-center gap-1.5 font-mono text-[11px]">
                            <Terminal
                              className={`h-3.5 w-3.5 ${codeTab === "python_sdk" ? "text-blue-600" : "text-slate-400"}`}
                              aria-hidden="true"
                            />
                            machine_sdk.py
                          </span>
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[9px] text-slate-500">
                            py
                          </span>
                        </button>
                      </div>
                    )}
                  </div>

                  {/* .hiyelx/ folder */}
                  <div>
                    <button
                      type="button"
                      onClick={() =>
                        setCodeFoldersOpen((prev) => ({
                          ...prev,
                          hiyelxMeta: !(prev["hiyelxMeta"] ?? true),
                        }))
                      }
                      className="flex w-full items-center gap-1.5 rounded-lg px-1.5 py-1 text-left font-mono text-[10.5px] font-semibold text-slate-600 hover:bg-slate-100"
                    >
                      {codeFoldersOpen["hiyelxMeta"] ? (
                        <ChevronDown className="h-3 w-3 text-slate-400" aria-hidden="true" />
                      ) : (
                        <ChevronRight className="h-3 w-3 text-slate-400" aria-hidden="true" />
                      )}
                      <Folder className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                      .hiyelx/
                    </button>
                    {codeFoldersOpen["hiyelxMeta"] && (
                      <div className="ml-3 space-y-0.5 border-l border-slate-200/80 pl-2 pt-0.5">
                        <button
                          type="button"
                          onClick={() => setCodeTab("diff")}
                          className={`flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left transition ${
                            codeTab === "diff"
                              ? "bg-blue-50 font-semibold text-blue-800 ring-1 ring-blue-200"
                              : "text-slate-700 hover:bg-slate-100"
                          }`}
                        >
                          <span className="inline-flex items-center gap-1.5 font-mono text-[11px]">
                            <GitCompare
                              className={`h-3.5 w-3.5 ${codeTab === "diff" ? "text-blue-600" : "text-slate-400"}`}
                              aria-hidden="true"
                            />
                            diff.patch
                          </span>
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[9px] text-slate-500">
                            diff
                          </span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Fail-Closed Validation Status Card */}
            <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[10px] font-semibold text-slate-500 uppercase">
                  Schema Validator
                </span>
                {robotConfig !== null && dagValidation.ok ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 font-mono text-[9.5px] font-semibold text-emerald-800">
                    <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                    Valid
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2 py-0.5 font-mono text-[9.5px] font-semibold text-rose-800">
                    <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                    {diagnostics.length > 0 ? `${diagnostics.length} errors` : "DAG Cycle"}
                  </span>
                )}
              </div>

              {diagnostics.length > 0 ? (
                <ul role="alert" className="mt-2.5 space-y-1.5">
                  {diagnostics.map((diag, idx) => (
                    <li
                      key={`${diag.path}-${idx}`}
                      className="rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-[10.5px] text-rose-700"
                    >
                      <span className="font-mono font-semibold">{diag.path}</span>: {diag.message}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
                  Accepts both <span className="font-mono">schema_version: &quot;2&quot;</span> and{" "}
                  <span className="font-mono">&quot;3&quot;</span>. Save updates Motion &amp;
                  Simulation immediately.
                </p>
              )}
            </div>
          </div>
        )}
      </aside>

      {/* =========================================================================
          CENTER MAIN STAGE — Connection Flowchart | Builder + Wide Drawer | Code
          ========================================================================= */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        {statusBanner && (
          <div
            role="status"
            className="flex shrink-0 items-center justify-between gap-2 border-b border-emerald-200 bg-emerald-50 px-5 py-2 text-xs font-medium text-emerald-800"
          >
            <span className="inline-flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
              {statusBanner}
            </span>
            <button
              type="button"
              onClick={() => setStatusBanner(null)}
              className="text-[11px] font-semibold text-emerald-700 hover:underline"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* CENTER MODE 1: INTERACTIVE CONNECTION FLOWCHART */}
        {activeMode === "connection" && (
          <div
            aria-label="Machine Connection Flowchart"
            className="flex min-h-0 flex-1 flex-col overflow-y-auto p-6"
          >
            <div className="mx-auto w-full max-w-[1060px] space-y-6">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <p className="font-mono text-[10.5px] font-semibold tracking-wider text-blue-600 uppercase">
                    Machine Connection Topology · Local-First Architecture
                  </p>
                  <h1 className="mt-1 text-xl font-semibold tracking-tight text-slate-950">
                    {machine.name} — Connection &amp; Link Flowchart
                  </h1>
                  <p className="mt-1 text-xs text-slate-500">
                    Click any box in the topology to inspect or edit connection parameters on the
                    left. Local Studio connects directly to the runtime without requiring cloud.
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setActiveMode("builder")}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-slate-950 px-3.5 py-2 text-xs font-semibold text-white shadow-2xs transition hover:bg-blue-600"
                  >
                    <Network className="h-3.5 w-3.5" aria-hidden="true" />
                    Robot Builder →
                  </button>
                  <button
                    type="button"
                    onClick={onOpenMotion}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2 text-xs font-semibold text-blue-700 transition hover:bg-blue-600 hover:text-white"
                  >
                    <Compass className="h-3.5 w-3.5" aria-hidden="true" />
                    Motion →
                  </button>
                  <button
                    type="button"
                    onClick={onOpenSimulation}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:border-blue-300 hover:text-blue-700"
                  >
                    3D Simulate
                  </button>
                </div>
              </div>

              {/* Architectural Flowchart Canvas */}
              <div
                className="relative overflow-x-auto rounded-3xl border border-slate-200/90 bg-white p-8 shadow-2xs"
                style={{
                  backgroundImage:
                    "radial-gradient(circle, rgba(148, 163, 184, 0.25) 1px, transparent 1px)",
                  backgroundSize: "20px 20px",
                }}
              >
                <div className="grid min-w-[780px] grid-cols-12 items-center gap-5">
                  {/* Column 1: Local HIYELX Studio */}
                  <div className="col-span-3">
                    <button
                      type="button"
                      onClick={() => setSelectedConnectionNode("studio")}
                      className={`w-full rounded-2xl border-2 p-4 text-left shadow-sm transition ${
                        selectedConnectionNode === "studio"
                          ? "border-blue-600 bg-blue-50/40 ring-4 ring-blue-500/10"
                          : "border-slate-200 bg-white hover:border-blue-300"
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-950 text-white">
                          <Laptop className="h-4.5 w-4.5 text-blue-400" aria-hidden="true" />
                        </div>
                        <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-mono text-[9.5px] font-semibold text-emerald-700">
                          {connectedOrigin ? "SSE LIVE" : "127.0.0.1"}
                        </span>
                      </div>
                      <p className="mt-3 text-xs font-semibold text-slate-950">HIYELX Studio</p>
                      <p className="mt-0.5 font-mono text-[10px] text-slate-500">
                        {connectedOrigin ?? "Local Engineering Host"}
                      </p>
                      <p className="mt-2 text-[10.5px] text-slate-500">
                        Click to configure loopback launch URL &amp; telemetry link.
                      </p>
                    </button>
                  </div>

                  {/* Column 2: Cloud Relay (Future / Inactive) + Direct Local Link */}
                  <div className="col-span-3 flex flex-col items-center gap-3">
                    <button
                      type="button"
                      onClick={() => setSelectedConnectionNode("cloud")}
                      className={`w-full rounded-2xl border-2 border-dashed p-3.5 text-left transition ${
                        selectedConnectionNode === "cloud"
                          ? "border-blue-500 bg-blue-50/30 ring-4 ring-blue-500/10"
                          : "border-slate-300 bg-slate-50/90 hover:border-slate-400"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-600">
                          <CloudOff className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                          HIYELX Cloud
                        </span>
                        <span className="rounded-full bg-slate-200/80 px-2 py-0.5 font-mono text-[9px] font-semibold text-slate-600">
                          Not Active
                        </span>
                      </div>
                      <p className="mt-1 text-[10px] leading-relaxed text-slate-500">
                        Post-Seed remote fleet relay. Bypassed in Local-First mode.
                      </p>
                    </button>

                    <div className="flex w-full flex-col items-center gap-1">
                      <div className="flex w-full items-center gap-1">
                        <div className="h-0.5 flex-1 rounded-full bg-emerald-500" />
                        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 font-mono text-[9.5px] font-semibold text-emerald-700 shadow-2xs">
                          <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                          Direct Local Link
                        </span>
                        <div className="h-0.5 flex-1 rounded-full bg-emerald-500" />
                        <ArrowRight className="h-3.5 w-3.5 shrink-0 text-emerald-600" aria-hidden="true" />
                      </div>
                      <span className="font-mono text-[9.5px] text-slate-400">
                        Offline-First · Zero Cloud Requirement
                      </span>
                    </div>
                  </div>

                  {/* Column 3: Target Machine (Main Part) */}
                  <div className="col-span-3">
                    <button
                      type="button"
                      onClick={() => setSelectedConnectionNode("main")}
                      className={`w-full rounded-2xl border-2 p-4 text-left shadow-sm transition ${
                        selectedConnectionNode === "main"
                          ? "border-blue-600 bg-blue-50/40 ring-4 ring-blue-500/10"
                          : "border-slate-300 bg-white hover:border-blue-400"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-600 text-white">
                          <Server className="h-4.5 w-4.5" aria-hidden="true" />
                        </div>
                        <span className="rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 font-mono text-[9.5px] font-semibold text-blue-700 uppercase">
                          Main Part
                        </span>
                      </div>
                      <p className="mt-3 truncate text-xs font-semibold text-slate-950">
                        {machine.name}
                      </p>
                      <p className="mt-0.5 truncate font-mono text-[10.5px] text-blue-600">
                        {mainPart.host}
                      </p>
                      <div className="mt-2.5 flex flex-wrap gap-1 font-mono text-[9.5px] text-slate-600">
                        <span className="rounded bg-slate-100 px-1.5 py-0.5">
                          {robotConfig?.backend ?? "sim"}
                        </span>
                        <span className="rounded bg-slate-100 px-1.5 py-0.5">
                          {robotConfig?.physics_engine ?? "kinematic"}
                        </span>
                        <span className="rounded bg-slate-100 px-1.5 py-0.5">
                          {mainPart.tickRateHz} Hz
                        </span>
                      </div>
                    </button>
                  </div>

                  {/* Column 4: Connected Sub-Parts & Remote Parts */}
                  <div className="col-span-3 space-y-2.5">
                    {subParts.map((part) => (
                      <button
                        key={part.id}
                        type="button"
                        onClick={() => setSelectedConnectionNode(part.id)}
                        className={`w-full rounded-2xl border p-3 text-left transition ${
                          selectedConnectionNode === part.id
                            ? "border-emerald-500 bg-emerald-50/50 ring-2 ring-emerald-500/15"
                            : "border-slate-200 bg-white hover:border-emerald-300"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="inline-flex items-center gap-1 font-mono text-[9.5px] font-semibold text-emerald-700 uppercase">
                            <GitBranch className="h-3 w-3" aria-hidden="true" />
                            Sub-Part
                          </span>
                          <span className="font-mono text-[9.5px] text-slate-400">
                            {part.tickRateHz} Hz
                          </span>
                        </div>
                        <p className="mt-1 truncate text-[11.5px] font-semibold text-slate-900">
                          {part.name}
                        </p>
                        <p className="truncate font-mono text-[10px] text-slate-500">{part.host}</p>
                      </button>
                    ))}

                    {remoteParts.map((part) => (
                      <button
                        key={part.id}
                        type="button"
                        onClick={() => setSelectedConnectionNode(part.id)}
                        className={`w-full rounded-2xl border p-3 text-left transition ${
                          selectedConnectionNode === part.id
                            ? "border-indigo-500 bg-indigo-50/50 ring-2 ring-indigo-500/15"
                            : "border-slate-200 bg-white hover:border-indigo-300"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="inline-flex items-center gap-1 font-mono text-[9.5px] font-semibold text-indigo-700 uppercase">
                            <Globe className="h-3 w-3" aria-hidden="true" />
                            Remote Part
                          </span>
                          <span className="rounded bg-indigo-50 px-1.5 py-0.5 font-mono text-[9px] text-indigo-700">
                            {part.accessMode}
                          </span>
                        </div>
                        <p className="mt-1 truncate text-[11.5px] font-semibold text-slate-900">
                          {part.name}
                        </p>
                        <p className="truncate font-mono text-[10px] text-slate-500">
                          {part.remoteMachineRef ?? part.host}
                        </p>
                      </button>
                    ))}

                    <button
                      type="button"
                      onClick={() => {
                        setActiveMode("builder");
                        setInspector({ kind: "sub_parts" });
                      }}
                      className="flex w-full items-center justify-center gap-1.5 rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 px-3 py-2.5 text-[11px] font-semibold text-slate-600 transition hover:border-blue-400 hover:bg-blue-50/40 hover:text-blue-700"
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      Manage Sub &amp; Remote Parts
                    </button>
                  </div>
                </div>
              </div>

              {/* Quick Architecture Summary Row */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs">
                  <p className="font-mono text-[10px] font-semibold text-slate-400 uppercase">
                    Hardware Topology
                  </p>
                  <p className="mt-1 text-lg font-semibold text-slate-950">
                    {components.length} Components · {machine.parts.length} Parts
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500">Team: {locationBreadcrumb}</p>
                </div>
                <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs">
                  <p className="font-mono text-[10px] font-semibold text-slate-400 uppercase">
                    Automation Blocks
                  </p>
                  <p className="mt-1 text-lg font-semibold text-slate-950">
                    {services.length} Services · {triggers.length} Triggers · {jobs.length} Jobs
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    Compiled into hiyelx.yaml v3 offline
                  </p>
                </div>
                <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs">
                  <p className="font-mono text-[10px] font-semibold text-slate-400 uppercase">
                    Next Modules
                  </p>
                  <div className="mt-2 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={onOpenMotion}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:border-blue-300 hover:text-blue-700"
                    >
                      Motion Lab →
                    </button>
                    <button
                      type="button"
                      onClick={onOpenSimulation}
                      className="rounded-lg bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-700"
                    >
                      3D Stage →
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* CENTER MODE 2: ROBOT BUILDER FLOWCHART + WIDE FULL-HEIGHT COMPONENT DRAWER */}
        {activeMode === "builder" && (
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            {/* Clean Flowchart Toolbar: DAG · Undo/Redo · Show/Hide Links · Motion/Simulate */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-200/80 bg-white px-4 py-2">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold ${
                    dagValidation.ok
                      ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                      : "border-rose-200 bg-rose-50 text-rose-700"
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      dagValidation.ok ? "bg-emerald-500" : "bg-rose-500"
                    }`}
                  />
                  {dagValidation.ok ? "Lifecycle depends_on DAG valid" : "Dependency cycle detected"}
                </span>

                <div className="h-4 w-px bg-slate-200" />

                {/* Undo / Redo Buttons */}
                <div className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 p-0.5">
                  <button
                    type="button"
                    aria-label="Undo flowchart action"
                    title="Undo (Ctrl/Cmd+Z)"
                    disabled={!canUndo}
                    onClick={onUndo}
                    className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-slate-700 transition hover:bg-white hover:text-slate-950 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="hidden sm:inline">Undo</span>
                  </button>
                  <button
                    type="button"
                    aria-label="Redo flowchart action"
                    title="Redo (Ctrl/Cmd+Shift+Z)"
                    disabled={!canRedo}
                    onClick={onRedo}
                    className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-slate-700 transition hover:bg-white hover:text-slate-950 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <Redo2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="hidden sm:inline">Redo</span>
                  </button>
                </div>

                {/* Show / Hide Active Links Toggle */}
                <button
                  type="button"
                  aria-label="Toggle active links visibility"
                  aria-pressed={showActiveLinks}
                  onClick={() => setShowActiveLinks((prev) => !prev)}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1 text-[11px] font-medium transition ${
                    showActiveLinks
                      ? "border-blue-200 bg-blue-50 text-blue-700"
                      : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  {showActiveLinks ? (
                    <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  {showActiveLinks ? "Links Visible" : "Links Hidden"}
                  <span className="font-mono text-[10px] opacity-75">({renderedEdges.length})</span>
                </button>
              </div>

              {/* Right Quick Transitions to Motion & Simulation */}
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={onOpenMotion}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3 py-1.5 text-[11px] font-semibold text-blue-700 transition hover:bg-blue-600 hover:text-white"
                >
                  <Compass className="h-3.5 w-3.5" aria-hidden="true" />
                  Motion →
                </button>
                <button
                  type="button"
                  onClick={onOpenSimulation}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 transition hover:border-slate-300 hover:bg-slate-50"
                >
                  <Box className="h-3.5 w-3.5" aria-hidden="true" />
                  Simulate
                </button>
              </div>
            </div>

            {/* Split Workspace: Left Interactive Flowchart | Right Full-Height Spacious Drawer */}
            <div className="flex min-h-0 flex-1 overflow-hidden">
              {/* Interactive Component Architecture Flowchart Canvas */}
              <div
                aria-label="Component Architecture Flowchart"
                className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-auto p-5"
                style={{
                  backgroundImage:
                    "radial-gradient(circle, rgba(148, 163, 184, 0.28) 1px, transparent 1px)",
                  backgroundSize: "18px 18px",
                }}
              >
                {/* Floating Direct Port-to-Port Linking HUD (Only shown while connecting nodes!) */}
                {linkingSourceId && (
                  <div
                    role="status"
                    aria-label="Interactive flowchart linking bar"
                    className="sticky top-0 z-20 mx-auto mb-3 flex flex-wrap items-center gap-2 rounded-2xl border border-blue-300 bg-white/95 px-3.5 py-2 text-xs shadow-lg backdrop-blur-xl"
                  >
                    <span className="inline-flex items-center gap-1.5 font-semibold text-blue-700">
                      <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                      Linking from <span className="font-mono">{linkingSourceId}</span>
                    </span>
                    <span className="text-[11px] text-slate-500">→ click any target input port</span>
                    <select
                      aria-label="Flowchart link type"
                      value={linkingKind}
                      onChange={(e) => setLinkingKind(e.target.value as StudioEdgeKind)}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-[10.5px] text-slate-800"
                    >
                      <option value="dependency">depends_on</option>
                      <option value="data">data</option>
                      <option value="command">command</option>
                      <option value="feedback">feedback</option>
                    </select>
                    {linkingKind !== "dependency" && (
                      <input
                        type="text"
                        aria-label="Flowchart link topic"
                        value={linkingTopic}
                        onChange={(e) => setLinkingTopic(e.target.value)}
                        placeholder="/topic"
                        className="w-28 rounded-lg border border-slate-200 bg-white px-2 py-1 font-mono text-[10.5px]"
                      />
                    )}
                    <button
                      type="button"
                      onClick={() => setLinkingSourceId(null)}
                      className="rounded-lg border border-slate-200 px-2 py-1 text-[10.5px] font-semibold text-slate-600 hover:bg-slate-100"
                    >
                      Cancel
                    </button>
                  </div>
                )}

                {components.length === 0 ? (
                  <div className="mx-auto my-auto max-w-lg rounded-3xl border border-dashed border-slate-300 bg-white/95 p-8 text-center shadow-2xs">
                    <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-50 text-blue-600">
                      <Network className="h-6 w-6" aria-hidden="true" />
                    </div>
                    <h3 className="mt-3 text-sm font-semibold text-slate-950">
                      Build {machine.name} from scratch
                    </h3>
                    <p className="mt-1 text-xs leading-relaxed text-slate-500">
                      Add verified HIYELX Official, Simulation, or Community components from the
                      registry, apply an Assisted Setup recipe, or author YAML/JSON directly.
                    </p>
                    <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setCatalogDefaultFolderId(null);
                          setCatalogOpen(true);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white shadow-2xs hover:bg-blue-700"
                      >
                        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                        Add Component
                      </button>
                      <button
                        type="button"
                        onClick={() => setInspector({ kind: "assisted" })}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:border-blue-300 hover:text-blue-700"
                      >
                        <Wand2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Assisted Setup
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveMode("code")}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:border-slate-300"
                      >
                        <Code2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Write Code
                      </button>
                    </div>
                  </div>
                ) : (
                  <div
                    className="relative"
                    style={{ width: flowchartLayout.width, height: flowchartLayout.height }}
                  >
                    {/* SVG Bezier Dependency & Data Flow Edges */}
                    <svg
                      width={flowchartLayout.width}
                      height={flowchartLayout.height}
                      className="pointer-events-none absolute inset-0"
                      aria-hidden="true"
                    >
                      <defs>
                        <marker
                          id="hiyelx-arrow-dep"
                          viewBox="0 0 10 10"
                          refX="8"
                          refY="5"
                          markerWidth="6"
                          markerHeight="6"
                          orient="auto-start-reverse"
                        >
                          <path d="M 0 1 L 10 5 L 0 9 z" fill="#2563eb" />
                        </marker>
                        <marker
                          id="hiyelx-arrow-flow"
                          viewBox="0 0 10 10"
                          refX="8"
                          refY="5"
                          markerWidth="6"
                          markerHeight="6"
                          orient="auto-start-reverse"
                        >
                          <path d="M 0 1 L 10 5 L 0 9 z" fill="#059669" />
                        </marker>
                      </defs>
                      {renderedEdges.map((edge) => {
                        const src = nodePositionById.get(edge.source);
                        const dst = nodePositionById.get(edge.target);
                        if (!src || !dst) return null;
                        const x1 = src.x + NODE_WIDTH;
                        const y1 = src.y + NODE_HEIGHT / 2;
                        const x2 = dst.x;
                        const y2 = dst.y + NODE_HEIGHT / 2;
                        const dx = Math.max(48, Math.abs(x2 - x1) * 0.45);
                        const path = `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
                        const isDep = edge.kind === "dependency";
                        return (
                          <path
                            key={edge.id}
                            d={path}
                            fill="none"
                            stroke={isDep ? "#2563eb" : "#059669"}
                            strokeWidth={isDep ? 2 : 1.75}
                            strokeDasharray={isDep ? undefined : "5 4"}
                            markerEnd={isDep ? "url(#hiyelx-arrow-dep)" : "url(#hiyelx-arrow-flow)"}
                          />
                        );
                      })}
                    </svg>

                    {/* Clean Flowchart Nodes with Direct Input/Output Ports (No delete or Edit JSON clutter!) */}
                    {flowchartLayout.nodes.map((node) => {
                      const selected =
                        inspector?.kind === "component" && inspector.componentId === node.id;
                      const isLinkSource = linkingSourceId === node.id;
                      const isLinkTargetCandidate =
                        linkingSourceId !== null && linkingSourceId !== node.id;
                      const settingsPreview = Object.entries(node.settings)
                        .slice(0, 2)
                        .map(([k, v]) => `${k}: ${String(v)}`)
                        .join(" · ");

                      return (
                        <div
                          key={node.id}
                          style={{
                            left: node.x,
                            top: node.y,
                            width: NODE_WIDTH,
                            minHeight: NODE_HEIGHT,
                          }}
                          className={`group absolute flex flex-col justify-between rounded-2xl border-2 bg-white p-3.5 shadow-sm transition ${
                            isLinkSource
                              ? "border-blue-600 ring-4 ring-blue-500/20"
                              : selected
                                ? "border-blue-600 ring-4 ring-blue-500/12"
                                : "border-slate-200/90 hover:border-blue-300"
                          }`}
                        >
                          {/* Left Input Connection Port */}
                          <button
                            type="button"
                            aria-label={`Connect input port of ${node.id}`}
                            title={
                              isLinkTargetCandidate
                                ? `Click to link ${linkingSourceId} → ${node.id}`
                                : `Input port (${node.dependsOn.length} dependencies)`
                            }
                            onClick={(event) => {
                              event.stopPropagation();
                              if (isLinkTargetCandidate) {
                                handleCompletePortLink(node.id);
                              } else {
                                setInspector({ kind: "component", componentId: node.id });
                                setComponentDrawerTab("json");
                              }
                            }}
                            className={`absolute top-1/2 -left-2.5 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-full border-2 transition ${
                              isLinkTargetCandidate
                                ? "scale-115 animate-pulse border-blue-600 bg-blue-600 text-white shadow-md"
                                : "border-slate-300 bg-white text-slate-400 hover:border-blue-500 hover:bg-blue-50 hover:text-blue-600"
                            }`}
                          >
                            <span className="h-1.5 w-1.5 rounded-full bg-current" />
                          </button>

                          {/* Right Output Connection Port */}
                          <button
                            type="button"
                            aria-label={`Start link from ${node.id}`}
                            title={`Start connection from ${node.id}`}
                            onClick={(event) => {
                              event.stopPropagation();
                              handleStartPortLink(node.id);
                            }}
                            className={`absolute top-1/2 -right-2.5 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-full border-2 transition ${
                              isLinkSource
                                ? "scale-115 border-blue-600 bg-blue-600 text-white shadow-md"
                                : "border-slate-300 bg-white text-slate-400 hover:border-blue-500 hover:bg-blue-50 hover:text-blue-600"
                            }`}
                          >
                            <Link2 className="h-2.5 w-2.5" aria-hidden="true" />
                          </button>

                          {/* Clickable Clean Card Face -> Opens Spacious Component Inspector */}
                          <button
                            type="button"
                            aria-label={`Select flowchart component ${node.id}`}
                            onClick={() => {
                              if (isLinkTargetCandidate) {
                                handleCompletePortLink(node.id);
                              } else {
                                setInspector({ kind: "component", componentId: node.id });
                                setComponentDrawerTab("json");
                              }
                            }}
                            className="flex flex-1 flex-col justify-between text-left"
                          >
                            <div className="flex items-start gap-2.5">
                              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-100 bg-slate-50">
                                <HardwareVisual
                                  model={node.model}
                                  category={node.category}
                                  size="sm"
                                />
                              </div>
                              <div className="min-w-0 flex-1">
                                <p className="truncate font-mono text-xs font-semibold text-slate-950">
                                  {node.id}
                                </p>
                                <p className="truncate font-mono text-[10px] text-blue-600">
                                  {node.model}
                                </p>
                              </div>
                            </div>

                            <div className="mt-2.5 space-y-1.5">
                              {settingsPreview && (
                                <p className="truncate rounded-md bg-slate-50 px-2 py-0.5 font-mono text-[9.5px] text-slate-500">
                                  {settingsPreview}
                                </p>
                              )}
                              <div className="flex items-center justify-between gap-1 text-[9.5px]">
                                <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-slate-600 uppercase">
                                  {node.category}
                                </span>
                                {node.folderName && (
                                  <span className="truncate rounded bg-amber-50 px-1.5 py-0.5 text-amber-700">
                                    {node.folderName}
                                  </span>
                                )}
                              </div>
                            </div>
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Collapsible Active Links Strip (Controlled by Show/Hide Links Button!) */}
                {showActiveLinks && renderedEdges.length > 0 && (
                  <div
                    aria-label="Active flowchart links"
                    className="mt-auto flex flex-wrap items-center gap-1.5 border-t border-slate-200/70 pt-3"
                  >
                    <span className="font-mono text-[10px] font-semibold text-slate-400 uppercase">
                      Active Links:
                    </span>
                    {renderedEdges.map((edge) => (
                      <span
                        key={edge.id}
                        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[10px] ${
                          edge.kind === "dependency"
                            ? "border-blue-200 bg-blue-50 text-blue-700"
                            : "border-emerald-200 bg-emerald-50 text-emerald-700"
                        }`}
                      >
                        {edge.source} → {edge.target}
                        <span className="opacity-70">
                          ({edge.kind === "dependency" ? "depends_on" : edge.topic ?? edge.kind})
                        </span>
                        <button
                          type="button"
                          aria-label={`Remove connection ${edge.source} to ${edge.target}`}
                          onClick={() => handleRemoveRenderedEdge(edge)}
                          className="rounded-full p-0.5 hover:bg-white/70"
                        >
                          <X className="h-2.5 w-2.5" aria-hidden="true" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {/* =====================================================================
                  SPACIOUS RIGHT-DOCKED FULL-HEIGHT INSPECTOR DRAWER (480px–540px)
                  ===================================================================== */}
              {inspector !== null && (
                <aside
                  aria-label="Builder detail drawer"
                  className="flex w-[460px] shrink-0 flex-col border-l border-slate-200 bg-white shadow-[-6px_0_24px_rgba(15,23,42,0.05)] xl:w-[520px]"
                >
                  {/* 1. SELECTED COMPONENT: MODERN JSON IDE + PUBLISHER DOCUMENTATION/README */}
                  {inspector.kind === "component" && selectedComponent && (
                    <div className="flex min-h-0 flex-1 flex-col">
                      {/* Component Header */}
                      <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
                        <div className="flex min-w-0 items-center gap-3">
                          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50">
                            <HardwareVisual
                              model={selectedComponent.model}
                              category={selectedComponent.category}
                              size="sm"
                            />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <h3 className="truncate font-mono text-sm font-bold text-slate-950">
                                {selectedComponent.id}
                              </h3>
                              <span className="rounded-md bg-blue-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-blue-700">
                                {selectedComponent.model}
                              </span>
                            </div>
                            <p className="mt-0.5 truncate text-[11px] text-slate-500">
                              {selectedComponentProfile
                                ? `${selectedComponentProfile.publisher} · v${selectedComponentProfile.version}`
                                : `HAL ${selectedComponent.category} component`}
                            </p>
                          </div>
                        </div>

                        <button
                          type="button"
                          aria-label="Close component inspector"
                          onClick={() => setInspector(null)}
                          className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-800"
                        >
                          <X className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>

                      {/* 2-Tab Bar: JSON Config | Publisher Documentation & Examples */}
                      <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/70 px-5 py-2">
                        <div
                          role="tablist"
                          aria-label="Component detail tabs"
                          className="inline-flex rounded-xl border border-slate-200/80 bg-white p-0.5"
                        >
                          <button
                            type="button"
                            role="tab"
                            aria-selected={componentDrawerTab === "json"}
                            onClick={() => setComponentDrawerTab("json")}
                            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-[11px] font-semibold transition ${
                              componentDrawerTab === "json"
                                ? "bg-slate-950 text-white"
                                : "text-slate-600 hover:text-slate-950"
                            }`}
                          >
                            <Code2 className="h-3.5 w-3.5" aria-hidden="true" />
                            Configuration (JSON)
                          </button>
                          <button
                            type="button"
                            role="tab"
                            aria-selected={componentDrawerTab === "docs"}
                            onClick={() => setComponentDrawerTab("docs")}
                            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-[11px] font-semibold transition ${
                              componentDrawerTab === "docs"
                                ? "bg-blue-600 text-white"
                                : "text-slate-600 hover:text-slate-950"
                            }`}
                          >
                            <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                            Documentation &amp; Examples
                          </button>
                        </div>

                        <button
                          type="button"
                          aria-label={`Delete component ${selectedComponent.id}`}
                          onClick={() => {
                            onRemoveComponent(selectedComponent.id);
                            setInspector(null);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700 transition hover:bg-rose-600 hover:text-white"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          Delete
                        </button>
                      </div>

                      {/* TAB 1: MODERN SPACIOUS JSON CODE EDITOR + FOLDER + DEPENDENCIES */}
                      {componentDrawerTab === "json" && (
                        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-5">
                          {/* Modern Dark IDE JSON Block with Line Numbers */}
                          <div className="flex flex-col overflow-hidden rounded-2xl border border-slate-800 bg-[#0d1117] shadow-sm">
                            <div className="flex items-center justify-between border-b border-slate-800 bg-[#161b22] px-3.5 py-2">
                              <div className="flex items-center gap-2">
                                <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" />
                                <span className="font-mono text-[10.5px] font-semibold text-slate-200">
                                  {selectedComponent.id}.settings.json
                                </span>
                              </div>
                              <div className="flex items-center gap-1.5">
                                {jsonValidation.ok ? (
                                  <span className="rounded-md bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-300">
                                    {jsonDirty ? "Unsaved" : "Valid JSON"}
                                  </span>
                                ) : (
                                  <span className="rounded-md bg-rose-500/20 px-2 py-0.5 font-mono text-[10px] font-semibold text-rose-300">
                                    Syntax Error
                                  </span>
                                )}
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (jsonValidation.ok) {
                                      setJsonDraft(JSON.stringify(jsonValidation.value, null, 2));
                                    }
                                  }}
                                  className="rounded-md px-2 py-0.5 font-mono text-[10px] text-slate-300 hover:bg-slate-800 hover:text-white"
                                >
                                  Format
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setJsonDraft(
                                      JSON.stringify(selectedComponent.settings, null, 2),
                                    );
                                    setJsonDirty(false);
                                  }}
                                  title="Reset to saved settings"
                                  className="rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
                                >
                                  <RotateCcw className="h-3 w-3" aria-hidden="true" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => copySnippet("comp-json", jsonDraft)}
                                  className="rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
                                  title="Copy JSON"
                                >
                                  {copiedKey === "comp-json" ? (
                                    <Check className="h-3 w-3 text-emerald-400" aria-hidden="true" />
                                  ) : (
                                    <Copy className="h-3 w-3" aria-hidden="true" />
                                  )}
                                </button>
                              </div>
                            </div>

                            <div className="flex min-h-[220px] flex-1">
                              <div
                                aria-hidden="true"
                                className="w-10 shrink-0 select-none border-r border-slate-800/80 bg-[#0d1117] py-3 pr-2.5 text-right font-mono text-[11px] leading-6 text-slate-600"
                              >
                                {Array.from({ length: jsonLineCount }, (_, idx) => (
                                  <div key={idx + 1}>{idx + 1}</div>
                                ))}
                              </div>
                              <textarea
                                aria-label="Component JSON config editor"
                                rows={Math.max(10, jsonLineCount)}
                                value={jsonDraft}
                                onChange={(event) => {
                                  setJsonDraft(event.target.value);
                                  setJsonDirty(true);
                                }}
                                spellCheck={false}
                                className="w-full resize-y bg-[#0d1117] p-3 font-mono text-[12.5px] leading-6 text-emerald-300 outline-none"
                              />
                            </div>

                            {!jsonValidation.ok && (
                              <div className="border-t border-rose-900/60 bg-rose-950/60 px-3.5 py-2 font-mono text-[10.5px] text-rose-300">
                                {jsonValidation.error}
                              </div>
                            )}

                            <div className="flex items-center justify-between border-t border-slate-800 bg-[#161b22] px-3.5 py-2.5">
                              <span className="text-[10.5px] text-slate-400">
                                Writes directly to <span className="font-mono">robot.yaml</span> &amp;{" "}
                                <span className="font-mono">hiyelx.yaml</span>
                              </span>
                              <button
                                type="button"
                                disabled={!jsonValidation.ok || !jsonDirty}
                                onClick={handleApplyComponentJson}
                                className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-blue-500 disabled:bg-slate-800 disabled:text-slate-500"
                              >
                                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                                Apply JSON Config
                              </button>
                            </div>
                          </div>

                          {/* Folder Organization */}
                          <div className="rounded-2xl border border-slate-200/90 bg-slate-50/70 p-3.5">
                            <label
                              htmlFor="inspector-folder-select"
                              className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-700"
                            >
                              <Folder className="h-3.5 w-3.5 text-amber-500" aria-hidden="true" />
                              Tree Folder Organization
                            </label>
                            <select
                              id="inspector-folder-select"
                              aria-label="Assign component to folder"
                              value={componentFolders[selectedComponent.id] ?? ""}
                              onChange={(event) =>
                                onAssignComponentFolder(
                                  selectedComponent.id,
                                  event.target.value || null,
                                )
                              }
                              className="mt-2 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 outline-none focus:border-blue-500"
                            >
                              <option value="">Root (No folder)</option>
                              {folders.map((f) => (
                                <option key={f.id} value={f.id}>
                                  {f.name}
                                </option>
                              ))}
                            </select>
                          </div>

                          {/* Lifecycle Dependencies */}
                          <div className="rounded-2xl border border-slate-200/90 bg-slate-50/70 p-3.5">
                            <p className="text-[11px] font-semibold text-slate-700">
                              Lifecycle Dependencies (depends_on)
                            </p>
                            <p className="mt-0.5 text-[10.5px] text-slate-500">
                              Toggle components that must initialize before{" "}
                              <span className="font-mono text-slate-800">
                                {selectedComponent.id}
                              </span>
                              . You can also link directly via Flowchart ports.
                            </p>
                            <div className="mt-2.5 flex flex-wrap gap-1.5">
                              {components
                                .filter((other) => other.id !== selectedComponent.id)
                                .map((other) => {
                                  const active = selectedComponent.depends_on.includes(other.id);
                                  return (
                                    <button
                                      key={other.id}
                                      type="button"
                                      onClick={() =>
                                        onToggleComponentDependency(selectedComponent.id, other.id)
                                      }
                                      className={`rounded-lg border px-2.5 py-1 font-mono text-[10.5px] transition ${
                                        active
                                          ? "border-blue-500 bg-blue-50 font-semibold text-blue-700"
                                          : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"
                                      }`}
                                    >
                                      {active ? "✓ " : "+ "}
                                      {other.id}
                                    </button>
                                  );
                                })}
                              {components.length <= 1 && (
                                <p className="text-[10.5px] text-slate-400">
                                  Add another component to declare startup dependencies.
                                </p>
                              )}
                            </div>
                          </div>
                        </div>
                      )}

                      {/* TAB 2: PUBLISHER COMPONENT DOCUMENTATION, README & EXAMPLES */}
                      {componentDrawerTab === "docs" && (
                        <div
                          aria-label="Component publisher documentation"
                          className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-5 text-xs"
                        >
                          {selectedComponentProfile ? (
                            <>
                              {/* Publisher Verification Header */}
                              <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-950">
                                    <BadgeCheck
                                      className="h-4 w-4 text-blue-600"
                                      aria-hidden="true"
                                    />
                                    {selectedComponentProfile.name}
                                  </span>
                                  <span className="rounded-full border border-blue-200 bg-blue-50 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-blue-700">
                                    v{selectedComponentProfile.version}
                                  </span>
                                </div>
                                <div className="mt-3 grid grid-cols-3 gap-2 text-[10.5px]">
                                  <div className="rounded-lg bg-white px-2.5 py-1.5">
                                    <p className="flex items-center gap-1 text-[9.5px] text-slate-400 uppercase">
                                      <UserCheck className="h-3 w-3" aria-hidden="true" />
                                      Publisher
                                    </p>
                                    <p className="mt-0.5 truncate font-semibold text-slate-800">
                                      {selectedComponentProfile.publisher}
                                    </p>
                                  </div>
                                  <div className="rounded-lg bg-white px-2.5 py-1.5">
                                    <p className="flex items-center gap-1 text-[9.5px] text-slate-400 uppercase">
                                      <Calendar className="h-3 w-3" aria-hidden="true" />
                                      Published
                                    </p>
                                    <p className="mt-0.5 font-mono font-semibold text-slate-800">
                                      {selectedComponentProfile.publishedAt}
                                    </p>
                                  </div>
                                  <div className="rounded-lg bg-white px-2.5 py-1.5">
                                    <p className="flex items-center gap-1 text-[9.5px] text-slate-400 uppercase">
                                      <Scale className="h-3 w-3" aria-hidden="true" />
                                      License
                                    </p>
                                    <p className="mt-0.5 font-mono font-semibold text-slate-800">
                                      {selectedComponentProfile.license}
                                    </p>
                                  </div>
                                </div>
                              </div>

                              {/* README Overview */}
                              <div className="space-y-1.5">
                                <h4 className="font-mono text-[10.5px] font-semibold tracking-wider text-slate-400 uppercase">
                                  README · Overview
                                </h4>
                                <p className="leading-relaxed text-slate-700">
                                  {selectedComponentProfile.documentation?.overview ??
                                    selectedComponentProfile.summary}
                                </p>
                              </div>

                              {/* Hardware & HAL Notes */}
                              {selectedComponentProfile.documentation?.hardwareNotes && (
                                <div className="flex items-start gap-2.5 rounded-2xl border border-blue-200/80 bg-blue-50/50 p-3.5 text-[11px] text-blue-950">
                                  <Info
                                    className="mt-0.5 h-4 w-4 shrink-0 text-blue-600"
                                    aria-hidden="true"
                                  />
                                  <p className="leading-relaxed">
                                    {selectedComponentProfile.documentation.hardwareNotes}
                                  </p>
                                </div>
                              )}

                              {/* Parameter Reference Table */}
                              {selectedComponentProfile.documentation &&
                                selectedComponentProfile.documentation.parameters.length > 0 && (
                                  <div className="space-y-2">
                                    <h4 className="font-mono text-[10.5px] font-semibold tracking-wider text-slate-400 uppercase">
                                      JSON Configuration Parameters
                                    </h4>
                                    <div className="overflow-hidden rounded-xl border border-slate-200">
                                      <table className="w-full text-left text-[11px]">
                                        <thead className="border-b border-slate-200 bg-slate-50 font-mono text-[9.5px] text-slate-500 uppercase">
                                          <tr>
                                            <th className="px-3 py-2">Key</th>
                                            <th className="px-2 py-2">Type</th>
                                            <th className="px-2 py-2">Default</th>
                                            <th className="px-3 py-2">Description</th>
                                          </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-100">
                                          {selectedComponentProfile.documentation.parameters.map(
                                            (param) => (
                                              <tr key={param.key} className="bg-white">
                                                <td className="px-3 py-2 font-mono font-semibold text-blue-700">
                                                  {param.key}
                                                </td>
                                                <td className="px-2 py-2 font-mono text-[10px] text-slate-500">
                                                  {param.type}
                                                </td>
                                                <td className="px-2 py-2 font-mono text-[10px] text-slate-700">
                                                  {param.defaultValue}
                                                </td>
                                                <td className="px-3 py-2 text-slate-600">
                                                  {param.description}
                                                </td>
                                              </tr>
                                            ),
                                          )}
                                        </tbody>
                                      </table>
                                    </div>
                                  </div>
                                )}

                              {/* Publisher Examples with 1-Click Load into JSON Config */}
                              {selectedComponentProfile.documentation &&
                                selectedComponentProfile.documentation.examples.length > 0 && (
                                  <div className="space-y-2.5">
                                    <h4 className="font-mono text-[10.5px] font-semibold tracking-wider text-slate-400 uppercase">
                                      Publisher Examples
                                    </h4>
                                    {selectedComponentProfile.documentation.examples.map(
                                      (example) => (
                                        <div
                                          key={example.title}
                                          className="overflow-hidden rounded-2xl border border-slate-200 bg-white"
                                        >
                                          <div className="flex items-start justify-between gap-2 border-b border-slate-100 bg-slate-50/70 px-3.5 py-2.5">
                                            <div>
                                              <p className="text-xs font-semibold text-slate-900">
                                                {example.title}
                                              </p>
                                              <p className="mt-0.5 text-[10.5px] text-slate-500">
                                                {example.description}
                                              </p>
                                            </div>
                                            <button
                                              type="button"
                                              onClick={() => {
                                                setJsonDraft(
                                                  JSON.stringify(example.jsonConfig, null, 2),
                                                );
                                                setJsonDirty(true);
                                                setComponentDrawerTab("json");
                                              }}
                                              className="shrink-0 rounded-lg bg-slate-950 px-2.5 py-1 text-[10.5px] font-semibold text-white transition hover:bg-blue-600"
                                            >
                                              Load Example
                                            </button>
                                          </div>
                                          <pre className="overflow-x-auto bg-[#0d1117] p-3 font-mono text-[11px] leading-relaxed text-emerald-300">
                                            {JSON.stringify(example.jsonConfig, null, 2)}
                                          </pre>
                                        </div>
                                      ),
                                    )}
                                  </div>
                                )}

                              {/* Package Contents */}
                              <div className="rounded-2xl border border-slate-200 bg-slate-50/60 p-3.5">
                                <p className="flex items-center gap-1.5 font-mono text-[10px] font-semibold text-slate-500 uppercase">
                                  <Tag className="h-3 w-3" aria-hidden="true" />
                                  Package Contents
                                </p>
                                <ul className="mt-2 space-y-1 text-[11px] text-slate-700">
                                  {selectedComponentProfile.contents.map((item) => (
                                    <li key={item} className="flex items-center gap-1.5">
                                      <CheckCircle2
                                        className="h-3.5 w-3.5 shrink-0 text-emerald-600"
                                        aria-hidden="true"
                                      />
                                      {item}
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            </>
                          ) : (
                            <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-5 text-center">
                              <p className="text-xs font-semibold text-slate-800">
                                Custom / External HAL Model
                              </p>
                              <p className="mt-1 text-[11px] text-slate-500">
                                No registry README attached for{" "}
                                <span className="font-mono">{selectedComponent.model}</span>. Edit
                                its raw attributes in the Configuration (JSON) tab.
                              </p>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {/* 2. WORKING ENVIRONMENT, BLOCKS & ADVANCED INSPECTOR PANELS */}
                  {inspector.kind !== "component" && (
                    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-5">
                      {inspector.kind === "environment" && (
                        <WorkingEnvironmentPanel
                          scene={environmentScene}
                          onChangeScene={onChangeEnvironmentScene}
                          favoriteTemplateIds={favoriteTemplateIds}
                          {...(onToggleFavoriteTemplate ? { onToggleFavoriteTemplate } : {})}
                          onClose={() => setInspector(null)}
                          onStatusMessage={setStatusBanner}
                        />
                      )}

                      {inspector.kind === "services" && (
                        <div className="space-y-3.5">
                          <div className="flex items-center justify-between">
                            <div>
                              <h3 className="text-sm font-semibold text-slate-950">
                                Runtime Services ({services.length})
                              </h3>
                              <p className="text-[11px] text-slate-500">
                                Motion, Vision, Navigation &amp; SQLite Data Capture services.
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => setInspector(null)}
                              className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
                            >
                              <X className="h-4 w-4" aria-hidden="true" />
                            </button>
                          </div>
                          <div className="space-y-2.5">
                            {BUILTIN_SERVICE_BLOCKS.map((svc) => {
                              const attached = services.find(
                                (s) => s.serviceType === svc.serviceType,
                              );
                              return (
                                <div
                                  key={svc.id}
                                  className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/50 p-3"
                                >
                                  <div className="min-w-0">
                                    <p className="truncate text-xs font-semibold text-slate-900">
                                      {svc.name}
                                    </p>
                                    <p className="font-mono text-[10px] text-blue-600">
                                      {svc.serviceType} · {svc.model}
                                    </p>
                                  </div>
                                  {attached ? (
                                    <div className="flex shrink-0 items-center gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() => onToggleService(attached.id)}
                                        className={`rounded-lg px-2 py-1 text-[10.5px] font-semibold ${
                                          attached.enabled
                                            ? "bg-emerald-100 text-emerald-800"
                                            : "bg-slate-200 text-slate-600"
                                        }`}
                                      >
                                        {attached.enabled ? "Enabled" : "Paused"}
                                      </button>
                                      <button
                                        type="button"
                                        aria-label={`Remove service ${attached.id}`}
                                        onClick={() => onRemoveService(attached.id)}
                                        className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                                      >
                                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                      </button>
                                    </div>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => onAddService(svc)}
                                      className="shrink-0 rounded-lg bg-slate-950 px-2.5 py-1 text-[10.5px] font-semibold text-white hover:bg-blue-600"
                                    >
                                      + Attach
                                    </button>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {inspector.kind === "triggers" && (
                        <div className="space-y-3.5">
                          <div className="flex items-center justify-between">
                            <h3 className="text-sm font-semibold text-slate-950">
                              Safety &amp; Telemetry Triggers ({triggers.length})
                            </h3>
                            <button
                              type="button"
                              onClick={() => setInspector(null)}
                              className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
                            >
                              <X className="h-4 w-4" aria-hidden="true" />
                            </button>
                          </div>
                          <form
                            onSubmit={handleCreateTriggerSubmit}
                            className="space-y-2 rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5"
                          >
                            <input
                              type="text"
                              required
                              aria-label="Trigger name"
                              value={trigName}
                              onChange={(e) => setTrigName(e.target.value)}
                              placeholder="Trigger name (e.g. Thermal Guard Stop)"
                              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs"
                            />
                            <div className="grid grid-cols-2 gap-2">
                              <select
                                aria-label="Trigger event"
                                value={trigEvent}
                                onChange={(e) => setTrigEvent(e.target.value as TriggerEventKind)}
                                className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 font-mono text-[11px]"
                              >
                                <option value="sensor_threshold">sensor_threshold</option>
                                <option value="safe_stop_triggered">safe_stop_triggered</option>
                                <option value="part_offline">part_offline</option>
                                <option value="fault_code">fault_code</option>
                              </select>
                              <select
                                aria-label="Trigger action"
                                value={trigAction}
                                onChange={(e) => setTrigAction(e.target.value as TriggerActionKind)}
                                className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 font-mono text-[11px]"
                              >
                                <option value="safe_stop">safe_stop</option>
                                <option value="log_history">log_history</option>
                                <option value="run_job">run_job</option>
                              </select>
                            </div>
                            <div className="grid grid-cols-3 gap-2">
                              <input
                                type="text"
                                value={trigMetric}
                                onChange={(e) => setTrigMetric(e.target.value)}
                                placeholder="metric"
                                className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 font-mono text-[11px]"
                              />
                              <select
                                value={trigOp}
                                onChange={(e) => setTrigOp(e.target.value as TriggerOperatorKind)}
                                className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 font-mono text-[11px]"
                              >
                                <option value="gt">&gt;</option>
                                <option value="lt">&lt;</option>
                                <option value="gte">&gt;=</option>
                                <option value="lte">&lt;=</option>
                              </select>
                              <input
                                type="number"
                                step="0.05"
                                value={trigThreshold}
                                onChange={(e) => setTrigThreshold(e.target.value)}
                                className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 font-mono text-[11px]"
                              />
                            </div>
                            <button
                              type="submit"
                              className="w-full rounded-xl bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-700"
                            >
                              + Add Trigger
                            </button>
                          </form>
                          <div className="space-y-1.5">
                            {triggers.map((trig) => (
                              <div
                                key={trig.id}
                                className="flex items-center justify-between rounded-xl border border-slate-200 px-3 py-2 text-xs"
                              >
                                <div className="min-w-0">
                                  <p className="truncate font-semibold text-slate-900">
                                    {trig.name}
                                  </p>
                                  <p className="font-mono text-[10px] text-slate-500">
                                    {trig.event} → {trig.action}
                                  </p>
                                </div>
                                <div className="flex shrink-0 items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => onToggleTrigger(trig.id)}
                                    className={`rounded-lg px-2 py-0.5 text-[10.5px] font-semibold ${
                                      trig.enabled
                                        ? "bg-emerald-100 text-emerald-800"
                                        : "bg-slate-100 text-slate-500"
                                    }`}
                                  >
                                    {trig.enabled ? "Active" : "Muted"}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => onRemoveTrigger(trig.id)}
                                    className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                  </button>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {inspector.kind === "jobs" && (
                        <div className="space-y-3.5">
                          <div className="flex items-center justify-between">
                            <h3 className="text-sm font-semibold text-slate-950">
                              Scheduled Jobs ({jobs.length})
                            </h3>
                            <button
                              type="button"
                              onClick={() => setInspector(null)}
                              className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
                            >
                              <X className="h-4 w-4" aria-hidden="true" />
                            </button>
                          </div>
                          <form
                            onSubmit={handleCreateJobSubmit}
                            className="space-y-2 rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5"
                          >
                            <input
                              type="text"
                              required
                              aria-label="Job name"
                              value={jobName}
                              onChange={(e) => setJobName(e.target.value)}
                              placeholder="Job name (e.g. Hourly Encoder Check)"
                              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs"
                            />
                            <div className="grid grid-cols-2 gap-2">
                              <select
                                aria-label="Job schedule"
                                value={jobSchedule}
                                onChange={(e) => setJobSchedule(e.target.value as JobScheduleKind)}
                                className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 font-mono text-[11px]"
                              >
                                <option value="interval">interval</option>
                                <option value="cron">cron</option>
                                <option value="on_startup">on_startup</option>
                                <option value="manual">manual</option>
                              </select>
                              <select
                                aria-label="Job task kind"
                                value={jobTaskKind}
                                onChange={(e) => setJobTaskKind(e.target.value as JobTaskKind)}
                                className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 font-mono text-[11px]"
                              >
                                <option value="calibration">calibration</option>
                                <option value="preflight_check">preflight_check</option>
                                <option value="data_capture">data_capture</option>
                                <option value="motion_sequence">motion_sequence</option>
                              </select>
                            </div>
                            <div className="grid grid-cols-2 gap-2">
                              {jobSchedule === "cron" ? (
                                <input
                                  type="text"
                                  value={jobCron}
                                  onChange={(e) => setJobCron(e.target.value)}
                                  placeholder="0 6 * * *"
                                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[11px]"
                                />
                              ) : (
                                <input
                                  type="number"
                                  value={jobInterval}
                                  onChange={(e) => setJobInterval(e.target.value)}
                                  placeholder="60s"
                                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[11px]"
                                />
                              )}
                              <input
                                type="text"
                                value={jobTarget}
                                onChange={(e) => setJobTarget(e.target.value)}
                                placeholder="applications/calibrate.yaml"
                                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[11px]"
                              />
                            </div>
                            <button
                              type="submit"
                              className="w-full rounded-xl bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-700"
                            >
                              + Schedule Job
                            </button>
                          </form>
                          <div className="space-y-1.5">
                            {jobs.map((job) => (
                              <div
                                key={job.id}
                                className="flex items-center justify-between rounded-xl border border-slate-200 px-3 py-2 text-xs"
                              >
                                <div className="min-w-0">
                                  <p className="truncate font-semibold text-slate-900">
                                    {job.name}
                                  </p>
                                  <p className="font-mono text-[10px] text-slate-500">
                                    {job.scheduleType} · {job.taskKind}
                                  </p>
                                </div>
                                <div className="flex shrink-0 items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => onToggleJob(job.id)}
                                    className={`rounded-lg px-2 py-0.5 text-[10.5px] font-semibold ${
                                      job.enabled
                                        ? "bg-emerald-100 text-emerald-800"
                                        : "bg-slate-100 text-slate-500"
                                    }`}
                                  >
                                    {job.enabled ? "Active" : "Paused"}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => onRemoveJob(job.id)}
                                    className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                  </button>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {inspector.kind === "assisted" && (
                        <div className="space-y-3.5">
                          <div className="flex items-center justify-between">
                            <div>
                              <h3 className="text-sm font-semibold text-slate-950">
                                Assisted Setup Recipes
                              </h3>
                              <p className="text-[11px] text-slate-500">
                                Apply a curated starter pack of components, services &amp; triggers.
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => setInspector(null)}
                              className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
                            >
                              <X className="h-4 w-4" aria-hidden="true" />
                            </button>
                          </div>
                          <div className="space-y-3">
                            {ASSISTED_SETUP_RECIPES.map((recipe) => (
                              <div
                                key={recipe.id}
                                className="rounded-2xl border border-slate-200 bg-slate-50/60 p-4"
                              >
                                <span className="rounded-full bg-blue-50 px-2 py-0.5 font-mono text-[9.5px] font-semibold text-blue-700">
                                  {recipe.badge}
                                </span>
                                <h4 className="mt-2 text-xs font-semibold text-slate-950">
                                  {recipe.title}
                                </h4>
                                <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
                                  {recipe.description}
                                </p>
                                <button
                                  type="button"
                                  onClick={() => {
                                    onApplyAssistedRecipe(recipe);
                                    setStatusBanner(`Applied Assisted Setup "${recipe.title}".`);
                                  }}
                                  className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-slate-950 px-3 py-2 text-[11px] font-semibold text-white hover:bg-blue-600"
                                >
                                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                                  Apply Recipe
                                </button>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {inspector.kind === "maintenance" && location && (
                        <div className="space-y-4">
                          <div className="flex items-center justify-between">
                            <div>
                              <h3 className="text-sm font-semibold text-slate-950">
                                Maintenance Window ({location.name})
                              </h3>
                              <p className="text-[11px] text-slate-500">
                                Controls staged rollout eligibility &amp; fail-closed auto-rollback.
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => setInspector(null)}
                              className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
                            >
                              <X className="h-4 w-4" aria-hidden="true" />
                            </button>
                          </div>
                          <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
                            <div>
                              <label
                                htmlFor="adv-mw-tz"
                                className="block text-[11px] font-semibold text-slate-700"
                              >
                                Timezone
                              </label>
                              <input
                                id="adv-mw-tz"
                                type="text"
                                value={location.maintenanceWindow.timezone}
                                onChange={(e) =>
                                  onUpdateMaintenanceWindow(location.id, {
                                    ...location.maintenanceWindow,
                                    timezone: e.target.value,
                                  })
                                }
                                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs"
                              />
                            </div>
                            <div className="grid grid-cols-2 gap-2.5">
                              <div>
                                <label
                                  htmlFor="adv-mw-start"
                                  className="block text-[11px] font-semibold text-slate-700"
                                >
                                  Start Time
                                </label>
                                <input
                                  id="adv-mw-start"
                                  type="text"
                                  value={location.maintenanceWindow.startTime}
                                  onChange={(e) =>
                                    onUpdateMaintenanceWindow(location.id, {
                                      ...location.maintenanceWindow,
                                      startTime: e.target.value,
                                    })
                                  }
                                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs"
                                />
                              </div>
                              <div>
                                <label
                                  htmlFor="adv-mw-dur"
                                  className="block text-[11px] font-semibold text-slate-700"
                                >
                                  Duration (min)
                                </label>
                                <input
                                  id="adv-mw-dur"
                                  type="number"
                                  min={15}
                                  value={location.maintenanceWindow.durationMinutes}
                                  onChange={(e) => {
                                    const v = Number(e.target.value);
                                    if (Number.isFinite(v) && v >= 15) {
                                      onUpdateMaintenanceWindow(location.id, {
                                        ...location.maintenanceWindow,
                                        durationMinutes: v,
                                      });
                                    }
                                  }}
                                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs"
                                />
                              </div>
                            </div>
                            <div className="space-y-1.5 pt-1 text-[11px]">
                              <label className="flex items-center gap-2 font-medium text-slate-700">
                                <input
                                  type="checkbox"
                                  checked={location.maintenanceWindow.requirePreflightPass}
                                  onChange={(e) =>
                                    onUpdateMaintenanceWindow(location.id, {
                                      ...location.maintenanceWindow,
                                      requirePreflightPass: e.target.checked,
                                    })
                                  }
                                />
                                Require Pre-Flight Pass
                              </label>
                              <label className="flex items-center gap-2 font-medium text-slate-700">
                                <input
                                  type="checkbox"
                                  checked={location.maintenanceWindow.autoRollbackOnSafeStop}
                                  onChange={(e) =>
                                    onUpdateMaintenanceWindow(location.id, {
                                      ...location.maintenanceWindow,
                                      autoRollbackOnSafeStop: e.target.checked,
                                    })
                                  }
                                />
                                Auto-Rollback on safe_stop()
                              </label>
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5 pt-1">
                              {WEEKDAYS.map((day) => {
                                const active = location.maintenanceWindow.weekdays.includes(day);
                                return (
                                  <button
                                    key={day}
                                    type="button"
                                    onClick={() => {
                                      const nextDays = active
                                        ? location.maintenanceWindow.weekdays.filter(
                                            (d) => d !== day,
                                          )
                                        : [...location.maintenanceWindow.weekdays, day];
                                      if (nextDays.length > 0) {
                                        onUpdateMaintenanceWindow(location.id, {
                                          ...location.maintenanceWindow,
                                          weekdays: nextDays,
                                        });
                                      }
                                    }}
                                    className={`rounded-lg border px-2 py-1 font-mono text-[10px] uppercase transition ${
                                      active
                                        ? "border-blue-500 bg-blue-50 font-semibold text-blue-700"
                                        : "border-slate-200 bg-white text-slate-500"
                                    }`}
                                  >
                                    {day}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        </div>
                      )}

                      {inspector.kind === "sub_parts" && (
                        <div className="space-y-3.5">
                          <div className="flex items-center justify-between">
                            <div>
                              <h3 className="text-sm font-semibold text-slate-950">
                                Sub-Parts ({subParts.length})
                              </h3>
                              <p className="text-[11px] text-slate-500">
                                Fault-isolated local edge computers attached to {mainPart.name}.
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => setInspector(null)}
                              className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
                            >
                              <X className="h-4 w-4" aria-hidden="true" />
                            </button>
                          </div>

                          <form
                            onSubmit={handleAddSubPartSubmit}
                            className="space-y-2 rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5"
                          >
                            <input
                              type="text"
                              required
                              aria-label="Sub-part name"
                              value={subName}
                              onChange={(e) => setSubName(e.target.value)}
                              placeholder="Name (e.g. Force MCU Node)"
                              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs"
                            />
                            <div className="grid grid-cols-3 gap-2">
                              <input
                                type="text"
                                aria-label="Sub-part hostname"
                                value={subHost}
                                onChange={(e) => setSubHost(e.target.value)}
                                placeholder="jetson.local"
                                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[11px]"
                              />
                              <input
                                type="text"
                                aria-label="Sub-part prefix"
                                value={subPrefix}
                                onChange={(e) => setSubPrefix(e.target.value)}
                                placeholder="prefix"
                                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[11px]"
                              />
                              <input
                                type="number"
                                min={1}
                                aria-label="Sub-part tick rate"
                                value={subTickHz}
                                onChange={(e) => setSubTickHz(e.target.value)}
                                placeholder="30 Hz"
                                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[11px]"
                              />
                            </div>
                            <button
                              type="submit"
                              className="w-full rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                            >
                              + Add Sub-Part
                            </button>
                          </form>

                          <div className="space-y-1.5">
                            {subParts.map((part) => (
                              <div
                                key={part.id}
                                className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                              >
                                <div className="min-w-0">
                                  <p className="truncate font-semibold text-slate-900">
                                    {part.name}
                                  </p>
                                  <p className="truncate font-mono text-[10px] text-slate-500">
                                    {part.host} · {part.tickRateHz} Hz
                                  </p>
                                </div>
                                <button
                                  type="button"
                                  aria-label={`Remove sub-part ${part.name}`}
                                  onClick={() => onRemovePart(part.id)}
                                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2 py-1 text-[10.5px] font-semibold text-rose-700 hover:bg-rose-100"
                                >
                                  <Trash2 className="h-3 w-3" aria-hidden="true" />
                                  Remove
                                </button>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {inspector.kind === "remote_parts" && (
                        <div className="space-y-3.5">
                          <div className="flex items-center justify-between">
                            <div>
                              <h3 className="text-sm font-semibold text-slate-950">
                                Remote Parts ({remoteParts.length})
                              </h3>
                              <p className="text-[11px] text-slate-500">
                                Cross-machine shared peripherals with explicit access bounds.
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => setInspector(null)}
                              className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
                            >
                              <X className="h-4 w-4" aria-hidden="true" />
                            </button>
                          </div>

                          <form
                            onSubmit={handleAddRemotePartSubmit}
                            className="space-y-2 rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5"
                          >
                            <input
                              type="text"
                              required
                              aria-label="Remote part name"
                              value={remName}
                              onChange={(e) => setRemName(e.target.value)}
                              placeholder="Name (e.g. Cell Conveyor PLC)"
                              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs"
                            />
                            <div className="grid grid-cols-3 gap-2">
                              <input
                                type="text"
                                aria-label="Remote machine reference"
                                value={remMachineRef}
                                onChange={(e) => setRemMachineRef(e.target.value)}
                                placeholder="team/machine"
                                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[11px]"
                              />
                              <input
                                type="text"
                                aria-label="Remote part prefix"
                                value={remPrefix}
                                onChange={(e) => setRemPrefix(e.target.value)}
                                placeholder="prefix"
                                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[11px]"
                              />
                              <select
                                aria-label="Remote part access mode"
                                value={remAccess}
                                onChange={(e) =>
                                  setRemAccess(e.target.value as "read_only" | "read_write")
                                }
                                className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 font-mono text-[11px]"
                              >
                                <option value="read_only">read_only</option>
                                <option value="read_write">read_write</option>
                              </select>
                            </div>
                            <button
                              type="submit"
                              className="w-full rounded-xl bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
                            >
                              + Link Remote Part
                            </button>
                          </form>

                          <div className="space-y-1.5">
                            {remoteParts.map((part) => (
                              <div
                                key={part.id}
                                className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                              >
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5">
                                    <span className="rounded bg-indigo-50 px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-indigo-700">
                                      {part.accessMode}
                                    </span>
                                    <p className="truncate font-semibold text-slate-900">
                                      {part.name}
                                    </p>
                                  </div>
                                  <p className="mt-0.5 truncate font-mono text-[10px] text-slate-500">
                                    {part.remoteMachineRef ?? part.host}
                                  </p>
                                </div>
                                <button
                                  type="button"
                                  aria-label={`Remove remote part ${part.name}`}
                                  onClick={() => onRemovePart(part.id)}
                                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2 py-1 text-[10.5px] font-semibold text-rose-700 hover:bg-rose-100"
                                >
                                  <Trash2 className="h-3 w-3" aria-hidden="true" />
                                  Unlink
                                </button>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </aside>
              )}
            </div>
          </div>
        )}

        {/* CENTER MODE 3: DIRECT CODE AUTHORING (REPOSITORY TREE + EDITOR) */}
        {activeMode === "code" && (
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-white">
            {/* Code Bar with Clear File Path & Purpose */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 bg-slate-50/70 px-5 py-2.5">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <Sliders className="h-3.5 w-3.5 shrink-0 text-blue-600" aria-hidden="true" />
                  <span className="truncate font-mono text-xs font-semibold text-slate-900">
                    {codeFileMeta[codeTab].path}
                  </span>
                  <span className="rounded-md bg-blue-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-blue-700">
                    {codeFileMeta[codeTab].badge}
                  </span>
                </div>
                <p className="mt-0.5 truncate text-[11px] text-slate-500">
                  {codeFileMeta[codeTab].description}
                </p>
              </div>

              {codeTab !== "diff" && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      copySnippet(
                        codeTab,
                        codeTab === "robot_v2"
                          ? robotYaml
                          : codeTab === "graph_yaml"
                            ? graphYaml
                            : codeTab === "environment_yaml"
                              ? environmentYaml
                              : codeTab === "machine_v3_yaml"
                                ? compiledYamlV3
                                : codeTab === "machine_v3_json"
                                  ? compiledJsonV3
                                  : pythonSdkCode,
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                  >
                    {copiedKey === codeTab ? (
                      <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    {copiedKey === codeTab ? "Copied" : "Copy"}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const ext =
                        codeTab === "machine_v3_json"
                          ? "json"
                          : codeTab === "python_sdk"
                            ? "py"
                            : "yaml";
                      const content =
                        codeTab === "robot_v2"
                          ? robotYaml
                          : codeTab === "graph_yaml"
                            ? graphYaml
                            : codeTab === "environment_yaml"
                              ? environmentYaml
                              : codeTab === "machine_v3_yaml"
                                ? compiledYamlV3
                                : codeTab === "machine_v3_json"
                                  ? compiledJsonV3
                                  : pythonSdkCode;
                      downloadFile(
                        codeTab === "environment_yaml"
                          ? `${machine.slug}.environment.yaml`
                          : `${machine.slug}.${ext}`,
                        content,
                        "text/plain;charset=utf-8",
                      );
                    }}
                    className="inline-flex items-center gap-1 rounded-lg bg-slate-950 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-600"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    Export
                  </button>
                </div>
              )}
            </div>

            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
              {codeTab === "robot_v2" && (
                <div className="flex min-h-0 flex-1 flex-col p-4">
                  <YamlCodeEditor value={robotYaml} onChange={onYamlChange} />
                </div>
              )}

              {codeTab === "diff" && (
                <DiffPanel savedYaml={savedRobotYaml} workingYaml={robotYaml} />
              )}

              {(codeTab === "graph_yaml" ||
                codeTab === "environment_yaml" ||
                codeTab === "machine_v3_yaml" ||
                codeTab === "machine_v3_json" ||
                codeTab === "python_sdk") && (
                <pre
                  aria-label="Machine configuration code preview"
                  className="min-h-0 flex-1 overflow-auto bg-[#0d1117] p-5 font-mono text-xs leading-6 text-emerald-200"
                >
                  {codeTab === "graph_yaml"
                    ? graphYaml
                    : codeTab === "environment_yaml"
                      ? environmentYaml
                      : codeTab === "machine_v3_yaml"
                        ? compiledYamlV3
                        : codeTab === "machine_v3_json"
                          ? compiledJsonV3
                          : pythonSdkCode}
                </pre>
              )}
            </div>
          </div>
        )}
      </div>

      {/* =========================================================================
          RIGHT-SIDE VERTICAL ICON RAIL (64px) — Clean Mode Switcher
          ========================================================================= */}
      <nav
        aria-label="Configuration mode rail"
        className="flex w-[64px] shrink-0 flex-col items-center justify-between border-l border-slate-200/80 bg-white py-3.5"
      >
        <div className="flex flex-col items-center gap-2">
          {(
            [
              {
                id: "connection" as const,
                label: "Connect",
                ariaLabel: "Connection mode",
                title: "Connection Flowchart & Settings",
                icon: Plug,
              },
              {
                id: "builder" as const,
                label: "Builder",
                ariaLabel: "Robot Builder mode",
                title: "Robot Builder · Component Tree & Flowchart",
                icon: Network,
              },
              {
                id: "code" as const,
                label: "Code",
                ariaLabel: "Code mode",
                title: "Code Editor · Repository Tree",
                icon: Code2,
              },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = activeMode === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-label={item.ariaLabel}
                aria-pressed={active}
                title={item.title}
                onClick={() => setActiveMode(item.id)}
                className={`group relative flex w-12 flex-col items-center gap-1 rounded-xl py-2 transition ${
                  active
                    ? "bg-blue-50 text-blue-700 shadow-2xs ring-1 ring-blue-200"
                    : "text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                }`}
              >
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute top-2 bottom-2 -right-[6px] w-1 rounded-l-full bg-blue-600"
                  />
                )}
                <Icon className="h-4.5 w-4.5" aria-hidden="true" />
                <span className="text-[9.5px] font-semibold tracking-tight">{item.label}</span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          aria-label="Quick open Component Registry"
          title="Add Component from HIYELX Registry"
          onClick={() => {
            setActiveMode("builder");
            setCatalogDefaultFolderId(null);
            setCatalogOpen(true);
          }}
          className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-950 text-white shadow-2xs transition hover:bg-blue-600"
        >
          <Plus className="h-4.5 w-4.5" aria-hidden="true" />
        </button>
      </nav>

      {/* Modern Component Catalog, Robot Templates & Publisher Profile Modal */}
      <ComponentCatalogModal
        open={catalogOpen}
        initialTab={catalogInitialTab}
        existingComponentIds={components.map((c) => c.id)}
        folders={folders}
        defaultFolderId={catalogDefaultFolderId}
        favoriteTemplateIds={favoriteTemplateIds}
        {...(onToggleFavoriteTemplate ? { onToggleFavoriteTemplate } : {})}
        onApplyRobotTemplate={(template) => {
          onApplyRobotTemplate?.(template);
          setActiveMode("builder");
          setInspector(null);
          setStatusBanner(
            `Applied template "${template.name}" (${template.id}) — Simulation runs as ${template.simDisplayName}.`,
          );
        }}
        onClose={() => setCatalogOpen(false)}
        onAddComponent={(payload) => {
          onAddComponentFromModal(payload);
          setActiveMode("builder");
          setInspector({ kind: "component", componentId: payload.customId });
          setComponentDrawerTab("json");
          setStatusBanner(
            `Installed "${payload.customId}" (${payload.spec.model}) — JSON config synced to robot.yaml.`,
          );
        }}
      />
    </section>
  );
}
