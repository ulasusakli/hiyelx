import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  HilComparisonReport,
  LiveMachineState,
  ObserveProofResponse,
  ReplayRunSummary,
  ReplayTimeline,
} from "@hiyelx/api-client";
import { validateRobotConfigYaml } from "@hiyelx/config-engine";
import type { StructuredLogRecord } from "@hiyelx/telemetry";
import {
  MonitorView,
  type LiveMachineTelemetrySample,
} from "../../features/monitor/MonitorView.tsx";
import {
  ReplayTimelineView,
  runBelongsToMachine,
} from "../../features/replay/ReplayTimelineView.tsx";

afterEach(() => {
  cleanup();
});

const MACHINE_YAML = `schema_version: "2"
robot:
  id: discobolus-cell-01
  name: HIYELX Discobolus A6
  version: "1.0.0"
backend: sim
physics_engine: kinematic
runtime:
  tick_rate_hz: 50
  log_level: INFO
  history_retention_days: 7
components:
  - id: arm-1
    category: actuator
    model: sim.arm
    depends_on: []
    settings:
      arm-model: discobolus-a6
  - id: gripper-1
    category: actuator
    model: sim.gripper
    depends_on: []
    settings:
      min_aperture_m: 0.0
      max_aperture_m: 0.08
`;

const THIS_MACHINE_RUN: ReplayRunSummary = {
  run_id: "11111111-2222-4333-8444-555555555555",
  session_id: "discobolus-pick-and-place",
  machine_id: "discobolus-cell-01",
  started_at: "2026-12-22T10:00:00Z",
  ended_at: "2026-12-22T10:00:02.400Z",
  result: "runtime_failed",
  stop_reason: "motion_collision",
  platform: "darwin",
  package_version: "1.2.5",
  event_count: 3,
  duration_ms: 2400,
};

const OTHER_MACHINE_RUN: ReplayRunSummary = {
  run_id: "22222222-3333-4444-8555-666666666666",
  session_id: "lagari-patrol",
  machine_id: "lagari-rover-99",
  started_at: "2026-12-22T09:50:00Z",
  ended_at: "2026-12-22T09:50:04.000Z",
  result: "completed",
  stop_reason: "program_completed",
  platform: "darwin",
  package_version: "1.2.5",
  event_count: 5,
  duration_ms: 4000,
};

const THIS_MACHINE_TIMELINE: ReplayTimeline = {
  schema_version: "1",
  total_duration_ms: 2400,
  fault_count: 1,
  run: THIS_MACHINE_RUN,
  frames: [
    {
      sequence: 0,
      offset_ms: 0,
      recorded_at: "2026-12-22T10:00:00Z",
      resource_identity: "discobolus-cell-01",
      event_type: "program_start",
      outcome: "succeeded",
      severity: "info",
      summary: "HIYELX program 'discobolus-pick-and-place' started",
      lifecycle_state: "running",
      health_status: "healthy",
      fault_code: null,
      active_resources: [
        {
          identity: "arm-1",
          lifecycle_state: "running",
          health_status: "healthy",
          last_event_type: "program_start",
          last_outcome: "succeeded",
        },
      ],
      joint_positions_rad: {
        joint_1: 0,
        joint_2: 0,
        joint_3: 0,
        joint_4: 0,
        joint_5: 0,
        joint_6: 0,
      },
      gripper_aperture_m: 0.08,
    },
    {
      sequence: 1,
      offset_ms: 1100,
      recorded_at: "2026-12-22T10:00:01.100Z",
      resource_identity: "discobolus-cell-01",
      event_type: "program_step",
      outcome: "succeeded",
      severity: "info",
      summary: "step 'grasp-cube' completed",
      lifecycle_state: "running",
      health_status: "healthy",
      fault_code: null,
      active_resources: [
        {
          identity: "arm-1",
          lifecycle_state: "running",
          health_status: "healthy",
          last_event_type: "program_step",
          last_outcome: "succeeded",
        },
      ],
      joint_positions_rad: {
        joint_1: 0.35,
        joint_2: -0.45,
        joint_3: 0.55,
        joint_4: 0,
        joint_5: 0.4,
        joint_6: 0,
      },
      gripper_aperture_m: 0.02,
    },
    {
      sequence: 2,
      offset_ms: 2400,
      recorded_at: "2026-12-22T10:00:02.400Z",
      resource_identity: "arm-1",
      event_type: "motion_collision",
      outcome: "failed",
      severity: "error",
      summary: "Planned motion collided with obs-divider-wall",
      lifecycle_state: "safe_stopped",
      health_status: "faulted",
      fault_code: "MOTION_COLLISION",
      active_resources: [
        {
          identity: "arm-1",
          lifecycle_state: "safe_stopped",
          health_status: "faulted",
          last_event_type: "motion_collision",
          last_outcome: "failed",
        },
      ],
      joint_positions_rad: {
        joint_1: 0.42,
        joint_2: -0.5,
        joint_3: 0.62,
        joint_4: 0,
        joint_5: 0.45,
        joint_6: 0,
      },
      gripper_aperture_m: 0.02,
    },
  ],
};

