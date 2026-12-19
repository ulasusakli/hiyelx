# HIYELX Python Coding Standard

This document defines the official coding standard for writing clean, smooth, fail-closed robotics applications with the **`hiyelx`** Python SDK — whether executing against local HIYELX Studio (`127.0.0.1`), an offline `robot.yaml`, or physical hardware behind the HAL.

---

## 1. Core Design Principles

1. **Declarative Geometry, Imperative Steps:** Declare cell poses (`Pose3D`, `Pose2D`, `JointPose`) and workpieces (`Workpiece`) as immutable module constants at the top of the file; keep task logic inside named `async with cell.step(...)` blocks.
2. **Smooth Real-Time Motion by Default:** Never teleport joints across a workspace. Use `RobotCell` and `MotionSpeed` profiles (`PRECISION`, `NOMINAL`, `CRUISE`) so every move plans collision-free 50 Hz trajectories or minimum-jerk quintic S-curves paced by a drift-free monotonic clock.
3. **Fail-Closed Lifecycle:** Every application subclasses `HiyelxProgram` (`setup → run → teardown`). Any unhandled exception or `Ctrl+C` automatically invokes `safe_stop()` before exit.
4. **Zero Hardcoded Secrets or Vendor Types:** Credentials always live in local `api-key.json` (mode `0600`, git-ignored). Application code imports only `hiyelx` — never vendor SDKs (`mujoco`, `dynamixel_sdk`, etc.).

---

## 2. Standard Program Structure (`HiyelxProgram`)

```python
"""Smooth Pick & Place following the HIYELX Python Coding Standard."""

from hiyelx import HiyelxProgram, MotionSpeed, Pose3D, RobotCell, Workpiece

# 1. Declarative Cell Geometry (meters) & Workpieces
PICK = Pose3D(x=0.28, y=-0.10, z=0.16)
PLACE = Pose3D(x=-0.24, y=0.14, z=0.12)
CUBE = Workpiece(id="blue-cube", size_m=(0.048, 0.048, 0.048), color="#2563eb")


# 2. Structured Program Lifecycle
class PickAndPlaceProgram(HiyelxProgram):
    name = "discobolus-pick-and-place"
    default_speed = MotionSpeed.NOMINAL
    target_frame = "tool0"

    async def setup(self, cell: RobotCell) -> None:
        await cell.spawn(CUBE, at=PICK)
        await cell.open_gripper()

    async def run(self, cell: RobotCell) -> None:
        async with cell.step("approach-pick"):
            await cell.move_to(PICK.above(0.16), speed=MotionSpeed.CRUISE)

        async with cell.step("grasp-cube"):
            await cell.move_to(PICK, speed=MotionSpeed.PRECISION)
            await cell.grasp(CUBE)
            await cell.dwell(0.25)

        async with cell.step("transfer"):
            await cell.move_to(PICK.above(0.16), speed=MotionSpeed.NOMINAL)
            await cell.move_to(PLACE.above(0.16), speed=MotionSpeed.CRUISE)

        async with cell.step("release-cube"):
            await cell.move_to(PLACE, speed=MotionSpeed.PRECISION)
            await cell.release(CUBE, at=PLACE, color="#10b981")
            await cell.dwell(0.25)
            await cell.move_to(PLACE.above(0.16), speed=MotionSpeed.NOMINAL)

    async def teardown(self, cell: RobotCell) -> None:
        await cell.home(speed=MotionSpeed.NOMINAL)


if __name__ == "__main__":
    PickAndPlaceProgram.execute()
```

### Built-In CLI Flags on Every `HiyelxProgram`

`MyProgram.execute()` automatically provides a standardized CLI interface:

```bash
uv run python pick_and_place.py                     # Live StudioHost via ./api-key.json (real-time smooth)
uv run python pick_and_place.py --speed 0.5         # Half-speed careful commissioning run
uv run python pick_and_place.py --config robot.yaml # Headless offline run against robot.yaml
uv run python pick_and_place.py --fast              # Disable real-time pacing for rapid verification
uv run python pick_and_place.py --key ./my-key.json # Explicit credential file path
```

---

## 3. Speed Zones (`MotionSpeed`)

Always match the motion speed profile to the risk and precision of the phase:

