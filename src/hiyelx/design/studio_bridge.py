"""Bounded local JSON & 3D visual mesh bridge exposing Robot Designs to HIYELX StudioHost."""

from __future__ import annotations

import base64
import binascii
import re
import tempfile
import xml.etree.ElementTree as ET
import zipfile
from collections.abc import Mapping
from math import isfinite
from pathlib import Path, PurePosixPath
from typing import Literal, cast

from hiyelx.config.v2.models import BackendMode, JointCalibration, PhysicsEngine
from hiyelx.design.binding import (
    dump_robot_config_v2_yaml,
    generate_bound_robot_config,
    verify_robot_design_binding,
)
from hiyelx.design.hub_twins import seed_verified_hub_twins
from hiyelx.design.importer import import_urdf_design
from hiyelx.design.models import AssetVisibility, DesignArchetype
from hiyelx.design.package import DesignPackageError, LoadedRobotDesign, validate_robot_design
from hiyelx.design.presets import (
    seed_verified_hiyelx_designs,
    write_so101_reference_design,
)
from hiyelx.kinematics.types import URDFParseError
from hiyelx.library.provider import (
    LibraryAccessContext,
    LibraryAccessDeniedError,
    LibraryError,
    LocalFsLibraryProvider,
)

MAX_MESH_RESPONSE_BYTES = 10 * 1024 * 1024  # 10 MiB cap per visual CAD mesh
MAX_IMPORT_BUNDLE_RAW_BYTES = 16 * 1024 * 1024  # 16 MiB cap per uploaded .urdf / .zip bundle
_SLUG_SEGMENT_RE = re.compile(r"^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$")
_MESH_CONTENT_TYPES: Mapping[str, str] = {
    ".stl": "model/stl",
    ".glb": "model/gltf-binary",
    ".gltf": "model/gltf+json; charset=utf-8",
    ".obj": "text/plain; charset=utf-8",
}
_MESH_FORMAT_NAMES: Mapping[str, Literal["stl", "glb", "gltf", "obj"]] = {
    ".stl": "stl",
    ".glb": "glb",
    ".gltf": "gltf",
    ".obj": "obj",
}


class StudioDesignBridgeError(Exception):
    """Sanitized error raised when a Studio design library or mesh request fails."""

    def __init__(self, code: str, message: str) -> None:
        self.code = code
        super().__init__(message)


def mesh_url_prefix_for_design(design: LoadedRobotDesign) -> str:
    """Return the capability-protected ``StudioHost`` mesh base path for a design."""
    m = design.manifest
    if m.visibility == "workspace" and m.owner_workspace_id:
        return f"/api/v1/library/mesh/workspace/{m.owner_workspace_id}/{m.id}/{m.version}"
    if m.visibility == "community":
        return f"/api/v1/library/mesh/community/{m.publisher_slug}/{m.id}/{m.version}"
    return f"/api/v1/library/mesh/{m.visibility}/{m.id}/{m.version}"


