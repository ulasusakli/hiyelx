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
  readonly requiresEmailConfirmation?: boolean;
  readonly error?: string;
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

export interface ControlPlaneRepository {
  readonly provider: "local_preview" | "supabase";
  readonly configured: boolean;
  buildGoogleOAuthRedirectUrl(redirectTo: string): string | null;
  checkUsernameAvailable(username: string): Promise<UsernameAvailabilityResult>;
  getUserFromAccessToken(accessToken: string): Promise<ControlPlaneAuthResult>;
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
  publishCommunityMachine(
    pkg: CommunityMachinePackage,
    accessToken?: string | null,
  ): Promise<{ readonly ok: boolean; readonly error?: string }>;
  sendMachineHeartbeat(
    payload: MachineHeartbeatPayload,
    accessToken?: string | null,
  ): Promise<void>;
}

function looksLikeJwt(token: string): boolean {
  const parts = token.trim().split(".");
  return parts.length === 3 && parts.every((p) => p.length > 0);
}

async function safeParseJsonRecord(resp: Response): Promise<Record<string, unknown>> {
  const text = await resp.text();
  if (!text.trim()) return {};
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return { message: text.slice(0, 220) };
  }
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
  return text || fallback;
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
): { readonly accessToken: string } | null {
  const cleaned = hash.replace(/^#/, "");
  if (!cleaned || !cleaned.includes("access_token=")) return null;
  const params = new URLSearchParams(cleaned);
  const accessToken = params.get("access_token")?.trim();
  if (!accessToken || accessToken.length < 20) return null;
  return { accessToken };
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
    return {
      ok: true,
      userId: String(user["id"] ?? ""),
      email: String(user["email"] ?? cleanEmail),
      username: cleanUsername,
      fullName: cleanFullName,
      requiresEmailConfirmation: !accessToken,
      ...(accessToken ? { accessToken } : {}),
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
    };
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
