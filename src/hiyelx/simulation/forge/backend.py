"""Native HIYELX Forge rigid-body physics backend powered by optional MuJoCo.

All ``mujoco`` imports and objects remain strictly inside ``hiyelx.simulation.forge``
so zero third-party physics SDK types leak into upper HIYELX APIs.
"""

from __future__ import annotations

import importlib
import importlib.util
import threading
import time
from collections import deque
from dataclasses import dataclass, replace
from math import cos, hypot, isfinite, pi, sin, sqrt
from random import Random
from time import perf_counter
from typing import TYPE_CHECKING, Any, Literal

from hiyelx.components import CameraFrame
from hiyelx.config.v2.models import RobotConfig
from hiyelx.design.physics_profile import ActuatorDynamicsProfile, PhysicsProfile
from hiyelx.kinematics.urdf import KinematicChain
from hiyelx.resources import ResourceIdentity

if TYPE_CHECKING:
    from hiyelx.design.package import LoadedRobotDesign
from hiyelx.simulation.backend import (
    ControllerConfig,
    DynamicBodySpec,
    FaultInjectionSpec,
    FaultKind,
    InvalidSimulationStepError,
    SceneConveyor,
    SceneObstacle,
    SimulationBackend,
    SimulationBodyPose,
    SimulationCommand,
    SimulationContact,
    SimulationFaultTriggeredError,
    SimulationJointState,
    SimulationSensorState,
    SimulationState,
    WristForceTorque,
)
from hiyelx.simulation.forge.camera import (
    ForgeCamera,
    ForgeCameraConfig,
    ForgeCameraRenderBackend,
    MuJoCoOffscreenRenderBackend,
)
from hiyelx.simulation.forge.controllers import (
    compute_hinge_control_torque,
    compute_mass_matrix_diag,
)
from hiyelx.simulation.forge.dynamics import (
    CommandLatencyBuffer,
    ObservationLatencyBuffer,
    apply_gear_backlash,
    apply_torque_speed_envelope,
    quantize_encoder,
)
from hiyelx.simulation.forge.mjcf_compiler import (
    CompiledForgeJoint,
    CompiledForgeScene,
    compile_robot_to_mjcf,
)

_ControlMode = Literal["position", "velocity", "torque"]


def get_forge_kernel_info() -> tuple[bool, str | None]:
    """Return ``(available, version)`` for the local HIYELX Forge (MuJoCo) kernel."""
    if importlib.util.find_spec("mujoco") is None:
        return False, None
    mj: Any = importlib.import_module("mujoco")
    version = getattr(mj, "__version__", None)
    return True, str(version) if version is not None else "unknown"


@dataclass
class _ForgeJointCommandState:
    spec: CompiledForgeJoint
    qpos_adr: int
    dof_adr: int
    act_id: int
    right_finger_qpos_adr: int | None
    mode: _ControlMode
    target_rad: float
    target_vel_rad_s: float = 0.0
    target_torque_nm: float = 0.0
    integral_error: float = 0.0
    last_torque_nm: float = 0.0
    saturated: bool = False
    actuator_profile: ActuatorDynamicsProfile | None = None


