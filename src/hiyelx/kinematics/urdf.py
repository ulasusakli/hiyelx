"""Pure-Python URDF parser and kinematic chain representation for HIYELX Solver."""

from __future__ import annotations

import xml.etree.ElementTree as ET
from dataclasses import dataclass
from math import pi, sqrt
from pathlib import Path

from hiyelx.kinematics.types import (
    InvalidKinematicsInputError,
    JointLimit,
    JointSpec,
    URDFParseError,
)


def _parse_vec3(
    raw: str | None,
    *,
    default: tuple[float, float, float],
) -> tuple[float, float, float]:
    if raw is None or not raw.strip():
        return default
    parts = raw.strip().split()
    if len(parts) != 3:
        raise URDFParseError(f"expected 3 numeric values, got {raw!r}")
    try:
        return (float(parts[0]), float(parts[1]), float(parts[2]))
    except ValueError as error:
        raise URDFParseError(f"invalid numeric vector {raw!r}") from error


@dataclass(frozen=True, slots=True)
class KinematicChain:
    """Ordered serial chain of actuated joints parsed from a URDF model."""

    robot_name: str
    base_link: str
    end_effector_link: str
    joints: tuple[JointSpec, ...]
    tool_offset_xyz: tuple[float, float, float] = (0.0, 0.0, 0.0)

    def __post_init__(self) -> None:
        if not self.robot_name.strip():
            raise InvalidKinematicsInputError("robot_name must not be blank")
        seen: set[str] = set()
        for joint in self.joints:
            if joint.name in seen:
                raise InvalidKinematicsInputError(f"duplicate joint name {joint.name!r}")
            seen.add(joint.name)

    @property
    def dof(self) -> int:
        return len(self.joints)

    @property
    def joint_names(self) -> tuple[str, ...]:
        return tuple(joint.name for joint in self.joints)

    @property
    def max_reach_m(self) -> float:
        """Upper bound on reachable radius from the base origin in meters."""
        joint_sum = sum(
            sqrt(j.origin_xyz[0] ** 2 + j.origin_xyz[1] ** 2 + j.origin_xyz[2] ** 2)
            for j in self.joints
        )
        tx, ty, tz = self.tool_offset_xyz
        return joint_sum + sqrt(tx * tx + ty * ty + tz * tz)

    def default_joint_positions(self) -> dict[str, float]:
        """Return safe midpoint joint positions inside every configured limit."""
        return {
            joint.name: 0.5 * (joint.limit.lower_rad + joint.limit.upper_rad)
            for joint in self.joints
        }

    @classmethod
    def from_urdf_file(cls, path: str | Path) -> KinematicChain:
        """Load and parse one URDF XML file from disk."""
        urdf_path = Path(path)
        try:
            xml_text = urdf_path.read_text(encoding="utf-8")
        except (OSError, UnicodeError) as error:
            raise URDFParseError(f"could not read URDF file {urdf_path}") from error
        return cls.from_urdf_xml(xml_text)

    @classmethod
    def from_urdf_xml(cls, xml_text: str) -> KinematicChain:
        """Parse a serial URDF XML string into an ordered ``KinematicChain``."""
        try:
            root = ET.fromstring(xml_text)
        except ET.ParseError as error:
            raise URDFParseError(f"malformed URDF XML: {error}") from error

        if root.tag != "robot":
            raise URDFParseError(f"expected <robot> root tag, got <{root.tag}>")

        robot_name = (root.attrib.get("name") or "").strip()
        if not robot_name:
            raise URDFParseError("<robot> element must specify a non-empty name attribute")

        links = {
            (elem.attrib.get("name") or "").strip()
            for elem in root.findall("link")
            if (elem.attrib.get("name") or "").strip()
        }
        if not links:
            raise URDFParseError("URDF contains no <link> definitions")

        parsed_joints: list[JointSpec] = []
        fixed_joints: list[tuple[str, str, tuple[float, float, float]]] = []
        child_links: set[str] = set()
        for joint_elem in root.findall("joint"):
            j_type = (joint_elem.attrib.get("type") or "").strip()
            if j_type == "fixed":
                parent_elem = joint_elem.find("parent")
                child_elem = joint_elem.find("child")
                if parent_elem is not None and child_elem is not None:
                    p_link = (parent_elem.attrib.get("link") or "").strip()
                    c_link = (child_elem.attrib.get("link") or "").strip()
                    origin_elem = joint_elem.find("origin")
                    f_xyz = _parse_vec3(
                        origin_elem.attrib.get("xyz") if origin_elem is not None else None,
                        default=(0.0, 0.0, 0.0),
                    )
                    if p_link in links and c_link in links:
                        child_links.add(c_link)
                        fixed_joints.append((p_link, c_link, f_xyz))
                continue
            if j_type not in {"revolute", "continuous"}:
                continue
            j_name = (joint_elem.attrib.get("name") or "").strip()
            parent_elem = joint_elem.find("parent")
            child_elem = joint_elem.find("child")
            if not j_name or parent_elem is None or child_elem is None:
                raise URDFParseError(f"joint {j_name!r} missing name, <parent>, or <child>")
            parent_link = (parent_elem.attrib.get("link") or "").strip()
            child_link = (child_elem.attrib.get("link") or "").strip()
            if parent_link not in links or child_link not in links:
                raise URDFParseError(
                    f"joint {j_name!r} references unknown link ({parent_link!r} -> {child_link!r})"
                )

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
            if limit_elem is not None:
                try:
                    lower = float(limit_elem.attrib.get("lower", str(-pi)))
                    upper = float(limit_elem.attrib.get("upper", str(pi)))
                    velocity = float(limit_elem.attrib.get("velocity", "3.1416"))
                    effort = float(limit_elem.attrib.get("effort", "2.0"))
                except ValueError as error:
                    raise URDFParseError(f"invalid numeric <limit> on joint {j_name!r}") from error
            else:
                lower, upper, velocity, effort = -pi, pi, 3.1416, 2.0

            limit = JointLimit(
                lower_rad=lower,
                upper_rad=upper,
                max_velocity_rad_s=velocity,
                max_acceleration_rad_s2=max(velocity * 2.0, 1.0),
                max_effort_nm=effort,
            )
            child_links.add(child_link)
            parsed_joints.append(
                JointSpec(
                    name=j_name,
                    parent_link=parent_link,
                    child_link=child_link,
                    origin_xyz=origin_xyz,
                    origin_rpy=origin_rpy,
                    axis_xyz=axis_xyz,
                    limit=limit,
                    joint_type="revolute" if j_type == "revolute" else "continuous",
                )
            )

        base_candidates = sorted(links - child_links)
        base_link = base_candidates[0] if base_candidates else sorted(links)[0]

        # Order joints deterministically from base_link outward along the chain.
        ordered: list[JointSpec] = []
        remaining = list(parsed_joints)
        frontier = {base_link}
        while remaining:
            progressed = False
            for idx, joint in enumerate(remaining):
                if joint.parent_link in frontier:
                    ordered.append(joint)
                    frontier.add(joint.child_link)
                    remaining.pop(idx)
                    progressed = True
                    break
            if not progressed:
                ordered.extend(remaining)
                break

        end_effector = ordered[-1].child_link if ordered else base_link
        tool_offset_xyz: tuple[float, float, float] = (0.0, 0.0, 0.0)
        for p_link, c_link, f_xyz in fixed_joints:
            if p_link == end_effector:
                end_effector = c_link
                tool_offset_xyz = f_xyz
                break

        return cls(
            robot_name=robot_name,
            base_link=base_link,
            end_effector_link=end_effector,
            joints=tuple(ordered),
            tool_offset_xyz=tool_offset_xyz,
        )
