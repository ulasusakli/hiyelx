"""Built-in HIYELX component presets (simulation-first for v1.0)."""

from hiyelx.presets.sim import (
    SERVO_PROFILES,
    SimBLDC,
    SimEncoder,
    SimGripper,
    SimIMU,
    SimPresetError,
    SimPresetLimitError,
    SimRangeSensor,
    SimServo,
    SimServoProfile,
    register_sim_presets,
)

__all__ = [
    "SERVO_PROFILES",
    "SimBLDC",
    "SimEncoder",
    "SimGripper",
    "SimIMU",
    "SimPresetError",
    "SimPresetLimitError",
    "SimRangeSensor",
    "SimServo",
    "SimServoProfile",
    "register_sim_presets",
]
