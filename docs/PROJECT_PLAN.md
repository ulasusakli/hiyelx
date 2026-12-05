# HIYELX Project Plan (`v1.0` → `v2.0`)

**Document Owner:** Founder Account (`HIYELX`)  
**Current Stage:** **`v1.0` Ready** — Public Local-First RDE + `HIYELX Forge` + `PolicyShield` Core Complete  
**Next Milestone:** **`v1.5`** — Real Hardware Acceptance & Linux Edge Deployment  
**Target Platform Milestone:** **`v2.0`** — Pre-Seed Multi-Team Platform & Physical-AI Runtime

---

## 1. Executive Charter

HIYELX is a **local-first, simulation-first Robotics Development Environment (RDE) and deterministic runtime** built around one thesis:

> **Change the hardware, not the application.**

With the `v1.0` local-first foundation verified (`971` Python tests, `72` Studio tests, `0` Ruff/Pyright/TypeScript errors, clean zero-bloat wheel install), this plan tracks the exact verified inventory and governs execution through `v1.5` (physical bench hardware) and `v2.0` (opt-in Pre-Seed platform).

### Non-Negotiable Invariants
1. **Local-First Forever:** `hiyelx` runtime, Motion Service, `HIYELX Forge`, `PolicyShield`, and `history.sqlite3` operate 100% offline with zero required cloud account or control plane.
2. **HAL & Brand Isolation:** Third-party physics (`mujoco`, `pybullet`) and hardware drivers live strictly behind HAL adapters; core installs remain lightweight.
3. **Single Execution Authority:** Studio plans, simulates, and observes; Runtime owns hardware locks and `safe_stop()`.
4. **Honest Engineering Boundaries:** Software `safe_stop()` and `PolicyShield` are deterministic best-effort engineering baselines (not certified ISO 13849 / IEC 61508 safety), and physical acceptance is never inferred from simulation.

---

## 2. Verified `v1.0` Delivery Inventory

| Domain | Verified Capabilities | Status |
|---|---|---|
| **Core Runtime & HAL** | Resource lifecycle, vendor-neutral `Motor` API, Kahn DAG startup/rollback/shutdown, loopback gRPC (`proto/hiyelx/v1`), RB-1 deadlines, RB-2 ordered `safe_stop()`, private Unix-socket owner, SQLite WAL `history.sqlite3` | **Done** |
| **Config & Driver SDK** | `robot.yaml` (v2) + Multi-Part `hiyelx.yaml` (v3: Parts, Fragments, Services, Triggers, Jobs, Maintenance Window, `hiyelx-defaults.json`), `hiyelx scaffold motor-driver`, compliance harness, DYNAMIXEL XL430 software driver | **Done** |
| **Kinematics & 6-Stage Motion** | `HIYELXSolver` (SE(3) 6-DOF DLS IK + URDF `tool0`), `HiyelxMotionService` (`FrameTree`, `WorldState`, `BiRRT-Connect`, `CHOMP`, 50 Hz `TOPP-RA`, SHA-256 `MotionPlanSnapshot`), `RuntimeMotionExecutor`, 2D Hybrid A* `plan_on_map`, Studio HTTP bridge (`POST /api/v1/motion/plan`) | **Done** |
| **Dual Physics (`Pulse` + `Forge`)** | **`HIYELX Pulse`** (zero-dep 50 Hz kinematic) + **`HIYELX Forge`** (optional 500 Hz MuJoCo behind HAL: 1:1 URDF & conveyor MJCF compiler, Computed Torque / PID+G(q) / Impedance controllers, 6-axis Wrist F/T, `condim="4"` gripper, physical braking metrics, live `POST /api/v1/simulation/forge` RPC) | **Done** |
| **Robotics CI/CD & Real-to-Sim** | Headless `hiyelx verify` Domain Randomization CI gate (`--plan`, `--seeds`, `--controller`, `--min-pass-rate`, `--export-episodes`, `--lerobot-out`), deterministic synthetic episode generator, Studio `Observe → Replay in Forge` incident reproduction loop | **Done** |
| **Physical-AI `PolicyShield` & Data** | Fail-closed **`PolicyShield`** (joint/vel/accel/collision/floor/singularity/torque/NaN filter), 50 Hz **`PolicyRunner`** (Pulse, Forge & live `RuntimeManager` parity), **LeRobot `v2.1`** recorder/exporter/validator (`hiyelx policy test`, `hiyelx dataset validate`, `POST /api/v1/policy/shield`, Studio `PolicyShield Gate`) | **Done** |
| **HIYELX Studio (Web & Desktop)** | Single TS/React codebase (`local` + `cloud` builds), `Workspace → Location (Team) → Machine`, 3-mode `Configure` (`Connection · Builder · Code`), 3-pane 6-DOF `Motion`, simplified 3-tab `Simulate` (`Run · Physics · Faults`), CAD WebGL2 3D stage, 15–30 Hz SSE Monitor, Diagnostics & `history.sqlite3` Replay | **Done** |

---

## 3. Phased Work Breakdown Structure (WBS)

### Phase 1 — `v1.0` Public Local-First RDE Release

