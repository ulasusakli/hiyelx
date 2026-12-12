import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

afterEach(cleanup);
import { StudioApiClient } from "@hiyelx/api-client";
import {
  hardwareToLogicalRad,
  logicalToHardwareRad,
  patchRobotConfigYamlRoundTrip,
  validateRobotConfigYaml,
} from "@hiyelx/config-engine";
import type { Workspace } from "@hiyelx/workspace-engine";
import { DesignLibraryPanel } from "../../features/configuration/DesignLibraryPanel.tsx";

const MOCK_WORKSPACE: Workspace = {
  id: "ws-lab-1",
  name: "HIYELX Robotics Lab",
  slug: "ws-lab",
  description: "Local bench robotics lab",
  planTier: "local",
  dataRegion: "local-only",
  seatLimit: 1,
  invitePolicy: "post_seed_locked",
  defaultPhysicsEngine: "mujoco",
  defaultMotionProfile: "toppra",
  billing: {
    planName: "Pre-Seed Local",
    billingEmail: "lab@hiyelx.local",
    companyName: "HIYELX",
    taxId: "",
    country: "TR",
    monthlyUsd: 0,
    paymentStatus: "preseed_free",
    cardLast4: null,
  },
  createdAt: "2026-12-05T00:00:00Z",
  members: [],
};

describe("@hiyelx/config-engine RobotDesign v2 bindings & calibration", () => {
  it("validates and round-trips design_ref, bind_to, and calibration cleanly", () => {
    const yaml = `
# Bench SO-101 config
schema_version: "2"
backend: hardware
physics_engine: mujoco
robot:
  id: so101-bench
  name: SO-101 Bench
  version: 1.0.0
  design_ref: community/hiyelx/so101-arm@1.0.0
components:
  - id: shoulder_pan
    category: actuator
    model: motor.dynamixel.xl430
    bind_to:
      joint: shoulder_pan
    calibration:
      zero_offset_rad: 0.25
      direction: -1
      trim_rad: 0.04
    settings:
      bus_id: 1
  - id: wrist_camera
    category: spatial
    model: sim.range_sensor
    bind_to:
      mount: wrist_camera_mount
    settings:
      min_range_m: 0.03
      max_range_m: 2.0
      fov_deg: 60.0
`;
    const parsed = validateRobotConfigYaml(yaml);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    expect(parsed.config.robot.design_ref).toBe("community/hiyelx/so101-arm@1.0.0");
    const pan = parsed.config.components[0]!;
    expect(pan.bind_to?.joint).toBe("shoulder_pan");
    expect(pan.calibration?.direction).toBe(-1);

    const hw = logicalToHardwareRad(0.5, pan.calibration!);
    // Canonical formula parity with Python: hw = dir * q_logical + zero_offset_rad + trim_rad
    // = (-1) * 0.5 + 0.25 + 0.04 = -0.21
    expect(hw).toBeCloseTo(-0.21, 9);
    expect(hardwareToLogicalRad(hw, pan.calibration!)).toBeCloseTo(0.5, 9);
    expect(
      logicalToHardwareRad(0.4, { zero_offset_rad: 0.05, direction: -1, trim_rad: 0.01 }),
    ).toBeCloseTo(-0.34, 9);

    const patched = patchRobotConfigYamlRoundTrip(yaml, {
      ...parsed.config,
      robot: { ...parsed.config.robot, name: "SO-101 Calibrated" },
    });
    expect(patched).toContain("# Bench SO-101 config");
    expect(patched).toContain("design_ref: community/hiyelx/so101-arm@1.0.0");
    expect(patched).toContain("joint: shoulder_pan");
    expect(patched).toContain("zero_offset_rad: 0.25");
  });

  it("rejects bind_to when both joint and mount are set", () => {
    const invalidYaml = `
schema_version: "2"
robot:
  id: bad-bind
  name: Bad Bind
components:
  - id: j1
    category: actuator
    model: sim.servo
    bind_to:
      joint: shoulder_pan
      mount: tool0
`;
    const parsed = validateRobotConfigYaml(invalidYaml);
    expect(parsed.ok).toBe(false);
  });

  it("rejects duplicate bind_to.joint across components", () => {
    const dupYaml = `
schema_version: "2"
robot:
  id: dup-bind
  name: Dup Bind
components:
  - id: m1
    category: actuator
    model: sim.servo
    bind_to:
      joint: shoulder_pan
  - id: m2
    category: actuator
    model: sim.servo
    bind_to:
      joint: shoulder_pan
`;
    const parsed = validateRobotConfigYaml(dupYaml);
    expect(parsed.ok).toBe(false);
  });
});

