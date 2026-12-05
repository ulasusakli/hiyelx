# HIYELX System Architecture (`v1.0` Contract)

**Core Thesis:** *Change the hardware, not the application.*

HIYELX is structured as a **local-first modular monolith** in Python 3.12+ paired with a strictly decoupled TypeScript Studio UI. Studio designs, plans, simulates, and observes; **HIYELX Runtime is the sole execution and hardware authority.**

---

## 1. Layered Architecture

```mermaid
flowchart TB
    Studio["HIYELX Studio (studio-app/)\nConfigure · Motion · Simulate · Observe"]
    Host["StudioHost (127.0.0.1:0 · Capability Token)\nSSE Telemetry · Replay · Forge RPC · Motion RPC · PolicyShield RPC"]

    subgraph Core["HIYELX Core (src/hiyelx/)"]
        Config["Config v2/v3 & Project Engine\nhiyelx.yaml · URDF · Manifests"]
        Motion["Kinematics & 6-Stage Motion\nHIYELXSolver · HiyelxMotionService · TOPP-RA"]
        Policy["Physical-AI & Data Pipeline\nPolicyShield · PolicyRunner · LeRobot v2.1"]
        Runtime["Runtime Manager & Operations\nKahn DAG · RB-1 Deadlines · RB-2 safe_stop() · Unix Socket"]
        Store["Local Persistence\nhistory.sqlite3 (SQLite WAL) · Plan Snapshots"]
        SDK["External Driver SDK\nModelRegistry · Compliance Harness · Scaffold"]
    end

    subgraph HAL["Hardware & Physics Abstraction Layer (HAL)"]
        Sim["Simulation Backends\nHIYELX Pulse (Kinematic) · HIYELX Forge (MuJoCo) · PyBullet"]
        RPC["Loopback gRPC Boundary\nproto/hiyelx/v1"]
        HW["Hardware Drivers (Opt-In)\nDYNAMIXEL XL430 · External Drivers"]
    end

    Studio <-->|"127.0.0.1 + X-HIYELX-Studio-Capability"| Host
    Host --> Core
    Config --> Runtime
    Motion --> Runtime
    Policy --> Runtime
    Policy --> Sim
    Runtime --> Store
    SDK --> Runtime
    Runtime --> HAL
```

---

## 2. Core Subsystems (`src/hiyelx/`)

| Package | Responsibility | Key Guarantees |
|---|---|---|
| `hiyelx.resources` / `hiyelx.core` | Resource identity, explicit lifecycle state machine (`CREATED → STARTING → RUNNING → STOPPING → STOPPED / FAILED`), vendor-neutral health & capabilities | Deterministic state transitions; no implicit I/O at construction |
| `hiyelx.components` / `hiyelx.presets.sim` | Vendor-neutral `Motor` contract + 6 simulation presets (`SimServo`, `SimBLDC`, `SimGripper`, `SimIMU`, `SimEncoder`, `SimRangeSensor`) | Identical SI units (`rad`, `rad/s`, `N·m`, `m`) across sim and hardware |
| `hiyelx.config` (`v2`, `v3`) | Strict fail-closed Pydantic v2 schemas for `robot.yaml` (`v2`) and Multi-Part `hiyelx.yaml` (`v3`: Main/Sub/Remote Parts, Fragments, Services, Triggers, Jobs, Maintenance Windows) | `extra="forbid"`, strict types, zero dynamic Python imports from YAML |
| `hiyelx.models` / `hiyelx.sdk` | Instance-local `ModelRegistry`, `register_motor_driver`, software-only compliance harness, and `hiyelx scaffold motor-driver` | External drivers never require editing HIYELX core |
| `hiyelx.runtime` | Kahn DAG topological startup, rollback on partial failure, reverse-order shutdown, RB-1 deadlines, RB-2 ordered `safe_stop()`, private `0700` Unix-socket owner, SQLite WAL `history.sqlite3` | Local-first, deterministic, fail-closed on corruption or unsafe permissions |
| `hiyelx.rpc` | Versioned loopback gRPC Motor service (`proto/hiyelx/v1`) and centralized domain-to-gRPC status mapping | Strict transport isolation |
| `hiyelx.kinematics` / `hiyelx.motion` / `hiyelx.simulation` | Branded SE(3) kinematics + `tool0`, 6-stage hybrid planner, signed `MotionPlanSnapshot`, `RuntimeMotionExecutor`, `HIYELX Pulse` & `HIYELX Forge` (MuJoCo), `hiyelx verify` CI | See [`motion-and-simulation.md`](motion-and-simulation.md) |
| `hiyelx.policy` | Fail-closed `PolicyShield`, 50 Hz `PolicyRunner`, zero-dep LeRobot `v2.1` recorder/exporter/validator, and `POST /api/v1/policy/shield` bridge | See [`ADR 0006`](../decisions/0006-policy-shield-and-lerobot-pipeline.md) |
| `hiyelx.studio` | Local-only `StudioHost` (`127.0.0.1`), 15–30 Hz SSE telemetry, `history.sqlite3` Replay, and Forge / Motion / PolicyShield RPC endpoints | See security contract below |

---

## 3. Local Security & Transport Contract (`StudioHost`)

Every `hiyelx studio` session enforces defense-in-depth on loopback:

1. **IPv4 Loopback Only:** Binds strictly to `127.0.0.1` with an OS-assigned ephemeral port (`port=0`).
2. **Ephemeral 256-Bit Capability Token:** Generated via `secrets.token_urlsafe(32)`, passed once in `#capability=<token>`, stripped immediately via `history.replaceState`, held in an in-memory closure, and sent on every `/api/v1/*` request as `X-HIYELX-Studio-Capability` (verified with `secrets.compare_digest`).
3. **DNS Rebinding, Body Bounds & CSRF Guards:** Invalid `Host` returns `421`; invalid `Origin` or capability returns `403`; POST bodies are strictly limited to allow-listed RPC endpoints (`/api/v1/simulation/forge`, `/api/v1/motion/plan`, `/api/v1/policy/shield`) with bounded size caps; strict `CSP`, `X-Frame-Options: DENY`, and `Cache-Control: no-store`.
4. **Bounded Telemetry:** 15–30 Hz SSE streams enforce monotonic sequence numbers, bounded ring buffers, deterministic drop-oldest backpressure, and explicit stale/disconnected signaling.

---

## 4. Safety & Real-Time Boundary

- **Best-Effort Software Baseline:** Operation deadlines, Pre-Flight gates, `PolicyShield`, and `safe_stop()` provide deterministic software reliability — **not** certified functional safety (ISO 13849 / IEC 61508).
- **Hard Real-Time Boundary:** Python `asyncio` does not guarantee deterministic sub-millisecond control loops. High-frequency closed-loop servo control belongs in MCU firmware or future isolated Rust/C++ native adapters (`v2.0`).
