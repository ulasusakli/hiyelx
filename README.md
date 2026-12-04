<div align="center">

# HIYELX

**Local-first, simulation-first robotics development environment (RDE) and deterministic runtime.**

[![CI](https://github.com/ulasusakli/hiyelx/actions/workflows/ci.yml/badge.svg)](https://github.com/ulasusakli/hiyelx/actions/workflows/ci.yml)
![Python 3.12+](https://img.shields.io/badge/python-3.12%2B-2563eb)
![TypeScript Studio](https://img.shields.io/badge/studio-TypeScript%20%2B%20React-0f172a)
[![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-10b981)](LICENSE)

*Change the hardware, not the application.*

[Quickstart](#quickstart) · [How It Works](#how-it-works) · [HIYELX Studio](#hiyelx-studio) · [Architecture](#architecture) · [Roadmap](#roadmap) · [Docs](#documentation)

</div>

---

## Why HIYELX

- **Local-first, zero cloud lock-in:** Runs completely offline over `127.0.0.1` loopback with local SQLite (`history.sqlite3`) replay — no required SaaS account or control plane.
- **Hardware-independent HAL:** The same `robot.yaml` / `hiyelx.yaml` topology and Python application code run across built-in 50 Hz kinematic simulation, optional rigid-body physics (`MuJoCo` / `PyBullet`), and physical hardware drivers.
- **Deterministic & fail-closed:** Strict schema validation, Kahn DAG startup and reverse shutdown, operation deadlines, ordered `safe_stop()`, and pre-flight checks before execution.

---

## Quickstart

Go from a clean macOS or Linux machine to a validated robot, simulation demo, and local 3D Studio in four commands. Full walkthrough: [`docs/quickstart.md`](docs/quickstart.md).

```bash
# 1. Clone and install Python 3.12+ environment via uv
git clone https://github.com/ulasusakli/hiyelx.git
cd hiyelx
uv sync --all-groups

# 2. Scaffold & validate a 6-DOF simulated robot
uv run hiyelx init my-arm --template 6-dof-arm --physics kinematic
uv run hiyelx validate-config my-arm/hiyelx.yaml

# 3. Run the deterministic loopback simulation demo
uv run hiyelx demo sim-motor

# 4. Build & launch HIYELX Studio locally (127.0.0.1, offline)
cd studio-app && pnpm install --frozen-lockfile && pnpm build && cd ..
uv run hiyelx studio --web
```

Install optional solver or rigid-body physics adapters without changing application code:

```bash
uv pip install -e ".[kinematics]"   # Pinocchio / Pink / SciPy
uv pip install -e ".[mujoco]"       # MuJoCo rigid-body physics
uv pip install -e ".[pybullet]"     # PyBullet rigid-body physics
```

---

## How It Works

Define your robot topology declaratively once in **`robot.yaml`** (or multi-part **`hiyelx.yaml` v3**):

```yaml
schema_version: "2"

robot:
  id: "hiyelx-rover-01"
  name: "HIYELX Simulation Rover"
  version: "0.1.0"

runtime:
  tick_rate_hz: 50.0

components:
  - id: "wheel_encoder"
    category: "feedback"
    model: "mock.encoder"
    settings: { resolution: 4096 }

  - id: "drive_motor"
    category: "actuator"
    model: "mock.motor"
    depends_on: ["wheel_encoder"]
    settings: { max_rpm: 300.0 }
```

Drive the exact same configuration from Python across simulation and hardware:

```python
import asyncio
from pathlib import Path

from hiyelx.config.v2 import load_robot_config
from hiyelx.core import ComponentRegistry
from hiyelx.kinematics import HIYELXSolver
from hiyelx.motion import HiyelxMotionService, MotionConstraints, RuntimeMotionExecutor
from hiyelx.presets.sim import register_sim_presets
from hiyelx.runtime import RuntimeManager


async def main() -> None:
    config = load_robot_config(Path("robot/robot.yaml"))
    registry = ComponentRegistry()
    register_sim_presets(registry)

    manager = RuntimeManager(config, registry)
    await manager.start()
    try:
        solver = HIYELXSolver.from_project(Path("robot/robot.yaml"))
        motion = HiyelxMotionService(solver)
        q0 = solver.chain.default_joint_positions()
        snapshot = motion.plan_move(
            q0,
            q0,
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

| Workspace | What You Do |
|---|---|
| **Configure · `Connection`** | Sim-first 4-column interactive topology (`HIYELX Pulse` kinematic / `HIYELX Forge` physics, automatic `sim://` hosts) with hardware host & CLI controls revealed only in Hardware mode |
| **Configure · `Builder`** | Draggable DAG flowchart (`Depends On` / `Channel`), VS Code-style folder tree with drag-and-drop, universal 4-section component inspector (`Parameters → JSON → Links → Folder`), Working Environment, and `Automation` CRUD (`Services`, `Triggers`, `Jobs`) |
| **Configure · `Code`** | Unified dark IDE with 3-group explorer (`Source`, `Generated`, `Review`), live `Find`, `Revert to Saved`, `+N/-M` unified diff, and fail-closed Schema Validator |
| **Motion & Simulate** | SE(3) `tool0` IK, 6-stage `BiRRT-Connect → CHOMP → 50 Hz TOPP-RA` pipeline, 5 sample industrial routes, CAD-grade WebGL2 3D stage, and Fault Injection → `safe_stop()` |
| **Observe & Replay** | 15–30 Hz loopback SSE live telemetry, diagnostics, and read-only `history.sqlite3` timeline replay |

---

## Architecture

```mermaid
flowchart TB
    Studio["HIYELX Studio (studio-app/ · Local 127.0.0.1 & Cloud)"]
    API["Loopback HTTP + SSE + Replay API (capability token)"]
    subgraph Core["HIYELX Core Runtime & SDK (src/hiyelx/)"]
        Config["Config & Project\nrobot.yaml v2 · hiyelx.yaml v3 · DAG Validator"]
        Motion["Kinematics & Motion\nHIYELXSolver (SE3 + tool0) · BiRRT · CHOMP · TOPP-RA"]
        Runtime["Deterministic Runtime\nKahn DAG · Deadlines · safe_stop() · history.sqlite3"]
        SDK["Driver SDK\nModelRegistry · Scaffold · Compliance Harness"]
    end
    HAL["Hardware & Physics Abstraction Layer (HAL)\nKinematic (built-in) · MuJoCo · PyBullet · gRPC · Hardware Drivers"]

    Studio --> API --> Core --> HAL
```

> Studio configures, plans, simulates, and observes. **Runtime is the sole execution and hardware authority.**

---

## Core Stack

| Layer | Key Modules | CLI / Entry Points |
|---|---|---|
| **Runtime & HAL** | Resource lifecycle, Kahn DAG startup/rollback, loopback gRPC (`proto/hiyelx/v1`), Unix-socket owner, SQLite WAL | `hiyelx runtime`, `hiyelx.runtime`, `hiyelx.components` |
| **Config & Presets** | Fail-closed v2/v3 schemas, multi-part manifests, `SimServo`, `SimBLDC`, `SimGripper`, `SimIMU`, `SimEncoder`, `SimRangeSensor` | `hiyelx init`, `hiyelx validate-config`, `hiyelx deploy` |
| **Kinematics & Motion** | `HIYELXSolver`, `FrameTree`, `WorldState`, `HiyelxMotionService`, `MotionPlanSnapshot`, 2D Hybrid A* `plan_on_map` | `hiyelx motion`, `hiyelx.kinematics`, `hiyelx.motion` |
| **Simulation & Drivers** | Pluggable `SimulationBackend`, fault injection, external motor-driver scaffolding & compliance suite | `hiyelx.simulation`, `hiyelx scaffold motor-driver` |

---

## Quality Gate

Every change is verified locally before merge:

```bash
# Python lint, strict typecheck, and test suite
uv run ruff check src tests scripts
uv run pyright
TMPDIR=/tmp uv run pytest

# Isolated non-editable wheel verification
TMPDIR=/tmp uv run python scripts/verify_clean_install.py

# HIYELX Studio strict typecheck, unit/component tests, and local + cloud builds
cd studio-app && pnpm typecheck && pnpm test && pnpm build && pnpm build:cloud
```

---

## Roadmap

| Milestone | Focus | Status |
|---|---|---|
| **`v0.8`** | Local-first Runtime, 6-stage Motion Pipeline, unified `Connection · Builder · Code` Studio, CAD 3D Stage, Config v2/v3 | **Current** |
| **`v1.0`** | Public Local-First RDE Release — Live `HIYELX Forge` (MuJoCo) 3D Physics Sync, Hardened Wheel & CI Release | **Next** |
| **`v1.5`** | Real Hardware & Field Deployment — Physical Bench Acceptance (`XL430` + `STM32/CAN`), `hiyelx deploy` SSH/systemd | **Planned** |
| **`v2.0`** | Opt-In Cloud Console (`auth`/`app.hiyelx.com`), Multi-User Team RBAC, Community Registry, Physical-AI Safety Shield | **Target** |

---

## Documentation

| Guide | Description |
|---|---|
| [`docs/quickstart.md`](docs/quickstart.md) | Zero-to-simulation walkthrough in 10 minutes |
| [`docs/README.md`](docs/README.md) | Full documentation map |
| [`docs/PROJECT_PLAN.md`](docs/PROJECT_PLAN.md) · [`docs/ROADMAP.md`](docs/ROADMAP.md) | Milestone plan, WBS, exit gates, and roadmap (`v0.8` → `v2.0`) |
| [`docs/architecture/system-architecture.md`](docs/architecture/system-architecture.md) | Core runtime, HAL, Config v2/v3, and `127.0.0.1` security contract |
| [`docs/architecture/motion-and-simulation.md`](docs/architecture/motion-and-simulation.md) | 6-stage motion pipeline, SE(3) URDF 3D stage, physics backends & faults |
| [`docs/architecture/studio-and-workspace.md`](docs/architecture/studio-and-workspace.md) | Workspace/Location/Machine model and unified `Connection · Builder · Code` Studio |
| [`docs/decisions/README.md`](docs/decisions/README.md) | Architecture Decision Records (`ADR 0001`–`0004`) |
| [`docs/development/driver-sdk.md`](docs/development/driver-sdk.md) | External driver SDK & porting checklist |
| [`PRESEED.md`](PRESEED.md) · [`CONTRIBUTING.md`](CONTRIBUTING.md) · [`SECURITY.md`](SECURITY.md) · [`CHANGELOG.md`](CHANGELOG.md) | Operating principles, contributing rules, security policy, and changelog |

---

## License

Licensed under the [**Apache License 2.0**](LICENSE).
