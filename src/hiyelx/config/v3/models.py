"""Pydantic v2 models for HIYELX Multi-Part Fleet & Machine configuration schema v3.

Schema v3 extends HIYELX's local-first ``hiyelx.yaml`` contract with:
- Workspace / 3-level nested Location / Machine topology metadata
- Multi-Part execution boundaries (``main``, ``sub_part``, ``remote_part``)
- Reusable Fragment attachments (variables, prefix, overrides, disabled)
- Staged rollout policies & Maintenance Windows
- Zero-Touch provisioning defaults (``hiyelx-defaults.json``)

Every local ``main`` or ``sub_part`` compiles deterministically down to a
validated schema-v2 :class:`~hiyelx.config.v2.RobotConfig` so the existing
local runtime executes completely offline with zero cloud dependencies.
"""

from __future__ import annotations

import re
from collections.abc import Mapping
from typing import Final, Literal, Self, cast

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from hiyelx.config.v2.models import (
    BackendMode,
    ComponentDefinition,
    PhysicsEngine,
    RobotConfig,
    RobotMetadata,
    RuntimeSettings,
)
from hiyelx.resources import ResourceIdentity

SUPPORTED_MACHINE_SCHEMA_VERSION: Final = "3"
MAX_LOCATION_DEPTH: Final = 3

PartRole = Literal["main", "sub_part", "remote_part"]
RemoteAccessMode = Literal["read_only", "read_write"]
WeekdayCode = Literal["mon", "tue", "wed", "thu", "fri", "sat", "sun"]
ModuleSource = Literal["builtin", "local", "registry"]
TriggerEvent = Literal[
    "sensor_threshold",
    "safe_stop_triggered",
    "part_offline",
    "fault_code",
    "motion_completed",
]
TriggerOperator = Literal["gt", "gte", "lt", "lte", "eq"]
TriggerAction = Literal["safe_stop", "log_history", "run_job", "webhook"]
JobScheduleType = Literal["interval", "cron", "on_startup", "manual"]
JobTaskKind = Literal[
    "motion_sequence",
    "calibration",
    "data_capture",
    "preflight_check",
    "custom_script",
]
_HHMM_RE: Final = re.compile(r"^(?:[01]\d|2[0-3]):[0-5]\d$")
_VAR_TOKEN_RE: Final = re.compile(r"\$\{([a-zA-Z_][a-zA-Z0-9_]*)\}")


def _coerce_list_to_tuple(value: object) -> object:
    if isinstance(value, list):
        return tuple(cast(list[object], value))
    return value


class TopologySpec(BaseModel):
    """Logical placement of a machine inside Workspace -> Location (1..3) -> Machine."""

    model_config = ConfigDict(extra="forbid", frozen=True, strict=True)

    workspace: str
    location_path: tuple[str, ...]
    machine_id: str
    machine_name: str

    @field_validator("workspace", "machine_id", "machine_name")
    @classmethod
    def _non_blank(cls, value: str) -> str:
        if not value.strip():
            msg = "topology field must not be blank"
            raise ValueError(msg)
        return value

    @field_validator("location_path", mode="before")
    @classmethod
    def _coerce_location_path(cls, value: object) -> tuple[str, ...]:
        if isinstance(value, (list, tuple)):
            raw_items = cast(list[object] | tuple[object, ...], value)
            segments: list[str] = []
            for item in raw_items:
                if not isinstance(item, str) or not item.strip():
                    msg = "location_path entries must be non-blank strings"
                    raise ValueError(msg)
                segments.append(item.strip())
            if not (1 <= len(segments) <= MAX_LOCATION_DEPTH):
                msg = f"location_path must have between 1 and {MAX_LOCATION_DEPTH} levels"
                raise ValueError(msg)
            return tuple(segments)
        msg = "location_path must be a list of 1 to 3 location names"
        raise ValueError(msg)


class MaintenanceWindow(BaseModel):
    """Allowed OTA / rollout maintenance window assigned at Location or Machine scope."""

    model_config = ConfigDict(extra="forbid", frozen=True, strict=True)

    timezone: str = "UTC"
    weekdays: tuple[WeekdayCode, ...] = ("sat", "sun")
    start_time: str = "02:00"
    duration_minutes: int = 120

    @field_validator("weekdays", mode="before")
    @classmethod
    def _coerce_weekdays(cls, value: object) -> object:
        return _coerce_list_to_tuple(value)

    @field_validator("timezone")
    @classmethod
    def _tz_non_blank(cls, value: str) -> str:
        if not value.strip():
            msg = "timezone must not be blank"
            raise ValueError(msg)
        return value

    @field_validator("start_time")
    @classmethod
    def _valid_hhmm(cls, value: str) -> str:
        if not _HHMM_RE.match(value):
            msg = "start_time must follow HH:MM (24-hour) format"
            raise ValueError(msg)
        return value

    @field_validator("duration_minutes")
    @classmethod
    def _valid_duration(cls, value: int) -> int:
        if value <= 0 or value > 1440:
            msg = "duration_minutes must be within (0, 1440]"
            raise ValueError(msg)
        return value


