# HIYELX Roadmap & Master Work Breakdown (`v1.4.0` → `v2.0.0` Pre-Seed GA → `v3.0.0` Seed)

**North Star:** *Change the hardware, not the application.*  
**Active Software Baseline:** `v2.0.0` Pre-Seed GA Candidate (**Faz 0–4 Software, Vercel Studio/Community Hub, Studio↔IDE Sync & Mission Control Complete; Executing Sprints `S1 → S4` Toward Energized Bench Proof & Git Tag `v2.0.0`**)  
**Pre-Seed General Availability Release:** **`v2.0.0`** (4 Core Pillars: Physical AI via `Cortex`/`Shield`, High-Fidelity Sim-to-Real via `Forge`/`Bridge`, Industrial Accuracy via `Kernel`/`Motion`, and Local-First Developer Workbench via `Studio`/`IDE`)  
**Seed Platform Target:** **`v3.0.0`** (Explicitly Deferred Out of `v2.0.0`)  
**Live Machine-Readable Plan & Governance:** [`pm/plan.yaml`](../pm/plan.yaml) · [`pm/modules.yaml`](../pm/modules.yaml) · [`docs/governance/PRESEED-PM-SUMMARY.md`](governance/PRESEED-PM-SUMMARY.md)

```mermaid
flowchart LR
    V14["v1.4.0 · SHIPPED\nLocal-First RDE Baseline\nPulse & 500 Hz Forge\nHiyelxProgram & Studio"] --> F03["Faz 0–3 · DONE ✓\nADR 0009 · Hub SO-101/UR5e\nBridge HAL v2 · Kernel 50 Hz\nForge GPU Cam · Cortex · Ledger"]
    F03 --> F4SW["Faz 4 SW · DONE ✓\nhil-compare & sysid\nVercel Studio (ADR 0010)\nIDE Sync (ADR 0011) · PM Hub"]
    F4SW --> S12["Sprints S1–S2 · ACTIVE\nFreeze Connect/Vercel Parity\nGitHub Projects Sync\nSim/AI & Industrial Proof Pack"]
    S12 --> S34["Sprints S3–S4 · v2.0.0 GA\nEnergized SO-101 Bench Gate\nMeasured HIL RMSE Proof\nPyPI v2.0.0 & Pre-Seed Launch"]
    S34 --> V30["v3.0.0 · SEED TARGET\nHIYELX Cloud (Sovereign)\nForge GPU (MJWarp/Newton)\nROS 2 & Rust EtherCAT RT"]
```

---

## 1. Milestone Summary

| Milestone | Status | Core Deliverables | Exit Verification |
|---|---|---|---|
| **`v1.0.0` → `v1.4.0`** (`M0`) — Local-First Software Foundation | **Shipped** | Deterministic `RuntimeManager` (Kahn DAG, `safe_stop()`, `history.sqlite3`), Config v2/v3 & `FrameTree`, `CalibratedMotor` (`< 1e-4 rad`), 6-stage `HiyelxMotionService`, `HIYELX Pulse` + `HIYELX Forge` (500 Hz MuJoCo + `hiyelx verify`), `PolicyShield` + `LeRobot v2.1`, `HiyelxProgram` / `hiyelx.Machine`, 5 reference archetypes, and 4-section `HIYELX Studio` + `HIYELX Praxis`. | `1,037` Python tests + `128` Studio tests green, `0` Ruff/Pyright/TS errors, clean wheel verified. |
| **`v2.0.0` Software Core** (`M1` · Faz 0–4 SW) — Runtime Modules, Hub, HAL v2, Cortex, Vercel & IDE Sync | **Done** | [`ADR 0009`](decisions/0009-v2-product-family-runtime-modules-and-hal-v2.md) 7-module architecture, wheel-bundled Studio, `hiyelx probe/run/pull`, verified `SO-101` & `UR5e` Hub twins + `physics_profile.yaml`, HAL v2 + 50 Hz loop + `CommandArbitrator` + opt-in drivers (`Feetech`, `Dynamixel`, `Camera`, `IMU`), `Forge` GPU RGB-D camera, `Cortex` ONNX/Remote + `LeRobot v2.1`, `gRPC v1` + `systemd` deploy, `hil-compare`/`sysid`, [`ADR 0010`](decisions/0010-cloud-auth-rbac-and-community-hub.md) Vercel Studio/Community Hub, [`ADR 0011`](decisions/0011-studio-ide-workspace-project-sync.md) Studio↔IDE project sync, and `HIYELX Mission Control` (`pm/`). | `1,146` Python tests + Studio tests green, `0` Ruff/Pyright/TS errors, `pm_tool.py check` passing (`9/10` contracts verified; `CTR-009` awaits bench). |
| **`v2.0.0` Pre-Seed GA** (`M2` · Sprints `S1 → S4`) — Sim-to-Real Proof, Physical Bench & Launch | **In Progress** | **S1:** Finalize IDE/Studio Connect & Vercel parity + GitHub Projects sync. **S2:** Reproducible 1-command Physical-AI/Sim-to-Real & Industrial Commissioning proof packs. **S3:** Energized `SO-101`/`XL430` bench parity (`pytest -m hardware`) + measured `hil-compare` RMSE. **S4:** Tag `v2.0.0` OIDC PyPI GA release + Pre-Seed deck + 2-min demo video + Show HN launch. | Energized physical `SO-101`/`XL430` bench evidence (`CTR-009` verified) + clean bundled wheel → push tag `v2.0.0` for OIDC PyPI GA. |
| **`v3.0.0` Seed Target** (`M3`) — Sovereign Cloud, Parallel GPU & Hard-RT Fieldbus | **Deferred (Seed)** | Live **`HIYELX Cloud`** (OIDC/PKCE, Location/Team RBAC, opt-in mTLS Fleet Relay, self-hostable EU 2023/1230 audit archive), **`HIYELX Forge GPU`** (1,024-env `MuJoCo Warp / Newton` + soft bodies), live UR RTDE / `ROS 2` HAL bridge & 10+ Hub twins, and Rust/C++ `EtherCAT / CANopen` (`500 Hz–1 kHz`, `< 200 µs` p99 jitter). | 24-hour offline continuity + multi-team canary rollback + `RT-PREEMPT` jitter verification. |

