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

    // Without a live StudioHost attached, all 5 machines are honestly Offline (0 Active)
    fireEvent.click(screen.getByRole("button", { name: /^Active \(0\)/ }));
    expect(screen.getByText("No matching machines")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^Offline \(5\)/ }));
    expect(screen.getByText("HIYELX Discobolus A6 · Cell #01")).toBeInTheDocument();
    expect(screen.getByText("HIYELX Hera M6 · Mobile Arm #01")).toBeInTheDocument();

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

  it("adds a custom HAL node via HIYELX Registry Custom Robot YAML, hides HAL Components tab in Pre-Seed, preserves YAML comments round-trip, and displays Diff", () => {
    enterDiscobolusMachine();

    // Switch to Builder tab -> verify DAG & Saved state
    fireEvent.click(screen.getByRole("tab", { name: "Builder" }));
    expect(screen.getByText("Lifecycle depends_on DAG valid")).toBeInTheDocument();
    expect(screen.getByText("Saved")).toBeDisabled();

    // Open unified HIYELX Registry modal -> strictly 2 tabs (Robot Designs | Custom Robot)
    fireEvent.click(screen.getByRole("button", { name: /^Add Registry$/i }));
    const registryDialog = screen.getByRole("dialog", { name: "HIYELX Registry Modal" });
    expect(registryDialog).toBeInTheDocument();
    expect(
      within(registryDialog).queryByRole("tab", { name: /HAL Components/i }),
    ).not.toBeInTheDocument();
    fireEvent.click(within(registryDialog).getByRole("tab", { name: /Custom Robot/i }));
    const fmtTabs = within(registryDialog).getByRole("tablist", {
      name: "Custom robot authoring format",
    });
    fireEvent.click(within(fmtTabs).getByRole("tab", { name: /robot\.yaml/i }));

    const regYaml = within(registryDialog).getByLabelText(
      "Registry robot YAML editor",
    ) as HTMLTextAreaElement;
    fireEvent.change(regYaml, {
      target: {
        value: `${regYaml.value.trimEnd()}\n  - id: aux_drive_motor\n    category: actuator\n    model: sim.bldc\n    settings:\n      bus_id: 9\n      max_torque_nm: 12.0\n`,
      },
    });
    fireEvent.click(within(registryDialog).getByRole("button", { name: "Apply robot.yaml" }));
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

  it("operates streamlined 2-pane Operate stage: bound directly to active machine, Live/Control/Praxis tabs, Light/Dark stage toggle, 50 Hz trajectory, and compact Planner Settings & Export popover", () => {
    enterDiscobolusMachine();

    fireEvent.click(screen.getByRole("button", { name: "Operate" }));
    expect(screen.getByLabelText("Kinematics and Motion Laboratory")).toBeInTheDocument();
    expect(screen.queryByLabelText("Motion Program Tree")).not.toBeInTheDocument();
    expect(screen.getByLabelText("3D Robot Kinematic Preview")).toBeInTheDocument();

    // Active robot is bound directly from Builder (redundant "Select kinematic model" dropdown removed)
    expect(screen.queryByLabelText("Select kinematic model")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Active robot machine")).toHaveTextContent(/HIYELX Discobolus A6/i);

    // Streamlined 3-tab right drawer: Live, Control, Praxis (HIYELX SI) — Scene lives solely in Configure
    expect(screen.getByRole("tab", { name: "Live" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Control" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Praxis" })).toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "Scene" })).not.toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: /Cortex/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Send to 3D Simulation/ })).not.toBeInTheDocument();

    // Default Live tab shows honest Offline card, full joint+gripper telemetry, structured IDE Command Stream, and NO Saved Poses clutter
    expect(screen.getByLabelText("Live IDE command stream")).toBeInTheDocument();
    expect(screen.getByLabelText("Live robot telemetry")).toBeInTheDocument();
    expect(screen.queryByLabelText("Saved robot poses")).not.toBeInTheDocument();
    expect(screen.getByText("StudioHost Offline")).toBeInTheDocument();

    // Switch to Control tab -> Joints jog -> Record Waypoint -> Cartesian nudge -> Plan 50 Hz Trajectory
    fireEvent.click(screen.getByRole("tab", { name: "Control" }));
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

  it("executes archetype-aware Smart Routines in Control, compiles HIYELX Praxis (SI) tasks into Python code, and bridges offline Operate back to Connect", () => {
    enterDiscobolusMachine();
    fireEvent.click(screen.getByRole("button", { name: "Operate" }));

    // 1. Open Control tab -> archetype-aware Routines menu -> run Pick & Place routine
    fireEvent.click(screen.getByRole("tab", { name: "Control" }));
    fireEvent.click(screen.getByRole("button", { name: "Smart routines" }));
    const routinesMenu = screen.getByLabelText("Archetype smart routines");
    expect(routinesMenu).toBeInTheDocument();
    fireEvent.click(within(routinesMenu).getByRole("button", { name: /Smart Pick & Place/i }));
    expect(screen.getByLabelText("50 Hz trajectory scrubber")).toBeInTheDocument();

    // 2. Praxis tab (HIYELX SI) compiles natural-language tasks into 50 Hz plan + HiyelxProgram Python code
    fireEvent.click(screen.getByRole("tab", { name: "Praxis" }));
    expect(screen.getByLabelText("HIYELX Praxis Spatial Intelligence Planner")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("HIYELX Praxis task instruction"), {
      target: { value: "Mavi küpü al yeşil alana bırak" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Plan Motion & Generate Python/i }));
    expect(screen.getByLabelText("HIYELX Praxis plan result")).toHaveTextContent("50 Hz Plan Compiled");
    expect(screen.getByLabelText("HIYELX Praxis generated Python code")).toHaveTextContent(
      "class HiyelxDiscobolusA6Program(HiyelxProgram)",
    );

    // 3. Live tab Go to Connect CTA jumps directly to the Connect onboarding workspace
    fireEvent.click(screen.getByRole("tab", { name: "Live" }));
    fireEvent.click(screen.getByRole("button", { name: /Go to Connect/i }));
    expect(screen.getByLabelText("Connect Python to Your Machine")).toBeInTheDocument();
  });

  it("opens Forge Physics Twin Stage via Command Palette with Drop Test Box, Builder cell deep-link, and return to Operate", () => {
    enterDiscobolusMachine();
    fireEvent.click(screen.getByRole("button", { name: "Operate" }));

    // Plan a routine first so Physics Twin Stage receives an active motion plan
    fireEvent.click(screen.getByRole("tab", { name: "Control" }));
    fireEvent.click(screen.getByRole("button", { name: "Smart routines" }));
    fireEvent.click(
      within(screen.getByLabelText("Archetype smart routines")).getByRole("button", {
        name: /Smart Pick & Place/i,
      }),
    );
    expect(screen.getByLabelText("50 Hz trajectory scrubber")).toBeInTheDocument();

    // Open Physics Twin Stage via Command Palette
    fireEvent.click(screen.getByRole("button", { name: "Commands" }));
    fireEvent.click(screen.getByRole("button", { name: /Switch to Operate · Physics Twin Stage/ }));
    expect(screen.getByLabelText("Live 3D Simulation and Verification Stage")).toBeInTheDocument();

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

  it("supports Light/Dark stage theme toggle, Ghost overlay, Named Poses, RPY orientation lock, and Safe Stop / Resume in Operate", () => {
    enterDiscobolusMachine();
    fireEvent.click(screen.getByRole("button", { name: "Operate" }));

    // Light Studio default stage + 1-click Dark Industrial toggle
    const stage = screen.getByRole("img", { name: "3D Robot Kinematic Preview" });
    expect(stage).toHaveAttribute("data-stage-theme", "light-studio");
    fireEvent.click(screen.getByRole("button", { name: "Toggle 3D stage theme" }));
    expect(stage).toHaveAttribute("data-stage-theme", "dark-industrial");

    // Ghost overlay starts off cleanly and toggles on
    const ghostBtn = screen.getByRole("button", { name: "Ghost" });
    expect(ghostBtn).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(ghostBtn);
    expect(ghostBtn).toHaveAttribute("aria-pressed", "true");

    // Control tab: Saved Poses (Zero default + inline jog Save Pose) + Lock RPY + Record Waypoint
    fireEvent.click(screen.getByRole("tab", { name: "Control" }));
    fireEvent.click(screen.getByRole("button", { name: "Move to saved pose: Zero" }));
    expect(screen.getByRole("button", { name: "Save current jog as pose" })).toBeInTheDocument();
    const lockRpy = screen.getByLabelText("Lock RPY") as HTMLInputElement;
    expect(lockRpy.checked).toBe(false);
    fireEvent.click(lockRpy);
    expect(lockRpy.checked).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: /Record Waypoint/ }));
    expect(screen.getByLabelText("Motion waypoints")).toHaveTextContent("Waypoints (2)");

    // Always-visible Safe Stop triggers alert on Live tab & Resume clears it
    fireEvent.click(screen.getByRole("tab", { name: "Live" }));
    fireEvent.click(screen.getByRole("button", { name: "Safe Stop" }));
    expect(screen.getByRole("alert")).toHaveTextContent("SAFE-STOP ACTIVE");
    fireEvent.click(screen.getByRole("button", { name: "Resume" }));
    expect(screen.queryByText("SAFE-STOP ACTIVE")).not.toBeInTheDocument();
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
