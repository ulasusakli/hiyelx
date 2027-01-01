import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  StudioApiClient,
  type ProjectFilesSnapshot,
  type ProjectRunStatus,
} from "@hiyelx/api-client";
import { validateRobotConfigYaml } from "@hiyelx/config-engine";
import {
  buildKinematicChainFromRobotConfig,
  resolveChainArchetype,
  type MotionTaskStep,
} from "@hiyelx/kinematics-engine";
import { createMachineRecord } from "@hiyelx/workspace-engine";
import { PythonConnectPanel } from "../../features/configuration/PythonConnectPanel.tsx";
import {
  CodeEditorStage,
  CodeSidebar,
  type CodeFileId,
} from "../../features/configuration/CodeWorkspacePanel.tsx";
import { OperateRightDrawer } from "../../features/kinematics/OperateRightDrawer.tsx";
import {
  createBuiltinZeroPose,
  parsePosesYaml,
  serializePosesYaml,
  serializeSequenceToRouteYaml,
} from "../../features/kinematics/savedPoses.ts";
import { createDefaultSharedScene } from "../../features/simulation/sceneTypes.ts";
import {
  diffIncomingDiskSnapshot,
  reconcileHiyelxV3IntoRobotYaml,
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
        "poses.yaml": {
          name: "poses.yaml",
          exists: false,
          sha256: null,
          size_bytes: 0,
          mtime_ns: null,
          valid: false,
          error: null,
          content: null,
        },
        "hiyelx.yaml": {
          name: "hiyelx.yaml",
          exists: false,
          sha256: null,
          size_bytes: 0,
          mtime_ns: null,
          valid: false,
          error: null,
          content: null,
        },
      },
      routes: [],
      scenes: [],
    };

    const decisions = reconcileInitialProjectSnapshot(freshSnap, {
      "robot.yaml": SAMPLE_ROBOT_YAML,
      "environment.yaml": 'schema_version: "2"\nkind: hiyelx.working_environment\nworkpieces: []\n',
      "poses.yaml": 'schema_version: "1"\nkind: hiyelx.saved_poses\nposes: []\n',
      "hiyelx.yaml": 'schema_version: "3"\nparts: [{ id: main, role: main, components: [] }]\n',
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
      { kind: "push_to_ide", filename: "poses.yaml" },
      { kind: "push_to_ide", filename: "hiyelx.yaml" },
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
      routes: [],
      scenes: [],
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
      routes: [],
      scenes: [],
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
      expect(
        screen.getByText(/Saved pick_and_place\.py to your connected local workspace\./),
      ).toBeInTheDocument();
    });
    expect(onWrite).toHaveBeenNthCalledWith(2, "pick_and_place.py", expect.any(String), true);
  });
});

