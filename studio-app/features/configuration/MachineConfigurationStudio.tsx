import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  BadgeCheck,
  BellRing,
  Blocks,
  BookOpen,
  Box,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Code2,
  Copy,
  Cpu,
  Eye,
  EyeOff,
  Folder,
  FolderOpen,
  FolderPlus,
  GripVertical,
  Info,
  LayoutGrid,
  Link2,
  Network,
  Plug,
  Plus,
  Redo2,
  RotateCcw,
  Scale,
  Server,
  ShieldCheck,
  Tag,
  Trash2,
  Undo2,
  UserCheck,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import type { LibraryDesignDetail, StudioApiClient } from "@hiyelx/api-client";
import {
  type BackendMode,
  type ComponentFrame,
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
  findComponentProfile,
  generateMachinePythonSdkCode,
  getPartJobs,
  getPartServices,
  getPartTriggers,
  type AssistedSetupRecipe,
  type BuilderFolder,
  type LocationNode,
  type MachineComputeTarget,
  type MachineFleetRecord,
  type MachinePart,
  type MaintenanceWindow,
  type PartJobBlock,
  type PartServiceBlock,
  type PartTriggerBlock,
  type RobotTemplateSpec,
  type Workspace,
} from "@hiyelx/workspace-engine";
import {
  findEnvironmentTemplate,
  getSceneZones,
  serializeEnvironmentYaml,
  type SharedSimulationScene,
} from "../simulation/sceneTypes.ts";
import {
  buildStudioHostCliCommand,
  resolveEffectiveHostState,
  type HostConnectionHealth,
} from "../shell/hostHealth.ts";
import type { ProjectFolderSyncState } from "../shell/projectFolderSync.ts";
import { AutomationInspectorPanel } from "./AutomationInspectorPanel.tsx";
import {
  CodeEditorStage,
  CodeSidebar,
  type CodeFileId,
} from "./CodeWorkspacePanel.tsx";
import {
  buildProjectApplyBundleScript,
  type WorkspaceCustomFileKind,
  type WorkspaceCustomFileMap,
} from "./projectWorkspaceFiles.ts";
import { ComponentCatalogModal, type AddComponentModalPayload, type CatalogModalTab } from "./ComponentCatalogModal.tsx";
import { ComponentConnectionsPanel } from "./ComponentConnectionsPanel.tsx";
import { ComponentFramePanel } from "./ComponentFramePanel.tsx";
import { ComponentParametersPanel } from "./ComponentParametersPanel.tsx";
import {
  ConnectionNodeInspector,
  type WorkspaceRemoteMachineOption,
} from "./ConnectionNodeInspector.tsx";
import {
  ConnectionTopologyCanvas,
  type ConnectionNodeSelection,
} from "./ConnectionTopologyCanvas.tsx";
import {
  resolveHiyelxSimEngine,
  type ForgeKernelStatus,
} from "./simulationEngines.ts";
import {
  resolveFlagshipRobotLabel,
  WorkingEnvironmentPanel,
} from "./WorkingEnvironmentPanel.tsx";

export type MachineConfigMode = "connection" | "builder" | "code";

type ComponentDrawerTab = "json" | "docs";
type BuilderInspectorPanel =
  | { readonly kind: "component"; readonly componentId: string }
  | { readonly kind: "environment" }
  | { readonly kind: "services" }
  | { readonly kind: "triggers" }
  | { readonly kind: "jobs" };

