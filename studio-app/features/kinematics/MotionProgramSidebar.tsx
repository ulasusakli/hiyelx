import { useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  ChevronDown,
  GitCommitHorizontal,
  ListOrdered,
  Plus,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Trash2,
} from "lucide-react";
import {
  getRecommendedRoutinesForArchetype,
  type MotionTaskStep,
  type NamedPosePreset,
  type RobotArchetype,
} from "@hiyelx/kinematics-engine";
import { getSceneZones, type SharedSimulationScene } from "../simulation/sceneTypes.ts";

export type MotionSelection =
  | { readonly kind: "step"; readonly id: string }
  | { readonly kind: "obstacle"; readonly id: string };

interface CommandBadgeSpec {
  readonly label: string;
  readonly toneClass: string;
}

export function getMotionCommandBadge(step: MotionTaskStep): CommandBadgeSpec {
  if (step.basePose2D) {
    return { label: "Nav2D", toneClass: "border-cyan-200 bg-cyan-50 text-cyan-800" };
  }
  if (step.action === "grasp") {
    return { label: "Grip", toneClass: "border-amber-200 bg-amber-50 text-amber-800" };
  }
  if (step.action === "release") {
    return { label: "Release", toneClass: "border-emerald-200 bg-emerald-50 text-emerald-700" };
  }
  if (step.action === "dwell") {
    return { label: "Wait", toneClass: "border-slate-200 bg-slate-100 text-slate-700" };
  }
  if (step.space === "cartesian") {
    return { label: "MoveL", toneClass: "border-sky-200 bg-sky-50 text-sky-700" };
  }
  return { label: "MoveJ", toneClass: "border-blue-200 bg-blue-50 text-blue-700" };
}

interface MotionProgramSidebarProps {
  readonly archetype: RobotArchetype;
  readonly steps: readonly MotionTaskStep[];
  readonly selection: MotionSelection;
  readonly scene: SharedSimulationScene;
  readonly activeObjectId: string;
  readonly activeRoutineId: string | null;
  readonly namedPoses: readonly NamedPosePreset[];
  readonly onApplyNamedPose: (preset: NamedPosePreset) => void;
  readonly onSelectStep: (step: MotionTaskStep) => void;
  readonly onSelectObstacle: (obstacleId: string) => void;
  readonly onRecordStep: () => void;
  readonly onInsertViaAfter: (index: number) => void;
  readonly onMoveStepOrder: (index: number, delta: -1 | 1) => void;
  readonly onDeleteStep: (stepId: string) => void;
  readonly onResetProgram: () => void;
  readonly onRunSmartRoutine: (routineId: string) => void;
  readonly onChangeActiveObjectId: (objectId: string) => void;
  readonly onOpenSceneTab: () => void;
  readonly onOpenBuilderEnvironment?: () => void;
}

