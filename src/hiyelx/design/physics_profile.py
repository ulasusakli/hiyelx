"""Strict Pydantic v2 schema for HIYELX ``physics_profile.yaml`` Sim-to-Real dynamics.

Defines vendor-neutral actuator dynamics (damping, armature, dry friction, stall torque,
linear torque-speed derating, gearbox backlash, bandwidth lag), communication bus latency
(TX/RX delay + jitter), contact/grasp friction & compliance, and sensor noise/quantization.
Zero third-party physics SDK types live in this module.
"""

from __future__ import annotations

from math import isfinite
from pathlib import Path
from typing import Final, Literal, Self

import yaml
from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator, model_validator

SUPPORTED_PHYSICS_PROFILE_SCHEMA_VERSION: Final = "1.0"

CalibrationSourceKind = Literal["analytical", "datasheet", "sysid_measured"]


class PhysicsProfileError(Exception):
    """Raised when ``physics_profile.yaml`` cannot be parsed or fails validation."""


def _check_finite_non_negative(value: float, label: str) -> float:
    if not isfinite(value) or value < 0.0:
        msg = f"{label} must be finite and >= 0.0"
        raise ValueError(msg)
    return value


def _check_optional_positive(value: float | None, label: str) -> float | None:
    if value is None:
        return None
    if not isfinite(value) or value <= 0.0:
        msg = f"{label} must be finite and > 0.0"
        raise ValueError(msg)
    return value


def _check_optional_non_negative(value: float | None, label: str) -> float | None:
    if value is None:
        return None
    return _check_finite_non_negative(value, label)


class ActuatorDynamicsProfile(BaseModel):
    """Per-joint or default physical actuator parameters in SI units."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    damping_nm_s_rad: float | None = None
    armature_kg_m2: float | None = None
    frictionloss_nm: float | None = None
    stall_torque_nm: float | None = None
    no_load_speed_rad_s: float | None = None
    backlash_rad: float = 0.0
    torque_bandwidth_hz: float | None = None
    kp_override: float | None = None
    kd_override: float | None = None

    @field_validator("damping_nm_s_rad", "armature_kg_m2", "frictionloss_nm")
    @classmethod
    def _non_neg_optional(cls, value: float | None) -> float | None:
        return _check_optional_non_negative(value, "actuator inertia/damping/friction")

    @field_validator(
        "stall_torque_nm",
        "no_load_speed_rad_s",
        "torque_bandwidth_hz",
        "kp_override",
        "kd_override",
    )
    @classmethod
    def _pos_optional(cls, value: float | None) -> float | None:
        return _check_optional_positive(value, "actuator limit/gain")

    @field_validator("backlash_rad")
    @classmethod
    def _valid_backlash(cls, value: float) -> float:
        _check_finite_non_negative(value, "backlash_rad")
        if value > 0.5:
            msg = "backlash_rad must be <= 0.5 rad"
            raise ValueError(msg)
        return value

    def merged_with(self, override: ActuatorDynamicsProfile) -> ActuatorDynamicsProfile:
        """Return a new profile where non-None/explicit fields in ``override`` take precedence."""
        override_fields = override.model_fields_set
        return ActuatorDynamicsProfile(
            damping_nm_s_rad=(
                override.damping_nm_s_rad
                if "damping_nm_s_rad" in override_fields and override.damping_nm_s_rad is not None
                else self.damping_nm_s_rad
            ),
            armature_kg_m2=(
                override.armature_kg_m2
                if "armature_kg_m2" in override_fields and override.armature_kg_m2 is not None
                else self.armature_kg_m2
            ),
            frictionloss_nm=(
                override.frictionloss_nm
                if "frictionloss_nm" in override_fields and override.frictionloss_nm is not None
                else self.frictionloss_nm
            ),
            stall_torque_nm=(
                override.stall_torque_nm
                if "stall_torque_nm" in override_fields and override.stall_torque_nm is not None
                else self.stall_torque_nm
            ),
            no_load_speed_rad_s=(
                override.no_load_speed_rad_s
                if "no_load_speed_rad_s" in override_fields
                and override.no_load_speed_rad_s is not None
                else self.no_load_speed_rad_s
            ),
            backlash_rad=(
                override.backlash_rad if "backlash_rad" in override_fields else self.backlash_rad
            ),
            torque_bandwidth_hz=(
                override.torque_bandwidth_hz
                if "torque_bandwidth_hz" in override_fields
                and override.torque_bandwidth_hz is not None
                else self.torque_bandwidth_hz
            ),
            kp_override=(
                override.kp_override
                if "kp_override" in override_fields and override.kp_override is not None
                else self.kp_override
            ),
            kd_override=(
                override.kd_override
                if "kd_override" in override_fields and override.kd_override is not None
                else self.kd_override
            ),
        )


class BusLatencyProfile(BaseModel):
    """Deterministic fieldbus / serial command (TX) and telemetry (RX) latency profile."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    tx_latency_ms: float = 0.0
    rx_latency_ms: float = 0.0
    jitter_ms: float = 0.0
    seed: int = 42

    @field_validator("tx_latency_ms", "rx_latency_ms", "jitter_ms")
    @classmethod
    def _valid_ms(cls, value: float) -> float:
        _check_finite_non_negative(value, "latency_ms")
        if value > 500.0:
            msg = "latency/jitter must be <= 500.0 ms"
            raise ValueError(msg)
        return value


