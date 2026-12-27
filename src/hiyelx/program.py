"""Official HIYELX Python Coding Standard & Structured Robotics SDK (`hiyelx.program`).

Provides declarative spatial primitives (`Pose3D`, `Pose2D`, `JointPose`, `Workpiece`),
industrial speed profiles (`MotionSpeed`), a smooth high-precision workcell controller
(`RobotCell`), and the standard fail-closed application lifecycle (`HiyelxProgram`).
"""

from __future__ import annotations

import argparse
import asyncio
import contextlib
import math
import re
import sys
import time
import uuid
from collections.abc import AsyncGenerator, Callable, Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from typing import ClassVar, Literal, overload

from hiyelx.client import (
    ArmClient,
    BaseClient,
    BasePose2D,
    GripperClient,
    Machine,
    MachineClientError,
    MachineCommandError,
    MachineLiveState,
    MotionClient,
    PosesClient,
    SavedPoseSlot,
    StreamedMotionReport,
    WorldClient,
)
from hiyelx.environment import WorkingEnvironmentSpec
from hiyelx.motion.service import ServiceProfile

_HEX_COLOR_RE = re.compile(r"^#[0-9a-fA-F]{6}$")


def _require_finite(name: str, value: float) -> float:
    if isinstance(value, bool) or not math.isfinite(value):
        raise ValueError(f"{name} must be a finite number, got {value!r}.")
    return float(value)


@dataclass(frozen=True, slots=True)
class Pose3D:
    """Immutable 3D Cartesian pose in meters with optional Euler orientation in degrees."""

    x: float
    y: float
    z: float
    roll_deg: float | None = None
    pitch_deg: float | None = None
    yaw_deg: float | None = None

    def __post_init__(self) -> None:
        _require_finite("x", self.x)
        _require_finite("y", self.y)
        _require_finite("z", self.z)
        if self.roll_deg is not None:
            _require_finite("roll_deg", self.roll_deg)
        if self.pitch_deg is not None:
            _require_finite("pitch_deg", self.pitch_deg)
        if self.yaw_deg is not None:
            _require_finite("yaw_deg", self.yaw_deg)

    def offset(self, *, dx: float = 0.0, dy: float = 0.0, dz: float = 0.0) -> Pose3D:
        """Return a new pose translated by `(dx, dy, dz)` meters."""
        return Pose3D(
            x=round(self.x + _require_finite("dx", dx), 6),
            y=round(self.y + _require_finite("dy", dy), 6),
            z=round(self.z + _require_finite("dz", dz), 6),
            roll_deg=self.roll_deg,
            pitch_deg=self.pitch_deg,
            yaw_deg=self.yaw_deg,
        )

    def above(self, dz_m: float) -> Pose3D:
        """Return a safe approach/retract pose shifted `+dz_m` meters along +Z."""
        return self.offset(dz=_require_finite("dz_m", dz_m))

    def below(self, dz_m: float) -> Pose3D:
        """Return a pose shifted `-dz_m` meters along -Z."""
        return self.offset(dz=-_require_finite("dz_m", dz_m))

    def with_orientation(
        self,
        *,
        roll_deg: float | None = None,
        pitch_deg: float | None = None,
        yaw_deg: float | None = None,
    ) -> Pose3D:
        """Return a copy with explicit RPY Euler orientation in degrees."""
        return Pose3D(
            x=self.x,
            y=self.y,
            z=self.z,
            roll_deg=roll_deg if roll_deg is not None else self.roll_deg,
            pitch_deg=pitch_deg if pitch_deg is not None else self.pitch_deg,
            yaw_deg=yaw_deg if yaw_deg is not None else self.yaw_deg,
        )

    def orientation_rad(self) -> tuple[float | None, float | None, float | None]:
        """Convert optional degree orientation to radians for IK solvers."""
        return (
            math.radians(self.roll_deg) if self.roll_deg is not None else None,
            math.radians(self.pitch_deg) if self.pitch_deg is not None else None,
            math.radians(self.yaw_deg) if self.yaw_deg is not None else None,
        )

    def distance_to(self, other: Pose3D) -> float:
        """Euclidean distance in meters to another `Pose3D`."""
        return math.dist((self.x, self.y, self.z), (other.x, other.y, other.z))


@dataclass(frozen=True, slots=True)
class Pose2D:
    """Immutable planar 2D navigation waypoint in meters and heading degrees."""

    x: float
    y: float
    heading_deg: float = 0.0

    def __post_init__(self) -> None:
        _require_finite("x", self.x)
        _require_finite("y", self.y)
        _require_finite("heading_deg", self.heading_deg)

    @property
    def heading_rad(self) -> float:
        """Heading angle converted to radians."""
        return math.radians(self.heading_deg)

    def offset(
        self,
        *,
        dx: float = 0.0,
        dy: float = 0.0,
        dheading_deg: float = 0.0,
    ) -> Pose2D:
        """Return a new 2D pose offset by `(dx, dy)` meters and `dheading_deg` degrees."""
        return Pose2D(
            x=round(self.x + _require_finite("dx", dx), 6),
            y=round(self.y + _require_finite("dy", dy), 6),
            heading_deg=round(self.heading_deg + _require_finite("dheading_deg", dheading_deg), 4),
        )


