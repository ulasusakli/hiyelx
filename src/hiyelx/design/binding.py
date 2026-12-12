"""Hardware/Sim binding generator, calibration verifier, and YAML v2 exporter for Robot Designs."""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from math import ceil, degrees, floor, isfinite, pi

import yaml

from hiyelx.config.v2.models import (
    BackendMode,
    ComponentBinding,
    ComponentDefinition,
    JointCalibration,
    PhysicsEngine,
    RobotConfig,
    RobotMetadata,
)
from hiyelx.core.types import ComponentCategory
from hiyelx.design.package import LoadedRobotDesign, validate_bindings_against_design
from hiyelx.resources import ResourceIdentity


@dataclass(frozen=True, slots=True)
class BindingVerificationReport:
    """Audit result verifying ``hiyelx.yaml`` component bindings & calibrations against a design."""

    valid: bool
    design_ref: str
    bound_joints: tuple[str, ...]
    unbound_actuated_joints: tuple[str, ...]
    bound_mounts: tuple[str, ...]
    calibrated_components: tuple[str, ...]
    errors: tuple[str, ...]
    warnings: tuple[str, ...]

    def to_dict(self) -> dict[str, object]:
        return {
            "valid": self.valid,
            "design_ref": self.design_ref,
            "bound_joints": list(self.bound_joints),
            "unbound_actuated_joints": list(self.unbound_actuated_joints),
            "bound_mounts": list(self.bound_mounts),
            "calibrated_components": list(self.calibrated_components),
            "errors": list(self.errors),
            "warnings": list(self.warnings),
        }


def _actuator_settings_for_joint(
    *,
    model: str,
    joint_index: int,
    lower_rad: float,
    upper_rad: float,
    max_vel_rad_s: float,
    max_effort_nm: float,
) -> dict[str, object]:
    # Round outward to 0.01 deg so exact URDF radian endpoints remain inside the servo limits.
    lower_deg = floor(degrees(lower_rad) * 100.0) / 100.0
    upper_deg = ceil(degrees(upper_rad) * 100.0) / 100.0
    if lower_deg >= upper_deg:
        lower_deg, upper_deg = -180.0, 180.0
    max_speed_deg_s = round(max(10.0, degrees(max_vel_rad_s)), 2)
    max_trq = round(max(0.25, max_effort_nm), 3)

    if model == "sim.gripper":
        return {
            "min_aperture_m": 0.0,
            "max_aperture_m": 0.08,
            "max_force_n": round(max(10.0, max_trq * 12.0), 2),
        }
    if model == "sim.bldc":
        return {
            "max_rpm": round(max(30.0, max_vel_rad_s * 60.0 / (2.0 * pi)), 1),
            "max_torque_nm": max_trq,
        }
    if model == "sim.servo":
        return {
            "min_angle_deg": lower_deg,
            "max_angle_deg": upper_deg,
            "max_speed_deg_per_s": max_speed_deg_s,
            "max_torque_nm": max_trq,
        }
    # Hardware actuator presets (e.g. dynamixel.xl430, sts3215.servo, pwm.mg996r)
    return {
        "bus_id": joint_index + 1,
        "min_angle_deg": lower_deg,
        "max_angle_deg": upper_deg,
        "max_speed_deg_per_s": max_speed_deg_s,
        "max_torque_nm": max_trq,
    }


def generate_bound_robot_config(
    design: LoadedRobotDesign,
    *,
    robot_id: str | None = None,
    robot_name: str | None = None,
    backend: BackendMode = "sim",
    physics_engine: PhysicsEngine = "mujoco",
    actuator_model: str | None = None,
    include_mounts: bool = True,
    calibrations: Mapping[str, JointCalibration] | None = None,
) -> RobotConfig:
    """Build a valid ``RobotConfig`` v2 binding every URDF joint and mount in ``design``."""
    components: list[ComponentDefinition] = []
    cal_map = calibrations or {}

    for idx, joint in enumerate(design.tree.actuated_joints):
        if actuator_model is not None:
            chosen_model = actuator_model.strip()
        elif backend == "hardware":
            chosen_model = "dynamixel.xl430"
        else:
            chosen_model = design.manifest.default_bindings.get(joint.name, "sim.servo")

        cal = cal_map.get(joint.name, JointCalibration())
        hw_lower, hw_upper = cal.logical_limits_to_hardware_rad(joint.lower, joint.upper)
        settings = _actuator_settings_for_joint(
            model=chosen_model,
            joint_index=idx,
            lower_rad=hw_lower,
            upper_rad=hw_upper,
            max_vel_rad_s=joint.max_velocity,
            max_effort_nm=joint.max_effort,
        )
        components.append(
            ComponentDefinition(
                id=ResourceIdentity(joint.name),
                category=ComponentCategory.ACTUATOR,
                model=chosen_model,
                bind_to=ComponentBinding(joint=joint.name),
                calibration=cal,
                settings=settings,
            )
        )

    if include_mounts:
        used_ids = {c.id.value for c in components}
        for mount in design.manifest.mounts:
            if mount.name == "tool0":
                continue
            comp_id = mount.name if mount.name not in used_ids else f"sensor_{mount.name}"
            used_ids.add(comp_id)
            if "vision" in mount.accepted_categories or "spatial" in mount.accepted_categories:
                sensor_cat = ComponentCategory.SPATIAL
                sensor_model = "sim.range_sensor"
                sensor_settings: dict[str, object] = {
                    "min_range_m": 0.03,
                    "max_range_m": 2.5,
                    "fov_deg": 60.0,
                }
            else:
                sensor_cat = ComponentCategory.FEEDBACK
                sensor_model = "sim.imu"
                sensor_settings = {"sample_rate_hz": 100.0}
            components.append(
                ComponentDefinition(
                    id=ResourceIdentity(comp_id),
                    category=sensor_cat,
                    model=sensor_model,
                    bind_to=ComponentBinding(mount=mount.name),
                    settings=sensor_settings,
                )
            )

    return RobotConfig(
        backend=backend,
        physics_engine=physics_engine,
        robot=RobotMetadata(
            id=robot_id or f"{design.manifest.id}-robot",
            name=robot_name or f"{design.manifest.name} Instance",
            version=design.manifest.version,
            description=design.manifest.description or None,
            design_ref=design.manifest.qualified_ref,
        ),
        components=components,
    )


