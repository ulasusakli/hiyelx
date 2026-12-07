# Changelog

All notable changes to **HIYELX** are documented here.
The repository follows semantic milestone staging toward the `v1.0` public release, `v1.5` hardware deployment, and `v2.0` Pre-Seed platform target.

---

## [v1.2.0-core] — 2026-12-07 (Runtime Calibration Dispatch, Multi-Limb Kinematics & Guided Studio Flow)

### Runtime Calibration & `bind_to` Enforcement (`P2.1`)
- **Canonical Calibration & Binding Table (`src/hiyelx/runtime/binding.py`):** Added `CalibratedMotor(Motor)`, `RuntimeBindingTable`, and fail-closed `RuntimeBindingError` / `UnknownJointBindingError` / `UnknownMountBindingError`, aligning Python, TypeScript (`@hiyelx/config-engine`), and Studio on `q_hw = direction * q_logical + zero_offset_rad + trim_rad`.
- **3-Way Parity (`RuntimeManager` ↔ `Pulse` ↔ `Forge`):** Wired `calibration` and `bind_to` resolution across `RuntimeManager`, `RuntimeMotionExecutor`, `PolicyRunner`, `KinematicSimulationBackend`, `HIYELXForgeBackend`, and `mjcf_compiler` with `< 1e-4 rad` verified logical parity and `XL430Motor` fake-transport tests.

### Multi-Limb / Bimanual Kinematics & Cross-Branch Self-Collision (`P2.2`)
- **Whole-Tree Multi-Group Kinematics (`src/hiyelx/kinematics/multilimb.py`):** Added `MultiLimbKinematics`, `KinematicGroupInfo`, `HIYELXSolver.from_design`, `bind_to`-aware config limit merging, and terminal mount/geometry tool-offset resolution so branching `RobotDesign` packages (including `community/hiyelx-bimanual-starter@1.0.0`) compute exact root-frame link transforms and narrow-phase capsule/OBB cross-branch self-collision clearance.
- **Synchronized Dual-Arm Motion & Policy Safety:** Extended `CollisionChecker`, `HiyelxMotionService` (`plan_multi_group_move`), `PolicyShield`, and `MultiLimbPolicyShield` to plan and guard multi-arm trajectories at 50 Hz, failing closed (`MotionCollisionError` / `safe_stop`) on cross-branch collisions and executing directly on `RuntimeMotionExecutor` and `HIYELXForgeBackend`.
- **Contextual Studio Bimanual Selector:** Added `extractKinematicGroupsFromRobotConfig` and `computeCrossBranchClearance` in `@hiyelx/kinematics-engine` and a calm contextual `Left Arm` / `Right Arm` selector + live cross-arm clearance badge in `KinematicsLabView` that renders **only** for multi-limb robots (zero extra controls on single-arm robots).

### Simplified Library UX, 1-Click URDF/ZIP Import & Guided Calibration Wizard (`P2.3`)
- **1-Click `.urdf`/`.zip` Import:** Added `import_bundle` RPC in `src/hiyelx/design/studio_bridge.py` (with scoped 24 MiB body cap on `/api/v1/library/designs`) and streamlined `DesignLibraryPanel` with progressive disclosure and offline browser `.urdf` import fallback.
- **3-Step `GuidedCalibrationWizard`:** Added step-by-step joint selection, zero-offset / `+1/-1` direction / trim tuning, live preview, and diff-backed save strictly to machine-local `robot.yaml` without mutating shared `design.yaml`.

---

## [v1.1.0] — 2026-12-06 (Single-Source `RobotDesign`, Branching Forge/Studio Meshes & Scoped Design Library)

### Single-Source `RobotDesign` & Scoped Library (`src/hiyelx/design/`, `src/hiyelx/library/`)
- **Canonical URDF Design Packages:** Added `design.yaml` manifest, branching `urdf_tree` kinematic parser (supporting serial arms, bimanual topologies, and multi-limb/mobile bases), typed `mounts` (camera/IMU/tool frames), asset bundling, URDF/xacro importer, and starter presets (`SO-101` single-arm + `community/hiyelx-bimanual-starter@1.0.0`).
- **Scoped File-Backed `LibraryProvider`:** Added `local`, `workspace`, and `community` design tiers with strict `workspace_id` isolation, `forked_from` lineage tracking, and `hiyelx design init|import|validate|inspect|library|bind` CLI commands.
- **Hardware Binding & Physical Calibration Engine (`src/hiyelx/design/binding.py`):** Added `hiyelx.yaml` v2 `design_ref`, XOR-validated `bind_to` (`joint` / `mount`), and per-joint `calibration` (`zero_offset_rad`, `direction: +1/-1`, `trim_rad`) with verified `logical_to_hardware_rad` ↔ `hardware_to_logical_rad` math — keeping physical calibration strictly in `hiyelx.yaml` and out of shared `design.yaml`.

