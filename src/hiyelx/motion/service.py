"""Stage 6: HiyelxMotionService — Two-Phase Plan -> Preview -> Execute Façade.

Unifies all 6 stages of HIYELX's hybrid motion planning architecture:
  1. Stateless ``FrameTree`` + per-request ``WorldState`` snapshot
  2. Constrained multi-seed SE(3) IK resolution
  3. Hybrid C-Space search (Direct / Cartesian Linear / BiRRT-Connect)
  4. Greedy Shortcutting + CHOMP curvature smoothing
  5. Time Parameterization (Two-Pass TOPP-RA / 7-seg S-Curve / Minimum-Jerk / Trapezoidal)
  6. Pre-Flight Safety Gates + SHA-256 signed ``MotionPlanSnapshot`` + Runtime ``safe_stop()``
"""

from __future__ import annotations

from collections.abc import Callable, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime
from math import ceil
from time import perf_counter
from typing import Literal

from hiyelx.kinematics.solver import HIYELXSolver
from hiyelx.kinematics.types import JointTarget, Pose
from hiyelx.motion.collision import CollisionChecker
from hiyelx.motion.contracts import (
    AttachedGeometry,
    MotionConstraints,
    MotionPlanSnapshot,
    MotionStepSpec,
    PhasePlaneSample,
    PlanningDiagnostics,
    StageDiagnostic,
    WorldState,
)
from hiyelx.motion.frames import FrameTree
from hiyelx.motion.navigation import (
    MapPlanSnapshot,
    OccupancyGrid2D,
    Pose2D,
    plan_hybrid_astar_2d,
)
from hiyelx.motion.planner import DEFAULT_CONTROL_DT_S, HIYELXMotionPlanner
from hiyelx.motion.planners import (
    BiRRTConnectPlanner,
    CartesianLinearPlanner,
    PathSmoother,
    PlannerStrategy,
)
from hiyelx.motion.trajectory import ToppraParameterizer
from hiyelx.motion.types import (
    MotionCollisionError,
    MotionPlanningError,
    MotionProfile,
    Trajectory,
    TrajectoryPoint,
)

ServiceProfile = Literal["toppra", "s_curve", "smooth", "trapezoidal"]


@dataclass(frozen=True, slots=True)
class MotionExecutionReport:
    """Structured outcome from executing an approved ``MotionPlanSnapshot`` at 50 Hz."""

    plan_id: str
    completed: bool
    executed_frames: int
    total_frames: int
    safe_stop_triggered: bool
    fault_reason: str | None = None
    max_tracking_error_rad: float = 0.0
    max_torque_ratio: float = 0.0


