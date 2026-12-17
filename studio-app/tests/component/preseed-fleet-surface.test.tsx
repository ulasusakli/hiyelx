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
  it("opens a fresh workspace with 0 pre-seeded phantom machines, 1 Core Robotics Team, and an industrial commissioning workbench", () => {
    render(<StudioApp />);

    expect(screen.getByText("HIYELX Pulse · 50 Hz")).toBeInTheDocument();
    expect(screen.getByLabelText("Empty workspace machine commissioning")).toBeInTheDocument();
    expect(screen.getByText("Provision Your First Machine")).toBeInTheDocument();
    expect(screen.getByText("01 · HOST PROVISIONING")).toBeInTheDocument();
    expect(screen.getByText("02 · ROBOT PLATFORM BINDING")).toBeInTheDocument();
    expect(screen.getByText("03 · VERIFY & DRIVE")).toBeInTheDocument();

    // Zero pre-seeded phantom robots on fresh launch
    expect(screen.queryByText("HIYELX Discobolus A6 · Cell #01")).not.toBeInTheDocument();
    expect(screen.queryByText("HIYELX Kouros S5 · Bench #01")).not.toBeInTheDocument();

    // Clean Workspace -> Teams -> Machines sidebar
    expect(
      screen.getByRole("button", { name: "Core Robotics Team — 0 active of 0 machines" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Workspace Settings" })).toBeInTheDocument();
  });

  it("provisions a hardware-profiled machine (Target Compute Host + Simulation Engine) and supports Import YAML / Starter", () => {
    render(<StudioApp />);

    fireEvent.click(screen.getByRole("button", { name: "New Machine" }));
    const dialog = screen.getByRole("dialog", { name: "Create New Machine" });

    const modeTabs = within(dialog).getByRole("tablist", { name: "Machine creation mode" });
    expect(within(modeTabs).getByRole("tab", { name: "Provision Host" })).toHaveAttribute(
      "aria-selected",
      "true",
    );

    const computeGroup = within(dialog).getByRole("radiogroup", { name: "Target compute host" });
    const orinRadio = within(computeGroup).getByRole("radio", { name: /NVIDIA Jetson Orin/i });
    fireEvent.click(orinRadio);
    expect(orinRadio).toHaveAttribute("aria-checked", "true");

    const engineGroup = within(dialog).getByRole("radiogroup", { name: "Machine simulation engine" });
    const forgeRadio = within(engineGroup).getByRole("radio", { name: /Forge · 500Hz/i });
    fireEvent.click(forgeRadio);
    expect(forgeRadio).toHaveAttribute("aria-checked", "true");

    fireEvent.change(within(dialog).getByLabelText("Machine Name"), {
      target: { value: "Orin Cell 01" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Create Machine" }));

    // Opens directly into Configure, and returning to Fleet displays the provisioned hardware spec plate
    expect(screen.getByLabelText("Machine Configuration Studio")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Fleet" }));

    const card = screen.getByRole("button", { name: "Orin Cell 01" });
    expect(card).toHaveTextContent("JETSON ORIN");
    expect(card).toHaveTextContent("HIYELX Forge");
    expect(card).toHaveTextContent("orin-cell-01.local");
    expect(card).toHaveTextContent("No robot bound");

    // Verify Import YAML / Starter tab inside New Machine modal
    fireEvent.click(screen.getByRole("button", { name: "New Machine" }));
    const dialog2 = screen.getByRole("dialog", { name: "Create New Machine" });
    const modeTabs2 = within(dialog2).getByRole("tablist", { name: "Machine creation mode" });
    fireEvent.click(within(modeTabs2).getByRole("tab", { name: "Import YAML / Starter" }));
    expect(within(dialog2).getByRole("button", { name: "Choose YAML File" })).toBeInTheDocument();
    expect(within(dialog2).getByRole("button", { name: "+ single-sim-motor" })).toBeInTheDocument();
  });

  it("renders industrial hardware spec plates, 5-tab machine navigation, and harmonized Observe/Simulate chrome", () => {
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

    const primaryNav = screen.getByLabelText("Primary studio sections");
    expect(within(primaryNav).getByRole("button", { name: "Configure" })).toBeInTheDocument();
    expect(within(primaryNav).getByRole("button", { name: "Motion" })).toBeInTheDocument();
    expect(within(primaryNav).getByRole("button", { name: "Simulate" })).toBeInTheDocument();
    expect(within(primaryNav).getByRole("button", { name: "Connect" })).toBeInTheDocument();
    expect(within(primaryNav).getByRole("button", { name: "Observe" })).toBeInTheDocument();

    // Redundant right-header Python SDK button & noisy valid badge stay removed
    expect(screen.queryByRole("button", { name: "Open Python SDK Connect" })).not.toBeInTheDocument();
    expect(screen.queryByText("Config valid")).not.toBeInTheDocument();

    // Top-level Connect workspace & quick jump to Motion 3D Scene
    fireEvent.click(within(primaryNav).getByRole("button", { name: "Connect" }));
    expect(screen.getByLabelText("Machine Python Connect View")).toBeInTheDocument();
    expect(screen.getByLabelText("Connect Python to Your Machine")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Watch Live in Motion/i }));
    expect(screen.getByLabelText("Kinematics and Motion Laboratory")).toBeInTheDocument();

    // Code mode SDK snippet
    fireEvent.click(within(primaryNav).getByRole("button", { name: "Configure" }));
    fireEvent.click(screen.getByRole("tab", { name: "Code" }));
    fireEvent.click(screen.getByRole("button", { name: /machine_sdk\.py/ }));
    const preview = screen.getByLabelText("Machine configuration code preview");
    expect(preview).toHaveTextContent("from hiyelx import Machine");
    expect(preview).toHaveTextContent("await Machine.connect(CONFIG_PATH)");
    expect(preview).toHaveTextContent("machine.motion.frames()");

    // Observe bar & harmonized Replay / Monitor / Diagnostics headers
    fireEvent.click(within(primaryNav).getByRole("button", { name: "Observe" }));
    expect(screen.getByText("HIYELX Pulse")).toBeInTheDocument();
    expect(screen.getByText("history.sqlite3 (read-only)")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Monitor" }));
    expect(screen.getByRole("heading", { name: "Live Telemetry" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Diagnostics" }));
    expect(screen.getByText("No active faults")).toBeInTheDocument();

    // Simulate stage removes legacy "3 · Physics Twin" pill clutter
    fireEvent.click(within(primaryNav).getByRole("button", { name: "Simulate" }));
    expect(screen.getByLabelText("Live 3D Simulation and Verification Stage")).toBeInTheDocument();
    expect(screen.queryByText(/3 · Physics Twin/)).not.toBeInTheDocument();
  });

  it("delivers Robot-First Pre-Seed Configure showing all 5 flagship HIYELX platforms with 1-click binding and active hardware spec banner", () => {
    render(<StudioApp />);

    // 1. Provision a fresh machine -> opens directly into Robot-First Configure
    fireEvent.click(screen.getByRole("button", { name: "New Machine" }));
    const dialog = screen.getByRole("dialog", { name: "Create New Machine" });
    fireEvent.change(within(dialog).getByLabelText("Machine Name"), {
      target: { value: "Hera Mobile Cell #01" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Create Machine" }));

    // 2. Robot Platform Binding Workbench shows all 5 flagship HIYELX platforms inline
    const workbench = screen.getByLabelText("Robot Platform Binding Workbench");
    expect(within(workbench).getByLabelText("Robot platform HIYELX Discobolus A6")).toBeInTheDocument();
    expect(within(workbench).getByLabelText("Robot platform HIYELX Kouros S5")).toBeInTheDocument();
    expect(within(workbench).getByLabelText("Robot platform HIYELX Laocoon B8")).toBeInTheDocument();
    expect(within(workbench).getByLabelText("Robot platform HIYELX Lagari R2")).toBeInTheDocument();
    const heraCard = within(workbench).getByLabelText("Robot platform HIYELX Hera M6");
    expect(heraCard).toHaveTextContent("750 mm");
    expect(heraCard).toHaveTextContent("3.5 kg");
    expect(heraCard).toHaveTextContent("44.5 kg");

    // 3. 1-click Bind Platform on HIYELX Hera M6 -> transitions directly into configured datasheet banner
    fireEvent.click(within(heraCard).getByRole("button", { name: "Bind HIYELX Hera M6" }));
    const banner = screen.getByLabelText("Bound robot platform datasheet");
    expect(banner).toHaveTextContent("HIYELX Hera M6");
    expect(banner).toHaveTextContent("AMR + 6-DOF");
    expect(banner).toHaveTextContent("community/hiyelx/hera-m6@1.0.0");

    // 4. Verify Code tab carries exact design_ref and Drive in Motion unlocks live kinematics
    fireEvent.click(screen.getByRole("tab", { name: "Code" }));
    const yamlEditor = screen.getByLabelText("robot.yaml editor") as HTMLTextAreaElement;
    expect(yamlEditor.value).toContain("design_ref: community/hiyelx/hera-m6@1.0.0");

    fireEvent.click(screen.getByRole("tab", { name: "Builder" }));
    fireEvent.click(within(screen.getByLabelText("Bound robot platform datasheet")).getByRole("button", { name: /Drive in Motion/i }));
    expect(screen.getByLabelText("Kinematics and Motion Laboratory")).toBeInTheDocument();
    expect(screen.getByLabelText("Active robot machine")).toHaveTextContent("AMR + 6-DOF");
    const stage3d = screen.getByRole("img", { name: "3D Robot Kinematic Preview" });
    expect(stage3d).toHaveAttribute("data-stage-theme", "dark-industrial");
    expect(stage3d).toHaveTextContent(/mobile_manipulator · 6-DOF/);
  });
});
