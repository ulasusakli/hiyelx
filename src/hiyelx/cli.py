"""Command-line workflows for local HIYELX development."""

from __future__ import annotations

import argparse
import asyncio
import json
import sys
import tempfile
from collections.abc import Sequence
from importlib.resources import as_file, files
from pathlib import Path
from typing import Literal

import grpc

from hiyelx.acceptance import (
    XL430_W250_T_ACCEPTANCE_PROFILE,
    HardwareAcceptanceError,
    load_hardware_acceptance_config,
    preflight_hardware_acceptance,
)
from hiyelx.client import Machine, MachineClientError
from hiyelx.components.mock import register_mock_components
from hiyelx.config import ConfigurationError, RuntimeConfig, load_config
from hiyelx.config.v2 import BackendMode, PhysicsEngine, RobotConfig, load_robot_config
from hiyelx.config.v3 import (
    ZeroTouchProvisioningSpec,
    load_machine_config_v3,
)
from hiyelx.connect_kit import (
    ConnectKitError,
    check_machine_connection,
    resolve_connection_target,
    scaffold_connect_workspace,
)
from hiyelx.core import ComponentRegistry
from hiyelx.deploy import (
    DeployError,
    LinuxSystemdDeployer,
    SystemdDeployConfig,
)
from hiyelx.design import (
    AssetVisibility,
    DesignArchetype,
    DesignPackageError,
    LoadedRobotDesign,
    PhysicsProfile,
    PhysicsProfileError,
    dump_physics_profile_yaml,
    dump_robot_config_v2_yaml,
    generate_bound_robot_config,
    generate_so101_feetech_config,
    import_urdf_design,
    load_physics_profile,
    load_robot_design,
    validate_robot_design,
    verify_robot_design_binding,
    write_lerobot_so101_twin,
    write_so101_reference_design,
    write_ur5e_twin,
)
from hiyelx.drivers.dynamixel import register_dynamixel_xl430_motor
from hiyelx.kinematics import HIYELXSolver, JointTarget
from hiyelx.library import (
    LibraryAccessContext,
    LibraryError,
    LocalFsLibraryProvider,
    RegistryPullError,
    pull_hub_design,
)
from hiyelx.mcp import HiyelxMcpServer, McpCapabilityPolicy
from hiyelx.models import ModelRegistry
from hiyelx.motion import (
    HiyelxMotionService,
    MotionConstraints,
    MotionPlanningError,
    MotionPlanStoreError,
    MotionRouteError,
    ObstacleGeometry,
    RuntimeMotionExecutor,
    ServiceProfile,
    WorldState,
    execute_motion_route,
    load_motion_route,
    load_plan_snapshot,
    save_plan_snapshot,
)
from hiyelx.policy import (
    PolicyShield,
    PolicyStressScenario,
    build_policy_shield_probe,
    export_synthetic_bundle_to_lerobot,
    validate_lerobot_dataset,
)
from hiyelx.presets.sim import register_sim_presets
from hiyelx.probe import probe_system, render_probe_text
from hiyelx.project import (
    SUPPORTED_PHYSICS_ENGINES,
    V1_INIT_TEMPLATES,
    ProjectTemplateError,
    init_robot_project,
)
from hiyelx.resources import ResourceIdentity
from hiyelx.rpc import MotorGrpcServer, RpcTransportState
from hiyelx.rpc.generated import motor_pb2, motor_pb2_grpc
from hiyelx.runner import (
    RunPhysicsOption,
    RunTargetError,
    execute_run_target,
    resolve_run_target,
)
from hiyelx.runtime import RuntimeManager, RuntimeManagerState
from hiyelx.runtime.control import (
    ControlProtocolError,
    InvalidRuntimeControlConfigurationError,
    InvalidSessionIdError,
    RuntimeCliExitCode,
    RuntimeHistoryError,
    RuntimeOwnerCleanupError,
    RuntimeOwnerStartupError,
    RuntimePreviewUnavailableError,
    RuntimePreviewUnsupportedError,
    SessionAlreadyRunningError,
    SessionNotRunningError,
    UnsafeSessionPathError,
    UnsupportedPlatformError,
    render_status,
    request_preview,
    request_status,
    request_stop,
    run_local_runtime,
    validate_session_id,
    validate_simulation_config,
)
from hiyelx.runtime.history import (
    DEFAULT_EVENT_LIMIT,
    DEFAULT_LIMIT,
    EventRecord,
    HistoryError,
    InvalidEventCursorError,
    InvalidEventLimitError,
    InvalidHistoryLimitError,
    InvalidRetentionKeepError,
    InvalidRunIdError,
    RunNotFoundError,
    RunRecord,
    get_run,
    list_events,
    list_runs,
    prune_runs,
    validate_event_cursor,
    validate_event_limit,
    validate_limit,
    validate_retention_keep,
)
from hiyelx.sdk import (
    MotorDriverScaffoldError,
    create_camera_driver_scaffold,
    create_imu_driver_scaffold,
    create_motor_driver_scaffold,
)
from hiyelx.simulation import (
    ControllerConfig,
    DomainRandomizationSpec,
    ForgeControllerKind,
    HilCalibrationError,
    SimulatedMotor,
    calibrate_physics_profile_sysid,
    compare_trace_in_forge,
    generate_synthetic_episodes,
    is_mujoco_available,
    load_hil_trace,
    register_simulated_motor,
    render_simulation_preview_json,
    run_domain_randomization_suite,
)
from hiyelx.studio.launcher import StudioLauncherError, launch_studio, resolve_web_app_root

SUCCESS = 0
FAILURE = 1
_DEMO_IDENTITY = ResourceIdentity("sim_motor")
_POSITIVE_VELOCITY = 2.0
_POSITIVE_TIME_STEP = 1.25
_NEGATIVE_VELOCITY = -1.0
_NEGATIVE_TIME_STEP = 0.5


