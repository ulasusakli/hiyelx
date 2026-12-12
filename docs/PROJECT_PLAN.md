# HIYELX Engineering Project Plan (`v1.0` → `v2.0`)

**Active Baseline:** **`v1.2.5` Shipped** — Composable Frame System, `hiyelx.Machine` Python SDK, Frame-Aware Motion/Forge, 5 `@hiyelx Verified` Platforms & Streamlined Studio Workbench  
**Next Software Milestone:** **`v1.3`** — Portable Motion Routes (`routes/*.yaml`), Multi-Machine Workcell Simulation & Sensor/Base SDK Clients  
**Hardware Exit Milestone:** **`v1.5`** — Energized Bench Validation & Linux Edge Deployment  
**Platform Milestone:** **`v2.0`** — Multi-Team Control Plane, ONNX Policy Runtime & Native Real-Time Bridge

---

## 1. Executive Charter

HIYELX is a **local-first, simulation-first Robotics Development Environment (RDE), deterministic HAL runtime, and Physical-AI safety stack** governed by one core principle:

> **Change the hardware, not the application.**

As of **`v1.2.5`**, all nine core software subsystems ([`docs/architecture/preseed-modules.md`](architecture/preseed-modules.md)) are implemented and verified across **`1,006` Python tests** (`1` opt-in physical bench test skipped by default), **`111` Studio tests (`23` suites)**, `0` Ruff / Pyright / TypeScript diagnostics, isolated non-editable wheel verification (`scripts/verify_clean_install.py`), and both local (`127.0.0.1`) and cloud Studio production builds.

---

## 2. Verified Subsystem Inventory (`v1.2.5`)

| Subsystem | Verified Capabilities | Status |
|---|---|---|
| **Runtime & Safety Kernel** | Explicit resource lifecycle, Kahn DAG startup/rollback/reverse shutdown, loopback gRPC (`proto/hiyelx/v1`), operation deadlines, reverse-DAG `safe_stop()`, private `0700` Unix control socket, SQLite WAL `history.sqlite3` | **Shipped (`v1.2.5`)** |
| **HAL, Drivers & Driver SDK** | Vendor-neutral `Motor` & `CalibratedMotor` (`< 1e-4 rad` 3-way parity), 10 composable `@hiyelx` resources (`sim.arm`, `sim.servo`, `sim.bldc`, `sim.gripper`, `motor.dynamixel.xl430`, `sim.imu`, `sim.range_sensor`, `sim.encoder`, mocks), `hiyelx scaffold motor-driver` & compliance harness | **Shipped (`v1.2.5`)** |
| **Config (`v2`/`v3`) & Frame System** | Strict Pydantic v2 `robot.yaml` (`v2`) & Multi-Part `hiyelx.yaml` (`v3`), right-handed **Component Frame System** (`world → parent → child`, `mm` translation, Rodrigues `ov_degrees`, `box`/`sphere`/`capsule` collision `geometry`), cycle-checked `FrameTree` (`ADR 0008`) | **Shipped (`v1.2.5`)** |
| **`RobotDesign` Registry & Fleet** | `design.yaml` + branching `urdf_tree` + typed `mounts` + STL/GLB assets, `hiyelx design init-so101\|import\|check\|list\|publish\|bind` CLI, 1-click `.urdf`/`.zip` import, scoped `LibraryProvider` (`community / workspace / local`), **5 `@hiyelx Verified` platforms** (`Discobolus A6`, `Kouros S5`, `Laocoon B8`, `Nike R2`, `Apollo G2`) | **Shipped (`v1.2.5`)** |
| **Kinematics & Frame-Aware Motion** | `HIYELXSolver`, `MultiLimbKinematics` (bimanual groups + cross-arm self-collision), frame-aware `HiyelxMotionService` (`target_frame="gripper-1"`, static & attached `frame.geometry` collision merging, `BiRRT-Connect`, `CHOMP`, 50 Hz `TOPP-RA`, SHA-256 `MotionPlanSnapshot`, 2D Hybrid A*) | **Shipped (`v1.2.5`)** |
| **Dual Physics (`Pulse` & `Forge`) & CI** | Built-in 50 Hz **`HIYELX Pulse`** + optional 500 Hz **`HIYELX Forge`** (`hiyelx[mujoco]`: branching URDF/STL + composable `sim.arm`/`sim.gripper` + `frame.geometry` + conveyor MJCF compiler, Computed Torque/PID/Impedance, Wrist F/T, compliant grasp), `hiyelx verify` DR CI, Real-to-Sim | **Shipped (`v1.2.5`)** |
| **`hiyelx.Machine` Python SDK** | Async `from hiyelx import Machine` (`ArmClient`, `GripperClient`, `MotionClient`) running identically against offline `robot.yaml` / `hiyelx.yaml` or live `127.0.0.1` `StudioHost` (`LiveMachineControlStore`, `/api/v1/machine/state` & `/command`) | **Shipped (`v1.2.5`)** |
| **Embodied-AI (`PolicyShield` & Cortex)** | Fail-closed `PolicyShield` & `MultiLimbPolicyShield`, 50 Hz `PolicyRunner`, zero-dependency **LeRobot `v2.1`** recorder/validator (`hiyelx dataset validate`), and **`HIYELX Cortex`** deterministic task planner | **Shipped (`v1.2.5`)** |
| **HIYELX Studio Workbench** | `Workspace → Location (Team) → Machine` console, 4-stage workflow (`Configure → Motion → Simulate → Observe & Connect`), 1-click `Python SDK` header jump, Form+JSON Frame editor, `WorldFrameTreeOverlay`, `GuidedCalibrationWizard`, SSE Monitor/Diagnostics/Replay | **Shipped (`v1.2.5`)** |

