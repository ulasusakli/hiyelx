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
  readonly error?: string;
}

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
  checkUsernameAvailable(username: string): Promise<boolean>;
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

export function resolveSupabaseEnvConfig(): SupabaseEnvConfig {
  const env = (import.meta as unknown as { readonly env?: Record<string, string | undefined> }).env;
  const url = (env?.["VITE_SUPABASE_URL"] ?? "").trim().replace(/\/+$/, "");
  const anonKey = (env?.["VITE_SUPABASE_ANON_KEY"] ?? "").trim();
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

  async checkUsernameAvailable(): Promise<boolean> {
    return true;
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
    this.url = config.url;
    this.anonKey = config.anonKey;
  }

  private headers(accessToken?: string | null): Record<string, string> {
    return {
      apikey: this.anonKey,
      Authorization: `Bearer ${accessToken || this.anonKey}`,
      "Content-Type": "application/json",
    };
  }

  buildGoogleOAuthRedirectUrl(redirectTo: string): string {
    const params = new URLSearchParams({
      provider: "google",
      redirect_to: redirectTo,
    });
    return `${this.url}/auth/v1/authorize?${params.toString()}`;
  }

  async checkUsernameAvailable(username: string): Promise<boolean> {
    const clean = encodeURIComponent(username.trim().toLowerCase());
    const resp = await fetch(`${this.url}/rest/v1/profiles?select=username&username=eq.${clean}&limit=1`, {
      method: "GET",
      headers: this.headers(),
    });
    if (!resp.ok) return false;
    const rows = (await resp.json()) as unknown[];
    return Array.isArray(rows) && rows.length === 0;
  }

  async getUserFromAccessToken(accessToken: string): Promise<ControlPlaneAuthResult> {
    const resp = await fetch(`${this.url}/auth/v1/user`, {
      method: "GET",
      headers: this.headers(accessToken),
    });
    const data = (await resp.json()) as Record<string, unknown>;
    if (!resp.ok) {
      return {
        ok: false,
        error: String(data["msg"] ?? data["error_description"] ?? "Could not verify session."),
      };
    }
    const meta = (data["user_metadata"] ?? {}) as Record<string, unknown>;
    const email = String(data["email"] ?? "").trim().toLowerCase();
    const fullName = String(
      meta["full_name"] ?? meta["name"] ?? (email.split("@")[0] || "HIYELX User"),
    ).trim();
    const username =
      typeof meta["username"] === "string" && meta["username"].trim()
        ? meta["username"].trim().toLowerCase()
        : undefined;
    return {
      ok: true,
      userId: String(data["id"] ?? ""),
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
    const resp = await fetch(`${this.url}/auth/v1/signup`, {
      method: "POST",
      headers: this.headers(),
      body: JSON.stringify({
        email: input.email.trim().toLowerCase(),
        password: input.password,
        data: {
          username: input.username.trim().toLowerCase(),
          full_name: input.fullName.trim(),
          accepted_terms_at: new Date().toISOString(),
        },
      }),
    });
    const data = (await resp.json()) as Record<string, unknown>;
    if (!resp.ok) {
      return {
        ok: false,
        error: String(data["msg"] ?? data["error_description"] ?? "Registration failed."),
      };
    }
    const user = (data["user"] ?? data) as Record<string, unknown>;
    return {
      ok: true,
      userId: String(user["id"] ?? ""),
      email: String(user["email"] ?? input.email),
      username: input.username.trim().toLowerCase(),
      fullName: input.fullName.trim(),
      ...(typeof data["access_token"] === "string" ? { accessToken: data["access_token"] } : {}),
    };
  }

  async signInWithEmail(input: {
    readonly email: string;
    readonly password: string;
  }): Promise<ControlPlaneAuthResult> {
    const resp = await fetch(`${this.url}/auth/v1/token?grant_type=password`, {
      method: "POST",
      headers: this.headers(),
      body: JSON.stringify({
        email: input.email.trim().toLowerCase(),
        password: input.password,
      }),
    });
    const data = (await resp.json()) as Record<string, unknown>;
    if (!resp.ok) {
      return {
        ok: false,
        error: String(data["error_description"] ?? data["msg"] ?? "Invalid email or password."),
      };
    }
    const user = (data["user"] ?? {}) as Record<string, unknown>;
    const meta = (user["user_metadata"] ?? {}) as Record<string, unknown>;
    return {
      ok: true,
      userId: String(user["id"] ?? ""),
      email: String(user["email"] ?? input.email),
      ...(typeof meta["username"] === "string" ? { username: meta["username"] } : {}),
      ...(typeof meta["full_name"] === "string" ? { fullName: meta["full_name"] } : {}),
      ...(typeof data["access_token"] === "string" ? { accessToken: data["access_token"] } : {}),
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
