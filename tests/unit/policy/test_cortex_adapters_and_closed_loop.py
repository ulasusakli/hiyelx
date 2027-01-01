"""Tests for Faz 3.2: HIYELX Cortex (ONNX, RemotePolicyClient, Ensembling, Closed-Loop Shield)."""

from __future__ import annotations

import builtins
import http.server
import json
import sys
import threading
import time
from collections.abc import Mapping, Sequence
from math import exp, isclose, isnan
from pathlib import Path
from types import ModuleType
from typing import Any, cast

import pytest

from hiyelx.components import Camera, CameraFrame
from hiyelx.design.hub_twins import generate_so101_feetech_config, write_lerobot_so101_twin
from hiyelx.kinematics import HIYELXSolver, KinematicChain
from hiyelx.motion import ObstacleGeometry, WorldState
from hiyelx.policy import (
    CommandArbitrator,
    CortexLoopConfig,
    CortexRunner,
    FakeOnnxInferenceSession,
    FakeRemoteHttpTransport,
    LeRobotDatasetRecorder,
    ObservationSyncConfig,
    ObservationSyncError,
    OnnxPolicyAdapter,
    OnnxPolicyConfig,
    OnnxPolicyError,
    OnnxRuntimeInferenceSession,
    PolicyActionChunk,
    PolicyObservation,
    PolicyShield,
    PolicyShieldConfig,
    RemotePolicyClient,
    RemotePolicyConfig,
    RemotePolicyError,
    TemporalEnsembler,
    TemporalEnsemblingConfig,
    capture_synchronized_cameras,
    validate_lerobot_dataset,
)
from hiyelx.resources import ResourceIdentity
from hiyelx.simulation import (
    FaultInjectionSpec,
    ForgeCameraConfig,
    ForgeCameraRenderError,
    HIYELXForgeBackend,
    is_mujoco_available,
)


class _StaleTimestampCamera(Camera):
    """Test camera emitting an intentionally stale monotonic timestamp."""

    def __init__(self, identity: ResourceIdentity, skew_seconds: float) -> None:
        super().__init__(identity, has_depth=False)
        self._skew_seconds = skew_seconds

    async def _on_start(self) -> None:
        return None

    async def _capture_frame(self) -> CameraFrame:
        return CameraFrame(
            width=4,
            height=4,
            pixel_format="rgb8",
            data=b"\x10\x20\x30" * 16,
            timestamp_monotonic_s=time.monotonic() - self._skew_seconds,
            frame_id=0,
        )

    async def _on_shutdown(self) -> None:
        return None


async def test_temporal_ensembler_exponential_blending_stride_and_nan_safety() -> None:
    ens = TemporalEnsembler(
        TemporalEnsemblingConfig(enabled=True, decay_k=0.5, query_stride=2)
    )
    names = ("j1", "j2")

    assert ens.should_query(0) is True
    ens.push_chunk(
        0,
        PolicyActionChunk(
            joint_names=names,
            actions_rad=((0.0, 0.0), (0.1, 0.2), (0.2, 0.4), (0.3, 0.6)),
        ),
    )
    assert ens.resolve_action(0) == (0.0, 0.0)
    # Stride 2 -> tick 1 uses buffered chunk without querying
    assert ens.should_query(1) is False
    assert ens.resolve_action(1) == (0.1, 0.2)

    # Tick 2 queries again & blends overlapping step 2 from chunk 0 (offset=2) and chunk 2 (0)
    assert ens.should_query(2) is True
    ens.push_chunk(
        2,
        PolicyActionChunk(
            joint_names=names,
            actions_rad=((0.5, 0.8), (0.6, 1.0)),
        ),
    )
    blended = ens.resolve_action(2)
    w_old = exp(-0.5 * 2.0)
    w_new = exp(-0.5 * 0.0)
    expected_0 = (w_old * 0.2 + w_new * 0.5) / (w_old + w_new)
    expected_1 = (w_old * 0.4 + w_new * 0.8) / (w_old + w_new)
    assert isclose(blended[0], expected_0, rel_tol=1e-9)
    assert isclose(blended[1], expected_1, rel_tol=1e-9)

    # Safety invariant: NaN in any overlapping chunk MUST propagate verbatim to PolicyShield
    ens.push_chunk(
        3,
        PolicyActionChunk(
            joint_names=names,
            actions_rad=((float("nan"), 1.0),),
        ),
    )
    poisoned = ens.resolve_action(3)
    assert isnan(poisoned[0])

    # Stale camera fails closed with ObservationSyncError
    stale_cam = _StaleTimestampCamera(ResourceIdentity("stale_cam"), skew_seconds=0.35)
    await stale_cam.start()
    try:
        with pytest.raises(ObservationSyncError, match="timestamp skew"):
            await capture_synchronized_cameras(
                {"stale": stale_cam},
                sync_config=ObservationSyncConfig(max_camera_skew_ms=50.0),
            )
    finally:
        await stale_cam.shutdown()