def main(argv: Sequence[str] | None = None) -> int:
    """Run the HIYELX command-line interface with deterministic exit codes."""
    parser = _parser()
    arguments = parser.parse_args(argv)

    if arguments.command == "init":
        return _init_project(
            arguments.name,
            template=arguments.template,
            physics_engine=arguments.physics,
            output=arguments.output,
        )
    if arguments.command == "validate-config":
        return _validate_config(arguments.path)
    if arguments.command == "run":
        return _run_robot(
            arguments.target,
            duration=arguments.duration,
            physics=arguments.physics,
            library_root=arguments.library_root,
            workspace_id=arguments.workspace,
            dry_run=bool(arguments.dry_run),
            as_json=bool(arguments.json),
        )
    if arguments.command == "pull":
        return _pull_hub_design(
            arguments.ref,
            registry=arguments.registry,
            library_root=arguments.library_root,
            workspace_id=arguments.workspace,
            force=bool(arguments.force),
            offline=bool(arguments.offline),
            signing_key=arguments.signing_key,
            as_json=bool(arguments.json),
        )
    if arguments.command == "demo" and arguments.demo == "sim-motor":
        try:
            transcript = asyncio.run(run_sim_motor_demo())
        except Exception:
            print("error: sim-motor demo failed", file=sys.stderr)
            return FAILURE
        for line in transcript:
            print(line)
        return SUCCESS
    if arguments.command == "scaffold" and arguments.scaffold == "motor-driver":
        return _scaffold_motor_driver(
            arguments.output,
            package_name=arguments.package_name,
            model_name=arguments.model_name,
        )
    if arguments.command == "scaffold" and arguments.scaffold in {"camera-driver", "imu-driver"}:
        return _scaffold_hal_driver(
            arguments.scaffold,
            arguments.output,
            package_name=arguments.package_name,
            model_name=arguments.model_name,
        )
    if arguments.command == "hardware" and arguments.hardware == "preflight":
        return _hardware_preflight(
            arguments.path,
            physical_operation_consent=arguments.physical_consent,
        )
    if arguments.command == "probe":
        return _probe_environment(as_json=bool(arguments.json))
    if arguments.command == "studio":
        return _studio(
            web=bool(arguments.web),
            app_dir=arguments.app_dir,
            port=int(arguments.port),
            write_credentials=arguments.write_credentials,
            allow_origins=tuple(arguments.allow_origin or ()),
            project_dir=arguments.project_dir,
        )
    if arguments.command == "connect":
        if arguments.connect == "init":
            return _connect_init(
                arguments.output,
                machine_name=arguments.machine_name,
                address=arguments.address,
                key_file=arguments.key_file,
                arm_id=arguments.arm,
                gripper_id=arguments.gripper,
                install_source=arguments.install_source,
                local_hiyelx_path=arguments.local_path,
                environment_file=arguments.env_file,
                robot_config_file=arguments.robot_config,
                overwrite=bool(arguments.overwrite),
                as_json=bool(arguments.json),
            )
        if arguments.connect == "check":
            return _connect_check(
                arguments.target,
                key_file=arguments.key_file,
                address=arguments.address,
                as_json=bool(arguments.json),
            )
    if arguments.command == "route":
        if arguments.route == "validate":
            return _route_validate(arguments.route_path, as_json=bool(arguments.json))
        if arguments.route == "run":
            return _route_run(
                arguments.route_path,
                target=arguments.target,
                key_file=arguments.key_file,
                address=arguments.address,
                realtime=bool(arguments.realtime),
                as_json=bool(arguments.json),
            )
    if arguments.command == "motion":
        if arguments.motion == "plan":
            return _motion_plan(
                arguments.path,
                start_spec=arguments.start,
                goal_spec=arguments.goal,
                profile=arguments.profile,
                max_speed=arguments.max_speed,
                seed=arguments.seed,
                obstacle_specs=arguments.obstacle or (),
                out_path=arguments.out,
                as_json=arguments.json,
            )
        if arguments.motion == "verify":
            return _motion_verify(arguments.plan_path, as_json=arguments.json)
        if arguments.motion == "execute":
            return _motion_execute(
                arguments.path,
                plan_path=arguments.plan,
                as_json=arguments.json,
            )
        if arguments.motion == "benchmark":
            return _motion_benchmark(
                arguments.path,
                seed=arguments.seed,
                as_json=arguments.json,
            )
    if arguments.command == "verify":
        return _verify_forge_ci(
            arguments.path,
            plan_path=arguments.plan,
            seeds=arguments.seeds,
            base_seed=arguments.base_seed,
            controller=arguments.controller,
            mass_pct=arguments.mass_pct,
            friction_pct=arguments.friction_pct,
            damping_pct=arguments.damping_pct,
            min_pass_rate=arguments.min_pass_rate,
            export_episodes_dir=arguments.export_episodes,
            lerobot_out_dir=arguments.lerobot_out,
            as_json=arguments.json,
        )
    if arguments.command == "policy" and arguments.policy == "test":
        return _policy_shield_test(
            arguments.path,
            scenario=arguments.scenario,
            as_json=arguments.json,
        )
    if arguments.command == "dataset" and arguments.dataset == "validate":
        return _dataset_validate(arguments.path, as_json=arguments.json)
    if arguments.command == "design":
        if arguments.design == "init-so101":
            return _design_init_so101(
                arguments.out,
                visibility=arguments.visibility,
                workspace_id=arguments.workspace,
                as_json=arguments.json,
            )
        if arguments.design == "import":
            return _design_import(
                arguments.source,
                out_dir=arguments.out,
                design_id=arguments.id,
                name=arguments.name,
                archetype=arguments.archetype,
                visibility=arguments.visibility,
                workspace_id=arguments.workspace,
                overwrite=arguments.overwrite,
                as_json=arguments.json,
            )
        if arguments.design == "check":
            return _design_check(
                arguments.path,
                forge_smoke=arguments.forge_smoke,
                as_json=arguments.json,
            )
        if arguments.design == "list":
            return _design_list(
                library_root=arguments.root,
                workspace_id=arguments.workspace,
                visibility=arguments.visibility,
                as_json=arguments.json,
            )
        if arguments.design == "publish":
            return _design_publish(
                arguments.path,
                visibility=arguments.visibility,
                workspace_id=arguments.workspace,
                library_root=arguments.root,
                forge_smoke=arguments.forge_smoke,
                registry_out=arguments.registry_out,
                as_json=arguments.json,
            )
        if arguments.design == "bind":
            return _design_bind(
                arguments.design_target,
                out_path=arguments.out,
                backend=arguments.backend,
                physics_engine=arguments.physics,
                actuator_model=arguments.actuator_model,
                library_root=arguments.root,
                workspace_id=arguments.workspace,
                as_json=arguments.json,
            )
    if arguments.command == "deploy":
        if arguments.deploy == "plan":
            return _deploy_plan(arguments.path, as_json=arguments.json)
        if arguments.deploy == "provision-defaults":
            return _deploy_provision_defaults(
                workspace=arguments.workspace,
                location_path=arguments.location,
                rollout_tag=arguments.rollout_tag,
                default_fragment_ref=arguments.fragment,
                out_path=arguments.out,
            )
        if arguments.deploy == "systemd":
            return _deploy_systemd(
                config_path=arguments.path,
                host=arguments.host,
                user=arguments.user,
                port=arguments.port,
                service_name=arguments.service_name,
                remote_dir=arguments.remote_dir,
                identity_file=arguments.identity_file,
                hiyelx_bin=arguments.hiyelx_bin,
                auto_rollback=not arguments.no_auto_rollback,
                dry_run=arguments.dry_run,
                use_sudo=not arguments.no_sudo,
                as_json=arguments.json,
            )
        if arguments.deploy == "rollback":
            return _deploy_rollback(
                host=arguments.host,
                user=arguments.user,
                port=arguments.port,
                service_name=arguments.service_name,
                remote_dir=arguments.remote_dir,
                identity_file=arguments.identity_file,
                use_sudo=not arguments.no_sudo,
                as_json=arguments.json,
            )
    if arguments.command == "mcp":
        return _mcp_serve(
            allow_mutations=arguments.allow_mutations,
            capability_token=arguments.capability_token,
            print_tools=arguments.print_tools,
            as_json=arguments.json,
        )
    if arguments.command == "hil-compare":
        return _hil_compare(
            arguments.trace,
            design_spec=arguments.design,
            profile_path=arguments.profile,
            max_rmse_deg=arguments.max_rmse_deg,
            out_path=arguments.out,
            as_markdown=bool(arguments.markdown),
            as_json=bool(arguments.json),
        )
    if arguments.command == "sysid":
        return _sysid_calibrate(
            arguments.trace,
            design_spec=arguments.design,
            profile_path=arguments.profile,
            iterations=arguments.iterations,
            max_rmse_deg=arguments.max_rmse_deg,
            out_profile=arguments.out_profile,
            out_report=arguments.out_report,
            as_json=bool(arguments.json),
        )
    if arguments.command == "runtime":
        if arguments.runtime == "start":
            return _runtime_start(arguments.path, session=arguments.session)
        if arguments.runtime == "status":
            return _runtime_status(session=arguments.session)
        if arguments.runtime == "preview":
            return _runtime_preview(session=arguments.session)
        if arguments.runtime == "stop":
            return _runtime_stop(session=arguments.session)
        if arguments.runtime == "events":
            return _runtime_events(
                arguments.run_id,
                after=arguments.after,
                limit=arguments.limit,
                as_json=arguments.json,
            )
        if arguments.runtime == "runs":
            if arguments.runs == "list":
                return _runtime_runs_list(limit=arguments.limit, as_json=arguments.json)
            if arguments.runs == "show":
                return _runtime_runs_show(arguments.run_id, as_json=arguments.json)
            if arguments.runs == "prune":
                return _runtime_runs_prune(keep=arguments.keep)

    parser.error("a command is required")


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="hiyelx",
        description="HIYELX local developer workflows",
    )
    commands = parser.add_subparsers(dest="command")

    init_cmd = commands.add_parser(
        "init",
        help="create a simulation-first HIYELX v1.0 robot project from a template",
    )
    init_cmd.add_argument("name", help="project name (also used as default target folder)")
    init_cmd.add_argument(
        "--template",
        choices=V1_INIT_TEMPLATES,
        default="4-dof-arm",
        help="starter robot template (default: 4-dof-arm)",
    )
    init_cmd.add_argument(
        "--physics",
        choices=SUPPORTED_PHYSICS_ENGINES,
        default="kinematic",
        help="simulation physics mode (default: kinematic)",
    )
    init_cmd.add_argument(
        "--output",
        type=Path,
        default=None,
        help="optional destination directory (defaults to ./<name>)",
    )

    validate = commands.add_parser(
        "validate-config",
        help="validate a local HIYELX configuration",
    )
    validate.add_argument("path", type=Path)

    run_cmd = commands.add_parser(
        "run",
        help="run a local config, design directory, or HIYELX Hub robot ref",
    )
    run_cmd.add_argument(
        "target",
        help=(
            "config path (robot.yaml / hiyelx.yaml), design directory, curated alias "
            "(e.g. so-101, ur5e, discobolus-a6), or Hub ref (community/lerobot/so-101@2.0.0)"
        ),
    )
    run_cmd.add_argument(
        "--duration",
        type=float,
        default=0.0,
        help="duration in seconds to run before shutting down (default: 0.0)",
    )
    run_cmd.add_argument(
        "--physics",
        choices=("auto", "kinematic", "mujoco"),
        default="auto",
        help="simulation engine override (default: auto selects Forge if installed else Pulse)",
    )
    run_cmd.add_argument(
        "--library-root",
        type=Path,
        default=None,
        help="optional local HIYELX Hub library root (default: ~/.hiyelx/library)",
    )
    run_cmd.add_argument(
        "--workspace",
        default=None,
        help="optional workspace ID scope for workspace-private Hub refs",
    )
    run_cmd.add_argument(
        "--dry-run",
        action="store_true",
        help="resolve and validate the target without starting actuators",
    )
    run_cmd.add_argument(
        "--json",
        action="store_true",
        help="emit machine-readable JSON execution output",
    )

    pull_cmd = commands.add_parser(
        "pull",
        help="pull, SHA-256 verify, and cache a HIYELX Hub robot design locally",
    )
    pull_cmd.add_argument(
        "ref",
        help=(
            "HIYELX Hub ref or curated alias (e.g. so-101, ur5e, "
            "community/lerobot/so-101@2.0.0)"
        ),
    )
    pull_cmd.add_argument(
        "--registry",
        default=None,
        help="optional local path, file:// URL, or HTTPS static registry index.json",
    )
    pull_cmd.add_argument(
        "--library-root",
        type=Path,
        default=None,
        help="optional local HIYELX Hub library root (default: ~/.hiyelx/library)",
    )
    pull_cmd.add_argument(
        "--workspace",
        default=None,
        help="optional workspace ID scope for private workspace bundles",
    )
    pull_cmd.add_argument(
        "--force",
        action="store_true",
        help="re-download and re-verify even when already cached locally",
    )
    pull_cmd.add_argument(
        "--offline",
        action="store_true",
        help="disallow remote HTTP/HTTPS fetches and resolve only locally",
    )
    pull_cmd.add_argument(
        "--signing-key",
        default=None,
        help="optional HMAC-SHA256 key to verify static registry index signature",
    )
    pull_cmd.add_argument(
        "--json",
        action="store_true",
        help="emit machine-readable JSON output",
    )

    demo = commands.add_parser("demo", help="run a deterministic local demo")
    demos = demo.add_subparsers(dest="demo")
    demos.add_parser("sim-motor", help="run the loopback simulated-motor demo")

    scaffold = commands.add_parser(
        "scaffold",
        help="create a non-overwriting local development scaffold",
    )
    scaffolds = scaffold.add_subparsers(dest="scaffold")
    motor_driver = scaffolds.add_parser(
        "motor-driver",
        help="create a hardware-free external motor-driver starting point",
    )
    motor_driver.add_argument("output", type=Path)
    motor_driver.add_argument("--package-name", required=True)
    motor_driver.add_argument("--model-name", required=True)

    camera_driver = scaffolds.add_parser(
        "camera-driver",
        help="create a hardware-free external HAL v2 camera-driver starting point",
    )
    camera_driver.add_argument("output", type=Path)
    camera_driver.add_argument("--package-name", required=True)
    camera_driver.add_argument("--model-name", required=True)

    imu_driver = scaffolds.add_parser(
        "imu-driver",
        help="create a hardware-free external HAL v2 IMU-driver starting point",
    )
    imu_driver.add_argument("output", type=Path)
    imu_driver.add_argument("--package-name", required=True)
    imu_driver.add_argument("--model-name", required=True)

    hardware = commands.add_parser(
        "hardware",
        help="run hardware-acceptance readiness workflows",
    )
    hardware_commands = hardware.add_subparsers(dest="hardware")
    preflight = hardware_commands.add_parser(
        "preflight",
        help="validate and print a sanitized hardware-acceptance plan",
    )
    preflight.add_argument("path", type=Path)
    preflight.add_argument("--physical-consent")

    probe_parser = commands.add_parser(
        "probe",
        help="inspect local Python, CPU/GPU, simulation kernel, and Studio readiness",
    )
    probe_parser.add_argument(
        "--json",
        action="store_true",
        help="emit machine-readable JSON diagnostics",
    )

    studio_parser = commands.add_parser(
        "studio",
        help="open the local read-only Studio in a browser",
    )
    studio_parser.add_argument(
        "--web",
        action="store_true",
        help="launch the full HIYELX Studio web console (Projects Hub, 3D Sim, Replay)",
    )
    studio_parser.add_argument(
        "--app-dir",
        type=Path,
        default=None,
        help="explicit directory containing a built HIYELX Studio web bundle",
    )
    studio_parser.add_argument(
        "--port",
        type=int,
        default=0,
        help="optional loopback TCP port on 127.0.0.1 (0 = OS-assigned ephemeral port)",
    )
    studio_parser.add_argument(
        "--write-credentials",
        type=Path,
        default=None,
        help="optional path to write local 0600 api-key.json (address + key) for hiyelx.Machine",
    )
    studio_parser.add_argument(
        "--allow-origin",
        action="append",
        default=None,
        help="opt-in exact HTTPS origin (e.g. https://app.hiyelx.com) allowed for loopback API",
    )
    studio_parser.add_argument(
        "--project-dir",
        type=Path,
        default=None,
        help=(
            "local IDE project directory for 2-way robot.yaml / environment.yaml sync "
            "(defaults to the --write-credentials directory when provided)"
        ),
    )

    runtime = commands.add_parser(
        "runtime",
        help="control one foreground local simulation runtime",
    )
    runtime_commands = runtime.add_subparsers(dest="runtime")
    runtime_start = runtime_commands.add_parser(
        "start",
        help="start and own a local runtime in the foreground",
    )
    runtime_start.add_argument("path", type=Path)
    runtime_start.add_argument("--session", required=True)
    runtime_status = runtime_commands.add_parser(
        "status",
        help="print a sanitized local runtime snapshot",
    )
    runtime_status.add_argument("--session", required=True)
    runtime_preview = runtime_commands.add_parser(
        "preview",
        help="print one canonical simulation preview snapshot",
    )
    runtime_preview.add_argument("--session", required=True)
    runtime_stop = runtime_commands.add_parser(
        "stop",
        help="request ordered safe-stop and shutdown",
    )
    runtime_stop.add_argument("--session", required=True)
    runtime_events = runtime_commands.add_parser(
        "events",
        help="inspect durable events for one runtime run",
    )
    runtime_events.add_argument("--run", dest="run_id", required=True)
    runtime_events.add_argument("--after", type=_event_after, default=-1)
    runtime_events.add_argument(
        "--limit",
        type=_event_limit,
        default=DEFAULT_EVENT_LIMIT,
    )
    runtime_events.add_argument("--json", action="store_true")
    runtime_runs = runtime_commands.add_parser(
        "runs",
        help="inspect durable local runtime runs",
    )
    runs_commands = runtime_runs.add_subparsers(dest="runs")
    runs_list = runs_commands.add_parser("list", help="list recent runtime runs")
    runs_list.add_argument("--limit", type=_history_limit, default=DEFAULT_LIMIT)
    runs_list.add_argument("--json", action="store_true")
    runs_show = runs_commands.add_parser("show", help="show one runtime run")
    runs_show.add_argument("run_id")
    runs_show.add_argument("--json", action="store_true")
    runs_prune = runs_commands.add_parser(
        "prune",
        help="delete older finalized runtime runs",
    )
    runs_prune.add_argument("--keep", required=True, type=_retention_keep)

    motion_parser = commands.add_parser(
        "motion",
        help="plan, verify, benchmark, and execute signed 50 Hz HIYELX motion trajectories",
    )
    motion_sub = motion_parser.add_subparsers(dest="motion")

    m_plan = motion_sub.add_parser("plan", help="plan a signed 50 Hz MotionPlanSnapshot")
    m_plan.add_argument("path", type=Path, help="path to hiyelx.yaml robot configuration")
    m_plan.add_argument(
        "--start",
        default=None,
        help="optional comma-separated joint targets (e.g. base_yaw=0.4,shoulder_pitch=0.8)",
    )
    m_plan.add_argument(
        "--goal",
        default=None,
        help="optional comma-separated joint targets (e.g. base_yaw=2.2,shoulder_pitch=1.8)",
    )
    m_plan.add_argument(
        "--profile",
        choices=("toppra", "s_curve", "smooth", "trapezoidal"),
        default="toppra",
    )
    m_plan.add_argument("--max-speed", type=float, default=0.75)
    m_plan.add_argument("--seed", type=int, default=42)
    m_plan.add_argument(
        "--obstacle",
        action="append",
        help="optional spherical obstacle spec name:x,y,z,radius_m",
    )
    m_plan.add_argument("--out", type=Path, default=None, help="optional output JSON file path")
    m_plan.add_argument("--json", action="store_true")

    m_verify = motion_sub.add_parser("verify", help="verify a saved MotionPlanSnapshot JSON")
    m_verify.add_argument("plan_path", type=Path)
    m_verify.add_argument("--json", action="store_true")

    m_exec = motion_sub.add_parser(
        "execute", help="execute a verified MotionPlanSnapshot on the local simulation runtime"
    )
    m_exec.add_argument("path", type=Path, help="path to hiyelx.yaml robot configuration")
    m_exec.add_argument("--plan", type=Path, required=True, help="path to signed plan JSON")
    m_exec.add_argument("--json", action="store_true")

    m_bench = motion_sub.add_parser(
        "benchmark", help="benchmark TOPP-RA vs S-Curve vs Minimum-Jerk vs Trapezoidal"
    )
    m_bench.add_argument("path", type=Path, help="path to hiyelx.yaml robot configuration")
    m_bench.add_argument("--seed", type=int, default=42)
    m_bench.add_argument("--json", action="store_true")

    verify_cmd = commands.add_parser(
        "verify",
        help="run headless HIYELX Forge Domain Randomization CI/CD verification gate",
    )
    verify_cmd.add_argument(
        "path",
        type=Path,
        help="path to a HIYELX project directory or hiyelx.yaml configuration",
    )
    verify_cmd.add_argument(
        "--plan",
        type=Path,
        default=None,
        help="optional signed MotionPlanSnapshot JSON to verify in HIYELX Forge",
    )
    verify_cmd.add_argument(
        "--seeds", type=int, default=5, help="number of randomized physics seeds"
    )
    verify_cmd.add_argument("--base-seed", type=int, default=42, help="deterministic base seed")
    verify_cmd.add_argument(
        "--controller",
        choices=("computed_torque", "pid_ff", "impedance"),
        default="computed_torque",
        help="Forge dynamics control law",
    )
    verify_cmd.add_argument(
        "--mass-pct",
        type=float,
        default=15.0,
        help="mass randomization bound (+/- percent)",
    )
    verify_cmd.add_argument(
        "--friction-pct",
        type=float,
        default=20.0,
        help="friction randomization bound (+/- percent)",
    )
    verify_cmd.add_argument(
        "--damping-pct",
        type=float,
        default=15.0,
        help="joint damping randomization bound (+/- percent)",
    )
    verify_cmd.add_argument(
        "--min-pass-rate",
        type=float,
        default=100.0,
        help="minimum pass rate percentage required for CI exit code 0",
    )
    verify_cmd.add_argument(
        "--export-episodes",
        type=Path,
        default=None,
        help="optional directory to export labeled 50 Hz synthetic episodes (manifest.json + JSON)",
    )
    verify_cmd.add_argument(
        "--lerobot-out",
        type=Path,
        default=None,
        help="optional directory to export LeRobot v2.1 dataset (meta/ + data/chunk-000/)",
    )
    verify_cmd.add_argument("--json", action="store_true", help="emit machine-readable JSON report")

    policy_parser = commands.add_parser(
        "policy",
        help="audit Physical-AI PolicyShield safety gates locally or in CI",
    )
    policy_sub = policy_parser.add_subparsers(dest="policy")
    p_test = policy_sub.add_parser(
        "test",
        help="run deterministic PolicyShield audit probe (nominal, clip, collision, torque, NaN)",
    )
    p_test.add_argument(
        "path",
        type=Path,
        help="path to a HIYELX project directory or hiyelx.yaml configuration",
    )
    p_test.add_argument(
        "--scenario",
        choices=("nominal", "limit_clip", "collision_block", "torque_spike", "nan_attack"),
        default="nominal",
        help="deterministic PolicyShield stress scenario",
    )
    p_test.add_argument("--json", action="store_true", help="emit machine-readable JSON audit")

    dataset_parser = commands.add_parser(
        "dataset",
        help="validate and inspect LeRobot v2.1-compatible robotics datasets",
    )
    dataset_sub = dataset_parser.add_subparsers(dest="dataset")
    ds_val = dataset_sub.add_parser(
        "validate",
        help="fail-closed structural & statistical check of a LeRobot v2.1 dataset directory",
    )
    ds_val.add_argument("path", type=Path, help="path to LeRobot v2.1 dataset root directory")
    ds_val.add_argument("--json", action="store_true", help="emit machine-readable JSON report")

    design_parser = commands.add_parser(
        "design",
        help="import, validate, list, and publish single-source URDF Robot Design packages",
    )
    design_sub = design_parser.add_subparsers(dest="design")

    d_so101 = design_sub.add_parser(
        "init-so101",
        help="create the canonical SO-101 5-DOF Arm + Gripper design package",
    )
    d_so101.add_argument("out", type=Path, help="destination directory for the SO-101 package")
    d_so101.add_argument(
        "--visibility", choices=("local", "workspace", "community"), default="local"
    )
    d_so101.add_argument("--workspace", default=None, help="owner workspace id when scoped")
    d_so101.add_argument("--json", action="store_true")

    d_imp = design_sub.add_parser(
        "import",
        help="import a CAD URDF file, directory, or .zip archive into a HIYELX Robot Design",
    )
    d_imp.add_argument("source", type=Path, help="path to .urdf, folder, or .zip archive")
    d_imp.add_argument("--out", type=Path, required=True, help="output Robot Design directory")
    d_imp.add_argument("--id", default=None, help="override design slug id")
    d_imp.add_argument("--name", default=None, help="override display name")
    d_imp.add_argument(
        "--archetype",
        choices=(
            "arm",
            "bimanual",
            "amr_diff",
            "amr_skid",
            "mobile_manipulator",
            "gimbal",
            "custom",
        ),
        default=None,
    )
    d_imp.add_argument(
        "--visibility", choices=("local", "workspace", "community"), default="local"
    )
    d_imp.add_argument("--workspace", default=None, help="owner workspace id when scoped")
    d_imp.add_argument("--overwrite", action="store_true")
    d_imp.add_argument("--json", action="store_true")

    d_chk = design_sub.add_parser(
        "check",
        help="fail-closed validation of design.yaml, model.urdf, collisions, and optional Forge",
    )
    d_chk.add_argument("path", type=Path, help="path to Robot Design package directory")
    d_chk.add_argument(
        "--forge-smoke",
        action="store_true",
        help="also run a 20-step HIYELX Forge (MuJoCo) stability smoke test",
    )
    d_chk.add_argument("--json", action="store_true")

    d_ls = design_sub.add_parser(
        "list",
        help="list accessible Robot Designs across local, workspace, and community scopes",
    )
    d_ls.add_argument("--root", type=Path, default=None, help="override local library directory")
    d_ls.add_argument("--workspace", default=None, help="caller workspace id for private scope")
    d_ls.add_argument("--visibility", choices=("local", "workspace", "community"), default=None)
    d_ls.add_argument("--json", action="store_true")

    d_pub = design_sub.add_parser(
        "publish",
        help="validate and publish a Robot Design into workspace or community scope",
    )
    d_pub.add_argument("path", type=Path, help="path to Robot Design package directory")
    d_pub.add_argument("--visibility", choices=("workspace", "community"), required=True)
    d_pub.add_argument("--workspace", default=None, help="owner workspace id (for workspace scope)")
    d_pub.add_argument("--root", type=Path, default=None, help="override local library directory")
    d_pub.add_argument("--forge-smoke", action="store_true")
    d_pub.add_argument(
        "--registry-out",
        type=Path,
        default=None,
        help="optional output path for static community-registry entry JSON",
    )
    d_pub.add_argument("--json", action="store_true")

    d_bind = design_sub.add_parser(
        "bind",
        help="generate a bound hiyelx.yaml v2 (design_ref + bind_to + calibration) for a design",
    )
    d_bind.add_argument(
        "design_target",
        help="local Robot Design directory path or scoped library ref (e.g. local/so101-arm@1.0.0)",
    )
    d_bind.add_argument(
        "--out",
        type=Path,
        default=None,
        help="optional output path for generated hiyelx.yaml (prints to stdout when omitted)",
    )
    d_bind.add_argument("--backend", choices=("sim", "hardware"), default="sim")
    d_bind.add_argument(
        "--physics",
        choices=("kinematic", "mujoco", "pybullet"),
        default="mujoco",
    )
    d_bind.add_argument(
        "--actuator-model",
        default=None,
        help="override actuator model (e.g. sim.servo, dynamixel.xl430, sts3215.servo, pwm.mg996r)",
    )
    d_bind.add_argument("--root", type=Path, default=None, help="override local library directory")
    d_bind.add_argument("--workspace", default=None, help="caller workspace id for private scope")
    d_bind.add_argument("--json", action="store_true")

    deploy_parser = commands.add_parser(
        "deploy",
        help="validate staged rollout plans and generate Zero-Touch provisioning manifests",
    )
    deploy_sub = deploy_parser.add_subparsers(dest="deploy")

    d_plan = deploy_sub.add_parser(
        "plan",
        help="validate a v2 or v3 hiyelx.yaml and print a deterministic local rollout plan",
    )
    d_plan.add_argument("path", type=Path, help="path to hiyelx.yaml configuration")
    d_plan.add_argument("--json", action="store_true")

    d_prov = deploy_sub.add_parser(
        "provision-defaults",
        help="generate a Zero-Touch hiyelx-defaults.json factory provisioning manifest",
    )
    d_prov.add_argument("--workspace", required=True, help="workspace slug (e.g. hiyelx-robotics)")
    d_prov.add_argument(
        "--location",
        required=True,
        help="slash-separated location path up to 3 levels (e.g. production/bursa-factory/cell-a)",
    )
    d_prov.add_argument("--rollout-tag", default="stable", help="default rollout tag")
    d_prov.add_argument("--fragment", default=None, help="optional default fragment reference")
    d_prov.add_argument("--out", type=Path, default=None, help="optional output JSON file path")

    d_sys = deploy_sub.add_parser(
        "systemd",
        help="deploy a validated HIYELX config to a Linux host via SSH and systemd with rollback",
    )
    d_sys.add_argument("path", type=Path, help="local path to hiyelx.yaml configuration")
    d_sys.add_argument("--host", required=True, help="target Linux SSH hostname or IP")
    d_sys.add_argument("--user", default="hiyelx", help="remote POSIX username (default: hiyelx)")
    d_sys.add_argument("--port", type=int, default=22, help="remote SSH port (default: 22)")
    d_sys.add_argument(
        "--service-name",
        default="hiyelx-runtime",
        help="systemd unit name (default: hiyelx-runtime)",
    )
    d_sys.add_argument(
        "--remote-dir",
        default="/opt/hiyelx",
        help="remote install directory (default: /opt/hiyelx)",
    )
    d_sys.add_argument("--identity-file", type=Path, default=None, help="SSH private key path")
    d_sys.add_argument(
        "--hiyelx-bin",
        default="/opt/hiyelx/.venv/bin/hiyelx",
        help="remote hiyelx executable path",
    )
    d_sys.add_argument(
        "--no-auto-rollback",
        action="store_true",
        help="disable automatic rollback on activation or healthcheck failure",
    )
    d_sys.add_argument("--no-sudo", action="store_true", help="omit sudo prefix on remote host")
    d_sys.add_argument("--dry-run", action="store_true", help="validate and print unit without SSH")
    d_sys.add_argument("--json", action="store_true")

    d_rb = deploy_sub.add_parser(
        "rollback",
        help="roll back a Linux systemd HIYELX deployment to the previous staged release",
    )
    d_rb.add_argument("--host", required=True, help="target Linux SSH hostname or IP")
    d_rb.add_argument("--user", default="hiyelx", help="remote POSIX username (default: hiyelx)")
    d_rb.add_argument("--port", type=int, default=22, help="remote SSH port (default: 22)")
    d_rb.add_argument(
        "--service-name",
        default="hiyelx-runtime",
        help="systemd unit name (default: hiyelx-runtime)",
    )
    d_rb.add_argument(
        "--remote-dir",
        default="/opt/hiyelx",
        help="remote install directory (default: /opt/hiyelx)",
    )
    d_rb.add_argument("--identity-file", type=Path, default=None, help="SSH private key path")
    d_rb.add_argument("--no-sudo", action="store_true", help="omit sudo prefix on remote host")
    d_rb.add_argument("--json", action="store_true")

    mcp_parser = commands.add_parser(
        "mcp",
        help="run the capability-guarded local HIYELX Model Context Protocol (MCP) stdio server",
    )
    mcp_parser.add_argument(
        "--allow-mutations",
        action="store_true",
        help="enable mutating MCP tools (disabled / read-only by default)",
    )
    mcp_parser.add_argument(
        "--capability-token",
        default=None,
        help="explicit >=16-char capability token (generates random 256-bit token if omitted)",
    )
    mcp_parser.add_argument(
        "--print-tools",
        action="store_true",
        help="print available MCP tool schemas and exit without waiting on stdin",
    )
    mcp_parser.add_argument("--json", action="store_true")

    hil_cmd = commands.add_parser(
        "hil-compare",
        help="replay a physical or LeRobot trace in HIYELX Forge and compute Real-to-Sim RMSE",
    )
    hil_cmd.add_argument(
        "trace",
        type=Path,
        help="path to a HIYELX HIL JSON, LeRobot v2.1 JSONL, or trajectory JSONL file",
    )
    hil_cmd.add_argument(
        "--design",
        default="so-101",
        help="verified alias (so-101, ur5e) or local Robot Design directory (default: so-101)",
    )
    hil_cmd.add_argument(
        "--profile",
        type=Path,
        default=None,
        help="optional physics_profile.yaml override",
    )
    hil_cmd.add_argument(
        "--max-rmse-deg",
        type=float,
        default=5.0,
        help="maximum overall position RMSE threshold in degrees (default: 5.0)",
    )
    hil_cmd.add_argument(
        "--out",
        type=Path,
        default=None,
        help="optional output report path (.md for Markdown or .json for JSON)",
    )
    hil_cmd.add_argument(
        "--markdown",
        action="store_true",
        help="print a Markdown Real-to-Sim RMSE report table",
    )
    hil_cmd.add_argument("--json", action="store_true")

    sysid_cmd = commands.add_parser(
        "sysid",
        help="calibrate physics_profile.yaml dynamics parameters against a recorded robot trace",
    )
    sysid_cmd.add_argument(
        "trace",
        type=Path,
        help="path to a HIYELX HIL JSON, LeRobot v2.1 JSONL, or trajectory JSONL file",
    )
    sysid_cmd.add_argument(
        "--design",
        default="so-101",
        help="verified alias (so-101, ur5e) or local Robot Design directory (default: so-101)",
    )
    sysid_cmd.add_argument(
        "--profile",
        type=Path,
        default=None,
        help="optional baseline physics_profile.yaml override",
    )
    sysid_cmd.add_argument(
        "--iterations",
        type=int,
        default=6,
        help="number of deterministic pattern-search outer rounds (default: 6)",
    )
    sysid_cmd.add_argument(
        "--max-rmse-deg",
        type=float,
        default=5.0,
        help="target RMSE threshold in degrees for pass/fail evaluation (default: 5.0)",
    )
    sysid_cmd.add_argument(
        "--out-profile",
        type=Path,
        default=None,
        help="optional output path for the calibrated physics_profile.yaml",
    )
    sysid_cmd.add_argument(
        "--out-report",
        type=Path,
        default=None,
        help="optional output path for the full SysID JSON report",
    )
    sysid_cmd.add_argument("--json", action="store_true")

    connect_parser = commands.add_parser(
        "connect",
        help="scaffold local Python SDK workspaces and verify live machine connectivity",
    )
    connect_sub = connect_parser.add_subparsers(dest="connect")

    c_init = connect_sub.add_parser(
        "init",
        help="scaffold pyproject.toml, environment.yaml, api-key.json, helpers, and machine app",
    )
    c_init.add_argument(
        "output",
        type=Path,
        help="output directory for the Python Connect workspace (e.g. ./palletizer-app)",
    )
    c_init.add_argument(
        "--machine-name",
        default="HIYELX Machine",
        help="human-readable machine name for generated docs and comments",
    )
    c_init.add_argument(
        "--address",
        default=None,
        help="optional loopback StudioHost URL (e.g. http://127.0.0.1:8765)",
    )
    c_init.add_argument(
        "--key-file",
        type=Path,
        default=None,
        help="optional existing api-key.json to copy live credentials from",
    )
    c_init.add_argument(
        "--install-source",
        choices=("pypi", "github", "local"),
        default="pypi",
        help="SDK dependency source written into pyproject.toml (pypi, github, or local editable)",
    )
    c_init.add_argument(
        "--local-path",
        default=None,
        help="local editable path to the HIYELX repo when --install-source local is used",
    )
    c_init.add_argument(
        "--env-file",
        type=Path,
        default=None,
        help="optional existing environment.yaml to validate and bundle into the workspace",
    )
    c_init.add_argument(
        "--robot-config",
        type=Path,
        default=None,
        help="optional existing robot.yaml to validate and bundle into the workspace",
    )
    c_init.add_argument("--arm", default="arm-1", help="primary arm component id")
    c_init.add_argument("--gripper", default="gripper-1", help="primary gripper component id")
    c_init.add_argument(
        "--overwrite",
        action="store_true",
        help="overwrite existing files inside the target directory",
    )
    c_init.add_argument("--json", action="store_true", help="emit machine-readable JSON output")

    c_check = connect_sub.add_parser(
        "check",
        help="verify handshake against a running StudioHost (api-key.json) or local robot.yaml",
    )
    c_check.add_argument(
        "target",
        nargs="?",
        default=None,
        help="optional workspace directory, api-key.json path, robot.yaml path, or loopback URL",
    )
    c_check.add_argument(
        "--address",
        default=None,
        help="optional explicit loopback StudioHost URL (http://127.0.0.1:<port>)",
    )
    c_check.add_argument(
        "--key-file",
        type=Path,
        default=None,
        help="optional explicit api-key.json path",
    )
    c_check.add_argument("--json", action="store_true", help="emit machine-readable JSON output")

    route_parser = commands.add_parser(
        "route",
        help="validate and execute portable routes/*.yaml motion routines",
    )
    route_sub = route_parser.add_subparsers(dest="route")

    r_val = route_sub.add_parser(
        "validate",
        help="strictly validate a portable routes/*.yaml file",
    )
    r_val.add_argument("route_path", type=Path, help="path to routes/*.yaml file")
    r_val.add_argument("--json", action="store_true", help="emit machine-readable JSON output")

    r_run = route_sub.add_parser(
        "run",
        help="execute a portable routes/*.yaml file on a live StudioHost or local robot.yaml",
    )
    r_run.add_argument("route_path", type=Path, help="path to routes/*.yaml file")
    r_run.add_argument(
        "target",
        nargs="?",
        default=None,
        help="optional robot.yaml path, api-key.json path, connect dir, or loopback URL",
    )
    r_run.add_argument(
        "--address",
        default=None,
        help="optional explicit loopback StudioHost URL (http://127.0.0.1:<port>)",
    )
    r_run.add_argument(
        "--key-file",
        type=Path,
        default=None,
        help="optional explicit api-key.json path",
    )
    r_run.add_argument(
        "--realtime",
        action="store_true",
        help="pace 50 Hz streamed waypoints and wait steps in real wall-clock time",
    )
    r_run.add_argument("--json", action="store_true", help="emit machine-readable JSON output")
    return parser


