# HIYELX Roadmap & Master Work Breakdown (`v1.4.0` → `v2.0.0` Pre-Seed GA → `v3.0.0` Seed)

**North Star:** *Change the hardware, not the application.*  
**Active Software Baseline:** `v2.0.0` Pre-Seed GA Candidate (**Faz 0–4 Software Complete; Pending Physical `SO-101`/`XL430` Bench Capture Before Git Tag `v2.0.0`**)  
**Pre-Seed General Availability Release:** **`v2.0.0`** (12-Week, 5-Phase Execution Plan)  
**Seed Platform Target:** **`v3.0.0`** (Explicitly Deferred Out of `v2.0.0`)

```mermaid
flowchart LR
    V14["v1.4.0 · SHIPPED\nLocal-First RDE Baseline\nPulse & 500 Hz Forge\nHiyelxProgram & Studio"] --> A1["v2.0-alpha.1 · FAZ 0 ✓\nProduct Family & ADR 0009\nhiyelx probe & run\nBundled Wheel & OIDC PyPI"]
    A1 --> A2["v2.0-alpha.2 · FAZ 1 ✓\nHIYELX Hub & hiyelx pull\nphysics_profile.yaml\nVerified SO-101 & UR5e"]
    A2 --> B1["v2.0-beta.1 · FAZ 2 ✓\nBridge HAL v2 (Pos/Vel/Trq)\nKernel 50 Hz · Shield Lease\nSTS3215 / XL430 / Cam / IMU"]
    B1 --> B2["v2.0-beta.2 · FAZ 3 ✓\nForge GPU RGB-D Camera\nCortex ONNX & LeRobot\ngRPC v1 · hiyelx mcp · deploy"]
    B2 --> V20["v2.0.0 · PRE-SEED GA\nEnergized SO-101 Bench\nhiyelx hil-compare RMSE\nPublic Release & Show HN"]
    V20 --> V30["v3.0.0 · SEED TARGET\nHIYELX Cloud (Sovereign)\nForge GPU (MJWarp/Newton)\nROS 2 & Rust EtherCAT RT"]
```

---

## 1. Milestone Summary