### Branching `HIYELX Forge` Meshes & Studio Design Library UI
- **Branching Forge MJCF Compiler:** Upgraded `HIYELX Forge` to compile branching `RobotDesign` trees with `mounts`, STL collision/visual `<mesh>` assets, and staged `meshdir` directories into MuJoCo.
- **`StudioHost` Lifecycle RPCs & Three.js Mesh Loader:** Added `/api/v1/library/designs` (`seed_starters`, `fork`, `publish` with optional 20-step Forge smoke test, `scaffold_config`) and `/assets` streaming, plus Three.js `STL`/`GLB` mesh loading in Studio's 3D stage.
- **Studio `DesignLibraryPanel` & Round-Trip `config-engine`:** Added lossless YAML round-trip patching (`@hiyelx/config-engine`) and Builder's interactive **Robot Design Library** panel (`All / Local / Workspace / Community`, `Seed Starters`, `Fork`, `Publish`, live calibration matrix preview, and 1-click `Bind & Apply to robot.yaml`).

---

## [v1.0.0] — 2026-12-05 (Local-First RDE, HIYELX Forge & PolicyShield Core)

### Physics, Robotics CI/CD & Real-to-Sim
- **`HIYELX Forge` Rigid-Body Physics (`src/hiyelx/simulation/forge/`):** Optional 500 Hz sub-stepped MuJoCo engine strictly behind the HAL (`hiyelx[mujoco]`), featuring 1:1 URDF & moving-conveyor MJCF compilation, `Computed Torque` / `PID + G(q)` / `Impedance` control laws, 6-axis Wrist F/T sensor, `condim="4"` compliant grasping, physical `safe_stop()` braking telemetry, and live loopback RPC (`POST /api/v1/simulation/forge`).
- **Headless Robotics CI/CD (`hiyelx verify`):** Multi-seed Domain Randomization verification (`mass`, `friction`, `damping`, body pose perturbations, sensor noise), signed `--plan` trajectory gating, deterministic synthetic episode generation (`hiyelx.synthetic_dataset.v2`), and direct `--lerobot-out` export.
- **Real-to-Sim Loop (`Observe ↔ HIYELX Forge`):** One-click `Replay in Forge` handoff from recorded `history.sqlite3` fault frames in `Observe` into `Simulate` for live physics reproduction, plus 5-seed DR CI and Synthetic Data cards.

### Physical-AI `PolicyShield` & LeRobot `v2.1` Data Pipeline
- **Fail-Closed `PolicyShield` & 50 Hz `PolicyRunner` (`src/hiyelx/policy/`):** Vendor-neutral `PolicyProtocol` guarded by deterministic joint limit, velocity/acceleration, 3D collision clearance (`CollisionChecker` + `WorldState`), floor bound, singularity, torque saturation, and `NaN`/`Inf` checks across `HIYELX Pulse`, `HIYELX Forge`, and live `RuntimeManager`.
- **Zero-Dependency LeRobot `v2.1` Pipeline:** `LeRobotDatasetRecorder`, `export_synthetic_bundle_to_lerobot`, and fail-closed `validate_lerobot_dataset` emitting `meta/info.json`, `tasks.jsonl`, `episodes.jsonl`, `stats.json`, and `data/chunk-000/*.jsonl` (plus automatic `.parquet` when optional `pyarrow` is installed).
- **CLI & Studio Policy Gate:** Added `hiyelx policy test`, `hiyelx dataset validate`, `POST /api/v1/policy/shield`, and Studio's interactive `PolicyShield Gate` + `LeRobot v2.1` export.

### Motion Studio & Repository Hygiene
- **3-Pane 6-DOF Motion Studio:** Clean English CAD layout, 6-DOF SE(3) RPY IK, Tool (TCP) frame & Approach step, Named Poses, 3D Ghost target, Risk/Speed trajectory colors, and Python `HiyelxMotionService` HTTP bridge (`POST /api/v1/motion/plan`).
- **Source & Docs Purification:** Removed 8 orphaned legacy Studio TSX views (`-5,413` lines of dead code) and consolidated project plans, architecture docs, and ADRs (`0001`–`0006`) to match `v1.0` reality.

---

## [v0.8] — 2026-11-28 (Pre-Seed Engineering Baseline)

### Core Runtime, Kinematics & Studio Foundation
- **Deterministic Runtime & HAL:** Resource Core, vendor-neutral `Motor` API, Kahn DAG startup/rollback/reverse shutdown, loopback gRPC boundary (`proto/hiyelx/v1`), RB-1 deadlines, RB-2 ordered `safe_stop()`, private Unix-socket owner, and SQLite WAL `history.sqlite3`.
- **Configuration v2 & Multi-Part v3:** Fail-closed `robot.yaml` (`v2`) and Multi-Part `hiyelx.yaml` (`v3`) with Parts, Fragments, Services, Triggers, Jobs, Maintenance Windows, and `hiyelx deploy` provisioning plans.
- **6-Stage Hybrid Motion Pipeline (`hiyelx.motion`):** `FrameTree`, `WorldState`, `HIYELXSolver`, `BiRRT-Connect`, `CHOMP`, 50 Hz `TOPP-RA`, SHA-256 `MotionPlanSnapshot`, `RuntimeMotionExecutor`, and 2D Hybrid A* `plan_on_map`.
- **External Driver SDK:** `hiyelx scaffold motor-driver`, `ModelRegistry`, software compliance harness, and DYNAMIXEL XL430-W250-T reference driver.
- **HIYELX Studio:** Unified `Workspace → Location (Team) → Machine` hierarchy, 3-mode `Configure` (`Connection · Builder · Code`), Working Environment, CAD WebGL2 3D Stage, and loopback SSE Monitor/Diagnostics/Replay.
