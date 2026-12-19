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
  type JointPositions,
  type KinematicChainSpec,
  type MotionTaskStep,
  type Pose2D,
  type RobotArchetype,
} from "@hiyelx/kinematics-engine";
import { STUDIO_DOCS_URL, studioButtonClass, studioCardClass, StudioTabBar } from "@hiyelx/ui";
import type { WorkspacePlanTier } from "@hiyelx/workspace-engine";
import { resolveHiyelxSimEngine } from "../configuration/simulationEngines.ts";
import { WorkingEnvironmentPanel } from "../configuration/WorkingEnvironmentPanel.tsx";
import type { HostConnectionHealth } from "../shell/hostHealth.ts";
import type { SharedSimulationScene } from "../simulation/sceneTypes.ts";
import {
  getCustomPoseLimit,
  getPosePlanDisplayName,
  type SavedPoseRecord,
} from "./savedPoses.ts";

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
  readonly liveTcpPose: { readonly x: number; readonly y: number; readonly z: number };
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
  readonly workspacePlanTier: WorkspacePlanTier;
  readonly savedPoses: readonly SavedPoseRecord[];
  readonly activePoseSlot: number | null;
  readonly activeRoutineId: string | null;
  readonly scene: SharedSimulationScene;
  readonly activeRobotLabel: string | null;
  readonly generatedPython: string;
  readonly onOpenConnect?: () => void;
  readonly onOpenObserve?: () => void;
  readonly onOpenBuilderEnvironment?: () => void;
  readonly onOpenWorkspaceSettings?: () => void;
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
  liveTcpPose,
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
  activeRobotLabel,
  generatedPython,
  onOpenConnect,
  onOpenObserve,
  onOpenBuilderEnvironment,
  onOpenWorkspaceSettings,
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
  onChangeScene,
}: OperateRightDrawerProps) {
  const [teachMode, setTeachMode] = useState<"cartesian" | "joints">("cartesian");
  const [routinesOpen, setRoutinesOpen] = useState(false);
  const [copiedSdk, setCopiedSdk] = useState(false);
  const [copiedTelemetryKind, setCopiedTelemetryKind] = useState<"pose" | "joints" | null>(null);
  const [copiedPoseSlot, setCopiedPoseSlot] = useState<number | null>(null);
  const [poseFeedback, setPoseFeedback] = useState<string | null>(null);
  const [showUpgradeNotice, setShowUpgradeNotice] = useState(false);
  const [addingPose, setAddingPose] = useState(false);
  const [editingSlot, setEditingSlot] = useState<number | null>(null);
  const [draftPoseName, setDraftPoseName] = useState("");
  const [draftJointsDeg, setDraftJointsDeg] = useState<Record<string, number>>({});
  const [draftBasePose, setDraftBasePose] = useState<{ x: number; y: number; yawDeg: number }>({
    x: 0,
    y: 0,
    yawDeg: 0,
  });
  const [amrGoalX, setAmrGoalX] = useState(0.75);
  const [amrGoalY, setAmrGoalY] = useState(0.35);
  const [amrGoalYawDeg, setAmrGoalYawDeg] = useState(0);

  const radToDeg = 180 / Math.PI;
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
    }, 2200);
  }

  function snapshotLiveJointsDeg(): Record<string, number> {
    const out: Record<string, number> = {};
    for (const j of chain.joints) {
      out[j.name] = Number(((activeJoints[j.name] ?? 0) * radToDeg).toFixed(1));
    }
    return out;
  }

  function snapshotLiveBaseDraft() {
    return {
      x: Number(activeBasePose2D.x.toFixed(2)),
      y: Number(activeBasePose2D.y.toFixed(2)),
      yawDeg: Math.round(activeBasePose2D.theta * radToDeg),
    };
  }

  function openAddPoseComposer() {
    if (atQuotaLimit) {
      setShowUpgradeNotice(true);
      setAddingPose(false);
      setEditingSlot(null);
      return;
    }
    setShowUpgradeNotice(false);
    setEditingSlot(null);
    setDraftPoseName(`Pose ${customPoses.length + 1}`);
    setDraftJointsDeg(snapshotLiveJointsDeg());
    setDraftBasePose(snapshotLiveBaseDraft());
    setAddingPose(true);
  }

  function openEditPoseComposer(pose: SavedPoseRecord) {
    setShowUpgradeNotice(false);
    setAddingPose(false);
    setEditingSlot(pose.slot);
    setDraftPoseName(pose.name);
    const nextJ: Record<string, number> = {};
    for (const j of chain.joints) {
      nextJ[j.name] = Number((pose.jointsDeg[j.name] ?? 0).toFixed(1));
    }
    setDraftJointsDeg(nextJ);
    setDraftBasePose(
      pose.basePose2D
        ? {
            x: Number(pose.basePose2D.x.toFixed(2)),
            y: Number(pose.basePose2D.y.toFixed(2)),
            yawDeg: Math.round(pose.basePose2D.theta * radToDeg),
          }
        : snapshotLiveBaseDraft(),
    );
  }

  function submitAddPose() {
    const cleanName = draftPoseName.trim() || `Pose ${customPoses.length + 1}`;
    const res = onCreateSavedPose({
      name: cleanName,
      jointsDeg: draftJointsDeg,
      ...(includeBasePose
        ? {
            basePose2D: {
              x: draftBasePose.x,
              y: draftBasePose.y,
              theta: (draftBasePose.yawDeg * Math.PI) / 180,
            },
          }
        : {}),
    });
    if (!res.ok) {
      setShowUpgradeNotice(true);
      setAddingPose(false);
      return;
    }
    setAddingPose(false);
    setShowUpgradeNotice(false);
    flashPoseFeedback(`Saved "${res.pose?.name ?? cleanName}"`);
  }

  function submitEditPose(pose: SavedPoseRecord) {
    const cleanName = draftPoseName.trim() || pose.name;
    onUpdateSavedPose(pose.slot, {
      name: cleanName,
      jointsDeg: draftJointsDeg,
      ...(includeBasePose
        ? {
            basePose2D: {
              x: draftBasePose.x,
              y: draftBasePose.y,
              theta: (draftBasePose.yawDeg * Math.PI) / 180,
            },
          }
        : {}),
    });
    setEditingSlot(null);
    flashPoseFeedback(`Updated "${cleanName}"`);
  }

  function captureLiveIntoExistingPose(pose: SavedPoseRecord) {
    const liveJoints = snapshotLiveJointsDeg();
    onUpdateSavedPose(pose.slot, {
      name: pose.name,
      jointsDeg: liveJoints,
      ...(includeBasePose ? { basePose2D: { ...activeBasePose2D } } : {}),
    });
    flashPoseFeedback(`Captured live pose → "${pose.name}"`);
  }

  const renderPoseCoordinateEditor = (mode: "create" | "edit", pose?: SavedPoseRecord) => (
    <div
      aria-label={mode === "create" ? "New saved pose form" : `Edit saved pose ${pose?.name ?? ""}`}
      className="space-y-2.5 rounded-xl border border-[#2563eb]/40 bg-blue-50/40 p-2.5"
    >
      <div className="flex items-center gap-1.5">
        <input
          type="text"
          aria-label={mode === "create" ? "New pose name" : `Edit pose name`}
          placeholder="e.g. Pick Ready, Inspect, Drop..."
          value={draftPoseName}
          maxLength={40}
          onChange={(e) => setDraftPoseName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              if (mode === "create") submitAddPose();
              else if (pose) submitEditPose(pose);
            } else if (e.key === "Escape") {
              setAddingPose(false);
              setEditingSlot(null);
            }
          }}
          className="min-w-0 flex-1 rounded-lg border border-[#d6dae0] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#111317] outline-none focus:border-[#2563eb]"
        />
        <button
          type="button"
          title="Capture current live robot angles"
          onClick={() => {
            setDraftJointsDeg(snapshotLiveJointsDeg());
            setDraftBasePose(snapshotLiveBaseDraft());
          }}
          className={studioButtonClass("secondary", "xs", "shrink-0")}
        >
          <RefreshCw className="h-3 w-3" aria-hidden="true" />
          Live
        </button>
        <button
          type="button"
          aria-label="Cancel pose editor"
          onClick={() => {
            setAddingPose(false);
            setEditingSlot(null);
          }}
          className="rounded-md p-1 text-slate-400 hover:bg-white hover:text-slate-700"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>

      {includeBasePose && (
        <div className="grid grid-cols-3 gap-1.5 font-mono text-[9.5px]">
          <label className="rounded-lg border border-[#e2e5e9] bg-white px-2 py-1">
            <span className="block text-[8.5px] text-slate-400">X (m)</span>
            <input
              type="number"
              step={0.05}
              aria-label="Pose base X"
              value={draftBasePose.x}
              onChange={(e) =>
                setDraftBasePose((p) => ({ ...p, x: Number(e.target.value) || 0 }))
              }
              className="w-full bg-transparent font-semibold text-[#111317] outline-none"
            />
          </label>
          <label className="rounded-lg border border-[#e2e5e9] bg-white px-2 py-1">
            <span className="block text-[8.5px] text-slate-400">Y (m)</span>
            <input
              type="number"
              step={0.05}
              aria-label="Pose base Y"
              value={draftBasePose.y}
              onChange={(e) =>
                setDraftBasePose((p) => ({ ...p, y: Number(e.target.value) || 0 }))
              }
              className="w-full bg-transparent font-semibold text-[#111317] outline-none"
            />
          </label>
          <label className="rounded-lg border border-[#e2e5e9] bg-white px-2 py-1">
            <span className="block text-[8.5px] text-slate-400">Yaw°</span>
            <input
              type="number"
              step={5}
              aria-label="Pose base Yaw"
              value={draftBasePose.yawDeg}
              onChange={(e) =>
                setDraftBasePose((p) => ({ ...p, yawDeg: Number(e.target.value) || 0 }))
              }
              className="w-full bg-transparent font-semibold text-[#111317] outline-none"
            />
          </label>
        </div>
      )}

      {archetype !== "amr_diff" && chain.joints.length > 0 && (
        <div className="grid grid-cols-3 gap-1 font-mono text-[9.5px]">
          {chain.joints.map((j) => (
            <label
              key={j.name}
              className="rounded-lg border border-[#e2e5e9] bg-white px-1.5 py-1"
            >
              <span className="block truncate text-[8.5px] text-slate-400">{j.name}</span>
              <input
                type="number"
                step={1}
                aria-label={`Pose angle ${j.name}`}
                value={draftJointsDeg[j.name] ?? 0}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setDraftJointsDeg((prev) => ({
                    ...prev,
                    [j.name]: Number.isFinite(val) ? val : 0,
                  }));
                }}
                className="w-full bg-transparent font-semibold text-[#111317] tabular-nums outline-none"
              />
            </label>
          ))}
        </div>
      )}

      <div className="flex items-center justify-between gap-2 pt-0.5">
        <span className="font-mono text-[9px] text-slate-500">
          2-way synced with Python SDK
        </span>
        <button
          type="button"
          aria-label={mode === "create" ? "Confirm save new pose" : "Confirm update pose"}
          onClick={() => {
            if (mode === "create") submitAddPose();
            else if (pose) submitEditPose(pose);
          }}
          className={studioButtonClass("primary", "xs", "font-semibold")}
        >
          <Save className="h-3 w-3" aria-hidden="true" />
          {mode === "create" ? "Save Pose" : "Update Pose"}
        </button>
      </div>
    </div>
  );

  const renderSavedPosesCard = (compactHint?: boolean) => (
    <div
      aria-label="Saved robot poses"
      className={studioCardClass(false, "space-y-2.5 p-3")}
    >
      {/* Card Header + Plan Quota Pill + Add Button */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <Bookmark className="h-3.5 w-3.5 shrink-0 text-[#2563eb]" aria-hidden="true" />
          <span className="font-mono text-[9.5px] font-semibold tracking-wider text-slate-600 uppercase">
            Saved Poses
          </span>
          <span
            aria-label="Saved poses plan quota"
            className={`rounded-full border px-1.5 py-0.5 font-mono text-[9px] font-semibold ${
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
        <button
          type="button"
          aria-label="Add new saved pose"
          onClick={openAddPoseComposer}
          className={studioButtonClass(atQuotaLimit ? "secondary" : "primary", "xs", "font-semibold")}
        >
          <Plus className="h-3 w-3" aria-hidden="true" />
          Save Pose
        </button>
      </div>

      {/* Pro Upgrade Prompt when Free user hits 3 custom pose cap */}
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
                Delete or edit an existing pose, or upgrade to{" "}
                <strong className="font-semibold">Pro</strong> for unlimited saved poses per robot.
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

      {/* Inline Add New Pose Composer */}
      {addingPose && renderPoseCoordinateEditor("create")}

      {/* Pose List: Always Built-In Zero + User's Custom Poses (Zero Filler Slots!) */}
      <div className="space-y-1.5">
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
                setTimeout(() => setCopiedPoseSlot((c) => (c === builtinZeroPose.slot ? null : c)), 1400);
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

        {customPoses.length === 0 && !addingPose ? (
          <div className="rounded-xl border border-dashed border-[#d6dae0] bg-[#fafafa]/70 px-3 py-2.5 text-center">
            <p className="text-[11px] font-medium text-slate-600">No custom poses saved yet</p>
            <p className="mt-0.5 text-[10px] text-slate-400">
              Jog the robot or click <strong className="font-semibold text-[#111317]">+ Save Pose</strong>{" "}
              to bookmark positions for Studio &amp; Python.
            </p>
          </div>
        ) : (
          customPoses.map((pose) => {
            const isEditing = editingSlot === pose.slot;
            const isActive = activePoseSlot === pose.slot;
            if (isEditing) {
              return <div key={pose.slot}>{renderPoseCoordinateEditor("edit", pose)}</div>;
            }
            const previewText = pose.basePose2D
              ? `(${pose.basePose2D.x.toFixed(2)}, ${pose.basePose2D.y.toFixed(2)}) m · ${Math.round(pose.basePose2D.theta * radToDeg)}°`
              : chain.joints
                  .slice(0, 5)
                  .map((j) => `${Math.round(pose.jointsDeg[j.name] ?? 0)}°`)
                  .join(" · ");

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
                    title="Capture current live pose into this bookmark"
                    onClick={() => captureLiveIntoExistingPose(pose)}
                    className="rounded-md p-1 text-slate-400 transition-colors hover:bg-blue-50 hover:text-[#2563eb]"
                  >
                    <RefreshCw className="h-3 w-3" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Edit pose ${pose.name}`}
                    title="Rename or edit angles"
                    onClick={() => openEditPoseComposer(pose)}
                    className="rounded-md p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-[#111317]"
                  >
                    <Pencil className="h-3 w-3" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Copy Python call for ${pose.name}`}
                    title={`Copy await cell.go_to_pose("${pose.name}")`}
                    onClick={() => {
                      void navigator.clipboard?.writeText(`await cell.go_to_pose("${pose.name}")`);
                      setCopiedPoseSlot(pose.slot);
                      setTimeout(() => setCopiedPoseSlot((c) => (c === pose.slot ? null : c)), 1400);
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

      {/* Live Confirmation Feedback or Compact Python SDK Hint */}
      {poseFeedback ? (
        <p
          role="status"
          aria-label="Saved pose status"
          className="flex items-center gap-1 font-mono text-[9.5px] font-semibold text-emerald-700"
        >
          <Check className="h-3 w-3" aria-hidden="true" />
          {poseFeedback}
        </p>
      ) : (
        !compactHint && (
          <p className="font-mono text-[9.5px] text-slate-400">
            Python:{" "}
            <code className="text-slate-600">
              await cell.go_to_pose(&quot;{customPoses[0]?.name ?? "Zero"}&quot;)
            </code>
          </p>
        )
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
                  {liveExternalState?.environment_obstacle_count
                    ? ` · ${liveExternalState.environment_obstacle_count} obstacle${liveExternalState.environment_obstacle_count === 1 ? "" : "s"} synced`
                    : ""}
                </p>
                {liveExternalState?.last_source === "python_sdk" &&
                liveExternalState.last_command ? (
                  <div
                    aria-label="Active Python step indicator"
                    className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-white/90 px-2 py-1 font-mono text-[10px]"
                  >
                    <span className="truncate font-semibold text-emerald-800">
                      ▶ {liveExternalState.last_command}
                    </span>
                    <span className="shrink-0 text-[9px] text-emerald-600">
                      rev {liveExternalState.revision}
                    </span>
                  </div>
                ) : (
                  <p className="text-[11px] leading-relaxed text-emerald-900/90">
                    Scripts running in your IDE drive this 3D stage in real time.
                  </p>
                )}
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
                aria-label="Reset scene and return to Zero"
                title="Clear SDK world objects, clear motion trail, and return to Zero"
                onClick={onResetScene}
                className={studioButtonClass("secondary", "xs", "flex-1")}
              >
                <RotateCcw className="h-3 w-3" aria-hidden="true" />
                Reset Scene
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

            {/* Saved Poses (Built-in Zero + Free 3 / Pro Unlimited Custom Poses) */}
            {renderSavedPosesCard(false)}

            {/* Live Joint / Base Telemetry Table + 1-Click Teach-to-Code + Joint Limit Bars */}
            <div aria-label="Live robot telemetry" className={studioCardClass(false, "overflow-hidden")}>
              <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-[#eceef1] bg-[#fafafa] px-3 py-2">
                <div className="flex items-center gap-1.5">
                  <span className="font-mono text-[9.5px] font-semibold tracking-wider text-slate-500 uppercase">
                    Live Telemetry
                  </span>
                  <span className="font-mono text-[9px] text-slate-400">
                    {liveExternalState ? `rev ${liveExternalState.revision}` : activeTargetFrameId}
                  </span>
                </div>
                <div className="flex items-center gap-1">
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
                    const rad = activeJoints[j.name] ?? 0;
                    const deg = rad * radToDeg;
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
                        <div className="flex items-center justify-between">
                          <span className="text-slate-600">{j.name}</span>
                          <span className={`font-semibold tabular-nums ${valColor}`}>
                            {deg.toFixed(1)}°
                          </span>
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

            {/* Incoming IDE Command Stream + Observe Bridge */}
            <div
              aria-label="Live IDE command stream"
              className={studioCardClass(false, "overflow-hidden")}
            >
              <div className="flex items-center justify-between border-b border-[#eceef1] bg-[#fafafa] px-3 py-2">
                <span className="inline-flex items-center gap-1.5 font-mono text-[9.5px] font-semibold tracking-wider text-slate-500 uppercase">
                  <Activity className="h-3 w-3 text-[#2563eb]" aria-hidden="true" />
                  IDE Command Stream
                </span>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-[9.5px] text-slate-400">
                    {liveEvents.length} event{liveEvents.length === 1 ? "" : "s"}
                  </span>
                  {liveEvents.length > 0 && (
                    <button
                      type="button"
                      aria-label="Clear IDE command stream"
                      onClick={onClearLiveEvents}
                      className="font-mono text-[9.5px] font-medium text-slate-400 hover:text-[#111317]"
                    >
                      Clear
                    </button>
                  )}
                </div>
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
              {onOpenObserve && (
                <div className="flex items-center justify-between gap-2 border-t border-[#eceef1] bg-[#fafafa] px-3 py-2">
                  <span className="font-mono text-[9.5px] text-slate-500">
                    {liveExternalState?.recorded_run_count
                      ? `${liveExternalState.recorded_run_count} recorded run${liveExternalState.recorded_run_count === 1 ? "" : "s"}`
                      : "Program runs auto-record to Observe"}
                  </span>
                  <button
                    type="button"
                    aria-label="Open live runs in Observe"
                    onClick={onOpenObserve}
                    className="inline-flex items-center gap-1 font-mono text-[10px] font-semibold text-[#2563eb] hover:underline"
                  >
                    Open in Observe
                    <ArrowRight className="h-3 w-3" aria-hidden="true" />
                  </button>
                </div>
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

            {/* Smart Routines (No duplicate Quick Poses — Saved Poses card above is the single source of truth!) */}
            <div className={studioCardClass(false, "flex items-center justify-between gap-2 p-2.5")}>
              <div className="min-w-0">
                <span className="block font-mono text-[9.5px] font-semibold tracking-wider text-slate-500 uppercase">
                  Smart Routines
                </span>
                <span className="block truncate text-[10.5px] text-slate-500">
                  1-click test sequences calibrated for this robot
                </span>
              </div>
              <div className="relative shrink-0">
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
