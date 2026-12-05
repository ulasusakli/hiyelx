"""In-memory bounded HIYELX Forge session manager and JSON serialization for StudioHost."""

from __future__ import annotations

import importlib.util
from collections import OrderedDict
from collections.abc import Mapping
from math import isfinite
from pathlib import Path
from typing import TYPE_CHECKING, cast

from hiyelx import __version__
from hiyelx.config.v2.loader import load_robot_config_from_str
from hiyelx.config.v2.models import RobotConfig
from hiyelx.library.provider import (
    LibraryAccessContext,
    LibraryAccessDeniedError,
    LibraryError,
    LocalFsLibraryProvider,
    default_local_library_root,
)

if TYPE_CHECKING:
    from hiyelx.design.package import LoadedRobotDesign
from hiyelx.simulation.backend import (
    ControllerConfig,
    DynamicBodyShape,
    DynamicBodySpec,
    FaultInjectionSpec,
    FaultKind,
    ForgeControllerKind,
    KinematicSimulationBackend,
    SceneConveyor,
    SceneObstacle,
    SimulationBackend,
    SimulationCommand,
    SimulationFaultTriggeredError,
    SimulationState,
)
from hiyelx.simulation.forge.backend import HIYELXForgeBackend, get_forge_kernel_info
from hiyelx.simulation.forge.dataset import generate_synthetic_episodes
from hiyelx.simulation.forge.verifier import (
    DomainRandomizationSpec,
    run_domain_randomization_suite,
    verify_trajectory_in_forge,
)

MAX_FORGE_SESSIONS = 4
MAX_FORGE_STEPS_PER_CALL = 10
MAX_VERIFY_TRAJECTORY_FRAMES = 400
MAX_DR_SEEDS = 10


def build_simulation_capabilities_document(schema_version: str = "1") -> dict[str, object]:
    """Return local simulation engine availability behind HIYELX brand names."""
    forge_available, forge_version = get_forge_kernel_info()
    pybullet_available = importlib.util.find_spec("pybullet") is not None
    return {
        "schema_version": schema_version,
        "default_engine": "kinematic",
        "engines": [
            {
                "id": "kinematic",
                "brand_name": "HIYELX Pulse",
                "available": True,
                "version": __version__,
                "install_command": None,
            },
            {
                "id": "mujoco",
                "brand_name": "HIYELX Forge",
                "available": forge_available,
                "version": forge_version,
                "install_command": None if forge_available else "uv add 'hiyelx[mujoco]'",
            },
            {
                "id": "pybullet",
                "brand_name": "HIYELX PyBullet",
                "available": pybullet_available,
                "version": None,
                "install_command": None if pybullet_available else "uv add 'hiyelx[pybullet]'",
            },
        ],
    }


def serialize_simulation_state(state: SimulationState) -> dict[str, object]:
    """Convert an immutable ``SimulationState`` into a JSON-serializable dict."""
    return {
        "sim_time_s": state.sim_time_s,
        "step_count": state.step_count,
        "engine_name": state.engine_name,
        "safe_stopped": state.safe_stopped,
        "last_fault_reason": state.last_fault_reason,
        "active_faults": list(state.active_faults),
        "min_obstacle_clearance_m": state.min_obstacle_clearance_m,
        "tracking_rms_error_rad": state.tracking_rms_error_rad,
        "stopping_time_ms": state.stopping_time_ms,
        "braking_overshoot_rad": state.braking_overshoot_rad,
        "real_time_factor": state.real_time_factor,
        "wrist_ft": (
            {
                "force_xyz_n": list(state.wrist_ft.force_xyz_n),
                "torque_xyz_nm": list(state.wrist_ft.torque_xyz_nm),
            }
            if state.wrist_ft is not None
            else None
        ),
        "joints": [
            {
                "name": j.name,
                "position_rad": j.position_rad,
                "velocity_rad_s": j.velocity_rad_s,
                "torque_nm": j.torque_nm,
                "max_torque_nm": j.max_torque_nm,
                "saturated": j.saturated,
            }
            for j in state.joints
        ],
        "sensors": [
            {
                "name": s.name,
                "model": s.model,
                "connected": s.connected,
                "reading": list(s.reading),
            }
            for s in state.sensors
        ],
        "body_poses": [
            {
                "id": b.id,
                "position_xyz": list(b.position_xyz),
                "quaternion_wxyz": list(b.quaternion_wxyz),
                "linear_vel_xyz": list(b.linear_vel_xyz),
                "angular_vel_xyz": list(b.angular_vel_xyz),
            }
            for b in state.body_poses
        ],
        "contacts": [
            {
                "body_a": c.body_a,
                "body_b": c.body_b,
                "position_xyz": list(c.position_xyz),
                "normal_xyz": list(c.normal_xyz),
                "normal_force_n": c.normal_force_n,
                "tangential_force_n": c.tangential_force_n,
            }
            for c in state.contacts
        ],
    }


