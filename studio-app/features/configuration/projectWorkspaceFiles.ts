import { parse as parseYaml } from "yaml";
import type { RobotConfig } from "@hiyelx/config-engine";

export type WorkspaceCustomFileKind = "route" | "scene";

export interface WorkspaceCustomFile {
  readonly path: string;
  readonly kind: WorkspaceCustomFileKind;
  readonly content: string;
  readonly updatedAt: string;
}

export type WorkspaceCustomFileMap = Readonly<Record<string, WorkspaceCustomFile>>;

const STORAGE_PREFIX = "hiyelx.workspace.codefiles.v1.";
const SLUG_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,47}$/;
const MAX_LOCAL_FILES = 32;
const MAX_FILE_BYTES = 131_072;

const ALLOWED_ROUTE_TOP_KEYS = new Set([
  "schema_version",
  "route_id",
  "name",
  "description",
  "target_frame",
  "profile",
  "max_speed",
  "steps",
]);

const ALLOWED_ROUTE_PROFILES = new Set(["toppra", "s_curve", "trapezoidal"]);

const ALLOWED_ROUTE_ACTIONS = new Set([
  "move_joints",
  "move_to",
  "zero",
  "grip",
  "release",
  "wait",
  "world_set_box",
  "world_attach_box",
  "world_remove",
  "world_clear",
  "base_move",
  "base_spin",
]);

const RESERVED_ROOT_STEMS = new Set(["robot", "environment", "poses", "hiyelx", "api-key"]);

/**
 * Validates and normalizes a user-supplied filename for `routes/<slug>.yaml` or
 * `scenes/<slug>.py`, matching ADR 0011 `LocalProjectSyncStore` allowlist rules 1:1.
 */
export function normalizeWorkspaceFilePath(
  kind: WorkspaceCustomFileKind,
  rawInput: string,
):
  | { readonly ok: true; readonly path: string; readonly slug: string }
  | { readonly ok: false; readonly error: string } {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { ok: false, error: "Enter a file name (e.g. main_cycle or inspection_cell)." };
  }
  if (trimmed.includes("\\") || trimmed.includes("..")) {
    return { ok: false, error: "Path traversal segments (.., \\) are not allowed." };
  }

  const folder = kind === "route" ? "routes" : "scenes";
  const ext = kind === "route" ? ".yaml" : ".py";

  let candidate = trimmed;
  if (candidate.startsWith(`${folder}/`)) {
    candidate = candidate.slice(folder.length + 1);
  }
  if (candidate.includes("/")) {
    return {
      ok: false,
      error: `Use a simple filename inside ${folder}/ without nested slashes.`,
    };
  }

  if (kind === "route") {
    if (candidate.toLowerCase().endsWith(".yaml")) {
      candidate = candidate.slice(0, -5);
    } else if (candidate.toLowerCase().endsWith(".yml")) {
      candidate = candidate.slice(0, -4);
    }
  } else if (candidate.toLowerCase().endsWith(".py")) {
    candidate = candidate.slice(0, -3);
  }

  const normalizedSlug = candidate.trim().replace(/\s+/g, "_");
  if (!SLUG_PATTERN.test(normalizedSlug)) {
    return {
      ok: false,
      error:
        "Name must start with a letter or digit and use only letters, digits, '-' or '_' (max 48 chars).",
    };
  }

  if (RESERVED_ROOT_STEMS.has(normalizedSlug.toLowerCase())) {
    return {
      ok: false,
      error: `"${normalizedSlug}" is reserved for root project manifests. Pick a descriptive ${kind} name.`,
    };
  }

  return {
    ok: true,
    slug: normalizedSlug,
    path: `${folder}/${normalizedSlug}${ext}`,
  };
}

/**
 * Fail-closed client validator mirroring `hiyelx.motion.routes.MotionRouteSpec` (schema v1).
 */
