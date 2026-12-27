"""Isolated subprocess entrypoint for running one verified `scenes/*.py` entry (ADR 0011).

Launched exclusively by `StudioHost`'s `LocalProjectRunner` after capability-authenticated
`POST /api/v1/project/run`. Reads the loopback URL and capability token strictly from
environment variables (never command-line arguments) and guarantees fail-closed
`safe_stop()` on error or termination.
"""

from __future__ import annotations

import asyncio
import contextlib
import importlib.util
import inspect
import os
import re
import signal
import stat
import sys
import time
from collections.abc import Callable
from pathlib import Path
from typing import cast

from hiyelx.client import Machine
from hiyelx.program import HiyelxProgram, RobotCell, SceneMetadata

_SCENE_REL_RE = re.compile(r"^scenes/[A-Za-z0-9][A-Za-z0-9_-]{0,47}\.py$")
_SYMBOL_RE = re.compile(r"^[A-Za-z][A-Za-z0-9_]{0,63}$")


def _resolve_verified_scene_file(project_root: Path, rel_file: str) -> Path:
    if _SCENE_REL_RE.fullmatch(rel_file) is None:
        raise ValueError(f"Invalid scene relative path: {rel_file!r}")
    root = project_root.resolve()
    scenes_dir = root / "scenes"
    dir_info = os.lstat(scenes_dir)
    if stat.S_ISLNK(dir_info.st_mode) or not stat.S_ISDIR(dir_info.st_mode):
        raise ValueError("scenes directory must be a real non-symlink directory.")
    if scenes_dir.resolve().parent != root:
        raise ValueError("scenes directory escapes project root.")

    leaf = rel_file.split("/", 1)[1]
    target = scenes_dir.resolve() / leaf
    file_info = os.lstat(target)
    if stat.S_ISLNK(file_info.st_mode) or not stat.S_ISREG(file_info.st_mode):
        raise ValueError(f"Scene file {rel_file!r} must be a regular non-symlink file.")
    if target.resolve().parent != scenes_dir.resolve():
        raise ValueError(f"Scene file {rel_file!r} escapes scenes directory.")
    return target.resolve()


def _load_scene_symbol(project_root: Path, rel_file: str, symbol: str) -> object:
    if _SYMBOL_RE.fullmatch(symbol) is None:
        raise ValueError(f"Invalid scene symbol name: {symbol!r}")
    target_path = _resolve_verified_scene_file(project_root, rel_file)

    root_str = str(project_root.resolve())
    if root_str not in sys.path:
        sys.path.insert(0, root_str)

    module_name = f"_hiyelx_user_scene_{target_path.stem}"
    spec = importlib.util.spec_from_file_location(module_name, target_path)
    if spec is None or spec.loader is None:
        raise RuntimeError(f"Unable to load Python module from {rel_file}")
    module = importlib.util.module_from_spec(spec)
    sys.modules[module_name] = module
    spec.loader.exec_module(module)

    if not hasattr(module, symbol):
        raise AttributeError(f"Symbol {symbol!r} not found in {rel_file}")
    return getattr(module, symbol)


