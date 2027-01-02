import { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BarChart3,
  CheckCircle2,
  Clock,
  Download,
  History,
  Layers,
  Loader2,
  Navigation,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  SkipBack,
  SkipForward,
  Terminal,
} from "lucide-react";
import type {
  LibraryDesignDetail,
  LiveWorldObject,
  ReplayRunSummary,
  ReplayTimeline,
  ReplayTimelineFrame,
} from "@hiyelx/api-client";
import type { RobotConfig } from "@hiyelx/config-engine";
import {
  buildKinematicChainFromRobotConfig,
  extractKinematicGroupsFromRobotConfig,
  getChainMaxReachM,
  getDefaultJointPositions,
  resolveChainArchetype,
  resolveMachineFrameTree,
  solveFk,
  type JointPositions,
  type Pose2D,
} from "@hiyelx/kinematics-engine";
import type { StructuredLogRecord } from "@hiyelx/telemetry";
import { studioButtonClass, studioCardClass } from "@hiyelx/ui";
import { resolveRobotDesignForConfig } from "../configuration/designCatalogStore.ts";
import {
  evaluateDynamicWorld,
  getSceneZones,
  type SharedSimulationScene,
} from "../simulation/sceneTypes.ts";
import {
  WebGLRobotStage,
  type StageCameraPreset,
} from "../simulation/WebGLRobotStage.tsx";
import { StageViewportToolbar } from "../simulation/StageViewportToolbar.tsx";
import { useStudioUiStore } from "../shell/uiStore.ts";

const SPEED_OPTIONS = [0.25, 0.5, 1.0, 2.0] as const;
type RunFilterKind = "all" | "faults" | "passed";
type ReplayRightTab = "logs" | "telemetry" | "summary";
type LogKindFilter = "all" | "steps" | "errors";

const REPLAY_JOINT_COLORS = [
  "#38bdf8",
  "#34d399",
  "#fbbf24",
  "#a78bfa",
  "#fb7185",
  "#22d3ee",
  "#818cf8",
  "#a3e635",
] as const;

