"""Loader, SHA-256 digester, binding checker, and fail-closed validator for Robot Designs."""

from __future__ import annotations

import hashlib
from dataclasses import dataclass
from math import isfinite
from pathlib import Path, PurePosixPath
from typing import cast

import yaml
from pydantic import ValidationError

from hiyelx.config.v2.models import (
    ComponentBinding,
    ComponentDefinition,
    RobotConfig,
    RobotMetadata,
)
from hiyelx.core.types import ComponentCategory
from hiyelx.design.models import RobotDesignManifest
from hiyelx.design.physics_profile import (
    PhysicsProfile,
    PhysicsProfileError,
    load_physics_profile,
)
from hiyelx.design.urdf_tree import UrdfTree
from hiyelx.kinematics.types import URDFParseError
from hiyelx.kinematics.urdf import KinematicChain
from hiyelx.resources import ResourceIdentity

MAX_TOTAL_MESH_BYTES = 25 * 1024 * 1024  # 25 MiB deterministic bundle cap
ALLOWED_MESH_SUFFIXES = frozenset({".stl", ".glb", ".gltf", ".obj", ".dae"})


class DesignPackageError(Exception):
    """Raised when a HIYELX robot design package cannot be loaded or validated."""


@dataclass(frozen=True, slots=True)
class LoadedRobotDesign:
    """Validated, immutable in-memory view of one file-backed Robot Design package."""

    root_dir: Path
    manifest: RobotDesignManifest
    tree: UrdfTree
    sha256_digest: str
    visual_mesh_files: tuple[str, ...]
    physics_profile: PhysicsProfile | None = None

    def extract_group_chain(self, group_name: str | None = None) -> KinematicChain:
        """Extract one ``KinematicChain`` for ``HIYELXSolver`` / ``HIYELXForgeBackend``."""
        groups = self.manifest.kinematic_groups
        if group_name is not None:
            if group_name not in groups:
                raise DesignPackageError(
                    f"design {self.manifest.id!r} has no kinematic group {group_name!r}"
                )
            spec = groups[group_name]
            return self.tree.extract_kinematic_chain(
                spec.joints,
                chain_name=f"{self.manifest.id}:{group_name}",
                end_effector_link=spec.end_effector_link,
            )

        # Pick first manipulator group, else first declared group, else all revolute/continuous
        for gname, spec in groups.items():
            if spec.role == "manipulator":
                return self.tree.extract_kinematic_chain(
                    spec.joints,
                    chain_name=f"{self.manifest.id}:{gname}",
                    end_effector_link=spec.end_effector_link,
                )
        if groups:
            first_name, first_spec = next(iter(groups.items()))
            return self.tree.extract_kinematic_chain(
                first_spec.joints,
                chain_name=f"{self.manifest.id}:{first_name}",
                end_effector_link=first_spec.end_effector_link,
            )
        actuated = [
            j.name for j in self.tree.actuated_joints if j.joint_type in {"revolute", "continuous"}
        ]
        return self.tree.extract_kinematic_chain(actuated, chain_name=self.manifest.id)

    def to_summary_dict(self) -> dict[str, object]:
        return {
            "ref": self.manifest.qualified_ref,
            "id": self.manifest.id,
            "name": self.manifest.name,
            "version": self.manifest.version,
            "archetype": self.manifest.archetype,
            "visibility": self.manifest.visibility,
            "owner_workspace_id": self.manifest.owner_workspace_id,
            "author": self.manifest.author,
            "publisher": self.manifest.publisher_slug,
            "tags": list(self.manifest.tags),
            "license": self.manifest.license,
            "sha256": self.sha256_digest,
            "root_link": self.tree.root_link,
            "link_count": len(self.tree.links),
            "joint_count": len(self.tree.joints),
            "actuated_joint_count": len(self.tree.actuated_joints),
            "kinematic_groups": {
                name: list(spec.joints) for name, spec in self.manifest.kinematic_groups.items()
            },
            "mounts": [m.name for m in self.manifest.mounts],
            "visual_mesh_count": len(self.visual_mesh_files),
            "collision_override_count": len(self.manifest.collision_overrides),
            "has_physics_profile": self.physics_profile is not None,
        }


