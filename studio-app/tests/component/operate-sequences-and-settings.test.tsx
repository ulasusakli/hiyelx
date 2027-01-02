import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { validateRobotConfigYaml } from "@hiyelx/config-engine";
import {
  buildKinematicChainFromRobotConfig,
  planTaskSequence,
  type MotionTaskStep,
} from "@hiyelx/kinematics-engine";
import { KinematicsLabView } from "../../features/kinematics/KinematicsLabView.tsx";
import { serializeSequenceToRouteYaml } from "../../features/kinematics/savedPoses.ts";

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

const TEST_ARM_YAML = `schema_version: "2"
robot:
  id: operate-paket-ab-arm
  name: Paket AB Test Arm
  version: "2.0.0"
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

describe("Operate Paket A + B (Named Sequences, Quick Location +Seq, Explicit Observe, Live Motion Settings)", () => {
  it("saves Quick Locations with gripper aperture, adds poses to Named Motion Sequences, switches back without data loss, and never pollutes Observe during previews", () => {
    const parsed = validateRobotConfigYaml(TEST_ARM_YAML);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const recordedRuns: { run_id: string; session_id: string; pkg_ver: string }[] = [];

    const { unmount } = render(
      <KinematicsLabView
        initialTemplate="blank"
        machineId="machine-paket-ab-01"
        machineName="Paket AB Arm"
        robotConfig={parsed.config}
        robotYaml={TEST_ARM_YAML}
        onRecordLocalRun={(tl) => {
          recordedRuns.push({
            run_id: tl.run.run_id,
            session_id: tl.run.session_id,
            pkg_ver: tl.run.package_version,
          });
        }}
      />,
    );

    // 1. Jog joint + gripper -> Save Quick Location ("Grasp Ready") -> verifies gripper mm saved
    fireEvent.click(screen.getByRole("button", { name: "Joints" }));
    fireEvent.change(screen.getByLabelText("joint_1 degrees"), { target: { value: "30" } });
    fireEvent.change(screen.getByLabelText("Gripper aperture"), { target: { value: "0.02" } });
    fireEvent.change(screen.getByLabelText("Pose name from manual jog"), {
      target: { value: "Grasp Ready" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save current jog as pose" }));

    const posesCard = screen.getByLabelText("Saved robot poses");
    expect(posesCard).toHaveTextContent("Grasp Ready");
    expect(posesCard).toHaveTextContent("grip 20mm");

    // 2. Append saved pose directly into Motion Sequence via 1-click "+ Seq"
    fireEvent.click(screen.getByRole("button", { name: "Add pose Grasp Ready to motion sequence" }));
    const seqCard = screen.getByLabelText("Motion waypoints");
    expect(seqCard).toHaveTextContent("Motion Sequence (2)");
    expect(seqCard).toHaveTextContent("Grasp Ready");

    // Change gripper to 80mm, then click Quick Location "Grasp Ready" -> restores 20mm gripper & 30 deg!
    fireEvent.change(screen.getByLabelText("Gripper aperture"), { target: { value: "0.08" } });
    fireEvent.click(screen.getByRole("button", { name: "Move to saved pose: Grasp Ready" }));
    expect((screen.getByLabelText("joint_1 degrees") as HTMLInputElement).value).toBe("30");
    expect((screen.getByLabelText("Gripper aperture") as HTMLInputElement).value).toBe("0.02");

    // 3. Save current sequence as named "Pick Cycle", start a New draft, then switch back to "Pick Cycle"!
    fireEvent.change(screen.getByLabelText("Motion sequence name"), {
      target: { value: "Pick Cycle" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save motion sequence" }));

    fireEvent.click(screen.getByRole("button", { name: "New motion sequence" }));
    expect(seqCard).toHaveTextContent("Motion Sequence (1)");

    const seqSelect = screen.getByLabelText("Load saved motion sequence") as HTMLSelectElement;
    const pickOption = Array.from(seqSelect.options).find((o) =>
      o.textContent?.includes("Pick Cycle"),
    );
    expect(pickOption).toBeDefined();
    fireEvent.change(seqSelect, { target: { value: pickOption!.value } });
    expect(seqCard).toHaveTextContent("Motion Sequence (2)");
    expect(seqCard).toHaveTextContent("Grasp Ready");

    // 4. Preview Sequence (both in card & stage transport bar) MUST NOT pollute Observe!
    fireEvent.click(screen.getByRole("button", { name: "Preview motion sequence in 3D" }));
    fireEvent.click(screen.getByRole("button", { name: "Run 50 Hz motion sequence" }));
    expect(recordedRuns).toHaveLength(0);

    // 5. Explicit "Run & Record Sequence" records exactly once with package_version 2.0.0
    fireEvent.change(screen.getByLabelText("Observe run name"), {
      target: { value: "verified-pick-01" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Run & Record Sequence/ }));
    expect(recordedRuns).toHaveLength(1);
    expect(recordedRuns[0]?.session_id).toBe("verified-pick-01");
    expect(recordedRuns[0]?.pkg_ver).toBe("2.0.0");

    // 6. Unmount & remount -> Saved sequence "Pick Cycle" persists cleanly in localStorage
    unmount();
    render(
      <KinematicsLabView
        initialTemplate="blank"
        machineId="machine-paket-ab-01"
        machineName="Paket AB Arm"
        robotConfig={parsed.config}
        robotYaml={TEST_ARM_YAML}
      />,
    );
    const reloadedSelect = screen.getByLabelText("Load saved motion sequence") as HTMLSelectElement;
    expect(
      Array.from(reloadedSelect.options).some((o) => o.textContent?.includes("Pick Cycle (2w)")),
    ).toBe(true);
  });

  it("re-plans live on Motion Settings changes (Speed Override, Path Mode MoveJ/MoveL, Safety Clearance) without Observe spam", () => {
    const parsed = validateRobotConfigYaml(TEST_ARM_YAML);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const recordedRuns: string[] = [];
    render(
      <KinematicsLabView
        initialTemplate="blank"
        machineId="machine-paket-b-settings"
        machineName="Settings Live Arm"
        robotConfig={parsed.config}
        robotYaml={TEST_ARM_YAML}
        onRecordLocalRun={(tl) => recordedRuns.push(tl.run.run_id)}
      />,
    );

    // Build a 2-waypoint sequence
    fireEvent.click(screen.getByRole("button", { name: "Joints" }));
    fireEvent.change(screen.getByLabelText("joint_1 degrees"), { target: { value: "45" } });
    fireEvent.click(screen.getByRole("button", { name: /Record Waypoint/ }));

    // Open Motion Settings popover
    fireEvent.click(screen.getByRole("button", { name: "Planner settings and export" }));
    const popover = screen.getByLabelText("Planner Settings and Export Popover");

    // Duplicate "Record to Observe" checkbox is gone from Motion Settings
    expect(within(popover).queryByText("Record to Observe")).not.toBeInTheDocument();

    // Click 25% speed override -> immediately plans & shows live duration!
    fireEvent.click(within(popover).getByRole("button", { name: "25%" }));
    const impact25 = within(popover).getByLabelText("Motion settings live impact").textContent ?? "";
    const dur25Match = impact25.match(/(\d+\.\d+)s/);
    expect(dur25Match).not.toBeNull();
    const dur25 = Number(dur25Match![1]);

    // Click 100% speed override -> immediately re-plans with noticeably faster duration!
    fireEvent.click(within(popover).getByRole("button", { name: "100%" }));
    const impact100 = within(popover).getByLabelText("Motion settings live impact").textContent ?? "";
    const dur100Match = impact100.match(/(\d+\.\d+)s/);
    expect(dur100Match).not.toBeNull();
    const dur100 = Number(dur100Match![1]);
    expect(dur100).toBeLessThan(dur25);

    // Switch Path Mode (All Steps) to Linear (MoveL) -> updates existing waypoints immediately!
    fireEvent.change(within(popover).getByLabelText("Default planning space"), {
      target: { value: "cartesian" },
    });
    const seqCard = screen.getByLabelText("Motion waypoints");
    expect(within(seqCard).getAllByText("MoveL").length).toBeGreaterThanOrEqual(2);

    // Changing Motion Settings NEVER pollutes Observe Replay
    expect(recordedRuns).toHaveLength(0);
  });

  it("enforces configurable minObstacleClearanceMm in planTaskSequence and exports valid route YAML", () => {
    const parsed = validateRobotConfigYaml(TEST_ARM_YAML);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const chain = buildKinematicChainFromRobotConfig(parsed.config);
    expect(chain).not.toBeNull();
    if (!chain) return;

    const step0: MotionTaskStep = {
      id: "s0",
      name: "Zero",
      joints: Object.fromEntries(chain.joints.map((j) => [j.name, 0])),
      action: "move",
      gripperApertureM: 0.06,
      dwellS: 0,
      blendRadiusM: 0,
      speedScale: 0.85,
      space: "joint",
      targetObjectId: null,
    };
    const step1: MotionTaskStep = {
      ...step0,
      id: "s1",
      name: "Swing",
      joints: { ...step0.joints, [chain.joints[0]!.name]: 0.5 },
    };

    const routeYaml = serializeSequenceToRouteYaml("Pick & Place", [step0, step1], {
      profile: "toppra",
      maxSpeed: 0.75,
      targetFrame: "tool0",
    });
    expect(routeYaml).toContain('schema_version: "1"');
    expect(routeYaml).toContain("route_id: pick-place");
    expect(routeYaml).toContain("profile: toppra");
    expect(routeYaml).toContain("gripper_aperture_m: 0.0600");

    // Obstacle placed close to the arm base: passes at default 5 mm clearance, fails at strict 150 mm margin
    const nearObstacle = {
      id: "obs-guard-pillar",
      name: "guard-pillar",
      position: [0.15, 0.0, 0.28] as const,
      radiusM: 0.06,
    };
    const loose = planTaskSequence(chain, [step0, step1], {
      obstacles: [nearObstacle],
      minObstacleClearanceMm: 5,
      autoRrtAvoidance: false,
    });
    const strict = planTaskSequence(chain, [step0, step1], {
      obstacles: [nearObstacle],
      minObstacleClearanceMm: 180,
      autoRrtAvoidance: false,
    });
    expect(loose.ok).toBe(true);
    expect(strict.ok).toBe(false);
    if (!strict.ok) {
      expect(strict.code).toBe("collision");
    }
  });

  it("stacks World Frame Tree cleanly beneath the top toolbar and supports Mobile Base 2D jog + quick-jump navigation in Operate", () => {
    const mobileYaml = `schema_version: "2"
