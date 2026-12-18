import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { StudioApp } from "../../apps/desktop/src/app/StudioApp.tsx";
import { useStudioUiStore } from "../../features/shell/uiStore.ts";
import { seedDemoWorkspaceInStorage } from "../helpers/seedDemoWorkspace.ts";

beforeEach(() => {
  window.localStorage.clear();
  seedDemoWorkspaceInStorage();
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

function enterDiscobolusMachine() {
  render(<StudioApp />);
  expect(screen.getByLabelText("HIYELX Studio Projects Hub")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "HIYELX Discobolus A6 · Cell #01" }));
  expect(screen.getByLabelText("Machine Configuration Studio")).toBeInTheDocument();
  expect(screen.getByLabelText("Robot Builder Component Tree")).toBeInTheDocument();
}

describe("HIYELX Studio Web Console & RDE Workbench", () => {
  it("opens on the clean Fleet Console, lists all 5 Ancient Greek Sculpture machines, filters/renames/duplicates/deletes, and jumps to Replay", () => {
    render(<StudioApp />);

    expect(screen.getByLabelText("HIYELX Studio Projects Hub")).toBeInTheDocument();
    expect(screen.getByText("HIYELX Discobolus A6 · Cell #01")).toBeInTheDocument();
    expect(screen.getByText("HIYELX Kouros S5 · Bench #01")).toBeInTheDocument();
    expect(screen.getByText("HIYELX Laocoon B8 · Dual-Arm #01")).toBeInTheDocument();
    expect(screen.getByText("HIYELX Lagari R2 · AMR #01")).toBeInTheDocument();
    expect(screen.getByText("HIYELX Hera M6 · Mobile Arm #01")).toBeInTheDocument();

    // Filter to Active machines only (Standby Hera M6 hidden), then Mobile robots only (Lagari R2)
    fireEvent.click(screen.getByRole("button", { name: /^Active \(4\)/ }));
    expect(screen.getByText("HIYELX Discobolus A6 · Cell #01")).toBeInTheDocument();
    expect(screen.queryByText("HIYELX Hera M6 · Mobile Arm #01")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^All \(5\)/ }));
    fireEvent.click(screen.getByRole("button", { name: "Mobile" }));
    expect(screen.getByText("HIYELX Lagari R2 · AMR #01")).toBeInTheDocument();
    expect(screen.queryByText("HIYELX Discobolus A6 · Cell #01")).not.toBeInTheDocument();

    // Back to All Types, Duplicate, Rename & Delete via crisp card ⋯ action menu
    fireEvent.click(screen.getByRole("button", { name: "All Types" }));
    fireEvent.click(
      screen.getByRole("button", { name: "Actions for HIYELX Discobolus A6 · Cell #01" }),
    );
    fireEvent.click(screen.getByRole("menuitem", { name: "Duplicate" }));
    expect(screen.getByText("HIYELX Discobolus A6 Copy")).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: "Actions for HIYELX Hera M6 · Mobile Arm #01" }),
    );
    fireEvent.click(screen.getByRole("menuitem", { name: "Rename" }));
    fireEvent.change(screen.getByLabelText("Rename HIYELX Hera M6 · Mobile Arm #01"), {
      target: { value: "HIYELX Hera M6 · Warehouse Cell #02" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Confirm machine rename" }));
    expect(screen.getByText("HIYELX Hera M6 · Warehouse Cell #02")).toBeInTheDocument();

    // Delete duplicated machine via ⋯ menu
    fireEvent.click(
      screen.getByRole("button", { name: "Actions for HIYELX Discobolus A6 Copy" }),
    );
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete machine" }));
    expect(screen.queryByText("HIYELX Discobolus A6 Copy")).not.toBeInTheDocument();

    // Replay History is removed from Fleet sidebar clutter and accessed via Command Palette or Observe -> Replay
    expect(screen.queryByRole("button", { name: /Replay History/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Commands" }));
    fireEvent.click(screen.getByRole("button", { name: /Switch to History Replay Player/ }));
    expect(screen.getByLabelText("History SQLite Replay Timeline Player")).toBeInTheDocument();
  });

  it("adds a real HAL component via unified HIYELX Registry modal, hides CI stubs by default, preserves YAML comments round-trip, and displays Diff", () => {
    enterDiscobolusMachine();

    // Switch to Builder tab -> verify DAG & Saved state
    fireEvent.click(screen.getByRole("tab", { name: "Builder" }));
    expect(screen.getByText("Lifecycle depends_on DAG valid")).toBeInTheDocument();
    expect(screen.getByText("Saved")).toBeDisabled();

    // Open unified HIYELX Registry modal -> mock.motor CI stub is hidden by default
    fireEvent.click(screen.getByRole("button", { name: /Add Component \/ Registry/ }));
    expect(screen.getByLabelText("HIYELX Registry Modal")).toBeInTheDocument();
    expect(screen.queryByText(/CI Mock Motor/i)).not.toBeInTheDocument();

    // Select professional HIYELX Brushless Traction Drive (HX-DRV-BLDC55) and add to machine
    fireEvent.click(screen.getByRole("button", { name: /HIYELX Brushless Traction Drive/ }));
    fireEvent.change(screen.getByLabelText("New component ID"), {
      target: { value: "aux_drive_motor" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add Component to Machine" }));
    expect(screen.getByRole("button", { name: "Save robot.yaml" })).toBeEnabled();

    // Switch to Code tab -> verify comment round-trip preservation + new component
    fireEvent.click(screen.getByRole("tab", { name: "Code" }));
    const editor = screen.getByLabelText("robot.yaml editor") as HTMLTextAreaElement;
    expect(editor.value).toContain("# HIYELX Discobolus A6 — HIYELX Curated Robot Configuration");
    expect(editor.value).toContain("aux_drive_motor");

    // Inspect Diff inside Code mode repository tree
    fireEvent.click(screen.getByRole("button", { name: /diff\.patch/ }));
    expect(screen.getByText(/changed lines/)).toBeInTheDocument();
  });

  it("pauses visual write-back and disables Save when user enters invalid YAML without overwriting text", () => {
    enterDiscobolusMachine();
    fireEvent.click(screen.getByRole("tab", { name: "Code" }));

    const editor = screen.getByLabelText("robot.yaml editor") as HTMLTextAreaElement;
    const brokenYaml = 'schema_version: "99"\nrobot:\n  id: broken\n  name: Broken\ncomponents: []\n';
    fireEvent.change(editor, { target: { value: brokenYaml } });

    expect(screen.getByRole("alert")).toHaveTextContent(/Unsupported schema_version/);
    expect(editor.value).toBe(brokenYaml);
    expect(screen.getByRole("button", { name: "Save robot.yaml" })).toBeDisabled();
  });

  it("creates a robot-bound machine via single-flow New Machine and navigates via Command Palette", () => {
    render(<StudioApp />);
    fireEvent.click(screen.getByRole("button", { name: "New Machine" }));
    const dialog = screen.getByRole("dialog", { name: "Create New Machine" });
    fireEvent.change(within(dialog).getByLabelText("Machine Name"), {
      target: { value: "Lagari Patrol 02" },
    });
    fireEvent.click(within(dialog).getByRole("radio", { name: /HIYELX Lagari R2/i }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Create Machine" }));
    expect(screen.getByLabelText("Robot Builder Component Tree")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Commands" }));
    expect(screen.getByRole("dialog", { name: "Command Palette" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Machine Configuration · Code/ }));
    expect(screen.getByLabelText("robot.yaml editor")).toBeInTheDocument();
  });

  it("synchronizes live YAML edits into Robot Builder Flowchart & Component Tree, edits JSON settings, and connects data edges", () => {
    enterDiscobolusMachine();

    // 1. Direct YAML edit in Code mode: add a new sim.range_sensor depending on wrist_imu
    fireEvent.click(screen.getByRole("tab", { name: "Code" }));
    const editor = screen.getByLabelText("robot.yaml editor") as HTMLTextAreaElement;
    const editedYaml =
      editor.value +
      [
        '  - id: "arm_lidar"',
        '    category: "spatial"',
        '    model: "sim.range_sensor"',
        "    depends_on:",
        '      - "wrist_imu"',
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
    fireEvent.click(screen.getByRole("button", { name: "Connect input port of joint_1" }));
    expect(screen.getByLabelText("Active flowchart links")).toHaveTextContent("/lidar/obstacle");

    // Verify JSON config write-back updated robot.yaml round-trip with comments preserved
    fireEvent.click(screen.getByRole("tab", { name: "Code" }));
    const updatedEditor = screen.getByLabelText("robot.yaml editor") as HTMLTextAreaElement;
    expect(updatedEditor.value).toContain("# HIYELX Discobolus A6 — HIYELX Curated Robot Configuration");
    expect(updatedEditor.value).toContain("max_range_m: 8.5");

    // Verify component deletion from Component Tree
    fireEvent.click(screen.getByRole("tab", { name: "Builder" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete component arm_lidar from tree" }));
    expect(
      screen.queryByRole("button", { name: "Select flowchart component arm_lidar" }),
    ).not.toBeInTheDocument();
  });

  it("streams telemetry samples into Monitor and correlates fault cards in Diagnostics", () => {
    enterDiscobolusMachine();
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
    enterDiscobolusMachine();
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

  it("streamlines Observe sub-tabs to Replay · Monitor · Diagnostics while keeping Application Studio and DevEnv accessible via Command Palette", () => {
    enterDiscobolusMachine();

    fireEvent.click(screen.getByRole("button", { name: "Observe" }));
    const observeNav = screen.getByLabelText("Workspace tools");
    expect(within(observeNav).getByRole("button", { name: "Replay" })).toBeInTheDocument();
    expect(within(observeNav).getByRole("button", { name: "Monitor" })).toBeInTheDocument();
    expect(within(observeNav).getByRole("button", { name: "Diagnostics" })).toBeInTheDocument();
    expect(within(observeNav).queryByRole("button", { name: "Applications" })).not.toBeInTheDocument();
    expect(within(observeNav).queryByRole("button", { name: "DevEnv" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Commands" }));
    fireEvent.click(screen.getByRole("button", { name: /Open Application Studio/ }));
    expect(screen.getByLabelText("Application Studio")).toBeInTheDocument();
    expect(screen.getByText("Workflow valid")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Add Workflow Task" }));
    expect(screen.getByLabelText("applications/main.yaml preview")).toHaveTextContent("task_4");

    fireEvent.click(screen.getByRole("button", { name: "Commands" }));
    fireEvent.click(screen.getByRole("button", { name: /Open Developer Environment/ }));
    expect(screen.getByLabelText("Developer Environment")).toBeInTheDocument();
    expect(screen.getByText("Terminal locked (opt-in required)")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Start User-Approved Terminal Session" }));
    expect(screen.getByText("User-approved session active")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Validate Robot Config" }));
    expect(screen.getByLabelText("Developer terminal output")).toHaveTextContent(
      "uv run hiyelx validate-config robot/robot.yaml",
    );
  });

  it("operates simplified Motion Studio: bound directly to active machine (no model dropdown), Step/Cortex/Scene tabs, 50 Hz trajectory, and compact Planner Settings & Export popover", () => {
    enterDiscobolusMachine();

    fireEvent.click(screen.getByRole("button", { name: "Operate" }));
    expect(screen.getByLabelText("Kinematics and Motion Laboratory")).toBeInTheDocument();
    expect(screen.getByLabelText("Motion Program Tree")).toBeInTheDocument();
    expect(screen.getByLabelText("3D Robot Kinematic Preview")).toBeInTheDocument();

    // Active robot is bound directly from Builder (redundant "Select kinematic model" dropdown removed)
    expect(screen.queryByLabelText("Select kinematic model")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Active robot machine")).toHaveTextContent(/HIYELX Discobolus A6/i);

    // Simplified 3-tab right inspector: Step, Cortex, Scene
    expect(screen.getByRole("tab", { name: "Step" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /Cortex/ })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Scene" })).toBeInTheDocument();

    // Switch Teach Pose to Joints to jog joint_1, record waypoint, then switch back to Cartesian
    fireEvent.click(screen.getByRole("button", { name: "Joints" }));
    const j1Slider = screen.getByLabelText("joint_1") as HTMLInputElement;
    fireEvent.change(j1Slider, { target: { value: "0.9" } });
    fireEvent.click(screen.getByRole("button", { name: /Record Waypoint/ }));
    fireEvent.click(screen.getByRole("button", { name: "Cartesian" }));
    fireEvent.click(screen.getByRole("button", { name: "Gizmo x plus" }));

    fireEvent.click(screen.getByRole("button", { name: "Plan 50 Hz Trajectory" }));
    expect(screen.getByLabelText("50 Hz trajectory scrubber")).toBeInTheDocument();

    // Compact Planner Settings & SDK / Episode Export popover on bottom bar
    fireEvent.click(screen.getByRole("button", { name: "Planner settings and export" }));
    expect(screen.getByLabelText("Planner Settings and Export Popover")).toBeInTheDocument();
    expect(screen.getByLabelText("Motion velocity profile")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Copy Python SDK/ })).toBeEnabled();
    expect(screen.getByRole("button", { name: /Episode JSON/ })).toBeEnabled();
  });

  it("runs Live 3D Simulation Stage with authoritative Forge Physics panel, Read-Only lock, Fault Injection -> safe_stop(), and Diagnostics link", () => {
    enterDiscobolusMachine();

    fireEvent.click(screen.getByRole("button", { name: "Commands" }));
    fireEvent.click(screen.getByRole("button", { name: /Switch to Operate · Physics Twin Stage/ }));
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
    enterDiscobolusMachine();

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

  it("compiles Turkish multi-step instructions in HIYELX Cortex VLA tab and executes archetype-aware Smart Routines + Scene quick-edit", () => {
    enterDiscobolusMachine();
    fireEvent.click(screen.getByRole("button", { name: "Operate" }));

    // 1. Open HIYELX Cortex tab and compile a bilingual multi-step sorting prompt
    fireEvent.click(screen.getByRole("tab", { name: /Cortex/ }));
    const promptBox = screen.getByLabelText("HIYELX Cortex task instruction") as HTMLTextAreaElement;
    fireEvent.change(promptBox, {
      target: {
        value: "Mavi küpü al yeşil alana bırak, ardından kırmızı silindiri al mor alana bırak",
      },
    });
    fireEvent.click(screen.getByRole("button", { name: /Compile & Run with HIYELX Cortex/i }));
    expect(screen.getByLabelText("50 Hz trajectory scrubber")).toBeInTheDocument();

    // 2. Open archetype-aware Routines menu & run Pick & Place routine
    fireEvent.click(screen.getByRole("button", { name: "Smart routines" }));
    const routinesMenu = screen.getByLabelText("Archetype smart routines");
    expect(routinesMenu).toBeInTheDocument();
    fireEvent.click(within(routinesMenu).getByRole("button", { name: /Smart Pick & Place/i }));
    expect(screen.getByLabelText("50 Hz trajectory scrubber")).toBeInTheDocument();

    // 3. Inline Scene tab exposes the unified Working Environment v2 authoring panel
    fireEvent.click(screen.getByRole("tab", { name: "Scene" }));
    expect(screen.getByLabelText("Working Environment Studio")).toBeInTheDocument();
  });

  it("hands off a Cortex-compiled 50 Hz trajectory into Simulate Run tab with Forge verification, Cortex task instruction, quick Drop Test Box, and Builder deep-link", () => {
    enterDiscobolusMachine();
    fireEvent.click(screen.getByRole("button", { name: "Operate" }));

    // Compile via HIYELX Cortex so taskInstruction flows into Simulate & Synthetic Data
    fireEvent.click(screen.getByRole("tab", { name: /Cortex/ }));
    const promptBox = screen.getByLabelText("HIYELX Cortex task instruction") as HTMLTextAreaElement;
    fireEvent.change(promptBox, {
      target: { value: "Pick the blue cube and place it in the green zone" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Compile & Run with HIYELX Cortex/i }));
    fireEvent.click(screen.getByRole("button", { name: /Send to 3D Simulation/ }));

    expect(screen.getByLabelText("Live 3D Simulation and Verification Stage")).toBeInTheDocument();
    expect(screen.getByText(/Motion Plan Active/)).toBeInTheDocument();
    expect(screen.getByLabelText("Forge trajectory verification scorecard")).toBeInTheDocument();
    expect(screen.getByText(/Cortex:/)).toBeInTheDocument();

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

    // Return to Physics Twin Stage via Command Palette and navigate back to Operate
    fireEvent.click(screen.getByRole("button", { name: "Commands" }));
    fireEvent.click(screen.getByRole("button", { name: /Switch to Operate · Physics Twin Stage/ }));
    fireEvent.click(screen.getByRole("button", { name: /Edit Motion Plan/ }));
    expect(screen.getByLabelText("Kinematics and Motion Laboratory")).toBeInTheDocument();
  });

  it("operates Motion Phase 2: 6-DOF RPY orientation IK, Tool (TCP) frame + Approach step, Named Poses, Ghost toggle, and Risk/Speed trajectory colors", () => {
    enterDiscobolusMachine();
    fireEvent.click(screen.getByRole("button", { name: "Operate" }));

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
    enterDiscobolusMachine();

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