@dataclass(frozen=True, slots=True)
class DesignValidationReport:
    """Fail-closed validation summary for a HIYELX Robot Design package."""

    design_dir: str
    valid: bool
    design_id: str | None
    qualified_ref: str | None
    sha256: str | None
    forge_smoke_passed: bool | None
    errors: tuple[str, ...]
    warnings: tuple[str, ...]

    def to_dict(self) -> dict[str, object]:
        return {
            "design_dir": self.design_dir,
            "valid": self.valid,
            "design_id": self.design_id,
            "qualified_ref": self.qualified_ref,
            "sha256": self.sha256,
            "forge_smoke_passed": self.forge_smoke_passed,
            "errors": list(self.errors),
            "warnings": list(self.warnings),
        }


def compute_directory_sha256(root_dir: Path) -> str:
    """Compute a deterministic SHA-256 digest over all regular files in a package directory."""
    resolved = root_dir.resolve()
    hasher = hashlib.sha256()
    files = sorted(
        (p for p in resolved.rglob("*") if p.is_file() and not p.name.startswith(".")),
        key=lambda p: p.relative_to(resolved).as_posix(),
    )
    for file_path in files:
        rel = file_path.relative_to(resolved).as_posix()
        hasher.update(rel.encode("utf-8"))
        hasher.update(b"\0")
        hasher.update(file_path.read_bytes())
        hasher.update(b"\0")
    return hasher.hexdigest()


def _safe_resolve_under(root: Path, rel_posix: str, label: str) -> Path:
    if "\\" in rel_posix or rel_posix.startswith("/"):
        raise DesignPackageError(f"{label} {rel_posix!r} must be a relative POSIX path")
    pure = PurePosixPath(rel_posix)
    if pure.is_absolute() or any(part in {"", ".", ".."} for part in pure.parts):
        raise DesignPackageError(f"{label} {rel_posix!r} contains unsafe path traversal")
    resolved_root = root.resolve()
    candidate = (resolved_root / rel_posix).resolve()
    if resolved_root not in candidate.parents and candidate != resolved_root:
        raise DesignPackageError(f"{label} {rel_posix!r} escapes package root")
    return candidate