---

## 2. Active Execution Plan (`S1 → S4` to `v2.0.0` Pre-Seed GA)

This is the authoritative, ordered execution sequence synchronized with [`pm/plan.yaml`](../pm/plan.yaml). Every task is owned by one of HIYELX's 6 functional departments and verified against [`pm/modules.yaml`](../pm/modules.yaml).

### Sprint `S1` — Software Freeze, Vercel/IDE Parity & GitHub Projects *(Current Focus)*

| Task ID | Department | Deliverable | Status | Exit Criteria |
|---|---|---|---|---|
| **`HX-103`** | Core Runtime & Safety | Finalize Studio-to-IDE Connect SDK self-healing & live `api-key.json` contract (`src/hiyelx/client.py`) | **Done** | Ruff, Pyright, Pytest, and `verify_clean_install.py` green with zero regression. |
| **`HX-402`** | Studio, IDE & Cloud UX | Finalize `PythonConnectPanel.tsx`, `project-folder-sync.test.tsx` & Vercel `build:cloud` parity | **Done** | `pnpm typecheck`, `pnpm test` (`165` tests), `pnpm build`, and `pnpm build:cloud` green. |
| **`HX-403`** | Studio, IDE & Cloud UX | Production smoke check on Vercel (`hiyelx.vercel.app`, Auth/RBAC, `/community`, `127.0.0.1:8765` loopback bridge & custom DNS when bound) | **In Progress (HTTP/SPA/CORS Verified)** | `hiyelx.vercel.app` 8 SPA routes, security headers, live bundle & StudioHost loopback handshake verified; interactive OAuth sign-in & custom domain DNS (`hiyelx.com`) remain. |
| **`HX-502`** | QA, Release & Integration | Activate GitHub Projects board & apply 20 `dept:*`/`mod:*`/`priority:*` labels via `pm_tool.py github-sync --apply` | **In Progress (Labels Synced)** | 20 labels live on `ulasusakli/hiyelx`; create GitHub Projects board (`Projects → New Project` or `gh auth refresh -s project`). |

### Sprint `S2` — Physical AI, Sim-to-Real & Industrial Commissioning Proof Pack *(Done)*

