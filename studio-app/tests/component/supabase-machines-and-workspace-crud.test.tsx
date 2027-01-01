import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  SupabaseControlPlane,
  createMachineRecord,
  extractUserIdFromJwt,
  isUuid,
  normalizeControlPlaneSlug,
  parseSupabaseOAuthHash,
  type RemoteControlPlaneSnapshot,
} from "@hiyelx/workspace-engine";
import { StudioApp } from "../../apps/desktop/src/app/StudioApp.tsx";
import { ProjectsHubView } from "../../features/projects/ProjectsHubView.tsx";
import { WorkspaceSettingsView } from "../../features/workspace/WorkspaceSettingsView.tsx";
import { WorkspaceOnboardingModal } from "../../features/workspace/WorkspaceOnboardingModal.tsx";
import { useStudioUiStore } from "../../features/shell/uiStore.ts";
import {
  buildWorkspacesAndLocationsFromRemoteSnapshot,
  reconcileRemoteAndLocalMachines,
} from "../../features/workspace/cloudControlPlaneSync.ts";
import { createStarterProjectSnapshot } from "@hiyelx/project-engine";

const WS_UUID = "11111111-1111-4111-8111-111111111111";
const TEAM_UUID = "22222222-2222-4222-8222-222222222222";
const USER_UUID = "33333333-3333-4333-8333-333333333333";
const MACH_UUID = "44444444-4444-4444-8444-444444444444";
const FAKE_JWT = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIzMzMzMzMzMyJ9.signature";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
  cleanup();
  useStudioUiStore.setState({
    activeView: "projects",
    activeProfile: "sim",
    selectedNodeId: null,
    activeEdgeKind: "dependency",
    commandPaletteOpen: false,
  });
});

