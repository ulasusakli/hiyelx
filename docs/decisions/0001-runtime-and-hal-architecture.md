# ADR 0001: Runtime Software Stack, Modular Monolith & Hardware Abstraction Layer

- **Status:** Accepted
- **Date:** 2026-11-28

## Context

Robotics applications frequently couple control logic to vendor SDKs, serial transports, and fragile startup scripts. HIYELX requires a deterministic, testable execution core where the same application code and configuration (`robot.yaml` / `hiyelx.yaml`) run unchanged across kinematic simulation, rigid-body physics, and physical hardware.

## Decision

1. **Python 3.12+ Modular Monolith Core:** Implement the runtime kernel, strict Pydantic v2 configuration validation (`extra="forbid"`), topological Kahn DAG startup/rollback/reverse shutdown, operation deadlines, reverse-DAG `safe_stop()`, private `0700` Unix-socket session control, and SQLite WAL `history.sqlite3` inside one cohesive `hiyelx` package rather than distributed microservices.
2. **Strict Hardware Abstraction Layer (HAL):** Vendor SDK types, register tables, and bus protocols remain strictly inside driver modules (`src/hiyelx/drivers/` or external packages registered explicitly via `hiyelx.sdk.register_motor_driver`). Application-facing APIs operate in standard SI units (`rad`, `rad/s`, `N·m`, `m`) with ergonomic degree helpers at the high-level client boundary.
3. **Declarative Configuration Only:** Loading or validating configuration performs zero dynamic Python imports, zero implicit plugin scanning, and zero hardware I/O.
4. **Loopback gRPC Boundary (`proto/hiyelx/v1`):** Out-of-process services communicate with the runtime over a versioned loopback gRPC contract with centralized domain-to-status error mapping.
5. **Selective Native Real-Time Layer (`v2.0+`):** Reserve Rust/C++ behind narrow C-ABI / PyO3 HAL adapters strictly for future `500 Hz–1 kHz` hard real-time fieldbus loops.

## Consequences

- **Positive:** Fast offline iteration, deterministic software testing without hardware, strict Pyright + Ruff verification, and zero vendor lock-in.
- **Boundaries:** Python user-space scheduling does not guarantee hard real-time timing and does not constitute certified functional safety (ISO 13849 / IEC 61508); independent physical emergency stops remain mandatory on energized hardware.