def build_design_detail_document(
    design: LoadedRobotDesign,
    *,
    mesh_url_prefix: str | None = None,
) -> dict[str, object]:
    """Serialize a ``LoadedRobotDesign`` for HIYELX Studio 3D rendering and binding."""
    prefix = mesh_url_prefix or mesh_url_prefix_for_design(design)
    links_payload: list[dict[str, object]] = []
    for link in design.tree.links:
        visuals_payload: list[dict[str, object]] = []
        for vg in link.visuals:
            item = vg.to_dict()
            if vg.kind == "mesh" and vg.mesh_filename is not None:
                suffix = Path(vg.mesh_filename).suffix.lower()
                fmt = _MESH_FORMAT_NAMES.get(suffix)
                if fmt is not None:
                    item["mesh_url"] = f"{prefix}/{vg.mesh_filename}"
                    item["mesh_format"] = fmt
            visuals_payload.append(item)
        links_payload.append(
            {
                "name": link.name,
                "visuals": visuals_payload,
                "has_collision_override": link.name in design.manifest.collision_overrides,
                "mass_kg": link.inertial.mass_kg if link.inertial is not None else None,
            }
        )

    joints_payload: list[dict[str, object]] = [
        {
            "name": j.name,
            "joint_type": j.joint_type,
            "parent_link": j.parent_link,
            "child_link": j.child_link,
            "origin_xyz": list(j.origin_xyz),
            "origin_rpy": list(j.origin_rpy),
            "axis_xyz": list(j.axis_xyz),
            "lower": j.lower,
            "upper": j.upper,
            "max_velocity": j.max_velocity,
            "max_effort": j.max_effort,
        }
        for j in design.tree.joints
    ]

    mounts_payload: list[dict[str, object]] = [
        {
            "name": m.name,
            "parent_link": m.parent_link,
            "origin_xyz": list(m.origin_xyz),
            "origin_rpy": list(m.origin_rpy),
            "accepted_categories": list(m.accepted_categories),
        }
        for m in design.manifest.mounts
    ]

    groups_payload: dict[str, dict[str, object]] = {
        gname: {
            "joints": list(gspec.joints),
            "end_effector_link": gspec.end_effector_link,
            "role": gspec.role,
        }
        for gname, gspec in design.manifest.kinematic_groups.items()
    }

    return {
        **design.to_summary_dict(),
        "description": design.manifest.description,
        "forked_from": design.manifest.forked_from,
        "floating_base": design.manifest.floating_base,
        "mesh_url_prefix": prefix,
        "kinematic_groups": groups_payload,
        "mounts": mounts_payload,
        "links": links_payload,
        "joints": joints_payload,
        "default_bindings": dict(design.manifest.default_bindings),
        "physics_profile": (
            design.physics_profile.model_dump(mode="json")
            if design.physics_profile is not None
            else None
        ),
    }


def _parse_optional_visibility(raw: object) -> AssetVisibility | None:
    if raw is None or raw == "":
        return None
    if raw == "local":
        return "local"
    if raw == "workspace":
        return "workspace"
    if raw == "community":
        return "community"
    raise StudioDesignBridgeError("invalid_request", f"invalid visibility {raw!r}")


def _parse_optional_archetype(raw: object) -> DesignArchetype | None:
    if raw is None or raw == "":
        return None
    if raw in (
        "arm",
        "bimanual",
        "amr_diff",
        "amr_skid",
        "mobile_manipulator",
        "gimbal",
        "custom",
    ):
        return raw
    raise StudioDesignBridgeError("invalid_request", f"invalid archetype {raw!r}")


def _parse_optional_workspace_id(raw: object) -> str | None:
    if raw is None or raw == "":
        return None
    if not isinstance(raw, str) or _SLUG_SEGMENT_RE.fullmatch(raw.strip()) is None:
        raise StudioDesignBridgeError("invalid_request", "workspace_id must be a safe slug")
    return raw.strip()


def list_library_designs_document(
    *,
    library_root: Path,
    workspace_id: str | None = None,
    visibility: AssetVisibility | None = None,
    archetype: DesignArchetype | None = None,
    schema_version: str = "1",
) -> dict[str, object]:
    """Return a JSON-serializable listing of accessible designs from ``library_root``."""
    provider = LocalFsLibraryProvider(library_root)
    ctx = LibraryAccessContext(workspace_id=workspace_id)
    entries = provider.list_entries(ctx, kind="robot_design", visibility=visibility)
    filtered = [
        e for e in entries if archetype is None or e.archetype_or_category == archetype
    ]
    return {
        "schema_version": schema_version,
        "action": "list",
        "workspace_id": workspace_id,
        "count": len(filtered),
        "designs": [
            {
                "ref": e.ref,
                "id": e.id,
                "name": e.name,
                "version": e.version,
                "archetype": e.archetype_or_category,
                "visibility": e.visibility,
                "owner_workspace_id": e.owner_workspace_id,
                "author": e.author,
                "license": e.license,
                "sha256": e.sha256,
                "verified": e.verified,
                "source_provider": e.source_provider,
                "description": e.description,
            }
            for e in filtered
        ],
    }


