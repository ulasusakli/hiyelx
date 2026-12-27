/**
 * HIYELX Username Registry, Workspace -> Team -> User RBAC,
 * Developer Profiles (`/@username`), and Open Community Machine Packages.
 */

import type { PhysicsEngine } from "@hiyelx/config-engine";
import type {
  LocationNode,
  MachineArchetype,
  MachineFleetRecord,
  RbacRole,
  RegisteredEmailAccount,
  UserProfile,
  Workspace,
  WorkspaceMember,
} from "./index.ts";

export const HIYELX_LEGAL_ROUTES = {
  terms: "/legal/terms",
  privacy: "/legal/privacy",
  agreement: "/legal/agreement",
} as const;

export const USERNAME_PATTERN = /^[a-z0-9][a-z0-9_-]{2,29}$/;

export const RESERVED_USERNAMES: ReadonlySet<string> = new Set([
  "admin",
  "administrator",
  "api",
  "app",
  "auth",
  "billing",
  "cloud",
  "community",
  "connect",
  "docs",
  "explore",
  "help",
  "hiyelx-admin",
  "legal",
  "login",
  "logout",
  "machines",
  "new",
  "observe",
  "operate",
  "pricing",
  "privacy",
  "register",
  "root",
  "settings",
  "signin",
  "signup",
  "status",
  "studio",
  "support",
  "system",
  "team",
  "teams",
  "terms",
  "w",
  "workspace",
  "workspaces",
]);

