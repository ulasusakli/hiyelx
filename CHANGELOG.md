# Changelog

All notable changes to **HIYELX** are documented here.
The repository follows semantic milestone staging toward the `v1.0` public release, `v1.5` hardware deployment, and `v2.0` Pre-Seed platform target.

---

## [v1.0.0] — 2026-12-05 (Local-First RDE, HIYELX Forge & PolicyShield Core)

### Physics, Robotics CI/CD & Real-to-Sim
- **`HIYELX Forge` Rigid-Body Physics (`src/hiyelx/simulation/forge/`):** Optional 500 Hz sub-stepped MuJoCo engine strictly behind the HAL (`hiyelx[mujoco]`), featuring 1:1 URDF & moving-conveyor MJCF compilation, `Computed Torque` / `PID + G(q)` / `Impedance` control laws, 6-axis Wrist F/T sensor, `condim="4"` compliant grasping, physical `safe_stop()` braking telemetry, and live loopback RPC (`POST /api/v1/simulation/forge`).
- **Headless Robotics CI/CD (`hiyelx verify`):** Multi-seed Domain Randomization verification (`mass`, `friction`, `damping`, body pose perturbations, sensor noise), signed `--plan` trajectory gating, deterministic synthetic episode generation (`hiyelx.synthetic_dataset.v2`), and direct `--lerobot-out` export.
- **Real-to-Sim Loop (`Observe ↔ HIYELX Forge`):** One-click `Replay in Forge` handoff from recorded `history.sqlite3` fault frames in `Observe` into `Simulate` for live physics reproduction, plus 5-seed DR CI and Synthetic Data cards.

### Physical-AI `PolicyShield` & LeRobot `v2.1` Data Pipeline
- **Fail-Closed `PolicyShield` & 50 Hz `PolicyRunner` (`src/hiyelx/policy/`):** Vendor-neutral `PolicyProtocol` guarded by deterministic joint limit, velocity/acceleration, 3D collision clearance (`CollisionChecker` + `WorldState`), floor bound, singularity, torque saturation, and `NaN`/`Inf` checks across `HIYELX Pulse`, `HIYELX Forge`, and live `RuntimeManager`.
- **Zero-Dependency LeRobot `v2.1` Pipeline:** `LeRobotDatasetRecorder`, `export_synthetic_bundle_to_lerobot`, and fail-closed `validate_lerobot_dataset` emitting `meta/info.json`, `tasks.jsonl`, `episodes.jsonl`, `stats.json`, and `data/chunk-000/*.jsonl` (plus automatic `.parquet` when optional `pyarrow` is installed).
- **CLI & Studio Policy Gate:** Added `hiyelx policy test`, `hiyelx dataset validate`, `POST /api/v1/policy/shield`, and Studio's interactive `PolicyShield Gate` + `LeRobot v2.1` export.

### Motion Studio & Repository Hygiene
- **3-Pane 6-DOF Motion Studio:** Clean English CAD layout, 6-DOF SE(3) RPY IK, Tool (TCP) frame & Approach step, Named Poses, 3D Ghost target, Risk/Speed trajectory colors, and Python `HiyelxMotionService` HTTP bridge (`POST /api/v1/motion/plan`).
- **Source & Docs Purification:** Removed 8 orphaned legacy Studio TSX views (`-5,413` lines of dead code) and consolidated project plans, architecture docs, and ADRs (`0001`–`0006`) to match `v1.0` reality.

---

## [v0.8] — 2026-11-28 (Pre-Seed Engineering Baseline)

### Core Runtime, Kinematics & Studio Foundation
- **Deterministic Runtime & HAL:** Resource Core, vendor-neutral `Motor` API, Kahn DAG startup/rollback/reverse shutdown, loopback gRPC boundary (`proto/hiyelx/v1`), RB-1 deadlines, RB-2 ordered `safe_stop()`, private Unix-socket owner, and SQLite WAL `history.sqlite3`.
- **Configuration v2 & Multi-Part v3:** Fail-closed `robot.yaml` (`v2`) and Multi-Part `hiyelx.yaml` (`v3`) with Parts, Fragments, Services, Triggers, Jobs, Maintenance Windows, and `hiyelx deploy` provisioning plans.
- **6-Stage Hybrid Motion Pipeline (`hiyelx.motion`):** `FrameTree`, `WorldState`, `HIYELXSolver`, `BiRRT-Connect`, `CHOMP`, 50 Hz `TOPP-RA`, SHA-256 `MotionPlanSnapshot`, `RuntimeMotionExecutor`, and 2D Hybrid A* `plan_on_map`.
- **External Driver SDK:** `hiyelx scaffold motor-driver`, `ModelRegistry`, software compliance harness, and DYNAMIXEL XL430-W250-T reference driver.
- **HIYELX Studio:** Unified `Workspace → Location (Team) → Machine` hierarchy, 3-mode `Configure` (`Connection · Builder · Code`), Working Environment, CAD WebGL2 3D Stage, and loopback SSE Monitor/Diagnostics/Replay.
