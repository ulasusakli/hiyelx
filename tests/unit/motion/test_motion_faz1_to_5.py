from __future__ import annotations

import asyncio
import json
import urllib.error
import urllib.request
from math import pi
from pathlib import Path
from typing import cast

import pytest

from hiyelx.cli import main as cli_main
from hiyelx.components.mock import register_mock_components
from hiyelx.config.v2.loader import load_robot_config
from hiyelx.core import ComponentRegistry
from hiyelx.kinematics import HIYELXSolver, JointTarget
from hiyelx.motion import (
    AttachedGeometry,
    CollisionChecker,
    HiyelxMotionService,
    MotionConstraints,
    MotionPlanStoreError,
    MotionStepSpec,
    ObstacleGeometry,
    OccupancyGrid2D,
    PathSmoother,
    Pose2D,
    RuntimeMotionExecutor,
    WorldState,
    list_saved_plans,
    load_plan_snapshot,
    save_plan_snapshot,
)
from hiyelx.presets.sim import SimServo, register_sim_presets
from hiyelx.project import init_robot_project
from hiyelx.resources import ResourceIdentity
from hiyelx.runtime import RuntimeManager, RuntimeManagerState
from hiyelx.studio.host import CAPABILITY_HEADER, StudioHost


def test_faz1_obb_collision_chomp_repulsion_and_plan_sequence(tmp_path: Path) -> None:
    project = init_robot_project(tmp_path / "arm_f1", project_name="ArmF1", template="4-dof-arm")
    solver = HIYELXSolver.from_project(project.config_path)
    checker = CollisionChecker(solver)
    service = HiyelxMotionService(solver, robot_id="arm-f1")

    # 1. Rotated OBB box obstacle detects rotated corner collision accurately
    q_pose = (1.5, 1.1, 1.0, 1.0)
    ee = solver.solve_fk(dict(zip(solver.chain.joint_names, q_pose, strict=True)))
    # Long thin bar along X (0.24 x 0.02 x 0.04) rotated 90 deg around Z -> extends along Y!
    obb_ws = WorldState(
        obstacles=(
            ObstacleGeometry(
                name="rotated_rail",
                shape="box",
                position=(ee.x, ee.y - 0.08, ee.z),
                size_xyz_m=(0.24, 0.02, 0.04),
                orientation_rpy=(0.0, 0.0, pi / 2.0),
            ),
        )
    )
    violation = checker.check_state(q_pose, obb_ws, obstacle_margin_m=0.01)
    assert violation is not None
    assert violation.body_b == "rotated_rail"

    # 2. CHOMP repulsive smoother preserves validity and improves/maintains clearance
    smoother = PathSmoother(solver, checker)
    near_obs = ObstacleGeometry(
        name="side_guard",
        shape="sphere",
        position=(ee.x + 0.08, ee.y, ee.z),
        radius_m=0.04,
    )
    ws_smooth = WorldState(obstacles=(near_obs,))
    raw_path = (
        (0.4, 1.1, 1.0, 1.0),
        (1.5, 1.1, 1.0, 1.0),
        (2.4, 1.1, 1.0, 1.0),
    )
    smoothed = smoother.smooth(raw_path, ws_smooth, MotionConstraints(enable_chomp_smoothing=True))
    assert smoothed.chomp_iterations == 6
    assert len(smoothed.waypoints) >= 3
    for q in smoothed.waypoints:
        assert checker.is_state_valid(q, ws_smooth, obstacle_margin_m=0.015)

    # 3. Multi-step plan_sequence with dynamic grasp AttachedGeometry, dwell, and release
    payload = AttachedGeometry(
        name="workpiece_a",
        local_offset_xyz=(0.0, 0.0, -0.04),
        radius_m=0.02,
    )
    steps = [
        MotionStepSpec(
            name="Home",
            target=JointTarget(
                {"base_yaw": 0.4, "shoulder_pitch": 1.1, "elbow_pitch": 1.0, "wrist_pitch": 1.0}
            ),
            action="move",
        ),
        MotionStepSpec(
            name="Grasp Part",
            target=JointTarget(
                {"base_yaw": 1.1, "shoulder_pitch": 1.3, "elbow_pitch": 1.1, "wrist_pitch": 1.1}
            ),
            action="grasp",
            dwell_s=0.1,
            attach_geometry=payload,
        ),
        MotionStepSpec(
            name="Place & Release",
            target=JointTarget(
                {"base_yaw": 2.2, "shoulder_pitch": 1.2, "elbow_pitch": 1.0, "wrist_pitch": 1.0}
            ),
            action="release",
            dwell_s=0.1,
            detach_name="workpiece_a",
        ),
    ]
    seq_snap = service.plan_sequence(steps, constraints=MotionConstraints(seed=99))
    assert seq_snap.verify_signature() is True
    assert seq_snap.report.passed is True
    assert len(seq_snap.trajectory.points) >= 20

    # 4. Profile benchmark returns all 4 profiles cleanly
    bench = service.benchmark_profiles(steps[0].target, steps[2].target)
    assert set(bench.keys()) == {"toppra", "s_curve", "smooth", "trapezoidal"}
    assert all(row["passed"] == 1.0 for row in bench.values())


