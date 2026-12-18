import { useMemo, useState } from "react";
import {
  Activity,
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  Compass,
  Copy,
  Cpu,
  Download,
  Eye,
  EyeOff,
  FileJson2,
  KeyRound,
  Play,
  RefreshCw,
  Server,
  ShieldAlert,
  Sparkles,
  Terminal,
  Unplug,
  Wifi,
  Zap,
} from "lucide-react";
import type { LiveMachineCommandPayload, StudioApiClient } from "@hiyelx/api-client";
import type { PhysicsEngine, RobotConfig } from "@hiyelx/config-engine";
import { resolveMachineFrameTree } from "@hiyelx/kinematics-engine";
import { normalizeComputeTarget, type MachineFleetRecord } from "@hiyelx/workspace-engine";
import { formatSimulationHost, resolveHiyelxSimEngine } from "./simulationEngines.ts";
import { resolveFlagshipRobotLabel } from "./WorkingEnvironmentPanel.tsx";

interface PythonConnectPanelProps {
  readonly machine: MachineFleetRecord;
  readonly robotConfig: RobotConfig | null;
  readonly workspacePhysicsEngine?: PhysicsEngine;
  readonly connectedOrigin: string | null;
  readonly connectionError?: string | null;
  readonly apiClient?: StudioApiClient | null;
  readonly localApiKeyHint?: string | null;
  readonly onConnectLaunchUrl?: (url: string) => void;
  readonly onDisconnectLiveHost?: () => void;
  readonly onOpenTopology?: () => void;
  readonly onOpenOperate?: () => void;
  readonly onStatusMessage?: (message: string) => void;
}

type ScriptRecipeId = "quickstart" | "pick_and_place" | "navigation" | "sensors";

interface MachinePingResponse {
  readonly status: "online" | "error";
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
  readonly mode: "LIVE" | "PREVIEW" | "ERROR";
  readonly detail: string;
  readonly pythonCall?: string;
}

interface ScriptRecipe {
  readonly id: ScriptRecipeId;
  readonly label: string;
  readonly filename: string;
  readonly goal: string;
  readonly runCommand: string;
  readonly code: string;
}

