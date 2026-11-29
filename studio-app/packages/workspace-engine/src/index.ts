import { stringify as stringifyYaml } from "yaml";
import type { PhysicsEngine, RobotConfig } from "@hiyelx/config-engine";

export type StudioDeployMode = "local" | "cloud";
export type AuthMode = "local_developer" | "cloud_sso";
export type AuthProviderKind = "local" | "google" | "email";
export type RbacRole = "workspace_owner" | "robotics_engineer" | "fleet_operator" | "machine_token";
export type RbacAction =
  | "manage_workspace"
  | "manage_locations"
  | "edit_config"
  | "run_simulation"
  | "promote_staging"
  | "promote_stable"
  | "observe_replay"
  | "trigger_safe_stop";

export type WorkspacePlanTier = "local" | "starter" | "pro" | "enterprise";
export type DataRegion = "local-only" | "eu-central" | "us-east";
export type LocationEnvironment = "production" | "staging" | "lab" | "custom";
export type PartRole = "main" | "sub_part" | "remote_part";
export type RolloutTag = "dev" | "staging" | "stable";
export type WeekdayCode = "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun";
export type MachineArchetype = "manipulator" | "mobile" | "gimbal" | "custom";
export type ModuleSource = "builtin" | "local" | "registry";
export type TriggerEventKind =
  | "sensor_threshold"
  | "safe_stop_triggered"
  | "part_offline"
  | "fault_code"
  | "motion_completed";
export type TriggerOperatorKind = "gt" | "gte" | "lt" | "lte" | "eq";
export type TriggerActionKind = "safe_stop" | "log_history" | "run_job" | "webhook";
export type JobScheduleKind = "interval" | "cron" | "on_startup" | "manual";
export type JobTaskKind =
  | "motion_sequence"
  | "calibration"
  | "data_capture"
  | "preflight_check"
  | "custom_script";

export interface PartServiceBlock {
  readonly id: string;
  readonly name: string;
  readonly serviceType:
    | "hiyelx.motion.v1"
    | "hiyelx.vision.v1"
    | "hiyelx.data_capture.v1"
    | "hiyelx.navigation.v1";
  readonly model: string;
  readonly enabled: boolean;
  readonly dependsOn: readonly string[];
  readonly settings: Readonly<Record<string, unknown>>;
}

export interface PartModuleBlock {
  readonly id: string;
  readonly name: string;
  readonly source: ModuleSource;
  readonly packageName: string;
  readonly version: string;
  readonly entrypoint?: string;
  readonly providesModels: readonly string[];
  readonly enabled: boolean;
}

export interface PartTriggerBlock {
  readonly id: string;
  readonly name: string;
  readonly enabled: boolean;
  readonly event: TriggerEventKind;
  readonly sourceComponent: string | null;
  readonly metric: string | null;
  readonly operator: TriggerOperatorKind | null;
  readonly threshold: number | null;
  readonly action: TriggerActionKind;
  readonly actionTarget: string | null;
  readonly cooldownSeconds: number;
}

export interface PartJobBlock {
  readonly id: string;
  readonly name: string;
  readonly enabled: boolean;
  readonly scheduleType: JobScheduleKind;
  readonly intervalSeconds: number | null;
  readonly cron: string | null;
  readonly taskKind: JobTaskKind;
  readonly target: string;
  readonly timeoutSeconds: number;
  readonly requirePreflightPass: boolean;
}

export type ComponentSourceTier = "hiyelx_official" | "simulation" | "community";

export interface ComponentParameterDoc {
  readonly key: string;
  readonly type: string;
  readonly defaultValue: string;
  readonly description: string;
}

export interface ComponentDocExample {
  readonly title: string;
  readonly description: string;
  readonly jsonConfig: Readonly<Record<string, unknown>>;
}

export interface ComponentDocumentation {
  readonly overview: string;
  readonly hardwareNotes: string;
  readonly parameters: readonly ComponentParameterDoc[];
  readonly examples: readonly ComponentDocExample[];
}

export interface ComponentCatalogProfile {
  readonly model: string;
  readonly name: string;
  readonly category: "actuator" | "spatial" | "feedback" | "vision" | "service";
  readonly sourceTier: ComponentSourceTier;
  readonly publisher: string;
  readonly publishedAt: string;
  readonly version: string;
  readonly license: string;
  readonly summary: string;
  readonly contents: readonly string[];
  readonly capabilities: readonly string[];
  readonly defaultSettings: Readonly<Record<string, unknown>>;
  readonly documentation?: ComponentDocumentation;
}

export interface BuilderFolder {
  readonly id: string;
  readonly name: string;
}

export interface RobotTemplateComponent {
  readonly suggestedId: string;
  readonly category: "actuator" | "spatial" | "feedback" | "vision" | "service";
  readonly model: string;
  readonly dependsOn: readonly string[];
  readonly settings: Readonly<Record<string, unknown>>;
}

export interface RobotTemplateSpec {
  readonly id: string;
  readonly name: string;
  readonly category: "manipulator" | "mobile" | "vision" | "lab";
  readonly sourceTier: ComponentSourceTier;
  readonly publisher: string;
  readonly publishedAt: string;
  readonly version: string;
  readonly license: string;
  readonly summary: string;
  readonly readme: string;
  /** Strictly HIYELX Robotics branded twin label rendered in Motion & 3D Simulation. */
  readonly simDisplayName: string;
  readonly dofCount: number;
  readonly recommendedEnvTemplateId: string;
  readonly components: readonly RobotTemplateComponent[];
  readonly services?: readonly PartServiceBlock[];
  readonly triggers?: readonly PartTriggerBlock[];
}

export interface AssistedSetupRecipe {
  readonly id: string;
  readonly title: string;
  readonly badge: string;
  readonly description: string;
  readonly componentModels: readonly {
    readonly model: string;
    readonly suggestedId: string;
  }[];
  readonly services: readonly PartServiceBlock[];
  readonly modules: readonly PartModuleBlock[];
  readonly triggers: readonly PartTriggerBlock[];
  readonly jobs: readonly PartJobBlock[];
}

export const MAX_LOCATION_DEPTH = 3 as const;
export const PRESEED_WORKSPACE_SEAT_LIMIT = 1 as const;
export const DEFAULT_AUTH_ORIGIN = "https://auth.hiyelx.com";
export const DEFAULT_APP_ORIGIN = "https://app.hiyelx.com";

export interface StudioRuntimeEnv {
  readonly mode: StudioDeployMode;
  readonly authOrigin: string;
  readonly appOrigin: string;
}

export interface UserPreferences {
  readonly defaultPhysicsEngine: PhysicsEngine;
  readonly defaultMotionProfile: "toppra" | "s_curve" | "smooth";
  readonly telemetryHz: number;
  readonly confirmSafeStopOnHardware: boolean;
}

export type ApiKeyScope =
  | "read:fleet"
  | "write:config"
  | "deploy:staging"
  | "deploy:stable";

export interface PersonalApiKey {
  readonly id: string;
  readonly name: string;
  readonly prefix: string;
  readonly scopes: readonly ApiKeyScope[];
  readonly createdAt: string;
  readonly lastUsedAt: string | null;
}

export interface UserProfile {
  readonly userId: string;
  readonly fullName: string;
  readonly email: string;
  readonly avatarInitials: string;
  readonly roleTitle: string;
  readonly authMode: AuthMode;
  readonly authProvider: AuthProviderKind;
  readonly emailVerified: boolean;
  readonly preferences: UserPreferences;
  readonly apiKeys: readonly PersonalApiKey[];
}

export interface RegisteredEmailAccount {
  readonly userId: string;
  readonly fullName: string;
  readonly email: string;
  readonly roleTitle: string;
  readonly passwordDigest: string;
  readonly createdAt: string;
}

export interface AuthSession {
  readonly authenticated: boolean;
  readonly profile: UserProfile | null;
  readonly issuedAt: string | null;
  readonly sessionOrigin: string;
}

export interface WorkspaceMember {
  readonly userId: string;
  readonly fullName: string;
  readonly email: string;
  readonly role: RbacRole;
  readonly locationScopeId: string | null;
}

export interface WorkspaceBillingProfile {
  readonly planName: string;
  readonly billingEmail: string;
  readonly companyName: string;
  readonly taxId: string;
  readonly country: string;
  readonly monthlyUsd: number;
  readonly paymentStatus: "preseed_free" | "active" | "trial";
  readonly cardLast4: string | null;
}

export interface Workspace {
  readonly id: string;
  readonly name: string;
  readonly slug: string;
  readonly description: string;
  readonly planTier: WorkspacePlanTier;
  readonly dataRegion: DataRegion;
  readonly seatLimit: number;
  readonly invitePolicy: "post_seed_locked" | "enabled";
  readonly defaultPhysicsEngine: PhysicsEngine;
  readonly defaultMotionProfile: "toppra" | "s_curve" | "smooth";
  readonly billing: WorkspaceBillingProfile;
  readonly createdAt: string;
  readonly members: readonly WorkspaceMember[];
}

export interface MaintenanceWindow {
  readonly timezone: string;
  readonly weekdays: readonly WeekdayCode[];
  readonly startTime: string;
  readonly durationMinutes: number;
  readonly requirePreflightPass: boolean;
  readonly autoRollbackOnSafeStop: boolean;
}

export interface LocationNode {
  readonly id: string;
  readonly workspaceId: string;
  readonly parentId: string | null;
  readonly name: string;
  readonly slug: string;
  /** Team / operational scope description (Locations represent Teams & access boundaries). */
  readonly description?: string;
  readonly environment: LocationEnvironment;
  readonly depth: 1 | 2 | 3;
  readonly maintenanceWindow: MaintenanceWindow;
}

export interface FragmentAttachment {
  readonly id: string;
  readonly fragmentId: string;
  readonly ref: string;
  readonly tag: RolloutTag;
  readonly prefix: string;
  readonly disabled: boolean;
  readonly variables: Readonly<Record<string, string | number | boolean>>;
  readonly overrides: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
}

export interface MachinePart {
  readonly id: string;
  readonly name: string;
  readonly role: PartRole;
  readonly parentPartId: string | null;
  readonly host: string;
  readonly remoteMachineRef: string | null;
  readonly accessMode: "read_only" | "read_write";
  readonly prefix: string;
  readonly status: "simulated" | "online" | "degraded" | "offline";
  readonly tickRateHz: number;
  readonly heartbeatTimeoutMs: number;
  readonly fragmentAttachments: readonly FragmentAttachment[];
  readonly services?: readonly PartServiceBlock[];
  readonly modules?: readonly PartModuleBlock[];
  readonly triggers?: readonly PartTriggerBlock[];
  readonly jobs?: readonly PartJobBlock[];
}

/**
 * First-class HIYELX Machine entity inside a Location.
 * Hierarchy: Workspace -> Location -> Machine (Configuration Priority) -> Projects (1..N).
 */
export interface MachineFleetRecord {
  readonly id: string;
  readonly name: string;
  readonly slug: string;
  readonly archetype: MachineArchetype;
  /** Primary configuration project ID driving this machine's hardware/HAL topology. */
  readonly projectId: string;
  /** All projects (configurations, motion tasks, apps) belonging to this machine. */
  readonly projectIds: readonly string[];
  readonly workspaceId: string;
  readonly locationId: string;
  readonly rolloutTag: RolloutTag;
  readonly agentVersion: string;
  readonly offlineCachePolicy: "unlimited-local-first";
  readonly activePartId: string;
  readonly parts: readonly MachinePart[];
  /** Optional Builder folders organizing components inside this Machine. */
  readonly folders?: readonly BuilderFolder[];
  /** Mapping from componentId -> folderId inside Robot Builder. */
  readonly componentFolders?: Readonly<Record<string, string>>;
  readonly createdAt: string;
}

export interface FragmentVariableSpec {
  readonly key: string;
  readonly defaultValue: string | number | boolean;
  readonly description: string;
}

export interface FragmentComponentTemplate {
  readonly id: string;
  readonly category: "actuator" | "spatial" | "feedback" | "vision" | "service";
  readonly model: string;
  readonly depends_on: readonly string[];
  readonly settings: Readonly<Record<string, unknown>>;
}

export interface FragmentRevision {
  readonly revision: string;
  readonly createdAt: string;
  readonly author: string;
  readonly notes: string;
  readonly preflightPassed: boolean;
  readonly simVerified: boolean;
  readonly components: readonly FragmentComponentTemplate[];
}

export interface FragmentDefinition {
  readonly id: string;
  readonly workspaceId: string;
  readonly name: string;
  readonly ref: string;
  readonly category: "manipulator" | "vision" | "mobile" | "safety";
  readonly description: string;
  readonly variablesSchema: readonly FragmentVariableSpec[];
  readonly revisions: readonly FragmentRevision[];
  readonly tags: Readonly<Record<RolloutTag, string>>;
}

export interface RolloutAuditEntry {
  readonly id: string;
  readonly timestamp: string;
  readonly actor: string;
  readonly fragmentRef: string;
  readonly fromTag: RolloutTag | null;
  readonly toTag: RolloutTag;
  readonly revision: string;
  readonly affectedMachineIds: readonly string[];
  readonly status: "promoted" | "blocked_preflight";
  readonly reason: string;
}

export interface WorkspacePlatformState {
  readonly session: AuthSession;
  readonly onboardingRequired?: boolean;
  readonly registeredAccounts: readonly RegisteredEmailAccount[];
  readonly workspaces: readonly Workspace[];
  readonly activeWorkspaceId: string;
  readonly locations: readonly LocationNode[];
  /** Keyed by Machine ID (`machine.id`). Clean 3-tier hierarchy: Workspace -> Location (Team) -> Machine. */
  readonly machines: Readonly<Record<string, MachineFleetRecord>>;
  readonly fragments: readonly FragmentDefinition[];
  readonly rolloutAudit: readonly RolloutAuditEntry[];
  /** User-starred Robot & Working Environment Template IDs (persisted locally). */
  readonly favoriteTemplateIds?: readonly string[];
}

const LEGACY_STORAGE_KEY_V2 = "hiyelx.studio.workspace.v2";
const STORAGE_KEY = "hiyelx.studio.workspace.v3";

export function resolveStudioRuntimeEnv(): StudioRuntimeEnv {
  const envRecord = (import.meta as unknown as { readonly env?: Record<string, string | undefined> }).env;
  const rawMode = envRecord?.["VITE_HIYELX_MODE"]?.toLowerCase();
  const mode: StudioDeployMode = rawMode === "cloud" ? "cloud" : "local";
  const authOrigin = envRecord?.["VITE_AUTH_ORIGIN"]?.trim() || DEFAULT_AUTH_ORIGIN;
  const appOrigin = envRecord?.["VITE_APP_ORIGIN"]?.trim() || DEFAULT_APP_ORIGIN;
  return { mode, authOrigin, appOrigin };
}

export function slugifyName(input: string): string {
  return (
    input
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9-]+/g, "-")
      .replace(/^-+|-+$/g, "") || "workspace"
  );
}

export function computeInitials(fullName: string): string {
  const tokens = fullName
    .trim()
    .split(/\s+/)
    .filter((token) => token.length > 0);
  if (tokens.length === 0) return "HX";
  if (tokens.length === 1) return tokens[0]!.slice(0, 2).toUpperCase();
  return `${tokens[0]![0] ?? ""}${tokens[tokens.length - 1]![0] ?? ""}`.toUpperCase();
}

