import { useState } from "react";
import {
  ArrowRight,
  Bookmark,
  Check,
  Compass,
  Copy,
  Crosshair,
  Crown,
  Home,
  Navigation,
  Pencil,
  Play,
  Plus,
  Radio,
  RefreshCw,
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
  type CortexMissingEntitySuggestion,
  type CortexPlanResult,
  type JointPositions,
  type KinematicChainSpec,
  type MotionTaskStep,
  type Pose2D,
  type RobotArchetype,
} from "@hiyelx/kinematics-engine";
import { studioButtonClass, studioCardClass, StudioTabBar } from "@hiyelx/ui";
import type { WorkspacePlanTier } from "@hiyelx/workspace-engine";
import { resolveHiyelxSimEngine } from "../configuration/simulationEngines.ts";
import type { HostConnectionHealth } from "../shell/hostHealth.ts";
import type { SharedSimulationScene } from "../simulation/sceneTypes.ts";
import {
  IdeCommandStreamPanel,
  type OperateLiveCommandEvent,
} from "./IdeCommandStreamPanel.tsx";
import { PraxisPlannerPanel } from "./PraxisPlannerPanel.tsx";
import {
  getCustomPoseLimit,
  getPosePlanDisplayName,
  type SavedPoseRecord,
} from "./savedPoses.ts";

export type OperateDrawerTab = "live" | "control" | "praxis";
export type { OperateLiveCommandEvent };

interface OperateRightDrawerProps {
  readonly activeTab: OperateDrawerTab;
  readonly onChangeTab: (tab: OperateDrawerTab) => void;
  readonly machineName: string;
  readonly archetype: RobotArchetype;
  readonly chain: KinematicChainSpec;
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
  readonly liveTcpPose: { readonly x: number; readonly y: number; readonly z: number };
  readonly liveClearanceMm: number;
  readonly targetPos: { readonly x: number; readonly y: number; readonly z: number };
  readonly orientationLocked: boolean;
  readonly lastIkMeta: {
    readonly reachable: boolean;
    readonly selfCollision: boolean;
    readonly solveTimeMs: number;
  };
  readonly steps: readonly MotionTaskStep[];
  readonly selectedStepId: string;
  readonly workspacePlanTier: WorkspacePlanTier;
  readonly savedPoses: readonly SavedPoseRecord[];
  readonly activePoseSlot: number | null;
  readonly activeRoutineId: string | null;
  readonly scene: SharedSimulationScene;
  readonly praxisPrompt: string;
  readonly praxisResult: CortexPlanResult | null;
  readonly onChangePraxisPrompt: (next: string) => void;
  readonly onCompilePraxis: (promptOverride?: string) => void;
  readonly onAddMissingPraxisEntity?: (entity: CortexMissingEntitySuggestion) => void;
  readonly onOpenConnect?: () => void;
  readonly onOpenObserve?: () => void;
  readonly onOpenBuilderEnvironment?: () => void;
  readonly onOpenWorkspaceSettings?: () => void;
  readonly onSendHome: () => void;
  readonly onResetScene: () => void;
  readonly onClearLiveEvents: () => void;
  readonly onGoToSavedPose: (pose: SavedPoseRecord) => void;
  readonly onCreateSavedPose: (input: {
    readonly name: string;
    readonly jointsDeg: Readonly<Record<string, number>>;
    readonly basePose2D?: Pose2D;
  }) => { readonly ok: boolean; readonly error?: string; readonly pose?: SavedPoseRecord };
  readonly onUpdateSavedPose: (
    slot: number,
    input: {
      readonly name: string;
      readonly jointsDeg: Readonly<Record<string, number>>;
      readonly basePose2D?: Pose2D;
    },
  ) => void;
  readonly onDeleteSavedPose: (slot: number) => void;
  readonly onSafeStop: () => void;
  readonly onClearSafeStop?: () => void;
  readonly onJogJoint: (name: string, valueRad: number) => void;
  readonly onChangeGripperAperture: (apertureM: number) => void;
  readonly onSolveTargetPos: (next: { x: number; y: number; z: number }) => void;
  readonly onNudgeTarget: (axis: "x" | "y" | "z", delta: number) => void;
  readonly onToggleOrientationLock: (locked: boolean) => void;
  readonly onPlanAmrGoal2D: (goal: Pose2D) => void;
  readonly onRunSmartRoutine: (routineId: string) => void;
  readonly onSelectStep: (step: MotionTaskStep) => void;
  readonly onRecordStep: () => void;
  readonly onDeleteStep: (stepId: string) => void;
  readonly onResetProgram: () => void;
  readonly onPlanTrajectory: () => void;
}

/**
 * Clean 3-tab right drawer for Operate:
 * 1. `Live`    — Real-time joint/gripper/TCP telemetry & structured IDE Command Stream.
 * 2. `Control` — Manual Cartesian/Joints/2D jog with direct inline Pose Save, Saved Poses & Waypoints.
 * 3. `Praxis`  — HIYELX SI spatial intent planner & HiyelxProgram Python generator.
 */
