# Changelog

All notable changes to **HIYELX** are documented in this file.
Release milestones track the Pre-Seed to Seed engineering roadmap ([`PRESEED.md`](PRESEED.md) · [`docs/ROADMAP.md`](docs/ROADMAP.md)).

---

## [1.4.0] — 2026-12-19

### HIYELX Python Coding Standard, Expanded SDK & Portable Routes
- **`HiyelxProgram` & `RobotCell` (`src/hiyelx/program.py`, `docs/development/coding-standard.md`):** Introduced the declarative application lifecycle (`setup → run → teardown` with automatic `safe_stop()` on exit/interrupt), spatial primitives (`Pose3D`, `Pose2D`, `JointPose`, `Workpiece`), smooth industrial speed profiles (`MotionSpeed.PRECISION / NOMINAL / CRUISE`), built-in CLI flags (`--speed`, `--config`, `--fast`, `--key`), and deterministic non-realtime testing.
- **Expanded `hiyelx.Machine` Clients & Connect Kit (`src/hiyelx/client.py`, `src/hiyelx/connect_kit.py`):** Added `CameraClient`, `ImuClient`, `BaseClient` (with live AMR base sync), `WorldClient` (3D workpieces & obstacle sync), `PosesClient` (two-way Saved Poses), 50 Hz collision-free motion streaming, portable `routes/*.yaml` bundles, and `hiyelx connect init|check`.

### Redesigned HIYELX Studio (`Configure · Connect · Operate · Observe`), Praxis & Flagship Fleet
- **Streamlined 4-Section Studio (`studio-app/`):** Consolidated robot workflows into **Configure** (`Topology · Builder · Code`), **Connect** (3-step IDE setup & templates), **Operate** (full-bleed Light/Dark 60 FPS 3D stage with `Live · Control · Praxis` drawer, inline jog pose save, GPU trail, Teach-to-Code, and structured **IDE Command Stream**), and **Observe** (SSE Monitor, Replay, Diagnostics).
- **`HIYELX Praxis (SI)` & Flagship Platforms:** Upgraded spatial task-to-Python compilation (`PraxisPlannerPanel`) generating runnable `HiyelxProgram` code, and standardized the 5 `@hiyelx Verified` platforms: **Discobolus A6**, **Kouros S5**, **Laocoon B8**, **Lagari R2**, and **Hera M6**.

### Packaging Hygiene, CI Stability & Showcase Refresh
- **Zero Vendor SDKs in Core Dependencies (`pyproject.toml`):** Moved `dynamixel-sdk` from core dependencies into the optional `hiyelx[dynamixel]` extra with an actionable missing-extra `ImportError` at the concrete transport boundary.
- **Deterministic CI (`ci.yml`, `tests/unit/runtime/test_control.py`):** Scoped SQLite contention timing strictly to the active contention window, migrated GitHub Actions macOS runners to `macos-latest`, unified versions to `1.4.0`, and aligned all architecture/roadmap docs and README showcase.

---

## [1.2.5] — 2026-12-12

### Composable Resources & Right-Handed Component Frame System (`ADR 0007`, `ADR 0008`)
- **Component Frame Tree (`src/hiyelx/config/v2/models.py`, `src/hiyelx/motion/frames.py`, `@hiyelx/kinematics-engine`):** Added cycle-checked `world → parent → child` coordinate frames (`translation` in `mm`, Rodrigues `ov_degrees` orientation, and `box` / `sphere` / `capsule` collision `geometry`), Form + JSON frame authoring (`ComponentFramePanel`), and live 3D `WorldFrameTreeOverlay`.
- **Composable `sim.arm` & 5 `@hiyelx Verified` Reference Platforms:** Eliminated phantom fallback robots on unconfigured blank machines; introduced composable `sim.arm` (`discobolus-a6`, `kouros-s5`, `ur5e`) + `sim.gripper` (`grab_delay_ms`), canonical `community/<publisher>/<id>@<version>` references, and 5 curated platforms: **`HIYELX Discobolus A6`** (6-DOF), **`HIYELX Kouros S5`** (5-DOF), **`HIYELX Laocoon B8`** (`2×4-DOF` bimanual), **`HIYELX Nike R2`** (AMR), and **`HIYELX Apollo G2`** (2-axis gimbal).
- **`HIYELX Cortex` & Workcell Geometry:** Added deterministic natural-language task-to-motion planning (`CortexPlannerPanel` / `cortex.ts`) and geometric workcell obstacles & place zones (`spheres`, `boxes`, `zones`).

### `hiyelx.Machine` Python SDK & Frame-Aware Motion / Forge
- **`from hiyelx import Machine` (`src/hiyelx/client.py`, `src/hiyelx/studio/machine_bridge.py`):** Shipped zero-boilerplate async Python SDK (`Machine`, `ArmClient`, `GripperClient`, `MotionClient`) running identically against offline `robot.yaml` / `hiyelx.yaml` configs and live `127.0.0.1` `StudioHost` sessions (`/api/v1/machine/state` & `/api/v1/machine/command` with 256-bit capability auth), paired with Studio's `PythonConnectPanel` and [`examples/machine_sdk_quickstart.py`](examples/machine_sdk_quickstart.py).
- **End-to-End Frame-Aware Planning & MuJoCo Compilation (`src/hiyelx/motion/studio_bridge.py`, `src/hiyelx/simulation/forge/mjcf_compiler.py`):** Enabled target-frame motion planning (e.g., `await machine.motion.move_to(x, y, z, frame="gripper-1")`), merged static and attached `frame.geometry` collision volumes without double-offsetting, and compiled articulated `sim.arm` + `sim.gripper` + static frame geometries into 500 Hz `HIYELX Forge` MJCF.

