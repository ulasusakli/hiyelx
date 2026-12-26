import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  LiveMachineCommandPayload,
  ReplayTimeline,
  StudioApiClient,
} from "@hiyelx/api-client";
import { validateRobotConfigYaml } from "@hiyelx/config-engine";
import { buildKinematicChainFromRobotConfig } from "@hiyelx/kinematics-engine";
import { StudioApp } from "../../apps/desktop/src/app/StudioApp.tsx";
import {
  SAVED_POSES_STORAGE_PREFIX,
  WAYPOINTS_STORAGE_PREFIX,
  persistSavedPoses,
  persistSavedWaypoints,
} from "../../features/kinematics/savedPoses.ts";
import {
  LOCAL_REPLAYS_STORAGE_KEY,
  executeOrderedStudioHostSync,
  loadLocalReplayTimelinesByMachine,
  purgeMachineLocalStorage,
  recordLocalReplayTimelineForMachine,
  removeMachineKeysFromMap,
  resolveMachineEnvironment,
  sanitizeMachineStorageKey,
  saveLocalReplayTimelinesByMachine,
  type StudioHostSyncTracker,
} from "../../features/shell/machineStateStore.ts";
import { useStudioUiStore } from "../../features/shell/uiStore.ts";
import { createDefaultSharedScene } from "../../features/simulation/sceneTypes.ts";
import { seedDemoWorkspaceInStorage } from "../helpers/seedDemoWorkspace.ts";

const SAMPLE_ARM_YAML = `schema_version: "2"
robot:
  id: arm-phase1
  name: Phase 1 Arm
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
    frame:
      parent: world
      translation: { x: 0, y: 0, z: 0 }
      orientation:
        type: ov_degrees
        value: { x: 0, y: 0, z: 1, th: 0 }
    settings:
      arm-model: discobolus-a6
      simulate-time: true
      speed: 1.5
  - id: gripper-1
    category: actuator
    model: sim.gripper
    depends_on: []
    frame:
      parent: arm-1
      translation: { x: 0, y: 0, z: 196 }
      orientation:
        type: ov_degrees
        value: { x: 0, y: 0, z: 1, th: 0 }
    settings:
      min_aperture_m: 0.0
      max_aperture_m: 0.08
`;

function makeTimeline(runId: string, label: string, machineId: string): ReplayTimeline {
  return {
    schema_version: "1",
    total_duration_ms: 1200,
    fault_count: 0,
    run: {
      run_id: runId,
      session_id: label,
      machine_id: machineId,
      started_at: "2026-12-22T20:00:00.000Z",
      ended_at: "2026-12-22T20:00:01.200Z",
      result: "completed",
      stop_reason: "trajectory_completed",
      platform: "studio",
      package_version: "1.4.0",
      event_count: 2,
      duration_ms: 1200,
    },
    frames: [
      {
        sequence: 0,
        offset_ms: 0,
        recorded_at: "2026-12-22T20:00:00.000Z",
        resource_identity: machineId,
        event_type: "motion_start",
        outcome: "succeeded",
        severity: "info",
        summary: `Started ${label}`,
        lifecycle_state: "running",
        health_status: "healthy",
        fault_code: null,
        active_resources: [],
        joint_positions_rad: { joint_1: 0, joint_2: 0 },
      },
      {
        sequence: 1,
        offset_ms: 1200,
        recorded_at: "2026-12-22T20:00:01.200Z",
        resource_identity: machineId,
        event_type: "motion_finish",
        outcome: "succeeded",
        severity: "info",
        summary: `Finished ${label}`,
        lifecycle_state: "running",
        health_status: "healthy",
        fault_code: null,
        active_resources: [],
        joint_positions_rad: { joint_1: 0.4, joint_2: -0.2 },
      },
    ],
  };
}

afterEach(() => {
  cleanup();
  useStudioUiStore.setState({
    activeView: "projects",
    activeProfile: "sim",
    selectedNodeId: null,
    activeEdgeKind: "dependency",
    commandPaletteOpen: false,
  });
});

