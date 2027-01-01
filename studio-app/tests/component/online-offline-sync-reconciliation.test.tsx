import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ProjectFilesSnapshot } from "@hiyelx/api-client";
import { StudioApp } from "../../apps/desktop/src/app/StudioApp.tsx";
import {
  computeComparableContentHash,
  extractRobotIdFromYaml,
  listOfflineModifiedSyncedFiles,
  loadProjectSyncBaseline,
  reconcileInitialProjectSnapshot,
  upsertProjectSyncBaselineFile,
} from "../../features/shell/projectFolderSync.ts";
import { useStudioUiStore } from "../../features/shell/uiStore.ts";
import { seedDemoWorkspaceInStorage } from "../helpers/seedDemoWorkspace.ts";

const BASE_ROBOT_YAML = `schema_version: "2"
physics_engine: kinematic
robot:
  id: deneme4
  name: deneme4
  version: "1.0.0"
runtime:
  tick_rate_hz: 50
  log_level: INFO
  history_retention_days: 14
components:
  - id: joint_1
    category: actuator
    model: sim.servo
    depends_on: []
    settings:
      min_angle_deg: -170
      max_angle_deg: 170
`;

const IDE_EDITED_ROBOT_YAML = BASE_ROBOT_YAML.replace("name: deneme4", "name: deneme4 IDE v2");
const STUDIO_EDITED_ROBOT_YAML = BASE_ROBOT_YAML.replace(
  "name: deneme4",
  "name: deneme4 Studio Offline",
);

const BASE_ENV_YAML = `schema_version: "2"
kind: hiyelx.working_environment
drop_zone_m: [-0.22, 0.14, 0.0]
zones: []
conveyors: []
workpieces: []
obstacles: []
`;

const IDE_EDITED_ENV_YAML = `schema_version: "2"
kind: hiyelx.working_environment
drop_zone_m: [0.3, 0.2, 0.0]
zones: []
conveyors: []
workpieces:
  - id: red-cube
    name: Red Cube
    shape: cube
    position_m: [0.24, 0.0, 0.04]
    size_m: 0.045
    mass_kg: 0.2
    color: "#ef4444"
    color_name: red
obstacles: []
`;

const BASE_POSES_YAML = 'schema_version: "1"\nkind: hiyelx.saved_poses\nposes: []\n';
const BASE_HIYELX_YAML =
  'schema_version: "3"\nbackend: sim\nparts:\n  - id: main\n    role: main\n    components: []\n';

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  useStudioUiStore.setState({
    activeView: "projects",
    activeProfile: "sim",
    selectedNodeId: null,
    activeEdgeKind: "dependency",
    commandPaletteOpen: false,
  });
});

function makeSnapshot(overrides: {
  readonly robotContent?: string;
  readonly robotSha?: string;
  readonly robotValid?: boolean;
  readonly envContent?: string;
  readonly envSha?: string;
  readonly posesContent?: string;
  readonly posesSha?: string;
  readonly hiyelxContent?: string;
  readonly hiyelxSha?: string;
  readonly projectDirName?: string;
}): ProjectFilesSnapshot {
  const mk = (name: string, content: string | undefined, sha: string | undefined, valid = true) =>
    content !== undefined
      ? {
          name,
          exists: true,
          sha256: sha ?? `sha-${name}`,
          size_bytes: content.length,
          mtime_ns: 1000,
          valid,
          error: valid ? null : `Invalid ${name}`,
          content,
        }
      : {
          name,
          exists: false,
          sha256: null,
          size_bytes: 0,
          mtime_ns: null,
          valid: false,
          error: null,
          content: null,
        };
  return {
    schema_version: "1",
    enabled: true,
    project_dir_name: overrides.projectDirName ?? "deneme4-app",
    files: {
      "robot.yaml": mk(
        "robot.yaml",
        overrides.robotContent,
        overrides.robotSha,
        overrides.robotValid ?? true,
      ),
      "environment.yaml": mk("environment.yaml", overrides.envContent, overrides.envSha, true),
      "poses.yaml": mk("poses.yaml", overrides.posesContent, overrides.posesSha, true),
      "hiyelx.yaml": mk("hiyelx.yaml", overrides.hiyelxContent, overrides.hiyelxSha, true),
    },
    routes: [],
    scenes: [],
  };
}