### Studio Surface Simplification, Repository Hygiene & Documentation Suite
- **4-Stage Studio Workflow:** Added the Fleet workflow banner (`Configure → Motion → Simulate → Connect`), decluttered machine cards (`HIYELX Pulse` / `HIYELX Forge` badges + resource/frame counts), added a persistent 1-click `Python SDK` header shortcut across all machine tabs, and upgraded `Configure → Code` (`machine_sdk.py`) to `from hiyelx import Machine`.
- **Clean Repository Layout & GitHub Governance:** Relocated embedded `StudioHost` fallback shell assets into `src/hiyelx/studio/assets/` (removing the duplicate root `studio/` folder), renamed Studio test suites to capability-based filenames, unified package versions at `1.2.5`, hardened `.github/` (`ci.yml` with `forge-physics` MuJoCo gate & SDK smoke, `CODEOWNERS`, PR/Issue templates), and published [`docs/architecture/preseed-modules.md`](docs/architecture/preseed-modules.md) and [`docs/development/cli-and-python-sdk.md`](docs/development/cli-and-python-sdk.md).

---

## [1.2.0] — 2026-12-07

### Runtime Calibration & `bind_to` Enforcement
- **3-Way Calibrated Parity (`src/hiyelx/runtime/binding.py`):** Added `CalibratedMotor(Motor)` and `RuntimeBindingTable` (`q_hw = direction * q_logical + zero_offset_rad + trim_rad`) with `< 1e-4 rad` verified parity across `RuntimeManager`, `HIYELX Pulse`, and `HIYELX Forge`.

### Multi-Limb / Bimanual Kinematics & Self-Collision
- **Branching Group Kinematics (`src/hiyelx/kinematics/multilimb.py`):** Added `MultiLimbKinematics`, `HIYELXSolver.from_design`, whole-tree cross-branch capsule/OBB self-collision in `CollisionChecker`, synchronized 50 Hz `HiyelxMotionService.plan_multi_group_move`, `MultiLimbPolicyShield`, and Studio's contextual bimanual arm selector.

### 1-Click URDF/ZIP Import & Guided Calibration Wizard
- **Streamlined Design Import & Calibration:** Added `import_bundle` RPC (`24 MiB` cap) + browser `.urdf` fallback and the 3-step `GuidedCalibrationWizard` persisting calibration exclusively to machine-local `robot.yaml`.

---

## [1.1.0] — 2026-12-06

- **Single-Source `RobotDesign` & Scoped Library (`src/hiyelx/design/`, `src/hiyelx/library/`):** Canonical `design.yaml` + branching `urdf_tree` + typed `mounts` + STL/GLB assets, `hiyelx design init-so101|import|check|list|publish|bind` CLI, scoped `local / workspace / community` `LibraryProvider` with `workspace_id` isolation, branching `HIYELX Forge` `<mesh>` compiler, Three.js `STL`/`GLB` stage loader, and lossless `@hiyelx/config-engine` round-trip YAML patching.

---

## [1.0.0] — 2026-12-05

- **`HIYELX Forge` Rigid-Body Physics & CI (`src/hiyelx/simulation/forge/`):** Optional 500 Hz MuJoCo backend behind HAL (`hiyelx[mujoco]`) with URDF/conveyor MJCF compilation, `Computed Torque` / `PID + G(q)` / `Impedance` controllers, 6-axis Wrist F/T, compliant grasping, and headless `hiyelx verify` Domain Randomization CI.
- **Physical-AI `PolicyShield` & LeRobot `v2.1` (`src/hiyelx/policy/`):** Fail-closed action-chunk safety filter (`PolicyShield` + 50 Hz `PolicyRunner`) and zero-dependency LeRobot `v2.1` dataset recorder/validator (`hiyelx policy test`, `hiyelx dataset validate`).
- **Real-to-Sim & 3-Pane Motion Studio:** One-click `Replay in Forge` from recorded `history.sqlite3` fault frames and 3-pane 6-DOF SE(3) Motion Studio backed by Python `HiyelxMotionService`.

---

## [0.8.0] — 2026-11-28

- **Core Runtime, Config v2/v3, 6-Stage Motion & Driver SDK Baseline:** Resource state machine, vendor-neutral `Motor` HAL, Kahn DAG lifecycle, loopback gRPC (`proto/hiyelx/v1`), operation deadlines, ordered `safe_stop()`, `history.sqlite3`, `robot.yaml` v2 / Multi-Part `hiyelx.yaml` v3, `HIYELXSolver`, `BiRRT-Connect` / `CHOMP` / 50 Hz `TOPP-RA`, 2D Hybrid A*, `hiyelx scaffold motor-driver`, DYNAMIXEL XL430 driver, and WebGL2 Studio foundation.