describe("Supabase Control Plane: Workspaces, Workspace Members & Machines CRUD", () => {
  it("parses OAuth hash with both access_token and refresh_token and normalizes slugs to Postgres CHECK format", () => {
    const parsed = parseSupabaseOAuthHash(
      "#access_token=aaaaaaaaaaaaaaaaaaaaaaaaa&refresh_token=refresh-xyz&token_type=bearer",
    );
    expect(parsed).toEqual({
      accessToken: "aaaaaaaaaaaaaaaaaaaaaaaaa",
      refreshToken: "refresh-xyz",
    });
    expect(normalizeControlPlaneSlug("Deneme 4")).toBe("deneme-4");
    expect(normalizeControlPlaneSlug("A")).toBe("a-1");
    expect(normalizeControlPlaneSlug("___")).toBe("machine-cell");
  });

  it("loads workspaces, workspace members, machines, and legacy default team_id via PostgREST with Bearer JWT", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/rest/v1/workspaces")) {
        expect(url).toContain("default_physics_engine");
        expect(url).not.toContain("default_sim_engine");
        return jsonResponse([
          {
            id: WS_UUID,
            name: "Ulas Robotics",
            slug: "ulas-lab",
            description: "Main workspace",
            default_physics_engine: "mujoco",
            default_motion_profile: "toppra",
            created_by: USER_UUID,
            created_at: "2026-12-27T00:00:00Z",
            updated_at: "2026-12-27T00:00:00Z",
          },
        ]);
      }
      if (url.includes("/rest/v1/workspace_members")) {
        expect(url).toContain("joined_at");
        expect(url).toContain("workspace_members_user_id_fkey");
        return jsonResponse([
          {
            workspace_id: WS_UUID,
            user_id: USER_UUID,
            role: "workspace_owner",
            joined_at: "2026-12-27T00:00:00Z",
            profile: {
              email: "ulas@hiyelx.com",
              username: "ulas",
              display_name: "Ulas Usakli",
            },
          },
        ]);
      }
      if (url.includes("/rest/v1/machines")) {
        return jsonResponse([
          {
            id: MACH_UUID,
            workspace_id: WS_UUID,
            team_id: null,
            name: "deneme4",
            slug: "deneme4",
            archetype: "manipulator",
            compute_target: "local-runtime",
            robot_yaml: 'schema_version: "1"\nrobot:\n  name: deneme4\n',
            environment_yaml: "",
            forked_from_ref: null,
            published_community_ref: null,
            created_at: "2026-12-27T00:00:00Z",
            updated_at: "2026-12-27T00:00:00Z",
          },
        ]);
      }
      if (url.includes("/rest/v1/teams")) {
        return jsonResponse([{ id: TEAM_UUID, workspace_id: WS_UUID }]);
      }
      return jsonResponse([]);
    });
    vi.stubGlobal("fetch", fetchMock);

    const cp = new SupabaseControlPlane({
      url: "https://demo-ref.supabase.co",
      anonKey: "sb_publishable_demo_key_1234567890",
      enabled: true,
    });

    const snap = await cp.fetchControlPlaneSnapshot(FAKE_JWT);
    expect(snap.ok).toBe(true);
    expect(snap.workspaces).toHaveLength(1);
    expect(snap.workspaces[0]?.defaultPhysicsEngine).toBe("mujoco");
    expect(snap.members).toHaveLength(1);
    expect(snap.members[0]?.username).toBe("ulas");
    expect(snap.machines).toHaveLength(1);
    expect(snap.machines[0]?.name).toBe("deneme4");
    expect(snap.defaultTeamIdsByWorkspace[WS_UUID]).toBe(TEAM_UUID);

    // Every request must send apikey + Bearer user JWT (never sb_publishable as Bearer)
    const firstHeaders = (fetchMock.mock.calls[0]?.[1] as RequestInit | undefined)?.headers as
      | Record<string, string>
      | undefined;
    expect(firstHeaders?.["apikey"]).toBe("sb_publishable_demo_key_1234567890");
    expect(firstHeaders?.["Authorization"]).toBe(`Bearer ${FAKE_JWT}`);
  });

  it("detects PostgreSQL 42P17 recursive RLS policy error and flags migration 0003 clearly", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse(
          {
            code: "42P17",
            message: 'infinite recursion detected in policy for relation "workspace_members"',
          },
          500,
        ),
      ),
    );

    const cp = new SupabaseControlPlane({
      url: "https://demo-ref.supabase.co",
      anonKey: "sb_publishable_demo_key_1234567890",
      enabled: true,
    });

    const snap = await cp.fetchControlPlaneSnapshot(FAKE_JWT);
    expect(snap.ok).toBe(false);
    expect(snap.requiresMigration0003).toBe(true);
    expect(snap.error).toContain("0003_workspace_scoped_machines.sql");
  });

  it("supports machine upsert (with duplicate slug retry), update, delete, and workspace member lookup/upsert", async () => {
    let upsertCalls = 0;
    const requests: Array<{ url: string; method: string; body?: string }> = [];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        const body = typeof init?.body === "string" ? init.body : undefined;
        requests.push({ url, method, ...(body ? { body } : {}) });

        if (url.includes("/rest/v1/machines?on_conflict=id") && method === "POST") {
          upsertCalls += 1;
          if (upsertCalls === 1) {
            return jsonResponse(
              {
                code: "23505",
                message: 'duplicate key value violates unique constraint "machines_workspace_id_slug_key"',
              },
              409,
            );
          }
          const parsed = JSON.parse(body ?? "{}") as Record<string, unknown>;
          return jsonResponse([
            {
              ...parsed,
              created_at: "2026-12-27T00:00:00Z",
              updated_at: "2026-12-27T00:00:00Z",
            },
          ]);
        }

        if (url.includes(`/rest/v1/machines?id=eq.${MACH_UUID}`) && method === "PATCH") {
          const parsed = JSON.parse(body ?? "{}") as Record<string, unknown>;
          return jsonResponse([
            {
              id: MACH_UUID,
              workspace_id: WS_UUID,
              team_id: null,
              name: parsed["name"],
              slug: parsed["slug"],
              archetype: parsed["archetype"] ?? "manipulator",
              compute_target: "local-runtime",
              robot_yaml: parsed["robot_yaml"] ?? "",
              environment_yaml: "",
              created_at: "2026-12-27T00:00:00Z",
              updated_at: "2026-12-27T00:00:00Z",
            },
          ]);
        }

        if (url.includes(`/rest/v1/machines?id=eq.${MACH_UUID}`) && method === "DELETE") {
          return new Response(null, { status: 204 });
        }

        if (url.includes("/rest/v1/profiles") && url.includes("missing%40hiyelx.com")) {
          return jsonResponse([]);
        }
        if (url.includes("/rest/v1/profiles") && url.includes("selin%40hiyelx.com")) {
          return jsonResponse([
            {
              id: "55555555-5555-4555-8555-555555555555",
              email: "selin@hiyelx.com",
              username: "selin",
              display_name: "Selin Kaya",
            },
          ]);
        }
        if (url.includes("/rest/v1/workspace_members?on_conflict=workspace_id,user_id")) {
          return jsonResponse([{ workspace_id: WS_UUID, user_id: "55555555-5555-4555-8555-555555555555" }]);
        }
        return jsonResponse([]);
      }),
    );

    const cp = new SupabaseControlPlane({
      url: "https://demo-ref.supabase.co",
      anonKey: "sb_publishable_demo_key_1234567890",
      enabled: true,
    });

    const upsertRes = await cp.upsertMachine(
      {
        id: MACH_UUID,
        workspaceId: WS_UUID,
        name: "deneme4",
        slug: "deneme4",
        archetype: "manipulator",
        computeTarget: "local-runtime",
        robotYaml: 'schema_version: "1"\n',
        environmentYaml: "",
      },
      FAKE_JWT,
    );
    expect(upsertRes.ok).toBe(true);
    expect(upsertCalls).toBe(2);
    expect(upsertRes.machine?.slug).toMatch(/^deneme4-/);

    const patchRes = await cp.updateMachine(
      MACH_UUID,
      { name: "Deneme 4 Rev2", slug: "deneme-4-rev2", archetype: "mobile" },
      FAKE_JWT,
    );
    expect(patchRes.ok).toBe(true);
    expect(patchRes.machine?.name).toBe("Deneme 4 Rev2");

    const delRes = await cp.deleteMachine(MACH_UUID, FAKE_JWT);
    expect(delRes.ok).toBe(true);

    // Non-existent user fails closed with helpful message
    const missingMember = await cp.upsertWorkspaceMember(
      { workspaceId: WS_UUID, email: "missing@hiyelx.com", role: "member" },
      FAKE_JWT,
    );
    expect(missingMember.ok).toBe(false);
    expect(missingMember.error).toContain("No HIYELX account found");

    // Existing user upserts cleanly into workspace_members with simplified `member` role
    const addedMember = await cp.upsertWorkspaceMember(
      { workspaceId: WS_UUID, email: "selin@hiyelx.com", role: "member" },
      FAKE_JWT,
    );
    expect(addedMember.ok).toBe(true);
    expect(addedMember.member?.username).toBe("selin");
    expect(addedMember.member?.role).toBe("member");
  });

  it("verifies affected rows on workspace create/update/delete (zero silent no-ops), retries duplicate workspace slugs, and extracts Supabase UUID from JWT", async () => {
    const jwtPayload = btoa(JSON.stringify({ sub: USER_UUID, role: "authenticated" }))
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");
    const validJwt = `eyJhbGciOiJIUzI1NiJ9.${jwtPayload}.sig`;
    expect(extractUserIdFromJwt(validJwt)).toBe(USER_UUID);

    let wsCreateAttempts = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        const body = typeof init?.body === "string" ? init.body : undefined;

        if (url.endsWith("/rest/v1/workspaces") && method === "POST") {
          wsCreateAttempts += 1;
          if (wsCreateAttempts === 1) {
            return jsonResponse(
              { code: "23505", message: 'duplicate key value violates unique constraint "workspaces_slug_key"' },
              409,
            );
          }
          const parsed = JSON.parse(body ?? "{}") as Record<string, unknown>;
          return jsonResponse([
            {
              ...parsed,
              created_at: "2026-12-27T00:00:00Z",
              updated_at: "2026-12-27T00:00:00Z",
            },
          ]);
        }
        if (url.includes("/rest/v1/workspace_members?on_conflict=workspace_id,user_id")) {
          return jsonResponse([]);
        }
        if (url.includes(`/rest/v1/workspaces?id=eq.${WS_UUID}`) && method === "PATCH") {
          const parsed = JSON.parse(body ?? "{}") as Record<string, unknown>;
          // Simulate RLS returning 0 rows on "Blocked Name"
          if (parsed["name"] === "Blocked Name") {
            return jsonResponse([]);
          }
          return jsonResponse([
            {
              id: WS_UUID,
              name: parsed["name"],
              slug: parsed["slug"] ?? "ulas-lab",
              description: parsed["description"] ?? "",
              default_physics_engine: parsed["default_physics_engine"] ?? "kinematic",
              default_motion_profile: parsed["default_motion_profile"] ?? "toppra",
              created_by: USER_UUID,
              created_at: "2026-12-27T00:00:00Z",
              updated_at: "2026-12-27T00:00:00Z",
            },
          ]);
        }
        if (url.includes(`/rest/v1/workspaces?id=eq.${WS_UUID}`) && method === "DELETE") {
          return jsonResponse([]);
        }
        return jsonResponse([]);
      }),
    );

    const cp = new SupabaseControlPlane({
      url: "https://demo-ref.supabase.co",
      anonKey: "sb_publishable_demo_key_1234567890",
      enabled: true,
    });

    const created = await cp.createWorkspace(
      {
        id: WS_UUID,
        name: "My Robotics Lab",
        slug: "my-robotics-lab",
        defaultPhysicsEngine: "mujoco",
        defaultMotionProfile: "toppra",
        createdBy: USER_UUID,
      },
      validJwt,
    );
    expect(created.ok).toBe(true);
    expect(wsCreateAttempts).toBe(2);
    expect(created.workspace?.slug).toMatch(/^my-robotics-lab-/);

    // PATCH returning 0 rows MUST fail closed (never claim saved!)
    const blockedUpdate = await cp.updateWorkspace(WS_UUID, { name: "Blocked Name" }, validJwt);
    expect(blockedUpdate.ok).toBe(false);
    expect(blockedUpdate.error).toContain("0 workspace rows");

    // PATCH returning updated row succeeds with authoritative representation
    const okUpdate = await cp.updateWorkspace(WS_UUID, { name: "Renamed Lab", slug: "renamed-lab" }, validJwt);
    expect(okUpdate.ok).toBe(true);
    expect(okUpdate.workspace?.name).toBe("Renamed Lab");

    // DELETE returning 0 rows MUST fail closed
    const blockedDel = await cp.deleteWorkspace(WS_UUID, validJwt);
    expect(blockedDel.ok).toBe(false);
    expect(blockedDel.error).toContain("0 workspace rows");
  });

  it("exposes strictly 3 Workspace roles (Owner, Admin, Member) and surfaces Supabase errors fail-closed in Workspace Settings and Create Workspace modal", async () => {
    const ws = {
      id: WS_UUID,
      name: "Ulas Workspace",
      slug: "ulas-ws",
      description: "Robotics lab",
      planTier: "local" as const,
      dataRegion: "local-only" as const,
      seatLimit: 10,
      invitePolicy: "post_seed_locked" as const,
      defaultPhysicsEngine: "kinematic" as const,
      defaultMotionProfile: "toppra" as const,
      billing: {
        planName: "Pre-Seed",
        billingEmail: "ulas@hiyelx.com",
        companyName: "HIYELX",
        taxId: "",
        country: "TR",
        monthlyUsd: 0,
        paymentStatus: "preseed_free" as const,
        cardLast4: null,
      },
      createdAt: "2026-12-27T00:00:00Z",
      members: [
        {
          userId: USER_UUID,
          username: "ulas",
          fullName: "Ulas",
          email: "ulas@hiyelx.com",
          role: "workspace_owner" as const,
          locationScopeId: null,
          allTeamsAccess: true,
        },
      ],
    };

    const onUpdateWorkspace = vi.fn(async () => ({
      ok: false as const,
      error: "Supabase updated 0 workspace rows.",
    }));

    render(
      <WorkspaceSettingsView
        initialTab="general"
        activeWorkspace={ws}
        workspaces={[ws]}
        machines={{}}
        fragments={[]}
        currentUser={null}
        onUpdateWorkspace={onUpdateWorkspace}
        onDeleteWorkspace={vi.fn()}
        onSelectWorkspace={vi.fn()}
        onOpenCreateWorkspace={vi.fn()}
        onBackToFleet={vi.fn()}
      />,
    );

    // Failed Supabase workspace update MUST show error and MUST NOT show fake saved confirmation
    fireEvent.change(screen.getByLabelText("Workspace Name"), { target: { value: "New Name" } });
    fireEvent.click(screen.getByRole("button", { name: "Save General Settings" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Supabase updated 0 workspace rows.");
    expect(screen.queryByText("Workspace settings saved")).not.toBeInTheDocument();

    // Switch to Members & Access -> strictly 3 roles (Owner, Admin, Member)
    fireEvent.click(screen.getByRole("tab", { name: /Members & Access/ }));
    const inviteRoleSelect = screen.getByLabelText("Role");
    const inviteOptions = within(inviteRoleSelect)
      .getAllByRole("option")
      .map((opt) => opt.textContent?.trim());
    expect(inviteOptions).toEqual(["Owner", "Admin", "Member"]);

    const memberRoleSelect = screen.getByLabelText("Role for ulas@hiyelx.com");
    const memberOptions = within(memberRoleSelect)
      .getAllByRole("option")
      .map((opt) => opt.textContent?.trim());
    expect(memberOptions).toEqual(["Owner", "Admin", "Member"]);

    // Create Workspace modal stays open and shows exact Supabase error on failure
    const onClose = vi.fn();
    render(
      <WorkspaceOnboardingModal
        open={true}
        onClose={onClose}
        onCreateWorkspace={async () => ({
          ok: false,
          error: "Supabase session missing.",
        })}
      />,
    );
    const dialog = screen.getByRole("dialog", { name: "Create Workspace" });
    fireEvent.change(within(dialog).getByLabelText("Workspace Name"), {
      target: { value: "Bursa Lab" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Create Workspace" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Supabase session missing.");
    expect(onClose).not.toHaveBeenCalled();
  });

  it("backfills pre-existing local non-UUID machines into Supabase while respecting remote deletions of synced UUID machines", () => {
    const snapshot: RemoteControlPlaneSnapshot = {
      ok: true,
      workspaces: [
        {
          id: WS_UUID,
          name: "Ulas Workspace",
          slug: "ulas-workspace",
          description: "",
          defaultPhysicsEngine: "kinematic",
          defaultMotionProfile: "toppra",
          createdBy: USER_UUID,
          createdAt: "2026-12-27T00:00:00Z",
          updatedAt: "2026-12-27T00:00:00Z",
        },
      ],
      members: [
        {
          workspaceId: WS_UUID,
          userId: USER_UUID,
          role: "workspace_owner",
          email: "ulas@hiyelx.com",
          username: "ulas",
          displayName: "Ulas",
          joinedAt: "2026-12-27T00:00:00Z",
        },
      ],
      defaultTeamIdsByWorkspace: { [WS_UUID]: TEAM_UUID },
      machines: [],
    };

    const mapped = buildWorkspacesAndLocationsFromRemoteSnapshot({
      snapshot,
      currentProfile: null,
      existingWorkspaces: [],
    });

    const proj = {
      id: "deneme4",
      ...createStarterProjectSnapshot("blank-robot", "deneme4", "deneme4"),
      updatedAt: "2026-12-27T00:00:00Z",
    };
    const legacyLocalMachine = createMachineRecord({
      machineName: "deneme4",
      workspaceId: "ws-local",
      locationId: "ws-local-loc-core",
      archetype: "custom",
      primaryProjectId: proj.id,
      existingMachines: {},
    });
    const remotelyDeletedUuidMachine = createMachineRecord({
      id: "99999999-9999-4999-8999-999999999999",
      machineName: "Deleted On Other Browser",
      workspaceId: WS_UUID,
      locationId: TEAM_UUID,
      archetype: "manipulator",
      primaryProjectId: "deleted-proj",
      existingMachines: {},
    });

    const reconciled = reconcileRemoteAndLocalMachines({
      snapshot,
      localMachines: {
        [legacyLocalMachine.id]: legacyLocalMachine,
        [remotelyDeletedUuidMachine.id]: remotelyDeletedUuidMachine,
      },
      localProjects: [proj],
      localEnvironments: {},
      primaryWorkspaceId: WS_UUID,
      validWorkspaceIds: new Set([WS_UUID]),
      defaultLocationByWorkspace: mapped.defaultLocationByWorkspace,
      pendingCloudUpsertIds: new Set(),
    });

    // Legacy local machine gets migrated to a real UUID & queued for Supabase backfill
    expect(reconciled.backfillUploads).toHaveLength(1);
    const uploaded = reconciled.backfillUploads[0]!;
    expect(isUuid(uploaded.id)).toBe(true);
    expect(uploaded.workspaceId).toBe(WS_UUID);
    expect(uploaded.teamId).toBe(TEAM_UUID);
    expect(uploaded.name).toBe("deneme4");

    // Remotely deleted synced UUID machine is NOT resurrected
    expect(Object.values(reconciled.machines).map((m) => m.name)).toEqual(["deneme4"]);
  });

  it("lets users edit and delete machines directly on Fleet cards down to 0 machines, with zero Teams UI", () => {
    render(<StudioApp />);

    // 1. Provision a machine directly from empty workspace (no Team dropdown)
    fireEvent.click(screen.getByRole("button", { name: "New Machine" }));
    const createDialog = screen.getByRole("dialog", { name: "Create New Machine" });
    expect(within(createDialog).queryByLabelText("Team")).not.toBeInTheDocument();
    fireEvent.change(within(createDialog).getByLabelText("Machine Name"), {
      target: { value: "deneme4" },
    });
    fireEvent.click(within(createDialog).getByRole("button", { name: "Create Machine" }));

    // Return to Fleet Console
    fireEvent.click(screen.getByRole("button", { name: "Fleet" }));
    const card = screen.getByRole("button", { name: "deneme4" });
    expect(card).toBeInTheDocument();
    expect(within(card).queryByLabelText(/Location for/)).not.toBeInTheDocument();

    // 2. Edit machine via direct card Edit button (Name + Robot Type + Host)
    fireEvent.click(within(card).getByRole("button", { name: "Edit deneme4" }));
    const editDialog = screen.getByRole("dialog", { name: "Edit Machine" });
    fireEvent.change(within(editDialog).getByLabelText("Machine Name"), {
      target: { value: "Deneme 4 Updated" },
    });
    fireEvent.change(within(editDialog).getByLabelText("Robot Type"), {
      target: { value: "mobile" },
    });
    fireEvent.change(within(editDialog).getByLabelText("Host Address"), {
      target: { value: "192.168.1.44" },
    });
    fireEvent.click(within(editDialog).getByRole("button", { name: "Save Changes" }));

    const updatedCard = screen.getByRole("button", { name: "Deneme 4 Updated" });
    expect(updatedCard).toHaveTextContent("192.168.1.44");

    // 3. Delete machine via direct 2-step card Delete -> Confirm Delete (even as the last machine!)
    fireEvent.click(within(updatedCard).getByRole("button", { name: "Delete Deneme 4 Updated" }));
    fireEvent.click(
      within(updatedCard).getByRole("button", { name: "Confirm delete Deneme 4 Updated" }),
    );

    expect(screen.queryByRole("button", { name: "Deneme 4 Updated" })).not.toBeInTheDocument();
    expect(screen.getByLabelText("Empty workspace machine commissioning")).toBeInTheDocument();
  });

  it("renders transparent Cloud Sync banners (needs_auth and error) in ProjectsHubView", () => {
    const onReconnect = vi.fn();
    const onRetry = vi.fn();
    const ws = {
      id: WS_UUID,
      name: "Cloud Workspace",
      slug: "cloud-ws",
      description: "",
      planTier: "local" as const,
      dataRegion: "local-only" as const,
      seatLimit: 10,
      invitePolicy: "post_seed_locked" as const,
      defaultPhysicsEngine: "kinematic" as const,
      defaultMotionProfile: "toppra" as const,
      billing: {
        planName: "Pre-Seed",
        billingEmail: "ulas@hiyelx.com",
        companyName: "HIYELX",
        taxId: "",
        country: "TR",
        monthlyUsd: 0,
        paymentStatus: "preseed_free" as const,
        cardLast4: null,
      },
      createdAt: "2026-12-27T00:00:00Z",
      members: [
        {
          userId: USER_UUID,
          username: "ulas",
          fullName: "Ulas",
          email: "ulas@hiyelx.com",
          role: "workspace_owner" as const,
          locationScopeId: null,
          allTeamsAccess: true,
        },
      ],
    };

    const { rerender } = render(
      <ProjectsHubView
        projects={[]}
        activeProjectId=""
        deployMode="cloud"
        workspaces={[ws]}
        activeWorkspace={ws}
        machines={{}}
        cloudSyncStatus={{
          state: "needs_auth",
          message: "Sign in once to sync your 4 local machines to Supabase.",
          unsyncedLocalMachineCount: 4,
        }}
        onSelectWorkspace={vi.fn()}
        onOpenWorkspaceSettings={vi.fn()}
        onOpenNewMachineModal={vi.fn()}
        onRenameMachine={vi.fn()}
        onDeleteMachine={vi.fn()}
        onReconnectCloudSync={onReconnect}
        onRetryCloudSync={onRetry}
        onOpenProject={vi.fn()}
        onCreateFromStarter={vi.fn()}
        onDuplicateProject={vi.fn()}
        onImportYaml={vi.fn()}
        onExportYaml={vi.fn()}
        onOpenReplay={vi.fn()}
        onOpenDeployments={vi.fn()}
      />,
    );

    const banner = screen.getByLabelText("Supabase cloud sync banner");
    expect(banner).toHaveTextContent("4 local machines");
    fireEvent.click(within(banner).getByRole("button", { name: /Sign In & Sync to Supabase/i }));
    expect(onReconnect).toHaveBeenCalledTimes(1);

    rerender(
      <ProjectsHubView
        projects={[]}
        activeProjectId=""
        deployMode="cloud"
        workspaces={[ws]}
        activeWorkspace={ws}
        machines={{}}
        cloudSyncStatus={{
          state: "error",
          message: "Run supabase/migrations/0003_workspace_scoped_machines.sql in Supabase SQL Editor.",
          requiresMigration0003: true,
        }}
        onSelectWorkspace={vi.fn()}
        onOpenWorkspaceSettings={vi.fn()}
        onOpenNewMachineModal={vi.fn()}
        onRenameMachine={vi.fn()}
        onDeleteMachine={vi.fn()}
        onReconnectCloudSync={onReconnect}
        onRetryCloudSync={onRetry}
        onOpenProject={vi.fn()}
        onCreateFromStarter={vi.fn()}
        onDuplicateProject={vi.fn()}
        onImportYaml={vi.fn()}
        onExportYaml={vi.fn()}
        onOpenReplay={vi.fn()}
        onOpenDeployments={vi.fn()}
      />,
    );

    const errBanner = screen.getByRole("alert");
    expect(errBanner).toHaveTextContent("0003_workspace_scoped_machines.sql");
    fireEvent.click(within(errBanner).getByRole("button", { name: /Retry Sync/i }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