function digestLocalSecret(raw: string): string {
  // Deterministic non-cryptographic digest for local-first preview accounts only.
  let h = 2166136261;
  for (let i = 0; i < raw.length; i += 1) {
    h ^= raw.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `local_fnv1a_${(h >>> 0).toString(16).padStart(8, "0")}`;
}

export function buildAuthLoginUrl(options: {
  readonly authOrigin?: string;
  readonly appOrigin?: string;
  readonly returnPath?: string;
  readonly pkceChallenge?: string;
  readonly providerHint?: "google" | "email";
}): string {
  const authOrigin = (options.authOrigin ?? DEFAULT_AUTH_ORIGIN).replace(/\/+$/, "");
  const appOrigin = (options.appOrigin ?? DEFAULT_APP_ORIGIN).replace(/\/+$/, "");
  const returnPath = options.returnPath ?? "/";
  const params = new URLSearchParams({
    client_id: "hiyelx-studio-web",
    response_type: "code",
    scope: "openid profile email workspace:manage",
    redirect_uri: `${appOrigin}/auth/callback`,
    state: returnPath,
    code_challenge_method: "S256",
    code_challenge: options.pkceChallenge ?? "hiyelx-pkce-s256-ready",
  });
  if (options.providerHint) {
    params.set("connection", options.providerHint);
  }
  return `${authOrigin}/authorize?${params.toString()}`;
}

export function createLocalDeveloperSession(options?: {
  readonly fullName?: string;
  readonly email?: string;
  readonly roleTitle?: string;
}): AuthSession {
  const now = new Date().toISOString();
  const cleanName = options?.fullName?.trim() || "Local Engineer";
  const cleanEmail = options?.email?.trim() || "engineer@local.hiyelx";
  const cleanRole = options?.roleTitle?.trim() || "Local Workspace Owner";
  return {
    authenticated: true,
    issuedAt: now,
    sessionOrigin: "http://127.0.0.1",
    profile: {
      userId: "usr-local-owner",
      fullName: cleanName,
      email: cleanEmail,
      avatarInitials: computeInitials(cleanName),
      roleTitle: cleanRole,
      authMode: "local_developer",
      authProvider: "local",
      emailVerified: true,
      preferences: {
        defaultPhysicsEngine: "kinematic",
        defaultMotionProfile: "toppra",
        telemetryHz: 30,
        confirmSafeStopOnHardware: true,
      },
      apiKeys: [
        {
          id: "key-local-cli",
          name: "Local CLI & Simulation Runner",
          prefix: "hiyelx_pat_9f2a",
          scopes: ["read:fleet", "write:config", "deploy:staging"],
          createdAt: now,
          lastUsedAt: now,
        },
      ],
    },
  };
}

export function createGoogleAuthSession(options?: {
  readonly fullName?: string;
  readonly email?: string;
  readonly authOrigin?: string;
}): AuthSession {
  const now = new Date().toISOString();
  const cleanName = options?.fullName?.trim() || "HIYELX User";
  const cleanEmail = options?.email?.trim() || "user@hiyelx.com";
  return {
    authenticated: true,
    issuedAt: now,
    sessionOrigin: options?.authOrigin ?? DEFAULT_AUTH_ORIGIN,
    profile: {
      userId: `usr-google-${slugifyName(cleanEmail.split("@")[0] ?? "owner")}`,
      fullName: cleanName,
      email: cleanEmail,
      avatarInitials: computeInitials(cleanName),
      roleTitle: "Workspace Owner · Google SSO",
      authMode: "cloud_sso",
      authProvider: "google",
      emailVerified: true,
      preferences: {
        defaultPhysicsEngine: "mujoco",
        defaultMotionProfile: "toppra",
        telemetryHz: 30,
        confirmSafeStopOnHardware: true,
      },
      apiKeys: [
        {
          id: `key-google-${Date.now().toString(36)}`,
          name: "Google SSO Studio CLI Key",
          prefix: "hiyelx_pat_g41e",
          scopes: ["read:fleet", "write:config", "deploy:staging", "deploy:stable"],
          createdAt: now,
          lastUsedAt: null,
        },
      ],
    },
  };
}

export function registerEmailAccount(options: {
  readonly fullName: string;
  readonly email: string;
  readonly password: string;
  readonly roleTitle?: string;
  readonly existingAccounts: readonly RegisteredEmailAccount[];
  readonly authOrigin?: string;
}):
  | {
      readonly ok: true;
      readonly account: RegisteredEmailAccount;
      readonly session: AuthSession;
    }
  | { readonly ok: false; readonly error: string } {
  const cleanName = options.fullName.trim();
  const cleanEmail = options.email.trim().toLowerCase();
  if (!cleanName) return { ok: false, error: "Full name is required." };
  if (!cleanEmail.includes("@")) return { ok: false, error: "Please enter a valid email address." };
  if (options.password.length < 8) {
    return { ok: false, error: "Password must be at least 8 characters." };
  }
  if (options.existingAccounts.some((acc) => acc.email.toLowerCase() === cleanEmail)) {
    return { ok: false, error: "An account with this email already exists. Please sign in." };
  }

  const now = new Date().toISOString();
  const userId = `usr-email-${slugifyName(cleanEmail.split("@")[0] ?? "user")}-${Date.now().toString(36).slice(-3)}`;
  const roleTitle = options.roleTitle?.trim() || "Robotics Engineer";
  const account: RegisteredEmailAccount = {
    userId,
    fullName: cleanName,
    email: cleanEmail,
    roleTitle,
    passwordDigest: digestLocalSecret(`${cleanEmail}:${options.password}`),
    createdAt: now,
  };
  const session: AuthSession = {
    authenticated: true,
    issuedAt: now,
    sessionOrigin: options.authOrigin ?? DEFAULT_AUTH_ORIGIN,
    profile: {
      userId,
      fullName: cleanName,
      email: cleanEmail,
      avatarInitials: computeInitials(cleanName),
      roleTitle,
      authMode: "cloud_sso",
      authProvider: "email",
      emailVerified: true,
      preferences: {
        defaultPhysicsEngine: "mujoco",
        defaultMotionProfile: "toppra",
        telemetryHz: 30,
        confirmSafeStopOnHardware: true,
      },
      apiKeys: [
        {
          id: `key-email-${Date.now().toString(36)}`,
          name: "Personal HIYELX CLI Token",
          prefix: "hiyelx_pat_e82b",
          scopes: ["read:fleet", "write:config", "deploy:staging", "deploy:stable"],
          createdAt: now,
          lastUsedAt: null,
        },
      ],
    },
  };
  return { ok: true, account, session };
}

export function signInEmailAccount(options: {
  readonly email: string;
  readonly password: string;
  readonly existingAccounts: readonly RegisteredEmailAccount[];
  readonly authOrigin?: string;
}):
  | { readonly ok: true; readonly session: AuthSession }
  | { readonly ok: false; readonly error: string } {
  const cleanEmail = options.email.trim().toLowerCase();
  if (!cleanEmail.includes("@")) return { ok: false, error: "Please enter a valid email address." };
  if (options.password.length < 4) return { ok: false, error: "Please enter your password." };

  const match = options.existingAccounts.find((acc) => acc.email.toLowerCase() === cleanEmail);
  if (match) {
    const expected = digestLocalSecret(`${cleanEmail}:${options.password}`);
    if (match.passwordDigest !== expected) {
      return { ok: false, error: "Invalid email or password for this local account." };
    }
    const now = new Date().toISOString();
    return {
      ok: true,
      session: {
        authenticated: true,
        issuedAt: now,
        sessionOrigin: options.authOrigin ?? DEFAULT_AUTH_ORIGIN,
        profile: {
          userId: match.userId,
          fullName: match.fullName,
          email: match.email,
          avatarInitials: computeInitials(match.fullName),
          roleTitle: match.roleTitle,
          authMode: "cloud_sso",
          authProvider: "email",
          emailVerified: true,
          preferences: {
            defaultPhysicsEngine: "mujoco",
            defaultMotionProfile: "toppra",
            telemetryHz: 30,
            confirmSafeStopOnHardware: true,
          },
          apiKeys: [],
        },
      },
    };
  }

  // Allow frictionless founder/evaluator login with any valid email in preview mode
  const derivedName = (cleanEmail.split("@")[0] ?? "Engineer")
    .replace(/[._-]+/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
  const now = new Date().toISOString();
  return {
    ok: true,
    session: {
      authenticated: true,
      issuedAt: now,
      sessionOrigin: options.authOrigin ?? DEFAULT_AUTH_ORIGIN,
      profile: {
        userId: `usr-email-${slugifyName(cleanEmail.split("@")[0] ?? "user")}`,
        fullName: derivedName,
        email: cleanEmail,
        avatarInitials: computeInitials(derivedName),
        roleTitle: "Robotics Systems Engineer",
        authMode: "cloud_sso",
        authProvider: "email",
        emailVerified: true,
        preferences: {
          defaultPhysicsEngine: "mujoco",
          defaultMotionProfile: "toppra",
          telemetryHz: 30,
          confirmSafeStopOnHardware: true,
        },
        apiKeys: [],
      },
    },
  };
}

export function createCloudSession(options: {
  readonly fullName: string;
  readonly email: string;
  readonly roleTitle?: string;
  readonly authOrigin?: string;
}): AuthSession {
  const now = new Date().toISOString();
  const cleanName = options.fullName.trim() || "HIYELX Engineer";
  const cleanEmail = options.email.trim() || "engineer@hiyelx.com";
  return {
    authenticated: true,
    issuedAt: now,
    sessionOrigin: options.authOrigin ?? DEFAULT_AUTH_ORIGIN,
    profile: {
      userId: `usr-${slugifyName(cleanEmail.split("@")[0] ?? "engineer")}`,
      fullName: cleanName,
      email: cleanEmail,
      avatarInitials: computeInitials(cleanName),
      roleTitle: options.roleTitle?.trim() || "Robotics Engineer",
      authMode: "cloud_sso",
      authProvider: "email",
      emailVerified: true,
      preferences: {
        defaultPhysicsEngine: "mujoco",
        defaultMotionProfile: "toppra",
        telemetryHz: 30,
        confirmSafeStopOnHardware: true,
      },
      apiKeys: [
        {
          id: `key-${Date.now().toString(36)}`,
          name: "Studio Cloud CLI Token",
          prefix: "hiyelx_pat_c74e",
          scopes: ["read:fleet", "write:config", "deploy:staging", "deploy:stable"],
          createdAt: now,
          lastUsedAt: null,
        },
      ],
    },
  };
}

export function generatePersonalApiKey(
  name: string,
  scopes: readonly ApiKeyScope[],
): { readonly keyRecord: PersonalApiKey; readonly secretOnce: string } {
  const randomSuffix = Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
  const prefix = `hiyelx_pat_${randomSuffix.slice(0, 4)}`;
  const secretOnce = `${prefix}_${randomSuffix.slice(4)}`;
  return {
    secretOnce,
    keyRecord: {
      id: `key-${Date.now().toString(36)}-${Math.floor(Math.random() * 1000)}`,
      name: name.trim() || "Scoped Automation Key",
      prefix,
      scopes: scopes.length > 0 ? scopes : ["read:fleet"],
      createdAt: new Date().toISOString(),
      lastUsedAt: null,
    },
  };
}

export function createDefaultMaintenanceWindow(env: LocationEnvironment): MaintenanceWindow {
  if (env === "production") {
    return {
      timezone: "Europe/Istanbul",
      weekdays: ["sat", "sun"],
      startTime: "02:00",
      durationMinutes: 120,
      requirePreflightPass: true,
      autoRollbackOnSafeStop: true,
    };
  }
  return {
    timezone: "Europe/Istanbul",
    weekdays: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"],
    startTime: "00:00",
    durationMinutes: 1440,
    requirePreflightPass: env === "staging",
    autoRollbackOnSafeStop: true,
  };
}

export function getLocationPath(
  locationId: string,
  locations: readonly LocationNode[],
): readonly LocationNode[] {
  const byId = new Map(locations.map((loc) => [loc.id, loc]));
  const chain: LocationNode[] = [];
  let cursor = byId.get(locationId);
  let guard = 0;
  while (cursor && guard < MAX_LOCATION_DEPTH + 1) {
    chain.unshift(cursor);
    cursor = cursor.parentId ? byId.get(cursor.parentId) : undefined;
    guard += 1;
  }
  return chain;
}

export function getDescendantLocationIds(
  rootLocationId: string,
  locations: readonly LocationNode[],
): Set<string> {
  const result = new Set<string>([rootLocationId]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const loc of locations) {
      if (loc.parentId && result.has(loc.parentId) && !result.has(loc.id)) {
        result.add(loc.id);
        grew = true;
      }
    }
  }
  return result;
}

export function canAddChildLocation(
  parentId: string | null,
  locations: readonly LocationNode[],
): boolean {
  if (parentId === null) return true;
  const parent = locations.find((loc) => loc.id === parentId);
  if (!parent) return false;
  return parent.depth < MAX_LOCATION_DEPTH;
}

export function evaluateEffectiveRole(
  userId: string,
  workspace: Workspace,
  locationId: string | null,
  locations: readonly LocationNode[],
): RbacRole | null {
  const userMemberships = workspace.members.filter((m) => m.userId === userId);
  if (userMemberships.length === 0) return null;

  const orgWide = userMemberships.find((m) => m.locationScopeId === null);
  if (orgWide) return orgWide.role;
  if (locationId === null) return null;

  const ancestorIds = new Set(getLocationPath(locationId, locations).map((loc) => loc.id));
  const scoped = userMemberships.find(
    (m) => m.locationScopeId !== null && ancestorIds.has(m.locationScopeId),
  );
  return scoped?.role ?? null;
}

const ROLE_PERMISSIONS: Readonly<Record<RbacRole, ReadonlySet<RbacAction>>> = {
  workspace_owner: new Set<RbacAction>([
    "manage_workspace",
    "manage_locations",
    "edit_config",
    "run_simulation",
    "promote_staging",
    "promote_stable",
    "observe_replay",
    "trigger_safe_stop",
  ]),
  robotics_engineer: new Set<RbacAction>([
    "edit_config",
    "run_simulation",
    "promote_staging",
    "observe_replay",
    "trigger_safe_stop",
  ]),
  fleet_operator: new Set<RbacAction>(["observe_replay", "trigger_safe_stop"]),
  machine_token: new Set<RbacAction>(["observe_replay"]),
};

export function canPerformAction(role: RbacRole | null, action: RbacAction): boolean {
  if (!role) return false;
  return ROLE_PERMISSIONS[role].has(action);
}

/**
 * Flat Locations (= Teams & Access Boundaries).
 * No nested sub-locations: every Location is a top-level Team with a human name & scope.
 */
export function buildLocationsForTemplate(
  workspaceId: string,
  template: "factory-floor" | "rd-lab",
): readonly LocationNode[] {
  if (template === "rd-lab") {
    return [
      {
        id: `${workspaceId}-loc-lab`,
        workspaceId,
        parentId: null,
        name: "R&D Lab Team",
        slug: "rd-lab-team",
        description: "Simulation prototyping & kinematics validation team",
        environment: "lab",
        depth: 1,
        maintenanceWindow: createDefaultMaintenanceWindow("lab"),
      },
    ];
  }

  return [
    {
      id: `${workspaceId}-loc-prod`,
      workspaceId,
      parentId: null,
      name: "Assembly Robotics Team",
      slug: "assembly-robotics-team",
      description: "Production assembly cells & industrial manipulators",
      environment: "production",
      depth: 1,
      maintenanceWindow: createDefaultMaintenanceWindow("production"),
    },
    {
      id: `${workspaceId}-loc-staging`,
      workspaceId,
      parentId: null,
      name: "Staging Pilot Team",
      slug: "staging-pilot-team",
      description: "Pre-production canary cells & motion acceptance benches",
      environment: "staging",
      depth: 1,
      maintenanceWindow: createDefaultMaintenanceWindow("staging"),
    },
    {
      id: `${workspaceId}-loc-lab`,
      workspaceId,
      parentId: null,
      name: "R&D Lab Team",
      slug: "rd-lab-team",
      description: "Autonomous mobility, optical gimbals & rapid R&D prototyping",
      environment: "lab",
      depth: 1,
      maintenanceWindow: createDefaultMaintenanceWindow("lab"),
    },
  ];
}

export function buildCanonicalFragmentsForWorkspace(
  workspaceId: string,
  workspaceSlug: string,
  ownerName: string,
): readonly FragmentDefinition[] {
  const now = new Date().toISOString();
  return [
    {
      id: `${workspaceId}-frag-apex-6dof`,
      workspaceId,
      name: "Apex 6-DOF Arm Core",
      ref: `${workspaceSlug}/apex-6dof-arm`,
      category: "manipulator",
      description:
        "Standard 6-axis industrial manipulator actuators + safety gripper + 50 Hz TOPP-RA motion profile.",
      variablesSchema: [
        { key: "can_interface", defaultValue: "can0", description: "Primary actuator CAN bus" },
        { key: "max_speed_scale", defaultValue: 0.75, description: "Fleet velocity cap (0.1..1.0)" },
      ],
      revisions: [
        {
          revision: "rev-1",
          createdAt: now,
          author: ownerName,
          notes: "Initial 6-DOF kinematic baseline",
          preflightPassed: true,
          simVerified: true,
          components: [
            {
              id: "base_yaw",
              category: "actuator",
              model: "sim.servo",
              depends_on: [],
              settings: { bus: "${can_interface}", max_speed_deg_per_s: 240.0, max_torque_nm: 3.2 },
            },
            {
              id: "end_gripper",
              category: "actuator",
              model: "sim.gripper",
              depends_on: ["base_yaw"],
              settings: { min_aperture_m: 0.0, max_aperture_m: 0.08, max_force_n: 38.0 },
            },
          ],
        },
        {
          revision: "rev-2",
          createdAt: now,
          author: ownerName,
          notes: "TOPP-RA phase-plane acceleration tuning + 32 N soft-grasp default",
          preflightPassed: true,
          simVerified: true,
          components: [
            {
              id: "base_yaw",
              category: "actuator",
              model: "sim.servo",
              depends_on: [],
              settings: { bus: "${can_interface}", max_speed_deg_per_s: 280.0, max_torque_nm: 3.5 },
            },
            {
              id: "end_gripper",
              category: "actuator",
              model: "sim.gripper",
              depends_on: ["base_yaw"],
              settings: { min_aperture_m: 0.0, max_aperture_m: 0.08, max_force_n: 32.0 },
            },
          ],
        },
        {
          revision: "rev-3",
          createdAt: now,
          author: ownerName,
          notes: "Experimental high-speed conveyor intercept (pending sim verification)",
          preflightPassed: true,
          simVerified: false,
          components: [
            {
              id: "base_yaw",
              category: "actuator",
              model: "sim.servo",
              depends_on: [],
              settings: { bus: "${can_interface}", max_speed_deg_per_s: 360.0, max_torque_nm: 4.0 },
            },
            {
              id: "end_gripper",
              category: "actuator",
              model: "sim.gripper",
              depends_on: ["base_yaw"],
              settings: { min_aperture_m: 0.0, max_aperture_m: 0.08, max_force_n: 42.0 },
            },
          ],
        },
      ],
      tags: { dev: "rev-3", staging: "rev-2", stable: "rev-2" },
    },
    {
      id: `${workspaceId}-frag-wrist-vision`,
      workspaceId,
      name: "Wrist RGB-D Edge Vision",
      ref: `${workspaceSlug}/wrist-vision-edge`,
      category: "vision",
      description:
        "Fault-isolated Raspberry Pi / Jetson camera pipeline for pick-and-place pose estimation.",
      variablesSchema: [
        { key: "camera_fps", defaultValue: 30, description: "Capture frame rate (Hz)" },
      ],
      revisions: [
        {
          revision: "rev-1",
          createdAt: now,
          author: ownerName,
          notes: "720p RGB stream + intrinsics calibration",
          preflightPassed: true,
          simVerified: true,
          components: [
            {
              id: "wrist_rgb_cam",
              category: "vision",
              model: "mock.camera",
              depends_on: [],
              settings: { width: 1280, height: 720, fps: "${camera_fps}" },
            },
          ],
        },
      ],
      tags: { dev: "rev-1", staging: "rev-1", stable: "rev-1" },
    },
    {
      id: `${workspaceId}-frag-mobile-safety`,
      workspaceId,
      name: "AMR Safety & Odometry Pack",
      ref: `${workspaceSlug}/amr-safety-pack`,
      category: "mobile",
      description:
        "9-DOF IMU + wheel encoder + 4m range sensor safety envelope with deterministic safe_stop.",
      variablesSchema: [
        { key: "max_range_m", defaultValue: 4.0, description: "Safety lidar stop distance (m)" },
      ],
      revisions: [
        {
          revision: "rev-1",
          createdAt: now,
          author: ownerName,
          notes: "Canonical rover safety baseline",
          preflightPassed: true,
          simVerified: true,
          components: [
            {
              id: "safety_imu",
              category: "spatial",
              model: "sim.imu",
              depends_on: [],
              settings: { sample_rate_hz: 100.0 },
            },
            {
              id: "front_range",
              category: "spatial",
              model: "sim.range_sensor",
              depends_on: ["safety_imu"],
              settings: { min_range_m: 0.05, max_range_m: "${max_range_m}", fov_deg: 25.0 },
            },
          ],
        },
      ],
      tags: { dev: "rev-1", staging: "rev-1", stable: "rev-1" },
    },
  ];
}

/**
 * Creates a new Workspace with the exact same canonical HIYELX architectural blueprint:
 * Single-User Owner (Pre-Seed), Nested Locations, Canonical Fragments, Billing & General Settings.
 */
export function createCanonicalWorkspaceBundle(options: {
  readonly name: string;
  readonly slug?: string;
  readonly description?: string;
  readonly dataRegion: DataRegion;
  readonly planTier: WorkspacePlanTier;
  readonly locationTemplate: "factory-floor" | "rd-lab";
  readonly owner: UserProfile;
}): {
  readonly workspace: Workspace;
  readonly locations: readonly LocationNode[];
  readonly fragments: readonly FragmentDefinition[];
} {
  const now = new Date().toISOString();
  const cleanSlug = slugifyName(options.slug || options.name);
  const id = `ws-${cleanSlug}-${Date.now().toString(36).slice(-3)}`;

  const workspace: Workspace = {
    id,
    name: options.name.trim(),
    slug: cleanSlug,
    description:
      options.description?.trim() ||
      "HIYELX single-owner robotics workspace · Local-first runtime authoritative.",
    planTier: options.planTier,
    dataRegion: options.dataRegion,
    seatLimit: PRESEED_WORKSPACE_SEAT_LIMIT,
    invitePolicy: "post_seed_locked",
    defaultPhysicsEngine: options.owner.preferences.defaultPhysicsEngine,
    defaultMotionProfile: options.owner.preferences.defaultMotionProfile,
    billing: {
      planName:
        options.planTier === "local"
          ? "Pre-Seed Local Developer"
          : options.planTier === "starter"
            ? "Starter Fleet (Pre-Seed Preview)"
            : options.planTier === "pro"
              ? "Pro Operations (Post-Seed)"
              : "Enterprise Multi-Site",
      billingEmail: options.owner.email,
      companyName: options.name.trim(),
      taxId: "",
      country: "TR",
      monthlyUsd: 0,
      paymentStatus: "preseed_free",
      cardLast4: null,
    },
    createdAt: now,
    members: [
      {
        userId: options.owner.userId,
        fullName: options.owner.fullName,
        email: options.owner.email,
        role: "workspace_owner",
        locationScopeId: null,
      },
    ],
  };

  return {
    workspace,
    locations: buildLocationsForTemplate(id, options.locationTemplate),
    fragments: buildCanonicalFragmentsForWorkspace(id, cleanSlug, options.owner.fullName),
  };
}

export function createDefaultWorkspacePlatformState(
  runtimeEnv: StudioRuntimeEnv = resolveStudioRuntimeEnv(),
): WorkspacePlatformState {
  const now = new Date().toISOString();
  const localSession = createLocalDeveloperSession();
  const ownerProfile = localSession.profile!;
  const session: AuthSession =
    runtimeEnv.mode === "cloud"
      ? { authenticated: false, profile: null, issuedAt: null, sessionOrigin: runtimeEnv.authOrigin }
      : localSession;

  const workspaceId = "ws-hiyelx-robotics";
  const defaultWorkspace: Workspace = {
    id: workspaceId,
    name: runtimeEnv.mode === "local" ? "HIYELX Local Workspace" : "HIYELX Robotics Lab",
    slug: "hiyelx-robotics",
    description:
      "Local-first robotics engineering workspace · Locations act as Teams & access boundaries.",
    planTier: "local",
    dataRegion: runtimeEnv.mode === "cloud" ? "eu-central" : "local-only",
    seatLimit: PRESEED_WORKSPACE_SEAT_LIMIT,
    invitePolicy: "post_seed_locked",
    defaultPhysicsEngine: "kinematic",
    defaultMotionProfile: "toppra",
    billing: {
      planName: "Pre-Seed Local Developer",
      billingEmail: ownerProfile.email,
      companyName: runtimeEnv.mode === "local" ? "HIYELX Local Workspace" : "HIYELX Robotics",
      taxId: "",
      country: "TR",
      monthlyUsd: 0,
      paymentStatus: "preseed_free",
      cardLast4: null,
    },
    createdAt: now,
    // Single local user owns this workspace in Pre-Seed (multi-user invites unlock post-seed)
    members: [
      {
        userId: ownerProfile.userId,
        fullName: ownerProfile.fullName,
        email: ownerProfile.email,
        role: "workspace_owner",
        locationScopeId: null,
      },
    ],
  };

  const locations = buildLocationsForTemplate(workspaceId, "factory-floor");
  const fragments = buildCanonicalFragmentsForWorkspace(
    workspaceId,
    defaultWorkspace.slug,
    ownerProfile.fullName,
  );

  const machines: Record<string, MachineFleetRecord> = {
    "machine-apex-cell-04": {
      id: "machine-apex-cell-04",
      name: "Apex 6-DOF Assembly Cell #04",
      slug: "apex-cell-04",
      archetype: "manipulator",
      projectId: "assembly-arm-6dof",
      projectIds: ["assembly-arm-6dof"],
      workspaceId,
      locationId: `${workspaceId}-loc-prod`,
      rolloutTag: "stable",
      agentVersion: "hiyelx-agent 1.0.0",
      offlineCachePolicy: "unlimited-local-first",
      activePartId: "main-controller",
      folders: [
        { id: "folder-actuators", name: "Arm Actuators" },
        { id: "folder-sensors", name: "Safety & Perception" },
      ],
      componentFolders: {
        joint_1: "folder-actuators",
        joint_2: "folder-actuators",
        joint_3: "folder-actuators",
        joint_4: "folder-actuators",
        joint_5: "folder-actuators",
        joint_6: "folder-actuators",
        tool_gripper: "folder-actuators",
        wrist_imu: "folder-sensors",
      },
      createdAt: now,
      parts: [
        {
          id: "main-controller",
          name: "Main Controller (IPC)",
          role: "main",
          parentPartId: null,
          host: "nuc-cell-a-01.local",
          remoteMachineRef: null,
          accessMode: "read_write",
          prefix: "",
          status: "simulated",
          tickRateHz: 50,
          heartbeatTimeoutMs: 500,
          fragmentAttachments: [
            {
              id: "att-arm-core",
              fragmentId: `${workspaceId}-frag-apex-6dof`,
              ref: "hiyelx-robotics/apex-6dof-arm",
              tag: "stable",
              prefix: "arm",
              disabled: false,
              variables: { can_interface: "can0", max_speed_scale: 0.75 },
              overrides: { tool_gripper: { max_force_n: 36.0 } },
            },
          ],
          services: [
            {
              id: "motion_service",
              name: "HIYELX Motion Service (TOPP-RA)",
              serviceType: "hiyelx.motion.v1",
              model: "toppra-birrt",
              enabled: true,
              dependsOn: [],
              settings: { default_profile: "toppra", seed: 42, enable_chomp_smoothing: true },
            },
            {
              id: "history_capture",
              name: "Local SQLite Data Capture",
              serviceType: "hiyelx.data_capture.v1",
              model: "sqlite-wal",
              enabled: true,
              dependsOn: [],
              settings: { store: "history.sqlite3", retention_days: 14 },
            },
          ],
          modules: [
            {
              id: "mod-sim-presets",
              name: "HIYELX Simulation Presets",
              source: "builtin",
              packageName: "hiyelx.presets.sim",
              version: "1.0.0",
              providesModels: ["sim.servo", "sim.bldc", "sim.gripper", "sim.imu", "sim.encoder", "sim.range_sensor"],
              enabled: true,
            },
          ],
          triggers: [
            {
              id: "trig-torque-guard",
              name: "Shoulder Joint Torque Saturation Safe-Stop",
              enabled: true,
              event: "sensor_threshold",
              sourceComponent: "joint_2",
              metric: "torque_ratio",
              operator: "gt",
              threshold: 0.92,
              action: "safe_stop",
              actionTarget: null,
              cooldownSeconds: 2.0,
            },
          ],
          jobs: [
            {
              id: "job-preflight-calib",
              name: "Shift-Start Calibration & Pre-Flight",
              enabled: true,
              scheduleType: "cron",
              intervalSeconds: null,
              cron: "0 6 * * 1-5",
              taskKind: "calibration",
              target: "applications/calibrate.yaml",
              timeoutSeconds: 120,
              requirePreflightPass: true,
            },
          ],
        },
        {
          id: "vision-edge-rpi",
          name: "Wrist Vision Edge (RPi 5)",
          role: "sub_part",
          parentPartId: "main-controller",
          host: "rpi-wrist-01.local",
          remoteMachineRef: null,
          accessMode: "read_write",
          prefix: "wrist",
          status: "simulated",
          tickRateHz: 30,
          heartbeatTimeoutMs: 750,
          fragmentAttachments: [
            {
              id: "att-wrist-cam",
              fragmentId: `${workspaceId}-frag-wrist-vision`,
              ref: "hiyelx-robotics/wrist-vision-edge",
              tag: "stable",
              prefix: "wrist",
              disabled: false,
              variables: { camera_fps: 30 },
              overrides: {},
            },
          ],
        },
        {
          id: "overhead-cell-cam",
          name: "Overhead Cell Camera",
          role: "remote_part",
          parentPartId: null,
          host: "overhead-vision-hub.local",
          remoteMachineRef: "production/bursa-factory/overhead-vision-hub",
          accessMode: "read_only",
          prefix: "ceiling",
          status: "online",
          tickRateHz: 20,
          heartbeatTimeoutMs: 1000,
          fragmentAttachments: [],
        },
      ],
    },
    "machine-pilot-arm-02": {
      id: "machine-pilot-arm-02",
      name: "Pilot Manipulator Cell #02",
      slug: "pilot-arm-02",
      archetype: "manipulator",
      projectId: "lab-manipulator-4dof",
      projectIds: ["lab-manipulator-4dof"],
      workspaceId,
      locationId: `${workspaceId}-loc-staging`,
      rolloutTag: "staging",
      agentVersion: "hiyelx-agent 1.0.0",
      offlineCachePolicy: "unlimited-local-first",
      activePartId: "main-controller",
      folders: [
        { id: "folder-4dof-actuators", name: "4-DOF Arm Actuators" },
        { id: "folder-4dof-tooling", name: "End-of-Arm Tooling" },
      ],
      componentFolders: {
        base_yaw: "folder-4dof-actuators",
        shoulder_pitch: "folder-4dof-actuators",
        elbow_pitch: "folder-4dof-actuators",
        wrist_pitch: "folder-4dof-actuators",
        end_gripper: "folder-4dof-tooling",
      },
      createdAt: now,
      parts: [
        {
          id: "main-controller",
          name: "Main Controller (Jetson Orin)",
          role: "main",
          parentPartId: null,
          host: "orin-pilot-02.local",
          remoteMachineRef: null,
          accessMode: "read_write",
          prefix: "",
          status: "simulated",
          tickRateHz: 50,
          heartbeatTimeoutMs: 500,
          fragmentAttachments: [],
          services: [
            {
              id: "motion_service",
              name: "HIYELX Motion Service (TOPP-RA)",
              serviceType: "hiyelx.motion.v1",
              model: "toppra-birrt",
              enabled: true,
              dependsOn: [],
              settings: { default_profile: "toppra", seed: 42, enable_chomp_smoothing: true },
            },
            {
              id: "history_capture",
              name: "Local SQLite Data Capture",
              serviceType: "hiyelx.data_capture.v1",
              model: "sqlite-wal",
              enabled: true,
              dependsOn: [],
              settings: { store: "history.sqlite3", retention_days: 7 },
            },
          ],
          triggers: [
            {
              id: "trig-pilot-shoulder-torque",
              name: "Shoulder Torque > 90% Safe-Stop",
              enabled: true,
              event: "sensor_threshold",
              sourceComponent: "shoulder_pitch",
              metric: "torque_ratio",
              operator: "gt",
              threshold: 0.9,
              action: "safe_stop",
              actionTarget: null,
              cooldownSeconds: 2.0,
            },
          ],
          jobs: [
            {
              id: "job-pilot-bench-calib",
              name: "Bench Kinematics & Zero-Offset Check",
              enabled: true,
              scheduleType: "on_startup",
              intervalSeconds: null,
              cron: null,
              taskKind: "calibration",
              target: "applications/bench_calib.yaml",
              timeoutSeconds: 60,
              requirePreflightPass: true,
            },
          ],
        },
      ],
    },
    "machine-rover-01": {
      id: "machine-rover-01",
      name: "Canonical AMR Rover #01",
      slug: "canonical-rover-01",
      archetype: "mobile",
      projectId: "hiyelx-rover-01",
      projectIds: ["hiyelx-rover-01"],
      workspaceId,
      locationId: `${workspaceId}-loc-lab`,
      rolloutTag: "dev",
      agentVersion: "hiyelx-agent 1.0.0",
      offlineCachePolicy: "unlimited-local-first",
      activePartId: "main-controller",
      folders: [
        { id: "folder-rover-drive", name: "Drivetrain & Odometry" },
        { id: "folder-rover-perception", name: "Perception & Spatial" },
      ],
      componentFolders: {
        wheel_encoder: "folder-rover-drive",
        drive_motor: "folder-rover-drive",
        base_imu: "folder-rover-perception",
        front_camera: "folder-rover-perception",
      },
      createdAt: now,
      parts: [
        {
          id: "main-controller",
          name: "Rover Compute Core",
          role: "main",
          parentPartId: null,
          host: "rover-01.local",
          remoteMachineRef: null,
          accessMode: "read_write",
          prefix: "",
          status: "simulated",
          tickRateHz: 50,
          heartbeatTimeoutMs: 500,
          fragmentAttachments: [
            {
              id: "att-amr-safety",
              fragmentId: `${workspaceId}-frag-mobile-safety`,
              ref: "hiyelx-robotics/amr-safety-pack",
              tag: "dev",
              prefix: "amr",
              disabled: false,
              variables: { max_range_m: 4.0 },
              overrides: {},
            },
          ],
          services: [
            {
              id: "navigation_service",
              name: "HIYELX 2D Hybrid A* Navigation",
              serviceType: "hiyelx.navigation.v1",
              model: "hybrid-astar-2d",
              enabled: true,
              dependsOn: ["base_imu"],
              settings: { footprint_radius_m: 0.28, max_linear_mps: 1.2 },
            },
            {
              id: "history_capture",
              name: "Local SQLite Data Capture",
              serviceType: "hiyelx.data_capture.v1",
              model: "sqlite-wal",
              enabled: true,
              dependsOn: [],
              settings: { store: "history.sqlite3", retention_days: 7 },
            },
          ],
          triggers: [
            {
              id: "trig-rover-imu-tilt",
              name: "Chassis Tilt / Impact Safe-Stop",
              enabled: true,
              event: "sensor_threshold",
              sourceComponent: "base_imu",
              metric: "tilt_deg",
              operator: "gt",
              threshold: 25.0,
              action: "safe_stop",
              actionTarget: null,
              cooldownSeconds: 2.0,
            },
          ],
          jobs: [
            {
              id: "job-rover-odometry-check",
              name: "Odometry & IMU Bias Calibration",
              enabled: true,
              scheduleType: "on_startup",
              intervalSeconds: null,
              cron: null,
              taskKind: "calibration",
              target: "applications/odometry_check.yaml",
              timeoutSeconds: 45,
              requirePreflightPass: true,
            },
          ],
        },
      ],
    },
    "machine-gimbal-01": {
      id: "machine-gimbal-01",
      name: "Optical Gimbal Rig #01",
      slug: "optical-gimbal-01",
      archetype: "gimbal",
      projectId: "optical-gimbal-2axis",
      projectIds: ["optical-gimbal-2axis"],
      workspaceId,
      locationId: `${workspaceId}-loc-lab`,
      rolloutTag: "stable",
      agentVersion: "hiyelx-agent 1.0.0",
      offlineCachePolicy: "unlimited-local-first",
      activePartId: "main-controller",
      folders: [
        { id: "folder-gimbal-actuators", name: "Pan / Tilt Actuators" },
        { id: "folder-gimbal-optics", name: "Optics & Stabilization" },
      ],
      componentFolders: {
        pan_servo: "folder-gimbal-actuators",
        tilt_servo: "folder-gimbal-actuators",
        base_imu: "folder-gimbal-optics",
        inspection_cam: "folder-gimbal-optics",
      },
      createdAt: now,
      parts: [
        {
          id: "main-controller",
          name: "Gimbal MCU Bridge",
          role: "main",
          parentPartId: null,
          host: "gimbal-bench.local",
          remoteMachineRef: null,
          accessMode: "read_write",
          prefix: "",
          status: "offline",
          tickRateHz: 100,
          heartbeatTimeoutMs: 250,
          fragmentAttachments: [],
          services: [
            {
              id: "vision_detector",
              name: "HIYELX Vision Pose & Object Detector",
              serviceType: "hiyelx.vision.v1",
              model: "local-onnx-pose",
              enabled: true,
              dependsOn: ["inspection_cam"],
              settings: { confidence_threshold: 0.78, fps_limit: 30 },
            },
            {
              id: "history_capture",
              name: "Local SQLite Data Capture",
              serviceType: "hiyelx.data_capture.v1",
              model: "sqlite-wal",
              enabled: true,
              dependsOn: [],
              settings: { store: "history.sqlite3", retention_days: 7 },
            },
          ],
          triggers: [
            {
              id: "trig-gimbal-tilt-guard",
              name: "Gimbal Tilt Limit Guard",
              enabled: true,
              event: "sensor_threshold",
              sourceComponent: "tilt_servo",
              metric: "torque_ratio",
              operator: "gt",
              threshold: 0.88,
              action: "safe_stop",
              actionTarget: null,
              cooldownSeconds: 1.5,
            },
          ],
          jobs: [
            {
              id: "job-gimbal-horizon-calib",
              name: "Optical Horizon & Intrinsics Calibration",
              enabled: true,
              scheduleType: "manual",
              intervalSeconds: null,
              cron: null,
              taskKind: "calibration",
              target: "applications/gimbal_horizon.yaml",
              timeoutSeconds: 60,
              requirePreflightPass: true,
            },
          ],
        },
      ],
    },
  };

  return {
    session,
    onboardingRequired: runtimeEnv.mode === "cloud",
    registeredAccounts: [],
    workspaces: [defaultWorkspace],
    activeWorkspaceId: workspaceId,
    locations,
    machines,
    fragments,
    rolloutAudit: [
      {
        id: "audit-seed-1",
        timestamp: now,
        actor: ownerProfile.fullName,
        fragmentRef: "hiyelx-robotics/apex-6dof-arm",
        fromTag: "staging",
        toTag: "stable",
        revision: "rev-2",
        affectedMachineIds: ["machine-apex-cell-04"],
        status: "promoted",
        reason: "Pre-Flight + 3D TOPP-RA simulation verification passed",
      },
    ],
    favoriteTemplateIds: ["tpl-hiyelx-apex-6dof", "tpl-abb-irb120-6dof", "env-tpl-conveyor-pick"],
  };
}

export function createFirstRunSetupBundle(options: {
  readonly workspaceName: string;
  readonly dataRegion: DataRegion;
  readonly locationName: string;
  readonly locationDescription?: string;
  readonly machineName: string;
  readonly primaryProjectId: string;
  readonly owner: UserProfile;
  readonly existingMachines: Readonly<Record<string, MachineFleetRecord>>;
}): {
  readonly workspace: Workspace;
  readonly location: LocationNode;
  readonly fragments: readonly FragmentDefinition[];
  readonly machine: MachineFleetRecord;
} {
  const now = new Date().toISOString();
  const wsSlug = slugifyName(options.workspaceName);
  const wsId = `ws-${wsSlug}-${Date.now().toString(36).slice(-3)}`;

  const workspace: Workspace = {
    id: wsId,
    name: options.workspaceName.trim(),
    slug: wsSlug,
    description: "HIYELX robotics workspace · Locations act as Teams & access boundaries.",
    planTier: options.dataRegion === "local-only" ? "local" : "starter",
    dataRegion: options.dataRegion,
    seatLimit: PRESEED_WORKSPACE_SEAT_LIMIT,
    invitePolicy: "post_seed_locked",
    defaultPhysicsEngine: options.owner.preferences.defaultPhysicsEngine,
    defaultMotionProfile: options.owner.preferences.defaultMotionProfile,
    billing: {
      planName: "Pre-Seed Local Developer",
      billingEmail: options.owner.email,
      companyName: options.workspaceName.trim(),
      taxId: "",
      country: "TR",
      monthlyUsd: 0,
      paymentStatus: "preseed_free",
      cardLast4: null,
    },
    createdAt: now,
    members: [
      {
        userId: options.owner.userId,
        fullName: options.owner.fullName,
        email: options.owner.email,
        role: "workspace_owner",
        locationScopeId: null,
      },
    ],
  };

  const locSlug = slugifyName(options.locationName);
  const location: LocationNode = {
    id: `${wsId}-loc-${locSlug}`,
    workspaceId: wsId,
    parentId: null,
    name: options.locationName.trim(),
    slug: locSlug,
    ...(options.locationDescription?.trim()
      ? { description: options.locationDescription.trim() }
      : {}),
    environment: "lab",
    depth: 1,
    maintenanceWindow: createDefaultMaintenanceWindow("lab"),
  };

  const fragments = buildCanonicalFragmentsForWorkspace(wsId, wsSlug, options.owner.fullName);

  const machine = createMachineRecord({
    machineName: options.machineName,
    workspaceId: wsId,
    locationId: location.id,
    archetype: "custom",
    primaryProjectId: options.primaryProjectId,
    existingMachines: options.existingMachines,
  });

  return { workspace, location, fragments, machine };
}

export function findMachineByProjectId(
  projectId: string,
  machines: Readonly<Record<string, MachineFleetRecord>>,
): MachineFleetRecord | null {
  for (const machine of Object.values(machines)) {
    if (machine.projectId === projectId || machine.projectIds.includes(projectId)) {
      return machine;
    }
  }
  return null;
}

export function getMachinesInWorkspace(
  workspaceId: string,
  machines: Readonly<Record<string, MachineFleetRecord>>,
): readonly MachineFleetRecord[] {
  return Object.values(machines).filter((m) => m.workspaceId === workspaceId);
}

export function createMachineRecord(options: {
  readonly machineName: string;
  readonly workspaceId: string;
  readonly locationId: string;
  readonly archetype: MachineArchetype;
  readonly primaryProjectId: string;
  readonly host?: string;
  readonly rolloutTag?: RolloutTag;
  readonly existingMachines: Readonly<Record<string, MachineFleetRecord>>;
}): MachineFleetRecord {
  const baseSlug = slugifyName(options.machineName);
  let id = `machine-${baseSlug}`;
  let suffix = 2;
  while (options.existingMachines[id]) {
    id = `machine-${baseSlug}-${suffix}`;
    suffix += 1;
  }
  return {
    id,
    name: options.machineName.trim() || "HIYELX Machine",
    slug: baseSlug,
    archetype: options.archetype,
    projectId: options.primaryProjectId,
    projectIds: [options.primaryProjectId],
    workspaceId: options.workspaceId,
    locationId: options.locationId,
    rolloutTag: options.rolloutTag ?? "dev",
    agentVersion: "hiyelx-agent 1.0.0",
    offlineCachePolicy: "unlimited-local-first",
    activePartId: "main-controller",
    createdAt: new Date().toISOString(),
    parts: [
      {
        id: "main-controller",
        name: "Main Controller",
        role: "main",
        parentPartId: null,
        host: options.host?.trim() || `${baseSlug}.local`,
        remoteMachineRef: null,
        accessMode: "read_write",
        prefix: "",
        status: "simulated",
        tickRateHz: 50,
        heartbeatTimeoutMs: 500,
        fragmentAttachments: [],
      },
    ],
  };
}

export function ensureMachineRecordForProject(
  projectId: string,
  state: WorkspacePlatformState,
  options?: {
    readonly preferredLocationId?: string;
    readonly machineName?: string;
    readonly archetype?: MachineArchetype;
  },
): MachineFleetRecord {
  const existing = findMachineByProjectId(projectId, state.machines);
  if (existing) return existing;

  const wsLocations = state.locations.filter((loc) => loc.workspaceId === state.activeWorkspaceId);
  const fallbackLocation =
    wsLocations.find((loc) => loc.id === options?.preferredLocationId) ??
    wsLocations.find((loc) => loc.environment === "lab") ??
    wsLocations[0];

  return createMachineRecord({
    machineName: options?.machineName ?? projectId.replace(/-/g, " "),
    workspaceId: state.activeWorkspaceId,
    locationId: fallbackLocation?.id ?? `${state.activeWorkspaceId}-loc-lab`,
    archetype: options?.archetype ?? "custom",
    primaryProjectId: projectId,
    existingMachines: state.machines,
  });
}

export function loadWorkspacePlatformState(
  runtimeEnv: StudioRuntimeEnv = resolveStudioRuntimeEnv(),
): WorkspacePlatformState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const fresh = createDefaultWorkspacePlatformState(runtimeEnv);
      // Preserve a user-customized local account when upgrading seeded template machines from v2 -> v3
      const legacyRaw = window.localStorage.getItem(LEGACY_STORAGE_KEY_V2);
      if (legacyRaw && runtimeEnv.mode === "local") {
        const legacy = JSON.parse(legacyRaw) as Partial<WorkspacePlatformState>;
        const legacyProfile = legacy.session?.profile;
        if (
          legacyProfile &&
          legacyProfile.fullName !== "Ulas Usakli" &&
          legacyProfile.email !== "founder@hiyelx.com"
        ) {
          return {
            ...fresh,
            session: { ...fresh.session, profile: legacyProfile },
            registeredAccounts: legacy.registeredAccounts ?? [],
            workspaces: fresh.workspaces.map((ws) => ({
              ...ws,
              billing: { ...ws.billing, billingEmail: legacyProfile.email },
              members: ws.members.map((m) =>
                m.userId === fresh.session.profile?.userId
                  ? { ...m, userId: legacyProfile.userId, fullName: legacyProfile.fullName, email: legacyProfile.email }
                  : m,
              ),
            })),
          };
        }
      }
      return fresh;
    }
    const parsed = JSON.parse(raw) as Partial<WorkspacePlatformState>;
    if (!parsed.workspaces || parsed.workspaces.length === 0 || !parsed.activeWorkspaceId) {
      return createDefaultWorkspacePlatformState(runtimeEnv);
    }
    const fallback = createDefaultWorkspacePlatformState(runtimeEnv);
    return {
      session: parsed.session ?? fallback.session,
      onboardingRequired: parsed.onboardingRequired ?? false,
      registeredAccounts: parsed.registeredAccounts ?? [],
      workspaces: parsed.workspaces,
      activeWorkspaceId: parsed.activeWorkspaceId,
      locations: parsed.locations ?? fallback.locations,
      machines: parsed.machines ?? fallback.machines,
      fragments: parsed.fragments ?? fallback.fragments,
      rolloutAudit: parsed.rolloutAudit ?? fallback.rolloutAudit,
      favoriteTemplateIds: parsed.favoriteTemplateIds ?? fallback.favoriteTemplateIds ?? [],
    };
  } catch {
    return createDefaultWorkspacePlatformState(runtimeEnv);
  }
}

