<div align="center">

<img src="docs/assets/hiyelx-hero.svg" alt="HIYELX — Local-First Open Robotics Runtime, Sim-to-Real Verification Engine & Studio" width="100%" />

<br />

# HIYELX

**Local-First Open Robotics Runtime, Sim-to-Real Verification Engine &amp; Developer Workbench**

[![Quality Gate](https://github.com/ulasusakli/hiyelx/actions/workflows/ci.yml/badge.svg)](https://github.com/ulasusakli/hiyelx/actions/workflows/ci.yml)
![Release 2.0.0](https://img.shields.io/badge/release-2.0.0%20Pre--Seed%20GA-10b981)
![Python 3.12+](https://img.shields.io/badge/python-3.12%2B-2563eb)
![Studio: React + TypeScript](https://img.shields.io/badge/studio-TypeScript%20%2B%20React-1e293b)
[![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-10b981)](LICENSE)

*Change the hardware, not the application.*

[Why HIYELX](#why-hiyelx) · [Product Family](#product-family) · [How It Compares](#how-it-compares) · [Quickstart](#quickstart) · [Runtime Modules](#hiyelx-runtime-modules) · [CLI &amp; Extras](#cli--optional-extras) · [Docs](#documentation)

</div>

---

## Why HIYELX?

HIYELX is a **hardware-agnostic, local-first robotics runtime and developer workbench** that lets you inspect local hardware/GPU readiness, run open-source and industrial robots in 500 Hz MuJoCo simulation, plan collision-free 50 Hz trajectories, guard learned policies with fail-closed `PolicyShield`, and deploy to real actuators — **100% locally on `127.0.0.1` with zero cloud account or ROS 2 boilerplate.**

- **One Python SDK everywhere:** Write structured async Python with [`HiyelxProgram`](docs/development/coding-standard.md) or `from hiyelx import Machine` and run the exact same code against an offline `robot.yaml`, live HIYELX Studio over `127.0.0.1`, 500 Hz MuJoCo physics, or physical actuators behind **`HIYELX Bridge`** (HAL).
- **Dual simulation & headless CI behind HAL:** Start immediately with zero extra dependencies in **`HIYELX Pulse`** (50 Hz kinematics), or enable **`HIYELX Forge`** (500 Hz MuJoCo rigid-body physics) for contact dynamics, `hiyelx verify` Domain Randomization CI, and 1-click `Replay in Forge`.
- **Safety & Physical-AI native:** Right-handed `world → parent → child` coordinate frames, fail-closed **`HIYELX Shield`** (`PolicyShield`) before actuator dispatch, reverse-DAG `safe_stop()`, local SQLite WAL telemetry (`history.sqlite3`), and zero-dependency **LeRobot `v2.1`** dataset export.

---

## Product Family

Per [`ADR 0009`](docs/decisions/0009-v2-product-family-runtime-modules-and-hal-v2.md), HIYELX is organized into four focused products sharing one developer interface (**HIYELX SDK & CLI**):

| Product | Role | Release Track |
|---|---|---|
| **HIYELX Runtime** | Deterministic local-first execution authority: **`Kernel` · `Bridge` · `Shield` · `Motion` · `Pulse & Forge` · `Cortex` · `Ledger`**. | **`v2.0.0` Pre-Seed GA** (Apache-2.0) |
| **HIYELX Studio** | Local-first (`127.0.0.1`) 3D RDE (`Configure · Connect · Operate · Observe`), **`HIYELX Praxis`** spatial planner, live IDE stream, and `Replay in Forge`. | **`v2.0.0` Pre-Seed GA** (Wheel-Bundled) |
| **HIYELX Hub** | Calibrated open-source robot twins (`SO-101`, `UR5e`, plus 5 `@hiyelx` reference platforms) and verified HAL drivers. | **`v2.0.0` Pre-Seed GA** (Open Community) |
| **HIYELX Cloud** | Opt-in, self-hostable (on-prem/VPC) multi-team RBAC, cloud GPU DR CI, mTLS fleet rollout, and compliance audit archive. | **`v3.0.0` Seed Target** (Enterprise) |

---

## How It Compares

| Capability | **HIYELX** | **Viam** | **ROS 2** | **MoveIt 2** |
|---|---|---|---|---|
| **Primary Role** | Local-first Open Robotics Runtime, Sim-to-Real CI & Studio | Cloud-managed robotics & fleet platform | Distributed robotics middleware (DDS) | Manipulation & motion planning on ROS 2 |
| **100% Offline / Local-First** | **Yes** (`127.0.0.1`, SQLite WAL, zero cloud account) | Cloud-centric control plane | Yes | Yes |
| **Time to First 3D + Python Run** | Minutes (`hiyelx probe` + `hiyelx run so-101` + Studio) | Fast (`viam-server` + cloud config) | High (`colcon`, DDS, URDF/SRDF, RViz, Gazebo) | High (ROS 2 + Setup Assistant + `ros2_control`) |
| **Built-In 500 Hz Physics & DR CI** | **Yes** (`HIYELX Forge` MuJoCo + `hiyelx verify`) | External | External (Gazebo / Isaac / MuJoCo) | External |
| **Physical-AI Gate & Data Pipeline** | **Native** (`HIYELX Shield` + `LeRobot v2.1` + `Praxis`) | Cloud ML & data sync | Third-party packages | Traditional planning focus |
| **Hardware Driver Ecosystem** | HAL v2 (`Feetech STS3215`, `DYNAMIXEL XL430` Sync, V4L2/OpenCV Camera, Serial IMU + External Driver SDK) | Broad | Largest (industrial & research) | Broad industrial arms |

---

## Quickstart

Requires **Python 3.12+**, [`uv`](https://docs.astral.sh/uv/), and *(for building Studio from source)* **Node.js 20+ / `pnpm`**.

### 1. Probe Local Environment & Run Your First Robot

```bash
git clone https://github.com/ulasusakli/hiyelx.git
cd hiyelx
uv sync --all-groups

# Check local Python, CPU/GPU (CUDA/ROCm/Metal), Forge kernel, and Studio readiness
uv run hiyelx probe

# Boot a verified desktop manipulator in one command (auto-selects Forge if installed, else Pulse)
uv run hiyelx run so-101
```

### 2. Launch HIYELX Studio Locally

```bash
# Build the Studio web app once, then start local StudioHost on 127.0.0.1:8765
pnpm --dir studio-app install --frozen-lockfile && pnpm --dir studio-app build
uv run hiyelx studio --web --port 8765 --write-credentials api-key.json
```

Open the printed `http://127.0.0.1:8765/app/#capability=...` Launch URL in your browser (or attach it on the **Connect** tab).

### 3. Run Structured Python from Your IDE

Create a separate Python app in **VS Code, Cursor, or PyCharm** and install `hiyelx` from GitHub or your local clone *(until the `v2.0.0` PyPI release)*:

```bash
uv init my-robot-app && cd my-robot-app
uv add "hiyelx @ git+https://github.com/ulasusakli/hiyelx.git"
# Or offline editable install: uv add --editable /path/to/hiyelx
```

Copy `api-key.json` into `my-robot-app/`, create `pick_and_place.py` using the [**HIYELX Python Coding Standard**](docs/development/coding-standard.md), and watch **Operate** move live in HIYELX Studio:

```python
from hiyelx import HiyelxProgram, MotionSpeed, Pose3D, RobotCell, Workpiece

PICK = Pose3D(x=0.28, y=-0.10, z=0.16)
PLACE = Pose3D(x=-0.24, y=0.14, z=0.12)
CUBE = Workpiece(id="blue-cube", size_m=(0.048, 0.048, 0.048), color="#2563eb")


class PickAndPlaceProgram(HiyelxProgram):
    name = "discobolus-pick-and-place"
    default_speed = MotionSpeed.NOMINAL
    target_frame = "tool0"

    async def setup(self, cell: RobotCell) -> None:
        await cell.spawn(CUBE, at=PICK)
        await cell.open_gripper()

    async def run(self, cell: RobotCell) -> None:
        async with cell.step("approach-pick"):
            await cell.move_to(PICK.above(0.16), speed=MotionSpeed.CRUISE)

        async with cell.step("grasp-cube"):
            await cell.move_to(PICK, speed=MotionSpeed.PRECISION)
            await cell.grasp(CUBE)
            await cell.dwell(0.25)

        async with cell.step("transfer"):
            await cell.move_to(PICK.above(0.16), speed=MotionSpeed.NOMINAL)
            await cell.move_to(PLACE.above(0.16), speed=MotionSpeed.CRUISE)

        async with cell.step("release-cube"):
            await cell.move_to(PLACE, speed=MotionSpeed.PRECISION)
            await cell.release(CUBE, at=PLACE, color="#10b981")
            await cell.dwell(0.25)
            await cell.move_to(PLACE.above(0.16), speed=MotionSpeed.NOMINAL)

    async def teardown(self, cell: RobotCell) -> None:
        await cell.home(speed=MotionSpeed.NOMINAL)


if __name__ == "__main__":
    PickAndPlaceProgram.execute()
```

```bash
uv run python pick_and_place.py                      # Smooth real-time execution on StudioHost
uv run python pick_and_place.py --speed 0.5          # Half-speed commissioning run
uv run python pick_and_place.py --config robot.yaml  # Headless offline run
```

---

## HIYELX Runtime Modules

```mermaid
flowchart TB
    IDE["HIYELX SDK & CLI\nHiyelxProgram · hiyelx.Machine · hiyelx run/probe"]
    Studio["HIYELX Studio (studio-app/)\nConfigure · Connect · Operate · Observe · Praxis"]
    Hub["HIYELX Hub\nCalibrated Open-Source Twins & Drivers"]

    subgraph Runtime["HIYELX Runtime (src/hiyelx/) — Local-First Single Authority"]
        Ledger["HIYELX Ledger · history.sqlite3 · LeRobot v2.1 · gRPC · HTTP/SSE"]
        Kernel["HIYELX Kernel · Kahn DAG · Config v2/v3 · Lifecycle"]
        Shield["HIYELX Shield · PolicyShield · safe_stop()"]
        Motion["HIYELX Motion · FrameTree · BiRRT · CHOMP · 50 Hz TOPP-RA"]
        Cortex["HIYELX Cortex · Model-Agnostic Policy Runner"]
        Sim["HIYELX Pulse (50 Hz) & HIYELX Forge (500 Hz MuJoCo)"]
        Bridge["HIYELX Bridge (HAL) · CalibratedMotor · Drivers · Driver SDK"]
    end

    IDE <-->|"127.0.0.1 or YAML"| Ledger
    Studio <-->|"127.0.0.1"| Ledger
    Hub --> Bridge
    Hub --> Sim
    Ledger --> Kernel
    Kernel --> Shield
    Motion --> Shield
    Cortex --> Shield
    Shield --> Bridge
    Shield --> Sim
```

Full catalog and maturity matrix: [`docs/architecture/preseed-modules.md`](docs/architecture/preseed-modules.md).

### Reference Platforms & Open-Source Twins

Every workspace ships with **5 `@hiyelx Verified` reference archetypes** (`Discobolus A6`, `Kouros S5`, `Laocoon B8`, `Lagari R2`, `Hera M6`), calibrated open-source Hub twins (**`community/lerobot/so-101@2.0.0`** and **`community/universal-robots/ur5e@2.0.0`** pulled via `hiyelx pull`), and 1-click `.urdf`/`.zip` import.

---

## CLI & Optional Extras

Most-used commands (full reference in [`docs/development/cli-and-python-sdk.md`](docs/development/cli-and-python-sdk.md)):

```bash
uv run hiyelx probe --json                                               # Inspect local CPU/GPU, kernels & Studio
uv run hiyelx pull so-101 --offline                                      # SHA-256 verify & cache a Hub twin
uv run hiyelx run so-101 --physics auto                                  # Run a Hub alias, design dir, or YAML config
uv run hiyelx studio --web --port 8765 --write-credentials api-key.json  # Start Studio + write api-key.json
uv run hiyelx connect init my-app && uv run hiyelx connect check         # Scaffold & test IDE connection
uv run hiyelx policy test my-arm --scenario collision_block --json       # Audit HIYELX Shield safety gates
uv run hiyelx verify my-arm --seeds 5 --lerobot-out ./lerobot_ds --json  # Headless Forge CI + LeRobot v2.1 export
uv run hiyelx hil-compare trace.json --design so-101 --out report.json   # Real-to-Sim RMSE comparison in 500 Hz Forge
uv run hiyelx sysid trace.json --design so-101 --out-profile cal.yaml    # Calibrate physics_profile.yaml via SysID
uv run hiyelx mcp --print-tools                                          # Inspect read-only-by-default local MCP tools
uv run hiyelx deploy systemd my-arm/hiyelx.yaml --host 10.0.0.5 --dry-run # Hardened Linux SSH/systemd deployment
```

Optional extras (core wheel stays lightweight with zero vendor SDKs):

```bash
uv pip install -e ".[mujoco]"      # HIYELX Forge 500 Hz MuJoCo physics & GPU RGB-D camera
uv pip install -e ".[feetech]"     # Feetech STS3215 (LeRobot SO-101) SyncBus & Motor driver
uv pip install -e ".[dynamixel]"   # ROBOTIS DYNAMIXEL XL430 Protocol 2.0 + SyncBus driver
uv pip install -e ".[camera]"      # V4L2 / OpenCV HAL v2 camera driver
uv pip install -e ".[imu]"         # Serial IMU HAL v2 driver
uv pip install -e ".[onnx]"        # HIYELX Cortex local ONNX Runtime policy inference
uv pip install -e ".[pybullet]"    # PyBullet physics adapter
uv pip install -e ".[kinematics]"  # Pinocchio / Pink / SciPy solvers
```

---

## Development & Verification

```bash
uv run ruff check .
uv run pyright
TMPDIR=/tmp uv run pytest
TMPDIR=/tmp uv run python scripts/verify_clean_install.py
pnpm --dir studio-app typecheck && pnpm --dir studio-app test && pnpm --dir studio-app build
```

## Documentation

- [Documentation Index](docs/README.md) · [10-Minute Quickstart](docs/quickstart.md)
- [HIYELX Python Coding Standard](docs/development/coding-standard.md) · [CLI & Python SDK Reference](docs/development/cli-and-python-sdk.md)
- [System Architecture](docs/architecture/system-architecture.md) · [Product Family & Runtime Modules](docs/architecture/preseed-modules.md) · [ADRs](docs/decisions/README.md)
- [Pre-Seed Charter](PRESEED.md) · [v2.0.0 Roadmap & WBS](docs/ROADMAP.md) · [Changelog](CHANGELOG.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md)

## Safety Notice

HIYELX's collision checks, `HIYELX Shield` (`PolicyShield`), operation deadlines, and `safe_stop()` are a best-effort software engineering baseline. **HIYELX is not a certified functional-safety controller (e.g., ISO 13849 / IEC 61508).** Always keep an independent physical emergency stop and power cutoff when operating real hardware.

## License

Licensed under the [**Apache License 2.0**](LICENSE).
