# HIYELX Project Plan (`v1.0` → `v2.0`)

**Document Owner:** Founder Account (`HIYELX`)  
**Current Stage:** **`v1.2` Core Complete** — Runtime Calibration & `bind_to` Dispatch, 1-Click URDF/ZIP Import, Guided Calibration Wizard & Multi-Limb/Bimanual Kinematics Complete (built on `v1.0.0` + `v1.1`)  
**Next Milestone:** **`v1.5`** — Real Hardware Acceptance (`HCA-HW-1`) & Linux Edge Deployment (plus optional `P2.4` portable `routes/*.yaml` polish)  
**Target Platform Milestone:** **`v2.0`** — Pre-Seed Multi-Team Platform & Physical-AI Runtime

---

## 1. Executive Charter

HIYELX is a **local-first, simulation-first Robotics Development Environment (RDE) and deterministic runtime** built around one thesis:

> **Change the hardware, not the application.**

With `v1.0.0` tagged on `main`, `v1.1` (`RobotDesign` & Scoped Library) shipped, and **`v1.2` Core (`P2.1`–`P2.3`)** verified (`995` Python tests, `87` Studio tests, `0` Ruff/Pyright/TypeScript errors, clean zero-bloat wheel install, desktop + cloud Studio bundles passing), this plan records the verified inventory and governs execution through `v1.5` (physical bench hardware & edge deploy) and `v2.0` (opt-in Pre-Seed platform).

### Non-Negotiable Invariants
1. **Local-First Forever:** `hiyelx` runtime, Motion Service, `HIYELX Forge`, `PolicyShield`, `LibraryProvider`, and `history.sqlite3` operate 100% offline with zero required cloud account or control plane.
2. **HAL & Brand Isolation:** Third-party physics (`mujoco`, `pybullet`), ML (`onnxruntime`), and hardware drivers live strictly behind HAL adapters; core installs remain lightweight.
3. **Single Execution Authority:** Studio designs, plans, simulates, and observes; Runtime owns hardware locks, calibration dispatch, and `safe_stop()`.
4. **Design vs. Machine Separation:** Canonical robot geometry, URDF, mounts, and meshes live in immutable/versioned `RobotDesign` packages (`design.yaml`); per-machine hardware drivers (`bind_to`) and physical `calibration` stay strictly in `hiyelx.yaml`.
5. **Honest Engineering Boundaries:** Software `safe_stop()` and `PolicyShield` are deterministic best-effort engineering baselines (not certified ISO 13849 / IEC 61508 safety), and physical acceptance is never inferred from simulation.

---

## 2. Verified Delivery Inventory (`v1.0.0` + `v1.1` + `v1.2` Core)

