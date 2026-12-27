# Quickstart — Zero to `hiyelx.Machine`, Forge CI & 3D Studio in 10 Minutes

Go from a clean macOS or Linux machine to a validated 6-DOF manipulator, `from hiyelx import Machine` Python control, SHA-256 signed 50 Hz trajectory execution, `PolicyShield` safety auditing, optional 500 Hz `HIYELX Forge` (MuJoCo) Domain Randomization CI + LeRobot `v2.1` dataset export, and local 3D HIYELX Studio — **100% offline with zero hardware or cloud account required.**

---

## 1. Prerequisites

- **Python 3.12+** managed by [`uv`](https://docs.astral.sh/uv/):
  ```bash
  curl -LsSf https://astral.sh/uv/install.sh | sh
  ```
- *(Optional, for building HIYELX Studio from source)* **Node.js 20+** and `pnpm`:
  ```bash
  npm install -g pnpm
  ```

---

## 2. Clone, Probe & Run Your First Robot

```bash
git clone https://github.com/ulasusakli/hiyelx.git
cd hiyelx
uv sync --all-groups

# Check Python, CPU/GPU (CUDA/ROCm/Metal), Pulse/Forge kernels, and Studio readiness
uv run hiyelx probe

# Run a curated open-robotics twin in one command (auto-selects Forge if installed, else Pulse)
uv run hiyelx run so-101 --json
```

---

## 3. Scaffold a 6-DOF Robot & Control It from Python (`hiyelx.Machine`)

```bash
uv run hiyelx init my-arm --template 6-dof-arm --physics kinematic
uv run hiyelx validate-config my-arm/hiyelx.yaml
# Output: configuration=valid

# Inspect resources & controllable frames and execute joint commands via hiyelx.Machine
uv run python examples/machine_sdk_quickstart.py my-arm/hiyelx.yaml resources
uv run python examples/machine_sdk_quickstart.py my-arm/hiyelx.yaml wave
uv run python examples/machine_sdk_quickstart.py my-arm/hiyelx.yaml zero
```

Starter CLI templates: `4-dof-arm`, `6-dof-arm`, `diff-drive`, `gimbal`, `blank`.  
Full Python SDK & CLI documentation: [`development/cli-and-python-sdk.md`](development/cli-and-python-sdk.md).

---

## 4. Plan a Signed 50 Hz Trajectory & Audit `PolicyShield`

```bash
# Plan, verify, and execute an immutable SHA-256 signed 50 Hz TOPP-RA trajectory
uv run hiyelx motion plan my-arm/hiyelx.yaml --profile toppra --seed 42 --out plan.json
uv run hiyelx motion verify plan.json
uv run hiyelx motion execute my-arm/hiyelx.yaml --plan plan.json

# Audit fail-closed PolicyShield across nominal, clipping, and collision-fault scenarios
uv run hiyelx policy test my-arm --scenario nominal --json
uv run hiyelx policy test my-arm --scenario limit_clip --json
uv run hiyelx policy test my-arm --scenario collision_block --json
```

---

## 5. Headless `HIYELX Forge` CI & LeRobot `v2.1` Export *(Optional MuJoCo Extra)*

```bash
uv pip install -e ".[mujoco]"

# Execute a 5-seed 500 Hz Domain Randomization CI gate and export a LeRobot v2.1 dataset
uv run hiyelx verify my-arm --plan plan.json --seeds 5 --lerobot-out ./lerobot_ds --json

# Run fail-closed structural & statistical validation on the exported dataset
uv run hiyelx dataset validate ./lerobot_ds --json
```

---

## 6. Launch HIYELX Studio & Drive the 3D Scene Live

```bash
pnpm --dir studio-app install --frozen-lockfile && pnpm --dir studio-app build
uv run hiyelx studio --web
```

`hiyelx studio --web` launches `StudioHost` on `http://127.0.0.1:<port>/app/` (zero login barrier, authenticated automatically with a single-session 256-bit capability token):

1. **Fleet Console:** Explore the 5 `@hiyelx Verified` platforms (**`Discobolus A6`**, **`Kouros S5`**, **`Laocoon B8`**, **`Lagari R2`**, **`Hera M6`**) or click **New Machine** to start from a clean slate.
2. **Configure (`Topology · Builder · Code`):** Add composable resources (`sim.arm`, `sim.gripper`, sensors), link coordinate frames (`parent: "arm-1"`, `z: 196` mm), author geometric workcell zones, and edit `robot.yaml` / `environment.yaml` with live URDF preview.
3. **Connect:** Copy `api-key.json` + IDE setup (`hiyelx connect init`), verify with `Ping`, and launch starter `HiyelxProgram` scripts from VS Code, Cursor, or terminal.
4. **Operate (`Live · Control · Praxis`):** Watch the 60 FPS 3D stage and structured **IDE Command Stream** move live from your IDE, jog joints/Cartesian frames with inline two-way Saved Poses, compile tasks to Python with **`HIYELX Praxis (SI)`**, verify trajectories in `HIYELX Pulse` / 500 Hz `HIYELX Forge`, export **LeRobot `v2.1`**, and test **`PolicyShield`** / `Safe Stop`.
5. **Observe:** Inspect live SSE telemetry (`Monitor`), scrub recorded `history.sqlite3` runs (`Replay` → **`Replay in Forge`**), and diagnose faults (`Diagnostics`).

---

## Cleanup

```bash
rm -rf my-arm plan.json lerobot_ds
```

> **macOS `pytest` note:** Run the Python test suite with `TMPDIR=/tmp uv run pytest` so Unix-domain test socket paths stay within macOS kernel length limits.