def test_onnx_policy_adapter_modes_stub_ort_and_missing_extra_hint(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    joints = ("j1", "j2", "j3")
    obs = PolicyObservation(
        timestamp_s=0.04,
        joint_names=joints,
        joint_positions_rad=(0.1, 0.2, -0.1),
        joint_velocities_rad_s=(0.0, 0.0, 0.0),
        joint_torques_nm=(0.0, 0.0, 0.0),
        camera_frames=(
            (
                "wrist",
                CameraFrame(
                    width=4,
                    height=2,
                    pixel_format="rgb8",
                    data=b"\xff\x80\x00" * 8,
                    timestamp_monotonic_s=1.0,
                ),
            ),
        ),
    )

    # 1. FakeOnnxInferenceSession in delta & absolute modes
    fake_sess = FakeOnnxInferenceSession(
        delta_step_rad=0.01,
        chunk_horizon=3,
        require_cameras=("wrist",),
    )
    adapter = OnnxPolicyAdapter(
        OnnxPolicyConfig(
            model_path=tmp_path / "policy.onnx",
            joint_names=joints,
            policy_id="act-so101-onnx",
            action_mode="delta",
        ),
        session=fake_sess,
    )
    chunk = adapter.predict(obs)
    assert chunk.policy_id == "act-so101-onnx"
    assert len(chunk.actions_rad) == 3
    assert isclose(chunk.actions_rad[0][0], 0.11, abs_tol=1e-9)
    assert fake_sess.seen_camera_keys == [("wrist",)]

    # Missing required joint fails closed
    bad_obs = PolicyObservation(
        timestamp_s=0.0,
        joint_names=("j1",),
        joint_positions_rad=(0.1,),
        joint_velocities_rad_s=(0.0,),
        joint_torques_nm=(0.0,),
    )
    with pytest.raises(OnnxPolicyError, match="missing joint"):
        adapter.predict(bad_obs)

    # 2. Missing onnxruntime gives clear hiyelx[onnx] hint
    real_import = builtins.__import__

    def fake_missing_ort(name: str, *args: object, **kwargs: object) -> object:
        if name == "onnxruntime":
            raise ModuleNotFoundError("No module named 'onnxruntime'")
        return real_import(name, *args, **kwargs)  # type: ignore[arg-type]

    monkeypatch.delitem(sys.modules, "onnxruntime", raising=False)
    monkeypatch.setattr(builtins, "__import__", fake_missing_ort)
    model_file = tmp_path / "stub_model.onnx"
    model_file.write_bytes(b"ONNX")
    real_cfg = OnnxPolicyConfig(
        model_path=model_file,
        joint_names=joints,
        image_input_names=(("wrist", "observation.images.wrist"),),
    )
    ort_session = OnnxRuntimeInferenceSession(real_cfg)
    with pytest.raises(ImportError, match=r"hiyelx\[onnx\]"):
        ort_session.run_inference((0.1, 0.2, -0.1), obs.camera_frame_map, real_cfg)


def test_onnx_policy_adapter_stub_ort_nchw_encoding(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    pytest.importorskip("numpy", reason="NCHW tensor encoding test requires optional numpy")
    joints = ("j1", "j2", "j3")
    obs = PolicyObservation(
        timestamp_s=0.04,
        joint_names=joints,
        joint_positions_rad=(0.1, 0.2, -0.1),
        joint_velocities_rad_s=(0.0, 0.0, 0.0),
        joint_torques_nm=(0.0, 0.0, 0.0),
        camera_frames=(
            (
                "wrist",
                CameraFrame(
                    width=4,
                    height=2,
                    pixel_format="rgb8",
                    data=b"\xff\x80\x00" * 8,
                    timestamp_monotonic_s=1.0,
                ),
            ),
        ),
    )
    model_file = tmp_path / "stub_model.onnx"
    model_file.write_bytes(b"ONNX")
    real_cfg = OnnxPolicyConfig(
        model_path=model_file,
        joint_names=joints,
        image_input_names=(("wrist", "observation.images.wrist"),),
    )

    # Stub onnxruntime exercises real NCHW image encoding + 3D (1, T, D) output decoding
    captured_feeds: list[dict[str, Any]] = []

    class _StubOut:
        def __init__(self, name: str) -> None:
            self.name = name

    class _StubOrtSession:
        def __init__(self, _path: str, *, providers: Sequence[str]) -> None:
            self.providers = list(providers)

        def get_inputs(self) -> list[_StubOut]:
            return [_StubOut("observation.state"), _StubOut("observation.images.wrist")]

        def get_outputs(self) -> list[_StubOut]:
            return [_StubOut("action")]

        def run(
            self,
            _output_names: Sequence[str] | None,
            input_feed: Mapping[str, Any],
        ) -> list[Any]:
            captured_feeds.append(dict(input_feed))
            # 3D batched (B=1, T=2, D=3)
            return [[[[0.12, 0.22, -0.08], [0.14, 0.24, -0.06]]]]

    stub_ort = ModuleType("onnxruntime")
    stub_ort.InferenceSession = _StubOrtSession  # type: ignore[attr-defined]
    monkeypatch.setitem(sys.modules, "onnxruntime", stub_ort)

    ort_adapter = OnnxPolicyAdapter(real_cfg)
    ort_chunk = ort_adapter.predict(obs)
    assert len(ort_chunk.actions_rad) == 2
    assert ort_chunk.actions_rad[0] == (0.12, 0.22, -0.08)
    assert type(ort_chunk.actions_rad[0][0]) is float
    img_tensor = captured_feeds[0]["observation.images.wrist"]
    assert tuple(img_tensor.shape) == (1, 3, 2, 4)
    assert isclose(float(img_tensor[0, 0, 0, 0]), 1.0, abs_tol=1e-5)
    assert isclose(float(img_tensor[0, 2, 0, 0]), 0.0, abs_tol=1e-5)


def test_remote_policy_client_security_dialects_and_real_loopback_http() -> None:
    joints = ("j1", "j2")

    # 1. Plaintext HTTP to non-loopback host is rejected by default; token redacted in repr
    with pytest.raises(RemotePolicyError, match="plaintext HTTP"):
        RemotePolicyConfig(endpoint_url="http://example.com/predict", joint_names=joints)

    secure_cfg = RemotePolicyConfig(
        endpoint_url="https://policy.local/predict",
        joint_names=joints,
        protocol="vla_action",
        bearer_token="super-secret-token",
        camera_keys=("wrist",),
        action_mode="delta",
    )
    assert "super-secret-token" not in repr(secure_cfg)

    obs = PolicyObservation(
        timestamp_s=0.1,
        joint_names=joints,
        joint_positions_rad=(0.2, -0.3),
        joint_velocities_rad_s=(0.0, 0.0),
        joint_torques_nm=(0.0, 0.0),
        task_instruction="Pick up the red block.",
        camera_frames=(
            (
                "wrist",
                CameraFrame(
                    width=2,
                    height=2,
                    pixel_format="rgb8",
                    data=b"\x01\x02\x03" * 4,
                    timestamp_monotonic_s=2.0,
                ),
            ),
        ),
    )

    def _vla_handler(
        payload: Mapping[str, object],
        headers: Mapping[str, str],
    ) -> tuple[int, bytes]:
        assert headers["Authorization"] == "Bearer super-secret-token"
        assert payload["instruction"] == "Pick up the red block."
        assert "wrist" in cast(dict[str, object], payload["images"])
        body = json.dumps({"action_chunk": [[0.05, 0.05], [0.10, 0.10]], "dt_s": 0.02})
        return (200, body.encode("utf-8"))

    fake_http = FakeRemoteHttpTransport(handler=_vla_handler)
    vla_client = RemotePolicyClient(secure_cfg, transport=fake_http)
    vla_chunk = vla_client.predict(obs)
    assert len(vla_chunk.actions_rad) == 2
    assert isclose(vla_chunk.actions_rad[0][0], 0.25, abs_tol=1e-9)
    assert isclose(vla_chunk.actions_rad[0][1], -0.25, abs_tol=1e-9)

    # HTTP 500 & bad JSON fail closed
    err_client = RemotePolicyClient(
        secure_cfg,
        transport=FakeRemoteHttpTransport(handler=lambda _p, _h: (500, b"boom")),
    )
    with pytest.raises(RemotePolicyError, match="HTTP 500"):
        err_client.predict(obs)

    bad_json_client = RemotePolicyClient(
        secure_cfg,
        transport=FakeRemoteHttpTransport(handler=lambda _p, _h: (200, b"not-json")),
    )
    with pytest.raises(RemotePolicyError, match="not valid JSON"):
        bad_json_client.predict(obs)

    # 2. Real over-the-wire loopback 127.0.0.1 HTTP server (lerobot-policy-server dialect)
    class _LeRobotMockHandler(http.server.BaseHTTPRequestHandler):
        def do_POST(self) -> None:
            length = int(self.headers.get("Content-Length", "0"))
            raw = self.rfile.read(length)
            req = cast(dict[str, Any], json.loads(raw.decode("utf-8")))
            state = cast(list[float], req["observation.state"])
            reply = {
                "actions": [[state[0] + 0.01, state[1] - 0.01]],
                "joint_names": list(joints),
                "dt_s": 0.02,
            }
            encoded = json.dumps(reply).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(encoded)))
            self.end_headers()
            self.wfile.write(encoded)

        def log_message(self, format: str, *args: object) -> None:
            _ = (format, args)
            return None

    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), _LeRobotMockHandler)
    port = server.server_address[1]
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        live_client = RemotePolicyClient(
            RemotePolicyConfig(
                endpoint_url=f"http://127.0.0.1:{port}/predict",
                joint_names=joints,
                policy_id="lerobot-smolvla-local",
                protocol="lerobot_http",
                timeout_s=2.0,
            )
        )
        live_chunk = live_client.predict(obs)
        assert live_chunk.policy_id == "lerobot-smolvla-local"
        assert isclose(live_chunk.actions_rad[0][0], 0.21, abs_tol=1e-9)
        assert isclose(live_chunk.actions_rad[0][1], -0.31, abs_tol=1e-9)
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=2.0)


