"""HIYELX Motion Planner — 50 Hz S-Curve, Cartesian SLERP, and Pre-Flight Analyzer."""

from __future__ import annotations

from collections.abc import Sequence
from math import acos, asin, atan2, ceil, cos, isfinite, sin, sqrt
from random import Random
from typing import Final

from hiyelx.kinematics.solver import HIYELXSolver
from hiyelx.kinematics.types import JointTarget, Pose
from hiyelx.motion.types import (
    GateStatus,
    JointUsageSummary,
    MotionAnalysisReport,
    MotionCollisionError,
    MotionLimitViolationError,
    MotionPlanningError,
    MotionProfile,
    PreFlightGate,
    Trajectory,
    TrajectoryPoint,
    WorkspaceObstacle,
)

DEFAULT_CONTROL_DT_S: Final = 0.02  # 50 Hz (20 ms deterministic control period)
_DEFAULT_EFFECTIVE_INERTIA_KG_M2: Final = 0.08


def _eval_minimum_jerk(tau: float, duration: float) -> tuple[float, float, float, float]:
    """Return normalized (s, ds/dt, d2s/dt2, d3s/dt3) for 5th-order minimum-jerk polynomial."""
    if duration <= 0.0:
        return (1.0, 0.0, 0.0, 0.0)
    u = max(0.0, min(1.0, tau / duration))
    u2 = u * u
    u3 = u2 * u
    u4 = u3 * u
    u5 = u4 * u
    s = 10.0 * u3 - 15.0 * u4 + 6.0 * u5
    ds = (30.0 * u2 - 60.0 * u3 + 30.0 * u4) / duration
    d2s = (60.0 * u - 180.0 * u2 + 120.0 * u3) / (duration * duration)
    d3s = (60.0 - 360.0 * u + 360.0 * u2) / (duration * duration * duration)
    return (s, ds, d2s, d3s)


def _eval_trapezoidal(
    tau: float,
    duration: float,
    *,
    accel_fraction: float = 0.25,
) -> tuple[float, float, float, float]:
    """Return normalized (s, ds/dt, d2s/dt2, d3s/dt3) for symmetric trapezoidal velocity."""
    if duration <= 0.0:
        return (1.0, 0.0, 0.0, 0.0)
    ta = duration * accel_fraction
    v_peak = 1.0 / (duration * (1.0 - accel_fraction))
    a_mag = v_peak / ta
    t = max(0.0, min(duration, tau))
    if t <= ta:
        s = 0.5 * a_mag * t * t
        return (s, a_mag * t, a_mag, 0.0)
    if t < duration - ta:
        s = 0.5 * a_mag * ta * ta + v_peak * (t - ta)
        return (s, v_peak, 0.0, 0.0)
    rem = duration - t
    s = 1.0 - 0.5 * a_mag * rem * rem
    return (s, a_mag * rem, -a_mag, 0.0)


def _eval_s_curve_7seg(tau: float, duration: float) -> tuple[float, float, float, float]:
    """Return normalized (s, ds/dt, d2s/dt2, d3s/dt3) for symmetric 7-segment S-curve.

    Uses equal jerk/constant-accel slices (tj = T/8, ta = T/8, tc = T/4):
    - peak velocity:     1.6 / T
    - peak acceleration: 6.4 / T^2
    - peak jerk:         51.2 / T^3
    Exact C^2 continuity with s(0)=0, v(0)=a(0)=0 and s(T)=1, v(T)=a(T)=0.
    """
    if duration <= 0.0:
        return (1.0, 0.0, 0.0, 0.0)
    tj = duration / 8.0
    v_peak = 1.6 / duration
    a_peak = 6.4 / (duration * duration)
    j_peak = 51.2 / (duration * duration * duration)
    t = max(0.0, min(duration, tau))

    s1_end = (1.0 / 6.0) * a_peak * tj * tj
    v1_end = 0.5 * a_peak * tj
    s2_end = s1_end + v1_end * tj + 0.5 * a_peak * tj * tj
    v2_end = v1_end + a_peak * tj
    s3_end = s2_end + v2_end * tj + 0.5 * a_peak * tj * tj - (1.0 / 6.0) * j_peak * tj**3
    s4_end = s3_end + v_peak * (2.0 * tj)

    if t <= tj:
        dt = t
        return ((1.0 / 6.0) * j_peak * dt**3, 0.5 * j_peak * dt**2, j_peak * dt, j_peak)
    if t <= 2.0 * tj:
        dt = t - tj
        return (
            s1_end + v1_end * dt + 0.5 * a_peak * dt**2,
            v1_end + a_peak * dt,
            a_peak,
            0.0,
        )
    if t <= 3.0 * tj:
        dt = t - 2.0 * tj
        return (
            s2_end + v2_end * dt + 0.5 * a_peak * dt**2 - (1.0 / 6.0) * j_peak * dt**3,
            v2_end + a_peak * dt - 0.5 * j_peak * dt**2,
            a_peak - j_peak * dt,
            -j_peak,
        )
    if t <= 5.0 * tj:
        dt = t - 3.0 * tj
        return (s3_end + v_peak * dt, v_peak, 0.0, 0.0)
    if t <= 6.0 * tj:
        dt = t - 5.0 * tj
        return (
            s4_end + v_peak * dt - (1.0 / 6.0) * j_peak * dt**3,
            v_peak - 0.5 * j_peak * dt**2,
            -j_peak * dt,
            -j_peak,
        )
    if t <= 7.0 * tj:
        dt = t - 6.0 * tj
        s5_end = s4_end + v_peak * tj - (1.0 / 6.0) * j_peak * tj**3
        v5_end = v_peak - 0.5 * j_peak * tj**2
        return (
            s5_end + v5_end * dt - 0.5 * a_peak * dt**2,
            v5_end - a_peak * dt,
            -a_peak,
            0.0,
        )
    # Final segment [7*tj, 8*tj]: mirror of segment 1 for zero terminal velocity & accel.
    rem = duration - t
    return (
        1.0 - (1.0 / 6.0) * j_peak * rem**3,
        0.5 * j_peak * rem**2,
        -j_peak * rem,
        j_peak,
    )


