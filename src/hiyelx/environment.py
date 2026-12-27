"""HIYELX Working Environment (`environment.yaml` v2) schema, parser, and serializer.

Preserves exact YAML schema parity with HIYELX Studio's `Configure -> Working Environment`
(`serializeEnvironmentYaml` / `parseEnvironmentYaml`) so scenes authored in Studio or an IDE
stay 100% synchronized across local Python scripts, `RobotCell.load_environment(...)`, and
live StudioHost loopback sessions.
"""

from __future__ import annotations

import math
import re
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Literal, cast

import yaml

ZoneKind = Literal["pick", "place", "keep_out", "waypoint", "inspect"]
ZoneShape = Literal["rect", "circle"]
WorkpieceShape = Literal["cube", "box", "cylinder", "sphere"]
ObstacleShape = Literal["box", "cube", "cylinder", "sphere"]

_VALID_ZONE_KINDS: frozenset[str] = frozenset({"pick", "place", "keep_out", "waypoint", "inspect"})
_VALID_ZONE_SHAPES: frozenset[str] = frozenset({"rect", "circle"})
_VALID_WORKPIECE_SHAPES: frozenset[str] = frozenset({"cube", "box", "cylinder", "sphere"})
_VALID_OBSTACLE_SHAPES: frozenset[str] = frozenset({"box", "cube", "cylinder", "sphere"})
_HEX_COLOR_RE = re.compile(r"^#[0-9a-fA-F]{6}$")
_SAFE_ID_RE = re.compile(r"[^A-Za-z0-9_.-]+")

_MIN_DIM_M = 0.01
_MAX_DIM_M = 5.0
_MAX_COORD_M = 25.0


class EnvironmentConfigError(ValueError):
    """Raised when an `environment.yaml` document is missing, malformed, or out of bounds."""


def _as_mapping(value: object, *, context: str) -> Mapping[str, object]:
    if not isinstance(value, Mapping):
        raise EnvironmentConfigError(f"{context} must be a YAML mapping.")
    raw = cast(Mapping[object, object], value)
    return {str(k): v for k, v in raw.items()}


def _as_list(value: object, *, context: str) -> list[object]:
    if value is None:
        return []
    if isinstance(value, (str, bytes)) or not isinstance(value, Sequence):
        raise EnvironmentConfigError(f"{context} must be a YAML list.")
    return list(cast(Sequence[object], value))


def _require_finite(value: object, *, field: str) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise EnvironmentConfigError(f"{field} must be a finite number, got {value!r}.")
    num = float(value)
    if not math.isfinite(num):
        raise EnvironmentConfigError(f"{field} must be finite, got {value!r}.")
    return num


def _optional_finite(value: object, default: float, *, field: str) -> float:
    if value is None:
        return default
    return _require_finite(value, field=field)


def _require_positive(value: object, *, field: str, min_value: float = 1e-4) -> float:
    num = _require_finite(value, field=field)
    if num < min_value:
        raise EnvironmentConfigError(f"{field} must be >= {min_value}, got {num}.")
    return num


def _require_vec3(
    value: object,
    *,
    field: str,
    default: tuple[float, float, float] | None = None,
    positive: bool = False,
) -> tuple[float, float, float]:
    if value is None:
        if default is not None:
            return default
        raise EnvironmentConfigError(f"{field} is required and must be a 3-element vector.")
    if isinstance(value, (str, bytes)) or not isinstance(value, Sequence):
        raise EnvironmentConfigError(f"{field} must be a 3-element [x, y, z] list.")
    seq = list(cast(Sequence[object], value))
    if len(seq) != 3:
        raise EnvironmentConfigError(f"{field} must contain exactly 3 numbers, got {len(seq)}.")
    coords: list[float] = []
    for idx, elem in enumerate(seq):
        if positive:
            coords.append(_require_positive(elem, field=f"{field}[{idx}]"))
        else:
            num = _require_finite(elem, field=f"{field}[{idx}]")
            if abs(num) > _MAX_COORD_M:
                raise EnvironmentConfigError(
                    f"{field}[{idx}] magnitude exceeds {_MAX_COORD_M} m ({num})."
                )
            coords.append(num)
    return (round(coords[0], 6), round(coords[1], 6), round(coords[2], 6))


