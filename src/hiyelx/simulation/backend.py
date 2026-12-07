"""Abstract SimulationBackend contract, deterministic kinematic engine, and Fault Injection."""

from __future__ import annotations

from abc import ABC, abstractmethod
from collections import deque
from collections.abc import Mapping
from dataclasses import dataclass, field
from math import isfinite, pi
from typing import TYPE_CHECKING, Literal

from hiyelx.config.v2.models import ComponentDefinition, JointCalibration, RobotConfig
from hiyelx.core.types import ComponentCategory

if TYPE_CHECKING:
    from hiyelx.design.package import LoadedRobotDesign

FaultKind = Literal[
    "latency",
    "packet_loss",
    "torque_saturation",
    "sensor_disconnect",
    "obstacle_collision",
]
SimulationScenarioName = Literal["pick_and_place", "limit_sweep", "obstacle_scan", "fault_stress"]
DynamicBodyShape = Literal["box", "cylinder", "sphere"]
ForgeControllerKind = Literal["computed_torque", "pid_ff", "impedance"]


@dataclass(frozen=True, slots=True)
class SceneConveyor:
    """Declarative industrial conveyor belt surface in a HIYELX physics scene."""

    id: str
    label: str
    position_xyz: tuple[float, float, float]
    size_xyz: tuple[float, float, float] = (0.60, 0.22, 0.06)
    yaw_rad: float = 0.0
    speed_mps: float = 0.14
    running: bool = True
    friction: float = 1.1

    def __post_init__(self) -> None:
        if not self.id.strip() or not self.label.strip():
            raise InvalidSimulationStepError("conveyor id and label must not be blank")
        if not all(isfinite(v) for v in self.position_xyz):
            raise InvalidSimulationStepError("conveyor position_xyz must be finite")
        if not all(isfinite(v) and v > 0.0 for v in self.size_xyz):
            raise InvalidSimulationStepError("conveyor size_xyz dimensions must be positive")
        if not isfinite(self.yaw_rad) or not isfinite(self.speed_mps):
            raise InvalidSimulationStepError("conveyor yaw_rad and speed_mps must be finite")
        if not isfinite(self.friction) or self.friction < 0.0:
            raise InvalidSimulationStepError("conveyor friction must be non-negative")


@dataclass(frozen=True, slots=True)
class ControllerConfig:
    """Joint-space closed-loop control law configuration for HIYELX Forge."""

    architecture: ForgeControllerKind = "computed_torque"
    kp_scale: float = 1.0
    kd_scale: float = 1.0
    ki: float = 0.0
    gravity_compensation: bool = True
    torque_bandwidth_hz: float = 0.0

    def __post_init__(self) -> None:
        if not isfinite(self.kp_scale) or self.kp_scale <= 0.0:
            raise InvalidSimulationStepError("kp_scale must be positive")
        if not isfinite(self.kd_scale) or self.kd_scale < 0.0:
            raise InvalidSimulationStepError("kd_scale must be non-negative")
        if not isfinite(self.ki) or self.ki < 0.0:
            raise InvalidSimulationStepError("ki must be non-negative")
        if not isfinite(self.torque_bandwidth_hz) or self.torque_bandwidth_hz < 0.0:
            raise InvalidSimulationStepError("torque_bandwidth_hz must be non-negative")


@dataclass(frozen=True, slots=True)
class WristForceTorque:
    """6-axis force (N) and torque (Nm) measured at the robot tool0/flange site."""

    force_xyz_n: tuple[float, float, float]
    torque_xyz_nm: tuple[float, float, float]


@dataclass(frozen=True, slots=True)
class DynamicBodySpec:
    """Declarative free-floating rigid body (workpiece/payload) in a HIYELX physics scene."""

    id: str
    label: str
    shape: DynamicBodyShape = "box"
    position_xyz: tuple[float, float, float] = (0.35, 0.0, 0.25)
    size_xyz: tuple[float, float, float] = (0.06, 0.06, 0.06)
    mass_kg: float = 0.25
    friction: float = 0.8

    def __post_init__(self) -> None:
        if not self.id.strip() or not self.label.strip():
            raise InvalidSimulationStepError("dynamic body id and label must not be blank")
        if not all(isfinite(v) for v in self.position_xyz):
            raise InvalidSimulationStepError("dynamic body position_xyz must be finite")
        if not all(isfinite(v) and v > 0.0 for v in self.size_xyz):
            raise InvalidSimulationStepError("dynamic body size_xyz dimensions must be positive")
        if not isfinite(self.mass_kg) or self.mass_kg <= 0.0:
            raise InvalidSimulationStepError("dynamic body mass_kg must be positive")
        if not isfinite(self.friction) or self.friction < 0.0:
            raise InvalidSimulationStepError("dynamic body friction must be non-negative")


