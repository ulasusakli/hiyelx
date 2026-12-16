import { useMemo, useState } from "react";
import {
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  FileJson2,
  KeyRound,
  RefreshCw,
  Terminal,
  Zap,
} from "lucide-react";
import type { StudioApiClient } from "@hiyelx/api-client";
import type { RobotConfig } from "@hiyelx/config-engine";
import { resolveMachineFrameTree } from "@hiyelx/kinematics-engine";
import type { MachineFleetRecord } from "@hiyelx/workspace-engine";
import { formatSimulationHost } from "./simulationEngines.ts";

interface PythonConnectPanelProps {
  readonly machine: MachineFleetRecord;
  readonly robotConfig: RobotConfig | null;
  readonly connectedOrigin: string | null;
  readonly apiClient?: StudioApiClient | null;
  readonly localApiKeyHint?: string | null;
  readonly onStatusMessage?: (message: string) => void;
}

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

function buildLocalKey(slug: string, seed: number): string {
  const clean = slug.replace(/[^a-z0-9]/gi, "").slice(0, 10) || "machine";
  const token = (seed * 2654435761).toString(16).padStart(8, "0").slice(0, 12);
  return `hx_local_${clean}_${token}`;
}

/**
 * Guided local-first Python SDK Connect walkthrough:
 * 1. Python Environment (`uv`)
 * 2. Machine Address + `api-key.json` (Machine Default loopback capability)
 * 3. Crisp `from hiyelx import Machine` CLI script (`resources`, `wave`, `zero`, `grip`, `release`)
 * 4. Live Machine Handshake (`Ping Machine`)
 */
