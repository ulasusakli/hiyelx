# Quickstart — Zero to Simulation, CI & PolicyShield in 10 Minutes

Go from a clean macOS or Linux machine to a validated 6-DOF robot, 50 Hz TOPP-RA trajectory, `PolicyShield` safety audit, optional 500 Hz `HIYELX Forge` (MuJoCo) Domain Randomization CI + LeRobot `v2.1` export, and 3D HIYELX Studio — with zero physical hardware or cloud account required.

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

## 3. Scaffold, Validate & Audit `PolicyShield`

```bash
uv run hiyelx init my-arm --template 6-dof-arm --physics kinematic
uv run hiyelx validate-config my-arm/hiyelx.yaml
# Output: configuration=valid

# Audit fail-closed PolicyShield across nominal, clipping, and fault scenarios
uv run hiyelx policy test my-arm --scenario nominal --json
uv run hiyelx policy test my-arm --scenario limit_clip --json
uv run hiyelx policy test my-arm --scenario collision_block --json
```

Available starter templates: `4-dof-arm`, `6-dof-arm`, `diff-drive`, `gimbal`, `blank`.

---

## 4. Plan a Signed 50 Hz Trajectory & Verify `safe_stop()`

```bash
uv run hiyelx motion plan my-arm/hiyelx.yaml --profile toppra --seed 42 --out plan.json
uv run hiyelx motion verify plan.json
uv run hiyelx motion execute my-arm/hiyelx.yaml --plan plan.json
```

---

## 5. Headless `HIYELX Forge` CI & LeRobot `v2.1` Export *(Optional MuJoCo Extra)*

```bash
uv pip install -e ".[mujoco]"

# Run 5-seed Domain Randomization CI gate and export a LeRobot v2.1 dataset
uv run hiyelx verify my-arm --plan plan.json --seeds 5 --lerobot-out ./lerobot_ds --json

# Fail-closed validation of the generated LeRobot v2.1 dataset
uv run hiyelx dataset validate ./lerobot_ds --json
```

---

## 6. Record a Local Run & Launch HIYELX Studio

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
2. **Configure (`Connection · Builder · Code`):** Wire components, apply Templates, author the Working Environment, and edit `hiyelx.yaml` / `robot.yaml`.
3. **Motion (3-Pane CAD Studio):** Plan 6-DOF SE(3) trajectories with Ghost preview, Tool (TCP) jogging, and Python `HiyelxMotionService` verification.
4. **Simulate (`Run · Physics · Faults`):** Execute plans in `HIYELX Pulse` or 500 Hz `HIYELX Forge`, run the 5-seed DR Suite, export **LeRobot `v2.1`** bundles, inject faults → `safe_stop()`, and audit the **`PolicyShield Gate`**.
5. **Observe:** Scrub recorded `history.sqlite3` sessions in Replay, inspect Diagnostics, and click **`Replay in Forge`** to reproduce incidents in physics.

---

## Cleanup

```bash
rm -rf my-arm plan.json lerobot_ds
```

- **macOS `pytest` socket length note:** Run with `TMPDIR=/tmp uv run pytest`.
