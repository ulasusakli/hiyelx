import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import type {
  ProjectFileEntry,
  ProjectFilesSnapshot,
  ProjectRouteSummary,
  ProjectSceneSummary,
} from "@hiyelx/api-client";
import { validateRobotConfigYaml } from "@hiyelx/config-engine";

export const SYNCED_PROJECT_FILENAMES = [
  "robot.yaml",
  "environment.yaml",
  "poses.yaml",
  "hiyelx.yaml",
] as const;
export type SyncedProjectFilename = (typeof SYNCED_PROJECT_FILENAMES)[number];

export interface ProjectFileConflict {
  readonly filename: SyncedProjectFilename;
  readonly diskContent: string;
  readonly diskSha256: string;
  readonly diskValid: boolean;
  readonly diskError: string | null;
}

export interface ProjectFolderSyncState {
  readonly enabled: boolean;
  readonly projectDirName: string | null;
  readonly status: "disabled" | "initializing" | "synced" | "conflict" | "error";
  readonly lastDirection: "studio_to_ide" | "ide_to_studio" | null;
  readonly lastSyncedFile: string | null;
  readonly lastSyncedAt: string | null;
  readonly conflicts: readonly ProjectFileConflict[];
  readonly diskErrors: Readonly<Record<string, string>>;
  readonly routes: readonly ProjectRouteSummary[];
  readonly scenes: readonly ProjectSceneSummary[];
}

export const INITIAL_PROJECT_FOLDER_SYNC_STATE: ProjectFolderSyncState = {
  enabled: false,
  projectDirName: null,
  status: "disabled",
  lastDirection: null,
  lastSyncedFile: null,
  lastSyncedAt: null,
  conflicts: [],
  diskErrors: {},
  routes: [],
  scenes: [],
};

export type InitialFileDecision =
  | { readonly kind: "push_to_ide"; readonly filename: SyncedProjectFilename }
  | {
      readonly kind: "in_sync";
      readonly filename: SyncedProjectFilename;
      readonly sha256: string;
    }
  | {
      readonly kind: "conflict";
      readonly conflict: ProjectFileConflict;
    };

export type DiskPollChange =
  | {
      readonly kind: "apply_from_ide";
      readonly filename: SyncedProjectFilename;
      readonly content: string;
      readonly sha256: string;
    }
  | {
      readonly kind: "disk_invalid";
      readonly filename: SyncedProjectFilename;
      readonly error: string;
    };

function normalizeComparableText(text: string): string {
  return text.replace(/\r\n/g, "\n").trim();
}

/**
 * Reconciles a freshly attached local IDE project folder against Studio's active machine
 * configs without ever silently clobbering existing differing files on disk (ADR 0011).
 */
export function reconcileInitialProjectSnapshot(
  snapshot: ProjectFilesSnapshot,
  studioContents: Readonly<Record<SyncedProjectFilename, string | null>>,
): readonly InitialFileDecision[] {
  if (!snapshot.enabled) return [];

  const decisions: InitialFileDecision[] = [];
  for (const filename of SYNCED_PROJECT_FILENAMES) {
    const studioText = studioContents[filename];
    const entry: ProjectFileEntry | undefined = snapshot.files[filename];
    if (!entry || !entry.exists) {
      if (studioText !== null) {
        decisions.push({ kind: "push_to_ide", filename });
      }
      continue;
    }
    const diskContent = entry.content ?? "";
    const diskSha = entry.sha256 ?? "";
    if (
      studioText !== null &&
      diskSha.length > 0 &&
      normalizeComparableText(diskContent) === normalizeComparableText(studioText)
    ) {
      decisions.push({ kind: "in_sync", filename, sha256: diskSha });
      continue;
    }
    decisions.push({
      kind: "conflict",
      conflict: {
        filename,
        diskContent,
        diskSha256: diskSha,
        diskValid: entry.valid,
        diskError: entry.error,
      },
    });
  }
  return decisions;
}

/**
 * Detects steady-state IDE file edits from a `GET /api/v1/project/files` poll while
 * suppressing echo loops via `knownSha256ByFile` and failing closed on invalid YAML.
 */
export function diffIncomingDiskSnapshot(
  snapshot: ProjectFilesSnapshot,
  knownSha256ByFile: Readonly<Partial<Record<SyncedProjectFilename, string | null>>>,
  conflictedFilenames: ReadonlySet<SyncedProjectFilename>,
): readonly DiskPollChange[] {
  if (!snapshot.enabled) return [];

  const changes: DiskPollChange[] = [];
  for (const filename of SYNCED_PROJECT_FILENAMES) {
    if (conflictedFilenames.has(filename)) continue;
    const entry = snapshot.files[filename];
    if (!entry || !entry.exists || !entry.sha256) continue;
    if (entry.sha256 === knownSha256ByFile[filename]) continue;

    if (entry.valid && entry.content !== null) {
      changes.push({
        kind: "apply_from_ide",
        filename,
        content: entry.content,
        sha256: entry.sha256,
      });
    } else {
      changes.push({
        kind: "disk_invalid",
        filename,
        error: entry.error ?? `Invalid ${filename} on disk (kept last valid Studio state).`,
      });
    }
  }
  return changes;
}

