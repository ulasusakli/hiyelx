# ADR 0006: Fail-Closed `PolicyShield` & Zero-Dependency LeRobot `v2.1` Pipeline

- **Status:** Accepted
- **Date:** 2026-12-05
- **Scope:** `src/hiyelx/policy/`, `src/hiyelx/cli.py`, `src/hiyelx/studio/host.py`, `studio-app/`

---

## Context

Learned robot policies (VLA, Diffusion, ACT, ONNX/TensorRT models) output continuous joint action chunks that can contain `NaN`/`Inf` values, sudden velocity/acceleration jumps, kinematic singularities, torque overloads, or obstacle collisions. Meanwhile, training and fine-tuning such policies increasingly standardizes on the **LeRobot `v2.1`** dataset layout (`meta/info.json`, `tasks.jsonl`, `episodes.jsonl`, `stats.json`, `data/chunk-000/`).

HIYELX must support closed-loop policy safety gating and LeRobot-compatible runtime recording without coupling the core wheel to PyTorch, ONNX Runtime, NumPy, or PyArrow.

---

## Decision

1. **Vendor-Neutral `PolicyProtocol` & Fail-Closed `PolicyShield` (`src/hiyelx/policy/`):**
   - External policies implement a minimal `PolicyProtocol` (`predict(PolicyObservation) -> PolicyActionChunk`).
   - Every chunk passes through `PolicyShield.evaluate(...)` before reaching any `SimulationBackend` (`HIYELX Pulse` / `HIYELX Forge`) or live `RuntimeManager` actuator:
     - Soft position, velocity, and acceleration overshoots may be deterministically clipped (`verdict="clipped"`), escalating to `safe_stop` if `consecutive_clips > max_consecutive_clips`.
     - Structural errors (`chunk_empty`, `joint_mismatch`), `NaN`/`Inf`, torque saturation, workspace floor violations, kinematic singularities, and 3D collision clearance breaches (`CollisionChecker` + `WorldState`) **always fail closed to `verdict="safe_stop"`** and trigger immediate `safe_stop()`.
2. **Pure-Python LeRobot `v2.1` Pipeline (`src/hiyelx/policy/lerobot.py`):**
   - `LeRobotDatasetRecorder`, `export_synthetic_bundle_to_lerobot`, and `validate_lerobot_dataset` run with zero mandatory third-party ML/data dependencies.
   - Deterministic JSONL episode files and pure-Python feature statistics (`meta/stats.json`) are always written; Parquet (`episode_XXXXXX.parquet`) is emitted automatically only when optional `pyarrow` is installed.
   - Each frame includes `shield.verdict_code` (`0=allow`, `1=clipped`, `2=safe_stop`) for safety intervention auditing.
3. **CLI & Loopback Studio Verification:**
   - Exposes `hiyelx policy test`, `hiyelx dataset validate`, `hiyelx verify --lerobot-out`, and capability-authenticated `POST /api/v1/policy/shield`.

---

## Consequences

- **Positive:** Identical safety filtering across kinematic sim, MuJoCo physics, and live RuntimeManager; zero core wheel bloat; instant LeRobot `v2.1` export from both live policy rollouts and HIYELX Forge synthetic DR suites.
- **Boundary:** `PolicyShield` is a deterministic best-effort software engineering baseline and does not represent certified functional safety (ISO 13849 / IEC 61508).
