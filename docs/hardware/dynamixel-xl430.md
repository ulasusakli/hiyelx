# DYNAMIXEL XL430-W250-T Reference Driver

Single-motor TTL reference driver (`motor.dynamixel.xl430_w250_t`) over Protocol 2.0 at 57,600 baud (expected model number `1060`). Shared-bus ownership and additional DYNAMIXEL models are scheduled for `v1.5`.

---

## Configuration & Registration

Registration is explicit and performs zero I/O:

```python
from hiyelx.drivers.dynamixel import register_dynamixel_xl430_motor
from hiyelx.models import ModelRegistry

registry = ModelRegistry()
register_dynamixel_xl430_motor(registry)
```

```yaml
schema_version: "1"
resources:
  - identity: reference_motor
    model: motor.dynamixel.xl430_w250_t
    settings:
      device: /dev/tty.usbserial-REFERENCE
      motor_id: 1
      baud_rate: 57600
      max_abs_velocity_rad_s: 0.5
```

---

## Lifecycle & Control Table

- **Units:** Velocity = `0.229 rpm` (`rad/s`), Position = `0.088 deg` (`rad`), signed 32-bit two's-complement decoding, software velocity limit enforced before any serial write.
- **Startup:** Open port → set baud → ping & verify model `1060` → disable torque → set Velocity Control Mode (`1`) → write zero Goal Velocity → verify Hardware Error Status == `0` → enable torque.
- **Shutdown:** Ordered best-effort zero Goal Velocity → torque disable → port close.

---

## Opt-In Physical Bench Acceptance

Standard `uv run pytest` **never** touches hardware. Physical acceptance requires explicit opt-in consent, a secured unloaded actuator, an operator-owned acceptance config (never commit real device paths), and a physical power cutoff within reach:

```bash
HIYELX_PHYSICAL_OPERATION_CONSENT=I_ACCEPT_PHYSICAL_OPERATION \
HIYELX_HARDWARE_SECURED_NO_LOAD=1 \
HIYELX_HARDWARE_ACCEPTANCE_CONFIG=./operator-acceptance.yaml \
uv run pytest -m hardware tests/hardware/test_dynamixel_xl430_acceptance.py
```

> **Safety Boundary:** Software `safe_stop()` is not an emergency stop and does not constitute certified functional safety. Always maintain an independent physical power cutoff during hardware testing.
