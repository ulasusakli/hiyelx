"""CAD URDF + STL/GLB/OBJ importer producing clean HIYELX Robot Design packages.

Accepts a standalone ``.urdf`` file, a folder containing a URDF + meshes, or a
``.zip`` archive (with strict zip-slip protection). Rewrites visual mesh references
into ``meshes/visual/``, auto-detects ``kinematic_groups``, and auto-generates safe
convex primitive ``collision_overrides`` for links with raw concave mesh collisions.
"""

from __future__ import annotations

import shutil
import tempfile
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path, PurePosixPath

from hiyelx.design.models import (
    AssetVisibility,
    CollisionPrimitiveOverride,
    DesignArchetype,
    KinematicGroupSpec,
    MountFrameSpec,
    RobotDesignManifest,
)
from hiyelx.design.package import (
    ALLOWED_MESH_SUFFIXES,
    MAX_TOTAL_MESH_BYTES,
    DesignPackageError,
    LoadedRobotDesign,
    dump_manifest_yaml,
    load_robot_design,
)
from hiyelx.design.urdf_tree import UrdfTree

MAX_ZIP_ENTRIES = 256
MAX_ZIP_UNCOMPRESSED_BYTES = 40 * 1024 * 1024


def _safe_extract_zip(zip_path: Path, target_dir: Path) -> None:
    resolved_target = target_dir.resolve()
    total_size = 0
    with zipfile.ZipFile(zip_path, "r") as zf:
        infos = zf.infolist()
        if len(infos) > MAX_ZIP_ENTRIES:
            raise DesignPackageError(
                f"zip archive exceeds maximum {MAX_ZIP_ENTRIES} entries"
            )
        for info in infos:
            if info.is_dir():
                continue
            pure = PurePosixPath(info.filename.replace("\\", "/"))
            if pure.is_absolute() or any(part in {"", ".", ".."} for part in pure.parts):
                raise DesignPackageError(f"unsafe zip entry path {info.filename!r}")
            total_size += info.file_size
            if total_size > MAX_ZIP_UNCOMPRESSED_BYTES:
                raise DesignPackageError("zip archive exceeds uncompressed safety size limit")
            out_path = (resolved_target / pure.as_posix()).resolve()
            if resolved_target not in out_path.parents:
                raise DesignPackageError(f"zip-slip attempt blocked: {info.filename!r}")
            out_path.parent.mkdir(parents=True, exist_ok=True)
            with zf.open(info, "r") as src, out_path.open("wb") as dst:
                shutil.copyfileobj(src, dst)


def _find_urdf_file(source: Path) -> Path:
    if source.is_file() and source.suffix.lower() == ".urdf":
        return source
    if source.is_dir():
        candidates = sorted(source.rglob("*.urdf"))
        if not candidates:
            raise DesignPackageError(f"no .urdf file found inside {source}")
        return candidates[0]
    raise DesignPackageError(f"source {source} must be a .urdf file, directory, or .zip archive")


def _locate_mesh_source(mesh_ref: str, urdf_dir: Path, search_root: Path) -> Path | None:
    cleaned = mesh_ref.strip()
    if cleaned.startswith("package://"):
        parts = cleaned[len("package://") :].split("/", 1)
        cleaned = parts[1] if len(parts) == 2 else parts[0]
    cleaned = cleaned.lstrip("/")
    direct = (urdf_dir / cleaned).resolve()
    if direct.is_file() and (search_root in direct.parents or direct.parent == search_root):
        return direct
    basename = Path(cleaned).name
    for candidate in sorted(search_root.rglob(basename)):
        if candidate.is_file():
            return candidate
    return None