export function normalizeUsername(raw: string): string {
  return raw
    .trim()
    .replace(/^@+/, "")
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function validateUsername(
  raw: string,
  takenUsernames: readonly string[] = [],
  currentUsername?: string | null,
): { readonly ok: true; readonly username: string } | { readonly ok: false; readonly error: string } {
  const cleaned = raw.trim().replace(/^@+/, "").toLowerCase();
  if (!cleaned) {
    return { ok: false, error: "Username is required." };
  }
  if (cleaned.length < 3 || cleaned.length > 30) {
    return { ok: false, error: "Username must be 3 to 30 characters long." };
  }
  if (!USERNAME_PATTERN.test(cleaned)) {
    return {
      ok: false,
      error: "Use lowercase letters, numbers, '-' or '_' (must start with a letter or number).",
    };
  }
  if (RESERVED_USERNAMES.has(cleaned)) {
    return { ok: false, error: `"@${cleaned}" is a reserved HIYELX route.` };
  }
  const normalizedCurrent = currentUsername ? currentUsername.trim().toLowerCase() : null;
  const takenSet = new Set(takenUsernames.map((u) => u.trim().toLowerCase()));
  if (cleaned !== normalizedCurrent && takenSet.has(cleaned)) {
    return { ok: false, error: `"@${cleaned}" is already taken. Choose another handle.` };
  }
  return { ok: true, username: cleaned };
}

export interface ValidationRuleCheck {
  readonly id: string;
  readonly label: string;
  readonly met: boolean;
  readonly required: boolean;
}

export interface PasswordEvaluation {
  readonly rules: readonly ValidationRuleCheck[];
  readonly ok: boolean;
  readonly score: 0 | 1 | 2 | 3 | 4;
  readonly strengthLabel: "Empty" | "Weak" | "Fair" | "Good" | "Strong";
  readonly firstError: string | null;
}

export interface UsernameEvaluation {
  readonly cleaned: string;
  readonly rules: readonly ValidationRuleCheck[];
  readonly ok: boolean;
  readonly error: string | null;
}

export function evaluatePasswordRules(password: string): PasswordEvaluation {
  const minLength = password.length >= 8;
  const hasLetter = /[a-zA-Z]/.test(password);
  const hasNumber = /[0-9]/.test(password);
  const hasUppercase = /[A-Z]/.test(password);
  const hasSymbol = /[^a-zA-Z0-9\s]/.test(password);

  const rules: readonly ValidationRuleCheck[] = [
    { id: "min_length", label: "At least 8 characters", met: minLength, required: true },
    { id: "has_letter", label: "Contains a letter (a–z)", met: hasLetter, required: true },
    { id: "has_number", label: "Contains a number (0–9)", met: hasNumber, required: true },
    { id: "has_uppercase", label: "Uppercase letter (A–Z)", met: hasUppercase, required: false },
    { id: "has_symbol", label: "Special character (!@#$…)", met: hasSymbol, required: false },
  ];

  const ok = minLength && hasLetter && hasNumber;
  let firstError: string | null = null;
  if (!minLength) {
    firstError = "Password must be at least 8 characters.";
  } else if (!hasLetter) {
    firstError = "Password must include at least one letter.";
  } else if (!hasNumber) {
    firstError = "Password must include at least one number.";
  }

  let score: 0 | 1 | 2 | 3 | 4 = 0;
  let strengthLabel: PasswordEvaluation["strengthLabel"] = "Empty";
  if (password.length > 0) {
    const bonusCount = (hasUppercase ? 1 : 0) + (hasSymbol ? 1 : 0) + (password.length >= 12 ? 1 : 0);
    if (!ok) {
      score = 1;
      strengthLabel = "Weak";
    } else if (bonusCount === 0) {
      score = 2;
      strengthLabel = "Fair";
    } else if (bonusCount === 1) {
      score = 3;
      strengthLabel = "Good";
    } else {
      score = 4;
      strengthLabel = "Strong";
    }
  }

  return { rules, ok, score, strengthLabel, firstError };
}

export function evaluateUsernameRules(
  raw: string,
  takenUsernames: readonly string[] = [],
  currentUsername?: string | null,
): UsernameEvaluation {
  const cleaned = raw.trim().replace(/^@+/, "").toLowerCase();
  const lengthOk = cleaned.length >= 3 && cleaned.length <= 30;
  const charsetOk = cleaned.length > 0 && USERNAME_PATTERN.test(cleaned);
  const normalizedCurrent = currentUsername ? currentUsername.trim().toLowerCase() : null;
  const takenSet = new Set(takenUsernames.map((u) => u.trim().toLowerCase()));
  const notReservedOrTaken =
    cleaned.length > 0 &&
    !RESERVED_USERNAMES.has(cleaned) &&
    (cleaned === normalizedCurrent || !takenSet.has(cleaned));

  const rules: readonly ValidationRuleCheck[] = [
    { id: "length", label: "3–30 characters", met: lengthOk, required: true },
    { id: "charset", label: "Lowercase a–z, 0–9, - or _", met: charsetOk, required: true },
    { id: "available", label: "Unique & not reserved", met: notReservedOrTaken, required: true },
  ];

  const validation = validateUsername(raw, takenUsernames, currentUsername);
  return {
    cleaned,
    rules,
    ok: validation.ok,
    error: validation.ok ? null : validation.error,
  };
}

export function deriveUniqueUsername(
  seed: string,
  takenUsernames: readonly string[] = [],
): string {
  const base = normalizeUsername(seed).slice(0, 22) || "engineer";
  const safeBase =
    base.length >= 3 && USERNAME_PATTERN.test(base) && !RESERVED_USERNAMES.has(base)
      ? base
      : `dev-${base}`.slice(0, 24);
  const taken = new Set(takenUsernames.map((u) => u.trim().toLowerCase()));
  if (!taken.has(safeBase) && !RESERVED_USERNAMES.has(safeBase)) {
    return safeBase;
  }
  for (let idx = 2; idx < 1000; idx += 1) {
    const candidate = `${safeBase.slice(0, 24)}-${idx}`;
    if (!taken.has(candidate) && !RESERVED_USERNAMES.has(candidate)) {
      return candidate;
    }
  }
  return `dev-${Date.now().toString(36).slice(-6)}`;
}

// ============================================================================
// Workspace -> Team -> User RBAC (Workspace-Owned Machines)
// ============================================================================

export function isWorkspaceAdminRole(role: RbacRole | null): boolean {
  return role === "workspace_owner" || role === "workspace_admin";
}

export function getMemberEffectiveTeamIds(
  member: WorkspaceMember,
  workspaceTeams: readonly LocationNode[],
): readonly string[] {
  if (isWorkspaceAdminRole(member.role) || member.allTeamsAccess === true) {
    return workspaceTeams.map((t) => t.id);
  }
  const ids = new Set<string>();
  if (member.teamIds && member.teamIds.length > 0) {
    for (const id of member.teamIds) ids.add(id);
  }
  if (member.locationScopeId) {
    ids.add(member.locationScopeId);
  }
  // Backward-compatible legacy workspace member with locationScopeId === null and no explicit teamIds
  if (ids.size === 0 && member.locationScopeId === null && member.teamIds === undefined) {
    return workspaceTeams.map((t) => t.id);
  }
  return Array.from(ids);
}

export function getVisibleTeamsForUser(
  userId: string | null | undefined,
  workspace: Workspace,
  locations: readonly LocationNode[],
): readonly LocationNode[] {
  const wsTeams = locations.filter(
    (loc) => loc.workspaceId === workspace.id && loc.parentId === null,
  );
  if (!userId) return [];
  const memberships = workspace.members.filter((m) => m.userId === userId);
  if (memberships.length === 0) return [];
  const allowedIds = new Set<string>();
  for (const member of memberships) {
    for (const id of getMemberEffectiveTeamIds(member, wsTeams)) {
      allowedIds.add(id);
    }
  }
  return wsTeams.filter((team) => allowedIds.has(team.id));
}

export function canUserAccessTeam(
  userId: string | null | undefined,
  teamId: string,
  workspace: Workspace,
  locations: readonly LocationNode[],
): boolean {
  return getVisibleTeamsForUser(userId, workspace, locations).some((t) => t.id === teamId);
}

export function canUserAccessMachine(
  userId: string | null | undefined,
  machine: MachineFleetRecord,
  workspace: Workspace,
  locations: readonly LocationNode[],
): boolean {
  if (!userId || machine.workspaceId !== workspace.id) return false;
  return canUserAccessTeam(userId, machine.locationId, workspace, locations);
}

export function getVisibleMachinesForUser(
  userId: string | null | undefined,
  machines: Readonly<Record<string, MachineFleetRecord>>,
  workspace: Workspace,
  locations: readonly LocationNode[],
): readonly MachineFleetRecord[] {
  const visibleTeams = new Set(getVisibleTeamsForUser(userId, workspace, locations).map((t) => t.id));
  if (visibleTeams.size === 0) return [];
  return Object.values(machines).filter(
    (m) => m.workspaceId === workspace.id && visibleTeams.has(m.locationId),
  );
}

export function getAccessibleWorkspacesForUser(
  userId: string | null | undefined,
  workspaces: readonly Workspace[],
): readonly Workspace[] {
  if (!userId) return [];
  return workspaces.filter((ws) => ws.members.some((m) => m.userId === userId));
}

export function addOrUpdateWorkspaceMember(
  workspace: Workspace,
  member: WorkspaceMember,
): Workspace {
  const cleanEmail = member.email.trim().toLowerCase();
  const existsIdx = workspace.members.findIndex(
    (m) => m.userId === member.userId || m.email.toLowerCase() === cleanEmail,
  );
  if (existsIdx >= 0) {
    return {
      ...workspace,
      members: workspace.members.map((existing, idx) =>
        idx === existsIdx ? { ...existing, ...member, email: cleanEmail } : existing,
      ),
    };
  }
  return {
    ...workspace,
    members: [...workspace.members, { ...member, email: cleanEmail }],
  };
}

export function removeWorkspaceMember(
  workspace: Workspace,
  userId: string,
): { readonly ok: true; readonly workspace: Workspace } | { readonly ok: false; readonly error: string } {
  const target = workspace.members.find((m) => m.userId === userId);
  if (!target) {
    return { ok: false, error: "Member not found in workspace." };
  }
  const ownerCount = workspace.members.filter((m) => m.role === "workspace_owner").length;
  if (target.role === "workspace_owner" && ownerCount <= 1) {
    return { ok: false, error: "A workspace must keep at least one Workspace Owner." };
  }
  return {
    ok: true,
    workspace: {
      ...workspace,
      members: workspace.members.filter((m) => m.userId !== userId),
    },
  };
}

// ============================================================================
// Community Hub & Developer Profiles (`/@<username>/<machine-slug>`)
// ============================================================================

export type CommunityLicense = "Apache-2.0" | "MIT" | "BSD-3-Clause";

export interface CommunityMachineFile {
  readonly path: string;
  readonly language: "yaml" | "python" | "markdown" | "toml" | "json";
  readonly content: string;
}

export interface CommunityMachineRoute {
  readonly name: string;
  readonly filename: string;
  readonly yaml: string;
}

export interface CommunityMachinePackage {
  readonly id: string;
  /** Canonical community reference: `@username/machine-slug` */
  readonly ref: string;
  readonly slug: string;
  readonly name: string;
  readonly summary: string;
  readonly version: string;
  readonly license: CommunityLicense;
  readonly publisherUserId: string;
  readonly publisherUsername: string;
  readonly publisherDisplayName: string;
  readonly sourceWorkspaceSlug: string;
  readonly archetype: MachineArchetype;
  readonly dofCount: number;
  readonly simEngine: PhysicsEngine;
  readonly designRef: string | null;
  readonly tags: readonly string[];
  readonly verified: boolean;
  readonly starsCount: number;
  readonly forksCount: number;
  readonly publishedAt: string;
  readonly updatedAt: string;
  readonly readmeMd: string;
  readonly robotYaml: string;
  readonly environmentYaml: string;
  readonly routes: readonly CommunityMachineRoute[];
  readonly codeFiles: readonly CommunityMachineFile[];
}

export interface DeveloperProfileSummary {
  readonly username: string;
  readonly displayName: string;
  readonly roleTitle: string;
  readonly bio: string;
  readonly verified: boolean;
  readonly publishedMachines: readonly CommunityMachinePackage[];
  readonly totalStars: number;
  readonly totalForks: number;
}

const SECRET_FILENAME_PATTERN = /(^|\/)(api-key\.json|\.env(\..+)?|id_rsa.*|.*\.(pem|key|p12))$/i;
const SECRET_VALUE_PATTERNS: readonly RegExp[] = [
  /hx_local_[a-z0-9_]+/gi,
  /hiyelx_pat_[a-z0-9_]+/gi,
  /("key"\s*:\s*")[^"]+(")/gi,
  /(Bearer\s+)[A-Za-z0-9._-]{16,}/gi,
];

/**
 * Fail-closed secret sanitizer executed before any Machine Package is published to Community.
 * Drops credential files (`api-key.json`, `.env`, private keys) and redacts inline tokens.
 */
export function sanitizeCommunityFiles(
  files: readonly CommunityMachineFile[],
): {
  readonly sanitized: readonly CommunityMachineFile[];
  readonly strippedPaths: readonly string[];
  readonly redactedCount: number;
} {
  const sanitized: CommunityMachineFile[] = [];
  const strippedPaths: string[] = [];
  let redactedCount = 0;

  for (const file of files) {
    if (SECRET_FILENAME_PATTERN.test(file.path.trim())) {
      strippedPaths.push(file.path);
      continue;
    }
    let nextContent = file.content;
    for (const pattern of SECRET_VALUE_PATTERNS) {
      const before = nextContent;
      nextContent = nextContent.replace(pattern, (match, g1?: string, g2?: string) => {
        if (typeof g1 === "string" && typeof g2 === "string") {
          return `${g1}<redacted>${g2}`;
        }
        if (typeof g1 === "string" && match.toLowerCase().startsWith("bearer ")) {
          return `${g1}<redacted>`;
        }
        return "<redacted-hiyelx-token>";
      });
      if (nextContent !== before) {
        redactedCount += 1;
      }
    }
    sanitized.push({ ...file, content: nextContent });
  }

  return { sanitized, strippedPaths, redactedCount };
}

export function buildCommunityMachinePackage(options: {
  readonly publisher: UserProfile;
  readonly machine: MachineFleetRecord;
  readonly sourceWorkspaceSlug: string;
  readonly name: string;
  readonly slug: string;
  readonly summary: string;
  readonly version: string;
  readonly license: CommunityLicense;
  readonly tags: readonly string[];
  readonly simEngine: PhysicsEngine;
  readonly dofCount: number;
  readonly designRef: string | null;
  readonly readmeMd: string;
  readonly robotYaml: string;
  readonly environmentYaml: string;
  readonly routes: readonly CommunityMachineRoute[];
  readonly codeFiles: readonly CommunityMachineFile[];
  readonly existingPackages?: readonly CommunityMachinePackage[];
}): {
  readonly pkg: CommunityMachinePackage;
  readonly strippedPaths: readonly string[];
  readonly redactedCount: number;
} {
  const cleanHandle = normalizeUsername(options.publisher.username || options.publisher.fullName);
  const cleanSlug =
    options.slug
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, "-")
      .replace(/^-+|-+$/g, "") || "robot-cell";
  const ref = `@${cleanHandle}/${cleanSlug}`;
  const now = new Date().toISOString();
  const existing = options.existingPackages?.find((p) => p.ref.toLowerCase() === ref.toLowerCase());

  const { sanitized, strippedPaths, redactedCount } = sanitizeCommunityFiles(options.codeFiles);

  const pkg: CommunityMachinePackage = {
    id: existing?.id ?? `comm-${cleanHandle}-${cleanSlug}-${Date.now().toString(36).slice(-4)}`,
    ref,
    slug: cleanSlug,
    name: options.name.trim() || options.machine.name,
    summary:
      options.summary.trim() ||
      `Open-source HIYELX machine package published by @${cleanHandle}.`,
    version: options.version.trim() || "1.0.0",
    license: options.license,
    publisherUserId: options.publisher.userId,
    publisherUsername: cleanHandle,
    publisherDisplayName: options.publisher.fullName,
    sourceWorkspaceSlug: options.sourceWorkspaceSlug,
    archetype: options.machine.archetype,
    dofCount: options.dofCount,
    simEngine: options.simEngine,
    designRef: options.designRef,
    tags: options.tags.map((t) => t.trim().toLowerCase()).filter(Boolean).slice(0, 8),
    verified: cleanHandle === "hiyelx",
    starsCount: existing?.starsCount ?? 0,
    forksCount: existing?.forksCount ?? 0,
    publishedAt: existing?.publishedAt ?? now,
    updatedAt: now,
    readmeMd: options.readmeMd.trim(),
    robotYaml: options.robotYaml,
    environmentYaml: options.environmentYaml,
    routes: options.routes,
    codeFiles: sanitized,
  };

  return { pkg, strippedPaths, redactedCount };
}

export function buildDeveloperProfile(
  rawUsername: string,
  communityMachines: readonly CommunityMachinePackage[],
  registeredAccounts: readonly RegisteredEmailAccount[],
  activeProfile: UserProfile | null,
): DeveloperProfileSummary {
  const username = normalizeUsername(rawUsername);
  const publishedMachines = communityMachines.filter(
    (pkg) => pkg.publisherUsername.toLowerCase() === username,
  );
  const matchedActive =
    activeProfile && activeProfile.username.toLowerCase() === username ? activeProfile : null;
  const matchedRegistered = registeredAccounts.find(
    (acc) => acc.username.toLowerCase() === username,
  );
  const firstPkg = publishedMachines[0] ?? null;

  const displayName =
    matchedActive?.fullName ??
    matchedRegistered?.fullName ??
    firstPkg?.publisherDisplayName ??
    (username === "hiyelx" ? "HIYELX Robotics" : `@${username}`);
  const roleTitle =
    matchedActive?.roleTitle ??
    matchedRegistered?.roleTitle ??
    (username === "hiyelx" ? "Official Open Robotics Maintainers" : "HIYELX Community Developer");
  const bio =
    matchedActive?.bio ??
    (username === "hiyelx"
      ? "Verified reference robot platforms, sim-to-real digital twins, and local-first Python SDK templates."
      : `Open-source robotics contributor publishing reproducible HIYELX machines under @${username}.`);

  let totalStars = 0;
  let totalForks = 0;
  for (const pkg of publishedMachines) {
    totalStars += pkg.starsCount;
    totalForks += pkg.forksCount;
  }

  return {
    username,
    displayName,
    roleTitle,
    bio,
    verified: username === "hiyelx" || publishedMachines.some((p) => p.verified),
    publishedMachines,
    totalStars,
    totalForks,
  };
}

export const DEFAULT_COMMUNITY_MACHINES: readonly CommunityMachinePackage[] = [
  {
    id: "comm-hiyelx-discobolus-pick-sort",
    ref: "@hiyelx/discobolus-pick-sort",
    slug: "discobolus-pick-sort",
    name: "Discobolus A6 · Industrial Pick & Sort Cell",
    summary:
      "6-DOF articulated arm with parallel gripper, infeed conveyor, safety guard pillar, and TOPP-RA pick-and-place SDK program.",
    version: "2.0.0",
    license: "Apache-2.0",
    publisherUserId: "usr-hiyelx-official",
    publisherUsername: "hiyelx",
    publisherDisplayName: "HIYELX Robotics",
    sourceWorkspaceSlug: "hiyelx-official",
    archetype: "manipulator",
    dofCount: 6,
    simEngine: "mujoco",
    designRef: "community/hiyelx/discobolus-a6@1.0.0",
    tags: ["6-dof", "pick-and-place", "mujoco", "toppra", "verified"],
    verified: true,
    starsCount: 148,
    forksCount: 42,
    publishedAt: "2026-12-01T10:00:00Z",
    updatedAt: "2026-12-27T10:00:00Z",
    readmeMd: `# Discobolus A6 · Industrial Pick & Sort Cell

Verified reference 6-DOF industrial manipulator cell powered by **HIYELX Forge (500 Hz)** and **HIYELX Shield** safety arbitration.

## What's Included
- \`robot.yaml\` — 6-DOF Discobolus A6 kinematic chain + parallel gripper + wrist camera
- \`environment.yaml\` — Pick/Place zones, infeed conveyor, Blue Cube workpiece, and guard post obstacle
- \`routes/pick_and_sort.yaml\` — Deterministic 4-waypoint pick-and-place motion sequence
- \`main.py\` — Ready-to-run \`HiyelxProgram\` with automatic \`await cell.load_environment("environment.yaml")\`

## Quick Start
\`\`\`bash
uv sync
uv run python main.py
\`\`\`
`,
    robotYaml: `schema_version: "2"
backend: sim
physics_engine: mujoco
robot:
  id: discobolus-pick-sort
  name: Discobolus A6 · Industrial Pick & Sort Cell
  version: "2.0.0"
  design_ref: community/hiyelx/discobolus-a6@1.0.0
runtime:
  tick_rate_hz: 50
  log_level: INFO
  history_retention_days: 14
components:
  - id: arm-1
    category: actuator
    model: sim.arm
    depends_on: []
    frame:
      parent: world
      translation: { x: 0, y: 0, z: 0 }
      orientation: { type: ov_degrees, value: { x: 0, y: 0, z: 1, th: 0 } }
    settings:
      arm-model: discobolus-a6
  - id: gripper-1
    category: actuator
    model: sim.gripper
    depends_on: [arm-1]
    frame:
      parent: arm-1
      translation: { x: 0, y: 0, z: 196 }
      orientation: { type: ov_degrees, value: { x: 0, y: 0, z: 1, th: 0 } }
    settings:
      min_aperture_m: 0.0
      max_aperture_m: 0.08
      max_force_n: 36.0
`,
    environmentYaml: `schema_version: "2"
kind: hiyelx.working_environment
drop_zone_m: [-0.24, 0.16, 0.0]
zones:
  - id: zone-pick
    name: Infeed Pick Zone
    kind: pick
    shape: rect
    position_m: [0.26, -0.14, 0.0]
    size_xyz_m: [0.16, 0.16, 0.014]
    yaw_deg: 0
    color: "#2563eb"
    color_name: blue
  - id: zone-place
    name: Green Place Zone
    kind: place
    shape: rect
    position_m: [-0.24, 0.16, 0.0]
    size_xyz_m: [0.18, 0.18, 0.014]
    yaw_deg: 0
    color: "#10b981"
    color_name: green
conveyors:
  - id: conv-infeed
    name: Main Infeed Belt
    position_m: [0.26, 0.0, 0.12]
    length_m: 0.72
    width_m: 0.15
    height_m: 0.12
    yaw_deg: 90
    running: false
    speed_mps: 0.06
workpieces:
  - id: blue-cube
    name: Blue Cube
    shape: cube
    position_m: [0.26, -0.14, 0.044]
    size_m: 0.044
    mass_kg: 0.25
    color: "#2563eb"
    color_name: blue
obstacles:
  - id: obs-guard
    label: Safety Guard Pillar
    shape: box
    position_m: [0.02, 0.16, 0.12]
    size_m: 0.07
    size_xyz_m: [0.07, 0.07, 0.24]
    yaw_deg: 0
    color: "#f59e0b"
`,
    routes: [
      {
        name: "Pick & Sort Baseline",
        filename: "routes/pick_and_sort.yaml",
        yaml: `schema_version: "1"
kind: hiyelx.motion_route
name: Pick & Sort Baseline
steps:
  - type: move_pose
    label: approach_pick
    target: { x: 0.26, y: -0.14, z: 0.18 }
  - type: gripper
    action: close
  - type: move_pose
    label: place_green
    target: { x: -0.24, y: 0.16, z: 0.08 }
  - type: gripper
    action: open
`,
      },
    ],
    codeFiles: [
      {
        path: "main.py",
        language: "python",
        content: `from pathlib import Path
from hiyelx import HiyelxProgram, MotionSpeed, Pose3D, RobotCell, Workpiece

PICK = Pose3D(x=0.26, y=-0.14, z=0.05)
PLACE = Pose3D(x=-0.24, y=0.16, z=0.05)
CUBE = Workpiece(id="blue-cube", size_m=(0.044, 0.044, 0.044), color="#2563eb", label="Blue Cube")


class DiscobolusPickSort(HiyelxProgram):
    name = "discobolus-pick-sort"
    default_speed = MotionSpeed.NOMINAL

    async def setup(self, cell: RobotCell) -> None:
        if Path("environment.yaml").is_file():
            await cell.load_environment("environment.yaml")
        await cell.open_gripper()

    async def run(self, cell: RobotCell) -> None:
        async with cell.step("pick"):
            await cell.move_to(PICK.above(0.14), speed=MotionSpeed.CRUISE)
            await cell.move_to(PICK, speed=MotionSpeed.PRECISION)
            await cell.grasp(CUBE)
        async with cell.step("place"):
            await cell.move_to(PLACE.above(0.14), speed=MotionSpeed.CRUISE)
            await cell.move_to(PLACE, speed=MotionSpeed.PRECISION)
            await cell.release(CUBE, at=PLACE, color="#10b981")

    async def teardown(self, cell: RobotCell) -> None:
        await cell.home()


if __name__ == "__main__":
    DiscobolusPickSort.execute()
`,
      },
      {
        path: "pyproject.toml",
        language: "toml",
        content: `[project]
name = "discobolus-pick-sort"
version = "2.0.0"
requires-python = ">=3.12"
dependencies = ["hiyelx>=2.0.0"]
`,
      },
    ],
  },
  {
    id: "comm-hiyelx-so101-bench",
    ref: "@hiyelx/so101-lerobot-bench",
    slug: "so101-lerobot-bench",
    name: "SO-101 Open-Source 6-DOF Bench (Feetech STS3215)",
    summary:
      "Sim-to-real SO-101 desktop manipulator ready for HIYELX Forge simulation, PolicyShield 50 Hz gating, and Feetech STS3215 USB hardware.",
    version: "2.0.0",
    license: "MIT",
    publisherUserId: "usr-hiyelx-official",
    publisherUsername: "hiyelx",
    publisherDisplayName: "HIYELX Robotics",
    sourceWorkspaceSlug: "hiyelx-official",
    archetype: "manipulator",
    dofCount: 5,
    simEngine: "mujoco",
    designRef: "community/hiyelx/kouros-s5@1.0.0",
    tags: ["so-101", "lerobot", "feetech", "sim-to-real", "verified"],
    verified: true,
    starsCount: 214,
    forksCount: 79,
    publishedAt: "2026-12-10T10:00:00Z",
    updatedAt: "2026-12-27T10:00:00Z",
    readmeMd: `# SO-101 Open-Source Bench (Feetech STS3215)

Built for open-robotics teams running **LeRobot v2.1** imitation learning policies safely behind **HIYELX Shield** and calibrating real-to-sim dynamics with \`hiyelx hil-compare\`.

## Hardware & Simulation Parity
- Run offline in 500 Hz MuJoCo (\`backend: sim\`) with zero USB hardware.
- Switch to real Feetech STS3215 bus (\`hiyelx[feetech]\`) without changing a single line of application code.
`,
    robotYaml: `schema_version: "2"
backend: sim
physics_engine: mujoco
robot:
  id: so101-lerobot-bench
  name: SO-101 Open-Source Bench
  version: "2.0.0"
  design_ref: community/hiyelx/kouros-s5@1.0.0
runtime:
  tick_rate_hz: 50
  log_level: INFO
  history_retention_days: 14
components:
  - id: arm-1
    category: actuator
    model: sim.arm
    depends_on: []
    settings:
      arm-model: kouros-s5
  - id: gripper-1
    category: actuator
    model: sim.gripper
    depends_on: [arm-1]
    settings:
      min_aperture_m: 0.0
      max_aperture_m: 0.065
`,
    environmentYaml: `schema_version: "2"
kind: hiyelx.working_environment
drop_zone_m: [-0.18, 0.14, 0.0]
zones:
  - id: zone-kit-in
    name: Kitting Feeder
    kind: pick
    shape: rect
    position_m: [0.2, -0.1, 0.0]
    size_xyz_m: [0.14, 0.14, 0.012]
    yaw_deg: 0
    color: "#2563eb"
    color_name: blue
  - id: zone-kit-out
    name: Kitting Tray
    kind: place
    shape: rect
    position_m: [-0.18, 0.14, 0.0]
    size_xyz_m: [0.14, 0.14, 0.012]
    yaw_deg: 0
    color: "#10b981"
    color_name: green
conveyors: []
workpieces:
  - id: module-a
    name: Kitting Module A
    shape: cube
    position_m: [0.2, -0.1, 0.036]
    size_m: 0.036
    mass_kg: 0.12
    color: "#2563eb"
    color_name: blue
obstacles: []
`,
    routes: [],
    codeFiles: [
      {
        path: "main.py",
        language: "python",
        content: `from pathlib import Path
from hiyelx import HiyelxProgram, MotionSpeed, Pose3D, RobotCell


class SO101BenchProgram(HiyelxProgram):
    name = "so101-bench"
    default_speed = MotionSpeed.PRECISION

    async def setup(self, cell: RobotCell) -> None:
        if Path("environment.yaml").is_file():
            await cell.load_environment("environment.yaml")

    async def run(self, cell: RobotCell) -> None:
        async with cell.step("inspect-pose"):
            await cell.move_to(Pose3D(x=0.20, y=-0.10, z=0.14), speed=MotionSpeed.PRECISION)
            await cell.dwell(0.2)
            await cell.home()


if __name__ == "__main__":
    SO101BenchProgram.execute()
`,
      },
    ],
  },
  {
    id: "comm-hiyelx-lagari-patrol",
    ref: "@hiyelx/lagari-r2-warehouse-amr",
    slug: "lagari-r2-warehouse-amr",
    name: "Lagari R2 · Warehouse Aisle AMR",
    summary:
      "Differential-drive autonomous mobile robot configured with corridor obstacles, Red Keep-Out Lane, and waypoint patrol SDK.",
    version: "2.0.0",
    license: "Apache-2.0",
    publisherUserId: "usr-hiyelx-official",
    publisherUsername: "hiyelx",
    publisherDisplayName: "HIYELX Robotics",
    sourceWorkspaceSlug: "hiyelx-official",
    archetype: "mobile",
    dofCount: 2,
    simEngine: "kinematic",
    designRef: "community/hiyelx/lagari-r2@1.0.0",
    tags: ["amr", "navigation", "warehouse", "verified"],
    verified: true,
    starsCount: 96,
    forksCount: 31,
    publishedAt: "2026-12-12T10:00:00Z",
    updatedAt: "2026-12-27T10:00:00Z",
    readmeMd: `# Lagari R2 · Warehouse Aisle AMR

Autonomous differential-drive platform pre-configured with Station A, Station B, and Home Charging Dock waypoints plus Keep-Out obstacle boundaries.
`,
    robotYaml: `schema_version: "2"
backend: sim
physics_engine: kinematic
robot:
  id: lagari-r2-warehouse-amr
  name: Lagari R2 · Warehouse Aisle AMR
  version: "2.0.0"
  design_ref: community/hiyelx/lagari-r2@1.0.0
runtime:
  tick_rate_hz: 50
  log_level: INFO
  history_retention_days: 7
components:
  - id: mobile-base
    category: actuator
    model: sim.bldc
    depends_on: []
    settings:
      max_speed_mps: 1.2
  - id: safety_imu
    category: spatial
    model: sim.imu
    depends_on: []
    settings:
      sample_rate_hz: 100.0
`,
    environmentYaml: `schema_version: "2"
kind: hiyelx.working_environment
drop_zone_m: [0.0, 0.0, 0.0]
zones:
  - id: station-a
    name: North Rack Dock
    kind: waypoint
    shape: rect
    position_m: [0.85, 0.5, 0.0]
    size_xyz_m: [0.35, 0.35, 0.014]
    yaw_deg: 0
    color: "#2563eb"
    color_name: blue
  - id: station-b
    name: South Rack Dock
    kind: waypoint
    shape: rect
    position_m: [0.85, -0.5, 0.0]
    size_xyz_m: [0.35, 0.35, 0.014]
    yaw_deg: 0
    color: "#10b981"
    color_name: green
  - id: keep-out-lane
    name: Forklift Keep-Out Lane
    kind: keep_out
    shape: rect
    position_m: [0.0, 0.85, 0.0]
    size_xyz_m: [0.8, 0.25, 0.2]
    yaw_deg: 0
    color: "#e11d48"
    color_name: red
conveyors: []
workpieces: []
obstacles:
  - id: rack-column
    label: Aisle Support Column
    shape: cylinder
    position_m: [0.45, 0.0, 0.2]
    size_m: 0.1
    size_xyz_m: [0.1, 0.1, 0.4]
    yaw_deg: 0
    color: "#64748b"
`,
    routes: [],
    codeFiles: [
      {
        path: "navigate_patrol.py",
        language: "python",
        content: `from pathlib import Path
from hiyelx import HiyelxProgram, MotionSpeed, Pose2D, RobotCell


class LagariWarehousePatrol(HiyelxProgram):
    name = "lagari-warehouse-patrol"
    base_id = "mobile-base"

    async def setup(self, cell: RobotCell) -> None:
        if Path("environment.yaml").is_file():
            await cell.load_environment("environment.yaml")

    async def run(self, cell: RobotCell) -> None:
        for name, wp in (
            ("north-dock", Pose2D(x=0.85, y=0.5, heading_deg=0.0)),
            ("south-dock", Pose2D(x=0.85, y=-0.5, heading_deg=-90.0)),
            ("home-dock", Pose2D(x=0.0, y=0.0, heading_deg=0.0)),
        ):
            async with cell.step(name):
                await cell.drive_to(wp, speed=MotionSpeed.NOMINAL)


if __name__ == "__main__":
    LagariWarehousePatrol.execute()
`,
      },
    ],
  },
];
