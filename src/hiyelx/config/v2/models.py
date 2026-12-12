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

    @property
    def is_identity(self) -> bool:
        """Return True when calibration is a no-op (zero offset, +1 direction, zero trim)."""
        return (
            self.direction == 1
            and self.zero_offset_rad == 0.0
            and self.trim_rad == 0.0
        )

    def logical_to_hardware_rad(self, logical_rad: float) -> float:
        """Convert logical kinematic joint angle into physical hardware angle."""
        if not isfinite(logical_rad):
            msg = "logical_rad must be finite"
            raise ValueError(msg)
        return (logical_rad * float(self.direction)) + self.zero_offset_rad + self.trim_rad

    def hardware_to_logical_rad(self, hardware_rad: float) -> float:
        """Convert measured physical hardware angle into logical kinematic joint angle."""
        if not isfinite(hardware_rad):
            msg = "hardware_rad must be finite"
            raise ValueError(msg)
        return (hardware_rad - self.zero_offset_rad - self.trim_rad) * float(self.direction)

    def logical_to_hardware_velocity_rad_s(self, logical_vel_rad_s: float) -> float:
        """Convert logical joint velocity into physical actuator velocity."""
        if not isfinite(logical_vel_rad_s):
            msg = "logical_vel_rad_s must be finite"
            raise ValueError(msg)
        return logical_vel_rad_s * float(self.direction)

    def hardware_to_logical_velocity_rad_s(self, hardware_vel_rad_s: float) -> float:
        """Convert measured physical actuator velocity into logical joint velocity."""
        if not isfinite(hardware_vel_rad_s):
            msg = "hardware_vel_rad_s must be finite"
            raise ValueError(msg)
        return hardware_vel_rad_s * float(self.direction)

    def logical_to_hardware_torque_nm(self, logical_torque_nm: float) -> float:
        """Convert logical joint torque into physical actuator torque."""
        if not isfinite(logical_torque_nm):
            msg = "logical_torque_nm must be finite"
            raise ValueError(msg)
        return logical_torque_nm * float(self.direction)

    def hardware_to_logical_torque_nm(self, hardware_torque_nm: float) -> float:
        """Convert measured physical actuator torque into logical joint torque."""
        if not isfinite(hardware_torque_nm):
            msg = "hardware_torque_nm must be finite"
            raise ValueError(msg)
        return hardware_torque_nm * float(self.direction)

    def logical_limits_to_hardware_rad(
        self,
        lower_rad: float,
        upper_rad: float,
    ) -> tuple[float, float]:
        """Map logical joint bounds ``[lower_rad, upper_rad]`` into sorted hardware bounds."""
        hw_a = self.logical_to_hardware_rad(lower_rad)
        hw_b = self.logical_to_hardware_rad(upper_rad)
        return (min(hw_a, hw_b), max(hw_a, hw_b))

    def hardware_limits_to_logical_rad(
        self,
        min_hw_rad: float,
        max_hw_rad: float,
    ) -> tuple[float, float]:
        """Map hardware actuator bounds ``[min_hw_rad, max_hw_rad]`` into sorted logical bounds."""
        log_a = self.hardware_to_logical_rad(min_hw_rad)
        log_b = self.hardware_to_logical_rad(max_hw_rad)
        return (min(log_a, log_b), max(log_a, log_b))


class FrameTranslationMm(BaseModel):
    """Right-handed 3D translation relative to the parent frame, in millimeters."""

    model_config = ConfigDict(
        extra="forbid",
        frozen=True,
    )

    x: float = 0.0
    y: float = 0.0
    z: float = 0.0

    @field_validator("x", "y", "z")
    @classmethod
    def _finite_mm(cls, value: float) -> float:
        if not isfinite(value):
            msg = "frame translation coordinate must be finite"
            raise ValueError(msg)
        return float(value)


class FrameOrientationVectorDegrees(BaseModel):
    """Orientation vector (x, y, z) plus roll theta (th) in degrees."""

    model_config = ConfigDict(
        extra="forbid",
        frozen=True,
    )

    x: float = 0.0
    y: float = 0.0
    z: float = 1.0
    th: float = 0.0

    @field_validator("x", "y", "z", "th")
    @classmethod
    def _finite_value(cls, value: float) -> float:
        if not isfinite(value):
            msg = "frame orientation component must be finite"
            raise ValueError(msg)
        return float(value)

    @model_validator(mode="after")
    def _non_zero_vector(self) -> Self:
        if self.x == 0.0 and self.y == 0.0 and self.z == 0.0:
            msg = "orientation vector (x, y, z) must be non-zero"
            raise ValueError(msg)
        return self


