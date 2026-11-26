# HIYELX v1.0 — 10-Minute Simulation-First Quickstart

Build, validate, plan 50 Hz motions, simulate faults, and replay durable `history.sqlite3` runs locally — with **zero cloud dependency** and **zero physical hardware required**.

---

## Prerequisites

- **OS:** macOS (Apple Silicon / Intel) or Linux (x86_64 / arm64)
- **Python:** 3.12+ with [`uv`](https://docs.astral.sh/uv/)
- **Optional (for HIYELX Studio Desktop/Web RDE):** Node.js 20+ and `pnpm`

---

## 1. Install HIYELX (2 min)

```bash
git clone https://github.com/ulasusakli/hiyelx.git
cd hiyelx
uv sync --all-groups
```

Optional physics and solver extras (installed only when needed):

```bash
uv pip install -e ".[kinematics]"   # Pinocchio / Pink / SciPy backend support
uv pip install -e ".[mujoco]"       # MuJoCo full rigid-body physics adapter
uv pip install -e ".[pybullet]"     # PyBullet full rigid-body physics adapter
```

---

## 2. Scaffold & Validate a 6-DOF Simulation Project (1 min)

Create a ready-to-run simulation project using the HIYELX template engine:

```bash
uv run hiyelx init my-arm --template 6-dof-arm --physics kinematic
uv run hiyelx validate-config my-arm/hiyelx.yaml
```

Expected output:

```text
configuration=valid
```

Available templates: `4-dof-arm`, `6-dof-arm`, `diff-drive`, `gimbal`, `blank`.
Available physics backends: `kinematic` (default 50 Hz), `mujoco`, `pybullet`.

---

## 3. Solve Kinematics & Plan a 50 Hz S-Curve Trajectory (2 min)

HIYELX hides third-party solver internals behind branded APIs (`HIYELXSolver`, `HIYELXMotionPlanner`):

```python
from hiyelx.kinematics import HIYELXSolver, Pose
from hiyelx.motion import HIYELXMotionPlanner

solver = HIYELXSolver.from_project("my-arm")
planner = HIYELXMotionPlanner(solver)

start = solver.default_joint_target()
ik = solver.solve_ik(Pose(x=0.22, y=0.05, z=0.32), initial_guess=start)
assert ik.reachable

trajectory = planner.plan_path([start, ik.target], profile="s_curve", max_speed=0.6)
report = planner.analyze(trajectory)
assert report.passed, report.summary
print(f"50 Hz trajectory ready: {len(trajectory.points)} points, {trajectory.duration_s:.2f}s")
```

`planner.analyze(trajectory)` enforces fail-closed Pre-Flight gates:
- Joint limit compliance
- Peak velocity / acceleration / jerk envelope
- Singularity proximity ($\kappa$ / manipulability $\mu$)
- Link clearance audit

---

## 4. Run Simulation & Verify Fault Injection → `safe_stop()` (2 min)

```python
from hiyelx.config.v2 import load_robot_config_v2
from hiyelx.simulation import FaultInjection, FaultKind, create_simulation_backend

config = load_robot_config_v2("my-arm/hiyelx.yaml")
backend = create_simulation_backend(config)

backend.step(0.02)
backend.inject_fault(FaultInjection(kind=FaultKind.TORQUE_SATURATION, magnitude=1.6))
state = backend.read_state()
assert state.safe_stopped
```

The exact same `hiyelx.yaml` switches between `kinematic`, `mujoco`, and `pybullet` without changing application code.

---

## 5. Run Local Runtime, Record `history.sqlite3` & Launch Replay (3 min)

Start a local simulation runtime (loopback/Unix socket only, no network listener):

```bash
uv run hiyelx runtime start examples/configs/sim-motor.yaml --session quickstart-sim
```

In a second terminal, inspect live status, persisted runs, and stop cleanly:

```bash
uv run hiyelx runtime status --session quickstart-sim
uv run hiyelx runtime runs list
uv run hiyelx runtime stop --session quickstart-sim
```

Launch the read-only local Studio host or the full TypeScript Studio workbench:

```bash
# Built-in local Studio Host (127.0.0.1 loopback + capability token)
uv run hiyelx studio

# Full HIYELX Studio RDE (Project Wizard, Kinematics Lab, Live 3D Sim Stage, History Replay)
cd studio-app && pnpm install --frozen-lockfile && pnpm dev
```

Inside HIYELX Studio:
- **Sim Stage:** Orbit the 3D scene, add obstacles, toggle `Telemetry`, unlock Read-Only mode to test Fault Injection → `safe_stop()`.
- **Replay:** Load persisted `history.sqlite3` runs, scrub event sequences, jump directly to fault frames, inspect reconstructed resource states, and correlate into **Diagnostics**.

---

## Quality Gate Verification

Run the complete local verification suite at any time:

```bash
uv run ruff check .
uv run pyright
TMPDIR=/tmp uv run pytest
cd studio-app && pnpm typecheck && pnpm test && pnpm build
```
