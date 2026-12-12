"""Multi-limb / bimanual kinematic groups & whole-tree cross-branch self-collision.

Builds named per-group ``HIYELXSolver`` instances directly from a branching
``UrdfTree`` / ``LoadedRobotDesign`` while evaluating exact root-frame 3D
transforms and narrow-phase capsule/OBB self-collision clearance across all
non-adjacent link pairs (including left-arm <-> right-arm and limb <-> torso).
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from math import isfinite, sqrt
from typing import TYPE_CHECKING, Literal

from hiyelx.config.v2.models import RobotConfig
from hiyelx.kinematics.solver import (
    IDENTITY_MAT4,
    HIYELXSolver,
    Mat4,
    mat4_mul,
    merge_config_limits,
    resolve_terminal_tool_offset,
    rotation_axis_angle,
    segment_distance,
    transform_xyz_rpy,
)
from hiyelx.kinematics.types import (
    ClearanceReport,
    InvalidKinematicsInputError,
)

if TYPE_CHECKING:
    from hiyelx.design.models import KinematicGroupSpec, MountFrameSpec
    from hiyelx.design.package import LoadedRobotDesign
    from hiyelx.design.urdf_tree import UrdfGeometry, UrdfLink, UrdfTree

Vec3 = tuple[float, float, float]
Mat3 = tuple[Vec3, Vec3, Vec3]
_PrimitiveKind = Literal["capsule", "box"]


@dataclass(frozen=True, slots=True)
class KinematicGroupInfo:
    """Resolved metadata for one named kinematic group in a multi-limb robot."""

    name: str
    joints: tuple[str, ...]
    role: str
    base_link: str
    end_effector_link: str


@dataclass(frozen=True, slots=True)
class _LinkCollisionShape:
    """Internal narrow-phase collision primitive attached to one URDF link."""

    link_name: str
    branch_name: str
    kind: _PrimitiveKind
    # Capsule endpoints in root frame (or box center repeated for box)
    p0: Vec3
    p1: Vec3
    radius_m: float = 0.0
    # Box-only fields (root-frame half-extents and world-from-local rotation R)
    half_extents: Vec3 = (0.0, 0.0, 0.0)
    rot: Mat3 = ((1.0, 0.0, 0.0), (0.0, 1.0, 0.0), (0.0, 0.0, 1.0))


def _transform_point(mat: Mat4, pt: Vec3) -> Vec3:
    return (
        mat[0][0] * pt[0] + mat[0][1] * pt[1] + mat[0][2] * pt[2] + mat[0][3],
        mat[1][0] * pt[0] + mat[1][1] * pt[1] + mat[1][2] * pt[2] + mat[1][3],
        mat[2][0] * pt[0] + mat[2][1] * pt[1] + mat[2][2] * pt[2] + mat[2][3],
    )


def _mat4_rot3(mat: Mat4) -> Mat3:
    return (
        (mat[0][0], mat[0][1], mat[0][2]),
        (mat[1][0], mat[1][1], mat[1][2]),
        (mat[2][0], mat[2][1], mat[2][2]),
    )


def _point_to_obb_distance(p: Vec3, center: Vec3, half_extents: Vec3, rot: Mat3) -> float:
    dx, dy, dz = p[0] - center[0], p[1] - center[1], p[2] - center[2]
    # Multiply by R^T (columns of R) to project into box local coordinates.
    lx = rot[0][0] * dx + rot[1][0] * dy + rot[2][0] * dz
    ly = rot[0][1] * dx + rot[1][1] * dy + rot[2][1] * dz
    lz = rot[0][2] * dx + rot[1][2] * dy + rot[2][2] * dz
    ox = max(0.0, abs(lx) - half_extents[0])
    oy = max(0.0, abs(ly) - half_extents[1])
    oz = max(0.0, abs(lz) - half_extents[2])
    return sqrt(ox * ox + oy * oy + oz * oz)


def _capsule_to_obb_distance(cap: _LinkCollisionShape, box: _LinkCollisionShape) -> float:
    """Sample 9 points along capsule centerline against an oriented bounding box."""
    best = float("inf")
    ax, ay, az = cap.p0
    bx, by, bz = cap.p1
    for k in range(9):
        u = k / 8.0
        pt = (ax + (bx - ax) * u, ay + (by - ay) * u, az + (bz - az) * u)
        d = _point_to_obb_distance(pt, box.p0, box.half_extents, box.rot)
        if d < best:
            best = d
    return best - cap.radius_m


def _obb_corners(box: _LinkCollisionShape) -> tuple[Vec3, ...]:
    cx, cy, cz = box.p0
    hx, hy, hz = box.half_extents
    r = box.rot
    pts: list[Vec3] = [box.p0]
    for sx in (-hx, hx):
        for sy in (-hy, hy):
            for sz in (-hz, hz):
                pts.append(
                    (
                        cx + r[0][0] * sx + r[0][1] * sy + r[0][2] * sz,
                        cy + r[1][0] * sx + r[1][1] * sy + r[1][2] * sz,
                        cz + r[2][0] * sx + r[2][1] * sy + r[2][2] * sz,
                    )
                )
    return tuple(pts)


def _obb_to_obb_distance(a: _LinkCollisionShape, b: _LinkCollisionShape) -> float:
    best = float("inf")
    for pt in _obb_corners(a):
        d = _point_to_obb_distance(pt, b.p0, b.half_extents, b.rot)
        if d < best:
            best = d
    for pt in _obb_corners(b):
        d = _point_to_obb_distance(pt, a.p0, a.half_extents, a.rot)
        if d < best:
            best = d
    return best


def _primitive_surface_distance(a: _LinkCollisionShape, b: _LinkCollisionShape) -> float:
    if a.kind == "capsule" and b.kind == "capsule":
        return segment_distance(a.p0, a.p1, b.p0, b.p1) - a.radius_m - b.radius_m
    if a.kind == "capsule" and b.kind == "box":
        return _capsule_to_obb_distance(a, b)
    if a.kind == "box" and b.kind == "capsule":
        return _capsule_to_obb_distance(b, a)
    return _obb_to_obb_distance(a, b)


def _shape_from_urdf_geometry(
    link_name: str,
    branch_name: str,
    link_tf: Mat4,
    geom: UrdfGeometry,
) -> _LinkCollisionShape | None:
    if geom.kind == "mesh":
        return None
    local_tf = transform_xyz_rpy(geom.origin_xyz, geom.origin_rpy)
    world_tf = mat4_mul(link_tf, local_tf)
    if geom.kind == "cylinder":
        half_len = 0.5 * geom.length_m
        if geom.length_m > 2.0 * geom.radius_m:
            # Inscribe capsule strictly inside cylinder length so hemispherical caps
            # never bulge past the physical flat ends of the link.
            cap_half = half_len - geom.radius_m
            p0 = _transform_point(world_tf, (0.0, 0.0, -cap_half))
            p1 = _transform_point(world_tf, (0.0, 0.0, cap_half))
            return _LinkCollisionShape(
                link_name=link_name,
                branch_name=branch_name,
                kind="capsule",
                p0=p0,
                p1=p1,
                radius_m=geom.radius_m,
            )
        # Flat pedestal / disc cylinder (length <= 2*radius): represent as an exact-height
        # oriented box so flat top/bottom faces do not bulge vertically by radius.
        center = (world_tf[0][3], world_tf[1][3], world_tf[2][3])
        return _LinkCollisionShape(
            link_name=link_name,
            branch_name=branch_name,
            kind="box",
            p0=center,
            p1=center,
            half_extents=(geom.radius_m, geom.radius_m, half_len),
            rot=_mat4_rot3(world_tf),
        )
    if geom.kind == "sphere":
        center = (world_tf[0][3], world_tf[1][3], world_tf[2][3])
        return _LinkCollisionShape(
            link_name=link_name,
            branch_name=branch_name,
            kind="capsule",
            p0=center,
            p1=center,
            radius_m=geom.radius_m,
        )
    # geom.kind == "box"
    center = (world_tf[0][3], world_tf[1][3], world_tf[2][3])
    half_extents = (
        0.5 * geom.size_xyz[0],
        0.5 * geom.size_xyz[1],
        0.5 * geom.size_xyz[2],
    )
    return _LinkCollisionShape(
        link_name=link_name,
        branch_name=branch_name,
        kind="box",
        p0=center,
        p1=center,
        half_extents=half_extents,
        rot=_mat4_rot3(world_tf),
    )


class MultiLimbKinematics:
    """Multi-group kinematics & whole-tree cross-branch self-collision engine."""

    def __init__(
        self,
        tree: UrdfTree,
        groups: Mapping[str, KinematicGroupSpec],
        *,
        mounts: Sequence[MountFrameSpec] = (),
        robot_name: str | None = None,
        config: RobotConfig | None = None,
        min_self_collision_clearance_m: float = 0.015,
        link_radius_m: float = 0.02,
    ) -> None:
        if not isfinite(min_self_collision_clearance_m) or min_self_collision_clearance_m < 0.0:
            raise InvalidKinematicsInputError(
                "min_self_collision_clearance_m must be finite and non-negative"
            )
        if not isfinite(link_radius_m) or link_radius_m < 0.0:
            raise InvalidKinematicsInputError("link_radius_m must be finite and non-negative")
        if not groups:
            raise InvalidKinematicsInputError(
                "MultiLimbKinematics requires at least one kinematic group"
            )

        self._tree = tree
        self._robot_name = robot_name or tree.robot_name
        self._mounts = tuple(mounts)
        self._clearance_m = min_self_collision_clearance_m
        self._link_radius_m = link_radius_m

        self._solvers: dict[str, HIYELXSolver] = {}
        self._group_infos: dict[str, KinematicGroupInfo] = {}
        self._link_branch: dict[str, str] = {tree.root_link: "root"}
        all_joints: list[str] = []
        seen_joints: set[str] = set()

        for gname, gspec in groups.items():
            chain = tree.extract_kinematic_chain(
                gspec.joints,
                chain_name=f"{self._robot_name}:{gname}",
                end_effector_link=gspec.end_effector_link,
            )
            chain = resolve_terminal_tool_offset(tree, chain, self._mounts)
            if config is not None:
                chain = merge_config_limits(chain, config)
            self._solvers[gname] = HIYELXSolver(
                chain,
                min_self_collision_clearance_m=min_self_collision_clearance_m,
            )
            self._group_infos[gname] = KinematicGroupInfo(
                name=gname,
                joints=chain.joint_names,
                role=gspec.role,
                base_link=chain.base_link,
                end_effector_link=chain.end_effector_link,
            )
            for jspec in chain.joints:
                self._link_branch[jspec.child_link] = gname
                if jspec.name not in seen_joints:
                    seen_joints.add(jspec.name)
                    all_joints.append(jspec.name)

        # Propagate branch labels to fixed descendants (e.g., tool0 flange links)
        changed = True
        while changed:
            changed = False
            for j in tree.joints:
                if j.child_link not in self._link_branch and j.parent_link in self._link_branch:
                    self._link_branch[j.child_link] = self._link_branch[j.parent_link]
                    changed = True

        self._joint_names = tuple(all_joints)
        self._adjacent_pairs = self._build_adjacent_pairs(tree)
        self._links_by_name: dict[str, UrdfLink] = {link.name: link for link in tree.links}
        self._mounts_by_parent: dict[str, list[MountFrameSpec]] = {}
        for mount in self._mounts:
            self._mounts_by_parent.setdefault(mount.parent_link, []).append(mount)

    @staticmethod
    def _build_adjacent_pairs(tree: UrdfTree) -> frozenset[frozenset[str]]:
        """Standard URDF adjacency matrix: direct parent-child + coaxial gimbal ancestors."""
        pairs: set[frozenset[str]] = set()
        parent_of: dict[str, str] = {}
        joint_to_child: dict[str, tuple[str, float]] = {}

        for j in tree.joints:
            pairs.add(frozenset((j.parent_link, j.child_link)))
            parent_of[j.child_link] = j.parent_link
            offset_len = sqrt(
                j.origin_xyz[0] ** 2 + j.origin_xyz[1] ** 2 + j.origin_xyz[2] ** 2
            )
            joint_to_child[j.child_link] = (j.parent_link, offset_len)

        # Links connected across zero-length coaxial gimbal joints share a physical pivot
        # and cannot avoid touching at the joint origin.
        for j in tree.joints:
            _, offset_len = joint_to_child[j.child_link]
            if offset_len < 1e-4:
                ancestor = parent_of.get(j.parent_link)
                if ancestor is not None:
                    pairs.add(frozenset((ancestor, j.child_link)))
            # Sibling links attached at the exact same point on the same parent also touch
        children_by_parent: dict[str, list[tuple[str, Vec3]]] = {}
        for j in tree.joints:
            children_by_parent.setdefault(j.parent_link, []).append((j.child_link, j.origin_xyz))
        for siblings in children_by_parent.values():
            for i in range(len(siblings)):
                for k in range(i + 1, len(siblings)):
                    la, oa = siblings[i]
                    lb, ob = siblings[k]
                    d = sqrt(
                        (oa[0] - ob[0]) ** 2 + (oa[1] - ob[1]) ** 2 + (oa[2] - ob[2]) ** 2
                    )
                    if d < 1e-4:
                        pairs.add(frozenset((la, lb)))

        return frozenset(pairs)

    @classmethod
    def from_design(
        cls,
        design: LoadedRobotDesign,
        *,
        config: RobotConfig | None = None,
        min_self_collision_clearance_m: float = 0.015,
        link_radius_m: float = 0.02,
    ) -> MultiLimbKinematics:
        """Build ``MultiLimbKinematics`` directly from a loaded ``LoadedRobotDesign``."""
        from hiyelx.design.models import KinematicGroupSpec

        groups: dict[str, KinematicGroupSpec] = dict(design.manifest.kinematic_groups)
        if not groups:
            detected = design.tree.detect_serial_branches()
            if not detected:
                raise InvalidKinematicsInputError(
                    f"design {design.manifest.qualified_ref!r} has no actuated kinematic groups"
                )
            for gname, jnames in detected.items():
                groups[gname] = KinematicGroupSpec(
                    joints=jnames,
                    role="gripper" if gname == "gripper" else "manipulator",
                )
        return cls(
            design.tree,
            groups,
            mounts=design.manifest.mounts,
            robot_name=design.manifest.id,
            config=config,
            min_self_collision_clearance_m=min_self_collision_clearance_m,
            link_radius_m=link_radius_m,
        )

    @classmethod
    def from_urdf_xml(
        cls,
        urdf_xml: str,
        *,
        groups: Mapping[str, Sequence[str]] | None = None,
        min_self_collision_clearance_m: float = 0.015,
        link_radius_m: float = 0.02,
    ) -> MultiLimbKinematics:
        """Build ``MultiLimbKinematics`` directly from branching URDF XML."""
        from hiyelx.design.models import KinematicGroupSpec
        from hiyelx.design.urdf_tree import UrdfTree

        tree = UrdfTree.from_urdf_xml(urdf_xml)
        raw_groups = groups if groups is not None else tree.detect_serial_branches()
        if not raw_groups:
            raise InvalidKinematicsInputError(
                f"URDF {tree.robot_name!r} defines no actuated kinematic groups"
            )
        spec_map = {
            gname: KinematicGroupSpec(
                joints=tuple(jnames),
                role="gripper" if gname == "gripper" else "manipulator",
            )
            for gname, jnames in raw_groups.items()
        }
        return cls(
            tree,
            spec_map,
            robot_name=tree.robot_name,
            min_self_collision_clearance_m=min_self_collision_clearance_m,
            link_radius_m=link_radius_m,
        )

    @property
    def tree(self) -> UrdfTree:
        return self._tree

    @property
    def robot_name(self) -> str:
        return self._robot_name

    @property
    def group_names(self) -> tuple[str, ...]:
        return tuple(self._solvers.keys())

    @property
    def manipulator_group_names(self) -> tuple[str, ...]:
        manips = tuple(
            name for name, info in self._group_infos.items() if info.role == "manipulator"
        )
        return manips if manips else self.group_names

    @property
    def joint_names(self) -> tuple[str, ...]:
        return self._joint_names

    @property
    def is_multi_limb(self) -> bool:
        return len(self.manipulator_group_names) > 1

    @property
    def min_self_collision_clearance_m(self) -> float:
        return self._clearance_m

    def group_info(self, group_name: str) -> KinematicGroupInfo:
        info = self._group_infos.get(group_name)
        if info is None:
            raise InvalidKinematicsInputError(
                f"unknown kinematic group {group_name!r}; available: {list(self._group_infos)}"
            )
        return info

    def solver_for_group(self, group_name: str) -> HIYELXSolver:
        solver = self._solvers.get(group_name)
        if solver is None:
            raise InvalidKinematicsInputError(
                f"unknown kinematic group {group_name!r}; available: {list(self._solvers)}"
            )
        return solver

    def default_joint_positions(self, group_name: str | None = None) -> dict[str, float]:
        """Return safe default joint angles (0.0 clamped within limits) for one or all groups."""
        if group_name is not None:
            solver = self.solver_for_group(group_name)
            return {
                spec.name: spec.limit.clamp(0.0) for spec in solver.chain.joints
            }
        out: dict[str, float] = {}
        for solver in self._solvers.values():
            for spec in solver.chain.joints:
                out.setdefault(spec.name, spec.limit.clamp(0.0))
        return out

    def forward_link_transforms(
        self,
        joints: Mapping[str, float],
    ) -> dict[str, Mat4]:
        """Compute root-frame SE(3) transforms for every link in the branching URDF tree."""
        transforms: dict[str, Mat4] = {self._tree.root_link: IDENTITY_MAT4}

        def _walk(parent_link: str) -> None:
            parent_tf = transforms[parent_link]
            for j in self._tree.children_of(parent_link):
                t_origin = transform_xyz_rpy(j.origin_xyz, j.origin_rpy)
                base_child = mat4_mul(parent_tf, t_origin)
                if j.joint_type in {"revolute", "continuous"}:
                    raw_val = joints.get(j.name, 0.0)
                    angle = float(raw_val)
                    if not isfinite(angle):
                        raise InvalidKinematicsInputError(
                            f"joint {j.name!r} angle must be finite"
                        )
                    t_motion = rotation_axis_angle(j.axis_xyz, angle)
                    child_tf = mat4_mul(base_child, t_motion)
                elif j.joint_type == "prismatic":
                    raw_val = joints.get(j.name, 0.0)
                    disp = float(raw_val)
                    if not isfinite(disp):
                        raise InvalidKinematicsInputError(
                            f"joint {j.name!r} displacement must be finite"
                        )
                    ax, ay, az = j.axis_xyz
                    norm = sqrt(ax * ax + ay * ay + az * az) or 1.0
                    t_motion = transform_xyz_rpy(
                        ((ax / norm) * disp, (ay / norm) * disp, (az / norm) * disp),
                        (0.0, 0.0, 0.0),
                    )
                    child_tf = mat4_mul(base_child, t_motion)
                else:
                    child_tf = base_child
                transforms[j.child_link] = child_tf
                _walk(j.child_link)

        _walk(self._tree.root_link)
        return transforms

    def _collect_collision_shapes(
        self,
        transforms: Mapping[str, Mat4],
    ) -> list[_LinkCollisionShape]:
        shapes: list[_LinkCollisionShape] = []
        for link_name, link_tf in transforms.items():
            link = self._links_by_name.get(link_name)
            branch = self._link_branch.get(link_name, "root")
            added_primitive = False

            if link is not None:
                geoms = link.collisions if link.collisions else link.visuals
                for geom in geoms:
                    shape = _shape_from_urdf_geometry(link_name, branch, link_tf, geom)
                    if shape is not None:
                        shapes.append(shape)
                        added_primitive = True

            if not added_primitive:
                # Structural fallback: capsule segments from link origin to child joint / mount
                origin_pos = (link_tf[0][3], link_tf[1][3], link_tf[2][3])
                for child_joint in self._tree.children_of(link_name):
                    ox, oy, oz = child_joint.origin_xyz
                    if (ox * ox + oy * oy + oz * oz) > 1e-10:
                        end_pos = _transform_point(link_tf, child_joint.origin_xyz)
                        shapes.append(
                            _LinkCollisionShape(
                                link_name=link_name,
                                branch_name=branch,
                                kind="capsule",
                                p0=origin_pos,
                                p1=end_pos,
                                radius_m=self._link_radius_m,
                            )
                        )
                for mount in self._mounts_by_parent.get(link_name, ()):
                    mx, my, mz = mount.origin_xyz
                    if (mx * mx + my * my + mz * mz) > 1e-10:
                        end_pos = _transform_point(link_tf, mount.origin_xyz)
                        shapes.append(
                            _LinkCollisionShape(
                                link_name=link_name,
                                branch_name=branch,
                                kind="capsule",
                                p0=origin_pos,
                                p1=end_pos,
                                radius_m=self._link_radius_m,
                            )
                        )
        return shapes

    def compute_cross_branch_clearance(
        self,
        joints: Mapping[str, float],
        *,
        clearance_m: float | None = None,
        cross_branch_only: bool = False,
    ) -> ClearanceReport:
        """Compute minimum surface-to-surface clearance across non-adjacent URDF links.

        When ``cross_branch_only`` is ``False`` (default), evaluates all non-adjacent
        link pairs across the entire branching tree (both cross-arm and arm-to-torso).
        When ``cross_branch_only`` is ``True``, restricts evaluation to links belonging
        to distinct branches (e.g. ``arm_left`` vs ``arm_right`` or ``arm_left`` vs ``root``).
        """
        threshold = self._clearance_m if clearance_m is None else clearance_m
        transforms = self.forward_link_transforms(joints)
        shapes = self._collect_collision_shapes(transforms)

        best_dist = float("inf")
        best_pair: tuple[str, str] | None = None

        n = len(shapes)
        for i in range(n):
            sa = shapes[i]
            for j in range(i + 1, n):
                sb = shapes[j]
                if sa.link_name == sb.link_name:
                    continue
                if cross_branch_only and sa.branch_name == sb.branch_name:
                    continue
                if frozenset((sa.link_name, sb.link_name)) in self._adjacent_pairs:
                    continue
                dist = _primitive_surface_distance(sa, sb)
                if dist < best_dist:
                    best_dist = dist
                    best_pair = (sa.link_name, sb.link_name)

        if best_pair is None:
            return ClearanceReport(
                min_clearance_m=1.0,
                closest_pair=None,
                colliding=False,
            )

        return ClearanceReport(
            min_clearance_m=best_dist,
            closest_pair=best_pair,
            colliding=(threshold > 0.0 and best_dist < threshold),
        )

    def check_cross_branch_collision(
        self,
        joints: Mapping[str, float],
        *,
        clearance_m: float | None = None,
        cross_branch_only: bool = False,
    ) -> bool:
        """Return ``True`` when any non-adjacent links violate clearance."""
        return self.compute_cross_branch_clearance(
            joints,
            clearance_m=clearance_m,
            cross_branch_only=cross_branch_only,
        ).colliding
