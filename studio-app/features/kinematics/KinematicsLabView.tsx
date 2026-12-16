import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  Check,
  Copy,
  Cpu,
  Download,
  Link2,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Pause,
  Play,
  Settings2,
} from "lucide-react";
import type {
  LibraryDesignDetail,
  LiveMachineState,
  StudioApiClient,
} from "@hiyelx/api-client";
import type { RobotConfig } from "@hiyelx/config-engine";
import {
  DEFAULT_CONTROL_TUNING,
  analyzePose,
  applyTargetFrameToChain,
  buildAmrNavigationSteps,
  buildIntermediateViaStep,
  buildKinematicChainFromRobotConfig,
  buildPolicyEpisodeExport,
  computeCrossBranchClearance,
  computeObstacleClearanceMm,
  computeToolRelativeTarget,
  extractKinematicGroupsFromRobotConfig,
  generateMotionPythonCode,
  generateSmartRoutine,
  getChainMaxReachM,
  getCortexSamplePrompts,
  getDefaultJointPositions,
  getDefaultTargetFrameId,
  getNamedPosePresets,
  getRecommendedRoutinesForArchetype,
  listControllableTargetFrames,
  planTaskSequence,
  planWithHiyelxCortex,
  resolveChainArchetype,
  resolveMachineFrameTree,
  solveFk,
  solveGimbalAimAngles,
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
  type NamedPosePreset,
  type PlannedTrajectory,
  type PlanningSpace,
  type Pose2D,
} from "@hiyelx/kinematics-engine";
import { StatusBadge } from "@hiyelx/ui";
import { resolveRobotDesignForConfig } from "../configuration/designCatalogStore.ts";
import {
  WebGLRobotStage,
  type CompanionLimbStageInput,
  type StageCameraPreset,
  type TrajectoryColorMode,
} from "../simulation/WebGLRobotStage.tsx";
import { WorldFrameTreeOverlay } from "../simulation/WorldFrameTreeOverlay.tsx";
import {
  animateJointTransition,
  extractIncomingSdkJoints,
} from "../simulation/sdkPoseInterpolation.ts";
import {
  createDefaultSharedScene,
  evaluateDynamicWorld,
  getSceneZones,
  syncPrimaryDropZone,
  toWorkspaceObstacles,
  type DynamicWorkpiece,
  type SharedMotionHandoff,
  type SharedSimulationScene,
  type SimObstacleSpec,
  type SimZoneSpec,
} from "../simulation/sceneTypes.ts";
import {
  MotionContextInspector,
  type MotionInspectorTab,
  type PythonMotionAudit,
} from "./MotionContextInspector.tsx";
import {
  MotionProgramSidebar,
  type MotionSelection,
} from "./MotionProgramSidebar.tsx";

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
  readonly machineName?: string;
  readonly robotConfig?: RobotConfig | null;
  readonly robotYaml?: string;
  readonly customDesigns?: readonly LibraryDesignDetail[];
  readonly apiClient?: StudioApiClient | null;
  readonly liveExternalState?: LiveMachineState | null;
  readonly configRevision?: number;
  readonly sharedScene?: SharedSimulationScene;
  readonly onChangeSharedScene?: (next: SharedSimulationScene) => void;
  readonly onOpenBuilderEnvironment?: () => void;
  readonly onOpenBuilderDesigns?: () => void;
  readonly onOpenBuilderComponents?: () => void;
  readonly onEditComponentFrame?: (componentId: string) => void;
  readonly onSendToSimulation?: (handoff: SharedMotionHandoff) => void;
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
  robotConfig = null,
  robotYaml = "",
  apiClient = null,
  liveExternalState = null,
  configRevision = 0,
  sharedScene: externalScene,
  onChangeSharedScene,
  onOpenBuilderEnvironment,
  onEditComponentFrame,
  onSendToSimulation,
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

  const updateScene = (updater: (prev: SharedSimulationScene) => SharedSimulationScene) => {
    const next = syncPrimaryDropZone(updater(scene));
    if (onChangeSharedScene) {
      onChangeSharedScene(next);
    } else {
      setFallbackScene(next);
    }
  };

  // 3-Pane CAD Layout State
  const [programSidebarOpen, setProgramSidebarOpen] = useState<boolean>(true);
  const [inspectorOpen, setInspectorOpen] = useState<boolean>(true);
  const [inspectorTab, setInspectorTab] = useState<MotionInspectorTab>("step");
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);
  const [copiedSdk, setCopiedSdk] = useState<boolean>(false);
  const [cameraPreset, setCameraPreset] = useState<StageCameraPreset>("iso");
  const [showFrames, setShowFrames] = useState<boolean>(true);
  const [showDome, setShowDome] = useState<boolean>(true);
  const [showGhost, setShowGhost] = useState<boolean>(true);
  const [trajectoryColorMode, setTrajectoryColorMode] = useState<TrajectoryColorMode>("risk");
  const [orientationLocked, setOrientationLocked] = useState<boolean>(false);
  const [pythonAudit, setPythonAudit] = useState<PythonMotionAudit | null>(null);

  const namedPoses = useMemo(() => getNamedPosePresets(chain), [chain]);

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

  // Program Sequence & Selection
  const [steps, setSteps] = useState<readonly MotionTaskStep[]>(() => [
    createInitialStep(chain, getDefaultJointPositions(chain)),
  ]);
  const [selection, setSelection] = useState<MotionSelection>({ kind: "step", id: "step-1" });
  const [activeRoutineId, setActiveRoutineId] = useState<string | null>(null);
  const [activeObjectId, setActiveObjectId] = useState<string>(
    () => scene.workpieces[0]?.id ?? "blue-cube",
  );

  // Planner Parameters (in compact ⚙ Settings popover)
  const [profile, setProfile] = useState<MotionProfile>("s_curve");
  const [space, setSpace] = useState<PlanningSpace>("joint");
  const [maxSpeed, setMaxSpeed] = useState<number>(0.68);
  const [autoRrtAvoidance, setAutoRrtAvoidance] = useState<boolean>(true);
  const [plannerSeed, setPlannerSeed] = useState<number>(42);
  const [attachedPayloadCheck, setAttachedPayloadCheck] = useState<boolean>(true);
  const [planned, setPlanned] = useState<PlannedTrajectory | null>(null);
  const [report, setReport] = useState<MotionAnalysisReport | null>(null);
  const [planError, setPlanError] = useState<string | null>(null);

  // HIYELX Cortex VLA State (also feeds LeRobot v2.1 taskInstruction!)
  const [cortexPrompt, setCortexPrompt] = useState<string>(
    () => getCortexSamplePrompts(archetype)[0]?.prompt ?? "",
  );
  const [cortexResult, setCortexResult] = useState<CortexPlanResult | null>(null);

  // 50 Hz Trajectory Preview Scrubber
  const [scrubIndex, setScrubIndex] = useState<number>(0);
  const [playing, setPlaying] = useState<boolean>(false);
  const lastAppliedExternalCmdRevRef = useRef<number>(0);
  const jointsRef = useRef<Record<string, number>>(joints);
  jointsRef.current = joints;
  const sdkAnimCancelRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      sdkAnimCancelRef.current?.();
      sdkAnimCancelRef.current = null;
    };
  }, []);

  // Re-sync whenever Builder's robot.yaml / active machine changes
  useEffect(() => {
    const nextGroups = robotGroups;
    const nextChain = nextGroups.length > 1 ? nextGroups[0]!.chain : activeYamlChain;
    if (nextGroups.length > 1) {
      const fresh: Record<string, Record<string, number>> = {};
      for (const grp of nextGroups) {
        fresh[grp.groupId] = getDefaultJointPositions(grp.chain);
      }
      setSavedGroupJoints(fresh);
      setActiveGroupId(nextGroups[0]!.groupId);
      resetChainPoseState(nextChain, fresh[nextGroups[0]!.groupId]);
    } else {
      setSavedGroupJoints({});
      setActiveGroupId(null);
      resetChainPoseState(nextChain);
    }
    const nextArch = resolveChainArchetype(nextChain);
    setCortexPrompt(getCortexSamplePrompts(nextArch)[0]?.prompt ?? "");
    setCortexResult(null);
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

  // Live Python SDK Loopback Sync: runs AFTER chain reset so entering Motion preserves live SDK pose.
  useEffect(() => {
    if (!liveExternalState) return;
    if (liveExternalState.command_revision <= lastAppliedExternalCmdRevRef.current) return;
    lastAppliedExternalCmdRevRef.current = liveExternalState.command_revision;

    const diff = extractIncomingSdkJoints(chain, jointsRef.current, liveExternalState);
    if (diff.changed) {
      setPlaying(false);
      setPlanned(null);
      sdkAnimCancelRef.current?.();
      const startJoints = { ...jointsRef.current };
      sdkAnimCancelRef.current = animateJointTransition({
        from: startJoints,
        to: diff.targetJoints,
        durationMs: 220,
        onUpdate: (stepJoints) => setJoints(stepJoints),
        onComplete: () => {
          sdkAnimCancelRef.current = null;
        },
      });
      const fkPose = solveFk(planningChain, diff.targetJoints);
      setTargetPos({
        x: Number(fkPose.x.toFixed(3)),
        y: Number(fkPose.y.toFixed(3)),
        z: Number(fkPose.z.toFixed(3)),
      });
      setTargetRpy({
        roll: Number(fkPose.roll.toFixed(4)),
        pitch: Number(fkPose.pitch.toFixed(4)),
        yaw: Number(fkPose.yaw.toFixed(4)),
      });
    }

    const gripperValues = Object.values(liveExternalState.gripper_apertures_m);
    if (gripperValues.length > 0 && chain.gripper) {
      const targetAp = gripperValues[0]!;
      if (Number.isFinite(targetAp)) {
        setGripperApertureM(
          Math.max(chain.gripper.minApertureM, Math.min(chain.gripper.maxApertureM, targetAp)),
        );
      }
    }

    if (archetype === "amr_diff" && liveExternalState.base_pose_2d) {
      const bp = liveExternalState.base_pose_2d;
      if (Number.isFinite(bp.x) && Number.isFinite(bp.y) && Number.isFinite(bp.theta)) {
        setBasePose2D({ x: bp.x, y: bp.y, theta: bp.theta });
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
    const id = window.setInterval(() => {
      setScrubIndex((prev) => (prev + 1) % planned.points.length);
    }, 32);
    return () => window.clearInterval(id);
  }, [playing, planned]);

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
    () => resolveMachineFrameTree(robotConfig, chain, activeJoints),
    [robotConfig, chain, activeJoints],
  );

  const plannerObstacles = useMemo(
    () => [...toWorkspaceObstacles(scene), ...frameTree.plannerObstacles],
    [scene, frameTree.plannerObstacles],
  );
  const liveDiag = useMemo(() => analyzePose(planningChain, activeJoints), [planningChain, activeJoints]);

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
      eeWorld: [liveDiag.pose.x, liveDiag.pose.y, liveDiag.pose.z],
      placedPartIds: placedIds,
      ...(placedPositions ? { placedObjectPositions: placedPositions } : {}),
    });
  }, [scene, activeGraspedId, activePoint, liveDiag.pose]);

  const selectedStepId =
    selection.kind === "step" ? selection.id : (steps[0]?.id ?? "step-1");
  const selectedStep = steps.find((s) => s.id === selectedStepId) ?? steps[0] ?? null;
  const selectedObstacle =
    selection.kind === "obstacle"
      ? (scene.obstacles.find((o) => o.id === selection.id) ?? null)
      : null;

  function resetChainPoseState(
    nextChain: KinematicChainSpec,
    initialJointOverride?: Record<string, number>,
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
    const firstStep = createInitialStep(nextChain, defaults);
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
    setSteps([firstStep]);
    setSelection({ kind: "step", id: firstStep.id });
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
    const result = solveIk(
      planningChain,
      enforceOrientation ? { ...nextPos, ...nextRpy } : nextPos,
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
      if (!enforceOrientation) {
        setTargetRpy({
          roll: Number(result.achievedPose.roll.toFixed(4)),
          pitch: Number(result.achievedPose.pitch.toFixed(4)),
          yaw: Number(result.achievedPose.yaw.toFixed(4)),
        });
      }
    }
  }

  function handleSolveGizmo(nextTarget: { x: number; y: number; z: number }) {
    solvePoseTarget(nextTarget, targetRpy, orientationLocked);
  }

  function handleSolveTargetRpy(nextRpy: { roll: number; pitch: number; yaw: number }) {
    setOrientationLocked(true);
    solvePoseTarget(targetPos, nextRpy, true);
  }

  function handleNudgeGizmo(axis: "x" | "y" | "z", delta: number) {
    handleSolveGizmo({
      ...targetPos,
      [axis]: Number((targetPos[axis] + delta).toFixed(3)),
    });
  }

  function handleNudgeToolFrame(axis: "x" | "y" | "z", deltaM: number) {
    const deltaVec: readonly [number, number, number] =
      axis === "x" ? [deltaM, 0, 0] : axis === "y" ? [0, deltaM, 0] : [0, 0, deltaM];
    const shifted = computeToolRelativeTarget(planningChain, activeJoints, deltaVec);
    solvePoseTarget(
      {
        x: Number(shifted.x.toFixed(3)),
        y: Number(shifted.y.toFixed(3)),
        z: Number(shifted.z.toFixed(3)),
      },
      {
        roll: Number(shifted.roll.toFixed(4)),
        pitch: Number(shifted.pitch.toFixed(4)),
        yaw: Number(shifted.yaw.toFixed(4)),
      },
      orientationLocked,
    );
  }

  function handleInsertToolApproachStep(offsetMm: number) {
    const refStep = selectedStep ?? steps[0];
    if (!refStep) return;
    const approachPose = computeToolRelativeTarget(planningChain, refStep.joints, [0, 0, -(offsetMm / 1000)]);
    const ik = solveIk(planningChain, approachPose, refStep.joints, { avoidCollision: true });
    const approachJoints = ik.converged ? ik.joints : refStep.joints;
    const newStep: MotionTaskStep = {
      id: `step-approach-${Date.now().toString(36)}`,
      name: `${refStep.name} Approach (+${offsetMm}mm)`,
      joints: { ...approachJoints },
      action: "approach",
      gripperApertureM: refStep.gripperApertureM,
      dwellS: 0,
      blendRadiusM: 0.015,
      speedScale: 0.65,
      space: "cartesian",
      targetObjectId: refStep.targetObjectId ?? null,
    };
    const idx = steps.findIndex((s) => s.id === refStep.id);
    const insertAt = idx >= 0 ? idx : steps.length;
    setSteps((prev) => [...prev.slice(0, insertAt), newStep, ...prev.slice(insertAt)]);
    setSelection({ kind: "step", id: newStep.id });
    setJoints({ ...approachJoints });
    setPlanned(null);
    setReport(null);
  }

  function handleApplyNamedPose(preset: NamedPosePreset) {
    setPlaying(false);
    setPlanned(null);
    setReport(null);
    setJoints({ ...preset.joints });
    const fk = solveFk(planningChain, preset.joints);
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

  function handleJogJoint(name: string, valueRad: number) {
    setPlaying(false);
    setPlanned(null);
    setReport(null);
    const next = { ...joints, [name]: valueRad };
    setJoints(next);
    const fk = solveFk(planningChain, next);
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
    setInspectorTab("step");
    setPlanError(null);
  }

  function handleUpdateStep(stepId: string, patch: Partial<MotionTaskStep>) {
    setSteps((prev) => prev.map((s) => (s.id === stepId ? { ...s, ...patch } : s)));
    setPlanned(null);
    setReport(null);
  }

  function handleInsertViaAfter(index: number) {
    const current = steps[index];
    const next = steps[index + 1];
    if (!current || !next) return;
    const via = buildIntermediateViaStep(chain, current, next, 0.06);
    setSteps((prev) => [...prev.slice(0, index + 1), via, ...prev.slice(index + 1)]);
    setSelection({ kind: "step", id: via.id });
    setInspectorTab("step");
    setPlanned(null);
    setReport(null);
  }

  function handleMoveStepOrder(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= steps.length) return;
    setSteps((prev) => {
      const copy = [...prev];
      const item = copy[index]!;
      copy[index] = copy[target]!;
      copy[target] = item;
      return copy;
    });
    setPlanned(null);
    setReport(null);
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
    setInspectorTab("step");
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

  function handleSelectObstacle(obstacleId: string) {
    setSelection({ kind: "obstacle", id: obstacleId });
    setInspectorTab("step");
    setInspectorOpen(true);
  }

  function handleUpdateObstacle(obstacleId: string, patch: Partial<SimObstacleSpec>) {
    updateScene((prev) => ({
      ...prev,
      obstacles: prev.obstacles.map((o) => (o.id === obstacleId ? { ...o, ...patch } : o)),
    }));
    setPlanned(null);
    setReport(null);
  }

  function handleRemoveObstacle(obstacleId: string) {
    updateScene((prev) => ({
      ...prev,
      obstacles: prev.obstacles.filter((o) => o.id !== obstacleId),
    }));
    if (selection.kind === "obstacle" && selection.id === obstacleId && steps[0]) {
      setSelection({ kind: "step", id: steps[0].id });
    }
    setPlanned(null);
    setReport(null);
  }

  function runPlanForSteps(
    sequence: readonly MotionTaskStep[],
    options?: {
      readonly autoPlay?: boolean;
      readonly profile?: MotionProfile;
      readonly space?: PlanningSpace;
    },
  ): {
    readonly trajectory: PlannedTrajectory;
    readonly report: MotionAnalysisReport;
  } | null {
    setPlaying(false);
    const targetWp = scene.workpieces.find((w) => w.id === activeObjectId) ?? scene.workpieces[0];
    const attachedPayloadRadiusM = Math.max(
      attachedPayloadCheck && targetWp ? targetWp.sizeM * 0.5 : 0,
      activeTargetFrame.attachedGeometryRadiusM,
    );
    const outcome = planTaskSequence(planningChain, sequence, {
      profile: options?.profile ?? profile,
      defaultSpace: options?.space ?? space,
      maxSpeed,
      maxJerkScale: 0.85,
      dtS: 0.02,
      avoidCollision: archetype !== "amr_diff",
      obstacles: archetype === "amr_diff" ? [] : plannerObstacles,
      autoRrtAvoidance: archetype !== "amr_diff" && autoRrtAvoidance,
      seed: plannerSeed,
      enableChompSmoothing: archetype !== "amr_diff",
      attachedPayload:
        archetype !== "amr_diff" && attachedPayloadRadiusM > 0
          ? {
              name:
                attachedPayloadCheck && targetWp
                  ? targetWp.name
                  : `${activeTargetFrame.id} (Frame Geometry)`,
              radiusM: attachedPayloadRadiusM,
              offsetZM:
                attachedPayloadCheck && targetWp ? -targetWp.sizeM * 0.55 : 0,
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
    runPlanForSteps(generated.steps, { autoPlay: true });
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
    runPlanForSteps(generated, { autoPlay: true });
  }

  function handleAimGimbalAtPoint(label: string, xyz: readonly [number, number, number]) {
    const aimQ = solveGimbalAimAngles(chain, xyz);
    setPlaying(false);
    setPlanned(null);
    setJoints({ ...aimQ });
    const nextStep: MotionTaskStep = {
      id: `gimbal-aim-${Date.now().toString(36)}`,
      name: `Track ${label}`,
      joints: aimQ,
      action: "dwell",
      gripperApertureM: 0,
      dwellS: 0.45,
      blendRadiusM: 0,
      speedScale: 0.78,
      space: "joint",
      targetObjectId: null,
    };
    setSteps((prev) => [...prev, nextStep]);
    setSelection({ kind: "step", id: nextStep.id });
  }

  function compileCortexWithScene(promptText: string, targetScene: SharedSimulationScene) {
    const res = planWithHiyelxCortex({
      prompt: promptText,
      chain,
      robotGroups,
      activeGroupId,
      workpieces: buildRoutineWorkpieces(targetScene),
      zones: getSceneZones(targetScene),
      obstacles: toWorkspaceObstacles(targetScene),
      dropZone: targetScene.dropZone,
    });
    setCortexResult(res);
    if (res.steps.length >= 2) {
      setSteps(res.steps);
      setSelection({ kind: "step", id: res.steps[1]?.id ?? res.steps[0]!.id });
      runPlanForSteps(res.steps, { autoPlay: true });
    }
  }

  function handleCompileCortex(promptOverride?: string) {
    const text = (promptOverride ?? cortexPrompt).trim();
    compileCortexWithScene(text, scene);
  }

  function handleAddMissingCortexEntity(entity: CortexMissingEntitySuggestion) {
    let nextScene: SharedSimulationScene = scene;
    if (entity.kind === "workpiece") {
      const idx = scene.workpieces.length + 1;
      const newWp: DynamicWorkpiece = {
        id: `${entity.colorName}-${entity.shape}-${Date.now().toString(36).slice(-3)}`,
        name: entity.label,
        shape:
          entity.shape === "cylinder" || entity.shape === "sphere" || entity.shape === "box"
            ? entity.shape
            : "cube",
        position: [0.24, Number((-0.12 + (idx % 3) * 0.12).toFixed(2)), 0.025],
        velocity: [0, 0, 0],
        acceleration: [0, 0, 0],
        sizeM: 0.044,
        massKg: 0.2,
        color: entity.colorHex,
        colorName: entity.colorName,
        conveyorId: null,
        beltOffsetM: 0,
      };
      nextScene = syncPrimaryDropZone({
        ...scene,
        workpieces: [...scene.workpieces, newWp],
      });
    } else {
      const zones = getSceneZones(scene);
      const idx = zones.length + 1;
      const newZone: SimZoneSpec = {
        id: `zone-${entity.colorName}-${Date.now().toString(36).slice(-3)}`,
        name: entity.label,
        kind: entity.zoneKind ?? "place",
        shape: entity.shape === "circle" ? "circle" : "rect",
        position:
          archetype === "amr_diff"
            ? [0.65, Number((-0.4 + (idx % 3) * 0.4).toFixed(2)), 0.01]
            : [-0.22, Number((-0.14 + (idx % 3) * 0.14).toFixed(2)), 0.02],
        sizeXyz: archetype === "amr_diff" ? [0.32, 0.32, 0.012] : [0.16, 0.16, 0.016],
        yawDeg: 0,
        color: entity.colorHex,
        colorName: entity.colorName,
      };
      nextScene = syncPrimaryDropZone({
        ...scene,
        zones: [...zones, newZone],
      });
    }
    if (onChangeSharedScene) {
      onChangeSharedScene(nextScene);
    } else {
      setFallbackScene(nextScene);
    }
    // Re-compile Cortex immediately against the updated scene!
    compileCortexWithScene(cortexPrompt, nextScene);
  }

  function handleSendToSimulation() {
    if (!onSendToSimulation) return;
    let traj = planned;
    let rep = report;
    let finalSteps = steps;
    if (!traj || !rep) {
      if (steps.length < 2) {
        const primary = getRecommendedRoutinesForArchetype(archetype)[0]!;
        const generated = generateSmartRoutine(primary.id, {
          chain,
          robotGroups,
          activeGroupId,
          workpieces: buildRoutineWorkpieces(scene),
          zones: sceneZones,
          obstacles: plannerObstacles,
          dropZone: scene.dropZone,
          preferredObjectId: activeObjectId,
        });
        finalSteps = generated.steps;
        setSteps(finalSteps);
        const res = runPlanForSteps(finalSteps);
        traj = res?.trajectory ?? null;
        rep = res?.report ?? null;
      } else {
        const res = runPlanForSteps(steps);
        traj = res?.trajectory ?? null;
        rep = res?.report ?? null;
      }
    }
    if (!traj || !rep) return;
    onSendToSimulation({
      chainId: chain.id,
      ...(traj.plannerMeta
        ? { planId: traj.plannerMeta.planId, signature: traj.plannerMeta.signature }
        : {}),
      taskInstruction: cortexPrompt.trim() || `${chain.label} motion program`,
      trajectory: traj,
      report: rep,
      steps: finalSteps,
      controlTuning: DEFAULT_CONTROL_TUNING,
      updatedAt: new Date().toISOString(),
    });
  }

  function handleExportEpisodeJson() {
    if (!planned || !report) return;
    if (typeof window === "undefined" || typeof URL.createObjectURL !== "function") return;
    const payload = buildPolicyEpisodeExport(chain, planned, report, {
      robotId: robotConfig?.robot.id ?? chain.id,
      taskInstruction: cortexPrompt.trim() || `${chain.label} motion task`,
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

  const generatedPython = useMemo(
    () =>
      generateMotionPythonCode(
        chain,
        steps.length >= 2 ? steps.map((s) => s.joints) : [activeJoints, activeJoints],
        profile,
        maxSpeed,
        space,
        DEFAULT_CONTROL_TUNING,
        plannerObstacles,
        plannerSeed,
      ),
    [activeJoints, chain, maxSpeed, plannerObstacles, plannerSeed, profile, space, steps],
  );

  const collisionPoint: readonly [number, number, number] | null = useMemo(() => {
    if (archetype === "amr_diff") return null;
    if (liveDiag.clearance.colliding || liveObstacleClearanceMm < 15) {
      return [liveDiag.pose.x, liveDiag.pose.y, liveDiag.pose.z] as const;
    }
    return null;
  }, [archetype, liveDiag.clearance.colliding, liveDiag.pose, liveObstacleClearanceMm]);

  const maxGripM = chain.gripper?.maxApertureM ?? 0.08;
  const activeMachineLabel = robotConfig?.robot.name ?? chain.label;

  return (
    <section
      aria-label="Kinematics and Motion Laboratory"
      className="flex min-h-0 flex-1 overflow-hidden bg-[#eef3f9] text-xs text-slate-900"
    >
      {/* LEFT PANE: MOTION PROGRAM TREE & ENVIRONMENT-ADAPTIVE ROUTINES */}
      {programSidebarOpen && (
        <MotionProgramSidebar
          archetype={archetype}
          steps={steps}
          selection={selection}
          scene={scene}
          activeObjectId={activeObjectId}
          activeRoutineId={activeRoutineId}
          namedPoses={namedPoses}
          onApplyNamedPose={handleApplyNamedPose}
          onSelectStep={handleSelectStep}
          onSelectObstacle={handleSelectObstacle}
          onRecordStep={handleRecordWaypoint}
          onInsertViaAfter={handleInsertViaAfter}
          onMoveStepOrder={handleMoveStepOrder}
          onDeleteStep={handleDeleteStep}
          onResetProgram={handleResetProgram}
          onRunSmartRoutine={handleRunSmartRoutine}
          onChangeActiveObjectId={setActiveObjectId}
          onOpenSceneTab={() => {
            setInspectorOpen(true);
            setInspectorTab("scene");
          }}
          {...(onOpenBuilderEnvironment ? { onOpenBuilderEnvironment } : {})}
        />
      )}

      {/* CENTER PANE: 3D VIEWPORT + ACTIVE MACHINE BADGE + BOTTOM PLAYBACK & SETTINGS BAR */}
      <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
        {/* Top Viewport Bar (No redundant robot dropdown — directly bound to active Builder machine!) */}
        <div className="pointer-events-none absolute top-3.5 right-3.5 left-3.5 z-10 flex flex-wrap items-center justify-between gap-2">
          <div className="pointer-events-auto flex items-center gap-2 rounded-2xl border border-slate-200/90 bg-white/92 px-2.5 py-1.5 shadow-xs backdrop-blur-xl">
            <button
              type="button"
              aria-label={programSidebarOpen ? "Collapse program sidebar" : "Expand program sidebar"}
              onClick={() => setProgramSidebarOpen((v) => !v)}
              className="grid h-7 w-7 place-items-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
            >
              {programSidebarOpen ? (
                <PanelLeftClose className="h-4 w-4" aria-hidden="true" />
              ) : (
                <PanelLeftOpen className="h-4 w-4" aria-hidden="true" />
              )}
            </button>

            <span className="rounded-md bg-blue-600 px-1.5 py-0.5 font-mono text-[9.5px] font-bold tracking-wider text-white uppercase">
              Motion
            </span>

            {/* Read-Only Active Machine Pill (configured in Builder) */}
            <div
              aria-label="Active robot machine"
              className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1"
            >
              <span className="max-w-[175px] truncate text-[11px] font-semibold text-slate-900">
                {activeMachineLabel}
              </span>
              <span className="rounded bg-white px-1.5 py-0.5 font-mono text-[9px] font-semibold text-blue-700">
                {archetype === "amr_diff"
                  ? "AMR 2D"
                  : archetype === "bimanual"
                    ? "2×4-DOF"
                    : archetype === "gimbal"
                      ? "2-Axis"
                      : `${chain.joints.length}-DOF`}
              </span>
            </div>

            {isMultiLimb && (
              <div
                role="group"
                aria-label="Kinematic group selector"
                className="flex items-center gap-0.5 rounded-lg border border-slate-200 bg-slate-100/80 p-0.5"
              >
                {robotGroups.map((grp) => {
                  const selected = activeLimbGroup?.groupId === grp.groupId;
                  return (
                    <button
                      key={grp.groupId}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => handleSelectLimbGroup(grp)}
                      className={`rounded-md px-2 py-0.5 text-[10.5px] font-semibold transition ${
                        selected
                          ? "bg-white text-slate-900 shadow-2xs"
                          : "text-slate-600 hover:text-slate-900"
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
                className={`rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold ${
                  crossBranchClearance.colliding
                    ? "border-rose-200 bg-rose-50 text-rose-700"
                    : "border-emerald-200/80 bg-emerald-50/80 text-emerald-700"
                }`}
              >
                {crossBranchClearance.colliding
                  ? `Cross-Arm Collision (${crossBranchClearance.minClearanceMm.toFixed(0)} mm)`
                  : `Arms Clear · ${crossBranchClearance.minClearanceMm.toFixed(0)} mm`}
              </span>
            )}

            {archetype !== "amr_diff" && controllableFrames.length > 0 && (
              <label className="inline-flex items-center gap-1 rounded-lg border border-indigo-200/80 bg-indigo-50/75 px-2 py-0.5 font-mono text-[10px] font-semibold text-indigo-800">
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
                  className="bg-transparent font-mono text-[10px] font-semibold text-indigo-900 outline-none"
                >
                  {controllableFrames.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.label}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <StatusBadge
              tone={
                report
                  ? report.passed
                    ? "success"
                    : "error"
                  : lastIkMeta.reachable &&
                      !liveDiag.clearance.colliding &&
                      !crossBranchClearance?.colliding
                    ? "success"
                    : "error"
              }
            >
              {report
                ? report.passed
                  ? `PRE-FLIGHT ${report.status.toUpperCase()}`
                  : "PRE-FLIGHT FAIL"
                : crossBranchClearance?.colliding
                  ? "Arm Collision"
                  : archetype === "amr_diff"
                    ? "2D A* READY"
                    : lastIkMeta.reachable
                      ? `IK · ${lastIkMeta.solveTimeMs.toFixed(1)} ms`
                      : "Unreachable"}
            </StatusBadge>
          </div>

          {/* Right Viewport Controls */}
          <div className="pointer-events-auto flex items-center gap-1.5 rounded-2xl border border-slate-200/90 bg-white/92 p-1 shadow-xs backdrop-blur-xl">
            <button
              type="button"
              aria-pressed={showFrames}
              onClick={() => setShowFrames((v) => !v)}
              className={`rounded-lg px-2 py-1 font-mono text-[10px] font-semibold transition ${
                showFrames ? "bg-blue-600 text-white" : "text-slate-600 hover:bg-slate-100"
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
                  className={`rounded-lg px-2 py-1 font-mono text-[10px] font-semibold transition ${
                    showDome ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  Reach
                </button>
                <button
                  type="button"
                  aria-pressed={showGhost}
                  onClick={() => setShowGhost((v) => !v)}
                  className={`rounded-lg px-2 py-1 font-mono text-[10px] font-semibold transition ${
                    showGhost ? "bg-sky-600 text-white" : "text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  Ghost
                </button>
              </>
            )}

            <div className="mx-0.5 h-4 w-px bg-slate-200" />

            <select
              aria-label="Trajectory color mode"
              value={trajectoryColorMode}
              onChange={(e) => setTrajectoryColorMode(e.target.value as TrajectoryColorMode)}
              className="rounded-lg border border-slate-200 bg-slate-50 px-1.5 py-1 font-mono text-[10px] font-medium text-slate-700 outline-none hover:border-slate-300"
            >
              <option value="risk">Path: Risk</option>
              <option value="speed">Path: Speed</option>
              <option value="action">Path: Action</option>
            </select>

            <div className="mx-0.5 h-4 w-px bg-slate-200" />

            {(
              [
                { id: "iso" as const, label: "Iso" },
                { id: "front" as const, label: "Front" },
                { id: "side" as const, label: "Side" },
                { id: "top" as const, label: "Top" },
              ] as const
            ).map((cam) => (
              <button
                key={cam.id}
                type="button"
                aria-pressed={cameraPreset === cam.id}
                onClick={() => setCameraPreset(cam.id)}
                className={`rounded-lg px-2 py-1 text-[10.5px] font-medium transition ${
                  cameraPreset === cam.id
                    ? "bg-slate-900 text-white"
                    : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                }`}
              >
                {cam.label}
              </button>
            ))}

            <div className="mx-0.5 h-4 w-px bg-slate-200" />

            <button
              type="button"
              aria-label={inspectorOpen ? "Collapse motion panel" : "Expand motion panel"}
              onClick={() => setInspectorOpen((v) => !v)}
              className="grid h-7 w-7 place-items-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
            >
              {inspectorOpen ? (
                <PanelRightClose className="h-4 w-4" aria-hidden="true" />
              ) : (
                <PanelRightOpen className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        {/* Floating Top-Left World Frame & Object Tree Overlay (World -> Arm -> Gripper / Objects) */}
        {(frameTree.worldTree.length > 0 || liveWorldObjects.length > 0) && (
          <div className="pointer-events-none absolute top-16 left-3.5 z-10">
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

        {/* Full-Bleed Real WebGL Three.js 3D Robotics Stage */}
        <WebGLRobotStage
          ariaLabel="3D Robot Kinematic Preview"
          chain={chain}
          maxReachM={archetype === "amr_diff" ? 1.15 : maxReachM}
          activeJoints={activeJoints}
          companionLimbs={companionLimbs}
          basePose2D={archetype === "amr_diff" ? activeBasePose2D : null}
          ghostJoints={selectedStep?.joints ?? null}
          showGhost={showGhost}
          gripperApertureM={activeApertureM}
          cameraPreset={cameraPreset}
          colliding={liveDiag.clearance.colliding || Boolean(crossBranchClearance?.colliding)}
          showDome={showDome}
          showFrames={showFrames}
          frameTree={frameTree}
          liveWorldObjects={liveWorldObjects}
          hiddenFrameIds={hiddenFrameIds}
          selectedFrameId={selectedFrameId}
          trajectoryColorMode={trajectoryColorMode}
          conveyors={previewWorld.conveyors}
          workpieces={previewWorld.workpieces}
          obstacles={scene.obstacles}
          zones={sceneZones}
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

        {/* Bottom Action & Playback Bar + Compact ⚙ Planner Settings & Export Popover */}
        <div className="pointer-events-none absolute right-3.5 bottom-3.5 left-3.5 z-10 flex flex-col gap-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="rounded-xl border border-slate-200/80 bg-white/88 px-2.5 py-1 font-mono text-[10px] text-slate-600 shadow-2xs backdrop-blur-xl">
              {archetype === "amr_diff" ? (
                <>
                  Pose ({activeBasePose2D.x.toFixed(2)}, {activeBasePose2D.y.toFixed(2)}) m · θ=
                  {Math.round((activeBasePose2D.theta * 180) / Math.PI)}° · {sceneZones.length}{" "}
                  zones
                </>
              ) : (
                <>
                  TCP [{activeTargetFrame.id}] ({liveDiag.pose.x.toFixed(2)},{" "}
                  {liveDiag.pose.y.toFixed(2)}, {liveDiag.pose.z.toFixed(2)}) m · μ=
                  {liveDiag.manipulability.toFixed(2)} · clear{" "}
                  {Math.min(liveDiag.clearance.minClearanceMm, liveObstacleClearanceMm).toFixed(0)}{" "}
                  mm
                </>
              )}
            </div>

            {liveExternalState &&
              liveExternalState.last_source === "python_sdk" &&
              liveExternalState.command_revision > 0 && (
                <div
                  role="status"
                  aria-label="Live Python SDK status"
                  className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50/95 px-2.5 py-1 font-mono text-[10px] font-semibold text-emerald-700 shadow-2xs backdrop-blur-xl"
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
                  Python SDK Live
                  {liveExternalState.last_command ? ` · ${liveExternalState.last_command}` : ""}
                </div>
              )}

            {planError && (
              <div
                role="alert"
                className="pointer-events-auto rounded-xl border border-rose-200 bg-rose-50/95 px-3 py-1 text-[10.5px] font-medium text-rose-700 shadow-xs backdrop-blur-md"
              >
                {planError}
              </div>
            )}
          </div>

          <div className="pointer-events-auto relative flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200/90 bg-white/95 px-3 py-2 shadow-[0_12px_36px_rgba(15,23,42,0.08)] backdrop-blur-xl">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => runPlanForSteps(steps, { autoPlay: true })}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-blue-700"
              >
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
                Plan 50 Hz Trajectory
              </button>

              <button
                type="button"
                aria-label="Planner settings and export"
                aria-expanded={settingsOpen}
                onClick={() => setSettingsOpen((v) => !v)}
                className={`grid h-8 w-8 place-items-center rounded-xl border transition ${
                  settingsOpen
                    ? "border-blue-500 bg-blue-50 text-blue-700"
                    : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                }`}
                title="Planner Settings, Python SDK & Episode Export"
              >
                <Settings2 className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {/* Compact Planner Settings & SDK/Episode Export Popover */}
            {settingsOpen && (
              <div
                aria-label="Planner Settings and Export Popover"
                className="absolute bottom-full left-0 z-30 mb-2 w-80 space-y-3 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-2xl"
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[10px] font-semibold tracking-wider text-slate-500 uppercase">
                    Planner Settings &amp; Export
                  </span>
                  {pythonAudit && (
                    <span className="rounded bg-emerald-50 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-emerald-700">
                      Host Signed
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2 font-mono text-[10px]">
                  <label className="flex flex-col gap-1 text-slate-600">
                    Velocity Profile
                    <select
                      aria-label="Motion velocity profile"
                      value={profile}
                      onChange={(e) => setProfile(e.target.value as MotionProfile)}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-slate-900"
                    >
                      <option value="toppra">TOPP-RA</option>
                      <option value="s_curve">S-Curve</option>
                      <option value="smooth">Min-Jerk</option>
                    </select>
                  </label>
                  <label className="flex flex-col gap-1 text-slate-600">
                    Default Space
                    <select
                      aria-label="Default planning space"
                      value={space}
                      onChange={(e) => setSpace(e.target.value as PlanningSpace)}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-slate-900"
                    >
                      <option value="joint">Joint (MoveJ)</option>
                      <option value="cartesian">Linear (MoveL)</option>
                    </select>
                  </label>
                </div>

                <label className="block space-y-1 font-mono text-[10px]">
                  <div className="flex justify-between text-slate-600">
                    <span>Global Speed Cap</span>
                    <span className="font-semibold text-slate-900">
                      {Math.round(maxSpeed * 100)}%
                    </span>
                  </div>
                  <input
                    aria-label="Global speed cap"
                    type="range"
                    min={0.2}
                    max={1.0}
                    step={0.05}
                    value={maxSpeed}
                    onChange={(e) => setMaxSpeed(Number(e.target.value))}
                    className="w-full accent-blue-600"
                  />
                </label>

                <div className="flex items-center justify-between gap-2 text-[10.5px]">
                  <label className="inline-flex items-center gap-1.5 text-slate-700">
                    <input
                      type="checkbox"
                      checked={autoRrtAvoidance}
                      onChange={(e) => setAutoRrtAvoidance(e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600"
                    />
                    BiRRT* Detour
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-slate-700">
                    <input
                      type="checkbox"
                      checked={attachedPayloadCheck}
                      onChange={(e) => setAttachedPayloadCheck(e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600"
                    />
                    Payload Guard
                  </label>
                  <label className="inline-flex items-center gap-1 font-mono text-[10px] text-slate-600">
                    Seed
                    <input
                      type="number"
                      value={plannerSeed}
                      onChange={(e) => setPlannerSeed(Number(e.target.value) || 42)}
                      className="w-12 rounded border border-slate-200 bg-slate-50 px-1 py-0.5 text-slate-900"
                    />
                  </label>
                </div>

                <div className="flex items-center gap-1.5 border-t border-slate-100 pt-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(generatedPython);
                      setCopiedSdk(true);
                      setTimeout(() => setCopiedSdk(false), 1500);
                    }}
                    className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[10.5px] font-semibold text-slate-700 hover:bg-slate-100"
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
                    className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1.5 text-[10.5px] font-semibold text-white hover:bg-blue-600 disabled:bg-slate-200 disabled:text-slate-400"
                  >
                    <Download className="h-3 w-3" aria-hidden="true" />
                    Episode JSON
                  </button>
                </div>
              </div>
            )}

            {planned ? (
              <div className="flex min-w-[190px] flex-1 items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/90 px-2.5 py-1">
                <button
                  type="button"
                  onClick={() => setPlaying((p) => !p)}
                  className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2 py-1 font-mono text-[10px] font-semibold text-white hover:bg-slate-800"
                >
                  {playing ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                  {playing ? "Pause" : "Preview"}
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
                  className="flex-1 accent-blue-600"
                />
                <span className="font-mono text-[10px] text-slate-600 tabular-nums">
                  {(activePoint?.timeS ?? 0).toFixed(2)}s / {planned.durationS.toFixed(2)}s
                </span>
              </div>
            ) : (
              <span className="hidden flex-1 truncate px-2 text-[11px] text-slate-400 sm:inline">
                Use <strong className="font-semibold text-slate-600">HIYELX Cortex</strong> or pick
                a smart routine, then click{" "}
                <strong className="font-semibold text-slate-600">Plan 50 Hz Trajectory</strong>.
              </span>
            )}

            {onSendToSimulation && (
              <button
                type="button"
                onClick={handleSendToSimulation}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-emerald-600"
              >
                Send to 3D Simulation
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* RIGHT PANE: CLEAN 3-TAB INSPECTOR (STEP · CORTEX · SCENE) */}
      {inspectorOpen && (
        <MotionContextInspector
          activeTab={inspectorTab}
          onChangeTab={setInspectorTab}
          archetype={archetype}
          chain={chain}
          maxReachM={maxReachM}
          selection={selection}
          selectedStep={selectedStep}
          selectedObstacle={selectedObstacle}
          activeJoints={activeJoints}
          activeApertureM={activeApertureM}
          maxGripM={maxGripM}
          targetPos={targetPos}
          targetRpy={targetRpy}
          orientationLocked={orientationLocked}
          lastIkMeta={lastIkMeta}
          activeBasePose2D={activeBasePose2D}
          activeObjectId={activeObjectId}
          scene={scene}
          cortexPrompt={cortexPrompt}
          cortexResult={cortexResult}
          onChangeScene={(next) => updateScene(() => next)}
          onUpdateStep={handleUpdateStep}
          onUpdateObstacle={handleUpdateObstacle}
          onRemoveObstacle={handleRemoveObstacle}
          onBackToStep={() => {
            if (steps[0]) {
              setSelection({ kind: "step", id: steps[0].id });
            }
          }}
          onSolveTargetPos={handleSolveGizmo}
          onSolveTargetRpy={handleSolveTargetRpy}
          onToggleOrientationLock={(locked) => {
            setOrientationLocked(locked);
            solvePoseTarget(targetPos, targetRpy, locked);
          }}
          onNudgeTarget={handleNudgeGizmo}
          onNudgeToolFrame={handleNudgeToolFrame}
          onInsertToolApproachStep={handleInsertToolApproachStep}
          onJogJoint={handleJogJoint}
          onChangeGripperAperture={setGripperApertureM}
          onPlanAmrGoal2D={handlePlanAmrGoal2D}
          onAimGimbalAtPoint={handleAimGimbalAtPoint}
          onChangeCortexPrompt={setCortexPrompt}
          onCompileCortex={handleCompileCortex}
          onAddMissingCortexEntity={handleAddMissingCortexEntity}
        />
      )}
    </section>
  );
}
