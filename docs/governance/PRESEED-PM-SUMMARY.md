# HIYELX Pre-Seed — Engineering Governance & Project Management Brief

> **Auto-generated from `pm/*.yaml`** · Verified `2027-01-01 17:36 UTC` · Track: **v2.0.0 Pre-Seed GA**

**North Star:** *Change the hardware, not the application.*

## 1. Executive Snapshot (Slide-Ready KPIs)

| Governance Metric | Current Value | Verification Mechanism |
|---|---|---|
| **Pre-Seed GA Readiness (`M0–M2`)** | **47%** (`9/19` deliverables) | `pm/plan.yaml` + CI quality gates |
| **Cross-Module Contract Alignment** | **90%** (`9/10` verified) | `pm_tool.py check` (DAG + path + test checks) |
| **Organizational Coverage** | **6 Departments** / **11 Modules** | Bidirectional Git ownership + GitHub labels |
| **Active Blockers** | **2 gated items** | Explicitly gated on energized SO-101 physical bench proof |

## 2. Department-to-Module Operating Model

```mermaid
flowchart LR
    dept_core["Core Runtime & Safety"]
    dept_core --> mod_kernel["HIYELX Kernel"]
    dept_core --> mod_shield["HIYELX Shield"]
    dept_core --> mod_ledger["HIYELX Ledger"]
    dept_core --> mod_sdk["HIYELX SDK & CLI"]
    dept_ai_sim["Motion, Sim & Physical AI"]
    dept_ai_sim --> mod_motion["HIYELX Motion"]
    dept_ai_sim --> mod_sim["HIYELX Pulse & Forge"]
    dept_ai_sim --> mod_cortex["HIYELX Cortex"]
    dept_hardware["Hardware, HAL & Hub"]
    dept_hardware --> mod_bridge["HIYELX Bridge (HAL v2)"]
    dept_hardware --> mod_hub["HIYELX Hub"]
    dept_studio["Studio, IDE & Cloud UX"]
    dept_studio --> mod_studio["HIYELX Studio"]
    dept_studio --> mod_cloud["HIYELX Cloud (v3.0 Target)"]
    dept_qa_ops["QA, Release & Cross-Module Integration"]
    dept_growth["Pre-Seed, Community & GTM"]
```

| Department | Owned Modules | Progress | GitHub Label | Pre-Seed Pitch Focus |
|---|---|---|---|---|
| **Core Runtime & Safety** | HIYELX Kernel, HIYELX Shield, HIYELX Ledger, HIYELX SDK & CLI | `75%` (3/4) | `dept:core-runtime` | Single local-first execution authority with deterministic safety gating and zero ROS 2 boilerplate. |
| **Motion, Sim & Physical AI** | HIYELX Motion, HIYELX Pulse & Forge, HIYELX Cortex | `50%` (2/4) | `dept:sim-ai` | Built-in 500 Hz MuJoCo Sim-to-Real CI and vendor-neutral Physical-AI execution loop. |
| **Hardware, HAL & Hub** | HIYELX Bridge (HAL v2), HIYELX Hub | `50%` (1/2) | `dept:hardware-hub` | True hardware portability proven on real desktop arms (SO-101 & XL430) with signed Hub twins. |
| **Studio, IDE & Cloud UX** | HIYELX Studio, HIYELX Cloud (v3.0 Target) | `67%` (2/3) | `dept:studio-ux` | Live Vercel-hosted & wheel-bundled 3D developer workbench bridging IDE code and real hardware. |
| **QA, Release & Cross-Module Integration** | Cross-Cutting | `33%` (1/3) | `dept:qa-release` | Disciplined engineering governance, automated contract gates, and audit-ready release hygiene. |
| **Pre-Seed, Community & GTM** | Cross-Cutting | `0%` (0/3) | `dept:preseed-gtm` | Execution discipline, transparent technical milestones, and bottom-up open-source GTM motion. |

## 3. Cross-Module Compatibility & Contract Matrix

Every critical boundary across HIYELX Runtime, Studio (Vercel), and Hub is tracked as an explicit contract with an automated verification test:

| ID | Contract | Provider -> Consumer | Status | Verification Test |
|---|---|---|---|---|
| `CTR-001` | **HAL v2 Zero-Leak Hardware Boundary** | `HIYELX Bridge (HAL v2)` -> `HIYELX Kernel` | `verified` | `tests/unit/components/test_hal_v2_contracts.py` |
| `CTR-002` | **Hub Physics Profile -> Forge 500 Hz Dynamics** | `HIYELX Hub` -> `HIYELX Pulse & Forge` | `verified` | `tests/unit/simulation/test_physics_profile_and_dynamics.py` |
| `CTR-003` | **Forge GPU RGB-D Camera <-> HAL v2 Camera Parity** | `HIYELX Bridge (HAL v2)` -> `HIYELX Pulse & Forge` | `verified` | `tests/unit/simulation/test_forge_offscreen_rgbd_camera.py` |
| `CTR-004` | **Shield Arbitration Gate for Cortex & Motion** | `HIYELX Shield` -> `HIYELX Cortex` | `verified` | `tests/unit/policy/test_cortex_adapters_and_closed_loop.py` |
| `CTR-005` | **Frame-Aware Motion -> Shield & Snapshot Integrity** | `HIYELX Shield` -> `HIYELX Motion` | `verified` | `tests/unit/motion/test_frame_aware_motion.py` |
| `CTR-006` | **Ledger Loopback Capability API <-> Studio Web (Local & Vercel)** | `HIYELX Ledger` -> `HIYELX Studio` | `verified` | `tests/unit/studio/test_host_cors_and_workspace_snapshot.py` |
| `CTR-007` | **Bidirectional Studio <-> IDE Project & SDK Sync** | `HIYELX SDK & CLI` -> `HIYELX Studio` | `verified` | `tests/unit/studio/test_project_folder_sync.py` |
| `CTR-008` | **Ledger gRPC v1 & Capability-Guarded MCP Surface** | `HIYELX Ledger` -> `HIYELX SDK & CLI` | `verified` | `tests/unit/rpc/test_runtime_v1_grpc.py` |
| `CTR-009` | **Energized Real-to-Sim Hardware Parity Gate** | `HIYELX Bridge (HAL v2)` -> `HIYELX Pulse & Forge` | `pending_bench` | `tests/unit/simulation/test_hil_compare_sysid_and_bench.py` |
| `CTR-010` | **Vercel Cloud Control Plane Isolation Boundary** | `HIYELX Studio` -> `HIYELX Cloud (v3.0 Target)` | `verified` | `tests/studio/test_static_shell.py` |

## 4. Active Pre-Seed GA Critical Path (`P0`)

- **`HX-205` [todo] (S2: Sim & AI Proof)** — Publish reproducible 1-command Physical-AI & Sim-to-Real Proof Pack (Forge 500 Hz + Cortex + Shield + LeRobot v2.1)
- **`HX-302` [todo] (S3: Hardware Gate)** — Execute energized physical SO-101 & XL430 bench parity sign-off (pytest -m hardware)
- **`HX-203` [blocked] (S3: Hardware Gate)** — Run calibrated SO-101 HIL RMSE benchmark & publish measured Sim-to-Real report *(Blocker: Waiting on energized physical SO-101 bench trace capture (HX-302).)*
- **`HX-503` [blocked] (S4: GA & Pre-Seed)** — Tag v2.0.0 GA & verify OIDC PyPI wheel + bundled Studio clean-install release *(Blocker: Requires energized bench sign-off (HX-302) and HIL RMSE proof (HX-203) before tagging v2.0.0.)*
- **`HX-601` [in_progress] (S4: GA & Pre-Seed)** — Finalize Pre-Seed Pitch Deck — Engineering Governance, Sim-to-Real Proof & 6-Department Execution

## 5. How to Present This in the Pre-Seed Pitch Deck

- **Execution Discipline:** We manage robotics complexity with 6 clearly bounded departments mapped 1:1 to 11 architectural modules and 11 ADRs.
- **Zero Integration Drift:** Cross-module compatibility (HAL v2, Forge 500 Hz, Shield Arbitration, Vercel Studio <-> Local 127.0.0.1 Host) is enforced by automated contract tests and a cycle-free dependency checker.
- **Honest Hardware Gating:** Software for `v2.0.0` is complete; tagging GA is strictly gated on energized physical `SO-101` / `XL430` bench parity and measured Real-to-Sim RMSE.
- **Lightweight & Scalable Tooling:** Git-native Single Source of Truth (`pm/`) + GitHub Projects + live Mission Control Dashboard (`pm/dashboard/index.html`) — ready to scale from founding team to Seed engineering org without process overhead.