/**
 * Projects validated IDE edits in `hiyelx.yaml` v3 (physics_engine, main part components,
 * runtime settings, and robot name/design_ref) back onto the active v2 `robot.yaml` so
 * editing `hiyelx.yaml` in VS Code / Cursor immediately updates Configure and Operate.
 */
export function reconcileHiyelxV3IntoRobotYaml(
  hiyelxYaml: string,
  currentRobotYaml: string,
): { readonly ok: true; readonly robotYaml: string } | { readonly ok: false; readonly error: string } {
  let rawV3: unknown;
  try {
    rawV3 = parseYaml(hiyelxYaml);
  } catch (err) {
    return {
      ok: false,
      error: `Invalid hiyelx.yaml syntax: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
  if (!rawV3 || typeof rawV3 !== "object" || Array.isArray(rawV3)) {
    return { ok: false, error: "hiyelx.yaml root must be a YAML mapping." };
  }
  const v3 = rawV3 as Record<string, unknown>;
  if (String(v3.schema_version) !== "3") {
    return { ok: false, error: 'hiyelx.yaml schema_version must be "3".' };
  }
  const parts = Array.isArray(v3.parts) ? v3.parts : [];
  const mainPart =
    (parts.find(
      (p) => p && typeof p === "object" && (p as Record<string, unknown>).role === "main",
    ) as Record<string, unknown> | undefined) ??
    (parts[0] && typeof parts[0] === "object"
      ? (parts[0] as Record<string, unknown>)
      : undefined);
  if (!mainPart) {
    return { ok: false, error: "hiyelx.yaml must declare at least one part in parts." };
  }

  let rawV2: unknown;
  try {
    rawV2 = parseYaml(currentRobotYaml);
  } catch {
    return { ok: false, error: "Current robot.yaml cannot be parsed for v3 reconciliation." };
  }
  if (!rawV2 || typeof rawV2 !== "object" || Array.isArray(rawV2)) {
    return { ok: false, error: "Current robot.yaml is not a YAML mapping." };
  }
  const nextV2: Record<string, unknown> = structuredClone(rawV2 as Record<string, unknown>);

  if (typeof v3.physics_engine === "string" && v3.physics_engine.trim()) {
    nextV2.physics_engine = v3.physics_engine.trim();
  }
  if (typeof v3.backend === "string" && v3.backend.trim()) {
    nextV2.backend = v3.backend.trim();
  }

  const v3Machine =
    v3.machine && typeof v3.machine === "object" && !Array.isArray(v3.machine)
      ? (v3.machine as Record<string, unknown>)
      : null;
  const v3Robot =
    v3.robot && typeof v3.robot === "object" && !Array.isArray(v3.robot)
      ? (v3.robot as Record<string, unknown>)
      : null;
  if (nextV2.robot && typeof nextV2.robot === "object" && !Array.isArray(nextV2.robot)) {
    const robotObj = nextV2.robot as Record<string, unknown>;
    if (v3Robot && typeof v3Robot.name === "string" && v3Robot.name.trim()) {
      robotObj.name = v3Robot.name.trim();
    } else if (v3Machine && typeof v3Machine.name === "string" && v3Machine.name.trim()) {
      robotObj.name = v3Machine.name.trim();
    }
    if (v3Robot && typeof v3Robot.design_ref === "string" && v3Robot.design_ref.trim()) {
      robotObj.design_ref = v3Robot.design_ref.trim();
    }
  }

  if (
    mainPart.runtime &&
    typeof mainPart.runtime === "object" &&
    !Array.isArray(mainPart.runtime) &&
    nextV2.runtime &&
    typeof nextV2.runtime === "object" &&
    !Array.isArray(nextV2.runtime)
  ) {
    const srcRt = mainPart.runtime as Record<string, unknown>;
    const dstRt = nextV2.runtime as Record<string, unknown>;
    if (typeof srcRt.tick_rate_hz === "number" && Number.isFinite(srcRt.tick_rate_hz)) {
      dstRt.tick_rate_hz = srcRt.tick_rate_hz;
    }
    if (typeof srcRt.log_level === "string") {
      dstRt.log_level = srcRt.log_level;
    }
    if (
      typeof srcRt.history_retention_days === "number" &&
      Number.isFinite(srcRt.history_retention_days)
    ) {
      dstRt.history_retention_days = srcRt.history_retention_days;
    }
  }

  if (Array.isArray(mainPart.components) && mainPart.components.length > 0) {
    nextV2.components = mainPart.components;
  }

  const candidateYaml = stringifyYaml(nextV2);
  const validated = validateRobotConfigYaml(candidateYaml);
  if (!validated.ok) {
    return {
      ok: false,
      error:
        validated.diagnostics[0]?.message ??
        "hiyelx.yaml edit produced an invalid robot.yaml projection.",
    };
  }
  return { ok: true, robotYaml: candidateYaml };
}