| Domain | Verified Capabilities | Status |
|---|---|---|
| **Core Runtime & HAL** | Resource lifecycle, vendor-neutral `Motor` API, `CalibratedMotor` & `RuntimeBindingTable` (`q_hw = direction * q_logical + zero_offset_rad + trim_rad`, fail-closed `bind_to` dispatch), Kahn DAG startup/rollback/shutdown, loopback gRPC (`proto/hiyelx/v1`), RB-1 deadlines, RB-2 ordered `safe_stop()`, private Unix-socket owner, SQLite WAL `history.sqlite3` | **Done (`v1.2`)** |
| **Config & Driver SDK** | `robot.yaml` / `hiyelx.yaml` (`v2` with `design_ref`, `bind_to`, `calibration`) + Multi-Part `hiyelx.yaml` (`v3`: Parts, Fragments, Services, Triggers, Jobs, Maintenance Window, `hiyelx-defaults.json`), `hiyelx scaffold motor-driver`, compliance harness, DYNAMIXEL XL430 software driver (verified with `CalibratedMotor` fake transport) | **Done (`v1.2`)** |
| **Single-Source `RobotDesign` & Library** | Canonical `design.yaml` + branching `urdf_tree` parser + `mounts` + `assets`, URDF/xacro & 1-click `.urdf`/`.zip` bundle importer (`import_bundle` RPC + offline browser parser), file-backed `LibraryProvider` (`local` / `workspace` / `community` with strict `workspace_id` isolation & `forked_from` lineage), hardware binding & calibration engine (`src/hiyelx/design/binding.py`), SO-101 + bimanual starter presets, CLI (`hiyelx design init\|import\|validate\|inspect\|library\|bind`) | **Done (`v1.2`)** |
| **Kinematics & 6-Stage Motion** | `HIYELXSolver` (SE(3) 6-DOF DLS IK, `from_design`, `bind_to` limit merge, terminal mount offset), **`MultiLimbKinematics`** (named branching groups + whole-tree capsule/OBB cross-branch self-collision), `HiyelxMotionService` (`FrameTree`, `WorldState`, `BiRRT-Connect`, `CHOMP`, 50 Hz `TOPP-RA`, synchronized **`plan_multi_group_move`**, SHA-256 `MotionPlanSnapshot`), `RuntimeMotionExecutor`, 2D Hybrid A* `plan_on_map`, Studio HTTP bridge (`POST /api/v1/motion/plan`) | **Done (`v1.2`)** |
| **Dual Physics (`Pulse` + `Forge`)** | **`HIYELX Pulse`** (zero-dep 50 Hz kinematic) + **`HIYELX Forge`** (optional 500 Hz MuJoCo behind HAL: 1:1 URDF, branching `RobotDesign`, `mounts`, STL collision/visual mesh & conveyor MJCF compiler, calibrated `bind_to` parity `< 1e-4 rad`, Computed Torque / PID+G(q) / Impedance controllers, 6-axis Wrist F/T, `condim="4"` gripper, physical braking metrics, live `POST /api/v1/simulation/forge` RPC) | **Done (`v1.2`)** |
| **Robotics CI/CD & Real-to-Sim** | Headless `hiyelx verify` Domain Randomization CI gate (`--plan`, `--seeds`, `--controller`, `--min-pass-rate`, `--export-episodes`, `--lerobot-out`), deterministic synthetic episode generator, Studio `Observe → Replay in Forge` incident reproduction loop | **Done (`v1.0.0`)** |
| **Physical-AI `PolicyShield` & Data** | Fail-closed **`PolicyShield`** & **`MultiLimbPolicyShield`** (joint/vel/accel/collision/cross-branch/floor/singularity/torque/NaN filter), 50 Hz **`PolicyRunner`** (Pulse, Forge & live calibrated `RuntimeManager` parity), **LeRobot `v2.1`** recorder/exporter/validator (`hiyelx policy test`, `hiyelx dataset validate`, `POST /api/v1/policy/shield`, Studio `PolicyShield Gate`) | **Done (`v1.2`)** |
| **HIYELX Studio (Web & Desktop)** | Single TS/React codebase (`local` + `cloud` builds), `Workspace → Location (Team) → Machine`, 3-mode `Configure` (`Connection · Builder · Code`) with streamlined **`DesignLibraryPanel`** (1-click `.urdf`/`.zip` import, `Seed`/`Fork`/`Publish`, 1-click `Bind & Apply`) & 3-step **`GuidedCalibrationWizard`**, Three.js STL/GLB mesh loader, 3-pane 6-DOF `Motion` with contextual bimanual group selector (`Left Arm` / `Right Arm` + cross-arm clearance, zero clutter on single-arm), 3-tab `Simulate` (`Run · Physics · Faults`), CAD WebGL2 3D stage, 15–30 Hz SSE Monitor, Diagnostics & `history.sqlite3` Replay | **Done (`v1.2`)** |

---

## 3. Phased Work Breakdown Structure (WBS)

### Phase 1 — `v1.0.0` Public Local-First RDE Release (**Completed & Tagged**)

