import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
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

describe("HIYELX Studio v2.0 Platform: Auth, Workspace Settings, Flat Locations (Teams), Bespoke Machines & 3-Mode Machine Configuration Studio", () => {
  it("supports editable neutral Local Account, API Keys, Google Sign-In, and Email Account Registration on auth.hiyelx.com", () => {
    render(<StudioApp />);

    // Local mode opens with a neutral user-editable account (no hardcoded founder identity)
    expect(screen.getByText("Local Engineer")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Open User Profile" }));
    expect(
      screen.getByRole("dialog", { name: "HIYELX User Profile and Security" }),
    ).toBeInTheDocument();

    // Every local user can customize their own Name & Email locally
    fireEvent.change(screen.getByLabelText("Full Name"), { target: { value: "Deniz Kaya" } });
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "deniz@lab.local" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Profile" }));
    expect(screen.getByRole("status")).toHaveTextContent("Profile saved locally");
    expect(screen.getAllByText("Deniz Kaya").length).toBeGreaterThanOrEqual(1);

    fireEvent.change(screen.getByLabelText("New API key name"), {
      target: { value: "Bursa CI Deploy Key" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Generate Key" }));
    expect(screen.getByText("Bursa CI Deploy Key")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Preview auth\.hiyelx\.com/ }));
    expect(screen.getByLabelText("HIYELX Authentication Gate")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Continue with Google/ })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: "Create Account" }));
    fireEvent.change(screen.getByLabelText("Full Name"), { target: { value: "Selin Yılmaz" } });
    fireEvent.change(screen.getByLabelText("Work Email"), {
      target: { value: "selin@hiyelx.com" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "robotics-2026!" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Create Account with Email/ }));

    expect(screen.getByLabelText("HIYELX Studio Projects Hub")).toBeInTheDocument();
    expect(screen.getByText("Selin Yılmaz")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Open User Profile" }));
    fireEvent.click(screen.getByRole("button", { name: /Preview auth\.hiyelx\.com/ }));
    fireEvent.click(screen.getByRole("button", { name: /Continue with Google/ }));
    expect(screen.getByLabelText("HIYELX Studio Projects Hub")).toBeInTheDocument();
  });

  it("operates Workspace Settings: General, Locations (Teams), Billing, Members (1/1 Pre-Seed), and My Workspaces", () => {
    render(<StudioApp />);

    // Decluttered UI: no top navbar Settings, no sidebar +New workspace, no Fragments Library, no Open Machine/Simulate card buttons
    expect(screen.queryByRole("button", { name: "Open Workspace Settings" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Fragments Library/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Open Machine" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Simulate" })).not.toBeInTheDocument();
    expect(screen.getByText("Local-First Runtime Active")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Workspace Settings/ }));
    expect(screen.getByLabelText("HIYELX Workspace Settings")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Workspace Name"), {
      target: { value: "HIYELX Bursa HQ" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save General Settings" }));
    expect(screen.getByRole("status")).toHaveTextContent("Workspace settings saved");
    expect(screen.getAllByText("HIYELX Bursa HQ").length).toBeGreaterThanOrEqual(1);

    fireEvent.click(screen.getByRole("tab", { name: /Payments & Billing/ }));
    expect(screen.getByText("Pre-Seed Local Developer")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Company / Organization Legal Name"), {
      target: { value: "HIYELX Physical AI A.S." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save Billing Profile" }));
    expect(screen.getByRole("status")).toHaveTextContent("Billing details saved");

    fireEvent.click(screen.getByRole("tab", { name: /Members & Invites/ }));
    expect(screen.getByText("1 / 1 Seat Active")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Invite \(Post-Seed\)/ })).toBeDisabled();

    fireEvent.click(screen.getByRole("tab", { name: /My Workspaces/ }));
    fireEvent.click(screen.getByRole("button", { name: "Create Workspace" }));
    expect(screen.getByRole("dialog", { name: "Create Workspace" })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Workspace Name"), {
      target: { value: "Istanbul R&D Cell" },
    });
    const createButtons = screen.getAllByRole("button", { name: "Create Workspace" });
    fireEvent.click(createButtons[createButtons.length - 1]!);
    expect(screen.getByText("My Workspaces (2)")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 3, name: "Istanbul R&D Cell" }),
    ).toBeInTheDocument();
  });

  it("manages flat Locations (Teams) inside Workspace Settings, shows active/total counts in sidebar, and opens clickable machine cards", () => {
    render(<StudioApp />);

    // Sidebar Locations are clean read-only navigation (no inline Add/Edit/Delete buttons in sidebar)
    expect(screen.queryByRole("button", { name: "Add Location" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Edit location/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Delete location/ })).not.toBeInTheDocument();

    // Sidebar shows active/total counts per Location
    expect(
      screen.getByRole("button", {
        name: "Assembly Robotics Team — 1 active of 1 machines",
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", {
        name: "R&D Lab Team — 1 active of 2 machines",
      }),
    ).toBeInTheDocument();

    // 1. Manage Locations (Teams) inside Workspace Settings -> Locations (Teams)
    fireEvent.click(screen.getByRole("button", { name: /Workspace Settings/ }));
    fireEvent.click(screen.getByRole("tab", { name: /Locations \(Teams\)/ }));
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
        name: "Assembly Robotics Team — 1 active of 1 machines",
      }),
    );
    expect(screen.getByText("Apex 6-DOF Assembly Cell #04")).toBeInTheDocument();
    expect(screen.queryByText("Canonical AMR Rover #01")).not.toBeInTheDocument();

    // 5. Open clean 3-field New Machine modal (Workspace + Location + Machine Name ONLY)
    fireEvent.click(screen.getByRole("button", { name: "New Machine" }));
    expect(screen.getByRole("dialog", { name: "Create New Machine" })).toBeInTheDocument();
    expect(screen.getByLabelText("Workspace (Organization)")).toBeInTheDocument();
    expect(screen.getByLabelText("Location (Team)")).toBeInTheDocument();
    expect(screen.getByLabelText("Machine Name")).toBeInTheDocument();
    expect(screen.queryByLabelText(/Physics engine/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Rollout tag/i)).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Machine Name"), {
      target: { value: "Vision Packaging Cell #05" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Create Machine/ }));

    // Opens directly into Machine Configuration Studio -> Connection Flowchart (NOT component dump)
    expect(screen.getByLabelText("Machine Configuration Studio")).toBeInTheDocument();
    expect(screen.getByLabelText("Machine Connection Flowchart")).toBeInTheDocument();
    expect(screen.getByText("HIYELX Cloud")).toBeInTheDocument();
    expect(screen.getByText("Not Active")).toBeInTheDocument();
    expect(screen.getByText("Direct Local Link")).toBeInTheDocument();

    // Right-side vertical icon rail replaces the old top secondary navbar
    expect(screen.getByLabelText("Configuration mode rail")).toBeInTheDocument();
    expect(screen.queryByLabelText("Machine Multi-Part Tree Bar")).not.toBeInTheDocument();
  });

  it("operates Robot Builder tree, direct port-to-port linking, Undo/Redo, Hide Links, spacious JSON + Publisher README drawer, Code file tree, and live Motion sync on Save", () => {
    render(<StudioApp />);

    // Open Apex 6-DOF Assembly Cell #04 -> opens Connection Mode first with Motion shortcut
    fireEvent.click(screen.getByRole("button", { name: "Apex 6-DOF Assembly Cell #04" }));
    expect(screen.getByLabelText("Machine Connection Flowchart")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Motion →/ })).toBeInTheDocument();

    // Switch to Robot Builder via Right Vertical Icon Rail
    fireEvent.click(screen.getByRole("button", { name: "Robot Builder mode" }));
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

    // 2. Open modern Component Catalog Modal -> filter Community / HIYELX Official
    fireEvent.click(screen.getByRole("button", { name: "Add Component" }));
    expect(screen.getByRole("dialog", { name: "Component Catalog Modal" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Community \(/ }));
    expect(
      screen.getByRole("heading", { level: 3, name: "Slamtec RPLIDAR A2M8 (Community)" }),
    ).toBeInTheDocument();
    expect(screen.getAllByText(/OpenRobotics Community/).length).toBeGreaterThanOrEqual(1);

    fireEvent.click(screen.getByRole("button", { name: /HIYELX Official \(/ }));
    expect(
      screen.getByRole("heading", { level: 3, name: "HIYELX UR5e 6-DOF Industrial Arm" }),
    ).toBeInTheDocument();
    expect(screen.getAllByText(/HIYELX Core Team/).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("2026-11-18")).toBeInTheDocument();
    expect(screen.getByText("HAL Arm Interface (hiyelx.arm.v1)")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("New component ID"), {
      target: { value: "ur5e_main_arm" },
    });
    const initialJson = screen.getByLabelText(
      "Initial component JSON configuration",
    ) as HTMLTextAreaElement;
    expect(initialJson.value).toContain('"arm-model": "ur5e"');
    expect(initialJson.value).toContain('"simulate-time": true');
    expect(initialJson.value).toContain('"speed": 1.5');

    fireEvent.click(screen.getByRole("button", { name: "Add Component to Machine" }));
    expect(screen.queryByRole("dialog", { name: "Component Catalog Modal" })).not.toBeInTheDocument();

    // Flowchart node stays clean (no delete icon on the flowchart card itself)
    expect(
      screen.queryByRole("button", { name: "Delete component ur5e_main_arm from flowchart" }),
    ).not.toBeInTheDocument();

    // 3. Spacious Component Drawer: check Publisher Documentation & Examples tab -> 1-click Load Example
    fireEvent.click(screen.getByRole("tab", { name: /Documentation & Examples/ }));
    const docsPanel = screen.getByLabelText("Component publisher documentation");
    expect(docsPanel).toHaveTextContent("HIYELX Core Team");
    expect(docsPanel).toHaveTextContent("High-Throughput Palletizing");
    const loadExampleBtns = screen.getAllByRole("button", { name: "Load Example" });
    fireEvent.click(loadExampleBtns[1]!);

    // Loaded into JSON editor -> apply JSON config
    const jsonEditor = screen.getByLabelText("Component JSON config editor") as HTMLTextAreaElement;
    expect(jsonEditor.value).toContain('"speed": 2.4');
    fireEvent.click(screen.getByRole("button", { name: "Apply JSON Config" }));
    expect(screen.getByRole("status")).toHaveTextContent(
      'Updated JSON configuration for "ur5e_main_arm"',
    );

    // 4. Direct Flowchart Port-to-Port Linking + Hide/Show Active Links + Undo/Redo
    fireEvent.click(screen.getByRole("button", { name: "Start link from joint_1" }));
    expect(screen.getByLabelText("Interactive flowchart linking bar")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Connect input port of ur5e_main_arm" }));
    expect(screen.getByLabelText("Active flowchart links")).toHaveTextContent(
      "joint_1 → ur5e_main_arm",
    );

    // Hide & Show Active Links on Flowchart
    fireEvent.click(screen.getByRole("button", { name: "Toggle active links visibility" }));
    expect(screen.queryByLabelText("Active flowchart links")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Toggle active links visibility" }));
    expect(screen.getByLabelText("Active flowchart links")).toBeInTheDocument();

    // Undo & Redo flowchart link action
    fireEvent.click(screen.getByRole("button", { name: "Undo flowchart action" }));
    expect(screen.getByLabelText("Active flowchart links")).not.toHaveTextContent(
      "joint_1 → ur5e_main_arm",
    );
    fireEvent.click(screen.getByRole("button", { name: "Redo flowchart action" }));
    expect(screen.getByLabelText("Active flowchart links")).toHaveTextContent(
      "joint_1 → ur5e_main_arm",
    );

    // 5. Blocks: add Trigger & Job; Advanced: add Sub-Part & Remote Part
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

    fireEvent.click(screen.getByRole("button", { name: /Sub-Parts/ }));
    fireEvent.change(screen.getByLabelText("Sub-part name"), {
      target: { value: "Force MCU Node" },
    });
    fireEvent.click(screen.getByRole("button", { name: "+ Add Sub-Part" }));
    expect(screen.getByText("Force MCU Node")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Remote Parts/ }));
    fireEvent.change(screen.getByLabelText("Remote part name"), {
      target: { value: "Cell Conveyor PLC" },
    });
    fireEvent.click(screen.getByRole("button", { name: "+ Link Remote Part" }));
    expect(screen.getByText("Cell Conveyor PLC")).toBeInTheDocument();

    // 6. Save robot.yaml -> jump directly from Builder to Motion -> verify HIYELX Robotics 6-DOF synced live!
    fireEvent.click(screen.getByRole("button", { name: "Save robot.yaml" }));
    expect(screen.getByRole("button", { name: "Saved" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: /Motion →/ }));
    expect(screen.getByLabelText("Kinematics and Motion Laboratory")).toBeInTheDocument();
    expect(screen.getByLabelText("Kinematics and Motion Laboratory")).toHaveTextContent(
      /HIYELX Robotics · .*6-DOF Active YAML/,
    );

    // 7. Return to Configure -> Code Mode Repository Tree (hiyelx.yaml, hiyelx.json, robot.yaml, graph.yaml, machine_sdk.py)
    fireEvent.click(screen.getByRole("button", { name: "Configure" }));
    fireEvent.click(screen.getByRole("button", { name: "Code mode" }));
    expect(screen.getByRole("tree", { name: "Machine file organization tree" })).toBeInTheDocument();

    const robotEditor = screen.getByLabelText("robot.yaml editor") as HTMLTextAreaElement;
    expect(robotEditor.value).toContain("ur5e_main_arm");
    expect(robotEditor.value).toContain("speed: 2.4");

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
    fireEvent.click(screen.getByRole("button", { name: "Robot Builder mode" }));
    fireEvent.click(screen.getByRole("button", { name: "Select flowchart component ur5e_main_arm" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete component ur5e_main_arm" }));
    expect(
      screen.queryByRole("button", { name: "Select flowchart component ur5e_main_arm" }),
    ).not.toBeInTheDocument();
  });

  it("runs clean First-Run Onboarding (Workspace -> Location/Team -> Bespoke Machine) while local mode opens HIYELX Local Workspace", () => {
    render(<StudioApp />);

    expect(
      screen.getByRole("heading", { level: 1, name: /HIYELX Local Workspace/ }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Open User Profile" }));
    fireEvent.click(screen.getByRole("button", { name: "Preview First-Run Onboarding" }));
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
    expect(screen.getByLabelText("Machine Connection Flowchart")).toBeInTheDocument();
    expect(screen.getAllByText("Bespoke Welder 01").length).toBeGreaterThanOrEqual(1);
  });

  it("enforces fail-closed Pre-Flight + 3D Sim gate on Deployments & Zero-Touch defaults directly from sidebar", () => {
    render(<StudioApp />);

    fireEvent.click(screen.getByRole("button", { name: /Deployments/ }));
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

  it("installs community ABB IRB 120 Template with Favorites, configures Working Environment (3 modes), and plans Sample Motion Routes under HIYELX Robotics branding", () => {
    render(<StudioApp />);

    // Open Apex 6-DOF Assembly Cell #04 -> Robot Builder
    fireEvent.click(screen.getByRole("button", { name: "Apex 6-DOF Assembly Cell #04" }));
    fireEvent.click(screen.getByRole("button", { name: "Robot Builder mode" }));

    // 1. Open Robot Templates & Favorites -> inspect ABB IRB 120 ID, toggle ★ Favorite, apply to machine
    fireEvent.click(screen.getByRole("button", { name: /Robot Templates & Favorites/ }));
    expect(screen.getByRole("dialog", { name: "Component Catalog Modal" })).toBeInTheDocument();
    expect(screen.getByText("Template ID: tpl-abb-irb120-6dof")).toBeInTheDocument();
    expect(
      screen.getByText(/Simulation Twin: HIYELX Robotics · 6-DOF Articulated Twin/),
    ).toBeInTheDocument();

    // Toggle favorite on KUKA template and verify Favorites filter works
    fireEvent.click(screen.getByRole("button", { name: "Toggle favorite template tpl-kuka-kr6-welding" }));
    fireEvent.click(screen.getByRole("button", { name: /★ Favorites \(/ }));
    expect(screen.getByText("ID: tpl-kuka-kr6-welding")).toBeInTheDocument();

    // Apply ABB IRB 120 template to machine
    fireEvent.click(screen.getByRole("button", { name: /Community \(/ }));
    fireEvent.click(screen.getByRole("button", { name: "Apply Template to Machine" }));
    expect(screen.getByRole("status")).toHaveTextContent("tpl-abb-irb120-6dof");
    expect(screen.getByRole("button", { name: "Select flowchart component abb_irb120_arm" })).toBeInTheDocument();

    // 2. Open Working Environment in Builder -> test all 3 modes (Add Component / Assisted Setup / Write Code)
    fireEvent.click(screen.getByRole("button", { name: /Working Environment/ }));
    expect(screen.getByLabelText("Working Environment Studio")).toBeInTheDocument();

    // Add Component mode: apply Dual-Line 2x2 Palletizing template & add a box product
    fireEvent.click(
      screen.getByRole("button", { name: "Apply environment template Dual-Line 2×2 Heavy Palletizing Cell" }),
    );
    expect(screen.getAllByText("Infeed Sorting Belt").length).toBeGreaterThanOrEqual(1);
    fireEvent.click(screen.getByRole("button", { name: "Add box product" }));

    // Assisted Setup mode
    fireEvent.click(screen.getByRole("tab", { name: "Assisted Setup" }));
    expect(screen.getByText("High-Speed Conveyor Sorting Cell")).toBeInTheDocument();

    // Write Code mode: edit environment/environment.yaml & apply
    fireEvent.click(screen.getByRole("tab", { name: "Write Code" }));
    const envYamlEditor = screen.getByLabelText("Working environment YAML editor") as HTMLTextAreaElement;
    expect(envYamlEditor.value).toContain("kind: hiyelx.working_environment");
    fireEvent.click(screen.getByRole("button", { name: "Apply Environment YAML" }));

    // 3. Verify environment/environment.yaml in Code Repository Tree
    fireEvent.click(screen.getByRole("button", { name: "Code mode" }));
    fireEvent.click(screen.getByRole("button", { name: /environment\.yaml/ }));
    expect(screen.getByLabelText("Machine configuration code preview")).toHaveTextContent(
      "kind: hiyelx.working_environment",
    );

    // 4. Save -> open Motion -> verify HIYELX Robotics twin branding (no ABB leak!), Sample Motion Routes & Environment tab
    fireEvent.click(screen.getByRole("button", { name: "Save robot.yaml" }));
    fireEvent.click(screen.getByRole("button", { name: "Motion" }));
    const motionLab = screen.getByLabelText("Kinematics and Motion Laboratory");
    expect(motionLab).toHaveTextContent(/HIYELX Robotics · .*6-DOF Active YAML/);
    const modelSelect = screen.getByLabelText("Select kinematic model") as HTMLSelectElement;
    expect(modelSelect.selectedOptions[0]?.textContent).toContain("HIYELX Robotics");
    expect(modelSelect.selectedOptions[0]?.textContent).not.toMatch(/ABB|IRB120/i);

    // Trigger 2x2 Palletizing sample route -> plans 50 Hz trajectory immediately
    fireEvent.click(screen.getByRole("button", { name: /2×2 Palletizing/ }));
    expect(motionLab).toHaveTextContent(/50 Hz Trajectory Ready/);
    expect(motionLab).toHaveTextContent(/6 adım/);

    // Switch to Environment tab inside Motion
    fireEvent.click(screen.getByRole("tab", { name: "Environment" }));
    expect(screen.getByLabelText("Working Environment Studio")).toBeInTheDocument();
  });
});
