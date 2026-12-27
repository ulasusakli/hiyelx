import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  liveMachineStateSchema,
  type LiveMachineState,
  type LiveWorldObject,
} from "@hiyelx/api-client";
import { validateRobotConfigYaml } from "@hiyelx/config-engine";
import { getPresetKinematicChain } from "@hiyelx/kinematics-engine";
import { createMachineRecord } from "@hiyelx/workspace-engine";
import { StudioApp } from "../../apps/desktop/src/app/StudioApp.tsx";
import { seedDemoWorkspaceInStorage } from "../helpers/seedDemoWorkspace.ts";
import { KinematicsLabView } from "../../features/kinematics/KinematicsLabView.tsx";
import { MachineStatusPopover } from "../../features/shell/MachineStatusPopover.tsx";
import { resolveEffectiveHostState } from "../../features/shell/hostHealth.ts";
import { useStudioUiStore } from "../../features/shell/uiStore.ts";
import { SimulationStageView } from "../../features/simulation/SimulationStageView.tsx";
import {
  extractIncomingSdkJoints,
  interpolateJointMaps,
} from "../../features/simulation/sdkPoseInterpolation.ts";

const PALLETIZER_YAML = `schema_version: "2"
backend: sim
physics_engine: kinematic
robot:
  id: palletizer-101
  name: Palletizer 101
  version: "1.0.0"
components:
  - id: arm-1
    category: actuator
    model: sim.arm
    frame:
      parent: world
      translation: { x: 0, y: 0, z: 0 }
      orientation: { type: ov_degrees, value: { x: 0, y: 0, z: 1, th: 0 } }
    settings:
      arm-model: discobolus-a6
      simulate-time: true
      speed: 1.5
  - id: gripper-1
    category: actuator
    model: sim.gripper
    frame:
      parent: arm-1
      translation: { x: 0, y: 0, z: 196 }
      orientation: { type: ov_degrees, value: { x: 0, y: 0, z: 1, th: 0 } }
    settings:
      grab_delay_ms: 250
`;

const SAMPLE_WORLD_OBJECTS: readonly LiveWorldObject[] = [
  {
    id: "pallet-box-0",
    parent: "world",
    shape: "box",
    position_m: [0.35, 0.12, 0.04],
    size_m: [0.08, 0.08, 0.08],
    orientation_ov_deg: [0, 0, 1, 0],
    color: "#3b82f6",
    label: "Pallet Box 0",
  },
  {
    id: "held-box-1",
    parent: "gripper-1",
    shape: "box",
    position_m: [0, 0, 0.04],
    size_m: [0.07, 0.07, 0.07],
    orientation_ov_deg: [0, 0, 1, 0],
    color: "#f59e0b",
    label: "Held Box 1",
  },
];

function makeLiveState(overrides: Partial<LiveMachineState> = {}): LiveMachineState {
  return {
    schema_version: "1",
    machine_id: "palletizer-101",
    machine_name: "Palletizer 101",
    revision: 4,
    command_revision: 2,
    resources: [
      { id: "arm-1", model: "sim.arm", category: "actuator", parent: "world" },
      { id: "gripper-1", model: "sim.gripper", category: "actuator", parent: "arm-1" },
    ],
    joint_names: ["joint_1", "joint_2", "joint_3", "joint_4", "joint_5", "joint_6"],
    joint_positions_rad: {
      joint_1: 0,
      joint_2: -0.7854,
      joint_3: -0.5236,
      joint_4: 0,
      joint_5: 1.0472,
      joint_6: 0,
    },
    joint_positions_deg: {
      joint_1: 0,
      joint_2: -45,
      joint_3: -30,
      joint_4: 0,
      joint_5: 60,
      joint_6: 0,
    },
    gripper_apertures_m: { "gripper-1": 0.02 },
    safe_stopped: false,
    last_command: "world.set:held-box-1",
    last_source: "python_sdk",
    world_objects: [...SAMPLE_WORLD_OBJECTS],
    updated_at_utc: "2026-12-15T19:00:00Z",
    ...overrides,
  };
}

beforeEach(() => {
  window.localStorage.clear();
});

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

