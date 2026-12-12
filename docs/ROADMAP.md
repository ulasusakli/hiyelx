# HIYELX Engineering Roadmap (`v1.0` → `v2.0`)

**North Star:** *Change the hardware, not the application.*  
**Active Release:** **`v1.2.5`** (Composable Frame System, `hiyelx.Machine` Python SDK, Frame-Aware Motion/Forge & Pre-Seed Studio Workbench)  
**Pre-Seed Hardware Exit:** **`v1.5`** (Energized Bench Validation & Linux Edge Deployment)

```mermaid
flowchart LR
    V10["v1.0.0 · SHIPPED\nDeterministic Runtime\nHIYELX Forge (500 Hz)\n6-Stage Motion & CI\nPolicyShield + LeRobot v2.1"] --> V11["v1.1.0 · SHIPPED\nSingle-Source RobotDesign\nBranching Forge & STL/GLB\nScoped Design Registry"]
    V11 --> V125["v1.2.5 · CURRENT\n3-Way Calibrated Runtime\nFrame System (World->Arm->Gripper)\nhiyelx.Machine SDK & Live Bridge\n5 @hiyelx Platforms & Cortex"]
    V125 --> V13["v1.3 · NEXT\nPortable routes/*.yaml\nMulti-Machine Workcell Sim\nCamera / IMU / Base SDK"]
    V13 --> V15["v1.5 · HARDWARE GATE\nXL430 / STS3215 / CAN Bench\nUSB Camera & Serial IMU HAL\nhiyelx deploy SSH/systemd\nHIL Real-to-Sim Report"]
    V15 --> V20["v2.0 · PLATFORM TARGET\nONNX/TRT Policy Runtime\nAuth & Multi-Team RBAC\nOpt-In mTLS Fleet Relay\nRegistry & Rust/C++ RT"]
```

---

## 1. Milestone Matrix

| Milestone | Status | Core Deliverables | Exit Verification |
|---|---|---|---|
| **`v1.0.0` — Local-First RDE Foundation** | **Shipped (Tagged)** | Deterministic `RuntimeManager` (Kahn DAG, loopback gRPC, ordered `safe_stop()`, `history.sqlite3`), Config v2/v3, External Driver SDK, 6-stage `HiyelxMotionService`, **`HIYELX Forge`** 500 Hz MuJoCo behind HAL, `hiyelx verify` Domain Randomization CI, Real-to-Sim replay, **`PolicyShield` + LeRobot `v2.1`**. | Tagged `v1.0.0` on `main`; Ubuntu & macOS CI green; isolated wheel verified. |
| **`v1.1.0` — Single-Source `RobotDesign` & Registry** | **Shipped** | Canonical `design.yaml` + branching `urdf_tree` + typed `mounts` + STL/GLB assets, `hiyelx design init-so101\|import\|check\|list\|publish\|bind` CLI, branching Forge MJCF compiler, Three.js mesh loader, scoped `LibraryProvider` (`community / workspace / local`), `bind_to` & `calibration` schema. | `982` Python + `80` Studio tests passing; clean wheel & Studio builds verified. |
| **`v1.2.5` — Composable Frames, `hiyelx.Machine` SDK & Studio Polish** | **Shipped (Current)** | Runtime `CalibratedMotor` (`< 1e-4 rad` 3-way parity across Runtime, Pulse, and Forge), `MultiLimbKinematics` & cross-arm self-collision, 1-click `.urdf`/`.zip` import & `GuidedCalibrationWizard`, right-handed **Component Frame System** (`world → parent → child`, `mm` + `ov_degrees` + `frame.geometry`), **`from hiyelx import Machine`** SDK + live `127.0.0.1` 3D Scene bridge, frame-aware IK/Motion/Forge MJCF, **5 `@hiyelx Verified` platforms** (`Discobolus A6`, `Kouros S5`, `Laocoon B8`, `Nike R2`, `Apollo G2`), **`HIYELX Cortex`** task planner, and streamlined 4-stage Studio UX. | **`1,006` Python + `111` Studio tests (`23` suites)** passing, `0` Ruff/Pyright/TS errors, clean wheel (`hiyelx-1.2.5`) & local/cloud Studio bundles green. |
| **`v1.3` — Workcell Portability & Expanded Machine SDK** | **Next** | SHA-256 signed portable motion route packages (`routes/*.yaml` + `hiyelx motion execute` / `machine.motion.run_route(...)`), multi-machine workspace simulation orchestration in `Simulate` (while `Motion` remains strictly single-machine), Forge grasp-slip & conveyor sync telemetry, and typed `machine.camera(...)` / `machine.imu(...)` / `machine.base(...)` clients. | Multi-machine cell executes coordinated signed routes offline and via `hiyelx.Machine` with deterministic Forge telemetry. |
| **`v1.5` — Physical Hardware Validation & Linux Edge Deploy** | **Planned (Hardware Gate)** | Opt-in energized bench validation (`pytest -m hardware`: DYNAMIXEL XL430-W250-T, Feetech STS3215 / `Kouros S5`, CAN/BLDC rover drive), reference V4L2/USB Camera & Serial IMU HAL drivers bound to Frame/Mount ports, production SSH + `systemd` `hiyelx deploy` & `hiyelx hardware preflight` on Linux edge hosts (Raspberry Pi / Jetson / x86 IPC), and HIL Real-to-Sim tracking RMSE reports. | Unchanged `from hiyelx import Machine` script executes across `Pulse`, `Forge`, and energized bench hardware with recorded bench evidence and verified SSH rollback. |
| **`v2.0` — Multi-Team Platform & Embodied-AI Runtime** | **Target** | Optional `OnnxPolicyAdapter` (`hiyelx[onnx]`) executing local `.onnx` ACT/Diffusion/VLA policies at 50 Hz behind `PolicyShield`, production `auth.hiyelx.com` (OIDC/PKCE + Location/Team RBAC), opt-in mTLS Fleet Relay & Maintenance-Window Canary Rollout, remote Verified Community Registry (`hiyelx registry publish`), and selective Rust/C++ real-time HAL bridge (`500 Hz–1 kHz`). | 24-hour network-cut offline continuity + `.onnx` policy `PolicyShield` fault-injection audit + multi-team RBAC & canary rollback. |

