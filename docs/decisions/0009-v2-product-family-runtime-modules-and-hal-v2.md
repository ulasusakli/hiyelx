# ADR 0009: HIYELX v2.0 Product Family, 7-Module Runtime Architecture & HAL v2 Boundary

- **Status:** Accepted
- **Date:** 2026-12-26
- **Scope:** Product Family Taxonomy, `HIYELX Runtime` (`v2.0.0` Pre-Seed GA), `HIYELX Hub`, `HAL v2`, `CommandArbitrator`, `physics_profile.yaml`, `hiyelx probe`

---

## Context

HIYELX completed its `v1.4.0` local-first software baseline across ~122K LOC and 1,151 automated tests. Entering the Pre-Seed General Availability milestone (**`v2.0.0`**), three strategic and architectural gaps must be resolved cleanly before scaling physical deployments and community adoption:

1. **Product & Module Naming Clarity:** Early discussions used overlapping names (`HIYELX SI`, `Cortex`, numbered modules 1–9, generic `LibraryProvider`). Developers, integrators, and investors need a crisp, non-overlapping product family where HIYELX is unmistakably positioned as a **hardware-agnostic Open Robotics Runtime & Sim-to-Real platform** — not a robot hardware manufacturer or frontier VLA model lab.
2. **Pre-Seed Scope Discipline (`v2.0.0` vs. `v3.0`):** Attempting to ship multi-tenant Cloud fleet infrastructure, 1,024-env GPU Warp/Newton physics, and Rust/C++ EtherCAT hard-RT before proving zero-friction installation (`uvx hiyelx`), real open-source robot twins (`SO-101`, `UR5e`), and energized physical Sim-to-Real parity would dilute Pre-Seed execution.
3. **Runtime Contract Gaps Identified in `v1.4.0`:**
   - `MotorCommand` currently exposes velocity-only actuation; real manipulators and learned policies require unified SI `position`, `velocity`, `torque`, and `impedance` commands plus multi-actuator `SyncRead`/`SyncWrite` bus support.
   - `RuntimeMotionExecutor`, `PolicyRunner`, and Studio manual jog require a single lease-based `CommandArbitrator` and drift-compensated `50 Hz / 100 Hz` monotonic loop pacing.
   - `HIYELX Forge` requires a declarative `physics_profile.yaml` (actuator torque-speed/damping/backlash, bus latency, sensor noise) and local GPU offscreen RGB-D camera parity to prove measurable Sim-to-Real fidelity (`hiyelx hil-compare`).

---

## Decision

### 1. Canonical 4-Product Family

HIYELX organizes all user-facing capabilities into four clearly bounded products sharing one developer surface (**HIYELX SDK & CLI**: `uvx hiyelx`, `HiyelxProgram`, `hiyelx.Machine`):

| Product | Responsibility | Target Release |
|---|---|---|
| **HIYELX Runtime** | Local-first deterministic execution authority, HAL, motion, simulation, policy execution, and fail-closed safety kernel. | **`v2.0.0` (Pre-Seed GA)** |
| **HIYELX Studio** | Local-first (`127.0.0.1`) 3D RDE, `HIYELX Praxis` spatial intent-to-Python workbench, live IDE stream, and `Replay in Forge` — bundled directly into the Python wheel for zero-friction startup. | **`v2.0.0` (Pre-Seed GA)** |
| **HIYELX Hub** | Open Robotics registry of calibrated digital twins (`community/lerobot/so-101`, `community/universal-robots/ur5e`) and verified HAL drivers (`hiyelx pull`). | **`v2.0.0` (Pre-Seed GA)** |
| **HIYELX Cloud** | Opt-in, self-hostable (on-prem/VPC) multi-team RBAC, cloud GPU DR CI, mTLS fleet rollout, and compliance audit archive. | **`v3.0.0` (Seed Target)** |

Spatial Intelligence (`SI`) capabilities remain integrated across the platform rather than marketed as a competing frontier model lab: **`HIYELX Shield`** (policy safety gate), **`HIYELX Cortex`** (model-agnostic policy execution), and **`HIYELX Praxis`** (Studio spatial intent-to-Python + MCP).

### 2. Seven Named Core Modules Inside `HIYELX Runtime`

