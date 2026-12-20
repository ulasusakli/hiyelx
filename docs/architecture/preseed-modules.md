# HIYELX Module Architecture & Technical Catalog (`v1.4.0`)

**Core Thesis:** *Change the hardware, not the application.*

HIYELX is engineered as a **strictly bounded, local-first 9-module robotics stack**. Each module owns an explicit contract, zero third-party SDK types leak above the Hardware Abstraction Layer (HAL), and every machine operates 100% offline without requiring a cloud service or external control plane.

---

## 1. Module Topology & Dependency Direction

```mermaid
flowchart TB
    subgraph Surfaces["Developer & Operator Clients"]
        M7["Module 7 · HiyelxProgram & Machine Python SDK\nVS Code · Cursor · Terminal"]
        M9["Module 9 · HIYELX Studio Workbench\nConfigure · Connect · Operate · Observe"]
    end

    Host["Loopback StudioHost & LiveMachineControlStore\n127.0.0.1 · 256-Bit Capability Token · SSE · Typed RPC"]

    subgraph Core["HIYELX Core Stack (src/hiyelx/)"]
        M3["Module 3 · Config (v2/v3) & Frame System\nrobot.yaml · hiyelx.yaml · FrameTree"]
        M4["Module 4 · RobotDesign Registry & Calibration\ndesign.yaml · LibraryProvider · bind_to"]
        M5["Module 5 · Kinematics & 6-Stage Motion\nHIYELXSolver · MultiLimb · BiRRT · CHOMP · TOPP-RA"]
        M8["Module 8 · Embodied-AI Safety & Spatial Planning\nPolicyShield · LeRobot v2.1 · HIYELX Praxis"]
        M1["Module 1 · Runtime & Safety Kernel\nRuntimeManager · Kahn DAG · safe_stop() · history.sqlite3"]
    end

    subgraph HAL["Hardware & Physics Abstraction Layer (HAL)"]
        M6["Module 6 · Dual Simulation & CI\nHIYELX Pulse (50 Hz) · HIYELX Forge (500 Hz MuJoCo)"]
        M2["Module 2 · HAL Contracts, Drivers & Driver SDK\nsim.* · DYNAMIXEL XL430 · External Drivers · gRPC"]
    end

    M7 <-->|"Direct YAML or 127.0.0.1"| Host
    M9 <-->|"127.0.0.1 Loopback"| Host
    M7 --> M1
    M7 --> M5
    Host --> Core
    M3 --> M1
    M4 --> M1
    M4 --> M5
    M5 --> M1
    M8 --> M1
    M8 --> M6
    M1 --> M6
    M1 --> M2
```

---

## 2. Module Maturity & Ownership Matrix

