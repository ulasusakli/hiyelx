import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, Code2, Compass, Pause, Play, Plus, Trash2 } from "lucide-react";
import {
  PRESET_KINEMATIC_CHAINS,
  analyzePose,
  computeLinkPositions,
  generateMotionPythonCode,
  getChainMaxReachM,
  getDefaultJointPositions,
  getPresetKinematicChain,
  planTrajectory,
  solveFk,
  solveIk,
  type GateStatus,
  type JointPositions,
  type MotionAnalysisReport,
  type MotionProfile,
  type PlannedTrajectory,
  type PlanningSpace,
} from "@hiyelx/kinematics-engine";
import { StatusBadge } from "@hiyelx/ui";

function projectIso(pt: readonly [number, number, number]): { readonly sx: number; readonly sy: number } {
  const scale = 250;
  const cx = 200;
  const cy = 228;
  const sx = cx + (pt[0] - pt[1]) * 0.866 * scale;
  const sy = cy - pt[2] * scale + (pt[0] + pt[1]) * 0.35 * scale;
  return { sx, sy };
}

function buildCurvePath(values: readonly number[], width: number, height: number, signed = true): string {
  if (values.length === 0) return "";
  const maxAbs = Math.max(1e-3, ...values.map((v) => Math.abs(v)));
  return values
    .map((val, idx) => {
      const x = values.length === 1 ? width / 2 : (idx / (values.length - 1)) * width;
      const y = signed
        ? height / 2 - (val / maxAbs) * (height * 0.42)
        : height - 6 - (Math.max(0, val) / maxAbs) * (height - 14);
      return `${idx === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
}

function gateToneClass(status: GateStatus): string {
  if (status === "pass") return "text-emerald-400";
  if (status === "warn") return "text-amber-400";
  return "text-rose-400";
}

export function KinematicsLabView({
  initialTemplate,
}: {
  readonly initialTemplate: string | null | undefined;
}) {
  const [chainId, setChainId] = useState<string>(() => getPresetKinematicChain(initialTemplate).id);
  const chain = useMemo(() => getPresetKinematicChain(chainId), [chainId]);
  const maxReachM = useMemo(() => getChainMaxReachM(chain), [chain]);

  const [joints, setJoints] = useState<Record<string, number>>(() =>
    getDefaultJointPositions(getPresetKinematicChain(initialTemplate)),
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
    solveTimeMs: 0.42,
    reason: null,
  });

  const [waypoints, setWaypoints] = useState<readonly JointPositions[]>(() => [
    getDefaultJointPositions(getPresetKinematicChain(initialTemplate)),
  ]);
  const [profile, setProfile] = useState<MotionProfile>("s_curve");
  const [space, setSpace] = useState<PlanningSpace>("joint");
  const [maxSpeed, setMaxSpeed] = useState<number>(0.65);
  const [planned, setPlanned] = useState<PlannedTrajectory | null>(null);
  const [report, setReport] = useState<MotionAnalysisReport | null>(null);
  const [planError, setPlanError] = useState<string | null>(null);

  // Interactive 50 Hz timeline scrubber state.
  const [scrubIndex, setScrubIndex] = useState<number>(0);
  const [playing, setPlaying] = useState<boolean>(false);

  useEffect(() => {
    if (!playing || !planned || planned.points.length <= 1) return;
    const id = window.setInterval(() => {
      setScrubIndex((prev) => (prev + 1) % planned.points.length);
    }, 40);
    return () => window.clearInterval(id);
  }, [playing, planned]);

  const activeJoints: JointPositions = useMemo(() => {
    if (!planned || planned.points.length === 0) return joints;
    const clamped = Math.min(planned.points.length - 1, Math.max(0, scrubIndex));
    const pt = planned.points[clamped]!;
    const out: Record<string, number> = {};
    for (let i = 0; i < planned.jointNames.length; i += 1) {
      out[planned.jointNames[i]!] = pt.positions[i] ?? 0;
    }
    return out;
  }, [joints, planned, scrubIndex]);

  const liveDiag = useMemo(() => analyzePose(chain, activeJoints), [chain, activeJoints]);
  const linkPoints = useMemo(() => computeLinkPositions(chain, activeJoints), [chain, activeJoints]);

  const ghostGoalPoints = useMemo(() => {
    if (waypoints.length < 2) return null;
    const lastWp = waypoints[waypoints.length - 1]!;
    return computeLinkPositions(chain, lastWp).map(projectIso);
  }, [chain, waypoints]);

  const ribbonPath = useMemo(() => {
    if (!planned || planned.points.length < 2) return "";
    const step = Math.max(1, Math.floor(planned.points.length / 40));
    const coords: string[] = [];
    for (let i = 0; i < planned.points.length; i += step) {
      const pt = planned.points[i]!;
      const qMap: Record<string, number> = {};
      for (let k = 0; k < planned.jointNames.length; k += 1) {
        qMap[planned.jointNames[k]!] = pt.positions[k] ?? 0;
      }
      const fk = solveFk(chain, qMap);
      const proj = projectIso([fk.x, fk.y, fk.z]);
      coords.push(`${coords.length === 0 ? "M" : "L"}${proj.sx.toFixed(1)},${proj.sy.toFixed(1)}`);
    }
    return coords.join(" ");
  }, [chain, planned]);

  function handleSwitchChain(nextId: string) {
    const nextChain = getPresetKinematicChain(nextId);
    const defaults = getDefaultJointPositions(nextChain);
    const fk = solveFk(nextChain, defaults);
    setChainId(nextChain.id);
    setJoints(defaults);
    setTargetPos({
      x: Number(fk.x.toFixed(3)),
      y: Number(fk.y.toFixed(3)),
      z: Number(fk.z.toFixed(3)),
    });
    setWaypoints([defaults]);
    setPlanned(null);
    setReport(null);
    setPlanError(null);
    setScrubIndex(0);
    setPlaying(false);
    setLastIkMeta({ reachable: true, selfCollision: false, solveTimeMs: 0.25, reason: null });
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
    setWaypoints((prev) => [...prev, { ...activeJoints }]);
    setPlanError(null);
  }

  function handlePlanTrajectory() {
    setPlaying(false);
    const outcome = planTrajectory(chain, waypoints, {
      profile,
      space,
      maxSpeed,
      maxJerkScale: 0.85,
      dtS: 0.02,
      avoidCollision: true,
    });
    if (!outcome.ok) {
      setPlanned(null);
      setReport(null);
      setPlanError(outcome.reason);
      return;
    }
    setPlanError(null);
    setPlanned(outcome.trajectory);
    setReport(outcome.report);
    setScrubIndex(0);
  }

  const generatedPython = useMemo(
    () =>
      generateMotionPythonCode(
        chain,
        waypoints.length >= 2 ? waypoints : [activeJoints, activeJoints],
        profile,
        maxSpeed,
        space,
      ),
    [activeJoints, chain, maxSpeed, profile, space, waypoints],
  );

  const projectedLinks = linkPoints.map(projectIso);
  const projectedEe = projectedLinks[projectedLinks.length - 1] ?? { sx: 200, sy: 120 };
  const projectedTarget = projectIso([targetPos.x, targetPos.y, targetPos.z]);

  const velSeries = planned ? planned.points.map((p) => p.velocities[0] ?? 0) : [];
  const accSeries = planned ? planned.points.map((p) => p.accelerations[0] ?? 0) : [];
  const jerkSeries = planned ? planned.points.map((p) => p.jerks[0] ?? 0) : [];
  const manipSeries = planned ? planned.points.map((p) => p.manipulability) : [];
  const cursorX =
    planned && planned.points.length > 1
      ? (scrubIndex / (planned.points.length - 1)) * 280
      : 0;
  const activePoint = planned?.points[Math.min(scrubIndex, (planned.points.length || 1) - 1)];

  return (
    <section
      aria-label="Kinematics and Motion Laboratory"
      className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto bg-slate-950 p-4 text-xs"
    >
      {/* Top Branded Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-900/70 px-3.5 py-2.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <Compass className="h-4 w-4 text-cyan-400" aria-hidden="true" />
          <h1 className="font-mono text-xs font-bold tracking-wide text-slate-100">
            HIYELX KINEMATICS &amp; MOTION LAB · v1.0 PRO
          </h1>
          <select
            aria-label="Select kinematic model"
            value={chainId}
            onChange={(event) => handleSwitchChain(event.target.value)}
            className="rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-xs text-slate-200"
          >
            {Object.values(PRESET_KINEMATIC_CHAINS).map((spec) => (
              <option key={spec.id} value={spec.id}>
                {spec.label}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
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
              : liveDiag.clearance.colliding
                ? "Self-collision detected"
                : lastIkMeta.reachable
                  ? `SE(3) IK · ${lastIkMeta.solveTimeMs.toFixed(2)} ms`
                  : "Unreachable pose"}
          </StatusBadge>
        </div>
      </div>

      {/* Pre-Flight KPI Strip */}
      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <div className="rounded-lg border border-slate-800 bg-slate-900/60 px-3 py-2">
          <p className="text-[11px] font-medium text-slate-400">Manipülasyon (μ)</p>
          <p className="mt-0.5 font-mono text-base font-bold text-emerald-400">
            {liveDiag.manipulability.toFixed(3)}
          </p>
          <p className="font-mono text-[10px] text-slate-500">
            κ = {liveDiag.conditionNumber.toFixed(1)}
            {report ? ` · min μ=${report.minManipulability.toFixed(3)}` : ""}
          </p>
        </div>

        <div className="rounded-lg border border-slate-800 bg-slate-900/60 px-3 py-2">
          <p className="text-[11px] font-medium text-slate-400">Min. Link Açıklığı</p>
          <p className="mt-0.5 font-mono text-base font-bold text-cyan-400">
            {(report ? report.minClearanceMm : liveDiag.clearance.minClearanceMm).toFixed(1)} mm
          </p>
          <p className="truncate font-mono text-[10px] text-slate-500">
            {(report?.closestLinkPair ?? liveDiag.clearance.closestPair)
              ? `${(report?.closestLinkPair ?? liveDiag.clearance.closestPair)![0]} ↔ ${(report?.closestLinkPair ?? liveDiag.clearance.closestPair)![1]}`
              : "safe >= 20 mm"}
          </p>
        </div>

        <div className="rounded-lg border border-slate-800 bg-slate-900/60 px-3 py-2">
          <p className="text-[11px] font-medium text-slate-400">Tepe Tork Yükü</p>
          <p className="mt-0.5 font-mono text-base font-bold text-amber-400">
            {report ? `${(report.peakTorqueRatio * 100).toFixed(1)}%` : "0.0%"}
          </p>
          <p className="font-mono text-[10px] text-slate-500">
            {planned ? `${planned.maxTorqueNm.toFixed(2)} Nm peak` : "Plan to inspect"}
          </p>
        </div>

        <div className="rounded-lg border border-slate-800 bg-slate-900/60 px-3 py-2">
          <p className="text-[11px] font-medium text-slate-400">Çevrim Süresi</p>
          <p className="mt-0.5 font-mono text-base font-bold text-slate-100">
            {planned ? `${planned.durationS.toFixed(2)} s` : "—"}
          </p>
          <p className="font-mono text-[10px] text-slate-500">
            {planned ? `${planned.points.length} kare @ ${planned.sampleRateHz} Hz` : "50 Hz (20 ms)"}
          </p>
        </div>
      </div>

      {/* Main Split: 3D Viewport + Teach & Jog / Pre-Flight Gates */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
        {/* Left: 3D Viewport & SE(3) Gizmo + 50 Hz Timeline Scrubber */}
        <div className="flex flex-col gap-2.5 rounded-lg border border-slate-800 bg-slate-900/60 p-3 lg:col-span-6">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-slate-200">
              3D Kinematik Sahne · SE(3) Gizmo &amp; Yörünge
            </span>
            <span className="font-mono text-[11px] text-slate-400">
              EE: ({liveDiag.pose.x.toFixed(3)}, {liveDiag.pose.y.toFixed(3)}, {liveDiag.pose.z.toFixed(3)}) m
            </span>
          </div>

          <div className="relative overflow-hidden rounded border border-slate-800 bg-slate-950">
            <div className="pointer-events-none absolute top-2 left-2 flex flex-col gap-1">
              <span className="rounded border border-slate-700/70 bg-slate-900/80 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                WORKSPACE SHELL: R_max = {maxReachM.toFixed(2)} m
              </span>
            </div>

            <svg
              viewBox="0 0 400 265"
              role="img"
              aria-label="3D Robot Kinematic Preview"
              className="h-60 w-full"
            >
              {/* Isometric ground grid */}
              <line x1="60" y1="228" x2="340" y2="228" stroke="#1e293b" strokeWidth="1" />
              <line x1="200" y1="36" x2="200" y2="252" stroke="#1e293b" strokeWidth="1" />
              {/* Workspace Dome */}
              <ellipse
                cx="200"
                cy="228"
                rx="132"
                ry="34"
                fill="none"
                stroke="#22d3ee"
                strokeOpacity="0.22"
                strokeDasharray="4 4"
              />
              <path
                d="M 68 228 A 132 132 0 0 1 332 228"
                fill="none"
                stroke="#38bdf8"
                strokeOpacity="0.24"
                strokeDasharray="5 4"
              />
              {/* Ghosted Goal Pose */}
              {ghostGoalPoints &&
                ghostGoalPoints.slice(0, -1).map((pt, idx) => {
                  const next = ghostGoalPoints[idx + 1]!;
                  return (
                    <line
                      key={`ghost-${idx}`}
                      x1={pt.sx}
                      y1={pt.sy}
                      x2={next.sx}
                      y2={next.sy}
                      stroke="#64748b"
                      strokeWidth="3.5"
                      strokeDasharray="4 4"
                      opacity="0.45"
                    />
                  );
                })}
              {/* Swept 3D Trajectory Ribbon */}
              {ribbonPath && (
                <path
                  d={ribbonPath}
                  fill="none"
                  stroke="#34d399"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  opacity="0.85"
                />
              )}
              {/* Live Manipulability Ellipsoid */}
              <ellipse
                cx={projectedEe.sx}
                cy={projectedEe.sy}
                rx={Math.max(10, Math.min(34, 14 + liveDiag.manipulability * 40))}
                ry={Math.max(6, Math.min(20, 8 + liveDiag.manipulability * 22))}
                fill="#22c55e"
                fillOpacity="0.14"
                stroke="#4ade80"
                strokeWidth="1.2"
                strokeDasharray="3 2"
              />
              {/* Active Robot Links */}
              {projectedLinks.slice(0, -1).map((pt, idx) => {
                const next = projectedLinks[idx + 1]!;
                return (
                  <line
                    key={`link-${idx}`}
                    x1={pt.sx}
                    y1={pt.sy}
                    x2={next.sx}
                    y2={next.sy}
                    stroke={liveDiag.clearance.colliding ? "#f43f5e" : "#22d3ee"}
                    strokeWidth="5"
                    strokeLinecap="round"
                  />
                );
              })}
              {/* Joint Nodes */}
              {projectedLinks.map((pt, idx) => (
                <circle
                  key={`joint-${idx}`}
                  cx={pt.sx}
                  cy={pt.sy}
                  r={idx === projectedLinks.length - 1 ? 5.5 : 4}
                  fill={idx === 0 ? "#94a3b8" : idx === projectedLinks.length - 1 ? "#34d399" : "#38bdf8"}
                />
              ))}
              {/* 3D SE(3) Gizmo */}
              <g transform={`translate(${projectedTarget.sx}, ${projectedTarget.sy})`}>
                <line x1="0" y1="0" x2="22" y2="8" stroke="#ef4444" strokeWidth="2" />
                <line x1="0" y1="0" x2="-22" y2="8" stroke="#22c55e" strokeWidth="2" />
                <line x1="0" y1="0" x2="0" y2="-24" stroke="#3b82f6" strokeWidth="2" />
                <circle
                  r="6.5"
                  fill="none"
                  stroke={lastIkMeta.reachable ? "#fbbf24" : "#f43f5e"}
                  strokeWidth="1.8"
                />
              </g>
            </svg>
          </div>

          {/* 50 Hz Interactive Timeline Scrubber */}
          {planned && (
            <div className="flex items-center gap-2 rounded border border-slate-800 bg-slate-950 px-2.5 py-2">
              <button
                type="button"
                className="inline-flex items-center gap-1 rounded bg-cyan-500 px-2.5 py-1 font-mono text-[11px] font-bold text-slate-950 hover:bg-cyan-400"
                onClick={() => setPlaying((p) => !p)}
              >
                {playing ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                {playing ? "Duraklat" : "Scrub 50 Hz"}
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
                className="flex-1 accent-cyan-400"
              />
              <span className="font-mono text-[11px] text-slate-300">
                {(activePoint?.timeS ?? 0).toFixed(2)}s / {planned.durationS.toFixed(2)}s
              </span>
            </div>
          )}

          {/* 3D Gizmo Axis Controls */}
          <div className="grid grid-cols-3 gap-2">
            {(["x", "y", "z"] as const).map((axis) => (
              <div key={axis} className="rounded border border-slate-800 bg-slate-950 p-2">
                <div className="mb-1 flex items-center justify-between font-mono text-[11px]">
                  <span className="uppercase text-cyan-400">Gizmo {axis}</span>
                  <span className="text-slate-300">{targetPos[axis].toFixed(3)}m</span>
                </div>
                <div className="flex gap-1">
                  <button
                    type="button"
                    aria-label={`Gizmo ${axis} minus`}
                    className="flex-1 rounded border border-slate-700 bg-slate-900 py-0.5 text-slate-200 hover:bg-slate-800"
                    onClick={() => handleNudgeGizmo(axis, -0.02)}
                  >
                    -2cm
                  </button>
                  <button
                    type="button"
                    aria-label={`Gizmo ${axis} plus`}
                    className="flex-1 rounded border border-slate-700 bg-slate-900 py-0.5 text-slate-200 hover:bg-slate-800"
                    onClick={() => handleNudgeGizmo(axis, 0.02)}
                  >
                    +2cm
                  </button>
                </div>
              </div>
            ))}
          </div>

          {lastIkMeta.reason && (
            <div
              role="alert"
              className="flex items-center gap-1.5 rounded border border-rose-800/70 bg-rose-950/40 px-2.5 py-1.5 text-rose-200"
            >
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {lastIkMeta.reason}
            </div>
          )}
        </div>

        {/* Right: Teach & Jog + Pre-Flight Safety Gates */}
        <div className="flex flex-col gap-3 rounded-lg border border-slate-800 bg-slate-900/60 p-3 lg:col-span-6">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-slate-200">Teach &amp; Jog · Eklem Zarfı</span>
            <button
              type="button"
              className="inline-flex items-center gap-1 rounded-md bg-cyan-600 px-2.5 py-1 text-xs font-semibold text-slate-950 hover:bg-cyan-500"
              onClick={handleRecordWaypoint}
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Record Waypoint ({waypoints.length})
            </button>
          </div>

          <div className="space-y-2">
            {chain.joints.map((spec) => {
              const val = activeJoints[spec.name] ?? 0;
              const pct = Math.min(
                100,
                Math.max(
                  0,
                  ((val - spec.limit.lowerRad) / (spec.limit.upperRad - spec.limit.lowerRad)) * 100,
                ),
              );
              const marginDeg =
                Math.min(val - spec.limit.lowerRad, spec.limit.upperRad - val) * (180 / Math.PI);
              return (
                <div key={spec.name} className="space-y-1">
                  <div className="flex items-center justify-between font-mono text-[11px]">
                    <label htmlFor={`jog-${spec.name}`} className="text-slate-200">
                      {spec.name}
                    </label>
                    <span className="text-slate-400">
                      {((val * 180) / Math.PI).toFixed(1)}° · marj {marginDeg.toFixed(0)}°
                    </span>
                  </div>
                  <input
                    id={`jog-${spec.name}`}
                    type="range"
                    min={spec.limit.lowerRad}
                    max={spec.limit.upperRad}
                    step={0.01}
                    value={val}
                    onChange={(event) => handleJogJoint(spec.name, Number(event.target.value))}
                    className="w-full accent-cyan-400"
                  />
                  <div className="h-1 w-full overflow-hidden rounded-full bg-slate-950">
                    <div
                      className={`h-full ${marginDeg < 12 ? "bg-amber-400" : "bg-cyan-400"}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          {/* Planner controls */}
          <div className="border-t border-slate-800 pt-3">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Motion profile"
                  value={profile}
                  onChange={(event) => setProfile(event.target.value as MotionProfile)}
                  className="rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-slate-200"
                >
                  <option value="s_curve">7-Seg S-Curve</option>
                  <option value="smooth">Minimum-Jerk (Smooth)</option>
                  <option value="trapezoidal">Trapezoidal</option>
                </select>
                <select
                  aria-label="Planning space"
                  value={space}
                  onChange={(event) => setSpace(event.target.value as PlanningSpace)}
                  className="rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-slate-200"
                >
                  <option value="joint">Joint Space</option>
                  <option value="cartesian">Cartesian SLERP</option>
                </select>
                <input
                  aria-label="Max speed scale"
                  type="number"
                  min={0.1}
                  max={1.0}
                  step={0.1}
                  value={maxSpeed}
                  onChange={(event) => setMaxSpeed(Number(event.target.value))}
                  className="w-16 rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-slate-200"
                />
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-300 hover:bg-slate-800"
                  onClick={() => {
                    setWaypoints([{ ...joints }]);
                    setPlanned(null);
                    setReport(null);
                    setPlaying(false);
                  }}
                >
                  <Trash2 className="h-3 w-3" aria-hidden="true" />
                  Reset
                </button>
                <button
                  type="button"
                  className="inline-flex items-center gap-1 rounded-md bg-emerald-500 px-3 py-1 font-semibold text-slate-950 hover:bg-emerald-400"
                  onClick={handlePlanTrajectory}
                >
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  Plan 50 Hz Trajectory
                </button>
              </div>
            </div>

            {planError && (
              <div
                role="alert"
                className="mb-2 rounded border border-rose-800 bg-rose-950/40 px-2.5 py-1.5 text-rose-200"
              >
                {planError}
              </div>
            )}

            {/* Fail-Closed Pre-Flight Safety Gates */}
            {report && (
              <div className="space-y-2 rounded border border-slate-800 bg-slate-950 p-2.5">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1 font-semibold text-emerald-400">
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    50 Hz Trajectory Ready ({report.frameCount} frames · {report.durationS.toFixed(2)}s)
                  </span>
                  <span className="font-mono text-[10px] text-slate-400">HIYELX Pre-Flight Gates</span>
                </div>
                <div className="grid grid-cols-2 gap-1.5" data-testid="preflight-gates">
                  {report.gates.map((gate) => (
                    <div
                      key={gate.name}
                      className="flex items-center justify-between rounded border border-slate-800 bg-slate-900/70 px-2 py-1.5"
                    >
                      <span className="text-slate-300">{gate.name}</span>
                      <span className={`font-mono text-[10px] font-bold ${gateToneClass(gate.status)}`}>
                        {gate.metric}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Synchronized 4-Channel 50 Hz Trajectory Analysis Charts */}
      {planned && (
        <div className="rounded-lg border border-slate-800 bg-slate-900/60 p-3">
          <div className="mb-2 flex items-center justify-between">
            <span className="font-semibold text-slate-200">
              Senkronize 50 Hz Yörünge Analizi (Hız · İvme · Jerk · Manipülasyon)
            </span>
            <span className="font-mono text-[11px] text-slate-400">
              profile={planned.profile} · space={planned.space}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
            {[
              { title: "Açısal Hız (rad/s)", series: velSeries, color: "#22d3ee", signed: true },
              { title: "İvme (rad/s²)", series: accSeries, color: "#f59e0b", signed: true },
              { title: "Sınırlı Jerk (rad/s³)", series: jerkSeries, color: "#a78bfa", signed: true },
              { title: "Manipülasyon μ(t)", series: manipSeries, color: "#4ade80", signed: false },
            ].map((chart) => (
              <div key={chart.title} className="rounded border border-slate-800 bg-slate-950 p-2">
                <p className="mb-1 font-mono text-[10px] text-slate-400">{chart.title}</p>
                <svg viewBox="0 0 280 54" className="h-14 w-full">
                  <line x1="0" y1="27" x2="280" y2="27" stroke="#1e293b" strokeWidth="1" />
                  <path
                    d={buildCurvePath(chart.series, 280, 54, chart.signed)}
                    fill="none"
                    stroke={chart.color}
                    strokeWidth="2"
                  />
                  <line
                    x1={cursorX}
                    y1="2"
                    x2={cursorX}
                    y2="52"
                    stroke="#fbbf24"
                    strokeWidth="1.4"
                    strokeDasharray="2 2"
                  />
                </svg>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Branded HIYELX Python Output */}
      <div className="rounded-lg border border-slate-800 bg-slate-900/60 p-3">
        <div className="mb-1.5 flex items-center gap-1.5 font-semibold text-slate-200">
          <Code2 className="h-3.5 w-3.5 text-cyan-400" aria-hidden="true" />
          Generated HIYELX Python Code (Branded API — Zero Third-Party Leaks)
        </div>
        <pre
          aria-label="Generated HIYELX motion Python code"
          className="max-h-48 overflow-auto rounded border border-slate-800 bg-slate-950 p-3 font-mono text-[11px] text-cyan-200"
        >
          {generatedPython}
        </pre>
      </div>
    </section>
  );
}
