"""Single-command target resolver and runner for ``hiyelx run <target>``.

Supports local configuration files (v1 ``RuntimeConfig``, v2 ``robot.yaml``, v3
``hiyelx.yaml``), local ``RobotDesign`` directories, curated short aliases
(e.g. ``so-101``, ``discobolus-a6``), and scoped HIYELX Hub references
(e.g. ``community/hiyelx/kouros-s5@1.0.0``) with 100% offline execution.
"""

from __future__ import annotations

import asyncio
import importlib.util
from dataclasses import dataclass
from math import isfinite
from pathlib import Path
from typing import Literal

from hiyelx.components.mock import register_mock_components
from hiyelx.config import ConfigurationError, RuntimeConfig, load_config
from hiyelx.config.v2 import PhysicsEngine, RobotConfig, load_robot_config
from hiyelx.config.v3 import compile_part_to_robot_config, load_machine_config_v3
from hiyelx.core import ComponentRegistry
from hiyelx.design import (
    DesignPackageError,
    LoadedRobotDesign,
    generate_bound_robot_config,
    load_robot_design,
    seed_verified_hiyelx_designs,
    seed_verified_hub_twins,
)
from hiyelx.library import (
    LibraryAccessContext,
    LibraryError,
    LocalFsLibraryProvider,
    default_local_library_root,
)
from hiyelx.models import ModelRegistry
from hiyelx.presets.sim import register_sim_presets
from hiyelx.runtime import RuntimeManager
from hiyelx.simulation import register_simulated_motor

RunPhysicsOption = Literal["auto", "kinematic", "mujoco"]
RunSourceKind = Literal["config_v1", "config_v2", "config_v3", "design_dir", "hub_ref"]

CURATED_RUN_ALIASES: dict[str, str] = {
    "discobolus-a6": "community/hiyelx/discobolus-a6@1.0.0",
    "kouros-s5": "community/hiyelx/kouros-s5@1.0.0",
    "so-101": "community/lerobot/so-101@2.0.0",
    "so101": "community/lerobot/so-101@2.0.0",
    "ur5e": "community/universal-robots/ur5e@2.0.0",
    "ur-5e": "community/universal-robots/ur5e@2.0.0",
    "laocoon-b8": "community/hiyelx/laocoon-b8@1.0.0",
    "lagari-r2": "community/hiyelx/lagari-r2@1.0.0",
    "hera-m6": "community/hiyelx/hera-m6@1.0.0",
}

_CONFIG_EXTENSIONS = frozenset({".yaml", ".yml", ".json"})


class RunTargetError(Exception):
    """Raised when ``hiyelx run`` cannot resolve or validate a requested target."""


@dataclass(frozen=True, slots=True)
class ResolvedRunTarget:
    """Validated runtime target ready for local execution or dry-run inspection."""

    target_input: str
    source_kind: RunSourceKind
    resolved_ref: str
    physics_engine: str
    robot_id: str
    robot_name: str
    config: RuntimeConfig | RobotConfig
    design: LoadedRobotDesign | None = None


@dataclass(frozen=True, slots=True)
class RunExecutionReport:
    """Structured result emitted by ``execute_run_target``."""

    ok: bool
    source_kind: RunSourceKind
    resolved_ref: str
    robot_id: str
    robot_name: str
    physics_engine: str
    components: tuple[str, ...]
    duration_s: float
    dry_run: bool
    startup_succeeded: bool
    shutdown_succeeded: bool

    def to_dict(self) -> dict[str, object]:
        return {
            "components": list(self.components),
            "dry_run": self.dry_run,
            "duration_s": self.duration_s,
            "ok": self.ok,
            "physics_engine": self.physics_engine,
            "resolved_ref": self.resolved_ref,
            "robot_id": self.robot_id,
            "robot_name": self.robot_name,
            "shutdown_succeeded": self.shutdown_succeeded,
            "source_kind": self.source_kind,
            "startup_succeeded": self.startup_succeeded,
        }


def _looks_like_filesystem_path(raw: str) -> bool:
    if raw.startswith(("./", "../", "/", "~/")):
        return True
    if "\\" in raw:
        return True
    suffix = Path(raw).suffix.lower()
    return suffix in _CONFIG_EXTENSIONS


def _is_forge_available(override: bool | None) -> bool:
    if override is not None:
        return override
    return importlib.util.find_spec("mujoco") is not None


def _select_physics_for_design(
    physics: RunPhysicsOption,
    *,
    forge_available: bool,
) -> PhysicsEngine:
    if physics == "mujoco":
        if not forge_available:
            raise RunTargetError(
                "HIYELX Forge (mujoco) is not installed; install with "
                "`uv add 'hiyelx[mujoco]'` or pass `--physics kinematic`"
            )
        return "mujoco"
    if physics == "kinematic":
        return "kinematic"
    return "mujoco" if forge_available else "kinematic"


