"""Simulation-only actuator presets for HIYELX v1.0."""

from __future__ import annotations

from dataclasses import dataclass
from math import isfinite, pi
from threading import RLock
from typing import TYPE_CHECKING, Final

from hiyelx.components.motor import Motor, MotorCommand, MotorState
from hiyelx.core.capabilities import ComponentCapability
from hiyelx.core.component import Component
from hiyelx.core.types import ComponentCategory
from hiyelx.resources import (
    DEFAULT_OPERATION_DEADLINES,
    LifecycleState,
    OperationDeadlinePolicy,
    ResourceIdentity,
)

if TYPE_CHECKING:
    from hiyelx.config.v2.models import ComponentDefinition


class SimPresetError(ValueError):
    """Raised when a simulation preset configuration or input is invalid."""


class SimPresetLimitError(SimPresetError):
    """Raised when a command violates explicit actuator or sensor limits."""


def _as_finite_float(settings: dict[str, object], key: str, default: float) -> float:
    raw = settings.get(key, default)
    if isinstance(raw, bool) or not isinstance(raw, (int, float)):
        raise SimPresetError(f"setting {key!r} must be a finite number")
    value = float(raw)
    if not isfinite(value):
        raise SimPresetError(f"setting {key!r} must be finite")
    return value


@dataclass(frozen=True, slots=True)
class SimServoProfile:
    """Explicit physical envelope for a simulated servo preset."""

    name: str
    min_angle_deg: float
    max_angle_deg: float
    max_speed_deg_per_s: float
    max_torque_nm: float
    pulse_min_us: int
    pulse_max_us: int


SERVO_PROFILES: Final[dict[str, SimServoProfile]] = {
    "MG995": SimServoProfile(
        name="MG995",
        min_angle_deg=0.0,
        max_angle_deg=180.0,
        max_speed_deg_per_s=300.0,
        max_torque_nm=1.0,
        pulse_min_us=500,
        pulse_max_us=2500,
    ),
    "XL430": SimServoProfile(
        name="XL430",
        min_angle_deg=-180.0,
        max_angle_deg=180.0,
        max_speed_deg_per_s=366.0,
        max_torque_nm=1.4,
        pulse_min_us=0,
        pulse_max_us=4095,
    ),
    "GENERIC": SimServoProfile(
        name="GENERIC",
        min_angle_deg=-180.0,
        max_angle_deg=180.0,
        max_speed_deg_per_s=180.0,
        max_torque_nm=2.0,
        pulse_min_us=1000,
        pulse_max_us=2000,
    ),
}


