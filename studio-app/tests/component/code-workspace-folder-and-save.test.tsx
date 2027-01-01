import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { validateRobotConfigYaml } from "@hiyelx/config-engine";
import { StudioApp } from "../../apps/desktop/src/app/StudioApp.tsx";
import {
  CodeEditorStage,
  CodeSidebar,
  type CodeFileId,
} from "../../features/configuration/CodeWorkspacePanel.tsx";
import {
  buildNewRouteTemplate,
  buildNewSceneTemplate,
  buildProjectApplyBundleScript,
  normalizeWorkspaceFilePath,
  validateRouteYamlContent,
} from "../../features/configuration/projectWorkspaceFiles.ts";
import type { ProjectFolderSyncState } from "../../features/shell/projectFolderSync.ts";
import { useStudioUiStore } from "../../features/shell/uiStore.ts";
import { seedDemoWorkspaceInStorage } from "../helpers/seedDemoWorkspace.ts";

const SAMPLE_ROBOT_YAML = `schema_version: "2"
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
  - id: gripper_1
    category: actuator
    model: sim.gripper
    depends_on:
      - joint_1
    settings:
      max_aperture_m: 0.08
`;

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  seedDemoWorkspaceInStorage();
});

afterEach(() => {
  cleanup();
  useStudioUiStore.setState({
    activeView: "projects",
    activeProfile: "sim",
    selectedNodeId: null,
    activeEdgeKind: "dependency",
    commandPaletteOpen: false,
  });
});

describe("HIYELX Unified Code Workspace Helpers (projectWorkspaceFiles)", () => {
  it("normalizes routes/*.yaml and scenes/*.py names and fails closed on traversal or reserved root names", () => {
    expect(normalizeWorkspaceFilePath("route", "kartal_sort")).toEqual({
      ok: true,
      slug: "kartal_sort",
      path: "routes/kartal_sort.yaml",
    });
    expect(normalizeWorkspaceFilePath("route", "routes/pick-cell.yml")).toEqual({
      ok: true,
      slug: "pick-cell",
      path: "routes/pick-cell.yaml",
    });
    expect(normalizeWorkspaceFilePath("scene", "scenes/kartal_cell.py")).toEqual({
      ok: true,
      slug: "kartal_cell",
      path: "scenes/kartal_cell.py",
    });

    // Fail-closed rejections: traversal, nested paths, reserved root manifests
    expect(normalizeWorkspaceFilePath("route", "../escape").ok).toBe(false);
    expect(normalizeWorkspaceFilePath("route", "sub/nested").ok).toBe(false);
    expect(normalizeWorkspaceFilePath("route", "hiyelx").ok).toBe(false);
    expect(normalizeWorkspaceFilePath("route", "robot.yaml").ok).toBe(false);
    expect(normalizeWorkspaceFilePath("scene", "api-key").ok).toBe(false);
    expect(normalizeWorkspaceFilePath("scene", "   ").ok).toBe(false);
  });

  it("scaffolds MotionRouteSpec v1 routes and validates strictly (extra keys & invalid actions rejected)", () => {
    const parsed = validateRobotConfigYaml(SAMPLE_ROBOT_YAML);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const routeYaml = buildNewRouteTemplate("kartal_sort", parsed.config);
    expect(routeYaml).toContain('schema_version: "1"');
    expect(routeYaml).toContain("route_id: kartal_sort");
    expect(routeYaml).toContain("joint_1:");
    expect(validateRouteYamlContent(routeYaml)).toEqual({ ok: true });

    // Reject unknown top-level key (mirrors Pydantic extra="forbid")
    const extraKey = validateRouteYamlContent(`${routeYaml}\nunexpected_field: true\n`);
    expect(extraKey.ok).toBe(false);

    // Reject wrong schema_version
    const wrongVer = validateRouteYamlContent(routeYaml.replace('schema_version: "1"', 'schema_version: "2"'));
    expect(wrongVer.ok).toBe(false);

    // Reject empty steps or invalid action
    const badAction = validateRouteYamlContent(`schema_version: "1"
route_id: bad
name: Bad
steps:
  - name: Nope
    action: teleport_robot
`);
    expect(badAction.ok).toBe(false);
  });

  it("scaffolds discoverable HiyelxProgram scenes and a safe project apply bundle script", () => {
    const parsed = validateRobotConfigYaml(SAMPLE_ROBOT_YAML);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const scenePy = buildNewSceneTemplate("kartal_cell", "deneme4", parsed.config);
    expect(scenePy).toContain("class KartalCellProgram(HiyelxProgram):");
    expect(scenePy).toContain("await cell.gripper.open()");
    expect(scenePy).toContain('ENV_FILE = PROJECT_ROOT / "environment.yaml"');

    const bundle = buildProjectApplyBundleScript({
      rootName: "deneme4",
      files: {
        "robot.yaml": SAMPLE_ROBOT_YAML,
        "routes/kartal_sort.yaml": buildNewRouteTemplate("kartal_sort", parsed.config),
        "scenes/kartal_cell.py": `${scenePy}\n# triple quote guard: '''safe'''\n`,
        "api-key.json": '{"key":"must-never-be-bundled"}',
        "../outside.txt": "must-never-escape",
      },
    });
    expect(bundle).toContain("robot.yaml");
    expect(bundle).toContain("routes/kartal_sort.yaml");
    expect(bundle).toContain("scenes/kartal_cell.py");
    expect(bundle).not.toContain("must-never-be-bundled");
    expect(bundle).not.toContain("must-never-escape");
    expect(bundle).toContain("\\u0027\\u0027\\u0027safe\\u0027\\u0027\\u0027");
  });
});