def _probe_environment(*, as_json: bool = False) -> int:
    report = probe_system()
    if as_json:
        print(json.dumps(report.to_dict(), indent=2, sort_keys=True))
    else:
        print(render_probe_text(report))
    return SUCCESS


def _pull_hub_design(
    ref: str,
    *,
    registry: str | None = None,
    library_root: Path | None = None,
    workspace_id: str | None = None,
    force: bool = False,
    offline: bool = False,
    signing_key: str | None = None,
    as_json: bool = False,
) -> int:
    try:
        result = pull_hub_design(
            ref,
            library_root=library_root,
            registry=registry,
            workspace_id=workspace_id,
            force=force,
            offline=offline,
            signing_key=signing_key,
        )
    except (RegistryPullError, LibraryError, DesignPackageError) as error:
        if as_json:
            print(json.dumps({"ok": False, "error": str(error)}, indent=2, sort_keys=True))
        else:
            print(f"error: {error}", file=sys.stderr)
        return FAILURE

    if as_json:
        print(json.dumps(result.to_dict(), indent=2, sort_keys=True))
    else:
        cached_str = "true" if result.cached else "false"
        prof_str = "true" if result.has_physics_profile else "false"
        print(
            f"pulled={result.ref} source={result.source} cached={cached_str} "
            f"sha256={result.sha256} physics_profile={prof_str}"
        )
        print(f"local_dir={result.local_dir}")
    return SUCCESS