class SimServo(Component):
    """Deterministic hardware-free simulated servo with explicit limit enforcement."""

    def __init__(
        self,
        identity: ResourceIdentity,
        *,
        profile: str = "GENERIC",
        min_angle_deg: float | None = None,
        max_angle_deg: float | None = None,
        max_speed_deg_per_s: float | None = None,
        max_torque_nm: float | None = None,
        initial_angle_deg: float = 0.0,
        deadline_policy: OperationDeadlinePolicy = DEFAULT_OPERATION_DEADLINES,
    ) -> None:
        profile_key = profile.strip().upper()
        if profile_key not in SERVO_PROFILES:
            raise SimPresetError(
                f"unknown servo profile {profile!r}; expected one of {tuple(SERVO_PROFILES)}"
            )
        base = SERVO_PROFILES[profile_key]
        resolved_min = base.min_angle_deg if min_angle_deg is None else min_angle_deg
        resolved_max = base.max_angle_deg if max_angle_deg is None else max_angle_deg
        resolved_speed = (
            base.max_speed_deg_per_s if max_speed_deg_per_s is None else max_speed_deg_per_s
        )
        resolved_torque = base.max_torque_nm if max_torque_nm is None else max_torque_nm

        if not (isfinite(resolved_min) and isfinite(resolved_max)) or resolved_min >= resolved_max:
            raise SimPresetError("min_angle_deg must be strictly less than max_angle_deg")
        if not isfinite(resolved_speed) or resolved_speed <= 0.0:
            raise SimPresetError("max_speed_deg_per_s must be positive")
        if not isfinite(resolved_torque) or resolved_torque <= 0.0:
            raise SimPresetError("max_torque_nm must be positive")
        if not isfinite(initial_angle_deg) or not (
            resolved_min <= initial_angle_deg <= resolved_max
        ):
            raise SimPresetLimitError(
                f"initial_angle_deg {initial_angle_deg} outside [{resolved_min}, {resolved_max}]"
            )

        super().__init__(
            identity,
            category=ComponentCategory.ACTUATOR,
            capabilities=(
                ComponentCapability.CAN_SET_POSITION,
                ComponentCapability.CAN_SET_VELOCITY,
                ComponentCapability.HAS_ANGULAR_POSITION,
                ComponentCapability.HAS_ANGULAR_VELOCITY,
            ),
            deadline_policy=deadline_policy,
        )
        self._profile = base
        self._min_angle_deg = resolved_min
        self._max_angle_deg = resolved_max
        self._max_speed_deg_per_s = resolved_speed
        self._max_torque_nm = resolved_torque
        self._lock = RLock()
        self._angle_deg = initial_angle_deg
        self._target_angle_deg = initial_angle_deg
        self._velocity_deg_per_s = 0.0
        self._safe_stopped = False

    @property
    def profile(self) -> SimServoProfile:
        return self._profile

    @property
    def min_angle_deg(self) -> float:
        return self._min_angle_deg

    @property
    def max_angle_deg(self) -> float:
        return self._max_angle_deg

    @property
    def max_speed_deg_per_s(self) -> float:
        return self._max_speed_deg_per_s

    @property
    def max_torque_nm(self) -> float:
        return self._max_torque_nm

    @property
    def angle_deg(self) -> float:
        with self._lock:
            return self._angle_deg

    @property
    def target_angle_deg(self) -> float:
        with self._lock:
            return self._target_angle_deg

    @property
    def velocity_deg_per_s(self) -> float:
        with self._lock:
            return self._velocity_deg_per_s

    @property
    def safe_stopped(self) -> bool:
        with self._lock:
            return self._safe_stopped

    def set_target_angle(self, angle_deg: float) -> None:
        """Command a target joint angle in degrees while RUNNING."""
        if self.state is not LifecycleState.RUNNING:
            raise SimPresetError(
                f"SimServo {self.identity!s} cannot accept commands while {self.state.value}"
            )
        if not isfinite(angle_deg):
            raise SimPresetLimitError("target angle must be finite")
        if angle_deg < self._min_angle_deg or angle_deg > self._max_angle_deg:
            raise SimPresetLimitError(
                f"target angle {angle_deg} deg exceeds limits "
                f"[{self._min_angle_deg}, {self._max_angle_deg}]"
            )
        with self._lock:
            self._safe_stopped = False
            self._target_angle_deg = angle_deg

    def step(self, dt_seconds: float) -> float:
        """Advance simulated servo position deterministically respecting max speed."""
        if not isfinite(dt_seconds) or dt_seconds < 0.0:
            raise SimPresetError("dt_seconds must be a finite non-negative number")
        with self._lock:
            if dt_seconds == 0.0 or self._safe_stopped:
                self._velocity_deg_per_s = 0.0
                return self._angle_deg
            delta = self._target_angle_deg - self._angle_deg
            max_step = self._max_speed_deg_per_s * dt_seconds
            if abs(delta) <= max_step:
                self._velocity_deg_per_s = delta / dt_seconds
                self._angle_deg = self._target_angle_deg
            else:
                direction = 1.0 if delta > 0.0 else -1.0
                self._velocity_deg_per_s = direction * self._max_speed_deg_per_s
                self._angle_deg += direction * max_step
            return self._angle_deg

    async def safe_stop(self) -> None:
        """Hold current angle immediately and zero commanded velocity."""
        with self._lock:
            self._target_angle_deg = self._angle_deg
            self._velocity_deg_per_s = 0.0
            self._safe_stopped = True


