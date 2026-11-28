# HIYELX Pre-Seed Project Plan (`v0.8` → `v2.0`)

**Document Owner:** Founder Account (`HIYELX`)  
**Current Stage:** `v0.8` — Pre-Seed Engineering Baseline  
**Target Milestone:** `v2.0` — Pre-Seed Platform Complete  
**Execution Horizon:** 20 Weeks (3 Structured Phases: `v1.0` → `v1.5` → `v2.0`)

---

## 1. Executive Charter

HIYELX enters structured **Founder Project Management** from a verified **`v0.8` engineering foundation**. The core architecture — local-first Python Runtime, 6-stage hybrid Motion Planning, URDF SE(3) CAD 3D Studio, Multi-Part `hiyelx.yaml` v3, Templates, and per-machine Working Environment — is built and test-verified.

This plan governs the disciplined transition from `v0.8` to the **Pre-Seed `v2.0` platform milestone**, ensuring every sprint ships measurable user value while preserving HIYELX's core invariants:

1. **Local-First Forever:** Robots and `hiyelx-runtime` run 100% offline with zero required cloud or Supabase dependency.
2. **Change the Hardware, Not the Application:** Vendor code remains behind the HAL; simulation and real hardware preserve API parity.
3. **Single Authority:** Studio designs, plans, simulates, and observes; Runtime owns execution and hardware locks.
4. **Honest Engineering Boundaries:** Software `safe_stop()` is a deterministic engineering baseline (not certified ISO 13849 / IEC 61508 safety), and physical acceptance is never inferred from simulation tests.

---

## 2. Project Management Framework (Founder Account Governance)

All work from `v0.8` onward is tracked through **GitHub Milestones, Issues, and Projects**:

| Element | Standard Practice |
|---|---|
| **Milestones** | Exactly 3 active milestones: `v1.0` (Weeks 1–4), `v1.5` (Weeks 5–10), `v2.0` (Weeks 11–20). |
| **Work Items** | Every task maps to a WBS code below (e.g., `P1.2`) using `.github/ISSUE_TEMPLATE/feature_request.yml` or `bug_report.yml`. |
| **Board Columns** | `Backlog` → `Ready (This Sprint)` → `In Progress` → `Verification Gate` → `Done`. |
| **Labels** | Area (`area:runtime`, `area:motion`, `area:studio`, `area:hardware`, `area:cloud`, `area:docs`) + Priority (`P0-blocker`, `P1-core`, `P2-polish`). |
| **Cadence** | 2-week sprints; Friday Founder Checkpoint verifying exit criteria, updating `CHANGELOG.md`, and cutting milestone tags only when CI is 100% green. |
| **Definition of Done** | Bounded scope + unit/failure-path tests + `ruff`, `pyright`, `pytest`, Studio `typecheck/test/build/build:cloud` green + minimal doc/ADR update if contract changed. |

---

## 3. Verified `v0.8` Baseline Inventory

| Domain | Verified Capabilities at `v0.8` | Status |
|---|---|---|
| **Core Runtime & HAL** | Resource lifecycle, Motor API, Kahn DAG startup/rollback/shutdown, gRPC boundary (`proto/hiyelx/v1`), RB-1 deadlines, RB-2 `safe_stop()`, private Unix-socket control, SQLite WAL `history.sqlite3` | **Verified** |
| **Config & SDK** | `robot.yaml` (v2) + Multi-Part `hiyelx.yaml` (v3: Parts, Fragments, Services, Triggers, Jobs, Maintenance Window, `hiyelx-defaults.json`), `hiyelx scaffold motor-driver` & compliance harness | **Verified** |
| **Kinematics & Motion** | `HIYELXSolver` (SE(3) multi-seed DLS IK + URDF `flange_to_tool0`), 6-stage `HiyelxMotionService` (`FrameTree`, `WorldState`, `BiRRT-Connect`, `CHOMP`, 2-pass **TOPP-RA** 50 Hz, SHA-256 `MotionPlanSnapshot`), 2D Hybrid A* `plan_on_map` | **Verified** |
| **Studio & 3D CAD Stage** | Clean 3-tier `Workspace → Location (Team) → Machine`, 3-mode right-rail Configure (`Connection · Builder · Code`), Templates & `★` Favorites, Working Environment (`environment/environment.yaml`), Native Z-up URDF SE(3) WebGL2 stage (`RoomEnvironment` PBR + TF frames), 5 Sample Motion Routes, SSE Monitor & Replay | **Verified** |

