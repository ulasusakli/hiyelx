# Changelog

All notable changes to **HIYELX** are documented in this file.
Release milestones track the Pre-Seed to Seed engineering roadmap ([`PRESEED.md`](PRESEED.md) · [`docs/ROADMAP.md`](docs/ROADMAP.md)).

---

## [2.0.0] — Pre-Seed GA Candidate

### Faz 0 (`v2.0.0-alpha.1`) — Product Family Alignment, Single-Command Launch & Release Pipeline
- **Product Family & 7-Module Runtime Taxonomy ([`ADR 0009`](docs/decisions/0009-v2-product-family-runtime-modules-and-hal-v2.md)):** Formalized the 4-Product Family (**`HIYELX Runtime` · `HIYELX Studio` · `HIYELX Hub` · `HIYELX Cloud [v3.0]`**) and 7 named Runtime modules (**`Kernel` · `Bridge` · `Shield` · `Motion` · `Pulse & Forge` · `Cortex` · `Ledger`**), consolidating the `v2.0.0` Pre-Seed GA roadmap and WBS into [`docs/ROADMAP.md`](docs/ROADMAP.md).
- **`hiyelx probe [--json]` (`src/hiyelx/probe.py`):** Added read-only local diagnostics reporting Python/OS, CPU/GPU readiness (`CUDA` / `ROCm` / `Metal` / `CPU`), `HIYELX Pulse` / `Forge` / optional kernels, hardware extras, and Studio web bundle mode with zero vendor SDK leakage.
- **Single-Command `hiyelx run <target>` (`src/hiyelx/runner.py`):** Extended `hiyelx run` to launch local v1/v2/v3 configs, `RobotDesign` directories, curated short aliases (`so-101`, `ur5e`, `discobolus-a6`, `kouros-s5`, `laocoon-b8`, `lagari-r2`, `hera-m6`), and scoped Hub refs with `--physics {auto,kinematic,mujoco}`, `--dry-run`, and `--json`.
- **Wheel-Bundled Studio & OIDC PyPI Release (`scripts/bundle_studio_web.py`, `.github/workflows/release.yml`):** Added symlink-safe `bundled_wheel` resolution (`hiyelx/studio/web_dist/`) in `resolve_web_app_bundle()`, Hatchling `artifacts` packaging in `pyproject.toml`, and an OIDC Trusted Publishing workflow for TestPyPI/PyPI & GitHub Releases.

### Faz 1 (`v2.0.0-alpha.2`) — `HIYELX Hub` & Calibrated Open-Source Robot Twins
- **Strict `physics_profile.yaml` & Forge Dynamics (`src/hiyelx/design/physics_profile.py`, `src/hiyelx/simulation/forge/dynamics.py`):** Added Pydantic v2 actuator torque-speed derating, `armature` / `damping` / `frictionloss`, gearbox backlash, `LatencyBuffer` (`tx/rx/jitter ms`), contact friction, and sensor noise models compiled directly into 500 Hz `HIYELX Forge`.
- **Verified Open-Source Twins (`src/hiyelx/design/hub_twins.py`):** Added **`community/lerobot/so-101@2.0.0`** (6-DOF arm + jaw + STS3215 profile + wrist/overhead camera mounts) and **`community/universal-robots/ur5e@2.0.0`** (6-DOF 850 mm industrial arm + RTDE profile), each verified across 20/20-seed 500 Hz Forge Domain Randomization.
- **Signed Static Hub Pull (`hiyelx pull`, `src/hiyelx/library/registry.py`):** Added fail-closed HTTPS/local static registry client with HMAC-SHA256 index signature verification, archive + directory SHA-256 verification, symlink/zip-slip rejection, and 100% offline cache.

