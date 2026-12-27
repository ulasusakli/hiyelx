import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  SupabaseControlPlane,
  addOrUpdateWorkspaceMember,
  canUserAccessMachine,
  createDefaultWorkspacePlatformState,
  evaluatePasswordRules,
  getVisibleMachinesForUser,
  getVisibleTeamsForUser,
  normalizeSupabaseProjectUrl,
  removeWorkspaceMember,
  resolveStudioRuntimeEnv,
  sanitizeCommunityFiles,
  saveWorkspacePlatformState,
  validateUsername,
  type MachineFleetRecord,
} from "@hiyelx/workspace-engine";
import { StudioApp } from "../../apps/desktop/src/app/StudioApp.tsx";
import {
  parseStudioLocation,
  shouldShowLandingAtRoot,
} from "../../features/routing/studioRouter.ts";
import { useStudioUiStore } from "../../features/shell/uiStore.ts";
import { seedDemoWorkspaceInStorage } from "../helpers/seedDemoWorkspace.ts";

beforeEach(() => {
  window.localStorage.clear();
  window.history.replaceState(null, "", "/");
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

describe("ADR 0010 — Auth (/signin & /register + @username + Legal), Workspace RBAC, Community Hub & Developer Profiles", () => {
  it("parses Vercel & custom domain routes cleanly (auth.hiyelx.com, /signin, /register, /legal/*, /community, /@user/machine)", () => {
    expect(parseStudioLocation("/", "auth.hiyelx.com")).toEqual({ kind: "signin" });
    expect(parseStudioLocation("/signin", "app.hiyelx.com")).toEqual({ kind: "signin" });
    expect(parseStudioLocation("/register", "hiyelx.vercel.app")).toEqual({ kind: "register" });
    expect(parseStudioLocation("/legal/terms")).toEqual({ kind: "legal", doc: "terms" });
    expect(parseStudioLocation("/legal/privacy")).toEqual({ kind: "legal", doc: "privacy" });
    expect(parseStudioLocation("/legal/agreement")).toEqual({ kind: "legal", doc: "agreement" });
    expect(parseStudioLocation("/community")).toEqual({ kind: "community" });
    expect(parseStudioLocation("/@ulas")).toEqual({ kind: "developer_profile", username: "ulas" });
    expect(parseStudioLocation("/@ulas/so101-cell")).toEqual({
      kind: "community_machine",
      username: "ulas",
      slug: "so101-cell",
    });
    expect(parseStudioLocation("/w/acme-robotics")).toEqual({
      kind: "workspace",
      workspaceSlug: "acme-robotics",
    });
  });

  it("enforces unique @username validation, HIYELX-owned Legal links (no competitor URLs), and separate Sign In / Register flows", () => {
    expect(validateUsername("admin").ok).toBe(false);
    expect(validateUsername("hiyelx", ["hiyelx"]).ok).toBe(false);
    expect(validateUsername("a").ok).toBe(false);
    expect(validateUsername("ulas_robotics", ["hiyelx"])).toEqual({
      ok: true,
      username: "ulas_robotics",
    });

    const base = createDefaultWorkspacePlatformState(resolveStudioRuntimeEnv());
    saveWorkspacePlatformState({
      ...base,
      session: { ...base.session, authenticated: false, profile: null },
    });

    render(<StudioApp />);

    // Default screen is Sign In (/signin) with Google + Email + Password + Create an account switch
    const authGate = screen.getByLabelText("HIYELX Authentication Gate");
    expect(authGate).toHaveAttribute("data-auth-screen", "signin");
    expect(screen.getByRole("button", { name: /Continue with Google/ })).toBeInTheDocument();
    expect(screen.getByLabelText("Email")).toBeInTheDocument();
    expect(screen.getByLabelText("Password")).toBeInTheDocument();

    // Switch to Register (/register)
    fireEvent.click(screen.getByRole("button", { name: "Create an account" }));
    expect(screen.getByLabelText("HIYELX Authentication Gate")).toHaveAttribute(
      "data-auth-screen",
      "register",
    );

    // Legal notice uses HIYELX routes (/legal/*), NEVER third-party viam.com URLs
    const legalNotice = screen.getByLabelText("HIYELX legal consent notice");
    expect(legalNotice).toHaveTextContent(
      "By signing up, you agree to HIYELX's Terms of Use, Privacy Policy, and End User Agreement.",
    );
    const termsLink = within(legalNotice).getByRole("link", { name: "Terms of Use" });
    const privacyLink = within(legalNotice).getByRole("link", { name: "Privacy Policy" });
    const euaLink = within(legalNotice).getByRole("link", { name: "End User Agreement" });
    expect(termsLink).toHaveAttribute("href", "/legal/terms");
    expect(privacyLink).toHaveAttribute("href", "/legal/privacy");
    expect(euaLink).toHaveAttribute("href", "/legal/agreement");

    // Clicking Terms of Use opens HIYELX's built-in Legal page, and Back returns cleanly to Register
    fireEvent.click(termsLink);
    expect(screen.getByLabelText("HIYELX Legal — Terms of Use")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Back" }));

    // Reserved username "admin" is rejected fail-closed
    fireEvent.change(screen.getByLabelText("Username"), { target: { value: "admin" } });
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "ulas@hiyelx.com" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "supersecure99" } });
    fireEvent.click(screen.getByRole("button", { name: /Create Account with Email/ }));
    expect(screen.getByRole("alert")).toHaveTextContent(/reserved/i);

    // Valid unique @username succeeds and opens the Workspace Hub
    fireEvent.change(screen.getByLabelText("Username"), { target: { value: "ulas_dev" } });
    fireEvent.change(screen.getByLabelText("Full Name"), { target: { value: "Ulas Usakli" } });
    fireEvent.click(screen.getByRole("button", { name: /Create Account with Email/ }));
    expect(screen.getByLabelText("HIYELX Studio Projects Hub")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "@ulas_dev" })).toBeInTheDocument();
  });

  it("auto-detects Vercel origin without VITE_AUTH_ORIGIN/VITE_APP_ORIGIN, handles Supabase publishable keys without false username rejection, and shows live green-check password rules", async () => {
    // 1. Optional VITE_AUTH_ORIGIN & VITE_APP_ORIGIN: auto-detect hosted Vercel origin in cloud mode
    const vercelEnv = resolveStudioRuntimeEnv({
      env: { VITE_HIYELX_MODE: "cloud" },
      browserOrigin: "https://hiyelx-studio.vercel.app",
    });
    expect(vercelEnv).toEqual({
      mode: "cloud",
      authOrigin: "https://hiyelx-studio.vercel.app",
      appOrigin: "https://hiyelx-studio.vercel.app",
    });
    const explicitDomainEnv = resolveStudioRuntimeEnv({
      env: {
        VITE_HIYELX_MODE: "cloud",
        VITE_AUTH_ORIGIN: "https://auth.hiyelx.com/",
        VITE_APP_ORIGIN: "https://app.hiyelx.com/",
      },
      browserOrigin: "https://hiyelx-studio.vercel.app",
    });
    expect(explicitDomainEnv).toEqual({
      mode: "cloud",
      authOrigin: "https://auth.hiyelx.com",
      appOrigin: "https://app.hiyelx.com",
    });

    // 2. Supabase URL normalization strips accidental /rest/v1, /auth/v1, quotes, or dashboard paths
    //    so PostgREST PGRST125 ("Invalid path specified in request URL") can never occur.
    expect(normalizeSupabaseProjectUrl("https://demo-project.supabase.co/rest/v1")).toBe(
      "https://demo-project.supabase.co",
    );
    expect(normalizeSupabaseProjectUrl("https://demo-project.supabase.co/auth/v1/signup")).toBe(
      "https://demo-project.supabase.co",
    );
    expect(normalizeSupabaseProjectUrl('"https://demo-project.supabase.co/"')).toBe(
      "https://demo-project.supabase.co",
    );
    expect(
      normalizeSupabaseProjectUrl("https://supabase.com/dashboard/project/xyzref123/settings/api"),
    ).toBe("https://xyzref123.supabase.co");

    // 3. Supabase publishable key (`sb_publishable_...`) never sends invalid Bearer header &
    //    HTTP errors on checkUsernameAvailable return `error` instead of falsely saying `taken`
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      const repo = new SupabaseControlPlane({
        url: "https://demo-project.supabase.co/rest/v1/",
        anonKey: "sb_publishable_demo_key_1234567890",
        enabled: true,
      });

      fetchSpy.mockResolvedValueOnce(
        new Response(JSON.stringify([]), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );
      const avail = await repo.checkUsernameAvailable("ulas_dev");
      expect(avail).toEqual({ status: "available" });
      const [reqUrl, reqInit] = fetchSpy.mock.calls[0]!;
      expect(String(reqUrl)).toBe(
        "https://demo-project.supabase.co/rest/v1/profiles?select=username&username=eq.ulas_dev&limit=1",
      );
      const sentHeaders = (reqInit?.headers ?? {}) as Record<string, string>;
      expect(sentHeaders["apikey"]).toBe("sb_publishable_demo_key_1234567890");
      expect(sentHeaders["Authorization"]).toBeUndefined();

      fetchSpy.mockResolvedValueOnce(
        new Response(JSON.stringify({ message: "permission denied" }), {
          status: 401,
          headers: { "Content-Type": "application/json" },
        }),
      );
      const errRes = await repo.checkUsernameAvailable("ulas_dev");
      expect(errRes.status).toBe("error");

      fetchSpy.mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: "00000000-0000-0000-0000-000000000001",
            email: "ulas@hiyelx.com",
            identities: [{ id: "id-1" }],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );
      const signupRes = await repo.signUpWithEmail({
        email: "ulas@hiyelx.com",
        password: "Hiyelx2026!",
        username: "ulas_dev",
        fullName: "Ulas Usakli",
      });
      expect(signupRes.ok).toBe(true);
      expect(signupRes.requiresEmailConfirmation).toBe(true);
    } finally {
      fetchSpy.mockRestore();
    }

    // 3. Live password checklist updates green-check flags (`data-rule-met`) + visibility toggle
    expect(evaluatePasswordRules("abc").ok).toBe(false);
    expect(evaluatePasswordRules("supersecure99").ok).toBe(true);
    expect(evaluatePasswordRules("Hiyelx2026!").strengthLabel).toBe("Strong");

    const base = createDefaultWorkspacePlatformState(resolveStudioRuntimeEnv());
    saveWorkspacePlatformState({
      ...base,
      session: { ...base.session, authenticated: false, profile: null },
    });
    render(<StudioApp />);
    fireEvent.click(screen.getByRole("button", { name: "Create an account" }));

    const pwChecklist = screen.getByLabelText("Password requirements");
    const pwInput = screen.getByLabelText("Password") as HTMLInputElement;
    expect(pwInput.type).toBe("password");

    // Toggle password visibility
    fireEvent.click(screen.getByRole("button", { name: "Show password" }));
    expect(pwInput.type).toBe("text");

    // Type weak password (only letters, < 8 chars)
    fireEvent.change(pwInput, { target: { value: "hiyelx" } });
    expect(pwChecklist.querySelector('[data-rule-id="min_length"]')).toHaveAttribute(
      "data-rule-met",
      "false",
    );
    expect(pwChecklist.querySelector('[data-rule-id="has_letter"]')).toHaveAttribute(
      "data-rule-met",
      "true",
    );
    expect(pwChecklist.querySelector('[data-rule-id="has_number"]')).toHaveAttribute(
      "data-rule-met",
      "false",
    );

    // Type strong password -> all 5 rules turn green (`data-rule-met="true"`)
    fireEvent.change(pwInput, { target: { value: "Hiyelx2026!" } });
    for (const ruleId of ["min_length", "has_letter", "has_number", "has_uppercase", "has_symbol"]) {
      expect(pwChecklist.querySelector(`[data-rule-id="${ruleId}"]`)).toHaveAttribute(
        "data-rule-met",
        "true",
      );
    }
    expect(pwChecklist).toHaveTextContent("Strong");
  });

  it("renders the HIYELX product landing page for hiyelx.com / hiyelx.vercel.app and navigates cleanly to Sign In, Register, and Community", () => {
    expect(shouldShowLandingAtRoot("cloud", "hiyelx.vercel.app")).toBe(true);
    expect(shouldShowLandingAtRoot("cloud", "hiyelx.com")).toBe(true);
    expect(shouldShowLandingAtRoot("cloud", "auth.hiyelx.com")).toBe(false);
    expect(shouldShowLandingAtRoot("cloud", "app.hiyelx.com")).toBe(false);
    expect(shouldShowLandingAtRoot("local", "localhost")).toBe(false);

    const base = createDefaultWorkspacePlatformState(resolveStudioRuntimeEnv());
    saveWorkspacePlatformState({
      ...base,
      session: { ...base.session, authenticated: false, profile: null },
    });
    window.history.replaceState(null, "", "/home");

    render(<StudioApp />);

    const home = screen.getByLabelText("HIYELX Product Home");
    expect(home).toBeInTheDocument();
    expect(home).toHaveTextContent("HIYELX Pulse");
    expect(home).toHaveTextContent("HIYELX Forge");
    expect(home).toHaveTextContent("HIYELX Shield");
    expect(home).toHaveTextContent("HIYELX Bridge");
    expect(home).toHaveTextContent("HIYELX Cortex");

    // Interactive code & HAL/Shield tabs work on the hero card
    fireEvent.click(screen.getByRole("tab", { name: "HAL & Shield" }));
    expect(home).toHaveTextContent("Hardware E-Stop");

    // Top-right Sign In button navigates cleanly to /signin
    const header = home.querySelector("header")!;
    fireEvent.click(within(header).getByRole("button", { name: "Sign In" }));
    expect(screen.getByLabelText("HIYELX Authentication Gate")).toHaveAttribute(
      "data-auth-screen",
      "signin",
    );
    expect(window.location.pathname).toBe("/signin");

    // Clicking the HIYELX logo in Sign In returns to Product Home
    fireEvent.click(screen.getByRole("button", { name: "Back to HIYELX Home" }));
    expect(screen.getByLabelText("HIYELX Product Home")).toBeInTheDocument();
    expect(window.location.pathname).toBe("/");

    // Top-right Get Started button navigates to /register
    const homeHeader = screen.getByLabelText("HIYELX Product Home").querySelector("header")!;
    fireEvent.click(within(homeHeader).getByRole("button", { name: /Get Started/ }));
    expect(screen.getByLabelText("HIYELX Authentication Gate")).toHaveAttribute(
      "data-auth-screen",
      "register",
    );
    expect(window.location.pathname).toBe("/register");
  });

  it("strictly isolates Local-First Mode and every registered account so machines like 'iyke' NEVER leak across accounts", () => {
    const base = createDefaultWorkspacePlatformState(resolveStudioRuntimeEnv());
    saveWorkspacePlatformState({
      ...base,
      session: { ...base.session, authenticated: false, profile: null },
    });

    render(<StudioApp />);

    // 1. Enter Local-First Mode -> starts fresh -> create machine "iyke"
    fireEvent.click(screen.getByRole("button", { name: /Continue in Local-First Mode/ }));
    expect(screen.getByLabelText("HIYELX Studio Projects Hub")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "New Machine" }));
    const localDialog = screen.getByRole("dialog", { name: "Create New Machine" });
    fireEvent.change(within(localDialog).getByLabelText("Machine Name"), {
      target: { value: "iyke" },
    });
    fireEvent.click(within(localDialog).getByRole("button", { name: "Create Machine" }));
    expect(screen.getByLabelText("Machine Configuration Studio")).toBeInTheDocument();

    // Return to Fleet and confirm "iyke" exists in Local-First Mode
    fireEvent.click(screen.getByRole("button", { name: "Fleet" }));
    expect(screen.getByRole("button", { name: "iyke" })).toBeInTheDocument();

    // 2. Sign Out -> Register brand-new Account A (@ulas_fresh) -> MUST start with 0 machines (NO "iyke"!)
    fireEvent.click(screen.getByRole("button", { name: "Open User Profile" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Sign Out" }));
    fireEvent.click(screen.getByRole("button", { name: "Create an account" }));
    fireEvent.change(screen.getByLabelText("Username"), { target: { value: "ulas_fresh" } });
    fireEvent.change(screen.getByLabelText("Full Name"), { target: { value: "Ulas Fresh" } });
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "ulas.fresh@hiyelx.com" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "Hiyelx2026!" } });
    fireEvent.click(screen.getByRole("button", { name: /Create Account with Email/ }));

    expect(screen.getByLabelText("HIYELX Studio Projects Hub")).toBeInTheDocument();
    expect(screen.queryByText("iyke")).not.toBeInTheDocument();

    // 3. Create "alpha-cell" inside Account A
    fireEvent.click(screen.getByRole("button", { name: "New Machine" }));
    const accADialog = screen.getByRole("dialog", { name: "Create New Machine" });
    fireEvent.change(within(accADialog).getByLabelText("Machine Name"), {
      target: { value: "alpha-cell" },
    });
    fireEvent.click(within(accADialog).getByRole("button", { name: "Create Machine" }));
    fireEvent.click(screen.getByRole("button", { name: "Fleet" }));
    expect(screen.getByRole("button", { name: "alpha-cell" })).toBeInTheDocument();
    expect(screen.queryByText("iyke")).not.toBeInTheDocument();

    // 4. Sign Out -> Register brand-new Account B (@selin_fresh) -> MUST have 0 machines (NO "iyke", NO "alpha-cell"!)
    fireEvent.click(screen.getByRole("button", { name: "Open User Profile" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Sign Out" }));
    fireEvent.click(screen.getByRole("button", { name: "Create an account" }));
    fireEvent.change(screen.getByLabelText("Username"), { target: { value: "selin_fresh" } });
    fireEvent.change(screen.getByLabelText("Full Name"), { target: { value: "Selin Fresh" } });
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "selin.fresh@hiyelx.com" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "Hiyelx2026!" } });
    fireEvent.click(screen.getByRole("button", { name: /Create Account with Email/ }));

    expect(screen.getByLabelText("HIYELX Studio Projects Hub")).toBeInTheDocument();
    expect(screen.queryByText("iyke")).not.toBeInTheDocument();
    expect(screen.queryByText("alpha-cell")).not.toBeInTheDocument();

    // 5. Sign Out -> Sign back into Account A -> sees ONLY "alpha-cell" (never "iyke")
    fireEvent.click(screen.getByRole("button", { name: "Open User Profile" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Sign Out" }));
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "ulas.fresh@hiyelx.com" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "Hiyelx2026!" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign In" }));

    expect(screen.getByLabelText("HIYELX Studio Projects Hub")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "alpha-cell" })).toBeInTheDocument();
    expect(screen.queryByText("iyke")).not.toBeInTheDocument();
  });

  it("removes redundant + Provision Machine & header Import YAML clutter and enforces Workspace -> Team -> User RBAC isolation", () => {
    render(<StudioApp />);

    // Clean single New Machine CTA — no duplicate + Provision Machine or header Import YAML button
    expect(screen.getByRole("button", { name: "New Machine" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Provision Machine" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Import YAML" })).not.toBeInTheDocument();

    // Pure RBAC isolation unit checks: machines belong to Workspace + Team, scoped strictly per member
    const state = createDefaultWorkspacePlatformState(resolveStudioRuntimeEnv());
    const ws = state.workspaces[0]!;
    const teamA = state.locations[0]!;
    const teamB = {
      ...teamA,
      id: `${ws.id}-loc-team-b`,
      name: "Manipulation Team B",
      slug: "manipulation-team-b",
    };
    const allTeams = [teamA, teamB];
    const wsWithMembers = addOrUpdateWorkspaceMember(ws, {
      userId: "usr-eng-scoped",
      username: "selin",
      fullName: "Selin Kaya",
      email: "selin@hiyelx.com",
      role: "robotics_engineer",
      locationScopeId: teamA.id,
      teamIds: [teamA.id],
      allTeamsAccess: false,
    });

    const machA: MachineFleetRecord = {
      id: "mach-team-a",
      name: "Cell A",
      slug: "cell-a",
      archetype: "manipulator",
      projectId: "proj-a",
      projectIds: ["proj-a"],
      workspaceId: ws.id,
      locationId: teamA.id,
      rolloutTag: "dev",
      agentVersion: "2.0.0",
      offlineCachePolicy: "unlimited-local-first",
      activePartId: "main",
      parts: [],
      createdAt: "2026-12-27T00:00:00Z",
    };
    const machB: MachineFleetRecord = {
      ...machA,
      id: "mach-team-b",
      name: "Cell B",
      slug: "cell-b",
      projectId: "proj-b",
      projectIds: ["proj-b"],
      locationId: teamB.id,
    };
    const machinesMap = { [machA.id]: machA, [machB.id]: machB };

    // Owner sees ALL Teams & ALL Machines
    const ownerId = wsWithMembers.members[0]!.userId;
    expect(getVisibleTeamsForUser(ownerId, wsWithMembers, allTeams)).toHaveLength(2);
    expect(getVisibleMachinesForUser(ownerId, machinesMap, wsWithMembers, allTeams)).toHaveLength(2);

    // Team-scoped engineer sees ONLY Team A & Cell A (never Cell B!)
    expect(getVisibleTeamsForUser("usr-eng-scoped", wsWithMembers, allTeams).map((t) => t.id)).toEqual([
      teamA.id,
    ]);
    expect(canUserAccessMachine("usr-eng-scoped", machA, wsWithMembers, allTeams)).toBe(true);
    expect(canUserAccessMachine("usr-eng-scoped", machB, wsWithMembers, allTeams)).toBe(false);

    // Non-member sees ZERO machines
    expect(getVisibleMachinesForUser("usr-outsider", machinesMap, wsWithMembers, allTeams)).toHaveLength(0);

    // Last Workspace Owner cannot be removed
    expect(removeWorkspaceMember(wsWithMembers, ownerId).ok).toBe(false);
    expect(removeWorkspaceMember(wsWithMembers, "usr-eng-scoped").ok).toBe(true);

    // Workspace Settings -> Members & Access UI adds a member cleanly
    fireEvent.click(screen.getByRole("button", { name: "Workspace Settings" }));
    fireEvent.click(screen.getByRole("tab", { name: /Members & Access/ }));
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "deniz@hiyelx.com" } });
    fireEvent.change(screen.getByLabelText("@Username"), { target: { value: "deniz" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(screen.getByLabelText("Workspace member deniz@hiyelx.com")).toBeInTheDocument();
  });

  it("sanitizes secrets on Community publish, publishes a Workspace Machine to /@username, and supports BOTH Community Import (Flow A) and Fork into New Project (Flow B)", () => {
    // 1. Fail-closed secret sanitizer strips api-key.json, .env, and redacts capability tokens
    const clean = sanitizeCommunityFiles([
      { path: "api-key.json", language: "json", content: '{"key": "hx_local_secret123"}' },
      { path: ".env", language: "json", content: "VITE_SUPABASE_ANON_KEY=secret" },
      {
        path: "main.py",
        language: "python",
        content: 'TOKEN = "hiyelx_pat_abc12345"\nAUTH = "Bearer eyJhbGciOiJIUzI1NiJ9.payload"\n',
      },
    ]);
    expect(clean.strippedPaths).toEqual(["api-key.json", ".env"]);
    expect(clean.sanitized).toHaveLength(1);
    expect(clean.sanitized[0]!.content).not.toContain("hiyelx_pat_abc12345");
    expect(clean.sanitized[0]!.content).not.toContain("eyJhbGciOiJIUzI1NiJ9");

    // 2. Publish a Workspace Machine -> lands on /@<username>/<slug> with docs, robot.yaml, environment.yaml & code
    seedDemoWorkspaceInStorage();
    render(<StudioApp />);
    fireEvent.click(
      screen.getByRole("button", { name: "Actions for HIYELX Discobolus A6 · Cell #01" }),
    );
    fireEvent.click(screen.getByRole("menuitem", { name: /Publish to Community/i }));
    const pubDialog = screen.getByRole("dialog", { name: "Publish Machine to HIYELX Community" });
    fireEvent.change(within(pubDialog).getByLabelText("Community Reference"), {
      target: { value: "open-pick-cell" },
    });
    fireEvent.click(within(pubDialog).getByRole("button", { name: /Publish @/i }));

    const pkgPage = screen.getByLabelText(/Community Machine Package @.*\/open-pick-cell/i);
    expect(pkgPage).toBeInTheDocument();
    fireEvent.click(within(pkgPage).getByRole("tab", { name: "robot.yaml" }));
    expect(within(pkgPage).getByLabelText("Community robot.yaml preview")).toBeInTheDocument();
    fireEvent.click(within(pkgPage).getByRole("tab", { name: "environment.yaml" }));
    expect(within(pkgPage).getByLabelText("Community environment.yaml preview")).toBeInTheDocument();
    fireEvent.click(within(pkgPage).getByRole("tab", { name: /Python Code/i }));
    expect(within(pkgPage).getByLabelText("Community Python code preview")).toHaveTextContent(
      "from hiyelx import",
    );

    // 3. Flow B: Browse Community Hub -> Fork `@hiyelx/so101-lerobot-bench` into Workspace as New Machine
    fireEvent.click(screen.getByRole("button", { name: "Community Hub" }));
    fireEvent.click(
      screen.getByRole("button", { name: "Use @hiyelx/so101-lerobot-bench in New Machine" }),
    );
    const forkDialog = screen.getByRole("dialog", {
      name: "Use Community Machine in New Project",
    });
    fireEvent.change(within(forkDialog).getByLabelText("New Machine Name"), {
      target: { value: "My Forked SO-101" },
    });
    fireEvent.click(
      within(forkDialog).getByRole("button", { name: "Create Project in Workspace" }),
    );
    expect(screen.getByLabelText("Machine Configuration Studio")).toBeInTheDocument();

    // Return to Fleet -> verify forked machine appears with Forked attribution badge!
    fireEvent.click(screen.getByRole("button", { name: "Fleet" }));
    const forkedCard = screen.getByRole("button", { name: "My Forked SO-101" });
    expect(forkedCard).toHaveTextContent("Forked · @hiyelx/so101-lerobot-bench");

    // 4. Flow A: Open New Machine modal -> import a Community Machine directly during machine creation
    fireEvent.click(screen.getByRole("button", { name: "New Machine" }));
    const newDialog = screen.getByRole("dialog", { name: "Create New Machine" });
    fireEvent.click(
      within(newDialog).getByRole("button", {
        name: "Select community machine @hiyelx/lagari-r2-warehouse-amr",
      }),
    );
    fireEvent.change(within(newDialog).getByLabelText("Machine Name"), {
      target: { value: "Warehouse AMR Import" },
    });
    fireEvent.click(within(newDialog).getByRole("button", { name: "Create Machine" }));
    expect(screen.getByLabelText("Machine Configuration Studio")).toBeInTheDocument();
  });
});
