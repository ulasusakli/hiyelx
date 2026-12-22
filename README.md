<div align="center">

<img src="docs/assets/hiyelx-hero.svg" alt="HIYELX — The Local-First Robotics IDE &amp; Safety Runtime for Physical AI" width="100%" />

<br />

# HIYELX

**The Local-First Robotics IDE, Deterministic HAL Runtime &amp; Safety Stack for Physical AI**

[![Quality Gate](https://github.com/ulasusakli/hiyelx/actions/workflows/ci.yml/badge.svg)](https://github.com/ulasusakli/hiyelx/actions/workflows/ci.yml)
![Version 1.4.0](https://img.shields.io/badge/version-1.4.0-0f172a)
![Python 3.12+](https://img.shields.io/badge/python-3.12%2B-2563eb)
![Studio: React + TypeScript](https://img.shields.io/badge/studio-TypeScript%20%2B%20React-1e293b)
[![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-10b981)](LICENSE)

*Change the hardware, not the application.*

[Why HIYELX](#why-hiyelx) · [How It Compares](#how-hiyelx-compares) · [Quickstart](#quickstart) · [HIYELX Studio](#hiyelx-studio) · [Flagship Robots](#flagship-robots) · [CLI & Extras](#cli--optional-extras) · [Docs](#documentation)

</div>

---

## Why HIYELX?

HIYELX lets you configure robots declaratively, plan collision-free 50 Hz trajectories, verify physics in 500 Hz MuJoCo CI, guard learned policies with `PolicyShield`, and control machines from Python — **100% locally on `127.0.0.1` with zero cloud account or ROS 2 boilerplate.**

- **One Python SDK everywhere:** Write structured async Python with [`HiyelxProgram`](docs/development/coding-standard.md) or `from hiyelx import Machine` and run the exact same code against an offline `robot.yaml`, live HIYELX Studio over `127.0.0.1`, 500 Hz MuJoCo physics, or physical actuators behind the HAL.
- **Dual simulation & headless CI behind HAL:** Start immediately with zero extra dependencies in **HIYELX Pulse (50 Hz kinematics)**, or enable **HIYELX Forge (500 Hz MuJoCo rigid-body physics)** for contact dynamics, `hiyelx verify` Domain Randomization CI, and 1-click Real-to-Sim replay.
- **Safety & Physical-AI native:** Right-handed `world → parent → child` coordinate frames, fail-closed `PolicyShield` before actuator dispatch, reverse-DAG `safe_stop()`, local SQLite WAL telemetry (`history.sqlite3`), and zero-dependency **LeRobot `v2.1`** dataset export.

---

## How HIYELX Compares

| Capability | **HIYELX** | **Viam** | **ROS 2** | **MoveIt 2** |
|---|---|---|---|---|
| **Primary Role** | Local-first Robotics IDE, HAL runtime & Physical-AI safety stack | Cloud-managed robotics & fleet platform | Distributed robotics middleware (DDS) | Manipulation & motion planning on ROS 2 |
| **100% Offline / Local-First** | **Yes** (`127.0.0.1`, SQLite WAL, zero cloud account) | Cloud-centric control plane | Yes | Yes |
| **Time to First 3D + Python Run** | Minutes (`uv` + single SDK + Studio) | Fast (`viam-server` + cloud config) | High (`colcon`, DDS, URDF/SRDF, RViz, Gazebo) | High (ROS 2 + Setup Assistant + `ros2_control`) |
| **Built-In 500 Hz Physics & DR CI** | **Yes** (`HIYELX Forge` MuJoCo + `hiyelx verify`) | External | External (Gazebo / Isaac / MuJoCo) | External |
| **Physical-AI Gate & Data Pipeline** | **Native** (`PolicyShield` + LeRobot `v2.1` + `Praxis`) | Cloud ML & data sync | Third-party packages | Traditional planning focus |
| **Hardware Driver Ecosystem** | Early (`XL430` + external driver SDK; `v1.5` bench gate) | Broad | Largest (industrial & research) | Broad industrial arms |

---

## Quickstart

Requires **Python 3.12+**, [`uv`](https://docs.astral.sh/uv/), and **Node.js 20+ / `pnpm`** (for Studio UI).

### 1. Install & Launch HIYELX Studio Locally

```bash
git clone https://github.com/ulasusakli/hiyelx.git
cd hiyelx
uv sync --all-groups

# Build the Studio web app once, then start local StudioHost on 127.0.0.1:8765
pnpm --dir studio-app install --frozen-lockfile && pnpm --dir studio-app build
uv run hiyelx studio --web --port 8765 --write-credentials api-key.json
```

Open the printed `http://127.0.0.1:8765/app/#capability=...` Launch URL in your browser (or attach it on the **Connect** tab).

### 2. Run from Your IDE

Create a separate Python app in **VS Code, Cursor, or PyCharm** and install `hiyelx` from GitHub or your local clone *(until the PyPI release)*:

```bash
uv init my-robot-app && cd my-robot-app

# Option A: Install from GitHub
uv add "hiyelx @ git+https://github.com/ulasusakli/hiyelx.git"

# Option B: Install directly from your local clone (offline, picks up local edits)
# uv add --editable /path/to/hiyelx
```

Copy your `api-key.json` into `my-robot-app/`, create `pick_and_place.py` using the [**HIYELX Python Coding Standard**](docs/development/coding-standard.md), and run it while watching **Operate** in HIYELX Studio:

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

## HIYELX Studio

HIYELX Studio organizes robot workflows into four focused sections:

| Section | What You Do Here |
|---|---|
| **1. Configure** | `Topology · Builder · Code` — Manage local host status, assemble HAL components & coordinate frames, pick a workcell template, and edit `robot.yaml` / `environment.yaml` with live URDF preview. |
| **2. Connect** | 3-step onboarding: attach `StudioHost`, copy IDE setup & `api-key.json` (`hiyelx connect init`), verify with `Ping` / quick test actions, and run starter `HiyelxProgram` templates. |
| **3. Operate** | Full-bleed Light/Dark 60 FPS 3D stage with a 3-tab drawer (`Live · Control · Praxis`), structured **IDE Command Stream**, manual Cartesian/Joint jog with inline two-way Saved Poses & Teach-to-Code, **HIYELX Praxis (SI)** spatial motion-to-Python planner, 50 Hz trajectory preview, and always-accessible `Safe Stop`. |
| **4. Observe** | Machine-scoped 3D Scene & log **Replay** (synchronized WebGL stage, timeline scrubber, and run logs) plus unified **Monitor** (live multi-joint telemetry, embedded structured logs, and guided Fault Inspector). |

---

## Flagship Robots

Every workspace includes **5 `@hiyelx Verified` robot platforms** (plus blank machines and `.urdf`/`.zip` import):

| Robot | Reference | Type |
|---|---|---|
| **HIYELX Discobolus A6** | `community/hiyelx/discobolus-a6@1.0.0` | 6-DOF industrial collaborative arm |
| **HIYELX Kouros S5** | `community/hiyelx/kouros-s5@1.0.0` | 5-DOF compact desktop manipulator |
| **HIYELX Laocoon B8** | `community/hiyelx/laocoon-b8@1.0.0` | `2×4-DOF` bimanual dual-arm platform |
| **HIYELX Lagari R2** | `community/hiyelx/lagari-r2@1.0.0` | Differential-drive autonomous mobile rover (AMR) |
| **HIYELX Hera M6** | `community/hiyelx/hera-m6@1.0.0` | Mobile manipulator (`AMR + 6-DOF arm`) |

---

## Architecture

```mermaid
flowchart TB
    IDE["Your Python IDE\nHiyelxProgram · from hiyelx import Machine"]
    Studio["HIYELX Studio (studio-app/)\nConfigure · Connect · Operate · Observe"]
    Host["Local StudioHost (127.0.0.1)\n256-Bit Capability Token · Machine Bridge · SSE"]
    Core["HIYELX Core (src/hiyelx/)\nConfig v2/v3 · FrameTree · 50 Hz Motion · PolicyShield · Runtime"]
    HAL["Hardware & Physics Abstraction Layer (HAL)\nPulse (50 Hz) · Forge (500 Hz MuJoCo) · Hardware Drivers"]

    IDE <-->|"127.0.0.1 or direct robot.yaml"| Host
    Studio <-->|"127.0.0.1"| Host
    Host --> Core
    IDE --> Core
    Core --> HAL
```

- **Local-First:** No cloud account, network connection, or external control plane is required.
- **HAL Isolation:** Vendor SDKs (`mujoco`, `dynamixel-sdk`, external drivers) stay strictly in optional extras behind HAL adapters.

---

## CLI & Optional Extras

Most-used commands (full reference in [`docs/development/cli-and-python-sdk.md`](docs/development/cli-and-python-sdk.md)):

```bash
uv run hiyelx studio --web --port 8765 --write-credentials api-key.json  # Start Studio + write api-key.json
uv run hiyelx connect init my-app && uv run hiyelx connect check         # Scaffold & test IDE connection
uv run hiyelx init my-arm --template 6-dof-arm                           # Scaffold a local robot project
uv run hiyelx validate-config my-arm/hiyelx.yaml                         # Validate robot.yaml (v2) / hiyelx.yaml (v3)
uv run hiyelx policy test my-arm --scenario collision_block --json       # Audit PolicyShield safety gates
uv run hiyelx verify my-arm --seeds 5 --lerobot-out ./lerobot_ds --json  # Headless Forge CI + LeRobot v2.1 export
uv run hiyelx runtime start my-arm/hiyelx.yaml                           # Run deterministic local runtime
```

Optional extras (core install stays lightweight with zero vendor SDKs):

```bash
uv pip install -e ".[mujoco]"      # HIYELX Forge 500 Hz MuJoCo physics
uv pip install -e ".[dynamixel]"   # ROBOTIS DYNAMIXEL XL430 Protocol 2.0 driver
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
- [System Architecture](docs/architecture/system-architecture.md) · [Core Modules](docs/architecture/preseed-modules.md) · [ADRs](docs/decisions/README.md)
- [Pre-Seed Charter](PRESEED.md) · [Roadmap](docs/ROADMAP.md) · [Changelog](CHANGELOG.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md)

## Safety Notice

HIYELX's collision checks, `PolicyShield`, operation deadlines, and `safe_stop()` are a best-effort software engineering baseline. **HIYELX is not a certified functional-safety controller (e.g., ISO 13849 / IEC 61508).** Always keep an independent physical emergency stop and power cutoff when operating real hardware.

## License

Licensed under the [**Apache License 2.0**](LICENSE).
