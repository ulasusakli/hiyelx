# HIYELX

**Local-first, simulation-first robotics development environment (RDE) and deterministic runtime.**

`Stage: v0.8 (Pre-Seed Baseline)` · `Contract: v1.0` · `Python 3.12+` · `TypeScript Studio` · `Apache-2.0`

> **Change the hardware, not the application.**

HIYELX lets robotics teams design, validate, plan, simulate, fault-test, and replay robots locally — with zero cloud dependency and zero vendor lock-in. Solvers, trajectory planners, physics engines, and hardware drivers remain behind explicit HIYELX abstractions so the same `hiyelx.yaml` topology and application code run across kinematic simulation, rigid-body physics, and physical hardware.

---

## Core Capabilities

| Layer | What Ships Today (`v0.8` → `v1.0` Contract) | Entry Points |
|---|---|---|
| **Runtime & HAL** | Resource lifecycle, Kahn DAG startup/reverse shutdown, loopback gRPC boundary, operation deadlines, deterministic `safe_stop()`, local Unix-socket process control, and `history.sqlite3` event store | `hiyelx runtime`, `hiyelx.runtime`, `hiyelx.components` |
| **Config & Topology** | Strict fail-closed `robot.yaml` (v2) and Multi-Part `hiyelx.yaml` (v3: Main/Sub/Remote Parts, Fragments, Services, Triggers, Jobs, Maintenance Windows, `hiyelx-defaults.json`), plus 6 simulation presets (`SimServo`, `SimBLDC`, `SimGripper`, `SimIMU`, `SimEncoder`, `SimRangeSensor`) | `hiyelx init`, `hiyelx validate-config`, `hiyelx deploy`, `hiyelx.config` |
| **Kinematics & Motion** | `HIYELXSolver` (URDF + `tool0` flange, SE(3) multi-seed DLS IK, Jacobian $\mu/\kappa$, self/world clearance), 6-stage `HiyelxMotionService` (`FrameTree`, `WorldState`, `BiRRT-Connect`, `CHOMP`, 2-pass **TOPP-RA** 50 Hz, SHA-256 `MotionPlanSnapshot`, `RuntimeMotionExecutor`), 2D `plan_on_map` Hybrid A* | `hiyelx motion`, `hiyelx.kinematics`, `hiyelx.motion` |
| **Simulation & Faults** | Abstract `SimulationBackend` (50 Hz built-in kinematic engine + optional `MuJoCo` / `PyBullet` adapters), per-machine Working Environment (`environment/environment.yaml`), deterministic Fault Injection → `safe_stop()` | `hiyelx.simulation`, `hiyelx[mujoco]`, `hiyelx[pybullet]` |
| **HIYELX Studio** | Clean 3-tier hierarchy (`Workspace → Location (Team) → Machine`), 3-mode right-rail Configure (`Connection · Robot Builder · Code`), Official/Community Templates & Favorites, CAD-grade URDF SE(3) WebGL2 3D stage (`RoomEnvironment` PBR + TF frames), 5 Sample Motion Routes, 15–30 Hz SSE Monitor & Replay | `hiyelx studio --web`, `studio-app/` |
| **Driver SDK** | External motor-driver scaffolding, explicit `ModelRegistry` registration, software-only compliance harness, and clean-wheel verification | `hiyelx scaffold motor-driver`, `hiyelx.sdk` |

---

## Architecture

```text
HIYELX Studio (studio-app/ & hiyelx.studio)
   │  127.0.0.1 loopback · capability token · 15–30 Hz SSE · Replay API
   ▼
HIYELX Core Runtime & Branded SDK (src/hiyelx/)
   ├── config / project     hiyelx.yaml (v2/v3), URDF templates, DAG validator
   ├── kinematics / motion  HIYELXSolver (SE(3) + tool0), 6-stage TOPP-RA / BiRRT* / CHOMP
   ├── simulation / presets SimulationBackend, Sim presets, Fault Injection -> safe_stop()
   ├── runtime              Kahn DAG lifecycle, rollback, Unix-socket owner, history.sqlite3
   └── sdk                  Explicit driver registration & compliance harness
   ▼
Hardware & Physics Abstraction Layer (HAL)
   Kinematic (built-in) · MuJoCo · PyBullet · gRPC (proto/hiyelx/v1) · Hardware Drivers
```

