import { useMemo, useState } from "react";
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileJson2,
  FolderCode,
  Link2,
  MonitorPlay,
  Play,
  RefreshCw,
  ShieldAlert,
  Terminal,
  Unplug,
  Wifi,
  WifiOff,
  Zap,
} from "lucide-react";
import type { LiveMachineCommandPayload, StudioApiClient } from "@hiyelx/api-client";
import { HighlightedCodeView } from "@hiyelx/code-editor";
import type { PhysicsEngine, RobotConfig } from "@hiyelx/config-engine";
import { resolveMachineFrameTree } from "@hiyelx/kinematics-engine";
import { studioButtonClass, StudioTabBar } from "@hiyelx/ui";
import type { MachineFleetRecord } from "@hiyelx/workspace-engine";
import {
  buildStudioHostCliCommand,
  detectHostedStudioOrigin,
  resolveEffectiveHostState,
  type HostConnectionHealth,
  type StudioHostLaunchMode,
} from "../shell/hostHealth.ts";
import type {
  ProjectFolderSyncState,
  SyncedProjectFilename,
} from "../shell/projectFolderSync.ts";
import {
  evaluateDynamicWorld,
  getSceneZones,
  serializeEnvironmentYaml,
  type SharedSimulationScene,
} from "../simulation/sceneTypes.ts";
import { formatSimulationHost, resolveHiyelxSimEngine } from "./simulationEngines.ts";
import { resolveFlagshipRobotLabel } from "./WorkingEnvironmentPanel.tsx";

interface PythonConnectPanelProps {
  readonly machine: MachineFleetRecord;
  readonly robotConfig: RobotConfig | null;
  readonly robotYaml?: string | null;
  readonly environmentScene?: SharedSimulationScene | null;
  readonly workspacePhysicsEngine?: PhysicsEngine;
  readonly connectedOrigin: string | null;
  readonly lastLaunchUrl?: string | null;
  readonly hostHealth?: HostConnectionHealth | null;
  readonly connectionError?: string | null;
  readonly apiClient?: StudioApiClient | null;
  readonly localApiKeyHint?: string | null;
  readonly projectSync?: ProjectFolderSyncState | null;
  readonly onResolveProjectConflict?: (
    filename: SyncedProjectFilename,
    resolution: "load_from_ide" | "push_to_ide",
  ) => void;
  readonly onWriteProjectFile?: (
    filename: string,
    content: string,
    overwrite?: boolean,
  ) => Promise<{ readonly ok: boolean; readonly conflict?: boolean; readonly error?: string }>;
  readonly onConnectLaunchUrl?: (url: string) => void;
  readonly onReconnectHost?: () => void;
  readonly onDisconnectLiveHost?: () => void;
  readonly onOpenTopology?: () => void;
  readonly onOpenOperate?: () => void;
  readonly onStatusMessage?: (message: string) => void;
}

type IdeId = "vscode" | "cursor" | "pycharm";
type InstallSource = "github" | "local" | "pypi";
type TemplateId = "hello_robot" | "primary_motion" | "quickstart";

interface MachinePingResponse {
  readonly status: "online" | "offline" | "error";
  readonly configValid?: boolean;
  readonly answeredAt: string;
  readonly latencyMs: number;
  readonly transport: string;
  readonly machine: string;
  readonly address: string;
  readonly resources: readonly string[];
  readonly frameTree: readonly string[];
  readonly liveBridgeRevision?: number;
  readonly safeStopReady: boolean;
  readonly error?: string;
}

interface ActionLogEntry {
  readonly id: string;
  readonly time: string;
  readonly label: string;
  readonly mode: "LIVE" | "ERROR";
  readonly detail: string;
  readonly pythonCall?: string;
}

interface StarterTemplateSpec {
  readonly id: TemplateId;
  readonly label: string;
  readonly filename: string;
  readonly goal: string;
  readonly runCommand: string;
  readonly expectedOutput: string;
  readonly code: string;
}

const IDE_GUIDES: Readonly<
  Record<
    IdeId,
    {
      readonly label: string;
      readonly shortcut: string;
      readonly steps: readonly string[];
    }
  >
> = {
  vscode: {
    label: "VS Code",
    shortcut: "Ctrl+` / ⌘`",
    steps: [
      "Open the new project folder with File → Open Folder…",
      "Select the local .venv interpreter (⌘⇧P → Python: Select Interpreter).",
      "Drop api-key.json beside your script and run it in the integrated terminal.",
    ],
  },
  cursor: {
    label: "Cursor",
    shortcut: "Ctrl+` / ⌘`",
    steps: [
      "Open the project folder in Cursor and open the terminal (Ctrl+` / ⌘`).",
      "Choose .venv in the bottom-right status bar or run directly with `uv run python`.",
      "Keep api-key.json in the project root — your scripts stream straight into Operate.",
    ],
  },
  pycharm: {
    label: "PyCharm",
    shortcut: "⌥F12 / Alt+F12",
    steps: [
      "Open the folder → Settings → Python Interpreter → Existing (.venv/bin/python).",
      "Save api-key.json in the project root (Run Configuration working directory).",
      "Run the downloaded .py file or execute `uv run python` in PyCharm Terminal.",
    ],
  },
};

const DEFAULT_ENVIRONMENT_YAML = `# HIYELX Machine Working Environment v2 (environment.yaml)
schema_version: "2"
kind: hiyelx.working_environment
drop_zone_m: [-0.22, 0.14, 0.0]
zones:
  - id: zone-place
    name: Green Place Zone
    kind: place
    shape: rect
    position_m: [-0.22, 0.14, 0.0]
    size_xyz_m: [0.16, 0.16, 0.014]
    yaw_deg: 0
    color: "#10b981"
    color_name: green
conveyors: []
workpieces:
  - id: blue-cube
    name: Blue Cube
    shape: cube
    position_m: [0.24, -0.12, 0.044]
    size_m: 0.044
    mass_kg: 0.25
    color: "#2563eb"
    color_name: blue
obstacles: []
`;

function buildConnectPyprojectToml(
  slug: string,
  machineName: string,
  installSource: InstallSource,
): string {
  const safeSlug =
    slug
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, "-")
      .replace(/^-+|-+$/g, "") || "hiyelx-machine-app";
  const safeDesc = machineName.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  if (installSource === "github") {
    return `[project]
name = "${safeSlug}-app"
version = "0.1.0"
description = "HIYELX local-first robotics project for ${safeDesc}"
requires-python = ">=3.12"
dependencies = [
    "hiyelx @ git+https://github.com/ulasusakli/hiyelx.git",
]
`;
  }
  if (installSource === "local") {
    return `[project]
name = "${safeSlug}-app"
version = "0.1.0"
description = "HIYELX local-first robotics project for ${safeDesc}"
requires-python = ">=3.12"
dependencies = [
    "hiyelx",
]

[tool.uv.sources]
hiyelx = { path = "/path/to/hiyelx", editable = true }
`;
  }
  return `[project]
name = "${safeSlug}-app"
version = "0.1.0"
description = "HIYELX local-first robotics project for ${safeDesc}"
requires-python = ">=3.12"
dependencies = [
    "hiyelx>=2.0.0",
]
`;
}