describe("Configure -> Code Unified Folder Tree & Web App Cmd+S / Ctrl+S", () => {
  it("exposes routes/ and scenes/ folders offline, separates hiyelx.yaml under Generated, creates files, and saves via Cmd+S / Ctrl+S", async () => {
    render(<StudioApp />);

    // Open active machine -> Configure -> Code
    fireEvent.click(screen.getByRole("button", { name: "HIYELX Discobolus A6 · Cell #01" }));
    fireEvent.click(screen.getByRole("tab", { name: "Code" }));

    const tree = screen.getByRole("tree", { name: "Machine file organization tree" });
    expect(tree).toHaveTextContent("Source · Editable");
    expect(tree).toHaveTextContent("routes/");
    expect(tree).toHaveTextContent("scenes/");
    expect(tree).toHaveTextContent("Generated · Read-Only");
    expect(tree).toHaveTextContent("v3 · auto");

    // 1. Edit robot.yaml and save via Cmd+S inside editor textarea
    const robotEditor = screen.getByLabelText("robot.yaml editor") as HTMLTextAreaElement;
    fireEvent.change(robotEditor, {
      target: { value: `${robotEditor.value}\n# saved via cmd+s\n` },
    });
    expect(screen.getByRole("button", { name: "Save robot.yaml" })).not.toBeDisabled();

    const saveEvent = new KeyboardEvent("keydown", {
      key: "s",
      metaKey: true,
      bubbles: true,
      cancelable: true,
    });
    robotEditor.dispatchEvent(saveEvent);
    expect(saveEvent.defaultPrevented).toBe(true);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Saved" })).toBeDisabled();
    });
    expect(screen.getByLabelText("Code editor save feedback")).toHaveTextContent(
      /Saved robot\.yaml/,
    );

    // 2. Edit robot.yaml again and press Ctrl+S OUTSIDE the textarea (document-level shortcut)
    fireEvent.change(robotEditor, {
      target: { value: `${robotEditor.value}# saved via document ctrl+s\n` },
    });
    expect(screen.getByRole("button", { name: "Save robot.yaml" })).not.toBeDisabled();

    const docCtrlS = new KeyboardEvent("keydown", {
      key: "s",
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    document.body.dispatchEvent(docCtrlS);
    expect(docCtrlS.defaultPrevented).toBe(true);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Saved" })).toBeDisabled();
    });

    // 3. Create routes/kartal_sort.yaml directly in Configure -> Code (offline, before IDE sync)
    fireEvent.click(within(tree).getByRole("button", { name: "New route file" }));
    const routeNameInput = screen.getByLabelText("New route file name");

    // Reserved name `hiyelx` fails closed with explicit guidance
    fireEvent.change(routeNameInput, { target: { value: "hiyelx" } });
    fireEvent.click(within(tree).getByRole("button", { name: "Add" }));
    expect(screen.getByRole("alert")).toHaveTextContent(/reserved/i);

    // Valid name `kartal_sort` creates routes/kartal_sort.yaml and opens it in editor
    fireEvent.change(routeNameInput, { target: { value: "kartal_sort" } });
    fireEvent.click(within(tree).getByRole("button", { name: "Add" }));

    await waitFor(() => {
      expect(tree).toHaveTextContent("routes/kartal_sort.yaml");
    });

    const routeEditor = screen.getByLabelText("IDE project file editor") as HTMLTextAreaElement;
    expect(routeEditor.value).toContain("route_id: kartal_sort");

    // Invalid route YAML fails closed on Cmd+S
    fireEvent.change(routeEditor, { target: { value: 'schema_version: "99"\nsteps: []\n' } });
    const badRouteSave = new KeyboardEvent("keydown", {
      key: "s",
      metaKey: true,
      bubbles: true,
      cancelable: true,
    });
    routeEditor.dispatchEvent(badRouteSave);
    expect(badRouteSave.defaultPrevented).toBe(true);
    expect(screen.getByRole("alert")).toHaveTextContent(/schema_version must be "1"/);

    // Valid route YAML saves cleanly on Ctrl+S
    fireEvent.change(routeEditor, {
      target: {
        value: `schema_version: "1"
route_id: kartal_sort
name: "Kartal Sort Updated"
profile: toppra
max_speed: 0.65
steps:
  - name: "Zero"
    action: zero
`,
      },
    });
    const goodRouteSave = new KeyboardEvent("keydown", {
      key: "s",
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    routeEditor.dispatchEvent(goodRouteSave);
    expect(goodRouteSave.defaultPrevented).toBe(true);

    await waitFor(() => {
      expect(screen.getByLabelText("Code editor save feedback")).toHaveTextContent(
        /Saved routes\/kartal_sort\.yaml/,
      );
    });

    // 4. Create scenes/kartal_cell.py directly in Configure -> Code and save via Cmd+S
    fireEvent.click(within(tree).getByRole("button", { name: "New scene file" }));
    const sceneNameInput = screen.getByLabelText("New scene file name");
    fireEvent.change(sceneNameInput, { target: { value: "kartal_cell" } });
    fireEvent.keyDown(sceneNameInput, { key: "Enter" });

    await waitFor(() => {
      expect(tree).toHaveTextContent("scenes/kartal_cell.py");
    });

    const sceneEditor = screen.getByLabelText("IDE project file editor") as HTMLTextAreaElement;
    expect(sceneEditor.value).toContain("class KartalCellProgram(HiyelxProgram):");
    fireEvent.change(sceneEditor, { target: { value: `${sceneEditor.value}\n# verified\n` } });
    fireEvent.keyDown(sceneEditor, { key: "s", metaKey: true });
    await waitFor(() => {
      expect(screen.getByLabelText("Code editor save feedback")).toHaveTextContent(
        /Saved scenes\/kartal_cell\.py/,
      );
    });
  });

  it("supports global Cmd+S in Builder (outside Code view) and 1-click Sync All -> IDE when connected", async () => {
    // Part A: Sync All -> IDE button + Cmd+S save in IDE-synced CodeSidebar & CodeEditorStage
    const onSyncAll = vi.fn(async () => ({
      ok: true,
      syncedCount: 5,
      message: "Synced 5 project files to deneme4-app/.",
    }));
    const onSaveRobot = vi.fn(async () => ({
      ok: true,
      message: "Saved & synced robot.yaml → deneme4-app/ (⌘S)",
    }));

    const syncedState: ProjectFolderSyncState = {
      enabled: true,
      projectDirName: "deneme4-app",
      status: "synced",
      lastDirection: "studio_to_ide",
      lastSyncedFile: "robot.yaml",
      lastSyncedAt: "2027-01-01T12:00:00Z",
      conflicts: [],
      diskErrors: {},
      routes: [],
      scenes: [],
    };

    const activeFile: CodeFileId = "robot_v2";
    render(
      <div>
        <CodeSidebar
          machineSlug="deneme4"
          activeFile={activeFile}
          onSelectFile={vi.fn()}
          projectSync={syncedState}
          onSyncAllToIde={onSyncAll}
          savedRobotYaml={SAMPLE_ROBOT_YAML}
          workingRobotYaml={`${SAMPLE_ROBOT_YAML}\n# edit\n`}
          schemaValid
          dagValid
          diagnostics={[]}
        />
        <CodeEditorStage
          machineSlug="deneme4"
          activeFile={activeFile}
          projectSync={syncedState}
          robotYaml={`${SAMPLE_ROBOT_YAML}\n# edit\n`}
          savedRobotYaml={SAMPLE_ROBOT_YAML}
          graphYaml="nodes: []\n"
          environmentYaml='schema_version: "2"\nkind: hiyelx.working_environment\n'
          compiledYamlV3='schema_version: "3"\nparts: [{ id: main, role: main, components: [] }]\n'
          compiledJsonV3="{}"
          pythonSdkCode="# sdk\n"
          schemaValid
          dagValid
          diagnosticCount={0}
          onYamlChange={vi.fn()}
          onSaveRobotYaml={onSaveRobot}
          onRevertYaml={vi.fn()}
          onCopy={vi.fn()}
          copiedKey={null}
          onExport={vi.fn()}
          onOpenEnvironmentInBuilder={vi.fn()}
        />
      </div>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Sync all project files to IDE" }));
    await waitFor(() => {
      expect(onSyncAll).toHaveBeenCalledTimes(1);
    });
    expect(screen.getByText("Synced 5 project files to deneme4-app/.")).toBeInTheDocument();

    // Press Cmd+S in robot.yaml editor -> calls onSaveRobot exactly once
    const editor = screen.getByLabelText("robot.yaml editor");
    const evt = new KeyboardEvent("keydown", {
      key: "s",
      metaKey: true,
      bubbles: true,
      cancelable: true,
    });
    editor.dispatchEvent(evt);
    expect(evt.defaultPrevented).toBe(true);
    await waitFor(() => {
      expect(onSaveRobot).toHaveBeenCalledTimes(1);
    });

    cleanup();

    // Part B: Global Cmd+S in Builder mode inside full StudioApp prevents browser save dialog
    render(<StudioApp />);
    fireEvent.click(screen.getByRole("button", { name: "HIYELX Discobolus A6 · Cell #01" }));
    const globalCmdS = new KeyboardEvent("keydown", {
      key: "s",
      metaKey: true,
      bubbles: true,
      cancelable: true,
    });
    window.dispatchEvent(globalCmdS);
    expect(globalCmdS.defaultPrevented).toBe(true);
    await waitFor(() => {
      expect(screen.getByLabelText("Workspace save notification")).toHaveTextContent(/⌘S/);
    });
  });
});