@dataclass(frozen=True, slots=True)
class JointPose:
    """Immutable arm joint configuration in degrees (ordered vector or named joints)."""

    values_deg: tuple[float, ...] | None = None
    named_deg: tuple[tuple[str, float], ...] | None = None

    def __post_init__(self) -> None:
        if (self.values_deg is None) == (self.named_deg is None):
            raise ValueError("Specify exactly one of values_deg or named_deg.")
        if self.values_deg is not None:
            if len(self.values_deg) == 0:
                raise ValueError("JointPose values_deg must not be empty.")
            for val in self.values_deg:
                _require_finite("joint angle", val)
        if self.named_deg is not None:
            if len(self.named_deg) == 0:
                raise ValueError("JointPose named_deg must not be empty.")
            for name, val in self.named_deg:
                if not name.strip():
                    raise ValueError("Joint name must not be blank.")
                _require_finite(name, val)

    @classmethod
    def degrees(cls, *angles_deg: float) -> JointPose:
        """Create an ordered joint target from angles in degrees."""
        return cls(values_deg=tuple(float(a) for a in angles_deg))

    @classmethod
    def from_map(cls, joints_deg: Mapping[str, float]) -> JointPose:
        """Create a named joint target from a `{joint_name: deg}` mapping."""
        return cls(named_deg=tuple((str(k), float(v)) for k, v in joints_deg.items()))

    def as_payload(self) -> list[float] | dict[str, float]:
        """Return values formatted for `ArmClient.move_joints(..., units='deg')`."""
        if self.named_deg is not None:
            return dict(self.named_deg)
        assert self.values_deg is not None
        return list(self.values_deg)


@dataclass(frozen=True, slots=True)
class MotionSpeed:
    """Industrial motion pacing & velocity profile preset for smooth real-time motion."""

    name: str
    max_speed: float
    profile: ServiceProfile = "s_curve"
    duration_scale: float = 1.0
    base_speed_mps: float = 0.35
    angular_speed_deg_s: float = 65.0
    gripper_duration_s: float = 0.45

    PRECISION: ClassVar[MotionSpeed]
    NOMINAL: ClassVar[MotionSpeed]
    CRUISE: ClassVar[MotionSpeed]

    def __post_init__(self) -> None:
        spd = _require_finite("max_speed", self.max_speed)
        if spd <= 0.05 or spd > 1.0:
            raise ValueError("max_speed must be in (0.05, 1.0].")
        dur = _require_finite("duration_scale", self.duration_scale)
        if dur <= 0.0:
            raise ValueError("duration_scale must be positive.")
        if _require_finite("base_speed_mps", self.base_speed_mps) <= 0.0:
            raise ValueError("base_speed_mps must be positive.")
        if _require_finite("angular_speed_deg_s", self.angular_speed_deg_s) <= 0.0:
            raise ValueError("angular_speed_deg_s must be positive.")
        if _require_finite("gripper_duration_s", self.gripper_duration_s) < 0.0:
            raise ValueError("gripper_duration_s must be non-negative.")

    @classmethod
    def custom(
        cls,
        scale: float,
        *,
        profile: ServiceProfile = "s_curve",
        duration_scale: float = 1.0,
    ) -> MotionSpeed:
        """Create a custom speed profile with explicit speed scale `(0.05, 1.0]`."""
        clamped = max(0.08, min(1.0, _require_finite("scale", scale)))
        return cls(
            name=f"custom({clamped:.2f})",
            max_speed=clamped,
            profile=profile,
            duration_scale=duration_scale,
            base_speed_mps=round(0.15 + 0.65 * clamped, 3),
            angular_speed_deg_s=round(30.0 + 90.0 * clamped, 1),
            gripper_duration_s=round(max(0.2, 0.6 - 0.3 * clamped), 3),
        )

    def scaled(self, factor: float) -> MotionSpeed:
        """Return a new `MotionSpeed` scaled by a positive multiplier (e.g. CLI `--speed`)."""
        mult = _require_finite("factor", factor)
        if mult <= 0.0:
            raise ValueError("Speed factor must be positive.")
        next_speed = max(0.08, min(1.0, self.max_speed * mult))
        next_dur = max(0.25, min(4.0, self.duration_scale / mult))
        return MotionSpeed(
            name=self.name if abs(mult - 1.0) < 1e-6 else f"{self.name}x{mult:.2f}",
            max_speed=round(next_speed, 4),
            profile=self.profile,
            duration_scale=round(next_dur, 4),
            base_speed_mps=round(max(0.08, min(1.5, self.base_speed_mps * mult)), 4),
            angular_speed_deg_s=round(
                max(15.0, min(180.0, self.angular_speed_deg_s * mult)), 2
            ),
            gripper_duration_s=round(
                max(0.15, min(1.5, self.gripper_duration_s / mult)), 3
            ),
        )


