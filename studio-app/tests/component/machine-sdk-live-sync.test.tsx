import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { LiveMachineCommandPayload, LiveMachineState, StudioApiClient } from "@hiyelx/api-client";
import { validateRobotConfigYaml } from "@hiyelx/config-engine";
import { KinematicsLabView } from "../../features/kinematics/KinematicsLabView.tsx";
import { SimulationStageView } from "../../features/simulation/SimulationStageView.tsx";
import {
  computeAdaptiveSdkTransition,
  evaluateEasing,
} from "../../features/simulation/sdkPoseInterpolation.ts";

const ARM_GRIPPER_YAML = `schema_version: "2"
robot:
  id: palletizer-101
  name: palletizer-101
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
      max_force_n: 40.0
      grab_delay_ms: 250
`;

function makeLiveState(commandRevision: number, lastCommand: string): LiveMachineState {
  return {
    schema_version: "1",
    machine_id: "palletizer-101",
    machine_name: "palletizer-101",
    revision: commandRevision + 1,
    command_revision: commandRevision,
    resources: [
      { id: "arm-1", model: "sim.arm", category: "actuator", parent: "world" },
      { id: "gripper-1", model: "sim.gripper", category: "actuator", parent: "arm-1" },
    ],
    joint_names: [
      "shoulder_pan",
      "shoulder_lift",
      "elbow_flex",
      "wrist_roll",
      "wrist_pitch",
      "wrist_yaw",
    ],
    joint_positions_rad: {
      shoulder_pan: 0,
      shoulder_lift: -0.785398,
      elbow_flex: -0.523599,
      wrist_roll: 0,
      wrist_pitch: 1.047198,
      wrist_yaw: 0,
    },
    joint_positions_deg: {
      shoulder_pan: 0,
      shoulder_lift: -45,
      elbow_flex: -30,
      wrist_roll: 0,
      wrist_pitch: 60,
      wrist_yaw: 0,
    },
    gripper_apertures_m: { "gripper-1": 0.0 },
    safe_stopped: false,
    last_command: lastCommand,
    last_source: "python_sdk",
    updated_at_utc: "2026-12-08T20:05:00Z",
  };
}

afterEach(() => {
  cleanup();
});

