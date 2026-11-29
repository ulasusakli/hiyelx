import { describe, expect, it } from "vitest";
import { validateRobotConfigYaml } from "@hiyelx/config-engine";
import { parseRobotGraphYaml, validateDependencyDag } from "@hiyelx/graph-engine";
import {
  analyzePose,
  buildKinematicChainFromRobotConfig,
  getDefaultJointPositions,
} from "@hiyelx/kinematics-engine";
import {
  createStarterProjectSnapshot,
  createV1ProjectSnapshot,
} from "@hiyelx/project-engine";
import { createDefaultProjectLibrary } from "../../features/projects/projectLibrary.ts";
import {
  ASSISTED_SETUP_RECIPES,
  HIYELX_COMPONENT_PROFILES,
  HIYELX_ROBOT_TEMPLATES,
  buildAuthLoginUrl,
  buildZeroTouchDefaultsJson,
  canPerformAction,
  compileMachineToJsonV3,
  compileMachineToYamlV3,
  createCanonicalWorkspaceBundle,
  createDefaultWorkspacePlatformState,
  createFirstRunSetupBundle,
  createGoogleAuthSession,
  createLocalDeveloperSession,
  createMachineRecord,
  evaluateEffectiveRole,
  findMachineByProjectId,
  findRobotTemplate,
  generateMachinePythonSdkCode,
  generatePersonalApiKey,
  getLocationPath,
  promoteFragmentTag,
  registerEmailAccount,
  signInEmailAccount,
} from "@hiyelx/workspace-engine";