| Task ID | Department | Deliverable | Status | Exit Criteria |
|---|---|---|---|---|
| **`HX-205`** | Motion, Sim & Physical AI | Reproducible 1-command **Physical-AI & Sim-to-Real Proof Pack** (`scripts/verify_sim_ai_proof_pack.py`: `SO-101` + `UR5e` 20-seed 500 Hz `Forge` DR CI, 50 Hz `Cortex` + `Shield` fault injection, `LeRobot v2.1` export) | **Done** | Verified live: `SO-101` 20/20 (`2.83°` worst RMS), `UR5e` 20/20 (`3.15°` worst RMS), GPU RGB-D Cortex + Shield (`NaN`/collision/torque/E-Stop blocked), `LeRobot v2.1` valid. |
| **`HX-104`** | Core Runtime & Safety | **Industrial Commissioning & Reliability Proof** (`scripts/verify_industrial_commissioning.py`: `50/100 Hz` jitter & drift, `< 20 ms` reverse-DAG `safe_stop()`, SQLite WAL audit, `systemd` dry-run/auto-rollback) | **Done** | Verified live: `50 Hz` 0 overruns (`p99 1.16 ms`), `100 Hz` zero drift, `0.284 ms` reverse-DAG `safe_stop()`, WAL audit & `systemd` rollback green. |

### Sprint `S3` — Energized Physical Bench Sign-Off *(Sole Blocker to `v2.0.0` GA Tag)*

| Task ID | Department | Deliverable | Status | Exit Criteria |
|---|---|---|---|---|
| **`HX-302`** | Hardware, HAL & Hub | Consent-gated physical **`SO-101` (Feetech STS3215)** & **`XL430`** bench parity run (`pytest -m hardware`) | **To Do** | Real energized run (`Pulse → Forge → Physical SyncBus`) passes behind `Shield` + `Arbitrator` and archives raw trace. |
| **`HX-203`** | Motion, Sim & Physical AI | Calibrated `SO-101` **`hiyelx hil-compare`** & **`hiyelx sysid`** measured Real-to-Sim RMSE report | **Blocked (`HX-302`)** | Measured RMSE report & `sysid_measured` `physics_profile.yaml` archived; `CTR-009` promoted to `verified`; rendered in Studio `Observe`. |

### Sprint `S4` — `v2.0.0` Pre-Seed GA Public Release & Investor Launch

| Task ID | Department | Deliverable | Status | Exit Criteria |
|---|---|---|---|---|
| **`HX-503`** | QA, Release & Integration | Bundled-wheel verification & **`v2.0.0` Git Tag → OIDC PyPI GA Release** | **Blocked (`HX-302`, `HX-203`)** | Clean-install bundled Studio wheel green on fresh venv; `uvx hiyelx run so-101` works directly from PyPI. |
| **`HX-601`** | Pre-Seed, Community & GTM | Finalize **Pre-Seed Pitch Deck** (Architecture, Sim-to-Real RMSE evidence & 6-Department Mission Control governance) | **In Progress** | Deck embeds [`PRESEED-PM-SUMMARY.md`](governance/PRESEED-PM-SUMMARY.md), Mission Control snapshot, and measured bench RMSE. |
| **`HX-602`** | Pre-Seed, Community & GTM | Record unedited 2-minute Sim-to-Real demo (`IDE + Studio → 500 Hz Forge → Physical SO-101`) | **To Do** | Identical `HiyelxProgram` shown running across simulation and physical robot behind `HIYELX Shield`. |
| **`HX-603`** | Pre-Seed, Community & GTM | Publish **`v2.0.0` GA** announcement & Show HN onboarding kit | **To Do** | Clear <5-minute developer funnel from `hiyelx.com` (Vercel) to `uvx hiyelx run so-101`. |

---

## 3. Completed Software Foundation Breakdown (`v2.0.0` Faz 0–4 SW · **Done**)