describe("Phase 1 — Canonical Machine Identity, Ordered StudioHost Sync & Isolated Observe Persistence", () => {
  it("executes StudioHost sync strictly in order (sync_config -> sync_environment -> sync_named_poses), deduplicates identical runs, and only re-sends changed stages", async () => {
    window.localStorage.clear();
    const parsed = validateRobotConfigYaml(SAMPLE_ARM_YAML);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const chain = buildKinematicChainFromRobotConfig(parsed.config, null);
    expect(chain).not.toBeNull();
    if (!chain) return;

    const sceneA = createDefaultSharedScene(0.75);
    const sent: LiveMachineCommandPayload[] = [];
    const client = {
      sendMachineCommand: vi.fn(async (payload: LiveMachineCommandPayload) => {
        sent.push(payload);
        return { ok: true };
      }),
    } as unknown as StudioApiClient;

    const tracker: StudioHostSyncTracker = {
      configKey: null,
      envKey: null,
      posesKey: null,
    };

    // 1. Initial sync sends exact ordered sequence with canonical machine_id
    await executeOrderedStudioHostSync(
      {
        client,
        machineId: "mach-discobolus-01",
        machineName: "Discobolus Cell",
        robotYaml: SAMPLE_ARM_YAML,
        robotConfig: parsed.config,
        chain,
        archetype: "arm",
        sharedScene: sceneA,
        legacyPoseKeys: ["arm-phase1"],
      },
      tracker,
      () => false,
    );

    expect(sent.map((c) => c.action)).toEqual([
      "sync_config",
      "sync_environment",
      "sync_named_poses",
    ]);
    const cfgCmd = sent[0]!;
    expect(cfgCmd.action).toBe("sync_config");
    if (cfgCmd.action === "sync_config") {
      expect(cfgCmd.machine_id).toBe("mach-discobolus-01");
      expect(cfgCmd.machine_name).toBe("Discobolus Cell");
    }

    // 2. Identical sync sends ZERO duplicate requests
    sent.length = 0;
    await executeOrderedStudioHostSync(
      {
        client,
        machineId: "mach-discobolus-01",
        machineName: "Discobolus Cell",
        robotYaml: SAMPLE_ARM_YAML,
        robotConfig: parsed.config,
        chain,
        archetype: "arm",
        sharedScene: sceneA,
        legacyPoseKeys: ["arm-phase1"],
      },
      tracker,
      () => false,
    );
    expect(sent).toHaveLength(0);

    // 3. Updating ONLY Working Environment sends ONLY sync_environment
    const sceneB = {
      ...sceneA,
      obstacles: [
        ...sceneA.obstacles,
        {
          id: "extra-pillar",
          label: "Safety Pillar",
          shape: "box" as const,
          x: 0.35,
          y: 0.25,
          z: 0.12,
          sizeM: 0.1,
          sizeXyz: [0.1, 0.1, 0.24] as const,
          color: "#f59e0b",
        },
      ],
    };
    await executeOrderedStudioHostSync(
      {
        client,
        machineId: "mach-discobolus-01",
        machineName: "Discobolus Cell",
        robotYaml: SAMPLE_ARM_YAML,
        robotConfig: parsed.config,
        chain,
        archetype: "arm",
        sharedScene: sceneB,
        legacyPoseKeys: ["arm-phase1"],
      },
      tracker,
      () => false,
    );
    expect(sent.map((c) => c.action)).toEqual(["sync_environment"]);

    // 4. Switching to a different canonical machineId re-runs all 3 stages in order
    sent.length = 0;
    await executeOrderedStudioHostSync(
      {
        client,
        machineId: "mach-kouros-02",
        machineName: "Kouros Bench",
        robotYaml: SAMPLE_ARM_YAML,
        robotConfig: parsed.config,
        chain,
        archetype: "arm",
        sharedScene: sceneB,
        legacyPoseKeys: [],
      },
      tracker,
      () => false,
    );
    expect(sent.map((c) => c.action)).toEqual([
      "sync_config",
      "sync_environment",
      "sync_named_poses",
    ]);
    if (sent[0]?.action === "sync_config") {
      expect(sent[0].machine_id).toBe("mach-kouros-02");
    }
  });

  it("persists machine-scoped local Observe Replay timelines, migrates legacy environments, and purges all machine artifacts on deletion", () => {
    window.localStorage.clear();

    // 1. Environment resolution prefers canonical machineId, falls back to legacy projectId
    const legacyScene = createDefaultSharedScene(0.45);
    const canonicalScene = createDefaultSharedScene(0.85);
    expect(
      resolveMachineEnvironment(
        { "proj-legacy": legacyScene },
        { machineId: "mach-1", projectId: "proj-legacy", template: "6-dof-arm" },
      ),
    ).toBe(legacyScene);
    expect(
      resolveMachineEnvironment(
        { "proj-legacy": legacyScene, "mach-1": canonicalScene },
        { machineId: "mach-1", projectId: "proj-legacy", template: "6-dof-arm" },
      ),
    ).toBe(canonicalScene);

    // 2. Local Observe Replay timelines persist cleanly per machine in localStorage
    let store: Readonly<Record<string, readonly ReplayTimeline[]>> = {};
    store = recordLocalReplayTimelineForMachine(
      store,
      "mach-alpha",
      makeTimeline("run-a1", "alpha-pick-01", "stale-id"),
    );
    store = recordLocalReplayTimelineForMachine(
      store,
      "mach-beta",
      makeTimeline("run-b1", "beta-patrol-01", "mach-beta"),
    );
    saveLocalReplayTimelinesByMachine(store);

    const reloaded = loadLocalReplayTimelinesByMachine();
    expect(reloaded["mach-alpha"]).toHaveLength(1);
    expect(reloaded["mach-alpha"]?.[0]?.run.machine_id).toBe("mach-alpha");
    expect(reloaded["mach-alpha"]?.[0]?.run.session_id).toBe("alpha-pick-01");
    expect(reloaded["mach-beta"]).toHaveLength(1);
    expect(reloaded["mach-beta"]?.[0]?.run.session_id).toBe("beta-patrol-01");

    // Corrupted JSON recovers cleanly
    window.localStorage.setItem(LOCAL_REPLAYS_STORAGE_KEY, "{not-json");
    expect(loadLocalReplayTimelinesByMachine()).toEqual({});

    // 3. Machine deletion purges ONLY the deleted machine's localStorage poses, waypoints, and state maps
    const alphaKey = sanitizeMachineStorageKey("mach-alpha");
    const betaKey = sanitizeMachineStorageKey("mach-beta");
    persistSavedPoses(alphaKey, [
      { slot: 1, name: "Zero", builtin: true, jointsDeg: { joint_1: 0 }, updatedBy: "studio" },
      { slot: 2, name: "Alpha Pick", builtin: false, jointsDeg: { joint_1: 30 }, updatedBy: "studio" },
    ]);
    persistSavedPoses(betaKey, [
      { slot: 1, name: "Zero", builtin: true, jointsDeg: { joint_1: 0 }, updatedBy: "studio" },
      { slot: 2, name: "Beta Pick", builtin: false, jointsDeg: { joint_1: -20 }, updatedBy: "studio" },
    ]);
    persistSavedWaypoints(alphaKey, [
      {
        id: "step-1",
        name: "Home",
        joints: { joint_1: 0 },
        action: "move",
        gripperApertureM: 0.06,
        dwellS: 0,
        blendRadiusM: 0,
        speedScale: 0.85,
        space: "joint",
        targetObjectId: null,
      },
    ]);
    persistSavedWaypoints(betaKey, [
      {
        id: "step-1",
        name: "Home",
        joints: { joint_1: 0 },
        action: "move",
        gripperApertureM: 0.06,
        dwellS: 0,
        blendRadiusM: 0,
        speedScale: 0.85,
        space: "joint",
        targetObjectId: null,
      },
    ]);

    purgeMachineLocalStorage({ machineId: "mach-alpha", projectId: "proj-alpha" });
    expect(window.localStorage.getItem(`${SAVED_POSES_STORAGE_PREFIX}${alphaKey}`)).toBeNull();
    expect(window.localStorage.getItem(`${WAYPOINTS_STORAGE_PREFIX}${alphaKey}`)).toBeNull();
    // Sibling machine beta remains completely intact
    expect(window.localStorage.getItem(`${SAVED_POSES_STORAGE_PREFIX}${betaKey}`)).not.toBeNull();
    expect(window.localStorage.getItem(`${WAYPOINTS_STORAGE_PREFIX}${betaKey}`)).not.toBeNull();

    const cleanedMap = removeMachineKeysFromMap(
      { "mach-alpha": [1], "proj-alpha": [2], "mach-beta": [3] },
      "mach-alpha",
      "proj-alpha",
    );
    expect(cleanedMap).toEqual({ "mach-beta": [3] });
  });

  it("isolates Observe Replay runs across machines and persists Operate runs across full StudioApp reload", () => {
    window.localStorage.clear();
    seedDemoWorkspaceInStorage();

    const { unmount } = render(<StudioApp />);

    // Open Discobolus A6 from Fleet -> Operate -> record named sequence -> verify in Observe
    fireEvent.click(screen.getByRole("button", { name: "HIYELX Discobolus A6 · Cell #01" }));
    fireEvent.click(screen.getByRole("button", { name: "Operate" }));
    fireEvent.click(screen.getByRole("button", { name: "Joints" }));
    fireEvent.change(screen.getByLabelText("joint_1 degrees"), { target: { value: "28" } });
    fireEvent.click(screen.getByRole("button", { name: /Record Waypoint/ }));
    fireEvent.change(screen.getByLabelText("Observe run name"), {
      target: { value: "discobolus-persist-01" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Run & Record Sequence/ }));

    fireEvent.click(screen.getByRole("button", { name: "Inspect recorded run in Observe Replay" }));
    expect(screen.getByLabelText("Persisted runtime runs")).toHaveTextContent(
      "discobolus-persist-01",
    );

    // Return to Fleet -> open Kouros S5 -> Observe MUST NOT show Discobolus's run!
    fireEvent.click(screen.getByRole("button", { name: "Fleet" }));
    fireEvent.click(screen.getByRole("button", { name: "HIYELX Kouros S5 · Bench #01" }));
    fireEvent.click(screen.getByRole("button", { name: "Observe" }));
    expect(screen.getByLabelText("Persisted runtime runs")).not.toHaveTextContent(
      "discobolus-persist-01",
    );

    // Full reload (unmount + remount StudioApp) -> Discobolus's recorded Observe run still persists!
    unmount();
    useStudioUiStore.setState({ activeView: "projects" });
    render(<StudioApp />);
    fireEvent.click(screen.getByRole("button", { name: "HIYELX Discobolus A6 · Cell #01" }));
    fireEvent.click(screen.getByRole("button", { name: "Observe" }));
    expect(screen.getByLabelText("Persisted runtime runs")).toHaveTextContent(
      "discobolus-persist-01",
    );
  });
});
