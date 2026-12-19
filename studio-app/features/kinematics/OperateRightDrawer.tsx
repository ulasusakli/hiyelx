import { useState } from "react";
import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  Bookmark,
  Box,
  Check,
  Copy,
  Crosshair,
  Navigation,
  Pencil,
  Play,
  Plus,
  Radio,
  RotateCcw,
  Save,
  ShieldAlert,
  Sliders,
  Sparkles,
  Trash2,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import type { LiveMachineState, LiveWorldObject } from "@hiyelx/api-client";
import type { PhysicsEngine } from "@hiyelx/config-engine";
import {
  getRecommendedRoutinesForArchetype,
  type JointPositions,
  type KinematicChainSpec,
  type MotionTaskStep,
  type NamedPosePreset,
  type Pose2D,
  type RobotArchetype,
} from "@hiyelx/kinematics-engine";
import { STUDIO_DOCS_URL, studioButtonClass, studioCardClass, StudioTabBar } from "@hiyelx/ui";
import { resolveHiyelxSimEngine } from "../configuration/simulationEngines.ts";
import { WorkingEnvironmentPanel } from "../configuration/WorkingEnvironmentPanel.tsx";
import type { HostConnectionHealth } from "../shell/hostHealth.ts";
import type { SharedSimulationScene } from "../simulation/sceneTypes.ts";
import type { SavedPoseSlotIndex, SavedPoseSlotRecord } from "./savedPoses.ts";

export type OperateDrawerTab = "live" | "control" | "scene";

export interface OperateLiveCommandEvent {
  readonly id: string;
  readonly revision: number;
  readonly command: string;
  readonly source: string;
  readonly time: string;
  readonly safeStopped: boolean;
}

interface OperateRightDrawerProps {
  readonly activeTab: OperateDrawerTab;
  readonly onChangeTab: (tab: OperateDrawerTab) => void;
  readonly archetype: RobotArchetype;
  readonly chain: KinematicChainSpec;
  readonly maxReachM: number;
  readonly isOnline: boolean;
  readonly connectedOrigin: string | null;
  readonly hostHealth: HostConnectionHealth | null;
  readonly workspacePhysicsEngine: PhysicsEngine;
  readonly liveExternalState: LiveMachineState | null;
  readonly liveEvents: readonly OperateLiveCommandEvent[];
  readonly liveWorldObjects: readonly LiveWorldObject[];
  readonly safeStopped: boolean;
  readonly activeJoints: JointPositions;
  readonly activeApertureM: number;
  readonly maxGripM: number;
  readonly activeBasePose2D: Pose2D;
  readonly activeTargetFrameId: string;
  readonly targetPos: { readonly x: number; readonly y: number; readonly z: number };
  readonly targetRpy: { readonly roll: number; readonly pitch: number; readonly yaw: number };
  readonly orientationLocked: boolean;
  readonly lastIkMeta: {
    readonly reachable: boolean;
    readonly selfCollision: boolean;
    readonly solveTimeMs: number;
  };
  readonly steps: readonly MotionTaskStep[];
  readonly selectedStepId: string;
  readonly namedPoses: readonly NamedPosePreset[];
  readonly savedPoseSlots: readonly SavedPoseSlotRecord[];
  readonly activePoseSlot: SavedPoseSlotIndex | null;
  readonly activeRoutineId: string | null;
  readonly scene: SharedSimulationScene;
  readonly activeRobotLabel: string | null;
  readonly generatedPython: string;
  readonly onOpenConnect?: () => void;
  readonly onOpenBuilderEnvironment?: () => void;
  readonly onSendHome: () => void;
  readonly onGoToSavedPose: (slot: SavedPoseSlotRecord) => void;
  readonly onSaveCurrentPoseSlot: (slot: SavedPoseSlotIndex, name: string) => void;
  readonly onResetSavedPoses: () => void;
  readonly onSafeStop: () => void;
  readonly onClearSafeStop?: () => void;
  readonly onJogJoint: (name: string, valueRad: number) => void;
  readonly onChangeGripperAperture: (apertureM: number) => void;
  readonly onSolveTargetPos: (next: { x: number; y: number; z: number }) => void;
  readonly onNudgeTarget: (axis: "x" | "y" | "z", delta: number) => void;
  readonly onToggleOrientationLock: (locked: boolean) => void;
  readonly onPlanAmrGoal2D: (goal: Pose2D) => void;
  readonly onApplyNamedPose: (preset: NamedPosePreset) => void;
  readonly onRunSmartRoutine: (routineId: string) => void;
  readonly onSelectStep: (step: MotionTaskStep) => void;
  readonly onRecordStep: () => void;
  readonly onDeleteStep: (stepId: string) => void;
  readonly onResetProgram: () => void;
  readonly onPlanTrajectory: () => void;
  readonly onChangeScene: (next: SharedSimulationScene) => void;
}

