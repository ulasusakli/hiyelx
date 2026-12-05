# ADR 0005: HIYELX Forge — Local-First Rigid-Body Physics Behind HAL

- **Status:** Accepted
- **Date:** 2026-12-04
- **Scope:** `src/hiyelx/simulation/forge/`, `src/hiyelx/simulation/backend.py`, `src/hiyelx/simulation/adapters.py`, `src/hiyelx/studio/host.py`, `studio-app/`

---

## Context

HIYELX ships with a zero-dependency 50 Hz deterministic kinematic engine (`HIYELX Pulse`, `physics_engine: "kinematic"`). While ideal for instant startup, FK/IK validation, and TOPP-RA trajectory checks, real robotics engineering also requires rigid-body dynamics: gravity, ground/table contact friction, joint inertia, actuator torque saturation, and object grasping.

We need real rigid-body physics without violating HIYELX's core engineering invariants:
1. **Local-first:** Runs offline on macOS (Apple Silicon), Linux, and Windows CPU with zero cloud requirement.
2. **Zero vendor leakage (HAL):** Application code, `RobotConfig`, and Studio UI must never import or expose third-party physics SDK types.
3. **Zero mandatory dependency bloat:** Core `hiyelx` installation remains lightweight; `mujoco` stays an opt-in extra (`hiyelx[mujoco]`).
4. **Single Source of Truth:** Python SDK, CLI headless CI, `history.sqlite3` replay, and Studio's WebGL2 CAD stage must consume the exact same deterministic physics step.

---

## Decision

1. **Two-Tier HIYELX Simulation Strategy:**
   - **Tier 1 — `HIYELX Pulse` (`physics_engine: "kinematic"`):** Zero-dependency instant kinematic backend (`KinematicSimulationBackend`).
   - **Tier 2 — `HIYELX Forge` (`physics_engine: "mujoco"`):** Optional native rigid-body physics powered by **MuJoCo 3.2+ (`Apache-2.0`)**, strictly encapsulated inside `src/hiyelx/simulation/forge/`.

2. **Strict HAL Boundary:**
   - All `import mujoco` statements and MuJoCo objects (`MjModel`, `MjData`) are confined to `src/hiyelx/simulation/forge/`.
   - Upper layers only interact with immutable HIYELX dataclasses in `hiyelx.simulation.backend`:
     - `DynamicBodySpec` — declarative dynamic rigid-body object (`box`, `cylinder`, `sphere`, mass, friction, initial pose).
     - `SimulationBodyPose` — rigid-body pose (`position_xyz`, `quaternion_wxyz`) and spatial velocity (`linear_vel_xyz`, `angular_vel_xyz`).
     - `SimulationContact` — contact point (`body_a`, `body_b`, `position_xyz`, `normal_xyz`, `normal_force_n`, `tangential_force_n`).
     - `SimulationState` — backward-compatible extension adding `body_poses` and `contacts` (defaulting to empty tuples `()`).

3. **Deterministic In-Memory MJCF Compilation & Fixed Sub-Stepping:**
   - `mjcf_compiler.py` compiles `RobotConfig` + scene obstacles (`SceneObstacle`) + dynamic workpieces (`DynamicBodySpec`) deterministically into MJCF XML in memory.
   - Each control step `dt` (e.g. `20 ms` at `50 Hz`) executes fixed `2 ms` (`500 Hz`) MuJoCo physics sub-steps for stable contact resolution and bit-level determinism.

4. **Fail-Closed Availability:**
   - Selecting `physics_engine: "mujoco"` when `hiyelx[mujoco]` is not installed raises `OptionalPhysicsAdapterUnavailableError` with explicit installation guidance (`uv add 'hiyelx[mujoco]'`), unless `allow_kinematic_fallback=True` is explicitly passed.

5. **Loopback Studio Bridge (`127.0.0.1`):**
   - `StudioHost` exposes capability-token-authenticated endpoints (`/api/v1/simulation/capabilities` and `/api/v1/simulation/forge`) so Studio inspects kernel readiness and drives live 3D body poses and contact force vectors directly from the local Python Forge engine.

---

## Consequences

- **Positive:** Identical physics across SDK, CI, and Studio; real contact forces, gravity drops, grasping, and torque limits; zero core install bloat.
- **Trade-off:** Optional `hiyelx[mujoco]` extra must be installed locally to run native `HIYELX Forge` physics; environments without it remain 100% functional on `HIYELX Pulse`.