| Preset | Profile | Speed Scale | Duration Scale | Recommended Use |
|---|---|---|---|---|
| `MotionSpeed.PRECISION` | `s_curve` | `0.28` | `1.55×` | Final pick approach, grasping, insertion, releasing, calibration |
| `MotionSpeed.NOMINAL` | `s_curve` | `0.45` | `1.20×` | Carrying payloads, lifting, homing, AMR docking *(default)* |
| `MotionSpeed.CRUISE` | `toppra` | `0.68` | `1.00×` | Free-space transit well clear of fixtures and workpieces |
| `MotionSpeed.custom(0.35)` | configurable | `(0.05, 1.0]` | configurable | Custom process tuning |

---

## 4. Spatial & Actuator Primitives

- **`Pose3D(x, y, z, roll_deg=None, pitch_deg=None, yaw_deg=None)`** — Immutable 3D Cartesian pose in meters with fluent helpers: `.above(dz_m)`, `.below(dz_m)`, `.offset(dx=, dy=, dz=)`, `.with_orientation(...)`, `.distance_to(other)`.
- **`Pose2D(x, y, heading_deg=0.0)`** — Immutable planar AMR waypoint in meters and degrees with `.heading_rad` and `.offset(...)`.
- **`JointPose.degrees(j1, j2, ...)` / `JointPose.from_map({...})`** — Explicit degree-space joint target.
- **`Workpiece(id, size_m, color, shape="box")`** — Declarative 3D workpiece paired with `cell.spawn(...)`, `cell.grasp(...)`, and `cell.release(...)`.
- **`async with cell.step("step-name"):`** — Tags every motion command sent inside the block so HIYELX Studio's **Operate → IDE Command Stream** displays clear phase names instead of raw low-level calls, and populates `ProgramRunReport.steps`.

---

## 5. Saved Poses (Built-In `Zero` + Custom Poses)

Every HIYELX robot starts with the built-in **`Zero`** reference pose (slot `1`), and lets you bookmark custom poses synchronized two-way between **HIYELX Studio → Operate** and the Python SDK (**Free**: up to 3 custom poses; **Pro**: unlimited):

```python
async def run(self, cell: RobotCell) -> None:
    # Inspect Zero + any custom poses saved in Studio or Python
    for pose in await cell.poses.list():
        print(f"{pose.name} -> {pose.joints_deg}")

    # Create or update a custom pose from code (immediately visible in Studio Operate!)
    await cell.add_pose("Conveyor Pick", JointPose.degrees(25, -40, 62, 0, 58, 0))
    # Or capture the robot's current live joint angles
    await cell.add_pose("Drop Hover")

    # Glide smoothly to a saved pose by name or slot
    await cell.go_to_pose("Conveyor Pick", speed=MotionSpeed.PRECISION)
    await cell.go_to_pose("Zero", speed=MotionSpeed.NOMINAL)

    # Remove a custom pose when no longer needed (`Zero` is protected)
    await cell.delete_pose("Drop Hover")
```

For low-level `Machine` access, use `machine.poses.list()`, `machine.poses.get(slot_or_name)`, `machine.poses.add(name, joints_deg)`, `machine.poses.save(slot, name, joints_deg)`, `machine.poses.save_current(slot, name)`, and `machine.poses.delete(slot_or_name)`.

---

## 6. Low-Level `Machine` API (Smooth Escape Hatch)

When writing quick scripts or custom loops directly against `hiyelx.Machine`, opt into smooth S-curve motion explicitly:

```python
async with await Machine.connect(api_key_file="api-key.json") as machine:
    await machine.arm("arm-1").move_joints([0, -35, 50, 0, 40, 0], smooth=True, speed=0.45)
    await machine.motion.move_to(0.28, -0.10, 0.32, frame="tool0", stream=True, realtime=True, max_speed=0.45)
    await machine.gripper("tool_gripper").close(smooth=True)
    await machine.arm("arm-1").zero(smooth=True)
```

---

## 7. Testing Your Programs Deterministically

Every `HiyelxProgram` can be tested directly in `pytest` without real-time sleeps by passing `realtime=False`:

```python
async with await Machine.connect("robot.yaml") as machine:
    report = await PickAndPlaceProgram().run_program(machine, realtime=False, verbose=False)
    assert report.status == "completed"
    assert report.safe_stopped is False
```

> **Safety Note:** `HiyelxProgram`'s automatic `safe_stop()` and collision checks provide a best-effort software engineering baseline, **not** certified functional safety (ISO 13849 / IEC 61508). Always keep an independent physical E-Stop when operating real hardware.
