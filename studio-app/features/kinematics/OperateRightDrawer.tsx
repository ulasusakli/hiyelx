import { useRef, useState } from "react";
import {
  ArrowRight,
  Bookmark,
  Box,
  Check,
  ChevronDown,
  ChevronRight,
  Code2,
  Compass,
  Copy,
  Crosshair,
  Crown,
  Download,
  Eye,
  EyeOff,
  Film,
  FolderOpen,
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
  ShieldCheck,
  Sliders,
  Sparkles,
  Square,
  Trash2,
  Waypoints,
  X,
} from "lucide-react";
import type {
  LiveMachineState,
  LiveWorldObject,
  ProjectRunStatus,
} from "@hiyelx/api-client";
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
import type { ProjectFolderSyncState } from "../shell/projectFolderSync.ts";
import { getSceneZones, type SharedSimulationScene } from "../simulation/sceneTypes.ts";
import {
  IdeCommandStreamPanel,
  type OperateLiveCommandEvent,
} from "./IdeCommandStreamPanel.tsx";
import { PraxisPlannerPanel } from "./PraxisPlannerPanel.tsx";
import {
  getCustomPoseLimit,
  getPosePlanDisplayName,
  type SavedMotionSequenceRecord,
  type SavedPoseRecord,
} from "./savedPoses.ts";

export type OperateDrawerTab = "control" | "live" | "praxis";
export type { OperateLiveCommandEvent };

export interface LastRecordedOperateRun {
  readonly runId: string;
  readonly label: string;
  readonly durationS: number;
  readonly frameCount: number;
}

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
  readonly actionFeedback?: string | null;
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
  readonly savedSequences: readonly SavedMotionSequenceRecord[];
  readonly activeSequenceId: string | null;
  readonly sequenceName: string;
  readonly runName: string;
  readonly lastRecordedRun: LastRecordedOperateRun | null;
  readonly workspacePlanTier: WorkspacePlanTier;
  readonly savedPoses: readonly SavedPoseRecord[];
  readonly activePoseSlot: number | null;
  readonly activeRoutineId: string | null;
  readonly scene: SharedSimulationScene;
  readonly hiddenSceneKeys?: readonly string[];
  readonly onToggleSceneItemVisibility?: (itemKey: string) => void;
  readonly onDeleteSceneItem?: (
    kind: "workpiece" | "obstacle" | "zone" | "conveyor" | "sdk_object",
    id: string,
  ) => void;
  readonly onClearSceneObstacles?: () => void;
  readonly praxisPrompt: string;
  readonly praxisResult: CortexPlanResult | null;
  readonly onChangeSequenceName: (next: string) => void;
  readonly onSaveSequence: (nameOverride?: string) => void;
  readonly onLoadSequence: (seqId: string) => void;
  readonly onNewSequence: () => void;
  readonly onDeleteSequence: (seqId: string) => void;
  readonly onExportSequenceYaml: () => void;
  readonly projectSync?: ProjectFolderSyncState | null;
  readonly projectRunStatus?: ProjectRunStatus | null;
  readonly onSaveSequenceToProjectRoute?: () => void;
  readonly onCreateStarterProjectScene?: () => void;
  readonly onRunProjectRoute?: (routePath: string) => void;
  readonly onRunProjectScene?: (file: string, symbol: string) => void;
  readonly onStopProjectRun?: () => void;
  readonly onAddPoseToSequence: (pose: SavedPoseRecord) => void;
  readonly onToggleStepSpace: (stepId: string) => void;
  readonly onChangeRunName: (next: string) => void;
  readonly onChangePraxisPrompt: (next: string) => void;
  readonly onCompilePraxis: (promptOverride?: string) => void;
  readonly onAddMissingPraxisEntity?: (entity: CortexMissingEntitySuggestion) => void;
  readonly onOpenConnect?: () => void;
  readonly onOpenObserve?: (runId?: string) => void;
  readonly onOpenBuilderEnvironment?: () => void;
  readonly onOpenWorkspaceSettings?: () => void;
  readonly onSendHome: () => void;
  readonly onResetScene: () => void;
  readonly onClearLiveEvents: () => void;
  readonly onGoToSavedPose: (pose: SavedPoseRecord) => void;
  readonly onCreateSavedPose: (input: {
    readonly name: string;
    readonly jointsDeg: Readonly<Record<string, number>>;
    readonly gripperApertureM?: number;
    readonly basePose2D?: Pose2D;
  }) => { readonly ok: boolean; readonly error?: string; readonly pose?: SavedPoseRecord };
  readonly onUpdateSavedPose: (
    slot: number,
    input: {
      readonly name: string;
      readonly jointsDeg: Readonly<Record<string, number>>;
      readonly gripperApertureM?: number;
      readonly basePose2D?: Pose2D;
    },
  ) => void;
  readonly onDeleteSavedPose: (slot: number) => void;
  readonly onSafeStop: () => void;
  readonly onClearSafeStop?: () => void;
  readonly onJogJoint: (name: string, valueRad: number) => void;
  readonly onJogBasePose?: (next: Pose2D) => void;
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
  readonly onPreviewSequence: () => void;
  readonly onRecordSequenceRun: () => void;
}

/**
 * Precision 3-tab right drawer for Operate:
 * 1. `Control` — Primary workflow: Quick Actions, Manual Jog, Quick Locations (Saved Poses), and Motion Sequence → Observe.
 * 2. `Live`    — Real-time joint/gripper/TCP telemetry & noise-filtered Execution Trace.
 * 3. `Praxis`  — HIYELX SI spatial intent planner & HiyelxProgram Python generator.
 */
