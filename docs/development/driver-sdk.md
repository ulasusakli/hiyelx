# External Motor Driver SDK & Porting Guide

Build, validate, and package external motor drivers without editing HIYELX core. Applications import the driver package explicitly and register its stable model name in their own `ModelRegistry` instance. Configuration remains strictly data — HIYELX never imports Python modules from YAML.

---

## 1. Scaffold a New Driver Package

```bash
uv run hiyelx scaffold motor-driver ./acme-driver \
  --package-name acme_motor_driver \
  --model-name motor.acme.reference
```

The scaffold refuses to overwrite existing paths and generates a standalone Python 3.12 package (`pyproject.toml`, `runtime.yaml`, driver implementation, and 5 software-only compliance tests).

---

## 2. Implement the Contract

1. **Strict Settings:** Define a frozen Pydantic v2 model (`extra="forbid", frozen=True, strict=True`).
2. **Motor Subclass:** Subclass `hiyelx.components.Motor` implementing `_on_start`, `_on_shutdown`, `_apply_command`, and `_read_state` in SI units (`rad`, `rad/s`). Never leak vendor SDK types or raw register integers across the API boundary.
3. **Non-Blocking I/O:** Offload blocking serial/CAN/USB calls off the `asyncio` event loop and serialize transport access per device.
4. **Explicit Registration:**
   ```python
   from hiyelx.models import ModelRegistry
   from hiyelx.sdk import register_motor_driver

   def register_acme_motor(registry: ModelRegistry) -> None:
       register_motor_driver(
           registry,
           model_name="motor.acme.reference",
           settings_type=AcmeMotorSettings,
           builder=AcmeMotor,
       )
   ```

---

## 3. Software Compliance & Clean-Wheel Verification

Use `MotorComplianceFixture` and `run_motor_compliance(..., software_only=True)` **only** with in-memory or deterministic fake transports — never against energized physical actuators.

Verify isolated non-editable wheel installation end-to-end:

```bash
TMPDIR=/tmp uv run python scripts/verify_external_driver_install.py
```

---

## 4. Hardware Porting Checklist

Before running a driver on real hardware:

- [ ] Fixed device identity, protocol version, and unit conversions verified against datasheet.
- [ ] Software velocity/torque bounds enforced before every transport write.
- [ ] Startup verifies device health and disables torque before configuring operating mode.
- [ ] Shutdown attempts zero velocity → torque disable → port close in order, preserving failure diagnostics.
- [ ] Blocking SDK calls isolated from the `asyncio` loop with per-port lock and operation deadline support.
- [ ] Physical bench acceptance uses an explicit opt-in pytest marker (`-m hardware`), unloaded secured actuator, and reachable physical power cutoff.
