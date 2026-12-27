"""Closed-loop dynamics controllers (Computed Torque, PID+FF, Impedance) for HIYELX Forge.

Operates directly on MuJoCo's full mass matrix ``M(q)`` and Coriolis/gravity bias
``qfrc_bias`` inside the ``hiyelx.simulation.forge`` HAL boundary.
"""

from __future__ import annotations

from math import pi, sqrt
from typing import Any

from hiyelx.simulation.backend import ControllerConfig


def compute_mass_matrix_diag(mj: Any, np: Any, model: Any, data: Any) -> Any:
    """Return dense ``(nv, nv)`` inertia ``M(q)`` across MuJoCo 3.x (``qM``) and 4.x."""
    nv = int(model.nv)
    mass_mat = np.zeros((nv, nv), dtype=np.float64)
    if nv > 0:
        sparse_qm = getattr(data, "qM", None)
        if sparse_qm is not None:
            mj.mj_fullM(model, mass_mat, sparse_qm)
        else:
            mj.mj_fullM(model, data, mass_mat)
    return mass_mat


def compute_hinge_control_torque(
    *,
    controller: ControllerConfig,
    pos_error: float,
    vel_actual: float,
    vel_desired: float,
    integral_error: float,
    base_kp: float,
    base_kd: float,
    qfrc_bias: float,
    inertia_diag: float,
    prev_torque_nm: float,
    substep_dt: float,
    torque_bandwidth_hz_override: float | None = None,
) -> float:
    """Compute desired actuator torque (before hardware clamping) for one hinge DOF."""
    kp = base_kp * controller.kp_scale
    kd = base_kd * controller.kd_scale
    vel_error = vel_desired - vel_actual
    bias = qfrc_bias if controller.gravity_compensation else 0.0

    if controller.architecture == "computed_torque":
        # Critically damped inverse dynamics: tau = M_ii * (wn^2 * e + 2*wn * e_dot) + C + G
        m_eff = max(0.01, inertia_diag)
        wn = max(12.0, min(32.0, 18.0 * sqrt(controller.kp_scale)))
        kp_acc = wn * wn
        kd_acc = 2.0 * wn * max(0.2, controller.kd_scale)
        raw_tau = m_eff * (kp_acc * pos_error + kd_acc * vel_error) + bias
    elif controller.architecture == "impedance":
        # Soft compliant joint impedance for contact-rich assembly / human interaction.
        k_stiff = max(4.0, kp * 0.45)
        d_damp = max(0.5, kd * 0.85)
        raw_tau = k_stiff * pos_error + d_damp * vel_error + bias
    else:
        # PID + velocity feedforward + gravity compensation.
        raw_tau = (
            kp * pos_error
            + controller.ki * integral_error
            + kd * vel_error
            + bias
        )

    # Optional first-order actuator torque bandwidth lag filter.
    effective_bw_hz = (
        torque_bandwidth_hz_override
        if torque_bandwidth_hz_override is not None
        else controller.torque_bandwidth_hz
    )
    if effective_bw_hz > 0.0:
        tau_rc = 1.0 / (2.0 * pi * effective_bw_hz)
        alpha = substep_dt / (tau_rc + substep_dt)
        return prev_torque_nm + alpha * (raw_tau - prev_torque_nm)
    return raw_tau