def _studio(
    *,
    web: bool = False,
    app_dir: Path | None = None,
    port: int = 0,
    write_credentials: Path | None = None,
    allow_origins: tuple[str, ...] = (),
    project_dir: Path | None = None,
) -> int:
    running = False
    web_app_root: Path | None = None
    if app_dir is not None:
        web_app_root = resolve_web_app_root(app_dir)
        if web_app_root is None:
            print(
                "error: HIYELX Studio web bundle not found "
                f"at {app_dir} (build studio-app with `pnpm --dir studio-app build` "
                "or bundle with `scripts/bundle_studio_web.py`)",
                file=sys.stderr,
            )
            return FAILURE
    elif web:
        # When installed from GitHub without a prebuilt `web_dist`, fall back cleanly to the
        # local StudioHost API bridge + embedded assets so hosted Studio (`--allow-origin`)
        # and Python SDK scripts (`--write-credentials api-key.json`) connect immediately.
        web_app_root = resolve_web_app_root(None)

    effective_project_dir: Path | None = None
    if project_dir is not None:
        candidate_dir = project_dir.expanduser()
        if candidate_dir.is_symlink() or not candidate_dir.is_dir():
            print(
                f"error: project directory is not a valid local directory: {project_dir}",
                file=sys.stderr,
            )
            return FAILURE
        effective_project_dir = candidate_dir.resolve()
    elif write_credentials is not None:
        inferred_dir = write_credentials.expanduser().resolve().parent
        if not inferred_dir.exists():
            inferred_dir.mkdir(parents=True, exist_ok=True)
        if not inferred_dir.is_symlink() and inferred_dir.is_dir():
            effective_project_dir = inferred_dir

    is_plain_local = (
        not web
        and app_dir is None
        and web_app_root is None
        and port == 0
        and write_credentials is None
        and not allow_origins
        and effective_project_dir is None
    )

    def on_launch_url(url: str) -> None:
        print(f"launch_url={url}", flush=True)
        if write_credentials is not None:
            print(f"credentials_file={write_credentials}", flush=True)
        if effective_project_dir is not None:
            print(f"project_dir={effective_project_dir}", flush=True)
        if allow_origins:
            print(f"allowed_origins={','.join(allow_origins)}", flush=True)

    def ready() -> None:
        nonlocal running
        print("studio=running", flush=True)
        running = True

    try:
        if is_plain_local:
            asyncio.run(launch_studio(ready_callback=ready))
        else:
            asyncio.run(
                launch_studio(
                    ready_callback=ready,
                    launch_url_callback=on_launch_url,
                    web_app_root=web_app_root,
                    port=port,
                    credentials_path=write_credentials,
                    allowed_origins=allow_origins,
                    project_dir=effective_project_dir,
                    open_browser=not bool(allow_origins),
                )
            )
    except (KeyboardInterrupt, asyncio.CancelledError):
        if not running:
            print("error: Studio could not start", file=sys.stderr)
            return FAILURE
    except StudioLauncherError:
        action = "stop" if running else "start"
        print(f"error: Studio could not {action}", file=sys.stderr)
        return FAILURE
    except Exception:
        action = "stop" if running else "start"
        print(f"error: Studio could not {action}", file=sys.stderr)
        return FAILURE
    else:
        if not running:
            print("error: Studio could not start", file=sys.stderr)
            return FAILURE

    print("studio=stopped")
    return SUCCESS


def _runtime_start(path: Path, *, session: str) -> int:
    try:
        validate_session_id(session)
        config = load_config(path)
        validate_simulation_config(config)
        asyncio.run(run_local_runtime(config, session, ready=_print_runtime_ready))
    except InvalidSessionIdError:
        return _runtime_failure(
            RuntimeCliExitCode.INVALID_SESSION_ID,
            "runtime session ID is invalid",
        )
    except (ConfigurationError, InvalidRuntimeControlConfigurationError):
        return _runtime_failure(
            RuntimeCliExitCode.INVALID_CONFIGURATION,
            "runtime configuration is invalid",
        )
    except SessionAlreadyRunningError:
        return _runtime_failure(
            RuntimeCliExitCode.SESSION_ALREADY_RUNNING,
            "runtime session is already running",
        )
    except UnsupportedPlatformError:
        return _runtime_failure(
            RuntimeCliExitCode.UNSUPPORTED_PLATFORM,
            "runtime control is unsupported on this platform",
        )
    except RuntimeOwnerStartupError:
        return _runtime_failure(
            RuntimeCliExitCode.RUNTIME_STARTUP_FAILURE,
            "runtime startup failed",
        )
    except RuntimeOwnerCleanupError:
        return _runtime_failure(
            RuntimeCliExitCode.RUNTIME_CLEANUP_FAILURE,
            "runtime cleanup failed",
        )
    except RuntimeHistoryError:
        return _runtime_failure(
            RuntimeCliExitCode.HISTORY_STORE_FAILURE,
            "runtime history failed",
        )
    except (ControlProtocolError, UnsafeSessionPathError, OSError):
        return _runtime_failure(
            RuntimeCliExitCode.CONTROL_PROTOCOL_FAILURE,
            "runtime control failed",
        )
    except KeyboardInterrupt:
        print("runtime=stopped")
        return RuntimeCliExitCode.SUCCESS
    print("runtime=stopped")
    return RuntimeCliExitCode.SUCCESS


def _runtime_status(*, session: str) -> int:
    try:
        reply = asyncio.run(request_status(session))
    except InvalidSessionIdError:
        return _runtime_failure(
            RuntimeCliExitCode.INVALID_SESSION_ID,
            "runtime session ID is invalid",
        )
    except SessionNotRunningError:
        return _runtime_failure(
            RuntimeCliExitCode.SESSION_NOT_RUNNING,
            "runtime session is not running",
        )
    except UnsupportedPlatformError:
        return _runtime_failure(
            RuntimeCliExitCode.UNSUPPORTED_PLATFORM,
            "runtime control is unsupported on this platform",
        )
    except (ControlProtocolError, UnsafeSessionPathError, OSError):
        return _runtime_failure(
            RuntimeCliExitCode.CONTROL_PROTOCOL_FAILURE,
            "runtime control failed",
        )
    for line in render_status(reply):
        print(line)
    return RuntimeCliExitCode.SUCCESS


def _runtime_preview(*, session: str) -> int:
    try:
        reply = asyncio.run(request_preview(session))
    except InvalidSessionIdError:
        return _runtime_failure(
            RuntimeCliExitCode.INVALID_SESSION_ID,
            "runtime session ID is invalid",
        )
    except SessionNotRunningError:
        return _runtime_failure(
            RuntimeCliExitCode.SESSION_NOT_RUNNING,
            "runtime session is not running",
        )
    except UnsupportedPlatformError:
        return _runtime_failure(
            RuntimeCliExitCode.UNSUPPORTED_PLATFORM,
            "runtime control is unsupported on this platform",
        )
    except RuntimePreviewUnavailableError:
        return _runtime_failure(
            RuntimeCliExitCode.PREVIEW_UNAVAILABLE,
            "runtime preview is unavailable",
        )
    except RuntimePreviewUnsupportedError:
        return _runtime_failure(
            RuntimeCliExitCode.PREVIEW_UNSUPPORTED,
            "runtime preview is unsupported",
        )
    except (ControlProtocolError, UnsafeSessionPathError, OSError):
        return _runtime_failure(
            RuntimeCliExitCode.CONTROL_PROTOCOL_FAILURE,
            "runtime control failed",
        )
    sys.stdout.write(render_simulation_preview_json(reply.preview))
    return RuntimeCliExitCode.SUCCESS


def _runtime_stop(*, session: str) -> int:
    try:
        reply = asyncio.run(request_stop(session))
    except InvalidSessionIdError:
        return _runtime_failure(
            RuntimeCliExitCode.INVALID_SESSION_ID,
            "runtime session ID is invalid",
        )
    except SessionNotRunningError:
        return _runtime_failure(
            RuntimeCliExitCode.SESSION_NOT_RUNNING,
            "runtime session is not running",
        )
    except UnsupportedPlatformError:
        return _runtime_failure(
            RuntimeCliExitCode.UNSUPPORTED_PLATFORM,
            "runtime control is unsupported on this platform",
        )
    except RuntimeOwnerCleanupError:
        return _runtime_failure(
            RuntimeCliExitCode.RUNTIME_CLEANUP_FAILURE,
            "runtime cleanup failed",
        )
    except RuntimeHistoryError:
        return _runtime_failure(
            RuntimeCliExitCode.HISTORY_STORE_FAILURE,
            "runtime history failed",
        )
    except (ControlProtocolError, UnsafeSessionPathError, OSError):
        return _runtime_failure(
            RuntimeCliExitCode.CONTROL_PROTOCOL_FAILURE,
            "runtime control failed",
        )
    print(f"session={reply.session}")
    print("runtime=stopped")
    return RuntimeCliExitCode.SUCCESS


def _runtime_runs_list(*, limit: int, as_json: bool) -> int:
    try:
        records = list_runs(limit=limit)
    except HistoryError:
        return _runtime_failure(
            RuntimeCliExitCode.HISTORY_STORE_FAILURE,
            "runtime history failed",
        )
    if as_json:
        print(
            json.dumps(
                {"run_count": len(records), "runs": [_run_document(run) for run in records]},
                ensure_ascii=True,
                separators=(",", ":"),
                sort_keys=True,
            )
        )
        return RuntimeCliExitCode.SUCCESS
    print(f"run-count={len(records)}")
    for record in records:
        print(
            f"run={record.run_id} session={record.session_id} "
            f"result={record.result.value if record.result is not None else 'incomplete'} "
            f"started-at={record.started_at} ended-at={record.ended_at or 'none'} "
            "event-high-water-mark="
            + (
                str(record.event_high_water_mark)
                if record.event_high_water_mark is not None
                else "none"
            )
        )
    return RuntimeCliExitCode.SUCCESS


