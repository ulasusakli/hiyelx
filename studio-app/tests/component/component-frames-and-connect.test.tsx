import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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

describe("v1.22 Viam-Inspired Composable Frame Tree (World -> Arm -> Gripper) & Python Connect Handshake", () => {
  it("composes arm-1 and gripper-1 on a blank machine, attaches gripper-1 to arm-1 (+196 mm) via Frame JSON, updates 3D Scene World Tree, and answers on Python Connect Ping", async () => {
    render(<StudioApp />);

    // 1. Create a fresh blank machine ("palletizer-101")
    fireEvent.click(screen.getByRole("button", { name: "New Machine" }));
    fireEvent.change(screen.getByLabelText("Machine Name"), {
      target: { value: "palletizer-101" },
    });
    fireEvent.click(screen.getByRole("radio", { name: /Blank Machine/i }));
    fireEvent.click(screen.getByRole("button", { name: /Create Machine/ }));

    // 2. Open Builder -> Add arm-1 (sim.arm) and gripper-1 (sim.gripper) directly with ZERO template wall!
    fireEvent.click(screen.getByRole("tab", { name: "Builder" }));
    fireEvent.click(screen.getByRole("button", { name: /Add Component \/ Registry/i }));
    const reg1 = screen.getByRole("dialog", { name: "HIYELX Registry Modal" });
    expect(
      within(reg1).getByRole("tab", { name: /HAL Components/i }),
    ).toHaveAttribute("aria-selected", "true");
    // First component is HIYELX Discobolus Arm (sim.arm), suggested ID: arm-1
    expect((within(reg1).getByLabelText("New component ID") as HTMLInputElement).value).toBe("arm-1");
    fireEvent.click(within(reg1).getByRole("button", { name: /Add Component to Machine/i }));

    // Add gripper-1 (sim.gripper, grab_delay_ms: 250) starting at default frame parent: world (0,0,0)
    fireEvent.click(screen.getByRole("button", { name: /Add Component \/ Registry/i }));
    const reg2 = screen.getByRole("dialog", { name: "HIYELX Registry Modal" });
    fireEvent.click(within(reg2).getByRole("button", { name: /HIYELX Parallel Jaw Gripper/i }));
    expect((within(reg2).getByLabelText("New component ID") as HTMLInputElement).value).toBe(
      "gripper-1",
    );
    expect(
      (within(reg2).getByLabelText("Initial component JSON configuration") as HTMLTextAreaElement)
        .value,
    ).toContain('"grab_delay_ms": 250');
    fireEvent.click(within(reg2).getByRole("button", { name: /Add Component to Machine/i }));

    // 3. Open Motion (3D Scene) BEFORE parenting -> World Frame Tree shows BOTH arm-1 and gripper-1 as siblings under World!
    const primaryNav = screen.getByRole("navigation", { name: "Primary studio sections" });
    fireEvent.click(within(primaryNav).getByRole("button", { name: "Operate" }));
    const worldTreeBefore = screen.getByLabelText("World Frame Tree");
    expect(worldTreeBefore).toHaveTextContent("arm-1");
    expect(worldTreeBefore).toHaveTextContent("gripper-1");
    expect(worldTreeBefore).toHaveTextContent("2 root");

    // 4. Return to Configure -> Builder -> Select gripper-1 -> Toggle Frame section to JSON -> Mount onto arm-1 at z = 196 mm!
    fireEvent.click(within(primaryNav).getByRole("button", { name: "Configure" }));
    fireEvent.click(screen.getByRole("tab", { name: "Builder" }));
    fireEvent.click(screen.getByRole("button", { name: "Select flowchart component gripper-1" }));

    const frameSection = screen.getByLabelText("Component Frame section");
    fireEvent.click(within(frameSection).getByRole("tab", { name: "JSON" }));
    const frameJsonEditor = within(frameSection).getByLabelText(
      "Component frame JSON editor",
    ) as HTMLTextAreaElement;
    fireEvent.change(frameJsonEditor, {
      target: {
        value: JSON.stringify(
          {
            orientation: { type: "ov_degrees", value: { th: 0, x: 0, y: 0, z: 1 } },
            parent: "arm-1",
            translation: { x: 0, y: 0, z: 196 },
          },
          null,
          2,
        ),
      },
    });
    fireEvent.click(within(frameSection).getByRole("button", { name: /Apply Frame JSON/i }));
    expect(frameSection).toHaveTextContent("world → arm-1 → gripper-1");
    expect(frameSection).toHaveTextContent("t=(0, 0, 196) mm");

    // Save robot.yaml
    fireEvent.click(screen.getByRole("button", { name: /Save robot\.yaml/i }));

    // 5. Open Motion (3D Scene) AFTER parenting -> World Frame Tree now has 1 root (arm-1) containing gripper-1 (+196 mm)!
    fireEvent.click(within(primaryNav).getByRole("button", { name: "Operate" }));
    const worldTreeAfter = screen.getByLabelText("World Frame Tree");
    expect(worldTreeAfter).toHaveTextContent("1 root");
    expect(worldTreeAfter).toHaveTextContent("arm-1");
    expect(worldTreeAfter).toHaveTextContent("gripper-1");
    expect(worldTreeAfter).toHaveTextContent("z:+196 mm");

    // 6. Open top-level Connect tab -> Verify Python Environment, Machine Address, API Key, connect.py & Live Ping Answer!
    fireEvent.click(within(primaryNav).getByRole("button", { name: "Connect" }));

    const connectSection = screen.getByLabelText("Connect Python to Your Machine");
    expect(connectSection).toHaveTextContent("uv init palletizer-101-app");
    expect(within(connectSection).getByLabelText("Machine connection address")).toHaveTextContent(
      /sim:\/\/palletizer-101/,
    );
    expect(within(connectSection).getByLabelText("Machine local API key")).toHaveTextContent(
      /^hx_local_/,
    );
    expect(within(connectSection).getByLabelText("Python connect script preview")).toHaveTextContent(
      "from hiyelx import Machine",
    );
    expect(within(connectSection).getByLabelText("Python connect script preview")).toHaveTextContent(
      'machine.arm("arm-1")',
    );
    expect(within(connectSection).getByLabelText("Python connect script preview")).toHaveTextContent(
      'machine.gripper("gripper-1")',
    );
    expect(within(connectSection).getByLabelText("API key JSON preview")).toHaveTextContent(
      '"key_id": "machine-default"',
    );

    fireEvent.click(within(connectSection).getByRole("button", { name: /Ping Machine/i }));
    await waitFor(() => {
      const pingBox = within(connectSection).getByLabelText("Machine ping response");
      expect(pingBox).toHaveTextContent("Machine Answered");
      expect(pingBox).toHaveTextContent('"status": "online"');
      expect(pingBox).toHaveTextContent("arm-1 -> gripper-1 (z=196mm)");
    });
  });
});