export function saveWorkspacePlatformState(state: WorkspacePlatformState): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Fallback cleanly when localStorage is unavailable.
  }
}

export function promoteFragmentTag(options: {
  readonly fragment: FragmentDefinition;
  readonly targetTag: RolloutTag;
  readonly targetRevision: string;
  readonly actor: string;
  readonly machines: Readonly<Record<string, MachineFleetRecord>>;
  readonly requirePreflight: boolean;
}): {
  readonly ok: boolean;
  readonly fragment: FragmentDefinition;
  readonly auditEntry: RolloutAuditEntry;
} {
  const rev = options.fragment.revisions.find((r) => r.revision === options.targetRevision);
  const affectedMachineIds = Object.values(options.machines)
    .filter((m) =>
      m.parts.some((p) =>
        p.fragmentAttachments.some(
          (att) => !att.disabled && att.fragmentId === options.fragment.id && att.tag === options.targetTag,
        ),
      ),
    )
    .map((m) => m.id);

  const now = new Date().toISOString();
  const gatedTarget = options.targetTag === "staging" || options.targetTag === "stable";

  if (!rev) {
    return {
      ok: false,
      fragment: options.fragment,
      auditEntry: {
        id: `audit-${Date.now().toString(36)}`,
        timestamp: now,
        actor: options.actor,
        fragmentRef: options.fragment.ref,
        fromTag: null,
        toTag: options.targetTag,
        revision: options.targetRevision,
        affectedMachineIds,
        status: "blocked_preflight",
        reason: `Unknown revision "${options.targetRevision}"`,
      },
    };
  }

  if (options.requirePreflight && gatedTarget && (!rev.preflightPassed || !rev.simVerified)) {
    const missing: string[] = [];
    if (!rev.preflightPassed) missing.push("Pre-Flight schema/DAG validation");
    if (!rev.simVerified) missing.push("3D Simulation verification");
    return {
      ok: false,
      fragment: options.fragment,
      auditEntry: {
        id: `audit-${Date.now().toString(36)}`,
        timestamp: now,
        actor: options.actor,
        fragmentRef: options.fragment.ref,
        fromTag: "dev",
        toTag: options.targetTag,
        revision: options.targetRevision,
        affectedMachineIds,
        status: "blocked_preflight",
        reason: `Fail-closed gate blocked promotion to "${options.targetTag}": missing ${missing.join(" & ")}`,
      },
    };
  }

  const nextFragment: FragmentDefinition = {
    ...options.fragment,
    tags: {
      ...options.fragment.tags,
      [options.targetTag]: options.targetRevision,
    },
  };
  return {
    ok: true,
    fragment: nextFragment,
    auditEntry: {
      id: `audit-${Date.now().toString(36)}`,
      timestamp: now,
      actor: options.actor,
      fragmentRef: options.fragment.ref,
      fromTag: options.targetTag === "stable" ? "staging" : "dev",
      toTag: options.targetTag,
      revision: options.targetRevision,
      affectedMachineIds,
      status: "promoted",
      reason: `Promoted ${options.targetRevision} to "${options.targetTag}" after Pre-Flight & Sim checks`,
    },
  };
}

