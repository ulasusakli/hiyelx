import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  Check,
  Copy,
  Cpu,
  Download,
  Film,
  Keyboard,
  Link2,
  PanelRightClose,
  PanelRightOpen,
  Pause,
  Play,
  Repeat,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  Wifi,
  WifiOff,
} from "lucide-react";
import type {
  LibraryDesignDetail,
  LiveMachineState,
  ProjectRunStatus,
  ReplayTimeline,
  ReplayTimelineFrame,
  StudioApiClient,
} from "@hiyelx/api-client";
import type { PhysicsEngine, RobotConfig } from "@hiyelx/config-engine";
import { studioButtonClass } from "@hiyelx/ui";
import type { WorkspacePlanTier } from "@hiyelx/workspace-engine";
import {
  resolveEffectiveHostState,
  type HostConnectionHealth,
} from "../shell/hostHealth.ts";
import type { ProjectFolderSyncState } from "../shell/projectFolderSync.ts";
import { useStudioUiStore } from "../shell/uiStore.ts";
import { StageViewportToolbar } from "../simulation/StageViewportToolbar.tsx";
import {
  DEFAULT_CONTROL_TUNING,
  analyzePose,
  applyTargetFrameToChain,
  buildAmrNavigationSteps,
  buildKinematicChainFromRobotConfig,
  buildPolicyEpisodeExport,
  computeCrossBranchClearance,
  computeObstacleClearanceMm,
  extractKinematicGroupsFromRobotConfig,
  generateHiyelxProgramCode,
  generateSmartRoutine,
  getChainMaxReachM,
  getDefaultJointPositions,
  getDefaultTargetFrameId,
  listControllableTargetFrames,
  planTaskSequence,
  planWithHiyelxCortex,
  resolveChainArchetype,
  resolveMachineFrameTree,
  solveFk,
  solveIk,
  tryGetPresetKinematicChain,
  type ControllableTargetFrame,
  type CortexMissingEntitySuggestion,
  type CortexPlanResult,
  type JointPositions,
  type KinematicChainSpec,
  type KinematicGroupChain,
  type MotionAnalysisReport,
  type MotionProfile,
  type MotionTaskStep,
  type PlannedTrajectory,
  type PlanningSpace,
  type Pose2D,
} from "@hiyelx/kinematics-engine";
import { resolveRobotDesignForConfig } from "../configuration/designCatalogStore.ts";
import {
  WebGLRobotStage,
  type CompanionLimbStageInput,
  type StageCameraPreset,
  type TrajectoryColorMode,
} from "../simulation/WebGLRobotStage.tsx";
import { WorldFrameTreeOverlay } from "../simulation/WorldFrameTreeOverlay.tsx";
import { extractIncomingSdkJoints } from "../simulation/sdkPoseInterpolation.ts";
import {
  createDefaultSharedScene,
  evaluateDynamicWorld,
  getSceneZones,
  syncPrimaryDropZone,
  toWorkspaceObstacles,
  type SharedMotionHandoff,
  type SharedSimulationScene,
} from "../simulation/sceneTypes.ts";
import {
  classifyLiveCommand,
  formatLogTimestampMs,
} from "./IdeCommandStreamPanel.tsx";
import type { PythonMotionAudit } from "./MotionContextInspector.tsx";
import type { MotionSelection } from "./MotionProgramSidebar.tsx";
import {
  OperateRightDrawer,
  type LastRecordedOperateRun,
  type OperateDrawerTab,
  type OperateLiveCommandEvent,
} from "./OperateRightDrawer.tsx";
import {
  buildStarterProjectScenePython,
  clampPoseJointDeg,
  getCustomPoseLimit,
  loadSavedPoses,
  loadSavedSequences,
  loadSavedWaypoints,
  mergeIncomingNamedPoses,
  nextCustomPoseSlot,
  persistSavedPoses,
  persistSavedSequences,
  persistSavedWaypoints,
  savedPoseToJointRad,
  serializePosesForHost,
  serializeSequenceToRouteYaml,
  type SavedMotionSequenceRecord,
  type SavedPoseRecord,
} from "./savedPoses.ts";

function buildZeroJointPositions(chain: KinematicChainSpec): Record<string, number> {
  const out: Record<string, number> = {};
  for (const joint of chain.joints) {
    out[joint.name] = Math.max(joint.limit.lowerRad, Math.min(joint.limit.upperRad, 0));
  }
  return out;
}

function buildDefaultRunSlug(label: string): string {
  const base = label
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 28);
  return `${base || "motion-seq"}-01`;
}

function incrementRunSlug(current: string, fallbackBase: string): string {
  const trimmed = current.trim();
  const match = /^(.*?)(\d+)$/.exec(trimmed);
  if (match) {
    const prefix = match[1] ?? "";
    const numStr = match[2] ?? "1";
    const nextNum = Number.parseInt(numStr, 10) + 1;
    return `${prefix}${String(nextNum).padStart(numStr.length, "0")}`;
  }
  return trimmed ? `${trimmed}-02` : buildDefaultRunSlug(fallbackBase);
}

function createInitialStep(chain: KinematicChainSpec, joints: JointPositions): MotionTaskStep {
  const archetype = resolveChainArchetype(chain);
  return {
    id: "step-1",
    name: archetype === "amr_diff" ? "Origin" : "Home",
    joints: { ...joints },
    ...(archetype === "amr_diff" ? { basePose2D: { x: 0, y: 0, theta: 0 } } : {}),
    action: "move",
    gripperApertureM: chain.gripper?.maxApertureM ?? 0.06,
    dwellS: 0,
    blendRadiusM: 0,
    speedScale: 0.85,
    space: "joint",
    targetObjectId: null,
  };
}

export interface KinematicsLabViewProps {
  readonly initialTemplate: string | null | undefined;
  readonly machineId?: string;
  readonly machineName?: string;
  readonly robotConfig?: RobotConfig | null;
  readonly robotYaml?: string;
  readonly customDesigns?: readonly LibraryDesignDetail[];
  readonly apiClient?: StudioApiClient | null;
  /**
   * When true, the parent shell (`StudioApp`) owns ordered `sync_config` -> `sync_environment`
   * -> `sync_named_poses` host synchronization, preventing duplicate burst calls.
   */
  readonly hostSyncManagedByParent?: boolean;
  readonly liveExternalState?: LiveMachineState | null;
  readonly connectedOrigin?: string | null;
  readonly hostHealth?: HostConnectionHealth | null;
  readonly workspacePhysicsEngine?: PhysicsEngine;
  readonly workspacePlanTier?: WorkspacePlanTier;
  readonly configRevision?: number;
  readonly posesExternalRevision?: number;
  readonly onSavedPosesChanged?: () => void;
  readonly projectSync?: ProjectFolderSyncState | null;
  readonly projectRunStatus?: ProjectRunStatus | null;
  readonly onWriteProjectFile?: (
    filename: string,
    content: string,
    overwrite?: boolean,
  ) => Promise<{ readonly ok: boolean; readonly conflict?: boolean; readonly error?: string }>;
  readonly onRunProjectRoute?: (routePath: string) => void;
  readonly onRunProjectScene?: (file: string, symbol: string) => void;
  readonly onStopProjectRun?: () => void;
  readonly sharedScene?: SharedSimulationScene;
  readonly onChangeSharedScene?: (next: SharedSimulationScene) => void;
  readonly onRecordLocalRun?: (timeline: ReplayTimeline) => void;
  readonly onOpenBuilderEnvironment?: () => void;
  readonly onOpenBuilderDesigns?: () => void;
  readonly onOpenBuilderComponents?: () => void;
  readonly onOpenConnect?: () => void;
  readonly onOpenObserve?: (runId?: string) => void;
  readonly onOpenWorkspaceSettings?: () => void;
  readonly onEditComponentFrame?: (componentId: string) => void;
  readonly onSendToSimulation?: (handoff: SharedMotionHandoff) => void;
}

function baseLocalToWorldPose(
  fk: {
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly roll: number;
    readonly pitch: number;
    readonly yaw: number;
  },
  base: Pose2D,
  isMobileManipulator: boolean,
): {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly roll: number;
  readonly pitch: number;
  readonly yaw: number;
} {
  if (!isMobileManipulator) return fk;
  const c = Math.cos(base.theta);
  const s = Math.sin(base.theta);
  return {
    ...fk,
    x: base.x + c * fk.x - s * fk.y,
    y: base.y + s * fk.x + c * fk.y,
    yaw: fk.yaw + base.theta,
  };
}

function worldToBaseLocalTarget(
  pos: { readonly x: number; readonly y: number; readonly z: number },
  rpy: { readonly roll: number; readonly pitch: number; readonly yaw: number },
  base: Pose2D,
  isMobileManipulator: boolean,
): {
  readonly pos: { readonly x: number; readonly y: number; readonly z: number };
  readonly rpy: { readonly roll: number; readonly pitch: number; readonly yaw: number };
} {
  if (!isMobileManipulator) return { pos, rpy };
  const dx = pos.x - base.x;
  const dy = pos.y - base.y;
  const c = Math.cos(-base.theta);
  const s = Math.sin(-base.theta);
  return {
    pos: {
      x: c * dx - s * dy,
      y: s * dx + c * dy,
      z: pos.z,
    },
    rpy: {
      ...rpy,
      yaw: rpy.yaw - base.theta,
    },
  };
}

export function KinematicsLabView(props: KinematicsLabViewProps) {
  const {
    initialTemplate,
    machineName,
    robotConfig = null,
    customDesigns = [],
    onOpenBuilderDesigns,
    onOpenBuilderComponents,
  } = props;

  const resolvedDesign = useMemo(
    () => resolveRobotDesignForConfig(robotConfig, customDesigns),
    [robotConfig, customDesigns],
  );
  const robotGroups = useMemo<readonly KinematicGroupChain[]>(
    () => extractKinematicGroupsFromRobotConfig(robotConfig, resolvedDesign),
    [robotConfig, resolvedDesign],
  );
  const isMultiLimb = robotGroups.length > 1;
  const activeYamlChain = useMemo(
    () =>
      isMultiLimb
        ? (robotGroups[0]?.chain ?? null)
        : buildKinematicChainFromRobotConfig(robotConfig, resolvedDesign),
    [isMultiLimb, robotGroups, robotConfig, resolvedDesign],
  );
  const resolvedBaseChain = useMemo(() => {
    if (isMultiLimb) return robotGroups[0]!.chain;
    if (activeYamlChain) return activeYamlChain;
    // Strict single-source rule (ADR 0007): never fabricate a phantom 5-DOF robot
    // when the machine has an actual (blank/unconfigured) robotConfig.
    if (!robotConfig) return tryGetPresetKinematicChain(initialTemplate);
    return null;
  }, [isMultiLimb, robotGroups, activeYamlChain, robotConfig, initialTemplate]);

  if (!resolvedBaseChain) {
    const displayName = machineName || robotConfig?.robot.name || "Current Machine";
    const componentCount = robotConfig?.components.length ?? 0;
    const designRef = robotConfig?.robot.design_ref ?? null;
    return (
      <section
        aria-label="Kinematics and Motion Laboratory"
        className="flex min-h-[600px] flex-1 items-center justify-center bg-[#f4f7fb] p-8 text-slate-900"
      >
        <div
          aria-label="Unconfigured machine motion empty state"
          className="w-full max-w-lg rounded-3xl border border-slate-200/90 bg-white p-8 text-center shadow-[0_12px_36px_rgba(15,23,42,0.06)]"
        >
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-950 text-blue-400">
            <Cpu className="h-6 w-6" aria-hidden="true" />
          </div>
          <h2 className="mt-4 text-base font-semibold tracking-tight text-slate-950">
            No Robot Design Assigned to {displayName}
          </h2>
          <p className="mt-2 text-xs leading-relaxed text-slate-600">
            Motion Studio runs strictly 1:1 against this machine&apos;s configured{" "}
            <strong className="font-semibold text-slate-900">RobotDesign (URDF)</strong> and bound
            actuators — HIYELX never shows a placeholder robot model.
          </p>
          <div className="mt-4 inline-flex flex-wrap items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 font-mono text-[10.5px] text-slate-600">
            <span>{componentCount} component(s)</span>
            <span>·</span>
            <span>{designRef ? `design_ref: ${designRef}` : "No design_ref bound"}</span>
          </div>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
            {onOpenBuilderComponents && (
              <button
                type="button"
                onClick={onOpenBuilderComponents}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-950 px-4 py-2 text-xs font-semibold text-white shadow-2xs transition hover:bg-blue-600"
              >
                <Cpu className="h-3.5 w-3.5" aria-hidden="true" />
                Add Arm / Components
              </button>
            )}
            {onOpenBuilderDesigns && (
              <button
                type="button"
                onClick={onOpenBuilderDesigns}
                className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white shadow-2xs transition hover:bg-blue-700"
              >
                <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                Assign Robot Design / Import URDF
              </button>
            )}
          </div>
        </div>
      </section>
    );
  }

  return (
    <KinematicsLabWorkspace
      {...props}
      robotGroups={robotGroups}
      resolvedBaseChain={resolvedBaseChain}
    />
  );
}

