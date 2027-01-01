"""HIYELX Forge local GPU offscreen RGB-D camera behind the HAL v2 ``Camera`` contract.

Guarantees 100% application-level API parity with physical USB/V4L2 cameras
(``OpenCvCamera``): zero MuJoCo or NumPy types escape this module. Supports seeded
visual Domain Randomization (lighting, camera extrinsics pose, FOV, RGB noise,
depth noise, and structured-light depth dropout) with bit-exact scene restoration
after every randomized render.
"""

from __future__ import annotations

import asyncio
import os
import struct
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field, replace
from math import cos, isfinite, radians, sin, sqrt, tan
from random import Random
from typing import Any, Literal, Protocol

from hiyelx.components import (
    Camera,
    CameraError,
    CameraFrame,
    CameraIntrinsics,
    DepthPixelFormat,
)
from hiyelx.resources import (
    DEFAULT_OPERATION_DEADLINES,
    BackendUnavailableError,
    OperationDeadlinePolicy,
    ResourceIdentity,
)

ForgeCameraColorFormat = Literal["rgb8", "bgr8", "gray8"]
_VALID_COLOR_FORMATS = frozenset({"rgb8", "bgr8", "gray8"})
_VALID_DEPTH_FORMATS = frozenset({"depth32f_m", "depth16_mm"})


class ForgeCameraError(CameraError):
    """Base error for HIYELX Forge offscreen RGB-D camera operations."""


class ForgeCameraRenderError(ForgeCameraError, BackendUnavailableError):
    """Raised when an offscreen GPU/EGL/Metal render or camera lookup fails."""


@dataclass(frozen=True, slots=True)
class CameraDomainRandomizationSpec:
    """Seeded visual Domain Randomization parameters for Sim-to-Real camera robustness."""

    enabled: bool = False
    seed: int = 42
    # Lighting randomization
    light_intensity_jitter: float = 0.0
    light_color_jitter: float = 0.0
    light_position_jitter_m: float = 0.0
    # Camera extrinsics / intrinsics randomization
    pose_position_jitter_m: float = 0.0
    pose_orientation_jitter_rad: float = 0.0
    fov_jitter_deg: float = 0.0
    # Sensor photometry & depth noise
    rgb_noise_std: float = 0.0
    brightness_jitter: float = 0.0
    depth_noise_std_m: float = 0.0
    depth_dropout_prob: float = 0.0

    def __post_init__(self) -> None:
        for label, value in (
            ("light_intensity_jitter", self.light_intensity_jitter),
            ("light_color_jitter", self.light_color_jitter),
            ("light_position_jitter_m", self.light_position_jitter_m),
            ("pose_position_jitter_m", self.pose_position_jitter_m),
            ("pose_orientation_jitter_rad", self.pose_orientation_jitter_rad),
            ("fov_jitter_deg", self.fov_jitter_deg),
            ("rgb_noise_std", self.rgb_noise_std),
            ("brightness_jitter", self.brightness_jitter),
            ("depth_noise_std_m", self.depth_noise_std_m),
            ("depth_dropout_prob", self.depth_dropout_prob),
        ):
            if not isfinite(value) or value < 0.0:
                raise ForgeCameraError(f"camera DR {label} must be finite and >= 0.0")
        if self.light_intensity_jitter > 0.95:
            raise ForgeCameraError("light_intensity_jitter must be <= 0.95")
        if self.light_color_jitter > 0.5:
            raise ForgeCameraError("light_color_jitter must be <= 0.5")
        if self.brightness_jitter > 0.95:
            raise ForgeCameraError("brightness_jitter must be <= 0.95")
        if self.depth_dropout_prob > 0.95:
            raise ForgeCameraError("depth_dropout_prob must be <= 0.95")