def _sanitize_sync_id(raw: str, fallback: str) -> str:
    cleaned = _SAFE_ID_RE.sub("-", raw.strip()).strip("-.")
    if not cleaned or not cleaned[0].isalnum():
        return fallback
    return cleaned[:64]


def _normalize_color(value: object, default: str) -> str:
    if isinstance(value, str) and _HEX_COLOR_RE.fullmatch(value.strip()):
        return value.strip().lower()
    return default


@dataclass(frozen=True, slots=True)
class EnvironmentZone:
    """Declarative working zone (`pick`, `place`, `keep_out`, `waypoint`, or `inspect`)."""

    id: str
    name: str
    kind: ZoneKind
    shape: ZoneShape
    position_m: tuple[float, float, float]
    size_xyz_m: tuple[float, float, float]
    yaw_deg: float = 0.0
    color: str = "#10b981"
    color_name: str | None = None

    def to_dict(self) -> dict[str, object]:
        payload: dict[str, object] = {
            "id": self.id,
            "name": self.name,
            "kind": self.kind,
            "shape": self.shape,
            "position_m": [round(v, 3) for v in self.position_m],
            "size_xyz_m": [round(v, 3) for v in self.size_xyz_m],
            "yaw_deg": round(self.yaw_deg, 3),
            "color": self.color,
        }
        if self.color_name:
            payload["color_name"] = self.color_name
        return payload


@dataclass(frozen=True, slots=True)
class EnvironmentConveyor:
    """Declarative conveyor belt segment in world SI meters."""

    id: str
    name: str
    position_m: tuple[float, float, float]
    length_m: float = 0.72
    width_m: float = 0.15
    height_m: float = 0.12
    yaw_deg: float = 90.0
    running: bool = False
    speed_mps: float = 0.06
    accel_mps2: float = 0.0
    max_speed_mps: float = 0.4
    loop_respawn: bool = True

    def to_dict(self) -> dict[str, object]:
        return {
            "id": self.id,
            "name": self.name,
            "position_m": [round(v, 3) for v in self.position_m],
            "length_m": round(self.length_m, 3),
            "width_m": round(self.width_m, 3),
            "height_m": round(self.height_m, 3),
            "yaw_deg": round(self.yaw_deg, 3),
            "running": self.running,
            "speed_mps": round(self.speed_mps, 4),
            "accel_mps2": round(self.accel_mps2, 4),
            "max_speed_mps": round(self.max_speed_mps, 4),
            "loop_respawn": self.loop_respawn,
        }


@dataclass(frozen=True, slots=True)
class EnvironmentWorkpiece:
    """Declarative manipulable 3D workpiece synced with `machine.world`."""

    id: str
    name: str
    shape: WorkpieceShape
    position_m: tuple[float, float, float]
    size_m: float = 0.044
    size_xyz_m: tuple[float, float, float] | None = None
    mass_kg: float = 0.25
    color: str = "#2563eb"
    color_name: str | None = None
    conveyor_id: str | None = None
    belt_offset_m: float = 0.0
    velocity_mps: tuple[float, float, float] = (0.0, 0.0, 0.0)
    acceleration_mps2: tuple[float, float, float] = (0.0, 0.0, 0.0)

    @property
    def resolved_size_m(self) -> tuple[float, float, float]:
        """Return explicit `(sx, sy, sz)` dimensions in meters."""
        if self.size_xyz_m is not None:
            return self.size_xyz_m
        return (self.size_m, self.size_m, self.size_m)

    @property
    def world_shape(self) -> Literal["box", "sphere", "cylinder"]:
        """Map Studio workpiece shape onto `WorldClient.set_box` geometry primitives."""
        if self.shape == "sphere":
            return "sphere"
        if self.shape == "cylinder":
            return "cylinder"
        return "box"

    def to_dict(self) -> dict[str, object]:
        payload: dict[str, object] = {
            "id": self.id,
            "name": self.name,
            "shape": self.shape,
            "position_m": [round(v, 3) for v in self.position_m],
            "velocity_mps": [round(v, 4) for v in self.velocity_mps],
            "acceleration_mps2": [round(v, 4) for v in self.acceleration_mps2],
            "size_m": round(self.size_m, 4),
            "mass_kg": round(self.mass_kg, 4),
            "color": self.color,
            "conveyor_id": self.conveyor_id,
            "belt_offset_m": round(self.belt_offset_m, 4),
        }
        if self.size_xyz_m is not None:
            payload["size_xyz_m"] = [round(v, 3) for v in self.size_xyz_m]
        if self.color_name:
            payload["color_name"] = self.color_name
        return payload