class SimBLDC(Motor):
    """Deterministic simulated brushless DC actuator with RPM and torque limits."""

    def __init__(
        self,
        identity: ResourceIdentity,
        *,
        max_rpm: float = 1200.0,
        max_torque_nm: float = 5.0,
        deadline_policy: OperationDeadlinePolicy = DEFAULT_OPERATION_DEADLINES,
    ) -> None:
        if not isfinite(max_rpm) or max_rpm <= 0.0:
            raise SimPresetError("max_rpm must be positive")
        if not isfinite(max_torque_nm) or max_torque_nm <= 0.0:
            raise SimPresetError("max_torque_nm must be positive")
        super().__init__(identity, deadline_policy=deadline_policy)
        self._capabilities = frozenset(
            (
                ComponentCapability.CAN_SET_VELOCITY,
                ComponentCapability.CAN_SET_TORQUE,
                ComponentCapability.HAS_ANGULAR_POSITION,
                ComponentCapability.HAS_ANGULAR_VELOCITY,
            )
        )
        self._max_rpm = max_rpm
        self._max_rad_per_s = (max_rpm * 2.0 * pi) / 60.0
        self._max_torque_nm = max_torque_nm
        self._lock = RLock()
        self._position_radians = 0.0
        self._velocity_radians_per_second = 0.0
        self._torque_nm = 0.0

    @property
    def max_rpm(self) -> float:
        return self._max_rpm

    @property
    def max_torque_nm(self) -> float:
        return self._max_torque_nm

    @property
    def torque_nm(self) -> float:
        with self._lock:
            return self._torque_nm

    def set_torque_limit_command(self, torque_nm: float) -> None:
        """Set a torque command within [-max_torque_nm, max_torque_nm]."""
        if self.state is not LifecycleState.RUNNING:
            raise SimPresetError(
                f"SimBLDC {self.identity!s} cannot accept torque commands while {self.state.value}"
            )
        if not isfinite(torque_nm) or abs(torque_nm) > self._max_torque_nm:
            raise SimPresetLimitError(
                f"torque {torque_nm} Nm exceeds limit +/-{self._max_torque_nm} Nm"
            )
        with self._lock:
            self._torque_nm = torque_nm

    async def _apply_command(self, command: MotorCommand) -> None:
        vel = command.angular_velocity_radians_per_second
        if abs(vel) > self._max_rad_per_s:
            raise SimPresetLimitError(
                f"velocity {vel:.3f} rad/s exceeds max_rpm {self._max_rpm} "
                f"({self._max_rad_per_s:.3f} rad/s)"
            )
        with self._lock:
            self._velocity_radians_per_second = vel

    async def _read_state(self) -> MotorState:
        with self._lock:
            return MotorState(
                angular_position_radians=self._position_radians,
                angular_velocity_radians_per_second=self._velocity_radians_per_second,
            )

    def step(self, dt_seconds: float) -> None:
        """Integrate angular position deterministically."""
        if not isfinite(dt_seconds) or dt_seconds < 0.0:
            raise SimPresetError("dt_seconds must be a finite non-negative number")
        with self._lock:
            self._position_radians += self._velocity_radians_per_second * dt_seconds

    async def safe_stop(self) -> None:
        """Zero velocity and torque immediately."""
        with self._lock:
            self._torque_nm = 0.0
            self._velocity_radians_per_second = 0.0
        await super().safe_stop()


class SimGripper(Component):
    """Deterministic simulated parallel gripper with aperture and grip-force limits."""

    def __init__(
        self,
        identity: ResourceIdentity,
        *,
        min_aperture_m: float = 0.0,
        max_aperture_m: float = 0.08,
        max_force_n: float = 40.0,
        grab_delay_ms: float = 250.0,
        initial_aperture_m: float | None = None,
        deadline_policy: OperationDeadlinePolicy = DEFAULT_OPERATION_DEADLINES,
    ) -> None:
        if not isfinite(min_aperture_m) or min_aperture_m < 0.0:
            raise SimPresetError("min_aperture_m must be non-negative")
        if not isfinite(max_aperture_m) or max_aperture_m <= min_aperture_m:
            raise SimPresetError("max_aperture_m must be strictly greater than min_aperture_m")
        if not isfinite(max_force_n) or max_force_n <= 0.0:
            raise SimPresetError("max_force_n must be positive")
        if not isfinite(grab_delay_ms) or grab_delay_ms < 0.0:
            raise SimPresetError("grab_delay_ms must be non-negative")

        start_aperture = max_aperture_m if initial_aperture_m is None else initial_aperture_m
        if not isfinite(start_aperture) or not (min_aperture_m <= start_aperture <= max_aperture_m):
            raise SimPresetLimitError("initial_aperture_m outside configured aperture bounds")

        super().__init__(
            identity,
            category=ComponentCategory.ACTUATOR,
            capabilities=(
                ComponentCapability.CAN_SET_APERTURE,
                ComponentCapability.CAN_SET_TORQUE,
            ),
            deadline_policy=deadline_policy,
        )
        self._min_aperture_m = min_aperture_m
        self._max_aperture_m = max_aperture_m
        self._max_force_n = max_force_n
        self._grab_delay_ms = grab_delay_ms
        self._lock = RLock()
        self._aperture_m = start_aperture
        self._applied_force_n = 0.0

    @property
    def grab_delay_ms(self) -> float:
        return self._grab_delay_ms

    @property
    def min_aperture_m(self) -> float:
        return self._min_aperture_m

    @property
    def max_aperture_m(self) -> float:
        return self._max_aperture_m

    @property
    def max_force_n(self) -> float:
        return self._max_force_n

    @property
    def aperture_m(self) -> float:
        with self._lock:
            return self._aperture_m

    @property
    def applied_force_n(self) -> float:
        with self._lock:
            return self._applied_force_n

    def set_aperture(self, aperture_m: float, *, force_n: float = 10.0) -> None:
        """Command target gripper opening in meters and grip force in Newtons."""
        if self.state is not LifecycleState.RUNNING:
            raise SimPresetError(
                f"SimGripper {self.identity!s} cannot accept commands while {self.state.value}"
            )
        if not isfinite(aperture_m) or not (
            self._min_aperture_m <= aperture_m <= self._max_aperture_m
        ):
            raise SimPresetLimitError(
                f"aperture {aperture_m} m outside [{self._min_aperture_m}, {self._max_aperture_m}]"
            )
        if not isfinite(force_n) or force_n < 0.0 or force_n > self._max_force_n:
            raise SimPresetLimitError(
                f"force {force_n} N outside [0.0, {self._max_force_n}]"
            )
        with self._lock:
            self._aperture_m = aperture_m
            self._applied_force_n = force_n

    def open(self) -> None:
        self.set_aperture(self._max_aperture_m, force_n=0.0)

    def close(self, *, force_n: float = 10.0) -> None:
        self.set_aperture(self._min_aperture_m, force_n=force_n)

    async def safe_stop(self) -> None:
        """Release active grip force while preserving current aperture."""
        with self._lock:
            self._applied_force_n = 0.0