@dataclass(frozen=True, slots=True)
class ForgeCameraConfig:
    """Immutable configuration for one HIYELX Forge offscreen RGB / RGB-D camera."""

    camera_name: str = "world_overview"
    width: int = 320
    height: int = 240
    pixel_format: ForgeCameraColorFormat = "rgb8"
    include_depth: bool = True
    depth_format: DepthPixelFormat = "depth32f_m"
    min_depth_m: float = 0.02
    max_depth_m: float = 10.0
    domain_randomization: CameraDomainRandomizationSpec = field(
        default_factory=CameraDomainRandomizationSpec
    )

    def __post_init__(self) -> None:
        if not self.camera_name.strip():
            raise ForgeCameraError("camera_name must not be blank")
        if self.width <= 0 or self.height <= 0:
            raise ForgeCameraError("camera width and height must be > 0")
        if self.pixel_format not in _VALID_COLOR_FORMATS:
            raise ForgeCameraError(f"unsupported pixel_format {self.pixel_format!r}")
        if self.depth_format not in _VALID_DEPTH_FORMATS:
            raise ForgeCameraError(f"unsupported depth_format {self.depth_format!r}")
        if (
            not isfinite(self.min_depth_m)
            or not isfinite(self.max_depth_m)
            or self.min_depth_m <= 0.0
            or self.min_depth_m >= self.max_depth_m
        ):
            raise ForgeCameraError("camera depth range must satisfy 0 < min_depth_m < max_depth_m")


@dataclass(frozen=True, slots=True)
class ForgeCameraRenderResult:
    """Pure-Python rendered RGB + optional depth payload returned across the render seam."""

    rgb_bytes: bytes
    depth_bytes: bytes | None
    intrinsics: CameraIntrinsics


class ForgeCameraRenderBackend(Protocol):
    """Narrow blocking render seam keeping MuJoCo/OpenGL/NumPy out of ``ForgeCamera``."""

    def render(self, config: ForgeCameraConfig, rng: Random) -> ForgeCameraRenderResult: ...

    def close(self) -> None: ...


class ForgeSceneSource(Protocol):
    """Internal read-only handle providing live MuJoCo scene state to the offscreen renderer."""

    @property
    def render_lock(self) -> threading.RLock: ...

    def get_render_context(
        self,
    ) -> tuple[Any, Any, Any, Any, dict[str, int], tuple[int, ...]]:
        """Return ``(mj, np, model, data, camera_name_to_id, light_ids)``."""
        ...


def compute_pinhole_intrinsics(
    width: int,
    height: int,
    fovy_deg: float,
) -> CameraIntrinsics:
    """Compute exact pinhole ``CameraIntrinsics`` from resolution and vertical FOV."""
    clamped_fovy = max(5.0, min(170.0, fovy_deg))
    fy = (height * 0.5) / tan(radians(clamped_fovy) * 0.5)
    return CameraIntrinsics(
        width=width,
        height=height,
        fx=fy,
        fy=fy,
        cx=width * 0.5,
        cy=height * 0.5,
    )


def _rpy_to_quat_wxyz(roll: float, pitch: float, yaw: float) -> tuple[float, float, float, float]:
    cr, sr = cos(0.5 * roll), sin(0.5 * roll)
    cp, sp = cos(0.5 * pitch), sin(0.5 * pitch)
    cy, sy = cos(0.5 * yaw), sin(0.5 * yaw)
    w = cr * cp * cy + sr * sp * sy
    x = sr * cp * cy - cr * sp * sy
    y = cr * sp * cy + sr * cp * sy
    z = cr * cp * sy - sr * sp * cy
    norm = sqrt(w * w + x * x + y * y + z * z)
    if norm <= 1e-12:
        return (1.0, 0.0, 0.0, 0.0)
    return (w / norm, x / norm, y / norm, z / norm)


def _quat_mul_wxyz(
    a: tuple[float, float, float, float],
    b: tuple[float, float, float, float],
) -> tuple[float, float, float, float]:
    aw, ax, ay, az = a
    bw, bx, by, bz = b
    w = aw * bw - ax * bx - ay * by - az * bz
    x = aw * bx + ax * bw + ay * bz - az * by
    y = aw * by - ax * bz + ay * bw + az * bx
    z = aw * bz + ax * by - ay * bx + az * bw
    norm = sqrt(w * w + x * x + y * y + z * z)
    if norm <= 1e-12:
        return (1.0, 0.0, 0.0, 0.0)
    return (w / norm, x / norm, y / norm, z / norm)


