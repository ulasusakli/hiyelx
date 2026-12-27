import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StudioApp } from "../../apps/desktop/src/app/StudioApp.tsx";
import { ProjectsHubView } from "../../features/projects/ProjectsHubView.tsx";
import { createDemoProjectLibrary } from "../../features/projects/projectLibrary.ts";
import { useStudioUiStore } from "../../features/shell/uiStore.ts";
import {
  createDemoWorkspacePlatformState,
  resolveStudioRuntimeEnv,
  type WorkspacePlatformState,
} from "@hiyelx/workspace-engine";
import { seedDemoWorkspaceInStorage } from "../helpers/seedDemoWorkspace.ts";

function resetUi() {
  window.localStorage.clear();
  useStudioUiStore.setState({
    activeView: "projects",
    activeProfile: "sim",
    selectedNodeId: null,
    commandPaletteOpen: false,
    stageTheme: "light",
  });
}

function enterDiscobolusMachine() {
  seedDemoWorkspaceInStorage();
  render(<StudioApp />);
  fireEvent.click(screen.getByRole("button", { name: "HIYELX Discobolus A6 · Cell #01" }));
}

describe("Phase 4 — Unsaved-Draft Coherence, Unified 3D Stage Toolbar & Live Fleet Cards", () => {
  afterEach(() => {
    cleanup();
    resetUi();
  });

  it("shows unsaved-draft preview coherence across Operate/Observe and falls back safely to last valid saved config on invalid YAML", () => {
    enterDiscobolusMachine();

    // 1. Make a valid YAML edit in Configure -> Code without saving
    fireEvent.click(screen.getByRole("tab", { name: "Code" }));
    const editor = screen.getByLabelText("robot.yaml editor") as HTMLTextAreaElement;
    const validDraftYaml = editor.value.replace("tick_rate_hz: 50", "tick_rate_hz: 60");
    fireEvent.change(editor, { target: { value: validDraftYaml } });
    expect(screen.getByRole("button", { name: "Save robot.yaml" })).toBeEnabled();

    // Switch to Operate -> clear unsaved draft banner appears with Save draft & Discard draft
    fireEvent.click(screen.getByRole("button", { name: "Operate" }));
    const draftBanner = screen.getByLabelText("Unsaved configuration preview banner");
    expect(draftBanner).toHaveTextContent("Unsaved robot.yaml draft");
    expect(screen.getByRole("img", { name: "3D Robot Kinematic Preview" })).toBeInTheDocument();

    // Clicking Discard draft reverts cleanly and removes the banner
    fireEvent.click(within(draftBanner).getByRole("button", { name: "Discard draft" }));
    expect(screen.queryByLabelText("Unsaved configuration preview banner")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Saved" })).toBeDisabled();

    // 2. Enter broken YAML syntax in Configure -> Code -> Operate MUST fall back to last valid saved 3D robot
    fireEvent.click(screen.getByRole("button", { name: "Configure" }));
    fireEvent.click(screen.getByRole("tab", { name: "Code" }));
    const brokenEditor = screen.getByLabelText("robot.yaml editor") as HTMLTextAreaElement;
    fireEvent.change(brokenEditor, {
      target: {
        value: 'schema_version: "99"\nrobot:\n  id: broken\n  name: Broken\ncomponents: []\n',
      },
    });

    fireEvent.click(screen.getByRole("button", { name: "Operate" }));
    const errorBanner = screen.getByLabelText("Unsaved configuration preview banner");
    expect(errorBanner).toHaveTextContent("Unsaved robot.yaml has validation errors");
    expect(errorBanner).toHaveTextContent("Previewing last valid saved configuration in 3D");
    // 3D stage stays alive on the saved robot instead of showing an unconfigured empty state!
    expect(screen.getByRole("img", { name: "3D Robot Kinematic Preview" })).toBeInTheDocument();
    expect(
      screen.queryByLabelText("Unconfigured machine motion empty state"),
    ).not.toBeInTheDocument();

    // Revert to saved restores clean state immediately
    fireEvent.click(within(errorBanner).getByRole("button", { name: "Revert to saved" }));
    expect(screen.queryByLabelText("Unsaved configuration preview banner")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Saved" })).toBeDisabled();
  });

  it("shares Light/Dark 3D stage theme and unified camera toolbar across Operate, Observe Replay, and Forge Verification", () => {
    enterDiscobolusMachine();

    // 1. Toggle Dark stage in Operate
    fireEvent.click(screen.getByRole("button", { name: "Operate" }));
    const operateToolbar = screen.getByRole("toolbar", {
      name: "Operate 3D viewport camera and theme controls",
    });
    expect(within(operateToolbar).getByRole("button", { name: "Iso" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    fireEvent.click(within(operateToolbar).getByRole("button", { name: "Top" }));
    expect(within(operateToolbar).getByRole("button", { name: "Top" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    fireEvent.click(within(operateToolbar).getByRole("button", { name: "Toggle 3D stage theme" }));
    expect(useStudioUiStore.getState().stageTheme).toBe("dark");

    // 2. Switch to Observe -> Replay: inherits dark stageTheme automatically
    fireEvent.click(screen.getByRole("button", { name: "Observe" }));
    const replayToolbar = screen.getByRole("toolbar", {
      name: "Replay 3D viewport camera and theme controls",
    });
    expect(within(replayToolbar).getByRole("button", { name: "Toggle 3D replay theme" })).toHaveAttribute(
      "title",
      "Switch to light stage",
    );
    fireEvent.click(within(replayToolbar).getByRole("button", { name: "Side" }));
    expect(within(replayToolbar).getByRole("button", { name: "Side" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    // 3. Switch to Forge Verification via Command Palette: also inherits dark stageTheme and toggles back to light
    fireEvent.click(screen.getByRole("button", { name: "Commands" }));
    fireEvent.click(screen.getByRole("button", { name: /Observe · Forge Physics Verification Twin/ }));
    const forgeStage = screen.getByLabelText("Live 3D Simulation and Verification Stage");
    expect(forgeStage.className).toContain("bg-[#0b0f17]");
    const forgeToolbar = screen.getByRole("toolbar", {
      name: "Forge 3D viewport camera and theme controls",
    });
    fireEvent.click(within(forgeToolbar).getByRole("button", { name: "Front" }));
    expect(within(forgeToolbar).getByRole("button", { name: "Front" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    fireEvent.click(
      within(forgeToolbar).getByRole("button", { name: "Toggle 3D forge stage theme" }),
    );
    expect(useStudioUiStore.getState().stageTheme).toBe("light");
    expect(forgeStage.className).toContain("bg-[#f4f6f9]");
  });

  it("renders live ONLINE latency, authoritative Workspace engine, run count, fault count, and DRAFT badges on Fleet cards", () => {
    const projects = createDemoProjectLibrary();
    const runtimeEnv = resolveStudioRuntimeEnv();
    const state: WorkspacePlatformState = createDemoWorkspacePlatformState(runtimeEnv);
    const activeWorkspace = {
      ...state.workspaces[0]!,
      defaultPhysicsEngine: "mujoco" as const,
    };
    const allMachines = Object.values(state.machines);
    const primaryMachine = allMachines[0]!;
    const secondaryMachine = allMachines[1]!;
    const onOpenProject = vi.fn();

    render(
      <ProjectsHubView
        projects={projects}
        activeProjectId={primaryMachine.projectId}
        activeMachineId={primaryMachine.id}
        deployMode={runtimeEnv.mode}
        connectedOrigin="http://127.0.0.1:8765"
        hostHealth={{
          status: "online",
          latencyMs: 14,
          lastCheckedAt: "2026-12-26T10:00:00.000Z",
          hostVersion: "0.9.0",
          appVersion: "1.4.4",
        }}
        liveSessions={[primaryMachine.id]}
        machineRunCountsById={{ [primaryMachine.id]: 3 }}
        machineFaultCountsById={{ [primaryMachine.id]: 2 }}
        dirtyMachineId={primaryMachine.id}
        workspaces={[activeWorkspace]}
        activeWorkspace={activeWorkspace}
        locations={state.locations}
        machines={state.machines}
        onSelectWorkspace={vi.fn()}
        onOpenWorkspaceSettings={vi.fn()}
        onOpenNewMachineModal={vi.fn()}
        onMoveMachineLocation={vi.fn()}
        onRenameMachine={vi.fn()}
        onDeleteMachine={vi.fn()}
        onOpenProject={onOpenProject}
        onCreateFromStarter={vi.fn()}
        onDuplicateProject={vi.fn()}
        onImportYaml={vi.fn()}
        onExportYaml={vi.fn()}
        onOpenReplay={vi.fn()}
        onOpenDeployments={vi.fn()}
      />,
    );

    const primaryCard = screen.getByRole("button", { name: primaryMachine.name });
    expect(primaryCard).toHaveTextContent("ONLINE · 14 ms");
    expect(primaryCard).toHaveTextContent("HIYELX Forge");
    expect(primaryCard).toHaveTextContent("DRAFT");

    const secondaryCard = screen.getByRole("button", { name: secondaryMachine.name });
    expect(secondaryCard).toHaveTextContent("OFFLINE");
    expect(secondaryCard).toHaveTextContent("HIYELX Forge");
    expect(secondaryCard).not.toHaveTextContent("DRAFT");

    fireEvent.click(
      within(primaryCard).getByRole("button", {
        name: `Open ${primaryMachine.name} recorded runs (3)`,
      }),
    );
    expect(onOpenProject).toHaveBeenCalledWith(primaryMachine.projectId, "replay");

    fireEvent.click(
      within(primaryCard).getByRole("button", {
        name: `Open ${primaryMachine.name} faults (2)`,
      }),
    );
    expect(onOpenProject).toHaveBeenCalledWith(primaryMachine.projectId, "monitor");
  });

  it("shows recorded runs and DRAFT pill on the Fleet card in full StudioApp flow and jumps straight to Replay while keeping the draft", () => {
    enterDiscobolusMachine();

    // Load Smart Routine and explicitly record one run into Observe -> Replay
    fireEvent.click(screen.getByRole("button", { name: "Operate" }));
    fireEvent.click(screen.getByRole("tab", { name: "Control" }));
    fireEvent.click(screen.getByRole("button", { name: "Smart routines" }));
    fireEvent.click(
      within(screen.getByLabelText("Archetype smart routines")).getByRole("button", {
        name: /Smart Pick & Place/i,
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: /Run & Record Sequence/ }));

    // Edit robot.yaml without saving so Discobolus has an active draft
    fireEvent.click(screen.getByRole("button", { name: "Configure" }));
    fireEvent.click(screen.getByRole("tab", { name: "Code" }));
    const editor = screen.getByLabelText("robot.yaml editor") as HTMLTextAreaElement;
    fireEvent.change(editor, {
      target: { value: editor.value.replace("tick_rate_hz: 50", "tick_rate_hz: 55") },
    });

    // Return to Fleet -> verify 1 run + DRAFT on Discobolus only
    fireEvent.click(screen.getByRole("button", { name: "Fleet" }));
    const discobolusCard = screen.getByRole("button", { name: "HIYELX Discobolus A6 · Cell #01" });
    const kourosCard = screen.getByRole("button", { name: /^HIYELX Kouros S5/ });
    expect(discobolusCard).toHaveTextContent("DRAFT");
    expect(discobolusCard).toHaveTextContent("1 run");
    expect(kourosCard).not.toHaveTextContent("DRAFT");
    expect(kourosCard).not.toHaveTextContent("1 run");

    // Click the "1 run" pill -> lands directly in Observe -> Replay with unsaved draft preserved
    fireEvent.click(
      within(discobolusCard).getByRole("button", {
        name: "Open HIYELX Discobolus A6 · Cell #01 recorded runs (1)",
      }),
    );
    expect(screen.getByRole("img", { name: "3D Run Replay Stage" })).toBeInTheDocument();
    expect(screen.getByLabelText("Unsaved configuration preview banner")).toHaveTextContent(
      "Unsaved robot.yaml draft",
    );
  });
});