| # | Module | Repository Ownership | Primary Public Entrypoints | Shipped (`v1.4.0`) | Upcoming (`v1.5` / `v2.0`) |
|---|---|---|---|---|---|
| **1** | **Runtime & Safety Kernel** | `src/hiyelx/runtime/`, `resources/`, `rpc/` | `RuntimeManager`, `safe_stop()`, `history.sqlite3`, `hiyelx runtime` | **Shipped** | Linux edge `systemd` supervision & HIL fault soak (`v1.5`) |
| **2** | **HAL, Drivers & Driver SDK** | `src/hiyelx/core/`, `components/`, `presets/sim/`, `drivers/`, `sdk/` | `Motor`, `CalibratedMotor`, `sim.arm`/`servo`/`bldc`/`gripper`, `XL430Motor` (`hiyelx[dynamixel]`), `hiyelx scaffold` | **Shipped (SW + Fake Transport)** | Energized bench validation (`XL430`, `STS3215`, `CAN`) + USB Camera/Serial IMU HAL (`v1.5`) |
| **3** | **Config (`v2`/`v3`) & Frame System** | `src/hiyelx/config/`, `motion/frames.py`, `packages/config-engine` | `load_robot_config`, `ComponentFrame`, `FrameTree`, `hiyelx validate-config` | **Shipped** | Atomic SSH edge config promotion & rollback (`v1.5`) |
| **4** | **`RobotDesign` Registry & Binding** | `src/hiyelx/design/`, `library/` | `RobotDesign`, `LibraryProvider`, `RuntimeBindingTable`, `hiyelx design`, 5 `@hiyelx` platforms | **Shipped** | Bench calibration profiles & HIL residual checks (`v1.5`) |
| **5** | **Kinematics & Frame-Aware Motion** | `src/hiyelx/kinematics/`, `motion/`, `packages/kinematics-engine` | `HIYELXSolver`, `MultiLimbKinematics`, `HiyelxMotionService`, `MotionPlanSnapshot`, `routes/*.yaml` | **Shipped** | Forge grasp-slip & multi-machine cell sync (`v1.5`) |
| **6** | **Dual Simulation (`Pulse` & `Forge`) & CI** | `src/hiyelx/simulation/` | `HIYELX Pulse` (50 Hz), `HIYELX Forge` (500 Hz MuJoCo), `hiyelx verify` | **Shipped** | Multi-machine workcell stage & HIL Real-to-Sim RMSE report (`v1.5`) |
| **7** | **Python SDK & Loopback Bridge** | `src/hiyelx/program.py`, `client.py`, `connect_kit.py`, `studio/machine_bridge.py` | `HiyelxProgram`, `RobotCell`, `Machine.connect(...)` (`Arm`, `Gripper`, `Motion`, `Camera`, `Imu`, `Base`, `World`, `Poses`) | **Shipped** | Physical hardware bench examples (`v1.5`) |
| **8** | **Embodied-AI (`PolicyShield` & `Praxis`)** | `src/hiyelx/policy/`, `packages/kinematics-engine/src/cortex.ts`, `PraxisPlannerPanel.tsx` | `PolicyShield`, `MultiLimbPolicyShield`, `PolicyRunner`, `LeRobotDatasetRecorder`, `HIYELX Praxis (SI)` | **Shipped** | Bench hardware episode collection (`v1.5`) → `.onnx` runtime (`v2.0`) |
| **9** | **HIYELX Studio Workbench** | `src/hiyelx/studio/`, `studio-app/` | `hiyelx studio --web`, `Configure · Connect · Operate · Observe` | **Shipped** | Multi-machine workspace simulation view & edge deploy wizard (`v1.5`) |

---

## 3. Module Specifications

### Module 1 · Runtime & Safety Kernel
- **Paths:** `src/hiyelx/runtime/`, `src/hiyelx/resources/`, `src/hiyelx/rpc/`, `proto/hiyelx/v1/`
- **Responsibilities:**
  - Deterministic resource lifecycle (`CREATED → STARTING → RUNNING → STOPPING → STOPPED / FAILED`) with zero implicit I/O at object construction.
  - Topological Kahn DAG startup across `depends_on` edges, automatic rollback if any resource fails during startup, and reverse-topological shutdown.
  - **Operation Deadlines & Reverse-DAG `safe_stop()`:** Enforces per-operation execution budgets and halts actuators in reverse dependency order on timeout, fault injection, or tracking/torque breach.
  - **Local Session Control & Audit History:** Private current-user-only (`0700`) Unix-domain control socket, versioned loopback gRPC service (`motor.proto`), and offline SQLite WAL persistence (`history.sqlite3`) for deterministic incident replay.

