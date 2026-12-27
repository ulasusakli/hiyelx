# Architecture Decision Records (ADRs)

Authoritative architectural decisions governing **HIYELX (`v1.4.0` → `v2.0.0` Pre-Seed GA)** and its **`v3.0` Seed** platform roadmap.

| ADR | Title | Status |
|---|---|---|
| [`0001`](0001-runtime-and-hal-architecture.md) | Runtime Software Stack, Modular Monolith & Hardware Abstraction Layer | Accepted |
| [`0002`](0002-studio-local-first-and-security-boundary.md) | Local-First Studio Stack, Single Authority & Loopback Security Boundary | Accepted |
| [`0003`](0003-kinematics-motion-and-3d-simulation.md) | Branded SE(3) Kinematics, 6-Stage Motion Pipeline & URDF WebGL2 3D Stage | Accepted |
| [`0004`](0004-workspace-hierarchy-and-config-v3.md) | 3-Tier Workspace Hierarchy, Multi-Part Config v3 & Working Environment | Accepted |
| [`0005`](0005-hiyelx-forge-mujoco-physics.md) | HIYELX Forge — Local-First Rigid-Body Physics Behind HAL | Accepted |
| [`0006`](0006-policy-shield-and-lerobot-pipeline.md) | Fail-Closed `PolicyShield` & Zero-Dependency LeRobot `v2.1` Pipeline | Accepted |
| [`0007`](0007-design-bound-machines-and-workspace-simulation.md) | Single-Source Design-Bound Machines, Curated Platforms & Workspace Simulation Scope | Accepted *(Refined by 0008)* |
| [`0008`](0008-frame-system-and-composable-resources.md) | Composable Resources, Component Frame Tree & `hiyelx.Machine` Python SDK | Accepted |
| [`0009`](0009-v2-product-family-runtime-modules-and-hal-v2.md) | HIYELX v2.0 Product Family, 7-Module Runtime Architecture & HAL v2 Boundary | Accepted |
| [`0010`](0010-cloud-auth-rbac-and-community-hub.md) | Cloud Control Plane (`auth.hiyelx.com` / `app.hiyelx.com`), Workspace RBAC & Open Community Hub | Accepted |
| [`0011`](0011-studio-ide-workspace-project-sync.md) | Local-First Bidirectional Studio ↔ IDE Project Folder Sync | Accepted |

## Policy

Record a new ADR before implementing cross-cutting, hard-to-reverse architectural decisions (transport protocols, schema versions, security boundaries, or core runtime invariants). Routine, reversible implementation details do not require an ADR.