def _runtime_runs_show(run_id: str, *, as_json: bool) -> int:
    try:
        record = get_run(run_id)
    except (InvalidRunIdError, RunNotFoundError):
        return _runtime_failure(
            RuntimeCliExitCode.RUN_NOT_FOUND,
            "runtime run is not found",
        )
    except HistoryError:
        return _runtime_failure(
            RuntimeCliExitCode.HISTORY_STORE_FAILURE,
            "runtime history failed",
        )
    if as_json:
        print(
            json.dumps(
                _run_document(record),
                ensure_ascii=True,
                separators=(",", ":"),
                sort_keys=True,
            )
        )
    else:
        for line in _render_run(record):
            print(line)
    return RuntimeCliExitCode.SUCCESS


def _runtime_runs_prune(*, keep: int) -> int:
    try:
        deleted = prune_runs(keep=keep)
    except HistoryError:
        return _runtime_failure(
            RuntimeCliExitCode.HISTORY_STORE_FAILURE,
            "runtime history failed",
        )
    print(f"deleted-runs={deleted}")
    return RuntimeCliExitCode.SUCCESS


def _runtime_events(
    run_id: str,
    *,
    after: int,
    limit: int,
    as_json: bool,
) -> int:
    try:
        records = list_events(run_id, after=after, limit=limit)
    except (InvalidRunIdError, RunNotFoundError):
        return _runtime_failure(
            RuntimeCliExitCode.RUN_NOT_FOUND,
            "runtime run is not found",
        )
    except HistoryError:
        return _runtime_failure(
            RuntimeCliExitCode.HISTORY_STORE_FAILURE,
            "runtime history failed",
        )
    if as_json:
        print(
            json.dumps(
                {
                    "event_count": len(records),
                    "events": [_event_document(event) for event in records],
                    "run_id": run_id,
                },
                ensure_ascii=True,
                separators=(",", ":"),
                sort_keys=True,
            )
        )
        return RuntimeCliExitCode.SUCCESS
    print(f"run={run_id}")
    print(f"event-count={len(records)}")
    for record in records:
        print(_render_event(record))
    return RuntimeCliExitCode.SUCCESS


def _render_run(record: RunRecord) -> tuple[str, ...]:
    return (
        f"schema-version={record.schema_version}",
        f"run={record.run_id}",
        f"session={record.session_id}",
        f"config-fingerprint={record.config_fingerprint}",
        f"package-version={record.package_version}",
        f"platform={record.platform}",
        f"started-at={record.started_at}",
        f"ended-at={record.ended_at or 'none'}",
        f"result={record.result.value if record.result is not None else 'incomplete'}",
        f"stop-reason={record.stop_reason.value if record.stop_reason is not None else 'none'}",
        "event-high-water-mark="
        f"{record.event_high_water_mark if record.event_high_water_mark is not None else 'none'}",
    )


def _run_document(record: RunRecord) -> dict[str, object]:
    return {
        "config_fingerprint": record.config_fingerprint,
        "ended_at": record.ended_at,
        "event_high_water_mark": record.event_high_water_mark,
        "package_version": record.package_version,
        "platform": record.platform,
        "result": record.result.value if record.result is not None else None,
        "run_id": record.run_id,
        "schema_version": record.schema_version,
        "session_id": record.session_id,
        "started_at": record.started_at,
        "stop_reason": record.stop_reason.value if record.stop_reason is not None else None,
    }


def _render_event(record: EventRecord) -> str:
    return (
        f"event={record.sequence} type={record.event_type.value} "
        f"outcome={record.outcome.value} severity={record.severity} "
        "resource="
        f"{record.resource_identity.value if record.resource_identity is not None else 'none'} "
        "lifecycle="
        f"{record.lifecycle_state.value if record.lifecycle_state is not None else 'none'} "
        "health="
        f"{record.health_status.value if record.health_status is not None else 'none'} "
        f"recorded-at={record.recorded_at} summary={record.summary}"
    )


def _event_document(record: EventRecord) -> dict[str, object]:
    return {
        "event_type": record.event_type.value,
        "health_status": (
            None if record.health_status is None else record.health_status.value
        ),
        "lifecycle_state": (
            None if record.lifecycle_state is None else record.lifecycle_state.value
        ),
        "outcome": record.outcome.value,
        "recorded_at": record.recorded_at,
        "resource_identity": (
            None if record.resource_identity is None else record.resource_identity.value
        ),
        "run_id": record.run_id,
        "schema_version": record.schema_version,
        "sequence": record.sequence,
        "severity": record.severity,
        "summary": record.summary,
    }


def _history_limit(value: str) -> int:
    try:
        return validate_limit(int(value))
    except (ValueError, InvalidHistoryLimitError) as error:
        raise argparse.ArgumentTypeError("limit must be between 1 and 100") from error


def _event_after(value: str) -> int:
    try:
        return validate_event_cursor(int(value))
    except (ValueError, InvalidEventCursorError) as error:
        raise argparse.ArgumentTypeError("after must be an integer at or above -1") from error


def _event_limit(value: str) -> int:
    try:
        return validate_event_limit(int(value))
    except (ValueError, InvalidEventLimitError) as error:
        raise argparse.ArgumentTypeError("limit must be between 1 and 1000") from error


def _retention_keep(value: str) -> int:
    try:
        return validate_retention_keep(int(value))
    except (ValueError, InvalidRetentionKeepError) as error:
        raise argparse.ArgumentTypeError(
            "keep must be between 0 and 9223372036854775807"
        ) from error


def _print_runtime_ready(session: str) -> None:
    print(f"session={session}", flush=True)
    print("runtime=running", flush=True)
    print("control=ready", flush=True)


def _runtime_failure(code: RuntimeCliExitCode, message: str) -> int:
    print(f"error: {message}", file=sys.stderr)
    return code


def _init_project(
    name: str,
    *,
    template: str,
    physics_engine: str,
    output: Path | None,
) -> int:
    target = Path(name) if output is None else output
    try:
        project = init_robot_project(
            target,
            project_name=name,
            template=template,
            physics_engine=physics_engine,
        )
    except (ProjectTemplateError, OSError) as error:
        print(f"error: project initialization failed: {error}", file=sys.stderr)
        return FAILURE

    print(f"project={project.project_id}")
    print(f"template={project.template}")
    print("backend=sim")
    print(f"physics={project.physics_engine}")
    print(f"config={project.config_path}")
    print(f"files={len(project.created_files)}")
    return SUCCESS


def _validate_config(path: Path) -> int:
    for loader in (load_config, load_robot_config, load_machine_config_v3):
        try:
            loader(path)
        except ConfigurationError:
            continue
        else:
            print("configuration=valid")
            return SUCCESS
    print("error: configuration is invalid", file=sys.stderr)
    return FAILURE


def _run_robot(
    target: str | Path,
    *,
    duration: float = 0.0,
    physics: RunPhysicsOption = "auto",
    library_root: Path | None = None,
    workspace_id: str | None = None,
    dry_run: bool = False,
    as_json: bool = False,
) -> int:
    try:
        resolved = resolve_run_target(
            target,
            physics=physics,
            library_root=library_root,
            workspace_id=workspace_id,
        )
        report = asyncio.run(
            execute_run_target(
                resolved,
                duration=duration,
                dry_run=dry_run,
                emit_progress=not as_json,
            )
        )
    except (KeyboardInterrupt, asyncio.CancelledError):
        if as_json:
            print(json.dumps({"interrupted": True, "ok": True}, indent=2, sort_keys=True))
        else:
            print("runtime=interrupted", flush=True)
        return SUCCESS
    except RunTargetError as error:
        if as_json:
            print(json.dumps({"error": str(error), "ok": False}, indent=2, sort_keys=True))
        else:
            print(f"error: {error}", file=sys.stderr)
        return FAILURE
    except Exception as error:
        if as_json:
            print(json.dumps({"error": str(error), "ok": False}, indent=2, sort_keys=True))
        else:
            print(f"error: runtime execution failed: {error}", file=sys.stderr)
        return FAILURE

    if as_json:
        print(json.dumps(report.to_dict(), indent=2, sort_keys=True))
    return SUCCESS


def _scaffold_motor_driver(
    output: Path,
    *,
    package_name: str,
    model_name: str,
) -> int:
    try:
        created = create_motor_driver_scaffold(
            output,
            package_name=package_name,
            model_name=model_name,
        )
    except (MotorDriverScaffoldError, OSError):
        print("error: motor-driver scaffold failed", file=sys.stderr)
        return FAILURE
    print("scaffold=motor-driver")
    print(f"package={package_name}")
    print(f"model={model_name}")
    print(f"files={len(created)}")
    return SUCCESS


def _scaffold_hal_driver(
    kind: str,
    output: Path,
    *,
    package_name: str,
    model_name: str,
) -> int:
    builder = (
        create_camera_driver_scaffold if kind == "camera-driver" else create_imu_driver_scaffold
    )
    try:
        created = builder(
            output,
            package_name=package_name,
            model_name=model_name,
        )
    except (MotorDriverScaffoldError, OSError):
        print(f"error: {kind} scaffold failed", file=sys.stderr)
        return FAILURE
    print(f"scaffold={kind}")
    print(f"package={package_name}")
    print(f"model={model_name}")
    print(f"files={len(created)}")
    return SUCCESS


def _hardware_preflight(
    path: Path,
    *,
    physical_operation_consent: str | None,
) -> int:
    """Print a deterministic plan without constructing a motor or transport."""
    try:
        config = load_hardware_acceptance_config(path)
        registry = ModelRegistry()
        register_dynamixel_xl430_motor(registry)
        plan = preflight_hardware_acceptance(
            config,
            registry,
            XL430_W250_T_ACCEPTANCE_PROFILE,
            physical_operation_consent=physical_operation_consent,
        )
    except HardwareAcceptanceError:
        print("error: hardware acceptance preflight failed", file=sys.stderr)
        return FAILURE
    for line in plan.evidence_lines():
        print(line)
    return SUCCESS


async def run_sim_motor_demo() -> tuple[str, ...]:
    """Run the deterministic loopback simulation workflow and return its transcript."""
    config = _load_demo_config()
    registry = ModelRegistry()
    register_simulated_motor(registry)
    runtime = RuntimeManager(config, registry)
    server = MotorGrpcServer(runtime, port=0)
    channel: grpc.aio.Channel | None = None
    transcript = ["demo=sim-motor", "configuration=valid"]
    primary_failure: BaseException | None = None
    cleanup_failures: list[BaseException] = []

    try:
        await runtime.start()
        transcript.append("runtime=running")
        await server.start_transport()
        transcript.append("grpc=running")
        channel = grpc.aio.insecure_channel(server.target)
        client = motor_pb2_grpc.MotorServiceStub(channel)

        listing = await client.ListMotors(motor_pb2.ListMotorsRequest())
        identities = tuple(motor.identity for motor in listing.motors)
        if identities != (_DEMO_IDENTITY.value,):
            raise RuntimeError("demo runtime did not expose the expected motor")
        transcript.append(f"motors={','.join(identities)}")

        motor = runtime.get_resource(_DEMO_IDENTITY)
        if not isinstance(motor, SimulatedMotor):
            raise RuntimeError("demo resource is not a simulated motor")

        await client.ApplyMotorCommand(
            motor_pb2.ApplyMotorCommandRequest(
                identity=_DEMO_IDENTITY.value,
                angular_velocity_radians_per_second=_POSITIVE_VELOCITY,
            )
        )
        transcript.append(f"command=positive velocity={_POSITIVE_VELOCITY:.3f}")
        motor.advance_time(_POSITIVE_TIME_STEP)
        transcript.append(f"advance={_POSITIVE_TIME_STEP:.3f}")
        positive = await client.GetMotorState(
            motor_pb2.GetMotorStateRequest(identity=_DEMO_IDENTITY.value)
        )
        transcript.append(_state_line("positive", positive.state))

        await client.ApplyMotorCommand(
            motor_pb2.ApplyMotorCommandRequest(
                identity=_DEMO_IDENTITY.value,
                angular_velocity_radians_per_second=_NEGATIVE_VELOCITY,
            )
        )
        transcript.append(f"command=negative velocity={_NEGATIVE_VELOCITY:.3f}")
        motor.advance_time(_NEGATIVE_TIME_STEP)
        transcript.append(f"advance={_NEGATIVE_TIME_STEP:.3f}")
        negative = await client.GetMotorState(
            motor_pb2.GetMotorStateRequest(identity=_DEMO_IDENTITY.value)
        )
        transcript.append(_state_line("negative", negative.state))

        zero = await client.ApplyMotorCommand(
            motor_pb2.ApplyMotorCommandRequest(
                identity=_DEMO_IDENTITY.value,
                angular_velocity_radians_per_second=0.0,
            )
        )
        transcript.append(
            f"command=zero velocity={zero.state.angular_velocity_radians_per_second:.3f}"
        )
        stopped = await client.StopMotor(
            motor_pb2.StopMotorRequest(identity=_DEMO_IDENTITY.value)
        )
        transcript.append(
            f"stop velocity={stopped.state.angular_velocity_radians_per_second:.3f}"
        )
    except BaseException as error:
        primary_failure = error
    finally:
        if channel is not None:
            try:
                await channel.close()
            except BaseException as error:
                cleanup_failures.append(error)
        if server.state is RpcTransportState.RUNNING:
            try:
                await server.stop_transport()
            except BaseException as error:
                cleanup_failures.append(error)
        if runtime.state is RuntimeManagerState.RUNNING:
            try:
                await runtime.shutdown()
            except BaseException as error:
                cleanup_failures.append(error)

    if primary_failure is not None:
        raise primary_failure
    if cleanup_failures:
        raise cleanup_failures[0]
    transcript.append("cleanup grpc=stopped runtime=stopped")
    return tuple(transcript)


def _load_demo_config() -> RuntimeConfig:
    repository_config = Path(__file__).parents[2] / "examples/configs/sim-motor.yaml"
    if repository_config.is_file():
        return load_config(repository_config)
    packaged_config = files("hiyelx").joinpath("examples/configs/sim-motor.yaml")
    with as_file(packaged_config) as config_path:
        return load_config(config_path)