---

## 2. Phase Breakdown

### Shipped Software Baseline (`v1.0.0` → `v1.2.5`)
- **Calibrated Multi-Limb Execution:** Machine-local calibration (`q_hw = direction * q_logical + zero_offset_rad + trim_rad`) and `bind_to` joint/mount validation run identically across `RuntimeManager`, `HIYELX Pulse`, and `HIYELX Forge` alongside branching `MultiLimbKinematics` and cross-limb self-collision checking.
- **Composable Spatial Frames & Blank-Machine Integrity:** Every component participates in a right-handed `world → parent → child` frame tree (`mm` translation, Rodrigues `ov_degrees`, and `box`/`sphere`/`capsule` collision volumes). Unconfigured blank machines never fabricate phantom fallback robots.
- **`hiyelx.Machine` SDK & Frame-Aware Planning:** Engineers drive machines from standard Python environments (`VS Code`, `Cursor`, `terminal`) over either direct `robot.yaml` / `hiyelx.yaml` configs or live `127.0.0.1` Studio loopback, commanding target frames such as `gripper-1` directly in 3D space.

### Upcoming Software Polish (`v1.3`)
- **Portable Motion Routes:** Package, sign, and replay reusable `routes/*.yaml` trajectories across CLI, Python SDK, and Studio.
- **Workspace Multi-Machine Simulation:** Coordinate multiple workspace machines (such as `Nike R2` AMR delivering payloads to `Discobolus A6`) inside `Simulate` while preserving single-machine isolation in `Motion`.
- **Sensor & Mobile Base SDK Handles:** Extend `hiyelx.Machine` with `CameraClient`, `ImuClient`, and differential-drive `BaseClient` APIs.

### Physical Hardware & Edge Deployment Gate (`v1.5`)
- **Energized Bench Proof:** Validate sim-to-real parity across at least two distinct physical actuator buses (TTL smart servos and CAN/BLDC drives) using identical application scripts.
- **Camera & IMU HAL Adapters:** Ship optional USB/V4L2 Camera and Serial IMU drivers with software compliance suites and synthetic `HIYELX Forge` parity.
- **Linux Edge Rollout & HIL Diagnostics:** Automate SSH/`systemd` deployment, bus/voltage preflight checks, atomic rollback on `safe_stop()`, and `history.sqlite3` → `HIYELX Forge` tracking-error reports.

### Multi-Team & Embodied-AI Platform (`v2.0`)
- **Local ONNX / TensorRT Policy Inference:** Close the `Forge → LeRobot v2.1 → Train → PolicyShield → Hardware` loop with optional `hiyelx[onnx]` adapters.
- **Opt-In Cloud Fleet & Verified Registry:** Add OIDC/PKCE team RBAC, mTLS fleet relay with guaranteed offline continuity, remote community package verification, and isolated native real-time servo bridges.

---

For module-by-module architecture contracts see [`docs/architecture/preseed-modules.md`](architecture/preseed-modules.md), and for detailed delivery tracking see [`docs/PROJECT_PLAN.md`](PROJECT_PLAN.md).
