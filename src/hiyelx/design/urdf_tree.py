"""Full branching URDF parser serving as single kinematic & visual source of truth.

Supports serial arms, bimanual (dual-arm) robots, wheeled AMR chassis, mobile
manipulators, and gimbals with ``revolute``, ``continuous``, ``prismatic``, and
``fixed`` joints, plus ``<visual>``, ``<collision>``, and ``<inertial>`` metadata.
"""

from __future__ import annotations

import xml.etree.ElementTree as ET
from collections.abc import Sequence
from dataclasses import dataclass
from math import isfinite, pi
from pathlib import Path
from typing import Literal

from hiyelx.kinematics.types import JointLimit, JointSpec, URDFParseError
from hiyelx.kinematics.urdf import KinematicChain

UrdfJointType = Literal["revolute", "continuous", "prismatic", "fixed"]
UrdfGeometryKind = Literal["box", "cylinder", "sphere", "mesh"]
Vec3 = tuple[float, float, float]


@dataclass(frozen=True, slots=True)
class UrdfGeometry:
    """Single visual or collision geometry parsed from a URDF ``<link>``."""

    kind: UrdfGeometryKind
    origin_xyz: Vec3 = (0.0, 0.0, 0.0)
    origin_rpy: Vec3 = (0.0, 0.0, 0.0)
    size_xyz: Vec3 = (0.05, 0.05, 0.05)
    radius_m: float = 0.03
    length_m: float = 0.1
    mesh_filename: str | None = None
    mesh_scale: Vec3 = (1.0, 1.0, 1.0)

    def to_dict(self) -> dict[str, object]:
        out: dict[str, object] = {
            "kind": self.kind,
            "origin_xyz": list(self.origin_xyz),
            "origin_rpy": list(self.origin_rpy),
        }
        if self.kind == "box":
            out["size_xyz"] = list(self.size_xyz)
        elif self.kind == "cylinder":
            out["radius_m"] = self.radius_m
            out["length_m"] = self.length_m
        elif self.kind == "sphere":
            out["radius_m"] = self.radius_m
        else:
            out["mesh_filename"] = self.mesh_filename
            out["mesh_scale"] = list(self.mesh_scale)
        return out


@dataclass(frozen=True, slots=True)
class UrdfInertial:
    """Mass & center-of-mass properties parsed from a URDF ``<inertial>`` block."""

    mass_kg: float
    origin_xyz: Vec3 = (0.0, 0.0, 0.0)
    origin_rpy: Vec3 = (0.0, 0.0, 0.0)


@dataclass(frozen=True, slots=True)
class UrdfLink:
    """One rigid body link in a branching URDF tree."""

    name: str
    visuals: tuple[UrdfGeometry, ...] = ()
    collisions: tuple[UrdfGeometry, ...] = ()
    inertial: UrdfInertial | None = None

    @property
    def has_mesh_collision(self) -> bool:
        return any(c.kind == "mesh" for c in self.collisions)

    @property
    def visual_mesh_paths(self) -> tuple[str, ...]:
        return tuple(v.mesh_filename for v in self.visuals if v.mesh_filename)


@dataclass(frozen=True, slots=True)
class UrdfJoint:
    """One kinematic connection between parent and child links in a branching URDF."""

    name: str
    joint_type: UrdfJointType
    parent_link: str
    child_link: str
    origin_xyz: Vec3 = (0.0, 0.0, 0.0)
    origin_rpy: Vec3 = (0.0, 0.0, 0.0)
    axis_xyz: Vec3 = (0.0, 0.0, 1.0)
    lower: float = -pi
    upper: float = pi
    max_velocity: float = 3.1416
    max_effort: float = 2.0

    @property
    def is_actuated(self) -> bool:
        return self.joint_type in {"revolute", "continuous", "prismatic"}

    def to_joint_spec(self) -> JointSpec:
        """Convert a revolute or continuous joint to a HIYELX Solver ``JointSpec``."""
        if self.joint_type not in {"revolute", "continuous"}:
            raise URDFParseError(
                f"joint {self.name!r} has type {self.joint_type!r}; "
                "KinematicChain requires revolute or continuous joints"
            )
        lo = self.lower if self.lower < self.upper else -pi
        hi = self.upper if self.lower < self.upper else pi
        return JointSpec(
            name=self.name,
            parent_link=self.parent_link,
            child_link=self.child_link,
            origin_xyz=self.origin_xyz,
            origin_rpy=self.origin_rpy,
            axis_xyz=self.axis_xyz,
            limit=JointLimit(
                lower_rad=lo,
                upper_rad=hi,
                max_velocity_rad_s=max(0.05, self.max_velocity),
                max_acceleration_rad_s2=max(self.max_velocity * 2.0, 1.0),
                max_effort_nm=max(0.05, self.max_effort),
            ),
            joint_type="revolute" if self.joint_type == "revolute" else "continuous",
        )


