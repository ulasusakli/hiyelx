import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Bot,
  Box,
  CheckCircle2,
  Code2,
  Download,
  GitCommitHorizontal,
  PanelRightClose,
  PanelRightOpen,
  Pause,
  Play,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sliders,
  Sparkles,
  Trash2,
} from "lucide-react";
import type { RobotConfig } from "@hiyelx/config-engine";
import {
  DEFAULT_CONTROL_TUNING,
  PRESET_KINEMATIC_CHAINS,
  SAMPLE_MOTION_ROUTES,
  analyzePose,
  buildIntermediateViaStep,
  buildKinematicChainFromRobotConfig,
  buildPolicyEpisodeExport,
  computeObstacleClearanceMm,
  generateMotionPythonCode,
  generatePickAndPlaceSequence,
  generateSampleMotionRoute,
  getChainMaxReachM,
  getDefaultJointPositions,
  getPresetKinematicChain,
  planTaskSequence,
  simulateClosedLoopControl,
  solveFk,
  solveIk,
  type ControlArchitecture,
  type ControlTuningParams,
  type GateStatus,
  type JointPositions,
  type KinematicChainSpec,
  type MotionAnalysisReport,
  type MotionProfile,
  type MotionStepAction,
  type MotionTaskStep,
  type PlannedTrajectory,
  type PlanningSpace,
  type SampleMotionRouteId,
  type SceneObject,
  type WorkspaceObstacle,
} from "@hiyelx/kinematics-engine";
import { StatusBadge } from "@hiyelx/ui";
import { WorkingEnvironmentPanel } from "../configuration/WorkingEnvironmentPanel.tsx";
import {
  WebGLRobotStage,
  type StageCameraPreset,
} from "../simulation/WebGLRobotStage.tsx";
import {
  createDefaultSharedScene,
  evaluateDynamicWorld,
  type SharedMotionHandoff,
  type SharedSimulationScene,
} from "../simulation/sceneTypes.ts";

type InspectorTab = "planner" | "environment" | "control" | "ai";

const STEP_ACTIONS: readonly {
  readonly id: MotionStepAction;
  readonly label: string;
  readonly pill: string;
}[] = [
  { id: "move", label: "Move", pill: "border-blue-200 bg-blue-50 text-blue-700" },
  { id: "approach", label: "Approach", pill: "border-sky-200 bg-sky-50 text-sky-700" },
  { id: "grasp", label: "Grasp", pill: "border-amber-200 bg-amber-50 text-amber-800" },
  { id: "release", label: "Release", pill: "border-emerald-200 bg-emerald-50 text-emerald-700" },
  { id: "retract", label: "Retract", pill: "border-violet-200 bg-violet-50 text-violet-700" },
  { id: "dwell", label: "Dwell", pill: "border-slate-200 bg-slate-100 text-slate-700" },
];

const CONTROL_ARCH_META: Record<
  ControlArchitecture,
  { readonly title: string; readonly formula: string }
> = {
  computed_torque: {
    title: "Computed Torque (Inverse Dynamics)",
    formula: "τ = M(q)(q̈_d + Kp·e + Kd·ė) + C(q,q̇)q̇ + G(q)",
  },
  pid_ff: {
    title: "PID + Velocity/Accel Feedforward",
    formula: "τ = Kp·e + Ki∫e dt + Kd·ė + J·q̈_d + b·q̇_d + G(q)",
  },
  impedance: {
    title: "Compliant Joint Impedance",
    formula: "τ = K_stiff(q_d − q) + D_damp(q̇_d − q̇) + G(q)",
  },
  mpc_preview: {
    title: "Receding-Horizon MPC Preview",
    formula: "min Σ(eᵀQe + uᵀRu) s.t. |τ| ≤ τ_max (60 ms lookahead)",
  },
};