export function OperateRightDrawer({
  activeTab,
  onChangeTab,
  machineName,
  archetype,
  chain,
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
  liveTcpPose,
  liveClearanceMm,
  targetPos,
  orientationLocked,
  lastIkMeta,
  steps,
  selectedStepId,
  workspacePlanTier,
  savedPoses,
  activePoseSlot,
  activeRoutineId,
  scene,
  praxisPrompt,
  praxisResult,
  onChangePraxisPrompt,
  onCompilePraxis,
  onAddMissingPraxisEntity,
  onOpenConnect,
  onOpenObserve,
  onOpenBuilderEnvironment,
  onOpenWorkspaceSettings,
  onSendHome,
  onResetScene,
  onClearLiveEvents,
  onGoToSavedPose,
  onCreateSavedPose,
  onUpdateSavedPose,
  onDeleteSavedPose,
  onSafeStop,
  onClearSafeStop,
  onJogJoint,
  onChangeGripperAperture,
  onSolveTargetPos,
  onNudgeTarget,
  onToggleOrientationLock,
  onPlanAmrGoal2D,
  onRunSmartRoutine,
  onSelectStep,
  onRecordStep,
  onDeleteStep,
  onResetProgram,
  onPlanTrajectory,
}: OperateRightDrawerProps) {
  const [teachMode, setTeachMode] = useState<"cartesian" | "joints">("cartesian");
  const [nudgeStepM, setNudgeStepM] = useState<number>(0.02);
  const [routinesOpen, setRoutinesOpen] = useState(false);
  const [copiedTelemetryKind, setCopiedTelemetryKind] = useState<"pose" | "joints" | null>(null);
  const [copiedPoseSlot, setCopiedPoseSlot] = useState<number | null>(null);
  const [newPoseName, setNewPoseName] = useState("");
  const [renamingSlot, setRenamingSlot] = useState<number | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [poseFeedback, setPoseFeedback] = useState<string | null>(null);
  const [showUpgradeNotice, setShowUpgradeNotice] = useState(false);
  const [amrGoalX, setAmrGoalX] = useState(0.75);
  const [amrGoalY, setAmrGoalY] = useState(0.35);
  const [amrGoalYawDeg, setAmrGoalYawDeg] = useState(0);

  const radToDeg = 180 / Math.PI;
  const degToRad = Math.PI / 180;
  const simEngine = resolveHiyelxSimEngine(workspacePhysicsEngine);
  const routines = getRecommendedRoutinesForArchetype(archetype);
  const includeBasePose = archetype === "amr_diff" || archetype === "mobile_manipulator";
  const customPoseLimit = getCustomPoseLimit(workspacePlanTier);
  const planDisplayName = getPosePlanDisplayName(workspacePlanTier);
  const builtinZeroPose = savedPoses.find((p) => p.builtin || p.slot === 1) ?? savedPoses[0];
  const customPoses = savedPoses.filter((p) => !p.builtin && p.slot >= 2);
  const atQuotaLimit = customPoseLimit !== null && customPoses.length >= customPoseLimit;

  function flashPoseFeedback(msg: string) {
    setPoseFeedback(msg);
    setTimeout(() => {
      setPoseFeedback((curr) => (curr === msg ? null : curr));
    }, 2400);
  }

  function snapshotCurrentJogJointsDeg(): Record<string, number> {
    const out: Record<string, number> = {};
    for (const j of chain.joints) {
      out[j.name] = Number(((activeJoints[j.name] ?? 0) * radToDeg).toFixed(1));
    }
    return out;
  }

  function resolveCurrentJogBasePose(): Pose2D {
    if (archetype === "amr_diff") {
      return {
        x: amrGoalX,
        y: amrGoalY,
        theta: amrGoalYawDeg * degToRad,
      };
    }
    return { ...activeBasePose2D };
  }

  function handleSaveCurrentJogAsPose() {
    if (atQuotaLimit) {
      setShowUpgradeNotice(true);
      return;
    }
    const cleanName = newPoseName.trim() || `Pose ${customPoses.length + 1}`;
    const res = onCreateSavedPose({
      name: cleanName,
      jointsDeg: snapshotCurrentJogJointsDeg(),
      ...(includeBasePose ? { basePose2D: resolveCurrentJogBasePose() } : {}),
    });
    if (!res.ok) {
      setShowUpgradeNotice(true);
      return;
    }
    setNewPoseName("");
    setShowUpgradeNotice(false);
    flashPoseFeedback(`Saved "${res.pose?.name ?? cleanName}"`);
  }

  function handleOverwritePoseFromJog(pose: SavedPoseRecord) {
    onUpdateSavedPose(pose.slot, {
      name: pose.name,
      jointsDeg: snapshotCurrentJogJointsDeg(),
      ...(includeBasePose ? { basePose2D: resolveCurrentJogBasePose() } : {}),
    });
    flashPoseFeedback(`Updated "${pose.name}" from jog`);
  }

  function handleCommitRename(pose: SavedPoseRecord) {
    const cleanName = renameDraft.trim() || pose.name;
    onUpdateSavedPose(pose.slot, {
      name: cleanName,
      jointsDeg: pose.jointsDeg,
      ...(pose.basePose2D ? { basePose2D: pose.basePose2D } : {}),
    });
    setRenamingSlot(null);
    flashPoseFeedback(`Renamed → "${cleanName}"`);
  }

  const gripperPct =
    chain.gripper && maxGripM > 0
      ? Math.max(0, Math.min(100, (activeApertureM / maxGripM) * 100))
      : 0;
  const gripperStateLabel =
    gripperPct <= 8 ? "CLOSED" : gripperPct >= 88 ? "OPEN" : "PARTIAL";

  const currentJogSummary =
    archetype === "amr_diff"
      ? `(${amrGoalX.toFixed(2)}, ${amrGoalY.toFixed(2)}) m · ${Math.round(amrGoalYawDeg)}°`
      : teachMode === "cartesian"
        ? `TCP (${liveTcpPose.x.toFixed(2)}, ${liveTcpPose.y.toFixed(2)}, ${liveTcpPose.z.toFixed(2)}) m`
        : chain.joints
            .slice(0, 4)
            .map((j) => `${Math.round((activeJoints[j.name] ?? 0) * radToDeg)}°`)
            .join(" · ") + (chain.joints.length > 4 ? " · …" : "");

  return (
    <aside
      aria-label="Operate Inspector"
      className="flex min-h-0 w-[376px] shrink-0 flex-col overflow-hidden border-l border-[#e2e5e9] bg-white text-xs text-[#111317]"
    >
      {/* Clean 3-Tab Switcher: Live | Control | Praxis (HIYELX SI) */}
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
              id: "praxis",
              label: "Praxis",
              icon: <Compass className="h-3.5 w-3.5 text-[#2563eb]" aria-hidden="true" />,
            },
          ]}
        />
      </div>

      {/* Block-flow scroll container so cards NEVER flex-shrink or clip joints/gripper! */}
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3">
        <div className="space-y-3">
          {/* =================================================================
              TAB 1: LIVE (Real-Time Telemetry + Structured IDE Command Stream)
              ================================================================= */}
          {activeTab === "live" && (
            <>
              {/* Compact Host Bridge & Status Card */}
              {isOnline && connectedOrigin ? (
                <div className="space-y-2 rounded-xl border border-emerald-200/90 bg-emerald-50/60 p-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-emerald-950">
                      <Wifi className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                      IDE Live Bridge Active
                    </span>
                    <span className="rounded-md border border-emerald-200 bg-white px-1.5 py-0.5 font-mono text-[9px] font-semibold text-emerald-700 tabular-nums">
                      {hostHealth?.latencyMs != null ? `${hostHealth.latencyMs} ms` : "ONLINE"}
                    </span>
                  </div>
                  <p className="truncate font-mono text-[9.5px] text-emerald-800/90">
                    {connectedOrigin} · {simEngine.brandName}
                    {liveExternalState?.environment_obstacle_count
                      ? ` · ${liveExternalState.environment_obstacle_count} obs synced`
                      : ""}
                  </p>
                  {liveExternalState?.last_source === "python_sdk" &&
                  liveExternalState.last_command ? (
                    <div
                      aria-label="Active Python step indicator"
                      className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-white px-2 py-1 font-mono text-[9.5px]"
                    >
                      <span className="truncate font-semibold text-emerald-800">
                        ▶ {liveExternalState.last_command}
                      </span>
                      <span className="shrink-0 text-[9px] text-emerald-600 tabular-nums">
                        rev {liveExternalState.revision}
                      </span>
                    </div>
                  ) : (
                    <p className="text-[10.5px] leading-snug text-emerald-900/80">
                      Python scripts running in your IDE stream live to this 3D stage.
                    </p>
                  )}
                </div>
              ) : (
                <div className={studioCardClass(false, "space-y-2 bg-[#fafafa] p-3")}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-[#111317]">
                      <WifiOff className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                      StudioHost Offline
                    </span>
                    <span className="rounded-md border border-[#e2e5e9] bg-white px-1.5 py-0.5 font-mono text-[9px] text-slate-500">
                      {simEngine.brandName}
                    </span>
                  </div>
                  <p className="text-[10.5px] leading-relaxed text-slate-600">
                    Attach local StudioHost to stream Python scripts live, or jog offline in{" "}
                    <strong className="font-semibold text-[#111317]">Control</strong>.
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

              {/* Safe Stop Alert */}
              {safeStopped && (
                <div
                  role="alert"
                  className="flex items-center justify-between gap-2 rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-[11px] font-semibold text-rose-800"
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

              {/* Compact Quick Action Strip */}
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  aria-label="Move robot to Zero"
                  title="Return robot to 0° Zero reference (Shortcut: 0)"
                  onClick={() => {
                    if (builtinZeroPose) onGoToSavedPose(builtinZeroPose);
                    else onSendHome();
                  }}
                  className={studioButtonClass("secondary", "xs", "flex-1")}
                >
                  <Home className="h-3 w-3" aria-hidden="true" />
                  Zero
                </button>
                <button
                  type="button"
                  aria-label="Reset scene and return to Zero"
                  title="Clear SDK world objects, motion trail, and return to Zero"
                  onClick={onResetScene}
                  className={studioButtonClass("secondary", "xs", "flex-1")}
                >
                  <RotateCcw className="h-3 w-3" aria-hidden="true" />
                  Reset Scene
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

              {/* Live Telemetry Card — ALL joints + Gripper + TCP/Base clearly visible */}
              <div aria-label="Live robot telemetry" className={studioCardClass(false, "overflow-hidden")}>
                <div className="flex items-center justify-between gap-1.5 border-b border-[#eceef1] bg-[#fafafa] px-3 py-2">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span className="font-mono text-[9.5px] font-semibold tracking-wider text-slate-600 uppercase">
                      Live Telemetry
                    </span>
                    <span className="rounded bg-slate-200/70 px-1.5 py-0.5 font-mono text-[8.5px] font-medium text-slate-600">
                      {liveExternalState ? `rev ${liveExternalState.revision}` : activeTargetFrameId}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      aria-label={archetype === "amr_diff" ? "Copy Pose2D snippet" : "Copy Pose3D snippet"}
                      onClick={() => {
                        const snippet =
                          archetype === "amr_diff"
                            ? `Pose2D(x=${activeBasePose2D.x.toFixed(3)}, y=${activeBasePose2D.y.toFixed(3)}, heading_deg=${(activeBasePose2D.theta * radToDeg).toFixed(1)})`
                            : `Pose3D(x=${liveTcpPose.x.toFixed(3)}, y=${liveTcpPose.y.toFixed(3)}, z=${liveTcpPose.z.toFixed(3)})`;
                        void navigator.clipboard?.writeText(snippet);
                        setCopiedTelemetryKind("pose");
                        setTimeout(() => setCopiedTelemetryKind((k) => (k === "pose" ? null : k)), 1400);
                      }}
                      className="inline-flex items-center gap-1 rounded border border-[#e2e5e9] bg-white px-1.5 py-0.5 font-mono text-[9px] font-semibold text-slate-700 transition hover:border-[#2563eb] hover:text-[#2563eb]"
                    >
                      {copiedTelemetryKind === "pose" ? (
                        <Check className="h-2.5 w-2.5 text-emerald-600" aria-hidden="true" />
                      ) : (
                        <Copy className="h-2.5 w-2.5" aria-hidden="true" />
                      )}
                      {copiedTelemetryKind === "pose"
                        ? "Copied"
                        : archetype === "amr_diff"
                          ? "Pose2D"
                          : "Pose3D"}
                    </button>
                    {archetype !== "amr_diff" && chain.joints.length > 0 && (
                      <button
                        type="button"
                        aria-label="Copy JointPose snippet"
                        onClick={() => {
                          const degs = chain.joints
                            .map((j) => ((activeJoints[j.name] ?? 0) * radToDeg).toFixed(1))
                            .join(", ");
                          void navigator.clipboard?.writeText(`JointPose.degrees(${degs})`);
                          setCopiedTelemetryKind("joints");
                          setTimeout(
                            () => setCopiedTelemetryKind((k) => (k === "joints" ? null : k)),
                            1400,
                          );
                        }}
                        className="inline-flex items-center gap-1 rounded border border-[#e2e5e9] bg-white px-1.5 py-0.5 font-mono text-[9px] font-semibold text-slate-700 transition hover:border-[#2563eb] hover:text-[#2563eb]"
                      >
                        {copiedTelemetryKind === "joints" ? (
                          <Check className="h-2.5 w-2.5 text-emerald-600" aria-hidden="true" />
                        ) : (
                          <Copy className="h-2.5 w-2.5" aria-hidden="true" />
                        )}
                        {copiedTelemetryKind === "joints" ? "Copied" : "JointPose"}
                      </button>
                    )}
                  </div>
                </div>

                {/* TCP / Base Kinematic Summary Strip */}
                {archetype === "amr_diff" ? (
                  <div className="grid grid-cols-3 gap-1.5 p-2.5 text-center font-mono text-[10.5px]">
                    <div className="rounded-lg border border-[#eceef1] bg-[#fafafa] py-1.5">
                      <span className="block text-[8.5px] text-slate-400">X (m)</span>
                      <span className="font-semibold tabular-nums">{activeBasePose2D.x.toFixed(3)}</span>
                    </div>
                    <div className="rounded-lg border border-[#eceef1] bg-[#fafafa] py-1.5">
                      <span className="block text-[8.5px] text-slate-400">Y (m)</span>
                      <span className="font-semibold tabular-nums">{activeBasePose2D.y.toFixed(3)}</span>
                    </div>
                    <div className="rounded-lg border border-[#eceef1] bg-[#fafafa] py-1.5">
                      <span className="block text-[8.5px] text-slate-400">Yaw</span>
                      <span className="font-semibold tabular-nums">
                        {(activeBasePose2D.theta * radToDeg).toFixed(1)}°
                      </span>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="grid grid-cols-4 gap-1 border-b border-[#eceef1] bg-[#fafafa]/60 px-2.5 py-2 text-center font-mono">
                      <div>
                        <span className="block text-[8px] font-bold text-rose-500">X (m)</span>
                        <span className="text-[10.5px] font-semibold text-[#111317] tabular-nums">
                          {liveTcpPose.x.toFixed(3)}
                        </span>
                      </div>
                      <div>
                        <span className="block text-[8px] font-bold text-emerald-600">Y (m)</span>
                        <span className="text-[10.5px] font-semibold text-[#111317] tabular-nums">
                          {liveTcpPose.y.toFixed(3)}
                        </span>
                      </div>
                      <div>
                        <span className="block text-[8px] font-bold text-[#2563eb]">Z (m)</span>
                        <span className="text-[10.5px] font-semibold text-[#111317] tabular-nums">
                          {liveTcpPose.z.toFixed(3)}
                        </span>
                      </div>
                      <div>
                        <span className="block text-[8px] font-semibold text-slate-400">CLEAR</span>
                        <span
                          className={`text-[10.5px] font-semibold tabular-nums ${
                            liveClearanceMm < 20
                              ? "text-rose-600"
                              : liveClearanceMm < 50
                                ? "text-amber-700"
                                : "text-emerald-700"
                          }`}
                        >
                          {Math.round(liveClearanceMm)} mm
                        </span>
                      </div>
                    </div>

                    {/* All Joints — Compact High-Density Engineering Rows */}
                    <div className="divide-y divide-[#eceef1] font-mono text-[10px]">
                      {chain.joints.map((j) => {
                        const rad = activeJoints[j.name] ?? 0;
                        const deg = rad * radToDeg;
                        const loDeg = Math.round(j.limit.lowerRad * radToDeg);
                        const hiDeg = Math.round(j.limit.upperRad * radToDeg);
                        const span = Math.max(0.01, j.limit.upperRad - j.limit.lowerRad);
                        const pct = Math.max(0, Math.min(100, ((rad - j.limit.lowerRad) / span) * 100));
                        const edgeRatio = Math.max(
                          Math.abs(rad / Math.max(0.01, Math.abs(j.limit.upperRad))),
                          Math.abs(rad / Math.max(0.01, Math.abs(j.limit.lowerRad))),
                        );
                        const barColor =
                          edgeRatio >= 0.95
                            ? "bg-rose-500"
                            : edgeRatio >= 0.85
                              ? "bg-amber-500"
                              : "bg-[#2563eb]";
                        const valColor =
                          edgeRatio >= 0.95
                            ? "text-rose-600"
                            : edgeRatio >= 0.85
                              ? "text-amber-700"
                              : "text-[#111317]";
                        return (
                          <div key={j.name} className="space-y-1 px-3 py-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate font-medium text-slate-700">{j.name}</span>
                              <div className="flex shrink-0 items-center gap-2">
                                <span className="text-[8.5px] text-slate-400 tabular-nums">
                                  {loDeg}°..{hiDeg}°
                                </span>
                                <span className={`w-12 text-right font-semibold tabular-nums ${valColor}`}>
                                  {deg.toFixed(1)}°
                                </span>
                              </div>
                            </div>
                            <div
                              aria-label={`${j.name} limit bar`}
                              className="h-1 w-full overflow-hidden rounded-full bg-slate-100"
                            >
                              <div
                                className={`h-full rounded-full transition-all duration-75 ${barColor}`}
                                style={{ width: `${pct.toFixed(1)}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}

                      {/* End-Effector Gripper Row — Always Visible with Status Badge & Bar */}
                      {chain.gripper && (
                        <div
                          aria-label="Live gripper telemetry"
                          className="space-y-1 bg-emerald-50/35 px-3 py-2"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5">
                              <span className="font-semibold text-slate-800">gripper</span>
                              <span
                                className={`rounded px-1.5 py-0.2 text-[8px] font-bold ${
                                  gripperStateLabel === "CLOSED"
                                    ? "bg-amber-100 text-amber-800"
                                    : gripperStateLabel === "OPEN"
                                      ? "bg-emerald-100 text-emerald-800"
                                      : "bg-sky-100 text-sky-800"
                                }`}
                              >
                                {gripperStateLabel}
                              </span>
                            </div>
                            <span className="font-semibold text-emerald-700 tabular-nums">
                              {(activeApertureM * 1000).toFixed(0)} / {(maxGripM * 1000).toFixed(0)} mm
                            </span>
                          </div>
                          <div className="h-1 w-full overflow-hidden rounded-full bg-emerald-100">
                            <div
                              className="h-full rounded-full bg-emerald-500 transition-all duration-75"
                              style={{ width: `${gripperPct.toFixed(1)}%` }}
                            />
                          </div>
                        </div>
                      )}

                      {/* Mobile Manipulator Base Telemetry Row */}
                      {archetype === "mobile_manipulator" && (
                        <div className="flex items-center justify-between bg-slate-50/70 px-3 py-1.5 text-[9.5px]">
                          <span className="font-medium text-slate-600">mobile_base</span>
                          <span className="font-semibold text-[#111317] tabular-nums">
                            ({activeBasePose2D.x.toFixed(2)}, {activeBasePose2D.y.toFixed(2)}) m ·{" "}
                            {Math.round(activeBasePose2D.theta * radToDeg)}°
                          </span>
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>

              {/* Structured Engineering IDE Command Stream */}
              <IdeCommandStreamPanel
                events={liveEvents}
                {...(liveExternalState?.recorded_run_count !== undefined
                  ? { recordedRunCount: liveExternalState.recorded_run_count }
                  : {})}
                onClear={onClearLiveEvents}
                {...(onOpenObserve ? { onOpenObserve } : {})}
              />
            </>
          )}

          {/* =================================================================
              TAB 2: CONTROL (Manual Jog + Inline Pose Save + Saved Poses + Waypoints)
              ================================================================= */}
          {activeTab === "control" && (
            <>
              {/* 1. Primary Manual Jog Card (with integrated Save Current Pose bar!) */}
              {archetype === "amr_diff" ? (
                <div
                  aria-label="AMR 2D Navigation Goal Controls"
                  className={studioCardClass(false, "space-y-3 p-3")}
                >
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 font-mono text-[9.5px] font-semibold tracking-wider text-slate-600 uppercase">
                      <Navigation className="h-3.5 w-3.5 text-[#2563eb]" aria-hidden="true" />
                      2D Rover Goal
                    </span>
                    <span className="font-mono text-[9.5px] text-slate-500 tabular-nums">
                      ({activeBasePose2D.x.toFixed(2)}, {activeBasePose2D.y.toFixed(2)}) m
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-1.5 font-mono text-[10px]">
                    <label className="flex flex-col gap-1 rounded-lg border border-[#eceef1] bg-[#fafafa] px-2 py-1.5 text-slate-500">
                      <span className="text-[8.5px] font-bold text-rose-500">X (m)</span>
                      <input
                        aria-label="AMR Goal X"
                        type="number"
                        step="0.1"
                        value={amrGoalX}
                        onChange={(e) => setAmrGoalX(Number(e.target.value) || 0)}
                        className="w-full bg-transparent text-[11px] font-semibold text-[#111317] outline-none"
                      />
                    </label>
                    <label className="flex flex-col gap-1 rounded-lg border border-[#eceef1] bg-[#fafafa] px-2 py-1.5 text-slate-500">
                      <span className="text-[8.5px] font-bold text-emerald-600">Y (m)</span>
                      <input
                        aria-label="AMR Goal Y"
                        type="number"
                        step="0.1"
                        value={amrGoalY}
                        onChange={(e) => setAmrGoalY(Number(e.target.value) || 0)}
                        className="w-full bg-transparent text-[11px] font-semibold text-[#111317] outline-none"
                      />
                    </label>
                    <label className="flex flex-col gap-1 rounded-lg border border-[#eceef1] bg-[#fafafa] px-2 py-1.5 text-slate-500">
                      <span className="text-[8.5px] font-bold text-[#2563eb]">Heading°</span>
                      <input
                        aria-label="AMR Goal Heading"
                        type="number"
                        step="15"
                        value={amrGoalYawDeg}
                        onChange={(e) => setAmrGoalYawDeg(Number(e.target.value) || 0)}
                        className="w-full bg-transparent text-[11px] font-semibold text-[#111317] outline-none"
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
                    className={studioButtonClass("primary", "sm", "w-full font-semibold")}
                  >
                    Plan 2D Route
                  </button>

                  {/* Integrated Save Current 2D Goal as Pose */}
                  <div className="space-y-1.5 border-t border-[#eceef1] pt-2.5">
                    <div className="flex items-center justify-between font-mono text-[9px] text-slate-500">
                      <span className="font-semibold uppercase">Save Current Goal as Pose</span>
                      <span className="tabular-nums">{currentJogSummary}</span>
                    </div>
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        handleSaveCurrentJogAsPose();
                      }}
                      className="flex items-center gap-1.5"
                    >
                      <input
                        type="text"
                        aria-label="Pose name from manual jog"
                        placeholder={`e.g. Station ${customPoses.length + 1}`}
                        maxLength={40}
                        value={newPoseName}
                        onChange={(e) => setNewPoseName(e.target.value)}
                        className="min-w-0 flex-1 rounded-lg border border-[#d6dae0] bg-[#fafafa] px-2.5 py-1 text-[11px] text-[#111317] outline-none focus:border-[#2563eb] focus:bg-white"
                      />
                      <button
                        type="submit"
                        aria-label="Save current jog as pose"
                        className={studioButtonClass(
                          atQuotaLimit ? "secondary" : "primary",
                          "xs",
                          "shrink-0 font-semibold",
                        )}
                      >
                        <Save className="h-3 w-3" aria-hidden="true" />
                        Save Pose
                      </button>
                    </form>
                  </div>
                </div>
              ) : (
                <div className={studioCardClass(false, "space-y-3 p-3")}>
                  {/* Jog Header + Cartesian / Joints Segmented Switch */}
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-mono text-[9.5px] font-semibold tracking-wider text-slate-600 uppercase">
                      <Crosshair className="h-3.5 w-3.5 text-[#2563eb]" aria-hidden="true" />
                      Manual Jog
                    </span>
                    <div className="inline-flex rounded-lg border border-[#e2e5e9] bg-[#f4f5f6] p-0.5">
                      <button
                        type="button"
                        onClick={() => setTeachMode("cartesian")}
                        className={`rounded-md px-2.5 py-0.5 text-[10.5px] font-medium transition-colors duration-150 ${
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
                        className={`rounded-md px-2.5 py-0.5 text-[10.5px] font-medium transition-colors duration-150 ${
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
                      {/* Step Size Selector */}
                      <div className="flex items-center justify-between font-mono text-[9.5px] text-slate-500">
                        <span>Nudge step</span>
                        <div className="inline-flex items-center gap-1">
                          {[0.01, 0.02, 0.05].map((stepVal) => (
                            <button
                              key={stepVal}
                              type="button"
                              aria-pressed={nudgeStepM === stepVal}
                              onClick={() => setNudgeStepM(stepVal)}
                              className={`rounded px-1.5 py-0.5 text-[9px] font-semibold transition ${
                                nudgeStepM === stepVal
                                  ? "bg-[#111317] text-white"
                                  : "bg-[#f4f5f6] text-slate-600 hover:bg-slate-200"
                              }`}
                            >
                              {Math.round(stepVal * 1000)} mm
                            </button>
                          ))}
                        </div>
                      </div>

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
                            className="space-y-1.5 rounded-lg border border-[#eceef1] bg-[#fafafa] p-2"
                          >
                            <div className="flex items-center justify-between font-mono text-[10px]">
                              <span className={`font-bold ${ax.color}`}>{ax.label}</span>
                              <input
                                aria-label={`Target ${ax.label}`}
                                type="number"
                                step={nudgeStepM}
                                value={targetPos[ax.axis]}
                                onChange={(e) =>
                                  onSolveTargetPos({
                                    ...targetPos,
                                    [ax.axis]: Number(e.target.value) || 0,
                                  })
                                }
                                className="w-14 bg-transparent text-right font-semibold text-[#111317] tabular-nums outline-none"
                              />
                            </div>
                            <div className="flex gap-1">
                              <button
                                type="button"
                                aria-label={`Gizmo ${ax.axis} minus`}
                                onClick={() => onNudgeTarget(ax.axis, -nudgeStepM)}
                                className="flex-1 rounded border border-[#d6dae0] bg-white py-0.5 font-mono text-[10.5px] font-semibold hover:border-[#111317]"
                              >
                                −
                              </button>
                              <button
                                type="button"
                                aria-label={`Gizmo ${ax.axis} plus`}
                                onClick={() => onNudgeTarget(ax.axis, nudgeStepM)}
                                className="flex-1 rounded border border-[#d6dae0] bg-white py-0.5 font-mono text-[10.5px] font-semibold hover:border-[#111317]"
                              >
                                +
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>

                      <div className="flex items-center justify-between rounded-lg border border-[#eceef1] bg-[#fafafa] px-2.5 py-1.5 font-mono text-[10px]">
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
                        const deg = Number((val * radToDeg).toFixed(1));
                        return (
                          <div key={spec.name} className="space-y-1">
                            <div className="flex items-center justify-between gap-2 font-mono text-[10px]">
                              <label htmlFor={`jog-${spec.name}`} className="font-medium text-slate-700">
                                {spec.name}
                              </label>
                              <div className="flex items-center gap-1">
                                <input
                                  aria-label={`${spec.name} degrees`}
                                  type="number"
                                  step={1}
                                  min={Math.round(spec.limit.lowerRad * radToDeg)}
                                  max={Math.round(spec.limit.upperRad * radToDeg)}
                                  value={deg}
                                  onChange={(e) => {
                                    const nextDeg = Number(e.target.value);
                                    if (!Number.isFinite(nextDeg)) return;
                                    const clamped = Math.max(
                                      spec.limit.lowerRad,
                                      Math.min(spec.limit.upperRad, nextDeg * degToRad),
                                    );
                                    onJogJoint(spec.name, clamped);
                                  }}
                                  className="w-14 rounded border border-[#e2e5e9] bg-[#fafafa] px-1.5 py-0.5 text-right font-semibold text-[#111317] tabular-nums outline-none focus:border-[#2563eb] focus:bg-white"
                                />
                                <span className="text-[9px] text-slate-400">°</span>
                              </div>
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

                  {/* Gripper Control */}
                  {chain.gripper && (
                    <div className="space-y-1.5 border-t border-[#eceef1] pt-2.5">
                      <div className="flex items-center justify-between font-mono text-[10px]">
                        <span className="font-semibold text-slate-700">
                          Gripper ·{" "}
                          <span className="text-emerald-700 tabular-nums">
                            {(activeApertureM * 1000).toFixed(0)} mm
                          </span>
                        </span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onChangeGripperAperture(maxGripM)}
                            className="rounded border border-[#e2e5e9] bg-[#fafafa] px-1.5 py-0.5 text-[9px] font-semibold text-slate-700 hover:border-emerald-500 hover:text-emerald-700"
                          >
                            Open
                          </button>
                          <button
                            type="button"
                            onClick={() => onChangeGripperAperture(0)}
                            className="rounded border border-[#e2e5e9] bg-[#fafafa] px-1.5 py-0.5 text-[9px] font-semibold text-slate-700 hover:border-amber-500 hover:text-amber-700"
                          >
                            Close
                          </button>
                        </div>
                      </div>
                      <input
                        aria-label="Gripper aperture"
                        type="range"
                        min={0}
                        max={maxGripM}
                        step={0.002}
                        value={activeApertureM}
                        onChange={(e) => onChangeGripperAperture(Number(e.target.value))}
                        className="w-full accent-emerald-600"
                      />
                    </div>
                  )}

                  {/* Direct Inline Save Current Cartesian / Joints Position as Named Pose */}
                  <div
                    aria-label="Save pose from manual jog"
                    className="space-y-1.5 rounded-xl border border-[#2563eb]/25 bg-blue-50/35 p-2.5"
                  >
                    <div className="flex items-center justify-between gap-2 font-mono text-[9px]">
                      <span className="font-semibold tracking-wider text-[#1d4ed8] uppercase">
                        Save Current Jog Position
                      </span>
                      <span className="truncate text-slate-500 tabular-nums">
                        {currentJogSummary}
                      </span>
                    </div>
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        handleSaveCurrentJogAsPose();
                      }}
                      className="flex items-center gap-1.5"
                    >
                      <input
                        type="text"
                        aria-label="Pose name from manual jog"
                        placeholder={`Pose name (e.g. Pick Ready)`}
                        maxLength={40}
                        value={newPoseName}
                        onChange={(e) => setNewPoseName(e.target.value)}
                        className="min-w-0 flex-1 rounded-lg border border-[#d6dae0] bg-white px-2.5 py-1 text-[11px] font-medium text-[#111317] outline-none focus:border-[#2563eb]"
                      />
                      <button
                        type="submit"
                        aria-label="Save current jog as pose"
                        className={studioButtonClass(
                          atQuotaLimit ? "secondary" : "primary",
                          "xs",
                          "shrink-0 font-semibold",
                        )}
                      >
                        <Save className="h-3 w-3" aria-hidden="true" />
                        Save Pose
                      </button>
                    </form>
                  </div>
                </div>
              )}

              {/* 2. Saved Poses Card (ONLY in Control — Built-in Zero + Free 3 / Pro Unlimited) */}
              <div aria-label="Saved robot poses" className={studioCardClass(false, "space-y-2.5 p-3")}>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <Bookmark className="h-3.5 w-3.5 shrink-0 text-[#2563eb]" aria-hidden="true" />
                    <span className="font-mono text-[9.5px] font-semibold tracking-wider text-slate-600 uppercase">
                      Saved Poses
                    </span>
                  </div>
                  <span
                    aria-label="Saved poses plan quota"
                    className={`rounded-full border px-2 py-0.5 font-mono text-[9px] font-semibold ${
                      customPoseLimit === null
                        ? "border-indigo-200 bg-indigo-50 text-indigo-700"
                        : atQuotaLimit
                          ? "border-amber-200 bg-amber-50 text-amber-800"
                          : "border-[#e2e5e9] bg-[#fafafa] text-slate-500"
                    }`}
                  >
                    {customPoseLimit === null
                      ? `${customPoses.length} · ${planDisplayName} Unlimited`
                      : `${customPoses.length}/${customPoseLimit} · ${planDisplayName}`}
                  </span>
                </div>

                {/* Pro Upgrade Prompt when Free user hits 3 custom poses */}
                {showUpgradeNotice && customPoseLimit !== null && (
                  <div
                    role="status"
                    aria-label="Saved poses plan limit notice"
                    className="flex items-start justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/80 px-2.5 py-2 text-[10.5px] text-amber-950"
                  >
                    <div className="flex items-start gap-2">
                      <Crown className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" aria-hidden="true" />
                      <div className="space-y-1">
                        <p className="font-semibold">
                          Free plan limit reached ({customPoseLimit}/{customPoseLimit} custom poses)
                        </p>
                        <p className="leading-snug text-amber-900/80">
                          Overwrite or delete an existing pose, or upgrade to{" "}
                          <strong className="font-semibold">Pro</strong> for unlimited saved poses.
                        </p>
                        {onOpenWorkspaceSettings && (
                          <button
                            type="button"
                            onClick={onOpenWorkspaceSettings}
                            className="font-mono text-[9.5px] font-semibold text-amber-900 underline underline-offset-2 hover:text-[#111317]"
                          >
                            Manage Plan in Workspace Settings →
                          </button>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      aria-label="Dismiss plan notice"
                      onClick={() => setShowUpgradeNotice(false)}
                      className="rounded p-0.5 text-amber-700 hover:bg-amber-100"
                    >
                      <X className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </div>
                )}

                <div className="space-y-1.5">
                  {/* Pinned Built-In Zero */}
                  {builtinZeroPose && (
                    <div
                      className={`group flex items-center justify-between gap-2 rounded-xl border px-2.5 py-2 transition-all ${
                        activePoseSlot === builtinZeroPose.slot
                          ? "border-[#2563eb] bg-blue-50/60 shadow-2xs"
                          : "border-[#e2e5e9] bg-[#fafafa] hover:border-[#cfd5dd] hover:bg-white"
                      }`}
                    >
                      <button
                        type="button"
                        aria-label="Move to saved pose: Zero"
                        onClick={() => onGoToSavedPose(builtinZeroPose)}
                        className="flex min-w-0 flex-1 items-center gap-2 text-left"
                      >
                        <span
                          className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-lg ${
                            activePoseSlot === builtinZeroPose.slot
                              ? "bg-[#2563eb] text-white"
                              : "bg-[#111317] text-white"
                          }`}
                        >
                          <Home className="h-3 w-3" aria-hidden="true" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-[11.5px] font-semibold text-[#111317]">
                              {builtinZeroPose.name}
                            </span>
                            <span className="rounded bg-slate-200/80 px-1.5 py-0.5 font-mono text-[8.5px] font-medium text-slate-600">
                              Default
                            </span>
                          </div>
                          <span className="block truncate font-mono text-[9.5px] text-slate-400">
                            {builtinZeroPose.basePose2D
                              ? "(0.00, 0.00) m · 0°"
                              : chain.joints.map(() => "0°").slice(0, 6).join(" · ")}
                          </span>
                        </div>
                      </button>
                      <button
                        type="button"
                        aria-label="Copy Python call for Zero"
                        title='Copy await cell.go_to_pose("Zero")'
                        onClick={() => {
                          void navigator.clipboard?.writeText('await cell.go_to_pose("Zero")');
                          setCopiedPoseSlot(builtinZeroPose.slot);
                          setTimeout(
                            () => setCopiedPoseSlot((c) => (c === builtinZeroPose.slot ? null : c)),
                            1400,
                          );
                        }}
                        className="rounded-md p-1 text-slate-400 transition-colors hover:bg-white hover:text-[#111317]"
                      >
                        {copiedPoseSlot === builtinZeroPose.slot ? (
                          <Check className="h-3 w-3 text-emerald-600" aria-hidden="true" />
                        ) : (
                          <Copy className="h-3 w-3" aria-hidden="true" />
                        )}
                      </button>
                    </div>
                  )}

                  {customPoses.length === 0 ? (
                    <p className="rounded-xl border border-dashed border-[#d6dae0] bg-[#fafafa]/70 px-3 py-2 text-center text-[10.5px] text-slate-500">
                      No custom poses yet — jog the robot above and click{" "}
                      <strong className="font-semibold text-[#111317]">Save Pose</strong>.
                    </p>
                  ) : (
                    customPoses.map((pose) => {
                      const isActive = activePoseSlot === pose.slot;
                      const isRenaming = renamingSlot === pose.slot;
                      const previewText = pose.basePose2D
                        ? `(${pose.basePose2D.x.toFixed(2)}, ${pose.basePose2D.y.toFixed(2)}) m · ${Math.round(pose.basePose2D.theta * radToDeg)}°`
                        : chain.joints
                            .slice(0, 5)
                            .map((j) => `${Math.round(pose.jointsDeg[j.name] ?? 0)}°`)
                            .join(" · ");

                      if (isRenaming) {
                        return (
                          <form
                            key={pose.slot}
                            onSubmit={(e) => {
                              e.preventDefault();
                              handleCommitRename(pose);
                            }}
                            className="flex items-center gap-1.5 rounded-xl border border-[#2563eb] bg-blue-50/40 px-2 py-1.5"
                          >
                            <input
                              type="text"
                              aria-label="Rename pose input"
                              maxLength={40}
                              value={renameDraft}
                              onChange={(e) => setRenameDraft(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === "Escape") setRenamingSlot(null);
                              }}
                              className="min-w-0 flex-1 rounded-md border border-[#d6dae0] bg-white px-2 py-1 text-[11px] font-semibold text-[#111317] outline-none focus:border-[#2563eb]"
                            />
                            <button
                              type="submit"
                              aria-label="Confirm rename pose"
                              className={studioButtonClass("primary", "xs")}
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              aria-label="Cancel rename pose"
                              onClick={() => setRenamingSlot(null)}
                              className="rounded p-1 text-slate-400 hover:bg-white hover:text-slate-700"
                            >
                              <X className="h-3 w-3" aria-hidden="true" />
                            </button>
                          </form>
                        );
                      }

                      return (
                        <div
                          key={pose.slot}
                          className={`group flex items-center justify-between gap-1.5 rounded-xl border px-2.5 py-2 transition-all ${
                            isActive
                              ? "border-[#2563eb] bg-blue-50/50 shadow-2xs"
                              : "border-[#e2e5e9] bg-white hover:border-[#cfd5dd] hover:shadow-2xs"
                          }`}
                        >
                          <button
                            type="button"
                            aria-label={`Move to saved pose: ${pose.name}`}
                            onClick={() => onGoToSavedPose(pose)}
                            className="flex min-w-0 flex-1 items-center gap-2 text-left"
                          >
                            <span
                              className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-lg font-mono text-[10px] font-bold ${
                                isActive
                                  ? "bg-[#2563eb] text-white"
                                  : "bg-slate-100 text-slate-700 group-hover:bg-slate-200"
                              }`}
                            >
                              {pose.name.slice(0, 1).toUpperCase()}
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5">
                                <span className="truncate text-[11.5px] font-semibold text-[#111317]">
                                  {pose.name}
                                </span>
                                {pose.updatedBy === "python_sdk" && (
                                  <span className="rounded bg-emerald-100 px-1 py-0.2 font-mono text-[8.5px] font-semibold text-emerald-700">
                                    SDK
                                  </span>
                                )}
                              </div>
                              <span className="block truncate font-mono text-[9.5px] text-slate-400">
                                {previewText}
                              </span>
                            </div>
                          </button>

                          <div className="flex shrink-0 items-center gap-0.5">
                            <button
                              type="button"
                              aria-label={`Update pose ${pose.name} with current position`}
                              title="Overwrite with current Manual Jog position"
                              onClick={() => handleOverwritePoseFromJog(pose)}
                              className="rounded-md p-1 text-slate-400 transition-colors hover:bg-blue-50 hover:text-[#2563eb]"
                            >
                              <RefreshCw className="h-3 w-3" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              aria-label={`Rename pose ${pose.name}`}
                              title="Rename pose"
                              onClick={() => {
                                setRenamingSlot(pose.slot);
                                setRenameDraft(pose.name);
                              }}
                              className="rounded-md p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-[#111317]"
                            >
                              <Pencil className="h-3 w-3" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              aria-label={`Copy Python call for ${pose.name}`}
                              title={`Copy await cell.go_to_pose("${pose.name}")`}
                              onClick={() => {
                                void navigator.clipboard?.writeText(
                                  `await cell.go_to_pose("${pose.name}")`,
                                );
                                setCopiedPoseSlot(pose.slot);
                                setTimeout(
                                  () => setCopiedPoseSlot((c) => (c === pose.slot ? null : c)),
                                  1400,
                                );
                              }}
                              className="rounded-md p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-[#111317]"
                            >
                              {copiedPoseSlot === pose.slot ? (
                                <Check className="h-3 w-3 text-emerald-600" aria-hidden="true" />
                              ) : (
                                <Copy className="h-3 w-3" aria-hidden="true" />
                              )}
                            </button>
                            <button
                              type="button"
                              aria-label={`Delete pose ${pose.name}`}
                              title="Delete saved pose"
                              onClick={() => {
                                onDeleteSavedPose(pose.slot);
                                flashPoseFeedback(`Deleted "${pose.name}"`);
                              }}
                              className="rounded-md p-1 text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600"
                            >
                              <Trash2 className="h-3 w-3" aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                {poseFeedback && (
                  <p
                    role="status"
                    aria-label="Saved pose status"
                    className="flex items-center gap-1 font-mono text-[9.5px] font-semibold text-emerald-700"
                  >
                    <Check className="h-3 w-3" aria-hidden="true" />
                    {poseFeedback}
                  </p>
                )}
              </div>

              {/* 3. Smart Routines & 50 Hz Waypoint Sequence */}
              <div aria-label="Motion waypoints" className={studioCardClass(false, "space-y-2.5 p-3")}>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[9.5px] font-semibold tracking-wider text-slate-600 uppercase">
                    Waypoints ({steps.length})
                  </span>
                  <div className="flex items-center gap-1">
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

                <ul className="max-h-32 space-y-1 overflow-y-auto">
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
              TAB 3: PRAXIS (HIYELX SI — Spatial Intent → Motion & Python Code)
              ================================================================= */}
          {activeTab === "praxis" && (
            <PraxisPlannerPanel
              archetype={archetype}
              chain={chain}
              machineName={machineName}
              targetFrameId={activeTargetFrameId}
              scene={scene}
              liveWorldObjects={liveWorldObjects}
              steps={steps}
              prompt={praxisPrompt}
              lastResult={praxisResult}
              onChangePrompt={onChangePraxisPrompt}
              onCompileAndRun={onCompilePraxis}
              {...(onAddMissingPraxisEntity ? { onAddMissingEntity: onAddMissingPraxisEntity } : {})}
              {...(onOpenBuilderEnvironment ? { onOpenBuilderEnvironment } : {})}
            />
          )}
        </div>
      </div>
    </aside>
  );
}
