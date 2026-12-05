import { useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Code2,
  Download,
  RefreshCw,
  Settings2,
  ShieldCheck,
  Sliders,
  Trash2,
} from "lucide-react";
import type {
  GateStatus,
  JointPositions,
  KinematicChainSpec,
  MotionAnalysisReport,
  MotionProfile,
  MotionStepAction,
  MotionTaskStep,
  PlannedTrajectory,
  PlanningSpace,
} from "@hiyelx/kinematics-engine";
import type { SimObstacleSpec } from "../simulation/sceneTypes.ts";
import type { MotionSelection } from "./MotionProgramSidebar.tsx";

export type MotionInspectorTab = "step" | "solver" | "inspect";
type TeachMode = "cartesian" | "joints";
type TeachFrame = "world" | "tool";
type StepCommandKind = "move_j" | "move_l" | "grasp" | "release" | "dwell";

export interface PythonMotionAudit {
  readonly planId: string;
  readonly signatureSha256: string;
  readonly passed: boolean;
  readonly durationS: number;
  readonly frameCount: number;
}

function getStepCommandKind(step: MotionTaskStep): StepCommandKind {
  if (step.action === "grasp") return "grasp";
  if (step.action === "release") return "release";
  if (step.action === "dwell") return "dwell";
  return step.space === "cartesian" ? "move_l" : "move_j";
}

function gateToneClass(status: GateStatus): string {
  if (status === "pass") return "text-emerald-600";
  if (status === "warn") return "text-amber-600";
  return "text-rose-600";
}

