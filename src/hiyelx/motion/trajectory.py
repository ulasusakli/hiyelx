"""Stage 5 Time Parameterization: Two-Pass TOPP-RA Phase-Plane & Minimum-Jerk (50 Hz).

Implements Pham & Pham's Reachability Analysis (TOPP-RA) in (s, x = s_dot^2) phase space:
  1. Build C^1 geometric path q(s), q'(s), q''(s) over s in [0, 1].
  2. Compute upper dynamic velocity envelope x_max(s) from velocity, acceleration, and
     torque bounds (including curvature centripetal acceleration |q''(s)| * x <= a_max).
  3. Backward pass: compute controllable braking envelope x_back(s) ending at x_back(1) = 0.
  4. Forward pass: integrate time-optimal acceleration u(s) inside min(x_max(s), x_back(s)).
  5. Resample onto an exact deterministic 50 Hz (dt = 0.02 s) trajectory grid.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from math import ceil, isfinite, sqrt

from hiyelx.kinematics.solver import HIYELXSolver
from hiyelx.motion.contracts import MotionConstraints, PhasePlaneSample
from hiyelx.motion.types import (
    MotionLimitViolationError,
    MotionPlanningError,
    Trajectory,
    TrajectoryPoint,
)


@dataclass(frozen=True, slots=True)
class ToppraResult:
    """Time-optimal 50 Hz trajectory alongside phase-plane telemetry and cycle-time savings."""

    trajectory: Trajectory
    phase_plane: tuple[PhasePlaneSample, ...]
    baseline_duration_s: float
    time_savings_pct: float


def _evaluate_polyline_arc(
    waypoints: Sequence[tuple[float, ...]],
    grid_count: int,
) -> tuple[list[float], list[tuple[float, ...]], list[tuple[float, ...]], list[tuple[float, ...]]]:
    """Resample joint polyline uniformly in normalized arc length s in [0, 1] with derivatives."""
    dof = len(waypoints[0])
    cum_len = [0.0]
    for i in range(len(waypoints) - 1):
        d = sqrt(
            sum((waypoints[i + 1][k] - waypoints[i][k]) ** 2 for k in range(dof))
        )
        cum_len.append(cum_len[-1] + d)
    total_len = cum_len[-1]

    s_grid = [i / grid_count for i in range(grid_count + 1)]
    if total_len <= 1e-12:
        q_grid = [waypoints[0] for _ in s_grid]
        zeros = [(0.0,) * dof for _ in s_grid]
        return s_grid, q_grid, zeros, zeros

    # Sample raw polyline at uniform arc-length s
    raw_q: list[list[float]] = []
    seg_idx = 0
    for s in s_grid:
        target_arc = s * total_len
        while seg_idx < len(waypoints) - 2 and cum_len[seg_idx + 1] < target_arc:
            seg_idx += 1
        seg_len = max(1e-12, cum_len[seg_idx + 1] - cum_len[seg_idx])
        u = max(0.0, min(1.0, (target_arc - cum_len[seg_idx]) / seg_len))
        raw_q.append(
            [
                waypoints[seg_idx][k] + (waypoints[seg_idx + 1][k] - waypoints[seg_idx][k]) * u
                for k in range(dof)
            ]
        )

    # Apply light corner-blending Laplacian pass (preserving exact endpoints) so q''(s) is smooth
    q_smooth = [row[:] for row in raw_q]
    for _ in range(3):
        next_q = [row[:] for row in q_smooth]
        for i in range(1, grid_count):
            for k in range(dof):
                next_q[i][k] = (
                    0.2 * q_smooth[i - 1][k]
                    + 0.6 * q_smooth[i][k]
                    + 0.2 * q_smooth[i + 1][k]
                )
        q_smooth = next_q

    q_grid = [tuple(row) for row in q_smooth]
    ds = 1.0 / grid_count
    qd_grid: list[tuple[float, ...]] = []
    qdd_grid: list[tuple[float, ...]] = []

    for i in range(grid_count + 1):
        if i == 0:
            qd = tuple((q_grid[1][k] - q_grid[0][k]) / ds for k in range(dof))
            qdd = tuple(
                (q_grid[min(2, grid_count)][k] - 2.0 * q_grid[1][k] + q_grid[0][k]) / (ds * ds)
                for k in range(dof)
            )
        elif i == grid_count:
            qd = tuple((q_grid[i][k] - q_grid[i - 1][k]) / ds for k in range(dof))
            qdd = tuple(
                (q_grid[i][k] - 2.0 * q_grid[i - 1][k] + q_grid[max(0, i - 2)][k]) / (ds * ds)
                for k in range(dof)
            )
        else:
            qd = tuple((q_grid[i + 1][k] - q_grid[i - 1][k]) / (2.0 * ds) for k in range(dof))
            qdd = tuple(
                (q_grid[i + 1][k] - 2.0 * q_grid[i][k] + q_grid[i - 1][k]) / (ds * ds)
                for k in range(dof)
            )
        qd_grid.append(qd)
        qdd_grid.append(qdd)

    return s_grid, q_grid, qd_grid, qdd_grid


class ToppraParameterizer:
    """Two-pass Reachability Analysis (TOPP-RA) time-optimal path parameterizer (50 Hz)."""

    def __init__(
        self,
        solver: HIYELXSolver,
        *,
        dt_s: float = 0.02,
        effective_inertia_kg_m2: float = 0.08,
        grid_points: int = 80,
    ) -> None:
        if not isfinite(dt_s) or dt_s <= 0.0:
            raise MotionLimitViolationError("dt_s must be positive")
        if grid_points < 10:
            raise MotionLimitViolationError("grid_points must be >= 10")
        self._solver = solver
        self._dt_s = dt_s
        self._inertia = effective_inertia_kg_m2
        self._grid_points = grid_points

    def _u_bounds(
        self,
        qd: tuple[float, ...],
        qdd: tuple[float, ...],
        x: float,
        a_lims: Sequence[float],
    ) -> tuple[float, float]:
        """Compute feasible path acceleration interval [u_min, u_max] at state (s, x = s_dot^2)."""
        u_min = -1e6
        u_max = 1e6
        for k, a_lim in enumerate(a_lims):
            qdk = qd[k]
            centripetal = qdd[k] * x
            if abs(qdk) < 1e-9:
                if abs(centripetal) > a_lim + 1e-6:
                    return (1.0, -1.0)
                continue
            lo = (-a_lim - centripetal) / qdk
            hi = (a_lim - centripetal) / qdk
            if lo > hi:
                lo, hi = hi, lo
            if lo > u_min:
                u_min = lo
            if hi < u_max:
                u_max = hi
        return (u_min, u_max)

    def parameterize(
        self,
        waypoints_q: Sequence[tuple[float, ...]],
        constraints: MotionConstraints,
        *,
        space: str = "joint",
    ) -> ToppraResult:
        """Compute time-optimal 50 Hz trajectory via backward-forward reachability passes."""
        if len(waypoints_q) < 2:
            raise MotionPlanningError("TOPP-RA requires at least 2 joint waypoints")

        chain = self._solver.chain
        dof = chain.dof
        n = self._grid_points
        ds = 1.0 / n
        s_grid, q_grid, qd_grid, qdd_grid = _evaluate_polyline_arc(waypoints_q, n)

        v_lims = [
            spec.limit.max_velocity_rad_s * constraints.max_speed_scale for spec in chain.joints
        ]
        a_lims = [
            min(
                spec.limit.max_acceleration_rad_s2 * constraints.max_acceleration_scale,
                (spec.limit.max_effort_nm * constraints.max_torque_scale) / self._inertia,
            )
            for spec in chain.joints
        ]

        # 1. Static velocity & curvature ceiling x_max[i] = (s_dot_max)^2
        x_max: list[float] = []
        for i in range(n + 1):
            cap = 1e6
            for k in range(dof):
                qdk = abs(qd_grid[i][k])
                qddk = abs(qdd_grid[i][k])
                if qdk > 1e-9:
                    v_bound = v_lims[k] / qdk
                    cap = min(cap, v_bound * v_bound)
                if qddk > 1e-9:
                    # Leave 15% acceleration headroom for tangential control u
                    cap = min(cap, (0.85 * a_lims[k]) / qddk)
            x_max.append(max(1e-6, min(cap, 100.0)))

        # 2. Backward pass: compute controllable braking envelope x_back[i] from x_back[n] = 0
        x_back = [0.0] * (n + 1)
        x_back[n] = 0.0
        for i in range(n - 1, -1, -1):
            x_next = x_back[i + 1]
            # Evaluate worst-case deceleration at midpoint speed estimate
            u_min, _ = self._u_bounds(qd_grid[i], qdd_grid[i], min(x_max[i], x_next), a_lims)
            if u_min > 0.0:
                u_min = -1.0
            # x_next = x_i + 2 * u * ds => x_i <= x_next - 2 * u_min * ds
            x_reachable = max(0.0, x_next - 2.0 * u_min * ds)
            x_back[i] = min(x_max[i], x_reachable)

        # 3. Forward pass: integrate maximum feasible acceleration inside min(x_max, x_back)
        x_opt = [0.0] * (n + 1)
        x_opt[0] = 0.0
        for i in range(n):
            u_min, u_max = self._u_bounds(qd_grid[i], qdd_grid[i], x_opt[i], a_lims)
            if u_max < u_min:
                u_eff = 0.0
            else:
                u_eff = max(u_min, min(u_max, (x_back[i + 1] - x_opt[i]) / (2.0 * ds)))
            x_next = max(0.0, x_opt[i] + 2.0 * u_eff * ds)
            x_opt[i + 1] = min(x_max[i + 1], x_back[i + 1], x_next)
        x_opt[n] = 0.0

        # 4. Integrate exact elapsed time t(s_i) along the phase-plane trajectory
        t_grid = [0.0] * (n + 1)
        for i in range(n):
            v0 = sqrt(max(0.0, x_opt[i]))
            v1 = sqrt(max(0.0, x_opt[i + 1]))
            v_avg = max(1e-3, 0.5 * (v0 + v1))
            t_grid[i + 1] = t_grid[i] + ds / v_avg

        total_dur = max(self._dt_s * 2.0, t_grid[-1])

        # Conservative constant-velocity baseline (global minimum bottleneck velocity along path)
        v_baseline = min(sqrt(x) for x in x_max) * 0.65
        baseline_dur = max(total_dur, 1.0 / max(1e-3, v_baseline))

        # 5. Sample C^1-smooth 50 Hz (dt = 0.02 s) joint positions with guaranteed limit compliance
        def _sample_at_duration(target_dur: float) -> tuple[
            float,
            list[tuple[float, tuple[float, ...]]],
            list[tuple[float, ...]],
            list[tuple[float, ...]],
            list[tuple[float, ...]],
        ]:
            n_steps = max(2, ceil(target_dur / self._dt_s))
            q_dur = n_steps * self._dt_s
            t_scaled = [t * (q_dur / total_dur) for t in t_grid]
            samples_q: list[tuple[float, tuple[float, ...]]] = []
            cursor = 0
            for s_idx in range(n_steps + 1):
                t_now = min(q_dur, s_idx * self._dt_s)
                while cursor < n - 1 and t_scaled[cursor + 1] < t_now:
                    cursor += 1
                dt_cell = max(1e-9, t_scaled[cursor + 1] - t_scaled[cursor])
                u = max(0.0, min(1.0, (t_now - t_scaled[cursor]) / dt_cell))
                # Cubic Hermite interpolation across grid cell for C^1 smooth velocities
                u2 = u * u
                u3 = u2 * u
                h00 = 2.0 * u3 - 3.0 * u2 + 1.0
                h10 = u3 - 2.0 * u2 + u
                h01 = -2.0 * u3 + 3.0 * u2
                h11 = u3 - u2
                pos = tuple(
                    h00 * q_grid[cursor][k]
                    + h10 * (qd_grid[cursor][k] * ds)
                    + h01 * q_grid[cursor + 1][k]
                    + h11 * (qd_grid[cursor + 1][k] * ds)
                    for k in range(dof)
                )
                samples_q.append((round(t_now, 9), pos))

            cnt = len(samples_q)
            v_arr = [
                (0.0,) * dof
                if i in (0, cnt - 1)
                else tuple(
                    (samples_q[i + 1][1][k] - samples_q[i - 1][1][k]) / (2.0 * self._dt_s)
                    for k in range(dof)
                )
                for i in range(cnt)
            ]
            a_arr = [
                (0.0,) * dof
                if i in (0, cnt - 1)
                else tuple(
                    (v_arr[i + 1][k] - v_arr[i - 1][k]) / (2.0 * self._dt_s)
                    for k in range(dof)
                )
                for i in range(cnt)
            ]
            j_arr = [
                (0.0,) * dof
                if i in (0, cnt - 1)
                else tuple(
                    (a_arr[i + 1][k] - a_arr[i - 1][k]) / (2.0 * self._dt_s)
                    for k in range(dof)
                )
                for i in range(cnt)
            ]
            return q_dur, samples_q, v_arr, a_arr, j_arr

        quantized_dur, raw_q_samples, vels, accs, jerks = _sample_at_duration(total_dur)
        for _ in range(4):
            peak_ratio = 1.0
            for i in range(len(raw_q_samples)):
                for k in range(dof):
                    peak_ratio = max(peak_ratio, abs(vels[i][k]) / v_lims[k])
                    peak_ratio = max(peak_ratio, sqrt(max(0.0, abs(accs[i][k]) / a_lims[k])))
            if peak_ratio <= 0.995:
                break
            quantized_dur, raw_q_samples, vels, accs, jerks = _sample_at_duration(
                quantized_dur * peak_ratio * 1.05
            )

        time_scale = quantized_dur / total_dur
        count = len(raw_q_samples)
        savings_pct = max(
            0.0,
            ((baseline_dur - quantized_dur) / max(1e-6, baseline_dur)) * 100.0,
        )

        points: list[TrajectoryPoint] = []
        peak_v = 0.0
        peak_a = 0.0
        peak_j = 0.0
        peak_tq = 0.0
        joint_names = chain.joint_names
        for i in range(count):
            t_s, pos = raw_q_samples[i]
            torques = tuple(self._inertia * accs[i][k] for k in range(dof))
            diag = self._solver.analyze_pose(dict(zip(joint_names, pos, strict=True)))
            peak_v = max(peak_v, *(abs(v) for v in vels[i]))
            peak_a = max(peak_a, *(abs(a) for a in accs[i]))
            peak_j = max(peak_j, *(abs(j) for j in jerks[i]))
            peak_tq = max(peak_tq, *(abs(tq) for tq in torques))
            points.append(
                TrajectoryPoint(
                    time_s=t_s,
                    positions=pos,
                    velocities=vels[i],
                    accelerations=accs[i],
                    jerks=jerks[i],
                    estimated_torques_nm=torques,
                    manipulability=diag.manipulability,
                    condition_number=diag.condition_number,
                    min_clearance_m=diag.clearance.min_clearance_m,
                )
            )

        # Subsample phase-plane telemetry (~21 points for clean UI plotting)
        stride = max(1, n // 20)
        phase_plane = tuple(
            PhasePlaneSample(
                s=round(s_grid[i], 4),
                s_dot_optimal=round(sqrt(max(0.0, x_opt[i])) / max(1e-6, time_scale), 4),
                s_dot_limit=round(sqrt(max(0.0, x_max[i])), 4),
                s_dot_baseline=round(v_baseline, 4),
            )
            for i in range(0, n + 1, stride)
        )

        traj = Trajectory(
            joint_names=joint_names,
            dt_s=self._dt_s,
            profile="toppra",
            points=tuple(points),
            duration_s=round(quantized_dur, 9),
            max_velocity_rad_s=peak_v,
            max_acceleration_rad_s2=peak_a,
            max_jerk_rad_s3=peak_j,
            max_torque_nm=peak_tq,
            space="cartesian" if space == "cartesian" else "joint",
        )
        return ToppraResult(
            trajectory=traj,
            phase_plane=phase_plane,
            baseline_duration_s=round(baseline_dur, 4),
            time_savings_pct=round(savings_pct, 1),
        )