| Milestone | Status | Core Deliverables | Exit Verification |
|---|---|---|---|
| **`v1.0.0` → `v1.4.0`** — Local-First Software Foundation | **Shipped** | Deterministic `RuntimeManager` (Kahn DAG, `safe_stop()`, `history.sqlite3`), Config v2/v3 & `FrameTree`, `CalibratedMotor` (`< 1e-4 rad`), 6-stage `HiyelxMotionService`, `HIYELX Pulse` + `HIYELX Forge` (500 Hz MuJoCo + `hiyelx verify`), `PolicyShield` + `LeRobot v2.1`, `HiyelxProgram` / `hiyelx.Machine`, 5 reference archetypes, and 4-section `HIYELX Studio` + `HIYELX Praxis`. | `1,037` Python tests + `128` Studio tests green, `0` Ruff/Pyright/TS errors, clean wheel verified. |
| **`v2.0.0-alpha.1` (Faz 0)** — Architecture Alignment & Single-Command Packaging | **Done** | [`ADR 0009`](decisions/0009-v2-product-family-runtime-modules-and-hal-v2.md) (4 products + 7 Runtime modules), `hiyelx probe [--json]`, wheel-bundled Studio (`scripts/bundle_studio_web.py` + `resolve_web_app_bundle`), `hiyelx run <target>` (`hiyelx.runner`), and OIDC TestPyPI/PyPI workflow (`.github/workflows/release.yml`). | Isolated bundled wheel verifies `studio_web.mode=bundled_wheel`, `hiyelx run so-101`, and `verify_clean_install.py` green. |
| **`v2.0.0-alpha.2` (Faz 1)** — `HIYELX Hub` & Calibrated Open-Source Twins | **Done** | Strict `physics_profile.yaml` wired into `HIYELX Forge` (**1.1**), 2 `@hiyelx Verified` open-source Hub twins (**1.2–1.3**: **`community/lerobot/so-101@2.0.0`** & **`community/universal-robots/ur5e@2.0.0`**), and signed SHA-256 `hiyelx pull` (**1.4**). | Both twins pass 20/20-seed 500 Hz Forge Domain Randomization; `hiyelx pull` & `hiyelx run` verified 100% offline. |
| **`v2.0.0-beta.1` (Faz 2)** — `Bridge` HAL v2, `Kernel` 50 Hz Loop & `Shield` Arbitrator | **Done** | HAL v2 (**2.1**), monotonic `50/100 Hz` loop + watchdog (**2.2**), lease-based `CommandArbitrator` (**2.3**), and opt-in drivers (**2.4**: `hiyelx[feetech]` STS3215 Sync, `hiyelx[dynamixel]` Position + Sync, `hiyelx[camera]` V4L2/OpenCV, `hiyelx[imu]` Serial IMU). | All HAL v2, fake-transport driver compliance, and lease race-condition tests green; watchdog triggers `safe_stop()` in `< 20 ms`. |
| **`v2.0.0-beta.2` (Faz 3)** — `Forge` GPU Camera, `Cortex` Policies & `Ledger` MCP | **Done** | Local GPU offscreen RGB-D camera in `HIYELX Forge` (**3.1**), **`HIYELX Cortex`** (**3.2**: `hiyelx[onnx]` `OnnxPolicyAdapter`, `RemotePolicyClient`, `TemporalEnsembler`, `CortexRunner` + `Shield` 50 Hz closed-loop + `LeRobot v2.1`), and **`HIYELX Ledger`** (**3.3**: extended `proto/hiyelx/v1/runtime.proto` gRPC `Machine`/`Arm`/`Camera`/`Policy`, capability-guarded local `hiyelx mcp`, and Linux SSH/`systemd` `hiyelx deploy systemd`/`rollback`). | Open-weight policy executes closed-loop from Forge GPU camera through `HIYELX Shield` at 50 Hz, blocking injected `NaN`/collision/torque faults and exporting `LeRobot v2.1`; gRPC v1, MCP, and SSH/systemd rollback verified. |
| **`v2.0.0` (Faz 4 — Pre-Seed GA)** — Energized Bench Proof & Public Release | **Software Complete (Pending Physical Bench Sign-Off)** | Consent-gated `Pulse → Forge → SO-101` bench parity harness & opt-in `pytest -m hardware` suites (**4.1**), **`hiyelx hil-compare`** & **`hiyelx sysid`** Real-to-Sim RMSE calibration engine (**4.2**), Studio `Observe` Shield Timeline + HIL RMSE proof cards & `v2.0.0` bundled-wheel/CI prep (**4.3**). | Energized physical `SO-101`/`XL430` bench evidence (`pytest -m hardware`) + calibrated `SO-101` RMSE report -> push tag `v2.0.0` to trigger OIDC PyPI GA release. |
| **`v3.0.0` (Seed Target)** — Sovereign Cloud, Parallel GPU & Hard-RT Fieldbus | **Deferred (Seed)** | Live **`HIYELX Cloud`** (OIDC/PKCE, Location/Team RBAC, opt-in mTLS Fleet Relay, self-hostable EU 2023/1230 audit archive), **`HIYELX Forge GPU`** (1,024-env `MuJoCo Warp / Newton` + soft bodies), `ROS 2` HAL bridge & 10+ Hub twins, and Rust/C++ `EtherCAT / CANopen` (`500 Hz–1 kHz`, `< 200 µs` p99 jitter). | 24-hour offline continuity + multi-team canary rollback + `RT-PREEMPT` jitter verification. |

---

## 2. Detailed Work Breakdown Structure (`v2.0.0` Pre-Seed GA)

### Faz 0 — Architecture Alignment, Single-Command Wheel & `hiyelx probe` (`v2.0.0-alpha.1` · **Done**)

