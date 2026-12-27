import type {
  ProjectFileEntry,
  ProjectFilesSnapshot,
  ProjectRouteSummary,
  ProjectSceneSummary,
} from "@hiyelx/api-client";

export const SYNCED_PROJECT_FILENAMES = ["robot.yaml", "environment.yaml", "poses.yaml"] as const;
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
