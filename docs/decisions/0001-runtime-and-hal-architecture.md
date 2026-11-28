# ADR 0001: Runtime Software Stack, Modular Monolith & Hardware Abstraction Layer

- **Status:** Accepted
- **Date:** 2026-11-28 (Consolidated v1.0 Baseline)

## Context

Robotics applications routinely couple business logic to vendor SDKs, serial transports, and fragile ad-hoc lifecycle scripts. HIYELX requires a deterministic, testable execution core where the same application code and `hiyelx.yaml` run unchanged across simulation and real hardware.

## Decision

1. **Python 3.12+ Modular Monolith Core:** Implement the runtime kernel, config validation (Pydantic v2 strict, `extra="forbid"`), Kahn DAG startup/rollback/reverse shutdown, RB-1 operation deadlines, RB-2 ordered `safe_stop()`, private Unix-socket session control, and SQLite WAL `history.sqlite3` inside one cohesive `hiyelx` package rather than distributed microservices.
2. **Strict Hardware Abstraction Layer (HAL):** Vendor SDK types, register maps, and bus protocols remain strictly inside driver modules (`src/hiyelx/drivers/` or external packages registered explicitly via `hiyelx.sdk.register_motor_driver`). Application APIs use SI units (`rad`, `rad/s`, `N·m`, `m`).
3. **Configuration Is Data:** Loading or validating `hiyelx.yaml` performs zero dynamic Python imports, zero package discovery, and zero hardware I/O.
4. **Loopback gRPC Boundary (`proto/hiyelx/v1`):** External processes communicate with the runtime over a typed loopback gRPC boundary with centralized domain error mapping.
5. **Selective Native Layer (`v2.0+`):** Reserve Rust/C++ behind narrow C-ABI/PyO3 boundaries strictly for future 500 Hz–1 kHz hard real-time control loops.

## Consequences

- **Positive:** Fast local iteration, deterministic testing without hardware, strict Pyright + Ruff verification, and zero vendor lock-in.
- **Trade-offs & Boundaries:** Python user space does not guarantee hard real-time timing and does not constitute certified functional safety (ISO 13849 / IEC 61508); physical power cutoffs remain mandatory on real actuators.
