import { useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Pause,
  Play,
} from "lucide-react";
import type { StudioApiClient } from "@hiyelx/api-client";
import type { RobotConfig } from "@hiyelx/config-engine";
import {
  DEFAULT_CONTROL_TUNING,
  PRESET_KINEMATIC_CHAINS,
  SAMPLE_MOTION_ROUTES,
  analyzePose,
  buildIntermediateViaStep,
  buildKinematicChainFromRobotConfig,
  buildPolicyEpisodeExport,
  computeCrossBranchClearance,
  computeObstacleClearanceMm,
  computeToolRelativeTarget,
  extractKinematicGroupsFromRobotConfig,
  generateMotionPythonCode,
  generatePickAndPlaceSequence,
  generateSampleMotionRoute,
  getChainMaxReachM,
  getDefaultJointPositions,
  getNamedPosePresets,
  getPresetKinematicChain,
  planTaskSequence,
  solveFk,
  solveIk,
  type JointPositions,
  type KinematicChainSpec,
  type KinematicGroupChain,
  type MotionAnalysisReport,
  type MotionProfile,
  type MotionTaskStep,
  type NamedPosePreset,
  type PlannedTrajectory,
  type PlanningSpace,
  type SampleMotionRouteId,
  type SceneObject,
  type WorkspaceObstacle,
} from "@hiyelx/kinematics-engine";
import { StatusBadge } from "@hiyelx/ui";
import {
  WebGLRobotStage,
  type StageCameraPreset,
  type TrajectoryColorMode,
} from "../simulation/WebGLRobotStage.tsx";
import {
  createDefaultSharedScene,
  evaluateDynamicWorld,
  type SharedMotionHandoff,
  type SharedSimulationScene,
  type SimObstacleSpec,
} from "../simulation/sceneTypes.ts";
import {
  MotionContextInspector,
  type MotionInspectorTab,
  type PhasePlanePaths,
  type ProfileComparisonRow,
  type PythonMotionAudit,
} from "./MotionContextInspector.tsx";
import {
  MotionProgramSidebar,
  type MotionSelection,
} from "./MotionProgramSidebar.tsx";

function createInitialStep(chain: KinematicChainSpec, joints: JointPositions): MotionTaskStep {
  return {
    id: "step-1",
    name: "Home",
    joints: { ...joints },
    action: "move",
    gripperApertureM: chain.gripper?.maxApertureM ?? 0.06,
    dwellS: 0,
    blendRadiusM: 0,
    speedScale: 0.85,
    space: "joint",
    targetObjectId: null,
  };
}

