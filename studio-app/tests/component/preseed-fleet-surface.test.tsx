import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { StudioApp } from "../../apps/desktop/src/app/StudioApp.tsx";
import { useStudioUiStore } from "../../features/shell/uiStore.ts";
import { seedDemoWorkspaceInStorage } from "../helpers/seedDemoWorkspace.ts";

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

describe("HIYELX Studio — RSI Workspace Console, Zero Phantom Robots & Hardware Provisioning", () => {
  it("opens a fresh workspace with 0 pre-seeded phantom machines, Workspace + Members navigation (no Teams), and an industrial commissioning workbench", () => {
    render(<StudioApp />);

    expect(screen.getAllByText("HIYELX Pulse · 50 Hz").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByLabelText("Empty workspace machine commissioning")).toBeInTheDocument();
    expect(screen.getByText("Provision Your First Machine")).toBeInTheDocument();
    expect(screen.getByText("01 · HOST PROVISIONING")).toBeInTheDocument();
    expect(screen.getByText("02 · ROBOT PLATFORM BINDING")).toBeInTheDocument();
    expect(screen.getByText("03 · VERIFY & DRIVE")).toBeInTheDocument();

    // Zero pre-seeded phantom robots on fresh launch
    expect(screen.queryByText("HIYELX Discobolus A6 · Cell #01")).not.toBeInTheDocument();
    expect(screen.queryByText("HIYELX Kouros S5 · Bench #01")).not.toBeInTheDocument();

    // Clean Workspace -> Machines & Workspace Members sidebar (no Teams!)
    expect(screen.getByRole("button", { name: /All Machines/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Workspace Members/ })).toBeInTheDocument();
    expect(screen.queryByText("Core Robotics Team")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Workspace Settings" })).toBeInTheDocument();
  });

  it("provisions a single-flow machine (Robot Platform + 2-mode Compute Host, Workspace-inherited Simulation Engine, secondary YAML import)", () => {
    render(<StudioApp />);

    fireEvent.click(screen.getByRole("button", { name: "New Machine" }));
    const dialog = screen.getByRole("dialog", { name: "Create New Machine" });

    // Single-flow modal: NO redundant Provision/Import tab split and NO per-machine Simulation Engine picker
    expect(within(dialog).queryByRole("tablist", { name: "Machine creation mode" })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole("radiogroup", { name: "Machine simulation engine" })).not.toBeInTheDocument();
    expect(dialog).toHaveTextContent("HIYELX Pulse · 50 Hz");
    expect(within(dialog).getByRole("button", { name: "Import robot.yaml" })).toBeInTheDocument();

    // 2 Compute Host modes: Local Runtime active, Edge Hardware strictly locked in Pre-Seed
    const computeGroup = within(dialog).getByRole("radiogroup", { name: "Compute host target" });
    const localRadio = within(computeGroup).getByRole("radio", { name: /Local Runtime/i });
    const edgeRadio = within(computeGroup).getByRole("radio", { name: /Edge Hardware/i });
    expect(localRadio).toHaveAttribute("aria-checked", "true");
    expect(edgeRadio).toBeDisabled();
    expect(edgeRadio).toHaveTextContent("LOCKED · PRE-SEED");
    fireEvent.click(edgeRadio);
    expect(edgeRadio).toHaveAttribute("aria-checked", "false");

    // Light-mode real-time 3D studio preview renders on the right and switches cleanly when selecting Lagari R2 -> Blank
    const discPreview = within(dialog).getByLabelText(/HIYELX Discobolus A6 3D studio preview/i);
    expect(discPreview).toBeInTheDocument();
    expect(discPreview.querySelector('[data-stage-theme="light-studio"]')).toBeInTheDocument();
    const robotGroup = within(dialog).getByRole("radiogroup", { name: "Robot platform selection" });
    fireEvent.click(within(robotGroup).getByRole("radio", { name: /HIYELX Lagari R2/i }));
    expect(
      within(dialog).getByLabelText(/HIYELX Lagari R2 3D studio preview/i),
    ).toBeInTheDocument();
    fireEvent.click(within(robotGroup).getByRole("radio", { name: /Blank Machine/i }));

    fireEvent.change(within(dialog).getByLabelText("Machine Name"), {
      target: { value: "Orin Cell 01" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Create Machine" }));

    // Opens directly into Configure, and returning to Fleet displays honest OFFLINE local spec plate
    expect(screen.getByLabelText("Machine Configuration Studio")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Fleet" }));

    const card = screen.getByRole("button", { name: "Orin Cell 01" });
    expect(card).toHaveTextContent("LOCAL · 127.0.0.1");
    expect(card).toHaveTextContent("OFFLINE");
    expect(card).toHaveTextContent("HIYELX Pulse");
    expect(card).toHaveTextContent("127.0.0.1");
    expect(card).toHaveTextContent("No robot bound");
  });

  it("renders industrial hardware spec plates, 4-tab machine navigation (Configure · Connect · Operate · Observe), and harmonized Observe chrome", () => {
    seedDemoWorkspaceInStorage();
    render(<StudioApp />);

    // Decluttered industrial machine card with hardware telemetry plate + single ⋯ menu
    const discobolusCard = screen.getByRole("button", {
      name: "HIYELX Discobolus A6 · Cell #01",
    });
    expect(within(discobolusCard).getByText("HIYELX Pulse")).toBeInTheDocument();
    expect(discobolusCard).toHaveTextContent(/6-DOF Arm · \d+ resources/);
    expect(within(discobolusCard).queryByText("Valid")).not.toBeInTheDocument();
    expect(
      within(discobolusCard).getByRole("button", {
        name: "Actions for HIYELX Discobolus A6 · Cell #01",
      }),
    ).toBeInTheDocument();

    fireEvent.click(discobolusCard);
    expect(screen.getByLabelText("Machine Configuration Studio")).toBeInTheDocument();

    // Clean 4-verb navigation: Configure -> Connect -> Operate -> Observe (no separate Simulate tab!)
    const primaryNav = screen.getByLabelText("Primary studio sections");
    const navButtons = within(primaryNav).getAllByRole("button");
    expect(navButtons.map((b) => b.textContent?.trim())).toEqual([
      "Configure",
      "Connect",
      "Operate",
      "Observe",
    ]);
    expect(within(primaryNav).queryByRole("button", { name: "Simulate" })).not.toBeInTheDocument();

    // Redundant right-header Python SDK button & noisy valid badge stay removed
    expect(screen.queryByRole("button", { name: "Open Python SDK Connect" })).not.toBeInTheDocument();
    expect(screen.queryByText("Config valid")).not.toBeInTheDocument();

    // Top-level Connect workspace & quick jump to Operate 3D Scene
    fireEvent.click(within(primaryNav).getByRole("button", { name: "Connect" }));
    expect(screen.getByLabelText("Machine Python Connect View")).toBeInTheDocument();
    expect(screen.getByLabelText("Connect Python to Your Machine")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Watch Live in Operate/i }));
    expect(screen.getByLabelText("Kinematics and Motion Laboratory")).toBeInTheDocument();

    // Code mode unified HiyelxProgram SDK snippet
    fireEvent.click(within(primaryNav).getByRole("button", { name: "Configure" }));
    fireEvent.click(screen.getByRole("tab", { name: "Code" }));
    fireEvent.click(screen.getByRole("button", { name: /machine_sdk\.py/ }));
    const preview = screen.getByLabelText("Machine configuration code preview");
    expect(preview).toHaveTextContent("from hiyelx import HiyelxProgram");
    expect(preview).toHaveTextContent("await cell.move_to(Pose3D(");
    expect(preview).toHaveTextContent("HiyelxDiscobolusA6Cell01Program.execute()");

    // Observe bar & harmonized 2-tab Replay / Monitor (Logs & Faults embedded in Monitor)
    fireEvent.click(within(primaryNav).getByRole("button", { name: "Observe" }));
    expect(screen.getByText("HIYELX Pulse")).toBeInTheDocument();
    expect(screen.getByLabelText("No machine runs empty state")).toHaveTextContent(
      "No Recorded Runs for HIYELX Discobolus A6",
    );
    expect(screen.queryByRole("button", { name: "Diagnostics" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Monitor" }));
    expect(screen.getByRole("heading", { name: "Live Telemetry" })).toBeInTheDocument();
    expect(screen.getByText("No Active Faults")).toBeInTheDocument();
  });

  it("binds HIYELX Hera M6 directly at machine creation and unlocks Bound Datasheet Banner + Dark 3D Stage in Operate", () => {
    render(<StudioApp />);

    // 1. Provision a machine with HIYELX Hera M6 selected directly inside New Machine modal
    fireEvent.click(screen.getByRole("button", { name: "New Machine" }));
    const dialog = screen.getByRole("dialog", { name: "Create New Machine" });
    fireEvent.change(within(dialog).getByLabelText("Machine Name"), {
      target: { value: "Hera Mobile Cell #01" },
    });
    const robotGroup = within(dialog).getByRole("radiogroup", { name: "Robot platform selection" });
    expect(within(robotGroup).getByRole("radio", { name: /HIYELX Discobolus A6/i })).toBeInTheDocument();
    expect(within(robotGroup).getByRole("radio", { name: /HIYELX Kouros S5/i })).toBeInTheDocument();
    expect(within(robotGroup).getByRole("radio", { name: /HIYELX Laocoon B8/i })).toBeInTheDocument();
    expect(within(robotGroup).getByRole("radio", { name: /HIYELX Lagari R2/i })).toBeInTheDocument();
    fireEvent.click(within(robotGroup).getByRole("radio", { name: /HIYELX Hera M6/i }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Create Machine" }));

    // 2. Lands directly on Configure → Builder cleanly (no bulky Robot Design banner)
    expect(screen.getByLabelText("Robot Builder Component Tree")).toBeInTheDocument();
    expect(screen.queryByLabelText("Bound robot platform datasheet")).not.toBeInTheDocument();

    // 3. Verify Code tab carries exact design_ref and top-level Operate opens Light Studio 3D Stage (with 1-click Dark toggle)
    fireEvent.click(screen.getByRole("tab", { name: "Code" }));
    const yamlEditor = screen.getByLabelText("robot.yaml editor") as HTMLTextAreaElement;
    expect(yamlEditor.value).toContain("design_ref: community/hiyelx/hera-m6@1.0.0");

    fireEvent.click(screen.getByRole("button", { name: "Operate" }));
    expect(screen.getByLabelText("Kinematics and Motion Laboratory")).toBeInTheDocument();
    expect(screen.getByLabelText("Active robot machine")).toHaveTextContent("AMR + 6-DOF");
    const stage3d = screen.getByRole("img", { name: "3D Robot Kinematic Preview" });
    expect(stage3d).toHaveAttribute("data-stage-theme", "light-studio");
    expect(stage3d).toHaveTextContent(/mobile_manipulator · 6-DOF/);
    fireEvent.click(screen.getByRole("button", { name: "Toggle 3D stage theme" }));
    expect(stage3d).toHaveAttribute("data-stage-theme", "dark-industrial");
  });
});
