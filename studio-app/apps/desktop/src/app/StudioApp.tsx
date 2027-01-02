import { useEffect, useMemo, useRef, useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Activity,
  ChevronLeft,
  Command,
  Compass,
  History,
  LogOut,
  Plug,
  Save,
  Settings,
  Sliders,
  User,
} from "lucide-react";
import {
  StudioApiClient,
  StudioApiError,
  parseStudioLaunchUrl,
  type HilComparisonReport,
  type LibraryDesignDetail,
  type LiveMachineState,
  type ObserveProofResponse,
  type ProjectRunStatus,
  type ReplayRunSummary,
  type ReplayTimeline,
} from "@hiyelx/api-client";
import {
  buildKinematicChainFromRobotConfig,
  resolveChainArchetype,
  resolveMachineFrameTree,
} from "@hiyelx/kinematics-engine";
import {
  BUILTIN_COMPONENT_CATALOG,
  createDefaultComponentFrame,
  patchRobotConfigYamlRoundTrip,
  validateRobotConfigYaml,
  type BackendMode,
  type BuiltInModelSpec,
  type ComponentFrame,
  type PhysicsEngine,
  type RobotConfig,
} from "@hiyelx/config-engine";
import {
  parseRobotGraphYaml,
  projectDependsOn,
  reconcileGraphFromComponents,
  serializeRobotGraphYaml,
  validateDependencyDag,
  type RobotGraphDocument,
  type StudioEdgeKind,
  type StudioNodeKind,
} from "@hiyelx/graph-engine";
import {
  createStarterProjectSnapshot,
  serializeProjectManifestYaml,
  type CanvasLayoutDocument,
  type ProjectManifest,
  type StarterTemplate,
} from "@hiyelx/project-engine";
import {
  SequenceGapDetector,
  TelemetryRingBuffer,
  classifyFault,
  type StructuredLogRecord,
  type TelemetryFrame,
} from "@hiyelx/telemetry";
import {
  createStarterWorkflow,
  serializeApplicationWorkflowYaml,
  type ApplicationWorkflowDocument,
} from "@hiyelx/workflow-engine";
import {
  DEFAULT_COMMUNITY_MACHINES,
  addOrUpdateWorkspaceMember,
  buildCommunityMachinePackage,
  clearControlPlaneSessionTokens,
  compileMachineToJsonV3,
  compileMachineToYamlV3,
  createCanonicalWorkspaceBundle,
  createControlPlaneRepository,
  createFirstRunSetupBundle,
  createGoogleAuthSession,
  createLocalDeveloperSession,
  createMachineRecord,
  createRemoteEmailAuthSession,
  ensureMachineRecordForProject,
  extractUserIdFromJwt,
  findMachineByProjectId,
  findRobotTemplate,
  generateControlPlaneUuid,
  generateMachinePythonSdkCode,
  getPartJobs,
  getPartModules,
  getPartServices,
  getPartTriggers,
  isUuid,
  loadControlPlaneSessionTokens,
  loadWorkspacePlatformState,
  normalizeComputeTarget,
  normalizeControlPlaneSlug,
  normalizeRemoteWorkspaceRole,
  parseSupabaseOAuthHash,
  promoteFragmentTag,
  registerEmailAccount,
  removeWorkspaceMember,
  resolveAccountStorageScope,
  resolveStudioRuntimeEnv,
  saveControlPlaneSessionTokens,
  saveWorkspacePlatformState,
  signInEmailAccount,
  slugifyName,
  type AssistedSetupRecipe,
  type CommunityLicense,
  type CommunityMachinePackage,
  type FragmentAttachment,
  type FragmentDefinition,
  type MachineArchetype,
  type MachineComputeTarget,
  type MachineFleetRecord,
  type MachinePart,
  type MaintenanceWindow,
  type PartJobBlock,
  type PartServiceBlock,
  type PartTriggerBlock,
  type RobotTemplateSpec,
  type RolloutAuditEntry,
  type RolloutTag,
  type UserProfile,
  type Workspace,
  type WorkspaceMember,
  type WorkspacePlatformState,
} from "@hiyelx/workspace-engine";
import { HiyelxLogoMark, StatusBadge } from "@hiyelx/ui";
import { ApplicationStudioView } from "../../../../features/applications/ApplicationStudioView.tsx";
import { AccountSettingsView } from "../../../../features/auth/AccountSettingsView.tsx";
import {
  AuthGateView,
  type AuthScreenMode,
} from "../../../../features/auth/AuthGateView.tsx";
import { LegalDocumentView } from "../../../../features/auth/LegalDocumentView.tsx";
import { HomeLandingView } from "../../../../features/home/HomeLandingView.tsx";
import {
  CommunityHubView,
  PublishMachineModal,
  type CommunitySubView,
} from "../../../../features/community/CommunityHubView.tsx";
import {
  buildStudioPath,
  parseStudioLocation,
  shouldShowLandingAtRoot,
  syncBrowserPath,
  type LegalDocKind,
} from "../../../../features/routing/studioRouter.ts";
import type { AddComponentModalPayload } from "../../../../features/configuration/ComponentCatalogModal.tsx";
import {
  loadCustomRobotDesigns,
  resolveRobotDesignForConfig,
  saveCustomRobotDesigns,
  upsertCustomRobotDesign,
} from "../../../../features/configuration/designCatalogStore.ts";
import {
  MachineConfigurationStudio,
  type MachineConfigMode,
} from "../../../../features/configuration/MachineConfigurationStudio.tsx";
import {
  buildNewRouteTemplate,
  buildNewSceneTemplate,
  loadWorkspaceCustomFiles,
  normalizeWorkspaceFilePath,
  persistWorkspaceCustomFiles,
  type WorkspaceCustomFileKind,
  type WorkspaceCustomFileMap,
} from "../../../../features/configuration/projectWorkspaceFiles.ts";
import { PythonConnectPanel } from "../../../../features/configuration/PythonConnectPanel.tsx";
import {
  resolveHiyelxSimEngine,
  type ForgeKernelStatus,
} from "../../../../features/configuration/simulationEngines.ts";
import { DeploymentsView } from "../../../../features/deploy/DeploymentsView.tsx";
import { DevEnvView } from "../../../../features/dev-env/DevEnvView.tsx";
import { FragmentsView } from "../../../../features/fragments/FragmentsView.tsx";
import { KinematicsLabView } from "../../../../features/kinematics/KinematicsLabView.tsx";
import {
  MonitorView,
  type LiveMachineTelemetrySample,
  type StreamConnectionStatus,
} from "../../../../features/monitor/MonitorView.tsx";
import {
  FirstRunOnboardingView,
  type FirstRunOnboardingPayload,
} from "../../../../features/onboarding/FirstRunOnboardingView.tsx";
import {
  buildProjectFromStarter,
  buildProjectFromV1Template,
  buildProjectSnapshotFromRobotTemplate,
  createBlankFallbackProject,
  loadProjectLibrary,
  makeUniqueProjectId,
  saveProjectLibrary,
  type StoredStudioProject,
} from "../../../../features/projects/projectLibrary.ts";
import { ProjectsHubView } from "../../../../features/projects/ProjectsHubView.tsx";
import {
  ReplayTimelineView,
  runBelongsToMachine,
} from "../../../../features/replay/ReplayTimelineView.tsx";
import {
  buildFreshTenantSnapshot,
  loadTenantAccountSnapshot,
  saveTenantAccountSnapshot,
} from "../../../../features/shell/accountIsolationStore.ts";
import { CommandPalette, type PaletteCommand } from "../../../../features/shell/CommandPalette.tsx";
import {
  INITIAL_HOST_HEALTH,
  type HostConnectionHealth,
} from "../../../../features/shell/hostHealth.ts";
import { MachineStatusPopover } from "../../../../features/shell/MachineStatusPopover.tsx";
import {
  createDefaultEnvironmentsByMachine,
  executeOrderedStudioHostSync,
  loadEnvironmentsByMachine,
  loadLocalReplayTimelinesByMachine,
  purgeMachineLocalStorage,
  recordLocalReplayTimelineForMachine,
  removeMachineKeysFromMap,
  resolveMachineEnvironment,
  saveEnvironmentsByMachine,
  saveLocalReplayTimelinesByMachine,
  type StudioHostSyncTracker,
} from "../../../../features/shell/machineStateStore.ts";
import {
  INITIAL_PROJECT_FOLDER_SYNC_STATE,
  diffIncomingDiskSnapshot,
  extractRobotIdFromYaml,
  listOfflineModifiedSyncedFiles,
  loadLastSyncedProjectDir,
  loadProjectSyncBaseline,
  reconcileHiyelxV3IntoRobotYaml,
  reconcileInitialProjectSnapshot,
  upsertProjectSyncBaselineFile,
  type ProjectFileConflict,
  type ProjectFolderSyncState,
  type SyncedProjectFilename,
} from "../../../../features/shell/projectFolderSync.ts";
import {
  loadSavedPoses,
  parsePosesYaml,
  persistSavedPoses,
  serializePosesForHost,
  serializePosesYaml,
} from "../../../../features/kinematics/savedPoses.ts";
import { useStudioUiStore, type StudioViewId } from "../../../../features/shell/uiStore.ts";
import { SimulationStageView } from "../../../../features/simulation/SimulationStageView.tsx";
import {
  findEnvironmentTemplate,
  parseEnvironmentYaml,
  serializeEnvironmentYaml,
  type RealToSimHandoff,
  type SharedMotionHandoff,
  type SharedSimulationScene,
} from "../../../../features/simulation/sceneTypes.ts";
import {
  NewMachineModal,
  type CreateMachineInput,
} from "../../../../features/workspace/NewMachineModal.tsx";
import {
  WorkspaceOnboardingModal,
  type CreateWorkspaceInput,
} from "../../../../features/workspace/WorkspaceOnboardingModal.tsx";
import {
  WorkspaceSettingsView,
  type WorkspaceSettingsTab,
} from "../../../../features/workspace/WorkspaceSettingsView.tsx";
import {
  buildWorkspacesAndLocationsFromRemoteSnapshot,
  clearMachinePendingCloudUpsert,
  loadPendingCloudMachineIds,
  markMachinePendingCloudUpsert,
  reconcileRemoteAndLocalMachines,
  type CloudSyncStatus,
} from "../../../../features/workspace/cloudControlPlaneSync.ts";

const queryClient = new QueryClient();

type PrimaryWorkspaceSection = "configure" | "connect" | "operate" | "observe";

const OBSERVE_SUBTABS: readonly {
  readonly id: StudioViewId;
  readonly label: string;
  readonly icon: typeof History;
}[] = [
  { id: "replay", label: "Replay", icon: History },
  { id: "monitor", label: "Monitor", icon: Activity },
];

function configModeForView(view: StudioViewId): MachineConfigMode {
  if (view === "config" || view === "diff") return "code";
  return "builder";
}

function sectionForView(view: StudioViewId): PrimaryWorkspaceSection {
  if (view === "connect") return "connect";
  if (view === "kinematics") return "operate";
  if (
    view === "replay" ||
    view === "monitor" ||
    view === "simulation" ||
    view === "applications" ||
    view === "dev-env"
  ) {
    return "observe";
  }
  return "configure";
}

function nodeKindForCategory(category: BuiltInModelSpec["category"]): StudioNodeKind {
  if (category === "actuator") return "actuator";
  if (category === "service") return "runtime_component";
  return "sensor";
}

