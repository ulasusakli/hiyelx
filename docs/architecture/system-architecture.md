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

For the full 4-Product Family and 7-Module Runtime catalog see [`preseed-modules.md`](preseed-modules.md) and [`ADR 0009`](../decisions/0009-v2-product-family-runtime-modules-and-hal-v2.md).

| Runtime Module | Packages (`src/hiyelx/`) | Responsibility | Key Invariants |
|---|---|---|---|
| **HIYELX Kernel** | `runtime/`, `resources/`, `config/`, `probe.py`, `runner.py` | Lifecycle state machine (`CREATED → STARTING → RUNNING → STOPPING → STOPPED / FAILED`), Kahn DAG, `robot.yaml` (v2) / `hiyelx.yaml` (v3), `hiyelx probe`, and single-command `hiyelx run <target>` | Deterministic transitions; `extra="forbid"`, zero dynamic imports or hardware I/O at load time |
| **HIYELX Bridge** | `core/`, `components/`, `presets/sim/`, `drivers/`, `models/`, `sdk/`, `acceptance/`, `runtime/binding.py` | Vendor-neutral HAL contracts, `CalibratedMotor` (`< 1e-4 rad` 3-way parity), 10 `@hiyelx` sim resources, `ModelRegistry`, External Driver SDK, and opt-in physical drivers (`hiyelx[dynamixel]`) | Standard SI units (`rad`, `rad/s`, `N·m`, `m`); zero vendor SDK types leak above HAL |
| **HIYELX Shield** | `policy/shield.py`, `runtime/manager.py` (`safe_stop()`) | Fail-closed `PolicyShield` & `MultiLimbPolicyShield` (11 rules) and reverse-DAG `safe_stop()` | Hard safety breaches always fail closed; non-certified engineering baseline ([`ADR 0006`](../decisions/0006-policy-shield-and-lerobot-pipeline.md)) |
| **HIYELX Motion** | `kinematics/`, `motion/` | `FrameTree`, `HIYELXSolver`, `MultiLimbKinematics`, 6-stage `HiyelxMotionService`, SHA-256 `MotionPlanSnapshot`, `routes/*.yaml`, 2D Hybrid A* | See [`motion-and-simulation.md`](motion-and-simulation.md) |
| **HIYELX Pulse & Forge** | `simulation/`, `simulation/forge/` | Built-in 50 Hz `HIYELX Pulse` + optional 500 Hz `HIYELX Forge` (MuJoCo) + `hiyelx verify` Domain Randomization CI | `import mujoco` strictly encapsulated inside `simulation/forge/` ([`ADR 0005`](../decisions/0005-hiyelx-forge-mujoco-physics.md)) |
| **HIYELX Cortex** | `policy/contracts.py`, `policy/shield.py` (`PolicyRunner`) | Vendor-neutral `PolicyProtocol`, `PolicyObservation`, `PolicyActionChunk`, and 50 Hz closed-loop `PolicyRunner` | Zero mandatory ML dependencies in core wheel |
| **HIYELX Ledger** | `runtime/history.py`, `policy/lerobot.py`, `rpc/`, `studio/host.py`, `studio/machine_bridge.py` | Offline SQLite WAL `history.sqlite3`, zero-dependency LeRobot `v2.1` recorder/validator, loopback gRPC (`proto/hiyelx/v1`), 256-bit capability HTTP/SSE & `LiveMachineControlStore` | Defense-in-depth loopback security contract below |
| **HIYELX Hub & SDK** | `design/`, `library/`, `program.py`, `client.py`, `connect_kit.py` | Single-source `RobotDesign` packages, scoped `LibraryProvider`, `HiyelxProgram` / `RobotCell`, and `from hiyelx import Machine` | Shared `design.yaml` immutable; calibration stays machine-local |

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
- **Hard Real-Time Boundary:** Python `asyncio` does not guarantee sub-millisecond control-loop determinism. High-frequency closed-loop servo control belongs in MCU firmware or isolated Rust/C++ native HAL adapters (`v3.0.0` Seed target).