export const HIYELX_COMPONENT_PROFILES: readonly ComponentCatalogProfile[] = [
  {
    model: "arm.hiyelx.ur5e",
    name: "HIYELX UR5e 6-DOF Industrial Arm",
    category: "actuator",
    sourceTier: "hiyelx_official",
    publisher: "HIYELX Core Team",
    publishedAt: "2026-11-18",
    version: "1.0.0",
    license: "Apache-2.0",
    summary:
      "Vendor-neutral 6-DOF collaborative arm driver with built-in SE(3) IK, TOPP-RA trajectory compatibility, and safe_stop enforcement.",
    contents: [
      "HAL Arm Interface (hiyelx.arm.v1)",
      "Joint Limit & Torque Guard",
      "50 Hz Deterministic Kinematic Bridge",
    ],
    capabilities: ["can_set_position", "can_plan_se3", "has_joint_positions", "has_torque_feedback"],
    defaultSettings: {
      "arm-model": "ur5e",
      "simulate-time": true,
      speed: 1.5,
    },
    documentation: {
      overview:
        "HIYELX UR5e 6-DOF Industrial Arm exposes a deterministic 6-axis manipulator chain behind the vendor-neutral HIYELX HAL. In simulation mode, it maps straight into the 50 Hz Motion Planner (TOPP-RA / BiRRT*) and 3D WebGL Physics Stage; on real hardware it binds to RTDE/Ethernet without changing application code.",
      hardwareNotes:
        "Supports 5 kg payload, 850 mm nominal reach, and automatic torque-ratio safe_stop() protection. Connect an IMU or safety range sensor via depends_on so perception boots prior to arm enable.",
      parameters: [
        {
          key: "arm-model",
          type: "string",
          defaultValue: '"ur5e"',
          description: 'Kinematic model profile ("ur5e", "ur3e", or "ur10e").',
        },
        {
          key: "simulate-time",
          type: "boolean",
          defaultValue: "true",
          description: "Enforces deterministic virtual clock pacing in 50 Hz simulation runs.",
        },
        {
          key: "speed",
          type: "number",
          defaultValue: "1.5",
          description: "Maximum joint velocity scale factor (rad/s multiplier, range 0.2 – 3.0).",
        },
      ],
      examples: [
        {
          title: "Precision Assembly Cell (Default)",
          description: "Balanced speed & torque envelope for pick-and-place conveyor cells.",
          jsonConfig: { "arm-model": "ur5e", "simulate-time": true, speed: 1.5 },
        },
        {
          title: "High-Throughput Palletizing",
          description: "Higher joint velocity cap for rapid cycle times under TOPP-RA smoothing.",
          jsonConfig: { "arm-model": "ur5e", "simulate-time": true, speed: 2.4, payload_kg: 3.5 },
        },
      ],
    },
  },
  {
    model: "motor.dynamixel.xl430",
    name: "DYNAMIXEL XL430-W250-T Servo",
    category: "actuator",
    sourceTier: "hiyelx_official",
    publisher: "HIYELX Hardware Team",
    publishedAt: "2026-10-12",
    version: "1.0.0",
    license: "Apache-2.0",
    summary:
      "Official HIYELX reference hardware motor driver over Protocol 2.0 (57,600 baud) with full simulation API parity.",
    contents: [
      "Protocol 2.0 Serial Transport (HAL)",
      "HCA-HW-0 Preflight Validator",
      "Deterministic Safe-Stop Handler",
    ],
    capabilities: ["can_set_position", "can_set_velocity", "has_angular_position", "has_temperature"],
    defaultSettings: {
      port: "/dev/ttyUSB0",
      baud_rate: 57600,
      motor_id: 1,
      max_velocity_rad_s: 3.14,
    },
    documentation: {
      overview:
        "Production serial actuator driver for ROBOTIS DYNAMIXEL XL430-W250-T smart servos using Protocol 2.0 over USB2Dynamixel/U2D2. Shares identical HAL contracts with sim.servo for seamless sim-to-real deployment.",
      hardwareNotes:
        "Requires 11.1V–12V regulated supply. Ensure each daisy-chained servo has a unique motor_id (1–252) and run `hiyelx validate-config` before energizing.",
      parameters: [
        {
          key: "port",
          type: "string",
          defaultValue: '"/dev/ttyUSB0"',
          description: "Local serial device path (Linux /dev/ttyUSB* or macOS /dev/cu.usbserial-*).",
        },
        {
          key: "baud_rate",
          type: "number",
          defaultValue: "57600",
          description: "Protocol 2.0 serial baud rate (57600 or 1000000).",
        },
        {
          key: "motor_id",
          type: "integer",
          defaultValue: "1",
          description: "Unique DYNAMIXEL bus ID assigned to this joint.",
        },
        {
          key: "max_velocity_rad_s",
          type: "number",
          defaultValue: "3.14",
          description: "Software velocity clamp enforced before sending Goal Velocity commands.",
        },
      ],
      examples: [
        {
          title: "Standard Bench Joint (ID 1)",
          description: "Default 57,600 baud U2D2 bus profile.",
          jsonConfig: { port: "/dev/ttyUSB0", baud_rate: 57600, motor_id: 1, max_velocity_rad_s: 3.14 },
        },
        {
          title: "1 Mbps High-Rate Arm Bus",
          description: "Low-latency daisy-chain configuration for 50 Hz multi-joint arms.",
          jsonConfig: { port: "/dev/ttyUSB0", baud_rate: 1000000, motor_id: 2, max_velocity_rad_s: 4.5 },
        },
      ],
    },
  },
  {
    model: "sim.servo",
    name: "SimServo (MG995 / XL430 Preset)",
    category: "actuator",
    sourceTier: "simulation",
    publisher: "HIYELX Simulation Lab",
    publishedAt: "2026-11-02",
    version: "1.0.0",
    license: "Apache-2.0",
    summary:
      "Deterministic 50 Hz simulated rotary servo with configurable angle bounds, speed cap, and torque saturation fault modeling.",
    contents: [
      "SimServo Physics Integrator",
      "Torque & Velocity Limiter",
      "Zero-Dependency Local Preset",
    ],
    capabilities: [
      "can_set_position",
      "can_set_velocity",
      "has_angular_position",
      "has_angular_velocity",
    ],
    defaultSettings: {
      profile: "MG995",
      min_angle_deg: 0.0,
      max_angle_deg: 180.0,
      max_speed_deg_per_s: 300.0,
      max_torque_nm: 1.0,
    },
    documentation: {
      overview:
        "Deterministic rotary joint actuator preset for building custom N-DOF manipulators, gimbals, and articulated arms in HIYELX Motion Lab and 3D Simulation.",
      hardwareNotes:
        "Every sim.servo added to a Machine automatically contributes a degree-of-freedom (joint) to the active Motion Planner & 3D Viewport chain.",
      parameters: [
        { key: "profile", type: "string", defaultValue: '"MG995"', description: "Preset torque/inertia envelope (MG995, XL430, CUSTOM)." },
        { key: "min_angle_deg", type: "number", defaultValue: "0.0", description: "Lower mechanical joint stop in degrees." },
        { key: "max_angle_deg", type: "number", defaultValue: "180.0", description: "Upper mechanical joint stop in degrees (must exceed min_angle_deg)." },
        { key: "max_speed_deg_per_s", type: "number", defaultValue: "300.0", description: "Maximum angular velocity used by TOPP-RA time-parameterization." },
        { key: "max_torque_nm", type: "number", defaultValue: "1.0", description: "Peak torque threshold before triggering TORQUE_SATURATION safe_stop." },
      ],
      examples: [
        {
          title: "Symmetric Shoulder / Base Joint (±150°)",
          description: "Ideal for robot arm base yaw or shoulder pitch joints.",
          jsonConfig: { profile: "XL430", min_angle_deg: -150, max_angle_deg: 150, max_speed_deg_per_s: 260, max_torque_nm: 2.5 },
        },
        {
          title: "Micro Tilt Gimbal (±60°)",
          description: "Fast, bounded optical tilt servo.",
          jsonConfig: { profile: "MG995", min_angle_deg: -60, max_angle_deg: 60, max_speed_deg_per_s: 360, max_torque_nm: 1.2 },
        },
      ],
    },
  },
  {
    model: "sim.bldc",
    name: "SimBLDC Brushless Drive Motor",
    category: "actuator",
    sourceTier: "simulation",
    publisher: "HIYELX Simulation Lab",
    publishedAt: "2026-11-02",
    version: "1.0.0",
    license: "Apache-2.0",
    summary:
      "High-RPM brushless DC motor simulation preset for differential-drive AMRs, conveyors, and agile wheel actuators.",
    contents: ["SimBLDC Velocity/Torque Model", "Back-EMF & Thermal Envelope"],
    capabilities: ["can_set_velocity", "can_set_torque", "has_angular_position", "has_angular_velocity"],
    defaultSettings: { max_rpm: 1200.0, max_torque_nm: 5.0 },
    documentation: {
      overview:
        "Continuous-rotation brushless DC actuator model supporting velocity and torque control loops for mobile rovers, conveyor drives, and industrial spindles.",
      hardwareNotes: "Pair with sim.encoder via depends_on for closed-loop odometry feedback.",
      parameters: [
        { key: "max_rpm", type: "number", defaultValue: "1200.0", description: "Maximum rotational speed in RPM (must be positive)." },
        { key: "max_torque_nm", type: "number", defaultValue: "5.0", description: "Peak motor output torque in Newton-meters." },
      ],
      examples: [
        {
          title: "AMR Traction Wheel Drive",
          description: "High-torque geared rover drive motor.",
          jsonConfig: { max_rpm: 450.0, max_torque_nm: 12.0 },
        },
      ],
    },
  },
  {
    model: "sim.gripper",
    name: "SimGripper Parallel End-Effector",
    category: "actuator",
    sourceTier: "simulation",
    publisher: "HIYELX Simulation Lab",
    publishedAt: "2026-11-05",
    version: "1.0.0",
    license: "Apache-2.0",
    summary:
      "Parallel two-finger gripper with aperture control, grip force limits, and attached-payload collision geometry.",
    contents: ["Aperture Kinematic Model", "Grasp Force Limiter", "Payload Collision Attachment"],
    capabilities: ["can_set_aperture", "can_set_torque", "has_grasp_state"],
    defaultSettings: { min_aperture_m: 0.0, max_aperture_m: 0.08, max_force_n: 40.0 },
    documentation: {
      overview:
        "Simulates a two-jaw parallel end-effector mounted on the robot tool flange. Automatically couples to Motion Lab Pick & Place grasp/release steps and 3D conveyor workpiece gripping.",
      hardwareNotes:
        "Set depends_on to your arm or wrist joint so the gripper initializes after the manipulator chain.",
      parameters: [
        { key: "min_aperture_m", type: "number", defaultValue: "0.0", description: "Fully closed jaw opening in meters (>= 0)." },
        { key: "max_aperture_m", type: "number", defaultValue: "0.08", description: "Fully open jaw span in meters." },
        { key: "max_force_n", type: "number", defaultValue: "40.0", description: "Maximum clamping force in Newtons." },
      ],
      examples: [
        {
          title: "Delicate PCB Soft-Grasp",
          description: "Low-force narrow jaw envelope for electronics handling.",
          jsonConfig: { min_aperture_m: 0.004, max_aperture_m: 0.06, max_force_n: 18.0 },
        },
      ],
    },
  },
  {
    model: "sim.imu",
    name: "SimIMU 9-DOF Inertial Sensor",
    category: "spatial",
    sourceTier: "simulation",
    publisher: "HIYELX Simulation Lab",
    publishedAt: "2026-11-05",
    version: "1.0.0",
    license: "Apache-2.0",
    summary:
      "Deterministic 9-DOF accelerometer, gyroscope, and orientation quaternion sensor for closed-loop stabilization.",
    contents: ["Quaternion Orientation Stream", "3-Axis Angular Rate & Linear Accel"],
    capabilities: [
      "has_orientation_quaternion",
      "has_angular_velocity_3d",
      "has_linear_acceleration_3d",
    ],
    defaultSettings: { sample_rate_hz: 100.0 },
    documentation: {
      overview:
        "Emits deterministic 3-axis linear acceleration, angular velocity, and unit quaternion orientation frames for mobile base localization, gimbal stabilization, and vibration health checks.",
      hardwareNotes:
        "Typical root dependency node (depends_on: []). Actuators and navigation services depend on IMU readiness.",
      parameters: [
        { key: "sample_rate_hz", type: "number", defaultValue: "100.0", description: "Sampling frequency in Hz (must be > 0)." },
      ],
      examples: [
        {
          title: "High-Rate Gimbal IMU (200 Hz)",
          description: "Low-jitter inertial stream for 2-axis stabilized cameras.",
          jsonConfig: { sample_rate_hz: 200.0 },
        },
      ],
    },
  },
  {
    model: "sim.encoder",
    name: "SimEncoder Quadrature Feedback",
    category: "feedback",
    sourceTier: "simulation",
    publisher: "HIYELX Simulation Lab",
    publishedAt: "2026-11-05",
    version: "1.0.0",
    license: "Apache-2.0",
    summary: "High-resolution quadrature encoder preset providing deterministic tick and velocity feedback.",
    contents: ["CPR Tick Counter", "Velocity Estimator"],
    capabilities: ["has_encoder_ticks", "has_angular_position", "has_angular_velocity"],
    defaultSettings: { resolution_cpr: 4096 },
    documentation: {
      overview:
        "Deterministic rotary quadrature encoder publishing integer tick counts, radians, and estimated velocity for closed-loop PID and odometry pipelines.",
      hardwareNotes: "resolution_cpr must be a positive integer (e.g., 1024, 4096, 16384).",
      parameters: [
        { key: "resolution_cpr", type: "integer", defaultValue: "4096", description: "Counts per revolution (CPR)." },
      ],
      examples: [
        {
          title: "High-Precision 14-Bit Joint Encoder",
          description: "16,384 CPR optical encoder for fine manipulator repeatability.",
          jsonConfig: { resolution_cpr: 16384 },
        },
      ],
    },
  },
  {
    model: "sim.range_sensor",
    name: "SimRangeSensor ToF / Safety Lidar",
    category: "spatial",
    sourceTier: "simulation",
    publisher: "HIYELX Simulation Lab",
    publishedAt: "2026-11-05",
    version: "1.0.0",
    license: "Apache-2.0",
    summary: "Time-of-Flight and planar range sensor preset for obstacle avoidance and proximity safe-stop triggers.",
    contents: ["Ray-Cast Distance Estimator", "Configurable FOV & Min/Max Bounds"],
    capabilities: ["has_range_meters"],
    defaultSettings: { min_range_m: 0.02, max_range_m: 4.0, fov_deg: 15.0 },
    documentation: {
      overview:
        "Measures obstacle clearance inside the simulated workspace envelope and integrates with Event Triggers (`range_m < 0.20`) for deterministic safe_stop() protection.",
      hardwareNotes: "max_range_m must exceed min_range_m; fov_deg must stay within (0, 360].",
      parameters: [
        { key: "min_range_m", type: "number", defaultValue: "0.02", description: "Minimum measurable distance in meters." },
        { key: "max_range_m", type: "number", defaultValue: "4.0", description: "Maximum detection horizon in meters." },
        { key: "fov_deg", type: "number", defaultValue: "15.0", description: "Sensor field of view in degrees." },
      ],
      examples: [
        {
          title: "Cell Perimeter Safety Curtain",
          description: "Wide-FOV 6m proximity guard for assembly cells.",
          jsonConfig: { min_range_m: 0.05, max_range_m: 6.0, fov_deg: 120.0 },
        },
      ],
    },
  },
  {
    model: "mock.camera",
    name: "HIYELX RGB-D Camera Pipeline",
    category: "vision",
    sourceTier: "hiyelx_official",
    publisher: "HIYELX Vision Team",
    publishedAt: "2026-11-10",
    version: "1.1.0",
    license: "Apache-2.0",
    summary: "Vendor-neutral RGB frame stream compatible with local ONNX vision detectors and wrist/overhead mounts.",
    contents: ["Frame Streamer Interface", "Intrinsics Calibration Metadata"],
    capabilities: ["can_stream_frames", "has_rgb_frame"],
    defaultSettings: { width: 1280, height: 720, fps: 30 },
    documentation: {
      overview:
        "Vendor-neutral RGB frame pipeline backing local vision pose estimation, anomaly inspection, and wrist-mounted pick-and-place verification.",
      hardwareNotes: "Recommended to isolate heavy vision inference on a dedicated Sub-Part (e.g. RPi 5 / Jetson Orin).",
      parameters: [
        { key: "width", type: "integer", defaultValue: "1280", description: "Frame horizontal resolution in pixels." },
        { key: "height", type: "integer", defaultValue: "720", description: "Frame vertical resolution in pixels." },
        { key: "fps", type: "integer", defaultValue: "30", description: "Target frame capture rate." },
      ],
      examples: [
        {
          title: "Low-Latency 640×480 Wrist Cam",
          description: "60 FPS compact stream for real-time visual servoing.",
          jsonConfig: { width: 640, height: 480, fps: 60 },
        },
      ],
    },
  },
  {
    model: "mock.motor",
    name: "Mock Reference Motor",
    category: "actuator",
    sourceTier: "simulation",
    publisher: "HIYELX Core Team",
    publishedAt: "2026-10-06",
    version: "1.0.0",
    license: "Apache-2.0",
    summary: "Lightweight software-only reference motor for CI tests, DAG verification, and driver compliance harnesses.",
    contents: ["Compliance Harness Reference Actuator"],
    capabilities: ["can_set_velocity", "has_angular_position", "has_angular_velocity"],
    defaultSettings: { max_rpm: 300.0 },
    documentation: {
      overview:
        "Minimal software-only actuator implementing the HIYELX Motor HAL contract for deterministic CI pipelines and fast lifecycle startup testing.",
      hardwareNotes: "No external hardware required; runs cleanly in air-gapped CI environments.",
      parameters: [
        { key: "max_rpm", type: "number", defaultValue: "300.0", description: "Nominal maximum RPM limit." },
      ],
      examples: [
        {
          title: "CI Compliance Default",
          description: "Standard 300 RPM software motor.",
          jsonConfig: { max_rpm: 300.0 },
        },
      ],
    },
  },
  {
    model: "community.lidar.rplidar_a2",
    name: "Slamtec RPLIDAR A2M8 (Community)",
    category: "spatial",
    sourceTier: "community",
    publisher: "OpenRobotics Community",
    publishedAt: "2026-11-22",
    version: "0.4.0",
    license: "MIT",
    summary:
      "Community-contributed 360-degree 2D laser scanner driver packaged with HIYELX External Module SDK.",
    contents: [
      "Serial Scan Parser (2D Polar)",
      "OccupancyGrid2D Adapter",
      "Community Module Manifest (hiyelx.manifest.yaml)",
    ],
    capabilities: ["has_range_meters", "has_2d_laserscan"],
    defaultSettings: {
      serial_port: "/dev/ttyUSB1",
      scan_frequency_hz: 10,
      max_range_m: 12.0,
    },
    documentation: {
      overview:
        "Community-maintained HAL adapter for Slamtec RPLIDAR A2M8 360° planar scanners. Streams 2D polar ranges directly into HIYELX Hybrid A* navigation occupancy maps.",
      hardwareNotes:
        "Connect via CP2102 USB-UART adapter (115200 baud). Verify udev permissions on `/dev/ttyUSB*` before field deployment.",
      parameters: [
        { key: "serial_port", type: "string", defaultValue: '"/dev/ttyUSB1"', description: "UART device path for the RPLIDAR bridge." },
        { key: "scan_frequency_hz", type: "number", defaultValue: "10", description: "Scanner rotation frequency (5–15 Hz)." },
        { key: "max_range_m", type: "number", defaultValue: "12.0", description: "Maximum valid return cutoff distance in meters." },
      ],
      examples: [
        {
          title: "Warehouse AMR 10 Hz Scan",
          description: "Standard 12 m indoor corridor scanning profile.",
          jsonConfig: { serial_port: "/dev/ttyUSB1", scan_frequency_hz: 10, max_range_m: 12.0 },
        },
      ],
    },
  },
  {
    model: "community.gripper.robotiq_2f85",
    name: "Robotiq 2F-85 Adaptive Gripper (Community)",
    category: "actuator",
    sourceTier: "community",
    publisher: "Anatolia Automation Labs",
    publishedAt: "2026-11-24",
    version: "0.9.1",
    license: "Apache-2.0",
    summary:
      "Community Modbus-RTU driver for Robotiq 2F-85 parallel adaptive gripper with object-slip detection.",
    contents: [
      "Modbus-RTU HAL Adapter",
      "Force/Speed Control Attributes",
      "UR5e Flange Mount Frame Preset",
    ],
    capabilities: ["can_set_aperture", "can_set_torque", "has_object_detected"],
    defaultSettings: {
      interface: "/dev/ttyUSB2",
      slave_id: 9,
      speed: 1.0,
      force_n: 45.0,
    },
    documentation: {
      overview:
        "Community Modbus-RTU driver for Robotiq 2F-85 adaptive grippers designed for direct UR5e tool-flange mounting. Automatically exposes 85 mm parallel stroke in HIYELX Motion & Simulation.",
      hardwareNotes:
        "Default RS-485 slave_id is 9 at 115200 baud. Link to your UR5e arm component via depends_on.",
      parameters: [
        { key: "interface", type: "string", defaultValue: '"/dev/ttyUSB2"', description: "RS-485 / USB serial interface." },
        { key: "slave_id", type: "integer", defaultValue: "9", description: "Modbus-RTU device slave address." },
        { key: "speed", type: "number", defaultValue: "1.0", description: "Normalized finger closing speed (0.1 – 1.0)." },
        { key: "force_n", type: "number", defaultValue: "45.0", description: "Target grasp force in Newtons (20 – 235 N)." },
      ],
      examples: [
        {
          title: "UR5e Tool Flange Integration",
          description: "Standard 45 N adaptive grasp synced with UR5e pick-and-place.",
          jsonConfig: { interface: "/dev/ttyUSB2", slave_id: 9, speed: 1.0, force_n: 45.0 },
        },
      ],
    },
  },
  {
    model: "arm.abb.irb120",
    name: "ABB IRB 120 6-DOF Compact Arm (Community)",
    category: "actuator",
    sourceTier: "community",
    publisher: "EuroFab Robotics Community",
    publishedAt: "2026-11-26",
    version: "1.2.0",
    license: "Apache-2.0",
    summary:
      "Community HAL adapter for ABB IRB 120 6-axis industrial manipulators (580 mm reach, 3 kg payload). Runs as a HIYELX Robotics digital twin in simulation.",
    contents: [
      "ABB EGM / RWS HAL Bridge",
      "6-DOF Kinematic Envelope (580 mm reach)",
      "HIYELX Robotics Simulation Twin Binding",
    ],
    capabilities: ["can_set_position", "can_plan_se3", "has_joint_positions", "has_torque_feedback"],
    defaultSettings: {
      "arm-model": "irb120",
      "simulate-time": true,
      speed: 1.8,
      reach_m: 0.58,
      payload_kg: 3.0,
      controller_ip: "192.168.125.1",
    },
    documentation: {
      overview:
        "Community-maintained HAL driver wrapping ABB IRC5 / OmniCore Externally Guided Motion (EGM) behind HIYELX's vendor-neutral arm interface. Motion planning and 3D simulation always execute under the HIYELX Robotics twin without leaking proprietary vendor APIs into application code.",
      hardwareNotes:
        "Enable EGM UDP channel (port 6510) on the physical controller. In simulation mode (`backend: sim`), runs deterministically at 50 Hz with zero external controller required.",
      parameters: [
        { key: "arm-model", type: "string", defaultValue: '"irb120"', description: "Kinematic envelope identifier." },
        { key: "speed", type: "number", defaultValue: "1.8", description: "Joint velocity multiplier (0.2 – 3.0)." },
        { key: "reach_m", type: "number", defaultValue: "0.58", description: "Nominal workspace reach radius in meters." },
        { key: "payload_kg", type: "number", defaultValue: "3.0", description: "Rated end-effector payload in kg." },
        { key: "controller_ip", type: "string", defaultValue: '"192.168.125.1"', description: "IRC5 / OmniCore Ethernet endpoint for hardware mode." },
      ],
      examples: [
        {
          title: "Compact Electronics Pick & Place",
          description: "High-agility 3 kg payload cell configuration.",
          jsonConfig: { "arm-model": "irb120", "simulate-time": true, speed: 2.1, reach_m: 0.58, payload_kg: 3.0 },
        },
      ],
    },
  },
  {
    model: "arm.kuka.kr6",
    name: "KUKA KR 6 R700 6-DOF Arm (Community)",
    category: "actuator",
    sourceTier: "community",
    publisher: "Stuttgart Automation Guild",
    publishedAt: "2026-11-26",
    version: "1.1.0",
    license: "Apache-2.0",
    summary:
      "Community HAL adapter for KUKA KR 6 R700 sixx industrial arms (706 mm reach, 6 kg payload) with RSI/FRI transport abstraction.",
    contents: [
      "KUKA RSI / FRI HAL Driver",
      "6-DOF AGILUS Kinematic Limits",
      "HIYELX Robotics Simulation Twin Binding",
    ],
    capabilities: ["can_set_position", "can_plan_se3", "has_joint_positions", "has_torque_feedback"],
    defaultSettings: {
      "arm-model": "kr6-r700",
      "simulate-time": true,
      speed: 2.0,
      reach_m: 0.71,
      payload_kg: 6.0,
    },
    documentation: {
      overview:
        "Bridges KUKA KR C4 / KR C5 compact manipulators into HIYELX Runtime Manager. Uses HIYELX Robotics branded kinematics, TOPP-RA time parameterization, and CHOMP obstacle avoidance in Studio.",
      hardwareNotes:
        "Configure KUKA Robot Sensor Interface (RSI) on isolated local LAN. Hardware calls remain strictly inside the HAL adapter.",
      parameters: [
        { key: "arm-model", type: "string", defaultValue: '"kr6-r700"', description: "Kinematics model variant." },
        { key: "speed", type: "number", defaultValue: "2.0", description: "Velocity multiplier for TOPP-RA." },
        { key: "reach_m", type: "number", defaultValue: "0.71", description: "Workspace reach envelope in meters." },
        { key: "payload_kg", type: "number", defaultValue: "6.0", description: "Nominal payload mass in kg." },
      ],
      examples: [
        {
          title: "Precision Arc-Weld & Contour Cell",
          description: "Smooth Cartesian speed cap for continuous path welding.",
          jsonConfig: { "arm-model": "kr6-r700", "simulate-time": true, speed: 1.4, reach_m: 0.71, payload_kg: 5.0 },
        },
      ],
    },
  },
  {
    model: "arm.fanuc.lrmate200id",
    name: "FANUC LR Mate 200iD 6-DOF Arm (Community)",
    category: "actuator",
    sourceTier: "community",
    publisher: "Precision Cell Collective",
    publishedAt: "2026-11-27",
    version: "1.0.2",
    license: "Apache-2.0",
    summary:
      "Community HAL adapter for FANUC LR Mate 200iD tabletop industrial manipulators (717 mm reach, 7 kg payload) for high-cycle sorting.",
    contents: [
      "FANUC Stream Motion HAL Bridge",
      "6-DOF High-Speed Joint Envelope",
      "HIYELX Robotics Simulation Twin Binding",
    ],
    capabilities: ["can_set_position", "can_plan_se3", "has_joint_positions", "has_torque_feedback"],
    defaultSettings: {
      "arm-model": "lrmate-200id",
      "simulate-time": true,
      speed: 2.2,
      reach_m: 0.72,
      payload_kg: 7.0,
    },
    documentation: {
      overview:
        "Community adapter exposing FANUC R-30iB Stream Motion behind the vendor-neutral HIYELX arm contract. Simulation & Motion Lab run strictly under the HIYELX Robotics digital twin.",
      hardwareNotes:
        "Verify Stream Motion Option J519 is licensed on physical hardware; simulation requires zero external licenses.",
      parameters: [
        { key: "arm-model", type: "string", defaultValue: '"lrmate-200id"', description: "Arm kinematics profile." },
        { key: "speed", type: "number", defaultValue: "2.2", description: "Velocity scale factor." },
        { key: "reach_m", type: "number", defaultValue: "0.72", description: "Workspace reach radius in meters." },
        { key: "payload_kg", type: "number", defaultValue: "7.0", description: "Rated payload mass in kg." },
      ],
      examples: [
        {
          title: "High-Cycle Conveyor Sorting",
          description: "2.2x speed profile tuned for TOPP-RA rapid pick-and-place.",
          jsonConfig: { "arm-model": "lrmate-200id", "simulate-time": true, speed: 2.2, reach_m: 0.72, payload_kg: 7.0 },
        },
      ],
    },
  },
];

