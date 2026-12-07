// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { validateRobotConfigYaml } from "@hiyelx/config-engine";

// Stub WebGL Three.js stage cleanly for deterministic jsdom UI verification
vi.mock("../../features/simulation/WebGLRobotStage.tsx", () => ({
  WebGLRobotStage: ({
    chain,
    colliding,
  }: {
    readonly chain: { readonly id: string; readonly label: string };
    readonly colliding?: boolean;
  }) => (
    <div
      data-testid="mock-webgl-stage"
      data-chain-id={chain.id}
      data-colliding={colliding ? "true" : "false"}
    >
      {chain.label}
    </div>
  ),
}));

import { KinematicsLabView } from "../../features/kinematics/KinematicsLabView.tsx";

const SINGLE_ARM_YAML = [
  'schema_version: "2"',
  "backend: sim",
  "robot:",
  "  id: desktop-arm-4dof",
  "  name: Desktop 4-DOF Arm",
  "components:",
  "  - id: base_yaw",
  "    category: actuator",
  "    model: sim.servo",
  "    settings: { min_angle_deg: -150, max_angle_deg: 150 }",
  "  - id: shoulder_pitch",
  "    category: actuator",
  "    model: sim.servo",
  "    settings: { min_angle_deg: -120, max_angle_deg: 120 }",
  "  - id: elbow_pitch",
  "    category: actuator",
  "    model: sim.servo",
  "    settings: { min_angle_deg: -120, max_angle_deg: 120 }",
  "  - id: wrist_pitch",
  "    category: actuator",
  "    model: sim.servo",
  "    settings: { min_angle_deg: -120, max_angle_deg: 120 }",
].join("\n");

const BIMANUAL_YAML = [
  'schema_version: "2"',
  "backend: sim",
  "robot:",
  "  id: bimanual-starter",
  "  name: HIYELX Bimanual Starter",
  "  design_ref: community/hiyelx-bimanual-starter@1.0.0",
  "components:",
  "  - id: left_shoulder_pitch",
  "    category: actuator",
  "    model: sim.servo",
  "    settings: { min_angle_deg: -95, max_angle_deg: 95 }",
  "  - id: left_elbow_flex",
  "    category: actuator",
  "    model: sim.servo",
  "    settings: { min_angle_deg: -100, max_angle_deg: 100 }",
  "  - id: right_shoulder_pitch",
  "    category: actuator",
  "    model: sim.servo",
  "    settings: { min_angle_deg: -95, max_angle_deg: 95 }",
  "  - id: right_elbow_flex",
  "    category: actuator",
  "    model: sim.servo",
  "    settings: { min_angle_deg: -100, max_angle_deg: 100 }",
].join("\n");

afterEach(() => {
  cleanup();
});

describe("KinematicsLabView contextual multi-limb group selector (P2.2)", () => {
  it("renders zero extra limb controls for single-arm robots", () => {
    const parsed = validateRobotConfigYaml(SINGLE_ARM_YAML);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    render(<KinematicsLabView initialTemplate="4-dof-arm" robotConfig={parsed.config} />);

    expect(screen.queryByRole("group", { name: "Kinematic group selector" })).toBeNull();
    expect(screen.queryByLabelText("Cross-arm clearance")).toBeNull();
  });

  it("renders a clean Left Arm / Right Arm selector and live clearance only for bimanual robots", () => {
    const parsed = validateRobotConfigYaml(BIMANUAL_YAML);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    render(<KinematicsLabView initialTemplate="4-dof-arm" robotConfig={parsed.config} />);

    const groupBar = screen.getByRole("group", { name: "Kinematic group selector" });
    expect(groupBar).toBeTruthy();

    const leftBtn = screen.getByRole("button", { name: "Left Arm" });
    const rightBtn = screen.getByRole("button", { name: "Right Arm" });
    expect(leftBtn.getAttribute("aria-pressed")).toBe("true");
    expect(rightBtn.getAttribute("aria-pressed")).toBe("false");

    const stage = screen.getByTestId("mock-webgl-stage");
    expect(stage.getAttribute("data-chain-id")).toBe("active:bimanual-starter:arm_left");
    expect(stage.getAttribute("data-colliding")).toBe("false");

    const clearanceBadge = screen.getByLabelText("Cross-arm clearance");
    expect(clearanceBadge.textContent).toMatch(/Arms Clear/);

    // Switching to Right Arm updates the active chain cleanly
    fireEvent.click(rightBtn);
    expect(rightBtn.getAttribute("aria-pressed")).toBe("true");
    expect(leftBtn.getAttribute("aria-pressed")).toBe("false");
    expect(stage.getAttribute("data-chain-id")).toBe("active:bimanual-starter:arm_right");
  });
});
