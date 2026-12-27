"""Strict Pydantic v2 schema for HIYELX ``design.yaml`` (Single Source of Truth with URDF).

``model.urdf`` is the authoritative kinematic and visual geometry tree;
``design.yaml`` stores HIYELX-specific metadata, visibility/workspace scoping,
``kinematic_groups``, named ``mounts``, safe primitive ``collision_overrides``,
and recommended ``default_bindings`` — never duplicating URDF links/joints or
per-robot physical calibration.
"""

from __future__ import annotations

import re
from math import isfinite
from pathlib import PurePosixPath
from typing import Final, Literal, Self

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

SUPPORTED_DESIGN_SCHEMA_VERSION: Final = "1.0"

DesignArchetype = Literal[
    "arm",
    "bimanual",
    "amr_diff",
    "amr_skid",
    "mobile_manipulator",
    "gimbal",
    "custom",
]

AssetVisibility = Literal["local", "workspace", "community"]

CollisionPrimitiveShape = Literal["box", "cylinder", "capsule", "sphere"]

_SLUG_RE = re.compile(r"^[a-z0-9][a-z0-9._-]{1,63}$")
_SEMVER_RE = re.compile(r"^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[a-zA-Z0-9.]+)?$")


def _validate_safe_rel_posix(value: str, label: str) -> str:
    cleaned = value.strip()
    if not cleaned or "\\" in cleaned or cleaned.startswith("/"):
        msg = f"{label} {value!r} must be a relative POSIX path"
        raise ValueError(msg)
    pure = PurePosixPath(cleaned)
    if pure.is_absolute() or any(part in {"", ".", ".."} for part in pure.parts):
        msg = f"{label} {value!r} must not contain traversal segments"
        raise ValueError(msg)
    return cleaned


class KinematicGroupSpec(BaseModel):
    """Named control group referencing ordered joints in ``model.urdf``."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    joints: tuple[str, ...]
    end_effector_link: str | None = None
    role: Literal["manipulator", "gripper", "mobile_base", "gimbal", "custom"] = "manipulator"

    @field_validator("joints")
    @classmethod
    def _non_empty_unique_joints(cls, value: tuple[str, ...]) -> tuple[str, ...]:
        if not value:
            msg = "kinematic group must declare at least one joint"
            raise ValueError(msg)
        if len(set(value)) != len(value):
            msg = "kinematic group must not contain duplicate joint names"
            raise ValueError(msg)
        if any(not j.strip() for j in value):
            msg = "joint names in kinematic group must not be blank"
            raise ValueError(msg)
        return value


class MountFrameSpec(BaseModel):
    """Named attachment point on a URDF link for cameras, LiDAR, IMU, or tools."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    name: str
    parent_link: str
    origin_xyz: tuple[float, float, float] = (0.0, 0.0, 0.0)
    origin_rpy: tuple[float, float, float] = (0.0, 0.0, 0.0)
    accepted_categories: tuple[str, ...] = ("vision", "spatial", "feedback", "actuator")

    @field_validator("name", "parent_link")
    @classmethod
    def _non_blank(cls, value: str) -> str:
        if not value.strip():
            msg = "mount name and parent_link must not be blank"
            raise ValueError(msg)
        return value.strip()

    @field_validator("origin_xyz", "origin_rpy")
    @classmethod
    def _finite_vec3(
        cls, value: tuple[float, float, float]
    ) -> tuple[float, float, float]:
        if not all(isfinite(v) for v in value):
            msg = "mount origin vectors must contain finite floats"
            raise ValueError(msg)
        return value


