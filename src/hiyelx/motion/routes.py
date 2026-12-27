"""Portable, fail-closed `routes/*.yaml` motion routine schema and async runner."""

from __future__ import annotations

import asyncio
import math
import time
from dataclasses import dataclass
from pathlib import Path
from typing import TYPE_CHECKING, Literal

import yaml
from pydantic import BaseModel, ConfigDict, Field, ValidationError, model_validator

from hiyelx.motion.service import ServiceProfile

if TYPE_CHECKING:
    from hiyelx.client import Machine, MachineLiveState

RouteActionKind = Literal[
    "move_joints",
    "move_to",
    "zero",
    "grip",
    "release",
    "wait",
    "world_set_box",
    "world_attach_box",
    "world_remove",
    "world_clear",
    "base_move",
    "base_spin",
]


class MotionRouteError(Exception):
    """Raised when a portable `routes/*.yaml` file is invalid or fails execution."""


class RouteStepSpec(BaseModel):
    """One declarative, fail-closed step inside a portable HIYELX motion route."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    name: str = Field(min_length=1, max_length=64)
    action: RouteActionKind
    component: str | None = None
    frame: str | None = None
    units: Literal["deg", "rad"] = "deg"
    values: list[float] | dict[str, float] | None = None
    x: float | None = None
    y: float | None = None
    z: float | None = None
    roll: float | None = None
    pitch: float | None = None
    yaw: float | None = None
    theta: float | None = None
    distance_m: float | None = None
    angle_deg: float | None = None
    duration_s: float | None = None
    gripper_aperture_m: float | None = Field(default=None, ge=0.0, le=1.0)
    stream: bool = True
    profile: ServiceProfile | None = None
    max_speed: float | None = None
    object_id: str | None = None
    parent: str | None = None
    z_offset_m: float = 0.04
    size_m: tuple[float, float, float] = (0.08, 0.08, 0.08)
    color: str = "#3b82f6"
    label: str | None = None

    @model_validator(mode="after")
    def _validate_step_requirements(self) -> RouteStepSpec:
        for field_name in (
            "x",
            "y",
            "z",
            "roll",
            "pitch",
            "yaw",
            "theta",
            "distance_m",
            "angle_deg",
            "duration_s",
            "gripper_aperture_m",
            "max_speed",
            "z_offset_m",
        ):
            val = getattr(self, field_name)
            if val is not None and not math.isfinite(val):
                raise ValueError(f"{field_name} must be finite")

        if any(not math.isfinite(v) or v <= 0.0 for v in self.size_m):
            raise ValueError("size_m entries must be positive finite meters")

        if self.max_speed is not None and not (0.05 < self.max_speed <= 1.0):
            raise ValueError("max_speed must be in (0.05, 1.0]")

        if self.action == "move_joints":
            if self.values is None or len(self.values) == 0:
                raise ValueError("move_joints step requires non-empty values")
            items = self.values.values() if isinstance(self.values, dict) else self.values
            if any(not math.isfinite(v) for v in items):
                raise ValueError("move_joints values must be finite")
        elif self.action == "move_to":
            if self.x is None or self.y is None or self.z is None:
                raise ValueError("move_to step requires x, y, and z coordinates")
        elif self.action == "wait":
            if self.duration_s is None or self.duration_s < 0.0 or self.duration_s > 60.0:
                raise ValueError("wait step requires duration_s in [0.0, 60.0]")
        elif self.action == "world_set_box":
            if not self.object_id or self.x is None or self.y is None or self.z is None:
                raise ValueError("world_set_box step requires object_id, x, y, and z")
        elif self.action in {"world_attach_box", "world_remove"}:
            if not self.object_id:
                raise ValueError(f"{self.action} step requires object_id")
        elif self.action == "base_move":
            if self.distance_m is None and (self.x is None or self.y is None):
                raise ValueError("base_move step requires either distance_m or x and y")
        elif self.action == "base_spin":
            if self.angle_deg is None:
                raise ValueError("base_spin step requires angle_deg")
        return self


class MotionRouteSpec(BaseModel):
    """Portable, hardware-agnostic `routes/*.yaml` specification (schema v1)."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    schema_version: Literal["1"] = "1"
    route_id: str = Field(min_length=1, max_length=64)
    name: str = Field(min_length=1, max_length=120)
    description: str = ""
    target_frame: str | None = None
    profile: ServiceProfile = "toppra"
    max_speed: float = Field(default=0.75, gt=0.05, le=1.0)
    steps: tuple[RouteStepSpec, ...] = Field(min_length=1)