def create_sim_servo(definition: ComponentDefinition) -> SimServo:
    """Factory creating a SimServo from a validated ComponentDefinition."""
    raw_profile = definition.settings.get("profile", "GENERIC")
    if not isinstance(raw_profile, str):
        raise SimPresetError("setting 'profile' must be a string")
    profile_key = raw_profile.strip().upper()
    if profile_key not in SERVO_PROFILES:
        raise SimPresetError(f"unknown servo profile {raw_profile!r}")
    base = SERVO_PROFILES[profile_key]
    min_deg = _as_finite_float(definition.settings, "min_angle_deg", base.min_angle_deg)
    max_deg = _as_finite_float(definition.settings, "max_angle_deg", base.max_angle_deg)
    max_speed = _as_finite_float(
        definition.settings,
        "max_speed_deg_per_s",
        base.max_speed_deg_per_s,
    )
    max_torque = _as_finite_float(definition.settings, "max_torque_nm", base.max_torque_nm)
    default_init = 90.0 if min_deg >= 0.0 and max_deg >= 90.0 else (min_deg + max_deg) / 2.0
    initial_deg = _as_finite_float(definition.settings, "initial_angle_deg", default_init)
    return SimServo(
        definition.id,
        profile=profile_key,
        min_angle_deg=min_deg,
        max_angle_deg=max_deg,
        max_speed_deg_per_s=max_speed,
        max_torque_nm=max_torque,
        initial_angle_deg=initial_deg,
    )


def create_sim_bldc(definition: ComponentDefinition) -> SimBLDC:
    """Factory creating a SimBLDC from a validated ComponentDefinition."""
    max_rpm = _as_finite_float(definition.settings, "max_rpm", 1200.0)
    max_torque = _as_finite_float(definition.settings, "max_torque_nm", 5.0)
    return SimBLDC(definition.id, max_rpm=max_rpm, max_torque_nm=max_torque)


ARM_MODELS: Final[dict[str, tuple[str, ...]]] = {
    "discobolus-a6": (
        "shoulder_pan",
        "shoulder_lift",
        "elbow_flex",
        "wrist_roll",
        "wrist_pitch",
        "wrist_yaw",
    ),
    "kouros-s5": (
        "shoulder_pan",
        "shoulder_lift",
        "elbow_flex",
        "wrist_pitch",
        "wrist_roll",
    ),
    "ur5e": (
        "shoulder_pan",
        "shoulder_lift",
        "elbow_flex",
        "wrist_roll",
        "wrist_pitch",
        "wrist_yaw",
    ),
}