def _ensure_safe_gl_environment() -> None:
    """Fail closed before invoking GLFW on headless Linux where glfwInit() can hang."""
    if not sys.platform.startswith("linux"):
        return
    gl_backend = os.environ.get("MUJOCO_GL", "").strip().lower()
    if gl_backend in {"osmesa", "egl"}:
        return
    if os.environ.get("DISPLAY") or os.environ.get("WAYLAND_DISPLAY"):
        return
    raise ForgeCameraRenderError(
        "Headless Linux detected without DISPLAY/WAYLAND_DISPLAY and without "
        "MUJOCO_GL=osmesa or MUJOCO_GL=egl; refusing to invoke GLFW offscreen context."
    )


class MuJoCoOffscreenRenderBackend:
    """Local GPU/EGL/Metal/OSMesa offscreen MuJoCo RGB-D renderer with exact DR restoration."""

    def __init__(self, scene_source: ForgeSceneSource) -> None:
        self._source = scene_source
        self._renderer: Any | None = None
        self._cached_model_id: int | None = None
        self._cached_dims: tuple[int, int] | None = None
        self._cached_thread_id: int | None = None

    def _ensure_renderer_locked(self, mj: Any, model: Any, width: int, height: int) -> Any:
        offwidth = int(model.vis.global_.offwidth)
        offheight = int(model.vis.global_.offheight)
        if width > offwidth or height > offheight:
            raise ForgeCameraRenderError(
                f"requested camera resolution {width}x{height} exceeds compiled MJCF "
                f"offscreen framebuffer {offwidth}x{offheight}"
            )
        _ensure_safe_gl_environment()
        model_id = id(model)
        thread_id = threading.get_ident()
        if (
            self._renderer is not None
            and self._cached_model_id == model_id
            and self._cached_dims == (width, height)
            and self._cached_thread_id == thread_id
        ):
            return self._renderer

        self._close_renderer_unlocked()
        try:
            self._renderer = mj.Renderer(model, height=height, width=width)
            self._cached_model_id = model_id
            self._cached_dims = (width, height)
            self._cached_thread_id = thread_id
            return self._renderer
        except Exception as exc:
            self._renderer = None
            self._cached_model_id = None
            self._cached_dims = None
            self._cached_thread_id = None
            raise ForgeCameraRenderError(
                f"failed to initialize MuJoCo offscreen GPU renderer ({width}x{height}): {exc}"
            ) from exc

    def _close_renderer_unlocked(self) -> None:
        if self._renderer is not None:
            try:
                self._renderer.close()
            except Exception:
                pass
            finally:
                self._renderer = None
                self._cached_model_id = None
                self._cached_dims = None
                self._cached_thread_id = None

    def close(self) -> None:
        with self._source.render_lock:
            self._close_renderer_unlocked()

    def render(self, config: ForgeCameraConfig, rng: Random) -> ForgeCameraRenderResult:
        with self._source.render_lock:
            mj, np, model, data, cam_map, light_ids = self._source.get_render_context()
            cam_id = cam_map.get(config.camera_name)
            if cam_id is None:
                # Fallback: allow direct MuJoCo XML camera name lookup
                direct_id = int(
                    mj.mj_name2id(model, mj.mjtObj.mjOBJ_CAMERA, config.camera_name)
                )
                if direct_id < 0:
                    available = ", ".join(sorted(cam_map.keys())) or "none"
                    raise ForgeCameraRenderError(
                        f"unknown Forge camera {config.camera_name!r} (available: {available})"
                    )
                cam_id = direct_id

            renderer = self._ensure_renderer_locked(mj, model, config.width, config.height)
            dr = config.domain_randomization

            # Snapshot nominal camera & lighting state so DR never leaks into physics/scene
            saved_cam_pos = model.cam_pos[cam_id].copy()
            saved_cam_quat = model.cam_quat[cam_id].copy()
            saved_cam_fovy = float(model.cam_fovy[cam_id])
            saved_headlight = model.vis.headlight.diffuse.copy()
            saved_lights: list[tuple[int, Any, Any]] = [
                (lid, model.light_pos[lid].copy(), model.light_diffuse[lid].copy())
                for lid in light_ids
            ]

            mutated_scene = False
            try:
                if dr.enabled:
                    mutated_scene = self._apply_scene_randomization_locked(
                        mj, model, data, cam_id, light_ids, dr, rng
                    )

                effective_fovy = float(model.cam_fovy[cam_id])
                intrinsics = compute_pinhole_intrinsics(
                    config.width, config.height, effective_fovy
                )

                np_rng = np.random.default_rng(rng.randrange(0, 1 << 32))

                # 1. RGB offscreen pass
                renderer.disable_depth_rendering()
                renderer.update_scene(data, camera=cam_id)
                rgb_arr: Any = renderer.render()
                rgb_bytes = self._postprocess_rgb(np, rgb_arr, config, dr, rng, np_rng)

                # 2. Optional metric Depth offscreen pass
                depth_bytes: bytes | None = None
                if config.include_depth:
                    renderer.enable_depth_rendering()
                    try:
                        renderer.update_scene(data, camera=cam_id)
                        depth_arr: Any = renderer.render()
                    finally:
                        renderer.disable_depth_rendering()
                    depth_bytes = self._postprocess_depth(np, depth_arr, config, dr, np_rng)

                return ForgeCameraRenderResult(
                    rgb_bytes=rgb_bytes,
                    depth_bytes=depth_bytes,
                    intrinsics=intrinsics,
                )
            except ForgeCameraRenderError:
                raise
            except Exception as exc:
                raise ForgeCameraRenderError(
                    f"MuJoCo offscreen render failed for camera {config.camera_name!r}: {exc}"
                ) from exc
            finally:
                if mutated_scene:
                    model.cam_pos[cam_id][:] = saved_cam_pos
                    model.cam_quat[cam_id][:] = saved_cam_quat
                    model.cam_fovy[cam_id] = saved_cam_fovy
                    model.vis.headlight.diffuse[:] = saved_headlight
                    for lid, lpos, ldiff in saved_lights:
                        model.light_pos[lid][:] = lpos
                        model.light_diffuse[lid][:] = ldiff
                    mj.mj_forward(model, data)

    @staticmethod
    def _apply_scene_randomization_locked(
        mj: Any,
        model: Any,
        data: Any,
        cam_id: int,
        light_ids: tuple[int, ...],
        dr: CameraDomainRandomizationSpec,
        rng: Random,
    ) -> bool:
        mutated = False
        if dr.pose_position_jitter_m > 0.0:
            pj = dr.pose_position_jitter_m
            model.cam_pos[cam_id][0] += rng.uniform(-pj, pj)
            model.cam_pos[cam_id][1] += rng.uniform(-pj, pj)
            model.cam_pos[cam_id][2] += rng.uniform(-pj, pj)
            mutated = True
        if dr.pose_orientation_jitter_rad > 0.0:
            oj = dr.pose_orientation_jitter_rad
            delta_q = _rpy_to_quat_wxyz(
                rng.uniform(-oj, oj),
                rng.uniform(-oj, oj),
                rng.uniform(-oj, oj),
            )
            base_q = (
                float(model.cam_quat[cam_id][0]),
                float(model.cam_quat[cam_id][1]),
                float(model.cam_quat[cam_id][2]),
                float(model.cam_quat[cam_id][3]),
            )
            new_q = _quat_mul_wxyz(base_q, delta_q)
            model.cam_quat[cam_id][0] = new_q[0]
            model.cam_quat[cam_id][1] = new_q[1]
            model.cam_quat[cam_id][2] = new_q[2]
            model.cam_quat[cam_id][3] = new_q[3]
            mutated = True
        if dr.fov_jitter_deg > 0.0:
            fj = dr.fov_jitter_deg
            new_fovy = float(model.cam_fovy[cam_id]) + rng.uniform(-fj, fj)
            model.cam_fovy[cam_id] = max(10.0, min(150.0, new_fovy))
            mutated = True
        if (
            dr.light_intensity_jitter > 0.0
            or dr.light_color_jitter > 0.0
            or dr.light_position_jitter_m > 0.0
        ):
            ij = dr.light_intensity_jitter
            cj = dr.light_color_jitter
            lpj = dr.light_position_jitter_m
            head_scale = 1.0 + rng.uniform(-ij, ij) if ij > 0.0 else 1.0
            for ch in range(3):
                tint = 1.0 + rng.uniform(-cj, cj) if cj > 0.0 else 1.0
                val = float(model.vis.headlight.diffuse[ch]) * head_scale * tint
                model.vis.headlight.diffuse[ch] = max(0.05, min(2.0, val))
            for lid in light_ids:
                scale = 1.0 + rng.uniform(-ij, ij) if ij > 0.0 else 1.0
                for ch in range(3):
                    tint = 1.0 + rng.uniform(-cj, cj) if cj > 0.0 else 1.0
                    val = float(model.light_diffuse[lid][ch]) * scale * tint
                    model.light_diffuse[lid][ch] = max(0.05, min(2.0, val))
                if lpj > 0.0:
                    model.light_pos[lid][0] += rng.uniform(-lpj, lpj)
                    model.light_pos[lid][1] += rng.uniform(-lpj, lpj)
                    model.light_pos[lid][2] += rng.uniform(-lpj, lpj)
            mutated = True
        if mutated:
            mj.mj_forward(model, data)
        return mutated

    @staticmethod
    def _postprocess_rgb(
        np: Any,
        rgb_arr: Any,
        config: ForgeCameraConfig,
        dr: CameraDomainRandomizationSpec,
        rng: Random,
        np_rng: Any,
    ) -> bytes:
        needs_float = dr.enabled and (dr.brightness_jitter > 0.0 or dr.rgb_noise_std > 0.0)
        if needs_float:
            work = rgb_arr.astype(np.float32)
            if dr.brightness_jitter > 0.0:
                gain = 1.0 + rng.uniform(-dr.brightness_jitter, dr.brightness_jitter)
                work = work * gain
            if dr.rgb_noise_std > 0.0:
                work = work + np_rng.normal(0.0, dr.rgb_noise_std, size=work.shape)
            rgb_u8 = np.clip(np.rint(work), 0.0, 255.0).astype(np.uint8)
        else:
            rgb_u8 = np.ascontiguousarray(rgb_arr, dtype=np.uint8)

        if config.pixel_format == "bgr8":
            out = np.ascontiguousarray(rgb_u8[:, :, ::-1], dtype=np.uint8)
        elif config.pixel_format == "gray8":
            luma = (
                0.299 * rgb_u8[:, :, 0]
                + 0.587 * rgb_u8[:, :, 1]
                + 0.114 * rgb_u8[:, :, 2]
            )
            out = np.ascontiguousarray(np.clip(np.rint(luma), 0.0, 255.0), dtype=np.uint8)
        else:
            out = np.ascontiguousarray(rgb_u8, dtype=np.uint8)
        return bytes(out.tobytes())

    @staticmethod
    def _postprocess_depth(
        np: Any,
        depth_arr: Any,
        config: ForgeCameraConfig,
        dr: CameraDomainRandomizationSpec,
        np_rng: Any,
    ) -> bytes:
        depth = np.ascontiguousarray(depth_arr, dtype=np.float32).copy()
        valid = (
            np.isfinite(depth)
            & (depth >= config.min_depth_m)
            & (depth <= config.max_depth_m)
        )
        depth[~valid] = 0.0
        if dr.enabled:
            if dr.depth_noise_std_m > 0.0:
                noise = np_rng.normal(0.0, dr.depth_noise_std_m, size=depth.shape).astype(
                    np.float32
                )
                depth[valid] = np.clip(
                    depth[valid] + noise[valid],
                    config.min_depth_m,
                    config.max_depth_m,
                )
            if dr.depth_dropout_prob > 0.0:
                drop_mask = np_rng.random(size=depth.shape) < dr.depth_dropout_prob
                depth[drop_mask] = 0.0

        if config.depth_format == "depth16_mm":
            mm = np.clip(np.rint(depth * 1000.0), 0.0, 65535.0).astype("<u2")
            return bytes(np.ascontiguousarray(mm).tobytes())
        return bytes(np.ascontiguousarray(depth, dtype="<f4").tobytes())