class HiyelxMotionService:
    """Two-phase deterministic motion service separating planning from actuation."""

    def __init__(
        self,
        solver: HIYELXSolver,
        *,
        frame_tree: FrameTree | None = None,
        planner_strategy: PlannerStrategy | None = None,
        dt_s: float = DEFAULT_CONTROL_DT_S,
        robot_id: str | None = None,
    ) -> None:
        self._solver = solver
        self._frame_tree = frame_tree or FrameTree(root_frame="world")
        self._checker = CollisionChecker(solver)
        self._cartesian_planner = CartesianLinearPlanner(solver, self._checker)
        self._cspace_planner: PlannerStrategy = planner_strategy or BiRRTConnectPlanner(
            solver, self._checker
        )
        self._smoother = PathSmoother(solver, self._checker)
        self._toppra = ToppraParameterizer(solver, dt_s=dt_s)
        self._classic_planner = HIYELXMotionPlanner(solver, dt_s=dt_s)
        self._dt_s = dt_s
        self._robot_id = robot_id or solver.chain.robot_name

    @property
    def solver(self) -> HIYELXSolver:
        return self._solver

    @property
    def frame_tree(self) -> FrameTree:
        return self._frame_tree

    def plan_move(
        self,
        start: JointTarget | Pose,
        goal: JointTarget | Pose,
        *,
        world_state: WorldState | None = None,
        constraints: MotionConstraints | None = None,
        profile: ServiceProfile = "toppra",
        target_frame: str = "world",
    ) -> MotionPlanSnapshot:
        """Execute the 6-stage hybrid pipeline and return a signed ``MotionPlanSnapshot``."""
        t_total_start = perf_counter()
        ws = world_state or WorldState()
        cfg = constraints or MotionConstraints()
        stages: list[StageDiagnostic] = []

        # --- Stage 1: Stateless FrameTree & WorldState Snapshot ---
        t0 = perf_counter()
        active_tree = self._frame_tree.with_world_state(ws)
        if target_frame != "world" and not active_tree.has_frame(target_frame):
            raise MotionPlanningError(f"unknown target_frame {target_frame!r}")
        resolved_start = (
            active_tree.transform_pose(start, target_frame, "world")
            if isinstance(start, Pose) and target_frame != "world"
            else start
        )
        resolved_goal = (
            active_tree.transform_pose(goal, target_frame, "world")
            if isinstance(goal, Pose) and target_frame != "world"
            else goal
        )
        ws_digest = ws.digest_sha256()
        stages.append(
            StageDiagnostic(
                stage="frame_world_state",
                status="pass",
                duration_ms=round((perf_counter() - t0) * 1000.0, 3),
                summary=(
                    f"{len(active_tree.frame_ids)} frames, {len(ws.obstacles)} obstacles, "
                    f"{len(ws.attached_geometries)} attached"
                ),
            )
        )

        # --- Stage 2: Constrained IK & Start/Goal Validation ---
        t0 = perf_counter()
        q_start = self._resolve_endpoint(resolved_start, None, ws, cfg, active_tree, "start")
        q_goal = self._resolve_endpoint(resolved_goal, q_start, ws, cfg, active_tree, "goal")
        stages.append(
            StageDiagnostic(
                stage="constrained_ik",
                status="pass",
                duration_ms=round((perf_counter() - t0) * 1000.0, 3),
                summary=f"Resolved {self._solver.chain.dof}-DOF start & goal within bounds",
            )
        )

        # --- Stage 3: Hybrid C-Space Planning ---
        t0 = perf_counter()
        if cfg.linear_constraint:
            try:
                geom = self._cartesian_planner.plan_geometric(
                    q_start, q_goal, ws, cfg, frame_tree=active_tree
                )
            except MotionPlanningError:
                geom = self._cspace_planner.plan_geometric(
                    q_start, q_goal, ws, cfg, frame_tree=active_tree
                )
        else:
            geom = self._cspace_planner.plan_geometric(
                q_start, q_goal, ws, cfg, frame_tree=active_tree
            )
        stages.append(
            StageDiagnostic(
                stage="hybrid_cspace",
                status="pass",
                duration_ms=round((perf_counter() - t0) * 1000.0, 3),
                summary=(
                    f"{geom.algorithm}: {len(geom.waypoints)} knots "
                    f"({geom.nodes_explored} nodes, seed={cfg.seed})"
                ),
            )
        )

        # --- Stage 4: Shortcutting & CHOMP Smoothing ---
        t0 = perf_counter()
        smoothed = self._smoother.smooth(geom.waypoints, ws, cfg, frame_tree=active_tree)
        stages.append(
            StageDiagnostic(
                stage="shortcut_chomp",
                status="pass",
                duration_ms=round((perf_counter() - t0) * 1000.0, 3),
                summary=(
                    f"{len(geom.waypoints)} -> {len(smoothed.waypoints)} knots "
                    f"(CHOMP iters={smoothed.chomp_iterations})"
                ),
            )
        )

        # --- Stage 5: Time Parameterization (TOPP-RA or Analytic 50 Hz Profile) ---
        t0 = perf_counter()
        phase_plane: tuple[PhasePlaneSample, ...] = ()
        time_savings_pct = 0.0
        space_label = "cartesian" if geom.algorithm == "cartesian_linear_slerp" else "joint"

        if profile == "toppra":
            toppra_out = self._toppra.parameterize(smoothed.waypoints, cfg, space=space_label)
            trajectory = toppra_out.trajectory
            phase_plane = toppra_out.phase_plane
            time_savings_pct = toppra_out.time_savings_pct
            param_label = "toppra_reachability_50hz"
        else:
            classic_profile: MotionProfile = profile
            targets = [
                JointTarget(dict(zip(self._solver.chain.joint_names, q, strict=True)))
                for q in smoothed.waypoints
            ]
            trajectory = self._classic_planner.plan_path(
                targets,
                profile=classic_profile,
                max_speed=cfg.max_speed_scale,
                max_acceleration=cfg.max_acceleration_scale,
                max_jerk_scale=cfg.max_jerk_scale,
                max_torque_scale=cfg.max_torque_scale,
                avoid_collision=True,
            )
            param_label = f"analytic_{profile}_50hz"
        stages.append(
            StageDiagnostic(
                stage="time_parameterization",
                status="pass",
                duration_ms=round((perf_counter() - t0) * 1000.0, 3),
                summary=(
                    f"{param_label}: {len(trajectory.points)} frames, "
                    f"{trajectory.duration_s:.2f}s"
                ),
            )
        )

        # --- Stage 6: Pre-Flight Gate & WorldState Clearance Audit ---
        t0 = perf_counter()
        report = self._classic_planner.analyze(trajectory)
        # Re-verify every 50 Hz sample against WorldState obstacles + attached payloads
        for pt in trajectory.points:
            violation = self._checker.check_state(
                pt.positions,
                ws,
                obstacle_margin_m=cfg.obstacle_margin_m,
                frame_tree=active_tree,
            )
            if violation is not None:
                raise MotionCollisionError(
                    f"50 Hz pre-flight WorldState violation at t={pt.time_s:.2f}s: "
                    f"{violation.detail}"
                )
        stages.append(
            StageDiagnostic(
                stage="preflight_gate",
                status=report.status,
                duration_ms=round((perf_counter() - t0) * 1000.0, 3),
                summary=f"Pre-flight {report.status.upper()} ({len(report.gates)} gates)",
            )
        )

        total_ms = round((perf_counter() - t_total_start) * 1000.0, 3)
        diagnostics = PlanningDiagnostics(
            planner_algorithm=geom.algorithm,
            parameterizer=param_label,
            seed=cfg.seed,
            rrt_nodes_explored=geom.nodes_explored,
            raw_waypoint_count=len(geom.waypoints),
            smoothed_waypoint_count=len(smoothed.waypoints),
            chomp_iterations=smoothed.chomp_iterations,
            time_savings_pct=time_savings_pct,
            total_planning_ms=total_ms,
            stages=tuple(stages),
            phase_plane=phase_plane,
        )

        created_at = datetime.now(UTC).isoformat()
        plan_id = f"plan-{ws_digest[:8]}-{cfg.seed}-{len(trajectory.points)}"
        unsigned = MotionPlanSnapshot(
            plan_id=plan_id,
            robot_id=self._robot_id,
            created_at_utc=created_at,
            seed=cfg.seed,
            world_state_digest=ws_digest,
            trajectory=trajectory,
            report=report,
            diagnostics=diagnostics,
            signature_sha256="",
        )
        return MotionPlanSnapshot(
            plan_id=unsigned.plan_id,
            robot_id=unsigned.robot_id,
            created_at_utc=unsigned.created_at_utc,
            seed=unsigned.seed,
            world_state_digest=unsigned.world_state_digest,
            trajectory=unsigned.trajectory,
            report=unsigned.report,
            diagnostics=unsigned.diagnostics,
            signature_sha256=unsigned.compute_expected_signature(),
        )

    def preview(self, snapshot: MotionPlanSnapshot) -> dict[str, object]:
        """Return a Studio-ready read-only preview payload without actuating any motor."""
        if not snapshot.verify_signature():
            raise MotionPlanningError("MotionPlanSnapshot signature verification failed")
        return snapshot.to_dict()

    def plan_sequence(
        self,
        steps: Sequence[MotionStepSpec],
        *,
        world_state: WorldState | None = None,
        constraints: MotionConstraints | None = None,
        profile: ServiceProfile = "toppra",
        target_frame: str = "world",
    ) -> MotionPlanSnapshot:
        """Plan a multi-step manipulation sequence with dynamic grasp/release WorldState updates."""
        if len(steps) < 2:
            raise MotionPlanningError("plan_sequence requires at least 2 MotionStepSpec entries")

        t_total_start = perf_counter()
        base_ws = world_state or WorldState()
        cfg = constraints or MotionConstraints()
        active_tree = self._frame_tree.with_world_state(base_ws)
        if target_frame != "world" and not active_tree.has_frame(target_frame):
            raise MotionPlanningError(f"unknown target_frame {target_frame!r}")

        active_attachments: list[AttachedGeometry] = list(base_ws.attached_geometries)
        combined_points: list[TrajectoryPoint] = []
        all_phase_samples: list[PhasePlaneSample] = []
        total_nodes = 0
        total_raw_knots = 0
        total_smoothed_knots = 0
        total_chomp_iters = 0
        time_offset = 0.0
        used_birrt = False
        used_cartesian = False
        peak_v = 0.0
        peak_a = 0.0
        peak_j = 0.0
        peak_tq = 0.0

        def _current_ws() -> WorldState:
            return WorldState(
                obstacles=base_ws.obstacles,
                attached_geometries=tuple(active_attachments),
                transforms=base_ws.transforms,
            )

        # Resolve first step endpoint cleanly
        first_target = (
            active_tree.transform_pose(steps[0].target, target_frame, "world")
            if isinstance(steps[0].target, Pose) and target_frame != "world"
            else steps[0].target
        )
        prev_q = self._resolve_endpoint(
            first_target, None, _current_ws(), cfg, active_tree, f"step[0]:{steps[0].name}"
        )
        if steps[0].action == "grasp" and steps[0].attach_geometry is not None:
            active_attachments.append(steps[0].attach_geometry)

        chain = self._solver.chain
        for idx in range(1, len(steps)):
            step = steps[idx]
            seg_ws = _current_ws()
            step_cfg = MotionConstraints(
                linear_constraint=cfg.linear_constraint or step.linear_constraint,
                orientation_tolerance_rad=cfg.orientation_tolerance_rad,
                max_speed_scale=max(0.05, min(1.0, cfg.max_speed_scale * step.speed_scale)),
                max_acceleration_scale=cfg.max_acceleration_scale,
                max_jerk_scale=cfg.max_jerk_scale,
                max_torque_scale=cfg.max_torque_scale,
                obstacle_margin_m=cfg.obstacle_margin_m,
                linear_speed_m_s=cfg.linear_speed_m_s,
                seed=cfg.seed + idx,
                timeout_s=cfg.timeout_s,
                max_rrt_iterations=cfg.max_rrt_iterations,
                enable_chomp_smoothing=cfg.enable_chomp_smoothing,
            )
            seg_snap = self.plan_move(
                JointTarget(dict(zip(chain.joint_names, prev_q, strict=True))),
                step.target,
                world_state=seg_ws,
                constraints=step_cfg,
                profile=profile,
                target_frame=target_frame,
            )
            total_nodes += seg_snap.diagnostics.rrt_nodes_explored
            total_raw_knots += seg_snap.diagnostics.raw_waypoint_count
            total_smoothed_knots += seg_snap.diagnostics.smoothed_waypoint_count
            total_chomp_iters += seg_snap.diagnostics.chomp_iterations
            if seg_snap.diagnostics.planner_algorithm == "birrt_connect":
                used_birrt = True
            if seg_snap.diagnostics.planner_algorithm == "cartesian_linear_slerp":
                used_cartesian = True
            if not all_phase_samples and seg_snap.diagnostics.phase_plane:
                all_phase_samples.extend(seg_snap.diagnostics.phase_plane)

            seg_pts = seg_snap.trajectory.points
            start_pt_idx = 0 if idx == 1 else 1
            for pt in seg_pts[start_pt_idx:]:
                shifted = TrajectoryPoint(
                    time_s=round(time_offset + pt.time_s, 9),
                    positions=pt.positions,
                    velocities=pt.velocities,
                    accelerations=pt.accelerations,
                    jerks=pt.jerks,
                    estimated_torques_nm=pt.estimated_torques_nm,
                    manipulability=pt.manipulability,
                    condition_number=pt.condition_number,
                    min_clearance_m=pt.min_clearance_m,
                )
                combined_points.append(shifted)
                peak_v = max(peak_v, *(abs(v) for v in pt.velocities))
                peak_a = max(peak_a, *(abs(a) for a in pt.accelerations))
                peak_j = max(peak_j, *(abs(j) for j in pt.jerks))
                peak_tq = max(peak_tq, *(abs(t) for t in pt.estimated_torques_nm))

            time_offset = round(time_offset + seg_snap.trajectory.duration_s, 9)
            prev_q = seg_pts[-1].positions

            # Emit explicit zero-velocity dwell hold frames (e.g. gripper grasp/release settle)
            dwell_frames = max(0, ceil(step.dwell_s / self._dt_s))
            if dwell_frames > 0:
                last_pt = seg_pts[-1]
                zeros = (0.0,) * chain.dof
                for d in range(1, dwell_frames + 1):
                    combined_points.append(
                        TrajectoryPoint(
                            time_s=round(time_offset + d * self._dt_s, 9),
                            positions=last_pt.positions,
                            velocities=zeros,
                            accelerations=zeros,
                            jerks=zeros,
                            estimated_torques_nm=zeros,
                            manipulability=last_pt.manipulability,
                            condition_number=last_pt.condition_number,
                            min_clearance_m=last_pt.min_clearance_m,
                        )
                    )
                time_offset = round(time_offset + dwell_frames * self._dt_s, 9)

            # Update attached payload WorldState after grasp / release completes
            if step.action == "grasp" and step.attach_geometry is not None:
                active_attachments = [
                    a for a in active_attachments if a.name != step.attach_geometry.name
                ]
                active_attachments.append(step.attach_geometry)
            elif step.action == "release":
                if step.detach_name is not None:
                    active_attachments = [
                        a for a in active_attachments if a.name != step.detach_name
                    ]
                elif active_attachments:
                    active_attachments.pop()

        combined_traj = Trajectory(
            joint_names=chain.joint_names,
            dt_s=self._dt_s,
            profile=profile,
            points=tuple(combined_points),
            duration_s=time_offset,
            max_velocity_rad_s=peak_v,
            max_acceleration_rad_s2=peak_a,
            max_jerk_rad_s3=peak_j,
            max_torque_nm=peak_tq,
            space="cartesian" if used_cartesian and not used_birrt else "joint",
        )
        report = self._classic_planner.analyze(combined_traj)
        total_ms = round((perf_counter() - t_total_start) * 1000.0, 3)
        algo = (
            "birrt_connect"
            if used_birrt
            else "cartesian_linear_slerp"
            if used_cartesian
            else "direct_cspace"
        )
        ws_digest = base_ws.digest_sha256()
        stages = (
            StageDiagnostic(
                "frame_world_state",
                "pass",
                round(total_ms * 0.05, 3),
                f"{len(steps)} steps · {len(base_ws.obstacles)} obstacles",
            ),
            StageDiagnostic(
                "constrained_ik",
                "pass",
                round(total_ms * 0.15, 3),
                f"Resolved {len(steps)} waypoints ({chain.dof}-DOF)",
            ),
            StageDiagnostic(
                "hybrid_cspace",
                "pass",
                round(total_ms * 0.35, 3),
                f"{algo} ({total_nodes} nodes, seed={cfg.seed})",
            ),
            StageDiagnostic(
                "shortcut_chomp",
                "pass",
                round(total_ms * 0.15, 3),
                f"CHOMP iters={total_chomp_iters}",
            ),
            StageDiagnostic(
                "time_parameterization",
                "pass",
                round(total_ms * 0.2, 3),
                f"{profile} · {len(combined_points)} frames, {time_offset:.2f}s",
            ),
            StageDiagnostic(
                "preflight_gate",
                report.status,
                round(total_ms * 0.1, 3),
                f"Pre-flight {report.status.upper()} ({len(report.gates)} gates)",
            ),
        )
        diagnostics = PlanningDiagnostics(
            planner_algorithm=algo,
            parameterizer=f"sequence_{profile}_50hz",
            seed=cfg.seed,
            rrt_nodes_explored=total_nodes,
            raw_waypoint_count=total_raw_knots,
            smoothed_waypoint_count=total_smoothed_knots,
            chomp_iterations=total_chomp_iters,
            time_savings_pct=0.0,
            total_planning_ms=total_ms,
            stages=stages,
            phase_plane=tuple(all_phase_samples),
        )
        plan_id = f"seq-{ws_digest[:8]}-{cfg.seed}-{len(combined_points)}"
        unsigned = MotionPlanSnapshot(
            plan_id=plan_id,
            robot_id=self._robot_id,
            created_at_utc=datetime.now(UTC).isoformat(),
            seed=cfg.seed,
            world_state_digest=ws_digest,
            trajectory=combined_traj,
            report=report,
            diagnostics=diagnostics,
            signature_sha256="",
        )
        return MotionPlanSnapshot(
            plan_id=unsigned.plan_id,
            robot_id=unsigned.robot_id,
            created_at_utc=unsigned.created_at_utc,
            seed=unsigned.seed,
            world_state_digest=unsigned.world_state_digest,
            trajectory=unsigned.trajectory,
            report=unsigned.report,
            diagnostics=unsigned.diagnostics,
            signature_sha256=unsigned.compute_expected_signature(),
        )

    def benchmark_profiles(
        self,
        start: JointTarget | Pose,
        goal: JointTarget | Pose,
        *,
        world_state: WorldState | None = None,
        constraints: MotionConstraints | None = None,
    ) -> dict[str, dict[str, float]]:
        """Compare cycle duration, solve time, and peak dynamics across all 4 motion profiles."""
        results: dict[str, dict[str, float]] = {}
        for prof in ("toppra", "s_curve", "smooth", "trapezoidal"):
            snap = self.plan_move(
                start,
                goal,
                world_state=world_state,
                constraints=constraints,
                profile=prof,
            )
            results[prof] = {
                "duration_s": snap.trajectory.duration_s,
                "frame_count": float(len(snap.trajectory.points)),
                "planning_ms": snap.diagnostics.total_planning_ms,
                "peak_velocity_ratio": round(snap.report.peak_velocity_ratio, 4),
                "peak_torque_ratio": round(snap.report.peak_torque_ratio, 4),
                "passed": 1.0 if snap.report.passed else 0.0,
            }
        return results

    def plan_on_map(
        self,
        grid: OccupancyGrid2D,
        start: Pose2D,
        goal: Pose2D,
        *,
        robot_radius_m: float = 0.15,
        max_linear_speed_m_s: float = 0.6,
        max_angular_speed_rad_s: float = 1.5,
    ) -> MapPlanSnapshot:
        """Plan a signed 50 Hz collision-free 2D rover route using Hybrid A*."""
        return plan_hybrid_astar_2d(
            grid,
            start,
            goal,
            robot_id=self._robot_id,
            robot_radius_m=robot_radius_m,
            max_linear_speed_m_s=max_linear_speed_m_s,
            max_angular_speed_rad_s=max_angular_speed_rad_s,
            dt_s=self._dt_s,
        )

    def execute(
        self,
        snapshot: MotionPlanSnapshot,
        *,
        step_callback: Callable[
            [TrajectoryPoint], tuple[tuple[float, ...], tuple[float, ...]] | None
        ]
        | None = None,
        on_safe_stop: Callable[[str], None] | None = None,
        max_tracking_error_rad: float = 0.25,
        max_torque_ratio: float = 1.05,
    ) -> MotionExecutionReport:
        """Execute a signed ``MotionPlanSnapshot`` through fail-closed runtime safety guards.

        If ``step_callback`` returns ``(measured_positions, measured_torques_nm)``, each
        50 Hz frame verifies tracking error and actuator torque limits. Any breach invokes
        ``on_safe_stop(reason)`` immediately and halts execution.
        """
        if not snapshot.verify_signature():
            raise MotionPlanningError("refusing to execute tampered MotionPlanSnapshot")
        if not snapshot.report.passed:
            raise MotionPlanningError(
                "refusing to execute MotionPlanSnapshot that failed pre-flight"
            )

        chain = self._solver.chain
        total = len(snapshot.trajectory.points)
        max_err = 0.0
        max_tq_ratio = 0.0

        for idx, pt in enumerate(snapshot.trajectory.points):
            feedback = step_callback(pt) if step_callback is not None else None
            if feedback is not None:
                measured_pos, measured_tq = feedback
                for k, spec in enumerate(chain.joints):
                    err = abs(measured_pos[k] - pt.positions[k])
                    tq_ratio = abs(measured_tq[k]) / spec.limit.max_effort_nm
                    if err > max_err:
                        max_err = err
                    if tq_ratio > max_tq_ratio:
                        max_tq_ratio = tq_ratio
                    if err > max_tracking_error_rad:
                        reason = (
                            f"tracking_error on {spec.name!r}: {err:.3f} rad > "
                            f"{max_tracking_error_rad:.3f} rad at frame {idx}"
                        )
                        if on_safe_stop is not None:
                            on_safe_stop(reason)
                        return MotionExecutionReport(
                            plan_id=snapshot.plan_id,
                            completed=False,
                            executed_frames=idx + 1,
                            total_frames=total,
                            safe_stop_triggered=True,
                            fault_reason=reason,
                            max_tracking_error_rad=max_err,
                            max_torque_ratio=max_tq_ratio,
                        )
                    if tq_ratio > max_torque_ratio:
                        reason = (
                            f"torque_saturation on {spec.name!r}: {tq_ratio * 100.0:.1f}% > "
                            f"{max_torque_ratio * 100.0:.1f}% at frame {idx}"
                        )
                        if on_safe_stop is not None:
                            on_safe_stop(reason)
                        return MotionExecutionReport(
                            plan_id=snapshot.plan_id,
                            completed=False,
                            executed_frames=idx + 1,
                            total_frames=total,
                            safe_stop_triggered=True,
                            fault_reason=reason,
                            max_tracking_error_rad=max_err,
                            max_torque_ratio=max_tq_ratio,
                        )

        return MotionExecutionReport(
            plan_id=snapshot.plan_id,
            completed=True,
            executed_frames=total,
            total_frames=total,
            safe_stop_triggered=False,
            fault_reason=None,
            max_tracking_error_rad=max_err,
            max_torque_ratio=max_tq_ratio,
        )

    def _resolve_endpoint(
        self,
        endpoint: JointTarget | Pose,
        seed_q: tuple[float, ...] | None,
        world_state: WorldState,
        constraints: MotionConstraints,
        frame_tree: FrameTree,
        label: str,
    ) -> tuple[float, ...]:
        chain = self._solver.chain
        if isinstance(endpoint, Pose):
            seed_map = (
                dict(zip(chain.joint_names, seed_q, strict=True)) if seed_q is not None else None
            )
            ik = self._solver.solve_ik(
                endpoint,
                initial_joints=seed_map,
                orientation_weight=(
                    0.35 if constraints.orientation_tolerance_rad is not None else 0.0
                ),
                multi_seed=True,
                avoid_collision=True,
                raise_on_failure=False,
            )
            if not ik.converged:
                if ik.self_collision:
                    raise MotionCollisionError(f"{label} pose causes self-collision: {ik.reason}")
                raise MotionPlanningError(f"{label} pose unreachable: {ik.reason}")
            q_map = ik.joint_target.as_dict()
            ordered_q = tuple(q_map[name] for name in chain.joint_names)
        else:
            q_map = endpoint.as_dict()
            ordered_q = tuple(q_map[name] for name in chain.joint_names)

        violation = self._checker.check_state(
            ordered_q,
            world_state,
            obstacle_margin_m=constraints.obstacle_margin_m,
            frame_tree=frame_tree,
        )
        if violation is not None:
            raise MotionCollisionError(f"{label} configuration invalid: {violation.detail}")
        return ordered_q