MotionSpeed.PRECISION = MotionSpeed(
    name="precision",
    max_speed=0.28,
    profile="s_curve",
    duration_scale=1.55,
    base_speed_mps=0.22,
    angular_speed_deg_s=45.0,
    gripper_duration_s=0.55,
)
MotionSpeed.NOMINAL = MotionSpeed(
    name="nominal",
    max_speed=0.45,
    profile="s_curve",
    duration_scale=1.20,
    base_speed_mps=0.35,
    angular_speed_deg_s=65.0,
    gripper_duration_s=0.45,
)
MotionSpeed.CRUISE = MotionSpeed(
    name="cruise",
    max_speed=0.68,
    profile="toppra",
    duration_scale=1.00,
    base_speed_mps=0.55,
    angular_speed_deg_s=95.0,
    gripper_duration_s=0.35,
)


@dataclass(frozen=True, slots=True)
class Workpiece:
    """Declarative 3D workpiece descriptor for synchronized pick-and-place cells."""

    id: str
    size_m: tuple[float, float, float] = (0.048, 0.048, 0.048)
    color: str = "#2563eb"
    shape: Literal["box", "sphere", "cylinder"] = "box"
    label: str | None = None

    def __post_init__(self) -> None:
        if not self.id.strip():
            raise ValueError("Workpiece id must not be blank.")
        if len(self.size_m) != 3 or any(
            _require_finite("size_m", dim) <= 0.0 for dim in self.size_m
        ):
            raise ValueError("Workpiece size_m must contain 3 positive finite meters.")
        if _HEX_COLOR_RE.fullmatch(self.color) is None:
            raise ValueError(f"Workpiece color must be a #RRGGBB hex string, got {self.color!r}.")


@dataclass(frozen=True, slots=True)
class StepRecord:
    """Timing and outcome telemetry for one `async with cell.step(...)` block."""

    name: str
    status: Literal["ok", "failed"]
    duration_s: float
    error: str | None = None


@dataclass(frozen=True, slots=True)
class ProgramRunReport:
    """Structured execution summary returned by `HiyelxProgram.run_program`."""

    program_name: str
    machine_id: str
    address: str
    status: Literal["completed", "failed", "aborted"]
    duration_s: float
    steps: tuple[StepRecord, ...]
    safe_stopped: bool
    error: str | None = None