| Track | Deliverable | Status | Verified Outcome |
|---|---|---|---|
| **Faz 0 (0.1–0.4)** | `ADR 0009` Product Family & 7-Module Taxonomy, `hiyelx probe`, wheel-bundled Studio, `hiyelx run`, OIDC `.github/workflows/release.yml` | **Done** | Isolated bundled wheel & `verify_clean_install.py` green. |
| **Faz 1 (1.1–1.4)** | `physics_profile.yaml`, verified `SO-101` & `UR5e` Hub twins, signed offline `hiyelx pull` | **Done** | Both twins pass 20/20-seed 500 Hz Forge DR CI 100% offline. |
| **Faz 2 (2.1–2.4)** | HAL v2 contracts, 50/100 Hz monotonic loop & `< 20 ms` watchdog, lease `CommandArbitrator`, opt-in `Feetech`/`Dynamixel`/`Camera`/`IMU` drivers | **Done** | Full compliance, race-condition, and failure-path test suites green. |
| **Faz 3 (3.1–3.3)** | `Forge` GPU offscreen RGB-D camera, `Cortex` ONNX/Remote + `TemporalEnsembler` + `LeRobot v2.1`, `gRPC v1`, local `hiyelx mcp`, `hiyelx deploy systemd` | **Done** | 50 Hz closed-loop policy behind `Shield`, gRPC v1, and SSH/systemd rollback verified. |
| **Faz 4.1–4.3** | Consent-gated bench harness (`pytest -m hardware`), `hiyelx hil-compare` & `hiyelx sysid`, Studio `Observe` Shield/RMSE proof cards | **Done (SW)** | Verified with fake-transport & Forge replay; ready for physical bench capture (`S3`). |
| **Faz 4.4 (`ADR 0010`)** | Hosted Vercel Studio (`hiyelx.com` / `app.hiyelx.com`), Supabase Auth/RBAC, Community Hub & per-account tenant isolation | **Done** | Deployed on Vercel with opt-in `--allow-origin` loopback bridge to `127.0.0.1:8765`. |
| **Faz 4.5 (`ADR 0011`)** | Bidirectional Studio ↔ IDE project folder sync (`hiyelx.yaml`, `poses.yaml`, `routes/*.yaml`, AST `scenes/*.py` runner, Zero-Install `uvx`) | **Done** | Single IDE project root synced live with Studio 3D Operate & Code tree. |
| **Faz 4.6 (`pm/`)** | **HIYELX Mission Control** — 6-department governance, 11-module DAG & 10-contract checker (`scripts/pm_tool.py`), interactive dashboard & CI gate | **Done** | `pm_tool.py check` enforced on every PR in `.github/workflows/ci.yml`. |

---

## 4. Explicit Out-of-Scope Boundaries for `v2.0.0` (Focused Discipline)

- **No Cloud Remote MCP / ChatGPT OAuth Gateway Detour:** Local `hiyelx mcp` remains a minimal, read-only-by-default local diagnostic utility (`src/hiyelx/mcp/server.py`); Pre-Seed engineering stays 100% focused on **Physical AI (`Cortex` + `Shield`), high-fidelity Sim-to-Real (`Forge` + `Bridge`), industrial execution accuracy (`Kernel` + `Motion`), and developer IDE/Studio workflow**.
- **Deferred to `v3.0.0` Seed:** Live multi-tenant `HIYELX Cloud` fleet backend (mTLS Fleet Relay, cloud GPU CI, EU 2023/1230 compliance archive), `HIYELX Forge GPU` 1,024-env `MuJoCo Warp / Newton` + soft bodies, native Rust/C++ `EtherCAT / CANopen` `1 kHz` bridge, and large (`>2`) Hub twin / `ROS 2` HAL bridge ecosystem.

---

## 5. Engineering Governance & Risk Register

Managed continuously via [`pm/risks.yaml`](../pm/risks.yaml) and validated in CI by `uv run python scripts/pm_tool.py check`:

| Risk | Mitigation & Enforcement |
|---|---|
| **Sim-to-Real Credibility Gap (`RSK-001`)** | Never claim Sim-to-Real fidelity from simulation alone; block `v2.0.0` tag until `HX-302` (`pytest -m hardware`) and `HX-203` (`hiyelx hil-compare` measured RMSE) pass. |
| **Cross-Module Studio ↔ Runtime Drift (`RSK-002`)** | Enforce `CTR-006` & `CTR-007` via automated Studio Vitest + Python `StudioHost` sync tests and `pm_tool.py check` on every PR. |
| **Core Dependency Bloat (`RSK-003`)** | Keep `mujoco`, `dynamixel-sdk`, `pyserial`, `onnxruntime`, `opencv-python`, `pin`, and `pm/` strictly out of core runtime wheel dependencies; enforce via `scripts/verify_clean_install.py`. |
| **Cloud Lock-In Creep (`RSK-004`)** | Enforce `ADR 0002` & `ADR 0009` — every Runtime module and bundled Studio feature operates 100% offline on `127.0.0.1`. |
| **Unverified Safety Claims (`RSK-005`)** | Keep non-certified safety disclosures explicit in `README.md`, `PRESEED.md`, `SECURITY.md`, and `PolicyShield` contracts. |

---

For module-by-module ownership see [`docs/architecture/preseed-modules.md`](architecture/preseed-modules.md). For daily project management commands see [`docs/governance/PM-OPERATING-GUIDE.md`](governance/PM-OPERATING-GUIDE.md).