/**
 * Clean 3-tab right drawer for Operate:
 * 1. `Live` — IDE Python SDK live command stream, joint/base telemetry, Home & Safe Stop.
 * 2. `Control` — Manual Joints/Cartesian jog, Named Poses, 1-click Smart Routines & Waypoints.
 * 3. `Scene` — Live IDE world objects + Working Environment templates & YAML.
 */
export function OperateRightDrawer({
  activeTab,
  onChangeTab,
  archetype,
  chain,
  maxReachM,
  isOnline,
  connectedOrigin,
  hostHealth,
  workspacePhysicsEngine,
  liveExternalState,
  liveEvents,
  liveWorldObjects,
  safeStopped,
  activeJoints,
  activeApertureM,
  maxGripM,
  activeBasePose2D,
  activeTargetFrameId,
  targetPos,
  orientationLocked,
  lastIkMeta,
  steps,
  selectedStepId,
  namedPoses,
  savedPoseSlots,
  activePoseSlot,
  activeRoutineId,
  scene,
  activeRobotLabel,
  generatedPython,
  onOpenConnect,
  onOpenBuilderEnvironment,
  onSendHome,
  onGoToSavedPose,
  onSaveCurrentPoseSlot,
  onResetSavedPoses,
  onSafeStop,
  onClearSafeStop,
  onJogJoint,
  onChangeGripperAperture,
  onSolveTargetPos,
  onNudgeTarget,
  onToggleOrientationLock,
  onPlanAmrGoal2D,
  onApplyNamedPose,
  onRunSmartRoutine,
  onSelectStep,
  onRecordStep,
  onDeleteStep,
  onResetProgram,
  onPlanTrajectory,
  onChangeScene,
}: OperateRightDrawerProps) {
  const [teachMode, setTeachMode] = useState<"cartesian" | "joints">("cartesian");
  const [routinesOpen, setRoutinesOpen] = useState(false);
  const [copiedSdk, setCopiedSdk] = useState(false);
  const [editingSlot, setEditingSlot] = useState<SavedPoseSlotIndex | null>(null);
  const [editingSlotName, setEditingSlotName] = useState("");
  const [amrGoalX, setAmrGoalX] = useState(0.75);
  const [amrGoalY, setAmrGoalY] = useState(0.35);
  const [amrGoalYawDeg, setAmrGoalYawDeg] = useState(0);

  const radToDeg = 180 / Math.PI;
  const simEngine = resolveHiyelxSimEngine(workspacePhysicsEngine);
  const routines = getRecommendedRoutinesForArchetype(archetype);

  const renderSavedPosesCard = (compactHint?: boolean) => (
    <div
      aria-label="Saved robot pose slots"
      className={studioCardClass(false, "space-y-2 p-3")}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1 font-mono text-[9.5px] font-semibold tracking-wider text-slate-500 uppercase">
          <Bookmark className="h-3 w-3 text-[#2563eb]" aria-hidden="true" />
          Saved Poses (5 Slots)
        </span>
        <button
          type="button"
          onClick={onResetSavedPoses}
          title="Restore 5 default robot pose slots"
          className="font-mono text-[9.5px] text-slate-400 hover:text-[#111317]"
        >
          Reset
        </button>
      </div>
      <div className="grid grid-cols-1 gap-1">
        {savedPoseSlots.map((slot) => {
          const isEditing = editingSlot === slot.slot;
          const isActive = activePoseSlot === slot.slot;
          if (isEditing) {
            return (
              <div
                key={slot.slot}
                className="space-y-1.5 rounded-lg border border-[#2563eb] bg-blue-50/40 p-2"
              >
                <div className="flex items-center gap-1.5">
                  <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded bg-[#111317] font-mono text-[9px] font-bold text-white">
                    {slot.slot}
                  </span>
                  <input
                    type="text"
                    aria-label={`Pose slot ${slot.slot} name`}
                    value={editingSlotName}
                    maxLength={32}
                    onChange={(e) => setEditingSlotName(e.target.value)}
                    className="min-w-0 flex-1 rounded border border-[#d6dae0] bg-white px-2 py-0.5 text-[11px] font-medium text-[#111317] outline-none focus:border-[#2563eb]"
                  />
                  <button
                    type="button"
                    aria-label={`Cancel editing slot ${slot.slot}`}
                    onClick={() => setEditingSlot(null)}
                    className="rounded p-0.5 text-slate-400 hover:text-slate-700"
                  >
                    <X className="h-3 w-3" aria-hidden="true" />
                  </button>
                </div>
                <div className="flex items-center justify-between gap-1.5">
                  <span className="font-mono text-[9px] text-slate-500">
                    Captures current live pose → syncs with Python SDK
                  </span>
                  <button
                    type="button"
                    aria-label={`Save current pose to slot ${slot.slot}`}
                    onClick={() => {
                      const nextName = editingSlotName.trim() || slot.name;
                      onSaveCurrentPoseSlot(slot.slot, nextName);
                      setEditingSlot(null);
                    }}
                    className={studioButtonClass("primary", "xs", "font-semibold")}
                  >
                    <Save className="h-3 w-3" aria-hidden="true" />
                    Save Current
                  </button>
                </div>
              </div>
            );
          }

          const previewText = slot.basePose2D
            ? `(${slot.basePose2D.x.toFixed(2)}, ${slot.basePose2D.y.toFixed(2)})m`
            : Object.values(slot.jointsDeg)
                .slice(0, 4)
                .map((d) => `${Math.round(d)}°`)
                .join(" ");

          return (
            <div
              key={slot.slot}
              className={`flex items-center justify-between gap-1.5 rounded-lg border px-2 py-1 transition-colors ${
                isActive
                  ? "border-[#2563eb] bg-blue-50/50"
                  : "border-[#eceef1] bg-[#fafafa] hover:border-[#cfd5dd]"
              }`}
            >
              <button
                type="button"
                aria-label={`Move to saved pose ${slot.slot}: ${slot.name}`}
                onClick={() => onGoToSavedPose(slot)}
                className="flex min-w-0 flex-1 items-center gap-2 text-left"
              >
                <span
                  className={`flex h-4 w-4 shrink-0 items-center justify-center rounded font-mono text-[9px] font-bold ${
                    isActive ? "bg-[#2563eb] text-white" : "bg-[#e9ecef] text-slate-700"
                  }`}
                >
                  {slot.slot}
                </span>
                <span className="truncate text-[11px] font-semibold text-[#111317]">
                  {slot.name}
                </span>
                {slot.updatedBy === "python_sdk" && (
                  <span className="rounded bg-emerald-100 px-1 font-mono text-[8.5px] font-semibold text-emerald-700">
                    SDK
                  </span>
                )}
                <span className="ml-auto truncate font-mono text-[9.5px] text-slate-400">
                  {previewText}
                </span>
              </button>
              <button
                type="button"
                aria-label={`Edit pose slot ${slot.slot}`}
                title="Rename or capture current pose into this slot"
                onClick={() => {
                  setEditingSlot(slot.slot);
                  setEditingSlotName(slot.name);
                }}
                className="rounded p-1 text-slate-400 hover:bg-white hover:text-[#111317]"
              >
                <Pencil className="h-3 w-3" aria-hidden="true" />
              </button>
            </div>
          );
        })}
      </div>
      {!compactHint && (
        <p className="font-mono text-[9.5px] text-slate-400">
          Python: <code className="text-slate-600">await cell.go_to_pose(&quot;{savedPoseSlots[1]?.name ?? "Home"}&quot;)</code>
        </p>
      )}
    </div>
  );

  return (
    <aside
      aria-label="Operate Inspector"
      className="flex w-[352px] shrink-0 flex-col overflow-hidden border-l border-[#e2e5e9] bg-white text-xs text-[#111317]"
    >
      {/* Clean 3-Tab Switcher: Live | Control | Scene */}
      <div className="shrink-0 border-b border-[#e2e5e9] bg-[#fafafa] p-2.5">
        <StudioTabBar<OperateDrawerTab>
          ariaLabel="Operate panel tabs"
          size="sm"
          activeId={activeTab}
          onChange={onChangeTab}
          className="grid w-full grid-cols-3"
          tabs={[
            {
              id: "live",
              label: "Live",
              icon: (
                <Radio
                  className={`h-3.5 w-3.5 ${isOnline ? "text-emerald-600" : "text-slate-400"}`}
                  aria-hidden="true"
                />
              ),
            },
            {
              id: "control",
              label: "Control",
              icon: <Sliders className="h-3.5 w-3.5" aria-hidden="true" />,
            },
            {
              id: "scene",
              label: "Scene",
              icon: <Box className="h-3.5 w-3.5" aria-hidden="true" />,
            },
          ]}
        />
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto p-3.5">
        {/* =================================================================
            TAB 1: LIVE (IDE Python SDK Stream & Real-Time Telemetry)
            ================================================================= */}
        {activeTab === "live" && (
          <>
            {/* Connection State Card */}
            {isOnline && connectedOrigin ? (
              <div className="space-y-2 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-900">
                    <Wifi className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                    IDE Live Bridge Active
                  </span>
                  <span className="rounded-md bg-white px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-emerald-700">
                    {hostHealth?.latencyMs != null ? `${hostHealth.latencyMs} ms` : "ONLINE"}
                  </span>
                </div>
                <p className="font-mono text-[10px] text-emerald-800">
                  {connectedOrigin} · {simEngine.brandName}
                </p>
                <p className="text-[11px] leading-relaxed text-emerald-900/90">
                  Scripts running in your IDE drive this 3D stage in real time.
                </p>
              </div>
            ) : (
              <div className={studioCardClass(false, "space-y-2.5 bg-[#fafafa] p-3.5")}>
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-[#111317]">
                    <WifiOff className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                    StudioHost Offline
                  </span>
                  <span className="rounded-md border border-[#e2e5e9] bg-white px-1.5 py-0.5 font-mono text-[9.5px] text-slate-500">
                    {simEngine.brandName}
                  </span>
                </div>
                <p className="text-[11px] leading-relaxed text-slate-600">
                  Connect local StudioHost to watch Python scripts from VS Code, Cursor, or PyCharm
                  move this robot live. You can still test manually in the{" "}
                  <strong className="font-medium text-[#111317]">Control</strong> tab offline.
                </p>
                <div className="flex flex-wrap items-center gap-1.5">
                  {onOpenConnect && (
                    <button
                      type="button"
                      onClick={onOpenConnect}
                      className={studioButtonClass("primary", "xs", "font-semibold")}
                    >
                      Go to Connect
                      <ArrowRight className="h-3 w-3" aria-hidden="true" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onChangeTab("control")}
                    className={studioButtonClass("secondary", "xs")}
                  >
                    Manual Control
                  </button>
                </div>
              </div>
            )}

            {/* Safe Stop Notice */}
            {safeStopped && (
              <div
                role="alert"
                className="flex items-center justify-between gap-2 rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-[11px] font-medium text-rose-800"
              >
                <span className="inline-flex items-center gap-1.5">
                  <ShieldAlert className="h-3.5 w-3.5 text-rose-600" aria-hidden="true" />
                  SAFE-STOP ACTIVE
                </span>
                {onClearSafeStop && (
                  <button
                    type="button"
                    onClick={onClearSafeStop}
                    className={studioButtonClass("secondary", "xs")}
                  >
                    Resume
                  </button>
                )}
              </div>
            )}

            {/* Live Quick Controls */}
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={onSendHome}
                className={studioButtonClass("secondary", "xs", "flex-1")}
              >
                <RotateCcw className="h-3 w-3" aria-hidden="true" />
                Home (Zero)
              </button>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(generatedPython);
                  setCopiedSdk(true);
                  setTimeout(() => setCopiedSdk(false), 1400);
                }}
                className={studioButtonClass("secondary", "xs", "flex-1")}
              >
                {copiedSdk ? (
                  <Check className="h-3 w-3 text-emerald-600" aria-hidden="true" />
                ) : (
                  <Copy className="h-3 w-3" aria-hidden="true" />
                )}
                {copiedSdk ? "Copied SDK" : "Copy Python"}
              </button>
              <button
                type="button"
                onClick={onSafeStop}
                className={studioButtonClass("danger", "xs")}
              >
                <ShieldAlert className="h-3 w-3" aria-hidden="true" />
                Stop
              </button>
            </div>

            {/* 5 Editable & Clickable Saved Pose Slots (2-way synced with Python SDK) */}
            {renderSavedPosesCard(false)}

            {/* Live Joint / Base Telemetry Table */}
            <div className={studioCardClass(false, "overflow-hidden")}>
              <div className="flex items-center justify-between border-b border-[#eceef1] bg-[#fafafa] px-3 py-2">
                <span className="font-mono text-[9.5px] font-semibold tracking-wider text-slate-500 uppercase">
                  Live Telemetry
                </span>
                <span className="font-mono text-[9.5px] text-slate-400">
                  {liveExternalState ? `rev ${liveExternalState.revision}` : `frame: ${activeTargetFrameId}`}
                </span>
              </div>
              {archetype === "amr_diff" ? (
                <div className="grid grid-cols-3 gap-2 p-3 text-center font-mono text-[11px]">
                  <div className="rounded-lg bg-[#fafafa] py-1.5">
                    <span className="block text-[9px] text-slate-400">X (m)</span>
                    <span className="font-semibold">{activeBasePose2D.x.toFixed(2)}</span>
                  </div>
                  <div className="rounded-lg bg-[#fafafa] py-1.5">
                    <span className="block text-[9px] text-slate-400">Y (m)</span>
                    <span className="font-semibold">{activeBasePose2D.y.toFixed(2)}</span>
                  </div>
                  <div className="rounded-lg bg-[#fafafa] py-1.5">
                    <span className="block text-[9px] text-slate-400">Yaw</span>
                    <span className="font-semibold">
                      {Math.round(activeBasePose2D.theta * radToDeg)}°
                    </span>
                  </div>
                </div>
              ) : (
                <div className="divide-y divide-[#eceef1] font-mono text-[10.5px]">
                  {chain.joints.map((j) => {
                    const deg = (activeJoints[j.name] ?? 0) * radToDeg;
                    return (
                      <div key={j.name} className="flex items-center justify-between px-3 py-1.5">
                        <span className="text-slate-600">{j.name}</span>
                        <span className="font-semibold text-[#111317] tabular-nums">
                          {deg.toFixed(1)}°
                        </span>
                      </div>
                    );
                  })}
                  {chain.gripper && (
                    <div className="flex items-center justify-between px-3 py-1.5">
                      <span className="text-slate-600">gripper</span>
                      <span className="font-semibold text-emerald-700 tabular-nums">
                        {(activeApertureM * 1000).toFixed(0)} mm
                      </span>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Incoming IDE Command Stream */}
            <div
              aria-label="Live IDE command stream"
              className={studioCardClass(false, "overflow-hidden")}
            >
              <div className="flex items-center justify-between border-b border-[#eceef1] bg-[#fafafa] px-3 py-2">
                <span className="inline-flex items-center gap-1.5 font-mono text-[9.5px] font-semibold tracking-wider text-slate-500 uppercase">
                  <Activity className="h-3 w-3 text-[#2563eb]" aria-hidden="true" />
                  IDE Command Stream
                </span>
                <span className="font-mono text-[9.5px] text-slate-400">
                  {liveEvents.length} event{liveEvents.length === 1 ? "" : "s"}
                </span>
              </div>
              {liveEvents.length === 0 ? (
                <div className="space-y-1.5 p-3 text-[11px] text-slate-500">
                  <p>Waiting for commands from your Python script.</p>
                  <code className="block rounded-md border border-[#eceef1] bg-[#fafafa] px-2 py-1 font-mono text-[10px] text-[#111317]">
                    $ uv run python pick_and_place.py
                  </code>
                </div>
              ) : (
                <ul className="max-h-48 divide-y divide-[#eceef1] overflow-y-auto font-mono text-[10px]">
                  {liveEvents.map((ev) => (
                    <li key={ev.id} className="flex items-center justify-between gap-2 px-3 py-1.5">
                      <div className="min-w-0">
                        <span
                          className={`font-semibold ${
                            ev.safeStopped ? "text-rose-700" : "text-[#111317]"
                          }`}
                        >
                          {ev.command}
                        </span>
                        <span className="ml-1.5 text-[9px] text-slate-400">
                          {ev.source} · rev {ev.revision}
                        </span>
                      </div>
                      <span className="shrink-0 text-[9px] text-slate-400">{ev.time}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </>
        )}

        {/* =================================================================
            TAB 2: CONTROL (Manual Jog, Quick Poses, Smart Routines & Waypoints)
            ================================================================= */}
        {activeTab === "control" && (
          <>
            {/* 5 Editable Pose Slots (capture right while jogging!) */}
            {renderSavedPosesCard(true)}

            {/* Quick Poses + 1-Click Smart Routines */}
            <div className={studioCardClass(false, "space-y-2.5 p-3")}>
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[9.5px] font-semibold tracking-wider text-slate-500 uppercase">
                  Quick Poses &amp; Routines
                </span>
                <div className="relative">
                  <button
                    type="button"
                    aria-label="Smart routines"
                    aria-expanded={routinesOpen}
                    onClick={() => setRoutinesOpen((v) => !v)}
                    className={studioButtonClass("secondary", "xs")}
                  >
                    <Sparkles className="h-3 w-3 text-[#2563eb]" aria-hidden="true" />
                    Routines
                  </button>
                  {routinesOpen && (
                    <div
                      aria-label="Archetype smart routines"
                      className="absolute right-0 z-30 mt-1.5 w-60 space-y-1 rounded-xl border border-[#d6dae0] bg-white p-1.5 shadow-xl"
                    >
                      {routines.map((rt) => (
                        <button
                          key={rt.id}
                          type="button"
                          onClick={() => {
                            onRunSmartRoutine(rt.id);
                            setRoutinesOpen(false);
                          }}
                          className={`w-full rounded-lg px-2.5 py-1.5 text-left transition-colors duration-150 ${
                            activeRoutineId === rt.id
                              ? "bg-blue-50 text-[#1d4ed8]"
                              : "hover:bg-[#f4f5f6]"
                          }`}
                        >
                          <p className="text-[11px] font-semibold text-[#111317]">{rt.label}</p>
                          <p className="text-[10px] text-slate-500">{rt.description}</p>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap gap-1">
                {namedPoses.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => onApplyNamedPose(preset)}
                    className={studioButtonClass("secondary", "xs")}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Manual Jog Controls */}
            {archetype === "amr_diff" ? (
              <div
                aria-label="AMR 2D Navigation Goal Controls"
                className={studioCardClass(false, "space-y-3 p-3")}
              >
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1 font-mono text-[9.5px] font-semibold tracking-wider text-slate-500 uppercase">
                    <Navigation className="h-3 w-3 text-[#2563eb]" aria-hidden="true" />
                    2D Rover Goal
                  </span>
                  <span className="font-mono text-[10px] text-slate-500">
                    ({activeBasePose2D.x.toFixed(2)}, {activeBasePose2D.y.toFixed(2)}) m
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1.5 font-mono text-[10px]">
                  <label className="flex flex-col gap-1 text-slate-600">
                    X (m)
                    <input
                      aria-label="AMR Goal X"
                      type="number"
                      step="0.1"
                      value={amrGoalX}
                      onChange={(e) => setAmrGoalX(Number(e.target.value) || 0)}
                      className="rounded-lg border border-[#d6dae0] bg-[#fafafa] px-2 py-1 text-[#111317]"
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-slate-600">
                    Y (m)
                    <input
                      aria-label="AMR Goal Y"
                      type="number"
                      step="0.1"
                      value={amrGoalY}
                      onChange={(e) => setAmrGoalY(Number(e.target.value) || 0)}
                      className="rounded-lg border border-[#d6dae0] bg-[#fafafa] px-2 py-1 text-[#111317]"
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-slate-600">
                    Heading°
                    <input
                      aria-label="AMR Goal Heading"
                      type="number"
                      step="15"
                      value={amrGoalYawDeg}
                      onChange={(e) => setAmrGoalYawDeg(Number(e.target.value) || 0)}
                      className="rounded-lg border border-[#d6dae0] bg-[#fafafa] px-2 py-1 text-[#111317]"
                    />
                  </label>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    onPlanAmrGoal2D({
                      x: amrGoalX,
                      y: amrGoalY,
                      theta: (amrGoalYawDeg * Math.PI) / 180,
                    })
                  }
                  className={studioButtonClass("primary", "sm", "w-full font-semibold")}
                >
                  Plan 2D Route
                </button>
              </div>
            ) : (
              <div className={studioCardClass(false, "space-y-3 p-3")}>
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1 font-mono text-[9.5px] font-semibold tracking-wider text-slate-500 uppercase">
                    <Crosshair className="h-3 w-3 text-[#2563eb]" aria-hidden="true" />
                    Manual Jog
                  </span>
                  <div className="inline-flex rounded-lg border border-[#e2e5e9] bg-[#f4f5f6] p-0.5">
                    <button
                      type="button"
                      onClick={() => setTeachMode("cartesian")}
                      className={`rounded-md px-2 py-0.5 text-[10.5px] font-medium transition-colors duration-150 ${
                        teachMode === "cartesian"
                          ? "bg-white font-semibold text-[#111317] shadow-2xs"
                          : "text-slate-600 hover:text-[#111317]"
                      }`}
                    >
                      Cartesian
                    </button>
                    <button
                      type="button"
                      onClick={() => setTeachMode("joints")}
                      className={`rounded-md px-2 py-0.5 text-[10.5px] font-medium transition-colors duration-150 ${
                        teachMode === "joints"
                          ? "bg-white font-semibold text-[#111317] shadow-2xs"
                          : "text-slate-600 hover:text-[#111317]"
                      }`}
                    >
                      Joints
                    </button>
                  </div>
                </div>

                {teachMode === "cartesian" ? (
                  <div className="space-y-2.5">
                    <div className="grid grid-cols-3 gap-1.5">
                      {(
                        [
                          { axis: "x" as const, label: "X", color: "text-rose-600" },
                          { axis: "y" as const, label: "Y", color: "text-emerald-600" },
                          { axis: "z" as const, label: "Z", color: "text-[#2563eb]" },
                        ] as const
                      ).map((ax) => (
                        <div
                          key={ax.axis}
                          className="space-y-1 rounded-lg border border-[#eceef1] bg-[#fafafa] p-1.5"
                        >
                          <div className="flex items-center justify-between font-mono text-[10px]">
                            <span className={`font-bold ${ax.color}`}>{ax.label}</span>
                            <input
                              aria-label={`Target ${ax.label}`}
                              type="number"
                              step={0.02}
                              value={targetPos[ax.axis]}
                              onChange={(e) =>
                                onSolveTargetPos({
                                  ...targetPos,
                                  [ax.axis]: Number(e.target.value) || 0,
                                })
                              }
                              className="w-12 bg-transparent text-right font-semibold text-[#111317] outline-none"
                            />
                          </div>
                          <div className="flex gap-1">
                            <button
                              type="button"
                              aria-label={`Gizmo ${ax.axis} minus`}
                              onClick={() => onNudgeTarget(ax.axis, -0.02)}
                              className="flex-1 rounded border border-[#d6dae0] bg-white py-0.5 font-mono text-[10px] hover:border-[#111317]"
                            >
                              −
                            </button>
                            <button
                              type="button"
                              aria-label={`Gizmo ${ax.axis} plus`}
                              onClick={() => onNudgeTarget(ax.axis, 0.02)}
                              className="flex-1 rounded border border-[#d6dae0] bg-white py-0.5 font-mono text-[10px] hover:border-[#111317]"
                            >
                              +
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="flex items-center justify-between rounded-lg bg-[#fafafa] px-2.5 py-1.5 font-mono text-[10px]">
                      <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-600">
                        <input
                          type="checkbox"
                          checked={orientationLocked}
                          onChange={(e) => onToggleOrientationLock(e.target.checked)}
                          className="h-3.5 w-3.5 rounded border-slate-300 text-[#111317]"
                        />
                        Lock RPY
                      </label>
                      <span
                        className={
                          lastIkMeta.reachable && !lastIkMeta.selfCollision
                            ? "font-semibold text-emerald-700"
                            : "font-semibold text-rose-600"
                        }
                      >
                        {lastIkMeta.reachable && !lastIkMeta.selfCollision
                          ? `IK · ${lastIkMeta.solveTimeMs.toFixed(1)} ms`
                          : "Out of Reach"}
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {chain.joints.map((spec) => {
                      const val = activeJoints[spec.name] ?? 0;
                      return (
                        <div key={spec.name} className="space-y-0.5">
                          <div className="flex items-center justify-between font-mono text-[10px]">
                            <label htmlFor={`jog-${spec.name}`} className="font-medium text-slate-700">
                              {spec.name}
                            </label>
                            <span className="text-slate-500 tabular-nums">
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
                            onChange={(e) => onJogJoint(spec.name, Number(e.target.value))}
                            className="w-full accent-[#2563eb]"
                          />
                        </div>
                      );
                    })}
                  </div>
                )}

                {chain.gripper && (
                  <div className="border-t border-[#eceef1] pt-2">
                    <div className="flex items-center justify-between font-mono text-[10px]">
                      <span className="font-medium text-slate-600">Gripper</span>
                      <span className="font-semibold text-[#111317]">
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

            {/* Compact Waypoint Sequence */}
            <div aria-label="Motion waypoints" className={studioCardClass(false, "space-y-2 p-3")}>
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[9.5px] font-semibold tracking-wider text-slate-500 uppercase">
                  Waypoints ({steps.length})
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={onRecordStep}
                    className={studioButtonClass("secondary", "xs")}
                  >
                    <Plus className="h-3 w-3" aria-hidden="true" />
                    Record Waypoint
                  </button>
                  {steps.length > 1 && (
                    <button
                      type="button"
                      aria-label="Reset waypoints"
                      onClick={onResetProgram}
                      className={studioButtonClass("ghost", "xs", "p-1")}
                    >
                      <RotateCcw className="h-3 w-3" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>
              <ul className="max-h-36 space-y-1 overflow-y-auto">
                {steps.map((step, idx) => {
                  const selected = step.id === selectedStepId;
                  return (
                    <li
                      key={step.id}
                      className={`flex items-center justify-between gap-1.5 rounded-lg border px-2 py-1 text-[11px] ${
                        selected
                          ? "border-[#2563eb] bg-blue-50/50 font-semibold text-[#111317]"
                          : "border-[#eceef1] bg-[#fafafa] text-slate-600"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => onSelectStep(step)}
                        className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                      >
                        <span className="font-mono text-[9.5px] text-slate-400">{idx + 1}.</span>
                        <span className="truncate">{step.name}</span>
                      </button>
                      {steps.length > 1 && (
                        <button
                          type="button"
                          aria-label={`Delete step ${step.name}`}
                          onClick={() => onDeleteStep(step.id)}
                          className="rounded p-0.5 text-slate-400 hover:text-rose-600"
                        >
                          <Trash2 className="h-3 w-3" aria-hidden="true" />
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
              <button
                type="button"
                onClick={onPlanTrajectory}
                className={studioButtonClass("primary", "xs", "w-full font-semibold")}
              >
                <Play className="h-3 w-3" aria-hidden="true" />
                Plan &amp; Preview 50 Hz
              </button>
            </div>
          </>
        )}

        {/* =================================================================
            TAB 3: SCENE (Live IDE World Objects + Working Environment)
            ================================================================= */}
        {activeTab === "scene" && (
          <>
            {liveWorldObjects.length > 0 && (
              <div className={studioCardClass(false, "space-y-1.5 p-3")}>
                <p className="font-mono text-[9.5px] font-semibold tracking-wider text-slate-500 uppercase">
                  Live SDK World Objects ({liveWorldObjects.length})
                </p>
                <ul className="space-y-1 font-mono text-[10px]">
                  {liveWorldObjects.map((obj) => (
                    <li
                      key={obj.id}
                      className="flex items-center justify-between rounded-lg border border-[#eceef1] bg-[#fafafa] px-2 py-1"
                    >
                      <span className="inline-flex items-center gap-1.5 font-semibold text-[#111317]">
                        <span
                          className="h-2.5 w-2.5 rounded-xs"
                          style={{ backgroundColor: obj.color }}
                          aria-hidden="true"
                        />
                        {obj.id}
                      </span>
                      <span className="text-slate-500">{obj.parent}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {onOpenBuilderEnvironment && (
              <button
                type="button"
                onClick={onOpenBuilderEnvironment}
                className={studioButtonClass("secondary", "xs", "w-full justify-between")}
              >
                <span>Open Full Working Environment in Configure</span>
                <ArrowUpRight className="h-3 w-3 text-slate-400" aria-hidden="true" />
              </button>
            )}

            <WorkingEnvironmentPanel
              compact
              scene={scene}
              reachM={maxReachM}
              activeRobotName={activeRobotLabel}
              onChangeScene={onChangeScene}
            />

            <a
              href={STUDIO_DOCS_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center justify-center gap-1 font-mono text-[10px] text-slate-500 hover:text-[#111317]"
            >
              Scene YAML docs · hiyelx.com/documents ↗
            </a>
          </>
        )}
      </div>
    </aside>
  );
}