class RobotCell:
    """High-level smooth robotics controller bound to a connected `hiyelx.Machine`.

    Auto-discovers active arm, gripper, mobile base, and controllable target frame from the
    connected machine, enforces smooth S-curve real-time motion by default on StudioHost, and
    attaches structured step labels to every command streamed to Operate.
    """

    def __init__(
        self,
        machine: Machine,
        *,
        arm_id: str,
        gripper_id: str,
        base_id: str,
        target_frame: str,
        default_speed: MotionSpeed = MotionSpeed.NOMINAL,
        speed_scale: float = 1.0,
        realtime: bool = True,
        verbose: bool = True,
    ) -> None:
        self._machine = machine
        self._arm_id = arm_id
        self._gripper_id = gripper_id
        self._base_id = base_id
        self._target_frame = target_frame
        self._default_speed = default_speed
        self._speed_scale = _require_finite("speed_scale", speed_scale)
        if self._speed_scale <= 0.0:
            raise ValueError("speed_scale must be positive.")
        self._realtime = realtime
        self._verbose = verbose
        self._active_step: str | None = None
        self._step_records: list[StepRecord] = []
        self._run_id: str | None = None
        self._program_name: str | None = None

    @classmethod
    async def from_machine(
        cls,
        machine: Machine,
        *,
        arm_id: str | None = None,
        gripper_id: str | None = None,
        base_id: str | None = None,
        target_frame: str | None = None,
        default_speed: MotionSpeed = MotionSpeed.NOMINAL,
        speed_scale: float = 1.0,
        realtime: bool | None = None,
        verbose: bool = True,
    ) -> RobotCell:
        """Inspect the connected machine's resources/frames and build a configured `RobotCell`."""
        state = await machine.state()

        discovered_arm = next(
            (r.id for r in state.resources if r.model == "sim.arm" or r.model.startswith("arm.")),
            None,
        )
        discovered_gripper = next(
            (
                r.id
                for r in state.resources
                if r.model == "sim.gripper" or "gripper" in r.model or "gripper" in r.id
            ),
            None,
        )
        discovered_base = next(
            (
                r.id
                for r in state.resources
                if r.model == "sim.base" or r.model.startswith("base.") or "base" in r.id
            ),
            None,
        )

        resolved_arm = arm_id or discovered_arm or "arm-1"
        resolved_gripper = gripper_id or discovered_gripper or "gripper-1"
        resolved_base = base_id or discovered_base or "mobile-base"

        valid_frames = set(state.target_frames) | {"tool0", "ee_link"}
        if target_frame is not None and target_frame in valid_frames:
            resolved_frame = target_frame
        elif resolved_gripper in state.target_frames:
            resolved_frame = resolved_gripper
        elif state.target_frames:
            resolved_frame = state.target_frames[0]
        else:
            resolved_frame = "tool0"

        effective_realtime = machine.is_loopback if realtime is None else realtime
        return cls(
            machine,
            arm_id=resolved_arm,
            gripper_id=resolved_gripper,
            base_id=resolved_base,
            target_frame=resolved_frame,
            default_speed=default_speed,
            speed_scale=speed_scale,
            realtime=effective_realtime,
            verbose=verbose,
        )

    @property
    def machine(self) -> Machine:
        return self._machine

    @property
    def arm_id(self) -> str:
        return self._arm_id

    @property
    def gripper_id(self) -> str:
        return self._gripper_id

    @property
    def base_id(self) -> str:
        return self._base_id

    @property
    def target_frame(self) -> str:
        return self._target_frame

    @property
    def realtime(self) -> bool:
        return self._realtime

    @property
    def steps(self) -> tuple[StepRecord, ...]:
        return tuple(self._step_records)

    @property
    def arm(self) -> ArmClient:
        return self._machine.arm(self._arm_id)

    @property
    def gripper(self) -> GripperClient:
        return self._machine.gripper(self._gripper_id)

    @property
    def base(self) -> BaseClient:
        return self._machine.base(self._base_id)

    @property
    def motion(self) -> MotionClient:
        return self._machine.motion

    @property
    def world(self) -> WorldClient:
        return self._machine.world

    @property
    def poses(self) -> PosesClient:
        """Access the 5-slot named pose library synced with Studio Operate."""
        return self._machine.poses

    def _resolve_speed(self, speed: MotionSpeed | None) -> MotionSpeed:
        base = speed or self._default_speed
        return base.scaled(self._speed_scale) if abs(self._speed_scale - 1.0) > 1e-6 else base

    def _resolve_label(self, label: str | None, fallback: str) -> str:
        return label or self._active_step or fallback

    def _log(self, message: str) -> None:
        if self._verbose:
            ts = datetime.now().strftime("%H:%M:%S")
            print(f"[{ts}] {message}")

    async def begin_observe_run(self, program_name: str, *, summary: str | None = None) -> str:
        """Start an Observe Replay run session on local StudioHost and return its UUIDv4 run_id."""
        self._run_id = str(uuid.uuid4())
        self._program_name = program_name
        await self._emit_observe_event("start", summary=summary)
        return self._run_id

    async def finish_observe_run(
        self,
        status: Literal["completed", "failed", "aborted"],
        *,
        summary: str | None = None,
        fault_code: str | None = None,
    ) -> None:
        """Finalize the active Observe Replay run session on local StudioHost."""
        await self._emit_observe_event(
            "finish",
            status=status,
            summary=summary,
            fault_code=fault_code,
        )

    async def _emit_observe_event(
        self,
        event: str,
        *,
        step_name: str | None = None,
        status: str | None = None,
        summary: str | None = None,
        fault_code: str | None = None,
    ) -> None:
        if not self._machine.is_loopback or self._run_id is None:
            return
        payload: dict[str, object] = {
            "action": "record_run_event",
            "event": event,
            "run_id": self._run_id,
            "program_name": self._program_name or "hiyelx-program",
        }
        if step_name is not None:
            payload["step_name"] = step_name
        if status is not None:
            payload["status"] = status
        if summary is not None:
            payload["summary"] = summary[:160]
        if fault_code is not None:
            payload["fault_code"] = fault_code[:64]
        with contextlib.suppress(Exception):
            await self._machine.send_raw_command(payload)

    @contextlib.asynccontextmanager
    async def step(self, name: str) -> AsyncGenerator[None, None]:
        """Mark a named program phase; labels live Studio telemetry and records step duration."""
        cleaned = name.strip()
        if not cleaned:
            raise ValueError("Step name must not be blank.")
        prev_step = self._active_step
        self._active_step = cleaned
        t0 = time.perf_counter()
        self._log(f"▶ {cleaned}")
        try:
            yield
        except BaseException as exc:
            elapsed = round(time.perf_counter() - t0, 3)
            self._step_records.append(
                StepRecord(name=cleaned, status="failed", duration_s=elapsed, error=str(exc))
            )
            self._log(f"✗ {cleaned} failed ({elapsed:.2f}s): {exc}")
            await self._emit_observe_event(
                "step_failed",
                step_name=cleaned,
                summary=f"{cleaned} failed ({elapsed:.2f}s): {exc}",
                fault_code="MOTION_COLLISION"
                if "collision" in str(exc).lower()
                else "PROGRAM_STEP_FAILED",
            )
            raise
        else:
            elapsed = round(time.perf_counter() - t0, 3)
            self._step_records.append(StepRecord(name=cleaned, status="ok", duration_s=elapsed))
            self._log(f"✓ {cleaned} ({elapsed:.2f}s)")
            await self._emit_observe_event(
                "step_ok",
                step_name=cleaned,
                summary=f"{cleaned} completed ({elapsed:.2f}s)",
            )
        finally:
            self._active_step = prev_step

    async def state(self) -> MachineLiveState:
        """Read current live state snapshot from the connected machine."""
        return await self._machine.state()

    async def dwell(self, seconds: float) -> None:
        """Hold position smoothly for `seconds` (settling dwell for grasp/release)."""
        dur = _require_finite("seconds", seconds)
        if dur < 0.0:
            raise ValueError("dwell seconds must be non-negative.")
        if self._realtime and dur > 0.0:
            await asyncio.sleep(dur / max(0.25, self._speed_scale))

    async def move_to(
        self,
        pose: Pose3D,
        *,
        speed: MotionSpeed | None = None,
        frame: str | None = None,
        label: str | None = None,
        max_stream_points: int | None = None,
    ) -> StreamedMotionReport:
        """Plan and smoothly stream a collision-free 50 Hz trajectory to `pose`."""
        resolved_speed = self._resolve_speed(speed)
        roll_rad, pitch_rad, yaw_rad = pose.orientation_rad()
        return await self._machine.motion.plan_and_execute(
            pose.x,
            pose.y,
            pose.z,
            frame=frame or self._target_frame,
            roll=roll_rad,
            pitch=pitch_rad,
            yaw=yaw_rad,
            profile=resolved_speed.profile,
            max_speed=resolved_speed.max_speed,
            label=self._resolve_label(label, "move_to"),
            realtime=self._realtime,
            max_stream_points=max_stream_points,
            duration_scale=resolved_speed.duration_scale,
        )

    async def move_joints(
        self,
        pose: JointPose | Sequence[float] | Mapping[str, float],
        *,
        speed: MotionSpeed | None = None,
        duration_s: float | None = None,
        label: str | None = None,
    ) -> MachineLiveState:
        """Smoothly glide arm joints to `pose` using a minimum-jerk quintic S-curve."""
        resolved_speed = self._resolve_speed(speed)
        values = pose.as_payload() if isinstance(pose, JointPose) else pose
        return await self.arm.move_joints(
            values,
            units="deg",
            label=self._resolve_label(label, "move_joints"),
            smooth=True,
            duration_s=duration_s,
            speed=resolved_speed.max_speed,
            realtime=self._realtime,
        )

    async def home(
        self,
        *,
        speed: MotionSpeed | None = None,
        duration_s: float | None = None,
        label: str | None = None,
    ) -> MachineLiveState:
        """Smoothly glide all arm joints back to their zero home pose."""
        resolved_speed = self._resolve_speed(speed)
        return await self.arm.zero(
            smooth=True,
            duration_s=duration_s,
            speed=resolved_speed.max_speed,
            realtime=self._realtime,
            label=self._resolve_label(label, "home"),
        )

    async def go_to_pose(
        self,
        slot_or_name: int | str,
        *,
        speed: MotionSpeed | None = None,
        duration_s: float | None = None,
    ) -> MachineLiveState:
        """Smoothly glide to one of the 5 saved pose slots (by slot `1..5` or name)."""
        slot = await self._machine.poses.get(slot_or_name)
        label = self._resolve_label(f"pose:{slot.name}", f"pose:{slot.slot}")
        latest = await self._machine.state()
        if slot.base_pose_2d is not None:
            latest = await self.drive_to(
                Pose2D(
                    x=slot.base_pose_2d.x,
                    y=slot.base_pose_2d.y,
                    heading_deg=math.degrees(slot.base_pose_2d.theta),
                ),
                speed=speed,
                duration_s=duration_s,
                label=label,
            )
        if slot.joints_deg:
            latest = await self.move_joints(
                slot.joints_deg,
                speed=speed,
                duration_s=duration_s,
                label=label,
            )
        return latest

    async def save_pose(
        self,
        slot: int,
        name: str,
        pose: JointPose | Pose2D | Sequence[float] | Mapping[str, float] | None = None,
    ) -> SavedPoseSlot:
        """Save a pose (or capture the robot's current pose) into Operate slot `slot`."""
        if pose is None:
            return await self._machine.poses.save_current(slot, name)
        if isinstance(pose, Pose2D):
            return await self._machine.poses.save(
                slot,
                name,
                base_pose_2d=BasePose2D(x=pose.x, y=pose.y, theta=pose.heading_rad),
            )
        if isinstance(pose, JointPose):
            return await self._machine.poses.save(slot, name, joints_deg=pose.as_payload())
        return await self._machine.poses.save(slot, name, joints_deg=pose)

    async def add_pose(
        self,
        name: str,
        pose: JointPose | Pose2D | Sequence[float] | Mapping[str, float] | None = None,
    ) -> SavedPoseSlot:
        """Create or update a named custom pose (captures live pose when `pose` is omitted)."""
        if pose is None:
            return await self._machine.poses.add(name)
        if isinstance(pose, Pose2D):
            return await self._machine.poses.add(
                name,
                base_pose_2d=BasePose2D(x=pose.x, y=pose.y, theta=pose.heading_rad),
            )
        if isinstance(pose, JointPose):
            return await self._machine.poses.add(name, joints_deg=pose.as_payload())
        return await self._machine.poses.add(name, joints_deg=pose)

    async def delete_pose(self, slot_or_name: int | str) -> MachineLiveState:
        """Delete a custom saved pose by name or slot (built-in `Zero` is protected)."""
        return await self._machine.poses.delete(slot_or_name)

    async def drive_to(
        self,
        pose: Pose2D,
        *,
        speed: MotionSpeed | None = None,
        duration_s: float | None = None,
        label: str | None = None,
    ) -> MachineLiveState:
        """Smoothly drive a differential-drive mobile base to planar `pose`."""
        resolved_speed = self._resolve_speed(speed)
        return await self.base.move_to(
            pose.x,
            pose.y,
            pose.heading_rad,
            label=self._resolve_label(label, "drive_to"),
            smooth=True,
            speed_mps=resolved_speed.base_speed_mps,
            angular_speed_deg_s=resolved_speed.angular_speed_deg_s,
            duration_s=duration_s,
            realtime=self._realtime,
        )

    async def open_gripper(self, *, speed: MotionSpeed | None = None) -> MachineLiveState:
        """Smoothly open the active gripper."""
        resolved_speed = self._resolve_speed(speed)
        return await self.gripper.open(
            smooth=True,
            duration_s=resolved_speed.gripper_duration_s,
            realtime=self._realtime,
        )

    async def close_gripper(self, *, speed: MotionSpeed | None = None) -> MachineLiveState:
        """Smoothly close the active gripper."""
        resolved_speed = self._resolve_speed(speed)
        return await self.gripper.close(
            smooth=True,
            duration_s=resolved_speed.gripper_duration_s,
            realtime=self._realtime,
        )

    async def spawn(
        self,
        workpiece: Workpiece,
        *,
        at: Pose3D,
        color: str | None = None,
    ) -> MachineLiveState:
        """Spawn or reposition `workpiece` in the world coordinate frame."""
        return await self.world.set_box(
            workpiece.id,
            at.x,
            at.y,
            at.z,
            size_m=workpiece.size_m,
            shape=workpiece.shape,
            color=color or workpiece.color,
            label=workpiece.label or workpiece.id,
        )

    async def grasp(
        self,
        workpiece: Workpiece,
        *,
        z_offset_m: float | None = None,
        speed: MotionSpeed | None = None,
    ) -> MachineLiveState:
        """Smoothly close the gripper and attach `workpiece` to the gripper frame."""
        await self.close_gripper(speed=speed)
        offset = z_offset_m if z_offset_m is not None else round(workpiece.size_m[2] * 0.85, 4)
        return await self.world.attach_box(
            workpiece.id,
            parent=self._gripper_id,
            z_offset_m=offset,
            size_m=workpiece.size_m,
            color=workpiece.color,
            label=workpiece.label or workpiece.id,
        )

    async def release(
        self,
        workpiece: Workpiece,
        *,
        at: Pose3D,
        color: str | None = None,
        speed: MotionSpeed | None = None,
    ) -> MachineLiveState:
        """Smoothly open the gripper and place `workpiece` down onto the world frame."""
        await self.open_gripper(speed=speed)
        return await self.spawn(workpiece, at=at, color=color)

    async def clear_world(self) -> MachineLiveState:
        """Remove all dynamic world objects from the scene."""
        return await self.world.clear()

    async def load_environment(
        self,
        source: str | Path | WorkingEnvironmentSpec = "environment.yaml",
        *,
        clear_existing: bool = True,
    ) -> WorkingEnvironmentSpec:
        """Load a HIYELX `environment.yaml` v2 workcell into the live 3D scene & planner."""
        spec = await self.world.load_environment(source, clear_existing=clear_existing)
        if self._verbose:
            print(
                f"  [env] loaded {len(spec.workpieces)} workpiece(s), "
                f"{len(spec.obstacles)} obstacle(s), {len(spec.zones)} zone(s)"
            )
        return spec

    async def safe_stop(self, *, reason: str | None = None) -> MachineLiveState:
        """Engage immediate best-effort safe-stop on the connected machine."""
        return await self._machine.safe_stop(reason=reason)