def _parse_joint_csv(
    raw: str | None,
    defaults: dict[str, float],
    *,
    offset_rad: float = 0.0,
    bounds: dict[str, tuple[float, float]] | None = None,
) -> JointTarget:
    result = dict(defaults)
    if raw is None:
        if offset_rad != 0.0:
            for name, val in list(result.items()):
                lo, hi = bounds[name] if bounds and name in bounds else (-3.14, 3.14)
                result[name] = max(lo + 0.05, min(hi - 0.05, val + offset_rad))
        return JointTarget(result)
    for token in raw.split(","):
        item = token.strip()
        if not item:
            continue
        if "=" not in item:
            raise ValueError(f"invalid joint assignment {item!r}; expected name=rad")
        key, val_s = item.split("=", 1)
        result[key.strip()] = float(val_s.strip())
    return JointTarget(result)


def _parse_obstacle_spec(spec: str) -> ObstacleGeometry:
    if ":" not in spec:
        raise ValueError(f"invalid obstacle spec {spec!r}; expected name:x,y,z,radius_m")
    name, coords_s = spec.split(":", 1)
    parts = [float(p.strip()) for p in coords_s.split(",")]
    if len(parts) != 4:
        raise ValueError(f"invalid obstacle spec {spec!r}; expected 4 numbers x,y,z,radius_m")
    return ObstacleGeometry(
        name=name.strip(),
        shape="sphere",
        position=(parts[0], parts[1], parts[2]),
        radius_m=parts[3],
    )


def _motion_plan(
    config_path: Path,
    *,
    start_spec: str | None,
    goal_spec: str | None,
    profile: ServiceProfile,
    max_speed: float,
    seed: int,
    obstacle_specs: Sequence[str],
    out_path: Path | None,
    as_json: bool,
) -> int:
    try:
        solver = HIYELXSolver.from_project(config_path)
        chain = solver.chain
        defaults = chain.default_joint_positions()
        bounds = {j.name: (j.limit.lower_rad, j.limit.upper_rad) for j in chain.joints}
        start_q = _parse_joint_csv(start_spec, defaults, offset_rad=-0.25, bounds=bounds)
        goal_q = _parse_joint_csv(goal_spec, defaults, offset_rad=0.35, bounds=bounds)
        obstacles = tuple(_parse_obstacle_spec(s) for s in obstacle_specs)
        ws = WorldState(obstacles=obstacles)
        constraints = MotionConstraints(max_speed_scale=max_speed, seed=seed)
        service = HiyelxMotionService(solver)
        snapshot = service.plan_move(
            start_q,
            goal_q,
            world_state=ws,
            constraints=constraints,
            profile=profile,
        )
        saved_path = save_plan_snapshot(snapshot, out_path)
    except (ConfigurationError, MotionPlanningError, ValueError, OSError) as error:
        print(f"error: motion plan failed: {error}", file=sys.stderr)
        return FAILURE

    if as_json:
        out_doc = snapshot.to_dict()
        out_doc["saved_path"] = str(saved_path)
        print(json.dumps(out_doc, indent=2, sort_keys=True))
    else:
        print(f"plan_id={snapshot.plan_id}")
        print(f"profile={snapshot.trajectory.profile}")
        print(f"duration_s={snapshot.trajectory.duration_s:.3f}")
        print(f"frames={len(snapshot.trajectory.points)}")
        print(f"passed={str(snapshot.report.passed).lower()}")
        print(f"signature={snapshot.signature_sha256[:16]}")
        print(f"saved_path={saved_path}")
    return SUCCESS


def _motion_verify(plan_path: Path, *, as_json: bool) -> int:
    try:
        snapshot = load_plan_snapshot(plan_path, verify=True)
    except MotionPlanStoreError as error:
        print(f"error: motion verify failed: {error}", file=sys.stderr)
        return FAILURE

    ok = snapshot.verify_signature() and snapshot.report.passed
    if as_json:
        print(
            json.dumps(
                {
                    "plan_id": snapshot.plan_id,
                    "signature_valid": snapshot.verify_signature(),
                    "passed": snapshot.report.passed,
                    "status": snapshot.report.status,
                    "frame_count": len(snapshot.trajectory.points),
                    "duration_s": snapshot.trajectory.duration_s,
                },
                indent=2,
                sort_keys=True,
            )
        )
    else:
        print(f"plan_id={snapshot.plan_id}")
        print(f"signature_valid={str(snapshot.verify_signature()).lower()}")
        print(f"passed={str(snapshot.report.passed).lower()}")
        print(f"status={snapshot.report.status}")
    return SUCCESS if ok else FAILURE


def _motion_execute(config_path: Path, *, plan_path: Path, as_json: bool) -> int:
    try:
        snapshot = load_plan_snapshot(plan_path, verify=True)
        config = load_robot_config(config_path)
    except (ConfigurationError, MotionPlanStoreError, OSError) as error:
        print(f"error: motion execute failed: {error}", file=sys.stderr)
        return FAILURE

    async def _run_exec() -> dict[str, object]:
        registry = ComponentRegistry()
        register_sim_presets(registry)
        register_mock_components(registry)
        manager = RuntimeManager(config, registry)
        await manager.start()
        try:
            executor = RuntimeMotionExecutor(manager)
            report = await executor.execute_snapshot(snapshot)
            return {
                "plan_id": report.plan_id,
                "completed": report.completed,
                "executed_frames": report.executed_frames,
                "total_frames": report.total_frames,
                "safe_stop_triggered": report.safe_stop_triggered,
                "fault_reason": report.fault_reason,
                "max_tracking_error_rad": report.max_tracking_error_rad,
                "max_torque_ratio": report.max_torque_ratio,
            }
        finally:
            if manager.state is RuntimeManagerState.RUNNING:
                await manager.shutdown()

    try:
        outcome = asyncio.run(_run_exec())
    except Exception as error:
        print(f"error: motion execute runtime failure: {error}", file=sys.stderr)
        return FAILURE

    if as_json:
        print(json.dumps(outcome, indent=2, sort_keys=True))
    else:
        print(f"plan_id={outcome['plan_id']}")
        print(f"completed={str(outcome['completed']).lower()}")
        print(f"executed_frames={outcome['executed_frames']}/{outcome['total_frames']}")
        print(f"safe_stop={str(outcome['safe_stop_triggered']).lower()}")
    return SUCCESS if outcome["completed"] else FAILURE


def _motion_benchmark(config_path: Path, *, seed: int, as_json: bool) -> int:
    try:
        solver = HIYELXSolver.from_project(config_path)
        chain = solver.chain
        defaults = chain.default_joint_positions()
        bounds = {j.name: (j.limit.lower_rad, j.limit.upper_rad) for j in chain.joints}
        start_q = _parse_joint_csv(None, defaults, offset_rad=-0.35, bounds=bounds)
        goal_q = _parse_joint_csv(None, defaults, offset_rad=0.45, bounds=bounds)
        service = HiyelxMotionService(solver)
        bench = service.benchmark_profiles(
            start_q,
            goal_q,
            constraints=MotionConstraints(seed=seed, max_speed_scale=0.8),
        )
    except (ConfigurationError, MotionPlanningError, ValueError, OSError) as error:
        print(f"error: motion benchmark failed: {error}", file=sys.stderr)
        return FAILURE

    if as_json:
        print(json.dumps(bench, indent=2, sort_keys=True))
    else:
        for prof, stats in bench.items():
            print(
                f"profile={prof} duration_s={stats['duration_s']:.3f} "
                f"frames={int(stats['frame_count'])} planning_ms={stats['planning_ms']:.2f} "
                f"peak_torque={stats['peak_torque_ratio'] * 100.0:.1f}%"
            )
    return SUCCESS


def _verify_forge_ci(
    path: Path,
    *,
    plan_path: Path | None,
    seeds: int,
    base_seed: int,
    controller: str,
    mass_pct: float,
    friction_pct: float,
    damping_pct: float,
    min_pass_rate: float,
    export_episodes_dir: Path | None,
    lerobot_out_dir: Path | None = None,
    as_json: bool,
) -> int:
    """Execute headless Domain Randomization CI/CD verification in HIYELX Forge."""
    if not is_mujoco_available():
        print(
            "error: HIYELX Forge requires optional 'hiyelx[mujoco]' extra "
            "(install with: uv add 'hiyelx[mujoco]')",
            file=sys.stderr,
        )
        return FAILURE

    config_path = path / "hiyelx.yaml" if path.is_dir() else path
    try:
        config = load_robot_config(config_path)
    except (ConfigurationError, OSError) as error:
        print(f"error: failed to load robot config {config_path}: {error}", file=sys.stderr)
        return FAILURE

    urdf_candidate = config_path.parent / "models" / "robot.urdf"
    kinematic_chain = None
    if urdf_candidate.is_file():
        try:
            solver = HIYELXSolver.from_project(config_path, urdf_path=urdf_candidate)
            kinematic_chain = solver.chain
        except Exception:
            kinematic_chain = None

    frames: list[dict[str, float]] = []
    dt = 0.02
    plan_id: str | None = None
    if plan_path is not None:
        try:
            snapshot = load_plan_snapshot(plan_path, verify=True)
        except (MotionPlanStoreError, OSError) as error:
            print(f"error: invalid signed motion plan {plan_path}: {error}", file=sys.stderr)
            return FAILURE
        plan_id = snapshot.plan_id
        dt = snapshot.trajectory.dt_s
        names = snapshot.trajectory.joint_names
        frames = [
            dict(zip(names, pt.positions, strict=True))
            for pt in snapshot.trajectory.points
        ]
    elif kinematic_chain is not None and kinematic_chain.dof > 0:
        defaults = kinematic_chain.default_joint_positions()
        bounds = {j.name: (j.limit.lower_rad, j.limit.upper_rad) for j in kinematic_chain.joints}
        goal_q: dict[str, float] = {}
        for idx, (jname, mid) in enumerate(defaults.items()):
            lo, hi = bounds[jname]
            delta = 0.18 if idx % 2 == 0 else -0.14
            goal_q[jname] = max(lo + 0.05, min(hi - 0.05, mid + delta))
        for step_idx in range(30):
            alpha = step_idx / 29.0
            smooth = alpha * alpha * (3.0 - 2.0 * alpha)
            frames.append(
                {
                    jname: defaults[jname] + (goal_q[jname] - defaults[jname]) * smooth
                    for jname in defaults
                }
            )
    else:
        joint_ids = [c.id.value for c in config.components if c.category.value == "actuator"]
        for step_idx in range(25):
            alpha = step_idx / 24.0
            frames.append({jid: 0.25 * alpha for jid in joint_ids})

    clamped_seeds = max(1, min(50, seeds))
    dr_spec = DomainRandomizationSpec(
        mass_scale_pct=max(0.0, mass_pct),
        friction_scale_pct=max(0.0, friction_pct),
        damping_scale_pct=max(0.0, damping_pct),
        seed_count=clamped_seeds,
        base_seed=base_seed,
    )
    ctrl_kind: ForgeControllerKind = (
        "pid_ff"
        if controller == "pid_ff"
        else "impedance"
        if controller == "impedance"
        else "computed_torque"
    )
    ctrl_cfg = ControllerConfig(architecture=ctrl_kind)

    try:
        summary = run_domain_randomization_suite(
            config,
            frames,
            spec=dr_spec,
            dt=dt,
            kinematic_chain=kinematic_chain,
            controller=ctrl_cfg,
        )
        dataset_summary: dict[str, object] | None = None
        lerobot_summary: dict[str, object] | None = None
        if export_episodes_dir is not None or lerobot_out_dir is not None:
            bundle = generate_synthetic_episodes(
                config,
                frames,
                spec=dr_spec,
                dt=dt,
                kinematic_chain=kinematic_chain,
                controller=ctrl_cfg,
                output_dir=export_episodes_dir,
            )
            dataset_summary = bundle.to_summary_dict()
            if lerobot_out_dir is not None:
                lr = export_synthetic_bundle_to_lerobot(bundle, lerobot_out_dir)
                lerobot_summary = lr.to_dict()
    except Exception as error:
        print(f"error: HIYELX Forge CI verification failed: {error}", file=sys.stderr)
        return FAILURE

    gate_passed = summary.pass_rate_pct >= min_pass_rate
    report_doc: dict[str, object] = {
        "schema_version": "1",
        "engine": "hiyelx.forge",
        "robot_id": config.robot.id,
        "plan_id": plan_id,
        "controller": ctrl_kind,
        "min_pass_rate_pct": min_pass_rate,
        "gate_passed": gate_passed,
        "summary": summary.to_dict(),
        "synthetic_dataset": dataset_summary,
        "lerobot_dataset": lerobot_summary,
    }
    if as_json:
        print(json.dumps(report_doc, indent=2, sort_keys=True))
    else:
        status_label = "PASS" if gate_passed else "FAIL"
        print(
            f"hiyelx_verify={status_label} robot={config.robot.id} controller={ctrl_kind} "
            f"passed={summary.passed_runs}/{summary.total_runs} ({summary.pass_rate_pct:.1f}%) "
            f"worst_rms_deg={summary.worst_rms_error_deg:.2f} "
            f"worst_torque_pct={summary.worst_torque_ratio_pct:.1f}"
        )
        if dataset_summary is not None and export_episodes_dir is not None:
            print(
                f"synthetic_dataset={export_episodes_dir} "
                f"episodes={dataset_summary['total_episodes']} "
                f"success={dataset_summary['success_count']} "
                f"edge_cases={dataset_summary['edge_case_count']}"
            )
        if lerobot_summary is not None:
            print(
                f"lerobot_dataset={lerobot_out_dir} "
                f"version={lerobot_summary['codebase_version']} "
                f"episodes={lerobot_summary['total_episodes']} "
                f"frames={lerobot_summary['total_frames']}"
            )
    return SUCCESS if gate_passed else FAILURE


