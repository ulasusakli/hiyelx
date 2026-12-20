# HIYELX Engineering Roadmap (`v1.0` → `v2.0`)

**North Star:** *Change the hardware, not the application.*  
**Active Release:** **`v1.4.0`** (`HiyelxProgram` Coding Standard, Expanded `Machine` SDK, Portable Routes, 5 Flagship Robots & `Configure · Connect · Operate · Observe` Studio)  
**Pre-Seed Hardware Exit:** **`v1.5`** (Energized Bench Validation & Linux Edge Deployment)

```mermaid
flowchart LR
    V10["v1.0.0 · SHIPPED\nDeterministic Runtime\nHIYELX Forge (500 Hz)\n6-Stage Motion & CI\nPolicyShield + LeRobot v2.1"] --> V125["v1.1–v1.2.5 · SHIPPED\nSingle-Source RobotDesign\n3-Way Calibrated Runtime\nFrame System & Machine SDK"]
    V125 --> V140["v1.4.0 · CURRENT\nHiyelxProgram & RobotCell\nCamera/IMU/Base/World/Poses\n5 Flagship Robots & Praxis\nConfigure·Connect·Operate·Observe"]
    V140 --> V15["v1.5 · HARDWARE GATE\nXL430 / STS3215 / CAN Bench\nUSB Camera & Serial IMU HAL\nhiyelx deploy SSH/systemd\nHIL Real-to-Sim Report"]
    V15 --> V20["v2.0 · PLATFORM TARGET\nONNX/TRT Policy Runtime\nAuth & Multi-Team RBAC\nOpt-In mTLS Fleet Relay\nRegistry & Rust/C++ RT"]
```

---

## 1. Milestone Matrix

| Milestone | Status | Core Deliverables | Exit Verification |
|---|---|---|---|
| **`v1.0.0` — Local-First RDE Foundation** | **Shipped (Tagged)** | Deterministic `RuntimeManager` (Kahn DAG, loopback gRPC, ordered `safe_stop()`, `history.sqlite3`), Config v2/v3, External Driver SDK, 6-stage `HiyelxMotionService`, **`HIYELX Forge`** 500 Hz MuJoCo behind HAL, `hiyelx verify` Domain Randomization CI, Real-to-Sim replay, **`PolicyShield` + LeRobot `v2.1`**. | Tagged `v1.0.0` on `main`; Ubuntu & macOS CI green; isolated wheel verified. |
| **`v1.1.0` — Single-Source `RobotDesign` & Registry** | **Shipped** | Canonical `design.yaml` + branching `urdf_tree` + typed `mounts` + STL/GLB assets, `hiyelx design init-so101\|import\|check\|list\|publish\|bind` CLI, branching Forge MJCF compiler, Three.js mesh loader, scoped `LibraryProvider` (`community / workspace / local`), `bind_to` & `calibration` schema. | Clean wheel & Studio builds verified. |
| **`v1.2.5` — Composable Frames & `hiyelx.Machine` SDK** | **Shipped** | Runtime `CalibratedMotor` (`< 1e-4 rad` 3-way parity across Runtime, Pulse, and Forge), `MultiLimbKinematics` & cross-arm self-collision, 1-click `.urdf`/`.zip` import & `GuidedCalibrationWizard`, right-handed **Component Frame System** (`world → parent → child`, `mm` + `ov_degrees` + `frame.geometry`), **`from hiyelx import Machine`** SDK + live `127.0.0.1` 3D Scene bridge, frame-aware IK/Motion/Forge MJCF. | Strict Ruff/Pyright/TS gates and clean wheel green. |
| **`v1.4.0` — Coding Standard, Expanded SDK & Studio Redesign** | **Shipped (Current)** | **`HiyelxProgram` / `RobotCell`** coding standard (`Pose3D`, `Pose2D`, `JointPose`, `Workpiece`, `MotionSpeed`), 50 Hz collision-free motion streaming, `CameraClient` / `ImuClient` / `BaseClient` / `WorldClient` / `PosesClient`, portable `routes/*.yaml`, `hiyelx connect init\|check`, **5 `@hiyelx Verified` platforms** (`Discobolus A6`, `Kouros S5`, `Laocoon B8`, `Lagari R2`, `Hera M6`), **`HIYELX Praxis (SI)`** spatial motion-to-Python planner, 4-section **`Configure · Connect · Operate · Observe`** Studio with 60 FPS 3D stage & IDE Command Stream, and zero-vendor-SDK core packaging (`hiyelx[dynamixel]`). | **`1,023` Python tests + `128` Studio tests (`25` suites)** passing, `0` Ruff/Pyright/TS errors, clean wheel (`hiyelx-1.4.0`) & local/cloud Studio bundles green. |
| **`v1.5` — Physical Hardware Validation & Linux Edge Deploy** | **Next (Hardware Gate)** | Opt-in energized bench validation (`pytest -m hardware`: DYNAMIXEL XL430-W250-T, Feetech STS3215 / `Kouros S5`, CAN/BLDC rover drive), reference V4L2/USB Camera & Serial IMU HAL drivers bound to Frame/Mount ports, multi-machine workcell orchestration in Studio, production SSH + `systemd` `hiyelx deploy` & `hiyelx hardware preflight` on Linux edge hosts (Raspberry Pi / Jetson / x86 IPC), and HIL Real-to-Sim tracking RMSE reports. | Unchanged `HiyelxProgram` / `hiyelx.Machine` script executes across `Pulse`, `Forge`, and energized bench hardware with recorded bench evidence and verified SSH rollback. |
| **`v2.0` — Multi-Team Platform & Embodied-AI Runtime** | **Target** | Optional `OnnxPolicyAdapter` (`hiyelx[onnx]`) executing local `.onnx` ACT/Diffusion/VLA policies at 50 Hz behind `PolicyShield`, production `auth.hiyelx.com` (OIDC/PKCE + Location/Team RBAC), opt-in mTLS Fleet Relay & Maintenance-Window Canary Rollout, remote Verified Community Registry (`hiyelx registry publish`), and selective Rust/C++ real-time HAL bridge (`500 Hz–1 kHz`). | 24-hour network-cut offline continuity + `.onnx` policy `PolicyShield` fault-injection audit + multi-team RBAC & canary rollback. |