describe("HIYELX v1.3.2 (Phase 2) — Live World Objects, ONLINE Machine Popover & Smooth SDK Interpolation", () => {
  it("validates liveMachineStateSchema with world_objects, keeps backward compatibility when omitted, and rejects invalid shapes", () => {
    const withObjects = liveMachineStateSchema.safeParse({
      ...makeLiveState(),
      base_pose_2d: { x: 0.5, y: 0.25, theta: 1.5708 },
    });
    expect(withObjects.success).toBe(true);
    if (withObjects.success) {
      expect(withObjects.data.world_objects).toHaveLength(2);
      expect(withObjects.data.world_objects?.[1]?.parent).toBe("gripper-1");
      expect(withObjects.data.base_pose_2d?.x).toBeCloseTo(0.5, 4);
    }

    expect(
      liveMachineStateSchema.safeParse({
        ...makeLiveState(),
        base_pose_2d: { x: Number.NaN, y: 0, theta: 0 },
      }).success,
    ).toBe(false);

    const legacyPayload = { ...makeLiveState() };
    delete (legacyPayload as { world_objects?: unknown }).world_objects;
    expect(liveMachineStateSchema.safeParse(legacyPayload).success).toBe(true);

    const invalidPayload = makeLiveState({
      world_objects: [
        {
          ...SAMPLE_WORLD_OBJECTS[0]!,
          shape: "pyramid" as unknown as "box",
        },
      ],
    });
    expect(liveMachineStateSchema.safeParse(invalidPayload).success).toBe(false);
  });

  it("extracts clamped SDK joint diffs, ignores stationary world-only updates, and eases smoothly with cubic ease-out", () => {
    const chain = getPresetKinematicChain("6-dof-arm");
    const start: Record<string, number> = {
      joint_1: 0,
      joint_2: 0,
      joint_3: 0,
      joint_4: 0,
      joint_5: 0,
      joint_6: 0,
    };

    const moved = extractIncomingSdkJoints(chain, start, makeLiveState());
    expect(moved.changed).toBe(true);
    expect(moved.targetJoints.joint_2).toBeCloseTo(-0.7854, 4);

    // Repeating exact same joint targets (e.g. a world.set_box command) reports changed=false
    const stationary = extractIncomingSdkJoints(chain, moved.targetJoints, makeLiveState());
    expect(stationary.changed).toBe(false);

    // Cubic ease-out at t=0, t=0.5 (1 - 0.5^3 = 0.875), and t=1
    const mid = interpolateJointMaps(start, moved.targetJoints, 0.5);
    expect(mid.joint_2).toBeCloseTo(-0.7854 * 0.875, 4);
    const end = interpolateJointMaps(start, moved.targetJoints, 1);
    expect(end.joint_2).toBeCloseTo(-0.7854, 4);

    // Reconciles split-key alias payloads where joint_1..joint_6 stayed at 0 while shoulder_pan..wrist_yaw moved
    const splitKeyState = makeLiveState({
      joint_names: [
        "joint_1",
        "joint_2",
        "joint_3",
        "joint_4",
        "joint_5",
        "joint_6",
        "shoulder_pan",
        "shoulder_lift",
        "elbow_flex",
        "wrist_roll",
        "wrist_pitch",
        "wrist_yaw",
      ],
      joint_positions_rad: {
        joint_1: 0,
        joint_2: 0,
        joint_3: 0,
        joint_4: 0,
        joint_5: 0,
        joint_6: 0,
        shoulder_pan: -0.3,
        shoulder_lift: -0.65,
        elbow_flex: 1.4,
        wrist_roll: 0.1,
        wrist_pitch: 0.8,
        wrist_yaw: 0,
      },
    });
    const reconciled = extractIncomingSdkJoints(chain, start, splitKeyState);
    expect(reconciled.changed).toBe(true);
    expect(reconciled.targetJoints.joint_1).toBeCloseTo(-0.3, 4);
    expect(reconciled.targetJoints.joint_2).toBeCloseTo(-0.65, 4);
    expect(reconciled.targetJoints.joint_3).toBeCloseTo(1.4, 4);
    expect(reconciled.targetJoints.joint_5).toBeCloseTo(0.8, 4);
  });

  it("renders honest OFFLINE and ONLINE states in MachineStatusPopover with Ping feedback, Reconnect, and api-key.json actions", async () => {
    const machine = createMachineRecord({
      machineName: "Palletizer 101",
      workspaceId: "ws-local",
      locationId: "loc-rd",
      archetype: "manipulator",
      primaryProjectId: "proj-palletizer",
      existingMachines: {},
    });
    const onSetup = vi.fn();
    const onConnect = vi.fn();
    const onDisconnect = vi.fn();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    const { rerender } = render(
      <MachineStatusPopover
        machine={machine}
        connectedOrigin={null}
        capabilityToken={null}
        connectionError={null}
        physicsEngine="kinematic"
        resourceCount={2}
        frameCount={2}
        liveExternalState={null}
        onOpenSetupInstructions={onSetup}
        onConnectLaunchUrl={onConnect}
        onDisconnectHost={onDisconnect}
      />,
    );

    const trigger = screen.getByRole("button", { name: "Toggle machine connection status" });
    expect(trigger).toHaveTextContent("OFFLINE");
    fireEvent.click(trigger);

    const dialog = screen.getByRole("dialog", { name: "Machine live connection status" });
    expect(dialog).toHaveTextContent("palletizer-101-main");
    expect(dialog).toHaveTextContent("Disconnected");
    expect(dialog).toHaveTextContent(
      "uv run hiyelx studio --web --port 8765 --write-credentials api-key.json",
    );

    fireEvent.change(within(dialog).getByLabelText("StudioHost launch URL"), {
      target: { value: "http://127.0.0.1:8765/app/#capability=tok123" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: /Attach/i }));
    expect(onConnect).toHaveBeenCalledWith("http://127.0.0.1:8765/app/#capability=tok123");

    const onPing = vi.fn().mockResolvedValue({ ok: true, latencyMs: 7, hostVersion: "0.9.0" });
    const onReconnect = vi.fn();

    // Switch to live connected StudioHost state
    rerender(
      <MachineStatusPopover
        machine={machine}
        connectedOrigin="http://127.0.0.1:8765"
        lastLaunchUrl="http://127.0.0.1:8765/app/#capability=live-capability-token-43chars-example-00000"
        hostHealth={{
          status: "online",
          latencyMs: 12,
          lastCheckedAt: "2026-12-18T12:00:00.000Z",
          hostVersion: "0.9.0",
          appVersion: "1.4.3",
        }}
        capabilityToken="live-capability-token-43chars-example-00000"
        connectionError={null}
        physicsEngine="mujoco"
        resourceCount={2}
        frameCount={2}
        liveExternalState={makeLiveState()}
        onPingHost={onPing}
        onReconnectHost={onReconnect}
        onOpenSetupInstructions={onSetup}
        onConnectLaunchUrl={onConnect}
        onDisconnectHost={onDisconnect}
      />,
    );

    expect(trigger).toHaveTextContent("ONLINE");
    expect(trigger).toHaveTextContent("12 ms");
    expect(trigger).toHaveTextContent("SDK");
    const liveDialog = screen.getByRole("dialog", { name: "Machine live connection status" });
    expect(liveDialog).toHaveTextContent("Live · 12 ms");
    expect(liveDialog).toHaveTextContent("Host v0.9.0");
    expect(liveDialog).toHaveTextContent("HIYELX Forge · 500 Hz");
    expect(liveDialog).toHaveTextContent("127.0.0.1:8765");
    expect(liveDialog).toHaveTextContent("2 resources · 2 frames");
    expect(liveDialog).toHaveTextContent("world.set:held-box-1");
    expect(liveDialog).toHaveTextContent("2 obj");
    expect(liveDialog).toHaveTextContent("Python SDK");

    // Streamlined popover has zero .env / connect.py dark snippet clutter
    expect(within(liveDialog).queryByRole("tablist", { name: "IDE connection files" })).not.toBeInTheDocument();

    // Ping triggers real health check and renders explicit inline Pong RTT feedback
    fireEvent.click(within(liveDialog).getByRole("button", { name: /^Ping$/i }));
    await waitFor(() => {
      expect(onPing).toHaveBeenCalledTimes(1);
      expect(within(liveDialog).getByLabelText("Host ping feedback")).toHaveTextContent(
        "Pong · 7 ms RTT · Host v0.9.0",
      );
    });

    // Canonical api-key.json 1-click Copy matches Connect tab format
    fireEvent.click(within(liveDialog).getByRole("button", { name: "Copy api-key.json" }));
    expect(writeText).toHaveBeenCalledTimes(1);
    const copiedJson = JSON.parse(writeText.mock.calls[0]![0] as string) as Record<string, string>;
    expect(copiedJson.address).toBe("http://127.0.0.1:8765");
    expect(copiedJson.key_id).toBe("machine-default");
    expect(copiedJson.key).toBe("live-capability-token-43chars-example-00000");

    // Reconnect 1-click flow when offline with a previous session URL
    rerender(
      <MachineStatusPopover
        machine={machine}
        connectedOrigin={null}
        lastLaunchUrl="http://127.0.0.1:8765/app/#capability=live-capability-token-43chars-example-00000"
        hostHealth={null}
        capabilityToken={null}
        connectionError={null}
        physicsEngine="mujoco"
        resourceCount={2}
        frameCount={2}
        liveExternalState={null}
        onPingHost={onPing}
        onReconnectHost={onReconnect}
        onOpenSetupInstructions={onSetup}
        onConnectLaunchUrl={onConnect}
        onDisconnectHost={onDisconnect}
      />,
    );
    const offlineReconnectDialog = screen.getByRole("dialog", { name: "Machine live connection status" });
    expect(offlineReconnectDialog).toHaveTextContent("Previous session available");
    fireEvent.click(within(offlineReconnectDialog).getByRole("button", { name: /^Reconnect$/i }));
    expect(onReconnect).toHaveBeenCalledTimes(1);

    fireEvent.click(within(offlineReconnectDialog).getByRole("button", { name: /Open Connect/i }));
    expect(onSetup).toHaveBeenCalledTimes(1);

    // resolveEffectiveHostState never reports online when connectedOrigin is null or health is offline
    expect(resolveEffectiveHostState(null, null)).toBe("offline");
    expect(
      resolveEffectiveHostState(null, {
        status: "online",
        latencyMs: 5,
        lastCheckedAt: null,
        hostVersion: "1.0.0",
        appVersion: "1.0.0",
      }),
    ).toBe("offline");
    expect(
      resolveEffectiveHostState("http://127.0.0.1:8765", {
        status: "offline",
        latencyMs: null,
        lastCheckedAt: null,
        hostVersion: null,
        appVersion: null,
      }),
    ).toBe("offline");
    expect(
      resolveEffectiveHostState("http://127.0.0.1:8765", {
        status: "reconnecting",
        latencyMs: null,
        lastCheckedAt: null,
        hostVersion: null,
        appVersion: null,
      }),
    ).toBe("reconnecting");
  });

  it("displays live Python world_objects in WorldFrameTreeOverlay and WebGLRobotStage with filter & visibility toggles", () => {
    const parsed = validateRobotConfigYaml(PALLETIZER_YAML);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const liveState = makeLiveState();

    const { unmount } = render(
      <KinematicsLabView
        initialTemplate="6-dof-arm"
        robotConfig={parsed.config}
        robotYaml={PALLETIZER_YAML}
        liveExternalState={liveState}
      />,
    );

    const tree = screen.getByLabelText("World Frame Tree");
    expect(tree).toHaveTextContent("2 obj");
    expect(tree).toHaveTextContent("Objects · 2");
    expect(tree).toHaveTextContent("pallet-box-0");
    expect(tree).toHaveTextContent("held-box-1");
    expect(tree).toHaveTextContent("gripper-1");

    const stage = screen.getByRole("img", { name: "3D Robot Kinematic Preview" });
    expect(stage).toHaveTextContent("2 world object(s)");

    // Hide held-box-1 -> 3D stage drops to 1 visible world object!
    fireEvent.click(within(tree).getByRole("button", { name: "Hide held-box-1 in 3D Scene" }));
    expect(stage).toHaveTextContent("1 world object(s)");

    // Filter World tree to "held-box-1" -> narrows object section cleanly
    fireEvent.change(within(tree).getByLabelText("Filter world frames and objects"), {
      target: { value: "held-box-1" },
    });
    expect(tree).toHaveTextContent("held-box-1");
    expect(tree).not.toHaveTextContent("pallet-box-0");

    unmount();

    // Verify SimulationStageView also renders the same live world_objects
    render(
      <SimulationStageView
        projectTemplate="6-dof-arm"
        robotConfig={parsed.config}
        robotYaml={PALLETIZER_YAML}
        physicsEngine="kinematic"
        liveExternalState={liveState}
        onChangePhysicsEngine={() => {}}
        onEmitFaultLog={() => {}}
      />,
    );
    expect(screen.getByLabelText("World Frame Tree")).toHaveTextContent("Objects · 2");
    expect(screen.getByRole("img", { name: "Live 3D Simulation Robot Viewport" })).toHaveTextContent(
      "2 world object(s)",
    );
  });

  it("exposes the machine status popover inside StudioApp header and jumps cleanly to top-level Connect tab", () => {
    seedDemoWorkspaceInStorage();
    render(<StudioApp />);

    fireEvent.click(screen.getByRole("button", { name: "HIYELX Discobolus A6 · Cell #01" }));
    const pill = screen.getByRole("button", { name: "Toggle machine connection status" });
    expect(pill).toBeInTheDocument();
    fireEvent.click(pill);

    const dialog = screen.getByRole("dialog", { name: "Machine live connection status" });
    expect(dialog).toHaveTextContent(/-main/);
    fireEvent.click(within(dialog).getByRole("button", { name: /Open Connect/i }));

    expect(screen.getByLabelText("Machine Python Connect View")).toBeInTheDocument();
    expect(screen.getByLabelText("Connect Python to Your Machine")).toBeInTheDocument();
    const primaryNav = screen.getByLabelText("Primary studio sections");
    expect(within(primaryNav).getByRole("button", { name: "Connect" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    const step1 = screen.getByLabelText("Step 1: Connect StudioHost");
    expect(step1).toHaveTextContent("uv run hiyelx studio --web");
    expect(screen.getByRole("button", { name: "Download api-key.json" })).toBeInTheDocument();
  });

  it("recovers live Operate joint movement when a restarted StudioHost resets command_revision from 50 back to 1", () => {
    const parsed = validateRobotConfigYaml(PALLETIZER_YAML);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const firstHostState = makeLiveState({
      revision: 50,
      command_revision: 50,
      last_command: "first-run",
      joint_names: ["joint_1", "joint_2", "joint_3", "joint_4", "joint_5", "joint_6"],
      joint_positions_rad: {
        joint_1: 0.4,
        joint_2: -0.5,
        joint_3: 0.8,
        joint_4: 0,
        joint_5: 0.6,
        joint_6: 0,
      },
      joint_positions_deg: {
        joint_1: 22.9,
        joint_2: -28.6,
        joint_3: 45.8,
        joint_4: 0,
        joint_5: 34.4,
        joint_6: 0,
      },
    });

    const { rerender } = render(
      <KinematicsLabView
        initialTemplate="6-dof-arm"
        robotConfig={parsed.config}
        robotYaml={PALLETIZER_YAML}
        liveExternalState={firstHostState}
      />,
    );

    const hud = screen.getByLabelText("Live pose and Teach-to-Code HUD");
    const poseAfterFirstRun = hud.textContent;

    // Simulate StudioHost restart: command_revision resets from 50 -> 1 with a distinct pose
    const restartedHostState = makeLiveState({
      revision: 2,
      command_revision: 1,
      last_command: "restarted-run",
      joint_names: ["joint_1", "joint_2", "joint_3", "joint_4", "joint_5", "joint_6"],
      joint_positions_rad: {
        joint_1: -0.9,
        joint_2: 0.45,
        joint_3: -0.7,
        joint_4: 0.2,
        joint_5: -0.4,
        joint_6: 0.1,
      },
      joint_positions_deg: {
        joint_1: -51.6,
        joint_2: 25.8,
        joint_3: -40.1,
        joint_4: 11.5,
        joint_5: -22.9,
        joint_6: 5.7,
      },
    });

    rerender(
      <KinematicsLabView
        initialTemplate="6-dof-arm"
        robotConfig={parsed.config}
        robotYaml={PALLETIZER_YAML}
        liveExternalState={restartedHostState}
      />,
    );

    expect(screen.getByLabelText("Live pose and Teach-to-Code HUD").textContent).not.toBe(
      poseAfterFirstRun,
    );
  });
});