describe("ADR 0011 Phase B: poses.yaml, routes/*.yaml & Operate Project Scenes Runner", () => {
  it("round-trips poses.yaml and emits MotionRouteSpec-compatible routes/*.yaml", () => {
    const parsed = validateRobotConfigYaml(SAMPLE_ROBOT_YAML);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const chain = buildKinematicChainFromRobotConfig(parsed.config, null);
    expect(chain).not.toBeNull();
    if (!chain) return;
    const archetype = resolveChainArchetype(chain);

    const zero = createBuiltinZeroPose(chain, archetype);
    const customJoints = Object.fromEntries(chain.joints.map((j, i) => [j.name, i === 0 ? 20 : -10]));
    const yamlText = serializePosesYaml([
      zero,
      {
        slot: 2,
        name: "Pick Ready",
        builtin: false,
        jointsDeg: customJoints,
        gripperApertureM: 0.055,
        updatedBy: "studio",
      },
    ]);
    expect(yamlText).toContain("hiyelx.saved_poses");
    expect(yamlText).toContain("Pick Ready");

    const reparsed = parsePosesYaml(yamlText, chain, archetype);
    expect(reparsed.ok).toBe(true);
    if (!reparsed.ok) return;
    expect(reparsed.poses).toHaveLength(2);
    expect(reparsed.poses[1]?.name).toBe("Pick Ready");
    expect(reparsed.poses[1]?.jointsDeg[chain.joints[0]!.name]).toBeCloseTo(20, 2);

    const bad = parsePosesYaml('schema_version: "9"\nposes: []\n', chain, archetype);
    expect(bad.ok).toBe(false);

    const step: MotionTaskStep = {
      id: "s1",
      name: "Approach",
      joints: Object.fromEntries(chain.joints.map((j) => [j.name, 0.25])),
      action: "move",
      gripperApertureM: 0.05,
      dwellS: 0.5,
      blendRadiusM: 0,
      speedScale: 0.7,
      space: "joint",
      targetObjectId: null,
    };
    const routeYaml = serializeSequenceToRouteYaml("Pick & Place", [step], {
      profile: "s_curve",
      maxSpeed: 0.68,
      targetFrame: "tool0",
    });
    expect(routeYaml).toContain("action: move_joints");
    expect(routeYaml).toContain("units: rad");
    expect(routeYaml).toContain("values:");
    expect(routeYaml).toContain("gripper_aperture_m: 0.0500");
    expect(routeYaml).toContain("action: wait");
    expect(routeYaml).toContain("duration_s: 0.50");
  });

  it("renders Project Scenes & Routes in Operate and triggers Run, Stop, Save to routes/, and + Scene", () => {
    const parsed = validateRobotConfigYaml(SAMPLE_ROBOT_YAML);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const chain = buildKinematicChainFromRobotConfig(parsed.config, null);
    expect(chain).not.toBeNull();
    if (!chain) return;

    const onRunScene = vi.fn();
    const onRunRoute = vi.fn();
    const onStopRun = vi.fn();
    const onSaveToRoutes = vi.fn();
    const onCreateStarter = vi.fn();

    const syncState: ProjectFolderSyncState = {
      enabled: true,
      projectDirName: "uyas-app",
      status: "synced",
      lastDirection: "studio_to_ide",
      lastSyncedFile: "poses.yaml",
      lastSyncedAt: "2026-12-27T22:00:00Z",
      conflicts: [],
      diskErrors: {},
      scenes: [
        {
          id: "scenes/demo_scene.py::home_and_wave",
          file: "scenes/demo_scene.py",
          symbol: "home_and_wave",
          name: "Home & Wave",
          description: "Waves gently and returns home.",
          kind: "scene_fn",
          line: 14,
          is_async: true,
          valid: true,
          error: null,
        },
      ],
      routes: [
        {
          path: "routes/pick-and-place.yaml",
          route_id: "pick-and-place",
          name: "Pick & Place",
          step_count: 3,
          profile: "s_curve",
          valid: true,
          error: null,
          sha256: "abc",
          mtime_ns: 100,
        },
      ],
    };

    const activeJoints = Object.fromEntries(chain.joints.map((j) => [j.name, 0]));
    const step0: MotionTaskStep = {
      id: "step-1",
      name: "Home",
      joints: activeJoints,
      action: "move",
      gripperApertureM: 0.06,
      dwellS: 0,
      blendRadiusM: 0,
      speedScale: 0.85,
      space: "joint",
      targetObjectId: null,
    };

    const { rerender } = render(
      <OperateRightDrawer
        activeTab="control"
        onChangeTab={vi.fn()}
        machineName="Uyaş"
        archetype="arm"
        chain={chain}
        isOnline
        connectedOrigin="http://127.0.0.1:8765"
        hostHealth={null}
        workspacePhysicsEngine="kinematic"
        liveExternalState={null}
        liveEvents={[]}
        liveWorldObjects={[]}
        safeStopped={false}
        activeJoints={activeJoints}
        activeApertureM={0.06}
        maxGripM={0.08}
        activeBasePose2D={{ x: 0, y: 0, theta: 0 }}
        activeTargetFrameId="tool0"
        liveTcpPose={{ x: 0.2, y: 0, z: 0.3 }}
        liveClearanceMm={45}
        targetPos={{ x: 0.2, y: 0, z: 0.3 }}
        orientationLocked={false}
        lastIkMeta={{ reachable: true, selfCollision: false, solveTimeMs: 0.1 }}
        steps={[step0]}
        selectedStepId="step-1"
        savedSequences={[]}
        activeSequenceId={null}
        sequenceName="Pick & Place"
        runName="pick-01"
        lastRecordedRun={null}
        workspacePlanTier="local"
        savedPoses={[createBuiltinZeroPose(chain, "arm")]}
        activePoseSlot={1}
        activeRoutineId={null}
        scene={createDefaultSharedScene(0.7)}
        praxisPrompt=""
        praxisResult={null}
        onChangeSequenceName={vi.fn()}
        onSaveSequence={vi.fn()}
        onLoadSequence={vi.fn()}
        onNewSequence={vi.fn()}
        onDeleteSequence={vi.fn()}
        onExportSequenceYaml={vi.fn()}
        projectSync={syncState}
        projectRunStatus={null}
        onSaveSequenceToProjectRoute={onSaveToRoutes}
        onCreateStarterProjectScene={onCreateStarter}
        onRunProjectRoute={onRunRoute}
        onRunProjectScene={onRunScene}
        onStopProjectRun={onStopRun}
        onAddPoseToSequence={vi.fn()}
        onToggleStepSpace={vi.fn()}
        onChangeRunName={vi.fn()}
        onChangePraxisPrompt={vi.fn()}
        onCompilePraxis={vi.fn()}
        onSendHome={vi.fn()}
        onResetScene={vi.fn()}
        onClearLiveEvents={vi.fn()}
        onGoToSavedPose={vi.fn()}
        onCreateSavedPose={() => ({ ok: true })}
        onUpdateSavedPose={vi.fn()}
        onDeleteSavedPose={vi.fn()}
        onSafeStop={vi.fn()}
        onJogJoint={vi.fn()}
        onChangeGripperAperture={vi.fn()}
        onSolveTargetPos={vi.fn()}
        onNudgeTarget={vi.fn()}
        onToggleOrientationLock={vi.fn()}
        onPlanAmrGoal2D={vi.fn()}
        onRunSmartRoutine={vi.fn()}
        onSelectStep={vi.fn()}
        onRecordStep={vi.fn()}
        onDeleteStep={vi.fn()}
        onResetProgram={vi.fn()}
        onPreviewSequence={vi.fn()}
        onRecordSequenceRun={vi.fn()}
      />,
    );

    const projectSection = screen.getByLabelText("Project Scenes and Routes");
    expect(projectSection).toHaveTextContent("Home & Wave");
    expect(projectSection).toHaveTextContent("Pick & Place");

    fireEvent.click(screen.getByRole("button", { name: "Save sequence to IDE routes folder" }));
    expect(onSaveToRoutes).toHaveBeenCalledTimes(1);

    fireEvent.click(within(projectSection).getByRole("button", { name: "Create starter scene in IDE project" }));
    expect(onCreateStarter).toHaveBeenCalledTimes(1);

    fireEvent.click(within(projectSection).getByRole("button", { name: "Run scene Home & Wave" }));
    expect(onRunScene).toHaveBeenCalledWith("scenes/demo_scene.py", "home_and_wave");

    fireEvent.click(within(projectSection).getByRole("button", { name: "Run route Pick & Place" }));
    expect(onRunRoute).toHaveBeenCalledWith("routes/pick-and-place.yaml");

    const runningStatus: ProjectRunStatus = {
      schema_version: "1",
      status: "running",
      kind: "scene",
      target_id: "scenes/demo_scene.py::home_and_wave",
      label: "Home & Wave",
      run_seq: 1,
      started_at_utc: "2026-12-27T22:01:00Z",
      ended_at_utc: null,
      duration_ms: null,
      error: null,
      output_tail: "HIYELX Scene 'Home & Wave' started...",
    };

    rerender(
      <OperateRightDrawer
        activeTab="control"
        onChangeTab={vi.fn()}
        machineName="Uyaş"
        archetype="arm"
        chain={chain}
        isOnline
        connectedOrigin="http://127.0.0.1:8765"
        hostHealth={null}
        workspacePhysicsEngine="kinematic"
        liveExternalState={null}
        liveEvents={[]}
        liveWorldObjects={[]}
        safeStopped={false}
        activeJoints={activeJoints}
        activeApertureM={0.06}
        maxGripM={0.08}
        activeBasePose2D={{ x: 0, y: 0, theta: 0 }}
        activeTargetFrameId="tool0"
        liveTcpPose={{ x: 0.2, y: 0, z: 0.3 }}
        liveClearanceMm={45}
        targetPos={{ x: 0.2, y: 0, z: 0.3 }}
        orientationLocked={false}
        lastIkMeta={{ reachable: true, selfCollision: false, solveTimeMs: 0.1 }}
        steps={[step0]}
        selectedStepId="step-1"
        savedSequences={[]}
        activeSequenceId={null}
        sequenceName="Pick & Place"
        runName="pick-01"
        lastRecordedRun={null}
        workspacePlanTier="local"
        savedPoses={[createBuiltinZeroPose(chain, "arm")]}
        activePoseSlot={1}
        activeRoutineId={null}
        scene={createDefaultSharedScene(0.7)}
        praxisPrompt=""
        praxisResult={null}
        onChangeSequenceName={vi.fn()}
        onSaveSequence={vi.fn()}
        onLoadSequence={vi.fn()}
        onNewSequence={vi.fn()}
        onDeleteSequence={vi.fn()}
        onExportSequenceYaml={vi.fn()}
        projectSync={syncState}
        projectRunStatus={runningStatus}
        onSaveSequenceToProjectRoute={onSaveToRoutes}
        onCreateStarterProjectScene={onCreateStarter}
        onRunProjectRoute={onRunRoute}
        onRunProjectScene={onRunScene}
        onStopProjectRun={onStopRun}
        onAddPoseToSequence={vi.fn()}
        onToggleStepSpace={vi.fn()}
        onChangeRunName={vi.fn()}
        onChangePraxisPrompt={vi.fn()}
        onCompilePraxis={vi.fn()}
        onSendHome={vi.fn()}
        onResetScene={vi.fn()}
        onClearLiveEvents={vi.fn()}
        onGoToSavedPose={vi.fn()}
        onCreateSavedPose={() => ({ ok: true })}
        onUpdateSavedPose={vi.fn()}
        onDeleteSavedPose={vi.fn()}
        onSafeStop={vi.fn()}
        onJogJoint={vi.fn()}
        onChangeGripperAperture={vi.fn()}
        onSolveTargetPos={vi.fn()}
        onNudgeTarget={vi.fn()}
        onToggleOrientationLock={vi.fn()}
        onPlanAmrGoal2D={vi.fn()}
        onRunSmartRoutine={vi.fn()}
        onSelectStep={vi.fn()}
        onRecordStep={vi.fn()}
        onDeleteStep={vi.fn()}
        onResetProgram={vi.fn()}
        onPreviewSequence={vi.fn()}
        onRecordSequenceRun={vi.fn()}
      />,
    );

    const statusBanner = screen.getByLabelText("Active project run status");
    expect(statusBanner).toHaveTextContent("HIYELX Scene 'Home & Wave' started...");
    fireEvent.click(within(statusBanner).getByRole("button", { name: "Stop active project run" }));
    expect(onStopRun).toHaveBeenCalledTimes(1);
  });

  it("keeps ONE single project root in Connect when synced, projects IDE hiyelx.yaml edits, and mirrors the IDE tree in Configure Code", async () => {
    const parsed = validateRobotConfigYaml(SAMPLE_ROBOT_YAML);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    // 1. Editing hiyelx.yaml v3 in IDE projects physics_engine & robot name back to robot.yaml cleanly.
    const editedV3 = `schema_version: "3"
backend: sim
physics_engine: mujoco
machine:
  id: uyas
  name: Uyaş IDE V3
parts:
  - id: main
    role: main
    host: 127.0.0.1
    components:
      - id: arm-1
        category: actuator
        model: sim.arm
        depends_on: []
        settings:
          arm-model: discobolus-a6
`;
    const projected = reconcileHiyelxV3IntoRobotYaml(editedV3, SAMPLE_ROBOT_YAML);
    expect(projected.ok).toBe(true);
    if (projected.ok) {
      expect(projected.robotYaml).toContain("physics_engine: mujoco");
      expect(projected.robotYaml).toContain("Uyaş IDE V3");
    }
    const invalidProjected = reconcileHiyelxV3IntoRobotYaml('schema_version: "1"\n', SAMPLE_ROBOT_YAML);
    expect(invalidProjected.ok).toBe(false);

    // 2. When synced to uyas-app/, Connect Step 2 stays IN-PLACE (no nested `uv init ... && cd ...`).
    const onWrite = vi.fn(async () => ({ ok: true as const }));
    const onRead = vi.fn(async (filename: string) => ({
      ok: true as const,
      content: `# live content of ${filename}\n`,
      sha256: "sha-123",
    }));

    const syncState: ProjectFolderSyncState = {
      enabled: true,
      projectDirName: "uyas-app",
      status: "synced",
      lastDirection: "studio_to_ide",
      lastSyncedFile: "hiyelx.yaml",
      lastSyncedAt: "2026-12-27T22:30:00Z",
      conflicts: [],
      diskErrors: {},
      scenes: [
        {
          id: "scenes/demo_scene.py::home_and_wave",
          file: "scenes/demo_scene.py",
          symbol: "home_and_wave",
          name: "Home & Wave",
          description: "Waves gently",
          kind: "scene_fn",
          line: 10,
          is_async: true,
          valid: true,
          error: null,
        },
      ],
      routes: [
        {
          path: "routes/pick-demo.yaml",
          route_id: "pick-demo",
          name: "Pick Demo",
          step_count: 2,
          profile: "s_curve",
          valid: true,
          error: null,
          sha256: "abc",
          mtime_ns: 100,
        },
      ],
    };

    render(
      <PythonConnectPanel
        machine={TEST_MACHINE}
        robotConfig={parsed.config}
        robotYaml={SAMPLE_ROBOT_YAML}
        connectedOrigin="http://127.0.0.1:8765"
        projectSync={syncState}
        onWriteProjectFile={onWrite}
      />,
    );

    const step2 = screen.getByLabelText("Step 2: Setup Python and IDE");
    expect(step2.textContent).not.toContain("uv init uyas-app");
    expect(step2.textContent).toContain("(test -f pyproject.toml || uv init --no-readme)");
    expect(step2.textContent).toContain('uv add "hiyelx @');
    expect(step2.textContent).toContain("hiyelx connect init .");
    expect(step2.textContent).toContain("Open your project folder directly in VS Code");
    expect(step2.textContent).not.toContain("Open uyas-app/ directly");
    // Without a live 43-char token, Download/Copy api-key.json stay disabled (never emit fake hx_local_ keys)
    expect(screen.getByRole("button", { name: "Download api-key.json" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Copy api-key.json" })).toBeDisabled();

    // Save starter script directly into scenes/ so Operate discovers it!
    fireEvent.click(
      screen.getByRole("button", { name: "Save pick_and_place.py to scenes folder" }),
    );
    await waitFor(() => {
      expect(onWrite).toHaveBeenCalledWith("scenes/pick_and_place.py", expect.any(String), false);
    });

    cleanup();

    // 3. Configure -> Code mirrors the real IDE root (`uyas-app/`), exposes poses.yaml + scenes/*.py + routes/*.yaml,
    //    and reads & writes live IDE files directly!
    let activeFile: CodeFileId = "robot_v2";
    let activeIdePath: string | null = "scenes/demo_scene.py";
    render(
      <div>
        <CodeSidebar
          machineSlug="uyas"
          activeFile={activeFile}
          onSelectFile={(id) => {
            activeFile = id;
          }}
          activeIdeFilePath={activeIdePath}
          onSelectIdeFile={(p) => {
            activeIdePath = p;
          }}
          projectSync={syncState}
          savedRobotYaml={SAMPLE_ROBOT_YAML}
          workingRobotYaml={SAMPLE_ROBOT_YAML}
          schemaValid
          dagValid
          diagnostics={[]}
        />
        <CodeEditorStage
          machineSlug="uyas"
          activeFile={activeFile}
          activeIdeFilePath={activeIdePath}
          projectSync={syncState}
          robotYaml={SAMPLE_ROBOT_YAML}
          savedRobotYaml={SAMPLE_ROBOT_YAML}
          graphYaml="nodes: []\n"
          environmentYaml='schema_version: "2"\nkind: hiyelx.working_environment\n'
          posesYaml='schema_version: "1"\nkind: hiyelx.saved_poses\nposes: []\n'
          compiledYamlV3={editedV3}
          compiledJsonV3="{}"
          pythonSdkCode="# sdk\n"
          schemaValid
          dagValid
          diagnosticCount={0}
          onYamlChange={vi.fn()}
          onReadProjectFile={onRead}
          onWriteProjectFile={onWrite}
          onRevertYaml={vi.fn()}
          onCopy={vi.fn()}
          copiedKey={null}
          onExport={vi.fn()}
          onOpenEnvironmentInBuilder={vi.fn()}
        />
      </div>,
    );

    const tree = screen.getByRole("tree", { name: "Machine file organization tree" });
    expect(tree).toHaveTextContent("uyas-app/");
    expect(tree).toHaveTextContent("IDE synced");
    expect(tree).toHaveTextContent("poses.yaml");
    expect(tree).toHaveTextContent("scenes/demo_scene.py");
    expect(tree).toHaveTextContent("routes/pick-demo.yaml");

    await waitFor(() => {
      const editor = screen.getByLabelText("IDE project file editor") as HTMLTextAreaElement;
      expect(editor.value).toBe("# live content of scenes/demo_scene.py\n");
    });

    const editor = screen.getByLabelText("IDE project file editor") as HTMLTextAreaElement;
    fireEvent.change(editor, { target: { value: "# edited from Studio Code\n" } });
    fireEvent.click(screen.getByRole("button", { name: "Save to IDE" }));
    await waitFor(() => {
      expect(onWrite).toHaveBeenCalledWith(
        "scenes/demo_scene.py",
        "# edited from Studio Code\n",
        true,
      );
    });
  });
});