function buildCurvePath(values: readonly number[], width: number, height: number, signed = true): string {
  if (values.length === 0) return "";
  const maxAbs = Math.max(1e-3, ...values.map((v) => Math.abs(v)));
  return values
    .map((val, idx) => {
      const x = values.length === 1 ? width / 2 : (idx / (values.length - 1)) * width;
      const y = signed
        ? height / 2 - (val / maxAbs) * (height * 0.42)
        : height - 5 - (Math.max(0, val) / maxAbs) * (height - 10);
      return `${idx === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
}

function buildOverlayPaths(
  refVals: readonly number[],
  actVals: readonly number[],
  width: number,
  height: number,
): { readonly refPath: string; readonly actPath: string } {
  if (refVals.length === 0) return { refPath: "", actPath: "" };
  const all = [...refVals, ...actVals];
  const min = Math.min(...all);
  const max = Math.max(...all);
  const span = Math.max(1e-3, max - min);
  const toPath = (vals: readonly number[]) =>
    vals
      .map((val, idx) => {
        const x = vals.length === 1 ? width / 2 : (idx / (vals.length - 1)) * width;
        const y = height - 8 - ((val - min) / span) * (height - 16);
        return `${idx === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(" ");
  return { refPath: toPath(refVals), actPath: toPath(actVals) };
}

function gateToneClass(status: GateStatus): string {
  if (status === "pass") return "text-emerald-600";
  if (status === "warn") return "text-amber-600";
  return "text-rose-600";
}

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
  configRevision = 0,
  sharedScene: externalScene,
  onChangeSharedScene,
  favoriteTemplateIds = [],
  onToggleFavoriteTemplate,
  onSendToSimulation,
}: {
  readonly initialTemplate: string | null | undefined;
  readonly robotConfig?: RobotConfig | null;
  readonly configRevision?: number;
  readonly sharedScene?: SharedSimulationScene;
  readonly onChangeSharedScene?: (next: SharedSimulationScene) => void;
  readonly favoriteTemplateIds?: readonly string[];
  readonly onToggleFavoriteTemplate?: (templateId: string) => void;
  readonly onSendToSimulation?: (handoff: SharedMotionHandoff) => void;
}) {
  const activeYamlChain = useMemo(
    () => buildKinematicChainFromRobotConfig(robotConfig),
    [robotConfig],
  );
  const activeYamlFingerprint = useMemo(
    () =>
      activeYamlChain
        ? JSON.stringify({
            id: activeYamlChain.id,
            label: activeYamlChain.label,
            joints: activeYamlChain.joints,
            gripper: activeYamlChain.gripper,
          })
        : null,
    [activeYamlChain],
  );
  const availableChains = useMemo<readonly KinematicChainSpec[]>(() => {
    const presets = Object.values(PRESET_KINEMATIC_CHAINS);
    return activeYamlChain ? [activeYamlChain, ...presets] : presets;
  }, [activeYamlChain]);

  const [chainId, setChainId] = useState<string>(() =>
    activeYamlChain ? activeYamlChain.id : getPresetKinematicChain(initialTemplate).id,
  );

  // Immediately synchronize Motion Lab whenever the active robot.yaml / hiyelx.yaml changes or is Saved
  useEffect(() => {
    if (activeYamlChain) {
      handleSwitchChainBySpec(activeYamlChain);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeYamlFingerprint, configRevision]);

  const chain: KinematicChainSpec = useMemo(
    () => availableChains.find((c) => c.id === chainId) ?? availableChains[0]!,
    [availableChains, chainId],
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

  // Spatial 2-pane state
  const [inspectorOpen, setInspectorOpen] = useState<boolean>(true);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>("planner");
  const [cameraPreset, setCameraPreset] = useState<StageCameraPreset>("iso");
  const [showFrames, setShowFrames] = useState<boolean>(true);
  const [showDome, setShowDome] = useState<boolean>(true);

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
  const [lastIkMeta, setLastIkMeta] = useState<{
    readonly reachable: boolean;
    readonly selfCollision: boolean;
    readonly solveTimeMs: number;
    readonly reason: string | null;
  }>({
    reachable: true,
    selfCollision: false,
    solveTimeMs: 0.35,
    reason: null,
  });

  // Pure Motion Program Sequence
  const [steps, setSteps] = useState<readonly MotionTaskStep[]>(() => [
    createInitialStep(chain, getDefaultJointPositions(chain)),
  ]);
  const [selectedStepId, setSelectedStepId] = useState<string>("step-1");
  const [activeSampleRouteId, setActiveSampleRouteId] = useState<SampleMotionRouteId | null>(null);
  const [activeObjectId, setActiveObjectId] = useState<string>(
    () => scene.workpieces[0]?.id ?? "part-1",
  );

  // Planner Parameters (6-Stage Hybrid Pipeline)
  const [profile, setProfile] = useState<MotionProfile>("s_curve");
  const [space, setSpace] = useState<PlanningSpace>("joint");
  const [maxSpeed, setMaxSpeed] = useState<number>(0.65);
  const [autoRrtAvoidance, setAutoRrtAvoidance] = useState<boolean>(true);
  const [plannerSeed, setPlannerSeed] = useState<number>(42);
  const [attachedPayloadCheck, setAttachedPayloadCheck] = useState<boolean>(true);
  const [planned, setPlanned] = useState<PlannedTrajectory | null>(null);
  const [report, setReport] = useState<MotionAnalysisReport | null>(null);
  const [planError, setPlanError] = useState<string | null>(null);

  // Control Theory & Robotics AI State
  const [controlTuning, setControlTuning] = useState<ControlTuningParams>(DEFAULT_CONTROL_TUNING);
  const [controlJointIndex, setControlJointIndex] = useState<number>(0);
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

  // Project shared scene obstacles into planner WorkspaceObstacle format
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
  const liveObstacleClearanceMm = useMemo(
    () => computeObstacleClearanceMm(chain, activeJoints, plannerObstacles),
    [chain, activeJoints, plannerObstacles],
  );

  // Evaluate static t=0 cell snapshot (with grasp/release preview synced to scrubber)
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

  const controlSim = useMemo(() => {
    if (!planned || planned.points.length < 2) return null;
    const activeWp = scene.workpieces.find((o) => o.id === activeObjectId);
    const effectiveTuning: ControlTuningParams =
      activeGraspedId && activeWp
        ? { ...controlTuning, payloadMassKg: controlTuning.payloadMassKg + activeWp.massKg }
        : controlTuning;
    return simulateClosedLoopControl(
      chain,
      planned,
      effectiveTuning,
      Math.min(controlJointIndex, Math.max(0, chain.joints.length - 1)),
    );
  }, [chain, planned, controlTuning, controlJointIndex, scene.workpieces, activeObjectId, activeGraspedId]);

  const controlOverlay = useMemo(() => {
    if (!controlSim) return null;
    return buildOverlayPaths(
      controlSim.samples.map((s) => s.refPositionRad),
      controlSim.samples.map((s) => s.actualPositionRad),
      280,
      72,
    );
  }, [controlSim]);

  function handleSwitchChainBySpec(nextChain: KinematicChainSpec) {
    const defaults = getDefaultJointPositions(nextChain);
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
    setSteps([firstStep]);
    setSelectedStepId(firstStep.id);
    setControlJointIndex(0);
    setPlanned(null);
    setReport(null);
    setPlanError(null);
    setScrubIndex(0);
    setPlaying(false);
    setLastIkMeta({ reachable: true, selfCollision: false, solveTimeMs: 0.25, reason: null });
  }

  function handleSwitchChain(nextId: string) {
    const nextChain = availableChains.find((c) => c.id === nextId) ?? getPresetKinematicChain(nextId);
    handleSwitchChainBySpec(nextChain);
  }

  function handleSolveGizmo(nextTarget: { x: number; y: number; z: number }) {
    setPlaying(false);
    setPlanned(null);
    setReport(null);
    setTargetPos(nextTarget);
    const result = solveIk(chain, nextTarget, joints, { avoidCollision: true });
    setLastIkMeta({
      reachable: result.reachable,
      selfCollision: result.selfCollision,
      solveTimeMs: result.solveTimeMs,
      reason: result.reason,
    });
    if (result.converged) {
      setJoints({ ...result.joints });
    }
  }

  function handleNudgeGizmo(axis: "x" | "y" | "z", delta: number) {
    handleSolveGizmo({
      ...targetPos,
      [axis]: Number((targetPos[axis] + delta).toFixed(3)),
    });
  }

  function handleJogJoint(name: string, valueRad: number) {
    setPlaying(false);
    setPlanned(null);
    setReport(null);
    const next = { ...joints, [name]: valueRad };
    setJoints(next);
    const fk = solveFk(chain, next);
    setTargetPos({
      x: Number(fk.x.toFixed(3)),
      y: Number(fk.y.toFixed(3)),
      z: Number(fk.z.toFixed(3)),
    });
    const diag = analyzePose(chain, next);
    setLastIkMeta({
      reachable: !diag.clearance.colliding,
      selfCollision: diag.clearance.colliding,
      solveTimeMs: 0.12,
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
    setSelectedStepId(newStep.id);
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
    setSelectedStepId(via.id);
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
    setSteps((prev) => prev.filter((s) => s.id !== stepId));
    setPlanned(null);
    setReport(null);
  }

  function handlePreviewStep(step: MotionTaskStep) {
    setPlaying(false);
    setPlanned(null);
    setReport(null);
    setSelectedStepId(step.id);
    setJoints({ ...step.joints });
    setGripperApertureM(step.gripperApertureM);
    const fk = solveFk(chain, step.joints);
    setTargetPos({
      x: Number(fk.x.toFixed(3)),
      y: Number(fk.y.toFixed(3)),
      z: Number(fk.z.toFixed(3)),
    });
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
    return { trajectory: outcome.trajectory, report: outcome.report };
  }

  function handlePlanTrajectory() {
    runPlanForSteps(steps);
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
    setSelectedStepId(generated[1]?.id ?? generated[0]!.id);
    runPlanForSteps(generated, { profile: nextProfile, space: nextSpace });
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

  function handleAutoGeneratePickAndPlace(): {
    readonly sequence: readonly MotionTaskStep[];
    readonly result: { readonly trajectory: PlannedTrajectory; readonly report: MotionAnalysisReport } | null;
  } {
    const targetObj = buildTargetSceneObject();
    if (!targetObj) return { sequence: steps, result: null };
    const homeQ = getDefaultJointPositions(chain);
    const generated = generatePickAndPlaceSequence(chain, homeQ, targetObj, scene.dropZone);
    setSteps(generated);
    setSelectedStepId(generated[2]?.id ?? generated[0]!.id);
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
      controlTuning,
      updatedAt: new Date().toISOString(),
    });
  }

  function handleAddPlanningObstacle() {
    const nextIdx = scene.obstacles.length + 1;
    updateScene((prev) => ({
      ...prev,
      obstacles: [
        ...prev.obstacles,
        {
          id: `obs-${Date.now().toString(36)}-${nextIdx}`,
          label: `Obstacle #${nextIdx}`,
          x: Number((0.02 + ((nextIdx % 3) - 1) * 0.1).toFixed(2)),
          y: Number((0.14 - (nextIdx % 2) * 0.22).toFixed(2)),
          z: 0.2,
          sizeM: 0.095,
        },
      ],
    }));
  }

  function handleExportEpisodeJson() {
    if (!planned || !report) return;
    if (typeof window === "undefined" || typeof URL.createObjectURL !== "function") return;
    const payload = buildPolicyEpisodeExport(chain, planned, report, {
      robotId: robotConfig?.robot.id ?? chain.id,
      taskInstruction,
      controller: controlTuning.architecture,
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
        controlTuning,
        plannerObstacles,
        plannerSeed,
      ),
    [activeJoints, chain, controlTuning, maxSpeed, plannerObstacles, plannerSeed, profile, space, steps],
  );

  const profileComparison = useMemo(() => {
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

  const phasePlanePaths = useMemo(() => {
    const samples = planned?.plannerMeta?.phasePlane;
    if (!samples || samples.length < 2) return null;
    const width = 280;
    const height = 68;
    const maxVal = Math.max(
      0.5,
      ...samples.map((p) => Math.max(p.sDotLimit, p.sDotOptimal, p.sDotBaseline)),
    );
    const toPath = (getter: (p: { readonly sDotLimit: number; readonly sDotOptimal: number; readonly sDotBaseline: number }) => number) =>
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

  const velSeries = planned ? planned.points.map((p) => p.velocities[controlJointIndex] ?? p.velocities[0] ?? 0) : [];
  const jerkSeries = planned ? planned.points.map((p) => p.jerks[controlJointIndex] ?? p.jerks[0] ?? 0) : [];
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
      {/* PRIMARY FULL-BLEED 3D MOTION VIEWPORT (75% -> 100% when inspector collapsed) */}
      <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
        {/* Floating Top-Left Workflow & Kinematic HUD */}
        <div className="pointer-events-none absolute top-4 left-4 z-10 flex flex-wrap items-center gap-2">
          <div className="pointer-events-auto flex items-center gap-2.5 rounded-2xl border border-slate-200/90 bg-white/92 px-3.5 py-2 shadow-sm backdrop-blur-xl">
            <span className="rounded-md bg-blue-600 px-1.5 py-0.5 font-mono text-[9.5px] font-bold tracking-wider text-white uppercase">
              HIYELX Robotics · Motion &amp; Sim
            </span>
            <select
              aria-label="Select kinematic model"
              value={chain.id}
              onChange={(event) => handleSwitchChain(event.target.value)}
              className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono text-[11px] font-medium text-slate-800 outline-none hover:border-slate-300"
            >
              {availableChains.map((spec) => (
                <option key={spec.id} value={spec.id}>
                  {spec.label}
                </option>
              ))}
            </select>
            <StatusBadge
              tone={
                report
                  ? report.passed
                    ? "success"
                    : "error"
                  : lastIkMeta.reachable && !liveDiag.clearance.colliding
                    ? "success"
                    : "error"
              }
            >
              {report
                ? report.passed
                  ? `PRE-FLIGHT ${report.status.toUpperCase()}`
                  : "PRE-FLIGHT FAIL"
                : lastIkMeta.reachable
                  ? `SE(3) IK · ${lastIkMeta.solveTimeMs.toFixed(1)} ms`
                  : "Unreachable"}
            </StatusBadge>
          </div>

          <div className="rounded-xl border border-slate-200/90 bg-white/88 px-3 py-1.5 font-mono text-[10.5px] text-slate-600 shadow-xs backdrop-blur-xl">
            EE ({liveDiag.pose.x.toFixed(2)}, {liveDiag.pose.y.toFixed(2)},{" "}
            {liveDiag.pose.z.toFixed(2)}) m · μ={liveDiag.manipulability.toFixed(2)} · clear{" "}
            {Math.min(liveDiag.clearance.minClearanceMm, liveObstacleClearanceMm).toFixed(0)} mm
          </div>

          {planned?.plannerMeta && (
            <div className="rounded-xl border border-blue-200/90 bg-white/92 px-3 py-1.5 font-mono text-[10.5px] font-medium text-blue-700 shadow-xs backdrop-blur-xl">
              {planned.plannerMeta.algorithm === "rrt_connect_shortcut"
                ? `RRT-Connect · ${planned.plannerMeta.rrtNodesExplored} nodes · +${planned.plannerMeta.detourWaypointsAdded} detour`
                : planned.plannerMeta.algorithm === "cartesian_slerp_ik"
                  ? `Cartesian IK · ${planned.plannerMeta.cartesianKnotsSolved} knots`
                  : `TOPP ${planned.profile}`}
              {" · "}
              {planned.plannerMeta.solveTimeMs} ms
            </div>
          )}
        </div>

        {/* Floating Top-Right Camera Presets, TF Frames & Inspector Toggle */}
        <div className="absolute top-4 right-4 z-10 flex items-center gap-1.5">
          <div className="flex items-center gap-0.5 rounded-xl border border-slate-200/90 bg-white/92 p-1 shadow-xs backdrop-blur-xl">
            <button
              type="button"
              aria-pressed={showFrames}
              onClick={() => setShowFrames((v) => !v)}
              title="Toggle Joint & TCP TF Coordinate Frames"
              className={`rounded-lg px-2 py-1 font-mono text-[10.5px] font-semibold transition ${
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
              title="Toggle Reach Envelope Dome"
              className={`rounded-lg px-2 py-1 font-mono text-[10.5px] font-semibold transition ${
                showDome
                  ? "bg-slate-900 text-white"
                  : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              }`}
            >
              Reach
            </button>
          </div>

          <div className="flex items-center gap-0.5 rounded-xl border border-slate-200/90 bg-white/92 p-1 shadow-xs backdrop-blur-xl">
            {(
              [
                { id: "iso" as const, label: "3D Orbit" },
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
                className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition ${
                  cameraPreset === cam.id
                    ? "bg-slate-900 text-white"
                    : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                }`}
              >
                {cam.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            aria-label={inspectorOpen ? "Collapse motion panel" : "Expand motion panel"}
            onClick={() => setInspectorOpen((v) => !v)}
            className="grid h-8 w-8 place-items-center rounded-xl border border-slate-200/90 bg-white/92 text-slate-600 shadow-xs backdrop-blur-xl transition hover:bg-white hover:text-slate-950"
          >
            {inspectorOpen ? (
              <PanelRightClose className="h-4 w-4" aria-hidden="true" />
            ) : (
              <PanelRightOpen className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>

        {/* Full-Bleed Real WebGL Three.js 3D Robotics Stage */}
        <WebGLRobotStage
          ariaLabel="3D Robot Kinematic Preview"
          chain={chain}
          maxReachM={maxReachM}
          activeJoints={activeJoints}
          gripperApertureM={activeApertureM}
          cameraPreset={cameraPreset}
          colliding={liveDiag.clearance.colliding}
          showDome={showDome}
          showFrames={showFrames}
          conveyors={previewWorld.conveyors}
          workpieces={previewWorld.workpieces}
          obstacles={scene.obstacles}
          dropZone={scene.dropZone}
          planned={planned}
          steps={steps}
          selectedStepId={selectedStepId}
          targetPos={targetPos}
          targetReachable={lastIkMeta.reachable}
          selectedWorkpieceId={activeObjectId}
          collisionPoint={collisionPoint}
        />

        {/* Floating Bottom Planning, 50 Hz Preview & Simulate Handoff Bar */}
        <div className="pointer-events-none absolute right-4 bottom-4 left-4 z-10 flex flex-col gap-2">
          {planError && (
            <div
              role="alert"
              className="pointer-events-auto self-start rounded-xl border border-rose-200 bg-rose-50/95 px-3.5 py-1.5 text-[11px] font-medium text-rose-700 shadow-sm backdrop-blur-md"
            >
              {planError}
            </div>
          )}

          <div className="pointer-events-auto flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-slate-200/90 bg-white/94 px-3.5 py-2.5 shadow-[0_12px_36px_rgba(15,23,42,0.08)] backdrop-blur-xl">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handlePlanTrajectory}
                className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-blue-700"
              >
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
                Plan 50 Hz Trajectory
              </button>

              <select
                aria-label="Motion profile"
                value={profile}
                onChange={(event) => setProfile(event.target.value as MotionProfile)}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 font-mono text-[11px] text-slate-700"
              >
                <option value="toppra">TOPP-RA (Time-Optimal)</option>
                <option value="s_curve">7-Seg S-Curve (TOPP)</option>
                <option value="smooth">Minimum-Jerk</option>
                <option value="trapezoidal">Trapezoidal</option>
              </select>

              <select
                aria-label="Planning space"
                value={space}
                onChange={(event) => setSpace(event.target.value as PlanningSpace)}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 font-mono text-[11px] text-slate-700"
              >
                <option value="joint">Joint Space</option>
                <option value="cartesian">Cartesian SLERP</option>
              </select>

              <label className="inline-flex items-center gap-1 font-mono text-[11px] text-slate-600">
                <input
                  type="checkbox"
                  checked={autoRrtAvoidance}
                  onChange={(e) => setAutoRrtAvoidance(e.target.checked)}
                  className="accent-blue-600"
                />
                RRT-Connect
              </label>

              <button
                type="button"
                onClick={() => {
                  const resetStep = createInitialStep(chain, joints);
                  setSteps([resetStep]);
                  setSelectedStepId(resetStep.id);
                  setPlanned(null);
                  setReport(null);
                  setPlaying(false);
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] text-slate-600 hover:bg-slate-50"
              >
                <Trash2 className="h-3 w-3" aria-hidden="true" />
                Reset
              </button>
            </div>

            {/* Inline 50 Hz Preview Scrubber */}
            {planned && (
              <div className="flex min-w-[210px] flex-1 items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/90 px-2.5 py-1">
                <button
                  type="button"
                  onClick={() => setPlaying((p) => !p)}
                  className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2 py-1 font-mono text-[10.5px] font-semibold text-white hover:bg-slate-800"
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
                <span className="font-mono text-[10.5px] text-slate-600 tabular-nums">
                  {(activePoint?.timeS ?? 0).toFixed(2)}s / {planned.durationS.toFixed(2)}s
                </span>
              </div>
            )}

            {/* Direct Logical Handoff CTA to 3D Simulation */}
            {onSendToSimulation && (
              <button
                type="button"
                onClick={handleSendToSimulation}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-emerald-600"
              >
                Send to 3D Simulation
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* SINGLE COLLAPSIBLE RIGHT MOTION INSPECTOR (380px) */}
      {inspectorOpen && (
        <aside
          aria-label="Motion Planning Inspector"
          className="flex w-[380px] shrink-0 flex-col overflow-hidden border-l border-slate-200/80 bg-white"
        >
          <div
            role="tablist"
            aria-label="Motion Inspector Tabs"
            className="flex items-center gap-1 border-b border-slate-100 bg-slate-50/80 p-2"
          >
            {(
              [
                { id: "planner" as const, label: "Planner & SDK", icon: Sliders },
                { id: "environment" as const, label: "Environment", icon: Box },
                { id: "control" as const, label: "Control Theory", icon: Activity },
                { id: "ai" as const, label: "Robotics AI", icon: Bot },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const active = inspectorTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setInspectorTab(tab.id)}
                  className={`inline-flex flex-1 items-center justify-center gap-1 rounded-lg px-1.5 py-1.5 text-[10.5px] font-medium transition ${
                    active
                      ? "bg-white text-slate-900 shadow-2xs ring-1 ring-slate-200/80"
                      : "text-slate-500 hover:text-slate-900"
                  }`}
                >
                  <Icon
                    className={`h-3 w-3 shrink-0 ${active ? "text-blue-600" : "text-slate-400"}`}
                    aria-hidden="true"
                  />
                  <span className="truncate">{tab.label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4">
            {/* TAB 1: PURE MOTION PLANNING, SAMPLE ROUTES, TEACH & SDK */}
            {inspectorTab === "planner" && (
              <>
                {/* 0. Sample Motion Routes (Örnek Rotalar) */}
                <div
                  aria-label="Sample Motion Routes"
                  className="space-y-1.5 rounded-2xl border border-blue-200/70 bg-blue-50/40 p-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[10px] font-semibold tracking-wider text-blue-700 uppercase">
                      Sample Motion Routes ({SAMPLE_MOTION_ROUTES.length})
                    </span>
                    <span className="font-mono text-[9.5px] text-slate-500">
                      50 Hz · HIYELX Robotics
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {SAMPLE_MOTION_ROUTES.map((route) => {
                      const active = activeSampleRouteId === route.id;
                      return (
                        <button
                          key={route.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() => handleApplySampleRoute(route.id)}
                          className={`rounded-xl border px-2 py-1.5 text-left transition ${
                            active
                              ? "border-blue-600 bg-blue-600 text-white shadow-2xs"
                              : "border-slate-200/90 bg-white text-slate-700 hover:border-blue-300 hover:bg-blue-50/50"
                          }`}
                        >
                          <span className="block truncate text-[10.5px] font-semibold">
                            {route.name}
                          </span>
                          <span
                            className={`block truncate font-mono text-[9px] ${
                              active ? "text-blue-100" : "text-slate-400"
                            }`}
                          >
                            {route.badge}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 1. Waypoints & Programmable Action Sequence */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900">
                      Hareket Sırası &amp; Ara Noktalar ({steps.length} adım)
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={handleAutoGeneratePickAndPlace}
                        className="inline-flex items-center gap-1 rounded-lg bg-blue-50 px-2 py-1 text-[10.5px] font-semibold text-blue-700 transition hover:bg-blue-600 hover:text-white"
                      >
                        <Sparkles className="h-3 w-3" aria-hidden="true" />
                        Auto Pick &amp; Place
                      </button>
                      <button
                        type="button"
                        onClick={handleRecordWaypoint}
                        className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2 py-1 text-[10.5px] font-medium text-white hover:bg-slate-800"
                      >
                        <Plus className="h-3 w-3" aria-hidden="true" />
                        Record Waypoint
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    {steps.map((step, idx) => {
                      const isSel = step.id === selectedStepId;
                      const actionMeta =
                        STEP_ACTIONS.find((a) => a.id === step.action) ?? STEP_ACTIONS[0]!;
                      return (
                        <div
                          key={step.id}
                          className={`rounded-xl border p-2.5 transition ${
                            isSel
                              ? "border-blue-500 bg-blue-50/35"
                              : "border-slate-200/90 bg-white hover:border-slate-300"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1.5">
                            <button
                              type="button"
                              onClick={() => handlePreviewStep(step)}
                              className="flex min-w-0 flex-1 items-center gap-2 text-left"
                            >
                              <span className="grid h-5 w-5 shrink-0 place-items-center rounded-md bg-slate-900 font-mono text-[10px] font-bold text-white">
                                {idx + 1}
                              </span>
                              <span className="truncate font-semibold text-slate-900">
                                {step.name}
                              </span>
                              <span
                                className={`shrink-0 rounded-full border px-1.5 py-0.5 font-mono text-[9.5px] font-medium ${actionMeta.pill}`}
                              >
                                {actionMeta.label}
                              </span>
                            </button>

                            <div className="flex shrink-0 items-center gap-0.5">
                              {idx < steps.length - 1 && (
                                <button
                                  type="button"
                                  title="Insert intermediate via-point"
                                  onClick={() => handleInsertViaAfter(idx)}
                                  className="inline-flex items-center gap-0.5 rounded-md border border-blue-200 bg-blue-50 px-1.5 py-0.5 font-mono text-[9.5px] font-medium text-blue-700 hover:bg-blue-100"
                                >
                                  <GitCommitHorizontal className="h-2.5 w-2.5" aria-hidden="true" />
                                  + Via
                                </button>
                              )}
                              <button
                                type="button"
                                aria-label={`Move step ${idx + 1} up`}
                                disabled={idx === 0}
                                onClick={() => handleMoveStepOrder(idx, -1)}
                                className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-30"
                              >
                                <ArrowUp className="h-3 w-3" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                aria-label={`Move step ${idx + 1} down`}
                                disabled={idx === steps.length - 1}
                                onClick={() => handleMoveStepOrder(idx, 1)}
                                className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-30"
                              >
                                <ArrowDown className="h-3 w-3" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                aria-label={`Delete step ${idx + 1}`}
                                disabled={steps.length <= 1}
                                onClick={() => handleDeleteStep(step.id)}
                                className="rounded p-0.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-30"
                              >
                                <Trash2 className="h-3 w-3" aria-hidden="true" />
                              </button>
                            </div>
                          </div>

                          {isSel && (
                            <div className="mt-2 grid grid-cols-2 gap-1.5 border-t border-slate-200/70 pt-2">
                              <select
                                aria-label="Step action"
                                value={step.action}
                                onChange={(e) => {
                                  const nextAct = e.target.value as MotionStepAction;
                                  handleUpdateStep(step.id, {
                                    action: nextAct,
                                    ...(nextAct === "grasp"
                                      ? {
                                          gripperApertureM: 0.024,
                                          dwellS: 0.25,
                                          targetObjectId: activeObjectId,
                                        }
                                      : nextAct === "release"
                                        ? {
                                            gripperApertureM: maxGripM,
                                            dwellS: 0.2,
                                            targetObjectId: activeObjectId,
                                          }
                                        : {}),
                                  });
                                }}
                                className="rounded-lg border border-slate-200 bg-white px-2 py-1 font-mono text-[10.5px]"
                              >
                                {STEP_ACTIONS.map((a) => (
                                  <option key={a.id} value={a.id}>
                                    {a.label}
                                  </option>
                                ))}
                              </select>
                              <select
                                aria-label="Step motion space"
                                value={step.space}
                                onChange={(e) =>
                                  handleUpdateStep(step.id, {
                                    space: e.target.value as PlanningSpace,
                                  })
                                }
                                className="rounded-lg border border-slate-200 bg-white px-2 py-1 font-mono text-[10.5px]"
                              >
                                <option value="joint">Joint Space</option>
                                <option value="cartesian">Cartesian Line</option>
                              </select>
                              <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 font-mono text-[10px]">
                                <span className="text-slate-400">v×</span>
                                <input
                                  aria-label="Step speed scale"
                                  type="number"
                                  min={0.1}
                                  max={1}
                                  step={0.1}
                                  value={step.speedScale}
                                  onChange={(e) =>
                                    handleUpdateStep(step.id, {
                                      speedScale: Math.max(
                                        0.1,
                                        Math.min(1, Number(e.target.value) || 0.5),
                                      ),
                                    })
                                  }
                                  className="w-full bg-transparent outline-none"
                                />
                              </div>
                              <button
                                type="button"
                                onClick={() =>
                                  handleUpdateStep(step.id, {
                                    joints: { ...activeJoints },
                                    gripperApertureM,
                                  })
                                }
                                className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[10.5px] font-medium text-slate-700 hover:bg-slate-50"
                              >
                                <RefreshCw className="h-2.5 w-2.5" aria-hidden="true" />
                                Update Pose
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* 2. Direct Joint & SE(3) Teach Controls */}
                <div className="space-y-2.5 rounded-2xl border border-slate-200/90 bg-slate-50/60 p-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold tracking-wider text-slate-500 uppercase">
                      Direct Joint &amp; SE(3) Teach
                    </span>
                    <span className="font-mono text-[10px] text-slate-400">
                      {chain.joints.length}-DOF + Gripper
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-1.5">
                    {(["x", "y", "z"] as const).map((axis) => (
                      <div key={axis} className="rounded-xl border border-slate-200 bg-white p-1.5">
                        <div className="mb-1 flex items-center justify-between font-mono text-[10px]">
                          <span className="font-bold text-blue-600 uppercase">{axis}</span>
                          <span className="text-slate-700">{targetPos[axis].toFixed(2)}</span>
                        </div>
                        <div className="flex gap-1">
                          <button
                            type="button"
                            aria-label={`Gizmo ${axis} minus`}
                            onClick={() => handleNudgeGizmo(axis, -0.02)}
                            className="flex-1 rounded border border-slate-200 bg-slate-50 py-0.5 font-mono text-[10px] hover:bg-slate-100"
                          >
                            −
                          </button>
                          <button
                            type="button"
                            aria-label={`Gizmo ${axis} plus`}
                            onClick={() => handleNudgeGizmo(axis, 0.02)}
                            className="flex-1 rounded border border-slate-200 bg-slate-50 py-0.5 font-mono text-[10px] hover:bg-slate-100"
                          >
                            +
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>

                  {lastIkMeta.reason && (
                    <div
                      role="alert"
                      className="flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] text-rose-700"
                    >
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      {lastIkMeta.reason}
                    </div>
                  )}

                  <div className="space-y-1.5 pt-1">
                    {chain.joints.map((spec) => {
                      const val = activeJoints[spec.name] ?? 0;
                      const marginDeg =
                        Math.min(val - spec.limit.lowerRad, spec.limit.upperRad - val) *
                        (180 / Math.PI);
                      return (
                        <div key={spec.name} className="space-y-0.5">
                          <div className="flex items-center justify-between font-mono text-[10px]">
                            <label
                              htmlFor={`jog-${spec.name}`}
                              className="font-medium text-slate-700"
                            >
                              {spec.name}
                            </label>
                            <span className={marginDeg < 12 ? "text-amber-600" : "text-slate-500"}>
                              {((val * 180) / Math.PI).toFixed(1)}°
                            </span>
                          </div>
                          <input
                            id={`jog-${spec.name}`}
                            type="range"
                            min={spec.limit.lowerRad}
                            max={spec.limit.upperRad}
                            step={0.01}
                            value={val}
                            onChange={(event) =>
                              handleJogJoint(spec.name, Number(event.target.value))
                            }
                            className="w-full accent-blue-600"
                          />
                        </div>
                      );
                    })}

                    <div className="space-y-0.5 pt-1">
                      <div className="flex items-center justify-between font-mono text-[10px]">
                        <label
                          htmlFor="gripper-aperture-slider"
                          className="font-medium text-emerald-700"
                        >
                          Gripper Aperture
                        </label>
                        <span className="text-slate-600">
                          {(activeApertureM * 1000).toFixed(0)} mm
                        </span>
                      </div>
                      <input
                        id="gripper-aperture-slider"
                        type="range"
                        min={chain.gripper?.minApertureM ?? 0}
                        max={maxGripM}
                        step={0.002}
                        value={activeApertureM}
                        onChange={(e) => setGripperApertureM(Number(e.target.value))}
                        className="w-full accent-emerald-600"
                      />
                    </div>
                  </div>
                </div>

                {/* 3. Pre-Flight Safety Gates & 50 Hz Kinematic Curves */}
                {report && planned ? (
                  <div className="space-y-2.5 rounded-2xl border border-slate-200 bg-slate-50/70 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-emerald-700">
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        50 Hz Trajectory Ready ({report.frameCount} frames)
                      </span>
                      <span className="font-mono text-[10px] text-slate-500">
                        {report.durationS.toFixed(2)}s
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5" data-testid="preflight-gates">
                      {report.gates.map((gate) => (
                        <div
                          key={gate.name}
                          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5"
                        >
                          <span className="block text-[10px] text-slate-500">{gate.name}</span>
                          <span
                            className={`font-mono text-[11px] font-semibold ${gateToneClass(gate.status)}`}
                          >
                            {gate.metric}
                          </span>
                        </div>
                      ))}
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      {[
                        { label: "Vel", data: velSeries, color: "#2563eb", signed: true },
                        { label: "Jerk", data: jerkSeries, color: "#7c3aed", signed: true },
                        { label: "μ(t)", data: manipSeries, color: "#059669", signed: false },
                      ].map((c) => (
                        <div
                          key={c.label}
                          className="rounded-lg border border-slate-200 bg-white p-1.5"
                        >
                          <span className="block font-mono text-[9.5px] text-slate-400">
                            {c.label}
                          </span>
                          <svg viewBox="0 0 120 34" className="h-8 w-full">
                            <path
                              d={buildCurvePath(c.data, 120, 34, c.signed)}
                              fill="none"
                              stroke={c.color}
                              strokeWidth="1.8"
                            />
                            <line
                              x1={cursorX}
                              y1="0"
                              x2={cursorX}
                              y2="34"
                              stroke="#0f172a"
                              strokeWidth="1"
                              strokeDasharray="2 2"
                            />
                          </svg>
                        </div>
                      ))}
                    </div>

                    {/* 6-Stage Hybrid Pipeline & Signed MotionPlanSnapshot Audit */}
                    {planned.plannerMeta && (
                      <div className="space-y-2 border-t border-slate-200/80 pt-2.5">
                        <div className="flex items-center justify-between gap-1 font-mono text-[9.5px]">
                          <span className="font-semibold text-slate-700">
                            MotionPlanSnapshot · {planned.plannerMeta.planId}
                          </span>
                          <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-emerald-700">
                            sig:{planned.plannerMeta.signature.slice(0, 8)}
                          </span>
                        </div>

                        <ol
                          data-testid="six-stage-pipeline"
                          className="grid grid-cols-2 gap-1 font-mono text-[9.5px]"
                        >
                          {planned.plannerMeta.stages.map((st) => (
                            <li
                              key={st.id}
                              className="flex flex-col rounded-lg border border-slate-200/90 bg-white px-2 py-1"
                            >
                              <div className="flex items-center justify-between gap-1">
                                <span className="truncate font-semibold text-slate-800">
                                  {st.label}
                                </span>
                                <span className={gateToneClass(st.status)}>
                                  {st.durationMs.toFixed(1)}ms
                                </span>
                              </div>
                              <span className="truncate text-[9px] text-slate-500">
                                {st.summary}
                              </span>
                            </li>
                          ))}
                        </ol>

                        {phasePlanePaths && (
                          <div className="rounded-xl border border-slate-200 bg-white p-2">
                            <div className="mb-1 flex items-center justify-between font-mono text-[9.5px]">
                              <span className="font-semibold text-slate-700">
                                TOPP-RA Phase Plane (ds/dt vs s)
                              </span>
                              <span className="font-semibold text-blue-700">
                                −{planned.plannerMeta.timeSavingsPct.toFixed(1)}% vs const
                              </span>
                            </div>
                            <svg
                              aria-label="TOPP-RA phase plane chart"
                              viewBox="0 0 280 68"
                              className="h-16 w-full rounded-lg bg-slate-50"
                            >
                              <path
                                d={phasePlanePaths.limitPath}
                                fill="none"
                                stroke="#f59e0b"
                                strokeWidth="1.5"
                                strokeDasharray="4 3"
                              />
                              <path
                                d={phasePlanePaths.baselinePath}
                                fill="none"
                                stroke="#94a3b8"
                                strokeWidth="1.3"
                              />
                              <path
                                d={phasePlanePaths.optimalPath}
                                fill="none"
                                stroke="#2563eb"
                                strokeWidth="2.2"
                              />
                            </svg>
                          </div>
                        )}

                        {profileComparison && profileComparison.length > 0 && (
                          <div
                            data-testid="profile-comparison"
                            className="grid grid-cols-3 gap-1 font-mono text-[9.5px]"
                          >
                            {profileComparison.map((row) => (
                              <button
                                key={row.id}
                                type="button"
                                onClick={() => setProfile(row.id)}
                                className={`rounded-lg border px-2 py-1 text-left transition ${
                                  profile === row.id
                                    ? "border-blue-500 bg-blue-50/70 text-blue-900"
                                    : "border-slate-200 bg-white text-slate-700 hover:border-slate-300"
                                }`}
                              >
                                <span className="block font-semibold">{row.label}</span>
                                <span className="text-[9px] text-slate-500">
                                  {row.durationS.toFixed(2)}s · τ {row.peakTorquePct}%
                                </span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/50 p-3 text-[11px] text-slate-500">
                    Waypoint ekleyin veya <strong>Auto Pick &amp; Place</strong> ile 7 adımlı
                    görev oluşturup <strong>Plan 50 Hz Trajectory</strong> çalıştırın; ardından{" "}
                    <strong>Send to 3D Simulation</strong> ile fizik sahnesine aktarın.
                  </div>
                )}

                {/* 4. Target Part Reference & Collision Obstacles (Shared with Simulate) */}
                <div className="space-y-2 rounded-2xl border border-slate-200/90 bg-white p-3">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-800">
                      <Box className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
                      Pick Target &amp; Safety Obstacles
                    </span>
                    <button
                      type="button"
                      onClick={handleAddPlanningObstacle}
                      className="rounded-md border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-medium text-rose-700 hover:bg-rose-100"
                    >
                      + Obstacle
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="motion-target-part"
                      className="text-[10.5px] text-slate-500"
                    >
                      Target Part
                    </label>
                    <select
                      id="motion-target-part"
                      aria-label="Active workspace object"
                      value={activeObjectId}
                      onChange={(e) => setActiveObjectId(e.target.value)}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-800"
                    >
                      {scene.workpieces.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.name} ({o.massKg} kg)
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div className="flex items-center justify-between gap-1.5">
                      <label htmlFor="global-max-speed" className="text-[10.5px] text-slate-500">
                        Max Speed
                      </label>
                      <input
                        id="global-max-speed"
                        aria-label="Max speed scale"
                        type="number"
                        min={0.1}
                        max={1.0}
                        step={0.1}
                        value={maxSpeed}
                        onChange={(e) => setMaxSpeed(Number(e.target.value))}
                        className="w-14 rounded-lg border border-slate-200 bg-slate-50 px-1.5 py-1 font-mono text-[11px] text-slate-800"
                      />
                    </div>
                    <div className="flex items-center justify-between gap-1.5">
                      <label htmlFor="planner-seed" className="text-[10.5px] text-slate-500">
                        Seed
                      </label>
                      <input
                        id="planner-seed"
                        aria-label="Planner deterministic seed"
                        type="number"
                        min={0}
                        max={99999}
                        step={1}
                        value={plannerSeed}
                        onChange={(e) => setPlannerSeed(Math.max(0, Number(e.target.value) || 0))}
                        className="w-16 rounded-lg border border-slate-200 bg-slate-50 px-1.5 py-1 font-mono text-[11px] text-slate-800"
                      />
                    </div>
                  </div>

                  <label className="inline-flex items-center gap-1.5 text-[10.5px] text-slate-600">
                    <input
                      aria-label="Attached payload collision check"
                      type="checkbox"
                      checked={attachedPayloadCheck}
                      onChange={(e) => setAttachedPayloadCheck(e.target.checked)}
                      className="accent-blue-600"
                    />
                    WorldState Attached Payload Collision Check
                  </label>

                  {scene.obstacles.length > 0 && (
                    <ul className="space-y-1 pt-1">
                      {scene.obstacles.map((obs) => (
                        <li
                          key={obs.id}
                          className="flex items-center justify-between rounded-lg border border-rose-200/80 bg-rose-50/40 px-2.5 py-1 font-mono text-[10px] text-rose-800"
                        >
                          <span>
                            {obs.label} ({obs.x.toFixed(2)}, {obs.y.toFixed(2)}, {obs.z.toFixed(2)})
                          </span>
                          <button
                            type="button"
                            aria-label={`Remove ${obs.label}`}
                            onClick={() =>
                              updateScene((prev) => ({
                                ...prev,
                                obstacles: prev.obstacles.filter((o) => o.id !== obs.id),
                              }))
                            }
                            className="text-rose-600 hover:text-rose-800"
                          >
                            <Trash2 className="h-3 w-3" aria-hidden="true" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                {/* 5. HIYELX Python SDK */}
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                    <Code2 className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
                    HIYELX Runtime Python SDK
                  </div>
                  <pre
                    aria-label="Generated HIYELX motion Python code"
                    className="max-h-44 overflow-auto rounded-xl border border-slate-200 bg-slate-50 p-3 font-mono text-[10px] leading-5 text-slate-800"
                  >
                    {generatedPython}
                  </pre>
                </div>
              </>
            )}

            {/* TAB 2: WORKING ENVIRONMENT (Templates, Conveyors, Products, Assisted Setup, YAML) */}
            {inspectorTab === "environment" && (
              <WorkingEnvironmentPanel
                compact
                scene={scene}
                onChangeScene={(next) => updateScene(() => next)}
                favoriteTemplateIds={favoriteTemplateIds}
                {...(onToggleFavoriteTemplate ? { onToggleFavoriteTemplate } : {})}
                reachM={maxReachM}
              />
            )}

            {/* TAB 3: CONTROL THEORY LAB */}
            {inspectorTab === "control" && (
              <div className="space-y-3.5">
                <div className="space-y-1.5">
                  {(Object.keys(CONTROL_ARCH_META) as ControlArchitecture[]).map((arch) => {
                    const active = controlTuning.architecture === arch;
                    const meta = CONTROL_ARCH_META[arch];
                    return (
                      <button
                        key={arch}
                        type="button"
                        aria-pressed={active}
                        onClick={() =>
                          setControlTuning((prev) => ({ ...prev, architecture: arch }))
                        }
                        className={`w-full rounded-xl border p-2.5 text-left transition ${
                          active
                            ? "border-blue-500 bg-blue-50/50 ring-2 ring-blue-500/15"
                            : "border-slate-200 bg-white hover:border-slate-300"
                        }`}
                      >
                        <div className="text-[11px] font-semibold text-slate-900">{meta.title}</div>
                        <div className="mt-0.5 font-mono text-[9.5px] text-slate-500">
                          {meta.formula}
                        </div>
                      </button>
                    );
                  })}
                </div>

                <div className="grid grid-cols-2 gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                  <div>
                    <label htmlFor="ctrl-kp" className="flex justify-between font-mono text-[10px]">
                      <span>Kp</span>
                      <span className="font-semibold text-blue-700">
                        {controlTuning.kp.toFixed(0)}
                      </span>
                    </label>
                    <input
                      id="ctrl-kp"
                      type="range"
                      min={5}
                      max={120}
                      step={1}
                      value={controlTuning.kp}
                      onChange={(e) =>
                        setControlTuning((prev) => ({ ...prev, kp: Number(e.target.value) }))
                      }
                      className="w-full accent-blue-600"
                    />
                  </div>
                  <div>
                    <label htmlFor="ctrl-kd" className="flex justify-between font-mono text-[10px]">
                      <span>Kd</span>
                      <span className="font-semibold text-blue-700">
                        {controlTuning.kd.toFixed(1)}
                      </span>
                    </label>
                    <input
                      id="ctrl-kd"
                      type="range"
                      min={0.2}
                      max={20}
                      step={0.2}
                      value={controlTuning.kd}
                      onChange={(e) =>
                        setControlTuning((prev) => ({ ...prev, kd: Number(e.target.value) }))
                      }
                      className="w-full accent-blue-600"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="ctrl-payload"
                      className="flex justify-between font-mono text-[10px]"
                    >
                      <span>Payload</span>
                      <span>{controlTuning.payloadMassKg.toFixed(2)} kg</span>
                    </label>
                    <input
                      id="ctrl-payload"
                      type="range"
                      min={0}
                      max={2}
                      step={0.05}
                      value={controlTuning.payloadMassKg}
                      onChange={(e) =>
                        setControlTuning((prev) => ({
                          ...prev,
                          payloadMassKg: Number(e.target.value),
                        }))
                      }
                      className="w-full accent-amber-600"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="ctrl-dist"
                      className="flex justify-between font-mono text-[10px]"
                    >
                      <span>Disturb</span>
                      <span className="text-rose-700">
                        {controlTuning.disturbanceTorqueNm.toFixed(2)} Nm
                      </span>
                    </label>
                    <input
                      id="ctrl-dist"
                      type="range"
                      min={0}
                      max={0.8}
                      step={0.05}
                      value={controlTuning.disturbanceTorqueNm}
                      onChange={(e) =>
                        setControlTuning((prev) => ({
                          ...prev,
                          disturbanceTorqueNm: Number(e.target.value),
                        }))
                      }
                      className="w-full accent-rose-600"
                    />
                  </div>
                  <label className="col-span-2 inline-flex items-center justify-between text-[10.5px] text-slate-700">
                    <span className="inline-flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={controlTuning.gravityCompensation}
                        onChange={(e) =>
                          setControlTuning((prev) => ({
                            ...prev,
                            gravityCompensation: e.target.checked,
                          }))
                        }
                        className="accent-blue-600"
                      />
                      Gravity Comp G(q)
                    </span>
                    <select
                      aria-label="Control analysis joint"
                      value={controlJointIndex}
                      onChange={(e) => setControlJointIndex(Number(e.target.value))}
                      className="rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[10px]"
                    >
                      {chain.joints.map((j, idx) => (
                        <option key={j.name} value={idx}>
                          {j.name}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                {controlSim && controlOverlay ? (
                  <div className="space-y-2.5 rounded-xl border border-slate-200 bg-white p-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900">
                        Closed-Loop Response · {controlSim.jointName}
                      </span>
                      <StatusBadge
                        tone={
                          controlSim.stabilityRegime === "critically_damped"
                            ? "success"
                            : controlSim.stabilityRegime === "oscillation_risk"
                              ? "error"
                              : "warning"
                        }
                      >
                        ζ={controlSim.dampingRatio} · PM {controlSim.estimatedPhaseMarginDeg}°
                      </StatusBadge>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5 font-mono text-[10px]">
                      <div className="rounded-lg bg-slate-50 px-2 py-1.5">
                        <span className="block text-slate-400">RMS Err</span>
                        <span className="font-semibold text-slate-900">
                          {controlSim.rmsTrackingErrorMrad} mrad
                        </span>
                      </div>
                      <div className="rounded-lg bg-slate-50 px-2 py-1.5">
                        <span className="block text-slate-400">ω_n</span>
                        <span className="font-semibold text-blue-700">
                          {controlSim.naturalFrequencyHz} Hz
                        </span>
                      </div>
                      <div className="rounded-lg bg-slate-50 px-2 py-1.5">
                        <span className="block text-slate-400">Peak τ</span>
                        <span className="font-semibold text-amber-600">
                          {(controlSim.peakTorqueRatio * 100).toFixed(0)}%
                        </span>
                      </div>
                    </div>
                    <svg
                      aria-label="Closed-loop tracking response chart"
                      viewBox="0 0 280 72"
                      className="h-24 w-full rounded-xl border border-slate-100 bg-slate-50/80"
                    >
                      <path
                        d={controlOverlay.refPath}
                        fill="none"
                        stroke="#94a3b8"
                        strokeWidth="1.5"
                        strokeDasharray="4 3"
                      />
                      <path
                        d={controlOverlay.actPath}
                        fill="none"
                        stroke="#2563eb"
                        strokeWidth="2.2"
                      />
                    </svg>
                  </div>
                ) : (
                  <p className="rounded-xl border border-dashed border-slate-200 p-4 text-center text-[11px] text-slate-400">
                    Plan a trajectory to inspect closed-loop tracking response.
                  </p>
                )}
              </div>
            )}

            {/* TAB 3: ROBOTICS AI POLICY BRIDGE */}
            {inspectorTab === "ai" && (
              <div className="space-y-3.5">
                <div className="rounded-2xl border border-blue-200/80 bg-blue-50/45 p-3.5">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-slate-900">
                      <ShieldCheck className="h-4 w-4 text-blue-600" aria-hidden="true" />
                      HIYELX Physical-AI Policy Safety Shield
                    </span>
                  </div>
                  <p className="mt-1.5 text-[11px] leading-relaxed text-slate-600">
                    VLA, Diffusion Policy veya RL ajanları aksiyon öbeklerini (H=16, 50 Hz) doğrudan
                    deterministik RRT-Connect + {controlTuning.architecture} güvenlik kalkanına
                    iletir.
                  </p>
                  <div className="mt-2.5 grid grid-cols-2 gap-2 font-mono text-[10px]">
                    <div className="rounded-lg bg-white p-2 ring-1 ring-slate-200/80">
                      <span className="text-slate-400">Obs Dim</span>
                      <p className="font-semibold text-slate-900">ℝ^{policyObsDim}</p>
                    </div>
                    <div className="rounded-lg bg-white p-2 ring-1 ring-slate-200/80">
                      <span className="text-slate-400">Act Dim</span>
                      <p className="font-semibold text-blue-700">ℝ^{policyActDim} · 50Hz</p>
                    </div>
                  </div>
                </div>

                <div className="space-y-2.5 rounded-2xl border border-slate-200 bg-white p-3.5">
                  <label
                    htmlFor="ai-task-instruction"
                    className="block text-[11px] font-semibold text-slate-700"
                  >
                    Task Instruction (VLA Dataset Tag)
                  </label>
                  <input
                    id="ai-task-instruction"
                    type="text"
                    value={taskInstruction}
                    onChange={(e) => setTaskInstruction(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={!planned || !report}
                    onClick={handleExportEpisodeJson}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-400"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    Export Episode JSON
                  </button>
                </div>
              </div>
            )}
          </div>
        </aside>
      )}
    </section>
  );
}
