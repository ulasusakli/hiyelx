import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { LiveMachineState } from "@hiyelx/api-client";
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
    const stream = screen.getByLabelText("Live IDE command stream");
    expect(stream).toHaveTextContent("wave");
    expect(stream).toHaveTextContent("python_sdk");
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
    const stream = screen.getByLabelText("Live IDE command stream");
    expect(stream).toHaveTextContent("1 event");
    expect(stream).toHaveTextContent("grasp-cube");
  });
});
