"""HIYELX Forge — Local-first MuJoCo rigid-body physics isolated behind the HIYELX HAL."""

from hiyelx.simulation.forge.backend import HIYELXForgeBackend, get_forge_kernel_info
from hiyelx.simulation.forge.dataset import (
    EpisodeOutcomeLabel,
    SyntheticDatasetBundle,
    SyntheticEpisodeFrame,
    SyntheticEpisodeRecord,
    generate_synthetic_episodes,
)
from hiyelx.simulation.forge.mjcf_compiler import (
    CompiledForgeConveyor,
    CompiledForgeJoint,
    CompiledForgeScene,
    CompiledForgeSensor,
    compile_design_to_mjcf,
    compile_robot_to_mjcf,
)
from hiyelx.simulation.forge.session import (
    ForgeSessionError,
    ForgeSessionManager,
    build_simulation_capabilities_document,
    serialize_simulation_state,
)
from hiyelx.simulation.forge.verifier import (
    DomainRandomizationSpec,
    DomainRandomizationSummary,
    ForgeVerificationReport,
    run_domain_randomization_suite,
    verify_trajectory_in_forge,
)

__all__ = [
    "CompiledForgeConveyor",
    "CompiledForgeJoint",
    "CompiledForgeScene",
    "CompiledForgeSensor",
    "DomainRandomizationSpec",
    "DomainRandomizationSummary",
    "EpisodeOutcomeLabel",
    "ForgeSessionError",
    "ForgeSessionManager",
    "ForgeVerificationReport",
    "HIYELXForgeBackend",
    "SyntheticDatasetBundle",
    "SyntheticEpisodeFrame",
    "SyntheticEpisodeRecord",
    "build_simulation_capabilities_document",
    "compile_design_to_mjcf",
    "compile_robot_to_mjcf",
    "generate_synthetic_episodes",
    "get_forge_kernel_info",
    "run_domain_randomization_suite",
    "serialize_simulation_state",
    "verify_trajectory_in_forge",
]
