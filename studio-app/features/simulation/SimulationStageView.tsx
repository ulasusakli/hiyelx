import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertOctagon,
  Box,
  ChevronDown,
  ChevronUp,
  Globe,
  Layers,
  Lock,
  MousePointer2,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Ruler,
  ShieldAlert,
  StepForward,
  Trash2,
  Unlock,
} from "lucide-react";
import type { PhysicsEngine } from "@hiyelx/config-engine";
import {
  analyzePose,
  computeLinkPositions,
  getChainMaxReachM,
  getDefaultJointPositions,
  getPresetKinematicChain,
  type JointPositions,
} from "@hiyelx/kinematics-engine";
import {
  TelemetryRingBuffer,
  classifyFault,
  type StructuredLogRecord,
} from "@hiyelx/telemetry";

export type SimulationFaultKind =
  | "torque_saturation"
  | "latency"
  | "packet_loss"
  | "sensor_disconnect"
  | "obstacle_collision";

type CameraPreset = "iso" | "front" | "top";
type InspectorTab = "scene" | "physics" | "faults";
type RailTool = "select" | "orbit" | "obstacle" | "measure" | "layers";
type ScenarioId = "pick_and_place" | "limit_sweep" | "obstacle_scan" | "fault_stress";

interface SceneObstacle {
  readonly id: string;
  readonly label: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly sizeM: number;
}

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

const CAMERA_LABELS: Record<CameraPreset, { readonly short: string; readonly full: string }> = {
  iso: { short: "Iso", full: "Iso 3D" },
  front: { short: "Ön", full: "Ön (XZ)" },
  top: { short: "Üst", full: "Üst (XY)" },
};

const ENGINE_LABELS: Record<PhysicsEngine, string> = {
  kinematic: "HIYELX Kinematic",
  mujoco: "HIYELX MuJoCo",
  pybullet: "HIYELX PyBullet",
};

const SCENARIOS: readonly {
  readonly id: ScenarioId;
  readonly label: string;
  readonly subtitle: string;
  readonly speedGain: number;
  readonly ampGain: number;
}[] = [
  {
    id: "pick_and_place",
    label: "Pick & Place",
    subtitle: "Target A → B · 50 Hz",
    speedGain: 1.0,
    ampGain: 0.24,
  },
  {
    id: "limit_sweep",
    label: "Hız Sınır Testi",
    subtitle: "Max RPM / Tork zarfı",
    speedGain: 1.8,
    ampGain: 0.36,
  },
  {
    id: "obstacle_scan",
    label: "Engel Tarama",
    subtitle: "Clearance ≥ 25 mm",
    speedGain: 0.85,
    ampGain: 0.2,
  },
  {
    id: "fault_stress",
    label: "Stress & Fault",
    subtitle: "Otomatik safe_stop()",
    speedGain: 1.4,
    ampGain: 0.3,
  },
];

const DEFAULT_OBSTACLES: readonly SceneObstacle[] = [
  { id: "obs-1", label: "Obstacle #1", x: 0.24, y: -0.18, z: 0.14, sizeM: 0.1 },
];