class HiyelxProgram:
    """Base class defining the official HIYELX Python application lifecycle.

    Subclass `HiyelxProgram`, declare cell parameters & `run(self, cell: RobotCell)`,
    and call `MyProgram.execute()` from `if __name__ == "__main__":`.
    """

    name: ClassVar[str] = "hiyelx-program"
    default_speed: ClassVar[MotionSpeed] = MotionSpeed.NOMINAL
    target_frame: ClassVar[str | None] = None
    arm_id: ClassVar[str | None] = None
    gripper_id: ClassVar[str | None] = None
    base_id: ClassVar[str | None] = None

    async def setup(self, cell: RobotCell) -> None:
        """Optional pre-run initialization (spawn workpieces, open gripper, verify state)."""

    async def run(self, cell: RobotCell) -> None:
        """Primary robot task sequence. Subclasses must override this method."""
        raise NotImplementedError("HiyelxProgram subclasses must implement async def run(cell).")

    async def teardown(self, cell: RobotCell) -> None:
        """Optional clean shutdown sequence executed after `run()` completes normally."""

    async def on_error(self, cell: RobotCell, exc: BaseException) -> None:
        """Optional error hook executed right before automatic fail-closed `safe_stop()`."""

    async def run_program(
        self,
        machine: Machine,
        *,
        realtime: bool | None = None,
        speed_scale: float = 1.0,
        verbose: bool = True,
    ) -> ProgramRunReport:
        """Execute `setup -> run -> teardown` with guaranteed fail-closed `safe_stop()` on error."""
        t0 = time.perf_counter()
        cell = await RobotCell.from_machine(
            machine,
            arm_id=self.arm_id,
            gripper_id=self.gripper_id,
            base_id=self.base_id,
            target_frame=self.target_frame,
            default_speed=self.default_speed,
            speed_scale=speed_scale,
            realtime=realtime,
            verbose=verbose,
        )
        initial = await cell.state()
        await cell.begin_observe_run(
            self.name,
            summary=f"HIYELX program '{self.name}' started on {initial.machine_name}",
        )
        if verbose:
            print(
                f"HIYELX Program '{self.name}' · machine={initial.machine_name} "
                f"frame={cell.target_frame} speed={self.default_speed.name} "
                f"realtime={'on' if cell.realtime else 'off'}"
            )

        safe_stopped = False
        try:
            await self.setup(cell)
            await self.run(cell)
            await self.teardown(cell)
        except (asyncio.CancelledError, KeyboardInterrupt) as exc:
            with contextlib.suppress(Exception):
                await self.on_error(cell, exc)
            with contextlib.suppress(Exception):
                await cell.safe_stop(reason=f"{self.name} aborted by operator")
                safe_stopped = True
            await cell.finish_observe_run(
                "aborted",
                summary=f"Program '{self.name}' aborted by operator",
                fault_code="OPERATOR_ABORT",
            )
            return ProgramRunReport(
                program_name=self.name,
                machine_id=initial.machine_id,
                address=machine.address,
                status="aborted",
                duration_s=round(time.perf_counter() - t0, 3),
                steps=cell.steps,
                safe_stopped=safe_stopped,
                error="aborted",
            )
        except Exception as exc:
            with contextlib.suppress(Exception):
                await self.on_error(cell, exc)
            with contextlib.suppress(Exception):
                await cell.safe_stop(reason=f"{self.name} error: {exc}")
                safe_stopped = True
            await cell.finish_observe_run(
                "failed",
                summary=f"Program '{self.name}' failed: {exc}",
                fault_code="MOTION_COLLISION"
                if "collision" in str(exc).lower()
                else "PROGRAM_FAILED",
            )
            return ProgramRunReport(
                program_name=self.name,
                machine_id=initial.machine_id,
                address=machine.address,
                status="failed",
                duration_s=round(time.perf_counter() - t0, 3),
                steps=cell.steps,
                safe_stopped=safe_stopped,
                error=str(exc),
            )

        total_s = round(time.perf_counter() - t0, 3)
        await cell.finish_observe_run(
            "completed",
            summary=f"Program '{self.name}' completed cleanly in {total_s:.2f}s",
        )
        if verbose:
            print(f"Program '{self.name}' completed cleanly in {total_s:.2f}s.")
        return ProgramRunReport(
            program_name=self.name,
            machine_id=initial.machine_id,
            address=machine.address,
            status="completed",
            duration_s=total_s,
            steps=cell.steps,
            safe_stopped=False,
        )

    @classmethod
    def _build_arg_parser(cls) -> argparse.ArgumentParser:
        parser = argparse.ArgumentParser(
            prog=cls.name,
            description=f"Run HIYELX robot program '{cls.name}'.",
        )
        parser.add_argument(
            "--key",
            default="api-key.json",
            help="Path to local StudioHost api-key.json (default: api-key.json).",
        )
        parser.add_argument(
            "--config",
            default=None,
            help="Optional local robot.yaml path for direct headless execution.",
        )
        parser.add_argument(
            "--address",
            default=None,
            help="Optional explicit loopback StudioHost URL (http://127.0.0.1:<port>).",
        )
        parser.add_argument(
            "--speed",
            type=float,
            default=1.0,
            help="Global speed multiplier (e.g. 0.5 for half speed, 1.5 for faster).",
        )
        parser.add_argument(
            "--fast",
            action="store_true",
            help="Disable real-time motion pacing for rapid dry-run verification.",
        )
        parser.add_argument(
            "--quiet",
            action="store_true",
            help="Suppress timestamped step output.",
        )
        return parser

    @classmethod
    async def execute_async(cls, argv: Sequence[str] | None = None) -> ProgramRunReport:
        """Connect to the target machine and run this `HiyelxProgram` asynchronously."""
        args = cls._build_arg_parser().parse_args(list(argv) if argv is not None else None)
        if not math.isfinite(args.speed) or args.speed <= 0.0:
            raise MachineCommandError("--speed must be a positive finite number.")

        if args.config:
            machine = await Machine.connect(args.config)
        else:
            machine = await Machine.connect(args.address, api_key_file=Path(args.key))

        program = cls()
        async with machine:
            return await program.run_program(
                machine,
                realtime=False if args.fast else None,
                speed_scale=args.speed,
                verbose=not args.quiet,
            )

    @classmethod
    def execute(cls, argv: Sequence[str] | None = None) -> int:
        """Standard synchronous entrypoint (`if __name__ == '__main__': MyProgram.execute()`)."""
        try:
            report = asyncio.run(cls.execute_async(argv))
        except KeyboardInterrupt:
            print("Interrupted by operator.", file=sys.stderr)
            return 130
        except MachineClientError as exc:
            print(f"HIYELX connection/command error: {exc}", file=sys.stderr)
            return 1
        if report.status != "completed":
            if report.error:
                print(
                    f"HIYELX program '{report.program_name}' {report.status}: {report.error}",
                    file=sys.stderr,
                )
            return 1
        return 0