export function findComponentProfile(model: string): ComponentCatalogProfile | null {
  return HIYELX_COMPONENT_PROFILES.find((profile) => profile.model === model) ?? null;
}

export const HIYELX_ROBOT_TEMPLATES: readonly RobotTemplateSpec[] = [
  {
    id: "tpl-abb-irb120-6dof",
    name: "ABB IRB 120 · 6-DOF Pick & Place Cell",
    category: "manipulator",
    sourceTier: "community",
    publisher: "EuroFab Robotics Community",
    publishedAt: "2026-11-26",
    version: "1.2.0",
    license: "Apache-2.0",
    summary:
      "Ready-to-deploy 6-DOF ABB IRB 120 manipulator cell with parallel gripper, 9-DOF cell IMU, proximity safety curtain, and torque safe_stop trigger.",
    readme:
      "Pulls a complete ABB IRB 120 HAL topology in one click instead of assembling joints manually. All HAL interfaces stay vendor-neutral, while Motion Planning and 3D Simulation execute strictly as a HIYELX Robotics 6-DOF Digital Twin.",
    simDisplayName: "HIYELX Robotics · 6-DOF Articulated Twin",
    dofCount: 6,
    recommendedEnvTemplateId: "env-tpl-conveyor-pick",
    components: [
      {
        suggestedId: "cell_imu",
        category: "spatial",
        model: "sim.imu",
        dependsOn: [],
        settings: { sample_rate_hz: 100.0 },
      },
      {
        suggestedId: "safety_curtain",
        category: "spatial",
        model: "sim.range_sensor",
        dependsOn: [],
        settings: { min_range_m: 0.05, max_range_m: 4.0, fov_deg: 90.0 },
      },
      {
        suggestedId: "abb_irb120_arm",
        category: "actuator",
        model: "arm.abb.irb120",
        dependsOn: ["cell_imu", "safety_curtain"],
        settings: { "arm-model": "irb120", "simulate-time": true, speed: 1.8, reach_m: 0.58, payload_kg: 3.0 },
      },
      {
        suggestedId: "tool_gripper",
        category: "actuator",
        model: "sim.gripper",
        dependsOn: ["abb_irb120_arm"],
        settings: { min_aperture_m: 0.0, max_aperture_m: 0.08, max_force_n: 38.0 },
      },
    ],
    triggers: [
      {
        id: "trig-tpl-abb-torque",
        name: "Arm Torque > 90% Safe-Stop",
        enabled: true,
        event: "sensor_threshold",
        sourceComponent: "abb_irb120_arm",
        metric: "torque_ratio",
        operator: "gt",
        threshold: 0.9,
        action: "safe_stop",
        actionTarget: null,
        cooldownSeconds: 2.0,
      },
    ],
  },
  {
    id: "tpl-kuka-kr6-welding",
    name: "KUKA KR 6 R700 · Precision Contour & Weld Cell",
    category: "manipulator",
    sourceTier: "community",
    publisher: "Stuttgart Automation Guild",
    publishedAt: "2026-11-26",
    version: "1.1.0",
    license: "Apache-2.0",
    summary:
      "6-DOF KUKA KR 6 R700 arm paired with wrist inspection camera, base IMU, and continuous-path Cartesian motion defaults.",
    readme:
      "Designed for precision surface contour, sealant dispensing, and robotic welding validation. Imports directly into HIYELX Builder and simulates cleanly under HIYELX Robotics 6-DOF kinematics.",
    simDisplayName: "HIYELX Robotics · 6-DOF Industrial Twin",
    dofCount: 6,
    recommendedEnvTemplateId: "env-tpl-obstacle-course",
    components: [
      {
        suggestedId: "base_imu",
        category: "spatial",
        model: "sim.imu",
        dependsOn: [],
        settings: { sample_rate_hz: 100.0 },
      },
      {
        suggestedId: "kuka_kr6_arm",
        category: "actuator",
        model: "arm.kuka.kr6",
        dependsOn: ["base_imu"],
        settings: { "arm-model": "kr6-r700", "simulate-time": true, speed: 1.6, reach_m: 0.71, payload_kg: 6.0 },
      },
      {
        suggestedId: "seam_camera",
        category: "vision",
        model: "mock.camera",
        dependsOn: ["kuka_kr6_arm"],
        settings: { width: 1280, height: 720, fps: 30 },
      },
    ],
  },
  {
    id: "tpl-fanuc-lrmate-200id",
    name: "FANUC LR Mate 200iD · High-Speed Palletizer",
    category: "manipulator",
    sourceTier: "community",
    publisher: "Precision Cell Collective",
    publishedAt: "2026-11-27",
    version: "1.0.2",
    license: "Apache-2.0",
    summary:
      "High-cycle 6-DOF FANUC LR Mate 200iD manipulator with adaptive 85 mm gripper and quadrature conveyor feedback encoder.",
    readme:
      "Community template optimized for 2×2 palletizing cycles and high-speed conveyor tracking. Simulates strictly under the HIYELX Robotics 6-DOF digital twin.",
    simDisplayName: "HIYELX Robotics · 6-DOF High-Speed Twin",
    dofCount: 6,
    recommendedEnvTemplateId: "env-tpl-dual-palletize",
    components: [
      {
        suggestedId: "belt_encoder",
        category: "feedback",
        model: "sim.encoder",
        dependsOn: [],
        settings: { resolution_cpr: 4096 },
      },
      {
        suggestedId: "fanuc_lrmate_arm",
        category: "actuator",
        model: "arm.fanuc.lrmate200id",
        dependsOn: ["belt_encoder"],
        settings: { "arm-model": "lrmate-200id", "simulate-time": true, speed: 2.2, reach_m: 0.72, payload_kg: 7.0 },
      },
      {
        suggestedId: "adaptive_gripper",
        category: "actuator",
        model: "community.gripper.robotiq_2f85",
        dependsOn: ["fanuc_lrmate_arm"],
        settings: { interface: "/dev/ttyUSB2", slave_id: 9, speed: 1.0, force_n: 45.0 },
      },
    ],
  },
  {
    id: "tpl-ur5e-assembly-cell",
    name: "UR5e · Collaborative Assembly & Vision Cell",
    category: "manipulator",
    sourceTier: "hiyelx_official",
    publisher: "HIYELX Core Team",
    publishedAt: "2026-11-20",
    version: "1.0.0",
    license: "Apache-2.0",
    summary:
      "Official HIYELX collaborative 6-DOF arm cell with Robotiq-compatible gripper, wrist RGB-D camera, and safety range guard.",
    readme:
      "Canonical HIYELX cobot assembly blueprint supporting 50 Hz TOPP-RA trajectory planning, obstacle avoidance, and deterministic simulation parity.",
    simDisplayName: "HIYELX Robotics · 6-DOF Cobot Twin",
    dofCount: 6,
    recommendedEnvTemplateId: "env-tpl-conveyor-pick",
    components: [
      {
        suggestedId: "cell_imu",
        category: "spatial",
        model: "sim.imu",
        dependsOn: [],
        settings: { sample_rate_hz: 100.0 },
      },
      {
        suggestedId: "ur5e_arm",
        category: "actuator",
        model: "arm.hiyelx.ur5e",
        dependsOn: ["cell_imu"],
        settings: { "arm-model": "ur5e", "simulate-time": true, speed: 1.5 },
      },
      {
        suggestedId: "wrist_gripper",
        category: "actuator",
        model: "sim.gripper",
        dependsOn: ["ur5e_arm"],
        settings: { min_aperture_m: 0.0, max_aperture_m: 0.085, max_force_n: 42.0 },
      },
      {
        suggestedId: "wrist_camera",
        category: "vision",
        model: "mock.camera",
        dependsOn: ["ur5e_arm"],
        settings: { width: 1280, height: 720, fps: 30 },
      },
    ],
  },
  {
    id: "tpl-hiyelx-apex-6dof",
    name: "HIYELX Apex · 6-DOF Reference Manipulator",
    category: "manipulator",
    sourceTier: "hiyelx_official",
    publisher: "HIYELX Core Team",
    publishedAt: "2026-11-18",
    version: "1.0.0",
    license: "Apache-2.0",
    summary:
      "Flagship HIYELX Robotics 6-DOF articulated arm built from discrete joint actuators, parallel gripper, and 9-DOF IMU for full joint-level tuning.",
    readme:
      "Exposes every single joint (`joint_1`..`joint_6`) individually in Robot Builder so engineers can inspect per-joint torque caps, angle stops, and closed-loop control laws.",
    simDisplayName: "HIYELX Robotics · Apex 6-DOF Twin",
    dofCount: 6,
    recommendedEnvTemplateId: "env-tpl-conveyor-pick",
    components: [
      {
        suggestedId: "base_imu",
        category: "spatial",
        model: "sim.imu",
        dependsOn: [],
        settings: { sample_rate_hz: 100.0 },
      },
      {
        suggestedId: "joint_1",
        category: "actuator",
        model: "sim.servo",
        dependsOn: ["base_imu"],
        settings: { profile: "XL430", min_angle_deg: -170, max_angle_deg: 170, max_speed_deg_per_s: 240, max_torque_nm: 1.8 },
      },
      {
        suggestedId: "joint_2",
        category: "actuator",
        model: "sim.servo",
        dependsOn: ["joint_1"],
        settings: { profile: "XL430", min_angle_deg: -100, max_angle_deg: 100, max_speed_deg_per_s: 180, max_torque_nm: 1.8 },
      },
      {
        suggestedId: "joint_3",
        category: "actuator",
        model: "sim.servo",
        dependsOn: ["joint_2"],
        settings: { profile: "XL430", min_angle_deg: -135, max_angle_deg: 135, max_speed_deg_per_s: 180, max_torque_nm: 1.6 },
      },
      {
        suggestedId: "joint_4",
        category: "actuator",
        model: "sim.servo",
        dependsOn: ["joint_3"],
        settings: { profile: "XL430", min_angle_deg: -170, max_angle_deg: 170, max_speed_deg_per_s: 200, max_torque_nm: 1.4 },
      },
      {
        suggestedId: "joint_5",
        category: "actuator",
        model: "sim.servo",
        dependsOn: ["joint_4"],
        settings: { profile: "XL430", min_angle_deg: -125, max_angle_deg: 125, max_speed_deg_per_s: 200, max_torque_nm: 1.4 },
      },
      {
        suggestedId: "joint_6",
        category: "actuator",
        model: "sim.servo",
        dependsOn: ["joint_5"],
        settings: { profile: "XL430", min_angle_deg: -180, max_angle_deg: 180, max_speed_deg_per_s: 240, max_torque_nm: 1.2 },
      },
      {
        suggestedId: "tool_gripper",
        category: "actuator",
        model: "sim.gripper",
        dependsOn: ["joint_6"],
        settings: { min_aperture_m: 0.0, max_aperture_m: 0.08, max_force_n: 40.0 },
      },
    ],
  },
  {
    id: "tpl-hiyelx-4dof-lab",
    name: "HIYELX 4-DOF · Desktop Kinematics Lab Arm",
    category: "lab",
    sourceTier: "simulation",
    publisher: "HIYELX Simulation Lab",
    publishedAt: "2026-11-12",
    version: "1.0.0",
    license: "Apache-2.0",
    summary:
      "Lightweight 4-DOF benchtop servo manipulator with parallel gripper for rapid IK, BiRRT*, and PID/MPC education and prototyping.",
    readme:
      "Fast 4-axis articulated arm preset ideal for quick motion planning experiments and university/R&D robotics benches.",
    simDisplayName: "HIYELX Robotics · 4-DOF Lab Twin",
    dofCount: 4,
    recommendedEnvTemplateId: "env-tpl-vision-bench",
    components: [
      {
        suggestedId: "base_yaw",
        category: "actuator",
        model: "sim.servo",
        dependsOn: [],
        settings: { profile: "MG995", min_angle_deg: 0, max_angle_deg: 180, max_speed_deg_per_s: 220, max_torque_nm: 1.2 },
      },
      {
        suggestedId: "shoulder_pitch",
        category: "actuator",
        model: "sim.servo",
        dependsOn: ["base_yaw"],
        settings: { profile: "MG995", min_angle_deg: 15, max_angle_deg: 165, max_speed_deg_per_s: 180, max_torque_nm: 1.2 },
      },
      {
        suggestedId: "elbow_pitch",
        category: "actuator",
        model: "sim.servo",
        dependsOn: ["shoulder_pitch"],
        settings: { profile: "MG995", min_angle_deg: 0, max_angle_deg: 180, max_speed_deg_per_s: 220, max_torque_nm: 1.0 },
      },
      {
        suggestedId: "wrist_pitch",
        category: "actuator",
        model: "sim.servo",
        dependsOn: ["elbow_pitch"],
        settings: { profile: "MG995", min_angle_deg: 0, max_angle_deg: 180, max_speed_deg_per_s: 260, max_torque_nm: 1.0 },
      },
      {
        suggestedId: "end_gripper",
        category: "actuator",
        model: "sim.gripper",
        dependsOn: ["wrist_pitch"],
        settings: { min_aperture_m: 0.0, max_aperture_m: 0.06, max_force_n: 25.0 },
      },
    ],
  },
  {
    id: "tpl-hiyelx-amr-rover",
    name: "HIYELX AMR · Differential-Drive Mobile Rover",
    category: "mobile",
    sourceTier: "hiyelx_official",
    publisher: "HIYELX Core Team",
    publishedAt: "2026-11-16",
    version: "1.0.0",
    license: "Apache-2.0",
    summary:
      "Dual brushless traction drive with quadrature wheel encoders, 9-DOF chassis IMU, and 360° safety lidar for Hybrid A* navigation.",
    readme:
      "Canonical HIYELX autonomous mobile robot (AMR) platform pre-wired with closed-loop odometry and proximity safe_stop protection.",
    simDisplayName: "HIYELX Robotics · Autonomous Rover Twin",
    dofCount: 2,
    recommendedEnvTemplateId: "env-tpl-empty-cell",
    components: [
      {
        suggestedId: "chassis_imu",
        category: "spatial",
        model: "sim.imu",
        dependsOn: [],
        settings: { sample_rate_hz: 100.0 },
      },
      {
        suggestedId: "front_lidar",
        category: "spatial",
        model: "community.lidar.rplidar_a2",
        dependsOn: [],
        settings: { serial_port: "/dev/ttyUSB1", scan_frequency_hz: 10, max_range_m: 12.0 },
      },
      {
        suggestedId: "left_encoder",
        category: "feedback",
        model: "sim.encoder",
        dependsOn: [],
        settings: { resolution_cpr: 4096 },
      },
      {
        suggestedId: "right_encoder",
        category: "feedback",
        model: "sim.encoder",
        dependsOn: [],
        settings: { resolution_cpr: 4096 },
      },
      {
        suggestedId: "left_wheel",
        category: "actuator",
        model: "sim.bldc",
        dependsOn: ["chassis_imu", "left_encoder"],
        settings: { max_rpm: 450.0, max_torque_nm: 12.0 },
      },
      {
        suggestedId: "right_wheel",
        category: "actuator",
        model: "sim.bldc",
        dependsOn: ["chassis_imu", "right_encoder"],
        settings: { max_rpm: 450.0, max_torque_nm: 12.0 },
      },
    ],
  },
  {
    id: "tpl-hiyelx-vision-gimbal",
    name: "HIYELX Optical · 2-Axis Stabilized Inspection Gimbal",
    category: "vision",
    sourceTier: "simulation",
    publisher: "HIYELX Vision Team",
    publishedAt: "2026-11-15",
    version: "1.0.0",
    license: "Apache-2.0",
    summary:
      "2-DOF pan/tilt optical tracking rig with 200 Hz stabilization IMU and 60 FPS RGB inspection camera.",
    readme:
      "Low-jitter stabilized camera mount ready for automated visual QA benches and overhead workpiece tracking.",
    simDisplayName: "HIYELX Robotics · 2-Axis Gimbal Twin",
    dofCount: 2,
    recommendedEnvTemplateId: "env-tpl-vision-bench",
    components: [
      {
        suggestedId: "gimbal_imu",
        category: "spatial",
        model: "sim.imu",
        dependsOn: [],
        settings: { sample_rate_hz: 200.0 },
      },
      {
        suggestedId: "pan_servo",
        category: "actuator",
        model: "sim.servo",
        dependsOn: ["gimbal_imu"],
        settings: { profile: "XL430", min_angle_deg: -120, max_angle_deg: 120, max_speed_deg_per_s: 300, max_torque_nm: 1.4 },
      },
      {
        suggestedId: "tilt_servo",
        category: "actuator",
        model: "sim.servo",
        dependsOn: ["pan_servo"],
        settings: { profile: "XL430", min_angle_deg: -60, max_angle_deg: 60, max_speed_deg_per_s: 300, max_torque_nm: 1.4 },
      },
      {
        suggestedId: "inspection_cam",
        category: "vision",
        model: "mock.camera",
        dependsOn: ["tilt_servo"],
        settings: { width: 1280, height: 720, fps: 60 },
      },
    ],
  },
];