const SAMPLE_LIVE_STATE: LiveMachineState = {
  schema_version: "1",
  machine_id: "discobolus-cell-01",
  machine_name: "HIYELX Discobolus A6",
  revision: 12,
  command_revision: 8,
  resources: [
    { id: "arm-1", model: "sim.arm", category: "actuator", parent: "world" },
    { id: "gripper-1", model: "sim.gripper", category: "actuator", parent: "arm-1" },
  ],
  joint_names: ["joint_1", "joint_2", "joint_3", "joint_4", "joint_5", "joint_6"],
  joint_positions_rad: {
    joint_1: 0.25,
    joint_2: -0.4,
    joint_3: 0.6,
    joint_4: 0,
    joint_5: 0.5,
    joint_6: -0.1,
  },
  joint_positions_deg: {
    joint_1: 14.3,
    joint_2: -22.9,
    joint_3: 34.4,
    joint_4: 0.0,
    joint_5: 28.6,
    joint_6: -5.7,
  },
  gripper_apertures_m: { "gripper-1": 0.045 },
  safe_stopped: false,
  last_command: "grasp-cube",
  last_source: "python_sdk",
  updated_at_utc: "2026-12-22T10:00:00Z",
};

const SAMPLE_LIVE_SAMPLES: readonly LiveMachineTelemetrySample[] = [
  {
    seq: 1,
    timestampMs: 1_000,
    revision: 10,
    commandRevision: 6,
    source: "python_sdk",
    lastCommand: "approach-pick",
    safeStopped: false,
    jointsDeg: { joint_1: 0, joint_2: 0, joint_3: 0, joint_4: 0, joint_5: 0, joint_6: 0 },
    jointVelDegPerSec: { joint_1: 0, joint_2: 0, joint_3: 0, joint_4: 0, joint_5: 0, joint_6: 0 },
    gripperMm: 80,
    basePose2D: null,
    latencyMs: 3,
  },
  {
    seq: 2,
    timestampMs: 1_200,
    revision: 12,
    commandRevision: 8,
    source: "python_sdk",
    lastCommand: "grasp-cube",
    safeStopped: false,
    jointsDeg: {
      joint_1: 14.3,
      joint_2: -22.9,
      joint_3: 34.4,
      joint_4: 0,
      joint_5: 28.6,
      joint_6: -5.7,
    },
    jointVelDegPerSec: {
      joint_1: 71.5,
      joint_2: -114.5,
      joint_3: 172.0,
      joint_4: 0,
      joint_5: 143.0,
      joint_6: -28.5,
    },
    gripperMm: 45,
    basePose2D: null,
    latencyMs: 4,
  },
];

