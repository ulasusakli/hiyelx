"""Tests for Faz 3.1: HIYELX Forge local GPU offscreen RGB-D camera & visual DR."""

from __future__ import annotations

import struct
import threading
from math import isclose
from pathlib import Path
from random import Random

import pytest

from hiyelx.components import Camera, CameraFrame
from hiyelx.config.v2.models import ComponentDefinition, RobotConfig, RobotMetadata
from hiyelx.core import ComponentCapability, ComponentCategory
from hiyelx.design.hub_twins import generate_so101_feetech_config, write_lerobot_so101_twin
from hiyelx.drivers.camera import FakeCameraTransport, OpenCvCamera, OpenCvCameraSettings
from hiyelx.resources import LifecycleState, ResourceIdentity
from hiyelx.sdk import run_camera_compliance
from hiyelx.simulation import (
    CameraDomainRandomizationSpec,
    ForgeCamera,
    ForgeCameraConfig,
    ForgeCameraError,
    ForgeCameraRenderError,
    HIYELXForgeBackend,
    MuJoCoSimulationBackend,
    SceneObstacle,
    SyntheticForgeCameraRenderBackend,
    compile_robot_to_mjcf,
    compute_pinhole_intrinsics,
    is_mujoco_available,
)
from hiyelx.simulation.forge.camera import (
    _ensure_safe_gl_environment,  # pyright: ignore[reportPrivateUsage]
)


async def _vendor_neutral_camera_app(camera: Camera) -> tuple[CameraFrame, CameraFrame]:
    """Application-level consumer using ONLY the HAL v2 ``Camera`` contract."""
    await camera.start()
    try:
        frame0 = await camera.capture_frame()
        frame1 = await camera.capture_frame()
        return (frame0, frame1)
    finally:
        await camera.shutdown()


def test_forge_camera_config_and_dr_validation() -> None:
    intr = compute_pinhole_intrinsics(320, 240, 60.0)
    assert intr.width == 320
    assert intr.height == 240
    assert isclose(intr.cx, 160.0)
    assert isclose(intr.cy, 120.0)
    assert isclose(intr.fx, intr.fy)
    assert intr.fy > 200.0

    with pytest.raises(ForgeCameraError):
        ForgeCameraConfig(camera_name="   ")
    with pytest.raises(ForgeCameraError):
        ForgeCameraConfig(width=0, height=240)
    with pytest.raises(ForgeCameraError):
        ForgeCameraConfig(min_depth_m=2.0, max_depth_m=1.0)
    with pytest.raises(ForgeCameraError):
        CameraDomainRandomizationSpec(light_intensity_jitter=0.99)
    with pytest.raises(ForgeCameraError):
        CameraDomainRandomizationSpec(depth_dropout_prob=0.99)
    with pytest.raises(ForgeCameraError):
        CameraDomainRandomizationSpec(rgb_noise_std=-1.0)


