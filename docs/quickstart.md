# Quickstart — Zero to Simulation in 10 Minutes

Go from a clean macOS or Linux machine to a validated simulated robot, 50 Hz TOPP-RA trajectory, fault-verified `safe_stop()`, `history.sqlite3` replay, and 3D HIYELX Studio — with zero physical hardware or cloud account required.

---

## 1. Prerequisites

- **Python 3.12+** managed by [`uv`](https://docs.astral.sh/uv/):
  ```bash
  curl -LsSf https://astral.sh/uv/install.sh | sh
  ```
- *(Optional, for HIYELX Studio)* **Node.js 20+** and `pnpm`:
  ```bash
  npm install -g pnpm
  ```

---

## 2. Clone & Install

```bash
git clone https://github.com/ulasusakli/hiyelx.git
cd hiyelx
uv sync --all-groups
uv run hiyelx --help
```

---

## 3. Create & Validate a Simulated Robot

```bash
uv run hiyelx init my-arm --template 6-dof-arm --physics kinematic
uv run hiyelx validate-config my-arm/hiyelx.yaml
# Output: configuration=valid
```

Available starter templates: `4-dof-arm`, `6-dof-arm`, `diff-drive`, `gimbal`, `blank`.

Generated structure:
- `hiyelx.yaml` — topology, actuators, sensors, and simulation backend
- `models/robot.urdf` — kinematic chain geometry including terminal `flange_to_tool0`
- `programs/main.py` — starter motion script
- `tests/test_motion.py` — automated motion test template

---

## 4. Plan a 50 Hz Trajectory & Verify `safe_stop()`

```bash
uv run python - <<'EOF'
from hiyelx.config.v2 import load_robot_config
from hiyelx.kinematics import HIYELXSolver, JointTarget
from hiyelx.motion import HiyelxMotionService, MotionConstraints
from hiyelx.simulation import (
    FaultInjectionSpec,
    SimulationFaultTriggeredError,
    create_simulation_backend,
)

# 1. Plan & verify a SHA-256 signed 50 Hz TOPP-RA trajectory
solver = HIYELXSolver.from_project("my-arm/hiyelx.yaml")
service = HiyelxMotionService(solver, dt_s=0.02)

start_q = JointTarget({"joint_1": 0.0, "joint_2": 0.42, "joint_3": 1.05, "joint_4": 0.0, "joint_5": 0.78, "joint_6": 0.0})
goal_q = JointTarget({"joint_1": 0.65, "joint_2": 0.55, "joint_3": 0.90, "joint_4": 0.25, "joint_5": 0.60, "joint_6": 0.30})

snapshot = service.plan_move(start_q, goal_q, constraints=MotionConstraints(seed=42), profile="toppra")
assert snapshot.verify_signature() and snapshot.report.passed
print(f"Plan verified: {len(snapshot.trajectory.points)} pts ({snapshot.trajectory.duration_s:.2f}s)")

# 2. Step the 50 Hz simulator & verify Fault Injection -> safe_stop()
backend = create_simulation_backend(load_robot_config("my-arm/hiyelx.yaml"))
backend.step(0.02)
backend.inject_fault(FaultInjectionSpec(kind="torque_saturation", torque_multiplier=1.6))
try:
    backend.step(0.02)
except SimulationFaultTriggeredError as err:
    print(f"Fault caught: {err.fault_kind}")

assert backend.read_state().safe_stopped
print("safe_stop=verified")
EOF
```

---

## 5. Record a Local Run & Launch HIYELX Studio

### Record a local session to `history.sqlite3`

```bash
# Terminal 1
uv run hiyelx runtime start examples/configs/sim-motor.yaml --session my-first-run

# Terminal 2
uv run hiyelx runtime status --session my-first-run
uv run hiyelx runtime runs list
uv run hiyelx runtime stop --session my-first-run
```

### Launch HIYELX Studio locally (`127.0.0.1` loopback)

```bash
cd studio-app && pnpm install --frozen-lockfile && pnpm build && cd ..
uv run hiyelx studio --web
```

Opens **HIYELX Studio** directly in your browser on `http://127.0.0.1:<port>/app/` (zero login barrier, auto-authenticated via ephemeral capability token):

1. **Fleet Console:** Manage `Workspace → Location (Team) → Machine`.
2. **Configure (`Connection · Robot Builder · Code`):** Wire components, apply Templates (`★` Favorites), author the per-machine Working Environment, and edit `hiyelx.yaml` / `robot.yaml`.
3. **Motion:** Explore 5 Sample Motion Routes, drag the 3D TCP target, inspect RGB `TF` frames, and verify Pre-Flight gates.
4. **Simulate:** Execute 50 Hz plans in the CAD WebGL2 stage and trigger Fault Injection → `safe_stop()`.
5. **Observe:** Scrub recorded `history.sqlite3` sessions in Replay and inspect Diagnostics.

---

## Optional Physics Backends & Cleanup

Switch `physics_engine: kinematic` to `mujoco` or `pybullet` after installing the optional extra (`uv pip install -e ".[mujoco]"` or `". [pybullet]"`).

- **macOS `pytest` socket length note:** Run with `TMPDIR=/tmp uv run pytest`.
- **Clean up tutorial folder:** `rm -rf my-arm`.