class ContactProfile(BaseModel):
    """Grasp pad friction and compliant contact solver parameters."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    grasp_friction: tuple[float, float, float] = (1.8, 0.03, 0.008)
    solref: tuple[float, float] = (0.008, 1.0)
    solimp: tuple[float, float, float] = (0.95, 0.99, 0.001)
    floor_friction: float | None = None

    @field_validator("grasp_friction")
    @classmethod
    def _valid_grasp_friction(
        cls, value: tuple[float, float, float]
    ) -> tuple[float, float, float]:
        if any(not isfinite(v) or v <= 0.0 for v in value):
            msg = "grasp_friction components must be positive and finite"
            raise ValueError(msg)
        return value

    @field_validator("solref")
    @classmethod
    def _valid_solref(cls, value: tuple[float, float]) -> tuple[float, float]:
        if any(not isfinite(v) or v <= 0.0 for v in value):
            msg = "solref components must be positive and finite"
            raise ValueError(msg)
        return value

    @field_validator("solimp")
    @classmethod
    def _valid_solimp(cls, value: tuple[float, float, float]) -> tuple[float, float, float]:
        dmin, dmax, width = value
        if not all(isfinite(v) for v in value):
            msg = "solimp values must be finite"
            raise ValueError(msg)
        if not (0.0 < dmin <= dmax <= 1.0) or width <= 0.0:
            msg = "solimp must satisfy 0 < dmin <= dmax <= 1 and width > 0"
            raise ValueError(msg)
        return value

    @field_validator("floor_friction")
    @classmethod
    def _valid_floor_friction(cls, value: float | None) -> float | None:
        return _check_optional_positive(value, "floor_friction")


class SensorNoiseProfile(BaseModel):
    """Encoder quantization and stochastic sensor noise standard deviations."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    enabled: bool = False
    seed: int = 42
    joint_position_std_rad: float = 0.0
    joint_velocity_std_rad_s: float = 0.0
    encoder_resolution_rad: float = 0.0
    imu_accel_std_m_s2: float = 0.015
    imu_gyro_std_rad_s: float = 0.002
    wrist_force_std_n: float = 0.02
    wrist_torque_std_nm: float = 0.005
    range_std_m: float = 0.003

    @field_validator(
        "joint_position_std_rad",
        "joint_velocity_std_rad_s",
        "encoder_resolution_rad",
        "imu_accel_std_m_s2",
        "imu_gyro_std_rad_s",
        "wrist_force_std_n",
        "wrist_torque_std_nm",
        "range_std_m",
    )
    @classmethod
    def _valid_non_neg(cls, value: float) -> float:
        return _check_finite_non_negative(value, "sensor noise/resolution")