class SyntheticForgeCameraRenderBackend:
    """Pure-Python deterministic render backend for headless CI without OpenGL/EGL."""

    def __init__(
        self,
        *,
        base_fovy_deg: float = 60.0,
        base_depth_m: float = 0.85,
        fail_render: bool = False,
    ) -> None:
        self._base_fovy_deg = base_fovy_deg
        self._base_depth_m = base_depth_m
        self.fail_render = fail_render
        self.render_count = 0
        self.closed = False

    def render(self, config: ForgeCameraConfig, rng: Random) -> ForgeCameraRenderResult:
        if self.fail_render:
            raise ForgeCameraRenderError("simulated Forge offscreen render failure")
        self.render_count += 1
        dr = config.domain_randomization
        fovy = self._base_fovy_deg
        if dr.enabled and dr.fov_jitter_deg > 0.0:
            fovy = max(10.0, min(150.0, fovy + rng.uniform(-dr.fov_jitter_deg, dr.fov_jitter_deg)))
        intrinsics = compute_pinhole_intrinsics(config.width, config.height, fovy)

        gain = (
            1.0 + rng.uniform(-dr.brightness_jitter, dr.brightness_jitter)
            if (dr.enabled and dr.brightness_jitter > 0.0)
            else 1.0
        )
        pose_shift = (
            int(round(rng.uniform(-dr.pose_position_jitter_m, dr.pose_position_jitter_m) * 400.0))
            if (dr.enabled and dr.pose_position_jitter_m > 0.0)
            else 0
        )
        light_scale = (
            1.0 + rng.uniform(-dr.light_intensity_jitter, dr.light_intensity_jitter)
            if (dr.enabled and dr.light_intensity_jitter > 0.0)
            else 1.0
        )

        num_pixels = config.width * config.height
        rgb_buf = bytearray()
        for idx in range(num_pixels):
            base_r = ((idx + pose_shift + self.render_count * 7) % 200) + 25
            base_g = ((idx * 3 + 60) % 200) + 20
            base_b = ((idx * 5 + 110) % 200) + 15
            if dr.enabled and dr.rgb_noise_std > 0.0:
                noise_r = rng.gauss(0.0, dr.rgb_noise_std)
                noise_g = rng.gauss(0.0, dr.rgb_noise_std)
                noise_b = rng.gauss(0.0, dr.rgb_noise_std)
            else:
                noise_r = noise_g = noise_b = 0.0
            r = max(0, min(255, int(round(base_r * gain * light_scale + noise_r))))
            g = max(0, min(255, int(round(base_g * gain * light_scale + noise_g))))
            b = max(0, min(255, int(round(base_b * gain * light_scale + noise_b))))
            if config.pixel_format == "rgb8":
                rgb_buf.extend((r, g, b))
            elif config.pixel_format == "bgr8":
                rgb_buf.extend((b, g, r))
            else:
                luma = max(0, min(255, int(round(0.299 * r + 0.587 * g + 0.114 * b))))
                rgb_buf.append(luma)

        depth_bytes: bytes | None = None
        if config.include_depth:
            depths: list[float] = []
            for idx in range(num_pixels):
                d = self._base_depth_m + 0.001 * (idx % max(1, config.width))
                if dr.enabled:
                    if dr.depth_noise_std_m > 0.0:
                        d += rng.gauss(0.0, dr.depth_noise_std_m)
                    if dr.depth_dropout_prob > 0.0 and rng.random() < dr.depth_dropout_prob:
                        d = 0.0
                if d != 0.0:
                    d = max(config.min_depth_m, min(config.max_depth_m, d))
                depths.append(d)
            if config.depth_format == "depth16_mm":
                packed = [max(0, min(65535, int(round(d * 1000.0)))) for d in depths]
                depth_bytes = struct.pack(f"<{num_pixels}H", *packed)
            else:
                depth_bytes = struct.pack(f"<{num_pixels}f", *depths)

        return ForgeCameraRenderResult(
            rgb_bytes=bytes(rgb_buf),
            depth_bytes=depth_bytes,
            intrinsics=intrinsics,
        )

    def close(self) -> None:
        self.closed = True