def test_headless_linux_gl_guard_fails_closed_without_osmesa_or_egl(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr("hiyelx.simulation.forge.camera.sys.platform", "linux")
    monkeypatch.delenv("MUJOCO_GL", raising=False)
    monkeypatch.delenv("DISPLAY", raising=False)
    monkeypatch.delenv("WAYLAND_DISPLAY", raising=False)
    with pytest.raises(ForgeCameraRenderError, match="MUJOCO_GL=osmesa"):
        _ensure_safe_gl_environment()

    monkeypatch.setenv("MUJOCO_GL", "osmesa")
    _ensure_safe_gl_environment()

    monkeypatch.setenv("MUJOCO_GL", "egl")
    _ensure_safe_gl_environment()

    monkeypatch.delenv("MUJOCO_GL", raising=False)
    monkeypatch.setenv("DISPLAY", ":99")
    _ensure_safe_gl_environment()


async def test_forge_camera_pins_renders_and_close_to_one_worker_thread() -> None:
    seen_threads: list[int] = []
    delegate = SyntheticForgeCameraRenderBackend()

    class _ThreadRecordingBackend:
        def render(
            self,
            config: ForgeCameraConfig,
            rng: Random,
        ) -> object:
            seen_threads.append(threading.get_ident())
            return delegate.render(config, rng)

        def close(self) -> None:
            seen_threads.append(threading.get_ident())
            delegate.close()

    cam = ForgeCamera(
        ResourceIdentity("thread_cam"),
        ForgeCameraConfig(camera_name="world_overview", width=16, height=12),
        _ThreadRecordingBackend(),  # type: ignore[arg-type]
    )
    await cam.start()
    _ = await cam.capture_frame()
    _ = await cam.capture_frame()
    _ = await cam.capture_frame()
    await cam.shutdown()

    assert len(seen_threads) == 4
    assert len(set(seen_threads)) == 1


def test_mjcf_compiler_emits_design_vision_mounts_explicit_cameras_and_lights(
    tmp_path: Path,
) -> None:
    design = write_lerobot_so101_twin(tmp_path / "so101")
    cfg = generate_so101_feetech_config(design, backend="sim")
    compiled = compile_robot_to_mjcf(cfg, design=design)

    cam_names = {c.camera_name for c in compiled.cameras}
    assert "wrist_camera_mount" in cam_names
    assert "overhead_camera_mount" in cam_names
    assert "ee_camera" in cam_names
    assert "world_overview" in cam_names
    assert compiled.light_names == ("forge_key_light", "forge_fill_light")
    assert 'offwidth="1280" offheight="720"' in compiled.xml
    assert 'name="forge_key_light"' in compiled.xml
    assert 'name="cam_wrist_camera_mount"' in compiled.xml

    # Non-design config with an explicit VISION component also compiles a camera
    simple_cfg = RobotConfig(
        backend="sim",
        physics_engine="mujoco",
        robot=RobotMetadata(id="arm_vis", name="Arm Vision"),
        components=[
            ComponentDefinition(
                id=ResourceIdentity("joint_1"),
                category=ComponentCategory.ACTUATOR,
                model="sim.servo",
            ),
            ComponentDefinition(
                id=ResourceIdentity("table_cam"),
                category=ComponentCategory.VISION,
                model="camera.opencv",
                settings={"fovy_deg": 70.0},
            ),
        ],
    )
    compiled_simple = compile_robot_to_mjcf(simple_cfg)
    simple_cams = {c.camera_name for c in compiled_simple.cameras}
    assert {"ee_camera", "world_overview", "table_cam"} <= simple_cams


async def test_synthetic_forge_camera_hal_v2_compliance_and_sim_to_real_parity() -> None:
    # 1. Identical application code runs on BOTH physical OpenCvCamera and ForgeCamera
    phys_cam = OpenCvCamera(
        ResourceIdentity("wrist_cam"),
        OpenCvCameraSettings(width=32, height=24, pixel_format="rgb8", fx=28.0, fy=28.0),
        FakeCameraTransport(),
    )
    sim_backend = SyntheticForgeCameraRenderBackend()
    sim_cam = ForgeCamera(
        ResourceIdentity("wrist_cam"),
        ForgeCameraConfig(
            camera_name="wrist_camera_mount",
            width=32,
            height=24,
            pixel_format="rgb8",
            include_depth=True,
            depth_format="depth16_mm",
        ),
        sim_backend,
    )

    assert ComponentCapability.HAS_DEPTH_FRAME in sim_cam.capabilities
    assert ComponentCapability.HAS_RGB_FRAME in sim_cam.capabilities

    p0, p1 = await _vendor_neutral_camera_app(phys_cam)
    s0, s1 = await _vendor_neutral_camera_app(sim_cam)

    assert type(p0) is CameraFrame and type(s0) is CameraFrame
    assert (p0.width, p0.height, p0.pixel_format) == (s0.width, s0.height, s0.pixel_format)
    assert len(p0.data) == len(s0.data) == 32 * 24 * 3
    assert s0.depth_data is not None and s0.depth_format == "depth16_mm"
    assert len(s0.depth_data) == 32 * 24 * 2
    assert s1.frame_id == 1 and p1.frame_id == 1
    assert sim_backend.closed is True

    # 2. Full HAL v2 compliance suite across formats & deterministic seeded DR
    dr_spec = CameraDomainRandomizationSpec(
        enabled=True,
        seed=123,
        light_intensity_jitter=0.3,
        pose_position_jitter_m=0.01,
        fov_jitter_deg=3.0,
        rgb_noise_std=4.0,
        brightness_jitter=0.15,
        depth_noise_std_m=0.01,
        depth_dropout_prob=0.1,
    )
    for fmt, dfmt in (("rgb8", "depth32f_m"), ("bgr8", "depth16_mm"), ("gray8", "depth32f_m")):
        cam = ForgeCamera(
            ResourceIdentity(f"forge_{fmt}"),
            ForgeCameraConfig(
                width=24,
                height=16,
                pixel_format=fmt,  # type: ignore[arg-type]
                include_depth=True,
                depth_format=dfmt,  # type: ignore[arg-type]
                domain_randomization=dr_spec,
            ),
            SyntheticForgeCameraRenderBackend(),
        )
        report = await run_camera_compliance(cam)
        assert report.component_kind == "camera"
        assert report.final_lifecycle is LifecycleState.STOPPED

    # 3. Failure path propagates ForgeCameraRenderError cleanly
    failing_cam = ForgeCamera(
        ResourceIdentity("failing_cam"),
        ForgeCameraConfig(width=16, height=16),
        SyntheticForgeCameraRenderBackend(fail_render=True),
    )
    await failing_cam.start()
    with pytest.raises(ForgeCameraRenderError):
        await failing_cam.capture_frame()
    await failing_cam.shutdown()


@pytest.mark.skipif(not is_mujoco_available(), reason="requires optional hiyelx[mujoco]")
async def test_real_mujoco_gpu_offscreen_rgbd_camera_and_domain_randomization(
    tmp_path: Path,
) -> None:
    design = write_lerobot_so101_twin(tmp_path / "so101")
    cfg = generate_so101_feetech_config(design, backend="sim")
    forge = HIYELXForgeBackend(
        cfg,
        design=design,
        obstacles=(
            SceneObstacle(
                id="red_block",
                label="Target Block",
                position_xyz=(0.24, 0.0, 0.08),
                size_xyz=(0.08, 0.08, 0.08),
            ),
        ),
    )
    try:
        assert "wrist_camera_mount" in forge.camera_names
        assert "overhead_camera_mount" in forge.camera_names
        assert "world_overview" in forge.camera_names

        # 1. Real HAL v2 compliance on MuJoCo GPU offscreen renderer
        wrist_cam = forge.create_camera(
            "wrist_camera_mount",
            config=ForgeCameraConfig(
                camera_name="wrist_camera_mount",
                width=96,
                height=72,
                pixel_format="rgb8",
                include_depth=True,
                depth_format="depth32f_m",
            ),
        )
        try:
            compliance = await run_camera_compliance(wrist_cam)
        except ForgeCameraRenderError as exc:
            pytest.skip(f"headless GL context unavailable on this host: {exc}")
        assert compliance.final_lifecycle is LifecycleState.STOPPED

        # 2. Verify real RGB + Depth bytes, zero SDK leakage, and pose-dependent view change
        cam_cfg = ForgeCameraConfig(
            camera_name="wrist_camera_mount",
            width=80,
            height=60,
            pixel_format="rgb8",
            include_depth=True,
            depth_format="depth32f_m",
        )
        frame_pose_a = forge.render_camera_frame(cam_cfg)
        assert type(frame_pose_a.data) is bytes
        assert type(frame_pose_a.depth_data) is bytes
        assert len(frame_pose_a.data) == 80 * 60 * 3
        assert len(frame_pose_a.depth_data) == 80 * 60 * 4
        assert frame_pose_a.intrinsics is not None
        assert frame_pose_a.intrinsics.width == 80
        # Non-trivial rendered pixels (not blank black/white)
        assert min(frame_pose_a.data) < max(frame_pose_a.data)
        depths_a = struct.unpack(f"<{80 * 60}f", frame_pose_a.depth_data)
        assert any(0.02 <= d <= 10.0 for d in depths_a)

        # Move robot joints -> wrist-mounted camera moves -> rendered RGB & Depth change!
        forge.set_joint_positions_direct({"shoulder_pan": 0.9, "shoulder_lift": -0.4})
        frame_pose_b = forge.render_camera_frame(cam_cfg)
        assert frame_pose_b.data != frame_pose_a.data
        assert frame_pose_b.depth_data != frame_pose_a.depth_data

        # Also test bgr8 + depth16_mm & gray8 formats
        bgr_frame = forge.render_camera_frame(
            ForgeCameraConfig(
                camera_name="world_overview",
                width=64,
                height=48,
                pixel_format="bgr8",
                include_depth=True,
                depth_format="depth16_mm",
            )
        )
        assert len(bgr_frame.data) == 64 * 48 * 3
        assert bgr_frame.depth_data is not None and len(bgr_frame.depth_data) == 64 * 48 * 2
        depth_mm_vals = struct.unpack(f"<{64 * 48}H", bgr_frame.depth_data)
        assert any(v > 0 for v in depth_mm_vals)

        gray_frame = forge.render_camera_frame(
            ForgeCameraConfig(
                camera_name="overhead_camera_mount",
                width=64,
                height=48,
                pixel_format="gray8",
                include_depth=False,
            )
        )
        assert len(gray_frame.data) == 64 * 48
        assert gray_frame.depth_data is None

        # 3. Visual Domain Randomization: deterministic seeding, visual delta, & bit-exact restore
        nominal_cfg = ForgeCameraConfig(
            camera_name="world_overview",
            width=64,
            height=48,
            pixel_format="rgb8",
            include_depth=True,
            depth_format="depth32f_m",
        )
        baseline_before = forge.render_camera_frame(nominal_cfg)

        dr_spec = CameraDomainRandomizationSpec(
            enabled=True,
            seed=2026,
            light_intensity_jitter=0.4,
            light_color_jitter=0.2,
            light_position_jitter_m=0.3,
            pose_position_jitter_m=0.02,
            pose_orientation_jitter_rad=0.05,
            fov_jitter_deg=4.0,
            rgb_noise_std=6.0,
            brightness_jitter=0.2,
            depth_noise_std_m=0.015,
            depth_dropout_prob=0.15,
        )
        dr_cam_1 = forge.create_camera(
            "dr_cam_1",
            config=ForgeCameraConfig(
                camera_name="world_overview",
                width=64,
                height=48,
                include_depth=True,
                domain_randomization=dr_spec,
            ),
        )
        dr_cam_2 = forge.create_camera(
            "dr_cam_2",
            config=ForgeCameraConfig(
                camera_name="world_overview",
                width=64,
                height=48,
                include_depth=True,
                domain_randomization=dr_spec,
            ),
        )
        await dr_cam_1.start()
        await dr_cam_2.start()
        dr_frame_1 = await dr_cam_1.capture_frame()
        dr_frame_2 = await dr_cam_2.capture_frame()
        # Same seed -> bit-for-bit identical RGB, Depth, and perturbed intrinsics
        assert dr_frame_1.data == dr_frame_2.data
        assert dr_frame_1.depth_data == dr_frame_2.depth_data
        assert dr_frame_1.intrinsics == dr_frame_2.intrinsics
        # DR visibly differs from nominal baseline & introduces depth dropout zeros
        assert dr_frame_1.data != baseline_before.data
        assert dr_frame_1.intrinsics != baseline_before.intrinsics
        assert dr_frame_1.depth_data is not None
        dr_depths = struct.unpack(f"<{64 * 48}f", dr_frame_1.depth_data)
        assert any(d == 0.0 for d in dr_depths)

        # Different seed -> different randomized frame
        dr_cam_1.reset_randomization(seed=9999)
        dr_frame_other = await dr_cam_1.capture_frame()
        assert dr_frame_other.data != dr_frame_1.data
        await dr_cam_1.shutdown()
        await dr_cam_2.shutdown()

        # Exact scene restoration: nominal render after DR matches pre-DR baseline bit-for-bit!
        baseline_after = forge.render_camera_frame(nominal_cfg)
        assert baseline_after.data == baseline_before.data
        assert baseline_after.depth_data == baseline_before.depth_data
        assert baseline_after.intrinsics == baseline_before.intrinsics

        # 4. Scene rebuild (adding obstacle) cleanly refreshes offscreen renderer
        forge.add_obstacle(
            SceneObstacle(
                id="blue_pillar",
                label="Pillar",
                position_xyz=(0.15, -0.15, 0.2),
                size_xyz=(0.10, 0.10, 0.40),
            )
        )
        after_rebuild = forge.render_camera_frame(nominal_cfg)
        assert len(after_rebuild.data) == 64 * 48 * 3

        # 5. Failure paths: unknown camera name & oversized resolution
        with pytest.raises(ForgeCameraRenderError, match="unknown Forge camera"):
            forge.render_camera_frame(camera_name="nonexistent_camera")
        with pytest.raises(ForgeCameraRenderError, match="exceeds compiled MJCF offscreen"):
            forge.render_camera_frame(
                ForgeCameraConfig(camera_name="world_overview", width=2048, height=2048)
            )
    finally:
        forge.close_renderers()


@pytest.mark.skipif(not is_mujoco_available(), reason="requires optional hiyelx[mujoco]")
async def test_mujoco_simulation_backend_adapter_exposes_forge_camera(tmp_path: Path) -> None:
    design = write_lerobot_so101_twin(tmp_path / "so101")
    cfg = generate_so101_feetech_config(design, backend="sim")
    adapter = MuJoCoSimulationBackend(cfg, design=design)
    try:
        assert "wrist_camera_mount" in adapter.camera_names
        cam = adapter.create_camera(
            "wrist_camera_mount",
            config=ForgeCameraConfig(camera_name="wrist_camera_mount", width=48, height=36),
        )
        try:
            f0, _ = await _vendor_neutral_camera_app(cam)
        except ForgeCameraRenderError as exc:
            pytest.skip(f"headless GL context unavailable on this host: {exc}")
        assert f0.width == 48 and f0.height == 36
        assert f0.depth_data is not None
    finally:
        adapter.close_renderers()