class CalibrationProvenance(BaseModel):
    """Traceability metadata recording how a ``physics_profile.yaml`` was obtained."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    source: CalibrationSourceKind = "datasheet"
    measured_rmse_deg: float | None = None
    notes: str = ""

    @field_validator("measured_rmse_deg")
    @classmethod
    def _valid_rmse(cls, value: float | None) -> float | None:
        return _check_optional_non_negative(value, "measured_rmse_deg")


class PhysicsProfile(BaseModel):
    """Validated ``physics_profile.yaml`` Sim-to-Real companion for a ``RobotDesign``."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    schema_version: Literal["1.0"] = SUPPORTED_PHYSICS_PROFILE_SCHEMA_VERSION
    kind: Literal["physics_profile"] = "physics_profile"
    name: str = "default-physics-profile"
    default_actuator: ActuatorDynamicsProfile = Field(default_factory=ActuatorDynamicsProfile)
    joints: dict[str, ActuatorDynamicsProfile] = Field(default_factory=dict)
    bus: BusLatencyProfile = Field(default_factory=BusLatencyProfile)
    contact: ContactProfile = Field(default_factory=ContactProfile)
    sensor_noise: SensorNoiseProfile = Field(default_factory=SensorNoiseProfile)
    provenance: CalibrationProvenance = Field(default_factory=CalibrationProvenance)

    @field_validator("name")
    @classmethod
    def _non_blank_name(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            msg = "physics profile name must not be blank"
            raise ValueError(msg)
        return cleaned

    @model_validator(mode="after")
    def _validate_joint_keys(self) -> Self:
        for joint_name in self.joints:
            if not joint_name.strip():
                msg = "joint override key in physics_profile must not be blank"
                raise ValueError(msg)
        return self

    def for_joint(
        self,
        joint_name: str,
        *,
        component_id: str | None = None,
    ) -> ActuatorDynamicsProfile:
        """Resolve effective actuator dynamics for one joint or component ID."""
        override = self.joints.get(joint_name)
        if override is None and component_id is not None:
            override = self.joints.get(component_id)
        if override is None:
            return self.default_actuator
        return self.default_actuator.merged_with(override)


def load_physics_profile_from_str(source: str) -> PhysicsProfile:
    """Parse and validate a ``physics_profile.yaml`` YAML/JSON string fail-closed."""
    try:
        raw: object = yaml.safe_load(source)
    except yaml.YAMLError as err:
        raise PhysicsProfileError(f"failed to parse physics_profile.yaml: {err}") from err
    if not isinstance(raw, dict):
        raise PhysicsProfileError("physics_profile.yaml root must be a YAML mapping")
    try:
        return PhysicsProfile.model_validate(raw)
    except ValidationError as err:
        raise PhysicsProfileError(f"invalid physics_profile.yaml: {err}") from err


def load_physics_profile(path: str | Path) -> PhysicsProfile:
    """Load and validate a ``physics_profile.yaml`` file from disk."""
    profile_path = Path(path)
    if not profile_path.is_file():
        raise PhysicsProfileError(f"physics profile file not found: {profile_path}")
    try:
        content = profile_path.read_text(encoding="utf-8")
    except OSError as err:
        raise PhysicsProfileError(f"unable to read {profile_path}: {err}") from err
    return load_physics_profile_from_str(content)


def dump_physics_profile_yaml(profile: PhysicsProfile) -> str:
    """Serialize a validated ``PhysicsProfile`` to canonical YAML."""
    payload = profile.model_dump(mode="json", exclude_none=True)
    return str(yaml.safe_dump(payload, sort_keys=False, allow_unicode=True))