function StudioWorkbench() {
  const runtimeEnv = useMemo(() => resolveStudioRuntimeEnv(), []);

  // Fail-closed per-account tenant bootstrap:
  // - Signed-out ("anonymous"): zero projects, zero machines, zero replays mounted.
  // - Local-First ("local"): loads strictly `tenant.local` (or legacy local keys on first upgrade).
  // - Registered cloud/email/Google account ("acct_<userId>"): loads strictly `tenant.<scope>`,
  //   or provisions a clean 0-machine personal workspace so Local-First machines NEVER leak in.
  const initialBootstrap = useMemo(() => {
    const baseWs = loadWorkspacePlatformState(runtimeEnv);
    const scope = baseWs.session.authenticated
      ? resolveAccountStorageScope(baseWs.session.profile)
      : "anonymous";

    if (scope === "anonymous") {
      return {
        workspaceState: {
          ...baseWs,
          machines: {},
          rolloutAudit: [],
        },
        projects: [] as readonly StoredStudioProject[],
        environmentsByMachine: createDefaultEnvironmentsByMachine(),
        localReplayTimelinesByMachine: {} as Readonly<Record<string, readonly ReplayTimeline[]>>,
        customDesigns: [] as readonly LibraryDesignDetail[],
      };
    }

    const existingTenant = loadTenantAccountSnapshot(scope);
    if (existingTenant) {
      return {
        workspaceState: {
          ...baseWs,
          workspaces: existingTenant.workspaces,
          activeWorkspaceId: existingTenant.activeWorkspaceId,
          locations: existingTenant.locations,
          machines: existingTenant.machines,
          fragments: existingTenant.fragments,
          rolloutAudit: existingTenant.rolloutAudit,
          favoriteTemplateIds: existingTenant.favoriteTemplateIds,
          starredCommunityIds: existingTenant.starredCommunityIds,
        },
        projects: existingTenant.projects,
        environmentsByMachine: existingTenant.environmentsByMachine,
        localReplayTimelinesByMachine: existingTenant.localReplayTimelinesByMachine,
        customDesigns: existingTenant.customDesigns,
      };
    }

    if (scope === "local") {
      return {
        workspaceState: baseWs,
        projects: loadProjectLibrary(),
        environmentsByMachine: loadEnvironmentsByMachine(),
        localReplayTimelinesByMachine: loadLocalReplayTimelinesByMachine(),
        customDesigns: loadCustomRobotDesigns(),
      };
    }

    // Authenticated cloud/email/Google account with no isolated tenant snapshot yet:
    // self-heal by starting strictly clean with 0 machines and its own personal workspace.
    const fresh = buildFreshTenantSnapshot(baseWs.session, runtimeEnv);
    saveTenantAccountSnapshot(scope, fresh);
    return {
      workspaceState: {
        ...baseWs,
        onboardingRequired: false,
        workspaces: fresh.workspaces,
        activeWorkspaceId: fresh.activeWorkspaceId,
        locations: fresh.locations,
        machines: fresh.machines,
        fragments: fresh.fragments,
        rolloutAudit: fresh.rolloutAudit,
        favoriteTemplateIds: fresh.favoriteTemplateIds,
        starredCommunityIds: fresh.starredCommunityIds,
      },
      projects: fresh.projects,
      environmentsByMachine: fresh.environmentsByMachine,
      localReplayTimelinesByMachine: fresh.localReplayTimelinesByMachine,
      customDesigns: fresh.customDesigns,
    };
  }, [runtimeEnv]);

  // Persistent per-account project library (strictly isolated per authenticated scope)
  const [projects, setProjects] = useState<readonly StoredStudioProject[]>(
    () => initialBootstrap.projects,
  );
  const initialProject = useMemo(
    () =>
      initialBootstrap.projects.find((p) => p.id === "hiyelx-discobolus-a6") ??
      initialBootstrap.projects[0] ??
      createBlankFallbackProject(),
    [initialBootstrap.projects],
  );

  const [activeProjectId, setActiveProjectId] = useState<string>(initialProject.id);
  const [manifest, setManifest] = useState<ProjectManifest>(initialProject.manifest);
  const [savedRobotYaml, setSavedRobotYaml] = useState<string>(initialProject.robotYaml);
  const [workingRobotYaml, setWorkingRobotYaml] = useState<string>(initialProject.robotYaml);
  const [graph, setGraph] = useState<RobotGraphDocument>(() =>
    parseRobotGraphYaml(initialProject.graphYaml),
  );
  const [savedGraphYaml, setSavedGraphYaml] = useState<string>(() =>
    serializeRobotGraphYaml(parseRobotGraphYaml(initialProject.graphYaml)),
  );
  const [layout, setLayout] = useState<CanvasLayoutDocument>(initialProject.layout);
  const [workflow, setWorkflow] = useState<ApplicationWorkflowDocument>(() => {
    const parsed = validateRobotConfigYaml(initialProject.robotYaml);
    return createStarterWorkflow(parsed.ok ? parsed.config : null);
  });

  // Persistent Workspace, Profile, Workspace Members & Machines state
  const [workspaceState, setWorkspaceState] = useState<WorkspacePlatformState>(
    () => initialBootstrap.workspaceState,
  );
  const controlPlaneRepo = useMemo(() => createControlPlaneRepository(), []);
  const initialCloudTokens = useMemo(() => loadControlPlaneSessionTokens(), []);
  const cloudAccessTokenRef = useRef<string | null>(initialCloudTokens?.accessToken ?? null);
  const cloudRefreshTokenRef = useRef<string | null>(initialCloudTokens?.refreshToken ?? null);
  const defaultTeamIdsByWorkspaceRef = useRef<Readonly<Record<string, string>>>({});
  const [cloudSyncStatus, setCloudSyncStatus] = useState<CloudSyncStatus>(() => ({
    state: "idle",
    message: null,
  }));
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [createWorkspaceOpen, setCreateWorkspaceOpen] = useState(false);
  const [newMachineModalOpen, setNewMachineModalOpen] = useState(false);
  const [newMachineDefaultLocationId, setNewMachineDefaultLocationId] = useState<string>("");
  const [settingsTab, setSettingsTab] = useState<WorkspaceSettingsTab>("general");

  // Vercel / auth.hiyelx.com / app.hiyelx.com path & surface routing state
  const initialRoute = useMemo(
    () =>
      typeof window !== "undefined"
        ? parseStudioLocation(window.location.pathname, window.location.hostname)
        : ({ kind: "root" } as const),
    [],
  );
  const [authScreenMode, setAuthScreenMode] = useState<AuthScreenMode>(
    initialRoute.kind === "register" ? "register" : "signin",
  );
  const [activeLegalDoc, setActiveLegalDoc] = useState<LegalDocKind | null>(
    initialRoute.kind === "legal" ? initialRoute.doc : null,
  );
  const [publicHomeOpen, setPublicHomeOpen] = useState<boolean>(() => {
    if (initialRoute.kind === "home") return true;
    if (
      initialRoute.kind === "root" &&
      typeof window !== "undefined" &&
      shouldShowLandingAtRoot(runtimeEnv.mode, window.location.hostname)
    ) {
      return true;
    }
    return false;
  });
  const [publicCommunityOpen, setPublicCommunityOpen] = useState<boolean>(
    initialRoute.kind === "community" ||
      initialRoute.kind === "developer_profile" ||
      initialRoute.kind === "community_machine",
  );
  const [communitySubView, setCommunitySubView] = useState<CommunitySubView>(() => {
    if (initialRoute.kind === "developer_profile") {
      return { kind: "profile", username: initialRoute.username };
    }
    if (initialRoute.kind === "community_machine") {
      return { kind: "package", username: initialRoute.username, slug: initialRoute.slug };
    }
    return { kind: "explore" };
  });
  const [publishModalMachineId, setPublishModalMachineId] = useState<string | null>(null);

  // Single canonical workspace physics engine & machine identity shared across ALL modules
  const activeWorkspace = useMemo(
    () =>
      workspaceState.workspaces.find((ws) => ws.id === workspaceState.activeWorkspaceId) ??
      workspaceState.workspaces[0]!,
    [workspaceState.activeWorkspaceId, workspaceState.workspaces],
  );
  const workspacePhysicsEngine: PhysicsEngine =
    activeWorkspace.defaultPhysicsEngine === "mujoco" ? "mujoco" : "kinematic";
  const activeMachineRecord = useMemo(
    () => ensureMachineRecordForProject(activeProjectId, workspaceState),
    [activeProjectId, workspaceState],
  );
  const activeMachineId = activeMachineRecord.id;
  const activeMachineIdRef = useRef<string>(activeMachineId);
  activeMachineIdRef.current = activeMachineId;

  const activeLocation = useMemo(
    () => workspaceState.locations.find((loc) => loc.id === activeMachineRecord.locationId) ?? null,
    [activeMachineRecord.locationId, workspaceState.locations],
  );
  const activeLocationBreadcrumb = activeWorkspace.name;

  // Per-Machine Working Environment v2 (strictly isolated per account scope)
  const [environmentsByMachine, setEnvironmentsByMachine] = useState<
    Readonly<Record<string, SharedSimulationScene>>
  >(() => initialBootstrap.environmentsByMachine);
  const workspaceStateRef = useRef(workspaceState);
  workspaceStateRef.current = workspaceState;
  const projectsRef = useRef(projects);
  projectsRef.current = projects;
  const environmentsByMachineRef = useRef(environmentsByMachine);
  environmentsByMachineRef.current = environmentsByMachine;
  const sharedScene: SharedSimulationScene = useMemo(
    () =>
      resolveMachineEnvironment(environmentsByMachine, {
        machineId: activeMachineId,
        projectId: activeProjectId,
        template: manifest.project.template,
      }),
    [activeMachineId, activeProjectId, environmentsByMachine, manifest.project.template],
  );
  function setSharedScene(next: SharedSimulationScene) {
    setEnvironmentsByMachine((prev) => ({
      ...prev,
      [activeMachineId]: next,
    }));
  }

  // Workspace-scoped custom / imported Robot Designs (strictly isolated per account scope)
  const [customDesigns, setCustomDesigns] = useState<readonly LibraryDesignDetail[]>(
    () => initialBootstrap.customDesigns,
  );
  const [localReplayTimelinesByMachine, setLocalReplayTimelinesByMachine] = useState<
    Readonly<Record<string, readonly ReplayTimeline[]>>
  >(() => initialBootstrap.localReplayTimelinesByMachine);
  function handleRegisterCustomDesign(design: LibraryDesignDetail) {
    setCustomDesigns((prev) => upsertCustomRobotDesign(prev, design));
  }

  // Per-Machine Motion Handoffs so switching machines preserves each machine's planned program
  const [motionHandoffsByMachine, setMotionHandoffsByMachine] = useState<
    Readonly<Record<string, SharedMotionHandoff | null>>
  >({});
  const motionHandoff =
    motionHandoffsByMachine[activeMachineId] ?? motionHandoffsByMachine[activeProjectId] ?? null;
  function setMotionHandoffForActive(handoff: SharedMotionHandoff | null) {
    setMotionHandoffsByMachine((prev) => ({
      ...prev,
      [activeMachineId]: handoff,
    }));
  }
  const [realToSimHandoff, setRealToSimHandoff] = useState<RealToSimHandoff | null>(null);
  // Incremented on Save so Motion Lab & 3D Simulation immediately re-sync with saved robot.yaml
  const [savedConfigRevision, setSavedConfigRevision] = useState<number>(0);
  const [builderPanelRequest, setBuilderPanelRequest] = useState<
    | "connection"
    | "environment"
    | "designs"
    | "components"
    | { readonly kind: "component"; readonly componentId: string }
    | null
  >(null);

  function handleOpenPythonConnect() {
    setBuilderPanelRequest(null);
    setActiveView("connect");
  }

  function handleOpenBuilderEnvironment() {
    setBuilderPanelRequest("environment");
    setActiveView("configurator");
  }

  function handleOpenBuilderDesigns() {
    setBuilderPanelRequest("designs");
    setActiveView("configurator");
  }

  function handleOpenBuilderComponents() {
    setBuilderPanelRequest("components");
    setActiveView("configurator");
  }

  function handleOpenBuilderComponent(componentId: string) {
    setBuilderPanelRequest({ kind: "component", componentId });
    setActiveView("configurator");
  }

  // Bounded Undo / Redo History Stack for Robot Builder Flowchart & Config Actions
  interface BuilderHistorySnapshot {
    readonly robotYaml: string;
    readonly graph: RobotGraphDocument;
    readonly folders: readonly { readonly id: string; readonly name: string }[];
    readonly componentFolders: Readonly<Record<string, string>>;
  }
  const [undoStack, setUndoStack] = useState<readonly BuilderHistorySnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<readonly BuilderHistorySnapshot[]>([]);

  // Persist per-account isolated tenant snapshot + global session shell (never leak across accounts!)
  const activeAccountScope = workspaceState.session.authenticated
    ? resolveAccountStorageScope(workspaceState.session.profile)
    : "anonymous";

  useEffect(() => {
    if (workspaceState.session.authenticated) {
      saveWorkspacePlatformState(workspaceState);
    } else {
      // Never leave private machines or workspaces inside the shared session key while signed out.
      saveWorkspacePlatformState({
        ...workspaceState,
        machines: {},
        rolloutAudit: [],
      });
    }
  }, [workspaceState]);

  useEffect(() => {
    if (activeAccountScope === "anonymous") return;
    saveTenantAccountSnapshot(activeAccountScope, {
      workspaces: workspaceState.workspaces,
      activeWorkspaceId: workspaceState.activeWorkspaceId,
      locations: workspaceState.locations,
      machines: workspaceState.machines,
      fragments: workspaceState.fragments,
      rolloutAudit: workspaceState.rolloutAudit,
      favoriteTemplateIds: workspaceState.favoriteTemplateIds ?? [],
      starredCommunityIds: workspaceState.starredCommunityIds ?? [],
      projects,
      environmentsByMachine,
      localReplayTimelinesByMachine,
      customDesigns,
    });
    if (activeAccountScope === "local") {
      saveProjectLibrary(projects);
      saveEnvironmentsByMachine(environmentsByMachine);
      saveCustomRobotDesigns(customDesigns);
      saveLocalReplayTimelinesByMachine(localReplayTimelinesByMachine);
    }
  }, [
    activeAccountScope,
    customDesigns,
    environmentsByMachine,
    localReplayTimelinesByMachine,
    projects,
    workspaceState.activeWorkspaceId,
    workspaceState.favoriteTemplateIds,
    workspaceState.fragments,
    workspaceState.locations,
    workspaceState.machines,
    workspaceState.rolloutAudit,
    workspaceState.starredCommunityIds,
    workspaceState.workspaces,
  ]);

  // Bounded telemetry ring buffer + live 127.0.0.1 SSE connection state (strictly isolated per machine!)
  const telemetryBufferRef = useRef(new TelemetryRingBuffer<TelemetryFrame>(120));
  const gapDetectorRef = useRef(new SequenceGapDetector());
  const apiClientRef = useRef<StudioApiClient | null>(null);
  const streamAbortRef = useRef<AbortController | null>(null);
  const [telemetryFrames, setTelemetryFrames] = useState<readonly TelemetryFrame[]>([]);
  const [diagnosticLogsByMachine, setDiagnosticLogsByMachine] = useState<
    Readonly<Record<string, readonly StructuredLogRecord[]>>
  >({});
  const [streamStatus, setStreamStatus] = useState<StreamConnectionStatus>("disconnected");
  const [connectedOrigin, setConnectedOrigin] = useState<string | null>(null);
  const [hostHealth, setHostHealth] = useState<HostConnectionHealth>(INITIAL_HOST_HEALTH);
  const hostHealthRef = useRef<HostConnectionHealth>(hostHealth);
  hostHealthRef.current = hostHealth;
  const [activeCapabilityToken, setActiveCapabilityToken] = useState<string | null>(null);
  const [lastLaunchUrl, setLastLaunchUrl] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    try {
      return window.sessionStorage.getItem("hiyelx:last-studio-launch-url");
    } catch {
      return null;
    }
  });
  const [liveExternalState, setLiveExternalState] = useState<LiveMachineState | null>(null);
  const [liveMachineSamplesByMachine, setLiveMachineSamplesByMachine] = useState<
    Readonly<Record<string, readonly LiveMachineTelemetrySample[]>>
  >({});
  const liveSampleSeqRef = useRef(0);
  const lastLiveSampleRef = useRef<{
    readonly timestampMs: number;
    readonly jointsDeg: Readonly<Record<string, number>>;
  } | null>(null);
  const lastAutoDiagCmdRevRef = useRef(-1);
  const hostSyncTrackerRef = useRef<StudioHostSyncTracker>({
    configKey: null,
    envKey: null,
    posesKey: null,
  });
  const lastSyncedMachineIdRef = useRef<string | null>(null);
  const [liveSessions, setLiveSessions] = useState<readonly string[]>([]);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [liveHistoryRuns, setLiveHistoryRuns] = useState<readonly ReplayRunSummary[]>([]);
  const [liveReplayTimeline, setLiveReplayTimeline] = useState<ReplayTimeline | null>(null);
  const [liveReplayLoading, setLiveReplayLoading] = useState<boolean>(false);
  const [liveReplayError, setLiveReplayError] = useState<string | null>(null);
  const [observeProof, setObserveProof] = useState<ObserveProofResponse | null>(null);
  const [localHilReports, setLocalHilReports] = useState<readonly HilComparisonReport[]>([]);
  const [pendingObserveRunId, setPendingObserveRunId] = useState<string | null>(null);
  const [forgeKernelStatus, setForgeKernelStatus] = useState<ForgeKernelStatus | null>(null);
  const [projectSyncState, setProjectSyncState] = useState<ProjectFolderSyncState>(
    INITIAL_PROJECT_FOLDER_SYNC_STATE,
  );
  const projectSyncStateRef = useRef<ProjectFolderSyncState>(projectSyncState);
  projectSyncStateRef.current = projectSyncState;
  const [projectRunStatus, setProjectRunStatus] = useState<ProjectRunStatus | null>(null);
  const [workspaceCustomFiles, setWorkspaceCustomFiles] = useState<WorkspaceCustomFileMap>(() =>
    loadWorkspaceCustomFiles(activeMachineId),
  );
  const workspaceCustomFilesRef = useRef<WorkspaceCustomFileMap>(workspaceCustomFiles);
  workspaceCustomFilesRef.current = workspaceCustomFiles;
  const [saveToastMessage, setSaveToastMessage] = useState<string | null>(null);
  const saveToastTimerRef = useRef<number | null>(null);
  const [posesExternalRevision, setPosesExternalRevision] = useState(0);
  const [posesLocalRevision, setPosesLocalRevision] = useState(0);
  const knownProjectShaRef = useRef<Partial<Record<SyncedProjectFilename, string | null>>>({});
  const lastSyncedProjectContentRef = useRef<Partial<Record<SyncedProjectFilename, string | null>>>(
    {},
  );
  const projectSyncReadyRef = useRef(false);
  const [projectSyncInitCompleted, setProjectSyncInitCompleted] = useState(false);
  const graphRef = useRef(graph);
  graphRef.current = graph;
  const manifestRef = useRef(manifest);
  manifestRef.current = manifest;
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  const workingRobotYamlRef = useRef(workingRobotYaml);
  workingRobotYamlRef.current = workingRobotYaml;
  const sharedSceneRef = useRef(sharedScene);
  sharedSceneRef.current = sharedScene;
  const effectiveRobotConfigRef = useRef<RobotConfig | null>(null);
  const compiledYamlV3Ref = useRef<string>("");
  const suppressNextHiyelxPushRef = useRef(false);
  const customDesignsRef = useRef(customDesigns);
  customDesignsRef.current = customDesigns;
  const activeMachineRecordRef = useRef(activeMachineRecord);
  activeMachineRecordRef.current = activeMachineRecord;
  const activeProjectIdRef = useRef(activeProjectId);
  activeProjectIdRef.current = activeProjectId;

  function resolveActivePoseChainContext() {
    const cfg = effectiveRobotConfigRef.current;
    if (!cfg) return null;
    const design = resolveRobotDesignForConfig(cfg, customDesignsRef.current);
    const chain = buildKinematicChainFromRobotConfig(cfg, design);
    if (!chain) return null;
    const archetype = resolveChainArchetype(chain);
    const legacyPoseKeys = [
      cfg.robot.id,
      activeMachineRecordRef.current.name,
      activeProjectIdRef.current,
    ].filter((k): k is string => Boolean(k && k.trim()));
    return { chain, archetype, legacyPoseKeys };
  }

  function readCurrentPosesYamlForActiveMachine(): string | null {
    const ctx = resolveActivePoseChainContext();
    if (!ctx) return null;
    const poses = loadSavedPoses(
      activeMachineIdRef.current,
      ctx.chain,
      ctx.archetype,
      ctx.legacyPoseKeys,
    );
    return serializePosesYaml(poses);
  }

  /**
   * Atomically applies a validated `robot.yaml` pulled from the local IDE folder into
   * working state, saved state, Builder graph, active ref (for chained poses.yaml pulls),
   * and persisted `projects[]` storage so reloads & machine switches never lose IDE edits.
   */
  function applyIncomingRobotYamlFromIde(nextYaml: string): boolean {
    const parsed = validateRobotConfigYaml(nextYaml);
    if (!parsed.ok) return false;
    effectiveRobotConfigRef.current = parsed.config;
    workingRobotYamlRef.current = nextYaml;
    const reconciled = reconcileGraphFromComponents(
      graphRef.current,
      layoutRef.current.positions,
      parsed.config.components,
    );
    const nextGraphYaml = serializeRobotGraphYaml(reconciled.graph);
    const nextLayout: CanvasLayoutDocument = {
      schema_version: "1",
      positions: reconciled.positions,
    };
    handleYamlChange(nextYaml);
    setSavedRobotYaml(nextYaml);
    setSavedGraphYaml(nextGraphYaml);
    setSavedConfigRevision((prev) => prev + 1);
    const targetProjectId = activeProjectIdRef.current;
    setProjects((prev) =>
      prev.map((item) =>
        item.id === targetProjectId
          ? {
              ...item,
              manifest: {
                ...manifestRef.current,
                project: {
                  ...manifestRef.current.project,
                  name: parsed.config.robot.name || manifestRef.current.project.name,
                },
              },
              robotYaml: nextYaml,
              graphYaml: nextGraphYaml,
              layout: nextLayout,
              updatedAt: new Date().toISOString(),
            }
          : item,
      ),
    );
    return true;
  }

  function recordProjectSyncBaseline(
    projectDirName: string | null | undefined,
    filename: SyncedProjectFilename,
    sha256: string | null | undefined,
    content: string | null | undefined,
  ): void {
    if (!projectDirName || !sha256 || content === null || content === undefined) return;
    upsertProjectSyncBaselineFile(
      activeMachineIdRef.current,
      projectDirName,
      filename,
      sha256,
      content,
    );
  }

  const activeDiagnosticLogs = diagnosticLogsByMachine[activeMachineId] ?? [];
  const activeLiveMachineSamples = liveMachineSamplesByMachine[activeMachineId] ?? [];
  const activeLocalReplayTimelines = localReplayTimelinesByMachine[activeMachineId] ?? [];

  function appendDiagnosticLog(record: StructuredLogRecord, machineId = activeMachineIdRef.current) {
    setDiagnosticLogsByMachine((prev) => ({
      ...prev,
      [machineId]: [record, ...(prev[machineId] ?? [])].slice(0, 200),
    }));
  }

  function clearActiveDiagnosticLogs() {
    setDiagnosticLogsByMachine((prev) => ({
      ...prev,
      [activeMachineId]: [],
    }));
  }

  // Local replays are persisted inside the unified per-account tenant persistence effect above.

  // Reset per-sample velocity derivatives & auto-diag revision cursor when switching machines
  useEffect(() => {
    lastLiveSampleRef.current = null;
    lastAutoDiagCmdRevRef.current = -1;
    setPendingObserveRunId(null);
  }, [activeMachineId]);

  // Auto-connect when launched directly by `hiyelx studio --web` at 127.0.0.1:<port>/app/#capability=...
  useEffect(() => {
    if (
      typeof window !== "undefined" &&
      window.location.hash.startsWith("#capability=") &&
      /^http:\/\/127\.0\.0\.1:[0-9]+$/.test(window.location.origin)
    ) {
      const bootstrapUrl = `${window.location.origin}${window.location.pathname}${window.location.hash}`;
      try {
        window.history.replaceState(null, "", window.location.pathname);
      } catch {
        // Ignore history restrictions in sandboxed environments.
      }
      void handleConnectLaunchUrl(bootstrapUrl);
    }
    return () => {
      streamAbortRef.current?.abort();
      apiClientRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Transient UI state lives exclusively in Zustand.
  const activeView = useStudioUiStore((s) => s.activeView);
  const activeProfile = useStudioUiStore((s) => s.activeProfile);
  const selectedNodeId = useStudioUiStore((s) => s.selectedNodeId);
  const commandPaletteOpen = useStudioUiStore((s) => s.commandPaletteOpen);
  const setActiveView = useStudioUiStore((s) => s.setActiveView);
  const setActiveProfile = useStudioUiStore((s) => s.setActiveProfile);
  const setSelectedNodeId = useStudioUiStore((s) => s.setSelectedNodeId);
  const setCommandPaletteOpen = useStudioUiStore((s) => s.setCommandPaletteOpen);

  const validation = useMemo(() => validateRobotConfigYaml(workingRobotYaml), [workingRobotYaml]);
  const savedValidation = useMemo(() => validateRobotConfigYaml(savedRobotYaml), [savedRobotYaml]);
  const dagValidation = useMemo(() => validateDependencyDag(graph), [graph]);
  // Preserve 3D preview continuity across Operate / Connect / Observe even while the user
  // is mid-edit with a temporary YAML error by falling back to the last valid saved config.
  const effectiveRobotConfig: RobotConfig | null = validation.ok
    ? validation.config
    : savedValidation.ok
      ? savedValidation.config
      : null;
  effectiveRobotConfigRef.current = effectiveRobotConfig;
  const previewFallbackToSaved = !validation.ok && savedValidation.ok;

  // Single authoritative, ordered, debounced StudioHost sync pipeline:
  //   1. sync_config (canonical activeMachineId) -> 2. sync_environment -> 3. sync_named_poses
  // Waits until initial IDE project folder reconciliation (`projectSyncInitCompleted`) finishes so
  // Studio NEVER overwrites disk-backed StudioHost state with stale browser state on reconnect.
  useEffect(() => {
    const client = apiClientRef.current;
    if (
      !client ||
      !connectedOrigin ||
      !projectSyncInitCompleted ||
      !validation.ok ||
      !dagValidation.ok
    ) {
      if (!connectedOrigin) {
        hostSyncTrackerRef.current = { configKey: null, envKey: null, posesKey: null };
        lastSyncedMachineIdRef.current = null;
      }
      return;
    }
    const config = validation.config;
    const resolvedDesign = resolveRobotDesignForConfig(config, customDesigns);
    const activeChain = buildKinematicChainFromRobotConfig(config, resolvedDesign);
    const archetype = activeChain ? resolveChainArchetype(activeChain) : "arm";
    const legacyPoseKeys = [config.robot.id, activeMachineRecord.name, activeProjectId].filter(
      (k): k is string => Boolean(k && k.trim()),
    );

    const switchedMachineOrFresh =
      lastSyncedMachineIdRef.current !== activeMachineId ||
      hostSyncTrackerRef.current.configKey === null;
    const delayMs = switchedMachineOrFresh ? 0 : 120;
    let cancelled = false;

    const runSync = () => {
      if (cancelled) return;
      lastSyncedMachineIdRef.current = activeMachineId;
      void executeOrderedStudioHostSync(
        {
          client,
          machineId: activeMachineId,
          machineName: activeMachineRecord.name || config.robot.name || manifest.project.name,
          robotYaml: workingRobotYaml,
          robotConfig: config,
          chain: activeChain,
          archetype,
          sharedScene,
          legacyPoseKeys,
        },
        hostSyncTrackerRef.current,
        () => cancelled,
      );
    };

    if (delayMs === 0) {
      runSync();
      return () => {
        cancelled = true;
      };
    }
    const timer = window.setTimeout(runSync, delayMs);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    activeCapabilityToken,
    activeMachineId,
    activeMachineRecord.name,
    activeProjectId,
    connectedOrigin,
    customDesigns,
    dagValidation.ok,
    manifest.project.name,
    projectSyncInitCompleted,
    sharedScene,
    validation,
    workingRobotYaml,
  ]);

  // High-frequency single-flight loopback sync (25 Hz / 40 ms) so streamed Python SDK trajectories
  // glide smoothly in Operate, while throttling health pill updates to 500 ms to avoid idle churn.
  useEffect(() => {
    const client = apiClientRef.current;
    if (!client || !connectedOrigin) return;
    let cancelled = false;
    let inFlight = false;
    let lastCommandRev = -1;
    let lastRevision = -1;
    let lastHealthPushMs = 0;
    let consecutiveFailures = 0;
    const poll = async () => {
      if (cancelled || inFlight) return;
      inFlight = true;
      const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
      try {
        const snapshot = await client.fetchMachineState();
        if (cancelled) return;
        const nowMs = typeof performance !== "undefined" ? performance.now() : Date.now();
        const rtt = Math.max(1, Math.round(nowMs - t0));
        consecutiveFailures = 0;
        if (lastHealthPushMs === 0 || nowMs - lastHealthPushMs >= 500) {
          lastHealthPushMs = nowMs;
          setHostHealth((prev) => ({
            ...prev,
            status: "online",
            latencyMs: rtt,
            lastCheckedAt: new Date().toISOString(),
          }));
        }
        if (snapshot.command_revision !== lastCommandRev || snapshot.revision !== lastRevision) {
          lastCommandRev = snapshot.command_revision;
          lastRevision = snapshot.revision;
          setLiveExternalState(snapshot);
        }
      } catch (err) {
        if (cancelled) return;
        // Older host returning 404/422 on /api/v1/machine/state may still be alive on /api/v1/meta;
        // never swallow 401/403 (stale capability token after StudioHost restart).
        if (err instanceof StudioApiError && (err.status === 404 || err.status === 422)) {
          return;
        }
        consecutiveFailures += 1;
        if (consecutiveFailures >= 6) {
          streamAbortRef.current?.abort();
          streamAbortRef.current = null;
          apiClientRef.current = null;
          hostSyncTrackerRef.current = { configKey: null, envKey: null, posesKey: null };
          lastSyncedMachineIdRef.current = null;
          setConnectedOrigin(null);
          setActiveCapabilityToken(null);
          setLiveExternalState(null);
          setLiveSessions([]);
          setStreamStatus("disconnected");
          setHostHealth((prev) => ({
            ...prev,
            status: "offline",
            latencyMs: null,
            lastCheckedAt: new Date().toISOString(),
          }));
          setConnectionError(
            err instanceof StudioApiError && err.status === 403
              ? "StudioHost capability token rejected (403). Paste the latest launch_url from your terminal."
              : "Lost connection to local StudioHost (heartbeat timed out).",
          );
        } else {
          setHostHealth((prev) => ({
            ...prev,
            status: "reconnecting",
            lastCheckedAt: new Date().toISOString(),
          }));
        }
      } finally {
        inFlight = false;
      }
    };
    void poll();
    const timer = window.setInterval(() => {
      void poll();
    }, 40);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [connectedOrigin, activeCapabilityToken]);

  // ADR 0011 Phase A+B + 3-Way Online/Offline Reconciliation:
  // Reconciles `robot.yaml`, `environment.yaml`, `poses.yaml`, and `hiyelx.yaml` on connect using
  // the persisted per-(machine, folder) baseline:
  // - Only IDE changed offline -> auto-pulls IDE -> Studio (and persists to localStorage!)
  // - Only Studio changed offline -> auto-pushes Studio -> IDE (CAS expected_sha256 guarded!)
  // - Both changed offline (or first-time differing folder) -> fail-closed conflict banner (NEVER wipes!)
  // Also polls disk every 1.2s for live IDE edits plus discovered `routes/*.yaml` and `scenes/*.py`.
  useEffect(() => {
    const client = apiClientRef.current;
    if (!client || !connectedOrigin) {
      projectSyncReadyRef.current = false;
      setProjectSyncInitCompleted(false);
      knownProjectShaRef.current = {};
      lastSyncedProjectContentRef.current = {};
      setProjectSyncState(INITIAL_PROJECT_FOLDER_SYNC_STATE);
      setProjectRunStatus(null);
      return;
    }

    let cancelled = false;
    let pollInFlight = false;
    projectSyncReadyRef.current = false;
    setProjectSyncInitCompleted(false);
    knownProjectShaRef.current = {};
    lastSyncedProjectContentRef.current = {};

    const initializeProjectSync = async () => {
      let snapshot;
      try {
        snapshot = await client.fetchProjectFiles();
      } catch {
        // Older StudioHost without /api/v1/project/files stays cleanly disabled.
        if (!cancelled) {
          setProjectSyncState(INITIAL_PROJECT_FOLDER_SYNC_STATE);
          setProjectRunStatus(null);
          setProjectSyncInitCompleted(true);
        }
        return;
      }
      if (cancelled) return;
      if (!snapshot.enabled) {
        setProjectSyncState(INITIAL_PROJECT_FOLDER_SYNC_STATE);
        setProjectRunStatus(null);
        setProjectSyncInitCompleted(true);
        return;
      }

      const dirName = snapshot.project_dir_name;
      const persistedBaseline = dirName
        ? loadProjectSyncBaseline(activeMachineIdRef.current, dirName)
        : null;

      const currentRobotYaml = workingRobotYamlRef.current;
      const currentRobotValid = validateRobotConfigYaml(currentRobotYaml).ok;
      const currentEnvYaml = serializeEnvironmentYaml(sharedSceneRef.current);
      const currentPosesYaml = readCurrentPosesYamlForActiveMachine();
      const currentHiyelxYaml = compiledYamlV3Ref.current.trim()
        ? compiledYamlV3Ref.current
        : null;
      const studioContents: Record<SyncedProjectFilename, string | null> = {
        "robot.yaml": currentRobotValid ? currentRobotYaml : null,
        "environment.yaml": currentEnvYaml,
        "poses.yaml": currentPosesYaml,
        "hiyelx.yaml": currentHiyelxYaml,
      };

      // Guard against accidentally attaching StudioHost running in a different robot's folder
      let mismatchWarning: string | null = null;
      const diskRobotEntry = snapshot.files["robot.yaml"];
      if (!persistedBaseline && diskRobotEntry?.exists && diskRobotEntry.content) {
        const diskRobotId = extractRobotIdFromYaml(diskRobotEntry.content);
        const studioRobotId = extractRobotIdFromYaml(currentRobotYaml);
        if (
          diskRobotId &&
          studioRobotId &&
          diskRobotId.toLowerCase() !== studioRobotId.toLowerCase()
        ) {
          mismatchWarning = `Connected folder "${dirName ?? "project"}/" contains robot.id="${diskRobotId}", while active Studio machine has robot.id="${studioRobotId}". Choose whether to load IDE files into Studio or verify the folder.`;
        }
      }

      const decisions = reconcileInitialProjectSnapshot(
        snapshot,
        studioContents,
        mismatchWarning ? null : persistedBaseline,
      );
      const conflicts: ProjectFileConflict[] = [];
      const initDiskErrors: Record<string, string> = {};
      const pulledFiles: SyncedProjectFilename[] = [];
      const pushedFiles: string[] = [];
      let robotChangedByReconcile: "pulled" | "pushed" | null = null;
      let latestSnapshot = snapshot;

      for (const decision of decisions) {
        if (cancelled) return;
        if (decision.kind === "in_sync") {
          knownProjectShaRef.current[decision.filename] = decision.sha256;
          lastSyncedProjectContentRef.current[decision.filename] =
            studioContents[decision.filename];
          recordProjectSyncBaseline(
            dirName,
            decision.filename,
            decision.sha256,
            studioContents[decision.filename],
          );
        } else if (decision.kind === "pull_from_ide") {
          if (decision.filename === "robot.yaml") {
            const parsed = validateRobotConfigYaml(decision.content);
            if (!parsed.ok) {
              initDiskErrors["robot.yaml"] =
                parsed.diagnostics[0]?.message ?? "IDE robot.yaml has validation errors.";
              conflicts.push({
                filename: "robot.yaml",
                diskContent: decision.content,
                diskSha256: decision.sha256,
                diskValid: false,
                diskError: initDiskErrors["robot.yaml"],
                reason: "disk_invalid",
              });
              continue;
            }
            applyIncomingRobotYamlFromIde(decision.content);
            knownProjectShaRef.current["robot.yaml"] = decision.sha256;
            lastSyncedProjectContentRef.current["robot.yaml"] = decision.content;
            recordProjectSyncBaseline(dirName, "robot.yaml", decision.sha256, decision.content);
            robotChangedByReconcile = "pulled";
            pulledFiles.push("robot.yaml");
          } else if (decision.filename === "environment.yaml") {
            const parsedEnv = parseEnvironmentYaml(decision.content);
            if (!parsedEnv.ok) {
              initDiskErrors["environment.yaml"] = parsedEnv.error;
              conflicts.push({
                filename: "environment.yaml",
                diskContent: decision.content,
                diskSha256: decision.sha256,
                diskValid: false,
                diskError: parsedEnv.error,
                reason: "disk_invalid",
              });
              continue;
            }
            const normalizedEnv = serializeEnvironmentYaml(parsedEnv.scene);
            setSharedScene(parsedEnv.scene);
            knownProjectShaRef.current["environment.yaml"] = decision.sha256;
            lastSyncedProjectContentRef.current["environment.yaml"] = normalizedEnv;
            recordProjectSyncBaseline(dirName, "environment.yaml", decision.sha256, normalizedEnv);
            pulledFiles.push("environment.yaml");
          } else if (decision.filename === "poses.yaml") {
            const ctx = resolveActivePoseChainContext();
            if (!ctx) {
              conflicts.push({
                filename: "poses.yaml",
                diskContent: decision.content,
                diskSha256: decision.sha256,
                diskValid: true,
                diskError: null,
                reason: "diverged_initial",
              });
              continue;
            }
            const parsedPoses = parsePosesYaml(decision.content, ctx.chain, ctx.archetype);
            if (!parsedPoses.ok) {
              initDiskErrors["poses.yaml"] = parsedPoses.error;
              conflicts.push({
                filename: "poses.yaml",
                diskContent: decision.content,
                diskSha256: decision.sha256,
                diskValid: false,
                diskError: parsedPoses.error,
                reason: "disk_invalid",
              });
              continue;
            }
            const normalizedPoses = serializePosesYaml(parsedPoses.poses);
            persistSavedPoses(activeMachineIdRef.current, parsedPoses.poses);
            setPosesExternalRevision((prev) => prev + 1);
            knownProjectShaRef.current["poses.yaml"] = decision.sha256;
            lastSyncedProjectContentRef.current["poses.yaml"] = normalizedPoses;
            recordProjectSyncBaseline(dirName, "poses.yaml", decision.sha256, normalizedPoses);
            pulledFiles.push("poses.yaml");
          } else if (decision.filename === "hiyelx.yaml") {
            if (robotChangedByReconcile === "pulled") {
              // robot.yaml was just pulled from IDE; let compiled v3 catch up cleanly without conflict
              knownProjectShaRef.current["hiyelx.yaml"] = decision.sha256;
              lastSyncedProjectContentRef.current["hiyelx.yaml"] = decision.content;
              recordProjectSyncBaseline(dirName, "hiyelx.yaml", decision.sha256, decision.content);
              continue;
            }
            const projected = reconcileHiyelxV3IntoRobotYaml(
              decision.content,
              workingRobotYamlRef.current,
            );
            if (!projected.ok) {
              initDiskErrors["hiyelx.yaml"] = projected.error;
              conflicts.push({
                filename: "hiyelx.yaml",
                diskContent: decision.content,
                diskSha256: decision.sha256,
                diskValid: false,
                diskError: projected.error,
                reason: "disk_invalid",
              });
              continue;
            }
            suppressNextHiyelxPushRef.current = true;
            applyIncomingRobotYamlFromIde(projected.robotYaml);
            knownProjectShaRef.current["hiyelx.yaml"] = decision.sha256;
            lastSyncedProjectContentRef.current["hiyelx.yaml"] = decision.content;
            recordProjectSyncBaseline(dirName, "hiyelx.yaml", decision.sha256, decision.content);
            pulledFiles.push("hiyelx.yaml");
          }
        } else if (decision.kind === "push_to_ide") {
          const content = studioContents[decision.filename];
          if (content === null) continue;
          try {
            const writeSnap = await client.writeProjectFile({
              filename: decision.filename,
              content,
              expected_sha256: decision.expectedSha256 ?? null,
              overwrite: true,
            });
            if (cancelled) return;
            latestSnapshot = writeSnap;
            const nextSha =
              writeSnap.written_file?.sha256 ?? writeSnap.files[decision.filename]?.sha256 ?? null;
            knownProjectShaRef.current[decision.filename] = nextSha;
            lastSyncedProjectContentRef.current[decision.filename] = content;
            recordProjectSyncBaseline(dirName, decision.filename, nextSha, content);
            if (decision.filename === "robot.yaml") robotChangedByReconcile = "pushed";
            pushedFiles.push(decision.filename);
          } catch (err) {
            if (cancelled) return;
            if (err instanceof StudioApiError && err.status === 409) {
              const diskEntry = latestSnapshot.files[decision.filename];
              conflicts.push({
                filename: decision.filename,
                diskContent: diskEntry?.content ?? "",
                diskSha256: diskEntry?.sha256 ?? "",
                diskValid: diskEntry?.valid ?? false,
                diskError: diskEntry?.error ?? null,
                reason: "concurrent_write",
              });
            }
          }
        } else if (decision.kind === "conflict") {
          // If robot.yaml was just pulled from IDE, avoid a spurious derived hiyelx.yaml conflict
          if (
            decision.conflict.filename === "hiyelx.yaml" &&
            robotChangedByReconcile === "pulled" &&
            decision.conflict.reason !== "both_modified"
          ) {
            knownProjectShaRef.current["hiyelx.yaml"] = decision.conflict.diskSha256;
            lastSyncedProjectContentRef.current["hiyelx.yaml"] = decision.conflict.diskContent;
            continue;
          }
          conflicts.push(decision.conflict);
        }
      }

      // Push Studio-authored local routes/*.yaml & scenes/*.py that do not yet exist on disk
      // (never silently overwrites existing files on disk — overwrite: false).
      if (!mismatchWarning) {
        const existingRoutePaths = new Set(latestSnapshot.routes.map((r) => r.path));
        const existingScenePaths = new Set(latestSnapshot.scenes.map((s) => s.file));
        for (const localFile of Object.values(workspaceCustomFilesRef.current)) {
          if (cancelled) return;
          if (
            (localFile.kind === "route" && existingRoutePaths.has(localFile.path)) ||
            (localFile.kind === "scene" && existingScenePaths.has(localFile.path))
          ) {
            continue;
          }
          try {
            const writeSnap = await client.writeProjectFile({
              filename: localFile.path,
              content: localFile.content,
              overwrite: false,
            });
            if (cancelled) return;
            latestSnapshot = writeSnap;
            pushedFiles.push(localFile.path);
          } catch {
            // Ignore file_exists or validation rejection cleanly without blocking sync init.
          }
        }
      }

      try {
        const runSnap = await client.fetchProjectRunStatus();
        if (!cancelled) setProjectRunStatus(runSnap);
      } catch {
        // Ignore if host is an older Phase A build without /api/v1/project/run.
      }

      if (cancelled) return;
      projectSyncReadyRef.current = true;
      setProjectSyncInitCompleted(true);

      const lastSyncedFile =
        pulledFiles[pulledFiles.length - 1] ?? pushedFiles[pushedFiles.length - 1] ?? null;
      const lastDirection: "ide_to_studio" | "studio_to_ide" | null =
        pulledFiles.length > 0
          ? "ide_to_studio"
          : pushedFiles.length > 0
            ? "studio_to_ide"
            : null;

      setProjectSyncState({
        enabled: true,
        projectDirName: latestSnapshot.project_dir_name,
        status: conflicts.length > 0 ? "conflict" : "synced",
        lastDirection,
        lastSyncedFile,
        lastSyncedAt: lastSyncedFile ? new Date().toISOString() : null,
        conflicts,
        diskErrors: initDiskErrors,
        routes: latestSnapshot.routes,
        scenes: latestSnapshot.scenes,
        mismatchWarning,
      });

      if (conflicts.length > 0) {
        flashSaveToast(
          `Sync review needed (${conflicts.length} file${conflicts.length === 1 ? "" : "s"}) in ${dirName ?? "IDE"}/`,
        );
      } else if (pulledFiles.length > 0 && pushedFiles.length > 0) {
        flashSaveToast(
          `Synced IDE ↔ Studio (${pulledFiles.length} pulled, ${pushedFiles.length} pushed)`,
        );
      } else if (pulledFiles.length > 0) {
        flashSaveToast(`Pulled IDE updates → Studio (${pulledFiles.join(", ")})`);
      } else if (pushedFiles.length > 0) {
        flashSaveToast(`Synced Studio → ${dirName ?? "IDE"}/ (${pushedFiles.join(", ")})`);
      }
    };

    const pollDiskForIdeEdits = async () => {
      if (cancelled || pollInFlight || !projectSyncReadyRef.current) return;
      if (!projectSyncStateRef.current.enabled) return;
      pollInFlight = true;
      try {
        const snap = await client.fetchProjectFiles();
        if (cancelled || !snap.enabled) return;
        const dirName = snap.project_dir_name;
        const conflictedNames = new Set(
          projectSyncStateRef.current.conflicts.map((c) => c.filename),
        );
        const changes = diffIncomingDiskSnapshot(
          snap,
          knownProjectShaRef.current,
          conflictedNames,
        );
        const routesKeyPrev = JSON.stringify(projectSyncStateRef.current.routes);
        const scenesKeyPrev = JSON.stringify(projectSyncStateRef.current.scenes);
        const discoveryChanged =
          JSON.stringify(snap.routes) !== routesKeyPrev ||
          JSON.stringify(snap.scenes) !== scenesKeyPrev;
        if (changes.length === 0 && !discoveryChanged) return;

        let appliedFile: string | null = null;
        const nextDiskErrors: Record<string, string> = {
          ...projectSyncStateRef.current.diskErrors,
        };

        for (const change of changes) {
          if (change.kind === "disk_invalid") {
            nextDiskErrors[change.filename] = change.error;
            continue;
          }
          delete nextDiskErrors[change.filename];
          if (change.filename === "robot.yaml") {
            const parsed = validateRobotConfigYaml(change.content);
            if (!parsed.ok) {
              nextDiskErrors["robot.yaml"] = parsed.diagnostics[0]?.message ?? "Invalid robot.yaml.";
              continue;
            }
            knownProjectShaRef.current["robot.yaml"] = change.sha256;
            lastSyncedProjectContentRef.current["robot.yaml"] = change.content;
            applyIncomingRobotYamlFromIde(change.content);
            recordProjectSyncBaseline(dirName, "robot.yaml", change.sha256, change.content);
            appliedFile = "robot.yaml";
          } else if (change.filename === "environment.yaml") {
            const parsedEnv = parseEnvironmentYaml(change.content);
            if (!parsedEnv.ok) {
              nextDiskErrors["environment.yaml"] = parsedEnv.error;
              continue;
            }
            const normalizedEnv = serializeEnvironmentYaml(parsedEnv.scene);
            knownProjectShaRef.current["environment.yaml"] = change.sha256;
            lastSyncedProjectContentRef.current["environment.yaml"] = normalizedEnv;
            setSharedScene(parsedEnv.scene);
            recordProjectSyncBaseline(dirName, "environment.yaml", change.sha256, normalizedEnv);
            appliedFile = "environment.yaml";
          } else if (change.filename === "poses.yaml") {
            const ctx = resolveActivePoseChainContext();
            if (!ctx) continue;
            const parsedPoses = parsePosesYaml(change.content, ctx.chain, ctx.archetype);
            if (!parsedPoses.ok) {
              nextDiskErrors["poses.yaml"] = parsedPoses.error;
              continue;
            }
            const normalizedPoses = serializePosesYaml(parsedPoses.poses);
            knownProjectShaRef.current["poses.yaml"] = change.sha256;
            lastSyncedProjectContentRef.current["poses.yaml"] = normalizedPoses;
            persistSavedPoses(activeMachineIdRef.current, parsedPoses.poses);
            setPosesExternalRevision((prev) => prev + 1);
            recordProjectSyncBaseline(dirName, "poses.yaml", change.sha256, normalizedPoses);
            void client
              .sendMachineCommand({
                action: "sync_named_poses",
                poses: serializePosesForHost(parsedPoses.poses),
              })
              .catch(() => {});
            appliedFile = "poses.yaml";
          } else if (change.filename === "hiyelx.yaml") {
            const projected = reconcileHiyelxV3IntoRobotYaml(
              change.content,
              workingRobotYamlRef.current,
            );
            if (!projected.ok) {
              nextDiskErrors["hiyelx.yaml"] = projected.error;
              continue;
            }
            knownProjectShaRef.current["hiyelx.yaml"] = change.sha256;
            lastSyncedProjectContentRef.current["hiyelx.yaml"] = change.content;
            suppressNextHiyelxPushRef.current = true;
            applyIncomingRobotYamlFromIde(projected.robotYaml);
            recordProjectSyncBaseline(dirName, "hiyelx.yaml", change.sha256, change.content);
            appliedFile = "hiyelx.yaml";
          }
        }

        setProjectSyncState((prev) => ({
          ...prev,
          status: prev.conflicts.length > 0 ? "conflict" : "synced",
          lastDirection: appliedFile ? "ide_to_studio" : prev.lastDirection,
          lastSyncedFile: appliedFile ?? prev.lastSyncedFile,
          lastSyncedAt: appliedFile ? new Date().toISOString() : prev.lastSyncedAt,
          diskErrors: nextDiskErrors,
          routes: snap.routes,
          scenes: snap.scenes,
        }));
      } catch {
        // Ignore transient poll errors; 25 Hz machine heartbeat owns disconnect detection.
      } finally {
        pollInFlight = false;
      }
    };

    void initializeProjectSync();
    const timer = window.setInterval(() => {
      void pollDiskForIdeEdits();
    }, 1200);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connectedOrigin, activeCapabilityToken, activeMachineId]);

  // Poll active project scene/route run status at 350ms while running so Operate stays live.
  useEffect(() => {
    const client = apiClientRef.current;
    if (!client || !connectedOrigin || projectRunStatus?.status !== "running") return;
    let cancelled = false;
    let inFlight = false;
    const pollRun = async () => {
      if (cancelled || inFlight) return;
      inFlight = true;
      try {
        const snap = await client.fetchProjectRunStatus();
        if (!cancelled) setProjectRunStatus(snap);
      } catch {
        // Ignore transient poll error.
      } finally {
        inFlight = false;
      }
    };
    const timer = window.setInterval(() => {
      void pollRun();
    }, 350);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [connectedOrigin, projectRunStatus?.status]);

  // ADR 0011 Phase A+B: Debounced Studio -> IDE auto-write for Configure, Working Environment & Saved Poses.
  useEffect(() => {
    const client = apiClientRef.current;
    if (
      !client ||
      !connectedOrigin ||
      !projectSyncState.enabled ||
      !projectSyncReadyRef.current
    ) {
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(() => {
      const pushChangedFiles = async () => {
        const conflicted = new Set(projectSyncStateRef.current.conflicts.map((c) => c.filename));
        const candidates: Array<{
          readonly filename: SyncedProjectFilename;
          readonly content: string;
        }> = [];

        if (validation.ok && !conflicted.has("robot.yaml")) {
          const prevRobot = lastSyncedProjectContentRef.current["robot.yaml"] ?? "";
          if (workingRobotYaml.trim() !== prevRobot.trim()) {
            candidates.push({ filename: "robot.yaml", content: workingRobotYaml });
          }
        }
        if (!conflicted.has("environment.yaml")) {
          const envText = serializeEnvironmentYaml(sharedScene);
          const prevEnv = lastSyncedProjectContentRef.current["environment.yaml"] ?? "";
          if (envText.trim() !== prevEnv.trim()) {
            candidates.push({ filename: "environment.yaml", content: envText });
          }
        }
        if (!conflicted.has("poses.yaml")) {
          const posesText = readCurrentPosesYamlForActiveMachine();
          if (posesText !== null) {
            const prevPoses = lastSyncedProjectContentRef.current["poses.yaml"] ?? "";
            if (posesText.trim() !== prevPoses.trim()) {
              candidates.push({ filename: "poses.yaml", content: posesText });
            }
          }
        }
        if (validation.ok && !conflicted.has("hiyelx.yaml")) {
          if (suppressNextHiyelxPushRef.current) {
            suppressNextHiyelxPushRef.current = false;
            lastSyncedProjectContentRef.current["hiyelx.yaml"] = compiledYamlV3Ref.current;
          } else {
            const v3Text = compiledYamlV3Ref.current;
            const prevV3 = lastSyncedProjectContentRef.current["hiyelx.yaml"] ?? "";
            if (v3Text.trim() && v3Text.trim() !== prevV3.trim()) {
              candidates.push({ filename: "hiyelx.yaml", content: v3Text });
            }
          }
        }

        for (const item of candidates) {
          if (cancelled) return;
          try {
            // Strictly fail-closed CAS: NEVER omit expected_sha256 (null means "must not exist on disk yet")
            // so Studio can never silently overwrite an unacknowledged IDE file on disk!
            const expectedSha = knownProjectShaRef.current[item.filename];
            const res = await client.writeProjectFile({
              filename: item.filename,
              content: item.content,
              expected_sha256: expectedSha ?? null,
              overwrite: true,
            });
            if (cancelled) return;
            const nextSha =
              res.written_file?.sha256 ?? res.files[item.filename]?.sha256 ?? null;
            knownProjectShaRef.current[item.filename] = nextSha;
            lastSyncedProjectContentRef.current[item.filename] = item.content;
            recordProjectSyncBaseline(res.project_dir_name, item.filename, nextSha, item.content);
            setProjectSyncState((prev) => {
              const nextErrors = { ...prev.diskErrors };
              delete nextErrors[item.filename];
              return {
                ...prev,
                status: prev.conflicts.length > 0 ? "conflict" : "synced",
                lastDirection: "studio_to_ide",
                lastSyncedFile: item.filename,
                lastSyncedAt: new Date().toISOString(),
                diskErrors: nextErrors,
                routes: res.routes,
                scenes: res.scenes,
              };
            });
          } catch (err) {
            if (cancelled) return;
            if (err instanceof StudioApiError && err.status === 409) {
              try {
                const latest = await client.fetchProjectFiles();
                const diskEntry = latest.files[item.filename];
                if (diskEntry?.exists && diskEntry.sha256) {
                  setProjectSyncState((prev) => ({
                    ...prev,
                    status: "conflict",
                    conflicts: [
                      ...prev.conflicts.filter((c) => c.filename !== item.filename),
                      {
                        filename: item.filename,
                        diskContent: diskEntry.content ?? "",
                        diskSha256: diskEntry.sha256 ?? "",
                        diskValid: diskEntry.valid,
                        diskError: diskEntry.error,
                        reason: "concurrent_write",
                      },
                    ],
                  }));
                }
              } catch {
                // Keep previous state on transient conflict refresh failure.
              }
            }
          }
        }
      };
      void pushChangedFiles();
    }, 280);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    connectedOrigin,
    activeCapabilityToken,
    projectSyncState.enabled,
    projectSyncState.status,
    workingRobotYaml,
    validation.ok,
    sharedScene,
    posesLocalRevision,
    activeMachineRecord,
  ]);
  // Feed live machine updates into Observe -> Monitor multi-joint ring buffer & Auto-Diagnostics
  useEffect(() => {
    if (!liveExternalState) return;
    const nowMs = Date.now();
    const jointsDeg: Record<string, number> = {};
    for (const [jn, deg] of Object.entries(liveExternalState.joint_positions_deg ?? {})) {
      if (Number.isFinite(deg)) jointsDeg[jn] = Number(deg.toFixed(2));
    }
    const prev = lastLiveSampleRef.current;
    const dtSec = prev ? Math.max(0.04, (nowMs - prev.timestampMs) / 1000) : 0;
    const jointVelDegPerSec: Record<string, number> = {};
    for (const [jn, deg] of Object.entries(jointsDeg)) {
      if (prev && dtSec > 0 && prev.jointsDeg[jn] !== undefined) {
        jointVelDegPerSec[jn] = Number(((deg - prev.jointsDeg[jn]!) / dtSec).toFixed(1));
      } else {
        jointVelDegPerSec[jn] = 0;
      }
    }
    lastLiveSampleRef.current = { timestampMs: nowMs, jointsDeg };
    liveSampleSeqRef.current += 1;

    const gripVals = Object.values(liveExternalState.gripper_apertures_m ?? {});
    const gripperMm =
      gripVals.length > 0 && Number.isFinite(gripVals[0])
        ? Number((gripVals[0]! * 1000).toFixed(1))
        : null;
    const bp = liveExternalState.base_pose_2d;
    const basePose2D =
      bp && Number.isFinite(bp.x) && Number.isFinite(bp.y) && Number.isFinite(bp.theta)
        ? { x: bp.x, y: bp.y, thetaDeg: Number(((bp.theta * 180) / Math.PI).toFixed(1)) }
        : null;

    const sample: LiveMachineTelemetrySample = {
      seq: liveSampleSeqRef.current,
      timestampMs: nowMs,
      revision: liveExternalState.revision,
      commandRevision: liveExternalState.command_revision,
      source: liveExternalState.last_source,
      lastCommand: liveExternalState.last_command ?? null,
      safeStopped: liveExternalState.safe_stopped,
      jointsDeg,
      jointVelDegPerSec,
      gripperMm,
      basePose2D,
      latencyMs: hostHealthRef.current.latencyMs,
    };
    const targetMachineId = activeMachineIdRef.current;
    setLiveMachineSamplesByMachine((prevMap) => ({
      ...prevMap,
      [targetMachineId]: [...(prevMap[targetMachineId] ?? []).slice(-179), sample],
    }));

    // Auto-capture live commands & Safe-Stop / Collision / Fault events into this machine's Monitor logs
    const cmdText = liveExternalState.last_command ?? "";
    const lowerCmd = cmdText.toLowerCase();
    const isFaultEvent =
      liveExternalState.safe_stopped ||
      lowerCmd.includes("collision") ||
      lowerCmd.includes("fault") ||
      lowerCmd.includes("error");
    if (
      liveExternalState.command_revision > 0 &&
      liveExternalState.command_revision !== lastAutoDiagCmdRevRef.current &&
      (isFaultEvent || (cmdText.length > 0 && !cmdText.startsWith("control.jog:")))
    ) {
      lastAutoDiagCmdRevRef.current = liveExternalState.command_revision;
      if (isFaultEvent) {
        const reasonText =
          cmdText || (liveExternalState.safe_stopped ? "safe_stop_engaged" : "runtime_fault");
        const diagnosis = classifyFault(reasonText);
        const record: StructuredLogRecord = {
          schema_version: "1",
          sequence_number: Math.max(1, liveExternalState.command_revision),
          timestamp_utc: liveExternalState.updated_at_utc || new Date(nowMs).toISOString(),
          level: diagnosis.severity === "error" ? "ERROR" : "WARNING",
          source: `${targetMachineId}.${liveExternalState.last_source}`,
          correlation_id: `live-rev-${liveExternalState.command_revision}`,
          fault_code: diagnosis.faultCode,
          message: liveExternalState.safe_stopped
            ? `Safe-stop active during '${reasonText}' (rev ${liveExternalState.revision})`
            : `Live machine fault: ${reasonText} (rev ${liveExternalState.revision})`,
        };
        appendDiagnosticLog(record, targetMachineId);
      } else {
        const record: StructuredLogRecord = {
          schema_version: "1",
          sequence_number: Math.max(1, liveExternalState.command_revision),
          timestamp_utc: liveExternalState.updated_at_utc || new Date(nowMs).toISOString(),
          level: "INFO",
          source: `${targetMachineId}.${liveExternalState.last_source}`,
          correlation_id: `live-rev-${liveExternalState.command_revision}`,
          fault_code: null,
          message: `Executed '${cmdText}' (rev ${liveExternalState.revision})`,
        };
        appendDiagnosticLog(record, targetMachineId);
      }
    }
  }, [liveExternalState]);

  const currentGraphYaml = useMemo(() => serializeRobotGraphYaml(graph), [graph]);
  const isDirty = workingRobotYaml !== savedRobotYaml || currentGraphYaml !== savedGraphYaml;
  const canSave = validation.ok && dagValidation.ok && isDirty;
  const activeSection = sectionForView(activeView);

  // Automatically refresh persisted runs & Observe proof surfaces whenever entering Observe online
  useEffect(() => {
    if (activeSection === "observe" && connectedOrigin && apiClientRef.current) {
      void handleRefreshHistoryRuns(pendingObserveRunId ?? undefined);
      void handleRefreshObserveProof();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSection, connectedOrigin]);

  // Automatically pull new IDE Python / StudioHost recorded runs into Observe as soon as they appear
  const lastRecordedRunCountRef = useRef<number>(0);
  useEffect(() => {
    const count = liveExternalState?.recorded_run_count ?? 0;
    if (!connectedOrigin || !apiClientRef.current) {
      lastRecordedRunCountRef.current = 0;
      return;
    }
    if (count > 0 && count !== lastRecordedRunCountRef.current) {
      lastRecordedRunCountRef.current = count;
      void handleRefreshHistoryRuns();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveExternalState?.recorded_run_count, connectedOrigin]);

  // Also refresh Observe runs when a local IDE scene/route finishes running via StudioHost
  const lastProjectRunStatusRef = useRef<string | null>(null);
  useEffect(() => {
    const status = projectRunStatus?.status ?? null;
    if (
      status &&
      status !== lastProjectRunStatusRef.current &&
      (status === "completed" || status === "failed" || status === "stopped") &&
      connectedOrigin &&
      apiClientRef.current
    ) {
      void handleRefreshHistoryRuns();
    }
    lastProjectRunStatusRef.current = status;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectRunStatus?.status, connectedOrigin]);
  const inHub = activeView === "projects";
  const inFleetConsole =
    activeView === "projects" ||
    activeView === "community" ||
    activeView === "fragments" ||
    activeView === "deploy" ||
    activeView === "workspace-settings" ||
    activeView === "account-settings";

  // Sync initial path route (e.g. /community, /@username, /w/:slug) and browser popstate
  useEffect(() => {
    if (
      initialRoute.kind === "community" ||
      initialRoute.kind === "developer_profile" ||
      initialRoute.kind === "community_machine"
    ) {
      setActiveView("community");
    } else if (initialRoute.kind === "workspace") {
      const ws = workspaceState.workspaces.find((w) => w.slug === initialRoute.workspaceSlug);
      if (ws) {
        setWorkspaceState((prev) => ({ ...prev, activeWorkspaceId: ws.id }));
      }
      setActiveView("projects");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function refreshCloudSessionToken(): Promise<string | null> {
    const refreshToken = cloudRefreshTokenRef.current?.trim();
    if (!controlPlaneRepo.configured || !refreshToken) return null;
    const refreshed = await controlPlaneRepo.refreshSession(refreshToken);
    if (!refreshed.ok || !refreshed.accessToken) return null;
    cloudAccessTokenRef.current = refreshed.accessToken;
    if (refreshed.refreshToken) {
      cloudRefreshTokenRef.current = refreshed.refreshToken;
    }
    saveControlPlaneSessionTokens({
      accessToken: refreshed.accessToken,
      ...(refreshed.refreshToken ? { refreshToken: refreshed.refreshToken } : {}),
      ...(refreshed.userId ? { userId: refreshed.userId } : {}),
      ...(refreshed.email ? { email: refreshed.email } : {}),
      updatedAt: new Date().toISOString(),
    });
    return refreshed.accessToken;
  }

  async function ensureValidCloudToken(explicitToken?: string | null): Promise<string | null> {
    const direct = explicitToken?.trim() || cloudAccessTokenRef.current?.trim() || "";
    if (direct) return direct;
    return refreshCloudSessionToken();
  }

  async function runWithCloudToken<T extends { readonly ok: boolean; readonly error?: string }>(
    operation: (token: string) => Promise<T>,
  ): Promise<T | { readonly ok: false; readonly error: string }> {
    const token = await ensureValidCloudToken();
    if (!token) {
      const msg = "Supabase session missing. Click 'Sign In & Sync to Supabase' to reconnect.";
      setCloudSyncStatus({ state: "needs_auth", message: msg });
      return { ok: false, error: msg };
    }
    const firstRes = await operation(token);
    if (
      !firstRes.ok &&
      /jwt|expired|token|401|unauthorized/i.test(firstRes.error ?? "") &&
      cloudRefreshTokenRef.current
    ) {
      const freshToken = await refreshCloudSessionToken();
      if (freshToken) {
        return operation(freshToken);
      }
    }
    return firstRes;
  }

  async function resolveAuthoritativeSupabaseUserId(token: string): Promise<string | null> {
    const currentId = workspaceStateRef.current.session.profile?.userId;
    if (isUuid(currentId)) return currentId!;
    const fromJwt = extractUserIdFromJwt(token);
    if (fromJwt) {
      setWorkspaceState((prev) =>
        prev.session.profile
          ? {
              ...prev,
              session: {
                ...prev.session,
                profile: { ...prev.session.profile, userId: fromJwt },
              },
            }
          : prev,
      );
      return fromJwt;
    }
    const userRes = await controlPlaneRepo.getUserFromAccessToken(token);
    if (userRes.ok && isUuid(userRes.userId)) {
      const realId = userRes.userId!;
      setWorkspaceState((prev) =>
        prev.session.profile
          ? {
              ...prev,
              session: {
                ...prev.session,
                profile: {
                  ...prev.session.profile,
                  userId: realId,
                  ...(userRes.username ? { username: userRes.username } : {}),
                  ...(userRes.fullName ? { fullName: userRes.fullName } : {}),
                },
              },
            }
          : prev,
      );
      return realId;
    }
    return null;
  }

  async function syncCloudControlPlane(
    explicitAccessToken?: string | null,
    overrideLocal?: {
      readonly profile: UserProfile | null;
      readonly localMachines: Readonly<Record<string, MachineFleetRecord>>;
      readonly localProjects: readonly StoredStudioProject[];
      readonly localEnvironments: Readonly<Record<string, SharedSimulationScene>>;
      readonly existingWorkspaces: readonly Workspace[];
      readonly activeWorkspaceId: string;
    },
  ): Promise<boolean> {
    if (!controlPlaneRepo.configured) return false;
    let token = (await ensureValidCloudToken(explicitAccessToken)) ?? "";
    if (!token) {
      const localCount = Object.keys(
        overrideLocal?.localMachines ?? workspaceStateRef.current.machines,
      ).length;
      setCloudSyncStatus({
        state: "needs_auth",
        message:
          localCount > 0
            ? `Supabase session token missing from an earlier sign-in. Sign in once to sync your ${localCount} local machine${localCount === 1 ? "" : "s"} to Supabase.`
            : "Sign in to connect your Supabase Control Plane.",
        unsyncedLocalMachineCount: localCount,
      });
      return false;
    }

    setCloudSyncStatus({
      state: "syncing",
      message: "Syncing workspaces & machines with Supabase…",
    });

    let snapshot = await controlPlaneRepo.fetchControlPlaneSnapshot(token);
    if (
      !snapshot.ok &&
      cloudRefreshTokenRef.current &&
      /jwt|expired|token|401|unauthorized/i.test(snapshot.error ?? "")
    ) {
      const freshToken = await refreshCloudSessionToken();
      if (freshToken) {
        token = freshToken;
        snapshot = await controlPlaneRepo.fetchControlPlaneSnapshot(token);
      }
    }

    if (!snapshot.ok) {
      setCloudSyncStatus({
        state: "error",
        message: snapshot.error ?? "Could not sync with Supabase.",
        ...(snapshot.requiresMigration0003 ? { requiresMigration0003: true } : {}),
      });
      return false;
    }

    const authoritativeUserId = await resolveAuthoritativeSupabaseUserId(token);
    defaultTeamIdsByWorkspaceRef.current = snapshot.defaultTeamIdsByWorkspace;

    const currentWsState = workspaceStateRef.current;
    const rawProfile = overrideLocal?.profile ?? currentWsState.session.profile;
    const currentProfile =
      rawProfile && authoritativeUserId && !isUuid(rawProfile.userId)
        ? { ...rawProfile, userId: authoritativeUserId }
        : rawProfile;
    const existingWorkspaces = overrideLocal?.existingWorkspaces ?? currentWsState.workspaces;
    const localMachines = overrideLocal?.localMachines ?? currentWsState.machines;
    const localProjects = overrideLocal?.localProjects ?? projectsRef.current;
    const localEnvironments = overrideLocal?.localEnvironments ?? environmentsByMachineRef.current;
    const currentActiveWsId = overrideLocal?.activeWorkspaceId ?? currentWsState.activeWorkspaceId;

    if (snapshot.workspaces.length === 0) {
      setCloudSyncStatus({
        state: "error",
        message:
          "No Supabase workspace row found for this account. Run supabase/migrations/0004_simplify_roles_and_verify_relations.sql in Supabase SQL Editor.",
      });
      return false;
    }

    const mapped = buildWorkspacesAndLocationsFromRemoteSnapshot({
      snapshot,
      currentProfile,
      existingWorkspaces,
    });
    const validWorkspaceIds = new Set(mapped.workspaces.map((w) => w.id));
    const nextActiveWorkspaceId = validWorkspaceIds.has(currentActiveWsId)
      ? currentActiveWsId
      : mapped.workspaces[0]!.id;

    const reconciled = reconcileRemoteAndLocalMachines({
      snapshot,
      localMachines,
      localProjects,
      localEnvironments,
      primaryWorkspaceId: nextActiveWorkspaceId,
      validWorkspaceIds,
      defaultLocationByWorkspace: mapped.defaultLocationByWorkspace,
      pendingCloudUpsertIds: loadPendingCloudMachineIds(),
    });

    setProjects(reconciled.projects);
    setEnvironmentsByMachine(reconciled.environmentsByMachine);
    setWorkspaceState((prev) => ({
      ...prev,
      session:
        prev.session.profile && authoritativeUserId && prev.session.profile.userId !== authoritativeUserId
          ? {
              ...prev.session,
              profile: { ...prev.session.profile, userId: authoritativeUserId },
            }
          : prev.session,
      workspaces: mapped.workspaces,
      activeWorkspaceId: nextActiveWorkspaceId,
      locations: mapped.locations,
      machines: reconciled.machines,
    }));

    const firstProject = reconciled.projects[0];
    if (firstProject && !reconciled.projects.some((p) => p.id === activeProjectId)) {
      resetEditorToProject(firstProject);
    }

    let firstUploadError: string | null = null;
    for (const upload of reconciled.backfillUploads) {
      const res = await controlPlaneRepo.upsertMachine(upload, token);
      if (res.ok) {
        clearMachinePendingCloudUpsert(upload.id);
      } else {
        markMachinePendingCloudUpsert(upload.id);
        if (!firstUploadError) {
          firstUploadError = res.error ?? `Failed to upload machine "${upload.name}" to Supabase.`;
        }
      }
    }

    if (firstUploadError) {
      setCloudSyncStatus({
        state: "error",
        message: firstUploadError,
      });
      return false;
    }

    const totalMachines = Object.keys(reconciled.machines).length;
    setCloudSyncStatus({
      state: "synced",
      message: `Supabase synced · ${totalMachines} machine${totalMachines === 1 ? "" : "s"}`,
    });
    return true;
  }

  function syncMachineUpsertToCloud(
    machine: MachineFleetRecord,
    robotYaml: string,
    envScene?: SharedSimulationScene | null,
  ) {
    if (!controlPlaneRepo.configured) return;
    if (!isUuid(machine.workspaceId)) {
      markMachinePendingCloudUpsert(machine.id);
      setCloudSyncStatus({
        state: "error",
        message:
          "Workspace is not synced to a Supabase UUID yet. Click 'Retry Sync' or sign in again to sync machines.",
      });
      return;
    }
    const teamId = defaultTeamIdsByWorkspaceRef.current[machine.workspaceId] ?? null;
    markMachinePendingCloudUpsert(machine.id);
    void runWithCloudToken((tok) =>
      controlPlaneRepo.upsertMachine(
        {
          id: machine.id,
          workspaceId: machine.workspaceId,
          teamId,
          name: machine.name,
          slug: normalizeControlPlaneSlug(machine.slug || machine.name, "machine"),
          archetype: machine.archetype,
          computeTarget: normalizeComputeTarget(machine.computeTarget),
          robotYaml,
          environmentYaml: envScene ? serializeEnvironmentYaml(envScene) : "",
          forkedFromRef: machine.forkedFromRef ?? null,
          publishedCommunityRef: machine.publishedCommunityRef ?? null,
        },
        tok,
      ),
    ).then((res) => {
      if (res.ok) {
        clearMachinePendingCloudUpsert(machine.id);
        setCloudSyncStatus({
          state: "synced",
          message: `Synced "${machine.name}" to Supabase`,
        });
      } else {
        setCloudSyncStatus({
          state: "error",
          message: res.error ?? `Failed to save "${machine.name}" to Supabase.`,
        });
      }
    });
  }

  // Hydrate Supabase Google OAuth callback (#access_token=...) OR existing cloud session on mount
  useEffect(() => {
    if (typeof window === "undefined") return;
    const oauth = parseSupabaseOAuthHash(window.location.hash);
    if (oauth && controlPlaneRepo.configured) {
      try {
        window.history.replaceState(null, "", window.location.pathname + window.location.search);
      } catch {
        // Ignore history errors in sandboxed iframes.
      }
      void controlPlaneRepo.getUserFromAccessToken(oauth.accessToken).then((res) => {
        if (!res.ok || !res.email) return;
        handleSignInGoogle({
          ...(res.userId ? { userId: res.userId } : {}),
          ...(res.fullName ? { fullName: res.fullName } : {}),
          email: res.email,
          ...(res.username ? { username: res.username } : {}),
          accessToken: oauth.accessToken,
          ...(oauth.refreshToken ? { refreshToken: oauth.refreshToken } : {}),
        });
      });
      return;
    }

    if (
      controlPlaneRepo.configured &&
      workspaceState.session.authenticated &&
      workspaceState.session.profile?.authProvider !== "local"
    ) {
      void syncCloudControlPlane(cloudAccessTokenRef.current);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    function handlePopState() {
      const next = parseStudioLocation(window.location.pathname, window.location.hostname);
      if (next.kind === "legal") {
        setActiveLegalDoc(next.doc);
        return;
      }
      setActiveLegalDoc(null);
      if (next.kind === "home") {
        setPublicCommunityOpen(false);
        setPublicHomeOpen(true);
        return;
      }
      if (next.kind === "signin" || next.kind === "register") {
        setPublicCommunityOpen(false);
        setPublicHomeOpen(false);
        setAuthScreenMode(next.kind);
        return;
      }
      if (next.kind === "community") {
        setCommunitySubView({ kind: "explore" });
        setPublicHomeOpen(false);
        setPublicCommunityOpen(true);
        setActiveView("community");
        return;
      }
      if (next.kind === "developer_profile") {
        setCommunitySubView({ kind: "profile", username: next.username });
        setPublicHomeOpen(false);
        setPublicCommunityOpen(true);
        setActiveView("community");
        return;
      }
      if (next.kind === "community_machine") {
        setCommunitySubView({ kind: "package", username: next.username, slug: next.slug });
        setPublicHomeOpen(false);
        setPublicCommunityOpen(true);
        setActiveView("community");
        return;
      }
      setPublicCommunityOpen(false);
      if (next.kind === "root") {
        setPublicHomeOpen(shouldShowLandingAtRoot(runtimeEnv.mode, window.location.hostname));
      } else {
        setPublicHomeOpen(false);
      }
    }
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, [setActiveView]);

  useEffect(() => {
    if (!accountMenuOpen) return;
    function handleWindowClick() {
      setAccountMenuOpen(false);
    }
    window.addEventListener("click", handleWindowClick);
    return () => window.removeEventListener("click", handleWindowClick);
  }, [accountMenuOpen]);

  const compiledYamlV3 = useMemo(
    () =>
      compileMachineToYamlV3({
        robotConfig: validation.ok ? validation.config : null,
        projectId: activeProjectId,
        projectName: manifest.project.name,
        machine: activeMachineRecord,
        workspace: activeWorkspace,
        locations: workspaceState.locations,
      }),
    [
      activeMachineRecord,
      activeProjectId,
      activeWorkspace,
      manifest.project.name,
      validation,
      workspaceState.locations,
    ],
  );
  compiledYamlV3Ref.current = compiledYamlV3;

  const compiledJsonV3 = useMemo(
    () =>
      compileMachineToJsonV3({
        robotConfig: validation.ok ? validation.config : null,
        projectId: activeProjectId,
        projectName: manifest.project.name,
        machine: activeMachineRecord,
        workspace: activeWorkspace,
        locations: workspaceState.locations,
      }),
    [
      activeMachineRecord,
      activeProjectId,
      activeWorkspace,
      manifest.project.name,
      validation,
      workspaceState.locations,
    ],
  );

  function registerProjectMachine(
    projectId: string,
    options?: {
      readonly targetMachineId?: string | null;
      readonly machineName?: string;
    },
  ) {
    setWorkspaceState((prev) => {
      if (options?.targetMachineId && prev.machines[options.targetMachineId]) {
        const target = prev.machines[options.targetMachineId]!;
        if (target.projectIds.includes(projectId)) return prev;
        return {
          ...prev,
          machines: {
            ...prev.machines,
            [target.id]: {
              ...target,
              projectIds: [...target.projectIds, projectId],
            },
          },
        };
      }
      if (findMachineByProjectId(projectId, prev.machines)) return prev;
      const record = ensureMachineRecordForProject(projectId, prev, {
        ...(options?.machineName ? { machineName: options.machineName } : {}),
      });
      return {
        ...prev,
        machines: {
          ...prev.machines,
          [record.id]: record,
        },
      };
    });
  }

  function handleUpdateProfile(nextProfile: UserProfile) {
    setWorkspaceState((prev) => {
      const prevEmail = prev.session.profile?.email;
      return {
        ...prev,
        session: {
          ...prev.session,
          profile: nextProfile,
        },
        // Keep single-user Owner metadata & default local billing email synced across owned workspaces
        workspaces: prev.workspaces.map((ws) => ({
          ...ws,
          billing:
            ws.billing.billingEmail === prevEmail || ws.billing.billingEmail === "engineer@local.hiyelx"
              ? { ...ws.billing, billingEmail: nextProfile.email }
              : ws.billing,
          members: ws.members.map((m) =>
            m.userId === nextProfile.userId
              ? { ...m, fullName: nextProfile.fullName, email: nextProfile.email }
              : m,
          ),
        })),
      };
    });
    if (controlPlaneRepo.configured) {
      void runWithCloudToken(async (tok) => {
        const uid = await resolveAuthoritativeSupabaseUserId(tok);
        if (!uid) return { ok: false, error: "Supabase user ID unavailable." };
        return controlPlaneRepo.updateProfile(
          uid,
          {
            displayName: nextProfile.fullName,
            ...(nextProfile.username ? { username: nextProfile.username } : {}),
            roleTitle: nextProfile.roleTitle,
          },
          tok,
        );
      });
    }
  }

  function resetEditorToProject(project: StoredStudioProject) {
    const parsedGraph = parseRobotGraphYaml(project.graphYaml);
    const parsedConfig = validateRobotConfigYaml(project.robotYaml);
    setActiveProjectId(project.id);
    setManifest(project.manifest);
    setSavedRobotYaml(project.robotYaml);
    setWorkingRobotYaml(project.robotYaml);
    setGraph(parsedGraph);
    setSavedGraphYaml(serializeRobotGraphYaml(parsedGraph));
    setLayout(project.layout);
    setWorkflow(createStarterWorkflow(parsedConfig.ok ? parsedConfig.config : null));
  }

  function flushCurrentTenantSnapshot() {
    if (!workspaceState.session.authenticated || !workspaceState.session.profile) return;
    const currentScope = resolveAccountStorageScope(workspaceState.session.profile);
    if (currentScope === "anonymous") return;
    saveTenantAccountSnapshot(currentScope, {
      workspaces: workspaceState.workspaces,
      activeWorkspaceId: workspaceState.activeWorkspaceId,
      locations: workspaceState.locations,
      machines: workspaceState.machines,
      fragments: workspaceState.fragments,
      rolloutAudit: workspaceState.rolloutAudit,
      favoriteTemplateIds: workspaceState.favoriteTemplateIds ?? [],
      starredCommunityIds: workspaceState.starredCommunityIds ?? [],
      projects,
      environmentsByMachine,
      localReplayTimelinesByMachine,
      customDesigns,
    });
  }

  function applyAuthenticatedOwner(
    nextSession: WorkspacePlatformState["session"],
    options?: {
      readonly forceFresh?: boolean;
      readonly extraAccount?: WorkspacePlatformState["registeredAccounts"][number];
    },
  ) {
    setPublicHomeOpen(false);
    setPublicCommunityOpen(false);
    setActiveLegalDoc(null);

    const nextScope = resolveAccountStorageScope(nextSession.profile);
    const prevScope = workspaceState.session.authenticated
      ? resolveAccountStorageScope(workspaceState.session.profile)
      : "anonymous";
    if (prevScope !== "anonymous" && prevScope !== nextScope) {
      flushCurrentTenantSnapshot();
    }

    // Strict per-account isolation: every new account starts with 0 machines in its own
    // personal Workspace, and returning accounts load ONLY their own scoped snapshot.
    const existingTenant = options?.forceFresh ? null : loadTenantAccountSnapshot(nextScope);
    const tenant = existingTenant ?? buildFreshTenantSnapshot(nextSession, runtimeEnv);
    saveTenantAccountSnapshot(nextScope, tenant);

    setProjects(tenant.projects);
    setEnvironmentsByMachine(tenant.environmentsByMachine);
    setLocalReplayTimelinesByMachine(tenant.localReplayTimelinesByMachine);
    setCustomDesigns(tenant.customDesigns);
    setDiagnosticLogsByMachine({});
    setMotionHandoffsByMachine({});
    setLiveMachineSamplesByMachine({});
    resetEditorToProject(tenant.projects[0] ?? createBlankFallbackProject());
    setActiveView("projects");

    setWorkspaceState((prev) => ({
      ...prev,
      session: nextSession,
      onboardingRequired: false,
      registeredAccounts: options?.extraAccount
        ? [...prev.registeredAccounts, options.extraAccount]
        : prev.registeredAccounts,
      workspaces: tenant.workspaces,
      activeWorkspaceId: tenant.activeWorkspaceId,
      locations: tenant.locations,
      machines: tenant.machines,
      fragments: tenant.fragments,
      rolloutAudit: tenant.rolloutAudit,
      favoriteTemplateIds: tenant.favoriteTemplateIds,
      starredCommunityIds: tenant.starredCommunityIds,
    }));

    const targetSlug = tenant.workspaces[0]?.slug ?? "workspace";
    syncBrowserPath(buildStudioPath({ kind: "workspace", workspaceSlug: targetSlug }));
    return tenant;
  }

  function persistCloudTokensAndSync(
    session: WorkspacePlatformState["session"],
    tenant: ReturnType<typeof buildFreshTenantSnapshot>,
    tokens?: { readonly accessToken?: string; readonly refreshToken?: string },
  ) {
    if (!controlPlaneRepo.configured || !tokens?.accessToken) return;
    cloudAccessTokenRef.current = tokens.accessToken;
    cloudRefreshTokenRef.current = tokens.refreshToken ?? null;
    saveControlPlaneSessionTokens({
      accessToken: tokens.accessToken,
      ...(tokens.refreshToken ? { refreshToken: tokens.refreshToken } : {}),
      ...(session.profile?.userId ? { userId: session.profile.userId } : {}),
      ...(session.profile?.email ? { email: session.profile.email } : {}),
      updatedAt: new Date().toISOString(),
    });
    void syncCloudControlPlane(tokens.accessToken, {
      profile: session.profile,
      localMachines: tenant.machines,
      localProjects: tenant.projects,
      localEnvironments: tenant.environmentsByMachine,
      existingWorkspaces: tenant.workspaces,
      activeWorkspaceId: tenant.activeWorkspaceId,
    });
  }

  function handleSignInGoogle(payload?: {
    readonly userId?: string;
    readonly fullName?: string;
    readonly email?: string;
    readonly username?: string;
    readonly isRegistration?: boolean;
    readonly accessToken?: string;
    readonly refreshToken?: string;
  }) {
    const googleSession = createGoogleAuthSession({
      ...(payload?.userId ? { userId: payload.userId } : {}),
      ...(payload?.fullName ? { fullName: payload.fullName } : {}),
      ...(payload?.email ? { email: payload.email } : {}),
      ...(payload?.username ? { username: payload.username } : {}),
      authOrigin: runtimeEnv.authOrigin,
    });
    const tenant = applyAuthenticatedOwner(googleSession, {
      forceFresh: payload?.isRegistration === true,
    });
    persistCloudTokensAndSync(googleSession, tenant, {
      ...(payload?.accessToken ? { accessToken: payload.accessToken } : {}),
      ...(payload?.refreshToken ? { refreshToken: payload.refreshToken } : {}),
    });
  }

  const allTakenUsernames = useMemo(() => {
    const handles = new Set<string>(["hiyelx"]);
    for (const acc of workspaceState.registeredAccounts) {
      if (acc.username) handles.add(acc.username.toLowerCase());
    }
    for (const pkg of workspaceState.communityMachines ?? DEFAULT_COMMUNITY_MACHINES) {
      if (pkg.publisherUsername) handles.add(pkg.publisherUsername.toLowerCase());
    }
    if (workspaceState.session.profile?.username) {
      handles.add(workspaceState.session.profile.username.toLowerCase());
    }
    return Array.from(handles);
  }, [
    workspaceState.communityMachines,
    workspaceState.registeredAccounts,
    workspaceState.session.profile?.username,
  ]);

  function handleSignUpEmail(payload: {
    readonly fullName: string;
    readonly username: string;
    readonly email: string;
    readonly password: string;
    readonly roleTitle: string;
    readonly acceptedTerms: boolean;
    readonly remoteUser?: {
      readonly userId?: string;
      readonly email: string;
      readonly username?: string;
      readonly fullName?: string;
      readonly accessToken?: string;
      readonly refreshToken?: string;
    };
  }): string | null {
    if (payload.remoteUser) {
      const remoteSession = createRemoteEmailAuthSession({
        ...(payload.remoteUser.userId ? { userId: payload.remoteUser.userId } : {}),
        email: payload.remoteUser.email,
        username: payload.remoteUser.username ?? payload.username,
        fullName: payload.remoteUser.fullName ?? payload.fullName,
        authOrigin: runtimeEnv.authOrigin,
      });
      const tenant = applyAuthenticatedOwner(remoteSession, { forceFresh: true });
      persistCloudTokensAndSync(remoteSession, tenant, {
        ...(payload.remoteUser.accessToken ? { accessToken: payload.remoteUser.accessToken } : {}),
        ...(payload.remoteUser.refreshToken
          ? { refreshToken: payload.remoteUser.refreshToken }
          : {}),
      });
      return null;
    }
    const result = registerEmailAccount({
      fullName: payload.fullName,
      username: payload.username,
      email: payload.email,
      password: payload.password,
      roleTitle: payload.roleTitle,
      acceptedTerms: payload.acceptedTerms,
      existingAccounts: workspaceState.registeredAccounts,
      takenUsernames: allTakenUsernames,
      authOrigin: runtimeEnv.authOrigin,
    });
    if (!result.ok) return result.error;
    applyAuthenticatedOwner(result.session, {
      forceFresh: true,
      extraAccount: result.account,
    });
    return null;
  }

  function handleSignInEmail(payload: {
    readonly email: string;
    readonly password: string;
    readonly remoteUser?: {
      readonly userId?: string;
      readonly email: string;
      readonly username?: string;
      readonly fullName?: string;
      readonly accessToken?: string;
      readonly refreshToken?: string;
    };
  }): string | null {
    if (payload.remoteUser) {
      const remoteSession = createRemoteEmailAuthSession({
        ...(payload.remoteUser.userId ? { userId: payload.remoteUser.userId } : {}),
        email: payload.remoteUser.email,
        ...(payload.remoteUser.username ? { username: payload.remoteUser.username } : {}),
        ...(payload.remoteUser.fullName ? { fullName: payload.remoteUser.fullName } : {}),
        authOrigin: runtimeEnv.authOrigin,
      });
      const tenant = applyAuthenticatedOwner(remoteSession);
      persistCloudTokensAndSync(remoteSession, tenant, {
        ...(payload.remoteUser.accessToken ? { accessToken: payload.remoteUser.accessToken } : {}),
        ...(payload.remoteUser.refreshToken
          ? { refreshToken: payload.remoteUser.refreshToken }
          : {}),
      });
      return null;
    }
    const result = signInEmailAccount({
      email: payload.email,
      password: payload.password,
      existingAccounts: workspaceState.registeredAccounts,
      authOrigin: runtimeEnv.authOrigin,
    });
    if (!result.ok) return result.error;
    applyAuthenticatedOwner(result.session);
    return null;
  }

  function handleContinueLocal() {
    applyAuthenticatedOwner(createLocalDeveloperSession());
  }

  function handleCompleteFirstRunOnboarding(payload: FirstRunOnboardingPayload) {
    const bespokeProject = buildProjectFromV1Template(projects, {
      projectName: payload.machineName,
      template: "blank",
      physicsEngine: "kinematic",
    });
    const owner = workspaceState.session.profile ?? createLocalDeveloperSession().profile!;
    const bundle = createFirstRunSetupBundle({
      workspaceName: payload.workspaceName,
      dataRegion: payload.dataRegion,
      locationName: payload.locationName,
      locationDescription: payload.locationDescription,
      machineName: payload.machineName,
      primaryProjectId: bespokeProject.id,
      owner,
      existingMachines: workspaceState.machines,
    });
    setProjects((prev) => [bespokeProject, ...prev]);
    setWorkspaceState((prev) => ({
      ...prev,
      onboardingRequired: false,
      workspaces: [...prev.workspaces, bundle.workspace],
      activeWorkspaceId: bundle.workspace.id,
      locations: [...prev.locations, bundle.location],
      fragments: [...prev.fragments, ...bundle.fragments],
      machines: {
        ...prev.machines,
        [bundle.machine.id]: bundle.machine,
      },
    }));
    hydrateWorkspace(bespokeProject, "configurator");
  }

  function handleSkipOnboardingToLocal() {
    setWorkspaceState((prev) => ({
      ...prev,
      onboardingRequired: false,
    }));
    setActiveView("projects");
  }

  async function handleCreateWorkspace(
    input: CreateWorkspaceInput,
  ): Promise<{ readonly ok: boolean; readonly error?: string }> {
    const ownerBase = workspaceStateRef.current.session.profile ?? createLocalDeveloperSession().profile!;
    const workspaceId = controlPlaneRepo.configured ? generateControlPlaneUuid() : undefined;

    if (controlPlaneRepo.configured) {
      const remoteRes = await runWithCloudToken(async (tok) => {
        const realUserId = await resolveAuthoritativeSupabaseUserId(tok);
        if (!realUserId) {
          return {
            ok: false as const,
            error: "Could not resolve your Supabase user ID. Sign out and sign in again.",
          };
        }
        return controlPlaneRepo.createWorkspace(
          {
            id: workspaceId!,
            name: input.name.trim(),
            slug: normalizeControlPlaneSlug(input.slug || input.name, "workspace"),
            description: "HIYELX Robotics Workspace",
            defaultPhysicsEngine:
              ownerBase.preferences.defaultPhysicsEngine === "mujoco" ? "mujoco" : "kinematic",
            defaultMotionProfile: ownerBase.preferences.defaultMotionProfile,
            createdBy: realUserId,
          },
          tok,
        );
      });

      if (!remoteRes.ok) {
        const msg = remoteRes.error ?? "Failed to create workspace in Supabase.";
        setCloudSyncStatus({ state: "error", message: msg });
        return { ok: false, error: msg };
      }

      const createdRemote = "workspace" in remoteRes ? remoteRes.workspace : undefined;
      const realOwner: UserProfile = {
        ...ownerBase,
        ...(createdRemote?.createdBy ? { userId: createdRemote.createdBy } : {}),
      };
      const bundle = createCanonicalWorkspaceBundle({
        id: createdRemote?.id ?? workspaceId!,
        name: createdRemote?.name ?? input.name,
        slug: createdRemote?.slug ?? input.slug,
        dataRegion: input.dataRegion,
        planTier: input.planTier,
        locationTemplate: input.locationTemplate,
        owner: realOwner,
      });
      setWorkspaceState((prev) => ({
        ...prev,
        workspaces: [...prev.workspaces, bundle.workspace],
        activeWorkspaceId: bundle.workspace.id,
        locations: [...prev.locations, ...bundle.locations],
        fragments: [...prev.fragments, ...bundle.fragments],
      }));
      setCloudSyncStatus({
        state: "synced",
        message: `Created workspace "${bundle.workspace.name}" in Supabase`,
      });
      return { ok: true };
    }

    const bundle = createCanonicalWorkspaceBundle({
      name: input.name,
      slug: input.slug,
      dataRegion: input.dataRegion,
      planTier: input.planTier,
      locationTemplate: input.locationTemplate,
      owner: ownerBase,
    });
    setWorkspaceState((prev) => ({
      ...prev,
      workspaces: [...prev.workspaces, bundle.workspace],
      activeWorkspaceId: bundle.workspace.id,
      locations: [...prev.locations, ...bundle.locations],
      fragments: [...prev.fragments, ...bundle.fragments],
    }));
    return { ok: true };
  }

  async function handleUpdateWorkspace(
    workspaceId: string,
    next: Workspace,
  ): Promise<{ readonly ok: boolean; readonly error?: string }> {
    if (controlPlaneRepo.configured) {
      if (!isUuid(workspaceId)) {
        const msg =
          "This workspace is not synced to Supabase yet. Click 'Retry Sync' or sign in again first.";
        setCloudSyncStatus({ state: "error", message: msg });
        return { ok: false, error: msg };
      }
      const remoteRes = await runWithCloudToken((tok) =>
        controlPlaneRepo.updateWorkspace(
          workspaceId,
          {
            name: next.name,
            slug: next.slug,
            description: next.description,
            defaultPhysicsEngine:
              next.defaultPhysicsEngine === "mujoco" ? "mujoco" : "kinematic",
            defaultMotionProfile: next.defaultMotionProfile,
          },
          tok,
        ),
      );
      if (!remoteRes.ok) {
        const msg = remoteRes.error ?? "Failed to update workspace in Supabase.";
        setCloudSyncStatus({ state: "error", message: msg });
        return { ok: false, error: msg };
      }
      const syncedRemote = "workspace" in remoteRes ? remoteRes.workspace : undefined;
      const mergedWorkspace: Workspace = syncedRemote
        ? {
            ...next,
            name: syncedRemote.name,
            slug: syncedRemote.slug,
            description: syncedRemote.description,
            defaultPhysicsEngine: syncedRemote.defaultPhysicsEngine,
            defaultMotionProfile: syncedRemote.defaultMotionProfile,
          }
        : next;
      setWorkspaceState((prev) => ({
        ...prev,
        workspaces: prev.workspaces.map((ws) => (ws.id === workspaceId ? mergedWorkspace : ws)),
      }));
      setCloudSyncStatus({
        state: "synced",
        message: `Saved workspace "${mergedWorkspace.name}" to Supabase`,
      });
      return { ok: true };
    }

    setWorkspaceState((prev) => ({
      ...prev,
      workspaces: prev.workspaces.map((ws) => (ws.id === workspaceId ? next : ws)),
    }));
    return { ok: true };
  }

  async function handleUpsertWorkspaceMember(
    workspaceId: string,
    member: WorkspaceMember,
  ): Promise<{ readonly ok: boolean; readonly error?: string }> {
    const targetWs = workspaceStateRef.current.workspaces.find((ws) => ws.id === workspaceId);
    if (!targetWs) {
      return { ok: false, error: "Workspace not found." };
    }
    const normalizedRole = normalizeRemoteWorkspaceRole(member.role);
    if (controlPlaneRepo.configured) {
      if (!isUuid(workspaceId)) {
        const msg = "Workspace is not synced to Supabase yet. Click 'Retry Sync' first.";
        setCloudSyncStatus({ state: "error", message: msg });
        return { ok: false, error: msg };
      }
      const remoteRes = await runWithCloudToken((tok) =>
        controlPlaneRepo.upsertWorkspaceMember(
          {
            workspaceId,
            email: member.email,
            ...(member.username ? { username: member.username } : {}),
            role: normalizedRole,
          },
          tok,
        ),
      );
      if (!remoteRes.ok) {
        return {
          ok: false,
          error: remoteRes.error ?? "Could not add workspace member in Supabase.",
        };
      }
      const remoteMember = "member" in remoteRes ? remoteRes.member : undefined;
      const syncedMember: WorkspaceMember = remoteMember
        ? {
            userId: remoteMember.userId,
            username: remoteMember.username,
            fullName: remoteMember.displayName,
            email: remoteMember.email,
            role: remoteMember.role,
            locationScopeId: null,
            teamIds: [],
            allTeamsAccess: true,
          }
        : { ...member, role: normalizedRole, locationScopeId: null, teamIds: [], allTeamsAccess: true };
      setWorkspaceState((prev) => ({
        ...prev,
        workspaces: prev.workspaces.map((ws) =>
          ws.id === workspaceId ? addOrUpdateWorkspaceMember(ws, syncedMember) : ws,
        ),
      }));
      return { ok: true };
    }

    const localMember: WorkspaceMember = {
      ...member,
      role: normalizedRole,
      locationScopeId: null,
      teamIds: [],
      allTeamsAccess: true,
    };
    setWorkspaceState((prev) => ({
      ...prev,
      workspaces: prev.workspaces.map((ws) =>
        ws.id === workspaceId ? addOrUpdateWorkspaceMember(ws, localMember) : ws,
      ),
    }));
    return { ok: true };
  }

  async function handleRemoveWorkspaceMember(
    workspaceId: string,
    userId: string,
  ): Promise<{ readonly ok: boolean; readonly error?: string }> {
    const targetWs = workspaceStateRef.current.workspaces.find((ws) => ws.id === workspaceId);
    if (!targetWs) {
      return { ok: false, error: "Workspace not found." };
    }
    const localCheck = removeWorkspaceMember(targetWs, userId);
    if (!localCheck.ok) {
      return { ok: false, error: localCheck.error };
    }
    if (controlPlaneRepo.configured && isUuid(workspaceId) && isUuid(userId)) {
      const remoteRes = await runWithCloudToken((tok) =>
        controlPlaneRepo.removeWorkspaceMember(workspaceId, userId, tok),
      );
      if (!remoteRes.ok) {
        return {
          ok: false,
          error: remoteRes.error ?? "Failed to remove member from Supabase workspace.",
        };
      }
    }
    setWorkspaceState((prev) => ({
      ...prev,
      workspaces: prev.workspaces.map((ws) => (ws.id === workspaceId ? localCheck.workspace : ws)),
    }));
    return { ok: true };
  }

  function handleChangeWorkspacePhysicsEngine(engine: PhysicsEngine) {
    const normalized: "kinematic" | "mujoco" = engine === "mujoco" ? "mujoco" : "kinematic";
    const targetId = workspaceState.activeWorkspaceId;
    setWorkspaceState((prev) => ({
      ...prev,
      workspaces: prev.workspaces.map((ws) =>
        ws.id === prev.activeWorkspaceId
          ? { ...ws, defaultPhysicsEngine: normalized }
          : ws,
      ),
    }));
    if (controlPlaneRepo.configured && isUuid(targetId)) {
      void runWithCloudToken((tok) =>
        controlPlaneRepo.updateWorkspace(targetId, { defaultPhysicsEngine: normalized }, tok),
      ).then((res) => {
        if (!res.ok) {
          setCloudSyncStatus({
            state: "error",
            message: res.error ?? "Failed to update workspace engine in Supabase.",
          });
        }
      });
    }
  }

  async function handleDeleteWorkspace(
    workspaceId: string,
  ): Promise<{ readonly ok: boolean; readonly error?: string }> {
    if (workspaceStateRef.current.workspaces.length <= 1) {
      return { ok: false, error: "At least one workspace is required." };
    }
    if (controlPlaneRepo.configured && isUuid(workspaceId)) {
      const remoteRes = await runWithCloudToken((tok) =>
        controlPlaneRepo.deleteWorkspace(workspaceId, tok),
      );
      if (!remoteRes.ok) {
        const msg = remoteRes.error ?? "Failed to delete workspace in Supabase.";
        setCloudSyncStatus({ state: "error", message: msg });
        return { ok: false, error: msg };
      }
    }
    setWorkspaceState((prev) => {
      if (prev.workspaces.length <= 1) return prev;
      const remaining = prev.workspaces.filter((ws) => ws.id !== workspaceId);
      const nextActiveId =
        prev.activeWorkspaceId === workspaceId ? remaining[0]!.id : prev.activeWorkspaceId;
      const nextMachines: Record<string, (typeof prev.machines)[string]> = {};
      for (const [id, m] of Object.entries(prev.machines)) {
        if (m.workspaceId !== workspaceId) nextMachines[id] = m;
      }
      return {
        ...prev,
        workspaces: remaining,
        activeWorkspaceId: nextActiveId,
        locations: prev.locations.filter((l) => l.workspaceId !== workspaceId),
        fragments: prev.fragments.filter((f) => f.workspaceId !== workspaceId),
        machines: nextMachines,
      };
    });
    if (controlPlaneRepo.configured) {
      setCloudSyncStatus({ state: "synced", message: "Deleted workspace from Supabase" });
    }
    return { ok: true };
  }

  function handleOpenWorkspaceSettings(tab: WorkspaceSettingsTab = "general") {
    setSettingsTab(tab);
    setActiveView("workspace-settings");
  }

  function handleReconnectCloudSync() {
    flushCurrentTenantSnapshot();
    clearControlPlaneSessionTokens();
    cloudAccessTokenRef.current = null;
    cloudRefreshTokenRef.current = null;
    setAccountMenuOpen(false);
    setPublicHomeOpen(false);
    setPublicCommunityOpen(false);
    setAuthScreenMode("signin");
    setWorkspaceState((prev) => ({
      ...prev,
      session: {
        authenticated: false,
        profile: null,
        issuedAt: null,
        sessionOrigin: runtimeEnv.authOrigin,
      },
    }));
    syncBrowserPath(buildStudioPath({ kind: "signin" }));
  }

  function handleSignOut() {
    flushCurrentTenantSnapshot();
    clearControlPlaneSessionTokens();
    cloudAccessTokenRef.current = null;
    cloudRefreshTokenRef.current = null;
    defaultTeamIdsByWorkspaceRef.current = {};
    setCloudSyncStatus({ state: "idle", message: null });
    setAccountMenuOpen(false);
    setPublicHomeOpen(false);
    setPublicCommunityOpen(false);
    setAuthScreenMode("signin");
    setProjects([]);
    setEnvironmentsByMachine(createDefaultEnvironmentsByMachine());
    setLocalReplayTimelinesByMachine({});
    setCustomDesigns([]);
    setDiagnosticLogsByMachine({});
    setMotionHandoffsByMachine({});
    setLiveMachineSamplesByMachine({});
    resetEditorToProject(createBlankFallbackProject());
    setWorkspaceState((prev) => ({
      ...prev,
      machines: {},
      rolloutAudit: [],
      session: {
        authenticated: false,
        profile: null,
        issuedAt: null,
        sessionOrigin: runtimeEnv.authOrigin,
      },
    }));
    syncBrowserPath(buildStudioPath({ kind: "signin" }));
  }

  function handleCreateMachine(input: CreateMachineInput) {
    const targetWs =
      workspaceState.workspaces.find((w) => w.id === input.workspaceId) ?? activeWorkspace;
    const inheritedEngine: PhysicsEngine =
      targetWs?.defaultPhysicsEngine === "mujoco" ? "mujoco" : "kinematic";
    const selectedTemplate = input.robotTemplateId
      ? findRobotTemplate(input.robotTemplateId)
      : null;

    const primaryProject = selectedTemplate
      ? buildProjectSnapshotFromRobotTemplate({
          projectId: makeUniqueProjectId(input.machineName, projects),
          projectName: input.machineName,
          templateSlug: selectedTemplate.id.replace(/^tpl-hiyelx-/, ""),
          template: selectedTemplate,
          physicsEngine: inheritedEngine,
          updatedAt: new Date().toISOString(),
        })
      : buildProjectFromV1Template(projects, {
          projectName: input.machineName,
          template: "blank",
          physicsEngine: inheritedEngine,
        });

    const machineArchetype =
      selectedTemplate?.category === "mobile"
        ? "mobile"
        : selectedTemplate?.category === "manipulator"
          ? "manipulator"
          : "custom";

    const fallbackLocId =
      input.locationId ||
      workspaceState.locations.find((l) => l.workspaceId === input.workspaceId)?.id ||
      `${input.workspaceId}-loc-default`;

    const machine = createMachineRecord({
      ...(controlPlaneRepo.configured ? { id: generateControlPlaneUuid() } : {}),
      machineName: input.machineName,
      workspaceId: input.workspaceId,
      locationId: fallbackLocId,
      archetype: machineArchetype,
      computeTarget: "local-runtime",
      primaryProjectId: primaryProject.id,
      existingMachines: workspaceState.machines,
    });

    let initialEnvScene: SharedSimulationScene | null = null;
    if (selectedTemplate) {
      const envTpl = findEnvironmentTemplate(selectedTemplate.recommendedEnvTemplateId);
      if (envTpl) {
        initialEnvScene = envTpl.buildScene();
        setEnvironmentsByMachine((prev) => ({
          ...prev,
          [machine.id]: initialEnvScene!,
        }));
      }
    }

    setProjects((prev) => [primaryProject, ...prev]);
    setWorkspaceState((prev) => ({
      ...prev,
      activeWorkspaceId: input.workspaceId,
      machines: {
        ...prev.machines,
        [machine.id]: machine,
      },
    }));
    hydrateWorkspace(primaryProject, "configurator");
    syncMachineUpsertToCloud(machine, primaryProject.robotYaml, initialEnvScene);
  }

  function handleMoveMachineLocation(machineId: string, nextLocationId: string) {
    setWorkspaceState((prev) => {
      const current = prev.machines[machineId] ?? findMachineByProjectId(machineId, prev.machines);
      if (!current) return prev;
      const targetLoc = prev.locations.find((l) => l.id === nextLocationId);
      const nextRollout: RolloutTag =
        targetLoc?.environment === "production"
          ? "stable"
          : targetLoc?.environment === "staging"
            ? "staging"
            : current.rolloutTag;
      return {
        ...prev,
        machines: {
          ...prev.machines,
          [current.id]: {
            ...current,
            locationId: nextLocationId,
            rolloutTag: nextRollout,
          },
        },
      };
    });
  }

  function handleEditMachine(
    machineId: string,
    patch: {
      readonly name: string;
      readonly archetype?: MachineArchetype;
      readonly host?: string;
    },
  ) {
    const cleanName = patch.name.trim();
    if (!cleanName) return;
    const targetMachine = workspaceState.machines[machineId];
    if (!targetMachine) return;
    const nextSlug = normalizeControlPlaneSlug(cleanName, "machine");
    const nextArchetype = patch.archetype ?? targetMachine.archetype;
    const cleanHost = patch.host?.trim();

    setWorkspaceState((prev) => {
      const current = prev.machines[machineId];
      if (!current) return prev;
      const nextParts = cleanHost
        ? current.parts.map((part, idx) =>
            part.role === "main" || idx === 0 ? { ...part, host: cleanHost } : part,
          )
        : current.parts;
      return {
        ...prev,
        machines: {
          ...prev.machines,
          [current.id]: {
            ...current,
            name: cleanName,
            slug: nextSlug,
            archetype: nextArchetype,
            parts: nextParts,
          },
        },
      };
    });

    let updatedRobotYaml: string | undefined;
    setProjects((prev) =>
      prev.map((proj) => {
        if (proj.id !== targetMachine.projectId) return proj;
        const parsed = validateRobotConfigYaml(proj.robotYaml);
        const nextYaml = parsed.ok
          ? patchRobotConfigYamlRoundTrip(proj.robotYaml, {
              ...parsed.config,
              robot: { ...parsed.config.robot, name: cleanName },
            })
          : proj.robotYaml;
        updatedRobotYaml = nextYaml;
        return {
          ...proj,
          manifest: {
            ...proj.manifest,
            project: { ...proj.manifest.project, name: cleanName },
          },
          robotYaml: nextYaml,
          updatedAt: new Date().toISOString(),
        };
      }),
    );

    if (targetMachine.projectId === activeProjectId) {
      setManifest((prev) => ({
        ...prev,
        project: { ...prev.project, name: cleanName },
      }));
      if (validation.ok) {
        const nextActiveYaml = patchRobotConfigYamlRoundTrip(workingRobotYaml, {
          ...validation.config,
          robot: { ...validation.config.robot, name: cleanName },
        });
        updatedRobotYaml = nextActiveYaml;
        applyConfigUpdate({
          ...validation.config,
          robot: { ...validation.config.robot, name: cleanName },
        });
      }
    }

    if (controlPlaneRepo.configured && isUuid(machineId)) {
      void runWithCloudToken((tok) =>
        controlPlaneRepo.updateMachine(
          machineId,
          {
            name: cleanName,
            slug: nextSlug,
            archetype: nextArchetype,
            ...(updatedRobotYaml !== undefined ? { robotYaml: updatedRobotYaml } : {}),
          },
          tok,
        ),
      ).then((res) => {
        if (res.ok) {
          setCloudSyncStatus({
            state: "synced",
            message: `Updated "${cleanName}" in Supabase`,
          });
        } else {
          setCloudSyncStatus({
            state: "error",
            message: res.error ?? `Failed to update "${cleanName}" in Supabase.`,
          });
        }
      });
    }
  }

  function handleRenameMachine(machineId: string, nextName: string) {
    handleEditMachine(machineId, { name: nextName });
  }

  function handleDeleteMachine(machineId: string) {
    const target = workspaceState.machines[machineId];
    if (!target) return;
    const remainingProjects = projects.filter((item) => item.id !== target.projectId);
    setProjects(remainingProjects);
    if (target.projectId === activeProjectId) {
      if (remainingProjects[0]) {
        hydrateWorkspace(remainingProjects[0], "projects");
      } else {
        hydrateWorkspace(createBlankFallbackProject(), "projects");
      }
    }
    setWorkspaceState((prev) => {
      const nextMachines = { ...prev.machines };
      delete nextMachines[machineId];
      return {
        ...prev,
        machines: nextMachines,
      };
    });
    setEnvironmentsByMachine((prev) =>
      removeMachineKeysFromMap(prev, machineId, target.projectId),
    );
    setMotionHandoffsByMachine((prev) =>
      removeMachineKeysFromMap(prev, machineId, target.projectId),
    );
    setLocalReplayTimelinesByMachine((prev) =>
      removeMachineKeysFromMap(prev, machineId, target.projectId),
    );
    setDiagnosticLogsByMachine((prev) =>
      removeMachineKeysFromMap(prev, machineId, target.projectId),
    );
    setLiveMachineSamplesByMachine((prev) =>
      removeMachineKeysFromMap(prev, machineId, target.projectId),
    );
    clearMachinePendingCloudUpsert(machineId);
    purgeMachineLocalStorage({ machineId, projectId: target.projectId });

    if (controlPlaneRepo.configured && isUuid(machineId)) {
      void runWithCloudToken((tok) => controlPlaneRepo.deleteMachine(machineId, tok)).then((res) => {
        if (res.ok) {
          setCloudSyncStatus({
            state: "synced",
            message: `Deleted "${target.name}" from Supabase`,
          });
        } else {
          setCloudSyncStatus({
            state: "error",
            message: res.error ?? `Failed to delete "${target.name}" from Supabase.`,
          });
        }
      });
    }
  }

  function handleAddPart(part: MachinePart) {
    setWorkspaceState((prev) => {
      const current = ensureMachineRecordForProject(activeProjectId, prev);
      return {
        ...prev,
        machines: {
          ...prev.machines,
          [current.id]: {
            ...current,
            parts: [...current.parts, part],
          },
        },
      };
    });
  }

  function handleUpdatePart(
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
  ) {
    setWorkspaceState((prev) => {
      const current = ensureMachineRecordForProject(activeProjectId, prev);
      return {
        ...prev,
        machines: {
          ...prev.machines,
          [current.id]: {
            ...current,
            parts: current.parts.map((part) =>
              part.id === partId ? { ...part, ...patch } : part,
            ),
          },
        },
      };
    });
  }

  function handleChangeComputeTarget(nextTarget: MachineComputeTarget) {
    // Pre-Seed lock: Edge Hardware is locked; always run on Local Runtime (127.0.0.1).
    const normalized = normalizeComputeTarget(nextTarget);
    if (normalized === "edge-hardware") return;
    setWorkspaceState((prev) => {
      const current = ensureMachineRecordForProject(activeProjectId, prev);
      return {
        ...prev,
        machines: {
          ...prev.machines,
          [current.id]: {
            ...current,
            computeTarget: "local-runtime",
            parts: current.parts.map((part) => {
              if (part.role !== "main") return part;
              return {
                ...part,
                name: "Local Workstation Host",
                host: "127.0.0.1",
                status: connectedOrigin ? "online" : "offline",
              };
            }),
          },
        },
      };
    });
    if (validation.ok && validation.config.backend !== "sim") {
      applyConfigUpdate({
        ...validation.config,
        backend: "sim",
      });
    }
  }

  function handleRemovePart(partId: string) {
    setWorkspaceState((prev) => {
      const current = ensureMachineRecordForProject(activeProjectId, prev);
      const remaining = current.parts.filter((p) => p.id !== partId || p.role === "main");
      const nextActive =
        current.activePartId === partId ? (remaining[0]?.id ?? "main-controller") : current.activePartId;
      return {
        ...prev,
        machines: {
          ...prev.machines,
          [current.id]: {
            ...current,
            activePartId: nextActive,
            parts: remaining,
          },
        },
      };
    });
  }

  function captureBuilderHistorySnapshot(): BuilderHistorySnapshot {
    return {
      robotYaml: workingRobotYaml,
      graph,
      folders: [...(activeMachineRecord.folders ?? [])],
      componentFolders: { ...(activeMachineRecord.componentFolders ?? {}) },
    };
  }

  function pushBuilderUndoSnapshot() {
    const snap = captureBuilderHistorySnapshot();
    setUndoStack((prev) => [...prev.slice(-39), snap]);
    setRedoStack([]);
  }

  function restoreBuilderSnapshot(snapshot: BuilderHistorySnapshot) {
    setWorkingRobotYaml(snapshot.robotYaml);
    setGraph(snapshot.graph);
    const parsed = validateRobotConfigYaml(snapshot.robotYaml);
    if (parsed.ok) {
      const reconciled = reconcileGraphFromComponents(
        snapshot.graph,
        layout.positions,
        parsed.config.components,
      );
      setLayout({ schema_version: "1", positions: reconciled.positions });
    }
    setWorkspaceState((prev) => {
      const current = ensureMachineRecordForProject(activeProjectId, prev);
      return {
        ...prev,
        machines: {
          ...prev.machines,
          [current.id]: {
            ...current,
            folders: snapshot.folders,
            componentFolders: snapshot.componentFolders,
          },
        },
      };
    });
  }

  function handleUndoBuilder() {
    if (undoStack.length === 0) return;
    const previous = undoStack[undoStack.length - 1]!;
    const currentSnap = captureBuilderHistorySnapshot();
    setUndoStack((prev) => prev.slice(0, -1));
    setRedoStack((prev) => [...prev.slice(-39), currentSnap]);
    restoreBuilderSnapshot(previous);
  }

  function handleRedoBuilder() {
    if (redoStack.length === 0) return;
    const nextSnap = redoStack[redoStack.length - 1]!;
    const currentSnap = captureBuilderHistorySnapshot();
    setRedoStack((prev) => prev.slice(0, -1));
    setUndoStack((prev) => [...prev.slice(-39), currentSnap]);
    restoreBuilderSnapshot(nextSnap);
  }

  function handleAddFolder(name: string) {
    const clean = name.trim();
    if (!clean) return;
    pushBuilderUndoSnapshot();
    setWorkspaceState((prev) => {
      const current = ensureMachineRecordForProject(activeProjectId, prev);
      const existing = current.folders ?? [];
      const id = `folder-${slugifyName(clean)}-${Date.now().toString(36).slice(-3)}`;
      return {
        ...prev,
        machines: {
          ...prev.machines,
          [current.id]: {
            ...current,
            folders: [...existing, { id, name: clean }],
          },
        },
      };
    });
  }

  function handleDeleteFolder(folderId: string) {
    pushBuilderUndoSnapshot();
    setWorkspaceState((prev) => {
      const current = ensureMachineRecordForProject(activeProjectId, prev);
      const nextFolders = (current.folders ?? []).filter((f) => f.id !== folderId);
      const nextMap: Record<string, string> = {};
      for (const [compId, assignedFolderId] of Object.entries(current.componentFolders ?? {})) {
        if (assignedFolderId !== folderId) nextMap[compId] = assignedFolderId;
      }
      return {
        ...prev,
        machines: {
          ...prev.machines,
          [current.id]: {
            ...current,
            folders: nextFolders,
            componentFolders: nextMap,
          },
        },
      };
    });
  }

  function handleAssignComponentFolder(componentId: string, folderId: string | null) {
    setWorkspaceState((prev) => {
      const current = ensureMachineRecordForProject(activeProjectId, prev);
      const nextMap = { ...(current.componentFolders ?? {}) };
      if (folderId) {
        nextMap[componentId] = folderId;
      } else {
        delete nextMap[componentId];
      }
      return {
        ...prev,
        machines: {
          ...prev.machines,
          [current.id]: {
            ...current,
            componentFolders: nextMap,
          },
        },
      };
    });
  }

  function handleCreateFragment(fragment: FragmentDefinition) {
    setWorkspaceState((prev) => ({
      ...prev,
      fragments: [fragment, ...prev.fragments],
    }));
  }

  function handleAttachFragmentToActivePart(attachment: FragmentAttachment) {
    setWorkspaceState((prev) => {
      const current = ensureMachineRecordForProject(activeProjectId, prev);
      return {
        ...prev,
        machines: {
          ...prev.machines,
          [current.id]: {
            ...current,
            parts: current.parts.map((part) =>
              part.id === current.activePartId
                ? { ...part, fragmentAttachments: [...part.fragmentAttachments, attachment] }
                : part,
            ),
          },
        },
      };
    });
  }

  function handleToggleAttachmentDisabled(attachmentId: string) {
    setWorkspaceState((prev) => {
      const current = ensureMachineRecordForProject(activeProjectId, prev);
      return {
        ...prev,
        machines: {
          ...prev.machines,
          [current.id]: {
            ...current,
            parts: current.parts.map((part) =>
              part.id === current.activePartId
                ? {
                    ...part,
                    fragmentAttachments: part.fragmentAttachments.map((att) =>
                      att.id === attachmentId ? { ...att, disabled: !att.disabled } : att,
                    ),
                  }
                : part,
            ),
          },
        },
      };
    });
  }

  function handleRemoveAttachment(attachmentId: string) {
    setWorkspaceState((prev) => {
      const current = ensureMachineRecordForProject(activeProjectId, prev);
      return {
        ...prev,
        machines: {
          ...prev.machines,
          [current.id]: {
            ...current,
            parts: current.parts.map((part) =>
              part.id === current.activePartId
                ? {
                    ...part,
                    fragmentAttachments: part.fragmentAttachments.filter(
                      (att) => att.id !== attachmentId,
                    ),
                  }
                : part,
            ),
          },
        },
      };
    });
  }

  function updateActivePart(updater: (part: MachinePart) => MachinePart) {
    setWorkspaceState((prev) => {
      const current = ensureMachineRecordForProject(activeProjectId, prev);
      return {
        ...prev,
        machines: {
          ...prev.machines,
          [current.id]: {
            ...current,
            parts: current.parts.map((part) =>
              part.id === current.activePartId ? updater(part) : part,
            ),
          },
        },
      };
    });
  }

  function handleAddPartService(service: PartServiceBlock) {
    updateActivePart((part) => ({
      ...part,
      services: [...getPartServices(part), service],
    }));
  }

  function handleUpdatePartService(
    serviceId: string,
    patch: Partial<Omit<PartServiceBlock, "id">>,
  ) {
    updateActivePart((part) => ({
      ...part,
      services: getPartServices(part).map((s) =>
        s.id === serviceId ? { ...s, ...patch } : s,
      ),
    }));
  }

  function handleTogglePartService(serviceId: string) {
    updateActivePart((part) => ({
      ...part,
      services: getPartServices(part).map((s) =>
        s.id === serviceId ? { ...s, enabled: !s.enabled } : s,
      ),
    }));
  }

  function handleRemovePartService(serviceId: string) {
    updateActivePart((part) => ({
      ...part,
      services: getPartServices(part).filter((s) => s.id !== serviceId),
    }));
  }

  function handleAddPartTrigger(trigger: PartTriggerBlock) {
    updateActivePart((part) => ({
      ...part,
      triggers: [trigger, ...getPartTriggers(part)],
    }));
  }

  function handleUpdatePartTrigger(
    triggerId: string,
    patch: Partial<Omit<PartTriggerBlock, "id">>,
  ) {
    updateActivePart((part) => ({
      ...part,
      triggers: getPartTriggers(part).map((t) =>
        t.id === triggerId ? { ...t, ...patch } : t,
      ),
    }));
  }

  function handleTogglePartTrigger(triggerId: string) {
    updateActivePart((part) => ({
      ...part,
      triggers: getPartTriggers(part).map((t) =>
        t.id === triggerId ? { ...t, enabled: !t.enabled } : t,
      ),
    }));
  }

  function handleRemovePartTrigger(triggerId: string) {
    updateActivePart((part) => ({
      ...part,
      triggers: getPartTriggers(part).filter((t) => t.id !== triggerId),
    }));
  }

  function handleAddPartJob(job: PartJobBlock) {
    updateActivePart((part) => ({
      ...part,
      jobs: [job, ...getPartJobs(part)],
    }));
  }

  function handleUpdatePartJob(
    jobId: string,
    patch: Partial<Omit<PartJobBlock, "id">>,
  ) {
    updateActivePart((part) => ({
      ...part,
      jobs: getPartJobs(part).map((j) =>
        j.id === jobId ? { ...j, ...patch } : j,
      ),
    }));
  }

  function handleTogglePartJob(jobId: string) {
    updateActivePart((part) => ({
      ...part,
      jobs: getPartJobs(part).map((j) => (j.id === jobId ? { ...j, enabled: !j.enabled } : j)),
    }));
  }

  function handleRemovePartJob(jobId: string) {
    updateActivePart((part) => ({
      ...part,
      jobs: getPartJobs(part).filter((j) => j.id !== jobId),
    }));
  }

  function handleToggleFavoriteTemplate(templateId: string) {
    setWorkspaceState((prev) => {
      const current = prev.favoriteTemplateIds ?? [];
      const exists = current.includes(templateId);
      return {
        ...prev,
        favoriteTemplateIds: exists
          ? current.filter((id) => id !== templateId)
          : [...current, templateId],
      };
    });
  }

  function handleApplyRobotTemplate(template: RobotTemplateSpec) {
    if (!validation.ok) return;
    pushBuilderUndoSnapshot();
    const installedComponents = template.components.map((comp) => ({
      id: comp.suggestedId,
      category: comp.category,
      model: comp.model,
      depends_on: [...comp.dependsOn],
      ...(comp.bindTo ? { bind_to: { ...comp.bindTo } } : {}),
      settings: { ...comp.settings },
    }));
    const { design_ref: _prevDesignRef, ...restRobot } = validation.config.robot;
    const nextRobot = template.designRef
      ? { ...restRobot, design_ref: template.designRef }
      : restRobot;
    applyConfigUpdate(
      {
        ...validation.config,
        robot: nextRobot,
        components: installedComponents,
      },
      true,
    );

    if ((template.services && template.services.length > 0) || (template.triggers && template.triggers.length > 0)) {
      updateActivePart((part) => {
        const curServices = getPartServices(part);
        const curTriggers = getPartTriggers(part);
        const newServices = (template.services ?? []).filter(
          (s) => !curServices.some((existing) => existing.serviceType === s.serviceType),
        );
        const newTriggers = (template.triggers ?? []).filter(
          (t) => !curTriggers.some((existing) => existing.id === t.id),
        );
        return {
          ...part,
          services: [...curServices, ...newServices],
          triggers: [...newTriggers, ...curTriggers],
        };
      });
    }

    const recEnv = findEnvironmentTemplate(template.recommendedEnvTemplateId);
    if (recEnv && !environmentsByMachine[activeMachineId] && !environmentsByMachine[activeProjectId]) {
      setSharedScene(recEnv.buildScene());
    }
  }

  function handleApplyAssistedRecipe(recipe: AssistedSetupRecipe) {
    if (validation.ok) {
      const existingIds = new Set(validation.config.components.map((c) => c.id));
      const addedComponents = [...validation.config.components];
      for (const item of recipe.componentModels) {
        const spec = BUILTIN_COMPONENT_CATALOG.find((c) => c.model === item.model);
        if (!spec) continue;
        let candidateId = item.suggestedId;
        let suffix = 2;
        while (existingIds.has(candidateId)) {
          candidateId = `${item.suggestedId}_${suffix}`;
          suffix += 1;
        }
        existingIds.add(candidateId);
        addedComponents.push({
          id: candidateId,
          category: spec.category,
          model: spec.model,
          depends_on: [],
          settings: { ...spec.defaultSettings },
        });
      }
      applyConfigUpdate(
        {
          ...validation.config,
          components: addedComponents,
        },
        true,
      );
    }

    updateActivePart((part) => {
      const curServices = getPartServices(part);
      const curModules = getPartModules(part);
      const curTriggers = getPartTriggers(part);
      const curJobs = getPartJobs(part);

      const newServices = recipe.services.filter(
        (s) => !curServices.some((existing) => existing.serviceType === s.serviceType),
      );
      const newModules = recipe.modules.filter(
        (m) => !curModules.some((existing) => existing.packageName === m.packageName),
      );
      const newTriggers = recipe.triggers.filter(
        (t) => !curTriggers.some((existing) => existing.id === t.id),
      );
      const newJobs = recipe.jobs.filter(
        (j) => !curJobs.some((existing) => existing.id === j.id),
      );

      return {
        ...part,
        services: [...curServices, ...newServices],
        modules: [...curModules, ...newModules],
        triggers: [...newTriggers, ...curTriggers],
        jobs: [...newJobs, ...curJobs],
      };
    });
  }

  function handleVerifyRevisionInSim(fragmentId: string, revision: string) {
    setWorkspaceState((prev) => ({
      ...prev,
      fragments: prev.fragments.map((frag) =>
        frag.id === fragmentId
          ? {
              ...frag,
              revisions: frag.revisions.map((rev) =>
                rev.revision === revision
                  ? { ...rev, preflightPassed: true, simVerified: true }
                  : rev,
              ),
            }
          : frag,
      ),
    }));
  }

  function handlePromoteFragment(
    fragmentId: string,
    targetTag: RolloutTag,
    targetRevision: string,
  ): RolloutAuditEntry {
    const frag = workspaceState.fragments.find((f) => f.id === fragmentId);
    const actor = workspaceState.session.profile?.fullName ?? "Workspace Owner";
    if (!frag) {
      return {
        id: `audit-err-${Date.now().toString(36)}`,
        timestamp: new Date().toISOString(),
        actor,
        fragmentRef: fragmentId,
        fromTag: null,
        toTag: targetTag,
        revision: targetRevision,
        affectedMachineIds: [],
        status: "blocked_preflight",
        reason: "Fragment not found",
      };
    }
    const result = promoteFragmentTag({
      fragment: frag,
      targetTag,
      targetRevision,
      actor,
      machines: workspaceState.machines,
      requirePreflight: true,
    });
    setWorkspaceState((prev) => ({
      ...prev,
      fragments: result.ok
        ? prev.fragments.map((f) => (f.id === fragmentId ? result.fragment : f))
        : prev.fragments,
      rolloutAudit: [result.auditEntry, ...prev.rolloutAudit].slice(0, 50),
    }));
    return result.auditEntry;
  }

  function handleUpdateMaintenanceWindow(locationId: string, next: MaintenanceWindow) {
    setWorkspaceState((prev) => ({
      ...prev,
      locations: prev.locations.map((loc) =>
        loc.id === locationId ? { ...loc, maintenanceWindow: next } : loc,
      ),
    }));
  }

  function hydrateWorkspace(project: StoredStudioProject, nextView?: StudioViewId) {
    const parsedGraph = parseRobotGraphYaml(project.graphYaml);
    setActiveProjectId(project.id);
    setManifest(project.manifest);
    setSavedRobotYaml(project.robotYaml);
    setWorkingRobotYaml(project.robotYaml);
    setGraph(parsedGraph);
    setSavedGraphYaml(serializeRobotGraphYaml(parsedGraph));
    setLayout(project.layout);
    const parsed = validateRobotConfigYaml(project.robotYaml);
    setWorkflow(createStarterWorkflow(parsed.ok ? parsed.config : null));
    setSelectedNodeId(null);
    setUndoStack([]);
    setRedoStack([]);
    setActiveProfile(project.manifest.workspace.default_profile);
    if (nextView !== undefined) {
      setActiveView(nextView);
    }
  }

  function handleOpenProject(
    projectId: string,
    targetView:
      | "configurator"
      | "builder"
      | "kinematics"
      | "simulation"
      | "replay"
      | "monitor" = "configurator",
  ) {
    const found = projects.find((item) => item.id === projectId);
    if (!found) return;
    registerProjectMachine(found.id);
    if (found.id === activeProjectId && found.robotYaml === savedRobotYaml) {
      setActiveView(targetView);
      return;
    }
    hydrateWorkspace(found, targetView);
  }

  function loadTemplate(template: StarterTemplate) {
    const created = buildProjectFromStarter(projects, template);
    setProjects((prev) => [created, ...prev]);
    registerProjectMachine(created.id);
    hydrateWorkspace(created, "configurator");
  }

  function handleDuplicateProject(projectId: string) {
    const source = projects.find((item) => item.id === projectId);
    if (!source) return;
    const copyId = makeUniqueProjectId(`${source.id}-copy`, projects);
    const copyName = `${source.manifest.project.name} Copy`;
    const copy: StoredStudioProject = {
      ...source,
      id: copyId,
      manifest: {
        ...source.manifest,
        project: {
          ...source.manifest.project,
          id: copyId,
          name: copyName,
        },
      },
      updatedAt: new Date().toISOString(),
    };
    const parentMachine = findMachineByProjectId(projectId, workspaceState.machines);
    const targetWorkspaceId = parentMachine?.workspaceId ?? activeWorkspace.id;
    const targetLocationId =
      parentMachine?.locationId ??
      workspaceState.locations.find((l) => l.workspaceId === targetWorkspaceId)?.id ??
      `${targetWorkspaceId}-loc-default`;
    const duplicatedMachine = createMachineRecord({
      ...(controlPlaneRepo.configured ? { id: generateControlPlaneUuid() } : {}),
      machineName: copyName,
      workspaceId: targetWorkspaceId,
      locationId: targetLocationId,
      archetype: parentMachine?.archetype ?? "custom",
      computeTarget: normalizeComputeTarget(parentMachine?.computeTarget),
      primaryProjectId: copyId,
      existingMachines: workspaceState.machines,
    });
    const parentEnvScene = parentMachine ? environmentsByMachine[parentMachine.id] ?? null : null;
    if (parentEnvScene) {
      setEnvironmentsByMachine((prev) => ({
        ...prev,
        [duplicatedMachine.id]: parentEnvScene,
      }));
    }
    setProjects((prev) => [copy, ...prev]);
    setWorkspaceState((prev) => ({
      ...prev,
      machines: {
        ...prev.machines,
        [duplicatedMachine.id]: duplicatedMachine,
      },
    }));
    syncMachineUpsertToCloud(duplicatedMachine, copy.robotYaml, parentEnvScene);
  }

  function handleCreateMachineFromCommunity(
    pkg: CommunityMachinePackage,
    target: {
      readonly workspaceId: string;
      readonly locationId: string;
      readonly machineName: string;
      readonly computeTarget: MachineComputeTarget;
    },
  ) {
    const cleanName = target.machineName.trim() || pkg.name;
    const base = createStarterProjectSnapshot(
      "blank-robot",
      makeUniqueProjectId(cleanName, projects),
      cleanName,
    );
    const parsed = validateRobotConfigYaml(pkg.robotYaml);
    let nextGraphYaml = base.graphYaml;
    let nextLayout = base.layout;
    let nextManifest = base.manifest;
    if (parsed.ok) {
      const reconciled = reconcileGraphFromComponents(
        parseRobotGraphYaml(base.graphYaml),
        base.layout.positions,
        parsed.config.components,
      );
      nextGraphYaml = serializeRobotGraphYaml(reconciled.graph);
      nextLayout = { schema_version: "1", positions: reconciled.positions };
      nextManifest = {
        ...base.manifest,
        project: {
          ...base.manifest.project,
          name: cleanName,
        },
      };
    }

    const createdProject: StoredStudioProject = {
      id: nextManifest.project.id,
      manifest: nextManifest,
      robotYaml: pkg.robotYaml,
      graphYaml: nextGraphYaml,
      layout: nextLayout,
      updatedAt: new Date().toISOString(),
    };

    const fallbackLocId =
      target.locationId ||
      workspaceState.locations.find((l) => l.workspaceId === target.workspaceId)?.id ||
      `${target.workspaceId}-loc-default`;
    const createdMachineBase = createMachineRecord({
      ...(controlPlaneRepo.configured ? { id: generateControlPlaneUuid() } : {}),
      workspaceId: target.workspaceId,
      locationId: fallbackLocId,
      machineName: cleanName,
      primaryProjectId: createdProject.id,
      archetype: pkg.archetype,
      computeTarget: target.computeTarget,
      existingMachines: workspaceState.machines,
    });
    const createdMachine = {
      ...createdMachineBase,
      forkedFromRef: pkg.ref,
    };

    const parsedEnv = parseEnvironmentYaml(pkg.environmentYaml);
    if (parsedEnv.ok) {
      setEnvironmentsByMachine((prev) => ({
        ...prev,
        [createdMachine.id]: parsedEnv.scene,
      }));
    }

    setProjects((prev) => [createdProject, ...prev]);
    setWorkspaceState((prev) => {
      const existingPackages = prev.communityMachines ?? DEFAULT_COMMUNITY_MACHINES;
      return {
        ...prev,
        activeWorkspaceId: target.workspaceId,
        machines: {
          ...prev.machines,
          [createdMachine.id]: createdMachine,
        },
        communityMachines: existingPackages.map((item) =>
          item.id === pkg.id ? { ...item, forksCount: item.forksCount + 1 } : item,
        ),
      };
    });
    syncMachineUpsertToCloud(
      createdMachine,
      createdProject.robotYaml,
      parsedEnv.ok ? parsedEnv.scene : null,
    );
    setPublicCommunityOpen(false);
    hydrateWorkspace(createdProject, "configurator");
    const targetWs = workspaceState.workspaces.find((w) => w.id === target.workspaceId);
    if (targetWs) {
      syncBrowserPath(
        buildStudioPath({
          kind: "machine",
          workspaceSlug: targetWs.slug,
          machineSlug: createdMachine.slug,
        }),
      );
    }
  }

  function handlePublishMachineToCommunity(payload: {
    readonly machineId: string;
    readonly name: string;
    readonly slug: string;
    readonly version: string;
    readonly license: CommunityLicense;
    readonly summary: string;
    readonly tags: readonly string[];
    readonly readmeMd: string;
  }) {
    const profile = workspaceState.session.profile;
    const machine = workspaceState.machines[payload.machineId];
    if (!profile || !machine) return;
    const project = projects.find((p) => p.id === machine.projectId);
    const robotYamlText =
      machine.projectId === activeProjectId ? workingRobotYaml : (project?.robotYaml ?? "");
    const parsedRobot = validateRobotConfigYaml(robotYamlText);
    const machineEnvScene = resolveMachineEnvironment(environmentsByMachine, {
      machineId: machine.id,
      projectId: machine.projectId,
      template: project?.manifest.project.template ?? null,
    });
    const envYamlText = serializeEnvironmentYaml(machineEnvScene);
    const ws =
      workspaceState.workspaces.find((w) => w.id === machine.workspaceId) ?? activeWorkspace;
    const mainPy = generateMachinePythonSdkCode({
      machine,
      projectName: payload.name,
      robotConfig: parsedRobot.ok ? parsedRobot.config : null,
      workspaceSlug: ws.slug,
    });
    const pyprojectToml = `[project]\nname = "${payload.slug}"\nversion = "${payload.version}"\nrequires-python = ">=3.12"\ndependencies = ["hiyelx>=2.0.0"]\n`;

    const existingList = workspaceState.communityMachines ?? DEFAULT_COMMUNITY_MACHINES;
    const { pkg } = buildCommunityMachinePackage({
      publisher: profile,
      machine,
      sourceWorkspaceSlug: ws.slug,
      name: payload.name,
      slug: payload.slug,
      summary: payload.summary,
      version: payload.version,
      license: payload.license,
      tags: payload.tags,
      simEngine: ws.defaultPhysicsEngine,
      dofCount: parsedRobot.ok ? parsedRobot.config.components.length : 6,
      designRef: parsedRobot.ok ? (parsedRobot.config.robot.design_ref ?? null) : null,
      readmeMd: payload.readmeMd,
      robotYaml: robotYamlText,
      environmentYaml: envYamlText,
      routes: [],
      codeFiles: [
        { path: "main.py", language: "python", content: mainPy },
        { path: "pyproject.toml", language: "toml", content: pyprojectToml },
      ],
      existingPackages: existingList,
    });

    setWorkspaceState((prev) => {
      const currentList = prev.communityMachines ?? DEFAULT_COMMUNITY_MACHINES;
      const withoutPrev = currentList.filter((item) => item.id !== pkg.id && item.ref !== pkg.ref);
      return {
        ...prev,
        communityMachines: [pkg, ...withoutPrev],
        machines: {
          ...prev.machines,
          [machine.id]: {
            ...machine,
            publishedCommunityRef: pkg.ref,
          },
        },
      };
    });

    const token = cloudAccessTokenRef.current;
    if (controlPlaneRepo.configured && token) {
      void controlPlaneRepo.publishCommunityMachine(pkg, token);
      if (isUuid(machine.id)) {
        void controlPlaneRepo.updateMachine(
          machine.id,
          { publishedCommunityRef: pkg.ref },
          token,
        );
      }
    }

    setCommunitySubView({
      kind: "package",
      username: pkg.publisherUsername,
      slug: pkg.slug,
    });
    setActiveView("community");
    syncBrowserPath(
      buildStudioPath({
        kind: "community_machine",
        username: pkg.publisherUsername,
        slug: pkg.slug,
      }),
    );
  }

  function handleToggleCommunityStar(pkgId: string) {
    setWorkspaceState((prev) => {
      const currentStars = prev.starredCommunityIds ?? [];
      const alreadyStarred = currentStars.includes(pkgId);
      const nextStars = alreadyStarred
        ? currentStars.filter((id) => id !== pkgId)
        : [...currentStars, pkgId];
      const list = prev.communityMachines ?? DEFAULT_COMMUNITY_MACHINES;
      return {
        ...prev,
        starredCommunityIds: nextStars,
        communityMachines: list.map((pkg) =>
          pkg.id === pkgId
            ? { ...pkg, starsCount: Math.max(0, pkg.starsCount + (alreadyStarred ? -1 : 1)) }
            : pkg,
        ),
      };
    });
  }

  function handleOpenCommunity(nextSubView: CommunitySubView = { kind: "explore" }) {
    setActiveLegalDoc(null);
    setCommunitySubView(nextSubView);
    if (!workspaceState.session.authenticated) {
      setPublicCommunityOpen(true);
    } else {
      setActiveView("community");
    }
    if (nextSubView.kind === "explore") {
      syncBrowserPath(buildStudioPath({ kind: "community" }));
    } else if (nextSubView.kind === "profile") {
      syncBrowserPath(
        buildStudioPath({ kind: "developer_profile", username: nextSubView.username }),
      );
    } else {
      syncBrowserPath(
        buildStudioPath({
          kind: "community_machine",
          username: nextSubView.username,
          slug: nextSubView.slug,
        }),
      );
    }
  }

  function handleImportYaml(name: string, yamlText: string) {
    const base = createStarterProjectSnapshot(
      "blank-robot",
      makeUniqueProjectId(name, projects),
      name,
    );
    const parsed = validateRobotConfigYaml(yamlText);
    let nextGraphYaml = base.graphYaml;
    let nextLayout = base.layout;
    let nextManifest = base.manifest;
    if (parsed.ok) {
      const reconciled = reconcileGraphFromComponents(
        parseRobotGraphYaml(base.graphYaml),
        base.layout.positions,
        parsed.config.components,
      );
      nextGraphYaml = serializeRobotGraphYaml(reconciled.graph);
      nextLayout = { schema_version: "1", positions: reconciled.positions };
      nextManifest = {
        ...base.manifest,
        project: {
          ...base.manifest.project,
          name: parsed.config.robot.name || name,
        },
      };
    }
    const imported: StoredStudioProject = {
      id: nextManifest.project.id,
      manifest: nextManifest,
      robotYaml: yamlText,
      graphYaml: nextGraphYaml,
      layout: nextLayout,
      updatedAt: new Date().toISOString(),
    };
    const fallbackLocId =
      workspaceState.locations.find((l) => l.workspaceId === activeWorkspace.id)?.id ??
      `${activeWorkspace.id}-loc-default`;
    const importedMachine = createMachineRecord({
      ...(controlPlaneRepo.configured ? { id: generateControlPlaneUuid() } : {}),
      machineName: nextManifest.project.name,
      workspaceId: activeWorkspace.id,
      locationId: fallbackLocId,
      archetype: "custom",
      computeTarget: "local-runtime",
      primaryProjectId: imported.id,
      existingMachines: workspaceState.machines,
    });
    setProjects((prev) => [imported, ...prev]);
    setWorkspaceState((prev) => ({
      ...prev,
      machines: {
        ...prev.machines,
        [importedMachine.id]: importedMachine,
      },
    }));
    hydrateWorkspace(imported, "config");
    syncMachineUpsertToCloud(importedMachine, imported.robotYaml, null);
  }

  function handleExportYaml(project: StoredStudioProject) {
    if (typeof window === "undefined" || typeof URL.createObjectURL !== "function") return;
    const blob = new Blob([project.robotYaml], { type: "text/yaml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${project.id}.hiyelx.yaml`;
    link.click();
    URL.revokeObjectURL(url);
  }

  /**
   * Viam-style live bidirectional YAML handler:
   * - Never overwrites user text on syntax/schema errors (fail-closed).
   * - Whenever YAML parses cleanly, reconciles visual Robot Builder nodes,
   *   `depends_on` edges, Data Flow endpoints, and Project title immediately.
   */
  function handleYamlChange(nextYaml: string) {
    setWorkingRobotYaml(nextYaml);
    const parsed = validateRobotConfigYaml(nextYaml);
    if (!parsed.ok) return;

    const reconciled = reconcileGraphFromComponents(
      graph,
      layout.positions,
      parsed.config.components,
    );
    setGraph(reconciled.graph);
    setLayout({ schema_version: "1", positions: reconciled.positions });
    if (
      selectedNodeId !== null &&
      !reconciled.graph.nodes.some((node) => node.id === selectedNodeId)
    ) {
      setSelectedNodeId(null);
    }
    if (parsed.config.robot.name !== manifest.project.name) {
      setManifest((prev) => ({
        ...prev,
        project: {
          ...prev.project,
          name: parsed.config.robot.name,
        },
      }));
    }
  }

  function applyConfigUpdate(nextConfig: RobotConfig, syncGraph = false) {
    const nextYaml = patchRobotConfigYamlRoundTrip(workingRobotYaml, nextConfig);
    setWorkingRobotYaml(nextYaml);
    if (syncGraph) {
      const reconciled = reconcileGraphFromComponents(
        graph,
        layout.positions,
        nextConfig.components,
      );
      setGraph(reconciled.graph);
      setLayout({ schema_version: "1", positions: reconciled.positions });
    }
    if (nextConfig.robot.name !== manifest.project.name) {
      setManifest((prev) => ({
        ...prev,
        project: {
          ...prev.project,
          name: nextConfig.robot.name,
        },
      }));
    }
  }

  function handleAddComponent(
    spec: BuiltInModelSpec,
    options?: {
      readonly customId?: string;
      readonly dependsOn?: readonly string[];
      readonly initialSettings?: Record<string, unknown>;
      readonly folderId?: string | null;
      readonly frame?: ComponentFrame;
      readonly bindTo?: {
        readonly joint?: string;
        readonly mount?: string;
      };
    },
  ) {
    if (!validation.ok) return;
    pushBuilderUndoSnapshot();
    const baseName = spec.model.replaceAll(".", "_");
    const existingIds = new Set([
      ...graph.nodes.map((n) => n.id),
      ...validation.config.components.map((c) => c.id),
    ]);

    let candidateId: string;
    if (options?.customId && options.customId.trim().length > 0) {
      const clean = options.customId.trim();
      candidateId = clean;
      let suffix = 2;
      while (existingIds.has(candidateId)) {
        candidateId = `${clean}_${suffix}`;
        suffix += 1;
      }
    } else {
      let suffix = 1;
      candidateId = `${baseName}_${suffix}`;
      while (existingIds.has(candidateId)) {
        suffix += 1;
        candidateId = `${baseName}_${suffix}`;
      }
    }

    const validDeps = (options?.dependsOn ?? []).filter(
      (dep) => dep !== candidateId && existingIds.has(dep),
    );

    const nextEdges = [
      ...graph.edges,
      ...validDeps.map((dep) => ({
        id: `dep-${dep}-${candidateId}`,
        source: dep,
        target: candidateId,
        kind: "dependency" as const,
      })),
    ];

    const nextGraph: RobotGraphDocument = {
      ...graph,
      nodes: [
        ...graph.nodes,
        {
          id: candidateId,
          kind: nodeKindForCategory(spec.category),
          label: options?.customId ? candidateId : `${spec.label} (${candidateId})`,
          component_id: candidateId,
          category: spec.category,
          model: spec.model,
        },
      ],
      edges: nextEdges,
    };
    setGraph(nextGraph);
    setLayout({
      ...layout,
      positions: {
        ...layout.positions,
        [candidateId]: {
          x: 80 + ((nextGraph.nodes.length - 1) % 3) * 300,
          y: 90 + Math.floor((nextGraph.nodes.length - 1) / 3) * 190,
        },
      },
    });
    setSelectedNodeId(candidateId);

    if (options?.folderId) {
      handleAssignComponentFolder(candidateId, options.folderId);
    }

    const resolvedBindTo =
      options?.bindTo && (options.bindTo.joint || options.bindTo.mount)
        ? {
            ...(options.bindTo.joint ? { joint: options.bindTo.joint } : {}),
            ...(options.bindTo.mount ? { mount: options.bindTo.mount } : {}),
          }
        : undefined;

    const resolvedFrame = options?.frame ?? createDefaultComponentFrame("world");

    applyConfigUpdate({
      ...validation.config,
      components: [
        ...validation.config.components,
        {
          id: candidateId,
          category: spec.category,
          model: spec.model,
          depends_on: validDeps,
          ...(resolvedBindTo ? { bind_to: resolvedBindTo } : {}),
          frame: resolvedFrame,
          settings: { ...(options?.initialSettings ?? spec.defaultSettings) },
        },
      ],
    });
  }

  function handleAddComponentFromModal(payload: AddComponentModalPayload) {
    handleAddComponent(payload.spec, {
      customId: payload.customId,
      dependsOn: payload.dependsOn,
      initialSettings: payload.initialSettings,
      folderId: payload.folderId,
      ...(payload.frame ? { frame: payload.frame } : {}),
      ...(payload.bindTo ? { bindTo: payload.bindTo } : {}),
    });
  }

  function handleUpdateComponentSettings(
    componentId: string,
    nextSettings: Record<string, unknown>,
  ) {
    if (!validation.ok) return;
    pushBuilderUndoSnapshot();
    applyConfigUpdate({
      ...validation.config,
      components: validation.config.components.map((comp) =>
        comp.id === componentId ? { ...comp, settings: { ...nextSettings } } : comp,
      ),
    });
  }

  function handleUpdateComponentFrame(componentId: string, nextFrame: ComponentFrame) {
    if (!validation.ok) return;
    pushBuilderUndoSnapshot();
    applyConfigUpdate({
      ...validation.config,
      components: validation.config.components.map((comp) =>
        comp.id === componentId ? { ...comp, frame: nextFrame } : comp,
      ),
    });
  }

  function handleToggleComponentDependency(componentId: string, dependencyId: string) {
    if (!validation.ok || componentId === dependencyId) return;
    const targetComp = validation.config.components.find((c) => c.id === componentId);
    if (!targetComp) return;
    const exists = targetComp.depends_on.includes(dependencyId);
    const nextDeps = exists
      ? targetComp.depends_on.filter((dep) => dep !== dependencyId)
      : [...targetComp.depends_on, dependencyId];

    const nextConfig: RobotConfig = {
      ...validation.config,
      components: validation.config.components.map((comp) =>
        comp.id === componentId ? { ...comp, depends_on: nextDeps } : comp,
      ),
    };
    // Guard against introducing a dependency cycle.
    const nextYaml = patchRobotConfigYamlRoundTrip(workingRobotYaml, nextConfig);
    const rechecked = validateRobotConfigYaml(nextYaml);
    if (!rechecked.ok) return;

    pushBuilderUndoSnapshot();
    setWorkingRobotYaml(nextYaml);
    const reconciled = reconcileGraphFromComponents(
      graph,
      layout.positions,
      rechecked.config.components,
    );
    setGraph(reconciled.graph);
    setLayout({ schema_version: "1", positions: reconciled.positions });
  }

  function handleRemoveComponent(componentId: string) {
    if (!validation.ok) return;
    pushBuilderUndoSnapshot();
    const nextConfig: RobotConfig = {
      ...validation.config,
      components: validation.config.components
        .filter((c) => c.id !== componentId)
        .map((c) => ({
          ...c,
          depends_on: c.depends_on.filter((dep) => dep !== componentId),
          ...(c.frame && c.frame.parent === componentId
            ? { frame: { ...c.frame, parent: "world" } }
            : {}),
        })),
    };
    if (selectedNodeId === componentId) {
      setSelectedNodeId(null);
    }
    handleAssignComponentFolder(componentId, null);
    applyConfigUpdate(nextConfig, true);
  }

  function syncDependsOnFromGraph(nextGraph: RobotGraphDocument) {
    if (!validation.ok) return;
    const nextDag = validateDependencyDag(nextGraph);
    if (!nextDag.ok) return;
    const projected = projectDependsOn(nextGraph);
    applyConfigUpdate({
      ...validation.config,
      components: validation.config.components.map((comp) => ({
        ...comp,
        depends_on: projected[comp.id] ?? comp.depends_on,
      })),
    });
  }

  function handleConnectEdge(
    source: string,
    target: string,
    kind: StudioEdgeKind,
    topic?: string,
  ) {
    if (kind === "dependency" && source === target) return;
    pushBuilderUndoSnapshot();
    const edgeId = `${kind}-${source}-${target}-${Date.now().toString(36)}-${graph.edges.length + 1}`;
    const nextGraph: RobotGraphDocument = {
      ...graph,
      edges: [
        ...graph.edges,
        { id: edgeId, source, target, kind, ...(topic ? { topic } : {}) },
      ],
    };
    setGraph(nextGraph);
    if (kind === "dependency") {
      syncDependsOnFromGraph(nextGraph);
    }
  }

  function handleRemoveEdge(edgeId: string) {
    pushBuilderUndoSnapshot();
    const removed = graph.edges.find((e) => e.id === edgeId);
    const nextGraph: RobotGraphDocument = {
      ...graph,
      edges: graph.edges.filter((edge) => edge.id !== edgeId),
    };
    setGraph(nextGraph);
    if (removed?.kind === "dependency") {
      syncDependsOnFromGraph(nextGraph);
    }
  }

  function handleUpdateRobotMetadata(patch: {
    name?: string;
    backend?: BackendMode;
    physics_engine?: PhysicsEngine;
    tick_rate_hz?: number;
    log_level?: string;
  }) {
    if (!validation.ok) return;
    applyConfigUpdate({
      ...validation.config,
      ...(patch.backend !== undefined ? { backend: patch.backend } : {}),
      ...(patch.physics_engine !== undefined ? { physics_engine: patch.physics_engine } : {}),
      robot: {
        ...validation.config.robot,
        ...(patch.name !== undefined ? { name: patch.name } : {}),
      },
      runtime: {
        ...validation.config.runtime,
        ...(patch.tick_rate_hz !== undefined ? { tick_rate_hz: patch.tick_rate_hz } : {}),
        ...(patch.log_level !== undefined ? { log_level: patch.log_level } : {}),
      },
    });
  }

  function handleDiscardUnsavedDraft() {
    setWorkingRobotYaml(savedRobotYaml);
    setGraph(parseRobotGraphYaml(savedGraphYaml));
    setUndoStack([]);
    setRedoStack([]);
  }

  function flashSaveToast(message: string) {
    setSaveToastMessage(message);
    if (typeof window !== "undefined") {
      if (saveToastTimerRef.current !== null) {
        window.clearTimeout(saveToastTimerRef.current);
      }
      saveToastTimerRef.current = window.setTimeout(() => {
        setSaveToastMessage(null);
        saveToastTimerRef.current = null;
      }, 2600);
    }
  }

  useEffect(() => {
    setWorkspaceCustomFiles(loadWorkspaceCustomFiles(activeMachineId));
  }, [activeMachineId]);

  useEffect(() => {
    return () => {
      if (typeof window !== "undefined" && saveToastTimerRef.current !== null) {
        window.clearTimeout(saveToastTimerRef.current);
      }
    };
  }, []);

  function handleSave() {
    if (!canSave) return;
    setSavedRobotYaml(workingRobotYaml);
    const updatedGraphYaml = serializeRobotGraphYaml(graph);
    setSavedGraphYaml(updatedGraphYaml);
    setSavedConfigRevision((prev) => prev + 1);
    setMotionHandoffForActive(null);
    if (validation.ok) {
      setWorkflow(createStarterWorkflow(validation.config));
    }
    setProjects((prev) =>
      prev.map((item) =>
        item.id === activeProjectId
          ? {
              ...item,
              manifest,
              robotYaml: workingRobotYaml,
              graphYaml: updatedGraphYaml,
              layout,
              updatedAt: new Date().toISOString(),
            }
          : item,
      ),
    );
    if (controlPlaneRepo.configured && isUuid(activeMachineId)) {
      void runWithCloudToken((tok) =>
        controlPlaneRepo.updateMachine(
          activeMachineId,
          {
            robotYaml: workingRobotYaml,
            environmentYaml: serializeEnvironmentYaml(sharedScene),
          },
          tok,
        ),
      ).then((res) => {
        if (!res.ok) {
          setCloudSyncStatus({
            state: "error",
            message: res.error ?? "Failed to save robot.yaml to Supabase.",
          });
        } else {
          setCloudSyncStatus({
            state: "synced",
            message: "Saved robot.yaml to Supabase",
          });
        }
      });
    }
  }

  async function handleSaveAndSyncNow(): Promise<{
    readonly ok: boolean;
    readonly message: string;
  }> {
    if (!validation.ok || !dagValidation.ok) {
      const msg = "Cannot save robot.yaml — fix validation errors first.";
      flashSaveToast(msg);
      return { ok: false, message: msg };
    }
    if (canSave) {
      handleSave();
    }
    const client = apiClientRef.current;
    if (client && projectSyncStateRef.current.enabled) {
      const toFlush: Array<{ readonly filename: SyncedProjectFilename; readonly content: string }> =
        [{ filename: "robot.yaml", content: workingRobotYamlRef.current }];
      if (compiledYamlV3Ref.current.trim()) {
        toFlush.push({ filename: "hiyelx.yaml", content: compiledYamlV3Ref.current });
      }
      let flushedAny = false;
      const conflicted = new Set(projectSyncStateRef.current.conflicts.map((c) => c.filename));
      for (const item of toFlush) {
        if (conflicted.has(item.filename)) continue;
        try {
          const expectedSha = knownProjectShaRef.current[item.filename];
          const res = await client.writeProjectFile({
            filename: item.filename,
            content: item.content,
            expected_sha256: expectedSha ?? null,
            overwrite: true,
          });
          const nextSha = res.written_file?.sha256 ?? res.files[item.filename]?.sha256 ?? null;
          knownProjectShaRef.current[item.filename] = nextSha;
          lastSyncedProjectContentRef.current[item.filename] = item.content;
          recordProjectSyncBaseline(res.project_dir_name, item.filename, nextSha, item.content);
          flushedAny = true;
          setProjectSyncState((prev) => ({
            ...prev,
            status: prev.conflicts.length > 0 ? "conflict" : "synced",
            lastDirection: "studio_to_ide",
            lastSyncedFile: item.filename,
            lastSyncedAt: new Date().toISOString(),
            routes: res.routes,
            scenes: res.scenes,
          }));
        } catch {
          // Leave conflict or disk error visible via steady-state sync.
        }
      }
      const dirLabel = projectSyncStateRef.current.projectDirName ?? "IDE";
      const msg = flushedAny
        ? `Saved & synced robot.yaml → ${dirLabel}/ (⌘S)`
        : "Saved robot.yaml (⌘S)";
      flashSaveToast(msg);
      return { ok: true, message: msg };
    }
    const msg = canSave ? "Saved robot.yaml (⌘S)" : "Workspace up to date (⌘S)";
    flashSaveToast(msg);
    return { ok: true, message: msg };
  }

  const handleGlobalSaveRef = useRef(handleSaveAndSyncNow);
  handleGlobalSaveRef.current = handleSaveAndSyncNow;

  // Global Web App Cmd+S / Ctrl+S handler: prevents browser "Save Page As..." anywhere in Studio
  // and saves active configuration (CodeEditorStage intercepts first when Configure -> Code is mounted).
  useEffect(() => {
    if (typeof window === "undefined") return;
    function onWindowKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented) return;
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        if (!inFleetConsole) {
          void handleGlobalSaveRef.current();
        }
      }
    }
    window.addEventListener("keydown", onWindowKeyDown);
    return () => window.removeEventListener("keydown", onWindowKeyDown);
  }, [inFleetConsole]);

  function startLiveSessionStream(client: StudioApiClient, sessionId: string) {
    streamAbortRef.current?.abort();
    const abortController = new AbortController();
    streamAbortRef.current = abortController;
    telemetryBufferRef.current.clear();
    gapDetectorRef.current.reset();
    setTelemetryFrames([]);
    setConnectionError(null);

    void client.subscribeSessionStream(
      sessionId,
      {
        onStatus: (nextStatus) => setStreamStatus(nextStatus),
        onTelemetry: (frame) => {
          telemetryBufferRef.current.push(frame);
          gapDetectorRef.current.observe(frame.sequence_number);
          setTelemetryFrames(telemetryBufferRef.current.toArray());
        },
        onDiagnostic: (record) => {
          appendDiagnosticLog(record, activeMachineIdRef.current);
        },
        onError: (err) => {
          setConnectionError(`${err.code}: ${err.message}`);
        },
      },
      { signal: abortController.signal },
    );
  }

  async function handleConnectLaunchUrl(rawLaunchUrl: string) {
    streamAbortRef.current?.abort();
    setConnectionError(null);
    let parsed: { readonly origin: string; readonly capability: string };
    try {
      parsed = parseStudioLaunchUrl(rawLaunchUrl);
    } catch (error) {
      setConnectionError(
        error instanceof StudioApiError
          ? `${error.code}: ${error.message}`
          : "Invalid Studio Host launch URL.",
      );
      return;
    }

    const client = new StudioApiClient({
      origin: parsed.origin,
      capability: parsed.capability,
    });
    setStreamStatus("connecting");
    setHostHealth({
      status: "connecting",
      latencyMs: null,
      lastCheckedAt: new Date().toISOString(),
      hostVersion: null,
      appVersion: null,
    });

    const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
    try {
      const meta = await client.fetchMeta();
      const rtt = Math.max(
        1,
        Math.round((typeof performance !== "undefined" ? performance.now() : Date.now()) - t0),
      );
      apiClientRef.current = client;
      hostSyncTrackerRef.current = { configKey: null, envKey: null, posesKey: null };
      lastSyncedMachineIdRef.current = null;
      setLiveExternalState(null);
      setConnectedOrigin(parsed.origin);
      setActiveCapabilityToken(parsed.capability);
      const canonicalLaunchUrl = `${parsed.origin}/app/#capability=${parsed.capability}`;
      setLastLaunchUrl(canonicalLaunchUrl);
      if (typeof window !== "undefined") {
        try {
          window.sessionStorage.setItem("hiyelx:last-studio-launch-url", canonicalLaunchUrl);
        } catch {
          // Ignore storage quota/sandbox issues.
        }
      }
      setHostHealth({
        status: "online",
        latencyMs: rtt,
        lastCheckedAt: new Date().toISOString(),
        hostVersion: meta.host_version,
        appVersion: meta.app_version,
      });
      const sessions = await client.fetchSessions();
      setLiveSessions(sessions);
      const firstSession = sessions[0];
      if (firstSession !== undefined) {
        startLiveSessionStream(client, firstSession);
      } else {
        setStreamStatus("disconnected");
      }
      try {
        const caps = await client.fetchSimulationCapabilities();
        const forgeCap = caps.engines.find((e) => e.id === "mujoco");
        if (forgeCap !== undefined) {
          setForgeKernelStatus({
            available: forgeCap.available,
            version: forgeCap.version,
            installCommand: forgeCap.install_command,
          });
        }
      } catch {
        // Older hosts without simulation capabilities endpoint stay functional.
      }
      try {
        const runs = await client.fetchHistoryRuns();
        setLiveHistoryRuns(runs);
        if (runs[0] !== undefined) {
          setLiveReplayTimeline(await client.fetchRunReplay(runs[0].run_id));
        }
      } catch {
        // Optional history read-only fetch; live session stream remains unaffected.
      }
    } catch (error) {
      apiClientRef.current = null;
      setConnectedOrigin(null);
      setActiveCapabilityToken(null);
      setStreamStatus("disconnected");
      setHostHealth({
        status: "offline",
        latencyMs: null,
        lastCheckedAt: new Date().toISOString(),
        hostVersion: null,
        appVersion: null,
      });
      setConnectionError(
        error instanceof StudioApiError
          ? `${error.code}: ${error.message}`
          : "Could not reach local Studio Host.",
      );
    }
  }

  async function handlePingLiveHost(): Promise<{
    readonly ok: boolean;
    readonly latencyMs?: number;
    readonly hostVersion?: string;
    readonly error?: string;
  }> {
    const client = apiClientRef.current;
    const now = new Date().toISOString();
    if (!client || !connectedOrigin) {
      setHostHealth({
        status: "offline",
        latencyMs: null,
        lastCheckedAt: now,
        hostVersion: null,
        appVersion: null,
      });
      return { ok: false, error: "StudioHost is not connected. Start hiyelx studio --web and attach the Launch URL." };
    }
    const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
    try {
      const meta = await client.fetchMeta();
      const rtt = Math.max(
        1,
        Math.round((typeof performance !== "undefined" ? performance.now() : Date.now()) - t0),
      );
      setHostHealth({
        status: "online",
        latencyMs: rtt,
        lastCheckedAt: new Date().toISOString(),
        hostVersion: meta.host_version,
        appVersion: meta.app_version,
      });
      setConnectionError(null);
      return { ok: true, latencyMs: rtt, hostVersion: meta.host_version };
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Could not reach local StudioHost.";
      setHostHealth((prev) => ({
        ...prev,
        status: "offline",
        latencyMs: null,
        lastCheckedAt: new Date().toISOString(),
      }));
      setConnectionError(msg);
      return { ok: false, error: msg };
    }
  }

  async function handleRefreshHistoryRuns(preferredRunId?: string) {
    const client = apiClientRef.current;
    if (client === null) return;
    setLiveReplayLoading(true);
    setLiveReplayError(null);
    try {
      const runs = await client.fetchHistoryRuns();
      setLiveHistoryRuns(runs);
      const machineTokens = [
        activeMachineId,
        activeProjectId,
        activeMachineRecord.slug,
        effectiveRobotConfig?.robot.id,
        effectiveRobotConfig?.robot.name,
        activeMachineRecord.name,
      ];
      const preferred =
        (preferredRunId ? runs.find((r) => r.run_id === preferredRunId) : undefined) ??
        runs.find((r) => runBelongsToMachine(r, machineTokens, true)) ??
        runs[0];
      if (preferred !== undefined) {
        try {
          const timeline = await client.fetchRunReplay(preferred.run_id);
          setLiveReplayTimeline(timeline);
          setLiveReplayError(null);
        } catch (err) {
          setLiveReplayError(
            err instanceof Error
              ? err.message
              : "Could not load 3D replay frames from StudioHost.",
          );
        }
      } else {
        setLiveReplayTimeline(null);
      }
    } catch (err) {
      setLiveReplayError(
        err instanceof Error ? err.message : "StudioHost history endpoint unavailable.",
      );
    } finally {
      setLiveReplayLoading(false);
    }
  }

  async function handleRefreshObserveProof() {
    const client = apiClientRef.current;
    if (client === null) return;
    try {
      const proof = await client.getObserveProof();
      setObserveProof(proof);
    } catch {
      // Keep previous Observe proof snapshot if host is momentarily unreachable.
    }
  }

  async function handleImportHilReport(report: HilComparisonReport) {
    setLocalHilReports((prev) => [report, ...prev].slice(0, 10));
    const client = apiClientRef.current;
    if (client === null) return;
    try {
      await client.submitObserveHilCompare({ mode: "ingest", report });
      await handleRefreshObserveProof();
    } catch {
      // Local browser state already holds the validated imported report.
    }
  }

  async function handleSelectHistoryRun(runId: string) {
    const client = apiClientRef.current;
    if (client === null) return;
    setLiveReplayLoading(true);
    setLiveReplayError(null);
    try {
      const timeline = await client.fetchRunReplay(runId);
      setLiveReplayTimeline(timeline);
    } catch (err) {
      setLiveReplayError(
        err instanceof Error ? err.message : "Could not load 3D replay timeline for selected run.",
      );
    } finally {
      setLiveReplayLoading(false);
    }
  }

  function handleReconnectLastHost() {
    if (!lastLaunchUrl) return;
    void handleConnectLaunchUrl(lastLaunchUrl);
  }

  function handleDisconnectLiveHost() {
    streamAbortRef.current?.abort();
    streamAbortRef.current = null;
    apiClientRef.current = null;
    hostSyncTrackerRef.current = { configKey: null, envKey: null, posesKey: null };
    lastSyncedMachineIdRef.current = null;
    setConnectedOrigin(null);
    setActiveCapabilityToken(null);
    setLiveExternalState(null);
    setLiveMachineSamplesByMachine((prev) => ({
      ...prev,
      [activeMachineId]: [],
    }));
    lastLiveSampleRef.current = null;
    lastAutoDiagCmdRevRef.current = -1;
    setLiveSessions([]);
    setForgeKernelStatus(null);
    setLiveHistoryRuns([]);
    setLiveReplayTimeline(null);
    setConnectionError(null);
    setStreamStatus("disconnected");
    setHostHealth(INITIAL_HOST_HEALTH);
    projectSyncReadyRef.current = false;
    setProjectSyncInitCompleted(false);
    knownProjectShaRef.current = {};
    lastSyncedProjectContentRef.current = {};
    setProjectSyncState(INITIAL_PROJECT_FOLDER_SYNC_STATE);
  }

  async function handleResolveProjectConflict(
    filename: SyncedProjectFilename,
    resolution: "load_from_ide" | "push_to_ide",
  ): Promise<void> {
    const client = apiClientRef.current;
    const conflict = projectSyncStateRef.current.conflicts.find((c) => c.filename === filename);
    if (!client || !conflict) return;
    const dirName = projectSyncStateRef.current.projectDirName;

    if (resolution === "load_from_ide") {
      if (filename === "robot.yaml") {
        const parsed = validateRobotConfigYaml(conflict.diskContent);
        if (!parsed.ok) {
          setProjectSyncState((prev) => ({
            ...prev,
            diskErrors: {
              ...prev.diskErrors,
              "robot.yaml":
                parsed.diagnostics[0]?.message ?? "IDE robot.yaml has validation errors.",
            },
          }));
          return;
        }
        knownProjectShaRef.current["robot.yaml"] = conflict.diskSha256;
        lastSyncedProjectContentRef.current["robot.yaml"] = conflict.diskContent;
        applyIncomingRobotYamlFromIde(conflict.diskContent);
        recordProjectSyncBaseline(dirName, "robot.yaml", conflict.diskSha256, conflict.diskContent);
      } else if (filename === "environment.yaml") {
        const parsedEnv = parseEnvironmentYaml(conflict.diskContent);
        if (!parsedEnv.ok) {
          setProjectSyncState((prev) => ({
            ...prev,
            diskErrors: {
              ...prev.diskErrors,
              "environment.yaml": parsedEnv.error,
            },
          }));
          return;
        }
        const normalizedEnv = serializeEnvironmentYaml(parsedEnv.scene);
        knownProjectShaRef.current["environment.yaml"] = conflict.diskSha256;
        lastSyncedProjectContentRef.current["environment.yaml"] = normalizedEnv;
        setSharedScene(parsedEnv.scene);
        recordProjectSyncBaseline(dirName, "environment.yaml", conflict.diskSha256, normalizedEnv);
      } else if (filename === "poses.yaml") {
        const ctx = resolveActivePoseChainContext();
        if (!ctx) return;
        const parsedPoses = parsePosesYaml(conflict.diskContent, ctx.chain, ctx.archetype);
        if (!parsedPoses.ok) {
          setProjectSyncState((prev) => ({
            ...prev,
            diskErrors: {
              ...prev.diskErrors,
              "poses.yaml": parsedPoses.error,
            },
          }));
          return;
        }
        const normalizedPoses = serializePosesYaml(parsedPoses.poses);
        knownProjectShaRef.current["poses.yaml"] = conflict.diskSha256;
        lastSyncedProjectContentRef.current["poses.yaml"] = normalizedPoses;
        persistSavedPoses(activeMachineIdRef.current, parsedPoses.poses);
        setPosesExternalRevision((prev) => prev + 1);
        recordProjectSyncBaseline(dirName, "poses.yaml", conflict.diskSha256, normalizedPoses);
        void client
          .sendMachineCommand({
            action: "sync_named_poses",
            poses: serializePosesForHost(parsedPoses.poses),
          })
          .catch(() => {});
      } else if (filename === "hiyelx.yaml") {
        const projected = reconcileHiyelxV3IntoRobotYaml(
          conflict.diskContent,
          workingRobotYamlRef.current,
        );
        if (!projected.ok) {
          setProjectSyncState((prev) => ({
            ...prev,
            diskErrors: {
              ...prev.diskErrors,
              "hiyelx.yaml": projected.error,
            },
          }));
          return;
        }
        knownProjectShaRef.current["hiyelx.yaml"] = conflict.diskSha256;
        lastSyncedProjectContentRef.current["hiyelx.yaml"] = conflict.diskContent;
        suppressNextHiyelxPushRef.current = true;
        applyIncomingRobotYamlFromIde(projected.robotYaml);
        recordProjectSyncBaseline(dirName, "hiyelx.yaml", conflict.diskSha256, conflict.diskContent);
      }
      setProjectSyncState((prev) => {
        const remaining = prev.conflicts.filter((c) => c.filename !== filename);
        const nextErrors = { ...prev.diskErrors };
        delete nextErrors[filename];
        return {
          ...prev,
          status: remaining.length > 0 ? "conflict" : "synced",
          lastDirection: "ide_to_studio",
          lastSyncedFile: filename,
          lastSyncedAt: new Date().toISOString(),
          conflicts: remaining,
          diskErrors: nextErrors,
          mismatchWarning: remaining.length === 0 ? null : prev.mismatchWarning ?? null,
        };
      });
      return;
    }

    const content =
      filename === "robot.yaml"
        ? workingRobotYamlRef.current
        : filename === "environment.yaml"
          ? serializeEnvironmentYaml(sharedSceneRef.current)
          : filename === "hiyelx.yaml"
            ? compiledYamlV3Ref.current
            : (readCurrentPosesYamlForActiveMachine() ??
              'schema_version: "1"\nkind: hiyelx.saved_poses\nposes: []\n');
    try {
      const res = await client.writeProjectFile({
        filename,
        content,
        overwrite: true,
      });
      const nextSha = res.written_file?.sha256 ?? res.files[filename]?.sha256 ?? null;
      knownProjectShaRef.current[filename] = nextSha;
      lastSyncedProjectContentRef.current[filename] = content;
      recordProjectSyncBaseline(res.project_dir_name ?? dirName, filename, nextSha, content);
      setProjectSyncState((prev) => {
        const remaining = prev.conflicts.filter((c) => c.filename !== filename);
        const nextErrors = { ...prev.diskErrors };
        delete nextErrors[filename];
        return {
          ...prev,
          status: remaining.length > 0 ? "conflict" : "synced",
          lastDirection: "studio_to_ide",
          lastSyncedFile: filename,
          lastSyncedAt: new Date().toISOString(),
          conflicts: remaining,
          diskErrors: nextErrors,
          mismatchWarning: remaining.length === 0 ? null : prev.mismatchWarning ?? null,
        };
      });
    } catch (err) {
      setProjectSyncState((prev) => ({
        ...prev,
        diskErrors: {
          ...prev.diskErrors,
          [filename]: err instanceof Error ? err.message : `Failed to write ${filename}.`,
        },
      }));
    }
  }

  async function handleResolveAllProjectConflicts(
    resolution: "load_from_ide" | "push_to_ide",
  ): Promise<void> {
    // Always resolve robot.yaml before poses.yaml and hiyelx.yaml so kinematic chains match cleanly
    const order: readonly SyncedProjectFilename[] = [
      "robot.yaml",
      "environment.yaml",
      "poses.yaml",
      "hiyelx.yaml",
    ];
    const activeNames = new Set(projectSyncStateRef.current.conflicts.map((c) => c.filename));
    for (const filename of order) {
      if (!activeNames.has(filename)) continue;
      // When pulling all from IDE and robot.yaml was pulled, skip redundant hiyelx.yaml conflict
      if (
        resolution === "load_from_ide" &&
        filename === "hiyelx.yaml" &&
        activeNames.has("robot.yaml")
      ) {
        const hiyelxConflict = projectSyncStateRef.current.conflicts.find(
          (c) => c.filename === "hiyelx.yaml",
        );
        if (hiyelxConflict) {
          knownProjectShaRef.current["hiyelx.yaml"] = hiyelxConflict.diskSha256;
          lastSyncedProjectContentRef.current["hiyelx.yaml"] = hiyelxConflict.diskContent;
          setProjectSyncState((prev) => {
            const remaining = prev.conflicts.filter((c) => c.filename !== "hiyelx.yaml");
            return {
              ...prev,
              status: remaining.length > 0 ? "conflict" : "synced",
              conflicts: remaining,
              mismatchWarning: remaining.length === 0 ? null : prev.mismatchWarning ?? null,
            };
          });
        }
        continue;
      }
      await handleResolveProjectConflict(filename, resolution);
    }
    flashSaveToast(
      resolution === "load_from_ide"
        ? "Loaded all IDE files → Studio."
        : "Pushed all Studio files → IDE.",
    );
  }

  async function handleReadProjectFile(filename: string): Promise<{
    readonly ok: boolean;
    readonly content?: string;
    readonly sha256?: string | null;
    readonly error?: string;
  }> {
    const client = apiClientRef.current;
    if (!client || !projectSyncStateRef.current.enabled) {
      return { ok: false, error: "Local project folder sync is not active." };
    }
    try {
      const res = await client.readProjectFile(filename);
      const entry = res.read_file;
      if (!entry || entry.content === null) {
        return { ok: false, error: entry?.error ?? `Could not read ${filename}.` };
      }
      return { ok: true, content: entry.content, sha256: entry.sha256 };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : `Could not read ${filename}.`,
      };
    }
  }

  function handleApplyPosesYamlFromCode(
    yamlText: string,
  ): { readonly ok: boolean; readonly error?: string } {
    const ctx = resolveActivePoseChainContext();
    if (!ctx) return { ok: false, error: "No active robot kinematic chain available." };
    const parsed = parsePosesYaml(yamlText, ctx.chain, ctx.archetype);
    if (!parsed.ok) return { ok: false, error: parsed.error };
    persistSavedPoses(activeMachineIdRef.current, parsed.poses);
    setPosesExternalRevision((prev) => prev + 1);
    setPosesLocalRevision((prev) => prev + 1);
    const client = apiClientRef.current;
    if (client && connectedOrigin) {
      void client
        .sendMachineCommand({
          action: "sync_named_poses",
          poses: serializePosesForHost(parsed.poses),
        })
        .catch(() => {});
    }
    return { ok: true };
  }

  async function handleWriteProjectFile(
    filename: string,
    content: string,
    overwrite = false,
  ): Promise<{ readonly ok: boolean; readonly conflict?: boolean; readonly error?: string }> {
    const client = apiClientRef.current;
    if (!client || !projectSyncStateRef.current.enabled) {
      return { ok: false, error: "Local project folder sync is not active." };
    }
    try {
      const res = await client.writeProjectFile({ filename, content, overwrite });
      setProjectSyncState((prev) => ({
        ...prev,
        lastDirection: "studio_to_ide",
        lastSyncedFile: filename,
        lastSyncedAt: new Date().toISOString(),
        routes: res.routes,
        scenes: res.scenes,
      }));
      return { ok: true };
    } catch (err) {
      if (err instanceof StudioApiError && err.code === "file_exists") {
        return {
          ok: false,
          conflict: true,
          error: `${filename} already exists in ${projectSyncStateRef.current.projectDirName ?? "your project folder"}.`,
        };
      }
      return {
        ok: false,
        error: err instanceof Error ? err.message : `Could not write ${filename}.`,
      };
    }
  }

  async function handleCreateWorkspaceFile(
    kind: WorkspaceCustomFileKind,
    rawName: string,
  ): Promise<{ readonly ok: boolean; readonly path?: string; readonly error?: string }> {
    const normalized = normalizeWorkspaceFilePath(kind, rawName);
    if (!normalized.ok) {
      return { ok: false, error: normalized.error };
    }
    const { path, slug } = normalized;
    const alreadyLocal = Boolean(workspaceCustomFilesRef.current[path]);
    const alreadyOnIde =
      projectSyncStateRef.current.enabled &&
      (kind === "route"
        ? projectSyncStateRef.current.routes.some((rt) => rt.path === path)
        : projectSyncStateRef.current.scenes.some((sc) => sc.file === path));
    if (alreadyLocal || alreadyOnIde) {
      return { ok: false, error: `${path} already exists in this project.` };
    }

    const content =
      kind === "route"
        ? buildNewRouteTemplate(slug, effectiveRobotConfigRef.current)
        : buildNewSceneTemplate(
            slug,
            activeMachineRecordRef.current.name,
            effectiveRobotConfigRef.current,
          );

    const nextMap: WorkspaceCustomFileMap = {
      ...workspaceCustomFilesRef.current,
      [path]: {
        path,
        kind,
        content,
        updatedAt: new Date().toISOString(),
      },
    };
    setWorkspaceCustomFiles(nextMap);
    persistWorkspaceCustomFiles(activeMachineIdRef.current, nextMap);

    if (projectSyncStateRef.current.enabled && apiClientRef.current) {
      const writeRes = await handleWriteProjectFile(path, content, false);
      if (!writeRes.ok && !writeRes.conflict) {
        return { ok: false, error: writeRes.error ?? `Failed to write ${path} to IDE.` };
      }
    }
    return { ok: true, path };
  }

  async function handleSaveWorkspaceFile(
    relPath: string,
    content: string,
  ): Promise<{ readonly ok: boolean; readonly syncedToIde?: boolean; readonly error?: string }> {
    const kind: WorkspaceCustomFileKind | null = relPath.startsWith("routes/")
      ? "route"
      : relPath.startsWith("scenes/")
        ? "scene"
        : null;
    if (!kind) {
      return { ok: false, error: `Unsupported workspace file path: ${relPath}` };
    }
    const nextMap: WorkspaceCustomFileMap = {
      ...workspaceCustomFilesRef.current,
      [relPath]: {
        path: relPath,
        kind,
        content,
        updatedAt: new Date().toISOString(),
      },
    };
    setWorkspaceCustomFiles(nextMap);
    persistWorkspaceCustomFiles(activeMachineIdRef.current, nextMap);

    if (projectSyncStateRef.current.enabled && apiClientRef.current) {
      const res = await handleWriteProjectFile(relPath, content, true);
      if (!res.ok) {
        return { ok: false, syncedToIde: false, ...(res.error ? { error: res.error } : {}) };
      }
      return { ok: true, syncedToIde: true };
    }
    return { ok: true, syncedToIde: false };
  }

  function handleDeleteWorkspaceFile(relPath: string): void {
    const current = workspaceCustomFilesRef.current;
    if (!current[relPath]) return;
    const nextMutable = { ...current };
    delete nextMutable[relPath];
    setWorkspaceCustomFiles(nextMutable);
    persistWorkspaceCustomFiles(activeMachineIdRef.current, nextMutable);
  }

  async function handleSyncAllToIde(): Promise<{
    readonly ok: boolean;
    readonly syncedCount: number;
    readonly message: string;
  }> {
    const client = apiClientRef.current;
    if (!client || !projectSyncStateRef.current.enabled) {
      return {
        ok: false,
        syncedCount: 0,
        message: "Connect local StudioHost in Connect tab to sync files to your IDE.",
      };
    }

    if (canSave) {
      handleSave();
    }

    const coreFiles: Array<{ readonly filename: SyncedProjectFilename; readonly content: string }> =
      [];
    if (validation.ok) {
      coreFiles.push({ filename: "robot.yaml", content: workingRobotYamlRef.current });
      if (compiledYamlV3Ref.current.trim()) {
        coreFiles.push({ filename: "hiyelx.yaml", content: compiledYamlV3Ref.current });
      }
    }
    coreFiles.push({
      filename: "environment.yaml",
      content: serializeEnvironmentYaml(sharedSceneRef.current),
    });
    const posesText = readCurrentPosesYamlForActiveMachine();
    if (posesText !== null) {
      coreFiles.push({ filename: "poses.yaml", content: posesText });
    }

    let syncedCount = 0;
    let failedCount = 0;
    let lastSnap = null as Awaited<ReturnType<StudioApiClient["writeProjectFile"]>> | null;
    let lastName: string | null = null;

    for (const item of coreFiles) {
      try {
        const res = await client.writeProjectFile({
          filename: item.filename,
          content: item.content,
          overwrite: true,
        });
        const nextSha = res.written_file?.sha256 ?? res.files[item.filename]?.sha256 ?? null;
        knownProjectShaRef.current[item.filename] = nextSha;
        lastSyncedProjectContentRef.current[item.filename] = item.content;
        recordProjectSyncBaseline(res.project_dir_name, item.filename, nextSha, item.content);
        lastSnap = res;
        lastName = item.filename;
        syncedCount += 1;
      } catch {
        failedCount += 1;
      }
    }

    for (const customFile of Object.values(workspaceCustomFilesRef.current)) {
      try {
        const res = await client.writeProjectFile({
          filename: customFile.path,
          content: customFile.content,
          overwrite: true,
        });
        lastSnap = res;
        lastName = customFile.path;
        syncedCount += 1;
      } catch {
        failedCount += 1;
      }
    }

    if (lastSnap) {
      setProjectSyncState((prev) => ({
        ...prev,
        status: prev.conflicts.length > 0 ? "conflict" : "synced",
        lastDirection: "studio_to_ide",
        lastSyncedFile: lastName ?? prev.lastSyncedFile,
        lastSyncedAt: new Date().toISOString(),
        routes: lastSnap.routes,
        scenes: lastSnap.scenes,
      }));
    }

    const dirName = projectSyncStateRef.current.projectDirName ?? "IDE";
    const message =
      failedCount > 0
        ? `Synced ${syncedCount} files to ${dirName}/ (${failedCount} failed validation).`
        : `Synced ${syncedCount} project files to ${dirName}/.`;
    flashSaveToast(message);
    return { ok: failedCount === 0, syncedCount, message };
  }

  async function handleRunProjectRoute(routePath: string): Promise<void> {
    const client = apiClientRef.current;
    if (!client || !projectSyncStateRef.current.enabled) return;
    try {
      const status = await client.runProjectTarget({
        action: "run_route",
        path: routePath,
        realtime: true,
      });
      setProjectRunStatus(status);
    } catch (err) {
      setProjectRunStatus((prev) => ({
        schema_version: "1",
        status: "failed",
        kind: "route",
        target_id: routePath,
        label: routePath,
        run_seq: (prev?.run_seq ?? 0) + 1,
        started_at_utc: new Date().toISOString(),
        ended_at_utc: new Date().toISOString(),
        duration_ms: 0,
        error: err instanceof Error ? err.message : "Could not start route run.",
        output_tail: "",
      }));
    }
  }

  async function handleRunProjectScene(file: string, symbol: string): Promise<void> {
    const client = apiClientRef.current;
    if (!client || !projectSyncStateRef.current.enabled) return;
    try {
      const status = await client.runProjectTarget({
        action: "run_scene",
        file,
        symbol,
        realtime: true,
      });
      setProjectRunStatus(status);
    } catch (err) {
      setProjectRunStatus((prev) => ({
        schema_version: "1",
        status: "failed",
        kind: "scene",
        target_id: `${file}::${symbol}`,
        label: symbol,
        run_seq: (prev?.run_seq ?? 0) + 1,
        started_at_utc: new Date().toISOString(),
        ended_at_utc: new Date().toISOString(),
        duration_ms: 0,
        error: err instanceof Error ? err.message : "Could not start scene run.",
        output_tail: "",
      }));
    }
  }

  async function handleStopProjectRun(): Promise<void> {
    const client = apiClientRef.current;
    if (!client) return;
    try {
      const status = await client.runProjectTarget({ action: "stop" });
      setProjectRunStatus(status);
    } catch {
      // Ignore if host already stopped.
    }
  }

  function handleClearTelemetry() {
    telemetryBufferRef.current.clear();
    gapDetectorRef.current.reset();
    setTelemetryFrames([]);
    setLiveMachineSamplesByMachine((prev) => ({
      ...prev,
      [activeMachineId]: [],
    }));
    lastLiveSampleRef.current = null;
  }

  const commands: readonly PaletteCommand[] = [
    {
      id: "view-projects",
      label: "Go to Workspace & Fleet Console",
      group: "Navigation",
      onRun: () => setActiveView("projects"),
    },
    {
      id: "view-deploy",
      label: "Open Deployments & Zero-Touch Provisioning",
      group: "Workspace",
      onRun: () => setActiveView("deploy"),
    },
    {
      id: "view-workspace-settings",
      label: "Open Workspace Settings",
      group: "Workspace",
      onRun: () => handleOpenWorkspaceSettings("general"),
    },
    {
      id: "new-machine",
      label: "Create New Machine",
      group: "Workspace",
      onRun: () => setNewMachineModalOpen(true),
    },
    {
      id: "create-workspace",
      label: "Create New HIYELX Workspace",
      group: "Workspace",
      onRun: () => setCreateWorkspaceOpen(true),
    },
    {
      id: "open-profile",
      label: "Open Account Settings (Profile · Auth · Preferences)",
      group: "Account",
      onRun: () => setActiveView("account-settings"),
    },
    {
      id: "view-configurator",
      label: "Configure · Host & Parts / Builder",
      group: "Configure",
      onRun: () => setActiveView("configurator"),
    },
    {
      id: "view-config",
      label: "Machine Configuration · Code (YAML / JSON / SDK)",
      group: "Configure",
      onRun: () => setActiveView("config"),
    },
    {
      id: "view-connect",
      label: "Switch to Connect (Python SDK & Live API)",
      group: "Navigation",
      onRun: () => setActiveView("connect"),
    },
    {
      id: "view-operate",
      label: "Switch to Operate (3D Control & Kinematics)",
      group: "Navigation",
      onRun: () => setActiveView("kinematics"),
    },
    {
      id: "view-replay",
      label: "Switch to 3D Run Replay (Observe)",
      group: "Observe",
      onRun: () => setActiveView("replay"),
    },
    {
      id: "view-monitor",
      label: "Observe · Live Telemetry, Logs & Faults",
      group: "Observe",
      onRun: () => setActiveView("monitor"),
    },
    {
      id: "view-simulation",
      label: "Observe · Forge Physics Verification Twin",
      group: "Observe",
      onRun: () => setActiveView("simulation"),
    },
    {
      id: "view-applications",
      label: "Open Application Studio (Advanced)",
      group: "Advanced",
      onRun: () => setActiveView("applications"),
    },
    {
      id: "view-dev-env",
      label: "Open Developer Environment (Advanced)",
      group: "Advanced",
      onRun: () => setActiveView("dev-env"),
    },
  ];

  const machineRunCountsById = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const machine of Object.values(workspaceState.machines)) {
      const seenRunIds = new Set<string>();
      const localRuns = localReplayTimelinesByMachine[machine.id] ?? [];
      for (const tl of localRuns) {
        seenRunIds.add(tl.run.run_id);
      }
      const matchTokens = new Set(
        [machine.id, machine.slug, machine.projectId]
          .filter((t) => Boolean(t && t.trim()))
          .map((t) => t.toLowerCase()),
      );
      for (const run of liveHistoryRuns) {
        if (matchTokens.has((run.machine_id ?? "").toLowerCase())) {
          seenRunIds.add(run.run_id);
        }
      }
      if (seenRunIds.size > 0) {
        counts[machine.id] = seenRunIds.size;
      }
    }
    return counts;
  }, [liveHistoryRuns, localReplayTimelinesByMachine, workspaceState.machines]);

  const machineFaultCountsById = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const [machineId, logs] of Object.entries(diagnosticLogsByMachine)) {
      const faults = logs.filter((l) => l.fault_code !== null || l.level === "ERROR").length;
      if (faults > 0) {
        counts[machineId] = faults;
      }
    }
    return counts;
  }, [diagnosticLogsByMachine]);

  const communityPackages = workspaceState.communityMachines ?? DEFAULT_COMMUNITY_MACHINES;

  if (activeLegalDoc !== null) {
    return (
      <LegalDocumentView
        doc={activeLegalDoc}
        onSelectDoc={(doc) => {
          setActiveLegalDoc(doc);
          syncBrowserPath(buildStudioPath({ kind: "legal", doc }));
        }}
        onBack={() => {
          setActiveLegalDoc(null);
          syncBrowserPath(
            workspaceState.session.authenticated
              ? buildStudioPath({ kind: "workspace", workspaceSlug: activeWorkspace.slug })
              : publicHomeOpen
                ? buildStudioPath({ kind: "root" })
                : buildStudioPath({ kind: authScreenMode }),
          );
        }}
      />
    );
  }

  if (!workspaceState.session.authenticated && publicCommunityOpen) {
    return (
      <CommunityHubView
        subView={communitySubView}
        communityMachines={communityPackages}
        starredIds={workspaceState.starredCommunityIds ?? []}
        registeredAccounts={workspaceState.registeredAccounts}
        activeProfile={null}
        workspaces={workspaceState.workspaces}
        activeWorkspaceId={activeWorkspace.id}
        locations={workspaceState.locations}
        authenticated={false}
        onChangeSubView={handleOpenCommunity}
        onToggleStar={handleToggleCommunityStar}
        onForkToWorkspace={handleCreateMachineFromCommunity}
        onBackToWorkspace={() => {
          setPublicCommunityOpen(false);
          if (
            typeof window !== "undefined" &&
            shouldShowLandingAtRoot(runtimeEnv.mode, window.location.hostname)
          ) {
            setPublicHomeOpen(true);
            syncBrowserPath(buildStudioPath({ kind: "root" }));
          } else {
            syncBrowserPath(buildStudioPath({ kind: "signin" }));
          }
        }}
        onRequireAuth={() => {
          setPublicCommunityOpen(false);
          setPublicHomeOpen(false);
          setAuthScreenMode("signin");
          syncBrowserPath(buildStudioPath({ kind: "signin" }));
        }}
      />
    );
  }

  if (publicHomeOpen && !workspaceState.session.authenticated) {
    return (
      <HomeLandingView
        communityMachines={communityPackages}
        authenticated={false}
        onSignIn={() => {
          setPublicHomeOpen(false);
          setAuthScreenMode("signin");
          syncBrowserPath(buildStudioPath({ kind: "signin" }));
        }}
        onRegister={() => {
          setPublicHomeOpen(false);
          setAuthScreenMode("register");
          syncBrowserPath(buildStudioPath({ kind: "register" }));
        }}
        onOpenCommunity={() => {
          setPublicHomeOpen(false);
          handleOpenCommunity({ kind: "explore" });
        }}
        onInspectCommunityMachine={(username, slug) => {
          setPublicHomeOpen(false);
          handleOpenCommunity({ kind: "package", username, slug });
        }}
        onContinueLocal={handleContinueLocal}
        onOpenLegal={(doc) => {
          setActiveLegalDoc(doc);
          syncBrowserPath(buildStudioPath({ kind: "legal", doc }));
        }}
      />
    );
  }

  if (!workspaceState.session.authenticated) {
    return (
      <AuthGateView
        runtimeEnv={runtimeEnv}
        mode={authScreenMode}
        takenUsernames={allTakenUsernames}
        onChangeMode={(nextMode) => {
          setAuthScreenMode(nextMode);
          syncBrowserPath(buildStudioPath({ kind: nextMode }));
        }}
        onSignInGoogle={handleSignInGoogle}
        onSignUpEmail={handleSignUpEmail}
        onSignInEmail={handleSignInEmail}
        onContinueLocal={handleContinueLocal}
        onOpenLegal={(doc) => {
          setActiveLegalDoc(doc);
          syncBrowserPath(buildStudioPath({ kind: "legal", doc }));
        }}
        onOpenCommunity={() => handleOpenCommunity({ kind: "explore" })}
        onOpenHome={() => {
          setPublicHomeOpen(true);
          syncBrowserPath(buildStudioPath({ kind: "root" }));
        }}
      />
    );
  }

  if (workspaceState.onboardingRequired) {
    return (
      <FirstRunOnboardingView
        profile={workspaceState.session.profile}
        onCompleteOnboarding={handleCompleteFirstRunOnboarding}
        onSkipToLocalWorkspace={handleSkipOnboardingToLocal}
      />
    );
  }

  const userProfile = workspaceState.session.profile;
  const headerResourceCount = effectiveRobotConfig ? effectiveRobotConfig.components.length : 0;
  const headerFrameCount = effectiveRobotConfig
    ? resolveMachineFrameTree(effectiveRobotConfig).nodes.length
    : 0;
  const lastSyncedProjectDir =
    projectSyncState.enabled && projectSyncState.projectDirName
      ? projectSyncState.projectDirName
      : loadLastSyncedProjectDir(activeMachineId);
  const offlinePendingSyncFiles: readonly SyncedProjectFilename[] =
    !connectedOrigin && lastSyncedProjectDir
      ? listOfflineModifiedSyncedFiles(
          loadProjectSyncBaseline(activeMachineId, lastSyncedProjectDir),
          {
            "robot.yaml": validation.ok ? workingRobotYaml : null,
            "environment.yaml": serializeEnvironmentYaml(sharedScene),
            "poses.yaml": readCurrentPosesYamlForActiveMachine(),
          },
        )
      : [];

  return (
    <div className="flex h-screen flex-col bg-[#f4f5f6] text-[#111317]">
      {/* Precision Industrial RSI Console Header (48px) */}
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-[#e2e5e9] bg-white px-5">
        {/* Left: Brand + Workspace / Machine Breadcrumb */}
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setActiveView("projects")}
            className="inline-flex items-center gap-2 rounded-lg px-1.5 py-1 text-left transition hover:bg-[#f4f5f6]"
            title="HIYELX Studio Workspace Console"
          >
            <HiyelxLogoMark size={22} />
            <span className="text-xs font-semibold tracking-[0.06em] text-[#111317]">
              HIYELX
            </span>
          </button>

          {inFleetConsole ? (
            <div className="flex items-center gap-2">
              <span className="text-slate-300">/</span>
              <span className="max-w-[180px] truncate text-xs font-semibold text-[#111317]">
                {activeView === "account-settings" ? "Account" : activeWorkspace.name}
              </span>
              {!inHub && (
                <button
                  type="button"
                  onClick={() => setActiveView("projects")}
                  className="inline-flex items-center gap-0.5 rounded-md border border-[#d6dae0] bg-[#fafafa] px-2 py-0.5 text-[11px] font-medium text-slate-600 transition hover:border-[#111317] hover:text-[#111317]"
                >
                  <ChevronLeft className="h-3 w-3" aria-hidden="true" />
                  Fleet
                </button>
              )}
              <span className="hidden rounded border border-[#e2e5e9] bg-[#fafafa] px-2 py-0.5 font-mono text-[10px] text-slate-500 sm:inline-flex">
                {connectedOrigin
                  ? connectedOrigin.replace("http://", "")
                  : runtimeEnv.mode === "cloud"
                    ? "app.hiyelx.com"
                    : "LOCAL · 127.0.0.1"}
              </span>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <span className="text-slate-300">/</span>
              <span className="hidden max-w-[140px] truncate font-mono text-[10.5px] text-slate-400 xl:inline">
                {activeLocationBreadcrumb}
              </span>
              <span className="hidden text-slate-300 xl:inline">/</span>
              <span className="max-w-[200px] truncate text-xs font-semibold text-[#111317]">
                {activeMachineRecord.name}
              </span>
              <MachineStatusPopover
                machine={activeMachineRecord}
                connectedOrigin={connectedOrigin}
                lastLaunchUrl={lastLaunchUrl}
                hostHealth={hostHealth}
                capabilityToken={activeCapabilityToken}
                connectionError={connectionError}
                physicsEngine={workspacePhysicsEngine}
                resourceCount={headerResourceCount}
                frameCount={headerFrameCount}
                liveExternalState={liveExternalState}
                projectSync={projectSyncState}
                lastSyncedProjectDir={lastSyncedProjectDir}
                offlinePendingFiles={offlinePendingSyncFiles}
                onPingHost={handlePingLiveHost}
                onReconnectHost={handleReconnectLastHost}
                onOpenSetupInstructions={handleOpenPythonConnect}
                onConnectLaunchUrl={handleConnectLaunchUrl}
                onDisconnectHost={handleDisconnectLiveHost}
              />
              <button
                type="button"
                onClick={() => setActiveView("projects")}
                className="inline-flex items-center gap-0.5 rounded-md border border-[#d6dae0] bg-[#fafafa] px-2 py-0.5 text-[11px] font-medium text-slate-600 transition hover:border-[#111317] hover:text-[#111317]"
              >
                <ChevronLeft className="h-3 w-3" aria-hidden="true" />
                Fleet
              </button>
            </div>
          )}
        </div>

        {/* Center: 4 Clean Primary Machine Workspaces (Configure · Connect · Operate · Observe) */}
        {!inFleetConsole && (
          <nav
            aria-label="Primary studio sections"
            className="flex items-center gap-0.5 rounded-lg border border-[#e2e5e9] bg-[#f4f5f6] p-0.5"
          >
            {(
              [
                { id: "configure" as const, label: "Configure", target: "configurator" as const, icon: Sliders },
                { id: "connect" as const, label: "Connect", target: "connect" as const, icon: Plug },
                { id: "operate" as const, label: "Operate", target: "kinematics" as const, icon: Compass },
                { id: "observe" as const, label: "Observe", target: "replay" as const, icon: Activity },
              ] as const
            ).map((sec) => {
              const Icon = sec.icon;
              const active = activeSection === sec.id;
              return (
                <button
                  key={sec.id}
                  type="button"
                  aria-current={active ? "page" : undefined}
                  onClick={() => setActiveView(sec.target)}
                  className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition ${
                    active
                      ? "bg-white text-[#111317] shadow-2xs"
                      : "text-slate-500 hover:text-[#111317]"
                  }`}
                >
                  <Icon
                    className={`h-3.5 w-3.5 ${active ? "text-[#111317]" : "text-slate-400"}`}
                    aria-hidden="true"
                  />
                  {sec.label}
                  {sec.id === "connect" && connectedOrigin !== null && (
                    <span
                      title={`Connected to ${connectedOrigin}`}
                      className="h-1.5 w-1.5 rounded-full bg-emerald-500"
                    />
                  )}
                  {sec.id === "operate" && motionHandoff !== null && (
                    <span
                      title="50 Hz Motion Plan Loaded"
                      className="h-1.5 w-1.5 rounded-full bg-emerald-500"
                    />
                  )}
                </button>
              );
            })}
          </nav>
        )}

        {/* Right: Minimal Status + Save + Command Trigger + Separated Account Menu */}
        <div className="flex items-center gap-2">
          {!inFleetConsole ? (
            <>
              {(!validation.ok || !dagValidation.ok) && (
                <StatusBadge tone="error">Validation error</StatusBadge>
              )}
              {saveToastMessage && (
                <span
                  role="status"
                  aria-label="Workspace save notification"
                  className="hidden rounded-md border border-emerald-200 bg-emerald-50 px-2 py-1 font-mono text-[10px] font-medium text-emerald-700 lg:inline-flex"
                >
                  {saveToastMessage}
                </span>
              )}
              <button
                type="button"
                title="Save robot.yaml (⌘S / Ctrl+S)"
                disabled={!canSave}
                onClick={handleSave}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#111317] px-3 py-1.5 text-xs font-medium text-white transition hover:bg-slate-800 disabled:border disabled:border-[#e2e5e9] disabled:bg-[#fafafa] disabled:text-slate-400"
              >
                <Save className="h-3.5 w-3.5" aria-hidden="true" />
                {isDirty ? "Save robot.yaml" : "Saved"}
              </button>
            </>
          ) : (
            <span className="hidden items-center gap-1.5 rounded border border-[#e2e5e9] bg-[#fafafa] px-2.5 py-1 font-mono text-[10px] font-medium text-slate-600 md:inline-flex">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  connectedOrigin && hostHealth.status === "online"
                    ? "bg-emerald-500"
                    : hostHealth.status === "connecting" || hostHealth.status === "reconnecting"
                      ? "bg-amber-500"
                      : "bg-slate-400"
                }`}
              />
              {activeWorkspace.defaultPhysicsEngine === "mujoco"
                ? "HIYELX Forge · 500 Hz"
                : "HIYELX Pulse · 50 Hz"}
            </span>
          )}

          <button
            type="button"
            aria-label="Commands"
            title="Open Command Palette (⌘K)"
            onClick={() => setCommandPaletteOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#d6dae0] bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 transition hover:border-[#111317] hover:text-[#111317]"
          >
            <Command className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
            <span className="hidden font-mono text-[10px] text-slate-400 sm:inline">⌘K</span>
          </button>

          {userProfile && (
            <div className="relative">
              <button
                type="button"
                aria-label="Open User Profile"
                aria-haspopup="menu"
                aria-expanded={accountMenuOpen}
                onClick={(event) => {
                  event.stopPropagation();
                  setAccountMenuOpen((prev) => !prev);
                }}
                className="inline-flex items-center gap-2 rounded-lg border border-[#d6dae0] bg-white px-2 py-1 text-xs font-medium text-[#111317] transition hover:border-[#111317]"
              >
                <span className="flex h-6 w-6 items-center justify-center rounded-md bg-[#111317] font-mono text-[10px] font-bold text-white">
                  {userProfile.avatarInitials}
                </span>
                <span className="hidden max-w-[110px] truncate xl:inline">
                  {userProfile.fullName}
                </span>
              </button>

              {accountMenuOpen && (
                <div
                  role="menu"
                  aria-label="Account and Workspace Menu"
                  onClick={(event) => event.stopPropagation()}
                  className="absolute right-0 top-10 z-40 w-60 rounded-xl border border-[#d6dae0] bg-white p-1.5 shadow-xl"
                >
                  <div className="border-b border-[#eceef1] px-2.5 py-2">
                    <p className="truncate text-xs font-semibold text-[#111317]">
                      {userProfile.fullName}
                    </p>
                    <p className="truncate font-mono text-[10.5px] text-slate-500">
                      {userProfile.email}
                    </p>
                  </div>

                  <div className="py-1">
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setAccountMenuOpen(false);
                        setActiveView("account-settings");
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-slate-700 transition hover:bg-[#f4f5f6] hover:text-[#111317]"
                    >
                      <User className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                      Account Settings
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setAccountMenuOpen(false);
                        handleOpenWorkspaceSettings("general");
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-slate-700 transition hover:bg-[#f4f5f6] hover:text-[#111317]"
                    >
                      <Settings className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                      Workspace Settings
                    </button>
                  </div>

                  <div className="border-t border-[#eceef1] pt-1">
                    <button
                      type="button"
                      role="menuitem"
                      onClick={handleSignOut}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-rose-600 transition hover:bg-rose-50"
                    >
                      <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                      Sign Out
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </header>

      {/* Secondary Sub-Tab Strip (Observe — 2 clean tabs: Replay · Monitor + contextual pill for Forge/Advanced) */}
      {!inFleetConsole && activeSection === "observe" && (
        <div className="flex h-10 shrink-0 items-center justify-between border-b border-[#e2e5e9] bg-white px-5">
          <div className="flex items-center gap-2">
            <nav aria-label="Workspace tools" className="flex items-center gap-1">
              {OBSERVE_SUBTABS.map((tab) => {
                const Icon = tab.icon;
                const active = activeView === tab.id;
                const observeFaultCount = activeDiagnosticLogs.filter(
                  (l) => l.fault_code !== null || l.level === "ERROR",
                ).length;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    aria-label={tab.label}
                    aria-current={active ? "page" : undefined}
                    onClick={() => setActiveView(tab.id)}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                      active
                        ? "bg-[#111317] text-white shadow-2xs"
                        : "text-slate-600 hover:bg-[#f4f5f6] hover:text-[#111317]"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                    {tab.label}
                    {tab.id === "monitor" &&
                      (streamStatus === "live" ||
                        (connectedOrigin !== null && hostHealth.status === "online")) && (
                        <span
                          className="h-1.5 w-1.5 rounded-full bg-emerald-400"
                          aria-hidden="true"
                        />
                      )}
                    {tab.id === "monitor" && observeFaultCount > 0 && (
                      <span
                        aria-hidden="true"
                        className={`rounded-full px-1.5 py-0.2 font-mono text-[9px] font-semibold tabular-nums ${
                          active ? "bg-rose-500 text-white" : "bg-rose-100 text-rose-700"
                        }`}
                      >
                        {observeFaultCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>

            {(activeView === "simulation" ||
              activeView === "applications" ||
              activeView === "dev-env") && (
              <span
                aria-label="Active Observe tool context"
                className="inline-flex items-center gap-1.5 rounded-md border border-indigo-200 bg-indigo-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-indigo-800"
              >
                {activeView === "simulation"
                  ? "Forge Verification"
                  : activeView === "applications"
                    ? "Application Studio"
                    : "Dev Terminal"}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2.5 font-mono text-[10px] text-slate-500">
            <span className="hidden sm:inline">Profile: {activeProfile}</span>
            <span className="hidden text-slate-300 sm:inline">·</span>
            <button
              type="button"
              title="Configured in Workspace Settings (single source of truth for all machines)"
              onClick={() => handleOpenWorkspaceSettings("general")}
              className="hidden rounded border border-transparent px-1 py-0.5 text-slate-600 transition hover:border-[#e2e5e9] hover:bg-[#fafafa] hover:text-[#111317] sm:inline"
            >
              {activeView === "simulation"
                ? `${resolveHiyelxSimEngine(workspacePhysicsEngine).brandName} · ${workspacePhysicsEngine === "mujoco" ? "500 Hz" : "50 Hz"}`
                : resolveHiyelxSimEngine(workspacePhysicsEngine).brandName}
            </button>
            <button
              type="button"
              onClick={() => setActiveView("kinematics")}
              className="rounded-md border border-[#e2e5e9] bg-[#fafafa] px-2 py-0.5 font-sans text-[11px] font-medium text-slate-700 transition hover:border-[#111317] hover:text-[#111317]"
            >
              Operate →
            </button>
          </div>
        </div>
      )}

      {/* Global IDE <-> Studio Reconciliation Strip (visible across Configure, Connect, Operate & Observe) */}
      {!inFleetConsole &&
        projectSyncState.enabled &&
        (projectSyncState.conflicts.length > 0 ||
          Object.keys(projectSyncState.diskErrors).length > 0 ||
          Boolean(projectSyncState.mismatchWarning)) && (
          <div
            role="region"
            aria-label="Global IDE project sync reconciliation"
            className="shrink-0 space-y-2 border-b border-amber-300 bg-amber-50/95 px-5 py-2.5 text-[11px] text-amber-950"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="h-2 w-2 shrink-0 rounded-full bg-amber-500" aria-hidden="true" />
                <strong className="font-semibold">
                  IDE ↔ Studio Sync Review ({projectSyncState.projectDirName ?? "workspace"}/)
                </strong>
                <span className="text-amber-900/80">
                  No files were overwritten automatically. Choose which side to keep.
                </span>
              </div>
              {projectSyncState.conflicts.length > 1 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={projectSyncState.conflicts.some((c) => !c.diskValid)}
                    onClick={() => {
                      void handleResolveAllProjectConflicts("load_from_ide");
                    }}
                    className="rounded-md border border-amber-300 bg-white px-2.5 py-1 text-[10.5px] font-semibold text-amber-950 transition hover:bg-amber-100 disabled:opacity-45"
                  >
                    Load All IDE → Studio
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      void handleResolveAllProjectConflicts("push_to_ide");
                    }}
                    className="rounded-md bg-[#111317] px-2.5 py-1 text-[10.5px] font-semibold text-white transition hover:bg-slate-800"
                  >
                    Push All Studio → IDE
                  </button>
                </div>
              )}
            </div>

            {projectSyncState.mismatchWarning && (
              <p
                role="alert"
                className="rounded-md border border-rose-300 bg-rose-50 px-3 py-1.5 text-[10.5px] font-medium text-rose-900"
              >
                {projectSyncState.mismatchWarning}
              </p>
            )}

            {projectSyncState.conflicts.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {projectSyncState.conflicts.map((conflict) => (
                  <div
                    key={conflict.filename}
                    aria-label={`Global sync conflict for ${conflict.filename}`}
                    className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-300/90 bg-white px-2.5 py-1.5"
                  >
                    <span className="font-mono text-[10.5px] font-semibold text-[#111317]">
                      {conflict.filename}
                    </span>
                    <span className="text-[10px] text-amber-900/80">
                      {conflict.reason === "both_modified"
                        ? "modified on both IDE & Studio offline"
                        : conflict.reason === "disk_invalid"
                          ? "invalid syntax in IDE"
                          : conflict.reason === "concurrent_write"
                            ? "changed on disk during write"
                            : "differs from existing IDE file"}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={!conflict.diskValid}
                        onClick={() => {
                          void handleResolveProjectConflict(conflict.filename, "load_from_ide");
                        }}
                        className="rounded border border-[#d6dae0] bg-[#fafafa] px-2 py-0.5 text-[10px] font-semibold text-[#111317] transition hover:border-[#111317] disabled:opacity-40"
                      >
                        Load IDE → Studio
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          void handleResolveProjectConflict(conflict.filename, "push_to_ide");
                        }}
                        className="rounded bg-[#111317] px-2 py-0.5 text-[10px] font-semibold text-white transition hover:bg-slate-800"
                      >
                        Push Studio → IDE
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {Object.entries(projectSyncState.diskErrors).map(([fname, errMsg]) => (
              <p
                key={fname}
                role="alert"
                className="rounded-md border border-rose-200 bg-rose-50 px-3 py-1 font-mono text-[10px] text-rose-800"
              >
                IDE syntax warning ({fname}): {errMsg}
              </p>
            ))}
          </div>
        )}

      {/* Unsaved-Draft Preview Coherence Strip across Connect, Operate & Observe */}
      {!inFleetConsole && activeSection !== "configure" && isDirty && (
        <div
          role="status"
          aria-label="Unsaved configuration preview banner"
          className={`flex shrink-0 flex-wrap items-center justify-between gap-2 border-b px-5 py-1.5 text-[11px] ${
            !validation.ok || !dagValidation.ok
              ? "border-rose-200 bg-rose-50/90 text-rose-900"
              : "border-amber-200 bg-amber-50/90 text-amber-950"
          }`}
        >
          <div className="flex items-center gap-2">
            <span
              className={`h-2 w-2 shrink-0 rounded-full ${
                !validation.ok || !dagValidation.ok ? "bg-rose-500" : "bg-amber-500"
              }`}
              aria-hidden="true"
            />
            {!validation.ok || !dagValidation.ok ? (
              <span>
                <strong className="font-semibold">Unsaved robot.yaml has validation errors</strong>
                {previewFallbackToSaved
                  ? " · Previewing last valid saved configuration in 3D until resolved."
                  : " · Resolve YAML diagnostics in Configure before saving."}
              </span>
            ) : (
              <span>
                <strong className="font-semibold">Unsaved robot.yaml draft</strong> · Previewing
                live configuration edits across Operate &amp; Observe.
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            {!validation.ok || !dagValidation.ok ? (
              <button
                type="button"
                onClick={() => setActiveView("config")}
                className="rounded-md border border-rose-300 bg-white px-2.5 py-0.5 text-[11px] font-medium text-rose-800 transition hover:bg-rose-100"
              >
                Fix in Configure
              </button>
            ) : (
              <button
                type="button"
                disabled={!canSave}
                onClick={handleSave}
                className="rounded-md bg-[#111317] px-2.5 py-0.5 text-[11px] font-medium text-white transition hover:bg-slate-800 disabled:opacity-40"
              >
                Save draft
              </button>
            )}
            <button
              type="button"
              onClick={handleDiscardUnsavedDraft}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-0.5 text-[11px] font-medium text-slate-700 transition hover:border-slate-500 hover:text-[#111317]"
            >
              {!validation.ok || !dagValidation.ok ? "Revert to saved" : "Discard draft"}
            </button>
          </div>
        </div>
      )}

      {/* Full-Width Main Content Area */}
      <main className="flex min-h-0 min-w-0 flex-1 flex-col">
        {activeView === "projects" && (
          <ProjectsHubView
            projects={projects}
            activeProjectId={activeProjectId}
            activeMachineId={activeMachineId}
            currentUserId={userProfile?.userId ?? null}
            currentUsername={userProfile?.username ?? null}
            deployMode={runtimeEnv.mode}
            connectedOrigin={connectedOrigin}
            hostHealth={hostHealth}
            liveSessions={liveSessions}
            machineRunCountsById={machineRunCountsById}
            machineFaultCountsById={machineFaultCountsById}
            dirtyMachineId={isDirty ? activeMachineId : null}
            workspaces={workspaceState.workspaces}
            activeWorkspace={activeWorkspace}
            locations={workspaceState.locations}
            machines={workspaceState.machines}
            onSelectWorkspace={(workspaceId) => {
              const target = workspaceState.workspaces.find((w) => w.id === workspaceId);
              setWorkspaceState((prev) => ({ ...prev, activeWorkspaceId: workspaceId }));
              if (target) {
                syncBrowserPath(buildStudioPath({ kind: "workspace", workspaceSlug: target.slug }));
              }
            }}
            onOpenWorkspaceSettings={handleOpenWorkspaceSettings}
            onOpenCommunity={() => handleOpenCommunity({ kind: "explore" })}
            onOpenDeveloperProfile={(username) =>
              handleOpenCommunity({ kind: "profile", username })
            }
            onPublishMachine={(machineId) => setPublishModalMachineId(machineId)}
            onOpenNewMachineModal={(locId) => {
              setNewMachineDefaultLocationId(locId ?? "");
              setNewMachineModalOpen(true);
            }}
            onMoveMachineLocation={handleMoveMachineLocation}
            onEditMachine={handleEditMachine}
            onRenameMachine={handleRenameMachine}
            onDeleteMachine={handleDeleteMachine}
            cloudSyncStatus={controlPlaneRepo.configured ? cloudSyncStatus : null}
            onRetryCloudSync={
              controlPlaneRepo.configured
                ? () => {
                    void syncCloudControlPlane(cloudAccessTokenRef.current);
                  }
                : undefined
            }
            onReconnectCloudSync={
              controlPlaneRepo.configured ? handleReconnectCloudSync : undefined
            }
            onOpenProject={handleOpenProject}
            onCreateFromStarter={loadTemplate}
            onDuplicateProject={handleDuplicateProject}
            onImportYaml={handleImportYaml}
            onExportYaml={handleExportYaml}
            onOpenReplay={() => setActiveView("replay")}
            onOpenDeployments={() => setActiveView("deploy")}
          />
        )}

        {activeView === "community" && (
          <CommunityHubView
            subView={communitySubView}
            communityMachines={communityPackages}
            starredIds={workspaceState.starredCommunityIds ?? []}
            registeredAccounts={workspaceState.registeredAccounts}
            activeProfile={userProfile}
            workspaces={workspaceState.workspaces}
            activeWorkspaceId={activeWorkspace.id}
            locations={workspaceState.locations}
            authenticated={workspaceState.session.authenticated}
            onChangeSubView={handleOpenCommunity}
            onToggleStar={handleToggleCommunityStar}
            onForkToWorkspace={handleCreateMachineFromCommunity}
            onBackToWorkspace={() => {
              setActiveView("projects");
              syncBrowserPath(
                buildStudioPath({ kind: "workspace", workspaceSlug: activeWorkspace.slug }),
              );
            }}
          />
        )}

        {activeView === "account-settings" && (
          <AccountSettingsView
            profile={userProfile}
            session={workspaceState.session}
            runtimeEnv={runtimeEnv}
            takenUsernames={allTakenUsernames}
            onUpdateProfile={handleUpdateProfile}
            onOpenDeveloperProfile={(username) =>
              handleOpenCommunity({ kind: "profile", username })
            }
            onSignOut={handleSignOut}
            onBackToFleet={() => setActiveView("projects")}
          />
        )}

        {activeView === "workspace-settings" && (
          <WorkspaceSettingsView
            initialTab={settingsTab}
            activeWorkspace={activeWorkspace}
            workspaces={workspaceState.workspaces}
            locations={workspaceState.locations}
            machines={workspaceState.machines}
            fragments={workspaceState.fragments}
            currentUser={userProfile}
            onUpdateWorkspace={handleUpdateWorkspace}
            onDeleteWorkspace={handleDeleteWorkspace}
            onUpsertWorkspaceMember={handleUpsertWorkspaceMember}
            onRemoveWorkspaceMember={handleRemoveWorkspaceMember}
            cloudSyncStatus={controlPlaneRepo.configured ? cloudSyncStatus : null}
            onRetryCloudSync={
              controlPlaneRepo.configured
                ? () => {
                    void syncCloudControlPlane(cloudAccessTokenRef.current);
                  }
                : undefined
            }
            onReconnectCloudSync={
              controlPlaneRepo.configured ? handleReconnectCloudSync : undefined
            }
            onSelectWorkspace={(workspaceId) =>
              setWorkspaceState((prev) => ({ ...prev, activeWorkspaceId: workspaceId }))
            }
            onOpenCreateWorkspace={() => setCreateWorkspaceOpen(true)}
            onBackToFleet={() => setActiveView("projects")}
          />
        )}

        {activeView === "fragments" && (
          <FragmentsView
            workspace={activeWorkspace}
            fragments={workspaceState.fragments}
            activeMachine={activeMachineRecord}
            activeProjectName={manifest.project.name}
            onCreateFragment={handleCreateFragment}
            onAttachFragmentToActivePart={handleAttachFragmentToActivePart}
            onToggleAttachmentDisabled={handleToggleAttachmentDisabled}
            onRemoveAttachment={handleRemoveAttachment}
            onOpenDeployments={() => setActiveView("deploy")}
          />
        )}

        {activeView === "deploy" && (
          <DeploymentsView
            workspace={activeWorkspace}
            locations={workspaceState.locations}
            fragments={workspaceState.fragments}
            machines={workspaceState.machines}
            rolloutAudit={workspaceState.rolloutAudit}
            onPromoteFragment={handlePromoteFragment}
            onVerifyRevisionInSim={handleVerifyRevisionInSim}
            onUpdateMaintenanceWindow={handleUpdateMaintenanceWindow}
          />
        )}

        {!inFleetConsole && activeSection === "configure" && (
          <MachineConfigurationStudio
            initialMode={configModeForView(activeView)}
            initialBuilderPanel={builderPanelRequest}
            onClearInitialBuilderPanel={() => setBuilderPanelRequest(null)}
            workspace={activeWorkspace}
            location={activeLocation}
            locationBreadcrumb={activeLocationBreadcrumb}
            machine={activeMachineRecord}
            workspaceRemoteMachines={Object.values(workspaceState.machines)
              .filter(
                (m) =>
                  m.workspaceId === activeWorkspace.id && m.id !== activeMachineRecord.id,
              )
              .map((m) => {
                const loc = workspaceState.locations.find((l) => l.id === m.locationId);
                return {
                  id: m.id,
                  name: m.name,
                  slug: m.slug,
                  locationName: loc?.name ?? "Workspace",
                  ref: `${activeWorkspace.slug}/${loc?.slug ?? "local"}/${m.slug}`,
                };
              })}
            projectName={manifest.project.name}
            robotConfig={validation.ok ? validation.config : null}
            robotYaml={workingRobotYaml}
            savedRobotYaml={savedRobotYaml}
            graphYaml={currentGraphYaml}
            compiledYamlV3={compiledYamlV3}
            compiledJsonV3={compiledJsonV3}
            posesYaml={
              readCurrentPosesYamlForActiveMachine() ??
              'schema_version: "1"\nkind: hiyelx.saved_poses\nposes: []\n'
            }
            onApplyPosesYaml={handleApplyPosesYamlFromCode}
            projectSync={projectSyncState}
            workspaceFiles={workspaceCustomFiles}
            onReadProjectFile={handleReadProjectFile}
            onWriteProjectFile={handleWriteProjectFile}
            onCreateWorkspaceFile={handleCreateWorkspaceFile}
            onSaveWorkspaceFile={handleSaveWorkspaceFile}
            onDeleteWorkspaceFile={handleDeleteWorkspaceFile}
            onSaveRobotYaml={handleSaveAndSyncNow}
            onSyncAllToIde={handleSyncAllToIde}
            environmentScene={sharedScene}
            onChangeEnvironmentScene={setSharedScene}
            favoriteTemplateIds={workspaceState.favoriteTemplateIds ?? []}
            customDesigns={customDesigns}
            onRegisterDesign={handleRegisterCustomDesign}
            onToggleFavoriteTemplate={handleToggleFavoriteTemplate}
            onApplyRobotTemplate={handleApplyRobotTemplate}
            diagnostics={validation.diagnostics}
            graph={graph}
            dagValidation={dagValidation}
            connectedOrigin={connectedOrigin}
            lastLaunchUrl={lastLaunchUrl}
            hostHealth={hostHealth}
            connectionError={connectionError}
            onPingHost={handlePingLiveHost}
            onReconnectHost={handleReconnectLastHost}
            apiClient={apiClientRef.current}
            localApiKeyHint={activeCapabilityToken}
            forgeKernelStatus={forgeKernelStatus}
            canUndo={undoStack.length > 0}
            canRedo={redoStack.length > 0}
            onUndo={handleUndoBuilder}
            onRedo={handleRedoBuilder}
            onConnectLaunchUrl={(url) => {
              void handleConnectLaunchUrl(url);
            }}
            onDisconnectLiveHost={handleDisconnectLiveHost}
            onYamlChange={handleYamlChange}
            onUpdateRobotMetadata={handleUpdateRobotMetadata}
            onAddComponentFromModal={handleAddComponentFromModal}
            onUpdateComponentSettings={handleUpdateComponentSettings}
            onUpdateComponentFrame={handleUpdateComponentFrame}
            onToggleComponentDependency={handleToggleComponentDependency}
            onRemoveComponent={handleRemoveComponent}
            onConnectEdge={handleConnectEdge}
            onRemoveEdge={handleRemoveEdge}
            onAddFolder={handleAddFolder}
            onDeleteFolder={handleDeleteFolder}
            onAssignComponentFolder={handleAssignComponentFolder}
            onAddService={handleAddPartService}
            onUpdateService={handleUpdatePartService}
            onToggleService={handleTogglePartService}
            onRemoveService={handleRemovePartService}
            onAddTrigger={handleAddPartTrigger}
            onUpdateTrigger={handleUpdatePartTrigger}
            onToggleTrigger={handleTogglePartTrigger}
            onRemoveTrigger={handleRemovePartTrigger}
            onAddJob={handleAddPartJob}
            onUpdateJob={handleUpdatePartJob}
            onToggleJob={handleTogglePartJob}
            onRemoveJob={handleRemovePartJob}
            onApplyAssistedRecipe={handleApplyAssistedRecipe}
            onUpdateMaintenanceWindow={handleUpdateMaintenanceWindow}
            onAddPart={handleAddPart}
            onUpdatePart={handleUpdatePart}
            onRemovePart={handleRemovePart}
            onChangeComputeTarget={handleChangeComputeTarget}
            onOpenWorkspaceSettings={() => handleOpenWorkspaceSettings("general")}
            onOpenMotion={() => setActiveView("kinematics")}
            onOpenConnect={handleOpenPythonConnect}
          />
        )}

        {activeView === "kinematics" && (
          <KinematicsLabView
            initialTemplate={manifest.project.template}
            robotConfig={effectiveRobotConfig}
            robotYaml={validation.ok ? workingRobotYaml : savedRobotYaml}
            customDesigns={customDesigns}
            machineId={activeMachineId}
            machineName={activeMachineRecord.name}
            apiClient={apiClientRef.current}
            hostSyncManagedByParent
            liveExternalState={liveExternalState}
            connectedOrigin={connectedOrigin}
            hostHealth={hostHealth}
            workspacePhysicsEngine={workspacePhysicsEngine}
            workspacePlanTier={activeWorkspace.planTier}
            configRevision={savedConfigRevision}
            posesExternalRevision={posesExternalRevision}
            onSavedPosesChanged={() => setPosesLocalRevision((prev) => prev + 1)}
            projectSync={projectSyncState}
            projectRunStatus={projectRunStatus}
            onWriteProjectFile={handleWriteProjectFile}
            onRunProjectRoute={(path) => {
              void handleRunProjectRoute(path);
            }}
            onRunProjectScene={(file, symbol) => {
              void handleRunProjectScene(file, symbol);
            }}
            onStopProjectRun={() => {
              void handleStopProjectRun();
            }}
            sharedScene={sharedScene}
            onChangeSharedScene={setSharedScene}
            onRecordLocalRun={(timeline) => {
              setLocalReplayTimelinesByMachine((prev) =>
                recordLocalReplayTimelineForMachine(prev, activeMachineId, timeline),
              );
            }}
            onOpenBuilderEnvironment={handleOpenBuilderEnvironment}
            onOpenBuilderDesigns={handleOpenBuilderDesigns}
            onOpenBuilderComponents={handleOpenBuilderComponents}
            onOpenConnect={handleOpenPythonConnect}
            onOpenObserve={(runId) => {
              setPendingObserveRunId(runId ?? null);
              void handleRefreshHistoryRuns(runId);
              setActiveView("replay");
            }}
            onOpenWorkspaceSettings={() => handleOpenWorkspaceSettings("general")}
            onEditComponentFrame={handleOpenBuilderComponent}
          />
        )}

        {activeView === "simulation" && (
          <SimulationStageView
            projectTemplate={manifest.project.template}
            robotConfig={effectiveRobotConfig}
            robotYaml={validation.ok ? workingRobotYaml : savedRobotYaml}
            customDesigns={customDesigns}
            machineName={activeMachineRecord.name}
            configRevision={savedConfigRevision}
            physicsEngine={workspacePhysicsEngine}
            apiClient={apiClientRef.current}
            liveExternalState={liveExternalState}
            forgeKernelStatus={forgeKernelStatus}
            sharedScene={sharedScene}
            onChangeSharedScene={setSharedScene}
            motionHandoff={motionHandoff}
            realToSimHandoff={realToSimHandoff}
            onDismissRealToSim={() => setRealToSimHandoff(null)}
            onOpenMotion={() => setActiveView("kinematics")}
            onOpenBuilderEnvironment={handleOpenBuilderEnvironment}
            onOpenBuilderDesigns={handleOpenBuilderDesigns}
            onOpenBuilderComponents={handleOpenBuilderComponents}
            onEditComponentFrame={handleOpenBuilderComponent}
            onChangePhysicsEngine={handleChangeWorkspacePhysicsEngine}
            onEmitFaultLog={(record) => {
              appendDiagnosticLog(record, activeMachineId);
            }}
          />
        )}

        {activeView === "connect" && (
          <section
            aria-label="Machine Python Connect View"
            className="min-h-0 flex-1 overflow-y-auto bg-[#f4f5f6]"
          >
            <div className="mx-auto max-w-[1120px] px-6 py-5">
              <PythonConnectPanel
                machine={activeMachineRecord}
                robotConfig={effectiveRobotConfig}
                robotYaml={workingRobotYaml}
                environmentScene={sharedScene}
                workspacePhysicsEngine={workspacePhysicsEngine}
                connectedOrigin={connectedOrigin}
                lastLaunchUrl={lastLaunchUrl}
                hostHealth={hostHealth}
                connectionError={connectionError}
                apiClient={apiClientRef.current}
                localApiKeyHint={activeCapabilityToken}
                projectSync={projectSyncState}
                onResolveProjectConflict={(filename, resolution) => {
                  void handleResolveProjectConflict(filename, resolution);
                }}
                onWriteProjectFile={handleWriteProjectFile}
                onConnectLaunchUrl={(url) => {
                  void handleConnectLaunchUrl(url);
                }}
                onReconnectHost={handleReconnectLastHost}
                onDisconnectLiveHost={handleDisconnectLiveHost}
                onOpenTopology={() => {
                  setBuilderPanelRequest("connection");
                  setActiveView("configurator");
                }}
                onOpenOperate={() => setActiveView("kinematics")}
              />
            </div>
          </section>
        )}

        {activeView === "replay" && (
          <ReplayTimelineView
            machineId={activeMachineId}
            machineProjectId={activeProjectId}
            machineSlug={activeMachineRecord.slug}
            machineName={activeMachineRecord.name}
            robotConfig={effectiveRobotConfig}
            customDesigns={customDesigns}
            sharedScene={sharedScene}
            connectedOrigin={connectedOrigin}
            liveRuns={liveHistoryRuns}
            liveTimeline={liveReplayTimeline}
            localTimelines={activeLocalReplayTimelines}
            initialSelectedRunId={pendingObserveRunId}
            isLoadingTimeline={liveReplayLoading}
            timelineError={liveReplayError}
            onSelectRun={(runId) => {
              setPendingObserveRunId(runId);
              void handleSelectHistoryRun(runId);
            }}
            onRefreshRuns={() => {
              void handleRefreshHistoryRuns(pendingObserveRunId ?? undefined);
            }}
            onCorrelateFault={(record) => {
              appendDiagnosticLog(record, activeMachineId);
              setActiveView("monitor");
            }}
            onOpenOperate={() => setActiveView("kinematics")}
          />
        )}

        {activeView === "applications" && (
          <ApplicationStudioView
            workflow={workflow}
            robotConfig={effectiveRobotConfig}
            onChangeWorkflow={setWorkflow}
          />
        )}

        {activeView === "dev-env" && (
          <DevEnvView
            files={[
              {
                path: "robot/robot.yaml",
                content: workingRobotYaml,
                readOnly: false,
                onChange: handleYamlChange,
              },
              {
                path: "applications/main.yaml",
                content: serializeApplicationWorkflowYaml(workflow),
                readOnly: true,
              },
              {
                path: "hiyelx.project.yaml",
                content: serializeProjectManifestYaml(manifest),
                readOnly: true,
              },
              {
                path: "robot/connections/graph.yaml",
                content: serializeRobotGraphYaml(graph),
                readOnly: true,
              },
            ]}
          />
        )}

        {activeView === "monitor" && (
          <MonitorView
            machineName={activeMachineRecord.name}
            status={streamStatus}
            frames={telemetryFrames}
            connectedOrigin={connectedOrigin}
            hostHealth={hostHealth}
            liveExternalState={liveExternalState}
            liveMachineSamples={activeLiveMachineSamples}
            logs={activeDiagnosticLogs}
            observeProof={observeProof}
            localHilReports={localHilReports}
            onRefreshObserveProof={() => {
              void handleRefreshObserveProof();
            }}
            onImportHilReport={(report) => {
              void handleImportHilReport(report);
            }}
            onClearTelemetry={handleClearTelemetry}
            onClearLogs={clearActiveDiagnosticLogs}
            onOpenConnect={handleOpenPythonConnect}
            onOpenOperate={() => setActiveView("kinematics")}
          />
        )}
      </main>

      <NewMachineModal
        open={newMachineModalOpen}
        workspaces={workspaceState.workspaces}
        activeWorkspaceId={activeWorkspace.id}
        locations={workspaceState.locations}
        defaultLocationId={newMachineDefaultLocationId}
        communityMachines={communityPackages}
        onClose={() => setNewMachineModalOpen(false)}
        onCreateMachine={handleCreateMachine}
        onCreateFromCommunity={handleCreateMachineFromCommunity}
        onImportYaml={handleImportYaml}
        onCreateFromStarter={loadTemplate}
      />

      {(() => {
        const targetMachine = publishModalMachineId
          ? (workspaceState.machines[publishModalMachineId] ?? null)
          : null;
        const targetProj = targetMachine
          ? (projects.find((p) => p.id === targetMachine.projectId) ?? null)
          : null;
        const targetRobotYaml =
          targetMachine?.projectId === activeProjectId
            ? workingRobotYaml
            : (targetProj?.robotYaml ?? "");
        const targetEnvScene = targetMachine
          ? resolveMachineEnvironment(environmentsByMachine, {
              machineId: targetMachine.id,
              projectId: targetMachine.projectId,
              template: targetProj?.manifest.project.template ?? null,
            })
          : sharedScene;
        const targetParsed = validateRobotConfigYaml(targetRobotYaml);
        const targetWs = targetMachine
          ? (workspaceState.workspaces.find((w) => w.id === targetMachine.workspaceId) ??
            activeWorkspace)
          : activeWorkspace;
        return (
          <PublishMachineModal
            open={targetMachine !== null}
            machine={targetMachine}
            publisher={userProfile}
            robotYaml={targetRobotYaml}
            environmentYaml={serializeEnvironmentYaml(targetEnvScene)}
            starterCodeFiles={
              targetMachine
                ? [
                    {
                      path: "main.py",
                      language: "python",
                      content: generateMachinePythonSdkCode({
                        machine: targetMachine,
                        projectName: targetMachine.name,
                        robotConfig: targetParsed.ok ? targetParsed.config : null,
                        workspaceSlug: targetWs.slug,
                      }),
                    },
                    {
                      path: "pyproject.toml",
                      language: "toml",
                      content: `[project]\nname = "${targetMachine.slug}"\nversion = "1.0.0"\nrequires-python = ">=3.12"\ndependencies = ["hiyelx>=2.0.0"]\n`,
                    },
                  ]
                : []
            }
            onClose={() => setPublishModalMachineId(null)}
            onPublish={handlePublishMachineToCommunity}
          />
        );
      })()}

      <WorkspaceOnboardingModal
        open={createWorkspaceOpen}
        onClose={() => setCreateWorkspaceOpen(false)}
        onCreateWorkspace={handleCreateWorkspace}
      />

      <CommandPalette
        open={commandPaletteOpen}
        commands={commands}
        onClose={() => setCommandPaletteOpen(false)}
      />
    </div>
  );
}

export function StudioApp() {
  return (
    <QueryClientProvider client={queryClient}>
      <StudioWorkbench />
    </QueryClientProvider>
  );
}
