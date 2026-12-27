"""Local-first Python SDK Connect Kit (`hiyelx connect init` & `hiyelx connect check`).

Scaffolds a ready-to-run local Python workspace (`api-key.json`, `helpers.py`,
`machine_app.py`, `.gitignore`, `README.md`) and verifies live connectivity against
either a running HIYELX StudioHost loopback bridge (`127.0.0.1:<port>`) or a local
`robot.yaml` / `hiyelx.yaml` configuration.
"""

from __future__ import annotations

import contextlib
import json
import os
import re
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Literal

from hiyelx.client import (
    Machine,
    MachineClientError,
    MachineConnectionError,
    parse_api_key_file_details,
)
from hiyelx.config.v2 import load_robot_config
from hiyelx.environment import (
    EnvironmentConfigError,
    default_starter_environment_yaml,
    dump_working_environment_yaml,
    load_working_environment,
)

InstallSource = Literal["pypi", "github", "local"]

_IDENTIFIER_PATTERN = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$")
_SLUG_NON_ALNUM = re.compile(r"[^a-z0-9]+")
_DEFAULT_LOOPBACK_ADDRESS = "http://127.0.0.1:8765"
_PLACEHOLDER_KEY = "paste-your-local-api-key-here"
_DEFAULT_GITHUB_REPO_URL = "git+https://github.com/ulasusakli/hiyelx.git"
_DEFAULT_LOCAL_HIYELX_PATH = "/path/to/hiyelx"


class ConnectKitError(Exception):
    """Raised when scaffolding or validating a HIYELX Python Connect workspace fails."""


@dataclass(frozen=True, slots=True)
class ConnectScaffoldResult:
    """Result summary produced by `scaffold_connect_workspace`."""

    output_dir: Path
    machine_name: str
    address: str
    api_key_path: Path
    has_live_credentials: bool
    created_files: tuple[Path, ...]
    install_source: InstallSource = "pypi"
    pyproject_path: Path | None = None
    environment_path: Path | None = None
    robot_config_path: Path | None = None

    def to_dict(self) -> dict[str, object]:
        payload: dict[str, object] = {
            "address": self.address,
            "api_key_path": str(self.api_key_path),
            "created_files": [str(path) for path in self.created_files],
            "has_live_credentials": self.has_live_credentials,
            "install_source": self.install_source,
            "machine_name": self.machine_name,
            "output_dir": str(self.output_dir),
        }
        if self.pyproject_path is not None:
            payload["pyproject_path"] = str(self.pyproject_path)
        if self.environment_path is not None:
            payload["environment_path"] = str(self.environment_path)
        if self.robot_config_path is not None:
            payload["robot_config_path"] = str(self.robot_config_path)
        return payload


@dataclass(frozen=True, slots=True)
class ConnectCheckResult:
    """Typed handshake diagnostics returned by `check_machine_connection`."""

    connected: bool
    address: str
    transport: Literal["loopback", "local_yaml"]
    machine_id: str
    machine_name: str
    resources: tuple[str, ...]
    target_frames: tuple[str, ...]
    world_object_count: int
    safe_stopped: bool
    latency_ms: float

    def to_dict(self) -> dict[str, object]:
        return {
            "address": self.address,
            "connected": self.connected,
            "latency_ms": round(self.latency_ms, 2),
            "machine_id": self.machine_id,
            "machine_name": self.machine_name,
            "resources": list(self.resources),
            "safe_stopped": self.safe_stopped,
            "target_frames": list(self.target_frames),
            "transport": self.transport,
            "world_object_count": self.world_object_count,
        }


def _validate_component_id(value: str, *, field_name: str) -> str:
    cleaned = value.strip()
    if not cleaned or _IDENTIFIER_PATTERN.fullmatch(cleaned) is None:
        raise ConnectKitError(
            f"{field_name} must be a valid identifier (alphanumeric, '-', '_', '.')"
        )
    return cleaned