backend: sim
physics_engine: mujoco
robot:
  id: orion-m6-ui
  name: Orion M6 UI
  version: "1.0.0"
runtime:
  tick_rate_hz: 50
  log_level: INFO
  history_retention_days: 7
components:
  - id: chassis_imu
    category: spatial
    model: sim.imu
    depends_on: []
    frame:
      parent: world
      translation: { x: 0, y: 0, z: 140 }
      orientation: { type: ov_degrees, value: { x: 0, y: 0, z: 1, th: 0 } }
    settings: {}
  - id: wheel_left
    category: actuator
    model: sim.bldc
    depends_on: [chassis_imu]
    frame:
      parent: chassis_imu
      translation: { x: 0, y: 210, z: -45 }
      orientation: { type: ov_degrees, value: { x: 0, y: 0, z: 1, th: 0 } }
    settings: { wheel_radius_m: 0.095, max_rpm: 120 }
  - id: wheel_right
    category: actuator
    model: sim.bldc
    depends_on: [chassis_imu]
    frame:
      parent: chassis_imu
      translation: { x: 0, y: -210, z: -45 }
      orientation: { type: ov_degrees, value: { x: 0, y: 0, z: 1, th: 0 } }
    settings: { wheel_radius_m: 0.095, max_rpm: 120 }
  - id: arm_waist
    category: actuator
    model: sim.servo
    depends_on: [chassis_imu]
    frame:
      parent: chassis_imu
      translation: { x: 90, y: 0, z: 120 }
      orientation: { type: ov_degrees, value: { x: 0, y: 0, z: 1, th: 0 } }
    settings: { min_angle_deg: -170, max_angle_deg: 170 }
  - id: arm_shoulder
    category: actuator
    model: sim.servo
    depends_on: [arm_waist]
    frame:
      parent: arm_waist
      translation: { x: 0, y: 0, z: 110 }
      orientation: { type: ov_degrees, value: { x: 0, y: 0, z: 1, th: 0 } }
    settings: { min_angle_deg: -115, max_angle_deg: 115 }
  - id: arm_elbow
    category: actuator
    model: sim.servo
    depends_on: [arm_shoulder]
    frame:
      parent: arm_shoulder
      translation: { x: 0, y: 0, z: 260 }
      orientation: { type: ov_degrees, value: { x: 0, y: 0, z: 1, th: 0 } }
    settings: { min_angle_deg: -135, max_angle_deg: 135 }
  - id: arm_wrist_pitch
    category: actuator
    model: sim.servo
    depends_on: [arm_elbow]
    frame:
      parent: arm_elbow
      translation: { x: 0, y: 0, z: 190 }
      orientation: { type: ov_degrees, value: { x: 0, y: 0, z: 1, th: 0 } }
    settings: { min_angle_deg: -120, max_angle_deg: 120 }
  - id: tool_gripper
    category: actuator
    model: sim.gripper
    depends_on: [arm_wrist_pitch]
    frame:
      parent: arm_wrist_pitch
      translation: { x: 0, y: 0, z: 115 }
      orientation: { type: ov_degrees, value: { x: 0, y: 0, z: 1, th: 0 } }
    settings: { min_aperture_m: 0.0, max_aperture_m: 0.088 }