| WBS | Deliverable | Status | Exit Criteria |
|---|---|---|---|
| **P1.1** | **Clean Docs, ADRs (`0001–0006`) & Repo Hygiene** | **Done** | Dead Studio files removed (`-5.4k` lines), concise docs/ADRs synced, zero broken links. |
| **P1.2** | **`HIYELX Forge` Live Rigid-Body Physics & CI (`hiyelx verify`)** | **Done** | 500 Hz MuJoCo behind HAL, 1:1 URDF/conveyor/grasping, Wrist F/T, Computed Torque, 5-seed DR CI & Real-to-Sim verified. |
| **P1.3** | **3-Pane 6-DOF Motion Studio & Python Bridge** | **Done** | 6-DOF SE(3) RPY IK, Tool (TCP) frame, Ghost preview, Risk/Speed trajectory colors, `POST /api/v1/motion/plan` live bridge. |
| **P1.4** | **`PolicyShield` + LeRobot `v2.1` & `v1.0.0` Tag (`cf11ceb`)** | **Done** | 100% green Ubuntu + macOS + clean-wheel + Studio CI on `main`; `v1.0.0` tagged. |

---

### Phase 1.5 — `v1.1` Single-Source `RobotDesign`, Branching Forge/Studio Meshes & Scoped Library (**Completed**)

| WBS | Deliverable | Commit | Status | Verified Scope |
|---|---|---|---|---|
| **P1.5.1** | **Week 1 — Canonical `RobotDesign`, URDF Tree & Scoped `LibraryProvider`** | `96ce554` | **Done** | `design.yaml` schema, branching `urdf_tree`, `mounts`, `assets`, URDF/xacro importer, `hiyelx.yaml` v2 `design_ref`/`bind_to`/`calibration`, `local`/`workspace`/`community` provider with `workspace_id` isolation, CLI `hiyelx design`. |
| **P1.5.2** | **Week 2 — Branching Forge MJCF Compiler & Three.js STL/GLB Loader** | `cb0ac79` | **Done** | Multi-limb/branching `RobotDesign` → MuJoCo MJCF compilation with `mounts` & `<mesh>` STL staging, `StudioHost` library/asset HTTP endpoints, Studio Three.js `STL`/`GLB` mesh loader & stage rendering. |
| **P1.5.3** | **Week 3 — Hardware Binding, Calibration Engine & Studio Library UI** | `b4df7df` | **Done** | `src/hiyelx/design/binding.py` (`generate_bound_robot_config`, `verify_robot_design_binding`, round-trip calibration math), `hiyelx design bind` CLI, bimanual starter preset, `StudioHost` `seed_starters`/`fork`/`publish`/`scaffold_config` RPCs, `@hiyelx/config-engine` v2 round-trip, Studio `DesignLibraryPanel` UI (`982` Python + `80` Studio tests passing). |

---

### Phase 2 — `v1.2` Runtime Calibration Enforcement, Multi-Limb Kinematics & Guided Studio Flow (**Core Completed**)

**Goal:** Close the software loop between `RobotDesign` packages, calibrated `hiyelx.yaml` execution in `RuntimeManager`, and multi-limb (bimanual / mobile-manipulator) motion planning before energizing physical hardware.

| WBS | Deliverable | Commit | Status | Detailed Scope & Exit Criteria |
|---|---|---|---|---|
| **P2.1** | **Runtime `calibration` & `bind_to` Dispatch** | `5fb9807` | **Done** | Enforced canonical `q_hw = direction * q_logical + zero_offset_rad + trim_rad` & `hardware_to_logical_rad` across `RuntimeManager`, `CalibratedMotor`, `RuntimeMotionExecutor`, `PolicyRunner`, `HIYELX Pulse`, `HIYELX Forge`, and `XL430Motor` fake transport with `< 1e-4 rad` 3-way logical parity and fail-closed `bind_to` validation. |
| **P2.2** | **Multi-Limb / Branching Kinematics & Self-Collision** | `e97a792` | **Done** | Added `MultiLimbKinematics`, `HIYELXSolver.from_design`, whole-tree capsule/OBB cross-branch self-collision in `CollisionChecker`, synchronized 50 Hz `HiyelxMotionService.plan_multi_group_move`, `PolicyShield` / `MultiLimbPolicyShield`, and Studio's contextual bimanual group selector (`Left Arm` / `Right Arm` + live cross-arm clearance; zero extra controls on single-arm). |
| **P2.3** | **Streamlined Library Import & Guided Studio Calibration Wizard** | `b761d56`, `44d7ab3` | **Done** | Simplified `DesignLibraryPanel` with 1-click `.urdf`/`.zip` bundle import (`import_bundle` RPC + offline browser fallback) and added the 3-step `GuidedCalibrationWizard` (Select Joint → Zero / `+1/-1` Direction / Trim → Diff & Save strictly to machine-local `robot.yaml`). |
| **P2.4** | **Shareable Motion Routes (`routes/*.yaml`) & Grasp Telemetry** | — | **Partial (65%)** | Remaining optional polish: export, sign, and replay reusable `routes/*.yaml` motion packages via `hiyelx motion execute`, multi-conveyor synchronization in `HIYELX Forge`, and contact/grasp-slip telemetry alerts in Studio `Simulate` & `Observe`. |