@dataclass(frozen=True, slots=True)
class UrdfTree:
    """Cycle-checked, branching URDF kinematic & visual tree."""

    robot_name: str
    root_link: str
    links: tuple[UrdfLink, ...]
    joints: tuple[UrdfJoint, ...]

    def link_by_name(self, name: str) -> UrdfLink:
        for link in self.links:
            if link.name == name:
                return link
        raise KeyError(f"unknown URDF link {name!r}")

    def joint_by_name(self, name: str) -> UrdfJoint:
        for joint in self.joints:
            if joint.name == name:
                return joint
        raise KeyError(f"unknown URDF joint {name!r}")

    @property
    def link_names(self) -> tuple[str, ...]:
        return tuple(link.name for link in self.links)

    @property
    def actuated_joints(self) -> tuple[UrdfJoint, ...]:
        return tuple(j for j in self.joints if j.is_actuated)

    @property
    def fixed_joints(self) -> tuple[UrdfJoint, ...]:
        return tuple(j for j in self.joints if j.joint_type == "fixed")

    def children_of(self, link_name: str) -> tuple[UrdfJoint, ...]:
        return tuple(j for j in self.joints if j.parent_link == link_name)

    def detect_serial_branches(self) -> dict[str, tuple[str, ...]]:
        """Auto-detect actuated kinematic branches (single arm, bimanual, wheels, etc.)."""
        branches: list[list[str]] = []

        def _walk(link: str, current: list[str]) -> None:
            children = self.children_of(link)
            actuated_children = [j for j in children if j.is_actuated]
            fixed_children = [j for j in children if not j.is_actuated]

            if len(actuated_children) == 1 and not fixed_children:
                child = actuated_children[0]
                _walk(child.child_link, [*current, child.name])
                return

            if current and len(actuated_children) > 1:
                branches.append(list(current))
                for child in actuated_children:
                    _walk(child.child_link, [child.name])
            elif actuated_children:
                for child in actuated_children:
                    _walk(child.child_link, [*current, child.name])
            elif current:
                branches.append(list(current))

            for fchild in fixed_children:
                _walk(fchild.child_link, [])

        _walk(self.root_link, [])
        if not branches:
            return {}
        if len(branches) == 1:
            return {"arm": tuple(branches[0])}
        out: dict[str, tuple[str, ...]] = {}
        for idx, b in enumerate(branches):
            first_name = b[0].lower()
            if "wheel" in first_name:
                key = f"wheel_{idx + 1}"
            elif "left" in first_name:
                key = "arm_left" if "arm_left" not in out else f"branch_{idx + 1}"
            elif "right" in first_name:
                key = "arm_right" if "arm_right" not in out else f"branch_{idx + 1}"
            elif "gripper" in first_name or "jaw" in first_name or "finger" in first_name:
                key = "gripper" if "gripper" not in out else f"branch_{idx + 1}"
            else:
                key = f"group_{idx + 1}"
            out[key] = tuple(b)
        return out

    def extract_kinematic_chain(
        self,
        joint_names: Sequence[str],
        *,
        chain_name: str | None = None,
        end_effector_link: str | None = None,
    ) -> KinematicChain:
        """Extract one serial ``KinematicChain`` for ``HIYELXSolver`` from any named group."""
        if not joint_names:
            raise URDFParseError("kinematic group must contain at least one joint")
        jmap = {j.name: j for j in self.joints}
        specs: list[JointSpec] = []
        for jname in joint_names:
            j = jmap.get(jname)
            if j is None:
                raise URDFParseError(f"kinematic group references unknown joint {jname!r}")
            specs.append(j.to_joint_spec())

        base_link = specs[0].parent_link
        tip_link = specs[-1].child_link
        tool_offset: Vec3 = (0.0, 0.0, 0.0)

        # Follow an immediate fixed flange/tool0 joint on the terminal link if present
        for fj in self.fixed_joints:
            if fj.parent_link == tip_link and (
                end_effector_link is None or fj.child_link == end_effector_link
            ):
                tip_link = fj.child_link
                tool_offset = fj.origin_xyz
                break

        return KinematicChain(
            robot_name=chain_name or self.robot_name,
            base_link=base_link,
            end_effector_link=end_effector_link or tip_link,
            joints=tuple(specs),
            tool_offset_xyz=tool_offset,
        )

    @classmethod
    def from_urdf_file(cls, path: str | Path) -> UrdfTree:
        urdf_path = Path(path)
        try:
            xml_text = urdf_path.read_text(encoding="utf-8")
        except (OSError, UnicodeError) as error:
            raise URDFParseError(f"could not read URDF file {urdf_path}") from error
        return cls.from_urdf_xml(xml_text)

    @classmethod
    def from_urdf_xml(cls, xml_text: str) -> UrdfTree:
        """Parse a branching URDF XML string and validate DAG acyclicity."""
        try:
            root = ET.fromstring(xml_text)
        except ET.ParseError as error:
            raise URDFParseError(f"malformed URDF XML: {error}") from error

        if root.tag != "robot":
            raise URDFParseError(f"expected <robot> root tag, got <{root.tag}>")
        robot_name = (root.attrib.get("name") or "").strip()
        if not robot_name:
            raise URDFParseError("<robot> element must specify a non-empty name attribute")

        links_list: list[UrdfLink] = []
        seen_links: set[str] = set()
        for link_elem in root.findall("link"):
            lname = (link_elem.attrib.get("name") or "").strip()
            if not lname:
                raise URDFParseError("<link> element missing non-empty name attribute")
            if lname in seen_links:
                raise URDFParseError(f"duplicate URDF <link> name {lname!r}")
            seen_links.add(lname)

            visual_geoms: list[UrdfGeometry] = []
            for v_elem in link_elem.findall("visual"):
                vg = _parse_geometry_block(v_elem)
                if vg is not None:
                    visual_geoms.append(vg)
            collision_geoms: list[UrdfGeometry] = []
            for c_elem in link_elem.findall("collision"):
                cg = _parse_geometry_block(c_elem)
                if cg is not None:
                    collision_geoms.append(cg)
            inertial = _parse_inertial_block(link_elem.find("inertial"))
            links_list.append(
                UrdfLink(
                    name=lname,
                    visuals=tuple(visual_geoms),
                    collisions=tuple(collision_geoms),
                    inertial=inertial,
                )
            )

        if not links_list:
            raise URDFParseError("URDF contains no <link> definitions")

        joints_list: list[UrdfJoint] = []
        seen_joints: set[str] = set()
        parent_of: dict[str, str] = {}

        for joint_elem in root.findall("joint"):
            jname = (joint_elem.attrib.get("name") or "").strip()
            raw_type = (joint_elem.attrib.get("type") or "").strip()
            if not jname:
                raise URDFParseError("<joint> missing non-empty name attribute")
            if jname in seen_joints:
                raise URDFParseError(f"duplicate URDF <joint> name {jname!r}")
            seen_joints.add(jname)
            if raw_type not in {"revolute", "continuous", "prismatic", "fixed"}:
                raise URDFParseError(
                    f"unsupported URDF joint type {raw_type!r} on joint {jname!r}"
                )
            jtype: UrdfJointType = (
                "revolute"
                if raw_type == "revolute"
                else "continuous"
                if raw_type == "continuous"
                else "prismatic"
                if raw_type == "prismatic"
                else "fixed"
            )
            parent_elem = joint_elem.find("parent")
            child_elem = joint_elem.find("child")
            if parent_elem is None or child_elem is None:
                raise URDFParseError(f"joint {jname!r} missing <parent> or <child>")
            p_link = (parent_elem.attrib.get("link") or "").strip()
            c_link = (child_elem.attrib.get("link") or "").strip()
            if p_link not in seen_links or c_link not in seen_links:
                raise URDFParseError(
                    f"joint {jname!r} references unknown link ({p_link!r} -> {c_link!r})"
                )
            if p_link == c_link:
                raise URDFParseError(f"joint {jname!r} creates self-loop on link {p_link!r}")
            if c_link in parent_of:
                raise URDFParseError(
                    f"link {c_link!r} has multiple parents ({parent_of[c_link]!r} and {p_link!r}); "
                    "URDF must form a tree"
                )
            parent_of[c_link] = p_link

            origin_elem = joint_elem.find("origin")
            origin_xyz = _parse_vec3(
                origin_elem.attrib.get("xyz") if origin_elem is not None else None,
                default=(0.0, 0.0, 0.0),
            )
            origin_rpy = _parse_vec3(
                origin_elem.attrib.get("rpy") if origin_elem is not None else None,
                default=(0.0, 0.0, 0.0),
            )
            axis_elem = joint_elem.find("axis")
            axis_xyz = _parse_vec3(
                axis_elem.attrib.get("xyz") if axis_elem is not None else None,
                default=(0.0, 0.0, 1.0),
            )
            limit_elem = joint_elem.find("limit")
            lower, upper, vel, effort = -pi, pi, 3.1416, 2.0
            if limit_elem is not None:
                lower = _parse_float(limit_elem.attrib.get("lower"), -pi, f"{jname}.lower")
                upper = _parse_float(limit_elem.attrib.get("upper"), pi, f"{jname}.upper")
                vel = _parse_float(limit_elem.attrib.get("velocity"), 3.1416, f"{jname}.velocity")
                effort = _parse_float(limit_elem.attrib.get("effort"), 2.0, f"{jname}.effort")

            joints_list.append(
                UrdfJoint(
                    name=jname,
                    joint_type=jtype,
                    parent_link=p_link,
                    child_link=c_link,
                    origin_xyz=origin_xyz,
                    origin_rpy=origin_rpy,
                    axis_xyz=axis_xyz,
                    lower=lower,
                    upper=upper,
                    max_velocity=vel,
                    max_effort=effort,
                )
            )

        # Cycle check across parent_of chain
        for lname in seen_links:
            visited: set[str] = set()
            cursor: str | None = lname
            while cursor is not None:
                if cursor in visited:
                    raise URDFParseError(f"kinematic cycle detected involving link {cursor!r}")
                visited.add(cursor)
                cursor = parent_of.get(cursor)

        roots = sorted(seen_links - set(parent_of.keys()))
        if len(roots) != 1:
            raise URDFParseError(
                f"URDF must have exactly 1 root link, found {len(roots)}: {roots}"
            )

        return cls(
            robot_name=robot_name,
            root_link=roots[0],
            links=tuple(links_list),
            joints=tuple(joints_list),
        )