---

## 2. Phase Breakdown

### Shipped Software Baseline (`v1.0.0` → `v1.4.0`)
- **Calibrated Multi-Limb Execution:** Machine-local calibration (`q_hw = direction * q_logical + zero_offset_rad + trim_rad`) and `bind_to` joint/mount validation run identically across `RuntimeManager`, `HIYELX Pulse`, and `HIYELX Forge` alongside branching `MultiLimbKinematics` and cross-limb self-collision checking.
- **Composable Spatial Frames & Blank-Machine Integrity:** Every component participates in a right-handed `world → parent → child` frame tree (`mm` translation, Rodrigues `ov_degrees`, and `box`/`sphere`/`capsule` collision volumes). Unconfigured blank machines never fabricate phantom fallback robots.
- **`HiyelxProgram` & Expanded `hiyelx.Machine` SDK:** Engineers write structured robotics programs (`HiyelxProgram`, `RobotCell`, `MotionSpeed`) or low-level `Machine` scripts (`arm`, `gripper`, `motion`, `camera`, `imu`, `base`, `world`, `poses`, portable `routes/*.yaml`) from VS Code, Cursor, or terminal against either offline `robot.yaml` / `hiyelx.yaml` or live `127.0.0.1` Studio loopback.
- **Redesigned Studio Workbench & `HIYELX Praxis (SI)`:** 4-section workflow (`Configure · Connect · Operate · Observe`), 60 FPS Light/Dark 3D Operate stage, two-way Saved Poses, live IDE Command Stream, and deterministic spatial task-to-Python compilation via `HIYELX Praxis (SI)`.

### Physical Hardware & Edge Deployment Gate (`v1.5`)
- **Energized Bench Proof:** Validate sim-to-real parity across at least two distinct physical actuator buses (TTL smart servos such as XL430 / Feetech STS3215 and CAN/BLDC drives) using identical `HiyelxProgram` application scripts.
- **Camera & IMU HAL Adapters:** Ship optional USB/V4L2 Camera and Serial IMU drivers with software compliance suites and synthetic `HIYELX Forge` parity.
- **Multi-Machine Workcell & Linux Edge Rollout:** Coordinate multiple workspace machines (such as `Lagari R2` AMR delivering payloads to `Discobolus A6`), automate SSH/`systemd` deployment, bus/voltage preflight checks, atomic rollback on `safe_stop()`, and `history.sqlite3` → `HIYELX Forge` tracking-error reports.

### Multi-Team & Embodied-AI Platform (`v2.0`)
- **Local ONNX / TensorRT Policy Inference:** Close the `Forge → LeRobot v2.1 → Train → PolicyShield → Hardware` loop with optional `hiyelx[onnx]` adapters.
- **Opt-In Cloud Fleet & Verified Registry:** Add OIDC/PKCE team RBAC, mTLS fleet relay with guaranteed offline continuity, remote community package verification, and isolated native real-time servo bridges.

---

For module-by-module architecture contracts see [`docs/architecture/preseed-modules.md`](architecture/preseed-modules.md), and for detailed delivery tracking see [`docs/PROJECT_PLAN.md`](PROJECT_PLAN.md).