@dataclass(frozen=True, slots=True)
class SimulationBodyPose:
    """Immutable 6-DOF pose and spatial velocity of a dynamic rigid body."""

    id: str
    position_xyz: tuple[float, float, float]
    quaternion_wxyz: tuple[float, float, float, float] = (1.0, 0.0, 0.0, 0.0)
    linear_vel_xyz: tuple[float, float, float] = (0.0, 0.0, 0.0)
    angular_vel_xyz: tuple[float, float, float] = (0.0, 0.0, 0.0)


@dataclass(frozen=True, slots=True)
class SimulationContact:
    """Immutable contact point and contact force vector reported by rigid-body physics."""

    body_a: str
    body_b: str
    position_xyz: tuple[float, float, float]
    normal_xyz: tuple[float, float, float]
    normal_force_n: float
    tangential_force_n: float = 0.0


@dataclass(frozen=True, slots=True)
class SceneObstacle:
    """Axis-aligned 3D obstacle box inside a HIYELX simulation scene."""

    id: str
    label: str
    position_xyz: tuple[float, float, float]
    size_xyz: tuple[float, float, float]

    def __post_init__(self) -> None:
        if not self.id.strip() or not self.label.strip():
            raise InvalidSimulationStepError("obstacle id and label must not be blank")
        if not all(isfinite(v) for v in self.position_xyz):
            raise InvalidSimulationStepError("obstacle position_xyz must be finite")
        if not all(isfinite(v) and v > 0.0 for v in self.size_xyz):
            raise InvalidSimulationStepError("obstacle size_xyz dimensions must be positive")

    def distance_to_point(self, point_xyz: tuple[float, float, float]) -> float:
        """Return signed-clamped Euclidean distance (>= 0) from ``point_xyz`` to box surface."""
        dx = max(0.0, abs(point_xyz[0] - self.position_xyz[0]) - 0.5 * self.size_xyz[0])
        dy = max(0.0, abs(point_xyz[1] - self.position_xyz[1]) - 0.5 * self.size_xyz[1])
        dz = max(0.0, abs(point_xyz[2] - self.position_xyz[2]) - 0.5 * self.size_xyz[2])
        return (dx * dx + dy * dy + dz * dz) ** 0.5


class SimulationBackendError(Exception):
    """Base error for HIYELX simulation backends."""


class InvalidSimulationStepError(SimulationBackendError, ValueError):
    """Raised when a simulation step size or command is invalid."""


class SimulationFaultTriggeredError(SimulationBackendError):
    """Raised when an injected fault forces a deterministic best-effort safe_stop()."""

    def __init__(self, fault_kind: FaultKind, reason: str) -> None:
        self.fault_kind = fault_kind
        self.reason = reason
        super().__init__(reason)


@dataclass(frozen=True, slots=True)
class FaultInjectionSpec:
    """Declarative fault injection scenario for validating rollback and safe_stop()."""

    kind: FaultKind
    target_id: str | None = None
    latency_ms: float = 120.0
    max_latency_ms: float = 100.0
    drop_every_n: int = 1
    max_consecutive_drops: int = 3
    torque_multiplier: float = 1.6
    reason: str | None = None

    def __post_init__(self) -> None:
        if not isfinite(self.latency_ms) or self.latency_ms < 0.0:
            raise InvalidSimulationStepError("latency_ms must be non-negative")
        if not isfinite(self.max_latency_ms) or self.max_latency_ms <= 0.0:
            raise InvalidSimulationStepError("max_latency_ms must be positive")
        if self.drop_every_n <= 0:
            raise InvalidSimulationStepError("drop_every_n must be positive")
        if self.max_consecutive_drops <= 0:
            raise InvalidSimulationStepError("max_consecutive_drops must be positive")
        if not isfinite(self.torque_multiplier) or self.torque_multiplier <= 0.0:
            raise InvalidSimulationStepError("torque_multiplier must be positive")


