# Motion Planning & 3D Simulation Architecture

HIYELX separates **motion planning** from **physics execution**, binds both with a SHA-256 signed `MotionPlanSnapshot`, and mirrors the exact URDF `SE(3)` kinematic chain inside a CAD-grade WebGL2 3D stage.

---

## 1. Six-Stage Hybrid Motion Pipeline (`hiyelx.motion`)

Every `HiyelxMotionService.plan_move()` and `plan_sequence()` call executes six deterministic, fail-closed stages:

| Stage | Module | Responsibility |
|---|---|---|
| **1. FrameTree & WorldState** | `frames.py`, `contracts.py` | Builds a cycle-checked world-rooted `FrameTree` and stateless per-request `WorldState` (spheres, rotated OBBs, and gripped `AttachedGeometry`) with SHA-256 digest. |
| **2. Constrained SE(3) IK** | `hiyelx.kinematics.HIYELXSolver` | Multi-seed damped-least-squares IK with nullspace joint centering, URDF `<joint type="fixed">` (`flange_to_tool0`) flange offset, manipulability $\mu$, condition number $\kappa$, and self/world collision checks. |
| **3. Hybrid C-Space Search** | `planners.py` | Fast-path direct line / Cartesian SE(3) SLERP → falls back to seeded `BiRRT-Connect` with optional orientation-manifold projection and timeout guard. |
| **4. Shortcut & CHOMP** | `planners.py` | Greedy continuous-edge shortcutting + CHOMP smoothness and obstacle-clearance gradient smoothing. |
| **5. Time Parameterization** | `trajectory.py` | Two-pass **TOPP-RA** in $(s, \dot{s}^2)$ phase space (plus 7-segment S-Curve, Minimum-Jerk, and Trapezoidal profiles) sampled at exact **50 Hz (`dt = 0.02 s`)**. |
| **6. Signed Snapshot & Gate** | `service.py`, `executor.py` | Evaluates Pre-Flight gates (Joint Limits, Self/World Collision, Singularity $\kappa$, Vel/Accel/Torque), signs an immutable SHA-256 `MotionPlanSnapshot`, and runs via `RuntimeMotionExecutor` with immediate `safe_stop()` on tracking or torque breaches. |

Differential-drive and mobile rovers share the same façade via `plan_on_map(grid, start, goal)` backed by 2D **Hybrid A*** (`navigation.py`) and footprint inflation.

### CLI Commands (`hiyelx motion`)

```bash
uv run hiyelx motion plan my-arm/hiyelx.yaml --profile toppra --seed 42 --out plan.json
uv run hiyelx motion verify plan.json
uv run hiyelx motion execute my-arm/hiyelx.yaml --plan plan.json
uv run hiyelx motion benchmark my-arm/hiyelx.yaml
```

---

## 2. True URDF SE(3) Parity (Python & TypeScript)

Both Python (`src/hiyelx/kinematics/`) and Studio (`studio-app/packages/kinematics-engine/`) share identical kinematic contracts:

- **Industrial Joint Chains:** `6-dof-arm` uses a Z-Y-Y-Z-Y-Z articulated structure with lateral shoulder/elbow clevis offsets, floor-safe joint limits, non-singular `homeRad` ready poses, and terminal `flange_to_tool0` (`+75 mm`); `4-dof-arm` uses Z-Y-Y-Y with `+68 mm` `tool0` flange so wrist pitch has real TCP Jacobian leverage.
- **Native Z-Up Robotics 3D Scene Graph (`WebGLRobotStage.tsx`):**
  - Follows the same hierarchical URDF scene-graph paradigm used by Viam (`motion-tools`), Foxglove 3D, and RViz.
  - Mounts the entire rig inside a single `worldZUpRoot` (`rotation.x = -Math.PI / 2`), with each joint built as a nested `mount(originXyz, originRpy) → spinGroup(setFromAxisAngle(axis, q))` hierarchy (`O(DOF)` zero-allocation updates per frame).
  - **Industrial CAD Finish (100% Offline):** Procedural `PMREMGenerator` + `RoomEnvironment` PBR studio reflections (zero CDN/cloud fetches), `RoundedBoxGeometry` sculpted links, axis-aligned harmonic-drive actuator drums with rotating HIYELX Cobalt angle-index ticks (making coaxial `J4`/`J6` rolls clearly visible), and an SE(3)-attached ISO-9409 parallel gripper or RGB-D optical pod.
  - **Engineering Overlays:** Toggleable RGB `TF` coordinate triads per joint and `tool0`, workspace reach envelope, velocity/action-graded 3D trajectory ribbon, photo-eye industrial conveyors, and 2×2 drop pallet stations.

---

## 3. Motion vs. Simulate Separation & Physics Backends

| Workspace | Role | Capabilities |
|---|---|---|
| **Motion** (`Motion Planning & Live Simulation Studio`) | Interactive planning & kinematic design bench | 5 Sample Motion Routes (`Pick & Place`, `2×2 Palletizing`, `Surface Contour`, `360° Vision Orbit`, `Obstacle Detour`), per-machine Working Environment, 6-stage TOPP-RA / BiRRT* / CHOMP planner, Control Theory (`Computed Torque`, `PID+FF`, `Impedance`, `MPC Preview`), Physical-AI 50 Hz episode export (`hiyelx.robotics_ai.episode.v1`). |
| **Simulate** (`Live Physics Twin & Fault-Stress Stage`) | Execution & fault verification stage | Runs verified 50 Hz `MotionPlanSnapshot` plans (or dynamic moving-conveyor interception) inside **HIYELX Kinematic / MuJoCo / PyBullet**, with Read-Only Lock, deterministic Fault Injection (`torque_saturation`, `latency`, `packet_loss`, `sensor_disconnect`, `obstacle_collision`) → `safe_stop()` → Diagnostics & `history.sqlite3` Replay. |

> **Brand Invariant:** Even when a machine's HAL configuration comes from a community or OEM template (e.g., ABB IRB 120, KUKA KR 6, FANUC LR Mate, UR5e), all Motion and 3D Simulation digital twins execute and display strictly under **HIYELX Robotics** branding.
