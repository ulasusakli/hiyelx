# HIYELX Pre-Seed Operating Charter (`v2.0.0` GA Track)

## North Star

> **Change the hardware, not the application.**

HIYELX is a **local-first, hardware-agnostic Open Robotics Runtime, Sim-to-Real Verification Engine, and Developer Workbench**. We do not manufacture robot hardware or train proprietary frontier foundation models; instead, HIYELX unifies existing open-source and industrial robots with deterministic HAL execution, calibrated 500 Hz rigid-body simulation (**`HIYELX Forge`**), fail-closed policy safety (**`HIYELX Shield`**), and ergonomic Python/Agent workflows (**`HiyelxProgram`** / **`hiyelx.Machine`**) under one offline-capable standard.

---

## 1. Product Family ([`ADR 0009`](docs/decisions/0009-v2-product-family-runtime-modules-and-hal-v2.md))

| Product | Role | Target Release | License / Model |
|---|---|---|---|
| **HIYELX Runtime** | Local-first execution authority: **`Kernel` · `Bridge` · `Shield` · `Motion` · `Pulse & Forge` · `Cortex` · `Ledger`**. | **`v2.0.0` (Pre-Seed GA)** | Apache-2.0 Open Core |
| **HIYELX Studio** | Zero-setup `127.0.0.1` 3D RDE (`Configure · Connect · Operate · Observe`), **`HIYELX Praxis`** planner, live IDE sync, and `Replay in Forge` — wheel-bundled for single-command startup. | **`v2.0.0` (Pre-Seed GA)** | Apache-2.0 (Local) |
| **HIYELX Hub** | Open Robotics registry of calibrated digital twins (`SO-101`, `UR5e`, plus 5 `@hiyelx` reference platforms) with `physics_profile.yaml` and verified HAL drivers. | **`v2.0.0` (Pre-Seed GA)** | Open Community + Verified |
| **HIYELX Cloud** | Opt-in, self-hostable (on-prem/VPC) multi-team RBAC, cloud GPU DR CI, mTLS fleet rollout, and compliance audit archive. | **`v3.0.0` (Seed Target)** | Commercial Enterprise |

Shared developer surface: **HIYELX SDK & CLI** (`uvx hiyelx`, `hiyelx probe`, `hiyelx run`, `HiyelxProgram`, `RobotCell`, `hiyelx.Machine`).

---

## 2. Current Position & Execution Plan

- **Verified Software Baseline (`v2.0.0` Pre-Seed GA Candidate — Faz 0–4 Software Complete):** `1,122+` automated Python tests (`2` opt-in `-m hardware` XL430 & SO-101 tests skipped unless explicitly selected), `143` Studio tests (`30` suites), zero Ruff/Pyright/TypeScript errors, wheel-bundled Studio (`scripts/bundle_studio_web.py`), `hiyelx probe|pull|run|hil-compare|sysid|mcp|deploy`, calibrated `SO-101` & `UR5e` Hub twins, HAL v2 drivers, Forge GPU RGB-D camera, Cortex ONNX/Remote policies, Studio `Observe` Shield/RMSE proof cards, and isolated clean-install verification. Energized physical `SO-101` / `XL430` bench capture (`pytest -m hardware`) remains the final hardware sign-off gate before tagging `v2.0.0`.
- **Active Milestone Track:** Executing **Faz 1 → Faz 4** toward **`v2.0.0` (Pre-Seed GA)** — full milestone matrix, WBS, exit gates, and `v3.0.0` out-of-scope boundaries live in a single source of truth at [**`docs/ROADMAP.md`**](docs/ROADMAP.md).
- **Module Catalog:** Detailed package ownership and maturity live in [**`docs/architecture/preseed-modules.md`**](docs/architecture/preseed-modules.md).

---

## 3. Non-Negotiable Engineering Invariants

1. **Local-First Forever:** Runtime, Motion, `HIYELX Pulse`, `HIYELX Forge`, `HIYELX Shield`, `HIYELX Cortex`, `hiyelx.Machine`, and `history.sqlite3` operate 100% offline with zero required cloud service, internet connection, or external control plane.
2. **Single Execution Authority:** Studio configures, visualizes, and observes; Runtime is the sole process authorized to lock hardware, apply joint calibration, arbitrate control leases, and enforce `safe_stop()`.
3. **HAL & Brand Isolation:** Third-party SDKs (`mujoco`, `dynamixel_sdk`, `scservo_sdk`, `onnxruntime`, `cv2`, future GPU/fieldbus libraries) remain strictly behind optional extras and HAL adapters.
4. **Design vs. Machine Separation:** Shared geometry, URDF/MJCF, and calibrated `physics_profile.yaml` live in immutable `HIYELX Hub` (`RobotDesign`) packages; per-machine port bindings (`bind_to`), spatial mount offsets (`frame`), and physical `calibration` stay strictly in `robot.yaml` / `hiyelx.yaml`.
5. **Fail-Closed Contracts:** Unknown schema fields, cyclic frame trees, tampered motion snapshots, lease conflicts, invalid LeRobot datasets, and unsafe policy chunks (`NaN`, collision, singularity, torque breach) fail closed immediately.
6. **Honest Safety & Hardware Claims:** `HIYELX Shield`, Pre-Flight gates, and `safe_stop()` are a deterministic best-effort software engineering baseline — **not** certified functional safety (ISO 13849 / IEC 61508). Physical hardware readiness always requires explicit opt-in bench evidence (`pytest -m hardware`).

---

## 4. Mandatory Quality Gate

Every change merges only when all applicable local verification gates pass with zero weakened checks:

```bash
uv run ruff check .
uv run pyright
TMPDIR=/tmp uv run pytest
TMPDIR=/tmp uv run python scripts/verify_clean_install.py
pnpm --dir studio-app typecheck && pnpm --dir studio-app test && pnpm --dir studio-app build && pnpm --dir studio-app build:cloud
```
