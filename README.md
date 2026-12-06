<div align="center">

# HIYELX

**Local-first, simulation-first robotics development environment (RDE), deterministic runtime, and Physical-AI safety stack.**

[![CI](https://github.com/ulasusakli/hiyelx/actions/workflows/ci.yml/badge.svg)](https://github.com/ulasusakli/hiyelx/actions/workflows/ci.yml)
![Python 3.12+](https://img.shields.io/badge/python-3.12%2B-2563eb)
![TypeScript Studio](https://img.shields.io/badge/studio-TypeScript%20%2B%20React-0f172a)
![Physics: Pulse + Forge](https://img.shields.io/badge/physics-Pulse%20%2B%20Forge%20(MuJoCo)-4f46e5)
[![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-10b981)](LICENSE)

*Change the hardware, not the application.*

[Quickstart](#quickstart) · [Capabilities](#why-hiyelx) · [HIYELX Studio](#hiyelx-studio) · [Architecture](#architecture) · [Roadmap](#roadmap) · [Docs](#documentation)

</div>

---

## Why HIYELX

- **Local-first, zero cloud lock-in:** Runs 100% offline over `127.0.0.1` loopback with local SQLite WAL (`history.sqlite3`) replay — no required SaaS account or external control plane.
- **Single-source `RobotDesign` & hardware binding:** Define robot geometry once (`design.yaml` + branching URDF + `mounts` + STL/GLB meshes), browse/fork across scoped `Local / Workspace / Community` libraries, and bind actuators/sensors + physical `calibration` strictly in per-machine `hiyelx.yaml` without mutating shared designs.
- **Dual-engine physics behind HAL:** Zero-dependency 50 Hz **`HIYELX Pulse`** kinematics for instant iteration, plus optional 500 Hz **`HIYELX Forge`** (`MuJoCo`) rigid-body dynamics with 1:1 branching URDF/mesh/conveyor MJCF compilation, Computed Torque/PID/Impedance controllers, 6-axis Wrist F/T, and `condim="4"` grasping.
- **Robotics CI/CD & Real-to-Sim:** Headless `hiyelx verify` runs seeded Domain Randomization suites and exports synthetic episodes; `Observe → Replay in Forge` reproduces recorded field faults inside physics.
- **Physical-AI `PolicyShield` & LeRobot `v2.1`:** Fail-closed runtime safety filter (`PolicyShield`) validates/clips external policy action chunks before actuator dispatch, triggers `safe_stop()` on collision/torque/`NaN` breaches, and records validated **LeRobot `v2.1`** datasets with zero mandatory ML dependencies.

---

## Quickstart

Go from a clean macOS or Linux machine to a validated 6-DOF robot, PolicyShield audit, headless Forge CI check, and local 3D Studio in minutes. Full walkthrough: [`docs/quickstart.md`](docs/quickstart.md).

```bash
# 1. Clone and install Python 3.12+ environment via uv
git clone https://github.com/ulasusakli/hiyelx.git
cd hiyelx
uv sync --all-groups

# 2. Scaffold, validate, and audit a 6-DOF simulated robot
uv run hiyelx init my-arm --template 6-dof-arm --physics kinematic
uv run hiyelx validate-config my-arm/hiyelx.yaml
uv run hiyelx policy test my-arm --scenario collision_block --json

# 3. (Optional) Enable HIYELX Forge (MuJoCo) & run headless DR CI + LeRobot v2.1 export
uv pip install -e ".[mujoco]"
uv run hiyelx verify my-arm --seeds 5 --lerobot-out ./lerobot_ds --json
uv run hiyelx dataset validate ./lerobot_ds --json

# 4. Build & launch HIYELX Studio locally (127.0.0.1, offline)
cd studio-app && pnpm install --frozen-lockfile && pnpm build && cd ..
uv run hiyelx studio --web
```

Optional extras stay isolated behind HAL without bloating core installs:

```bash
uv pip install -e ".[mujoco]"       # HIYELX Forge rigid-body physics (MuJoCo)
uv pip install -e ".[pybullet]"     # PyBullet physics adapter
uv pip install -e ".[kinematics]"   # Pinocchio / Pink / SciPy optional solvers
```

---

## How It Works

Define your robot declaratively once in **`hiyelx.yaml`** (`v2` single-part or `v3` multi-part), then drive it identically across kinematic simulation, MuJoCo physics, and hardware:

```python
import asyncio
from pathlib import Path

from hiyelx.config.v2 import load_robot_config
from hiyelx.core import ComponentRegistry
from hiyelx.kinematics import HIYELXSolver, JointTarget
from hiyelx.motion import HiyelxMotionService, MotionConstraints, RuntimeMotionExecutor
from hiyelx.presets.sim import register_sim_presets
from hiyelx.runtime import RuntimeManager


async def main() -> None:
    config = load_robot_config(Path("my-arm/hiyelx.yaml"))
    registry = ComponentRegistry()
    register_sim_presets(registry)

    manager = RuntimeManager(config, registry)
    await manager.start()
    try:
        solver = HIYELXSolver.from_project(Path("my-arm/hiyelx.yaml"))
        motion = HiyelxMotionService(solver)
        q0 = solver.chain.default_joint_positions()
        snapshot = motion.plan_move(
            JointTarget(q0),
            JointTarget(q0),
            constraints=MotionConstraints(max_speed_scale=0.75, seed=42),
            profile="toppra",
        )
        await RuntimeMotionExecutor(manager).execute_snapshot(snapshot)
    finally:
        await manager.safe_stop()
        await manager.shutdown()


asyncio.run(main())
```

---

## HIYELX Studio

One TypeScript/React codebase (`studio-app/`) serves both offline Local Mode (`127.0.0.1`) and optional Cloud Mode (`app.hiyelx.com`), organized cleanly as `Workspace → Location (Team) → Machine`:

| Workspace | Capabilities |
|---|---|
| **Configure (`Connection · Builder · Code`)** | Sim-first topology (`HIYELX Pulse` / `HIYELX Forge`), **Robot Design Library** (`Local / Workspace / Community` fork, publish, calibration matrix & 1-click `Bind & Apply`), draggable DAG flowchart, VS Code-style component tree, 4-section inspector, Working Environment (`environment.yaml`), Automation CRUD, and `#0d1117` dark code IDE with diff & schema validator |
| **Motion (3-Pane CAD Studio)** | 6-DOF SE(3) RPY IK, Tool (TCP) frame & Approach step, Named Poses, 3D Ghost target, Risk/Speed trajectory coloring, 6-stage `BiRRT-Connect → CHOMP → 50 Hz TOPP-RA` via local Python RPC (`POST /api/v1/motion/plan`) |
| **Simulate (`Run · Physics · Faults`)** | Live 500 Hz `HIYELX Forge` MuJoCo physics sync (6-DOF quaternions, contact vectors, Wrist F/T, Computed Torque / Impedance), 5-seed DR CI suite, Synthetic & **LeRobot `v2.1`** export, Fault Injection → `safe_stop()`, and live **`PolicyShield Gate`** |
| **Observe & Replay** | 15–30 Hz loopback SSE telemetry, Diagnostics, `history.sqlite3` timeline replay, and 1-click **`Replay in Forge`** Real-to-Sim incident reproduction |

---

## Architecture

```mermaid
flowchart TB
    Studio["HIYELX Studio (studio-app/ · Local 127.0.0.1 & Cloud)"]
    API["Loopback StudioHost (127.0.0.1 · Capability Token)\nSSE Telemetry · Replay · Forge RPC · Motion RPC · PolicyShield RPC"]
    subgraph Core["HIYELX Core Runtime & SDK (src/hiyelx/)"]
        Config["Config & Project\nhiyelx.yaml v2/v3 · URDF · Manifests"]
        Motion["Kinematics & Motion\nHIYELXSolver (SE3) · BiRRT · CHOMP · TOPP-RA"]
        Policy["Physical-AI & Data\nPolicyShield · PolicyRunner · LeRobot v2.1"]
        Runtime["Deterministic Runtime\nKahn DAG · Deadlines · safe_stop() · history.sqlite3"]
        SDK["Driver SDK\nModelRegistry · Scaffold · Compliance Harness"]
    end
    HAL["Hardware & Physics Abstraction Layer (HAL)\nHIYELX Pulse (Kinematic) · HIYELX Forge (MuJoCo) · PyBullet · gRPC · Hardware Drivers"]

    Studio --> API --> Core --> HAL
```

> Studio designs, plans, simulates, and observes. **Runtime is the sole execution and hardware authority.**
>
> **Engineering Safety Boundary:** Pre-Flight gates, `PolicyShield`, and `safe_stop()` are a deterministic best-effort software baseline — **not** certified functional safety (ISO 13849 / IEC 61508). Physical hardware validation requires explicit opt-in bench testing (`-m hardware`).

---

## Repository Layout

```text
hiyelx/
├── src/hiyelx/       # Python 3.12+ core (runtime, kinematics, motion, policy, simulation/forge, studio, sdk, drivers)
├── studio-app/       # TypeScript/React HIYELX Studio (11 shared packages + 15 feature modules + Tauri desktop shell)
├── proto/            # Versioned gRPC Motor contracts (proto/hiyelx/v1)
├── tests/            # Unit, integration, Studio, clean-install & opt-in hardware tests
├── scripts/          # Clean installed-wheel verifiers & protobuf codegen
├── examples/         # Reference YAML configs and loopback gRPC client
└── docs/             # Quickstart, Project Plan, Roadmap, Architecture & ADRs (0001–0006)
```

---

## Quality Gate

Every change passes all local checks before merge:

```bash
uv run ruff check src tests scripts
uv run pyright
TMPDIR=/tmp uv run pytest
TMPDIR=/tmp uv run python scripts/verify_clean_install.py
cd studio-app && pnpm typecheck && pnpm test && pnpm build && pnpm build:cloud
```

---

## Roadmap

| Milestone | Focus | Status |
|---|---|---|
| **`v1.0.0`** | Local-first Runtime, 6-DOF Motion Studio, **`HIYELX Forge`** (500 Hz MuJoCo), `hiyelx verify` CI/CD, Real-to-Sim, **`PolicyShield` + LeRobot `v2.1`** | **Done (Tagged)** |
| **`v1.1`** | Single-source URDF **`RobotDesign`** (`mounts` + STL/GLB meshes), branching Forge MJCF & Three.js loader, scoped **`Local / Workspace / Community`** Library, `bind_to` & `calibration` flow | **Done (Current)** |
| **`v1.2`** | Runtime `calibration` / `bind_to` enforcement, multi-limb / bimanual kinematic groups & self-collision, guided Studio Calibration Wizard, shareable `routes/*.yaml` | **Next** |
| **`v1.5`** | Physical bench acceptance (`XL430` / `STS3215` / `STM32/CAN`), Linux edge `hiyelx deploy` (SSH/`systemd`), USB Camera & Serial IMU HAL drivers, HIL Real-to-Sim reports | **Planned** |
| **`v2.0`** | Optional `OnnxPolicyAdapter` (`hiyelx[onnx]`), production `auth.hiyelx.com` (OIDC + Team RBAC), opt-in mTLS Fleet Relay, remote Community Registry, Rust/C++ RT bridge | **Target** |

---

## Documentation

| Guide | Description |
|---|---|
| [`docs/quickstart.md`](docs/quickstart.md) | Zero-to-simulation, Forge CI & PolicyShield walkthrough |
| [`docs/PROJECT_PLAN.md`](docs/PROJECT_PLAN.md) · [`docs/ROADMAP.md`](docs/ROADMAP.md) | Milestone plan, WBS, exit gates, and roadmap (`v1.0` → `v2.0`) |
| [`docs/architecture/system-architecture.md`](docs/architecture/system-architecture.md) | Core runtime, HAL, Config v2/v3, `PolicyShield`, and `127.0.0.1` security contract |
| [`docs/architecture/motion-and-simulation.md`](docs/architecture/motion-and-simulation.md) | 6-stage motion pipeline, `HIYELX Forge` MuJoCo physics, CI/CD & Real-to-Sim |
| [`docs/architecture/studio-and-workspace.md`](docs/architecture/studio-and-workspace.md) | Workspace/Location/Machine model and unified Studio architecture |
| [`docs/decisions/README.md`](docs/decisions/README.md) | Architecture Decision Records (`ADR 0001`–`0006`) |
| [`docs/development/driver-sdk.md`](docs/development/driver-sdk.md) | External driver SDK & porting checklist |
| [`PRESEED.md`](PRESEED.md) · [`CONTRIBUTING.md`](CONTRIBUTING.md) · [`SECURITY.md`](SECURITY.md) · [`CHANGELOG.md`](CHANGELOG.md) | Operating contract, contributing guide, security policy, and changelog |

---

## License

Licensed under the [**Apache License 2.0**](LICENSE).