@dataclass(frozen=True, slots=True)
class EnvironmentObstacle:
    """Static collision obstacle in Z-up world SI meters."""

    id: str
    label: str
    shape: ObstacleShape
    position_m: tuple[float, float, float]
    size_m: float = 0.06
    size_xyz_m: tuple[float, float, float] | None = None
    yaw_deg: float = 0.0
    color: str | None = None

    @property
    def resolved_size_m(self) -> tuple[float, float, float]:
        """Return explicit `(sx, sy, sz)` bounding dimensions in meters."""
        if self.size_xyz_m is not None:
            return self.size_xyz_m
        if self.shape == "sphere":
            diam = self.size_m * 2.0
            return (diam, diam, diam)
        return (self.size_m, self.size_m, self.size_m)

    def to_sync_entry(self, *, fallback_id: str) -> dict[str, object]:
        """Convert to a `sync_environment` payload entry accepted by StudioHost & local runtime."""
        sync_id = _sanitize_sync_id(self.id, fallback_id)
        pos = [round(v, 6) for v in self.position_m]
        if self.shape == "sphere":
            rad = max(_MIN_DIM_M, min(_MAX_DIM_M, self.size_m))
            return {
                "id": sync_id,
                "name": self.label[:64] or sync_id,
                "shape": "sphere",
                "position_m": pos,
                "radius_m": round(rad, 6),
                "size_m": [round(rad * 2.0, 6)] * 3,
            }
        sx, sy, sz = self.resolved_size_m
        clamped = [
            round(max(_MIN_DIM_M, min(_MAX_DIM_M, sx)), 6),
            round(max(_MIN_DIM_M, min(_MAX_DIM_M, sy)), 6),
            round(max(_MIN_DIM_M, min(_MAX_DIM_M, sz)), 6),
        ]
        return {
            "id": sync_id,
            "name": self.label[:64] or sync_id,
            "shape": "box",
            "position_m": pos,
            "size_m": clamped,
        }

    def to_dict(self) -> dict[str, object]:
        payload: dict[str, object] = {
            "id": self.id,
            "label": self.label,
            "shape": self.shape,
            "position_m": [round(v, 3) for v in self.position_m],
            "size_m": round(self.size_m, 4),
            "yaw_deg": round(self.yaw_deg, 3),
        }
        if self.size_xyz_m is not None:
            payload["size_xyz_m"] = [round(v, 3) for v in self.size_xyz_m]
        if self.color:
            payload["color"] = self.color
        return payload