class ForgeSessionError(Exception):
    """Sanitized error raised when a StudioHost Forge RPC payload is invalid or unavailable."""

    def __init__(self, code: str, message: str) -> None:
        self.code = code
        super().__init__(message)


def _as_vec3(raw: object, field: str) -> tuple[float, float, float]:
    if not isinstance(raw, list):
        raise ForgeSessionError("invalid_request", f"{field} must be a 3-element numeric list")
    raw_items = cast(list[object], raw)
    if len(raw_items) != 3:
        raise ForgeSessionError("invalid_request", f"{field} must be a 3-element numeric list")
    values: list[float] = []
    for item in raw_items:
        if (
            isinstance(item, bool)
            or not isinstance(item, (int, float))
            or not isfinite(float(item))
        ):
            raise ForgeSessionError("invalid_request", f"{field} entries must be finite numbers")
        values.append(float(item))
    return (values[0], values[1], values[2])


def _as_float(raw: object, default: float, field: str) -> float:
    if raw is None:
        return default
    if isinstance(raw, bool) or not isinstance(raw, (int, float)) or not isfinite(float(raw)):
        raise ForgeSessionError("invalid_request", f"{field} must be a finite number")
    return float(raw)


def _as_float_map(raw: object, field: str) -> dict[str, float] | None:
    if raw is None:
        return None
    if not isinstance(raw, Mapping):
        raise ForgeSessionError("invalid_request", f"{field} must be an object")
    out: dict[str, float] = {}
    for k, v in cast(Mapping[object, object], raw).items():
        if not isinstance(k, str) or isinstance(v, bool) or not isinstance(v, (int, float)):
            raise ForgeSessionError("invalid_request", f"{field} must map string to finite number")
        fv = float(v)
        if not isfinite(fv):
            raise ForgeSessionError("invalid_request", f"{field} values must be finite")
        out[k] = fv
    return out


def _parse_controller_config(raw: object) -> ControllerConfig:
    if raw is None:
        return ControllerConfig()
    if not isinstance(raw, Mapping):
        raise ForgeSessionError("invalid_request", "controller must be an object")
    m = cast(Mapping[str, object], raw)
    arch_raw = m.get("architecture", "computed_torque")
    if arch_raw not in ("computed_torque", "pid_ff", "impedance"):
        raise ForgeSessionError("invalid_request", f"invalid controller architecture {arch_raw!r}")
    arch: ForgeControllerKind = arch_raw
    return ControllerConfig(
        architecture=arch,
        kp_scale=max(0.1, _as_float(m.get("kp_scale"), 1.0, "controller.kp_scale")),
        kd_scale=max(0.0, _as_float(m.get("kd_scale"), 1.0, "controller.kd_scale")),
        ki=max(0.0, _as_float(m.get("ki"), 0.0, "controller.ki")),
        gravity_compensation=bool(m.get("gravity_compensation", True)),
        torque_bandwidth_hz=max(
            0.0, _as_float(m.get("torque_bandwidth_hz"), 0.0, "controller.torque_bandwidth_hz")
        ),
    )


class _ForgeSessionEntry:
    __slots__ = (
        "backend",
        "forge",
        "config",
        "obstacles",
        "conveyors",
        "dynamic_bodies",
        "native_physics_active",
        "kernel_version",
    )

    def __init__(
        self,
        backend: SimulationBackend,
        *,
        forge: HIYELXForgeBackend | None,
        config: RobotConfig,
        obstacles: tuple[SceneObstacle, ...],
        conveyors: tuple[SceneConveyor, ...],
        dynamic_bodies: tuple[DynamicBodySpec, ...],
        native_physics_active: bool,
        kernel_version: str | None,
    ) -> None:
        self.backend = backend
        self.forge = forge
        self.config = config
        self.obstacles = obstacles
        self.conveyors = conveyors
        self.dynamic_bodies = dynamic_bodies
        self.native_physics_active = native_physics_active
        self.kernel_version = kernel_version