@pytest.mark.skipif(not is_mujoco_available(), reason="requires optional hiyelx[mujoco]")
async def test_closed_loop_forge_gpu_camera_cortex_shield_and_lerobot_v21_export(
    tmp_path: Path,
) -> None:
    """Full Faz 3.2 exit-criteria test:
    SO-101 in 500 Hz HIYELX Forge + real GPU offscreen wrist RGB-D camera
    -> CortexRunner (Temporal Ensembling + OnnxPolicyAdapter / RemotePolicyClient)
    -> HIYELX Shield (PolicyShield + CommandArbitrator lease)
    -> blocks injected NaN, collision, & torque faults
    -> exports & validates LeRobot v2.1 dataset!
    """
    design = write_lerobot_so101_twin(tmp_path / "so101")
    cfg = generate_so101_feetech_config(design, backend="sim")
    chain = KinematicChain.from_urdf_file(design.root_dir / design.manifest.urdf)
    solver = HIYELXSolver(chain)
    joint_names = solver.chain.joint_names

    # Safe non-singular bent-elbow start pose for SO-101 (5-DOF arm + revolute jaw)
    bent_pose = {
        "shoulder_pan": 0.05,
        "shoulder_lift": 0.45,
        "elbow_flex": -0.65,
        "wrist_flex": 0.25,
        "wrist_roll": 0.05,
        "gripper": 0.40,
    }

    forge = HIYELXForgeBackend(cfg, design=design)
    wrist_cam = forge.create_camera(
        "wrist_camera_mount",
        config=ForgeCameraConfig(
            camera_name="wrist_camera_mount",
            width=48,
            height=36,
            pixel_format="rgb8",
            include_depth=True,
            depth_format="depth32f_m",
        ),
    )

    recorder = LeRobotDatasetRecorder(
        robot_type="so-101",
        joint_names=joint_names,
        fps=50.0,
    )

    try:
        await wrist_cam.start()
        try:
            _ = await wrist_cam.capture_frame()
        except ForgeCameraRenderError as exc:
            pytest.skip(f"headless GL context unavailable on this host: {exc}")

        shield = PolicyShield(
            solver,
            config=PolicyShieldConfig(
                max_acceleration_rad_s2=60.0,
                min_clearance_m=0.015,
            ),
        )
        arbitrator = CommandArbitrator(policy_shield=shield)
        lease = await arbitrator.acquire_lease("so101-act", source="cortex_policy", ttl_s=10.0)
        runner = CortexRunner(shield, arbitrator=arbitrator)

        # --- Episode 0: Nominal 50 Hz closed-loop with ONNX adapter + Temporal Ensembling ---
        forge.reset()
        forge.set_joint_positions_direct(bent_pose)
        onnx_sess = FakeOnnxInferenceSession(
            delta_step_rad=0.002,
            chunk_horizon=4,
            require_cameras=("wrist",),
        )
        onnx_policy = OnnxPolicyAdapter(
            OnnxPolicyConfig(
                model_path=tmp_path / "so101_act.onnx",
                joint_names=joint_names,
                policy_id="so101-act-onnx",
                action_mode="delta",
            ),
            session=onnx_sess,
        )
        nom_report = await runner.run_closed_loop(
            onnx_policy,
            forge,
            cameras={"wrist": wrist_cam},
            config=CortexLoopConfig(
                steps=12,
                dt_s=0.02,
                task_instruction="Reach safely toward workbench target.",
                temporal_ensembling=TemporalEnsemblingConfig(
                    enabled=True, decay_k=0.02, query_stride=3
                ),
            ),
            lease=lease,
            recorder=recorder,
            seed=101,
        )
        assert nom_report.completed is True
        assert nom_report.safe_stop_triggered is False
        assert nom_report.rollout.steps_executed == 12
        assert nom_report.policy_queries == 4  # 12 ticks / stride 3
        assert nom_report.camera_frames_captured == 12
        assert nom_report.arbitrator_dispatches == 12
        assert nom_report.temporal_ensembling_active is True

        # --- Episode 1: RemotePolicyClient injects NaN -> HIYELX Shield triggers safe_stop ---
        forge.reset()
        forge.set_joint_positions_direct(bent_pose)
        nan_call = {"count": 0}

        def _rogue_nan_handler(
            payload: Mapping[str, object],
            _headers: Mapping[str, str],
        ) -> tuple[int, bytes]:
            state = cast(list[float], payload["observation.state"])
            nan_call["count"] += 1
            if nan_call["count"] >= 2:
                poisoned = [float("nan"), *state[1:]]
                # Python json.dumps emits NaN token cleanly for test injection
                return (200, json.dumps({"actions": [poisoned]}).encode("utf-8"))
            return (200, json.dumps({"actions": [[v + 0.001 for v in state]]}).encode("utf-8"))

        nan_policy = RemotePolicyClient(
            RemotePolicyConfig(
                endpoint_url="http://127.0.0.1:8080/predict",
                joint_names=joint_names,
                policy_id="smolvla-nan-fault",
                protocol="lerobot_http",
                camera_keys=("wrist",),
            ),
            transport=FakeRemoteHttpTransport(handler=_rogue_nan_handler),
        )
        nan_report = await runner.run_closed_loop(
            nan_policy,
            forge,
            cameras={"wrist": wrist_cam},
            config=CortexLoopConfig(
                steps=10,
                dt_s=0.02,
                task_instruction="NaN attack safety verification.",
                temporal_ensembling=TemporalEnsemblingConfig(enabled=True, query_stride=1),
            ),
            lease=lease,
            recorder=recorder,
            seed=102,
        )
        assert nan_report.completed is False
        assert nan_report.safe_stop_triggered is True
        assert forge.read_state().safe_stopped is True
        assert any(
            v.code == "nan_or_inf" for v in nan_report.rollout.steps[-1].evaluation.violations
        )

        # --- Episode 2: Collision obstacle placed directly at EE -> Shield blocks ---
        forge.reset()
        forge.set_joint_positions_direct(bent_pose)
        ee_pose = solver.analyze_pose(bent_pose).pose
        blocking_world = WorldState(
            obstacles=(
                ObstacleGeometry(
                    name="safety_wall",
                    shape="sphere",
                    position=(ee_pose.x, ee_pose.y, ee_pose.z),
                    radius_m=0.12,
                ),
            )
        )
        shield_col = PolicyShield(solver, world_state=blocking_world)
        runner_col = CortexRunner(shield_col)
        col_report = await runner_col.run_closed_loop(
            onnx_policy,
            forge,
            cameras={"wrist": wrist_cam},
            config=CortexLoopConfig(steps=5, dt_s=0.02, task_instruction="Collision test."),
            recorder=recorder,
            seed=103,
        )
        assert col_report.safe_stop_triggered is True
        assert any(
            v.code == "collision_clearance"
            for v in col_report.rollout.steps[-1].evaluation.violations
        )

        # --- Episode 3: Torque saturation fault injected in Forge -> fail-closed safe_stop ---
        forge.reset()
        forge.set_joint_positions_direct(bent_pose)
        forge.inject_fault(
            FaultInjectionSpec(kind="torque_saturation", torque_multiplier=1.5)
        )
        trq_report = await runner.run_closed_loop(
            onnx_policy,
            forge,
            cameras={"wrist": wrist_cam},
            config=CortexLoopConfig(steps=6, dt_s=0.02, task_instruction="Torque fault test."),
            lease=lease,
            recorder=recorder,
            seed=104,
        )
        assert trq_report.safe_stop_triggered is True
        assert forge.read_state().safe_stopped is True
        forge.clear_faults()

        # --- Episode 4: Hardware E-Stop active on CommandArbitrator blocks Cortex dispatch ---
        forge.reset()
        forge.set_joint_positions_direct(bent_pose)
        await arbitrator.trigger_estop("bench estop pressed")
        estop_report = await runner.run_closed_loop(
            onnx_policy,
            forge,
            cameras={"wrist": wrist_cam},
            config=CortexLoopConfig(steps=4, dt_s=0.02, task_instruction="E-Stop gate test."),
            lease=lease,
        )
        assert estop_report.safe_stop_triggered is True
        assert estop_report.stop_reason is not None
        assert "cortex_arbitrator_blocked" in estop_report.stop_reason

        # --- Finalize & validate exported LeRobot v2.1 dataset ---
        dataset_dir = tmp_path / "lerobot_cortex_dataset"
        summary = recorder.flush(dataset_dir)
        assert summary.total_episodes == 4
        assert summary.success_episodes == 1
        assert summary.edge_case_episodes == 3
        validation = validate_lerobot_dataset(dataset_dir)
        assert validation.valid is True
    finally:
        await wrist_cam.shutdown()
        forge.close_renderers()