def _write_secure_json(path: Path, payload: dict[str, object]) -> None:
    if path.is_symlink():
        raise ConnectKitError(f"Refusing to overwrite symlinked credentials file: {path}")
    rendered = json.dumps(payload, indent=2, sort_keys=True) + "\n"
    path.write_text(rendered, encoding="utf-8")
    with contextlib.suppress(OSError):
        os.chmod(path, 0o600)


def _slugify_project_name(raw: str) -> str:
    slug = _SLUG_NON_ALNUM.sub("-", raw.strip().lower()).strip("-")
    if not slug:
        return "hiyelx-machine-app"
    if not slug[0].isalpha():
        slug = f"hiyelx-{slug}"
    return slug[:64]


def _render_pyproject_toml(
    *,
    project_slug: str,
    machine_name: str,
    install_source: InstallSource,
    local_hiyelx_path: str | None = None,
) -> str:
    safe_desc = machine_name.replace("\\", "\\\\").replace('"', '\\"')
    if install_source == "github":
        dep_line = f'    "hiyelx @ {_DEFAULT_GITHUB_REPO_URL}",'
        uv_sources = ""
    elif install_source == "local":
        resolved_local = (local_hiyelx_path or "").strip() or _DEFAULT_LOCAL_HIYELX_PATH
        escaped_local = resolved_local.replace("\\", "\\\\").replace('"', '\\"')
        dep_line = '    "hiyelx",'
        uv_sources = (
            "\n[tool.uv.sources]\n"
            f'hiyelx = {{ path = "{escaped_local}", editable = true }}\n'
        )
    else:
        dep_line = '    "hiyelx>=2.0.0",'
        uv_sources = ""

    return (
        "[project]\n"
        f'name = "{project_slug}"\n'
        'version = "0.1.0"\n'
        f'description = "HIYELX local-first robotics project for {safe_desc}"\n'
        'requires-python = ">=3.12"\n'
        "dependencies = [\n"
        f"{dep_line}\n"
        "]\n"
        f"{uv_sources}"
    )


def _render_helpers_py(*, arm_id: str, gripper_id: str) -> str:
    return f'''"""Local-first connection & 3D WorldState helpers generated by HIYELX Connect Kit.

Run this file directly to verify your local connection:
    uv run python helpers.py
"""

from __future__ import annotations

import asyncio
import sys
from collections.abc import Awaitable, Callable
from pathlib import Path
from typing import TypeVar

from hiyelx import Machine, MachineClientError, WorkingEnvironmentSpec

T = TypeVar("T")

KEY_FILE = Path(__file__).resolve().parent / "api-key.json"
ENV_FILE = Path(__file__).resolve().parent / "environment.yaml"
ARM = {arm_id!r}
GRIPPER = {gripper_id!r}


async def connect(
    address: str | None = None,
    *,
    key_file: Path = KEY_FILE,
) -> Machine:
    """Connect to the local HIYELX StudioHost (via api-key.json) or a local robot.yaml."""
    if address is not None and address.strip().endswith((".yaml", ".yml")):
        return await Machine.connect(address)
    return await Machine.connect(address, api_key_file=key_file)


async def load_environment(
    machine: Machine,
    *,
    env_file: Path = ENV_FILE,
    clear_existing: bool = True,
) -> WorkingEnvironmentSpec:
    """Load the project's `environment.yaml` into the live 3D Operate stage & planner."""
    return await machine.world.load_environment(env_file, clear_existing=clear_existing)


async def retry(
    what: str,
    factory: Callable[[], Awaitable[T]],
    *,
    attempts: int = 4,
    delay_s: float = 0.4,
) -> T:
    """Retry a transient local RPC call cleanly."""
    last_error: Exception | None = None
    for idx in range(attempts):
        try:
            return await factory()
        except Exception as exc:  # noqa: BLE001
            last_error = exc
            print(f"  [retry] {{what}}: attempt {{idx + 1}}/{{attempts}} ({{type(exc).__name__}})")
            await asyncio.sleep(delay_s)
    assert last_error is not None
    raise last_error


async def show_box(
    machine: Machine,
    seq: int,
    x: float,
    y: float,
    z: float,
    *,
    size_m: float = 0.08,
    color: str = "#3b82f6",
) -> None:
    """Place a live 3D box at (x, y, z) meters in the world frame."""
    await machine.world.set_box(
        f"box-{{seq}}",
        x,
        y,
        z,
        size_m=(size_m, size_m, size_m),
        parent="world",
        color=color,
        label=f"Box {{seq}}",
    )


async def attach_box(
    machine: Machine,
    seq: int,
    *,
    parent: str = GRIPPER,
    box_height_m: float = 0.08,
    color: str = "#f59e0b",
) -> None:
    """Attach a live 3D box to the gripper frame so it rides the arm in real time."""
    await machine.world.attach_box(
        f"box-{{seq}}",
        parent=parent,
        z_offset_m=box_height_m / 2.0,
        size_m=(box_height_m, box_height_m, box_height_m),
        color=color,
        label=f"Box {{seq}} (Attached)",
    )


async def clear_boxes(machine: Machine) -> None:
    """Remove all dynamic boxes from the 3D scene."""
    await machine.world.clear()


async def _verify_cli(target: str | None = None) -> int:
    try:
        async with await connect(target) as machine:
            state = await machine.state()
            frames = await machine.motion.frames()
            print(
                f"connected to {{machine.address}} "
                f"(machine={{state.machine_id}}, resources={{len(state.resources)}}, "
                f"frames={{len(frames)}})"
            )
            return 0
    except MachineClientError as exc:
        print(f"not connected: {{exc}}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    arg_target = sys.argv[1] if len(sys.argv) > 1 else None
    raise SystemExit(asyncio.run(_verify_cli(arg_target)))
'''