def load_robot_design(design_dir: str | Path) -> LoadedRobotDesign:
    """Load and cross-validate ``design.yaml`` + ``model.urdf`` from disk."""
    root = Path(design_dir).resolve()
    manifest_path = root / "design.yaml"
    if not manifest_path.is_file():
        raise DesignPackageError(f"missing design.yaml in {root}")

    try:
        raw_obj: object = yaml.safe_load(manifest_path.read_text(encoding="utf-8"))
    except (OSError, yaml.YAMLError) as err:
        raise DesignPackageError(f"failed to parse design.yaml: {err}") from err
    if not isinstance(raw_obj, dict):
        raise DesignPackageError("design.yaml root must be a YAML mapping")

    try:
        manifest = RobotDesignManifest.model_validate(raw_obj)
    except ValidationError as err:
        raise DesignPackageError(f"invalid design.yaml: {err}") from err

    urdf_path = _safe_resolve_under(root, manifest.urdf, "design.urdf")
    if not urdf_path.is_file():
        raise DesignPackageError(f"URDF file {manifest.urdf!r} not found in {root}")

    try:
        tree = UrdfTree.from_urdf_file(urdf_path)
    except URDFParseError as err:
        raise DesignPackageError(f"invalid URDF {manifest.urdf!r}: {err}") from err

    link_set = set(tree.link_names)
    joint_set = {j.name for j in tree.joints}

    for gname, gspec in manifest.kinematic_groups.items():
        for jname in gspec.joints:
            if jname not in joint_set:
                raise DesignPackageError(
                    f"kinematic_group {gname!r} references unknown URDF joint {jname!r}"
                )
        if gspec.end_effector_link is not None and gspec.end_effector_link not in link_set:
            raise DesignPackageError(
                f"kinematic_group {gname!r} references unknown link {gspec.end_effector_link!r}"
            )

    for mount in manifest.mounts:
        if mount.parent_link not in link_set:
            raise DesignPackageError(
                f"mount {mount.name!r} references unknown URDF link {mount.parent_link!r}"
            )

    for ov_link in manifest.collision_overrides:
        if ov_link not in link_set:
            raise DesignPackageError(
                f"collision_override references unknown URDF link {ov_link!r}"
            )

    mesh_files: list[str] = []
    total_mesh_bytes = 0
    for link in tree.links:
        for mesh_rel in link.visual_mesh_paths:
            mesh_path = _safe_resolve_under(root, mesh_rel, f"link {link.name!r} mesh")
            if not mesh_path.is_file():
                raise DesignPackageError(
                    f"visual mesh {mesh_rel!r} referenced by link {link.name!r} does not exist"
                )
            if mesh_path.suffix.lower() not in ALLOWED_MESH_SUFFIXES:
                raise DesignPackageError(f"unsupported mesh format {mesh_path.suffix!r}")
            total_mesh_bytes += mesh_path.stat().st_size
            if mesh_rel not in mesh_files:
                mesh_files.append(mesh_rel)

    if total_mesh_bytes > MAX_TOTAL_MESH_BYTES:
        raise DesignPackageError(
            f"total visual mesh size ({total_mesh_bytes} bytes) exceeds "
            f"cap of {MAX_TOTAL_MESH_BYTES} bytes"
        )

    loaded_profile: PhysicsProfile | None = None
    if manifest.physics_profile is not None:
        profile_path = _safe_resolve_under(
            root, manifest.physics_profile, "design.physics_profile"
        )
        if not profile_path.is_file():
            raise DesignPackageError(
                f"physics_profile file {manifest.physics_profile!r} not found in {root}"
            )
        try:
            loaded_profile = load_physics_profile(profile_path)
        except PhysicsProfileError as err:
            raise DesignPackageError(
                f"invalid physics_profile {manifest.physics_profile!r}: {err}"
            ) from err
        for p_joint in loaded_profile.joints:
            if p_joint not in joint_set:
                raise DesignPackageError(
                    f"physics_profile references unknown URDF joint {p_joint!r}"
                )

    digest = compute_directory_sha256(root)
    return LoadedRobotDesign(
        root_dir=root,
        manifest=manifest,
        tree=tree,
        sha256_digest=digest,
        visual_mesh_files=tuple(sorted(mesh_files)),
        physics_profile=loaded_profile,
    )


def validate_bindings_against_design(
    config: RobotConfig,
    design: LoadedRobotDesign,
) -> tuple[str, ...]:
    """Validate that every ``component.bind_to`` in ``hiyelx.yaml`` exists in the design."""
    joint_names = {j.name for j in design.tree.joints}
    mount_names = {m.name for m in design.manifest.mounts}
    errors: list[str] = []
    used_joints: set[str] = set()

    for comp in config.components:
        binding = comp.bind_to
        if binding is None:
            continue
        if binding.joint is not None:
            if binding.joint not in joint_names:
                errors.append(
                    f"component {comp.id.value!r} binds to unknown URDF joint {binding.joint!r}"
                )
            elif binding.joint in used_joints:
                errors.append(
                    f"multiple components bind to the same URDF joint {binding.joint!r}"
                )
            else:
                used_joints.add(binding.joint)
        elif binding.mount is not None and binding.mount not in mount_names:
            errors.append(
                f"component {comp.id.value!r} binds to unknown design mount {binding.mount!r}"
            )
    return tuple(errors)


