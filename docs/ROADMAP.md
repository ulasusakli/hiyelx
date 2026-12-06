# HIYELX Roadmap (`v1.0` → `v2.0`)

**North Star:** *Change the hardware, not the application.*  
**Current Stage:** **`v1.1` Ready (`RobotDesign` + Scoped Library + Hardware Binding)** — Built on tagged `v1.0.0` (Local-First RDE, `HIYELX Forge`, Robotics CI/CD, `PolicyShield` + LeRobot `v2.1`).

```mermaid
flowchart LR
    V10["v1.0 · TAGGED\nLocal-First RDE\nHIYELX Forge (500 Hz)\n6-DOF Motion & CI/CD\nPolicyShield + LeRobot v2.1"] --> V11["v1.1 · CURRENT (READY)\nSingle-Source URDF Design\nBranching Forge & STL/GLB\nScoped Design Library\nbind_to & Calibration Flow"]
    V11 --> V12["v1.2 · NEXT\nRuntime Calibration Loop\nBimanual / Group Kinematics\nGuided Calibration Wizard\nShareable routes/*.yaml"]
    V12 --> V15["v1.5 · HARDWARE\nXL430 / STS3215 / STM32 Bench\nUSB Camera & IMU HAL\nhiyelx deploy SSH/systemd\nHIL Real-to-Sim Metrics"]
    V15 --> V20["v2.0 · TARGET PLATFORM\nONNX/TRT Policy Adapter\nAuth & Multi-Team RBAC\nOpt-In mTLS Fleet Relay\nRegistry & Rust/C++ RT"]
```

---

## Milestone Matrix

| Milestone | Status | Core Deliverables | Exit Gate |
|---|---|---|---|
| **`v1.0.0` — Public Local-First RDE** | **Done (Tagged)** | Deterministic Runtime (Kahn DAG, gRPC, `history.sqlite3`), Config v2/v3, External Driver SDK, 6-stage `HiyelxMotionService` (TOPP-RA / BiRRT-Connect / CHOMP), **`HIYELX Forge`** 500 Hz MuJoCo behind HAL, `hiyelx verify` DR CI/CD, Real-to-Sim (`Observe → Forge`), **`PolicyShield` + `PolicyRunner` + LeRobot `v2.1`**, CAD WebGL2 3D Studio. | `v1.0.0` tagged on `main`; Ubuntu & macOS CI green; clean wheel verified. |
| **`v1.1` — Single-Source `RobotDesign` & Scoped Design Library** | **Done (Current)** | Single-source URDF `RobotDesign` (`design.yaml`, branching `urdf_tree`, `mounts`, `assets`), URDF/xacro importer & CLI (`hiyelx design init\|import\|validate\|inspect\|library\|bind`), branching Forge MJCF compiler with STL/GLB meshes, Three.js mesh loader, file-backed scoped `LibraryProvider` (`local` / `workspace` / `community` with strict `workspace_id` isolation), `hiyelx.yaml` v2 `design_ref` / `bind_to` / `calibration`, bimanual starter preset, and Studio `DesignLibraryPanel` (`Seed` / `Fork` / `Publish` / Calibration Matrix / 1-click `Bind & Apply`). | `982` Python + `80` Studio tests (`1` opt-in HW skipped), `0` Ruff/Pyright/TS errors, clean wheel & desktop/cloud Studio builds passing. |
| **`v1.2` — Runtime Binding, Multi-Limb Kinematics & Guided Calibration** | **Next** | Runtime `calibration` (`zero_offset_rad`, `direction`, `trim_rad`) & `bind_to` enforcement in `RuntimeManager` + HAL, multi-limb / branching kinematic groups (`left_arm`, `right_arm`, `base_torso`) in `HIYELXSolver` & `HiyelxMotionService`, interactive Studio Guided Calibration Wizard + 3D mount gizmos, shareable signed `routes/*.yaml` bundles, and Forge grasp-slip telemetry. | Dual-arm `RobotDesign` plans & executes collision-free trajectories with calibrated `bind_to` parity across `Pulse` and `Forge`. |
| **`v1.5` — Physical Hardware Acceptance & Linux Edge Deployment** | **Planned** | Opt-in energized bench acceptance (`HCA-HW-1`: DYNAMIXEL XL430-W250-T, Feetech STS3215 / SO-101, STM32F4 PWM/CAN), reference USB Camera & Serial IMU HAL drivers bound to `RobotDesign` `mounts`, real SSH/`systemd` `hiyelx deploy` + `hiyelx hardware preflight` on Linux edge targets (Raspberry Pi / Jetson / IPC), and HIL Real-to-Sim tracking error reports. | Identical application + `RobotDesign` verified across simulation and energized bench hardware with `HCA-HW-1` evidence. |
| **`v2.0` — Pre-Seed Multi-Team Platform & Physical-AI Runtime** | **Target** | Optional `OnnxPolicyAdapter` (`hiyelx[onnx]`) running real local ACT/Diffusion `.onnx` policies behind `PolicyShield`, production `auth.hiyelx.com` (OIDC/PKCE) + multi-user Location (Team) RBAC, opt-in mTLS Fleet Relay & Maintenance-Window Canary Rollout, remote-synced verified Community Registry (`hiyelx registry publish`), selective Rust/C++ RT bridge (`500 Hz–1 kHz`). | Offline robot continuity proven under 24h network cut + multi-team RBAC, canary rollback, and `.onnx` `PolicyShield` audit. |