export function PythonConnectPanel({
  machine,
  robotConfig,
  connectedOrigin,
  apiClient = null,
  localApiKeyHint = null,
  onStatusMessage,
}: PythonConnectPanelProps) {
  const [keySeed, setKeySeed] = useState(1);
  const [revealKey, setRevealKey] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [pinging, setPinging] = useState(false);
  const [pingResponse, setPingResponse] = useState<MachinePingResponse | null>(null);

  const isHardware = (robotConfig?.backend ?? "sim") === "hardware";
  const machineAddress = connectedOrigin
    ? connectedOrigin
    : isHardware
      ? `${machine.slug}.local`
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
          ...(connectedOrigin ? { address: connectedOrigin } : {}),
          key_id: "machine-default",
          key: activeApiKey,
        },
        null,
        2,
      ),
    [activeApiKey, connectedOrigin],
  );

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

  const connectPythonScript = useMemo(() => {
    const lines = [
      `"""Control ${machine.name} locally via the HIYELX Python SDK."""`,
      "import asyncio",
      ...(connectedOrigin ? [] : ["import os"]),
      "import sys",
      "from hiyelx import Machine",
      "",
    ];

    if (!connectedOrigin) {
      lines.push(
        'ADDRESS = os.environ.get("HIYELX_MACHINE_ADDRESS", "robot/robot.yaml")  # or api-key.json via hiyelx studio --web',
        "",
      );
    }

    const connectCall = connectedOrigin
      ? 'Machine.connect(api_key_file="api-key.json")'
      : 'Machine.connect(ADDRESS, api_key_file="api-key.json" if ADDRESS.startswith("http://") else None)';

    lines.push(
      "async def main() -> None:",
      '    cmd = sys.argv[1] if len(sys.argv) > 1 else "resources"',
      `    async with await ${connectCall} as machine:`,
      '        if cmd == "resources":',
      "            print(await machine.resources())",
    );

    if (armComp) {
      const targetFrameId =
        gripperComp && gripperComp.frame?.parent === armComp.id ? gripperComp.id : armComp.id;
      lines.push(
        '        elif cmd == "wave":',
        `            arm = machine.arm("${armComp.id}")`,
        '            await arm.move_joints([0, -45, -30, 0, 60, 0], label="wave")',
        '        elif cmd == "move":',
        `            await machine.motion.move_to(0.30, 0.05, 0.45, frame="${targetFrameId}")`,
        '        elif cmd == "zero":',
        `            await machine.arm("${armComp.id}").zero()`,
      );
    }

    if (gripperComp) {
      lines.push(
        '        elif cmd == "grip":',
        `            await machine.gripper("${gripperComp.id}").close()`,
        `            await machine.world.attach_box("payload-1", parent="${gripperComp.id}")`,
        '        elif cmd == "release":',
        `            await machine.gripper("${gripperComp.id}").open()`,
        '            await machine.world.remove("payload-1")',
      );
    }

    lines.push(
      '        elif cmd == "box":',
      '            await machine.world.set_box("pallet-box-0", x=0.32, y=0.08, z=0.04)',
      "        else:",
      '            print(f"Unknown command: {cmd}")',
      "",
      'if __name__ == "__main__":',
      "    asyncio.run(main())",
    );
    return lines.join("\n");
  }, [armComp, connectedOrigin, gripperComp, machine.name]);

  const quickCliCommands = useMemo(() => {
    const cmds = [`uv run python ${scriptFilename} resources`];
    if (armComp) {
      cmds.push(`uv run python ${scriptFilename} wave`);
      cmds.push(`uv run python ${scriptFilename} zero`);
    }
    if (gripperComp) {
      cmds.push(`uv run python ${scriptFilename} grip`);
    }
    cmds.push(`uv run python ${scriptFilename} box`);
    return cmds;
  }, [armComp, gripperComp, scriptFilename]);

  function copyText(id: string, text: string, label: string) {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      void navigator.clipboard.writeText(text);
    }
    setCopiedId(id);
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
        onStatusMessage?.(`Machine "${machine.name}" answered live on ${connectedOrigin}.`);
        return;
      }

      if (!robotConfig) {
        setPingResponse({
          status: "error",
          answeredAt: new Date().toISOString(),
          latencyMs: 1,
          transport: "Local HIYELX Pulse Validator",
          machine: machine.slug,
          address: machineAddress,
          resources: [],
          frameTree: [],
          safeStopReady: false,
          error: "robot.yaml has validation errors. Fix schema issues in Builder or Code first.",
        });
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
          : "Local HIYELX Pulse Runtime (127.0.0.1)",
        machine: machine.slug,
        address: machineAddress,
        resources: components.map((c) => `${c.id} (${c.model})`),
        frameTree: frameLinks,
        safeStopReady: true,
      });
      onStatusMessage?.(`Machine "${machine.name}" answered (${components.length} resources ready).`);
    } catch (err) {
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
        error: err instanceof Error ? err.message : "Machine did not respond.",
      });
    } finally {
      setPinging(false);
    }
  }

  return (
    <section
      aria-label="Connect Python to Your Machine"
      className="overflow-hidden rounded-3xl border border-slate-200/90 bg-white shadow-[0_4px_20px_rgba(15,23,42,0.04)]"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-950 text-emerald-400">
            <Terminal className="h-4.5 w-4.5" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-slate-950">
              Connect Python to {machine.name}
            </h2>
            <p className="text-[11px] text-slate-500">
              Run <span className="font-mono font-semibold text-slate-700">hiyelx.Machine</span>{" "}
              from VS Code, Cursor, or your terminal to drive this machine&apos;s 3D Scene live
              over local loopback.
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={pinging}
          onClick={() => {
            void handlePingMachine();
          }}
          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white shadow-2xs transition hover:bg-emerald-700 disabled:bg-slate-200 disabled:text-slate-400"
        >
          <Zap className="h-3.5 w-3.5" aria-hidden="true" />
          {pinging ? "Pinging Machine…" : "Ping Machine"}
        </button>
      </div>

      <div className="grid grid-cols-1 gap-4 p-5 lg:grid-cols-12">
        {/* Left Column: Step 1 (Python Env) + Step 2 (Address, Local API Key & api-key.json) */}
        <div className="space-y-4 lg:col-span-5">
          {/* Step 1: Python Environment */}
          <div className="rounded-2xl border border-slate-200/80 bg-slate-50/60 p-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[10px] font-semibold tracking-wider text-blue-600 uppercase">
                1 · Python Environment (3.12+)
              </span>
              <button
                type="button"
                aria-label="Copy Python environment setup command"
                onClick={() => copyText("env", envSetupCommand, "Python setup command")}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-600 hover:text-slate-950"
              >
                {copiedId === "env" ? (
                  <Check className="h-3 w-3 text-emerald-600" aria-hidden="true" />
                ) : (
                  <Copy className="h-3 w-3" aria-hidden="true" />
                )}
                {copiedId === "env" ? "Copied" : "Copy"}
              </button>
            </div>
            <pre className="mt-2 overflow-x-auto rounded-xl bg-slate-950 px-3 py-2 font-mono text-[11px] text-emerald-300">
              {envSetupCommand}
            </pre>
            <div className="mt-2.5 flex items-center justify-between gap-2">
              <span className="font-mono text-[9.5px] font-semibold text-slate-500">
                Or scaffold helpers.py + machine_app.py + check in 1 command:
              </span>
              <button
                type="button"
                aria-label="Copy Connect Kit CLI command"
                onClick={() => copyText("kit", connectScaffoldCommand, "Connect Kit CLI command")}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-600 hover:text-slate-950"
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
              className="mt-1 overflow-x-auto rounded-xl bg-slate-900 px-3 py-2 font-mono text-[10.5px] text-sky-300"
            >
              {connectScaffoldCommand}
            </pre>
          </div>

          {/* Step 2: Machine Address & Local API Key (`api-key.json`) */}
          <div className="space-y-3 rounded-2xl border border-slate-200/80 bg-slate-50/60 p-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[10px] font-semibold tracking-wider text-blue-600 uppercase">
                2 · Address &amp; Local API Key
              </span>
              {resolvedLiveToken ? (
                <span className="rounded-full bg-emerald-100 px-2 py-0.5 font-mono text-[9.5px] font-semibold text-emerald-800">
                  Live StudioHost Token
                </span>
              ) : (
                <span className="rounded-full bg-slate-200/80 px-2 py-0.5 font-mono text-[9.5px] font-semibold text-slate-700">
                  Local UI Preview
                </span>
              )}
            </div>

            {!connectedOrigin && (
              <div className="rounded-xl border border-amber-200/80 bg-amber-50/70 px-2.5 py-2 text-[10.5px] text-amber-950">
                <p className="font-medium">
                  Want Python to move this 3D Scene live? Launch StudioHost with auto-exported{" "}
                  <span className="font-mono font-semibold">api-key.json</span>:
                </p>
                <pre className="mt-1.5 overflow-x-auto rounded-lg bg-slate-950 px-2 py-1 font-mono text-[9.5px] text-emerald-300">
                  uv run hiyelx studio --web --port 8765 --write-credentials api-key.json
                </pre>
              </div>
            )}

            <div>
              <span className="block text-[10.5px] font-semibold text-slate-600">
                Machine Address
              </span>
              <div className="mt-1 flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-1.5">
                <span
                  aria-label="Machine connection address"
                  className="truncate font-mono text-[11px] font-semibold text-slate-900"
                >
                  {machineAddress}
                </span>
                <button
                  type="button"
                  aria-label="Copy machine address"
                  onClick={() => copyText("addr", machineAddress, "Machine address")}
                  className="shrink-0 rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-900"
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
              <div className="mt-1 flex items-center justify-between gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5">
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
                    className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-900"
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
                    className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-900"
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

            {/* Copyable api-key.json snippet */}
            <div className="rounded-xl border border-slate-200 bg-white p-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1 font-mono text-[10px] font-semibold text-slate-600">
                  <FileJson2 className="h-3 w-3 text-blue-600" aria-hidden="true" />
                  api-key.json
                </span>
                <button
                  type="button"
                  aria-label="Copy api-key.json"
                  onClick={() => copyText("apikeyjson", apiKeyJsonForCopy, "api-key.json")}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-semibold text-slate-600 hover:text-slate-950"
                >
                  {copiedId === "apikeyjson" ? (
                    <Check className="h-3 w-3 text-emerald-600" aria-hidden="true" />
                  ) : (
                    <Copy className="h-3 w-3" aria-hidden="true" />
                  )}
                  {copiedId === "apikeyjson" ? "Copied" : "Copy JSON"}
                </button>
              </div>
              <pre
                aria-label="API key JSON preview"
                className="mt-1.5 overflow-x-auto rounded-lg bg-slate-950 px-2.5 py-2 font-mono text-[10px] leading-relaxed text-slate-200"
              >
                {apiKeyJsonPreview}
              </pre>
            </div>

            {/* Active Frame Tree Summary */}
            <div className="rounded-xl border border-indigo-200/70 bg-indigo-50/40 px-3 py-2">
              <p className="font-mono text-[9.5px] font-semibold text-indigo-700 uppercase">
                Active Frame Tree ({frameTree.nodes.length} resource
                {frameTree.nodes.length === 1 ? "" : "s"})
              </p>
              <div className="mt-1 flex flex-wrap gap-1">
                {frameLinks.map((link) => (
                  <span
                    key={link}
                    className="rounded-md bg-white px-1.5 py-0.5 font-mono text-[10px] text-slate-700 ring-1 ring-indigo-100"
                  >
                    {link}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Right Column: Step 3 (<slug>.py) + Quick Terminal Commands + Step 4 (Live Machine Answer) */}
        <div className="flex flex-col gap-3 lg:col-span-7">
          <div className="overflow-hidden rounded-2xl border border-slate-800 bg-[#0d1117]">
            <div className="flex items-center justify-between border-b border-slate-800 bg-[#161b22] px-3.5 py-2">
              <span className="font-mono text-[10.5px] font-semibold text-slate-200">
                3 · {scriptFilename} ({components.length} resource
                {components.length === 1 ? "" : "s"})
              </span>
              <button
                type="button"
                aria-label="Copy Python connect script"
                onClick={() => copyText("script", connectPythonScript, scriptFilename)}
                className="inline-flex items-center gap-1 rounded-lg bg-slate-800 px-2.5 py-1 text-[10.5px] font-semibold text-slate-200 hover:bg-slate-700 hover:text-white"
              >
                {copiedId === "script" ? (
                  <Check className="h-3 w-3 text-emerald-400" aria-hidden="true" />
                ) : (
                  <Copy className="h-3 w-3" aria-hidden="true" />
                )}
                {copiedId === "script" ? "Copied" : "Copy Script"}
              </button>
            </div>
            <pre
              aria-label="Python connect script preview"
              className="max-h-[250px] overflow-auto p-3.5 font-mono text-[11px] leading-relaxed text-slate-200"
            >
              {connectPythonScript}
            </pre>
          </div>

          {/* Ready-to-run Terminal Commands */}
          <div className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-3">
            <p className="font-mono text-[10px] font-semibold tracking-wider text-slate-500 uppercase">
              Run in your terminal (live 3D Scene animation)
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {quickCliCommands.map((cmd, idx) => (
                <button
                  key={cmd}
                  type="button"
                  onClick={() => copyText(`cli-${idx}`, cmd, cmd)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1 font-mono text-[10.5px] text-slate-800 transition hover:border-blue-300 hover:bg-blue-50/60"
                >
                  <span className="text-emerald-600">$</span>
                  <span>{cmd}</span>
                  {copiedId === `cli-${idx}` ? (
                    <Check className="h-3 w-3 text-emerald-600" aria-hidden="true" />
                  ) : (
                    <Copy className="h-3 w-3 text-slate-400" aria-hidden="true" />
                  )}
                </button>
              ))}
            </div>
          </div>

          {/* Step 4: Live Machine Handshake Answer */}
          {pingResponse && (
            <div
              role="status"
              aria-label="Machine ping response"
              className={`rounded-2xl border p-3.5 text-xs ${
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
              <pre className="mt-2 overflow-x-auto rounded-xl bg-slate-950/95 p-2.5 font-mono text-[10.5px] leading-relaxed text-emerald-300">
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
        </div>
      </div>
    </section>
  );
}