describe("StudioApiClient fork / publish / scaffold_config RPCs", () => {
  it("validates seedStarterDesigns, forkLibraryDesign, and scaffoldDesignConfig responses", async () => {
    const validCap = "B".repeat(43);
    const fetchMock = vi.fn<typeof fetch>(async (_input, init) => {
      const headers = new Headers(init?.headers);
      expect(headers.get("X-HIYELX-Studio-Capability")).toBe(validCap);
      const body = JSON.parse(String(init?.body ?? "{}")) as { action?: string };

      if (body.action === "seed_starters") {
        return new Response(
          JSON.stringify({
            schema_version: "1",
            action: "seed_starters",
            workspace_id: "ws-lab",
            count: 2,
            designs: [
              {
                ref: "community/hiyelx/so101-arm@1.0.0",
                id: "so101-arm",
                name: "Edu L2 · SO-101 Desktop Arm",
                version: "1.0.0",
                archetype: "arm",
                visibility: "community",
                owner_workspace_id: null,
                author: "hiyelx",
                publisher: "hiyelx",
                tags: ["edu-l2", "verified"],
                license: "Apache-2.0",
                sha256: "aaa111",
              },
              {
                ref: "community/hiyelx/bimanual-starter@1.0.0",
                id: "bimanual-starter",
                name: "Edu L3 · HIYELX Bimanual Dual-Arm",
                version: "1.0.0",
                archetype: "bimanual",
                visibility: "community",
                owner_workspace_id: null,
                author: "hiyelx",
                publisher: "hiyelx",
                tags: ["edu-l3", "verified"],
                license: "Apache-2.0",
                sha256: "bbb222",
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }

      if (body.action === "scaffold_config") {
        return new Response(
          JSON.stringify({
            schema_version: "1",
            action: "scaffold_config",
            design_ref: "community/hiyelx/so101-arm@1.0.0",
            robot_yaml: 'schema_version: "2"\nrobot:\n  id: so101\n  name: SO101\ncomponents: []\n',
            verification: {
              valid: true,
              design_ref: "community/hiyelx/so101-arm@1.0.0",
              bound_joints: ["shoulder_pan"],
              unbound_actuated_joints: [],
              bound_mounts: ["wrist_camera_mount"],
              calibrated_components: ["shoulder_pan"],
              errors: [],
              warnings: [],
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }

      if (body.action === "import_bundle") {
        return new Response(
          JSON.stringify({
            schema_version: "1",
            action: "import_bundle",
            design: {
              ref: "workspace/ws-lab/custom-arm@1.0.0",
              id: "custom-arm",
              name: "Custom Imported Arm",
              version: "1.0.0",
              archetype: "arm",
              visibility: "workspace",
              owner_workspace_id: "ws-lab",
              forked_from: null,
              author: "ws-lab",
              license: "Apache-2.0",
              sha256: "imp12345",
              root_link: "base_link",
              floating_base: false,
              mesh_url_prefix: "/api/v1/library/mesh/workspace/ws-lab/custom-arm/1.0.0",
              kinematic_groups: {
                primary: {
                  joints: ["joint_1"],
                  end_effector_link: "link_1",
                  role: "manipulator",
                },
              },
              mounts: [],
              links: [
                { name: "base_link", visuals: [], has_collision_override: false, mass_kg: 1.0 },
                { name: "link_1", visuals: [], has_collision_override: false, mass_kg: 0.4 },
              ],
              joints: [
                {
                  name: "joint_1",
                  joint_type: "revolute",
                  parent_link: "base_link",
                  child_link: "link_1",
                  origin_xyz: [0, 0, 0.1],
                  origin_rpy: [0, 0, 0],
                  axis_xyz: [0, 0, 1],
                  lower: -1.5,
                  upper: 1.5,
                  max_velocity: 3.0,
                  max_effort: 2.0,
                },
              ],
              default_bindings: { joint_1: "sim.servo" },
            },
            warnings: [],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }

      return new Response("not found", { status: 404 });
    });

    const client = new StudioApiClient({
      origin: "http://127.0.0.1:43124",
      capability: validCap,
      fetchImpl: fetchMock,
    });

    const seeded = await client.seedStarterDesigns("ws-lab");
    expect(seeded.count).toBe(2);

    const imported = await client.importLibraryDesignBundle({
      filename: "custom_arm.zip",
      content_base64: "UEsDBA==",
      workspace_id: "ws-lab",
      target_visibility: "workspace",
      name: "Custom Imported Arm",
    });
    expect(imported.action).toBe("import_bundle");
    expect(imported.design.ref).toBe("workspace/ws-lab/custom-arm@1.0.0");

    const scaf = await client.scaffoldDesignConfig({
      ref: "community/hiyelx/so101-arm@1.0.0",
      backend: "hardware",
      actuator_model: "motor.dynamixel.xl430",
      calibrations: {
        shoulder_pan: { zero_offset_rad: 0.1, direction: -1, trim_rad: 0.0 },
      },
    });
    expect(scaf.verification.valid).toBe(true);
    expect(scaf.design_ref).toBe("community/hiyelx/so101-arm@1.0.0");
  });
});

describe("DesignLibraryPanel (Local / Workspace / Community & Hardware Binding UI)", () => {
  it("lists all 5 @hiyelx Verified Community designs, forks to Workspace, calibrates a joint, and binds valid hiyelx.yaml", async () => {
    const appliedCalls: { yaml: string; ref: string }[] = [];

    render(
      <DesignLibraryPanel
        workspace={MOCK_WORKSPACE}
        onApplyBoundRobotYaml={(yaml, ref) => appliedCalls.push({ yaml, ref })}
        onClose={() => undefined}
      />,
    );

    // Filter to Community scope and verify all 5 curated Ancient Greek Sculpture @hiyelx Verified designs are present
    fireEvent.click(screen.getByRole("tab", { name: /Community/i }));
    expect(screen.getAllByText(/HIYELX Discobolus A6/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/HIYELX Kouros S5/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/HIYELX Laocoon B8/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/HIYELX Nike R2/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/HIYELX Apollo G2/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/@hiyelx · Verified/i).length).toBeGreaterThan(0);

    // Select Kouros S5 (SO-101 compatible desktop arm) and fork into private Workspace scope
    fireEvent.click(screen.getByRole("button", { name: /HIYELX Kouros S5/i }));
    fireEvent.click(screen.getByRole("button", { name: /Fork to Workspace/i }));
    await waitFor(() => {
      expect(screen.getAllByText(/workspace\/ws-lab\/kouros-s5-ws@1\.0\.0/i).length).toBeGreaterThan(0);
    });

    // Switch to hardware mode + real ROBOTIS XL430 HAL driver + invert shoulder_pan direction & set zero offset
    fireEvent.change(screen.getByLabelText(/Binding runtime backend/i), {
      target: { value: "hardware" },
    });
    fireEvent.change(screen.getByLabelText(/Actuator driver preset/i), {
      target: { value: "motor.dynamixel.xl430" },
    });
    fireEvent.change(screen.getByLabelText(/Zero offset for shoulder_pan/i), {
      target: { value: "0.25" },
    });
    fireEvent.click(screen.getByLabelText(/Invert direction for shoulder_pan/i));

    // Apply bound config into machine robot.yaml
    fireEvent.click(screen.getByRole("button", { name: /Bind & Apply to robot\.yaml/i }));

    await waitFor(() => {
      expect(appliedCalls).toHaveLength(1);
    });

    const applied = appliedCalls[0]!;
    expect(applied.ref).toBe("workspace/ws-lab/kouros-s5-ws@1.0.0");
    const validated = validateRobotConfigYaml(applied.yaml);
    expect(validated.ok).toBe(true);
    if (!validated.ok) return;

    expect(validated.config.backend).toBe("hardware");
    expect(validated.config.robot.design_ref).toBe("workspace/ws-lab/kouros-s5-ws@1.0.0");
    const pan = validated.config.components.find((c) => c.id === "shoulder_pan");
    expect(pan?.model).toBe("motor.dynamixel.xl430");
    expect(pan?.bind_to?.joint).toBe("shoulder_pan");
    expect(pan?.calibration?.direction).toBe(-1);
    expect(pan?.calibration?.zero_offset_rad).toBeCloseTo(0.25, 6);
    const cam = validated.config.components.find((c) => c.id === "wrist_camera_mount");
    expect(cam?.bind_to?.mount).toBe("wrist_camera_mount");
  });

  it("keeps advanced calibration collapsed in default sim mode and supports 1-click URDF import", async () => {
    const appliedCalls: { yaml: string; ref: string }[] = [];

    render(
      <DesignLibraryPanel
        workspace={MOCK_WORKSPACE}
        onApplyBoundRobotYaml={(yaml, ref) => appliedCalls.push({ yaml, ref })}
        onClose={() => undefined}
      />,
    );

    // Progressive disclosure: advanced per-joint calibration inputs are hidden by default in sim mode
    expect(screen.queryByLabelText(/Zero offset for shoulder_pan/i)).toBeNull();

    // Open 1-click Import URDF / ZIP drawer
    fireEvent.click(screen.getByRole("button", { name: /Import URDF \/ ZIP/i }));
    fireEvent.change(screen.getByLabelText(/Imported robot display name/i), {
      target: { value: "My Custom 2-DOF Arm" },
    });

    // Reject unsupported file extensions cleanly with an accessible alert
    const badFile = new File(["hello"], "notes.txt", { type: "text/plain" });
    const fileInput = screen.getByLabelText(/Choose URDF or ZIP robot file/i);
    fireEvent.change(fileInput, { target: { files: [badFile] } });
    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toMatch(/\.urdf/i);
    });

    // Import valid standalone .urdf directly in browser offline mode
    const customUrdf = `<?xml version="1.0"?>
<robot name="custom_two_dof">
  <link name="base_link"/>
  <link name="arm_link_1"/>
  <link name="arm_link_2"/>
  <joint name="base_yaw" type="revolute">
    <parent link="base_link"/>
    <child link="arm_link_1"/>
    <origin xyz="0 0 0.08"/>
    <axis xyz="0 0 1"/>
    <limit lower="-1.5" upper="1.5" velocity="3.0" effort="2.0"/>
  </joint>
  <joint name="elbow_pitch" type="revolute">
    <parent link="arm_link_1"/>
    <child link="arm_link_2"/>
    <origin xyz="0 0 0.16"/>
    <axis xyz="0 1 0"/>
    <limit lower="-1.2" upper="1.2" velocity="3.0" effort="1.5"/>
  </joint>
</robot>`;
    const urdfFile = new File([customUrdf], "custom_two_dof.urdf", {
      type: "application/xml",
    });
    fireEvent.change(fileInput, { target: { files: [urdfFile] } });

    await waitFor(() => {
      expect(screen.getAllByText(/My Custom 2-DOF Arm/i).length).toBeGreaterThan(0);
    });
    expect(
      screen.getAllByText(/workspace\/ws-lab\/my-custom-2-dof-arm@1\.0\.0/i).length,
    ).toBeGreaterThan(0);

    // Apply imported robot straight to robot.yaml in 1 click
    fireEvent.click(screen.getByRole("button", { name: /Bind & Apply to robot\.yaml/i }));
    await waitFor(() => {
      expect(appliedCalls).toHaveLength(1);
    });
    const validated = validateRobotConfigYaml(appliedCalls[0]!.yaml);
    expect(validated.ok).toBe(true);
    if (!validated.ok) return;
    expect(validated.config.robot.design_ref).toBe(
      "workspace/ws-lab/my-custom-2-dof-arm@1.0.0",
    );
    expect(validated.config.components.map((c) => c.id)).toEqual(["base_yaw", "elbow_pitch"]);
  });

  it("walks through the 3-step Guided Calibration Wizard and writes calibrated values to robot.yaml", async () => {
    const appliedCalls: { yaml: string; ref: string }[] = [];

    render(
      <DesignLibraryPanel
        workspace={MOCK_WORKSPACE}
        activeDesignRef="community/hiyelx/so101-arm@1.0.0"
        onApplyBoundRobotYaml={(yaml, ref) => appliedCalls.push({ yaml, ref })}
        onClose={() => undefined}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Guided Calibration Wizard/i }));
    expect(screen.getByLabelText("Guided Calibration Wizard")).toBeTruthy();

    // Step 1: Jog shoulder_pan to +15.0 deg (+5 deg x 3), capture zero, nudge fine trim +0.5 deg
    const plusFiveBtn = screen.getByLabelText(/Jog shoulder_pan by \+5 degrees/i);
    fireEvent.click(plusFiveBtn);
    fireEvent.click(plusFiveBtn);
    fireEvent.click(plusFiveBtn);
    fireEvent.click(screen.getByRole("button", { name: /Capture Zero Position/i }));
    fireEvent.click(screen.getByLabelText(/Increase trim for shoulder_pan/i));

    // Advance to Step 2: Direction check
    fireEvent.click(screen.getByRole("button", { name: /Next: Check Direction/i }));
    fireEvent.click(screen.getByRole("button", { name: /Test \+10° Move/i }));
    expect(screen.getByRole("status").textContent).toMatch(/\+25\.5°/);

    // Flip direction (-1): zero anchor stays at +15.5 deg, +10 deg jog now moves to +5.5 deg
    fireEvent.click(screen.getByRole("button", { name: /Moved backwards \(-1\)/i }));
    expect(screen.getByRole("status").textContent).toMatch(/\+5\.5°/);

    // Move to next joint (shoulder_lift), jog -5 deg, capture zero, keep +1 normal
    fireEvent.click(screen.getByRole("button", { name: /Next Joint/i }));
    fireEvent.click(screen.getByLabelText(/Jog shoulder_lift by -5 degrees/i));
    fireEvent.click(screen.getByRole("button", { name: /Capture Zero Position/i }));
    fireEvent.click(screen.getByRole("button", { name: /Next: Check Direction/i }));
    fireEvent.click(screen.getByRole("button", { name: /Yes, moved right \(\+1\)/i }));

    // Step 3: Review & Save to robot.yaml
    fireEvent.click(screen.getByRole("button", { name: /Review & Save/i }));
    expect(screen.getByText(/shared/i)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Save Calibration to robot\.yaml/i }));

    await waitFor(() => {
      expect(appliedCalls).toHaveLength(1);
    });

    const parsed = validateRobotConfigYaml(appliedCalls[0]!.yaml);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const pan = parsed.config.components.find((c) => c.id === "shoulder_pan");
    expect(pan?.calibration?.direction).toBe(-1);
    expect(pan?.calibration?.zero_offset_rad).toBeCloseTo((15 * Math.PI) / 180, 3);
    expect(pan?.calibration?.trim_rad).toBeCloseTo((0.5 * Math.PI) / 180, 3);

    const lift = parsed.config.components.find((c) => c.id === "shoulder_lift");
    expect(lift?.calibration?.direction).toBe(1);
    expect(lift?.calibration?.zero_offset_rad).toBeCloseTo((-5 * Math.PI) / 180, 3);
    expect(lift?.calibration?.trim_rad).toBeCloseTo(0, 6);
  });

  it("pre-populates existing robot.yaml calibrations into the wizard and resets cleanly", async () => {
    const appliedCalls: { yaml: string; ref: string }[] = [];
    const existing = validateRobotConfigYaml(`
schema_version: "2"
backend: hardware
physics_engine: mujoco
robot:
  id: bench-so101
  name: Bench SO-101
  design_ref: community/hiyelx/so101-arm@1.0.0
components:
  - id: motor_pan
    category: actuator
    model: motor.dynamixel.xl430
    bind_to:
      joint: shoulder_pan
    calibration:
      zero_offset_rad: 0.2618
      direction: -1
      trim_rad: 0.0
`);
    expect(existing.ok).toBe(true);
    if (!existing.ok) return;

    render(
      <DesignLibraryPanel
        workspace={MOCK_WORKSPACE}
        activeDesignRef="community/hiyelx/so101-arm@1.0.0"
        currentRobotConfig={existing.config}
        onApplyBoundRobotYaml={(yaml, ref) => appliedCalls.push({ yaml, ref })}
        onClose={() => undefined}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Guided Calibration Wizard/i }));
    // Pre-populated zero_offset_rad (0.2618 rad = +15.0 deg) is immediately visible
    expect(screen.getByText(/Saved zero: \+15\.0°/i)).toBeTruthy();

    // Jump to Step 3 -> Reset -> Save restores default zero/+1
    fireEvent.click(screen.getByRole("button", { name: /3\. Save/i }));
    fireEvent.click(screen.getByRole("button", { name: /^Reset$/i }));
    fireEvent.click(screen.getByRole("button", { name: /Save Calibration to robot\.yaml/i }));

    await waitFor(() => {
      expect(appliedCalls).toHaveLength(1);
    });
    const resetCfg = validateRobotConfigYaml(appliedCalls[0]!.yaml);
    expect(resetCfg.ok).toBe(true);
    if (!resetCfg.ok) return;
    const pan = resetCfg.config.components.find((c) => c.id === "shoulder_pan");
    expect(pan?.calibration?.direction).toBe(1);
    expect(pan?.calibration?.zero_offset_rad).toBeCloseTo(0, 6);
  });
});
