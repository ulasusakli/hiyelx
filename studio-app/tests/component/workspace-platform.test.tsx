import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  createDefaultWorkspacePlatformState,
  HIYELX_COMPONENT_PROFILES,
  resolveStudioRuntimeEnv,
  saveWorkspacePlatformState,
} from "@hiyelx/workspace-engine";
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

describe("HIYELX Studio v2.0 Platform: Auth, Workspace Settings, Flat Locations (Teams), Bespoke Machines & 3-Mode Machine Configuration Studio", () => {
  it("cleanly separates Account Settings (Profile · Authentication · Preferences) from Workspace Settings and supports Sign Out to auth.hiyelx.com", () => {
    render(<StudioApp />);

    // Local mode opens with a neutral user-editable account
    expect(screen.getByText("Local Engineer")).toBeInTheDocument();

    // Header Avatar opens crisp Account and Workspace Menu
    fireEvent.click(screen.getByRole("button", { name: "Open User Profile" }));
    const accountMenu = screen.getByRole("menu", { name: "Account and Workspace Menu" });
    expect(within(accountMenu).getByRole("menuitem", { name: "Account Settings" })).toBeInTheDocument();
    expect(within(accountMenu).getByRole("menuitem", { name: "Workspace Settings" })).toBeInTheDocument();
    expect(within(accountMenu).getByRole("menuitem", { name: "Sign Out" })).toBeInTheDocument();

    // Open full-page Account Settings (cleanly separated from Workspace Settings)
    fireEvent.click(within(accountMenu).getByRole("menuitem", { name: "Account Settings" }));
    const accountView = screen.getByLabelText("HIYELX Account Settings");
    expect(accountView).toBeInTheDocument();

    const tabs = within(accountView).getByRole("tablist", { name: "Account settings sections" });
    expect(within(tabs).getByRole("tab", { name: /Profile/ })).toHaveAttribute("aria-selected", "true");
    expect(within(tabs).getByRole("tab", { name: /Authentication/ })).toBeInTheDocument();
    expect(within(tabs).getByRole("tab", { name: /Preferences/ })).toBeInTheDocument();

    // Customize personal identity
    fireEvent.change(within(accountView).getByLabelText("Full Name"), { target: { value: "Deniz Kaya" } });
    fireEvent.change(within(accountView).getByLabelText("Email"), { target: { value: "deniz@lab.local" } });
    fireEvent.click(within(accountView).getByRole("button", { name: "Save Profile" }));
    expect(within(accountView).getByRole("status")).toHaveTextContent("Profile saved");
    expect(screen.getAllByText("Deniz Kaya").length).toBeGreaterThanOrEqual(1);

    // Preferences tab -> Personal motion profile (Simulation Engine standardized at Workspace Settings only)
    fireEvent.click(within(tabs).getByRole("tab", { name: /Preferences/ }));
    expect(
      within(accountView).queryByRole("radiogroup", { name: "Default simulation engine" }),
    ).not.toBeInTheDocument();
    expect(accountView).toHaveTextContent("Workspace Settings → General");

    const motionSelect = within(accountView).getByLabelText("Default motion profile") as HTMLSelectElement;
    fireEvent.change(motionSelect, { target: { value: "s_curve" } });
    expect(motionSelect.value).toBe("s_curve");
    expect(within(accountView).getByRole("status")).toHaveTextContent("Saved");

    // Authentication tab shows auth.hiyelx.com boundary and Sign Out transitions to Auth Gate
    fireEvent.click(within(tabs).getByRole("tab", { name: /Authentication/ }));
    expect(accountView).toHaveTextContent("auth.hiyelx.com");
    fireEvent.click(within(accountView).getByRole("button", { name: "Sign Out" }));
    expect(screen.getByLabelText("HIYELX Authentication Gate")).toBeInTheDocument();
  });

  it("supports Google Sign-In and Email Account Registration when cloud session is unauthenticated", () => {
    const base = createDefaultWorkspacePlatformState(resolveStudioRuntimeEnv());
    saveWorkspacePlatformState({
      ...base,
      session: { ...base.session, authenticated: false, profile: null },
    });

    render(<StudioApp />);
    expect(screen.getByLabelText("HIYELX Authentication Gate")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Continue with Google/ })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: "Create Account" }));
    fireEvent.change(screen.getByLabelText("Username"), { target: { value: "selin_robotics" } });
    fireEvent.change(screen.getByLabelText("Full Name"), { target: { value: "Selin Yılmaz" } });
    fireEvent.change(screen.getByLabelText("Email"), {
      target: { value: "selin@hiyelx.com" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "robotics-2026!" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Create Account with Email/ }));

    expect(screen.getByLabelText("HIYELX Studio Projects Hub")).toBeInTheDocument();
    expect(screen.getByText("Selin Yılmaz")).toBeInTheDocument();
  });

  it("operates 4-tab Workspace Settings (General, Teams, Members & Access, Workspaces) without fake Billing or cloud Data Region", () => {
    render(<StudioApp />);

    // Decluttered UI: no top navbar Settings, no sidebar +New workspace, no Fragments Library, no pulsing runtime card
    expect(screen.queryByRole("button", { name: "Open Workspace Settings" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Fragments Library/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Open Machine" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Simulate" })).not.toBeInTheDocument();
    expect(screen.queryByText("Local-First Runtime Active")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Workspace Settings/ }));
    const settings = screen.getByLabelText("HIYELX Workspace Settings");
    expect(settings).toBeInTheDocument();

    // 4 real working tabs (General, Teams, Members & Access, Workspaces); no fake Payments & Billing
    const tablist = within(settings).getByRole("tablist", { name: "Workspace settings sections" });
    expect(within(tablist).getByRole("tab", { name: /General/ })).toBeInTheDocument();
    expect(within(tablist).getByRole("tab", { name: /Teams/ })).toBeInTheDocument();
    expect(within(tablist).getByRole("tab", { name: /Members & Access/ })).toBeInTheDocument();
    expect(within(tablist).getByRole("tab", { name: /Workspaces/ })).toBeInTheDocument();
    expect(within(tablist).queryByRole("tab", { name: /Payments & Billing/ })).not.toBeInTheDocument();

    // Honest Local-First Pre-Seed Edition info card & no inactive cloud Data Region selector
    expect(within(settings).getByLabelText("Local-First Pre-Seed Edition")).toBeInTheDocument();
    expect(within(settings).queryByLabelText("General data region")).not.toBeInTheDocument();

    // HIYELX Pulse / Forge engine branding (Single Source of Truth inside Workspace Settings)
    const engineGroup = within(settings).getByRole("radiogroup", {
      name: "Workspace default simulation engine",
    });
    expect(engineGroup).toHaveTextContent("HIYELX Pulse");
    expect(engineGroup).toHaveTextContent("HIYELX Forge");
    expect(engineGroup).not.toHaveTextContent("PyBullet");

    fireEvent.change(screen.getByLabelText("Workspace Name"), {
      target: { value: "HIYELX Bursa HQ" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save General Settings" }));
    expect(screen.getByRole("status")).toHaveTextContent("Workspace settings saved");
    expect(screen.getAllByText("HIYELX Bursa HQ").length).toBeGreaterThanOrEqual(1);

    fireEvent.click(within(tablist).getByRole("tab", { name: /Workspaces/ }));
    fireEvent.click(screen.getByRole("button", { name: "Create Workspace" }));
    const createDialog = screen.getByRole("dialog", { name: "Create Workspace" });
    expect(createDialog).toBeInTheDocument();
    expect(within(createDialog).queryByLabelText("Workspace data region")).not.toBeInTheDocument();
    expect(within(createDialog).queryByLabelText("Workspace plan tier")).not.toBeInTheDocument();

    fireEvent.change(within(createDialog).getByLabelText("Workspace Name"), {
      target: { value: "Istanbul R&D Cell" },
    });
    fireEvent.click(within(createDialog).getByRole("button", { name: "Create Workspace" }));
    expect(screen.getByText("Workspaces (2)")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 3, name: "Istanbul R&D Cell" }),
    ).toBeInTheDocument();
  });

  it("manages flat Teams / Locations inside Workspace Settings, shows active/total counts in sidebar, and opens clickable machine cards", () => {
    render(<StudioApp />);

    // Sidebar Locations are clean read-only navigation (no inline Add/Edit/Delete buttons in sidebar)
    expect(screen.queryByRole("button", { name: "Add Location" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Edit location/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Delete location/ })).not.toBeInTheDocument();

    // Sidebar shows honest active/total counts per Location (0 active when StudioHost is offline)
    expect(
      screen.getByRole("button", {
        name: "Assembly Robotics Team — 0 active of 1 machines",
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", {
        name: "R&D Lab Team — 0 active of 3 machines",
      }),
    ).toBeInTheDocument();

    // 1. Manage Teams inside Workspace Settings
    fireEvent.click(screen.getByRole("button", { name: /Workspace Settings/ }));
    fireEvent.click(screen.getByRole("tab", { name: /Teams/ }));
    expect(screen.queryByLabelText("Parent location")).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Location name"), {
      target: { value: "Welding Team B" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    expect(screen.getAllByText("Welding Team B").length).toBeGreaterThanOrEqual(1);

    // 2. Edit (Rename) the newly created Location (Team)
    fireEvent.click(screen.getByRole("button", { name: "Edit location Welding Team B" }));
    fireEvent.change(screen.getByLabelText("Edit name for Welding Team B"), {
      target: { value: "Precision Welding Team" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save location changes" }));
    expect(screen.getAllByText("Precision Welding Team").length).toBeGreaterThanOrEqual(1);

    // 3. Delete the Location (Team)
    fireEvent.click(screen.getByRole("button", { name: "Delete location Precision Welding Team" }));
    expect(screen.queryByText("Precision Welding Team")).not.toBeInTheDocument();

    // Return to Fleet Console -> filter by Assembly Robotics Team
    fireEvent.click(screen.getByRole("button", { name: "Fleet" }));
    fireEvent.click(
      screen.getByRole("button", {
        name: "Assembly Robotics Team — 0 active of 1 machines",
      }),
    );
    expect(screen.getByText("HIYELX Discobolus A6 · Cell #01")).toBeInTheDocument();
    expect(screen.queryByText("HIYELX Lagari R2 · AMR #01")).not.toBeInTheDocument();

    // 5. Open single-flow New Machine modal (Team + Machine Name + Robot Platform + 2-mode Compute Host)
    fireEvent.click(screen.getByRole("button", { name: "New Machine" }));
    expect(screen.getByRole("dialog", { name: "Create New Machine" })).toBeInTheDocument();
    expect(screen.getByLabelText("Team")).toBeInTheDocument();
    expect(screen.getByLabelText("Machine Name")).toBeInTheDocument();
    expect(screen.getByRole("radiogroup", { name: "Robot platform selection" })).toBeInTheDocument();
    expect(screen.getByRole("radiogroup", { name: "Compute host target" })).toBeInTheDocument();
    expect(screen.queryByLabelText(/Rollout tag/i)).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Machine Name"), {
      target: { value: "Vision Packaging Cell #05" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Create Machine/ }));

    // Opens directly into Machine Configuration Studio -> Builder (Components & Frames default!)
    expect(screen.getByLabelText("Machine Configuration Studio")).toBeInTheDocument();
    expect(screen.getByLabelText("Robot Builder Component Tree")).toBeInTheDocument();

    // Clean 3-tab primary switcher (Topology · Builder · Code); Connect lives in top-level Connect tab
    const modeSwitcher = screen.getByRole("tablist", { name: "Machine configuration mode switcher" });
    const tabs = within(modeSwitcher).getAllByRole("tab");
    expect(tabs.map((t) => t.textContent?.trim())).toEqual(["Topology", "Builder", "Code"]);
    expect(within(modeSwitcher).getByRole("tab", { name: "Builder" })).toHaveAttribute("aria-selected", "true");
    expect(screen.queryByRole("button", { name: /Parts & Topology/ })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Configuration mode rail")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Machine Multi-Part Tree Bar")).not.toBeInTheDocument();

    // Topology tab opens Hardware & Local Host Topology without duplicate PythonConnectPanel or dead Cloud relay
    fireEvent.click(within(modeSwitcher).getByRole("tab", { name: "Topology" }));
    expect(screen.getByLabelText("Machine Connection Flowchart")).toBeInTheDocument();
    expect(screen.getByLabelText("Connection Topology Canvas")).toBeInTheDocument();
    expect(screen.queryByLabelText("Connect Python to Your Machine")).not.toBeInTheDocument();
    expect(screen.queryByText("HIYELX Cloud")).not.toBeInTheDocument();
    expect(screen.getByText("Direct Local Link")).toBeInTheDocument();
  });

  it("operates the Hardware & Local Host Topology console synced with Compute Host, Live Status, Read-Only Workspace Engine, and Sub/Remote Parts", () => {
    render(<StudioApp />);

    fireEvent.click(screen.getByRole("button", { name: "HIYELX Discobolus A6 · Cell #01" }));
    fireEvent.click(screen.getByRole("tab", { name: "Topology" }));
    expect(screen.getByLabelText("Connection Topology Canvas")).toBeInTheDocument();
    expect(screen.getByLabelText("Connection preflight status")).toHaveTextContent(
      /robot\.yaml Valid/,
    );
    expect(screen.getByLabelText("Connection preflight status")).toHaveTextContent(
      /Local-First · safe_stop\(\) Ready/,
    );

    // Simulation Engine is read-only & inherited from Workspace Settings (single source of truth)
    expect(screen.queryByRole("radiogroup", { name: "HIYELX Simulation Engine" })).not.toBeInTheDocument();
    expect(screen.getByLabelText("Inherited Workspace Simulation Engine")).toHaveTextContent("HIYELX Pulse");

    // Honest Local-First Compute Host badge (zero disabled Edge Hardware teaser button)
    const computeCard = screen.getByLabelText("Compute Host");
    expect(computeCard).toHaveTextContent("Local Runtime");
    expect(computeCard).toHaveTextContent("127.0.0.1");
    expect(screen.queryByRole("button", { name: /Edge Hardware/ })).not.toBeInTheDocument();
    expect(screen.getByLabelText("Local Host Address")).toHaveValue("127.0.0.1");
    expect(screen.getByText("Local StudioHost CLI")).toBeInTheDocument();

    // No fake manual Online/Simulated/Offline status toggles; strictly honest OFFLINE when unattached
    expect(screen.queryByRole("group", { name: "Host online status" })).not.toBeInTheDocument();
    expect(screen.getByLabelText("Host health monitor")).toHaveTextContent("OFFLINE");
    expect(screen.getByLabelText("Topology host live status")).toHaveTextContent("Offline · Not connected");
    expect(screen.getByRole("button", { name: "Toggle machine connection status" })).toHaveTextContent("OFFLINE");

    // Inspect HIYELX Studio node -> external host form collapsed by default, opens on click
    fireEvent.click(screen.getByRole("button", { name: "Inspect HIYELX Studio node" }));
    expect(screen.getByText("StudioHost Offline")).toBeInTheDocument();
    expect(screen.queryByLabelText("StudioHost Launch URL")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Attach External Local Host" }));
    expect(screen.getByLabelText("StudioHost Launch URL")).toBeInTheDocument();

    // Dead HIYELX Cloud node is removed from Local-First Topology
    expect(screen.queryByRole("button", { name: "Inspect HIYELX Cloud node" })).not.toBeInTheDocument();

    // Attach a new Sub-Part in Simulation: ONLY Part Name required (no manual hostname or tick rate!)
    fireEvent.click(screen.getByRole("button", { name: "Add Sub / Remote Part" }));
    expect(screen.getByLabelText("Connection Topology Canvas")).toBeInTheDocument();
    expect(screen.queryByLabelText("Hostname / Local IP")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Tick Rate (Hz)")).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Part Name"), {
      target: { value: "Gripper Tactile MCU" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Attach Sub-Part" }));

    // Newly attached Sub-Part renders on the Connection canvas with auto sim:// address and detaches cleanly
    expect(
      screen.getByRole("button", { name: "Inspect Sub-Part Gripper Tactile MCU" }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Detach Sub-Part" }));
    expect(
      screen.queryByRole("button", { name: "Inspect Sub-Part Gripper Tactile MCU" }),
    ).not.toBeInTheDocument();

    // Attach a Remote Part by picking an existing Workspace machine from dropdown
    fireEvent.click(screen.getByRole("button", { name: "Add Sub / Remote Part" }));
    fireEvent.click(screen.getByRole("button", { name: "Remote Part" }));
    const targetMachineSelect = screen.getByLabelText("Target Machine") as HTMLSelectElement;
    expect(targetMachineSelect.textContent).toContain("HIYELX Lagari R2 · AMR #01");
    fireEvent.click(screen.getByRole("button", { name: "Link Remote Part" }));
    expect(screen.getByRole("button", { name: "Detach Remote Part" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Detach Remote Part" }));
  });

  it("operates Robot Builder tree, direct port-to-port linking, Undo/Redo, Hide Links, spacious JSON + Publisher README drawer, Code file tree, and live Motion sync on Save", () => {
    render(<StudioApp />);

    // Open Discobolus A6 -> lands directly in Builder (Components & Frames)
    fireEvent.click(screen.getByRole("button", { name: "HIYELX Discobolus A6 · Cell #01" }));
    expect(screen.getByLabelText("Robot Builder Component Tree")).toBeInTheDocument();
    expect(screen.getByRole("tree", { name: "Machine organization tree" })).toBeInTheDocument();
    expect(screen.getByLabelText("Component Architecture Flowchart")).toBeInTheDocument();

    // Confirm old cluttered top-right source/target Connect dropdown is gone
    expect(screen.queryByLabelText("Connection source component")).not.toBeInTheDocument();

    // 1. Create a new Builder Folder
    fireEvent.click(screen.getByRole("button", { name: "Create Folder" }));
    fireEvent.change(screen.getByLabelText("New folder name"), {
      target: { value: "Industrial Arms" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(screen.getByText("Industrial Arms")).toBeInTheDocument();

    // 2. Open unified HIYELX Registry Modal -> Custom Robot -> robot.yaml -> append aux_wrist_servo (sim.servo)
    fireEvent.click(screen.getByRole("button", { name: /^Add Registry$/i }));
    const regModal = screen.getByRole("dialog", { name: "HIYELX Registry Modal" });
    expect(regModal).toBeInTheDocument();
    expect(within(regModal).queryByRole("tab", { name: /HAL Components/i })).not.toBeInTheDocument();
    fireEvent.click(within(regModal).getByRole("tab", { name: /Custom Robot/i }));
    fireEvent.click(
      within(
        within(regModal).getByRole("tablist", { name: "Custom robot authoring format" }),
      ).getByRole("tab", { name: /robot\.yaml/i }),
    );
    const regYamlEditor = within(regModal).getByLabelText(
      "Registry robot YAML editor",
    ) as HTMLTextAreaElement;
    fireEvent.change(regYamlEditor, {
      target: {
        value: `${regYamlEditor.value.trimEnd()}\n  - id: aux_wrist_servo\n    category: actuator\n    model: sim.servo\n    settings:\n      min_angle_deg: -150\n      max_angle_deg: 150\n      max_speed_deg_per_s: 220\n      max_torque_nm: 3.5\n`,
      },
    });
    fireEvent.click(within(regModal).getByRole("button", { name: "Apply robot.yaml" }));
    expect(screen.queryByRole("dialog", { name: "HIYELX Registry Modal" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Select flowchart component aux_wrist_servo" }));

    // Flowchart node stays clean (no delete icon on the flowchart card itself)
    expect(
      screen.queryByRole("button", { name: "Delete component aux_wrist_servo from flowchart" }),
    ).not.toBeInTheDocument();

    // 3. Spacious Component Drawer: check Publisher Documentation & Examples tab -> 1-click Load Example
    fireEvent.click(screen.getByRole("tab", { name: /Documentation & Examples/ }));
    const docsPanel = screen.getByLabelText("Component publisher documentation");
    expect(docsPanel).toHaveTextContent("hiyelx");
    expect(docsPanel).toHaveTextContent("HIYELX Discobolus A6 Shoulder");
    const loadExampleBtns = screen.getAllByRole("button", { name: "Load Example" });
    fireEvent.click(loadExampleBtns[0]!);

    // Loaded into JSON editor -> apply JSON config
    const jsonEditor = screen.getByLabelText("Component JSON config editor") as HTMLTextAreaElement;
    expect(jsonEditor.value).toContain('"max_torque_nm": 45');
    fireEvent.click(screen.getByRole("button", { name: "Apply JSON Config" }));
    expect(screen.getByRole("status")).toHaveTextContent(
      'Updated JSON configuration for "aux_wrist_servo"',
    );

    // 4. Direct Flowchart Port-to-Port Linking + Hide/Show Active Links + Undo/Redo
    fireEvent.click(screen.getByRole("button", { name: "Start link from joint_1" }));
    expect(screen.getByLabelText("Interactive flowchart linking bar")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Connect input port of aux_wrist_servo" }));
    expect(screen.getByLabelText("Active flowchart links")).toHaveTextContent(
      "joint_1 → aux_wrist_servo",
    );

    // Hide & Show Active Links on Flowchart
    fireEvent.click(screen.getByRole("button", { name: "Toggle active links visibility" }));
    expect(screen.queryByLabelText("Active flowchart links")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Toggle active links visibility" }));
    expect(screen.getByLabelText("Active flowchart links")).toBeInTheDocument();

    // Undo & Redo flowchart link action
    fireEvent.click(screen.getByRole("button", { name: "Undo flowchart action" }));
    expect(screen.getByLabelText("Active flowchart links")).not.toHaveTextContent(
      "joint_1 → aux_wrist_servo",
    );
    fireEvent.click(screen.getByRole("button", { name: "Redo flowchart action" }));
    expect(screen.getByLabelText("Active flowchart links")).toHaveTextContent(
      "joint_1 → aux_wrist_servo",
    );

    // 5. Decluttered Builder sidebar: Automation collapsed by default, NO duplicate Advanced/Sub-Parts/Remote Parts/Motion →
    expect(screen.queryByRole("button", { name: /Sub-Parts/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Remote Parts/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Maintenance Window/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Motion →/ })).not.toBeInTheDocument();
    const automationToggle = screen.getByRole("button", { name: /^Automation/ });
    expect(automationToggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("button", { name: /Triggers/ })).not.toBeInTheDocument();

    // Expand Automation -> add Trigger & Job
    fireEvent.click(automationToggle);
    expect(automationToggle).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(screen.getByRole("button", { name: /Triggers/ }));
    fireEvent.change(screen.getByLabelText("Trigger name"), {
      target: { value: "Thermal Guard Stop" },
    });
    fireEvent.click(screen.getByRole("button", { name: "+ Add Trigger" }));
    expect(screen.getByText("Thermal Guard Stop")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Jobs/ }));
    fireEvent.change(screen.getByLabelText("Job name"), {
      target: { value: "Hourly Encoder Check" },
    });
    fireEvent.click(screen.getByRole("button", { name: "+ Schedule Job" }));
    expect(screen.getByText("Hourly Encoder Check")).toBeInTheDocument();

    // Attach Sub-Part & Remote Part cleanly inside Topology tab (1st tab in Configure)
    fireEvent.click(screen.getByRole("tab", { name: "Topology" }));
    fireEvent.click(screen.getByRole("button", { name: "Add Sub / Remote Part" }));
    fireEvent.change(screen.getByLabelText("Part Name"), {
      target: { value: "Force MCU Node" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Attach Sub-Part" }));
    expect(screen.getByRole("button", { name: "Inspect Sub-Part Force MCU Node" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Add Sub / Remote Part" }));
    fireEvent.click(screen.getByRole("button", { name: "Remote Part" }));
    fireEvent.change(screen.getByLabelText("Target Machine"), {
      target: { value: "__custom__" },
    });
    fireEvent.change(screen.getByLabelText("Part Name"), {
      target: { value: "Cell Conveyor PLC" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Link Remote Part" }));
    expect(screen.getByRole("button", { name: "Inspect Remote Part Cell Conveyor PLC" })).toBeInTheDocument();

    // 6. Save robot.yaml -> open Motion via top navbar -> verify Active Machine synced live with 7-DOF!
    fireEvent.click(screen.getByRole("button", { name: "Save robot.yaml" }));
    expect(screen.getByRole("button", { name: "Saved" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Operate" }));
    expect(screen.getByLabelText("Kinematics and Motion Laboratory")).toBeInTheDocument();
    expect(screen.getByLabelText("Active robot machine")).toHaveTextContent(/7-DOF/);

    // 7. Return to Configure -> Code Mode Repository Tree (hiyelx.yaml, hiyelx.json, robot.yaml, graph.yaml, machine_sdk.py)
    fireEvent.click(screen.getByRole("button", { name: "Configure" }));
    fireEvent.click(screen.getByRole("tab", { name: "Code" }));
    expect(screen.getByRole("tree", { name: "Machine file organization tree" })).toBeInTheDocument();

    const robotEditor = screen.getByLabelText("robot.yaml editor") as HTMLTextAreaElement;
    expect(robotEditor.value).toContain("aux_wrist_servo");
    expect(robotEditor.value).toContain("max_torque_nm: 42");

    fireEvent.click(screen.getByRole("button", { name: /hiyelx\.yaml/ }));
    const codePreview = screen.getByLabelText("Machine configuration code preview");
    expect(codePreview).toHaveTextContent('schema_version: "3"');
    expect(codePreview).toHaveTextContent("force-mcu-node");
    expect(codePreview).toHaveTextContent("cell-conveyor-plc");

    fireEvent.click(screen.getByRole("button", { name: /hiyelx\.json/ }));
    expect(codePreview).toHaveTextContent('"schema_version": "3"');
    expect(codePreview).toHaveTextContent('"triggers"');
    expect(codePreview).toHaveTextContent('"jobs"');

    fireEvent.click(screen.getByRole("button", { name: /graph\.yaml/ }));
    expect(codePreview).toHaveTextContent("nodes:");

    fireEvent.click(screen.getByRole("button", { name: /machine_sdk\.py/ }));
    expect(codePreview).toHaveTextContent("HiyelxMotionService");

    // 8. Delete component cleanly from inside its opened Component Detail Drawer
    fireEvent.click(screen.getByRole("tab", { name: "Builder" }));
    fireEvent.click(screen.getByRole("button", { name: "Select flowchart component aux_wrist_servo" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete component aux_wrist_servo" }));
    expect(
      screen.queryByRole("button", { name: "Select flowchart component aux_wrist_servo" }),
    ).not.toBeInTheDocument();
  });

  it("runs clean First-Run Onboarding (Workspace -> Location/Team -> Bespoke Machine) when onboardingRequired is active", () => {
    const base = createDefaultWorkspacePlatformState(resolveStudioRuntimeEnv());
    saveWorkspacePlatformState({
      ...base,
      onboardingRequired: true,
    });

    render(<StudioApp />);

    expect(screen.getByLabelText("HIYELX First-Run Workspace Onboarding")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Workspace Name"), {
      target: { value: "Kocaeli Robotics" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Continue/ }));

    fireEvent.change(screen.getByLabelText("Location (Team) Name"), {
      target: { value: "Welding Automation Team" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Continue/ }));

    expect(screen.getByText("Kocaeli Robotics")).toBeInTheDocument();
    expect(screen.getByText("Welding Automation Team")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Machine Name"), {
      target: { value: "Bespoke Welder 01" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Create Machine & Configure/ }));

    expect(screen.getByLabelText("Machine Configuration Studio")).toBeInTheDocument();
    expect(screen.getByLabelText("Robot Builder Component Tree")).toBeInTheDocument();
    expect(screen.getAllByText("Bespoke Welder 01").length).toBeGreaterThanOrEqual(1);
  });

  it("enforces fail-closed Pre-Flight + 3D Sim gate on Deployments & Zero-Touch defaults via Command Palette", () => {
    render(<StudioApp />);

    expect(screen.queryByRole("button", { name: /^Deployments$/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Commands" }));
    fireEvent.click(screen.getByRole("button", { name: /Open Deployments/ }));
    expect(
      screen.getByLabelText("HIYELX Canary Deployments and Zero-Touch Provisioning"),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Promote Revision" }));
    expect(screen.getByRole("status")).toHaveTextContent(/Fail-closed gate blocked promotion/);

    fireEvent.click(screen.getByRole("button", { name: "Run Sim Gate" }));
    fireEvent.click(screen.getByRole("button", { name: "Promote Revision" }));
    expect(screen.getByRole("status")).toHaveTextContent(/Promoted rev-3 to "stable"/);

    const defaultsPreview = screen.getByLabelText("hiyelx-defaults.json preview");
    expect(defaultsPreview).toHaveTextContent('"workspace": "hiyelx-robotics"');
    expect(defaultsPreview).toHaveTextContent('"offline_local_first": true');
  });

  it("installs @hiyelx Verified Community Robot Template with Favorites, configures Working Environment (3 modes), and plans Sample Motion Routes under HIYELX Robotics branding", () => {
    render(<StudioApp />);

    // Open Apex 6-DOF Assembly Cell #04 -> Robot Builder
    fireEvent.click(screen.getByRole("button", { name: "HIYELX Discobolus A6 · Cell #01" }));
    fireEvent.click(screen.getByRole("tab", { name: "Builder" }));

    // 1. Open Unified HIYELX Registry -> opens Robot Designs tab by default with animated preview & top-right Apply CTA
    fireEvent.click(screen.getByRole("button", { name: /^Add Registry$/i }));
    const designsDialog = screen.getByRole("dialog", { name: "HIYELX Registry Modal" });
    expect(designsDialog).toBeInTheDocument();
    expect(within(designsDialog).getByRole("tab", { name: /Robot Designs/ })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    const regPreview = within(designsDialog).getByLabelText(
      /HIYELX Discobolus A6 3D studio preview/i,
    );
    expect(regPreview).toBeInTheDocument();
    expect(regPreview.querySelector('[data-stage-theme="light-studio"]')).toBeInTheDocument();
    expect(screen.getAllByText(/community\/hiyelx\/discobolus-a6@1\.0\.0/).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole("heading", { level: 3, name: "HIYELX Discobolus A6" })).toBeInTheDocument();

    // Toggle favorite on HIYELX Hera M6 mobile manipulator and verify Favorites filter works
    fireEvent.click(
      screen.getByRole("button", { name: "Toggle favorite template tpl-hiyelx-hera-m6" }),
    );
    fireEvent.click(screen.getByRole("button", { name: /Favorites \(/ }));
    expect(screen.getAllByText(/HIYELX Hera M6/).length).toBeGreaterThanOrEqual(1);

    // Apply verified @hiyelx Discobolus A6 template from Community to machine
    fireEvent.click(screen.getByRole("button", { name: /Community \(/ }));
    fireEvent.click(screen.getByRole("button", { name: "Apply Robot Design" }));
    expect(screen.getByRole("status")).toHaveTextContent(/Discobolus A6|tpl-hiyelx-discobolus-a6/);
    expect(screen.getByRole("button", { name: "Select flowchart component joint_1" })).toBeInTheDocument();

    // 2. Open Working Environment in Builder -> strictly 2 modes (Templates + Code · YAML v2), NO manual object buttons
    fireEvent.click(screen.getByRole("button", { name: /Working Environment/ }));
    const envStudio = screen.getByLabelText("Working Environment Studio");
    expect(envStudio).toBeInTheDocument();
    const envTabs = within(
      within(envStudio).getByRole("tablist", { name: "Working environment authoring modes" }),
    ).getAllByRole("tab");
    expect(envTabs).toHaveLength(2);
    expect(within(envStudio).queryByRole("button", { name: "Add place zone" })).not.toBeInTheDocument();
    expect(within(envStudio).queryByRole("button", { name: "Add box product" })).not.toBeInTheDocument();
    expect(envStudio).toHaveTextContent("Environment as Code · Live Operate Sync");
    expect(
      within(envStudio).getByLabelText("Matched environments for Discobolus A6"),
    ).toBeInTheDocument();
    expect(within(envStudio).getByLabelText("Other working environments")).toBeInTheDocument();

    // Templates mode (default): CAD blueprint illustrations + robot filters + Apply
    expect(
      within(envStudio).getByRole("img", {
        name: "Industrial Pick & Sort Cell blueprint illustration",
      }),
    ).toBeInTheDocument();
    fireEvent.click(within(envStudio).getByRole("button", { name: "Hera M6" }));
    expect(
      within(envStudio).getByRole("button", {
        name: "Apply environment template Mobile Machine-Tending Floor",
      }),
    ).toBeInTheDocument();
    fireEvent.click(within(envStudio).getByRole("button", { name: /^All \(/ }));
    fireEvent.click(
      within(envStudio).getByRole("button", { name: "Apply environment template AMR Navigation Arena" }),
    );
    fireEvent.click(
      within(envStudio).getByRole("button", { name: "Apply environment template Industrial Pick & Sort Cell" }),
    );

    // 1-click "Code" button on a template card loads it straight into Code · YAML v2 with live split preview
    fireEvent.click(
      within(envStudio).getByRole("button", { name: "Edit Industrial Pick & Sort Cell in YAML" }),
    );
    expect(within(envStudio).getByLabelText("Upload environment YAML file")).toBeInTheDocument();
    expect(
      within(envStudio).getByRole("img", { name: "Live environment YAML preview" }),
    ).toHaveAttribute("data-preview-theme", "light");
    const envYamlEditor = within(envStudio).getByLabelText(
      "Working environment YAML editor",
    ) as HTMLTextAreaElement;
    expect(envYamlEditor.value).toContain("kind: hiyelx.working_environment");
    expect(envYamlEditor.value).toContain("zones:");
    fireEvent.change(envYamlEditor, {
      target: { value: `${envYamlEditor.value}\n# custom cell update\n` },
    });
    fireEvent.click(within(envStudio).getByRole("button", { name: "Apply environment.yaml" }));

    // 3. Verify robot.yaml design_ref and editable environment/environment.yaml in Code Repository Tree
    fireEvent.click(screen.getByRole("tab", { name: "Code" }));
    expect((screen.getByLabelText("robot.yaml editor") as HTMLTextAreaElement).value).toContain(
      "design_ref: community/hiyelx/discobolus-a6@1.0.0",
    );
    fireEvent.click(screen.getByRole("button", { name: /environment\.yaml/ }));
    expect((screen.getByLabelText("environment.yaml editor") as HTMLTextAreaElement).value).toContain(
      "kind: hiyelx.working_environment",
    );

    // 4. Save -> open Motion -> verify Active Machine binding (no redundant dropdown) & Smart Routines
    fireEvent.click(screen.getByRole("button", { name: "Save robot.yaml" }));
    fireEvent.click(screen.getByRole("button", { name: "Operate" }));
    const motionLab = screen.getByLabelText("Kinematics and Motion Laboratory");
    expect(screen.queryByLabelText("Select kinematic model")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Active robot machine")).toHaveTextContent(/6-DOF/);
    expect(motionLab.textContent).not.toMatch(/ABB|IRB120/i);

    // Trigger Multi-Zone Sort routine from Control tab's archetype-aware Routines menu -> plans 50 Hz trajectory immediately
    fireEvent.click(screen.getByRole("tab", { name: "Control" }));
    fireEvent.click(screen.getByRole("button", { name: "Smart routines" }));
    fireEvent.click(screen.getByRole("button", { name: /Multi-Zone Sort/i }));
    expect(screen.getByLabelText("50 Hz trajectory scrubber")).toBeInTheDocument();

    // Jump from Operate's Praxis (HIYELX SI) tab directly into Configure -> Working Environment Studio
    fireEvent.click(screen.getByRole("tab", { name: "Praxis" }));
    const praxisPanel = screen.getByLabelText("HIYELX Praxis Spatial Intelligence Planner");
    fireEvent.click(within(praxisPanel).getByRole("button", { name: /Configure/i }));
    expect(screen.getByLabelText("Working Environment Studio")).toBeInTheDocument();
  });

  it("supports professional Builder Flowchart zoom & direct edge deletion, structured Drawer Joint/Link controls, and full Automation Services/Triggers/Jobs CRUD", () => {
    render(<StudioApp />);

    fireEvent.click(screen.getByRole("button", { name: "HIYELX Discobolus A6 · Cell #01" }));
    fireEvent.click(screen.getByRole("tab", { name: "Builder" }));

    // 1. Flowchart Zoom controls + Direct Canvas Edge Deletion
    fireEvent.click(screen.getByRole("button", { name: "Zoom in flowchart" }));
    expect(screen.getByRole("button", { name: "Reset flowchart zoom" })).toHaveTextContent("110%");
    fireEvent.click(screen.getByRole("button", { name: "Reset flowchart zoom" }));
    expect(screen.getByRole("button", { name: "Reset flowchart zoom" })).toHaveTextContent("100%");

    // Delete an edge directly via its midpoint canvas action pill
    const edgeDeleteBtn = screen.getByRole("button", {
      name: "Delete edge joint_1 to joint_2",
    });
    fireEvent.click(edgeDeleteBtn);
    expect(
      screen.queryByRole("button", { name: "Delete edge joint_1 to joint_2" }),
    ).not.toBeInTheDocument();

    // 2. Upgraded Right Component Drawer: Joint Parameters & Upstream/Downstream Links
    fireEvent.click(screen.getByRole("button", { name: "Select flowchart component joint_2" }));
    expect(screen.getByLabelText("Component connections and joint links")).toBeInTheDocument();

    // Re-link joint_1 -> joint_2 right inside the structured Drawer Connections Panel
    fireEvent.change(screen.getByLabelText("Drawer link direction"), {
      target: { value: "upstream" },
    });
    fireEvent.change(screen.getByLabelText("Drawer link peer component"), {
      target: { value: "joint_1" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Link" }));
    expect(
      screen.getByRole("button", { name: "Unlink joint_1 from joint_2" }),
    ).toBeInTheDocument();

    // Clicking a link row manages/edits it inline WITHOUT jumping away from joint_2!
    fireEvent.click(screen.getByRole("button", { name: "Manage link joint_1 to joint_2" }));
    expect(screen.getByLabelText("Edit link type")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Edit link type"), {
      target: { value: "data" },
    });
    fireEvent.change(screen.getByLabelText("Edit link topic"), {
      target: { value: "/arm/j1_sync" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save Link" }));
    expect(screen.getByLabelText("Component connections and joint links")).toHaveTextContent(
      "/arm/j1_sync",
    );

    // 2b. VS Code-style inline folder creation & safe Delete Confirmation (does NOT delete immediately)
    fireEvent.click(screen.getByRole("button", { name: "Create Folder" }));
    fireEvent.change(screen.getByLabelText("New folder name"), {
      target: { value: "End Effectors" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(screen.getByRole("button", { name: "Delete folder End Effectors" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Delete folder End Effectors" }));
    expect(
      screen.getByRole("alertdialog", { name: "Confirm delete folder End Effectors" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delete folder End Effectors" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Confirm delete folder End Effectors" }));
    expect(
      screen.queryByRole("button", { name: "Delete folder End Effectors" }),
    ).not.toBeInTheDocument();

    // 2c. Standardized locked-header HIYELX Registry modal: single close button + Custom Robot (URDF live 3D + robot.yaml)
    fireEvent.click(screen.getByRole("button", { name: /^Add Registry$/i }));
    const closeReg = screen.getByRole("dialog", { name: "HIYELX Registry Modal" });
    expect(closeReg).toBeInTheDocument();
    expect(within(closeReg).getAllByRole("button", { name: /Close/i })).toHaveLength(1);
    expect(closeReg.querySelector('[data-modal-tab-row="locked"]')).toBeInTheDocument();
    fireEvent.click(within(closeReg).getByRole("tab", { name: /Custom Robot/i }));
    expect(within(closeReg).getByLabelText("Custom robot URDF editor")).toBeInTheDocument();
    expect(
      within(closeReg).getByRole("img", { name: /live URDF 3D preview/i }),
    ).toHaveAttribute("data-stage-theme", "light-studio");
    expect(
      within(closeReg).getByRole("button", { name: /Upload \.zip package/i }),
    ).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(
      within(
        within(closeReg).getByRole("tablist", { name: "Custom robot authoring format" }),
      ).getByRole("tab", { name: /robot\.yaml/i }),
    );
    expect(within(closeReg).getByLabelText("Registry robot YAML editor")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Close HIYELX Registry" }));
    expect(
      screen.queryByRole("dialog", { name: "HIYELX Registry Modal" }),
    ).not.toBeInTheDocument();

    // 3. Automation Full CRUD: Services (Create Custom -> Edit -> Delete)
    fireEvent.click(screen.getByRole("button", { name: /^Automation/ }));
    fireEvent.click(screen.getByRole("button", { name: /Services/ }));
    expect(screen.getByLabelText("Runtime Services Panel")).toBeInTheDocument();
    expect(screen.getByLabelText("Automation workbench header")).toHaveTextContent(
      "Saved in robot.yaml · Pre-Seed Blueprint",
    );
    expect(
      screen.getByRole("tablist", { name: "Automation workbench sections" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Apply Blueprint" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "New Custom Service" }));
    fireEvent.change(screen.getByLabelText("Service Name"), {
      target: { value: "Pallet QC Vision" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create & Attach Service" }));
    expect(screen.getByText("Pallet QC Vision")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Edit service Pallet QC Vision" }));
    fireEvent.change(screen.getByLabelText("Service Name"), {
      target: { value: "Pallet QC Vision v2" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save Service Changes" }));
    expect(screen.getByText("Pallet QC Vision v2")).toBeInTheDocument();

    // 4. Triggers Full CRUD + Quick Preset + Test Fire
    fireEvent.click(screen.getByRole("button", { name: /Triggers/ }));
    expect(screen.getByLabelText("Safety and Telemetry Triggers Panel")).toBeInTheDocument();

    // 1-click industrial Quick Safety Preset + Simulated Test Fire
    fireEvent.click(screen.getByRole("button", { name: "+ Over-Torque Guard" }));
    expect(screen.getByText("Over-Torque Guard")).toBeInTheDocument();
    expect(screen.getAllByText("WHEN").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("DO").length).toBeGreaterThanOrEqual(1);
    fireEvent.click(screen.getByRole("button", { name: "Test fire trigger Over-Torque Guard" }));
    expect(screen.getAllByText(/Simulated Fire OK/).length).toBeGreaterThanOrEqual(1);

    fireEvent.change(screen.getByLabelText("Trigger name"), {
      target: { value: "Over-Torque Cutoff" },
    });
    fireEvent.click(screen.getByRole("button", { name: "+ Add Trigger" }));
    expect(screen.getByText("Over-Torque Cutoff")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Edit trigger Over-Torque Cutoff" }));
    fireEvent.change(screen.getByLabelText("Trigger name"), {
      target: { value: "Over-Torque Emergency Stop" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save Trigger Changes" }));
    expect(screen.getByText("Over-Torque Emergency Stop")).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: "Delete trigger Over-Torque Emergency Stop" }),
    );
    expect(screen.queryByText("Over-Torque Emergency Stop")).not.toBeInTheDocument();

    // 5. Scheduled Jobs Full CRUD + Quick Preset + Run Now + Bidirectional Trigger -> Job link
    fireEvent.click(screen.getByRole("button", { name: /Jobs/ }));
    expect(screen.getByLabelText("Scheduled Jobs Panel")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "+ Startup Pre-Flight" }));
    expect(screen.getByText("Startup Pre-Flight Check")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Run job Startup Pre-Flight Check now" }));
    expect(screen.getAllByText(/Dry-Run Passed/).length).toBeGreaterThanOrEqual(1);

    // Link a Trigger with action=run_job -> target=Startup Pre-Flight Check -> verify bidirectional badge on Job card!
    fireEvent.click(screen.getByRole("button", { name: /Triggers/ }));
    fireEvent.change(screen.getByLabelText("Trigger name"), {
      target: { value: "Post-Fault Recheck" },
    });
    fireEvent.change(screen.getByLabelText("Trigger event"), {
      target: { value: "safe_stop_triggered" },
    });
    fireEvent.change(screen.getByLabelText("Trigger action"), {
      target: { value: "run_job" },
    });
    const targetJobSelect = screen.getByLabelText("Trigger target job") as HTMLSelectElement;
    const preflightOption = Array.from(targetJobSelect.options).find((o) =>
      o.textContent?.includes("Startup Pre-Flight Check"),
    );
    expect(preflightOption).toBeDefined();
    fireEvent.change(targetJobSelect, { target: { value: preflightOption!.value } });
    fireEvent.click(screen.getByRole("button", { name: "+ Add Trigger" }));
    expect(screen.getByText(/Run Job: Startup Pre-Flight Check/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Jobs/ }));
    expect(screen.getByText("Triggered by:")).toBeInTheDocument();
    expect(screen.getByText("Post-Fault Recheck")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Job name"), {
      target: { value: "Morning Calibration" },
    });
    fireEvent.click(screen.getByRole("button", { name: "+ Schedule Job" }));
    expect(screen.getByText("Morning Calibration")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Edit job Morning Calibration" }));
    fireEvent.change(screen.getByLabelText("Job name"), {
      target: { value: "Daily Precision Calibration" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save Job Changes" }));
    expect(screen.getByText("Daily Precision Calibration")).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: "Delete job Daily Precision Calibration" }),
    );
    expect(screen.queryByText("Daily Precision Calibration")).not.toBeInTheDocument();
  });

  it("renders a consistent 4-section Configuration drawer order (Parameters -> JSON -> Connections -> Tree Folder) with 2-way sync for both joints and sensors", () => {
    render(<StudioApp />);

    fireEvent.click(screen.getByRole("button", { name: "HIYELX Discobolus A6 · Cell #01" }));
    fireEvent.click(screen.getByRole("tab", { name: "Builder" }));

    // 1. Inspect a joint component (joint_2)
    fireEvent.click(screen.getByRole("button", { name: "Select flowchart component joint_2" }));

    const paramsSection = screen.getByLabelText("Component structured parameters");
    const jsonSection = screen.getByLabelText("Component JSON configuration block");
    const linksSection = screen.getByLabelText("Component connections and joint links");
    const folderSelect = screen.getByLabelText("Assign component to folder");

    // Verify exact deterministic top-to-bottom section order (01 -> 02 -> 03 -> 04)
    expect(
      paramsSection.compareDocumentPosition(jsonSection) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      jsonSection.compareDocumentPosition(linksSection) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      linksSection.compareDocumentPosition(folderSelect) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    // JSON editor must always be present and populated on joints (no flex-shrink collapse)
    const jointJsonEditor = screen.getByLabelText(
      "Component JSON config editor",
    ) as HTMLTextAreaElement;
    expect(jointJsonEditor.value).toContain("max_speed_deg_per_s");
    expect(jsonSection).toHaveTextContent("02 · joint_2.settings.json");

    // Editing a structured parameter in 01 · Parameters syncs immediately into 02 · Configuration JSON
    const maxSpeedInput = screen.getByLabelText("Max Speed") as HTMLInputElement;
    fireEvent.change(maxSpeedInput, { target: { value: "165" } });
    expect(jointJsonEditor.value).toContain('"max_speed_deg_per_s": 165');

    // 2. Switch to a non-joint sensor component (wrist_imu) -> exact same 4-section order & live sync
    fireEvent.click(screen.getByRole("button", { name: "Select flowchart component wrist_imu" }));

    const imuParams = screen.getByLabelText("Component structured parameters");
    const imuJsonSection = screen.getByLabelText("Component JSON configuration block");
    const imuLinks = screen.getByLabelText("Component connections and joint links");
    const imuFolder = screen.getByLabelText("Assign component to folder");

    expect(
      imuParams.compareDocumentPosition(imuJsonSection) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      imuJsonSection.compareDocumentPosition(imuLinks) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      imuLinks.compareDocumentPosition(imuFolder) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    const imuJsonEditor = screen.getByLabelText(
      "Component JSON config editor",
    ) as HTMLTextAreaElement;
    expect(imuJsonSection).toHaveTextContent("02 · wrist_imu.settings.json");
    expect(imuJsonEditor.value).toContain("sample_rate_hz");

    const sampleRateInput = screen.getByLabelText("Sample Rate") as HTMLInputElement;
    fireEvent.change(sampleRateInput, { target: { value: "250" } });
    expect(imuJsonEditor.value).toContain('"sample_rate_hz": 250');
  });

  it("operates the simplified 3-group Code IDE workspace with Find, Revert, live Diff counters, Status Bar, and Edit Scene jump", () => {
    render(<StudioApp />);

    fireEvent.click(screen.getByRole("button", { name: "HIYELX Discobolus A6 · Cell #01" }));
    fireEvent.click(screen.getByRole("tab", { name: "Code" }));

    // 1. Verify clean 3-group sidebar (Source · Editable, Generated · Read-Only, Review)
    const fileTree = screen.getByRole("tree", { name: "Machine file organization tree" });
    expect(fileTree).toHaveTextContent("Source · Editable");
    expect(fileTree).toHaveTextContent("Generated · Read-Only");
    expect(fileTree).toHaveTextContent("Review");

    // 2. Verify IDE Status Bar and Inline Find on robot.yaml
    const statusBar = screen.getByLabelText("Code editor status bar");
    expect(statusBar).toHaveTextContent("YAML");
    expect(statusBar).toHaveTextContent("Schema: Valid");

    const findInput = screen.getByLabelText("Search in code file");
    fireEvent.change(findInput, { target: { value: "joint_1" } });
    expect(screen.getByText(/\d+ match(es)?/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Clear code search" }));

    // 3. Edit robot.yaml -> verify live unsaved indicator, diff.patch +N/-M, and Revert to Saved
    const editor = screen.getByLabelText("robot.yaml editor") as HTMLTextAreaElement;
    const originalYaml = editor.value;
    fireEvent.change(editor, {
      target: { value: `${originalYaml}\n# operator inspection note\n` },
    });
    expect(screen.getByLabelText("Unsaved edits in robot.yaml")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /diff\.patch/ }));
    expect(screen.getByLabelText("Configuration Diff")).toHaveTextContent("operator inspection note");

    // Revert directly from Diff header -> working tree returns clean
    fireEvent.click(screen.getByRole("button", { name: "Revert to Saved" }));
    expect(screen.getByLabelText("Configuration Diff")).toHaveTextContent("Working tree clean");
    expect(screen.queryByLabelText("Unsaved edits in robot.yaml")).not.toBeInTheDocument();

    // 4. Return to robot.yaml -> switch companion pane to Code Guide + inspect hiyelx.com/documents link, then edit environment.yaml -> Edit Scene jump
    fireEvent.click(screen.getByRole("button", { name: /robot\.yaml/ }));
    fireEvent.click(
      within(screen.getByRole("tablist", { name: "Code companion pane" })).getByRole("tab", {
        name: "Code Guide",
      }),
    );
    expect(screen.getByLabelText("HIYELX code guide")).toHaveTextContent(
      "Robot Identity & design_ref",
    );
    expect(
      screen
        .getAllByRole("link", { name: /hiyelx\.com\/documents/i })
        .some((el) => el.getAttribute("href") === "https://hiyelx.com/documents"),
    ).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: /environment\.yaml/ }));
    expect((screen.getByLabelText("environment.yaml editor") as HTMLTextAreaElement).value).toContain(
      "kind: hiyelx.working_environment",
    );
    fireEvent.click(screen.getByRole("button", { name: /Edit Scene/ }));
    expect(screen.getByLabelText("Working Environment Studio")).toBeInTheDocument();
  });

  it("supports Workspace + Community HAL Registry (no Local), visual Collision Envelope selector, cycle-guarded Connections & Links, and complete Python SDK Docs across all HAL components", () => {
    // 1. Every HIYELX HAL component has updated docs + Python SDK quickstart and zero legacy Nike R2 / Apollo G2 references
    expect(HIYELX_COMPONENT_PROFILES.length).toBeGreaterThanOrEqual(9);
    for (const profile of HIYELX_COMPONENT_PROFILES) {
      expect(profile.documentation?.overview).toBeTruthy();
      expect(profile.documentation?.pythonExample).toContain("from hiyelx import Machine");
      expect(profile.documentation?.pythonExample).toContain("await Machine.connect(");
      expect(profile.documentation?.pythonExample).not.toContain("from_credentials");
      expect(JSON.stringify(profile.documentation)).not.toMatch(/Nike R2|Apollo G2/);
    }

    render(<StudioApp />);
    fireEvent.click(screen.getByRole("button", { name: "HIYELX Discobolus A6 · Cell #01" }));

    // 2. Open Registry -> verify 2-tab Pre-Seed layout (Robot Designs | Custom Robot, no HAL Components tab) + live URDF starter switch & bind
    fireEvent.click(screen.getByRole("button", { name: /^Add Registry$/i }));
    const reg = screen.getByRole("dialog", { name: "HIYELX Registry Modal" });
    const regTabs = within(reg).getByRole("tablist", { name: "Registry browse mode" });
    expect(within(regTabs).getAllByRole("tab")).toHaveLength(2);
    expect(within(regTabs).queryByRole("tab", { name: /HAL Components/i })).not.toBeInTheDocument();
    fireEvent.click(within(regTabs).getByRole("tab", { name: /Custom Robot/i }));
    fireEvent.click(within(reg).getByRole("button", { name: "4-Wheel Mobile Rover" }));
    expect(
      within(reg).getByRole("img", { name: /custom_rover_4w live URDF 3D preview/i }),
    ).toHaveTextContent("4 joint(s)");
    fireEvent.click(within(reg).getByRole("button", { name: "Close HIYELX Registry" }));

    // 3. Select joint_2 -> verify simplified Frame & Collision + visual radiogroup + Connections Cycle Guard + Python SDK Docs
    fireEvent.click(screen.getByRole("button", { name: "Select flowchart component joint_2" }));
    const frameSection = screen.getByLabelText("Component Frame section");
    expect(frameSection).toHaveTextContent("03 · Frame & Collision");
    const shapeGroup = within(frameSection).getByRole("radiogroup", { name: "Frame geometry shape" });
    fireEvent.click(within(shapeGroup).getByRole("radio", { name: "Capsule" }));
    expect(within(shapeGroup).getByRole("radio", { name: "Capsule" })).toHaveAttribute("aria-checked", "true");
    expect(frameSection).toHaveTextContent("Cylindrical arm links, tubes, shafts");

    // Cycle guard blocks making joint_2 -> joint_1 (when joint_1 -> joint_2 already exists)
    const connSection = screen.getByLabelText("Component connections and joint links");
    expect(connSection).toHaveTextContent("04 · Connections & Links");
    fireEvent.change(within(connSection).getByLabelText("Drawer link direction"), {
      target: { value: "downstream" },
    });
    fireEvent.change(within(connSection).getByLabelText("Drawer link peer component"), {
      target: { value: "joint_1" },
    });
    expect(within(connSection).getByRole("alert")).toHaveTextContent(/Cycle blocked/);
    expect(within(connSection).getByRole("button", { name: "Link" })).toBeDisabled();

    // Documentation & Examples tab displays Python SDK Quickstart
    fireEvent.click(screen.getByRole("tab", { name: /Documentation & Examples/ }));
    const docsPane = screen.getByLabelText("Component publisher documentation");
    expect(docsPane).toHaveTextContent("Python SDK Quickstart");
    expect(docsPane).toHaveTextContent("from hiyelx import Machine");
  });

  it("delivers a focused 3-step Connect workbench with synced live status, offline-locked verification sandbox, and 3 robot-tailored Python templates", () => {
    render(<StudioApp />);
    fireEvent.click(screen.getByRole("button", { name: "HIYELX Discobolus A6 · Cell #01" }));

    const primaryNav = screen.getByRole("navigation", { name: "Primary studio sections" });
    fireEvent.click(within(primaryNav).getByRole("button", { name: "Connect" }));

    const connect = screen.getByLabelText("Connect Python to Your Machine");
    expect(within(connect).getByLabelText("Connect host live status")).toHaveTextContent("OFFLINE");
    const steps = within(connect).getByLabelText("Connect onboarding steps");
    expect(steps).toHaveTextContent("Attach StudioHost");
    expect(steps).toHaveTextContent("Save api-key.json & SDK");
    expect(steps).toHaveTextContent("Verify & First Movement");
    expect(within(connect).getByLabelText("Connect launch URL")).toBeInTheDocument();
    expect(within(connect).getByRole("button", { name: "Download api-key.json" })).toBeInTheDocument();

    // IDE selector switches between VS Code, Cursor, and PyCharm guides
    const ideTabs = within(connect).getByRole("tablist", { name: "IDE setup guide selector" });
    fireEvent.click(within(ideTabs).getByRole("tab", { name: "PyCharm" }));
    const step2 = within(connect).getByLabelText("Step 2: Setup Python and IDE");
    expect(step2).toHaveTextContent("PyCharm Terminal");

    // SDK install source switches cleanly between GitHub (default), Local editable, and PyPI
    expect(step2).toHaveTextContent("git+https://github.com/ulasusakli/hiyelx.git");
    const sourceTabs = within(step2).getByRole("tablist", { name: "SDK install source" });
    fireEvent.click(within(sourceTabs).getByRole("tab", { name: "Local" }));
    expect(step2).toHaveTextContent("uv add --editable /path/to/hiyelx");
    fireEvent.click(within(sourceTabs).getByRole("tab", { name: "PyPI" }));
    expect(step2).toHaveTextContent("uv add hiyelx");

    // Step 3 stays clean while OFFLINE (no disabled Wave Test / Safe Stop clutter)
    const sandbox = within(connect).getByLabelText("Live API verification sandbox");
    expect(sandbox).toHaveTextContent("Attach StudioHost in Step 01 to run live smoke tests");
    expect(within(sandbox).queryByRole("button", { name: "Wave Test" })).not.toBeInTheDocument();
    expect(within(sandbox).queryByRole("button", { name: "Safe Stop" })).not.toBeInTheDocument();

    // Focused 3 starter templates: Hello Robot, Basic Pick & Place (HIYELX Coding Standard), Quickstart CLI
    const recipeTabs = within(connect).getByRole("tablist", {
      name: "Python starter script recipes",
    });
    expect(within(recipeTabs).getAllByRole("tab")).toHaveLength(3);
    fireEvent.click(within(recipeTabs).getByRole("tab", { name: /Basic Pick & Place/i }));
    const envSummary = within(connect).getByLabelText("Working environment calibration summary");
    expect(envSummary).toHaveTextContent("Blue Cube (blue-cube)");
    expect(envSummary).toHaveTextContent("Green Place Zone");
    const preview = within(connect).getByLabelText("Python connect script preview");
    expect(preview).toHaveTextContent("class PickAndPlaceProgram(HiyelxProgram):");
    expect(preview).toHaveTextContent('target_frame = "tool0"');
    expect(preview).not.toHaveTextContent('target_frame = "joint_1"');
    expect(preview).toHaveTextContent("PICK = Pose3D(x=0.3, y=-0.14, z=0.142)");
    expect(preview).toHaveTextContent("PLACE = Pose3D(x=-0.28, y=0.16, z=0.05)");
    expect(preview).toHaveTextContent("MotionSpeed.PRECISION");
    expect(preview).toHaveTextContent("cell.grasp(CUBE)");
    expect(preview).toHaveTextContent("PickAndPlaceProgram.execute()");
    expect(within(connect).getByRole("button", { name: "Download pick_and_place.py" })).toBeInTheDocument();
    expect(within(connect).getByLabelText("Run script command preview")).toHaveTextContent(
      "uv run python pick_and_place.py",
    );
    expect(within(connect).getByRole("button", { name: "Copy run command" })).toBeInTheDocument();

    // Switch to Hello Robot & unified HIYELX v2.0 Quickstart CLI tabs (Saved Poses + Python Scene functions)
    fireEvent.click(within(recipeTabs).getByRole("tab", { name: /Hello Robot/i }));
    const helloPreview = within(connect).getByLabelText("Python connect script preview");
    expect(helloPreview).toHaveTextContent("HelloRobotProgram.execute()");
    expect(helloPreview).toHaveTextContent('cell.add_pose("Ready", READY_POSE)');
    expect(helloPreview).toHaveTextContent("cell.poses.list()");
    expect(helloPreview).toHaveTextContent('cell.go_to_pose("Zero"');
    expect(within(connect).getByLabelText("Run script command preview")).toHaveTextContent(
      "uv run python hello_robot.py",
    );

    fireEvent.click(within(recipeTabs).getByRole("tab", { name: /Quickstart CLI/i }));
    const cliPreview = within(connect).getByLabelText("Python connect script preview");
    expect(cliPreview).toHaveTextContent("class QuickstartScenesProgram(HiyelxProgram):");
    expect(cliPreview).toHaveTextContent("async def scene_poses(");
    expect(cliPreview).toHaveTextContent("async def scene_save_pose(");
    expect(cliPreview).toHaveTextContent("async def scene_wave(");
    expect(cliPreview).toHaveTextContent("SCENES: dict[str, SceneFn]");
    expect(cliPreview).toHaveTextContent("QuickstartScenesProgram.execute(");
    expect(within(connect).getByLabelText("Run script command preview")).toHaveTextContent(
      "uv run python",
    );

    // Switching Working Environment dynamically evolves Connect starter code to match the new scene
    fireEvent.click(within(primaryNav).getByRole("button", { name: "Configure" }));
    fireEvent.click(screen.getByRole("tab", { name: "Builder" }));
    fireEvent.click(screen.getByRole("button", { name: /Working Environment/i }));
    const envPanel = screen.getByLabelText("Working Environment Studio");
    const palletCard = within(envPanel).getByText("CNC & Palletizing Bay").closest("article");
    expect(palletCard).not.toBeNull();
    fireEvent.click(within(palletCard as HTMLElement).getByRole("button", { name: /Apply/i }));
    fireEvent.click(within(primaryNav).getByRole("button", { name: "Connect" }));
    const updatedConnect = screen.getByLabelText("Connect Python to Your Machine");
    const updatedTabs = within(updatedConnect).getByRole("tablist", {
      name: "Python starter script recipes",
    });
    fireEvent.click(within(updatedTabs).getByRole("tab", { name: /Basic Pick & Place/i }));
    expect(
      within(updatedConnect).getByLabelText("Working environment calibration summary"),
    ).toHaveTextContent("Blue Carton #1 (carton-01)");
    const updatedPreview = within(updatedConnect).getByLabelText("Python connect script preview");
    expect(updatedPreview).toHaveTextContent('id="carton-01"');
    expect(updatedPreview).toHaveTextContent("cell.grasp(CARTON)");

    // Direct bridge from Connect to Operate 3D stage
    fireEvent.click(within(updatedConnect).getByRole("button", { name: /Watch Live in Operate/i }));
    expect(screen.getByLabelText("Kinematics and Motion Laboratory")).toBeInTheDocument();
  });
});
