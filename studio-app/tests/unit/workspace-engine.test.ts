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
import {
  createDefaultProjectLibrary,
  createDemoProjectLibrary,
} from "../../features/projects/projectLibrary.ts";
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
  createDemoWorkspacePlatformState,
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

  it("starts fresh workspaces clean with 0 pre-seeded phantom machines and 1 default Core Robotics Team", () => {
    const fresh = createDefaultWorkspacePlatformState({
      mode: "local",
      authOrigin: "https://auth.hiyelx.com",
      appOrigin: "https://app.hiyelx.com",
    });
    expect(Object.keys(fresh.machines)).toHaveLength(0);
    expect(fresh.locations).toHaveLength(1);
    expect(fresh.locations[0]?.name).toBe("Core Robotics Team");
    expect(createDefaultProjectLibrary()).toHaveLength(0);
  });

  it("enforces flat Location (Team) hierarchy, Builder folders, Component Registry profiles, and RBAC", () => {
    const state = createDemoWorkspacePlatformState({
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

    // First-class Machine with seeded Builder Folders (HIYELX Discobolus A6)
    const discobolusMachine = findMachineByProjectId("hiyelx-discobolus-a6", state.machines);
    expect(discobolusMachine?.id).toBe("machine-discobolus-a6");
    expect(discobolusMachine?.locationId).toBe(prodId);
    expect(discobolusMachine?.folders?.map((f) => f.name)).toEqual([
      "6-DOF Arm Actuators",
      "Vision & Inertial Sensors",
    ]);

    // Curated Component Registry Profiles are published in Community as @hiyelx Verified real HAL models
    expect(HIYELX_COMPONENT_PROFILES.length).toBe(10);
    expect(
      HIYELX_COMPONENT_PROFILES.every(
        (p) => p.visibility === "community" && p.publisher === "hiyelx" && p.verified,
      ),
    ).toBe(true);
    // Internal CI stub (mock.motor) is flagged internalStub so default Registry stays professional
    const mockStub = HIYELX_COMPONENT_PROFILES.find((p) => p.model === "mock.motor");
    expect(mockStub?.internalStub).toBe(true);
    const visibleProfiles = HIYELX_COMPONENT_PROFILES.filter((p) => !p.internalStub);
    expect(visibleProfiles).toHaveLength(9);
    expect(visibleProfiles.every((p) => Boolean(p.partNumber))).toBe(true);
    expect(
      HIYELX_COMPONENT_PROFILES.some((p) => /^arm\.(abb|kuka|fanuc|hiyelx)\./.test(p.model)),
    ).toBe(false);

    const servo = HIYELX_COMPONENT_PROFILES.find((p) => p.model === "sim.servo")!;
    expect(servo.publisher).toBe("hiyelx");
    expect(servo.verified).toBe(true);
    expect(servo.partNumber).toBe("HX-ACT-HDS100");
    expect(servo.publishedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(servo.version).toBe("1.0.0");
    expect(servo.contents.length).toBeGreaterThanOrEqual(2);
    expect(servo.defaultSettings).toEqual({
      min_angle_deg: -150,
      max_angle_deg: 150,
      max_speed_deg_per_s: 220,
      max_torque_nm: 3.5,
    });
    expect(
      HIYELX_COMPONENT_PROFILES.some((p) => p.model === "motor.dynamixel.xl430"),
    ).toBe(true);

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
    const state = createDemoWorkspacePlatformState();
    const armFragment = state.fragments.find((f) => f.ref.endsWith("/discobolus-a6-arm"))!;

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
    expect(promoted.auditEntry.affectedMachineIds).toContain("machine-discobolus-a6");
  });

  it("compiles Multi-Part hiyelx.yaml v3, Google OIDC URL, API key, and Zero-Touch defaults", () => {
    const state = createDemoWorkspacePlatformState();
    const ws = state.workspaces[0]!;
    const rover = createStarterProjectSnapshot(
      "canonical-mock-rover",
      "hiyelx-discobolus-a6",
      "HIYELX Discobolus A6",
    );
    const parsed = validateRobotConfigYaml(rover.robotYaml);
    expect(parsed.ok).toBe(true);

    const yamlV3 = compileMachineToYamlV3({
      robotConfig: parsed.ok ? parsed.config : null,
      projectId: "hiyelx-discobolus-a6",
      projectName: "HIYELX Discobolus A6",
      machine: state.machines["machine-discobolus-a6"]!,
      workspace: ws,
      locations: state.locations,
    });
    expect(yamlV3).toContain('schema_version: "3"');
    expect(yamlV3).toContain("workspace: hiyelx-robotics");
    expect(yamlV3).toContain("machine_id: discobolus-a6");
    expect(yamlV3).toContain("role: sub_part");
    expect(yamlV3).toContain("role: remote_part");
    expect(yamlV3).toContain("triggers:");
    expect(yamlV3).toContain("jobs:");

    const jsonV3 = compileMachineToJsonV3({
      robotConfig: parsed.ok ? parsed.config : null,
      projectId: "hiyelx-discobolus-a6",
      projectName: "HIYELX Discobolus A6",
      machine: state.machines["machine-discobolus-a6"]!,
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
      machine: state.machines["machine-discobolus-a6"]!,
      projectName: "HIYELX Discobolus A6",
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
      defaultFragmentRef: "hiyelx-robotics/discobolus-a6-arm",
    });
    const defaultsObj = JSON.parse(defaultsRaw) as {
      offline_local_first: boolean;
      workspace: string;
    };
    expect(defaultsObj.offline_local_first).toBe(true);
    expect(defaultsObj.workspace).toBe("hiyelx-robotics");
  });

  it("provides unique-ID @hiyelx Verified Community Sculpture Robot Templates bound to canonical URDF designRefs and persisted favorites", () => {
    // 5 curated Ancient Greek Sculpture @hiyelx Verified designs + 1 Blank Machine
    expect(HIYELX_ROBOT_TEMPLATES).toHaveLength(6);
    const ids = new Set(HIYELX_ROBOT_TEMPLATES.map((t) => t.id));
    expect(ids.size).toBe(HIYELX_ROBOT_TEMPLATES.length);

    // Every template uses clean HIYELX branding (zero fake OEM leaks)
    for (const tpl of HIYELX_ROBOT_TEMPLATES) {
      expect(tpl.simDisplayName).toMatch(/^HIYELX /);
      expect(tpl.simDisplayName).not.toMatch(/ABB|KUKA|FANUC/i);
      if (tpl.id === "tpl-hiyelx-empty-machine") {
        expect(tpl.visibility).toBe("local");
        expect(tpl.designRef).toBeNull();
        expect(tpl.components).toHaveLength(0);
      } else {
        expect(tpl.visibility).toBe("community");
        expect(tpl.publisher).toBe("hiyelx");
        expect(tpl.verified).toBe(true);
        expect(tpl.designRef).toMatch(/^community\/hiyelx\/[a-z0-9-]+@1\.0\.0$/);
        expect(tpl.components.length).toBeGreaterThanOrEqual(3);
        const actuators = tpl.components.filter((c) => c.category === "actuator");
        expect(actuators.length).toBeGreaterThanOrEqual(2);
        expect(actuators.every((c) => Boolean(c.bindTo))).toBe(true);
      }
    }

    // Both new canonical IDs and legacy template IDs resolve cleanly
    const kouros = findRobotTemplate("tpl-hiyelx-kouros-s5");
    expect(kouros).not.toBeNull();
    expect(kouros?.designRef).toBe("community/hiyelx/kouros-s5@1.0.0");
    expect(kouros?.curriculumTrack).toBe("edu_l2");
    expect(findRobotTemplate("tpl-hiyelx-so101-arm")?.id).toBe("tpl-hiyelx-kouros-s5");

    const lagari = findRobotTemplate("tpl-hiyelx-lagari-r2");
    expect(lagari).not.toBeNull();
    expect(lagari?.designRef).toBe("community/hiyelx/lagari-r2@1.0.0");
    expect(lagari?.mechanicalSpecs?.maxSpeedMps).toBe(1.5);
    expect(findRobotTemplate("tpl-hiyelx-nike-r2")?.id).toBe("tpl-hiyelx-lagari-r2");
    expect(findRobotTemplate("tpl-hiyelx-rover-diff")?.id).toBe("tpl-hiyelx-lagari-r2");

    const hera = findRobotTemplate("tpl-hiyelx-hera-m6");
    expect(hera).not.toBeNull();
    expect(hera?.designRef).toBe("community/hiyelx/hera-m6@1.0.0");
    expect(hera?.mechanicalSpecs?.reachMm).toBe(750);
    expect(hera?.mechanicalSpecs?.maxSpeedMps).toBe(1.2);

    const state = createDemoWorkspacePlatformState();
    expect(state.favoriteTemplateIds).toContain("tpl-hiyelx-discobolus-a6");
    expect(state.favoriteTemplateIds).toContain("tpl-hiyelx-kouros-s5");
    expect(state.favoriteTemplateIds).toContain("env-tpl-industrial-sort");
  });

  it("audits all 5 demo Ancient Greek Sculpture machines for valid YAML/DAG, zero dangling folder/trigger refs, and exact kinematics parity", () => {
    const state = createDemoWorkspacePlatformState({
      mode: "local",
      authOrigin: "https://auth.hiyelx.com",
      appOrigin: "https://app.hiyelx.com",
    });
    const library = createDemoProjectLibrary();
    const projectById = new Map(library.map((p) => [p.id, p]));
    const machines = Object.values(state.machines);
    expect(machines).toHaveLength(5);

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

    // 1. HIYELX Discobolus A6: 6-DOF spherical wrist industrial arm + ISO-9409 tool0
    const discParsed = validateRobotConfigYaml(projectById.get("hiyelx-discobolus-a6")!.robotYaml);
    expect(discParsed.ok).toBe(true);
    if (discParsed.ok) {
      const chain6 = buildKinematicChainFromRobotConfig(discParsed.config);
      expect(chain6).not.toBeNull();
      if (chain6) {
        expect(chain6.joints).toHaveLength(6);
        expect(chain6.archetype).toBe("arm");
        const diag6 = analyzePose(chain6, getDefaultJointPositions(chain6));
        expect(diag6.manipulability).toBeGreaterThan(0.001);
        expect(diag6.clearance.colliding).toBe(false);
        expect(diag6.minLimitMarginRad).toBeGreaterThan(0.5);
      }
    }

    // 2. HIYELX Kouros S5: 5-DOF SO-101/LeRobot desktop arm + parallel gripper
    const kourosParsed = validateRobotConfigYaml(projectById.get("hiyelx-kouros-s5")!.robotYaml);
    expect(kourosParsed.ok).toBe(true);
    if (kourosParsed.ok) {
      const chain5 = buildKinematicChainFromRobotConfig(kourosParsed.config);
      expect(chain5).not.toBeNull();
      if (chain5) {
        expect(chain5.joints).toHaveLength(5);
        expect(chain5.gripper).not.toBeNull();
        const diag5 = analyzePose(chain5, getDefaultJointPositions(chain5));
        expect(diag5.manipulability).toBeGreaterThan(0.0005);
        expect(diag5.clearance.colliding).toBe(false);
      }
    }

    // 3. HIYELX Hera M6: Mobile Manipulator (6-DOF arm mounted on industrial AMR chassis)
    const heraParsed = validateRobotConfigYaml(projectById.get("hiyelx-hera-m6")!.robotYaml);
    expect(heraParsed.ok).toBe(true);
    if (heraParsed.ok) {
      expect(heraParsed.config.components.some((c) => c.id === "lidar_sensor")).toBe(true);
      expect(heraParsed.config.components.some((c) => c.id === "wrist_camera")).toBe(true);
      const chainM = buildKinematicChainFromRobotConfig(heraParsed.config);
      expect(chainM).not.toBeNull();
      if (chainM) {
        expect(chainM.joints).toHaveLength(6);
        expect(chainM.archetype).toBe("mobile_manipulator");
        expect(chainM.mobileBase).not.toBeNull();
        expect(chainM.gripper).not.toBeNull();
      }
    }

    // 4. HIYELX Lagari R2: industrial 2-wheel differential-drive AMR chain (archetype="amr_diff", mobileBase defined)
    const lagariParsed = validateRobotConfigYaml(projectById.get("hiyelx-lagari-r2")!.robotYaml);
    expect(lagariParsed.ok).toBe(true);
    if (lagariParsed.ok) {
      const chainR = buildKinematicChainFromRobotConfig(lagariParsed.config);
      expect(chainR).not.toBeNull();
      expect(chainR?.archetype).toBe("amr_diff");
      expect(chainR?.mobileBase).not.toBeNull();
      expect(chainR?.joints).toHaveLength(2);
    }

    // 5. Standalone diff-drive template also resolves to real amr_diff chain (never a stick arm!)
    const diffDrive = createV1ProjectSnapshot({
      template: "diff-drive",
      projectId: "amr-diff-test",
      projectName: "AMR Diff Test",
      physicsEngine: "kinematic",
    });
    const diffParsed = validateRobotConfigYaml(diffDrive.robotYaml);
    expect(diffParsed.ok).toBe(true);
    if (diffParsed.ok) {
      const diffChain = buildKinematicChainFromRobotConfig(diffParsed.config);
      expect(diffChain?.archetype).toBe("amr_diff");
      expect(diffChain?.mobileBase).not.toBeNull();
    }
  });
});