**Phase 2 Exit Gate (Verified):**
- [x] Calibrated `bind_to` configs with non-zero offsets and `-1` direction inversions execute identically in `HIYELX Pulse`, `HIYELX Forge`, and `RuntimeManager` with `< 1e-4 rad` logical parity.
- [x] `community/hiyelx-bimanual-starter@1.0.0` plans and executes collision-free dual-arm motions in `HiyelxMotionService`, `RuntimeMotionExecutor`, `HIYELX Forge`, and Studio, failing closed on cross-branch self-collision.
- [x] Zero regression on `verify_clean_install.py`, Ruff (`0`), Pyright (`0`), Pytest (`995 passed, 1 skipped`), and Studio `typecheck/test/build/build:cloud` (`87/87 passed`).

---

### Phase 3 — `v1.5` Real Hardware Acceptance & Linux Edge Deployment

**Goal:** Prove *"Change the hardware, not the application"* on energized bench hardware using the exact `RobotDesign` + `bind_to` + `calibration` workflow and deliver practical Linux edge deployment.

| WBS | Deliverable | Status | Detailed Scope & Exit Criteria |
|---|---|---|---|
| **P3.1** | **Physical Bench Acceptance (`HCA-HW-1`)** | **Hardware Needed** | Explicit opt-in bench runs (`pytest -m hardware`) covering DYNAMIXEL XL430-W250-T (Protocol 2.0), Feetech STS3215 (`SO-101` starter design), and STM32F4 PWM/CAN bridge. Deliver reproducible sim-to-real parity demo (`examples/sim_to_real/`) running the exact same Python application script across Pulse, Forge, and hardware. |
| **P3.2** | **Reference Sensor HAL Drivers (`Camera` & `IMU`)** | **Planned** | Define vendor-neutral `Camera` (frame stream + intrinsics) and `IMU` (orientation, angular velocity, linear acceleration) HAL protocols bound to `RobotDesign` `mounts`, ship optional V4L2/USB Camera and Serial IMU adapters + software compliance harnesses + synthetic Forge sensor parity. |
| **P3.3** | **Linux Edge Deployment (`hiyelx deploy`)** | **Partial (30%)** | Extend `deploy plan` / `provision-defaults` with real SSH + `systemd` unit generation/installation, `hiyelx hardware preflight` (serial/CAN udev permissions, bus scan, voltage bounds, calibration sanity), atomic config promotion, and verified `safe_stop()` rollback on Raspberry Pi / Jetson / x86 IPC. |
| **P3.4** | **HIL Real-to-Sim Calibration & Error Report** | **Planned** | Replay recorded physical `history.sqlite3` trajectories inside `HIYELX Forge` and emit a structured sim-to-real fidelity report (per-joint tracking RMSE, torque/current residuals, physical braking distance vs. simulated braking). |

**Phase 3 Exit Gate:**
- Recorded `HCA-HW-1` bench evidence on at least two physical actuator families with unchanged application code.
- End-to-end `hiyelx deploy` + `safe_stop()` rollback verified on a real Linux edge host.

---

### Phase 4 — `v2.0` Pre-Seed Multi-Team Platform & Physical-AI Runtime