class DeploymentPolicy(BaseModel):
    """Staged rollout policy controlling tag promotion and safety gates."""

    model_config = ConfigDict(extra="forbid", frozen=True, strict=True)

    rollout_tag: str = "stable"
    maintenance_window: MaintenanceWindow = Field(default_factory=MaintenanceWindow)
    require_preflight_pass: bool = True
    auto_rollback_on_safe_stop: bool = True

    @field_validator("rollout_tag")
    @classmethod
    def _valid_rollout_tag(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            msg = "rollout_tag must not be blank"
            raise ValueError(msg)
        if cleaned in {"dev", "staging", "stable"} or cleaned.startswith("pin:"):
            return cleaned
        msg = "rollout_tag must be 'dev', 'staging', 'stable', or 'pin:<version>'"
        raise ValueError(msg)


class FragmentAttachment(BaseModel):
    """Reference attaching a reusable Fragment to a Part with variables and overrides."""

    model_config = ConfigDict(extra="forbid", frozen=True, strict=True)

    ref: str
    tag: str = "stable"
    prefix: str | None = None
    disabled: bool = False
    variables: dict[str, str | int | float | bool] = Field(default_factory=dict)
    overrides: dict[str, dict[str, object]] = Field(default_factory=dict)

    @field_validator("ref", "tag")
    @classmethod
    def _non_blank(cls, value: str) -> str:
        if not value.strip():
            msg = "fragment reference and tag must not be blank"
            raise ValueError(msg)
        return value.strip()


class ServiceDefinition(BaseModel):
    """Runtime service attached to a Part (e.g., Motion, Vision, Data Capture)."""

    model_config = ConfigDict(extra="forbid", frozen=True, strict=True)

    id: str
    type: str
    model: str = "builtin"
    enabled: bool = True
    depends_on: tuple[str, ...] = ()
    settings: dict[str, object] = Field(default_factory=dict)

    @field_validator("depends_on", mode="before")
    @classmethod
    def _coerce_deps(cls, value: object) -> object:
        return _coerce_list_to_tuple(value)

    @field_validator("id", "type", "model")
    @classmethod
    def _non_blank(cls, value: str) -> str:
        if not value.strip():
            msg = "service id, type, and model must not be blank"
            raise ValueError(msg)
        return value.strip()


class ModuleDefinition(BaseModel):
    """Driver, software package, or AI model module loaded by a Part."""

    model_config = ConfigDict(extra="forbid", frozen=True, strict=True)

    id: str
    source: ModuleSource = "builtin"
    package: str
    version: str = "1.0.0"
    entrypoint: str | None = None
    enabled: bool = True

    @field_validator("id", "package", "version")
    @classmethod
    def _non_blank(cls, value: str) -> str:
        if not value.strip():
            msg = "module id, package, and version must not be blank"
            raise ValueError(msg)
        return value.strip()


class TriggerDefinition(BaseModel):
    """Local-first event or safety threshold trigger attached to a Part."""

    model_config = ConfigDict(extra="forbid", frozen=True, strict=True)

    id: str
    event: TriggerEvent
    action: TriggerAction
    enabled: bool = True
    source_component: str | None = None
    metric: str | None = None
    operator: TriggerOperator | None = None
    threshold: float | None = None
    action_target: str | None = None
    cooldown_seconds: float = 5.0

    @field_validator("id")
    @classmethod
    def _id_non_blank(cls, value: str) -> str:
        if not value.strip():
            msg = "trigger id must not be blank"
            raise ValueError(msg)
        return value.strip()

    @field_validator("cooldown_seconds")
    @classmethod
    def _non_negative_cooldown(cls, value: float) -> float:
        if value < 0.0:
            msg = "cooldown_seconds must be non-negative"
            raise ValueError(msg)
        return value

    @model_validator(mode="after")
    def _validate_event_fields(self) -> Self:
        if self.event == "sensor_threshold":
            if not self.source_component or not self.metric:
                msg = (
                    f"sensor_threshold trigger {self.id!r} requires "
                    "source_component and metric"
                )
                raise ValueError(msg)
            if self.operator is None or self.threshold is None:
                msg = (
                    f"sensor_threshold trigger {self.id!r} requires "
                    "operator and threshold"
                )
                raise ValueError(msg)
        if self.action == "run_job" and (
            self.action_target is None or not self.action_target.strip()
        ):
            msg = f"run_job trigger {self.id!r} requires action_target job id"
            raise ValueError(msg)
        return self


class JobDefinition(BaseModel):
    """Scheduled or on-demand automation job executed on a Part."""

    model_config = ConfigDict(extra="forbid", frozen=True, strict=True)

    id: str
    schedule_type: JobScheduleType
    task_kind: JobTaskKind
    target: str
    enabled: bool = True
    interval_seconds: float | None = None
    cron: str | None = None
    timeout_seconds: float = 60.0
    require_preflight_pass: bool = True

    @field_validator("id", "target")
    @classmethod
    def _non_blank(cls, value: str) -> str:
        if not value.strip():
            msg = "job id and target must not be blank"
            raise ValueError(msg)
        return value.strip()

    @field_validator("timeout_seconds")
    @classmethod
    def _positive_timeout(cls, value: float) -> float:
        if value <= 0.0:
            msg = "timeout_seconds must be positive"
            raise ValueError(msg)
        return value

    @model_validator(mode="after")
    def _validate_schedule(self) -> Self:
        if self.schedule_type == "interval" and (
            self.interval_seconds is None or self.interval_seconds <= 0.0
        ):
            msg = f"interval job {self.id!r} must declare positive interval_seconds"
            raise ValueError(msg)
        if self.schedule_type == "cron":
            fields = (self.cron or "").split()
            if len(fields) != 5:
                msg = f"cron job {self.id!r} must declare a 5-field cron expression"
                raise ValueError(msg)
        return self


class PartRuntimeSettings(BaseModel):
    """Per-part local runtime execution parameters."""

    model_config = ConfigDict(extra="forbid", frozen=True, strict=True)

    tick_rate_hz: float = 50.0
    heartbeat_timeout_ms: int = 500
    log_level: str = "INFO"
    history_retention_days: int = 7

    @field_validator("tick_rate_hz")
    @classmethod
    def _positive_hz(cls, value: float) -> float:
        if value <= 0.0:
            msg = "tick_rate_hz must be positive"
            raise ValueError(msg)
        return value

    @field_validator("heartbeat_timeout_ms")
    @classmethod
    def _positive_heartbeat(cls, value: int) -> int:
        if value <= 0:
            msg = "heartbeat_timeout_ms must be positive"
            raise ValueError(msg)
        return value


class PartDefinition(BaseModel):
    """Single compute/runtime boundary inside a Multi-Part HIYELX Machine."""

    model_config = ConfigDict(
        arbitrary_types_allowed=True,
        extra="forbid",
        frozen=True,
        strict=True,
    )

    id: str
    role: PartRole
    parent_part: str | None = None
    host: str | None = None
    remote_machine: str | None = None
    access_mode: RemoteAccessMode = "read_only"
    prefix: str | None = None
    runtime: PartRuntimeSettings = Field(default_factory=PartRuntimeSettings)
    modules: tuple[ModuleDefinition, ...] = ()
    fragments: tuple[FragmentAttachment, ...] = ()
    components: tuple[ComponentDefinition, ...] = ()
    services: tuple[ServiceDefinition, ...] = ()
    triggers: tuple[TriggerDefinition, ...] = ()
    jobs: tuple[JobDefinition, ...] = ()

    @field_validator(
        "modules",
        "fragments",
        "components",
        "services",
        "triggers",
        "jobs",
        mode="before",
    )
    @classmethod
    def _coerce_tuples(cls, value: object) -> object:
        return _coerce_list_to_tuple(value)

    @field_validator("id")
    @classmethod
    def _id_non_blank(cls, value: str) -> str:
        if not value.strip():
            msg = "part id must not be blank"
            raise ValueError(msg)
        return value.strip()

    @model_validator(mode="after")
    def _validate_role_rules(self) -> Self:
        if self.role == "main" and self.parent_part is not None:
            msg = f"main part {self.id!r} cannot specify parent_part"
            raise ValueError(msg)
        if self.role == "sub_part" and (self.parent_part is None or not self.parent_part.strip()):
            msg = f"sub_part {self.id!r} must declare parent_part"
            raise ValueError(msg)
        if self.role == "remote_part" and (
            self.remote_machine is None or not self.remote_machine.strip()
        ):
            msg = f"remote_part {self.id!r} must declare remote_machine"
            raise ValueError(msg)
        return self


class FragmentDocument(BaseModel):
    """Reusable fleet Fragment definition compiled into target Parts."""

    model_config = ConfigDict(
        arbitrary_types_allowed=True,
        extra="forbid",
        frozen=True,
        strict=True,
    )

    ref: str
    revision: str = "rev-1"
    description: str | None = None
    components: tuple[ComponentDefinition, ...] = ()
    services: tuple[ServiceDefinition, ...] = ()

    @field_validator("components", "services", mode="before")
    @classmethod
    def _coerce_tuples(cls, value: object) -> object:
        return _coerce_list_to_tuple(value)


class MachineConfigV3(BaseModel):
    """Validated HIYELX Multi-Part Machine & Fleet configuration (schema v3)."""

    model_config = ConfigDict(
        arbitrary_types_allowed=True,
        extra="forbid",
        frozen=True,
        strict=True,
    )

    schema_version: Literal["3"] = "3"
    backend: BackendMode = "sim"
    physics_engine: PhysicsEngine = "kinematic"
    topology: TopologySpec
    deployment: DeploymentPolicy = Field(default_factory=DeploymentPolicy)
    parts: tuple[PartDefinition, ...]

    @field_validator("parts", mode="before")
    @classmethod
    def _coerce_parts(cls, value: object) -> object:
        return _coerce_list_to_tuple(value)

    @model_validator(mode="after")
    def _validate_topology_and_parts(self) -> Self:
        if not self.parts:
            msg = "machine config v3 must declare at least one part"
            raise ValueError(msg)

        part_map: dict[str, PartDefinition] = {}
        main_parts: list[str] = []
        for part in self.parts:
            if part.id in part_map:
                msg = f"duplicate part id {part.id!r}"
                raise ValueError(msg)
            part_map[part.id] = part
            if part.role == "main":
                main_parts.append(part.id)

        if len(main_parts) != 1:
            msg = (
                "machine config v3 must declare exactly one 'main' part "
                f"(found {len(main_parts)})"
            )
            raise ValueError(msg)

        for part in self.parts:
            if part.parent_part is not None:
                if part.parent_part == part.id:
                    msg = f"part {part.id!r} cannot be its own parent_part"
                    raise ValueError(msg)
                if part.parent_part not in part_map:
                    msg = f"part {part.id!r} references unknown parent_part {part.parent_part!r}"
                    raise ValueError(msg)
                # Walk parent chain to prevent cycles.
                visited = {part.id}
                cursor: str | None = part.parent_part
                while cursor is not None:
                    if cursor in visited:
                        msg = f"cyclic parent_part chain detected at {cursor!r}"
                        raise ValueError(msg)
                    visited.add(cursor)
                    cursor = part_map[cursor].parent_part

            # Validate inline component uniqueness within each part.
            seen_ids: set[ResourceIdentity] = set()
            for comp in part.components:
                if comp.id in seen_ids:
                    msg = f"part {part.id!r} has duplicate component id {comp.id!s}"
                    raise ValueError(msg)
                seen_ids.add(comp.id)
                if comp.id in comp.depends_on:
                    msg = f"component {comp.id!s} in part {part.id!r} cannot depend on itself"
                    raise ValueError(msg)

            for label, ids_iter in (
                ("module", [m.id for m in part.modules]),
                ("service", [s.id for s in part.services]),
                ("trigger", [t.id for t in part.triggers]),
                ("job", [j.id for j in part.jobs]),
            ):
                seen_block_ids: set[str] = set()
                for block_id in ids_iter:
                    if block_id in seen_block_ids:
                        msg = f"part {part.id!r} has duplicate {label} id {block_id!r}"
                        raise ValueError(msg)
                    seen_block_ids.add(block_id)

        return self

    def get_part(self, part_id: str | None = None) -> PartDefinition:
        """Return the named part, or the single ``main`` part when omitted."""
        if part_id is None:
            for part in self.parts:
                if part.role == "main":
                    return part
            msg = "no main part found"
            raise ValueError(msg)
        for part in self.parts:
            if part.id == part_id:
                return part
        msg = f"unknown part id {part_id!r}"
        raise KeyError(msg)


def _substitute_value(value: object, variables: Mapping[str, str | int | float | bool]) -> object:
    if isinstance(value, str):
        full_match = _VAR_TOKEN_RE.fullmatch(value)
        if full_match is not None:
            key = full_match.group(1)
            if key in variables:
                return variables[key]
            return value

        def _replace(match: re.Match[str]) -> str:
            key = match.group(1)
            return str(variables[key]) if key in variables else match.group(0)

        return _VAR_TOKEN_RE.sub(_replace, value)
    if isinstance(value, dict):
        raw_dict = cast(dict[object, object], value)
        return {k: _substitute_value(v, variables) for k, v in raw_dict.items()}
    if isinstance(value, list):
        raw_list = cast(list[object], value)
        return [_substitute_value(item, variables) for item in raw_list]
    return value


def compile_part_to_robot_config(
    machine: MachineConfigV3,
    *,
    part_id: str | None = None,
    fragment_registry: Mapping[str, FragmentDocument] | None = None,
) -> RobotConfig:
    """Compile one local Part + attached Fragments into a validated v2 :class:`RobotConfig`.

    Remote parts do not run local components and raise ``ValueError``.
    """
    part = machine.get_part(part_id)
    if part.role == "remote_part":
        msg = f"remote_part {part.id!r} cannot be compiled to a local RobotConfig"
        raise ValueError(msg)

    registry = fragment_registry or {}
    compiled_components: list[ComponentDefinition] = []

    for attachment in part.fragments:
        if attachment.disabled:
            continue
        fragment = registry.get(attachment.ref)
        if fragment is None:
            msg = f"fragment {attachment.ref!r} (tag={attachment.tag!r}) not found in registry"
            raise KeyError(msg)
        raw_prefix = attachment.prefix.strip() if attachment.prefix else ""
        prefix = f"{raw_prefix}_" if raw_prefix else ""
        fragment_ids = {comp.id.value for comp in fragment.components}
        for comp in fragment.components:
            target_id = f"{prefix}{comp.id.value}"
            substituted = {
                key: _substitute_value(val, attachment.variables)
                for key, val in comp.settings.items()
            }
            override_patch = attachment.overrides.get(target_id) or attachment.overrides.get(
                comp.id.value
            )
            if override_patch:
                substituted.update(override_patch)
            mapped_deps = tuple(
                ResourceIdentity(f"{prefix}{dep.value}" if dep.value in fragment_ids else dep.value)
                for dep in comp.depends_on
            )
            compiled_components.append(
                ComponentDefinition(
                    id=ResourceIdentity(target_id),
                    category=comp.category,
                    model=comp.model,
                    driver=comp.driver,
                    settings=substituted,
                    depends_on=mapped_deps,
                )
            )

    compiled_components.extend(part.components)

    return RobotConfig(
        schema_version="2",
        backend=machine.backend,
        physics_engine=machine.physics_engine,
        robot=RobotMetadata(
            id=f"{machine.topology.machine_id}-{part.id}",
            name=f"{machine.topology.machine_name} ({part.id})",
            version="1.0.0",
            description=(
                f"Workspace {machine.topology.workspace} · "
                f"{'/'.join(machine.topology.location_path)}"
            ),
        ),
        runtime=RuntimeSettings(
            tick_rate_hz=part.runtime.tick_rate_hz,
            log_level=part.runtime.log_level,
            history_retention_days=part.runtime.history_retention_days,
        ),
        components=compiled_components,
    )


class ZeroTouchProvisioningSpec(BaseModel):
    """Factory OS / SD-card Zero-Touch onboarding manifest (``hiyelx-defaults.json``)."""

    model_config = ConfigDict(extra="forbid", frozen=True, strict=True)

    schema_version: Literal["1"] = "1"
    workspace: str
    location_path: tuple[str, ...]
    rollout_tag: str = "stable"
    default_fragment_ref: str | None = None
    control_plane_origin: str = "https://app.hiyelx.com"
    offline_local_first: bool = True
    fallback_setup_ssid: str = "HIYELX-SETUP-AP"
    require_preflight_pass: bool = True

    @field_validator("location_path", mode="before")
    @classmethod
    def _coerce_location(cls, value: object) -> tuple[str, ...]:
        if isinstance(value, (list, tuple)):
            raw_items = cast(list[object] | tuple[object, ...], value)
            if 1 <= len(raw_items) <= MAX_LOCATION_DEPTH:
                segments = tuple(str(seg).strip() for seg in raw_items if str(seg).strip())
                if len(segments) == len(raw_items):
                    return segments
        msg = f"location_path must have 1 to {MAX_LOCATION_DEPTH} non-blank segments"
        raise ValueError(msg)
