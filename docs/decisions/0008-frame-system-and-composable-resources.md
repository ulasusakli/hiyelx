# ADR 0008: Composable Resources, Component Frame Tree & `hiyelx.Machine` Python SDK

- **Status:** Accepted
- **Date:** 2026-12-08
- **Refines:** [ADR 0007](0007-design-bound-machines-and-workspace-simulation.md)

## Context

Robotics engineers need a friction-free path from an empty machine to a spatially accurate 3D workcell controlled from standard Python tooling (`VS Code`, `Cursor`, `terminal`) — without being forced to author a monolithic URDF upfront or use a toy in-browser Python IDE.

## Decision

### 1. Four-Term Composable Resource Vocabulary

Standardize across schemas, SDK, Studio, and documentation on four terms:

- **Component:** Hardware controlled by a machine (`sim.arm`, `sim.gripper`, `sim.servo`, `sim.bldc`, `motor.dynamixel.xl430`, `mock.camera`, `sim.imu`, `sim.range_sensor`, `sim.encoder`).
- **Service:** Software capability operating over components (`motion`, `vision`, `navigation`, `data_capture`).
- **Resource:** Any Component or Service configured on a machine.
- **Module:** Built-in HAL preset or external driver package implementing one or more resources.

### 2. Right-Handed Component `frame` Tree (`robot.yaml` v2 & `hiyelx.yaml` v3)

Every `ComponentDefinition` in Python (`hiyelx.config.v2.models`) and TypeScript (`@hiyelx/config-engine`) supports an optional `frame` block:

```json
{
  "parent": "arm-1",
  "translation": { "x": 0, "y": 0, "z": 196 },
  "orientation": {
    "type": "ov_degrees",
    "value": { "x": 0, "y": 0, "z": 1, "th": 0 }
  },
  "geometry": {
    "type": "box",
    "x": 70,
    "y": 90,
    "z": 130
  }
}
```

- **Units & Defaults:** Translations and collision geometry dimensions (`box`, `sphere`, `capsule`) are authored in **millimeters (mm)** and converted deterministically to SI meters internally. Newly added components default to `parent: "world"` at `(0, 0, 0)` with identity `ov_degrees`.
- **Fail-Closed Acyclic Validation:** Missing parents, self-parenting, and cycles (`A → B → A`) fail validation immediately in both Pydantic and Zod.
- **Unified Planner, Physics & 3D Scene Consumption:** `FrameTree`, `HiyelxMotionService` (`target_frame`), `HIYELX Forge` (`mjcf_compiler.py`), and Studio's `WebGLRobotStage` (`WorldFrameTreeOverlay`) consume the exact same transform hierarchy and static/attached `frame.geometry` collision volumes.

### 3. `hiyelx.Machine` Python SDK & Loopback 3D Bridge (`No Embedded Browser IDE`)

- **External IDE Workflow:** Studio's `Configure → Code` view remains strictly dedicated to declarative configuration files (`robot.yaml`, `hiyelx.yaml`, `diff.patch`, and read-only SDK snippet preview). Engineers write application code in their own Python environment using **`from hiyelx import Machine`** (`src/hiyelx/client.py`).
- **Dual-Target Parity:**
  - `await Machine.connect("robot.yaml")` runs an in-process `RuntimeManager` + frame-aware solver directly.
  - `await Machine.connect("http://127.0.0.1:<port>", api_key_file="api-key.json")` connects over `127.0.0.1` (`X-HIYELX-Studio-Capability`) to `StudioHost`'s `LiveMachineControlStore` (`GET /api/v1/machine/state`, `POST /api/v1/machine/command`), driving Studio's 3D Motion and Simulate scenes live with separate `revision` and `command_revision` counters to prevent feedback loops.

## Consequences

- **Positive:** Blank machines start clean yet support instant modular assembly (`arm-1` + `gripper-1` at `+196 mm`); 3D visualization, frame-aware IK, collision checking, and 500 Hz MuJoCo physics stay 100% synchronized; Python developers get a clean, local-first SDK without browser-IDE bloat.