def _apply_physics_override(
    config: RobotConfig,
    physics: RunPhysicsOption,
    *,
    forge_available: bool,
) -> RobotConfig:
    if physics == "auto":
        return config
    selected = _select_physics_for_design(physics, forge_available=forge_available)
    if config.physics_engine == selected:
        return config
    return config.model_copy(update={"physics_engine": selected})


def _load_config_file_target(
    file_path: Path,
    *,
    target_input: str,
    physics: RunPhysicsOption,
    forge_available: bool,
) -> ResolvedRunTarget:
    try:
        v2_cfg = load_robot_config(file_path)
    except ConfigurationError:
        v2_cfg = None
    if v2_cfg is not None:
        final_cfg = _apply_physics_override(v2_cfg, physics, forge_available=forge_available)
        return ResolvedRunTarget(
            target_input=target_input,
            source_kind="config_v2",
            resolved_ref=str(file_path.resolve()),
            physics_engine=final_cfg.physics_engine,
            robot_id=final_cfg.robot.id,
            robot_name=final_cfg.robot.name,
            config=final_cfg,
            design=None,
        )

    try:
        v3_cfg = load_machine_config_v3(file_path)
    except ConfigurationError:
        v3_cfg = None
    if v3_cfg is not None:
        try:
            compiled = compile_part_to_robot_config(v3_cfg)
        except (KeyError, ValueError) as error:
            raise RunTargetError(f"failed to compile v3 machine config: {error}") from error
        final_cfg = _apply_physics_override(compiled, physics, forge_available=forge_available)
        return ResolvedRunTarget(
            target_input=target_input,
            source_kind="config_v3",
            resolved_ref=str(file_path.resolve()),
            physics_engine=final_cfg.physics_engine,
            robot_id=final_cfg.robot.id,
            robot_name=final_cfg.robot.name,
            config=final_cfg,
            design=None,
        )

    try:
        v1_cfg = load_config(file_path)
    except ConfigurationError as error:
        raise RunTargetError("configuration is invalid") from error

    return ResolvedRunTarget(
        target_input=target_input,
        source_kind="config_v1",
        resolved_ref=str(file_path.resolve()),
        physics_engine="kinematic",
        robot_id=file_path.stem,
        robot_name=file_path.stem,
        config=v1_cfg,
        design=None,
    )


def _resolve_hub_design(
    raw_ref: str,
    *,
    library_root: Path | None,
    workspace_id: str | None,
) -> LoadedRobotDesign:
    normalized = CURATED_RUN_ALIASES.get(raw_ref.lower(), raw_ref)
    root = library_root.expanduser().resolve() if library_root is not None else (
        default_local_library_root().resolve()
    )
    if normalized.startswith("community/hiyelx/"):
        seed_verified_hiyelx_designs(root, overwrite=False)
    elif normalized.startswith(("community/lerobot/", "community/universal-robots/")):
        seed_verified_hub_twins(root, overwrite=False)

    provider = LocalFsLibraryProvider(root)
    context = LibraryAccessContext(workspace_id=workspace_id, include_local=True)

    try:
        direct = provider.resolve_design(normalized, context)
    except LibraryError as error:
        raise RunTargetError(str(error)) from error
    if direct is not None:
        return direct

    # Allow versionless refs such as `community/hiyelx/discobolus-a6` or `local/my-arm`
    if "@" not in normalized:
        prefix = f"{normalized}@"
        matches = [
            entry for entry in provider.list_entries(context, kind="robot_design")
            if entry.ref.startswith(prefix)
        ]
        if matches:
            latest = sorted(matches, key=lambda entry: entry.version)[-1]
            resolved = provider.resolve_design(latest.ref, context)
            if resolved is not None:
                return resolved

    available = ", ".join(sorted(CURATED_RUN_ALIASES))
    raise RunTargetError(
        f"unknown HIYELX target {raw_ref!r}; provide a config path, design directory, "
        f"Hub ref, or curated alias ({available})"
    )


