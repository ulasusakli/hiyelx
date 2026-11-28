# HIYELX Roadmap (`v0.8` → `v2.0` Pre-Seed)

**North Star:** *Change the hardware, not the application.*  
**Current Stage:** **`v0.8` (Pre-Seed Engineering Baseline)** — entering structured Founder Account Project Management.

```mermaid
flowchart LR
    V08["v0.8 · CURRENT\nPre-Seed Baseline\nLocal-First Runtime\n6-Stage Motion\nCAD 3D Studio"] --> V10["v1.0 · Weeks 1–4\nPublic Local-First RDE\nLive MuJoCo/PyBullet\nClean Docs & Release"]
    V10 --> V15["v1.5 · Weeks 5–10\nReal Hardware & Deploy\nXL430 + STM32/CAN\nhiyelx deploy SSH"]
    V15 --> V20["v2.0 · Weeks 11–20\nPre-Seed Platform\nCloud Console & RBAC\nRegistry & Physical-AI"]
```

---

## Milestone Matrix

| Milestone | Target Window | Core Deliverables | Exit Gate |
|---|---|---|---|
| **`v0.8` — Engineering Baseline** *(Current)* | Completed | Local-first Core Runtime, Kahn DAG, gRPC, `history.sqlite3` Replay, External Driver SDK, Config v2/v3, 6-stage Motion (`TOPP-RA`, `BiRRT-Connect`, `CHOMP`), URDF `tool0` + CAD WebGL2 3D Studio, 3-tier `Workspace → Location (Team) → Machine`, Official/Community Templates & Working Environment. | `949` Python tests + `64` Studio tests + strict `ruff`/`pyright`/`tsc` green. |
| **`v1.0` — Public Local-First RDE** *(Next)* | Weeks 1–4 | Minimal v1.0 documentation & ADRs, Founder GitHub Project Board, server-side MuJoCo/PyBullet live Studio telemetry stream (contact force & torque), hardened wheel + desktop/web release artifacts, `v1.0.0` GitHub Release. | Zero-friction 10-minute external quickstart + 100% green Ubuntu & macOS CI. |
| **`v1.5` — Hardware & Field Deployment** | Weeks 5–10 | Opt-in physical bench acceptance (`HCA-HW-1`: DYNAMIXEL XL430-W250-T + STM32F4/CAN), `hiyelx deploy` SSH/`systemd` provisioning, shareable `routes/*.yaml` motion packages, reference USB Camera & Serial IMU HAL drivers. | Identical application code verified on simulation and real bench hardware. |
| **`v2.0` — Pre-Seed Platform Milestone** | Weeks 11–20 | Real `auth.hiyelx.com` (OIDC/PKCE) + `app.hiyelx.com` multi-user Location (Team) RBAC, opt-in mTLS Fleet Relay & Canary Rollout (with auto-rollback on `safe_stop()`), verified Community Template/Driver Registry (`hiyelx registry publish`), Physical-AI Policy Runtime (ONNX/TensorRT + Safety Shield), selective Rust/C++ RT bridge (`500 Hz–1 kHz`). | Offline robot continuity proven under network cut + multi-team RBAC & canary audit. |

---

## Non-Negotiable Invariants Across All Releases

1. **Local-First Forever:** `v2.0` cloud capabilities are strictly opt-in; the local robot runtime never requires internet or cloud services to operate.
2. **HAL Isolation & HIYELX Robotics Identity:** Third-party hardware SDKs stay behind HAL; Studio simulation twins always render under **HIYELX Robotics** branding.
3. **Honest Safety & Hardware Claims:** Software `safe_stop()` is a deterministic engineering baseline, never certified functional safety; physical acceptance is always separately evidenced.

For detailed Work Breakdown Structure (WBS), sprint governance, KPIs, and risk management, see [`docs/PROJECT_PLAN.md`](PROJECT_PLAN.md).
