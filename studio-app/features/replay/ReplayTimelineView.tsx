import { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Box,
  Download,
  History,
  Moon,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  SkipBack,
  SkipForward,
  Sun,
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
  type RealToSimFaultKind,
  type RealToSimHandoff,
  type SharedSimulationScene,
} from "../simulation/sceneTypes.ts";
import {
  WebGLRobotStage,
  type StageCameraPreset,
} from "../simulation/WebGLRobotStage.tsx";

function mapFaultCodeToSimKind(faultCode: string | null): RealToSimFaultKind | null {
  if (!faultCode) return null;
  const upper = faultCode.toUpperCase();
  if (upper.includes("TORQUE")) return "torque_saturation";
  if (upper.includes("LATENCY") || upper.includes("DEADLINE")) return "latency";
  if (upper.includes("PACKET")) return "packet_loss";
  if (upper.includes("SENSOR") || upper.includes("DISCONNECT")) return "sensor_disconnect";
  if (upper.includes("COLLISION") || upper.includes("OBSTACLE")) return "obstacle_collision";
  return null;
}

const SPEED_OPTIONS = [0.25, 0.5, 1.0, 2.0] as const;
type RunFilterKind = "all" | "faults" | "passed";
type ReplayRightTab = "logs" | "telemetry";

function formatDurationMs(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return "0 ms";
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

function normalizeToken(value: string | null | undefined): string {
  return (value ?? "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

/**
 * Returns true ONLY when a recorded run belongs to the currently open machine.
 * Never leaks other machines' runs or unrelated demo sessions into this machine's Replay.
 */
export function runBelongsToMachine(
  run: ReplayRunSummary,
  identifiers: readonly (string | null | undefined)[],
): boolean {
  const validTokens = identifiers
    .map((id) => normalizeToken(id))
    .filter((tok) => tok.length >= 2);
  if (validTokens.length === 0) return true;

  const runMachineTok = normalizeToken(run.machine_id);
  if (runMachineTok) {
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
  onSelectRun,
  onRefreshRuns,
  onCorrelateFault,
  onReplayInForge,
  onOpenOperate,
}: {
  readonly machineId?: string;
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
  readonly onSelectRun: (runId: string) => void;
  readonly onRefreshRuns: () => void;
  readonly onCorrelateFault: (record: StructuredLogRecord) => void;
  readonly onReplayInForge?: (handoff: RealToSimHandoff) => void;
  readonly onOpenOperate?: () => void;
}) {
  const displayMachineName = machineName || robotConfig?.robot.name || "This Machine";
  const machineTokens = useMemo(
    () => [machineId, machineSlug, robotConfig?.robot.id, robotConfig?.robot.name, machineName],
    [machineId, machineSlug, robotConfig?.robot.id, robotConfig?.robot.name, machineName],
  );

  // Strict machine scoping: show ONLY runs belonging to the active machine (zero foreign/sample runs)
  const machineRuns = useMemo<readonly ReplayRunSummary[]>(() => {
    const seen = new Set<string>();
    const combined: ReplayRunSummary[] = [];
    for (const run of liveRuns) {
      if (!runBelongsToMachine(run, machineTokens)) continue;
      if (seen.has(run.run_id)) continue;
      seen.add(run.run_id);
      combined.push(run);
    }
    for (const tl of localTimelines) {
      if (!runBelongsToMachine(tl.run, machineTokens)) continue;
      if (seen.has(tl.run.run_id)) continue;
      seen.add(tl.run.run_id);
      combined.push(tl.run);
    }
    return combined;
  }, [liveRuns, localTimelines, machineTokens]);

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
  const [stageTheme, setStageTheme] = useState<"light" | "dark">("light");
  const [cameraPreset, setCameraPreset] = useState<StageCameraPreset>("iso");
  const [rightTab, setRightTab] = useState<ReplayRightTab>("logs");
  const [logErrorsOnly, setLogErrorsOnly] = useState(false);
  const [logQuery, setLogQuery] = useState("");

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
    () => (chain ? resolveMachineFrameTree(robotConfig, chain, activeJoints) : null),
    [robotConfig, chain, activeJoints],
  );
  const activeTcp = useMemo(
    () => (chain ? solveFk(chain, activeJoints) : null),
    [chain, activeJoints],
  );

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

  function handleSendCurrentToForge() {
    if (!currentFrame || !activeTimeline || !onReplayInForge) return;
    onReplayInForge({
      runId: activeTimeline.run.run_id,
      sessionId: activeTimeline.run.session_id,
      sequence: currentFrame.sequence,
      offsetMs: currentFrame.offset_ms,
      faultCode: currentFrame.fault_code,
      resourceIdentity: currentFrame.resource_identity,
      summary: currentFrame.summary,
      suggestedFaultKind: mapFaultCodeToSimKind(currentFrame.fault_code),
      createdAt: new Date().toISOString(),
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
        if (logErrorsOnly && frame.fault_code === null && frame.severity !== "error") return false;
        if (q) {
          const hay = `${frame.summary} ${frame.event_type} ${frame.fault_code ?? ""} ${frame.resource_identity ?? ""}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
  }, [frames, logErrorsOnly, logQuery]);

  const totalDurationMs = activeTimeline?.total_duration_ms ?? 0;
  const radToDeg = 180 / Math.PI;
  const isFaultFrame = Boolean(
    currentFrame && (currentFrame.fault_code !== null || currentFrame.severity === "error"),
  );

  return (
    <section
      aria-label="History SQLite Replay Timeline Player"
      className="flex min-h-0 flex-1 overflow-hidden bg-[#f4f5f6] text-xs text-[#111317]"
    >
      {/* =================================================================
          LEFT COLUMN: THIS MACHINE'S RECORDED RUNS ONLY
          ================================================================= */}
      <aside
        aria-label="Persisted runtime runs"
        className="flex min-h-0 w-[264px] shrink-0 flex-col overflow-hidden border-r border-[#e2e5e9] bg-white"
      >
        <div className="shrink-0 space-y-2 border-b border-[#eceef1] bg-[#fafafa] p-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1.5">
              <History className="h-3.5 w-3.5 shrink-0 text-[#2563eb]" aria-hidden="true" />
              <span className="truncate font-mono text-[9.5px] font-semibold tracking-wider text-slate-600 uppercase">
                Machine Runs
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <span className="rounded-full bg-slate-200/80 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-slate-700 tabular-nums">
                {machineRuns.length}
              </span>
              {connectedOrigin && (
                <button
                  type="button"
                  aria-label="Refresh recorded runs"
                  title="Refresh runs from StudioHost"
                  onClick={onRefreshRuns}
                  className="rounded-md p-1 text-slate-500 transition hover:bg-slate-200/70 hover:text-[#111317]"
                >
                  <RefreshCw className="h-3 w-3" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>

          <p className="truncate font-mono text-[9.5px] text-slate-400" title={displayMachineName}>
            Scoped to: <strong className="font-semibold text-slate-700">{displayMachineName}</strong>
          </p>

          <div className="relative">
            <Search
              className="pointer-events-none absolute top-2 left-2.5 h-3 w-3 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="text"
              aria-label="Search recorded runs"
              placeholder="Search runs..."
              value={runQuery}
              onChange={(e) => setRunQuery(e.target.value)}
              className="w-full rounded-lg border border-[#e2e5e9] bg-white py-1 pr-2 pl-7 font-mono text-[10px] text-[#111317] outline-none focus:border-[#2563eb]"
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
                      : "bg-[#111317] text-white"
                    : "bg-white text-slate-600 hover:bg-slate-100"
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
                const isFault = run.result !== null && run.result !== "completed";
                return (
                  <button
                    key={run.run_id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => handleSelectRun(run.run_id)}
                    className={`flex w-full flex-col gap-1 rounded-xl border p-2.5 text-left transition ${
                      selected
                        ? "border-[#2563eb] bg-blue-50/50 ring-2 ring-[#2563eb]/10"
                        : "border-[#e2e5e9] bg-white hover:border-slate-300 hover:bg-[#fafafa]"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="truncate text-[11px] font-semibold text-[#111317]">
                        {run.session_id}
                      </span>
                      <span
                        className={`shrink-0 rounded-full border px-1.5 py-0.2 font-mono text-[8.5px] font-semibold ${
                          isFault
                            ? "border-rose-200 bg-rose-50 text-rose-700"
                            : "border-emerald-200 bg-emerald-50 text-emerald-700"
                        }`}
                      >
                        {run.result === "completed"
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
                              : "bg-indigo-50 text-indigo-700"
                          }`}
                        >
                          {run.platform === "studio" ? "Operate" : "SDK"}
                        </span>
                        <span>{run.run_id.slice(0, 8)}</span>
                      </span>
                      <span>
                        {run.event_count} frames · {formatDurationMs(run.duration_ms)}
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

          <div className="pointer-events-auto flex items-center gap-1 rounded-xl border border-[#d6dae0] bg-white/95 p-1 shadow-xs backdrop-blur-md">
            {(
              [
                { id: "iso" as const, label: "Iso" },
                { id: "front" as const, label: "Front" },
                { id: "side" as const, label: "Side" },
                { id: "top" as const, label: "Top" },
              ] as const
            ).map((cam) => (
              <button
                key={cam.id}
                type="button"
                aria-pressed={cameraPreset === cam.id}
                onClick={() => setCameraPreset(cam.id)}
                className={`rounded-lg px-2 py-1 text-[10px] font-medium transition ${
                  cameraPreset === cam.id
                    ? "bg-[#111317] text-white"
                    : "text-slate-600 hover:bg-[#f4f5f6]"
                }`}
              >
                {cam.label}
              </button>
            ))}
            <div className="mx-0.5 h-4 w-px bg-[#e2e5e9]" />
            <button
              type="button"
              aria-label="Toggle 3D replay theme"
              onClick={() => setStageTheme((t) => (t === "light" ? "dark" : "light"))}
              className="grid h-6 w-6 place-items-center rounded-lg text-slate-500 hover:bg-[#f4f5f6] hover:text-[#111317]"
            >
              {stageTheme === "light" ? (
                <Moon className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Sun className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </button>
            {activeTimeline && (
              <button
                type="button"
                aria-label="Export run replay as JSON"
                title="Export 3D run + logs as JSON"
                onClick={handleExportRunJson}
                className="grid h-6 w-6 place-items-center rounded-lg text-slate-500 hover:bg-[#f4f5f6] hover:text-[#111317]"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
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

          {/* Honest Empty State Overlay when this machine has zero recorded runs */}
          {!activeTimeline && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
              <div
                aria-label="No machine runs empty state"
                className={studioCardClass(
                  false,
                  "pointer-events-auto max-w-md space-y-3 bg-white/95 p-5 text-center shadow-lg backdrop-blur-md",
                )}
              >
                <div className="mx-auto grid h-10 w-10 place-items-center rounded-xl bg-[#111317] text-white">
                  <History className="h-5 w-5" aria-hidden="true" />
                </div>
                <div className="space-y-1">
                  <h2 className="text-sm font-semibold text-[#111317]">
                    No Recorded Runs for {displayMachineName}
                  </h2>
                  <p className="text-[11px] leading-relaxed text-slate-500">
                    Run a Python script (<code className="font-mono text-[#111317]">HiyelxProgram</code>) or
                    plan &amp; run a motion sequence in <strong className="text-[#111317]">Operate</strong>.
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

          {/* Active Frame TCP HUD */}
          {activeTimeline && currentFrame && (
            <div className="pointer-events-none absolute right-3 bottom-3 left-3 flex flex-wrap items-center justify-between gap-2">
              <div className="pointer-events-auto rounded-lg border border-[#d6dae0] bg-white/92 px-2.5 py-1 font-mono text-[10px] text-slate-600 shadow-2xs backdrop-blur-md">
                {activeBasePose2D && archetype === "amr_diff" ? (
                  <>
                    Base ({activeBasePose2D.x.toFixed(2)}, {activeBasePose2D.y.toFixed(2)}) m ·{" "}
                    {Math.round(activeBasePose2D.theta * radToDeg)}°
                  </>
                ) : activeTcp ? (
                  <>
                    TCP ({activeTcp.x.toFixed(2)}, {activeTcp.y.toFixed(2)}, {activeTcp.z.toFixed(2)}) m
                    {chain?.gripper ? ` · Gripper ${(activeGripperM * 1000).toFixed(0)} mm` : ""}
                  </>
                ) : (
                  currentFrame.event_type
                )}
              </div>

              <div className="pointer-events-auto flex items-center gap-1.5">
                {onReplayInForge && (
                  <button
                    type="button"
                    onClick={handleSendCurrentToForge}
                    className={studioButtonClass("secondary", "xs", "bg-white/95 font-semibold text-indigo-700")}
                  >
                    <Box className="h-3 w-3" aria-hidden="true" />
                    Replay in Forge
                  </button>
                )}
                {currentFrame.fault_code && (
                  <button
                    type="button"
                    onClick={handleSendCurrentToMonitorLogs}
                    className={studioButtonClass("danger", "xs", "font-semibold")}
                  >
                    <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                    Inspect in Monitor
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Bottom Scrubber & Transport Bar */}
        {activeTimeline && currentFrame && (
          <div className="shrink-0 space-y-2 border-t border-[#e2e5e9] bg-white px-4 py-2.5">
            {/* Color-Coded Frame Segment Track */}
            <div className="flex items-center gap-0.5">
              {frames.map((frame, idx) => {
                const active = idx === safeIndex;
                const isErr = frame.fault_code !== null || frame.severity === "error";
                return (
                  <button
                    key={frame.sequence}
                    type="button"
                    aria-label={`Jump to sequence ${frame.sequence}`}
                    title={`#${frame.sequence} (+${frame.offset_ms.toFixed(0)} ms): ${frame.summary}`}
                    onClick={() => {
                      setFrameIndex(idx);
                      setPlaying(false);
                    }}
                    className={`h-2 flex-1 rounded-full transition ${
                      active
                        ? isErr
                          ? "bg-rose-600"
                          : "bg-[#2563eb]"
                        : isErr
                          ? "bg-rose-300 hover:bg-rose-400"
                          : "bg-slate-200 hover:bg-slate-300"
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
          RIGHT COLUMN: SYNCHRONIZED LOGS & FRAME TELEMETRY
          ================================================================= */}
      <aside
        aria-label="Replay logs and telemetry"
        className="flex min-h-0 w-[348px] shrink-0 flex-col overflow-hidden border-l border-[#e2e5e9] bg-white"
      >
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[#e2e5e9] bg-[#fafafa] p-2.5">
          <div className="grid w-full grid-cols-2 rounded-lg border border-[#e2e5e9] bg-[#f4f5f6] p-0.5">
            <button
              type="button"
              aria-pressed={rightTab === "logs"}
              onClick={() => setRightTab("logs")}
              className={`inline-flex items-center justify-center gap-1.5 rounded-md py-1 text-[11px] font-semibold transition ${
                rightTab === "logs"
                  ? "bg-white text-[#111317] shadow-2xs"
                  : "text-slate-600 hover:text-[#111317]"
              }`}
            >
              <Terminal className="h-3.5 w-3.5 text-[#2563eb]" aria-hidden="true" />
              Run Logs ({frames.length})
            </button>
            <button
              type="button"
              aria-pressed={rightTab === "telemetry"}
              onClick={() => setRightTab("telemetry")}
              className={`inline-flex items-center justify-center gap-1.5 rounded-md py-1 text-[11px] font-semibold transition ${
                rightTab === "telemetry"
                  ? "bg-white text-[#111317] shadow-2xs"
                  : "text-slate-600 hover:text-[#111317]"
              }`}
            >
              <Activity className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
              Frame State
            </button>
          </div>
        </div>

        {rightTab === "logs" ? (
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            <div className="flex shrink-0 items-center gap-1.5 border-b border-[#eceef1] bg-white px-2.5 py-2">
              <div className="relative flex-1">
                <Search
                  className="pointer-events-none absolute top-1.5 left-2 h-3 w-3 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  aria-label="Filter replay logs"
                  placeholder="Filter logs..."
                  value={logQuery}
                  onChange={(e) => setLogQuery(e.target.value)}
                  className="w-full rounded-md border border-[#e2e5e9] bg-[#fafafa] py-1 pr-2 pl-6 font-mono text-[10px] text-[#111317] outline-none focus:border-[#2563eb] focus:bg-white"
                />
              </div>
              <button
                type="button"
                aria-pressed={logErrorsOnly}
                onClick={() => setLogErrorsOnly((v) => !v)}
                className={`rounded-md px-2 py-1 font-mono text-[9.5px] font-semibold transition ${
                  logErrorsOnly
                    ? "bg-rose-600 text-white"
                    : "bg-[#f4f5f6] text-slate-600 hover:bg-slate-200"
                }`}
              >
                Errors
              </button>
            </div>

            <div
              aria-label="Chronological run events"
              className="min-h-0 flex-1 overflow-y-auto overscroll-contain bg-[#0f172a] font-mono text-[10px] text-slate-200"
            >
              {filteredLogFrames.length === 0 ? (
                <div className="p-5 text-center text-slate-400">
                  {frames.length === 0
                    ? "Select or record a run to inspect synchronized logs."
                    : "No log frames match the active filter."}
                </div>
              ) : (
                <ol className="divide-y divide-slate-800/80">
                  {filteredLogFrames.map(({ frame, idx }) => {
                    const active = idx === safeIndex;
                    const isErr = frame.fault_code !== null || frame.severity === "error";
                    const isWarn = frame.severity === "warning";
                    return (
                      <li key={frame.sequence}>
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
                                ? "bg-rose-950/70 ring-1 ring-inset ring-rose-500/60"
                                : "bg-blue-950/70 ring-1 ring-inset ring-sky-400/50"
                              : "hover:bg-slate-800/60"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-1.5">
                              <span
                                className={`shrink-0 rounded px-1 py-0.2 text-[8px] font-bold ${
                                  isErr
                                    ? "bg-rose-500/20 text-rose-300"
                                    : isWarn
                                      ? "bg-amber-500/20 text-amber-300"
                                      : "bg-sky-500/15 text-sky-300"
                                }`}
                              >
                                {isErr ? "ERR" : isWarn ? "WRN" : "INF"}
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
        ) : (
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3">
            <div className="space-y-3">
              {/* Joint Angles at Current Frame */}
              {chain && chain.joints.length > 0 && (
                <div className={studioCardClass(false, "overflow-hidden")}>
                  <div className="border-b border-[#eceef1] bg-[#fafafa] px-3 py-2 font-mono text-[9.5px] font-semibold tracking-wider text-slate-500 uppercase">
                    Joint Snapshot ({currentFrame ? `seq #${currentFrame.sequence}` : "Idle"})
                  </div>
                  <div className="divide-y divide-[#eceef1] font-mono text-[10px]">
                    {chain.joints.map((j) => {
                      const rad = activeJoints[j.name] ?? 0;
                      const deg = rad * radToDeg;
                      const span = Math.max(0.01, j.limit.upperRad - j.limit.lowerRad);
                      const pct = Math.max(0, Math.min(100, ((rad - j.limit.lowerRad) / span) * 100));
                      return (
                        <div key={j.name} className="space-y-1 px-3 py-1.5">
                          <div className="flex items-center justify-between">
                            <span className="text-slate-600">{j.name}</span>
                            <span className="font-semibold text-[#111317] tabular-nums">
                              {deg.toFixed(1)}°
                            </span>
                          </div>
                          <div className="h-1 w-full overflow-hidden rounded-full bg-slate-100">
                            <div
                              className="h-full rounded-full bg-[#2563eb]"
                              style={{ width: `${pct.toFixed(1)}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                    {chain.gripper && (
                      <div className="flex items-center justify-between bg-emerald-50/40 px-3 py-1.5">
                        <span className="font-semibold text-slate-700">gripper</span>
                        <span className="font-semibold text-emerald-700 tabular-nums">
                          {(activeGripperM * 1000).toFixed(0)} mm
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Active Resources at Frame */}
              <div className={studioCardClass(false, "overflow-hidden")}>
                <div className="border-b border-[#eceef1] bg-[#fafafa] px-3 py-2 font-mono text-[9.5px] font-semibold tracking-wider text-slate-500 uppercase">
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
        )}
      </aside>
    </section>
  );
}