export function MotionProgramSidebar({
  archetype,
  steps,
  selection,
  scene,
  activeObjectId,
  activeRoutineId,
  namedPoses,
  onApplyNamedPose,
  onSelectStep,
  onSelectObstacle,
  onRecordStep,
  onInsertViaAfter,
  onMoveStepOrder,
  onDeleteStep,
  onResetProgram,
  onRunSmartRoutine,
  onChangeActiveObjectId,
  onOpenSceneTab,
  onOpenBuilderEnvironment,
}: MotionProgramSidebarProps) {
  const [routinesOpen, setRoutinesOpen] = useState(false);
  const routines = getRecommendedRoutinesForArchetype(archetype);
  const primaryRoutine = routines[0]!;
  const zones = getSceneZones(scene);

  return (
    <aside
      aria-label="Motion Program Tree"
      className="flex w-[264px] shrink-0 flex-col overflow-hidden border-r border-slate-200/80 bg-white"
    >
      {/* Top Program Header + Archetype-Aware Routines Menu */}
      <div className="relative flex items-center justify-between gap-2 border-b border-slate-100 px-3 py-2.5">
        <div className="flex items-center gap-1.5">
          <ListOrdered className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
          <span className="text-[11.5px] font-semibold text-slate-900">Program</span>
          <span className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-medium text-slate-500">
            {steps.length} {steps.length === 1 ? "step" : "steps"}
          </span>
        </div>

        <button
          type="button"
          aria-expanded={routinesOpen}
          aria-label="Smart routines"
          onClick={() => setRoutinesOpen((v) => !v)}
          className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10.5px] font-semibold transition ${
            routinesOpen
              ? "border-blue-500 bg-blue-50 text-blue-700"
              : "border-slate-200 bg-white text-slate-700 hover:border-blue-300 hover:bg-blue-50/50"
          }`}
        >
          <Sparkles className="h-3 w-3 text-blue-600" aria-hidden="true" />
          Routines
          <ChevronDown className="h-3 w-3 text-slate-400" aria-hidden="true" />
        </button>

        {routinesOpen && (
          <div
            aria-label="Archetype smart routines"
            className="absolute top-full right-2 left-2 z-30 mt-1 space-y-1.5 rounded-xl border border-slate-200 bg-white p-2 shadow-xl"
          >
            <div className="flex items-center justify-between px-1">
              <span className="font-mono text-[9.5px] font-semibold tracking-wider text-slate-400 uppercase">
                Environment-Adaptive Routines
              </span>
              <span className="font-mono text-[9px] text-slate-400">50 Hz</span>
            </div>
            <div className="space-y-1">
              {routines.map((rt) => {
                const active = activeRoutineId === rt.id;
                return (
                  <button
                    key={rt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      onRunSmartRoutine(rt.id);
                      setRoutinesOpen(false);
                    }}
                    className={`flex w-full flex-col rounded-lg border px-2.5 py-1.5 text-left transition ${
                      active
                        ? "border-blue-600 bg-blue-600 text-white"
                        : "border-slate-200/80 bg-slate-50/70 text-slate-800 hover:border-blue-300 hover:bg-blue-50/50"
                    }`}
                  >
                    <span className="text-[10.5px] font-semibold">{rt.label}</span>
                    <span
                      className={`text-[9.5px] leading-snug ${
                        active ? "text-blue-100" : "text-slate-500"
                      }`}
                    >
                      {rt.description}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Scrollable Program Sequence & Scene Context */}
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-2.5">
        {/* Step Sequence List */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between px-1">
            <span className="font-mono text-[9.5px] font-semibold tracking-wider text-slate-400 uppercase">
              Step Sequence
            </span>
            <button
              type="button"
              onClick={() => onRunSmartRoutine(primaryRoutine.id)}
              className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-semibold text-blue-600 transition hover:bg-blue-50"
            >
              <Sparkles className="h-2.5 w-2.5" aria-hidden="true" />
              {primaryRoutine.label}
            </button>
          </div>

          <ol aria-label="Motion step sequence" className="space-y-1">
            {steps.map((step, idx) => {
              const isSelected = selection.kind === "step" && selection.id === step.id;
              const badge = getMotionCommandBadge(step);
              return (
                <li
                  key={step.id}
                  className={`group rounded-xl border px-2 py-1.5 transition ${
                    isSelected
                      ? "border-blue-500 bg-blue-50/55 shadow-2xs"
                      : "border-slate-200/80 bg-white hover:border-slate-300"
                  }`}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <button
                      type="button"
                      onClick={() => onSelectStep(step)}
                      className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                    >
                      <span
                        className={`grid h-5 w-5 shrink-0 place-items-center rounded-md font-mono text-[9.5px] font-bold ${
                          isSelected ? "bg-blue-600 text-white" : "bg-slate-900 text-white"
                        }`}
                      >
                        {idx + 1}
                      </span>
                      <div className="min-w-0 flex-1">
                        <span className="block truncate text-[11px] font-semibold text-slate-900">
                          {step.name}
                        </span>
                        <div className="mt-0.5 flex items-center gap-1 font-mono text-[9px] text-slate-400">
                          <span
                            className={`rounded border px-1 py-0 font-semibold ${badge.toneClass}`}
                          >
                            {badge.label}
                          </span>
                          <span>{Math.round(step.speedScale * 100)}%</span>
                          {step.dwellS > 0 && <span>· {step.dwellS.toFixed(2)}s</span>}
                        </div>
                      </div>
                    </button>

                    <div className="flex shrink-0 items-center gap-0.5">
                      {idx < steps.length - 1 && archetype !== "amr_diff" && (
                        <button
                          type="button"
                          title="Insert intermediate via-point"
                          onClick={() => onInsertViaAfter(idx)}
                          className="inline-flex items-center gap-0.5 rounded-md border border-blue-200 bg-blue-50 px-1 py-0.5 font-mono text-[9px] font-semibold text-blue-700 hover:bg-blue-100"
                        >
                          <GitCommitHorizontal className="h-2.5 w-2.5" aria-hidden="true" />+ Via
                        </button>
                      )}
                      <button
                        type="button"
                        aria-label={`Move step ${idx + 1} up`}
                        disabled={idx === 0}
                        onClick={() => onMoveStepOrder(idx, -1)}
                        className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-25"
                      >
                        <ArrowUp className="h-3 w-3" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Move step ${idx + 1} down`}
                        disabled={idx === steps.length - 1}
                        onClick={() => onMoveStepOrder(idx, 1)}
                        className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-25"
                      >
                        <ArrowDown className="h-3 w-3" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete step ${idx + 1}`}
                        disabled={steps.length <= 1}
                        onClick={() => onDeleteStep(step.id)}
                        className="rounded p-0.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-25"
                      >
                        <Trash2 className="h-3 w-3" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>

          {/* Primary Step Sequence Actions */}
          <div className="grid grid-cols-[1fr_auto] gap-1.5 pt-1">
            <button
              type="button"
              onClick={onRecordStep}
              className="inline-flex items-center justify-center gap-1 rounded-xl bg-slate-900 px-2.5 py-1.5 text-[11px] font-semibold text-white transition hover:bg-slate-800"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Record Waypoint
            </button>
            <button
              type="button"
              title="Reset program to Home step"
              aria-label="Reset program"
              onClick={onResetProgram}
              className="grid h-8 w-8 place-items-center rounded-xl border border-slate-200 bg-white text-slate-500 transition hover:bg-slate-50 hover:text-slate-900"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Named Poses Quick Recall (Arms / Bimanual / Gimbal) */}
        {archetype !== "amr_diff" && namedPoses.length > 0 && (
          <div className="space-y-1.5 border-t border-slate-100 pt-2.5">
            <span className="block px-1 font-mono text-[9.5px] font-semibold tracking-wider text-slate-400 uppercase">
              Named Poses
            </span>
            <div aria-label="Named pose presets" className="grid grid-cols-2 gap-1">
              {namedPoses.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => onApplyNamedPose(preset)}
                  className="rounded-lg border border-slate-200/80 bg-slate-50/70 px-2 py-1 text-left text-[10.5px] font-medium text-slate-700 transition hover:border-blue-300 hover:bg-blue-50/60 hover:text-blue-700"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Active Target & Obstacles Quick Reference */}
        <div className="space-y-2 border-t border-slate-100 pt-3">
          <div className="flex items-center justify-between px-1">
            <span className="inline-flex items-center gap-1 font-mono text-[9.5px] font-semibold tracking-wider text-slate-400 uppercase">
              <ShieldAlert className="h-3 w-3 text-rose-500" aria-hidden="true" />
              Scene Targets
            </span>
            <button
              type="button"
              onClick={onOpenSceneTab}
              className="rounded-md border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-blue-700 transition hover:border-blue-300 hover:bg-blue-50"
            >
              Edit Scene
            </button>
          </div>

          {archetype !== "amr_diff" && scene.workpieces.length > 0 && (
            <div className="space-y-1 px-0.5">
              <label
                htmlFor="motion-target-part"
                className="block text-[10px] font-medium text-slate-500"
              >
                {archetype === "gimbal" ? "Primary Track Target" : "Active Target Object"}
              </label>
              <select
                id="motion-target-part"
                aria-label="Active workspace object"
                value={activeObjectId}
                onChange={(e) => onChangeActiveObjectId(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-800 outline-none focus:border-blue-500"
              >
                {scene.workpieces.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name} ({o.shape})
                  </option>
                ))}
              </select>
            </div>
          )}

          {scene.obstacles.length > 0 && (
            <ul aria-label="Safety obstacles" className="space-y-1">
              {scene.obstacles.map((obs) => {
                const isObsSel = selection.kind === "obstacle" && selection.id === obs.id;
                return (
                  <li key={obs.id}>
                    <button
                      type="button"
                      onClick={() => onSelectObstacle(obs.id)}
                      className={`flex w-full items-center justify-between rounded-lg border px-2 py-1 font-mono text-[10px] transition ${
                        isObsSel
                          ? "border-rose-400 bg-rose-50 text-rose-900"
                          : "border-rose-200/80 bg-rose-50/40 text-rose-800 hover:border-rose-300"
                      }`}
                    >
                      <span className="truncate">{obs.label}</span>
                      <span className="ml-1 shrink-0 text-[9px] opacity-75 uppercase">
                        {obs.shape ?? "sphere"}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>

      {/* Compact Single-Source Working Environment Footer */}
      <div
        aria-label="Motion working cell summary"
        className="flex items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/80 px-3 py-2"
      >
        <span className="truncate font-mono text-[9.5px] text-slate-500">
          {zones.length}z · {scene.workpieces.length}p · {scene.obstacles.length}o
        </span>
        {onOpenBuilderEnvironment && (
          <button
            type="button"
            onClick={onOpenBuilderEnvironment}
            className="inline-flex shrink-0 items-center gap-0.5 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-700 transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700"
          >
            Builder Cell
            <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
          </button>
        )}
      </div>
    </aside>
  );
}