export function KinematicsLabView({
  initialTemplate,
  robotConfig = null,
  robotYaml = "",
  apiClient = null,
  configRevision = 0,
  sharedScene: externalScene,
  onChangeSharedScene,
  onOpenBuilderEnvironment,
  onSendToSimulation,
}: {
  readonly initialTemplate: string | null | undefined;
  readonly robotConfig?: RobotConfig | null;
  readonly robotYaml?: string;
  readonly apiClient?: StudioApiClient | null;
  readonly configRevision?: number;
  readonly sharedScene?: SharedSimulationScene;
  readonly onChangeSharedScene?: (next: SharedSimulationScene) => void;
  readonly onOpenBuilderEnvironment?: () => void;
  readonly onSendToSimulation?: (handoff: SharedMotionHandoff) => void;
}) {
  const robotGroups = useMemo<readonly KinematicGroupChain[]>(
    () => extractKinematicGroupsFromRobotConfig(robotConfig),
    [robotConfig],
  );
  const isMultiLimb = robotGroups.length > 1;
  const activeYamlChain = useMemo(
    () => (isMultiLimb ? (robotGroups[0]?.chain ?? null) : buildKinematicChainFromRobotConfig(robotConfig)),
    [isMultiLimb, robotGroups, robotConfig],
  );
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
        : activeYamlChain
          ? JSON.stringify({
              id: activeYamlChain.id,
              label: activeYamlChain.label,
              joints: activeYamlChain.joints,
              gripper: activeYamlChain.gripper,
            })
          : null,
    [isMultiLimb, robotGroups, activeYamlChain],
  );
  const availableChains = useMemo<readonly KinematicChainSpec[]>(() => {
    const presets = Object.values(PRESET_KINEMATIC_CHAINS);
    if (isMultiLimb) {
      return [...robotGroups.map((g) => g.chain), ...presets];
    }
    return activeYamlChain ? [activeYamlChain, ...presets] : presets;
  }, [isMultiLimb, robotGroups, activeYamlChain]);

  const [chainId, setChainId] = useState<string>(() =>
    activeYamlChain ? activeYamlChain.id : getPresetKinematicChain(initialTemplate).id,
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

  // Immediately synchronize Motion Lab whenever the active robot.yaml / hiyelx.yaml changes or is Saved
  useEffect(() => {
    if (isMultiLimb) {
      const fresh: Record<string, Record<string, number>> = {};
      for (const grp of robotGroups) {
        fresh[grp.groupId] = getDefaultJointPositions(grp.chain);
      }
      setSavedGroupJoints(fresh);
      if (robotGroups[0]) {
        handleSwitchChainBySpec(robotGroups[0].chain, fresh[robotGroups[0].groupId]);
      }
    } else if (activeYamlChain) {
      setSavedGroupJoints({});
      handleSwitchChainBySpec(activeYamlChain);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeYamlFingerprint, configRevision]);

  const chain: KinematicChainSpec = useMemo(
    () => availableChains.find((c) => c.id === chainId) ?? availableChains[0]!,
    [availableChains, chainId],
  );
  const activeLimbGroup = useMemo<KinematicGroupChain | null>(
    () => (isMultiLimb ? (robotGroups.find((g) => g.chain.id === chain.id) ?? null) : null),
    [isMultiLimb, robotGroups, chain.id],
  );
  const maxReachM = useMemo(() => getChainMaxReachM(chain), [chain]);

  // Shared 3D cell state (falls back cleanly to local state if rendered standalone)
  const [fallbackScene, setFallbackScene] = useState<SharedSimulationScene>(() =>
    createDefaultSharedScene(maxReachM),
  );
  const scene = externalScene ?? fallbackScene;
  const updateScene = (updater: (prev: SharedSimulationScene) => SharedSimulationScene) => {
    const next = updater(scene);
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

  const initialPose = useMemo(() => solveFk(chain, joints), [chain, joints]);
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

  // Pure Motion Program Sequence & Contextual Selection
  const [steps, setSteps] = useState<readonly MotionTaskStep[]>(() => [
    createInitialStep(chain, getDefaultJointPositions(chain)),
  ]);
  const [selection, setSelection] = useState<MotionSelection>({ kind: "step", id: "step-1" });
  const [activeSampleRouteId, setActiveSampleRouteId] = useState<SampleMotionRouteId | null>(null);
  const [activeObjectId, setActiveObjectId] = useState<string>(
    () => scene.workpieces[0]?.id ?? "part-1",
  );

  // Planner Parameters (6-Stage Hybrid Pipeline — Isolated in Solver Tab)
  const [profile, setProfile] = useState<MotionProfile>("s_curve");
  const [space, setSpace] = useState<PlanningSpace>("joint");
  const [maxSpeed, setMaxSpeed] = useState<number>(0.65);
  const [autoRrtAvoidance, setAutoRrtAvoidance] = useState<boolean>(true);
  const [plannerSeed, setPlannerSeed] = useState<number>(42);
  const [attachedPayloadCheck, setAttachedPayloadCheck] = useState<boolean>(true);
  const [planned, setPlanned] = useState<PlannedTrajectory | null>(null);
  const [report, setReport] = useState<MotionAnalysisReport | null>(null);
  const [planError, setPlanError] = useState<string | null>(null);

  // Physical-AI Policy Episode Tag
  const [taskInstruction, setTaskInstruction] = useState<string>(
    "Pick the workpiece from the infeed conveyor and place it onto the drop pallet.",
  );

  // 50 Hz Trajectory Preview Scrubber
  const [scrubIndex, setScrubIndex] = useState<number>(0);
  const [playing, setPlaying] = useState<boolean>(false);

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

  const activeApertureM = activePoint?.gripperApertureM ?? gripperApertureM;
  const activeGraspedId = activePoint?.graspedObjectId ?? null;

  const hasReleasedObject = useMemo(() => {
    if (!planned || !activePoint) return false;
    for (let i = 0; i <= Math.min(scrubIndex, planned.points.length - 1); i += 1) {
      if (planned.points[i]?.stepAction === "release") return true;
    }
    return false;
  }, [planned, activePoint, scrubIndex]);

  const plannerObstacles: readonly WorkspaceObstacle[] = useMemo(
    () =>
      scene.obstacles.map((obs) => ({
        id: obs.id,
        name: obs.label,
        position: [obs.x, obs.y, obs.z] as const,
        radiusM: obs.sizeM * 0.55,
      })),
    [scene.obstacles],
  );

  const liveDiag = useMemo(() => analyzePose(chain, activeJoints), [chain, activeJoints]);
  const crossBranchClearance = useMemo(() => {
    if (!isMultiLimb || !activeLimbGroup) return null;
    const limbs = robotGroups.map((grp) => ({
      groupId: grp.groupId,
      label: grp.label,
      chain: grp.chain,
      joints:
        grp.groupId === activeLimbGroup.groupId
          ? activeJoints
          : (savedGroupJoints[grp.groupId] ?? getDefaultJointPositions(grp.chain)),
    }));
    return computeCrossBranchClearance(limbs);
  }, [isMultiLimb, activeLimbGroup, robotGroups, activeJoints, savedGroupJoints]);
  const liveObstacleClearanceMm = useMemo(
    () => computeObstacleClearanceMm(chain, activeJoints, plannerObstacles),
    [chain, activeJoints, plannerObstacles],
  );

  const previewWorld = useMemo(() => {
    const placed = new Set<string>();
    if (hasReleasedObject && activeObjectId) {
      placed.add(activeObjectId);
    }
    return evaluateDynamicWorld(0, scene, {
      graspedPartId: activeGraspedId,
      eeWorld: [liveDiag.pose.x, liveDiag.pose.y, liveDiag.pose.z],
      placedPartIds: placed,
    });
  }, [scene, activeGraspedId, hasReleasedObject, activeObjectId, liveDiag.pose]);

  const selectedStepId =
    selection.kind === "step" ? selection.id : (steps[0]?.id ?? "step-1");
  const selectedStep =
    steps.find((s) => s.id === selectedStepId) ?? steps[0] ?? null;
  const selectedObstacle =
    selection.kind === "obstacle"
      ? (scene.obstacles.find((o) => o.id === selection.id) ?? null)
      : null;

  function handleSwitchChainBySpec(
    nextChain: KinematicChainSpec,
    initialJointOverride?: Record<string, number>,
  ) {
    const defaults = initialJointOverride
      ? { ...initialJointOverride }
      : getDefaultJointPositions(nextChain);
    const fk = solveFk(nextChain, defaults);
    const firstStep = createInitialStep(nextChain, defaults);
    setChainId(nextChain.id);
    setJoints(defaults);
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

  function handleSwitchChain(nextId: string) {
    const nextGroup = isMultiLimb
      ? (robotGroups.find((g) => g.chain.id === nextId) ?? null)
      : null;
    if (nextGroup) {
      handleSelectLimbGroup(nextGroup);
      return;
    }
    const nextChain =
      availableChains.find((c) => c.id === nextId) ?? getPresetKinematicChain(nextId);
    handleSwitchChainBySpec(nextChain);
  }

  function handleSelectLimbGroup(nextGroup: KinematicGroupChain) {
    if (activeLimbGroup && activeLimbGroup.groupId === nextGroup.groupId) return;
    if (activeLimbGroup) {
      setSavedGroupJoints((prev) => ({
        ...prev,
        [activeLimbGroup.groupId]: { ...joints },
      }));
    }
    const restored =
      savedGroupJoints[nextGroup.groupId] ?? getDefaultJointPositions(nextGroup.chain);
    handleSwitchChainBySpec(nextGroup.chain, restored);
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
      chain,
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
    const shifted = computeToolRelativeTarget(chain, activeJoints, deltaVec);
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
    const offsetM = -(offsetMm / 1000);
    const approachPose = computeToolRelativeTarget(chain, refStep.joints, [0, 0, offsetM]);
    const ik = solveIk(chain, approachPose, refStep.joints, { avoidCollision: true });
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
    setTargetPos({
      x: Number(approachPose.x.toFixed(3)),
      y: Number(approachPose.y.toFixed(3)),
      z: Number(approachPose.z.toFixed(3)),
    });
    setTargetRpy({
      roll: Number(approachPose.roll.toFixed(4)),
      pitch: Number(approachPose.pitch.toFixed(4)),
      yaw: Number(approachPose.yaw.toFixed(4)),
    });
    setPlanned(null);
    setReport(null);
    setPythonAudit(null);
  }

  function handleApplyNamedPose(preset: NamedPosePreset) {
    setPlaying(false);
    setPlanned(null);
    setReport(null);
    setPythonAudit(null);
    setJoints({ ...preset.joints });
    const fk = solveFk(chain, preset.joints);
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
    setPythonAudit(null);
    const next = { ...joints, [name]: valueRad };
    setJoints(next);
    const fk = solveFk(chain, next);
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
    const diag = analyzePose(chain, next);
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
    setActiveSampleRouteId(null);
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

  function handleAddPlanningObstacle() {
    const nextIdx = scene.obstacles.length + 1;
    const newId = `obs-${Date.now().toString(36)}-${nextIdx}`;
    updateScene((prev) => ({
      ...prev,
      obstacles: [
        ...prev.obstacles,
        {
          id: newId,
          label: `Obstacle #${nextIdx}`,
          x: Number((0.02 + ((nextIdx % 3) - 1) * 0.1).toFixed(2)),
          y: Number((0.14 - (nextIdx % 2) * 0.22).toFixed(2)),
          z: 0.2,
          sizeM: 0.095,
        },
      ],
    }));
    setSelection({ kind: "obstacle", id: newId });
    setInspectorTab("step");
  }

  function runPlanForSteps(
    sequence: readonly MotionTaskStep[],
    overrides?: { readonly profile?: MotionProfile; readonly space?: PlanningSpace },
  ): {
    readonly trajectory: PlannedTrajectory;
    readonly report: MotionAnalysisReport;
  } | null {
    setPlaying(false);
    const targetWp = scene.workpieces.find((w) => w.id === activeObjectId) ?? scene.workpieces[0];
    const outcome = planTaskSequence(chain, sequence, {
      profile: overrides?.profile ?? profile,
      defaultSpace: overrides?.space ?? space,
      maxSpeed,
      maxJerkScale: 0.85,
      dtS: 0.02,
      avoidCollision: true,
      obstacles: plannerObstacles,
      autoRrtAvoidance,
      seed: plannerSeed,
      enableChompSmoothing: true,
      attachedPayload:
        attachedPayloadCheck && targetWp
          ? { name: targetWp.name, radiusM: targetWp.sizeM * 0.5, offsetZM: -targetWp.sizeM * 0.55 }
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

    // When connected to local StudioHost, asynchronously verify & sign with Python HiyelxMotionService
    if (apiClient && sequence.length >= 2) {
      const effectiveProfile = overrides?.profile ?? profile;
      void apiClient
        .planMotionInHost({
          ...(robotYaml.trim() ? { robot_yaml: robotYaml } : { template: chain.id }),
          profile: effectiveProfile,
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
          // Offline / standalone mode continues seamlessly with deterministic TS engine
        });
    } else {
      setPythonAudit(null);
    }

    return { trajectory: outcome.trajectory, report: outcome.report };
  }

  function handlePlanTrajectory() {
    runPlanForSteps(steps);
  }

  function buildTargetSceneObject(): SceneObject | null {
    const wpState =
      previewWorld.workpieces.find((w) => w.spec.id === activeObjectId) ??
      previewWorld.workpieces[0];
    if (!wpState) return null;
    return {
      id: wpState.spec.id,
      name: wpState.spec.name,
      shape: wpState.spec.shape === "cylinder" ? "cylinder" : "cube",
      position: wpState.worldPos,
      sizeM: wpState.spec.sizeM,
      massKg: wpState.spec.massKg,
      color: wpState.spec.color,
    };
  }

  function handleApplySampleRoute(routeId: SampleMotionRouteId) {
    const spec = SAMPLE_MOTION_ROUTES.find((r) => r.id === routeId);
    const homeQ = getDefaultJointPositions(chain);
    const targetObj = buildTargetSceneObject();
    const generated = generateSampleMotionRoute(chain, routeId, {
      homeJoints: homeQ,
      targetObject: targetObj,
      dropZone: scene.dropZone,
    });
    const nextProfile = spec?.recommendedProfile ?? profile;
    const nextSpace = spec?.recommendedSpace ?? space;
    setActiveSampleRouteId(routeId);
    setProfile(nextProfile);
    setSpace(nextSpace);
    setSteps(generated);
    setSelection({ kind: "step", id: generated[1]?.id ?? generated[0]!.id });
    runPlanForSteps(generated, { profile: nextProfile, space: nextSpace });
  }

  function handleAutoGeneratePickAndPlace(): {
    readonly sequence: readonly MotionTaskStep[];
    readonly result: {
      readonly trajectory: PlannedTrajectory;
      readonly report: MotionAnalysisReport;
    } | null;
  } {
    const targetObj = buildTargetSceneObject();
    if (!targetObj) return { sequence: steps, result: null };
    const homeQ = getDefaultJointPositions(chain);
    const generated = generatePickAndPlaceSequence(chain, homeQ, targetObj, scene.dropZone);
    setSteps(generated);
    setSelection({ kind: "step", id: generated[2]?.id ?? generated[0]!.id });
    setInspectorTab("step");
    const result = runPlanForSteps(generated);
    return { sequence: generated, result };
  }

  function handleSendToSimulation() {
    if (!onSendToSimulation) return;
    let traj = planned;
    let rep = report;
    let finalSteps = steps;
    if (!traj || !rep) {
      if (steps.length < 2) {
        const auto = handleAutoGeneratePickAndPlace();
        finalSteps = auto.sequence;
        traj = auto.result?.trajectory ?? null;
        rep = auto.result?.report ?? null;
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
      taskInstruction,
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

  const profileComparison: readonly ProfileComparisonRow[] | null = useMemo(() => {
    if (!planned || steps.length < 2) return null;
    const profiles: readonly { readonly id: MotionProfile; readonly label: string }[] = [
      { id: "toppra", label: "TOPP-RA" },
      { id: "s_curve", label: "S-Curve" },
      { id: "smooth", label: "Min-Jerk" },
    ];
    return profiles
      .map((item) => {
        const res = planTaskSequence(chain, steps, {
          profile: item.id,
          defaultSpace: space,
          maxSpeed,
          maxJerkScale: 0.85,
          dtS: 0.02,
          avoidCollision: true,
          obstacles: plannerObstacles,
          autoRrtAvoidance,
          seed: plannerSeed,
          enableChompSmoothing: true,
        });
        if (!res.ok) return null;
        return {
          id: item.id,
          label: item.label,
          durationS: res.trajectory.durationS,
          peakTorquePct: Math.round(res.report.peakTorqueRatio * 100),
          passed: res.report.passed,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [autoRrtAvoidance, chain, maxSpeed, planned, plannerObstacles, plannerSeed, space, steps]);

  const collisionPoint: readonly [number, number, number] | null = useMemo(() => {
    if (liveDiag.clearance.colliding || liveObstacleClearanceMm < 15) {
      return [liveDiag.pose.x, liveDiag.pose.y, liveDiag.pose.z] as const;
    }
    return null;
  }, [liveDiag.clearance.colliding, liveDiag.pose, liveObstacleClearanceMm]);

  const phasePlanePaths: PhasePlanePaths | null = useMemo(() => {
    const samples = planned?.plannerMeta?.phasePlane;
    if (!samples || samples.length < 2) return null;
    const width = 280;
    const height = 68;
    const maxVal = Math.max(
      0.5,
      ...samples.map((p) => Math.max(p.sDotLimit, p.sDotOptimal, p.sDotBaseline)),
    );
    const toPath = (
      getter: (p: {
        readonly sDotLimit: number;
        readonly sDotOptimal: number;
        readonly sDotBaseline: number;
      }) => number,
    ) =>
      samples
        .map((pt, idx) => {
          const x = pt.s * width;
          const y = height - 6 - (Math.min(maxVal, getter(pt)) / maxVal) * (height - 12);
          return `${idx === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
        })
        .join(" ");
    return {
      limitPath: toPath((p) => p.sDotLimit),
      optimalPath: toPath((p) => p.sDotOptimal),
      baselinePath: toPath((p) => p.sDotBaseline),
    };
  }, [planned]);

  const velSeries = planned ? planned.points.map((p) => p.velocities[0] ?? 0) : [];
  const jerkSeries = planned ? planned.points.map((p) => p.jerks[0] ?? 0) : [];
  const manipSeries = planned ? planned.points.map((p) => p.manipulability) : [];
  const cursorX =
    planned && planned.points.length > 1 ? (scrubIndex / (planned.points.length - 1)) * 120 : 0;

  const maxGripM = chain.gripper?.maxApertureM ?? 0.08;
  const policyObsDim = chain.joints.length * 2 + 6 + 1;
  const policyActDim = chain.joints.length + 1;

  return (
    <section
      aria-label="Kinematics and Motion Laboratory"
      className="flex min-h-0 flex-1 overflow-hidden bg-[#eef3f9] text-xs text-slate-900"
    >
      {/* LEFT PANE: MOTION PROGRAM TREE, TEMPLATES & SAFETY ZONES */}
      {programSidebarOpen && (
        <MotionProgramSidebar
          steps={steps}
          selection={selection}
          scene={scene}
          activeObjectId={activeObjectId}
          activeSampleRouteId={activeSampleRouteId}
          namedPoses={namedPoses}
          onApplyNamedPose={handleApplyNamedPose}
          onSelectStep={handleSelectStep}
          onSelectObstacle={handleSelectObstacle}
          onRecordStep={handleRecordWaypoint}
          onInsertViaAfter={handleInsertViaAfter}
          onMoveStepOrder={handleMoveStepOrder}
          onDeleteStep={handleDeleteStep}
          onResetProgram={handleResetProgram}
          onAutoPickAndPlace={() => {
            handleAutoGeneratePickAndPlace();
          }}
          onApplySampleRoute={handleApplySampleRoute}
          onChangeActiveObjectId={setActiveObjectId}
          onAddObstacle={handleAddPlanningObstacle}
          onRemoveObstacle={handleRemoveObstacle}
          {...(onOpenBuilderEnvironment ? { onOpenBuilderEnvironment } : {})}
        />
      )}

      {/* CENTER PANE: CLEAN 3D MOTION VIEWPORT + UNIFIED SLIM HEADER & MINIMAL PLAYBACK BAR */}
      <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
        {/* Single Unified Slim Top Viewport Toolbar */}
        <div className="pointer-events-none absolute top-3.5 right-3.5 left-3.5 z-10 flex flex-wrap items-center justify-between gap-2">
          {/* Left Group: Program Toggle + Model Selector + Status */}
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

            <select
              aria-label="Select kinematic model"
              value={chain.id}
              onChange={(event) => handleSwitchChain(event.target.value)}
              className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-[10.5px] font-medium text-slate-800 outline-none hover:border-slate-300"
            >
              {availableChains.map((spec) => (
                <option key={spec.id} value={spec.id}>
                  {spec.label}
                </option>
              ))}
            </select>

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
                title={
                  crossBranchClearance.closestPair
                    ? `Closest limbs: ${crossBranchClearance.closestPair[0]} ↔ ${crossBranchClearance.closestPair[1]}`
                    : "Cross-branch limb clearance"
                }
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

            <button
              type="button"
              onClick={() => {
                if (report) {
                  setInspectorOpen(true);
                  setInspectorTab("inspect");
                }
              }}
              className="rounded-full transition hover:opacity-85"
              title={report ? "Open Pre-Flight inspection" : "Live IK status"}
            >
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
                    : lastIkMeta.reachable
                      ? `IK · ${lastIkMeta.solveTimeMs.toFixed(1)} ms`
                      : "Unreachable"}
              </StatusBadge>
            </button>
          </div>

          {/* Right Group: TF / Reach + Camera Presets + Inspector Toggle */}
          <div className="pointer-events-auto flex items-center gap-1.5 rounded-2xl border border-slate-200/90 bg-white/92 p-1 shadow-xs backdrop-blur-xl">
            <button
              type="button"
              aria-pressed={showFrames}
              onClick={() => setShowFrames((v) => !v)}
              title="Toggle Joint & TCP Coordinate Frames"
              className={`rounded-lg px-2 py-1 font-mono text-[10px] font-semibold transition ${
                showFrames
                  ? "bg-blue-600 text-white"
                  : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              }`}
            >
              TF
            </button>
            <button
              type="button"
              aria-pressed={showDome}
              onClick={() => setShowDome((v) => !v)}
              title="Toggle Workspace Reach Envelope"
              className={`rounded-lg px-2 py-1 font-mono text-[10px] font-semibold transition ${
                showDome
                  ? "bg-slate-900 text-white"
                  : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              }`}
            >
              Reach
            </button>
            <button
              type="button"
              aria-pressed={showGhost}
              onClick={() => setShowGhost((v) => !v)}
              title="Toggle Ghost Target Robot Silhouette"
              className={`rounded-lg px-2 py-1 font-mono text-[10px] font-semibold transition ${
                showGhost
                  ? "bg-sky-600 text-white"
                  : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              }`}
            >
              Ghost
            </button>

            <div className="mx-0.5 h-4 w-px bg-slate-200" />

            <select
              aria-label="Trajectory color mode"
              value={trajectoryColorMode}
              onChange={(e) => setTrajectoryColorMode(e.target.value as TrajectoryColorMode)}
              title="Color 3D trajectory by safety risk, speed, or action"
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

        {/* Full-Bleed Real WebGL Three.js 3D Robotics Stage */}
        <WebGLRobotStage
          ariaLabel="3D Robot Kinematic Preview"
          chain={chain}
          maxReachM={maxReachM}
          activeJoints={activeJoints}
          ghostJoints={selectedStep?.joints ?? null}
          showGhost={showGhost}
          gripperApertureM={activeApertureM}
          cameraPreset={cameraPreset}
          colliding={liveDiag.clearance.colliding || Boolean(crossBranchClearance?.colliding)}
          showDome={showDome}
          showFrames={showFrames}
          trajectoryColorMode={trajectoryColorMode}
          conveyors={previewWorld.conveyors}
          workpieces={previewWorld.workpieces}
          obstacles={scene.obstacles}
          dropZone={scene.dropZone}
          planned={planned}
          steps={steps}
          selectedStepId={selectedStepId}
          targetPos={targetPos}
          targetRpy={targetRpy}
          targetReachable={lastIkMeta.reachable}
          selectedWorkpieceId={activeObjectId}
          collisionPoint={collisionPoint}
        />

        {/* Minimal Bottom Action & Playback Bar (Plan · Preview Scrubber · Send to Simulation) */}
        <div className="pointer-events-none absolute right-3.5 bottom-3.5 left-3.5 z-10 flex flex-col gap-1.5">
          {/* Subtle single-line TCP Telemetry & Plan Error Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="rounded-xl border border-slate-200/80 bg-white/88 px-2.5 py-1 font-mono text-[10px] text-slate-600 shadow-2xs backdrop-blur-xl">
              TCP ({liveDiag.pose.x.toFixed(2)}, {liveDiag.pose.y.toFixed(2)},{" "}
              {liveDiag.pose.z.toFixed(2)}) m · μ={liveDiag.manipulability.toFixed(2)} · clear{" "}
              {Math.min(liveDiag.clearance.minClearanceMm, liveObstacleClearanceMm).toFixed(0)} mm
            </div>

            {planError && (
              <div
                role="alert"
                className="pointer-events-auto rounded-xl border border-rose-200 bg-rose-50/95 px-3 py-1 text-[10.5px] font-medium text-rose-700 shadow-xs backdrop-blur-md"
              >
                {planError}
              </div>
            )}
          </div>

          <div className="pointer-events-auto flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-slate-200/90 bg-white/95 px-3 py-2 shadow-[0_12px_36px_rgba(15,23,42,0.08)] backdrop-blur-xl">
            <button
              type="button"
              onClick={handlePlanTrajectory}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-blue-700"
            >
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
              Plan 50 Hz Trajectory
            </button>

            {planned ? (
              <div className="flex min-w-[200px] flex-1 items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/90 px-2.5 py-1">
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
                Add waypoints or pick a template on the left, then click{" "}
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

      {/* RIGHT PANE: CONTEXTUAL MOTION INSPECTOR (STEP/ZONE · SOLVER · INSPECT & SDK) */}
      {inspectorOpen && (
        <MotionContextInspector
          activeTab={inspectorTab}
          onChangeTab={setInspectorTab}
          chain={chain}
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
          pythonAudit={pythonAudit}
          activeObjectId={activeObjectId}
          profile={profile}
          space={space}
          maxSpeed={maxSpeed}
          autoRrtAvoidance={autoRrtAvoidance}
          plannerSeed={plannerSeed}
          attachedPayloadCheck={attachedPayloadCheck}
          planned={planned}
          report={report}
          velSeries={velSeries}
          jerkSeries={jerkSeries}
          manipSeries={manipSeries}
          cursorX={cursorX}
          phasePlanePaths={phasePlanePaths}
          profileComparison={profileComparison}
          generatedPython={generatedPython}
          taskInstruction={taskInstruction}
          policyObsDim={policyObsDim}
          policyActDim={policyActDim}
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
          onChangeProfile={setProfile}
          onChangeSpace={setSpace}
          onChangeMaxSpeed={setMaxSpeed}
          onChangeAutoRrt={setAutoRrtAvoidance}
          onChangePlannerSeed={setPlannerSeed}
          onChangeAttachedPayloadCheck={setAttachedPayloadCheck}
          onChangeTaskInstruction={setTaskInstruction}
          onExportEpisodeJson={handleExportEpisodeJson}
        />
      )}
    </section>
  );
}
