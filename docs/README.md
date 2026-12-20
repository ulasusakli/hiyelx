# HIYELX Documentation

Official technical documentation for **HIYELX `v1.4.0`** — the local-first robotics IDE, deterministic HAL runtime, dual simulation stack (`HIYELX Pulse` & `HIYELX Forge`), and Physical-AI safety pipeline (`PolicyShield` + LeRobot `v2.1`).

---

## 1. Getting Started

- [**10-Minute Quickstart (`quickstart.md`)**](quickstart.md) — Install via `uv`, scaffold a 6-DOF robot, drive it from Python with `HiyelxProgram` or `Machine`, audit `PolicyShield`, run headless 500 Hz `HIYELX Forge` CI + LeRobot `v2.1` export, and launch HIYELX Studio.
- [**HIYELX Python Coding Standard (`development/coding-standard.md`)**](development/coding-standard.md) — Official application lifecycle (`HiyelxProgram`, `RobotCell`), spatial primitives (`Pose3D`, `Pose2D`, `JointPose`, `Workpiece`), smooth industrial speed profiles (`MotionSpeed`), Saved Poses, and deterministic testing.
- [**CLI & `hiyelx.Machine` Python SDK Reference (`development/cli-and-python-sdk.md`)**](development/cli-and-python-sdk.md) — Complete developer reference for `Machine` (`Arm`, `Gripper`, `Motion`, `Camera`, `Imu`, `Base`, `World`, `Poses`), `hiyelx connect`, and all `hiyelx` CLI commands.

## 2. System & Module Architecture

- [**9-Module Architecture Reference (`architecture/preseed-modules.md`)**](architecture/preseed-modules.md) — Module boundaries, Python/TypeScript package ownership, public entrypoints, 5 `@hiyelx Verified` flagship platforms, and maturity matrix.
- [**System Architecture & Security Boundary (`architecture/system-architecture.md`)**](architecture/system-architecture.md) — Runtime kernel, Kahn DAG lifecycle, HAL isolation, `ComponentFrame` schemas, `LiveMachineControlStore`, `history.sqlite3`, and `127.0.0.1` capability-token security.
- [**Frame-Aware Motion, `HIYELX Forge` & Physical-AI (`architecture/motion-and-simulation.md`)**](architecture/motion-and-simulation.md) — Right-handed `FrameTree`, 6-stage `HiyelxMotionService`, `MultiLimbKinematics`, `HIYELX Pulse` vs. `HIYELX Forge` (500 Hz MuJoCo), `HIYELX Praxis (SI)`, `PolicyShield`, and LeRobot `v2.1`.
- [**HIYELX Studio & Workspace Model (`architecture/studio-and-workspace.md`)**](architecture/studio-and-workspace.md) — `Workspace → Location (Team) → Machine` hierarchy, 4-section workflow (`Configure · Connect · Operate · Observe`), and `studio-app/` package map.

## 3. Drivers, Packaging & Hardware

- [**External Motor Driver SDK (`development/driver-sdk.md`)**](development/driver-sdk.md) — Scaffold, implement, register, and compliance-test external HAL motor drivers without modifying HIYELX core.
- [**DYNAMIXEL XL430-W250-T Reference Driver (`hardware/dynamixel-xl430.md`)**](hardware/dynamixel-xl430.md) — Protocol 2.0 TTL reference driver (`hiyelx[dynamixel]`), `CalibratedMotor` integration, and opt-in physical bench safety rules (`pytest -m hardware`).
- [**Isolated Wheel Verification (`development/clean-install-and-demo.md`)**](development/clean-install-and-demo.md) — Non-editable wheel build, source-tree isolation, Unix-socket session control, and SQLite WAL persistence checks.

## 4. Roadmap, Governance & Decisions

- [**Pre-Seed Operating Charter (`../PRESEED.md`)**](../PRESEED.md) — Executive thesis, current milestone position, and non-negotiable engineering invariants.
- [**Engineering Roadmap (`ROADMAP.md`)**](ROADMAP.md) & [**Project Plan (`PROJECT_PLAN.md`)**](PROJECT_PLAN.md) — Phased milestones (`v1.0` → `v1.4.0` → `v1.5` → `v2.0`), Work Breakdown Structure, exit gates, and risk controls.
- [**Architecture Decision Records (`decisions/README.md`)**](decisions/README.md) — Accepted architectural decisions (`ADR 0001` through `ADR 0008`).
