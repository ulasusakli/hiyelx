# HIYELX Product Family & 7-Module Runtime Catalog (`v1.4.0` → `v2.0.0` GA)

**Core Thesis:** *Change the hardware, not the application.*

Per [`ADR 0009`](../decisions/0009-v2-product-family-runtime-modules-and-hal-v2.md), HIYELX is structured as **4 Products** built around a **7-module, local-first `HIYELX Runtime`**. Zero third-party hardware, physics, or ML SDK types leak above the HAL boundary, and every machine operates 100% offline on `127.0.0.1`.

---

## 1. Product Family & Runtime Topology

```mermaid
flowchart TB
    subgraph Surfaces["Products & Developer Entrypoints"]
        SDK["HIYELX SDK & CLI\nuvx hiyelx · hiyelx probe · HiyelxProgram · hiyelx.Machine"]
        Studio["HIYELX Studio (v2.0 GA · Wheel-Bundled)\nConfigure · Connect · Operate · Observe · HIYELX Praxis"]
        Hub["HIYELX Hub (v2.0 GA)\nVerified Open-Source Twins (SO-101, UR5e) & Drivers"]
        Cloud["HIYELX Cloud (v3.0 Seed · Opt-In)\nSovereign Fleet · RBAC · GPU CI · EU Audit"]
    end

    subgraph Runtime["HIYELX Runtime — Single Execution Authority (src/hiyelx/)"]
        Ledger["7. HIYELX Ledger\nhistory.sqlite3 · LeRobot v2.1 · gRPC · HTTP/SSE · MCP"]
        Kernel["1. HIYELX Kernel\nKahn DAG · 50 Hz Loop · Watchdog · Config v2/v3 · systemd"]
        Shield["3. HIYELX Shield\nLease Arbitrator · 11-Rule PolicyShield · reverse safe_stop()"]
        Motion["4. HIYELX Motion\nFrameTree · MultiLimb IK · BiRRT · CHOMP · 50 Hz TOPP-RA"]
        Cortex["6. HIYELX Cortex\nPolicyProtocol · ONNX/TRT · LeRobot/VLA Runner"]
        Sim["5. HIYELX Pulse & Forge\nPulse (50 Hz) · Forge (500 Hz MuJoCo · GPU Cam · DR CI)"]
        Bridge["2. HIYELX Bridge (HAL v2)\nMotor/Arm/Gripper/Cam/IMU · CalibratedMotor · Driver SDK"]
    end

    SDK <--> Ledger
    Studio <--> Ledger
    Hub --> Bridge
    Hub --> Sim
    Cloud -.->|"Opt-in v3.0"| Ledger
    Ledger --> Kernel
    Kernel --> Shield
    Motion --> Shield
    Cortex --> Shield
    Shield --> Bridge
    Shield --> Sim
    Kernel --> Bridge
    Kernel --> Sim
```

---

## 2. Seven Runtime Modules — Ownership & Maturity Matrix