describe("v1.23 Live Python SDK -> Studio 3D Scene synchronization", () => {
  it("displays Python SDK Live badge and applies incoming joint pose in Motion 3D Scene", () => {
    const parsed = validateRobotConfigYaml(ARM_GRIPPER_YAML);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const { rerender } = render(
      <KinematicsLabView
        initialTemplate="blank"
        machineName="palletizer-101"
        robotConfig={parsed.config}
        robotYaml={ARM_GRIPPER_YAML}
        liveExternalState={null}
      />,
    );

    expect(screen.queryByLabelText("Live Python SDK status")).not.toBeInTheDocument();

    rerender(
      <KinematicsLabView
        initialTemplate="blank"
        machineName="palletizer-101"
        robotConfig={parsed.config}
        robotYaml={ARM_GRIPPER_YAML}
        liveExternalState={makeLiveState(1, "wave")}
      />,
    );

    const badge = screen.getByLabelText("Live Python SDK status");
    expect(badge).toHaveTextContent("Python SDK Live · wave");
    fireEvent.click(screen.getByRole("tab", { name: "Live" }));
    const stream = screen.getByLabelText("Live IDE command stream");
    expect(stream).toHaveTextContent("wave");
    expect(stream).toHaveTextContent("SDK");
  });

  it("displays Python SDK Live badge and reflects external safe_stop in Simulation 3D Stage", () => {
    const parsed = validateRobotConfigYaml(ARM_GRIPPER_YAML);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const stoppedState: LiveMachineState = {
      ...makeLiveState(2, "safe_stop:estop"),
      safe_stopped: true,
    };

    render(
      <SimulationStageView
        projectTemplate="blank"
        machineName="palletizer-101"
        robotConfig={parsed.config}
        robotYaml={ARM_GRIPPER_YAML}
        physicsEngine="kinematic"
        liveExternalState={stoppedState}
        onChangePhysicsEngine={() => {}}
        onEmitFaultLog={() => {}}
      />,
    );

    const badge = screen.getByLabelText("Live Python SDK status");
    expect(badge).toHaveTextContent("Python SDK Live · safe_stop:estop");
    expect(screen.getByText(/SAFE-STOP ACTIVE/)).toBeInTheDocument();
  });

  it("uses linear chase for high-frequency streams, quintic S-curve for discrete jumps, and coalesces streamed step events", () => {
    const streaming = computeAdaptiveSdkTransition(40, 0.08);
    expect(streaming.easing).toBe("linear");
    expect(streaming.durationMs).toBeGreaterThanOrEqual(36);
    expect(streaming.durationMs).toBeLessThanOrEqual(95);

    const discrete = computeAdaptiveSdkTransition(400, Math.PI / 2);
    expect(discrete.easing).toBe("quintic");
    expect(discrete.durationMs).toBeGreaterThanOrEqual(340);

    expect(evaluateEasing(0, "quintic")).toBe(0);
    expect(evaluateEasing(0.5, "quintic")).toBeCloseTo(0.5, 5);
    expect(evaluateEasing(1, "quintic")).toBe(1);

    const parsed = validateRobotConfigYaml(ARM_GRIPPER_YAML);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const { rerender } = render(
      <KinematicsLabView
        initialTemplate="blank"
        machineName="palletizer-101"
        robotConfig={parsed.config}
        robotYaml={ARM_GRIPPER_YAML}
        liveExternalState={makeLiveState(1, "grasp-cube")}
      />,
    );
    rerender(
      <KinematicsLabView
        initialTemplate="blank"
        machineName="palletizer-101"
        robotConfig={parsed.config}
        robotYaml={ARM_GRIPPER_YAML}
        liveExternalState={makeLiveState(2, "grasp-cube")}
      />,
    );
    fireEvent.click(screen.getByRole("tab", { name: "Live" }));
    const stream = screen.getByLabelText("Live IDE command stream");
    expect(stream).toHaveTextContent("1 event");
    expect(stream).toHaveTextContent("grasp-cube");
    expect(stream).toHaveTextContent("×2");
  });

  it("keeps Live telemetry clean (all 6 joints + gripper, no Saved Poses), saves Cartesian/Joints jog directly in Control with Free (3) vs Pro (unlimited) quotas, and syncs Python SDK poses", () => {
    window.localStorage.clear();
    const parsed = validateRobotConfigYaml(ARM_GRIPPER_YAML);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const sentCommands: LiveMachineCommandPayload[] = [];
    const mockClient = {
      sendMachineCommand: vi.fn(async (payload: LiveMachineCommandPayload) => {
        sentCommands.push(payload);
        return { ok: true, state: makeLiveState(10, payload.action) };
      }),
    } as unknown as StudioApiClient;

    const { rerender } = render(
      <KinematicsLabView
        initialTemplate="blank"
        machineName="palletizer-101"
        robotConfig={parsed.config}
        robotYaml={ARM_GRIPPER_YAML}
        workspacePlanTier="local"
        apiClient={mockClient}
        connectedOrigin="http://127.0.0.1:8765"
        liveExternalState={null}
      />,
    );

    // Live tab does NOT render Saved Poses; it renders all 6 joints + gripper telemetry cleanly
    fireEvent.click(screen.getByRole("tab", { name: "Live" }));
    expect(screen.queryByLabelText("Saved robot poses")).not.toBeInTheDocument();
    expect(screen.getAllByLabelText(/limit bar$/i).length).toBe(6);
    expect(screen.getByLabelText("Live gripper telemetry")).toBeInTheDocument();

    // Switch back to Control tab — Quick Locations lives here with ONLY built-in Zero initially
    fireEvent.click(screen.getByRole("tab", { name: "Control" }));
    const card = screen.getByLabelText("Saved robot poses");
    expect(card).toHaveTextContent("Zero");
    expect(card).toHaveTextContent("Reference");
    expect(card).toHaveTextContent("0/3 · Free");
    expect(card).toHaveTextContent("No custom locations saved");
    expect(card).not.toHaveTextContent("Pick Ready");
    expect(card).not.toHaveTextContent("Stow");

    // 1. Save 3 custom poses directly from Manual Jog (Joints mode) on Free plan
    fireEvent.click(screen.getByRole("button", { name: "Joints" }));
    const firstDegInput = screen.getByLabelText("joint_1 degrees");
    for (const [idx, label] of ["Pick Ready", "Place Ready", "Inspect"].entries()) {
      fireEvent.change(firstDegInput, { target: { value: String((idx + 1) * 15) } });
      fireEvent.change(screen.getByLabelText("Pose name from manual jog"), {
        target: { value: label },
      });
      fireEvent.click(screen.getByRole("button", { name: "Save current jog as pose" }));
    }
    expect(card).toHaveTextContent("3/3 · Free");
    expect(card).toHaveTextContent("Pick Ready");
    expect(card).toHaveTextContent("Place Ready");
    expect(card).toHaveTextContent("Inspect");
    expect(card).toHaveTextContent("15°");
    expect(
      sentCommands.some(
        (cmd) => cmd.action === "set_named_pose" && cmd.name === "Pick Ready",
      ),
    ).toBe(true);

    // 2. Trying to save a 4th pose on Free plan shows Pro upgrade notice (does not add a 4th pose)
    fireEvent.change(screen.getByLabelText("Pose name from manual jog"), {
      target: { value: "Overflow" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save current jog as pose" }));
    expect(within(card).getByLabelText("Saved poses plan limit notice")).toHaveTextContent(
      "Free plan limit reached (3/3 custom poses)",
    );

    // 3. Overwrite Pick Ready with new jog values (42°) + Rename inline to Conveyor Pick
    fireEvent.change(firstDegInput, { target: { value: "42" } });
    fireEvent.click(within(card).getByRole("button", { name: "Update pose Pick Ready with current position" }));
    expect(card).toHaveTextContent("42°");

    fireEvent.click(within(card).getByRole("button", { name: "Rename pose Pick Ready" }));
    fireEvent.change(within(card).getByLabelText("Rename pose input"), {
      target: { value: "Conveyor Pick" },
    });
    fireEvent.click(within(card).getByRole("button", { name: "Confirm rename pose" }));
    expect(card).toHaveTextContent("Conveyor Pick");
    expect(
      sentCommands.some(
        (cmd) => cmd.action === "set_named_pose" && cmd.name === "Conveyor Pick",
      ),
    ).toBe(true);

    // 4. Clicking a custom pose moves the robot & sends move_joints to StudioHost
    fireEvent.click(within(card).getByRole("button", { name: "Move to saved pose: Conveyor Pick" }));
    expect(
      sentCommands.some((cmd) => cmd.action === "move_joints" && cmd.label === "pose:Conveyor Pick"),
    ).toBe(true);

    // 5. Deleting a custom pose frees quota back to 2/3 & sends delete_named_pose
    fireEvent.click(within(card).getByRole("button", { name: "Delete pose Inspect" }));
    expect(card).toHaveTextContent("2/3 · Free");
    expect(
      within(card).queryByRole("button", { name: "Move to saved pose: Inspect" }),
    ).not.toBeInTheDocument();
    expect(card).toHaveTextContent('Deleted "Inspect"');
    expect(sentCommands.some((cmd) => cmd.action === "delete_named_pose")).toBe(true);

    // 6. Pro plan unlocks unlimited custom poses (4+ allowed without hitting any cap) + merges Python SDK poses
    rerender(
      <KinematicsLabView
        initialTemplate="blank"
        machineName="palletizer-101"
        robotConfig={parsed.config}
        robotYaml={ARM_GRIPPER_YAML}
        workspacePlanTier="pro"
        apiClient={mockClient}
        connectedOrigin="http://127.0.0.1:8765"
        liveExternalState={{
          ...makeLiveState(3, "pose.save:5:Python Drop"),
          named_poses: [
            {
              slot: 5,
              name: "Python Drop",
              joints_deg: {
                shoulder_pan: -30,
                shoulder_lift: -35,
                elbow_flex: 55,
                wrist_roll: 0,
                wrist_pitch: 60,
                wrist_yaw: 0,
              },
              updated_by: "python_sdk",
            },
          ],
        }}
      />,
    );
    const proCard = screen.getByLabelText("Saved robot poses");
    expect(proCard).toHaveTextContent("Pro Unlimited");
    expect(proCard).toHaveTextContent("Python Drop");
    expect(proCard).toHaveTextContent("SDK");

    // Add a 4th custom pose directly from Manual Jog on Pro plan
    fireEvent.change(screen.getByLabelText("Pose name from manual jog"), {
      target: { value: "Calibration Safe" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save current jog as pose" }));
    expect(proCard).toHaveTextContent("Calibration Safe");
    expect(proCard).toHaveTextContent("4 · Pro Unlimited");
  });

  it("syncs Control jog & Working Environment obstacles live to StudioHost, supports Teach-to-Code copy, Trail/Shortcuts, Reset Scene, and Observe handoff", async () => {
    window.localStorage.clear();
    const parsed = validateRobotConfigYaml(ARM_GRIPPER_YAML);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const sentCommands: LiveMachineCommandPayload[] = [];
    const mockClient = {
      sendMachineCommand: vi.fn(async (payload: LiveMachineCommandPayload) => {
        sentCommands.push(payload);
        return { ok: true, state: makeLiveState(10, payload.action) };
      }),
    } as unknown as StudioApiClient;

    const copiedTexts: string[] = [];
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: vi.fn(async (text: string) => {
          copiedTexts.push(text);
        }),
      },
    });

    const onOpenObserve = vi.fn();

    render(
      <KinematicsLabView
        initialTemplate="blank"
        machineName="palletizer-101"
        robotConfig={parsed.config}
        robotYaml={ARM_GRIPPER_YAML}
        apiClient={mockClient}
        connectedOrigin="http://127.0.0.1:8765"
        liveExternalState={{
          ...makeLiveState(2, "grasp-cube"),
          environment_obstacle_count: 1,
          recorded_run_count: 2,
        }}
        onOpenObserve={onOpenObserve}
      />,
    );

    // 1. Working Environment obstacles synced automatically to StudioHost on connect
    expect(sentCommands.some((cmd) => cmd.action === "sync_environment")).toBe(true);

    // 2. Single standardized Teach-to-Code Pose3D & JointPose copy in 3D HUD (NEVER duplicated!)
    expect(screen.getAllByRole("button", { name: "Copy Pose3D snippet" })).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: "Copy JointPose snippet" })).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Copy Pose3D snippet" }));
    fireEvent.click(screen.getByRole("button", { name: "Copy JointPose snippet" }));
    expect(copiedTexts.some((t) => t.startsWith("Pose3D(x="))).toBe(true);
    expect(copiedTexts.some((t) => t.startsWith("JointPose.degrees("))).toBe(true);

    // Switch to Live tab -> joint limit bars, active step indicator, and Execution Trace
    fireEvent.click(screen.getByRole("tab", { name: "Live" }));
    expect(screen.getByLabelText("Active Python step indicator")).toHaveTextContent("grasp-cube");
    expect(screen.getAllByRole("button", { name: "Copy Pose3D snippet" })).toHaveLength(1);
    expect(screen.getAllByLabelText(/limit bar$/i).length).toBeGreaterThanOrEqual(5);

    // 3. Clear Execution Trace & Open in Observe bridge
    expect(screen.getByLabelText("Live IDE command stream")).toHaveTextContent("1 event");
    fireEvent.click(screen.getByRole("button", { name: "Clear IDE command stream" }));
    expect(screen.getByLabelText("Live IDE command stream")).toHaveTextContent("0 events");
    fireEvent.click(screen.getByRole("button", { name: "Open live runs in Observe" }));
    expect(onOpenObserve).toHaveBeenCalledTimes(1);

    // 4. Reset Scene clears SDK world objects & zeroes robot sequentially
    fireEvent.click(screen.getByRole("button", { name: "Reset scene and return to Zero" }));
    await Promise.resolve();
    await Promise.resolve();
    expect(sentCommands.some((cmd) => cmd.action === "clear_world_objects")).toBe(true);
    expect(sentCommands.some((cmd) => cmd.action === "zero")).toBe(true);

    // 5. Trail toggle + Keyboard shortcuts (T toggles Trail, Space toggles Safe Stop)
    const trailBtn = screen.getByRole("button", { name: "Trail" });
    expect(trailBtn).toHaveAttribute("aria-pressed", "false");
    fireEvent.keyDown(window, { key: "t" });
    expect(trailBtn).toHaveAttribute("aria-pressed", "true");
    fireEvent.keyDown(window, { key: " ", code: "Space" });
    expect(screen.getByRole("alert")).toHaveTextContent("SAFE-STOP ACTIVE");
    fireEvent.keyDown(window, { key: " ", code: "Space" });
    expect(screen.queryByText("SAFE-STOP ACTIVE")).not.toBeInTheDocument();

    // 6. Control tab manual Joint jog + Gripper slider sync live back to StudioHost (2-way!)
    fireEvent.click(screen.getByRole("tab", { name: "Control" }));
    fireEvent.click(screen.getByRole("button", { name: "Joints" }));
    const sliders = screen.getAllByRole("slider");
    fireEvent.change(sliders[0]!, { target: { value: "0.45" } });
    fireEvent.change(screen.getByLabelText("Gripper aperture"), { target: { value: "0.02" } });
    expect(
      sentCommands.some(
        (cmd) => cmd.action === "move_joints" && cmd.source === "studio" && cmd.label?.startsWith("control.jog:"),
      ),
    ).toBe(true);
  });

  it("supports structured IDE Command Stream filtering, search, row expansion, JSONL copy, and HIYELX Praxis Python generation", () => {
    window.localStorage.clear();
    const parsed = validateRobotConfigYaml(ARM_GRIPPER_YAML);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const copiedTexts: string[] = [];
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: vi.fn(async (text: string) => {
          copiedTexts.push(text);
        }),
      },
    });

    const onOpenBuilderEnvironment = vi.fn();

    const { rerender } = render(
      <KinematicsLabView
        initialTemplate="blank"
        machineName="palletizer-101"
        robotConfig={parsed.config}
        robotYaml={ARM_GRIPPER_YAML}
        liveExternalState={makeLiveState(1, "approach-pick")}
        onOpenBuilderEnvironment={onOpenBuilderEnvironment}
      />,
    );

    rerender(
      <KinematicsLabView
        initialTemplate="blank"
        machineName="palletizer-101"
        robotConfig={parsed.config}
        robotYaml={ARM_GRIPPER_YAML}
        liveExternalState={{
          ...makeLiveState(2, "safe_stop:collision"),
          safe_stopped: true,
        }}
        onOpenBuilderEnvironment={onOpenBuilderEnvironment}
      />,
    );

    fireEvent.click(screen.getByRole("tab", { name: "Live" }));
    const stream = screen.getByLabelText("Live IDE command stream");
    expect(stream).toHaveTextContent("2 events");
    expect(stream).toHaveTextContent("ERR");
    expect(stream).toHaveTextContent("approach-pick");
    expect(stream).toHaveTextContent("safe_stop:collision");

    // Filter down to Errors only
    fireEvent.click(within(stream).getByRole("button", { name: /Err \(1\)/i }));
    expect(stream).toHaveTextContent("1/2");
    expect(stream).toHaveTextContent("safe_stop:collision");
    expect(stream).not.toHaveTextContent("approach-pick");

    // Reset filter to All, expand row to inspect structured telemetry snapshot, and copy JSONL
    fireEvent.click(within(stream).getByRole("button", { name: "All" }));
    fireEvent.click(within(stream).getByRole("button", { name: /safe_stop:collision/i }));
    expect(stream).toHaveTextContent("cmd_rev 2");
    fireEvent.click(within(stream).getByRole("button", { name: "Copy command stream as JSONL" }));
    expect(copiedTexts.some((t) => t.includes('"command":"safe_stop:collision"'))).toBe(true);

    // Switch to Praxis (HIYELX SI) tab, jump to Configure Environment, and copy generated HiyelxProgram
    fireEvent.click(screen.getByRole("tab", { name: "Praxis" }));
    const praxis = screen.getByLabelText("HIYELX Praxis Spatial Intelligence Planner");
    fireEvent.click(within(praxis).getByRole("button", { name: /Configure/i }));
    expect(onOpenBuilderEnvironment).toHaveBeenCalledTimes(1);

    fireEvent.click(within(praxis).getByRole("button", { name: "Copy Praxis Python code" }));
    expect(copiedTexts.some((t) => t.includes("class Palletizer101Program(HiyelxProgram)"))).toBe(true);
  });

  it("persists Saved Poses & Waypoints across Zero, Reset Scene, stale pose.delete echoes, and unmount/remount, and links named Operate runs directly to Observe Replay", () => {
    window.localStorage.clear();
    const parsed = validateRobotConfigYaml(ARM_GRIPPER_YAML);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const recordedRuns: Array<{ run_id: string; session_id: string }> = [];
    const onOpenObserve = vi.fn();

    const { rerender, unmount } = render(
      <KinematicsLabView
        initialTemplate="blank"
        machineId="machine-discobolus-99"
        machineName="Discobolus Cell"
        robotConfig={parsed.config}
        robotYaml={ARM_GRIPPER_YAML}
        onRecordLocalRun={(tl) => {
          recordedRuns.push({ run_id: tl.run.run_id, session_id: tl.run.session_id });
        }}
        onOpenObserve={onOpenObserve}
      />,
    );

    // 1. Jog, save a custom location, and record a waypoint in default Control tab
    fireEvent.click(screen.getByRole("button", { name: "Joints" }));
    fireEvent.change(screen.getByLabelText("joint_1 degrees"), { target: { value: "35" } });
    fireEvent.change(screen.getByLabelText("Pose name from manual jog"), {
      target: { value: "Pick Station" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save current jog as pose" }));
    fireEvent.click(screen.getByRole("button", { name: /Record Waypoint/ }));

    expect(screen.getByLabelText("Saved robot poses")).toHaveTextContent("Pick Station");
    expect(screen.getByLabelText("Motion waypoints")).toHaveTextContent("Motion Sequence (2)");

    // 2. Clicking Zero AND Reset Scene must NOT delete saved poses or waypoints, and must zero joints to 0°
    fireEvent.click(screen.getByRole("button", { name: "Move robot to Zero" }));
    expect((screen.getByLabelText("joint_1 degrees") as HTMLInputElement).value).toBe("0");
    expect(screen.getByLabelText("Saved robot poses")).toHaveTextContent("Pick Station");
    expect(screen.getByLabelText("Motion waypoints")).toHaveTextContent("Motion Sequence (2)");

    fireEvent.click(screen.getByRole("button", { name: "Reset scene and return to Zero" }));
    expect(screen.getByLabelText("Saved robot poses")).toHaveTextContent("Pick Station");
    expect(screen.getByLabelText("Motion waypoints")).toHaveTextContent("Motion Sequence (2)");

    // 3. Stale Studio-originated `pose.delete:` poll must NOT wipe locally saved poses
    rerender(
      <KinematicsLabView
        initialTemplate="blank"
        machineId="machine-discobolus-99"
        machineName="Discobolus Cell"
        robotConfig={parsed.config}
        robotYaml={ARM_GRIPPER_YAML}
        liveExternalState={{
          ...makeLiveState(5, "pose.delete:2:Old"),
          last_source: "studio",
          named_poses: [],
        }}
        onRecordLocalRun={(tl) => {
          recordedRuns.push({ run_id: tl.run.run_id, session_id: tl.run.session_id });
        }}
        onOpenObserve={onOpenObserve}
      />,
    );
    expect(screen.getByLabelText("Saved robot poses")).toHaveTextContent("Pick Station");

    // 4. Unmount & remount (simulating Operate -> Observe -> Operate tab switch): both poses & waypoints survive!
    unmount();
    render(
      <KinematicsLabView
        initialTemplate="blank"
        machineId="machine-discobolus-99"
        machineName="Discobolus Cell"
        robotConfig={parsed.config}
        robotYaml={ARM_GRIPPER_YAML}
        onRecordLocalRun={(tl) => {
          recordedRuns.push({ run_id: tl.run.run_id, session_id: tl.run.session_id });
        }}
        onOpenObserve={onOpenObserve}
      />,
    );
    expect(screen.getByLabelText("Saved robot poses")).toHaveTextContent("Pick Station");
    expect(screen.getByLabelText("Motion waypoints")).toHaveTextContent("Motion Sequence (2)");

    // 5. Named Operate -> Observe Run Recording & Direct Inspect Handoff
    fireEvent.change(screen.getByLabelText("Observe run name"), {
      target: { value: "bench-pick-07" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Run & Record Sequence/ }));
    expect(recordedRuns).toHaveLength(1);
    expect(recordedRuns[0]?.session_id).toBe("bench-pick-07");
    expect(screen.getByLabelText("Latest recorded Observe run")).toHaveTextContent("bench-pick-07");

    fireEvent.click(screen.getByRole("button", { name: "Inspect recorded run in Observe Replay" }));
    expect(onOpenObserve).toHaveBeenCalledWith(recordedRuns[0]?.run_id);
  });
});