export function findRobotTemplate(id: string): RobotTemplateSpec | null {
  return HIYELX_ROBOT_TEMPLATES.find((tpl) => tpl.id === id) ?? null;
}

export const BUILTIN_SERVICE_BLOCKS: readonly PartServiceBlock[] = [
  {
    id: "motion_service",
    name: "HiyelxMotionService (6-Stage TOPP-RA)",
    serviceType: "hiyelx.motion.v1",
    model: "toppra-birrt",
    enabled: true,
    dependsOn: [],
    settings: { default_profile: "toppra", seed: 42, enable_chomp_smoothing: true },
  },
  {
    id: "vision_detector",
    name: "HIYELX Vision Pose & Object Detector",
    serviceType: "hiyelx.vision.v1",
    model: "local-onnx-pose",
    enabled: true,
    dependsOn: [],
    settings: { confidence_threshold: 0.75, fps_limit: 20 },
  },
  {
    id: "data_capture",
    name: "Local Data Capture (history.sqlite3)",
    serviceType: "hiyelx.data_capture.v1",
    model: "sqlite-wal",
    enabled: true,
    dependsOn: [],
    settings: { store: "history.sqlite3", sample_rate_hz: 30, retention_days: 14 },
  },
  {
    id: "nav_hybrid_astar",
    name: "2D Hybrid A* Occupancy Navigation",
    serviceType: "hiyelx.navigation.v1",
    model: "hybrid-astar-2d",
    enabled: true,
    dependsOn: [],
    settings: { resolution_m: 0.05, wheelbase_m: 0.35 },
  },
];

