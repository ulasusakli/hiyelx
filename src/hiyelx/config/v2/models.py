"""Pydantic models for HIYELX Robot configuration schema version 2."""

from __future__ import annotations

from math import isfinite
from typing import Annotated, Final, Literal, Self, cast

from pydantic import (
    BaseModel,
    BeforeValidator,
    ConfigDict,
    Field,
    field_validator,
    model_validator,
)

from hiyelx.core.types import ComponentCategory
from hiyelx.resources import ResourceIdentity

SUPPORTED_ROBOT_SCHEMA_VERSION: Final = "2"

BackendMode = Literal["sim", "hardware"]
PhysicsEngine = Literal["kinematic", "mujoco", "pybullet"]


def _resource_identity(value: object) -> ResourceIdentity:
    if isinstance(value, ResourceIdentity):
        return value
    if not isinstance(value, str):
        msg = "component identity must be a string"
        raise ValueError(msg)
    return ResourceIdentity(value)


ConfiguredComponentIdentity = Annotated[
    ResourceIdentity,
    BeforeValidator(_resource_identity),
]


def _resource_dependencies(value: object) -> tuple[ResourceIdentity, ...]:
    if not isinstance(value, (list, tuple)):
        msg = "depends_on must be a list of component identities"
        raise ValueError(msg)
    dependencies = cast(list[object] | tuple[object, ...], value)
    return tuple(_resource_identity(dep) for dep in dependencies)


ConfiguredComponentDependencies = Annotated[
    tuple[ResourceIdentity, ...],
    BeforeValidator(_resource_dependencies),
]


class RobotMetadata(BaseModel):
    """Immutable metadata identifying the robotic system."""

    model_config = ConfigDict(
        extra="forbid",
        frozen=True,
        strict=True,
    )

    id: str
    name: str
    version: str = "0.1.0"
    description: str | None = None
    design_ref: str | None = None

    @field_validator("id", "name")
    @classmethod
    def _must_not_be_blank(cls, value: str) -> str:
        if not value.strip():
            msg = "field must not be blank"
            raise ValueError(msg)
        return value

    @field_validator("design_ref")
    @classmethod
    def _design_ref_not_blank(cls, value: str | None) -> str | None:
        if value is not None and not value.strip():
            msg = "design_ref must not be blank when provided"
            raise ValueError(msg)
        return value


class RuntimeSettings(BaseModel):
    """Local runtime execution parameters."""

    model_config = ConfigDict(
        extra="forbid",
        frozen=True,
        strict=True,
    )

    tick_rate_hz: float = 100.0
    log_level: str = "INFO"
    history_retention_days: int = 7

    @field_validator("tick_rate_hz")
    @classmethod
    def _tick_rate_must_be_positive(cls, value: float) -> float:
        if value <= 0.0:
            msg = "tick_rate_hz must be positive"
            raise ValueError(msg)
        return value


def _component_category(value: object) -> ComponentCategory:
    if isinstance(value, ComponentCategory):
        return value
    if isinstance(value, str):
        try:
            return ComponentCategory(value.lower().strip())
        except ValueError as error:
            msg = f"unknown component category {value!r}"
            raise ValueError(msg) from error
    msg = "category must be a string or ComponentCategory"
    raise ValueError(msg)


ConfiguredComponentCategory = Annotated[
    ComponentCategory,
    BeforeValidator(_component_category),
]


class ComponentBinding(BaseModel):
    """Binds a logical HIYELX component to one URDF joint or named mount frame."""

    model_config = ConfigDict(
        extra="forbid",
        frozen=True,
        strict=True,
    )

    joint: str | None = None
    mount: str | None = None

    @model_validator(mode="after")
    def _validate_exactly_one_target(self) -> Self:
        has_joint = self.joint is not None and bool(self.joint.strip())
        has_mount = self.mount is not None and bool(self.mount.strip())
        if has_joint == has_mount:
            msg = "bind_to must specify exactly one non-blank target: 'joint' or 'mount'"
            raise ValueError(msg)
        return self


class JointCalibration(BaseModel):
    """Per-physical-instance joint calibration (strictly separated from shared design.yaml)."""

    model_config = ConfigDict(
        extra="forbid",
        frozen=True,
        strict=True,
    )

    zero_offset_rad: float = 0.0
    direction: Literal[1, -1] = 1
    trim_rad: float = 0.0

    @field_validator("zero_offset_rad", "trim_rad")
    @classmethod
    def _finite_radians(cls, value: float) -> float:
        if not isfinite(value):
            msg = "calibration angle must be finite"
            raise ValueError(msg)
        return value

    def logical_to_hardware_rad(self, logical_rad: float) -> float:
        """Convert logical kinematic joint angle into physical hardware angle."""
        return (logical_rad * float(self.direction)) + self.zero_offset_rad + self.trim_rad

    def hardware_to_logical_rad(self, hardware_rad: float) -> float:
        """Convert measured physical hardware angle into logical kinematic joint angle."""
        return (hardware_rad - self.zero_offset_rad - self.trim_rad) * float(self.direction)


class ComponentDefinition(BaseModel):
    """Configuration definition for one robotic component."""

    model_config = ConfigDict(
        arbitrary_types_allowed=True,
        extra="forbid",
        frozen=True,
        strict=True,
    )

    id: ConfiguredComponentIdentity
    category: ConfiguredComponentCategory
    model: str
    driver: str | None = None
    settings: dict[str, object] = Field(default_factory=dict)
    depends_on: ConfiguredComponentDependencies = ()
    bind_to: ComponentBinding | None = None
    calibration: JointCalibration | None = None

    @field_validator("model")
    @classmethod
    def _model_must_not_be_empty(cls, value: str) -> str:
        if not value.strip():
            msg = "model name must not be empty"
            raise ValueError(msg)
        return value


class RobotConfig(BaseModel):
    """Validated HIYELX Robot configuration schema version 2."""

    model_config = ConfigDict(
        arbitrary_types_allowed=True,
        extra="forbid",
        frozen=True,
        strict=True,
    )

    schema_version: Literal["2"] = "2"
    backend: BackendMode = "sim"
    physics_engine: PhysicsEngine = "kinematic"
    robot: RobotMetadata
    runtime: RuntimeSettings = Field(default_factory=RuntimeSettings)
    components: list[ComponentDefinition]

    @model_validator(mode="after")
    def _validate_components(self) -> Self:
        identities: set[ResourceIdentity] = set()
        for comp in self.components:
            if comp.id in identities:
                msg = f"duplicate component identity {comp.id!s}"
                raise ValueError(msg)
            identities.add(comp.id)

        for comp in self.components:
            if comp.id in comp.depends_on:
                msg = f"component {comp.id!s} cannot depend on itself"
                raise ValueError(msg)
            for dep in comp.depends_on:
                if dep not in identities:
                    msg = f"component {comp.id!s} depends on unknown component {dep!s}"
                    raise ValueError(msg)

        return self