@dataclass(frozen=True, slots=True)
class SceneMetadata:
    """Declarative metadata attached to Python robot scene callables via `@hiyelx.scene`."""

    name: str
    description: str = ""


@overload
def scene[F: Callable[..., object]](func: F, /) -> F: ...


@overload
def scene[F: Callable[..., object]](
    *,
    name: str | None = None,
    description: str = "",
) -> Callable[[F], F]: ...


def scene[F: Callable[..., object]](
    func: F | None = None,
    /,
    *,
    name: str | None = None,
    description: str = "",
) -> F | Callable[[F], F]:
    """Mark an async or sync `RobotCell` function as a HIYELX Studio-discoverable scene.

    Supports both bare `@scene` and parameterized `@scene(name="...", description="...")`.
    """

    def _decorate(target: F) -> F:
        raw_name = (name or getattr(target, "__name__", "scene")).strip() or "scene"
        doc_first_line = ""
        raw_doc = getattr(target, "__doc__", None)
        if isinstance(raw_doc, str):
            for line in raw_doc.splitlines():
                stripped = line.strip()
                if stripped:
                    doc_first_line = stripped[:140]
                    break
        meta = SceneMetadata(
            name=raw_name[:64],
            description=(description.strip() or doc_first_line)[:140],
        )
        target.__hiyelx_scene__ = meta  # type: ignore[attr-defined]
        return target

    if func is not None:
        return _decorate(func)
    return _decorate


__all__ = [
    "HiyelxProgram",
    "JointPose",
    "MotionSpeed",
    "Pose2D",
    "Pose3D",
    "ProgramRunReport",
    "RobotCell",
    "SceneMetadata",
    "StepRecord",
    "Workpiece",
    "scene",
]
