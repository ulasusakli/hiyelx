# HIYELX System Architecture

**Core Thesis:** *Change the hardware, not the application.*

HIYELX is designed as a **local-first modular monolith** in Python 3.12+ (`src/hiyelx/`) paired with a decoupled TypeScript/React Studio workbench (`studio-app/`) and an async Python client SDK (`hiyelx.Machine`). Studio configures, plans, simulates, and observes; **HIYELX Runtime is the sole execution and hardware authority.**

---

## 1. Layered Architecture

```mermaid
flowchart TB
    SDK["hiyelx.Machine Python SDK\n(VS Code · Cursor · Terminal)"]
    Studio["HIYELX Studio (studio-app/)\nConfigure · Connect · Operate · Observe"]
    Host["StudioHost & LiveMachineControlStore (127.0.0.1:0 · 256-Bit Capability)\nMachine State/Command · Motion RPC · Forge RPC · Library RPC · PolicyShield · SSE"]

    subgraph Core["HIYELX Core (src/hiyelx/)"]
        Config["Config v2/v3 & Component Frame System\nrobot.yaml · hiyelx.yaml · FrameTree"]
        Design["RobotDesign Registry & Calibration\ndesign.yaml · LibraryProvider · CalibratedMotor"]
        Motion["Kinematics & Frame-Aware 6-Stage Motion\nHIYELXSolver · MultiLimb · BiRRT · CHOMP · TOPP-RA"]
        Policy["Physical-AI & Data Pipeline\nPolicyShield · PolicyRunner · LeRobot v2.1"]
        Runtime["Runtime Manager & Safety Kernel\nKahn DAG · Operation Deadlines · Reverse-DAG safe_stop() · Unix Socket"]
        Store["Local Persistence\nhistory.sqlite3 (SQLite WAL) · Signed Plan Snapshots"]
        DriverSDK["External Driver SDK\nModelRegistry · Compliance Harness · Scaffold"]
    end

    subgraph HAL["Hardware & Physics Abstraction Layer (HAL)"]
        Sim["Simulation Backends\nHIYELX Pulse (50 Hz) · HIYELX Forge (500 Hz MuJoCo) · PyBullet"]
        RPC["Loopback gRPC Boundary\nproto/hiyelx/v1"]
        HW["Hardware Drivers (Opt-In)\nDYNAMIXEL XL430 · External Drivers"]
    end

    SDK <-->|"Direct YAML or 127.0.0.1 Loopback"| Host
    Studio <-->|"127.0.0.1 + X-HIYELX-Studio-Capability"| Host
    SDK --> Runtime
    Host --> Core
    Config --> Runtime
    Design --> Runtime
    Design --> Motion
    Motion --> Runtime
    Policy --> Runtime
    Policy --> Sim
    Runtime --> Store
    DriverSDK --> Runtime
    Runtime --> HAL
```

---

## 2. Core Python Packages (`src/hiyelx/`)

For the full 9-module catalog and maturity matrix see [`preseed-modules.md`](preseed-modules.md).