| Track | Deliverable | Status | Verified Outcome |
|---|---|---|---|
| **0.1** | Product Family & 7-Module Runtime Taxonomy (`ADR 0009`) | **Done** | Unified 4 products (`Runtime`, `Studio`, `Hub`, `Cloud [v3.0]`) and 7 Runtime modules (`Kernel`, `Bridge`, `Shield`, `Motion`, `Pulse & Forge`, `Cortex`, `Ledger`). |
| **0.2** | `hiyelx probe [--json]` Local Diagnostics (`src/hiyelx/probe.py`) | **Done** | Lazy, zero-vendor-leak probe for Python, CPU/GPU (`CUDA`/`ROCm`/`Metal`), `Pulse`/`Forge`/optional kernels, HAL extras, and Studio web bundle state. |
| **0.3** | Wheel-Bundled Studio Support (`scripts/bundle_studio_web.py`) | **Done** | `resolve_web_app_bundle()` resolves `hiyelx/studio/web_dist/` with fail-closed symlink checks; Hatchling `artifacts` bundles it cleanly during release builds. |
| **0.4** | `hiyelx run <target>` & OIDC Release Workflow (`src/hiyelx/runner.py`) | **Done** | Single-command launcher for v1/v2/v3 configs, design dirs, aliases (`so-101`, `discobolus-a6`), and Hub refs plus `.github/workflows/release.yml` (TestPyPI/PyPI). |

### Faz 1 — `HIYELX Hub` & Calibrated Open-Source Robot Twins (`v2.0.0-alpha.2` · **Done**)

| Track | Deliverable | Status | Exit Criteria |
|---|---|---|---|
| **1.1** | `physics_profile.yaml` & Sim-to-Real Dynamics (`src/hiyelx/design/physics_profile.py`, `src/hiyelx/simulation/forge/dynamics.py`) | **Done** | Strict Pydantic v2 schema for actuator torque-speed limits, `armature`/`damping`/`frictionloss`, backlash, `LatencyBuffer` (`tx/rx/jitter ms`), grasp friction, and sensor noise wired into `HIYELX Forge` (`24` tests passing). |
| **1.2** | Verified Open-Source Twin #1: `community/lerobot/so-101@2.0.0` (`src/hiyelx/design/hub_twins.py`) | **Done** | Full 6-DOF (5-DOF arm + revolute jaw) URDF + `tool0`/wrist/overhead camera mounts + calibrated `Feetech STS3215` `physics_profile.yaml` + hardware binding helper passing 20/20-seed 500 Hz Forge Domain Randomization. |
| **1.3** | Verified Open-Source Twin #2: `community/universal-robots/ur5e@2.0.0` (`src/hiyelx/design/hub_twins.py`) | **Done** | Verified 6-DOF UR5e URDF (850 mm reach, 5 kg payload) + `tool0`/wrist F-T/camera mounts + calibrated 150/28 Nm RTDE `physics_profile.yaml` passing 20/20-seed 500 Hz Forge Domain Randomization. |
| **1.4** | Signed Static/GitHub Registry (`hiyelx pull`, `src/hiyelx/library/registry.py`) | **Done** | Fail-closed HTTPS/local static registry bundler & `hiyelx pull` client with HMAC-SHA256 index verification, archive + directory SHA-256 verification, zip-slip/symlink rejection, and 100% offline local cache. |

### Faz 2 — `HIYELX Bridge` HAL v2, `Kernel` 50 Hz Loop & `Shield` Arbitrator (`v2.0.0-beta.1` · **Done**)