**Goal:** Deliver production Physical-AI `.onnx` policy inference behind `PolicyShield`, multi-user team RBAC, opt-in cloud fleet management, community ecosystem publishing, and deterministic native RT control — while keeping 100% offline robot continuity.

| WBS | Deliverable | Status | Detailed Scope & Exit Criteria |
|---|---|---|---|
| **P4.1** | **Physical-AI Policy Runtime (`hiyelx[onnx]`)** | **85% Done (Core Shipped)** | Core `PolicyShield`, 50 Hz `PolicyRunner`, and LeRobot `v2.1` pipeline are shipped. Remaining 15%: optional **`OnnxPolicyAdapter` (`hiyelx[onnx]`)** (plus TensorRT execution provider option) executing real local `.onnx` ACT / Diffusion policies behind `PolicyShield`, completing the closed `Forge → LeRobot v2.1 → Train → PolicyShield → Hardware` loop. |
| **P4.2** | **Production Auth (`auth.hiyelx.com`) & Team RBAC** | **Partial (UI Ready)** | OIDC/PKCE (Google, Email, Enterprise SSO), scoped machine & user API keys, multi-user invites, and strict `Workspace → Location (Team) → Machine` RBAC isolation tests (matching `LibraryProvider` workspace boundaries). |
| **P4.3** | **Opt-In Cloud Fleet Relay & Canary Rollout** | **Planned** | mTLS gRPC / WebRTC relay between `app.hiyelx.com` and local `hiyelx-agent`, staged canary `hiyelx.yaml` v3 & `RobotDesign` rollouts gated by Maintenance Windows, auto-rollback on `safe_stop()`, and a verified 24h network-cut offline soak test. |
| **P4.4** | **Verified Community Registry (`hiyelx registry publish`)** | **Partial (Local Library Ready)** | Remote-backed registry extending `LibraryProvider` (`community/*` `RobotDesign` packages, environment templates, and external HAL drivers) with automated CI verification (schema + URDF + Forge 20-step smoke + compliance harness) and signed provenance digests. |
| **P4.5** | **Selective Rust / C++ Real-Time Bridge** | **Planned** | Isolated native bridge behind HAL for `500 Hz–1 kHz` EtherCAT / CANopen servo loops (`< 200 µs` p99 jitter on Linux `RT-PREEMPT`) preserving the unchanged Python application SDK and `PolicyShield` boundary. |

**Phase 4 Exit Gate:**
- Real local `.onnx` policy runs safely behind `PolicyShield` in Forge and hardware with fault-injection acceptance.
- Offline robot continuity proven under 24h network cut; multi-team RBAC, canary rollback, and verified registry publish pass security and audit checks.

---

## 4. Quality & Governance Discipline

- **Branch & Milestone Cadence:** Track work against `v1.1`, `v1.2`, `v1.5`, and `v2.0` milestones using `.github/ISSUE_TEMPLATE/` and labels (`area:*`, `P0-blocker` / `P1-core` / `P2-polish`).
- **Mandatory Definition of Done:** Bounded scope + happy/failure-path tests + `ruff` (`0`), `pyright` (`0`), `pytest` (green), `verify_clean_install.py` (green), Studio `typecheck/test/build/build:cloud` (green).
- **Risk Mitigations:**
  - *Dependency bloat:* Keep `mujoco`, `pybullet`, `pinocchio`, `onnxruntime`, `pyarrow`, and camera/hardware vendor SDKs strictly optional extras; enforce via `verify_clean_install.py`.
  - *Design/machine drift:* Never write machine-local `calibration` or port bindings into `design.yaml`; enforce separation in both Python (`binding.py`) and Studio (`config-engine`).
  - *Cloud creep:* Enforce ADR `0002` & `0004` — cloud relay and remote registry stay strictly opt-in outside `hiyelx.runtime`.
  - *Unverified hardware claims:* Enforce `-m hardware` explicit consent gates and honest safety disclaimers in [SECURITY.md](../SECURITY.md) and [PRESEED.md](../PRESEED.md).
