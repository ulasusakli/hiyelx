import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { validateRobotConfigYaml } from "@hiyelx/config-engine";
import { KinematicsLabView } from "../../features/kinematics/KinematicsLabView.tsx";

const FRAME_AWARE_YAML = `schema_version: "2"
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
      geometry:
        type: box
        x: 70
        y: 90
        z: 120
    settings:
      min_aperture_m: 0.0
      max_aperture_m: 0.08
      max_force_n: 40.0
      grab_delay_ms: 250
`;

afterEach(() => {
  cleanup();
});

describe("v1.24 Motion Studio Target Frame selector & live Frame TCP HUD", () => {
  it("defaults to mounted gripper-1 (+196 mm) and dynamically shifts live TCP when switching Target Frame", () => {
    const parsed = validateRobotConfigYaml(FRAME_AWARE_YAML);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    render(
      <KinematicsLabView
        initialTemplate="blank"
        machineName="palletizer-101"
        robotConfig={parsed.config}
        robotYaml={FRAME_AWARE_YAML}
      />,
    );

    const frameSelect = screen.getByLabelText("Target motion frame") as HTMLSelectElement;
    expect(frameSelect.value).toBe("gripper-1");
    expect(frameSelect).toHaveTextContent("gripper-1 (z:+196 mm)");
    expect(frameSelect).toHaveTextContent("arm-1 (Flange)");

    const gripperTcpHud = screen.getByText(/TCP \[gripper-1\]/);
    expect(gripperTcpHud).toBeInTheDocument();

    fireEvent.change(frameSelect, { target: { value: "arm-1" } });
    expect(frameSelect.value).toBe("arm-1");
    expect(screen.getByText(/TCP \[arm-1\]/)).toBeInTheDocument();
  });
});
