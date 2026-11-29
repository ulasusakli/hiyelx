import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertOctagon,
  ArrowLeft,
  Box,
  ChevronDown,
  ChevronUp,
  Circle,
  Cylinder,
  Layers,
  Lock,
  MousePointer2,
  PanelRightClose,
  PanelRightOpen,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Ruler,
  ShieldAlert,
  StepForward,
  Trash2,
  Unlock,
  Workflow,
} from "lucide-react";
import type { PhysicsEngine, RobotConfig } from "@hiyelx/config-engine";
import {
  analyzePose,
  buildKinematicChainFromRobotConfig,
  computeLinkPositions,
  getChainMaxReachM,
  getDefaultJointPositions,
  getPresetKinematicChain,
  solveIk,
  type JointPositions,
} from "@hiyelx/kinematics-engine";
import {
  TelemetryRingBuffer,
  classifyFault,
  type StructuredLogRecord,
} from "@hiyelx/telemetry";
import {
  WebGLRobotStage,
  type StageCameraPreset,
} from "./WebGLRobotStage.tsx";
import {
  createDefaultSharedScene,
  evaluateDynamicWorld,
  type ConveyorBeltSpec,
  type DynamicWorkpiece,
  type SharedMotionHandoff,
  type SharedSimulationScene,
  type WorkpieceShape,
} from "./sceneTypes.ts";

export type SimulationFaultKind =
  | "torque_saturation"
  | "latency"
  | "packet_loss"
  | "sensor_disconnect"
  | "obstacle_collision";

type InspectorTab = "scene" | "physics" | "faults";
type RailTool = "select" | "obstacle" | "measure" | "layers";
type ScenarioId =
  | "motion_handoff"
  | "conveyor_pick"
  | "pick_and_place"
  | "limit_sweep"
  | "obstacle_scan"
  | "fault_stress";

interface SimTelemetrySample {
  readonly seq: number;
  readonly simTimeS: number;
  readonly positionRad: number;
  readonly velocityRadS: number;
  readonly torqueNm: number;
}

const STREAM_HZ_OPTIONS = [15, 20, 30] as const;
const SPEED_OPTIONS = [0.5, 1.0, 2.0] as const;
const RING_BUFFER_CAPACITY = 256;

const CAMERA_LABELS: Record<StageCameraPreset, { readonly short: string; readonly full: string }> = {
  iso: { short: "Iso", full: "Iso 3D" },
  front: { short: "Ön", full: "Ön (XZ)" },
  side: { short: "Yan", full: "Yan (YZ)" },
  top: { short: "Üst", full: "Üst (XY)" },
};

const ENGINE_LABELS: Record<PhysicsEngine, string> = {
  kinematic: "HIYELX Kinematic",
  mujoco: "HIYELX MuJoCo",
  pybullet: "HIYELX PyBullet",
};

const PART_COLORS = ["#2563eb", "#d97706", "#059669", "#7c3aed", "#e11d48"] as const;