---

## 4. Phased Work Breakdown Structure (WBS)

### Phase 1 — `v1.0` Public Local-First RDE Release (Weeks 1–4)

**Goal:** Deliver a rock-solid, zero-friction open-source local-first Robotics Development Environment ready for external robotics engineers and early Pre-Seed technical demos.

| WBS | Deliverable | Key Scope | Exit Criteria |
|---|---|---|---|
| **P1.1** | **Clean Docs, ADRs & GitHub Project Setup** | Minimal `v1.0` docs, ADRs `0001`–`0004`, GitHub Milestones/Labels/Templates, clean `main` commit baseline. | Zero broken doc links; GitHub Project Board live on Founder Account. |
| **P1.2** | **Server-Side MuJoCo / PyBullet Live Studio Bridge** | Stream real contact forces, joint torques, and collision events from Python `hiyelx.simulation` backends to Studio 3D Simulate over `127.0.0.1` SSE. | Deterministic Pick & Place + torque-fault `safe_stop()` verified on Kinematic, MuJoCo, and PyBullet adapters. |
| **P1.3** | **3D Studio Ergonomics & Sample Route Polish** | Interactive 3D waypoint gizmo refinements, joint-limit heat indicators, and deterministic CLI-to-Studio `MotionPlanSnapshot` handoff. | External developer executes full 10-minute quickstart end-to-end without assistance. |
| **P1.4** | **Release Packaging & `v1.0.0` Public Tag** | Clean non-editable wheel matrix (Ubuntu + macOS), Studio desktop/web bundle verification, signed release notes, `v1.0.0` GitHub Release. | 100% green GitHub Actions matrix (`python-linux`, `python-macos`, `studio-app`). |

---

### Phase 2 — `v1.5` Real Hardware & Field Deployment (Weeks 5–10)

**Goal:** Prove *"Change the hardware, not the application"* on physical bench hardware and ship practical local deployment workflows.

| WBS | Deliverable | Key Scope | Exit Criteria |
|---|---|---|---|
| **P2.1** | **Physical Bench Acceptance (`HCA-HW-1`)** | Opt-in physical acceptance of DYNAMIXEL XL430-W250-T (Protocol 2.0, 57,600 baud) and STM32F4 Nucleo PWM/CAN bridge with recorded sim-to-real parity demo (`examples/sim_to_real/`). | Signed physical bench report showing identical app code running on sim and hardware. |
| **P2.2** | **Local Field Deployment (`hiyelx deploy`)** | SSH / `systemd` deployment workflow, `hiyelx hardware preflight` port/permission checks, and zero-touch `hiyelx-defaults.json` installation on edge Linux (Raspberry Pi / Jetson / x86 IPC). | Automated install and verified `safe_stop()` rollback on a target Linux edge node. |
| **P2.3** | **Shareable Motion Routes & Cell Dynamics** | Save/export custom `routes/*.yaml`, replay directly via `hiyelx motion execute`, multi-conveyor synchronization, and grasp slip detection in Working Environment. | Custom route created in Studio executes deterministically via CLI with SHA-256 verification. |
| **P2.4** | **Reference Sensor HAL Drivers** | Minimal vendor-neutral HAL contracts & reference drivers for USB Camera (frame streaming) and Serial IMU (orientation/accel) with software-only compliance tests. | Compliance harness passes for Motor, IMU, and Camera drivers without core hacks. |

---

### Phase 3 — `v2.0` Pre-Seed Platform & Opt-In Cloud Control Plane (Weeks 11–20)

**Goal:** Reach the **Pre-Seed `v2.0` commercial platform milestone** — unlocking multi-user teams, opt-in cloud fleet management, community ecosystem publishing, and Physical-AI policy execution while preserving 100% offline robot continuity.