def validate_robot_design(
    design_dir: str | Path,
    *,
    run_forge_smoke: bool = False,
) -> DesignValidationReport:
    """Run fail-closed validation (plus optional 20-step Forge MuJoCo smoke check)."""
    root = Path(design_dir).resolve()
    errors: list[str] = []
    warnings: list[str] = []
    try:
        loaded = load_robot_design(root)
    except DesignPackageError as err:
        return DesignValidationReport(
            design_dir=str(root),
            valid=False,
            design_id=None,
            qualified_ref=None,
            sha256=None,
            forge_smoke_passed=None,
            errors=(str(err),),
            warnings=(),
        )

    # Guard against concave raw mesh collisions without convex primitive overrides
    for link in loaded.tree.links:
        if link.has_mesh_collision and link.name not in loaded.manifest.collision_overrides:
            errors.append(
                f"link {link.name!r} uses raw mesh <collision> without a convex "
                "primitive collision_override in design.yaml (unsafe for MuJoCo contact stability)"
            )

    if not loaded.manifest.kinematic_groups and loaded.tree.actuated_joints:
        warnings.append("design.yaml declares no kinematic_groups; auto-detected fallback used")

    forge_passed: bool | None = None
    if run_forge_smoke:
        from hiyelx.simulation.adapters import is_mujoco_available

        if not is_mujoco_available():
            errors.append("forge smoke test requested but optional hiyelx[mujoco] is not installed")
            forge_passed = False
        else:
            forge_err = _run_forge_20_step_smoke(loaded)
            if forge_err is not None:
                errors.append(forge_err)
                forge_passed = False
            else:
                forge_passed = True

    return DesignValidationReport(
        design_dir=str(root),
        valid=len(errors) == 0,
        design_id=loaded.manifest.id,
        qualified_ref=loaded.manifest.qualified_ref,
        sha256=loaded.sha256_digest,
        forge_smoke_passed=forge_passed,
        errors=tuple(errors),
        warnings=tuple(warnings),
    )


def _run_forge_20_step_smoke(design: LoadedRobotDesign) -> str | None:
    """Step the entire branching RobotDesign for 20 ticks in real MuJoCo physics."""
    from hiyelx.simulation.backend import SimulationCommand
    from hiyelx.simulation.forge.backend import HIYELXForgeBackend

    actuated = design.tree.actuated_joints
    if not actuated:
        return "design has no actuated URDF joints for Forge smoke test"

    comps = [
        ComponentDefinition(
            id=ResourceIdentity(j.name),
            category=ComponentCategory.ACTUATOR,
            model="sim.servo",
            bind_to=ComponentBinding(joint=j.name),
            settings={
                "min_angle_deg": -180.0,
                "max_angle_deg": 180.0,
                "max_torque_nm": max(0.5, j.max_effort),
            },
        )
        for j in actuated
    ]
    cfg = RobotConfig(
        backend="sim",
        physics_engine="mujoco",
        robot=RobotMetadata(
            id=design.manifest.id,
            name=design.manifest.name,
            version=design.manifest.version,
            design_ref=design.manifest.qualified_ref,
        ),
        components=comps,
    )
    try:
        backend = HIYELXForgeBackend(cfg, design=design)
        defaults = {
            j.name: (0.0 if j.lower <= 0.0 <= j.upper else 0.5 * (j.lower + j.upper))
            for j in actuated
        }
        backend.set_joint_positions_direct(defaults)
        backend.write_command(SimulationCommand(joint_targets_rad=defaults))
        for _ in range(20):
            st = backend.step(0.02)
            for j in st.joints:
                if not (isfinite(j.position_rad) and isfinite(j.velocity_rad_s)):
                    return f"Forge smoke produced non-finite state on joint {j.name!r}"
            if st.safe_stopped:
                return f"Forge smoke unexpectedly triggered safe_stop: {st.last_fault_reason}"
    except Exception as err:
        return f"Forge 20-step smoke test failed: {err}"
    return None


def dump_manifest_yaml(manifest: RobotDesignManifest) -> str:
    """Serialize ``RobotDesignManifest`` deterministically to clean YAML."""
    data = cast(dict[str, object], manifest.model_dump(mode="json", exclude_none=True))
    return yaml.safe_dump(data, sort_keys=False, allow_unicode=False)
