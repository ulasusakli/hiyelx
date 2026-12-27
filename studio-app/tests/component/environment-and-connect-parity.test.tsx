import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { validateRobotConfigYaml } from "@hiyelx/config-engine";
import type { MachineFleetRecord } from "@hiyelx/workspace-engine";
import { PythonConnectPanel } from "../../features/configuration/PythonConnectPanel.tsx";
import {
  buildProjectInstallCommand,
  buildStudioHostCliCommand,
} from "../../features/shell/hostHealth.ts";
import { WorkingEnvironmentPanel } from "../../features/configuration/WorkingEnvironmentPanel.tsx";
import { KinematicsLabView } from "../../features/kinematics/KinematicsLabView.tsx";
import {
  HIYELX_ENVIRONMENT_TEMPLATES,
  type SharedSimulationScene,
} from "../../features/simulation/sceneTypes.ts";

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  vi.restoreAllMocks();
});

const TEST_ARM_YAML = `schema_version: "2"
robot:
  id: parity-discobolus-a6
  name: Discobolus Parity Arm
  version: "2.0.0"
backend: sim
physics_engine: kinematic
runtime:
  tick_rate_hz: 50
  log_level: INFO
  history_retention_days: 7
components:
  - id: arm-1
    category: actuator
    model: sim.arm
    depends_on: []
    settings:
      arm-model: discobolus-a6
  - id: gripper-1
    category: actuator
    model: sim.gripper
    depends_on: []
    settings:
      min_aperture_m: 0.0
      max_aperture_m: 0.08
`;

const TEST_MACHINE: MachineFleetRecord = {
  id: "mach-parity-01",
  name: "Discobolus Cell",
  slug: "discobolus-cell",
  archetype: "manipulator",
  projectId: "proj-parity-01",
  projectIds: ["proj-parity-01"],
  workspaceId: "ws-local",
  locationId: "loc-lab",
  rolloutTag: "dev",
  agentVersion: "2.0.0",
  offlineCachePolicy: "unlimited-local-first",
  activePartId: "part-main",
  parts: [],
  createdAt: "2026-12-27T00:00:00Z",
};

function makeInitialScene(): SharedSimulationScene {
  const tpl = HIYELX_ENVIRONMENT_TEMPLATES[0]!;
  return tpl.buildScene();
}