def verify_robot_design_binding(
    config: RobotConfig,
    design: LoadedRobotDesign,
) -> BindingVerificationReport:
    """Validate all ``bind_to`` references and ``calibration`` transforms against ``design``."""
    errors = list(validate_bindings_against_design(config, design))
    warnings: list[str] = []

    bound_joints: list[str] = []
    bound_mounts: list[str] = []
    calibrated: list[str] = []

    if (
        config.robot.design_ref is not None
        and config.robot.design_ref != design.manifest.qualified_ref
    ):
        warnings.append(
            f"robot.design_ref ({config.robot.design_ref!r}) differs from loaded design "
            f"({design.manifest.qualified_ref!r})"
        )

    for comp in config.components:
        if comp.bind_to is not None:
            if comp.bind_to.joint is not None:
                bound_joints.append(comp.bind_to.joint)
            elif comp.bind_to.mount is not None:
                bound_mounts.append(comp.bind_to.mount)
        if comp.calibration is not None:
            calibrated.append(comp.id.value)
            for q in (-1.0, 0.0, 1.0):
                hw = comp.calibration.logical_to_hardware_rad(q)
                rt = comp.calibration.hardware_to_logical_rad(hw)
                if not (isfinite(hw) and isfinite(rt)) or abs(rt - q) > 1e-9:
                    errors.append(
                        f"component {comp.id.value!r} failed calibration round-trip at q={q}"
                    )
                    break

    bound_joint_set = set(bound_joints)
    unbound = tuple(j.name for j in design.tree.actuated_joints if j.name not in bound_joint_set)
    if unbound:
        warnings.append(f"unbound actuated URDF joints: {', '.join(unbound)}")

    return BindingVerificationReport(
        valid=len(errors) == 0,
        design_ref=design.manifest.qualified_ref,
        bound_joints=tuple(bound_joints),
        unbound_actuated_joints=unbound,
        bound_mounts=tuple(bound_mounts),
        calibrated_components=tuple(calibrated),
        errors=tuple(errors),
        warnings=tuple(warnings),
    )


def dump_robot_config_v2_yaml(config: RobotConfig) -> str:
    """Serialize ``RobotConfig`` v2 cleanly into YAML preserving ``design_ref`` and bindings."""
    robot_doc: dict[str, object] = {
        "id": config.robot.id,
        "name": config.robot.name,
        "version": config.robot.version,
    }
    if config.robot.description is not None:
        robot_doc["description"] = config.robot.description
    if config.robot.design_ref is not None:
        robot_doc["design_ref"] = config.robot.design_ref

    comps_doc: list[dict[str, object]] = []
    for comp in config.components:
        entry: dict[str, object] = {
            "id": comp.id.value,
            "category": comp.category.value,
            "model": comp.model,
        }
        if comp.driver is not None:
            entry["driver"] = comp.driver
        if comp.bind_to is not None:
            if comp.bind_to.joint is not None:
                entry["bind_to"] = {"joint": comp.bind_to.joint}
            elif comp.bind_to.mount is not None:
                entry["bind_to"] = {"mount": comp.bind_to.mount}
        if comp.calibration is not None:
            entry["calibration"] = {
                "zero_offset_rad": comp.calibration.zero_offset_rad,
                "direction": comp.calibration.direction,
                "trim_rad": comp.calibration.trim_rad,
            }
        if comp.depends_on:
            entry["depends_on"] = [dep.value for dep in comp.depends_on]
        if comp.settings:
            entry["settings"] = dict(comp.settings)
        comps_doc.append(entry)

    doc: dict[str, object] = {
        "schema_version": config.schema_version,
        "backend": config.backend,
        "physics_engine": config.physics_engine,
        "robot": robot_doc,
        "runtime": {
            "tick_rate_hz": config.runtime.tick_rate_hz,
            "log_level": config.runtime.log_level,
            "history_retention_days": config.runtime.history_retention_days,
        },
        "components": comps_doc,
    }
    return yaml.safe_dump(doc, sort_keys=False, allow_unicode=False)
