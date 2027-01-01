import { stringify as stringifyYaml } from "yaml";
import type { PhysicsEngine, RobotConfig } from "@hiyelx/config-engine";
import {
  DEFAULT_COMMUNITY_MACHINES,
  deriveUniqueUsername,
  evaluatePasswordRules,
  normalizeUsername,
  validateUsername,
  type CommunityMachinePackage,
} from "./community.ts";

export * from "./community.ts";
export * from "./controlPlane.ts";

export type StudioDeployMode = "local" | "cloud";
export type AuthMode = "local_developer" | "cloud_sso";
export type AuthProviderKind = "local" | "google" | "email";
export type RbacRole =
  | "workspace_owner"
  | "workspace_admin"
  | "member"
  | "robotics_engineer"
  | "fleet_operator"
  | "viewer"
  | "machine_token";
export type RbacAction =
  | "manage_workspace"
  | "manage_members"
  | "manage_locations"
  | "edit_config"
  | "run_simulation"
  | "publish_community"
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

export type CatalogVisibility = "community" | "workspace" | "local";
export type CurriculumTrack =
  | "professional"
  | "edu_l1"
  | "edu_l2"
  | "edu_l3"
  | "gimbal"
  | "custom";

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
  readonly pythonExample?: string;
  readonly parameters: readonly ComponentParameterDoc[];
  readonly examples: readonly ComponentDocExample[];
}

export interface ComponentCatalogProfile {
  readonly model: string;
  readonly name: string;
  readonly partNumber?: string;
  readonly category: "actuator" | "spatial" | "feedback" | "vision" | "service";
  readonly visibility: CatalogVisibility;
  readonly publisher: string;
  readonly verified: boolean;
  readonly publishedAt: string;
  readonly version: string;
  readonly license: string;
  readonly summary: string;
  readonly contents: readonly string[];
  readonly capabilities: readonly string[];
  readonly specs?: Readonly<Record<string, string>>;
  readonly internalStub?: boolean;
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
  readonly bindTo?: { readonly joint: string } | { readonly mount: string };
  readonly settings: Readonly<Record<string, unknown>>;
}

export interface RobotMechanicalSpecs {
  readonly platformClass: string;
  readonly reachMm?: number;
  readonly payloadKg: number;
  readonly repeatabilityMm?: number;
  readonly maxSpeedMps?: number;
  readonly massKg: number;
  readonly actuatorClass: string;
  readonly sensorSuite: readonly string[];
  readonly flangeOrDeck: string;
}

export interface RobotTemplateSpec {
  readonly id: string;
  readonly name: string;
  readonly category: "manipulator" | "mobile" | "vision" | "lab";
  readonly curriculumTrack?: CurriculumTrack;
  readonly visibility: CatalogVisibility;
  readonly publisher: string;
  readonly verified: boolean;
  readonly publishedAt: string;
  readonly version: string;
  readonly license: string;
  readonly designRef: string | null;
  readonly summary: string;
  readonly readme: string;
  /** Strictly HIYELX Robotics branded twin label rendered in Motion & 3D Simulation. */
  readonly simDisplayName: string;
  readonly dofCount: number;
  readonly recommendedEnvTemplateId: string;
  readonly mechanicalSpecs?: RobotMechanicalSpecs;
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
  readonly username: string;
  readonly fullName: string;
  readonly email: string;
  readonly avatarInitials: string;
  readonly roleTitle: string;
  readonly bio?: string;
  readonly authMode: AuthMode;
  readonly authProvider: AuthProviderKind;
  readonly emailVerified: boolean;
  readonly acceptedTermsAt?: string | null;
  readonly needsUsernameSetup?: boolean;
  readonly preferences: UserPreferences;
  readonly apiKeys: readonly PersonalApiKey[];
}