class FrameOrientation(BaseModel):
    """Tagged orientation representation (default Viam-style ov_degrees)."""

    model_config = ConfigDict(
        extra="forbid",
        frozen=True,
    )

    type: Literal["ov_degrees"] = "ov_degrees"
    value: FrameOrientationVectorDegrees = Field(default_factory=FrameOrientationVectorDegrees)


class FrameGeometryMm(BaseModel):
    """Optional collision volume attached to a component frame, in millimeters."""

    model_config = ConfigDict(
        extra="forbid",
        frozen=True,
        populate_by_name=True,
    )

    type: Literal["box", "sphere", "capsule"] = "box"
    x: float | None = None
    y: float | None = None
    z: float | None = None
    r: float | None = None
    length_mm: float | None = Field(default=None, alias="l")

    @model_validator(mode="after")
    def _validate_dimensions(self) -> Self:
        if self.type == "box":
            for dim_name, dim_val in (("x", self.x), ("y", self.y), ("z", self.z)):
                if dim_val is None or not isfinite(dim_val) or dim_val <= 0.0:
                    msg = f"box geometry requires positive finite {dim_name!r} in mm"
                    raise ValueError(msg)
        elif self.type == "sphere":
            if self.r is None or not isfinite(self.r) or self.r <= 0.0:
                msg = "sphere geometry requires positive finite radius 'r' in mm"
                raise ValueError(msg)
        elif self.type == "capsule":
            if self.r is None or not isfinite(self.r) or self.r <= 0.0:
                msg = "capsule geometry requires positive finite radius 'r' in mm"
                raise ValueError(msg)
            if self.length_mm is None or not isfinite(self.length_mm) or self.length_mm <= 0.0:
                msg = "capsule geometry requires positive finite length 'l' in mm"
                raise ValueError(msg)
        return self


class ComponentFrame(BaseModel):
    """Right-handed coordinate frame placing a component relative to world or another component."""

    model_config = ConfigDict(
        extra="forbid",
        frozen=True,
    )

    parent: str = "world"
    translation: FrameTranslationMm = Field(default_factory=FrameTranslationMm)
    orientation: FrameOrientation = Field(default_factory=FrameOrientation)
    geometry: FrameGeometryMm | None = None

    @field_validator("parent")
    @classmethod
    def _parent_not_blank(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            msg = "frame parent must not be blank"
            raise ValueError(msg)
        return cleaned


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
    frame: ComponentFrame | None = None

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
        id_strings: set[str] = set()
        bound_joints: set[str] = set()
        frame_parents: dict[str, str] = {}
        for comp in self.components:
            if comp.id in identities:
                msg = f"duplicate component identity {comp.id!s}"
                raise ValueError(msg)
            identities.add(comp.id)
            id_strings.add(str(comp.id))
            if comp.bind_to is not None and comp.bind_to.joint is not None:
                joint_key = comp.bind_to.joint.strip()
                if joint_key in bound_joints:
                    msg = f"multiple components bind to the same URDF joint {joint_key!r}"
                    raise ValueError(msg)
                bound_joints.add(joint_key)

        for comp in self.components:
            if comp.id in comp.depends_on:
                msg = f"component {comp.id!s} cannot depend on itself"
                raise ValueError(msg)
            for dep in comp.depends_on:
                if dep not in identities:
                    msg = f"component {comp.id!s} depends on unknown component {dep!s}"
                    raise ValueError(msg)
            if comp.frame is not None:
                parent = comp.frame.parent
                comp_key = str(comp.id)
                if parent == comp_key:
                    msg = f"component {comp_key!r} frame parent cannot reference itself"
                    raise ValueError(msg)
                if parent != "world" and parent not in id_strings:
                    msg = (
                        f"component {comp_key!r} frame parent {parent!r} "
                        "must be 'world' or an existing component id"
                    )
                    raise ValueError(msg)
                frame_parents[comp_key] = parent

        for start in frame_parents:
            visited: set[str] = {start}
            cursor = frame_parents.get(start)
            while cursor is not None and cursor != "world":
                if cursor in visited:
                    msg = f"frame parent cycle detected involving component {cursor!r}"
                    raise ValueError(msg)
                visited.add(cursor)
                cursor = frame_parents.get(cursor)

        return self
