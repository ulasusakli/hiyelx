# HIYELX Tutorial — Zero to Simulation in 10 Minutes

This guide walks you from a clean macOS or Linux machine to your first simulated robot, 50 Hz trajectory, fault verification, and `history.sqlite3` replay — step by step, with no physical hardware or cloud account needed.

---

## Step 0 — Install Prerequisites (1 min)

HIYELX uses **Python 3.12+** managed automatically by [`uv`](https://docs.astral.sh/uv/).

```bash
# macOS / Linux — install uv
curl -LsSf https://astral.sh/uv/install.sh | sh
```

*(Optional — only needed if you want to run the full TypeScript HIYELX Studio app)*: install **Node.js 20+** and `pnpm`:

```bash
npm install -g pnpm
```

---

## Step 1 — Download & Install HIYELX (2 min)

```bash
git clone https://github.com/ulasusakli/hiyelx.git
cd hiyelx
uv sync --all-groups
```

Verify the CLI works:

```bash
uv run hiyelx --help
```

---

## Step 2 — Create Your First Robot Project (1 min)

Generate a complete 6-DOF robot arm simulation project with one command:

```bash
uv run hiyelx init my-arm --template 6-dof-arm --physics kinematic
```

Validate the generated configuration:

```bash
uv run hiyelx validate-config my-arm/hiyelx.yaml
```

You should see:

```text
configuration=valid
```

What `hiyelx init` created inside `my-arm/`:
- `hiyelx.yaml` — robot topology, joints, sensors, and simulation backend
- `models/robot.urdf` — kinematic chain geometry
- `programs/main.py` — starter motion program
- `tests/test_motion.py` — automated motion test template

---

## Step 3 — Run the Built-In Simulation Demo (1 min)

Run the deterministic loopback motor demo to verify your local runtime:

```bash
uv run hiyelx demo sim-motor
```

---

## Step 4 — Plan a 50 Hz Motion & Test `safe_stop()` in Python (2 min)

Run this short script right from the repository root (using your new `my-arm` project):

```bash
uv run python - <<'EOF'
from hiyelx.config.v2 import load_robot_config
from hiyelx.kinematics import HIYELXSolver, JointTarget
from hiyelx.motion import HIYELXMotionPlanner
from hiyelx.simulation import (
    FaultInjectionSpec,
    SimulationFaultTriggeredError,
    create_simulation_backend,
)

# 1. Solve kinematics & plan a 50 Hz S-curve trajectory
solver = HIYELXSolver.from_project("my-arm/hiyelx.yaml")
planner = HIYELXMotionPlanner(solver)

start_q = {
    "joint_1": 0.2,
    "joint_2": 0.5,
    "joint_3": 0.8,
    "joint_4": 0.1,
    "joint_5": 0.6,
    "joint_6": 0.0,
}
goal_q = {
    "joint_1": 0.8,
    "joint_2": 0.7,
    "joint_3": 1.1,
    "joint_4": 0.3,
    "joint_5": 0.9,
    "joint_6": 0.4,
}

trajectory = planner.plan_path(
    [JointTarget(start_q), JointTarget(goal_q)],
    profile="s_curve",
    max_speed=0.6,
)
report = planner.analyze(trajectory)
assert report.passed
print(f"Trajectory ready: {len(trajectory.points)} points ({trajectory.duration_s:.2f}s)")

# 2. Step the 50 Hz simulation backend & verify Fault Injection -> safe_stop()
config = load_robot_config("my-arm/hiyelx.yaml")
backend = create_simulation_backend(config)
backend.step(0.02)

backend.inject_fault(FaultInjectionSpec(kind="torque_saturation", torque_multiplier=1.6))
try:
    backend.step(0.02)
except SimulationFaultTriggeredError as err:
    print(f"Fault caught: {err.fault_kind}")

state = backend.read_state()
assert state.safe_stopped
print(f"Fault verified: safe_stopped={state.safe_stopped}")
EOF
```

Expected output:

```text
Trajectory ready: ... points (...s)
Fault caught: torque_saturation
Fault verified: safe_stopped=True
```

---

## Step 5 — Record a Local Run & Open HIYELX Studio (3 min)

### 5A. Record a Local Runtime Session to `history.sqlite3`

Open **Terminal 1**:

```bash
uv run hiyelx runtime start examples/configs/sim-motor.yaml --session my-first-run
```

Open **Terminal 2**:

```bash
uv run hiyelx runtime status --session my-first-run
uv run hiyelx runtime runs list
uv run hiyelx runtime stop --session my-first-run
```

Your run is now safely stored in local SQLite (`history.sqlite3`).

### 5B. Open HIYELX Studio

To open the full **HIYELX Studio** workbench (Robot Builder, Kinematics Lab, 3D Sim Stage, and History Replay):

```bash
cd studio-app
pnpm install --frozen-lockfile
pnpm dev
```

Inside Studio:
1. **New Project Wizard:** Create a `4-dof-arm` or `6-dof-arm` project in 3 clicks.
2. **Kinematics:** Drag the 3D gizmo, plan a 50 Hz trajectory, and check Pre-Flight gates.
3. **Sim Stage:** Click **Play**, toggle **Telemetry**, add obstacles, and unlock **Read-Only Locked** to test Fault Injection → `safe_stop()`.
4. **Replay:** Scrub through recorded `history.sqlite3` runs, click **Jump to Fault**, and inspect reconstructed resource states.

*(Tip: To connect Studio live to your local `StudioHost`, run `uv run hiyelx studio` and paste its `http://127.0.0.1:<port>/live#capability=...` URL into the **Monitor** tab.)*

---

## Optional: Enable MuJoCo or PyBullet Physics

Switch `physics_engine: kinematic` to `mujoco` or `pybullet` in `my-arm/hiyelx.yaml` after installing the optional adapter:

```bash
uv pip install -e ".[mujoco]"     # or ".[pybullet]"
```

No application code changes are required.

---

## Troubleshooting

- **macOS `AF_UNIX` path length error when running `pytest`:** Run with `TMPDIR=/tmp uv run pytest`.
- **Clean up your tutorial folder:** `rm -rf my-arm`.
- **Verify full repository health:**
  ```bash
  uv run ruff check . && uv run pyright && TMPDIR=/tmp uv run pytest
  ```
