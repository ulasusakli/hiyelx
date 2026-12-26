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

describe("v1.21 End-to-End Blank Machine Honesty & Design-First Mount Governance", () => {
  it("shows honest empty states in Motion and Simulate for a brand-new blank machine, enforces design-first HAL governance, binds mount ports into robot.yaml, and unlocks live Motion after assigning a design", () => {
    render(<StudioApp />);

    // 1. Create a brand-new blank machine via the single-flow New Machine modal
    fireEvent.click(screen.getByRole("button", { name: "New Machine" }));
    fireEvent.change(screen.getByLabelText("Machine Name"), {
      target: { value: "Bespoke Optical Rig #09" },
    });
    fireEvent.click(screen.getByRole("radio", { name: /Blank Machine/i }));
    fireEvent.click(screen.getByRole("button", { name: /Create Machine/ }));
    expect(screen.getByLabelText("Machine Configuration Studio")).toBeInTheDocument();

    // 2. Switch to Operate -> MUST NOT show phantom 5-DOF Kouros S5 or 3D Preview!
    const primaryNav = screen.getByRole("navigation", { name: "Primary studio sections" });
    fireEvent.click(within(primaryNav).getByRole("button", { name: "Operate" }));

    const motionEmpty = screen.getByLabelText("Unconfigured machine motion empty state");
    expect(motionEmpty).toBeInTheDocument();
    expect(motionEmpty).toHaveTextContent("Bespoke Optical Rig #09");
    expect(screen.queryByText(/HIYELX Kouros S5/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText("3D Kinematic Preview")).not.toBeInTheDocument();

    // 3. Switch to Physics Twin Stage via Command Palette -> MUST NOT show phantom robot either!
    fireEvent.click(screen.getByRole("button", { name: "Commands" }));
    fireEvent.click(screen.getByRole("button", { name: /Observe · Forge Physics Verification Twin/ }));
    const simEmpty = screen.getByLabelText("Unconfigured machine simulation empty state");
    expect(simEmpty).toBeInTheDocument();
    expect(simEmpty).toHaveTextContent("Bespoke Optical Rig #09");

    // 4. Click 1-click CTA from Simulate empty state -> jumps straight to Builder & opens HIYELX Registry on Robot Designs tab
    fireEvent.click(
      within(simEmpty).getByRole("button", { name: /Assign Robot Design \/ Import URDF/i }),
    );
    const registryDialog = screen.getByRole("dialog", { name: "HIYELX Registry Modal" });
    expect(registryDialog).toBeInTheDocument();
    expect(
      within(registryDialog).getByRole("tab", { name: /Robot Designs/i }),
    ).toHaveAttribute("aria-selected", "true");

    // 5. Apply HIYELX Hera M6 (Mobile Manipulator) directly from Robot Designs tab
    fireEvent.click(within(registryDialog).getByRole("button", { name: /HIYELX Hera M6/i }));
    fireEvent.click(within(registryDialog).getByRole("button", { name: /Apply Robot Design/i }));

    // 6. Open Registry -> HAL Components tab is deferred in Pre-Seed; switch to Custom Robot -> robot.yaml and bind wrist_camera_mount
    fireEvent.click(screen.getByRole("button", { name: /^Add Registry$/i }));
    const registryAfterDesign = screen.getByRole("dialog", { name: "HIYELX Registry Modal" });
    expect(
      within(registryAfterDesign).queryByRole("tab", { name: /HAL Components/i }),
    ).not.toBeInTheDocument();
    fireEvent.click(within(registryAfterDesign).getByRole("tab", { name: /Custom Robot/i }));
    const fmtTabs = within(registryAfterDesign).getByRole("tablist", {
      name: "Custom robot authoring format",
    });
    fireEvent.click(within(fmtTabs).getByRole("tab", { name: /robot\.yaml/i }));
    const regYaml = within(registryAfterDesign).getByLabelText(
      "Registry robot YAML editor",
    ) as HTMLTextAreaElement;
    if (!regYaml.value.includes("mount: wrist_camera_mount")) {
      fireEvent.change(regYaml, {
        target: {
          value: `${regYaml.value.trimEnd()}\n  - id: wrist_cam\n    category: vision\n    model: sim.camera\n    bind_to:\n      mount: wrist_camera_mount\n    settings:\n      fps: 30\n`,
        },
      });
    }
    fireEvent.click(within(registryAfterDesign).getByRole("button", { name: /Apply robot\.yaml/i }));

    // 7. Flowchart & Code (robot.yaml) reflect the exact mount:wrist_camera_mount binding
    expect(screen.getAllByText("mount:wrist_camera_mount").length).toBeGreaterThanOrEqual(1);
    fireEvent.click(screen.getByRole("tab", { name: "Code" }));
    const yamlEditor = screen.getByLabelText("robot.yaml editor") as HTMLTextAreaElement;
    expect(yamlEditor.value).toContain("design_ref: community/hiyelx/hera-m6@1.0.0");
    expect(yamlEditor.value).toContain("mount: wrist_camera_mount");

    // 8. Switch to Operate -> unconfigured empty state is GONE and AMR + 6-DOF Hera M6 is active!
    fireEvent.click(within(primaryNav).getByRole("button", { name: "Operate" }));
    expect(
      screen.queryByLabelText("Unconfigured machine motion empty state"),
    ).not.toBeInTheDocument();
    const activeMachineBadge = screen.getByLabelText("Active robot machine");
    expect(activeMachineBadge).toHaveTextContent("Bespoke Optical Rig #09");
    expect(activeMachineBadge).toHaveTextContent("AMR + 6-DOF");
  });
});