| Package | Responsibility | Key Invariants |
|---|---|---|
| `hiyelx.resources` / `hiyelx.core` | Resource lifecycle state machine (`CREATED → STARTING → RUNNING → STOPPING → STOPPED / FAILED`), health & capabilities | Deterministic transitions; zero implicit I/O at construction |
| `hiyelx.components` / `hiyelx.presets.sim` | Vendor-neutral `Motor` contract + composable simulation resources (`sim.arm`, `sim.servo`, `sim.bldc`, `sim.gripper`, `sim.imu`, `sim.encoder`, `sim.range_sensor`) | Standard SI units (`rad`, `rad/s`, `N·m`, `m`) across simulation and hardware |
| `hiyelx.config` (`v2`, `v3`) | Strict Pydantic v2 schemas (`robot.yaml` v2 with `ComponentFrame`, `design_ref`, `bind_to`, `calibration`; `hiyelx.yaml` v3 Multi-Part) | `extra="forbid"`, strict types, zero dynamic Python imports from YAML |
| `hiyelx.design` / `hiyelx.library` / `hiyelx.runtime.binding` | Single-source URDF `RobotDesign` packages, scoped `community / workspace / local` `LibraryProvider`, `CalibratedMotor` (`< 1e-4 rad` 3-way parity) | Shared `design.yaml` stays immutable; calibration stays machine-local |
| `hiyelx.kinematics` / `hiyelx.motion` / `hiyelx.simulation` | `HIYELXSolver`, `MultiLimbKinematics`, frame-aware 6-stage `HiyelxMotionService`, `HIYELX Pulse` (50 Hz) & `HIYELX Forge` (500 Hz MuJoCo), `hiyelx verify` CI | See [`motion-and-simulation.md`](motion-and-simulation.md) |
| `hiyelx.client` / `hiyelx.studio.machine_bridge` | `from hiyelx import Machine` (`ArmClient`, `GripperClient`, `MotionClient`) + `LiveMachineControlStore` loopback sync | Identical Python API against local YAML and live Studio 3D Scene |
| `hiyelx.policy` | Fail-closed `PolicyShield` & `MultiLimbPolicyShield`, 50 Hz `PolicyRunner`, zero-dependency LeRobot `v2.1` recorder/validator | See [`ADR 0006`](../decisions/0006-policy-shield-and-lerobot-pipeline.md) |
| `hiyelx.models` / `hiyelx.sdk` / `hiyelx.drivers` | `ModelRegistry`, software compliance harness, `hiyelx scaffold motor-driver`, and DYNAMIXEL XL430 reference driver | External drivers never require modifying HIYELX core |
| `hiyelx.studio` (`assets/`) | Loopback `StudioHost` (`127.0.0.1`), embedded fallback shell (`src/hiyelx/studio/assets/`), SSE telemetry, `history.sqlite3` Replay, and typed RPC endpoints | Defense-in-depth loopback security contract below |

---

## 3. Local Security & Transport Contract (`StudioHost`)

Every `hiyelx studio` session enforces defense-in-depth over loopback:

1. **IPv4 Loopback Binding:** Listens exclusively on `127.0.0.1` using an OS-assigned ephemeral port (`port=0`).
2. **256-Bit Ephemeral Capability Token:** Generated via `secrets.token_urlsafe(32)`, delivered once in `#capability=<token>` (or copied locally as `api-key.json` for `hiyelx.Machine` scripts), stripped immediately from browser URL history, and verified in constant time via `X-HIYELX-Studio-Capability` (`secrets.compare_digest`).
3. **DNS Rebinding, Payload & CSRF Guards:** Invalid `Host` returns `421`; invalid `Origin` or capability returns `403`; POST payloads are limited to allow-listed endpoints (`/api/v1/machine/command`, `/api/v1/motion/plan`, `/api/v1/simulation/forge`, `/api/v1/policy/shield`, `/api/v1/library/designs`) with explicit size caps; strict `CSP`, `X-Frame-Options: DENY`, and `Cache-Control: no-store`.
4. **Echo-Free Live SDK Synchronization:** `LiveMachineControlStore` tracks separate `revision` (all state updates) and `command_revision` (external Python SDK commands) counters so Studio's 3D scenes apply incoming Python commands cleanly without feedback loops.

---

## 4. Safety & Real-Time Boundary

- **Best-Effort Engineering Baseline:** Operation deadlines, Pre-Flight gates, `PolicyShield`, and `safe_stop()` provide deterministic software reliability — **not** certified functional safety (ISO 13849 / IEC 61508).
- **Hard Real-Time Boundary:** Python `asyncio` does not guarantee sub-millisecond control-loop determinism. High-frequency closed-loop servo control belongs in MCU firmware or isolated Rust/C++ native HAL adapters (`v2.0`).
