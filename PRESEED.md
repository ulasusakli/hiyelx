# HIYELX Pre-Seed Operating Contract

## North Star

> **Change the hardware, not the application.**

HIYELX exposes stable, vendor-neutral application APIs and configuration contracts (`hiyelx.yaml`) that behave identically across kinematic simulation (`HIYELX Pulse`), rigid-body physics (`HIYELX Forge`), and real hardware. Vendor SDKs and transport assumptions remain strictly behind the Hardware Abstraction Layer (HAL).

---

## Current Program Position (`v1.0` Ready)

HIYELX has completed its **`v1.0` Local-First RDE** milestone — including optional 500 Hz MuJoCo rigid-body physics (`HIYELX Forge`), headless Robotics CI/CD (`hiyelx verify`), Real-to-Sim incident replay, and the core **Physical-AI `PolicyShield` + LeRobot `v2.1` runtime data pipeline** — and is advancing into physical bench validation (`v1.5`) and opt-in fleet platform capabilities (`v2.0`):

| State | Milestone | Focus |
|---|---|---|
| **DONE (`v0.8`)** | Engineering Baseline | Local-first Core Runtime, Kahn DAG lifecycle, gRPC boundary, `history.sqlite3` Replay, External Driver SDK, Config v2/v3, 6-stage `HiyelxMotionService` (TOPP-RA / BiRRT-Connect / CHOMP), SE(3) `tool0` kinematics, CAD WebGL2 3D Studio, clean `Workspace → Location (Team) → Machine` hierarchy. |
| **DONE (`v1.0`)** | Public Local-First RDE | **`HIYELX Forge`** (500 Hz MuJoCo behind HAL, 1:1 URDF/conveyor MJCF, Computed Torque/PID/Impedance, Wrist F/T, `condim="4"` grasping), 3-pane 6-DOF Motion Studio + Python RPC bridge, headless `hiyelx verify` Domain Randomization CI/CD, Real-to-Sim (`Observe → Forge`), **`PolicyShield` + `PolicyRunner` + LeRobot `v2.1` pipeline**, verified clean wheel & Studio desktop/cloud bundles (`971` Python + `72` Studio tests). |
| **NEXT (`v1.5`)** | Hardware & Field Deployment | Opt-in physical bench acceptance (`HCA-HW-1`: DYNAMIXEL XL430-W250-T + STM32F4/CAN), real SSH/`systemd` `hiyelx deploy` on Linux edge targets, shareable `routes/*.yaml` motion packages, reference USB Camera & Serial IMU HAL drivers. |
| **TARGET (`v2.0`)** | Pre-Seed Platform | Concrete ONNX/TensorRT `PolicyProtocol` adapter (`hiyelx[onnx]`), production `auth.hiyelx.com` (OIDC/PKCE) + multi-user Location (Team) RBAC, opt-in mTLS Fleet Relay & Canary Rollout, verified Community Template & Driver Registry, selective Rust/C++ RT bridge (`500 Hz–1 kHz`). |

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