| Module | Package Ownership | Boundary & Responsibility |
|---|---|---|
| **HIYELX Kernel** | `hiyelx.runtime`, `hiyelx.resources`, `hiyelx.config`, `hiyelx.probe` | Kahn DAG lifecycle, `50/100 Hz` monotonic loop scheduler, watchdog, `robot.yaml` (v2) / `hiyelx.yaml` (v3), `hiyelx probe`, and Linux edge `systemd` supervision. |
| **HIYELX Bridge** | `hiyelx.core`, `hiyelx.components`, `hiyelx.drivers`, `hiyelx.sdk`, `hiyelx.models`, `hiyelx.acceptance` | HAL v2 SI contracts (`Motor` Pos/Vel/Torque/Impedance + Sync bus, `Arm`, `Gripper`, `MobileBase`, `Camera`, `Imu`, `ForceTorque`), `CalibratedMotor`, `bind_to`, External Driver SDK, and opt-in drivers (`hiyelx[feetech]`, `hiyelx[dynamixel]`, `hiyelx[camera]`). |
| **HIYELX Shield** | `hiyelx.policy.shield`, `hiyelx.runtime.arbitrator` *(v2.0)* | Lease-based `CommandArbitrator` (`Hardware E-Stop > Watchdog > PolicyShield > Active Lease`), 11-rule fail-closed `PolicyShield`, and reverse-DAG `safe_stop()`. |
| **HIYELX Motion** | `hiyelx.motion`, `hiyelx.kinematics` | Right-handed `FrameTree`, `HIYELXSolver`, `MultiLimbKinematics`, 6-stage `BiRRT-Connect → CHOMP → 50 Hz TOPP-RA → SHA-256 MotionPlanSnapshot`, 2D `Hybrid A*`, and bumpless Classical ↔ Policy handoff. |
| **HIYELX Pulse & Forge** | `hiyelx.simulation`, `hiyelx.simulation.forge` | `Pulse` (50 Hz zero-dep kinematic twin) and `Forge` (500 Hz MuJoCo rigid-body physics, `physics_profile.yaml` actuator/latency/noise model, GPU offscreen RGB-D camera, `hiyelx verify` DR CI, and `hiyelx hil-compare` Real-to-Sim RMSE). |
| **HIYELX Cortex** | `hiyelx.policy` (`contracts.py`, `runner.py`, `adapters/`) | Model-agnostic 50 Hz policy execution (`hiyelx[onnx]` local ONNX/TRT + `RemotePolicyClient` for `lerobot-policy-server` / ACT / SmolVLA / FLUX 3 Action) gated strictly through `HIYELX Shield`. |
| **HIYELX Ledger** | `hiyelx.runtime.history`, `hiyelx.policy.lerobot`, `hiyelx.rpc`, `hiyelx.studio.host`, `hiyelx.mcp` *(v2.0)* | Durable SQLite WAL `history.sqlite3` audit store, zero-dependency `LeRobot v2.1` dataset recorder, versioned loopback gRPC (`proto/hiyelx/v1`), 256-bit capability HTTP/SSE, and `hiyelx mcp`. |

### 3. Explicit `v2.0.0` Pre-Seed vs. `v3.0.0` Seed Scope Cut

- **In Scope for `v2.0.0` (Pre-Seed GA):** Single-command wheel distribution (`uvx hiyelx`), `hiyelx probe`, 2 verified open-source Hub twins (`SO-101` + `UR5e`) with `physics_profile.yaml`, HAL v2 + `CommandArbitrator` + 50 Hz loop, `Feetech STS3215` / `DYNAMIXEL Sync` / `USB Camera` / `Serial IMU` drivers, Forge GPU offscreen camera, `ONNX` + `LeRobot` policy adapters behind `HIYELX Shield`, `hiyelx mcp`, and energized physical bench validation (`hiyelx hil-compare`).
- **Deferred to `v3.0.0` (Seed):** Live `HIYELX Cloud` backend (OIDC/RBAC/mTLS Fleet Relay), 1,024-env GPU parallel `MuJoCo Warp / Newton` physics & soft bodies, Rust/C++ `EtherCAT / CANopen` 1 kHz hard-RT bridge, and full `ROS 2` HAL bridge ecosystem.

---

## Consequences

- **Positive:** Unifies branding, docs, CLI, and Python packages under one coherent taxonomy; enables zero-friction installation without `git clone`/`pnpm`; establishes a bounded, provable 12-week path to energized Sim-to-Real `v2.0.0` GA.
- **Trade-offs:** Keeping `studio-app` web build assets optional in source control (`src/hiyelx/studio/web_dist/` gitignored, populated during wheel release via `scripts/bundle_studio_web.py`) requires explicit release automation while keeping the repository lightweight and preserving existing fallback-asset security tests.
- **Safety Boundary Preserved:** `HIYELX Shield` and `HIYELX Kernel` remain a deterministic best-effort software engineering baseline — not certified functional safety (ISO 13849 / IEC 61508).
