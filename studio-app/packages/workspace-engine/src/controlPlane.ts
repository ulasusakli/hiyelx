/**
 * Pluggable HIYELX Cloud Control Plane Adapter (`LocalPreviewControlPlane` + `SupabaseControlPlane`).
 *
 * HIYELX Runtime remains 100% local-first and never imports this module.
 * In Cloud / Vercel builds (`app.hiyelx.com` / `auth.hiyelx.com`), when `VITE_SUPABASE_URL`
 * and `VITE_SUPABASE_ANON_KEY` are provided, `SupabaseControlPlane` speaks directly to
 * Supabase GoTrue (`/auth/v1/*`) and PostgREST (`/rest/v1/*`) via native `fetch` with zero
 * third-party SDK bloat. Otherwise `LocalPreviewControlPlane` runs seamlessly offline.
 */

import type { CommunityMachinePackage } from "./community.ts";

export interface SupabaseEnvConfig {
  readonly url: string;
  readonly anonKey: string;
  readonly enabled: boolean;
}

export interface ControlPlaneAuthResult {
  readonly ok: boolean;
  readonly userId?: string;
  readonly email?: string;
  readonly username?: string;
  readonly fullName?: string;
  readonly accessToken?: string;
  readonly refreshToken?: string;
  readonly requiresEmailConfirmation?: boolean;
  readonly error?: string;
}

export interface ControlPlaneSessionTokens {
  readonly accessToken: string;
  readonly refreshToken?: string;
  readonly userId?: string;
  readonly email?: string;
  readonly updatedAt: string;
}

export type UsernameAvailabilityResult =
  | { readonly status: "available" }
  | { readonly status: "taken" }
  | { readonly status: "error"; readonly error: string; readonly httpStatus?: number };

export interface MachineHeartbeatPayload {
  readonly machineId: string;
  readonly workspaceId: string;
  readonly status: "online" | "offline";
  readonly hostOrigin: string;
  readonly latencyMs: number | null;
  readonly revision: number;
  readonly activeStep?: string | null;
}

export type RemoteWorkspaceRole = "workspace_owner" | "workspace_admin" | "member";

export interface UpdateRemoteProfilePatch {
  readonly displayName?: string;
  readonly username?: string;
  readonly roleTitle?: string;
}

export interface RemoteWorkspaceRecord {
  readonly id: string;
  readonly name: string;
  readonly slug: string;
  readonly description: string;
  readonly defaultPhysicsEngine: "kinematic" | "mujoco";
  readonly defaultMotionProfile: "toppra" | "s_curve" | "smooth";
  readonly createdBy: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface RemoteWorkspaceMemberRecord {
  readonly workspaceId: string;
  readonly userId: string;
  readonly role: RemoteWorkspaceRole;
  readonly email: string;
  readonly username: string;
  readonly displayName: string;
  readonly joinedAt: string;
}

export interface RemoteMachineRecord {
  readonly id: string;
  readonly workspaceId: string;
  readonly teamId: string | null;
  readonly name: string;
  readonly slug: string;
  readonly archetype: "manipulator" | "mobile" | "gimbal" | "custom";
  readonly computeTarget: "local-runtime" | "edge-hardware";
  readonly robotYaml: string;
  readonly environmentYaml: string;
  readonly forkedFromRef: string | null;
  readonly publishedCommunityRef: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface RemoteControlPlaneSnapshot {
  readonly ok: boolean;
  readonly workspaces: readonly RemoteWorkspaceRecord[];
  readonly members: readonly RemoteWorkspaceMemberRecord[];
  readonly defaultTeamIdsByWorkspace: Readonly<Record<string, string>>;
  readonly machines: readonly RemoteMachineRecord[];
  readonly error?: string;
  readonly requiresMigration0003?: boolean;
}

export interface CreateRemoteWorkspaceInput {
  readonly id: string;
  readonly name: string;
  readonly slug: string;
  readonly description?: string;
  readonly defaultPhysicsEngine: "kinematic" | "mujoco";
  readonly defaultMotionProfile: "toppra" | "s_curve" | "smooth";
  readonly createdBy: string;
}

export interface UpdateRemoteWorkspacePatch {
  readonly name?: string;
  readonly slug?: string;
  readonly description?: string;
  readonly defaultPhysicsEngine?: "kinematic" | "mujoco";
  readonly defaultMotionProfile?: "toppra" | "s_curve" | "smooth";
}

export interface UpsertRemoteWorkspaceMemberInput {
  readonly workspaceId: string;
  readonly email: string;
  readonly username?: string;
  readonly role: RemoteWorkspaceRole;
}

export interface UpsertRemoteMachineInput {
  readonly id: string;
  readonly workspaceId: string;
  readonly teamId?: string | null;
  readonly name: string;
  readonly slug: string;
  readonly archetype: "manipulator" | "mobile" | "gimbal" | "custom";
  readonly computeTarget: "local-runtime" | "edge-hardware";
  readonly robotYaml: string;
  readonly environmentYaml: string;
  readonly forkedFromRef?: string | null;
  readonly publishedCommunityRef?: string | null;
}

export interface UpdateRemoteMachinePatch {
  readonly name?: string;
  readonly slug?: string;
  readonly archetype?: "manipulator" | "mobile" | "gimbal" | "custom";
  readonly computeTarget?: "local-runtime" | "edge-hardware";
  readonly robotYaml?: string;
  readonly environmentYaml?: string;
  readonly publishedCommunityRef?: string | null;
}

export interface ControlPlaneRepository {
  readonly provider: "local_preview" | "supabase";
  readonly configured: boolean;
  buildGoogleOAuthRedirectUrl(redirectTo: string): string | null;
  checkUsernameAvailable(username: string): Promise<UsernameAvailabilityResult>;
  getUserFromAccessToken(accessToken: string): Promise<ControlPlaneAuthResult>;
  refreshSession(refreshToken: string): Promise<ControlPlaneAuthResult>;
  signUpWithEmail(input: {
    readonly email: string;
    readonly password: string;
    readonly username: string;
    readonly fullName: string;
  }): Promise<ControlPlaneAuthResult>;
  signInWithEmail(input: {
    readonly email: string;
    readonly password: string;
  }): Promise<ControlPlaneAuthResult>;
  fetchControlPlaneSnapshot(accessToken: string): Promise<RemoteControlPlaneSnapshot>;
  createWorkspace(
    input: CreateRemoteWorkspaceInput,
    accessToken: string,
  ): Promise<{ readonly ok: boolean; readonly workspace?: RemoteWorkspaceRecord; readonly error?: string }>;
  updateWorkspace(
    workspaceId: string,
    patch: UpdateRemoteWorkspacePatch,
    accessToken: string,
  ): Promise<{ readonly ok: boolean; readonly workspace?: RemoteWorkspaceRecord; readonly error?: string }>;
  updateProfile(
    userId: string,
    patch: UpdateRemoteProfilePatch,
    accessToken: string,
  ): Promise<{ readonly ok: boolean; readonly error?: string }>;
  deleteWorkspace(
    workspaceId: string,
    accessToken: string,
  ): Promise<{ readonly ok: boolean; readonly error?: string }>;
  upsertWorkspaceMember(
    input: UpsertRemoteWorkspaceMemberInput,
    accessToken: string,
  ): Promise<{
    readonly ok: boolean;
    readonly member?: RemoteWorkspaceMemberRecord;
    readonly error?: string;
  }>;
  removeWorkspaceMember(
    workspaceId: string,
    userId: string,
    accessToken: string,
  ): Promise<{ readonly ok: boolean; readonly error?: string }>;
  upsertMachine(
    input: UpsertRemoteMachineInput,
    accessToken: string,
  ): Promise<{ readonly ok: boolean; readonly machine?: RemoteMachineRecord; readonly error?: string }>;
  updateMachine(
    machineId: string,
    patch: UpdateRemoteMachinePatch,
    accessToken: string,
  ): Promise<{ readonly ok: boolean; readonly machine?: RemoteMachineRecord; readonly error?: string }>;
  deleteMachine(
    machineId: string,
    accessToken: string,
  ): Promise<{ readonly ok: boolean; readonly error?: string }>;
  publishCommunityMachine(
    pkg: CommunityMachinePackage,
    accessToken?: string | null,
  ): Promise<{ readonly ok: boolean; readonly error?: string }>;
  sendMachineHeartbeat(
    payload: MachineHeartbeatPayload,
    accessToken?: string | null,
  ): Promise<void>;
}

const SESSION_TOKENS_STORAGE_KEY = "hiyelx.control-plane.session.v1";
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string | null | undefined): boolean {
  return typeof value === "string" && UUID_PATTERN.test(value.trim());
}

export function extractUserIdFromJwt(token: string | null | undefined): string | null {
  if (!token) return null;
  const parts = token.trim().split(".");
  if (parts.length !== 3 || !parts[1]) return null;
  try {
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), "=");
    const jsonText =
      typeof atob === "function"
        ? atob(padded)
        : Buffer.from(padded, "base64").toString("utf8");
    const payload = JSON.parse(jsonText) as Record<string, unknown>;
    const sub = typeof payload["sub"] === "string" ? payload["sub"].trim() : "";
    return isUuid(sub) ? sub : null;
  } catch {
    return null;
  }
}