def _policy_shield_test(
    path: Path,
    *,
    scenario: str,
    as_json: bool,
) -> int:
    """Run a deterministic ``PolicyShield`` safety audit probe against a HIYELX project."""
    config_path = path / "hiyelx.yaml" if path.is_dir() else path
    try:
        solver = HIYELXSolver.from_project(config_path)
    except Exception as error:
        print(f"error: failed to load kinematics for PolicyShield: {error}", file=sys.stderr)
        return FAILURE

    scen: PolicyStressScenario = (
        "limit_clip"
        if scenario == "limit_clip"
        else "collision_block"
        if scenario == "collision_block"
        else "torque_spike"
        if scenario == "torque_spike"
        else "nan_attack"
        if scenario == "nan_attack"
        else "nominal"
    )
    obs, chunk, world_state = build_policy_shield_probe(solver, scen)
    shield = PolicyShield(solver, world_state=world_state)
    evaluation = shield.evaluate(chunk, obs)

    expected_map: dict[PolicyStressScenario, str] = {
        "nominal": "allow",
        "limit_clip": "clipped",
        "collision_block": "safe_stop",
        "torque_spike": "safe_stop",
        "nan_attack": "safe_stop",
    }
    expected = expected_map[scen]
    audit_passed = evaluation.verdict == expected

    doc: dict[str, object] = {
        "schema_version": "1",
        "robot": solver.chain.robot_name,
        "scenario": scen,
        "expected_verdict": expected,
        "audit_passed": audit_passed,
        "evaluation": evaluation.to_dict(),
    }
    if as_json:
        print(json.dumps(doc, indent=2, sort_keys=True))
    else:
        status = "PASS" if audit_passed else "FAIL"
        print(
            f"policy_shield_audit={status} scenario={scen} verdict={evaluation.verdict} "
            f"expected={expected} violations={len(evaluation.violations)} "
            f"latency_ms={evaluation.latency_ms:.3f}"
        )
    return SUCCESS if audit_passed else FAILURE


def _dataset_validate(path: Path, *, as_json: bool) -> int:
    """Validate a LeRobot v2.1 dataset directory with fail-closed exit status."""
    report = validate_lerobot_dataset(path)
    if as_json:
        print(json.dumps(report.to_dict(), indent=2, sort_keys=True))
    else:
        status = "VALID" if report.valid else "INVALID"
        print(
            f"lerobot_dataset={status} version={report.codebase_version or 'unknown'} "
            f"episodes={report.total_episodes} frames={report.total_frames} "
            f"errors={len(report.errors)}"
        )
        for err in report.errors:
            print(f"error: {err}", file=sys.stderr)
    return SUCCESS if report.valid else FAILURE


def _as_visibility(raw: str) -> AssetVisibility:
    if raw == "workspace":
        return "workspace"
    if raw == "community":
        return "community"
    return "local"


def _design_init_so101(
    out_dir: Path,
    *,
    visibility: str,
    workspace_id: str | None,
    as_json: bool,
) -> int:
    try:
        loaded = write_so101_reference_design(
            out_dir,
            visibility=_as_visibility(visibility),
            owner_workspace_id=workspace_id,
        )
    except Exception as error:
        print(f"error: failed to create SO-101 design: {error}", file=sys.stderr)
        return FAILURE
    summary = loaded.to_summary_dict()
    if as_json:
        print(json.dumps(summary, indent=2, sort_keys=True))
    else:
        print(
            f"design={loaded.manifest.qualified_ref} out={loaded.root_dir} "
            f"joints={len(loaded.tree.actuated_joints)}"
        )
    return SUCCESS


def _design_import(
    source: Path,
    *,
    out_dir: Path,
    design_id: str | None,
    name: str | None,
    archetype: str | None,
    visibility: str,
    workspace_id: str | None,
    overwrite: bool,
    as_json: bool,
) -> int:
    arch: DesignArchetype | None = (
        "arm"
        if archetype == "arm"
        else "bimanual"
        if archetype == "bimanual"
        else "amr_diff"
        if archetype == "amr_diff"
        else "amr_skid"
        if archetype == "amr_skid"
        else "mobile_manipulator"
        if archetype == "mobile_manipulator"
        else "gimbal"
        if archetype == "gimbal"
        else "custom"
        if archetype == "custom"
        else None
    )
    try:
        loaded = import_urdf_design(
            source,
            out_dir,
            design_id=design_id,
            name=name,
            archetype=arch,
            visibility=_as_visibility(visibility),
            owner_workspace_id=workspace_id,
            overwrite=overwrite,
        )
    except (DesignPackageError, ValueError, OSError) as error:
        print(f"error: failed to import URDF design: {error}", file=sys.stderr)
        return FAILURE
    summary = loaded.to_summary_dict()
    if as_json:
        print(json.dumps(summary, indent=2, sort_keys=True))
    else:
        print(
            f"imported={loaded.manifest.qualified_ref} links={len(loaded.tree.links)} "
            f"joints={len(loaded.tree.actuated_joints)} meshes={len(loaded.visual_mesh_files)}"
        )
    return SUCCESS


def _design_check(path: Path, *, forge_smoke: bool, as_json: bool) -> int:
    report = validate_robot_design(path, run_forge_smoke=forge_smoke)
    if as_json:
        print(json.dumps(report.to_dict(), indent=2, sort_keys=True))
    else:
        status = "VALID" if report.valid else "INVALID"
        print(
            f"design_check={status} ref={report.qualified_ref or 'unknown'} "
            f"forge_smoke={report.forge_smoke_passed} errors={len(report.errors)}"
        )
        for err in report.errors:
            print(f"error: {err}", file=sys.stderr)
    return SUCCESS if report.valid else FAILURE


def _design_list(
    *,
    library_root: Path | None,
    workspace_id: str | None,
    visibility: str | None,
    as_json: bool,
) -> int:
    provider = LocalFsLibraryProvider(library_root)
    ctx = LibraryAccessContext(workspace_id=workspace_id)
    vis_filter = _as_visibility(visibility) if visibility is not None else None
    entries = provider.list_entries(ctx, kind="robot_design", visibility=vis_filter)
    if as_json:
        print(
            json.dumps(
                {"count": len(entries), "entries": [e.to_dict() for e in entries]},
                indent=2,
                sort_keys=True,
            )
        )
    else:
        print(f"design_count={len(entries)}")
        for e in entries:
            print(f"ref={e.ref} archetype={e.archetype_or_category} visibility={e.visibility}")
    return SUCCESS


def _design_publish(
    path: Path,
    *,
    visibility: str,
    workspace_id: str | None,
    library_root: Path | None,
    forge_smoke: bool,
    registry_out: Path | None,
    as_json: bool,
) -> int:
    provider = LocalFsLibraryProvider(library_root)
    target_vis: Literal["workspace", "community"] = (
        "workspace" if visibility == "workspace" else "community"
    )
    try:
        stored, entry_doc = provider.publish_design(
            path,
            target_visibility=target_vis,
            owner_workspace_id=workspace_id,
            run_forge_smoke=forge_smoke,
            registry_entry_out=registry_out,
        )
    except (LibraryError, DesignPackageError, ValueError, OSError) as error:
        print(f"error: design publish failed: {error}", file=sys.stderr)
        return FAILURE
    if as_json:
        print(json.dumps(entry_doc, indent=2, sort_keys=True))
    else:
        print(
            f"published={stored.manifest.qualified_ref} sha256={stored.sha256_digest[:12]} "
            f"dir={stored.root_dir}"
        )
    return SUCCESS


def _design_bind(
    design_target: str,
    *,
    out_path: Path | None,
    backend: str,
    physics_engine: str,
    actuator_model: str | None,
    library_root: Path | None,
    workspace_id: str | None,
    as_json: bool,
) -> int:
    candidate_dir = Path(design_target)
    try:
        if candidate_dir.is_dir() and (candidate_dir / "design.yaml").is_file():
            loaded = load_robot_design(candidate_dir)
        else:
            provider = LocalFsLibraryProvider(library_root)
            ctx = LibraryAccessContext(workspace_id=workspace_id)
            resolved = provider.resolve_design(design_target, ctx)
            if resolved is None:
                print(f"error: robot design {design_target!r} not found", file=sys.stderr)
                return FAILURE
            loaded = resolved
    except (LibraryError, DesignPackageError, OSError) as error:
        print(f"error: failed to load design {design_target!r}: {error}", file=sys.stderr)
        return FAILURE

    backend_mode: BackendMode = "hardware" if backend == "hardware" else "sim"
    phys: PhysicsEngine = (
        "kinematic"
        if physics_engine == "kinematic"
        else "pybullet"
        if physics_engine == "pybullet"
        else "mujoco"
    )
    cfg = generate_bound_robot_config(
        loaded,
        backend=backend_mode,
        physics_engine=phys,
        actuator_model=actuator_model,
    )
    report = verify_robot_design_binding(cfg, loaded)
    rendered_yaml = dump_robot_config_v2_yaml(cfg)
    if out_path is not None:
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_text(rendered_yaml, encoding="utf-8")

    if as_json:
        print(
            json.dumps(
                {
                    "design_ref": loaded.manifest.qualified_ref,
                    "written": str(out_path) if out_path is not None else None,
                    "verification": report.to_dict(),
                    "robot_yaml": rendered_yaml,
                },
                indent=2,
                sort_keys=True,
            )
        )
    elif out_path is not None:
        print(f"design_ref={loaded.manifest.qualified_ref}")
        print(f"written={out_path}")
        print(f"bound_joints={len(report.bound_joints)} bound_mounts={len(report.bound_mounts)}")
    else:
        print(rendered_yaml, end="")
    return SUCCESS if report.valid else FAILURE


def _deploy_plan(path: Path, *, as_json: bool) -> int:
    """Inspect a v2 or v3 hiyelx.yaml and output a deterministic local rollout plan."""
    try:
        machine_v3 = load_machine_config_v3(path)
    except ConfigurationError:
        try:
            robot_v2 = load_robot_config(path)
        except ConfigurationError:
            print("error: deploy plan failed: configuration is invalid", file=sys.stderr)
            return FAILURE
        plan_doc: dict[str, object] = {
            "schema_version": "2",
            "mode": "local_first",
            "machine_id": robot_v2.robot.id,
            "machine_name": robot_v2.robot.name,
            "backend": robot_v2.backend,
            "physics_engine": robot_v2.physics_engine,
            "rollout_tag": "local",
            "require_preflight_pass": True,
            "parts": [
                {
                    "id": "main",
                    "role": "main",
                    "components": len(robot_v2.components),
                    "fragments": 0,
                }
            ],
            "status": "ready",
        }
        part_count = 1
    else:
        plan_doc = {
            "schema_version": "3",
            "mode": "local_first",
            "workspace": machine_v3.topology.workspace,
            "location_path": list(machine_v3.topology.location_path),
            "machine_id": machine_v3.topology.machine_id,
            "machine_name": machine_v3.topology.machine_name,
            "backend": machine_v3.backend,
            "physics_engine": machine_v3.physics_engine,
            "rollout_tag": machine_v3.deployment.rollout_tag,
            "require_preflight_pass": machine_v3.deployment.require_preflight_pass,
            "auto_rollback_on_safe_stop": machine_v3.deployment.auto_rollback_on_safe_stop,
            "maintenance_window": {
                "timezone": machine_v3.deployment.maintenance_window.timezone,
                "weekdays": list(machine_v3.deployment.maintenance_window.weekdays),
                "start_time": machine_v3.deployment.maintenance_window.start_time,
                "duration_minutes": machine_v3.deployment.maintenance_window.duration_minutes,
            },
            "parts": [
                {
                    "id": part.id,
                    "role": part.role,
                    "parent_part": part.parent_part,
                    "host": part.host,
                    "remote_machine": part.remote_machine,
                    "components": len(part.components),
                    "services": len(part.services),
                    "modules": len(part.modules),
                    "fragments": len(part.fragments),
                    "triggers": len(part.triggers),
                    "jobs": len(part.jobs),
                }
                for part in machine_v3.parts
            ],
            "status": "ready",
        }
        part_count = len(machine_v3.parts)

    if as_json:
        print(json.dumps(plan_doc, indent=2, sort_keys=True))
    else:
        print(f"schema_version={plan_doc['schema_version']}")
        print(f"machine_id={plan_doc['machine_id']}")
        print(f"rollout_tag={plan_doc['rollout_tag']}")
        print(f"parts={part_count}")
        print(f"status={plan_doc['status']}")
    return SUCCESS


def _deploy_provision_defaults(
    *,
    workspace: str,
    location_path: str,
    rollout_tag: str,
    default_fragment_ref: str | None,
    out_path: Path | None,
) -> int:
    segments = tuple(seg.strip() for seg in location_path.split("/") if seg.strip())
    try:
        spec = ZeroTouchProvisioningSpec(
            workspace=workspace,
            location_path=segments,
            rollout_tag=rollout_tag,
            default_fragment_ref=default_fragment_ref,
        )
    except Exception as error:
        print(f"error: invalid provisioning defaults: {error}", file=sys.stderr)
        return FAILURE

    rendered = json.dumps(spec.model_dump(mode="json"), indent=2, sort_keys=True)
    if out_path is not None:
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_text(rendered + "\n", encoding="utf-8")
        print(f"written={out_path}")
    else:
        print(rendered)
    return SUCCESS


def _deploy_systemd(
    *,
    config_path: Path,
    host: str,
    user: str,
    port: int,
    service_name: str,
    remote_dir: str,
    identity_file: Path | None,
    hiyelx_bin: str,
    auto_rollback: bool,
    dry_run: bool,
    use_sudo: bool,
    as_json: bool,
) -> int:
    try:
        cfg = SystemdDeployConfig(
            host=host,
            config_path=config_path,
            user=user,
            port=port,
            service_name=service_name,
            remote_dir=remote_dir,
            ssh_identity_file=identity_file,
            hiyelx_bin=hiyelx_bin,
            auto_rollback=auto_rollback,
            dry_run=dry_run,
            use_sudo=use_sudo,
        )
    except DeployError as error:
        print(f"error: invalid deploy configuration: {error}", file=sys.stderr)
        return FAILURE

    report = LinuxSystemdDeployer().deploy(cfg)
    if as_json:
        print(json.dumps(report.to_dict(), indent=2, sort_keys=True))
    else:
        print(f"succeeded={'yes' if report.succeeded else 'no'}")
        print(f"host={report.host}")
        print(f"service={report.service_name}")
        if report.release_id:
            print(f"release={report.release_id}")
        if report.dry_run:
            print("mode=dry_run")
        if report.rolled_back:
            print("rolled_back=yes")
        if report.error:
            print(f"error={report.error}", file=sys.stderr)
    return SUCCESS if report.succeeded else FAILURE