export function OperateRightDrawer({
  activeTab,
  onChangeTab,
  machineName,
  archetype,
  chain,
  isOnline,
  hostHealth,
  workspacePhysicsEngine,
  liveExternalState,
  liveEvents,
  liveWorldObjects,
  safeStopped,
  actionFeedback = null,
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
  savedSequences,
  activeSequenceId,
  sequenceName,
  runName,
  lastRecordedRun,
  workspacePlanTier,
  savedPoses,
  activePoseSlot,
  activeRoutineId,
  scene,
  hiddenSceneKeys = [],
  onToggleSceneItemVisibility,
  onDeleteSceneItem,
  onClearSceneObstacles,
  praxisPrompt,
  praxisResult,
  onChangeSequenceName,
  onSaveSequence,
  onLoadSequence,
  onNewSequence,
  onDeleteSequence,
  onExportSequenceYaml,
  projectSync = null,
  projectRunStatus = null,
  onSaveSequenceToProjectRoute,
  onCreateStarterProjectScene,
  onRunProjectRoute,
  onRunProjectScene,
  onStopProjectRun,
  onAddPoseToSequence,
  onToggleStepSpace,
  onChangeRunName,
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
  onJogBasePose,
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
  onPreviewSequence,
  onRecordSequenceRun,
}: OperateRightDrawerProps) {
  const [teachMode, setTeachMode] = useState<"cartesian" | "joints" | "base">("cartesian");
  const [nudgeStepM, setNudgeStepM] = useState<number>(0.02);
  const [routinesOpen, setRoutinesOpen] = useState(false);
  const [copiedPoseSlot, setCopiedPoseSlot] = useState<number | null>(null);
  const [newPoseName, setNewPoseName] = useState("");
  const [renamingSlot, setRenamingSlot] = useState<number | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [poseFeedback, setPoseFeedback] = useState<string | null>(null);
  const [showUpgradeNotice, setShowUpgradeNotice] = useState(false);
  const [amrGoalX, setAmrGoalX] = useState(0.75);
  const [amrGoalY, setAmrGoalY] = useState(0.35);
  const [amrGoalYawDeg, setAmrGoalYawDeg] = useState(0);
  const [sceneFilter, setSceneFilter] = useState<
    "all" | "workpiece" | "obstacle" | "zone" | "conveyor"
  >("all");
  const [collapsedSections, setCollapsedSections] = useState<Readonly<Record<string, boolean>>>({});
  const jogSectionRef = useRef<HTMLElement | null>(null);
  const posesSectionRef = useRef<HTMLElement | null>(null);
  const seqSectionRef = useRef<HTMLElement | null>(null);
  const sceneSectionRef = useRef<HTMLElement | null>(null);
  const ideSectionRef = useRef<HTMLElement | null>(null);

  function toggleSection(sectionId: string) {
    setCollapsedSections((prev) => ({ ...prev, [sectionId]: !prev[sectionId] }));
  }

  function jumpToSection(
    sectionId: string,
    ref: { readonly current: HTMLElement | null },
  ) {
    setCollapsedSections((prev) => (prev[sectionId] ? { ...prev, [sectionId]: false } : prev));
    ref.current?.scrollIntoView?.({ behavior: "smooth", block: "start" });
  }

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
  const isSdkStreaming = Boolean(
    isOnline &&
      liveExternalState?.last_source === "python_sdk" &&
      (liveExternalState.command_revision ?? 0) > 0,
  );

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
      ...(chain.gripper ? { gripperApertureM: activeApertureM } : {}),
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
      ...(chain.gripper ? { gripperApertureM: activeApertureM } : {}),
      ...(includeBasePose ? { basePose2D: resolveCurrentJogBasePose() } : {}),
    });
    flashPoseFeedback(`Updated "${pose.name}" from jog`);
  }

  function handleCommitRename(pose: SavedPoseRecord) {
    const cleanName = renameDraft.trim() || pose.name;
    onUpdateSavedPose(pose.slot, {
      name: cleanName,
      jointsDeg: pose.jointsDeg,
      ...(pose.gripperApertureM !== undefined ? { gripperApertureM: pose.gripperApertureM } : {}),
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
      : teachMode === "base"
        ? `Base (${activeBasePose2D.x.toFixed(2)}, ${activeBasePose2D.y.toFixed(2)}) m · ${Math.round(activeBasePose2D.theta * radToDeg)}°`
        : teachMode === "cartesian"
          ? `(${liveTcpPose.x.toFixed(2)}, ${liveTcpPose.y.toFixed(2)}, ${liveTcpPose.z.toFixed(2)}) m`
          : chain.joints
              .slice(0, 4)
              .map((j) => `${Math.round((activeJoints[j.name] ?? 0) * radToDeg)}°`)
              .join(" · ") + (chain.joints.length > 4 ? " · …" : "");

  const envZonesCount = getSceneZones(scene).length;
  const totalSceneItemsCount =
    scene.workpieces.length +
    scene.obstacles.length +
    envZonesCount +
    scene.conveyors.length +
    liveWorldObjects.length;

  return (
    <aside
      aria-label="Operate Inspector"
      className="flex min-h-0 w-[384px] shrink-0 flex-col overflow-hidden border-l border-[#e2e5e9] bg-[#f8f9fb] text-xs text-[#111317]"
    >
      {/* Top 3-Tab Switcher (Control Primary | Live Telemetry | Praxis HIYELX SI) + Persistent Quick Actions */}
      <div className="shrink-0 space-y-2 border-b border-[#e2e5e9] bg-white p-2.5">
        <StudioTabBar<OperateDrawerTab>
          ariaLabel="Operate panel tabs"
          size="sm"
          activeId={activeTab}
          onChange={onChangeTab}
          className="grid w-full grid-cols-3"
          tabs={[
            {
              id: "control",
              label: "Control",
              icon: <Sliders className="h-3.5 w-3.5" aria-hidden="true" />,
            },
            {
              id: "live",
              label: "Live",
              icon: (
                <span className="relative inline-flex items-center">
                  <Radio
                    className={`h-3.5 w-3.5 ${isOnline ? "text-emerald-600" : "text-slate-400"}`}
                    aria-hidden="true"
                  />
                  {isSdkStreaming && (
                    <span
                      className="absolute -top-0.5 -right-0.5 h-1.5 w-1.5 rounded-full bg-emerald-500"
                      aria-hidden="true"
                    />
                  )}
                </span>
              ),
            },
            {
              id: "praxis",
              label: "Praxis",
              icon: <Compass className="h-3.5 w-3.5 text-[#2563eb]" aria-hidden="true" />,
            },
          ]}
        />

        {/* Persistent Industrial Machine Command Strip — Works reliably in EVERY Operate tab */}
        <div
          role="group"
          aria-label="Machine quick commands"
          className="grid grid-cols-3 gap-1.5"
        >
          <button
            type="button"
            aria-label="Move robot to Zero"
            title="Zero all joints to 0° reference without deleting waypoints (Shortcut: 0)"
            onClick={onSendHome}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#d6dae0] bg-[#fafafa] px-2 py-1.5 text-[11px] font-semibold text-[#111317] transition hover:border-[#111317] hover:bg-white active:scale-[0.98]"
          >
            <Home className="h-3.5 w-3.5 text-[#2563eb]" aria-hidden="true" />
            Zero
          </button>

          <button
            type="button"
            aria-label="Reset scene and return to Zero"
            title="Clear dynamic world objects & motion trail, and return robot to Zero (keeps waypoints & saved poses)"
            onClick={onResetScene}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#d6dae0] bg-[#fafafa] px-2 py-1.5 text-[11px] font-semibold text-[#111317] transition hover:border-[#111317] hover:bg-white active:scale-[0.98]"
          >
            <RotateCcw className="h-3.5 w-3.5 text-slate-600" aria-hidden="true" />
            Reset Scene
          </button>

          {safeStopped && onClearSafeStop ? (
            <button
              type="button"
              aria-label="Resume from Safe Stop"
              title="Release software Safe-Stop latch and re-enable motion commands (Shortcut: Space)"
              onClick={onClearSafeStop}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-600 px-2 py-1.5 text-[11px] font-semibold text-white transition hover:bg-emerald-700 active:scale-[0.98]"
            >
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              Resume
            </button>
          ) : (
            <button
              type="button"
              aria-label="Engage Safe Stop"
              title="Software Safe-Stop (best-effort): halts playback, blocks SDK/UI motion until Resume, logs SAFE_STOP_ENGAGED to Observe (Shortcut: Space)"
              onClick={onSafeStop}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-2 py-1.5 text-[11px] font-semibold text-rose-700 transition hover:border-rose-400 hover:bg-rose-600 hover:text-white active:scale-[0.98]"
            >
              <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
              Safe Stop
            </button>
          )}
        </div>

        {/* Instant Action Confirmation Strip */}
        {actionFeedback && (
          <div
            role="status"
            aria-label="Machine action feedback"
            className="flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50/80 px-2.5 py-1 font-mono text-[10px] font-semibold text-emerald-800"
          >
            <Check className="h-3 w-3 shrink-0 text-emerald-600" aria-hidden="true" />
            <span className="truncate">{actionFeedback}</span>
          </div>
        )}

        {/* Latched Software Safe-Stop Alert */}
        {safeStopped && (
          <div
            role="alert"
            className="space-y-1 rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-[10.5px] text-rose-900"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-semibold text-rose-800">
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
            <p className="leading-snug text-rose-800/85">
              Software motion latch engaged — playback and incoming SDK commands are halted until
              explicitly resumed. Best-effort software baseline (not a certified hardware E-stop).
            </p>
          </div>
        )}
        {/* Quick Section Jump Rail (Control Tab Only) — 1-click jump without endless scrolling */}
        {activeTab === "control" && (
          <nav
            aria-label="Control quick jump sections"
            className="flex items-center gap-1 overflow-x-auto pt-0.5"
          >
            {(
              [
                { id: "jog", label: "Jog", ref: jogSectionRef, count: null },
                { id: "poses", label: "Poses", ref: posesSectionRef, count: savedPoses.length },
                { id: "seq", label: "Seq", ref: seqSectionRef, count: steps.length },
                { id: "scene", label: "Scene", ref: sceneSectionRef, count: totalSceneItemsCount },
                ...(projectSync?.enabled
                  ? [
                      {
                        id: "ide",
                        label: "IDE",
                        ref: ideSectionRef,
                        count: projectSync.scenes.length + projectSync.routes.length,
                      },
                    ]
                  : []),
              ] as const
            ).map((pill) => (
              <button
                key={pill.id}
                type="button"
                onClick={() => jumpToSection(pill.id, pill.ref)}
                className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[#e2e5e9] bg-[#f8f9fb] px-2 py-0.5 font-mono text-[9px] font-semibold text-slate-600 transition hover:border-[#111317] hover:bg-[#111317] hover:text-white"
              >
                <span>{pill.label}</span>
                {pill.count !== null && (
                  <span className="opacity-65 tabular-nums">{pill.count}</span>
                )}
              </button>
            ))}
          </nav>
        )}
      </div>

      {/* Block-flow scroll container so cards NEVER flex-shrink or clip joints/gripper! */}
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2.5">
        <div className="space-y-2.5">
          {/* =================================================================
              TAB 1: CONTROL (Manual Jog · Quick Locations · Motion Sequence)
              ================================================================= */}
          {activeTab === "control" && (
            <>
              {/* SECTION 1 · MANUAL JOG */}
              {archetype === "amr_diff" ? (
                <section
                  ref={jogSectionRef}
                  aria-label="AMR 2D Navigation Goal Controls"
                  className={studioCardClass(false, "overflow-hidden bg-white")}
                >
                  <div className="flex items-center justify-between border-b border-[#eceef1] bg-[#fafafa] px-3 py-2">
                    <span className="inline-flex items-center gap-1.5 font-mono text-[9.5px] font-semibold tracking-wider text-[#111317] uppercase">
                      <span className="h-2.5 w-0.5 rounded-full bg-[#2563eb]" aria-hidden="true" />
                      <Navigation className="h-3.5 w-3.5 text-[#2563eb]" aria-hidden="true" />
                      2D Rover Jog
                    </span>
                    <span className="font-mono text-[9.5px] text-slate-500 tabular-nums">
                      ({activeBasePose2D.x.toFixed(2)}, {activeBasePose2D.y.toFixed(2)}) m
                    </span>
                  </div>

                  <div className="space-y-3 p-3">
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

                    {/* Integrated Save Current 2D Goal */}
                    <div className="space-y-1.5 border-t border-[#eceef1] pt-2.5">
                      <div className="flex items-center justify-between font-mono text-[9px] text-slate-500">
                        <span className="font-semibold uppercase">Save as Quick Location</span>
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
                          Save
                        </button>
                      </form>
                    </div>
                  </div>
                </section>
              ) : (
                <section
                  ref={jogSectionRef}
                  aria-label="Manual robot jog"
                  className={studioCardClass(false, "overflow-hidden bg-white")}
                >
                  {/* Section Header + Cartesian / Joints (/ Base for Mobile Manipulators) Segmented Switch */}
                  <div className="flex items-center justify-between gap-2 border-b border-[#eceef1] bg-[#fafafa] px-3 py-2">
                    <span className="inline-flex items-center gap-1.5 font-mono text-[9.5px] font-semibold tracking-wider text-[#111317] uppercase">
                      <span className="h-2.5 w-0.5 rounded-full bg-[#2563eb]" aria-hidden="true" />
                      <Crosshair className="h-3.5 w-3.5 text-[#2563eb]" aria-hidden="true" />
                      Manual Jog
                    </span>
                    <div className="inline-flex rounded-lg border border-[#e2e5e9] bg-[#f1f3f6] p-0.5">
                      <button
                        type="button"
                        onClick={() => setTeachMode("cartesian")}
                        className={`rounded-md px-2 py-0.5 text-[10px] font-medium transition-colors duration-150 ${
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
                        className={`rounded-md px-2 py-0.5 text-[10px] font-medium transition-colors duration-150 ${
                          teachMode === "joints"
                            ? "bg-white font-semibold text-[#111317] shadow-2xs"
                            : "text-slate-600 hover:text-[#111317]"
                        }`}
                      >
                        Joints
                      </button>
                      {archetype === "mobile_manipulator" && onJogBasePose && (
                        <button
                          type="button"
                          onClick={() => setTeachMode("base")}
                          className={`rounded-md px-2 py-0.5 text-[10px] font-medium transition-colors duration-150 ${
                            teachMode === "base"
                              ? "bg-white font-semibold text-[#111317] shadow-2xs"
                              : "text-slate-600 hover:text-[#111317]"
                          }`}
                        >
                          Base
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="space-y-3 p-3">
                    {teachMode === "base" && archetype === "mobile_manipulator" && onJogBasePose ? (
                      <div aria-label="Mobile base 2D jog" className="space-y-2.5">
                        <div className="grid grid-cols-3 gap-1.5 font-mono text-[10px]">
                          <div className="space-y-1.5 rounded-lg border border-[#eceef1] bg-[#fafafa] p-2">
                            <div className="flex items-center justify-between">
                              <span className="font-bold text-rose-600">X</span>
                              <input
                                aria-label="Base jog X"
                                type="number"
                                step={0.1}
                                value={Number(activeBasePose2D.x.toFixed(2))}
                                onChange={(e) =>
                                  onJogBasePose({
                                    ...activeBasePose2D,
                                    x: Number(e.target.value) || 0,
                                  })
                                }
                                className="w-14 bg-transparent text-right font-semibold text-[#111317] tabular-nums outline-none"
                              />
                            </div>
                            <div className="flex gap-1">
                              <button
                                type="button"
                                aria-label="Base X minus"
                                onClick={() =>
                                  onJogBasePose({
                                    ...activeBasePose2D,
                                    x: Number((activeBasePose2D.x - 0.1).toFixed(2)),
                                  })
                                }
                                className="flex-1 rounded border border-[#d6dae0] bg-white py-0.5 font-semibold hover:border-[#111317]"
                              >
                                −
                              </button>
                              <button
                                type="button"
                                aria-label="Base X plus"
                                onClick={() =>
                                  onJogBasePose({
                                    ...activeBasePose2D,
                                    x: Number((activeBasePose2D.x + 0.1).toFixed(2)),
                                  })
                                }
                                className="flex-1 rounded border border-[#d6dae0] bg-white py-0.5 font-semibold hover:border-[#111317]"
                              >
                                +
                              </button>
                            </div>
                          </div>

                          <div className="space-y-1.5 rounded-lg border border-[#eceef1] bg-[#fafafa] p-2">
                            <div className="flex items-center justify-between">
                              <span className="font-bold text-emerald-600">Y</span>
                              <input
                                aria-label="Base jog Y"
                                type="number"
                                step={0.1}
                                value={Number(activeBasePose2D.y.toFixed(2))}
                                onChange={(e) =>
                                  onJogBasePose({
                                    ...activeBasePose2D,
                                    y: Number(e.target.value) || 0,
                                  })
                                }
                                className="w-14 bg-transparent text-right font-semibold text-[#111317] tabular-nums outline-none"
                              />
                            </div>
                            <div className="flex gap-1">
                              <button
                                type="button"
                                aria-label="Base Y minus"
                                onClick={() =>
                                  onJogBasePose({
                                    ...activeBasePose2D,
                                    y: Number((activeBasePose2D.y - 0.1).toFixed(2)),
                                  })
                                }
                                className="flex-1 rounded border border-[#d6dae0] bg-white py-0.5 font-semibold hover:border-[#111317]"
                              >
                                −
                              </button>
                              <button
                                type="button"
                                aria-label="Base Y plus"
                                onClick={() =>
                                  onJogBasePose({
                                    ...activeBasePose2D,
                                    y: Number((activeBasePose2D.y + 0.1).toFixed(2)),
                                  })
                                }
                                className="flex-1 rounded border border-[#d6dae0] bg-white py-0.5 font-semibold hover:border-[#111317]"
                              >
                                +
                              </button>
                            </div>
                          </div>

                          <div className="space-y-1.5 rounded-lg border border-[#eceef1] bg-[#fafafa] p-2">
                            <div className="flex items-center justify-between">
                              <span className="font-bold text-[#2563eb]">θ°</span>
                              <input
                                aria-label="Base jog Heading"
                                type="number"
                                step={15}
                                value={Math.round(activeBasePose2D.theta * radToDeg)}
                                onChange={(e) =>
                                  onJogBasePose({
                                    ...activeBasePose2D,
                                    theta: (Number(e.target.value) || 0) * degToRad,
                                  })
                                }
                                className="w-14 bg-transparent text-right font-semibold text-[#111317] tabular-nums outline-none"
                              />
                            </div>
                            <div className="flex gap-1">
                              <button
                                type="button"
                                aria-label="Base Heading minus"
                                onClick={() =>
                                  onJogBasePose({
                                    ...activeBasePose2D,
                                    theta: activeBasePose2D.theta - 15 * degToRad,
                                  })
                                }
                                className="flex-1 rounded border border-[#d6dae0] bg-white py-0.5 font-semibold hover:border-[#111317]"
                              >
                                −
                              </button>
                              <button
                                type="button"
                                aria-label="Base Heading plus"
                                onClick={() =>
                                  onJogBasePose({
                                    ...activeBasePose2D,
                                    theta: activeBasePose2D.theta + 15 * degToRad,
                                  })
                                }
                                className="flex-1 rounded border border-[#d6dae0] bg-white py-0.5 font-semibold hover:border-[#111317]"
                              >
                                +
                              </button>
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center justify-between rounded-lg border border-[#eceef1] bg-[#fafafa] px-2.5 py-1.5 font-mono text-[9.5px] text-slate-500">
                          <span>Mobile Base Origin (World)</span>
                          <button
                            type="button"
                            onClick={() => onJogBasePose({ x: 0, y: 0, theta: 0 })}
                            className="font-semibold text-[#2563eb] hover:underline"
                          >
                            Origin (0, 0, 0°)
                          </button>
                        </div>
                      </div>
                    ) : teachMode === "cartesian" ? (
                      <div className="space-y-2.5">
                        {/* Step Size Selector */}
                        <div className="flex items-center justify-between font-mono text-[9.5px] text-slate-500">
                          <span>Nudge increment</span>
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
                                <label
                                  htmlFor={`jog-${spec.name}`}
                                  className="font-medium text-slate-700"
                                >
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

                    {/* Clean Teach-Capture Footer: Save as Quick Location OR Append Waypoint */}
                    <div
                      aria-label="Save pose from manual jog"
                      className="space-y-2 border-t border-[#eceef1] pt-2.5"
                    >
                      <div className="flex items-center justify-between gap-2 font-mono text-[9px] text-slate-500">
                        <span className="font-semibold tracking-wider text-slate-600 uppercase">
                          Capture Current Pose
                        </span>
                        <span className="truncate tabular-nums">{currentJogSummary}</span>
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
                          placeholder="Location name (e.g. Pick Ready)"
                          maxLength={40}
                          value={newPoseName}
                          onChange={(e) => setNewPoseName(e.target.value)}
                          className="min-w-0 flex-1 rounded-lg border border-[#d6dae0] bg-[#fafafa] px-2.5 py-1.5 text-[11px] font-medium text-[#111317] outline-none focus:border-[#2563eb] focus:bg-white"
                        />
                        <button
                          type="submit"
                          aria-label="Save current jog as pose"
                          className={studioButtonClass(
                            atQuotaLimit ? "secondary" : "primary",
                            "xs",
                            "shrink-0 py-1.5 font-semibold",
                          )}
                        >
                          <Save className="h-3 w-3" aria-hidden="true" />
                          Save
                        </button>
                      </form>
                    </div>
                  </div>
                </section>
              )}

              {/* SECTION 2 · QUICK LOCATIONS (SAVED POSES — COLLAPSIBLE HIYELX PRECISION CARD) */}
              <section
                ref={posesSectionRef}
                aria-label="Saved robot poses"
                className={studioCardClass(false, "overflow-hidden bg-white")}
              >
                <div className="flex items-center justify-between gap-2 border-b border-[#eceef1] bg-[#fafafa] px-3 py-2">
                  <button
                    type="button"
                    aria-expanded={!collapsedSections["poses"]}
                    onClick={() => toggleSection("poses")}
                    className="flex min-w-0 items-center gap-1.5 text-left"
                  >
                    <span className="h-2.5 w-0.5 rounded-full bg-[#2563eb]" aria-hidden="true" />
                    {collapsedSections["poses"] ? (
                      <ChevronRight className="h-3 w-3 shrink-0 text-slate-400" aria-hidden="true" />
                    ) : (
                      <ChevronDown className="h-3 w-3 shrink-0 text-slate-400" aria-hidden="true" />
                    )}
                    <Bookmark className="h-3 w-3 shrink-0 text-[#2563eb]" aria-hidden="true" />
                    <span className="font-mono text-[9.5px] font-semibold tracking-wider text-[#111317] uppercase">
                      Quick Locations
                    </span>
                  </button>
                  <span
                    aria-label="Saved poses plan quota"
                    className={`rounded-full border px-2 py-0.5 font-mono text-[9px] font-semibold ${
                      customPoseLimit === null
                        ? "border-blue-200 bg-blue-50 text-[#1d4ed8]"
                        : atQuotaLimit
                          ? "border-amber-200 bg-amber-50 text-amber-800"
                          : "border-[#e2e5e9] bg-white text-slate-500"
                    }`}
                  >
                    {customPoseLimit === null
                      ? `${customPoses.length} · ${planDisplayName} Unlimited`
                      : `${customPoses.length}/${customPoseLimit} · ${planDisplayName}`}
                  </span>
                </div>

                {!collapsedSections["poses"] && (
                <div className="space-y-2 p-2.5">
                  {/* Pro Upgrade Prompt when Free user hits 3 custom poses */}
                  {showUpgradeNotice && customPoseLimit !== null && (
                    <div
                      role="status"
                      aria-label="Saved poses plan limit notice"
                      className="flex items-start justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/85 px-2.5 py-2 text-[10.5px] text-amber-950"
                    >
                      <div className="flex items-start gap-2">
                        <Crown className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" aria-hidden="true" />
                        <div className="space-y-1">
                          <p className="font-semibold">
                            Free plan limit reached ({customPoseLimit}/{customPoseLimit} custom poses)
                          </p>
                          <p className="leading-snug text-amber-900/80">
                            Overwrite or delete an existing location, or upgrade to{" "}
                            <strong className="font-semibold">Pro</strong> for unlimited locations.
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

                  {/* Pinned Built-In Zero Location */}
                  {builtinZeroPose && (
                    <div
                      className={`group flex items-center justify-between gap-2 rounded-xl border px-2.5 py-2 transition-all ${
                        activePoseSlot === builtinZeroPose.slot
                          ? "border-[#2563eb] bg-blue-50/55 ring-2 ring-[#2563eb]/10"
                          : "border-[#e2e5e9] bg-[#fafafa] hover:border-slate-300 hover:bg-white"
                      }`}
                    >
                      <button
                        type="button"
                        aria-label="Move to saved pose: Zero"
                        onClick={() => onGoToSavedPose(builtinZeroPose)}
                        className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                      >
                        <kbd
                          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg font-mono text-[10.5px] font-bold ${
                            activePoseSlot === builtinZeroPose.slot
                              ? "bg-[#2563eb] text-white"
                              : "bg-[#111317] text-white"
                          }`}
                        >
                          0
                        </kbd>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-[11.5px] font-semibold text-[#111317]">
                              {builtinZeroPose.name}
                            </span>
                            <span className="rounded bg-slate-200/80 px-1.5 py-0.2 font-mono text-[8.5px] font-semibold text-slate-600">
                              Reference
                            </span>
                            {activePoseSlot === builtinZeroPose.slot && (
                              <span className="h-1.5 w-1.5 rounded-full bg-[#2563eb]" aria-hidden="true" />
                            )}
                          </div>
                          <span className="block truncate font-mono text-[9.5px] text-slate-400">
                            {builtinZeroPose.basePose2D
                              ? "(0.00, 0.00) m · 0°"
                              : chain.joints.map(() => "0°").slice(0, 6).join(" · ")}
                          </span>
                        </div>
                      </button>
                      <div className="flex shrink-0 items-center gap-0.5">
                        <button
                          type="button"
                          aria-label="Add pose Zero to motion sequence"
                          title="Append Zero to Motion Sequence"
                          onClick={() => onAddPoseToSequence(builtinZeroPose)}
                          className="rounded-md px-1.5 py-1 font-mono text-[9px] font-semibold text-[#2563eb] transition-colors hover:bg-blue-50"
                        >
                          + Seq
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
                          className="rounded-md p-1.5 text-slate-400 transition-colors hover:bg-white hover:text-[#111317]"
                        >
                          {copiedPoseSlot === builtinZeroPose.slot ? (
                            <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                        </button>
                      </div>
                    </div>
                  )}

                  {/* User-Saved Quick Locations */}
                  {customPoses.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-[#d6dae0] bg-[#fafafa] px-3 py-3 text-center">
                      <p className="text-[11px] font-medium text-slate-600">No custom locations saved</p>
                      <p className="mt-0.5 text-[10px] text-slate-400">
                        Jog above and click <strong className="font-semibold text-slate-700">Save</strong> to pin a 1-click location (keys 1–3).
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      {customPoses.map((pose, idx) => {
                        const isActive = activePoseSlot === pose.slot;
                        const isRenaming = renamingSlot === pose.slot;
                        const hotkeyNum = idx < 3 ? String(idx + 1) : pose.name.slice(0, 1).toUpperCase();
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
                              className="flex items-center gap-1.5 rounded-xl border border-[#2563eb] bg-blue-50/40 px-2.5 py-2"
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
                            className={`group rounded-xl border px-2.5 py-2 transition-all ${
                              isActive
                                ? "border-[#2563eb] bg-blue-50/50 ring-2 ring-[#2563eb]/10"
                                : "border-[#e2e5e9] bg-white hover:border-slate-300 hover:shadow-2xs"
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <button
                                type="button"
                                aria-label={`Move to saved pose: ${pose.name}`}
                                onClick={() => onGoToSavedPose(pose)}
                                className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                              >
                                <kbd
                                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg font-mono text-[10.5px] font-bold ${
                                    isActive
                                      ? "bg-[#2563eb] text-white"
                                      : "border border-[#e2e5e9] bg-[#fafafa] text-slate-700 group-hover:border-[#111317] group-hover:text-[#111317]"
                                  }`}
                                >
                                  {hotkeyNum}
                                </kbd>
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
                                    {isActive && (
                                      <span
                                        className="h-1.5 w-1.5 rounded-full bg-[#2563eb]"
                                        aria-hidden="true"
                                      />
                                    )}
                                  </div>
                                  <span className="block truncate font-mono text-[9.5px] text-slate-400 tabular-nums">
                                    {previewText}
                                    {pose.gripperApertureM !== undefined
                                      ? ` · grip ${(pose.gripperApertureM * 1000).toFixed(0)}mm`
                                      : ""}
                                  </span>
                                </div>
                              </button>

                              <div className="flex shrink-0 items-center gap-0.5">
                                <button
                                  type="button"
                                  aria-label={`Add pose ${pose.name} to motion sequence`}
                                  title={`Append "${pose.name}" to Motion Sequence`}
                                  onClick={() => onAddPoseToSequence(pose)}
                                  className="rounded-md px-1.5 py-1 font-mono text-[9px] font-semibold text-[#2563eb] transition-colors hover:bg-blue-50"
                                >
                                  + Seq
                                </button>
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
                                  title="Rename location"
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
                                  title="Delete saved location"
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
                          </div>
                        );
                      })}
                    </div>
                  )}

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
                )}
              </section>

              {/* SECTION 3 · MOTION SEQUENCE (COLLAPSIBLE HIYELX PRECISION CARD) */}
              <section
                ref={seqSectionRef}
                aria-label="Motion waypoints"
                className={studioCardClass(false, "overflow-hidden bg-white")}
              >
                <div className="flex items-center justify-between gap-1.5 border-b border-[#eceef1] bg-[#fafafa] px-3 py-2">
                  <button
                    type="button"
                    aria-expanded={!collapsedSections["seq"]}
                    onClick={() => toggleSection("seq")}
                    className="flex min-w-0 items-center gap-1.5 text-left"
                  >
                    <span className="h-2.5 w-0.5 rounded-full bg-[#111317]" aria-hidden="true" />
                    {collapsedSections["seq"] ? (
                      <ChevronRight className="h-3 w-3 shrink-0 text-slate-400" aria-hidden="true" />
                    ) : (
                      <ChevronDown className="h-3 w-3 shrink-0 text-slate-400" aria-hidden="true" />
                    )}
                    <Waypoints className="h-3 w-3 shrink-0 text-[#2563eb]" aria-hidden="true" />
                    <span className="font-mono text-[9.5px] font-semibold tracking-wider text-[#111317] uppercase">
                      Motion Sequence ({steps.length})
                    </span>
                  </button>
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
                          className="absolute right-0 z-30 mt-1.5 w-64 space-y-1 rounded-xl border border-[#d6dae0] bg-white p-1.5 shadow-xl"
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
                        title="Clear all waypoints except starting pose"
                        onClick={onResetProgram}
                        className={studioButtonClass("ghost", "xs", "p-1")}
                      >
                        <RotateCcw className="h-3 w-3" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>

                {!collapsedSections["seq"] && (
                <div className="space-y-2 p-2.5">
                  {/* Saved Motion Sequences Library: Save, Switch, New, Delete, Export routes/*.yaml */}
                  <div
                    aria-label="Saved motion sequences"
                    className="space-y-1.5 rounded-xl border border-[#eceef1] bg-[#fafafa] p-2"
                  >
                    <div className="flex items-center gap-1.5">
                      <FolderOpen className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                      <select
                        aria-label="Load saved motion sequence"
                        value={activeSequenceId ?? "__draft__"}
                        onChange={(e) => {
                          if (e.target.value !== "__draft__") {
                            onLoadSequence(e.target.value);
                          }
                        }}
                        className="min-w-0 flex-1 rounded-md border border-[#d6dae0] bg-white px-2 py-1 font-mono text-[10px] font-medium text-[#111317] outline-none focus:border-[#2563eb]"
                      >
                        <option value="__draft__">
                          {activeSequenceId ? "Unsaved Draft" : `Draft (${savedSequences.length} saved)`}
                        </option>
                        {savedSequences.map((seq) => (
                          <option key={seq.id} value={seq.id}>
                            {seq.name} ({seq.steps.length}w)
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        aria-label="New motion sequence"
                        title="Start a new draft sequence (keeps saved sequences)"
                        onClick={onNewSequence}
                        className={studioButtonClass("secondary", "xs")}
                      >
                        New
                      </button>
                      <button
                        type="button"
                        aria-label="Export sequence route YAML"
                        title="Download portable routes/*.yaml"
                        onClick={onExportSequenceYaml}
                        className={studioButtonClass("ghost", "xs", "p-1")}
                      >
                        <Download className="h-3 w-3" aria-hidden="true" />
                      </button>
                      {activeSequenceId && (
                        <button
                          type="button"
                          aria-label="Delete active saved sequence"
                          title="Delete selected saved sequence"
                          onClick={() => onDeleteSequence(activeSequenceId)}
                          className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        >
                          <Trash2 className="h-3 w-3" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        onSaveSequence();
                      }}
                      className="flex items-center gap-1.5"
                    >
                      <input
                        type="text"
                        aria-label="Motion sequence name"
                        maxLength={48}
                        value={sequenceName}
                        onChange={(e) => onChangeSequenceName(e.target.value)}
                        placeholder="Sequence name (e.g. Pick & Place)"
                        className="min-w-0 flex-1 rounded-md border border-[#d6dae0] bg-white px-2 py-1 font-mono text-[10px] text-[#111317] outline-none focus:border-[#2563eb]"
                      />
                      <button
                        type="submit"
                        aria-label="Save motion sequence"
                        className={studioButtonClass("secondary", "xs", "shrink-0 font-semibold")}
                      >
                        <Save className="h-3 w-3" aria-hidden="true" />
                        Save Seq
                      </button>
                      {projectSync?.enabled && onSaveSequenceToProjectRoute && (
                        <button
                          type="button"
                          aria-label="Save sequence to IDE routes folder"
                          title={`Write routes/*.yaml directly into ${projectSync.projectDirName ?? "project"}/`}
                          onClick={onSaveSequenceToProjectRoute}
                          className="inline-flex shrink-0 items-center gap-1 rounded-md border border-emerald-300 bg-emerald-50 px-2 py-1 font-mono text-[9.5px] font-semibold text-emerald-800 transition hover:bg-emerald-600 hover:text-white"
                        >
                          <FolderOpen className="h-3 w-3" aria-hidden="true" />
                          routes/
                        </button>
                      )}
                    </form>
                  </div>

                  <ul className="max-h-40 space-y-1.5 overflow-y-auto">
                    {steps.map((step, idx) => {
                      const selected = step.id === selectedStepId;
                      return (
                        <li
                          key={step.id}
                          className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-[11px] transition ${
                            selected
                              ? "border-[#2563eb] bg-blue-50/50 font-semibold text-[#111317]"
                              : "border-[#eceef1] bg-[#fafafa] text-slate-600 hover:border-slate-300 hover:bg-white"
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => onSelectStep(step)}
                            className="flex min-w-0 flex-1 items-center gap-2 text-left"
                          >
                            <span
                              className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md font-mono text-[9.5px] font-bold ${
                                selected
                                  ? "bg-[#2563eb] text-white"
                                  : "bg-slate-200/80 text-slate-600"
                              }`}
                            >
                              {idx + 1}
                            </span>
                            <span className="truncate">{step.name}</span>
                          </button>
                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              aria-label={`Toggle path mode for ${step.name}`}
                              title="Click to toggle MoveJ (Joint) / MoveL (Linear)"
                              onClick={() => onToggleStepSpace(step.id)}
                              className={`rounded border px-1.5 py-0.2 font-mono text-[8.5px] font-semibold transition ${
                                step.space === "cartesian"
                                  ? "border-blue-200 bg-blue-50 text-[#2563eb]"
                                  : "border-[#e2e5e9] bg-white text-slate-500 hover:border-slate-300"
                              }`}
                            >
                              {step.space === "cartesian" ? "MoveL" : "MoveJ"}
                            </button>
                            {steps.length > 1 && (
                              <button
                                type="button"
                                aria-label={`Delete step ${step.name}`}
                                onClick={() => onDeleteStep(step.id)}
                                className="rounded p-0.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                              >
                                <Trash2 className="h-3 w-3" aria-hidden="true" />
                              </button>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ul>

                  {/* 1-Click 3D Preview (Never pollutes Observe Replay) */}
                  <button
                    type="button"
                    aria-label="Preview motion sequence in 3D"
                    onClick={onPreviewSequence}
                    className={studioButtonClass("secondary", "xs", "w-full py-1.5 font-semibold")}
                  >
                    <Play className="h-3 w-3 text-[#2563eb]" aria-hidden="true" />
                    Preview Sequence (3D Only)
                  </button>

                  {/* Explicit Observe Run Capture Dock — HIYELX Dark Precision Bar */}
                  <div className="space-y-2 rounded-xl border border-slate-800 bg-[#0b0f17] p-2.5 text-slate-100">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="operate-observe-run-name"
                        className="font-mono text-[9px] font-semibold tracking-wider text-sky-300 uppercase"
                      >
                        Capture to Observe Replay
                      </label>
                      <span className="rounded bg-slate-800 px-1.5 py-0.2 font-mono text-[8px] text-slate-400">
                        Explicit Only
                      </span>
                    </div>
                    <input
                      id="operate-observe-run-name"
                      type="text"
                      aria-label="Observe run name"
                      maxLength={48}
                      value={runName}
                      onChange={(e) => onChangeRunName(e.target.value)}
                      placeholder="e.g. pick-and-place-01"
                      className="w-full rounded-lg border border-slate-700 bg-[#0f1624] px-2.5 py-1 font-mono text-[10.5px] font-medium text-white outline-none placeholder:text-slate-500 focus:border-[#2563eb]"
                    />
                    <button
                      type="button"
                      onClick={onRecordSequenceRun}
                      className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#2563eb] px-3 py-1.5 text-[11px] font-semibold text-white transition hover:bg-[#1d4ed8] active:scale-[0.99]"
                    >
                      <Film className="h-3 w-3" aria-hidden="true" />
                      Run &amp; Record Sequence
                    </button>
                  </div>

                  {/* Direct Handoff Banner: Know EXACTLY Which Simulation Run Is In Observe */}
                  {lastRecordedRun && (
                    <div
                      role="status"
                      aria-label="Latest recorded Observe run"
                      className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/75 px-2.5 py-2"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="flex items-center gap-1 truncate font-mono text-[10px] font-semibold text-emerald-900">
                          <Film className="h-3 w-3 shrink-0 text-emerald-600" aria-hidden="true" />
                          <span className="truncate">{lastRecordedRun.label}</span>
                        </p>
                        <p className="font-mono text-[9px] text-emerald-700/90 tabular-nums">
                          {lastRecordedRun.durationS.toFixed(2)}s · {lastRecordedRun.frameCount} frames saved
                        </p>
                      </div>
                      {onOpenObserve && (
                        <button
                          type="button"
                          aria-label="Inspect recorded run in Observe Replay"
                          onClick={() => onOpenObserve(lastRecordedRun.runId)}
                          className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-emerald-300 bg-white px-2 py-1 font-mono text-[9.5px] font-semibold text-emerald-800 transition hover:bg-emerald-600 hover:text-white"
                        >
                          Observe
                          <ArrowRight className="h-3 w-3" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  )}
                </div>
                )}
              </section>

              {/* SECTION 4 · WORKING ENVIRONMENT & LIVE SCENE MANAGER */}
              {(() => {
                const envZones = getSceneZones(scene);
                const hiddenSet = new Set(hiddenSceneKeys);
                const allSceneItems: {
                  readonly key: string;
                  readonly kind: "workpiece" | "obstacle" | "zone" | "conveyor" | "sdk_object";
                  readonly id: string;
                  readonly name: string;
                  readonly color: string;
                  readonly meta: string;
                }[] = [
                  ...scene.workpieces.map((w) => ({
                    key: `workpiece:${w.id}`,
                    kind: "workpiece" as const,
                    id: w.id,
                    name: w.name,
                    color: w.color,
                    meta: `${w.shape} · (${w.position[0].toFixed(2)}, ${w.position[1].toFixed(2)}, ${w.position[2].toFixed(2)}) m`,
                  })),
                  ...scene.obstacles.map((o) => ({
                    key: `obstacle:${o.id}`,
                    kind: "obstacle" as const,
                    id: o.id,
                    name: o.label,
                    color: o.color ?? "#e11d48",
                    meta: `obstacle · (${o.x.toFixed(2)}, ${o.y.toFixed(2)}, ${o.z.toFixed(2)}) m`,
                  })),
                  ...envZones.map((z) => ({
                    key: `zone:${z.id}`,
                    kind: "zone" as const,
                    id: z.id,
                    name: z.name,
                    color: z.color,
                    meta: `${z.kind} zone · (${z.position[0].toFixed(2)}, ${z.position[1].toFixed(2)}) m`,
                  })),
                  ...scene.conveyors.map((c) => ({
                    key: `conveyor:${c.id}`,
                    kind: "conveyor" as const,
                    id: c.id,
                    name: c.name,
                    color: "#475569",
                    meta: `conveyor · ${c.lengthM.toFixed(2)}m × ${c.widthM.toFixed(2)}m`,
                  })),
                  ...liveWorldObjects.map((obj) => ({
                    key: `sdk_object:${obj.id}`,
                    kind: "sdk_object" as const,
                    id: obj.id,
                    name: obj.label || obj.id,
                    color: obj.color || "#2563eb",
                    meta: `SDK · (${obj.position_m[0].toFixed(2)}, ${obj.position_m[1].toFixed(2)}, ${obj.position_m[2].toFixed(2)}) m`,
                  })),
                ];
                const visibleList =
                  sceneFilter === "all"
                    ? allSceneItems
                    : allSceneItems.filter((item) => item.kind === sceneFilter);

                return (
                  <section
                    ref={sceneSectionRef}
                    aria-label="Operate scene environment manager"
                    className={studioCardClass(false, "overflow-hidden bg-white")}
                  >
                    <div className="flex items-center justify-between gap-1.5 border-b border-[#eceef1] bg-[#fafafa] px-3 py-2">
                      <button
                        type="button"
                        aria-expanded={!collapsedSections["scene"]}
                        onClick={() => toggleSection("scene")}
                        className="flex min-w-0 items-center gap-1.5 text-left"
                      >
                        <span className="h-2.5 w-0.5 rounded-full bg-sky-500" aria-hidden="true" />
                        {collapsedSections["scene"] ? (
                          <ChevronRight className="h-3 w-3 shrink-0 text-slate-400" aria-hidden="true" />
                        ) : (
                          <ChevronDown className="h-3 w-3 shrink-0 text-slate-400" aria-hidden="true" />
                        )}
                        <Box className="h-3 w-3 shrink-0 text-[#2563eb]" aria-hidden="true" />
                        <span className="font-mono text-[9.5px] font-semibold tracking-wider text-[#111317] uppercase">
                          Scene Components ({allSceneItems.length})
                        </span>
                      </button>
                      <div className="flex items-center gap-1">
                        {scene.obstacles.length > 0 && onClearSceneObstacles && (
                          <button
                            type="button"
                            aria-label="Clear scene obstacles"
                            onClick={onClearSceneObstacles}
                            className={studioButtonClass("ghost", "xs", "text-rose-600")}
                          >
                            Clear Obst.
                          </button>
                        )}
                        {onOpenBuilderEnvironment && (
                          <button
                            type="button"
                            aria-label="Edit environment YAML in Configure"
                            onClick={onOpenBuilderEnvironment}
                            className={studioButtonClass("secondary", "xs")}
                          >
                            <Code2 className="h-3 w-3 text-[#2563eb]" aria-hidden="true" />
                            Edit YAML
                          </button>
                        )}
                      </div>
                    </div>

                    {!collapsedSections["scene"] && (
                    <div className="space-y-2 p-2.5">
                      <div
                        role="group"
                        aria-label="Scene component category filter"
                        className="flex flex-wrap items-center gap-1"
                      >
                        {(
                          [
                            { id: "all", label: `All (${allSceneItems.length})` },
                            { id: "workpiece", label: `Objects (${scene.workpieces.length})` },
                            { id: "obstacle", label: `Obst (${scene.obstacles.length})` },
                            { id: "zone", label: `Zones (${envZones.length})` },
                            ...(scene.conveyors.length > 0
                              ? [{ id: "conveyor" as const, label: `Conv (${scene.conveyors.length})` }]
                              : []),
                          ] as const
                        ).map((pill) => (
                          <button
                            key={pill.id}
                            type="button"
                            aria-pressed={sceneFilter === pill.id}
                            onClick={() => setSceneFilter(pill.id)}
                            className={`rounded-md px-1.5 py-0.5 font-mono text-[9px] font-semibold transition ${
                              sceneFilter === pill.id
                                ? "bg-[#111317] text-white"
                                : "bg-[#f4f5f6] text-slate-600 hover:bg-slate-200"
                            }`}
                          >
                            {pill.label}
                          </button>
                        ))}
                      </div>

                      {visibleList.length === 0 ? (
                        <p className="rounded-lg border border-dashed border-[#d6dae0] bg-[#fafafa] px-3 py-2.5 text-center text-[10.5px] text-slate-400">
                          No components in this category. Add items in Configure → Working
                          Environment → Code.
                        </p>
                      ) : (
                        <ul className="max-h-40 space-y-1.5 overflow-y-auto">
                          {visibleList.map((item) => {
                            const isHidden = hiddenSet.has(item.key);
                            return (
                              <li
                                key={item.key}
                                className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-[10.5px] ${
                                  isHidden
                                    ? "border-dashed border-[#e2e5e9] bg-[#fafafa] opacity-60"
                                    : "border-[#eceef1] bg-white"
                                }`}
                              >
                                <div className="flex min-w-0 flex-1 items-center gap-2">
                                  <span
                                    className="h-2.5 w-2.5 shrink-0 rounded-sm border border-black/10"
                                    style={{ backgroundColor: item.color }}
                                    aria-hidden="true"
                                  />
                                  <div className="min-w-0 flex-1">
                                    <p className="truncate font-semibold text-[#111317]">
                                      {item.name}
                                    </p>
                                    <p className="truncate font-mono text-[9px] text-slate-400 tabular-nums">
                                      {item.meta}
                                    </p>
                                  </div>
                                </div>
                                <div className="flex shrink-0 items-center gap-0.5">
                                  {item.kind !== "sdk_object" && onToggleSceneItemVisibility && (
                                    <button
                                      type="button"
                                      aria-label={`${isHidden ? "Show" : "Hide"} scene component ${item.name}`}
                                      title={isHidden ? "Show in 3D Stage" : "Hide in 3D Stage"}
                                      onClick={() => onToggleSceneItemVisibility(item.key)}
                                      className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-[#111317]"
                                    >
                                      {isHidden ? (
                                        <EyeOff className="h-3 w-3" aria-hidden="true" />
                                      ) : (
                                        <Eye className="h-3 w-3" aria-hidden="true" />
                                      )}
                                    </button>
                                  )}
                                  {onDeleteSceneItem && (
                                    <button
                                      type="button"
                                      aria-label={`Delete scene component ${item.name}`}
                                      title={`Delete "${item.name}" from Working Environment`}
                                      onClick={() => onDeleteSceneItem(item.kind, item.id)}
                                      className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                                    >
                                      <Trash2 className="h-3 w-3" aria-hidden="true" />
                                    </button>
                                  )}
                                </div>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </div>
                    )}
                  </section>
                );
              })()}

              {/* SECTION 5 · PROJECT SCENES & ROUTES (ADR 0011 Phase B: Local IDE Sync Runner) */}
              {projectSync?.enabled && (
                <section
                  ref={ideSectionRef}
                  aria-label="Project Scenes and Routes"
                  className={studioCardClass(false, "overflow-hidden bg-white")}
                >
                  <div className="flex items-center justify-between gap-1.5 border-b border-slate-800 bg-[#0b0f17] px-3 py-2 text-white">
                    <button
                      type="button"
                      aria-expanded={!collapsedSections["ide"]}
                      onClick={() => toggleSection("ide")}
                      className="flex min-w-0 items-center gap-1.5 text-left"
                    >
                      {collapsedSections["ide"] ? (
                        <ChevronRight className="h-3 w-3 shrink-0 text-slate-400" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="h-3 w-3 shrink-0 text-slate-400" aria-hidden="true" />
                      )}
                      <Code2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" aria-hidden="true" />
                      <span className="truncate font-mono text-[9.5px] font-semibold tracking-wider text-slate-100 uppercase">
                        IDE Scenes &amp; Routes (
                        {projectSync.scenes.length + projectSync.routes.length})
                      </span>
                    </button>
                    <div className="flex shrink-0 items-center gap-1">
                      <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 font-mono text-[8.5px] font-semibold text-emerald-300">
                        {projectSync.projectDirName ?? "project"}/
                      </span>
                      {onCreateStarterProjectScene && (
                        <button
                          type="button"
                          aria-label="Create starter scene in IDE project"
                          title="Create scenes/demo_scene.py in your local IDE folder"
                          onClick={onCreateStarterProjectScene}
                          className="inline-flex items-center gap-0.5 rounded border border-slate-700 bg-slate-800 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-slate-200 transition hover:border-sky-400 hover:text-white"
                        >
                          <Plus className="h-2.5 w-2.5" aria-hidden="true" />
                          Scene
                        </button>
                      )}
                    </div>
                  </div>

                  {!collapsedSections["ide"] && (
                  <div className="space-y-2 p-2.5">
                    {projectRunStatus && projectRunStatus.status !== "idle" && (
                      <div
                        aria-label="Active project run status"
                        className={`space-y-1.5 rounded-lg border px-2.5 py-2 text-[10.5px] ${
                          projectRunStatus.status === "running"
                            ? "border-blue-200 bg-blue-50/70 text-blue-950"
                            : projectRunStatus.status === "completed"
                              ? "border-emerald-200 bg-emerald-50/70 text-emerald-950"
                              : projectRunStatus.status === "stopped"
                                ? "border-amber-200 bg-amber-50/80 text-amber-950"
                                : "border-rose-200 bg-rose-50/80 text-rose-950"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <span className="font-mono text-[9px] font-bold uppercase">
                              {projectRunStatus.status}
                            </span>
                            {projectRunStatus.label && (
                              <span className="ml-1.5 font-semibold">
                                {projectRunStatus.label}
                              </span>
                            )}
                            {projectRunStatus.duration_ms !== null && (
                              <span className="ml-1.5 font-mono text-[9px] opacity-75">
                                {(projectRunStatus.duration_ms / 1000).toFixed(2)}s
                              </span>
                            )}
                          </div>
                          {projectRunStatus.status === "running" && onStopProjectRun && (
                            <button
                              type="button"
                              aria-label="Stop active project run"
                              onClick={onStopProjectRun}
                              className={studioButtonClass("danger", "xs", "shrink-0 font-semibold")}
                            >
                              <Square className="h-2.5 w-2.5" aria-hidden="true" />
                              Stop
                            </button>
                          )}
                        </div>
                        {projectRunStatus.error && (
                          <p className="font-mono text-[9.5px] text-rose-700">
                            {projectRunStatus.error}
                          </p>
                        )}
                        {projectRunStatus.output_tail.trim().length > 0 && (
                          <pre className="max-h-24 overflow-y-auto rounded bg-[#111317] px-2 py-1.5 font-mono text-[9px] leading-relaxed whitespace-pre-wrap text-slate-200">
                            {projectRunStatus.output_tail.trim()}
                          </pre>
                        )}
                      </div>
                    )}

                    {/* Discovered Python Scenes (scenes/*.py) */}
                    <div className="space-y-1">
                      <div className="flex items-center justify-between font-mono text-[9px] font-semibold tracking-wider text-slate-500 uppercase">
                        <span>Python Scenes (scenes/*.py)</span>
                        <span>{projectSync.scenes.length}</span>
                      </div>
                      {projectSync.scenes.length === 0 ? (
                        <p className="rounded-lg border border-dashed border-[#d6dae0] bg-[#fafafa] px-2.5 py-2 text-[10px] text-slate-500">
                          No <code className="font-mono">scenes/*.py</code> discovered yet. Decorate
                          any <code className="font-mono">async def</code> with{" "}
                          <code className="font-mono">@hiyelx.scene</code> or click{" "}
                          <strong className="font-semibold">+ Scene</strong>.
                        </p>
                      ) : (
                        <ul className="max-h-40 space-y-1.5 overflow-y-auto">
                          {projectSync.scenes.map((sc) => {
                            const isRunningAny = projectRunStatus?.status === "running";
                            const isThisRunning =
                              isRunningAny && projectRunStatus?.target_id === sc.id;
                            return (
                              <li
                                key={sc.id}
                                className="flex items-center justify-between gap-2 rounded-lg border border-[#eceef1] bg-[#fafafa] px-2.5 py-1.5 text-[10.5px]"
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1.5">
                                    <span className="truncate font-semibold text-[#111317]">
                                      {sc.name}
                                    </span>
                                    <span className="shrink-0 rounded bg-slate-200/70 px-1 py-0.2 font-mono text-[8.5px] text-slate-600">
                                      {sc.kind === "program_class" ? "Program" : "@scene"}
                                    </span>
                                  </div>
                                  <div className="truncate font-mono text-[9px] text-slate-400">
                                    {sc.file}:{sc.line}
                                    {sc.description ? ` · ${sc.description}` : ""}
                                  </div>
                                  {!sc.valid && sc.error && (
                                    <div className="truncate font-mono text-[9px] text-rose-600">
                                      {sc.error}
                                    </div>
                                  )}
                                </div>
                                {isThisRunning && onStopProjectRun ? (
                                  <button
                                    type="button"
                                    aria-label={`Stop scene ${sc.name}`}
                                    onClick={onStopProjectRun}
                                    className={studioButtonClass("danger", "xs", "shrink-0")}
                                  >
                                    <Square className="h-2.5 w-2.5" aria-hidden="true" />
                                    Stop
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    aria-label={`Run scene ${sc.name}`}
                                    disabled={!sc.valid || isRunningAny || !onRunProjectScene}
                                    onClick={() => onRunProjectScene?.(sc.file, sc.symbol)}
                                    className={studioButtonClass("primary", "xs", "shrink-0")}
                                  >
                                    <Play className="h-2.5 w-2.5" aria-hidden="true" />
                                    Run
                                  </button>
                                )}
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </div>

                    {/* Discovered Portable Motion Routes (routes/*.yaml) */}
                    <div className="space-y-1">
                      <div className="flex items-center justify-between font-mono text-[9px] font-semibold tracking-wider text-slate-500 uppercase">
                        <span>Portable Routes (routes/*.yaml)</span>
                        <span>{projectSync.routes.length}</span>
                      </div>
                      {projectSync.routes.length === 0 ? (
                        <p className="rounded-lg border border-dashed border-[#d6dae0] bg-[#fafafa] px-2.5 py-2 text-[10px] text-slate-500">
                          No <code className="font-mono">routes/*.yaml</code> yet. Click{" "}
                          <strong className="font-semibold">routes/</strong> in Motion Sequence to
                          save a portable route into your project.
                        </p>
                      ) : (
                        <ul className="max-h-36 space-y-1.5 overflow-y-auto">
                          {projectSync.routes.map((rt) => {
                            const isRunningAny = projectRunStatus?.status === "running";
                            const isThisRunning =
                              isRunningAny && projectRunStatus?.target_id === rt.path;
                            return (
                              <li
                                key={rt.path}
                                className="flex items-center justify-between gap-2 rounded-lg border border-[#eceef1] bg-[#fafafa] px-2.5 py-1.5 text-[10.5px]"
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="truncate font-semibold text-[#111317]">
                                    {rt.name}
                                  </div>
                                  <div className="truncate font-mono text-[9px] text-slate-400">
                                    {rt.path} · {rt.step_count} steps
                                    {rt.profile ? ` · ${rt.profile}` : ""}
                                  </div>
                                  {!rt.valid && rt.error && (
                                    <div className="truncate font-mono text-[9px] text-rose-600">
                                      {rt.error}
                                    </div>
                                  )}
                                </div>
                                {isThisRunning && onStopProjectRun ? (
                                  <button
                                    type="button"
                                    aria-label={`Stop route ${rt.name}`}
                                    onClick={onStopProjectRun}
                                    className={studioButtonClass("danger", "xs", "shrink-0")}
                                  >
                                    <Square className="h-2.5 w-2.5" aria-hidden="true" />
                                    Stop
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    aria-label={`Run route ${rt.name}`}
                                    disabled={!rt.valid || isRunningAny || !onRunProjectRoute}
                                    onClick={() => onRunProjectRoute?.(rt.path)}
                                    className={studioButtonClass("secondary", "xs", "shrink-0")}
                                  >
                                    <Play className="h-2.5 w-2.5" aria-hidden="true" />
                                    Run
                                  </button>
                                )}
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </div>
                  </div>
                  )}
                </section>
              )}
            </>
          )}

          {/* =================================================================
              TAB 2: LIVE (HIYELX Real-Time Telemetry Cockpit + Obsidian Trace)
              ================================================================= */}
          {activeTab === "live" && (
            <>
              {/* HIYELX Obsidian Telemetry Command Hero */}
              <div
                aria-label="Operate live connection summary"
                className="overflow-hidden rounded-xl border border-slate-800 bg-[#0b0f17] text-white shadow-xs"
              >
                <div className="flex items-center justify-between gap-2 border-b border-slate-800/90 px-3 py-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className={`h-2 w-2 shrink-0 rounded-full ${
                        isOnline
                          ? "bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.75)]"
                          : "bg-slate-500"
                      }`}
                      aria-hidden="true"
                    />
                    <span className="truncate text-[11px] font-semibold tracking-tight text-white">
                      {isOnline ? "Live Telemetry" : "StudioHost Offline"}
                    </span>
                    <span className="rounded bg-slate-800 px-1.5 py-0.2 font-mono text-[8.5px] font-semibold text-sky-300">
                      {simEngine.brandName}
                    </span>
                  </div>

                  {isOnline ? (
                    <div className="flex shrink-0 items-center gap-1.5 font-mono text-[9px]">
                      {hostHealth?.latencyMs != null && (
                        <span className="rounded bg-slate-800/90 px-1.5 py-0.2 text-emerald-300 tabular-nums">
                          {hostHealth.latencyMs} ms
                        </span>
                      )}
                      <span className="text-slate-400 tabular-nums">
                        {liveExternalState ? `rev ${liveExternalState.revision}` : "Ready"}
                      </span>
                    </div>
                  ) : (
                    onOpenConnect && (
                      <button
                        type="button"
                        onClick={onOpenConnect}
                        className="inline-flex shrink-0 items-center gap-1 rounded-md bg-[#2563eb] px-2 py-0.5 font-mono text-[9.5px] font-semibold text-white transition hover:bg-[#1d4ed8]"
                      >
                        Connect
                        <ArrowRight className="h-3 w-3" aria-hidden="true" />
                      </button>
                    )
                  )}
                </div>

                {/* Live Command Ticker + Direct Observe Jump */}
                <div className="flex items-center justify-between gap-2 bg-[#0f1624] px-3 py-1.5 font-mono text-[9.5px]">
                  {isSdkStreaming && liveExternalState?.last_command ? (
                    <span
                      aria-label="Active Python step indicator"
                      className="min-w-0 truncate font-semibold text-emerald-300"
                    >
                      ▶ {liveExternalState.last_command}
                    </span>
                  ) : (
                    <span className="min-w-0 truncate text-slate-400">
                      {liveWorldObjects.length > 0
                        ? `${liveWorldObjects.length} live SDK world object${liveWorldObjects.length === 1 ? "" : "s"}`
                        : "Idle · Listening on loopback bridge"}
                    </span>
                  )}
                  {onOpenObserve && (
                    <button
                      type="button"
                      onClick={() => onOpenObserve()}
                      className="inline-flex shrink-0 items-center gap-1 rounded bg-slate-800 px-1.5 py-0.5 text-[9px] font-semibold text-sky-300 transition hover:bg-[#2563eb] hover:text-white"
                    >
                      <Film className="h-2.5 w-2.5" aria-hidden="true" />
                      Observe
                      {liveExternalState?.recorded_run_count
                        ? ` (${liveExternalState.recorded_run_count})`
                        : ""}
                    </button>
                  )}
                </div>
              </div>

              {/* High-Density HIYELX Actuator & Spatial Matrix */}
              <div
                aria-label="Live robot telemetry"
                className={studioCardClass(false, "overflow-hidden bg-white")}
              >
                <div className="flex items-center justify-between gap-1.5 border-b border-[#eceef1] bg-[#fafafa] px-3 py-1.5">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span className="h-2.5 w-0.5 rounded-full bg-[#2563eb]" aria-hidden="true" />
                    <span className="font-mono text-[9.5px] font-semibold tracking-wider text-[#111317] uppercase">
                      Joint &amp; Tool State
                    </span>
                    <span className="rounded bg-blue-50 px-1.5 py-0.2 font-mono text-[8.5px] font-semibold text-[#1d4ed8]">
                      {activeTargetFrameId}
                    </span>
                  </div>
                  <span className="font-mono text-[9px] text-slate-400">
                    {chain.joints.length} DOF{chain.gripper ? " + Grip" : ""}
                  </span>
                </div>

                {/* TCP / Base Kinematic Summary Strip */}
                {archetype === "amr_diff" ? (
                  <div className="grid grid-cols-3 gap-1.5 p-2.5 text-center font-mono text-[10.5px]">
                    <div className="rounded-lg border border-[#eceef1] bg-[#fafafa] py-1.5">
                      <span className="block text-[8.5px] font-bold text-rose-500">X (m)</span>
                      <span className="font-semibold tabular-nums">{activeBasePose2D.x.toFixed(3)}</span>
                    </div>
                    <div className="rounded-lg border border-[#eceef1] bg-[#fafafa] py-1.5">
                      <span className="block text-[8.5px] font-bold text-emerald-600">Y (m)</span>
                      <span className="font-semibold tabular-nums">{activeBasePose2D.y.toFixed(3)}</span>
                    </div>
                    <div className="rounded-lg border border-[#eceef1] bg-[#fafafa] py-1.5">
                      <span className="block text-[8.5px] font-bold text-[#2563eb]">Yaw</span>
                      <span className="font-semibold tabular-nums">
                        {(activeBasePose2D.theta * radToDeg).toFixed(1)}°
                      </span>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="grid grid-cols-4 gap-1 border-b border-[#eceef1] bg-[#f8f9fb] px-2 py-2 text-center font-mono">
                      <div className="rounded-md bg-white py-1 ring-1 ring-[#eceef1]">
                        <span className="block text-[8px] font-bold text-rose-500">X (m)</span>
                        <span className="text-[10.5px] font-semibold text-[#111317] tabular-nums">
                          {liveTcpPose.x.toFixed(3)}
                        </span>
                      </div>
                      <div className="rounded-md bg-white py-1 ring-1 ring-[#eceef1]">
                        <span className="block text-[8px] font-bold text-emerald-600">Y (m)</span>
                        <span className="text-[10.5px] font-semibold text-[#111317] tabular-nums">
                          {liveTcpPose.y.toFixed(3)}
                        </span>
                      </div>
                      <div className="rounded-md bg-white py-1 ring-1 ring-[#eceef1]">
                        <span className="block text-[8px] font-bold text-[#2563eb]">Z (m)</span>
                        <span className="text-[10.5px] font-semibold text-[#111317] tabular-nums">
                          {liveTcpPose.z.toFixed(3)}
                        </span>
                      </div>
                      <div className="rounded-md bg-white py-1 ring-1 ring-[#eceef1]">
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

                    {/* Mobile Manipulator Base Telemetry Strip */}
                    {archetype === "mobile_manipulator" && (
                      <div className="flex items-center justify-between border-b border-[#eceef1] bg-[#0b0f17]/[0.03] px-3 py-1.5 font-mono text-[9.5px]">
                        <span className="inline-flex items-center gap-1.5 font-semibold text-slate-600">
                          <Navigation className="h-3 w-3 text-[#2563eb]" aria-hidden="true" />
                          mobile_base
                        </span>
                        <span className="font-semibold text-[#111317] tabular-nums">
                          ({activeBasePose2D.x.toFixed(2)}, {activeBasePose2D.y.toFixed(2)}) m ·{" "}
                          {Math.round(activeBasePose2D.theta * radToDeg)}°
                        </span>
                      </div>
                    )}

                    {/* Compact 2-Column Actuator Matrix */}
                    <div className="grid grid-cols-2 gap-1.5 p-2.5 font-mono text-[10px]">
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
                          <div
                            key={j.name}
                            className="space-y-1 rounded-lg border border-[#eceef1] bg-[#fafafa] px-2 py-1.5"
                          >
                            <div className="flex items-center justify-between gap-1">
                              <span className="truncate text-[9px] font-semibold text-slate-600">
                                {j.name}
                              </span>
                              <span className={`shrink-0 text-[10px] font-bold tabular-nums ${valColor}`}>
                                {deg.toFixed(1)}°
                              </span>
                            </div>
                            <div
                              aria-label={`${j.name} limit bar`}
                              className="h-1 w-full overflow-hidden rounded-full bg-slate-200/80"
                            >
                              <div
                                className={`h-full rounded-full transition-all duration-75 ${barColor}`}
                                style={{ width: `${pct.toFixed(1)}%` }}
                              />
                            </div>
                            <div className="flex items-center justify-between text-[7.5px] text-slate-400 tabular-nums">
                              <span>{loDeg}°</span>
                              <span>{hiDeg}°</span>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* End-Effector Gripper Row */}
                    {chain.gripper && (
                      <div
                        aria-label="Live gripper telemetry"
                        className="space-y-1 border-t border-[#eceef1] bg-emerald-50/40 px-3 py-2 font-mono text-[10px]"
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
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-emerald-100">
                          <div
                            className="h-full rounded-full bg-emerald-500 transition-all duration-75"
                            style={{ width: `${gripperPct.toFixed(1)}%` }}
                          />
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>

              {/* Clean Collapsible, Noise-Filtered Execution Trace */}
              <IdeCommandStreamPanel
                events={liveEvents}
                {...(liveExternalState?.recorded_run_count !== undefined
                  ? { recordedRunCount: liveExternalState.recorded_run_count }
                  : {})}
                onClear={onClearLiveEvents}
                {...(onOpenObserve ? { onOpenObserve: () => onOpenObserve() } : {})}
              />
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