function KinematicsLabWorkspace({
  machineId,
  machineName,
  robotConfig = null,
  robotYaml = "",
  apiClient = null,
  hostSyncManagedByParent = false,
  liveExternalState = null,
  connectedOrigin = null,
  hostHealth = null,
  workspacePhysicsEngine = "kinematic",
  workspacePlanTier = "local",
  configRevision = 0,
  posesExternalRevision = 0,
  onSavedPosesChanged,
  projectSync = null,
  projectRunStatus = null,
  onWriteProjectFile,
  onRunProjectRoute,
  onRunProjectScene,
  onStopProjectRun,
  sharedScene: externalScene,
  onChangeSharedScene,
  onRecordLocalRun,
  onOpenBuilderEnvironment,
  onOpenConnect,
  onOpenObserve,
  onOpenWorkspaceSettings,
  onEditComponentFrame,
  robotGroups,
  resolvedBaseChain,
}: KinematicsLabViewProps & {
  readonly robotGroups: readonly KinematicGroupChain[];
  readonly resolvedBaseChain: KinematicChainSpec;
}) {
  const isMultiLimb = robotGroups.length > 1;
  const activeYamlChain = resolvedBaseChain;
  const activeYamlFingerprint = useMemo(
    () =>
      isMultiLimb
        ? JSON.stringify(
            robotGroups.map((g) => ({
              groupId: g.groupId,
              id: g.chain.id,
              joints: g.chain.joints,
              gripper: g.chain.gripper,
            })),
          )
        : JSON.stringify({
            id: activeYamlChain.id,
            label: activeYamlChain.label,
            archetype: activeYamlChain.archetype,
            joints: activeYamlChain.joints,
            gripper: activeYamlChain.gripper,
          }),
    [isMultiLimb, robotGroups, activeYamlChain],
  );

  const [activeGroupId, setActiveGroupId] = useState<string | null>(
    () => robotGroups[0]?.groupId ?? null,
  );
  const [savedGroupJoints, setSavedGroupJoints] = useState<
    Record<string, Record<string, number>>
  >(() => {
    const map: Record<string, Record<string, number>> = {};
    for (const grp of robotGroups) {
      map[grp.groupId] = getDefaultJointPositions(grp.chain);
    }
    return map;
  });

  // Always derive the active kinematic chain directly from Builder's configured robot!
  const chain: KinematicChainSpec = useMemo(() => {
    if (isMultiLimb) {
      return (
        robotGroups.find((g) => g.groupId === activeGroupId)?.chain ??
        robotGroups[0]!.chain
      );
    }
    return activeYamlChain;
  }, [isMultiLimb, robotGroups, activeGroupId, activeYamlChain]);

  const activeLimbGroup = useMemo<KinematicGroupChain | null>(
    () => (isMultiLimb ? (robotGroups.find((g) => g.chain.id === chain.id) ?? robotGroups[0] ?? null) : null),
    [isMultiLimb, robotGroups, chain.id],
  );
  const archetype = useMemo(() => resolveChainArchetype(chain), [chain]);
  const maxReachM = useMemo(() => getChainMaxReachM(chain), [chain]);

  // v1.24 Frame-Aware Motion Planning: discover controllable tip frames (flange + attached gripper/tools)
  const controllableFrames = useMemo<readonly ControllableTargetFrame[]>(
    () => listControllableTargetFrames(robotConfig, chain),
    [robotConfig, chain],
  );
  const controllableFramesKey = useMemo(
    () =>
      controllableFrames
        .map((f) => `${f.id}:${f.offsetFromFlangeMm.join(",")}:${f.attachedGeometryRadiusM}`)
        .join("|"),
    [controllableFrames],
  );
  const [selectedTargetFrameId, setSelectedTargetFrameId] = useState<string>(() =>
    getDefaultTargetFrameId(controllableFrames),
  );
  const effectiveTargetFrameId = controllableFrames.some((f) => f.id === selectedTargetFrameId)
    ? selectedTargetFrameId
    : getDefaultTargetFrameId(controllableFrames);
  const resolvedFrameTarget = useMemo(
    () => applyTargetFrameToChain(chain, robotConfig, effectiveTargetFrameId),
    [chain, robotConfig, effectiveTargetFrameId],
  );
  const planningChain = resolvedFrameTarget.chain;
  const activeTargetFrame = resolvedFrameTarget.targetFrame;

  // Shared 3D cell state
  const [fallbackScene, setFallbackScene] = useState<SharedSimulationScene>(() =>
    createDefaultSharedScene(maxReachM),
  );
  const scene = externalScene ?? fallbackScene;
  const sceneZones = useMemo(() => getSceneZones(scene), [scene]);
  const [hiddenSceneKeys, setHiddenSceneKeys] = useState<readonly string[]>([]);

  function commitSceneUpdate(next: SharedSimulationScene) {
    const synced = syncPrimaryDropZone(next);
    if (onChangeSharedScene) {
      onChangeSharedScene(synced);
    } else {
      setFallbackScene(synced);
    }
  }

  function handleToggleSceneItemVisibility(itemKey: string) {
    setHiddenSceneKeys((prev) =>
      prev.includes(itemKey) ? prev.filter((k) => k !== itemKey) : [...prev, itemKey],
    );
  }

  function handleDeleteSceneItem(
    kind: "workpiece" | "obstacle" | "zone" | "conveyor" | "sdk_object",
    id: string,
  ) {
    if (kind === "sdk_object") {
      if (isOnline && apiClient) {
        void apiClient
          .sendMachineCommand({ action: "remove_world_object", id })
          .catch(() => {});
      }
      flashActionFeedback(`Removed live SDK object "${id}"`);
      return;
    }
    if (kind === "workpiece") {
      commitSceneUpdate({
        ...scene,
        workpieces: scene.workpieces.filter((w) => w.id !== id),
      });
    } else if (kind === "obstacle") {
      commitSceneUpdate({
        ...scene,
        obstacles: scene.obstacles.filter((o) => o.id !== id),
      });
    } else if (kind === "zone") {
      commitSceneUpdate({
        ...scene,
        zones: sceneZones.filter((z) => z.id !== id),
      });
    } else if (kind === "conveyor") {
      commitSceneUpdate({
        ...scene,
        conveyors: scene.conveyors.filter((c) => c.id !== id),
        workpieces: scene.workpieces.map((w) =>
          w.conveyorId === id ? { ...w, conveyorId: null } : w,
        ),
      });
    }
    setHiddenSceneKeys((prev) => prev.filter((k) => k !== `${kind}:${id}`));
    flashActionFeedback(`Removed ${kind} "${id}" (synced to environment.yaml)`);
  }

  function handleClearSceneObstacles() {
    if (scene.obstacles.length === 0) return;
    commitSceneUpdate({ ...scene, obstacles: [] });
    setHiddenSceneKeys((prev) => prev.filter((k) => !k.startsWith("obstacle:")));
    flashActionFeedback("Cleared all Working Environment obstacles");
  }

  // Clean 2-Pane Operate Layout State (Full-Bleed 3D Stage + 3-Tab Right Drawer, Control primary)
  const hostState = resolveEffectiveHostState(connectedOrigin, hostHealth);
  const isOnline = hostState === "online";
  const stageTheme = useStudioUiStore((state) => state.stageTheme);
  const toggleStageTheme = useStudioUiStore((state) => state.toggleStageTheme);
  const [inspectorOpen, setInspectorOpen] = useState<boolean>(true);
  const [inspectorTab, setInspectorTab] = useState<OperateDrawerTab>("control");
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);
  const [copiedSdk, setCopiedSdk] = useState<boolean>(false);
  const [cameraPreset, setCameraPreset] = useState<StageCameraPreset>("iso");
  const [cameraResetTick, setCameraResetTick] = useState<number>(0);
  const [showFrames, setShowFrames] = useState<boolean>(true);
  const [showDome, setShowDome] = useState<boolean>(false);
  const [showGhost, setShowGhost] = useState<boolean>(false);
  const [showTrail, setShowTrail] = useState<boolean>(false);
  const [trailResetKey, setTrailResetKey] = useState<number>(0);
  const [shortcutsOpen, setShortcutsOpen] = useState<boolean>(false);
  const [copiedHudKind, setCopiedHudKind] = useState<"pose" | "joints" | null>(null);
  useEffect(() => {
    if (!copiedHudKind) return;
    const timer = window.setTimeout(() => setCopiedHudKind(null), 1400);
    return () => window.clearTimeout(timer);
  }, [copiedHudKind]);
  const [trajectoryColorMode, setTrajectoryColorMode] = useState<TrajectoryColorMode>("risk");
  const [orientationLocked, setOrientationLocked] = useState<boolean>(false);
  const [pythonAudit, setPythonAudit] = useState<PythonMotionAudit | null>(null);
  const [localSafeStopped, setLocalSafeStopped] = useState<boolean>(false);
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);
  const [liveEvents, setLiveEvents] = useState<readonly OperateLiveCommandEvent[]>([]);
  const liveEventSeqRef = useRef<number>(0);
  const [praxisPrompt, setPraxisPrompt] = useState<string>("");
  const [praxisResult, setPraxisResult] = useState<CortexPlanResult | null>(null);

  function flashActionFeedback(message: string) {
    setActionFeedback(message);
    window.setTimeout(() => {
      setActionFeedback((curr) => (curr === message ? null : curr));
    }, 2600);
  }

  const poseStorageKey = useMemo(
    () =>
      (machineId || robotConfig?.robot.id || machineName || chain.id).replace(/[^a-z0-9_-]/gi, "_"),
    [chain.id, machineId, machineName, robotConfig?.robot.id],
  );
  const legacyPoseKeys = useMemo(
    () =>
      [robotConfig?.robot.id, machineName, chain.id]
        .filter((k): k is string => Boolean(k && k.trim()))
        .map((k) => k.replace(/[^a-z0-9_-]/gi, "_")),
    [chain.id, machineName, robotConfig?.robot.id],
  );
  const jointNamesKey = useMemo(
    () => chain.joints.map((j) => j.name).join(","),
    [chain.joints],
  );
  const [savedPoses, setSavedPoses] = useState<readonly SavedPoseRecord[]>(() =>
    loadSavedPoses(poseStorageKey, chain, archetype, legacyPoseKeys),
  );
  const [activePoseSlot, setActivePoseSlot] = useState<number | null>(1);
  const savedPosesRef = useRef<readonly SavedPoseRecord[]>(savedPoses);
  savedPosesRef.current = savedPoses;

  // Reload saved poses when machine identity, archetype, joint signature, or IDE `poses.yaml` updates
  useEffect(() => {
    setSavedPoses(loadSavedPoses(poseStorageKey, chain, archetype, legacyPoseKeys));
    if (posesExternalRevision === 0) {
      setActivePoseSlot(1);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [archetype, jointNamesKey, poseStorageKey, posesExternalRevision]);

  // Sync Studio's saved poses to StudioHost whenever connected, switching machines, or host finishes config sync
  // (skipped when StudioApp owns the ordered host sync pipeline to prevent duplicate/racing calls)
  useEffect(() => {
    if (hostSyncManagedByParent || !isOnline || !apiClient) return;
    void apiClient
      .sendMachineCommand({
        action: "sync_named_poses",
        poses: serializePosesForHost(savedPosesRef.current),
      })
      .catch(() => {});
  }, [apiClient, hostSyncManagedByParent, isOnline, poseStorageKey, liveExternalState?.machine_id]);

  // Sync active Working Environment obstacles & keep-out zones into StudioHost collision planner
  // (skipped when StudioApp owns the ordered host sync pipeline)
  const envObstaclesPayloadKey = useMemo(
    () =>
      JSON.stringify(
        toWorkspaceObstacles(scene).map((obs) => ({
          id: obs.id,
          name: obs.name,
          shape: obs.shape ?? "box",
          position_m: obs.position,
          ...(obs.sizeXyz ? { size_m: obs.sizeXyz } : {}),
          radius_m: obs.radiusM,
        })),
      ),
    [scene],
  );
  useEffect(() => {
    if (hostSyncManagedByParent || !isOnline || !apiClient) return;
    const obstacles = toWorkspaceObstacles(scene).map((obs) => ({
      id: obs.id,
      name: obs.name,
      shape: obs.shape ?? "box",
      position_m: [obs.position[0], obs.position[1], obs.position[2]] as const,
      ...(obs.sizeXyz
        ? { size_m: [obs.sizeXyz[0], obs.sizeXyz[1], obs.sizeXyz[2]] as const }
        : {}),
      radius_m: obs.radiusM,
    }));
    void apiClient
      .sendMachineCommand({
        action: "sync_environment",
        obstacles,
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiClient, hostSyncManagedByParent, isOnline, envObstaclesPayloadKey]);

  // Throttled (~15 Hz trailing) 2-way live sync from Operate -> Control back to StudioHost
  const liveSyncTimerRef = useRef<number | null>(null);
  const pendingJointSyncRef = useRef<{
    readonly jointsRad: Record<string, number>;
    readonly label: string;
  } | null>(null);
  const pendingGripperSyncRef = useRef<number | null>(null);
  const lastLiveSyncSentMsRef = useRef<number>(0);

  function flushLiveControlSync() {
    if (!isOnline || !apiClient) {
      pendingJointSyncRef.current = null;
      pendingGripperSyncRef.current = null;
      return;
    }
    const radToDeg = 180 / Math.PI;
    const jointReq = pendingJointSyncRef.current;
    if (jointReq) {
      pendingJointSyncRef.current = null;
      const degMap: Record<string, number> = {};
      for (const j of chain.joints) {
        degMap[j.name] = Number(((jointReq.jointsRad[j.name] ?? 0) * radToDeg).toFixed(2));
      }
      const armComp = robotConfig?.components.find(
        (c) => c.model === "sim.arm" || c.model.startsWith("arm."),
      );
      void apiClient
        .sendMachineCommand({
          action: "move_joints",
          ...(armComp ? { component: armComp.id } : {}),
          units: "deg",
          values: degMap,
          label: jointReq.label,
          source: "studio",
        })
        .catch(() => {});
    }
    const gripReq = pendingGripperSyncRef.current;
    if (gripReq !== null) {
      pendingGripperSyncRef.current = null;
      const gripComp = robotConfig?.components.find(
        (c) => c.model === "sim.gripper" || c.model.includes("gripper"),
      );
      void apiClient
        .sendMachineCommand({
          action: "set_gripper",
          ...(gripComp ? { component: gripComp.id } : {}),
          mode: "aperture",
          aperture_m: Number(gripReq.toFixed(4)),
          source: "studio",
        })
        .catch(() => {});
    }
    lastLiveSyncSentMsRef.current = performance.now();
  }

  function cancelPendingLiveSync() {
    if (liveSyncTimerRef.current !== null) {
      window.clearTimeout(liveSyncTimerRef.current);
      liveSyncTimerRef.current = null;
    }
    pendingJointSyncRef.current = null;
    pendingGripperSyncRef.current = null;
  }

  function scheduleLiveControlSync() {
    if (!isOnline || !apiClient) return;
    const elapsed = performance.now() - lastLiveSyncSentMsRef.current;
    if (elapsed >= 65) {
      if (liveSyncTimerRef.current !== null) {
        window.clearTimeout(liveSyncTimerRef.current);
        liveSyncTimerRef.current = null;
      }
      flushLiveControlSync();
      return;
    }
    if (liveSyncTimerRef.current === null) {
      liveSyncTimerRef.current = window.setTimeout(() => {
        liveSyncTimerRef.current = null;
        flushLiveControlSync();
      }, Math.max(12, 65 - elapsed));
    }
  }

  useEffect(() => {
    return () => {
      if (liveSyncTimerRef.current !== null) {
        window.clearTimeout(liveSyncTimerRef.current);
      }
    };
  }, []);

  const [joints, setJoints] = useState<Record<string, number>>(() =>
    getDefaultJointPositions(chain),
  );
  const [gripperApertureM, setGripperApertureM] = useState<number>(
    () => chain.gripper?.maxApertureM ?? 0.06,
  );
  const [basePose2D, setBasePose2D] = useState<Pose2D>({ x: 0, y: 0, theta: 0 });

  const initialPose = useMemo(() => solveFk(planningChain, joints), [planningChain, joints]);
  const [targetPos, setTargetPos] = useState<{ x: number; y: number; z: number }>(() => ({
    x: Number(initialPose.x.toFixed(3)),
    y: Number(initialPose.y.toFixed(3)),
    z: Number(initialPose.z.toFixed(3)),
  }));
  const [targetRpy, setTargetRpy] = useState<{ roll: number; pitch: number; yaw: number }>(() => ({
    roll: Number(initialPose.roll.toFixed(4)),
    pitch: Number(initialPose.pitch.toFixed(4)),
    yaw: Number(initialPose.yaw.toFixed(4)),
  }));
  const [lastIkMeta, setLastIkMeta] = useState<{
    readonly reachable: boolean;
    readonly selfCollision: boolean;
    readonly solveTimeMs: number;
    readonly orientationErrorDeg?: number;
    readonly reason: string | null;
  }>({
    reachable: true,
    selfCollision: false,
    solveTimeMs: 0.35,
    orientationErrorDeg: 0,
    reason: null,
  });

  // Program Sequence & Selection (persisted per machine in localStorage!)
  const [steps, setSteps] = useState<readonly MotionTaskStep[]>(() =>
    loadSavedWaypoints(
      poseStorageKey,
      chain,
      archetype,
      createInitialStep(chain, getDefaultJointPositions(chain)),
    ),
  );
  const [selection, setSelection] = useState<MotionSelection>(() => ({
    kind: "step",
    id: steps[0]?.id ?? "step-1",
  }));
  const [activeRoutineId, setActiveRoutineId] = useState<string | null>(null);
  const [activeObjectId] = useState<string>(
    () => scene.workpieces[0]?.id ?? "blue-cube",
  );
  // Named Saved Motion Sequences (persisted per machine in localStorage so users can save & return!)
  const [savedSequences, setSavedSequences] = useState<readonly SavedMotionSequenceRecord[]>(() =>
    loadSavedSequences(poseStorageKey, chain, archetype),
  );
  const [activeSequenceId, setActiveSequenceId] = useState<string | null>(null);
  const [sequenceName, setSequenceName] = useState<string>("Sequence 1");
  const [runName, setRunName] = useState<string>(() =>
    buildDefaultRunSlug(machineName || robotConfig?.robot.name || chain.id),
  );
  const [loopPlayback, setLoopPlayback] = useState<boolean>(false);
  const [safetyMarginMm, setSafetyMarginMm] = useState<number>(20);
  const [lastRecordedRun, setLastRecordedRun] = useState<LastRecordedOperateRun | null>(null);

  // Persist waypoints & named sequences automatically per machine
  useEffect(() => {
    persistSavedWaypoints(poseStorageKey, steps);
  }, [poseStorageKey, steps]);

  useEffect(() => {
    persistSavedSequences(poseStorageKey, savedSequences);
  }, [poseStorageKey, savedSequences]);

  // Reload machine-scoped waypoints, saved sequences & default run name only when machine changes
  const prevWaypointKeyRef = useRef<string>(`${poseStorageKey}|${jointNamesKey}`);
  useEffect(() => {
    const nextKey = `${poseStorageKey}|${jointNamesKey}`;
    if (prevWaypointKeyRef.current === nextKey) return;
    prevWaypointKeyRef.current = nextKey;
    const restored = loadSavedWaypoints(
      poseStorageKey,
      chain,
      archetype,
      createInitialStep(chain, getDefaultJointPositions(chain)),
    );
    const restoredSequences = loadSavedSequences(poseStorageKey, chain, archetype);
    setSteps(restored);
    setSavedSequences(restoredSequences);
    setActiveSequenceId(null);
    setSequenceName(`Sequence ${restoredSequences.length + 1}`);
    setSelection({ kind: "step", id: restored[0]?.id ?? "step-1" });
    setRunName(buildDefaultRunSlug(machineName || robotConfig?.robot.name || chain.id));
    setLastRecordedRun(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [poseStorageKey, jointNamesKey]);

  // Planner Parameters (in compact ⚙ Settings popover)
  const [profile, setProfile] = useState<MotionProfile>("s_curve");
  const [space, setSpace] = useState<PlanningSpace>("joint");
  const [maxSpeed, setMaxSpeed] = useState<number>(0.68);
  const [autoRrtAvoidance, setAutoRrtAvoidance] = useState<boolean>(true);
  const plannerSeed = 42;
  const [attachedPayloadCheck, setAttachedPayloadCheck] = useState<boolean>(true);
  const [planned, setPlanned] = useState<PlannedTrajectory | null>(null);
  const [report, setReport] = useState<MotionAnalysisReport | null>(null);
  const [planError, setPlanError] = useState<string | null>(null);

  // 50 Hz Trajectory Preview Scrubber
  const [scrubIndex, setScrubIndex] = useState<number>(0);
  const [playing, setPlaying] = useState<boolean>(false);
  const lastAppliedExternalCmdRevRef = useRef<number>(0);
  const lastAppliedExternalMachineRef = useRef<string | null>(null);
  const lastAppliedExternalRevRef = useRef<number>(-1);
  const jointsRef = useRef<Record<string, number>>(joints);
  jointsRef.current = joints;
  const gripperRef = useRef<number>(gripperApertureM);
  gripperRef.current = gripperApertureM;
  const basePoseRef = useRef<Pose2D>(basePose2D);
  basePoseRef.current = basePose2D;

  // Re-sync whenever Builder's robot.yaml / active machine changes — preserve user waypoints!
  const didInitYamlSyncRef = useRef<boolean>(false);
  useEffect(() => {
    if (!didInitYamlSyncRef.current) {
      didInitYamlSyncRef.current = true;
      return;
    }
    const nextGroups = robotGroups;
    const nextChain = nextGroups.length > 1 ? nextGroups[0]!.chain : activeYamlChain;
    if (nextGroups.length > 1) {
      const fresh: Record<string, Record<string, number>> = {};
      for (const grp of nextGroups) {
        fresh[grp.groupId] = getDefaultJointPositions(grp.chain);
      }
      setSavedGroupJoints(fresh);
      setActiveGroupId(nextGroups[0]!.groupId);
      resetChainPoseState(nextChain, fresh[nextGroups[0]!.groupId], { preserveSteps: true });
    } else {
      setSavedGroupJoints({});
      setActiveGroupId(null);
      resetChainPoseState(nextChain, undefined, { preserveSteps: true });
    }
    setLocalSafeStopped(false);
    lastAppliedExternalCmdRevRef.current = 0;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeYamlFingerprint, configRevision]);

  // Auto-sync Target Frame selection when new frames (e.g. gripper-1 mounted on arm-1) are authored
  useEffect(() => {
    const defaultId = getDefaultTargetFrameId(controllableFrames);
    setSelectedTargetFrameId((prev) => {
      if (controllableFrames.some((f) => f.id === prev) && prev !== controllableFrames[0]?.id) {
        return prev;
      }
      return defaultId;
    });
    const nextResolved = applyTargetFrameToChain(chain, robotConfig, defaultId);
    const fk = solveFk(nextResolved.chain, joints);
    setTargetPos({
      x: Number(fk.x.toFixed(3)),
      y: Number(fk.y.toFixed(3)),
      z: Number(fk.z.toFixed(3)),
    });
    setTargetRpy({
      roll: Number(fk.roll.toFixed(4)),
      pitch: Number(fk.pitch.toFixed(4)),
      yaw: Number(fk.yaw.toFixed(4)),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [controllableFramesKey]);

  // Live Python SDK Loopback Sync: runs AFTER chain reset so entering Operate preserves live SDK pose.
  useEffect(() => {
    if (!liveExternalState) return;
    const hostRestartedOrSwitched =
      (lastAppliedExternalMachineRef.current !== null &&
        liveExternalState.machine_id !== lastAppliedExternalMachineRef.current) ||
      liveExternalState.command_revision < lastAppliedExternalCmdRevRef.current;
    if (hostRestartedOrSwitched) {
      lastAppliedExternalCmdRevRef.current = 0;
      lastAppliedExternalRevRef.current = -1;
    }
    lastAppliedExternalMachineRef.current = liveExternalState.machine_id;

    // Always merge named poses when StudioHost revision advances (including sync_named_poses).
    const revChanged = liveExternalState.revision !== lastAppliedExternalRevRef.current;
    if (revChanged && liveExternalState.named_poses) {
      lastAppliedExternalRevRef.current = liveExternalState.revision;
      setSavedPoses((prev) => {
        const merged = mergeIncomingNamedPoses(
          prev,
          liveExternalState.named_poses,
          chain,
          archetype,
          liveExternalState.last_command,
          liveExternalState.last_source,
        );
        if (merged.changed) {
          persistSavedPoses(poseStorageKey, merged.poses);
        }
        return merged.poses;
      });
    }

    if (liveExternalState.command_revision <= lastAppliedExternalCmdRevRef.current) return;
    lastAppliedExternalCmdRevRef.current = liveExternalState.command_revision;
    setLocalSafeStopped(liveExternalState.safe_stopped);

    const isNoisyUiJog =
      liveExternalState.last_source === "studio" &&
      Boolean(
        liveExternalState.last_command &&
          (liveExternalState.last_command.startsWith("control.jog:") ||
            liveExternalState.last_command === "control.cartesian"),
      );

    if (liveExternalState.command_revision > 0 && liveExternalState.last_command && !isNoisyUiJog) {
      const nowMs = Date.now();
      const time = formatLogTimestampMs(nowMs);
      const cmdLabel = liveExternalState.last_command ?? "command";
      const { level, category } = classifyLiveCommand(cmdLabel, liveExternalState.safe_stopped);
      const jointsSnapshotDeg: Record<string, number> = {};
      for (const [jn, degVal] of Object.entries(liveExternalState.joint_positions_deg ?? {})) {
        if (Number.isFinite(degVal)) {
          jointsSnapshotDeg[jn] = Number(degVal.toFixed(1));
        }
      }
      const gripVals = Object.values(liveExternalState.gripper_apertures_m ?? {});
      const gripSummary =
        gripVals.length > 0 && Number.isFinite(gripVals[0])
          ? `grip ${Math.round(gripVals[0]! * 1000)} mm`
          : "";
      let poseSummary = "";
      if (liveExternalState.base_pose_2d) {
        const bp = liveExternalState.base_pose_2d;
        poseSummary = `base (${bp.x.toFixed(2)}, ${bp.y.toFixed(2)}) m`;
      } else {
        const incomingDiff = extractIncomingSdkJoints(chain, jointsRef.current, liveExternalState);
        const fkSnap = solveFk(planningChain, incomingDiff.targetJoints);
        poseSummary = `TCP (${fkSnap.x.toFixed(2)}, ${fkSnap.y.toFixed(2)}, ${fkSnap.z.toFixed(2)}) m`;
      }
      const summary = [poseSummary, gripSummary].filter(Boolean).join(" · ");

      setLiveEvents((prev) => {
        const head = prev[0];
        // Coalesce consecutive streamed frames sharing the same step/command label
        if (
          head &&
          head.command === cmdLabel &&
          head.source === liveExternalState.last_source &&
          head.safeStopped === liveExternalState.safe_stopped
        ) {
          return [
            {
              ...head,
              revision: liveExternalState.revision,
              commandRevision: liveExternalState.command_revision,
              timestampMs: nowMs,
              time,
              count: head.count + 1,
              summary,
              jointsSnapshotDeg,
            },
            ...prev.slice(1),
          ];
        }
        liveEventSeqRef.current += 1;
        const deltaMs = head ? Math.max(0, nowMs - head.timestampMs) : null;
        return [
          {
            id: `${liveExternalState.command_revision}-${nowMs}-${liveEventSeqRef.current}`,
            seq: liveEventSeqRef.current,
            revision: liveExternalState.revision,
            commandRevision: liveExternalState.command_revision,
            command: cmdLabel,
            source: liveExternalState.last_source,
            level,
            category,
            timestampMs: nowMs,
            time,
            deltaMs,
            count: 1,
            summary,
            jointsSnapshotDeg,
            safeStopped: liveExternalState.safe_stopped,
          },
          ...prev.slice(0, 199),
        ];
      });
    }

    // Avoid fighting Studio's own manual Control slider drags when StudioHost echoes them back.
    const isOwnControlEcho =
      liveExternalState.last_source === "studio" &&
      Boolean(liveExternalState.last_command?.startsWith("control."));

    // Apply target pose directly ONCE per incoming StudioHost command revision —
    // WebGLRobotStage performs zero-allocation 60 FPS GPU exponential smoothing with zero React churn!
    if (!isOwnControlEcho) {
      let nextBasePose = basePoseRef.current;
      let baseChanged = false;
      if (
        (archetype === "amr_diff" || archetype === "mobile_manipulator") &&
        liveExternalState.base_pose_2d
      ) {
        const bp = liveExternalState.base_pose_2d;
        if (Number.isFinite(bp.x) && Number.isFinite(bp.y) && Number.isFinite(bp.theta)) {
          if (
            Math.abs(bp.x - basePoseRef.current.x) > 1e-4 ||
            Math.abs(bp.y - basePoseRef.current.y) > 1e-4 ||
            Math.abs(bp.theta - basePoseRef.current.theta) > 1e-4
          ) {
            nextBasePose = { x: bp.x, y: bp.y, theta: bp.theta };
            baseChanged = true;
            setBasePose2D(nextBasePose);
          }
        }
      }

      const diff = extractIncomingSdkJoints(chain, jointsRef.current, liveExternalState);
      if (diff.changed || (baseChanged && archetype === "mobile_manipulator")) {
        if (diff.changed) {
          setPlaying(false);
          setPlanned(null);
          setJoints(diff.targetJoints);
        }
        const effectiveJoints = diff.changed ? diff.targetJoints : jointsRef.current;
        const fkWorld = baseLocalToWorldPose(
          solveFk(planningChain, effectiveJoints),
          nextBasePose,
          archetype === "mobile_manipulator",
        );
        setTargetPos({
          x: Number(fkWorld.x.toFixed(3)),
          y: Number(fkWorld.y.toFixed(3)),
          z: Number(fkWorld.z.toFixed(3)),
        });
        setTargetRpy({
          roll: Number(fkWorld.roll.toFixed(4)),
          pitch: Number(fkWorld.pitch.toFixed(4)),
          yaw: Number(fkWorld.yaw.toFixed(4)),
        });
      }

      const gripperValues = Object.values(liveExternalState.gripper_apertures_m);
      if (gripperValues.length > 0 && chain.gripper) {
        const targetAp = gripperValues[0]!;
        if (Number.isFinite(targetAp)) {
          const clampedAp = Math.max(
            chain.gripper.minApertureM,
            Math.min(chain.gripper.maxApertureM, targetAp),
          );
          if (Math.abs(clampedAp - gripperRef.current) > 1e-4) {
            setGripperApertureM(clampedAp);
          }
        }
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveExternalState, chain]);

  const liveWorldObjects = useMemo(
    () => liveExternalState?.world_objects ?? [],
    [liveExternalState],
  );

  useEffect(() => {
    if (!playing || !planned || planned.points.length <= 1) return;
    const totalPoints = planned.points.length;
    const id = window.setInterval(() => {
      setScrubIndex((prev) => {
        if (prev + 1 >= totalPoints) {
          if (loopPlayback) return 0;
          setPlaying(false);
          return totalPoints - 1;
        }
        return prev + 1;
      });
    }, 32);
    return () => window.clearInterval(id);
  }, [playing, planned, loopPlayback]);

  const activePoint =
    planned && planned.points.length > 0
      ? planned.points[Math.min(planned.points.length - 1, Math.max(0, scrubIndex))]!
      : null;

  const activeJoints: JointPositions = useMemo(() => {
    if (!planned || !activePoint) return joints;
    const out: Record<string, number> = {};
    for (let i = 0; i < planned.jointNames.length; i += 1) {
      out[planned.jointNames[i]!] = activePoint.positions[i] ?? 0;
    }
    return out;
  }, [joints, planned, activePoint]);

  const activeBasePose2D: Pose2D = activePoint?.basePose2D ?? basePose2D;
  const activeApertureM = activePoint?.gripperApertureM ?? gripperApertureM;
  const activeGraspedId = activePoint?.graspedObjectId ?? null;

  // Build simultaneous companion limbs for bimanual robots (HIYELX Laocoon B8)!
  const companionLimbs: readonly CompanionLimbStageInput[] = useMemo(() => {
    if (!isMultiLimb || !activeLimbGroup) return [];
    return robotGroups
      .filter((grp) => grp.groupId !== activeLimbGroup.groupId)
      .map((grp) => {
        const baseQ = savedGroupJoints[grp.groupId] ?? getDefaultJointPositions(grp.chain);
        const liveCompanionMap = activePoint?.companionJoints?.[grp.groupId];
        const liveCompanion: JointPositions = liveCompanionMap
          ? { ...baseQ, ...liveCompanionMap }
          : baseQ;
        return {
          groupId: grp.groupId,
          chain: grp.chain,
          joints: liveCompanion,
          gripperApertureM: grp.chain.gripper?.maxApertureM ?? 0.068,
        };
      });
  }, [isMultiLimb, activeLimbGroup, robotGroups, savedGroupJoints, activePoint]);

  const [hiddenFrameIds, setHiddenFrameIds] = useState<ReadonlySet<string>>(new Set());
  const [selectedFrameId, setSelectedFrameId] = useState<string | null>(null);

  const frameTree = useMemo(
    () =>
      resolveMachineFrameTree(
        robotConfig,
        chain,
        activeJoints,
        archetype === "mobile_manipulator" || archetype === "amr_diff" ? activeBasePose2D : null,
      ),
    [robotConfig, chain, activeJoints, archetype, activeBasePose2D],
  );

  const plannerObstacles = useMemo(
    () => [...toWorkspaceObstacles(scene), ...frameTree.plannerObstacles],
    [scene, frameTree.plannerObstacles],
  );
  const liveDiag = useMemo(() => analyzePose(planningChain, activeJoints), [planningChain, activeJoints]);
  const liveWorldTcpPose = useMemo(
    () =>
      baseLocalToWorldPose(liveDiag.pose, activeBasePose2D, archetype === "mobile_manipulator"),
    [liveDiag.pose, activeBasePose2D, archetype],
  );

  const crossBranchClearance = useMemo(() => {
    if (!isMultiLimb || !activeLimbGroup) return null;
    const limbs = robotGroups.map((grp) => ({
      groupId: grp.groupId,
      label: grp.label,
      chain: grp.chain,
      joints:
        grp.groupId === activeLimbGroup.groupId
          ? activeJoints
          : (companionLimbs.find((c) => c.groupId === grp.groupId)?.joints ??
            savedGroupJoints[grp.groupId] ??
            getDefaultJointPositions(grp.chain)),
    }));
    return computeCrossBranchClearance(limbs);
  }, [isMultiLimb, activeLimbGroup, robotGroups, activeJoints, companionLimbs, savedGroupJoints]);

  const liveObstacleClearanceMm = useMemo(
    () => computeObstacleClearanceMm(planningChain, activeJoints, plannerObstacles),
    [planningChain, activeJoints, plannerObstacles],
  );

  // Live dynamic workcell evaluation — preserves ALL placed objects in their respective target zones!
  const previewWorld = useMemo(() => {
    const placedPositions = activePoint?.placedObjectPositions;
    const placedIds = new Set<string>(placedPositions ? Object.keys(placedPositions) : []);
    return evaluateDynamicWorld(0, scene, {
      graspedPartId: activeGraspedId,
      eeWorld: [liveWorldTcpPose.x, liveWorldTcpPose.y, liveWorldTcpPose.z],
      placedPartIds: placedIds,
      ...(placedPositions ? { placedObjectPositions: placedPositions } : {}),
    });
  }, [scene, activeGraspedId, activePoint, liveWorldTcpPose]);

  const selectedStepId =
    selection.kind === "step" ? selection.id : (steps[0]?.id ?? "step-1");
  const selectedStep = steps.find((s) => s.id === selectedStepId) ?? steps[0] ?? null;
  const effectiveSafeStopped = Boolean(localSafeStopped || liveExternalState?.safe_stopped);

  function resetChainPoseState(
    nextChain: KinematicChainSpec,
    initialJointOverride?: Record<string, number>,
    options?: { readonly preserveSteps?: boolean },
  ) {
    const defaults = initialJointOverride
      ? { ...initialJointOverride }
      : getDefaultJointPositions(nextChain);
    const nextResolved = applyTargetFrameToChain(
      nextChain,
      robotConfig,
      getDefaultTargetFrameId(listControllableTargetFrames(robotConfig, nextChain)),
    );
    const fk = solveFk(nextResolved.chain, defaults);
    setJoints(defaults);
    setBasePose2D({ x: 0, y: 0, theta: 0 });
    setGripperApertureM(nextChain.gripper?.maxApertureM ?? 0.06);
    setTargetPos({
      x: Number(fk.x.toFixed(3)),
      y: Number(fk.y.toFixed(3)),
      z: Number(fk.z.toFixed(3)),
    });
    setTargetRpy({
      roll: Number(fk.roll.toFixed(4)),
      pitch: Number(fk.pitch.toFixed(4)),
      yaw: Number(fk.yaw.toFixed(4)),
    });
    if (!options?.preserveSteps) {
      const firstStep = createInitialStep(nextChain, defaults);
      setSteps([firstStep]);
      setSelection({ kind: "step", id: firstStep.id });
    }
    setActiveRoutineId(null);
    setPlanned(null);
    setReport(null);
    setPythonAudit(null);
    setPlanError(null);
    setScrubIndex(0);
    setPlaying(false);
    setLastIkMeta({
      reachable: true,
      selfCollision: false,
      solveTimeMs: 0.25,
      orientationErrorDeg: 0,
      reason: null,
    });
  }

  function handleSelectLimbGroup(nextGroup: KinematicGroupChain) {
    if (activeLimbGroup && activeLimbGroup.groupId === nextGroup.groupId) return;
    if (activeLimbGroup) {
      setSavedGroupJoints((prev) => ({
        ...prev,
        [activeLimbGroup.groupId]: { ...joints },
      }));
    }
    setActiveGroupId(nextGroup.groupId);
    const restored =
      savedGroupJoints[nextGroup.groupId] ?? getDefaultJointPositions(nextGroup.chain);
    resetChainPoseState(nextGroup.chain, restored);
  }

  function solvePoseTarget(
    nextPos: { x: number; y: number; z: number },
    nextRpy: { roll: number; pitch: number; yaw: number },
    enforceOrientation: boolean,
  ) {
    setPlaying(false);
    setPlanned(null);
    setReport(null);
    setPythonAudit(null);
    setTargetPos(nextPos);
    setTargetRpy(nextRpy);
    const localTarget = worldToBaseLocalTarget(
      nextPos,
      nextRpy,
      activeBasePose2D,
      archetype === "mobile_manipulator",
    );
    const result = solveIk(
      planningChain,
      enforceOrientation ? { ...localTarget.pos, ...localTarget.rpy } : localTarget.pos,
      joints,
      { avoidCollision: true },
    );
    setLastIkMeta({
      reachable: result.reachable,
      selfCollision: result.selfCollision,
      solveTimeMs: result.solveTimeMs,
      orientationErrorDeg: Number(((result.orientationErrorRad * 180) / Math.PI).toFixed(2)),
      reason: result.reason,
    });
    if (result.converged) {
      setJoints({ ...result.joints });
      setActivePoseSlot(null);
      pendingJointSyncRef.current = {
        jointsRad: { ...result.joints },
        label: "control.cartesian",
      };
      scheduleLiveControlSync();
      if (!enforceOrientation) {
        const achievedWorld = baseLocalToWorldPose(
          result.achievedPose,
          activeBasePose2D,
          archetype === "mobile_manipulator",
        );
        setTargetRpy({
          roll: Number(achievedWorld.roll.toFixed(4)),
          pitch: Number(achievedWorld.pitch.toFixed(4)),
          yaw: Number(achievedWorld.yaw.toFixed(4)),
        });
      }
    }
  }

  function handleSolveGizmo(nextTarget: { x: number; y: number; z: number }) {
    solvePoseTarget(nextTarget, targetRpy, orientationLocked);
  }

  function handleNudgeGizmo(axis: "x" | "y" | "z", delta: number) {
    handleSolveGizmo({
      ...targetPos,
      [axis]: Number((targetPos[axis] + delta).toFixed(3)),
    });
  }

  function handleSendHome() {
    cancelPendingLiveSync();
    setLocalSafeStopped(false);
    setActivePoseSlot(1);
    const zeroJoints = buildZeroJointPositions(chain);
    resetChainPoseState(chain, zeroJoints, { preserveSteps: true });
    flashActionFeedback("Moved to Zero (0°)");
    if (isOnline && apiClient) {
      const armComp = robotConfig?.components.find(
        (c) => c.model === "sim.arm" || c.model.startsWith("arm."),
      );
      void apiClient
        .sendMachineCommand({
          action: "zero",
          ...(armComp ? { component: armComp.id } : {}),
          source: "studio",
        })
        .catch(() => {});
      if (archetype === "amr_diff" || archetype === "mobile_manipulator") {
        void apiClient
          .sendMachineCommand({
            action: "set_base_pose",
            mode: "absolute",
            x: 0,
            y: 0,
            theta: 0,
            label: "zero",
            source: "studio",
          })
          .catch(() => {});
      }
    }
  }

  function handleResetScene() {
    cancelPendingLiveSync();
    setPlaying(false);
    setPlanned(null);
    setReport(null);
    setPlanError(null);
    setLocalSafeStopped(false);
    setActivePoseSlot(1);
    setTrailResetKey((k) => k + 1);
    const zeroJoints = buildZeroJointPositions(chain);
    resetChainPoseState(chain, zeroJoints, { preserveSteps: true });
    setBasePose2D({ x: 0, y: 0, theta: 0 });
    flashActionFeedback("Scene & trail reset · robot zeroed");
    if (isOnline && apiClient) {
      const client = apiClient;
      void (async () => {
        try {
          await client.sendMachineCommand({ action: "clear_world_objects", source: "studio" });
        } catch {
          // Continue zeroing even if world clear fails on older hosts.
        }
        try {
          await client.sendMachineCommand({ action: "zero", source: "studio" });
        } catch {
          // Ignore transient offline failures.
        }
        if (archetype === "amr_diff" || archetype === "mobile_manipulator") {
          try {
            await client.sendMachineCommand({
              action: "set_base_pose",
              mode: "absolute",
              x: 0,
              y: 0,
              theta: 0,
              label: "reset.scene",
              source: "studio",
            });
          } catch {
            // Ignore transient offline failures.
          }
        }
      })();
    }
  }

  function handleSafeStop() {
    cancelPendingLiveSync();
    setPlaying(false);
    setLocalSafeStopped(true);
    flashActionFeedback("Software Safe-Stop latched");
    if (isOnline && apiClient) {
      void apiClient
        .sendMachineCommand({ action: "safe_stop", reason: "Operate E-Stop", source: "studio" })
        .catch(() => {});
    }
  }

  function handleClearSafeStop() {
    setLocalSafeStopped(false);
    flashActionFeedback("Safe-Stop cleared · motion enabled");
    if (isOnline && apiClient) {
      void apiClient
        .sendMachineCommand({ action: "clear_safe_stop", source: "studio" })
        .catch(() => {});
    }
  }

  function handleGoToSavedPose(pose: SavedPoseRecord) {
    if (pose.builtin || pose.slot === 1) {
      handleSendHome();
      return;
    }
    cancelPendingLiveSync();
    setPlaying(false);
    setPlanned(null);
    setReport(null);
    setLocalSafeStopped(false);
    setActivePoseSlot(pose.slot);
    flashActionFeedback(`Moved to "${pose.name}"`);

    if (pose.basePose2D && (archetype === "amr_diff" || archetype === "mobile_manipulator")) {
      setBasePose2D({ ...pose.basePose2D });
      if (isOnline && apiClient) {
        void apiClient
          .sendMachineCommand({
            action: "set_base_pose",
            mode: "absolute",
            x: pose.basePose2D.x,
            y: pose.basePose2D.y,
            theta: pose.basePose2D.theta,
            label: `pose:${pose.name}`,
            source: "studio",
          })
          .catch(() => {});
      }
    }

    if (archetype !== "amr_diff") {
      const targetRad = savedPoseToJointRad(pose, chain);
      setJoints(targetRad);
      if (pose.gripperApertureM !== undefined) {
        setGripperApertureM(Math.max(0, Math.min(maxGripM, pose.gripperApertureM)));
      }
      const fk = solveFk(planningChain, targetRad);
      setTargetPos({
        x: Number(fk.x.toFixed(3)),
        y: Number(fk.y.toFixed(3)),
        z: Number(fk.z.toFixed(3)),
      });
      setTargetRpy({
        roll: Number(fk.roll.toFixed(4)),
        pitch: Number(fk.pitch.toFixed(4)),
        yaw: Number(fk.yaw.toFixed(4)),
      });
      if (isOnline && apiClient) {
        const armComp = robotConfig?.components.find(
          (c) => c.model === "sim.arm" || c.model.startsWith("arm."),
        );
        void apiClient
          .sendMachineCommand({
            action: "move_joints",
            ...(armComp ? { component: armComp.id } : {}),
            units: "deg",
            values: { ...pose.jointsDeg },
            label: `pose:${pose.name}`,
            source: "studio",
          })
          .catch(() => {});
      }
    }
  }

  function handleCreateSavedPose(input: {
    readonly name: string;
    readonly jointsDeg: Readonly<Record<string, number>>;
    readonly gripperApertureM?: number;
    readonly basePose2D?: Pose2D;
  }): { readonly ok: boolean; readonly error?: string; readonly pose?: SavedPoseRecord } {
    const customCount = savedPosesRef.current.filter((p) => !p.builtin && p.slot >= 2).length;
    const limit = getCustomPoseLimit(workspacePlanTier);
    if (limit !== null && customCount >= limit) {
      return {
        ok: false,
        error: `Free plan allows up to ${limit} custom poses. Upgrade to Pro for unlimited saved poses.`,
      };
    }

    const slot = nextCustomPoseSlot(savedPosesRef.current);
    const clampedJoints: Record<string, number> = {};
    for (const j of chain.joints) {
      const val = input.jointsDeg[j.name] ?? 0;
      clampedJoints[j.name] = clampPoseJointDeg(chain, j.name, Number.isFinite(val) ? val : 0);
    }
    const includeBase = archetype === "amr_diff" || archetype === "mobile_manipulator";
    const resolvedGrip =
      chain.gripper && input.gripperApertureM !== undefined && Number.isFinite(input.gripperApertureM)
        ? Number(Math.max(0, Math.min(maxGripM, input.gripperApertureM)).toFixed(4))
        : undefined;
    const newPose: SavedPoseRecord = {
      slot,
      name: input.name.trim().slice(0, 40) || `Pose ${customCount + 1}`,
      builtin: false,
      jointsDeg: clampedJoints,
      ...(resolvedGrip !== undefined ? { gripperApertureM: resolvedGrip } : {}),
      ...(includeBase ? { basePose2D: input.basePose2D ? { ...input.basePose2D } : { ...activeBasePose2D } } : {}),
      updatedBy: "studio",
    };

    const next = [...savedPosesRef.current, newPose].sort((a, b) => a.slot - b.slot);
    savedPosesRef.current = next;
    setSavedPoses(next);
    persistSavedPoses(poseStorageKey, next);
    onSavedPosesChanged?.();
    setActivePoseSlot(slot);

    if (isOnline && apiClient) {
      void apiClient
        .sendMachineCommand({
          action: "set_named_pose",
          slot: newPose.slot,
          name: newPose.name,
          joints_deg: clampedJoints,
          ...(newPose.basePose2D ? { base_pose_2d: { ...newPose.basePose2D } } : {}),
          source: "studio",
        })
        .catch(() => {});
    }
    return { ok: true, pose: newPose };
  }

  function handleUpdateSavedPose(
    slotNum: number,
    input: {
      readonly name: string;
      readonly jointsDeg: Readonly<Record<string, number>>;
      readonly gripperApertureM?: number;
      readonly basePose2D?: Pose2D;
    },
  ) {
    if (slotNum <= 1) return;
    const clampedJoints: Record<string, number> = {};
    for (const j of chain.joints) {
      const val = input.jointsDeg[j.name] ?? 0;
      clampedJoints[j.name] = clampPoseJointDeg(chain, j.name, Number.isFinite(val) ? val : 0);
    }
    const includeBase = archetype === "amr_diff" || archetype === "mobile_manipulator";
    const resolvedGrip =
      chain.gripper && input.gripperApertureM !== undefined && Number.isFinite(input.gripperApertureM)
        ? Number(Math.max(0, Math.min(maxGripM, input.gripperApertureM)).toFixed(4))
        : undefined;
    const updatedRecord: SavedPoseRecord = {
      slot: slotNum,
      name: input.name.trim().slice(0, 40) || `Pose ${slotNum - 1}`,
      builtin: false,
      jointsDeg: clampedJoints,
      ...(resolvedGrip !== undefined ? { gripperApertureM: resolvedGrip } : {}),
      ...(includeBase ? { basePose2D: input.basePose2D ? { ...input.basePose2D } : { ...activeBasePose2D } } : {}),
      updatedBy: "studio",
    };

    const next = savedPosesRef.current.map((p) => (p.slot === slotNum ? updatedRecord : p));
    savedPosesRef.current = next;
    setSavedPoses(next);
    persistSavedPoses(poseStorageKey, next);
    onSavedPosesChanged?.();
    setActivePoseSlot(slotNum);

    if (isOnline && apiClient) {
      void apiClient
        .sendMachineCommand({
          action: "set_named_pose",
          slot: slotNum,
          name: updatedRecord.name,
          joints_deg: clampedJoints,
          ...(updatedRecord.basePose2D ? { base_pose_2d: { ...updatedRecord.basePose2D } } : {}),
          source: "studio",
        })
        .catch(() => {});
    }
  }

  function handleDeleteSavedPose(slotNum: number) {
    if (slotNum <= 1) return;
    const next = savedPosesRef.current.filter((p) => p.slot !== slotNum);
    savedPosesRef.current = next;
    setSavedPoses(next);
    persistSavedPoses(poseStorageKey, next);
    onSavedPosesChanged?.();
    setActivePoseSlot((prev) => (prev === slotNum ? 1 : prev));

    if (isOnline && apiClient) {
      void apiClient
        .sendMachineCommand({
          action: "delete_named_pose",
          slot: slotNum,
          source: "studio",
        })
        .catch(() => {});
    }
  }

  function handleJogJoint(name: string, valueRad: number) {
    setPlaying(false);
    setPlanned(null);
    setReport(null);
    setActivePoseSlot(null);
    const next = { ...joints, [name]: valueRad };
    setJoints(next);
    pendingJointSyncRef.current = {
      jointsRad: next,
      label: `control.jog:${name}`,
    };
    scheduleLiveControlSync();
    const fk = baseLocalToWorldPose(
      solveFk(planningChain, next),
      activeBasePose2D,
      archetype === "mobile_manipulator",
    );
    setTargetPos({
      x: Number(fk.x.toFixed(3)),
      y: Number(fk.y.toFixed(3)),
      z: Number(fk.z.toFixed(3)),
    });
    setTargetRpy({
      roll: Number(fk.roll.toFixed(4)),
      pitch: Number(fk.pitch.toFixed(4)),
      yaw: Number(fk.yaw.toFixed(4)),
    });
    const diag = analyzePose(planningChain, next);
    setLastIkMeta({
      reachable: !diag.clearance.colliding,
      selfCollision: diag.clearance.colliding,
      solveTimeMs: 0.12,
      orientationErrorDeg: 0,
      reason: diag.clearance.colliding
        ? `Self-collision detected (${diag.clearance.minClearanceMm.toFixed(1)} mm)`
        : null,
    });
  }

  function handleJogBasePose(nextBase: Pose2D) {
    setPlaying(false);
    setPlanned(null);
    setReport(null);
    setActivePoseSlot(null);
    setBasePose2D(nextBase);
    if (archetype === "mobile_manipulator") {
      const fkWorld = baseLocalToWorldPose(solveFk(planningChain, joints), nextBase, true);
      setTargetPos({
        x: Number(fkWorld.x.toFixed(3)),
        y: Number(fkWorld.y.toFixed(3)),
        z: Number(fkWorld.z.toFixed(3)),
      });
      setTargetRpy({
        roll: Number(fkWorld.roll.toFixed(4)),
        pitch: Number(fkWorld.pitch.toFixed(4)),
        yaw: Number(fkWorld.yaw.toFixed(4)),
      });
    }
    if (isOnline && apiClient) {
      void apiClient
        .sendMachineCommand({
          action: "set_base_pose",
          mode: "absolute",
          x: nextBase.x,
          y: nextBase.y,
          theta: nextBase.theta,
          label: "control.base_jog",
          source: "studio",
        })
        .catch(() => {});
    }
  }

  function handleChangeGripperAperture(apertureM: number) {
    setGripperApertureM(apertureM);
    pendingGripperSyncRef.current = apertureM;
    scheduleLiveControlSync();
  }

  function handleAddPoseToSequence(pose: SavedPoseRecord) {
    const nextNum = steps.length + 1;
    const stepJoints = savedPoseToJointRad(pose, chain);
    const newStep: MotionTaskStep = {
      id: `step-${Date.now().toString(36)}-${nextNum}`,
      name: pose.name,
      joints: stepJoints,
      ...(pose.basePose2D ? { basePose2D: { ...pose.basePose2D } } : {}),
      action: "move",
      gripperApertureM:
        pose.gripperApertureM !== undefined ? pose.gripperApertureM : gripperApertureM,
      dwellS: 0,
      blendRadiusM: 0,
      speedScale: 0.85,
      space,
      targetObjectId: null,
    };
    const nextSteps = [...steps, newStep];
    setSteps(nextSteps);
    setSelection({ kind: "step", id: newStep.id });
    setPlanError(null);
    flashActionFeedback(`Added "${pose.name}" to Motion Sequence (#${nextSteps.length})`);
    if (planned && nextSteps.length >= 2) {
      runPlanForSteps(nextSteps, { autoPlay: false, recordRun: false });
    }
  }

  function handleToggleStepSpace(stepId: string) {
    const nextSteps = steps.map((s) =>
      s.id === stepId
        ? { ...s, space: (s.space === "cartesian" ? "joint" : "cartesian") as PlanningSpace }
        : s,
    );
    setSteps(nextSteps);
    if (planned && nextSteps.length >= 2) {
      runPlanForSteps(nextSteps, { autoPlay: false, recordRun: false });
    }
  }

  function handleSaveCurrentSequence(nameOverride?: string) {
    const cleanName = (nameOverride ?? sequenceName).trim() || `Sequence ${savedSequences.length + 1}`;
    const existing = activeSequenceId
      ? savedSequences.find((s) => s.id === activeSequenceId)
      : savedSequences.find((s) => s.name.toLowerCase() === cleanName.toLowerCase());
    const id = existing?.id ?? `seq-${Date.now().toString(36)}`;
    const record: SavedMotionSequenceRecord = {
      id,
      name: cleanName.slice(0, 48),
      steps: steps.map((s) => ({
        ...s,
        joints: { ...s.joints },
        ...(s.basePose2D ? { basePose2D: { ...s.basePose2D } } : {}),
      })),
      updatedAt: new Date().toISOString(),
    };
    const nextList = existing
      ? savedSequences.map((s) => (s.id === id ? record : s))
      : [record, ...savedSequences];
    setSavedSequences(nextList);
    setActiveSequenceId(id);
    setSequenceName(record.name);
    flashActionFeedback(`Saved sequence "${record.name}" (${steps.length} waypoints)`);
  }

  function handleLoadSavedSequence(seqId: string) {
    const found = savedSequences.find((s) => s.id === seqId);
    if (!found) return;
    setSteps(found.steps);
    setActiveSequenceId(found.id);
    setSequenceName(found.name);
    setActiveRoutineId(null);
    setSelection({ kind: "step", id: found.steps[0]?.id ?? "step-1" });
    setPlanError(null);
    flashActionFeedback(`Loaded sequence "${found.name}" (${found.steps.length} waypoints)`);
    if (found.steps.length >= 2) {
      runPlanForSteps(found.steps, { autoPlay: false, recordRun: false });
    } else {
      setPlanned(null);
      setReport(null);
    }
  }

  function handleNewSequence() {
    const startStep = createInitialStep(chain, activeJoints);
    setSteps([startStep]);
    setActiveSequenceId(null);
    setSequenceName(`Sequence ${savedSequences.length + 1}`);
    setActiveRoutineId(null);
    setSelection({ kind: "step", id: startStep.id });
    setPlanned(null);
    setReport(null);
    setPlanError(null);
    setPlaying(false);
    flashActionFeedback("Started new draft Motion Sequence (saved sequences preserved)");
  }

  function handleDeleteSavedSequence(seqId: string) {
    const target = savedSequences.find((s) => s.id === seqId);
    const nextList = savedSequences.filter((s) => s.id !== seqId);
    setSavedSequences(nextList);
    if (activeSequenceId === seqId) {
      setActiveSequenceId(null);
    }
    if (target) {
      flashActionFeedback(`Deleted sequence "${target.name}"`);
    }
  }

  function handleExportSequenceYaml() {
    if (typeof window === "undefined" || typeof document === "undefined") return;
    const label = sequenceName.trim() || "motion-sequence";
    const yaml = serializeSequenceToRouteYaml(label, steps, {
      profile,
      maxSpeed,
      targetFrame: activeTargetFrame.id,
    });
    const slug =
      label
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "") || "motion-sequence";
    const blob = new Blob([yaml], { type: "text/yaml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${slug}.yaml`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    flashActionFeedback(`Exported routes/${slug}.yaml`);
  }

  async function handleSaveSequenceToProjectRoute() {
    if (!onWriteProjectFile || !projectSync?.enabled) return;
    const label = sequenceName.trim() || "motion-sequence";
    const yaml = serializeSequenceToRouteYaml(label, steps, {
      profile,
      maxSpeed,
      targetFrame: activeTargetFrame.id,
    });
    const slug =
      label
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 40) || "motion-sequence";
    const relPath = `routes/${slug}.yaml`;
    const res = await onWriteProjectFile(relPath, yaml, true);
    if (res.ok) {
      flashActionFeedback(
        `Saved ${relPath} to ${projectSync.projectDirName ?? "project"}/`,
      );
    } else {
      flashActionFeedback(res.error ?? `Failed to write ${relPath}`);
    }
  }

  async function handleCreateStarterProjectScene() {
    if (!onWriteProjectFile || !projectSync?.enabled) return;
    const content = buildStarterProjectScenePython(activeMachineLabel, chain);
    const res = await onWriteProjectFile("scenes/demo_scene.py", content, false);
    if (res.ok) {
      flashActionFeedback(
        `Created scenes/demo_scene.py in ${projectSync.projectDirName ?? "project"}/`,
      );
    } else if (res.conflict) {
      flashActionFeedback("scenes/demo_scene.py already exists in your project folder.");
    } else {
      flashActionFeedback(res.error ?? "Failed to create scenes/demo_scene.py");
    }
  }

  function handleRecordWaypoint() {
    const nextNum = steps.length + 1;
    const newStep: MotionTaskStep = {
      id: `step-${Date.now().toString(36)}-${nextNum}`,
      name: `Waypoint ${nextNum}`,
      joints: { ...activeJoints },
      ...(archetype === "amr_diff" ? { basePose2D: { ...activeBasePose2D } } : {}),
      action: "move",
      gripperApertureM,
      dwellS: 0,
      blendRadiusM: 0,
      speedScale: 0.85,
      space,
      targetObjectId: null,
    };
    setSteps((prev) => [...prev, newStep]);
    setSelection({ kind: "step", id: newStep.id });
    setInspectorTab("control");
    setPlanError(null);
  }

  function handleDeleteStep(stepId: string) {
    if (steps.length <= 1) return;
    const nextSteps = steps.filter((s) => s.id !== stepId);
    setSteps(nextSteps);
    if (selection.kind === "step" && selection.id === stepId && nextSteps[0]) {
      setSelection({ kind: "step", id: nextSteps[0].id });
    }
    setPlanned(null);
    setReport(null);
  }

  function handleResetProgram() {
    const resetStep = createInitialStep(chain, joints);
    setSteps([resetStep]);
    setSelection({ kind: "step", id: resetStep.id });
    setActiveRoutineId(null);
    setPlanned(null);
    setReport(null);
    setPlanError(null);
    setPlaying(false);
  }

  function handleSelectStep(step: MotionTaskStep) {
    setPlaying(false);
    setPlanned(null);
    setReport(null);
    setSelection({ kind: "step", id: step.id });
    setInspectorTab("control");
    setJoints({ ...step.joints });
    if (step.basePose2D) setBasePose2D(step.basePose2D);
    setGripperApertureM(step.gripperApertureM);
    const fk = solveFk(chain, step.joints);
    setTargetPos({
      x: Number(fk.x.toFixed(3)),
      y: Number(fk.y.toFixed(3)),
      z: Number(fk.z.toFixed(3)),
    });
    setTargetRpy({
      roll: Number(fk.roll.toFixed(4)),
      pitch: Number(fk.pitch.toFixed(4)),
      yaw: Number(fk.yaw.toFixed(4)),
    });
  }

  function runPlanForSteps(
    sequence: readonly MotionTaskStep[],
    options?: {
      readonly autoPlay?: boolean;
      readonly recordRun?: boolean;
      readonly profile?: MotionProfile;
      readonly space?: PlanningSpace;
      readonly overrideStepSpace?: boolean;
      readonly maxSpeed?: number;
      readonly safetyMarginMm?: number;
      readonly autoRrtAvoidance?: boolean;
      readonly attachedPayloadCheck?: boolean;
      readonly runLabelOverride?: string;
    },
  ): {
    readonly trajectory: PlannedTrajectory;
    readonly report: MotionAnalysisReport;
  } | null {
    const effectiveProfile = options?.profile ?? profile;
    const effectiveSpace = options?.space ?? space;
    const effectiveMaxSpeed = options?.maxSpeed ?? maxSpeed;
    const effectiveSafetyMarginMm = options?.safetyMarginMm ?? safetyMarginMm;
    const effectiveAutoRrt = options?.autoRrtAvoidance ?? autoRrtAvoidance;
    const effectivePayloadCheck = options?.attachedPayloadCheck ?? attachedPayloadCheck;
    const shouldRecord = options?.recordRun === true;

    setPlaying(false);
    const targetWp = scene.workpieces.find((w) => w.id === activeObjectId) ?? scene.workpieces[0];
    const attachedPayloadRadiusM = Math.max(
      effectivePayloadCheck && targetWp ? targetWp.sizeM * 0.5 : 0,
      activeTargetFrame.attachedGeometryRadiusM,
    );
    const outcome = planTaskSequence(planningChain, sequence, {
      profile: effectiveProfile,
      defaultSpace: effectiveSpace,
      ...(options?.overrideStepSpace ? { overrideStepSpace: true } : {}),
      maxSpeed: effectiveMaxSpeed,
      maxJerkScale: 0.85,
      dtS: 0.02,
      avoidCollision: archetype !== "amr_diff",
      obstacles: archetype === "amr_diff" ? [] : plannerObstacles,
      minObstacleClearanceMm: effectiveSafetyMarginMm,
      autoRrtAvoidance: archetype !== "amr_diff" && effectiveAutoRrt,
      seed: plannerSeed,
      enableChompSmoothing: archetype !== "amr_diff",
      attachedPayload:
        archetype !== "amr_diff" && attachedPayloadRadiusM > 0
          ? {
              name:
                effectivePayloadCheck && targetWp
                  ? targetWp.name
                  : `${activeTargetFrame.id} (Frame Geometry)`,
              radiusM: attachedPayloadRadiusM,
              offsetZM:
                effectivePayloadCheck && targetWp ? -targetWp.sizeM * 0.55 : 0,
            }
          : null,
    });
    if (!outcome.ok) {
      setPlanned(null);
      setReport(null);
      setPlanError(outcome.reason);
      return null;
    }
    setPlanError(null);
    setPlanned(outcome.trajectory);
    setReport(outcome.report);
    setScrubIndex(0);
    if (options?.autoPlay) {
      setPlaying(true);
    }

    // Record real 3D frames into Observe -> Replay ONLY when explicitly requested by the operator
    if (shouldRecord && onRecordLocalRun && outcome.trajectory.points.length >= 2) {
      const pts = outcome.trajectory.points;
      const sampleCount = Math.min(pts.length, 32);
      const startMs = Date.now();
      const totalMs = Math.round(outcome.trajectory.durationS * 1000);
      const runUuid =
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : `11111111-2222-4333-8444-${String(startMs).slice(-12).padStart(12, "0")}`;
      const resolvedMachineId = machineId || robotConfig?.robot.id || chain.id;
      const runLabel =
        options?.runLabelOverride?.trim() ||
        runName.trim() ||
        (activeRoutineId
          ? activeRoutineId
          : sequence.length >= 2
            ? `${sequence[0]!.name} → ${sequence[sequence.length - 1]!.name}`
            : "operate-sequence");
      const recordedFrames: ReplayTimelineFrame[] = [];
      for (let i = 0; i < sampleCount; i += 1) {
        const ptIdx =
          sampleCount === 1 ? 0 : Math.round((i / (sampleCount - 1)) * (pts.length - 1));
        const pt = pts[ptIdx]!;
        const jointsRad: Record<string, number> = {};
        outcome.trajectory.jointNames.forEach((jn, jIdx) => {
          jointsRad[jn] = Number((pt.positions[jIdx] ?? 0).toFixed(5));
        });
        const offsetMs = Math.round(pt.timeS * 1000);
        const stepIdx = Math.min(
          sequence.length - 1,
          Math.floor((ptIdx / Math.max(1, pts.length - 1)) * sequence.length),
        );
        const stepMeta = sequence[stepIdx];
        recordedFrames.push({
          sequence: i,
          offset_ms: offsetMs,
          recorded_at: new Date(startMs + offsetMs).toISOString(),
          resource_identity: resolvedMachineId,
          event_type:
            i === 0
              ? "motion_start"
              : i === sampleCount - 1
                ? "motion_finish"
                : `step.${stepMeta?.action ?? "move"}`,
          outcome: "succeeded",
          severity: "info",
          summary:
            i === 0
              ? `Started ${runLabel} (${outcome.trajectory.durationS.toFixed(2)}s)`
              : i === sampleCount - 1
                ? `Completed ${runLabel} cleanly`
                : `Executing ${stepMeta?.name ?? `frame #${i}`}`,
          lifecycle_state: "running",
          health_status: "healthy",
          fault_code: null,
          active_resources: (robotConfig?.components ?? []).slice(0, 8).map((c) => ({
            identity: c.id,
            lifecycle_state: "running",
            health_status: "healthy",
            last_event_type: "motion_frame",
            last_outcome: "succeeded",
          })),
          joint_positions_rad: jointsRad,
          ...(pt.gripperApertureM !== undefined
            ? { gripper_aperture_m: Number(pt.gripperApertureM.toFixed(5)) }
            : {}),
          ...(pt.basePose2D ? { base_pose_2d: { ...pt.basePose2D } } : {}),
        });
      }
      onRecordLocalRun({
        schema_version: "1",
        total_duration_ms: totalMs,
        fault_count: 0,
        run: {
          run_id: runUuid,
          session_id: runLabel,
          machine_id: resolvedMachineId,
          started_at: new Date(startMs).toISOString(),
          ended_at: new Date(startMs + totalMs).toISOString(),
          result: "completed",
          stop_reason: "trajectory_completed",
          platform: "studio",
          package_version: "2.0.0",
          event_count: recordedFrames.length,
          duration_ms: totalMs,
        },
        frames: recordedFrames,
      });
      setLastRecordedRun({
        runId: runUuid,
        label: runLabel,
        durationS: outcome.trajectory.durationS,
        frameCount: recordedFrames.length,
      });
      if (!options?.runLabelOverride) {
        setRunName((prev) =>
          incrementRunSlug(prev, machineName || robotConfig?.robot.name || chain.id),
        );
      }
    }

    // Optional async verification with local StudioHost
    if (apiClient && sequence.length >= 2 && archetype !== "amr_diff") {
      void apiClient
        .planMotionInHost({
          ...(robotYaml.trim() ? { robot_yaml: robotYaml } : { template: chain.id }),
          target_frame: activeTargetFrame.id,
          profile: options?.profile ?? profile,
          max_speed: maxSpeed,
          seed: plannerSeed,
          steps: sequence.map((s) => ({
            name: s.name,
            action: s.action,
            space: s.space,
            joints: s.joints,
            speed_scale: s.speedScale,
            dwell_s: s.dwellS,
          })),
          obstacles: plannerObstacles.map((o) => ({
            name: o.name,
            position_xyz: o.position,
            radius_m: o.radiusM,
          })),
        })
        .then((res) => {
          if (res.ok && res.plan_id && res.signature_sha256) {
            setPythonAudit({
              planId: res.plan_id,
              signatureSha256: res.signature_sha256,
              passed: res.pre_flight_passed ?? true,
              durationS: res.duration_s ?? outcome.trajectory.durationS,
              frameCount: res.frame_count ?? outcome.report.frameCount,
            });
          }
        })
        .catch(() => {
          // Offline mode continues cleanly
        });
    } else {
      setPythonAudit(null);
    }

    return { trajectory: outcome.trajectory, report: outcome.report };
  }

  function buildRoutineWorkpieces(targetScene: SharedSimulationScene) {
    const evalNow = evaluateDynamicWorld(0, targetScene);
    return evalNow.workpieces.map((wp) => ({
      id: wp.spec.id,
      name: wp.spec.name,
      shape: wp.spec.shape,
      position: wp.worldPos,
      sizeM: wp.spec.sizeM,
      ...(wp.spec.sizeXyz ? { sizeXyz: wp.spec.sizeXyz } : {}),
      color: wp.spec.color,
      ...(wp.spec.colorName ? { colorName: wp.spec.colorName } : {}),
    }));
  }

  function handleRunSmartRoutine(routineId: string) {
    const generated = generateSmartRoutine(routineId, {
      chain,
      robotGroups,
      activeGroupId,
      workpieces: buildRoutineWorkpieces(scene),
      zones: sceneZones,
      obstacles: plannerObstacles,
      dropZone: scene.dropZone,
      preferredObjectId: activeObjectId,
    });
    setActiveRoutineId(routineId);
    setSteps(generated.steps);
    setSelection({ kind: "step", id: generated.steps[1]?.id ?? generated.steps[0]!.id });
    if (!generated.ok) {
      setPlanError(generated.warnings[0] ?? generated.summary);
      return;
    }
    runPlanForSteps(generated.steps, { autoPlay: true, runLabelOverride: routineId });
  }

  function handleCompilePraxis(promptOverride?: string, sceneOverride?: SharedSimulationScene) {
    const activeScene = sceneOverride ?? scene;
    const effectivePrompt = (promptOverride ?? praxisPrompt).trim();
    const res = planWithHiyelxCortex({
      prompt: effectivePrompt,
      chain,
      robotGroups,
      activeGroupId,
      workpieces: buildRoutineWorkpieces(activeScene),
      zones: getSceneZones(activeScene),
      obstacles: [...toWorkspaceObstacles(activeScene), ...frameTree.plannerObstacles],
      dropZone: activeScene.dropZone,
    });
    setPraxisResult(res);
    if (res.steps.length > 0) {
      setSteps(res.steps);
      setSelection({ kind: "step", id: res.steps[res.steps.length - 1]!.id });
      if (res.ok) {
        runPlanForSteps(res.steps, {
          autoPlay: true,
          runLabelOverride: buildDefaultRunSlug(effectivePrompt || "praxis-plan"),
        });
      }
    } else if (!res.ok) {
      setPlanError(res.warnings[0] ?? res.summary);
    }
  }

  function handleAddMissingPraxisEntity(entity: CortexMissingEntitySuggestion) {
    const nextScene = syncPrimaryDropZone(
      entity.kind === "workpiece"
        ? {
            ...scene,
            workpieces: [
              ...scene.workpieces,
              {
                id: `${entity.colorName}-${entity.shape}-${Date.now().toString(36).slice(-4)}`,
                name: entity.label,
                shape:
                  entity.shape === "cylinder" || entity.shape === "sphere" || entity.shape === "box"
                    ? entity.shape
                    : "cube",
                position: [
                  Number((0.24 + scene.workpieces.length * 0.04).toFixed(2)),
                  Number((-0.08 + scene.workpieces.length * 0.05).toFixed(2)),
                  0.04,
                ] as const,
                velocity: [0, 0, 0] as const,
                acceleration: [0, 0, 0] as const,
                sizeM: 0.05,
                massKg: 0.25,
                color: entity.colorHex,
                colorName: entity.colorName,
                conveyorId: null,
                beltOffsetM: 0,
              },
            ],
          }
        : {
            ...scene,
            zones: [
              ...getSceneZones(scene),
              {
                id: `zone-${entity.colorName}-${Date.now().toString(36).slice(-4)}`,
                name: entity.label,
                kind: entity.zoneKind ?? "place",
                shape: entity.shape === "circle" ? "circle" : "rect",
                position: [
                  Number((-0.24 - getSceneZones(scene).length * 0.03).toFixed(2)),
                  Number((0.16 + getSceneZones(scene).length * 0.04).toFixed(2)),
                  0.005,
                ] as const,
                sizeXyz: [0.18, 0.18, 0.008] as const,
                yawDeg: 0,
                color: entity.colorHex,
                colorName: entity.colorName,
              },
            ],
          },
    );
    if (onChangeSharedScene) onChangeSharedScene(nextScene);
    else setFallbackScene(nextScene);
    if (praxisPrompt.trim()) {
      handleCompilePraxis(praxisPrompt, nextScene);
    }
  }

  function handlePlanAmrGoal2D(goal: Pose2D) {
    const generated = buildAmrNavigationSteps(
      chain,
      [{ name: `Goal (${goal.x.toFixed(1)}, ${goal.y.toFixed(1)})`, xy: [goal.x, goal.y] }],
      plannerObstacles,
      activeBasePose2D,
    );
    setSteps(generated);
    setSelection({ kind: "step", id: generated[generated.length - 1]!.id });
    setBasePose2D({ ...goal });
    if (isOnline && apiClient) {
      void apiClient
        .sendMachineCommand({
          action: "set_base_pose",
          mode: "absolute",
          x: goal.x,
          y: goal.y,
          theta: goal.theta,
          label: "control.amr_goal",
          source: "studio",
        })
        .catch(() => {});
    }
    runPlanForSteps(generated, { autoPlay: true });
  }

  // Operate keyboard shortcuts (disabled when typing inside inputs/selects/textareas)
  const keyboardActionsRef = useRef({
    safeStopped: false,
    onToggleSafeStop: () => {},
    onGoZero: () => {},
    onGoCustomIndex: (_idx: number) => {},
    onResetCamera: () => {},
    onToggleTrail: () => {},
  });
  keyboardActionsRef.current = {
    safeStopped: effectiveSafeStopped,
    onToggleSafeStop: () => {
      if (effectiveSafeStopped) handleClearSafeStop();
      else handleSafeStop();
    },
    onGoZero: () => {
      const zero = savedPosesRef.current.find((p) => p.builtin || p.slot === 1);
      if (zero) handleGoToSavedPose(zero);
      else handleSendHome();
    },
    onGoCustomIndex: (idx: number) => {
      const custom = savedPosesRef.current.filter((p) => !p.builtin && p.slot >= 2);
      const target = custom[idx];
      if (target) handleGoToSavedPose(target);
    },
    onResetCamera: () => {
      setCameraPreset("iso");
      setCameraResetTick((t) => t + 1);
    },
    onToggleTrail: () => setShowTrail((v) => !v),
  };

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (event.code === "Space" || event.key === " ") {
        event.preventDefault();
        keyboardActionsRef.current.onToggleSafeStop();
      } else if (event.key === "0") {
        keyboardActionsRef.current.onGoZero();
      } else if (event.key === "1" || event.key === "2" || event.key === "3") {
        keyboardActionsRef.current.onGoCustomIndex(Number(event.key) - 1);
      } else if (event.key === "r" || event.key === "R") {
        keyboardActionsRef.current.onResetCamera();
      } else if (event.key === "t" || event.key === "T") {
        keyboardActionsRef.current.onToggleTrail();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  function handleExportEpisodeJson() {
    if (!planned || !report) return;
    if (typeof window === "undefined" || typeof URL.createObjectURL !== "function") return;
    const payload = buildPolicyEpisodeExport(chain, planned, report, {
      robotId: robotConfig?.robot.id ?? chain.id,
      taskInstruction: `${chain.label} motion task`,
      controller: DEFAULT_CONTROL_TUNING.architecture,
    });
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${(robotConfig?.robot.id ?? chain.id).replace(/[^a-z0-9_-]/gi, "_")}_episode_50hz.json`;
    link.click();
    URL.revokeObjectURL(url);
  }

  const generatedPython = useMemo(() => {
    const armComp = robotConfig?.components.find(
      (c) => c.model === "sim.arm" || c.model.startsWith("arm."),
    );
    const gripComp = robotConfig?.components.find(
      (c) => c.model === "sim.gripper" || c.model.includes("gripper"),
    );
    const baseComp = robotConfig?.components.find(
      (c) =>
        c.model === "sim.mobile_base" ||
        c.model === "sim.wheel_motor" ||
        c.id.includes("base"),
    );
    return generateHiyelxProgramCode({
      machineName: robotConfig?.robot.name || machineName || chain.label,
      chain: planningChain,
      steps,
      archetype,
      targetFrameId: activeTargetFrame.id,
      ...(armComp ? { armId: armComp.id } : {}),
      ...(gripComp ? { gripperId: gripComp.id } : {}),
      ...(baseComp ? { baseId: baseComp.id } : {}),
      space,
      maxSpeed,
      programName: runName || `${machineName || chain.id}-sequence`,
      savedPoseNames: savedPoses.map((p) => p.name),
      workpieces: scene.workpieces.map((wp) => ({
        id: wp.id,
        position: wp.position,
        sizeM: wp.sizeM,
        ...(wp.sizeXyz ? { sizeXyz: wp.sizeXyz } : {}),
        color: wp.color,
        label: wp.name,
        shape: wp.shape,
      })),
    });
  }, [
    activeTargetFrame.id,
    archetype,
    chain.id,
    chain.label,
    machineName,
    maxSpeed,
    planningChain,
    robotConfig,
    runName,
    savedPoses,
    scene.workpieces,
    space,
    steps,
  ]);

  const hiddenSceneKeySet = useMemo(() => new Set(hiddenSceneKeys), [hiddenSceneKeys]);

  // Deduplicate static Working Environment workpieces when Python SDK takes live ownership of the same ID
  const visibleSceneWorkpieces = useMemo(() => {
    const liveIds = new Set(liveWorldObjects.map((obj) => obj.id));
    return previewWorld.workpieces.filter(
      (wp) => !liveIds.has(wp.spec.id) && !hiddenSceneKeySet.has(`workpiece:${wp.spec.id}`),
    );
  }, [hiddenSceneKeySet, liveWorldObjects, previewWorld.workpieces]);

  const visibleSceneConveyors = useMemo(
    () => previewWorld.conveyors.filter((c) => !hiddenSceneKeySet.has(`conveyor:${c.spec.id}`)),
    [hiddenSceneKeySet, previewWorld.conveyors],
  );
  const visibleSceneObstacles = useMemo(
    () => scene.obstacles.filter((o) => !hiddenSceneKeySet.has(`obstacle:${o.id}`)),
    [hiddenSceneKeySet, scene.obstacles],
  );
  const visibleSceneZones = useMemo(
    () => sceneZones.filter((z) => !hiddenSceneKeySet.has(`zone:${z.id}`)),
    [hiddenSceneKeySet, sceneZones],
  );

  const collisionPoint: readonly [number, number, number] | null = useMemo(() => {
    if (archetype === "amr_diff") return null;
    if (liveDiag.clearance.colliding || liveObstacleClearanceMm < safetyMarginMm) {
      return [liveDiag.pose.x, liveDiag.pose.y, liveDiag.pose.z] as const;
    }
    return null;
  }, [archetype, liveDiag.clearance.colliding, liveDiag.pose, liveObstacleClearanceMm, safetyMarginMm]);

  const maxGripM = chain.gripper?.maxApertureM ?? 0.08;
  const activeMachineLabel = robotConfig?.robot.name ?? chain.label;

  return (
    <section
      aria-label="Kinematics and Motion Laboratory"
      className="flex min-h-0 flex-1 overflow-hidden bg-[#f4f5f6] text-xs text-[#111317]"
    >
      {/* FULL-BLEED 3D OPERATE STAGE (LIGHT DEFAULT + 1-CLICK DARK TOGGLE) */}
      <div
        className={`relative flex min-h-0 min-w-0 flex-1 flex-col ${
          stageTheme === "light" ? "bg-[#f4f6f9]" : "bg-[#0b0f17]"
        }`}
      >
        {/* Single Stacked Top Floating Bar + World Frame Overlay (Zero Overlap Guarantee) */}
        <div className="pointer-events-none absolute inset-x-3 top-3 z-10 flex flex-col gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="pointer-events-auto flex flex-wrap items-center gap-1.5 rounded-xl border border-[#d6dae0] bg-white/95 px-2.5 py-1.5 shadow-xs backdrop-blur-md">
            <div aria-label="Active robot machine" className="flex items-center gap-1.5">
              <span className="max-w-[180px] truncate text-xs font-semibold text-[#111317]">
                {activeMachineLabel}
              </span>
              <span className="rounded-md border border-[#e2e5e9] bg-[#fafafa] px-1.5 py-0.5 font-mono text-[9.5px] font-medium text-slate-600">
                {archetype === "amr_diff"
                  ? "AMR 2D"
                  : archetype === "mobile_manipulator"
                    ? "AMR + 6-DOF"
                    : archetype === "bimanual"
                      ? "2×4-DOF"
                      : archetype === "gimbal"
                        ? "2-Axis"
                        : `${chain.joints.length}-DOF`}
              </span>
            </div>

            <div className="h-3.5 w-px bg-[#e2e5e9]" />

            <button
              type="button"
              aria-label="Operate host connection status"
              onClick={() => {
                if (!isOnline && onOpenConnect) onOpenConnect();
                else {
                  setInspectorOpen(true);
                  setInspectorTab("live");
                }
              }}
              className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[9.5px] font-semibold transition-colors duration-150 ${
                isOnline
                  ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                  : "border-[#e2e5e9] bg-[#fafafa] text-slate-500 hover:border-[#111317] hover:text-[#111317]"
              }`}
            >
              {isOnline ? (
                <Wifi className="h-3 w-3 text-emerald-600" aria-hidden="true" />
              ) : (
                <WifiOff className="h-3 w-3 text-slate-400" aria-hidden="true" />
              )}
              {isOnline
                ? `LIVE${hostHealth?.latencyMs != null ? ` · ${hostHealth.latencyMs} ms` : ""}`
                : "OFFLINE"}
            </button>

            {isMultiLimb && (
              <div
                role="group"
                aria-label="Kinematic group selector"
                className="flex items-center gap-0.5 rounded-lg border border-[#e2e5e9] bg-[#f4f5f6] p-0.5"
              >
                {robotGroups.map((grp) => {
                  const selected = activeLimbGroup?.groupId === grp.groupId;
                  return (
                    <button
                      key={grp.groupId}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => handleSelectLimbGroup(grp)}
                      className={`rounded-md px-2 py-0.5 text-[10.5px] font-medium transition-colors duration-150 ${
                        selected
                          ? "bg-white font-semibold text-[#111317] shadow-2xs"
                          : "text-slate-600 hover:text-[#111317]"
                      }`}
                    >
                      {grp.label}
                    </button>
                  );
                })}
              </div>
            )}

            {crossBranchClearance && (
              <span
                role={crossBranchClearance.colliding ? "alert" : "status"}
                aria-label="Cross-arm clearance"
                className={`rounded-md border px-2 py-0.5 font-mono text-[9.5px] font-semibold ${
                  crossBranchClearance.colliding
                    ? "border-rose-200 bg-rose-50 text-rose-700"
                    : "border-emerald-200 bg-emerald-50 text-emerald-700"
                }`}
              >
                {crossBranchClearance.colliding
                  ? `Collision (${crossBranchClearance.minClearanceMm.toFixed(0)} mm)`
                  : `Arms Clear · ${crossBranchClearance.minClearanceMm.toFixed(0)} mm`}
              </span>
            )}

            {archetype !== "amr_diff" && controllableFrames.length > 0 && (
              <label className="inline-flex items-center gap-1 rounded-md border border-[#e2e5e9] bg-[#fafafa] px-2 py-0.5 font-mono text-[10px] text-slate-600">
                <span>Frame:</span>
                <select
                  aria-label="Target motion frame"
                  value={activeTargetFrame.id}
                  onChange={(event) => {
                    const nextId = event.target.value;
                    setSelectedTargetFrameId(nextId);
                    const nextRes = applyTargetFrameToChain(chain, robotConfig, nextId);
                    const fk = solveFk(nextRes.chain, activeJoints);
                    setTargetPos({
                      x: Number(fk.x.toFixed(3)),
                      y: Number(fk.y.toFixed(3)),
                      z: Number(fk.z.toFixed(3)),
                    });
                    setTargetRpy({
                      roll: Number(fk.roll.toFixed(4)),
                      pitch: Number(fk.pitch.toFixed(4)),
                      yaw: Number(fk.yaw.toFixed(4)),
                    });
                    setPlanned(null);
                    setReport(null);
                  }}
                  className="bg-transparent font-semibold text-[#111317] outline-none"
                >
                  {controllableFrames.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>

          {/* Right Viewport Controls (Unified StageViewportToolbar) */}
          <StageViewportToolbar
            cameraPreset={cameraPreset}
            onSelectCameraPreset={(camId) => {
              setCameraPreset(camId);
              setCameraResetTick((t) => t + 1);
            }}
            stageTheme={stageTheme}
            onToggleStageTheme={toggleStageTheme}
            themeAriaLabel="Toggle 3D stage theme"
            ariaLabel="Operate 3D viewport camera and theme controls"
            leading={
              <>
                <button
                  type="button"
                  aria-pressed={showFrames}
                  onClick={() => setShowFrames((v) => !v)}
                  className={`rounded-lg px-2 py-1 font-mono text-[10px] font-medium transition-colors duration-150 ${
                    showFrames ? "bg-[#111317] text-white" : "text-slate-600 hover:bg-[#f4f5f6]"
                  }`}
                >
                  TF
                </button>
                {archetype !== "amr_diff" && (
                  <>
                    <button
                      type="button"
                      aria-pressed={showDome}
                      onClick={() => setShowDome((v) => !v)}
                      className={`rounded-lg px-2 py-1 font-mono text-[10px] font-medium transition-colors duration-150 ${
                        showDome ? "bg-[#111317] text-white" : "text-slate-600 hover:bg-[#f4f5f6]"
                      }`}
                    >
                      Reach
                    </button>
                    <button
                      type="button"
                      aria-pressed={showGhost}
                      onClick={() => setShowGhost((v) => !v)}
                      className={`rounded-lg px-2 py-1 font-mono text-[10px] font-medium transition-colors duration-150 ${
                        showGhost ? "bg-[#2563eb] text-white" : "text-slate-600 hover:bg-[#f4f5f6]"
                      }`}
                    >
                      Ghost
                    </button>
                  </>
                )}
                <button
                  type="button"
                  aria-pressed={showTrail}
                  title="Toggle live 60 FPS motion path trail (Shortcut: T)"
                  onClick={() => setShowTrail((v) => !v)}
                  className={`rounded-lg px-2 py-1 font-mono text-[10px] font-medium transition-colors duration-150 ${
                    showTrail ? "bg-sky-600 text-white" : "text-slate-600 hover:bg-[#f4f5f6]"
                  }`}
                >
                  Trail
                </button>
              </>
            }
            trailing={
              <>
                <div className="relative">
                  <button
                    type="button"
                    aria-label="Operate keyboard shortcuts"
                    aria-expanded={shortcutsOpen}
                    title="Keyboard shortcuts (Space, 0, 1–3, T, R)"
                    onClick={() => setShortcutsOpen((v) => !v)}
                    className={`grid h-7 w-7 place-items-center rounded-lg transition-colors duration-150 ${
                      shortcutsOpen
                        ? "bg-[#111317] text-white"
                        : "text-slate-500 hover:bg-[#f4f5f6] hover:text-[#111317]"
                    }`}
                  >
                    <Keyboard className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  {shortcutsOpen && (
                    <div
                      aria-label="Keyboard shortcuts legend"
                      className="absolute top-full right-0 z-30 mt-1.5 w-56 space-y-1.5 rounded-xl border border-[#d6dae0] bg-white p-3 text-[10.5px] text-[#111317] shadow-xl"
                    >
                      <p className="font-mono text-[9.5px] font-semibold tracking-wider text-slate-400 uppercase">
                        Keyboard Shortcuts
                      </p>
                      {(
                        [
                          ["Space", "Safe Stop / Resume"],
                          ["0", "Move to Zero"],
                          ["1 – 3", "Move to Saved Pose"],
                          ["T", "Toggle Motion Trail"],
                          ["R", "Reset Camera (Iso)"],
                        ] as const
                      ).map(([key, desc]) => (
                        <div key={key} className="flex items-center justify-between gap-2">
                          <span className="text-slate-600">{desc}</span>
                          <kbd className="rounded border border-[#d6dae0] bg-[#fafafa] px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-[#111317]">
                            {key}
                          </kbd>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  aria-label={inspectorOpen ? "Collapse motion panel" : "Expand motion panel"}
                  onClick={() => setInspectorOpen((v) => !v)}
                  className="grid h-7 w-7 place-items-center rounded-lg text-slate-500 transition-colors duration-150 hover:bg-[#f4f5f6] hover:text-[#111317]"
                >
                  {inspectorOpen ? (
                    <PanelRightClose className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <PanelRightOpen className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </>
            }
          />
          </div>

          {/* Stacked Top-Left World Frame & Object Tree Overlay (always flows cleanly below toolbar) */}
          {(frameTree.worldTree.length > 0 || liveWorldObjects.length > 0) && (
            <div className="self-start">
              <WorldFrameTreeOverlay
                branches={frameTree.worldTree}
                worldObjects={liveWorldObjects}
                hiddenIds={hiddenFrameIds}
                selectedId={selectedFrameId}
                onToggleVisibility={(id) =>
                  setHiddenFrameIds((prev) => {
                    const next = new Set(prev);
                    if (next.has(id)) next.delete(id);
                    else next.add(id);
                    return next;
                  })
                }
                onSelectFrame={setSelectedFrameId}
                {...(onEditComponentFrame ? { onEditFrame: onEditComponentFrame } : {})}
              />
            </div>
          )}
        </div>

        {/* Full-Bleed Real WebGL Three.js 3D Robotics Stage */}
        <WebGLRobotStage
          ariaLabel="3D Robot Kinematic Preview"
          theme={stageTheme}
          chain={chain}
          maxReachM={archetype === "amr_diff" ? 1.15 : maxReachM}
          activeJoints={activeJoints}
          companionLimbs={companionLimbs}
          basePose2D={
            archetype === "amr_diff" || archetype === "mobile_manipulator" ? activeBasePose2D : null
          }
          ghostJoints={selectedStep?.joints ?? null}
          showGhost={showGhost}
          gripperApertureM={activeApertureM}
          cameraPreset={cameraPreset}
          cameraResetTick={cameraResetTick}
          safeStopped={effectiveSafeStopped}
          colliding={liveDiag.clearance.colliding || Boolean(crossBranchClearance?.colliding)}
          showDome={showDome}
          showTrail={showTrail}
          trailResetKey={trailResetKey}
          showFrames={showFrames}
          frameTree={frameTree}
          liveWorldObjects={liveWorldObjects}
          hiddenFrameIds={hiddenFrameIds}
          selectedFrameId={selectedFrameId}
          trajectoryColorMode={trajectoryColorMode}
          conveyors={visibleSceneConveyors}
          workpieces={visibleSceneWorkpieces}
          obstacles={visibleSceneObstacles}
          safetyMarginMm={safetyMarginMm}
          zones={visibleSceneZones}
          dropZone={scene.dropZone}
          planned={planned}
          steps={steps}
          selectedStepId={selectedStepId}
          targetPos={archetype === "amr_diff" ? null : targetPos}
          targetRpy={archetype === "amr_diff" ? null : targetRpy}
          targetReachable={lastIkMeta.reachable}
          selectedWorkpieceId={activeObjectId}
          collisionPoint={collisionPoint}
        />

        {/* Single Clean Bottom Execution & Playback Bar */}
        <div className="pointer-events-none absolute right-3.5 bottom-3.5 left-3.5 z-10 flex flex-col gap-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            {/* Single Standardized Teach-to-Code Pose HUD (never duplicated in right drawer) */}
            <div
              aria-label="Live pose and Teach-to-Code HUD"
              className="pointer-events-auto inline-flex items-center gap-1.5 rounded-lg border border-[#d6dae0] bg-white/95 px-2.5 py-1 font-mono text-[10px] text-slate-600 shadow-2xs backdrop-blur-md"
            >
              <span>
                {archetype === "amr_diff" ? (
                  <>
                    Pose ({activeBasePose2D.x.toFixed(2)}, {activeBasePose2D.y.toFixed(2)}) m · θ=
                    {Math.round((activeBasePose2D.theta * 180) / Math.PI)}°
                  </>
                ) : (
                  <>
                    TCP [{activeTargetFrame.id}] ({liveWorldTcpPose.x.toFixed(2)},{" "}
                    {liveWorldTcpPose.y.toFixed(2)}, {liveWorldTcpPose.z.toFixed(2)}) m · clear{" "}
                    {Math.min(liveDiag.clearance.minClearanceMm, liveObstacleClearanceMm).toFixed(0)}{" "}
                    mm
                  </>
                )}
              </span>
              <span className="h-3 w-px bg-[#e2e5e9]" aria-hidden="true" />
              <button
                type="button"
                aria-label={
                  archetype === "amr_diff" ? "Copy Pose2D snippet" : "Copy Pose3D snippet"
                }
                title="Copy live Cartesian Pose snippet for Python SDK"
                onClick={() => {
                  const snippet =
                    archetype === "amr_diff"
                      ? `Pose2D(x=${activeBasePose2D.x.toFixed(3)}, y=${activeBasePose2D.y.toFixed(3)}, heading_deg=${((activeBasePose2D.theta * 180) / Math.PI).toFixed(1)})`
                      : `Pose3D(x=${liveWorldTcpPose.x.toFixed(3)}, y=${liveWorldTcpPose.y.toFixed(3)}, z=${liveWorldTcpPose.z.toFixed(3)})`;
                  void navigator.clipboard?.writeText(snippet);
                  setCopiedHudKind("pose");
                }}
                className="inline-flex items-center gap-1 rounded border border-[#e2e5e9] bg-[#fafafa] px-1.5 py-0.5 text-[9.5px] font-semibold text-[#111317] transition hover:border-[#2563eb] hover:text-[#2563eb]"
              >
                {copiedHudKind === "pose" ? (
                  <Check className="h-2.5 w-2.5 text-emerald-600" aria-hidden="true" />
                ) : (
                  <Copy className="h-2.5 w-2.5" aria-hidden="true" />
                )}
                {copiedHudKind === "pose"
                  ? "Copied"
                  : archetype === "amr_diff"
                    ? "Pose2D"
                    : "Pose3D"}
              </button>
              {archetype !== "amr_diff" && chain.joints.length > 0 && (
                <button
                  type="button"
                  aria-label="Copy JointPose snippet"
                  title="Copy live JointPose.degrees(...) snippet for Python SDK"
                  onClick={() => {
                    const radToDeg = 180 / Math.PI;
                    const degs = chain.joints
                      .map((j) => ((activeJoints[j.name] ?? 0) * radToDeg).toFixed(1))
                      .join(", ");
                    void navigator.clipboard?.writeText(`JointPose.degrees(${degs})`);
                    setCopiedHudKind("joints");
                  }}
                  className="inline-flex items-center gap-1 rounded border border-[#e2e5e9] bg-[#fafafa] px-1.5 py-0.5 text-[9.5px] font-semibold text-[#111317] transition hover:border-[#2563eb] hover:text-[#2563eb]"
                >
                  {copiedHudKind === "joints" ? (
                    <Check className="h-2.5 w-2.5 text-emerald-600" aria-hidden="true" />
                  ) : (
                    <Copy className="h-2.5 w-2.5" aria-hidden="true" />
                  )}
                  {copiedHudKind === "joints" ? "Copied" : "JointPose"}
                </button>
              )}
            </div>

            {liveExternalState &&
              liveExternalState.last_source === "python_sdk" &&
              liveExternalState.command_revision > 0 && (
                <div
                  role="status"
                  aria-label="Live Python SDK status"
                  className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50/95 px-2.5 py-1 font-mono text-[10px] font-semibold text-emerald-700 shadow-2xs"
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
                  Python SDK Live
                  {liveExternalState.last_command ? ` · ${liveExternalState.last_command}` : ""}
                </div>
              )}

            {planError && (
              <div
                role="alert"
                className="pointer-events-auto rounded-lg border border-rose-200 bg-rose-50 px-3 py-1 text-[10.5px] font-medium text-rose-700"
              >
                {planError}
              </div>
            )}
          </div>

          <div className="pointer-events-auto relative flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#d6dae0] bg-white/95 px-3 py-2 shadow-sm backdrop-blur-md">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-label="Run 50 Hz motion sequence"
                onClick={() => runPlanForSteps(steps, { autoPlay: true, recordRun: false })}
                className={studioButtonClass("primary", "sm", "font-semibold")}
              >
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
                {planned ? "Re-Run Preview" : "Run Sequence"}
                <span className="rounded bg-white/15 px-1.5 py-0.2 font-mono text-[9.5px] font-semibold">
                  {steps.length}w
                </span>
              </button>

              <button
                type="button"
                aria-label="Planner settings and export"
                aria-expanded={settingsOpen}
                onClick={() => setSettingsOpen((v) => !v)}
                className={studioButtonClass(
                  settingsOpen ? "primary" : "secondary",
                  "sm",
                  "gap-1.5 px-2.5 font-medium",
                )}
                title="Live Motion Profile, Path Mode, Safety Clearance & Export"
              >
                <Settings2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden text-[11px] sm:inline">Motion Settings</span>
              </button>
            </div>

            {/* Live Reactive Motion, Safety & Export Settings Popover */}
            {settingsOpen && (
              <div
                aria-label="Planner Settings and Export Popover"
                className="absolute bottom-full left-0 z-30 mb-2 w-[364px] space-y-3 rounded-xl border border-[#d6dae0] bg-white p-3.5 shadow-xl"
              >
                <div className="flex items-center justify-between border-b border-[#eceef1] pb-2">
                  <span className="font-mono text-[10px] font-semibold tracking-wider text-slate-600 uppercase">
                    Motion &amp; Safety Settings (Live)
                  </span>
                  {pythonAudit ? (
                    <span className="rounded bg-emerald-50 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-emerald-700">
                      Host Verified
                    </span>
                  ) : (
                    <span className="font-mono text-[9px] text-slate-400">
                      50 Hz · {activeTargetFrame.id}
                    </span>
                  )}
                </div>

                {/* Live Simulation Impact Readout */}
                <div
                  aria-label="Motion settings live impact"
                  className={`rounded-lg border px-2.5 py-2 font-mono text-[9.5px] ${
                    planError
                      ? "border-rose-200 bg-rose-50 text-rose-800"
                      : planned && report
                        ? "border-blue-200/80 bg-blue-50/50 text-slate-700"
                        : "border-[#eceef1] bg-[#fafafa] text-slate-500"
                  }`}
                >
                  {planError ? (
                    <p className="font-semibold">{planError}</p>
                  ) : planned && report ? (
                    <div className="grid grid-cols-4 gap-1.5 text-center tabular-nums">
                      <div>
                        <span className="block text-[8px] text-slate-400 uppercase">Duration</span>
                        <strong className="text-[10.5px] text-[#111317]">
                          {planned.durationS.toFixed(2)}s
                        </strong>
                      </div>
                      <div>
                        <span className="block text-[8px] text-slate-400 uppercase">Peak Vel</span>
                        <strong className="text-[10.5px] text-[#111317]">
                          {planned.maxVelocityRadS.toFixed(2)} r/s
                        </strong>
                      </div>
                      <div>
                        <span className="block text-[8px] text-slate-400 uppercase">Clearance</span>
                        <strong
                          className={`text-[10.5px] ${
                            report.minClearanceMm < safetyMarginMm
                              ? "text-rose-700"
                              : "text-emerald-700"
                          }`}
                        >
                          {report.minClearanceMm.toFixed(0)} mm
                        </strong>
                      </div>
                      <div>
                        <span className="block text-[8px] text-slate-400 uppercase">Detour</span>
                        <strong className="text-[10.5px] text-[#111317]">
                          +{planned.plannerMeta?.detourWaypointsAdded ?? 0} pts
                        </strong>
                      </div>
                    </div>
                  ) : (
                    <p>
                      Record ≥2 waypoints — changing any setting re-plans and updates the 3D path
                      instantly.
                    </p>
                  )}
                </div>

                {/* 1. Trajectory Profile & Path Mode (Live Re-Plan) */}
                <div className="grid grid-cols-2 gap-2 font-mono text-[10px]">
                  <label className="flex flex-col gap-1 text-slate-600">
                    Velocity Profile
                    <select
                      aria-label="Motion velocity profile"
                      value={profile}
                      onChange={(e) => {
                        const nextProfile = e.target.value as MotionProfile;
                        setProfile(nextProfile);
                        if (steps.length >= 2) {
                          runPlanForSteps(steps, {
                            autoPlay: false,
                            recordRun: false,
                            profile: nextProfile,
                          });
                        }
                      }}
                      className="rounded-lg border border-[#d6dae0] bg-[#fafafa] px-2 py-1 text-[#111317]"
                    >
                      <option value="toppra">TOPP-RA (Time-Optimal)</option>
                      <option value="s_curve">S-Curve (Smooth)</option>
                      <option value="smooth">Min-Jerk (Gentle)</option>
                    </select>
                  </label>
                  <label className="flex flex-col gap-1 text-slate-600">
                    Path Mode (All Steps)
                    <select
                      aria-label="Default planning space"
                      value={space}
                      onChange={(e) => {
                        const nextSpace = e.target.value as PlanningSpace;
                        setSpace(nextSpace);
                        const updatedSteps = steps.map((s) => ({ ...s, space: nextSpace }));
                        setSteps(updatedSteps);
                        if (updatedSteps.length >= 2) {
                          runPlanForSteps(updatedSteps, {
                            autoPlay: false,
                            recordRun: false,
                            space: nextSpace,
                            overrideStepSpace: true,
                          });
                        }
                      }}
                      className="rounded-lg border border-[#d6dae0] bg-[#fafafa] px-2 py-1 text-[#111317]"
                    >
                      <option value="joint">Joint (MoveJ)</option>
                      <option value="cartesian">Linear (MoveL)</option>
                    </select>
                  </label>
                </div>

                {/* 2. Speed Override with Quick Presets (Live Re-Plan) */}
                <div className="space-y-1 font-mono text-[10px]">
                  <div className="flex items-center justify-between text-slate-600">
                    <span>Speed Override</span>
                    <div className="flex items-center gap-1">
                      {[0.25, 0.5, 1.0].map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => {
                            setMaxSpeed(preset);
                            if (steps.length >= 2) {
                              runPlanForSteps(steps, {
                                autoPlay: false,
                                recordRun: false,
                                maxSpeed: preset,
                              });
                            }
                          }}
                          className={`rounded px-1.5 py-0.2 text-[9px] font-semibold transition ${
                            Math.abs(maxSpeed - preset) < 0.03
                              ? "bg-[#111317] text-white"
                              : "bg-[#f4f5f6] text-slate-600 hover:bg-slate-200"
                          }`}
                        >
                          {Math.round(preset * 100)}%
                        </button>
                      ))}
                      <span className="ml-1 w-8 text-right font-semibold text-[#111317] tabular-nums">
                        {Math.round(maxSpeed * 100)}%
                      </span>
                    </div>
                  </div>
                  <input
                    aria-label="Global speed cap"
                    type="range"
                    min={0.2}
                    max={1.0}
                    step={0.05}
                    value={maxSpeed}
                    onChange={(e) => {
                      const nextSpeed = Number(e.target.value);
                      setMaxSpeed(nextSpeed);
                      if (steps.length >= 2) {
                        runPlanForSteps(steps, {
                          autoPlay: false,
                          recordRun: false,
                          maxSpeed: nextSpeed,
                        });
                      }
                    }}
                    className="w-full accent-[#2563eb]"
                  />
                </div>

                {/* 3. Obstacle Safety Clearance Envelope (Drives 3D Halo + Planner) */}
                <div className="space-y-1 font-mono text-[10px]">
                  <div className="flex items-center justify-between text-slate-600">
                    <span>Obstacle Safety Clearance</span>
                    <span className="font-semibold text-[#111317] tabular-nums">
                      {safetyMarginMm} mm
                    </span>
                  </div>
                  <input
                    aria-label="Safety clearance margin"
                    type="range"
                    min={10}
                    max={80}
                    step={5}
                    value={safetyMarginMm}
                    onChange={(e) => {
                      const nextMargin = Number(e.target.value);
                      setSafetyMarginMm(nextMargin);
                      if (steps.length >= 2) {
                        runPlanForSteps(steps, {
                          autoPlay: false,
                          recordRun: false,
                          safetyMarginMm: nextMargin,
                        });
                      }
                    }}
                    className="w-full accent-amber-500"
                  />
                </div>

                {/* 4. Collision, Playback & 3D Trail Color Mode */}
                <div className="space-y-2 rounded-lg border border-[#eceef1] bg-[#fafafa] p-2.5 text-[10.5px]">
                  <div className="grid grid-cols-3 gap-2">
                    <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-700">
                      <input
                        type="checkbox"
                        checked={autoRrtAvoidance}
                        onChange={(e) => {
                          const nextRrt = e.target.checked;
                          setAutoRrtAvoidance(nextRrt);
                          if (steps.length >= 2) {
                            runPlanForSteps(steps, {
                              autoPlay: false,
                              recordRun: false,
                              autoRrtAvoidance: nextRrt,
                            });
                          }
                        }}
                        className="h-3.5 w-3.5 rounded border-slate-300 text-[#111317]"
                      />
                      BiRRT*
                    </label>
                    <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-700">
                      <input
                        type="checkbox"
                        checked={attachedPayloadCheck}
                        onChange={(e) => {
                          const nextPayload = e.target.checked;
                          setAttachedPayloadCheck(nextPayload);
                          if (steps.length >= 2) {
                            runPlanForSteps(steps, {
                              autoPlay: false,
                              recordRun: false,
                              attachedPayloadCheck: nextPayload,
                            });
                          }
                        }}
                        className="h-3.5 w-3.5 rounded border-slate-300 text-[#111317]"
                      />
                      Payload
                    </label>
                    <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-700">
                      <input
                        type="checkbox"
                        checked={loopPlayback}
                        onChange={(e) => setLoopPlayback(e.target.checked)}
                        className="h-3.5 w-3.5 rounded border-slate-300 text-[#111317]"
                      />
                      Loop
                    </label>
                  </div>
                  <div className="flex items-center justify-between gap-2 border-t border-[#e2e5e9] pt-2 font-mono text-[9.5px]">
                    <span className="text-slate-500">3D Path Color</span>
                    <div className="inline-flex gap-1">
                      {(
                        [
                          { id: "speed", label: "Speed" },
                          { id: "action", label: "Action" },
                          { id: "risk", label: "Risk" },
                        ] as const
                      ).map((mode) => (
                        <button
                          key={mode.id}
                          type="button"
                          onClick={() => setTrajectoryColorMode(mode.id)}
                          className={`rounded px-1.5 py-0.5 font-semibold transition ${
                            trajectoryColorMode === mode.id
                              ? "bg-[#111317] text-white"
                              : "bg-white text-slate-600 hover:bg-slate-100"
                          }`}
                        >
                          {mode.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* 5. Code & Dataset Export */}
                <div className="flex items-center gap-1.5 border-t border-[#eceef1] pt-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(generatedPython);
                      setCopiedSdk(true);
                      setTimeout(() => setCopiedSdk(false), 1500);
                    }}
                    className={studioButtonClass("secondary", "xs", "flex-1")}
                  >
                    {copiedSdk ? (
                      <Check className="h-3 w-3 text-emerald-600" aria-hidden="true" />
                    ) : (
                      <Copy className="h-3 w-3" aria-hidden="true" />
                    )}
                    {copiedSdk ? "Copied SDK" : "Copy Python SDK"}
                  </button>
                  <button
                    type="button"
                    disabled={!planned || !report}
                    onClick={handleExportEpisodeJson}
                    className={studioButtonClass("primary", "xs", "flex-1")}
                  >
                    <Download className="h-3 w-3" aria-hidden="true" />
                    Episode JSON
                  </button>
                </div>
              </div>
            )}

            {/* Center: Trajectory Transport + Explicit Observe Run Handoff */}
            {planned ? (
              <div className="flex min-w-[200px] flex-1 items-center gap-1.5 rounded-lg border border-[#e2e5e9] bg-[#fafafa] px-2 py-1">
                <button
                  type="button"
                  aria-label={playing ? "Pause trajectory preview" : "Play trajectory preview"}
                  onClick={() => {
                    if (!playing && scrubIndex >= planned.points.length - 1) {
                      setScrubIndex(0);
                    }
                    setPlaying((p) => !p);
                  }}
                  className={studioButtonClass("primary", "xs")}
                >
                  {playing ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                  {playing ? "Pause" : "Play"}
                </button>
                <button
                  type="button"
                  aria-label="Loop trajectory playback"
                  aria-pressed={loopPlayback}
                  title={loopPlayback ? "Loop enabled" : "Play once (click to loop)"}
                  onClick={() => setLoopPlayback((v) => !v)}
                  className={`rounded-md p-1 transition ${
                    loopPlayback
                      ? "bg-[#2563eb] text-white"
                      : "text-slate-400 hover:bg-slate-200/80 hover:text-[#111317]"
                  }`}
                >
                  <Repeat className="h-3 w-3" aria-hidden="true" />
                </button>
                <input
                  aria-label="50 Hz trajectory scrubber"
                  type="range"
                  min={0}
                  max={Math.max(0, planned.points.length - 1)}
                  value={scrubIndex}
                  onChange={(event) => {
                    setPlaying(false);
                    setScrubIndex(Number(event.target.value));
                  }}
                  className="flex-1 accent-[#2563eb]"
                />
                <span className="shrink-0 font-mono text-[10px] text-slate-600 tabular-nums">
                  {(activePoint?.timeS ?? 0).toFixed(2)}s / {planned.durationS.toFixed(2)}s
                </span>
                {lastRecordedRun && onOpenObserve && (
                  <button
                    type="button"
                    aria-label="Open recorded simulation in Observe Replay"
                    title={`Inspect "${lastRecordedRun.label}" in Observe → Replay`}
                    onClick={() => onOpenObserve(lastRecordedRun.runId)}
                    className="hidden shrink-0 items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-mono text-[9.5px] font-semibold text-emerald-800 transition hover:bg-emerald-600 hover:text-white lg:inline-flex"
                  >
                    <Film className="h-3 w-3" aria-hidden="true" />
                    <span className="max-w-[110px] truncate">{lastRecordedRun.label}</span>
                    <ArrowRight className="h-2.5 w-2.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            ) : (
              <div className="hidden min-w-0 flex-1 items-center justify-between gap-2 px-2 sm:flex">
                <span className="truncate text-[11px] text-slate-500">
                  {steps.length > 1
                    ? `${steps.length} waypoints ready · Click Run Sequence to preview (or Run & Record in Control to save to Observe).`
                    : isOnline
                      ? "StudioHost connected — jog in Control, pick a Routine, or run a Python script."
                      : "Jog in Control to add waypoints, or pick a Routine to simulate & record."}
                </span>
                {lastRecordedRun && onOpenObserve && (
                  <button
                    type="button"
                    onClick={() => onOpenObserve(lastRecordedRun.runId)}
                    className="inline-flex shrink-0 items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-mono text-[9.5px] font-semibold text-emerald-800 transition hover:bg-emerald-600 hover:text-white"
                  >
                    Last: {lastRecordedRun.label}
                    <ArrowRight className="h-2.5 w-2.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            )}

            {effectiveSafeStopped ? (
              <button
                type="button"
                aria-label="Resume motion from Safe Stop"
                title="Release Software Safe-Stop latch and re-enable motion (Shortcut: Space)"
                onClick={handleClearSafeStop}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-emerald-700"
              >
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                Resume
              </button>
            ) : (
              <button
                type="button"
                title="Software Safe-Stop (best-effort): halts playback, blocks SDK/UI commands until Resume, logs SAFE_STOP_ENGAGED to Observe (not certified hardware E-stop)"
                onClick={handleSafeStop}
                className={studioButtonClass("danger", "sm", "font-semibold")}
              >
                <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                Safe Stop
              </button>
            )}
          </div>
        </div>
      </div>

      {/* RIGHT DRAWER: 3 CLEAN TABS (CONTROL · LIVE · PRAXIS) */}
      {inspectorOpen && (
        <OperateRightDrawer
          activeTab={inspectorTab}
          onChangeTab={setInspectorTab}
          machineName={activeMachineLabel}
          archetype={archetype}
          chain={chain}
          isOnline={isOnline}
          connectedOrigin={connectedOrigin}
          hostHealth={hostHealth}
          workspacePhysicsEngine={workspacePhysicsEngine}
          liveExternalState={liveExternalState}
          liveEvents={liveEvents}
          liveWorldObjects={liveWorldObjects}
          safeStopped={effectiveSafeStopped}
          actionFeedback={actionFeedback}
          activeJoints={activeJoints}
          activeApertureM={activeApertureM}
          maxGripM={maxGripM}
          activeBasePose2D={activeBasePose2D}
          activeTargetFrameId={activeTargetFrame.id}
          liveTcpPose={{
            x: liveWorldTcpPose.x,
            y: liveWorldTcpPose.y,
            z: liveWorldTcpPose.z,
          }}
          liveClearanceMm={Math.min(liveDiag.clearance.minClearanceMm, liveObstacleClearanceMm)}
          targetPos={targetPos}
          orientationLocked={orientationLocked}
          lastIkMeta={lastIkMeta}
          steps={steps}
          selectedStepId={selectedStepId}
          savedSequences={savedSequences}
          activeSequenceId={activeSequenceId}
          sequenceName={sequenceName}
          runName={runName}
          lastRecordedRun={lastRecordedRun}
          workspacePlanTier={workspacePlanTier}
          savedPoses={savedPoses}
          activePoseSlot={activePoseSlot}
          activeRoutineId={activeRoutineId}
          scene={scene}
          hiddenSceneKeys={hiddenSceneKeys}
          onToggleSceneItemVisibility={handleToggleSceneItemVisibility}
          onDeleteSceneItem={handleDeleteSceneItem}
          onClearSceneObstacles={handleClearSceneObstacles}
          praxisPrompt={praxisPrompt}
          praxisResult={praxisResult}
          onChangeSequenceName={setSequenceName}
          onSaveSequence={handleSaveCurrentSequence}
          onLoadSequence={handleLoadSavedSequence}
          onNewSequence={handleNewSequence}
          onDeleteSequence={handleDeleteSavedSequence}
          onExportSequenceYaml={handleExportSequenceYaml}
          {...(projectSync ? { projectSync } : {})}
          {...(projectRunStatus ? { projectRunStatus } : {})}
          {...(onWriteProjectFile && projectSync?.enabled
            ? {
                onSaveSequenceToProjectRoute: () => {
                  void handleSaveSequenceToProjectRoute();
                },
                onCreateStarterProjectScene: () => {
                  void handleCreateStarterProjectScene();
                },
              }
            : {})}
          {...(onRunProjectRoute ? { onRunProjectRoute } : {})}
          {...(onRunProjectScene ? { onRunProjectScene } : {})}
          {...(onStopProjectRun ? { onStopProjectRun } : {})}
          onAddPoseToSequence={handleAddPoseToSequence}
          onToggleStepSpace={handleToggleStepSpace}
          onChangeRunName={setRunName}
          onChangePraxisPrompt={setPraxisPrompt}
          onCompilePraxis={(override) => handleCompilePraxis(override)}
          onAddMissingPraxisEntity={handleAddMissingPraxisEntity}
          {...(onOpenConnect ? { onOpenConnect } : {})}
          {...(onOpenObserve ? { onOpenObserve } : {})}
          {...(onOpenBuilderEnvironment ? { onOpenBuilderEnvironment } : {})}
          {...(onOpenWorkspaceSettings ? { onOpenWorkspaceSettings } : {})}
          onSendHome={handleSendHome}
          onResetScene={handleResetScene}
          onClearLiveEvents={() => setLiveEvents([])}
          onGoToSavedPose={handleGoToSavedPose}
          onCreateSavedPose={handleCreateSavedPose}
          onUpdateSavedPose={handleUpdateSavedPose}
          onDeleteSavedPose={handleDeleteSavedPose}
          onSafeStop={handleSafeStop}
          onClearSafeStop={handleClearSafeStop}
          onJogJoint={handleJogJoint}
          onJogBasePose={handleJogBasePose}
          onChangeGripperAperture={handleChangeGripperAperture}
          onSolveTargetPos={handleSolveGizmo}
          onNudgeTarget={handleNudgeGizmo}
          onToggleOrientationLock={(locked) => {
            setOrientationLocked(locked);
            solvePoseTarget(targetPos, targetRpy, locked);
          }}
          onPlanAmrGoal2D={handlePlanAmrGoal2D}
          onRunSmartRoutine={handleRunSmartRoutine}
          onSelectStep={handleSelectStep}
          onRecordStep={handleRecordWaypoint}
          onDeleteStep={handleDeleteStep}
          onResetProgram={handleResetProgram}
          onPreviewSequence={() => runPlanForSteps(steps, { autoPlay: true, recordRun: false })}
          onRecordSequenceRun={() => runPlanForSteps(steps, { autoPlay: true, recordRun: true })}
        />
      )}
    </section>
  );
}
