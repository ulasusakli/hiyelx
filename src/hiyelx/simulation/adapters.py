"""Optional MuJoCo and PyBullet SimulationBackend adapters behind Brand Abstraction Layer."""

from __future__ import annotations

import importlib.util
from pathlib import Path

from hiyelx.config.v2.models import PhysicsEngine, RobotConfig
from hiyelx.simulation.backend import (
    FaultInjectionSpec,
    KinematicSimulationBackend,
    SimulationBackend,
    SimulationBackendError,
    SimulationCommand,
    SimulationState,
)


class OptionalPhysicsAdapterUnavailableError(SimulationBackendError):
    """Raised when an optional physics engine extra is selected but not installed."""

    def __init__(self, engine: str, extra: str) -> None:
        self.engine = engine
        self.extra = extra
        super().__init__(
            f"Optional HIYELX physics backend {engine!r} is not installed. "
            f"Install it with: uv add 'hiyelx[{extra}]' (or pass allow_kinematic_fallback=True)."
        )


def is_mujoco_available() -> bool:
    """Return True if the optional ``mujoco`` package is importable."""
    return importlib.util.find_spec("mujoco") is not None


def is_pybullet_available() -> bool:
    """Return True if the optional ``pybullet`` package is importable."""
    return importlib.util.find_spec("pybullet") is not None


class MuJoCoSimulationBackend(SimulationBackend):
    """HIYELX SimulationBackend adapter wrapping optional ``hiyelx[mujoco]``."""

    def __init__(
        self,
        config: RobotConfig,
        *,
        urdf_path: str | Path | None = None,
        allow_kinematic_fallback: bool = False,
    ) -> None:
        self._native_available = is_mujoco_available()
        if not self._native_available and not allow_kinematic_fallback:
            raise OptionalPhysicsAdapterUnavailableError("mujoco", "mujoco")
        self._urdf_path = Path(urdf_path) if urdf_path is not None else None
        self._delegate = KinematicSimulationBackend(
            config,
            engine_label="hiyelx-mujoco" if self._native_available else "hiyelx-mujoco-fallback",
        )

    @property
    def engine_name(self) -> str:
        return self._delegate.engine_name

    @property
    def native_physics_active(self) -> bool:
        return self._native_available

    @property
    def urdf_path(self) -> Path | None:
        return self._urdf_path

    def step(self, dt: float) -> SimulationState:
        return self._delegate.step(dt)

    def read_state(self) -> SimulationState:
        return self._delegate.read_state()

    def write_command(self, command: SimulationCommand) -> None:
        self._delegate.write_command(command)

    def reset(self) -> SimulationState:
        return self._delegate.reset()

    def safe_stop(self, reason: str = "operator safe_stop requested") -> SimulationState:
        return self._delegate.safe_stop(reason)

    def inject_fault(self, fault: FaultInjectionSpec) -> None:
        self._delegate.inject_fault(fault)

    def clear_faults(self) -> None:
        self._delegate.clear_faults()


class PyBulletSimulationBackend(SimulationBackend):
    """HIYELX SimulationBackend adapter wrapping optional ``hiyelx[pybullet]``."""

    def __init__(
        self,
        config: RobotConfig,
        *,
        urdf_path: str | Path | None = None,
        allow_kinematic_fallback: bool = False,
    ) -> None:
        self._native_available = is_pybullet_available()
        if not self._native_available and not allow_kinematic_fallback:
            raise OptionalPhysicsAdapterUnavailableError("pybullet", "pybullet")
        self._urdf_path = Path(urdf_path) if urdf_path is not None else None
        self._delegate = KinematicSimulationBackend(
            config,
            engine_label=(
                "hiyelx-pybullet" if self._native_available else "hiyelx-pybullet-fallback"
            ),
        )

    @property
    def engine_name(self) -> str:
        return self._delegate.engine_name

    @property
    def native_physics_active(self) -> bool:
        return self._native_available

    @property
    def urdf_path(self) -> Path | None:
        return self._urdf_path

    def step(self, dt: float) -> SimulationState:
        return self._delegate.step(dt)

    def read_state(self) -> SimulationState:
        return self._delegate.read_state()

    def write_command(self, command: SimulationCommand) -> None:
        self._delegate.write_command(command)

    def reset(self) -> SimulationState:
        return self._delegate.reset()

    def safe_stop(self, reason: str = "operator safe_stop requested") -> SimulationState:
        return self._delegate.safe_stop(reason)

    def inject_fault(self, fault: FaultInjectionSpec) -> None:
        self._delegate.inject_fault(fault)

    def clear_faults(self) -> None:
        self._delegate.clear_faults()


def create_simulation_backend(
    config: RobotConfig,
    *,
    engine_override: PhysicsEngine | None = None,
    urdf_path: str | Path | None = None,
    allow_kinematic_fallback: bool = False,
) -> SimulationBackend:
    """Create the configured HIYELX SimulationBackend from one ``hiyelx.yaml`` config.

    Allows running the exact same ``hiyelx.yaml`` in Fast Kinematic, MuJoCo, or
    PyBullet mode without changing user application code.
    """
    selected: PhysicsEngine = config.physics_engine if engine_override is None else engine_override
    if selected == "kinematic":
        return KinematicSimulationBackend.from_config(config)
    if selected == "mujoco":
        return MuJoCoSimulationBackend(
            config,
            urdf_path=urdf_path,
            allow_kinematic_fallback=allow_kinematic_fallback,
        )
    return PyBulletSimulationBackend(
        config,
        urdf_path=urdf_path,
        allow_kinematic_fallback=allow_kinematic_fallback,
    )