class ForgeSessionManager:
    """Bounded in-memory manager for local HIYELX Forge simulation sessions."""

    def __init__(
        self,
        *,
        max_sessions: int = MAX_FORGE_SESSIONS,
        library_root: Path | None = None,
    ) -> None:
        self._max_sessions = max(1, max_sessions)
        self._library_root = library_root or default_local_library_root()
        self._sessions: OrderedDict[str, _ForgeSessionEntry] = OrderedDict()

    def handle_request(
        self,
        payload: Mapping[str, object],
        *,
        schema_version: str = "1",
    ) -> dict[str, object]:
        action = payload.get("action")
        session_id = payload.get("session_id")
        if not isinstance(action, str) or not isinstance(session_id, str) or not session_id.strip():
            raise ForgeSessionError("invalid_request", "action and session_id are required")

        if action == "init":
            return self._handle_init(session_id, payload, schema_version)

        entry = self._sessions.get(session_id)
        if entry is None:
            raise ForgeSessionError("not_found", f"forge session {session_id!r} is not initialized")
        self._sessions.move_to_end(session_id)

        if action == "reset":
            state = entry.backend.reset()
            return self._wrap_response(session_id, entry, state, schema_version)

        if action == "safe_stop":
            raw_reason = payload.get("reason")
            reason = (
                raw_reason
                if isinstance(raw_reason, str) and raw_reason.strip()
                else "operator safe_stop requested"
            )
            physical_brake = bool(payload.get("physical_brake", False))
            if entry.forge is not None:
                state = entry.forge.safe_stop(reason, physical_brake=physical_brake)
            else:
                state = entry.backend.safe_stop(reason)
            return self._wrap_response(session_id, entry, state, schema_version)

        if action == "set_controller":
            ctrl = _parse_controller_config(payload.get("controller"))
            if entry.forge is not None:
                entry.forge.set_controller(ctrl)
            return self._wrap_response(
                session_id, entry, entry.backend.read_state(), schema_version
            )

        if action == "set_physics":
            if entry.forge is not None:
                gz = payload.get("gravity_z")
                gravity = (0.0, 0.0, _as_float(gz, -9.81, "gravity_z")) if gz is not None else None
                sub_raw = payload.get("substep_dt")
                substep = _as_float(sub_raw, 0.002, "substep_dt") if sub_raw is not None else None
                fric_raw = payload.get("floor_friction")
                fric = _as_float(fric_raw, 1.0, "floor_friction") if fric_raw is not None else None
                noise_raw = payload.get("sensor_noise_enabled")
                noise = bool(noise_raw) if noise_raw is not None else None
                entry.forge.set_physics_params(
                    gravity_xyz=gravity,
                    substep_dt=substep,
                    floor_friction=fric,
                    sensor_noise_enabled=noise,
                )
            return self._wrap_response(
                session_id, entry, entry.backend.read_state(), schema_version
            )

        if action == "spawn_body":
            body_list = self._parse_dynamic_bodies([payload.get("body")])
            if entry.forge is not None and body_list:
                entry.forge.add_dynamic_body(body_list[0])
                entry.dynamic_bodies = (*entry.dynamic_bodies, body_list[0])
            return self._wrap_response(
                session_id, entry, entry.backend.read_state(), schema_version
            )

        if action == "inject_fault":
            return self._handle_inject_fault(session_id, entry, payload, schema_version)

        if action == "verify_trajectory":
            return self._handle_verify_trajectory(session_id, entry, payload, schema_version)

        if action == "domain_randomization":
            return self._handle_domain_randomization(session_id, entry, payload, schema_version)

        if action == "generate_episodes":
            return self._handle_generate_episodes(session_id, entry, payload, schema_version)

        if action == "step":
            return self._handle_step(session_id, entry, payload, schema_version)

        raise ForgeSessionError("invalid_request", f"unsupported forge action {action!r}")

    def _handle_init(
        self,
        session_id: str,
        payload: Mapping[str, object],
        schema_version: str,
    ) -> dict[str, object]:
        raw_yaml = payload.get("robot_yaml")
        if not isinstance(raw_yaml, str) or not raw_yaml.strip():
            raise ForgeSessionError("invalid_request", "robot_yaml is required for init")
        try:
            config = load_robot_config_from_str(raw_yaml)
        except Exception as err:
            raise ForgeSessionError("invalid_request", f"invalid robot_yaml: {err}") from err

        obstacles = self._parse_obstacles(payload.get("obstacles"))
        conveyors = self._parse_conveyors(payload.get("conveyors"))
        dynamic_bodies = self._parse_dynamic_bodies(payload.get("dynamic_bodies"))
        controller = _parse_controller_config(payload.get("controller"))
        substep_raw = _as_float(payload.get("substep_dt"), 0.002, "substep_dt")
        substep_dt = max(0.0005, min(0.01, substep_raw))
        gravity_z = _as_float(payload.get("gravity_z"), -9.81, "gravity_z")
        floor_friction = max(0.05, _as_float(payload.get("floor_friction"), 1.0, "floor_friction"))
        sensor_noise = bool(payload.get("sensor_noise_enabled", False))
        allow_fallback = bool(payload.get("allow_kinematic_fallback", False))

        loaded_design: LoadedRobotDesign | None = None
        raw_design_ref = payload.get("design_ref") or config.robot.design_ref
        raw_workspace = payload.get("workspace_id")
        workspace_id = (
            raw_workspace.strip()
            if isinstance(raw_workspace, str) and raw_workspace.strip()
            else None
        )
        if isinstance(raw_design_ref, str) and raw_design_ref.strip():
            provider = LocalFsLibraryProvider(self._library_root)
            try:
                loaded_design = provider.resolve_design(
                    raw_design_ref.strip(),
                    LibraryAccessContext(workspace_id=workspace_id),
                )
            except LibraryAccessDeniedError as err:
                raise ForgeSessionError("request_rejected", str(err)) from err
            except LibraryError as err:
                if payload.get("design_ref") is not None:
                    raise ForgeSessionError("not_found", str(err)) from err
            if loaded_design is None and payload.get("design_ref") is not None:
                raise ForgeSessionError(
                    "not_found", f"robot design {raw_design_ref!r} not found"
                )

        forge_available, kernel_version = get_forge_kernel_info()
        if forge_available:
            forge_backend = HIYELXForgeBackend(
                config,
                design=loaded_design,
                obstacles=obstacles,
                conveyors=conveyors,
                dynamic_bodies=dynamic_bodies,
                controller=controller,
                substep_dt=substep_dt,
                gravity_xyz=(0.0, 0.0, gravity_z),
                floor_friction=floor_friction,
                sensor_noise_enabled=sensor_noise,
            )
            entry = _ForgeSessionEntry(
                forge_backend,
                forge=forge_backend,
                config=config,
                obstacles=obstacles,
                conveyors=conveyors,
                dynamic_bodies=dynamic_bodies,
                native_physics_active=True,
                kernel_version=kernel_version,
            )
        elif allow_fallback:
            fallback = KinematicSimulationBackend(
                config,
                engine_label="hiyelx-forge-fallback",
            )
            for obs in obstacles:
                fallback.add_obstacle(obs)
            entry = _ForgeSessionEntry(
                fallback,
                forge=None,
                config=config,
                obstacles=obstacles,
                conveyors=conveyors,
                dynamic_bodies=dynamic_bodies,
                native_physics_active=False,
                kernel_version=None,
            )
        else:
            raise ForgeSessionError(
                "forge_unavailable",
                "HIYELX Forge (MuJoCo) kernel is not installed. Run: uv add 'hiyelx[mujoco]'",
            )

        if session_id in self._sessions:
            self._sessions.move_to_end(session_id)
        self._sessions[session_id] = entry
        while len(self._sessions) > self._max_sessions:
            self._sessions.popitem(last=False)

        return self._wrap_response(session_id, entry, entry.backend.read_state(), schema_version)

    def _handle_step(
        self,
        session_id: str,
        entry: _ForgeSessionEntry,
        payload: Mapping[str, object],
        schema_version: str,
    ) -> dict[str, object]:
        dt = _as_float(payload.get("dt"), 0.02, "dt")
        if dt < 0.002 or dt > 0.05:
            raise ForgeSessionError("invalid_request", "dt must be within [0.002, 0.05] seconds")

        raw_steps = payload.get("steps", 1)
        if isinstance(raw_steps, bool) or not isinstance(raw_steps, int):
            raise ForgeSessionError("invalid_request", "steps must be an integer")
        steps = max(1, min(MAX_FORGE_STEPS_PER_CALL, raw_steps))

        targets = _as_float_map(payload.get("joint_targets_rad"), "joint_targets_rad")
        velocities = _as_float_map(
            payload.get("joint_velocities_rad_s"), "joint_velocities_rad_s"
        )
        torques = _as_float_map(payload.get("joint_torques_nm"), "joint_torques_nm")
        if targets is not None or velocities is not None or torques is not None:
            entry.backend.write_command(
                SimulationCommand(
                    joint_targets_rad=targets,
                    joint_velocities_rad_s=velocities,
                    joint_torques_nm=torques,
                )
            )

        state = entry.backend.read_state()
        try:
            for _ in range(steps):
                state = entry.backend.step(dt)
        except SimulationFaultTriggeredError:
            state = entry.backend.read_state()

        return self._wrap_response(session_id, entry, state, schema_version)

    def _handle_inject_fault(
        self,
        session_id: str,
        entry: _ForgeSessionEntry,
        payload: Mapping[str, object],
        schema_version: str,
    ) -> dict[str, object]:
        raw_kind = payload.get("fault_kind")
        if raw_kind not in (
            "latency",
            "packet_loss",
            "torque_saturation",
            "sensor_disconnect",
            "obstacle_collision",
        ):
            raise ForgeSessionError("invalid_request", f"invalid fault_kind {raw_kind!r}")
        kind: FaultKind = raw_kind
        spec = FaultInjectionSpec(
            kind=kind,
            latency_ms=_as_float(payload.get("latency_ms"), 120.0, "latency_ms"),
            torque_multiplier=_as_float(
                payload.get("torque_multiplier"), 1.6, "torque_multiplier"
            ),
        )
        entry.backend.inject_fault(spec)
        try:
            state = entry.backend.step(0.02)
        except SimulationFaultTriggeredError:
            state = entry.backend.read_state()
        return self._wrap_response(session_id, entry, state, schema_version)

    def _handle_verify_trajectory(
        self,
        session_id: str,
        entry: _ForgeSessionEntry,
        payload: Mapping[str, object],
        schema_version: str,
    ) -> dict[str, object]:
        if entry.forge is None:
            raise ForgeSessionError("forge_unavailable", "native Forge kernel required for verify")
        raw_frames = payload.get("frames")
        if not isinstance(raw_frames, list):
            raise ForgeSessionError("invalid_request", "frames must be a list of joint maps")
        raw_list = cast(list[object], raw_frames)
        if len(raw_list) == 0 or len(raw_list) > MAX_VERIFY_TRAJECTORY_FRAMES:
            raise ForgeSessionError(
                "invalid_request",
                f"frames must have 1..{MAX_VERIFY_TRAJECTORY_FRAMES} entries",
            )
        parsed_frames: list[dict[str, float]] = []
        for idx, item in enumerate(raw_list):
            fmap = _as_float_map(item, f"frames[{idx}]")
            if fmap is None:
                raise ForgeSessionError("invalid_request", f"frames[{idx}] must be an object")
            parsed_frames.append(fmap)

        dt = _as_float(payload.get("dt"), 0.02, "dt")
        report = verify_trajectory_in_forge(
            entry.config,
            parsed_frames,
            dt=max(0.005, min(0.05, dt)),
            obstacles=entry.obstacles,
            conveyors=entry.conveyors,
            dynamic_bodies=entry.dynamic_bodies,
            controller=entry.forge.controller_config,
        )
        return {
            "schema_version": schema_version,
            "session_id": session_id,
            "native_physics_active": entry.native_physics_active,
            "kernel_version": entry.kernel_version,
            "state": serialize_simulation_state(entry.backend.read_state()),
            "verification": report.to_dict(),
        }

    def _parse_frames_and_dr_spec(
        self,
        payload: Mapping[str, object],
    ) -> tuple[list[dict[str, float]], float, DomainRandomizationSpec]:
        raw_frames = payload.get("frames")
        if not isinstance(raw_frames, list):
            raise ForgeSessionError("invalid_request", "frames must be a list of joint maps")
        raw_list = cast(list[object], raw_frames)
        if len(raw_list) == 0 or len(raw_list) > MAX_VERIFY_TRAJECTORY_FRAMES:
            raise ForgeSessionError(
                "invalid_request",
                f"frames must have 1..{MAX_VERIFY_TRAJECTORY_FRAMES} entries",
            )
        parsed_frames: list[dict[str, float]] = []
        for idx, item in enumerate(raw_list):
            fmap = _as_float_map(item, f"frames[{idx}]")
            if fmap is None:
                raise ForgeSessionError("invalid_request", f"frames[{idx}] must be an object")
            parsed_frames.append(fmap)

        dt = max(0.005, min(0.05, _as_float(payload.get("dt"), 0.02, "dt")))
        raw_seeds = payload.get("seed_count", 5)
        seed_count = (
            int(raw_seeds)
            if isinstance(raw_seeds, int) and not isinstance(raw_seeds, bool)
            else 5
        )
        raw_base = payload.get("base_seed", 42)
        base_seed = (
            int(raw_base)
            if isinstance(raw_base, int) and not isinstance(raw_base, bool)
            else 42
        )
        mass_pct = _as_float(payload.get("mass_scale_pct"), 15.0, "mass_scale_pct")
        fric_pct = _as_float(payload.get("friction_scale_pct"), 20.0, "friction_scale_pct")
        damp_pct = _as_float(payload.get("damping_scale_pct"), 15.0, "damping_scale_pct")
        dr = DomainRandomizationSpec(
            mass_scale_pct=max(0.0, min(50.0, mass_pct)),
            friction_scale_pct=max(0.0, min(50.0, fric_pct)),
            damping_scale_pct=max(0.0, min(50.0, damp_pct)),
            seed_count=max(1, min(MAX_DR_SEEDS, seed_count)),
            base_seed=max(0, min(999_999, base_seed)),
        )
        return parsed_frames, dt, dr

    def _handle_domain_randomization(
        self,
        session_id: str,
        entry: _ForgeSessionEntry,
        payload: Mapping[str, object],
        schema_version: str,
    ) -> dict[str, object]:
        if entry.forge is None:
            raise ForgeSessionError(
                "forge_unavailable",
                "native Forge kernel required for domain_randomization",
            )
        parsed_frames, dt, dr = self._parse_frames_and_dr_spec(payload)
        summary = run_domain_randomization_suite(
            entry.config,
            parsed_frames,
            spec=dr,
            dt=dt,
            obstacles=entry.obstacles,
            conveyors=entry.conveyors,
            dynamic_bodies=entry.dynamic_bodies,
            controller=entry.forge.controller_config,
        )
        return {
            "schema_version": schema_version,
            "session_id": session_id,
            "native_physics_active": entry.native_physics_active,
            "kernel_version": entry.kernel_version,
            "state": serialize_simulation_state(entry.backend.read_state()),
            "domain_randomization": summary.to_dict(),
        }

    def _handle_generate_episodes(
        self,
        session_id: str,
        entry: _ForgeSessionEntry,
        payload: Mapping[str, object],
        schema_version: str,
    ) -> dict[str, object]:
        if entry.forge is None:
            raise ForgeSessionError(
                "forge_unavailable",
                "native Forge kernel required for generate_episodes",
            )
        parsed_frames, dt, dr = self._parse_frames_and_dr_spec(payload)
        raw_inst = payload.get("task_instruction")
        instruction = (
            raw_inst.strip()
            if isinstance(raw_inst, str) and raw_inst.strip()
            else "Execute verified 50 Hz trajectory under physical randomization."
        )
        bundle = generate_synthetic_episodes(
            entry.config,
            parsed_frames,
            spec=dr,
            dt=dt,
            obstacles=entry.obstacles,
            conveyors=entry.conveyors,
            dynamic_bodies=entry.dynamic_bodies,
            controller=entry.forge.controller_config,
            task_instruction=instruction,
        )
        return {
            "schema_version": schema_version,
            "session_id": session_id,
            "native_physics_active": entry.native_physics_active,
            "kernel_version": entry.kernel_version,
            "state": serialize_simulation_state(entry.backend.read_state()),
            "synthetic_dataset": bundle.to_summary_dict(),
        }

    def _parse_obstacles(self, raw: object) -> tuple[SceneObstacle, ...]:
        if raw is None:
            return ()
        if not isinstance(raw, list):
            raise ForgeSessionError("invalid_request", "obstacles must be a list")
        items: list[SceneObstacle] = []
        for entry in cast(list[object], raw):
            if not isinstance(entry, Mapping):
                raise ForgeSessionError("invalid_request", "each obstacle must be an object")
            m = cast(Mapping[str, object], entry)
            oid = m.get("id")
            label = m.get("label", oid)
            if not isinstance(oid, str) or not isinstance(label, str):
                raise ForgeSessionError("invalid_request", "obstacle id and label must be strings")
            items.append(
                SceneObstacle(
                    id=oid,
                    label=label,
                    position_xyz=_as_vec3(m.get("position_xyz"), "obstacle.position_xyz"),
                    size_xyz=_as_vec3(m.get("size_xyz"), "obstacle.size_xyz"),
                )
            )
        return tuple(items)

    def _parse_conveyors(self, raw: object) -> tuple[SceneConveyor, ...]:
        if raw is None:
            return ()
        if not isinstance(raw, list):
            raise ForgeSessionError("invalid_request", "conveyors must be a list")
        items: list[SceneConveyor] = []
        for entry in cast(list[object], raw):
            if not isinstance(entry, Mapping):
                raise ForgeSessionError("invalid_request", "each conveyor must be an object")
            m = cast(Mapping[str, object], entry)
            cid = m.get("id")
            label = m.get("label", cid)
            if not isinstance(cid, str) or not isinstance(label, str):
                raise ForgeSessionError("invalid_request", "conveyor id and label must be strings")
            items.append(
                SceneConveyor(
                    id=cid,
                    label=label,
                    position_xyz=_as_vec3(m.get("position_xyz"), "conveyor.position_xyz"),
                    size_xyz=_as_vec3(m.get("size_xyz"), "conveyor.size_xyz"),
                    yaw_rad=_as_float(m.get("yaw_rad"), 0.0, "conveyor.yaw_rad"),
                    speed_mps=_as_float(m.get("speed_mps"), 0.14, "conveyor.speed_mps"),
                    running=bool(m.get("running", True)),
                    friction=_as_float(m.get("friction"), 1.1, "conveyor.friction"),
                )
            )
        return tuple(items)

    def _parse_dynamic_bodies(self, raw: object) -> tuple[DynamicBodySpec, ...]:
        if raw is None:
            return ()
        if not isinstance(raw, list):
            raise ForgeSessionError("invalid_request", "dynamic_bodies must be a list")
        items: list[DynamicBodySpec] = []
        for entry in cast(list[object], raw):
            if not isinstance(entry, Mapping):
                raise ForgeSessionError("invalid_request", "each dynamic body must be an object")
            m = cast(Mapping[str, object], entry)
            bid = m.get("id")
            label = m.get("label", bid)
            raw_shape = m.get("shape", "box")
            if not isinstance(bid, str) or not isinstance(label, str):
                raise ForgeSessionError("invalid_request", "body id and label must be strings")
            if raw_shape not in ("box", "cylinder", "sphere"):
                raise ForgeSessionError("invalid_request", f"invalid body shape {raw_shape!r}")
            shape: DynamicBodyShape = raw_shape
            items.append(
                DynamicBodySpec(
                    id=bid,
                    label=label,
                    shape=shape,
                    position_xyz=_as_vec3(m.get("position_xyz"), "body.position_xyz"),
                    size_xyz=_as_vec3(m.get("size_xyz"), "body.size_xyz"),
                    mass_kg=_as_float(m.get("mass_kg"), 0.25, "body.mass_kg"),
                    friction=_as_float(m.get("friction"), 0.85, "body.friction"),
                )
            )
        return tuple(items)

    @staticmethod
    def _wrap_response(
        session_id: str,
        entry: _ForgeSessionEntry,
        state: SimulationState,
        schema_version: str,
    ) -> dict[str, object]:
        out: dict[str, object] = {
            "schema_version": schema_version,
            "session_id": session_id,
            "native_physics_active": entry.native_physics_active,
            "kernel_version": entry.kernel_version,
            "state": serialize_simulation_state(state),
        }
        if entry.forge is not None and entry.forge.design_ref is not None:
            out["design_ref"] = entry.forge.design_ref
            out["mount_names"] = list(entry.forge.mount_names)
        return out