describe("3-Way Online / Offline Reconciliation Baseline (projectFolderSync)", () => {
  it("auto-pulls IDE-only offline changes, auto-pushes Studio-only offline changes, and flags true 2-sided conflicts without wiping", () => {
    // Establish persisted baseline from previous online session
    upsertProjectSyncBaselineFile("m-deneme4", "deneme4-app", "robot.yaml", "sha-robot-base", BASE_ROBOT_YAML);
    upsertProjectSyncBaselineFile("m-deneme4", "deneme4-app", "environment.yaml", "sha-env-base", BASE_ENV_YAML);
    upsertProjectSyncBaselineFile("m-deneme4", "deneme4-app", "poses.yaml", "sha-poses-base", BASE_POSES_YAML);
    upsertProjectSyncBaselineFile("m-deneme4", "deneme4-app", "hiyelx.yaml", "sha-v3-base", BASE_HIYELX_YAML);

    const baseline = loadProjectSyncBaseline("m-deneme4", "deneme4-app");
    expect(baseline).not.toBeNull();

    // Case 1: Only IDE edited robot.yaml & environment.yaml while offline; Studio unchanged
    const ideOnlySnap = makeSnapshot({
      robotContent: IDE_EDITED_ROBOT_YAML,
      robotSha: "sha-robot-ide-v2",
      envContent: IDE_EDITED_ENV_YAML,
      envSha: "sha-env-ide-v2",
      posesContent: BASE_POSES_YAML,
      posesSha: "sha-poses-base",
      hiyelxContent: BASE_HIYELX_YAML,
      hiyelxSha: "sha-v3-base",
    });

    const ideOnlyDecisions = reconcileInitialProjectSnapshot(
      ideOnlySnap,
      {
        "robot.yaml": BASE_ROBOT_YAML,
        "environment.yaml": BASE_ENV_YAML,
        "poses.yaml": BASE_POSES_YAML,
        "hiyelx.yaml": BASE_HIYELX_YAML,
      },
      baseline,
    );
    expect(ideOnlyDecisions).toEqual([
      {
        kind: "pull_from_ide",
        filename: "robot.yaml",
        content: IDE_EDITED_ROBOT_YAML,
        sha256: "sha-robot-ide-v2",
        reason: "ide_changed_offline",
      },
      {
        kind: "pull_from_ide",
        filename: "environment.yaml",
        content: IDE_EDITED_ENV_YAML,
        sha256: "sha-env-ide-v2",
        reason: "ide_changed_offline",
      },
      { kind: "in_sync", filename: "poses.yaml", sha256: "sha-poses-base" },
      { kind: "in_sync", filename: "hiyelx.yaml", sha256: "sha-v3-base" },
    ]);

    // Case 2: Only Studio edited robot.yaml while offline; IDE unchanged
    const studioOnlySnap = makeSnapshot({
      robotContent: BASE_ROBOT_YAML,
      robotSha: "sha-robot-base",
      envContent: BASE_ENV_YAML,
      envSha: "sha-env-base",
      posesContent: BASE_POSES_YAML,
      posesSha: "sha-poses-base",
      hiyelxContent: BASE_HIYELX_YAML,
      hiyelxSha: "sha-v3-base",
    });
    const offlineChanged = listOfflineModifiedSyncedFiles(baseline, {
      "robot.yaml": STUDIO_EDITED_ROBOT_YAML,
      "environment.yaml": BASE_ENV_YAML,
      "poses.yaml": BASE_POSES_YAML,
    });
    expect(offlineChanged).toEqual(["robot.yaml"]);

    const studioOnlyDecisions = reconcileInitialProjectSnapshot(
      studioOnlySnap,
      {
        "robot.yaml": STUDIO_EDITED_ROBOT_YAML,
        "environment.yaml": BASE_ENV_YAML,
        "poses.yaml": BASE_POSES_YAML,
        "hiyelx.yaml": BASE_HIYELX_YAML,
      },
      baseline,
    );
    expect(studioOnlyDecisions[0]).toEqual({
      kind: "push_to_ide",
      filename: "robot.yaml",
      expectedSha256: "sha-robot-base",
      reason: "studio_changed_offline",
    });

    // Case 3: BOTH IDE and Studio modified robot.yaml offline -> fail-closed 3-way conflict
    const bothSnap = makeSnapshot({
      robotContent: IDE_EDITED_ROBOT_YAML,
      robotSha: "sha-robot-ide-v2",
      envContent: BASE_ENV_YAML,
      envSha: "sha-env-base",
      posesContent: BASE_POSES_YAML,
      posesSha: "sha-poses-base",
      hiyelxContent: BASE_HIYELX_YAML,
      hiyelxSha: "sha-v3-base",
    });
    const bothDecisions = reconcileInitialProjectSnapshot(
      bothSnap,
      {
        "robot.yaml": STUDIO_EDITED_ROBOT_YAML,
        "environment.yaml": BASE_ENV_YAML,
        "poses.yaml": BASE_POSES_YAML,
        "hiyelx.yaml": BASE_HIYELX_YAML,
      },
      baseline,
    );
    expect(bothDecisions[0]).toEqual({
      kind: "conflict",
      conflict: {
        filename: "robot.yaml",
        diskContent: IDE_EDITED_ROBOT_YAML,
        diskSha256: "sha-robot-ide-v2",
        diskValid: true,
        diskError: null,
        reason: "both_modified",
      },
    });
  });

  it("extracts robot.id / machine.id for wrong-folder mismatch guards and normalizes CRLF hashes", () => {
    expect(extractRobotIdFromYaml(BASE_ROBOT_YAML)).toBe("deneme4");
    expect(extractRobotIdFromYaml('schema_version: "3"\nmachine:\n  id: kartal-7r\nparts: []\n')).toBe(
      "kartal-7r",
    );
    expect(extractRobotIdFromYaml(":::bad")).toBeNull();
    expect(computeComparableContentHash("a: 1\r\nb: 2\r\n")).toBe(
      computeComparableContentHash("a: 1\nb: 2\n"),
    );
  });
});