| WBS | Deliverable | Status | Exit Criteria |
|---|---|---|---|
| **P1.1** | **Clean Docs, ADRs (`0001–0006`) & Repo Hygiene** | **Done** | Dead Studio files removed (`-5.4k` lines), concise docs/ADRs synced, zero broken links. |
| **P1.2** | **`HIYELX Forge` Live Rigid-Body Physics & CI (`hiyelx verify`)** | **Done** | 500 Hz MuJoCo behind HAL, 1:1 URDF/conveyor/grasping, Wrist F/T, Computed Torque, 5-seed DR CI & Real-to-Sim verified. |
| **P1.3** | **3-Pane 6-DOF Motion Studio & Python Bridge** | **Done** | 6-DOF SE(3) RPY IK, Tool (TCP) frame, Ghost preview, Risk/Speed trajectory colors, `POST /api/v1/motion/plan` live bridge. |
| **P1.4** | **Public Release Packaging & `v1.0.0` Tag** | **Ready to Tag** | 100% green Ubuntu + macOS + clean-wheel + Studio CI on `main`; cut signed `v1.0.0` GitHub Release. |

---

### Phase 2 — `v1.5` Real Hardware Acceptance & Field Deployment

**Goal:** Prove *"Change the hardware, not the application"* on energized bench hardware and deliver practical Linux edge deployment.

| WBS | Deliverable | Status | Key Scope & Exit Criteria |
|---|---|---|---|
| **P2.1** | **Physical Bench Acceptance (`HCA-HW-1`)** | **Next (Hardware Needed)** | Opt-in bench run (`-m hardware`) of DYNAMIXEL XL430-W250-T (Protocol 2.0) and STM32F4 PWM/CAN bridge with recorded sim-to-real parity demo (`examples/sim_to_real/`). |
| **P2.2** | **Edge Deployment (`hiyelx deploy`)** | **Partial (30%)** | Extend `deploy plan` / `provision-defaults` with real SSH + `systemd` installation, `hiyelx hardware preflight` checks, and verified `safe_stop()` rollback on Linux edge nodes (Raspberry Pi / Jetson / IPC). |
| **P2.3** | **Shareable Motion Routes & Cell Dynamics** | **Partial (65%)** | Export/replay reusable `routes/*.yaml` bundles via `hiyelx motion execute`, multi-conveyor sync, and grasp slip telemetry alerts. |
| **P2.4** | **Reference Sensor HAL Drivers** | **Planned** | Vendor-neutral HAL contracts and reference drivers for USB Camera (frame stream) and Serial IMU (orientation/accel) with software-only compliance tests. |

---

### Phase 3 — `v2.0` Pre-Seed Platform & Opt-In Cloud Control Plane

**Goal:** Deliver multi-user teams, opt-in cloud fleet management, community ecosystem publishing, and production Physical-AI inference while keeping 100% offline robot continuity.

| WBS | Deliverable | Status | Key Scope & Exit Criteria |
|---|---|---|---|
| **P3.1** | **Production Auth (`auth.hiyelx.com`) & Team RBAC** | **Partial (UI Ready)** | OIDC PKCE (Google + Email + SSO), scoped API keys, multi-user invites, and strict Location (= Team) RBAC isolation tests. |
| **P3.2** | **Opt-In Cloud Fleet Relay & Canary Rollout** | **Planned** | mTLS gRPC / WebRTC relay between `app.hiyelx.com` and `hiyelx-agent`, staged canary `hiyelx.yaml` v3 rollouts gated by Maintenance Window, auto-rollback on `safe_stop()`, verified network-cut offline soak test. |
| **P3.3** | **Verified Community Template & Driver Registry** | **Partial (Local Ready)** | `hiyelx registry publish` CLI for Robot/Environment templates (`tpl-*`, `env-tpl-*`) and HAL drivers with automated schema + DAG + Forge CI smoke validation. |
| **P3.4** | **Physical-AI Policy Runtime + `PolicyShield` + LeRobot `v2.1`** | **85% Done (Core Shipped)** | Core `PolicyShield`, 50 Hz `PolicyRunner`, LeRobot `v2.1` pipeline, CLI & Studio Gate are shipped. Remaining 15%: optional **`OnnxPolicyAdapter` (`hiyelx[onnx]`)** executing a real local `.onnx` ACT/Diffusion policy behind `PolicyShield`. |
| **P3.5** | **Selective Rust / C++ Real-Time Bridge** | **Planned** | Isolated native bridge behind HAL for 500 Hz–1 kHz EtherCAT / CANopen servo loops (`< 200 µs` p99 jitter on Linux RT-PREEMPT) with unchanged Python app SDK. |

---

## 4. Quality & Governance Discipline

- **Branch & Milestone Cadence:** Track work against `v1.0`, `v1.5`, and `v2.0` milestones using `.github/ISSUE_TEMPLATE/` and labels (`area:*`, `P0-blocker` / `P1-core` / `P2-polish`).
- **Mandatory Definition of Done:** Bounded scope + happy/failure-path tests + `ruff` (0), `pyright` (0), `pytest` (green), `verify_clean_install.py` (green), Studio `typecheck/test/build/build:cloud` (green).
- **Risk Mitigations:**
  - *Dependency bloat:* Keep `mujoco`, `pybullet`, `pinocchio`, `onnxruntime`, `pyarrow` strictly optional extras; enforce via `verify_clean_install.py`.
  - *Cloud creep:* Enforce ADR `0002` & `0004` — cloud relay stays strictly opt-in outside `hiyelx.runtime`.
  - *Unverified hardware claims:* Enforce `-m hardware` explicit consent gates and honest safety disclaimers in [SECURITY.md](../SECURITY.md) and [PRESEED.md](../PRESEED.md).
