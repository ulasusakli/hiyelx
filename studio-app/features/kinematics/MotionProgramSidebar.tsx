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
  SAMPLE_MOTION_ROUTES,
  type MotionTaskStep,
  type NamedPosePreset,
  type SampleMotionRouteId,
} from "@hiyelx/kinematics-engine";
import type { SharedSimulationScene } from "../simulation/sceneTypes.ts";

export type MotionSelection =
  | { readonly kind: "step"; readonly id: string }
  | { readonly kind: "obstacle"; readonly id: string };

interface CommandBadgeSpec {
  readonly label: string;
  readonly toneClass: string;
}

export function getMotionCommandBadge(step: MotionTaskStep): CommandBadgeSpec {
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
  readonly steps: readonly MotionTaskStep[];
  readonly selection: MotionSelection;
  readonly scene: SharedSimulationScene;
  readonly activeObjectId: string;
  readonly activeSampleRouteId: SampleMotionRouteId | null;
  readonly namedPoses: readonly NamedPosePreset[];
  readonly onApplyNamedPose: (preset: NamedPosePreset) => void;
  readonly onSelectStep: (step: MotionTaskStep) => void;
  readonly onSelectObstacle: (obstacleId: string) => void;
  readonly onRecordStep: () => void;
  readonly onInsertViaAfter: (index: number) => void;
  readonly onMoveStepOrder: (index: number, delta: -1 | 1) => void;
  readonly onDeleteStep: (stepId: string) => void;
  readonly onResetProgram: () => void;
  readonly onAutoPickAndPlace: () => void;
  readonly onApplySampleRoute: (routeId: SampleMotionRouteId) => void;
  readonly onChangeActiveObjectId: (objectId: string) => void;
  readonly onAddObstacle: () => void;
  readonly onRemoveObstacle: (obstacleId: string) => void;
  readonly onOpenBuilderEnvironment?: () => void;
}