def _render_machine_app_py(*, machine_name: str, arm_id: str, gripper_id: str) -> str:
    return f'''"""One-command Python controller for {machine_name} (HIYELX Local-First SDK).

Usage:
    uv run python machine_app.py resources
    uv run python machine_app.py env
    uv run python machine_app.py wave
    uv run python machine_app.py stack
    uv run python machine_app.py zero
"""

from __future__ import annotations

import asyncio
import sys
from collections.abc import Awaitable, Callable

from helpers import (
    ARM,
    ENV_FILE,
    GRIPPER,
    attach_box,
    clear_boxes,
    connect,
    load_environment,
    show_box,
)
from hiyelx import Machine


class MachineApp:
    """High-level verb dispatcher over `hiyelx.Machine`."""

    def __init__(self, machine: Machine) -> None:
        self.machine = machine

    async def resources(self) -> None:
        """List resources and controllable frames exposed by the machine."""
        names = await self.machine.resources()
        frames = await self.machine.motion.frames()
        print("Resources:", ", ".join(names) if names else "(none)")
        print("Frames:", ", ".join(frames) if frames else "(none)")

    async def env(self) -> None:
        """Load `environment.yaml` into the live 3D Operate stage & collision planner."""
        spec = await load_environment(self.machine, env_file=ENV_FILE)
        print(
            f"loaded {{ENV_FILE.name}}: {{len(spec.workpieces)}} workpiece(s), "
            f"{{len(spec.obstacles)}} obstacle(s), {{len(spec.zones)}} zone(s)"
        )

    async def wave(self) -> None:
        """Move the arm smoothly to a safe wave pose."""
        arm = self.machine.arm(ARM)
        await arm.move_joints([0, -45, -30, 0, 60, 0], label="wave")
        print("moved arm to wave pose")

    async def zero(self) -> None:
        """Return all arm joints to zero."""
        await self.machine.arm(ARM).zero()
        print("returned arm to zero pose")

    async def grip(self) -> None:
        """Close the gripper and attach a live payload box to its frame."""
        await self.machine.gripper(GRIPPER).close()
        await attach_box(self.machine, 1, parent=GRIPPER)
        print("closed gripper and attached box-1")

    async def release(self) -> None:
        """Open the gripper and place box-1 down on the world table."""
        await self.machine.gripper(GRIPPER).open()
        await show_box(self.machine, 1, 0.34, 0.08, 0.04)
        print("opened gripper and placed box-1 on world")

    async def stack(self) -> None:
        """Demo routine: spawn a pallet box, carry box-1 on the gripper, then stack."""
        await show_box(self.machine, 0, 0.34, -0.06, 0.04, color="#3b82f6")
        await self.machine.gripper(GRIPPER).close()
        await attach_box(self.machine, 1, parent=GRIPPER, color="#f59e0b")
        await self.machine.arm(ARM).move_joints([0, -35, -25, 0, 55, 0], label="stack_carry")
        await self.machine.gripper(GRIPPER).open()
        await show_box(self.machine, 1, 0.34, -0.06, 0.12, color="#f59e0b")
        print("stacked box-1 on top of box-0")

    async def clear(self) -> None:
        """Clear all dynamic 3D world boxes."""
        await clear_boxes(self.machine)
        print("cleared world boxes")


STEPS: dict[str, Callable[[MachineApp], Awaitable[None]]] = {{
    "resources": MachineApp.resources,
    "env": MachineApp.env,
    "wave": MachineApp.wave,
    "zero": MachineApp.zero,
    "grip": MachineApp.grip,
    "release": MachineApp.release,
    "stack": MachineApp.stack,
    "clear": MachineApp.clear,
}}


async def main(verb: str, target: str | None = None) -> int:
    step = STEPS.get(verb)
    if step is None:
        print(f"unknown step '{{verb}}'. steps: {{', '.join(STEPS)}}", file=sys.stderr)
        return 1
    async with await connect(target) as machine:
        app = MachineApp(machine)
        await step(app)
    return 0


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print(f"usage: python machine_app.py <step> [robot.yaml]   steps: {{', '.join(STEPS)}}")
        raise SystemExit(1)
    arg_verb = sys.argv[1]
    arg_target = sys.argv[2] if len(sys.argv) > 2 else None
    raise SystemExit(asyncio.run(main(arg_verb, arg_target)))
'''