### Faz 2 (`v2.0.0-beta.1`) — `Bridge` HAL v2, `Kernel` 50/100 Hz Loop & `Shield` Arbitrator
- **HAL v2 Contracts & Multi-Type Scaffolds (`src/hiyelx/components/`, `src/hiyelx/sdk/hal_compliance.py`):** Added unified `MotorCommand` (`position`, `velocity`, `torque`, `impedance kp/kd`), `SyncBusTransport`, `Arm`, `Gripper`, `Camera`, and `Imu` SI HAL base classes, software-only compliance runners, and `hiyelx scaffold {motor-driver,camera-driver,imu-driver}`.
- **`HIYELX Kernel` Control Loop & Watchdog (`src/hiyelx/runtime/loop.py`, `operations.py`):** Added drift-compensated `MonotonicControlLoop` (`50/100 Hz`, `p50/p99` jitter & overrun telemetry), fail-closed `RuntimeWatchdog` (`< 20 ms` reverse-DAG `safe_stop()`), and unified v1/v2/v3 `RuntimeOperations`.
- **`HIYELX Shield` Lease-Based `CommandArbitrator` (`src/hiyelx/runtime/arbitrator.py`):** Enforced single active writer priority (`Hardware E-Stop > Watchdog > PolicyShield > Active Lease`) across manual jog, Python SDK, motion executor, and policy runners with TTL expiry `safe_stop()` and secret redaction.
- **Opt-In Hardware Drivers (`src/hiyelx/drivers/{feetech,dynamixel,camera,imu}/`):** Shipped `hiyelx[feetech]` (`STS3215Motor` + `FeetechSyncBusTransport`), `hiyelx[dynamixel]` (`XL430Motor` position + `DynamixelSyncBusTransport`), `hiyelx[camera]` (`OpenCvCamera` zero-SDK-leak), and `hiyelx[imu]` (`SerialImu`), all verified via fake-transport compliance suites.

### Faz 3 (`v2.0.0-beta.2`) — `Forge` GPU RGB-D Camera, `Cortex` Policies & `Ledger` MCP/Deploy
- **Local GPU Offscreen RGB-D Camera (`src/hiyelx/simulation/forge/camera.py`):** Added `ForgeCamera` behind the HAL v2 `Camera` contract (`rgb8`/`bgr8`/`gray8`, `depth32f_m`/`depth16_mm`, exact pinhole `CameraIntrinsics`, seeded lighting/pose/FOV/noise/dropout Domain Randomization, bit-exact scene restoration).
- **`HIYELX Cortex` Policy Engine (`src/hiyelx/policy/cortex.py`, `adapters/{onnx,remote}.py`):** Added `hiyelx[onnx]` (`OnnxPolicyAdapter`), `RemotePolicyClient` (`lerobot_http`, `vla_action`, `hiyelx_json` with HTTPS enforcement and token redaction), `TemporalEnsembler`, synchronized camera skew checks, and 50 Hz closed-loop `CortexRunner` behind `HIYELX Shield` exporting `LeRobot v2.1`.
- **`HIYELX Ledger` gRPC v1, `hiyelx mcp` & `hiyelx deploy` (`proto/hiyelx/v1/runtime.proto`, `src/hiyelx/rpc/`, `src/hiyelx/mcp/`, `src/hiyelx/deploy/`):** Expanded gRPC v1 (`Machine`, `Arm`, `Camera`, `Policy`, `Motor`), added capability-guarded read-only-by-default local JSON-RPC 2.0 `hiyelx mcp` stdio server, and shipped hardened Linux SSH/`systemd` `hiyelx deploy systemd|rollback` with SHA-256 staging and automatic rollback.

### Faz 4 (`v2.0.0`) — Real-to-Sim HIL/SysID Calibration, Bench Parity & Studio Proof Surfaces
- **`hiyelx hil-compare` & `hiyelx sysid` (`src/hiyelx/simulation/forge/hil.py`):** Added causal 500 Hz Forge replay for native HIL JSON, `LeRobot v2.1` JSONL, and history JSONL traces with per-joint position/velocity/torque RMSE, lag estimation, JSON/Markdown reports, and deterministic pattern-search `physics_profile.yaml` SysID (`provenance.source = "sysid_measured"`).
- **Consent-Gated Bench Validation (`src/hiyelx/acceptance/{bench,profiles}.py`, `tests/hardware/test_so101_bench_acceptance.py`):** Added `FEETECH_STS3215_ACCEPTANCE_PROFILE`, `run_so101_bench_parity` (`Pulse → Forge → SO-101 SyncBus` behind `PolicyShield` + `CommandArbitrator` with guaranteed `sync_disable_torque`), and opt-in `pytest -m hardware` acceptance tests.
- **Studio `Observe` Proof Surfaces (`src/hiyelx/studio/observe_proof.py`, `studio-app/features/monitor/MonitorView.tsx`):** Added `GET /api/v1/observe/proof` and `POST /api/v1/observe/hil-compare` in `StudioHost`, live `HIYELX Shield Intervention Timeline` (verdict counts, latency, violation codes, interactive filters), and `HIL Real-to-Sim RMSE` evidence cards with per-joint bars and local JSON report import.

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
