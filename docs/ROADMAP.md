# HIYELX Roadmap (`v1.0` → `v2.0`)

**North Star:** *Change the hardware, not the application.*  
**Current Stage:** **`v1.0` Ready** — Local-First RDE, `HIYELX Forge` (MuJoCo), Robotics CI/CD & `PolicyShield` Core Complete.

```mermaid
flowchart LR
    V10["v1.0 · CURRENT (READY)\nLocal-First RDE\nHIYELX Forge (500 Hz MuJoCo)\n6-DOF Motion & Real-to-Sim\nPolicyShield + LeRobot v2.1"] --> V15["v1.5 · NEXT\nReal Hardware & Edge Deploy\nXL430 + STM32/CAN Bench\nhiyelx deploy SSH/systemd\nUSB Camera & IMU HAL"]
    V15 --> V20["v2.0 · TARGET PLATFORM\nONNX/TRT Policy Adapter\nCloud Auth & Team RBAC\nOpt-In mTLS Fleet Relay\nRegistry & Rust/C++ RT"]
```

---

## Milestone Matrix

| Milestone | Status | Core Deliverables | Exit Gate |
|---|---|---|---|
| **`v1.0` — Public Local-First RDE** | **Ready** | Deterministic Runtime (Kahn DAG, gRPC, `history.sqlite3`), Config v2/v3, External Driver SDK, 6-stage `HiyelxMotionService` (TOPP-RA / BiRRT-Connect / CHOMP), **`HIYELX Forge`** 500 Hz MuJoCo behind HAL, `hiyelx verify` DR CI/CD, Real-to-Sim (`Observe → Forge`), **`PolicyShield` + `PolicyRunner` + LeRobot `v2.1`**, CAD WebGL2 3D Studio. | `971` Python + `72` Studio tests, `0` lint/type errors, clean wheel verified, Ubuntu & macOS CI green. |
| **`v1.5` — Hardware & Edge Deployment** | **Next** | Opt-in physical bench acceptance (`HCA-HW-1`: DYNAMIXEL XL430-W250-T + STM32F4/CAN), real SSH/`systemd` `hiyelx deploy` on Linux edge targets, shareable `routes/*.yaml`, reference USB Camera & Serial IMU HAL drivers. | Identical application code verified on simulation and physical bench hardware. |
| **`v2.0` — Pre-Seed Platform** | **Target** | Optional `OnnxPolicyAdapter` (`hiyelx[onnx]`), production `auth.hiyelx.com` (OIDC/PKCE) + multi-user Location (Team) RBAC, opt-in mTLS Fleet Relay & Canary Rollout, verified Community Template/Driver Registry (`hiyelx registry publish`), selective Rust/C++ RT bridge (`500 Hz–1 kHz`). | Offline robot continuity proven under network cut + multi-team RBAC & canary audit. |

---

## Non-Negotiable Invariants

1. **Local-First Forever:** Cloud capabilities remain strictly opt-in; the local robot runtime never requires internet or an external control plane.
2. **HAL & Brand Isolation:** Third-party physics, ML, and hardware SDKs stay behind HAL; Studio digital twins render under **HIYELX Robotics** branding.
3. **Honest Safety & Hardware Claims:** Software `safe_stop()` and `PolicyShield` are deterministic engineering baselines (not certified ISO 13849 / IEC 61508 safety); physical acceptance always requires explicit bench evidence.

For detailed WBS, KPIs, and risk register, see [`docs/PROJECT_PLAN.md`](PROJECT_PLAN.md).