function formatDurationMs(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return "0 ms";
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

function formatRunClockTime(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

function isMilestoneEvent(eventType: string): boolean {
  return (
    eventType === "program_start" ||
    eventType === "program_step" ||
    eventType === "program_finish"
  );
}

function normalizeToken(value: string | null | undefined): string {
  return (value ?? "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

/**
 * Returns true ONLY when a recorded run belongs to the currently open machine.
 * Never leaks other machines' runs or unrelated demo sessions into this machine's Replay.
 * When `allowLocalDefault` is true (local loopback StudioHost), runs started before the browser
 * synced a specific machine slug (`machine_id === "local-machine"`) are also associated cleanly.
 */
export function runBelongsToMachine(
  run: ReplayRunSummary,
  identifiers: readonly (string | null | undefined)[],
  allowLocalDefault = false,
): boolean {
  const validTokens = identifiers
    .map((id) => normalizeToken(id))
    .filter((tok) => tok.length >= 2);
  if (validTokens.length === 0) return true;

  const runMachineTok = normalizeToken(run.machine_id);
  if (runMachineTok) {
    if (allowLocalDefault && runMachineTok === "local-machine") {
      return true;
    }
    return validTokens.some(
      (tok) => runMachineTok === tok || runMachineTok.includes(tok) || tok.includes(runMachineTok),
    );
  }
  const sessionTok = normalizeToken(run.session_id);
  if (!sessionTok) return false;
  return validTokens.some(
    (tok) => sessionTok === tok || sessionTok.includes(tok) || tok.includes(sessionTok),
  );
}

function resolveFrameJoints(
  frame: ReplayTimelineFrame | null,
  chainJointNames: readonly string[],
  fallback: JointPositions,
): JointPositions {
  const recorded = frame?.joint_positions_rad;
  if (!recorded) return fallback;
  const values = Object.values(recorded);
  const out: Record<string, number> = {};
  chainJointNames.forEach((name, idx) => {
    const byName = recorded[name];
    const byIndex = values[idx];
    const raw = byName !== undefined ? byName : byIndex;
    out[name] = typeof raw === "number" && Number.isFinite(raw) ? raw : (fallback[name] ?? 0);
  });
  return out;
}

export function ReplayTimelineView({
  machineId,
  machineProjectId,
  machineSlug,
  machineName,
  robotConfig = null,
  customDesigns = [],
  sharedScene,
  connectedOrigin,
  liveRuns,
  liveTimeline,
  localTimelines = [],
  initialSelectedRunId = null,
  isLoadingTimeline = false,
  timelineError = null,
  onSelectRun,
  onRefreshRuns,
  onCorrelateFault,
  onOpenOperate,
}: {
  readonly machineId?: string;
  readonly machineProjectId?: string;
  readonly machineSlug?: string;
  readonly machineName?: string;
  readonly robotConfig?: RobotConfig | null;
  readonly customDesigns?: readonly LibraryDesignDetail[];
  readonly sharedScene?: SharedSimulationScene;
  readonly connectedOrigin: string | null;
  readonly liveRuns: readonly ReplayRunSummary[];
  readonly liveTimeline: ReplayTimeline | null;
  readonly localTimelines?: readonly ReplayTimeline[];
  readonly initialSelectedRunId?: string | null;
  readonly isLoadingTimeline?: boolean;
  readonly timelineError?: string | null;
  readonly onSelectRun: (runId: string) => void;
  readonly onRefreshRuns: () => void;
  readonly onCorrelateFault: (record: StructuredLogRecord) => void;
  readonly onOpenOperate?: () => void;
}) {
  const displayMachineName = machineName || robotConfig?.robot.name || "This Machine";
  const allowLocalDefault = connectedOrigin !== null;
  const machineTokens = useMemo(
    () => [
      machineId,
      machineProjectId,
      machineSlug,
      robotConfig?.robot.id,
      robotConfig?.robot.name,
      machineName,
    ],
    [machineId, machineProjectId, machineSlug, robotConfig?.robot.id, robotConfig?.robot.name, machineName],
  );

  // Strict machine scoping: show ONLY runs belonging to the active machine (zero foreign/sample runs)
  const machineRuns = useMemo<readonly ReplayRunSummary[]>(() => {
    const seen = new Set<string>();
    const combined: ReplayRunSummary[] = [];
    for (const run of liveRuns) {
      if (!runBelongsToMachine(run, machineTokens, allowLocalDefault)) continue;
      if (seen.has(run.run_id)) continue;
      seen.add(run.run_id);
      combined.push(run);
    }
    for (const tl of localTimelines) {
      if (!runBelongsToMachine(tl.run, machineTokens, false)) continue;
      if (seen.has(tl.run.run_id)) continue;
      seen.add(tl.run.run_id);
      combined.push(tl.run);
    }
    return combined;
  }, [liveRuns, localTimelines, machineTokens, allowLocalDefault]);

  const [runFilter, setRunFilter] = useState<RunFilterKind>("all");
  const [runQuery, setRunQuery] = useState("");
  const [selectedRunId, setSelectedRunId] = useState<string>(
    () =>
      (initialSelectedRunId && machineRuns.some((r) => r.run_id === initialSelectedRunId)
        ? initialSelectedRunId
        : machineRuns[0]?.run_id) ?? "",
  );
  const [frameIndex, setFrameIndex] = useState<number>(0);
  const [playing, setPlaying] = useState<boolean>(false);
  const [speedMult, setSpeedMult] = useState<(typeof SPEED_OPTIONS)[number]>(1.0);
  const stageTheme = useStudioUiStore((state) => state.stageTheme);
  const toggleStageTheme = useStudioUiStore((state) => state.toggleStageTheme);
  const [cameraPreset, setCameraPreset] = useState<StageCameraPreset>("iso");
  const [rightTab, setRightTab] = useState<ReplayRightTab>("logs");
  const [logKindFilter, setLogKindFilter] = useState<LogKindFilter>("all");
  const [logQuery, setLogQuery] = useState("");
  const autoFetchedRunIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!initialSelectedRunId) return;
    if (machineRuns.some((r) => r.run_id === initialSelectedRunId)) {
      setSelectedRunId(initialSelectedRunId);
      setFrameIndex(0);
      setPlaying(false);
    }
  }, [initialSelectedRunId, machineRuns]);

  // Resolve 3D robot kinematics for real 3D scene replay
  const resolvedDesign = useMemo(
    () => resolveRobotDesignForConfig(robotConfig, customDesigns),
    [robotConfig, customDesigns],
  );
  const robotGroups = useMemo(
    () => extractKinematicGroupsFromRobotConfig(robotConfig, resolvedDesign),
    [robotConfig, resolvedDesign],
  );
  const chain = useMemo(() => {
    if (robotGroups.length > 1) return robotGroups[0]!.chain;
    return buildKinematicChainFromRobotConfig(robotConfig, resolvedDesign);
  }, [robotGroups, robotConfig, resolvedDesign]);
  const archetype = useMemo(() => (chain ? resolveChainArchetype(chain) : "arm"), [chain]);
  const maxReachM = useMemo(() => (chain ? getChainMaxReachM(chain) : 0.85), [chain]);
  const defaultJoints = useMemo(
    () => (chain ? getDefaultJointPositions(chain) : {}),
    [chain],
  );

  const faultRunCount = useMemo(
    () => machineRuns.filter((r) => r.result !== null && r.result !== "completed").length,
    [machineRuns],
  );

  const filteredRuns = useMemo(() => {
    const q = runQuery.trim().toLowerCase();
    return machineRuns.filter((run) => {
      const isFault = run.result !== null && run.result !== "completed";
      if (runFilter === "faults" && !isFault) return false;
      if (runFilter === "passed" && isFault) return false;
      if (q) {
        const hay = `${run.session_id} ${run.run_id} ${run.result ?? ""} ${run.stop_reason ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [machineRuns, runFilter, runQuery]);

  // Keep selectedRunId synchronized with this machine's runs
  useEffect(() => {
    if (machineRuns.length === 0) {
      if (selectedRunId !== "") {
        setSelectedRunId("");
        setFrameIndex(0);
        setPlaying(false);
      }
      return;
    }
    if (!machineRuns.some((item) => item.run_id === selectedRunId)) {
      const firstId = machineRuns[0]!.run_id;
      setSelectedRunId(firstId);
      setFrameIndex(0);
      setPlaying(false);
      if (liveRuns.some((r) => r.run_id === firstId)) {
        onSelectRun(firstId);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [machineRuns, selectedRunId]);

  const activeTimeline: ReplayTimeline | null = useMemo(() => {
    if (!selectedRunId) return null;
    if (liveTimeline !== null && liveTimeline.run.run_id === selectedRunId) {
      return liveTimeline;
    }
    return localTimelines.find((tl) => tl.run.run_id === selectedRunId) ?? null;
  }, [liveTimeline, localTimelines, selectedRunId]);

  // Automatically hydrate the selected live run timeline when runs list updates before timeline loads
  useEffect(() => {
    if (!selectedRunId) {
      autoFetchedRunIdRef.current = null;
      return;
    }
    if (activeTimeline !== null) {
      autoFetchedRunIdRef.current = selectedRunId;
      return;
    }
    if (isLoadingTimeline || timelineError) return;
    if (
      liveRuns.some((r) => r.run_id === selectedRunId) &&
      autoFetchedRunIdRef.current !== selectedRunId
    ) {
      autoFetchedRunIdRef.current = selectedRunId;
      onSelectRun(selectedRunId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedRunId, activeTimeline, liveRuns, isLoadingTimeline, timelineError]);

  const frames = activeTimeline?.frames ?? [];
  const safeIndex = Math.min(Math.max(0, frameIndex), Math.max(0, frames.length - 1));
  const currentFrame = frames[safeIndex] ?? null;

  // Compute live 3D pose, gripper, base & world objects for the active replay frame
  const activeJoints = useMemo<JointPositions>(() => {
    if (!chain) return {};
    return resolveFrameJoints(
      currentFrame,
      chain.joints.map((j) => j.name),
      defaultJoints,
    );
  }, [chain, currentFrame, defaultJoints]);

  const activeGripperM =
    currentFrame?.gripper_aperture_m ?? chain?.gripper?.maxApertureM ?? 0.06;
  const activeBasePose2D: Pose2D | null = useMemo(() => {
    if (archetype !== "amr_diff" && archetype !== "mobile_manipulator") return null;
    if (currentFrame?.base_pose_2d) {
      return {
        x: currentFrame.base_pose_2d.x,
        y: currentFrame.base_pose_2d.y,
        theta: currentFrame.base_pose_2d.theta,
      };
    }
    return { x: 0, y: 0, theta: 0 };
  }, [archetype, currentFrame]);

  const recordedWorldObjects = useMemo<readonly LiveWorldObject[]>(
    () => currentFrame?.world_objects ?? [],
    [currentFrame],
  );

  const frameTree = useMemo(
    () =>
      chain
        ? resolveMachineFrameTree(robotConfig, chain, activeJoints, activeBasePose2D)
        : null,
    [robotConfig, chain, activeJoints, activeBasePose2D],
  );
  const activeTcp = useMemo(() => {
    if (!chain) return null;
    const fk = solveFk(chain, activeJoints);
    if (archetype === "mobile_manipulator" && activeBasePose2D) {
      const c = Math.cos(activeBasePose2D.theta);
      const s = Math.sin(activeBasePose2D.theta);
      return {
        ...fk,
        x: activeBasePose2D.x + c * fk.x - s * fk.y,
        y: activeBasePose2D.y + s * fk.x + c * fk.y,
        yaw: fk.yaw + activeBasePose2D.theta,
      };
    }
    return fk;
  }, [chain, activeJoints, archetype, activeBasePose2D]);

  const sceneZones = useMemo(
    () => (sharedScene ? getSceneZones(sharedScene) : []),
    [sharedScene],
  );
  const visibleSceneWorkpieces = useMemo(() => {
    if (!sharedScene) return [];
    const evalWorld = evaluateDynamicWorld(0, sharedScene);
    if (recordedWorldObjects.length === 0) return evalWorld.workpieces;
    const liveIds = new Set(recordedWorldObjects.map((o) => o.id));
    return evalWorld.workpieces.filter((wp) => !liveIds.has(wp.spec.id));
  }, [sharedScene, recordedWorldObjects]);
  const sceneConveyors = useMemo(
    () => (sharedScene ? evaluateDynamicWorld(0, sharedScene).conveyors : []),
    [sharedScene],
  );

  // Playback timer
  useEffect(() => {
    if (!playing || frames.length <= 1) return;
    const intervalMs = Math.max(40, Math.round(220 / speedMult));
    const timer = window.setInterval(() => {
      setFrameIndex((prev) => {
        if (prev >= frames.length - 1) {
          setPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [frames.length, playing, speedMult]);

  function handleSelectRun(runId: string) {
    setSelectedRunId(runId);
    setFrameIndex(0);
    setPlaying(false);
    if (liveRuns.some((r) => r.run_id === runId)) {
      onSelectRun(runId);
    }
  }

  function handleJumpToFault() {
    const faultIdx = frames.findIndex(
      (f, idx) => idx > safeIndex && (f.fault_code !== null || f.severity === "error"),
    );
    if (faultIdx !== -1) {
      setFrameIndex(faultIdx);
      setPlaying(false);
      return;
    }
    const firstFault = frames.findIndex((f) => f.fault_code !== null || f.severity === "error");
    if (firstFault !== -1) {
      setFrameIndex(firstFault);
      setPlaying(false);
    }
  }

  // Keyboard shortcuts: Space (Play/Pause), Left/Right (Step), F (Jump to Fault)
  const keyActionsRef = useRef({
    togglePlay: () => {},
    stepBack: () => {},
    stepForward: () => {},
    jumpFault: () => {},
  });
  keyActionsRef.current = {
    togglePlay: () => {
      if (frames.length <= 1) return;
      if (safeIndex >= frames.length - 1) setFrameIndex(0);
      setPlaying((p) => !p);
    },
    stepBack: () => {
      setPlaying(false);
      setFrameIndex((i) => Math.max(0, i - 1));
    },
    stepForward: () => {
      setPlaying(false);
      setFrameIndex((i) => Math.min(Math.max(0, frames.length - 1), i + 1));
    },
    jumpFault: handleJumpToFault,
  };

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (
        t &&
        (t.tagName === "INPUT" ||
          t.tagName === "TEXTAREA" ||
          t.tagName === "SELECT" ||
          t.isContentEditable)
      ) {
        return;
      }
      if (e.code === "Space" || e.key === " ") {
        e.preventDefault();
        keyActionsRef.current.togglePlay();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        keyActionsRef.current.stepBack();
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        keyActionsRef.current.stepForward();
      } else if (e.key === "f" || e.key === "F") {
        keyActionsRef.current.jumpFault();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  function handleCycleSpeed() {
    const idx = SPEED_OPTIONS.indexOf(speedMult);
    setSpeedMult(SPEED_OPTIONS[(idx + 1) % SPEED_OPTIONS.length]!);
  }

  function handleSendCurrentToMonitorLogs() {
    if (!currentFrame || !activeTimeline) return;
    onCorrelateFault({
      schema_version: "1",
      sequence_number: Math.max(1, currentFrame.sequence),
      timestamp_utc: currentFrame.recorded_at,
      level: currentFrame.severity === "error" ? "ERROR" : "WARNING",
      source: currentFrame.resource_identity ?? `replay.${activeTimeline.run.session_id}`,
      correlation_id: `replay-${activeTimeline.run.run_id.slice(0, 8)}-seq-${currentFrame.sequence}`,
      fault_code: currentFrame.fault_code,
      message: currentFrame.summary,
    });
  }

  function handleExportRunJson() {
    if (!activeTimeline) return;
    if (typeof window === "undefined" || typeof URL.createObjectURL !== "function") return;
    const blob = new Blob([JSON.stringify(activeTimeline, null, 2)], {
      type: "application/json;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `hiyelx_replay_${activeTimeline.run.session_id}_${activeTimeline.run.run_id.slice(0, 8)}.json`;
    link.click();
    URL.revokeObjectURL(url);
  }

  const filteredLogFrames = useMemo(() => {
    const q = logQuery.trim().toLowerCase();
    return frames
      .map((frame, idx) => ({ frame, idx }))
      .filter(({ frame }) => {
        if (logKindFilter === "errors" && frame.fault_code === null && frame.severity !== "error") {
          return false;
        }
        if (
          logKindFilter === "steps" &&
          !isMilestoneEvent(frame.event_type) &&
          frame.fault_code === null &&
          frame.severity !== "error"
        ) {
          return false;
        }
        if (q) {
          const hay = `${frame.summary} ${frame.event_type} ${frame.fault_code ?? ""} ${frame.resource_identity ?? ""}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
  }, [frames, logKindFilter, logQuery]);

  // Synchronized multi-joint trajectory series across the full run (for interactive SVG waveform)
  const runJointWaveforms = useMemo(() => {
    if (!chain || frames.length < 2) return null;
    const jointNames = chain.joints.slice(0, 6).map((j) => j.name);
    let minDeg = Number.POSITIVE_INFINITY;
    let maxDeg = Number.NEGATIVE_INFINITY;
    const series = jointNames.map((name, idx) => {
      const degValues = frames.map((frame) => {
        const resolved = resolveFrameJoints(frame, jointNames, defaultJoints);
        const deg = (resolved[name] ?? 0) * (180 / Math.PI);
        if (deg < minDeg) minDeg = deg;
        if (deg > maxDeg) maxDeg = deg;
        return deg;
      });
      return {
        name,
        color: REPLAY_JOINT_COLORS[idx % REPLAY_JOINT_COLORS.length]!,
        degValues,
      };
    });
    if (!Number.isFinite(minDeg) || !Number.isFinite(maxDeg)) return null;
    if (Math.abs(maxDeg - minDeg) < 2) {
      minDeg -= 10;
      maxDeg += 10;
    }
    return { series, minDeg, maxDeg };
  }, [chain, frames, defaultJoints]);

  // Step-by-step execution audit entries extracted from lifecycle milestones & faults
  const auditSteps = useMemo(() => {
    const milestones: Array<{
      readonly frameIdx: number;
      readonly sequence: number;
      readonly eventType: string;
      readonly summary: string;
      readonly offsetMs: number;
      readonly deltaMs: number;
      readonly outcome: string;
      readonly faultCode: string | null;
    }> = [];
    let prevMs = 0;
    frames.forEach((frame, idx) => {
      const isStep =
        isMilestoneEvent(frame.event_type) ||
        frame.fault_code !== null ||
        frame.severity === "error";
      if (!isStep) return;
      milestones.push({
        frameIdx: idx,
        sequence: frame.sequence,
        eventType: frame.event_type,
        summary: frame.summary,
        offsetMs: frame.offset_ms,
        deltaMs: Math.max(0, frame.offset_ms - prevMs),
        outcome: frame.outcome,
        faultCode: frame.fault_code,
      });
      prevMs = frame.offset_ms;
    });
    return milestones;
  }, [frames]);

  const totalDurationMs = activeTimeline?.total_duration_ms ?? 0;
  const radToDeg = 180 / Math.PI;
  const isFaultFrame = Boolean(
    currentFrame && (currentFrame.fault_code !== null || currentFrame.severity === "error"),
  );
  const selectedRunSummary = useMemo(
    () => machineRuns.find((r) => r.run_id === selectedRunId) ?? null,
    [machineRuns, selectedRunId],
  );

  return (
    <section
      aria-label="History SQLite Replay Timeline Player"
      className="flex min-h-0 flex-1 overflow-hidden bg-[#f4f5f6] text-xs text-[#111317]"
    >
      {/* =================================================================
          LEFT COLUMN: HIYELX MACHINE RUNS DIRECTORY
          ================================================================= */}
      <aside
        aria-label="Persisted runtime runs"
        className="flex min-h-0 w-[272px] shrink-0 flex-col overflow-hidden border-r border-[#e2e5e9] bg-white"
      >
        <div className="shrink-0 space-y-2 border-b border-slate-800 bg-[#0b0f17] p-3 text-white">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1.5">
              <History className="h-3.5 w-3.5 shrink-0 text-sky-400" aria-hidden="true" />
              <span className="truncate font-mono text-[9.5px] font-semibold tracking-wider text-slate-200 uppercase">
                Machine Runs
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <span className="rounded-full border border-slate-700 bg-slate-800 px-1.5 py-0.2 font-mono text-[9px] font-semibold text-sky-300 tabular-nums">
                {machineRuns.length}
              </span>
              {connectedOrigin && (
                <button
                  type="button"
                  aria-label="Refresh recorded runs"
                  title="Refresh runs from StudioHost"
                  onClick={onRefreshRuns}
                  className="rounded-md p-1 text-slate-400 transition hover:bg-slate-800 hover:text-white"
                >
                  <RefreshCw className="h-3 w-3" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>

          <p className="truncate font-mono text-[9.5px] text-slate-400" title={displayMachineName}>
            Scoped to: <strong className="font-semibold text-white">{displayMachineName}</strong>
          </p>

          <div className="relative">
            <Search
              className="pointer-events-none absolute top-2 left-2.5 h-3 w-3 text-slate-500"
              aria-hidden="true"
            />
            <input
              type="text"
              aria-label="Search recorded runs"
              placeholder="Search runs..."
              value={runQuery}
              onChange={(e) => setRunQuery(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-[#0f1624] py-1 pr-2 pl-7 font-mono text-[10px] text-white outline-none placeholder:text-slate-500 focus:border-[#2563eb]"
            />
          </div>

          <div role="group" aria-label="Filter recorded runs" className="flex items-center gap-1">
            {(
              [
                { id: "all" as const, label: `All (${machineRuns.length})` },
                { id: "faults" as const, label: `Faults (${faultRunCount})` },
                { id: "passed" as const, label: `OK (${machineRuns.length - faultRunCount})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                aria-pressed={runFilter === tab.id}
                onClick={() => setRunFilter(tab.id)}
                className={`flex-1 rounded-md px-1.5 py-0.5 font-mono text-[9px] font-semibold transition ${
                  runFilter === tab.id
                    ? tab.id === "faults" && faultRunCount > 0
                      ? "bg-rose-600 text-white"
                      : "bg-[#2563eb] text-white"
                    : "bg-slate-800/80 text-slate-400 hover:bg-slate-700 hover:text-white"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2.5">
          {filteredRuns.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#d6dae0] bg-[#fafafa] p-4 text-center">
              <p className="text-[11px] font-semibold text-slate-700">
                {machineRuns.length === 0 ? "No runs recorded yet" : "No runs match filter"}
              </p>
              <p className="mt-1 text-[10px] leading-relaxed text-slate-400">
                {machineRuns.length === 0
                  ? `Only runs executed on ${displayMachineName} appear here.`
                  : "Clear the search or switch filter."}
              </p>
            </div>
          ) : (
            <div className="space-y-1.5">
              {filteredRuns.map((run) => {
                const selected = run.run_id === selectedRunId;
                const isRunning = run.result === "running" || run.ended_at === null;
                const isFault = !isRunning && run.result !== null && run.result !== "completed";
                const clockStr = formatRunClockTime(run.started_at);
                return (
                  <button
                    key={run.run_id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => handleSelectRun(run.run_id)}
                    className={`flex w-full flex-col gap-1.5 rounded-xl border p-2.5 text-left transition ${
                      selected
                        ? "border-[#2563eb] bg-blue-50/55 ring-2 ring-[#2563eb]/12"
                        : "border-[#e2e5e9] bg-white hover:border-slate-300 hover:bg-[#fafafa]"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="truncate text-[11px] font-semibold text-[#111317]">
                        {run.session_id}
                      </span>
                      <span
                        className={`shrink-0 rounded-full border px-1.5 py-0.2 font-mono text-[8.5px] font-semibold ${
                          isRunning
                            ? "border-sky-200 bg-sky-50 text-sky-700"
                            : isFault
                              ? "border-rose-200 bg-rose-50 text-rose-700"
                              : "border-emerald-200 bg-emerald-50 text-emerald-700"
                        }`}
                      >
                        {isRunning
                          ? "live"
                          : run.result === "completed"
                            ? "passed"
                            : run.result === "runtime_failed"
                              ? "fault"
                              : run.result ?? "active"}
                      </span>
                    </div>
                    <div className="flex items-center justify-between font-mono text-[9px] text-slate-500 tabular-nums">
                      <span className="inline-flex items-center gap-1">
                        <span
                          className={`rounded px-1 py-0.2 text-[8px] font-semibold ${
                            run.platform === "studio"
                              ? "bg-blue-50 text-[#1d4ed8]"
                              : "bg-[#111317] text-sky-300"
                          }`}
                        >
                          {run.platform === "studio" ? "Operate" : "IDE SDK"}
                        </span>
                        <span>{clockStr || run.run_id.slice(0, 8)}</span>
                      </span>
                      <span>
                        {run.event_count}f · {formatDurationMs(run.duration_ms)}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </aside>

      {/* =================================================================
          CENTER STAGE: REAL 3D SCENE REPLAY + TIMELINE SCRUBBER
          ================================================================= */}
      <div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        {/* Top Floating 3D Replay Controls */}
        <div className="pointer-events-none absolute top-3 right-3 left-3 z-10 flex flex-wrap items-center justify-between gap-2">
          <div className="pointer-events-auto flex flex-wrap items-center gap-2 rounded-xl border border-[#d6dae0] bg-white/95 px-3 py-1.5 shadow-xs backdrop-blur-md">
            <span className="font-semibold text-[#111317]">
              {activeTimeline ? activeTimeline.run.session_id : displayMachineName}
            </span>
            {currentFrame ? (
              <>
                <span className="text-slate-300">·</span>
                <span className="font-mono text-[10px] font-semibold text-[#2563eb] tabular-nums">
                  seq #{currentFrame.sequence} · +{formatDurationMs(currentFrame.offset_ms)}
                </span>
                {currentFrame.fault_code && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 font-mono text-[9.5px] font-semibold text-rose-700">
                    <ShieldAlert className="h-3 w-3" aria-hidden="true" />
                    {currentFrame.fault_code}
                  </span>
                )}
              </>
            ) : (
              <span className="font-mono text-[10px] text-slate-400">3D Scene Replay Ready</span>
            )}
          </div>

          <StageViewportToolbar
            compact
            cameraPreset={cameraPreset}
            onSelectCameraPreset={setCameraPreset}
            stageTheme={stageTheme}
            onToggleStageTheme={toggleStageTheme}
            themeAriaLabel="Toggle 3D replay theme"
            ariaLabel="Replay 3D viewport camera and theme controls"
            trailing={
              activeTimeline ? (
                <button
                  type="button"
                  aria-label="Export run replay as JSON"
                  title="Export 3D run + logs as JSON"
                  onClick={handleExportRunJson}
                  className="grid h-6 w-6 place-items-center rounded-lg text-slate-500 hover:bg-[#f4f5f6] hover:text-[#111317]"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              ) : undefined
            }
          />
        </div>

        {/* 3D WebGL Stage */}
        <div
          className={`relative flex min-h-0 flex-1 flex-col ${
            stageTheme === "light" ? "bg-[#f4f6f9]" : "bg-[#0b0f17]"
          }`}
        >
          {chain ? (
            <WebGLRobotStage
              ariaLabel="3D Run Replay Stage"
              theme={stageTheme}
              chain={chain}
              maxReachM={archetype === "amr_diff" ? 1.15 : maxReachM}
              activeJoints={activeJoints}
              basePose2D={activeBasePose2D}
              gripperApertureM={activeGripperM}
              cameraPreset={cameraPreset}
              safeStopped={isFaultFrame}
              colliding={Boolean(
                currentFrame?.fault_code?.toUpperCase().includes("COLLISION"),
              )}
              showFrames
              frameTree={frameTree}
              liveWorldObjects={recordedWorldObjects}
              conveyors={sceneConveyors}
              workpieces={visibleSceneWorkpieces}
              obstacles={sharedScene?.obstacles ?? []}
              zones={sceneZones}
              dropZone={sharedScene?.dropZone}
            />
          ) : (
            <div className="flex flex-1 items-center justify-center p-6 text-slate-500">
              Assign a Robot Design in Configure to enable 3D Run Replay.
            </div>
          )}

          {/* Honest Empty State ONLY when machineRuns is genuinely empty;
              when runs exist but timeline is loading/errored, show a dedicated Hydrate / Retry card! */}
          {!activeTimeline && machineRuns.length === 0 && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
              <div
                aria-label="No machine runs empty state"
                className={studioCardClass(
                  false,
                  "pointer-events-auto max-w-md space-y-3 bg-white/95 p-5 text-center shadow-lg backdrop-blur-md",
                )}
              >
                <div className="mx-auto grid h-10 w-10 place-items-center rounded-xl bg-[#0b0f17] text-sky-400">
                  <History className="h-5 w-5" aria-hidden="true" />
                </div>
                <div className="space-y-1">
                  <h2 className="text-sm font-semibold text-[#111317]">
                    No Recorded Runs for {displayMachineName}
                  </h2>
                  <p className="text-[11px] leading-relaxed text-slate-500">
                    Run a Python script (<code className="font-mono text-[#111317]">HiyelxProgram</code>) in
                    your IDE or record a motion sequence in <strong className="text-[#111317]">Operate</strong>.
                    Every run records 3D poses, gripper state, world objects, and structured logs for this
                    machine.
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  {onOpenOperate && (
                    <button
                      type="button"
                      onClick={onOpenOperate}
                      className={studioButtonClass("primary", "xs", "font-semibold")}
                    >
                      Go to Operate
                      <ArrowRight className="h-3 w-3" aria-hidden="true" />
                    </button>
                  )}
                  {connectedOrigin && (
                    <button
                      type="button"
                      onClick={onRefreshRuns}
                      className={studioButtonClass("secondary", "xs")}
                    >
                      <RefreshCw className="h-3 w-3" aria-hidden="true" />
                      Refresh Host
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {!activeTimeline && machineRuns.length > 0 && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
              <div
                aria-label="Replay timeline loading state"
                className={studioCardClass(
                  false,
                  "pointer-events-auto max-w-sm space-y-3 bg-white/95 p-5 text-center shadow-lg backdrop-blur-md",
                )}
              >
                <div className="mx-auto grid h-10 w-10 place-items-center rounded-xl bg-[#0b0f17] text-sky-400">
                  {timelineError ? (
                    <AlertTriangle className="h-5 w-5 text-amber-400" aria-hidden="true" />
                  ) : (
                    <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
                  )}
                </div>
                <div className="space-y-1">
                  <h2 className="text-sm font-semibold text-[#111317]">
                    {timelineError
                      ? "Could Not Load 3D Replay"
                      : `Loading ${selectedRunSummary?.session_id ?? "Recorded Run"}…`}
                  </h2>
                  <p className="font-mono text-[10.5px] leading-relaxed text-slate-500">
                    {timelineError
                      ? timelineError
                      : `${selectedRunSummary?.event_count ?? 0} recorded frames · Fetching 3D kinematics & logs from StudioHost`}
                  </p>
                </div>
                <div className="flex items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      autoFetchedRunIdRef.current = null;
                      if (selectedRunId) onSelectRun(selectedRunId);
                      else onRefreshRuns();
                    }}
                    className={studioButtonClass("primary", "xs", "font-semibold")}
                  >
                    <RefreshCw className="h-3 w-3" aria-hidden="true" />
                    {timelineError ? "Retry Load" : "Reload Run"}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Active Frame TCP HUD */}
          {activeTimeline && currentFrame && (
            <div className="pointer-events-none absolute right-3 bottom-3 left-3 flex flex-wrap items-center justify-between gap-2">
              <div className="pointer-events-auto inline-flex flex-wrap items-center gap-2 rounded-lg border border-[#d6dae0] bg-white/95 px-2.5 py-1 font-mono text-[10px] text-slate-700 shadow-2xs backdrop-blur-md">
                {activeBasePose2D && archetype === "amr_diff" ? (
                  <span>
                    Base ({activeBasePose2D.x.toFixed(2)}, {activeBasePose2D.y.toFixed(2)}) m ·{" "}
                    {Math.round(activeBasePose2D.theta * radToDeg)}°
                  </span>
                ) : activeTcp ? (
                  <>
                    <span>
                      TCP ({activeTcp.x.toFixed(2)}, {activeTcp.y.toFixed(2)}, {activeTcp.z.toFixed(2)}) m
                    </span>
                    {archetype === "mobile_manipulator" && activeBasePose2D && (
                      <span className="text-slate-400">
                        · Base ({activeBasePose2D.x.toFixed(2)}, {activeBasePose2D.y.toFixed(2)}) m
                      </span>
                    )}
                    {chain?.gripper && (
                      <span className="font-semibold text-emerald-700">
                        · Grip {(activeGripperM * 1000).toFixed(0)} mm
                      </span>
                    )}
                  </>
                ) : (
                  <span>{currentFrame.event_type}</span>
                )}
              </div>

              {currentFrame.fault_code && (
                <div className="pointer-events-auto flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleSendCurrentToMonitorLogs}
                    className={studioButtonClass("danger", "xs", "font-semibold")}
                  >
                    <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                    Inspect in Monitor
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Bottom Milestone-Annotated Scrubber & Transport Bar */}
        {activeTimeline && currentFrame && (
          <div className="shrink-0 space-y-2 border-t border-[#e2e5e9] bg-white px-4 py-2.5">
            {/* Color-Coded Frame Segment Track (highlights Program Steps, Finishes & Faults) */}
            <div className="flex h-3 items-center gap-[2px]">
              {frames.map((frame, idx) => {
                const active = idx === safeIndex;
                const isErr = frame.fault_code !== null || frame.severity === "error";
                const isStep = isMilestoneEvent(frame.event_type);
                return (
                  <button
                    key={`${frame.sequence}-${idx}`}
                    type="button"
                    aria-label={`Jump to sequence ${frame.sequence}`}
                    title={`#${frame.sequence} (+${frame.offset_ms.toFixed(0)} ms): ${frame.summary}`}
                    onClick={() => {
                      setFrameIndex(idx);
                      setPlaying(false);
                    }}
                    className={`flex-1 rounded-full transition-all ${
                      active
                        ? isErr
                          ? "h-3 bg-rose-600 ring-2 ring-rose-300"
                          : "h-3 bg-[#2563eb] ring-2 ring-blue-200"
                        : isErr
                          ? "h-2.5 bg-rose-400 hover:bg-rose-500"
                          : isStep
                            ? "h-2.5 bg-emerald-400 hover:bg-emerald-500"
                            : "h-1.5 bg-slate-200 hover:bg-slate-300"
                    }`}
                  />
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  aria-label={playing ? "Pause Replay" : "Play Replay"}
                  title="Play / Pause (Space)"
                  onClick={() => {
                    if (safeIndex >= frames.length - 1) setFrameIndex(0);
                    setPlaying((p) => !p);
                  }}
                  className="grid h-7 w-7 place-items-center rounded-lg bg-[#111317] text-white transition hover:bg-[#2563eb]"
                >
                  {playing ? (
                    <Pause className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                  ) : (
                    <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                  )}
                </button>
                <button
                  type="button"
                  aria-label="Step back"
                  disabled={safeIndex <= 0}
                  onClick={() => {
                    setPlaying(false);
                    setFrameIndex((i) => Math.max(0, i - 1));
                  }}
                  className="grid h-7 w-7 place-items-center rounded-lg border border-[#e2e5e9] bg-white text-slate-600 hover:border-[#111317] disabled:opacity-35"
                >
                  <SkipBack className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  aria-label="Step forward"
                  disabled={safeIndex >= frames.length - 1}
                  onClick={() => {
                    setPlaying(false);
                    setFrameIndex((i) => Math.min(frames.length - 1, i + 1));
                  }}
                  className="grid h-7 w-7 place-items-center rounded-lg border border-[#e2e5e9] bg-white text-slate-600 hover:border-[#111317] disabled:opacity-35"
                >
                  <SkipForward className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  aria-label="Reset replay"
                  onClick={() => {
                    setPlaying(false);
                    setFrameIndex(0);
                  }}
                  className="grid h-7 w-7 place-items-center rounded-lg border border-[#e2e5e9] bg-white text-slate-500 hover:border-[#111317]"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                </button>

                <input
                  aria-label="Replay timeline scrubber"
                  type="range"
                  min={0}
                  max={Math.max(0, frames.length - 1)}
                  step={1}
                  value={safeIndex}
                  onChange={(e) => {
                    setPlaying(false);
                    setFrameIndex(Number(e.target.value));
                  }}
                  className="mx-1 w-32 accent-[#2563eb] sm:w-44"
                />

                <span className="font-mono text-[10px] font-medium text-slate-600 tabular-nums">
                  {formatDurationMs(currentFrame.offset_ms)} / {formatDurationMs(totalDurationMs)}
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleCycleSpeed}
                  className={studioButtonClass("secondary", "xs", "font-mono")}
                >
                  {speedMult.toFixed(2).replace(/\.00$/, ".0")}×
                </button>
                {activeTimeline.fault_count > 0 && (
                  <button
                    type="button"
                    onClick={handleJumpToFault}
                    className={studioButtonClass("danger", "xs", "font-semibold")}
                  >
                    Jump to Fault ({activeTimeline.fault_count})
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* =================================================================
          RIGHT COLUMN: HIYELX OBSERVABILITY INSPECTOR (LOGS · FRAME STATE · AUDIT)
          ================================================================= */}
      <aside
        aria-label="Replay logs and telemetry"
        className="flex min-h-0 w-[372px] shrink-0 flex-col overflow-hidden border-l border-[#e2e5e9] bg-white"
      >
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-800 bg-[#0b0f17] p-2">
          <div className="grid w-full grid-cols-3 rounded-lg bg-[#0f1624] p-0.5 ring-1 ring-slate-800">
            <button
              type="button"
              aria-pressed={rightTab === "logs"}
              onClick={() => setRightTab("logs")}
              className={`inline-flex items-center justify-center gap-1 rounded-md py-1.5 text-[10.5px] font-semibold transition ${
                rightTab === "logs"
                  ? "bg-[#2563eb] text-white shadow-2xs"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              <Terminal className="h-3 w-3" aria-hidden="true" />
              Logs ({frames.length})
            </button>
            <button
              type="button"
              aria-pressed={rightTab === "telemetry"}
              onClick={() => setRightTab("telemetry")}
              className={`inline-flex items-center justify-center gap-1 rounded-md py-1.5 text-[10.5px] font-semibold transition ${
                rightTab === "telemetry"
                  ? "bg-[#2563eb] text-white shadow-2xs"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              <Activity className="h-3 w-3" aria-hidden="true" />
              Frame State
            </button>
            <button
              type="button"
              aria-pressed={rightTab === "summary"}
              onClick={() => setRightTab("summary")}
              className={`inline-flex items-center justify-center gap-1 rounded-md py-1.5 text-[10.5px] font-semibold transition ${
                rightTab === "summary"
                  ? "bg-[#2563eb] text-white shadow-2xs"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              <BarChart3 className="h-3 w-3" aria-hidden="true" />
              Run Audit
            </button>
          </div>
        </div>

        {rightTab === "logs" ? (
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            <div className="flex shrink-0 items-center gap-1.5 border-b border-slate-800 bg-[#0f1624] px-2.5 py-2">
              <div className="relative flex-1">
                <Search
                  className="pointer-events-none absolute top-1.5 left-2 h-3 w-3 text-slate-500"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  aria-label="Filter replay logs"
                  placeholder="Filter logs..."
                  value={logQuery}
                  onChange={(e) => setLogQuery(e.target.value)}
                  className="w-full rounded-md border border-slate-700 bg-[#0b0f17] py-1 pr-2 pl-6 font-mono text-[10px] text-slate-100 outline-none placeholder:text-slate-500 focus:border-[#2563eb]"
                />
              </div>
              <div className="flex shrink-0 items-center gap-1">
                {(
                  [
                    { id: "all" as const, label: "All" },
                    { id: "steps" as const, label: "Steps" },
                    { id: "errors" as const, label: "Errors" },
                  ] as const
                ).map((pill) => (
                  <button
                    key={pill.id}
                    type="button"
                    aria-pressed={logKindFilter === pill.id}
                    onClick={() => setLogKindFilter(pill.id)}
                    className={`rounded-md px-2 py-1 font-mono text-[9px] font-semibold transition ${
                      logKindFilter === pill.id
                        ? pill.id === "errors"
                          ? "bg-rose-600 text-white"
                          : "bg-[#2563eb] text-white"
                        : "bg-slate-800 text-slate-400 hover:bg-slate-700 hover:text-white"
                    }`}
                  >
                    {pill.label}
                  </button>
                ))}
              </div>
            </div>

            <div
              aria-label="Chronological run events"
              className="min-h-0 flex-1 overflow-y-auto overscroll-contain bg-[#0b0f17] font-mono text-[10px] text-slate-200"
            >
              {filteredLogFrames.length === 0 ? (
                <div className="p-5 text-center text-slate-400">
                  {frames.length === 0
                    ? "Select or record a run to inspect synchronized logs."
                    : "No log frames match the active filter."}
                </div>
              ) : (
                <ol className="divide-y divide-slate-800/75">
                  {filteredLogFrames.map(({ frame, idx }) => {
                    const active = idx === safeIndex;
                    const isErr = frame.fault_code !== null || frame.severity === "error";
                    const isWarn = frame.severity === "warning";
                    const isStep = isMilestoneEvent(frame.event_type);
                    return (
                      <li key={`${frame.sequence}-${idx}`}>
                        <button
                          type="button"
                          aria-current={active ? "step" : undefined}
                          onClick={() => {
                            setPlaying(false);
                            setFrameIndex(idx);
                          }}
                          className={`flex w-full flex-col gap-0.5 px-3 py-2 text-left transition ${
                            active
                              ? isErr
                                ? "bg-rose-950/75 ring-1 ring-inset ring-rose-500/60"
                                : "bg-blue-950/75 ring-1 ring-inset ring-sky-400/50"
                              : "hover:bg-slate-800/50"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-1.5">
                              <span
                                className={`shrink-0 rounded px-1 py-0.2 text-[8px] font-bold ${
                                  isErr
                                    ? "bg-rose-500/20 text-rose-300"
                                    : isStep
                                      ? "bg-emerald-500/20 text-emerald-300"
                                      : isWarn
                                        ? "bg-amber-500/20 text-amber-300"
                                        : "bg-sky-500/15 text-sky-300"
                                }`}
                              >
                                {isErr ? "ERR" : isStep ? "STEP" : isWarn ? "WRN" : "INF"}
                              </span>
                              <span className="truncate font-semibold text-white">
                                {frame.event_type}
                              </span>
                            </div>
                            <span className="shrink-0 text-[9px] text-slate-400 tabular-nums">
                              +{frame.offset_ms.toFixed(0)} ms
                            </span>
                          </div>
                          <p className="truncate text-[10px] text-slate-300">{frame.summary}</p>
                          {frame.fault_code && (
                            <span className="mt-0.5 inline-block w-fit rounded bg-rose-500/20 px-1.5 py-0.2 text-[8.5px] font-bold text-rose-300">
                              fault: {frame.fault_code}
                            </span>
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ol>
              )}
            </div>
          </div>
        ) : rightTab === "telemetry" ? (
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain bg-[#f8f9fb] p-3">
            <div className="space-y-3">
              {/* Interactive Synchronized Multi-Joint Trajectory Waveform with Playhead Cursor */}
              {runJointWaveforms && (
                <div
                  aria-label="Synchronized replay joint trajectory chart"
                  className="overflow-hidden rounded-xl border border-slate-800 bg-[#0b0f17] text-slate-100 shadow-xs"
                >
                  <div className="flex items-center justify-between border-b border-slate-800 bg-[#0f1624] px-3 py-1.5 font-mono text-[9px]">
                    <span className="font-semibold tracking-wider text-sky-300 uppercase">
                      Joint Waveforms (°)
                    </span>
                    <span className="text-slate-400 tabular-nums">
                      {runJointWaveforms.minDeg.toFixed(0)}° .. {runJointWaveforms.maxDeg.toFixed(0)}°
                    </span>
                  </div>
                  <div className="p-2">
                    <svg
                      role="img"
                      aria-label="Replay joint angles over time"
                      viewBox="0 0 320 112"
                      onClick={(event) => {
                        const rect = event.currentTarget.getBoundingClientRect();
                        if (rect.width <= 0 || frames.length <= 1) return;
                        const ratio = Math.max(
                          0,
                          Math.min(1, (event.clientX - rect.left) / rect.width),
                        );
                        setPlaying(false);
                        setFrameIndex(Math.round(ratio * (frames.length - 1)));
                      }}
                      className="h-28 w-full cursor-crosshair rounded-lg bg-[#090d14]"
                    >
                      <line x1="0" y1="28" x2="320" y2="28" stroke="#1e293b" strokeDasharray="3 3" />
                      <line x1="0" y1="56" x2="320" y2="56" stroke="#334155" strokeDasharray="3 3" />
                      <line x1="0" y1="84" x2="320" y2="84" stroke="#1e293b" strokeDasharray="3 3" />
                      {runJointWaveforms.series.map((s) => {
                        const span = Math.max(1, runJointWaveforms.maxDeg - runJointWaveforms.minDeg);
                        const pts = s.degValues
                          .map((val, idx) => {
                            const x =
                              s.degValues.length <= 1
                                ? 160
                                : (idx / (s.degValues.length - 1)) * 320;
                            const y = 104 - ((val - runJointWaveforms.minDeg) / span) * 96;
                            return `${x.toFixed(1)},${y.toFixed(1)}`;
                          })
                          .join(" ");
                        return (
                          <polyline
                            key={s.name}
                            fill="none"
                            stroke={s.color}
                            strokeWidth="1.6"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            points={pts}
                          />
                        );
                      })}
                      {/* Live Synchronized Playhead Cursor */}
                      {frames.length > 1 && (
                        <line
                          x1={((safeIndex / (frames.length - 1)) * 320).toFixed(1)}
                          y1="0"
                          x2={((safeIndex / (frames.length - 1)) * 320).toFixed(1)}
                          y2="112"
                          stroke="#f8fafc"
                          strokeWidth="1.4"
                          strokeDasharray="2 2"
                        />
                      )}
                    </svg>
                    <div className="mt-1.5 flex flex-wrap gap-x-2.5 gap-y-0.5 font-mono text-[8.5px] text-slate-400">
                      {runJointWaveforms.series.map((s) => (
                        <span key={s.name} className="inline-flex items-center gap-1">
                          <span
                            className="h-1.5 w-1.5 rounded-full"
                            style={{ backgroundColor: s.color }}
                          />
                          {s.name}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* Joint Angles + Gripper + Mobile Base at Current Frame */}
              {chain && chain.joints.length > 0 && (
                <div className={studioCardClass(false, "overflow-hidden bg-white")}>
                  <div className="flex items-center justify-between border-b border-[#eceef1] bg-[#fafafa] px-3 py-2 font-mono text-[9.5px] font-semibold tracking-wider text-slate-600 uppercase">
                    <span>Joint Snapshot ({currentFrame ? `seq #${currentFrame.sequence}` : "Idle"})</span>
                    {currentFrame && (
                      <span className="text-[#2563eb] tabular-nums">
                        +{formatDurationMs(currentFrame.offset_ms)}
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 p-2.5 font-mono text-[10px]">
                    {chain.joints.map((j, idx) => {
                      const rad = activeJoints[j.name] ?? 0;
                      const deg = rad * radToDeg;
                      const span = Math.max(0.01, j.limit.upperRad - j.limit.lowerRad);
                      const pct = Math.max(0, Math.min(100, ((rad - j.limit.lowerRad) / span) * 100));
                      return (
                        <div
                          key={j.name}
                          className="space-y-1 rounded-lg border border-[#eceef1] bg-[#fafafa] px-2 py-1.5"
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="inline-flex min-w-0 items-center gap-1 truncate text-[9px] text-slate-600">
                              <span
                                className="h-1.5 w-1.5 shrink-0 rounded-full"
                                style={{
                                  backgroundColor:
                                    REPLAY_JOINT_COLORS[idx % REPLAY_JOINT_COLORS.length],
                                }}
                              />
                              <span className="truncate">{j.name}</span>
                            </span>
                            <span className="shrink-0 font-semibold text-[#111317] tabular-nums">
                              {deg.toFixed(1)}°
                            </span>
                          </div>
                          <div className="h-1 w-full overflow-hidden rounded-full bg-slate-200/80">
                            <div
                              className="h-full rounded-full bg-[#2563eb]"
                              style={{ width: `${pct.toFixed(1)}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  {chain.gripper && (
                    <div className="flex items-center justify-between border-t border-[#eceef1] bg-emerald-50/45 px-3 py-1.5 font-mono text-[10px]">
                      <span className="font-semibold text-slate-700">gripper</span>
                      <span className="font-semibold text-emerald-700 tabular-nums">
                        {(activeGripperM * 1000).toFixed(0)} mm
                      </span>
                    </div>
                  )}
                  {activeBasePose2D && (
                    <div className="flex items-center justify-between border-t border-[#eceef1] bg-slate-50 px-3 py-1.5 font-mono text-[10px]">
                      <span className="inline-flex items-center gap-1 font-semibold text-slate-600">
                        <Navigation className="h-3 w-3 text-[#2563eb]" aria-hidden="true" />
                        mobile_base
                      </span>
                      <span className="font-semibold text-[#111317] tabular-nums">
                        ({activeBasePose2D.x.toFixed(2)}, {activeBasePose2D.y.toFixed(2)}) m ·{" "}
                        {Math.round(activeBasePose2D.theta * radToDeg)}°
                      </span>
                    </div>
                  )}
                </div>
              )}

              {/* Recorded Live World Objects at Frame */}
              {recordedWorldObjects.length > 0 && (
                <div className={studioCardClass(false, "overflow-hidden bg-white")}>
                  <div className="flex items-center gap-1.5 border-b border-[#eceef1] bg-[#fafafa] px-3 py-2 font-mono text-[9.5px] font-semibold tracking-wider text-slate-600 uppercase">
                    <Layers className="h-3 w-3 text-[#2563eb]" aria-hidden="true" />
                    World Objects ({recordedWorldObjects.length})
                  </div>
                  <div className="divide-y divide-[#eceef1] font-mono text-[9.5px]">
                    {recordedWorldObjects.map((obj) => (
                      <div key={obj.id} className="flex items-center justify-between gap-2 px-3 py-1.5">
                        <span className="inline-flex min-w-0 items-center gap-1.5 truncate font-semibold text-[#111317]">
                          <span
                            className="h-2 w-2 shrink-0 rounded-xs"
                            style={{ backgroundColor: obj.color }}
                          />
                          <span className="truncate">{obj.id}</span>
                        </span>
                        <span
                          className={`shrink-0 rounded px-1.5 py-0.2 text-[8.5px] font-semibold ${
                            obj.parent !== "world"
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-slate-100 text-slate-600"
                          }`}
                        >
                          {obj.parent}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Active Resources at Frame */}
              <div className={studioCardClass(false, "overflow-hidden bg-white")}>
                <div className="border-b border-[#eceef1] bg-[#fafafa] px-3 py-2 font-mono text-[9.5px] font-semibold tracking-wider text-slate-600 uppercase">
                  HAL Resources ({currentFrame?.active_resources.length ?? 0})
                </div>
                {!currentFrame || currentFrame.active_resources.length === 0 ? (
                  <p className="p-3 text-center text-[10.5px] text-slate-400">
                    No active resource snapshot at this frame.
                  </p>
                ) : (
                  <div className="divide-y divide-[#eceef1]">
                    {currentFrame.active_resources.map((res) => (
                      <div key={res.identity} className="flex items-center justify-between px-3 py-2 font-mono text-[10px]">
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-[#111317]">{res.identity}</p>
                          <p className="truncate text-[9px] text-slate-400">
                            {res.last_event_type} ({res.last_outcome})
                          </p>
                        </div>
                        <span
                          className={`shrink-0 rounded border px-1.5 py-0.5 text-[9px] font-semibold ${
                            res.health_status === "degraded" || res.health_status === "faulted"
                              ? "border-rose-200 bg-rose-50 text-rose-700"
                              : "border-emerald-200 bg-emerald-50 text-emerald-700"
                          }`}
                        >
                          {res.health_status ?? "healthy"}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        ) : (
          /* TAB 3: RUN AUDIT SUMMARY (EXECUTIVE KPIS + STEP-BY-STEP TIMING TABLE) */
          <div
            aria-label="Run execution audit summary"
            className="min-h-0 flex-1 overflow-y-auto overscroll-contain bg-[#f8f9fb] p-3"
          >
            {!activeTimeline ? (
              <p className="rounded-xl border border-dashed border-[#d6dae0] bg-white p-5 text-center text-[11px] text-slate-400">
                Select a recorded run to inspect step timings and execution audit metrics.
              </p>
            ) : (
              <div className="space-y-3">
                {/* 4-Card Executive Run KPI Strip */}
                <div className="grid grid-cols-2 gap-2 font-mono">
                  <div className="rounded-xl border border-[#e2e5e9] bg-white p-2.5">
                    <span className="block text-[8.5px] font-semibold tracking-wider text-slate-400 uppercase">
                      Outcome
                    </span>
                    <span
                      className={`mt-1 inline-flex items-center gap-1 text-[11px] font-bold ${
                        activeTimeline.fault_count > 0 ||
                        activeTimeline.run.result === "runtime_failed"
                          ? "text-rose-600"
                          : "text-emerald-700"
                      }`}
                    >
                      {activeTimeline.fault_count > 0 ||
                      activeTimeline.run.result === "runtime_failed" ? (
                        <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      {activeTimeline.run.result ?? "completed"}
                    </span>
                  </div>

                  <div className="rounded-xl border border-[#e2e5e9] bg-white p-2.5">
                    <span className="block text-[8.5px] font-semibold tracking-wider text-slate-400 uppercase">
                      Duration
                    </span>
                    <span className="mt-1 inline-flex items-center gap-1 text-[11px] font-bold text-[#111317] tabular-nums">
                      <Clock className="h-3.5 w-3.5 text-[#2563eb]" aria-hidden="true" />
                      {formatDurationMs(activeTimeline.total_duration_ms)}
                    </span>
                  </div>

                  <div className="rounded-xl border border-[#e2e5e9] bg-white p-2.5">
                    <span className="block text-[8.5px] font-semibold tracking-wider text-slate-400 uppercase">
                      Telemetry Density
                    </span>
                    <span className="mt-1 block text-[11px] font-bold text-[#111317] tabular-nums">
                      {frames.length} frames
                      {activeTimeline.total_duration_ms > 200
                        ? ` · ${(frames.length / (activeTimeline.total_duration_ms / 1000)).toFixed(1)} Hz`
                        : ""}
                    </span>
                  </div>

                  <div className="rounded-xl border border-[#e2e5e9] bg-white p-2.5">
                    <span className="block text-[8.5px] font-semibold tracking-wider text-slate-400 uppercase">
                      Faults
                    </span>
                    <span
                      className={`mt-1 block text-[11px] font-bold tabular-nums ${
                        activeTimeline.fault_count > 0 ? "text-rose-600" : "text-emerald-700"
                      }`}
                    >
                      {activeTimeline.fault_count} fault{activeTimeline.fault_count === 1 ? "" : "s"}
                    </span>
                  </div>
                </div>

                {/* Step-by-Step Milestone Audit Table */}
                <div className={studioCardClass(false, "overflow-hidden bg-white")}>
                  <div className="flex items-center justify-between border-b border-[#eceef1] bg-[#fafafa] px-3 py-2 font-mono text-[9.5px] font-semibold tracking-wider text-slate-600 uppercase">
                    <span>Execution Steps ({auditSteps.length})</span>
                    <span className="text-[8.5px] text-slate-400">Click to seek</span>
                  </div>
                  {auditSteps.length === 0 ? (
                    <p className="p-3 text-center text-[10.5px] text-slate-400">
                      No named program steps recorded in this run.
                    </p>
                  ) : (
                    <ol className="divide-y divide-[#eceef1] font-mono text-[9.5px]">
                      {auditSteps.map((step, i) => {
                        const isErr = step.faultCode !== null || step.outcome === "failed";
                        const isCurrent = step.frameIdx === safeIndex;
                        return (
                          <li key={`${step.sequence}-${i}`}>
                            <button
                              type="button"
                              onClick={() => {
                                setPlaying(false);
                                setFrameIndex(step.frameIdx);
                              }}
                              className={`flex w-full items-start justify-between gap-2 px-3 py-2 text-left transition ${
                                isCurrent
                                  ? "bg-blue-50/75 text-[#111317]"
                                  : "hover:bg-[#fafafa]"
                              }`}
                            >
                              <div className="min-w-0 flex-1 space-y-0.5">
                                <div className="flex items-center gap-1.5">
                                  <span
                                    className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                                      isErr ? "bg-rose-500" : "bg-emerald-500"
                                    }`}
                                  />
                                  <span className="truncate font-semibold text-[#111317]">
                                    {step.summary}
                                  </span>
                                </div>
                                <span className="block text-[8.5px] text-slate-400">
                                  {step.eventType}
                                  {step.faultCode ? ` · ${step.faultCode}` : ""}
                                </span>
                              </div>
                              <div className="shrink-0 text-right tabular-nums">
                                <span className="block font-semibold text-[#2563eb]">
                                  +{formatDurationMs(step.offsetMs)}
                                </span>
                                {step.deltaMs > 0 && (
                                  <span className="block text-[8.5px] text-slate-400">
                                    Δ {formatDurationMs(step.deltaMs)}
                                  </span>
                                )}
                              </div>
                            </button>
                          </li>
                        );
                      })}
                    </ol>
                  )}
                </div>

                {/* Provenance Metadata + Export */}
                <div className={studioCardClass(false, "space-y-2 bg-white p-3 font-mono text-[9.5px]")}>
                  <div className="flex items-center justify-between text-slate-500">
                    <span>Run ID</span>
                    <span className="font-semibold text-[#111317]">{activeTimeline.run.run_id.slice(0, 12)}</span>
                  </div>
                  <div className="flex items-center justify-between text-slate-500">
                    <span>Machine</span>
                    <span className="font-semibold text-[#111317]">
                      {activeTimeline.run.machine_id ?? displayMachineName}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-slate-500">
                    <span>Origin</span>
                    <span className="font-semibold text-[#111317]">
                      {activeTimeline.run.platform} · v{activeTimeline.run.package_version}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleExportRunJson}
                    className={studioButtonClass("secondary", "xs", "mt-1 w-full font-semibold")}
                  >
                    <Download className="h-3 w-3" aria-hidden="true" />
                    Export Full Replay JSON
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </aside>
    </section>
  );
}