---

## 3. Work Breakdown Structure (WBS)

### Phase 1 — `v1.0.0` & `v1.1.0` Core RDE and `RobotDesign` Foundation (**Completed**)
- **`v1.0.0` (Tagged):** Local-first Runtime, 6-Stage Motion Studio, 500 Hz `HIYELX Forge`, `hiyelx verify` Domain Randomization CI, Real-to-Sim fault reproduction, `PolicyShield`, and LeRobot `v2.1` dataset tooling.
- **`v1.1.0` (Shipped):** Canonical `RobotDesign` packages (`design.yaml` + branching URDF + STL/GLB meshes), scoped `LibraryProvider` (`community / workspace / local`), and machine-local `bind_to` / `calibration` schemas.

---

### Phase 2 — `v1.2.0` → `v1.2.5` Calibrated Runtime, Frame System & `hiyelx.Machine` SDK (**Completed**)

| Track | Deliverable | Status | Verified Outcome |
|---|---|---|---|
| **2.1** | **3-Way Calibrated Runtime & `bind_to` Dispatch** | **Done** | `CalibratedMotor` and `RuntimeBindingTable` enforce `< 1e-4 rad` logical/hardware parity across `RuntimeManager`, `HIYELX Pulse`, and `HIYELX Forge`. |
| **2.2** | **Branching Multi-Limb Kinematics & Self-Collision** | **Done** | `MultiLimbKinematics`, narrow-phase cross-arm capsule/OBB self-collision, synchronized `plan_multi_group_move`, `MultiLimbPolicyShield`, and Studio bimanual arm selector. |
| **2.3** | **1-Click CAD Import & Guided Calibration Wizard** | **Done** | `.urdf` / `.zip` bundle importer (`import_bundle` RPC + browser fallback) and 3-step `GuidedCalibrationWizard` writing exclusively to machine-local `robot.yaml`. |
| **2.4** | **Composable Resources, Frame Tree & Reference Fleet** | **Done** | Right-handed `ComponentFrame` (`world → parent → child`, `mm`, `ov_degrees`, `geometry`), composable `sim.arm` & `sim.gripper`, 5 `@hiyelx Verified` Greek Sculpture platforms, `HIYELX Cortex`, and blank-machine integrity (`ADR 0007`, `ADR 0008`). |
| **2.5** | **`hiyelx.Machine` SDK, Frame-Aware Motion & Repo Hygiene** | **Done** | `from hiyelx import Machine` + live `127.0.0.1` Studio 3D bridge, target-frame IK/planning/MJCF (`frame="gripper-1"`), streamlined Studio UX, unified `v1.2.5` packaging (`src/hiyelx/studio/assets/`), and hardened GitHub CI. |

---

### Phase 2.5 — `v1.3` Workcell Portability & Expanded Machine SDK (**Next**)

| Track | Deliverable | Status | Target Exit Criteria |
|---|---|---|---|
| **2.6** | **Portable Signed Motion Routes (`routes/*.yaml`)** | **Planned** | Export, SHA-256 sign, and execute reusable `routes/*.yaml` packages across `hiyelx motion execute`, `machine.motion.run_route(...)`, and Studio, plus Forge grasp-slip & conveyor sync alerts. |
| **2.7** | **Multi-Machine Workspace Simulation Stage** | **Planned** | Compose 2+ workspace machines inside `Simulate` (e.g., `Nike R2` AMR + `Discobolus A6` manipulator) while keeping `Motion` strictly single-machine scoped. |
| **2.8** | **Expanded `hiyelx.Machine` Clients (`camera`, `imu`, `base`)** | **Planned** | Typed `CameraClient`, `ImuClient`, and differential-drive `BaseClient` (`Nike R2` / `Apollo G2`) with 1:1 offline and loopback Studio parity. |

