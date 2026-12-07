"""HIYELX Solver — branded SE(3) kinematics, manipulability, and clearance engine.

End-users interact exclusively with ``HIYELXSolver`` (``from_project``, ``solve_fk``,
``solve_ik``, ``analyze_pose``, ``compute_clearance``, ``check_reachability``) and
HIYELX standard types (``Pose``, ``JointTarget``, ``KinematicsAnalysis``).
Heavy optional solvers (Pinocchio + Pink) sit behind an internal adapter seam
without leaking matrix or QP setup into application code.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from math import asin, atan2, cos, isfinite, pi, sin, sqrt
from pathlib import Path
from time import perf_counter
from typing import TYPE_CHECKING, Protocol

from hiyelx.config.v2.loader import load_robot_config
from hiyelx.config.v2.models import RobotConfig
from hiyelx.kinematics.types import (
    ClearanceReport,
    IKResult,
    InvalidKinematicsInputError,
    JointLimit,
    JointLimitViolationError,
    JointSpec,
    JointTarget,
    KinematicsAnalysis,
    Pose,
    ReachabilityReport,
    SelfCollisionError,
    UnreachablePoseError,
)
from hiyelx.kinematics.urdf import KinematicChain

if TYPE_CHECKING:
    from hiyelx.design.models import MountFrameSpec
    from hiyelx.design.package import LoadedRobotDesign
    from hiyelx.design.urdf_tree import UrdfTree

Mat4 = tuple[
    tuple[float, float, float, float],
    tuple[float, float, float, float],
    tuple[float, float, float, float],
    tuple[float, float, float, float],
]

_IDENTITY_MAT4: Mat4 = (
    (1.0, 0.0, 0.0, 0.0),
    (0.0, 1.0, 0.0, 0.0),
    (0.0, 0.0, 1.0, 0.0),
    (0.0, 0.0, 0.0, 1.0),
)


def _mat4_mul(a: Mat4, b: Mat4) -> Mat4:
    return (
        (
            a[0][0] * b[0][0] + a[0][1] * b[1][0] + a[0][2] * b[2][0] + a[0][3] * b[3][0],
            a[0][0] * b[0][1] + a[0][1] * b[1][1] + a[0][2] * b[2][1] + a[0][3] * b[3][1],
            a[0][0] * b[0][2] + a[0][1] * b[1][2] + a[0][2] * b[2][2] + a[0][3] * b[3][2],
            a[0][0] * b[0][3] + a[0][1] * b[1][3] + a[0][2] * b[2][3] + a[0][3] * b[3][3],
        ),
        (
            a[1][0] * b[0][0] + a[1][1] * b[1][0] + a[1][2] * b[2][0] + a[1][3] * b[3][0],
            a[1][0] * b[0][1] + a[1][1] * b[1][1] + a[1][2] * b[2][1] + a[1][3] * b[3][1],
            a[1][0] * b[0][2] + a[1][1] * b[1][2] + a[1][2] * b[2][2] + a[1][3] * b[3][2],
            a[1][0] * b[0][3] + a[1][1] * b[1][3] + a[1][2] * b[2][3] + a[1][3] * b[3][3],
        ),
        (
            a[2][0] * b[0][0] + a[2][1] * b[1][0] + a[2][2] * b[2][0] + a[2][3] * b[3][0],
            a[2][0] * b[0][1] + a[2][1] * b[1][1] + a[2][2] * b[2][1] + a[2][3] * b[3][1],
            a[2][0] * b[0][2] + a[2][1] * b[1][2] + a[2][2] * b[2][2] + a[2][3] * b[3][2],
            a[2][0] * b[0][3] + a[2][1] * b[1][3] + a[2][2] * b[2][3] + a[2][3] * b[3][3],
        ),
        (0.0, 0.0, 0.0, 1.0),
    )


def _transform_xyz_rpy(
    xyz: tuple[float, float, float],
    rpy: tuple[float, float, float],
) -> Mat4:
    cr, sr = cos(rpy[0]), sin(rpy[0])
    cp, sp = cos(rpy[1]), sin(rpy[1])
    cy, sy = cos(rpy[2]), sin(rpy[2])
    return (
        (cy * cp, cy * sp * sr - sy * cr, cy * sp * cr + sy * sr, xyz[0]),
        (sy * cp, sy * sp * sr + cy * cr, sy * sp * cr - cy * sr, xyz[1]),
        (-sp, cp * sr, cp * cr, xyz[2]),
        (0.0, 0.0, 0.0, 1.0),
    )


def _rotation_axis_angle(axis: tuple[float, float, float], angle: float) -> Mat4:
    norm = sqrt(axis[0] ** 2 + axis[1] ** 2 + axis[2] ** 2)
    ux, uy, uz = axis[0] / norm, axis[1] / norm, axis[2] / norm
    c = cos(angle)
    s = sin(angle)
    one_c = 1.0 - c
    return (
        (c + ux * ux * one_c, ux * uy * one_c - uz * s, ux * uz * one_c + uy * s, 0.0),
        (uy * ux * one_c + uz * s, c + uy * uy * one_c, uy * uz * one_c - ux * s, 0.0),
        (uz * ux * one_c - uy * s, uz * uy * one_c + ux * s, c + uz * uz * one_c, 0.0),
        (0.0, 0.0, 0.0, 1.0),
    )


def _mat4_to_pose(mat: Mat4) -> Pose:
    r20 = max(-1.0, min(1.0, -mat[2][0]))
    pitch = asin(r20)
    if abs(cos(pitch)) > 1e-7:
        roll = atan2(mat[2][1], mat[2][2])
        yaw = atan2(mat[1][0], mat[0][0])
    else:
        roll = 0.0
        yaw = atan2(-mat[0][1], mat[1][1])
    return Pose(x=mat[0][3], y=mat[1][3], z=mat[2][3], roll=roll, pitch=pitch, yaw=yaw)


def _orientation_error_vector(
    current: Mat4,
    target_rpy: tuple[float, float, float],
) -> tuple[float, float, float]:
    """Compute SO(3) orientation error vector (rad) in base frame via column cross products."""
    target = _transform_xyz_rpy((0.0, 0.0, 0.0), target_rpy)
    # e_R = 0.5 * sum_k (c_k x t_k), exact for small angles and globally well-behaved.
    ex = 0.0
    ey = 0.0
    ez = 0.0
    for col in range(3):
        cx, cy, cz = current[0][col], current[1][col], current[2][col]
        tx, ty, tz = target[0][col], target[1][col], target[2][col]
        ex += cy * tz - cz * ty
        ey += cz * tx - cx * tz
        ez += cx * ty - cy * tx
    return (0.5 * ex, 0.5 * ey, 0.5 * ez)


def _orientation_angle_rad(current: Mat4, target_rpy: tuple[float, float, float]) -> float:
    """Compute exact geodesic angle in radians between two SO(3) orientations."""
    target = _transform_xyz_rpy((0.0, 0.0, 0.0), target_rpy)
    # trace(R_cur^T * R_target) = sum_{i,j} R_cur[i][j] * R_target[i][j]
    trace = sum(current[i][j] * target[i][j] for i in range(3) for j in range(3))
    cos_theta = max(-1.0, min(1.0, 0.5 * (trace - 1.0)))
    # acos via atan2 for numeric stability near 0.
    sin_theta = sqrt(max(0.0, 1.0 - cos_theta * cos_theta))
    return atan2(sin_theta, cos_theta)


def _segment_distance(
    p1: tuple[float, float, float],
    q1: tuple[float, float, float],
    p2: tuple[float, float, float],
    q2: tuple[float, float, float],
) -> float:
    """Compute exact minimum Euclidean distance between two 3D line segments."""
    d1 = (q1[0] - p1[0], q1[1] - p1[1], q1[2] - p1[2])
    d2 = (q2[0] - p2[0], q2[1] - p2[1], q2[2] - p2[2])
    r = (p1[0] - p2[0], p1[1] - p2[1], p1[2] - p2[2])
    a = d1[0] * d1[0] + d1[1] * d1[1] + d1[2] * d1[2]
    e = d2[0] * d2[0] + d2[1] * d2[1] + d2[2] * d2[2]
    f = d2[0] * r[0] + d2[1] * r[1] + d2[2] * r[2]

    eps = 1e-12
    if a <= eps and e <= eps:
        return sqrt(r[0] ** 2 + r[1] ** 2 + r[2] ** 2)
    if a <= eps:
        s = 0.0
        t = max(0.0, min(1.0, f / e))
    else:
        c = d1[0] * r[0] + d1[1] * r[1] + d1[2] * r[2]
        if e <= eps:
            t = 0.0
            s = max(0.0, min(1.0, -c / a))
        else:
            b = d1[0] * d2[0] + d1[1] * d2[1] + d1[2] * d2[2]
            denom = a * e - b * b
            s = max(0.0, min(1.0, (b * f - c * e) / denom)) if denom > eps else 0.0
            t = (b * s + f) / e
            if t < 0.0:
                t = 0.0
                s = max(0.0, min(1.0, -c / a))
            elif t > 1.0:
                t = 1.0
                s = max(0.0, min(1.0, (b - c) / a))

    dx = (p1[0] + d1[0] * s) - (p2[0] + d2[0] * t)
    dy = (p1[1] + d1[1] * s) - (p2[1] + d2[1] * t)
    dz = (p1[2] + d1[2] * s) - (p2[2] + d2[2] * t)
    return sqrt(dx * dx + dy * dy + dz * dz)


IDENTITY_MAT4 = _IDENTITY_MAT4
mat4_mul = _mat4_mul
transform_xyz_rpy = _transform_xyz_rpy
rotation_axis_angle = _rotation_axis_angle
segment_distance = _segment_distance


def _solve_linear_nxn(a: list[list[float]], b: list[float]) -> list[float] | None:
    """Solve small dense linear system A x = b via Gaussian elimination with pivoting."""
    dim = len(b)
    m = [row[:] + [rhs] for row, rhs in zip(a, b, strict=True)]
    for col in range(dim):
        pivot = max(range(col, dim), key=lambda r: abs(m[r][col]))
        if abs(m[pivot][col]) < 1e-12:
            return None
        if pivot != col:
            m[col], m[pivot] = m[pivot], m[col]
        piv_val = m[col][col]
        for r in range(col + 1, dim):
            factor = m[r][col] / piv_val
            for c in range(col, dim + 1):
                m[r][c] -= factor * m[col][c]
    x = [0.0] * dim
    for r in range(dim - 1, -1, -1):
        rhs = m[r][dim] - sum(m[r][c] * x[c] for c in range(r + 1, dim))
        x[r] = rhs / m[r][r]
    return x


def _symmetric_eigenvalues_3x3(mat: list[list[float]]) -> tuple[float, float, float]:
    """Compute sorted non-negative eigenvalues of a 3x3 symmetric PSD matrix via Jacobi sweeps."""
    a = [row[:] for row in mat]
    for _ in range(18):
        # Find largest off-diagonal entry.
        p, q = 0, 1
        max_val = abs(a[0][1])
        if abs(a[0][2]) > max_val:
            p, q, max_val = 0, 2, abs(a[0][2])
        if abs(a[1][2]) > max_val:
            p, q, max_val = 1, 2, abs(a[1][2])
        if max_val < 1e-12:
            break
        diff = a[q][q] - a[p][p]
        theta = 0.25 * pi if abs(diff) < 1e-15 else 0.5 * atan2(2.0 * a[p][q], diff)
        c = cos(theta)
        s = sin(theta)
        app, aqq, apq = a[p][p], a[q][q], a[p][q]
        a[p][p] = c * c * app - 2.0 * s * c * apq + s * s * aqq
        a[q][q] = s * s * app + 2.0 * s * c * apq + c * c * aqq
        a[p][q] = 0.0
        a[q][p] = 0.0
        for k in range(3):
            if k != p and k != q:
                akp, akq = a[k][p], a[k][q]
                a[k][p] = a[p][k] = c * akp - s * akq
                a[k][q] = a[q][k] = s * akp + c * akq
    eigs = sorted((max(0.0, a[0][0]), max(0.0, a[1][1]), max(0.0, a[2][2])))
    return (eigs[0], eigs[1], eigs[2])


class _KinematicsBackend(Protocol):
    """Hidden internal solver backend contract (Brand Abstraction Layer)."""

    @property
    def name(self) -> str: ...

    def forward_transforms(self, chain: KinematicChain, q: list[float]) -> list[Mat4]: ...


class _PurePythonKinematicsBackend:
    """Zero-dependency deterministic SE(3) & analytical-Jacobian DLS backend."""

    @property
    def name(self) -> str:
        return "hiyelx-se3-dls"

    def forward_transforms(self, chain: KinematicChain, q: list[float]) -> list[Mat4]:
        transforms: list[Mat4] = [_IDENTITY_MAT4]
        current = _IDENTITY_MAT4
        for joint, angle in zip(chain.joints, q, strict=True):
            t_origin = _transform_xyz_rpy(joint.origin_xyz, joint.origin_rpy)
            t_rot = _rotation_axis_angle(joint.axis_xyz, angle)
            current = _mat4_mul(_mat4_mul(current, t_origin), t_rot)
            transforms.append(current)
        tx, ty, tz = chain.tool_offset_xyz
        if tx * tx + ty * ty + tz * tz > 1e-12:
            current = _mat4_mul(current, _transform_xyz_rpy(chain.tool_offset_xyz, (0.0, 0.0, 0.0)))
            transforms.append(current)
        return transforms


def resolve_terminal_tool_offset(
    tree: UrdfTree,
    chain: KinematicChain,
    mounts: Sequence[MountFrameSpec] = (),
) -> KinematicChain:
    """Attach a non-zero terminal tool offset from design mounts or link geometry when absent.

    Ensures chains whose terminal link ends in a ``MountFrameSpec`` (such as ``left_tool0``)
    or a physical cylinder/box link without a URDF fixed ``tool0`` joint preserve the true
    end-effector lever arm for FK, IK, and Jacobian manipulability calculations.
    """
    tx, ty, tz = chain.tool_offset_xyz
    if (tx * tx + ty * ty + tz * tz) > 1e-10:
        return chain

    ee_link = chain.end_effector_link
    # 1. Prefer an explicit MountFrameSpec attached to the terminal link
    candidate_mounts = [
        m
        for m in mounts
        if m.parent_link == ee_link
        and (m.origin_xyz[0] ** 2 + m.origin_xyz[1] ** 2 + m.origin_xyz[2] ** 2) > 1e-10
    ]
    if candidate_mounts:
        preferred = next(
            (
                m
                for m in candidate_mounts
                if any(tok in m.name.lower() for tok in ("tool", "ee", "tip", "tcp", "flange"))
            ),
            candidate_mounts[0],
        )
        return KinematicChain(
            robot_name=chain.robot_name,
            base_link=chain.base_link,
            end_effector_link=preferred.name,
            joints=chain.joints,
            tool_offset_xyz=preferred.origin_xyz,
        )

    # 2. Fall back to terminal link collision/visual primitive length if present
    link_obj = next((lnk for lnk in tree.links if lnk.name == ee_link), None)
    if link_obj is not None:
        geoms = link_obj.collisions if link_obj.collisions else link_obj.visuals
        for geom in geoms:
            ox, oy, oz = geom.origin_xyz
            if (ox * ox + oy * oy + oz * oz) > 1e-10:
                return KinematicChain(
                    robot_name=chain.robot_name,
                    base_link=chain.base_link,
                    end_effector_link=chain.end_effector_link,
                    joints=chain.joints,
                    tool_offset_xyz=(2.0 * ox, 2.0 * oy, 2.0 * oz),
                )
            if geom.kind == "cylinder" and geom.length_m > 1e-5:
                return KinematicChain(
                    robot_name=chain.robot_name,
                    base_link=chain.base_link,
                    end_effector_link=chain.end_effector_link,
                    joints=chain.joints,
                    tool_offset_xyz=(0.0, 0.0, geom.length_m),
                )

    return chain


def merge_config_limits(
    base_chain: KinematicChain,
    config: RobotConfig,
) -> KinematicChain:
    """Merge explicit joint angle, speed, and torque limits from ``RobotConfig`` onto a chain."""
    servo_by_joint: dict[str, Mapping[str, object]] = {}
    for comp in config.components:
        if comp.category != "actuator":
            continue
        if comp.bind_to is not None and comp.bind_to.joint is not None:
            servo_by_joint[comp.bind_to.joint] = comp.settings
        if comp.model == "sim.servo" or comp.id.value not in servo_by_joint:
            servo_by_joint[comp.id.value] = comp.settings

    merged_joints: list[JointSpec] = []
    deg2rad = pi / 180.0
    for spec in base_chain.joints:
        settings = servo_by_joint.get(spec.name)
        if settings is None:
            merged_joints.append(spec)
            continue
        lower = spec.limit.lower_rad
        upper = spec.limit.upper_rad
        max_vel = spec.limit.max_velocity_rad_s
        max_effort = spec.limit.max_effort_nm

        raw_min = settings.get("min_angle_deg")
        raw_max = settings.get("max_angle_deg")
        raw_spd = settings.get("max_speed_deg_per_s")
        raw_trq = settings.get("max_torque_nm")
        if isinstance(raw_min, (int, float)) and not isinstance(raw_min, bool):
            lower = float(raw_min) * deg2rad
        if isinstance(raw_max, (int, float)) and not isinstance(raw_max, bool):
            upper = float(raw_max) * deg2rad
        if isinstance(raw_spd, (int, float)) and not isinstance(raw_spd, bool):
            max_vel = float(raw_spd) * deg2rad
        if isinstance(raw_trq, (int, float)) and not isinstance(raw_trq, bool):
            max_effort = float(raw_trq)

        merged_joints.append(
            JointSpec(
                name=spec.name,
                parent_link=spec.parent_link,
                child_link=spec.child_link,
                origin_xyz=spec.origin_xyz,
                origin_rpy=spec.origin_rpy,
                axis_xyz=spec.axis_xyz,
                joint_type=spec.joint_type,
                limit=JointLimit(
                    lower_rad=lower,
                    upper_rad=upper,
                    max_velocity_rad_s=max_vel,
                    max_acceleration_rad_s2=max(max_vel * 2.0, 1.0),
                    max_effort_nm=max_effort,
                    max_jerk_rad_s3=spec.limit.max_jerk_rad_s3,
                ),
            )
        )

    return KinematicChain(
        robot_name=base_chain.robot_name,
        base_link=base_chain.base_link,
        end_effector_link=base_chain.end_effector_link,
        joints=tuple(merged_joints),
        tool_offset_xyz=base_chain.tool_offset_xyz,
    )


class HIYELXSolver:
    """Branded HIYELX SE(3) kinematics solver and pre-flight pose analyzer."""

    def __init__(
        self,
        chain: KinematicChain,
        *,
        min_self_collision_clearance_m: float = 0.02,
        singularity_condition_threshold: float = 20.0,
    ) -> None:
        if not isfinite(min_self_collision_clearance_m) or min_self_collision_clearance_m < 0.0:
            raise InvalidKinematicsInputError("min_self_collision_clearance_m must be non-negative")
        if not isfinite(singularity_condition_threshold) or singularity_condition_threshold <= 1.0:
            raise InvalidKinematicsInputError("singularity_condition_threshold must exceed 1.0")
        self._chain = chain
        self._clearance_m = min_self_collision_clearance_m
        self._singularity_kappa = singularity_condition_threshold
        self._backend: _KinematicsBackend = _PurePythonKinematicsBackend()

    @classmethod
    def from_project(
        cls,
        config_path: str | Path,
        *,
        urdf_path: str | Path | None = None,
        min_self_collision_clearance_m: float = 0.02,
    ) -> HIYELXSolver:
        """Create a ``HIYELXSolver`` directly from ``hiyelx.yaml`` and its URDF model.

        Merges explicit joint angle, speed, and torque limits declared on ``sim.servo``
        components in ``hiyelx.yaml`` onto the parsed URDF kinematic chain.
        """
        cfg_file = Path(config_path)
        config = load_robot_config(cfg_file)
        resolved_urdf = (
            Path(urdf_path)
            if urdf_path is not None
            else cfg_file.parent / "models" / "robot.urdf"
        )
        base_chain = KinematicChain.from_urdf_file(resolved_urdf)
        merged_chain = merge_config_limits(base_chain, config)
        return cls(
            merged_chain,
            min_self_collision_clearance_m=min_self_collision_clearance_m,
        )

    @classmethod
    def from_design(
        cls,
        design: LoadedRobotDesign,
        *,
        group_name: str | None = None,
        config: RobotConfig | None = None,
        min_self_collision_clearance_m: float = 0.02,
    ) -> HIYELXSolver:
        """Create a ``HIYELXSolver`` for one kinematic group of a ``LoadedRobotDesign``."""
        groups = design.manifest.kinematic_groups
        if group_name is not None:
            spec = groups.get(group_name)
            if spec is None:
                detected = design.tree.detect_serial_branches()
                if group_name not in detected:
                    available = sorted(groups or detected)
                    raise InvalidKinematicsInputError(
                        f"unknown kinematic group {group_name!r} in design "
                        f"{design.manifest.qualified_ref!r}; available: {available}"
                    )
                chain = design.tree.extract_kinematic_chain(
                    detected[group_name],
                    chain_name=f"{design.manifest.id}:{group_name}",
                )
            else:
                chain = design.tree.extract_kinematic_chain(
                    spec.joints,
                    chain_name=f"{design.manifest.id}:{group_name}",
                    end_effector_link=spec.end_effector_link,
                )
        elif groups:
            chosen_name = next(
                (name for name, g in groups.items() if g.role == "manipulator"),
                next(iter(groups.keys())),
            )
            chosen_spec = groups[chosen_name]
            chain = design.tree.extract_kinematic_chain(
                chosen_spec.joints,
                chain_name=f"{design.manifest.id}:{chosen_name}",
                end_effector_link=chosen_spec.end_effector_link,
            )
        else:
            detected = design.tree.detect_serial_branches()
            if not detected:
                raise InvalidKinematicsInputError(
                    f"design {design.manifest.qualified_ref!r} contains no actuated kinematic chain"
                )
            chosen_name = next(iter(detected.keys()))
            chain = design.tree.extract_kinematic_chain(
                detected[chosen_name],
                chain_name=f"{design.manifest.id}:{chosen_name}",
            )

        chain = resolve_terminal_tool_offset(design.tree, chain, design.manifest.mounts)
        if config is not None:
            chain = merge_config_limits(chain, config)
        return cls(
            chain,
            min_self_collision_clearance_m=min_self_collision_clearance_m,
        )

    @property
    def chain(self) -> KinematicChain:
        return self._chain

    @property
    def backend_name(self) -> str:
        return self._backend.name

    @property
    def min_self_collision_clearance_m(self) -> float:
        return self._clearance_m

    def _extract_q(
        self,
        joints: Mapping[str, float] | JointTarget,
        *,
        enforce_limits: bool = True,
    ) -> list[float]:
        mapping = joints.as_dict() if isinstance(joints, JointTarget) else joints
        q: list[float] = []
        for spec in self._chain.joints:
            if spec.name not in mapping:
                raise InvalidKinematicsInputError(f"missing angle for joint {spec.name!r}")
            angle = float(mapping[spec.name])
            if not isfinite(angle):
                raise InvalidKinematicsInputError(f"joint {spec.name!r} angle must be finite")
            if enforce_limits and not spec.limit.contains(angle):
                raise JointLimitViolationError(
                    f"joint {spec.name!r} angle {angle:.4f} rad outside "
                    f"[{spec.limit.lower_rad:.4f}, {spec.limit.upper_rad:.4f}]"
                )
            q.append(angle)
        return q

    def _compute_jacobian_from_transforms(
        self,
        transforms: list[Mat4],
    ) -> list[list[float]]:
        """Compute exact 6xN geometric Jacobian [J_linear; J_angular] in base frame."""
        n = self._chain.dof
        ee = transforms[-1]
        ee_x, ee_y, ee_z = ee[0][3], ee[1][3], ee[2][3]
        jac = [[0.0] * n for _ in range(6)]
        for idx, spec in enumerate(self._chain.joints):
            parent_t = _mat4_mul(
                transforms[idx],
                _transform_xyz_rpy(spec.origin_xyz, spec.origin_rpy),
            )
            ax, ay, az = spec.axis_xyz
            anorm = sqrt(ax * ax + ay * ay + az * az)
            ax, ay, az = ax / anorm, ay / anorm, az / anorm
            zx = parent_t[0][0] * ax + parent_t[0][1] * ay + parent_t[0][2] * az
            zy = parent_t[1][0] * ax + parent_t[1][1] * ay + parent_t[1][2] * az
            zz = parent_t[2][0] * ax + parent_t[2][1] * ay + parent_t[2][2] * az
            rx = ee_x - parent_t[0][3]
            ry = ee_y - parent_t[1][3]
            rz = ee_z - parent_t[2][3]
            jac[0][idx] = zy * rz - zz * ry
            jac[1][idx] = zz * rx - zx * rz
            jac[2][idx] = zx * ry - zy * rx
            jac[3][idx] = zx
            jac[4][idx] = zy
            jac[5][idx] = zz
        return jac

    def compute_jacobian(
        self,
        joints: Mapping[str, float] | JointTarget,
        *,
        enforce_limits: bool = False,
    ) -> tuple[tuple[float, ...], ...]:
        """Return the 6xN geometric Jacobian matrix in base coordinates."""
        q = self._extract_q(joints, enforce_limits=enforce_limits)
        transforms = self._backend.forward_transforms(self._chain, q)
        return tuple(tuple(row) for row in self._compute_jacobian_from_transforms(transforms))

    def _manipulability_and_kappa(self, transforms: list[Mat4]) -> tuple[float, float]:
        n = self._chain.dof
        if n == 0:
            return (0.0, float("inf"))
        jac = self._compute_jacobian_from_transforms(transforms)
        # Positional manipulability matrix M = J_v J_v^T (3x3 symmetric PSD).
        m = [
            [sum(jac[r][k] * jac[c][k] for k in range(n)) for c in range(3)]
            for r in range(3)
        ]
        l0, l1, l2 = _symmetric_eigenvalues_3x3(m)
        s0, s1, s2 = sqrt(l0), sqrt(l1), sqrt(l2)
        if n >= 3:
            manip = s0 * s1 * s2
            kappa = (s2 / s0) if s0 > 1e-6 else 1e6
        elif n == 2:
            manip = s1 * s2
            kappa = (s2 / s1) if s1 > 1e-6 else 1e6
        else:
            manip = s2
            kappa = 1.0 if s2 > 1e-6 else 1e6
        return (manip, min(kappa, 1e6))

    def link_positions(
        self,
        joints: Mapping[str, float] | JointTarget,
        *,
        enforce_limits: bool = True,
    ) -> tuple[tuple[float, float, float], ...]:
        """Return 3D positions of base + every joint frame along the chain."""
        q = self._extract_q(joints, enforce_limits=enforce_limits)
        transforms = self._backend.forward_transforms(self._chain, q)
        return tuple((t[0][3], t[1][3], t[2][3]) for t in transforms)

    def solve_fk(
        self,
        joints: Mapping[str, float] | JointTarget,
        *,
        enforce_limits: bool = True,
    ) -> Pose:
        """Compute forward kinematics end-effector ``Pose`` for ``joints``."""
        q = self._extract_q(joints, enforce_limits=enforce_limits)
        transforms = self._backend.forward_transforms(self._chain, q)
        return _mat4_to_pose(transforms[-1])

    def compute_clearance(
        self,
        joints: Mapping[str, float] | JointTarget,
        *,
        clearance_m: float | None = None,
    ) -> ClearanceReport:
        """Compute minimum separation between non-adjacent link segments and closest link pair."""
        threshold = self._clearance_m if clearance_m is None else clearance_m
        points = self.link_positions(joints, enforce_limits=False)
        tx, ty, tz = self._chain.tool_offset_xyz
        has_tool = (tx * tx + ty * ty + tz * tz) > 1e-12
        link_names = (
            (self._chain.base_link,)
            + tuple(j.child_link for j in self._chain.joints)
            + ((self._chain.end_effector_link,) if has_tool else ())
        )

        segments: list[tuple[str, tuple[float, float, float], tuple[float, float, float]]] = []
        for i in range(len(points) - 1):
            p, q_pt = points[i], points[i + 1]
            if (
                (q_pt[0] - p[0]) ** 2 + (q_pt[1] - p[1]) ** 2 + (q_pt[2] - p[2]) ** 2
            ) > 1e-10:
                segments.append((link_names[i + 1], p, q_pt))

        if len(segments) < 3:
            return ClearanceReport(
                min_clearance_m=max(self._chain.max_reach_m, 1.0),
                closest_pair=None,
                colliding=False,
            )

        best_dist = float("inf")
        best_pair: tuple[str, str] | None = None
        for i in range(len(segments)):
            for j in range(i + 2, len(segments)):
                dist = _segment_distance(
                    segments[i][1],
                    segments[i][2],
                    segments[j][1],
                    segments[j][2],
                )
                if dist < best_dist:
                    best_dist = dist
                    best_pair = (segments[i][0], segments[j][0])

        return ClearanceReport(
            min_clearance_m=best_dist,
            closest_pair=best_pair,
            colliding=(threshold > 0.0 and best_dist < threshold),
        )

    def check_self_collision(
        self,
        joints: Mapping[str, float] | JointTarget,
        *,
        clearance_m: float | None = None,
    ) -> bool:
        """Return True if any non-adjacent link segments violate self-collision clearance."""
        return self.compute_clearance(joints, clearance_m=clearance_m).colliding

    def analyze_pose(
        self,
        joints: Mapping[str, float] | JointTarget,
        *,
        enforce_limits: bool = False,
    ) -> KinematicsAnalysis:
        """Return full manipulability, singularity, clearance, and limit-margin diagnostics."""
        q = self._extract_q(joints, enforce_limits=enforce_limits)
        transforms = self._backend.forward_transforms(self._chain, q)
        pose = _mat4_to_pose(transforms[-1])
        manip, kappa = self._manipulability_and_kappa(transforms)
        clearance = self.compute_clearance(joints)
        margins: list[float] = []
        ratios: list[tuple[str, float]] = []
        for spec, val in zip(self._chain.joints, q, strict=True):
            margins.append(spec.limit.margin_rad(val))
            span = spec.limit.upper_rad - spec.limit.lower_rad
            center = 0.5 * (spec.limit.lower_rad + spec.limit.upper_rad)
            # 0.0 at midpoint, 1.0 at limit boundary.
            ratios.append((spec.name, abs(val - center) / (0.5 * span)))
        return KinematicsAnalysis(
            pose=pose,
            manipulability=manip,
            condition_number=kappa,
            near_singularity=kappa >= self._singularity_kappa,
            clearance=clearance,
            min_limit_margin_rad=min(margins) if margins else 0.0,
            joint_limit_ratios=tuple(ratios),
        )

    def _run_dls_seed(
        self,
        seed_q: list[float],
        target_pose: Pose,
        *,
        position_tolerance_m: float,
        orientation_tolerance_rad: float,
        orientation_weight: float,
        nullspace_gain: float,
        max_iterations: int,
        damping: float,
    ) -> tuple[list[float], Pose, float, float, int]:
        n = self._chain.dof
        q = seed_q[:]
        target_pos = target_pose.position
        target_rpy = target_pose.orientation_rpy
        use_se3 = orientation_weight > 0.0
        dim = 6 if use_se3 else 3
        lam_sq = damping * damping
        iterations_used = 0

        centers = [
            0.5 * (spec.limit.lower_rad + spec.limit.upper_rad) for spec in self._chain.joints
        ]
        half_spans = [
            0.5 * (spec.limit.upper_rad - spec.limit.lower_rad) for spec in self._chain.joints
        ]

        for iteration in range(1, max_iterations + 1):
            iterations_used = iteration
            transforms = self._backend.forward_transforms(self._chain, q)
            ee = transforms[-1]
            ex = target_pos[0] - ee[0][3]
            ey = target_pos[1] - ee[1][3]
            ez = target_pos[2] - ee[2][3]
            pos_err = sqrt(ex * ex + ey * ey + ez * ez)
            orient_err = _orientation_angle_rad(ee, target_rpy)
            if pos_err <= position_tolerance_m and (
                not use_se3 or orient_err <= orientation_tolerance_rad
            ):
                return (q, _mat4_to_pose(ee), pos_err, orient_err, iterations_used)

            jac_full = self._compute_jacobian_from_transforms(transforms)
            if use_se3:
                erx, ery, erz = _orientation_error_vector(ee, target_rpy)
                err_vec = [
                    ex,
                    ey,
                    ez,
                    orientation_weight * erx,
                    orientation_weight * ery,
                    orientation_weight * erz,
                ]
                j_mat = [
                    jac_full[0],
                    jac_full[1],
                    jac_full[2],
                    [orientation_weight * v for v in jac_full[3]],
                    [orientation_weight * v for v in jac_full[4]],
                    [orientation_weight * v for v in jac_full[5]],
                ]
            else:
                err_vec = [ex, ey, ez]
                j_mat = [jac_full[0], jac_full[1], jac_full[2]]

            # Solve (J J^T + lambda^2 I) y = e -> dq_task = J^T y.
            jjt = [
                [
                    sum(j_mat[r][k] * j_mat[c][k] for k in range(n))
                    + (lam_sq if r == c else 0.0)
                    for c in range(dim)
                ]
                for r in range(dim)
            ]
            y = _solve_linear_nxn(jjt, err_vec)
            if y is None:
                break

            dq = [sum(j_mat[r][k] * y[r] for r in range(dim)) for k in range(n)]

            # Nullspace joint-centering secondary objective for redundant DOFs.
            if nullspace_gain > 0.0 and n > dim:
                grad = [
                    -nullspace_gain * ((q[k] - centers[k]) / (half_spans[k] ** 2))
                    for k in range(n)
                ]
                j_grad = [sum(j_mat[r][k] * grad[k] for k in range(n)) for r in range(dim)]
                y_null = _solve_linear_nxn(jjt, j_grad)
                if y_null is not None:
                    for k in range(n):
                        proj = sum(j_mat[r][k] * y_null[r] for r in range(dim))
                        dq[k] += grad[k] - proj

            step_sq = 0.0
            for k, spec in enumerate(self._chain.joints):
                delta = max(-0.35, min(0.35, dq[k]))
                q[k] = spec.limit.clamp(q[k] + delta)
                step_sq += delta * delta
            if step_sq < 1e-12:
                break

        transforms = self._backend.forward_transforms(self._chain, q)
        ee = transforms[-1]
        achieved = _mat4_to_pose(ee)
        pos_err = achieved.distance_to(target_pose)
        orient_err = _orientation_angle_rad(ee, target_rpy)
        return (q, achieved, pos_err, orient_err, iterations_used)

    def solve_ik(
        self,
        target_pose: Pose,
        *,
        initial_joints: Mapping[str, float] | JointTarget | None = None,
        position_tolerance_m: float = 1e-3,
        orientation_tolerance_rad: float = 0.05,
        orientation_weight: float = 0.0,
        nullspace_gain: float = 0.03,
        multi_seed: bool = True,
        max_iterations: int = 80,
        damping: float = 0.05,
        avoid_collision: bool = True,
        raise_on_failure: bool = False,
    ) -> IKResult:
        """Solve 3-DOF or full 6-DOF SE(3) IK with nullspace centering & multi-seed restarts."""
        if not isfinite(position_tolerance_m) or position_tolerance_m <= 0.0:
            raise InvalidKinematicsInputError("position_tolerance_m must be positive")
        if not isfinite(orientation_tolerance_rad) or orientation_tolerance_rad <= 0.0:
            raise InvalidKinematicsInputError("orientation_tolerance_rad must be positive")
        if not isfinite(orientation_weight) or orientation_weight < 0.0:
            raise InvalidKinematicsInputError("orientation_weight must be non-negative")
        if max_iterations <= 0:
            raise InvalidKinematicsInputError("max_iterations must be positive")
        if not isfinite(damping) or damping <= 0.0:
            raise InvalidKinematicsInputError("damping must be positive")

        start_ts = perf_counter()
        n = self._chain.dof
        if n == 0:
            pose = _mat4_to_pose(_IDENTITY_MAT4)
            err = pose.distance_to(target_pose)
            elapsed_ms = (perf_counter() - start_ts) * 1000.0
            converged = err <= position_tolerance_m
            result = IKResult(
                converged=converged,
                joint_target=JointTarget({}),
                achieved_pose=pose,
                position_error_m=err,
                orientation_error_rad=0.0,
                iterations=0,
                solve_time_ms=elapsed_ms,
                self_collision=False,
                reachable=converged,
                backend_name=self._backend.name,
                reason=None if converged else "chain has 0 actuated joints",
            )
            if raise_on_failure and not converged:
                raise UnreachablePoseError(result.reason or "unreachable pose")
            return result

        if initial_joints is not None:
            raw_seed = self._extract_q(initial_joints, enforce_limits=False)
            primary_seed = [
                spec.limit.clamp(val)
                for spec, val in zip(self._chain.joints, raw_seed, strict=True)
            ]
        else:
            primary_seed = [
                0.5 * (spec.limit.lower_rad + spec.limit.upper_rad)
                for spec in self._chain.joints
            ]

        seeds: list[list[float]] = [primary_seed]
        if multi_seed:
            # Deterministic alternate seeds at 30% and 70% of each joint span.
            seeds.append(
                [
                    spec.limit.lower_rad + 0.30 * (spec.limit.upper_rad - spec.limit.lower_rad)
                    for spec in self._chain.joints
                ]
            )
            seeds.append(
                [
                    spec.limit.lower_rad + 0.70 * (spec.limit.upper_rad - spec.limit.lower_rad)
                    for spec in self._chain.joints
                ]
            )

        use_se3 = orientation_weight > 0.0
        best: tuple[list[float], Pose, float, float, int, ClearanceReport] | None = None
        total_iterations = 0

        for seed in seeds:
            q_sol, achieved, pos_err, orient_err, iters = self._run_dls_seed(
                seed,
                target_pose,
                position_tolerance_m=position_tolerance_m,
                orientation_tolerance_rad=orientation_tolerance_rad,
                orientation_weight=orientation_weight,
                nullspace_gain=nullspace_gain,
                max_iterations=max_iterations,
                damping=damping,
            )
            total_iterations += iters
            j_map = {spec.name: val for spec, val in zip(self._chain.joints, q_sol, strict=True)}
            clearance = self.compute_clearance(j_map)
            ok = (
                pos_err <= position_tolerance_m
                and (not use_se3 or orient_err <= orientation_tolerance_rad)
                and (not avoid_collision or not clearance.colliding)
            )
            if ok:
                best = (q_sol, achieved, pos_err, orient_err, total_iterations, clearance)
                break
            score = pos_err + (orientation_weight * orient_err if use_se3 else 0.0)
            if best is None or score < (
                best[2] + (orientation_weight * best[3] if use_se3 else 0.0)
            ):
                best = (q_sol, achieved, pos_err, orient_err, total_iterations, clearance)

        assert best is not None
        q_final, achieved_pose, pos_err, orient_err, iters_used, clearance = best
        transforms = self._backend.forward_transforms(self._chain, q_final)
        manip, kappa = self._manipulability_and_kappa(transforms)
        joint_dict = {
            spec.name: val for spec, val in zip(self._chain.joints, q_final, strict=True)
        }
        joint_target = JointTarget(joint_dict)
        converged = (
            pos_err <= position_tolerance_m
            and (not use_se3 or orient_err <= orientation_tolerance_rad)
            and (not avoid_collision or not clearance.colliding)
        )
        reason: str | None = None
        if pos_err > position_tolerance_m:
            reason = (
                f"pose unreachable within {position_tolerance_m * 1000:.2f} mm "
                f"(residual error {pos_err * 1000:.2f} mm)"
            )
        elif use_se3 and orient_err > orientation_tolerance_rad:
            reason = (
                f"orientation error {orient_err:.3f} rad exceeds tolerance "
                f"{orientation_tolerance_rad:.3f} rad"
            )
        elif avoid_collision and clearance.colliding:
            pair = (
                f" ({clearance.closest_pair[0]} <-> {clearance.closest_pair[1]})"
                if clearance.closest_pair is not None
                else ""
            )
            reason = (
                f"self-collision detected at IK solution{pair}: "
                f"clearance {clearance.min_clearance_mm:.1f} mm"
            )

        elapsed_ms = (perf_counter() - start_ts) * 1000.0
        result = IKResult(
            converged=converged,
            joint_target=joint_target,
            achieved_pose=achieved_pose,
            position_error_m=pos_err,
            orientation_error_rad=orient_err,
            iterations=iters_used,
            solve_time_ms=elapsed_ms,
            self_collision=clearance.colliding,
            reachable=converged,
            backend_name=self._backend.name,
            manipulability=manip,
            condition_number=kappa,
            min_clearance_m=clearance.min_clearance_m,
            reason=reason,
        )
        if raise_on_failure and not converged:
            if avoid_collision and clearance.colliding:
                raise SelfCollisionError(reason or "self-collision detected")
            raise UnreachablePoseError(reason or "pose unreachable")
        return result

    def check_reachability(
        self,
        target_pose: Pose,
        *,
        initial_joints: Mapping[str, float] | JointTarget | None = None,
        position_tolerance_m: float = 1e-3,
        orientation_weight: float = 0.0,
        avoid_collision: bool = True,
    ) -> ReachabilityReport:
        """Evaluate whether ``target_pose`` is reachable within limits and collision rules."""
        dist_from_base = sqrt(
            target_pose.x**2 + target_pose.y**2 + target_pose.z**2
        )
        max_reach = self._chain.max_reach_m
        if dist_from_base > max_reach + position_tolerance_m:
            return ReachabilityReport(
                reachable=False,
                distance_from_base_m=dist_from_base,
                max_reach_m=max_reach,
                position_error_m=dist_from_base - max_reach,
                self_collision=False,
                min_limit_margin_rad=0.0,
                manipulability=0.0,
                condition_number=1e6,
                min_clearance_m=0.0,
                reason=(
                    f"target distance {dist_from_base:.3f} m exceeds "
                    f"chain reach {max_reach:.3f} m"
                ),
            )

        ik = self.solve_ik(
            target_pose,
            initial_joints=initial_joints,
            position_tolerance_m=position_tolerance_m,
            orientation_weight=orientation_weight,
            avoid_collision=avoid_collision,
            raise_on_failure=False,
        )
        q_map = ik.joint_target.as_dict()
        margins = [spec.limit.margin_rad(q_map[spec.name]) for spec in self._chain.joints]
        min_margin = min(margins) if margins else 0.0
        return ReachabilityReport(
            reachable=ik.converged,
            distance_from_base_m=dist_from_base,
            max_reach_m=max_reach,
            position_error_m=ik.position_error_m,
            self_collision=ik.self_collision,
            min_limit_margin_rad=min_margin,
            manipulability=ik.manipulability,
            condition_number=ik.condition_number,
            min_clearance_m=ik.min_clearance_m,
            reason=ik.reason,
        )


def solve_fk(chain: KinematicChain, joints: Mapping[str, float] | JointTarget) -> Pose:
    """Convenience wrapper for forward kinematics on ``chain``."""
    return HIYELXSolver(chain).solve_fk(joints)


def solve_ik(
    chain: KinematicChain,
    target_pose: Pose,
    *,
    initial_joints: Mapping[str, float] | JointTarget | None = None,
    orientation_weight: float = 0.0,
    avoid_collision: bool = True,
    raise_on_failure: bool = False,
) -> IKResult:
    """Convenience wrapper for inverse kinematics on ``chain``."""
    return HIYELXSolver(chain).solve_ik(
        target_pose,
        initial_joints=initial_joints,
        orientation_weight=orientation_weight,
        avoid_collision=avoid_collision,
        raise_on_failure=raise_on_failure,
    )


def check_reachability(
    chain: KinematicChain,
    target_pose: Pose,
    *,
    avoid_collision: bool = True,
) -> ReachabilityReport:
    """Convenience wrapper for reachability assessment on ``chain``."""
    return HIYELXSolver(chain).check_reachability(
        target_pose,
        avoid_collision=avoid_collision,
    )