### Module 2 · Hardware Abstraction Layer (HAL), Drivers & External Driver SDK
- **Paths:** `src/hiyelx/core/`, `src/hiyelx/components/`, `src/hiyelx/presets/sim/`, `src/hiyelx/drivers/dynamixel/`, `src/hiyelx/models/`, `src/hiyelx/sdk/`
- **Responsibilities:**
  - Strict capability-typed HAL interfaces (`Motor`, `CalibratedMotor`, capability descriptors, standard SI units: `rad`, `rad/s`, `N·m`, `m`).
  - **10 Verified Composable `@hiyelx` Resources:**
    - *Actuators:* `sim.arm` (composable 6-DOF / 5-DOF articulated arm), `sim.servo` (closed-loop joint actuator), `sim.bldc` (continuous wheel/conveyor drive), `sim.gripper` (parallel-jaw end-effector with `grab_delay_ms`), `motor.dynamixel.xl430` / `motor.dynamixel.xl430_w250_t` (ROBOTIS Protocol 2.0 TTL reference driver).
    - *Sensors & Mocks:* `sim.imu` (6-axis MEMS), `sim.range_sensor` (ToF / 2D LiDAR), `sim.encoder` (quadrature wheel encoder), `mock.camera`, `mock.motor`.
  - **External Driver SDK:** `ModelRegistry`, `register_motor_driver`, software-only compliance test harness, and `hiyelx scaffold motor-driver` so third-party hardware drivers ship as standalone packages without modifying HIYELX core.

### Module 3 · Declarative Configuration (`v2` / `v3`) & Right-Handed Frame System
- **Paths:** `src/hiyelx/config/v2/`, `src/hiyelx/config/v3/`, `src/hiyelx/motion/frames.py`, `studio-app/packages/config-engine/`
- **Responsibilities:**
  - Fail-closed Pydantic v2 (`extra="forbid"`) and TypeScript Zod schemas for single-machine `robot.yaml` (`schema_version: "2"`) and multi-part `hiyelx.yaml` (`schema_version: "3"`: Main/Sub/Remote Parts, Fragments, Services, Triggers, Jobs, Maintenance Windows).
  - **Component Frame System ([`ADR 0008`](../decisions/0008-frame-system-and-composable-resources.md)):**
    - Right-handed spatial hierarchy rooted at `world`.
    - Each component optionally declares `frame.parent` (`"world"` or another component ID such as `"arm-1"`), `translation` in millimeters (`{x, y, z}`), orientation via Rodrigues orientation-vector degrees (`ov_degrees: {x, y, z, th}`), and collision `geometry` (`box`, `sphere`, `capsule`).
    - Cycle-checked in both Python (`FrameTree.from_robot_config`) and TypeScript (`buildWorldFrameTree`), guaranteeing identical spatial transforms across the 3D Scene, IK solver, collision planner, and MuJoCo compiler.

### Module 4 · Single-Source `RobotDesign` Registry, Hardware Binding & Reference Fleet
- **Paths:** `src/hiyelx/design/`, `src/hiyelx/library/`, `src/hiyelx/runtime/binding.py`, `studio-app/packages/workspace-engine/src/catalog.ts`
- **Responsibilities:**
  - Separates immutable robot geometry (`design.yaml` + branching `urdf_tree` + typed `mounts` + STL/GLB `assets`) from machine-local hardware bindings (`bind_to`) and joint calibration (`q_hw = direction * q_logical + zero_offset_rad + trim_rad`).
  - **Scoped 3-Tier Package Registry (`hiyelx design init-so101|import|check|list|publish|bind`):**
    - `community/<publisher>/<id>@<version>` (HIYELX publishes officially as `@hiyelx · Verified`)
    - `workspace/<workspace_id>/<id>@<version>` (strict per-workspace isolation + `forked_from` provenance)
    - `local/<id>@<version>` (device-local drafts & 1-click `.urdf` / `.zip` CAD imports)
  - **5 Curated `@hiyelx Verified` Platforms:**
    1. **`HIYELX Discobolus A6`** (`community/hiyelx/discobolus-a6@1.0.0`) — 6-DOF spherical-wrist industrial collaborative arm (`780 mm` reach).
    2. **`HIYELX Kouros S5`** (`community/hiyelx/kouros-s5@1.0.0`) — Compact 5-DOF desktop manipulator + parallel jaw (`460 mm` reach).
    3. **`HIYELX Laocoon B8`** (`community/hiyelx/laocoon-b8@1.0.0`) — Dual-arm `2×4-DOF` bimanual tabletop manipulation platform with cross-limb self-collision protection.
    4. **`HIYELX Lagari R2`** (`community/hiyelx/lagari-r2@1.0.0`) — Differential-drive autonomous mobile rover (BLDC traction, encoders, LiDAR, IMU, front camera).
    5. **`HIYELX Hera M6`** (`community/hiyelx/hera-m6@1.0.0`) — Mobile manipulator combining a differential-drive AMR base with a deck-mounted 6-DOF arm.