@pytest.mark.asyncio
async def test_faz2_runtime_motion_executor_50hz_and_safe_stop_and_store(
    tmp_path: Path,
) -> None:
    project = init_robot_project(tmp_path / "arm_f2", project_name="ArmF2", template="4-dof-arm")
    solver = HIYELXSolver.from_project(project.config_path)
    config = load_robot_config(project.config_path)
    service = HiyelxMotionService(solver, robot_id="arm-f2")

    start_q = JointTarget(
        {"base_yaw": 0.5, "shoulder_pitch": 1.0, "elbow_pitch": 1.0, "wrist_pitch": 1.0}
    )
    goal_q = JointTarget(
        {"base_yaw": 1.8, "shoulder_pitch": 1.4, "elbow_pitch": 1.2, "wrist_pitch": 1.3}
    )
    snap = service.plan_move(start_q, goal_q, profile="toppra")

    # Save & reload via MotionPlanStore + tamper detection
    plan_dir = tmp_path / "plans"
    saved = save_plan_snapshot(snap, plan_dir=plan_dir)
    loaded = load_plan_snapshot(saved, verify=True)
    assert loaded.plan_id == snap.plan_id
    assert loaded.signature_sha256 == snap.signature_sha256
    assert len(list_saved_plans(plan_dir=plan_dir)) == 1

    # Tamper JSON -> fail closed
    tampered_path = tmp_path / "tampered.json"
    tampered_doc = json.loads(saved.read_text(encoding="utf-8"))
    tampered_doc["seed"] = 99999
    tampered_path.write_text(json.dumps(tampered_doc), encoding="utf-8")
    with pytest.raises(MotionPlanStoreError, match="signature"):
        load_plan_snapshot(tampered_path, verify=True)

    # Execute cleanly on a real running RuntimeManager
    registry = ComponentRegistry()
    register_sim_presets(registry)
    register_mock_components(registry)
    manager = RuntimeManager(config, registry)
    await manager.start()
    try:
        executor = RuntimeMotionExecutor(manager)
        report = await executor.execute_snapshot(loaded)
        assert report.completed is True
        assert report.safe_stop_triggered is False
        assert report.executed_frames == len(loaded.trajectory.points)
    finally:
        if manager.state is RuntimeManagerState.RUNNING:
            await manager.shutdown()

    # Fault injection on torque -> triggers RuntimeManager.safe_stop() immediately
    manager2 = RuntimeManager(config, registry)
    await manager2.start()
    try:
        fault_exec = RuntimeMotionExecutor(
            manager2,
            max_torque_ratio=1.0,
            torque_override_fn=lambda frame, _name: 50.0 if frame == 2 else 0.1,
        )
        fault_report = await fault_exec.execute_snapshot(loaded)
        assert fault_report.completed is False
        assert fault_report.safe_stop_triggered is True
        assert fault_report.fault_reason is not None
        assert "torque_saturation" in fault_report.fault_reason
        servo = manager2.get_resource(ResourceIdentity("base_yaw"))
        assert isinstance(servo, SimServo)
        assert servo.safe_stopped is True
    finally:
        if manager2.state is RuntimeManagerState.RUNNING:
            await manager2.shutdown()


def test_faz3_cli_motion_plan_verify_execute_and_benchmark(
    tmp_path: Path,
    capsys: pytest.CaptureFixture[str],
) -> None:
    project = init_robot_project(tmp_path / "arm_cli", project_name="ArmCLI", template="4-dof-arm")
    plan_file = tmp_path / "out_plan.json"

    # 1. hiyelx motion plan
    rc = cli_main(
        [
            "motion",
            "plan",
            str(project.config_path),
            "--profile",
            "toppra",
            "--seed",
            "17",
            "--out",
            str(plan_file),
        ]
    )
    assert rc == 0
    out = capsys.readouterr().out
    assert "profile=toppra" in out
    assert "passed=true" in out
    assert plan_file.is_file()

    # 2. hiyelx motion verify (pass + tampered fail)
    assert cli_main(["motion", "verify", str(plan_file)]) == 0
    assert "signature_valid=true" in capsys.readouterr().out

    # 3. hiyelx motion execute
    assert cli_main(["motion", "execute", str(project.config_path), "--plan", str(plan_file)]) == 0
    assert "completed=true" in capsys.readouterr().out

    # 4. hiyelx motion benchmark --json
    assert cli_main(["motion", "benchmark", str(project.config_path), "--json"]) == 0
    bench_json = json.loads(capsys.readouterr().out)
    assert set(bench_json.keys()) == {"toppra", "s_curve", "smooth", "trapezoidal"}

    # Tampered file must fail verification with exit code 1
    doc = json.loads(plan_file.read_text(encoding="utf-8"))
    doc["signature_sha256"] = "0" * 64
    plan_file.write_text(json.dumps(doc), encoding="utf-8")
    assert cli_main(["motion", "verify", str(plan_file)]) == 1


