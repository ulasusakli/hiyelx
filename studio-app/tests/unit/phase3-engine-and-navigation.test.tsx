import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { StudioApp } from "../../apps/desktop/src/app/StudioApp.tsx";
import { useStudioUiStore } from "../../features/shell/uiStore.ts";
import { seedDemoWorkspaceInStorage } from "../helpers/seedDemoWorkspace.ts";

function enterDiscobolusMachine() {
  seedDemoWorkspaceInStorage();
  render(<StudioApp />);
  fireEvent.click(screen.getByRole("button", { name: "HIYELX Discobolus A6 · Cell #01" }));
}

describe("Phase 3 — Single Workspace Physics Engine Authority & Clean Navigation", () => {
  afterEach(() => {
    cleanup();
    window.localStorage.clear();
    useStudioUiStore.setState({
      activeView: "projects",
      activeProfile: "sim",
      selectedNodeId: null,
      commandPaletteOpen: false,
    });
  });

  it("propagates Workspace Settings physics engine across all modules without silently dirtying robot.yaml", () => {
    enterDiscobolusMachine();

    // Initially clean on Configure (default HIYELX Pulse)
    expect(screen.getByRole("button", { name: "Saved" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Save robot.yaml" })).not.toBeInTheDocument();

    // Observe shows HIYELX Pulse from Workspace Settings
    fireEvent.click(screen.getByRole("button", { name: "Observe" }));
    expect(screen.getByText("HIYELX Pulse")).toBeInTheDocument();

    // Clicking the engine pill in Observe opens Workspace Settings directly
    fireEvent.click(screen.getByRole("button", { name: "HIYELX Pulse" }));
    const settings = screen.getByLabelText("HIYELX Workspace Settings");
    expect(settings).toBeInTheDocument();

    // Switch Workspace default physics engine to HIYELX Forge (mujoco)
    const engineGroup = within(settings).getByRole("radiogroup", {
      name: "Workspace default simulation engine",
    });
    fireEvent.click(within(engineGroup).getByRole("radio", { name: /HIYELX Forge/i }));
    fireEvent.click(within(settings).getByRole("button", { name: "Save General Settings" }));

    // Return to Fleet and re-open Discobolus
    fireEvent.click(screen.getByRole("button", { name: "Fleet" }));
    fireEvent.click(screen.getByRole("button", { name: "HIYELX Discobolus A6 · Cell #01" }));

    // robot.yaml MUST remain clean (not silently dirtied by Workspace engine switch)
    expect(screen.getByRole("button", { name: "Saved" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Save robot.yaml" })).not.toBeInTheDocument();

    // Observe now reflects HIYELX Forge consistently
    fireEvent.click(screen.getByRole("button", { name: "Observe" }));
    expect(screen.getByText("HIYELX Forge")).toBeInTheDocument();

    // Machine status popover in header also reflects HIYELX Forge · 500 Hz
    fireEvent.click(screen.getByRole("button", { name: "Toggle machine connection status" }));
    expect(screen.getByRole("dialog", { name: "Machine live connection status" })).toHaveTextContent(
      "HIYELX Forge · 500 Hz",
    );
  });

  it("maps Forge Verification cleanly under Observe with 1-click return to Replay/Monitor and no robot.yaml dirtying", () => {
    enterDiscobolusMachine();

    // Record a run from Operate -> Control -> Smart routines
    fireEvent.click(screen.getByRole("button", { name: "Operate" }));
    fireEvent.click(screen.getByRole("tab", { name: "Control" }));
    fireEvent.click(screen.getByRole("button", { name: "Smart routines" }));
    fireEvent.click(
      within(screen.getByLabelText("Archetype smart routines")).getByRole("button", {
        name: /Smart Pick & Place/i,
      }),
    );

    // Go to Observe -> Replay (Replay in Forge is hidden until Forge is active)
    fireEvent.click(screen.getByRole("button", { name: "Observe" }));
    expect(screen.getByRole("img", { name: "3D Run Replay Stage" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Replay in Forge/i })).not.toBeInTheDocument();

    // Open Forge Verification via Command Palette
    fireEvent.click(screen.getByRole("button", { name: "Commands" }));
    fireEvent.click(screen.getByRole("button", { name: /Observe · Forge Physics Verification Twin/ }));

    // Top navigation stays on Observe (NOT Operate), with Forge Verification contextual badge
    const primaryNav = screen.getByRole("navigation", { name: "Primary studio sections" });
    expect(within(primaryNav).getByRole("button", { name: "Observe" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(within(primaryNav).getByRole("button", { name: "Operate" })).not.toHaveAttribute(
      "aria-current",
    );
    expect(screen.getByLabelText("Active Observe tool context")).toHaveTextContent(
      "Forge Verification",
    );

    // Observe sub-bar keeps only Replay & Monitor tabs and allows 1-click return
    const observeTabs = screen.getByRole("navigation", { name: "Workspace tools" });
    expect(within(observeTabs).getAllByRole("button").map((b) => b.getAttribute("aria-label"))).toEqual([
      "Replay",
      "Monitor",
    ]);

    // ForgePhysicsPanel exposes strictly canonical Pulse & Forge options (no pybullet)
    fireEvent.click(screen.getByRole("tab", { name: "Physics" }));
    const engineSelect = screen.getByLabelText("Simulation physics engine") as HTMLSelectElement;
    const optionValues = Array.from(engineSelect.options).map((opt) => opt.value);
    expect(optionValues).toEqual(["kinematic", "mujoco"]);
    expect(engineSelect.value).toBe("kinematic");

    // Switching to Forge then back to Pulse inside Forge Physics syncs Workspace Settings cleanly
    fireEvent.change(engineSelect, { target: { value: "mujoco" } });
    expect(engineSelect.value).toBe("mujoco");
    fireEvent.change(engineSelect, { target: { value: "kinematic" } });
    expect(engineSelect.value).toBe("kinematic");

    // 1-click return to Replay from the Observe sub-bar
    fireEvent.click(within(observeTabs).getByRole("button", { name: "Replay" }));
    expect(screen.getByRole("img", { name: "3D Run Replay Stage" })).toBeInTheDocument();
    expect(screen.getByText("HIYELX Pulse")).toBeInTheDocument();

    // Configure confirms robot.yaml was NEVER silently dirtied
    fireEvent.click(screen.getByRole("button", { name: "Configure" }));
    expect(screen.getByRole("button", { name: "Saved" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Save robot.yaml" })).not.toBeInTheDocument();
  });
});
