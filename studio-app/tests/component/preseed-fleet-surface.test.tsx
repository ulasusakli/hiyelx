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
  it("renders the decluttered Linear/Viam-style Fleet Console without workflow banner, sandbox footer, or noisy card icons", () => {
    render(<StudioApp />);

    // Local-first HIYELX Pulse header indicator
    expect(screen.getByText("HIYELX Pulse · 50 Hz")).toBeInTheDocument();

    // Redundant 4-step workflow banner, sandbox footer, and sidebar clutter removed
    expect(screen.queryByLabelText("HIYELX Pre-Seed workflow")).not.toBeInTheDocument();
    expect(screen.queryByText("Local sandbox starters:")).not.toBeInTheDocument();
    expect(screen.queryByText("Local-First Runtime Active")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Deployments$/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Replay History$/ })).not.toBeInTheDocument();

    // Lean sidebar still provides Workspace Settings
    expect(screen.getByRole("button", { name: "Workspace Settings" })).toBeInTheDocument();

    // Decluttered machine card: shows HIYELX Pulse engine + resource count + single ⋯ menu
    const discobolusCard = screen.getByRole("button", {
      name: "HIYELX Discobolus A6 · Cell #01",
    });
    expect(within(discobolusCard).getByText("HIYELX Pulse")).toBeInTheDocument();
    expect(discobolusCard).toHaveTextContent(/6-DOF Arm · \d+ resources/);
    expect(discobolusCard).not.toHaveTextContent("1 Main");
    expect(within(discobolusCard).queryByText("Valid")).not.toBeInTheDocument();
    expect(
      within(discobolusCard).getByRole("button", {
        name: "Actions for HIYELX Discobolus A6 · Cell #01",
      }),
    ).toBeInTheDocument();
  });

  it("exposes 2 clean paths (Blank Machine vs Import YAML / Starter) in New Machine modal", () => {
    render(<StudioApp />);

    fireEvent.click(screen.getByRole("button", { name: "New Machine" }));
    const dialog = screen.getByRole("dialog", { name: "Create New Machine" });
    expect(dialog).toHaveTextContent("Resources & Frames");
    expect(dialog).toHaveTextContent("HIYELX Pulse / Forge");
    expect(dialog).toHaveTextContent("hiyelx.Machine");

    const modeTabs = within(dialog).getByRole("tablist", { name: "Machine creation mode" });
    expect(within(modeTabs).getByRole("tab", { name: "Blank Machine" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    fireEvent.click(within(modeTabs).getByRole("tab", { name: "Import YAML / Starter" }));
    expect(within(dialog).getByRole("button", { name: "Choose YAML File" })).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "+ single-sim-motor" })).toBeInTheDocument();
  });

  it("provides a 5-tab machine header (Configure · Motion · Simulate · Connect · Observe) without a duplicate right-header Python SDK button", () => {
    render(<StudioApp />);

    fireEvent.click(screen.getByRole("button", { name: "HIYELX Discobolus A6 · Cell #01" }));
    expect(screen.getByLabelText("Machine Configuration Studio")).toBeInTheDocument();

    const primaryNav = screen.getByLabelText("Primary studio sections");
    expect(within(primaryNav).getByRole("button", { name: "Configure" })).toBeInTheDocument();
    expect(within(primaryNav).getByRole("button", { name: "Motion" })).toBeInTheDocument();
    expect(within(primaryNav).getByRole("button", { name: "Simulate" })).toBeInTheDocument();
    expect(within(primaryNav).getByRole("button", { name: "Connect" })).toBeInTheDocument();
    expect(within(primaryNav).getByRole("button", { name: "Observe" })).toBeInTheDocument();

    // Redundant right-header Python SDK button & noisy valid badge are removed
    expect(screen.queryByRole("button", { name: "Open Python SDK Connect" })).not.toBeInTheDocument();
    expect(screen.queryByText("Config valid")).not.toBeInTheDocument();

    // Switch to Builder inside Configure, then jump directly to top-level Connect workspace
    fireEvent.click(screen.getByRole("tab", { name: "Builder" }));
    expect(screen.getByLabelText("Robot Builder Component Tree")).toBeInTheDocument();

    fireEvent.click(within(primaryNav).getByRole("button", { name: "Connect" }));
    expect(screen.getByLabelText("Machine Python Connect View")).toBeInTheDocument();
    expect(screen.getByLabelText("Connect Python to Your Machine")).toBeInTheDocument();

    // Quick jump from Connect -> Motion 3D Scene, then back to Connect
    fireEvent.click(screen.getByRole("button", { name: /Watch Live in Motion/i }));
    expect(screen.getByLabelText("Kinematics and Motion Laboratory")).toBeInTheDocument();

    fireEvent.click(within(primaryNav).getByRole("button", { name: "Connect" }));
    expect(screen.getByLabelText("Machine Python Connect View")).toBeInTheDocument();

    // Switch to Simulate, then back to top-level Connect
    fireEvent.click(within(primaryNav).getByRole("button", { name: "Simulate" }));
    expect(screen.getByLabelText("Live 3D Simulation and Verification Stage")).toBeInTheDocument();

    fireEvent.click(within(primaryNav).getByRole("button", { name: "Connect" }));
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

    // Observe bar shows unified HIYELX Pulse branding and consistent Replay / Monitor / Diagnostics headers
    fireEvent.click(screen.getByRole("button", { name: "Observe" }));
    expect(screen.getByText("HIYELX Pulse")).toBeInTheDocument();
    expect(screen.getByText("history.sqlite3 (read-only)")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Monitor" }));
    expect(screen.getByRole("heading", { name: "Live Telemetry" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Diagnostics" }));
    expect(screen.getByText("No active faults")).toBeInTheDocument();

    // Simulate stage removes legacy "3 · Physics Twin" pill clutter
    const primaryNav = screen.getByLabelText("Primary studio sections");
    fireEvent.click(within(primaryNav).getByRole("button", { name: "Simulate" }));
    expect(screen.getByLabelText("Live 3D Simulation and Verification Stage")).toBeInTheDocument();
    expect(screen.queryByText(/3 · Physics Twin/)).not.toBeInTheDocument();
  });
});