export function MotionProgramSidebar({
  steps,
  selection,
  scene,
  activeObjectId,
  activeSampleRouteId,
  namedPoses,
  onApplyNamedPose,
  onSelectStep,
  onSelectObstacle,
  onRecordStep,
  onInsertViaAfter,
  onMoveStepOrder,
  onDeleteStep,
  onResetProgram,
  onAutoPickAndPlace,
  onApplySampleRoute,
  onChangeActiveObjectId,
  onAddObstacle,
  onRemoveObstacle,
  onOpenBuilderEnvironment,
}: MotionProgramSidebarProps) {
  const [templatesOpen, setTemplatesOpen] = useState(false);

  return (
    <aside
      aria-label="Motion Program Tree"
      className="flex w-[264px] shrink-0 flex-col overflow-hidden border-r border-slate-200/80 bg-white"
    >
      {/* Top Program Header + Templates Menu */}
      <div className="relative flex items-center justify-between gap-2 border-b border-slate-100 px-3 py-2.5">
        <div className="flex items-center gap-1.5">
          <ListOrdered className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
          <span className="text-[11.5px] font-semibold text-slate-900">Program</span>
          <span className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-medium text-slate-500">
            {steps.length} {steps.length === 1 ? "step" : "steps"}
          </span>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            aria-expanded={templatesOpen}
            aria-label="Motion templates"
            onClick={() => setTemplatesOpen((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10.5px] font-semibold transition ${
              templatesOpen
                ? "border-blue-500 bg-blue-50 text-blue-700"
                : "border-slate-200 bg-white text-slate-700 hover:border-blue-300 hover:bg-blue-50/50"
            }`}
          >
            <Sparkles className="h-3 w-3 text-blue-600" aria-hidden="true" />
            Templates
            <ChevronDown className="h-3 w-3 text-slate-400" aria-hidden="true" />
          </button>
        </div>

        {/* Clean Templates Popover */}
        {templatesOpen && (
          <div
            aria-label="Sample Motion Routes"
            className="absolute top-full right-2 left-2 z-30 mt-1 space-y-1.5 rounded-xl border border-slate-200 bg-white p-2 shadow-xl"
          >
            <div className="flex items-center justify-between px-1">
              <span className="font-mono text-[9.5px] font-semibold tracking-wider text-slate-400 uppercase">
                Quick Templates
              </span>
              <span className="font-mono text-[9px] text-slate-400">50 Hz</span>
            </div>
            <button
              type="button"
              onClick={() => {
                onAutoPickAndPlace();
                setTemplatesOpen(false);
              }}
              className="flex w-full items-center justify-between rounded-lg border border-blue-200 bg-blue-50/70 px-2.5 py-1.5 text-left transition hover:bg-blue-600 hover:text-white"
            >
              <div>
                <span className="block text-[11px] font-semibold">Auto Pick &amp; Place</span>
                <span className="block font-mono text-[9px] opacity-75">
                  7-step grasp &amp; release cycle
                </span>
              </div>
              <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            </button>

            <div className="h-px bg-slate-100" />

            <div className="space-y-1">
              {SAMPLE_MOTION_ROUTES.map((route) => {
                const active = activeSampleRouteId === route.id;
                return (
                  <button
                    key={route.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      onApplySampleRoute(route.id);
                      setTemplatesOpen(false);
                    }}
                    className={`flex w-full flex-col rounded-lg border px-2.5 py-1.5 text-left transition ${
                      active
                        ? "border-blue-600 bg-blue-600 text-white"
                        : "border-slate-200/80 bg-slate-50/70 text-slate-700 hover:border-blue-300 hover:bg-blue-50/50"
                    }`}
                  >
                    <span className="truncate text-[10.5px] font-semibold">{route.name}</span>
                    <span
                      className={`truncate font-mono text-[9px] ${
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
        )}
      </div>

      {/* Scrollable Program Sequence & Safety Zones */}
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-2.5">
        {/* Step Sequence List */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between px-1">
            <span className="font-mono text-[9.5px] font-semibold tracking-wider text-slate-400 uppercase">
              Step Sequence
            </span>
            <button
              type="button"
              onClick={onAutoPickAndPlace}
              className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-semibold text-blue-600 transition hover:bg-blue-50"
            >
              <Sparkles className="h-2.5 w-2.5" aria-hidden="true" />
              Auto Pick &amp; Place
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
                          isSelected
                            ? "bg-blue-600 text-white"
                            : "bg-slate-900 text-white"
                        }`}
                      >
                        {idx + 1}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1">
                          <span className="truncate text-[11px] font-semibold text-slate-900">
                            {step.name}
                          </span>
                        </div>
                        <div className="mt-0.5 flex items-center gap-1 font-mono text-[9px] text-slate-400">
                          <span
                            className={`rounded border px-1 py-0 font-semibold ${badge.toneClass}`}
                          >
                            {badge.label}
                          </span>
                          <span>{Math.round(step.speedScale * 100)}%</span>
                          {step.blendRadiusM > 0 && (
                            <span>· r{Math.round(step.blendRadiusM * 1000)}mm</span>
                          )}
                          {step.dwellS > 0 && <span>· {step.dwellS.toFixed(2)}s</span>}
                        </div>
                      </div>
                    </button>

                    <div className="flex shrink-0 items-center gap-0.5">
                      {idx < steps.length - 1 && (
                        <button
                          type="button"
                          title="Insert intermediate via-point"
                          onClick={() => onInsertViaAfter(idx)}
                          className="inline-flex items-center gap-0.5 rounded-md border border-blue-200 bg-blue-50 px-1 py-0.5 font-mono text-[9px] font-semibold text-blue-700 hover:bg-blue-100"
                        >
                          <GitCommitHorizontal className="h-2.5 w-2.5" aria-hidden="true" />
                          + Via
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

        {/* Named Poses Quick Recall */}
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

        {/* Target & Safety Zones Section */}
        <div className="space-y-2 border-t border-slate-100 pt-3">
          <div className="flex items-center justify-between px-1">
            <span className="inline-flex items-center gap-1 font-mono text-[9.5px] font-semibold tracking-wider text-slate-400 uppercase">
              <ShieldAlert className="h-3 w-3 text-rose-500" aria-hidden="true" />
              Targets &amp; Safety Zones
            </span>
            <button
              type="button"
              onClick={onAddObstacle}
              className="rounded-md border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700 transition hover:bg-rose-100"
            >
              + Obstacle
            </button>
          </div>

          <div className="space-y-1 px-0.5">
            <label
              htmlFor="motion-target-part"
              className="block text-[10px] font-medium text-slate-500"
            >
              Grasp Target Object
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
                  {o.name} ({o.massKg} kg)
                </option>
              ))}
            </select>
          </div>

          {scene.obstacles.length > 0 ? (
            <ul aria-label="Safety obstacles" className="space-y-1">
              {scene.obstacles.map((obs) => {
                const isObsSel = selection.kind === "obstacle" && selection.id === obs.id;
                return (
                  <li
                    key={obs.id}
                    className={`flex items-center justify-between rounded-lg border px-2 py-1 font-mono text-[10px] transition ${
                      isObsSel
                        ? "border-rose-400 bg-rose-50 text-rose-900"
                        : "border-rose-200/80 bg-rose-50/40 text-rose-800 hover:border-rose-300"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectObstacle(obs.id)}
                      className="min-w-0 flex-1 truncate text-left"
                    >
                      {obs.label} ({obs.x.toFixed(2)}, {obs.y.toFixed(2)}, {obs.z.toFixed(2)})
                    </button>
                    <button
                      type="button"
                      aria-label={`Remove ${obs.label}`}
                      onClick={() => onRemoveObstacle(obs.id)}
                      className="ml-1 shrink-0 text-rose-500 hover:text-rose-800"
                    >
                      <Trash2 className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="rounded-lg border border-dashed border-slate-200 px-2.5 py-2 text-[10px] text-slate-400">
              No keep-out obstacles in planner. Click <strong>+ Obstacle</strong> to add one.
            </p>
          )}
        </div>
      </div>

      {/* Compact Single-Source-of-Truth Working Cell Footer */}
      <div
        aria-label="Motion working cell summary"
        className="flex items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/80 px-3 py-2"
      >
        <span className="truncate font-mono text-[9.5px] text-slate-500">
          {scene.conveyors.length} conv · {scene.workpieces.length} obj · {scene.obstacles.length}{" "}
          obs
        </span>
        {onOpenBuilderEnvironment && (
          <button
            type="button"
            onClick={onOpenBuilderEnvironment}
            className="inline-flex shrink-0 items-center gap-0.5 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-700 transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700"
          >
            Edit Cell in Builder
            <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
          </button>
        )}
      </div>
    </aside>
  );
}
