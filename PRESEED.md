# HIYELX Pre-Seed Operating Contract

## North Star

> **Change the hardware, not the application.**

HIYELX exposes stable, vendor-neutral application APIs and configuration contracts (`hiyelx.yaml`) that behave identically across kinematic simulation (`HIYELX Pulse`), rigid-body physics (`HIYELX Forge`), and real hardware. Vendor SDKs and transport assumptions remain strictly behind the Hardware Abstraction Layer (HAL).

---

## Current Program Position (`v1.1` Ready — Built on Tagged `v1.0.0`)

HIYELX has shipped its tagged **`v1.0.0` Local-First RDE** milestone and completed the **`v1.1` Single-Source `RobotDesign` & Scoped Design Library** release — adding canonical URDF + mesh design packages, branching `HIYELX Forge` / Three.js STL/GLB rendering, file-backed `Local / Workspace / Community` libraries, and `bind_to` + physical `calibration` scaffolding — and is advancing into runtime calibration & multi-limb kinematics (`v1.2`), physical bench validation (`v1.5`), and opt-in fleet platform capabilities (`v2.0`):

| State | Milestone | Focus |
|---|---|---|
| **DONE (`v0.8`)** | Engineering Baseline | Local-first Core Runtime, Kahn DAG lifecycle, gRPC boundary, `history.sqlite3` Replay, External Driver SDK, Config v2/v3, 6-stage `HiyelxMotionService` (TOPP-RA / BiRRT-Connect / CHOMP), SE(3) `tool0` kinematics, CAD WebGL2 3D Studio, clean `Workspace → Location (Team) → Machine` hierarchy. |
| **DONE (`v1.0.0`)** | Public Local-First RDE (Tagged) | **`HIYELX Forge`** (500 Hz MuJoCo behind HAL, 1:1 URDF/conveyor MJCF, Computed Torque/PID/Impedance, Wrist F/T, `condim="4"` grasping), 3-pane 6-DOF Motion Studio + Python RPC bridge, headless `hiyelx verify` Domain Randomization CI/CD, Real-to-Sim (`Observe → Forge`), **`PolicyShield` + `PolicyRunner` + LeRobot `v2.1` pipeline**. |
| **DONE (`v1.1`)** | Single-Source `RobotDesign` & Scoped Library | Canonical `design.yaml` + branching `urdf_tree` + `mounts` + `assets`, URDF/xacro importer & `hiyelx design` CLI, branching Forge MJCF compiler with STL/GLB meshes, Three.js mesh loader, file-backed `Local / Workspace / Community` `LibraryProvider` (strict `workspace_id` isolation), `hiyelx.yaml` v2 `design_ref` / `bind_to` / `calibration`, bimanual starter preset, Studio `DesignLibraryPanel` (`982` Python + `80` Studio tests, clean wheel & desktop/cloud Studio bundles). |
| **NEXT (`v1.2`)** | Runtime Binding & Multi-Limb Kinematics | Enforce `calibration` (`zero_offset_rad`, `direction`, `trim_rad`) & `bind_to` inside `RuntimeManager` + HAL, multi-limb kinematic groups (`left_arm` / `right_arm`) & cross-branch self-collision in `HIYELXSolver` / `HiyelxMotionService`, interactive Studio Guided Calibration Wizard, shareable `routes/*.yaml`. |
| **HARDWARE (`v1.5`)** | Hardware & Edge Deployment | Opt-in physical bench acceptance (`HCA-HW-1`: DYNAMIXEL XL430-W250-T, Feetech STS3215 / SO-101, STM32F4/CAN), real SSH/`systemd` `hiyelx deploy` + `hiyelx hardware preflight` on Linux edge targets, reference USB Camera & Serial IMU HAL drivers bound to `mounts`, HIL Real-to-Sim error reports. |
| **TARGET (`v2.0`)** | Pre-Seed Platform | Concrete ONNX/TensorRT `PolicyProtocol` adapter (`hiyelx[onnx]`), production `auth.hiyelx.com` (OIDC/PKCE) + multi-user Location (Team) RBAC, opt-in mTLS Fleet Relay & Canary Rollout, remote-synced verified Community Registry, selective Rust/C++ RT bridge (`500 Hz–1 kHz`). |

See [`docs/PROJECT_PLAN.md`](docs/PROJECT_PLAN.md) and [`docs/ROADMAP.md`](docs/ROADMAP.md) for the authoritative phase schedule, Work Breakdown Structure (WBS), exit gates, and risk register.

---

## Non-Negotiable Engineering Invariants

1. **Local-First Forever:** The Python `hiyelx` runtime, Motion Service, `PolicyShield`, `safe_stop()`, and `history.sqlite3` must always operate 100% locally with zero required cloud service, internet connection, or external control plane.
2. **Single Execution Authority:** Studio designs, plans, simulates, and observes; Runtime is the sole process authorized to lock devices, arbitrate commands, and enforce `safe_stop()`.
3. **HAL & Brand Isolation:** Vendor SDKs (`mujoco`, `dynamixel_sdk`, future ML/hardware SDKs) live strictly behind HAL adapters. All Studio 3D Simulation and Motion Planning twins render under **HIYELX Robotics** branding.
4. **Fail-Closed Contracts:** Unknown config schemas, tampered `MotionPlanSnapshot` signatures, invalid LeRobot datasets, and unsafe policy chunks (`NaN`, collision, singularity, torque breach) fail closed — never silently coerce or auto-recover.
5. **Honest Safety Boundary:** Pre-Flight gates, `PolicyShield`, collision clearance checks, and `safe_stop()` are a deterministic best-effort software engineering baseline. HIYELX does **not** claim certified functional safety (e.g., ISO 13849 / IEC 61508) or hard real-time guarantees in Python user space.
6. **Honest Hardware Claims:** Software tests and MuJoCo simulation never substitute for physical hardware acceptance. Physical validation claims require explicit opt-in bench evidence.

---

## Delivery Quality Gate

Every change merges only when all local gates pass with zero weakened checks:

```bash
uv run ruff check src tests scripts
uv run pyright
TMPDIR=/tmp uv run pytest
TMPDIR=/tmp uv run python scripts/verify_clean_install.py
cd studio-app && pnpm typecheck && pnpm test && pnpm build && pnpm build:cloud
```