def _parse_calibrations(raw: object) -> dict[str, JointCalibration]:
    if raw is None:
        return {}
    if not isinstance(raw, Mapping):
        raise StudioDesignBridgeError("invalid_request", "calibrations must be an object")
    out: dict[str, JointCalibration] = {}
    for jname, item in cast(Mapping[object, object], raw).items():
        if not isinstance(jname, str) or not jname.strip() or not isinstance(item, Mapping):
            raise StudioDesignBridgeError(
                "invalid_request", "calibrations must map joint names to calibration objects"
            )
        m = cast(Mapping[str, object], item)
        zero_raw = m.get("zero_offset_rad", 0.0)
        trim_raw = m.get("trim_rad", 0.0)
        dir_raw = m.get("direction", 1)
        if (
            isinstance(zero_raw, bool)
            or not isinstance(zero_raw, (int, float))
            or not isfinite(float(zero_raw))
            or isinstance(trim_raw, bool)
            or not isinstance(trim_raw, (int, float))
            or not isfinite(float(trim_raw))
        ):
            raise StudioDesignBridgeError(
                "invalid_request", f"invalid calibration offsets for {jname!r}"
            )
        if dir_raw not in (-1, 1):
            raise StudioDesignBridgeError(
                "invalid_request", f"calibration direction for {jname!r} must be 1 or -1"
            )
        direction: Literal[-1, 1] = -1 if dir_raw == -1 else 1
        out[jname.strip()] = JointCalibration(
            zero_offset_rad=float(zero_raw),
            direction=direction,
            trim_rad=float(trim_raw),
        )
    return out