def _parse_float(raw: str | None, default: float, label: str) -> float:
    if raw is None or not raw.strip():
        return default
    try:
        val = float(raw.strip())
    except ValueError as err:
        raise URDFParseError(f"invalid numeric value {raw!r} for {label}") from err
    if not isfinite(val):
        raise URDFParseError(f"non-finite numeric value {raw!r} for {label}")
    return val


def _parse_vec3(raw: str | None, *, default: Vec3) -> Vec3:
    if raw is None or not raw.strip():
        return default
    parts = raw.strip().split()
    if len(parts) != 3:
        raise URDFParseError(f"expected 3 numeric values, got {raw!r}")
    vals = tuple(_parse_float(p, 0.0, "vec3") for p in parts)
    return (vals[0], vals[1], vals[2])


def _parse_inertial_block(elem: ET.Element | None) -> UrdfInertial | None:
    if elem is None:
        return None
    mass_elem = elem.find("mass")
    mass_kg = (
        _parse_float(mass_elem.attrib.get("value"), 0.25, "inertial.mass")
        if mass_elem is not None
        else 0.25
    )
    origin_elem = elem.find("origin")
    xyz = _parse_vec3(
        origin_elem.attrib.get("xyz") if origin_elem is not None else None,
        default=(0.0, 0.0, 0.0),
    )
    rpy = _parse_vec3(
        origin_elem.attrib.get("rpy") if origin_elem is not None else None,
        default=(0.0, 0.0, 0.0),
    )
    return UrdfInertial(mass_kg=max(0.001, mass_kg), origin_xyz=xyz, origin_rpy=rpy)


