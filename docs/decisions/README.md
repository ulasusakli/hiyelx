# Architecture Decision Records (ADRs)

This directory contains the authoritative architectural decisions governing the **HIYELX v1.0 architecture** and its path to **Pre-Seed `v2.0`**. Historical alpha records were consolidated during the `v0.8` documentation reset so every ADR reflects current production reality.

| ADR | Title | Status |
|---|---|---|
| [`0001`](0001-runtime-and-hal-architecture.md) | Runtime Software Stack, Modular Monolith & Hardware Abstraction Layer | Accepted |
| [`0002`](0002-studio-local-first-and-security-boundary.md) | Local-First Studio Stack, Single Authority & Loopback Security Boundary | Accepted |
| [`0003`](0003-kinematics-motion-and-3d-simulation.md) | Branded SE(3) Kinematics, 6-Stage Motion Pipeline & URDF WebGL2 3D Stage | Accepted |
| [`0004`](0004-workspace-hierarchy-and-config-v3.md) | 3-Tier Workspace Hierarchy, Multi-Part Config v3 & Working Environment | Accepted |
| [`0005`](0005-hiyelx-forge-mujoco-physics.md) | HIYELX Forge — Local-First Rigid-Body Physics Behind HAL | Accepted |

## Policy

Create a new ADR only for cross-cutting, hard-to-reverse architectural choices (transport contracts, schema versions, security boundaries, or core runtime invariants). Routine, reversible implementation details do not require an ADR.