class HIYELXForgeBackend(SimulationBackend):
    """Deterministic 500 Hz sub-stepped MuJoCo rigid-body backend behind the HIYELX HAL."""

    def __init__(
        self,
        config: RobotConfig,
        *,
        kinematic_chain: KinematicChain | None = None,
        design: LoadedRobotDesign | None = None,
        physics_profile: PhysicsProfile | None = None,
        obstacles: tuple[SceneObstacle, ...] = (),
        conveyors: tuple[SceneConveyor, ...] = (),
        dynamic_bodies: tuple[DynamicBodySpec, ...] = (),
        controller: ControllerConfig | None = None,
        substep_dt: float = 0.002,
        gravity_xyz: tuple[float, float, float] = (0.0, 0.0, -9.81),
        floor_friction: float = 1.0,
        joint_damping_scale: float = 1.0,
        sensor_noise_enabled: bool = False,
        sensor_noise_seed: int = 42,
        engine_label: str = "hiyelx-forge",
    ) -> None:
        if not isfinite(substep_dt) or substep_dt <= 0.0:
            raise InvalidSimulationStepError("substep_dt must be positive and finite")
        self._mj: Any = importlib.import_module("mujoco")
        self._np: Any = importlib.import_module("numpy")
        self._config = config
        self._kinematic_chain = kinematic_chain
        self._design = design
        self._physics_profile: PhysicsProfile | None = (
            physics_profile
            if physics_profile is not None
            else (design.physics_profile if design is not None else None)
        )
        self._controller = controller or ControllerConfig()
        self._substep_dt = substep_dt
        self._gravity_xyz = gravity_xyz
        self._floor_friction = floor_friction
        self._joint_damping_scale = joint_damping_scale
        self._sensor_noise_enabled = sensor_noise_enabled or (
            self._physics_profile is not None and self._physics_profile.sensor_noise.enabled
        )
        self._sensor_noise_seed = (
            self._physics_profile.sensor_noise.seed
            if (self._physics_profile is not None and sensor_noise_seed == 42)
            else sensor_noise_seed
        )
        self._rng = Random(self._sensor_noise_seed)
        self._engine_label = engine_label

        if self._physics_profile is not None:
            self._bus_tx_buffer = CommandLatencyBuffer(
                tx_latency_ms=self._physics_profile.bus.tx_latency_ms,
                jitter_ms=self._physics_profile.bus.jitter_ms,
                seed=self._physics_profile.bus.seed,
            )
            self._obs_rx_buffer = ObservationLatencyBuffer(
                rx_latency_ms=self._physics_profile.bus.rx_latency_ms,
                max_samples=512,
            )
        else:
            self._bus_tx_buffer = CommandLatencyBuffer()
            self._obs_rx_buffer = ObservationLatencyBuffer()

        self._obstacles: dict[str, SceneObstacle] = {o.id: o for o in obstacles}
        self._conveyors: dict[str, SceneConveyor] = {c.id: c for c in conveyors}
        self._dynamic_bodies: dict[str, DynamicBodySpec] = {b.id: b for b in dynamic_bodies}

        self._sim_time_s = 0.0
        self._step_count = 0
        self._safe_stopped = False
        self._last_fault_reason: str | None = None
        self._active_faults: dict[FaultKind, FaultInjectionSpec] = {}
        self._delayed_commands: deque[tuple[float, SimulationCommand]] = deque()
        self._command_counter = 0
        self._consecutive_drops = 0
        self._disconnected_sensors: set[str] = set()
        self._min_obstacle_clearance_m: float | None = None
        self._last_rtf: float | None = None
        self._last_stopping_time_ms: float | None = None
        self._last_braking_overshoot_rad: float | None = None

        self._scene: CompiledForgeScene
        self._model: Any
        self._data: Any
        self._joints: dict[str, _ForgeJointCommandState] = {}
        self._joint_alias_to_id: dict[str, str] = {}
        self._body_name_to_hiyelx: dict[str, str] = {}
        self._tracked_bodies: list[tuple[str, int]] = []
        self._conveyor_geom_map: dict[int, SceneConveyor] = {}
        self._dynamic_body_ids: set[int] = set()
        self._sensor_adr_dim: dict[str, tuple[int, int]] = {}
        self._mount_site_ids: dict[str, int] = {}
        self._ee_site_id: int = -1
        self._render_lock = threading.RLock()
        self._camera_ids: dict[str, int] = {}
        self._light_ids: tuple[int, ...] = ()
        self._render_backends: list[MuJoCoOffscreenRenderBackend] = []
        self._default_renderer: MuJoCoOffscreenRenderBackend | None = None
        self._sync_frame_counter = 0

        self._rebuild_model()

    @property
    def engine_name(self) -> str:
        return self._engine_label

    @property
    def compiled_mjcf_xml(self) -> str:
        """Return the deterministic compiled MJCF XML string for diagnostics/inspection."""
        return self._scene.xml

    @property
    def archetype(self) -> str:
        return self._scene.archetype

    @property
    def urdf_parity_active(self) -> bool:
        return self._scene.urdf_parity_active

    @property
    def design_ref(self) -> str | None:
        """Return the compiled ``RobotDesign`` reference when built from a design package."""
        return self._scene.design_ref

    @property
    def physics_profile(self) -> PhysicsProfile | None:
        """Return the active ``PhysicsProfile`` governing Sim-to-Real dynamics, if any."""
        return self._physics_profile

    @property
    def mount_names(self) -> tuple[str, ...]:
        """Return named HIYELX mount sites compiled into this physics scene."""
        return tuple(self._mount_site_ids.keys())

    @property
    def camera_names(self) -> tuple[str, ...]:
        """Return compiled HIYELX logical camera names available for RGB-D rendering."""
        return tuple(self._camera_ids.keys())

    @property
    def render_lock(self) -> threading.RLock:
        """Re-entrant lock serializing MuJoCo model/data access during offscreen rendering."""
        return self._render_lock

    def get_render_context(
        self,
    ) -> tuple[Any, Any, Any, Any, dict[str, int], tuple[int, ...]]:
        """Internal ``ForgeSceneSource`` hook returning live MuJoCo render handles."""
        return (
            self._mj,
            self._np,
            self._model,
            self._data,
            dict(self._camera_ids),
            self._light_ids,
        )

    def create_camera(
        self,
        identity: str | ResourceIdentity = "world_overview",
        *,
        config: ForgeCameraConfig | None = None,
        render_backend: ForgeCameraRenderBackend | None = None,
    ) -> ForgeCamera:
        """Create a HAL v2 ``ForgeCamera`` bound live to this Forge physics scene."""
        res_id = identity if isinstance(identity, ResourceIdentity) else ResourceIdentity(identity)
        if config is None:
            default_cam_name = (
                res_id.value
                if res_id.value in self._camera_ids
                else (self.camera_names[0] if self.camera_names else "world_overview")
            )
            resolved_cfg = ForgeCameraConfig(camera_name=default_cam_name)
        else:
            resolved_cfg = config
        if render_backend is None:
            backend = MuJoCoOffscreenRenderBackend(self)
            self._render_backends.append(backend)
            active_backend: ForgeCameraRenderBackend = backend
        else:
            active_backend = render_backend
        return ForgeCamera(res_id, resolved_cfg, active_backend)

    def render_camera_frame(
        self,
        config: ForgeCameraConfig | None = None,
        *,
        camera_name: str | None = None,
        rng: Random | None = None,
    ) -> CameraFrame:
        """Synchronously render one validated HAL v2 ``CameraFrame`` from the live scene."""
        base_cfg = config or ForgeCameraConfig()
        if camera_name is not None:
            base_cfg = replace(base_cfg, camera_name=camera_name)
        if self._default_renderer is None:
            self._default_renderer = MuJoCoOffscreenRenderBackend(self)
            self._render_backends.append(self._default_renderer)
        active_rng = rng if rng is not None else self._rng
        result = self._default_renderer.render(base_cfg, active_rng)
        frame_id = self._sync_frame_counter
        self._sync_frame_counter += 1
        return CameraFrame(
            width=base_cfg.width,
            height=base_cfg.height,
            pixel_format=base_cfg.pixel_format,
            data=result.rgb_bytes,
            timestamp_monotonic_s=time.monotonic(),
            frame_id=frame_id,
            intrinsics=result.intrinsics,
            depth_data=result.depth_bytes,
            depth_format=base_cfg.depth_format if base_cfg.include_depth else None,
        )

    def close_renderers(self) -> None:
        """Release all cached offscreen GPU/EGL/Metal framebuffers cleanly."""
        with self._render_lock:
            for renderer in self._render_backends:
                renderer.close()
            self._render_backends.clear()
            self._default_renderer = None

    @property
    def controller_config(self) -> ControllerConfig:
        return self._controller

    def end_effector_position_xyz(self) -> tuple[float, float, float]:
        """Return exact world-frame (x, y, z) of ``ee_site`` in meters."""
        if self._ee_site_id < 0:
            return (0.0, 0.0, 0.0)
        pos = self._data.site_xpos[self._ee_site_id]
        return (float(pos[0]), float(pos[1]), float(pos[2]))

    def mount_position_xyz(self, mount_name: str) -> tuple[float, float, float]:
        """Return exact world-frame (x, y, z) of a named ``RobotDesign`` mount site."""
        sid = self._mount_site_ids.get(mount_name)
        if sid is None or sid < 0:
            raise KeyError(f"unknown mount site {mount_name!r}")
        pos = self._data.site_xpos[sid]
        return (float(pos[0]), float(pos[1]), float(pos[2]))

    def set_controller(self, controller: ControllerConfig) -> None:
        """Update closed-loop control architecture and gains live without recompiling XML."""
        self._controller = controller
        for jstate in self._joints.values():
            jstate.integral_error = 0.0

    def set_physics_params(
        self,
        *,
        gravity_xyz: tuple[float, float, float] | None = None,
        substep_dt: float | None = None,
        floor_friction: float | None = None,
        joint_damping_scale: float | None = None,
        sensor_noise_enabled: bool | None = None,
    ) -> None:
        """Update global physics parameters, recompiling when structural values change."""
        needs_rebuild = False
        if gravity_xyz is not None:
            self._gravity_xyz = gravity_xyz
            self._model.opt.gravity[0] = gravity_xyz[0]
            self._model.opt.gravity[1] = gravity_xyz[1]
            self._model.opt.gravity[2] = gravity_xyz[2]
        if substep_dt is not None:
            if not isfinite(substep_dt) or substep_dt <= 0.0:
                raise InvalidSimulationStepError("substep_dt must be positive and finite")
            self._substep_dt = substep_dt
        if floor_friction is not None and floor_friction != self._floor_friction:
            self._floor_friction = floor_friction
            needs_rebuild = True
        if joint_damping_scale is not None and joint_damping_scale != self._joint_damping_scale:
            self._joint_damping_scale = joint_damping_scale
            needs_rebuild = True
        if sensor_noise_enabled is not None:
            self._sensor_noise_enabled = sensor_noise_enabled
        if needs_rebuild:
            self._rebuild_model()

    def add_obstacle(self, obstacle: SceneObstacle) -> None:
        """Add or update a static 3D obstacle box and recompile the physics scene."""
        self._obstacles[obstacle.id] = obstacle
        self._rebuild_model()

    def remove_obstacle(self, obstacle_id: str) -> None:
        """Remove a static 3D obstacle box and recompile the physics scene."""
        self._obstacles.pop(obstacle_id, None)
        self._rebuild_model()

    def add_conveyor(self, conveyor: SceneConveyor) -> None:
        """Add or update an industrial conveyor belt deck and recompile the scene."""
        self._conveyors[conveyor.id] = conveyor
        self._rebuild_model()

    def remove_conveyor(self, conveyor_id: str) -> None:
        """Remove a conveyor belt deck and recompile the scene."""
        self._conveyors.pop(conveyor_id, None)
        self._rebuild_model()

    def add_dynamic_body(self, body: DynamicBodySpec) -> None:
        """Add or update a free-floating rigid body (workpiece) and recompile the scene."""
        self._dynamic_bodies[body.id] = body
        self._rebuild_model()

    def remove_dynamic_body(self, body_id: str) -> None:
        """Remove a free-floating rigid body and recompile the scene."""
        self._dynamic_bodies.pop(body_id, None)
        self._rebuild_model()

    def _resolve_joint(self, name: str) -> _ForgeJointCommandState | None:
        direct = self._joints.get(name)
        if direct is not None:
            return direct
        aliased = self._joint_alias_to_id.get(name)
        return self._joints.get(aliased) if aliased is not None else None

    def set_joint_positions_direct(self, positions: dict[str, float]) -> None:
        """Teleport joint positions directly (used for FK parity & benchmark setup)."""
        for name, angle in positions.items():
            jstate = self._resolve_joint(name)
            if jstate is None:
                continue
            q_val = 0.5 * angle if jstate.spec.kind == "gripper" else angle
            self._data.qpos[jstate.qpos_adr] = q_val
            self._data.qvel[jstate.dof_adr] = 0.0
            if jstate.right_finger_qpos_adr is not None:
                self._data.qpos[jstate.right_finger_qpos_adr] = q_val
            jstate.target_rad = angle
        self._mj.mj_forward(self._model, self._data)
        if self._obs_rx_buffer.active:
            self._obs_rx_buffer.reset()
            self._record_obs_snapshot(self._sim_time_s)

    def _record_obs_snapshot(self, timestamp_s: float) -> None:
        self._obs_rx_buffer.record(
            timestamp_s,
            {
                cid: (self._read_joint_position(js), self._read_joint_velocity(js))
                for cid, js in self._joints.items()
            },
        )

    def _rebuild_model(self) -> None:
        with self._render_lock:
            for renderer in self._render_backends:
                renderer.close()
            self._rebuild_model_unlocked()

    def _rebuild_model_unlocked(self) -> None:
        mj = self._mj
        self._scene = compile_robot_to_mjcf(
            self._config,
            kinematic_chain=self._kinematic_chain,
            design=self._design,
            physics_profile=self._physics_profile,
            obstacles=tuple(self._obstacles.values()),
            conveyors=tuple(self._conveyors.values()),
            dynamic_bodies=tuple(self._dynamic_bodies.values()),
            substep_dt=self._substep_dt,
            gravity_xyz=self._gravity_xyz,
            floor_friction=self._floor_friction,
            joint_damping_scale=self._joint_damping_scale,
        )
        if self._scene.mesh_assets:
            self._model = mj.MjModel.from_xml_string(
                self._scene.xml,
                assets=dict(self._scene.mesh_assets),
            )
        else:
            self._model = mj.MjModel.from_xml_string(self._scene.xml)
        self._data = mj.MjData(self._model)

        self._joints.clear()
        self._joint_alias_to_id.clear()
        for spec in self._scene.joints:
            j_id = int(mj.mj_name2id(self._model, mj.mjtObj.mjOBJ_JOINT, spec.mj_joint_name))
            a_id = int(mj.mj_name2id(self._model, mj.mjtObj.mjOBJ_ACTUATOR, spec.mj_actuator_name))
            qpos_adr = int(self._model.jnt_qposadr[j_id])
            dof_adr = int(self._model.jnt_dofadr[j_id])
            right_adr: int | None = None
            if spec.kind == "gripper":
                rj_id = int(
                    mj.mj_name2id(
                        self._model,
                        mj.mjtObj.mjOBJ_JOINT,
                        f"{spec.mj_joint_name}_right",
                    )
                )
                if rj_id >= 0:
                    right_adr = int(self._model.jnt_qposadr[rj_id])
            act_prof = (
                self._physics_profile.for_joint(
                    spec.bound_joint or spec.component_id,
                    component_id=spec.component_id,
                )
                if self._physics_profile is not None
                else None
            )
            self._joints[spec.component_id] = _ForgeJointCommandState(
                spec=spec,
                qpos_adr=qpos_adr,
                dof_adr=dof_adr,
                act_id=a_id,
                right_finger_qpos_adr=right_adr,
                mode="velocity" if spec.kind == "wheel" else "position",
                target_rad=spec.initial_rad,
                actuator_profile=act_prof,
            )
            if spec.bound_joint is not None:
                self._joint_alias_to_id[spec.bound_joint] = spec.component_id

        self._body_name_to_hiyelx.clear()
        self._tracked_bodies.clear()
        self._dynamic_body_ids.clear()
        for hiyelx_id, mj_body_name in self._scene.dynamic_body_map:
            self._body_name_to_hiyelx[mj_body_name] = hiyelx_id
            bid = int(mj.mj_name2id(self._model, mj.mjtObj.mjOBJ_BODY, mj_body_name))
            if bid >= 0:
                self._tracked_bodies.append((hiyelx_id, bid))
                self._dynamic_body_ids.add(bid)
        if self._scene.chassis_body_name is not None:
            cbid = int(
                mj.mj_name2id(self._model, mj.mjtObj.mjOBJ_BODY, self._scene.chassis_body_name)
            )
            if cbid >= 0:
                self._body_name_to_hiyelx[self._scene.chassis_body_name] = "rover_chassis"
                self._tracked_bodies.append(("rover_chassis", cbid))

        self._conveyor_geom_map.clear()
        for cconv in self._scene.conveyors:
            gid = int(mj.mj_name2id(self._model, mj.mjtObj.mjOBJ_GEOM, cconv.mj_geom_name))
            if gid >= 0:
                self._conveyor_geom_map[gid] = cconv.spec

        self._sensor_adr_dim.clear()
        for s_name in (
            "hiyelx_imu_acc",
            "hiyelx_imu_gyro",
            "hiyelx_rangefinder",
            "hiyelx_wrist_force",
            "hiyelx_wrist_torque",
        ):
            sid = int(mj.mj_name2id(self._model, mj.mjtObj.mjOBJ_SENSOR, s_name))
            if sid >= 0:
                adr = int(self._model.sensor_adr[sid])
                dim = int(self._model.sensor_dim[sid])
                self._sensor_adr_dim[s_name] = (adr, dim)

        self._ee_site_id = int(
            mj.mj_name2id(self._model, mj.mjtObj.mjOBJ_SITE, self._scene.ee_site_name)
        )
        self._mount_site_ids.clear()
        for mount_name, mj_site_name in self._scene.mount_site_names:
            msid = int(mj.mj_name2id(self._model, mj.mjtObj.mjOBJ_SITE, mj_site_name))
            if msid >= 0:
                self._mount_site_ids[mount_name] = msid
        self._camera_ids.clear()
        for ccam in self._scene.cameras:
            cid = int(mj.mj_name2id(self._model, mj.mjtObj.mjOBJ_CAMERA, ccam.mj_camera_name))
            if cid >= 0:
                self._camera_ids[ccam.camera_name] = cid
        resolved_lights: list[int] = []
        for lname in self._scene.light_names:
            lid = int(mj.mj_name2id(self._model, mj.mjtObj.mjOBJ_LIGHT, lname))
            if lid >= 0:
                resolved_lights.append(lid)
        self._light_ids = tuple(resolved_lights)
        self._apply_initial_joint_pose()
        self._refresh_obstacle_clearance()

    def _apply_initial_joint_pose(self) -> None:
        mj = self._mj
        mj.mj_resetData(self._model, self._data)
        for jstate in self._joints.values():
            q_init = (
                0.5 * jstate.spec.initial_rad
                if jstate.spec.kind == "gripper"
                else jstate.spec.initial_rad
            )
            self._data.qpos[jstate.qpos_adr] = q_init
            if jstate.right_finger_qpos_adr is not None:
                self._data.qpos[jstate.right_finger_qpos_adr] = q_init
            jstate.target_rad = jstate.spec.initial_rad
            jstate.target_vel_rad_s = 0.0
            jstate.target_torque_nm = 0.0
            jstate.integral_error = 0.0
            jstate.last_torque_nm = 0.0
            jstate.saturated = False
        mj.mj_forward(self._model, self._data)
        self._bus_tx_buffer.reset()
        self._obs_rx_buffer.reset()
        if self._obs_rx_buffer.active:
            self._record_obs_snapshot(self._sim_time_s)

    def _read_joint_position(self, jstate: _ForgeJointCommandState) -> float:
        raw = float(self._data.qpos[jstate.qpos_adr])
        return 2.0 * raw if jstate.spec.kind == "gripper" else raw

    def _read_joint_velocity(self, jstate: _ForgeJointCommandState) -> float:
        raw = float(self._data.qvel[jstate.dof_adr])
        return 2.0 * raw if jstate.spec.kind == "gripper" else raw

    def _refresh_obstacle_clearance(self) -> None:
        if not self._obstacles:
            self._min_obstacle_clearance_m = None
            return
        ee_xyz = self.end_effector_position_xyz()
        self._min_obstacle_clearance_m = min(
            obs.distance_to_point(ee_xyz) for obs in self._obstacles.values()
        )

    def inject_fault(self, fault: FaultInjectionSpec) -> None:
        self._active_faults[fault.kind] = fault
        if fault.kind == "sensor_disconnect":
            target = fault.target_id
            sensor_ids = [s.component_id for s in self._scene.sensors]
            if target is not None and target in sensor_ids:
                self._disconnected_sensors.add(target)
            elif sensor_ids:
                self._disconnected_sensors.add(sensor_ids[0])

    def clear_faults(self) -> None:
        self._active_faults.clear()
        self._delayed_commands.clear()
        self._consecutive_drops = 0
        self._disconnected_sensors.clear()

    def safe_stop(
        self,
        reason: str = "operator safe_stop requested",
        *,
        physical_brake: bool = False,
    ) -> SimulationState:
        """Perform deterministic safe stop, optionally simulating physical viscous braking."""
        self._safe_stopped = True
        self._last_fault_reason = reason
        self._delayed_commands.clear()
        self._bus_tx_buffer.reset()
        self._obs_rx_buffer.reset()

        if physical_brake and self._joints:
            start_positions = {
                name: self._read_joint_position(js) for name, js in self._joints.items()
            }
            max_vel_init = max(abs(self._read_joint_velocity(js)) for js in self._joints.values())
            mj = self._mj
            brake_dt = self._substep_dt
            self._model.opt.timestep = brake_dt
            brake_steps = 0
            max_brake_steps = 250  # up to 0.5 s physical braking measurement
            while max_vel_init > 0.01 and brake_steps < max_brake_steps:
                for js in self._joints.values():
                    if js.act_id >= 0:
                        vel = self._read_joint_velocity(js)
                        bias = float(self._data.qfrc_bias[js.dof_adr])
                        brake_tau = bias - js.spec.max_torque_nm * 2.5 * vel
                        limit = js.spec.max_torque_nm
                        self._data.ctrl[js.act_id] = max(-limit, min(limit, brake_tau))
                mj.mj_step(self._model, self._data)
                brake_steps += 1
                curr_max_vel = max(
                    abs(self._read_joint_velocity(js)) for js in self._joints.values()
                )
                if curr_max_vel < 0.02:
                    break
            overshoot = max(
                abs(self._read_joint_position(js) - start_positions[name])
                for name, js in self._joints.items()
            )
            self._last_stopping_time_ms = round(brake_steps * brake_dt * 1000.0, 2)
            self._last_braking_overshoot_rad = round(overshoot, 5)
        else:
            self._last_stopping_time_ms = 0.0
            self._last_braking_overshoot_rad = 0.0

        for jstate in self._joints.values():
            current_pos = self._read_joint_position(jstate)
            jstate.target_rad = current_pos
            jstate.target_vel_rad_s = 0.0
            jstate.target_torque_nm = 0.0
            jstate.integral_error = 0.0
            jstate.last_torque_nm = 0.0
            self._data.qvel[jstate.dof_adr] = 0.0
            if jstate.act_id >= 0:
                self._data.ctrl[jstate.act_id] = 0.0
        self._mj.mj_forward(self._model, self._data)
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
        self._disconnected_sensors.clear()
        self._last_stopping_time_ms = None
        self._last_braking_overshoot_rad = None
        self._last_rtf = None
        self._rng = Random(self._sensor_noise_seed)
        self._apply_initial_joint_pose()
        self._refresh_obstacle_clearance()
        return self.read_state()

    def write_command(self, command: SimulationCommand) -> None:
        if self._safe_stopped:
            return
        self._command_counter += 1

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

        if self._bus_tx_buffer.active:
            self._bus_tx_buffer.enqueue(self._sim_time_s, command)
            return

        self._apply_command_now(command)

    def _apply_command_now(self, command: SimulationCommand) -> None:
        if command.joint_targets_rad is not None:
            for name, target in command.joint_targets_rad.items():
                if not isfinite(target):
                    raise InvalidSimulationStepError(f"target for {name!r} must be finite")
                jstate = self._resolve_joint(name)
                if jstate is not None:
                    clamped = max(jstate.spec.min_rad, min(jstate.spec.max_rad, target))
                    jstate.target_rad = clamped
                    jstate.mode = "position"
        if command.joint_velocities_rad_s is not None:
            for name, vel in command.joint_velocities_rad_s.items():
                if not isfinite(vel):
                    raise InvalidSimulationStepError(f"velocity for {name!r} must be finite")
                jstate = self._resolve_joint(name)
                if jstate is not None:
                    clamped = max(
                        -jstate.spec.max_vel_rad_s,
                        min(jstate.spec.max_vel_rad_s, vel),
                    )
                    jstate.target_vel_rad_s = clamped
                    if command.joint_targets_rad is None or (
                        name not in command.joint_targets_rad
                        and jstate.spec.component_id not in command.joint_targets_rad
                        and (
                            jstate.spec.bound_joint is None
                            or jstate.spec.bound_joint not in command.joint_targets_rad
                        )
                    ):
                        jstate.mode = "velocity"
        if command.joint_torques_nm is not None:
            for name, trq in command.joint_torques_nm.items():
                if not isfinite(trq):
                    raise InvalidSimulationStepError(f"torque for {name!r} must be finite")
                jstate = self._resolve_joint(name)
                if jstate is not None:
                    jstate.target_torque_nm = trq
                    jstate.mode = "torque"

    def _apply_conveyor_traction(self) -> None:
        """Apply Coulomb-clamped tangential belt traction to bodies resting on conveyors."""
        self._data.xfrc_applied[:] = 0.0
        if not self._conveyor_geom_map or not self._dynamic_body_ids:
            return
        mj = self._mj
        np = self._np
        ncon = int(self._data.ncon)
        if ncon <= 0:
            return

        force_buf = np.zeros(6, dtype=np.float64)
        # Aggregate normal force per (dynamic_body_id, conveyor) pair.
        belt_contacts: dict[tuple[int, str], tuple[SceneConveyor, float]] = {}
        for idx in range(ncon):
            con = self._data.contact[idx]
            g1 = int(con.geom1)
            g2 = int(con.geom2)
            conv: SceneConveyor | None = None
            other_geom = -1
            if g1 in self._conveyor_geom_map:
                conv = self._conveyor_geom_map[g1]
                other_geom = g2
            elif g2 in self._conveyor_geom_map:
                conv = self._conveyor_geom_map[g2]
                other_geom = g1
            if conv is None or not conv.running or abs(conv.speed_mps) < 1e-6:
                continue
            body_id = int(self._model.geom_bodyid[other_geom])
            if body_id not in self._dynamic_body_ids:
                continue
            mj.mj_contactForce(self._model, self._data, idx, force_buf)
            fn = max(0.0, float(force_buf[0]))
            if fn <= 1e-4:
                continue
            key = (body_id, conv.id)
            prev = belt_contacts.get(key)
            belt_contacts[key] = (conv, fn if prev is None else prev[1] + fn)

        for (body_id, _conv_id), (conv, normal_n) in belt_contacts.items():
            belt_vx = conv.speed_mps * cos(conv.yaw_rad)
            belt_vy = conv.speed_mps * sin(conv.yaw_rad)
            # MuJoCo cvel layout: [ang_x, ang_y, ang_z, lin_x, lin_y, lin_z]
            cvel = self._data.cvel[body_id]
            rel_vx = belt_vx - float(cvel[3])
            rel_vy = belt_vy - float(cvel[4])
            # Viscous slip traction clamped by Coulomb friction limit mu * F_N.
            gain = 28.0
            fx = gain * rel_vx
            fy = gain * rel_vy
            f_mag = hypot(fx, fy)
            f_max = conv.friction * normal_n
            if f_mag > f_max and f_mag > 1e-9:
                scale = f_max / f_mag
                fx *= scale
                fy *= scale
            self._data.xfrc_applied[body_id, 0] += fx
            self._data.xfrc_applied[body_id, 1] += fy

    def _compute_actuator_ctrl(
        self,
        jstate: _ForgeJointCommandState,
        mass_matrix: Any,
        sub_dt: float,
    ) -> float:
        limit = jstate.spec.max_torque_nm
        act_prof = jstate.actuator_profile
        vel = self._read_joint_velocity(jstate)
        bw_override = act_prof.torque_bandwidth_hz if act_prof is not None else None

        if jstate.mode == "torque":
            raw_tau = jstate.target_torque_nm
            if bw_override is not None and bw_override > 0.0:
                tau_rc = 1.0 / (2.0 * pi * bw_override)
                alpha = sub_dt / (tau_rc + sub_dt)
                raw_tau = jstate.last_torque_nm + alpha * (raw_tau - jstate.last_torque_nm)
        elif jstate.mode == "velocity":
            raw_tau = jstate.spec.kp * (jstate.target_vel_rad_s - vel)
            if bw_override is not None and bw_override > 0.0:
                tau_rc = 1.0 / (2.0 * pi * bw_override)
                alpha = sub_dt / (tau_rc + sub_dt)
                raw_tau = jstate.last_torque_nm + alpha * (raw_tau - jstate.last_torque_nm)
        elif jstate.spec.kind == "gripper":
            pos = self._read_joint_position(jstate)
            err = 0.5 * (jstate.target_rad - pos)
            if act_prof is not None and act_prof.backlash_rad > 0.0:
                err = apply_gear_backlash(err, act_prof.backlash_rad)
            raw_tau = jstate.spec.kp * err - jstate.spec.kd * (0.5 * vel)
            if bw_override is not None and bw_override > 0.0:
                tau_rc = 1.0 / (2.0 * pi * bw_override)
                alpha = sub_dt / (tau_rc + sub_dt)
                raw_tau = jstate.last_torque_nm + alpha * (raw_tau - jstate.last_torque_nm)
        else:
            pos = self._read_joint_position(jstate)
            err = jstate.target_rad - pos
            if act_prof is not None and act_prof.backlash_rad > 0.0:
                err = apply_gear_backlash(err, act_prof.backlash_rad)
            if self._controller.ki > 0.0:
                jstate.integral_error = max(
                    -1.5, min(1.5, jstate.integral_error + err * sub_dt)
                )
            else:
                jstate.integral_error = 0.0
            bias = float(self._data.qfrc_bias[jstate.dof_adr])
            inertia_diag = (
                float(mass_matrix[jstate.dof_adr, jstate.dof_adr])
                if jstate.dof_adr < mass_matrix.shape[0]
                else 0.1
            )
            raw_tau = compute_hinge_control_torque(
                controller=self._controller,
                pos_error=err,
                vel_actual=vel,
                vel_desired=jstate.target_vel_rad_s,
                integral_error=jstate.integral_error,
                base_kp=jstate.spec.kp,
                base_kd=jstate.spec.kd,
                qfrc_bias=bias,
                inertia_diag=inertia_diag,
                prev_torque_nm=jstate.last_torque_nm,
                substep_dt=sub_dt,
                torque_bandwidth_hz_override=bw_override,
            )

        if act_prof is not None and act_prof.no_load_speed_rad_s is not None:
            clamped, saturated = apply_torque_speed_envelope(
                raw_tau,
                vel,
                stall_torque_nm=limit,
                no_load_speed_rad_s=act_prof.no_load_speed_rad_s,
            )
        else:
            clamped = max(-limit, min(limit, raw_tau))
            saturated = abs(raw_tau) > limit * 1.001
        jstate.saturated = saturated
        jstate.last_torque_nm = clamped
        return clamped

    def step(self, dt: float) -> SimulationState:
        with self._render_lock:
            return self._step_unlocked(dt)

    def _step_unlocked(self, dt: float) -> SimulationState:
        if not isfinite(dt) or dt <= 0.0:
            raise InvalidSimulationStepError("dt must be a finite positive number")

        t0 = perf_counter()
        step_start_s = self._sim_time_s
        self._sim_time_s = round(step_start_s + dt, 9)
        self._step_count += 1

        if self._safe_stopped:
            return self.read_state()

        sensor_fault = self._active_faults.get("sensor_disconnect")
        if sensor_fault is not None:
            target_label = (
                next(iter(self._disconnected_sensors))
                if self._disconnected_sensors
                else (sensor_fault.target_id or "sensor")
            )
            reason = sensor_fault.reason or f"sensor_disconnect detected on {target_label}"
            self.safe_stop(reason)
            raise SimulationFaultTriggeredError("sensor_disconnect", reason)

        while self._delayed_commands and self._delayed_commands[0][0] <= self._sim_time_s:
            _, cmd = self._delayed_commands.popleft()
            self._apply_command_now(cmd)

        torque_fault = self._active_faults.get("torque_saturation")
        if torque_fault is not None:
            for jstate in self._joints.values():
                if (
                    torque_fault.target_id is None
                    or torque_fault.target_id == jstate.spec.component_id
                    or (
                        jstate.spec.bound_joint is not None
                        and torque_fault.target_id == jstate.spec.bound_joint
                    )
                ):
                    injected = jstate.spec.max_torque_nm * torque_fault.torque_multiplier
                    jstate.last_torque_nm = injected
                    if abs(injected) > jstate.spec.max_torque_nm:
                        jstate.saturated = True
                        reason = torque_fault.reason or (
                            f"torque_saturation on {jstate.spec.component_id}: "
                            f"{abs(injected):.2f} Nm > {jstate.spec.max_torque_nm:.2f} Nm"
                        )
                        self.safe_stop(reason)
                        raise SimulationFaultTriggeredError("torque_saturation", reason)

        n_substeps = max(1, round(dt / self._substep_dt))
        sub_dt = dt / n_substeps
        self._model.opt.timestep = sub_dt
        mj = self._mj
        needs_mass = self._controller.architecture == "computed_torque"
        empty_mass = self._np.zeros((0, 0), dtype=self._np.float64)
        tx_active = self._bus_tx_buffer.active
        rx_active = self._obs_rx_buffer.active

        for sub_idx in range(n_substeps):
            if tx_active:
                sub_t = step_start_s + sub_idx * sub_dt
                for ready_cmd in self._bus_tx_buffer.pop_ready(sub_t):
                    self._apply_command_now(ready_cmd)
            self._apply_conveyor_traction()
            mass_mat = (
                compute_mass_matrix_diag(mj, self._np, self._model, self._data)
                if needs_mass
                else empty_mass
            )
            for jstate in self._joints.values():
                if jstate.act_id >= 0:
                    self._data.ctrl[jstate.act_id] = self._compute_actuator_ctrl(
                        jstate, mass_mat, sub_dt
                    )
            mj.mj_step(self._model, self._data)
            if rx_active:
                self._record_obs_snapshot(step_start_s + (sub_idx + 1) * sub_dt)

        self._data.xfrc_applied[:] = 0.0
        mj.mj_forward(self._model, self._data)
        self._refresh_obstacle_clearance()

        elapsed_s = max(1e-6, perf_counter() - t0)
        self._last_rtf = round(dt / elapsed_s, 2)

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

    def _add_noise(self, val: float, sigma: float) -> float:
        if not self._sensor_noise_enabled or sigma <= 0.0:
            return val
        return val + self._rng.gauss(0.0, sigma)

    def _read_wrist_ft(self) -> WristForceTorque | None:
        f_info = self._sensor_adr_dim.get("hiyelx_wrist_force")
        t_info = self._sensor_adr_dim.get("hiyelx_wrist_torque")
        if f_info is None or t_info is None:
            return None
        s_prof = self._physics_profile.sensor_noise if self._physics_profile is not None else None
        f_sigma = s_prof.wrist_force_std_n if s_prof is not None else 0.02
        t_sigma = s_prof.wrist_torque_std_nm if s_prof is not None else 0.005
        sdata = self._data.sensordata
        fx = self._add_noise(float(sdata[f_info[0]]), f_sigma)
        fy = self._add_noise(float(sdata[f_info[0] + 1]), f_sigma)
        fz = self._add_noise(float(sdata[f_info[0] + 2]), f_sigma)
        tx = self._add_noise(float(sdata[t_info[0]]), t_sigma)
        ty = self._add_noise(float(sdata[t_info[0] + 1]), t_sigma)
        tz = self._add_noise(float(sdata[t_info[0] + 2]), t_sigma)
        return WristForceTorque(
            force_xyz_n=(fx, fy, fz),
            torque_xyz_nm=(tx, ty, tz),
        )

    def _read_sensors(self) -> tuple[SimulationSensorState, ...]:
        results: list[SimulationSensorState] = []
        sdata = self._data.sensordata
        s_prof = self._physics_profile.sensor_noise if self._physics_profile is not None else None
        acc_sigma = s_prof.imu_accel_std_m_s2 if s_prof is not None else 0.015
        gyro_sigma = s_prof.imu_gyro_std_rad_s if s_prof is not None else 0.002
        range_sigma = s_prof.range_std_m if s_prof is not None else 0.003
        enc_sigma = s_prof.joint_position_std_rad if s_prof is not None else 0.0005
        enc_res = s_prof.encoder_resolution_rad if s_prof is not None else 0.0
        for sensor in self._scene.sensors:
            connected = sensor.component_id not in self._disconnected_sensors
            if sensor.kind == "imu":
                acc_info = self._sensor_adr_dim.get("hiyelx_imu_acc")
                gyro_info = self._sensor_adr_dim.get("hiyelx_imu_gyro")
                acc = (
                    tuple(
                        self._add_noise(float(sdata[acc_info[0] + i]), acc_sigma)
                        for i in range(acc_info[1])
                    )
                    if acc_info is not None
                    else (0.0, 0.0, 9.81)
                )
                gyro = (
                    tuple(
                        self._add_noise(float(sdata[gyro_info[0] + i]), gyro_sigma)
                        for i in range(gyro_info[1])
                    )
                    if gyro_info is not None
                    else (0.0, 0.0, 0.0)
                )
                reading: tuple[float, ...] = (*acc, *gyro)
            elif sensor.kind == "range":
                rng_info = self._sensor_adr_dim.get("hiyelx_rangefinder")
                raw_d = float(sdata[rng_info[0]]) if rng_info is not None else -1.0
                if raw_d < 0.0:
                    dist = (
                        min(sensor.max_range_m, self._min_obstacle_clearance_m)
                        if self._min_obstacle_clearance_m is not None
                        else sensor.max_range_m
                    )
                else:
                    dist = max(
                        0.02, min(sensor.max_range_m, self._add_noise(raw_d, range_sigma))
                    )
                reading = (dist,)
            elif sensor.kind == "encoder":
                first_j = next(iter(self._joints.values()), None)
                if first_j is not None:
                    enc_val = self._add_noise(self._read_joint_position(first_j), enc_sigma)
                    if enc_res > 0.0:
                        enc_val = quantize_encoder(enc_val, enc_res)
                    reading = (enc_val,)
                else:
                    reading = (0.0,)
            else:
                reading = (0.0,)
            results.append(
                SimulationSensorState(
                    name=sensor.component_id,
                    model=sensor.model,
                    connected=connected,
                    reading=reading,
                )
            )
        return tuple(results)

    def _read_body_poses(self) -> tuple[SimulationBodyPose, ...]:
        poses: list[SimulationBodyPose] = []
        for body_id, mj_bid in self._tracked_bodies:
            pos = self._data.xpos[mj_bid]
            quat = self._data.xquat[mj_bid]
            cvel = self._data.cvel[mj_bid]
            poses.append(
                SimulationBodyPose(
                    id=body_id,
                    position_xyz=(float(pos[0]), float(pos[1]), float(pos[2])),
                    quaternion_wxyz=(
                        float(quat[0]),
                        float(quat[1]),
                        float(quat[2]),
                        float(quat[3]),
                    ),
                    angular_vel_xyz=(float(cvel[0]), float(cvel[1]), float(cvel[2])),
                    linear_vel_xyz=(float(cvel[3]), float(cvel[4]), float(cvel[5])),
                )
            )
        return tuple(poses)

    def _read_contacts(self) -> tuple[SimulationContact, ...]:
        mj = self._mj
        np = self._np
        ncon = int(self._data.ncon)
        if ncon <= 0:
            return ()
        force_buf = np.zeros(6, dtype=np.float64)
        contacts: list[SimulationContact] = []
        for idx in range(ncon):
            con = self._data.contact[idx]
            mj.mj_contactForce(self._model, self._data, idx, force_buf)
            normal_force = float(force_buf[0])
            if normal_force < 1e-4:
                continue
            tangential_force = hypot(float(force_buf[1]), float(force_buf[2]))
            bid1 = int(self._model.geom_bodyid[int(con.geom1)])
            bid2 = int(self._model.geom_bodyid[int(con.geom2)])
            raw_a = str(mj.mj_id2name(self._model, mj.mjtObj.mjOBJ_BODY, bid1) or "world")
            raw_b = str(mj.mj_id2name(self._model, mj.mjtObj.mjOBJ_BODY, bid2) or "world")
            name_a = self._body_name_to_hiyelx.get(raw_a, raw_a)
            name_b = self._body_name_to_hiyelx.get(raw_b, raw_b)
            pos = con.pos
            frame = con.frame
            contacts.append(
                SimulationContact(
                    body_a=name_a,
                    body_b=name_b,
                    position_xyz=(float(pos[0]), float(pos[1]), float(pos[2])),
                    normal_xyz=(float(frame[0]), float(frame[1]), float(frame[2])),
                    normal_force_n=normal_force,
                    tangential_force_n=tangential_force,
                )
            )
        return tuple(contacts)

    def _compute_tracking_rms_rad(self) -> float | None:
        hinge_errs = [
            (j.target_rad - self._read_joint_position(j)) ** 2
            for j in self._joints.values()
            if j.spec.kind == "hinge" and j.mode == "position"
        ]
        if not hinge_errs:
            return None
        return sqrt(sum(hinge_errs) / len(hinge_errs))

    def read_state(self) -> SimulationState:
        delayed_pv = (
            self._obs_rx_buffer.sample(self._sim_time_s)
            if (self._obs_rx_buffer.active and not self._safe_stopped)
            else None
        )
        s_prof = self._physics_profile.sensor_noise if self._physics_profile is not None else None
        joint_snapshots: list[SimulationJointState] = []
        for j in self._joints.values():
            if delayed_pv is not None and j.spec.component_id in delayed_pv:
                pos, raw_vel = delayed_pv[j.spec.component_id]
            else:
                pos = self._read_joint_position(j)
                raw_vel = self._read_joint_velocity(j)
            vel = 0.0 if self._safe_stopped else raw_vel
            if s_prof is not None:
                if not self._safe_stopped:
                    if s_prof.joint_position_std_rad > 0.0:
                        pos = self._add_noise(pos, s_prof.joint_position_std_rad)
                    if s_prof.joint_velocity_std_rad_s > 0.0:
                        vel = self._add_noise(vel, s_prof.joint_velocity_std_rad_s)
                if s_prof.encoder_resolution_rad > 0.0:
                    pos = quantize_encoder(pos, s_prof.encoder_resolution_rad)
            joint_snapshots.append(
                SimulationJointState(
                    name=j.spec.component_id,
                    position_rad=pos,
                    velocity_rad_s=vel,
                    torque_nm=0.0 if self._safe_stopped else j.last_torque_nm,
                    max_torque_nm=j.spec.max_torque_nm,
                    saturated=j.saturated,
                    bound_joint=j.spec.bound_joint,
                    hardware_position_rad=j.spec.calibration.logical_to_hardware_rad(pos),
                    hardware_velocity_rad_s=j.spec.calibration.logical_to_hardware_velocity_rad_s(
                        vel
                    ),
                )
            )
        joints = tuple(joint_snapshots)
        return SimulationState(
            sim_time_s=self._sim_time_s,
            step_count=self._step_count,
            engine_name=self._engine_label,
            safe_stopped=self._safe_stopped,
            joints=joints,
            sensors=self._read_sensors(),
            active_faults=tuple(self._active_faults.keys()),
            last_fault_reason=self._last_fault_reason,
            obstacles=tuple(self._obstacles.values()),
            min_obstacle_clearance_m=self._min_obstacle_clearance_m,
            body_poses=self._read_body_poses(),
            contacts=self._read_contacts(),
            wrist_ft=self._read_wrist_ft(),
            tracking_rms_error_rad=self._compute_tracking_rms_rad(),
            stopping_time_ms=self._last_stopping_time_ms,
            braking_overshoot_rad=self._last_braking_overshoot_rad,
            real_time_factor=self._last_rtf,
        )