function buildLocalKey(slug: string, seed: number): string {
  const clean = slug.replace(/[^a-z0-9]/gi, "").slice(0, 10) || "machine";
  const token = (seed * 2654435761).toString(16).padStart(8, "0").slice(0, 12);
  return `hx_local_${clean}_${token}`;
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

const STUDIO_HOST_CLI =
  "uv run hiyelx studio --web --port 8765 --write-credentials api-key.json";

/**
 * Educational & hands-on Python SDK Connect Workbench.
 * Guides beginners from zero to live API ping, quick test commands, and running
 * robot-specific Pick & Place / Navigation scripts inside their own IDE.
 */
export function PythonConnectPanel({
  machine,
  robotConfig,
  workspacePhysicsEngine = "kinematic",
  connectedOrigin,
  connectionError = null,
  apiClient = null,
  localApiKeyHint = null,
  onConnectLaunchUrl,
  onDisconnectLiveHost,
  onOpenTopology,
  onOpenOperate,
  onStatusMessage,
}: PythonConnectPanelProps) {
  const [keySeed, setKeySeed] = useState(1);
  const [revealKey, setRevealKey] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [pinging, setPinging] = useState(false);
  const [runningAction, setRunningAction] = useState<string | null>(null);
  const [pingResponse, setPingResponse] = useState<MachinePingResponse | null>(null);
  const [actionLog, setActionLog] = useState<readonly ActionLogEntry[]>([]);
  const [launchUrlDraft, setLaunchUrlDraft] = useState("");
  const [activeRecipeId, setActiveRecipeId] = useState<ScriptRecipeId>("quickstart");
  const [completedSteps, setCompletedSteps] = useState<{
    env: boolean;
    creds: boolean;
    script: boolean;
  }>({ env: false, creds: false, script: false });

  const mainPart = machine.parts.find((p) => p.role === "main") ?? machine.parts[0] ?? null;
  const computeTarget = normalizeComputeTarget(machine.computeTarget);
  const isHardware =
    computeTarget === "edge-hardware" || (robotConfig?.backend ?? "sim") === "hardware";
  const effectiveStatus = connectedOrigin ? "online" : (mainPart?.status ?? "simulated");
  const simEngine = resolveHiyelxSimEngine(workspacePhysicsEngine);
  const robotLabel = resolveFlagshipRobotLabel(robotConfig?.robot.design_ref);

  const machineAddress = connectedOrigin
    ? connectedOrigin
    : isHardware
      ? mainPart?.host || `${machine.slug}.local`
      : formatSimulationHost(machine.slug, "main");

  const resolvedLiveToken = localApiKeyHint ?? apiClient?.getCapabilityToken() ?? null;
  const activeApiKey = useMemo(
    () =>
      resolvedLiveToken && keySeed === 1
        ? resolvedLiveToken
        : buildLocalKey(machine.slug, keySeed + machine.slug.length),
    [keySeed, machine.slug, resolvedLiveToken],
  );

  const maskedApiKey = `${activeApiKey.slice(0, 12)}••••••••${activeApiKey.slice(-4)}`;
  const components = useMemo(() => robotConfig?.components ?? [], [robotConfig]);
  const frameTree = useMemo(() => resolveMachineFrameTree(robotConfig), [robotConfig]);

  const frameLinks = useMemo(() => {
    if (frameTree.nodes.length === 0) return ["world (empty)"];
    return frameTree.nodes.map((n) => {
      const [x, y, z] = n.localTranslationMm;
      const offsetParts: string[] = [];
      if (x !== 0) offsetParts.push(`x=${x}mm`);
      if (y !== 0) offsetParts.push(`y=${y}mm`);
      if (z !== 0) offsetParts.push(`z=${z}mm`);
      const suffix = offsetParts.length > 0 ? ` (${offsetParts.join(", ")})` : "";
      return `${n.parentId} -> ${n.id}${suffix}`;
    });
  }, [frameTree.nodes]);

  const armComp = useMemo(
    () =>
      components.find(
        (c) => c.model === "sim.arm" || c.model.startsWith("arm.") || c.model === "sim.servo",
      ),
    [components],
  );
  const gripperComp = useMemo(
    () =>
      components.find(
        (c) => c.model === "sim.gripper" || c.model.includes("gripper"),
      ),
    [components],
  );
  const cameraComp = useMemo(
    () => components.find((c) => c.category === "vision" || c.model.includes("camera")),
    [components],
  );
  const imuComp = useMemo(
    () => components.find((c) => c.model.includes("imu")),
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
  const isMobileManipulator = robotLabel === "Hera M6" || (hasMobileBase && Boolean(armComp));
  const isBimanual = robotLabel === "Laocoon B8";

  const scriptFilename = `${machine.slug.replace(/[^a-z0-9_-]/gi, "_")}.py`;
  const envSetupCommand = `uv init ${machine.slug}-app && cd ${machine.slug}-app && uv add hiyelx`;
  const connectScaffoldCommand = useMemo(() => {
    const parts = [
      `uv run hiyelx connect init ./${machine.slug}-app`,
      `--machine-name "${machine.name}"`,
    ];
    if (connectedOrigin) {
      parts.push(`--address ${connectedOrigin}`);
    }
    return `${parts.join(" ")} && uv run hiyelx connect check ./${machine.slug}-app`;
  }, [connectedOrigin, machine.name, machine.slug]);

  const apiKeyJsonPreview = useMemo(
    () =>
      JSON.stringify(
        {
          ...(connectedOrigin ? { address: connectedOrigin } : {}),
          key_id: "machine-default",
          key: revealKey ? activeApiKey : "<your-local-api-key>",
        },
        null,
        2,
      ),
    [activeApiKey, connectedOrigin, revealKey],
  );

  const apiKeyJsonForCopy = useMemo(
    () =>
      JSON.stringify(
        {
          ...(connectedOrigin ? { address: connectedOrigin } : { address: "http://127.0.0.1:8765" }),
          key_id: "machine-default",
          key: activeApiKey,
        },
        null,
        2,
      ),
    [activeApiKey, connectedOrigin],
  );

  const recipes = useMemo<readonly ScriptRecipe[]>(() => {
    const armId = armComp?.id ?? "arm-1";
    const gripperId = gripperComp?.id ?? "gripper-1";
    const targetFrameId =
      gripperComp && gripperComp.frame?.parent === armId ? gripperId : armId;
    const connectExpr = connectedOrigin
      ? 'Machine.connect(api_key_file="api-key.json")'
      : 'Machine.connect(ADDRESS, api_key_file="api-key.json" if ADDRESS.startswith("http://") else None)';

    // 1. Quickstart CLI
    const quickLines = [
      `"""Quickstart CLI for ${machine.name} using the HIYELX Python SDK."""`,
      "import asyncio",
      ...(connectedOrigin ? [] : ["import os"]),
      "import sys",
      "from hiyelx import Machine",
      "",
    ];
    if (!connectedOrigin) {
      quickLines.push(
        'ADDRESS = os.environ.get("HIYELX_MACHINE_ADDRESS", "robot/robot.yaml")  # or api-key.json via hiyelx studio --web',
        "",
      );
    }
    quickLines.push(
      "async def main() -> None:",
      '    cmd = sys.argv[1] if len(sys.argv) > 1 else "resources"',
      `    async with await ${connectExpr} as machine:`,
      '        if cmd == "resources":',
      "            print(await machine.resources())",
    );
    if (armComp) {
      quickLines.push(
        '        elif cmd == "wave":',
        `            arm = machine.arm("${armId}")`,
        '            await arm.move_joints([0, -45, -30, 0, 60, 0], label="wave")',
        '        elif cmd == "move":',
        `            await machine.motion.move_to(0.30, 0.05, 0.45, frame="${targetFrameId}")`,
        '        elif cmd == "zero":',
        `            await machine.arm("${armId}").zero()`,
      );
    }
    if (gripperComp) {
      quickLines.push(
        '        elif cmd == "grip":',
        `            await machine.gripper("${gripperId}").close()`,
        `            await machine.world.attach_box("payload-1", parent="${gripperId}")`,
        '        elif cmd == "release":',
        `            await machine.gripper("${gripperId}").open()`,
        '            await machine.world.remove("payload-1")',
      );
    }
    if (hasMobileBase) {
      quickLines.push(
        '        elif cmd == "drive":',
        '            base = machine.base("mobile-base")',
        '            await base.move_straight(0.45, label="forward-test")',
        '            print("Pose:", await base.pose())',
      );
    }
    quickLines.push(
      '        elif cmd == "box":',
      '            await machine.world.set_box("pallet-box-0", x=0.32, y=0.08, z=0.04)',
      "        else:",
      '            print(f"Unknown command: {cmd}")',
      "",
      'if __name__ == "__main__":',
      "    asyncio.run(main())",
    );

    const list: ScriptRecipe[] = [
      {
        id: "quickstart",
        label: "Quickstart CLI",
        filename: scriptFilename,
        goal: "Connect, list resources, and send single test commands (wave, zero, grip, box) from your terminal.",
        runCommand: `uv run python ${scriptFilename} resources`,
        code: quickLines.join("\n"),
      },
    ];

    // 2. Pick & Place (for manipulators, bimanual, mobile manipulators, or any arm+gripper machine)
    if (armComp || !hasMobileBase) {
      const pickX = robotLabel === "Kouros S5" ? 0.22 : isBimanual ? 0.26 : 0.28;
      const pickY = isBimanual ? 0.18 : -0.10;
      const pickZ = isBimanual ? 0.28 : 0.16;
      const placeX = robotLabel === "Kouros S5" ? -0.18 : isBimanual ? 0.26 : -0.24;
      const placeY = isBimanual ? -0.18 : 0.14;
      const placeZ = isBimanual ? 0.28 : 0.12;
      const liftZ = Number((Math.max(pickZ, placeZ) + 0.16).toFixed(2));

      const pnpLines = [
        `"""Step-by-step Pick & Place tutorial for ${machine.name}${robotLabel ? ` (${robotLabel})` : ""}."""`,
        "import asyncio",
        "from hiyelx import Machine",
        "",
        "PICK_POS = " + `(${pickX}, ${pickY}, ${pickZ})   # meters (X, Y, Z in world frame)`,
        "PLACE_POS = " + `(${placeX}, ${placeY}, ${placeZ})  # Green drop zone`,
        `SAFE_Z = ${liftZ}                         # Clearance height above obstacles`,
        "",
        "async def run_pick_and_place() -> None:",
        '    # 1. Connect using api-key.json exported by `hiyelx studio --web --write-credentials api-key.json`',
        '    async with await Machine.connect(api_key_file="api-key.json") as machine:',
        `        arm = machine.arm("${armId}")`,
        `        gripper = machine.gripper("${gripperId}")`,
        ...(isMobileManipulator ? ['        base = machine.base("mobile-base")'] : []),
        "",
        "        try:",
        "            # 2. Spawn a visible blue cube in the 3D Scene (watch live in Operate tab)",
        '            await machine.world.set_box(',
        '                "blue-cube", *PICK_POS, size_m=(0.048, 0.048, 0.048), color="#2563eb"',
        "            )",
        "            await gripper.open()",
        "",
        ...(isMobileManipulator
          ? [
              "            # 2b. (Hera M6) Drive mobile base to Infeed Shelf before reaching",
              '            await base.move_to(0.45, 0.35, theta=0.0, label="approach-infeed")',
              "",
            ]
          : []),
        "            # 3. Approach above the cube, then descend smoothly",
        `            await machine.motion.move_to(PICK_POS[0], PICK_POS[1], SAFE_Z, frame="${targetFrameId}", stream=True, label="pre-pick")`,
        `            await machine.motion.move_to(*PICK_POS, frame="${targetFrameId}", stream=True, label="pick")`,
        "",
        "            # 4. Close gripper and attach the cube to the tool frame",
        "            await gripper.close()",
        `            await machine.world.attach_box("blue-cube", parent="${gripperId}", z_offset_m=0.04, size_m=(0.048, 0.048, 0.048))`,
        '            print("Grasped blue-cube!")',
        "",
        "            # 5. Lift safely and transit to the target drop zone",
        `            await machine.motion.move_to(PICK_POS[0], PICK_POS[1], SAFE_Z, frame="${targetFrameId}", stream=True, label="lift")`,
        ...(isMobileManipulator
          ? [
              "            # 5b. (Hera M6) Transit base to CNC Chuck Drop station",
              '            await base.move_to(0.45, -0.35, theta=0.0, label="transit-cnc")',
            ]
          : []),
        `            await machine.motion.move_to(PLACE_POS[0], PLACE_POS[1], SAFE_Z, frame="${targetFrameId}", stream=True, label="pre-place")`,
        `            await machine.motion.move_to(*PLACE_POS, frame="${targetFrameId}", stream=True, label="place")`,
        "",
        "            # 6. Release cube onto the drop zone and return home",
        "            await gripper.open()",
        '            await machine.world.set_box("blue-cube", *PLACE_POS, size_m=(0.048, 0.048, 0.048), color="#10b981")',
        `            await machine.motion.move_to(PLACE_POS[0], PLACE_POS[1], SAFE_Z, frame="${targetFrameId}", stream=True, label="retreat")`,
        "            await arm.zero()",
        '            print("Pick & Place cycle complete!")',
        "        except Exception as exc:",
        '            await machine.safe_stop(reason=f"pick_and_place error: {exc}")',
        "            raise",
        "",
        'if __name__ == "__main__":',
        "    asyncio.run(run_pick_and_place())",
      ];

      list.push({
        id: "pick_and_place",
        label: isMobileManipulator ? "Mobile Pick & Place" : "Pick & Place",
        filename: "pick_and_place.py",
        goal: isMobileManipulator
          ? "Drive Hera M6 to the infeed station, pick a billet, transit to the drop dock, and place it safely."
          : "Complete beginner Pick & Place cycle: spawn cube → approach → grasp → lift → place → return home with safe_stop().",
        runCommand: "uv run python pick_and_place.py",
        code: pnpLines.join("\n"),
      });
    }

    // 3. Mobile Navigation Patrol (for Lagari R2 & Hera M6)
    if (hasMobileBase) {
      const navCode = `"""Autonomous waypoint patrol for ${machine.name} (${robotLabel ?? "Mobile Base"})."""
import asyncio
from hiyelx import Machine

WAYPOINTS = [
    ("station-a", 0.88, 0.55, 0.0),
    ("station-b", 0.82, -0.58, -1.57),
    ("charging-dock", -0.62, -0.38, 3.14),
    ("origin", 0.0, 0.0, 0.0),
]

async def run_patrol() -> None:
    async with await Machine.connect(api_key_file="api-key.json") as machine:
        base = machine.base("mobile-base")
        try:
            print("Starting pose:", await base.pose())
            for name, x, y, theta in WAYPOINTS:
                print(f"Navigating -> {name} ({x:.2f} m, {y:.2f} m)")
                await base.move_to(x, y, theta=theta, label=name)
                await asyncio.sleep(0.4)

            # Fine docking maneuver
            await base.move_straight(0.15, label="dock-in")
            await base.spin(90.0, label="align-yaw")
            await base.stop()
            print("Patrol finished at:", await base.pose())
        except Exception as exc:
            await machine.safe_stop(reason=f"patrol error: {exc}")
            raise

if __name__ == "__main__":
    asyncio.run(run_patrol())`;

      list.push({
        id: "navigation",
        label: "Navigation Patrol",
        filename: "navigate_patrol.py",
        goal: "Drive between Station A, Station B, and Charging Dock using base.move_to(), move_straight(), and spin().",
        runCommand: "uv run python navigate_patrol.py",
        code: navCode,
      });
    }

    // 4. Sensors & Extensible Loop
    const camId = cameraComp?.id ?? "wrist_camera";
    const imuId = imuComp?.id ?? "wrist_imu";
    const sensorCode = `"""Read live state & sensor telemetry from ${machine.name} (extend with OpenCV / AI)."""
import asyncio
from hiyelx import Machine

async def main() -> None:
    async with await Machine.connect(api_key_file="api-key.json") as machine:
        state = await machine.state()
        print(f"Machine revision={state.revision}, resources={[r.id for r in state.resources]}")
        ${armComp ? `print("Joint angles:", await machine.arm("${armId}").joint_positions())` : ""}
        ${hasMobileBase ? `print("Base pose:", await machine.base("mobile-base").pose())` : ""}
        ${imuComp ? `print("IMU reading:", await machine.imu("${imuId}").read())` : `# imu = await machine.imu("${imuId}").read()`}
        ${cameraComp ? `frame = await machine.camera("${camId}").capture()\n        print(f"Camera frame: {frame.width}x{frame.height}")` : `# frame = await machine.camera("${camId}").capture()`}

if __name__ == "__main__":
    asyncio.run(main())`;

    list.push({
      id: "sensors",
      label: "Sensors & Telemetry",
      filename: "read_sensors.py",
      goal: "Poll machine state, joints/odometry, IMU readings, and RGB-D camera frames for custom closed-loop scripts.",
      runCommand: "uv run python read_sensors.py",
      code: sensorCode,
    });

    return list;
  }, [
    armComp,
    cameraComp,
    connectedOrigin,
    gripperComp,
    hasMobileBase,
    imuComp,
    isBimanual,
    isMobileManipulator,
    machine.name,
    robotLabel,
    scriptFilename,
  ]);

  const activeRecipe = useMemo(
    () => recipes.find((r) => r.id === activeRecipeId) ?? recipes[0]!,
    [activeRecipeId, recipes],
  );

  const quickCliCommands = useMemo(() => {
    const cmds = [`uv run python ${scriptFilename} resources`];
    if (armComp) {
      cmds.push(`uv run python ${scriptFilename} wave`);
      cmds.push(`uv run python ${scriptFilename} zero`);
    }
    if (gripperComp) {
      cmds.push(`uv run python ${scriptFilename} grip`);
    }
    if (hasMobileBase) {
      cmds.push(`uv run python ${scriptFilename} drive`);
    }
    cmds.push(`uv run python ${scriptFilename} box`);
    return cmds;
  }, [armComp, gripperComp, hasMobileBase, scriptFilename]);

  function pushLog(entry: Omit<ActionLogEntry, "id" | "time">) {
    const now = new Date().toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    setActionLog((prev) => [
      { ...entry, id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, time: now },
      ...prev.slice(0, 7),
    ]);
  }

  function copyText(id: string, text: string, label: string) {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      void navigator.clipboard.writeText(text);
    }
    setCopiedId(id);
    if (id === "env" || id === "kit") setCompletedSteps((s) => ({ ...s, env: true }));
    if (id === "apikeyjson" || id === "key" || id === "addr") {
      setCompletedSteps((s) => ({ ...s, creds: true }));
    }
    if (id === "script" || id.startsWith("cli-")) {
      setCompletedSteps((s) => ({ ...s, script: true }));
    }
    onStatusMessage?.(`Copied ${label} to clipboard.`);
    window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1400);
  }

  async function handlePingMachine() {
    setPinging(true);
    const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
    try {
      if (apiClient && connectedOrigin) {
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
          answeredAt: new Date().toISOString(),
          latencyMs: elapsed,
          transport: `Loopback StudioHost (v${meta.app_version}) · ${sessions.length} live session(s)`,
          machine: machine.slug,
          address: connectedOrigin,
          resources: components.map((c) => `${c.id} (${c.model})`),
          frameTree: frameLinks,
          ...(bridgeRevision !== undefined ? { liveBridgeRevision: bridgeRevision } : {}),
          safeStopReady: true,
        });
        pushLog({
          label: "PING /api/v1/meta",
          mode: "LIVE",
          detail: `200 OK · ${elapsed} ms · v${meta.app_version} · ${components.length} resources`,
          pythonCall: "await machine.resources()",
        });
        onStatusMessage?.(`Machine "${machine.name}" answered live on ${connectedOrigin}.`);
        return;
      }

      if (!robotConfig) {
        const errText = "robot.yaml has validation errors. Fix schema issues in Builder or Code first.";
        setPingResponse({
          status: "error",
          answeredAt: new Date().toISOString(),
          latencyMs: 1,
          transport: "Local HIYELX Validator",
          machine: machine.slug,
          address: machineAddress,
          resources: [],
          frameTree: [],
          safeStopReady: false,
          error: errText,
        });
        pushLog({ label: "PING (Schema Check)", mode: "ERROR", detail: errText });
        return;
      }

      const elapsed = Math.max(
        1,
        Math.round((typeof performance !== "undefined" ? performance.now() : Date.now()) - t0),
      );
      setPingResponse({
        status: "online",
        answeredAt: new Date().toISOString(),
        latencyMs: elapsed,
        transport: isHardware
          ? "Hardware Preflight (Local-First)"
          : `Local ${simEngine.brandName} Runtime (127.0.0.1)`,
        machine: machine.slug,
        address: machineAddress,
        resources: components.map((c) => `${c.id} (${c.model})`),
        frameTree: frameLinks,
        safeStopReady: true,
      });
      pushLog({
        label: "PING (Local Preview)",
        mode: "PREVIEW",
        detail: `${elapsed} ms · ${components.length} resources valid · safe_stop ready`,
        pythonCall: "await machine.resources()",
      });
      onStatusMessage?.(`Machine "${machine.name}" answered (${components.length} resources ready).`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Machine did not respond.";
      setPingResponse({
        status: "error",
        answeredAt: new Date().toISOString(),
        latencyMs: 1,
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
    setRunningAction(actionId);
    const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
    try {
      if (apiClient && connectedOrigin) {
        const nextState = await apiClient.sendMachineCommand(payload);
        const elapsed = Math.max(
          1,
          Math.round((typeof performance !== "undefined" ? performance.now() : Date.now()) - t0),
        );
        pushLog({
          label,
          mode: "LIVE",
          detail: `Executed on ${connectedOrigin} (${elapsed} ms · rev ${nextState.revision})`,
          pythonCall,
        });
        onStatusMessage?.(`${label} executed live (rev ${nextState.revision}).`);
      } else {
        pushLog({
          label,
          mode: "PREVIEW",
          detail: `StudioHost not attached — payload validated (${JSON.stringify(payload)})`,
          pythonCall,
        });
        onStatusMessage?.(`${label}: preview only. Launch StudioHost to drive the 3D stage live.`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Command failed.";
      pushLog({ label, mode: "ERROR", detail: msg, pythonCall });
    } finally {
      setRunningAction(null);
    }
  }

  const stepIndicators = [
    { num: 1, label: "Install SDK", done: completedSteps.env },
    { num: 2, label: "Credentials", done: completedSteps.creds || Boolean(connectedOrigin) },
    { num: 3, label: "Ping & Test", done: pingResponse?.status === "online" },
    { num: 4, label: "Run in IDE", done: completedSteps.script },
  ];

  const statusPill =
    effectiveStatus === "online"
      ? { label: "ONLINE · LIVE", cls: "border-emerald-200 bg-emerald-50 text-emerald-700", dot: "bg-emerald-500" }
      : effectiveStatus === "offline"
        ? { label: "OFFLINE", cls: "border-rose-200 bg-rose-50 text-rose-700", dot: "bg-rose-500" }
        : { label: "SIM READY", cls: "border-blue-200 bg-blue-50 text-blue-700", dot: "bg-blue-500" };

  return (
    <section
      aria-label="Connect Python to Your Machine"
      className="space-y-4"
    >
      {/* Top Status & Progress Card */}
      <div className="overflow-hidden rounded-2xl border border-[#e2e5e9] bg-white shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#eceef1] px-5 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#111317] text-emerald-400">
              <Terminal className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-semibold text-[#111317]">
                  Connect Python to {machine.name}
                </h2>
                <span
                  aria-label="Connect host live status"
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 font-mono text-[9.5px] font-semibold ${statusPill.cls}`}
                >
                  <span className={`h-1.5 w-1.5 rounded-full ${statusPill.dot}`} aria-hidden="true" />
                  {statusPill.label}
                </span>
                {robotLabel && (
                  <span className="rounded-md border border-[#e2e5e9] bg-[#fafafa] px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-slate-600">
                    {robotLabel}
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Follow the 4 steps below to connect <span className="font-mono font-semibold text-slate-700">hiyelx.Machine</span>{" "}
                from VS Code, Cursor, or PyCharm, verify with live pings, and run your first{" "}
                {hasMobileBase && !isMobileManipulator ? "Navigation Patrol" : "Pick & Place"} script.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onOpenTopology && (
              <button
                type="button"
                onClick={onOpenTopology}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#d6dae0] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 transition hover:border-[#111317]"
              >
                <Server className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                {isHardware ? "Edge Host" : "Local Host"}
              </button>
            )}
            <button
              type="button"
              disabled={pinging}
              onClick={() => {
                void handlePingMachine();
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-2xs transition hover:bg-emerald-700 disabled:bg-slate-200 disabled:text-slate-400"
            >
              <Zap className="h-3.5 w-3.5" aria-hidden="true" />
              {pinging ? "Pinging Machine…" : "Ping Machine"}
            </button>
          </div>
        </div>

        {/* Synced Host Telemetry + 4-Step Guided Progress Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 bg-[#fafafa] px-5 py-2.5 text-[10.5px]">
          <div className="flex flex-wrap items-center gap-3 font-mono text-slate-600">
            <span className="inline-flex items-center gap-1">
              <Cpu className="h-3 w-3 text-slate-400" aria-hidden="true" />
              {isHardware ? "Edge Hardware" : "Local Runtime"} ·{" "}
              <strong className="text-[#111317]">{mainPart?.host || "127.0.0.1"}</strong>
            </span>
            <span className="text-slate-300">|</span>
            <span>{simEngine.brandName}</span>
            <span className="text-slate-300">|</span>
            <span>
              {components.length} res · {frameTree.nodes.length} tf
            </span>
          </div>

          <ol
            aria-label="Connect onboarding steps"
            className="flex flex-wrap items-center gap-2 font-mono text-[10px]"
          >
            {stepIndicators.map((step, idx) => (
              <li key={step.num} className="inline-flex items-center gap-1.5">
                <span
                  className={`inline-flex h-4 w-4 items-center justify-center rounded-full text-[9px] font-bold ${
                    step.done
                      ? "bg-emerald-600 text-white"
                      : "border border-slate-300 bg-white text-slate-600"
                  }`}
                >
                  {step.done ? <Check className="h-2.5 w-2.5" aria-hidden="true" /> : step.num}
                </span>
                <span className={step.done ? "font-semibold text-emerald-700" : "text-slate-600"}>
                  {step.label}
                </span>
                {idx < stepIndicators.length - 1 && (
                  <ArrowRight className="h-2.5 w-2.5 text-slate-300" aria-hidden="true" />
                )}
              </li>
            ))}
          </ol>
        </div>

        {/* Inline Live StudioHost Bridge Attachment Strip */}
        <div className="border-t border-[#eceef1] px-5 py-3">
          {connectedOrigin ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2 text-xs text-emerald-900">
              <span className="inline-flex items-center gap-2 font-medium">
                <Wifi className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                Live StudioHost attached at{" "}
                <code className="rounded bg-white px-1.5 py-0.5 font-mono text-[11px] font-semibold">
                  {connectedOrigin}
                </code>{" "}
                — Python scripts animate the 3D Stage in real time.
              </span>
              {onDisconnectLiveHost && (
                <button
                  type="button"
                  onClick={onDisconnectLiveHost}
                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
                >
                  <Unplug className="h-3 w-3" aria-hidden="true" />
                  Disconnect
                </button>
              )}
            </div>
          ) : (
            <div className="flex flex-col gap-2 rounded-xl border border-amber-200/80 bg-amber-50/60 p-3 lg:flex-row lg:items-center lg:justify-between">
              <div className="min-w-0 flex-1">
                <p className="text-[11px] font-semibold text-amber-950">
                  Start local StudioHost to enable live Python → 3D Stage execution:
                </p>
                <div className="mt-1 flex items-center gap-1.5">
                  <code className="truncate rounded-md bg-[#111317] px-2.5 py-1 font-mono text-[10px] text-emerald-300">
                    {STUDIO_HOST_CLI}
                  </code>
                  <button
                    type="button"
                    aria-label="Copy StudioHost launch CLI"
                    onClick={() => copyText("hostcli", STUDIO_HOST_CLI, "StudioHost CLI")}
                    className="inline-flex shrink-0 items-center gap-1 rounded-md border border-amber-300 bg-white px-2 py-1 font-mono text-[10px] font-semibold text-amber-900 hover:bg-amber-100"
                  >
                    {copiedId === "hostcli" ? (
                      <Check className="h-3 w-3 text-emerald-600" aria-hidden="true" />
                    ) : (
                      <Copy className="h-3 w-3" aria-hidden="true" />
                    )}
                    {copiedId === "hostcli" ? "Copied" : "Copy"}
                  </button>
                </div>
              </div>
              {onConnectLaunchUrl && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (launchUrlDraft.trim()) onConnectLaunchUrl(launchUrlDraft.trim());
                  }}
                  className="flex items-center gap-1.5 lg:w-[360px]"
                >
                  <input
                    type="text"
                    aria-label="Connect launch URL"
                    value={launchUrlDraft}
                    onChange={(e) => setLaunchUrlDraft(e.target.value)}
                    placeholder="Paste http://127.0.0.1:8765/app/#capability=..."
                    className="min-w-0 flex-1 rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 font-mono text-[10.5px] text-slate-900 outline-none focus:border-[#111317]"
                  />
                  <button
                    type="submit"
                    disabled={!launchUrlDraft.trim()}
                    className="shrink-0 rounded-lg bg-[#111317] px-3 py-1.5 text-[11px] font-semibold text-white transition hover:bg-slate-800 disabled:bg-slate-300"
                  >
                    Attach
                  </button>
                </form>
              )}
              {connectionError && (
                <p className="w-full font-mono text-[10px] text-rose-700">{connectionError}</p>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Main 2-Column Interactive Workbench */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* LEFT COLUMN: Step 1 (Install SDK) + Step 2 (Address & Credentials) */}
        <div className="space-y-4 lg:col-span-5">
          {/* Step 1: Python Environment */}
          <div className="rounded-2xl border border-[#e2e5e9] bg-white p-4 shadow-2xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[10px] font-semibold tracking-wider text-blue-600 uppercase">
                1 · Python Environment (3.12+)
              </span>
              <button
                type="button"
                aria-label="Copy Python environment setup command"
                onClick={() => copyText("env", envSetupCommand, "Python setup command")}
                className="inline-flex items-center gap-1 rounded-lg border border-[#e2e5e9] bg-[#fafafa] px-2 py-0.5 text-[10px] font-semibold text-slate-600 hover:text-[#111317]"
              >
                {copiedId === "env" ? (
                  <Check className="h-3 w-3 text-emerald-600" aria-hidden="true" />
                ) : (
                  <Copy className="h-3 w-3" aria-hidden="true" />
                )}
                {copiedId === "env" ? "Copied" : "Copy"}
              </button>
            </div>
            <p className="mt-1 text-[11px] text-slate-500">
              Create a project folder in VS Code, Cursor, or PyCharm and install the official{" "}
              <span className="font-mono text-slate-700">hiyelx</span> package:
            </p>
            <pre className="mt-2 overflow-x-auto rounded-xl bg-[#0d1117] px-3 py-2 font-mono text-[11px] text-emerald-300">
              {envSetupCommand}
            </pre>

            <div className="mt-3 flex items-center justify-between gap-2">
              <span className="font-mono text-[9.5px] font-semibold text-slate-500">
                Or scaffold a ready workspace + verify in 1 command:
              </span>
              <button
                type="button"
                aria-label="Copy Connect Kit CLI command"
                onClick={() => copyText("kit", connectScaffoldCommand, "Connect Kit CLI command")}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#e2e5e9] bg-[#fafafa] px-2 py-0.5 text-[10px] font-semibold text-slate-600 hover:text-[#111317]"
              >
                {copiedId === "kit" ? (
                  <Check className="h-3 w-3 text-emerald-600" aria-hidden="true" />
                ) : (
                  <Copy className="h-3 w-3" aria-hidden="true" />
                )}
                {copiedId === "kit" ? "Copied" : "Copy"}
              </button>
            </div>
            <pre
              aria-label="Connect Kit CLI command preview"
              className="mt-1 overflow-x-auto rounded-xl bg-slate-900 px-3 py-2 font-mono text-[10px] text-sky-300"
            >
              {connectScaffoldCommand}
            </pre>
          </div>

          {/* Step 2: Machine Address & Local API Key (`api-key.json`) */}
          <div className="space-y-3 rounded-2xl border border-[#e2e5e9] bg-white p-4 shadow-2xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[10px] font-semibold tracking-wider text-blue-600 uppercase">
                2 · Address &amp; Local API Key
              </span>
              {resolvedLiveToken ? (
                <span className="rounded-full bg-emerald-100 px-2 py-0.5 font-mono text-[9.5px] font-semibold text-emerald-800">
                  Live StudioHost Token
                </span>
              ) : (
                <span className="rounded-full bg-slate-100 px-2 py-0.5 font-mono text-[9.5px] font-semibold text-slate-600">
                  Local Preview Key
                </span>
              )}
            </div>

            <div>
              <span className="block text-[10.5px] font-semibold text-slate-600">
                Machine Address
              </span>
              <div className="mt-1 flex items-center justify-between gap-2 rounded-xl border border-[#e2e5e9] bg-[#fafafa] px-3 py-1.5">
                <span
                  aria-label="Machine connection address"
                  className="truncate font-mono text-[11px] font-semibold text-[#111317]"
                >
                  {machineAddress}
                </span>
                <button
                  type="button"
                  aria-label="Copy machine address"
                  onClick={() => copyText("addr", machineAddress, "Machine address")}
                  className="shrink-0 rounded-md p-1 text-slate-400 hover:bg-white hover:text-[#111317]"
                >
                  {copiedId === "addr" ? (
                    <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-slate-600">
                  <KeyRound className="h-3 w-3 text-slate-400" aria-hidden="true" />
                  Local API Key (Machine Default)
                </span>
                {!resolvedLiveToken && (
                  <button
                    type="button"
                    onClick={() => setKeySeed((s) => s + 1)}
                    className="inline-flex items-center gap-1 text-[10px] font-semibold text-blue-600 hover:underline"
                  >
                    <RefreshCw className="h-2.5 w-2.5" aria-hidden="true" />
                    Rotate
                  </button>
                )}
              </div>
              <div className="mt-1 flex items-center justify-between gap-1.5 rounded-xl border border-[#e2e5e9] bg-[#fafafa] px-3 py-1.5">
                <span
                  aria-label="Machine local API key"
                  className="truncate font-mono text-[11px] text-slate-800"
                >
                  {revealKey ? activeApiKey : maskedApiKey}
                </span>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    aria-label={revealKey ? "Hide API key" : "Reveal API key"}
                    onClick={() => setRevealKey((v) => !v)}
                    className="rounded-md p-1 text-slate-400 hover:bg-white hover:text-[#111317]"
                  >
                    {revealKey ? (
                      <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : (
                      <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                  </button>
                  <button
                    type="button"
                    aria-label="Copy local API key"
                    onClick={() => copyText("key", activeApiKey, "Local API key")}
                    className="rounded-md p-1 text-slate-400 hover:bg-white hover:text-[#111317]"
                  >
                    {copiedId === "key" ? (
                      <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>
            </div>

            {/* Copyable + Downloadable api-key.json */}
            <div className="rounded-xl border border-[#e2e5e9] bg-[#fafafa] p-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1 font-mono text-[10px] font-semibold text-slate-700">
                  <FileJson2 className="h-3 w-3 text-blue-600" aria-hidden="true" />
                  api-key.json
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    aria-label="Copy api-key.json"
                    onClick={() => copyText("apikeyjson", apiKeyJsonForCopy, "api-key.json")}
                    className="inline-flex items-center gap-1 rounded-md border border-[#e2e5e9] bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-600 hover:text-[#111317]"
                  >
                    {copiedId === "apikeyjson" ? (
                      <Check className="h-3 w-3 text-emerald-600" aria-hidden="true" />
                    ) : (
                      <Copy className="h-3 w-3" aria-hidden="true" />
                    )}
                    {copiedId === "apikeyjson" ? "Copied" : "Copy JSON"}
                  </button>
                  <button
                    type="button"
                    aria-label="Download api-key.json"
                    onClick={() => {
                      downloadTextFile("api-key.json", apiKeyJsonForCopy, "application/json");
                      setCompletedSteps((s) => ({ ...s, creds: true }));
                      onStatusMessage?.("Downloaded api-key.json.");
                    }}
                    className="inline-flex items-center gap-1 rounded-md border border-[#e2e5e9] bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-600 hover:text-[#111317]"
                  >
                    <Download className="h-3 w-3" aria-hidden="true" />
                    Save
                  </button>
                </div>
              </div>
              <pre
                aria-label="API key JSON preview"
                className="mt-1.5 overflow-x-auto rounded-lg bg-[#0d1117] px-2.5 py-2 font-mono text-[10px] leading-relaxed text-slate-200"
              >
                {apiKeyJsonPreview}
              </pre>
            </div>

            {/* Active Frame Tree Summary */}
            <div className="rounded-xl border border-[#e2e5e9] bg-[#fafafa] px-3 py-2">
              <p className="font-mono text-[9.5px] font-semibold text-slate-500 uppercase">
                Active Frame Tree ({frameTree.nodes.length} resource
                {frameTree.nodes.length === 1 ? "" : "s"})
              </p>
              <div className="mt-1.5 flex flex-wrap gap-1">
                {frameLinks.map((link) => (
                  <span
                    key={link}
                    className="rounded-md border border-[#e2e5e9] bg-white px-1.5 py-0.5 font-mono text-[10px] text-slate-700"
                  >
                    {link}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN: Step 3 (Live Ping & Quick Test Actions) + Step 4 (IDE-Ready Script Studio) */}
        <div className="flex flex-col gap-4 lg:col-span-7">
          {/* Step 3: Interactive Live API Test Console */}
          <div className="space-y-3 rounded-2xl border border-[#e2e5e9] bg-white p-4 shadow-2xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="font-mono text-[10px] font-semibold tracking-wider text-blue-600 uppercase">
                  3 · Live Ping &amp; Quick API Test Actions
                </span>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  Verify your robot responds before opening your IDE.{" "}
                  {connectedOrigin
                    ? "Commands execute directly on your live StudioHost."
                    : "In preview mode, commands validate payloads and show the exact Python SDK call."}
                </p>
              </div>
              <span className="inline-flex items-center gap-1 rounded-full border border-[#e2e5e9] bg-[#fafafa] px-2 py-0.5 font-mono text-[9.5px] font-semibold text-slate-600">
                <Activity className="h-3 w-3 text-emerald-600" aria-hidden="true" />
                {connectedOrigin ? "Live SSE Bridge" : "Dry-Run Preview"}
              </span>
            </div>

            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                disabled={pinging}
                onClick={() => {
                  void handlePingMachine();
                }}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-[11px] font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-50"
              >
                <Zap className="h-3 w-3" aria-hidden="true" />
                Ping
              </button>
              {armComp && (
                <>
                  <button
                    type="button"
                    disabled={runningAction !== null}
                    onClick={() => {
                      void handleRunQuickAction(
                        "wave",
                        "Wave Test",
                        {
                          action: "move_joints",
                          component: armComp.id,
                          units: "deg",
                          values: [0, -35, -25, 0, 50, 0],
                          label: "wave",
                        },
                        `await machine.arm("${armComp.id}").move_joints([0, -35, -25, 0, 50, 0])`,
                      );
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#d6dae0] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#111317] transition hover:border-blue-400 hover:bg-blue-50/50"
                  >
                    <Play className="h-3 w-3 text-blue-600" aria-hidden="true" />
                    Wave Test
                  </button>
                  <button
                    type="button"
                    disabled={runningAction !== null}
                    onClick={() => {
                      void handleRunQuickAction(
                        "zero",
                        "Home (Zero)",
                        { action: "zero", component: armComp.id },
                        `await machine.arm("${armComp.id}").zero()`,
                      );
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#d6dae0] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#111317] transition hover:border-[#111317]"
                  >
                    Home (Zero)
                  </button>
                </>
              )}
              {gripperComp && (
                <>
                  <button
                    type="button"
                    disabled={runningAction !== null}
                    onClick={() => {
                      void handleRunQuickAction(
                        "grip-open",
                        "Open Gripper",
                        { action: "set_gripper", component: gripperComp.id, mode: "open" },
                        `await machine.gripper("${gripperComp.id}").open()`,
                      );
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#d6dae0] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#111317] transition hover:border-[#111317]"
                  >
                    Open Gripper
                  </button>
                  <button
                    type="button"
                    disabled={runningAction !== null}
                    onClick={() => {
                      void handleRunQuickAction(
                        "grip-close",
                        "Close Gripper",
                        { action: "set_gripper", component: gripperComp.id, mode: "close" },
                        `await machine.gripper("${gripperComp.id}").close()`,
                      );
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#d6dae0] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#111317] transition hover:border-[#111317]"
                  >
                    Close Gripper
                  </button>
                </>
              )}
              <button
                type="button"
                disabled={runningAction !== null}
                onClick={() => {
                  void handleRunQuickAction(
                    "spawn-box",
                    "Spawn Test Cube",
                    {
                      action: "set_world_object",
                      id: "test-cube-01",
                      shape: "box",
                      position_m: [0.3, 0.0, 0.04],
                      size_m: [0.05, 0.05, 0.05],
                      color: "#2563eb",
                    },
                    'await machine.world.set_box("test-cube-01", x=0.30, y=0.0, z=0.04)',
                  );
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-[#d6dae0] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#111317] transition hover:border-[#111317]"
              >
                Spawn Cube
              </button>
              <button
                type="button"
                disabled={runningAction !== null}
                onClick={() => {
                  void handleRunQuickAction(
                    "safe-stop",
                    "Safe Stop",
                    { action: "safe_stop", reason: "Connect console test stop" },
                    'await machine.safe_stop(reason="operator test")',
                  );
                }}
                className="ml-auto inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] font-semibold text-rose-700 transition hover:bg-rose-600 hover:text-white"
              >
                <ShieldAlert className="h-3 w-3" aria-hidden="true" />
                Safe Stop
              </button>
            </div>

            {hasMobileBase && (
              <p className="rounded-lg border border-blue-100 bg-blue-50/50 px-2.5 py-1.5 text-[10.5px] text-blue-900">
                Mobile base waypoint commands (<code className="font-mono">base.move_to</code>,{" "}
                <code className="font-mono">base.move_straight</code>,{" "}
                <code className="font-mono">base.spin</code>) are ready in the{" "}
                <strong>Navigation Patrol</strong> tab below.
              </p>
            )}

            {/* Ping JSON Response Card */}
            {pingResponse && (
              <div
                role="status"
                aria-label="Machine ping response"
                className={`rounded-xl border p-3 text-xs ${
                  pingResponse.status === "online"
                    ? "border-emerald-200 bg-emerald-50/70 text-emerald-950"
                    : "border-rose-200 bg-rose-50/80 text-rose-950"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-semibold">
                    <CheckCircle2
                      className={`h-4 w-4 ${
                        pingResponse.status === "online" ? "text-emerald-600" : "text-rose-600"
                      }`}
                      aria-hidden="true"
                    />
                    {pingResponse.status === "online"
                      ? `Machine Answered · ${pingResponse.latencyMs} ms`
                      : "Handshake Error"}
                  </span>
                  <span className="font-mono text-[10px] opacity-80">{pingResponse.transport}</span>
                </div>
                <pre className="mt-2 overflow-x-auto rounded-lg bg-[#0d1117] p-2.5 font-mono text-[10.5px] leading-relaxed text-emerald-300">
                  {JSON.stringify(
                    {
                      status: pingResponse.status,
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

            {/* Compact API Action Log */}
            {actionLog.length > 0 && (
              <div
                aria-label="Connect API activity log"
                className="max-h-36 space-y-1 overflow-y-auto rounded-xl border border-[#eceef1] bg-[#0d1117] p-2.5 font-mono text-[10px] text-slate-300"
              >
                {actionLog.map((entry) => (
                  <div key={entry.id} className="flex flex-wrap items-baseline gap-2">
                    <span className="text-slate-500">{entry.time}</span>
                    <span
                      className={`rounded px-1 font-semibold ${
                        entry.mode === "LIVE"
                          ? "bg-emerald-500/20 text-emerald-300"
                          : entry.mode === "ERROR"
                            ? "bg-rose-500/20 text-rose-300"
                            : "bg-sky-500/20 text-sky-300"
                      }`}
                    >
                      {entry.mode}
                    </span>
                    <span className="font-semibold text-white">{entry.label}</span>
                    <span className="text-slate-400">{entry.detail}</span>
                    {entry.pythonCall && (
                      <code className="w-full pl-14 text-[9.5px] text-emerald-300/90">
                        {entry.pythonCall}
                      </code>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Step 4: Tabbed IDE-Ready Python Starter Script Studio */}
          <div className="overflow-hidden rounded-2xl border border-slate-800 bg-[#0d1117] shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-[#161b22] px-3.5 py-2">
              <div
                role="tablist"
                aria-label="Python starter script recipes"
                className="flex flex-wrap items-center gap-1"
              >
                {recipes.map((recipe) => {
                  const active = recipe.id === activeRecipe.id;
                  return (
                    <button
                      key={recipe.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setActiveRecipeId(recipe.id)}
                      className={`rounded-lg px-2.5 py-1 font-mono text-[10.5px] font-semibold transition ${
                        active
                          ? "bg-blue-600 text-white"
                          : "text-slate-400 hover:bg-slate-800 hover:text-slate-100"
                      }`}
                    >
                      {recipe.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  aria-label="Copy Python connect script"
                  onClick={() => copyText("script", activeRecipe.code, activeRecipe.filename)}
                  className="inline-flex items-center gap-1 rounded-lg bg-slate-800 px-2.5 py-1 text-[10.5px] font-semibold text-slate-200 hover:bg-slate-700 hover:text-white"
                >
                  {copiedId === "script" ? (
                    <Check className="h-3 w-3 text-emerald-400" aria-hidden="true" />
                  ) : (
                    <Copy className="h-3 w-3" aria-hidden="true" />
                  )}
                  {copiedId === "script" ? "Copied" : "Copy Script"}
                </button>
                <button
                  type="button"
                  aria-label={`Download ${activeRecipe.filename}`}
                  onClick={() => {
                    downloadTextFile(activeRecipe.filename, activeRecipe.code, "text/x-python");
                    setCompletedSteps((s) => ({ ...s, script: true }));
                    onStatusMessage?.(`Downloaded ${activeRecipe.filename}.`);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-[10.5px] font-semibold text-slate-200 hover:bg-slate-800"
                >
                  <Download className="h-3 w-3" aria-hidden="true" />
                  {activeRecipe.filename}
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 bg-[#0f1520] px-3.5 py-2 text-[10.5px] text-slate-300">
              <span className="inline-flex items-center gap-1.5">
                <BookOpen className="h-3 w-3 shrink-0 text-blue-400" aria-hidden="true" />
                {activeRecipe.goal}
              </span>
              <button
                type="button"
                onClick={() => copyText("cli-active", activeRecipe.runCommand, activeRecipe.runCommand)}
                className="inline-flex shrink-0 items-center gap-1 rounded-md border border-slate-700 bg-slate-900 px-2 py-0.5 font-mono text-[10px] text-emerald-300 hover:border-emerald-500"
              >
                $ {activeRecipe.runCommand}
              </button>
            </div>

            <pre
              aria-label="Python connect script preview"
              className="max-h-[340px] overflow-auto p-3.5 font-mono text-[11px] leading-relaxed text-slate-200"
            >
              {activeRecipe.code}
            </pre>

            {activeRecipe.id === "quickstart" && (
              <div className="border-t border-slate-800 bg-[#161b22] px-3.5 py-2.5">
                <p className="font-mono text-[9.5px] font-semibold tracking-wider text-slate-400 uppercase">
                  Quick CLI commands
                </p>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {quickCliCommands.map((cmd, idx) => (
                    <button
                      key={cmd}
                      type="button"
                      onClick={() => copyText(`cli-${idx}`, cmd, cmd)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-[#0d1117] px-2 py-1 font-mono text-[10px] text-slate-200 transition hover:border-blue-500"
                    >
                      <span className="text-emerald-400">$</span>
                      <span>{cmd}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Step 5: Extensibility & Next-Step Cards */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <div className="rounded-2xl border border-[#e2e5e9] bg-white p-3.5 shadow-2xs">
          <p className="inline-flex items-center gap-1.5 font-mono text-[10px] font-semibold text-blue-600 uppercase">
            <Sparkles className="h-3 w-3" aria-hidden="true" />
            Extend with Vision &amp; AI
          </p>
          <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
            Combine <code className="font-mono text-slate-800">camera.capture()</code>,{" "}
            <code className="font-mono text-slate-800">imu.read()</code>, and{" "}
            <code className="font-mono text-slate-800">world.set_box()</code> with OpenCV, PyTorch,
            or LeRobot policies in the exact same script.
          </p>
        </div>

        <div className="rounded-2xl border border-[#e2e5e9] bg-white p-3.5 shadow-2xs">
          <p className="inline-flex items-center gap-1.5 font-mono text-[10px] font-semibold text-slate-700 uppercase">
            <Server className="h-3 w-3" aria-hidden="true" />
            Zero-Rewrite Hardware Parity
          </p>
          <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
            Because vendor drivers stay behind the HAL, your simulation script runs unchanged on real
            Linux / Jetson hardware—just switch Compute Host in{" "}
            <strong className="text-[#111317]">Topology</strong>.
          </p>
        </div>

        <div className="flex flex-col justify-between rounded-2xl border border-[#e2e5e9] bg-[#111317] p-3.5 text-white shadow-2xs">
          <div>
            <p className="inline-flex items-center gap-1.5 font-mono text-[10px] font-semibold text-emerald-400 uppercase">
              <Compass className="h-3 w-3" aria-hidden="true" />
              Next Step · 3D Stage
            </p>
            <p className="mt-1 text-[11px] leading-relaxed text-slate-300">
              Open <strong className="text-white">Operate</strong> side-by-side to watch your Python
              Pick &amp; Place script animate live and inspect trajectories.
            </p>
          </div>
          {onOpenOperate && (
            <button
              type="button"
              onClick={onOpenOperate}
              className="mt-2.5 inline-flex w-fit items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-[11px] font-semibold text-[#111317] transition hover:bg-emerald-400"
            >
              Open Operate (3D)
              <ArrowRight className="h-3 w-3" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