export const BUILTIN_MODULE_BLOCKS: readonly PartModuleBlock[] = [
  {
    id: "mod-sim-presets",
    name: "HIYELX Simulation Presets",
    source: "builtin",
    packageName: "hiyelx.presets.sim",
    version: "1.0.0",
    providesModels: ["sim.servo", "sim.bldc", "sim.gripper", "sim.imu", "sim.encoder", "sim.range_sensor"],
    enabled: true,
  },
  {
    id: "mod-dynamixel-xl430",
    name: "DYNAMIXEL XL430 Protocol 2.0 Driver",
    source: "builtin",
    packageName: "hiyelx.drivers.dynamixel",
    version: "1.0.0",
    entrypoint: "register_dynamixel_xl430_motor",
    providesModels: ["motor.dynamixel.xl430"],
    enabled: true,
  },
  {
    id: "mod-stm32-pwm",
    name: "STM32F4 Nucleo PWM Servo Bridge",
    source: "local",
    packageName: "hiyelx_driver_stm32_pwm",
    version: "0.1.0",
    entrypoint: "register_stm32_pwm_driver",
    providesModels: ["servo.stm32.pwm"],
    enabled: true,
  },
  {
    id: "mod-act-policy",
    name: "Physical-AI ACT Policy Runtime (Local ONNX)",
    source: "registry",
    packageName: "hiyelx-policy-act-onnx",
    version: "0.2.0",
    entrypoint: "register_act_policy_service",
    providesModels: ["policy.act.onnx"],
    enabled: true,
  },
];