def handle_library_designs_rpc(
    payload: Mapping[str, object],
    *,
    library_root: Path,
    schema_version: str = "1",
) -> dict[str, object]:
    """Dispatch ``POST /api/v1/library/designs`` RPC actions."""
    action = payload.get("action", "list")
    if not isinstance(action, str):
        raise StudioDesignBridgeError("invalid_request", "action must be a string")

    workspace_id = _parse_optional_workspace_id(payload.get("workspace_id"))

    if action == "list":
        visibility = _parse_optional_visibility(payload.get("visibility"))
        archetype = _parse_optional_archetype(payload.get("archetype"))
        return list_library_designs_document(
            library_root=library_root,
            workspace_id=workspace_id,
            visibility=visibility,
            archetype=archetype,
            schema_version=schema_version,
        )

    if action == "seed_starters":
        seed_verified_hiyelx_designs(library_root, overwrite=False)
        seed_verified_hub_twins(library_root, overwrite=False)
        listed = list_library_designs_document(
            library_root=library_root,
            workspace_id=workspace_id,
            schema_version=schema_version,
        )
        listed["action"] = "seed_starters"
        return listed

    if action == "detail":
        ref = payload.get("ref")
        if not isinstance(ref, str) or not ref.strip():
            raise StudioDesignBridgeError("invalid_request", "ref is required for detail")
        provider = LocalFsLibraryProvider(library_root)
        ctx = LibraryAccessContext(workspace_id=workspace_id)
        try:
            design = provider.resolve_design(ref.strip(), ctx)
        except LibraryAccessDeniedError as err:
            raise StudioDesignBridgeError("request_rejected", str(err)) from err
        except LibraryError as err:
            raise StudioDesignBridgeError("not_found", str(err)) from err
        if design is None:
            raise StudioDesignBridgeError("not_found", f"design {ref!r} not found")
        return {
            "schema_version": schema_version,
            "action": "detail",
            "design": build_design_detail_document(design),
        }

    if action == "init_so101":
        vis = _parse_optional_visibility(payload.get("visibility", "local")) or "local"
        if vis == "workspace" and workspace_id is None:
            raise StudioDesignBridgeError(
                "invalid_request", "workspace_id is required when visibility='workspace'"
            )
        if vis == "workspace" and workspace_id is not None:
            target_dir = (
                library_root / "designs" / "workspaces" / workspace_id / "so101-arm" / "1.0.0"
            )
        elif vis == "community":
            target_dir = (
                library_root / "designs" / "community" / "hiyelx" / "so101-arm" / "1.0.0"
            )
        else:
            target_dir = library_root / "designs" / vis / "so101-arm" / "1.0.0"
        design = write_so101_reference_design(
            target_dir,
            visibility=vis,
            owner_workspace_id=workspace_id if vis == "workspace" else None,
        )
        return {
            "schema_version": schema_version,
            "action": "init_so101",
            "design": build_design_detail_document(design),
        }

    if action == "fork":
        ref = payload.get("ref")
        if not isinstance(ref, str) or not ref.strip():
            raise StudioDesignBridgeError("invalid_request", "ref is required for fork")
        target_vis = (
            _parse_optional_visibility(payload.get("target_visibility", "local")) or "local"
        )
        target_ws = _parse_optional_workspace_id(
            payload.get("target_workspace_id", workspace_id)
        )
        if target_vis == "workspace" and target_ws is None:
            raise StudioDesignBridgeError(
                "invalid_request", "target_workspace_id is required when forking to workspace"
            )
        new_id_raw = payload.get("new_id")
        new_id: str | None = None
        if new_id_raw is not None and new_id_raw != "":
            if not isinstance(new_id_raw, str) or not new_id_raw.strip():
                raise StudioDesignBridgeError("invalid_request", "new_id must be a string")
            new_id = new_id_raw.strip().lower()
        provider = LocalFsLibraryProvider(library_root)
        ctx = LibraryAccessContext(workspace_id=workspace_id)
        try:
            forked = provider.fork_design(
                ref.strip(),
                ctx,
                target_visibility=target_vis,
                target_workspace_id=target_ws,
                new_id=new_id,
            )
        except LibraryAccessDeniedError as err:
            raise StudioDesignBridgeError("request_rejected", str(err)) from err
        except (LibraryError, ValueError) as err:
            raise StudioDesignBridgeError("invalid_request", str(err)) from err
        return {
            "schema_version": schema_version,
            "action": "fork",
            "design": build_design_detail_document(forked),
        }

    if action == "publish":
        ref = payload.get("ref")
        if not isinstance(ref, str) or not ref.strip():
            raise StudioDesignBridgeError("invalid_request", "ref is required for publish")
        raw_tvis = payload.get("target_visibility", "community")
        if raw_tvis not in ("workspace", "community"):
            raise StudioDesignBridgeError(
                "invalid_request", "publish target_visibility must be 'workspace' or 'community'"
            )
        pub_vis: Literal["workspace", "community"] = (
            "workspace" if raw_tvis == "workspace" else "community"
        )
        target_ws = _parse_optional_workspace_id(
            payload.get("target_workspace_id", workspace_id)
        )
        if pub_vis == "workspace" and target_ws is None:
            raise StudioDesignBridgeError(
                "invalid_request", "workspace_id is required when publishing to workspace"
            )
        run_smoke = bool(payload.get("run_forge_smoke", False))
        provider = LocalFsLibraryProvider(library_root)
        ctx = LibraryAccessContext(workspace_id=workspace_id)
        try:
            source = provider.resolve_design(ref.strip(), ctx)
        except LibraryAccessDeniedError as err:
            raise StudioDesignBridgeError("request_rejected", str(err)) from err
        if source is None:
            raise StudioDesignBridgeError("not_found", f"design {ref!r} not found")
        try:
            stored, entry_doc = provider.publish_design(
                source.root_dir,
                target_visibility=pub_vis,
                owner_workspace_id=target_ws if pub_vis == "workspace" else None,
                run_forge_smoke=run_smoke,
            )
        except (LibraryError, ValueError) as err:
            raise StudioDesignBridgeError("invalid_request", str(err)) from err
        return {
            "schema_version": schema_version,
            "action": "publish",
            "design": build_design_detail_document(stored),
            "registry_entry": entry_doc,
        }

    if action == "scaffold_config":
        ref = payload.get("ref")
        if not isinstance(ref, str) or not ref.strip():
            raise StudioDesignBridgeError("invalid_request", "ref is required for scaffold_config")
        raw_backend = payload.get("backend", "sim")
        if raw_backend not in ("sim", "hardware"):
            raise StudioDesignBridgeError("invalid_request", "backend must be 'sim' or 'hardware'")
        backend_mode: BackendMode = "hardware" if raw_backend == "hardware" else "sim"
        raw_phys = payload.get("physics_engine", "mujoco")
        if raw_phys not in ("kinematic", "mujoco", "pybullet"):
            raise StudioDesignBridgeError("invalid_request", "invalid physics_engine")
        phys_engine: PhysicsEngine = (
            "kinematic"
            if raw_phys == "kinematic"
            else "pybullet"
            if raw_phys == "pybullet"
            else "mujoco"
        )
        raw_model = payload.get("actuator_model")
        actuator_model = (
            raw_model.strip() if isinstance(raw_model, str) and raw_model.strip() else None
        )
        raw_robot_id = payload.get("robot_id")
        robot_id = (
            raw_robot_id.strip()
            if isinstance(raw_robot_id, str) and raw_robot_id.strip()
            else None
        )
        raw_robot_name = payload.get("robot_name")
        robot_name = (
            raw_robot_name.strip()
            if isinstance(raw_robot_name, str) and raw_robot_name.strip()
            else None
        )
        include_mounts = bool(payload.get("include_mounts", True))
        calibrations = _parse_calibrations(payload.get("calibrations"))

        provider = LocalFsLibraryProvider(library_root)
        ctx = LibraryAccessContext(workspace_id=workspace_id)
        try:
            design = provider.resolve_design(ref.strip(), ctx)
        except LibraryAccessDeniedError as err:
            raise StudioDesignBridgeError("request_rejected", str(err)) from err
        if design is None:
            raise StudioDesignBridgeError("not_found", f"design {ref!r} not found")

        config = generate_bound_robot_config(
            design,
            robot_id=robot_id,
            robot_name=robot_name,
            backend=backend_mode,
            physics_engine=phys_engine,
            actuator_model=actuator_model,
            include_mounts=include_mounts,
            calibrations=calibrations,
        )
        verification = verify_robot_design_binding(config, design)
        return {
            "schema_version": schema_version,
            "action": "scaffold_config",
            "design_ref": design.manifest.qualified_ref,
            "robot_yaml": dump_robot_config_v2_yaml(config),
            "verification": verification.to_dict(),
        }

    if action == "import_bundle":
        raw_filename = payload.get("filename")
        raw_b64 = payload.get("content_base64")
        if not isinstance(raw_filename, str) or not raw_filename.strip():
            raise StudioDesignBridgeError("invalid_request", "filename is required for import")
        if not isinstance(raw_b64, str) or not raw_b64.strip():
            raise StudioDesignBridgeError(
                "invalid_request", "content_base64 is required for import"
            )
        safe_name = Path(raw_filename.strip()).name
        suffix = Path(safe_name).suffix.lower()
        if suffix not in {".urdf", ".zip"}:
            raise StudioDesignBridgeError(
                "invalid_request", "only .urdf and .zip robot packages can be imported"
            )
        # Approximate base64 byte bound before decoding to stay memory-bounded
        if len(raw_b64) > ((MAX_IMPORT_BUNDLE_RAW_BYTES * 4) // 3) + 16:
            raise StudioDesignBridgeError(
                "request_too_large", "import bundle exceeds 16 MiB cap"
            )
        try:
            raw_bytes = base64.b64decode(raw_b64, validate=True)
        except (binascii.Error, ValueError) as err:
            raise StudioDesignBridgeError(
                "invalid_request", "content_base64 must be valid base64"
            ) from err
        if not raw_bytes:
            raise StudioDesignBridgeError("invalid_request", "import file is empty")
        if len(raw_bytes) > MAX_IMPORT_BUNDLE_RAW_BYTES:
            raise StudioDesignBridgeError(
                "request_too_large", "import bundle exceeds 16 MiB cap"
            )

        target_vis = (
            _parse_optional_visibility(payload.get("target_visibility", "workspace"))
            or "workspace"
        )
        if target_vis == "community":
            raise StudioDesignBridgeError(
                "invalid_request",
                "direct import targets 'local' or 'workspace'; publish to community separately",
            )
        target_ws = _parse_optional_workspace_id(
            payload.get("target_workspace_id", workspace_id)
        )
        if target_vis == "workspace" and target_ws is None:
            raise StudioDesignBridgeError(
                "invalid_request", "workspace_id is required when importing to workspace"
            )

        raw_design_id = payload.get("design_id")
        design_id = (
            raw_design_id.strip()
            if isinstance(raw_design_id, str) and raw_design_id.strip()
            else None
        )
        raw_name = payload.get("name")
        friendly_name = (
            raw_name.strip() if isinstance(raw_name, str) and raw_name.strip() else None
        )
        overwrite = bool(payload.get("overwrite", True))

        provider = LocalFsLibraryProvider(library_root)
        with tempfile.TemporaryDirectory(prefix="hiyelx-studio-import-") as tmp_str:
            tmp_dir = Path(tmp_str)
            upload_path = tmp_dir / f"upload{suffix}"
            upload_path.write_bytes(raw_bytes)
            staged_dir = tmp_dir / "staged_design"
            try:
                imported = import_urdf_design(
                    upload_path,
                    staged_dir,
                    design_id=design_id,
                    name=friendly_name,
                    visibility=target_vis,
                    owner_workspace_id=target_ws if target_vis == "workspace" else None,
                    author=target_ws or "local",
                    overwrite=True,
                )
                validation = validate_robot_design(imported.root_dir, run_forge_smoke=False)
                if not validation.valid:
                    raise StudioDesignBridgeError(
                        "invalid_request",
                        "; ".join(validation.errors) or "imported design failed validation",
                    )
                stored = provider.save_design(
                    imported.root_dir,
                    visibility=target_vis,
                    owner_workspace_id=target_ws if target_vis == "workspace" else None,
                    overwrite=overwrite,
                )
            except StudioDesignBridgeError:
                raise
            except (
                DesignPackageError,
                LibraryError,
                URDFParseError,
                ET.ParseError,
                zipfile.BadZipFile,
                UnicodeDecodeError,
                ValueError,
            ) as err:
                raise StudioDesignBridgeError("invalid_request", str(err)) from err

        return {
            "schema_version": schema_version,
            "action": "import_bundle",
            "design": build_design_detail_document(stored),
            "warnings": list(validation.warnings),
        }

    raise StudioDesignBridgeError("invalid_request", f"unsupported library action {action!r}")


def resolve_library_mesh_asset(
    target_path: str,
    *,
    library_root: Path,
) -> tuple[bytes, str]:
    """Resolve and read a visual 3D mesh file strictly confined within ``library_root``.

    Supported route shapes:
    - ``/api/v1/library/mesh/local/<design_id>/<version>/<rel_path>``
    - ``/api/v1/library/mesh/community/<design_id>/<version>/<rel_path>``
    - ``/api/v1/library/mesh/workspace/<workspace_id>/<design_id>/<version>/<rel_path>``
    """
    prefix = "/api/v1/library/mesh/"
    if not target_path.startswith(prefix):
        raise StudioDesignBridgeError("not_found", "unknown mesh route")

    rest = target_path[len(prefix) :]
    if not rest or "\\" in rest or "%" in rest or "\x00" in rest or not rest.isascii():
        raise StudioDesignBridgeError("invalid_request", "unsafe mesh path")

    pure = PurePosixPath(rest)
    parts = pure.parts
    if any(part in {"", ".", ".."} for part in parts):
        raise StudioDesignBridgeError("invalid_request", "path traversal is forbidden")

    scope = parts[0]
    designs_root = (library_root / "designs").resolve()
    if scope == "local":
        if len(parts) < 4:
            raise StudioDesignBridgeError("invalid_request", "incomplete mesh path")
        design_id, version = parts[1], parts[2]
        rel_parts = parts[3:]
        if (
            _SLUG_SEGMENT_RE.fullmatch(design_id) is None
            or _SLUG_SEGMENT_RE.fullmatch(version) is None
        ):
            raise StudioDesignBridgeError("invalid_request", "invalid design id or version")
        design_dir = (designs_root / "local" / design_id / version).resolve()
    elif scope == "community":
        # Supports canonical /community/<publisher>/<design_id>/<version>/<rel_path>
        # AND legacy /community/<design_id>/<version>/<rel_path>.
        if len(parts) >= 5 and _SLUG_SEGMENT_RE.fullmatch(parts[1]) is not None:
            pub, design_id, version = parts[1], parts[2], parts[3]
            if (
                _SLUG_SEGMENT_RE.fullmatch(design_id) is not None
                and _SLUG_SEGMENT_RE.fullmatch(version) is not None
            ):
                candidate_pub_dir = (
                    designs_root / "community" / pub / design_id / version
                ).resolve()
                if candidate_pub_dir.is_dir():
                    design_dir = candidate_pub_dir
                    rel_parts = parts[4:]
                else:
                    if len(parts) < 4:
                        raise StudioDesignBridgeError("invalid_request", "incomplete mesh path")
                    design_id, version = parts[1], parts[2]
                    rel_parts = parts[3:]
                    design_dir = (designs_root / "community" / design_id / version).resolve()
            else:
                raise StudioDesignBridgeError("invalid_request", "invalid design id or version")
        elif len(parts) >= 4:
            design_id, version = parts[1], parts[2]
            rel_parts = parts[3:]
            if (
                _SLUG_SEGMENT_RE.fullmatch(design_id) is None
                or _SLUG_SEGMENT_RE.fullmatch(version) is None
            ):
                raise StudioDesignBridgeError("invalid_request", "invalid design id or version")
            design_dir = (designs_root / "community" / design_id / version).resolve()
        else:
            raise StudioDesignBridgeError("invalid_request", "incomplete community mesh path")
    elif scope == "workspace":
        if len(parts) < 5:
            raise StudioDesignBridgeError("invalid_request", "incomplete workspace mesh path")
        ws_id, design_id, version = parts[1], parts[2], parts[3]
        rel_parts = parts[4:]
        if (
            _SLUG_SEGMENT_RE.fullmatch(ws_id) is None
            or _SLUG_SEGMENT_RE.fullmatch(design_id) is None
            or _SLUG_SEGMENT_RE.fullmatch(version) is None
        ):
            raise StudioDesignBridgeError("invalid_request", "invalid workspace or design segment")
        design_dir = (designs_root / "workspaces" / ws_id / design_id / version).resolve()
    else:
        raise StudioDesignBridgeError("not_found", "unknown library visibility scope")

    if designs_root not in design_dir.parents:
        raise StudioDesignBridgeError("invalid_request", "mesh path escapes library root")

    candidate = (design_dir / PurePosixPath(*rel_parts)).resolve()
    if design_dir not in candidate.parents or not candidate.is_file():
        raise StudioDesignBridgeError("not_found", "visual mesh asset not found")

    content_type = _MESH_CONTENT_TYPES.get(candidate.suffix.lower())
    if content_type is None:
        raise StudioDesignBridgeError("invalid_request", "unsupported mesh content type")

    size_bytes = candidate.stat().st_size
    if size_bytes > MAX_MESH_RESPONSE_BYTES:
        raise StudioDesignBridgeError("request_too_large", "mesh asset exceeds 10 MiB cap")

    return candidate.read_bytes(), content_type