@dataclass(frozen=True, slots=True)
class WorkingEnvironmentSpec:
    """Parsed HIYELX `environment.yaml` v2 workcell definition."""

    schema_version: str = "2"
    kind: str = "hiyelx.working_environment"
    drop_zone_m: tuple[float, float, float] = (-0.24, 0.14, 0.0)
    zones: tuple[EnvironmentZone, ...] = ()
    conveyors: tuple[EnvironmentConveyor, ...] = ()
    workpieces: tuple[EnvironmentWorkpiece, ...] = ()
    obstacles: tuple[EnvironmentObstacle, ...] = ()

    def get_zone(self, id_or_name: str) -> EnvironmentZone | None:
        """Find a zone by exact id or case-insensitive name."""
        needle = id_or_name.strip().lower()
        for zone in self.zones:
            if zone.id.lower() == needle or zone.name.lower() == needle:
                return zone
        return None

    def get_workpiece(self, id_or_name: str) -> EnvironmentWorkpiece | None:
        """Find a workpiece by exact id or case-insensitive name."""
        needle = id_or_name.strip().lower()
        for wp in self.workpieces:
            if wp.id.lower() == needle or wp.name.lower() == needle:
                return wp
        return None

    def to_sync_obstacles(self) -> list[dict[str, object]]:
        """Build the obstacle list for `sync_environment` (obstacles + `keep_out` zones)."""
        entries: list[dict[str, object]] = [
            obs.to_sync_entry(fallback_id=f"env-obs-{idx + 1}")
            for idx, obs in enumerate(self.obstacles)
        ]
        for idx, zone in enumerate(self.zones):
            if zone.kind != "keep_out":
                continue
            sx, sy, sz = zone.size_xyz_m
            height = max(0.05, min(_MAX_DIM_M, sz))
            entries.append(
                {
                    "id": _sanitize_sync_id(f"zone-{zone.id}", f"keepout-{idx + 1}"),
                    "name": zone.name[:64] or zone.id,
                    "shape": "box",
                    "position_m": [
                        round(zone.position_m[0], 6),
                        round(zone.position_m[1], 6),
                        round(zone.position_m[2] + height * 0.5, 6),
                    ],
                    "size_m": [
                        round(max(_MIN_DIM_M, min(_MAX_DIM_M, sx)), 6),
                        round(max(_MIN_DIM_M, min(_MAX_DIM_M, sy)), 6),
                        round(height, 6),
                    ],
                }
            )
        return entries[:64]

    def to_dict(self) -> dict[str, object]:
        return {
            "schema_version": self.schema_version,
            "kind": self.kind,
            "drop_zone_m": [round(v, 3) for v in self.drop_zone_m],
            "zones": [z.to_dict() for z in self.zones],
            "conveyors": [c.to_dict() for c in self.conveyors],
            "workpieces": [w.to_dict() for w in self.workpieces],
            "obstacles": [o.to_dict() for o in self.obstacles],
        }


