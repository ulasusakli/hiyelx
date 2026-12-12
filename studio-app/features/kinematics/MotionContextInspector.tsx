import { useState } from "react";
import {
  ArrowLeft,
  Box,
  BrainCircuit,
  Crosshair,
  Navigation,
  Sliders,
  Trash2,
} from "lucide-react";
import type {
  CortexMissingEntitySuggestion,
  CortexPlanResult,
  JointPositions,
  KinematicChainSpec,
  MotionStepAction,
  MotionTaskStep,
  Pose2D,
  RobotArchetype,
} from "@hiyelx/kinematics-engine";
import { WorkingEnvironmentPanel } from "../configuration/WorkingEnvironmentPanel.tsx";
import type {
  SharedSimulationScene,
  SimObstacleSpec,
} from "../simulation/sceneTypes.ts";
import { CortexPlannerPanel } from "./CortexPlannerPanel.tsx";
import type { MotionSelection } from "./MotionProgramSidebar.tsx";

export type MotionInspectorTab = "step" | "cortex" | "scene";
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

interface MotionContextInspectorProps {
  readonly activeTab: MotionInspectorTab;
  readonly onChangeTab: (tab: MotionInspectorTab) => void;
  readonly archetype: RobotArchetype;
  readonly chain: KinematicChainSpec;
  readonly maxReachM: number;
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
  readonly activeBasePose2D: Pose2D;
  readonly activeObjectId: string;
  readonly scene: SharedSimulationScene;
  readonly cortexPrompt: string;
  readonly cortexResult: CortexPlanResult | null;
  readonly onChangeScene: (next: SharedSimulationScene) => void;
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
  readonly onPlanAmrGoal2D: (goal: Pose2D) => void;
  readonly onAimGimbalAtPoint: (label: string, xyz: readonly [number, number, number]) => void;
  readonly onChangeCortexPrompt: (prompt: string) => void;
  readonly onCompileCortex: (promptOverride?: string) => void;
  readonly onAddMissingCortexEntity: (entity: CortexMissingEntitySuggestion) => void;
}

