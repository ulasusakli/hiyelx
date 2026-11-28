# ADR 0003: Branded SE(3) Kinematics, 6-Stage Motion Pipeline & URDF WebGL2 3D Stage

- **Status:** Accepted
- **Date:** 2026-11-28 (Consolidated v1.0 Baseline)

## Context

Early point-to-point 3D stick visualization and unaligned joint chains caused visual joint detachment, non-rotating grippers, singular ready poses, and zero Jacobian leverage at the wrist. Meanwhile, robotics engineers need Viam/Foxglove/MoveIt-grade visual and mathematical fidelity out of the box without installing heavy native dependencies.

## Decision

1. **Branded Kinematics & Motion Abstractions:** Keep `HIYELXSolver`, `HiyelxMotionService`, and `SimulationBackend` behind HIYELX-owned contracts. Built-in pure-Python and pure-TypeScript solvers work with zero native installs; optional `Pinocchio/Pink`, `MuJoCo`, and `PyBullet` plug in behind adapters.
2. **Two-Phase `Plan → Preview → Execute` Safety Boundary:** Motion planning executes a deterministic 6-stage pipeline (`FrameTree`/`WorldState` → multi-seed SE(3) DLS IK → `BiRRT-Connect`/SLERP → `CHOMP` → two-pass **TOPP-RA** 50 Hz → Pre-Flight gates) and emits a SHA-256 signed `MotionPlanSnapshot`. `RuntimeMotionExecutor` rejects tampered or failed snapshots before frame 0.
3. **URDF `tool0` & Industrial Joint Parity:** Both Python (`urdf.py` / `solver.py`) and Studio (`kinematics-engine`) parse terminal fixed flange offsets (`flange_to_tool0`), use non-singular industrial ready poses (`homeRad`), and align 6-DOF chains to Z-Y-Y-Z-Y-Z axes with lateral shoulder/elbow offsets.
4. **Native Z-Up URDF SE(3) WebGL2 Scene Graph:** Render robots inside a single `worldZUpRoot` (`rotation.x = -Math.PI / 2`) using true nested parent-child `mount(origin) → spinGroup(axis, q)` `THREE.Group` hierarchies, offline procedural `RoomEnvironment` PBR IBL, `RoundedBoxGeometry` CAD links, rotating harmonic-drive index ticks, SE(3)-attached grippers, and toggleable RGB `TF` frames.
5. **Strict HIYELX Robotics Simulation Branding:** All Motion and 3D Simulation digital twins render strictly under **HIYELX Robotics** identity regardless of the underlying OEM HAL template.

## Consequences

- **Positive:** Bit-for-bit Python/TypeScript SE(3) parity, realistic industrial 3D articulation including coaxial roll joints, 100% offline rendering, and verifiable 50 Hz trajectory safety.
- **Trade-offs:** Any change to preset URDF geometry must update both Python `init_templates.py` and Studio `kinematics-engine` tests in lockstep.