Studio designs, plans, simulates, and observes. **Runtime is the sole execution and hardware authority.**

---

## Quickstart

Go from a clean macOS or Linux machine to a validated robot, 50 Hz motion plan, and 3D Studio in five commands. See the full walkthrough in [`docs/quickstart.md`](docs/quickstart.md).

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

# 4. Build & launch HIYELX Studio locally (127.0.0.1 loopback, zero cloud required)
cd studio-app && pnpm install --frozen-lockfile && pnpm build && cd ..
uv run hiyelx studio --web
```

Optional physics and solver adapters install without changing application code:

```bash
uv pip install -e ".[kinematics]"   # Pinocchio / Pink / SciPy
uv pip install -e ".[mujoco]"       # MuJoCo rigid-body physics
uv pip install -e ".[pybullet]"     # PyBullet rigid-body physics
```

---

## Quality Gate

Every change must pass locally before merge:

```bash
# Python lint, strict typecheck, and test suite
uv run ruff check src tests scripts
uv run pyright
TMPDIR=/tmp uv run pytest

# Isolated non-editable wheel verification
TMPDIR=/tmp uv run python scripts/verify_clean_install.py

# HIYELX Studio strict typecheck, tests, and production bundles
cd studio-app && pnpm typecheck && pnpm test && pnpm build && pnpm build:cloud
```

---

## Roadmap Snapshot (`v0.8` → `v2.0`)

| Milestone | Scope | Status |
|---|---|---|
| **`v0.8`** | Pre-Seed Engineering Baseline — Local-First Runtime, 6-Stage Motion Engine, SE(3) CAD 3D Studio, Templates, Working Environment, Config v2/v3 | **Current** |
| **`v1.0`** | Public Local-First RDE Release — Clean Docs & Governance, Server-Side MuJoCo/PyBullet Live Sync, Hardened Wheel/CI Release | **Next** |
| **`v1.5`** | Real Hardware & Field Deployment — Physical Bench Acceptance (`XL430` + `STM32/CAN`), `hiyelx deploy` SSH/systemd, Custom Route Packages | **Planned** |
| **`v2.0`** | Pre-Seed Platform Milestone — Opt-In Cloud Console (`auth`/`app.hiyelx.com`), Multi-User Team RBAC, Community Registry, Physical-AI Safety Shield | **Target** |

---

## Documentation

| Document | Purpose |
|---|---|
| [`docs/README.md`](docs/README.md) | Complete documentation map |
| [`docs/quickstart.md`](docs/quickstart.md) | Zero-to-Simulation in 10 minutes |
| [`docs/PROJECT_PLAN.md`](docs/PROJECT_PLAN.md) | Founder Project Plan (`v0.8` → `v2.0` WBS, phases, exit gates, KPIs, risks) |
| [`docs/ROADMAP.md`](docs/ROADMAP.md) | Milestone roadmap from `v0.8` to Pre-Seed `v2.0` |
| [`docs/architecture/system-architecture.md`](docs/architecture/system-architecture.md) | Core Runtime, HAL, Config v2/v3, and `127.0.0.1` security contract |
| [`docs/architecture/motion-and-simulation.md`](docs/architecture/motion-and-simulation.md) | 6-stage Motion Pipeline, SE(3) URDF 3D stage, physics backends & faults |
| [`docs/architecture/studio-and-workspace.md`](docs/architecture/studio-and-workspace.md) | Workspace/Location(Team)/Machine model, 3-mode Configure, Templates & Environment |
| [`docs/decisions/README.md`](docs/decisions/README.md) | Architecture Decision Records (`ADR 0001` – `ADR 0004`) |
| [`docs/development/driver-sdk.md`](docs/development/driver-sdk.md) | External motor-driver SDK & porting checklist |
| [`PRESEED.md`](PRESEED.md) · [`CONTRIBUTING.md`](CONTRIBUTING.md) · [`SECURITY.md`](SECURITY.md) · [`CHANGELOG.md`](CHANGELOG.md) | Operating principles, contribution rules, security policy, and release history |

## License

Licensed under the [**Apache License 2.0**](LICENSE).