describe("Observe Workbench (Machine-Scoped 3D Replay · Unified Monitor with Logs & Faults)", () => {
  it("scopes Replay strictly to the active machine (hides foreign & sample runs), renders 3D Stage + synchronized Run Logs, and jumps to faults", () => {
    const parsed = validateRobotConfigYaml(MACHINE_YAML);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    expect(runBelongsToMachine(THIS_MACHINE_RUN, ["discobolus-cell-01"])).toBe(true);
    expect(runBelongsToMachine(OTHER_MACHINE_RUN, ["discobolus-cell-01"])).toBe(false);

    const onCorrelateFault = vi.fn();

    render(
      <ReplayTimelineView
        machineId="discobolus-cell-01"
        machineName="HIYELX Discobolus A6"
        robotConfig={parsed.config}
        connectedOrigin="http://127.0.0.1:8765"
        liveRuns={[THIS_MACHINE_RUN, OTHER_MACHINE_RUN]}
        liveTimeline={THIS_MACHINE_TIMELINE}
        onSelectRun={() => {}}
        onRefreshRuns={() => {}}
        onCorrelateFault={onCorrelateFault}
      />,
    );

    // Only this machine's run is visible; foreign machine and phantom sample runs are excluded
    const runDir = screen.getByLabelText("Persisted runtime runs");
    expect(runDir).toHaveTextContent("discobolus-pick-and-place");
    expect(runDir).not.toHaveTextContent("lagari-patrol");
    expect(runDir).not.toHaveTextContent("arm-6dof-sim");
    expect(runDir).not.toHaveTextContent("rover-sim");

    // Real 3D Scene Stage + Synchronized Run Logs console
    expect(screen.getByRole("img", { name: "3D Run Replay Stage" })).toBeInTheDocument();
    const runLogs = screen.getByLabelText("Chronological run events");
    expect(runLogs).toHaveTextContent("grasp-cube");
    expect(runLogs).toHaveTextContent("fault: MOTION_COLLISION");

    // Keyboard shortcut 'f' jumps directly to the MOTION_COLLISION fault frame
    fireEvent.keyDown(window, { key: "f" });
    fireEvent.click(screen.getByRole("button", { name: /Inspect in Monitor/i }));
    expect(onCorrelateFault).toHaveBeenCalledTimes(1);
    expect(onCorrelateFault.mock.calls[0]?.[0]?.fault_code).toBe("MOTION_COLLISION");

    // Switch right tab to Frame State -> inspects recorded 3D joint angles + interactive waveform + gripper
    fireEvent.click(screen.getByRole("button", { name: /Frame State/i }));
    expect(screen.getByLabelText("Synchronized replay joint trajectory chart")).toBeInTheDocument();
    expect(screen.getByText("20 mm")).toBeInTheDocument();
    expect(screen.getByText("arm-1")).toBeInTheDocument();

    // Switch right tab to Run Audit -> shows KPIs & step execution audit table
    fireEvent.click(screen.getByRole("button", { name: /Run Audit/i }));
    const auditPanel = screen.getByLabelText("Run execution audit summary");
    expect(auditPanel).toHaveTextContent("Execution Steps (3)");
    expect(auditPanel).toHaveTextContent("grasp-cube");
    expect(auditPanel).toHaveTextContent("MOTION_COLLISION");

    // Replay in Forge is removed from Observe until Forge physics runtime is live
    expect(screen.queryByRole("button", { name: /Replay in Forge/i })).not.toBeInTheDocument();
  });

  it("shows Replay loading / retry state instead of false Go to Operate redirect when an IDE run exists and associates local-machine runs cleanly", () => {
    const parsed = validateRobotConfigYaml(MACHINE_YAML);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const localIdeRun: ReplayRunSummary = {
      ...THIS_MACHINE_RUN,
      run_id: "33333333-4444-4555-8666-777777777777",
      session_id: "orion-logistics-mission",
      machine_id: "local-machine",
      result: "completed",
      stop_reason: "program_completed",
    };

    expect(runBelongsToMachine(localIdeRun, ["discobolus-cell-01"], true)).toBe(true);
    expect(runBelongsToMachine(OTHER_MACHINE_RUN, ["discobolus-cell-01"], true)).toBe(false);

    const onSelectRun = vi.fn();
    render(
      <ReplayTimelineView
        machineId="discobolus-cell-01"
        machineName="HIYELX Discobolus A6"
        robotConfig={parsed.config}
        connectedOrigin="http://127.0.0.1:8765"
        liveRuns={[localIdeRun, OTHER_MACHINE_RUN]}
        liveTimeline={null}
        isLoadingTimeline={false}
        timelineError="StudioHost busy"
        onSelectRun={onSelectRun}
        onRefreshRuns={() => {}}
        onCorrelateFault={() => {}}
        onOpenOperate={() => {}}
      />,
    );

    expect(screen.queryByLabelText("No machine runs empty state")).not.toBeInTheDocument();
    const loadingCard = screen.getByLabelText("Replay timeline loading state");
    expect(loadingCard).toHaveTextContent("Could Not Load 3D Replay");
    expect(loadingCard).toHaveTextContent("StudioHost busy");
    fireEvent.click(within(loadingCard).getByRole("button", { name: /Retry Load/i }));
    expect(onSelectRun).toHaveBeenCalledWith(localIdeRun.run_id);
  });

  it("shows an honest machine-scoped empty state in Replay when this machine has no runs yet", () => {
    const parsed = validateRobotConfigYaml(MACHINE_YAML);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const onOpenOperate = vi.fn();

    render(
      <ReplayTimelineView
        machineId="discobolus-cell-01"
        machineName="HIYELX Discobolus A6"
        robotConfig={parsed.config}
        connectedOrigin={null}
        liveRuns={[OTHER_MACHINE_RUN]}
        liveTimeline={null}
        onSelectRun={() => {}}
        onRefreshRuns={() => {}}
        onCorrelateFault={() => {}}
        onOpenOperate={onOpenOperate}
      />,
    );

    expect(screen.getByLabelText("No machine runs empty state")).toHaveTextContent(
      "No Recorded Runs for HIYELX Discobolus A6",
    );
    expect(screen.queryByText("arm-6dof-sim")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Go to Operate/i }));
    expect(onOpenOperate).toHaveBeenCalledTimes(1);
  });

  it("unifies clean live multi-joint telemetry with embedded structured Logs & Fault Inspector in MonitorView (zero fake test buttons)", () => {
    const copied: string[] = [];
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: vi.fn(async (text: string) => {
          copied.push(text);
        }),
      },
    });

    const onClearLogs = vi.fn();
    const onOpenOperate = vi.fn();
    const logs: readonly StructuredLogRecord[] = [
      {
        schema_version: "1",
        sequence_number: 8,
        timestamp_utc: "2026-12-22T10:01:00Z",
        level: "ERROR",
        source: "discobolus-cell-01.python_sdk",
        correlation_id: "live-rev-8",
        fault_code: "MOTION_COLLISION",
        message: "Planned motion collided with obs-divider-wall",
      },
      {
        schema_version: "1",
        sequence_number: 7,
        timestamp_utc: "2026-12-22T10:00:30Z",
        level: "INFO",
        source: "discobolus-cell-01.python_sdk",
        correlation_id: "live-rev-7",
        fault_code: null,
        message: "Executed 'grasp-cube' (rev 12)",
      },
    ];

    render(
      <MonitorView
        machineName="HIYELX Discobolus A6"
        status="live"
        frames={[]}
        connectedOrigin="http://127.0.0.1:8765"
        hostHealth={{
          status: "online",
          latencyMs: 4,
          lastCheckedAt: "2026-12-22T10:00:00Z",
          hostVersion: "1.2.5",
          appVersion: "1.2.5",
        }}
        liveExternalState={SAMPLE_LIVE_STATE}
        liveMachineSamples={SAMPLE_LIVE_SAMPLES}
        logs={logs}
        onClearLogs={onClearLogs}
        onOpenOperate={onOpenOperate}
      />,
    );

    // No fake test buttons or redundant Launch URL inputs
    expect(screen.queryByRole("button", { name: /Sample Frame/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Simulate Deadline Fault/i })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Local Studio Host launch URL")).not.toBeInTheDocument();

    // Real live machine telemetry + gripper + bound HAL components
    expect(screen.getByText("ONLINE · 4 ms")).toBeInTheDocument();
    expect(screen.getByText("Joint Positions (°)")).toBeInTheDocument();
    expect(screen.getByText("45 mm")).toBeInTheDocument();
    expect(screen.getByText("arm-1")).toBeInTheDocument();

    // Embedded Logs & Fault Inspector
    const logsSection = screen.getByLabelText("Monitor Logs and Fault Inspector");
    expect(logsSection).toHaveTextContent("MOTION_COLLISION");
    expect(logsSection).toHaveTextContent(
      "Planned motion collided with a safety obstacle or robot link",
    );

    // Filter logs to Errors only, copy JSONL, clear logs, and jump to Operate
    const severityBar = screen.getByLabelText("Log severity filters");
    fireEvent.click(within(severityBar).getByRole("button", { name: /Errors \(1\)/i }));
    expect(logsSection).toHaveTextContent("1/2");

    fireEvent.click(screen.getByRole("button", { name: "Copy logs as JSONL" }));
    expect(copied.some((c) => c.includes('"fault_code":"MOTION_COLLISION"'))).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Clear machine logs" }));
    expect(onClearLogs).toHaveBeenCalledTimes(1);

    fireEvent.click(within(logsSection).getByRole("button", { name: /Open Operate/i }));
    expect(onOpenOperate).toHaveBeenCalledTimes(1);
  });

  it("renders live HIYELX Shield Intervention Timeline and HIL Real-to-Sim RMSE evidence cards in MonitorView", () => {
    const sampleHil: HilComparisonReport = {
      robot_id: "so-101-bench",
      profile_name: "so-101-sts3215-sysid",
      provenance_source: "sysid_measured",
      trace_source_kind: "physical_bench",
      sample_count: 50,
      dt_s: 0.02,
      max_rmse_deg_threshold: 5.0,
      overall_position_rmse_rad: 0.0143,
      overall_position_rmse_deg: 0.82,
      worst_joint: "elbow_flex",
      worst_joint_rmse_deg: 1.15,
      mean_velocity_rmse_rad_s: 0.09,
      mean_torque_rmse_nm: 0.04,
      mean_estimated_lag_ms: 4.5,
      passed: true,
      safety_disclaimer: "Engineering dynamics baseline; not certified functional safety.",
      joints: [
        {
          joint_name: "shoulder_pan",
          position_rmse_rad: 0.011,
          position_rmse_deg: 0.63,
          max_abs_error_rad: 0.02,
          max_abs_error_deg: 1.15,
          velocity_rmse_rad_s: 0.07,
          torque_rmse_nm: 0.03,
          estimated_lag_ms: 4.0,
        },
        {
          joint_name: "elbow_flex",
          position_rmse_rad: 0.02,
          position_rmse_deg: 1.15,
          max_abs_error_rad: 0.035,
          max_abs_error_deg: 2.01,
          velocity_rmse_rad_s: 0.11,
          torque_rmse_nm: 0.05,
          estimated_lag_ms: 5.0,
        },
      ],
    };

    const sampleProof: ObserveProofResponse = {
      schema_version: "1",
      safety_disclaimer: "Best-effort software engineering baseline.",
      shield_timeline: {
        summary: {
          total_evaluations: 3,
          allow_count: 1,
          clipped_count: 1,
          safe_stop_count: 1,
          max_latency_ms: 0.42,
        },
        events: [
          {
            event_id: "shield-00003",
            sequence: 3,
            timestamp_utc: "2026-12-27T10:00:03Z",
            robot_id: "so-101-bench",
            policy_id: "act-so101-v1",
            scenario: "nan_attack",
            verdict: "safe_stop",
            passed: false,
            latency_ms: 0.42,
            min_clearance_m: 0.042,
            peak_torque_ratio: 0.35,
            clipped_joints: [],
            violation_codes: ["NAN_ACTION"],
            violation_messages: ["Non-finite action target rejected before hardware dispatch"],
          },
          {
            event_id: "shield-00002",
            sequence: 2,
            timestamp_utc: "2026-12-27T10:00:02Z",
            robot_id: "so-101-bench",
            policy_id: "act-so101-v1",
            scenario: "limit_clip",
            verdict: "clipped",
            passed: true,
            latency_ms: 0.31,
            min_clearance_m: 0.05,
            peak_torque_ratio: 0.4,
            clipped_joints: ["shoulder_pan"],
            violation_codes: [],
            violation_messages: [],
          },
          {
            event_id: "shield-00001",
            sequence: 1,
            timestamp_utc: "2026-12-27T10:00:01Z",
            robot_id: "so-101-bench",
            policy_id: "act-so101-v1",
            scenario: "nominal",
            verdict: "allow",
            passed: true,
            latency_ms: 0.25,
            min_clearance_m: 0.06,
            peak_torque_ratio: 0.28,
            clipped_joints: [],
            violation_codes: [],
            violation_messages: [],
          },
        ],
      },
      hil_reports: [sampleHil],
    };

    const onRefresh = vi.fn();
    render(
      <MonitorView
        machineName="LeRobot SO-101"
        status="live"
        frames={[]}
        connectedOrigin="http://127.0.0.1:8765"
        observeProof={sampleProof}
        onRefreshObserveProof={onRefresh}
      />,
    );

    const shieldCard = screen.getByLabelText("HIYELX Shield Intervention Timeline");
    expect(shieldCard).toHaveTextContent("1 Safe-Stop");
    expect(shieldCard).toHaveTextContent("NAN_ACTION");
    expect(shieldCard).toHaveTextContent("act-so101-v1");
    expect(shieldCard).toHaveTextContent("0.42 ms");

    // Filter Shield timeline down to Safe-Stop verdicts only
    const shieldFilterBar = within(shieldCard).getByLabelText("Shield verdict filters");
    fireEvent.click(within(shieldFilterBar).getByRole("button", { name: "Safe-Stop" }));
    expect(shieldCard).toHaveTextContent("nan_attack");
    expect(shieldCard).not.toHaveTextContent("limit_clip");

    fireEvent.click(within(shieldCard).getByRole("button", { name: "Refresh Observe proof telemetry" }));
    expect(onRefresh).toHaveBeenCalledTimes(1);

    const hilCard = screen.getByLabelText("HIL Real-to-Sim RMSE Evidence");
    expect(hilCard).toHaveTextContent("PASS · 0.82°");
    expect(hilCard).toHaveTextContent("sysid_measured");
    expect(hilCard).toHaveTextContent("so-101-sts3215-sysid");
    expect(hilCard).toHaveTextContent("elbow_flex");
    expect(hilCard).toHaveTextContent("4.5 ms");
  });
});