| Track | Deliverable | Status | Exit Criteria |
|---|---|---|---|
| **2.1** | `HIYELX Bridge` HAL v2 Contracts (`src/hiyelx/components/{motor,bus,arm,gripper,camera,imu}.py`, `src/hiyelx/sdk/hal_compliance.py`) | **Done** | Unified `MotorCommand` (`position`, `velocity`, `torque`, `impedance kp/kd`) + `CalibratedMotor` v2 + `SyncBusTransport`, first-class `Arm`, `Gripper`, `Camera`, `Imu` HAL base classes in SI units, software-only compliance runners, and multi-type `hiyelx scaffold` (`motor-driver`, `camera-driver`, `imu-driver`). |
| **2.2** | `HIYELX Kernel` Monotonic `50/100 Hz` Loop & Watchdog (`src/hiyelx/runtime/loop.py`, `operations.py`) | **Done** | Drift-compensated `MonotonicControlLoop` (`p50/p99` jitter & overrun telemetry), fail-closed `RuntimeWatchdog` (`< 20 ms` reverse-DAG `safe_stop()`), and unified Config v1/v2/v3 `RuntimeOperations`. |
| **2.3** | `HIYELX Shield` Lease-Based `CommandArbitrator` (`src/hiyelx/runtime/arbitrator.py`) | **Done** | Single active writer enforcement across `operator_jog`, `sdk_program`, `motion_executor`, and `cortex_policy` (`Hardware E-Stop > Watchdog > PolicyShield > Active Lease`), secret-redacted status, TTL expiry `safe_stop()`, and live `PolicyShield` gating. |
| **2.4** | Opt-In Drivers (`src/hiyelx/drivers/{feetech,dynamixel,camera,imu}/`) | **Done** | `hiyelx[feetech]` (`STS3215Motor` + `FeetechSyncBusTransport` STS v0 codec), `hiyelx[dynamixel]` (`XL430Motor` position/extended-position + `DynamixelSyncBusTransport`), `hiyelx[camera]` (`OpenCvCamera` zero-SDK-leak V4L2/OpenCV), and `hiyelx[imu]` (`SerialImu` CSV/JSON SI parser) — all verified with fake-transport compliance & failure-path suites and lazy `hiyelx probe` checks. |

### Faz 3 — `HIYELX Forge` GPU Camera, `HIYELX Cortex` Policies & `Ledger` MCP (`v2.0.0-beta.2` · **Done**)

| Track | Deliverable | Status | Exit Criteria |
|---|---|---|---|
| **3.1** | `HIYELX Forge` Local GPU Offscreen RGB-D Camera (`src/hiyelx/simulation/forge/camera.py`, `mjcf_compiler.py`, `backend.py`) | **Done** | MuJoCo GPU/EGL/Metal offscreen RGB-D camera (`rgb8`/`bgr8`/`gray8` + `depth32f_m`/`depth16_mm` + exact pinhole `CameraIntrinsics`) behind the HAL v2 `Camera` contract (`ForgeCamera`) with seeded lighting/pose/FOV/noise/dropout Domain Randomization, bit-exact scene restoration, and 100% parity with physical `OpenCvCamera`. |
| **3.2** | `HIYELX Cortex` Model-Agnostic Policy Execution (`src/hiyelx/policy/cortex.py`, `src/hiyelx/policy/adapters/{onnx,remote}.py`) | **Done** | `hiyelx[onnx]` (`OnnxPolicyAdapter` zero-SDK-leak NCHW inference) + `RemotePolicyClient` (`lerobot_http` / `vla_action` / `hiyelx_json` with HTTPS guard & token redaction), `TemporalEnsembler` (ACT exponential blending + NaN preservation), synchronized camera timestamp skew checks, and 50 Hz closed-loop `CortexRunner` behind `PolicyShield` + `CommandArbitrator` exporting validated `LeRobot v2.1` datasets. |
| **3.3** | `HIYELX Ledger` gRPC v1 Expansion, `hiyelx mcp` & `hiyelx deploy` (`proto/hiyelx/v1/runtime.proto`, `src/hiyelx/rpc/`, `src/hiyelx/mcp/`, `src/hiyelx/deploy/`) | **Done** | Extended `proto/hiyelx/v1/runtime.proto` (`MachineService`, `ArmService`, `CameraService`, `PolicyService`) + `RuntimeGrpcServer`, capability-guarded read-only-by-default local JSON-RPC 2.0 `hiyelx mcp` stdio server, and hardened Linux SSH/`systemd` `hiyelx deploy systemd`/`rollback` with local validation, SHA-256 staging, and automatic rollback. |