@dataclass(frozen=True, slots=True)
class RouteStepOutcome:
    """Outcome of executing a single step from a `MotionRouteSpec`."""

    index: int
    name: str
    action: RouteActionKind
    duration_ms: float
    streamed_frames: int = 0

    def to_dict(self) -> dict[str, object]:
        return {
            "action": self.action,
            "duration_ms": round(self.duration_ms, 2),
            "index": self.index,
            "name": self.name,
            "streamed_frames": self.streamed_frames,
        }


@dataclass(frozen=True, slots=True)
class RouteExecutionReport:
    """Structured execution report returned by `execute_motion_route`."""

    route_id: str
    route_name: str
    steps_executed: int
    total_steps: int
    passed: bool
    duration_ms: float
    step_outcomes: tuple[RouteStepOutcome, ...]
    final_state: MachineLiveState

    def to_dict(self) -> dict[str, object]:
        return {
            "duration_ms": round(self.duration_ms, 2),
            "machine_id": self.final_state.machine_id,
            "passed": self.passed,
            "route_id": self.route_id,
            "route_name": self.route_name,
            "safe_stopped": self.final_state.safe_stopped,
            "step_outcomes": [item.to_dict() for item in self.step_outcomes],
            "steps_executed": self.steps_executed,
            "total_steps": self.total_steps,
            "world_object_count": len(self.final_state.world_objects),
        }


def load_motion_route_from_str(yaml_text: str) -> MotionRouteSpec:
    """Parse and strictly validate a YAML motion route string."""
    try:
        raw: object = yaml.safe_load(yaml_text)
    except yaml.YAMLError as exc:
        raise MotionRouteError(f"Invalid route YAML syntax: {exc}") from exc
    if not isinstance(raw, dict):
        raise MotionRouteError("Route YAML root must be a mapping.")
    try:
        return MotionRouteSpec.model_validate(raw)
    except ValidationError as exc:
        raise MotionRouteError(f"Route schema validation failed: {exc}") from exc


def load_motion_route(path: str | Path) -> MotionRouteSpec:
    """Load and validate a portable `routes/*.yaml` file."""
    file_path = Path(path).expanduser()
    try:
        text = file_path.read_text(encoding="utf-8")
    except OSError as exc:
        raise MotionRouteError(f"Could not read route file {file_path}: {exc}") from exc
    return load_motion_route_from_str(text)


def dump_motion_route_yaml(route: MotionRouteSpec) -> str:
    """Serialize a `MotionRouteSpec` into canonical YAML."""
    data = route.model_dump(mode="json", exclude_none=True)
    return yaml.safe_dump(data, sort_keys=False)


def save_motion_route(route: MotionRouteSpec, path: str | Path) -> Path:
    """Write a `MotionRouteSpec` YAML file to disk."""
    target = Path(path).expanduser()
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(dump_motion_route_yaml(route), encoding="utf-8")
    return target


