import { describe, expect, it } from "vitest";
import { validateRobotConfigYaml } from "@hiyelx/config-engine";
import { createStarterProjectSnapshot } from "@hiyelx/project-engine";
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
});