---

## Upcoming Phase Details

### Phase 2 (`v1.2`) — Runtime Binding, Multi-Limb Kinematics & Guided Calibration
1. **Runtime Calibration Dispatch (`P2.1`):** Enforce `calibration` (`q_hw = direction * (q_logical + zero_offset_rad) + trim_rad`) and `bind_to` joint/mount resolution inside `RuntimeManager` and HAL adapters so application code stays 100% in logical URDF joint coordinates across Pulse, Forge, and real motors.
2. **Branching & Multi-Limb Motion Planning (`P2.2`):** Extend `HIYELXSolver` and `HiyelxMotionService` to plan over named URDF kinematic groups (`left_arm`, `right_arm`, torso/mobile base) from `RobotDesign.urdf_tree` with cross-branch self-collision checking and Studio group switching.
3. **Studio Guided Calibration Wizard & 3D Asset Preview (`P2.3`):** Step-by-step interactive zeroing, sign-verification jog, and mount-frame gizmo inspection in Studio, persisting machine-local calibration exclusively to `hiyelx.yaml` without mutating shared `design.yaml`.
4. **Portable Motion Routes & Grasp Dynamics (`P2.4`):** Export, validate, and replay signed `routes/*.yaml` motion packages (`hiyelx motion execute`), plus multi-conveyor synchronization and contact/slip alerts in `HIYELX Forge`.

### Phase 3 (`v1.5`) — Real Hardware Acceptance & Linux Edge Deployment
1. **Physical Bench Acceptance `HCA-HW-1` (`P3.1`):** Explicit opt-in (`pytest -m hardware`) acceptance on energized bench setups (DYNAMIXEL XL430-W250-T, Feetech STS3215 / SO-101, STM32F4/CAN) with recorded sim-to-real parity demo (`examples/sim_to_real/`).
2. **Reference Sensor HAL Drivers (`P3.2`):** Vendor-neutral `Camera` and `IMU` HAL contracts bound via `RobotDesign` `mounts`, with optional V4L2/USB and Serial implementations, Forge synthetic sensor parity, and software-only compliance tests.
3. **Linux Edge Deployment (`P3.3`):** Production `hiyelx deploy` over SSH + `systemd` with `hiyelx hardware preflight` (serial/CAN udev, voltage, calibration sanity), atomic config promotion, and verified `safe_stop()` rollback.
4. **HIL Real-to-Sim Benchmark Loop (`P3.4`):** Automated comparison of recorded physical `history.sqlite3` runs replayed in `HIYELX Forge` (joint RMSE, torque/current residuals, physical braking distance).

### Phase 4 (`v2.0`) — Pre-Seed Multi-Team Platform & Physical-AI Runtime
1. **Production Physical-AI Inference (`P4.1`):** Optional `hiyelx[onnx]` (`OnnxPolicyAdapter` / TensorRT) executing real local `.onnx` ACT/Diffusion policies at 50 Hz behind fail-closed `PolicyShield`, closing the `Forge → LeRobot v2.1 → Train → PolicyShield → Hardware` loop.
2. **Production Auth & Team RBAC (`P4.2`):** `auth.hiyelx.com` (OIDC/PKCE, Google, Email, SSO), scoped machine/user API keys, team invites, and strict `Workspace → Location (Team) → Machine` RBAC isolation.
3. **Opt-In Cloud Fleet Relay & Canary Rollout (`P4.3`):** mTLS gRPC / WebRTC relay between `app.hiyelx.com` and `hiyelx-agent`, staged `hiyelx.yaml` v3 & `RobotDesign` rollouts gated by Maintenance Windows, auto-rollback on `safe_stop()`, and 24h network-cut offline soak verification.
4. **Verified Community Registry (`P4.4`):** Remote-synced registry backing `LibraryProvider` (`hiyelx registry publish`) with automated schema + URDF + Forge MuJoCo smoke + driver compliance checks and signed provenance hashes.
5. **Selective Rust / C++ Real-Time Bridge (`P4.5`):** Isolated native HAL bridge for `500 Hz–1 kHz` EtherCAT / CANopen servo loops (`< 200 µs` p99 jitter on Linux `RT-PREEMPT`) preserving the unchanged Python application SDK.

---

## Non-Negotiable Invariants

1. **Local-First Forever:** Cloud capabilities remain strictly opt-in; the local robot runtime never requires internet or an external control plane.
2. **HAL & Brand Isolation:** Third-party physics, ML, and hardware SDKs stay behind HAL; Studio digital twins render under **HIYELX Robotics** branding.
3. **Single Source of Truth:** Shared robot geometry lives in `RobotDesign` (`design.yaml` + URDF + meshes); per-machine actuator bindings (`bind_to`) and physical `calibration` stay strictly in `hiyelx.yaml`.
4. **Honest Safety & Hardware Claims:** Software `safe_stop()` and `PolicyShield` are deterministic engineering baselines (not certified ISO 13849 / IEC 61508 safety); physical acceptance always requires explicit bench evidence.

For the detailed Work Breakdown Structure (WBS), verified inventory, and risk register, see [`docs/PROJECT_PLAN.md`](PROJECT_PLAN.md).