export function validateRouteYamlContent(
  content: string,
): { readonly ok: true } | { readonly ok: false; readonly error: string } {
  if (!content.trim()) {
    return { ok: false, error: "Route YAML cannot be empty." };
  }
  let raw: unknown;
  try {
    raw = parseYaml(content);
  } catch (err) {
    return {
      ok: false,
      error: `Invalid YAML syntax: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "Route YAML root must be a YAML mapping." };
  }
  const doc = raw as Record<string, unknown>;
  for (const key of Object.keys(doc)) {
    if (!ALLOWED_ROUTE_TOP_KEYS.has(key)) {
      return {
        ok: false,
        error: `Unknown top-level field "${key}" in MotionRouteSpec v1.`,
      };
    }
  }
  if (String(doc.schema_version ?? "") !== "1") {
    return { ok: false, error: 'Route schema_version must be "1".' };
  }
  if (typeof doc.route_id !== "string" || !doc.route_id.trim() || doc.route_id.length > 64) {
    return { ok: false, error: "route_id must be a non-empty string (max 64 chars)." };
  }
  if (typeof doc.name !== "string" || !doc.name.trim() || doc.name.length > 120) {
    return { ok: false, error: "name must be a non-empty string (max 120 chars)." };
  }
  if (
    doc.profile !== undefined &&
    (typeof doc.profile !== "string" || !ALLOWED_ROUTE_PROFILES.has(doc.profile))
  ) {
    return {
      ok: false,
      error: 'profile must be one of "toppra", "s_curve", or "trapezoidal".',
    };
  }
  if (doc.max_speed !== undefined) {
    if (
      typeof doc.max_speed !== "number" ||
      !Number.isFinite(doc.max_speed) ||
      doc.max_speed <= 0.05 ||
      doc.max_speed > 1.0
    ) {
      return { ok: false, error: "max_speed must be a finite number in (0.05, 1.0]." };
    }
  }
  if (!Array.isArray(doc.steps) || doc.steps.length === 0) {
    return { ok: false, error: "steps must be a non-empty list of route actions." };
  }

  for (let i = 0; i < doc.steps.length; i += 1) {
    const item = doc.steps[i];
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      return { ok: false, error: `steps[${i}] must be a YAML mapping.` };
    }
    const step = item as Record<string, unknown>;
    if (typeof step.name !== "string" || !step.name.trim()) {
      return { ok: false, error: `steps[${i}].name must be a non-empty string.` };
    }
    if (typeof step.action !== "string" || !ALLOWED_ROUTE_ACTIONS.has(step.action)) {
      return {
        ok: false,
        error: `steps[${i}].action "${String(step.action ?? "")}" is not a valid HIYELX route action.`,
      };
    }
    if (step.action === "move_joints") {
      const vals = step.values;
      const hasList = Array.isArray(vals) && vals.length > 0;
      const hasMap =
        vals !== null &&
        typeof vals === "object" &&
        !Array.isArray(vals) &&
        Object.keys(vals as Record<string, unknown>).length > 0;
      if (!hasList && !hasMap) {
        return {
          ok: false,
          error: `steps[${i}] (move_joints) requires non-empty values.`,
        };
      }
    } else if (step.action === "move_to") {
      if (
        typeof step.x !== "number" ||
        typeof step.y !== "number" ||
        typeof step.z !== "number" ||
        !Number.isFinite(step.x) ||
        !Number.isFinite(step.y) ||
        !Number.isFinite(step.z)
      ) {
        return {
          ok: false,
          error: `steps[${i}] (move_to) requires finite numeric x, y, and z.`,
        };
      }
    } else if (step.action === "wait") {
      if (
        typeof step.duration_s !== "number" ||
        !Number.isFinite(step.duration_s) ||
        step.duration_s < 0 ||
        step.duration_s > 60
      ) {
        return {
          ok: false,
          error: `steps[${i}] (wait) requires duration_s in [0, 60].`,
        };
      }
    }
  }

  return { ok: true };
}

function humanizeSlug(slug: string): string {
  return slug
    .split(/[_-]+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

function toPascalIdentifier(slug: string): string {
  const parts = slug
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1));
  const raw = parts.join("") || "RobotScene";
  return /^[0-9]/.test(raw) ? `Scene${raw}` : raw;
}

function extractJointNames(robotConfig: RobotConfig | null): readonly string[] {
  if (!robotConfig) return ["joint_1", "joint_2", "joint_3", "joint_4", "joint_5", "joint_6"];
  const boundJoints = robotConfig.components
    .map((comp) => comp.bind_to?.joint?.trim() || null)
    .filter((name): name is string => Boolean(name));
  if (boundJoints.length > 0) return Array.from(new Set(boundJoints));

  const servoIds = robotConfig.components
    .filter(
      (comp) =>
        comp.category === "actuator" &&
        !comp.model.includes("gripper") &&
        !comp.model.includes("arm"),
    )
    .map((comp) => comp.id);
  if (servoIds.length > 0) return servoIds;

  return ["joint_1", "joint_2", "joint_3", "joint_4", "joint_5", "joint_6"];
}

/**
 * Generates a strictly valid `MotionRouteSpec` v1 starter YAML for `routes/<slug>.yaml`.
 */
export function buildNewRouteTemplate(slug: string, robotConfig: RobotConfig | null): string {
  const title = humanizeSlug(slug) || "Motion Route";
  const joints = extractJointNames(robotConfig);
  const readyEntries = joints.map((name, idx) => {
    const deg = idx === 1 ? -15.0 : idx === 2 ? 25.0 : 0.0;
    return `      ${name}: ${deg.toFixed(1)}`;
  });

  return [
    `# HIYELX Portable Motion Route (routes/${slug}.yaml)`,
    "# Validated against MotionRouteSpec v1 · Runs at 50 Hz TOPP-RA in Operate & IDE.",
    'schema_version: "1"',
    `route_id: ${slug}`,
    `name: ${JSON.stringify(title)}`,
    'description: "Deterministic 50 Hz motion sequence synced between Studio and IDE."',
    "target_frame: tool0",
    "profile: toppra",
    "max_speed: 0.70",
    "steps:",
    '  - name: "Zero Home"',
    "    action: zero",
    '  - name: "Ready Pose"',
    "    action: move_joints",
    "    units: deg",
    "    values:",
    ...readyEntries,
    '  - name: "Stabilize"',
    "    action: wait",
    "    duration_s: 0.5",
    '  - name: "Return Zero"',
    "    action: zero",
    "",
  ].join("\n");
}

/**
 * Generates a `HiyelxProgram` Python module for `scenes/<slug>.py` that is auto-discovered
 * by StudioHost (`discover_scenes_in_source`) and directly runnable from VS Code / Cursor / PyCharm.
 */
export function buildNewSceneTemplate(
  slug: string,
  machineName: string,
  robotConfig: RobotConfig | null,
): string {
  const title = humanizeSlug(slug) || "Robot Scene";
  const className = `${toPascalIdentifier(slug)}Program`;
  const hasGripper = Boolean(
    robotConfig?.components.some((comp) => comp.model.includes("gripper")),
  );
  const safeMachine = machineName.trim() || "HIYELX Machine";

  return [
    `"""${title} — HIYELX Program Scene for ${safeMachine}.`,
    "",
    "Auto-discovered by Operate (Project Scenes & Routes) and runnable from your IDE:",
    `    uv run python scenes/${slug}.py`,
    '"""',
    "",
    "from __future__ import annotations",
    "",
    "from pathlib import Path",
    "",
    "from hiyelx import HiyelxProgram, MotionSpeed, RobotCell",
    "",
    "PROJECT_ROOT = Path(__file__).resolve().parent.parent",
    'ENV_FILE = PROJECT_ROOT / "environment.yaml"',
    "",
    "",
    `class ${className}(HiyelxProgram):`,
    `    """${title} execution scene."""`,
    "",
    `    name = ${JSON.stringify(title)}`,
    "    default_speed = MotionSpeed.NOMINAL",
    "",
    "    async def run(self, cell: RobotCell) -> None:",
    "        if ENV_FILE.is_file():",
    "            await cell.world.load_environment(ENV_FILE, clear_existing=True)",
    "",
    "        state = await cell.state()",
    `        print(f"[${slug}] connected: {{state.machine_name}} ({{len(state.resources)}} resources)")`,
    "",
    '        await cell.go_to_pose("Zero")',
    ...(hasGripper
      ? [
          "        await cell.gripper.open()",
          "        await cell.wait(0.25)",
          "        await cell.gripper.close()",
          "        await cell.wait(0.25)",
          "        await cell.gripper.open()",
        ]
      : ["        await cell.wait(0.5)"]),
    '        await cell.go_to_pose("Zero")',
    "",
    "",
    'if __name__ == "__main__":',
    `    ${className}.execute()`,
    "",
  ].join("\n");
}

export function loadWorkspaceCustomFiles(machineId: string): WorkspaceCustomFileMap {
  if (typeof window === "undefined" || !window.localStorage || !machineId.trim()) return {};
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${machineId}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const next: Record<string, WorkspaceCustomFile> = {};
    let count = 0;
    for (const [key, val] of Object.entries(parsed as Record<string, unknown>)) {
      if (count >= MAX_LOCAL_FILES) break;
      if (!val || typeof val !== "object" || Array.isArray(val)) continue;
      const rec = val as Partial<WorkspaceCustomFile>;
      const kind: WorkspaceCustomFileKind | null =
        rec.kind === "route" || key.startsWith("routes/")
          ? "route"
          : rec.kind === "scene" || key.startsWith("scenes/")
            ? "scene"
            : null;
      if (!kind || typeof rec.content !== "string" || rec.content.length > MAX_FILE_BYTES) continue;
      const normalized = normalizeWorkspaceFilePath(kind, key);
      if (!normalized.ok) continue;
      next[normalized.path] = {
        path: normalized.path,
        kind,
        content: rec.content,
        updatedAt:
          typeof rec.updatedAt === "string" && rec.updatedAt.trim()
            ? rec.updatedAt
            : new Date().toISOString(),
      };
      count += 1;
    }
    return next;
  } catch {
    return {};
  }
}