def _rpy_to_quat(roll: float, pitch: float, yaw: float) -> tuple[float, float, float, float]:
    cr, sr = cos(0.5 * roll), sin(0.5 * roll)
    cp, sp = cos(0.5 * pitch), sin(0.5 * pitch)
    cy, sy = cos(0.5 * yaw), sin(0.5 * yaw)
    return (
        sr * cp * cy - cr * sp * sy,
        cr * sp * cy + sr * cp * sy,
        cr * cp * sy - sr * sp * cy,
        cr * cp * cy + sr * sp * sy,
    )


def _quat_to_rpy(q: tuple[float, float, float, float]) -> tuple[float, float, float]:
    qx, qy, qz, qw = q
    sinr_cosp = 2.0 * (qw * qx + qy * qz)
    cosr_cosp = 1.0 - 2.0 * (qx * qx + qy * qy)
    roll = atan2(sinr_cosp, cosr_cosp)

    sinp = max(-1.0, min(1.0, 2.0 * (qw * qy - qz * qx)))
    pitch = asin(sinp)

    siny_cosp = 2.0 * (qw * qz + qx * qy)
    cosy_cosp = 1.0 - 2.0 * (qy * qy + qz * qz)
    yaw = atan2(siny_cosp, cosy_cosp)
    return (roll, pitch, yaw)


def _slerp(
    q0: tuple[float, float, float, float],
    q1: tuple[float, float, float, float],
    u: float,
) -> tuple[float, float, float, float]:
    dot = q0[0] * q1[0] + q0[1] * q1[1] + q0[2] * q1[2] + q0[3] * q1[3]
    if dot < 0.0:
        q1 = (-q1[0], -q1[1], -q1[2], -q1[3])
        dot = -dot
    if dot > 0.9995:
        raw = tuple(q0[i] + u * (q1[i] - q0[i]) for i in range(4))
        norm = sqrt(sum(v * v for v in raw)) or 1.0
        return (raw[0] / norm, raw[1] / norm, raw[2] / norm, raw[3] / norm)
    theta_0 = acos(max(-1.0, min(1.0, dot)))
    sin_theta_0 = sin(theta_0)
    s0 = sin((1.0 - u) * theta_0) / sin_theta_0
    s1 = sin(u * theta_0) / sin_theta_0
    return (
        s0 * q0[0] + s1 * q1[0],
        s0 * q0[1] + s1 * q1[1],
        s0 * q0[2] + s1 * q1[2],
        s0 * q0[3] + s1 * q1[3],
    )


def _point_to_segment_distance(
    p: tuple[float, float, float],
    a: tuple[float, float, float],
    b: tuple[float, float, float],
) -> float:
    abx, aby, abz = b[0] - a[0], b[1] - a[1], b[2] - a[2]
    len_sq = abx * abx + aby * aby + abz * abz
    if len_sq <= 1e-12:
        return sqrt((p[0] - a[0]) ** 2 + (p[1] - a[1]) ** 2 + (p[2] - a[2]) ** 2)
    t = max(
        0.0,
        min(
            1.0,
            ((p[0] - a[0]) * abx + (p[1] - a[1]) * aby + (p[2] - a[2]) * abz) / len_sq,
        ),
    )
    return sqrt(
        (p[0] - (a[0] + t * abx)) ** 2
        + (p[1] - (a[1] + t * aby)) ** 2
        + (p[2] - (a[2] + t * abz)) ** 2
    )


def _q_distance(a: tuple[float, ...], b: tuple[float, ...]) -> float:
    return sqrt(sum((x - y) ** 2 for x, y in zip(a, b, strict=True)))


def _steer_q(
    q_from: tuple[float, ...],
    q_to: tuple[float, ...],
    step_rad: float,
) -> tuple[float, ...]:
    dist = _q_distance(q_from, q_to)
    if dist <= step_rad or dist <= 1e-12:
        return q_to
    ratio = step_rad / dist
    return tuple(a + (b - a) * ratio for a, b in zip(q_from, q_to, strict=True))


