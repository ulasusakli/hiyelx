# ADR 0004: 3-Tier Workspace Hierarchy, Multi-Part Config v3 & Working Environment

- **Status:** Accepted
- **Date:** 2026-11-28 (Consolidated v1.0 Baseline)

## Context

Deeply nested sub-locations and machine-internal "Project" layers cluttered the Studio navigation, while single-part `robot.yaml` files could not express multi-computer robots, reusable fragments, scheduled jobs, or external workcells (conveyors, workpieces, obstacles).

## Decision

1. **Flat 3-Tier Organization Hierarchy:** Standardize on `Workspace (Organization) → Flat Location (Team) → Bespoke Machine`. Locations represent team access boundaries (`parentId: null`, no sub-locations), and the redundant machine-internal "Project" layer is permanently removed.
2. **Bespoke Machine Creation + Template Registry Inside Configure:** New machines ask only 3 fields (`Workspace`, `Location`, `Machine Name`). Official, Simulation, and Community Robot/Environment Templates (`tpl-*`, `env-tpl-*`) with `★` Favorites live inside the Configure registry rather than blocking creation.
3. **Backward-Compatible Multi-Part `hiyelx.yaml` v3:** Preserve 100% support for `schema_version: "2"` `robot.yaml` while introducing `schema_version: "3"` for Main/Sub/Remote Parts, Fragments, Services, Triggers, Jobs, Maintenance Windows, and zero-touch `hiyelx-defaults.json` provisioning, deterministically compiled down to `RobotConfig` per part.
4. **Per-Machine Working Environment (`environment/environment.yaml`):** Give every machine an isolated external cell model (conveyors, workpieces, obstacles, drop zones) editable via `Add Component`, `Assisted Setup`, or `Write Code`, synchronized live across Builder, Motion, and Simulate.

## Consequences

- **Positive:** Zero-friction onboarding, clear RBAC boundary ready for `v2.0` multi-user teams, and seamless single-robot to multi-part fleet evolution.
- **Trade-offs:** Schema validators and Studio compilers must maintain clean v2 ↔ v3 compatibility tests as v3 evolves toward `v2.0`.
