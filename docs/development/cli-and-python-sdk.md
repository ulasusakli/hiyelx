# Python SDK (`hiyelx.Machine`) & CLI Reference

HIYELX provides two primary developer entrypoints outside the visual Studio workbench:

1. **`from hiyelx import Machine`** — Async Python SDK for controlling simulated, live-Studio, or HAL-backed machines from VS Code, Cursor, or any Python 3.12+ script.
2. **`hiyelx` CLI** — Deterministic command-line workflows for scaffolding, configuration validation, motion planning, `HIYELX Forge` Domain Randomization CI, `PolicyShield` auditing, LeRobot `v2.1` validation, `RobotDesign` packaging, and Studio launch.

---

## 1. `hiyelx.Machine` Python SDK

### Connecting to a Machine

`Machine.connect(...)` accepts either a **local YAML path** (booting an in-process `RuntimeManager`) or a **live loopback `StudioHost` URL** (driving HIYELX Studio's 3D Motion and Simulate scenes live over `127.0.0.1`):

```python
import asyncio
from hiyelx import Machine


async def main() -> None:
    # Option A — Offline in-process execution against robot.yaml / hiyelx.yaml
    async with await Machine.connect("my-arm/hiyelx.yaml") as machine:
        print(await machine.resources())

    # Option B — Live 127.0.0.1 loopback control of HIYELX Studio's 3D Scene
    # Copy api-key.json from Studio -> Configure -> Connection -> Connect Python
    async with await Machine.connect(
        "http://127.0.0.1:8765",
        api_key_file="api-key.json",
    ) as machine:
        await machine.motion.move_to(0.38, 0.04, 0.36, frame="gripper-1")


asyncio.run(main())
```

> You can also pass a full Studio launch URL containing `#capability=<token>` or pass `api_key="<token>"` directly in memory. Non-loopback HTTP targets are rejected fail-closed.

### Public SDK Surface (`hiyelx`)

| Symbol | Methods / Properties | Description |
|---|---|---|
| **`Machine`** | `await Machine.connect(address, *, api_key=None, api_key_file=None, timeout_s=5.0)`<br>`await Machine.from_config(config_path)`<br>`await machine.resources() -> list[str]`<br>`await machine.resource_details() -> tuple[MachineResourceInfo, ...]`<br>`await machine.state() -> MachineLiveState`<br>`machine.arm(name="arm-1") -> ArmClient`<br>`machine.gripper(name="gripper-1") -> GripperClient`<br>`machine.motion -> MotionClient`<br>`machine.camera(name) -> CameraClient`<br>`machine.imu(name) -> ImuClient`<br>`machine.base(name) -> BaseClient`<br>`machine.world -> WorldClient`<br>`machine.poses -> PosesClient`<br>`await machine.safe_stop(*, reason=None) -> MachineLiveState`<br>`await machine.close()` | Async context-managed client handle with identical behavior across offline YAML configs and live `StudioHost` sessions. For structured applications, see [`HiyelxProgram` & `RobotCell`](coding-standard.md). |
| **`ArmClient`** | `await arm.move_joints(values, *, units="deg", smooth=False, speed=0.45, label=None)`<br>`await arm.joint_positions(*, units="deg") -> dict[str, float]`<br>`await arm.zero(smooth=False)` | Commands ordered joint vectors or `{joint_name: value}` mappings in degrees (`"deg"`, default) or radians (`"rad"`). |
| **`GripperClient`** | `await gripper.open(smooth=False)`<br>`await gripper.close(smooth=False)`<br>`await gripper.set_aperture(aperture_m, smooth=False)` | Actuates parallel-jaw end-effectors (`0.0 m` closed up to configured `max_aperture_m`). |
| **`MotionClient`** | `await machine.motion.frames() -> tuple[str, ...]`<br>`await machine.motion.move_to(x, y, z, *, frame=None, stream=False, realtime=False, max_speed=0.45, ...)`<br>`await machine.motion.run_route(route_path, ...)` | Lists controllable tip frames (`tool0`, `gripper-1`, `arm-1`), solves frame-aware IK with collision checking, streams 50 Hz trajectories, and runs portable `routes/*.yaml` bundles. |
| **`CameraClient` / `ImuClient` / `BaseClient`** | `await camera.capture()` · `await imu.read()` · `await base.drive(...)` / `await base.pose()` | Typed sensor and differential-drive AMR handles (`Lagari R2`, `Hera M6`) with live Studio sync. |
| **`WorldClient` / `PosesClient`** | `await machine.world.spawn(...)` / `attach(...)` / `detach(...)`<br>`await machine.poses.list()` / `add(...)` / `save(...)` / `delete(...)` | Live 3D workpiece & obstacle synchronization plus two-way Saved Poses synchronized with Studio **Operate**. |
| **`MachineLiveState`** | `machine_id`, `machine_name`, `revision`, `command_revision`, `resources`, `joint_names`, `joint_positions_rad`, `joint_positions_deg`, `gripper_apertures_m`, `target_frames`, `safe_stopped`, `last_command`, `last_source`, `updated_at_utc` | Immutable snapshot returned by `state()` and every mutating command. |
| **`MachineResourceInfo`** | `id`, `model`, `category`, `parent` | Metadata for each declared resource and its coordinate frame parent (`"world"` or parent component ID). |
| **Exceptions** | `MachineClientError` (base)<br>`MachineConnectionError` (transport / capability / config load)<br>`MachineCommandError` (unreachable IK, collision, invalid parameter) | Typed exception hierarchy; non-finite (`NaN`/`Inf`), unreachable, or colliding commands fail closed with `MachineCommandError`. |

Runnable CLI example included in the repository: [`examples/machine_sdk_quickstart.py`](../../examples/machine_sdk_quickstart.py).

---

## 2. `hiyelx` Command-Line Interface Reference

Run any command inside the workspace with `uv run hiyelx <command> --help`.

### Project Setup & Configuration

| Command | Description |
|---|---|
| `hiyelx init <name> [--template {4-dof-arm,6-dof-arm,diff-drive,gimbal,blank}] [--physics {kinematic,mujoco,pybullet}] [--output <dir>]` | Scaffold a local simulation-first robot project directory. |
| `hiyelx probe [--json]` | Inspect local Python, CPU/GPU (`CUDA`/`ROCm`/`Metal`), simulation kernels (`Pulse`/`Forge`), optional HAL extras, and Studio web bundle readiness. |
| `hiyelx validate-config <path>` | Fail-closed schema and DAG validation of `robot.yaml` (`v2`) or multi-part `hiyelx.yaml` (`v3`). |
| `hiyelx run <target> [--physics {auto,kinematic,mujoco}] [--duration <seconds>] [--dry-run] [--json]` | Run a local config (`robot.yaml` / `hiyelx.yaml`), `RobotDesign` directory, curated alias (`so-101`, `discobolus-a6`, `kouros-s5`, `laocoon-b8`, `lagari-r2`, `hera-m6`), or HIYELX Hub ref in the local runtime. |
| `hiyelx demo` | Run the deterministic built-in loopback runtime smoke demo. |

### HIYELX Studio & Foreground Runtime Control

| Command | Description |
|---|---|
| `hiyelx studio [--web] [--port <port>] [--write-credentials <file>] [--app-dir <dir>]` | Start loopback `StudioHost` (`127.0.0.1`, ephemeral port & 256-bit capability token) and open HIYELX Studio in the default browser. |
| `hiyelx connect init <dir>` / `hiyelx connect check` | Scaffold a local IDE client project (`api-key.json` + starter `HiyelxProgram`) and verify live loopback connectivity to `StudioHost`. |
| `hiyelx runtime start <config> [--session <id>]` | Start and own a foreground local simulation runtime recording to `history.sqlite3`. |
| `hiyelx runtime status [--session <id>]` | Query sanitized runtime health and resource states over the private Unix control socket. |
| `hiyelx runtime preview [--session <id>]` | Print a canonical JSON simulation preview snapshot. |
| `hiyelx runtime runs ...` / `hiyelx runtime events ...` | List, inspect, and prune durable `history.sqlite3` runs and event streams. |
| `hiyelx runtime stop [--session <id>]` | Trigger ordered `safe_stop()` and clean runtime shutdown. |

### `RobotDesign` Packages & Scoped Registry (`hiyelx design`)

| Command | Description |
|---|---|
| `hiyelx design init-so101 <output_dir>` | Generate a reference 5-DOF arm + gripper `RobotDesign` package (`design.yaml` + `model.urdf`). |
| `hiyelx design import <urdf_or_zip> --out <dir>` | Import a CAD `.urdf` file, folder, or `.zip` bundle into a canonical `RobotDesign` package. |
| `hiyelx design check <design_dir>` | Fail-closed validation of `design.yaml`, branching URDF kinematics, self-collision clearance, and optional `HIYELX Forge` MJCF compilation. |
| `hiyelx design list [--workspace <id>]` | List accessible designs across `local`, `workspace`, and `community` scopes. |
| `hiyelx design publish <design_dir> --scope {workspace,community}` | Validate and publish a design package into a scoped registry tier. |
| `hiyelx design bind <design_ref> --out <robot.yaml>` | Generate a bound `robot.yaml` (`v2`) mapping actuators/sensors (`bind_to`) and default `calibration` slots. |

### Motion Planning, `HIYELX Forge` CI & Physical-AI Safety

| Command | Description |
|---|---|
| `hiyelx motion plan <config> [--profile toppra] [--seed 42] --out <plan.json>` | Plan and SHA-256 sign a 50 Hz `MotionPlanSnapshot`. |
| `hiyelx motion verify <plan.json>` | Cryptographically and structurally verify a saved `MotionPlanSnapshot`. |
| `hiyelx motion execute <config> --plan <plan.json>` | Execute a verified `MotionPlanSnapshot` through `RuntimeMotionExecutor`. |
| `hiyelx motion benchmark <config>` | Compare `TOPP-RA`, `S-Curve`, `Minimum-Jerk`, and `Trapezoidal` parameterizations. |
| `hiyelx verify <path> [--plan <plan.json>] [--seeds 5] [--controller {computed_torque,pid_ff,impedance}] [--min-pass-rate 100] [--export-episodes <dir>] [--lerobot-out <dir>] [--json]` | Run headless 500 Hz `HIYELX Forge` Domain Randomization CI (`mass`, `friction`, `damping`, pose jitter) and optionally export synthetic or LeRobot `v2.1` datasets. |
| `hiyelx policy test <path> --scenario {nominal,limit_clip,collision_block,...} [--json]` | Probe `PolicyShield` runtime safety verdicts deterministically. |
| `hiyelx dataset validate <dataset_dir> [--json]` | Fail-closed schema, episode, and feature-statistics validation of a LeRobot `v2.1` dataset. |

### External Drivers, Hardware Preflight & Fleet Provisioning

| Command | Description |
|---|---|
| `hiyelx scaffold motor-driver <dir> --package-name <pkg> --model-name <model>` | Generate a standalone external HAL motor driver Python package with 5 software compliance tests. |
| `hiyelx hardware preflight <acceptance.yaml>` | Validate and print a sanitized physical hardware readiness plan without energizing actuators. |
| `hiyelx deploy plan <hiyelx.yaml>` | Validate a `v2` or `v3` configuration and print a deterministic rollout plan. |
| `hiyelx deploy provision-defaults --workspace <slug> ...` | Emit a zero-touch `hiyelx-defaults.json` provisioning manifest. |
