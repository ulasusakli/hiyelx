import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { StudioApp } from "../../apps/desktop/src/app/StudioApp.tsx";
import { useStudioUiStore } from "../../features/shell/uiStore.ts";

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

function enterCanonicalRoverMachine() {
  render(<StudioApp />);
  expect(screen.getByLabelText("HIYELX Studio Projects Hub")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Canonical AMR Rover #01" }));
  expect(screen.getByLabelText("Machine Configuration Studio")).toBeInTheDocument();
  expect(screen.getByLabelText("Machine Connection Flowchart")).toBeInTheDocument();
}

describe("HIYELX Studio Web Console & RDE Workbench", () => {
  it("opens on the clean Fleet Console, lists machines without nested project layer, filters/renames/duplicates/deletes, and jumps to Replay", () => {
    render(<StudioApp />);

    expect(screen.getByLabelText("HIYELX Studio Projects Hub")).toBeInTheDocument();
    expect(screen.getByText("Apex 6-DOF Assembly Cell #04")).toBeInTheDocument();
    expect(screen.getByText("Pilot Manipulator Cell #02")).toBeInTheDocument();
    expect(screen.getByText("Canonical AMR Rover #01")).toBeInTheDocument();
    expect(screen.getByText("Optical Gimbal Rig #01")).toBeInTheDocument();

    // Filter to Active machines only (Standby Optical Gimbal hidden), then Mobile robots only
    fireEvent.click(screen.getByRole("button", { name: /^Active \(3\)/ }));
    expect(screen.getByText("Apex 6-DOF Assembly Cell #04")).toBeInTheDocument();
    expect(screen.queryByText("Optical Gimbal Rig #01")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /All Machines/ }));
    fireEvent.click(screen.getByRole("button", { name: "Mobile" }));
    expect(screen.getByText("Canonical AMR Rover #01")).toBeInTheDocument();
    expect(screen.queryByText("Apex 6-DOF Assembly Cell #04")).not.toBeInTheDocument();

    // Back to All Types, Rename & Duplicate a machine
    fireEvent.click(screen.getByRole("button", { name: "All Types" }));
    fireEvent.click(
      screen.getByRole("button", { name: "Duplicate Apex 6-DOF Assembly Cell #04" }),
    );
    expect(screen.getByText("Assembly Arm 6-DOF Copy")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Edit machine Optical Gimbal Rig #01" }));
    fireEvent.change(screen.getByLabelText("Rename Optical Gimbal Rig #01"), {
      target: { value: "Laser Tracking Gimbal #01" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Confirm machine rename" }));
    expect(screen.getByText("Laser Tracking Gimbal #01")).toBeInTheDocument();

    // Delete duplicated machine
    fireEvent.click(screen.getByRole("button", { name: "Delete machine Assembly Arm 6-DOF Copy" }));
    expect(screen.queryByText("Assembly Arm 6-DOF Copy")).not.toBeInTheDocument();

    // Open Replay from clean sidebar Workspace Modules (bottom history.sqlite3 strip removed)
    expect(screen.queryByRole("button", { name: /Open Replay/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Replay History/ }));
    expect(screen.getByLabelText("History SQLite Replay Timeline Player")).toBeInTheDocument();
  });

  it("adds a component via Component Registry modal, preserves YAML comments round-trip, and displays Diff", () => {
    enterCanonicalRoverMachine();

    // Switch to Builder tab -> verify DAG & Saved state
    fireEvent.click(screen.getByRole("tab", { name: "Builder" }));
    expect(screen.getByText("Lifecycle depends_on DAG valid")).toBeInTheDocument();
    expect(screen.getByText("Saved")).toBeDisabled();

    // Open Component Registry Modal, filter Simulation, select Mock Reference Motor & add
    fireEvent.click(screen.getByRole("button", { name: "Add Component" }));
    fireEvent.click(screen.getByRole("button", { name: /Simulation \(/ }));
    fireEvent.click(screen.getByRole("button", { name: /Mock Reference Motor/ }));
    fireEvent.change(screen.getByLabelText("New component ID"), {
      target: { value: "aux_drive_motor" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add Component to Machine" }));
    expect(screen.getByRole("button", { name: "Save robot.yaml" })).toBeEnabled();

    // Switch to Code tab -> verify comment round-trip preservation + new component
    fireEvent.click(screen.getByRole("tab", { name: "Code" }));
    const editor = screen.getByLabelText("robot.yaml editor") as HTMLTextAreaElement;
    expect(editor.value).toContain("# HIYELX Canonical Simulation Rover");
    expect(editor.value).toContain("aux_drive_motor");

    // Inspect Diff inside Code mode repository tree
    fireEvent.click(screen.getByRole("button", { name: /diff\.patch/ }));
    expect(screen.getByText(/changed lines/)).toBeInTheDocument();
  });

  it("pauses visual write-back and disables Save when user enters invalid YAML without overwriting text", () => {
    enterCanonicalRoverMachine();
    fireEvent.click(screen.getByRole("tab", { name: "Code" }));

    const editor = screen.getByLabelText("robot.yaml editor") as HTMLTextAreaElement;
    const brokenYaml = 'schema_version: "99"\nrobot:\n  id: broken\n  name: Broken\ncomponents: []\n';
    fireEvent.change(editor, { target: { value: brokenYaml } });

    expect(screen.getByRole("alert")).toHaveTextContent(/Unsupported schema_version/);
    expect(editor.value).toBe(brokenYaml);
    expect(screen.getByRole("button", { name: "Save robot.yaml" })).toBeDisabled();
  });

  it("creates starter machines from Hub and navigates via Command Palette", () => {
    render(<StudioApp />);
    fireEvent.click(screen.getByRole("button", { name: "+ single-sim-motor" }));
    expect(screen.getByLabelText("Machine Connection Flowchart")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Commands" }));
    expect(screen.getByRole("dialog", { name: "Command Palette" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Machine Configuration · Code/ }));
    expect(screen.getByLabelText("robot.yaml editor")).toBeInTheDocument();
  });

  it("synchronizes live YAML edits into Robot Builder Flowchart & Component Tree, edits JSON settings, and connects data edges", () => {
    enterCanonicalRoverMachine();

    // 1. Direct YAML edit in Code mode: add a new sim.range_sensor depending on base_imu
    fireEvent.click(screen.getByRole("tab", { name: "Code" }));
    const editor = screen.getByLabelText("robot.yaml editor") as HTMLTextAreaElement;
    const editedYaml =
      editor.value +
      [
        '  - id: "arm_lidar"',
        '    category: "spatial"',
        '    model: "sim.range_sensor"',
        "    depends_on:",
        '      - "base_imu"',
        "    settings:",
        "      min_range_m: 0.05",
        "      max_range_m: 4.0",
        "      fov_deg: 15.0",
        "",
      ].join("\n");
    fireEvent.change(editor, { target: { value: editedYaml } });

    // 2. Switch to Robot Builder: arm_lidar immediately materialized in Flowchart & Tree
    fireEvent.click(screen.getByRole("tab", { name: "Builder" }));
    fireEvent.click(screen.getByRole("button", { name: "Select flowchart component arm_lidar" }));

    // Edit JSON Config Code Block -> update max_range_m to 8.5 and apply
    const jsonEditor = screen.getByLabelText("Component JSON config editor") as HTMLTextAreaElement;
    expect(jsonEditor.value).toContain('"max_range_m": 4');
    fireEvent.change(jsonEditor, {
      target: {
        value: JSON.stringify({ min_range_m: 0.05, max_range_m: 8.5, fov_deg: 15.0 }, null, 2),
      },
    });
    fireEvent.click(screen.getByRole("button", { name: "Apply JSON Config" }));

    // Connect a custom data flow edge directly via Flowchart Output -> Input ports
    fireEvent.click(screen.getByRole("button", { name: "Start link from arm_lidar" }));
    fireEvent.change(screen.getByLabelText("Flowchart link type"), {
      target: { value: "data" },
    });
    fireEvent.change(screen.getByLabelText("Flowchart link topic"), {
      target: { value: "/lidar/obstacle" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Connect input port of drive_motor" }));
    expect(screen.getByLabelText("Active flowchart links")).toHaveTextContent("/lidar/obstacle");

    // Verify JSON config write-back updated robot.yaml round-trip with comments preserved
    fireEvent.click(screen.getByRole("tab", { name: "Code" }));
    const updatedEditor = screen.getByLabelText("robot.yaml editor") as HTMLTextAreaElement;
    expect(updatedEditor.value).toContain("# HIYELX Canonical Simulation Rover");
    expect(updatedEditor.value).toContain("max_range_m: 8.5");

    // Verify component deletion from Component Tree
    fireEvent.click(screen.getByRole("tab", { name: "Builder" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete component arm_lidar from tree" }));
    expect(
      screen.queryByRole("button", { name: "Select flowchart component arm_lidar" }),
    ).not.toBeInTheDocument();
  });

  it("streams telemetry samples into Monitor and correlates fault cards in Diagnostics", () => {
    enterCanonicalRoverMachine();
    fireEvent.click(screen.getByRole("button", { name: "Observe" }));
    fireEvent.click(screen.getByRole("button", { name: "Monitor" }));
    expect(screen.getByLabelText("Live Telemetry Monitor")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Sample Frame (Test)" }));
    fireEvent.click(screen.getByRole("button", { name: "Simulate Deadline Fault" }));
    expect(screen.getByText("2 / 120")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Diagnostics" }));
    expect(screen.getByLabelText("Diagnostics and Debugging")).toBeInTheDocument();
    expect(screen.getByText("OPERATION_DEADLINE_EXCEEDED")).toBeInTheDocument();
    expect(screen.getByText("Runtime operation deadline exceeded")).toBeInTheDocument();
  });

  it("rejects non-loopback launch URLs in Monitor live connection panel", () => {
    enterCanonicalRoverMachine();
    fireEvent.click(screen.getByRole("button", { name: "Observe" }));
    fireEvent.click(screen.getByRole("button", { name: "Monitor" }));

    const input = screen.getByLabelText("Local Studio Host launch URL") as HTMLInputElement;
    fireEvent.change(input, {
      target: { value: "http://0.0.0.0:43123/live#capability=" + "A".repeat(43) },
    });
    fireEvent.click(screen.getByRole("button", { name: "Connect 127.0.0.1" }));

    expect(input.value).toBe("");
    expect(screen.getByRole("alert")).toHaveTextContent(/invalid_origin/);
  });

  it("manages Application Studio and opt-in Terminal in DevEnv", () => {
    enterCanonicalRoverMachine();

    fireEvent.click(screen.getByRole("button", { name: "Observe" }));
    fireEvent.click(screen.getByRole("button", { name: "Applications" }));
    expect(screen.getByLabelText("Application Studio")).toBeInTheDocument();
    expect(screen.getByText("Workflow valid")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Add Workflow Task" }));
    expect(screen.getByLabelText("applications/main.yaml preview")).toHaveTextContent("task_4");

    fireEvent.click(screen.getByRole("button", { name: "DevEnv" }));
    expect(screen.getByLabelText("Developer Environment")).toBeInTheDocument();
    expect(screen.getByText("Terminal locked (opt-in required)")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Start User-Approved Terminal Session" }));
    expect(screen.getByText("User-approved session active")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Validate Robot Config" }));
    expect(screen.getByLabelText("Developer terminal output")).toHaveTextContent(
      "uv run hiyelx validate-config robot/robot.yaml",
    );
  });

  it("operates Motion Lab: 3-pane CAD layout, Cartesian/Joints teach switch, Program Tree, 50 Hz trajectory, and branded Python code", () => {
    enterCanonicalRoverMachine();

    fireEvent.click(screen.getByRole("button", { name: "Motion" }));
    expect(screen.getByLabelText("Kinematics and Motion Laboratory")).toBeInTheDocument();
    expect(screen.getByLabelText("Motion Program Tree")).toBeInTheDocument();
    expect(screen.getByLabelText("3D Robot Kinematic Preview")).toBeInTheDocument();
    // Contextual right inspector has 3 focused English tabs: Step, Solver, Inspect & SDK
    expect(screen.getByRole("tab", { name: "Step" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Solver" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Inspect & SDK" })).toBeInTheDocument();

    // Switch Teach Pose to Joints to jog base_yaw, record waypoint, then switch back to Cartesian
    fireEvent.click(screen.getByRole("button", { name: "Joints" }));
    const yawSlider = screen.getByLabelText("base_yaw") as HTMLInputElement;
    fireEvent.change(yawSlider, { target: { value: "2.1" } });
    fireEvent.click(screen.getByRole("button", { name: /Record Waypoint/ }));
    fireEvent.click(screen.getByRole("button", { name: "Cartesian" }));
    fireEvent.click(screen.getByRole("button", { name: "Gizmo x plus" }));

    fireEvent.click(screen.getByRole("button", { name: "Plan 50 Hz Trajectory" }));
    expect(screen.getByText(/50 Hz Trajectory Ready/)).toBeInTheDocument();
    expect(screen.getByTestId("preflight-gates")).toBeInTheDocument();
    expect(screen.getByLabelText("50 Hz trajectory scrubber")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: "Inspect & SDK" }));
    const codePreview = screen.getByLabelText("Generated HIYELX motion Python code");
    expect(codePreview).toHaveTextContent("HIYELXSolver.from_project");
    expect(codePreview).toHaveTextContent("planner.analyze(trajectory)");
  });

  it("runs Live 3D Simulation Stage with authoritative Forge Physics panel, Read-Only lock, Fault Injection -> safe_stop(), and Diagnostics link", () => {
    enterCanonicalRoverMachine();

    fireEvent.click(screen.getByRole("button", { name: "Simulate" }));
    expect(screen.getByLabelText("Live 3D Simulation and Verification Stage")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Run" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Physics" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Faults" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Add Obstacle \(1\)/ }));
    expect(screen.getByRole("button", { name: /Add Obstacle \(2\)/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Step 20 ms" }));
    expect(screen.getByText(/steps = 1/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Telemetry/ }));
    expect(screen.getByLabelText("Live simulation telemetry charts")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: "Physics" }));
    fireEvent.change(screen.getByLabelText("Simulation physics engine"), {
      target: { value: "mujoco" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Üst (XY)" }));
    expect(screen.getByText("HIYELX Forge")).toBeInTheDocument();
    expect(screen.getByLabelText("HIYELX Forge physics kernel status")).toBeInTheDocument();
    expect(screen.getByLabelText("Forge closed-loop dynamics controller")).toBeInTheDocument();
    expect(screen.getByLabelText("Joint torque utilization")).toBeInTheDocument();

    // Switch real dynamics control law in Forge Physics tab
    const impedanceBtn = screen.getByRole("button", { name: "Impedance" });
    fireEvent.click(impedanceBtn);
    expect(impedanceBtn).toHaveAttribute("aria-pressed", "true");

    const contactToggle = screen.getByRole("switch", { name: "Toggle contact force vectors" });
    expect(contactToggle).toHaveAttribute("aria-checked", "true");
    fireEvent.click(contactToggle);
    expect(contactToggle).toHaveAttribute("aria-checked", "false");

    fireEvent.click(screen.getByRole("tab", { name: "Faults" }));
    const torqueBtn = screen.getByRole("button", { name: /Inject Torque Saturation/ });
    expect(torqueBtn).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: /Read-Only Locked/ }));
    expect(torqueBtn).toBeEnabled();
    fireEvent.click(torqueBtn);
    expect(screen.getByText("SAFE-STOP ACTIVE")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("TORQUE_SATURATION");

    fireEvent.click(screen.getByRole("button", { name: "Observe" }));
    fireEvent.click(screen.getByRole("button", { name: "Diagnostics" }));
    expect(screen.getByText("TORQUE_SATURATION")).toBeInTheDocument();
  });

  it("replays persisted history.sqlite3 runs, jumps to fault frames, and correlates to Diagnostics", () => {
    enterCanonicalRoverMachine();

    fireEvent.click(screen.getByRole("button", { name: "Observe" }));
    expect(screen.getByLabelText("History SQLite Replay Timeline Player")).toBeInTheDocument();
    expect(screen.getByText("arm-6dof-sim")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Jump to Fault/ }));
    expect(screen.getByText("TORQUE_SATURATION")).toBeInTheDocument();
    expect(screen.getByText("shoulder_servo")).toBeInTheDocument();
    expect(screen.getByText("failed")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Inspect in Diagnostics" }));
    expect(screen.getByLabelText("Diagnostics and Debugging")).toBeInTheDocument();
    expect(screen.getByText("TORQUE_SATURATION")).toBeInTheDocument();
  });

  it("operates simplified Motion Arena: Auto Pick & Place, intermediate via-point insertion, contextual obstacle zone, and Episode JSON export", () => {
    enterCanonicalRoverMachine();
    fireEvent.click(screen.getByRole("button", { name: "Motion" }));

    fireEvent.click(screen.getByRole("button", { name: /Auto Pick & Place/ }));
    expect(screen.getByText("7 steps")).toBeInTheDocument();
    expect(screen.getByText(/50 Hz Trajectory Ready/)).toBeInTheDocument();

    const viaButtons = screen.getAllByRole("button", { name: /\+ Via/ });
    fireEvent.click(viaButtons[0]!);
    expect(screen.getByText("8 steps")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Plan 50 Hz Trajectory" }));
    fireEvent.click(screen.getByRole("button", { name: "Front" }));
    fireEvent.click(screen.getByRole("button", { name: "+ Obstacle" }));
    // Adding an obstacle switches the contextual right inspector to the Safety Obstacle editor
    expect(screen.getByLabelText("Safety obstacle inspector")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: "Inspect & SDK" }));
    expect(screen.getByText(/HIYELX Physical-AI Policy Safety Shield/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Export Episode JSON/ })).toBeEnabled();
    expect(screen.getByLabelText("Generated HIYELX motion Python code")).toHaveTextContent(
      "plan_collision_free_path",
    );
  });

  it("hands off a planned 50 Hz trajectory into Simulate Run tab with Forge verification scorecard, quick Drop Test Box, and Builder deep-link", () => {
    enterCanonicalRoverMachine();
    fireEvent.click(screen.getByRole("button", { name: "Motion" }));

    fireEvent.click(screen.getByRole("button", { name: /Auto Pick & Place/ }));
    fireEvent.click(screen.getByRole("button", { name: /Send to 3D Simulation/ }));

    expect(screen.getByLabelText("Live 3D Simulation and Verification Stage")).toBeInTheDocument();
    expect(screen.getByText(/Motion Plan Active/)).toBeInTheDocument();
    expect(screen.getByLabelText("Forge trajectory verification scorecard")).toBeInTheDocument();

    // Run Dynamic Verification scorecard
    fireEvent.click(screen.getByRole("button", { name: /Verify in Forge/ }));
    expect(screen.getByText("FORGE PASS")).toBeInTheDocument();

    // Quick physics stress-test action: Drop Test Box increments objects count
    const cellSummary = screen.getByLabelText("Working cell summary");
    expect(cellSummary).toHaveTextContent("Objects3");
    fireEvent.click(screen.getByRole("button", { name: /Drop Test Box/ }));
    expect(cellSummary).toHaveTextContent("Objects4");

    fireEvent.click(screen.getByRole("button", { name: "Step 20 ms" }));
    expect(screen.getByText(/steps = 1/)).toBeInTheDocument();

    // Jump straight to Working Environment Studio in Builder (single source of truth)
    fireEvent.click(screen.getByRole("button", { name: /Edit Cell in Builder/ }));
    expect(screen.getByLabelText("Working Environment Studio")).toBeInTheDocument();

    // Return to Simulate and navigate back to Motion Plan
    fireEvent.click(screen.getByRole("button", { name: "Simulate" }));
    fireEvent.click(screen.getByRole("button", { name: /Edit Motion Plan/ }));
    expect(screen.getByLabelText("Kinematics and Motion Laboratory")).toBeInTheDocument();
  });

  it("runs 6-stage TOPP-RA hybrid pipeline via Solver tab with signed MotionPlanSnapshot, phase plane chart, and HiyelxMotionService SDK", () => {
    enterCanonicalRoverMachine();
    fireEvent.click(screen.getByRole("button", { name: "Motion" }));

    fireEvent.click(screen.getByRole("tab", { name: "Solver" }));
    fireEvent.change(screen.getByLabelText("Motion profile"), { target: { value: "toppra" } });
    fireEvent.change(screen.getByLabelText("Planner deterministic seed"), {
      target: { value: "77" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Auto Pick & Place/ }));

    fireEvent.click(screen.getByRole("tab", { name: "Inspect & SDK" }));
    expect(screen.getByTestId("six-stage-pipeline")).toBeInTheDocument();
    expect(screen.getByText(/MotionPlanSnapshot · plan-/)).toBeInTheDocument();
    expect(screen.getByLabelText("TOPP-RA phase plane chart")).toBeInTheDocument();
    expect(screen.getByTestId("profile-comparison")).toBeInTheDocument();

    const sdkCode = screen.getByLabelText("Generated HIYELX motion Python code");
    expect(sdkCode).toHaveTextContent("HiyelxMotionService");
    expect(sdkCode).toHaveTextContent("WorldState");
    expect(sdkCode).toHaveTextContent("service.plan_move(");
    expect(sdkCode).toHaveTextContent("seed=77");
  });

  it("operates Motion Phase 2: 6-DOF RPY orientation IK, Tool (TCP) frame + Approach step, Named Poses, Ghost toggle, and Risk/Speed trajectory colors", () => {
    enterCanonicalRoverMachine();
    fireEvent.click(screen.getByRole("button", { name: "Motion" }));

    // Viewport Ghost toggle & Trajectory color mode switcher
    const ghostBtn = screen.getByRole("button", { name: "Ghost" });
    expect(ghostBtn).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(ghostBtn);
    expect(ghostBtn).toHaveAttribute("aria-pressed", "false");

    const pathColorSelect = screen.getByLabelText("Trajectory color mode") as HTMLSelectElement;
    expect(pathColorSelect.value).toBe("risk");
    fireEvent.change(pathColorSelect, { target: { value: "speed" } });
    expect(pathColorSelect.value).toBe("speed");

    // Named Poses quick recall
    fireEvent.click(screen.getByRole("button", { name: "Ready" }));

    // 6-DOF SE(3) Orientation Lock & RPY nudge
    const orientSwitch = screen.getByRole("switch", { name: "Lock 6-DOF orientation" });
    expect(orientSwitch).toHaveAttribute("aria-checked", "false");
    fireEvent.click(screen.getByRole("button", { name: "Orientation pitch plus" }));
    expect(orientSwitch).toHaveAttribute("aria-checked", "true");

    // Switch Reference Frame to Tool (TCP) and insert Tool-Z Approach (+60 mm) step
    fireEvent.click(screen.getByRole("button", { name: "Tool (TCP)" }));
    expect(screen.getByLabelText("Tool TCP relative jog")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Tool z minus" }));
    fireEvent.click(screen.getByRole("button", { name: /\+ Insert Tool-Z Approach/ }));
    expect(screen.getByText("2 steps")).toBeInTheDocument();
    expect(screen.getByText(/Approach \(\+60mm\)/)).toBeInTheDocument();
  });

  it("closes Real-to-Sim loop (Observe -> Replay in Forge -> Reproduce Incident) and runs Sim-to-Real DR Suite + Synthetic Dataset export", () => {
    enterCanonicalRoverMachine();

    // 1. Observe: jump to persisted TORQUE_SATURATION fault frame and send to HIYELX Forge
    fireEvent.click(screen.getByRole("button", { name: "Observe" }));
    fireEvent.click(screen.getByRole("button", { name: /Jump to Fault/ }));
    expect(screen.getByText("TORQUE_SATURATION")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Replay in Forge/ }));

    // 2. Simulate opens with Real-to-Sim incident reproduction banner
    expect(screen.getByLabelText("Live 3D Simulation and Verification Stage")).toBeInTheDocument();
    const incidentCard = screen.getByLabelText("Real-to-Sim incident reproduction");
    expect(incidentCard).toHaveTextContent("shoulder_servo");
    expect(incidentCard).toHaveTextContent("torque_saturation");

    // 3. Reproduce the field incident directly in Forge -> SAFE-STOP ACTIVE
    fireEvent.click(screen.getByRole("button", { name: /Reproduce Incident in Forge/ }));
    expect(screen.getByText("SAFE-STOP ACTIVE")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("TORQUE_SATURATION");

    // 4. Reset scene, run 5-seed Domain Randomization CI suite, and generate synthetic dataset
    fireEvent.click(screen.getByRole("button", { name: /Reset Scene/ }));
    fireEvent.click(screen.getByRole("button", { name: /Run DR Suite/ }));
    expect(screen.getByLabelText("Domain randomization CI summary")).toHaveTextContent(
      "DR CI 5/5 (100%)",
    );

    fireEvent.click(screen.getByRole("button", { name: /Synthetic Data/ }));
    const datasetSummary = screen.getByLabelText("Synthetic dataset summary");
    expect(datasetSummary).toHaveTextContent("5 episodes");
    expect(screen.getByRole("button", { name: /LeRobot v2\.1/ })).toBeEnabled();
    expect(screen.getByRole("button", { name: /Export JSON/ })).toBeEnabled();

    // 5. Switch to Faults tab and audit Physical-AI PolicyShield Gate across allow, clip & safe-stop probes
    fireEvent.click(screen.getByRole("tab", { name: "Faults" }));
    expect(screen.getByLabelText("PolicyShield runtime safety gate")).toBeInTheDocument();

    const scenarioSelect = screen.getByLabelText("PolicyShield audit scenario");
    const auditBtn = screen.getByRole("button", { name: /Audit Shield/ });

    fireEvent.change(scenarioSelect, { target: { value: "nominal" } });
    fireEvent.click(auditBtn);
    expect(screen.getByLabelText("PolicyShield verdict scorecard")).toHaveTextContent(
      /SHIELD allow/i,
    );

    fireEvent.change(scenarioSelect, { target: { value: "limit_clip" } });
    fireEvent.click(auditBtn);
    expect(screen.getByLabelText("PolicyShield verdict scorecard")).toHaveTextContent(
      /SHIELD clipped/i,
    );
    expect(screen.getByLabelText("PolicyShield verdict scorecard")).toHaveTextContent(
      "joint_limit",
    );

    fireEvent.change(scenarioSelect, { target: { value: "collision_block" } });
    fireEvent.click(auditBtn);
    expect(screen.getByLabelText("PolicyShield verdict scorecard")).toHaveTextContent(
      /SHIELD safe-stop/i,
    );
    expect(screen.getByLabelText("PolicyShield verdict scorecard")).toHaveTextContent(
      "collision_clearance",
    );

    fireEvent.change(scenarioSelect, { target: { value: "nan_attack" } });
    fireEvent.click(auditBtn);
    expect(screen.getByLabelText("PolicyShield verdict scorecard")).toHaveTextContent(
      "nan_or_inf",
    );
  });
});