---

### Phase 3 — `v1.5` Physical Hardware Validation & Linux Edge Deployment (**Pre-Seed Exit Gate**)

| Track | Deliverable | Status | Target Exit Criteria |
|---|---|---|---|
| **3.1** | **Energized Physical Bench Validation** | **Planned** | Explicit opt-in (`pytest -m hardware`) bench validation across DYNAMIXEL XL430-W250-T, Feetech STS3215 (`Kouros S5` bench arm), and CAN/BLDC drive hardware executing an unchanged `hiyelx.Machine` application (`examples/sim_to_real/`). |
| **3.2** | **Physical Camera & IMU HAL Drivers** | **Planned** | Vendor-neutral `Camera` and `IMU` HAL contracts bound to component frames/mounts with optional V4L2/USB and Serial drivers, compliance tests, and synthetic `HIYELX Forge` parity. |
| **3.3** | **Production Linux Edge Deployment (`hiyelx deploy`)** | **In Progress (30%)** | Extend `deploy plan` / `provision-defaults` with SSH + `systemd` unit installation, `hiyelx hardware preflight` (udev permissions, bus scan, voltage bounds, calibration sanity), atomic promotion, and `safe_stop()` rollback on Raspberry Pi / Jetson / x86 IPC. |
| **3.4** | **HIL Real-to-Sim Fidelity Report** | **Planned** | Replay recorded physical `history.sqlite3` trajectories inside `HIYELX Forge` and emit structured tracking-RMSE, torque-residual, and braking-distance reports. |

---

### Phase 4 — `v2.0` Multi-Team Platform & Embodied-AI Runtime (**Seed Target**)

| Track | Deliverable | Status | Target Exit Criteria |
|---|---|---|---|
| **4.1** | **Local ONNX / TensorRT Policy Runtime (`hiyelx[onnx]`)** | **Foundation Ready (85%)** | Optional `OnnxPolicyAdapter` running local `.onnx` ACT / Diffusion / VLA policies at 50 Hz behind `PolicyShield`, bridging `HIYELX Cortex` task plans to learned low-level skills. |
| **4.2** | **Production Auth (`auth.hiyelx.com`) & Team RBAC** | **UI Scaffolded** | OIDC/PKCE (Google, Email, SSO), scoped machine/user API keys, and strict `Workspace → Location (Team) → Machine` RBAC isolation. |
| **4.3** | **Opt-In mTLS Fleet Relay & Canary Rollout** | **Planned** | Maintenance-Window gated v3 config & design rollouts with auto-rollback on `safe_stop()` and verified 24-hour network-cut offline continuity. |
| **4.4** | **Verified Community Registry (`hiyelx registry publish`)** | **Local Provider Ready** | Remote-synced registry for `@hiyelx` and community `RobotDesign` packages & HAL drivers with automated CI verification and signed provenance digests. |
| **4.5** | **Selective Rust / C++ Real-Time HAL Bridge** | **Planned** | Isolated native `500 Hz–1 kHz` EtherCAT / CANopen servo loop (`< 200 µs` p99 jitter on Linux `RT-PREEMPT`) behind HAL under the unchanged Python `hiyelx.Machine` API. |

---

## 4. Engineering Governance & Risk Register

| Risk | Mitigation & Enforcement |
|---|---|
| **Core Dependency Bloat** | Keep `mujoco`, `pybullet`, `pin`, `onnxruntime`, `pyarrow`, and vendor hardware SDKs strictly in optional extras; enforce via `scripts/verify_clean_install.py` in CI. |
| **Design vs. Machine Drift** | Never write machine-local `calibration`, `frame` placements, or serial port paths into shared `design.yaml`; enforce separation in `hiyelx.design.binding` and `@hiyelx/config-engine`. |
| **Cloud Lock-In Creep** | Enforce `ADR 0002` & `ADR 0004` — cloud relay and remote registry remain strictly opt-in outside `hiyelx.runtime`. |
| **Unverified Safety / Hardware Claims** | Gate physical tests behind explicit operator consent (`-m hardware`) and maintain clear non-certified safety disclosures in [`SECURITY.md`](../SECURITY.md) and [`PRESEED.md`](../PRESEED.md). |
