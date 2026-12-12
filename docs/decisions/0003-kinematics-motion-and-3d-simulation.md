# ADR 0003: Branded SE(3) Kinematics, 6-Stage Motion Pipeline & URDF WebGL2 3D Stage

- **Status:** Accepted
- **Date:** 2026-11-28

## Context

Simplified stick-figure 3D previews and unaligned joint chains cause visual link detachment, non-rotating end-effectors, singular home poses, and poor wrist Jacobian conditioning. Robotics engineers require industrial CAD visual and mathematical fidelity out of the box without mandatory native C++ solver dependencies.

## Decision

1. **HIYELX-Owned Kinematics & Motion Contracts:** Expose `HIYELXSolver`, `HiyelxMotionService`, and `SimulationBackend` through stable HIYELX interfaces. Pure-Python and pure-TypeScript solvers operate with zero native dependencies, while optional `Pinocchio/Pink`, `MuJoCo`, and `PyBullet` engines plug in behind HAL adapters.
2. **Two-Phase `Plan → Preview → Execute` Pipeline:** Execute a deterministic 6-stage motion pipeline (`FrameTree` & `WorldState` → multi-seed SE(3) DLS IK → `BiRRT-Connect` / SLERP → `CHOMP` smoothing → two-pass 50 Hz `TOPP-RA` time parameterization → Pre-Flight validation) that produces an immutable SHA-256 signed `MotionPlanSnapshot`. `RuntimeMotionExecutor` rejects tampered or failed snapshots before executing frame 0.
3. **URDF `tool0` & Industrial Joint Alignment:** Parse terminal flange transforms (`flange_to_tool0`), enforce non-singular industrial ready poses, and align 6-DOF manipulator chains to Z-Y-Y-Z-Y-Z axes with accurate shoulder and elbow offsets across Python and TypeScript.
4. **Native Z-Up SE(3) WebGL2 Stage:** Render articulated robots inside a right-handed Z-up root using nested `mount(origin) → spinGroup(axis, q)` Three.js hierarchies, offline procedural PBR lighting, CAD link geometry, SE(3)-mounted grippers/sensors, and toggleable RGB coordinate frames.
5. **Unified HIYELX Robotics Identity:** All Motion and 3D Simulation digital twins render under **HIYELX Robotics** (`HIYELX Pulse` / `HIYELX Forge`) branding regardless of the underlying hardware driver template.

## Consequences

- **Positive:** Deterministic Python/TypeScript SE(3) parity, accurate 3D articulation including coaxial wrist roll joints, 100% offline WebGL2 rendering, and verifiable 50 Hz trajectory execution.
- **Trade-offs:** Updates to curated URDF presets require keeping Python `presets.py` and Studio `kinematics-engine` tests synchronized.
