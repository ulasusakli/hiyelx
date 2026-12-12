import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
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

describe("HIYELX v1.25 — Pre-Seed Fleet & Surface Simplification", () => {
  it("renders the 4-step Pre-Seed workflow strip and decluttered HIYELX machine cards on Fleet Console", () => {
    render(<StudioApp />);

    // Local-first HIYELX Pulse header indicator
    expect(screen.getByText("HIYELX Pulse · 50 Hz")).toBeInTheDocument();

    // 4-step Pre-Seed workflow banner: Configure -> Motion -> Simulate -> Connect
    const workflow = screen.getByLabelText("HIYELX Pre-Seed workflow");
    expect(workflow).toHaveTextContent("Configure");
    expect(workflow).toHaveTextContent("Resources & Frame Tree");
    expect(workflow).toHaveTextContent("Motion");
    expect(workflow).toHaveTextContent("Simulate");
    expect(workflow).toHaveTextContent("Connect");
    expect(workflow).toHaveTextContent("hiyelx.Machine SDK");

    // Decluttered machine card: shows HIYELX Pulse engine + resource count without noisy "1 Main"
    const discobolusCard = screen.getByRole("button", {
      name: "HIYELX Discobolus A6 · Cell #01",
    });
    expect(within(discobolusCard).getByText("HIYELX Pulse")).toBeInTheDocument();
    expect(discobolusCard).toHaveTextContent(/6-DOF Arm · \d+ resources/);
    expect(discobolusCard).not.toHaveTextContent("1 Main");

    // Local sandbox starters remain available in subordinate footer
    expect(screen.getByText("Local sandbox starters:")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "+ single-sim-motor" })).toBeInTheDocument();
  });

  it("shows unified Frame + Pulse/Forge + hiyelx.Machine copy in New Machine modal", () => {
    render(<StudioApp />);

    fireEvent.click(screen.getByRole("button", { name: "New Machine" }));
    const dialog = screen.getByRole("dialog", { name: "Create New Machine" });
    expect(dialog).toHaveTextContent("Resources & Frames");
    expect(dialog).toHaveTextContent("HIYELX Pulse / Forge");
    expect(dialog).toHaveTextContent("hiyelx.Machine");
  });

  it("jumps from Motion, Simulate, and Builder straight to Configure -> Connection via 1-click Python SDK header button", () => {
    render(<StudioApp />);

    fireEvent.click(screen.getByRole("button", { name: "HIYELX Discobolus A6 · Cell #01" }));
    expect(screen.getByLabelText("Machine Configuration Studio")).toBeInTheDocument();

    // Switch to Builder inside Configure, then verify 1-click Python SDK jumps back to Connection!
    fireEvent.click(screen.getByRole("tab", { name: "Builder" }));
    expect(screen.getByLabelText("Robot Builder Component Tree")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Open Python SDK Connect" }));
    expect(screen.getByLabelText("Connect Python to Your Machine")).toBeInTheDocument();

    // Switch to Motion, then click Python SDK header button -> lands directly on Connection panel
    fireEvent.click(screen.getByRole("button", { name: "Motion" }));
    expect(screen.getByLabelText("Kinematics and Motion Laboratory")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Open Python SDK Connect" }));
    expect(screen.getByLabelText("Connect Python to Your Machine")).toBeInTheDocument();

    // Switch to Simulate, then click Python SDK header button -> lands directly on Connection panel
    fireEvent.click(screen.getByRole("button", { name: "Simulate" }));
    expect(screen.getByLabelText("Live 3D Simulation and Verification Stage")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Open Python SDK Connect" }));
    expect(screen.getByLabelText("Connect Python to Your Machine")).toBeInTheDocument();
  });

  it("renders upgraded from hiyelx import Machine snippet in Configure -> Code and branded HIYELX Pulse in Observe", () => {
    render(<StudioApp />);

    fireEvent.click(screen.getByRole("button", { name: "HIYELX Discobolus A6 · Cell #01" }));
    fireEvent.click(screen.getByRole("tab", { name: "Code" }));
    fireEvent.click(screen.getByRole("button", { name: /machine_sdk\.py/ }));

    const preview = screen.getByLabelText("Machine configuration code preview");
    expect(preview).toHaveTextContent("from hiyelx import Machine");
    expect(preview).toHaveTextContent("await Machine.connect(CONFIG_PATH)");
    expect(preview).toHaveTextContent("machine.motion.frames()");

    // Observe bar shows unified HIYELX Pulse branding rather than raw internal engine id
    fireEvent.click(screen.getByRole("button", { name: "Observe" }));
    expect(screen.getByText("HIYELX Pulse")).toBeInTheDocument();
  });
});