class ForgeCamera(Camera):
    """HAL v2 ``Camera`` backed by ``HIYELX Forge`` GPU offscreen RGB-D rendering.

    Preserves 100% application-level API parity with physical ``OpenCvCamera``.
    """

    def __init__(
        self,
        identity: ResourceIdentity,
        config: ForgeCameraConfig,
        render_backend: ForgeCameraRenderBackend,
        *,
        deadline_policy: OperationDeadlinePolicy = DEFAULT_OPERATION_DEADLINES,
    ) -> None:
        super().__init__(
            identity,
            has_depth=config.include_depth,
            deadline_policy=deadline_policy,
        )
        self._config = config
        self._render_backend = render_backend
        self._rng = Random(config.domain_randomization.seed)
        self._frame_counter = 0
        self._operation_lock = asyncio.Lock()
        self._executor: ThreadPoolExecutor | None = None

    def _get_executor(self) -> ThreadPoolExecutor:
        if self._executor is None:
            # Pin all GL/OSMesa/EGL render & close calls to one dedicated worker thread
            # so offscreen OpenGL contexts stay thread-affine with zero rebuild churn.
            self._executor = ThreadPoolExecutor(
                max_workers=1,
                thread_name_prefix=f"hiyelx-forge-cam-{self.identity.value}",
            )
        return self._executor

    @property
    def config(self) -> ForgeCameraConfig:
        return self._config

    def set_domain_randomization(self, spec: CameraDomainRandomizationSpec) -> None:
        """Update visual Domain Randomization parameters and re-seed RNG cleanly."""
        self._config = replace(self._config, domain_randomization=spec)
        self._rng = Random(spec.seed)

    def reset_randomization(self, *, seed: int | None = None) -> None:
        """Reset visual Domain Randomization PRNG for deterministic episode replay."""
        effective_seed = (
            self._config.domain_randomization.seed if seed is None else seed
        )
        self._rng = Random(effective_seed)

    async def _on_start(self) -> None:
        self._get_executor()
        return None

    async def _capture_frame(self) -> CameraFrame:
        async with self._operation_lock:
            active_cfg = self._config
            loop = asyncio.get_running_loop()
            result = await loop.run_in_executor(
                self._get_executor(),
                self._render_backend.render,
                active_cfg,
                self._rng,
            )
            frame_id = self._frame_counter
            self._frame_counter += 1
            return CameraFrame(
                width=active_cfg.width,
                height=active_cfg.height,
                pixel_format=active_cfg.pixel_format,
                data=result.rgb_bytes,
                timestamp_monotonic_s=time.monotonic(),
                frame_id=frame_id,
                intrinsics=result.intrinsics,
                depth_data=result.depth_bytes,
                depth_format=active_cfg.depth_format if active_cfg.include_depth else None,
            )

    async def _on_shutdown(self) -> None:
        async with self._operation_lock:
            executor = self._executor
            self._executor = None
            if executor is not None:
                try:
                    loop = asyncio.get_running_loop()
                    await loop.run_in_executor(executor, self._render_backend.close)
                finally:
                    executor.shutdown(wait=True)
            else:
                await asyncio.to_thread(self._render_backend.close)
