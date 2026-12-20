# HIYELX Pre-Seed Operating Charter

## North Star

> **Change the hardware, not the application.**

HIYELX delivers a local-first robotics development environment (RDE), composable coordinate-frame configuration contract (`robot.yaml` / `hiyelx.yaml`), deterministic HAL runtime, dual simulation engines (**`HIYELX Pulse`** + **`HIYELX Forge`**), Physical-AI safety gate (**`PolicyShield`**), and ergonomic Python SDK (**`from hiyelx import Machine`**) that behave identically across kinematic simulation, 500 Hz rigid-body contact physics, and physical actuators.

---

## 1. Program Position (`v1.4.0` Software Baseline Complete)

HIYELX has completed its Pre-Seed software stack (`v1.0.0` → `v1.1.0` → `v1.2.5` → `v1.4.0`) — verified by **`1,023` automated Python tests**, **`128` Studio tests (`25` suites)**, isolated non-editable wheel verification, and both local (`127.0.0.1`) and cloud Studio production builds — and is advancing into **`v1.5` (Physical Hardware Bench Proof & Linux Edge Deployment)**:

| Stage | Milestone | Verified / Target Scope |
|---|---|---|
| **Shipped (`v1.0.0`)** | Tagged Local-First RDE | Deterministic `RuntimeManager` (Kahn DAG, loopback gRPC, ordered `safe_stop()`, `history.sqlite3`), 6-stage `HiyelxMotionService`, **`HIYELX Forge`** (500 Hz MuJoCo behind HAL), `hiyelx verify` Domain Randomization CI, Real-to-Sim replay, **`PolicyShield` + LeRobot `v2.1`**. |
| **Shipped (`v1.1.0`)** | Single-Source `RobotDesign` | Canonical `design.yaml` + branching `urdf_tree` + `mounts` + STL/GLB meshes, scoped `LibraryProvider` (`community / workspace / local`), machine-local `bind_to` and `calibration` schema. |
| **Shipped (`v1.2.5`)** | Composable Frames & `hiyelx.Machine` SDK | 3-way calibrated runtime (`< 1e-4 rad` parity), `MultiLimbKinematics` & cross-arm self-collision, right-handed **Component Frame System** (`world → parent → child`, `mm` + `ov_degrees` + `frame.geometry`), **`from hiyelx import Machine`** SDK + live `127.0.0.1` 3D Scene bridge, frame-aware IK/Motion/Forge MJCF. |
| **Shipped (`v1.4.0`)** | Coding Standard, Expanded SDK & Redesigned Studio | **`HiyelxProgram` / `RobotCell`** coding standard with smooth 50 Hz streaming & `MotionSpeed` profiles, `CameraClient` / `ImuClient` / `BaseClient` / `WorldClient` / `PosesClient`, portable `routes/*.yaml`, `hiyelx connect init\|check`, **5 `@hiyelx Verified` flagship platforms** (`Discobolus A6`, `Kouros S5`, `Laocoon B8`, `Lagari R2`, `Hera M6`), **`HIYELX Praxis (SI)`** spatial motion-to-Python planner, streamlined **`Configure · Connect · Operate · Observe`** Studio UX, and lightweight core packaging (`hiyelx[dynamixel]` optional extra). |
| **Pre-Seed Exit (`v1.5`)** | Physical Bench Proof & Edge Deploy | Energized bench validation (DYNAMIXEL XL430-W250-T, Feetech STS3215 / `Kouros S5`, CAN/BLDC rover drive) running unchanged `HiyelxProgram` / `hiyelx.Machine` code, USB Camera & Serial IMU HAL drivers, SSH/`systemd` `hiyelx deploy` + `hiyelx hardware preflight` on Linux edge targets, and HIL Real-to-Sim fidelity reports. |
| **Seed Target (`v2.0`)** | Multi-Team Platform & Embodied-AI Runtime | Optional local `OnnxPolicyAdapter` (`hiyelx[onnx]`) executing ACT/Diffusion/VLA `.onnx` policies behind `PolicyShield`, `auth.hiyelx.com` (OIDC/PKCE + Location/Team RBAC), opt-in mTLS Fleet Relay & Canary Rollout, remote Verified Community Registry, and selective Rust/C++ RT bridge (`500 Hz–1 kHz`). |

---

## 2. Core Pre-Seed Modules

Detailed technical specifications live in [`docs/architecture/preseed-modules.md`](docs/architecture/preseed-modules.md):