def parse_working_environment_yaml(yaml_text: str) -> WorkingEnvironmentSpec:
    """Parse and validate a HIYELX `environment.yaml` v2 document."""
    try:
        raw: object = yaml.safe_load(yaml_text)
    except yaml.YAMLError as exc:
        raise EnvironmentConfigError(f"Invalid environment YAML syntax: {exc}") from exc

    doc = _as_mapping(raw, context="environment.yaml root")
    schema_version = str(doc.get("schema_version", "2")).strip() or "2"
    raw_kind = str(doc.get("kind", "hiyelx.working_environment")).strip()
    kind = raw_kind or "hiyelx.working_environment"
    if kind != "hiyelx.working_environment":
        raise EnvironmentConfigError(
            f"Unsupported environment kind {kind!r}; expected 'hiyelx.working_environment'."
        )

    drop_zone_m = _require_vec3(
        doc.get("drop_zone_m", doc.get("dropZone")),
        field="drop_zone_m",
        default=(-0.24, 0.14, 0.0),
    )

    conveyors: list[EnvironmentConveyor] = []
    for idx, item_raw in enumerate(_as_list(doc.get("conveyors"), context="conveyors")):
        rec = _as_mapping(item_raw, context=f"conveyors[{idx}]")
        cid = str(rec.get("id") or f"conv-{idx + 1}").strip()
        cname = str(rec.get("name") or f"Conveyor #{idx + 1}").strip()
        conveyors.append(
            EnvironmentConveyor(
                id=cid,
                name=cname,
                position_m=_require_vec3(
                    rec.get("position_m", rec.get("position")),
                    field=f"conveyors[{idx}].position_m",
                    default=(0.26, 0.0, 0.12),
                ),
                length_m=_require_positive(
                    rec.get("length_m", rec.get("lengthM", 0.72)),
                    field=f"conveyors[{idx}].length_m",
                    min_value=0.05,
                ),
                width_m=_require_positive(
                    rec.get("width_m", rec.get("widthM", 0.15)),
                    field=f"conveyors[{idx}].width_m",
                    min_value=0.03,
                ),
                height_m=_require_positive(
                    rec.get("height_m", rec.get("heightM", 0.12)),
                    field=f"conveyors[{idx}].height_m",
                    min_value=0.02,
                ),
                yaw_deg=_optional_finite(
                    rec.get("yaw_deg", rec.get("yawDeg")),
                    90.0,
                    field=f"conveyors[{idx}].yaw_deg",
                ),
                running=bool(rec.get("running", False)),
                speed_mps=_optional_finite(
                    rec.get("speed_mps", rec.get("speedMps")),
                    0.06,
                    field=f"conveyors[{idx}].speed_mps",
                ),
                accel_mps2=_optional_finite(
                    rec.get("accel_mps2", rec.get("accelMps2")),
                    0.0,
                    field=f"conveyors[{idx}].accel_mps2",
                ),
                max_speed_mps=_require_positive(
                    rec.get("max_speed_mps", rec.get("maxSpeedMps", 0.4)),
                    field=f"conveyors[{idx}].max_speed_mps",
                    min_value=0.02,
                ),
                loop_respawn=bool(rec.get("loop_respawn", rec.get("loopRespawn", True))),
            )
        )

    conv_ids = {c.id for c in conveyors}

    zones: list[EnvironmentZone] = []
    for idx, item_raw in enumerate(_as_list(doc.get("zones"), context="zones")):
        rec = _as_mapping(item_raw, context=f"zones[{idx}]")
        raw_kind = str(rec.get("kind", "place")).strip().lower()
        if raw_kind not in _VALID_ZONE_KINDS:
            raise EnvironmentConfigError(
                f"zones[{idx}].kind must be one of {sorted(_VALID_ZONE_KINDS)}, got {raw_kind!r}."
            )
        raw_shape = str(rec.get("shape", "rect")).strip().lower()
        if raw_shape not in _VALID_ZONE_SHAPES:
            raise EnvironmentConfigError(
                f"zones[{idx}].shape must be 'rect' or 'circle', got {raw_shape!r}."
            )
        zid = str(rec.get("id") or f"zone-{idx + 1}").strip()
        zname = str(rec.get("name") or f"Zone #{idx + 1}").strip()
        raw_color_name = rec.get("color_name")
        zones.append(
            EnvironmentZone(
                id=zid,
                name=zname,
                kind=cast(ZoneKind, raw_kind),
                shape=cast(ZoneShape, raw_shape),
                position_m=_require_vec3(
                    rec.get("position_m", rec.get("position")),
                    field=f"zones[{idx}].position_m",
                    default=(0.0, 0.0, 0.0),
                ),
                size_xyz_m=_require_vec3(
                    rec.get("size_xyz_m", rec.get("sizeXyz")),
                    field=f"zones[{idx}].size_xyz_m",
                    default=(0.16, 0.16, 0.014),
                    positive=True,
                ),
                yaw_deg=_optional_finite(
                    rec.get("yaw_deg", rec.get("yawDeg")),
                    0.0,
                    field=f"zones[{idx}].yaw_deg",
                ),
                color=_normalize_color(rec.get("color"), "#10b981"),
                color_name=str(raw_color_name).strip() if isinstance(raw_color_name, str) else None,
            )
        )

    workpieces: list[EnvironmentWorkpiece] = []
    for idx, item_raw in enumerate(_as_list(doc.get("workpieces"), context="workpieces")):
        rec = _as_mapping(item_raw, context=f"workpieces[{idx}]")
        raw_shape = str(rec.get("shape", "cube")).strip().lower()
        if raw_shape not in _VALID_WORKPIECE_SHAPES:
            raise EnvironmentConfigError(
                f"workpieces[{idx}].shape must be one of {sorted(_VALID_WORKPIECE_SHAPES)}, "
                f"got {raw_shape!r}."
            )
        wid = str(rec.get("id") or f"wp-{idx + 1}").strip()
        wname = str(rec.get("name") or f"Workpiece #{idx + 1}").strip()
        size_m = _require_positive(
            rec.get("size_m", rec.get("sizeM", 0.044)),
            field=f"workpieces[{idx}].size_m",
            min_value=_MIN_DIM_M,
        )
        raw_size_xyz = rec.get("size_xyz_m", rec.get("sizeXyz"))
        size_xyz_m = (
            _require_vec3(raw_size_xyz, field=f"workpieces[{idx}].size_xyz_m", positive=True)
            if raw_size_xyz is not None
            else None
        )
        raw_conv = rec.get("conveyor_id", rec.get("conveyorId"))
        conveyor_id = (
            str(raw_conv).strip()
            if isinstance(raw_conv, str) and str(raw_conv).strip() in conv_ids
            else None
        )
        raw_color_name = rec.get("color_name")
        workpieces.append(
            EnvironmentWorkpiece(
                id=wid,
                name=wname,
                shape=cast(WorkpieceShape, raw_shape),
                position_m=_require_vec3(
                    rec.get("position_m", rec.get("position")),
                    field=f"workpieces[{idx}].position_m",
                    default=(0.24, -0.1, 0.044),
                ),
                size_m=size_m,
                size_xyz_m=size_xyz_m,
                mass_kg=_require_positive(
                    rec.get("mass_kg", rec.get("massKg", 0.25)),
                    field=f"workpieces[{idx}].mass_kg",
                    min_value=0.001,
                ),
                color=_normalize_color(rec.get("color"), "#2563eb"),
                color_name=str(raw_color_name).strip() if isinstance(raw_color_name, str) else None,
                conveyor_id=conveyor_id,
                belt_offset_m=_optional_finite(
                    rec.get("belt_offset_m", rec.get("beltOffsetM")),
                    0.0,
                    field=f"workpieces[{idx}].belt_offset_m",
                ),
                velocity_mps=_require_vec3(
                    rec.get("velocity_mps", rec.get("velocity")),
                    field=f"workpieces[{idx}].velocity_mps",
                    default=(0.0, 0.0, 0.0),
                ),
                acceleration_mps2=_require_vec3(
                    rec.get("acceleration_mps2", rec.get("acceleration")),
                    field=f"workpieces[{idx}].acceleration_mps2",
                    default=(0.0, 0.0, 0.0),
                ),
            )
        )

    obstacles: list[EnvironmentObstacle] = []
    for idx, item_raw in enumerate(_as_list(doc.get("obstacles"), context="obstacles")):
        rec = _as_mapping(item_raw, context=f"obstacles[{idx}]")
        raw_shape = str(rec.get("shape", "box")).strip().lower()
        if raw_shape not in _VALID_OBSTACLE_SHAPES:
            raise EnvironmentConfigError(
                f"obstacles[{idx}].shape must be one of {sorted(_VALID_OBSTACLE_SHAPES)}, "
                f"got {raw_shape!r}."
            )
        oid = str(rec.get("id") or f"obs-{idx + 1}").strip()
        olabel = str(rec.get("label") or rec.get("name") or f"Obstacle #{idx + 1}").strip()
        raw_pos = rec.get("position_m", rec.get("position"))
        if raw_pos is not None:
            position_m = _require_vec3(raw_pos, field=f"obstacles[{idx}].position_m")
        elif any(k in rec for k in ("x", "y", "z")):
            position_m = (
                _optional_finite(rec.get("x"), 0.0, field=f"obstacles[{idx}].x"),
                _optional_finite(rec.get("y"), 0.0, field=f"obstacles[{idx}].y"),
                _optional_finite(rec.get("z"), 0.0, field=f"obstacles[{idx}].z"),
            )
        else:
            raise EnvironmentConfigError(
                f"obstacles[{idx}] must define position_m: [x, y, z] (or x, y, z)."
            )
        size_m = _require_positive(
            rec.get("size_m", rec.get("sizeM", rec.get("radius_m", 0.06))),
            field=f"obstacles[{idx}].size_m",
            min_value=_MIN_DIM_M,
        )
        raw_size_xyz = rec.get("size_xyz_m", rec.get("sizeXyz"))
        size_xyz_m = (
            _require_vec3(raw_size_xyz, field=f"obstacles[{idx}].size_xyz_m", positive=True)
            if raw_size_xyz is not None
            else None
        )
        raw_color = rec.get("color")
        color = (
            _normalize_color(raw_color, "#ef4444")
            if isinstance(raw_color, str) and raw_color.strip()
            else None
        )
        obstacles.append(
            EnvironmentObstacle(
                id=oid,
                label=olabel,
                shape=cast(ObstacleShape, raw_shape),
                position_m=position_m,
                size_m=size_m,
                size_xyz_m=size_xyz_m,
                yaw_deg=_optional_finite(
                    rec.get("yaw_deg", rec.get("yawDeg")),
                    0.0,
                    field=f"obstacles[{idx}].yaw_deg",
                ),
                color=color,
            )
        )

    return WorkingEnvironmentSpec(
        schema_version=schema_version,
        kind=kind,
        drop_zone_m=drop_zone_m,
        zones=tuple(zones),
        conveyors=tuple(conveyors),
        workpieces=tuple(workpieces),
        obstacles=tuple(obstacles),
    )


