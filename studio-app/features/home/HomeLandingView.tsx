import { useState } from "react";
import {
  Activity,
  ArrowRight,
  BrainCircuit,
  Check,
  CheckCircle2,
  Compass,
  Copy,
  Cpu,
  GitFork,
  Layers,
  Lock,
  Radio,
  ShieldCheck,
  Sliders,
  Star,
  Terminal,
  WifiOff,
  Workflow,
} from "lucide-react";
import { HardwareVisual, HiyelxLogoMark } from "@hiyelx/ui";
import type { CommunityMachinePackage } from "@hiyelx/workspace-engine";
import type { LegalDocKind } from "../routing/studioRouter.ts";

type HeroPreviewTab = "python" | "yaml" | "safety";

const HERO_PYTHON_SNIPPET = `from hiyelx import HiyelxProgram, MotionSpeed, Pose3D, RobotCell

PICK  = Pose3D(x=0.26, y=-0.14, z=0.05)
PLACE = Pose3D(x=-0.24, y=0.16, z=0.05)

class PickAndSortCell(HiyelxProgram):
    name = "discobolus-pick-sort"
    default_speed = MotionSpeed.NOMINAL

    async def setup(self, cell: RobotCell) -> None:
        await cell.load_environment("environment.yaml")
        await cell.open_gripper()

    async def run(self, cell: RobotCell) -> None:
        async with cell.step("pick"):
            await cell.move_to(PICK.above(0.14), speed=MotionSpeed.CRUISE)
            await cell.move_to(PICK, speed=MotionSpeed.PRECISION)
            await cell.close_gripper()
        async with cell.step("place"):
            await cell.move_to(PLACE.above(0.14), speed=MotionSpeed.CRUISE)
            await cell.move_to(PLACE, speed=MotionSpeed.PRECISION)
            await cell.open_gripper()`;

const HERO_YAML_SNIPPET = `schema_version: "2"
backend: sim          # switch to 'real' with zero application changes
physics_engine: mujoco

robot:
  id: discobolus-cell-01
  design_ref: community/hiyelx/discobolus-a6@1.0.0

runtime:
  tick_rate_hz: 50
  history_retention_days: 14

components:
  - id: arm-1
    category: actuator
    model: sim.arm    # or feetech.sts3215 / dynamixel.xl430
    settings:
      arm-model: discobolus-a6
  - id: gripper-1
    category: actuator
    model: sim.gripper
    depends_on: [arm-1]`;

const RUNTIME_MODULES = [
  {
    name: "HIYELX Pulse",
    badge: "50 Hz Control Loop",
    icon: Activity,
    accent: "text-blue-600 bg-blue-50 border-blue-200/70",
    summary:
      "Deterministic local execution kernel with structured fault telemetry, watchdog supervision, and SQLite replay recording (history.sqlite3).",
    specs: ["50 Hz Deterministic Tick", "Local SQLite Replay", "Zero Cloud Dependency"],
  },
  {
    name: "HIYELX Forge",
    badge: "500 Hz MuJoCo Twin",
    icon: Layers,
    accent: "text-indigo-600 bg-indigo-50 border-indigo-200/70",
    summary:
      "Native MuJoCo rigid-body simulation with GPU offscreen RGB-D cameras, domain randomization, and headless CI trajectory verification.",
    specs: ["500 Hz Physics Step", "Offscreen RGB-D + DR", "Headless CI Gates"],
  },
  {
    name: "HIYELX Shield",
    badge: "Safety Arbitration",
    icon: ShieldCheck,
    accent: "text-emerald-700 bg-emerald-50 border-emerald-200/70",
    summary:
      "Fail-closed lease-based CommandArbitrator enforcing Hardware E-Stop > Watchdog > PolicyShield > Active Lease with per-tick envelope clamping.",
    specs: ["Strict Priority Hierarchy", "Velocity & Torque Clamp", "Engineering Baseline"],
  },
  {
    name: "HIYELX Bridge",
    badge: "HAL v2 Drivers",
    icon: Cpu,
    accent: "text-amber-700 bg-amber-50 border-amber-200/70",
    summary:
      "Typed Hardware Abstraction Layer keeping vendor protocols isolated behind one contract across Feetech STS3215, Dynamixel, V4L2/OpenCV, and Serial IMUs.",
    specs: ["100% Sim-to-Real Parity", "Opt-In Driver Extras", "Zero Vendor Leakage"],
  },
  {
    name: "HIYELX Cortex",
    badge: "50 Hz Policy Runtime",
    icon: BrainCircuit,
    accent: "text-sky-700 bg-sky-50 border-sky-200/70",
    summary:
      "Run ONNX policies locally or stream remote VLA/ACT action chunks with temporal ensembling — every action gated through PolicyShield.",
    specs: ["Local ONNX + Remote RPC", "Temporal Ensembling", "Closed-Loop Gating"],
  },
] as const;