function buildCurvePath(
  values: readonly number[],
  width: number,
  height: number,
  signed = true,
): string {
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

export interface ProfileComparisonRow {
  readonly id: MotionProfile;
  readonly label: string;
  readonly durationS: number;
  readonly peakTorquePct: number;
  readonly passed: boolean;
}

export interface PhasePlanePaths {
  readonly limitPath: string;
  readonly optimalPath: string;
  readonly baselinePath: string;
}

interface MotionContextInspectorProps {
  readonly activeTab: MotionInspectorTab;
  readonly onChangeTab: (tab: MotionInspectorTab) => void;
  readonly chain: KinematicChainSpec;
  readonly selection: MotionSelection;
  readonly selectedStep: MotionTaskStep | null;
  readonly selectedObstacle: SimObstacleSpec | null;
  readonly activeJoints: JointPositions;
  readonly activeApertureM: number;
  readonly maxGripM: number;
  readonly targetPos: { readonly x: number; readonly y: number; readonly z: number };
  readonly targetRpy: { readonly roll: number; readonly pitch: number; readonly yaw: number };
  readonly orientationLocked: boolean;
  readonly lastIkMeta: {
    readonly reachable: boolean;
    readonly selfCollision: boolean;
    readonly solveTimeMs: number;
    readonly orientationErrorDeg?: number;
    readonly reason: string | null;
  };
  readonly pythonAudit?: PythonMotionAudit | null;
  readonly activeObjectId: string;
  readonly profile: MotionProfile;
  readonly space: PlanningSpace;
  readonly maxSpeed: number;
  readonly autoRrtAvoidance: boolean;
  readonly plannerSeed: number;
  readonly attachedPayloadCheck: boolean;
  readonly planned: PlannedTrajectory | null;
  readonly report: MotionAnalysisReport | null;
  readonly velSeries: readonly number[];
  readonly jerkSeries: readonly number[];
  readonly manipSeries: readonly number[];
  readonly cursorX: number;
  readonly phasePlanePaths: PhasePlanePaths | null;
  readonly profileComparison: readonly ProfileComparisonRow[] | null;
  readonly generatedPython: string;
  readonly taskInstruction: string;
  readonly policyObsDim: number;
  readonly policyActDim: number;
  readonly onUpdateStep: (stepId: string, patch: Partial<MotionTaskStep>) => void;
  readonly onUpdateObstacle: (obstacleId: string, patch: Partial<SimObstacleSpec>) => void;
  readonly onRemoveObstacle: (obstacleId: string) => void;
  readonly onBackToStep: () => void;
  readonly onSolveTargetPos: (next: { x: number; y: number; z: number }) => void;
  readonly onSolveTargetRpy: (next: { roll: number; pitch: number; yaw: number }) => void;
  readonly onToggleOrientationLock: (locked: boolean) => void;
  readonly onNudgeTarget: (axis: "x" | "y" | "z", delta: number) => void;
  readonly onNudgeToolFrame: (axis: "x" | "y" | "z", deltaM: number) => void;
  readonly onInsertToolApproachStep: (offsetMm: number) => void;
  readonly onJogJoint: (name: string, valueRad: number) => void;
  readonly onChangeGripperAperture: (apertureM: number) => void;
  readonly onChangeProfile: (profile: MotionProfile) => void;
  readonly onChangeSpace: (space: PlanningSpace) => void;
  readonly onChangeMaxSpeed: (speed: number) => void;
  readonly onChangeAutoRrt: (enabled: boolean) => void;
  readonly onChangePlannerSeed: (seed: number) => void;
  readonly onChangeAttachedPayloadCheck: (enabled: boolean) => void;
  readonly onChangeTaskInstruction: (text: string) => void;
  readonly onExportEpisodeJson: () => void;
}

export function MotionContextInspector({
  activeTab,
  onChangeTab,
  chain,
  selection,
  selectedStep,
  selectedObstacle,
  activeJoints,
  activeApertureM,
  maxGripM,
  targetPos,
  targetRpy,
  orientationLocked,
  lastIkMeta,
  pythonAudit = null,
  activeObjectId,
  profile,
  space,
  maxSpeed,
  autoRrtAvoidance,
  plannerSeed,
  attachedPayloadCheck,
  planned,
  report,
  velSeries,
  jerkSeries,
  manipSeries,
  cursorX,
  phasePlanePaths,
  profileComparison,
  generatedPython,
  taskInstruction,
  policyObsDim,
  policyActDim,
  onUpdateStep,
  onUpdateObstacle,
  onRemoveObstacle,
  onBackToStep,
  onSolveTargetPos,
  onSolveTargetRpy,
  onToggleOrientationLock,
  onNudgeTarget,
  onNudgeToolFrame,
  onInsertToolApproachStep,
  onJogJoint,
  onChangeGripperAperture,
  onChangeProfile,
  onChangeSpace,
  onChangeMaxSpeed,
  onChangeAutoRrt,
  onChangePlannerSeed,
  onChangeAttachedPayloadCheck,
  onChangeTaskInstruction,
  onExportEpisodeJson,
}: MotionContextInspectorProps) {
  const [teachMode, setTeachMode] = useState<TeachMode>("cartesian");
  const [teachFrame, setTeachFrame] = useState<TeachFrame>("world");
  const radToDeg = 180 / Math.PI;
  const degToRad = Math.PI / 180;

  function handleChangeCommandKind(step: MotionTaskStep, nextKind: StepCommandKind) {
    if (nextKind === "move_j") {
      const action: MotionStepAction =
        step.action === "approach" || step.action === "retract" ? step.action : "move";
      onUpdateStep(step.id, { action, space: "joint", dwellS: 0 });
      return;
    }
    if (nextKind === "move_l") {
      const action: MotionStepAction =
        step.action === "approach" || step.action === "retract" ? step.action : "move";
      onUpdateStep(step.id, { action, space: "cartesian", dwellS: 0 });
      return;
    }
    if (nextKind === "grasp") {
      onUpdateStep(step.id, {
        action: "grasp",
        space: "cartesian",
        gripperApertureM: 0.024,
        dwellS: 0.25,
        targetObjectId: activeObjectId,
      });
      return;
    }
    if (nextKind === "release") {
      onUpdateStep(step.id, {
        action: "release",
        space: "cartesian",
        gripperApertureM: maxGripM,
        dwellS: 0.2,
        targetObjectId: activeObjectId,
      });
      return;
    }
    onUpdateStep(step.id, { action: "dwell", dwellS: Math.max(0.25, step.dwellS || 0.5) });
  }

  return (
    <aside
      aria-label="Motion Planning Inspector"
      className="flex w-[336px] shrink-0 flex-col overflow-hidden border-l border-slate-200/80 bg-white"
    >
      {/* Clean 3-Tab Inspector Switcher */}
      <div
        role="tablist"
        aria-label="Motion Inspector Tabs"
        className="grid grid-cols-3 gap-1 border-b border-slate-100 bg-slate-50/80 p-2"
      >
        {(
          [
            {
              id: "step" as const,
              label: selection.kind === "obstacle" ? "Zone" : "Step",
              icon: Sliders,
            },
            { id: "solver" as const, label: "Solver", icon: Settings2 },
            { id: "inspect" as const, label: "Inspect & SDK", icon: Code2 },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onChangeTab(tab.id)}
              className={`inline-flex items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-medium transition ${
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

      <div className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto p-3.5">
        {/* TAB 1: CONTEXTUAL STEP OR OBSTACLE EDITOR */}
        {activeTab === "step" && (
          <>
            {selection.kind === "obstacle" && selectedObstacle ? (
              <div
                aria-label="Safety obstacle inspector"
                className="space-y-3 rounded-2xl border border-rose-200/80 bg-rose-50/35 p-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11.5px] font-semibold text-rose-900">
                    Keep-Out Safety Obstacle
                  </span>
                  <button
                    type="button"
                    onClick={onBackToStep}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-medium text-slate-600 hover:text-slate-900"
                  >
                    <ArrowLeft className="h-3 w-3" aria-hidden="true" />
                    Back to Step
                  </button>
                </div>

                <label className="block space-y-1">
                  <span className="text-[10px] font-medium text-slate-600">Obstacle Label</span>
                  <input
                    aria-label="Obstacle label"
                    type="text"
                    value={selectedObstacle.label}
                    onChange={(e) =>
                      onUpdateObstacle(selectedObstacle.id, { label: e.target.value })
                    }
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-900 outline-none focus:border-blue-500"
                  />
                </label>

                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { key: "x" as const, label: "X (m)", val: selectedObstacle.x },
                      { key: "y" as const, label: "Y (m)", val: selectedObstacle.y },
                      { key: "z" as const, label: "Z (m)", val: selectedObstacle.z },
                    ] as const
                  ).map((axis) => (
                    <label key={axis.key} className="space-y-1">
                      <span className="block font-mono text-[9.5px] text-slate-500">
                        {axis.label}
                      </span>
                      <input
                        aria-label={`Obstacle ${axis.key}`}
                        type="number"
                        step={0.02}
                        value={axis.val}
                        onChange={(e) =>
                          onUpdateObstacle(selectedObstacle.id, {
                            [axis.key]: Number(e.target.value) || 0,
                          })
                        }
                        className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1 font-mono text-[11px] text-slate-900"
                      />
                    </label>
                  ))}
                </div>

                <label className="block space-y-1">
                  <div className="flex justify-between font-mono text-[10px] text-slate-600">
                    <span>Bounding Size</span>
                    <span className="font-semibold text-slate-900">
                      {(selectedObstacle.sizeM * 1000).toFixed(0)} mm
                    </span>
                  </div>
                  <input
                    aria-label="Obstacle size"
                    type="range"
                    min={0.04}
                    max={0.35}
                    step={0.005}
                    value={selectedObstacle.sizeM}
                    onChange={(e) =>
                      onUpdateObstacle(selectedObstacle.id, { sizeM: Number(e.target.value) })
                    }
                    className="w-full accent-rose-600"
                  />
                </label>

                <button
                  type="button"
                  onClick={() => onRemoveObstacle(selectedObstacle.id)}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-rose-700 hover:bg-rose-600 hover:text-white"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Delete Obstacle
                </button>
              </div>
            ) : selectedStep ? (
              <>
                {/* 1. Selected Step Command Parameters */}
                <div
                  aria-label="Selected step properties"
                  className="space-y-2.5 rounded-2xl border border-slate-200/90 bg-slate-50/70 p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[9.5px] font-semibold tracking-wider text-slate-400 uppercase">
                      Step Properties
                    </span>
                    <span className="font-mono text-[9.5px] text-slate-400">{selectedStep.id}</span>
                  </div>

                  <div className="grid grid-cols-[1fr_auto] gap-1.5">
                    <input
                      aria-label="Step name"
                      type="text"
                      value={selectedStep.name}
                      onChange={(e) => onUpdateStep(selectedStep.id, { name: e.target.value })}
                      className="min-w-0 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11.5px] font-semibold text-slate-900 outline-none focus:border-blue-500"
                    />
                    <select
                      aria-label="Step command"
                      value={getStepCommandKind(selectedStep)}
                      onChange={(e) =>
                        handleChangeCommandKind(selectedStep, e.target.value as StepCommandKind)
                      }
                      className="rounded-lg border border-slate-200 bg-white px-2 py-1 font-mono text-[10.5px] font-semibold text-slate-800 outline-none focus:border-blue-500"
                    >
                      <option value="move_j">MoveJ (Joint)</option>
                      <option value="move_l">MoveL (Linear)</option>
                      <option value="grasp">Grip (Attach)</option>
                      <option value="release">Release (Detach)</option>
                      <option value="dwell">Wait (Dwell)</option>
                    </select>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <label className="rounded-lg border border-slate-200 bg-white px-2 py-1.5">
                      <div className="flex justify-between font-mono text-[9.5px] text-slate-500">
                        <span>Speed</span>
                        <span className="font-semibold text-slate-900">
                          {Math.round(selectedStep.speedScale * 100)}%
                        </span>
                      </div>
                      <input
                        aria-label="Step speed scale"
                        type="range"
                        min={0.1}
                        max={1.0}
                        step={0.05}
                        value={selectedStep.speedScale}
                        onChange={(e) =>
                          onUpdateStep(selectedStep.id, { speedScale: Number(e.target.value) })
                        }
                        className="mt-1 w-full accent-blue-600"
                      />
                    </label>

                    <label className="rounded-lg border border-slate-200 bg-white px-2 py-1.5">
                      <div className="flex justify-between font-mono text-[9.5px] text-slate-500">
                        <span>Blend Zone</span>
                        <span className="font-semibold text-slate-900">
                          {selectedStep.blendRadiusM <= 0
                            ? "Fine"
                            : `${Math.round(selectedStep.blendRadiusM * 1000)} mm`}
                        </span>
                      </div>
                      <input
                        aria-label="Step blend radius"
                        type="range"
                        min={0}
                        max={0.05}
                        step={0.005}
                        value={selectedStep.blendRadiusM}
                        onChange={(e) =>
                          onUpdateStep(selectedStep.id, { blendRadiusM: Number(e.target.value) })
                        }
                        className="mt-1 w-full accent-blue-600"
                      />
                    </label>
                  </div>

                  {(selectedStep.action === "grasp" ||
                    selectedStep.action === "release" ||
                    selectedStep.action === "dwell") && (
                    <label className="block rounded-lg border border-slate-200 bg-white px-2 py-1.5">
                      <div className="flex justify-between font-mono text-[9.5px] text-slate-500">
                        <span>Dwell Time</span>
                        <span className="font-semibold text-slate-900">
                          {selectedStep.dwellS.toFixed(2)} s
                        </span>
                      </div>
                      <input
                        aria-label="Step dwell seconds"
                        type="range"
                        min={0}
                        max={2.0}
                        step={0.05}
                        value={selectedStep.dwellS}
                        onChange={(e) =>
                          onUpdateStep(selectedStep.id, { dwellS: Number(e.target.value) })
                        }
                        className="mt-1 w-full accent-blue-600"
                      />
                    </label>
                  )}
                </div>

                {/* 2. Contextual Robot Teach Panel (Clean Segmented Switch: Cartesian | Joints) */}
                <div
                  aria-label="Robot teach controls"
                  className="space-y-2.5 rounded-2xl border border-slate-200/90 bg-white p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[9.5px] font-semibold tracking-wider text-slate-400 uppercase">
                      Teach Pose
                    </span>
                    <div
                      role="group"
                      aria-label="Teach mode"
                      className="inline-flex rounded-lg border border-slate-200 bg-slate-100/80 p-0.5"
                    >
                      {(
                        [
                          { id: "cartesian" as const, label: "Cartesian" },
                          { id: "joints" as const, label: "Joints" },
                        ] as const
                      ).map((mode) => (
                        <button
                          key={mode.id}
                          type="button"
                          aria-pressed={teachMode === mode.id}
                          onClick={() => setTeachMode(mode.id)}
                          className={`rounded-md px-2 py-0.5 text-[10px] font-semibold transition ${
                            teachMode === mode.id
                              ? "bg-white text-slate-900 shadow-2xs"
                              : "text-slate-500 hover:text-slate-900"
                          }`}
                        >
                          {mode.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {teachMode === "cartesian" ? (
                    <div className="space-y-2.5">
                      {/* Reference Frame Switch: World vs Tool (TCP) */}
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[9.5px] font-medium text-slate-500">
                          Reference Frame
                        </span>
                        <div
                          role="group"
                          aria-label="Teach reference frame"
                          className="inline-flex rounded-lg border border-slate-200 bg-slate-100/80 p-0.5"
                        >
                          {(
                            [
                              { id: "world" as const, label: "World" },
                              { id: "tool" as const, label: "Tool (TCP)" },
                            ] as const
                          ).map((fr) => (
                            <button
                              key={fr.id}
                              type="button"
                              aria-pressed={teachFrame === fr.id}
                              onClick={() => setTeachFrame(fr.id)}
                              className={`rounded-md px-2 py-0.5 text-[9.5px] font-semibold transition ${
                                teachFrame === fr.id
                                  ? "bg-white text-slate-900 shadow-2xs"
                                  : "text-slate-500 hover:text-slate-900"
                              }`}
                            >
                              {fr.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      {teachFrame === "world" ? (
                        <>
                          <div className="grid grid-cols-3 gap-1.5">
                            {(["x", "y", "z"] as const).map((axis) => (
                              <div
                                key={axis}
                                className="rounded-xl border border-slate-200 bg-slate-50/70 p-1.5"
                              >
                                <div className="mb-1 flex items-center justify-between font-mono text-[10px]">
                                  <span className="font-bold text-blue-600 uppercase">{axis}</span>
                                  <span className="text-slate-700">
                                    {targetPos[axis].toFixed(2)}
                                  </span>
                                </div>
                                <input
                                  aria-label={`Target ${axis} meters`}
                                  type="number"
                                  step={0.01}
                                  value={targetPos[axis]}
                                  onChange={(e) =>
                                    onSolveTargetPos({
                                      x: targetPos.x,
                                      y: targetPos.y,
                                      z: targetPos.z,
                                      [axis]: Number(e.target.value) || 0,
                                    })
                                  }
                                  className="mb-1 w-full rounded border border-slate-200 bg-white px-1 py-0.5 font-mono text-[10px] text-slate-800 outline-none focus:border-blue-500"
                                />
                                <div className="flex gap-1">
                                  <button
                                    type="button"
                                    aria-label={`Gizmo ${axis} minus`}
                                    onClick={() => onNudgeTarget(axis, -0.02)}
                                    className="flex-1 rounded border border-slate-200 bg-white py-0.5 font-mono text-[10px] hover:bg-slate-100"
                                  >
                                    −
                                  </button>
                                  <button
                                    type="button"
                                    aria-label={`Gizmo ${axis} plus`}
                                    onClick={() => onNudgeTarget(axis, 0.02)}
                                    className="flex-1 rounded border border-slate-200 bg-white py-0.5 font-mono text-[10px] hover:bg-slate-100"
                                  >
                                    +
                                  </button>
                                </div>
                              </div>
                            ))}
                          </div>

                          {/* 6-DOF SE(3) Orientation (Roll, Pitch, Yaw) */}
                          <div className="space-y-1.5 rounded-xl border border-slate-200/80 bg-slate-50/55 p-2">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono text-[9.5px] font-semibold text-slate-600">
                                Orientation SE(3) · RPY (deg)
                              </span>
                              <button
                                type="button"
                                role="switch"
                                aria-label="Lock 6-DOF orientation"
                                aria-checked={orientationLocked}
                                onClick={() => onToggleOrientationLock(!orientationLocked)}
                                className={`rounded-md px-1.5 py-0.5 font-mono text-[9.5px] font-semibold transition ${
                                  orientationLocked
                                    ? "bg-blue-600 text-white"
                                    : "bg-white text-slate-500 ring-1 ring-slate-200"
                                }`}
                              >
                                {orientationLocked ? "6-DOF ON" : "3-DOF POS"}
                              </button>
                            </div>
                            <div className="grid grid-cols-3 gap-1.5">
                              {(
                                [
                                  { key: "roll" as const, short: "R", color: "text-rose-600" },
                                  { key: "pitch" as const, short: "P", color: "text-emerald-600" },
                                  { key: "yaw" as const, short: "Y", color: "text-blue-600" },
                                ] as const
                              ).map((rot) => {
                                const degVal = Math.round(targetRpy[rot.key] * radToDeg);
                                return (
                                  <div
                                    key={rot.key}
                                    className="rounded-lg border border-slate-200 bg-white p-1"
                                  >
                                    <div className="mb-0.5 flex items-center justify-between font-mono text-[9.5px]">
                                      <span className={`font-bold ${rot.color}`}>{rot.short}</span>
                                      <span className="text-slate-700">{degVal}°</span>
                                    </div>
                                    <div className="flex gap-0.5">
                                      <button
                                        type="button"
                                        aria-label={`Orientation ${rot.key} minus`}
                                        onClick={() =>
                                          onSolveTargetRpy({
                                            ...targetRpy,
                                            [rot.key]: targetRpy[rot.key] - 10 * degToRad,
                                          })
                                        }
                                        className="flex-1 rounded border border-slate-200 bg-slate-50 py-0.5 font-mono text-[9.5px] hover:bg-slate-100"
                                      >
                                        −
                                      </button>
                                      <button
                                        type="button"
                                        aria-label={`Orientation ${rot.key} plus`}
                                        onClick={() =>
                                          onSolveTargetRpy({
                                            ...targetRpy,
                                            [rot.key]: targetRpy[rot.key] + 10 * degToRad,
                                          })
                                        }
                                        className="flex-1 rounded border border-slate-200 bg-slate-50 py-0.5 font-mono text-[9.5px] hover:bg-slate-100"
                                      >
                                        +
                                      </button>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        </>
                      ) : (
                        /* Tool (TCP) Local Frame Jog + 1-Click Tool-Z Approach */
                        <div aria-label="Tool TCP relative jog" className="space-y-2">
                          <div className="grid grid-cols-3 gap-1.5">
                            {(
                              [
                                { axis: "x" as const, label: "Tool X", color: "text-rose-600" },
                                { axis: "y" as const, label: "Tool Y", color: "text-emerald-600" },
                                { axis: "z" as const, label: "Tool Z", color: "text-blue-600" },
                              ] as const
                            ).map((t) => (
                              <div
                                key={t.axis}
                                className="rounded-xl border border-slate-200 bg-slate-50/70 p-1.5"
                              >
                                <span
                                  className={`mb-1 block text-center font-mono text-[9.5px] font-bold ${t.color}`}
                                >
                                  {t.label}
                                </span>
                                <div className="flex gap-1">
                                  <button
                                    type="button"
                                    aria-label={`Tool ${t.axis} minus`}
                                    onClick={() => onNudgeToolFrame(t.axis, -0.02)}
                                    className="flex-1 rounded border border-slate-200 bg-white py-1 font-mono text-[10px] hover:bg-slate-100"
                                  >
                                    −20
                                  </button>
                                  <button
                                    type="button"
                                    aria-label={`Tool ${t.axis} plus`}
                                    onClick={() => onNudgeToolFrame(t.axis, 0.02)}
                                    className="flex-1 rounded border border-slate-200 bg-white py-1 font-mono text-[10px] hover:bg-slate-100"
                                  >
                                    +20
                                  </button>
                                </div>
                              </div>
                            ))}
                          </div>
                          <button
                            type="button"
                            onClick={() => onInsertToolApproachStep(60)}
                            className="inline-flex w-full items-center justify-center gap-1 rounded-xl border border-sky-200 bg-sky-50 px-2.5 py-1.5 text-[10.5px] font-semibold text-sky-800 transition hover:bg-sky-600 hover:text-white"
                          >
                            + Insert Tool-Z Approach (+60 mm)
                          </button>
                        </div>
                      )}

                      <div className="flex items-center justify-between rounded-lg bg-slate-50 px-2.5 py-1 font-mono text-[10px] text-slate-500">
                        <span>{orientationLocked ? "6-DOF SE(3) IK" : "3-DOF Pos IK"}</span>
                        <span
                          className={
                            lastIkMeta.reachable && !lastIkMeta.selfCollision
                              ? "font-semibold text-emerald-700"
                              : "font-semibold text-rose-600"
                          }
                        >
                          {lastIkMeta.reachable && !lastIkMeta.selfCollision
                            ? `Reachable · ${lastIkMeta.solveTimeMs.toFixed(1)} ms${
                                orientationLocked && lastIkMeta.orientationErrorDeg !== undefined
                                  ? ` · Δ${lastIkMeta.orientationErrorDeg.toFixed(1)}°`
                                  : ""
                              }`
                            : "Out of Envelope"}
                        </span>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-1.5">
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
                              <span
                                className={
                                  marginDeg < 12 ? "font-semibold text-amber-600" : "text-slate-500"
                                }
                              >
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
                                onJogJoint(spec.name, Number(event.target.value))
                              }
                              className="w-full accent-blue-600"
                            />
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {lastIkMeta.reason && (
                    <div
                      role="alert"
                      className="flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[10.5px] text-rose-700"
                    >
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      {lastIkMeta.reason}
                    </div>
                  )}

                  {/* Gripper Aperture */}
                  <div className="space-y-0.5 border-t border-slate-100 pt-2">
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
                      onChange={(e) => onChangeGripperAperture(Number(e.target.value))}
                      className="w-full accent-emerald-600"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      onUpdateStep(selectedStep.id, {
                        joints: { ...activeJoints },
                        gripperApertureM: activeApertureM,
                      })
                    }
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50/70 px-3 py-1.5 text-[11px] font-semibold text-blue-700 transition hover:bg-blue-600 hover:text-white"
                  >
                    <RefreshCw className="h-3 w-3" aria-hidden="true" />
                    Update Step Pose
                  </button>
                </div>

                {/* 3. Compact Pre-Flight Gate Summary (Shown Immediately After Planning) */}
                {report && planned && (
                  <div className="space-y-2 rounded-2xl border border-emerald-200/80 bg-emerald-50/35 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-800">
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
                          className="rounded-lg border border-slate-200/80 bg-white px-2 py-1"
                        >
                          <span className="block text-[9.5px] text-slate-500">{gate.name}</span>
                          <span
                            className={`font-mono text-[10.5px] font-semibold ${gateToneClass(gate.status)}`}
                          >
                            {gate.metric}
                          </span>
                        </div>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={() => onChangeTab("inspect")}
                      className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-[10.5px] font-semibold text-slate-700 transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700"
                    >
                      <Code2 className="h-3.5 w-3.5" aria-hidden="true" />
                      Inspect TOPP-RA Curves &amp; Python SDK
                    </button>
                  </div>
                )}
              </>
            ) : null}
          </>
        )}

        {/* TAB 2: SOLVER & MOTION CONSTRAINTS */}
        {activeTab === "solver" && (
          <div aria-label="Motion solver settings" className="space-y-3.5">
            <div className="space-y-2.5 rounded-2xl border border-slate-200/90 bg-slate-50/70 p-3">
              <span className="block font-mono text-[9.5px] font-semibold tracking-wider text-slate-400 uppercase">
                Time Parameterization
              </span>

              <label className="block space-y-1">
                <span className="text-[10.5px] font-medium text-slate-600">Velocity Profile</span>
                <select
                  aria-label="Motion profile"
                  value={profile}
                  onChange={(event) => onChangeProfile(event.target.value as MotionProfile)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[11px] font-medium text-slate-800 outline-none focus:border-blue-500"
                >
                  <option value="toppra">TOPP-RA (Time-Optimal)</option>
                  <option value="s_curve">7-Seg S-Curve (TOPP)</option>
                  <option value="smooth">Minimum-Jerk</option>
                  <option value="trapezoidal">Trapezoidal</option>
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-[10.5px] font-medium text-slate-600">
                  Default Planning Space
                </span>
                <select
                  aria-label="Planning space"
                  value={space}
                  onChange={(event) => onChangeSpace(event.target.value as PlanningSpace)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[11px] font-medium text-slate-800 outline-none focus:border-blue-500"
                >
                  <option value="joint">Joint Space (MoveJ)</option>
                  <option value="cartesian">Cartesian SLERP (MoveL)</option>
                </select>
              </label>

              <label className="block space-y-1">
                <div className="flex justify-between font-mono text-[10px] text-slate-600">
                  <span>Global Speed Scale</span>
                  <span className="font-semibold text-slate-900">
                    {Math.round(maxSpeed * 100)}%
                  </span>
                </div>
                <input
                  id="global-max-speed"
                  aria-label="Max speed scale"
                  type="range"
                  min={0.1}
                  max={1.0}
                  step={0.05}
                  value={maxSpeed}
                  onChange={(e) => onChangeMaxSpeed(Number(e.target.value))}
                  className="w-full accent-blue-600"
                />
              </label>
            </div>

            <div className="space-y-2.5 rounded-2xl border border-slate-200/90 bg-white p-3">
              <span className="block font-mono text-[9.5px] font-semibold tracking-wider text-slate-400 uppercase">
                Collision &amp; Determinism
              </span>

              <label className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50/70 px-2.5 py-2 text-[11px] text-slate-700">
                <span>RRT-Connect Detour Avoidance</span>
                <input
                  aria-label="RRT-Connect avoidance"
                  type="checkbox"
                  checked={autoRrtAvoidance}
                  onChange={(e) => onChangeAutoRrt(e.target.checked)}
                  className="accent-blue-600"
                />
              </label>

              <label className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50/70 px-2.5 py-2 text-[11px] text-slate-700">
                <span>Attached Payload Collision Check</span>
                <input
                  aria-label="Attached payload collision check"
                  type="checkbox"
                  checked={attachedPayloadCheck}
                  onChange={(e) => onChangeAttachedPayloadCheck(e.target.checked)}
                  className="accent-blue-600"
                />
              </label>

              <div className="flex items-center justify-between gap-2 pt-1">
                <label htmlFor="planner-seed" className="text-[11px] font-medium text-slate-600">
                  Deterministic Seed
                </label>
                <input
                  id="planner-seed"
                  aria-label="Planner deterministic seed"
                  type="number"
                  min={0}
                  max={99999}
                  step={1}
                  value={plannerSeed}
                  onChange={(e) => onChangePlannerSeed(Math.max(0, Number(e.target.value) || 0))}
                  className="w-24 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-[11px] text-slate-900 outline-none focus:border-blue-500"
                />
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: INSPECT & SDK — 6-STAGE PIPELINE, TOPP-RA CURVES, PYTHON SDK & EPISODE EXPORT */}
        {activeTab === "inspect" && (
          <div className="space-y-4">
            {pythonAudit && (
              <div
                aria-label="Python motion service verification"
                className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2 font-mono text-[10px] text-emerald-900"
              >
                <span className="truncate font-semibold">
                  Python HiyelxMotionService · {pythonAudit.planId}
                </span>
                <span className="shrink-0 rounded bg-white px-1.5 py-0.5 text-[9.5px] font-semibold text-emerald-700 ring-1 ring-emerald-200">
                  sha256:{pythonAudit.signatureSha256.slice(0, 8)}
                </span>
              </div>
            )}

            {report && planned ? (
              <div className="space-y-2.5 rounded-2xl border border-slate-200 bg-slate-50/70 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700">
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    50 Hz Kinematic Telemetry ({report.frameCount} frames)
                  </span>
                  <span className="font-mono text-[10px] text-slate-500">
                    {report.durationS.toFixed(2)}s
                  </span>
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
                          <span className="truncate text-[9px] text-slate-500">{st.summary}</span>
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
                            onClick={() => onChangeProfile(row.id)}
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
              <p className="rounded-xl border border-dashed border-slate-200 p-4 text-center text-[11px] text-slate-500">
                Click <strong>Plan 50 Hz Trajectory</strong> to inspect TOPP-RA phase curves and
                the 6-stage pipeline report.
              </p>
            )}

            {/* HIYELX Runtime Python SDK */}
            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                <Code2 className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
                HIYELX Runtime Python SDK
              </div>
              <pre
                aria-label="Generated HIYELX motion Python code"
                className="max-h-56 overflow-auto rounded-xl border border-slate-200 bg-slate-50 p-3 font-mono text-[10px] leading-5 text-slate-800"
              >
                {generatedPython}
              </pre>
            </div>

            {/* Physical-AI Policy Episode Export */}
            <div className="space-y-2.5 rounded-2xl border border-blue-200/80 bg-blue-50/40 p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-900">
                  <ShieldCheck className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
                  HIYELX Physical-AI Policy Safety Shield
                </span>
                <span className="font-mono text-[9.5px] text-blue-700">
                  ℝ^{policyObsDim} → ℝ^{policyActDim}
                </span>
              </div>
              <label
                htmlFor="ai-task-instruction"
                className="block text-[10.5px] font-medium text-slate-600"
              >
                Task Instruction (VLA Dataset Tag)
              </label>
              <input
                id="ai-task-instruction"
                type="text"
                value={taskInstruction}
                onChange={(e) => onChangeTaskInstruction(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] text-slate-900 focus:border-blue-500 focus:outline-none"
              />
              <button
                type="button"
                disabled={!planned || !report}
                onClick={onExportEpisodeJson}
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
  );
}