def _render_readme(
    *,
    machine_name: str,
    output_dir_name: str,
    install_source: InstallSource,
) -> str:
    return f"""# {machine_name} — HIYELX Python Connect Workspace

Local-first Python application scaffolded by `hiyelx connect init` (SDK source: `{install_source}`).

## Project Layout

- `pyproject.toml` — `uv` project manifest pinned to HIYELX (`{install_source}`)
- `environment.yaml` — Working Environment v2 scene synced with Studio `Configure` & `Operate`
- `api-key.json` — Local StudioHost loopback capability token (`0600`, git-ignored)
- `helpers.py` — Connection, `load_environment(...)`, and 3D `WorldState` helpers
- `machine_app.py` — One-command CLI (`resources`, `env`, `wave`, `stack`, `clear`, `zero`)

## 1. Sync Dependencies & Start HIYELX Studio

```bash
uv sync
uv run hiyelx studio --web --port 8765 --write-credentials {output_dir_name}/api-key.json
```

(Or download `api-key.json` & `environment.yaml` directly from HIYELX Studio's **Connect** tab.)

## 2. Verify Live Machine Handshake

```bash
uv run hiyelx connect check {output_dir_name}
# or directly:
uv run python {output_dir_name}/helpers.py
```

## 3. Sync Working Environment & Drive 3D Operate from Python

Open the **Operate** tab in HIYELX Studio, then run:

```bash
uv run python {output_dir_name}/machine_app.py env
uv run python {output_dir_name}/machine_app.py resources
uv run python {output_dir_name}/machine_app.py wave
uv run python {output_dir_name}/machine_app.py stack
uv run python {output_dir_name}/machine_app.py clear
uv run python {output_dir_name}/machine_app.py zero
```

> `api-key.json` is listed in `.gitignore` and written with `0600` permissions so local
> loopback capability tokens are never committed accidentally.
"""


