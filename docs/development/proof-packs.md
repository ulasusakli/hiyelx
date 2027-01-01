# HIYELX Reproducible Software Proof Packs (Sprint S2)

HIYELX provides two **1-command, 100% offline** verification suites that let any robotics engineer, industrial integrator, or Pre-Seed technical reviewer reproduce HIYELX's Physical-AI, Sim-to-Real, and industrial commissioning claims locally in seconds — with zero cloud account or hardware required.

---

## 1. Physical-AI & Sim-to-Real Proof Pack (`HX-205`)

Verifies calibrated Hub twins (`community/lerobot/so-101@2.0.0` and `community/universal-robots/ur5e@2.0.0`), 20-seed 500 Hz `HIYELX Forge` Domain Randomization CI, 50 Hz closed-loop `HIYELX Cortex` policy execution behind `HIYELX Shield` + `CommandArbitrator` (nominal run + injected `NaN`, collision, torque saturation, and E-Stop fault blocks), and validated `LeRobot v2.1` dataset export:

```bash
# Full 20-seed 500 Hz MuJoCo proof pack (writes JSON, Markdown & LeRobot v2.1 artifacts)
TMPDIR=/tmp uv run python scripts/verify_sim_ai_proof_pack.py \
  --seeds 20 --require-mujoco --out-dir ./proof_sim_ai

# Fast 3-seed smoke run (works even without optional hiyelx[mujoco] via HIYELX Pulse)
TMPDIR=/tmp uv run python scripts/verify_sim_ai_proof_pack.py --quick --json
```

**Reference Verified Baseline (`v2.0.0`):**
- `community/lerobot/so-101@2.0.0`: `20/20` (`100.0%` pass rate, `worst_rms = 2.827 deg`)
- `community/universal-robots/ur5e@2.0.0`: `20/20` (`100.0%` pass rate, `worst_rms = 3.151 deg`)
- `HIYELX Cortex` + `HIYELX Shield` (`forge_mujoco_500hz` + `forge_gpu_rgbd_48x36`): nominal episode completed; `NaN`, collision, torque saturation, and hardware E-Stop all fail closed; `LeRobot v2.1` export validated (`valid=True`).

---

## 2. Industrial Commissioning & Edge Reliability Proof (`HX-104`)

Verifies zero-dependency local runtime reliability: `50 Hz` live wall-clock jitter and `100 Hz` zero-cumulative-drift `MonotonicControlLoop` pacing, `< 20 ms` reverse-DAG watchdog `safe_stop()`, local durable SQLite WAL audit (`history.sqlite3`), and hardened Linux SSH/`systemd` preflight, checksum guard, automatic rollback on failed healthcheck, and standalone rollback:

```bash
TMPDIR=/tmp uv run python scripts/verify_industrial_commissioning.py \
  --out-dir ./proof_industrial
```

**Reference Verified Baseline (`v2.0.0`):**
- `50 Hz` live wall-clock loop: `0` overruns, `p50 ~ 1.09 ms`, `p99 ~ 1.16 ms`
- `100 Hz` deterministic loop (`200` ticks): `zero_cumulative_drift = True`
- Reverse-DAG watchdog `safe_stop()`: `0.284 ms` (`< 20 ms` gate), strict `motor_c → motor_b → motor_a` stop order
- SQLite WAL (`history.sqlite3`): `journal_mode=wal`, `safe_stop` event persisted & read-only verified
- Linux `systemd` deploy: invalid config rejected pre-SSH, hardened unit directives (`KillSignal=SIGINT`, `NoNewPrivileges=yes`, `PrivateTmp=yes`, `ProtectSystem=strict`), checksum guard, auto-rollback, and standalone rollback verified.

> **Honest Safety & Hardware Disclosure:** These proof packs verify deterministic software engineering baselines and calibrated 500 Hz simulation. Physical hardware Sim-to-Real fidelity (`CTR-009`) always requires energized bench validation (`pytest -m hardware` + `hiyelx hil-compare`) in Sprint `S3`.
