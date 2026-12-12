# ADR 0007: Single-Source Design-Bound Machines, Curated Platforms & Workspace Simulation Scope

- **Status:** Accepted *(Blank-machine component composition refined by [ADR 0008](0008-frame-system-and-composable-resources.md))*
- **Date:** 2026-12-08
- **Extends:** [ADR 0003](0003-kinematics-motion-and-3d-simulation.md), [ADR 0004](0004-workspace-hierarchy-and-config-v3.md)

## Context

Internal evaluation of early `v1.2` workflows exposed three coherence gaps between the Fleet Console, Machine Configuration Builder, Motion Studio, and 3D Simulation:

1. **Phantom Fallback Models:** Opening Motion or Simulate on a newly created blank machine (`components: []`, no `design_ref`) silently rendered an unrelated preset 5-DOF arm that did not exist in `robot.yaml`.
2. **Unanchored Components:** Components added without a spatial parent or URDF mount lacked a deterministic 3D transform, preventing Motion and Simulate from reflecting added cameras, grippers, or sensors accurately.
3. **Single-Machine Motion vs. Workspace Cell Simulation:** Kinematic motion authoring belongs `1:1` to one machine, whereas simulation workcells frequently coordinate multiple machines from the same Workspace inside a shared environment.

## Decision

1. **Zero Phantom Fallback Robots:**
   - Every Machine belongs to a single Workspace and Location (Team), owning its `robot.yaml`, optional `design_ref`, Working Environment, and motion routines.
   - Kinematic chain resolution is strict: when a machine has neither a `RobotDesign` nor articulated arm/joint components, `buildKinematicChainFromRobotConfig()` returns `null`, and Motion / Simulate render an explicit empty state with 1-click actions to add resources or select a `@hiyelx` platform.
2. **Unified `@hiyelx Verified` Platform Registry:**
   - Standardize registry references on `community/<publisher>/<id>@<version>`, `workspace/<workspace_id>/<id>@<version>`, and `local/<id>@<version>`.
   - Ship five curated `@hiyelx Verified` reference platforms covering core robotics topologies: **`HIYELX Discobolus A6`** (6-DOF industrial arm), **`HIYELX Kouros S5`** (5-DOF benchtop arm), **`HIYELX Laocoon B8`** (`2×4-DOF` bimanual), **`HIYELX Nike R2`** (differential-drive AMR), and **`HIYELX Apollo G2`** (2-axis gimbal).
3. **Spatial Anchoring via `bind_to` or `frame`:**
   - Machines backed by a full URDF `RobotDesign` bind components to declared joints and mount ports via `bind_to: { joint | mount }`, while modular bespoke machines anchor components via the right-handed `ComponentFrame` tree defined in [ADR 0008](0008-frame-system-and-composable-resources.md).
4. **Machine-Scoped Motion vs. Workspace-Scoped Simulation (`v1.3+`):**
   - **Motion** remains strictly `1:1` with the active machine (zero robot-switcher dropdowns inside a machine's Motion view).
   - **Simulate** serves as the workcell verification stage, designed to evolve in `v1.3` to host multiple workspace machines simultaneously inside a shared cell.

## Consequences

- **Positive:** Eliminates silent divergence between `robot.yaml`, Builder, Motion, and Simulate; establishes clean, timeless reference platforms; preserves a clear boundary between single-robot motion planning and multi-robot workcell simulation.