function downloadTextFile(filename: string, content: string, mime = "text/plain;charset=utf-8") {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Clean, 3-step foundational Connect workbench:
 * 1. Connect local StudioHost (`127.0.0.1`)
 * 2. Setup your IDE + download `api-key.json`
 * 3. Verify with Ping & run your first template movement, then watch live in Operate.
 */
function extractHostFromUrl(rawUrl: string): string {
  try {
    return new URL(rawUrl).host;
  } catch {
    return rawUrl.replace(/^https?:\/\//, "").split("/")[0] || "127.0.0.1";
  }
}

export function PythonConnectPanel({
  machine,
  robotConfig,
  robotYaml = null,
  environmentScene = null,
  workspacePhysicsEngine = "kinematic",
  connectedOrigin,
  lastLaunchUrl = null,
  hostHealth = null,
  connectionError = null,
  apiClient = null,
  localApiKeyHint = null,
  projectSync = null,
  onResolveProjectConflict,
  onWriteProjectFile,
  onConnectLaunchUrl,
  onReconnectHost,
  onDisconnectLiveHost,
  onOpenTopology,
  onOpenOperate,
  onStatusMessage,
}: PythonConnectPanelProps) {
  void onOpenTopology;
  const [selectedIde, setSelectedIde] = useState<IdeId>("vscode");
  const [installSource, setInstallSource] = useState<InstallSource>("github");
  const [hostLaunchMode, setHostLaunchMode] = useState<StudioHostLaunchMode>("installed");
  const [revealKey, setRevealKey] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [pinging, setPinging] = useState(false);
  const [runningAction, setRunningAction] = useState<string | null>(null);
  const [pingResponse, setPingResponse] = useState<MachinePingResponse | null>(null);
  const [actionLog, setActionLog] = useState<readonly ActionLogEntry[]>([]);
  const [launchUrlDraft, setLaunchUrlDraft] = useState("");
  const [activeTemplateId, setActiveTemplateId] = useState<TemplateId>("primary_motion");
  const [writeScriptFeedback, setWriteScriptFeedback] = useState<{
    readonly filename: string;
    readonly status: "saved" | "exists" | "error";
    readonly message: string;
  } | null>(null);
  const [writingToIde, setWritingToIde] = useState(false);
  const [progress, setProgress] = useState<{ ide: boolean; script: boolean }>({
    ide: false,
    script: false,
  });

  const hostState = resolveEffectiveHostState(connectedOrigin, hostHealth);
  const isOnline = hostState === "online";
  const isBusy = hostState === "connecting" || hostState === "reconnecting";
  const simEngine = resolveHiyelxSimEngine(workspacePhysicsEngine);
  const robotLabel = resolveFlagshipRobotLabel(robotConfig?.robot.design_ref);
  const reconnectHostLabel = lastLaunchUrl ? extractHostFromUrl(lastLaunchUrl) : null;

  const machineAddress =
    isOnline && connectedOrigin
      ? connectedOrigin
      : formatSimulationHost(machine.slug, "main");

  const resolvedLiveToken =
    isOnline ? (localApiKeyHint ?? apiClient?.getCapabilityToken() ?? null) : null;
  const activeApiKey = resolvedLiveToken;

  const components = useMemo(() => robotConfig?.components ?? [], [robotConfig]);
  const frameTree = useMemo(() => resolveMachineFrameTree(robotConfig), [robotConfig]);

  const frameLinks = useMemo(() => {
    if (frameTree.nodes.length === 0) return ["world (empty)"];
    return frameTree.nodes.map((n) => {
      const [x, y, z] = n.localTranslationMm;
      const parts: string[] = [];
      if (x !== 0) parts.push(`x=${x}mm`);
      if (y !== 0) parts.push(`y=${y}mm`);
      if (z !== 0) parts.push(`z=${z}mm`);
      return `${n.parentId} -> ${n.id}${parts.length > 0 ? ` (${parts.join(", ")})` : ""}`;
    });
  }, [frameTree.nodes]);

  const explicitArmComp = useMemo(
    () => components.find((c) => c.model === "sim.arm" || c.model.startsWith("arm.")),
    [components],
  );
  const hasArm = useMemo(
    () => Boolean(explicitArmComp || components.some((c) => c.model === "sim.servo")),
    [components, explicitArmComp],
  );
  const gripperComp = useMemo(
    () => components.find((c) => c.model === "sim.gripper" || c.model.includes("gripper")),
    [components],
  );
  const hasMobileBase = useMemo(
    () =>
      robotLabel === "Lagari R2" ||
      robotLabel === "Hera M6" ||
      machine.archetype === "mobile" ||
      components.some((c) => c.model === "sim.bldc"),
    [components, machine.archetype, robotLabel],
  );
  const isMobileManipulator = robotLabel === "Hera M6" || (hasMobileBase && hasArm);
  const isPureAmr = robotLabel === "Lagari R2" || (hasMobileBase && !hasArm);
  const isBimanual = robotLabel === "Laocoon B8";

  const hostedOrigin = useMemo(() => detectHostedStudioOrigin(), []);
  const studioHostCli = useMemo(
    () =>
      buildStudioHostCliCommand({
        launchMode: hostLaunchMode,
        installSource,
      }),
    [hostLaunchMode, installSource],
  );

  const scriptFilename = `${machine.slug.replace(/[^a-z0-9_]+/gi, "_").replace(/^_+|_+$/g, "") || "machine_cli"}.py`;
  const appDirName = `${machine.slug}-app`;
  const envSetupCommand = useMemo(() => {
    const safeMachineName = machine.name.replace(/"/g, '\\"');
    const initCmd =
      installSource === "local"
        ? `uv run hiyelx connect init . --machine-name "${safeMachineName}" --install-source local --local-path /path/to/hiyelx --overwrite`
        : `uv run hiyelx connect init . --machine-name "${safeMachineName}" --install-source ${installSource} --overwrite`;

    // When StudioHost is already bound to a local project directory, initialize/install in-place
    // (works even when Step 01 was started via zero-install `uvx` with no local `.venv` yet)
    // without creating a nested `<slug>-app/` subfolder.
    if (projectSync?.enabled) {
      if (installSource === "local") {
        return `(test -f pyproject.toml || uv init --no-readme) && uv add --editable /path/to/hiyelx && ${initCmd}`;
      }
      if (installSource === "pypi") {
        return `(test -f pyproject.toml || uv init --no-readme) && uv add hiyelx && ${initCmd}`;
      }
      return `(test -f pyproject.toml || uv init --no-readme) && uv add "hiyelx @ git+https://github.com/ulasusakli/hiyelx.git" && ${initCmd}`;
    }

    if (installSource === "local") {
      return `uv init ${appDirName} && cd ${appDirName} && uv add --editable /path/to/hiyelx && ${initCmd}`;
    }
    if (installSource === "pypi") {
      return `uv init ${appDirName} && cd ${appDirName} && uv add hiyelx && ${initCmd}`;
    }
    return `uv init ${appDirName} && cd ${appDirName} && uv add "hiyelx @ git+https://github.com/ulasusakli/hiyelx.git" && ${initCmd}`;
  }, [appDirName, installSource, machine.name, projectSync?.enabled]);

  const pyprojectTomlContent = useMemo(
    () => buildConnectPyprojectToml(machine.slug, machine.name, installSource),
    [installSource, machine.name, machine.slug],
  );

  const environmentYamlContent = useMemo(
    () => (environmentScene ? serializeEnvironmentYaml(environmentScene) : DEFAULT_ENVIRONMENT_YAML),
    [environmentScene],
  );

  const apiKeyJsonPreview = useMemo(
    () =>
      JSON.stringify(
        {
          address: isOnline && connectedOrigin ? connectedOrigin : "http://127.0.0.1:8765",
          key_id: "machine-default",
          key: activeApiKey
            ? revealKey
              ? activeApiKey
              : "<live-43-char-capability-token>"
            : "<attach-studio-host-in-step-01>",
        },
        null,
        2,
      ),
    [activeApiKey, connectedOrigin, isOnline, revealKey],
  );

  const apiKeyJsonForCopy = useMemo(
    () =>
      activeApiKey
        ? JSON.stringify(
            {
              address: isOnline && connectedOrigin ? connectedOrigin : "http://127.0.0.1:8765",
              key_id: "machine-default",
              key: activeApiKey,
            },
            null,
            2,
          )
        : "",
    [activeApiKey, connectedOrigin, isOnline],
  );

  // Calibrate starter templates dynamically from BOTH the selected robot and the active Working Environment
  const envCalibration = useMemo(() => {
    const round3 = (n: number) => Number(n.toFixed(3));
    const clampArmXY = (x: number, y: number, maxR: number): readonly [number, number] => {
      const r = Math.hypot(x, y);
      if (r <= maxR || r < 1e-6) return [round3(x), round3(y)];
      const s = (maxR * 0.82) / r;
      return [round3(x * s), round3(y * s)];
    };
    const safeColor = (hex: string | undefined, fallback: string) =>
      hex && /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : fallback;
    const toStepSlug = (raw: string, fallback: string) => {
      const slug = raw
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "");
      return slug || fallback;
    };

    const maxReachXY = robotLabel === "Kouros S5" ? 0.36 : isBimanual ? 0.42 : 0.48;
    const evaluated = environmentScene ? evaluateDynamicWorld(0, environmentScene) : null;
    const zones = environmentScene ? getSceneZones(environmentScene) : [];

    // Primary workpiece from the active Working Environment (fallback to archetype defaults)
    const primaryWp = evaluated?.workpieces[0] ?? null;
    const wpId = primaryWp?.spec.id ?? (isMobileManipulator ? "billet-blue" : "blue-cube");
    const wpName = primaryWp?.spec.name ?? (isMobileManipulator ? "Blue Billet" : "Blue Cube");
    const wpShape: "box" | "sphere" | "cylinder" =
      primaryWp?.spec.shape === "cylinder"
        ? "cylinder"
        : primaryWp?.spec.shape === "sphere"
          ? "sphere"
          : "box";
    const wpSize: readonly [number, number, number] = primaryWp?.spec.sizeXyz
      ? [
          round3(primaryWp.spec.sizeXyz[0]),
          round3(primaryWp.spec.sizeXyz[1]),
          round3(primaryWp.spec.sizeXyz[2]),
        ]
      : primaryWp
        ? [round3(primaryWp.spec.sizeM), round3(primaryWp.spec.sizeM), round3(primaryWp.spec.sizeM)]
        : isMobileManipulator
          ? [0.052, 0.052, 0.052]
          : [0.044, 0.044, 0.044];
    const wpColor = safeColor(primaryWp?.spec.color, "#2563eb");

    // Pick a clean, idiomatic Python constant name for the active workpiece
    const wpVarName = (() => {
      if (isMobileManipulator) return "BILLET";
      if (!primaryWp || primaryWp.spec.shape === "cube") return "CUBE";
      if (wpId.includes("carton")) return "CARTON";
      if (wpId.includes("pcb")) return "BOARD";
      if (wpShape === "cylinder") return "CYLINDER";
      if (wpShape === "sphere") return "TARGET";
      return "PART";
    })();
    const wpStepNoun = wpVarName.toLowerCase();

    const defaultPick: readonly [number, number, number] =
      robotLabel === "Kouros S5"
        ? [0.22, 0.1, 0.05]
        : isBimanual
          ? [0.26, 0.18, 0.262]
          : [0.26, -0.14, 0.142];
    const defaultPlace: readonly [number, number, number] =
      robotLabel === "Kouros S5"
        ? [-0.18, 0.12, 0.05]
        : isBimanual
          ? [0.24, 0.28, 0.262]
          : [-0.24, 0.14, 0.05];

    let pickPos: readonly [number, number, number] = defaultPick;
    if (primaryWp) {
      const [px, py] = clampArmXY(primaryWp.worldPos[0], primaryWp.worldPos[1], maxReachXY);
      const pz = round3(Math.max(0.05, Math.min(0.45, primaryWp.worldPos[2])));
      pickPos = [px, py, pz];
    }

    const placeZone =
      zones.find((z) => z.kind === "place") ??
      zones.find((z) => z.kind === "inspect") ??
      null;
    const placeZoneName = placeZone?.name ?? "Green Place Zone";
    const placeZoneColor = safeColor(placeZone?.color, "#10b981");

    let placePos: readonly [number, number, number] = defaultPlace;
    if (placeZone) {
      const [dx, dy] = clampArmXY(placeZone.position[0], placeZone.position[1], maxReachXY);
      const restingZ =
        placeZone.position[2] + (placeZone.sizeXyz[2] ?? 0.014) * 0.5 + wpSize[2] * 0.5;
      const dz = round3(Math.max(0.05, Math.min(0.45, restingZ)));
      placePos = [dx, dy, dz];
    } else if (environmentScene?.dropZone) {
      const [dx, dy] = clampArmXY(
        environmentScene.dropZone[0],
        environmentScene.dropZone[1],
        maxReachXY,
      );
      const dz = round3(Math.max(0.05, Math.min(0.45, environmentScene.dropZone[2] + wpSize[2] * 0.5)));
      placePos = [dx, dy, dz];
    }
    if (Math.hypot(placePos[0] - pickPos[0], placePos[1] - pickPos[1]) < 0.08) {
      placePos = [round3(-pickPos[0] || -0.22), round3(-pickPos[1] || 0.14), placePos[2]];
    }

    const approachDz = round3(isBimanual ? 0.12 : 0.14);

    // AMR waypoints derived directly from active Working Environment zones
    const amrZones = zones.filter((z) => z.kind === "waypoint" || z.kind === "place" || z.kind === "inspect");
    const amrRoute: Array<{
      readonly step: string;
      readonly name: string;
      readonly x: number;
      readonly y: number;
      readonly headingDeg: number;
    }> =
      amrZones.length > 0
        ? amrZones.slice(0, 4).map((z, idx, arr) => {
            const next = arr[(idx + 1) % arr.length];
            const headingDeg = next
              ? Math.round((Math.atan2(next.position[1] - z.position[1], next.position[0] - z.position[0]) * 180) / Math.PI)
              : 0;
            return {
              step: toStepSlug(z.name, `station-${idx + 1}`),
              name: z.name,
              x: round3(z.position[0]),
              y: round3(z.position[1]),
              headingDeg,
            };
          })
        : [
            { step: "station-a", name: "Station A", x: 0.85, y: 0.5, headingDeg: 0 },
            { step: "station-b", name: "Station B", x: 0.8, y: -0.55, headingDeg: -90 },
          ];
    if (!amrRoute.some((w) => Math.hypot(w.x, w.y) < 0.18)) {
      amrRoute.push({ step: "home-dock", name: "Home Dock", x: 0.0, y: 0.0, headingDeg: 0 });
    }

    // Mobile Manipulator docks derived from active Working Environment pick/place stations
    const pickZone = zones.find((z) => z.kind === "pick") ?? null;
    const rawMobPick = primaryWp
      ? primaryWp.worldPos
      : pickZone
        ? ([pickZone.position[0], pickZone.position[1], Math.max(0.36, pickZone.position[2] + 0.04)] as const)
        : ([0.82, 0.45, 0.42] as const);
    const rawMobPlace = placeZone
      ? ([placeZone.position[0], placeZone.position[1], Math.max(0.36, placeZone.position[2] + 0.04)] as const)
      : ([0.85, -0.45, 0.42] as const);
    const infeedDock = {
      x: round3(Math.max(-1.2, Math.min(1.2, rawMobPick[0] - 0.34))),
      y: round3(Math.max(-1.2, Math.min(1.2, rawMobPick[1]))),
      headingDeg: 0,
    };
    const placeDock = {
      x: round3(Math.max(-1.2, Math.min(1.2, rawMobPlace[0] - 0.34))),
      y: round3(Math.max(-1.2, Math.min(1.2, rawMobPlace[1]))),
      headingDeg: 0,
    };
    const mobPickWorld: readonly [number, number, number] = [
      round3(rawMobPick[0]),
      round3(rawMobPick[1]),
      round3(Math.max(0.16, rawMobPick[2])),
    ];
    const mobPlaceWorld: readonly [number, number, number] = [
      round3(rawMobPlace[0]),
      round3(rawMobPlace[1]),
      round3(Math.max(0.16, rawMobPlace[2])),
    ];

    const summary = isPureAmr
      ? `${amrRoute.length} Waypoints (${amrRoute.slice(0, 3).map((w) => w.name).join(" → ")})`
      : isMobileManipulator
        ? `${wpName} (${wpId}) · ${pickZone?.name ?? "Infeed"} → ${placeZoneName}`
        : `${wpName} (${wpId}) → ${placeZoneName}`;

    return {
      wpId,
      wpName,
      wpShape,
      wpSize,
      wpColor,
      wpVarName,
      wpStepNoun,
      pickPos,
      placePos,
      placeZoneName,
      placeZoneColor,
      approachDz,
      amrRoute,
      infeedDock,
      placeDock,
      mobPickWorld,
      mobPlaceWorld,
      summary,
    };
  }, [environmentScene, isBimanual, isMobileManipulator, isPureAmr, robotLabel]);

  // 3 unified HIYELX v2.0 starter templates (HiyelxProgram + RobotCell + MotionSpeed),
  // calibrated dynamically to both the active robot archetype and Working Environment.
  const templates = useMemo<readonly StarterTemplateSpec[]>(() => {
    const armId = explicitArmComp?.id ?? "arm-1";
    const gripperId = gripperComp?.id ?? "gripper-1";
    // Controllable target frames on StudioHost are `tool0`, an explicit `sim.arm` component,
    // or a tool mounted on that explicit `sim.arm` (servo-chain robots always target `tool0`).
    const targetFrameId = explicitArmComp
      ? gripperComp && gripperComp.frame?.parent === explicitArmComp.id
        ? gripperId
        : explicitArmComp.id
      : "tool0";

    const [pickX, pickY, pickZ] = envCalibration.pickPos;
    const [placeX, placeY, placeZ] = envCalibration.placePos;
    const [sizeX, sizeY, sizeZ] = envCalibration.wpSize;
    const approachDz = envCalibration.approachDz;

    const isFiveDof = robotLabel === "Kouros S5";
    const readyJointsTuple = isFiveDof ? "0.0, -35.0, 55.0, 35.0, 0.0" : "0.0, -30.0, 55.0, 0.0, 45.0, 0.0";
    const waveJointsTuple = isFiveDof ? "25.0, -40.0, 65.0, 40.0, 0.0" : "25.0, -40.0, 65.0, 0.0, 55.0, 0.0";

    const helloCode = isPureAmr
      ? `"""HIYELX v2.0 Handshake, Saved Poses & Inspection for ${machine.name}."""

from pathlib import Path

from hiyelx import HiyelxProgram, MotionSpeed, Pose2D, RobotCell

READY_DOCK = Pose2D(x=0.35, y=0.0, heading_deg=0.0)


class HelloRobotProgram(HiyelxProgram):
    name = "${machine.slug}-hello"
    default_speed = MotionSpeed.PRECISION
    base_id = "mobile-base"

    async def setup(self, cell: RobotCell) -> None:
        if Path("environment.yaml").is_file():
            await cell.load_environment("environment.yaml")

    async def run(self, cell: RobotCell) -> None:
        async with cell.step("inspect-machine"):
            state = await cell.state()
            print(f"Connected: {state.machine_name} (rev={state.revision})")
            print("Resources:", [r.id for r in state.resources])

        async with cell.step("manage-saved-poses"):
            await cell.add_pose("Ready", READY_DOCK)
            poses = await cell.poses.list()
            for pose in poses:
                print(f"  [{pose.slot}] {pose.name} -> {pose.base_pose_2d}")
            await cell.go_to_pose("Ready", speed=MotionSpeed.NOMINAL)
            await cell.dwell(0.3)
            await cell.go_to_pose("Zero", speed=MotionSpeed.PRECISION)

    async def teardown(self, cell: RobotCell) -> None:
        await cell.base.stop()


if __name__ == "__main__":
    raise SystemExit(HelloRobotProgram.execute())`
      : `"""HIYELX v2.0 Handshake, Saved Poses & Inspection for ${machine.name}."""

from pathlib import Path

from hiyelx import HiyelxProgram, JointPose, MotionSpeed, RobotCell

READY_POSE = JointPose.degrees(${readyJointsTuple})


class HelloRobotProgram(HiyelxProgram):
    name = "${machine.slug}-hello"
    default_speed = MotionSpeed.PRECISION
    arm_id = "${armId}"
    gripper_id = "${gripperId}"
    target_frame = "${targetFrameId}"

    async def setup(self, cell: RobotCell) -> None:
        if Path("environment.yaml").is_file():
            await cell.load_environment("environment.yaml")

    async def run(self, cell: RobotCell) -> None:
        async with cell.step("inspect-machine"):
            state = await cell.state()
            print(f"Connected: {state.machine_name} (rev={state.revision})")
            print("Resources:", [r.id for r in state.resources])
            print("Target frame:", cell.target_frame)

        async with cell.step("manage-saved-poses"):
            # Programmatically create/update a Saved Pose synced live to Studio Operate
            await cell.add_pose("Ready", READY_POSE)
            poses = await cell.poses.list()
            for pose in poses:
                print(f"  [{pose.slot}] {pose.name} -> {pose.joints_deg}")
            await cell.go_to_pose("Ready", speed=MotionSpeed.NOMINAL)
            await cell.dwell(0.35)
            await cell.go_to_pose("Zero", speed=MotionSpeed.PRECISION)

    async def teardown(self, cell: RobotCell) -> None:
        await cell.home(speed=MotionSpeed.PRECISION)


if __name__ == "__main__":
    raise SystemExit(HelloRobotProgram.execute())`;

    let primaryTemplate: StarterTemplateSpec;
    if (isPureAmr) {
      const routeRows = envCalibration.amrRoute
        .map(
          (wp) =>
            `    ("${wp.step}", Pose2D(x=${wp.x}, y=${wp.y}, heading_deg=${wp.headingDeg}.0)),`,
        )
        .join("\n");
      const firstTwo = envCalibration.amrRoute.slice(0, 2);
      primaryTemplate = {
        id: "primary_motion",
        label: "Navigation Patrol",
        filename: "navigate_patrol.py",
        goal: `Smoothly patrol ${envCalibration.summary} using Pose2D & MotionSpeed.`,
        runCommand: "uv run python navigate_patrol.py",
        expectedOutput:
          firstTwo.map((w) => `▶ ${w.step} → ✓ ${w.step} (2.60s)`).join("\n") +
          "\nProgram completed cleanly.",
        code: `"""HIYELX v2.0 Autonomous Patrol for ${machine.name} · ${envCalibration.summary}."""

from pathlib import Path

from hiyelx import HiyelxProgram, MotionSpeed, Pose2D, RobotCell

ROUTE: tuple[tuple[str, Pose2D], ...] = (
${routeRows}
)


class NavigationPatrolProgram(HiyelxProgram):
    name = "${machine.slug}-patrol"
    default_speed = MotionSpeed.NOMINAL
    base_id = "mobile-base"

    async def setup(self, cell: RobotCell) -> None:
        if Path("environment.yaml").is_file():
            await cell.load_environment("environment.yaml")

    async def run(self, cell: RobotCell) -> None:
        for step_name, waypoint in ROUTE:
            async with cell.step(step_name):
                await cell.drive_to(waypoint, speed=MotionSpeed.NOMINAL)
                await cell.dwell(0.35)

    async def teardown(self, cell: RobotCell) -> None:
        await cell.base.stop()


if __name__ == "__main__":
    raise SystemExit(NavigationPatrolProgram.execute())`,
      };
    } else if (isMobileManipulator) {
      const [mpX, mpY, mpZ] = envCalibration.mobPickWorld;
      const [mdX, mdY, mdZ] = envCalibration.mobPlaceWorld;
      const shapeArg = envCalibration.wpShape !== "box" ? `, shape="${envCalibration.wpShape}"` : "";
      primaryTemplate = {
        id: "primary_motion",
        label: "Mobile Tending",
        filename: "mobile_tending.py",
        goal: `Drive to ${envCalibration.wpName} (${envCalibration.wpId}), grasp smoothly, and tend ${envCalibration.placeZoneName}.`,
        runCommand: "uv run python mobile_tending.py",
        expectedOutput:
          "▶ drive-to-infeed → ▶ grasp-billet → ▶ drive-to-drop → ▶ release-billet\nProgram completed cleanly.",
        code: `"""HIYELX v2.0 Mobile Tending for ${machine.name} · ${envCalibration.summary}."""

from pathlib import Path

from hiyelx import HiyelxProgram, MotionSpeed, Pose2D, Pose3D, RobotCell, Workpiece

INFEED_DOCK = Pose2D(x=${envCalibration.infeedDock.x}, y=${envCalibration.infeedDock.y}, heading_deg=${envCalibration.infeedDock.headingDeg}.0)
DROP_DOCK = Pose2D(x=${envCalibration.placeDock.x}, y=${envCalibration.placeDock.y}, heading_deg=${envCalibration.placeDock.headingDeg}.0)
REACH_POSE = Pose3D(x=0.28, y=0.0, z=0.34)
PICK_WORLD = Pose3D(x=${mpX}, y=${mpY}, z=${mpZ})
PLACE_WORLD = Pose3D(x=${mdX}, y=${mdY}, z=${mdZ})
BILLET = Workpiece(
    id="${envCalibration.wpId}",
    size_m=(${sizeX}, ${sizeY}, ${sizeZ}),
    color="${envCalibration.wpColor}"${shapeArg},
    label="${envCalibration.wpName}",
)


class MobileTendingProgram(HiyelxProgram):
    name = "${machine.slug}-tending"
    default_speed = MotionSpeed.NOMINAL
    arm_id = "${armId}"
    gripper_id = "${gripperId}"
    base_id = "mobile-base"
    target_frame = "${targetFrameId}"

    async def setup(self, cell: RobotCell) -> None:
        if Path("environment.yaml").is_file():
            await cell.load_environment("environment.yaml")
        await cell.spawn(BILLET, at=PICK_WORLD)
        await cell.open_gripper()

    async def run(self, cell: RobotCell) -> None:
        async with cell.step("drive-to-infeed"):
            await cell.drive_to(INFEED_DOCK, speed=MotionSpeed.NOMINAL)

        async with cell.step("grasp-billet"):
            await cell.move_to(REACH_POSE.above(0.10), speed=MotionSpeed.NOMINAL)
            await cell.move_to(REACH_POSE, speed=MotionSpeed.PRECISION)
            await cell.grasp(BILLET)
            await cell.dwell(0.25)
            await cell.go_to_pose("Zero", speed=MotionSpeed.NOMINAL)

        async with cell.step("drive-to-drop"):
            await cell.drive_to(DROP_DOCK, speed=MotionSpeed.NOMINAL)

        async with cell.step("release-billet"):
            await cell.move_to(REACH_POSE, speed=MotionSpeed.PRECISION)
            await cell.release(BILLET, at=PLACE_WORLD, color="${envCalibration.placeZoneColor}")
            await cell.dwell(0.25)
            await cell.move_to(REACH_POSE.above(0.10), speed=MotionSpeed.NOMINAL)

    async def teardown(self, cell: RobotCell) -> None:
        await cell.home(speed=MotionSpeed.NOMINAL)


if __name__ == "__main__":
    raise SystemExit(MobileTendingProgram.execute())`,
      };
    } else {
      const varName = envCalibration.wpVarName;
      const noun = envCalibration.wpStepNoun;
      const shapeArg = envCalibration.wpShape !== "box" ? `, shape="${envCalibration.wpShape}"` : "";
      primaryTemplate = {
        id: "primary_motion",
        label: "Basic Pick & Place",
        filename: "pick_and_place.py",
        goal: `Calibrated to ${envCalibration.summary} — collision-free S-curve pick & place with automatic safe_stop().`,
        runCommand: "uv run python pick_and_place.py",
        expectedOutput:
          `▶ approach-pick → ▶ grasp-${noun} → ▶ transfer → ▶ release-${noun}\nProgram completed cleanly.`,
        code: `"""HIYELX v2.0 Pick & Place for ${machine.name} · ${envCalibration.summary}."""

from pathlib import Path

from hiyelx import HiyelxProgram, MotionSpeed, Pose3D, RobotCell, Workpiece

# Calibrated to active Working Environment (${envCalibration.summary})
PICK = Pose3D(x=${pickX}, y=${pickY}, z=${pickZ})
PLACE = Pose3D(x=${placeX}, y=${placeY}, z=${placeZ})
${varName} = Workpiece(
    id="${envCalibration.wpId}",
    size_m=(${sizeX}, ${sizeY}, ${sizeZ}),
    color="${envCalibration.wpColor}"${shapeArg},
    label="${envCalibration.wpName}",
)


class PickAndPlaceProgram(HiyelxProgram):
    name = "${machine.slug}-pick-and-place"
    default_speed = MotionSpeed.NOMINAL
    arm_id = "${armId}"
    gripper_id = "${gripperId}"
    target_frame = "${targetFrameId}"

    async def setup(self, cell: RobotCell) -> None:
        if Path("environment.yaml").is_file():
            await cell.load_environment("environment.yaml")
        await cell.spawn(${varName}, at=PICK)
        await cell.open_gripper()

    async def run(self, cell: RobotCell) -> None:
        async with cell.step("approach-pick"):
            await cell.move_to(PICK.above(${approachDz}), speed=MotionSpeed.CRUISE)

        async with cell.step("grasp-${noun}"):
            await cell.move_to(PICK, speed=MotionSpeed.PRECISION)
            await cell.grasp(${varName})
            await cell.dwell(0.25)

        async with cell.step("transfer"):
            await cell.move_to(PICK.above(${approachDz}), speed=MotionSpeed.NOMINAL)
            await cell.move_to(PLACE.above(${approachDz}), speed=MotionSpeed.CRUISE)

        async with cell.step("release-${noun}"):
            await cell.move_to(PLACE, speed=MotionSpeed.PRECISION)
            await cell.release(${varName}, at=PLACE, color="${envCalibration.placeZoneColor}")
            await cell.dwell(0.25)
            await cell.move_to(PLACE.above(${approachDz}), speed=MotionSpeed.NOMINAL)

    async def teardown(self, cell: RobotCell) -> None:
        await cell.home(speed=MotionSpeed.NOMINAL)


if __name__ == "__main__":
    raise SystemExit(PickAndPlaceProgram.execute())`,
      };
    }

    const defaultSceneVerb = hasArm ? "wave" : hasMobileBase ? "drive" : "resources";
    const firstAmrWp = envCalibration.amrRoute[0];
    const shapeArgCli = envCalibration.wpShape !== "box" ? `, shape="${envCalibration.wpShape}"` : "";
    const cliSceneFuncs: string[] = [
      `async def scene_resources(cell: RobotCell, _arg: str | None) -> None:`,
      `    state = await cell.state()`,
      `    print("Resources:", [r.id for r in state.resources])`,
      `    print("Target frame:", cell.target_frame)`,
      ``,
      `async def scene_env(cell: RobotCell, _arg: str | None) -> None:`,
      `    await cell.load_environment("environment.yaml")`,
      ``,
      `async def scene_poses(cell: RobotCell, _arg: str | None) -> None:`,
      `    for slot in await cell.poses.list():`,
      `        print(f"  [{slot.slot}] {slot.name} -> {slot.joints_deg}")`,
      ``,
      `async def scene_save_pose(cell: RobotCell, arg: str | None) -> None:`,
      `    pose_name = arg or "CustomPose"`,
      `    saved = await cell.add_pose(pose_name)`,
      `    print(f"Saved pose [{saved.slot}] {saved.name} (synced to Operate)")`,
      ``,
      `async def scene_pose(cell: RobotCell, arg: str | None) -> None:`,
      `    target = arg or "Zero"`,
      `    await cell.go_to_pose(int(target) if target.isdigit() else target, speed=MotionSpeed.NOMINAL)`,
    ];
    const cliSceneMapEntries: string[] = [
      `    "resources": scene_resources,`,
      `    "env": scene_env,`,
      `    "poses": scene_poses,`,
      `    "save-pose": scene_save_pose,`,
      `    "pose": scene_pose,`,
    ];

    if (hasArm) {
      cliSceneFuncs.push(
        ``,
        `async def scene_wave(cell: RobotCell, _arg: str | None) -> None:`,
        `    await cell.move_joints(WAVE_POSE, speed=MotionSpeed.NOMINAL, label="wave")`,
        `    await cell.dwell(0.35)`,
        `    await cell.home(speed=MotionSpeed.NOMINAL)`,
        ``,
        `async def scene_zero(cell: RobotCell, _arg: str | None) -> None:`,
        `    await cell.go_to_pose("Zero", speed=MotionSpeed.NOMINAL)`,
      );
      cliSceneMapEntries.push(`    "wave": scene_wave,`, `    "zero": scene_zero,`);
    }
    if (gripperComp) {
      cliSceneFuncs.push(
        ``,
        `async def scene_grip(cell: RobotCell, _arg: str | None) -> None:`,
        `    await cell.close_gripper()`,
        ``,
        `async def scene_open(cell: RobotCell, _arg: str | None) -> None:`,
        `    await cell.open_gripper()`,
      );
      cliSceneMapEntries.push(`    "grip": scene_grip,`, `    "open": scene_open,`);
    }
    if (hasMobileBase) {
      cliSceneFuncs.push(
        ``,
        `async def scene_drive(cell: RobotCell, _arg: str | None) -> None:`,
        `    await cell.drive_to(Pose2D(x=${firstAmrWp?.x ?? 0.45}, y=${firstAmrWp?.y ?? 0.0}, heading_deg=${firstAmrWp?.headingDeg ?? 0}.0), speed=MotionSpeed.NOMINAL)`,
      );
      cliSceneMapEntries.push(`    "drive": scene_drive,`);
    }
    cliSceneFuncs.push(
      ``,
      `async def scene_spawn(cell: RobotCell, _arg: str | None) -> None:`,
      `    await cell.spawn(DEMO_PART, at=Pose3D(x=${pickX}, y=${pickY}, z=${pickZ}))`,
    );
    cliSceneMapEntries.push(`    "spawn": scene_spawn,`);

    const cliImports = [
      "HiyelxProgram",
      ...(hasArm ? ["JointPose"] : []),
      "MotionSpeed",
      ...(hasMobileBase ? ["Pose2D"] : []),
      "Pose3D",
      "RobotCell",
      "Workpiece",
    ].join(", ");

    const quickCode = `"""HIYELX v2.0 Scene-Function CLI for ${machine.name} · ${envCalibration.summary}.

Each scene is a reusable Python function — run any scene directly from your IDE terminal:
    uv run python ${scriptFilename} ${defaultSceneVerb}
    uv run python ${scriptFilename} poses
    uv run python ${scriptFilename} save-pose Ready
    uv run python ${scriptFilename} pose Ready
"""

from collections.abc import Awaitable, Callable
from pathlib import Path
import sys

from hiyelx import ${cliImports}

SceneFn = Callable[[RobotCell, str | None], Awaitable[None]]
${hasArm ? `WAVE_POSE = JointPose.degrees(${waveJointsTuple})\n` : ""}DEMO_PART = Workpiece(
    id="${envCalibration.wpId}",
    size_m=(${sizeX}, ${sizeY}, ${sizeZ}),
    color="${envCalibration.wpColor}"${shapeArgCli},
    label="${envCalibration.wpName}",
)


${cliSceneFuncs.join("\n")}


SCENES: dict[str, SceneFn] = {
${cliSceneMapEntries.join("\n")}
}


class QuickstartScenesProgram(HiyelxProgram):
    name = "${machine.slug}-cli"
    default_speed = MotionSpeed.NOMINAL${
      hasArm
        ? `\n    arm_id = "${armId}"\n    gripper_id = "${gripperId}"\n    target_frame = "${targetFrameId}"`
        : ""
    }${hasMobileBase ? `\n    base_id = "mobile-base"` : ""}
    active_scene = "${defaultSceneVerb}"
    scene_arg: str | None = None

    async def setup(self, cell: RobotCell) -> None:
        if self.active_scene != "env" and Path("environment.yaml").is_file():
            await cell.load_environment("environment.yaml")

    async def run(self, cell: RobotCell) -> None:
        handler = SCENES.get(self.active_scene)
        if handler is None:
            available = ", ".join(SCENES)
            raise ValueError(f"Unknown scene '{self.active_scene}'. Available: {available}")
        async with cell.step(f"scene:{self.active_scene}"):
            await handler(cell, self.scene_arg)


if __name__ == "__main__":
    raw_args = sys.argv[1:]
    scene_name = raw_args.pop(0) if raw_args and not raw_args[0].startswith("-") else "${defaultSceneVerb}"
    arg_val = raw_args.pop(0) if scene_name in {"pose", "save-pose"} and raw_args and not raw_args[0].startswith("-") else None
    QuickstartScenesProgram.active_scene = scene_name
    QuickstartScenesProgram.scene_arg = arg_val
    raise SystemExit(QuickstartScenesProgram.execute(raw_args))`;

    return [
      primaryTemplate,
      {
        id: "hello_robot",
        label: "Hello Robot",
        filename: "hello_robot.py",
        goal: "Inspect resources, create & sync a custom Saved Pose (`Ready`) from code, and glide live in Operate.",
        runCommand: "uv run python hello_robot.py",
        expectedOutput: `Connected: ${machine.name} (rev=1)\nResources: [${components.slice(0, 3).map((c) => `'${c.id}'`).join(", ")}${components.length > 3 ? ", …" : ""}]\n  [1] Zero -> {…}\n  [2] Ready -> {…}`,
        code: helloCode,
      },
      {
        id: "quickstart",
        label: "Quickstart CLI",
        filename: scriptFilename,
        goal: "Run reusable Python scene functions (`wave`, `poses`, `save-pose`, `pose`, `env`, `zero`) using the HIYELX v2.0 RobotCell standard.",
        runCommand: `uv run python ${scriptFilename} ${defaultSceneVerb}`,
        expectedOutput: `▶ scene:${defaultSceneVerb} → ✓ scene:${defaultSceneVerb} · watch Operate (3D) glide smoothly in real time.`,
        code: quickCode,
      },
    ];
  }, [
    components,
    envCalibration,
    explicitArmComp,
    gripperComp,
    hasArm,
    hasMobileBase,
    isMobileManipulator,
    isPureAmr,
    machine.name,
    machine.slug,
    robotLabel,
    scriptFilename,
  ]);

  const activeTemplate = useMemo(
    () => templates.find((t) => t.id === activeTemplateId) ?? templates[0]!,
    [activeTemplateId, templates],
  );

  function pushLog(entry: Omit<ActionLogEntry, "id" | "time">) {
    const time = new Date().toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    setActionLog((prev) => [
      { ...entry, id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, time },
      ...prev.slice(0, 4),
    ]);
  }

  function copyText(id: string, text: string, label: string) {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      void navigator.clipboard.writeText(text);
    }
    setCopiedId(id);
    if (id === "env" || id === "apikeyjson" || id === "key") {
      setProgress((p) => ({ ...p, ide: true }));
    }
    if (id === "script" || id === "run-cmd") {
      setProgress((p) => ({ ...p, script: true }));
    }
    onStatusMessage?.(`Copied ${label} to clipboard.`);
    window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1400);
  }

  async function handlePingMachine() {
    setPinging(true);
    const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
    try {
      if (apiClient && connectedOrigin && isOnline) {
        const [meta, sessions] = await Promise.all([
          apiClient.fetchMeta(),
          apiClient.fetchSessions(),
        ]);
        let bridgeRevision: number | undefined;
        try {
          const liveState = await apiClient.fetchMachineState();
          bridgeRevision = liveState.revision;
        } catch {
          bridgeRevision = undefined;
        }
        const elapsed = Math.max(
          1,
          Math.round((typeof performance !== "undefined" ? performance.now() : Date.now()) - t0),
        );
        setPingResponse({
          status: "online",
          configValid: Boolean(robotConfig),
          answeredAt: new Date().toISOString(),
          latencyMs: elapsed,
          transport: `Loopback StudioHost (v${meta.app_version}) · ${sessions.length} session(s)`,
          machine: machine.slug,
          address: connectedOrigin,
          resources: components.map((c) => `${c.id} (${c.model})`),
          frameTree: frameLinks,
          ...(bridgeRevision !== undefined ? { liveBridgeRevision: bridgeRevision } : {}),
          safeStopReady: true,
        });
        pushLog({
          label: "PING",
          mode: "LIVE",
          detail: `200 OK · ${elapsed} ms · ${components.length} resources`,
          pythonCall: "await machine.resources()",
        });
        onStatusMessage?.(`Machine "${machine.name}" answered live on ${connectedOrigin}.`);
        return;
      }

      if (!robotConfig) {
        const errText = "robot.yaml has validation errors. Fix schema issues in Configure first.";
        setPingResponse({
          status: "error",
          configValid: false,
          answeredAt: new Date().toISOString(),
          latencyMs: 0,
          transport: "Local HIYELX Validator",
          machine: machine.slug,
          address: machineAddress,
          resources: [],
          frameTree: [],
          safeStopReady: false,
          error: errText,
        });
        pushLog({ label: "PING", mode: "ERROR", detail: errText });
        return;
      }

      const offlineMsg = `StudioHost is not connected. Run Step 1 (\`${studioHostCli}\`) and attach the Launch URL.`;
      setPingResponse({
        status: "offline",
        configValid: true,
        answeredAt: new Date().toISOString(),
        latencyMs: 0,
        transport: `StudioHost Not Connected (${simEngine.brandName})`,
        machine: machine.slug,
        address: machineAddress,
        resources: components.map((c) => `${c.id} (${c.model})`),
        frameTree: frameLinks,
        safeStopReady: false,
        error: offlineMsg,
      });
      pushLog({
        label: "PING (Offline)",
        mode: "ERROR",
        detail: `StudioHost offline · robot.yaml valid (${components.length} resources)`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Machine did not respond.";
      setPingResponse({
        status: "error",
        answeredAt: new Date().toISOString(),
        latencyMs: 0,
        transport: connectedOrigin ?? "Local",
        machine: machine.slug,
        address: machineAddress,
        resources: [],
        frameTree: frameLinks,
        safeStopReady: false,
        error: msg,
      });
      pushLog({ label: "PING", mode: "ERROR", detail: msg });
    } finally {
      setPinging(false);
    }
  }

  async function handleRunQuickAction(
    actionId: string,
    label: string,
    payload: LiveMachineCommandPayload,
    pythonCall: string,
  ) {
    if (!apiClient || !connectedOrigin || !isOnline) return;
    setRunningAction(actionId);
    const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
    try {
      const nextState = await apiClient.sendMachineCommand(payload);
      const elapsed = Math.max(
        1,
        Math.round((typeof performance !== "undefined" ? performance.now() : Date.now()) - t0),
      );
      pushLog({
        label,
        mode: "LIVE",
        detail: `${elapsed} ms · rev ${nextState.revision}`,
        pythonCall,
      });
      setProgress((p) => ({ ...p, script: true }));
      onStatusMessage?.(`${label} executed live (rev ${nextState.revision}).`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Command failed.";
      pushLog({ label, mode: "ERROR", detail: msg, pythonCall });
    } finally {
      setRunningAction(null);
    }
  }

  const steps = [
    { id: 1, label: "Attach StudioHost", done: isOnline },
    { id: 2, label: "Save api-key.json & SDK", done: progress.ide },
    { id: 3, label: "Verify & First Movement", done: progress.script || pingResponse?.status === "online" },
  ] as const;

  const statusPill = isOnline
    ? {
        label: hostHealth?.latencyMs != null ? `ONLINE · ${hostHealth.latencyMs} ms` : "ONLINE",
        cls: "border-emerald-200 bg-emerald-50 text-emerald-700",
        dot: "bg-emerald-500",
      }
    : isBusy
      ? { label: "CONNECTING…", cls: "border-amber-200 bg-amber-50 text-amber-800", dot: "bg-amber-500" }
      : { label: "OFFLINE", cls: "border-slate-200 bg-slate-100 text-slate-600", dot: "bg-slate-400" };

  const activeIdeGuide = IDE_GUIDES[selectedIde];

  return (
    <section aria-label="Connect Python to Your Machine" className="space-y-5">
      {/* PRECISION HEADER + LINEAR 3-STEP PROGRESS BAR */}
      <div className="overflow-hidden rounded-2xl border border-[#e2e5e9] bg-white shadow-[0_6px_24px_rgba(15,23,42,0.04)]">
        <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-[17px] font-semibold tracking-tight text-[#111317]">
                Connect {machine.name}
              </h1>
              <span
                aria-label="Connect host live status"
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold ${statusPill.cls}`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${statusPill.dot}`} aria-hidden="true" />
                {statusPill.label}
              </span>
              {robotLabel && (
                <span className="rounded-md border border-[#e2e5e9] bg-[#f8fafc] px-2 py-0.5 font-mono text-[10px] text-slate-600">
                  {robotLabel}
                </span>
              )}
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Start your local StudioHost, attach the printed Launch URL, and run Python directly from your IDE.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={pinging}
              onClick={() => void handlePingMachine()}
              className={studioButtonClass("secondary", "sm")}
            >
              <Zap className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
              {pinging ? "Checking…" : "Ping Machine"}
            </button>
            {onOpenOperate && (
              <button
                type="button"
                onClick={onOpenOperate}
                className={studioButtonClass("primary", "sm", "font-semibold")}
              >
                <MonitorPlay className="h-3.5 w-3.5" aria-hidden="true" />
                Open Operate
              </button>
            )}
          </div>
        </div>

        {/* Clean 3-Step Progress Strip */}
        <ol
          aria-label="Connect onboarding steps"
          className="grid grid-cols-1 divide-y divide-[#eceef1] border-t border-[#eceef1] bg-[#f8f9fb] sm:grid-cols-3 sm:divide-x sm:divide-y-0"
        >
          {steps.map((step) => (
            <li key={step.id} className="flex items-center gap-2.5 px-6 py-2.5 text-xs">
              <span
                className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full font-mono text-[10px] font-semibold ${
                  step.done
                    ? "bg-emerald-600 text-white"
                    : "border border-[#d6dae0] bg-white text-slate-600"
                }`}
              >
                {step.done ? <Check className="h-3 w-3" aria-hidden="true" /> : step.id}
              </span>
              <span className={step.done ? "font-semibold text-[#111317]" : "font-medium text-slate-600"}>
                {step.label}
              </span>
            </li>
          ))}
        </ol>
      </div>

      {/* PING DIAGNOSTIC CARD (shown only when triggered) */}
      {pingResponse && (
        <div
          role="status"
          aria-label="Machine ping response"
          className={`rounded-2xl border p-4 text-xs ${
            pingResponse.status === "online"
              ? "border-emerald-200 bg-emerald-50/75 text-emerald-950"
              : pingResponse.status === "offline"
                ? "border-amber-200 bg-amber-50/75 text-amber-950"
                : "border-rose-200 bg-rose-50/75 text-rose-950"
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-semibold">
              {pingResponse.status === "online" ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-hidden="true" />
              ) : (
                <WifiOff className="h-4 w-4 text-amber-700" aria-hidden="true" />
              )}
              {pingResponse.status === "online"
                ? `Machine Answered · ${pingResponse.latencyMs} ms RTT`
                : pingResponse.status === "offline"
                  ? "StudioHost Offline · Not Connected"
                  : "Handshake Error"}
            </span>
            <div className="flex items-center gap-2">
              <span className="font-mono text-[10px] opacity-80">{pingResponse.transport}</span>
              <button
                type="button"
                onClick={() => setPingResponse(null)}
                className="rounded px-1.5 py-0.5 text-[10px] font-medium opacity-70 hover:bg-black/5 hover:opacity-100"
              >
                Dismiss
              </button>
            </div>
          </div>
          <pre className="mt-2.5 overflow-x-auto rounded-xl border border-black/10 bg-white/95 p-3 font-mono text-[10.5px] leading-relaxed text-[#111317]">
            {JSON.stringify(
              {
                status: pingResponse.status,
                ...(pingResponse.configValid !== undefined
                  ? { config_valid: pingResponse.configValid }
                  : {}),
                machine: pingResponse.machine,
                address: pingResponse.address,
                resources: pingResponse.resources,
                frame_tree: pingResponse.frameTree,
                ...(pingResponse.liveBridgeRevision !== undefined
                  ? { live_bridge_revision: pingResponse.liveBridgeRevision }
                  : {}),
                safe_stop_ready: pingResponse.safeStopReady,
                ...(pingResponse.error ? { error: pingResponse.error } : {}),
              },
              null,
              2,
            )}
          </pre>
        </div>
      )}

      {/* STEP 01: START & ATTACH STUDIOHOST — ONE CLEAN LINEAR PATH */}
      <article
        aria-label="Step 1: Connect StudioHost"
        className="overflow-hidden rounded-2xl border border-[#e2e5e9] bg-white shadow-2xs"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#eceef1] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-[#111317] font-mono text-[10.5px] font-semibold text-white">
              01
            </span>
            <div>
              <h2 className="text-[13px] font-semibold text-[#111317]">Start &amp; Attach StudioHost</h2>
              <p className="text-[11px] text-slate-500">
                Run one command locally, then paste the printed <code className="font-mono text-[#111317]">launch_url</code> to link this browser.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {hostedOrigin && !isOnline && (
              <span className="hidden items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 font-mono text-[10px] font-medium text-emerald-700 sm:inline-flex">
                <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                CORS ready · {hostedOrigin.replace(/^https?:\/\//, "")}
              </span>
            )}
            {isOnline && connectedOrigin && onDisconnectLiveHost && (
              <button
                type="button"
                onClick={onDisconnectLiveHost}
                className={studioButtonClass("secondary", "xs")}
              >
                <Unplug className="h-3 w-3 text-slate-500" aria-hidden="true" />
                Disconnect
              </button>
            )}
          </div>
        </div>

        <div className="p-5">
          {isOnline && connectedOrigin ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/75 px-4 py-3 text-xs text-emerald-950">
              <span className="inline-flex items-center gap-2 font-medium">
                <Wifi className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                Connected to <code className="font-mono font-semibold">{connectedOrigin}</code>
                {hostHealth?.hostVersion ? ` · Host v${hostHealth.hostVersion}` : ""} — Python scripts stream live to Operate.
              </span>
              <span className="font-mono text-[10.5px] font-semibold text-emerald-700">
                {hostHealth?.latencyMs != null ? `Live · ${hostHealth.latencyMs} ms` : "Live"}
              </span>
            </div>
          ) : (
            <div className="space-y-4">
              {lastLaunchUrl && reconnectHostLabel && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50/70 px-4 py-3 text-xs text-blue-950">
                  <div className="min-w-0">
                    <p className="font-semibold">Previous StudioHost session ready</p>
                    <p className="font-mono text-[10.5px] text-blue-700">{reconnectHostLabel}</p>
                  </div>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => {
                      if (onReconnectHost) {
                        onReconnectHost();
                      } else {
                        onConnectLaunchUrl?.(lastLaunchUrl);
                      }
                    }}
                    className={studioButtonClass("primary", "sm", "font-semibold")}
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    Reconnect
                  </button>
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                {/* Single Crisp Terminal Block */}
                <div className="overflow-hidden rounded-xl border border-[#1e293b] bg-[#0f1217] text-slate-100 lg:col-span-7">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-3.5 py-2.5">
                    <div className="flex items-center gap-2">
                      <Terminal className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
                      <span className="font-mono text-[10.5px] font-medium text-slate-300">
                        Run in terminal
                      </span>
                      <div
                        role="tablist"
                        aria-label="StudioHost launch mode"
                        className="ml-1 inline-flex rounded-lg border border-slate-700/80 bg-slate-900 p-0.5 text-[10px]"
                      >
                        <button
                          type="button"
                          role="tab"
                          aria-selected={hostLaunchMode === "installed"}
                          onClick={() => setHostLaunchMode("installed")}
                          className={`rounded-md px-2 py-0.5 font-medium transition ${
                            hostLaunchMode === "installed"
                              ? "bg-white text-[#111317]"
                              : "text-slate-400 hover:text-white"
                          }`}
                        >
                          Installed
                        </button>
                        <button
                          type="button"
                          role="tab"
                          aria-selected={hostLaunchMode === "zero_install"}
                          onClick={() => setHostLaunchMode("zero_install")}
                          className={`rounded-md px-2 py-0.5 font-medium transition ${
                            hostLaunchMode === "zero_install"
                              ? "bg-white text-[#111317]"
                              : "text-slate-400 hover:text-white"
                          }`}
                        >
                          No Install (uvx)
                        </button>
                      </div>
                    </div>
                    <button
                      type="button"
                      aria-label="Copy StudioHost launch CLI"
                      onClick={() => copyText("hostcli", studioHostCli, "StudioHost CLI")}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 font-mono text-[10px] font-medium text-slate-200 transition hover:border-sky-400 hover:text-white"
                    >
                      {copiedId === "hostcli" ? (
                        <Check className="h-3 w-3 text-emerald-400" aria-hidden="true" />
                      ) : (
                        <Copy className="h-3 w-3" aria-hidden="true" />
                      )}
                      {copiedId === "hostcli" ? "Copied" : "Copy"}
                    </button>
                  </div>
                  <pre
                    aria-label="StudioHost launch command preview"
                    className="overflow-x-auto px-4 py-3.5 font-mono text-[11.5px] leading-relaxed text-sky-300"
                  >
                    {studioHostCli}
                  </pre>
                  <div className="border-t border-slate-800/90 bg-[#0b0e13] px-3.5 py-2 font-mono text-[10px] text-slate-400">
                    {hostLaunchMode === "zero_install"
                      ? "Run inside your project directory — StudioHost binds the current working directory and writes api-key.json automatically."
                      : "Run inside your project directory — robot.yaml, environment.yaml, poses.yaml & hiyelx.yaml sync directly with this workspace."}
                  </div>
                </div>

                {/* Single Clean Attach Box */}
                <div className="flex flex-col justify-between rounded-xl border border-[#e2e5e9] bg-[#f8f9fb] p-4 lg:col-span-5">
                  <div>
                    <label
                      htmlFor="connect-launch-url-input"
                      className="block text-xs font-semibold text-[#111317]"
                    >
                      Paste printed <code className="font-mono text-[#2563eb]">launch_url</code>
                    </label>
                    <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
                      Copy the <code className="font-mono text-[#111317]">http://127.0.0.1:8765/#capability=…</code> line from your terminal.
                    </p>
                    {onConnectLaunchUrl && (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          if (launchUrlDraft.trim()) onConnectLaunchUrl(launchUrlDraft.trim());
                        }}
                        className="mt-3 flex items-center gap-2"
                      >
                        <input
                          id="connect-launch-url-input"
                          type="text"
                          aria-label="Connect launch URL"
                          value={launchUrlDraft}
                          onChange={(e) => setLaunchUrlDraft(e.target.value)}
                          placeholder="http://127.0.0.1:8765/#capability=..."
                          className="h-9 min-w-0 flex-1 rounded-xl border border-[#d6dae0] bg-white px-3 font-mono text-[11px] text-[#111317] outline-none transition focus:border-[#2563eb] focus:ring-2 focus:ring-[#2563eb]/15"
                        />
                        <button
                          type="submit"
                          disabled={!launchUrlDraft.trim() || isBusy}
                          className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-[#111317] px-3.5 text-xs font-semibold text-white transition hover:bg-slate-800 disabled:opacity-45"
                        >
                          <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                          {isBusy ? "Connecting…" : "Attach"}
                        </button>
                      </form>
                    )}
                    {connectionError && (
                      <p role="alert" className="mt-2 font-mono text-[10.5px] text-rose-700">
                        {connectionError}
                      </p>
                    )}
                  </div>

                  <p className="mt-3 font-mono text-[10px] text-slate-400">
                    100% local loopback · 256-bit capability token
                  </p>
                </div>
              </div>
            </div>
          )}
        </div>
      </article>

      {/* STEP 02: PYTHON PROJECT SETUP & CREDENTIALS — CLEAN 2-COLUMN SPLIT */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <article
          aria-label="Step 2: Setup Python and IDE"
          className="overflow-hidden rounded-2xl border border-[#e2e5e9] bg-white shadow-2xs lg:col-span-7"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#eceef1] px-5 py-3.5">
            <div className="flex items-center gap-2.5">
              <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-[#111317] font-mono text-[10.5px] font-semibold text-white">
                02
              </span>
              <h2 className="text-[13px] font-semibold text-[#111317]">Setup Python Project</h2>
            </div>

            <div
              role="tablist"
              aria-label="SDK install source"
              className="inline-flex rounded-lg border border-[#e2e5e9] bg-[#f4f5f6] p-0.5 text-[10.5px]"
            >
              {(
                [
                  { id: "github", label: "GitHub" },
                  { id: "local", label: "Local" },
                  { id: "pypi", label: "PyPI" },
                ] as const
              ).map((src) => (
                <button
                  key={src.id}
                  type="button"
                  role="tab"
                  aria-selected={installSource === src.id}
                  onClick={() => setInstallSource(src.id)}
                  className={`rounded-md px-2.5 py-0.5 font-medium transition ${
                    installSource === src.id
                      ? "bg-white text-[#111317] shadow-2xs"
                      : "text-slate-500 hover:text-[#111317]"
                  }`}
                >
                  {src.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-4 p-5">
            {/* Single Dark Setup Command Block */}
            <div className="overflow-hidden rounded-xl border border-[#1e293b] bg-[#0f1217]">
              <div className="flex items-center justify-between gap-2 border-b border-slate-800 px-3.5 py-2">
                <span className="font-mono text-[10.5px] text-slate-400">
                  {projectSync?.enabled
                    ? `Install SDK & initialize workspace in-place (${installSource})`
                    : `Create project workspace + install SDK (${installSource})`}
                </span>
                <button
                  type="button"
                  aria-label="Copy Python environment setup command"
                  onClick={() => copyText("env", envSetupCommand, "Python setup command")}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 font-mono text-[10px] font-medium text-slate-200 transition hover:border-sky-400 hover:text-white"
                >
                  {copiedId === "env" ? (
                    <Check className="h-3 w-3 text-emerald-400" aria-hidden="true" />
                  ) : (
                    <Copy className="h-3 w-3" aria-hidden="true" />
                  )}
                  {copiedId === "env" ? "Copied" : "Copy"}
                </button>
              </div>
              <pre className="overflow-x-auto px-4 py-3 font-mono text-[11px] leading-relaxed text-slate-100">
                {envSetupCommand}
              </pre>
              <div className="border-t border-slate-800/90 bg-[#0b0e13] px-3.5 py-2 font-mono text-[10px] text-slate-400">
                {projectSync?.enabled
                  ? `Open your project folder directly in ${activeIdeGuide.label} — configs, api-key.json, routes/ & scenes/ stay unified in one workspace root.`
                  : `Then run Step 01 StudioHost inside the same project folder so api-key.json and 2-way IDE sync share one workspace root.`}
              </div>
            </div>

            <p className="rounded-lg border border-blue-200/80 bg-blue-50/60 px-3 py-2 text-[11px] leading-relaxed text-blue-950">
              <strong className="font-semibold">Already downloaded this machine?</strong> Skip Step
              02 and run only <strong className="font-semibold">Step 01</strong> inside your
              existing project folder. HIYELX compares your IDE folder and Studio against the last
              synced baseline so offline edits in either IDE or Studio merge safely without wiping
              your work.
            </p>

            {/* Live Bidirectional Studio <-> IDE Project Folder Sync Status (ADR 0011 Phase A) */}
            {projectSync?.enabled && (
              <div
                aria-label="Local IDE project folder sync status"
                className="space-y-2.5 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-3 text-xs text-emerald-950"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-semibold">
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                    2-Way IDE Sync Active
                    {projectSync.projectDirName && (
                      <span
                        title="Current working directory detected by your connected local StudioHost"
                        className="rounded-md border border-emerald-200 bg-white/80 px-1.5 py-0.5 font-mono text-[10px] font-medium text-emerald-800"
                      >
                        Local root: ./{projectSync.projectDirName}/
                      </span>
                    )}
                  </span>
                  <span className="font-mono text-[10px] text-emerald-700">
                    {projectSync.lastSyncedFile
                      ? `${projectSync.lastDirection === "ide_to_studio" ? "IDE → Studio" : "Studio → IDE"} · ${projectSync.lastSyncedFile}`
                      : "robot.yaml, environment.yaml, poses.yaml & hiyelx.yaml synced"}
                  </span>
                </div>
                <p className="text-[11px] leading-relaxed text-emerald-900/80">
                  <strong className="font-semibold">Unified Local Workspace:</strong>{" "}
                  <code className="font-mono">robot.yaml</code>,{" "}
                  <code className="font-mono">environment.yaml</code>,{" "}
                  <code className="font-mono">poses.yaml</code> &amp;{" "}
                  <code className="font-mono">hiyelx.yaml</code> stay 2-way synced with your
                  connected local folder — and <code className="font-mono">scenes/*.py</code> (
                  {projectSync.scenes.length}) + <code className="font-mono">routes/*.yaml</code> (
                  {projectSync.routes.length}) run live in{" "}
                  <strong className="font-semibold">Operate</strong>.
                </p>

                {projectSync.conflicts.map((conflict) => (
                  <div
                    key={conflict.filename}
                    role="alert"
                    aria-label={`Sync conflict for ${conflict.filename}`}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] text-amber-950"
                  >
                    <span className="font-medium">
                      <code className="font-mono font-semibold">{conflict.filename}</code>{" "}
                      {conflict.reason === "both_modified"
                        ? "was edited in both Studio (offline) and your local IDE."
                        : conflict.reason === "disk_invalid"
                          ? "has a syntax/schema error on disk."
                          : "differs between Studio and your local workspace."}
                    </span>
                    {onResolveProjectConflict && (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={!conflict.diskValid}
                          onClick={() =>
                            onResolveProjectConflict(conflict.filename, "load_from_ide")
                          }
                          className={studioButtonClass("secondary", "xs")}
                        >
                          Load IDE → Studio
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onResolveProjectConflict(conflict.filename, "push_to_ide")
                          }
                          className={studioButtonClass("primary", "xs")}
                        >
                          Push Studio → IDE
                        </button>
                      </div>
                    )}
                  </div>
                ))}

                {Object.entries(projectSync.diskErrors).map(([fname, errMsg]) => (
                  <div
                    key={fname}
                    role="alert"
                    className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 font-mono text-[10.5px] text-rose-800"
                  >
                    IDE syntax warning ({fname}): {errMsg}
                  </div>
                ))}
              </div>
            )}

            {/* Clean Inline Download Files Row */}
            <div
              aria-label="Download workspace project bundle"
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#eceef1] bg-[#f8f9fb] px-3.5 py-2.5"
            >
              <span className="text-[11px] font-medium text-slate-600">
                {projectSync?.enabled
                  ? "Manual export / backup files"
                  : "Download active config files"}
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  aria-label="Download environment.yaml"
                  onClick={() => {
                    downloadTextFile("environment.yaml", environmentYamlContent, "text/yaml;charset=utf-8");
                    setProgress((p) => ({ ...p, ide: true }));
                    onStatusMessage?.("Downloaded active Working Environment (environment.yaml).");
                  }}
                  className={studioButtonClass("secondary", "xs")}
                >
                  <Download className="h-3 w-3 text-[#2563eb]" aria-hidden="true" />
                  environment.yaml
                </button>
                <button
                  type="button"
                  aria-label="Download pyproject.toml"
                  onClick={() => {
                    downloadTextFile("pyproject.toml", pyprojectTomlContent, "text/plain;charset=utf-8");
                    setProgress((p) => ({ ...p, ide: true }));
                    onStatusMessage?.(`Downloaded pyproject.toml (${installSource}).`);
                  }}
                  className={studioButtonClass("secondary", "xs")}
                >
                  <Download className="h-3 w-3 text-emerald-600" aria-hidden="true" />
                  pyproject.toml
                </button>
                {robotYaml && robotYaml.trim().length > 0 && (
                  <button
                    type="button"
                    aria-label="Download robot.yaml"
                    onClick={() => {
                      downloadTextFile("robot.yaml", robotYaml, "text/yaml;charset=utf-8");
                      setProgress((p) => ({ ...p, ide: true }));
                      onStatusMessage?.("Downloaded active robot.yaml.");
                    }}
                    className={studioButtonClass("secondary", "xs")}
                  >
                    <Download className="h-3 w-3 text-slate-500" aria-hidden="true" />
                    robot.yaml
                  </button>
                )}
              </div>
            </div>

            {/* Quiet Compact IDE Helper */}
            <div className="border-t border-[#eceef1] pt-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-700">
                  <FolderCode className="h-3.5 w-3.5 text-[#2563eb]" aria-hidden="true" />
                  {activeIdeGuide.label} tips
                  <span className="font-mono text-[9.5px] font-normal text-slate-400">
                    ({activeIdeGuide.shortcut})
                  </span>
                </span>
                <StudioTabBar<IdeId>
                  ariaLabel="IDE setup guide selector"
                  size="xs"
                  activeId={selectedIde}
                  onChange={setSelectedIde}
                  tabs={[
                    { id: "vscode", label: "VS Code" },
                    { id: "cursor", label: "Cursor" },
                    { id: "pycharm", label: "PyCharm" },
                  ]}
                />
              </div>
              <ol className="mt-2 list-decimal space-y-1 pl-4 text-[11px] leading-relaxed text-slate-500">
                {activeIdeGuide.steps.map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
            </div>
          </div>
        </article>

        {/* Clean Single Credentials Card (`api-key.json`) */}
        <article
          aria-label="Step 2: Credentials"
          className="flex flex-col justify-between overflow-hidden rounded-2xl border border-[#e2e5e9] bg-white shadow-2xs lg:col-span-5"
        >
          <div>
            <div className="flex items-center justify-between gap-2 border-b border-[#eceef1] px-5 py-3.5">
              <span className="inline-flex items-center gap-2 text-[13px] font-semibold text-[#111317]">
                <FileJson2 className="h-4 w-4 text-[#2563eb]" aria-hidden="true" />
                <span className="font-mono">api-key.json</span>
              </span>
              <span
                className={`rounded-full border px-2 py-0.5 font-mono text-[9.5px] font-semibold ${
                  resolvedLiveToken
                    ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                    : "border-slate-200 bg-slate-100 text-slate-600"
                }`}
              >
                {resolvedLiveToken ? "Live Token" : "Auto-written in Step 01"}
              </span>
            </div>

            <div className="p-5">
              <div className="overflow-hidden rounded-xl border border-[#e2e5e9] bg-[#f8f9fb]">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#eceef1] px-3 py-2">
                  <span className="font-mono text-[10px] text-slate-500">Project root</span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={!resolvedLiveToken}
                      title={
                        resolvedLiveToken
                          ? "Toggle live 43-character token visibility"
                          : "Attach StudioHost in Step 01 first to reveal the live token"
                      }
                      aria-label={revealKey ? "Hide API key" : "Reveal API key"}
                      onClick={() => setRevealKey((v) => !v)}
                      className={studioButtonClass("secondary", "xs")}
                    >
                      {revealKey ? (
                        <EyeOff className="h-3 w-3" aria-hidden="true" />
                      ) : (
                        <Eye className="h-3 w-3" aria-hidden="true" />
                      )}
                      {revealKey ? "Hide" : "Reveal"}
                    </button>
                    <button
                      type="button"
                      disabled={!resolvedLiveToken}
                      title={
                        resolvedLiveToken
                          ? "Copy live api-key.json"
                          : "Attach StudioHost in Step 01 first — avoids copying a placeholder key"
                      }
                      aria-label="Copy api-key.json"
                      onClick={() => {
                        if (apiKeyJsonForCopy) {
                          copyText("apikeyjson", apiKeyJsonForCopy, "api-key.json");
                        }
                      }}
                      className={studioButtonClass("secondary", "xs")}
                    >
                      {copiedId === "apikeyjson" ? "Copied" : "Copy"}
                    </button>
                    <button
                      type="button"
                      disabled={!resolvedLiveToken}
                      title={
                        resolvedLiveToken
                          ? "Download live api-key.json"
                          : "Attach StudioHost in Step 01 first — StudioHost writes the real api-key.json automatically"
                      }
                      aria-label="Download api-key.json"
                      onClick={() => {
                        if (!apiKeyJsonForCopy) return;
                        downloadTextFile("api-key.json", apiKeyJsonForCopy, "application/json");
                        setProgress((p) => ({ ...p, ide: true }));
                        onStatusMessage?.("Downloaded api-key.json.");
                      }}
                      className={studioButtonClass("primary", "xs")}
                    >
                      <Download className="h-3 w-3" aria-hidden="true" />
                      Download
                    </button>
                  </div>
                </div>
                <pre
                  aria-label="API key JSON preview"
                  className="overflow-x-auto bg-white px-3.5 py-3 font-mono text-[11px] leading-relaxed text-[#111317]"
                >
                  {apiKeyJsonPreview}
                </pre>
              </div>
            </div>
          </div>

          <p className="border-t border-[#eceef1] bg-[#f8f9fb] px-5 py-3 text-[11px] leading-relaxed text-slate-500">
            <code className="font-mono text-[#111317]">HiyelxProgram.execute()</code> reads{" "}
            <code className="font-mono text-[#111317]">api-key.json</code> automatically — no manual
            keys in code.
          </p>
        </article>
      </div>

      {/* STEP 03: VERIFY & RUN FIRST TEMPLATE MOVEMENT */}
      <article
        aria-label="Step 3: Verify and Run First Movement"
        className="overflow-hidden rounded-2xl border border-[#e2e5e9] bg-white shadow-2xs"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#eceef1] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-[#111317] font-mono text-[10.5px] font-semibold text-white">
              03
            </span>
            <div>
              <h2 className="text-[13px] font-semibold text-[#111317]">
                First Movement &amp; Starter Scripts
              </h2>
              <p className="text-[11px] text-slate-500">
                Run a calibrated Python script from your IDE and watch the robot respond live in{" "}
                <strong className="font-medium text-[#111317]">Operate</strong>.
              </p>
            </div>
          </div>

          {/* Focused Live Smoke Check (shown cleanly only when Online; no disabled clutter when Offline) */}
          <div
            aria-label="Live API verification sandbox"
            className="flex flex-wrap items-center gap-1.5"
          >
            {isOnline ? (
              <>
                {hasArm && (
                  <>
                    <button
                      type="button"
                      disabled={runningAction !== null}
                      onClick={() => {
                        const compId = explicitArmComp?.id ?? "arm-1";
                        const testValues =
                          robotLabel === "Kouros S5"
                            ? [0, -35, 55, 35, 0]
                            : [0, -30, 55, 0, 45, 0];
                        void handleRunQuickAction(
                          "wave",
                          "Test Move",
                          {
                            action: "move_joints",
                            component: compId,
                            units: "deg",
                            values: testValues,
                            label: "connect-test-move",
                          },
                          `await cell.move_joints(JointPose.degrees(${testValues.join(", ")}))`,
                        );
                      }}
                      className={studioButtonClass("secondary", "xs")}
                    >
                      <Play className="h-3 w-3" aria-hidden="true" />
                      Test Move
                    </button>
                    <button
                      type="button"
                      disabled={runningAction !== null}
                      onClick={() => {
                        const compId = explicitArmComp?.id ?? "arm-1";
                        void handleRunQuickAction(
                          "zero",
                          "Zero",
                          { action: "zero", component: compId },
                          `await machine.arm("${compId}").zero()`,
                        );
                      }}
                      className={studioButtonClass("secondary", "xs")}
                    >
                      Zero
                    </button>
                  </>
                )}
                {isPureAmr && (
                  <button
                    type="button"
                    disabled={runningAction !== null}
                    onClick={() =>
                      void handleRunQuickAction(
                        "zero-base",
                        "Zero Base",
                        { action: "zero" },
                        'await machine.base("mobile-base").stop()',
                      )
                    }
                    className={studioButtonClass("secondary", "xs")}
                  >
                    <Play className="h-3 w-3" aria-hidden="true" />
                    Zero Base
                  </button>
                )}
                <button
                  type="button"
                  disabled={runningAction !== null}
                  onClick={() =>
                    void handleRunQuickAction(
                      "safe-stop",
                      "Safe Stop",
                      { action: "safe_stop", reason: "Connect test safe stop" },
                      'await machine.safe_stop(reason="operator test")',
                    )
                  }
                  className={studioButtonClass("danger", "xs")}
                >
                  <ShieldAlert className="h-3 w-3" aria-hidden="true" />
                  Safe Stop
                </button>
              </>
            ) : (
              <span className="font-mono text-[10px] text-slate-400">
                Attach StudioHost in Step 01 to run live smoke tests
              </span>
            )}
          </div>
        </div>

        {/* Concise Live Command Feedback Log */}
        {actionLog.length > 0 && (
          <div className="border-b border-[#eceef1] bg-white px-4 py-2.5">
            <div
              aria-label="Connect API activity log"
              className="space-y-1 rounded-lg border border-[#eceef1] bg-[#fafafa] px-3 py-2 font-mono text-[10px] text-slate-600"
            >
              {actionLog.map((entry) => (
                <div key={entry.id} className="flex flex-wrap items-center gap-2">
                  <span className="text-slate-400">{entry.time}</span>
                  <span
                    className={`rounded px-1 font-semibold ${
                      entry.mode === "LIVE"
                        ? "bg-emerald-100 text-emerald-700"
                        : "bg-rose-100 text-rose-700"
                    }`}
                  >
                    {entry.mode}
                  </span>
                  <span className="font-semibold text-[#111317]">{entry.label}</span>
                  <span>{entry.detail}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 3 Unified HIYELX v2.0 Starter Templates */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#eceef1] bg-white px-5 py-3">
          <StudioTabBar<TemplateId>
            ariaLabel="Python starter script recipes"
            size="sm"
            activeId={activeTemplate.id}
            onChange={(nextId) => {
              setActiveTemplateId(nextId);
              setWriteScriptFeedback(null);
            }}
            tabs={templates.map((tpl) => ({ id: tpl.id, label: tpl.label }))}
          />
          <div className="flex flex-wrap items-center gap-1.5">
            {projectSync?.enabled && onWriteProjectFile && (
              <button
                type="button"
                disabled={writingToIde}
                aria-label={`Save ${activeTemplate.filename} to IDE folder`}
                onClick={() => {
                  void (async () => {
                    setWritingToIde(true);
                    const forceOverwrite =
                      writeScriptFeedback?.filename === activeTemplate.filename &&
                      writeScriptFeedback.status === "exists";
                    const res = await onWriteProjectFile(
                      activeTemplate.filename,
                      activeTemplate.code,
                      forceOverwrite,
                    );
                    setWritingToIde(false);
                    if (res.ok) {
                      setProgress((p) => ({ ...p, script: true }));
                      setWriteScriptFeedback({
                        filename: activeTemplate.filename,
                        status: "saved",
                        message: `Saved ${activeTemplate.filename} to your connected local workspace.`,
                      });
                      onStatusMessage?.(
                        `Saved ${activeTemplate.filename} to your local workspace.`,
                      );
                    } else if (res.conflict) {
                      setWriteScriptFeedback({
                        filename: activeTemplate.filename,
                        status: "exists",
                        message: `${activeTemplate.filename} already exists in your local workspace — click again to overwrite.`,
                      });
                    } else {
                      setWriteScriptFeedback({
                        filename: activeTemplate.filename,
                        status: "error",
                        message: res.error ?? `Could not write ${activeTemplate.filename}.`,
                      });
                    }
                  })();
                }}
                className={studioButtonClass("primary", "xs")}
              >
                <FolderCode className="h-3 w-3" aria-hidden="true" />
                {writeScriptFeedback?.filename === activeTemplate.filename &&
                writeScriptFeedback.status === "exists"
                  ? `Overwrite ${activeTemplate.filename}`
                  : "Save to Workspace"}
              </button>
            )}
            {projectSync?.enabled && onWriteProjectFile && (
              <button
                type="button"
                disabled={writingToIde}
                aria-label={`Save ${activeTemplate.filename} to scenes folder`}
                title={`Save as scenes/${activeTemplate.filename} so Operate discovers and runs it directly`}
                onClick={() => {
                  void (async () => {
                    const scenePath = `scenes/${activeTemplate.filename}`;
                    setWritingToIde(true);
                    const forceOverwrite =
                      writeScriptFeedback?.filename === scenePath &&
                      writeScriptFeedback.status === "exists";
                    const res = await onWriteProjectFile(
                      scenePath,
                      activeTemplate.code,
                      forceOverwrite,
                    );
                    setWritingToIde(false);
                    if (res.ok) {
                      setProgress((p) => ({ ...p, script: true }));
                      setWriteScriptFeedback({
                        filename: scenePath,
                        status: "saved",
                        message: `Saved ${scenePath} to your connected workspace — runnable from Operate!`,
                      });
                      onStatusMessage?.(`Saved ${scenePath} to your local workspace.`);
                    } else if (res.conflict) {
                      setWriteScriptFeedback({
                        filename: scenePath,
                        status: "exists",
                        message: `${scenePath} already exists — click again to overwrite.`,
                      });
                    } else {
                      setWriteScriptFeedback({
                        filename: scenePath,
                        status: "error",
                        message: res.error ?? `Could not write ${scenePath}.`,
                      });
                    }
                  })();
                }}
                className={studioButtonClass("secondary", "xs")}
              >
                <FolderCode className="h-3 w-3 text-emerald-600" aria-hidden="true" />
                {writeScriptFeedback?.filename === `scenes/${activeTemplate.filename}` &&
                writeScriptFeedback.status === "exists"
                  ? `Overwrite scenes/${activeTemplate.filename}`
                  : "Save to scenes/"}
              </button>
            )}
            <button
              type="button"
              aria-label="Copy Python connect script"
              onClick={() => copyText("script", activeTemplate.code, activeTemplate.filename)}
              className={studioButtonClass("secondary", "xs")}
            >
              {copiedId === "script" ? (
                <Check className="h-3 w-3 text-emerald-600" aria-hidden="true" />
              ) : (
                <Copy className="h-3 w-3" aria-hidden="true" />
              )}
              {copiedId === "script" ? "Copied" : "Copy Script"}
            </button>
            <button
              type="button"
              aria-label={`Download ${activeTemplate.filename}`}
              onClick={() => {
                downloadTextFile(activeTemplate.filename, activeTemplate.code, "text/x-python");
                setProgress((p) => ({ ...p, script: true }));
                onStatusMessage?.(`Downloaded ${activeTemplate.filename}.`);
              }}
              className={studioButtonClass(projectSync?.enabled ? "secondary" : "primary", "xs")}
            >
              <Download className="h-3 w-3" aria-hidden="true" />
              {activeTemplate.filename}
            </button>
          </div>
        </div>

        {writeScriptFeedback && writeScriptFeedback.filename === activeTemplate.filename && (
          <div
            role="status"
            className={`border-b px-5 py-2 font-mono text-[10.5px] ${
              writeScriptFeedback.status === "saved"
                ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                : writeScriptFeedback.status === "exists"
                  ? "border-amber-200 bg-amber-50 text-amber-900"
                  : "border-rose-200 bg-rose-50 text-rose-800"
            }`}
          >
            {writeScriptFeedback.message}
          </div>
        )}

        {/* Standardized Recipe Summary + Copyable Dark Run Terminal Strip (matches Step 01 & 02) */}
        <div className="space-y-3 border-b border-[#eceef1] bg-[#f8f9fb] px-5 py-3.5">
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600">
            <span
              aria-label="Working environment calibration summary"
              className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-mono text-[10px] font-medium text-emerald-700"
            >
              Scene Synced · {envCalibration.summary}
            </span>
            <span className="rounded-md border border-[#e2e5e9] bg-white px-2 py-0.5 font-mono text-[10px] font-medium text-[#111317]">
              {activeTemplate.filename}
            </span>
            <span className="text-slate-600">{activeTemplate.goal}</span>
          </div>

          <div
            aria-label="Starter script run command"
            className="overflow-hidden rounded-xl border border-[#1e293b] bg-[#0f1217]"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5">
              <div className="flex min-w-0 items-center gap-2.5 overflow-x-auto">
                <Terminal className="h-3.5 w-3.5 shrink-0 text-sky-400" aria-hidden="true" />
                <code
                  aria-label="Run script command preview"
                  className="whitespace-nowrap font-mono text-[11.5px] text-sky-300"
                >
                  <span className="mr-1.5 select-none text-slate-500">$</span>
                  {activeTemplate.runCommand}
                </code>
              </div>
              <button
                type="button"
                aria-label="Copy run command"
                onClick={() => copyText("run-cmd", activeTemplate.runCommand, activeTemplate.runCommand)}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 font-mono text-[10px] font-medium text-slate-200 transition hover:border-sky-400 hover:text-white"
              >
                {copiedId === "run-cmd" ? (
                  <Check className="h-3 w-3 text-emerald-400" aria-hidden="true" />
                ) : (
                  <Copy className="h-3 w-3" aria-hidden="true" />
                )}
                {copiedId === "run-cmd" ? "Copied" : "Copy"}
              </button>
            </div>
          </div>
        </div>

        <div className="max-h-[380px] overflow-auto">
          <HighlightedCodeView
            ariaLabel="Python connect script preview"
            language="python"
            theme="light"
            value={activeTemplate.code}
          />
        </div>

        {/* Clean Single-Row Footer to Operate */}
        {onOpenOperate && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#e2e5e9] bg-[#f8f9fb] px-5 py-3">
            <span className="text-[11px] text-slate-500">
              All 3 starter scripts follow the <code className="font-mono text-[#111317]">HiyelxProgram</code>{" "}
              standard — streaming live 50 Hz motion to Operate &amp; recording runs in Observe.
            </span>
            <button
              type="button"
              onClick={onOpenOperate}
              className={studioButtonClass("primary", "sm", "font-semibold")}
            >
              Watch Live in Operate
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        )}
      </article>
    </section>
  );
}