const WORKFLOW_STAGES = [
  {
    step: "01",
    title: "Configure",
    subtitle: "robot.yaml + environment.yaml",
    body: "Model articulated manipulators, grippers, cameras, and working cell fixtures in Studio or YAML with live 3D frame validation.",
  },
  {
    step: "02",
    title: "Connect",
    subtitle: "VS Code · Cursor · PyCharm",
    body: "Scaffold a typed Python project with `hiyelx connect init` and bind live to your local 127.0.0.1 StudioHost over a 256-bit capability token.",
  },
  {
    step: "03",
    title: "Operate",
    subtitle: "Manual Jog · Sequences · Live SDK",
    body: "Jog joints, save named Quick Locations, execute TOPP-RA motion sequences, and watch IDE scripts drive the 3D digital twin in real time.",
  },
  {
    step: "04",
    title: "Observe & Prove",
    subtitle: "Replay · Shield · HIL RMSE",
    body: "Audit every PolicyShield intervention on a deterministic replay timeline and verify real-to-sim accuracy with `hiyelx hil-compare`.",
  },
] as const;

const QUICKSTART_CMD = `uv pip install hiyelx
uv run hiyelx connect init --output ./my-cell
uv run hiyelx studio --web --port 8765`;

export function HomeLandingView({
  communityMachines,
  authenticated = false,
  onSignIn,
  onRegister,
  onOpenCommunity,
  onInspectCommunityMachine,
  onContinueLocal,
  onOpenWorkspace,
  onOpenLegal,
}: {
  readonly communityMachines: readonly CommunityMachinePackage[];
  readonly authenticated?: boolean;
  readonly onSignIn: () => void;
  readonly onRegister: () => void;
  readonly onOpenCommunity: () => void;
  readonly onInspectCommunityMachine: (username: string, slug: string) => void;
  readonly onContinueLocal: () => void;
  readonly onOpenWorkspace?: () => void;
  readonly onOpenLegal: (doc: LegalDocKind) => void;
}) {
  const [heroTab, setHeroTab] = useState<HeroPreviewTab>("python");
  const [copiedCli, setCopiedCli] = useState(false);

  const featuredMachines = communityMachines.slice(0, 3);

  function handleCopyQuickstart() {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      void navigator.clipboard.writeText(QUICKSTART_CMD).catch(() => undefined);
    }
    setCopiedCli(true);
    window.setTimeout(() => setCopiedCli(false), 1800);
  }

  return (
    <div
      aria-label="HIYELX Product Home"
      className="flex min-h-screen flex-1 flex-col bg-white text-[#111317]"
    >
      {/* Sticky Precision Header */}
      <header className="sticky top-0 z-30 border-b border-[#e2e5e9] bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex h-16 w-full max-w-[1200px] items-center justify-between gap-4 px-5 sm:px-8">
          <div className="flex items-center gap-3">
            <a
              href="/"
              onClick={(e) => {
                e.preventDefault();
                window.scrollTo({ top: 0, behavior: "smooth" });
              }}
              className="flex items-center gap-2.5"
            >
              <HiyelxLogoMark size={28} />
              <span className="text-sm font-semibold tracking-[0.09em] text-[#111317]">HIYELX</span>
            </a>
            <span className="hidden rounded-full border border-[#e2e5e9] bg-[#f4f5f6] px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-600 sm:inline-block">
              v2.0
            </span>
          </div>

          <nav aria-label="Primary navigation" className="hidden items-center gap-7 md:flex">
            <a
              href="#architecture"
              className="text-xs font-medium text-slate-600 transition hover:text-[#111317]"
            >
              Runtime Stack
            </a>
            <a
              href="#workflow"
              className="text-xs font-medium text-slate-600 transition hover:text-[#111317]"
            >
              Studio Workflow
            </a>
            <a
              href="#quickstart"
              className="text-xs font-medium text-slate-600 transition hover:text-[#111317]"
            >
              Python SDK
            </a>
            <button
              type="button"
              onClick={onOpenCommunity}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 transition hover:text-[#2563eb]"
            >
              <Compass className="h-3.5 w-3.5 text-[#2563eb]" aria-hidden="true" />
              Community Hub
            </button>
          </nav>

          <div className="flex items-center gap-2">
            {authenticated && onOpenWorkspace ? (
              <button
                type="button"
                onClick={onOpenWorkspace}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#111317] px-4 text-xs font-semibold text-white transition hover:bg-slate-800"
              >
                Open Studio
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={onSignIn}
                  className="inline-flex h-9 items-center rounded-xl border border-[#d6dae0] bg-white px-3.5 text-xs font-semibold text-[#111317] transition hover:border-[#94a3b8] hover:bg-[#f8fafc]"
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={onRegister}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#111317] px-4 text-xs font-semibold text-white shadow-2xs transition hover:bg-slate-800"
                >
                  Get Started
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Hero Section — Precision Industrial Robotics Showcase */}
      <section
        className="relative overflow-hidden border-b border-[#e2e5e9] bg-[#f4f5f6]"
        style={{
          backgroundImage: "radial-gradient(#d5dce6 1px, transparent 1px)",
          backgroundSize: "24px 24px",
        }}
      >
        <div className="mx-auto grid w-full max-w-[1200px] items-center gap-10 px-5 py-16 sm:px-8 lg:grid-cols-[1.05fr_1fr] lg:py-22">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-[#d6dae0] bg-white px-3 py-1 shadow-2xs">
              <span className="h-2 w-2 rounded-full bg-emerald-500" aria-hidden="true" />
              <span className="font-mono text-[10.5px] font-semibold tracking-wider text-slate-700 uppercase">
                Local-First Robotics Operating Stack · v2.0
              </span>
            </div>

            <h1 className="mt-5 text-4xl font-semibold tracking-[-0.03em] text-[#111317] sm:text-5xl sm:leading-[1.08]">
              Write robot code once.{" "}
              <span className="text-[#2563eb]">Prove it in simulation.</span> Run it on hardware.
            </h1>

            <p className="mt-5 max-w-[560px] text-sm leading-relaxed text-slate-600 sm:text-[15.5px]">
              HIYELX unifies a deterministic 50 Hz local runtime, 500 Hz MuJoCo physics twin,
              fail-closed PolicyShield arbitration, and a studio control plane into one typed Python
              SDK — with zero cloud dependency on the robot.
            </p>

            <div className="mt-7 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={onRegister}
                className="inline-flex h-11 items-center gap-2 rounded-xl bg-[#111317] px-5 text-xs font-semibold text-white shadow-sm transition hover:bg-slate-800"
              >
                Create Free Account
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={onOpenCommunity}
                className="inline-flex h-11 items-center gap-2 rounded-xl border border-[#d6dae0] bg-white px-5 text-xs font-semibold text-[#111317] shadow-2xs transition hover:border-[#2563eb] hover:text-[#2563eb]"
              >
                <Compass className="h-4 w-4 text-[#2563eb]" aria-hidden="true" />
                Explore Community Robots
              </button>
              <button
                type="button"
                onClick={onContinueLocal}
                className="inline-flex h-11 items-center gap-1.5 px-2 text-xs font-medium text-slate-600 underline underline-offset-4 transition hover:text-[#111317]"
              >
                <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
                Try Local-First Mode
              </button>
            </div>

            {/* Key Engineering Telemetry Specs */}
            <div className="mt-9 grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                { value: "50 Hz", label: "Pulse Control Loop" },
                { value: "500 Hz", label: "MuJoCo Forge Twin" },
                { value: "100%", label: "Local-First Runtime" },
                { value: "HAL v2", label: "Sim-to-Real Parity" },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className="rounded-xl border border-[#e2e5e9] bg-white/95 px-3.5 py-3 shadow-2xs"
                >
                  <p className="font-mono text-base font-bold tracking-tight text-[#111317]">
                    {stat.value}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500">{stat.label}</p>
                </div>
              ))}
            </div>
          </div>

          {/* Right: Interactive Technical Showcase Card */}
          <div className="overflow-hidden rounded-2xl border border-[#1e293b] bg-[#0f1217] text-slate-100 shadow-[0_24px_64px_rgba(15,23,42,0.16)]">
            <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
              <div className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-full bg-slate-700" aria-hidden="true" />
                <span className="h-2.5 w-2.5 rounded-full bg-slate-700" aria-hidden="true" />
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" aria-hidden="true" />
                <span className="ml-1.5 font-mono text-[10.5px] text-slate-400">
                  hiyelx://discobolus-cell-01
                </span>
              </div>

              <div
                role="tablist"
                aria-label="HIYELX code and architecture preview"
                className="inline-flex rounded-lg border border-slate-800 bg-slate-900/90 p-0.5 font-mono text-[10.5px]"
              >
                {(
                  [
                    { id: "python" as const, label: "main.py" },
                    { id: "yaml" as const, label: "robot.yaml" },
                    { id: "safety" as const, label: "HAL & Shield" },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={heroTab === tab.id}
                    onClick={() => setHeroTab(tab.id)}
                    className={`rounded-md px-2.5 py-1 transition ${
                      heroTab === tab.id
                        ? "bg-blue-600 font-semibold text-white"
                        : "text-slate-400 hover:text-white"
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {heroTab === "safety" ? (
              <div className="space-y-4 p-5">
                <div className="grid grid-cols-3 gap-2.5">
                  {[
                    { model: "sim.arm", label: "6-DOF Arm", sub: "HAL v2" },
                    { model: "sim.gripper", label: "Gripper", sub: "Force Clamp" },
                    { model: "mock.camera", label: "RGB-D Cam", sub: "Offscreen / V4L2" },
                  ].map((hw) => (
                    <div
                      key={hw.label}
                      className="flex flex-col items-center rounded-xl border border-slate-800 bg-slate-900/80 p-3 text-center"
                    >
                      <HardwareVisual model={hw.model} size="md" />
                      <span className="mt-1.5 text-[11px] font-semibold text-white">
                        {hw.label}
                      </span>
                      <span className="font-mono text-[9.5px] text-sky-400">{hw.sub}</span>
                    </div>
                  ))}
                </div>

                <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
                  <p className="font-mono text-[10px] font-semibold tracking-wider text-emerald-400 uppercase">
                    HIYELX Shield · Deterministic Priority Chain
                  </p>
                  <div className="mt-3 space-y-2 font-mono text-[11px]">
                    {[
                      { rank: "P0", label: "Hardware E-Stop", status: "Hard Override", tone: "text-rose-400" },
                      { rank: "P1", label: "Watchdog Timeout", status: "Auto Safe-Stop", tone: "text-amber-400" },
                      { rank: "P2", label: "PolicyShield Clamper", status: "Pos / Vel / Torque", tone: "text-emerald-400" },
                      { rank: "P3", label: "Active Lease Owner", status: "SDK / Cortex / Teleop", tone: "text-sky-400" },
                    ].map((row) => (
                      <div
                        key={row.rank}
                        className="flex items-center justify-between rounded-lg border border-slate-800/80 bg-[#0b0e13] px-3 py-2"
                      >
                        <span>
                          <span className={`mr-2 font-bold ${row.tone}`}>{row.rank}</span>
                          <span className="text-slate-200">{row.label}</span>
                        </span>
                        <span className="text-[10px] text-slate-400">{row.status}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              <pre className="max-h-[370px] overflow-x-auto p-5 font-mono text-[11.5px] leading-relaxed text-slate-200">
                <code>{heroTab === "python" ? HERO_PYTHON_SNIPPET : HERO_YAML_SNIPPET}</code>
              </pre>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 bg-[#0b0e13] px-4 py-2.5 font-mono text-[10px] text-slate-400">
              <span className="inline-flex items-center gap-1.5 text-emerald-400">
                <Radio className="h-3 w-3" aria-hidden="true" />
                StudioHost 127.0.0.1:8765 · Parity Verified
              </span>
              <span>Sim ↔ Feetech STS3215 ↔ Dynamixel XL430</span>
            </div>
          </div>
        </div>
      </section>

      {/* Section 2: The 5-Module HIYELX Runtime Architecture */}
      <section id="architecture" className="mx-auto w-full max-w-[1200px] px-5 py-18 sm:px-8">
        <div className="max-w-[680px]">
          <p className="font-mono text-[11px] font-semibold tracking-[0.14em] text-[#2563eb] uppercase">
            Modular Runtime Architecture
          </p>
          <h2 className="mt-2 text-2xl font-semibold tracking-tight text-[#111317] sm:text-3xl">
            Five focused engines. One coherent robotics contract.
          </h2>
          <p className="mt-2.5 text-sm leading-relaxed text-slate-600">
            Every layer enforces clean hardware boundaries: vendor drivers never leak into your
            application code, and the exact same program moves seamlessly from MuJoCo simulation to
            physical servo buses.
          </p>
        </div>

        <div className="mt-10 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {RUNTIME_MODULES.map((mod) => {
            const Icon = mod.icon;
            return (
              <article
                key={mod.name}
                className="flex flex-col justify-between rounded-2xl border border-[#e2e5e9] bg-white p-6 transition hover:border-[#cbd5e1] hover:shadow-[0_10px_30px_rgba(15,23,42,0.05)]"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`inline-flex h-10 w-10 items-center justify-center rounded-xl border ${mod.accent}`}
                    >
                      <Icon className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <span className="rounded-full border border-[#e2e5e9] bg-[#f8fafc] px-2.5 py-0.5 font-mono text-[10px] font-semibold text-slate-600">
                      {mod.badge}
                    </span>
                  </div>
                  <h3 className="mt-4 text-base font-semibold tracking-tight text-[#111317]">
                    {mod.name}
                  </h3>
                  <p className="mt-2 text-xs leading-relaxed text-slate-600">{mod.summary}</p>
                </div>

                <div className="mt-5 flex flex-wrap gap-1.5 border-t border-[#f1f3f6] pt-4">
                  {mod.specs.map((spec) => (
                    <span
                      key={spec}
                      className="rounded-md bg-[#f4f5f6] px-2 py-0.5 font-mono text-[10px] text-slate-600"
                    >
                      {spec}
                    </span>
                  ))}
                </div>
              </article>
            );
          })}

          {/* 6th architectural card: Studio Control Plane + Workspace RBAC */}
          <article className="flex flex-col justify-between rounded-2xl border border-[#111317] bg-[#111317] p-6 text-slate-100">
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-slate-700 bg-slate-900 text-sky-400">
                  <Sliders className="h-5 w-5" aria-hidden="true" />
                </span>
                <span className="rounded-full border border-slate-700 bg-slate-900 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-sky-400">
                  HIYELX Studio
                </span>
              </div>
              <h3 className="mt-4 text-base font-semibold tracking-tight text-white">
                Workspace Control Plane &amp; Community
              </h3>
              <p className="mt-2 text-xs leading-relaxed text-slate-300">
                Organize Machines inside member-scoped Workspaces, connect local workstations live to
                the browser, and publish open-source robot cells under your `@username` profile.
              </p>
            </div>

            <div className="mt-5 border-t border-slate-800 pt-4">
              <button
                type="button"
                onClick={onRegister}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-400 transition hover:text-white"
              >
                Claim your @username handle
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </article>
        </div>
      </section>

      {/* Section 3: Studio End-to-End Workflow & Engineering Integrity */}
      <section
        id="workflow"
        className="border-y border-[#e2e5e9] bg-[#f8f9fb] py-18"
      >
        <div className="mx-auto w-full max-w-[1200px] px-5 sm:px-8">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="max-w-[620px]">
              <p className="font-mono text-[11px] font-semibold tracking-[0.14em] text-[#2563eb] uppercase">
                From First YAML to Real Hardware
              </p>
              <h2 className="mt-2 text-2xl font-semibold tracking-tight text-[#111317] sm:text-3xl">
                One continuous loop across IDE, Simulator, and Lab Bench.
              </h2>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 font-mono text-[10.5px] font-medium text-emerald-800">
              <Workflow className="h-3.5 w-3.5" aria-hidden="true" />
              No Vendor Lock-In · Open YAML + SQLite
            </span>
          </div>

          <div className="mt-10 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
            {WORKFLOW_STAGES.map((stage) => (
              <div
                key={stage.step}
                className="rounded-2xl border border-[#e2e5e9] bg-white p-5 shadow-2xs"
              >
                <span className="font-mono text-[11px] font-bold text-[#2563eb]">
                  STEP {stage.step}
                </span>
                <h3 className="mt-2 text-base font-semibold text-[#111317]">{stage.title}</h3>
                <p className="mt-0.5 font-mono text-[10.5px] text-slate-400">{stage.subtitle}</p>
                <p className="mt-3 text-xs leading-relaxed text-slate-600">{stage.body}</p>
              </div>
            ))}
          </div>

          {/* Honest Local-First & Safety Engineering Notice */}
          <div className="mt-8 grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="flex items-start gap-3.5 rounded-2xl border border-[#e2e5e9] bg-white p-5">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-[#2563eb]">
                <WifiOff className="h-4 w-4" aria-hidden="true" />
              </span>
              <div>
                <h3 className="text-xs font-semibold text-[#111317]">
                  Local-First Runtime Guarantee
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">
                  Robots never stop when internet drops. Control loops, MuJoCo physics, camera
                  capture, and motor drivers run 100% locally on your workstation or edge computer.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3.5 rounded-2xl border border-[#e2e5e9] bg-white p-5">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              </span>
              <div>
                <h3 className="text-xs font-semibold text-[#111317]">
                  Transparent Safety Engineering Baseline
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">
                  HIYELX Shield provides deterministic software arbitration, watchdogs, and
                  envelope clamping as an engineering baseline — always paired with an independent
                  physical E-Stop on hardware cells.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Section 4: Open Robotics Community Hub Preview */}
      <section className="mx-auto w-full max-w-[1200px] px-5 py-18 sm:px-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="max-w-[640px]">
            <p className="font-mono text-[11px] font-semibold tracking-[0.14em] text-[#2563eb] uppercase">
              HIYELX Open Community
            </p>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight text-[#111317] sm:text-3xl">
              Fork complete robot cells — YAML, environments, routes &amp; SDK code.
            </h2>
            <p className="mt-2 text-sm text-slate-600">
              Publish reproducible robots under your <span className="font-mono">@username</span>{" "}
              with automatic secret sanitization, or fork verified cells straight into your
              Workspace.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenCommunity}
            className="inline-flex h-10 items-center gap-2 rounded-xl border border-[#d6dae0] bg-white px-4 text-xs font-semibold text-[#111317] transition hover:border-[#2563eb] hover:text-[#2563eb]"
          >
            Browse All Community Machines
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-8 grid grid-cols-1 gap-4 md:grid-cols-3">
          {featuredMachines.map((pkg) => (
            <button
              key={pkg.id}
              type="button"
              onClick={() => onInspectCommunityMachine(pkg.publisherUsername, pkg.slug)}
              className="group flex flex-col justify-between rounded-2xl border border-[#e2e5e9] bg-white p-5 text-left transition hover:border-[#2563eb]/50 hover:shadow-[0_12px_32px_rgba(15,23,42,0.06)]"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[11px] font-semibold text-[#2563eb]">
                    {pkg.ref}
                  </span>
                  <span className="rounded-full border border-[#e2e5e9] bg-[#f8fafc] px-2 py-0.5 font-mono text-[10px] text-slate-600">
                    {pkg.dofCount}-DOF · {pkg.simEngine}
                  </span>
                </div>
                <h3 className="mt-2.5 text-sm font-semibold text-[#111317] group-hover:text-[#2563eb]">
                  {pkg.name}
                </h3>
                <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-slate-600">
                  {pkg.summary}
                </p>
                <div className="mt-3.5 flex flex-wrap gap-1.5">
                  {pkg.tags.slice(0, 4).map((tag) => (
                    <span
                      key={tag}
                      className="rounded-md bg-[#f4f5f6] px-2 py-0.5 font-mono text-[10px] text-slate-600"
                    >
                      #{tag}
                    </span>
                  ))}
                </div>
              </div>

              <div className="mt-4 flex items-center justify-between border-t border-[#f1f3f6] pt-3 font-mono text-[10.5px] text-slate-500">
                <span className="inline-flex items-center gap-3">
                  <span className="inline-flex items-center gap-1">
                    <Star className="h-3 w-3 text-amber-500" aria-hidden="true" />
                    {pkg.starsCount}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <GitFork className="h-3 w-3 text-slate-400" aria-hidden="true" />
                    {pkg.forksCount}
                  </span>
                </span>
                <span className="inline-flex items-center gap-1 font-semibold text-[#111317] group-hover:text-[#2563eb]">
                  Inspect
                  <ArrowRight className="h-3 w-3" aria-hidden="true" />
                </span>
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* Section 5: Developer Quick Start & Final CTA */}
      <section id="quickstart" className="mx-auto w-full max-w-[1200px] px-5 pb-20 sm:px-8">
        <div className="grid items-center gap-8 overflow-hidden rounded-3xl border border-[#1e293b] bg-[#0f1217] p-8 text-white shadow-[0_20px_56px_rgba(15,23,42,0.14)] lg:grid-cols-[1.05fr_1fr] lg:p-11">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-700 bg-slate-900 px-3 py-1 font-mono text-[10px] font-semibold tracking-wider text-sky-400 uppercase">
              <Terminal className="h-3 w-3" aria-hidden="true" />
              Ready in 60 Seconds
            </span>
            <h2 className="mt-4 text-2xl font-semibold tracking-tight text-white sm:text-3xl">
              Start building your first HIYELX robotics workspace today.
            </h2>
            <p className="mt-2.5 text-xs leading-relaxed text-slate-300 sm:text-sm">
              Install the local-first Python runtime on Linux or macOS, or create your cloud Studio
              account to manage Workspaces, workspace members, and community robot packages.
            </p>
            <div className="mt-6 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={onRegister}
                className="inline-flex h-10 items-center gap-2 rounded-xl bg-white px-5 text-xs font-semibold text-[#111317] transition hover:bg-slate-100"
              >
                Create Account
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={onSignIn}
                className="inline-flex h-10 items-center rounded-xl border border-slate-700 bg-slate-900/80 px-5 text-xs font-semibold text-white transition hover:border-slate-500 hover:bg-slate-800"
              >
                Sign In
              </button>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-[#090b0f] p-5">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <span className="font-mono text-[10.5px] text-slate-400">
                Quickstart · Python 3.12+
              </span>
              <button
                type="button"
                onClick={handleCopyQuickstart}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 font-mono text-[10px] text-slate-200 transition hover:border-sky-400 hover:text-white"
              >
                {copiedCli ? (
                  <>
                    <Check className="h-3 w-3 text-emerald-400" aria-hidden="true" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" aria-hidden="true" />
                    Copy
                  </>
                )}
              </button>
            </div>
            <pre className="mt-3.5 overflow-x-auto font-mono text-xs leading-loose text-sky-300">
              <code>{QUICKSTART_CMD}</code>
            </pre>
            <div className="mt-3 flex items-center gap-2 font-mono text-[10px] text-slate-400">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
              <span>Apache-2.0 · Optional extras: hiyelx[mujoco], hiyelx[feetech], hiyelx[onnx]</span>
            </div>
          </div>
        </div>
      </section>

      {/* Precision Footer */}
      <footer className="border-t border-[#e2e5e9] bg-[#f8f9fb]">
        <div className="mx-auto flex w-full max-w-[1200px] flex-wrap items-center justify-between gap-4 px-5 py-7 sm:px-8">
          <div className="flex items-center gap-2.5">
            <HiyelxLogoMark size={22} />
            <span className="text-xs font-semibold tracking-[0.08em] text-[#111317]">HIYELX</span>
            <span className="font-mono text-[10.5px] text-slate-400">
              · Local-First Robotics Operating Stack
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-5 text-xs text-slate-500">
            <button
              type="button"
              onClick={onOpenCommunity}
              className="transition hover:text-[#111317]"
            >
              Community
            </button>
            <button type="button" onClick={onSignIn} className="transition hover:text-[#111317]">
              Sign In
            </button>
            <button type="button" onClick={onRegister} className="transition hover:text-[#111317]">
              Create Account
            </button>
            <a
              href="/legal/terms"
              onClick={(e) => {
                e.preventDefault();
                onOpenLegal("terms");
              }}
              className="transition hover:text-[#111317]"
            >
              Terms
            </a>
            <a
              href="/legal/privacy"
              onClick={(e) => {
                e.preventDefault();
                onOpenLegal("privacy");
              }}
              className="transition hover:text-[#111317]"
            >
              Privacy
            </a>
            <a
              href="/legal/agreement"
              onClick={(e) => {
                e.preventDefault();
                onOpenLegal("agreement");
              }}
              className="transition hover:text-[#111317]"
            >
              Agreement
            </a>
          </div>

          <span className="inline-flex items-center gap-1.5 font-mono text-[10px] text-slate-400">
            <Lock className="h-3 w-3" aria-hidden="true" />
            hiyelx.com · auth.hiyelx.com · app.hiyelx.com
          </span>
        </div>
      </footer>
    </div>
  );
}