function buildSparkPath(values: readonly number[], width: number, height: number): string {
  if (values.length === 0) return "";
  const maxAbs = Math.max(0.25, ...values.map((v) => Math.abs(v)));
  return values
    .map((val, idx) => {
      const x = values.length === 1 ? width / 2 : (idx / (values.length - 1)) * width;
      const y = height / 2 - (val / maxAbs) * (height * 0.4);
      return `${idx === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
}

export function SimulationStageView({
  projectTemplate,
  robotConfig = null,
  configRevision = 0,
  physicsEngine,
  onChangePhysicsEngine,
  onEmitFaultLog,
  sharedScene: externalScene,
  onChangeSharedScene,
  motionHandoff = null,
  onOpenMotion,
}: {
  readonly projectTemplate: string | null | undefined;
  readonly robotConfig?: RobotConfig | null;
  readonly configRevision?: number;
  readonly physicsEngine: PhysicsEngine;
  readonly onChangePhysicsEngine: (engine: PhysicsEngine) => void;
  readonly onEmitFaultLog: (record: StructuredLogRecord) => void;
  readonly sharedScene?: SharedSimulationScene;
  readonly onChangeSharedScene?: (next: SharedSimulationScene) => void;
  readonly motionHandoff?: SharedMotionHandoff | null;
  readonly onOpenMotion?: () => void;
}) {
  const chain = useMemo(
    () =>
      buildKinematicChainFromRobotConfig(robotConfig) ?? getPresetKinematicChain(projectTemplate),
    [projectTemplate, robotConfig],
  );
  const maxReachM = useMemo(() => getChainMaxReachM(chain), [chain]);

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

  const [joints, setJoints] = useState<Record<string, number>>(() =>
    getDefaultJointPositions(chain),
  );
  const [gripperApertureM, setGripperApertureM] = useState<number>(
    () => chain.gripper?.maxApertureM ?? 0.06,
  );
  const [graspedPartId, setGraspedPartId] = useState<string | null>(null);
  const [placedPartIds, setPlacedPartIds] = useState<ReadonlySet<string>>(() => new Set());
  const [simTimeS, setSimTimeS] = useState<number>(0);
  const [stepCount, setStepCount] = useState<number>(0);
  const [running, setRunning] = useState<boolean>(false);
  const [safeStopped, setSafeStopped] = useState<boolean>(false);
  const [lastFaultReason, setLastFaultReason] = useState<string | null>(null);
  const [activeFault, setActiveFault] = useState<SimulationFaultKind | null>(null);
  const [readOnlyLocked, setReadOnlyLocked] = useState<boolean>(true);
  const [streamHz, setStreamHz] = useState<(typeof STREAM_HZ_OPTIONS)[number]>(20);
  const [speedMult, setSpeedMult] = useState<(typeof SPEED_OPTIONS)[number]>(1.0);
  const [scenarioId, setScenarioId] = useState<ScenarioId>(() =>
    motionHandoff ? "motion_handoff" : chain.gripper ? "conveyor_pick" : "obstacle_scan",
  );

  // Auto-select Motion Handoff mode & reset clock whenever a fresh trajectory arrives from Motion
  useEffect(() => {
    if (!motionHandoff) return;
    setScenarioId("motion_handoff");
    setSimTimeS(0);
    setStepCount(0);
    setGraspedPartId(null);
    setPlacedPartIds(new Set());
    setSafeStopped(false);
    setActiveFault(null);
    setLastFaultReason(null);
  }, [motionHandoff?.updatedAt]);

  const [inspectorOpen, setInspectorOpen] = useState<boolean>(true);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>("scene");
  const [activeTool, setActiveTool] = useState<RailTool>("select");
  const [telemetryOpen, setTelemetryOpen] = useState<boolean>(false);
  const [layersPopoverOpen, setLayersPopoverOpen] = useState<boolean>(false);

  const [camera, setCamera] = useState<StageCameraPreset>("iso");
  const [orbitYawDeg, setOrbitYawDeg] = useState<number>(0);
  const [showDome, setShowDome] = useState<boolean>(true);
  const [showTrail, setShowTrail] = useState<boolean>(true);
  const [showObstacles, setShowObstacles] = useState<boolean>(true);
  const [showMeasure, setShowMeasure] = useState<boolean>(true);
  const [showFrames, setShowFrames] = useState<boolean>(false);

  const [selectedWorkpieceId, setSelectedWorkpieceId] = useState<string | null>(
    () => scene.workpieces[0]?.id ?? null,
  );

  const [latencyMs, setLatencyMs] = useState<number>(140);
  const [torquePct, setTorquePct] = useState<number>(160);

  const ringRef = useRef(new TelemetryRingBuffer<SimTelemetrySample>(RING_BUFFER_CAPACITY));
  const trailRef = useRef<(readonly [number, number, number])[]>([]);
  const seqRef = useRef(0);
  const conveyorPickPhaseRef = useRef<{
    phase: "seek" | "descend" | "carry" | "release";
    targetId: string | null;
    phaseTimerS: number;
  }>({ phase: "seek", targetId: null, phaseTimerS: 0 });

  const [samples, setSamples] = useState<readonly SimTelemetrySample[]>([]);
  const [trailPoints, setTrailPoints] = useState<readonly (readonly [number, number, number])[]>(
    [],
  );
  const [droppedCount, setDroppedCount] = useState<number>(0);

  useEffect(() => {
    setJoints(getDefaultJointPositions(chain));
    setGripperApertureM(chain.gripper?.maxApertureM ?? 0.06);
    if (!motionHandoff) {
      setScenarioId(chain.gripper ? "conveyor_pick" : "obstacle_scan");
    }
    setGraspedPartId(null);
    setPlacedPartIds(new Set());
    setSimTimeS(0);
    setStepCount(0);
    setRunning(false);
    setSafeStopped(false);
    setLastFaultReason(null);
    setActiveFault(null);
    ringRef.current.clear();
    trailRef.current = [];
    seqRef.current = 0;
    conveyorPickPhaseRef.current = { phase: "seek", targetId: null, phaseTimerS: 0 };
    setSamples([]);
    setTrailPoints([]);
    setDroppedCount(0);
  }, [chain, configRevision]);

  function advancePhysicsStep() {
    if (safeStopped) return;
    const dt = 0.02 * speedMult;
    const nextTime = Number((simTimeS + dt).toFixed(3));
    const nextStep = stepCount + 1;
    const maxGrip = chain.gripper?.maxApertureM ?? 0.06;

    let nextJoints: Record<string, number> = { ...joints };
    let nextAperture = gripperApertureM;
    let nextGrasped = graspedPartId;
    let nextPlaced = placedPartIds;

    const currentLinks = computeLinkPositions(chain, joints);
    const currentEe = currentLinks[currentLinks.length - 1] ?? ([0, 0, 0.25] as const);

    // MODE 1: Executing Exact 50 Hz Trajectory Handed Off from Motion Planning
    if (scenarioId === "motion_handoff" && motionHandoff && motionHandoff.trajectory.points.length > 0) {
      const pts = motionHandoff.trajectory.points;
      const dur = Math.max(0.02, motionHandoff.trajectory.durationS);
      const loopT = nextTime % dur;
      const frameIdx = Math.min(pts.length - 1, Math.floor((loopT / dur) * pts.length));
      const pt = pts[frameIdx]!;
      nextJoints = {};
      for (let k = 0; k < motionHandoff.trajectory.jointNames.length; k += 1) {
        nextJoints[motionHandoff.trajectory.jointNames[k]!] = pt.positions[k] ?? 0;
      }
      nextAperture = pt.gripperApertureM ?? maxGrip;
      nextGrasped = pt.graspedObjectId ?? null;
      if (pt.stepAction === "release" && scene.workpieces[0]) {
        const updated = new Set(placedPartIds);
        updated.add(pt.graspedObjectId ?? scene.workpieces[0].id);
        nextPlaced = updated;
      } else if (frameIdx < 3 && placedPartIds.size > 0) {
        nextPlaced = new Set();
      }
    }
    // MODE 2: Real-Time Dynamic Conveyor Intercept & Pick (tracks moving & accelerating parts!)
    else if (scenarioId === "conveyor_pick") {
      const worldNow = evaluateDynamicWorld(nextTime, scene, {
        graspedPartId: nextGrasped,
        eeWorld: currentEe,
        placedPartIds: nextPlaced,
      });
      const fsm = conveyorPickPhaseRef.current;
      let targetPose: { x: number; y: number; z: number } = {
        x: Math.min(0.24, maxReachM * 0.45),
        y: 0,
        z: 0.28,
      };

      if (fsm.phase === "seek") {
        nextAperture = maxGrip;
        // Find nearest unplaced workpiece within reachable corridor (preferring conveyor parts)
        const candidate =
          worldNow.workpieces
            .filter((w) => !w.placed && !w.grasped)
            .sort((a, b) => {
              const da = Math.hypot(a.worldPos[0], a.worldPos[1]);
              const db = Math.hypot(b.worldPos[0], b.worldPos[1]);
              return da - db;
            })[0] ?? null;

        if (candidate) {
          // 120 ms velocity lead prediction for moving belt interception
          const predX = candidate.worldPos[0] + candidate.worldVel[0] * 0.12;
          const predY = candidate.worldPos[1] + candidate.worldVel[1] * 0.12;
          targetPose = { x: predX, y: predY, z: candidate.worldPos[2] + 0.075 };
          const distXY = Math.hypot(currentEe[0] - predX, currentEe[1] - predY);
          if (distXY < 0.08 && Math.hypot(predX, predY) < maxReachM * 0.88) {
            fsm.phase = "descend";
            fsm.targetId = candidate.spec.id;
            fsm.phaseTimerS = 0;
          }
        }
      } else if (fsm.phase === "descend") {
        const target = worldNow.workpieces.find((w) => w.spec.id === fsm.targetId);
        if (!target) {
          fsm.phase = "seek";
        } else {
          targetPose = {
            x: target.worldPos[0],
            y: target.worldPos[1],
            z: target.worldPos[2] + 0.02,
          };
          fsm.phaseTimerS += dt;
          if (fsm.phaseTimerS >= 0.32) {
            nextGrasped = target.spec.id;
            nextAperture = Math.min(0.022, maxGrip * 0.4);
            fsm.phase = "carry";
            fsm.phaseTimerS = 0;
          }
        }
      } else if (fsm.phase === "carry") {
        nextAperture = Math.min(0.022, maxGrip * 0.4);
        targetPose = {
          x: scene.dropZone[0],
          y: scene.dropZone[1],
          z: scene.dropZone[2] + 0.09,
        };
        fsm.phaseTimerS += dt;
        if (fsm.phaseTimerS >= 0.72) {
          fsm.phase = "release";
          fsm.phaseTimerS = 0;
        }
      } else {
        targetPose = {
          x: scene.dropZone[0],
          y: scene.dropZone[1],
          z: scene.dropZone[2] + 0.045,
        };
        nextAperture = maxGrip;
        if (nextGrasped) {
          const updated = new Set(nextPlaced);
          updated.add(nextGrasped);
          nextPlaced = updated;
          nextGrasped = null;
        }
        fsm.phaseTimerS += dt;
        if (fsm.phaseTimerS >= 0.35) {
          fsm.phase = "seek";
          fsm.targetId = null;
          fsm.phaseTimerS = 0;
          // Auto-recycle pallet once all parts placed so demo loops seamlessly
          if (nextPlaced.size >= scene.workpieces.length && scene.workpieces.length > 0) {
            nextPlaced = new Set();
          }
        }
      }

      const ik = solveIk(chain, targetPose, joints, { avoidCollision: false });
      const alpha = Math.min(1, dt * 6.5);
      nextJoints = {};
      for (const spec of chain.joints) {
        const prevVal = joints[spec.name] ?? 0;
        const goalVal = ik.joints[spec.name] ?? prevVal;
        nextJoints[spec.name] = prevVal + (goalVal - prevVal) * alpha;
      }
    }
    // MODE 3: Verification Sweeps (Pick & Place / Limit Sweep / Obstacle Scan / Fault Stress)
    else {
      const speedGain =
        scenarioId === "limit_sweep"
          ? 1.8
          : scenarioId === "fault_stress"
            ? 1.4
            : scenarioId === "obstacle_scan"
              ? 0.85
              : 1.0;
      const ampGain =
        scenarioId === "limit_sweep"
          ? 0.36
          : scenarioId === "fault_stress"
            ? 0.3
            : scenarioId === "obstacle_scan"
              ? 0.2
              : 0.24;
      nextJoints = {};
      for (let i = 0; i < chain.joints.length; i += 1) {
        const spec = chain.joints[i]!;
        const mid = 0.5 * (spec.limit.lowerRad + spec.limit.upperRad);
        const amp = ampGain * (spec.limit.upperRad - spec.limit.lowerRad);
        nextJoints[spec.name] = mid + amp * Math.sin(nextTime * speedGain * (1.1 + i * 0.25));
      }
    }

    const leadSpec = chain.joints[0];
    const leadPos = leadSpec ? (nextJoints[leadSpec.name] ?? 0) : 0;
    const prevLeadPos = leadSpec ? (joints[leadSpec.name] ?? leadPos) : 0;
    const leadVel = (leadPos - prevLeadPos) / dt;
    const leadTorque = Number((0.24 * Math.cos(nextTime * 1.4) + 0.08 * leadVel).toFixed(3));

    const nextLinks = computeLinkPositions(chain, nextJoints);
    const ee = nextLinks[nextLinks.length - 1] ?? ([0, 0, 0] as const);
    trailRef.current = [...trailRef.current.slice(-56), ee];

    seqRef.current += 1;
    ringRef.current.push({
      seq: seqRef.current,
      simTimeS: nextTime,
      positionRad: leadPos,
      velocityRadS: leadVel,
      torqueNm: leadTorque,
    });

    setJoints(nextJoints);
    setGripperApertureM(nextAperture);
    setGraspedPartId(nextGrasped);
    setPlacedPartIds(nextPlaced);
    setSimTimeS(nextTime);
    setStepCount(nextStep);
    setSamples(ringRef.current.toArray());
    setTrailPoints(trailRef.current);
    setDroppedCount(ringRef.current.droppedCount);
  }

  useEffect(() => {
    if (!running || safeStopped) return;
    const intervalMs = Math.round(1000 / streamHz);
    const id = window.setInterval(() => {
      advancePhysicsStep();
    }, intervalMs);
    return () => window.clearInterval(id);
  });

  function triggerSafeStop(reason: string, faultKind: SimulationFaultKind | null = null) {
    setRunning(false);
    setSafeStopped(true);
    setActiveFault(faultKind);
    setLastFaultReason(reason);

    seqRef.current += 1;
    const seq = seqRef.current;
    const diagnosis = classifyFault(reason);
    onEmitFaultLog({
      schema_version: "1",
      sequence_number: seq,
      timestamp_utc: new Date().toISOString(),
      level: "ERROR",
      source: `hiyelx.sim.${physicsEngine}`,
      correlation_id: `sim-${chain.id}-seq-${seq}`,
      fault_code: diagnosis.faultCode,
      message: reason,
    });
  }

  function handleInjectFault(kind: SimulationFaultKind) {
    if (readOnlyLocked) return;
    const reasons: Record<SimulationFaultKind, string> = {
      torque_saturation: `torque_saturation on joint_2: ${torquePct}% of max_torque_nm (safe_stop triggered)`,
      latency: `latency ${latencyMs.toFixed(1)} ms exceeded deadline 100.0 ms (safe_stop triggered)`,
      packet_loss: "packet_loss exceeded 3 consecutive drops (safe_stop triggered)",
      sensor_disconnect: "sensor_disconnect detected on base_imu (safe_stop triggered)",
      obstacle_collision:
        "obstacle_collision detected: clearance 9.2 mm < 15.0 mm (safe_stop triggered)",
    };
    triggerSafeStop(reasons[kind], kind);
  }

  function handleResetSimulation() {
    setRunning(false);
    setSafeStopped(false);
    setActiveFault(null);
    setLastFaultReason(null);
    setSimTimeS(0);
    setStepCount(0);
    setGraspedPartId(null);
    setPlacedPartIds(new Set());
    setJoints(getDefaultJointPositions(chain));
    setGripperApertureM(chain.gripper?.maxApertureM ?? 0.06);
    conveyorPickPhaseRef.current = { phase: "seek", targetId: null, phaseTimerS: 0 };
    ringRef.current.clear();
    trailRef.current = [];
    setSamples([]);
    setTrailPoints([]);
    setDroppedCount(0);
  }

  function handleAddObstacle() {
    const idx = scene.obstacles.length + 1;
    updateScene((prev) => ({
      ...prev,
      obstacles: [
        ...prev.obstacles,
        {
          id: `obs-${Date.now().toString(36)}-${idx}`,
          label: `Obstacle #${idx}`,
          x: Number((-0.18 + (idx % 3) * 0.16).toFixed(2)),
          y: Number((0.14 - (idx % 2) * 0.24).toFixed(2)),
          z: 0.14,
          sizeM: 0.09,
        },
      ],
    }));
  }

  function handleAddConveyor() {
    const idx = scene.conveyors.length + 1;
    const newConv: ConveyorBeltSpec = {
      id: `conv-${Date.now().toString(36)}-${idx}`,
      name: `Conveyor #${idx}`,
      position: [Number((-0.26 + (idx % 2) * 0.54).toFixed(2)), -0.18, 0.14],
      lengthM: 0.68,
      widthM: 0.14,
      heightM: 0.14,
      yawDeg: idx % 2 === 0 ? 0 : 90,
      running: true,
      speedMps: 0.1,
      accelMps2: 0.02,
      maxSpeedMps: 0.5,
      loopRespawn: true,
    };
    updateScene((prev) => ({
      ...prev,
      conveyors: [...prev.conveyors, newConv],
    }));
  }

  function handleUpdateConveyor(id: string, patch: Partial<ConveyorBeltSpec>) {
    updateScene((prev) => ({
      ...prev,
      conveyors: prev.conveyors.map((c) => (c.id === id ? { ...c, ...patch } : c)),
    }));
  }

  function handleRemoveConveyor(id: string) {
    updateScene((prev) => ({
      ...prev,
      conveyors: prev.conveyors.filter((c) => c.id !== id),
      workpieces: prev.workpieces.map((w) =>
        w.conveyorId === id ? { ...w, conveyorId: null } : w,
      ),
    }));
  }

  function handleAddWorkpiece(shape: WorkpieceShape) {
    const idx = scene.workpieces.length + 1;
    const defaultConv = scene.conveyors[0] ?? null;
    const labelMap: Record<WorkpieceShape, string> = {
      box: "Crate",
      cylinder: "Cylinder",
      sphere: "Sphere",
    };
    const newPart: DynamicWorkpiece = {
      id: `part-${Date.now().toString(36)}-${idx}`,
      name: `${labelMap[shape]} #${idx}`,
      shape,
      position: [0.05 * ((idx % 4) - 1), -0.22, 0.024],
      velocity: defaultConv ? [0, 0, 0] : [0.05, 0, 0],
      acceleration: [0, 0, 0],
      sizeM: 0.042,
      massKg: 0.2,
      color: PART_COLORS[idx % PART_COLORS.length]!,
      conveyorId: defaultConv ? defaultConv.id : null,
      beltOffsetM: Number((-0.24 + ((idx * 0.11) % 0.44)).toFixed(2)),
    };
    updateScene((prev) => ({
      ...prev,
      workpieces: [...prev.workpieces, newPart],
    }));
    setSelectedWorkpieceId(newPart.id);
  }

  function handleUpdateWorkpiece(id: string, patch: Partial<DynamicWorkpiece>) {
    updateScene((prev) => ({
      ...prev,
      workpieces: prev.workpieces.map((w) => (w.id === id ? { ...w, ...patch } : w)),
    }));
  }

  function handleRemoveWorkpiece(id: string) {
    updateScene((prev) => ({
      ...prev,
      workpieces: prev.workpieces.filter((w) => w.id !== id),
    }));
    if (selectedWorkpieceId === id) {
      setSelectedWorkpieceId(scene.workpieces.find((w) => w.id !== id)?.id ?? null);
    }
  }

  function handleCycleSpeed() {
    const idx = SPEED_OPTIONS.indexOf(speedMult);
    setSpeedMult(SPEED_OPTIONS[(idx + 1) % SPEED_OPTIONS.length]!);
  }

  const activeJoints: JointPositions = joints;
  const diag = useMemo(() => analyzePose(chain, activeJoints), [chain, activeJoints]);
  const rawLinks = useMemo(() => computeLinkPositions(chain, activeJoints), [chain, activeJoints]);
  const eeWorld = rawLinks[rawLinks.length - 1] ?? ([0, 0, 0.25] as const);

  const liveWorld = useMemo(
    () =>
      evaluateDynamicWorld(simTimeS, scene, {
        graspedPartId,
        eeWorld,
        placedPartIds,
      }),
    [simTimeS, scene, graspedPartId, eeWorld, placedPartIds],
  );

  const nearestObstacle = useMemo(() => {
    if (scene.obstacles.length === 0) return null;
    let bestObs = scene.obstacles[0]!;
    let bestM = Number.POSITIVE_INFINITY;
    for (const obs of scene.obstacles) {
      const dx = Math.max(0, Math.abs(eeWorld[0] - obs.x) - obs.sizeM * 0.5);
      const dy = Math.max(0, Math.abs(eeWorld[1] - obs.y) - obs.sizeM * 0.5);
      const dz = Math.max(0, Math.abs(eeWorld[2] - obs.z) - obs.sizeM * 0.5);
      const dist = Math.hypot(dx, dy, dz);
      if (dist < bestM) {
        bestM = dist;
        bestObs = obs;
      }
    }
    return { obstacle: bestObs, clearanceMm: bestM * 1000 };
  }, [eeWorld, scene.obstacles]);

  const clearanceMm = nearestObstacle?.clearanceMm ?? diag.clearance.minClearanceMm;
  const clearanceSafe = clearanceMm >= 25;

  const posSeries = samples.map((s) => s.positionRad);
  const velSeries = samples.map((s) => s.velocityRadS);
  const trqSeries = samples.map((s) => s.torqueNm);
  const latestSample = samples[samples.length - 1];
  const imuConnected = activeFault !== "sensor_disconnect";
  const scrubPct = Math.min(100, (simTimeS / 8) * 100);

  const selectedWp =
    scene.workpieces.find((w) => w.id === selectedWorkpieceId) ?? scene.workpieces[0] ?? null;

  return (
    <section
      aria-label="Live 3D Simulation and Verification Stage"
      className="relative flex min-h-[600px] flex-1 flex-col overflow-hidden bg-[#eef3f9] text-xs text-slate-900 select-none"
    >
      {/* 100% FULL-SCREEN REAL PBR WEBGL THREE.JS ROBOTICS STAGE */}
      <div className="relative flex flex-1 overflow-hidden">
        <WebGLRobotStage
          ariaLabel="Live 3D Simulation Robot Viewport"
          chain={chain}
          maxReachM={maxReachM}
          activeJoints={activeJoints}
          gripperApertureM={gripperApertureM}
          cameraPreset={camera}
          orbitYawOffsetDeg={orbitYawDeg}
          safeStopped={safeStopped}
          colliding={diag.clearance.colliding}
          showDome={showDome}
          showTrail={showTrail}
          showObstacles={showObstacles}
          showFrames={showFrames}
          conveyors={liveWorld.conveyors}
          workpieces={liveWorld.workpieces}
          obstacles={scene.obstacles}
          dropZone={scene.dropZone}
          planned={scenarioId === "motion_handoff" ? motionHandoff?.trajectory ?? null : null}
          steps={scenarioId === "motion_handoff" ? motionHandoff?.steps ?? [] : []}
          trailPoints={trailPoints}
          selectedWorkpieceId={selectedWorkpieceId}
        />

        {/* Floating Top-Left Context Pill + Logical Back-Link to Motion Planning */}
        <div className="pointer-events-none absolute top-4 left-4 z-10 flex flex-wrap items-center gap-2">
          <div className="pointer-events-auto inline-flex items-center gap-2 rounded-xl border border-slate-200/90 bg-white/92 px-3 py-1.5 shadow-xs backdrop-blur-xl">
            <span className="rounded-md bg-emerald-600 px-1.5 py-0.5 font-mono text-[9.5px] font-bold tracking-wider text-white uppercase">
              3 · Physics Twin
            </span>
            <span className="font-semibold tracking-[0.04em] text-slate-900">HIYELX Robotics</span>
            <span className="text-slate-300">/</span>
            <span className="font-medium text-slate-700">{CAMERA_LABELS[camera].full}</span>
            <span className="text-slate-300">·</span>
            <span className="text-slate-600">{ENGINE_LABELS[physicsEngine]}</span>
            <span className="text-slate-300">·</span>
            <span className="font-mono text-[10.5px] text-slate-500">
              {chain.joints.length}-DOF · R {maxReachM.toFixed(2)}m
            </span>
          </div>

          {onOpenMotion && (
            <button
              type="button"
              onClick={onOpenMotion}
              className="pointer-events-auto inline-flex items-center gap-1.5 rounded-xl border border-slate-200/90 bg-white/92 px-3 py-1.5 text-[11px] font-semibold text-slate-700 shadow-xs backdrop-blur-xl transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Edit Motion Plan
            </button>
          )}

          {motionHandoff && scenarioId === "motion_handoff" && (
            <span className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50/95 px-3 py-1 font-mono text-[10.5px] font-semibold text-emerald-700 shadow-xs backdrop-blur-xl">
              <Workflow className="h-3 w-3" aria-hidden="true" />
              Motion Plan Active · {motionHandoff.trajectory.points.length} pts @ 50 Hz
              {motionHandoff.signature ? ` · sig:${motionHandoff.signature.slice(0, 8)}` : ""}
            </span>
          )}
        </div>

        {/* Floating Top-Right Safety Status, Read-Only Lock, Safe Stop & Inspector Toggle */}
        <div
          className={`absolute top-4 z-10 flex items-center gap-2 transition-all ${
            inspectorOpen ? "right-[368px]" : "right-4"
          }`}
        >
          <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200/90 bg-white/92 px-3 py-1 font-mono text-[10.5px] font-medium text-slate-700 shadow-xs backdrop-blur-xl">
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                safeStopped
                  ? "bg-rose-500"
                  : running
                    ? "bg-emerald-500"
                    : "bg-slate-400"
              }`}
            />
            {safeStopped ? "SAFE-STOP ACTIVE" : running ? "50 Hz · Running" : "50 Hz · Ready"}
          </span>

          <button
            type="button"
            onClick={() => setReadOnlyLocked((locked) => !locked)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-[11px] font-medium shadow-xs backdrop-blur-xl transition ${
              readOnlyLocked
                ? "border-slate-200 bg-white/92 text-slate-700 hover:border-slate-300 hover:bg-white"
                : "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
            }`}
          >
            {readOnlyLocked ? (
              <>
                <Lock className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                Read-Only Locked
              </>
            ) : (
              <>
                <Unlock className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                Controls Unlocked
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() =>
              safeStopped
                ? handleResetSimulation()
                : triggerSafeStop("Operator triggered emergency safe_stop()")
            }
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-[11px] font-semibold shadow-xs backdrop-blur-xl transition ${
              safeStopped
                ? "border-rose-600 bg-rose-600 text-white hover:bg-rose-700"
                : "border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-600 hover:text-white"
            }`}
          >
            <AlertOctagon className="h-3.5 w-3.5" aria-hidden="true" />
            {safeStopped ? "Reset Sim" : "Safe Stop"}
          </button>

          <button
            type="button"
            aria-label={inspectorOpen ? "Collapse simulation inspector" : "Expand simulation inspector"}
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

        {/* Floating Safe-Stop Alert Pill */}
        {lastFaultReason && (
          <div
            role="alert"
            className="absolute top-16 left-1/2 z-10 flex -translate-x-1/2 items-center gap-2 rounded-full border border-rose-200 bg-rose-50/95 px-4 py-1.5 text-[11px] text-rose-800 shadow-md backdrop-blur-xl"
          >
            <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-rose-600" aria-hidden="true" />
            <span className="font-mono font-semibold">
              {classifyFault(lastFaultReason).faultCode}
            </span>
            <span>· {lastFaultReason}</span>
          </div>
        )}

        {/* Floating Left Slim Tool Rail (Deduplicated: Select, Add Obstacle, Measure, Layers) */}
        <aside
          aria-label="Viewport tools"
          className="absolute top-1/2 left-4 z-10 flex -translate-y-1/2 flex-col gap-1 rounded-2xl border border-slate-200/90 bg-white/92 p-1.5 shadow-[0_8px_28px_rgba(15,23,42,0.08)] backdrop-blur-xl"
        >
          <button
            type="button"
            title="Select"
            aria-label="Select tool"
            onClick={() => {
              setActiveTool("select");
              setLayersPopoverOpen(false);
            }}
            className={`grid h-8 w-8 place-items-center rounded-lg transition ${
              activeTool === "select"
                ? "bg-blue-50 text-blue-600"
                : "text-slate-500 hover:bg-slate-100 hover:text-slate-900"
            }`}
          >
            <MousePointer2 className="h-4 w-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            title="Add obstacle"
            aria-label={`Add Obstacle (${scene.obstacles.length})`}
            onClick={() => {
              setActiveTool("obstacle");
              handleAddObstacle();
            }}
            className={`grid h-8 w-8 place-items-center rounded-lg transition ${
              activeTool === "obstacle"
                ? "bg-blue-50 text-blue-600"
                : "text-slate-500 hover:bg-slate-100 hover:text-slate-900"
            }`}
          >
            <Box className="h-4 w-4" aria-hidden="true" />
          </button>

          <div className="mx-1.5 my-0.5 h-px bg-slate-200" />

          <button
            type="button"
            title="Toggle clearance measurement"
            aria-label="Toggle clearance measurement"
            aria-pressed={showMeasure}
            onClick={() => {
              setActiveTool("measure");
              setShowMeasure((v) => !v);
            }}
            className={`grid h-8 w-8 place-items-center rounded-lg transition ${
              showMeasure
                ? "bg-blue-50 text-blue-600"
                : "text-slate-500 hover:bg-slate-100 hover:text-slate-900"
            }`}
          >
            <Ruler className="h-4 w-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            title="Viewport layers"
            aria-label="Toggle viewport layers"
            onClick={() => {
              setActiveTool("layers");
              setLayersPopoverOpen((v) => !v);
            }}
            className={`grid h-8 w-8 place-items-center rounded-lg transition ${
              layersPopoverOpen
                ? "bg-blue-50 text-blue-600"
                : "text-slate-500 hover:bg-slate-100 hover:text-slate-900"
            }`}
          >
            <Layers className="h-4 w-4" aria-hidden="true" />
          </button>
        </aside>

        {/* Floating Layers Popover */}
        {layersPopoverOpen && (
          <div className="absolute top-1/2 left-[68px] z-20 flex w-48 -translate-y-1/2 flex-col gap-1 rounded-xl border border-slate-200 bg-white/95 p-2.5 shadow-lg backdrop-blur-xl">
            <span className="px-2 py-0.5 text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
              3D Viewport Layers
            </span>
            {[
              { label: "Workspace Envelope", active: showDome, toggle: () => setShowDome((v) => !v) },
              { label: "Trajectory Trail", active: showTrail, toggle: () => setShowTrail((v) => !v) },
              {
                label: "Scene Obstacles",
                active: showObstacles,
                toggle: () => setShowObstacles((v) => !v),
              },
              {
                label: "TF Coordinate Frames",
                active: showFrames,
                toggle: () => setShowFrames((v) => !v),
              },
            ].map((layer) => (
              <button
                key={layer.label}
                type="button"
                aria-pressed={layer.active}
                onClick={layer.toggle}
                className="flex items-center justify-between rounded-lg px-2 py-1.5 text-left text-[11px] font-medium text-slate-700 transition hover:bg-slate-100"
              >
                <span>{layer.label}</span>
                <span
                  className={`h-2 w-2 rounded-full ${layer.active ? "bg-blue-600" : "bg-slate-300"}`}
                />
              </button>
            ))}
          </div>
        )}

        {/* SINGLE FLOATING COLLAPSIBLE RIGHT SIMULATION INSPECTOR (340px) */}
        {inspectorOpen && (
          <aside
            aria-label="Simulation inspector"
            className="absolute top-4 right-4 bottom-4 z-10 flex w-[340px] flex-col gap-3.5 rounded-2xl border border-slate-200/90 bg-white/94 p-4 shadow-[0_12px_36px_rgba(15,23,42,0.09)] backdrop-blur-2xl"
          >
            {/* 3-Tab Segmented Control */}
            <div
              role="tablist"
              aria-label="Inspector tabs"
              className="grid grid-cols-3 rounded-xl border border-slate-200/80 bg-slate-100/80 p-1"
            >
              {(
                [
                  { id: "scene" as const, label: "Scene" },
                  { id: "physics" as const, label: "Physics" },
                  { id: "faults" as const, label: "Faults" },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={inspectorTab === tab.id}
                  onClick={() => setInspectorTab(tab.id)}
                  className={`rounded-lg py-1.5 text-[11.5px] font-medium transition ${
                    inspectorTab === tab.id
                      ? "bg-white text-slate-900 shadow-2xs"
                      : "text-slate-500 hover:text-slate-900"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto pr-0.5">
              {/* TAB 1: CONVEYORS, DYNAMIC WORKPIECES (VELOCITY/ACCEL/BINDING) & TELEMETRY */}
              {inspectorTab === "scene" && (
                <>
                  {/* Execution Mode / Active Scenario */}
                  <div className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between text-[11px] font-medium text-slate-500">
                      <span>Execution Mode</span>
                      <span className="font-mono text-[10.5px] text-slate-400">
                        steps = {stepCount}
                      </span>
                    </div>
                    <select
                      aria-label="Simulation scenario"
                      value={scenarioId}
                      onChange={(event) => setScenarioId(event.target.value as ScenarioId)}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-1.5 text-[11.5px] font-medium text-slate-900 outline-none transition hover:border-slate-300 focus:border-blue-500"
                    >
                      {motionHandoff && (
                        <option value="motion_handoff">
                          Planned Motion Handoff ({motionHandoff.trajectory.points.length} pts · 50 Hz)
                        </option>
                      )}
                      <option value="conveyor_pick">
                        Dynamic Conveyor Pick — Live Belt Intercept
                      </option>
                      <option value="pick_and_place">Pick &amp; Place — Target A → B · 50 Hz</option>
                      <option value="limit_sweep">Hız Sınır Testi — Max RPM / Tork zarfı</option>
                      <option value="obstacle_scan">Engel Tarama — Clearance ≥ 25 mm</option>
                      <option value="fault_stress">Stress &amp; Fault — Otomatik safe_stop()</option>
                    </select>
                  </div>

                  {/* Industrial Conveyor Belts */}
                  <div className="space-y-2 rounded-2xl border border-slate-200/90 bg-slate-50/60 p-3">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold tracking-wider text-slate-600 uppercase">
                        Conveyor Belts ({scene.conveyors.length})
                      </span>
                      <button
                        type="button"
                        onClick={handleAddConveyor}
                        className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10.5px] font-semibold text-blue-700 hover:bg-blue-600 hover:text-white"
                      >
                        <Plus className="h-3 w-3" aria-hidden="true" />
                        Conveyor
                      </button>
                    </div>

                    {liveWorld.conveyors.map(({ spec, instantSpeedMps }) => (
                      <div
                        key={spec.id}
                        className="space-y-2 rounded-xl border border-slate-200 bg-white p-2.5"
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="truncate font-semibold text-slate-900">{spec.name}</span>
                          <div className="flex items-center gap-1">
                            <span className="font-mono text-[10px] font-medium text-blue-700">
                              v={instantSpeedMps.toFixed(2)} m/s
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                handleUpdateConveyor(spec.id, { running: !spec.running })
                              }
                              className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${
                                spec.running
                                  ? "bg-emerald-50 text-emerald-700"
                                  : "bg-amber-50 text-amber-700"
                              }`}
                            >
                              {spec.running ? "Run" : "Stop"}
                            </button>
                            <button
                              type="button"
                              aria-label={`Delete ${spec.name}`}
                              onClick={() => handleRemoveConveyor(spec.id)}
                              className="rounded p-0.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                            >
                              <Trash2 className="h-3 w-3" aria-hidden="true" />
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="flex justify-between font-mono text-[9.5px] text-slate-500">
                              <span>Speed (m/s)</span>
                              <span className="text-slate-800">{spec.speedMps.toFixed(2)}</span>
                            </label>
                            <input
                              aria-label={`${spec.name} speed`}
                              type="range"
                              min={-0.35}
                              max={0.35}
                              step={0.01}
                              value={spec.speedMps}
                              onChange={(e) =>
                                handleUpdateConveyor(spec.id, { speedMps: Number(e.target.value) })
                              }
                              className="w-full accent-blue-600"
                            />
                          </div>
                          <div>
                            <label className="flex justify-between font-mono text-[9.5px] text-slate-500">
                              <span>Accel (m/s²)</span>
                              <span className="text-amber-700">{spec.accelMps2.toFixed(2)}</span>
                            </label>
                            <input
                              aria-label={`${spec.name} acceleration`}
                              type="range"
                              min={-0.15}
                              max={0.25}
                              step={0.01}
                              value={spec.accelMps2}
                              onChange={(e) =>
                                handleUpdateConveyor(spec.id, { accelMps2: Number(e.target.value) })
                              }
                              className="w-full accent-amber-600"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-3 gap-1.5 font-mono text-[10px]">
                          <label className="flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5">
                            <span className="text-slate-400">X</span>
                            <input
                              aria-label={`${spec.name} X`}
                              type="number"
                              step={0.02}
                              value={spec.position[0]}
                              onChange={(e) =>
                                handleUpdateConveyor(spec.id, {
                                  position: [
                                    Number(e.target.value) || 0,
                                    spec.position[1],
                                    spec.position[2],
                                  ],
                                })
                              }
                              className="w-full bg-transparent outline-none"
                            />
                          </label>
                          <label className="flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5">
                            <span className="text-slate-400">Y</span>
                            <input
                              aria-label={`${spec.name} Y`}
                              type="number"
                              step={0.02}
                              value={spec.position[1]}
                              onChange={(e) =>
                                handleUpdateConveyor(spec.id, {
                                  position: [
                                    spec.position[0],
                                    Number(e.target.value) || 0,
                                    spec.position[2],
                                  ],
                                })
                              }
                              className="w-full bg-transparent outline-none"
                            />
                          </label>
                          <label className="flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5">
                            <span className="text-slate-400">Yaw</span>
                            <input
                              aria-label={`${spec.name} Yaw`}
                              type="number"
                              step={15}
                              value={spec.yawDeg}
                              onChange={(e) =>
                                handleUpdateConveyor(spec.id, {
                                  yawDeg: Number(e.target.value) || 0,
                                })
                              }
                              className="w-full bg-transparent outline-none"
                            />
                          </label>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Dynamic 3D Workpieces (Add/Remove/Reposition/Conveyor-Bind/Velocity+Accel) */}
                  <div className="space-y-2 rounded-2xl border border-slate-200/90 bg-slate-50/60 p-3">
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[11px] font-semibold tracking-wider text-slate-600 uppercase">
                        Dynamic Objects ({scene.workpieces.length})
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleAddWorkpiece("box")}
                          className="inline-flex items-center gap-0.5 rounded-md border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-medium text-slate-700 hover:bg-blue-50 hover:text-blue-700"
                        >
                          <Box className="h-2.5 w-2.5" aria-hidden="true" />+ Box
                        </button>
                        <button
                          type="button"
                          onClick={() => handleAddWorkpiece("cylinder")}
                          className="inline-flex items-center gap-0.5 rounded-md border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-medium text-slate-700 hover:bg-blue-50 hover:text-blue-700"
                        >
                          <Cylinder className="h-2.5 w-2.5" aria-hidden="true" />+ Cyl
                        </button>
                        <button
                          type="button"
                          onClick={() => handleAddWorkpiece("sphere")}
                          className="inline-flex items-center gap-0.5 rounded-md border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-medium text-slate-700 hover:bg-blue-50 hover:text-blue-700"
                        >
                          <Circle className="h-2.5 w-2.5" aria-hidden="true" />+ Sph
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-1">
                      {liveWorld.workpieces.map((wp) => {
                        const isSel = selectedWp?.id === wp.spec.id;
                        return (
                          <button
                            key={wp.spec.id}
                            type="button"
                            onClick={() => setSelectedWorkpieceId(wp.spec.id)}
                            className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[10.5px] font-medium transition ${
                              isSel
                                ? "border-blue-500 bg-blue-50 text-blue-800"
                                : "border-slate-200 bg-white text-slate-700 hover:border-slate-300"
                            }`}
                          >
                            <span
                              className="h-2 w-2 rounded-full"
                              style={{ backgroundColor: wp.spec.color }}
                            />
                            <span>{wp.spec.name}</span>
                            {wp.grasped && (
                              <span className="font-mono text-[9px] text-amber-600">GRIP</span>
                            )}
                          </button>
                        );
                      })}
                    </div>

                    {selectedWp && (
                      <div className="space-y-2 rounded-xl border border-slate-200 bg-white p-2.5">
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-slate-900">{selectedWp.name}</span>
                          <button
                            type="button"
                            aria-label={`Delete ${selectedWp.name}`}
                            onClick={() => handleRemoveWorkpiece(selectedWp.id)}
                            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] text-rose-600 hover:bg-rose-50"
                          >
                            <Trash2 className="h-3 w-3" aria-hidden="true" />
                            Delete
                          </button>
                        </div>

                        <div className="flex flex-col gap-1">
                          <label
                            htmlFor="wp-conveyor-bind"
                            className="text-[10px] font-medium text-slate-500"
                          >
                            Motion Link (Conveyor / Free Physics)
                          </label>
                          <select
                            id="wp-conveyor-bind"
                            aria-label="Workpiece conveyor binding"
                            value={selectedWp.conveyorId ?? "__free__"}
                            onChange={(e) => {
                              const nextVal = e.target.value;
                              handleUpdateWorkpiece(selectedWp.id, {
                                conveyorId: nextVal === "__free__" ? null : nextVal,
                              });
                            }}
                            className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-800"
                          >
                            <option value="__free__">
                              Free Object (Constant Vel + Accel)
                            </option>
                            {scene.conveyors.map((c) => (
                              <option key={c.id} value={c.id}>
                                Linked to: {c.name}
                              </option>
                            ))}
                          </select>
                        </div>

                        {selectedWp.conveyorId ? (
                          <div>
                            <label className="flex justify-between font-mono text-[10px] text-slate-500">
                              <span>Start Offset on Belt</span>
                              <span className="text-slate-800">
                                {selectedWp.beltOffsetM.toFixed(2)} m
                              </span>
                            </label>
                            <input
                              aria-label="Workpiece belt offset"
                              type="range"
                              min={-0.34}
                              max={0.34}
                              step={0.01}
                              value={selectedWp.beltOffsetM}
                              onChange={(e) =>
                                handleUpdateWorkpiece(selectedWp.id, {
                                  beltOffsetM: Number(e.target.value),
                                })
                              }
                              className="w-full accent-blue-600"
                            />
                          </div>
                        ) : (
                          <div className="space-y-2">
                            <div>
                              <span className="mb-1 block text-[9.5px] font-medium text-slate-400 uppercase">
                                Initial Position X / Y / Z (m)
                              </span>
                              <div className="grid grid-cols-3 gap-1 font-mono text-[10px]">
                                {(["X", "Y", "Z"] as const).map((ax, i) => (
                                  <input
                                    key={ax}
                                    aria-label={`Workpiece pos ${ax}`}
                                    type="number"
                                    step={0.02}
                                    value={selectedWp.position[i]}
                                    onChange={(e) => {
                                      const pos: [number, number, number] = [
                                        selectedWp.position[0],
                                        selectedWp.position[1],
                                        selectedWp.position[2],
                                      ];
                                      pos[i] = Number(e.target.value) || 0;
                                      handleUpdateWorkpiece(selectedWp.id, { position: pos });
                                    }}
                                    className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5"
                                  />
                                ))}
                              </div>
                            </div>
                            <div className="grid grid-cols-2 gap-1.5">
                              <div>
                                <span className="mb-1 block text-[9.5px] font-medium text-blue-600 uppercase">
                                  Vel vx / vy (m/s)
                                </span>
                                <div className="grid grid-cols-2 gap-1 font-mono text-[10px]">
                                  {(["vx", "vy"] as const).map((lbl, i) => (
                                    <input
                                      key={lbl}
                                      aria-label={`Workpiece ${lbl}`}
                                      type="number"
                                      step={0.01}
                                      value={selectedWp.velocity[i]}
                                      onChange={(e) => {
                                        const vel: [number, number, number] = [
                                          selectedWp.velocity[0],
                                          selectedWp.velocity[1],
                                          selectedWp.velocity[2],
                                        ];
                                        vel[i] = Number(e.target.value) || 0;
                                        handleUpdateWorkpiece(selectedWp.id, { velocity: vel });
                                      }}
                                      className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5"
                                    />
                                  ))}
                                </div>
                              </div>
                              <div>
                                <span className="mb-1 block text-[9.5px] font-medium text-amber-700 uppercase">
                                  Accel ax / ay (m/s²)
                                </span>
                                <div className="grid grid-cols-2 gap-1 font-mono text-[10px]">
                                  {(["ax", "ay"] as const).map((lbl, i) => (
                                    <input
                                      key={lbl}
                                      aria-label={`Workpiece ${lbl}`}
                                      type="number"
                                      step={0.01}
                                      value={selectedWp.acceleration[i]}
                                      onChange={(e) => {
                                        const acc: [number, number, number] = [
                                          selectedWp.acceleration[0],
                                          selectedWp.acceleration[1],
                                          selectedWp.acceleration[2],
                                        ];
                                        acc[i] = Number(e.target.value) || 0;
                                        handleUpdateWorkpiece(selectedWp.id, { acceleration: acc });
                                      }}
                                      className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5"
                                    />
                                  ))}
                                </div>
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Compact Live Joint Telemetry */}
                  <div className="flex flex-col gap-2">
                    <div className="flex items-center justify-between text-[11px] font-medium text-slate-500">
                      <span>Joint Telemetry</span>
                      <span className="font-mono text-[10.5px] text-slate-400">
                        {chain.joints.length} DOF
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-x-3 gap-y-2">
                      {chain.joints.map((spec, index) => {
                        const valRad = activeJoints[spec.name] ?? 0;
                        const deg = (valRad * 180) / Math.PI;
                        const span = Math.max(0.001, spec.limit.upperRad - spec.limit.lowerRad);
                        const pct = Math.max(
                          4,
                          Math.min(100, ((valRad - spec.limit.lowerRad) / span) * 100),
                        );
                        return (
                          <div key={spec.name} className="flex flex-col gap-1">
                            <div className="flex items-center justify-between text-[10.5px]">
                              <span className="truncate font-medium text-slate-600">
                                J{index + 1} · {spec.name}
                              </span>
                              <span className="font-mono text-[10px] font-medium text-slate-900 tabular-nums">
                                {deg >= 0 ? "+" : ""}
                                {deg.toFixed(0)}°
                              </span>
                            </div>
                            <div className="h-[3px] w-full overflow-hidden rounded-full bg-slate-100">
                              <div
                                className="h-full rounded-full bg-blue-600 transition-all duration-150"
                                style={{ width: `${pct.toFixed(1)}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <div className="mt-auto flex flex-col gap-2.5 border-t border-slate-100 pt-3">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-slate-500">Clearance</span>
                      <span className="font-mono text-[11px]">
                        <span
                          className={
                            clearanceSafe
                              ? "font-semibold text-emerald-600"
                              : "font-semibold text-amber-600"
                          }
                        >
                          {clearanceMm.toFixed(1)} mm
                        </span>
                        <span className="text-slate-400">
                          {" "}
                          · {clearanceSafe ? "Nominal" : "Close"}
                        </span>
                      </span>
                    </div>
                  </div>
                </>
              )}

              {/* TAB 2: PHYSICS ENGINE, CAMERA & SENSOR HEALTH */}
              {inspectorTab === "physics" && (
                <>
                  <div className="flex flex-col gap-2">
                    <span className="text-[11px] font-medium text-slate-500">Backend Engine</span>
                    <select
                      aria-label="Simulation physics engine"
                      value={physicsEngine}
                      onChange={(event) =>
                        onChangePhysicsEngine(event.target.value as PhysicsEngine)
                      }
                      className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-[11.5px] font-medium text-slate-900 outline-none hover:border-slate-300"
                    >
                      <option value="kinematic">HIYELX Fast Kinematic (50 Hz)</option>
                      <option value="mujoco">HIYELX Physics · MuJoCo (hiyelx[mujoco])</option>
                      <option value="pybullet">HIYELX Physics · PyBullet (hiyelx[pybullet])</option>
                    </select>
                  </div>

                  <div className="flex flex-col gap-2">
                    <div className="flex items-center justify-between text-[11px] font-medium text-slate-500">
                      <span>Visual Stream Rate</span>
                      <span className="font-mono text-[10.5px] text-slate-400">WebGL · 50 Hz</span>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      {STREAM_HZ_OPTIONS.map((hz) => (
                        <button
                          key={hz}
                          type="button"
                          aria-pressed={streamHz === hz}
                          onClick={() => setStreamHz(hz)}
                          className={`rounded-lg border py-1.5 font-mono text-[11px] font-medium transition ${
                            streamHz === hz
                              ? "border-blue-500 bg-blue-50 text-blue-700"
                              : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                          }`}
                        >
                          {hz} Hz
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-col gap-2">
                    <div className="flex items-center justify-between text-[11px] font-medium text-slate-500">
                      <span>Camera Preset &amp; Orbit</span>
                      <span className="font-mono text-[10.5px] text-slate-400">
                        {orbitYawDeg}°
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {(["iso", "front", "side", "top"] as const).map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          aria-pressed={camera === preset}
                          onClick={() => setCamera(preset)}
                          className={`rounded-lg border py-1.5 text-[11px] font-medium transition ${
                            camera === preset
                              ? "border-blue-500 bg-blue-50 text-blue-700"
                              : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                          }`}
                        >
                          {CAMERA_LABELS[preset].full}
                        </button>
                      ))}
                    </div>
                    <input
                      id="sim-orbit-yaw"
                      aria-label="Camera orbit yaw"
                      type="range"
                      min={-180}
                      max={180}
                      step={5}
                      value={orbitYawDeg}
                      onChange={(event) => setOrbitYawDeg(Number(event.target.value))}
                      className="w-full accent-blue-600"
                    />
                  </div>

                  {scene.obstacles.length > 0 && (
                    <div className="flex items-center justify-between text-[11px] font-medium text-slate-500">
                      <span>Scene Obstacles ({scene.obstacles.length})</span>
                      <button
                        type="button"
                        aria-label="Clear scene obstacles"
                        onClick={() => updateScene((prev) => ({ ...prev, obstacles: [] }))}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[10.5px] text-slate-500 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600"
                      >
                        <Trash2 className="h-3 w-3" aria-hidden="true" />
                        Clear All
                      </button>
                    </div>
                  )}

                  <div className="mt-auto flex flex-col gap-2.5 border-t border-slate-100 pt-3.5 text-[11px]">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-500">Ring Buffer</span>
                      <span className="font-mono text-slate-700">
                        {samples.length} / {RING_BUFFER_CAPACITY} (drop {droppedCount})
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-500">base_imu</span>
                      <span
                        className={`font-mono font-medium ${imuConnected ? "text-emerald-600" : "text-rose-600"}`}
                      >
                        {imuConnected ? "Online · 9.81 m/s²" : "Disconnected"}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-500">front_range</span>
                      <span className="font-mono text-slate-700">
                        {nearestObstacle
                          ? `${(nearestObstacle.clearanceMm / 1000).toFixed(3)} m`
                          : "4.000 m"}
                      </span>
                    </div>
                  </div>
                </>
              )}

              {/* TAB 3: FAIL-CLOSED SAFETY FAULT INJECTION */}
              {inspectorTab === "faults" && (
                <>
                  <div className="flex flex-col gap-3">
                    <div className="flex items-center justify-between text-[11px] font-medium text-slate-500">
                      <span>Fault Parameters</span>
                      <span className="font-mono text-[10.5px] text-slate-400">
                        {readOnlyLocked ? "Locked" : "Armed"}
                      </span>
                    </div>

                    <label className="flex flex-col gap-1.5 text-[11px] text-slate-700">
                      <div className="flex justify-between">
                        <span>Torque Saturation Load</span>
                        <span className="font-mono text-slate-500">{torquePct}%</span>
                      </div>
                      <input
                        aria-label="Injected torque load percent"
                        type="range"
                        min={110}
                        max={220}
                        step={10}
                        value={torquePct}
                        onChange={(event) => setTorquePct(Number(event.target.value))}
                        className="accent-blue-600"
                      />
                    </label>

                    <label className="flex flex-col gap-1.5 text-[11px] text-slate-700">
                      <div className="flex justify-between">
                        <span>Control Loop Latency</span>
                        <span className="font-mono text-slate-500">+{latencyMs} ms</span>
                      </div>
                      <input
                        aria-label="Injected latency milliseconds"
                        type="range"
                        min={80}
                        max={250}
                        step={10}
                        value={latencyMs}
                        onChange={(event) => setLatencyMs(Number(event.target.value))}
                        className="accent-blue-600"
                      />
                    </label>
                  </div>

                  <div className="flex flex-col gap-2">
                    <span className="text-[11px] font-medium text-slate-500">
                      Fail-Closed Verification
                    </span>
                    {(
                      [
                        {
                          kind: "torque_saturation" as const,
                          title: `Inject Torque Saturation (${torquePct}%)`,
                          code: "TORQUE_SATURATION",
                        },
                        {
                          kind: "latency" as const,
                          title: `Inject Latency (+${latencyMs} ms)`,
                          code: "LATENCY_DEADLINE_EXCEEDED",
                        },
                        {
                          kind: "packet_loss" as const,
                          title: "Inject Packet Loss (3 drops)",
                          code: "PACKET_LOSS_EXCEEDED",
                        },
                        {
                          kind: "sensor_disconnect" as const,
                          title: "Inject Sensor Disconnect (IMU)",
                          code: "SENSOR_DISCONNECT",
                        },
                      ] as const
                    ).map((item) => (
                      <button
                        key={item.kind}
                        type="button"
                        disabled={readOnlyLocked}
                        onClick={() => handleInjectFault(item.kind)}
                        className={`flex items-center justify-between rounded-xl border px-3 py-2.5 text-left transition disabled:cursor-not-allowed disabled:opacity-45 ${
                          activeFault === item.kind
                            ? "border-rose-300 bg-rose-50 text-rose-800"
                            : "border-slate-200 bg-white text-slate-800 hover:border-rose-300 hover:bg-rose-50/40"
                        }`}
                      >
                        <div>
                          <div className="text-[11.5px] font-medium">{item.title}</div>
                          <div className="font-mono text-[9.5px] text-slate-400">{item.code}</div>
                        </div>
                        <span className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600">
                          {activeFault === item.kind ? "Active" : "Test"}
                        </span>
                      </button>
                    ))}
                  </div>

                  <div className="mt-auto flex items-center justify-between border-t border-slate-100 pt-3 text-[11px]">
                    <span className="text-slate-500">
                      Policy{" "}
                      <span className="font-mono font-medium text-slate-800">safe_stop()</span>
                    </span>
                    <span className="font-mono text-[10px] text-slate-400">
                      Fail-Closed Guard
                    </span>
                  </div>
                </>
              )}
            </div>
          </aside>
        )}

        {/* Bottom-Center Floating White Transport Pill + Collapsible Telemetry */}
        <div
          className={`pointer-events-none absolute bottom-4 left-4 z-10 flex flex-col items-center gap-2.5 transition-all ${
            inspectorOpen ? "right-[368px]" : "right-4"
          }`}
        >
          {telemetryOpen && (
            <div
              aria-label="Live simulation telemetry charts"
              className="pointer-events-auto grid w-full max-w-[520px] grid-cols-3 gap-3 rounded-2xl border border-slate-200/90 bg-white/95 px-4 py-3 shadow-[0_12px_36px_rgba(15,23,42,0.1)] backdrop-blur-2xl"
            >
              {[
                {
                  title: "Position",
                  val: `${(latestSample?.positionRad ?? 0).toFixed(2)} rad`,
                  series: posSeries,
                  color: "#2563eb",
                },
                {
                  title: "Velocity",
                  val: `${(latestSample?.velocityRadS ?? 0).toFixed(2)} r/s`,
                  series: velSeries,
                  color: "#059669",
                },
                {
                  title: "Torque",
                  val: `${(latestSample?.torqueNm ?? 0).toFixed(2)} Nm`,
                  series: trqSeries,
                  color: "#d97706",
                },
              ].map((chart) => (
                <div key={chart.title} className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between text-[10.5px]">
                    <span className="font-medium text-slate-500">{chart.title}</span>
                    <span className="font-mono font-medium text-slate-900 tabular-nums">
                      {chart.val}
                    </span>
                  </div>
                  <svg viewBox="0 0 140 30" className="h-7 w-full">
                    <line x1="0" y1="15" x2="140" y2="15" stroke="#e2e8f0" strokeWidth="1" />
                    <path
                      d={buildSparkPath(chart.series, 140, 30)}
                      fill="none"
                      stroke={chart.color}
                      strokeWidth="1.8"
                      strokeLinecap="round"
                    />
                  </svg>
                </div>
              ))}
              <div className="col-span-3 flex items-center justify-between border-t border-slate-100 pt-2 font-mono text-[10px] text-slate-500">
                <span>
                  WebGL {streamHz} Hz · Ring {samples.length}/{RING_BUFFER_CAPACITY}
                </span>
                <span>
                  μ={diag.manipulability.toFixed(3)} · κ={diag.conditionNumber.toFixed(1)}
                </span>
              </div>
            </div>
          )}

          {/* Sleek Floating Transport Pill */}
          <div className="pointer-events-auto flex items-center gap-2 rounded-2xl border border-slate-200/90 bg-white/95 px-2.5 py-1.5 shadow-[0_10px_32px_rgba(15,23,42,0.09)] backdrop-blur-2xl">
            <button
              type="button"
              disabled={safeStopped}
              aria-label={running ? "Pause Sim" : "Start Sim"}
              onClick={() => setRunning((r) => !r)}
              className="grid h-7 w-7 place-items-center rounded-lg bg-slate-900 text-white transition hover:bg-slate-800 disabled:opacity-35"
            >
              {running ? (
                <Pause className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
              ) : (
                <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              disabled={safeStopped}
              title="Step 20 ms"
              aria-label="Step 20 ms"
              onClick={advancePhysicsStep}
              className="grid h-7 w-7 place-items-center rounded-lg text-slate-600 transition hover:bg-slate-100 hover:text-slate-950 disabled:opacity-35"
            >
              <StepForward className="h-3.5 w-3.5" aria-hidden="true" />
            </button>

            <button
              type="button"
              title="Reset simulation"
              aria-label="Reset"
              onClick={handleResetSimulation}
              className="grid h-7 w-7 place-items-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-950"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            </button>

            <div className="mx-1 flex items-center gap-2.5">
              <div className="h-[3px] w-24 overflow-hidden rounded-full bg-slate-200">
                <div
                  className="h-full rounded-full bg-blue-600 transition-all duration-150"
                  style={{ width: `${Math.max(4, scrubPct)}%` }}
                />
              </div>
              <span className="whitespace-nowrap font-mono text-[11px] font-medium text-slate-700 tabular-nums">
                {simTimeS.toFixed(2)}s
              </span>
            </div>

            <div className="h-4 w-px bg-slate-200" />

            <button
              type="button"
              onClick={handleCycleSpeed}
              aria-label="Cycle playback speed"
              className="whitespace-nowrap rounded-lg px-2 py-1 font-mono text-[11px] font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-950"
            >
              {speedMult.toFixed(1)}×
            </button>

            <button
              type="button"
              onClick={() => setTelemetryOpen((v) => !v)}
              className={`inline-flex items-center gap-1 whitespace-nowrap rounded-lg px-2 py-1 text-[11px] font-medium transition ${
                telemetryOpen
                  ? "bg-blue-50 text-blue-700"
                  : "text-slate-600 hover:bg-slate-100 hover:text-slate-950"
              }`}
            >
              Telemetry
              {telemetryOpen ? (
                <ChevronDown className="h-3 w-3" aria-hidden="true" />
              ) : (
                <ChevronUp className="h-3 w-3" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