def scaffold_connect_workspace(
    output_dir: Path,
    *,
    machine_name: str = "HIYELX Machine",
    address: str | None = None,
    key_file: Path | None = None,
    arm_id: str = "arm-1",
    gripper_id: str = "gripper-1",
    install_source: InstallSource = "pypi",
    local_hiyelx_path: str | None = None,
    environment_file: Path | None = None,
    robot_config_file: Path | None = None,
    overwrite: bool = False,
) -> ConnectScaffoldResult:
    """Scaffold a local-first Python SDK workspace (`pyproject.toml`, `environment.yaml`, app)."""
    clean_name = machine_name.strip() or "HIYELX Machine"
    valid_arm = _validate_component_id(arm_id, field_name="arm_id")
    valid_gripper = _validate_component_id(gripper_id, field_name="gripper_id")
    if install_source not in {"pypi", "github", "local"}:
        raise ConnectKitError(
            f"install_source must be 'pypi', 'github', or 'local', got {install_source!r}."
        )
    target_dir = output_dir.expanduser().resolve()

    resolved_address = (address.strip() if address else "") or _DEFAULT_LOOPBACK_ADDRESS
    resolved_key = _PLACEHOLDER_KEY
    has_live_credentials = False

    if key_file is not None:
        try:
            parsed_key, parsed_addr = parse_api_key_file_details(key_file)
        except MachineConnectionError as exc:
            raise ConnectKitError(str(exc)) from exc
        resolved_key = parsed_key
        if not address and parsed_addr:
            resolved_address = parsed_addr
        has_live_credentials = True
    elif overwrite:
        existing_key_path = target_dir / "api-key.json"
        if existing_key_path.is_file() and not existing_key_path.is_symlink():
            try:
                parsed_key, parsed_addr = parse_api_key_file_details(existing_key_path)
            except MachineConnectionError:
                parsed_key, parsed_addr = _PLACEHOLDER_KEY, None
            if parsed_key != _PLACEHOLDER_KEY:
                resolved_key = parsed_key
                if not address and parsed_addr:
                    resolved_address = parsed_addr
                has_live_credentials = True

    if environment_file is not None:
        try:
            env_spec = load_working_environment(environment_file)
            env_yaml_content = dump_working_environment_yaml(env_spec)
        except (EnvironmentConfigError, OSError) as exc:
            raise ConnectKitError(f"Invalid environment file: {exc}") from exc
    else:
        existing_env_path = target_dir / "environment.yaml"
        preserved_env: str | None = None
        if overwrite and existing_env_path.is_file() and not existing_env_path.is_symlink():
            try:
                load_working_environment(existing_env_path)
                preserved_env = existing_env_path.read_text(encoding="utf-8")
            except (EnvironmentConfigError, OSError):
                preserved_env = None
        env_yaml_content = (
            preserved_env if preserved_env is not None else default_starter_environment_yaml()
        )

    robot_yaml_content: str | None = None
    if robot_config_file is not None:
        resolved_robot_path = robot_config_file.expanduser()
        if not resolved_robot_path.is_file():
            raise ConnectKitError(f"Robot config file not found: {resolved_robot_path}")
        try:
            load_robot_config(resolved_robot_path)
            robot_yaml_content = resolved_robot_path.read_text(encoding="utf-8")
        except Exception as exc:  # noqa: BLE001
            raise ConnectKitError(f"Invalid robot config file: {exc}") from exc

    planned_list: list[Path] = [
        target_dir / "pyproject.toml",
        target_dir / "environment.yaml",
        target_dir / "api-key.json",
        target_dir / "helpers.py",
        target_dir / "machine_app.py",
        target_dir / ".gitignore",
        target_dir / "README.md",
    ]
    robot_config_out: Path | None = None
    if robot_yaml_content is not None:
        robot_config_out = target_dir / "robot.yaml"
        planned_list.append(robot_config_out)
    planned_files = tuple(planned_list)

    if not overwrite:
        existing = [path for path in planned_files if path.exists() or path.is_symlink()]
        if existing:
            raise ConnectKitError(
                f"Target already contains {', '.join(p.name for p in existing)} "
                "(pass --overwrite to replace)"
            )

    target_dir.mkdir(parents=True, exist_ok=True)

    pyproject_path = target_dir / "pyproject.toml"
    pyproject_path.write_text(
        _render_pyproject_toml(
            project_slug=_slugify_project_name(clean_name),
            machine_name=clean_name,
            install_source=install_source,
            local_hiyelx_path=local_hiyelx_path,
        ),
        encoding="utf-8",
    )

    environment_path = target_dir / "environment.yaml"
    environment_path.write_text(env_yaml_content, encoding="utf-8")

    api_key_path = target_dir / "api-key.json"
    _write_secure_json(
        api_key_path,
        {
            "address": resolved_address,
            "key": resolved_key,
            "key_id": "machine-default",
        },
    )

    (target_dir / "helpers.py").write_text(
        _render_helpers_py(arm_id=valid_arm, gripper_id=valid_gripper),
        encoding="utf-8",
    )
    (target_dir / "machine_app.py").write_text(
        _render_machine_app_py(
            machine_name=clean_name,
            arm_id=valid_arm,
            gripper_id=valid_gripper,
        ),
        encoding="utf-8",
    )
    (target_dir / ".gitignore").write_text(
        "api-key.json\n.venv/\n__pycache__/\n*.pyc\n",
        encoding="utf-8",
    )
    (target_dir / "README.md").write_text(
        _render_readme(
            machine_name=clean_name,
            output_dir_name=target_dir.name,
            install_source=install_source,
        ),
        encoding="utf-8",
    )
    if robot_config_out is not None and robot_yaml_content is not None:
        robot_config_out.write_text(robot_yaml_content, encoding="utf-8")

    return ConnectScaffoldResult(
        output_dir=target_dir,
        machine_name=clean_name,
        address=resolved_address,
        api_key_path=api_key_path,
        has_live_credentials=has_live_credentials,
        created_files=planned_files,
        install_source=install_source,
        pyproject_path=pyproject_path,
        environment_path=environment_path,
        robot_config_path=robot_config_out,
    )


