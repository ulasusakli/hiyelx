# DYNAMIXEL XL430-W250-T Reference Driver

HIYELX ships an optional reference physical smart-servo driver (`uv add "hiyelx[dynamixel]"` / `pip install "hiyelx[dynamixel]"`) for the **ROBOTIS DYNAMIXEL XL430-W250-T** over Protocol 2.0 half-duplex TTL serial (`57,600` baud default, expected firmware model number `1060`). Multi-motor SyncRead/SyncWrite, position/torque modes, and additional actuator families (`Feetech STS3215`, USB Camera, Serial IMU) are scheduled in **`v2.0.0-beta.1` (Faz 2 · `HIYELX Bridge` HAL v2)**.

---

## 1. Driver Registration & Low-Level Contract

Driver registration is explicit and performs zero serial I/O at registration time:

```python
from hiyelx.drivers.dynamixel import register_dynamixel_xl430_motor
from hiyelx.models import ModelRegistry

registry = ModelRegistry()
register_dynamixel_xl430_motor(registry)
```

### Control Table & Lifecycle Behavior

- **SI Unit Conversions:** Velocity uses `0.229 rpm` per LSB (`rad/s`), position uses `0.088 deg` per pulse (`rad`, 4,096 PPR 12-bit encoder) with signed 32-bit two's-complement decoding. Software velocity caps are enforced before any packet leaves Python.
- **Deterministic Startup:** Open serial port → configure baud rate → ping & verify model number `1060` → disable torque → select Velocity Control Mode (`1`) → write zero Goal Velocity → assert Hardware Error Status == `0` → enable torque.
- **Ordered Safe Shutdown:** Commands zero Goal Velocity → disables torque → closes the serial handle, preserving diagnostics if serial communication drops mid-shutdown.

---

## 2. Machine Binding & Physical Calibration (`robot.yaml` v2)

When binding a physical joint to a `RobotDesign` (or configuring a bespoke machine in Studio), physical mounting offsets (`zero_offset_rad`), direction inversions (`direction: 1 | -1`), and fine trim (`trim_rad`) stay strictly in machine-local `robot.yaml` — handled transparently by `CalibratedMotor` (`q_hw = direction * q_logical + zero_offset_rad + trim_rad`):

```yaml
schema_version: "2"
backend: hardware
physics_engine: kinematic
robot:
  id: bench-joint-01
  name: XL430 Bench Joint
  version: "1.0.0"
  design_ref: community/hiyelx/kouros-s5@1.0.0
components:
  - id: shoulder_pan_servo
    category: actuator
    model: motor.dynamixel.xl430
    bind_to:
      joint: shoulder_pan
    calibration:
      zero_offset_rad: 0.0524
      direction: -1
      trim_rad: 0.0
    settings:
      port: /dev/ttyUSB0
      baud_rate: 57600
      motor_id: 1
      timeout_s: 0.25
```

Validate hardware readiness offline before energizing the bus:

```bash
uv run hiyelx hardware preflight examples/configs/hardware-acceptance-preflight.yaml
```

---

## 3. Opt-In Physical Bench Acceptance (`pytest -m hardware`)

Standard `uv run pytest` runs **100% offline against fake transports** and never touches `/dev/tty*` ports. Running against an energized XL430 bench setup requires explicit operator consent, a mechanically secured **unloaded** horn, an operator-owned config file (never commit machine-specific `/dev/tty*` paths), and a physical power cutoff within arm's reach:

```bash
HIYELX_PHYSICAL_OPERATION_CONSENT=I_ACCEPT_PHYSICAL_OPERATION \
HIYELX_HARDWARE_SECURED_NO_LOAD=1 \
HIYELX_HARDWARE_ACCEPTANCE_CONFIG=./operator-acceptance.yaml \
uv run pytest -m hardware tests/hardware/test_dynamixel_xl430_acceptance.py
```

> **Safety Disclosure:** Software `safe_stop()` and velocity limits are a best-effort engineering baseline — **not** certified functional safety (ISO 13849 / IEC 61508). Always keep a physical emergency power switch within immediate reach when testing energized actuators.