async def execute_motion_route(
    machine: Machine,
    route: MotionRouteSpec | str | Path,
    *,
    realtime: bool = False,
) -> RouteExecutionReport:
    """Execute every step of a portable `MotionRouteSpec` against any `hiyelx.Machine`."""
    spec = route if isinstance(route, MotionRouteSpec) else load_motion_route(route)
    t_total = time.perf_counter()
    outcomes: list[RouteStepOutcome] = []
    latest_state = await machine.state()

    for idx, step in enumerate(spec.steps):
        t_step = time.perf_counter()
        streamed_frames = 0
        if step.action == "move_joints":
            assert step.values is not None
            step_speed = step.max_speed if step.max_speed is not None else spec.max_speed
            latest_state = await machine.arm(step.component or "arm-1").move_joints(
                step.values,
                units=step.units,
                label=step.label or step.name,
                smooth=realtime,
                duration_s=step.duration_s,
                speed=step_speed,
                realtime=realtime,
            )
            if step.gripper_aperture_m is not None:
                latest_state = await machine.gripper("gripper-1").set_aperture(
                    step.gripper_aperture_m,
                    smooth=realtime,
                    realtime=realtime,
                )
        elif step.action == "move_to":
            assert step.x is not None and step.y is not None and step.z is not None
            target_frame = step.frame or spec.target_frame
            profile = step.profile or spec.profile
            max_speed = step.max_speed if step.max_speed is not None else spec.max_speed
            if step.stream:
                stream_report = await machine.motion.plan_and_execute(
                    step.x,
                    step.y,
                    step.z,
                    frame=target_frame,
                    roll=step.roll,
                    pitch=step.pitch,
                    yaw=step.yaw,
                    profile=profile,
                    max_speed=max_speed,
                    label=step.label or step.name,
                    realtime=realtime,
                )
                latest_state = stream_report.final_state
                streamed_frames = stream_report.streamed_frames
            else:
                latest_state = await machine.motion.move_to(
                    step.x,
                    step.y,
                    step.z,
                    frame=target_frame,
                    roll=step.roll,
                    pitch=step.pitch,
                    yaw=step.yaw,
                    label=step.label or step.name,
                )
        elif step.action == "zero":
            latest_state = await machine.arm(step.component or "arm-1").zero()
        elif step.action == "grip":
            latest_state = await machine.gripper(step.component or "gripper-1").close()
        elif step.action == "release":
            latest_state = await machine.gripper(step.component or "gripper-1").open()
        elif step.action == "wait":
            assert step.duration_s is not None
            if realtime and step.duration_s > 0.0:
                await asyncio.sleep(step.duration_s)
        elif step.action == "world_set_box":
            assert (
                step.object_id is not None
                and step.x is not None
                and step.y is not None
                and step.z is not None
            )
            latest_state = await machine.world.set_box(
                step.object_id,
                step.x,
                step.y,
                step.z,
                size_m=step.size_m,
                parent=step.parent or "world",
                color=step.color,
                label=step.label or step.name,
            )
        elif step.action == "world_attach_box":
            assert step.object_id is not None
            latest_state = await machine.world.attach_box(
                step.object_id,
                parent=step.parent or "gripper-1",
                z_offset_m=step.z_offset_m,
                size_m=step.size_m,
                color=step.color,
                label=step.label or step.name,
            )
        elif step.action == "world_remove":
            assert step.object_id is not None
            latest_state = await machine.world.remove(step.object_id)
        elif step.action == "world_clear":
            latest_state = await machine.world.clear()
        elif step.action == "base_move":
            base = machine.base(step.component or "mobile-base")
            if step.distance_m is not None:
                latest_state = await base.move_straight(
                    step.distance_m,
                    label=step.label or step.name,
                )
            else:
                assert step.x is not None and step.y is not None
                latest_state = await base.move_to(
                    step.x,
                    step.y,
                    step.theta or 0.0,
                    label=step.label or step.name,
                )
        elif step.action == "base_spin":
            assert step.angle_deg is not None
            latest_state = await machine.base(step.component or "mobile-base").spin(
                step.angle_deg,
                label=step.label or step.name,
            )

        outcomes.append(
            RouteStepOutcome(
                index=idx,
                name=step.name,
                action=step.action,
                duration_ms=(time.perf_counter() - t_step) * 1000.0,
                streamed_frames=streamed_frames,
            )
        )

    return RouteExecutionReport(
        route_id=spec.route_id,
        route_name=spec.name,
        steps_executed=len(outcomes),
        total_steps=len(spec.steps),
        passed=not latest_state.safe_stopped,
        duration_ms=(time.perf_counter() - t_total) * 1000.0,
        step_outcomes=tuple(outcomes),
        final_state=latest_state,
    )
