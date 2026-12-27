"""Optional MuJoCo and PyBullet SimulationBackend adapters behind Brand Abstraction Layer."""

from __future__ import annotations

import importlib.util
from pathlib import Path
from typing import TYPE_CHECKING

from hiyelx.components import CameraFrame
from hiyelx.config.v2.models import PhysicsEngine, RobotConfig
from hiyelx.design.physics_profile import PhysicsProfile
from hiyelx.kinematics.urdf import KinematicChain
from hiyelx.resources import ResourceIdentity

if TYPE_CHECKING:
    from hiyelx.design.package import LoadedRobotDesign
from hiyelx.simulation.backend import (
    ControllerConfig,
    DynamicBodySpec,
    FaultInjectionSpec,
    KinematicSimulationBackend,
    SceneConveyor,
    SceneObstacle,
    SimulationBackend,
    SimulationBackendError,
    SimulationCommand,
    SimulationState,
)
from hiyelx.simulation.forge.backend import HIYELXForgeBackend, get_forge_kernel_info
from hiyelx.simulation.forge.camera import (
    ForgeCamera,
    ForgeCameraConfig,
    ForgeCameraRenderBackend,
    ForgeCameraRenderError,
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
    """HIYELX Forge SimulationBackend adapter wrapping optional ``hiyelx[mujoco]``."""

    def __init__(
        self,
        config: RobotConfig,
        *,
        urdf_path: str | Path | None = None,
        kinematic_chain: KinematicChain | None = None,
        design: LoadedRobotDesign | None = None,
        physics_profile: PhysicsProfile | None = None,
        allow_kinematic_fallback: bool = False,
        obstacles: tuple[SceneObstacle, ...] = (),
        conveyors: tuple[SceneConveyor, ...] = (),
        dynamic_bodies: tuple[DynamicBodySpec, ...] = (),
        controller: ControllerConfig | None = None,
        substep_dt: float = 0.002,
    ) -> None:
        self._native_available, self._kernel_version = get_forge_kernel_info()
        if not self._native_available and not allow_kinematic_fallback:
            raise OptionalPhysicsAdapterUnavailableError("mujoco", "mujoco")
        self._urdf_path = Path(urdf_path) if urdf_path is not None else None
        resolved_chain = kinematic_chain
        if resolved_chain is None and self._urdf_path is not None and self._urdf_path.is_file():
            try:
                resolved_chain = KinematicChain.from_urdf_file(self._urdf_path)
            except Exception:
                resolved_chain = None
        self._forge: HIYELXForgeBackend | None = None
        self._fallback: KinematicSimulationBackend | None = None
        if self._native_available:
            self._forge = HIYELXForgeBackend(
                config,
                kinematic_chain=resolved_chain,
                design=design,
                physics_profile=physics_profile,
                obstacles=obstacles,
                conveyors=conveyors,
                dynamic_bodies=dynamic_bodies,
                controller=controller,
                substep_dt=substep_dt,
                engine_label="hiyelx-forge",
            )
            self._delegate: SimulationBackend = self._forge
        else:
            self._fallback = KinematicSimulationBackend(
                config,
                design=design,
                engine_label="hiyelx-forge-fallback",
            )
            for obs in obstacles:
                self._fallback.add_obstacle(obs)
            self._delegate = self._fallback

    @property
    def urdf_parity_active(self) -> bool:
        return self._forge.urdf_parity_active if self._forge is not None else False

    def set_controller(self, controller: ControllerConfig) -> None:
        if self._forge is not None:
            self._forge.set_controller(controller)

    def add_conveyor(self, conveyor: SceneConveyor) -> None:
        if self._forge is not None:
            self._forge.add_conveyor(conveyor)

    def remove_conveyor(self, conveyor_id: str) -> None:
        if self._forge is not None:
            self._forge.remove_conveyor(conveyor_id)

    @property
    def engine_name(self) -> str:
        return self._delegate.engine_name

    @property
    def native_physics_active(self) -> bool:
        return self._native_available

    @property
    def kernel_version(self) -> str | None:
        return self._kernel_version

    @property
    def urdf_path(self) -> Path | None:
        return self._urdf_path

    @property
    def compiled_mjcf_xml(self) -> str | None:
        return self._forge.compiled_mjcf_xml if self._forge is not None else None

    @property
    def camera_names(self) -> tuple[str, ...]:
        """Return compiled Forge camera names when native MuJoCo physics is active."""
        return self._forge.camera_names if self._forge is not None else ()

    def create_camera(
        self,
        identity: str | ResourceIdentity = "world_overview",
        *,
        config: ForgeCameraConfig | None = None,
        render_backend: ForgeCameraRenderBackend | None = None,
    ) -> ForgeCamera:
        """Create a HAL v2 ``ForgeCamera`` backed by native Forge GPU offscreen rendering."""
        if self._forge is None:
            raise ForgeCameraRenderError(
                "Forge offscreen RGB-D camera requires native MuJoCo ('hiyelx[mujoco]')"
            )
        return self._forge.create_camera(identity, config=config, render_backend=render_backend)

    def render_camera_frame(
        self,
        config: ForgeCameraConfig | None = None,
        *,
        camera_name: str | None = None,
    ) -> CameraFrame:
        """Synchronously render one validated HAL v2 ``CameraFrame`` from the native Forge scene."""
        if self._forge is None:
            raise ForgeCameraRenderError(
                "Forge offscreen RGB-D camera requires native MuJoCo ('hiyelx[mujoco]')"
            )
        return self._forge.render_camera_frame(config, camera_name=camera_name)

    def close_renderers(self) -> None:
        """Release cached offscreen GPU/EGL/Metal renderers if native Forge is active."""
        if self._forge is not None:
            self._forge.close_renderers()

    def add_obstacle(self, obstacle: SceneObstacle) -> None:
        if self._forge is not None:
            self._forge.add_obstacle(obstacle)
        elif self._fallback is not None:
            self._fallback.add_obstacle(obstacle)

    def remove_obstacle(self, obstacle_id: str) -> None:
        if self._forge is not None:
            self._forge.remove_obstacle(obstacle_id)
        elif self._fallback is not None:
            self._fallback.remove_obstacle(obstacle_id)

    def add_dynamic_body(self, body: DynamicBodySpec) -> None:
        if self._forge is not None:
            self._forge.add_dynamic_body(body)

    def remove_dynamic_body(self, body_id: str) -> None:
        if self._forge is not None:
            self._forge.remove_dynamic_body(body_id)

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
    design: LoadedRobotDesign | None = None,
    physics_profile: PhysicsProfile | None = None,
    allow_kinematic_fallback: bool = False,
) -> SimulationBackend:
    """Create the configured HIYELX SimulationBackend from one ``hiyelx.yaml`` config.

    Allows running the exact same ``hiyelx.yaml`` in Fast Kinematic, MuJoCo, or
    PyBullet mode without changing user application code.
    """
    selected: PhysicsEngine = config.physics_engine if engine_override is None else engine_override
    if selected == "kinematic":
        return KinematicSimulationBackend.from_config(config, design=design)
    if selected == "mujoco":
        return MuJoCoSimulationBackend(
            config,
            urdf_path=urdf_path,
            design=design,
            physics_profile=physics_profile,
            allow_kinematic_fallback=allow_kinematic_fallback,
        )
    return PyBulletSimulationBackend(
        config,
        urdf_path=urdf_path,
        allow_kinematic_fallback=allow_kinematic_fallback,
    )