export function persistWorkspaceCustomFiles(
  machineId: string,
  files: WorkspaceCustomFileMap,
): void {
  if (typeof window === "undefined" || !window.localStorage || !machineId.trim()) return;
  try {
    const entries = Object.entries(files).slice(0, MAX_LOCAL_FILES);
    window.localStorage.setItem(
      `${STORAGE_PREFIX}${machineId}`,
      JSON.stringify(Object.fromEntries(entries)),
    );
  } catch {
    // Ignore storage quota errors in restricted browsers.
  }
}

/**
 * Generates a transparent, pure-stdlib Python 3 script that writes the entire organized
 * HIYELX project folder tree (`robot.yaml`, `environment.yaml`, `poses.yaml`, `hiyelx.yaml`,
 * `routes/*.yaml`, `scenes/*.py`) into the user's local IDE folder with path-traversal guards.
 */
export function buildProjectApplyBundleScript(options: {
  readonly rootName: string;
  readonly files: Readonly<Record<string, string>>;
}): string {
  const safeRoot = options.rootName.replace(/[^A-Za-z0-9._-]/g, "-") || "hiyelx-project";
  const sortedEntries = Object.entries(options.files)
    .filter(([relPath]) => !relPath.includes("..") && !relPath.startsWith("/") && relPath !== "api-key.json")
    .sort(([a], [b]) => a.localeCompare(b));
  const payloadJson = JSON.stringify(Object.fromEntries(sortedEntries), null, 2);

  return [
    "#!/usr/bin/env python3",
    `"""Apply the complete HIYELX Studio workspace for '${safeRoot}' into your local IDE folder.`,
    "",
    "Usage (inside your project folder in VS Code / Cursor / PyCharm):",
    `    python3 apply_${safeRoot.replace(/-/g, "_")}_project.py`,
    '"""',
    "",
    "from __future__ import annotations",
    "",
    "import json",
    "import sys",
    "from pathlib import Path",
    "",
    `FILES_JSON = r'''${payloadJson.replace(/'''/g, "\\u0027\\u0027\\u0027")}'''`,
    "",
    "",
    "def apply_project(target_dir: Path) -> None:",
    "    root = target_dir.expanduser().resolve()",
    "    root.mkdir(parents=True, exist_ok=True)",
    "    files: dict[str, str] = json.loads(FILES_JSON)",
    "    written: list[str] = []",
    "    for rel_path, content in sorted(files.items()):",
    '        if ".." in rel_path or rel_path.startswith("/") or rel_path == "api-key.json":',
    '            raise ValueError(f"Refusing unsafe path: {rel_path!r}")',
    "        dest = (root / rel_path).resolve()",
    "        if root not in dest.parents:",
    '            raise ValueError(f"Path escapes project root: {rel_path!r}")',
    "        dest.parent.mkdir(parents=True, exist_ok=True)",
    '        dest.write_text(content, encoding="utf-8")',
    "        written.append(rel_path)",
    '    print(f"Applied {len(written)} HIYELX project files into {root}:")',
    "    for item in written:",
    '        print(f"  - {item}")',
    "",
    "",
    'if __name__ == "__main__":',
    '    out_dir = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(".")',
    "    apply_project(out_dir)",
    "",
  ].join("\n");
}