function project3D(
  pt: readonly [number, number, number],
  camera: CameraPreset,
  yawDeg: number,
): { readonly sx: number; readonly sy: number } {
  const rad = (yawDeg * Math.PI) / 180;
  const rx = pt[0] * Math.cos(rad) - pt[1] * Math.sin(rad);
  const ry = pt[0] * Math.sin(rad) + pt[1] * Math.cos(rad);
  const rz = pt[2];

  if (camera === "front") {
    return { sx: 270 + rx * 310, sy: 348 - rz * 310 };
  }
  if (camera === "top") {
    return { sx: 270 + rx * 280, sy: 246 - ry * 280 };
  }
  return {
    sx: 270 + (rx - ry) * 0.866 * 290,
    sy: 348 - rz * 290 + (rx + ry) * 0.34 * 290,
  };
}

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
  physicsEngine,
  onChangePhysicsEngine,
  onEmitFaultLog,
}: {
  readonly projectTemplate: string | null | undefined;
  readonly physicsEngine: PhysicsEngine;
  readonly onChangePhysicsEngine: (engine: PhysicsEngine) => void;
  readonly onEmitFaultLog: (record: StructuredLogRecord) => void;
}) {
  const chain = useMemo(() => getPresetKinematicChain(projectTemplate), [projectTemplate]);
  const maxReachM = useMemo(() => getChainMaxReachM(chain), [chain]);

  const [joints, setJoints] = useState<Record<string, number>>(() =>
    getDefaultJointPositions(chain),
  );
  const [simTimeS, setSimTimeS] = useState<number>(0);
  const [stepCount, setStepCount] = useState<number>(0);
  const [running, setRunning] = useState<boolean>(false);
  const [safeStopped, setSafeStopped] = useState<boolean>(false);
  const [lastFaultReason, setLastFaultReason] = useState<string | null>(null);
  const [activeFault, setActiveFault] = useState<SimulationFaultKind | null>(null);
  const [readOnlyLocked, setReadOnlyLocked] = useState<boolean>(true);
  const [streamHz, setStreamHz] = useState<(typeof STREAM_HZ_OPTIONS)[number]>(20);
  const [speedMult, setSpeedMult] = useState<(typeof SPEED_OPTIONS)[number]>(1.0);
  const [scenarioId, setScenarioId] = useState<ScenarioId>("pick_and_place");

  // Minimal Spatial UI Navigation State
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>("scene");
  const [activeTool, setActiveTool] = useState<RailTool>("select");
  const [telemetryOpen, setTelemetryOpen] = useState<boolean>(false);
  const [layersPopoverOpen, setLayersPopoverOpen] = useState<boolean>(false);
  const [orbitPopoverOpen, setOrbitPopoverOpen] = useState<boolean>(false);

  // 3D Viewport Camera & Overlays
  const [camera, setCamera] = useState<CameraPreset>("iso");
  const [orbitYawDeg, setOrbitYawDeg] = useState<number>(0);
  const [showDome, setShowDome] = useState<boolean>(true);
  const [showTrail, setShowTrail] = useState<boolean>(true);
  const [showObstacles, setShowObstacles] = useState<boolean>(true);
  const [showMeasure, setShowMeasure] = useState<boolean>(true);

  // Scene obstacles & parametric fault injection controls
  const [obstacles, setObstacles] = useState<readonly SceneObstacle[]>(DEFAULT_OBSTACLES);
  const [latencyMs, setLatencyMs] = useState<number>(140);
  const [torquePct, setTorquePct] = useState<number>(160);

  const ringRef = useRef(new TelemetryRingBuffer<SimTelemetrySample>(RING_BUFFER_CAPACITY));
  const trailRef = useRef<(readonly [number, number, number])[]>([]);
  const seqRef = useRef(0);
  const [samples, setSamples] = useState<readonly SimTelemetrySample[]>([]);
  const [trailPoints, setTrailPoints] = useState<readonly (readonly [number, number, number])[]>([]);
  const [droppedCount, setDroppedCount] = useState<number>(0);

  useEffect(() => {
    setJoints(getDefaultJointPositions(chain));
    setSimTimeS(0);
    setStepCount(0);
    setRunning(false);
    setSafeStopped(false);
    setLastFaultReason(null);
    setActiveFault(null);
    ringRef.current.clear();
    trailRef.current = [];
    seqRef.current = 0;
    setSamples([]);
    setTrailPoints([]);
    setDroppedCount(0);
  }, [chain]);

  const activeScenario = SCENARIOS.find((s) => s.id === scenarioId) ?? SCENARIOS[0]!;

  function advancePhysicsStep() {
    if (safeStopped) return;
    const dt = 0.02 * speedMult;
    const nextTime = Number((simTimeS + dt).toFixed(3));
    const nextStep = stepCount + 1;

    const nextJoints: Record<string, number> = {};
    for (let i = 0; i < chain.joints.length; i += 1) {
      const spec = chain.joints[i]!;
      const mid = 0.5 * (spec.limit.lowerRad + spec.limit.upperRad);
      const amp = activeScenario.ampGain * (spec.limit.upperRad - spec.limit.lowerRad);
      nextJoints[spec.name] =
        mid + amp * Math.sin(nextTime * activeScenario.speedGain * (1.1 + i * 0.25));
    }
    const leadSpec = chain.joints[0];
    const leadPos = leadSpec ? (nextJoints[leadSpec.name] ?? 0) : 0;
    const prevLeadPos = leadSpec ? (joints[leadSpec.name] ?? leadPos) : 0;
    const leadVel = (leadPos - prevLeadPos) / dt;
    const leadTorque = Number((0.24 * Math.cos(nextTime * 1.4) + 0.08 * leadVel).toFixed(3));

    const nextLinks = computeLinkPositions(chain, nextJoints);
    const ee = nextLinks[nextLinks.length - 1] ?? ([0, 0, 0] as const);
    trailRef.current = [...trailRef.current.slice(-48), ee];

    seqRef.current += 1;
    ringRef.current.push({
      seq: seqRef.current,
      simTimeS: nextTime,
      positionRad: leadPos,
      velocityRadS: leadVel,
      torqueNm: leadTorque,
    });

    setJoints(nextJoints);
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
    setJoints(getDefaultJointPositions(chain));
    ringRef.current.clear();
    trailRef.current = [];
    setSamples([]);
    setTrailPoints([]);
    setDroppedCount(0);
  }

  function handleAddObstacle() {
    const idx = obstacles.length + 1;
    setObstacles((prev) => [
      ...prev,
      {
        id: `obs-${idx}`,
        label: `Obstacle #${idx}`,
        x: Number((-0.18 + (idx % 3) * 0.16).toFixed(2)),
        y: Number((0.14 - (idx % 2) * 0.24).toFixed(2)),
        z: 0.12,
        sizeM: 0.09,
      },
    ]);
  }

  function handleCycleSpeed() {
    const idx = SPEED_OPTIONS.indexOf(speedMult);
    setSpeedMult(SPEED_OPTIONS[(idx + 1) % SPEED_OPTIONS.length]!);
  }

  function handleCycleCamera() {
    const order: readonly CameraPreset[] = ["iso", "front", "top"];
    const idx = order.indexOf(camera);
    setCamera(order[(idx + 1) % order.length]!);
  }

  const activeJoints: JointPositions = joints;
  const diag = useMemo(() => analyzePose(chain, activeJoints), [chain, activeJoints]);
  const rawLinks = useMemo(() => computeLinkPositions(chain, activeJoints), [chain, activeJoints]);
  const projectedLinks = useMemo(
    () => rawLinks.map((pt) => project3D(pt, camera, orbitYawDeg)),
    [camera, orbitYawDeg, rawLinks],
  );
  const eeWorld = rawLinks[rawLinks.length - 1] ?? ([0, 0, 0] as const);
  const eeProj = projectedLinks[projectedLinks.length - 1] ?? { sx: 270, sy: 180 };

  const nearestObstacle = useMemo(() => {
    if (obstacles.length === 0) return null;
    let bestObs = obstacles[0]!;
    let bestM = Number.POSITIVE_INFINITY;
    for (const obs of obstacles) {
      const dx = Math.max(0, Math.abs(eeWorld[0] - obs.x) - obs.sizeM * 0.5);
      const dy = Math.max(0, Math.abs(eeWorld[1] - obs.y) - obs.sizeM * 0.5);
      const dz = Math.max(0, Math.abs(eeWorld[2] - obs.z) - obs.sizeM * 0.5);
      const dist = Math.hypot(dx, dy, dz);
      if (dist < bestM) {
        bestM = dist;
        bestObs = obs;
      }
    }
    return {
      obstacle: bestObs,
      clearanceMm: bestM * 1000,
      proj: project3D([bestObs.x, bestObs.y, bestObs.z], camera, orbitYawDeg),
    };
  }, [camera, eeWorld, obstacles, orbitYawDeg]);

  const clearanceMm = nearestObstacle?.clearanceMm ?? diag.clearance.minClearanceMm;
  const clearanceSafe = clearanceMm >= 25;

  const trailSvgPath = useMemo(() => {
    if (trailPoints.length < 2) return "";
    return trailPoints
      .map((pt, idx) => {
        const p = project3D(pt, camera, orbitYawDeg);
        return `${idx === 0 ? "M" : "L"}${p.sx.toFixed(1)},${p.sy.toFixed(1)}`;
      })
      .join(" ");
  }, [camera, orbitYawDeg, trailPoints]);

  const posSeries = samples.map((s) => s.positionRad);
  const velSeries = samples.map((s) => s.velocityRadS);
  const trqSeries = samples.map((s) => s.torqueNm);
  const latestSample = samples[samples.length - 1];
  const imuConnected = activeFault !== "sensor_disconnect";
  const scrubPct = Math.min(100, (simTimeS / 6) * 100);

  return (
    <section
      aria-label="Live 3D Simulation and Verification Stage"
      className="relative flex min-h-[600px] flex-1 flex-col overflow-hidden bg-[#090b0f] text-xs text-slate-100 select-none"
    >
      {/* Full-bleed Architectural 3D Viewport */}
      <div
        className="relative flex-1 overflow-hidden"
        style={{
          background:
            "radial-gradient(58% 54% at 38% 48%, rgba(91,164,255,0.085) 0%, rgba(16,20,29,0.28) 46%, rgba(9,11,15,0) 100%), linear-gradient(180deg, #0b0e14 0%, #090b0f 100%)",
        }}
      >
        <svg
          viewBox="0 0 860 560"
          role="img"
          aria-label="Live 3D Simulation Robot Viewport"
          className="h-full w-full"
        >
          <defs>
            <radialGradient id="hx-sim-floor-glow" cx="34%" cy="64%" r="42%">
              <stop offset="0%" stopColor="#5ba4ff" stopOpacity="0.14" />
              <stop offset="55%" stopColor="#5ba4ff" stopOpacity="0.03" />
              <stop offset="100%" stopColor="#090b0f" stopOpacity="0" />
            </radialGradient>
            <linearGradient
              id="hx-arm-link-primary"
              x1="120"
              y1="380"
              x2="440"
              y2="140"
              gradientUnits="userSpaceOnUse"
            >
              <stop offset="0%" stopColor="#64748b" />
              <stop offset="55%" stopColor="#cbd5e1" />
              <stop offset="100%" stopColor="#94a3b8" />
            </linearGradient>
            <linearGradient
              id="hx-arm-link-halted"
              x1="120"
              y1="380"
              x2="440"
              y2="140"
              gradientUnits="userSpaceOnUse"
            >
              <stop offset="0%" stopColor="#9f1239" />
              <stop offset="100%" stopColor="#fb7185" />
            </linearGradient>
          </defs>

          <rect width="860" height="560" fill="url(#hx-sim-floor-glow)" />

          {/* Architectural Whisper-Quiet Floor Rings */}
          <g opacity="0.2" stroke="#9ba3b4" strokeWidth="0.8">
            <ellipse cx="270" cy="360" rx="225" ry="62" strokeDasharray="2 6" fill="none" />
            <ellipse cx="270" cy="360" rx="145" ry="40" fill="none" />
            <ellipse cx="270" cy="360" rx="68" ry="19" fill="none" />
            <line x1="76" y1="360" x2="464" y2="360" opacity="0.45" />
            <line x1="270" y1="292" x2="270" y2="428" opacity="0.45" />
          </g>

          {/* Subtle Workspace Envelope Arc */}
          {showDome && (
            <path
              d="M 86 352 A 184 184 0 0 1 454 352"
              fill="none"
              stroke={safeStopped ? "#f87171" : "#5ba4ff"}
              strokeOpacity="0.16"
              strokeWidth="1"
              strokeDasharray="3 5"
            />
          )}

          {/* Minimal Matte Architectural Scene Obstacles */}
          {showObstacles &&
            obstacles.map((obs) => {
              const p = project3D([obs.x, obs.y, obs.z], camera, orbitYawDeg);
              const half = Math.max(12, obs.sizeM * 165);
              return (
                <g key={obs.id}>
                  <polygon
                    points={`${p.sx - half},${p.sy - half * 0.3} ${p.sx},${p.sy - half * 0.85} ${p.sx + half},${p.sy - half * 0.3} ${p.sx},${p.sy + half * 0.25}`}
                    fill="#1f2633"
                    stroke="rgba(255,255,255,0.18)"
                    strokeWidth="1"
                  />
                  <polygon
                    points={`${p.sx - half},${p.sy - half * 0.3} ${p.sx},${p.sy + half * 0.25} ${p.sx},${p.sy + half * 1.05} ${p.sx - half},${p.sy + half * 0.5}`}
                    fill="#141821"
                    stroke="rgba(255,255,255,0.08)"
                    strokeWidth="1"
                  />
                  <polygon
                    points={`${p.sx},${p.sy + half * 0.25} ${p.sx + half},${p.sy - half * 0.3} ${p.sx + half},${p.sy + half * 0.5} ${p.sx},${p.sy + half * 1.05}`}
                    fill="#181d28"
                    stroke="rgba(255,255,255,0.11)"
                    strokeWidth="1"
                  />
                </g>
              );
            })}

          {/* Delicate Ice-Blue End-Effector Trajectory Arc */}
          {showTrail && trailSvgPath && (
            <path
              d={trailSvgPath}
              fill="none"
              stroke="#5ba4ff"
              strokeWidth="2"
              strokeLinecap="round"
              strokeOpacity="0.85"
            />
          )}

          {/* Subtle Clearance Hairline & Floating Callout */}
          {showMeasure && nearestObstacle && (
            <g>
              <line
                x1={eeProj.sx}
                y1={eeProj.sy}
                x2={nearestObstacle.proj.sx}
                y2={nearestObstacle.proj.sy - 8}
                stroke={clearanceSafe ? "#5ba4ff" : "#fbbf24"}
                strokeOpacity="0.45"
                strokeWidth="1"
                strokeDasharray="3 4"
              />
              <g
                transform={`translate(${((eeProj.sx + nearestObstacle.proj.sx) / 2 + 12).toFixed(1)}, ${((eeProj.sy + nearestObstacle.proj.sy) / 2).toFixed(1)})`}
              >
                <rect
                  x="0"
                  y="-11"
                  width="64"
                  height="22"
                  rx="6"
                  fill="rgba(18,21,28,0.84)"
                  stroke="rgba(255,255,255,0.1)"
                />
                <text
                  x="32"
                  y="3"
                  textAnchor="middle"
                  fill={clearanceSafe ? "#e2e8f0" : "#fde68a"}
                  fontSize="10"
                  fontFamily="ui-monospace, SFMono-Regular, monospace"
                >
                  {clearanceMm.toFixed(1)} mm
                </text>
              </g>
            </g>
          )}

          {/* Sculptural Matte Titanium Pedestal & Robot Arm */}
          <ellipse cx="270" cy="360" rx="42" ry="12" fill="#000000" fillOpacity="0.52" />
          <path
            d="M 240 356 C 240 347, 300 347, 300 356 L 294 340 C 294 333, 246 333, 246 340 Z"
            fill="#1b202b"
            stroke="rgba(255,255,255,0.14)"
            strokeWidth="1"
          />
          <ellipse
            cx="270"
            cy="340"
            rx="24"
            ry="7"
            fill="#262d3c"
            stroke="rgba(255,255,255,0.16)"
            strokeWidth="1"
          />

          {projectedLinks.slice(0, -1).map((pt, idx) => {
            const next = projectedLinks[idx + 1]!;
            return (
              <line
                key={`sim-link-${idx}`}
                x1={pt.sx}
                y1={pt.sy}
                x2={next.sx}
                y2={next.sy}
                stroke={safeStopped ? "url(#hx-arm-link-halted)" : "url(#hx-arm-link-primary)"}
                strokeWidth={Math.max(6, 15 - idx * 2.1)}
                strokeLinecap="round"
              />
            );
          })}

          {projectedLinks.map((pt, idx) => {
            const isTcp = idx === projectedLinks.length - 1;
            const r = isTcp ? 4.5 : Math.max(6.5, 11 - idx * 1.1);
            return (
              <g key={`sim-joint-${idx}`}>
                <circle
                  cx={pt.sx}
                  cy={pt.sy}
                  r={r}
                  fill="#12151c"
                  stroke={safeStopped ? "#fda4af" : "#dbe2ee"}
                  strokeWidth="1.5"
                />
                <circle
                  cx={pt.sx}
                  cy={pt.sy}
                  r={isTcp ? 2.2 : 3.2}
                  fill={safeStopped ? "#f87171" : "#5ba4ff"}
                />
              </g>
            );
          })}

          {/* Minimal TCP Triad */}
          <g transform={`translate(${eeProj.sx.toFixed(1)}, ${eeProj.sy.toFixed(1)})`}>
            <line x1="0" y1="0" x2="18" y2="-4" stroke="#f87171" strokeWidth="1.4" strokeLinecap="round" />
            <line x1="0" y1="0" x2="-4" y2="-17" stroke="#34d399" strokeWidth="1.4" strokeLinecap="round" />
            <line x1="0" y1="0" x2="11" y2="12" stroke="#60a5fa" strokeWidth="1.4" strokeLinecap="round" />
          </g>
        </svg>

        {/* Floating Top-Left Minimal Context Chip */}
        <div className="pointer-events-none absolute top-4 left-4 flex items-center gap-2">
          <div className="pointer-events-auto inline-flex items-center gap-2 rounded-xl border border-white/[0.08] bg-[#12151c]/80 px-3 py-1.5 backdrop-blur-xl">
            <span className="font-semibold tracking-[0.08em] text-slate-100">HIYELX</span>
            <span className="text-slate-600">/</span>
            <span className="font-medium text-slate-200">{CAMERA_LABELS[camera].full}</span>
            <span className="text-slate-600">·</span>
            <span className="text-slate-400">{ENGINE_LABELS[physicsEngine]}</span>
            <span className="text-slate-600">·</span>
            <span className="font-mono text-[10.5px] text-slate-400">
              R {maxReachM.toFixed(2)}m
            </span>
          </div>
        </div>

        {/* Floating Top-Center Controls (Status + Read-Only Lock + Safe Stop) */}
        <div className="absolute top-4 right-[328px] flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.08] bg-[#12151c]/80 px-2.5 py-1 font-mono text-[10.5px] text-slate-300 backdrop-blur-xl">
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                safeStopped
                  ? "bg-rose-400 shadow-[0_0_8px_rgba(248,113,113,0.85)]"
                  : running
                    ? "bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]"
                    : "bg-slate-400"
              }`}
            />
            {safeStopped ? "SAFE-STOP ACTIVE" : running ? "50 Hz · Running" : "50 Hz · Ready"}
          </span>

          <button
            type="button"
            onClick={() => setReadOnlyLocked((locked) => !locked)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] font-medium backdrop-blur-xl transition ${
              readOnlyLocked
                ? "border-white/[0.08] bg-[#12151c]/80 text-slate-300 hover:border-white/[0.16] hover:text-white"
                : "border-emerald-400/35 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/20"
            }`}
          >
            {readOnlyLocked ? (
              <>
                <Lock className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                Read-Only Locked
              </>
            ) : (
              <>
                <Unlock className="h-3.5 w-3.5 text-emerald-300" aria-hidden="true" />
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
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-[11px] font-semibold backdrop-blur-xl transition ${
              safeStopped
                ? "border-rose-500 bg-rose-500 text-white hover:bg-rose-400"
                : "border-rose-400/35 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25 hover:text-white"
            }`}
          >
            <AlertOctagon className="h-3.5 w-3.5" aria-hidden="true" />
            {safeStopped ? "Reset Sim" : "Safe Stop"}
          </button>
        </div>

        {/* Floating Safe-Stop Alert Pill (Only visible when halted) */}
        {lastFaultReason && (
          <div
            role="alert"
            className="absolute top-16 left-1/2 z-10 flex -translate-x-[68%] items-center gap-2 rounded-full border border-rose-400/45 bg-rose-950/85 px-3.5 py-1.5 text-[11px] text-rose-100 shadow-lg backdrop-blur-xl"
          >
            <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-rose-400" aria-hidden="true" />
            <span className="font-mono font-semibold">
              {classifyFault(lastFaultReason).faultCode}
            </span>
            <span className="text-rose-200/90">· {lastFaultReason}</span>
          </div>
        )}

        {/* Slim Floating Left Tool Rail (5 Minimalist Icons) */}
        <aside
          aria-label="Viewport tools"
          className="absolute top-1/2 left-4 z-10 flex -translate-y-1/2 flex-col gap-1 rounded-2xl border border-white/[0.08] bg-[#12151c]/80 p-1.5 shadow-[0_12px_32px_rgba(0,0,0,0.4)] backdrop-blur-xl"
        >
          <button
            type="button"
            title="Select"
            aria-label="Select tool"
            onClick={() => {
              setActiveTool("select");
              setOrbitPopoverOpen(false);
              setLayersPopoverOpen(false);
            }}
            className={`grid h-8 w-8 place-items-center rounded-lg transition ${
              activeTool === "select"
                ? "bg-[#5ba4ff]/15 text-[#5ba4ff]"
                : "text-slate-400 hover:bg-white/[0.06] hover:text-slate-100"
            }`}
          >
            <MousePointer2 className="h-4 w-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            title="Orbit camera"
            aria-label="Orbit camera tool"
            onClick={() => {
              setActiveTool("orbit");
              setOrbitPopoverOpen((v) => !v);
              setLayersPopoverOpen(false);
            }}
            className={`grid h-8 w-8 place-items-center rounded-lg transition ${
              activeTool === "orbit" || orbitPopoverOpen
                ? "bg-[#5ba4ff]/15 text-[#5ba4ff]"
                : "text-slate-400 hover:bg-white/[0.06] hover:text-slate-100"
            }`}
          >
            <Globe className="h-4 w-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            title="Add obstacle"
            aria-label={`Add Obstacle (${obstacles.length})`}
            onClick={() => {
              setActiveTool("obstacle");
              handleAddObstacle();
            }}
            className={`grid h-8 w-8 place-items-center rounded-lg transition ${
              activeTool === "obstacle"
                ? "bg-[#5ba4ff]/15 text-[#5ba4ff]"
                : "text-slate-400 hover:bg-white/[0.06] hover:text-slate-100"
            }`}
          >
            <Box className="h-4 w-4" aria-hidden="true" />
          </button>

          <div className="mx-1.5 my-0.5 h-px bg-white/[0.08]" />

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
                ? "bg-[#5ba4ff]/15 text-[#5ba4ff]"
                : "text-slate-400 hover:bg-white/[0.06] hover:text-slate-100"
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
              setOrbitPopoverOpen(false);
            }}
            className={`grid h-8 w-8 place-items-center rounded-lg transition ${
              layersPopoverOpen
                ? "bg-[#5ba4ff]/15 text-[#5ba4ff]"
                : "text-slate-400 hover:bg-white/[0.06] hover:text-slate-100"
            }`}
          >
            <Layers className="h-4 w-4" aria-hidden="true" />
          </button>
        </aside>

        {/* Contextual Floating Popover: Orbit Slider */}
        {orbitPopoverOpen && (
          <div className="absolute top-1/2 left-[68px] z-20 -translate-y-1/2 rounded-xl border border-white/[0.08] bg-[#12151c]/90 p-3 shadow-xl backdrop-blur-xl">
            <label
              htmlFor="sim-orbit-yaw"
              className="mb-1.5 flex items-center justify-between gap-4 text-[11px] text-slate-300"
            >
              <span>Orbit Yaw</span>
              <span className="font-mono text-slate-400">{orbitYawDeg}°</span>
            </label>
            <input
              id="sim-orbit-yaw"
              type="range"
              min={-180}
              max={180}
              step={5}
              value={orbitYawDeg}
              onChange={(event) => setOrbitYawDeg(Number(event.target.value))}
              className="w-36 accent-[#5ba4ff]"
            />
          </div>
        )}

        {/* Contextual Floating Popover: Viewport Layers */}
        {layersPopoverOpen && (
          <div className="absolute top-1/2 left-[68px] z-20 flex w-44 -translate-y-1/2 flex-col gap-1.5 rounded-xl border border-white/[0.08] bg-[#12151c]/90 p-2.5 shadow-xl backdrop-blur-xl">
            <span className="px-1 text-[10px] font-medium tracking-wide text-slate-500">
              Viewport Layers
            </span>
            {[
              { label: "Workspace Envelope", active: showDome, toggle: () => setShowDome((v) => !v) },
              { label: "Trajectory Trail", active: showTrail, toggle: () => setShowTrail((v) => !v) },
              { label: "Scene Obstacles", active: showObstacles, toggle: () => setShowObstacles((v) => !v) },
              { label: "Clearance Measure", active: showMeasure, toggle: () => setShowMeasure((v) => !v) },
            ].map((layer) => (
              <button
                key={layer.label}
                type="button"
                aria-pressed={layer.active}
                onClick={layer.toggle}
                className="flex items-center justify-between rounded-lg px-2 py-1.5 text-left text-[11px] text-slate-200 transition hover:bg-white/[0.06]"
              >
                <span>{layer.label}</span>
                <span
                  className={`h-2 w-2 rounded-full ${layer.active ? "bg-[#5ba4ff]" : "bg-slate-600"}`}
                />
              </button>
            ))}
          </div>
        )}

        {/* Detached Floating Right Inspector Card — Spacious & Minimal */}
        <aside
          aria-label="Simulation inspector"
          className="absolute top-4 right-4 bottom-4 z-10 flex w-[296px] flex-col gap-4 rounded-2xl border border-white/[0.08] bg-[#12151c]/82 p-4 shadow-[0_18px_48px_rgba(0,0,0,0.42)] backdrop-blur-2xl"
        >
          {/* 3-Tab Segmented Control */}
          <div
            role="tablist"
            aria-label="Inspector tabs"
            className="grid grid-cols-3 rounded-xl border border-white/[0.07] bg-white/[0.03] p-1"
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
                    ? "bg-white/[0.11] text-white shadow-sm"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Inspector Body */}
          <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto pr-0.5">
            {inspectorTab === "scene" && (
              <>
                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span>Active Scenario</span>
                    <span className="font-mono text-[10.5px] text-slate-500">
                      steps = {stepCount}
                    </span>
                  </div>
                  <select
                    aria-label="Simulation scenario"
                    value={scenarioId}
                    onChange={(event) => setScenarioId(event.target.value as ScenarioId)}
                    className="w-full rounded-xl border border-white/[0.09] bg-white/[0.04] px-3 py-2 text-[12px] font-medium text-slate-100 outline-none transition hover:border-white/[0.18] focus:border-[#5ba4ff]/60"
                  >
                    {SCENARIOS.map((sc) => (
                      <option key={sc.id} value={sc.id} className="bg-[#12151c] text-slate-100">
                        {sc.label} — {sc.subtitle}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Clean 2px Hairline Joint Telemetry */}
                <div className="flex flex-col gap-3">
                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span>Joint Telemetry</span>
                    <span className="font-mono text-[10.5px] text-slate-500">
                      {chain.joints.length} DOF
                    </span>
                  </div>

                  <div className="flex flex-col gap-3">
                    {chain.joints.map((spec, index) => {
                      const valRad = activeJoints[spec.name] ?? 0;
                      const deg = (valRad * 180) / Math.PI;
                      const span = Math.max(0.001, spec.limit.upperRad - spec.limit.lowerRad);
                      const pct = Math.max(
                        4,
                        Math.min(100, ((valRad - spec.limit.lowerRad) / span) * 100),
                      );
                      const nearLimit = pct > 85 || pct < 15;
                      return (
                        <div key={spec.name} className="flex flex-col gap-1.5">
                          <div className="flex items-center justify-between text-[11.5px]">
                            <span className="text-slate-300">
                              J{index + 1} · {spec.name}
                            </span>
                            <span className="font-mono text-[11px] text-slate-100 tabular-nums">
                              {deg >= 0 ? "+" : ""}
                              {deg.toFixed(1)}°
                            </span>
                          </div>
                          <div className="h-[2px] w-full overflow-hidden rounded-full bg-white/[0.09]">
                            <div
                              className={`h-full rounded-full transition-all duration-150 ${
                                nearLimit ? "bg-amber-400" : "bg-[#5ba4ff]"
                              }`}
                              style={{ width: `${pct.toFixed(1)}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Clean Footer Status + Telemetry Drawer Toggle */}
                <div className="mt-auto flex flex-col gap-3 border-t border-white/[0.08] pt-3.5">
                  <div className="flex items-center justify-between text-[11.5px]">
                    <span className="text-slate-400">Clearance</span>
                    <span className="font-mono text-[11px]">
                      <span className={clearanceSafe ? "text-emerald-400" : "text-amber-300"}>
                        {clearanceMm.toFixed(1)} mm
                      </span>
                      <span className="text-slate-500">
                        {" "}
                        · {clearanceSafe ? "Nominal" : "Close"}
                      </span>
                    </span>
                  </div>

                  <div className="flex items-center justify-between text-[11.5px]">
                    <span className="text-slate-400">Live Telemetry Drawer</span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={telemetryOpen}
                      aria-label="Toggle telemetry drawer"
                      onClick={() => setTelemetryOpen((v) => !v)}
                      className={`relative h-5 w-9 rounded-full transition ${
                        telemetryOpen ? "bg-[#5ba4ff]" : "bg-white/[0.12]"
                      }`}
                    >
                      <span
                        className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition-transform ${
                          telemetryOpen ? "translate-x-4" : "translate-x-0.5"
                        }`}
                      />
                    </button>
                  </div>
                </div>
              </>
            )}

            {inspectorTab === "physics" && (
              <>
                <div className="flex flex-col gap-2">
                  <span className="text-[11px] text-slate-400">Backend Engine</span>
                  <select
                    aria-label="Simulation physics engine"
                    value={physicsEngine}
                    onChange={(event) => onChangePhysicsEngine(event.target.value as PhysicsEngine)}
                    className="w-full rounded-xl border border-white/[0.09] bg-white/[0.04] px-3 py-2 text-[11.5px] font-medium text-slate-100 outline-none hover:border-white/[0.18]"
                  >
                    <option value="kinematic" className="bg-[#12151c]">
                      HIYELX Fast Kinematic (50 Hz)
                    </option>
                    <option value="mujoco" className="bg-[#12151c]">
                      HIYELX Physics · MuJoCo (hiyelx[mujoco])
                    </option>
                    <option value="pybullet" className="bg-[#12151c]">
                      HIYELX Physics · PyBullet (hiyelx[pybullet])
                    </option>
                  </select>
                </div>

                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span>Visual Stream Rate</span>
                    <span className="font-mono text-[10.5px] text-slate-500">SSE</span>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {STREAM_HZ_OPTIONS.map((hz) => (
                      <button
                        key={hz}
                        type="button"
                        aria-pressed={streamHz === hz}
                        onClick={() => setStreamHz(hz)}
                        className={`rounded-lg border py-1.5 font-mono text-[11px] transition ${
                          streamHz === hz
                            ? "border-[#5ba4ff]/50 bg-[#5ba4ff]/15 text-white"
                            : "border-white/[0.08] bg-white/[0.03] text-slate-400 hover:text-slate-200"
                        }`}
                      >
                        {hz} Hz
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span>Camera Preset</span>
                    <span className="font-mono text-[10.5px] text-slate-500">{orbitYawDeg}°</span>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(["iso", "front", "top"] as const).map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        aria-pressed={camera === preset}
                        onClick={() => setCamera(preset)}
                        className={`rounded-lg border py-1.5 text-[11px] font-medium transition ${
                          camera === preset
                            ? "border-[#5ba4ff]/50 bg-[#5ba4ff]/15 text-white"
                            : "border-white/[0.08] bg-white/[0.03] text-slate-400 hover:text-slate-200"
                        }`}
                      >
                        {CAMERA_LABELS[preset].full}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span>Scene Obstacles</span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={handleAddObstacle}
                        className="inline-flex items-center gap-1 rounded-md border border-white/[0.1] bg-white/[0.04] px-2 py-0.5 text-[10.5px] text-slate-200 hover:bg-white/[0.08]"
                      >
                        <Plus className="h-3 w-3" aria-hidden="true" />
                        Add ({obstacles.length})
                      </button>
                      {obstacles.length > 0 && (
                        <button
                          type="button"
                          aria-label="Clear scene obstacles"
                          onClick={() => setObstacles([])}
                          className="rounded-md border border-white/[0.08] p-1 text-slate-400 hover:text-rose-300"
                        >
                          <Trash2 className="h-3 w-3" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                <div className="mt-auto flex flex-col gap-2.5 border-t border-white/[0.08] pt-3.5 text-[11px]">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-400">Ring Buffer</span>
                    <span className="font-mono text-slate-200">
                      {samples.length} / {RING_BUFFER_CAPACITY} (drop {droppedCount})
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-400">base_imu</span>
                    <span className={`font-mono ${imuConnected ? "text-emerald-400" : "text-rose-400"}`}>
                      {imuConnected ? "Online · 9.81 m/s²" : "Disconnected"}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-400">front_range</span>
                    <span className="font-mono text-slate-200">
                      {nearestObstacle
                        ? `${(nearestObstacle.clearanceMm / 1000).toFixed(3)} m`
                        : "4.000 m"}
                    </span>
                  </div>
                </div>
              </>
            )}

            {inspectorTab === "faults" && (
              <>
                <div className="flex flex-col gap-3">
                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span>Fault Parameters</span>
                    <span className="font-mono text-[10.5px] text-slate-500">
                      {readOnlyLocked ? "Locked" : "Armed"}
                    </span>
                  </div>

                  <label className="flex flex-col gap-1.5 text-[11px] text-slate-300">
                    <div className="flex justify-between">
                      <span>Torque Saturation Load</span>
                      <span className="font-mono text-slate-400">{torquePct}%</span>
                    </div>
                    <input
                      aria-label="Injected torque load percent"
                      type="range"
                      min={110}
                      max={220}
                      step={10}
                      value={torquePct}
                      onChange={(event) => setTorquePct(Number(event.target.value))}
                      className="accent-[#5ba4ff]"
                    />
                  </label>

                  <label className="flex flex-col gap-1.5 text-[11px] text-slate-300">
                    <div className="flex justify-between">
                      <span>Control Loop Latency</span>
                      <span className="font-mono text-slate-400">+{latencyMs} ms</span>
                    </div>
                    <input
                      aria-label="Injected latency milliseconds"
                      type="range"
                      min={80}
                      max={250}
                      step={10}
                      value={latencyMs}
                      onChange={(event) => setLatencyMs(Number(event.target.value))}
                      className="accent-[#5ba4ff]"
                    />
                  </label>
                </div>

                <div className="flex flex-col gap-2">
                  <span className="text-[11px] text-slate-400">Fail-Closed Verification</span>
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
                      className={`flex items-center justify-between rounded-xl border px-3 py-2.5 text-left transition disabled:cursor-not-allowed disabled:opacity-40 ${
                        activeFault === item.kind
                          ? "border-rose-400/60 bg-rose-500/15 text-rose-100"
                          : "border-white/[0.08] bg-white/[0.025] text-slate-200 hover:border-rose-400/40 hover:bg-rose-500/[0.07]"
                      }`}
                    >
                      <div>
                        <div className="text-[11.5px] font-medium">{item.title}</div>
                        <div className="font-mono text-[9.5px] text-slate-500">{item.code}</div>
                      </div>
                      <span className="rounded-md bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                        {activeFault === item.kind ? "Active" : "Test"}
                      </span>
                    </button>
                  ))}
                </div>

                <div className="mt-auto flex items-center justify-between border-t border-white/[0.08] pt-3 text-[11px]">
                  <span className="text-slate-400">
                    Policy <span className="font-mono text-slate-200">safe_stop()</span>
                  </span>
                  <button
                    type="button"
                    onClick={handleResetSimulation}
                    className="rounded-lg px-2 py-1 text-slate-400 transition hover:bg-white/[0.06] hover:text-slate-100"
                  >
                    Clear Faults
                  </button>
                </div>
              </>
            )}
          </div>
        </aside>

        {/* Bottom-Center Floating Transport Pill + Collapsible Telemetry Sparklines */}
        <div className="pointer-events-none absolute right-[328px] bottom-4 left-4 z-10 flex flex-col items-center gap-2.5">
          {telemetryOpen && (
            <div
              aria-label="Live simulation telemetry charts"
              className="pointer-events-auto grid w-full max-w-[520px] grid-cols-3 gap-3 rounded-2xl border border-white/[0.08] bg-[#12151c]/88 px-4 py-3 shadow-[0_14px_38px_rgba(0,0,0,0.45)] backdrop-blur-2xl"
            >
              {[
                {
                  title: "Position",
                  val: `${(latestSample?.positionRad ?? 0).toFixed(2)} rad`,
                  series: posSeries,
                  color: "#5ba4ff",
                },
                {
                  title: "Velocity",
                  val: `${(latestSample?.velocityRadS ?? 0).toFixed(2)} r/s`,
                  series: velSeries,
                  color: "#34d399",
                },
                {
                  title: "Torque",
                  val: `${(latestSample?.torqueNm ?? 0).toFixed(2)} Nm`,
                  series: trqSeries,
                  color: "#fbbf24",
                },
              ].map((chart) => (
                <div key={chart.title} className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between text-[10.5px]">
                    <span className="text-slate-400">{chart.title}</span>
                    <span className="font-mono text-slate-100 tabular-nums">{chart.val}</span>
                  </div>
                  <svg viewBox="0 0 140 30" className="h-7 w-full">
                    <line
                      x1="0"
                      y1="15"
                      x2="140"
                      y2="15"
                      stroke="rgba(255,255,255,0.08)"
                      strokeWidth="1"
                    />
                    <path
                      d={buildSparkPath(chart.series, 140, 30)}
                      fill="none"
                      stroke={chart.color}
                      strokeWidth="1.75"
                      strokeLinecap="round"
                    />
                  </svg>
                </div>
              ))}
              <div className="col-span-3 flex items-center justify-between border-t border-white/[0.07] pt-2 font-mono text-[10px] text-slate-400">
                <span>
                  SSE {streamHz} Hz · Ring {samples.length}/{RING_BUFFER_CAPACITY}
                </span>
                <span>
                  μ={diag.manipulability.toFixed(3)} · κ={diag.conditionNumber.toFixed(1)}
                </span>
              </div>
            </div>
          )}

          {/* Sleek Single-Line Floating Transport Pill */}
          <div className="pointer-events-auto flex items-center gap-2 rounded-2xl border border-white/[0.09] bg-[#12151c]/85 px-2.5 py-1.5 shadow-[0_14px_36px_rgba(0,0,0,0.45)] backdrop-blur-2xl">
            <button
              type="button"
              disabled={safeStopped}
              aria-label={running ? "Pause Sim" : "Start Sim"}
              onClick={() => setRunning((r) => !r)}
              className="grid h-7 w-7 place-items-center rounded-lg bg-slate-100 text-[#090b0f] transition hover:bg-white disabled:opacity-35"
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
              className="grid h-7 w-7 place-items-center rounded-lg text-slate-300 transition hover:bg-white/[0.07] hover:text-white disabled:opacity-35"
            >
              <StepForward className="h-3.5 w-3.5" aria-hidden="true" />
            </button>

            <button
              type="button"
              title="Reset simulation"
              aria-label="Reset"
              onClick={handleResetSimulation}
              className="grid h-7 w-7 place-items-center rounded-lg text-slate-400 transition hover:bg-white/[0.07] hover:text-white"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            </button>

            <div className="mx-1 flex items-center gap-2.5">
              <div className="h-[3px] w-24 overflow-hidden rounded-full bg-white/[0.12]">
                <div
                  className="h-full rounded-full bg-[#5ba4ff] transition-all duration-150"
                  style={{ width: `${Math.max(4, scrubPct)}%` }}
                />
              </div>
              <span className="whitespace-nowrap font-mono text-[11px] text-slate-300 tabular-nums">
                {simTimeS.toFixed(2)}s
              </span>
            </div>

            <div className="h-4 w-px bg-white/[0.09]" />

            <button
              type="button"
              onClick={handleCycleSpeed}
              aria-label="Cycle playback speed"
              className="whitespace-nowrap rounded-lg px-2 py-1 font-mono text-[11px] text-slate-300 transition hover:bg-white/[0.07] hover:text-white"
            >
              {speedMult.toFixed(1)}×
            </button>

            <button
              type="button"
              onClick={handleCycleCamera}
              aria-label="Cycle camera preset"
              className="whitespace-nowrap rounded-lg px-2 py-1 text-[11px] font-medium text-slate-300 transition hover:bg-white/[0.07] hover:text-white"
            >
              {CAMERA_LABELS[camera].short}
            </button>

            <button
              type="button"
              onClick={() => setTelemetryOpen((v) => !v)}
              className={`inline-flex items-center gap-1 whitespace-nowrap rounded-lg px-2 py-1 text-[11px] font-medium transition ${
                telemetryOpen
                  ? "bg-white/[0.1] text-white"
                  : "text-slate-300 hover:bg-white/[0.07] hover:text-white"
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