@dataclass(frozen=True, slots=True)
class SimulationJointState:
    """Deterministic state snapshot of one simulated joint/actuator."""

    name: str
    position_rad: float
    velocity_rad_s: float
    torque_nm: float
    max_torque_nm: float
    saturated: bool = False
    bound_joint: str | None = None
    hardware_position_rad: float | None = None
    hardware_velocity_rad_s: float | None = None


@dataclass(frozen=True, slots=True)
class SimulationSensorState:
    """Deterministic state snapshot of one simulated sensor."""

    name: str
    model: str
    connected: bool
    reading: tuple[float, ...]


@dataclass(frozen=True, slots=True)
class SimulationCommand:
    """Joint command packet applied to a ``SimulationBackend``."""

    joint_targets_rad: Mapping[str, float] | None = None
    joint_velocities_rad_s: Mapping[str, float] | None = None
    joint_torques_nm: Mapping[str, float] | None = None


@dataclass(frozen=True, slots=True)
class SimulationState:
    """Immutable full-robot simulation state snapshot returned by ``SimulationBackend``."""

    sim_time_s: float
    step_count: int
    engine_name: str
    safe_stopped: bool
    joints: tuple[SimulationJointState, ...]
    sensors: tuple[SimulationSensorState, ...]
    active_faults: tuple[FaultKind, ...]
    last_fault_reason: str | None = None
    obstacles: tuple[SceneObstacle, ...] = ()
    min_obstacle_clearance_m: float | None = None
    body_poses: tuple[SimulationBodyPose, ...] = ()
    contacts: tuple[SimulationContact, ...] = ()
    wrist_ft: WristForceTorque | None = None
    tracking_rms_error_rad: float | None = None
    stopping_time_ms: float | None = None
    braking_overshoot_rad: float | None = None
    real_time_factor: float | None = None

    def joint_by_name(self, name: str) -> SimulationJointState:
        for joint in self.joints:
            if joint.name == name:
                return joint
        for joint in self.joints:
            if joint.bound_joint == name:
                return joint
        raise KeyError(f"unknown simulated joint {name!r}")

    def sensor_by_name(self, name: str) -> SimulationSensorState:
        for sensor in self.sensors:
            if sensor.name == name:
                return sensor
        raise KeyError(f"unknown simulated sensor {name!r}")

    def body_pose_by_id(self, body_id: str) -> SimulationBodyPose:
        for pose in self.body_poses:
            if pose.id == body_id:
                return pose
        raise KeyError(f"unknown simulated body {body_id!r}")


class SimulationBackend(ABC):
    """Unified simulation backend contract hiding MuJoCo, PyBullet, and Kinematic internals."""

    @property
    @abstractmethod
    def engine_name(self) -> str:
        """Return the branded backend identifier."""

    @abstractmethod
    def step(self, dt: float) -> SimulationState:
        """Advance simulation deterministically by ``dt`` seconds."""

    @abstractmethod
    def read_state(self) -> SimulationState:
        """Read the latest immutable ``SimulationState`` without advancing time."""

    @abstractmethod
    def write_command(self, command: SimulationCommand) -> None:
        """Apply a joint command packet to the simulation backend."""

    @abstractmethod
    def reset(self) -> SimulationState:
        """Reset simulation time, joints, sensors, and active faults to initial state."""

    @abstractmethod
    def safe_stop(self, reason: str = "operator safe_stop requested") -> SimulationState:
        """Perform immediate best-effort zero-velocity/zero-torque safe stop."""

    @abstractmethod
    def inject_fault(self, fault: FaultInjectionSpec) -> None:
        """Inject a deterministic fault scenario to test resilience and safe_stop()."""

    @abstractmethod
    def clear_faults(self) -> None:
        """Clear active injected faults (does not auto-resume from safe_stop)."""


@dataclass
class _JointRuntime:
    name: str
    min_rad: float
    max_rad: float
    max_vel_rad_s: float
    max_torque_nm: float
    initial_rad: float
    position_rad: float
    velocity_rad_s: float = 0.0
    target_rad: float = 0.0
    torque_nm: float = 0.0
    saturated: bool = False
    bound_joint: str | None = None
    calibration: JointCalibration = field(default_factory=JointCalibration)


@dataclass
class _SensorRuntime:
    name: str
    model: str
    connected: bool = True
    reading: tuple[float, ...] = (0.0,)