def import_urdf_design(
    source_path: str | Path,
    dest_dir: str | Path,
    *,
    design_id: str | None = None,
    name: str | None = None,
    version: str = "1.0.0",
    archetype: DesignArchetype | None = None,
    visibility: AssetVisibility = "local",
    owner_workspace_id: str | None = None,
    author: str = "local",
    overwrite: bool = False,
) -> LoadedRobotDesign:
    """Import a CAD URDF + STL/GLB/OBJ bundle into a validated HIYELX Robot Design."""
    src = Path(source_path).resolve()
    dst = Path(dest_dir).resolve()
    if not src.exists():
        raise DesignPackageError(f"source path {src} does not exist")
    if dst.exists() and any(dst.iterdir()) and not overwrite:
        raise DesignPackageError(f"destination {dst} already exists and is not empty")

    with tempfile.TemporaryDirectory(prefix="hiyelx-import-") as tmp:
        if src.is_file() and src.suffix.lower() == ".zip":
            extract_root = Path(tmp) / "extracted"
            extract_root.mkdir(parents=True, exist_ok=True)
            _safe_extract_zip(src, extract_root)
            urdf_file = _find_urdf_file(extract_root)
            search_root = extract_root.resolve()
        else:
            urdf_file = _find_urdf_file(src)
            search_root = (src.parent if src.is_file() else src).resolve()

        # Parse & validate raw URDF XML
        raw_xml = urdf_file.read_text(encoding="utf-8")
        raw_tree = UrdfTree.from_urdf_xml(raw_xml)
        root_elem = ET.fromstring(raw_xml)

        if dst.exists() and overwrite:
            shutil.rmtree(dst)
        dst.mkdir(parents=True, exist_ok=True)
        visual_dir = dst / "meshes" / "visual"

        copied_meshes: dict[Path, str] = {}
        total_mesh_bytes = 0

        # Rewrite visual <mesh filename="..."/> into normalized meshes/visual/<name>
        for link_elem in root_elem.findall("link"):
            for visual_elem in link_elem.findall("visual"):
                geom_elem = visual_elem.find("geometry")
                if geom_elem is None:
                    continue
                mesh_elem = geom_elem.find("mesh")
                if mesh_elem is None:
                    continue
                orig_ref = mesh_elem.attrib.get("filename", "")
                if not orig_ref.strip():
                    continue
                found = _locate_mesh_source(orig_ref, urdf_file.parent.resolve(), search_root)
                if found is None:
                    raise DesignPackageError(
                        f"could not locate visual mesh {orig_ref!r} referenced in URDF"
                    )
                if found.suffix.lower() not in ALLOWED_MESH_SUFFIXES:
                    raise DesignPackageError(f"unsupported mesh suffix {found.suffix!r}")

                if found not in copied_meshes:
                    total_mesh_bytes += found.stat().st_size
                    if total_mesh_bytes > MAX_TOTAL_MESH_BYTES:
                        raise DesignPackageError("imported meshes exceed 25 MiB bundle cap")
                    visual_dir.mkdir(parents=True, exist_ok=True)
                    safe_name = found.name
                    if (visual_dir / safe_name).exists():
                        safe_name = f"{len(copied_meshes)}_{safe_name}"
                    shutil.copy2(found, visual_dir / safe_name)
                    copied_meshes[found] = f"meshes/visual/{safe_name}"
                mesh_elem.attrib["filename"] = copied_meshes[found]

        # Write normalized single-source-of-truth model.urdf
        normalized_xml = ET.tostring(root_elem, encoding="unicode", xml_declaration=True)
        (dst / "model.urdf").write_text(normalized_xml + "\n", encoding="utf-8")

        # Auto-detect kinematic_groups from branching tree
        detected_branches = raw_tree.detect_serial_branches()
        kinematic_groups: dict[str, KinematicGroupSpec] = {}
        for gname, jtuple in detected_branches.items():
            role = (
                "gripper"
                if "gripper" in gname
                else "mobile_base"
                if "wheel" in gname
                else "manipulator"
            )
            last_joint = raw_tree.joint_by_name(jtuple[-1])
            kinematic_groups[gname] = KinematicGroupSpec(
                joints=jtuple,
                end_effector_link=last_joint.child_link,
                role=role,
            )

        # Auto-infer archetype if omitted
        inferred_archetype: DesignArchetype
        if archetype is not None:
            inferred_archetype = archetype
        elif "arm_left" in kinematic_groups and "arm_right" in kinematic_groups:
            inferred_archetype = "bimanual"
        elif any(g.role == "mobile_base" for g in kinematic_groups.values()):
            has_arm = any(g.role == "manipulator" for g in kinematic_groups.values())
            inferred_archetype = "mobile_manipulator" if has_arm else "amr_diff"
        else:
            inferred_archetype = "arm"

        # Auto-generate safe convex primitive collision_overrides for links with mesh collisions
        collision_overrides: dict[str, CollisionPrimitiveOverride] = {}
        for link in raw_tree.links:
            if link.has_mesh_collision:
                collision_overrides[link.name] = CollisionPrimitiveOverride(
                    shape="capsule",
                    radius_m=0.028,
                    length_m=0.09,
                )

        # Auto-detect mount frames from terminal fixed joints
        mounts: list[MountFrameSpec] = []
        for fj in raw_tree.fixed_joints:
            mounts.append(
                MountFrameSpec(
                    name=fj.child_link,
                    parent_link=fj.parent_link,
                    origin_xyz=fj.origin_xyz,
                    origin_rpy=fj.origin_rpy,
                )
            )

        # Default simulation bindings
        default_bindings: dict[str, str] = {}
        for j in raw_tree.actuated_joints:
            if "wheel" in j.name.lower():
                default_bindings[j.name] = "sim.bldc"
            elif "gripper" in j.name.lower() or "jaw" in j.name.lower():
                default_bindings[j.name] = "sim.gripper"
            else:
                default_bindings[j.name] = "sim.servo"

        slug = (design_id or raw_tree.robot_name).strip().lower().replace(" ", "-")
        slug = "".join(ch if ch.isalnum() or ch in "._-" else "-" for ch in slug).strip("-")
        if len(slug) < 2:
            slug = "custom-robot"

        manifest = RobotDesignManifest(
            id=slug,
            name=name or raw_tree.robot_name,
            version=version,
            archetype=inferred_archetype,
            visibility=visibility,
            owner_workspace_id=owner_workspace_id,
            author=author,
            description=f"Imported from URDF ({len(raw_tree.links)} links, "
            f"{len(raw_tree.actuated_joints)} actuated joints).",
            urdf="model.urdf",
            floating_base=inferred_archetype in {"amr_diff", "amr_skid", "mobile_manipulator"},
            kinematic_groups=kinematic_groups,
            mounts=tuple(mounts),
            collision_overrides=collision_overrides,
            default_bindings=default_bindings,
        )
        (dst / "design.yaml").write_text(dump_manifest_yaml(manifest), encoding="utf-8")

    return load_robot_design(dst)