def _parse_geometry_block(block: ET.Element) -> UrdfGeometry | None:
    geom_elem = block.find("geometry")
    if geom_elem is None:
        return None
    origin_elem = block.find("origin")
    xyz = _parse_vec3(
        origin_elem.attrib.get("xyz") if origin_elem is not None else None,
        default=(0.0, 0.0, 0.0),
    )
    rpy = _parse_vec3(
        origin_elem.attrib.get("rpy") if origin_elem is not None else None,
        default=(0.0, 0.0, 0.0),
    )

    box_elem = geom_elem.find("box")
    if box_elem is not None:
        size = _parse_vec3(box_elem.attrib.get("size"), default=(0.05, 0.05, 0.05))
        return UrdfGeometry(kind="box", origin_xyz=xyz, origin_rpy=rpy, size_xyz=size)

    cyl_elem = geom_elem.find("cylinder")
    if cyl_elem is not None:
        r = _parse_float(cyl_elem.attrib.get("radius"), 0.03, "cylinder.radius")
        length = _parse_float(cyl_elem.attrib.get("length"), 0.1, "cylinder.length")
        return UrdfGeometry(
            kind="cylinder",
            origin_xyz=xyz,
            origin_rpy=rpy,
            radius_m=max(0.001, r),
            length_m=max(0.001, length),
        )

    sph_elem = geom_elem.find("sphere")
    if sph_elem is not None:
        r = _parse_float(sph_elem.attrib.get("radius"), 0.03, "sphere.radius")
        return UrdfGeometry(kind="sphere", origin_xyz=xyz, origin_rpy=rpy, radius_m=max(0.001, r))

    mesh_elem = geom_elem.find("mesh")
    if mesh_elem is not None:
        fname = (mesh_elem.attrib.get("filename") or "").strip()
        scale = _parse_vec3(mesh_elem.attrib.get("scale"), default=(1.0, 1.0, 1.0))
        return UrdfGeometry(
            kind="mesh",
            origin_xyz=xyz,
            origin_rpy=rpy,
            mesh_filename=fname or None,
            mesh_scale=scale,
        )
    return None