1. **Core Runtime & Safety Kernel (`hiyelx.runtime`, `resources`, `rpc`):** Topological Kahn DAG lifecycle, operation deadlines, reverse-DAG `safe_stop()`, private `0700` Unix control socket, loopback gRPC, and SQLite WAL `history.sqlite3`.
2. **HAL, Drivers & External Driver SDK (`hiyelx.core`, `components`, `presets`, `drivers`, `sdk`):** Vendor-neutral `Motor` & `CalibratedMotor` interfaces, 10 `@hiyelx` composable resources, optional DYNAMIXEL XL430 driver (`hiyelx[dynamixel]`), and external driver compliance harness (`hiyelx scaffold motor-driver`).
3. **Configuration (`v2`/`v3`) & Frame System (`hiyelx.config`, `motion.frames`, `@hiyelx/config-engine`):** Fail-closed `robot.yaml` (`v2`) and multi-part `hiyelx.yaml` (`v3`) schemas with cycle-checked `world → parent → child` coordinate frames (`mm`, `ov_degrees`, `box`/`sphere`/`capsule` collision volumes).
4. **`RobotDesign` Registry & Reference Fleet (`hiyelx.design`, `library`):** Scoped `community/<publisher>/<id>@<version>`, `workspace/<ws>/<id>@<version>`, and `local/<id>@<version>` packages plus 5 `@hiyelx Verified` platforms (**`Discobolus A6`**, **`Kouros S5`**, **`Laocoon B8`**, **`Lagari R2`**, **`Hera M6`**).
5. **Kinematics & Frame-Aware 6-Stage Motion (`hiyelx.kinematics`, `motion`, `@hiyelx/kinematics-engine`):** `HIYELXSolver`, `MultiLimbKinematics` (bimanual self-collision), and `HiyelxMotionService` (frame-aware IK, `BiRRT-Connect`, `CHOMP`, 50 Hz `TOPP-RA`, SHA-256 `MotionPlanSnapshot`, portable `routes/*.yaml`, 2D Hybrid A*).
6. **Dual Simulation (`HIYELX Pulse` & `HIYELX Forge`) & CI (`hiyelx.simulation`):** Zero-dependency 50 Hz kinematic twin + optional 500 Hz MuJoCo rigid-body contact engine (`hiyelx[mujoco]`) + headless `hiyelx verify` Domain Randomization CI.
7. **Python SDK & Loopback Bridge (`hiyelx.program`, `hiyelx.client`, `hiyelx.connect_kit`, `studio.machine_bridge`):** `HiyelxProgram` / `RobotCell` + `from hiyelx import Machine` (`Arm`, `Gripper`, `Motion`, `Camera`, `Imu`, `Base`, `World`, `Poses`) supporting both offline `robot.yaml` execution and live `127.0.0.1` Studio control.
8. **Embodied-AI Safety & Spatial Planning (`hiyelx.policy`, `HIYELX Praxis`):** Fail-closed `PolicyShield` / `MultiLimbPolicyShield`, zero-dependency **LeRobot `v2.1`** dataset recorder/validator, and **`HIYELX Praxis (SI)`** spatial motion-to-Python planner.
9. **HIYELX Studio Workbench (`hiyelx.studio`, `studio-app/`):** Local-first web/desktop RDE structured around `Workspace → Location (Team) → Machine` and the 4-stage **`Configure · Connect · Operate · Observe`** workflow.

---

## 3. Non-Negotiable Engineering Invariants

1. **Local-First Forever:** Runtime, Motion, `HIYELX Pulse`, `HIYELX Forge`, `PolicyShield`, `hiyelx.Machine`, and `history.sqlite3` operate 100% offline with zero required cloud service, internet connection, or external control plane.
2. **Single Execution Authority:** Studio designs, plans, simulates, and observes; Runtime is the sole process authorized to lock hardware, apply joint calibration, arbitrate commands, and enforce `safe_stop()`.
3. **HAL & Brand Isolation:** Third-party SDKs (`mujoco`, `dynamixel_sdk`, future ML/hardware libraries) remain strictly behind HAL adapters. All Studio digital twins render under **HIYELX Robotics** (`HIYELX Pulse` / `HIYELX Forge`) branding.
4. **Design vs. Machine Separation:** Shared geometry and URDF live in immutable `RobotDesign` packages; per-machine port bindings (`bind_to`), spatial mount offsets (`frame`), and physical `calibration` stay strictly in `robot.yaml` / `hiyelx.yaml`.
5. **Fail-Closed Contracts:** Unknown schema fields, cyclic frame trees, tampered motion snapshots, invalid LeRobot datasets, and unsafe policy action chunks (`NaN`, collision, singularity, torque breach) fail closed immediately.
6. **Honest Safety & Hardware Claims:** Software Pre-Flight gates, `PolicyShield`, and `safe_stop()` are a deterministic best-effort software engineering baseline — **not** certified functional safety (ISO 13849 / IEC 61508). Physical hardware readiness always requires explicit opt-in bench evidence (`pytest -m hardware`).

---

## 4. Mandatory Quality Gate

Every change merges only when all local verification gates pass with zero weakened checks:

```bash
uv run ruff check .
uv run pyright
TMPDIR=/tmp uv run pytest
TMPDIR=/tmp uv run python scripts/verify_clean_install.py
pnpm --dir studio-app typecheck && pnpm --dir studio-app test && pnpm --dir studio-app build && pnpm --dir studio-app build:cloud
```
