# HIYELX

**Local-first, simulation-first robotics development environment (RDE) and deterministic runtime.**

`v1.0.0` · `Python 3.12+` · `TypeScript Studio` · `macOS & Linux` · `Apache-2.0`

> **Change the hardware, not the application.**

HIYELX lets robotics engineers design, validate, plan, simulate, fault-test, and replay robots locally — with zero cloud dependency and zero vendor lock-in. Kinematics solvers, trajectory planners, and physics engines remain behind clean HIYELX abstractions so the same `hiyelx.yaml` configuration and application code run across deterministic kinematics, full physics simulation, and real hardware drivers.

---

## What's Inside v1.0

| Layer | Capabilities | Entry Points |
|---|---|---|
| **Project & Topology** | 5 starter templates, simulation preset catalog (`SimServo`, `SimBLDC`, `SimGripper`, `SimIMU`, `SimEncoder`, `SimRangeSensor`), Kahn DAG startup ordering | `hiyelx init`, `hiyelx validate-config`, `hiyelx.project`, `hiyelx.presets.sim` |
| **Kinematics & Motion** | Branded SE(3) IK solver (`HIYELXSolver`), manipulability ($\mu / \kappa$) & clearance audit, 50 Hz S-Curve & SLERP planner with fail-closed Pre-Flight gates | `hiyelx.kinematics`, `hiyelx.motion` |
| **Physics & Fault Testing** | Abstract `SimulationBackend`, built-in 50 Hz kinematic engine, optional `MuJoCo` / `PyBullet` adapters, deterministic Fault Injection → `safe_stop()` | `hiyelx.simulation`, `hiyelx[mujoco]`, `hiyelx[pybullet]` |
| **HIYELX Studio & Replay** | Minimal spatial 3D Simulation Stage, Kinematics Lab, Robot Builder, live 15–30 Hz SSE telemetry, read-only `history.sqlite3` Replay timeline player | `hiyelx studio`, `studio-app/` |

---

## Quickstart (From Scratch)

New to HIYELX? Go from a clean macOS or Linux machine to a running simulation in 5 steps. For the full walkthrough with Python examples, see the [**10-Minute Tutorial (`docs/quickstart.md`)**](docs/quickstart.md).

### 1. Install `uv` (if not installed)

```bash
curl -LsSf https://astral.sh/uv/install.sh | sh
```

### 2. Clone and Install HIYELX

```bash
git clone https://github.com/ulasusakli/hiyelx.git
cd hiyelx
uv sync --all-groups
```

### 3. Create & Validate Your First Simulated Robot

```bash
uv run hiyelx init my-arm --template 6-dof-arm --physics kinematic
uv run hiyelx validate-config my-arm/hiyelx.yaml
```

Expected output:

```text
configuration=valid
```

> Available templates: `4-dof-arm`, `6-dof-arm`, `diff-drive`, `gimbal`, `blank`.

### 4. Run the Built-In Simulation Demo

```bash
uv run hiyelx demo sim-motor
```

### 5. Launch HIYELX Studio

**Option A — Built-in Local Studio Host (`127.0.0.1` loopback, read-only):**

```bash
uv run hiyelx studio
```

**Option B — Full HIYELX Studio Desktop/Web RDE (requires Node.js 20+ & `pnpm`):**

```bash
cd studio-app
pnpm install --frozen-lockfile
pnpm dev
```

Open the local URL printed by Vite to explore **Robot Builder**, **Kinematics**, **Sim Stage**, and **Replay**.

---

## Optional Physics & Solver Extras

Core HIYELX runs out of the box with zero heavy native dependencies. Install optional adapters only when needed:

```bash
uv pip install -e ".[kinematics]"   # Pinocchio / Pink / SciPy solver support
uv pip install -e ".[mujoco]"       # MuJoCo rigid-body physics adapter
uv pip install -e ".[pybullet]"     # PyBullet rigid-body physics adapter
```

---

## Local Runtime & `history.sqlite3` Replay

Run a deterministic local runtime process over a private current-user Unix socket (no TCP exposure, no cloud control plane):

```bash
# Terminal 1 — start foreground runtime owner
uv run hiyelx runtime start examples/configs/sim-motor.yaml --session local-sim

# Terminal 2 — inspect status, recorded SQLite runs, events, and stop cleanly
uv run hiyelx runtime status --session local-sim
uv run hiyelx runtime runs list
uv run hiyelx runtime stop --session local-sim
```