### Module 5 · Kinematics & Frame-Aware 6-Stage Motion Engine
- **Paths:** `src/hiyelx/kinematics/`, `src/hiyelx/motion/`, `studio-app/packages/kinematics-engine/`
- **Responsibilities:**
  - **`HIYELXSolver` & `MultiLimbKinematics`:** Multi-seed 6-DOF SE(3) damped-least-squares IK/FK, manipulability and condition-number diagnostics, branching kinematic groups (`left_arm` / `right_arm`), and narrow-phase capsule/OBB cross-branch self-collision clearance.
  - **Frame-Aware 6-Stage `HiyelxMotionService`:**
    1. `FrameTree` & `WorldState` (resolves kinematic chains up to any controllable `target_frame` such as `"gripper-1"` or `"tool0"`, merging workcell obstacles, static `frame.geometry` volumes, and attached child geometries without double-offsetting).
    2. Constrained SE(3) IK for the active `target_frame`.
    3. Seeded `BiRRT-Connect` configuration-space search.
    4. Continuous-edge shortcutting and `CHOMP` trajectory smoothing.
    5. Two-pass 50 Hz (`dt = 0.02 s`) `TOPP-RA` time parameterization & smooth real-time streaming.
    6. SHA-256 signed `MotionPlanSnapshot` & portable `routes/*.yaml` bundles gated for `RuntimeMotionExecutor`.
  - **2D Mobile Navigation:** `plan_on_map` backed by 2D Hybrid A* for differential-drive platforms (`Lagari R2`, `Hera M6`).

### Module 6 · Dual Simulation Engines (`HIYELX Pulse` & `HIYELX Forge`) & Robotics CI
- **Paths:** `src/hiyelx/simulation/`, `src/hiyelx/simulation/forge/`
- **Responsibilities:**
  - **`HIYELX Pulse` (`physics_engine: kinematic`):** Built-in, zero-dependency 50 Hz deterministic kinematic twin for instant configuration, frame verification, and trajectory preview.
  - **`HIYELX Forge` (`physics_engine: mujoco`, optional `hiyelx[mujoco]`):** Authoritative 500 Hz rigid-body contact physics behind HAL. Compiles branching `RobotDesign` packages (including STL meshes), composable `sim.arm` + `sim.gripper` chains (honoring exact `frame.translation` and `ov_degrees`), static `frame.geometry` obstacles, and moving conveyors into MJCF; executes Computed Torque, PID + Gravity Compensation, and Compliant Impedance control laws with frictional grasping and 6-axis Wrist F/T telemetry.
  - **Headless Robotics CI (`hiyelx verify`) & Real-to-Sim:** Multi-seed Domain Randomization (`mass`, `friction`, `damping`, pose jitter, sensor noise) gating signed trajectories in CI and reproducing recorded `history.sqlite3` faults inside Forge (`Observe → Replay`).

### Module 7 · Python SDK (`HiyelxProgram` & `hiyelx.Machine`) & Live 3D Loopback Bridge
- **Paths:** `src/hiyelx/program.py`, `src/hiyelx/client.py`, `src/hiyelx/connect_kit.py`, `src/hiyelx/studio/machine_bridge.py`, `src/hiyelx/__init__.py`
- **Responsibilities:**
  - **HIYELX Python Coding Standard (`HiyelxProgram` & `RobotCell`):** Declarative `Pose3D` / `Pose2D` / `JointPose` / `Workpiece` primitives, smooth industrial `MotionSpeed` profiles, automatic `safe_stop()` teardown, and standardized CLI flags (`--speed`, `--config`, `--fast`, `--key`). Full guide: [`../development/coding-standard.md`](../development/coding-standard.md).
  - **Dual-Target Execution Parity (`from hiyelx import Machine`):**
    - *Offline / Direct:* `await Machine.connect("robot.yaml")` boots an in-process `RuntimeManager` + frame-aware solver.
    - *Live Studio Loopback:* `await Machine.connect("http://127.0.0.1:<port>", api_key_file="api-key.json")` authenticates via `X-HIYELX-Studio-Capability` against `LiveMachineControlStore`, driving Studio's 60 FPS 3D Operate stage live without echo loops.
  - **Typed Handles:** `arm(...)`, `gripper(...)`, `motion`, `camera(...)`, `imu(...)`, `base(...)`, `world`, `poses`, `safe_stop()`, plus `hiyelx connect init|check`.