### Faz 4 — Energized Bench Proof, Real-to-Sim Calibration & `v2.0.0` GA (`v2.0.0` · **Software Complete**)

| Track | Deliverable | Status | Exit Criteria |
|---|---|---|---|
| **4.1** | Energized Physical Bench Validation (`src/hiyelx/acceptance/{bench,profiles}.py`, `tests/hardware/test_so101_bench_acceptance.py`) | **Harness Ready (Pending Physical Bench Run)** | Consent-gated `run_so101_bench_parity` (`Pulse → Forge → SO-101 SyncBus` behind `PolicyShield` + `CommandArbitrator` with guaranteed `sync_disable_torque` cleanup), `FEETECH_STS3215_ACCEPTANCE_PROFILE`, and opt-in `pytest -m hardware` suites verified via `FakeFeetechBus`; physical energized bench evidence required before tagging `v2.0.0`. |
| **4.2** | `hiyelx hil-compare` & `hiyelx sysid` Calibration Engine (`src/hiyelx/simulation/forge/hil.py`, `src/hiyelx/cli.py`) | **Done** | Replays native HIL JSON, `LeRobot v2.1` episode JSONL, or history JSONL inside 500 Hz `HIYELX Forge` with causal alignment; computes per-joint position/velocity/torque RMSE & lag (JSON + Markdown) and runs deterministic pattern-search `hiyelx sysid` emitting strict `sysid_measured` `physics_profile.yaml`. |
| **4.3** | Studio Proof Surfaces & `v2.0.0` GA Release Prep (`src/hiyelx/studio/observe_proof.py`, `studio-app/features/monitor/MonitorView.tsx`, `pyproject.toml`) | **Done (Pending `v2.0.0` Tag)** | `GET /api/v1/observe/proof` & `POST /api/v1/observe/hil-compare`, live `HIYELX Shield Intervention Timeline` and `HIL Real-to-Sim RMSE` cards in Studio `Observe`, unified `2.0.0` versions, `CHANGELOG.md`, bundled-wheel verification, and clean-install gate green; ready to tag `v2.0.0` once physical bench capture is recorded. |

---

## 3. Explicit Out-of-Scope Boundaries for `v2.0.0` (Deferred to `v3.0.0` Seed)

- Live **`HIYELX Cloud`** backend services (production OIDC server, multi-tenant DB, mTLS Fleet Relay, cloud GPU farms)
- **`HIYELX Forge GPU`** 1,024-env parallel `MuJoCo Warp / Newton` solvers and soft-body (`VBD/MPM`) coupling
- Native Rust/C++ **`EtherCAT / CANopen`** `500 Hz–1 kHz` hard real-time servo bridge
- Large (`>2`) Hub twin catalog expansion or full `ROS 2` HAL bridge ecosystem (targeted for `v2.1` / `v3.0`)

---

## 4. Engineering Governance & Risk Register

| Risk | Mitigation & Enforcement |
|---|---|
| **Core Dependency Bloat** | Keep `mujoco`, `dynamixel-sdk`, `scservo_sdk`, `onnxruntime`, `opencv-python`, `pin`, and `pyarrow` strictly in optional extras; enforce via `scripts/verify_clean_install.py` in CI. |
| **Sim-to-Real Credibility Gap** | Never claim Sim-to-Real fidelity from simulation alone; require `hiyelx hil-compare` measured RMSE evidence on energized hardware before tagging `v2.0.0`. |
| **Cloud Lock-In Creep** | Enforce `ADR 0002` & `ADR 0009` — every Runtime module and Studio feature operates 100% offline on `127.0.0.1`. |
| **Unverified Safety Claims** | Keep non-certified safety disclosures explicit in `README.md`, `PRESEED.md`, `SECURITY.md`, and `PolicyShield` contracts. |

---

For module-by-module ownership and package mapping see [`docs/architecture/preseed-modules.md`](architecture/preseed-modules.md).