def resolve_run_target(
    target: str | Path,
    *,
    physics: RunPhysicsOption = "auto",
    library_root: Path | None = None,
    workspace_id: str | None = None,
    forge_available: bool | None = None,
) -> ResolvedRunTarget:
    """Resolve a local path, design directory, alias, or Hub ref into a runnable target."""
    raw = str(target).strip()
    if not raw:
        raise RunTargetError("run target must be non-empty")

    forge_ok = _is_forge_available(forge_available)
    candidate_path = Path(raw).expanduser()

    if candidate_path.is_file():
        return _load_config_file_target(
            candidate_path,
            target_input=raw,
            physics=physics,
            forge_available=forge_ok,
        )

    if candidate_path.is_dir():
        if (candidate_path / "design.yaml").is_file():
            try:
                design = load_robot_design(candidate_path)
            except DesignPackageError as error:
                raise RunTargetError(f"invalid RobotDesign directory: {error}") from error
            selected = _select_physics_for_design(physics, forge_available=forge_ok)
            bound = generate_bound_robot_config(
                design,
                backend="sim",
                physics_engine=selected,
            )
            return ResolvedRunTarget(
                target_input=raw,
                source_kind="design_dir",
                resolved_ref=design.manifest.qualified_ref,
                physics_engine=bound.physics_engine,
                robot_id=bound.robot.id,
                robot_name=bound.robot.name,
                config=bound,
                design=design,
            )

        for filename in ("hiyelx.yaml", "robot.yaml"):
            nested = candidate_path / filename
            if nested.is_file():
                return _load_config_file_target(
                    nested,
                    target_input=raw,
                    physics=physics,
                    forge_available=forge_ok,
                )
        raise RunTargetError(
            f"directory {candidate_path} does not contain design.yaml, hiyelx.yaml, or robot.yaml"
        )

    if _looks_like_filesystem_path(raw):
        raise RunTargetError(f"target path not found: {raw}")

    design = _resolve_hub_design(
        raw,
        library_root=library_root,
        workspace_id=workspace_id,
    )
    selected = _select_physics_for_design(physics, forge_available=forge_ok)
    bound = generate_bound_robot_config(
        design,
        backend="sim",
        physics_engine=selected,
    )
    return ResolvedRunTarget(
        target_input=raw,
        source_kind="hub_ref",
        resolved_ref=design.manifest.qualified_ref,
        physics_engine=bound.physics_engine,
        robot_id=bound.robot.id,
        robot_name=bound.robot.name,
        config=bound,
        design=design,
    )


async def execute_run_target(
    resolved: ResolvedRunTarget,
    *,
    duration: float = 0.0,
    dry_run: bool = False,
    emit_progress: bool = False,
) -> RunExecutionReport:
    """Validate and optionally boot a resolved target inside ``RuntimeManager``."""
    if not isfinite(duration) or duration < 0.0:
        raise RunTargetError("duration must be finite and >= 0.0")

    registry: ModelRegistry | ComponentRegistry
    if isinstance(resolved.config, RobotConfig):
        comp_registry = ComponentRegistry()
        register_mock_components(comp_registry)
        register_sim_presets(comp_registry)
        registry = comp_registry
    else:
        model_registry = ModelRegistry()
        register_simulated_motor(model_registry)
        registry = model_registry

    manager = RuntimeManager(resolved.config, registry, design=resolved.design)
    components = tuple(identity.value for identity in manager.startup_plan)

    if dry_run:
        if emit_progress:
            print(
                f"dry_run=valid source={resolved.source_kind} ref={resolved.resolved_ref} "
                f"physics={resolved.physics_engine}",
                flush=True,
            )
            print(f"components={','.join(components)}", flush=True)
        return RunExecutionReport(
            ok=True,
            source_kind=resolved.source_kind,
            resolved_ref=resolved.resolved_ref,
            robot_id=resolved.robot_id,
            robot_name=resolved.robot_name,
            physics_engine=resolved.physics_engine,
            components=components,
            duration_s=duration,
            dry_run=True,
            startup_succeeded=False,
            shutdown_succeeded=False,
        )

    if emit_progress:
        if isinstance(resolved.config, RobotConfig):
            print(
                f"robot=running id={resolved.robot_id} name={resolved.robot_name}",
                flush=True,
            )
            if resolved.source_kind in {"hub_ref", "design_dir"}:
                print(
                    f"ref={resolved.resolved_ref} physics={resolved.physics_engine}",
                    flush=True,
                )
            print(f"components={','.join(components)}", flush=True)
        else:
            print("runtime=running", flush=True)
            print(f"resources={','.join(components)}", flush=True)

    startup_succeeded = False
    shutdown_succeeded = False
    try:
        await manager.start()
        startup_succeeded = True
        if emit_progress:
            print("startup=succeeded", flush=True)
        if duration > 0.0:
            await asyncio.sleep(duration)
    finally:
        await manager.safe_stop()
        await manager.shutdown()
        shutdown_succeeded = True
        if emit_progress:
            print("shutdown=succeeded", flush=True)

    return RunExecutionReport(
        ok=True,
        source_kind=resolved.source_kind,
        resolved_ref=resolved.resolved_ref,
        robot_id=resolved.robot_id,
        robot_name=resolved.robot_name,
        physics_engine=resolved.physics_engine,
        components=components,
        duration_s=duration,
        dry_run=False,
        startup_succeeded=startup_succeeded,
        shutdown_succeeded=shutdown_succeeded,
    )