export const ASSISTED_SETUP_RECIPES: readonly AssistedSetupRecipe[] = [
  {
    id: "recipe-assembly-cell",
    title: "Industrial Pick & Place Assembly Cell",
    badge: "Manipulator · TOPP-RA",
    description:
      "Adds servo/gripper/IMU baseline + HiyelxMotionService + torque safe_stop trigger + shift-start calibration job.",
    componentModels: [
      { model: "sim.servo", suggestedId: "assist_wrist_servo" },
      { model: "sim.gripper", suggestedId: "assist_gripper" },
      { model: "sim.imu", suggestedId: "assist_cell_imu" },
    ],
    services: [BUILTIN_SERVICE_BLOCKS[0]!, BUILTIN_SERVICE_BLOCKS[2]!],
    modules: [BUILTIN_MODULE_BLOCKS[0]!],
    triggers: [
      {
        id: "trig-assist-torque",
        name: "Torque Limit > 90% Safe-Stop",
        enabled: true,
        event: "sensor_threshold",
        sourceComponent: "assist_wrist_servo",
        metric: "torque_ratio",
        operator: "gt",
        threshold: 0.9,
        action: "safe_stop",
        actionTarget: null,
        cooldownSeconds: 2.0,
      },
    ],
    jobs: [
      {
        id: "job-assist-calib",
        name: "Daily Joint Zeroing & Pre-Flight",
        enabled: true,
        scheduleType: "cron",
        intervalSeconds: null,
        cron: "0 7 * * *",
        taskKind: "calibration",
        target: "applications/calibrate.yaml",
        timeoutSeconds: 90,
        requirePreflightPass: true,
      },
    ],
  },
  {
    id: "recipe-vision-inspection",
    title: "Wrist RGB-D Vision & Anomaly Capture",
    badge: "Vision · Local AI",
    description:
      "Adds RGB camera + local Vision Detector service + SQLite Data Capture + offline alert trigger.",
    componentModels: [{ model: "mock.camera", suggestedId: "assist_wrist_cam" }],
    services: [BUILTIN_SERVICE_BLOCKS[1]!, BUILTIN_SERVICE_BLOCKS[2]!],
    modules: [BUILTIN_MODULE_BLOCKS[3]!],
    triggers: [
      {
        id: "trig-vision-offline",
        name: "Log Camera Part Disconnect",
        enabled: true,
        event: "part_offline",
        sourceComponent: "assist_wrist_cam",
        metric: null,
        operator: null,
        threshold: null,
        action: "log_history",
        actionTarget: "history.sqlite3",
        cooldownSeconds: 10.0,
      },
    ],
    jobs: [
      {
        id: "job-vision-capture",
        name: "Periodic Inspection Dataset Snapshot",
        enabled: true,
        scheduleType: "interval",
        intervalSeconds: 300,
        cron: null,
        taskKind: "data_capture",
        target: "history.sqlite3",
        timeoutSeconds: 45,
        requirePreflightPass: true,
      },
    ],
  },
  {
    id: "recipe-amr-safety",
    title: "AMR Safety Envelope & 2D Hybrid A* Nav",
    badge: "Mobile · Safety",
    description:
      "Adds range lidar + 9-DOF IMU + Hybrid A* Navigation service + proximity < 0.20m immediate safe_stop trigger.",
    componentModels: [
      { model: "sim.range_sensor", suggestedId: "assist_front_lidar" },
      { model: "sim.imu", suggestedId: "assist_chassis_imu" },
    ],
    services: [BUILTIN_SERVICE_BLOCKS[3]!],
    modules: [BUILTIN_MODULE_BLOCKS[0]!],
    triggers: [
      {
        id: "trig-proximity-stop",
        name: "Obstacle < 0.20m Emergency Safe-Stop",
        enabled: true,
        event: "sensor_threshold",
        sourceComponent: "assist_front_lidar",
        metric: "range_m",
        operator: "lt",
        threshold: 0.2,
        action: "safe_stop",
        actionTarget: null,
        cooldownSeconds: 1.0,
      },
    ],
    jobs: [
      {
        id: "job-nav-preflight",
        name: "Startup Safety & Sensor Self-Test",
        enabled: true,
        scheduleType: "on_startup",
        intervalSeconds: null,
        cron: null,
        taskKind: "preflight_check",
        target: "robot/robot.yaml",
        timeoutSeconds: 30,
        requirePreflightPass: true,
      },
    ],
  },
];

export function getPartServices(part: MachinePart): readonly PartServiceBlock[] {
  return part.services ?? [];
}

export function getPartModules(part: MachinePart): readonly PartModuleBlock[] {
  return part.modules ?? [];
}

export function getPartTriggers(part: MachinePart): readonly PartTriggerBlock[] {
  return part.triggers ?? [];
}

export function getPartJobs(part: MachinePart): readonly PartJobBlock[] {
  return part.jobs ?? [];
}

export function buildMachineDocumentV3(options: {
  readonly robotConfig: RobotConfig | null;
  readonly projectId: string;
  readonly projectName: string;
  readonly machine: MachineFleetRecord;
  readonly workspace: Workspace;
  readonly locations: readonly LocationNode[];
}): Record<string, unknown> {
  const pathNodes = getLocationPath(options.machine.locationId, options.locations);
  const locationSlugs = pathNodes.length > 0 ? pathNodes.map((loc) => loc.slug) : ["rd-lab"];
  const leafWindow =
    pathNodes[pathNodes.length - 1]?.maintenanceWindow ?? createDefaultMaintenanceWindow("lab");

  return {
    schema_version: "3",
    backend: options.robotConfig?.backend ?? "sim",
    physics_engine: options.robotConfig?.physics_engine ?? "kinematic",
    topology: {
      workspace: options.workspace.slug,
      location_path: locationSlugs,
      machine_id: options.machine.slug,
      machine_name: options.machine.name,
    },
    deployment: {
      rollout_tag: options.machine.rolloutTag,
      maintenance_window: {
        timezone: leafWindow.timezone,
        weekdays: [...leafWindow.weekdays],
        start_time: leafWindow.startTime,
        duration_minutes: leafWindow.durationMinutes,
      },
      require_preflight_pass: leafWindow.requirePreflightPass,
      auto_rollback_on_safe_stop: leafWindow.autoRollbackOnSafeStop,
    },
    parts: options.machine.parts.map((part) => {
      if (part.role === "remote_part") {
        return {
          id: part.id,
          role: part.role,
          remote_machine: part.remoteMachineRef ?? "production/shared-hub",
          access_mode: part.accessMode,
          ...(part.prefix ? { prefix: part.prefix } : {}),
        };
      }
      const isMain = part.role === "main";
      const partModules = getPartModules(part);
      const partServices = getPartServices(part);
      const partTriggers = getPartTriggers(part);
      const partJobs = getPartJobs(part);

      const resolvedServices =
        partServices.length > 0
          ? partServices.map((svc) => ({
              id: svc.id,
              type: svc.serviceType,
              model: svc.model,
              enabled: svc.enabled,
              ...(svc.dependsOn.length > 0 ? { depends_on: [...svc.dependsOn] } : {}),
              settings: { ...svc.settings },
            }))
          : isMain
            ? [
                {
                  id: "motion_service",
                  type: "hiyelx.motion.v1",
                  model: "toppra-birrt",
                  enabled: true,
                  settings: {
                    default_profile: "toppra",
                    seed: 42,
                    enable_chomp_smoothing: true,
                    active_project_id: options.projectId,
                    active_project_name: options.projectName,
                  },
                },
              ]
            : [];

      return {
        id: part.id,
        role: part.role,
        ...(part.parentPartId ? { parent_part: part.parentPartId } : {}),
        host: part.host,
        runtime: {
          tick_rate_hz: part.tickRateHz,
          heartbeat_timeout_ms: part.heartbeatTimeoutMs,
          log_level: options.robotConfig?.runtime.log_level ?? "INFO",
          history_retention_days: options.robotConfig?.runtime.history_retention_days ?? 7,
        },
        ...(partModules.length > 0
          ? {
              modules: partModules.map((mod) => ({
                id: mod.id,
                source: mod.source,
                package: mod.packageName,
                version: mod.version,
                ...(mod.entrypoint ? { entrypoint: mod.entrypoint } : {}),
                enabled: mod.enabled,
              })),
            }
          : {}),
        ...(part.fragmentAttachments.length > 0
          ? {
              fragments: part.fragmentAttachments.map((att) => ({
                ref: att.ref,
                tag: att.tag,
                ...(att.prefix ? { prefix: att.prefix } : {}),
                ...(att.disabled ? { disabled: true } : {}),
                variables: { ...att.variables },
                ...(Object.keys(att.overrides).length > 0 ? { overrides: att.overrides } : {}),
              })),
            }
          : {}),
        components: isMain
          ? (options.robotConfig?.components ?? []).map((comp) => ({
              id: comp.id,
              category: comp.category,
              model: comp.model,
              depends_on: [...comp.depends_on],
              settings: { ...comp.settings },
            }))
          : [],
        ...(resolvedServices.length > 0 ? { services: resolvedServices } : {}),
        ...(partTriggers.length > 0
          ? {
              triggers: partTriggers.map((trig) => ({
                id: trig.id,
                event: trig.event,
                action: trig.action,
                enabled: trig.enabled,
                ...(trig.sourceComponent ? { source_component: trig.sourceComponent } : {}),
                ...(trig.metric ? { metric: trig.metric } : {}),
                ...(trig.operator ? { operator: trig.operator } : {}),
                ...(trig.threshold !== null ? { threshold: trig.threshold } : {}),
                ...(trig.actionTarget ? { action_target: trig.actionTarget } : {}),
                cooldown_seconds: trig.cooldownSeconds,
              })),
            }
          : {}),
        ...(partJobs.length > 0
          ? {
              jobs: partJobs.map((job) => ({
                id: job.id,
                schedule_type: job.scheduleType,
                task_kind: job.taskKind,
                target: job.target,
                enabled: job.enabled,
                ...(job.intervalSeconds !== null ? { interval_seconds: job.intervalSeconds } : {}),
                ...(job.cron ? { cron: job.cron } : {}),
                timeout_seconds: job.timeoutSeconds,
                require_preflight_pass: job.requirePreflightPass,
              })),
            }
          : {}),
      };
    }),
  };
}

export function compileMachineToYamlV3(options: {
  readonly robotConfig: RobotConfig | null;
  readonly projectId: string;
  readonly projectName: string;
  readonly machine: MachineFleetRecord;
  readonly workspace: Workspace;
  readonly locations: readonly LocationNode[];
}): string {
  const v3Doc = buildMachineDocumentV3(options);
  return `# HIYELX Multi-Part Machine Configuration (schema v3)\n# Machine: ${options.machine.name} · Project: ${options.projectName}\n# Local-First Authoritative · Compiles to v2 RobotConfig offline\n${stringifyYaml(v3Doc)}`;
}

export function compileMachineToJsonV3(options: {
  readonly robotConfig: RobotConfig | null;
  readonly projectId: string;
  readonly projectName: string;
  readonly machine: MachineFleetRecord;
  readonly workspace: Workspace;
  readonly locations: readonly LocationNode[];
}): string {
  const v3Doc = buildMachineDocumentV3(options);
  return JSON.stringify(v3Doc, null, 2);
}

export function generateMachinePythonSdkCode(options: {
  readonly machine: MachineFleetRecord;
  readonly projectName: string;
  readonly robotConfig: RobotConfig | null;
  readonly workspaceSlug: string;
}): string {
  const components = options.robotConfig?.components ?? [];
  const activePart =
    options.machine.parts.find((p) => p.id === options.machine.activePartId) ??
    options.machine.parts[0]!;
  const services = getPartServices(activePart);
  const triggers = getPartTriggers(activePart);
  const jobs = getPartJobs(activePart);
  const compIds = components.slice(0, 4).map((c) => `"${c.id}"`).join(", ");

  return [
    `"""HIYELX Local-First Machine SDK Script — ${options.machine.name} (${options.projectName})`,
    `Workspace: ${options.workspaceSlug} | Part: ${activePart.id} (${activePart.role})`,
    `Runs identically across Simulation and Real Hardware HAL (no cloud required)."""`,
    "",
    "import asyncio",
    "from pathlib import Path",
    "",
    "from hiyelx.config.v2 import load_robot_config",
    "from hiyelx.core import ComponentRegistry",
    "from hiyelx.kinematics import HIYELXSolver",
    "from hiyelx.motion import HiyelxMotionService, MotionConstraints, RuntimeMotionExecutor",
    "from hiyelx.presets.sim import register_sim_presets",
    "from hiyelx.runtime import RuntimeManager",
    "",
    `CONFIG_PATH = Path("robot/robot.yaml")  # ${components.length} components · ${services.length} services · ${triggers.length} triggers · ${jobs.length} jobs`,
    "",
    "async def main() -> None:",
    "    config = load_robot_config(CONFIG_PATH)",
    "    registry = ComponentRegistry()",
    "    register_sim_presets(registry)",
    "",
    "    manager = RuntimeManager(config, registry)",
    "    await manager.start()",
    "    try:",
    `        print(f"Machine online: ${options.machine.slug} | startup_order={manager.startup_plan}")`,
    compIds ? `        # Active HAL components: [${compIds}]` : "        # Add hardware components in Configuration Blocks",
    "        solver = HIYELXSolver.from_project(CONFIG_PATH)",
    "        motion = HiyelxMotionService(solver)",
    "        start_q = solver.chain.default_joint_positions()",
    "        snapshot = motion.plan_move(",
    "            start_q,",
    "            start_q,",
    '            constraints=MotionConstraints(max_speed_scale=0.75, seed=42),',
    '            profile="toppra",',
    "        )",
    "        executor = RuntimeMotionExecutor(manager)",
    "        report = await executor.execute_snapshot(snapshot)",
    '        print(f"Executed {report.executed_frames}/{report.total_frames} frames | safe_stop={report.safe_stop_triggered}")',
    "    finally:",
    "        await manager.safe_stop()",
    "        await manager.shutdown()",
    "",
    'if __name__ == "__main__":',
    "    asyncio.run(main())",
  ].join("\n");
}

export function buildZeroTouchDefaultsJson(options: {
  readonly workspaceSlug: string;
  readonly locationPath: readonly string[];
  readonly rolloutTag: RolloutTag;
  readonly defaultFragmentRef: string | null;
  readonly controlPlaneOrigin?: string;
  readonly fallbackSetupSsid?: string;
  readonly requirePreflightPass?: boolean;
}): string {
  const payload = {
    schema_version: "1",
    workspace: options.workspaceSlug,
    location_path: options.locationPath.slice(0, MAX_LOCATION_DEPTH),
    rollout_tag: options.rolloutTag,
    default_fragment_ref: options.defaultFragmentRef,
    control_plane_origin: options.controlPlaneOrigin ?? DEFAULT_APP_ORIGIN,
    offline_local_first: true,
    fallback_setup_ssid: options.fallbackSetupSsid ?? "HIYELX-SETUP-AP",
    require_preflight_pass: options.requirePreflightPass ?? true,
  };
  return JSON.stringify(payload, null, 2);
}
