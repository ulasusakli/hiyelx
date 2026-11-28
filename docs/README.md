# HIYELX Documentation

Clean, minimal documentation for the **HIYELX v1.0 architecture** and the **Pre-Seed (`v0.8` → `v2.0`) delivery plan**.

## Start Here

- [**Quickstart (10 Minutes)**](quickstart.md) — Install, scaffold a 6-DOF simulated robot, plan a 50 Hz trajectory, inject a fault, and open HIYELX Studio.
- [**Project Plan (`v0.8` → `v2.0`)**](PROJECT_PLAN.md) — Founder project management framework, phase breakdown, WBS, exit gates, KPIs, and risk register.
- [**Roadmap (`v0.8` → `v2.0`)**](ROADMAP.md) — Milestone overview from the current `v0.8` baseline through `v1.0`, `v1.5`, and Pre-Seed `v2.0`.

## Architecture (`v1.0` Contract)

- [**System Architecture**](architecture/system-architecture.md) — Runtime core, Kahn DAG lifecycle, HAL, Config v2/v3, gRPC boundary, `history.sqlite3`, and `127.0.0.1` security contract.
- [**Motion Planning & 3D Simulation**](architecture/motion-and-simulation.md) — `HIYELXSolver` (SE(3) + `tool0`), 6-stage `HiyelxMotionService` (TOPP-RA / BiRRT-Connect / CHOMP), CAD-grade URDF WebGL2 stage, physics backends, and fault injection.
- [**Studio & Workspace Architecture**](architecture/studio-and-workspace.md) — `Workspace → Location (Team) → Machine` model, 3-mode right-rail Configure, Official/Community Templates & Favorites, and per-machine Working Environment.

## Architecture Decision Records (ADRs)

- [**ADR Index**](decisions/README.md)
  - [`0001` — Runtime Stack & Hardware Abstraction Layer](decisions/0001-runtime-and-hal-architecture.md)
  - [`0002` — Local-First Studio & Loopback Security Boundary](decisions/0002-studio-local-first-and-security-boundary.md)
  - [`0003` — Branded Kinematics, 6-Stage Motion & URDF SE(3) 3D Stage](decisions/0003-kinematics-motion-and-3d-simulation.md)
  - [`0004` — 3-Tier Workspace Hierarchy & Multi-Part Config v3](decisions/0004-workspace-hierarchy-and-config-v3.md)

## Development & Hardware

- [**External Driver SDK & Porting Guide**](development/driver-sdk.md) — Build, register, and test external motor drivers without modifying HIYELX core.
- [**Clean Installed-Wheel Verification**](development/clean-install-and-demo.md) — Non-editable wheel packaging and local runtime verification runbook.
- [**DYNAMIXEL XL430-W250-T Reference Driver**](hardware/dynamixel-xl430.md) — Opt-in physical reference driver contract and bench safety boundary.