export interface RegisteredEmailAccount {
  readonly userId: string;
  readonly username: string;
  readonly fullName: string;
  readonly email: string;
  readonly roleTitle: string;
  readonly passwordDigest: string;
  readonly acceptedTermsAt?: string;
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
  readonly username?: string;
  readonly fullName: string;
  readonly email: string;
  readonly role: RbacRole;
  readonly locationScopeId: string | null;
  /** Optional multi-team scope for Team-level machine visibility. */
  readonly teamIds?: readonly string[];
  /** When true (or for workspace_owner/workspace_admin), member accesses all Teams in Workspace. */
  readonly allTeamsAccess?: boolean;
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

export type MachineComputeTarget = "local-runtime" | "edge-hardware";

export function normalizeComputeTarget(raw?: string | null): MachineComputeTarget {
  if (raw === "edge-hardware" || raw === "jetson-orin" || raw === "linux-edge") {
    return "edge-hardware";
  }
  return "local-runtime";
}

/**
 * First-class HIYELX Machine entity inside a Team (Location).
 * Hierarchy: Workspace -> Team -> Machine -> Projects (1..N).
 */
export interface MachineFleetRecord {
  readonly id: string;
  readonly name: string;
  readonly slug: string;
  readonly archetype: MachineArchetype;
  /** Target compute host class selected during machine provisioning. */
  readonly computeTarget?: MachineComputeTarget;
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
  /** Optional attribution when forked/imported from a Community Machine (`@username/slug`). */
  readonly forkedFromRef?: string | null;
  /** Optional published Community Machine reference (`@username/slug`) if made public. */
  readonly publishedCommunityRef?: string | null;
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
  /** Keyed by Machine ID (`machine.id`). Clean 3-tier hierarchy: Workspace -> Team -> Machine. */
  readonly machines: Readonly<Record<string, MachineFleetRecord>>;
  readonly fragments: readonly FragmentDefinition[];
  readonly rolloutAudit: readonly RolloutAuditEntry[];
  /** User-starred Robot & Working Environment Template IDs (persisted locally). */
  readonly favoriteTemplateIds?: readonly string[];
  /** Published public Community Machine packages (`@username/machine-slug`). */
  readonly communityMachines?: readonly CommunityMachinePackage[];
  /** Community machine IDs starred by the active user. */
  readonly starredCommunityIds?: readonly string[];
}

const LEGACY_STORAGE_KEY_V2 = "hiyelx.studio.workspace.v2";
const STORAGE_KEY = "hiyelx.studio.workspace.v5";

function detectHostedBrowserOrigin(): string | null {
  if (typeof window === "undefined") return null;
  const origin = window.location?.origin;
  if (!origin || origin === "null") return null;
  try {
    const parsed = new URL(origin);
    const isLoopback =
      parsed.hostname === "localhost" ||
      parsed.hostname === "127.0.0.1" ||
      parsed.hostname === "::1" ||
      parsed.hostname === "[::1]";
    if ((parsed.protocol === "https:" || parsed.protocol === "http:") && !isLoopback) {
      return parsed.origin;
    }
  } catch {
    return null;
  }
  return null;
}

export function resolveStudioRuntimeEnv(options?: {
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly browserOrigin?: string | null;
}): StudioRuntimeEnv {
  const envRecord =
    options?.env ??
    (import.meta as unknown as { readonly env?: Record<string, string | undefined> }).env;
  const rawMode = envRecord?.["VITE_HIYELX_MODE"]?.toLowerCase();
  const mode: StudioDeployMode = rawMode === "cloud" ? "cloud" : "local";
  const configuredAuth = envRecord?.["VITE_AUTH_ORIGIN"]?.trim().replace(/\/+$/, "");
  const configuredApp = envRecord?.["VITE_APP_ORIGIN"]?.trim().replace(/\/+$/, "");
  const hostedOrigin =
    options && "browserOrigin" in options
      ? options.browserOrigin?.trim().replace(/\/+$/, "") || null
      : detectHostedBrowserOrigin();

  const authOrigin =
    configuredAuth || (mode === "cloud" && hostedOrigin ? hostedOrigin : DEFAULT_AUTH_ORIGIN);
  const appOrigin =
    configuredApp || (mode === "cloud" && hostedOrigin ? hostedOrigin : DEFAULT_APP_ORIGIN);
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
  readonly username?: string;
  readonly roleTitle?: string;
}): AuthSession {
  const now = new Date().toISOString();
  const cleanName = options?.fullName?.trim() || "Local Engineer";
  const cleanEmail = options?.email?.trim() || "engineer@local.hiyelx";
  const cleanUsername =
    normalizeUsername(options?.username || cleanEmail.split("@")[0] || "local-dev") || "local-dev";
  const cleanRole = options?.roleTitle?.trim() || "Local Workspace Owner";
  return {
    authenticated: true,
    issuedAt: now,
    sessionOrigin: "http://127.0.0.1",
    profile: {
      userId: "usr-local-owner",
      username: cleanUsername,
      fullName: cleanName,
      email: cleanEmail,
      avatarInitials: computeInitials(cleanName),
      roleTitle: cleanRole,
      authMode: "local_developer",
      authProvider: "local",
      emailVerified: true,
      acceptedTermsAt: now,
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
  readonly userId?: string;
  readonly fullName?: string;
  readonly email?: string;
  readonly username?: string;
  readonly needsUsernameSetup?: boolean;
  readonly authOrigin?: string;
}): AuthSession {
  const now = new Date().toISOString();
  const cleanName = options?.fullName?.trim() || "HIYELX User";
  const cleanEmail = (options?.email?.trim() || "user@hiyelx.com").toLowerCase();
  const derivedUsername =
    options?.username && options.username.trim()
      ? normalizeUsername(options.username)
      : deriveUniqueUsername(cleanEmail.split("@")[0] || cleanName, ["hiyelx"]);
  const resolvedUserId =
    options?.userId?.trim() || `usr-google-${slugifyName(cleanEmail || "owner")}`;
  return {
    authenticated: true,
    issuedAt: now,
    sessionOrigin: options?.authOrigin ?? DEFAULT_AUTH_ORIGIN,
    profile: {
      userId: resolvedUserId,
      username: derivedUsername,
      fullName: cleanName,
      email: cleanEmail,
      avatarInitials: computeInitials(cleanName),
      roleTitle: "Workspace Owner · Google SSO",
      authMode: "cloud_sso",
      authProvider: "google",
      emailVerified: true,
      acceptedTermsAt: now,
      ...(options?.needsUsernameSetup ? { needsUsernameSetup: true } : {}),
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

export function resolveAccountStorageScope(profile: UserProfile | null | undefined): string {
  if (!profile) return "anonymous";
  if (profile.authProvider === "local" || profile.userId === "usr-local-owner") {
    return "local";
  }
  const cleanId = profile.userId.trim().toLowerCase().replace(/[^a-z0-9_-]/g, "_");
  if (cleanId) return `acct_${cleanId}`;
  const cleanEmail = profile.email.trim().toLowerCase().replace(/[^a-z0-9_-]/g, "_");
  return `acct_${cleanEmail || "user"}`;
}

/**
 * Provisions a completely clean, isolated personal Workspace (0 machines, 1 Core Robotics Team)
 * strictly owned by `session.profile`. Used for every newly registered account and every fresh
 * Local-First session so zero machines or projects ever leak across accounts.
 */
export function createFreshPersonalWorkspaceState(
  session: AuthSession,
  runtimeEnv: StudioRuntimeEnv = resolveStudioRuntimeEnv(),
): {
  readonly workspaces: readonly Workspace[];
  readonly activeWorkspaceId: string;
  readonly locations: readonly LocationNode[];
  readonly machines: Readonly<Record<string, MachineFleetRecord>>;
  readonly fragments: readonly FragmentDefinition[];
  readonly rolloutAudit: readonly RolloutAuditEntry[];
  readonly favoriteTemplateIds: readonly string[];
  readonly starredCommunityIds: readonly string[];
} {
  const now = new Date().toISOString();
  const owner = session.profile ?? createLocalDeveloperSession().profile!;
  const isLocal = owner.authProvider === "local" || owner.userId === "usr-local-owner";
  const handleSlug = slugifyName(owner.username || owner.fullName || "workspace");
  const idSuffix = owner.userId
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")
    .slice(-6) || "0001";
  const workspaceId = isLocal ? "ws-hiyelx-local" : `ws-${handleSlug}-${idSuffix}`;
  const workspaceSlug = isLocal ? "hiyelx-local" : slugifyName(`${handleSlug}-lab`);
  const workspaceName = isLocal
    ? "HIYELX Local Workspace"
    : `${owner.fullName.trim() || owner.username} Workspace`;

  const workspace: Workspace = {
    id: workspaceId,
    name: workspaceName,
    slug: workspaceSlug,
    description: isLocal
      ? "Local-first robotics workspace · Workspace → Teams → Machines."
      : `Personal HIYELX Robotics Workspace owned by @${owner.username}.`,
    planTier: "local",
    dataRegion: !isLocal && runtimeEnv.mode === "cloud" ? "eu-central" : "local-only",
    seatLimit: PRESEED_WORKSPACE_SEAT_LIMIT,
    invitePolicy: "post_seed_locked",
    defaultPhysicsEngine: "kinematic",
    defaultMotionProfile: "toppra",
    billing: {
      planName: "Pre-Seed Local Developer",
      billingEmail: owner.email,
      companyName: workspaceName,
      taxId: "",
      country: "TR",
      monthlyUsd: 0,
      paymentStatus: "preseed_free",
      cardLast4: null,
    },
    createdAt: now,
    members: [
      {
        userId: owner.userId,
        username: owner.username,
        fullName: owner.fullName,
        email: owner.email,
        role: "workspace_owner",
        locationScopeId: null,
        allTeamsAccess: true,
      },
    ],
  };

  const locations: readonly LocationNode[] = [
    {
      id: `${workspaceId}-loc-core`,
      workspaceId,
      parentId: null,
      name: "Core Robotics Team",
      slug: "core-robotics",
      description: "Primary robotics engineering team",
      environment: "lab",
      depth: 1,
      maintenanceWindow: createDefaultMaintenanceWindow("lab"),
    },
  ];
  const fragments = buildCanonicalFragmentsForWorkspace(workspaceId, workspaceSlug, owner.fullName);

  return {
    workspaces: [workspace],
    activeWorkspaceId: workspaceId,
    locations,
    machines: {},
    fragments,
    rolloutAudit: [],
    favoriteTemplateIds: [],
    starredCommunityIds: [],
  };
}

export function registerEmailAccount(options: {
  readonly fullName?: string;
  readonly username?: string;
  readonly email: string;
  readonly password: string;
  readonly roleTitle?: string;
  readonly acceptedTerms?: boolean;
  readonly existingAccounts: readonly RegisteredEmailAccount[];
  readonly takenUsernames?: readonly string[];
  readonly authOrigin?: string;
}):
  | {
      readonly ok: true;
      readonly account: RegisteredEmailAccount;
      readonly session: AuthSession;
    }
  | { readonly ok: false; readonly error: string } {
  const cleanEmail = options.email.trim().toLowerCase();
  if (!cleanEmail.includes("@")) return { ok: false, error: "Please enter a valid email address." };
  const passwordEval = evaluatePasswordRules(options.password);
  if (!passwordEval.ok) {
    return {
      ok: false,
      error: passwordEval.firstError ?? "Password does not meet security requirements.",
    };
  }
  if (options.acceptedTerms === false) {
    return {
      ok: false,
      error: "You must agree to HIYELX's Terms of Use, Privacy Policy, and End User Agreement.",
    };
  }
  if (options.existingAccounts.some((acc) => acc.email.toLowerCase() === cleanEmail)) {
    return { ok: false, error: "An account with this email already exists. Please sign in." };
  }

  const allTaken = [
    ...options.existingAccounts.map((a) => a.username),
    ...(options.takenUsernames ?? []),
    "hiyelx",
  ];
  let resolvedUsername: string;
  if (options.username !== undefined) {
    const check = validateUsername(options.username, allTaken);
    if (!check.ok) return { ok: false, error: check.error };
    resolvedUsername = check.username;
  } else {
    resolvedUsername = deriveUniqueUsername(
      options.fullName?.trim() || cleanEmail.split("@")[0] || "developer",
      allTaken,
    );
  }

  const cleanName =
    options.fullName?.trim() ||
    resolvedUsername
      .replace(/[-_]+/g, " ")
      .replace(/\b\w/g, (c) => c.toUpperCase());

  const now = new Date().toISOString();
  const userId = `usr-email-${slugifyName(resolvedUsername)}-${Date.now().toString(36).slice(-3)}`;
  const roleTitle = options.roleTitle?.trim() || "Robotics Engineer";
  const account: RegisteredEmailAccount = {
    userId,
    username: resolvedUsername,
    fullName: cleanName,
    email: cleanEmail,
    roleTitle,
    passwordDigest: digestLocalSecret(`${cleanEmail}:${options.password}`),
    acceptedTermsAt: now,
    createdAt: now,
  };
  const session: AuthSession = {
    authenticated: true,
    issuedAt: now,
    sessionOrigin: options.authOrigin ?? DEFAULT_AUTH_ORIGIN,
    profile: {
      userId,
      username: resolvedUsername,
      fullName: cleanName,
      email: cleanEmail,
      avatarInitials: computeInitials(cleanName),
      roleTitle,
      authMode: "cloud_sso",
      authProvider: "email",
      emailVerified: true,
      acceptedTermsAt: now,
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

export function createRemoteEmailAuthSession(options: {
  readonly userId?: string;
  readonly email: string;
  readonly username?: string;
  readonly fullName?: string;
  readonly authOrigin?: string;
}): AuthSession {
  const now = new Date().toISOString();
  const cleanEmail = options.email.trim().toLowerCase();
  const resolvedUsername =
    options.username?.trim().toLowerCase() ||
    deriveUniqueUsername(options.fullName?.trim() || cleanEmail.split("@")[0] || "developer");
  const cleanName =
    options.fullName?.trim() ||
    resolvedUsername
      .replace(/[-_]+/g, " ")
      .replace(/\b\w/g, (c) => c.toUpperCase());
  const userId =
    options.userId?.trim() ||
    `usr-email-${slugifyName(resolvedUsername)}-${Date.now().toString(36).slice(-3)}`;

  return {
    authenticated: true,
    issuedAt: now,
    sessionOrigin: options.authOrigin ?? DEFAULT_AUTH_ORIGIN,
    profile: {
      userId,
      username: resolvedUsername,
      fullName: cleanName,
      email: cleanEmail,
      avatarInitials: computeInitials(cleanName),
      roleTitle: "Robotics Engineer",
      authMode: "cloud_sso",
      authProvider: "email",
      emailVerified: true,
      acceptedTermsAt: now,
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
      return { ok: false, error: "Invalid email or password for this account." };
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
          username: match.username || deriveUniqueUsername(match.fullName, ["hiyelx"]),
          fullName: match.fullName,
          email: match.email,
          avatarInitials: computeInitials(match.fullName),
          roleTitle: match.roleTitle,
          authMode: "cloud_sso",
          authProvider: "email",
          emailVerified: true,
          acceptedTermsAt: match.acceptedTermsAt ?? match.createdAt,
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
  const derivedUsername = deriveUniqueUsername(cleanEmail.split("@")[0] ?? "engineer", ["hiyelx"]);
  const now = new Date().toISOString();
  return {
    ok: true,
    session: {
      authenticated: true,
      issuedAt: now,
      sessionOrigin: options.authOrigin ?? DEFAULT_AUTH_ORIGIN,
      profile: {
        userId: `usr-email-${slugifyName(cleanEmail.split("@")[0] ?? "user")}`,
        username: derivedUsername,
        fullName: derivedName,
        email: cleanEmail,
        avatarInitials: computeInitials(derivedName),
        roleTitle: "Robotics Systems Engineer",
        authMode: "cloud_sso",
        authProvider: "email",
        emailVerified: true,
        acceptedTermsAt: now,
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
  readonly username?: string;
  readonly roleTitle?: string;
  readonly authOrigin?: string;
}): AuthSession {
  const now = new Date().toISOString();
  const cleanName = options.fullName.trim() || "HIYELX Engineer";
  const cleanEmail = options.email.trim() || "engineer@hiyelx.com";
  const cleanUsername =
    options.username && options.username.trim()
      ? normalizeUsername(options.username)
      : deriveUniqueUsername(cleanEmail.split("@")[0] || cleanName, ["hiyelx"]);
  return {
    authenticated: true,
    issuedAt: now,
    sessionOrigin: options.authOrigin ?? DEFAULT_AUTH_ORIGIN,
    profile: {
      userId: `usr-${slugifyName(cleanEmail.split("@")[0] ?? "engineer")}`,
      username: cleanUsername,
      fullName: cleanName,
      email: cleanEmail,
      avatarInitials: computeInitials(cleanName),
      roleTitle: options.roleTitle?.trim() || "Robotics Engineer",
      authMode: "cloud_sso",
      authProvider: "email",
      emailVerified: true,
      acceptedTermsAt: now,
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
    "manage_members",
    "manage_locations",
    "edit_config",
    "run_simulation",
    "publish_community",
    "promote_staging",
    "promote_stable",
    "observe_replay",
    "trigger_safe_stop",
  ]),
  workspace_admin: new Set<RbacAction>([
    "manage_workspace",
    "manage_members",
    "manage_locations",
    "edit_config",
    "run_simulation",
    "publish_community",
    "promote_staging",
    "promote_stable",
    "observe_replay",
    "trigger_safe_stop",
  ]),
  member: new Set<RbacAction>([
    "edit_config",
    "run_simulation",
    "publish_community",
    "promote_staging",
    "observe_replay",
    "trigger_safe_stop",
  ]),
  robotics_engineer: new Set<RbacAction>([
    "edit_config",
    "run_simulation",
    "publish_community",
    "promote_staging",
    "observe_replay",
    "trigger_safe_stop",
  ]),
  fleet_operator: new Set<RbacAction>(["run_simulation", "observe_replay", "trigger_safe_stop"]),
  viewer: new Set<RbacAction>(["observe_replay"]),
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
      id: `${workspaceId}-frag-discobolus-a6`,
      workspaceId,
      name: "Discobolus A6 Arm Core",
      ref: `${workspaceSlug}/discobolus-a6-arm`,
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
  readonly id?: string;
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
  const id = options.id?.trim() || `ws-${cleanSlug}-${Date.now().toString(36).slice(-3)}`;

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
        ...(options.owner.username ? { username: options.owner.username } : {}),
        fullName: options.owner.fullName,
        email: options.owner.email,
        role: "workspace_owner",
        locationScopeId: null,
        allTeamsAccess: true,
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
    description: "Robotics engineering workspace · Workspace → Teams → Machines.",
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

  const locations: readonly LocationNode[] = [
    {
      id: `${workspaceId}-loc-core`,
      workspaceId,
      parentId: null,
      name: "Core Robotics Team",
      slug: "core-robotics",
      description: "Primary robotics engineering team",
      environment: "lab",
      depth: 1,
      maintenanceWindow: createDefaultMaintenanceWindow("lab"),
    },
  ];
  const fragments = buildCanonicalFragmentsForWorkspace(
    workspaceId,
    defaultWorkspace.slug,
    ownerProfile.fullName,
  );

  return {
    session,
    onboardingRequired: runtimeEnv.mode === "cloud",
    registeredAccounts: [],
    workspaces: [defaultWorkspace],
    activeWorkspaceId: workspaceId,
    locations,
    machines: {},
    fragments,
    rolloutAudit: [],
    favoriteTemplateIds: [
      "tpl-hiyelx-discobolus-a6",
      "tpl-hiyelx-kouros-s5",
      "tpl-hiyelx-laocoon-b8",
    ],
    communityMachines: DEFAULT_COMMUNITY_MACHINES,
    starredCommunityIds: [],
  };
}

/**
 * Seeded multi-machine workspace fixture used for automated testing & demos.
 * Production fresh launches start empty (0 machines) via `createDefaultWorkspacePlatformState`.
 */
export function createDemoWorkspacePlatformState(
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
    "machine-discobolus-a6": {
      id: "machine-discobolus-a6",
      name: "HIYELX Discobolus A6 · Cell #01",
      slug: "discobolus-a6-01",
      archetype: "manipulator",
      projectId: "hiyelx-discobolus-a6",
      projectIds: ["hiyelx-discobolus-a6"],
      workspaceId,
      locationId: `${workspaceId}-loc-prod`,
      rolloutTag: "stable",
      agentVersion: "hiyelx-agent 1.0.0",
      offlineCachePolicy: "unlimited-local-first",
      activePartId: "main-controller",
      folders: [
        { id: "folder-actuators", name: "6-DOF Arm Actuators" },
        { id: "folder-sensors", name: "Vision & Inertial Sensors" },
      ],
      componentFolders: {
        joint_1: "folder-actuators",
        joint_2: "folder-actuators",
        joint_3: "folder-actuators",
        joint_4: "folder-actuators",
        joint_5: "folder-actuators",
        joint_6: "folder-actuators",
        tool_gripper: "folder-actuators",
        wrist_camera: "folder-sensors",
        wrist_imu: "folder-sensors",
      },
      createdAt: now,
      parts: [
        {
          id: "main-controller",
          name: "Local Workstation Host",
          role: "main",
          parentPartId: null,
          host: "127.0.0.1",
          remoteMachineRef: null,
          accessMode: "read_write",
          prefix: "",
          status: "simulated",
          tickRateHz: 50,
          heartbeatTimeoutMs: 500,
          fragmentAttachments: [
            {
              id: "att-arm-core",
              fragmentId: `${workspaceId}-frag-discobolus-a6`,
              ref: "hiyelx-robotics/discobolus-a6-arm",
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
              providesModels: ["sim.arm", "sim.servo", "sim.bldc", "sim.gripper", "sim.imu", "sim.encoder", "sim.range_sensor"],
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
    "machine-kouros-s5": {
      id: "machine-kouros-s5",
      name: "HIYELX Kouros S5 · Bench #01",
      slug: "kouros-s5-01",
      archetype: "manipulator",
      projectId: "hiyelx-kouros-s5",
      projectIds: ["hiyelx-kouros-s5"],
      workspaceId,
      locationId: `${workspaceId}-loc-staging`,
      rolloutTag: "staging",
      agentVersion: "hiyelx-agent 1.0.0",
      offlineCachePolicy: "unlimited-local-first",
      activePartId: "main-controller",
      folders: [
        { id: "folder-5dof-actuators", name: "5-DOF Arm Servos" },
        { id: "folder-5dof-tooling", name: "Gripper & Wrist Camera" },
      ],
      componentFolders: {
        shoulder_pan: "folder-5dof-actuators",
        shoulder_lift: "folder-5dof-actuators",
        elbow_flex: "folder-5dof-actuators",
        wrist_flex: "folder-5dof-actuators",
        wrist_roll: "folder-5dof-actuators",
        gripper_jaw: "folder-5dof-tooling",
        wrist_camera: "folder-5dof-tooling",
      },
      createdAt: now,
      parts: [
        {
          id: "main-controller",
          name: "Main Controller (Jetson Orin)",
          role: "main",
          parentPartId: null,
          host: "orin-kouros-01.local",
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
              id: "trig-kouros-shoulder-torque",
              name: "Shoulder Lift Torque > 90% Safe-Stop",
              enabled: true,
              event: "sensor_threshold",
              sourceComponent: "shoulder_lift",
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
              id: "job-kouros-bench-calib",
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
    "machine-laocoon-b8": {
      id: "machine-laocoon-b8",
      name: "HIYELX Laocoon B8 · Dual-Arm #01",
      slug: "laocoon-b8-01",
      archetype: "manipulator",
      projectId: "hiyelx-laocoon-b8",
      projectIds: ["hiyelx-laocoon-b8"],
      workspaceId,
      locationId: `${workspaceId}-loc-lab`,
      rolloutTag: "dev",
      agentVersion: "hiyelx-agent 1.0.0",
      offlineCachePolicy: "unlimited-local-first",
      activePartId: "main-controller",
      folders: [
        { id: "folder-left-arm", name: "Left Arm (4-DOF + Gripper)" },
        { id: "folder-right-arm", name: "Right Arm (4-DOF + Gripper)" },
        { id: "folder-head-vision", name: "Head Perception" },
      ],
      componentFolders: {
        left_shoulder_yaw: "folder-left-arm",
        left_shoulder_pitch: "folder-left-arm",
        left_elbow_pitch: "folder-left-arm",
        left_wrist_pitch: "folder-left-arm",
        left_gripper: "folder-left-arm",
        right_shoulder_yaw: "folder-right-arm",
        right_shoulder_pitch: "folder-right-arm",
        right_elbow_pitch: "folder-right-arm",
        right_wrist_pitch: "folder-right-arm",
        right_gripper: "folder-right-arm",
        head_camera: "folder-head-vision",
      },
      createdAt: now,
      parts: [
        {
          id: "main-controller",
          name: "Bimanual Sync Controller",
          role: "main",
          parentPartId: null,
          host: "laocoon-01.local",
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
              name: "HIYELX Bimanual Sync Motion Service",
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
              id: "trig-laocoon-left-torque",
              name: "Left Shoulder Pitch Torque Safe-Stop",
              enabled: true,
              event: "sensor_threshold",
              sourceComponent: "left_shoulder_pitch",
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
              id: "job-laocoon-dual-calib",
              name: "Bimanual Sync Zero-Offset & Clearance Check",
              enabled: true,
              scheduleType: "on_startup",
              intervalSeconds: null,
              cron: null,
              taskKind: "calibration",
              target: "applications/laocoon_sync_calib.yaml",
              timeoutSeconds: 90,
              requirePreflightPass: true,
            },
          ],
        },
      ],
    },
    "machine-lagari-r2": {
      id: "machine-lagari-r2",
      name: "HIYELX Lagari R2 · AMR #01",
      slug: "lagari-r2-01",
      archetype: "mobile",
      projectId: "hiyelx-lagari-r2",
      projectIds: ["hiyelx-lagari-r2"],
      workspaceId,
      locationId: `${workspaceId}-loc-lab`,
      rolloutTag: "dev",
      agentVersion: "hiyelx-agent 1.0.0",
      offlineCachePolicy: "unlimited-local-first",
      activePartId: "main-controller",
      folders: [
        { id: "folder-rover-drive", name: "Drivetrain & Odometry" },
        { id: "folder-rover-perception", name: "LiDAR & Vision" },
      ],
      componentFolders: {
        left_encoder: "folder-rover-drive",
        right_encoder: "folder-rover-drive",
        left_wheel_joint: "folder-rover-drive",
        right_wheel_joint: "folder-rover-drive",
        base_imu: "folder-rover-perception",
        front_range: "folder-rover-perception",
        front_camera: "folder-rover-perception",
      },
      createdAt: now,
      parts: [
        {
          id: "main-controller",
          name: "Lagari Compute Core",
          role: "main",
          parentPartId: null,
          host: "lagari-r2-01.local",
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
              variables: { max_range_m: 6.0 },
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
              settings: { footprint_radius_m: 0.30, max_linear_mps: 1.5 },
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
    "machine-hera-m6": {
      id: "machine-hera-m6",
      name: "HIYELX Hera M6 · Mobile Arm #01",
      slug: "hera-m6-01",
      archetype: "manipulator",
      projectId: "hiyelx-hera-m6",
      projectIds: ["hiyelx-hera-m6"],
      workspaceId,
      locationId: `${workspaceId}-loc-lab`,
      rolloutTag: "stable",
      agentVersion: "hiyelx-agent 1.0.0",
      offlineCachePolicy: "unlimited-local-first",
      activePartId: "main-controller",
      folders: [
        { id: "folder-hera-base", name: "Mobile Base Traction" },
        { id: "folder-hera-arm", name: "6-DOF Manipulator" },
        { id: "folder-hera-sensors", name: "LiDAR & Wrist Vision" },
      ],
      componentFolders: {
        left_wheel_joint: "folder-hera-base",
        right_wheel_joint: "folder-hera-base",
        arm_joint_1: "folder-hera-arm",
        arm_joint_2: "folder-hera-arm",
        arm_joint_3: "folder-hera-arm",
        arm_joint_4: "folder-hera-arm",
        arm_joint_5: "folder-hera-arm",
        arm_joint_6: "folder-hera-arm",
        tool_gripper: "folder-hera-arm",
        lidar_sensor: "folder-hera-sensors",
        wrist_camera: "folder-hera-sensors",
        base_imu: "folder-hera-sensors",
      },
      createdAt: now,
      parts: [
        {
          id: "main-controller",
          name: "Hera Mobile Manipulator Core",
          role: "main",
          parentPartId: null,
          host: "hera-m6-01.local",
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
              dependsOn: ["wrist_camera"],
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
              id: "trig-hera-shoulder-guard",
              name: "Arm Shoulder Torque Guard",
              enabled: true,
              event: "sensor_threshold",
              sourceComponent: "arm_joint_2",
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
              id: "job-hera-base-arm-calib",
              name: "Mobile Base & Arm Frame Calibration",
              enabled: true,
              scheduleType: "manual",
              intervalSeconds: null,
              cron: null,
              taskKind: "calibration",
              target: "applications/hera_frame_calib.yaml",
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
        affectedMachineIds: ["machine-discobolus-a6"],
        status: "promoted",
        reason: "Pre-Flight + 3D TOPP-RA simulation verification passed",
      },
    ],
    favoriteTemplateIds: [
      "tpl-hiyelx-discobolus-a6",
      "tpl-hiyelx-kouros-s5",
      "tpl-hiyelx-laocoon-b8",
      "env-tpl-industrial-sort",
    ],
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
        ...(options.owner.username ? { username: options.owner.username } : {}),
        fullName: options.owner.fullName,
        email: options.owner.email,
        role: "workspace_owner",
        locationScopeId: null,
        allTeamsAccess: true,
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
  readonly id?: string;
  readonly machineName: string;
  readonly workspaceId: string;
  readonly locationId: string;
  readonly archetype: MachineArchetype;
  readonly primaryProjectId: string;
  readonly computeTarget?: MachineComputeTarget;
  readonly host?: string;
  readonly rolloutTag?: RolloutTag;
  readonly existingMachines: Readonly<Record<string, MachineFleetRecord>>;
}): MachineFleetRecord {
  const baseSlug = slugifyName(options.machineName);
  let id = options.id?.trim() || `machine-${baseSlug}`;
  let suffix = 2;
  while (options.existingMachines[id]) {
    id = options.id?.trim() ? `${options.id.trim()}-${suffix}` : `machine-${baseSlug}-${suffix}`;
    suffix += 1;
  }
  const computeTarget = normalizeComputeTarget(options.computeTarget);
  return {
    id,
    name: options.machineName.trim() || "HIYELX Machine",
    slug: baseSlug,
    archetype: options.archetype,
    computeTarget,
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
        name:
          computeTarget === "local-runtime"
            ? "Local Workstation Host"
            : "Edge Linux / Jetson Host",
        role: "main",
        parentPartId: null,
        host:
          options.host?.trim() ||
          (computeTarget === "local-runtime" ? "127.0.0.1" : `${baseSlug}.local`),
        remoteMachineRef: null,
        accessMode: "read_write",
        prefix: "",
        status: computeTarget === "local-runtime" ? "simulated" : "offline",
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
    const hydratedSession = parsed.session ?? fallback.session;
    const normalizedSession: AuthSession =
      hydratedSession.profile && !hydratedSession.profile.username
        ? {
            ...hydratedSession,
            profile: {
              ...hydratedSession.profile,
              username: deriveUniqueUsername(
                hydratedSession.profile.email.split("@")[0] || hydratedSession.profile.fullName,
                ["hiyelx"],
              ),
            },
          }
        : hydratedSession;
    const normalizedAccounts = (parsed.registeredAccounts ?? []).map((acc) =>
      acc.username
        ? acc
        : {
            ...acc,
            username: deriveUniqueUsername(acc.email.split("@")[0] || acc.fullName, ["hiyelx"]),
          },
    );
    const storedCommunity = parsed.communityMachines ?? [];
    const mergedCommunity: CommunityMachinePackage[] = [...storedCommunity];
    for (const builtin of DEFAULT_COMMUNITY_MACHINES) {
      if (!mergedCommunity.some((pkg) => pkg.id === builtin.id || pkg.ref === builtin.ref)) {
        mergedCommunity.push(builtin);
      }
    }
    return {
      session: normalizedSession,
      onboardingRequired: parsed.onboardingRequired ?? false,
      registeredAccounts: normalizedAccounts,
      workspaces: parsed.workspaces,
      activeWorkspaceId: parsed.activeWorkspaceId,
      locations: parsed.locations ?? fallback.locations,
      machines: parsed.machines ?? fallback.machines,
      fragments: parsed.fragments ?? fallback.fragments,
      rolloutAudit: parsed.rolloutAudit ?? fallback.rolloutAudit,
      favoriteTemplateIds: parsed.favoriteTemplateIds ?? fallback.favoriteTemplateIds ?? [],
      communityMachines: mergedCommunity,
      starredCommunityIds: parsed.starredCommunityIds ?? [],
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

export {
  HIYELX_COMPONENT_PROFILES,
  HIYELX_ROBOT_TEMPLATES,
  findComponentProfile,
  findRobotTemplate,
} from "./catalog.ts";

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
    providesModels: ["sim.arm", "sim.servo", "sim.bldc", "sim.gripper", "sim.imu", "sim.encoder", "sim.range_sensor"],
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
              ...(comp.frame ? { frame: comp.frame } : {}),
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
  const armComp = components.find((c) => c.model === "sim.arm" || c.model.includes("arm"));
  const servoComps = components.filter(
    (c) =>
      c.model === "sim.servo" ||
      c.model.startsWith("motor.") ||
      c.model.includes("servo"),
  );
  const hasArm = Boolean(armComp || servoComps.length >= 2);
  const gripperComp = components.find(
    (c) => c.model === "sim.gripper" || c.model.includes("gripper"),
  );
  const baseComp = components.find(
    (c) =>
      c.model === "sim.mobile_base" ||
      c.model === "sim.wheel_motor" ||
      c.id.includes("base") ||
      c.id.includes("wheel"),
  );
  const targetFrame = gripperComp?.frame?.parent
    ? gripperComp.id
    : (armComp?.id ?? "tool0");
  const isPureAmr = Boolean(baseComp && !hasArm);
  const isMobileManipulator = Boolean(baseComp && hasArm);

  const classBase =
    options.machine.name
      .replace(/[^a-zA-Z0-9]+/g, " ")
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .map((p) => p.charAt(0).toUpperCase() + p.slice(1).toLowerCase())
      .join("") || "Machine";
  const className = `${/^[0-9]/.test(classBase) ? `Robot${classBase}` : classBase}Program`;

  const imports = [
    "HiyelxProgram",
    "MotionSpeed",
    ...(isPureAmr || isMobileManipulator ? ["Pose2D"] : []),
    ...(hasArm ? ["Pose3D"] : []),
    "RobotCell",
  ];

  const classAttrs = [
    `    name = "${options.machine.slug}-sdk"`,
    "    default_speed = MotionSpeed.NOMINAL",
    ...(armComp ? [`    arm_id = "${armComp.id}"`] : hasArm ? ['    arm_id = "arm-1"'] : []),
    ...(gripperComp ? [`    gripper_id = "${gripperComp.id}"`] : []),
    ...(baseComp ? [`    base_id = "${baseComp.id}"`] : []),
    ...(hasArm ? [`    target_frame = "${targetFrame}"`] : []),
  ];

  const runLines: string[] = [
    '        async with cell.step("inspect-machine"):',
    "            state = await cell.state()",
    '            print(f"Machine online: {state.machine_name} (rev={state.revision})")',
    '            print("Resources:", [r.id for r in state.resources])',
    ...(compIds
      ? [`            # Active HAL components: [${compIds}]`]
      : ["            # Add hardware components & frames in Configure -> Builder"]),
  ];

  if (isPureAmr) {
    runLines.push(
      "",
      '        async with cell.step("patrol-check"):',
      "            await cell.drive_to(Pose2D(x=0.75, y=0.25, heading_deg=0.0), speed=MotionSpeed.NOMINAL)",
      "            await cell.dwell(0.25)",
    );
  } else if (hasArm) {
    if (isMobileManipulator) {
      runLines.push(
        "",
        '        async with cell.step("approach-station"):',
        "            await cell.drive_to(Pose2D(x=0.45, y=0.0, heading_deg=0.0), speed=MotionSpeed.NOMINAL)",
      );
    }
    runLines.push(
      "",
      '        async with cell.step("check-motion"):',
      '            await cell.go_to_pose("Zero", speed=MotionSpeed.PRECISION)',
      "            await cell.move_to(Pose3D(x=0.32, y=0.0, z=0.34), speed=MotionSpeed.NOMINAL)",
      ...(gripperComp
        ? [
            "            await cell.close_gripper()",
            "            await cell.open_gripper()",
          ]
        : []),
    );
  } else {
    runLines.push(
      "",
      '        async with cell.step("saved-poses"):',
      "            for pose in await cell.poses.list():",
      '                print(f"  {pose.name} -> {pose.joints_deg}")',
    );
  }

  const teardownLines = isPureAmr
    ? ["        await cell.base.stop()"]
    : ['        await cell.go_to_pose("Zero", speed=MotionSpeed.NOMINAL)'];

  return [
    `"""HIYELX Standard Python SDK Program — ${options.machine.name} (${options.projectName})`,
    `Workspace: ${options.workspaceSlug} | Part: ${activePart.id} (${activePart.role})`,
    `Powered locally by RuntimeManager + HiyelxMotionService (reads api-key.json automatically)."""`,
    "",
    `# Run in VS Code, Cursor, or terminal (${components.length} components · ${services.length} services · ${triggers.length} triggers · ${jobs.length} jobs)`,
    "# Live Studio 3D Scene: uv run python sdk/machine_sdk.py",
    "# Offline robot.yaml:   uv run python sdk/machine_sdk.py --offline robot/robot.yaml",
    `from hiyelx import ${imports.join(", ")}`,
    "",
    "",
    `class ${className}(HiyelxProgram):`,
    ...classAttrs,
    "",
    "    async def run(self, cell: RobotCell) -> None:",
    ...runLines,
    "",
    "    async def teardown(self, cell: RobotCell) -> None:",
    ...teardownLines,
    "",
    "",
    'if __name__ == "__main__":',
    `    ${className}.execute()`,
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
