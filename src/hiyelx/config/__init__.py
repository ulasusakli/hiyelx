"""Versioned local configuration loading and validation.

Schema version ``"1"`` defines a document with a ``resources`` list.
Schema version ``"2"`` defines a robot system document (``robot.yaml``) with
metadata, runtime settings, and typed components.
"""

from hiyelx.config.errors import (
    ConfigurationError,
    ConfigurationLoadError,
    ConfigurationValidationError,
    UnsupportedSchemaVersionError,
)
from hiyelx.config.loader import load_config
from hiyelx.config.models import (
    SUPPORTED_SCHEMA_VERSION,
    ResourceDefinition,
    RuntimeConfig,
)
from hiyelx.config.v2 import (
    SUPPORTED_ROBOT_SCHEMA_VERSION,
    ComponentDefinition,
    RobotConfig,
    RobotMetadata,
    RuntimeSettings,
    load_robot_config,
    load_robot_config_from_str,
)
from hiyelx.config.v3 import (
    MAX_LOCATION_DEPTH,
    SUPPORTED_MACHINE_SCHEMA_VERSION,
    DeploymentPolicy,
    FragmentAttachment,
    FragmentDocument,
    JobDefinition,
    MachineConfigV3,
    MaintenanceWindow,
    ModuleDefinition,
    PartDefinition,
    PartRole,
    PartRuntimeSettings,
    RemoteAccessMode,
    ServiceDefinition,
    TopologySpec,
    TriggerDefinition,
    ZeroTouchProvisioningSpec,
    compile_part_to_robot_config,
    load_machine_config_v3,
    load_machine_config_v3_from_str,
)

__all__ = [
    "MAX_LOCATION_DEPTH",
    "SUPPORTED_MACHINE_SCHEMA_VERSION",
    "SUPPORTED_ROBOT_SCHEMA_VERSION",
    "SUPPORTED_SCHEMA_VERSION",
    "ComponentDefinition",
    "ConfigurationError",
    "ConfigurationLoadError",
    "ConfigurationValidationError",
    "DeploymentPolicy",
    "FragmentAttachment",
    "FragmentDocument",
    "JobDefinition",
    "MachineConfigV3",
    "MaintenanceWindow",
    "ModuleDefinition",
    "PartDefinition",
    "PartRole",
    "PartRuntimeSettings",
    "RemoteAccessMode",
    "ResourceDefinition",
    "RobotConfig",
    "RobotMetadata",
    "RuntimeConfig",
    "RuntimeSettings",
    "ServiceDefinition",
    "TopologySpec",
    "TriggerDefinition",
    "UnsupportedSchemaVersionError",
    "ZeroTouchProvisioningSpec",
    "compile_part_to_robot_config",
    "load_config",
    "load_machine_config_v3",
    "load_machine_config_v3_from_str",
    "load_robot_config",
    "load_robot_config_from_str",
]