def resolve_connection_target(
    target: str | Path | None,
    *,
    key_file: Path | None,
    address: str | None,
) -> tuple[str | Path | None, Path | None, Literal["loopback", "local_yaml"]]:
    if target is None:
        resolved_key = key_file if key_file is not None else Path("api-key.json")
        return (address, resolved_key, "loopback")

    raw_text = str(target).strip()
    if raw_text.startswith(("http://", "https://")):
        return (raw_text, key_file, "loopback")

    candidate = Path(raw_text).expanduser()
    if candidate.is_dir():
        dir_key = candidate / "api-key.json"
        if key_file is not None:
            return (address, key_file, "loopback")
        if dir_key.is_file():
            return (address, dir_key, "loopback")
        for yaml_name in ("hiyelx.yaml", "robot.yaml", "robot/robot.yaml"):
            yaml_path = candidate / yaml_name
            if yaml_path.is_file():
                return (yaml_path, None, "local_yaml")
        return (address, dir_key, "loopback")

    if candidate.suffix.lower() == ".json":
        return (address, candidate, "loopback")

    if candidate.suffix.lower() in {".yaml", ".yml"}:
        return (candidate, None, "local_yaml")

    return (raw_text, key_file, "loopback")


async def check_machine_connection(
    target: str | Path | None = None,
    *,
    key_file: Path | None = None,
    address: str | None = None,
) -> ConnectCheckResult:
    """Verify end-to-end connectivity to a live HIYELX StudioHost or local robot.yaml."""
    resolved_target, resolved_key, transport = resolve_connection_target(
        target,
        key_file=key_file,
        address=address,
    )

    t0 = time.perf_counter()
    try:
        async with await Machine.connect(
            resolved_target,
            api_key_file=resolved_key if transport == "loopback" else None,
        ) as machine:
            state = await machine.state()
            resources = await machine.resources()
            frames = await machine.motion.frames()
            latency_ms = max(0.01, (time.perf_counter() - t0) * 1000.0)
            return ConnectCheckResult(
                connected=True,
                address=machine.address,
                transport=transport,
                machine_id=state.machine_id,
                machine_name=state.machine_name,
                resources=tuple(resources),
                target_frames=tuple(frames),
                world_object_count=len(state.world_objects),
                safe_stopped=state.safe_stopped,
                latency_ms=latency_ms,
            )
    except MachineClientError as exc:
        raise ConnectKitError(str(exc)) from exc