export function generateControlPlaneUuid(): string {
  const cryptoObj = globalThis.crypto;
  if (cryptoObj && typeof cryptoObj.randomUUID === "function") {
    return cryptoObj.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (cryptoObj && typeof cryptoObj.getRandomValues === "function") {
    cryptoObj.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function normalizeControlPlaneSlug(raw: string, fallbackPrefix = "machine"): string {
  let slug = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (!slug || !/^[a-z0-9]/.test(slug)) {
    slug = `${fallbackPrefix}-cell`;
  }
  if (slug.length < 2) {
    slug = `${slug}-1`;
  }
  return slug.slice(0, 63).replace(/-+$/, "") || `${fallbackPrefix}-1`;
}

export function loadControlPlaneSessionTokens(): ControlPlaneSessionTokens | null {
  try {
    if (typeof window === "undefined") return null;
    const raw = window.localStorage.getItem(SESSION_TOKENS_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ControlPlaneSessionTokens>;
    if (!parsed.accessToken || parsed.accessToken.trim().length < 20) return null;
    return {
      accessToken: parsed.accessToken.trim(),
      ...(parsed.refreshToken?.trim() ? { refreshToken: parsed.refreshToken.trim() } : {}),
      ...(parsed.userId?.trim() ? { userId: parsed.userId.trim() } : {}),
      ...(parsed.email?.trim() ? { email: parsed.email.trim().toLowerCase() } : {}),
      updatedAt: parsed.updatedAt ?? new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function saveControlPlaneSessionTokens(tokens: ControlPlaneSessionTokens): void {
  try {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(SESSION_TOKENS_STORAGE_KEY, JSON.stringify(tokens));
  } catch {
    // Ignore storage quota or private-mode restrictions.
  }
}

export function clearControlPlaneSessionTokens(): void {
  try {
    if (typeof window === "undefined") return;
    window.localStorage.removeItem(SESSION_TOKENS_STORAGE_KEY);
  } catch {
    // Ignore storage errors.
  }
}

function looksLikeJwt(token: string): boolean {
  const parts = token.trim().split(".");
  return parts.length === 3 && parts.every((p) => p.length > 0);
}

async function safeParseJson(resp: Response): Promise<unknown> {
  const text = await resp.text();
  if (!text.trim()) return {};
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return { message: text.slice(0, 240) };
  }
}

async function safeParseJsonRecord(resp: Response): Promise<Record<string, unknown>> {
  const parsed = await safeParseJson(resp);
  return parsed && typeof parsed === "object" && !Array.isArray(parsed)
    ? (parsed as Record<string, unknown>)
    : {};
}

function isRecursiveRlsError(text: string): boolean {
  return /infinite recursion detected in policy|42P17/i.test(text);
}

function extractSupabaseError(data: Record<string, unknown>, fallback: string): string {
  const raw =
    data["msg"] ?? data["error_description"] ?? data["message"] ?? data["error"] ?? fallback;
  const text = String(raw || fallback).trim();
  if (/profiles_username_key|duplicate key.*username/i.test(text)) {
    return "That @username is already taken. Please choose another handle.";
  }
  if (/invalid path specified in request url/i.test(text)) {
    return "Invalid Supabase URL configuration. Set VITE_SUPABASE_URL to your project root (https://<project-ref>.supabase.co) without /rest/v1 or /auth/v1.";
  }
  if (isRecursiveRlsError(text)) {
    return "Supabase RLS policy needs migration 0003. Run supabase/migrations/0003_workspace_scoped_machines.sql in Supabase SQL Editor.";
  }
  if (/null value in column "team_id".*violates not-null constraint/i.test(text)) {
    return "Supabase machines.team_id still has NOT NULL constraint. Run supabase/migrations/0004_simplify_roles_and_verify_relations.sql in Supabase SQL Editor.";
  }
  if (/workspace_members_role_check/i.test(text)) {
    return "Supabase workspace_members role check needs migration 0004. Run supabase/migrations/0004_simplify_roles_and_verify_relations.sql in Supabase SQL Editor.";
  }
  if (/workspaces_slug_key|duplicate key.*workspaces.*slug/i.test(text)) {
    return "That workspace URL slug is already taken. Choose another slug.";
  }
  return text || fallback;
}

export function normalizeRemoteWorkspaceRole(raw: unknown): RemoteWorkspaceRole {
  if (raw === "workspace_owner" || raw === "workspace_admin" || raw === "member") {
    return raw;
  }
  return "member";
}

function normalizeRemoteArchetype(raw: unknown): "manipulator" | "mobile" | "gimbal" | "custom" {
  if (raw === "manipulator" || raw === "mobile" || raw === "gimbal" || raw === "custom") {
    return raw;
  }
  return "custom";
}

function normalizeRemoteComputeTarget(raw: unknown): "local-runtime" | "edge-hardware" {
  return raw === "edge-hardware" ? "edge-hardware" : "local-runtime";
}

function mapRemoteWorkspaceRow(row: Record<string, unknown>): RemoteWorkspaceRecord | null {
  const id = typeof row["id"] === "string" ? row["id"].trim() : "";
  if (!id) return null;
  const name = typeof row["name"] === "string" && row["name"].trim() ? row["name"].trim() : "Workspace";
  const slug =
    typeof row["slug"] === "string" && row["slug"].trim()
      ? row["slug"].trim()
      : normalizeControlPlaneSlug(name, "workspace");
  const rawEngine = row["default_physics_engine"];
  const defaultPhysicsEngine: "kinematic" | "mujoco" =
    rawEngine === "mujoco" ? "mujoco" : "kinematic";
  const rawMotion = row["default_motion_profile"];
  const defaultMotionProfile =
    rawMotion === "s_curve" || rawMotion === "smooth" ? rawMotion : "toppra";
  return {
    id,
    name,
    slug,
    description: typeof row["description"] === "string" ? row["description"] : "",
    defaultPhysicsEngine,
    defaultMotionProfile,
    createdBy: typeof row["created_by"] === "string" ? row["created_by"] : null,
    createdAt:
      typeof row["created_at"] === "string" ? row["created_at"] : new Date().toISOString(),
    updatedAt:
      typeof row["updated_at"] === "string" ? row["updated_at"] : new Date().toISOString(),
  };
}

function mapRemoteMachineRow(row: Record<string, unknown>): RemoteMachineRecord | null {
  const id = typeof row["id"] === "string" ? row["id"].trim() : "";
  const workspaceId = typeof row["workspace_id"] === "string" ? row["workspace_id"].trim() : "";
  if (!id || !workspaceId) return null;
  const name = typeof row["name"] === "string" && row["name"].trim() ? row["name"].trim() : "HIYELX Machine";
  const slug =
    typeof row["slug"] === "string" && row["slug"].trim()
      ? row["slug"].trim()
      : normalizeControlPlaneSlug(name, "machine");
  return {
    id,
    workspaceId,
    teamId: typeof row["team_id"] === "string" && row["team_id"].trim() ? row["team_id"].trim() : null,
    name,
    slug,
    archetype: normalizeRemoteArchetype(row["archetype"]),
    computeTarget: normalizeRemoteComputeTarget(row["compute_target"]),
    robotYaml: typeof row["robot_yaml"] === "string" ? row["robot_yaml"] : "",
    environmentYaml: typeof row["environment_yaml"] === "string" ? row["environment_yaml"] : "",
    forkedFromRef:
      typeof row["forked_from_ref"] === "string" && row["forked_from_ref"].trim()
        ? row["forked_from_ref"].trim()
        : null,
    publishedCommunityRef:
      typeof row["published_community_ref"] === "string" && row["published_community_ref"].trim()
        ? row["published_community_ref"].trim()
        : null,
    createdAt:
      typeof row["created_at"] === "string" ? row["created_at"] : new Date().toISOString(),
    updatedAt:
      typeof row["updated_at"] === "string" ? row["updated_at"] : new Date().toISOString(),
  };
}

export function normalizeSupabaseProjectUrl(raw: string): string {
  let cleaned = raw.trim().replace(/^['"]+|['"]+$/g, "").trim();
  if (!cleaned) return "";
  if (!/^https?:\/\//i.test(cleaned) && /^[a-z0-9.-]+\.[a-z]{2,}(\/|$)/i.test(cleaned)) {
    cleaned = `https://${cleaned}`;
  }
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return "";
    }
    if (parsed.hostname === "supabase.com" || parsed.hostname === "app.supabase.com") {
      const match = /^\/(?:dashboard\/)?project\/([a-z0-9-]+)/i.exec(parsed.pathname);
      if (match?.[1]) {
        return `https://${match[1].toLowerCase()}.supabase.co`;
      }
      return "";
    }
    return parsed.origin;
  } catch {
    return "";
  }
}

export function parseSupabaseOAuthHash(
  hash: string,
): { readonly accessToken: string; readonly refreshToken?: string } | null {
  const cleaned = hash.replace(/^#/, "");
  if (!cleaned || !cleaned.includes("access_token=")) return null;
  const params = new URLSearchParams(cleaned);
  const accessToken = params.get("access_token")?.trim();
  if (!accessToken || accessToken.length < 20) return null;
  const refreshToken = params.get("refresh_token")?.trim();
  return {
    accessToken,
    ...(refreshToken ? { refreshToken } : {}),
  };
}

export function resolveSupabaseEnvConfig(
  envOverride?: Readonly<Record<string, string | undefined>>,
): SupabaseEnvConfig {
  const env =
    envOverride ??
    (import.meta as unknown as { readonly env?: Record<string, string | undefined> }).env;
  const url = normalizeSupabaseProjectUrl(env?.["VITE_SUPABASE_URL"] ?? "");
  const anonKey = (env?.["VITE_SUPABASE_ANON_KEY"] ?? "")
    .trim()
    .replace(/^['"]+|['"]+$/g, "")
    .trim();
  return {
    url,
    anonKey,
    enabled: Boolean(url.startsWith("https://") && anonKey.length > 16),
  };
}

export class LocalPreviewControlPlane implements ControlPlaneRepository {
  readonly provider = "local_preview" as const;
  readonly configured = false;

  buildGoogleOAuthRedirectUrl(): string | null {
    return null;
  }

  async checkUsernameAvailable(): Promise<UsernameAvailabilityResult> {
    return { status: "available" };
  }

  async getUserFromAccessToken(): Promise<ControlPlaneAuthResult> {
    return { ok: false, error: "Supabase control plane is not configured." };
  }

  async refreshSession(): Promise<ControlPlaneAuthResult> {
    return { ok: false, error: "Supabase control plane is not configured." };
  }

  async signUpWithEmail(input: {
    readonly email: string;
    readonly password: string;
    readonly username: string;
    readonly fullName: string;
  }): Promise<ControlPlaneAuthResult> {
    return {
      ok: true,
      email: input.email,
      username: input.username,
      fullName: input.fullName,
    };
  }

  async signInWithEmail(input: {
    readonly email: string;
    readonly password: string;
  }): Promise<ControlPlaneAuthResult> {
    return { ok: true, email: input.email };
  }

  async fetchControlPlaneSnapshot(): Promise<RemoteControlPlaneSnapshot> {
    return {
      ok: true,
      workspaces: [],
      members: [],
      defaultTeamIdsByWorkspace: {},
      machines: [],
    };
  }

  async createWorkspace(): Promise<{ readonly ok: boolean }> {
    return { ok: true };
  }

  async updateWorkspace(): Promise<{ readonly ok: boolean }> {
    return { ok: true };
  }

  async updateProfile(): Promise<{ readonly ok: boolean }> {
    return { ok: true };
  }

  async deleteWorkspace(): Promise<{ readonly ok: boolean }> {
    return { ok: true };
  }

  async upsertWorkspaceMember(): Promise<{ readonly ok: boolean }> {
    return { ok: true };
  }

  async removeWorkspaceMember(): Promise<{ readonly ok: boolean }> {
    return { ok: true };
  }

  async upsertMachine(): Promise<{ readonly ok: boolean }> {
    return { ok: true };
  }

  async updateMachine(): Promise<{ readonly ok: boolean }> {
    return { ok: true };
  }

  async deleteMachine(): Promise<{ readonly ok: boolean }> {
    return { ok: true };
  }

  async publishCommunityMachine(): Promise<{ readonly ok: boolean }> {
    return { ok: true };
  }

  async sendMachineHeartbeat(): Promise<void> {
    // No-op in local offline preview mode.
  }
}

export class SupabaseControlPlane implements ControlPlaneRepository {
  readonly provider = "supabase" as const;
  readonly configured = true;
  private readonly url: string;
  private readonly anonKey: string;

  constructor(config: SupabaseEnvConfig) {
    this.url = normalizeSupabaseProjectUrl(config.url) || config.url.trim().replace(/\/+$/, "");
    this.anonKey = config.anonKey.trim().replace(/^['"]+|['"]+$/g, "").trim();
  }

  private headers(accessToken?: string | null): Record<string, string> {
    const out: Record<string, string> = {
      apikey: this.anonKey,
      "Content-Type": "application/json",
    };
    // Modern Supabase publishable keys (`sb_publishable_...`) must NOT be sent as
    // `Authorization: Bearer <key>` because PostgREST strictly requires a 3-segment JWT there.
    const bearer = accessToken?.trim() || (looksLikeJwt(this.anonKey) ? this.anonKey : "");
    if (bearer) {
      out["Authorization"] = `Bearer ${bearer}`;
    }
    return out;
  }

  private async fetchProfileRow(
    userId: string,
    accessToken?: string | null,
  ): Promise<{ readonly username?: string; readonly displayName?: string } | null> {
    if (!userId) return null;
    try {
      const resp = await fetch(
        `${this.url}/rest/v1/profiles?select=username,display_name&id=eq.${encodeURIComponent(userId)}&limit=1`,
        {
          method: "GET",
          headers: this.headers(accessToken),
        },
      );
      if (!resp.ok) return null;
      const rows = (await resp.json()) as Record<string, unknown>[];
      const row = Array.isArray(rows) ? rows[0] : undefined;
      if (!row) return null;
      return {
        ...(typeof row["username"] === "string" && row["username"].trim()
          ? { username: row["username"].trim().toLowerCase() }
          : {}),
        ...(typeof row["display_name"] === "string" && row["display_name"].trim()
          ? { displayName: row["display_name"].trim() }
          : {}),
      };
    } catch {
      return null;
    }
  }

  buildGoogleOAuthRedirectUrl(redirectTo: string): string {
    const params = new URLSearchParams({
      provider: "google",
      redirect_to: redirectTo,
    });
    return `${this.url}/auth/v1/authorize?${params.toString()}`;
  }

  async checkUsernameAvailable(username: string): Promise<UsernameAvailabilityResult> {
    const clean = encodeURIComponent(username.trim().toLowerCase());
    try {
      const resp = await fetch(
        `${this.url}/rest/v1/profiles?select=username&username=eq.${clean}&limit=1`,
        {
          method: "GET",
          headers: this.headers(),
        },
      );
      if (!resp.ok) {
        let detail = `HTTP ${resp.status}`;
        try {
          const body = (await resp.json()) as Record<string, unknown>;
          detail = extractSupabaseError(body, detail);
        } catch {
          // Keep HTTP status fallback.
        }
        return {
          status: "error",
          httpStatus: resp.status,
          error: detail,
        };
      }
      const rows = (await resp.json()) as unknown[];
      return Array.isArray(rows) && rows.length === 0
        ? { status: "available" }
        : { status: "taken" };
    } catch (err) {
      return {
        status: "error",
        error: err instanceof Error ? err.message : "Network error checking username.",
      };
    }
  }

  async getUserFromAccessToken(accessToken: string): Promise<ControlPlaneAuthResult> {
    const resp = await fetch(`${this.url}/auth/v1/user`, {
      method: "GET",
      headers: this.headers(accessToken),
    });
    const data = await safeParseJsonRecord(resp);
    if (!resp.ok) {
      return {
        ok: false,
        error: extractSupabaseError(data, "Could not verify session."),
      };
    }
    const userId = String(data["id"] ?? "");
    const meta = (data["user_metadata"] ?? {}) as Record<string, unknown>;
    const dbProfile = await this.fetchProfileRow(userId, accessToken);
    const email = String(data["email"] ?? "").trim().toLowerCase();
    const fullName = String(
      dbProfile?.displayName ??
        meta["full_name"] ??
        meta["name"] ??
        (email.split("@")[0] || "HIYELX User"),
    ).trim();
    const username =
      dbProfile?.username ??
      (typeof meta["username"] === "string" && meta["username"].trim()
        ? meta["username"].trim().toLowerCase()
        : undefined);
    return {
      ok: true,
      userId,
      email,
      fullName,
      accessToken,
      ...(username ? { username } : {}),
    };
  }

  async refreshSession(refreshToken: string): Promise<ControlPlaneAuthResult> {
    const resp = await fetch(`${this.url}/auth/v1/token?grant_type=refresh_token`, {
      method: "POST",
      headers: this.headers(),
      body: JSON.stringify({ refresh_token: refreshToken }),
    });
    const data = await safeParseJsonRecord(resp);
    if (!resp.ok) {
      return {
        ok: false,
        error: extractSupabaseError(data, "Session refresh failed."),
      };
    }
    const user = (data["user"] ?? {}) as Record<string, unknown>;
    const meta = (user["user_metadata"] ?? {}) as Record<string, unknown>;
    const userId = String(user["id"] ?? "");
    const accessToken = typeof data["access_token"] === "string" ? data["access_token"] : undefined;
    const nextRefresh =
      typeof data["refresh_token"] === "string" ? data["refresh_token"] : refreshToken;
    const dbProfile = accessToken ? await this.fetchProfileRow(userId, accessToken) : null;
    const email = String(user["email"] ?? "").trim().toLowerCase();
    const username =
      dbProfile?.username ??
      (typeof meta["username"] === "string" && meta["username"].trim()
        ? meta["username"].trim().toLowerCase()
        : undefined);
    const fullName =
      dbProfile?.displayName ??
      (typeof meta["full_name"] === "string" && meta["full_name"].trim()
        ? meta["full_name"].trim()
        : undefined);
    return {
      ok: Boolean(accessToken),
      userId,
      email,
      ...(username ? { username } : {}),
      ...(fullName ? { fullName } : {}),
      ...(accessToken ? { accessToken } : {}),
      ...(nextRefresh ? { refreshToken: nextRefresh } : {}),
    };
  }

  async signUpWithEmail(input: {
    readonly email: string;
    readonly password: string;
    readonly username: string;
    readonly fullName: string;
  }): Promise<ControlPlaneAuthResult> {
    const cleanEmail = input.email.trim().toLowerCase();
    const cleanUsername = input.username.trim().toLowerCase();
    const cleanFullName = input.fullName.trim() || cleanUsername;
    const resp = await fetch(`${this.url}/auth/v1/signup`, {
      method: "POST",
      headers: this.headers(),
      body: JSON.stringify({
        email: cleanEmail,
        password: input.password,
        data: {
          username: cleanUsername,
          full_name: cleanFullName,
          accepted_terms_at: new Date().toISOString(),
        },
      }),
    });
    const data = await safeParseJsonRecord(resp);
    if (!resp.ok) {
      return {
        ok: false,
        error: extractSupabaseError(data, "Registration failed."),
      };
    }
    const user = (data["user"] ?? data) as Record<string, unknown>;
    const identities = user["identities"];
    if (Array.isArray(identities) && identities.length === 0) {
      return {
        ok: false,
        error: "An account with this email already exists. Please sign in.",
      };
    }
    const session = (data["session"] ?? null) as Record<string, unknown> | null;
    const accessToken =
      typeof data["access_token"] === "string"
        ? data["access_token"]
        : typeof session?.["access_token"] === "string"
          ? session["access_token"]
          : undefined;
    const refreshToken =
      typeof data["refresh_token"] === "string"
        ? data["refresh_token"]
        : typeof session?.["refresh_token"] === "string"
          ? session["refresh_token"]
          : undefined;
    return {
      ok: true,
      userId: String(user["id"] ?? ""),
      email: String(user["email"] ?? cleanEmail),
      username: cleanUsername,
      fullName: cleanFullName,
      requiresEmailConfirmation: !accessToken,
      ...(accessToken ? { accessToken } : {}),
      ...(refreshToken ? { refreshToken } : {}),
    };
  }

  async signInWithEmail(input: {
    readonly email: string;
    readonly password: string;
  }): Promise<ControlPlaneAuthResult> {
    const cleanEmail = input.email.trim().toLowerCase();
    const resp = await fetch(`${this.url}/auth/v1/token?grant_type=password`, {
      method: "POST",
      headers: this.headers(),
      body: JSON.stringify({
        email: cleanEmail,
        password: input.password,
      }),
    });
    const data = await safeParseJsonRecord(resp);
    if (!resp.ok) {
      return {
        ok: false,
        error: extractSupabaseError(data, "Invalid email or password."),
      };
    }
    const user = (data["user"] ?? {}) as Record<string, unknown>;
    const meta = (user["user_metadata"] ?? {}) as Record<string, unknown>;
    const userId = String(user["id"] ?? "");
    const accessToken = typeof data["access_token"] === "string" ? data["access_token"] : undefined;
    const refreshToken =
      typeof data["refresh_token"] === "string" ? data["refresh_token"] : undefined;
    const dbProfile = await this.fetchProfileRow(userId, accessToken);
    const username =
      dbProfile?.username ??
      (typeof meta["username"] === "string" && meta["username"].trim()
        ? meta["username"].trim().toLowerCase()
        : undefined);
    const fullName =
      dbProfile?.displayName ??
      (typeof meta["full_name"] === "string" && meta["full_name"].trim()
        ? meta["full_name"].trim()
        : undefined);
    return {
      ok: true,
      userId,
      email: String(user["email"] ?? cleanEmail),
      ...(username ? { username } : {}),
      ...(fullName ? { fullName } : {}),
      ...(accessToken ? { accessToken } : {}),
      ...(refreshToken ? { refreshToken } : {}),
    };
  }

  async fetchControlPlaneSnapshot(accessToken: string): Promise<RemoteControlPlaneSnapshot> {
    if (!accessToken.trim()) {
      return {
        ok: false,
        workspaces: [],
        members: [],
        defaultTeamIdsByWorkspace: {},
        machines: [],
        error: "Missing Supabase access token. Please sign in again.",
      };
    }

    try {
      const headers = this.headers(accessToken);
      const [wsResp, memResp, machResp, teamResp] = await Promise.all([
        fetch(
          `${this.url}/rest/v1/workspaces?select=id,name,slug,description,default_physics_engine,default_motion_profile,created_by,created_at,updated_at&order=created_at.asc`,
          { method: "GET", headers },
        ),
        fetch(
          `${this.url}/rest/v1/workspace_members?select=workspace_id,user_id,role,joined_at,profile:profiles!workspace_members_user_id_fkey(email,username,display_name)&order=joined_at.asc`,
          { method: "GET", headers },
        ),
        fetch(
          `${this.url}/rest/v1/machines?select=id,workspace_id,team_id,name,slug,archetype,compute_target,robot_yaml,environment_yaml,forked_from_ref,published_community_ref,created_at,updated_at&order=created_at.asc`,
          { method: "GET", headers },
        ),
        fetch(`${this.url}/rest/v1/teams?select=id,workspace_id&order=created_at.asc`, {
          method: "GET",
          headers,
        }).catch(() => null),
      ]);

      if (!wsResp.ok) {
        const body = await safeParseJsonRecord(wsResp);
        const rawErr = String(body["message"] ?? body["error"] ?? `HTTP ${wsResp.status}`);
        return {
          ok: false,
          workspaces: [],
          members: [],
          defaultTeamIdsByWorkspace: {},
          machines: [],
          error: extractSupabaseError(body, `Failed to load workspaces (${wsResp.status}).`),
          requiresMigration0003: isRecursiveRlsError(rawErr),
        };
      }

      if (!machResp.ok) {
        const body = await safeParseJsonRecord(machResp);
        const rawErr = String(body["message"] ?? body["error"] ?? `HTTP ${machResp.status}`);
        return {
          ok: false,
          workspaces: [],
          members: [],
          defaultTeamIdsByWorkspace: {},
          machines: [],
          error: extractSupabaseError(body, `Failed to load machines (${machResp.status}).`),
          requiresMigration0003: isRecursiveRlsError(rawErr),
        };
      }

      const wsRaw = await safeParseJson(wsResp);
      const workspaces: RemoteWorkspaceRecord[] = Array.isArray(wsRaw)
        ? wsRaw
            .map((row) =>
              row && typeof row === "object"
                ? mapRemoteWorkspaceRow(row as Record<string, unknown>)
                : null,
            )
            .filter((item): item is RemoteWorkspaceRecord => item !== null)
        : [];

      const machRaw = await safeParseJson(machResp);
      const machines: RemoteMachineRecord[] = Array.isArray(machRaw)
        ? machRaw
            .map((row) =>
              row && typeof row === "object"
                ? mapRemoteMachineRow(row as Record<string, unknown>)
                : null,
            )
            .filter((item): item is RemoteMachineRecord => item !== null)
        : [];

      let members: RemoteWorkspaceMemberRecord[] = [];
      if (memResp.ok) {
        const memRaw = await safeParseJson(memResp);
        if (Array.isArray(memRaw)) {
          members = memRaw
            .map((item): RemoteWorkspaceMemberRecord | null => {
              if (!item || typeof item !== "object") return null;
              const row = item as Record<string, unknown>;
              const workspaceId =
                typeof row["workspace_id"] === "string" ? row["workspace_id"].trim() : "";
              const userId = typeof row["user_id"] === "string" ? row["user_id"].trim() : "";
              if (!workspaceId || !userId) return null;
              const profRaw = row["profile"] ?? row["profiles"];
              const prof =
                profRaw && typeof profRaw === "object" && !Array.isArray(profRaw)
                  ? (profRaw as Record<string, unknown>)
                  : Array.isArray(profRaw) && profRaw[0] && typeof profRaw[0] === "object"
                    ? (profRaw[0] as Record<string, unknown>)
                    : {};
              const email =
                typeof prof["email"] === "string" ? prof["email"].trim().toLowerCase() : "";
              const username =
                typeof prof["username"] === "string" ? prof["username"].trim().toLowerCase() : "";
              const displayName =
                typeof prof["display_name"] === "string" && prof["display_name"].trim()
                  ? prof["display_name"].trim()
                  : username || email.split("@")[0] || "Workspace Member";
              return {
                workspaceId,
                userId,
                role: normalizeRemoteWorkspaceRole(row["role"]),
                email,
                username,
                displayName,
                joinedAt:
                  typeof row["joined_at"] === "string"
                    ? row["joined_at"]
                    : typeof row["created_at"] === "string"
                      ? row["created_at"]
                      : new Date().toISOString(),
              };
            })
            .filter((m): m is RemoteWorkspaceMemberRecord => m !== null);
        }
      } else {
        const memErr = await safeParseJsonRecord(memResp);
        const rawErr = String(memErr["message"] ?? memErr["error"] ?? "");
        if (isRecursiveRlsError(rawErr)) {
          return {
            ok: false,
            workspaces,
            members: [],
            defaultTeamIdsByWorkspace: {},
            machines,
            error: extractSupabaseError(memErr, "Failed to load workspace members."),
            requiresMigration0003: true,
          };
        }
        // Fallback: plain workspace_members + profiles batch lookup if FK embed name differs
        const plainMemResp = await fetch(
          `${this.url}/rest/v1/workspace_members?select=workspace_id,user_id,role,joined_at&order=joined_at.asc`,
          { method: "GET", headers },
        ).catch(() => null);
        if (plainMemResp && plainMemResp.ok) {
          const plainRows = await safeParseJson(plainMemResp);
          if (Array.isArray(plainRows)) {
            const validRows = plainRows.filter(
              (r): r is Record<string, unknown> => Boolean(r && typeof r === "object"),
            );
            const userIds = Array.from(
              new Set(
                validRows
                  .map((r) => (typeof r["user_id"] === "string" ? r["user_id"].trim() : ""))
                  .filter((id) => isUuid(id)),
              ),
            );
            const profilesById = new Map<string, Record<string, unknown>>();
            if (userIds.length > 0) {
              const profResp = await fetch(
                `${this.url}/rest/v1/profiles?select=id,email,username,display_name&id=in.(${userIds.join(",")})`,
                { method: "GET", headers },
              ).catch(() => null);
              if (profResp && profResp.ok) {
                const profRows = await safeParseJson(profResp);
                if (Array.isArray(profRows)) {
                  for (const pr of profRows) {
                    if (pr && typeof pr === "object" && typeof (pr as Record<string, unknown>)["id"] === "string") {
                      profilesById.set(
                        String((pr as Record<string, unknown>)["id"]).trim(),
                        pr as Record<string, unknown>,
                      );
                    }
                  }
                }
              }
            }
            members = validRows
              .map((row): RemoteWorkspaceMemberRecord | null => {
                const workspaceId =
                  typeof row["workspace_id"] === "string" ? row["workspace_id"].trim() : "";
                const userId = typeof row["user_id"] === "string" ? row["user_id"].trim() : "";
                if (!workspaceId || !userId) return null;
                const prof = profilesById.get(userId) ?? {};
                const email =
                  typeof prof["email"] === "string" ? prof["email"].trim().toLowerCase() : "";
                const username =
                  typeof prof["username"] === "string" ? prof["username"].trim().toLowerCase() : "";
                const displayName =
                  typeof prof["display_name"] === "string" && prof["display_name"].trim()
                    ? prof["display_name"].trim()
                    : username || email.split("@")[0] || "Workspace Member";
                return {
                  workspaceId,
                  userId,
                  role: normalizeRemoteWorkspaceRole(row["role"]),
                  email,
                  username,
                  displayName,
                  joinedAt:
                    typeof row["joined_at"] === "string"
                      ? row["joined_at"]
                      : new Date().toISOString(),
                };
              })
              .filter((m): m is RemoteWorkspaceMemberRecord => m !== null);
          }
        }
      }

      const defaultTeamIdsByWorkspace: Record<string, string> = {};
      if (teamResp && teamResp.ok) {
        const teamRaw = await safeParseJson(teamResp);
        if (Array.isArray(teamRaw)) {
          for (const item of teamRaw) {
            if (!item || typeof item !== "object") continue;
            const row = item as Record<string, unknown>;
            const wsId = typeof row["workspace_id"] === "string" ? row["workspace_id"].trim() : "";
            const teamId = typeof row["id"] === "string" ? row["id"].trim() : "";
            if (wsId && teamId && !defaultTeamIdsByWorkspace[wsId]) {
              defaultTeamIdsByWorkspace[wsId] = teamId;
            }
          }
        }
      }

      return {
        ok: true,
        workspaces,
        members,
        defaultTeamIdsByWorkspace,
        machines,
      };
    } catch (err) {
      return {
        ok: false,
        workspaces: [],
        members: [],
        defaultTeamIdsByWorkspace: {},
        machines: [],
        error: err instanceof Error ? err.message : "Network error loading Supabase data.",
      };
    }
  }

  async createWorkspace(
    input: CreateRemoteWorkspaceInput,
    accessToken: string,
  ): Promise<{ readonly ok: boolean; readonly workspace?: RemoteWorkspaceRecord; readonly error?: string }> {
    if (!isUuid(input.createdBy)) {
      return {
        ok: false,
        error: "Supabase user ID is missing or invalid. Sign out and sign in again to sync.",
      };
    }
    const baseSlug = normalizeControlPlaneSlug(input.slug || input.name, "workspace");
    const attemptCreate = async (slug: string) =>
      fetch(`${this.url}/rest/v1/workspaces`, {
        method: "POST",
        headers: {
          ...this.headers(accessToken),
          Prefer: "return=representation",
        },
        body: JSON.stringify({
          id: input.id,
          name: input.name.trim() || "Workspace",
          slug,
          description: input.description ?? "",
          default_physics_engine: input.defaultPhysicsEngine,
          default_motion_profile: input.defaultMotionProfile,
          created_by: input.createdBy,
        }),
      });

    try {
      let resp = await attemptCreate(baseSlug);
      if (!resp.ok) {
        const errBody = await safeParseJsonRecord(resp);
        const rawErr = String(errBody["message"] ?? errBody["details"] ?? errBody["error"] ?? "");
        if (/workspaces_slug_key|duplicate key.*slug/i.test(rawErr)) {
          const uniqueSlug = normalizeControlPlaneSlug(
            `${baseSlug.slice(0, 54)}-${input.id.slice(0, 6)}`,
            "workspace",
          );
          resp = await attemptCreate(uniqueSlug);
          if (!resp.ok) {
            const retryBody = await safeParseJsonRecord(resp);
            return {
              ok: false,
              error: extractSupabaseError(retryBody, `Create workspace failed (${resp.status}).`),
            };
          }
        } else {
          return {
            ok: false,
            error: extractSupabaseError(errBody, `Create workspace failed (${resp.status}).`),
          };
        }
      }
      const rows = await safeParseJson(resp);
      const first = Array.isArray(rows) ? rows[0] : rows;
      const mapped =
        first && typeof first === "object"
          ? mapRemoteWorkspaceRow(first as Record<string, unknown>)
          : null;
      if (!mapped) {
        return {
          ok: false,
          error: "Supabase created workspace returned 0 rows. Run migration 0004 in Supabase SQL Editor.",
        };
      }
      // Best-effort idempotent membership ensure (trigger `on_workspace_created` handles this after 0003/0004).
      await fetch(`${this.url}/rest/v1/workspace_members?on_conflict=workspace_id,user_id`, {
        method: "POST",
        headers: {
          ...this.headers(accessToken),
          Prefer: "resolution=merge-duplicates",
        },
        body: JSON.stringify({
          workspace_id: mapped.id,
          user_id: input.createdBy,
          role: "workspace_owner",
          all_teams_access: true,
        }),
      }).catch(() => undefined);

      return {
        ok: true,
        workspace: mapped,
      };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : "Network error creating workspace.",
      };
    }
  }

  async updateWorkspace(
    workspaceId: string,
    patch: UpdateRemoteWorkspacePatch,
    accessToken: string,
  ): Promise<{ readonly ok: boolean; readonly workspace?: RemoteWorkspaceRecord; readonly error?: string }> {
    if (!isUuid(workspaceId)) {
      return {
        ok: false,
        error: "Workspace is not synced with Supabase yet. Click Retry Sync or Sign In first.",
      };
    }
    const payload: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };
    if (patch.name !== undefined) payload["name"] = patch.name.trim();
    if (patch.slug !== undefined) {
      payload["slug"] = normalizeControlPlaneSlug(patch.slug, "workspace");
    }
    if (patch.description !== undefined) payload["description"] = patch.description;
    if (patch.defaultPhysicsEngine !== undefined) {
      payload["default_physics_engine"] = patch.defaultPhysicsEngine;
    }
    if (patch.defaultMotionProfile !== undefined) {
      payload["default_motion_profile"] = patch.defaultMotionProfile;
    }
    try {
      const resp = await fetch(
        `${this.url}/rest/v1/workspaces?id=eq.${encodeURIComponent(workspaceId)}`,
        {
          method: "PATCH",
          headers: {
            ...this.headers(accessToken),
            Prefer: "return=representation",
          },
          body: JSON.stringify(payload),
        },
      );
      if (!resp.ok) {
        const body = await safeParseJsonRecord(resp);
        return {
          ok: false,
          error: extractSupabaseError(body, `Update workspace failed (${resp.status}).`),
        };
      }
      const rows = await safeParseJson(resp);
      if (Array.isArray(rows) && rows.length === 0) {
        return {
          ok: false,
          error:
            "Supabase updated 0 workspace rows. Check Owner/Admin permissions or run migration 0004.",
        };
      }
      const first = Array.isArray(rows) ? rows[0] : rows;
      const mapped =
        first && typeof first === "object"
          ? mapRemoteWorkspaceRow(first as Record<string, unknown>)
          : null;
      return {
        ok: true,
        ...(mapped ? { workspace: mapped } : {}),
      };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : "Network error updating workspace.",
      };
    }
  }

  async updateProfile(
    userId: string,
    patch: UpdateRemoteProfilePatch,
    accessToken: string,
  ): Promise<{ readonly ok: boolean; readonly error?: string }> {
    if (!isUuid(userId)) {
      return { ok: false, error: "Profile user ID is not a Supabase UUID." };
    }
    const payload: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };
    if (patch.displayName !== undefined) payload["display_name"] = patch.displayName.trim();
    if (patch.username !== undefined) payload["username"] = patch.username.trim().toLowerCase();
    if (patch.roleTitle !== undefined) payload["role_title"] = patch.roleTitle.trim();
    try {
      const resp = await fetch(
        `${this.url}/rest/v1/profiles?id=eq.${encodeURIComponent(userId)}`,
        {
          method: "PATCH",
          headers: {
            ...this.headers(accessToken),
            Prefer: "return=representation",
          },
          body: JSON.stringify(payload),
        },
      );
      if (!resp.ok) {
        const body = await safeParseJsonRecord(resp);
        return {
          ok: false,
          error: extractSupabaseError(body, `Update profile failed (${resp.status}).`),
        };
      }
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : "Network error updating profile.",
      };
    }
  }

  async deleteWorkspace(
    workspaceId: string,
    accessToken: string,
  ): Promise<{ readonly ok: boolean; readonly error?: string }> {
    if (!isUuid(workspaceId)) {
      return { ok: true };
    }
    try {
      const resp = await fetch(
        `${this.url}/rest/v1/workspaces?id=eq.${encodeURIComponent(workspaceId)}`,
        {
          method: "DELETE",
          headers: {
            ...this.headers(accessToken),
            Prefer: "return=representation",
          },
        },
      );
      if (!resp.ok) {
        const body = await safeParseJsonRecord(resp);
        return {
          ok: false,
          error: extractSupabaseError(body, `Delete workspace failed (${resp.status}).`),
        };
      }
      if (resp.status !== 204) {
        const rows = await safeParseJson(resp);
        if (Array.isArray(rows) && rows.length === 0) {
          return {
            ok: false,
            error: "Supabase deleted 0 workspace rows. Check Owner/Admin permissions.",
          };
        }
      }
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : "Network error deleting workspace.",
      };
    }
  }

  async upsertWorkspaceMember(
    input: UpsertRemoteWorkspaceMemberInput,
    accessToken: string,
  ): Promise<{
    readonly ok: boolean;
    readonly member?: RemoteWorkspaceMemberRecord;
    readonly error?: string;
  }> {
    if (!isUuid(input.workspaceId)) {
      return { ok: false, error: "Workspace is not synced to Supabase yet." };
    }
    const cleanEmail = input.email.trim().toLowerCase();
    const cleanUsername = input.username?.trim().toLowerCase() ?? "";
    try {
      const filter = cleanEmail
        ? `email=eq.${encodeURIComponent(cleanEmail)}`
        : `username=eq.${encodeURIComponent(cleanUsername)}`;
      const profResp = await fetch(
        `${this.url}/rest/v1/profiles?select=id,email,username,display_name&${filter}&limit=1`,
        {
          method: "GET",
          headers: this.headers(accessToken),
        },
      );
      if (!profResp.ok) {
        const body = await safeParseJsonRecord(profResp);
        return {
          ok: false,
          error: extractSupabaseError(body, `Profile lookup failed (${profResp.status}).`),
        };
      }
      const profRows = await safeParseJson(profResp);
      const prof = Array.isArray(profRows) && profRows[0] && typeof profRows[0] === "object"
        ? (profRows[0] as Record<string, unknown>)
        : null;
      if (!prof || typeof prof["id"] !== "string") {
        return {
          ok: false,
          error: `No HIYELX account found for "${cleanEmail || cleanUsername}". Ask them to sign up first.`,
        };
      }
      const targetUserId = prof["id"].trim();
      const upsertResp = await fetch(
        `${this.url}/rest/v1/workspace_members?on_conflict=workspace_id,user_id`,
        {
          method: "POST",
          headers: {
            ...this.headers(accessToken),
            Prefer: "resolution=merge-duplicates,return=representation",
          },
          body: JSON.stringify({
            workspace_id: input.workspaceId,
            user_id: targetUserId,
            role: input.role,
            all_teams_access: true,
          }),
        },
      );
      if (!upsertResp.ok) {
        const body = await safeParseJsonRecord(upsertResp);
        return {
          ok: false,
          error: extractSupabaseError(body, `Member sync failed (${upsertResp.status}).`),
        };
      }
      return {
        ok: true,
        member: {
          workspaceId: input.workspaceId,
          userId: targetUserId,
          role: input.role,
          email:
            typeof prof["email"] === "string"
              ? prof["email"].trim().toLowerCase()
              : cleanEmail,
          username:
            typeof prof["username"] === "string"
              ? prof["username"].trim().toLowerCase()
              : cleanUsername,
          displayName:
            typeof prof["display_name"] === "string" && prof["display_name"].trim()
              ? prof["display_name"].trim()
              : cleanUsername || cleanEmail,
          joinedAt: new Date().toISOString(),
        },
      };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : "Network error syncing workspace member.",
      };
    }
  }

  async removeWorkspaceMember(
    workspaceId: string,
    userId: string,
    accessToken: string,
  ): Promise<{ readonly ok: boolean; readonly error?: string }> {
    if (!isUuid(workspaceId) || !isUuid(userId)) {
      return { ok: true };
    }
    try {
      const resp = await fetch(
        `${this.url}/rest/v1/workspace_members?workspace_id=eq.${encodeURIComponent(workspaceId)}&user_id=eq.${encodeURIComponent(userId)}`,
        {
          method: "DELETE",
          headers: {
            ...this.headers(accessToken),
            Prefer: "return=representation",
          },
        },
      );
      if (!resp.ok) {
        const body = await safeParseJsonRecord(resp);
        return {
          ok: false,
          error: extractSupabaseError(body, `Remove member failed (${resp.status}).`),
        };
      }
      if (resp.status !== 204) {
        const rows = await safeParseJson(resp);
        if (Array.isArray(rows) && rows.length === 0) {
          return {
            ok: false,
            error: "Supabase removed 0 workspace member rows. Check Owner/Admin permissions.",
          };
        }
      }
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : "Network error removing workspace member.",
      };
    }
  }

  async upsertMachine(
    input: UpsertRemoteMachineInput,
    accessToken: string,
  ): Promise<{ readonly ok: boolean; readonly machine?: RemoteMachineRecord; readonly error?: string }> {
    if (!isUuid(input.workspaceId)) {
      return { ok: false, error: "Workspace ID must be a valid Supabase UUID." };
    }
    const machineId = isUuid(input.id) ? input.id : generateControlPlaneUuid();
    const baseSlug = normalizeControlPlaneSlug(input.slug || input.name, "machine");

    const buildBody = (slug: string): Record<string, unknown> => ({
      id: machineId,
      workspace_id: input.workspaceId,
      ...(input.teamId && isUuid(input.teamId) ? { team_id: input.teamId } : {}),
      name: input.name.trim() || "HIYELX Machine",
      slug,
      archetype: input.archetype,
      compute_target: input.computeTarget,
      robot_yaml: input.robotYaml,
      environment_yaml: input.environmentYaml,
      forked_from_ref: input.forkedFromRef ?? null,
      published_community_ref: input.publishedCommunityRef ?? null,
      updated_at: new Date().toISOString(),
    });

    const attemptUpsert = async (slug: string) =>
      fetch(`${this.url}/rest/v1/machines?on_conflict=id`, {
        method: "POST",
        headers: {
          ...this.headers(accessToken),
          Prefer: "resolution=merge-duplicates,return=representation",
        },
        body: JSON.stringify(buildBody(slug)),
      });

    try {
      let resp = await attemptUpsert(baseSlug);
      if (!resp.ok) {
        const errBody = await safeParseJsonRecord(resp);
        const rawErr = String(errBody["message"] ?? errBody["details"] ?? errBody["error"] ?? "");
        if (/machines_workspace_id_slug_key|duplicate key.*slug/i.test(rawErr)) {
          const uniqueSlug = normalizeControlPlaneSlug(
            `${baseSlug.slice(0, 54)}-${machineId.slice(0, 6)}`,
            "machine",
          );
          resp = await attemptUpsert(uniqueSlug);
          if (!resp.ok) {
            const retryBody = await safeParseJsonRecord(resp);
            return {
              ok: false,
              error: extractSupabaseError(retryBody, `Save machine failed (${resp.status}).`),
            };
          }
        } else {
          return {
            ok: false,
            error: extractSupabaseError(errBody, `Save machine failed (${resp.status}).`),
          };
        }
      }
      const rows = await safeParseJson(resp);
      if (Array.isArray(rows) && rows.length === 0) {
        return {
          ok: false,
          error: "Supabase saved 0 machine rows. Check workspace permissions or refresh.",
        };
      }
      const first = Array.isArray(rows) ? rows[0] : rows;
      const mapped =
        first && typeof first === "object"
          ? mapRemoteMachineRow(first as Record<string, unknown>)
          : null;
      return {
        ok: true,
        ...(mapped ? { machine: mapped } : {}),
      };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : "Network error saving machine to Supabase.",
      };
    }
  }

  async updateMachine(
    machineId: string,
    patch: UpdateRemoteMachinePatch,
    accessToken: string,
  ): Promise<{ readonly ok: boolean; readonly machine?: RemoteMachineRecord; readonly error?: string }> {
    if (!isUuid(machineId)) {
      return { ok: false, error: "Machine ID is not a Supabase UUID." };
    }
    const payload: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };
    if (patch.name !== undefined) payload["name"] = patch.name.trim();
    if (patch.slug !== undefined) {
      payload["slug"] = normalizeControlPlaneSlug(patch.slug, "machine");
    }
    if (patch.archetype !== undefined) payload["archetype"] = patch.archetype;
    if (patch.computeTarget !== undefined) payload["compute_target"] = patch.computeTarget;
    if (patch.robotYaml !== undefined) payload["robot_yaml"] = patch.robotYaml;
    if (patch.environmentYaml !== undefined) payload["environment_yaml"] = patch.environmentYaml;
    if (patch.publishedCommunityRef !== undefined) {
      payload["published_community_ref"] = patch.publishedCommunityRef;
    }

    try {
      const resp = await fetch(
        `${this.url}/rest/v1/machines?id=eq.${encodeURIComponent(machineId)}`,
        {
          method: "PATCH",
          headers: {
            ...this.headers(accessToken),
            Prefer: "return=representation",
          },
          body: JSON.stringify(payload),
        },
      );
      if (!resp.ok) {
        const body = await safeParseJsonRecord(resp);
        return {
          ok: false,
          error: extractSupabaseError(body, `Update machine failed (${resp.status}).`),
        };
      }
      const rows = await safeParseJson(resp);
      if (Array.isArray(rows) && rows.length === 0) {
        return {
          ok: false,
          error: "Supabase updated 0 machine rows. Check workspace permissions or refresh.",
        };
      }
      const first = Array.isArray(rows) ? rows[0] : rows;
      const mapped =
        first && typeof first === "object"
          ? mapRemoteMachineRow(first as Record<string, unknown>)
          : null;
      return {
        ok: true,
        ...(mapped ? { machine: mapped } : {}),
      };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : "Network error updating machine.",
      };
    }
  }

  async deleteMachine(
    machineId: string,
    accessToken: string,
  ): Promise<{ readonly ok: boolean; readonly error?: string }> {
    if (!isUuid(machineId)) {
      return { ok: true };
    }
    try {
      const resp = await fetch(
        `${this.url}/rest/v1/machines?id=eq.${encodeURIComponent(machineId)}`,
        {
          method: "DELETE",
          headers: {
            ...this.headers(accessToken),
            Prefer: "return=representation",
          },
        },
      );
      if (!resp.ok) {
        const body = await safeParseJsonRecord(resp);
        return {
          ok: false,
          error: extractSupabaseError(body, `Delete machine failed (${resp.status}).`),
        };
      }
      if (resp.status !== 204) {
        const rows = await safeParseJson(resp);
        if (Array.isArray(rows) && rows.length === 0) {
          return {
            ok: false,
            error: "Supabase deleted 0 machine rows. Check workspace permissions or refresh.",
          };
        }
      }
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : "Network error deleting machine.",
      };
    }
  }

  async publishCommunityMachine(
    pkg: CommunityMachinePackage,
    accessToken?: string | null,
  ): Promise<{ readonly ok: boolean; readonly error?: string }> {
    const resp = await fetch(`${this.url}/rest/v1/community_machines`, {
      method: "POST",
      headers: {
        ...this.headers(accessToken),
        Prefer: "resolution=merge-duplicates",
      },
      body: JSON.stringify({
        ref: pkg.ref,
        slug: pkg.slug,
        name: pkg.name,
        summary: pkg.summary,
        version: pkg.version,
        license: pkg.license,
        publisher_user_id: pkg.publisherUserId,
        publisher_username: pkg.publisherUsername,
        archetype: pkg.archetype,
        dof_count: pkg.dofCount,
        sim_engine: pkg.simEngine,
        design_ref: pkg.designRef,
        tags: pkg.tags,
        readme_md: pkg.readmeMd,
        robot_yaml: pkg.robotYaml,
        environment_yaml: pkg.environmentYaml,
        routes_json: pkg.routes,
        code_files_json: pkg.codeFiles,
      }),
    });
    if (!resp.ok) {
      return { ok: false, error: `Publish failed (${resp.status}).` };
    }
    return { ok: true };
  }

  async sendMachineHeartbeat(
    payload: MachineHeartbeatPayload,
    accessToken?: string | null,
  ): Promise<void> {
    if (!isUuid(payload.machineId) || !isUuid(payload.workspaceId)) return;
    await fetch(`${this.url}/rest/v1/machine_heartbeats`, {
      method: "POST",
      headers: {
        ...this.headers(accessToken),
        Prefer: "resolution=merge-duplicates",
      },
      body: JSON.stringify({
        machine_id: payload.machineId,
        workspace_id: payload.workspaceId,
        status: payload.status,
        host_origin: payload.hostOrigin,
        latency_ms: payload.latencyMs,
        revision: payload.revision,
        active_step: payload.activeStep ?? null,
        last_seen_at: new Date().toISOString(),
      }),
    }).catch(() => undefined);
  }
}

export function createControlPlaneRepository(): ControlPlaneRepository {
  const cfg = resolveSupabaseEnvConfig();
  return cfg.enabled ? new SupabaseControlPlane(cfg) : new LocalPreviewControlPlane();
}
