# HIYELX Documentation

Official technical documentation for **HIYELX** (`v1.4.0` baseline · **`v2.0.0` Pre-Seed GA** track) — the local-first Open Robotics Runtime, Sim-to-Real verification engine (`HIYELX Pulse` & `HIYELX Forge`), fail-closed policy safety stack (`HIYELX Shield` + `LeRobot v2.1`), and 3D Studio workbench.

---

## 1. Getting Started

- [**10-Minute Quickstart (`quickstart.md`)**](quickstart.md) — Probe local CPU/GPU readiness (`hiyelx probe`), launch a verified robot in one command (`hiyelx run so-101`), drive it from Python with `HiyelxProgram` or `Machine`, audit `HIYELX Shield`, run headless 500 Hz `HIYELX Forge` CI + LeRobot `v2.1` export, and open HIYELX Studio.
- [**HIYELX Python Coding Standard (`development/coding-standard.md`)**](development/coding-standard.md) — Official application lifecycle (`HiyelxProgram`, `RobotCell`), spatial primitives (`Pose3D`, `Pose2D`, `JointPose`, `Workpiece`), smooth industrial speed profiles (`MotionSpeed`), Saved Poses, and deterministic testing.
- [**CLI & `hiyelx.Machine` Python SDK Reference (`development/cli-and-python-sdk.md`)**](development/cli-and-python-sdk.md) — Complete developer reference for `Machine` (`Arm`, `Gripper`, `Motion`, `Camera`, `Imu`, `Base`, `World`, `Poses`), `hiyelx probe`, `hiyelx run`, `hiyelx connect`, and all `hiyelx` CLI commands.

## 2. System & Module Architecture

- [**Product Family & 7-Module Runtime Catalog (`architecture/preseed-modules.md`)**](architecture/preseed-modules.md) — 4-Product Family (`Runtime`, `Studio`, `Hub`, `Cloud [v3.0]`), 7 Runtime modules (`Kernel`, `Bridge`, `Shield`, `Motion`, `Pulse & Forge`, `Cortex`, `Ledger`), Python/TypeScript ownership, and maturity matrix.
- [**System Architecture & Security Boundary (`architecture/system-architecture.md`)**](architecture/system-architecture.md) — Layered architecture, Kahn DAG lifecycle, HAL isolation, `ComponentFrame` schemas, `LiveMachineControlStore`, `history.sqlite3`, and `127.0.0.1` capability-token security.
- [**Motion, `HIYELX Forge` & Physical-AI (`architecture/motion-and-simulation.md`)**](architecture/motion-and-simulation.md) — Right-handed `FrameTree`, 6-stage `HIYELX Motion`, `MultiLimbKinematics`, `HIYELX Pulse` vs. `HIYELX Forge` (500 Hz MuJoCo), `HIYELX Praxis`, `HIYELX Shield`, and `LeRobot v2.1`.
- [**HIYELX Studio & Workspace Model (`architecture/studio-and-workspace.md`)**](architecture/studio-and-workspace.md) — `Workspace → Location (Team) → Machine` hierarchy, 4-section workflow (`Configure · Connect · Operate · Observe`), wheel-bundled web console, and `studio-app/` package map.

## 3. Drivers, Packaging & Hardware

- [**External Motor Driver SDK (`development/driver-sdk.md`)**](development/driver-sdk.md) — Scaffold, implement, register, and compliance-test external `HIYELX Bridge` HAL drivers without modifying HIYELX core.
- [**DYNAMIXEL XL430-W250-T Reference Driver (`hardware/dynamixel-xl430.md`)**](hardware/dynamixel-xl430.md) — Protocol 2.0 TTL reference driver (`hiyelx[dynamixel]`), `CalibratedMotor` integration, and opt-in physical bench safety rules (`pytest -m hardware`).
- [**Wheel Packaging & Clean-Install Verification (`development/clean-install-and-demo.md`)**](development/clean-install-and-demo.md) — Non-editable wheel builds, Studio web bundling (`scripts/bundle_studio_web.py`), source-tree isolation, Unix-socket session control, and SQLite WAL persistence checks.

## 4. Roadmap, Governance & Decisions

- [**Pre-Seed Operating Charter (`../PRESEED.md`)**](../PRESEED.md) — Executive thesis, 4-Product Family, non-negotiable engineering invariants, and quality gates.
- [**`v2.0.0` Roadmap & Master WBS (`ROADMAP.md`)**](ROADMAP.md) — Single source of truth for `v1.4.0 → v2.0.0` Pre-Seed GA milestones, detailed WBS, exit gates, `v3.0.0` out-of-scope boundaries, and risk controls.
- [**Architecture Decision Records (`decisions/README.md`)**](decisions/README.md) — Accepted architectural decisions (`ADR 0001` through `ADR 0009`).
