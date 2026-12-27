# Frame-Aware Motion, `HIYELX Forge` & Physical-AI Simulation Architecture

HIYELX unifies **right-handed coordinate frames** (`FrameTree`), **6-stage kinematic & multi-limb planning** (`HiyelxMotionService`), **dual physics engines** (`HIYELX Pulse` & 500 Hz `HIYELX Forge`), **spatial task-to-Python planning** (`HIYELX Praxis`), and **fail-closed policy gating** (`PolicyShield`).

---

## 1. Right-Handed Frame Tree & Frame-Aware 6-Stage Motion (`hiyelx.motion`)

Every component in `robot.yaml` participates in a cycle-checked coordinate tree rooted at `world` (`parent`, millimeter `translation`, Rodrigues `ov_degrees` orientation, and optional `box` / `sphere` / `capsule` collision `geometry`).

When planning via `HiyelxMotionService.plan_move()`, `POST /api/v1/motion/plan`, or `await machine.motion.move_to(x, y, z, frame="gripper-1")`, six deterministic stages execute:

| Stage | Module | Responsibility |
|---|---|---|
| **1. FrameTree & WorldState** | `frames.py`, `contracts.py` | Resolves the kinematic chain up to the requested `target_frame` (e.g. `gripper-1` mounted `+196 mm` on `arm-1`), extracts static `frame.geometry` obstacles into `WorldState`, and computes attached child collision offsets relative to `target_frame` without double-offsetting. |
| **2. Constrained SE(3) & Multi-Limb IK** | `HIYELXSolver`, `MultiLimbKinematics` | Multi-seed 6-DOF DLS IK with RPY lock, `bind_to` calibrated limit merging, manipulability $\mu$, condition number $\kappa$, and whole-tree cross-branch capsule/OBB self-collision checks for bimanual platforms (`Laocoon B8`). |
| **3. Hybrid C-Space Search** | `planners.py` | Fast-path Cartesian/joint interpolation with automatic fallback to seeded `BiRRT-Connect`. |
| **4. Shortcut & CHOMP** | `planners.py` | Continuous-edge shortcutting + CHOMP smoothness and obstacle-clearance gradient optimization. |
| **5. Time Parameterization** | `trajectory.py` | Two-pass **TOPP-RA** in $(s, \dot{s}^2)$ phase space sampled at exact **50 Hz (`dt = 0.02 s`)**. |
| **6. Signed Snapshot & Execution** | `service.py`, `executor.py` | Signs an immutable SHA-256 `MotionPlanSnapshot` and dispatches through `CalibratedMotor` (`RuntimeMotionExecutor`) with immediate `safe_stop()` on fault or limit breach. |

Differential-drive AMRs (`Lagari R2`, `Hera M6`) share the motion façade via `plan_on_map(grid, start, goal)` backed by 2D **Hybrid A*** (`navigation.py`).

---

## 2. Dual Simulation Architecture (`HIYELX Pulse` vs. `HIYELX Forge`)

| Capability | `HIYELX Pulse` (`kinematic`, built-in) | **`HIYELX Forge`** (`mujoco`, optional `hiyelx[mujoco]`) |
|---|---|---|
| **Role** | Zero-dependency instant design, Frame alignment & IK | Authoritative 3D rigid-body contact, grasping, conveyors & CI |
| **Integrator** | 50 Hz deterministic kinematics | **500 Hz** fixed sub-stepping (`implicitfast`) behind HAL |
| **Model Compilation** | `KinematicChain` / `FrameTree` / URDF | **1:1 Branching `RobotDesign` (STL meshes) + Composable `sim.arm`/`sim.gripper` + Static `frame.geometry` + Conveyors → MJCF** |
| **Calibration Parity** | `< 1e-4 rad` logical/hardware parity | `< 1e-4 rad` logical/hardware parity |
| **Control Laws** | Ideal trajectory tracking | **Computed Torque** ($M(q)\ddot{q}_d + C + G$), **PID + G(q)**, **Compliant Impedance** |
| **Contacts & Sensors** | Analytic clearance & ideal range/IMU | **`condim="4"` compliant grasping**, Coulomb conveyor traction, **6-axis Wrist F/T**, physical braking telemetry |
| **CI & Data Flywheel** | `hiyelx motion benchmark` | **`hiyelx verify`** Domain Randomization CI, synthetic episodes, **LeRobot `v2.1`** export |

---

## 3. `HIYELX Shield`, `HIYELX Cortex`, `HIYELX Praxis` & Real-to-Sim Loop

- **`HIYELX Praxis` Spatial Planner (`PraxisPlannerPanel.tsx` / `cortex.ts`):** Parses structured manipulation instructions against live workcell objects and named place zones to synthesize multi-step approach, grasp, lift, transfer, and release sequences and compile them directly into runnable `HiyelxProgram` Python code inside Studio.
- **`HIYELX Shield` & `HIYELX Cortex` (`hiyelx.policy`):** `HIYELX Cortex` (`PolicyRunner`) executes external `PolicyProtocol` policies at 50 Hz while fail-closed `HIYELX Shield` (`PolicyShield` & `MultiLimbPolicyShield`) filters every action chunk before actuator dispatch across Pulse, Forge, and `RuntimeManager` (`allow` / `clipped` / immediate `safe_stop()`), recording validated **LeRobot `v2.1`** datasets (`hiyelx dataset validate`).
- **Headless CI (`hiyelx verify`) & Real-to-Sim (`Observe → Forge`):** Multi-seed Domain Randomization gates trajectories in CI, while recorded `history.sqlite3` fault frames in `Observe` launch directly into `HIYELX Forge` via 1-click **`Replay in Forge`**.
