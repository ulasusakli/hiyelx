# HIYELX Engineering Project Plan (`v1.0` → `v2.0`)

**Active Baseline:** **`v1.4.0` Shipped** — `HiyelxProgram` Coding Standard, Expanded `Machine` SDK, Portable Routes, 5 Flagship Platforms (`Discobolus A6`, `Kouros S5`, `Laocoon B8`, `Lagari R2`, `Hera M6`) & Redesigned Studio (`Configure · Connect · Operate · Observe`)  
**Hardware Exit Milestone:** **`v1.5`** — Energized Bench Validation, Multi-Machine Workcell Sim & Linux Edge Deployment  
**Platform Milestone:** **`v2.0`** — Multi-Team Control Plane, ONNX Policy Runtime & Native Real-Time Bridge

---

## 1. Executive Charter

HIYELX is a **local-first, simulation-first Robotics Development Environment (RDE), deterministic HAL runtime, and Physical-AI safety stack** governed by one core principle:

> **Change the hardware, not the application.**

As of **`v1.4.0`**, all nine core software subsystems ([`docs/architecture/preseed-modules.md`](architecture/preseed-modules.md)) are implemented and verified across **`1,023` Python tests** (`1` opt-in physical bench test skipped by default), **`128` Studio tests (`25` suites)**, `0` Ruff / Pyright / TypeScript diagnostics, isolated non-editable wheel verification (`scripts/verify_clean_install.py`), and both local (`127.0.0.1`) and cloud Studio production builds.

---

## 2. Verified Subsystem Inventory (`v1.4.0`)

| Subsystem | Verified Capabilities | Status |
|---|---|---|
| **Runtime & Safety Kernel** | Explicit resource lifecycle, Kahn DAG startup/rollback/reverse shutdown, loopback gRPC (`proto/hiyelx/v1`), operation deadlines, reverse-DAG `safe_stop()`, private `0700` Unix control socket, SQLite WAL `history.sqlite3` | **Shipped (`v1.4.0`)** |
| **HAL, Drivers & Driver SDK** | Vendor-neutral `Motor` & `CalibratedMotor` (`< 1e-4 rad` 3-way parity), 10 composable `@hiyelx` resources (`sim.arm`, `sim.servo`, `sim.bldc`, `sim.gripper`, optional `motor.dynamixel.xl430` via `hiyelx[dynamixel]`, `sim.imu`, `sim.range_sensor`, `sim.encoder`, mocks), `hiyelx scaffold motor-driver` & compliance harness | **Shipped (`v1.4.0`)** |
| **Config (`v2`/`v3`) & Frame System** | Strict Pydantic v2 `robot.yaml` (`v2`) & Multi-Part `hiyelx.yaml` (`v3`), right-handed **Component Frame System** (`world → parent → child`, `mm` translation, Rodrigues `ov_degrees`, `box`/`sphere`/`capsule` collision `geometry`), cycle-checked `FrameTree` (`ADR 0008`) | **Shipped (`v1.4.0`)** |
| **`RobotDesign` Registry & Fleet** | `design.yaml` + branching `urdf_tree` + typed `mounts` + STL/GLB assets, `hiyelx design init-so101\|import\|check\|list\|publish\|bind` CLI, 1-click `.urdf`/`.zip` import, scoped `LibraryProvider` (`community / workspace / local`), **5 `@hiyelx Verified` platforms** (`Discobolus A6`, `Kouros S5`, `Laocoon B8`, `Lagari R2`, `Hera M6`) | **Shipped (`v1.4.0`)** |
| **Kinematics & Frame-Aware Motion** | `HIYELXSolver`, `MultiLimbKinematics` (bimanual groups + cross-arm self-collision), frame-aware `HiyelxMotionService` (`target_frame`, static & attached `frame.geometry` collision merging, `BiRRT-Connect`, `CHOMP`, 50 Hz `TOPP-RA`, 50 Hz live streaming, portable `routes/*.yaml`, SHA-256 `MotionPlanSnapshot`, 2D Hybrid A*) | **Shipped (`v1.4.0`)** |
| **Dual Physics (`Pulse` & `Forge`) & CI** | Built-in 50 Hz **`HIYELX Pulse`** + optional 500 Hz **`HIYELX Forge`** (`hiyelx[mujoco]`: branching URDF/STL + composable `sim.arm`/`sim.gripper` + `frame.geometry` + conveyor MJCF compiler, Computed Torque/PID/Impedance, Wrist F/T, compliant grasp), `hiyelx verify` DR CI, Real-to-Sim | **Shipped (`v1.4.0`)** |
| **Python SDK (`HiyelxProgram` & `Machine`)** | Declarative `HiyelxProgram` / `RobotCell` coding standard + async `from hiyelx import Machine` (`Arm`, `Gripper`, `Motion`, `Camera`, `Imu`, `Base`, `World`, `Poses`) + `hiyelx connect init\|check` running identically against offline `robot.yaml` / `hiyelx.yaml` or live `127.0.0.1` `StudioHost` | **Shipped (`v1.4.0`)** |
| **Embodied-AI (`PolicyShield` & `Praxis`)** | Fail-closed `PolicyShield` & `MultiLimbPolicyShield`, 50 Hz `PolicyRunner`, zero-dependency **LeRobot `v2.1`** recorder/validator (`hiyelx dataset validate`), and **`HIYELX Praxis (SI)`** spatial motion-to-Python planner | **Shipped (`v1.4.0`)** |
| **HIYELX Studio Workbench** | `Workspace → Location (Team) → Machine` console, 4-section workflow (**`Configure · Connect · Operate · Observe`**), 60 FPS Light/Dark 3D Operate stage, `Live · Control · Praxis` drawer, two-way Saved Poses, IDE Command Stream, SSE Monitor/Diagnostics/Replay | **Shipped (`v1.4.0`)** |

