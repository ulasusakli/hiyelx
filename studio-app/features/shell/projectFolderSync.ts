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

export type ProjectConflictReason =
  | "diverged_initial"
  | "both_modified"
  | "disk_invalid"
  | "concurrent_write";

export interface ProjectFileConflict {
  readonly filename: SyncedProjectFilename;
  readonly diskContent: string;
  readonly diskSha256: string;
  readonly diskValid: boolean;
  readonly diskError: string | null;
  readonly reason?: ProjectConflictReason;
}

export interface ProjectFileSyncBaselineEntry {
  readonly diskSha256: string;
  readonly contentHash: string;
  readonly syncedAt: string;
}

export interface ProjectSyncBaseline {
  readonly machineId: string;
  readonly projectDirName: string;
  readonly updatedAt: string;
  readonly files: Readonly<Partial<Record<SyncedProjectFilename, ProjectFileSyncBaselineEntry>>>;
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
  readonly mismatchWarning?: string | null;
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
  mismatchWarning: null,
};

export type InitialFileDecision =
  | {
      readonly kind: "push_to_ide";
      readonly filename: SyncedProjectFilename;
      readonly expectedSha256?: string | null;
      readonly reason?: "missing_on_disk" | "studio_changed_offline";
    }
  | {
      readonly kind: "pull_from_ide";
      readonly filename: SyncedProjectFilename;
      readonly content: string;
      readonly sha256: string;
      readonly reason: "ide_changed_offline";
    }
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

const BASELINE_STORAGE_PREFIX = "hiyelx.projectSyncBaseline.v1.";
const LAST_DIR_STORAGE_PREFIX = "hiyelx.projectSyncLastDir.v1.";

function normalizeComparableText(text: string): string {
  return text.replace(/\r\n/g, "\n").trim();
}

/**
 * Deterministic, synchronous, zero-dependency 128-bit fingerprint of normalized text
 * used to track 3-way online/offline reconciliation baselines across browser reloads.
 */
export function computeComparableContentHash(text: string): string {
  const normalized = normalizeComparableText(text);
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  let h3 = 0x85ebca6b;
  let h4 = 0xc2b2ae35;
  for (let i = 0; i < normalized.length; i += 1) {
    const code = normalized.charCodeAt(i);
    h1 = Math.imul(h1 ^ code, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (code + i), 0x27d4eb2d) >>> 0;
    h3 = Math.imul(h3 ^ (code ^ (i * 31)), 0x165667b1) >>> 0;
    h4 = Math.imul(h4 ^ ((code << 5) ^ i), 0x85ebca6b) >>> 0;
  }
  const hex = (v: number) => v.toString(16).padStart(8, "0");
  return `v1:${normalized.length}:${hex(h1)}${hex(h2)}${hex(h3)}${hex(h4)}`;
}

function baselineStorageKey(machineId: string, projectDirName: string): string {
  return `${BASELINE_STORAGE_PREFIX}${machineId}::${projectDirName}`;
}

export function loadLastSyncedProjectDir(machineId: string): string | null {
  if (typeof window === "undefined" || !window.localStorage || !machineId.trim()) return null;
  try {
    const raw = window.localStorage.getItem(`${LAST_DIR_STORAGE_PREFIX}${machineId}`);
    return raw && raw.trim() ? raw.trim() : null;
  } catch {
    return null;
  }
}

export function loadProjectSyncBaseline(
  machineId: string,
  projectDirName: string,
): ProjectSyncBaseline | null {
  if (
    typeof window === "undefined" ||
    !window.localStorage ||
    !machineId.trim() ||
    !projectDirName.trim()
  ) {
    return null;
  }
  try {
    const raw = window.localStorage.getItem(baselineStorageKey(machineId, projectDirName));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const rec = parsed as Partial<ProjectSyncBaseline>;
    if (
      rec.machineId !== machineId ||
      rec.projectDirName !== projectDirName ||
      !rec.files ||
      typeof rec.files !== "object"
    ) {
      return null;
    }
    const cleanFiles: Partial<Record<SyncedProjectFilename, ProjectFileSyncBaselineEntry>> = {};
    for (const name of SYNCED_PROJECT_FILENAMES) {
      const item = (rec.files as Record<string, unknown>)[name];
      if (!item || typeof item !== "object" || Array.isArray(item)) continue;
      const entry = item as Partial<ProjectFileSyncBaselineEntry>;
      if (
        typeof entry.diskSha256 === "string" &&
        entry.diskSha256.length > 0 &&
        typeof entry.contentHash === "string" &&
        entry.contentHash.length > 0
      ) {
        cleanFiles[name] = {
          diskSha256: entry.diskSha256,
          contentHash: entry.contentHash,
          syncedAt:
            typeof entry.syncedAt === "string" && entry.syncedAt.trim()
              ? entry.syncedAt
              : new Date().toISOString(),
        };
      }
    }
    return {
      machineId,
      projectDirName,
      updatedAt:
        typeof rec.updatedAt === "string" && rec.updatedAt.trim()
          ? rec.updatedAt
          : new Date().toISOString(),
      files: cleanFiles,
    };
  } catch {
    return null;
  }
}

