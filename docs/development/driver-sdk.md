# External Motor Driver SDK & Porting Guide

Build, validate, and distribute external HAL motor drivers as standalone Python packages without modifying HIYELX core. Applications import the driver package explicitly and register its model identifier into a `ModelRegistry`. Configuration files (`robot.yaml` / `hiyelx.yaml`) remain pure declarative data — HIYELX never dynamically imports Python code from YAML.

---

## 1. Scaffold a Standalone Driver Package

```bash
uv run hiyelx scaffold motor-driver ./acme-driver \
  --package-name acme_motor_driver \
  --model-name motor.acme.servo
```

The generator refuses to overwrite existing directories and produces a ready-to-test Python 3.12 package containing `pyproject.toml`, typed driver scaffolding, sample configuration, and 5 software-only compliance tests.

---

## 2. Implement the HAL Contract

1. **Frozen Pydantic v2 Settings:** Define a strict configuration model (`ConfigDict(extra="forbid", frozen=True, strict=True)`) validating device paths, bus IDs, baud rates, and velocity/torque bounds before startup.
2. **`Motor` Subclass in SI Units:** Subclass `hiyelx.components.Motor` and implement `_on_start`, `_on_shutdown`, `_apply_command`, and `_read_state` strictly in SI radians (`rad`, `rad/s`). Never expose vendor SDK classes or raw register integers above the driver boundary.
3. **Automatic Physical Calibration Compatibility:** Because `RuntimeManager` wraps joints declaring `calibration` or `bind_to` inside `CalibratedMotor` (`q_hw = direction * q_logical + zero_offset_rad + trim_rad`), your driver operates purely in raw actuator radians — **do not** re-implement machine-specific zero offsets or sign inversions inside the driver.
4. **Non-Blocking Transport Access:** Offload blocking serial, USB, or CAN I/O off the `asyncio` event loop (`asyncio.to_thread` or dedicated I/O worker) with per-bus locking so runtime operation deadlines and `safe_stop()` remain responsive.
5. **Explicit Registration:**
   ```python
   from hiyelx.models import ModelRegistry
   from hiyelx.sdk import register_motor_driver

   def register_acme_motor(registry: ModelRegistry) -> None:
       register_motor_driver(
           registry,
           model_name="motor.acme.servo",
           settings_type=AcmeMotorSettings,
           builder=AcmeMotor,
       )
   ```

---

## 3. Software Compliance & Wheel Verification

Run `MotorComplianceFixture` and `run_motor_compliance(..., software_only=True)` **exclusively against deterministic in-memory or fake transports** — never against energized hardware.

Verify end-to-end non-editable wheel packaging of the external driver scaffold:

```bash
TMPDIR=/tmp uv run python scripts/verify_external_driver_install.py
```

---

## 4. Physical Hardware Porting Checklist

Before testing a driver on energized actuators:

- [ ] Protocol version, model number handshake, and datasheet unit conversions verified with unit tests.
- [ ] Software velocity and torque limits enforced prior to every bus write.
- [ ] `_on_start` verifies zero hardware error status and disables torque before switching operating modes.
- [ ] `_on_shutdown` executes best-effort zero velocity → torque disable → bus close in order, preserving the primary exception if multiple steps fail.
- [ ] Blocking transport calls are serialized per port and respect operation cancellation / deadlines.
- [ ] Physical bench tests are gated behind `-m hardware`, explicit operator consent environment variables, a secured unloaded actuator, and an independent physical power cutoff within reach.