---

## 3. Work Breakdown Structure (WBS)

### Phase 1 — `v1.0.0` & `v1.1.0` Core RDE and `RobotDesign` Foundation (**Completed**)
- **`v1.0.0` (Tagged):** Local-first Runtime, 6-Stage Motion Studio, 500 Hz `HIYELX Forge`, `hiyelx verify` Domain Randomization CI, Real-to-Sim fault reproduction, `PolicyShield`, and LeRobot `v2.1` dataset tooling.
- **`v1.1.0` (Shipped):** Canonical `RobotDesign` packages (`design.yaml` + branching URDF + STL/GLB meshes), scoped `LibraryProvider` (`community / workspace / local`), and machine-local `bind_to` / `calibration` schemas.

---

### Phase 2 — `v1.2.0` → `v1.4.0` Frames, Expanded SDK, Portable Routes & Studio Redesign (**Completed**)

| Track | Deliverable | Status | Verified Outcome |
|---|---|---|---|
| **2.1** | **3-Way Calibrated Runtime & `bind_to` Dispatch** | **Done** | `CalibratedMotor` and `RuntimeBindingTable` enforce `< 1e-4 rad` logical/hardware parity across `RuntimeManager`, `HIYELX Pulse`, and `HIYELX Forge`. |
| **2.2** | **Branching Multi-Limb Kinematics & Self-Collision** | **Done** | `MultiLimbKinematics`, narrow-phase cross-arm capsule/OBB self-collision, synchronized `plan_multi_group_move`, `MultiLimbPolicyShield`, and Studio bimanual arm selector. |
| **2.3** | **1-Click CAD Import & Guided Calibration Wizard** | **Done** | `.urdf` / `.zip` bundle importer (`import_bundle` RPC + browser fallback) and 3-step `GuidedCalibrationWizard` writing exclusively to machine-local `robot.yaml`. |
| **2.4** | **Composable Resources, Frame Tree & 5 Flagship Platforms** | **Done** | Right-handed `ComponentFrame` (`world → parent → child`, `mm`, `ov_degrees`, `geometry`), composable `sim.arm` & `sim.gripper`, 5 `@hiyelx Verified` platforms (`Discobolus A6`, `Kouros S5`, `Laocoon B8`, `Lagari R2`, `Hera M6`), and blank-machine integrity (`ADR 0007`, `ADR 0008`). |
| **2.5** | **`HiyelxProgram`, Expanded `Machine` SDK & Portable Routes** | **Done** | `HiyelxProgram` / `RobotCell` coding standard, `CameraClient` / `ImuClient` / `BaseClient` / `WorldClient` / `PosesClient`, 50 Hz collision-free motion streaming, `routes/*.yaml`, and `hiyelx connect init\|check`. |
| **2.6** | **Redesigned Studio Workbench (`Operate` & `Praxis`) & Packaging Hygiene** | **Done** | 4-section `Configure · Connect · Operate · Observe` UX, 60 FPS 3D stage, `HIYELX Praxis (SI)` motion-to-Python planner, IDE Command Stream, optional `hiyelx[dynamixel]` extra, and unified `v1.4.0` packaging. |

---