def test_faz4_plan_on_map_2d_hybrid_astar_rover_navigation(tmp_path: Path) -> None:
    project = init_robot_project(tmp_path / "rover", project_name="Rover", template="4-dof-arm")
    solver = HIYELXSolver.from_project(project.config_path)
    service = HiyelxMotionService(solver, robot_id="rover-01")

    # Build a 20x20 grid (4m x 4m, 0.2m cells) with a vertical wall leaving a top doorway
    rows = [[False] * 20 for _ in range(20)]
    for y in range(0, 14):
        rows[y][10] = True
    grid = OccupancyGrid2D(
        width=20,
        height=20,
        resolution_m=0.2,
        origin_xy=(0.0, 0.0),
        cells=tuple(tuple(r) for r in rows),
    )

    map_plan = service.plan_on_map(
        grid,
        Pose2D(x=0.6, y=1.0, theta=0.0),
        Pose2D(x=3.2, y=1.0, theta=0.0),
        robot_radius_m=0.14,
    )
    assert map_plan.verify_signature() is True
    assert len(map_plan.points) >= 10
    assert map_plan.path_length_m > 2.6  # Must detour around the wall
    for pt in map_plan.points:
        assert grid.is_free(pt.x, pt.y, robot_radius_m=0.14)

    # Sealed corridor fails closed
    sealed_rows = [[False] * 20 for _ in range(20)]
    for y in range(20):
        sealed_rows[y][10] = True
    sealed_grid = OccupancyGrid2D(
        width=20,
        height=20,
        resolution_m=0.2,
        origin_xy=(0.0, 0.0),
        cells=tuple(tuple(r) for r in sealed_rows),
    )
    with pytest.raises(Exception, match="Hybrid A\\*"):
        service.plan_on_map(
            sealed_grid,
            Pose2D(x=0.6, y=1.0, theta=0.0),
            Pose2D(x=3.2, y=1.0, theta=0.0),
            robot_radius_m=0.14,
        )


@pytest.mark.asyncio
async def test_faz5_studio_host_serves_verified_motion_plans_read_only(tmp_path: Path) -> None:
    project = init_robot_project(tmp_path / "arm_h", project_name="ArmH", template="4-dof-arm")
    solver = HIYELXSolver.from_project(project.config_path)
    service = HiyelxMotionService(solver, robot_id="arm-h")
    snap = service.plan_move(
        JointTarget(
            {"base_yaw": 0.5, "shoulder_pitch": 1.0, "elbow_pitch": 1.0, "wrist_pitch": 1.0}
        ),
        JointTarget(
            {"base_yaw": 1.9, "shoulder_pitch": 1.4, "elbow_pitch": 1.2, "wrist_pitch": 1.2}
        ),
    )
    plan_dir = tmp_path / "studio_plans"
    save_plan_snapshot(snap, plan_dir=plan_dir)

    def _http_get_json(url: str, hdrs: dict[str, str]) -> dict[str, object]:
        req = urllib.request.Request(url, headers=hdrs)
        with urllib.request.urlopen(req, timeout=3.0) as resp:
            return dict(json.loads(resp.read().decode("utf-8")))

    asset_root = Path(__file__).parents[3] / "src" / "hiyelx" / "studio" / "assets"
    host = StudioHost(asset_root, motion_plan_dir=plan_dir)
    await host.start()
    try:
        cap_token = host.launch_url.split("#capability=", 1)[1]
        headers: dict[str, str] = {CAPABILITY_HEADER: cap_token}

        # 1. List motion plans
        listing = await asyncio.to_thread(
            _http_get_json, f"{host.origin}/api/v1/motion/plans", headers
        )
        assert listing["schema_version"] == "1"
        plans_raw = listing["plans"]
        assert isinstance(plans_raw, list)
        plans_list = cast(list[object], plans_raw)
        assert len(plans_list) == 1
        first_plan = plans_list[0]
        assert isinstance(first_plan, dict)
        assert cast(dict[str, object], first_plan)["plan_id"] == snap.plan_id

        # 2. Read specific verified plan
        detail = await asyncio.to_thread(
            _http_get_json, f"{host.origin}/api/v1/motion/plans/{snap.plan_id}", headers
        )
        plan_obj = detail["plan"]
        assert isinstance(plan_obj, dict)
        assert cast(dict[str, object], plan_obj)["signature_sha256"] == snap.signature_sha256

        # 3. Missing capability rejected (403)
        with pytest.raises(urllib.error.HTTPError) as exc_info:
            await asyncio.to_thread(_http_get_json, f"{host.origin}/api/v1/motion/plans", {})
        assert exc_info.value.code == 403
    finally:
        await host.close()
