# Motion Planning, `HIYELX Forge` & Physical-AI Simulation Architecture

HIYELX separates **kinematic planning** (`Motion`), **rigid-body physics verification** (`Simulate · HIYELX Forge`), and **runtime policy gating** (`PolicyShield`), while binding trajectories with SHA-256 signed `MotionPlanSnapshot` contracts.

---

## 1. Six-Stage Hybrid Motion Pipeline (`hiyelx.motion`)

Every `HiyelxMotionService.plan_move()` and `plan_sequence()` call (including Studio's `POST /api/v1/motion/plan` RPC bridge) executes six deterministic, fail-closed stages:

| Stage | Module | Responsibility |
|---|---|---|
| **1. FrameTree & WorldState** | `frames.py`, `contracts.py` | Cycle-checked world-rooted `FrameTree` and stateless `WorldState` (spheres, rotated OBBs, gripped `AttachedGeometry`) with SHA-256 digest. |
| **2. Constrained SE(3) IK** | `hiyelx.kinematics.HIYELXSolver` | Multi-seed 6-DOF DLS IK with RPY orientation lock, Tool (TCP) frame offsets, URDF `flange_to_tool0`, manipulability $\mu$, condition number $\kappa$, and collision checks. |
| **3. Hybrid C-Space Search** | `planners.py` | Fast-path Cartesian/joint interpolation → falls back to seeded `BiRRT-Connect` with timeout guard. |
| **4. Shortcut & CHOMP** | `planners.py` | Greedy continuous-edge shortcutting + CHOMP smoothness and obstacle-clearance gradient smoothing. |
| **5. Time Parameterization** | `trajectory.py` | Two-pass **TOPP-RA** in $(s, \dot{s}^2)$ phase space (plus S-Curve, Smooth, Trapezoidal) sampled at exact **50 Hz (`dt = 0.02 s`)**. |
| **6. Signed Snapshot & Gate** | `service.py`, `executor.py` | Evaluates Pre-Flight gates, signs an immutable SHA-256 `MotionPlanSnapshot`, and executes via `RuntimeMotionExecutor` with immediate `safe_stop()` on tracking or torque breaches. |

Differential-drive rovers share the same façade via `plan_on_map(grid, start, goal)` backed by 2D **Hybrid A*** (`navigation.py`).

---

## 2. Dual Physics Architecture (`HIYELX Pulse` vs. `HIYELX Forge`)

| Capability | `HIYELX Pulse` (`kinematic`, built-in) | **`HIYELX Forge`** (`mujoco`, optional `hiyelx[mujoco]`) |
|---|---|---|
| **Role** | Zero-dependency instant design, IK & Motion planning | Authoritative 3D rigid-body verification, contact, grasping & CI |
| **Integrator** | 50 Hz deterministic kinematics | **500 Hz** fixed sub-stepping (`implicitfast`) behind HAL |
| **Geometry** | `KinematicChain` / URDF | **1:1 URDF & Working Environment → MJCF** (links, obstacles, moving conveyors) |
| **Control Laws** | Ideal trajectory tracking | **Computed Torque** ($M(q)\ddot{q}_d + C + G$), **PID + G(q)**, **Compliant Impedance** |
| **Contacts & Sensors** | Clearance checks & ideal range/IMU | **`condim="4"` compliant grasping**, Coulomb conveyor traction, **6-axis Wrist F/T**, seeded sensor noise, physical braking report (`stopping_time_ms`, `overshoot_rad`) |
| **CI & Data Flywheel** | `hiyelx motion benchmark` | **`hiyelx verify`** Domain Randomization CI, synthetic episodes (`hiyelx.synthetic_dataset.v2`), **LeRobot `v2.1`** export |

---

## 3. Robotics CI/CD, Real-to-Sim & `PolicyShield`

- **Headless CI Gate (`hiyelx verify`):** Runs multi-seed Domain Randomization (`mass ±%`, `friction ±%`, `damping ±%`, body pose jitter, sensor noise) over a default or signed `--plan` trajectory, fails closed (exit `1`) if pass rate `< --min-pass-rate`, and optionally exports `--export-episodes` and/or `--lerobot-out` datasets.
- **Real-to-Sim Loop (`Observe → Forge`):** Recorded `history.sqlite3` fault frames in Studio's `Observe` timeline include a one-click **`Replay in Forge`** action that hands off a typed `RealToSimHandoff` into `Simulate` with `HIYELX Forge` selected for live fault reproduction.
- **`PolicyShield` & LeRobot `v2.1` (`hiyelx.policy`):** Guards any `PolicyProtocol` chunk before actuator dispatch across Pulse, Forge, and `RuntimeManager` (`allow` / `clipped` / fail-closed `safe_stop`), records synchronized 50 Hz episodes with `shield.verdict_code`, and validates datasets via `hiyelx dataset validate`.

```bash
uv run hiyelx motion plan my-arm/hiyelx.yaml --profile toppra --seed 42 --out plan.json
uv run hiyelx verify my-arm --plan plan.json --seeds 5 --lerobot-out ./lerobot_ds --json
uv run hiyelx dataset validate ./lerobot_ds --json
uv run hiyelx policy test my-arm --scenario collision_block --json
```

> **Brand Invariant:** Even when a machine's HAL configuration comes from a community or OEM template, all Motion and 3D Simulation digital twins render strictly under **HIYELX Robotics** branding.