| WBS | Deliverable | Key Scope | Exit Criteria |
|---|---|---|---|
| **P3.1** | **Real Auth (`auth.hiyelx.com`) & Team RBAC** | Production OIDC PKCE (Google + Email/Password + SSO), scoped Personal API Keys, multi-user invites lifting the `1/1` Pre-Seed cap, and Location (= Team) RBAC enforcement (`workspace_owner`, `robotics_engineer`, `fleet_operator`, `machine_token`). | Automated RBAC isolation test proves users cannot view or command machines outside assigned Locations. |
| **P3.2** | **Opt-In Cloud Fleet Relay & Canary Rollout** | mTLS gRPC / WebRTC relay between `app.hiyelx.com` and `hiyelx-agent`, staged canary `hiyelx.yaml` v3 rollouts gated by Maintenance Window & Pre-Flight checks, automatic rollback to last `stable` fragment if `safe_stop()` triggers. | Network-disconnect soak test proves robots run indefinitely offline and reconcile cleanly on reconnect. |
| **P3.3** | **Verified Community Template & Driver Registry** | `hiyelx registry publish` CLI for Robot Templates (`tpl-*`), Environment Templates (`env-tpl-*`), and HAL drivers; automated CI validation (schema + DAG + sim smoke); cloud-synced `★` Favorites & team-private templates. | ≥ 15 verified Official + Community templates published with automated compatibility checks. |
| **P3.4** | **Physical-AI Policy Runtime + Safety Shield** | Local ONNX / TensorRT policy runner consuming 50 Hz `hiyelx.robotics_ai.episode.v1` trained models (VLA / Diffusion / ACT) behind a mandatory deterministic kinematics/collision/torque Safety Shield before actuator dispatch. | Policy action chunks violating torque or clearance limits are deterministically clipped or stopped (`safe_stop()`). |
| **P3.5** | **Selective Rust / C++ Real-Time Bridge** | Isolated native bridge behind HAL for 500 Hz–1 kHz deterministic EtherCAT / CANopen servo loops, keeping high-level orchestration in Python. | Loop-jitter benchmark (< 200 µs p99 on Linux RT-PREEMPT) verified without changing application SDK. |

---

## 5. Pre-Seed KPIs & Readiness Targets (`v2.0` Gate)

| Category | Target Metric |
|---|---|
| **Developer Onboarding** | Clean clone → validated 6-DOF simulation & 3D Studio in **< 10 minutes**. |
| **Kinematics & Planning** | 6-DOF SE(3) IK solve **< 5 ms**; 50 Hz TOPP-RA trajectory planning with 100% deterministic SHA-256 verification. |
| **Reliability & CI** | **0** Ruff/Pyright/TypeScript errors; **100%** green Ubuntu + macOS + clean-wheel CI on every commit to `main`. |
| **Offline Resilience** | **100%** runtime & motion functionality with network completely disconnected. |
| **Hardware Parity** | **≥ 2** physically verified actuator/controller platforms (`XL430`, `STM32/CAN`) executing unchanged simulation app code. |
| **Ecosystem Readiness** | **≥ 15** verified Robot & Working Environment templates with Publisher READMEs and automated smoke validation. |

---

## 6. Risk Register & Mitigation

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| **Scope Creep Before `v1.0` Release** | High | High | Freeze `v1.0` strictly to `P1.1–P1.4`; defer cloud auth and hardware drivers to `v1.5`/`v2.0` milestones. |
| **Cloud Complexity Eroding Local-First Core** | Medium | Critical | Enforce ADR 0002 & ADR 0004: cloud relay lives strictly in opt-in `hiyelx-agent` / `VITE_HIYELX_MODE=cloud`, never inside core `hiyelx.runtime`. |
| **Python / TypeScript Kinematic Drift** | Medium | High | Keep paired unit tests (`test_kinematics_solver.py` + `kinematics-engine.test.ts`) enforcing identical `tool0`, axes, and IK metrics on every PR. |
| **Physics Dependency Bloat (MuJoCo/Pinocchio)** | Medium | Medium | Keep heavy native solvers strictly behind optional extras (`hiyelx[mujoco]`, `hiyelx[pybullet]`, `hiyelx[kinematics]`) with zero-dep pure-Python defaults. |
| **Unverified Hardware Safety Assumptions** | Low | Critical | Keep `-m hardware` explicit opt-in consent gates, independent physical power-cutoff instructions, and honest safety disclaimers in `SECURITY.md` and `PRESEED.md`. |