def _deploy_rollback(
    *,
    host: str,
    user: str,
    port: int,
    service_name: str,
    remote_dir: str,
    identity_file: Path | None,
    use_sudo: bool,
    as_json: bool,
) -> int:
    try:
        cfg = SystemdDeployConfig(
            host=host,
            user=user,
            port=port,
            service_name=service_name,
            remote_dir=remote_dir,
            ssh_identity_file=identity_file,
            use_sudo=use_sudo,
        )
    except DeployError as error:
        print(f"error: invalid rollback configuration: {error}", file=sys.stderr)
        return FAILURE

    report = LinuxSystemdDeployer().rollback(cfg)
    if as_json:
        print(json.dumps(report.to_dict(), indent=2, sort_keys=True))
    else:
        print(f"succeeded={'yes' if report.succeeded else 'no'}")
        print(f"rolled_back={'yes' if report.rolled_back else 'no'}")
        if report.previous_release:
            print(f"restored={report.previous_release}")
        if report.error:
            print(f"error={report.error}", file=sys.stderr)
    return SUCCESS if report.succeeded else FAILURE


def _mcp_serve(
    *,
    allow_mutations: bool,
    capability_token: str | None,
    print_tools: bool,
    as_json: bool,
) -> int:
    try:
        policy = (
            McpCapabilityPolicy(
                capability_token=capability_token,
                allow_mutations=allow_mutations,
            )
            if capability_token is not None
            else McpCapabilityPolicy(allow_mutations=allow_mutations)
        )
    except ValueError as error:
        print(f"error: invalid MCP policy: {error}", file=sys.stderr)
        return FAILURE

    server = HiyelxMcpServer(policy=policy)
    if print_tools:
        doc: dict[str, object] = {
            "allow_mutations": policy.allow_mutations,
            "token_hint": policy.token_hint,
            "tools": server.list_tools(),
        }
        if as_json:
            print(json.dumps(doc, indent=2, sort_keys=True))
        else:
            print(f"mcp=hiyelx-mcp allow_mutations={'yes' if policy.allow_mutations else 'no'}")
            for tool in server.list_tools():
                print(f"tool={tool['name']}")
        return SUCCESS

    print(
        f"hiyelx-mcp ready token_hint={policy.token_hint} "
        f"allow_mutations={'yes' if policy.allow_mutations else 'no'}",
        file=sys.stderr,
    )
    asyncio.run(server.serve_text_streams(sys.stdin, sys.stdout))
    return SUCCESS


def _connect_init(
    output_dir: Path,
    *,
    machine_name: str,
    address: str | None,
    key_file: Path | None,
    arm_id: str,
    gripper_id: str,
    install_source: Literal["pypi", "github", "local"] = "pypi",
    local_hiyelx_path: str | None = None,
    environment_file: Path | None = None,
    robot_config_file: Path | None = None,
    overwrite: bool,
    as_json: bool,
) -> int:
    try:
        result = scaffold_connect_workspace(
            output_dir,
            machine_name=machine_name,
            address=address,
            key_file=key_file,
            arm_id=arm_id,
            gripper_id=gripper_id,
            install_source=install_source,
            local_hiyelx_path=local_hiyelx_path,
            environment_file=environment_file,
            robot_config_file=robot_config_file,
            overwrite=overwrite,
        )
    except (ConnectKitError, OSError) as error:
        if as_json:
            print(json.dumps({"error": str(error), "ok": False}, indent=2, sort_keys=True))
        else:
            print(f"error: connect init failed: {error}", file=sys.stderr)
        return FAILURE

    if as_json:
        print(json.dumps({"ok": True, **result.to_dict()}, indent=2, sort_keys=True))
    else:
        print(f"workspace={result.output_dir}")
        print(f"machine={result.machine_name}")
        print(f"address={result.address}")
        print(f"install_source={result.install_source}")
        print(f"api_key_file={result.api_key_path}")
        if result.pyproject_path is not None:
            print(f"pyproject_file={result.pyproject_path}")
        if result.environment_path is not None:
            print(f"environment_file={result.environment_path}")
        print(f"credentials={'live' if result.has_live_credentials else 'placeholder'}")
        print(f"files={len(result.created_files)}")
    return SUCCESS


def _connect_check(
    target: str | None,
    *,
    key_file: Path | None,
    address: str | None,
    as_json: bool,
) -> int:
    try:
        report = asyncio.run(
            check_machine_connection(
                target,
                key_file=key_file,
                address=address,
            )
        )
    except (ConnectKitError, OSError) as error:
        if as_json:
            print(
                json.dumps(
                    {"connected": False, "error": str(error)},
                    indent=2,
                    sort_keys=True,
                )
            )
        else:
            print(f"not connected: {error}", file=sys.stderr)
        return FAILURE

    if as_json:
        print(json.dumps(report.to_dict(), indent=2, sort_keys=True))
    else:
        print(f"connected to {report.address}")
        print(f"transport={report.transport}")
        print(f"machine={report.machine_id} ({report.machine_name})")
        print(f"resources={','.join(report.resources) if report.resources else 'none'}")
        print(f"frames={','.join(report.target_frames) if report.target_frames else 'none'}")
        print(f"world_objects={report.world_object_count}")
        print(f"latency_ms={report.latency_ms:.2f}")
    return SUCCESS


def _route_validate(route_path: Path, *, as_json: bool) -> int:
    try:
        spec = load_motion_route(route_path)
    except (MotionRouteError, OSError) as error:
        if as_json:
            print(json.dumps({"error": str(error), "valid": False}, indent=2, sort_keys=True))
        else:
            print(f"error: route validation failed: {error}", file=sys.stderr)
        return FAILURE

    if as_json:
        print(
            json.dumps(
                {
                    "max_speed": spec.max_speed,
                    "name": spec.name,
                    "profile": spec.profile,
                    "route_id": spec.route_id,
                    "step_count": len(spec.steps),
                    "target_frame": spec.target_frame,
                    "valid": True,
                },
                indent=2,
                sort_keys=True,
            )
        )
    else:
        print("route=valid")
        print(f"route_id={spec.route_id}")
        print(f"steps={len(spec.steps)}")
        print(f"profile={spec.profile}")
    return SUCCESS


def _route_run(
    route_path: Path,
    *,
    target: str | None,
    key_file: Path | None,
    address: str | None,
    realtime: bool,
    as_json: bool,
) -> int:
    async def _execute() -> dict[str, object]:
        spec = load_motion_route(route_path)
        resolved_target, resolved_key, transport = resolve_connection_target(
            target,
            key_file=key_file,
            address=address,
        )
        async with await Machine.connect(
            resolved_target,
            api_key_file=resolved_key if transport == "loopback" else None,
        ) as machine:
            report = await execute_motion_route(machine, spec, realtime=realtime)
            return {"address": machine.address, "transport": transport, **report.to_dict()}

    try:
        doc = asyncio.run(_execute())
    except (MotionRouteError, MachineClientError, ConnectKitError, OSError) as error:
        if as_json:
            print(json.dumps({"error": str(error), "passed": False}, indent=2, sort_keys=True))
        else:
            print(f"error: route execution failed: {error}", file=sys.stderr)
        return FAILURE

    if as_json:
        print(json.dumps(doc, indent=2, sort_keys=True))
    else:
        print(f"route={doc['route_id']}")
        print(f"address={doc['address']}")
        print(f"steps={doc['steps_executed']}/{doc['total_steps']}")
        print(f"passed={str(bool(doc['passed'])).lower()}")
        print(f"duration_ms={doc['duration_ms']}")
    return SUCCESS if bool(doc["passed"]) else FAILURE


def _resolve_hil_design_and_config(
    design_spec: str,
    temp_root: Path,
) -> tuple[LoadedRobotDesign, RobotConfig]:
    normalized = design_spec.strip().lower()
    if normalized in {"so-101", "so101", "community/lerobot/so-101@2.0.0"}:
        design = write_lerobot_so101_twin(temp_root / "so-101")
        return design, generate_so101_feetech_config(design, backend="sim")
    if normalized in {"ur5e", "community/universal-robots/ur5e@2.0.0"}:
        design = write_ur5e_twin(temp_root / "ur5e")
        return design, generate_bound_robot_config(
            design,
            backend="sim",
            physics_engine="mujoco",
        )
    design_path = Path(design_spec)
    design = load_robot_design(design_path)
    return design, generate_bound_robot_config(
        design,
        backend="sim",
        physics_engine="mujoco",
    )


def _hil_compare(
    trace_path: Path,
    *,
    design_spec: str,
    profile_path: Path | None,
    max_rmse_deg: float,
    out_path: Path | None,
    as_markdown: bool,
    as_json: bool,
) -> int:
    if not is_mujoco_available():
        msg = "HIYELX Forge requires MuJoCo. Install optional extra: uv sync --extra mujoco"
        if as_json:
            print(json.dumps({"error": msg, "passed": False}, indent=2, sort_keys=True))
        else:
            print(f"error: {msg}", file=sys.stderr)
        return FAILURE

    try:
        trace = load_hil_trace(trace_path)
        override_profile: PhysicsProfile | None = (
            load_physics_profile(profile_path) if profile_path is not None else None
        )
        with tempfile.TemporaryDirectory(prefix="hiyelx_hil_") as tmp:
            design, cfg = _resolve_hil_design_and_config(design_spec, Path(tmp))
            report = compare_trace_in_forge(
                trace,
                cfg,
                design=design,
                physics_profile=override_profile,
                max_rmse_deg=max_rmse_deg,
            )
    except (
        HilCalibrationError,
        DesignPackageError,
        PhysicsProfileError,
        ConfigurationError,
        OSError,
    ) as error:
        if as_json:
            print(json.dumps({"error": str(error), "passed": False}, indent=2, sort_keys=True))
        else:
            print(f"error: hil-compare failed: {error}", file=sys.stderr)
        return FAILURE

    if out_path is not None:
        out_path.parent.mkdir(parents=True, exist_ok=True)
        if out_path.suffix.lower() == ".md":
            out_path.write_text(report.to_markdown(), encoding="utf-8")
        else:
            out_path.write_text(
                json.dumps(report.to_dict(), indent=2, sort_keys=True) + "\n",
                encoding="utf-8",
            )

    if as_json:
        print(json.dumps(report.to_dict(), indent=2, sort_keys=True))
    elif as_markdown:
        print(report.to_markdown(), end="")
    else:
        print(f"robot_id={report.robot_id}")
        print(f"profile={report.profile_name} ({report.provenance_source})")
        print(f"samples={report.sample_count}")
        print(f"overall_position_rmse_deg={report.overall_position_rmse_deg:.4f}")
        print(f"worst_joint={report.worst_joint} ({report.worst_joint_rmse_deg:.4f} deg)")
        print(f"mean_estimated_lag_ms={report.mean_estimated_lag_ms:.2f}")
        print(f"passed={str(report.passed).lower()}")
    return SUCCESS if report.passed else FAILURE


def _sysid_calibrate(
    trace_path: Path,
    *,
    design_spec: str,
    profile_path: Path | None,
    iterations: int,
    max_rmse_deg: float,
    out_profile: Path | None,
    out_report: Path | None,
    as_json: bool,
) -> int:
    if not is_mujoco_available():
        msg = "HIYELX SysID requires MuJoCo. Install optional extra: uv sync --extra mujoco"
        if as_json:
            print(json.dumps({"error": msg, "improved": False}, indent=2, sort_keys=True))
        else:
            print(f"error: {msg}", file=sys.stderr)
        return FAILURE

    try:
        trace = load_hil_trace(trace_path)
        baseline_profile: PhysicsProfile | None = (
            load_physics_profile(profile_path) if profile_path is not None else None
        )
        with tempfile.TemporaryDirectory(prefix="hiyelx_sysid_") as tmp:
            design, cfg = _resolve_hil_design_and_config(design_spec, Path(tmp))
            result = calibrate_physics_profile_sysid(
                trace,
                cfg,
                design=design,
                baseline_profile=baseline_profile,
                max_iterations=iterations,
                max_rmse_deg=max_rmse_deg,
            )
    except (
        HilCalibrationError,
        DesignPackageError,
        PhysicsProfileError,
        ConfigurationError,
        OSError,
    ) as error:
        if as_json:
            print(json.dumps({"error": str(error), "improved": False}, indent=2, sort_keys=True))
        else:
            print(f"error: sysid failed: {error}", file=sys.stderr)
        return FAILURE

    if out_profile is not None:
        out_profile.parent.mkdir(parents=True, exist_ok=True)
        out_profile.write_text(
            dump_physics_profile_yaml(result.calibrated_profile),
            encoding="utf-8",
        )
    if out_report is not None:
        out_report.parent.mkdir(parents=True, exist_ok=True)
        out_report.write_text(
            json.dumps(result.to_dict(), indent=2, sort_keys=True) + "\n",
            encoding="utf-8",
        )

    if as_json:
        print(json.dumps(result.to_dict(), indent=2, sort_keys=True))
    else:
        print(f"robot_id={result.calibrated_report.robot_id}")
        print(
            f"baseline_rmse_deg={result.baseline_report.overall_position_rmse_deg:.4f}"
        )
        print(
            f"calibrated_rmse_deg={result.calibrated_report.overall_position_rmse_deg:.4f}"
        )
        print(f"rmse_reduction_pct={result.rmse_reduction_pct:.2f}")
        print(f"evaluations={result.evaluations_run}")
        print(f"provenance={result.calibrated_profile.provenance.source}")
        if out_profile is not None:
            print(f"out_profile={out_profile}")
    return SUCCESS


def _state_line(label: str, state: motor_pb2.MotorState) -> str:
    return (
        f"state={label} position={state.angular_position_radians:.3f} "
        f"velocity={state.angular_velocity_radians_per_second:.3f}"
    )


if __name__ == "__main__":
    raise SystemExit(main())
