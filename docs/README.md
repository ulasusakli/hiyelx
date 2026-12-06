# HIYELX Documentation

Authoritative, minimal documentation for **HIYELX (`v1.1` on `v1.0.0`)** and the **`v1.0` → `v2.0`** delivery plan.

## Start Here

- [**Quickstart (10 Minutes)**](quickstart.md) — Install, scaffold a 6-DOF robot, audit `PolicyShield`, run headless Forge CI + LeRobot `v2.1` export, and open HIYELX Studio.
- [**Project Plan (`v1.0` → `v2.0`)**](PROJECT_PLAN.md) — Verified `v1.0` inventory, WBS (`v1.0` / `v1.5` / `v2.0`), exit gates, and risk register.
- [**Roadmap (`v1.0` → `v2.0`)**](ROADMAP.md) — High-level milestone overview and invariants.

## Architecture (`v1.0` Contract)

- [**System Architecture**](architecture/system-architecture.md) — Core runtime, Kahn DAG, HAL, Config v2/v3, `PolicyShield` + LeRobot `v2.1`, gRPC, `history.sqlite3`, and `127.0.0.1` security contract.
- [**Motion, HIYELX Forge & Simulation**](architecture/motion-and-simulation.md) — `HIYELXSolver` (SE(3) + `tool0`), 6-stage `HiyelxMotionService`, `HIYELX Pulse` vs. `HIYELX Forge` (500 Hz MuJoCo), `hiyelx verify` CI/CD, and Real-to-Sim.
- [**Studio & Workspace Architecture**](architecture/studio-and-workspace.md) — `Workspace → Location (Team) → Machine` hierarchy, 3-mode `Configure`, 3-pane `Motion`, 3-tab `Simulate`, and `studio-app/` package map.

## Architecture Decision Records (ADRs)

- [**ADR Index**](decisions/README.md)
  - [`0001` — Runtime Stack & Hardware Abstraction Layer](decisions/0001-runtime-and-hal-architecture.md)
  - [`0002` — Local-First Studio & Loopback Security Boundary](decisions/0002-studio-local-first-and-security-boundary.md)
  - [`0003` — Branded Kinematics, 6-Stage Motion & URDF SE(3) 3D Stage](decisions/0003-kinematics-motion-and-3d-simulation.md)
  - [`0004` — 3-Tier Workspace Hierarchy & Multi-Part Config v3](decisions/0004-workspace-hierarchy-and-config-v3.md)
  - [`0005` — HIYELX Forge — Local-First Rigid-Body Physics Behind HAL](decisions/0005-hiyelx-forge-mujoco-physics.md)
  - [`0006` — Fail-Closed `PolicyShield` & Zero-Dependency LeRobot `v2.1` Pipeline](decisions/0006-policy-shield-and-lerobot-pipeline.md)

## Development & Hardware

- [**External Driver SDK & Porting Guide**](development/driver-sdk.md) — Build, register, and test external motor drivers without modifying HIYELX core.
- [**Clean Installed-Wheel Verification**](development/clean-install-and-demo.md) — Non-editable wheel packaging and local runtime verification runbook.
- [**DYNAMIXEL XL430-W250-T Reference Driver**](hardware/dynamixel-xl430.md) — Opt-in physical reference driver contract and bench safety boundary.