### Module 8 · Embodied-AI Safety & Spatial Planning (`PolicyShield`, LeRobot `v2.1` & `HIYELX Praxis`)
- **Paths:** `src/hiyelx/policy/`, `studio-app/packages/kinematics-engine/src/cortex.ts`, `studio-app/features/kinematics/PraxisPlannerPanel.tsx`
- **Responsibilities:**
  - **Fail-Closed `PolicyShield` & `MultiLimbPolicyShield`:** Deterministic safety gate sitting between any external `PolicyProtocol` (VLA, Diffusion, ACT) and simulated or physical actuators. Enforces joint limits, velocity/acceleration bounds, 3D obstacle and cross-arm self-collision clearance, floor bounds, Jacobian singularity thresholds, torque caps, and `NaN`/`Inf` rejection (`allow` / `clipped` / immediate `safe_stop()`).
  - **Zero-Dependency LeRobot `v2.1` Pipeline:** `LeRobotDatasetRecorder`, `export_synthetic_bundle_to_lerobot`, and `hiyelx dataset validate` producing standards-compliant `meta/info.json`, `tasks.jsonl`, `episodes.jsonl`, `stats.json`, and episode chunks (`.jsonl` + optional `.parquet`).
  - **`HIYELX Praxis (SI)` Spatial Planner:** Deterministic spatial motion-to-Python planner translating manipulation instructions against live workcell objects and named place zones into collision-checked waypoint sequences and runnable `HiyelxProgram` Python code.

### Module 9 · HIYELX Studio Workbench (`StudioHost` + `studio-app/`)
- **Paths:** `src/hiyelx/studio/` (including embedded diagnostic fallback shell under `src/hiyelx/studio/assets/`), `studio-app/packages/` (11 shared engines), `studio-app/features/` (15 feature modules), `studio-app/apps/desktop/`
- **Responsibilities:**
  - Single TypeScript/React codebase building both offline Local Mode (`127.0.0.1` via `hiyelx studio --web`) and Cloud Console Mode (`pnpm --dir studio-app build:cloud`).
  - Structured around `Workspace → Location (Team) → Machine` and the 4-section workflow:
    1. **Configure (`Topology · Builder · Code`):** Local host topology, `@hiyelx` Registry & 1-click `.urdf`/`.zip` import, draggable `depends_on` DAG, Component Frame editor, `GuidedCalibrationWizard`, Working Environment, and declarative `robot.yaml` / `environment.yaml` with live URDF preview.
    2. **Connect:** 3-step IDE onboarding (`StudioHost` attach, `api-key.json` + `hiyelx connect init`, live `Ping` / quick test actions, and environment-calibrated starter `HiyelxProgram` templates).
    3. **Operate:** Full-bleed Light/Dark 60 FPS 3D stage with a 3-tab drawer (`Live · Control · Praxis`), structured **IDE Command Stream**, manual Cartesian/Joint jog with inline Saved Poses & Teach-to-Code, GPU trail, 50 Hz trajectory preview, `HIYELX Forge` physics & `PolicyShield` gate, and always-accessible `Safe Stop`.
    4. **Observe:** Live SSE telemetry (`Monitor`), persisted `history.sqlite3` runs (`Replay`), and fault diagnostics (`Diagnostics`).