class SimArm(Component):
    """Deterministic multi-DOF simulated robotic arm component (`sim.arm`)."""

    def __init__(
        self,
        identity: ResourceIdentity,
        *,
        arm_model: str = "discobolus-a6",
        simulate_time: bool = True,
        speed: float = 1.5,
        deadline_policy: OperationDeadlinePolicy = DEFAULT_OPERATION_DEADLINES,
    ) -> None:
        normalized_model = arm_model.strip().lower()
        if normalized_model not in ARM_MODELS:
            raise SimPresetError(
                f"unknown arm-model {arm_model!r}; expected one of {tuple(ARM_MODELS)}"
            )
        if not isfinite(speed) or speed <= 0.0:
            raise SimPresetError("speed must be a positive finite number")

        super().__init__(
            identity,
            category=ComponentCategory.ACTUATOR,
            capabilities=(
                ComponentCapability.CAN_SET_POSITION,
                ComponentCapability.CAN_SET_VELOCITY,
                ComponentCapability.HAS_ANGULAR_POSITION,
                ComponentCapability.HAS_ANGULAR_VELOCITY,
            ),
            deadline_policy=deadline_policy,
        )
        self._arm_model = normalized_model
        self._simulate_time = bool(simulate_time)
        self._speed = float(speed)
        self._joint_names = ARM_MODELS[normalized_model]
        self._lock = RLock()
        self._joint_positions_rad: dict[str, float] = {j: 0.0 for j in self._joint_names}
        self._safe_stopped = False

    @property
    def arm_model(self) -> str:
        return self._arm_model

    @property
    def simulate_time(self) -> bool:
        return self._simulate_time

    @property
    def speed(self) -> float:
        return self._speed

    @property
    def dof(self) -> int:
        return len(self._joint_names)

    @property
    def joint_names(self) -> tuple[str, ...]:
        return self._joint_names

    @property
    def safe_stopped(self) -> bool:
        with self._lock:
            return self._safe_stopped

    def get_joint_positions(self) -> dict[str, float]:
        with self._lock:
            return dict(self._joint_positions_rad)

    def move_to_joint_positions(self, targets: dict[str, float]) -> dict[str, float]:
        if self.state is not LifecycleState.RUNNING:
            raise SimPresetError(
                f"SimArm {self.identity!s} cannot accept commands while {self.state.value}"
            )
        for name, val in targets.items():
            if name not in self._joint_positions_rad:
                raise SimPresetError(f"unknown joint {name!r} for arm model {self._arm_model!r}")
            if not isfinite(val):
                raise SimPresetLimitError(f"joint target for {name!r} must be finite")
        with self._lock:
            self._safe_stopped = False
            for name, val in targets.items():
                self._joint_positions_rad[name] = float(val)
            return dict(self._joint_positions_rad)

    async def safe_stop(self) -> None:
        with self._lock:
            self._safe_stopped = True


def create_sim_gripper(definition: ComponentDefinition) -> SimGripper:
    """Factory creating a SimGripper from a validated ComponentDefinition."""
    min_ap = _as_finite_float(definition.settings, "min_aperture_m", 0.0)
    max_ap = _as_finite_float(definition.settings, "max_aperture_m", 0.08)
    max_force = _as_finite_float(definition.settings, "max_force_n", 40.0)
    grab_delay_ms = _as_finite_float(definition.settings, "grab_delay_ms", 250.0)
    init_ap = _as_finite_float(definition.settings, "initial_aperture_m", max_ap)
    return SimGripper(
        definition.id,
        min_aperture_m=min_ap,
        max_aperture_m=max_ap,
        max_force_n=max_force,
        grab_delay_ms=grab_delay_ms,
        initial_aperture_m=init_ap,
    )


def create_sim_arm(definition: ComponentDefinition) -> SimArm:
    """Factory creating a SimArm from a validated ComponentDefinition."""
    raw_model = definition.settings.get(
        "arm-model",
        definition.settings.get("arm_model", "discobolus-a6"),
    )
    if not isinstance(raw_model, str):
        raise SimPresetError("setting 'arm-model' must be a string")
    raw_sim_time = definition.settings.get(
        "simulate-time",
        definition.settings.get("simulate_time", True),
    )
    if not isinstance(raw_sim_time, bool):
        raise SimPresetError("setting 'simulate-time' must be a boolean")
    speed = _as_finite_float(definition.settings, "speed", 1.5)
    return SimArm(
        definition.id,
        arm_model=raw_model,
        simulate_time=raw_sim_time,
        speed=speed,
    )