async def _run_scene_async(
    *,
    project_root: Path,
    rel_file: str,
    symbol: str,
    address: str,
    capability: str,
    realtime: bool,
) -> int:
    raw_target: object = _load_scene_symbol(project_root, rel_file, symbol)
    machine = await Machine.connect(address, api_key=capability)

    async with machine:
        if isinstance(raw_target, type):
            if not issubclass(raw_target, HiyelxProgram):
                raise TypeError(
                    f"{rel_file}::{symbol} is a class but does not inherit HiyelxProgram."
                )
            program = raw_target()
            report = await program.run_program(
                machine,
                realtime=realtime,
                verbose=True,
            )
            if report.status != "completed":
                if report.error:
                    print(
                        f"Scene '{report.program_name}' {report.status}: {report.error}",
                        file=sys.stderr,
                    )
                return 1
            return 0

        if not callable(raw_target):
            raise TypeError(f"{rel_file}::{symbol} is neither a callable scene nor HiyelxProgram.")

        scene_callable = cast(Callable[[RobotCell], object], raw_target)
        meta = getattr(scene_callable, "__hiyelx_scene__", None)
        scene_name = meta.name if isinstance(meta, SceneMetadata) else symbol
        t0 = time.perf_counter()
        cell = await RobotCell.from_machine(machine, realtime=realtime, verbose=True)
        initial = await cell.state()
        await cell.begin_observe_run(
            scene_name,
            summary=(
                f"HIYELX scene '{scene_name}' ({rel_file}::{symbol}) "
                f"started on {initial.machine_name}"
            ),
        )
        print(
            f"HIYELX Scene '{scene_name}' · {rel_file}::{symbol} · "
            f"machine={initial.machine_name} realtime={'on' if cell.realtime else 'off'}",
            flush=True,
        )
        try:
            outcome = scene_callable(cell)
            if inspect.isawaitable(outcome):
                await cast(asyncio.Future[object], outcome)
        except (asyncio.CancelledError, KeyboardInterrupt):
            with contextlib.suppress(Exception):
                await cell.safe_stop(reason=f"Scene '{scene_name}' aborted by operator")
            with contextlib.suppress(Exception):
                await cell.finish_observe_run(
                    "aborted",
                    summary=f"Scene '{scene_name}' aborted by operator",
                    fault_code="OPERATOR_ABORT",
                )
            return 130
        except Exception as exc:  # noqa: BLE001
            with contextlib.suppress(Exception):
                await cell.safe_stop(reason=f"Scene '{scene_name}' error: {exc}")
            with contextlib.suppress(Exception):
                await cell.finish_observe_run(
                    "failed",
                    summary=f"Scene '{scene_name}' failed: {exc}",
                    fault_code="MOTION_COLLISION"
                    if "collision" in str(exc).lower()
                    else "PROGRAM_FAILED",
                )
            print(f"Scene '{scene_name}' failed: {exc}", file=sys.stderr, flush=True)
            return 1

        elapsed_s = round(time.perf_counter() - t0, 3)
        await cell.finish_observe_run(
            "completed",
            summary=f"Scene '{scene_name}' completed cleanly in {elapsed_s:.2f}s",
        )
        print(f"Scene '{scene_name}' completed cleanly in {elapsed_s:.2f}s.", flush=True)
        return 0


def main(argv: list[str] | None = None) -> int:
    args = list(sys.argv[1:] if argv is None else argv)
    fast = False
    positional: list[str] = []
    for tok in args:
        if tok == "--fast":
            fast = True
        else:
            positional.append(tok)

    if len(positional) != 2:
        print(
            "Usage: python -m hiyelx.studio.scene_runner <scenes/file.py> <symbol> [--fast]",
            file=sys.stderr,
        )
        return 2

    rel_file, symbol = positional
    address = os.environ.get("HIYELX_MACHINE_ADDRESS", "").strip()
    capability = os.environ.get("HIYELX_STUDIO_CAPABILITY", "").strip()
    if not address or not capability:
        print("Missing HIYELX_MACHINE_ADDRESS or HIYELX_STUDIO_CAPABILITY.", file=sys.stderr)
        return 2

    def _handle_sigterm(_signum: int, _frame: object) -> None:
        raise KeyboardInterrupt

    signal.signal(signal.SIGTERM, _handle_sigterm)

    try:
        return asyncio.run(
            _run_scene_async(
                project_root=Path.cwd(),
                rel_file=rel_file,
                symbol=symbol,
                address=address,
                capability=capability,
                realtime=not fast,
            )
        )
    except KeyboardInterrupt:
        return 130
    except Exception as exc:  # noqa: BLE001
        print(f"HIYELX scene runner error: {exc}", file=sys.stderr, flush=True)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
