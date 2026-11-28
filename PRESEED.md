# HIYELX Pre-Seed Operating Contract

## North Star

> **Change the hardware, not the application.**

HIYELX exposes stable, vendor-neutral application APIs and configuration contracts (`hiyelx.yaml`) that behave identically across kinematic simulation, rigid-body physics, and real hardware. Hardware-specific SDKs and transport assumptions remain strictly behind the Hardware Abstraction Layer (HAL).

---

## Current Program Position (`v0.8`)

HIYELX is entering structured **Founder Account Project Management** from its **`v0.8` Engineering Baseline** toward the **`v2.0` Pre-Seed Platform Milestone**:

| State | Milestone | Focus |
|---|---|---|
| **DONE (`v0.8`)** | Engineering Baseline | Local-first Core Runtime, Kahn DAG lifecycle, gRPC boundary, `history.sqlite3` Replay, External Driver SDK, Config v2/v3, 6-stage `HiyelxMotionService` (TOPP-RA / BiRRT-Connect / CHOMP), SE(3) `tool0` kinematics, CAD-grade WebGL2 3D Studio, clean `Workspace → Location (Team) → Machine` hierarchy, Official/Community Templates & Working Environment. |
| **NOW (`v0.8 → v1.0`)** | Public Local-First RDE Release | Clean documentation & ADRs, Founder Project Management cadence, live server-side MuJoCo/PyBullet Studio telemetry bridge, release packaging, and `v1.0.0` GitHub Release. |
| **NEXT (`v1.5`)** | Hardware & Field Deployment | Opt-in physical bench acceptance (`HCA-HW-1`: DYNAMIXEL XL430-W250-T + STM32F4/CAN), `hiyelx deploy` SSH/systemd provisioning, custom route packages. |
| **TARGET (`v2.0`)** | Pre-Seed Platform | Opt-in `auth.hiyelx.com` (OIDC/PKCE) + `app.hiyelx.com` multi-user Team RBAC, canary rollout relay, verified Community Template & Driver Registry, Physical-AI Policy Runtime + Safety Shield. |

See [`docs/PROJECT_PLAN.md`](docs/PROJECT_PLAN.md) and [`docs/ROADMAP.md`](docs/ROADMAP.md) for the authoritative phase schedule, Work Breakdown Structure (WBS), exit gates, and risk register.

---

## Non-Negotiable Engineering Invariants

1. **Local-First Forever:** The Python `hiyelx` runtime, Motion Service, `safe_stop()`, and `history.sqlite3` must always operate 100% locally with zero required cloud service, internet connection, or Supabase dependency.
2. **Single Execution Authority:** Studio designs, plans, simulates, and observes; Runtime is the sole process authorized to lock devices, arbitrate commands, and enforce `safe_stop()`.
3. **HAL & Brand Isolation:** Vendor SDKs live behind HAL adapters. All Studio 3D Simulation and Motion Planning digital twins render strictly under **HIYELX Robotics** branding.
4. **Fail-Closed Contracts:** Unknown config schemas, tampered `MotionPlanSnapshot` signatures, and unsafe runtime states fail closed — never silently coerce, migrate, or auto-recover.
5. **Honest Safety Boundary:** Pre-Flight gates, collision clearance checks, and `safe_stop()` are a deterministic best-effort software engineering baseline. HIYELX does **not** claim certified functional safety (e.g., ISO 13849 / IEC 61508) or hard real-time guarantees in Python user space.
6. **Honest Hardware Claims:** Software tests and simulation never substitute for physical hardware acceptance. Physical validation claims require explicit opt-in bench evidence.

---

## Founder Mode Delivery Discipline

Every milestone task follows a lightweight, auditable loop:

1. **Scoped Issue / Milestone Item:** Tracked against `v1.0`, `v1.5`, or `v2.0` in GitHub Issues / Projects using the WBS in [`docs/PROJECT_PLAN.md`](docs/PROJECT_PLAN.md).
2. **Small Reversible Change:** Bounded scope, typed contracts, tests for both happy and failure paths.
3. **Mandatory Local Quality Gate:**
   ```bash
   uv run ruff check src tests scripts
   uv run pyright
   TMPDIR=/tmp uv run pytest
   cd studio-app && pnpm typecheck && pnpm test && pnpm build && pnpm build:cloud
   ```
4. **ADR When Consequential:** Record an ADR in [`docs/decisions/`](docs/decisions/README.md) only for cross-cutting or hard-to-reverse architectural choices.
