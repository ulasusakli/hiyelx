import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { StudioApp } from "../../apps/desktop/src/app/StudioApp.tsx";
import { useStudioUiStore } from "../../features/shell/uiStore.ts";

afterEach(() => {
  cleanup();
  useStudioUiStore.setState({
    activeView: "builder",
    activeProfile: "sim",
    selectedNodeId: null,
    activeEdgeKind: "dependency",
    commandPaletteOpen: false,
  });
});

describe("P4.3–P4.5 Studio RDE Workbench", () => {
  it("renders canonical-mock-rover workspace, adds a component, preserves YAML comments, and shows diff", () => {
    render(<StudioApp />);

    expect(screen.getByText("HIYELX Canonical Rover")).toBeInTheDocument();
    expect(screen.getByText("Lifecycle depends_on DAG valid")).toBeInTheDocument();
    expect(screen.getByText("Saved")).toBeDisabled();

    // Add a mock.motor from Robot Builder palette
    fireEvent.click(screen.getByRole("button", { name: "mock.motor" }));
    expect(screen.getByRole("button", { name: "Save robot.yaml" })).toBeEnabled();

    // Switch to Config & YAML view and verify comment round-trip preservation + new component
    fireEvent.click(screen.getByRole("button", { name: "Config & YAML" }));
    const editor = screen.getByLabelText("robot.yaml editor") as HTMLTextAreaElement;
    expect(editor.value).toContain("# HIYELX Canonical Simulation Rover");
    expect(editor.value).toContain("mock_motor_1");

    // Switch to Diff view and verify added lines appear
    fireEvent.click(screen.getByRole("button", { name: "Diff" }));
    expect(screen.getByText(/changed lines/)).toBeInTheDocument();
  });

  it("pauses visual write-back and disables Save when user enters invalid YAML without overwriting text", () => {
    render(<StudioApp />);
    fireEvent.click(screen.getByRole("button", { name: "Config & YAML" }));

    const editor = screen.getByLabelText("robot.yaml editor") as HTMLTextAreaElement;
    const brokenYaml = 'schema_version: "99"\nrobot:\n  id: broken\n  name: Broken\ncomponents: []\n';
    fireEvent.change(editor, { target: { value: brokenYaml } });

    expect(screen.getByRole("alert")).toHaveTextContent(/Unsupported schema_version/);
    expect(editor.value).toBe(brokenYaml);
    expect(screen.getByRole("button", { name: "Save robot.yaml" })).toBeDisabled();
  });

  it("switches starter templates and navigates via Command Palette", () => {
    render(<StudioApp />);
    fireEvent.click(screen.getByRole("button", { name: "single-sim-motor" }));
    expect(screen.getByText("HIYELX single-sim-motor")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Commands" }));
    expect(screen.getByRole("dialog", { name: "Command Palette" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Switch to Configuration Editor/ }));
    expect(screen.getByLabelText("robot.yaml editor")).toBeInTheDocument();
  });

  it("filters manifests in Component Explorer (M04) and adds a component into Robot Builder & robot.yaml", () => {
    render(<StudioApp />);
    fireEvent.click(screen.getByRole("button", { name: "Components" }));

    expect(screen.getByLabelText("Component and Driver Explorer")).toBeInTheDocument();
    const capSelect = screen.getByLabelText("Filter by capability");
    fireEvent.change(capSelect, { target: { value: "can_stream_frames" } });
    expect(screen.getByText("mock.camera")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Add to Robot Builder" }));
    expect(screen.getByLabelText("Visual Robot Builder")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save robot.yaml" })).toBeEnabled();

    fireEvent.click(screen.getByRole("button", { name: "Config & YAML" }));
    const editor = screen.getByLabelText("robot.yaml editor") as HTMLTextAreaElement;
    expect(editor.value).toContain("mock_camera_1");
  });

  it("streams telemetry samples into Monitor (M10) and correlates fault cards in Diagnostics (M11)", () => {
    render(<StudioApp />);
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
    render(<StudioApp />);
    fireEvent.click(screen.getByRole("button", { name: "Monitor" }));

    const input = screen.getByLabelText("Local Studio Host launch URL") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "http://0.0.0.0:43123/live#capability=" + "A".repeat(43) } });
    fireEvent.click(screen.getByRole("button", { name: "Connect 127.0.0.1" }));

    expect(input.value).toBe("");
    expect(screen.getByRole("alert")).toHaveTextContent(/invalid_origin/);
  });

  it("manages Data Flow (M06), Application Studio (M07), and opt-in Terminal in DevEnv (M08)", () => {
    render(<StudioApp />);

    // M06 Data Flow Designer
    fireEvent.click(screen.getByRole("button", { name: "Data Flow" }));
    expect(screen.getByLabelText("Connection and Data Flow Designer")).toBeInTheDocument();
    expect(screen.getByText(/Closed-loop feedback active/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Add Channel" }));
    expect(screen.getByText("robot/topic")).toBeInTheDocument();

    // M07 Application Studio
    fireEvent.click(screen.getByRole("button", { name: "Applications" }));
    expect(screen.getByLabelText("Application Studio")).toBeInTheDocument();
    expect(screen.getByText("Workflow valid")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Add Workflow Task" }));
    expect(screen.getByLabelText("applications/main.yaml preview")).toHaveTextContent("task_4");

    // M08 Developer Environment & Policy-Gated Terminal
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

  it("creates a 4-DOF arm simulation project via the 3-step Project Creation Wizard", () => {
    render(<StudioApp />);

    fireEvent.click(screen.getByRole("button", { name: "New Project Wizard" }));
    expect(screen.getByRole("dialog", { name: "New Project Wizard" })).toBeInTheDocument();

    // Step 1: pick 4-dof-arm and proceed
    fireEvent.click(screen.getByRole("button", { name: /4-DOF Manipulator Arm/ }));
    fireEvent.click(screen.getByRole("button", { name: "Next" }));

    // Step 2: set name & select MuJoCo physics
    const nameInput = screen.getByLabelText("Project Name") as HTMLInputElement;
    fireEvent.change(nameInput, { target: { value: "Lab 4DOF Arm" } });
    fireEvent.click(screen.getByRole("button", { name: /MuJoCo Full Physics/ }));
    fireEvent.click(screen.getByRole("button", { name: "Next" }));

    // Step 3: review CLI command & create
    expect(screen.getByText(/hiyelx init "Lab 4DOF Arm" --template 4-dof-arm --physics mujoco/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Create Project" }));

    expect(screen.queryByRole("dialog", { name: "New Project Wizard" })).not.toBeInTheDocument();
    expect(screen.getByText("Lab 4DOF Arm")).toBeInTheDocument();
    expect(screen.getByText("Lifecycle depends_on DAG valid")).toBeInTheDocument();

    // Verify generated YAML has backend: sim, physics_engine: mujoco, and base_yaw sim.servo
    fireEvent.click(screen.getByRole("button", { name: "Config & YAML" }));
    const editor = screen.getByLabelText("robot.yaml editor") as HTMLTextAreaElement;
    expect(editor.value).toContain("backend: sim");
    expect(editor.value).toContain("physics_engine: mujoco");
    expect(editor.value).toContain("base_yaw");
    expect(editor.value).toContain("sim.servo");
  });

  it("operates Kinematics & Motion Lab: 3D Gizmo IK, Teach & Jog waypoints, 50 Hz trajectory, and branded Python code", () => {
    render(<StudioApp />);

    fireEvent.click(screen.getByRole("button", { name: "Kinematics" }));
    expect(screen.getByLabelText("Kinematics and Motion Laboratory")).toBeInTheDocument();
    expect(screen.getByLabelText("3D Robot Kinematic Preview")).toBeInTheDocument();

    // Jog a joint and record a second waypoint
    const yawSlider = screen.getByLabelText("base_yaw") as HTMLInputElement;
    fireEvent.change(yawSlider, { target: { value: "2.1" } });
    fireEvent.click(screen.getByRole("button", { name: /Record Waypoint/ }));

    // Nudge 3D Gizmo X+ and verify live solve
    fireEvent.click(screen.getByRole("button", { name: "Gizmo x plus" }));

    // Plan 50 Hz trajectory and verify Pre-Flight Safety Gates + Scrubber
    fireEvent.click(screen.getByRole("button", { name: "Plan 50 Hz Trajectory" }));
    expect(screen.getByText(/50 Hz Trajectory Ready/)).toBeInTheDocument();
    expect(screen.getByTestId("preflight-gates")).toBeInTheDocument();
    expect(screen.getByLabelText("50 Hz trajectory scrubber")).toBeInTheDocument();

    // Branded Python code uses HIYELX APIs without third-party engine leaks
    const codePreview = screen.getByLabelText("Generated HIYELX motion Python code");
    expect(codePreview).toHaveTextContent("HIYELXSolver.from_project");
    expect(codePreview).toHaveTextContent("planner.analyze(trajectory)");
  });
});