`;
    const parsed = validateRobotConfigYaml(mobileYaml);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    render(
      <KinematicsLabView
        initialTemplate="blank"
        machineId="machine-orion-ui"
        machineName="Orion M6 UI"
        robotConfig={parsed.config}
        robotYaml={mobileYaml}
      />,
    );

    // 1. World Frame Tree shares the stacked flex-col container with the top toolbar (zero overlap)
    const worldTree = screen.getByLabelText("World Frame Tree");
    const stackedContainer = worldTree.parentElement?.parentElement;
    expect(stackedContainer?.className).toContain("flex-col");
    expect(within(stackedContainer as HTMLElement).getByLabelText("Active robot machine")).toBeInTheDocument();

    // 2. Control Quick-Jump navigation strip is visible
    const jumpNav = screen.getByLabelText("Control quick jump sections");
    expect(jumpNav).toHaveTextContent("Jog");
    expect(jumpNav).toHaveTextContent("Poses");
    expect(jumpNav).toHaveTextContent("Seq");

    // 3. Mobile Manipulator Base 2D jog updates base X and shifts Live World TCP HUD!
    const hudBefore = screen.getByLabelText("Live pose and Teach-to-Code HUD").textContent ?? "";
    fireEvent.click(screen.getByRole("button", { name: "Base" }));
    expect(screen.getByLabelText("Mobile base 2D jog")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Base jog X"), { target: { value: "1.2" } });
    const hudAfter = screen.getByLabelText("Live pose and Teach-to-Code HUD").textContent ?? "";
    expect(hudAfter).not.toBe(hudBefore);
    expect(hudAfter).toContain("tool_gripper");
  });
});