export function saveProjectSyncBaseline(baseline: ProjectSyncBaseline): void {
  if (
    typeof window === "undefined" ||
    !window.localStorage ||
    !baseline.machineId.trim() ||
    !baseline.projectDirName.trim()
  ) {
    return;
  }
  try {
    window.localStorage.setItem(
      baselineStorageKey(baseline.machineId, baseline.projectDirName),
      JSON.stringify(baseline),
    );
    window.localStorage.setItem(
      `${LAST_DIR_STORAGE_PREFIX}${baseline.machineId}`,
      baseline.projectDirName,
    );
  } catch {
    // Ignore storage quota errors in restricted browsers.
  }
}

export function upsertProjectSyncBaselineFile(
  machineId: string,
  projectDirName: string,
  filename: SyncedProjectFilename,
  diskSha256: string,
  content: string,
): ProjectSyncBaseline {
  const existing = loadProjectSyncBaseline(machineId, projectDirName);
  const now = new Date().toISOString();
  const next: ProjectSyncBaseline = {
    machineId,
    projectDirName,
    updatedAt: now,
    files: {
      ...(existing?.files ?? {}),
      [filename]: {
        diskSha256,
        contentHash: computeComparableContentHash(content),
        syncedAt: now,
      },
    },
  };
  saveProjectSyncBaseline(next);
  return next;
}

/**
 * Lists synced project files modified offline in Studio compared to the last persisted
 * IDE sync baseline for this machine (helps show offline pending sync status cleanly).
 */
export function listOfflineModifiedSyncedFiles(
  baseline: ProjectSyncBaseline | null,
  studioContents: Readonly<Partial<Record<SyncedProjectFilename, string | null>>>,
): readonly SyncedProjectFilename[] {
  if (!baseline) return [];
  const changed: SyncedProjectFilename[] = [];
  for (const filename of SYNCED_PROJECT_FILENAMES) {
    if (filename === "hiyelx.yaml") continue;
    const baseEntry = baseline.files[filename];
    const current = studioContents[filename];
    if (!baseEntry || current === null || current === undefined) continue;
    if (computeComparableContentHash(current) !== baseEntry.contentHash) {
      changed.push(filename);
    }
  }
  return changed;
}

/**
 * Extracts `robot.id` from a `robot.yaml` document (or `machine.id` from `hiyelx.yaml`)
 * so Studio can warn if a user attaches a StudioHost running in a different robot's folder.
 */
export function extractRobotIdFromYaml(yamlText: string): string | null {
  try {
    const raw = parseYaml(yamlText);
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    const doc = raw as Record<string, unknown>;
    const robot =
      doc.robot && typeof doc.robot === "object" && !Array.isArray(doc.robot)
        ? (doc.robot as Record<string, unknown>)
        : null;
    if (robot && typeof robot.id === "string" && robot.id.trim()) {
      return robot.id.trim();
    }
    const machine =
      doc.machine && typeof doc.machine === "object" && !Array.isArray(doc.machine)
        ? (doc.machine as Record<string, unknown>)
        : null;
    if (machine && typeof machine.id === "string" && machine.id.trim()) {
      return machine.id.trim();
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Reconciles a freshly attached local IDE project folder against Studio's active machine
 * configs using 3-way merge semantics when a prior sync baseline exists (ADR 0011):
 * - Missing on disk -> auto-push Studio -> IDE
 * - Identical -> in_sync
 * - Baseline exists & ONLY IDE changed offline -> auto-pull IDE -> Studio (if valid on disk)
 * - Baseline exists & ONLY Studio changed offline -> auto-push Studio -> IDE (CAS expected_sha256)
 * - Baseline exists & BOTH changed offline (or no baseline yet) -> fail-closed conflict (never wipes!)
 */
export function reconcileInitialProjectSnapshot(
  snapshot: ProjectFilesSnapshot,
  studioContents: Readonly<Record<SyncedProjectFilename, string | null>>,
  baseline?: ProjectSyncBaseline | null,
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

    const baseEntry = baseline?.files[filename] ?? null;
    if (baseEntry && diskSha.length > 0) {
      const diskUnchanged =
        diskSha === baseEntry.diskSha256 ||
        computeComparableContentHash(diskContent) === baseEntry.contentHash;
      const studioUnchanged =
        studioText !== null && computeComparableContentHash(studioText) === baseEntry.contentHash;

      // Case 1: Only IDE changed while Studio was offline -> pull IDE updates into Studio!
      if (studioUnchanged && !diskUnchanged) {
        if (entry.valid && entry.content !== null) {
          decisions.push({
            kind: "pull_from_ide",
            filename,
            content: entry.content,
            sha256: diskSha,
            reason: "ide_changed_offline",
          });
        } else {
          decisions.push({
            kind: "conflict",
            conflict: {
              filename,
              diskContent,
              diskSha256: diskSha,
              diskValid: entry.valid,
              diskError: entry.error,
              reason: "disk_invalid",
            },
          });
        }
        continue;
      }

      // Case 2: Only Studio changed while offline -> push offline Studio updates to IDE (CAS guarded)!
      if (diskUnchanged && !studioUnchanged && studioText !== null) {
        decisions.push({
          kind: "push_to_ide",
          filename,
          expectedSha256: diskSha,
          reason: "studio_changed_offline",
        });
        continue;
      }

      // Case 3: Both sides modified offline -> explicit fail-closed conflict (never wipes either side)
      decisions.push({
        kind: "conflict",
        conflict: {
          filename,
          diskContent,
          diskSha256: diskSha,
          diskValid: entry.valid,
          diskError: entry.error,
          reason: "both_modified",
        },
      });
      continue;
    }

    // No baseline yet (first time attaching an existing IDE folder): fail closed without clobbering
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