def load_working_environment(path: str | Path) -> WorkingEnvironmentSpec:
    """Load and validate an `environment.yaml` file from disk."""
    resolved = Path(path).expanduser()
    if not resolved.is_file():
        raise EnvironmentConfigError(f"Working environment file not found: {resolved}")
    return parse_working_environment_yaml(resolved.read_text(encoding="utf-8"))


def dump_working_environment_yaml(spec: WorkingEnvironmentSpec) -> str:
    """Serialize a `WorkingEnvironmentSpec` to HIYELX v2 `environment.yaml` format."""
    body = yaml.safe_dump(spec.to_dict(), sort_keys=False, default_flow_style=False)
    return (
        "# HIYELX Machine Working Environment v2 (environment.yaml)\n"
        "# Synced across Configure -> Working Environment, Operate 3D, and Python SDK\n"
        f"{body}"
    )


def default_starter_environment_yaml() -> str:
    """Return a clean starter `environment.yaml` matching Studio's schema v2."""
    starter = WorkingEnvironmentSpec(
        drop_zone_m=(-0.22, 0.14, 0.0),
        zones=(
            EnvironmentZone(
                id="zone-pick",
                name="Pick Tray",
                kind="pick",
                shape="rect",
                position_m=(0.24, -0.12, 0.0),
                size_xyz_m=(0.16, 0.16, 0.014),
                yaw_deg=0.0,
                color="#2563eb",
                color_name="blue",
            ),
            EnvironmentZone(
                id="zone-place",
                name="Green Place Zone",
                kind="place",
                shape="rect",
                position_m=(-0.22, 0.14, 0.0),
                size_xyz_m=(0.16, 0.16, 0.014),
                yaw_deg=0.0,
                color="#10b981",
                color_name="green",
            ),
        ),
        workpieces=(
            EnvironmentWorkpiece(
                id="blue-cube",
                name="Blue Cube",
                shape="cube",
                position_m=(0.24, -0.12, 0.044),
                size_m=0.044,
                mass_kg=0.25,
                color="#2563eb",
                color_name="blue",
            ),
        ),
        obstacles=(
            EnvironmentObstacle(
                id="obs-pillar",
                label="Center Guard Post",
                shape="cylinder",
                position_m=(0.02, 0.12, 0.12),
                size_m=0.06,
                size_xyz_m=(0.06, 0.06, 0.24),
                yaw_deg=0.0,
                color="#f59e0b",
            ),
        ),
    )
    return dump_working_environment_yaml(starter)


__all__ = [
    "EnvironmentConfigError",
    "EnvironmentConveyor",
    "EnvironmentObstacle",
    "EnvironmentWorkpiece",
    "EnvironmentZone",
    "ObstacleShape",
    "WorkingEnvironmentSpec",
    "WorkpieceShape",
    "ZoneKind",
    "ZoneShape",
    "default_starter_environment_yaml",
    "dump_working_environment_yaml",
    "load_working_environment",
    "parse_working_environment_yaml",
]