def _extract_float(comp: ComponentDefinition, key: str, default: float) -> float:
    raw = comp.settings.get(key, default)
    if isinstance(raw, (int, float)) and not isinstance(raw, bool) and isfinite(float(raw)):
        return float(raw)
    return default


class KinematicSimulationBackend(SimulationBackend):
    """Zero-dependency 50 Hz deterministic simulation engine with built-in Fault Injection."""

    def __init__(
        self,
        config: RobotConfig,
        *,
        design: LoadedRobotDesign | None = None,
        engine_label: str = "hiyelx-kinematic",
    ) -> None:
        self._config = config
        self._design = design
        self._engine_label = engine_label
        self._joints: dict[str, _JointRuntime] = {}
        self._joint_alias_to_id: dict[str, str] = {}
        self._sensors: dict[str, _SensorRuntime] = {}
        self._sim_time_s = 0.0
        self._step_count = 0
        self._safe_stopped = False
        self._last_fault_reason: str | None = None
        self._active_faults: dict[FaultKind, FaultInjectionSpec] = {}
        self._delayed_commands: deque[tuple[float, SimulationCommand]] = deque()
        self._command_counter = 0
        self._consecutive_drops = 0
        self._obstacles: dict[str, SceneObstacle] = {}
        self._min_obstacle_clearance_m: float | None = None
        self._build_from_config(config, design=design)

    def add_obstacle(self, obstacle: SceneObstacle) -> None:
        """Add or update a 3D scene obstacle for clearance & range-sensor evaluation."""
        self._obstacles[obstacle.id] = obstacle
        self._refresh_obstacle_clearance()

    def remove_obstacle(self, obstacle_id: str) -> None:
        """Remove a 3D scene obstacle by ID."""
        self._obstacles.pop(obstacle_id, None)
        self._refresh_obstacle_clearance()

    def _refresh_obstacle_clearance(self) -> None:
        if not self._obstacles:
            self._min_obstacle_clearance_m = None
            return
        # Approximate active end-effector point deterministically from first two joint angles.
        joint_list = list(self._joints.values())
        q0 = joint_list[0].position_rad if len(joint_list) > 0 else 0.0
        q1 = joint_list[1].position_rad if len(joint_list) > 1 else 0.0
        from math import cos, sin

        ee_xyz = (0.28 * cos(q0) * cos(q1), 0.28 * sin(q0) * cos(q1), 0.16 + 0.22 * sin(q1))
        best = min(obs.distance_to_point(ee_xyz) for obs in self._obstacles.values())
        self._min_obstacle_clearance_m = best
        for sensor in self._sensors.values():
            if "range" in sensor.model and sensor.connected:
                sensor.reading = (max(0.02, min(4.0, best)),)

    @classmethod
    def from_config(
        cls,
        config: RobotConfig,
        *,
        design: LoadedRobotDesign | None = None,
    ) -> KinematicSimulationBackend:
        """Construct a deterministic kinematic simulation backend from ``RobotConfig`` v2."""
        return cls(config, design=design)

    @property
    def engine_name(self) -> str:
        return self._engine_label

    def _resolve_joint(self, name: str) -> _JointRuntime | None:
        direct = self._joints.get(name)
        if direct is not None:
            return direct
        aliased = self._joint_alias_to_id.get(name)
        return self._joints.get(aliased) if aliased is not None else None

    def set_joint_positions_direct(self, positions: Mapping[str, float]) -> None:
        """Teleport logical joint positions directly (for parity & benchmark setup)."""
        for name, angle in positions.items():
            if not isfinite(angle):
                raise InvalidSimulationStepError(f"position for {name!r} must be finite")
            joint = self._resolve_joint(name)
            if joint is None:
                continue
            clamped = max(joint.min_rad, min(joint.max_rad, angle))
            joint.position_rad = clamped
            joint.target_rad = clamped
            joint.velocity_rad_s = 0.0
            joint.torque_nm = 0.0
        self._refresh_obstacle_clearance()

    def _build_from_config(
        self,
        config: RobotConfig,
        *,
        design: LoadedRobotDesign | None = None,
    ) -> None:
        self._joints.clear()
        self._joint_alias_to_id.clear()
        self._sensors.clear()

        urdf_joints: dict[str, tuple[float, float, float, float, bool]] = {}
        if design is not None:
            from hiyelx.design.package import validate_bindings_against_design

            bind_errors = list(validate_bindings_against_design(config, design))
            actuated_set = {j.name for j in design.tree.actuated_joints}
            all_set = {j.name for j in design.tree.joints}
            for comp in config.components:
                if (
                    comp.bind_to is not None
                    and comp.bind_to.joint is not None
                    and comp.bind_to.joint in all_set
                    and comp.category is ComponentCategory.ACTUATOR
                    and comp.bind_to.joint not in actuated_set
                ):
                    bind_errors.append(
                        f"actuator component {comp.id.value!r} cannot bind to non-actuated "
                        f"URDF joint {comp.bind_to.joint!r}"
                    )
            if bind_errors:
                raise SimulationBackendError("; ".join(bind_errors))
            for uj in design.tree.actuated_joints:
                is_cont = uj.joint_type == "continuous"
                lo = -1e6 if is_cont else uj.lower
                hi = 1e6 if is_cont else uj.upper
                urdf_joints[uj.name] = (lo, hi, uj.max_velocity, uj.max_effort, is_cont)

        deg2rad = pi / 180.0
        for comp in config.components:
            is_actuator = (
                comp.model in {"sim.servo", "sim.bldc", "sim.gripper", "mock.motor"}
                or comp.category is ComponentCategory.ACTUATOR
            )
            if is_actuator:
                cal = comp.calibration if comp.calibration is not None else JointCalibration()
                bound_joint = (
                    comp.bind_to.joint
                    if comp.bind_to is not None and comp.bind_to.joint is not None
                    else None
                )
                urdf_key = bound_joint if bound_joint is not None else comp.id.value
                urdf_info = urdf_joints.get(urdf_key)

                if comp.model == "sim.gripper" and urdf_info is None:
                    min_rad = _extract_float(comp, "min_aperture_m", 0.0)
                    max_rad = _extract_float(comp, "max_aperture_m", 0.08)
                    max_vel = 0.2
                    max_trq = _extract_float(comp, "max_force_n", 40.0)
                    init_rad = max_rad
                elif urdf_info is not None:
                    min_rad, max_rad, urdf_vel, urdf_eff, is_cont = urdf_info
                    if "max_velocity_rad_s" in comp.settings:
                        max_vel = _extract_float(comp, "max_velocity_rad_s", urdf_vel)
                    elif "max_speed_deg_per_s" in comp.settings:
                        max_vel = _extract_float(comp, "max_speed_deg_per_s", 180.0) * deg2rad
                    else:
                        max_vel = urdf_vel
                    max_trq = (
                        _extract_float(comp, "max_torque_nm", urdf_eff)
                        if "max_torque_nm" in comp.settings
                        else urdf_eff
                    )
                    init_rad = 0.0 if is_cont else 0.5 * (min_rad + max_rad)
                elif comp.model in {"sim.bldc", "mock.motor"}:
                    max_rpm = _extract_float(comp, "max_rpm", 300.0)
                    min_rad = -1e6
                    max_rad = 1e6
                    max_vel = (max_rpm * 2.0 * pi) / 60.0
                    max_trq = _extract_float(comp, "max_torque_nm", 4.0)
                    init_rad = 0.0
                else:
                    raw_min = _extract_float(comp, "min_angle_deg", -180.0) * deg2rad
                    raw_max = _extract_float(comp, "max_angle_deg", 180.0) * deg2rad
                    if not cal.is_identity:
                        min_rad, max_rad = cal.hardware_limits_to_logical_rad(raw_min, raw_max)
                    else:
                        min_rad, max_rad = raw_min, raw_max
                    max_vel = _extract_float(comp, "max_speed_deg_per_s", 180.0) * deg2rad
                    max_trq = _extract_float(comp, "max_torque_nm", 1.2)
                    init_rad = 0.5 * (min_rad + max_rad)

                self._joints[comp.id.value] = _JointRuntime(
                    name=comp.id.value,
                    min_rad=min_rad,
                    max_rad=max_rad,
                    max_vel_rad_s=max(1e-3, max_vel),
                    max_torque_nm=max(1e-3, max_trq),
                    initial_rad=init_rad,
                    position_rad=init_rad,
                    target_rad=init_rad,
                    bound_joint=bound_joint,
                    calibration=cal,
                )
                if bound_joint is not None:
                    self._joint_alias_to_id[bound_joint] = comp.id.value
            else:
                initial_reading = (
                    (0.0, 0.0, 0.0, 1.0)
                    if "imu" in comp.model
                    else (_extract_float(comp, "max_range_m", 4.0),)
                    if "range" in comp.model
                    else (0.0,)
                )
                self._sensors[comp.id.value] = _SensorRuntime(
                    name=comp.id.value,
                    model=comp.model,
                    connected=True,
                    reading=initial_reading,
                )

    def inject_fault(self, fault: FaultInjectionSpec) -> None:
        self._active_faults[fault.kind] = fault
        if fault.kind == "sensor_disconnect":
            target = fault.target_id
            if target is not None and target in self._sensors:
                self._sensors[target].connected = False
            elif self._sensors:
                first_key = next(iter(self._sensors))
                self._sensors[first_key].connected = False

    def clear_faults(self) -> None:
        self._active_faults.clear()
        self._delayed_commands.clear()
        self._consecutive_drops = 0
        for sensor in self._sensors.values():
            sensor.connected = True

    def safe_stop(self, reason: str = "operator safe_stop requested") -> SimulationState:
        self._safe_stopped = True
        self._last_fault_reason = reason
        self._delayed_commands.clear()
        for joint in self._joints.values():
            joint.target_rad = joint.position_rad
            joint.velocity_rad_s = 0.0
            joint.torque_nm = 0.0
        return self.read_state()

    def reset(self) -> SimulationState:
        self._sim_time_s = 0.0
        self._step_count = 0
        self._safe_stopped = False
        self._last_fault_reason = None
        self._active_faults.clear()
        self._delayed_commands.clear()
        self._command_counter = 0
        self._consecutive_drops = 0
        for joint in self._joints.values():
            joint.position_rad = joint.initial_rad
            joint.target_rad = joint.initial_rad
            joint.velocity_rad_s = 0.0
            joint.torque_nm = 0.0
            joint.saturated = False
        for sensor in self._sensors.values():
            sensor.connected = True
        return self.read_state()

    def write_command(self, command: SimulationCommand) -> None:
        if self._safe_stopped:
            return
        self._command_counter += 1

        # Packet loss fault handling (deterministic).
        loss_fault = self._active_faults.get("packet_loss")
        if loss_fault is not None and (self._command_counter % loss_fault.drop_every_n == 0):
            self._consecutive_drops += 1
            if self._consecutive_drops >= loss_fault.max_consecutive_drops:
                reason = loss_fault.reason or (
                    f"packet_loss exceeded {loss_fault.max_consecutive_drops} consecutive drops"
                )
                self.safe_stop(reason)
                raise SimulationFaultTriggeredError("packet_loss", reason)
            return
        self._consecutive_drops = 0

        # Artificial latency fault handling.
        latency_fault = self._active_faults.get("latency")
        if latency_fault is not None:
            if latency_fault.latency_ms > latency_fault.max_latency_ms:
                reason = latency_fault.reason or (
                    f"latency {latency_fault.latency_ms:.1f} ms exceeded deadline "
                    f"{latency_fault.max_latency_ms:.1f} ms"
                )
                self.safe_stop(reason)
                raise SimulationFaultTriggeredError("latency", reason)
            deliver_at = self._sim_time_s + (latency_fault.latency_ms / 1000.0)
            self._delayed_commands.append((deliver_at, command))
            return

        self._apply_command_now(command)

    def _apply_command_now(self, command: SimulationCommand) -> None:
        if command.joint_targets_rad is not None:
            for name, target in command.joint_targets_rad.items():
                if not isfinite(target):
                    raise InvalidSimulationStepError(f"target for {name!r} must be finite")
                joint = self._resolve_joint(name)
                if joint is not None:
                    joint.target_rad = max(joint.min_rad, min(joint.max_rad, target))
        if command.joint_velocities_rad_s is not None:
            for name, vel in command.joint_velocities_rad_s.items():
                if not isfinite(vel):
                    raise InvalidSimulationStepError(f"velocity for {name!r} must be finite")
                joint = self._resolve_joint(name)
                if joint is not None:
                    joint.velocity_rad_s = max(
                        -joint.max_vel_rad_s, min(joint.max_vel_rad_s, vel)
                    )
        if command.joint_torques_nm is not None:
            for name, trq in command.joint_torques_nm.items():
                if not isfinite(trq):
                    raise InvalidSimulationStepError(f"torque for {name!r} must be finite")
                joint = self._resolve_joint(name)
                if joint is not None:
                    joint.torque_nm = trq

    def step(self, dt: float) -> SimulationState:
        if not isfinite(dt) or dt <= 0.0:
            raise InvalidSimulationStepError("dt must be a finite positive number")

        self._sim_time_s = round(self._sim_time_s + dt, 9)
        self._step_count += 1

        if self._safe_stopped:
            return self.read_state()

        # Sensor disconnect fault triggers deterministic safe_stop().
        sensor_fault = self._active_faults.get("sensor_disconnect")
        if sensor_fault is not None:
            disconnected = [s.name for s in self._sensors.values() if not s.connected]
            target_label = disconnected[0] if disconnected else (sensor_fault.target_id or "sensor")
            reason = sensor_fault.reason or f"sensor_disconnect detected on {target_label}"
            self.safe_stop(reason)
            raise SimulationFaultTriggeredError("sensor_disconnect", reason)

        # Deliver any delayed commands whose delivery timestamp has arrived.
        while self._delayed_commands and self._delayed_commands[0][0] <= self._sim_time_s:
            _, cmd = self._delayed_commands.popleft()
            self._apply_command_now(cmd)

        torque_fault = self._active_faults.get("torque_saturation")
        for joint in self._joints.values():
            delta = joint.target_rad - joint.position_rad
            if abs(delta) > 1e-9:
                desired_vel = max(
                    -joint.max_vel_rad_s,
                    min(joint.max_vel_rad_s, delta / dt),
                )
                accel = (desired_vel - joint.velocity_rad_s) / dt
                joint.velocity_rad_s = desired_vel
                joint.position_rad = max(
                    joint.min_rad,
                    min(joint.max_rad, joint.position_rad + desired_vel * dt),
                )
                joint.torque_nm = 0.08 * accel
            else:
                joint.position_rad = max(
                    joint.min_rad,
                    min(joint.max_rad, joint.position_rad + joint.velocity_rad_s * dt),
                )
                joint.torque_nm = 0.0

            if torque_fault is not None and (
                torque_fault.target_id is None
                or torque_fault.target_id == joint.name
                or (joint.bound_joint is not None and torque_fault.target_id == joint.bound_joint)
            ):
                injected_torque = joint.max_torque_nm * torque_fault.torque_multiplier
                joint.torque_nm = injected_torque
                if abs(injected_torque) > joint.max_torque_nm:
                    joint.saturated = True
                    reason = torque_fault.reason or (
                        f"torque_saturation on {joint.name}: "
                        f"{abs(injected_torque):.2f} Nm > {joint.max_torque_nm:.2f} Nm"
                    )
                    self.safe_stop(reason)
                    raise SimulationFaultTriggeredError("torque_saturation", reason)

        self._refresh_obstacle_clearance()
        if (
            self._min_obstacle_clearance_m is not None
            and self._min_obstacle_clearance_m < 0.015
        ):
            reason = (
                f"obstacle_collision detected: clearance "
                f"{self._min_obstacle_clearance_m * 1000.0:.1f} mm < 15.0 mm"
            )
            self.safe_stop(reason)
            raise SimulationFaultTriggeredError("obstacle_collision", reason)

        return self.read_state()

    def read_state(self) -> SimulationState:
        return SimulationState(
            sim_time_s=self._sim_time_s,
            step_count=self._step_count,
            engine_name=self._engine_label,
            safe_stopped=self._safe_stopped,
            joints=tuple(
                SimulationJointState(
                    name=j.name,
                    position_rad=j.position_rad,
                    velocity_rad_s=j.velocity_rad_s,
                    torque_nm=j.torque_nm,
                    max_torque_nm=j.max_torque_nm,
                    saturated=j.saturated,
                    bound_joint=j.bound_joint,
                    hardware_position_rad=j.calibration.logical_to_hardware_rad(j.position_rad),
                    hardware_velocity_rad_s=j.calibration.logical_to_hardware_velocity_rad_s(
                        j.velocity_rad_s
                    ),
                )
                for j in self._joints.values()
            ),
            sensors=tuple(
                SimulationSensorState(
                    name=s.name,
                    model=s.model,
                    connected=s.connected,
                    reading=s.reading,
                )
                for s in self._sensors.values()
            ),
            active_faults=tuple(self._active_faults.keys()),
            last_fault_reason=self._last_fault_reason,
            obstacles=tuple(self._obstacles.values()),
            min_obstacle_clearance_m=self._min_obstacle_clearance_m,
        )