describe("Paket C + Paket D: Working Environment Auto-Sync, Operate Scene Manager & Connect Bundle Parity", () => {
  it("Working Environment Code tab defaults Auto-sync ON, opens offline Schema Docs, and splices valid position_m YAML snippets straight into onChangeScene", () => {
    const initialScene = makeInitialScene();
    const initialObstacles = initialScene.obstacles.length;
    const syncedScenes: SharedSimulationScene[] = [];

    render(
      <WorkingEnvironmentPanel
        scene={initialScene}
        activeRobotName="Discobolus A6"
        onChangeScene={(next) => {
          syncedScenes.push(next);
        }}
      />,
    );

    const studio = screen.getByLabelText("Working Environment Studio");
    expect(studio).toHaveTextContent("Environment as Code · Live Operate Sync");

    // Switch to Code · YAML v2 mode
    fireEvent.click(within(studio).getByRole("tab", { name: /Code · YAML v2/i }));

    // Auto-sync defaults ON
    const autoSyncCheckbox = within(studio).getByRole("checkbox", {
      name: /Auto-sync to Operate/i,
    });
    expect(autoSyncCheckbox).toBeChecked();

    // Built-in offline Schema Docs drawer opens without external navigation
    fireEvent.click(within(studio).getByRole("button", { name: /Schema Docs/i }));
    const docsDrawer = within(studio).getByLabelText("Working environment schema documentation");
    expect(docsDrawer).toHaveTextContent("workpieces[]");
    expect(docsDrawer).toHaveTextContent("obstacles[]");
    expect(docsDrawer).toHaveTextContent("zones[]");
    expect(docsDrawer).toHaveTextContent("conveyors[]");
    expect(docsDrawer).toHaveTextContent('await cell.load_environment("environment.yaml")');

    // Clicking Insert Obstacle snippet splices valid position_m YAML and auto-syncs immediately
    fireEvent.click(within(studio).getByRole("button", { name: "Insert Obstacle YAML snippet" }));
    const editor = within(studio).getByLabelText(
      "Working environment YAML editor",
    ) as HTMLTextAreaElement;
    expect(editor.value).toContain("id: guard_post");
    expect(editor.value).toContain("position_m: [0.18, -0.24, 0.08]");
    expect(syncedScenes.length).toBeGreaterThan(0);
    const latest = syncedScenes[syncedScenes.length - 1]!;
    expect(latest.obstacles.length).toBe(initialObstacles + 1);
    expect(latest.obstacles.some((o) => o.id === "guard_post")).toBe(true);
  });

  it("Operate Scene Components panel lists Working Environment items, filters by category, hides locally, deletes back to sharedScene, and links to Edit YAML", () => {
    const parsed = validateRobotConfigYaml(TEST_ARM_YAML);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    let currentScene = makeInitialScene();
    const updatedScenes: SharedSimulationScene[] = [];
    const openEnvSpy = vi.fn();

    const { rerender } = render(
      <KinematicsLabView
        initialTemplate="blank"
        machineId="mach-parity-scene"
        machineName="Discobolus Cell"
        robotConfig={parsed.config}
        robotYaml={TEST_ARM_YAML}
        sharedScene={currentScene}
        onChangeSharedScene={(next) => {
          currentScene = next;
          updatedScenes.push(next);
        }}
        onOpenBuilderEnvironment={openEnvSpy}
      />,
    );

    const manager = screen.getByLabelText("Operate scene environment manager");
    expect(manager).toHaveTextContent("Scene Components");

    const firstObstacle = currentScene.obstacles[0]!;
    expect(manager).toHaveTextContent(firstObstacle.label);

    // Toggle Hide -> marks component hidden without deleting from sharedScene
    const hideBtn = within(manager).getByRole("button", {
      name: `Hide scene component ${firstObstacle.label}`,
    });
    fireEvent.click(hideBtn);
    expect(updatedScenes).toHaveLength(0);
    expect(
      within(manager).getByRole("button", {
        name: `Show scene component ${firstObstacle.label}`,
      }),
    ).toBeInTheDocument();

    // Filter to Obstacles, then Delete obstacle -> propagates straight to onChangeSharedScene
    fireEvent.click(within(manager).getByRole("button", { name: /^Obst \(/ }));
    fireEvent.click(
      within(manager).getByRole("button", {
        name: `Delete scene component ${firstObstacle.label}`,
      }),
    );
    expect(updatedScenes).toHaveLength(1);
    expect(currentScene.obstacles.some((o) => o.id === firstObstacle.id)).toBe(false);

    // Rerender with updated sharedScene -> obstacle is gone from Operate Scene Manager
    rerender(
      <KinematicsLabView
        initialTemplate="blank"
        machineId="mach-parity-scene"
        machineName="Discobolus Cell"
        robotConfig={parsed.config}
        robotYaml={TEST_ARM_YAML}
        sharedScene={currentScene}
        onChangeSharedScene={(next) => {
          currentScene = next;
          updatedScenes.push(next);
        }}
        onOpenBuilderEnvironment={openEnvSpy}
      />,
    );
    expect(
      within(screen.getByLabelText("Operate scene environment manager")).queryByText(
        firstObstacle.label,
      ),
    ).not.toBeInTheDocument();

    // Edit YAML button navigates directly back to Configure -> Working Environment
    fireEvent.click(
      within(screen.getByLabelText("Operate scene environment manager")).getByRole("button", {
        name: "Edit environment YAML in Configure",
      }),
    );
    expect(openEnvSpy).toHaveBeenCalledTimes(1);
  });

  it("Connect tab chains hiyelx connect init across GitHub/Local/PyPI, exports environment.yaml + pyproject.toml + robot.yaml bundle, and includes cell.load_environment in scripts", () => {
    const parsed = validateRobotConfigYaml(TEST_ARM_YAML);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const scene = makeInitialScene();
    const statusMessages: string[] = [];

    // Stub URL.createObjectURL / revokeObjectURL & anchor click so downloads stay quiet in jsdom
    const createUrlMock = vi.fn(() => "blob:hiyelx-test");
    const revokeUrlMock = vi.fn();
    Object.defineProperty(URL, "createObjectURL", { value: createUrlMock, configurable: true });
    Object.defineProperty(URL, "revokeObjectURL", { value: revokeUrlMock, configurable: true });
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    render(
      <PythonConnectPanel
        machine={TEST_MACHINE}
        robotConfig={parsed.config}
        robotYaml={TEST_ARM_YAML}
        environmentScene={scene}
        connectedOrigin={null}
        onStatusMessage={(msg) => statusMessages.push(msg)}
      />,
    );

    const step2 = screen.getByLabelText("Step 2: Setup Python and IDE");
    const sourceTabs = within(step2).getByRole("tablist", { name: "SDK install source" });

    // 1. GitHub (default) chains connect init --install-source github
    expect(step2).toHaveTextContent("git+https://github.com/ulasusakli/hiyelx.git");
    expect(step2).toHaveTextContent("--install-source github --overwrite");

    // 2. Local switches to editable + --install-source local --local-path /path/to/hiyelx
    fireEvent.click(within(sourceTabs).getByRole("tab", { name: "Local" }));
    expect(step2).toHaveTextContent("uv add --editable /path/to/hiyelx");
    expect(step2).toHaveTextContent("--install-source local --local-path /path/to/hiyelx");

    // 3. PyPI switches to uv add hiyelx + --install-source pypi
    fireEvent.click(within(sourceTabs).getByRole("tab", { name: "PyPI" }));
    expect(step2).toHaveTextContent("uv add hiyelx");
    expect(step2).toHaveTextContent("--install-source pypi --overwrite");

    // 4. Unified Workspace Project Bundle downloads (environment.yaml, pyproject.toml, robot.yaml)
    const bundle = within(step2).getByLabelText("Download workspace project bundle");
    fireEvent.click(within(bundle).getByRole("button", { name: "Download environment.yaml" }));
    fireEvent.click(within(bundle).getByRole("button", { name: "Download pyproject.toml" }));
    fireEvent.click(within(bundle).getByRole("button", { name: "Download robot.yaml" }));
    expect(createUrlMock).toHaveBeenCalledTimes(3);
    expect(statusMessages).toContain("Downloaded active Working Environment (environment.yaml).");
    expect(statusMessages).toContain("Downloaded pyproject.toml (pypi).");
    expect(statusMessages).toContain("Downloaded active robot.yaml.");

    // 5. All 3 unified HIYELX v2.0 starter scripts use cell.load_environment("environment.yaml") & copyable run CLI
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    const scriptPreview = screen.getByLabelText("Python connect script preview");
    expect(scriptPreview).toHaveTextContent('await cell.load_environment("environment.yaml")');
    fireEvent.click(screen.getByRole("button", { name: "Copy run command" }));
    expect(writeText).toHaveBeenCalledWith("uv run python pick_and_place.py");

    const recipeTabs = screen.getByRole("tablist", { name: "Python starter script recipes" });
    fireEvent.click(within(recipeTabs).getByRole("tab", { name: /Quickstart CLI/i }));
    const cliPreview = screen.getByLabelText("Python connect script preview");
    expect(cliPreview).toHaveTextContent('await cell.load_environment("environment.yaml")');
    expect(cliPreview).toHaveTextContent("class QuickstartScenesProgram(HiyelxProgram):");
    fireEvent.click(screen.getByRole("button", { name: "Copy run command" }));
    expect(writeText).toHaveBeenCalledWith("uv run python discobolus_cell.py wave");
  });

  it("includes Step 1a project install + Zero-Install StudioHost launcher and automatically injects --allow-origin for hosted cloud deployments", () => {
    // 1. Hosted cloud origins (Vercel / app.hiyelx.com) automatically receive --allow-origin
    expect(
      buildStudioHostCliCommand({ hostedOrigin: "https://hiyelx.vercel.app" }),
    ).toBe(
      "uv run hiyelx studio --web --port 8765 --allow-origin https://hiyelx.vercel.app --write-credentials api-key.json",
    );
    expect(
      buildStudioHostCliCommand({
        hostedOrigin: "https://hiyelx.vercel.app",
        launchMode: "zero_install",
        installSource: "github",
      }),
    ).toBe(
      'uvx --from "git+https://github.com/ulasusakli/hiyelx.git" hiyelx studio --web --port 8765 --allow-origin https://hiyelx.vercel.app --write-credentials api-key.json',
    );
    // Loopback stays clean with zero unnecessary --allow-origin flag
    expect(
      buildStudioHostCliCommand({ hostedOrigin: "http://127.0.0.1:8765" }),
    ).toBe("uv run hiyelx studio --web --port 8765 --write-credentials api-key.json");
    expect(buildProjectInstallCommand("github")).toContain(
      'uv add "hiyelx @ git+https://github.com/ulasusakli/hiyelx.git"',
    );

    // 2. Step 01 UI exposes Step 1a install + Step 1b Project venv / Zero-Install switcher
    const parsed = validateRobotConfigYaml(TEST_ARM_YAML);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    render(
      <PythonConnectPanel
        machine={TEST_MACHINE}
        robotConfig={parsed.config}
        robotYaml={TEST_ARM_YAML}
        connectedOrigin={null}
      />,
    );

    const step1 = screen.getByLabelText("Step 1: Connect StudioHost");
    // Step 01 stays single-path and uncluttered (no duplicate GitHub/Local/PyPI tabs inside Step 01)
    expect(within(step1).queryByRole("tablist", { name: "Step 1 install source" })).not.toBeInTheDocument();
    const launchPreview = within(step1).getByLabelText("StudioHost launch command preview");
    expect(launchPreview).toHaveTextContent(
      "uv run hiyelx studio --web --port 8765 --write-credentials api-key.json",
    );

    // Switching Step 01 to `No Install (uvx)` produces a directly runnable `uvx --from ...` command
    const modeTabs = within(step1).getByRole("tablist", { name: "StudioHost launch mode" });
    fireEvent.click(within(modeTabs).getByRole("tab", { name: "No Install (uvx)" }));
    expect(launchPreview).toHaveTextContent(
      'uvx --from "git+https://github.com/ulasusakli/hiyelx.git" hiyelx studio --web --port 8765 --write-credentials api-key.json',
    );
  });
});