export function MotionContextInspector({
  activeTab,
  onChangeTab,
  archetype,
  chain,
  maxReachM,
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
  activeBasePose2D,
  activeObjectId,
  scene,
  cortexPrompt,
  cortexResult,
  onChangeScene,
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
  onPlanAmrGoal2D,
  onAimGimbalAtPoint,
  onChangeCortexPrompt,
  onCompileCortex,
  onAddMissingCortexEntity,
}: MotionContextInspectorProps) {
  const [teachMode, setTeachMode] = useState<TeachMode>("cartesian");
  const [teachFrame, setTeachFrame] = useState<TeachFrame>("world");
  const [amrGoalX, setAmrGoalX] = useState<number>(0.85);
  const [amrGoalY, setAmrGoalY] = useState<number>(0.5);
  const [amrGoalYawDeg, setAmrGoalYawDeg] = useState<number>(0);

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
      className="flex w-[348px] shrink-0 flex-col overflow-hidden border-l border-slate-200/80 bg-white"
    >
      {/* Clean 3-Tab Inspector Switcher: Step · Cortex · Scene */}
      <div
        role="tablist"
        aria-label="Motion Inspector Tabs"
        className="grid grid-cols-3 gap-1 border-b border-slate-100 bg-slate-50/80 p-2"
      >
        {(
          [
            {
              id: "step" as const,
              label: selection.kind === "obstacle" ? "Obstacle" : "Step",
              icon: Sliders,
            },
            { id: "cortex" as const, label: "Cortex", icon: BrainCircuit },
            { id: "scene" as const, label: "Scene", icon: Box },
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
              className={`inline-flex items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-semibold transition ${
                active
                  ? "bg-white text-slate-950 shadow-2xs ring-1 ring-slate-200/80"
                  : "text-slate-500 hover:text-slate-900"
              }`}
            >
              <Icon
                className={`h-3.5 w-3.5 shrink-0 ${active ? "text-blue-600" : "text-slate-400"}`}
                aria-hidden="true"
              />
              <span className="truncate">{tab.label}</span>
            </button>
          );
        })}
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto p-3.5">
        {/* =====================================================================
            TAB 1: CONTEXTUAL STEP / OBSTACLE / ARCHETYPE TEACH PANEL
            ===================================================================== */}
        {activeTab === "step" && (
          <>
            {selection.kind === "obstacle" && selectedObstacle ? (
              <div
                aria-label="Safety obstacle inspector"
                className="space-y-3 rounded-2xl border border-rose-200/80 bg-rose-50/35 p-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11.5px] font-semibold text-rose-900">
                    Safety Obstacle ({selectedObstacle.shape ?? "sphere"})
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
                    max={0.4}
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
                {/* 1. Selected Step Properties */}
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
                    {archetype !== "amr_diff" && (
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
                        {chain.gripper && <option value="grasp">Grip (Attach)</option>}
                        {chain.gripper && <option value="release">Release (Detach)</option>}
                        <option value="dwell">Wait (Dwell)</option>
                      </select>
                    )}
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
                        <span>Dwell</span>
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
                  </div>
                </div>

                {/* 2. Archetype-Aware Teach Controls */}
                {archetype === "amr_diff" ? (
                  <div
                    aria-label="AMR 2D Navigation Goal Controls"
                    className="space-y-3 rounded-2xl border border-cyan-200/80 bg-cyan-50/30 p-3"
                  >
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1 font-mono text-[9.5px] font-semibold tracking-wider text-cyan-800 uppercase">
                        <Navigation className="h-3 w-3" aria-hidden="true" />
                        2D Rover Navigation Goal
                      </span>
                      <span className="font-mono text-[9.5px] text-slate-500">
                        Now ({activeBasePose2D.x.toFixed(2)}, {activeBasePose2D.y.toFixed(2)})
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5 font-mono text-[10px]">
                      <label className="flex flex-col gap-0.5 text-slate-600">
                        Goal X (m)
                        <input
                          aria-label="AMR Goal X"
                          type="number"
                          step="0.1"
                          value={amrGoalX}
                          onChange={(e) => setAmrGoalX(Number(e.target.value) || 0)}
                          className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-slate-900"
                        />
                      </label>
                      <label className="flex flex-col gap-0.5 text-slate-600">
                        Goal Y (m)
                        <input
                          aria-label="AMR Goal Y"
                          type="number"
                          step="0.1"
                          value={amrGoalY}
                          onChange={(e) => setAmrGoalY(Number(e.target.value) || 0)}
                          className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-slate-900"
                        />
                      </label>
                      <label className="flex flex-col gap-0.5 text-slate-600">
                        Heading°
                        <input
                          aria-label="AMR Goal Heading"
                          type="number"
                          step="15"
                          value={amrGoalYawDeg}
                          onChange={(e) => setAmrGoalYawDeg(Number(e.target.value) || 0)}
                          className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-slate-900"
                        />
                      </label>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        onPlanAmrGoal2D({
                          x: amrGoalX,
                          y: amrGoalY,
                          theta: amrGoalYawDeg * degToRad,
                        })
                      }
                      className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-cyan-700 px-3 py-1.5 text-[11px] font-semibold text-white transition hover:bg-cyan-800"
                    >
                      <Navigation className="h-3.5 w-3.5" aria-hidden="true" />
                      Plan 2D Hybrid A* to Goal
                    </button>
                  </div>
                ) : archetype === "gimbal" ? (
                  <div
                    aria-label="Gimbal Pan Tilt Controls"
                    className="space-y-3 rounded-2xl border border-sky-200/80 bg-sky-50/30 p-3"
                  >
                    <span className="inline-flex items-center gap-1 font-mono text-[9.5px] font-semibold tracking-wider text-sky-800 uppercase">
                      <Crosshair className="h-3 w-3" aria-hidden="true" />
                      Optical Pan / Tilt Boresight (+X)
                    </span>
                    <div className="space-y-2">
                      {chain.joints.map((spec) => {
                        const val = activeJoints[spec.name] ?? 0;
                        return (
                          <div key={spec.name} className="space-y-0.5">
                            <div className="flex items-center justify-between font-mono text-[10px]">
                              <label htmlFor={`jog-${spec.name}`} className="font-medium text-slate-700">
                                {spec.name}
                              </label>
                              <span className="text-slate-600">{(val * radToDeg).toFixed(1)}°</span>
                            </div>
                            <input
                              id={`jog-${spec.name}`}
                              type="range"
                              min={spec.limit.lowerRad}
                              max={spec.limit.upperRad}
                              step={0.01}
                              value={val}
                              onChange={(event) => onJogJoint(spec.name, Number(event.target.value))}
                              className="w-full accent-sky-600"
                            />
                          </div>
                        );
                      })}
                    </div>
                    {scene.workpieces.length > 0 && (
                      <div className="space-y-1 border-t border-sky-200/60 pt-2">
                        <span className="font-mono text-[9.5px] font-semibold text-slate-500 uppercase">
                          1-Click Lock Onto Scene Target
                        </span>
                        <div className="flex flex-wrap gap-1">
                          {scene.workpieces.map((wp) => (
                            <button
                              key={wp.id}
                              type="button"
                              onClick={() => onAimGimbalAtPoint(wp.name, wp.position)}
                              className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-white px-2 py-1 text-[10.5px] font-semibold text-sky-800 hover:bg-sky-600 hover:text-white"
                            >
                              <span
                                className="h-2 w-2 rounded-full"
                                style={{ backgroundColor: wp.color }}
                              />
                              {wp.name}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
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

                            {chain.joints.length >= 5 && (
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
                            )}
                          </>
                        ) : (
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
                              ? `Reachable · ${lastIkMeta.solveTimeMs.toFixed(1)} ms`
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
                            radToDeg;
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
                                  {(val * radToDeg).toFixed(1)}°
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

                    {/* Parallel Jaw Gripper Slider */}
                    {chain.gripper && (
                      <div className="border-t border-slate-100 pt-2">
                        <div className="flex items-center justify-between font-mono text-[10px]">
                          <span className="font-medium text-slate-600">Gripper Aperture</span>
                          <span className="font-semibold text-slate-900">
                            {(activeApertureM * 1000).toFixed(0)} mm
                          </span>
                        </div>
                        <input
                          aria-label="Gripper aperture"
                          type="range"
                          min={0}
                          max={maxGripM}
                          step={0.002}
                          value={activeApertureM}
                          onChange={(e) => onChangeGripperAperture(Number(e.target.value))}
                          className="mt-1 w-full accent-emerald-600"
                        />
                      </div>
                    )}
                  </div>
                )}
              </>
            ) : null}
          </>
        )}

        {/* =====================================================================
            TAB 2: HIYELX CORTEX — NATURAL-LANGUAGE VLA TASK PLANNER
            ===================================================================== */}
        {activeTab === "cortex" && (
          <CortexPlannerPanel
            archetype={archetype}
            prompt={cortexPrompt}
            onChangePrompt={onChangeCortexPrompt}
            lastResult={cortexResult}
            onCompileAndRun={onCompileCortex}
            onAddMissingEntity={onAddMissingCortexEntity}
          />
        )}

        {/* =====================================================================
            TAB 3: INLINE WORKING ENVIRONMENT v2 SCENE AUTHORING
            ===================================================================== */}
        {activeTab === "scene" && (
          <WorkingEnvironmentPanel
            compact
            scene={scene}
            reachM={maxReachM}
            onChangeScene={onChangeScene}
          />
        )}
      </div>
    </aside>
  );
}