class CollisionPrimitiveOverride(BaseModel):
    """Explicit convex primitive collision override replacing concave CAD STL meshes."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    shape: CollisionPrimitiveShape = "capsule"
    origin_xyz: tuple[float, float, float] = (0.0, 0.0, 0.0)
    origin_rpy: tuple[float, float, float] = (0.0, 0.0, 0.0)
    size_xyz: tuple[float, float, float] = (0.05, 0.05, 0.08)
    radius_m: float = 0.025
    length_m: float = 0.08

    @field_validator("radius_m", "length_m")
    @classmethod
    def _positive_dim(cls, value: float) -> float:
        if not isfinite(value) or value <= 0.0:
            msg = "collision primitive dimensions must be positive and finite"
            raise ValueError(msg)
        return value

    @field_validator("size_xyz")
    @classmethod
    def _positive_size_xyz(
        cls, value: tuple[float, float, float]
    ) -> tuple[float, float, float]:
        if any(not isfinite(v) or v <= 0.0 for v in value):
            msg = "collision box size_xyz values must be positive and finite"
            raise ValueError(msg)
        return value


class RobotDesignManifest(BaseModel):
    """Validated ``design.yaml`` metadata companion to ``model.urdf``."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    schema_version: Literal["1.0"] = "1.0"
    kind: Literal["robot_design"] = "robot_design"
    id: str
    name: str
    version: str = "1.0.0"
    archetype: DesignArchetype = "arm"
    visibility: AssetVisibility = "local"
    owner_workspace_id: str | None = None
    allowed_locations: tuple[str, ...] = ()
    author: str = "local"
    license: str = "Apache-2.0"
    forked_from: str | None = None
    description: str = ""
    tags: tuple[str, ...] = ()
    urdf: str = "model.urdf"
    physics_profile: str | None = None
    thumbnail: str | None = None
    floating_base: bool = False
    kinematic_groups: dict[str, KinematicGroupSpec] = Field(default_factory=dict)
    mounts: tuple[MountFrameSpec, ...] = ()
    collision_overrides: dict[str, CollisionPrimitiveOverride] = Field(default_factory=dict)
    default_bindings: dict[str, str] = Field(default_factory=dict)

    @field_validator("id")
    @classmethod
    def _validate_id(cls, value: str) -> str:
        cleaned = value.strip().lower()
        if _SLUG_RE.fullmatch(cleaned) is None:
            msg = f"invalid design id {value!r}; expected lowercase slug (2..64 chars)"
            raise ValueError(msg)
        return cleaned

    @field_validator("name", "author", "license")
    @classmethod
    def _must_not_be_blank(cls, value: str) -> str:
        if not value.strip():
            msg = "field must not be blank"
            raise ValueError(msg)
        return value.strip()

    @field_validator("version")
    @classmethod
    def _validate_version(cls, value: str) -> str:
        if _SEMVER_RE.fullmatch(value.strip()) is None:
            msg = f"invalid semantic version {value!r}"
            raise ValueError(msg)
        return value.strip()

    @field_validator("urdf")
    @classmethod
    def _validate_urdf_path(cls, value: str) -> str:
        return _validate_safe_rel_posix(value, "urdf")

    @field_validator("physics_profile")
    @classmethod
    def _validate_physics_profile_path(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return _validate_safe_rel_posix(value, "physics_profile")

    @field_validator("thumbnail")
    @classmethod
    def _validate_thumb_path(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return _validate_safe_rel_posix(value, "thumbnail")

    @model_validator(mode="after")
    def _validate_visibility_scope(self) -> Self:
        if self.visibility == "workspace" and (
            self.owner_workspace_id is None or not self.owner_workspace_id.strip()
        ):
            msg = "visibility='workspace' requires non-blank owner_workspace_id"
            raise ValueError(msg)
        mount_names = [m.name for m in self.mounts]
        if len(set(mount_names)) != len(mount_names):
            msg = "duplicate mount names are not allowed in design.yaml"
            raise ValueError(msg)
        return self

    @property
    def publisher_slug(self) -> str:
        """Normalized lowercase publisher handle (e.g. ``hiyelx``) used in community refs."""
        cleaned = re.sub(r"[^a-z0-9._-]+", "-", self.author.strip().lower()).strip("-._")
        return cleaned or "community"

    @property
    def qualified_ref(self) -> str:
        """Canonical scoped reference such as ``community/hiyelx/so101-arm@1.0.0``."""
        if self.visibility == "workspace" and self.owner_workspace_id:
            return f"workspace/{self.owner_workspace_id}/{self.id}@{self.version}"
        if self.visibility == "community":
            return f"community/{self.publisher_slug}/{self.id}@{self.version}"
        return f"{self.visibility}/{self.id}@{self.version}"
