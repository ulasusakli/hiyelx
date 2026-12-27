import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StudioApiClient, type ProjectFilesSnapshot } from "@hiyelx/api-client";
import { validateRobotConfigYaml } from "@hiyelx/config-engine";
import { createMachineRecord } from "@hiyelx/workspace-engine";
import { PythonConnectPanel } from "../../features/configuration/PythonConnectPanel.tsx";
import {
  diffIncomingDiskSnapshot,
  reconcileInitialProjectSnapshot,
  type ProjectFolderSyncState,
} from "../../features/shell/projectFolderSync.ts";

afterEach(() => {
  cleanup();
});

const SAMPLE_ROBOT_YAML = `schema_version: "2"
physics_engine: kinematic
robot:
  id: uyas
  name: Uyaş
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
`;

const TEST_MACHINE = createMachineRecord({
  machineName: "Uyaş",
  workspaceId: "ws-local",
  locationId: "loc-rd",
  archetype: "manipulator",
  primaryProjectId: "proj-uyas",
  existingMachines: {},
});

describe("ADR 0011 Phase A: Studio <-> IDE 2-Way Project Folder Sync", () => {
  it("reconciles fresh IDE folders by auto-pushing missing files and never silently overwrites differing existing files", () => {
    const freshSnap: ProjectFilesSnapshot = {
      schema_version: "1",
      enabled: true,
      project_dir_name: "uyas-app",
      files: {
        "robot.yaml": {
          name: "robot.yaml",
          exists: false,
          sha256: null,
          size_bytes: 0,
          mtime_ns: null,
          valid: false,
          error: null,
          content: null,
        },
        "environment.yaml": {
          name: "environment.yaml",
          exists: true,
          sha256: "sha-env-1",
          size_bytes: 120,
          mtime_ns: 100,
          valid: true,
          error: null,
          content: 'schema_version: "2"\nkind: hiyelx.working_environment\n',
        },
      },
    };

    const decisions = reconcileInitialProjectSnapshot(freshSnap, {
      "robot.yaml": SAMPLE_ROBOT_YAML,
      "environment.yaml": 'schema_version: "2"\nkind: hiyelx.working_environment\nworkpieces: []\n',
    });

    expect(decisions).toEqual([
      { kind: "push_to_ide", filename: "robot.yaml" },
      {
        kind: "conflict",
        conflict: {
          filename: "environment.yaml",
          diskContent: 'schema_version: "2"\nkind: hiyelx.working_environment\n',
          diskSha256: "sha-env-1",
          diskValid: true,
          diskError: null,
        },
      },
    ]);
  });

  it("suppresses echo loops via known sha256 and fails closed on invalid IDE YAML edits", () => {
    const snap: ProjectFilesSnapshot = {
      schema_version: "1",
      enabled: true,
      project_dir_name: "uyas-app",
      files: {
        "robot.yaml": {
          name: "robot.yaml",
          exists: true,
          sha256: "sha-same",
          size_bytes: 100,
          mtime_ns: 10,
          valid: true,
          error: null,
          content: SAMPLE_ROBOT_YAML,
        },
        "environment.yaml": {
          name: "environment.yaml",
          exists: true,
          sha256: "sha-broken",
          size_bytes: 12,
          mtime_ns: 20,
          valid: false,
          error: "bad yaml syntax",
          content: ":::",
        },
      },
    };

    const changes = diffIncomingDiskSnapshot(
      snap,
      { "robot.yaml": "sha-same", "environment.yaml": "sha-prev" },
      new Set(),
    );
    expect(changes).toEqual([
      { kind: "disk_invalid", filename: "environment.yaml", error: "bad yaml syntax" },
    ]);

    const updatedSnap: ProjectFilesSnapshot = {
      ...snap,
      files: {
        ...snap.files,
        "robot.yaml": {
          ...snap.files["robot.yaml"]!,
          sha256: "sha-ide-edit",
          content: SAMPLE_ROBOT_YAML.replace("Uyaş", "Uyaş Edited"),
        },
      },
    };
    const ideEdit = diffIncomingDiskSnapshot(
      updatedSnap,
      { "robot.yaml": "sha-same", "environment.yaml": "sha-broken" },
      new Set(),
    );
    expect(ideEdit).toEqual([
      {
        kind: "apply_from_ide",
        filename: "robot.yaml",
        sha256: "sha-ide-edit",
        content: SAMPLE_ROBOT_YAML.replace("Uyaş", "Uyaş Edited"),
      },
    ]);
  });

  it("validates GET and POST /api/v1/project/files through StudioApiClient", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      expect(url).toBe("http://127.0.0.1:8765/api/v1/project/files");
      if (init?.method === "POST") {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>;
        expect(body["action"]).toBe("write");
        expect(body["filename"]).toBe("robot.yaml");
        return new Response(
          JSON.stringify({
            schema_version: "1",
            enabled: true,
            project_dir_name: "uyas-app",
            files: {},
            written_file: {
              name: "robot.yaml",
              sha256: "abc123",
              size_bytes: 42,
              mtime_ns: 1000,
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(
        JSON.stringify({
          schema_version: "1",
          enabled: true,
          project_dir_name: "uyas-app",
          files: {},
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });

    const client = new StudioApiClient({
      origin: "http://127.0.0.1:8765",
      capability: "a".repeat(43),
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    const snap = await client.fetchProjectFiles();
    expect(snap.enabled).toBe(true);
    expect(snap.project_dir_name).toBe("uyas-app");

    const written = await client.writeProjectFile({
      filename: "robot.yaml",
      content: SAMPLE_ROBOT_YAML,
      expected_sha256: null,
      overwrite: true,
    });
    expect(written.written_file?.sha256).toBe("abc123");
  });

  it("renders 2-Way IDE Sync status, conflict resolution buttons, and 1-click Save to IDE folder in Connect", async () => {
    const parsed = validateRobotConfigYaml(SAMPLE_ROBOT_YAML);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const onResolve = vi.fn();
    const onWrite = vi
      .fn<
        (
          filename: string,
          content: string,
          overwrite?: boolean,
        ) => Promise<{ readonly ok: boolean; readonly conflict?: boolean; readonly error?: string }>
      >()
      .mockResolvedValueOnce({ ok: false, conflict: true, error: "Already exists" })
      .mockResolvedValueOnce({ ok: true });

    const syncState: ProjectFolderSyncState = {
      enabled: true,
      projectDirName: "uyas-app",
      status: "conflict",
      lastDirection: "studio_to_ide",
      lastSyncedFile: "robot.yaml",
      lastSyncedAt: "2026-12-27T18:30:00Z",
      conflicts: [
        {
          filename: "environment.yaml",
          diskContent: "schema_version: '2'\n",
          diskSha256: "sha-disk",
          diskValid: true,
          diskError: null,
        },
      ],
      diskErrors: {},
    };

    render(
      <PythonConnectPanel
        machine={TEST_MACHINE}
        robotConfig={parsed.config}
        robotYaml={SAMPLE_ROBOT_YAML}
        connectedOrigin="http://127.0.0.1:8765"
        projectSync={syncState}
        onResolveProjectConflict={onResolve}
        onWriteProjectFile={onWrite}
      />,
    );

    const syncCard = screen.getByLabelText("Local IDE project folder sync status");
    expect(syncCard).toHaveTextContent("2-Way IDE Sync Active");
    expect(syncCard).toHaveTextContent("uyas-app/");

    const conflictBox = within(syncCard).getByLabelText("Sync conflict for environment.yaml");
    fireEvent.click(within(conflictBox).getByRole("button", { name: "Load IDE → Studio" }));
    expect(onResolve).toHaveBeenCalledWith("environment.yaml", "load_from_ide");
    fireEvent.click(within(conflictBox).getByRole("button", { name: "Push Studio → IDE" }));
    expect(onResolve).toHaveBeenCalledWith("environment.yaml", "push_to_ide");

    // First click writes with overwrite=false; when conflict returned, button switches to Overwrite
    const saveBtn = screen.getByRole("button", {
      name: "Save pick_and_place.py to IDE folder",
    });
    fireEvent.click(saveBtn);
    await waitFor(() => {
      expect(saveBtn).toHaveTextContent("Overwrite pick_and_place.py");
    });
    expect(onWrite).toHaveBeenNthCalledWith(1, "pick_and_place.py", expect.any(String), false);

    // Second explicit click confirms overwrite=true
    fireEvent.click(saveBtn);
    await waitFor(() => {
      expect(screen.getByText(/Saved pick_and_place\.py directly to uyas-app\//)).toBeInTheDocument();
    });
    expect(onWrite).toHaveBeenNthCalledWith(2, "pick_and_place.py", expect.any(String), true);
  });
});