| # | Runtime Module | Package Ownership (`src/hiyelx/`) | Shipped (`v1.4.0`) | Target (`v2.0.0` Pre-Seed GA) |
|---|---|---|---|---|
| **1** | **`HIYELX Kernel`** | `runtime/`, `resources/`, `config/`, `probe.py` | Kahn DAG startup/rollback, `0700` Unix control socket, Config v2 (`robot.yaml`) & v3 (`hiyelx.yaml`), `hiyelx probe`. | Monotonic `50/100 Hz` loop scheduler, watchdog `safe_stop()`, unified v2/v3 `RuntimeOperations`, Linux SSH/`systemd` `hiyelx deploy`. |
| **2** | **`HIYELX Bridge`** *(HAL & Drivers)* | `core/`, `components/`, `drivers/`, `presets/sim/`, `models/`, `sdk/`, `acceptance/` | Vendor-neutral `Motor` & `CalibratedMotor` (`< 1e-4 rad`), 10 `@hiyelx` sim resources, `XL430` (`hiyelx[dynamixel]`), `hiyelx scaffold motor-driver`. | **HAL v2** (`Motor` Pos/Vel/Torque/Impedance + Sync bus, `Arm`, `Gripper`, `Camera`, `Imu`), **`Feetech STS3215`** (`SO-101`), `XL430` Sync, USB Camera & Serial IMU drivers, energized bench validation. |
| **3** | **`HIYELX Shield`** *(Safety & Arbitration)* | `policy/shield.py`, `runtime/arbitrator.py` *(v2.0)* | Fail-closed `PolicyShield` & `MultiLimbPolicyShield` (11 rules) and reverse-DAG `safe_stop()`. | Lease-based `CommandArbitrator` (`Hardware E-Stop > Watchdog > PolicyShield > Active Lease`) gating all manual, SDK, motion, and policy writes. |
| **4** | **`HIYELX Motion`** | `motion/`, `kinematics/`, `studio-app/packages/kinematics-engine/` | `FrameTree`, `HIYELXSolver`, `MultiLimbKinematics`, 6-stage `BiRRT-Connect → CHOMP → 50 Hz TOPP-RA → SHA-256 MotionPlanSnapshot`, 2D `Hybrid A*`, `routes/*.yaml`. | Monotonic 50 Hz pacing in `RuntimeMotionExecutor` + bumpless Classical ↔ `Cortex` policy handoff. |
| **5** | **`HIYELX Pulse & Forge`** | `simulation/`, `simulation/forge/` | `Pulse` (50 Hz zero-dep kinematics) + `Forge` (500 Hz MuJoCo MJCF compiler, Computed Torque/PID/Impedance, `condim=4` grasp, Wrist F/T, `hiyelx verify` DR CI). | `physics_profile.yaml` (actuator dynamics, backlash, `LatencyBuffer`, noise), local GPU offscreen RGB-D camera, and `hiyelx hil-compare` Real-to-Sim RMSE calibration. *(1,024-env GPU `MJWarp/Newton` → `v3.0`).* |
| **6** | **`HIYELX Cortex`** *(Policy Engine)* | `policy/contracts.py`, `policy/shield.py` (`PolicyRunner`), `policy/adapters/` *(v2.0)* | Vendor-neutral `PolicyProtocol`, `PolicyObservation`, `PolicyActionChunk`, and 50 Hz `PolicyRunner`. | `hiyelx[onnx]` (`OnnxPolicyAdapter`) + `RemotePolicyClient` (`lerobot-policy-server` / ACT / SmolVLA / FLUX 3 Action) with temporal ensembling behind `HIYELX Shield`. |
| **7** | **`HIYELX Ledger`** *(Audit, Data & Transport)* | `runtime/history.py`, `policy/lerobot.py`, `rpc/`, `studio/host.py`, `studio/machine_bridge.py`, `mcp/` *(v2.0)* | SQLite WAL `history.sqlite3`, zero-dependency `LeRobot v2.1` recorder/validator, loopback gRPC (`motor.proto`), 256-bit capability HTTP/SSE & `LiveMachineControlStore`. | Expanded `proto/hiyelx/v1` (`Machine`, `Arm`, `Camera`, `Policy`), capability-authenticated local **`hiyelx mcp`**, and structured Shield audit export. |

---

## 3. Companion Products Outside Core Runtime

- **`HIYELX Studio`** (`studio-app/`, `src/hiyelx/studio/launcher.py`): Single TypeScript/React workbench (`Configure · Connect · Operate · Observe`) + **`HIYELX Praxis`** spatial motion-to-Python planner, served offline on `127.0.0.1` and bundled directly into release wheels (`hiyelx/studio/web_dist/`) for `uvx hiyelx studio`.
- **`HIYELX Hub`** (`src/hiyelx/design/`, `src/hiyelx/library/`): Scoped 3-tier `RobotDesign` & `physics_profile.yaml` registry (`community / workspace / local`) hosting the 5 `@hiyelx` reference archetypes (`Discobolus A6`, `Kouros S5`, `Laocoon B8`, `Lagari R2`, `Hera M6`) plus `v2.0.0` verified open-source hardware twins (`community/lerobot/so-101`, `community/universal-robots/ur5e`) pulled via `hiyelx pull`.
- **`HIYELX Cloud`** (`v3.0.0` Seed Target): Opt-in, self-hostable control plane (`Workspace → Location → Machine` RBAC, cloud GPU DR CI, mTLS Fleet Relay, EU 2023/1230 compliance archive). UI scaffolding exists today (`VITE_HIYELX_MODE=cloud`), while backend services remain strictly deferred to `v3.0.0`.