### Phase 3 — `v1.5` Physical Hardware Validation, Workcell Sim & Linux Edge Deployment (**Pre-Seed Exit Gate**)

| Track | Deliverable | Status | Target Exit Criteria |
|---|---|---|---|
| **3.1** | **Energized Physical Bench Validation** | **Planned** | Explicit opt-in (`pytest -m hardware`) bench validation across DYNAMIXEL XL430-W250-T, Feetech STS3215 (`Kouros S5` bench arm), and CAN/BLDC drive hardware executing an unchanged `HiyelxProgram` / `hiyelx.Machine` application (`examples/sim_to_real/`). |
| **3.2** | **Physical Camera & IMU HAL Drivers** | **Planned** | Vendor-neutral `Camera` and `IMU` HAL contracts bound to component frames/mounts with optional V4L2/USB and Serial drivers, compliance tests, and synthetic `HIYELX Forge` parity. |
| **3.3** | **Multi-Machine Workspace Simulation Stage** | **Planned** | Compose 2+ workspace machines inside Studio (e.g., `Lagari R2` AMR + `Discobolus A6` manipulator) with Forge grasp-slip & conveyor sync telemetry. |
| **3.4** | **Production Linux Edge Deployment (`hiyelx deploy`)** | **In Progress (30%)** | Extend `deploy plan` / `provision-defaults` with SSH + `systemd` unit installation, `hiyelx hardware preflight` (udev permissions, bus scan, voltage bounds, calibration sanity), atomic promotion, and `safe_stop()` rollback on Raspberry Pi / Jetson / x86 IPC. |
| **3.5** | **HIL Real-to-Sim Fidelity Report** | **Planned** | Replay recorded physical `history.sqlite3` trajectories inside `HIYELX Forge` and emit structured tracking-RMSE, torque-residual, and braking-distance reports. |

---

### Phase 4 — `v2.0` Multi-Team Platform & Embodied-AI Runtime (**Seed Target**)

| Track | Deliverable | Status | Target Exit Criteria |
|---|---|---|---|
| **4.1** | **Local ONNX / TensorRT Policy Runtime (`hiyelx[onnx]`)** | **Foundation Ready (85%)** | Optional `OnnxPolicyAdapter` running local `.onnx` ACT / Diffusion / VLA policies at 50 Hz behind `PolicyShield`, bridging `HIYELX Praxis` task plans to learned low-level skills. |
| **4.2** | **Production Auth (`auth.hiyelx.com`) & Team RBAC** | **UI Scaffolded** | OIDC/PKCE (Google, Email, SSO), scoped machine/user API keys, and strict `Workspace → Location (Team) → Machine` RBAC isolation. |
| **4.3** | **Opt-In mTLS Fleet Relay & Canary Rollout** | **Planned** | Maintenance-Window gated v3 config & design rollouts with auto-rollback on `safe_stop()` and verified 24-hour network-cut offline continuity. |
| **4.4** | **Verified Community Registry (`hiyelx registry publish`)** | **Local Provider Ready** | Remote-synced registry for `@hiyelx` and community `RobotDesign` packages & HAL drivers with automated CI verification and signed provenance digests. |
| **4.5** | **Selective Rust / C++ Real-Time HAL Bridge** | **Planned** | Isolated native `500 Hz–1 kHz` EtherCAT / CANopen servo loop (`< 200 µs` p99 jitter on Linux `RT-PREEMPT`) behind HAL under the unchanged Python `hiyelx.Machine` API. |

---

## 4. Engineering Governance & Risk Register

| Risk | Mitigation & Enforcement |
|---|---|
| **Core Dependency Bloat** | Keep `dynamixel-sdk`, `mujoco`, `pybullet`, `pin`, `onnxruntime`, `pyarrow`, and vendor hardware SDKs strictly in optional extras; enforce via `scripts/verify_clean_install.py` in CI. |
| **Design vs. Machine Drift** | Never write machine-local `calibration`, `frame` placements, or serial port paths into shared `design.yaml`; enforce separation in `hiyelx.design.binding` and `@hiyelx/config-engine`. |
| **Cloud Lock-In Creep** | Enforce `ADR 0002` & `ADR 0004` — cloud relay and remote registry remain strictly opt-in outside `hiyelx.runtime`. |
| **Unverified Safety / Hardware Claims** | Gate physical tests behind explicit operator consent (`-m hardware`) and maintain clear non-certified safety disclosures in [`SECURITY.md`](../SECURITY.md) and [`PRESEED.md`](../PRESEED.md). |