interface FlowchartPositionedNode {
  readonly id: string;
  readonly model: string;
  readonly category: string;
  readonly dependsOn: readonly string[];
  readonly bindTo?: {
    readonly joint?: string | null;
    readonly mount?: string | null;
  };
  readonly frame?: ComponentFrame | null;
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
        ...(comp.bind_to ? { bindTo: comp.bind_to } : {}),
        ...(comp.frame ? { frame: comp.frame } : {}),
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
  initialMode = "builder",
  initialBuilderPanel = null,
  onClearInitialBuilderPanel,
  workspace,
  locationBreadcrumb,
  machine,
  workspaceRemoteMachines = [],
  projectName,
  robotConfig,
  robotYaml,
  savedRobotYaml,
  graphYaml,
  compiledYamlV3,
  compiledJsonV3,
  posesYaml = 'schema_version: "1"\nkind: hiyelx.saved_poses\nposes: []\n',
  onApplyPosesYaml,
  projectSync = null,
  workspaceFiles = {},
  onReadProjectFile,
  onWriteProjectFile,
  onCreateWorkspaceFile,
  onSaveWorkspaceFile,
  onDeleteWorkspaceFile,
  onSaveRobotYaml,
  onSyncAllToIde,
  environmentScene,
  onChangeEnvironmentScene,
  favoriteTemplateIds = [],
  customDesigns = [],
  onRegisterDesign,
  onToggleFavoriteTemplate,
  onApplyRobotTemplate,
  diagnostics,
  graph,
  dagValidation,
  connectedOrigin,
  lastLaunchUrl = null,
  hostHealth = null,
  connectionError,
  onPingHost,
  onReconnectHost,
  apiClient = null,
  localApiKeyHint = null,
  forgeKernelStatus = null,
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
  onUpdateComponentFrame,
  onToggleComponentDependency,
  onRemoveComponent,
  onConnectEdge,
  onRemoveEdge,
  onAddFolder,
  onDeleteFolder,
  onAssignComponentFolder,
  onAddService,
  onUpdateService,
  onToggleService,
  onRemoveService,
  onAddTrigger,
  onUpdateTrigger,
  onToggleTrigger,
  onRemoveTrigger,
  onAddJob,
  onUpdateJob,
  onToggleJob,
  onRemoveJob,
  onAddPart,
  onUpdatePart,
  onRemovePart,
  onChangeComputeTarget,
  onOpenWorkspaceSettings,
  onOpenMotion,
  onOpenConnect,
}: {
  readonly initialMode?: MachineConfigMode;
  readonly initialBuilderPanel?:
    | "connection"
    | "environment"
    | "designs"
    | "components"
    | { readonly kind: "component"; readonly componentId: string }
    | null;
  readonly onClearInitialBuilderPanel?: () => void;
  readonly workspace: Workspace;
  readonly location: LocationNode | null;
  readonly locationBreadcrumb: string;
  readonly machine: MachineFleetRecord;
  readonly workspaceRemoteMachines?: readonly WorkspaceRemoteMachineOption[];
  readonly projectName: string;
  readonly robotConfig: RobotConfig | null;
  readonly robotYaml: string;
  readonly savedRobotYaml: string;
  readonly graphYaml: string;
  readonly compiledYamlV3: string;
  readonly compiledJsonV3: string;
  readonly posesYaml?: string;
  readonly onApplyPosesYaml?: (
    yamlText: string,
  ) => { readonly ok: boolean; readonly error?: string };
  readonly projectSync?: ProjectFolderSyncState | null;
  readonly workspaceFiles?: WorkspaceCustomFileMap;
  readonly onReadProjectFile?: (
    filename: string,
  ) => Promise<{
    readonly ok: boolean;
    readonly content?: string;
    readonly sha256?: string | null;
    readonly error?: string;
  }>;
  readonly onWriteProjectFile?: (
    filename: string,
    content: string,
    overwrite?: boolean,
  ) => Promise<{ readonly ok: boolean; readonly conflict?: boolean; readonly error?: string }>;
  readonly onCreateWorkspaceFile?: (
    kind: WorkspaceCustomFileKind,
    rawName: string,
  ) =>
    | Promise<{ readonly ok: boolean; readonly path?: string; readonly error?: string }>
    | { readonly ok: boolean; readonly path?: string; readonly error?: string };
  readonly onSaveWorkspaceFile?: (
    relPath: string,
    content: string,
  ) =>
    | Promise<{ readonly ok: boolean; readonly syncedToIde?: boolean; readonly error?: string }>
    | { readonly ok: boolean; readonly syncedToIde?: boolean; readonly error?: string };
  readonly onDeleteWorkspaceFile?: (relPath: string) => void;
  readonly onSaveRobotYaml?: () =>
    | Promise<{ readonly ok: boolean; readonly message?: string } | void>
    | { readonly ok: boolean; readonly message?: string }
    | void;
  readonly onSyncAllToIde?: () => Promise<{
    readonly ok: boolean;
    readonly syncedCount: number;
    readonly message: string;
  }>;
  readonly environmentScene: SharedSimulationScene;
  readonly onChangeEnvironmentScene: (next: SharedSimulationScene) => void;
  readonly favoriteTemplateIds?: readonly string[];
  readonly customDesigns?: readonly LibraryDesignDetail[];
  readonly onRegisterDesign?: (design: LibraryDesignDetail) => void;
  readonly onToggleFavoriteTemplate?: (templateId: string) => void;
  readonly onApplyRobotTemplate?: (template: RobotTemplateSpec) => void;
  readonly diagnostics: readonly ConfigValidationDiagnostic[];
  readonly graph: RobotGraphDocument;
  readonly dagValidation: ReturnType<typeof validateDependencyDag>;
  readonly connectedOrigin: string | null;
  readonly lastLaunchUrl?: string | null;
  readonly hostHealth?: HostConnectionHealth | null;
  readonly connectionError: string | null;
  readonly onPingHost?: () => Promise<{
    readonly ok: boolean;
    readonly latencyMs?: number;
    readonly hostVersion?: string;
    readonly error?: string;
  }>;
  readonly onReconnectHost?: () => void;
  readonly apiClient?: StudioApiClient | null;
  readonly localApiKeyHint?: string | null;
  readonly forgeKernelStatus?: ForgeKernelStatus | null;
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
  readonly onUpdateComponentFrame?: (
    componentId: string,
    nextFrame: ComponentFrame,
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
  readonly onUpdateService?: (
    serviceId: string,
    patch: Partial<Omit<PartServiceBlock, "id">>,
  ) => void;
  readonly onToggleService: (serviceId: string) => void;
  readonly onRemoveService: (serviceId: string) => void;
  readonly onAddTrigger: (trigger: PartTriggerBlock) => void;
  readonly onUpdateTrigger?: (
    triggerId: string,
    patch: Partial<Omit<PartTriggerBlock, "id">>,
  ) => void;
  readonly onToggleTrigger: (triggerId: string) => void;
  readonly onRemoveTrigger: (triggerId: string) => void;
  readonly onAddJob: (job: PartJobBlock) => void;
  readonly onUpdateJob?: (
    jobId: string,
    patch: Partial<Omit<PartJobBlock, "id">>,
  ) => void;
  readonly onToggleJob: (jobId: string) => void;
  readonly onRemoveJob: (jobId: string) => void;
  readonly onApplyAssistedRecipe?: (recipe: AssistedSetupRecipe) => void;
  readonly onUpdateMaintenanceWindow?: (locationId: string, next: MaintenanceWindow) => void;
  readonly onAddPart: (part: MachinePart) => void;
  readonly onUpdatePart: (
    partId: string,
    patch: Partial<
      Pick<
        MachinePart,
        | "name"
        | "host"
        | "status"
        | "tickRateHz"
        | "heartbeatTimeoutMs"
        | "prefix"
        | "remoteMachineRef"
        | "accessMode"
      >
    >,
  ) => void;
  readonly onRemovePart: (partId: string) => void;
  readonly onChangeComputeTarget?: (target: MachineComputeTarget) => void;
  readonly onOpenWorkspaceSettings?: () => void;
  readonly onOpenMotion?: () => void;
  readonly onOpenConnect?: () => void;
}) {
  void localApiKeyHint;
  void onOpenMotion;
  const [activeMode, setActiveMode] = useState<MachineConfigMode>(
    initialBuilderPanel === "connection"
      ? "connection"
      : initialBuilderPanel === "environment" || initialBuilderPanel === "designs"
        ? "builder"
        : initialMode,
  );
  const [catalogOpen, setCatalogOpen] = useState(initialBuilderPanel === "designs");
  const [catalogInitialTab, setCatalogInitialTab] = useState<CatalogModalTab>(
    initialBuilderPanel === "components" ? "components" : "designs",
  );
  const [catalogInitialDesignsSubMode, setCatalogInitialDesignsSubMode] = useState<
    "platforms" | "urdf_bind"
  >("platforms");
  const [catalogDefaultFolderId, setCatalogDefaultFolderId] = useState<string | null>(null);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [activeIdeFilePath, setActiveIdeFilePath] = useState<string | null>(null);
  const [codeDirtyFlags, setCodeDirtyFlags] = useState({
    envDirty: false,
    posesDirty: false,
    customDirty: false,
  });

  const prevInitialModeRef = useRef<MachineConfigMode>(initialMode);
  useEffect(() => {
    if (prevInitialModeRef.current !== initialMode) {
      prevInitialModeRef.current = initialMode;
      setActiveMode(initialMode);
    }
  }, [initialMode]);

  useEffect(() => {
    if (initialBuilderPanel === "connection") {
      setActiveMode("connection");
      onClearInitialBuilderPanel?.();
    } else if (initialBuilderPanel === "environment") {
      setActiveMode("builder");
      setInspector({ kind: "environment" });
      onClearInitialBuilderPanel?.();
    } else if (initialBuilderPanel === "designs") {
      setActiveMode("builder");
      setCatalogDefaultFolderId(null);
      setCatalogInitialTab("designs");
      setCatalogOpen(true);
      onClearInitialBuilderPanel?.();
    } else if (initialBuilderPanel === "components") {
      setActiveMode("builder");
      setCatalogDefaultFolderId(null);
      setCatalogInitialTab("components");
      setCatalogOpen(true);
      onClearInitialBuilderPanel?.();
    } else if (
      initialBuilderPanel &&
      typeof initialBuilderPanel === "object" &&
      initialBuilderPanel.kind === "component"
    ) {
      setActiveMode("builder");
      setInspector({ kind: "component", componentId: initialBuilderPanel.componentId });
      setComponentDrawerTab("json");
      onClearInitialBuilderPanel?.();
    }
  }, [initialBuilderPanel, onClearInitialBuilderPanel]);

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

  // Builder mode state
  const [inspector, setInspector] = useState<BuilderInspectorPanel | null>(() =>
    initialBuilderPanel === "environment" ? { kind: "environment" } : null,
  );
  const [componentDrawerTab, setComponentDrawerTab] = useState<ComponentDrawerTab>("json");
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [confirmDeleteFolderId, setConfirmDeleteFolderId] = useState<string | null>(null);
  const [draggingTreeCompId, setDraggingTreeCompId] = useState<string | null>(null);
  const [dropTargetFolderId, setDropTargetFolderId] = useState<string | "root" | null>(null);
  const [machineRootExpanded, setMachineRootExpanded] = useState(true);
  const [componentsBranchExpanded, setComponentsBranchExpanded] = useState(true);
  const [collapsedFolders, setCollapsedFolders] = useState<Readonly<Record<string, boolean>>>({});
  const [automationExpanded, setAutomationExpanded] = useState(false);

  // Direct Flowchart Port-to-Port Linking, Zoom, Dragging & Edge Selection
  const [linkingSourceId, setLinkingSourceId] = useState<string | null>(null);
  const [linkingKind, setLinkingKind] = useState<StudioEdgeKind>("dependency");
  const [linkingTopic, setLinkingTopic] = useState("");
  const [linkingPointer, setLinkingPointer] = useState<{ x: number; y: number } | null>(null);
  const [showActiveLinks, setShowActiveLinks] = useState(true);
  const [canvasZoom, setCanvasZoom] = useState(1);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [hoveredEdgeId, setHoveredEdgeId] = useState<string | null>(null);
  const [customNodePositions, setCustomNodePositions] = useState<
    Readonly<Record<string, { readonly x: number; readonly y: number }>>
  >({});
  const [draggingNode, setDraggingNode] = useState<{
    readonly id: string;
    readonly startClientX: number;
    readonly startClientY: number;
    readonly origX: number;
    readonly origY: number;
    readonly moved: boolean;
  } | null>(null);
  const flowchartStageRef = useRef<HTMLDivElement | null>(null);
  const suppressNextNodeClickRef = useRef(false);

  // Reset per-machine custom node positions & selection when switching machines
  useEffect(() => {
    setCustomNodePositions({});
    setSelectedEdgeId(null);
    setHoveredEdgeId(null);
    setLinkingSourceId(null);
    setLinkingPointer(null);
  }, [machine.id]);

  // Component JSON code block editor state
  const [jsonDraft, setJsonDraft] = useState("{}");
  const [jsonDirty, setJsonDirty] = useState(false);

  // Code mode active file state
  const [codeTab, setCodeTab] = useState<CodeFileId>("robot_v2");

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
    if (linkingSourceId && !components.some((c) => c.id === linkingSourceId)) {
      setLinkingSourceId(null);
      setLinkingPointer(null);
    }
  }, [components, linkingSourceId]);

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
  const effectiveFlowchartNodes = useMemo(
    () =>
      flowchartLayout.nodes.map((node) => {
        const custom = customNodePositions[node.id];
        return custom ? { ...node, x: custom.x, y: custom.y } : node;
      }),
    [customNodePositions, flowchartLayout.nodes],
  );
  const flowchartDimensions = useMemo(() => {
    let maxRight = flowchartLayout.width;
    let maxBottom = flowchartLayout.height;
    for (const node of effectiveFlowchartNodes) {
      maxRight = Math.max(maxRight, node.x + NODE_WIDTH + CANVAS_PAD_X);
      maxBottom = Math.max(maxBottom, node.y + NODE_HEIGHT + CANVAS_PAD_Y);
    }
    return { width: maxRight, height: maxBottom };
  }, [effectiveFlowchartNodes, flowchartLayout.height, flowchartLayout.width]);

  const nodePositionById = useMemo(
    () => new Map(effectiveFlowchartNodes.map((n) => [n.id, n])),
    [effectiveFlowchartNodes],
  );

  // Smooth node dragging with 16px grid snap on release
  useEffect(() => {
    if (!draggingNode) return;
    function handlePointerMove(event: PointerEvent) {
      setDraggingNode((current) => {
        if (!current) return null;
        const dx = (event.clientX - current.startClientX) / canvasZoom;
        const dy = (event.clientY - current.startClientY) / canvasZoom;
        const moved = current.moved || Math.hypot(dx, dy) > 4;
        if (moved) {
          const nextX = Math.max(16, Math.round(current.origX + dx));
          const nextY = Math.max(16, Math.round(current.origY + dy));
          setCustomNodePositions((prev) => ({
            ...prev,
            [current.id]: { x: nextX, y: nextY },
          }));
        }
        return moved === current.moved ? current : { ...current, moved };
      });
    }
    function handlePointerUp() {
      setDraggingNode((current) => {
        if (current?.moved) {
          suppressNextNodeClickRef.current = true;
          setCustomNodePositions((prev) => {
            const pos = prev[current.id];
            if (!pos) return prev;
            return {
              ...prev,
              [current.id]: {
                x: Math.max(16, Math.round(pos.x / 16) * 16),
                y: Math.max(16, Math.round(pos.y / 16) * 16),
              },
            };
          });
        }
        return null;
      });
    }
    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);
    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
    };
  }, [canvasZoom, draggingNode]);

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
    if (selectedEdgeId === edge.id) setSelectedEdgeId(null);
    if (hoveredEdgeId === edge.id) setHoveredEdgeId(null);
    setStatusBanner(`Removed link ${edge.source} → ${edge.target}.`);
  }

  // Allow deleting a selected flowchart edge via Delete / Backspace
  useEffect(() => {
    if (activeMode !== "builder" || !selectedEdgeId) return;
    function handleEdgeKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      const isEditingText =
        target !== null &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);
      if (isEditingText) return;
      if (event.key === "Escape") {
        setSelectedEdgeId(null);
        return;
      }
      if (event.key === "Backspace" || event.key === "Delete") {
        const match = renderedEdges.find((e) => e.id === selectedEdgeId);
        if (match) {
          event.preventDefault();
          handleRemoveRenderedEdge(match);
        }
      }
    }
    window.addEventListener("keydown", handleEdgeKeyDown);
    return () => window.removeEventListener("keydown", handleEdgeKeyDown);
  }, [activeMode, renderedEdges, selectedEdgeId]);

  const selectedConnectionPart =
    selectedConnectionNode === "main"
      ? mainPart
      : machine.parts.find((p) => p.id === selectedConnectionNode) ?? null;

  const workspacePhysicsEngine: PhysicsEngine =
    workspace.defaultPhysicsEngine === "mujoco" ? "mujoco" : "kinematic";
  const hostState = resolveEffectiveHostState(connectedOrigin, hostHealth);
  const cliStartCommand = buildStudioHostCliCommand();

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
        {/* 3-Tab Primary Switcher (Topology · Builder · Code) */}
        <div className="border-b border-[#eceef1] px-3.5 py-3">
          <div
            role="tablist"
            aria-label="Machine configuration mode switcher"
            className="grid grid-cols-3 gap-1 rounded-xl border border-[#e2e5e9] bg-[#f4f5f6] p-0.5"
          >
            {(
              [
                { id: "connection" as const, label: "Topology", icon: Server },
                { id: "builder" as const, label: "Builder", icon: Network },
                { id: "code" as const, label: "Code", icon: Code2 },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const active = activeMode === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveMode(tab.id)}
                  className={`inline-flex items-center justify-center gap-1 rounded-lg py-1.5 text-[11.5px] font-semibold transition ${
                    active
                      ? "bg-white text-[#111317] shadow-2xs"
                      : "text-slate-500 hover:text-[#111317]"
                  }`}
                >
                  <Icon
                    className={`h-3.5 w-3.5 shrink-0 ${active ? "text-[#111317]" : "text-slate-400"}`}
                    aria-hidden="true"
                  />
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* LEFT SIDEBAR BODY — MODE 1: HARDWARE & LOCAL HOST TOPOLOGY INSPECTOR */}
        {activeMode === "connection" && (
          <ConnectionNodeInspector
            machineSlug={machine.slug}
            computeTarget="local-runtime"
            workspacePhysicsEngine={workspacePhysicsEngine}
            mainPartId={mainPart.id}
            mainTickRateHz={mainPart.tickRateHz}
            selectedNode={selectedConnectionNode}
            selectedPart={selectedConnectionPart}
            locationBreadcrumb={locationBreadcrumb}
            workspaceRemoteMachines={workspaceRemoteMachines}
            robotConfig={robotConfig}
            connectedOrigin={connectedOrigin}
            lastLaunchUrl={lastLaunchUrl}
            hostHealth={hostHealth}
            connectionError={connectionError}
            apiClient={apiClient}
            forgeKernelStatus={forgeKernelStatus}
            cliStartCommand={cliStartCommand}
            {...(onPingHost ? { onPingHost } : {})}
            {...(onReconnectHost ? { onReconnectHost } : {})}
            onConnectLaunchUrl={onConnectLaunchUrl}
            onDisconnectLiveHost={onDisconnectLiveHost}
            {...(onChangeComputeTarget ? { onChangeComputeTarget } : {})}
            {...(onOpenWorkspaceSettings ? { onOpenWorkspaceSettings } : {})}
            onUpdateRobotMetadata={onUpdateRobotMetadata}
            onAddPart={onAddPart}
            onUpdatePart={onUpdatePart}
            onRemovePart={onRemovePart}
            onSelectNode={setSelectedConnectionNode}
            onStatusMessage={setStatusBanner}
          />
        )}

        {/* LEFT SIDEBAR BODY — MODE 2: HIERARCHICAL MACHINE COMPONENT TREE */}
        {activeMode === "builder" && (
          <div
            aria-label="Robot Builder Component Tree"
            className="flex min-h-0 flex-1 flex-col overflow-hidden"
          >
            {/* Primary Action: Open HIYELX Registry (Robot Designs / HAL Components / Import YAML) */}
            <div className="border-b border-[#e2e5e9] p-3">
              <button
                type="button"
                onClick={() => {
                  setCatalogDefaultFolderId(null);
                  setCatalogInitialTab("designs");
                  setCatalogInitialDesignsSubMode("platforms");
                  setCatalogOpen(true);
                }}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#111317] px-3 py-2 text-[11.5px] font-semibold text-white transition hover:bg-slate-800"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Add Registry
              </button>
            </div>

            {/* Machine-Rooted Tree Hierarchy (VS Code-style inline folders & Drag-and-Drop!) */}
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
                      <div
                        onDragOver={(event) => {
                          if (!draggingTreeCompId) return;
                          event.preventDefault();
                          setDropTargetFolderId("root");
                        }}
                        onDragLeave={() => {
                          if (dropTargetFolderId === "root") setDropTargetFolderId(null);
                        }}
                        onDrop={(event) => {
                          event.preventDefault();
                          const compId =
                            event.dataTransfer.getData("text/plain") || draggingTreeCompId;
                          if (compId) {
                            onAssignComponentFolder(compId, null);
                            setStatusBanner(`Moved "${compId}" to Root.`);
                          }
                          setDraggingTreeCompId(null);
                          setDropTargetFolderId(null);
                        }}
                        className={`flex items-center justify-between gap-1 rounded-lg px-1.5 py-1 transition ${
                          dropTargetFolderId === "root"
                            ? "bg-blue-50 ring-2 ring-blue-500"
                            : "hover:bg-slate-100/80"
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => setComponentsBranchExpanded((prev) => !prev)}
                          className="flex min-w-0 flex-1 items-center gap-1 text-left font-mono text-[10px] font-semibold tracking-wider text-slate-500 uppercase hover:text-slate-900"
                        >
                          {componentsBranchExpanded ? (
                            <ChevronDown className="h-3 w-3 shrink-0" aria-hidden="true" />
                          ) : (
                            <ChevronRight className="h-3 w-3 shrink-0" aria-hidden="true" />
                          )}
                          {dropTargetFolderId === "root"
                            ? "Drop to move to Root"
                            : `Components (${components.length})`}
                        </button>
                        <button
                          type="button"
                          aria-label="Create Folder"
                          title="Create Component Folder"
                          onClick={() => {
                            setMachineRootExpanded(true);
                            setComponentsBranchExpanded(true);
                            setCreatingFolder(true);
                          }}
                          className="rounded p-0.5 text-slate-400 transition hover:bg-blue-50 hover:text-blue-600"
                        >
                          <FolderPlus className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>

                      {componentsBranchExpanded && (
                        <div className="mt-1 ml-2 space-y-1 border-l border-slate-200/80 pl-2">
                          {/* VS Code-style Inline New Folder Input inside the Tree */}
                          {creatingFolder && (
                            <form
                              onSubmit={handleCreateFolderSubmit}
                              className="flex items-center gap-1 rounded-lg border border-blue-300 bg-blue-50/60 px-1.5 py-1"
                            >
                              <FolderPlus
                                className="h-3.5 w-3.5 shrink-0 text-amber-500"
                                aria-hidden="true"
                              />
                              <input
                                type="text"
                                aria-label="New folder name"
                                value={newFolderName}
                                onChange={(event) => setNewFolderName(event.target.value)}
                                onKeyDown={(event) => {
                                  if (event.key === "Escape") {
                                    setCreatingFolder(false);
                                    setNewFolderName("");
                                  }
                                }}
                                placeholder="Folder name…"
                                className="min-w-0 flex-1 rounded bg-white px-1.5 py-0.5 text-[11px] text-slate-900 outline-none ring-1 ring-blue-300 focus:ring-blue-500"
                                autoFocus
                              />
                              <button
                                type="submit"
                                className="rounded bg-blue-600 px-1.5 py-0.5 text-[10px] font-semibold text-white hover:bg-blue-700"
                              >
                                Add
                              </button>
                              <button
                                type="button"
                                aria-label="Cancel folder creation"
                                onClick={() => {
                                  setCreatingFolder(false);
                                  setNewFolderName("");
                                }}
                                className="rounded p-0.5 text-slate-400 hover:text-slate-700"
                              >
                                <X className="h-3 w-3" aria-hidden="true" />
                              </button>
                            </form>
                          )}

                          {/* Folders (Drop Targets + Safe Delete Confirmation) */}
                          {folders.map((folder) => {
                            const folderComps = components.filter(
                              (c) => componentFolders[c.id] === folder.id,
                            );
                            const isCollapsed = collapsedFolders[folder.id] ?? false;
                            const isDropOver = dropTargetFolderId === folder.id;
                            const isConfirmingDelete = confirmDeleteFolderId === folder.id;

                            return (
                              <div
                                key={folder.id}
                                onDragOver={(event) => {
                                  if (!draggingTreeCompId) return;
                                  event.preventDefault();
                                  setDropTargetFolderId(folder.id);
                                }}
                                onDragLeave={(event) => {
                                  if (
                                    !event.currentTarget.contains(event.relatedTarget as Node | null)
                                  ) {
                                    setDropTargetFolderId((prev) =>
                                      prev === folder.id ? null : prev,
                                    );
                                  }
                                }}
                                onDrop={(event) => {
                                  event.preventDefault();
                                  const compId =
                                    event.dataTransfer.getData("text/plain") || draggingTreeCompId;
                                  if (compId) {
                                    onAssignComponentFolder(compId, folder.id);
                                    setCollapsedFolders((prev) => ({
                                      ...prev,
                                      [folder.id]: false,
                                    }));
                                    setStatusBanner(`Moved "${compId}" into "${folder.name}".`);
                                  }
                                  setDraggingTreeCompId(null);
                                  setDropTargetFolderId(null);
                                }}
                                className={`rounded-xl transition ${
                                  isDropOver ? "bg-blue-50/80 ring-2 ring-blue-500" : ""
                                }`}
                              >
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
                                      title="Open Custom Robot robot.yaml to add nodes"
                                      onClick={() => {
                                        setCatalogDefaultFolderId(folder.id);
                                        setCatalogInitialTab("yaml");
                                        setCatalogInitialDesignsSubMode("platforms");
                                        setCatalogOpen(true);
                                      }}
                                      className="rounded p-0.5 text-slate-400 hover:bg-blue-50 hover:text-blue-600"
                                    >
                                      <Plus className="h-3 w-3" aria-hidden="true" />
                                    </button>
                                    <button
                                      type="button"
                                      aria-label={`Delete folder ${folder.name}`}
                                      onClick={() =>
                                        setConfirmDeleteFolderId((prev) =>
                                          prev === folder.id ? null : folder.id,
                                        )
                                      }
                                      className="rounded p-0.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                                    >
                                      <Trash2 className="h-3 w-3" aria-hidden="true" />
                                    </button>
                                  </div>
                                </div>

                                {/* Safe Inline Folder Delete Confirmation */}
                                {isConfirmingDelete && (
                                  <div
                                    role="alertdialog"
                                    aria-label={`Confirm delete folder ${folder.name}`}
                                    className="mx-1 my-1 rounded-xl border border-rose-200 bg-rose-50/90 p-2 text-[10.5px]"
                                  >
                                    <p className="font-semibold text-rose-900">
                                      Delete &ldquo;{folder.name}&rdquo;?
                                    </p>
                                    <p className="mt-0.5 text-[10px] text-rose-700/90">
                                      {folderComps.length > 0
                                        ? `${folderComps.length} component${folderComps.length === 1 ? "" : "s"} will move to Root.`
                                        : "This empty folder will be removed."}
                                    </p>
                                    <div className="mt-1.5 flex items-center justify-end gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() => setConfirmDeleteFolderId(null)}
                                        className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-600 hover:bg-slate-50"
                                      >
                                        Cancel
                                      </button>
                                      <button
                                        type="button"
                                        aria-label={`Confirm delete folder ${folder.name}`}
                                        onClick={() => {
                                          onDeleteFolder(folder.id);
                                          setConfirmDeleteFolderId(null);
                                          setStatusBanner(`Deleted folder "${folder.name}".`);
                                        }}
                                        className="rounded-md bg-rose-600 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-rose-700"
                                      >
                                        Delete
                                      </button>
                                    </div>
                                  </div>
                                )}

                                {!isCollapsed && (
                                  <div className="ml-3 space-y-0.5 border-l border-slate-200/80 pl-2 pt-0.5">
                                    {folderComps.length === 0 ? (
                                      <p className="px-1.5 py-1 text-[10px] text-slate-400 italic">
                                        {isDropOver ? "Drop component here" : "Empty folder · drag here"}
                                      </p>
                                    ) : (
                                      folderComps.map((comp) => {
                                        const selected =
                                          inspector?.kind === "component" &&
                                          inspector.componentId === comp.id;
                                        const isBeingDragged = draggingTreeCompId === comp.id;
                                        return (
                                          <div
                                            key={comp.id}
                                            draggable
                                            onDragStart={(event) => {
                                              event.dataTransfer.setData("text/plain", comp.id);
                                              event.dataTransfer.effectAllowed = "move";
                                              setDraggingTreeCompId(comp.id);
                                            }}
                                            onDragEnd={() => {
                                              setDraggingTreeCompId(null);
                                              setDropTargetFolderId(null);
                                            }}
                                            className={`group flex cursor-grab items-center justify-between gap-1 rounded-lg px-2 py-1.5 transition active:cursor-grabbing ${
                                              isBeingDragged
                                                ? "opacity-40"
                                                : selected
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
                                              <GripVertical
                                                className="h-3 w-3 shrink-0 text-slate-300 opacity-0 transition group-hover:opacity-100"
                                                aria-hidden="true"
                                              />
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

                          {/* Uncategorized Root Components (Draggable into any Folder!) */}
                          {rootComponents.map((comp) => {
                            const selected =
                              inspector?.kind === "component" && inspector.componentId === comp.id;
                            const isBeingDragged = draggingTreeCompId === comp.id;
                            return (
                              <div
                                key={comp.id}
                                draggable
                                onDragStart={(event) => {
                                  event.dataTransfer.setData("text/plain", comp.id);
                                  event.dataTransfer.effectAllowed = "move";
                                  setDraggingTreeCompId(comp.id);
                                }}
                                onDragEnd={() => {
                                  setDraggingTreeCompId(null);
                                  setDropTargetFolderId(null);
                                }}
                                className={`group flex cursor-grab items-center justify-between gap-1 rounded-lg px-2 py-1.5 transition active:cursor-grabbing ${
                                  isBeingDragged
                                    ? "opacity-40"
                                    : selected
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
                                  <GripVertical
                                    className="h-3 w-3 shrink-0 text-slate-300 opacity-0 transition group-hover:opacity-100"
                                    aria-hidden="true"
                                  />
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
                              No components yet. Click + Add Registry.
                            </p>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Branch 2: Working Environment v2 (Zones, Workpieces, Obstacles, Conveyors) */}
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
                          {getSceneZones(environmentScene).length}z ·{" "}
                          {environmentScene.workpieces.length}p ·{" "}
                          {environmentScene.obstacles.length}o
                        </span>
                      </button>
                    </div>

                    {/* Branch 3: Automation (Collapsed by Default — Services, Triggers, Jobs) */}
                    <div>
                      <button
                        type="button"
                        aria-expanded={automationExpanded}
                        onClick={() => setAutomationExpanded((prev) => !prev)}
                        className="flex w-full items-center justify-between rounded-lg px-1.5 py-1 text-left font-mono text-[10px] font-semibold tracking-wider text-slate-500 uppercase hover:bg-slate-100 hover:text-slate-900"
                      >
                        <span className="inline-flex items-center gap-1">
                          {automationExpanded ? (
                            <ChevronDown className="h-3 w-3" aria-hidden="true" />
                          ) : (
                            <ChevronRight className="h-3 w-3" aria-hidden="true" />
                          )}
                          Automation
                        </span>
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[9.5px] text-slate-500">
                          {services.length + triggers.length + jobs.length}
                        </span>
                      </button>
                      {automationExpanded && (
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
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* LEFT SIDEBAR BODY — CODE EXPLORER */}
        {activeMode === "code" && (
          <CodeSidebar
            machineSlug={machine.slug}
            activeFile={codeTab}
            onSelectFile={setCodeTab}
            activeIdeFilePath={activeIdeFilePath}
            onSelectIdeFile={setActiveIdeFilePath}
            projectSync={projectSync}
            workspaceFiles={workspaceFiles}
            {...(onCreateWorkspaceFile ? { onCreateWorkspaceFile } : {})}
            {...(onDeleteWorkspaceFile
              ? {
                  onDeleteWorkspaceFile: (relPath: string) => {
                    onDeleteWorkspaceFile(relPath);
                    if (activeIdeFilePath === relPath) {
                      setActiveIdeFilePath(null);
                    }
                    setStatusBanner(`Removed local draft ${relPath}.`);
                  },
                }
              : {})}
            {...(onSyncAllToIde
              ? {
                  onSyncAllToIde: async () => {
                    const res = await onSyncAllToIde();
                    setStatusBanner(res.message);
                    return res;
                  },
                }
              : {})}
            onExportProjectBundle={() => {
              const bundleFiles: Record<string, string> = {
                "robot.yaml": robotYaml,
                "environment.yaml": environmentYaml,
                "poses.yaml": posesYaml,
                ...(compiledYamlV3.trim() ? { "hiyelx.yaml": compiledYamlV3 } : {}),
              };
              for (const item of Object.values(workspaceFiles)) {
                bundleFiles[item.path] = item.content;
              }
              const rootName =
                projectSync?.enabled && projectSync.projectDirName
                  ? projectSync.projectDirName
                  : machine.slug;
              const script = buildProjectApplyBundleScript({
                rootName,
                files: bundleFiles,
              });
              const safeFilename = `apply_${rootName.replace(/[^A-Za-z0-9_]/g, "_")}_project.py`;
              downloadFile(safeFilename, script, "text/x-python;charset=utf-8");
              setStatusBanner(
                `Downloaded ${safeFilename} (${Object.keys(bundleFiles).length} files) — run inside your IDE folder.`,
              );
            }}
            {...(onOpenConnect ? { onOpenConnect } : {})}
            envDirty={codeDirtyFlags.envDirty}
            posesDirty={codeDirtyFlags.posesDirty}
            activeCustomFileDirty={codeDirtyFlags.customDirty}
            savedRobotYaml={savedRobotYaml}
            workingRobotYaml={robotYaml}
            schemaValid={robotConfig !== null}
            dagValid={dagValidation.ok}
            diagnostics={diagnostics}
          />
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

        {/* CENTER MODE 1: INTERACTIVE HARDWARE & LOCAL HOST TOPOLOGY */}
        {activeMode === "connection" && (
          <div
            aria-label="Machine Connection Flowchart"
            className="flex min-h-0 flex-1 flex-col overflow-y-auto bg-[#f4f5f6] p-6"
          >
            <div className="mx-auto w-full max-w-[1120px] space-y-5">
              {/* Calm, Focused Header synced with Compute Host & Live Status */}
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <p className="font-mono text-[10.5px] font-semibold tracking-wider text-slate-500 uppercase">
                    Hardware &amp; Local Host Topology · Local Runtime
                  </p>
                  <h1 className="mt-1 text-xl font-semibold tracking-tight text-[#111317]">
                    {machine.name}
                  </h1>
                  <p className="mt-1 text-xs text-slate-500">
                    Manage host target, live reachability, and sub/remote machine parts. Select any node to configure.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-[#e2e5e9] bg-white px-3 py-1 font-mono text-[10.5px] font-medium text-slate-600">
                    {resolveHiyelxSimEngine(workspacePhysicsEngine).brandName}
                  </span>
                  <span
                    aria-label="Topology host live status"
                    className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-mono text-[10.5px] font-semibold ${
                      hostState === "online"
                        ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                        : hostState === "connecting" || hostState === "reconnecting"
                          ? "border-amber-200 bg-amber-50 text-amber-800"
                          : "border-rose-200 bg-rose-50 text-rose-700"
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        hostState === "online"
                          ? "bg-emerald-500"
                          : hostState === "connecting" || hostState === "reconnecting"
                            ? "bg-amber-500"
                            : "bg-rose-500"
                      }`}
                      aria-hidden="true"
                    />
                    {hostState === "online"
                      ? `Online · ${connectedOrigin ? connectedOrigin.replace(/^https?:\/\//, "") : mainPart.host || "127.0.0.1"}${hostHealth?.latencyMs != null ? ` · ${hostHealth.latencyMs} ms` : ""}`
                      : hostState === "connecting"
                        ? "Connecting…"
                        : hostState === "reconnecting"
                          ? "Reconnecting…"
                          : "Offline · Not connected"}
                  </span>
                </div>
              </div>

              {/* Elevated Architectural Topology Canvas with SVG Bezier Links */}
              <ConnectionTopologyCanvas
                machine={machine}
                mainPart={mainPart}
                subParts={subParts}
                remoteParts={remoteParts}
                robotConfig={robotConfig}
                workspacePhysicsEngine={workspacePhysicsEngine}
                connectedOrigin={connectedOrigin}
                hostHealth={hostHealth}
                selectedNode={selectedConnectionNode}
                onSelectNode={setSelectedConnectionNode}
              />

              {/* Single Slim Engineering Preflight Strip */}
              <div
                aria-label="Connection preflight status"
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white px-4 py-2.5 text-[11px] shadow-2xs"
              >
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
                  <span
                    className={`inline-flex items-center gap-1.5 font-medium ${
                      diagnostics.length === 0 ? "text-emerald-700" : "text-rose-700"
                    }`}
                  >
                    {diagnostics.length === 0 ? (
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                    ) : (
                      <AlertTriangle className="h-3.5 w-3.5 text-rose-600" aria-hidden="true" />
                    )}
                    {diagnostics.length === 0
                      ? "robot.yaml Valid"
                      : `${diagnostics.length} Config Issue${diagnostics.length === 1 ? "" : "s"}`}
                  </span>

                  <span className="h-3.5 w-px bg-slate-200" aria-hidden="true" />

                  <span
                    className={`inline-flex items-center gap-1.5 font-medium ${
                      dagValidation.ok ? "text-slate-700" : "text-rose-700"
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        dagValidation.ok ? "bg-emerald-500" : "bg-rose-500"
                      }`}
                      aria-hidden="true"
                    />
                    {dagValidation.ok ? "Component DAG Clean" : "DAG Cycle Detected"}
                  </span>

                  <span className="h-3.5 w-px bg-slate-200" aria-hidden="true" />

                  <span className="font-mono text-[10.5px] text-slate-500">
                    {components.length} Components · {machine.parts.length} Parts
                  </span>
                </div>

                <div className="flex items-center gap-3">
                  {diagnostics.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setActiveMode("code")}
                      className="font-semibold text-rose-600 hover:underline"
                    >
                      Inspect in Code →
                    </button>
                  )}
                  {onOpenConnect && (
                    <button
                      type="button"
                      onClick={onOpenConnect}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700"
                    >
                      <Plug className="h-3 w-3 text-blue-600" aria-hidden="true" />
                      Python SDK Connect →
                    </button>
                  )}
                  <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-medium text-slate-500">
                    <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                    Local-First · safe_stop() Ready
                  </span>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* CENTER MODE 2: COMPONENT ARCHITECTURE BUILDER */}
        {activeMode === "builder" && (
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-[#f4f5f6]">
            {/* Clean Flowchart Toolbar: DAG · Undo/Redo · Show/Hide Links · Zoom */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[#e2e5e9] bg-white px-4 py-2">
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

              {/* Right Canvas Controls: Auto-Layout & Zoom */}
              <div className="flex items-center gap-1.5">
                {Object.keys(customNodePositions).length > 0 && (
                  <button
                    type="button"
                    aria-label="Auto-layout flowchart"
                    onClick={() => setCustomNodePositions({})}
                    className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 transition hover:border-blue-300 hover:text-blue-700"
                  >
                    <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
                    Auto-Layout
                  </button>
                )}
                <div className="inline-flex items-center gap-0.5 rounded-xl border border-slate-200 bg-slate-50 p-0.5">
                  <button
                    type="button"
                    aria-label="Zoom out flowchart"
                    onClick={() => setCanvasZoom((z) => Math.max(0.65, Number((z - 0.1).toFixed(2))))}
                    className="rounded-lg p-1 text-slate-600 transition hover:bg-white hover:text-slate-950"
                  >
                    <ZoomOut className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-label="Reset flowchart zoom"
                    onClick={() => setCanvasZoom(1)}
                    className="min-w-[40px] rounded-lg px-1.5 py-0.5 font-mono text-[10.5px] font-semibold text-slate-700 hover:bg-white"
                  >
                    {Math.round(canvasZoom * 100)}%
                  </button>
                  <button
                    type="button"
                    aria-label="Zoom in flowchart"
                    onClick={() => setCanvasZoom((z) => Math.min(1.35, Number((z + 0.1).toFixed(2))))}
                    className="rounded-lg p-1 text-slate-600 transition hover:bg-white hover:text-slate-950"
                  >
                    <ZoomIn className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </div>

            {/* Split Workspace: Left Interactive Flowchart | Right Full-Height Spacious Drawer */}
            <div className="flex min-h-0 flex-1 overflow-hidden">
              {/* Interactive Component Architecture Flowchart Canvas */}
              <div
                aria-label="Component Architecture Flowchart"
                onClick={() => setSelectedEdgeId(null)}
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
                    onClick={(event) => event.stopPropagation()}
                    className="sticky top-0 z-20 mx-auto mb-3 flex flex-wrap items-center gap-2 rounded-2xl border border-blue-300 bg-white/95 px-3.5 py-2 text-xs shadow-lg backdrop-blur-xl"
                  >
                    <span className="inline-flex items-center gap-1.5 font-semibold text-blue-700">
                      <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                      Linking from <span className="font-mono">{linkingSourceId}</span>
                    </span>
                    <span className="text-[11px] text-slate-500">→ click any target input port</span>
                    <select
                      aria-label="Flowchart link type"
                      value={linkingKind === "dependency" ? "dependency" : "data"}
                      onChange={(e) => setLinkingKind(e.target.value as StudioEdgeKind)}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-[10.5px] text-slate-800"
                    >
                      <option value="dependency">Depends On</option>
                      <option value="data">Channel</option>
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
                      onClick={() => {
                        setLinkingSourceId(null);
                        setLinkingPointer(null);
                      }}
                      className="rounded-lg border border-slate-200 px-2 py-1 text-[10.5px] font-semibold text-slate-600 hover:bg-slate-100"
                    >
                      Cancel
                    </button>
                  </div>
                )}

                {components.length === 0 ? (
                  <div className="mx-auto my-auto flex max-w-md flex-col items-center rounded-2xl border border-dashed border-[#cfd5dd] bg-white px-7 py-8 text-center shadow-2xs">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#e2e5e9] bg-[#f4f5f6] text-[#111317]">
                      <Cpu className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <h2 className="mt-3 text-sm font-semibold text-[#111317]">
                      No components configured on {machine.name}
                    </h2>
                    <p className="mt-1 text-xs leading-relaxed text-slate-500">
                      Choose a HIYELX robot platform or import your own{" "}
                      <span className="font-mono text-slate-700">URDF</span> /{" "}
                      <span className="font-mono text-slate-700">robot.yaml</span> via{" "}
                      <span className="font-medium text-slate-700">Add Registry</span>.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setCatalogDefaultFolderId(null);
                        setCatalogInitialTab("designs");
                        setCatalogInitialDesignsSubMode("platforms");
                        setCatalogOpen(true);
                      }}
                      className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[#111317] px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-slate-800"
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      Open Registry
                    </button>
                  </div>
                ) : (
                  <div
                    style={{
                      width: Math.round(flowchartDimensions.width * canvasZoom),
                      height: Math.round(flowchartDimensions.height * canvasZoom),
                    }}
                  >
                    <div
                      ref={flowchartStageRef}
                      onPointerMove={(event) => {
                        if (!linkingSourceId || !flowchartStageRef.current) return;
                        const rect = flowchartStageRef.current.getBoundingClientRect();
                        setLinkingPointer({
                          x: (event.clientX - rect.left) / canvasZoom,
                          y: (event.clientY - rect.top) / canvasZoom,
                        });
                      }}
                      onPointerLeave={() => {
                        if (linkingSourceId) setLinkingPointer(null);
                      }}
                      className="relative origin-top-left transition-transform duration-150 ease-out"
                      style={{
                        width: flowchartDimensions.width,
                        height: flowchartDimensions.height,
                        transform: `scale(${canvasZoom})`,
                      }}
                    >
                      {/* Interactive SVG Bezier Dependency & Data Flow Edges (Clickable & Deletable!) */}
                      <svg
                        width={flowchartDimensions.width}
                        height={flowchartDimensions.height}
                        className="absolute inset-0 overflow-visible"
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
                          <marker
                            id="hiyelx-arrow-selected"
                            viewBox="0 0 10 10"
                            refX="8"
                            refY="5"
                            markerWidth="6"
                            markerHeight="6"
                            orient="auto-start-reverse"
                          >
                            <path d="M 0 1 L 10 5 L 0 9 z" fill="#e11d48" />
                          </marker>
                        </defs>

                        {/* Live Rubber-Band Linking Preview Wire */}
                        {linkingSourceId &&
                          linkingPointer &&
                          (() => {
                            const src = nodePositionById.get(linkingSourceId);
                            if (!src) return null;
                            const x1 = src.x + NODE_WIDTH;
                            const y1 = src.y + NODE_HEIGHT / 2;
                            const x2 = linkingPointer.x;
                            const y2 = linkingPointer.y;
                            const dx = Math.max(48, Math.abs(x2 - x1) * 0.45);
                            return (
                              <path
                                d={`M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`}
                                fill="none"
                                stroke="#2563eb"
                                strokeWidth={2.25}
                                strokeDasharray="6 4"
                                className="pointer-events-none"
                              />
                            );
                          })()}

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
                          const isSelected = selectedEdgeId === edge.id;
                          const isHovered = hoveredEdgeId === edge.id;
                          const strokeColor = isSelected
                            ? "#e11d48"
                            : isDep
                              ? "#2563eb"
                              : "#059669";

                          return (
                            <g key={edge.id}>
                              {/* Generous invisible hit area for effortless clicking/hovering */}
                              <path
                                d={path}
                                fill="none"
                                stroke="transparent"
                                strokeWidth={18}
                                className="cursor-pointer"
                                onMouseEnter={() => setHoveredEdgeId(edge.id)}
                                onMouseLeave={() =>
                                  setHoveredEdgeId((prev) => (prev === edge.id ? null : prev))
                                }
                                onClick={(event) => {
                                  event.stopPropagation();
                                  setSelectedEdgeId((prev) =>
                                    prev === edge.id ? null : edge.id,
                                  );
                                }}
                              />
                              <path
                                d={path}
                                fill="none"
                                stroke={strokeColor}
                                strokeWidth={isSelected || isHovered ? 3 : isDep ? 2 : 1.75}
                                strokeDasharray={isDep ? undefined : "5 4"}
                                markerEnd={
                                  isSelected
                                    ? "url(#hiyelx-arrow-selected)"
                                    : isDep
                                      ? "url(#hiyelx-arrow-dep)"
                                      : "url(#hiyelx-arrow-flow)"
                                }
                                className="pointer-events-none transition-[stroke-width,stroke] duration-150"
                              />
                            </g>
                          );
                        })}
                      </svg>

                      {/* Midpoint Edge Action Badges — NEVER block node ports (pointer-events-none when hidden or linking!) */}
                      {renderedEdges.map((edge) => {
                        const src = nodePositionById.get(edge.source);
                        const dst = nodePositionById.get(edge.target);
                        if (!src || !dst) return null;
                        const isSelected = selectedEdgeId === edge.id;
                        const isHovered = hoveredEdgeId === edge.id;
                        const showPill = !linkingSourceId && (isSelected || isHovered);
                        const x1 = src.x + NODE_WIDTH;
                        const y1 = src.y + NODE_HEIGHT / 2;
                        const x2 = dst.x;
                        const y2 = dst.y + NODE_HEIGHT / 2;
                        const mx = Math.round((x1 + x2) / 2);
                        const my = Math.round((y1 + y2) / 2);

                        return (
                          <div
                            key={`edge-pill-${edge.id}`}
                            style={{ left: mx, top: my }}
                            onMouseEnter={() => {
                              if (!linkingSourceId) setHoveredEdgeId(edge.id);
                            }}
                            onMouseLeave={() =>
                              setHoveredEdgeId((prev) => (prev === edge.id ? null : prev))
                            }
                            onClick={(event) => event.stopPropagation()}
                            className={`absolute z-10 -translate-x-1/2 -translate-y-1/2 transition-opacity duration-150 ${
                              showPill
                                ? "pointer-events-auto opacity-100"
                                : "pointer-events-none opacity-0"
                            }`}
                          >
                            <div
                              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[9.5px] font-semibold shadow-sm backdrop-blur-sm ${
                                isSelected
                                  ? "border-rose-300 bg-rose-50 text-rose-700"
                                  : edge.kind === "dependency"
                                    ? "border-blue-200 bg-white/95 text-blue-700"
                                    : "border-emerald-200 bg-white/95 text-emerald-700"
                              }`}
                            >
                              <span>
                                {edge.kind === "dependency"
                                  ? "depends_on"
                                  : edge.topic
                                    ? `channel · ${edge.topic}`
                                    : "channel"}
                              </span>
                              <button
                                type="button"
                                aria-label={`Delete edge ${edge.source} to ${edge.target}`}
                                title={`Delete connection ${edge.source} → ${edge.target}`}
                                onClick={(event) => {
                                  event.stopPropagation();
                                  handleRemoveRenderedEdge(edge);
                                }}
                                className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-rose-500 text-white transition hover:bg-rose-600"
                              >
                                <X className="h-2.5 w-2.5" aria-hidden="true" />
                              </button>
                            </div>
                          </div>
                        );
                      })}

                      {/* Smoothly Draggable Flowchart Nodes with Direct Input/Output Ports */}
                      {effectiveFlowchartNodes.map((node) => {
                        const selected =
                          inspector?.kind === "component" && inspector.componentId === node.id;
                        const isDragging = draggingNode?.id === node.id && draggingNode.moved;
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
                            onPointerDown={(event) => {
                              if (event.button !== 0) return;
                              const targetEl = event.target as HTMLElement | null;
                              if (targetEl?.closest("[data-port='true']")) return;
                              setDraggingNode({
                                id: node.id,
                                startClientX: event.clientX,
                                startClientY: event.clientY,
                                origX: node.x,
                                origY: node.y,
                                moved: false,
                              });
                            }}
                            className={`group absolute flex select-none flex-col justify-between rounded-2xl border-2 bg-white p-3.5 transition-shadow ${
                              isDragging
                                ? "z-30 cursor-grabbing border-blue-600 shadow-xl ring-4 ring-blue-500/20"
                                : isLinkSource
                                  ? "z-20 cursor-grab border-blue-600 shadow-md ring-4 ring-blue-500/20"
                                  : selected
                                    ? "z-10 cursor-grab border-blue-600 shadow-sm ring-4 ring-blue-500/12"
                                    : "cursor-grab border-slate-200/90 shadow-sm hover:border-blue-300 hover:shadow-md"
                            }`}
                          >
                            {/* Left Input Connection Port (z-30, always unobstructed!) */}
                            <button
                              type="button"
                              data-port="true"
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
                              className={`absolute top-1/2 -left-3 z-30 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full border-2 shadow-2xs transition ${
                                isLinkTargetCandidate
                                  ? "scale-115 animate-pulse border-blue-600 bg-blue-600 text-white shadow-md"
                                  : "border-slate-300 bg-white text-slate-400 hover:scale-110 hover:border-blue-500 hover:bg-blue-50 hover:text-blue-600"
                              }`}
                            >
                              <span className="h-2 w-2 rounded-full bg-current" />
                            </button>

                            {/* Right Output Connection Port (z-30, always unobstructed!) */}
                            <button
                              type="button"
                              data-port="true"
                              aria-label={`Start link from ${node.id}`}
                              title={`Start connection from ${node.id}`}
                              onClick={(event) => {
                                event.stopPropagation();
                                handleStartPortLink(node.id);
                              }}
                              className={`absolute top-1/2 -right-3 z-30 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full border-2 shadow-2xs transition ${
                                isLinkSource
                                  ? "scale-115 border-blue-600 bg-blue-600 text-white shadow-md"
                                  : "border-slate-300 bg-white text-slate-400 hover:scale-110 hover:border-blue-500 hover:bg-blue-50 hover:text-blue-600"
                              }`}
                            >
                              <Link2 className="h-3 w-3" aria-hidden="true" />
                            </button>

                            {/* Clickable Clean Card Face -> Opens Spacious Component Inspector */}
                            <button
                              type="button"
                              aria-label={`Select flowchart component ${node.id}`}
                              onClick={(event) => {
                                event.stopPropagation();
                                if (suppressNextNodeClickRef.current) {
                                  suppressNextNodeClickRef.current = false;
                                  return;
                                }
                                setSelectedEdgeId(null);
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
                                <GripVertical
                                  className="h-3.5 w-3.5 shrink-0 text-slate-300 opacity-0 transition group-hover:opacity-100"
                                  aria-hidden="true"
                                />
                              </div>

                              <div className="mt-2.5 space-y-1.5">
                                {settingsPreview && (
                                  <p className="truncate rounded-md bg-slate-50 px-2 py-0.5 font-mono text-[9.5px] text-slate-500">
                                    {settingsPreview}
                                  </p>
                                )}
                                <div className="flex flex-wrap items-center justify-between gap-1 text-[9.5px]">
                                  <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-slate-600 uppercase">
                                    {node.category}
                                  </span>
                                  {node.frame && (
                                    <span
                                      title={`Frame parent: ${node.frame.parent} (${node.frame.translation.x}, ${node.frame.translation.y}, ${node.frame.translation.z} mm)`}
                                      className={`truncate rounded px-1.5 py-0.5 font-mono ${
                                        node.frame.parent !== "world"
                                          ? "bg-indigo-100 font-semibold text-indigo-800"
                                          : "bg-slate-100 text-slate-600"
                                      }`}
                                    >
                                      {node.frame.parent === "world"
                                        ? "frame:world"
                                        : `→ ${node.frame.parent}${node.frame.translation.z !== 0 ? ` z:${node.frame.translation.z}mm` : ""}`}
                                    </span>
                                  )}
                                  {node.bindTo?.mount && (
                                    <span
                                      title={`Mounted on URDF port ${node.bindTo.mount}`}
                                      className="truncate rounded bg-emerald-50 px-1.5 py-0.5 font-mono text-emerald-700"
                                    >
                                      mount:{node.bindTo.mount}
                                    </span>
                                  )}
                                  {!node.bindTo?.mount && node.bindTo?.joint && (
                                    <span
                                      title={`Bound to URDF joint ${node.bindTo.joint}`}
                                      className="truncate rounded bg-indigo-50 px-1.5 py-0.5 font-mono text-indigo-700"
                                    >
                                      joint:{node.bindTo.joint}
                                    </span>
                                  )}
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
                            <div className="flex flex-wrap items-center gap-2">
                              <h3 className="truncate font-mono text-sm font-bold text-slate-950">
                                {selectedComponent.id}
                              </h3>
                              <span className="rounded-md bg-blue-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-blue-700">
                                {selectedComponent.model}
                              </span>
                              {selectedComponent.bind_to?.mount && (
                                <span className="rounded-md bg-emerald-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-700">
                                  mount:{selectedComponent.bind_to.mount}
                                </span>
                              )}
                              {selectedComponent.bind_to?.joint && (
                                <span className="rounded-md bg-indigo-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-indigo-700">
                                  joint:{selectedComponent.bind_to.joint}
                                </span>
                              )}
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
                            Configuration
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

                      {/* TAB 1: DETERMINISTIC 4-SECTION INSPECTOR (BLOCK FLOW — ZERO FLEX COLLAPSE) */}
                      {componentDrawerTab === "json" && (
                        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
                          {/* 01 · UNIVERSAL SCHEMA-DRIVEN PARAMETERS */}
                          <ComponentParametersPanel
                            component={selectedComponent}
                            profile={selectedComponentProfile}
                            onUpdateSetting={(key, value) => {
                              const nextSettings = {
                                ...selectedComponent.settings,
                                [key]: value,
                              };
                              onUpdateComponentSettings(selectedComponent.id, nextSettings);
                              setJsonDraft(JSON.stringify(nextSettings, null, 2));
                              setJsonDirty(false);
                            }}
                          />

                          {/* 02 · CONFIGURATION JSON (ALWAYS VISIBLE, GUARANTEED HEIGHT) */}
                          <div
                            aria-label="Component JSON configuration block"
                            className="overflow-hidden rounded-2xl border border-slate-800 bg-[#0d1117] shadow-sm"
                          >
                            <div className="flex items-center justify-between gap-2 border-b border-slate-800 bg-[#161b22] px-3.5 py-2">
                              <div className="flex min-w-0 items-center gap-2">
                                <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-emerald-400" />
                                <span className="truncate font-mono text-[10.5px] font-semibold text-slate-200">
                                  02 · {selectedComponent.id}.settings.json
                                </span>
                              </div>
                              <div className="flex shrink-0 items-center gap-1.5">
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

                            <div className="flex min-h-[200px]">
                              <div
                                aria-hidden="true"
                                className="w-10 shrink-0 select-none border-r border-slate-800/80 bg-[#0d1117] py-3 pr-2.5 text-right font-mono text-[11px] leading-6 text-slate-600"
                              >
                                {Array.from({ length: Math.max(8, jsonLineCount) }, (_, idx) => (
                                  <div key={idx + 1}>{idx + 1}</div>
                                ))}
                              </div>
                              <textarea
                                aria-label="Component JSON config editor"
                                rows={Math.max(8, jsonLineCount)}
                                value={jsonDraft}
                                onChange={(event) => {
                                  setJsonDraft(event.target.value);
                                  setJsonDirty(true);
                                }}
                                spellCheck={false}
                                className="min-h-[200px] w-full resize-y bg-[#0d1117] p-3 font-mono text-[12.5px] leading-6 text-emerald-300 outline-none"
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

                          {/* 03 · FRAME & COLLISION GEOMETRY (FORM / JSON — DRIVES 3D SCENE & PLANNER) */}
                          <ComponentFramePanel
                            component={selectedComponent}
                            allComponents={components}
                            onUpdateFrame={(nextFrame) => {
                              onUpdateComponentFrame?.(selectedComponent.id, nextFrame);
                              setStatusBanner(
                                `Updated Frame for "${selectedComponent.id}" → parent: ${nextFrame.parent} (${nextFrame.translation.x}, ${nextFrame.translation.y}, ${nextFrame.translation.z} mm).`,
                              );
                            }}
                          />

                          {/* 04 · CONNECTIONS & LINKS */}
                          <ComponentConnectionsPanel
                            component={selectedComponent}
                            allComponents={components}
                            renderedEdges={renderedEdges}
                            onSelectComponent={(compId) => {
                              setInspector({ kind: "component", componentId: compId });
                              setComponentDrawerTab("json");
                            }}
                            onToggleDependency={onToggleComponentDependency}
                            onConnectEdge={(source, target, kind, topic) => {
                              onConnectEdge(source, target, kind, topic);
                              setStatusBanner(
                                `Linked ${kind} channel: ${source} → ${target}${topic ? ` (${topic})` : ""}.`,
                              );
                            }}
                            onRemoveEdge={handleRemoveRenderedEdge}
                          />

                          {/* 05 · TREE FOLDER */}
                          <div className="flex items-center justify-between gap-3 rounded-2xl border border-[#e2e5e9] bg-white px-3.5 py-3 shadow-2xs">
                            <label
                              htmlFor="inspector-folder-select"
                              className="flex shrink-0 items-center gap-1.5 text-[11px] font-semibold text-[#111317]"
                            >
                              <Folder className="h-3.5 w-3.5 text-amber-500" aria-hidden="true" />
                              05 · Tree Folder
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
                              className="min-w-0 max-w-[220px] flex-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 outline-none focus:border-blue-500"
                            >
                              <option value="">Root (No folder)</option>
                              {folders.map((f) => (
                                <option key={f.id} value={f.id}>
                                  {f.name}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>
                      )}

                      {/* TAB 2: PUBLISHER COMPONENT DOCUMENTATION, README & EXAMPLES */}
                      {componentDrawerTab === "docs" && (
                        <div
                          aria-label="Component publisher documentation"
                          className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5 text-xs"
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

                              {/* Python SDK Quickstart Example */}
                              {selectedComponentProfile.documentation?.pythonExample && (
                                <div className="overflow-hidden rounded-2xl border border-slate-800 bg-[#0d1117]">
                                  <div className="flex items-center justify-between border-b border-slate-800 bg-[#161b22] px-3.5 py-2">
                                    <span className="font-mono text-[10px] font-semibold text-blue-300 uppercase">
                                      Python SDK Quickstart
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        copySnippet(
                                          `doc-py-${selectedComponentProfile.model}`,
                                          selectedComponentProfile.documentation?.pythonExample ?? "",
                                        )
                                      }
                                      className="inline-flex items-center gap-1 rounded bg-slate-800 px-2 py-0.5 font-mono text-[10px] text-slate-200 transition hover:bg-slate-700"
                                    >
                                      {copiedKey === `doc-py-${selectedComponentProfile.model}` ? (
                                        <Check className="h-3 w-3 text-emerald-400" aria-hidden="true" />
                                      ) : (
                                        <Copy className="h-3 w-3" aria-hidden="true" />
                                      )}
                                      {copiedKey === `doc-py-${selectedComponentProfile.model}`
                                        ? "Copied"
                                        : "Copy"}
                                    </button>
                                  </div>
                                  <pre className="overflow-x-auto p-3.5 font-mono text-[11px] leading-relaxed text-emerald-300">
                                    {selectedComponentProfile.documentation.pythonExample}
                                  </pre>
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
                          activeRobotName={resolveFlagshipRobotLabel(
                            robotConfig?.robot.design_ref,
                          )}
                          {...(onToggleFavoriteTemplate ? { onToggleFavoriteTemplate } : {})}
                          {...(onOpenMotion ? { onOpenOperate: onOpenMotion } : {})}
                          onClose={() => setInspector(null)}
                          onStatusMessage={setStatusBanner}
                        />
                      )}

                      {(inspector.kind === "services" ||
                        inspector.kind === "triggers" ||
                        inspector.kind === "jobs") && (
                        <AutomationInspectorPanel
                          kind={inspector.kind}
                          activeRobotName={resolveFlagshipRobotLabel(robotConfig?.robot.design_ref)}
                          onSelectKind={(nextKind) => setInspector({ kind: nextKind })}
                          components={components}
                          preflightOk={diagnostics.length === 0 && dagValidation.ok}
                          services={services}
                          triggers={triggers}
                          jobs={jobs}
                          onAddService={onAddService}
                          {...(onUpdateService ? { onUpdateService } : {})}
                          onToggleService={onToggleService}
                          onRemoveService={onRemoveService}
                          onAddTrigger={onAddTrigger}
                          {...(onUpdateTrigger ? { onUpdateTrigger } : {})}
                          onToggleTrigger={onToggleTrigger}
                          onRemoveTrigger={onRemoveTrigger}
                          onAddJob={onAddJob}
                          {...(onUpdateJob ? { onUpdateJob } : {})}
                          onToggleJob={onToggleJob}
                          onRemoveJob={onRemoveJob}
                          onClose={() => setInspector(null)}
                          onStatusMessage={setStatusBanner}
                        />
                      )}
                    </div>
                  )}
                </aside>
              )}
            </div>
          </div>
        )}

        {/* CENTER MODE 3: DEVELOPER CODE STUDIO */}
        {activeMode === "code" && (
          <CodeEditorStage
            machineSlug={machine.slug}
            activeFile={codeTab}
            activeIdeFilePath={activeIdeFilePath}
            projectSync={projectSync}
            workspaceFiles={workspaceFiles}
            robotYaml={robotYaml}
            savedRobotYaml={savedRobotYaml}
            graphYaml={graphYaml}
            environmentYaml={environmentYaml}
            posesYaml={posesYaml}
            environmentScene={environmentScene}
            compiledYamlV3={compiledYamlV3}
            compiledJsonV3={compiledJsonV3}
            pythonSdkCode={pythonSdkCode}
            schemaValid={robotConfig !== null}
            dagValid={dagValidation.ok}
            diagnosticCount={diagnostics.length}
            diagnostics={diagnostics}
            customDesigns={customDesigns}
            onYamlChange={onYamlChange}
            {...(onSaveRobotYaml ? { onSaveRobotYaml } : {})}
            onChangeEnvironmentScene={(nextScene) => {
              onChangeEnvironmentScene(nextScene);
              setStatusBanner("Updated Working Environment from environment.yaml.");
            }}
            {...(onApplyPosesYaml
              ? {
                  onApplyPosesYaml: (yamlText: string) => {
                    const res = onApplyPosesYaml(yamlText);
                    if (res.ok) {
                      setStatusBanner("Updated Quick Locations & poses.yaml.");
                    }
                    return res;
                  },
                }
              : {})}
            {...(onReadProjectFile ? { onReadProjectFile } : {})}
            {...(onWriteProjectFile ? { onWriteProjectFile } : {})}
            {...(onSaveWorkspaceFile ? { onSaveWorkspaceFile } : {})}
            onDirtyStateChange={setCodeDirtyFlags}
            onRevertYaml={() => {
              onYamlChange(savedRobotYaml);
              setStatusBanner("Reverted robot.yaml to last saved disk state.");
            }}
            onCopy={copySnippet}
            copiedKey={copiedKey}
            onExport={(filename, content) =>
              downloadFile(filename, content, "text/plain;charset=utf-8")
            }
            onOpenEnvironmentInBuilder={() => {
              setActiveMode("builder");
              setInspector({ kind: "environment" });
            }}
            onOpenCustomRobotUrdf={() => {
              setCatalogDefaultFolderId(null);
              setCatalogInitialTab("designs");
              setCatalogInitialDesignsSubMode("urdf_bind");
              setCatalogOpen(true);
            }}
            {...(onOpenMotion ? { onOpenOperate: onOpenMotion } : {})}
          />
        )}
      </div>

      {/* Unified HIYELX Registry Modal (Robot Designs + HAL Components + Import YAML / URDF) */}
      <ComponentCatalogModal
        open={catalogOpen}
        initialTab={catalogInitialTab}
        initialDesignsSubMode={catalogInitialDesignsSubMode}
        existingComponentIds={components.map((c) => c.id)}
        folders={folders}
        defaultFolderId={catalogDefaultFolderId}
        favoriteTemplateIds={favoriteTemplateIds}
        workspace={workspace}
        apiClient={apiClient}
        activeDesignRef={robotConfig?.robot.design_ref ?? null}
        currentRobotConfig={robotConfig}
        currentRobotYaml={robotYaml}
        customDesigns={customDesigns}
        onApplyRobotYaml={(nextYaml) => {
          onYamlChange(nextYaml);
          setActiveMode("builder");
          setInspector(null);
          setStatusBanner("Applied robot.yaml from HIYELX Registry.");
        }}
        {...(onRegisterDesign ? { onRegisterDesign } : {})}
        {...(onToggleFavoriteTemplate ? { onToggleFavoriteTemplate } : {})}
        onApplyRobotTemplate={(template, options) => {
          onApplyRobotTemplate?.(template);
          if (options?.applyRecommendedEnvironment) {
            const envTpl = findEnvironmentTemplate(template.recommendedEnvTemplateId);
            if (envTpl) {
              onChangeEnvironmentScene(envTpl.buildScene());
            }
          }
          setActiveMode("builder");
          setInspector(null);
          setStatusBanner(
            `Applied "${template.name}" (${template.designRef ?? template.id}) — Simulation runs as ${template.simDisplayName}.`,
          );
        }}
        onApplyBoundRobotYaml={(nextYaml, designRef, design) => {
          if (design) onRegisterDesign?.(design);
          onYamlChange(nextYaml);
          setActiveMode("builder");
          setInspector(null);
          setStatusBanner(`Bound Robot Design ${designRef} into robot.yaml.`);
        }}
        onStatusMessage={setStatusBanner}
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