describe("End-to-End StudioApp Online/Offline Reconnect Without Wiping Work", () => {
  it("never overwrites existing IDE files on first reconnect, surfaces Global Reconciliation Bar across views, persists Load IDE -> Studio, and gates sync_config until reconciled", async () => {
    seedDemoWorkspaceInStorage();

    const writtenPayloads: Array<Record<string, unknown>> = [];
    const machineCommands: Array<Record<string, unknown>> = [];

    const existingIdeRobot = `schema_version: "2"
physics_engine: kinematic
robot:
  id: discobolus-cell-01
  name: Discobolus IDE Custom
  version: "2.1.0"
  design_ref: community/hiyelx/discobolus-a6@1.0.0
runtime:
  tick_rate_hz: 50
  log_level: INFO
  history_retention_days: 14
components:
  - id: joint_1
    category: actuator
    model: sim.servo
    depends_on: []
    settings:
      min_angle_deg: -170
      max_angle_deg: 170
      max_torque_nm: 33
`;

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/api/v1/meta")) {
        return new Response(
          JSON.stringify({
            schema_version: "1",
            host_version: "1",
            app_version: "2.0.0",
            ready: true,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.endsWith("/api/v1/sessions")) {
        return new Response(JSON.stringify({ schema_version: "1", sessions: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.endsWith("/api/v1/simulation/capabilities")) {
        return new Response(JSON.stringify({ schema_version: "1", engines: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.endsWith("/api/v1/history/runs")) {
        return new Response(JSON.stringify({ schema_version: "1", runs: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.endsWith("/api/v1/project/run")) {
        return new Response(
          JSON.stringify({
            schema_version: "1",
            status: "idle",
            kind: null,
            target_id: null,
            label: null,
            run_seq: 0,
            started_at_utc: null,
            ended_at_utc: null,
            duration_ms: null,
            error: null,
            output_tail: "",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.endsWith("/api/v1/machine/state")) {
        return new Response(
          JSON.stringify({
            schema_version: "1",
            machine_id: "discobolus-cell-01",
            machine_name: "Discobolus IDE Custom",
            revision: 1,
            command_revision: 0,
            resources: [],
            joint_names: ["joint_1"],
            joint_positions_rad: { joint_1: 0 },
            joint_positions_deg: { joint_1: 0 },
            gripper_apertures_m: {},
            safe_stopped: false,
            last_source: "studio",
            last_command: null,
            updated_at_utc: new Date().toISOString(),
            world_objects: [],
            named_poses: [],
            recorded_run_count: 0,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.endsWith("/api/v1/machine/command") && init?.method === "POST") {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>;
        machineCommands.push(body);
        return new Response(
          JSON.stringify({
            schema_version: "1",
            machine_id: "discobolus-cell-01",
            machine_name: "Discobolus IDE Custom",
            revision: 2,
            command_revision: 1,
            resources: [],
            joint_names: ["joint_1"],
            joint_positions_rad: { joint_1: 0 },
            joint_positions_deg: { joint_1: 0 },
            gripper_apertures_m: {},
            safe_stopped: false,
            last_source: "studio",
            last_command: String(body.action ?? "sync_config"),
            updated_at_utc: new Date().toISOString(),
            world_objects: [],
            named_poses: [],
            recorded_run_count: 0,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.endsWith("/api/v1/project/files")) {
        if (init?.method === "POST") {
          const body = JSON.parse(String(init.body)) as Record<string, unknown>;
          writtenPayloads.push(body);
          return new Response(
            JSON.stringify({
              ...makeSnapshot({
                robotContent: existingIdeRobot,
                robotSha: "sha-ide-existing",
                envContent: IDE_EDITED_ENV_YAML,
                envSha: "sha-env-existing",
                posesContent: BASE_POSES_YAML,
                posesSha: "sha-poses-existing",
                projectDirName: "discobolus-app",
              }),
              written_file: {
                name: String(body.filename ?? ""),
                sha256: "sha-written-new",
                size_bytes: String(body.content ?? "").length,
                mtime_ns: 2000,
              },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response(
          JSON.stringify(
            makeSnapshot({
              robotContent: existingIdeRobot,
              robotSha: "sha-ide-existing",
              envContent: IDE_EDITED_ENV_YAML,
              envSha: "sha-env-existing",
              posesContent: BASE_POSES_YAML,
              posesSha: "sha-poses-existing",
              projectDirName: "discobolus-app",
            }),
          ),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(JSON.stringify({ error: "not_found" }), { status: 404 });
    });

    vi.stubGlobal("fetch", fetchMock);

    render(<StudioApp />);
    fireEvent.click(screen.getByRole("button", { name: "HIYELX Discobolus A6 · Cell #01" }));

    // Attach existing IDE folder from header OFFLINE -> ONLINE popover while staying on Configure!
    fireEvent.click(screen.getByRole("button", { name: "Toggle machine connection status" }));
    const launchInput = screen.getByLabelText("StudioHost launch URL");
    fireEvent.change(launchInput, {
      target: { value: `http://127.0.0.1:8765/app/#capability=${"a".repeat(43)}` },
    });
    fireEvent.click(screen.getByRole("button", { name: "Attach" }));

    // Global reconciliation banner appears immediately even though we are NOT in Connect tab!
    const reconBar = await screen.findByRole("region", {
      name: "Global IDE project sync reconciliation",
    });
    expect(reconBar).toHaveTextContent("discobolus-app/");
    expect(reconBar).toHaveTextContent("robot.yaml");
    expect(reconBar).toHaveTextContent("environment.yaml");

    // Existing IDE robot.yaml & environment.yaml were NEVER overwritten automatically!
    const overwrittenRobot = writtenPayloads.find((p) => p.filename === "robot.yaml");
    const overwrittenEnv = writtenPayloads.find((p) => p.filename === "environment.yaml");
    expect(overwrittenRobot).toBeUndefined();
    expect(overwrittenEnv).toBeUndefined();

    // Click "Load All IDE → Studio" -> pulls IDE files cleanly into Studio & clears conflicts!
    fireEvent.click(within(reconBar).getByRole("button", { name: "Load All IDE → Studio" }));
    await waitFor(() => {
      expect(
        screen.queryByRole("region", { name: "Global IDE project sync reconciliation" }),
      ).not.toBeInTheDocument();
    });

    // Verify Configure -> Code reflects IDE's robot.yaml (and persisted cleanly to baseline!)
    fireEvent.click(screen.getByRole("tab", { name: "Code" }));
    const robotEditor = screen.getByLabelText("robot.yaml editor") as HTMLTextAreaElement;
    expect(robotEditor.value).toContain("Discobolus IDE Custom");
    expect(robotEditor.value).toContain("max_torque_nm: 33");

    // Verify persisted 3-way baseline was recorded so future offline/online transitions auto-reconcile!
    const persistedKeys = Object.keys(window.localStorage).filter((k) =>
      k.startsWith("hiyelx.projectSyncBaseline.v1."),
    );
    expect(persistedKeys.length).toBeGreaterThanOrEqual(1);
    const savedBaseline = JSON.parse(window.localStorage.getItem(persistedKeys[0]!) ?? "{}") as {
      files?: Record<string, { diskSha256?: string }>;
    };
    expect(savedBaseline.files?.["robot.yaml"]?.diskSha256).toBe("sha-ide-existing");
    expect(savedBaseline.files?.["environment.yaml"]?.diskSha256).toBe("sha-env-existing");

    // Ensure StudioHost sync_config was called cleanly with the host bridge
    expect(machineCommands.some((c) => c.action === "sync_config")).toBe(true);
  });

  it("auto-pulls IDE offline edits on reconnect AND auto-pushes Studio offline edits with CAS expected_sha256 without conflict prompts", async () => {
    seedDemoWorkspaceInStorage();

    // Stateful simulated IDE folder on disk
    let diskRobot = "";
    let diskRobotSha = "sha-robot-1";
    let diskEnv = "";
    let diskEnvSha = "sha-env-1";
    let diskPoses = "";
    let diskPosesSha = "sha-poses-1";
    let diskHiyelx = "";
    let diskHiyelxSha = "sha-v3-1";
    let writeSeq = 1;
    const writeHistory: Array<{ readonly filename: string; readonly expectedSha: unknown; readonly content: string }> = [];

    const makeLiveSnap = () =>
      makeSnapshot({
        ...(diskRobot ? { robotContent: diskRobot, robotSha: diskRobotSha } : {}),
        ...(diskEnv ? { envContent: diskEnv, envSha: diskEnvSha } : {}),
        ...(diskPoses ? { posesContent: diskPoses, posesSha: diskPosesSha } : {}),
        ...(diskHiyelx ? { hiyelxContent: diskHiyelx, hiyelxSha: diskHiyelxSha } : {}),
        projectDirName: "discobolus-live",
      });

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/api/v1/meta")) {
        return new Response(
          JSON.stringify({
            schema_version: "1",
            host_version: "1",
            app_version: "2.0.0",
            ready: true,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.endsWith("/api/v1/sessions")) {
        return new Response(JSON.stringify({ schema_version: "1", sessions: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.endsWith("/api/v1/simulation/capabilities")) {
        return new Response(JSON.stringify({ schema_version: "1", engines: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.endsWith("/api/v1/history/runs")) {
        return new Response(JSON.stringify({ schema_version: "1", runs: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.endsWith("/api/v1/project/run")) {
        return new Response(
          JSON.stringify({
            schema_version: "1",
            status: "idle",
            kind: null,
            target_id: null,
            label: null,
            run_seq: 0,
            started_at_utc: null,
            ended_at_utc: null,
            duration_ms: null,
            error: null,
            output_tail: "",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.endsWith("/api/v1/machine/state")) {
        return new Response(
          JSON.stringify({
            schema_version: "1",
            machine_id: "discobolus-cell-01",
            machine_name: "HIYELX Discobolus A6",
            revision: 1,
            command_revision: 0,
            resources: [],
            joint_names: ["joint_1"],
            joint_positions_rad: { joint_1: 0 },
            joint_positions_deg: { joint_1: 0 },
            gripper_apertures_m: {},
            safe_stopped: false,
            last_source: "studio",
            last_command: null,
            updated_at_utc: new Date().toISOString(),
            world_objects: [],
            named_poses: [],
            recorded_run_count: 0,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.endsWith("/api/v1/machine/command")) {
        return new Response(
          JSON.stringify({
            schema_version: "1",
            machine_id: "discobolus-cell-01",
            machine_name: "HIYELX Discobolus A6",
            revision: 2,
            command_revision: 1,
            resources: [],
            joint_names: ["joint_1"],
            joint_positions_rad: { joint_1: 0 },
            joint_positions_deg: { joint_1: 0 },
            gripper_apertures_m: {},
            safe_stopped: false,
            last_source: "studio",
            last_command: "sync_config",
            updated_at_utc: new Date().toISOString(),
            world_objects: [],
            named_poses: [],
            recorded_run_count: 0,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.endsWith("/api/v1/project/files")) {
        if (init?.method === "POST") {
          const body = JSON.parse(String(init.body)) as Record<string, unknown>;
          const fname = String(body.filename ?? "");
          const content = String(body.content ?? "");
          writeHistory.push({
            filename: fname,
            expectedSha: body.expected_sha256,
            content,
          });
          writeSeq += 1;
          const nextSha = `sha-${fname}-${writeSeq}`;
          if (fname === "robot.yaml") {
            diskRobot = content;
            diskRobotSha = nextSha;
          } else if (fname === "environment.yaml") {
            diskEnv = content;
            diskEnvSha = nextSha;
          } else if (fname === "poses.yaml") {
            diskPoses = content;
            diskPosesSha = nextSha;
          } else if (fname === "hiyelx.yaml") {
            diskHiyelx = content;
            diskHiyelxSha = nextSha;
          }
          return new Response(
            JSON.stringify({
              ...makeLiveSnap(),
              written_file: {
                name: fname,
                sha256: nextSha,
                size_bytes: content.length,
                mtime_ns: writeSeq * 1000,
              },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response(JSON.stringify(makeLiveSnap()), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ error: "not_found" }), { status: 404 });
    });

    vi.stubGlobal("fetch", fetchMock);

    render(<StudioApp />);
    fireEvent.click(screen.getByRole("button", { name: "HIYELX Discobolus A6 · Cell #01" }));

    // 1. Initial Online Connect to empty IDE folder -> populates disk & establishes baseline
    fireEvent.click(screen.getByRole("button", { name: "Toggle machine connection status" }));
    fireEvent.change(screen.getByLabelText("StudioHost launch URL"), {
      target: { value: `http://127.0.0.1:8765/app/#capability=${"b".repeat(43)}` },
    });
    fireEvent.click(screen.getByRole("button", { name: "Attach" }));

    await waitFor(() => {
      expect(diskRobot.length).toBeGreaterThan(20);
    });

    // Disconnect (go OFFLINE)
    fireEvent.click(screen.getByRole("button", { name: "Disconnect" }));

    // 2. While OFFLINE, developer edits robot.yaml in IDE (Studio untouched!)
    diskRobot = `${diskRobot}\n# edited-in-ide-offline\n`;
    diskRobotSha = "sha-robot-ide-offline-edit";

    // Reconnect ONLINE -> Studio auto-pulls IDE edit WITHOUT showing conflict banner!
    fireEvent.click(screen.getByRole("button", { name: "Reconnect" }));
    await waitFor(() => {
      expect(screen.getByLabelText("Workspace save notification")).toHaveTextContent(
        /Pulled IDE updates → Studio \(robot\.yaml\)/,
      );
    });
    expect(
      screen.queryByRole("region", { name: "Global IDE project sync reconciliation" }),
    ).not.toBeInTheDocument();

    // Open Configure -> Code and confirm IDE's offline edit is live in robot.yaml!
    fireEvent.click(screen.getByRole("tab", { name: "Code" }));
    const robotEditor = screen.getByLabelText("robot.yaml editor") as HTMLTextAreaElement;
    expect(robotEditor.value).toContain("# edited-in-ide-offline");

    // 3. Go OFFLINE again, edit robot.yaml offline inside Studio, save via Cmd+S
    // (Status popover is already open from clicking Reconnect; open it only if collapsed)
    const statusToggle = screen.getByRole("button", { name: "Toggle machine connection status" });
    if (statusToggle.getAttribute("aria-expanded") !== "true") {
      fireEvent.click(statusToggle);
    }
    fireEvent.click(screen.getByRole("button", { name: "Disconnect" }));

    fireEvent.change(robotEditor, {
      target: { value: `${robotEditor.value}# edited-in-studio-offline\n` },
    });
    fireEvent.keyDown(robotEditor, { key: "s", metaKey: true });

    // Popover shows tracked offline edit pending sync!
    expect(screen.getByLabelText("Offline edits pending IDE sync")).toHaveTextContent(
      /1 offline edit tracked for discobolus-live\//,
    );

    // Reconnect ONLINE -> Studio auto-pushes offline edit to IDE with CAS expected_sha256!
    const writesBeforeReconnect = writeHistory.length;
    fireEvent.click(screen.getByRole("button", { name: "Reconnect" }));

    await waitFor(() => {
      expect(diskRobot).toContain("# edited-in-studio-offline");
    });
    const pushedRobotWrite = writeHistory
      .slice(writesBeforeReconnect)
      .find((w) => w.filename === "robot.yaml");
    expect(pushedRobotWrite).toBeDefined();
    expect(pushedRobotWrite?.expectedSha).toBe("sha-robot-ide-offline-edit");
  });
});
