# HIYELX

**Local-first, simulation-first robotics development environment (RDE) and deterministic runtime.**

`v0.8 Baseline` · `Contract v1.0` · `Python 3.12+` · `TypeScript Studio` · `Apache-2.0`

> **Change the hardware, not the application.**

HIYELX lets robotics teams configure, plan, simulate, fault-test, and replay robots locally — with **zero cloud requirement** and **zero vendor lock-in**. Solvers, planners, physics engines, and hardware drivers stay behind explicit HIYELX abstractions so the same `hiyelx.yaml` and Python application run identically across kinematic simulation, rigid-body physics, and real hardware.

---

## What Ships Today

| Layer | Capabilities | Entry Points |
|---|---|---|
| **Runtime & HAL** | Kahn DAG startup & reverse shutdown, loopback gRPC boundary, operation deadlines, ordered `safe_stop()`, local Unix-socket process control, SQLite WAL `history.sqlite3` | `hiyelx runtime`, `hiyelx.runtime`, `hiyelx.components` |
| **Config & Topology** | Fail-closed `robot.yaml` (v2) & multi-part `hiyelx.yaml` (v3: Parts, Fragments, Services, Triggers, Jobs), 6 simulation presets (`SimServo`, `SimBLDC`, `SimGripper`, `SimIMU`, `SimEncoder`, `SimRangeSensor`) | `hiyelx init`, `hiyelx validate-config`, `hiyelx deploy` |
| **Kinematics & Motion** | `HIYELXSolver` (URDF + `tool0`, SE(3) multi-seed DLS IK), 6-stage `HiyelxMotionService` (`FrameTree`, `WorldState`, `BiRRT-Connect`, `CHOMP`, 50 Hz **TOPP-RA**, SHA-256 `MotionPlanSnapshot`), 2D Hybrid A* | `hiyelx motion`, `hiyelx.kinematics`, `hiyelx.motion` |
| **Simulation & Faults** | Pluggable `SimulationBackend` (50 Hz built-in kinematic engine + optional `MuJoCo` / `PyBullet` adapters), per-machine Working Environment (`environment.yaml`), deterministic Fault Injection → `safe_stop()` | `hiyelx.simulation`, `hiyelx[mujoco]`, `hiyelx[pybullet]` |
| **HIYELX Studio** | 3-tier fleet (`Workspace → Location → Machine`), unified 3-mode Configure (**Connection** · **Builder** · **Code**), schema-driven parameter & JSON inspector, Automation CRUD (`Services`, `Triggers`, `Jobs`), dark IDE workspace, CAD WebGL2 3D stage, 15–30 Hz SSE Monitor & Replay | `hiyelx studio --web`, `studio-app/` |
| **Driver SDK** | External motor-driver scaffolding, explicit `ModelRegistry` registration, software compliance harness, clean-wheel verification | `hiyelx scaffold motor-driver`, `hiyelx.sdk` |

---

## Architecture

```text
HIYELX Studio (studio-app/ & hiyelx.studio)
   │  127.0.0.1 loopback · capability token · 15–30 Hz SSE · Replay API
   ▼
HIYELX Core Runtime & SDK (src/hiyelx/)
   ├── config / project     robot.yaml (v2), hiyelx.yaml (v3), URDF templates, DAG validator
   ├── kinematics / motion  HIYELXSolver (SE(3) + tool0), BiRRT-Connect, CHOMP, 50 Hz TOPP-RA
   ├── simulation / presets SimulationBackend, Sim presets, Fault Injection → safe_stop()
   ├── runtime              Kahn DAG lifecycle, rollback, Unix-socket owner, history.sqlite3
   └── sdk                  Explicit driver registration & compliance harness
   ▼
Hardware & Physics Abstraction Layer (HAL)
   Kinematic (built-in) · MuJoCo · PyBullet · gRPC (proto/hiyelx/v1) · Hardware Drivers
```

Studio configures, plans, simulates, and observes. **Runtime is the sole execution and hardware authority.**

---

## Quickstart

Go from a clean macOS or Linux machine to a validated robot, simulation demo, and local Studio in four steps. Full guide: [`docs/quickstart.md`](docs/quickstart.md).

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

Optional solver and physics extras install without changing application code:

```bash
uv pip install -e ".[kinematics]"   # Pinocchio / Pink / SciPy
uv pip install -e ".[mujoco]"       # MuJoCo rigid-body physics
uv pip install -e ".[pybullet]"     # PyBullet rigid-body physics
```

---

## Quality Gate

```bash
# Python lint, strict typecheck, and test suite
uv run ruff check src tests scripts
uv run pyright
TMPDIR=/tmp uv run pytest

# Isolated non-editable wheel verification
TMPDIR=/tmp uv run python scripts/verify_clean_install.py

# HIYELX Studio strict typecheck, tests, and local + cloud builds
cd studio-app && pnpm typecheck && pnpm test && pnpm build && pnpm build:cloud
```

---

## Roadmap (`v0.8` → `v2.0`)

| Milestone | Scope | Status |
|---|---|---|
| **`v0.8`** | Local-first Runtime, 6-stage Motion Pipeline, unified `Connection · Builder · Code` Studio, CAD 3D Stage, Config v2/v3 | **Current** |
| **`v1.0`** | Public Local-First RDE Release — Live `HIYELX Forge` (MuJoCo) 3D Physics Sync, Hardened Wheel & CI Release | **Next** |
| **`v1.5`** | Real Hardware & Field Deployment — Physical Bench Acceptance (`XL430` + `STM32/CAN`), `hiyelx deploy` SSH/systemd | **Planned** |
| **`v2.0`** | Opt-In Cloud Console (`auth`/`app.hiyelx.com`), Multi-User Team RBAC, Community Registry, Physical-AI Safety Shield | **Target** |

---

## Documentation

- [`docs/quickstart.md`](docs/quickstart.md) — Zero-to-Simulation in 10 minutes
- [`docs/README.md`](docs/README.md) — Full documentation map
- [`docs/PROJECT_PLAN.md`](docs/PROJECT_PLAN.md) · [`docs/ROADMAP.md`](docs/ROADMAP.md) — Milestones, exit gates, and plan (`v0.8` → `v2.0`)
- [`docs/architecture/system-architecture.md`](docs/architecture/system-architecture.md) · [`motion-and-simulation.md`](docs/architecture/motion-and-simulation.md) · [`studio-and-workspace.md`](docs/architecture/studio-and-workspace.md) — System, Motion/Sim, and Studio architecture
- [`docs/decisions/README.md`](docs/decisions/README.md) — Architecture Decision Records (`ADR 0001`–`0004`)
- [`docs/development/driver-sdk.md`](docs/development/driver-sdk.md) — External driver SDK & compliance checklist
- [`PRESEED.md`](PRESEED.md) · [`CONTRIBUTING.md`](CONTRIBUTING.md) · [`SECURITY.md`](SECURITY.md) · [`CHANGELOG.md`](CHANGELOG.md)

## License

Licensed under the [**Apache License 2.0**](LICENSE).