describe("@hiyelx/workspace-engine", () => {
  it("supports Google OAuth + Email registration/sign-in and single-owner Pre-Seed workspaces with flat team locations", () => {
    const googleSession = createGoogleAuthSession({
      fullName: "Ulas Usakli",
      email: "ulas@hiyelx.com",
    });
    expect(googleSession.authenticated).toBe(true);
    expect(googleSession.profile?.authProvider).toBe("google");

    const reg = registerEmailAccount({
      fullName: "Ada Robotics",
      email: "ada@hiyelx.com",
      password: "secure-password-123",
      roleTitle: "Controls Engineer",
      existingAccounts: [],
    });
    expect(reg.ok).toBe(true);
    if (!reg.ok) return;
    expect(reg.session.profile?.authProvider).toBe("email");

    // Duplicate email rejected cleanly
    const dup = registerEmailAccount({
      fullName: "Ada Duplicate",
      email: "ada@hiyelx.com",
      password: "another-password-123",
      existingAccounts: [reg.account],
    });
    expect(dup.ok).toBe(false);

    // Wrong password rejected; correct password succeeds
    const badLogin = signInEmailAccount({
      email: "ada@hiyelx.com",
      password: "wrong-password",
      existingAccounts: [reg.account],
    });
    expect(badLogin.ok).toBe(false);

    const goodLogin = signInEmailAccount({
      email: "ada@hiyelx.com",
      password: "secure-password-123",
      existingAccounts: [reg.account],
    });
    expect(goodLogin.ok).toBe(true);

    // Every newly created workspace gets the exact same canonical blueprint (Flat Teams + Fragments + 1/1 Owner + Billing)
    const owner = createLocalDeveloperSession().profile!;
    const bundle = createCanonicalWorkspaceBundle({
      name: "Anatolia Plant",
      dataRegion: "local-only",
      planTier: "local",
      locationTemplate: "factory-floor",
      owner,
    });
    expect(bundle.workspace.seatLimit).toBe(1);
    expect(bundle.workspace.invitePolicy).toBe("post_seed_locked");
    expect(bundle.workspace.members).toHaveLength(1);
    expect(bundle.workspace.billing.monthlyUsd).toBe(0);
    expect(bundle.locations).toHaveLength(3);
    expect(bundle.locations.every((loc) => loc.parentId === null && loc.depth === 1)).toBe(true);
    expect(bundle.fragments.length).toBe(3);

    // First-Run Onboarding creates Workspace + Flat Location (Team) + bespoke Machine (no template forced)
    const firstRun = createFirstRunSetupBundle({
      workspaceName: "Kocaeli Robotics",
      dataRegion: "local-only",
      locationName: "Assembly Team",
      locationDescription: "Line 1 cells",
      machineName: "Bespoke Arm 01",
      primaryProjectId: "bespoke-arm-01",
      owner,
      existingMachines: {},
    });
    expect(firstRun.workspace.name).toBe("Kocaeli Robotics");
    expect(firstRun.location.name).toBe("Assembly Team");
    expect(firstRun.location.parentId).toBeNull();
    expect(firstRun.location.depth).toBe(1);
    expect(firstRun.location.description).toBe("Line 1 cells");
    expect(firstRun.machine.archetype).toBe("custom");
    expect(firstRun.machine.locationId).toBe(firstRun.location.id);
  });

  it("enforces flat Location (Team) hierarchy, Builder folders, Component Registry profiles, and RBAC", () => {
    const state = createDefaultWorkspacePlatformState({
      mode: "local",
      authOrigin: "https://auth.hiyelx.com",
      appOrigin: "https://app.hiyelx.com",
    });
    const ws = state.workspaces[0]!;
    expect(ws.name).toBe("HIYELX Local Workspace");
    expect(ws.seatLimit).toBe(1);
    expect(ws.members).toHaveLength(1);

    // Zero sub-locations: every Location is a flat top-level Team
    expect(state.locations).toHaveLength(3);
    expect(state.locations.every((loc) => loc.parentId === null && loc.depth === 1)).toBe(true);

    const prodId = `${ws.id}-loc-prod`;
    const path = getLocationPath(prodId, state.locations);
    expect(path.map((l) => l.name)).toEqual(["Assembly Robotics Team"]);

    // Single Owner holds full workspace permissions across all teams
    const ownerRole = evaluateEffectiveRole("usr-local-owner", ws, prodId, state.locations);
    expect(ownerRole).toBe("workspace_owner");
    expect(canPerformAction(ownerRole, "promote_stable")).toBe(true);
    expect(canPerformAction(ownerRole, "manage_workspace")).toBe(true);

    // First-class Machine with seeded Builder Folders
    const apexMachine = findMachineByProjectId("assembly-arm-6dof", state.machines);
    expect(apexMachine?.id).toBe("machine-apex-cell-04");
    expect(apexMachine?.locationId).toBe(prodId);
    expect(apexMachine?.folders?.map((f) => f.name)).toEqual([
      "Arm Actuators",
      "Safety & Perception",
    ]);

    // Component Registry Profiles cover HIYELX Official, Simulation, and Community tiers
    expect(HIYELX_COMPONENT_PROFILES.some((p) => p.sourceTier === "hiyelx_official")).toBe(true);
    expect(HIYELX_COMPONENT_PROFILES.some((p) => p.sourceTier === "simulation")).toBe(true);
    expect(HIYELX_COMPONENT_PROFILES.some((p) => p.sourceTier === "community")).toBe(true);

    const ur5e = HIYELX_COMPONENT_PROFILES.find((p) => p.model === "arm.hiyelx.ur5e")!;
    expect(ur5e.publisher).toBe("HIYELX Core Team");
    expect(ur5e.publishedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(ur5e.version).toBe("1.0.0");
    expect(ur5e.contents.length).toBeGreaterThanOrEqual(3);
    expect(ur5e.defaultSettings).toEqual({
      "arm-model": "ur5e",
      "simulate-time": true,
      speed: 1.5,
    });

    // Creating a new bespoke Machine initializes Main Part
    const createdMachine = createMachineRecord({
      machineName: "Welding Cell #05",
      workspaceId: ws.id,
      locationId: prodId,
      archetype: "custom",
      primaryProjectId: "welding-cell-05",
      existingMachines: state.machines,
    });
    expect(createdMachine.parts[0]?.role).toBe("main");
    expect(createdMachine.locationId).toBe(prodId);
  });

  it("blocks unverified fragment promotion fail-closed and allows verified promotion", () => {
    const state = createDefaultWorkspacePlatformState();
    const armFragment = state.fragments.find((f) => f.ref.endsWith("/apex-6dof-arm"))!;

    const blocked = promoteFragmentTag({
      fragment: armFragment,
      targetTag: "stable",
      targetRevision: "rev-3",
      actor: "Ulas Usakli",
      machines: state.machines,
      requirePreflight: true,
    });
    expect(blocked.ok).toBe(false);
    expect(blocked.auditEntry.status).toBe("blocked_preflight");
    expect(blocked.auditEntry.reason).toContain("3D Simulation verification");

    const promoted = promoteFragmentTag({
      fragment: armFragment,
      targetTag: "stable",
      targetRevision: "rev-2",
      actor: "Ulas Usakli",
      machines: state.machines,
      requirePreflight: true,
    });
    expect(promoted.ok).toBe(true);
    expect(promoted.fragment.tags.stable).toBe("rev-2");
    expect(promoted.auditEntry.affectedMachineIds).toContain("machine-apex-cell-04");
  });

  it("compiles Multi-Part hiyelx.yaml v3, Google OIDC URL, API key, and Zero-Touch defaults", () => {
    const state = createDefaultWorkspacePlatformState();
    const ws = state.workspaces[0]!;
    const rover = createStarterProjectSnapshot(
      "canonical-mock-rover",
      "assembly-arm-6dof",
      "Assembly Arm 6-DOF",
    );
    const parsed = validateRobotConfigYaml(rover.robotYaml);
    expect(parsed.ok).toBe(true);

    const yamlV3 = compileMachineToYamlV3({
      robotConfig: parsed.ok ? parsed.config : null,
      projectId: "assembly-arm-6dof",
      projectName: "Assembly Arm 6-DOF",
      machine: state.machines["machine-apex-cell-04"]!,
      workspace: ws,
      locations: state.locations,
    });
    expect(yamlV3).toContain('schema_version: "3"');
    expect(yamlV3).toContain("workspace: hiyelx-robotics");
    expect(yamlV3).toContain("machine_id: apex-cell-04");
    expect(yamlV3).toContain("role: sub_part");
    expect(yamlV3).toContain("role: remote_part");
    expect(yamlV3).toContain("triggers:");
    expect(yamlV3).toContain("jobs:");

    const jsonV3 = compileMachineToJsonV3({
      robotConfig: parsed.ok ? parsed.config : null,
      projectId: "assembly-arm-6dof",
      projectName: "Assembly Arm 6-DOF",
      machine: state.machines["machine-apex-cell-04"]!,
      workspace: ws,
      locations: state.locations,
    });
    const parsedJson = JSON.parse(jsonV3) as {
      schema_version: string;
      parts: { triggers?: unknown[] }[];
    };
    expect(parsedJson.schema_version).toBe("3");
    expect(parsedJson.parts[0]?.triggers?.length).toBeGreaterThanOrEqual(1);

    const sdk = generateMachinePythonSdkCode({
      machine: state.machines["machine-apex-cell-04"]!,
      projectName: "Assembly Arm 6-DOF",
      robotConfig: parsed.ok ? parsed.config : null,
      workspaceSlug: ws.slug,
    });
    expect(sdk).toContain("HiyelxMotionService");
    expect(sdk).toContain("RuntimeManager");
    expect(ASSISTED_SETUP_RECIPES.length).toBeGreaterThanOrEqual(3);

    const loginUrl = buildAuthLoginUrl({
      returnPath: "/w/hiyelx-robotics",
      providerHint: "google",
    });
    expect(loginUrl).toContain("https://auth.hiyelx.com/authorize");
    expect(loginUrl).toContain("connection=google");
    expect(loginUrl).toContain("code_challenge_method=S256");

    const key = generatePersonalApiKey("CI Runner", ["read:fleet", "deploy:staging"]);
    expect(key.secretOnce.startsWith("hiyelx_pat_")).toBe(true);

    const defaultsRaw = buildZeroTouchDefaultsJson({
      workspaceSlug: "hiyelx-robotics",
      locationPath: ["assembly-robotics-team"],
      rolloutTag: "stable",
      defaultFragmentRef: "hiyelx-robotics/apex-6dof-arm",
    });
    const defaultsObj = JSON.parse(defaultsRaw) as {
      offline_local_first: boolean;
      workspace: string;
    };
    expect(defaultsObj.offline_local_first).toBe(true);
    expect(defaultsObj.workspace).toBe("hiyelx-robotics");
  });

  it("provides unique-ID Community/Official Robot Templates with HIYELX Robotics simulation branding and persisted favorites", () => {
    expect(HIYELX_ROBOT_TEMPLATES.length).toBeGreaterThanOrEqual(8);
    const ids = new Set(HIYELX_ROBOT_TEMPLATES.map((t) => t.id));
    expect(ids.size).toBe(HIYELX_ROBOT_TEMPLATES.length);

    // Every template simulation display name is strictly HIYELX Robotics branded
    for (const tpl of HIYELX_ROBOT_TEMPLATES) {
      expect(tpl.simDisplayName).toMatch(/^HIYELX Robotics/);
      expect(tpl.components.length).toBeGreaterThanOrEqual(3);
    }

    const abb = findRobotTemplate("tpl-abb-irb120-6dof");
    expect(abb).not.toBeNull();
    expect(abb?.sourceTier).toBe("community");
    expect(abb?.components.some((c) => c.model === "arm.abb.irb120")).toBe(true);
    expect(abb?.simDisplayName).not.toMatch(/ABB|KUKA|FANUC/i);

    const state = createDefaultWorkspacePlatformState();
    expect(state.favoriteTemplateIds).toContain("tpl-hiyelx-apex-6dof");
    expect(state.favoriteTemplateIds).toContain("env-tpl-conveyor-pick");
  });

  it("audits all 4 seeded template machines in HIYELX Local Workspace for valid YAML/DAG, zero dangling folder/trigger refs, and exact kinematics parity", () => {
    const state = createDefaultWorkspacePlatformState({
      mode: "local",
      authOrigin: "https://auth.hiyelx.com",
      appOrigin: "https://app.hiyelx.com",
    });
    const library = createDefaultProjectLibrary();
    const projectById = new Map(library.map((p) => [p.id, p]));
    const machines = Object.values(state.machines);
    expect(machines).toHaveLength(4);

    for (const machine of machines) {
      const proj = projectById.get(machine.projectId);
      expect(proj, `Missing project for ${machine.id}`).toBeDefined();
      if (!proj) continue;

      const parsed = validateRobotConfigYaml(proj.robotYaml);
      expect(parsed.ok, `Invalid robotYaml for ${machine.id}`).toBe(true);
      if (!parsed.ok) continue;

      expect(parsed.config.backend).toBe("sim");
      expect(parsed.config.physics_engine).toBe("kinematic");

      const graph = parseRobotGraphYaml(proj.graphYaml);
      expect(validateDependencyDag(graph).ok).toBe(true);

      const compIds = new Set(parsed.config.components.map((c) => c.id));
      expect(machine.folders?.length ?? 0).toBeGreaterThanOrEqual(2);
      const folderIds = new Set((machine.folders ?? []).map((f) => f.id));

      // Every component in robot.yaml is organized cleanly into a real folder (zero empty/orphan refs)
      for (const compId of compIds) {
        const assignedFolder = machine.componentFolders?.[compId];
        expect(assignedFolder, `Unassigned folder for ${machine.id}:${compId}`).toBeDefined();
        expect(folderIds.has(assignedFolder!)).toBe(true);
      }
      for (const mappedId of Object.keys(machine.componentFolders ?? {})) {
        expect(compIds.has(mappedId), `Stale folder ref ${mappedId} on ${machine.id}`).toBe(true);
      }

      // Main part has services, triggers, and jobs with zero dangling sourceComponent references
      const mainPart = machine.parts.find((p) => p.role === "main");
      expect(mainPart).toBeDefined();
      expect(mainPart?.services?.length ?? 0).toBeGreaterThanOrEqual(2);
      expect(mainPart?.triggers?.length ?? 0).toBeGreaterThanOrEqual(1);
      expect(mainPart?.jobs?.length ?? 0).toBeGreaterThanOrEqual(1);
      for (const trig of mainPart?.triggers ?? []) {
        if (trig.sourceComponent) {
          expect(
            compIds.has(trig.sourceComponent),
            `Broken trigger sourceComponent ${trig.sourceComponent} on ${machine.id}`,
          ).toBe(true);
        }
      }
      for (const svc of mainPart?.services ?? []) {
        for (const dep of svc.dependsOn) {
          expect(
            compIds.has(dep),
            `Broken service dep ${dep} on ${machine.id}`,
          ).toBe(true);
        }
      }
    }

    // 1. 6-DOF Assembly Arm: floor-safe limits, tool_gripper depends on joint_6, exact URDF origins & non-singular ready pose
    const arm6Parsed = validateRobotConfigYaml(projectById.get("assembly-arm-6dof")!.robotYaml);
    expect(arm6Parsed.ok).toBe(true);
    if (arm6Parsed.ok) {
      const gripper6 = arm6Parsed.config.components.find((c) => c.id === "tool_gripper");
      expect(gripper6?.depends_on).toEqual(["joint_6"]);
      const chain6 = buildKinematicChainFromRobotConfig(arm6Parsed.config);
      expect(chain6).not.toBeNull();
      if (chain6) {
        expect(chain6.joints[0]?.originXyz).toEqual([0, 0, 0.135]);
        expect(chain6.joints[1]?.originXyz).toEqual([0, 0.052, 0.065]);
        expect(chain6.toolOffsetXyz).toEqual([0, 0, 0.075]);
        const diag6 = analyzePose(chain6, getDefaultJointPositions(chain6));
        expect(diag6.manipulability).toBeGreaterThan(0.001);
        expect(diag6.clearance.colliding).toBe(false);
        expect(diag6.minLimitMarginRad).toBeGreaterThan(0.5);
      }
    }

    // 2. 4-DOF Pilot Arm: exact 4-DOF URDF origins & healthy ready-pose limit margins
    const arm4Parsed = validateRobotConfigYaml(projectById.get("lab-manipulator-4dof")!.robotYaml);
    expect(arm4Parsed.ok).toBe(true);
    if (arm4Parsed.ok) {
      const chain4 = buildKinematicChainFromRobotConfig(arm4Parsed.config);
      expect(chain4).not.toBeNull();
      if (chain4) {
        expect(chain4.joints[0]?.originXyz).toEqual([0, 0, 0.095]);
        expect(chain4.joints[2]?.originXyz).toEqual([0, -0.026, 0.195]);
        expect(chain4.toolOffsetXyz).toEqual([0, 0, 0.068]);
        const diag4 = analyzePose(chain4, getDefaultJointPositions(chain4));
        expect(diag4.manipulability).toBeGreaterThan(0.001);
        expect(diag4.clearance.colliding).toBe(false);
        expect(diag4.minLimitMarginRad).toBeGreaterThan(0.25);
      }
    }

    // 3. 2-Axis Optical Gimbal: includes inspection_cam & builds symmetric zero-lateral-offset gimbal chain
    const gimbalParsed = validateRobotConfigYaml(projectById.get("optical-gimbal-2axis")!.robotYaml);
    expect(gimbalParsed.ok).toBe(true);
    if (gimbalParsed.ok) {
      expect(gimbalParsed.config.components.some((c) => c.id === "inspection_cam")).toBe(true);
      const chainG = buildKinematicChainFromRobotConfig(gimbalParsed.config);
      expect(chainG).not.toBeNull();
      if (chainG) {
        expect(chainG.joints).toHaveLength(2);
        expect(chainG.gripper).toBeNull();
        expect(chainG.joints.every((j) => j.originXyz[1] === 0)).toBe(true);
        expect(chainG.toolOffsetXyz).toEqual([0, 0, 0.055]);
      }
    }

    // 4. Differential-drive wheeled base must NOT turn into a broken vertical 2-joint stick arm
    const diffDrive = createV1ProjectSnapshot({
      template: "diff-drive",
      projectId: "amr-diff-test",
      projectName: "AMR Diff Test",
      physicsEngine: "kinematic",
    });
    const diffParsed = validateRobotConfigYaml(diffDrive.robotYaml);
    expect(diffParsed.ok).toBe(true);
    if (diffParsed.ok) {
      expect(buildKinematicChainFromRobotConfig(diffParsed.config)).toBeNull();
    }
  });
});