class HIYELXMotionPlanner:
    """Branded HIYELX trajectory planner & pre-flight analyzer (50 Hz deterministic)."""

    def __init__(
        self,
        solver: HIYELXSolver,
        *,
        dt_s: float = DEFAULT_CONTROL_DT_S,
        effective_inertia_kg_m2: float = _DEFAULT_EFFECTIVE_INERTIA_KG_M2,
    ) -> None:
        if not isfinite(dt_s) or dt_s <= 0.0:
            raise MotionLimitViolationError("dt_s must be positive")
        if not isfinite(effective_inertia_kg_m2) or effective_inertia_kg_m2 <= 0.0:
            raise MotionLimitViolationError("effective_inertia_kg_m2 must be positive")
        self._solver = solver
        self._dt_s = dt_s
        self._inertia = effective_inertia_kg_m2

    @property
    def dt_s(self) -> float:
        return self._dt_s

    @property
    def solver(self) -> HIYELXSolver:
        return self._solver

    def plan_path(
        self,
        waypoints: Sequence[JointTarget | Pose],
        *,
        profile: MotionProfile = "smooth",
        max_speed: float = 1.0,
        max_acceleration: float = 1.0,
        max_jerk_scale: float = 1.0,
        max_torque_scale: float = 1.0,
        avoid_collision: bool = True,
    ) -> Trajectory:
        """Plan a 20 ms (50 Hz) deterministic joint-space trajectory across waypoints.

        Supports ``"smooth"`` (5th-order min-jerk), ``"trapezoidal"``, and ``"s_curve"``
        (7-segment jerk-limited S-curve). Enforces joint, velocity, acceleration, jerk,
        torque, and self-collision constraints before returning.
        """
        if len(waypoints) < 2:
            raise MotionPlanningError("at least 2 waypoints are required to plan a trajectory")
        if profile not in ("smooth", "trapezoidal", "s_curve"):
            raise MotionPlanningError(f"unsupported motion profile {profile!r}")
        for label, scale in (
            ("max_speed", max_speed),
            ("max_acceleration", max_acceleration),
            ("max_jerk_scale", max_jerk_scale),
            ("max_torque_scale", max_torque_scale),
        ):
            if not isfinite(scale) or scale <= 0.0 or scale > 1.0:
                raise MotionLimitViolationError(f"{label} must be within (0.0, 1.0]")

        chain = self._solver.chain
        if chain.dof == 0:
            raise MotionPlanningError("cannot plan motion for a 0-DOF kinematic chain")

        resolved_waypoints = self._resolve_waypoints(waypoints, avoid_collision=avoid_collision)
        joint_names = chain.joint_names

        points: list[TrajectoryPoint] = []
        current_time = 0.0
        peak_vel = 0.0
        peak_acc = 0.0
        peak_jerk = 0.0
        peak_torque = 0.0

        for seg_idx in range(len(resolved_waypoints) - 1):
            q0 = resolved_waypoints[seg_idx]
            q1 = resolved_waypoints[seg_idx + 1]
            deltas = [q1[k] - q0[k] for k in range(chain.dof)]

            seg_duration = self._dt_s
            for k, spec in enumerate(chain.joints):
                dq = abs(deltas[k])
                if dq <= 1e-12:
                    continue
                v_lim = spec.limit.max_velocity_rad_s * max_speed
                a_lim_kin = spec.limit.max_acceleration_rad_s2 * max_acceleration
                a_lim_torque = (spec.limit.max_effort_nm * max_torque_scale) / self._inertia
                a_lim = min(a_lim_kin, a_lim_torque)
                j_lim = spec.limit.max_jerk_rad_s3 * max_jerk_scale

                if profile == "smooth":
                    t_vel = (1.875 * dq) / v_lim
                    t_acc = sqrt((5.773502692 * dq) / a_lim)
                    t_jrk = ((60.0 * dq) / j_lim) ** (1.0 / 3.0)
                    seg_duration = max(seg_duration, t_vel, t_acc, t_jrk)
                elif profile == "s_curve":
                    t_vel = (1.6 * dq) / v_lim
                    t_acc = sqrt((6.4 * dq) / a_lim)
                    t_jrk = ((51.2 * dq) / j_lim) ** (1.0 / 3.0)
                    seg_duration = max(seg_duration, t_vel, t_acc, t_jrk)
                else:
                    t_vel = ((4.0 / 3.0) * dq) / v_lim
                    t_acc = sqrt(((16.0 / 3.0) * dq) / a_lim)
                    seg_duration = max(seg_duration, t_vel, t_acc)

            steps = max(1, ceil(seg_duration / self._dt_s))
            quantized_duration = steps * self._dt_s

            start_step = 0 if seg_idx == 0 else 1
            for step in range(start_step, steps + 1):
                tau = step * self._dt_s
                if profile == "smooth":
                    s, ds, d2s, d3s = _eval_minimum_jerk(tau, quantized_duration)
                elif profile == "s_curve":
                    s, ds, d2s, d3s = _eval_s_curve_7seg(tau, quantized_duration)
                else:
                    s, ds, d2s, d3s = _eval_trapezoidal(tau, quantized_duration)

                pos = tuple(q0[k] + deltas[k] * s for k in range(chain.dof))
                vel = tuple(deltas[k] * ds for k in range(chain.dof))
                acc = tuple(deltas[k] * d2s for k in range(chain.dof))
                jerk = tuple(deltas[k] * d3s for k in range(chain.dof))
                torques = tuple(self._inertia * acc[k] for k in range(chain.dof))

                for k, spec in enumerate(chain.joints):
                    if not spec.limit.contains(pos[k], tolerance=1e-6):
                        raise MotionLimitViolationError(
                            f"planned sample violates limit on joint {spec.name!r}: {pos[k]:.4f}"
                        )
                joint_map = dict(zip(joint_names, pos, strict=True))
                pose_diag = self._solver.analyze_pose(joint_map)
                if avoid_collision and pose_diag.clearance.colliding:
                    raise MotionCollisionError(
                        f"self-collision detected at t={current_time + tau:.3f}s "
                        f"(segment {seg_idx}, "
                        f"clearance {pose_diag.clearance.min_clearance_mm:.1f} mm)"
                    )

                peak_vel = max(peak_vel, *(abs(v) for v in vel))
                peak_acc = max(peak_acc, *(abs(a) for a in acc))
                peak_jerk = max(peak_jerk, *(abs(j) for j in jerk))
                peak_torque = max(peak_torque, *(abs(t) for t in torques))

                points.append(
                    TrajectoryPoint(
                        time_s=round(current_time + tau, 9),
                        positions=pos,
                        velocities=vel,
                        accelerations=acc,
                        jerks=jerk,
                        estimated_torques_nm=torques,
                        manipulability=pose_diag.manipulability,
                        condition_number=pose_diag.condition_number,
                        min_clearance_m=pose_diag.clearance.min_clearance_m,
                    )
                )

            current_time += quantized_duration

        return Trajectory(
            joint_names=joint_names,
            dt_s=self._dt_s,
            profile=profile,
            points=tuple(points),
            duration_s=round(current_time, 9),
            max_velocity_rad_s=peak_vel,
            max_acceleration_rad_s2=peak_acc,
            max_jerk_rad_s3=peak_jerk,
            max_torque_nm=peak_torque,
            space="joint",
        )

    def plan_cartesian_path(
        self,
        poses: Sequence[Pose],
        *,
        profile: MotionProfile = "s_curve",
        linear_speed_m_s: float = 0.25,
        max_speed: float = 1.0,
        max_acceleration: float = 1.0,
        orientation_weight: float = 0.0,
        position_tolerance_m: float = 2e-3,
        avoid_collision: bool = True,
        initial_joints: JointTarget | None = None,
    ) -> Trajectory:
        """Plan a 50 Hz straight-line Cartesian path with SLERP and automatic time-scaling."""
        if len(poses) < 2:
            raise MotionPlanningError("at least 2 Cartesian poses are required")
        if not isfinite(linear_speed_m_s) or linear_speed_m_s <= 0.0:
            raise MotionLimitViolationError("linear_speed_m_s must be positive")
        if not isfinite(max_speed) or max_speed <= 0.0 or max_speed > 1.0:
            raise MotionLimitViolationError("max_speed must be within (0.0, 1.0]")
        if not isfinite(max_acceleration) or max_acceleration <= 0.0 or max_acceleration > 1.0:
            raise MotionLimitViolationError("max_acceleration must be within (0.0, 1.0]")
        if profile not in ("smooth", "trapezoidal", "s_curve"):
            raise MotionPlanningError(f"unsupported motion profile {profile!r}")

        chain = self._solver.chain
        if chain.dof == 0:
            raise MotionPlanningError("cannot plan Cartesian path for a 0-DOF chain")

        joint_names = chain.joint_names
        eff_speed = linear_speed_m_s * max_speed
        dof = chain.dof

        # Step 1: Sample geometric straight-line + SLERP joint curves per segment (branch-locked).
        prev_joints: dict[str, float] | None = (
            initial_joints.as_dict() if initial_joints is not None else None
        )
        segment_curves: list[tuple[list[tuple[float, ...]], float]] = []
        track_tol = min(position_tolerance_m, 2e-4)

        for seg_idx in range(len(poses) - 1):
            p0 = poses[seg_idx]
            p1 = poses[seg_idx + 1]
            dist = p0.distance_to(p1)
            q0_quat = _rpy_to_quat(*p0.orientation_rpy)
            q1_quat = _rpy_to_quat(*p1.orientation_rpy)

            geom_samples = max(12, ceil(dist / 0.008))
            curve: list[tuple[float, ...]] = []
            for idx in range(geom_samples + 1):
                u = idx / geom_samples
                roll, pitch, yaw = _quat_to_rpy(_slerp(q0_quat, q1_quat, u))
                wp_pose = Pose(
                    x=p0.x + (p1.x - p0.x) * u,
                    y=p0.y + (p1.y - p0.y) * u,
                    z=p0.z + (p1.z - p0.z) * u,
                    roll=roll,
                    pitch=pitch,
                    yaw=yaw,
                )
                is_first = seg_idx == 0 and idx == 0
                ik = self._solver.solve_ik(
                    wp_pose,
                    initial_joints=prev_joints,
                    position_tolerance_m=track_tol if not is_first else position_tolerance_m,
                    orientation_weight=orientation_weight,
                    nullspace_gain=0.0,
                    multi_seed=is_first and prev_joints is None,
                    max_iterations=120,
                    damping=0.03,
                    avoid_collision=avoid_collision,
                    raise_on_failure=False,
                )
                if not ik.converged:
                    if ik.self_collision and avoid_collision:
                        raise MotionCollisionError(
                            f"Cartesian path self-collision on segment {seg_idx}: {ik.reason}"
                        )
                    raise MotionPlanningError(
                        f"Cartesian path IK failed on segment {seg_idx}: {ik.reason}"
                    )
                q_map = ik.joint_target.as_dict()
                ordered_q = tuple(q_map[name] for name in joint_names)
                prev_joints = q_map
                curve.append(ordered_q)

            # Step 2: Time-parameterize segment respecting Cartesian speed AND joint vel/acc/torque.
            max_dq_du = [0.0] * dof
            max_d2q_du2 = [0.0] * dof
            du = 1.0 / geom_samples
            for i in range(1, geom_samples):
                for k in range(dof):
                    dq_du = abs(curve[i + 1][k] - curve[i - 1][k]) / (2.0 * du)
                    d2q_du2 = abs(curve[i + 1][k] - 2.0 * curve[i][k] + curve[i - 1][k]) / (du * du)
                    max_dq_du[k] = max(max_dq_du[k], dq_du)
                    max_d2q_du2[k] = max(max_d2q_du2[k], d2q_du2)

            v_profile_peak = (
                1.6 if profile == "s_curve" else 1.875 if profile == "smooth" else 4.0 / 3.0
            )
            a_profile_peak = (
                6.4 if profile == "s_curve" else 5.773502692 if profile == "smooth" else 16.0 / 3.0
            )
            seg_dur = max(self._dt_s * 4.0, (dist / eff_speed) * v_profile_peak)

            for k, spec in enumerate(chain.joints):
                v_lim = spec.limit.max_velocity_rad_s * max_speed
                a_lim = min(
                    spec.limit.max_acceleration_rad_s2 * max_acceleration,
                    spec.limit.max_effort_nm / self._inertia,
                )
                if max_dq_du[k] > 1e-9:
                    seg_dur = max(seg_dur, (max_dq_du[k] * v_profile_peak) / v_lim)
                    # Total accel bound: |q''(t)| <= |q'(u)| * |s''(t)| + |q''(u)| * (s'(t))^2
                    acc_coeff = max_dq_du[k] * a_profile_peak + max_d2q_du2[k] * (v_profile_peak**2)
                    seg_dur = max(seg_dur, sqrt(acc_coeff / a_lim) * 1.15)

            segment_curves.append((curve, seg_dur))

        # Step 3: Sample smooth time-parameterized curve at exact 50 Hz (20 ms) ticks.
        raw_samples: list[tuple[float, tuple[float, ...], float, float, float]] = []
        current_time = 0.0

        for seg_idx, (curve, seg_dur) in enumerate(segment_curves):
            steps = max(4, ceil(seg_dur / self._dt_s))
            q_dur = steps * self._dt_s
            n_curve = len(curve) - 1
            start_step = 0 if seg_idx == 0 else 1

            for step in range(start_step, steps + 1):
                tau = step * self._dt_s
                if profile == "s_curve":
                    s, _, _, _ = _eval_s_curve_7seg(tau, q_dur)
                elif profile == "smooth":
                    s, _, _, _ = _eval_minimum_jerk(tau, q_dur)
                else:
                    s, _, _, _ = _eval_trapezoidal(tau, q_dur)

                scaled = max(0.0, min(float(n_curve), s * n_curve))
                idx0 = int(scaled)
                idx1 = min(n_curve, idx0 + 1)
                frac = scaled - idx0
                pos = tuple(
                    curve[idx0][k] + (curve[idx1][k] - curve[idx0][k]) * frac
                    for k in range(dof)
                )
                diag = self._solver.analyze_pose(dict(zip(joint_names, pos, strict=True)))
                if avoid_collision and diag.clearance.colliding:
                    raise MotionCollisionError(
                        f"Cartesian path self-collision at t={current_time + tau:.3f}s"
                    )
                raw_samples.append(
                    (
                        round(current_time + tau, 9),
                        pos,
                        diag.manipulability,
                        diag.condition_number,
                        diag.clearance.min_clearance_m,
                    )
                )
            current_time += q_dur

        count = len(raw_samples)
        vels: list[tuple[float, ...]] = []
        for i in range(count):
            if i == 0 or i == count - 1:
                vels.append((0.0,) * dof)
            else:
                vels.append(
                    tuple(
                        (raw_samples[i + 1][1][k] - raw_samples[i - 1][1][k]) / (2.0 * self._dt_s)
                        for k in range(dof)
                    )
                )
        accs: list[tuple[float, ...]] = []
        for i in range(count):
            if i == 0 or i == count - 1:
                accs.append((0.0,) * dof)
            else:
                accs.append(
                    tuple(
                        (vels[i + 1][k] - vels[i - 1][k]) / (2.0 * self._dt_s)
                        for k in range(dof)
                    )
                )
        jerks: list[tuple[float, ...]] = []
        for i in range(count):
            if i == 0 or i == count - 1:
                jerks.append((0.0,) * dof)
            else:
                jerks.append(
                    tuple(
                        (accs[i + 1][k] - accs[i - 1][k]) / (2.0 * self._dt_s)
                        for k in range(dof)
                    )
                )

        points: list[TrajectoryPoint] = []
        peak_vel = 0.0
        peak_acc = 0.0
        peak_jerk = 0.0
        peak_torque = 0.0
        for i in range(count):
            t_s, pos, manip, kappa, clear_m = raw_samples[i]
            torques = tuple(self._inertia * accs[i][k] for k in range(dof))
            peak_vel = max(peak_vel, *(abs(v) for v in vels[i]))
            peak_acc = max(peak_acc, *(abs(a) for a in accs[i]))
            peak_jerk = max(peak_jerk, *(abs(j) for j in jerks[i]))
            peak_torque = max(peak_torque, *(abs(tq) for tq in torques))
            points.append(
                TrajectoryPoint(
                    time_s=t_s,
                    positions=pos,
                    velocities=vels[i],
                    accelerations=accs[i],
                    jerks=jerks[i],
                    estimated_torques_nm=torques,
                    manipulability=manip,
                    condition_number=kappa,
                    min_clearance_m=clear_m,
                )
            )

        return Trajectory(
            joint_names=joint_names,
            dt_s=self._dt_s,
            profile=profile,
            points=tuple(points),
            duration_s=round(current_time, 9),
            max_velocity_rad_s=peak_vel,
            max_acceleration_rad_s2=peak_acc,
            max_jerk_rad_s3=peak_jerk,
            max_torque_nm=peak_torque,
            space="cartesian",
        )

    def analyze(
        self,
        trajectory: Trajectory,
        *,
        singularity_kappa_warn: float = 15.0,
        singularity_kappa_fail: float = 50.0,
        min_clearance_warn_m: float = 0.035,
        min_clearance_fail_m: float | None = None,
        torque_warn_ratio: float = 0.75,
    ) -> MotionAnalysisReport:
        """Produce a structured fail-closed Pre-Flight Motion Analysis Report."""
        if not trajectory.points:
            raise MotionPlanningError("cannot analyze an empty trajectory")

        chain = self._solver.chain
        clearance_fail = (
            self._solver.min_self_collision_clearance_m
            if min_clearance_fail_m is None
            else min_clearance_fail_m
        )
        dof = chain.dof

        max_vel_ratio = [0.0] * dof
        max_acc_ratio = [0.0] * dof
        max_jerk_ratio = [0.0] * dof
        max_torque_ratio = [0.0] * dof
        min_margin = [float("inf")] * dof

        min_manip = float("inf")
        max_kappa = 0.0
        worst_sing_t = 0.0
        min_clear_m = float("inf")
        closest_pair: tuple[str, str] | None = None

        for pt in trajectory.points:
            j_map = dict(zip(trajectory.joint_names, pt.positions, strict=True))
            diag = self._solver.analyze_pose(j_map)
            if diag.manipulability < min_manip:
                min_manip = diag.manipulability
            if diag.condition_number > max_kappa:
                max_kappa = diag.condition_number
                worst_sing_t = pt.time_s
            if diag.clearance.min_clearance_m < min_clear_m:
                min_clear_m = diag.clearance.min_clearance_m
                closest_pair = diag.clearance.closest_pair

            for k, spec in enumerate(chain.joints):
                lim = spec.limit
                max_vel_ratio[k] = max(
                    max_vel_ratio[k], abs(pt.velocities[k]) / lim.max_velocity_rad_s
                )
                max_acc_ratio[k] = max(
                    max_acc_ratio[k], abs(pt.accelerations[k]) / lim.max_acceleration_rad_s2
                )
                max_jerk_ratio[k] = max(
                    max_jerk_ratio[k], abs(pt.jerks[k]) / lim.max_jerk_rad_s3
                )
                max_torque_ratio[k] = max(
                    max_torque_ratio[k], abs(pt.estimated_torques_nm[k]) / lim.max_effort_nm
                )
                min_margin[k] = min(min_margin[k], lim.margin_rad(pt.positions[k]))

        summaries = tuple(
            JointUsageSummary(
                joint_name=spec.name,
                max_velocity_ratio=max_vel_ratio[k],
                max_acceleration_ratio=max_acc_ratio[k],
                max_jerk_ratio=max_jerk_ratio[k],
                max_torque_ratio=max_torque_ratio[k],
                min_limit_margin_rad=min_margin[k],
            )
            for k, spec in enumerate(chain.joints)
        )

        worst_margin = min(min_margin) if min_margin else 0.0
        peak_v = max(max_vel_ratio) if max_vel_ratio else 0.0
        peak_a = max(max_acc_ratio) if max_acc_ratio else 0.0
        peak_j = max(max_jerk_ratio) if max_jerk_ratio else 0.0
        peak_t = max(max_torque_ratio) if max_torque_ratio else 0.0

        limit_status: GateStatus = (
            "fail" if worst_margin < -1e-5 else "warn" if worst_margin < 0.05 else "pass"
        )
        clear_status: GateStatus = (
            "fail"
            if min_clear_m < clearance_fail
            else "warn"
            if min_clear_m < min_clearance_warn_m
            else "pass"
        )
        sing_status: GateStatus = (
            "fail"
            if max_kappa >= singularity_kappa_fail
            else "warn"
            if max_kappa >= singularity_kappa_warn
            else "pass"
        )
        dyn_max = max(peak_v, peak_a, peak_t)
        dyn_status: GateStatus = (
            "fail" if dyn_max > 1.001 else "warn" if dyn_max >= torque_warn_ratio else "pass"
        )

        gates = (
            PreFlightGate(
                name="Joint Limits",
                status=limit_status,
                metric=f"margin {worst_margin:.3f} rad",
                threshold=">= 0.000 rad",
                detail="All joints stay within configured hard angular bounds.",
            ),
            PreFlightGate(
                name="Self-Collision",
                status=clear_status,
                metric=f"{min_clear_m * 1000.0:.1f} mm",
                threshold=f">= {clearance_fail * 1000.0:.1f} mm",
                detail=(
                    f"Closest links: {closest_pair[0]} <-> {closest_pair[1]}"
                    if closest_pair is not None
                    else "No non-adjacent link overlap."
                ),
            ),
            PreFlightGate(
                name="Singularity (κ)",
                status=sing_status,
                metric=f"κ = {max_kappa:.2f} (μ_min={min_manip:.3f})",
                threshold=f"< {singularity_kappa_fail:.1f}",
                detail=f"Worst Jacobian conditioning at t={worst_sing_t:.2f}s.",
            ),
            PreFlightGate(
                name="Velocity / Accel / Torque",
                status=dyn_status,
                metric=f"peak {dyn_max * 100.0:.1f}%",
                threshold="<= 100.0%",
                detail=(
                    f"v={peak_v * 100.0:.0f}% a={peak_a * 100.0:.0f}% "
                    f"j={peak_j * 100.0:.0f}% τ={peak_t * 100.0:.0f}%"
                ),
            ),
        )

        statuses = {g.status for g in gates}
        overall: GateStatus = (
            "fail" if "fail" in statuses else "warn" if "warn" in statuses else "pass"
        )

        return MotionAnalysisReport(
            passed=overall != "fail",
            status=overall,
            duration_s=trajectory.duration_s,
            frame_count=len(trajectory.points),
            sample_rate_hz=trajectory.sample_rate_hz,
            min_manipulability=min_manip,
            max_condition_number=max_kappa,
            worst_singularity_time_s=worst_sing_t,
            min_clearance_m=min_clear_m,
            closest_link_pair=closest_pair,
            peak_velocity_ratio=peak_v,
            peak_acceleration_ratio=peak_a,
            peak_jerk_ratio=peak_j,
            peak_torque_ratio=peak_t,
            joint_summaries=summaries,
            gates=gates,
        )

    def _resolve_waypoints(
        self,
        waypoints: Sequence[JointTarget | Pose],
        *,
        avoid_collision: bool,
    ) -> list[tuple[float, ...]]:
        chain = self._solver.chain
        resolved: list[tuple[float, ...]] = []
        previous: dict[str, float] | None = None

        for idx, wp in enumerate(waypoints):
            if isinstance(wp, Pose):
                ik = self._solver.solve_ik(
                    wp,
                    initial_joints=previous,
                    avoid_collision=avoid_collision,
                    raise_on_failure=False,
                )
                if not ik.converged:
                    if ik.self_collision and avoid_collision:
                        raise MotionCollisionError(
                            f"waypoint {idx} causes self-collision: {ik.reason}"
                        )
                    raise MotionPlanningError(f"waypoint {idx} unreachable: {ik.reason}")
                q_map = ik.joint_target.as_dict()
            else:
                q_map = wp.as_dict()
                for spec in chain.joints:
                    if spec.name not in q_map:
                        raise MotionLimitViolationError(
                            f"waypoint {idx} missing joint {spec.name!r}"
                        )
                    val = q_map[spec.name]
                    if not spec.limit.contains(val):
                        raise MotionLimitViolationError(
                            f"waypoint {idx} joint {spec.name!r}={val:.4f} rad outside "
                            f"[{spec.limit.lower_rad:.4f}, {spec.limit.upper_rad:.4f}]"
                        )
                if avoid_collision and self._solver.check_self_collision(q_map):
                    raise MotionCollisionError(f"waypoint {idx} violates self-collision clearance")

            ordered_q = tuple(q_map[spec.name] for spec in chain.joints)
            resolved.append(ordered_q)
            previous = dict(zip(chain.joint_names, ordered_q, strict=True))

        return resolved

    def _is_state_collision_free(
        self,
        q: tuple[float, ...],
        obstacles: Sequence[WorkspaceObstacle],
        *,
        obstacle_margin_m: float,
    ) -> bool:
        chain = self._solver.chain
        for val, spec in zip(q, chain.joints, strict=True):
            if not spec.limit.contains(val, tolerance=1e-6):
                return False
        q_map = dict(zip(chain.joint_names, q, strict=True))
        if self._solver.check_self_collision(q_map):
            return False
        if not obstacles:
            return True
        pts = self._solver.link_positions(q_map)
        for obs in obstacles:
            for i in range(len(pts) - 1):
                dist = _point_to_segment_distance(obs.position, pts[i], pts[i + 1]) - obs.radius_m
                if dist < obstacle_margin_m:
                    return False
        return True

    def _is_edge_collision_free(
        self,
        q0: tuple[float, ...],
        q1: tuple[float, ...],
        obstacles: Sequence[WorkspaceObstacle],
        *,
        check_resolution_rad: float,
        obstacle_margin_m: float,
    ) -> bool:
        dist = _q_distance(q0, q1)
        steps = max(1, ceil(dist / max(1e-3, check_resolution_rad)))
        for idx in range(1, steps + 1):
            u = idx / steps
            q = tuple(a + (b - a) * u for a, b in zip(q0, q1, strict=True))
            if not self._is_state_collision_free(q, obstacles, obstacle_margin_m=obstacle_margin_m):
                return False
        return True

    def _shortcut_path(
        self,
        path: list[tuple[float, ...]],
        obstacles: Sequence[WorkspaceObstacle],
        *,
        check_resolution_rad: float,
        obstacle_margin_m: float,
    ) -> list[tuple[float, ...]]:
        if len(path) <= 2:
            return path
        cleaned = [path[0]]
        cursor = 0
        while cursor < len(path) - 1:
            farthest = cursor + 1
            for candidate in range(len(path) - 1, cursor + 1, -1):
                if self._is_edge_collision_free(
                    path[cursor],
                    path[candidate],
                    obstacles,
                    check_resolution_rad=check_resolution_rad,
                    obstacle_margin_m=obstacle_margin_m,
                ):
                    farthest = candidate
                    break
            cleaned.append(path[farthest])
            cursor = farthest
        return cleaned

    def plan_collision_free_path(
        self,
        start: JointTarget | Pose,
        goal: JointTarget | Pose,
        *,
        obstacles: Sequence[WorkspaceObstacle] = (),
        profile: MotionProfile = "s_curve",
        max_speed: float = 0.7,
        max_acceleration: float = 0.85,
        max_jerk_scale: float = 0.85,
        step_size_rad: float = 0.28,
        obstacle_margin_m: float = 0.015,
        max_iterations: int = 400,
        seed: int = 42,
    ) -> Trajectory:
        """Plan a deterministic collision-free 50 Hz trajectory using Bidirectional RRT-Connect
        with greedy path shortcutting and jerk-limited time parameterization.
        """
        chain = self._solver.chain
        resolved = self._resolve_waypoints([start, goal], avoid_collision=True)
        q_start, q_goal = resolved[0], resolved[1]
        check_res = min(0.12, step_size_rad * 0.5)

        if not self._is_state_collision_free(
            q_start, obstacles, obstacle_margin_m=obstacle_margin_m
        ):
            raise MotionCollisionError("start state violates obstacle or self-collision clearance")
        if not self._is_state_collision_free(
            q_goal, obstacles, obstacle_margin_m=obstacle_margin_m
        ):
            raise MotionCollisionError("goal state violates obstacle or self-collision clearance")

        if self._is_edge_collision_free(
            q_start,
            q_goal,
            obstacles,
            check_resolution_rad=check_res,
            obstacle_margin_m=obstacle_margin_m,
        ):
            waypoints_q = [q_start, q_goal]
        else:
            rng = Random(seed)
            tree_a: list[tuple[tuple[float, ...], int]] = [(q_start, -1)]
            tree_b: list[tuple[tuple[float, ...], int]] = [(q_goal, -1)]
            swapped = False
            found_path: list[tuple[float, ...]] | None = None

            def extract(
                tree: list[tuple[tuple[float, ...], int]],
                idx: int,
            ) -> list[tuple[float, ...]]:
                seq: list[tuple[float, ...]] = []
                cur = idx
                while cur != -1:
                    q_node, parent = tree[cur]
                    seq.append(q_node)
                    cur = parent
                seq.reverse()
                return seq

            for iteration in range(max_iterations):
                if iteration % 6 == 0:
                    q_rand = tree_b[0][0]
                else:
                    q_rand = tuple(
                        rng.uniform(spec.limit.lower_rad, spec.limit.upper_rad)
                        for spec in chain.joints
                    )

                nearest_a = min(range(len(tree_a)), key=lambda i: _q_distance(tree_a[i][0], q_rand))
                q_new = _steer_q(tree_a[nearest_a][0], q_rand, step_size_rad)
                if self._is_edge_collision_free(
                    tree_a[nearest_a][0],
                    q_new,
                    obstacles,
                    check_resolution_rad=check_res,
                    obstacle_margin_m=obstacle_margin_m,
                ):
                    new_a_idx = len(tree_a)
                    tree_a.append((q_new, nearest_a))

                    # Greedily connect tree_b toward q_new
                    nearest_b = min(
                        range(len(tree_b)), key=lambda i: _q_distance(tree_b[i][0], q_new)
                    )
                    parent_b_idx = nearest_b
                    while True:
                        q_b = tree_b[parent_b_idx][0]
                        q_step = _steer_q(q_b, q_new, step_size_rad)
                        if not self._is_edge_collision_free(
                            q_b,
                            q_step,
                            obstacles,
                            check_resolution_rad=check_res,
                            obstacle_margin_m=obstacle_margin_m,
                        ):
                            break
                        new_b_idx = len(tree_b)
                        tree_b.append((q_step, parent_b_idx))
                        parent_b_idx = new_b_idx
                        if _q_distance(q_step, q_new) <= 1e-6:
                            path_a = extract(tree_a, new_a_idx)
                            path_b = extract(tree_b, parent_b_idx)
                            path_b.reverse()
                            full = path_a + path_b[1:]
                            found_path = list(reversed(full)) if swapped else full
                            break
                    if found_path is not None:
                        break

                tree_a, tree_b = tree_b, tree_a
                swapped = not swapped

            if found_path is None:
                raise MotionCollisionError(
                    "RRT-Connect could not find a collision-free path within iteration budget"
                )
            waypoints_q = self._shortcut_path(
                found_path,
                obstacles,
                check_resolution_rad=check_res,
                obstacle_margin_m=obstacle_margin_m,
            )

        targets = [
            JointTarget(dict(zip(chain.joint_names, q, strict=True))) for q in waypoints_q
        ]
        return self.plan_path(
            targets,
            profile=profile,
            max_speed=max_speed,
            max_acceleration=max_acceleration,
            max_jerk_scale=max_jerk_scale,
            avoid_collision=True,
        )


def plan_path(
    solver: HIYELXSolver,
    waypoints: Sequence[JointTarget | Pose],
    *,
    profile: MotionProfile = "smooth",
    max_speed: float = 1.0,
    max_acceleration: float = 1.0,
    max_jerk_scale: float = 1.0,
    dt_s: float = DEFAULT_CONTROL_DT_S,
    avoid_collision: bool = True,
) -> Trajectory:
    """Convenience entry point for HIYELX 50 Hz trajectory planning."""
    return HIYELXMotionPlanner(solver, dt_s=dt_s).plan_path(
        waypoints,
        profile=profile,
        max_speed=max_speed,
        max_acceleration=max_acceleration,
        max_jerk_scale=max_jerk_scale,
        avoid_collision=avoid_collision,
    )
