<div align="center">

# HIYELX

**Local-First Robotics Development Environment, Composable Frame Runtime & Physical-AI Safety Stack**

[![Quality Gate](https://github.com/ulasusakli/hiyelx/actions/workflows/ci.yml/badge.svg)](https://github.com/ulasusakli/hiyelx/actions/workflows/ci.yml)
![Version 1.2.5](https://img.shields.io/badge/version-1.2.5-0f172a)
![Python 3.12+](https://img.shields.io/badge/python-3.12%2B-2563eb)
![TypeScript Strict](https://img.shields.io/badge/studio-TypeScript%20%2B%20React-1e293b)
![Simulation: Pulse & Forge](https://img.shields.io/badge/physics-Pulse%2050Hz%20%C2%B7%20Forge%20500Hz-4f46e5)
[![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-10b981)](LICENSE)

*Change the hardware, not the application.*

[Overview](#overview) · [Quickstart](#quickstart) · [How It Works](#how-it-works) · [Architecture](#architecture) · [Studio](#hiyelx-studio) · [CLI & SDK](#cli--python-sdk) · [Roadmap](#roadmap) · [Documentation](#documentation)

</div>

---

## Overview

**HIYELX** lets robotics teams configure machines declaratively, compose spatial coordinate frames, plan collision-free 6-DOF and bimanual trajectories, validate dynamics in rigid-body physics, gate learned policies, and deploy to hardware — **100% locally on `127.0.0.1` with zero mandatory cloud dependency.**

Every HIYELX machine is built around four composable concepts:

- **Component** — A piece of hardware controlled by the machine (an arm, servo, traction motor, gripper, camera, LiDAR, or IMU).
- **Service** — Higher-level software capabilities running over components (frame-aware motion planning, task planning, navigation, or local SQLite telemetry capture).
- **Resource** — The unified term for any Component or Service configured on a machine.
- **Module** — The built-in HAL adapter or external driver package that implements one or more resources without leaking vendor SDK types into application code.

### Key Differentiators

- **Single Spatial Source of Truth (`FrameTree` + `RobotDesign`):** Attach grippers, cameras, and sensors relative to any parent frame (`world → arm-1 → gripper-1`) in millimeters and orientation-vector degrees, or bind directly to versioned URDF + STL/GLB `RobotDesign` packages while keeping per-machine joint calibration isolated in `robot.yaml`.
- **Dual Simulation Behind HAL:** Iterate with zero external dependencies in **50 Hz `HIYELX Pulse`** kinematics, then switch to **500 Hz `HIYELX Forge`** (`MuJoCo`) for rigid-body contact dynamics, frictional grasping, conveyors, 6-axis wrist force/torque telemetry, and multi-seed Domain Randomization CI (`hiyelx verify`).
- **Ergonomic `hiyelx.Machine` Python SDK:** Write clean async Python in VS Code, Cursor, or your terminal (`from hiyelx import Machine`) that runs identically against an offline `robot.yaml`, HIYELX Studio's live 3D Scene over loopback, or physical actuators behind HAL.
- **Physical-AI Safety & LeRobot `v2.1` Pipeline:** Filter external VLA, Diffusion, and ACT action chunks through fail-closed **`PolicyShield`** (`allow` / `clipped` / `safe_stop()`), synthesize multi-step workcell routines with **`HIYELX Cortex`**, and record validated **LeRobot `v2.1`** datasets without heavy ML dependencies in the core wheel.

---

## Quickstart

Go from a clean macOS or Linux machine to a validated 6-DOF manipulator, Python SDK execution, `PolicyShield` safety audit, optional 500 Hz `HIYELX Forge` CI run, and local 3D Studio in minutes. Full walkthrough: [`docs/quickstart.md`](docs/quickstart.md).

```bash
# 1. Clone and sync the Python 3.12+ environment via uv
git clone https://github.com/ulasusakli/hiyelx.git
cd hiyelx
uv sync --all-groups

# 2. Scaffold a 6-DOF project, validate configuration, and inspect via hiyelx.Machine
uv run hiyelx init my-arm --template 6-dof-arm --physics kinematic
uv run hiyelx validate-config my-arm/hiyelx.yaml
uv run python examples/machine_sdk_quickstart.py my-arm/hiyelx.yaml resources

# 3. Audit fail-closed PolicyShield & (optional) run 500 Hz HIYELX Forge CI + LeRobot export
uv run hiyelx policy test my-arm --scenario collision_block --json
uv pip install -e ".[mujoco]"
uv run hiyelx verify my-arm --seeds 5 --lerobot-out ./lerobot_ds --json
uv run hiyelx dataset validate ./lerobot_ds --json

# 4. Build and open HIYELX Studio locally on http://127.0.0.1:<port>/app/
pnpm --dir studio-app install --frozen-lockfile && pnpm --dir studio-app build
uv run hiyelx studio --web
```

Optional extras remain strictly isolated so the core runtime wheel stays fast and lightweight:

```bash
uv pip install -e ".[mujoco]"       # HIYELX Forge 500 Hz rigid-body physics (MuJoCo 3.2+)
uv pip install -e ".[pybullet]"     # PyBullet physics adapter
uv pip install -e ".[kinematics]"   # Optional Pinocchio / Pink / SciPy solvers
```

---

## How It Works

### 1. Declare Components & Coordinate Frames (`robot.yaml`)

Place `arm-1` at the `world` origin and mount `gripper-1` `+196 mm` along `arm-1`'s flange Z-axis with an explicit bounding volume. The 3D Scene, inverse kinematics solver, collision planner, and MuJoCo MJCF compiler all read this exact frame tree:

```yaml
schema_version: "2"
backend: sim
physics_engine: kinematic
robot:
  id: palletizer-101
  name: Palletizer 101
  version: "1.0.0"
components:
  - id: arm-1
    category: actuator
    model: sim.arm
    frame:
      parent: world
      translation: { x: 0, y: 0, z: 0 }
      orientation: { type: ov_degrees, value: { x: 0, y: 0, z: 1, th: 0 } }
    settings:
      arm-model: discobolus-a6
      simulate-time: true
      speed: 1.5
  - id: gripper-1
    category: actuator
    model: sim.gripper
    frame:
      parent: arm-1
      translation: { x: 0, y: 0, z: 196 }
      orientation: { type: ov_degrees, value: { x: 0, y: 0, z: 1, th: 0 } }
      geometry: { type: box, x: 70, y: 90, z: 130 }
    settings:
      grab_delay_ms: 250
      max_aperture_m: 0.08
```

### 2. Drive the Machine from Python (`from hiyelx import Machine`)

Pass a local YAML path for direct in-process execution, or pass a live Studio loopback URL (`http://127.0.0.1:<port>`) with `api_key_file="api-key.json"` to move Studio's 3D Scene in real time:

```python
import asyncio
from hiyelx import Machine


async def main() -> None:
    async with await Machine.connect("robot.yaml") as machine:
        print("Resources:", await machine.resources())
        print("Controllable frames:", await machine.motion.frames())

        # Solve frame-aware IK & collision checks for gripper-1 (+196 mm offset included)
        await machine.motion.move_to(0.42, 0.05, 0.35, frame="gripper-1")
        await machine.gripper("gripper-1").close()
        await machine.arm("arm-1").zero()


asyncio.run(main())
```

---

## Architecture

```mermaid
flowchart TB
    subgraph Clients["Developer & Operator Clients"]
        PySDK["Python Application\nfrom hiyelx import Machine"]
        WebStudio["HIYELX Studio (studio-app/)\nConfigure · Motion · Simulate · Observe"]
    end

    Bridge["Loopback StudioHost & Machine Bridge\n127.0.0.1 · 256-Bit Capability Token · SSE · Typed RPC"]

    subgraph Kernel["HIYELX Core Stack (src/hiyelx/)"]
        Cfg["Config v2/v3 & FrameTree\nrobot.yaml · hiyelx.yaml · RobotDesign"]
        Plan["Kinematics & 6-Stage Motion\nHIYELXSolver · MultiLimb · BiRRT · CHOMP · TOPP-RA"]
        AI["Embodied-AI Safety & Data\nPolicyShield · LeRobot v2.1 · HIYELX Cortex"]
        RT["Deterministic Runtime Kernel\nKahn DAG · Deadlines · Ordered safe_stop() · history.sqlite3"]
    end

    subgraph HAL["Hardware & Physics Abstraction Layer (HAL)"]
        Pulse["HIYELX Pulse\n50 Hz Zero-Dep Kinematics"]
        Forge["HIYELX Forge\n500 Hz MuJoCo Contact Physics"]
        Drivers["Hardware Drivers & gRPC\nDYNAMIXEL XL430 · External Driver SDK"]
    end

    PySDK <-->|"Direct YAML or 127.0.0.1"| Bridge
    WebStudio <-->|"127.0.0.1 Loopback"| Bridge
    PySDK --> RT
    Bridge --> Kernel
    Cfg --> RT
    Plan --> RT
    AI --> RT
    RT --> Pulse
    RT --> Forge
    RT --> Drivers
```

> **Single Execution Authority:** HIYELX Studio configures, plans, simulates, and observes; **HIYELX Runtime** is the sole authority permitted to lock devices, apply joint calibration, arbitrate commands, and execute `safe_stop()`.

### Core Platform Subsystems

Full module boundaries and public API contracts are documented in [`docs/architecture/preseed-modules.md`](docs/architecture/preseed-modules.md):

| Subsystem | Package / Path | Summary |
|---|---|---|
| **Runtime & Safety Kernel** | `src/hiyelx/runtime/`, `resources/`, `rpc/` | Topological Kahn DAG startup/rollback, operation deadlines, reverse-order `safe_stop()`, private Unix control socket, gRPC, and offline SQLite WAL `history.sqlite3` |
| **HAL & External Driver SDK** | `src/hiyelx/core/`, `components/`, `presets/`, `drivers/`, `sdk/` | Capability-typed `Motor` & `CalibratedMotor` (`< 1e-4 rad` 3-way parity), 10 composable `@hiyelx` resources, DYNAMIXEL XL430 Protocol 2.0 driver, and `hiyelx scaffold motor-driver` |
| **Config (`v2`/`v3`) & Frame System** | `src/hiyelx/config/`, `motion/frames.py`, `packages/config-engine` | Strict Pydantic v2 / Zod schemas for single-machine `robot.yaml` and multi-part `hiyelx.yaml` with cycle-checked `world → parent → child` coordinate frames |
| **`RobotDesign` Registry & Binding** | `src/hiyelx/design/`, `library/` | Versioned URDF + STL/GLB design packages across `community`, `workspace`, and `local` scopes with machine-local `bind_to` and joint `calibration` |
| **Kinematics & 6-Stage Motion** | `src/hiyelx/kinematics/`, `motion/`, `packages/kinematics-engine` | 6-DOF SE(3) DLS IK, branching `MultiLimbKinematics` with cross-arm self-collision, `BiRRT-Connect → CHOMP → 50 Hz TOPP-RA`, SHA-256 `MotionPlanSnapshot`, and 2D Hybrid A* |
| **Dual Physics (`Pulse` & `Forge`)** | `src/hiyelx/simulation/` | Built-in 50 Hz `HIYELX Pulse` + optional 500 Hz `HIYELX Forge` (`MuJoCo`), Computed Torque / PID / Impedance laws, 6-axis Wrist F/T, and headless `hiyelx verify` CI |
| **`hiyelx.Machine` Python SDK** | `src/hiyelx/client.py`, `studio/machine_bridge.py` | Async `Machine`, `ArmClient`, `GripperClient`, and `MotionClient` with dual offline YAML and live `127.0.0.1` Studio 3D Scene synchronization |
| **Embodied-AI (`PolicyShield` & Cortex)** | `src/hiyelx/policy/`, `kinematics-engine/src/cortex.ts` | Fail-closed `PolicyShield` / `MultiLimbPolicyShield`, zero-dependency **LeRobot `v2.1`** recorder/validator, and **`HIYELX Cortex`** natural-language task planner |
| **HIYELX Studio Workbench** | `src/hiyelx/studio/`, `studio-app/` | Unified local (`127.0.0.1`) and cloud React/TypeScript RDE organized as `Workspace → Location (Team) → Machine` |

---

## Verified Reference Platforms (`@hiyelx`)

Every workspace includes **5 `@hiyelx Verified` robot platforms** (alongside clean blank-machine composition and 1-click `.urdf` / `.zip` CAD import):

| Platform | Canonical Reference | Architecture & Use Case |
|---|---|---|
| **HIYELX Discobolus A6** | `community/hiyelx/discobolus-a6@1.0.0` | 6-DOF spherical-wrist industrial manipulator (`780 mm` reach, `tool0` + wrist camera & F/T mounts) |
| **HIYELX Kouros S5** | `community/hiyelx/kouros-s5@1.0.0` | Compact 5-DOF benchtop manipulator with parallel jaw gripper (`460 mm` reach) |
| **HIYELX Laocoon B8** | `community/hiyelx/laocoon-b8@1.0.0` | Dual-arm `2×4-DOF` bimanual tabletop platform with cross-limb self-collision protection |
| **HIYELX Nike R2** | `community/hiyelx/nike-r2@1.0.0` | Differential-drive autonomous mobile rover (BLDC traction, encoders, 2D LiDAR, IMU, front camera) |
| **HIYELX Apollo G2** | `community/hiyelx/apollo-g2@1.0.0` | 2-axis optical pan-tilt stabilization and vision gimbal |

---

## HIYELX Studio

HIYELX Studio structures everyday robotics engineering into four focused stages:

| Stage | Workspace | Core Workflow |
|---|---|---|
| **1. Configure** | `Connection · Builder · Code` | Select `HIYELX Pulse` or `HIYELX Forge`, copy `api-key.json` and a ready-to-run `hiyelx.Machine` script, assemble resources & coordinate frames (`Form` or `JSON`), author geometric workcell zones, run the 3-step `GuidedCalibrationWizard`, and review `robot.yaml` / `hiyelx.yaml` / `diff.patch`. |
| **2. Motion** | Machine-Scoped 3D Scene | Inspect the live `World → Arm → Gripper` frame axes, pick any mounted `Target motion frame` (`TCP [gripper-1]`), jog with the 6-DOF gizmo, generate pick-and-place routines via **`HIYELX Cortex`**, and plan 50 Hz trajectories via Python `HiyelxMotionService`. |
| **3. Simulate** | `Run · Physics · Faults` | Execute plans in `HIYELX Pulse` or 500 Hz `HIYELX Forge`, run the 5-seed Domain Randomization CI suite, export **LeRobot `v2.1`** episodes, inject hardware/network faults → `safe_stop()`, and audit **`PolicyShield Gate`**. |
| **4. Observe & Connect** | `Python SDK · Replay · Monitor` | Jump to `Python SDK` connection credentials in 1 click from any tab, watch live external Python commands move the 3D robot, monitor 15–30 Hz SSE telemetry, and replay `history.sqlite3` runs directly into `HIYELX Forge`. |

---

## CLI & Python SDK

Complete reference: [`docs/development/cli-and-python-sdk.md`](docs/development/cli-and-python-sdk.md).

| Command | Purpose |
|---|---|
| `hiyelx init <name> --template 6-dof-arm` | Scaffold a local simulation-first robot project (`4-dof-arm`, `6-dof-arm`, `diff-drive`, `gimbal`, `blank`) |
| `hiyelx validate-config <path>` | Fail-closed validation of `robot.yaml` (`v2`) or multi-part `hiyelx.yaml` (`v3`) |
| `hiyelx studio --web` | Launch local `StudioHost` (`127.0.0.1`, ephemeral capability token) and open HIYELX Studio |
| `hiyelx design import\|check\|list\|publish\|bind` | Import `.urdf`/`.zip` packages, validate meshes/mounts, browse `local/workspace/community`, and generate bound configs |
| `hiyelx motion plan\|verify\|execute\|benchmark` | Plan, verify, execute, and benchmark SHA-256 signed 50 Hz motion trajectories |
| `hiyelx verify <path> --seeds 5 --lerobot-out <dir>` | Headless `HIYELX Forge` Domain Randomization CI gate and synthetic LeRobot `v2.1` dataset export |
| `hiyelx policy test <path> --scenario <name>` | Probe `PolicyShield` across `nominal`, `limit_clip`, `collision_block`, and fault scenarios |
| `hiyelx dataset validate <dir>` | Structural and statistical validation of LeRobot `v2.1` dataset directories |
| `hiyelx runtime start\|status\|preview\|stop\|runs\|events` | Manage foreground local runtime sessions and query durable `history.sqlite3` records |
| `hiyelx deploy plan\|provision-defaults` | Validate multi-part rollout plans and emit `hiyelx-defaults.json` provisioning manifests |
| `hiyelx scaffold motor-driver <dir>` | Generate an isolated external HAL motor driver package with software compliance tests |

---

## Repository Structure

```text
hiyelx/
├── .github/          # CI Quality Gate (Ubuntu/macOS + Forge MuJoCo), CODEOWNERS, Dependabot & templates
├── docs/             # Quickstart, Architecture, SDK/CLI Reference, Roadmap, Project Plan & ADRs (0001–0008)
├── examples/         # Reference YAML configs, loopback gRPC client & machine_sdk_quickstart.py
├── proto/            # Versioned loopback gRPC contracts (proto/hiyelx/v1/motor.proto)
├── scripts/          # Protobuf codegen & isolated non-editable wheel verifiers
├── src/hiyelx/       # Python 3.12+ Runtime, HAL, Frame System, Design Registry, Motion, Forge, Policy, SDK & StudioHost
├── studio-app/       # TypeScript/React HIYELX Studio monorepo (packages/, features/, apps/desktop/, tests/)
└── tests/            # Python unit, integration, StudioHost & opt-in (-m hardware) acceptance suites
```

---

## Roadmap

Detailed deliverables and exit criteria: [`PRESEED.md`](PRESEED.md) · [`docs/ROADMAP.md`](docs/ROADMAP.md) · [`docs/PROJECT_PLAN.md`](docs/PROJECT_PLAN.md).

| Milestone | Scope | Status |
|---|---|---|
| **`v1.0.0`** | Deterministic local Runtime, 6-Stage Motion, **`HIYELX Forge`** (500 Hz MuJoCo), `hiyelx verify` CI, Real-to-Sim, **`PolicyShield` + LeRobot `v2.1`** | **Shipped (Tagged)** |
| **`v1.1.0`** | Single-source URDF **`RobotDesign`** (`mounts` + STL/GLB meshes), branching Forge & Three.js loader, scoped **`Community / Workspace / Local`** Registry | **Shipped** |
| **`v1.2.5`** | 3-way calibrated Runtime (`< 1e-4 rad`), `MultiLimbKinematics`, **Component Frame System**, **`hiyelx.Machine` SDK** + live 3D bridge, frame-aware Motion/Forge, **5 `@hiyelx` platforms** & **`HIYELX Cortex`** | **Shipped (Current)** |
| **`v1.3`** | Signed portable motion route bundles (`routes/*.yaml`), multi-machine workspace simulation stage, `Camera` / `IMU` / `Base` SDK clients | **Next** |
| **`v1.5`** | Energized physical bench validation (`XL430`, `STS3215`, `CAN`), USB Camera & Serial IMU HAL drivers, SSH/`systemd` `hiyelx deploy` & HIL Real-to-Sim fidelity reports | **Planned (Hardware Gate)** |
| **`v2.0`** | Optional local `OnnxPolicyAdapter` (`hiyelx[onnx]`), production `auth.hiyelx.com` + Team RBAC, opt-in mTLS Fleet Relay, remote Verified Registry & Rust/C++ RT HAL bridge | **Target** |

---

## Quality Gate

Every change must pass the full local verification suite before merge:

```bash
uv run ruff check .
uv run pyright
TMPDIR=/tmp uv run pytest
TMPDIR=/tmp uv run python scripts/verify_clean_install.py
pnpm --dir studio-app typecheck && pnpm --dir studio-app test && pnpm --dir studio-app build && pnpm --dir studio-app build:cloud
```

---

## Documentation

| Guide | Description |
|---|---|
| [`docs/README.md`](docs/README.md) | Complete documentation index and recommended reading order |
| [`docs/quickstart.md`](docs/quickstart.md) | 10-minute end-to-end tutorial (CLI, `hiyelx.Machine`, Forge CI, LeRobot & Studio) |
| [`docs/development/cli-and-python-sdk.md`](docs/development/cli-and-python-sdk.md) | `from hiyelx import Machine` Python SDK & 14-command `hiyelx` CLI reference |
| [`docs/architecture/preseed-modules.md`](docs/architecture/preseed-modules.md) | Deep technical specification of HIYELX's 9 core modules and public contracts |
| [`docs/architecture/system-architecture.md`](docs/architecture/system-architecture.md) | Runtime kernel, HAL, Frame System, loopback `StudioHost` & security boundaries |
| [`docs/architecture/motion-and-simulation.md`](docs/architecture/motion-and-simulation.md) | Frame-aware 6-stage motion, `HIYELX Pulse` vs. `HIYELX Forge`, CI & `PolicyShield` |
| [`docs/architecture/studio-and-workspace.md`](docs/architecture/studio-and-workspace.md) | 3-tier workspace hierarchy, 4-stage Studio workflow & monorepo package map |
| [`docs/development/driver-sdk.md`](docs/development/driver-sdk.md) · [`docs/hardware/dynamixel-xl430.md`](docs/hardware/dynamixel-xl430.md) | External HAL driver authoring guide & DYNAMIXEL XL430 reference hardware contract |
| [`docs/ROADMAP.md`](docs/ROADMAP.md) · [`docs/PROJECT_PLAN.md`](docs/PROJECT_PLAN.md) · [`PRESEED.md`](PRESEED.md) | Milestone roadmap, Work Breakdown Structure, exit gates & Pre-Seed operating charter |
| [`docs/decisions/README.md`](docs/decisions/README.md) | Architecture Decision Records (`ADR 0001`–`0008`) |
| [`CONTRIBUTING.md`](CONTRIBUTING.md) · [`SECURITY.md`](SECURITY.md) · [`CHANGELOG.md`](CHANGELOG.md) | Contribution guidelines, security & safety policy, and release changelog |

---

## Safety & Engineering Boundary

HIYELX's Pre-Flight gates, collision checks, operation deadlines, `PolicyShield`, and `safe_stop()` provide a deterministic best-effort software engineering baseline. **HIYELX is not a certified functional-safety controller (e.g., ISO 13849 / IEC 61508)** and Python user space does not provide hard real-time execution guarantees. Always maintain an independent physical emergency stop and power cutoff when operating real actuators.

## License

Licensed under the [**Apache License 2.0**](LICENSE).