Every run and lifecycle event is persisted locally in SQLite WAL (`history.sqlite3`) and can be inspected via CLI (`hiyelx runtime runs show <RUN_ID>`, `hiyelx runtime events --run <RUN_ID>`) or scrubbed visually in the **Replay** tab of HIYELX Studio.

---

## Extending HIYELX Without Editing Core

External motor drivers register explicitly via `register_motor_driver` without modifying HIYELX core. Generate a standalone, hardware-free driver package with:

```bash
uv run hiyelx scaffold motor-driver ./acme-driver \
  --package-name acme_motor_driver \
  --model-name motor.acme.reference
```

See the [Module/Driver SDK Guide](docs/development/module-driver-sdk.md) and [Motor Driver Porting Checklist](docs/development/motor-driver-porting-checklist.md).

---

## Architecture

HIYELX separates user-facing robotics concepts from underlying solvers and hardware transports:

```text
HIYELX Studio (studio-app/ & hiyelx.studio)
   │  127.0.0.1 loopback · GET/HEAD · capability token · 15–30 Hz SSE
   ▼
HIYELX Core & Branded SDK
   ├── hiyelx.project      Templates, manifests, hiyelx.yaml v2
   ├── hiyelx.presets.sim  SimServo, SimBLDC, SimGripper, SimIMU, SimEncoder, SimRangeSensor
   ├── hiyelx.kinematics   HIYELXSolver (SE(3) IK, Jacobian μ/κ, clearance)
   ├── hiyelx.motion       HIYELXMotionPlanner (50 Hz S-Curve / SLERP, Pre-Flight gates)
   ├── hiyelx.simulation   SimulationBackend, Fault Injection -> safe_stop()
   ├── hiyelx.runtime      Kahn DAG lifecycle, rollback, Unix socket owner, history.sqlite3
   └── hiyelx.sdk          External driver registration & compliance harness
   ▼
Pluggable Backends & Transports (hidden behind HAL / adapters)
   Kinematic · MuJoCo · PyBullet · gRPC (proto/hiyelx/v1) · Hardware Drivers (v1.1)
```

---

## Quality Gate & Verification

Run the complete local verification suite:

```bash
# Python lint, strict typecheck, and test suite
uv run ruff check .
uv run pyright
TMPDIR=/tmp uv run pytest

# Non-editable installed-wheel & external-driver end-to-end verification
TMPDIR=/tmp uv run python scripts/verify_clean_install.py
TMPDIR=/tmp uv run python scripts/verify_external_driver_install.py

# HIYELX Studio TypeScript typecheck, tests, and production build
cd studio-app && pnpm typecheck && pnpm test && pnpm build
```

---

## Roadmap

- **v1.0 (Complete):** Simulation-First RDE — Project Wizard, Simulation Presets, Branded Kinematics & 50 Hz Motion Planner, Physics Simulation & Fault Injection, Minimal Spatial 3D Studio, `history.sqlite3` Replay, macOS/Linux CI. See [`docs/releases/v1.0.0-release-checklist.md`](docs/releases/v1.0.0-release-checklist.md).
- **v1.1 (Next):** Physical hardware acceptance (`HCA-HW-0`: Dynamixel XL430, STM32F4 Nucleo + MG995/MG996R PWM bridge, `python-can`/`pyserial`), `hardware preflight`, and `hiyelx deploy`.
- **v2.0 (Post-Seed):** Hard real-time C++/Rust bridge, distributed `rpc v1`, fleet telemetry sync, OTA, and ML pipelines.

---

## Documentation & Evidence

- **10-Minute Tutorial:** [`docs/quickstart.md`](docs/quickstart.md)
- **Technical Architecture (v1.0 – v2.0):** [`docs/plans/HIYELX_Technical_Architecture_v1.0_v2.0.md`](docs/plans/HIYELX_Technical_Architecture_v1.0_v2.0.md)
- **Release Checklist:** [`docs/releases/v1.0.0-release-checklist.md`](docs/releases/v1.0.0-release-checklist.md)
- **Architecture Decisions (ADRs):** [`docs/decisions/`](docs/decisions/)
- **Runtime Operations Contract:** [`docs/architecture/runtime-operations-alpha.md`](docs/architecture/runtime-operations-alpha.md)
- **Engineering & Evidence History:** [`PRESEED.md`](PRESEED.md) · [`docs/evidence/software-evidence-index.md`](docs/evidence/software-evidence-index.md)

## License

Licensed under the [**Apache License 2.0**](LICENSE).
