"""HIYELX Robot Design (Single-Source URDF + ``design.yaml``) package."""

from __future__ import annotations

from hiyelx.design.binding import (
    BindingVerificationReport,
    dump_robot_config_v2_yaml,
    generate_bound_robot_config,
    verify_robot_design_binding,
)
from hiyelx.design.importer import import_urdf_design
from hiyelx.design.models import (
    SUPPORTED_DESIGN_SCHEMA_VERSION,
    AssetVisibility,
    CollisionPrimitiveOverride,
    CollisionPrimitiveShape,
    DesignArchetype,
    KinematicGroupSpec,
    MountFrameSpec,
    RobotDesignManifest,
)
from hiyelx.design.package import (
    ALLOWED_MESH_SUFFIXES,
    MAX_TOTAL_MESH_BYTES,
    DesignPackageError,
    DesignValidationReport,
    LoadedRobotDesign,
    compute_directory_sha256,
    dump_manifest_yaml,
    load_robot_design,
    validate_bindings_against_design,
    validate_robot_design,
)
from hiyelx.design.presets import (
    BIMANUAL_STARTER_URDF_XML,
    SO101_URDF_XML,
    write_bimanual_starter_design,
    write_so101_reference_design,
)
from hiyelx.design.urdf_tree import (
    UrdfGeometry,
    UrdfGeometryKind,
    UrdfInertial,
    UrdfJoint,
    UrdfJointType,
    UrdfLink,
    UrdfTree,
)

__all__ = [
    "ALLOWED_MESH_SUFFIXES",
    "BIMANUAL_STARTER_URDF_XML",
    "MAX_TOTAL_MESH_BYTES",
    "SO101_URDF_XML",
    "SUPPORTED_DESIGN_SCHEMA_VERSION",
    "AssetVisibility",
    "BindingVerificationReport",
    "CollisionPrimitiveOverride",
    "CollisionPrimitiveShape",
    "DesignArchetype",
    "DesignPackageError",
    "DesignValidationReport",
    "KinematicGroupSpec",
    "LoadedRobotDesign",
    "MountFrameSpec",
    "RobotDesignManifest",
    "UrdfGeometry",
    "UrdfGeometryKind",
    "UrdfInertial",
    "UrdfJoint",
    "UrdfJointType",
    "UrdfLink",
    "UrdfTree",
    "compute_directory_sha256",
    "dump_manifest_yaml",
    "dump_robot_config_v2_yaml",
    "generate_bound_robot_config",
    "import_urdf_design",
    "load_robot_design",
    "validate_bindings_against_design",
    "validate_robot_design",
    "verify_robot_design_binding",
    "write_bimanual_starter_design",
    "write_so101_reference_design",
]
