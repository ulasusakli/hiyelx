"""Single-active local execution manager for `routes/*.yaml` and `scenes/*.py` (ADR 0011).

Owned by `StudioHost`. Executes strictly verified project targets inside `project_dir`
upon explicit operator request (`POST /api/v1/project/run`), caps output buffering, and
guarantees clean process termination plus fail-closed `safe_stop()` on operator stop.
"""

from __future__ import annotations

import asyncio
import contextlib
import os
import sys
import time
from datetime import UTC, datetime
from threading import RLock
from typing import Final

from hiyelx.client import Machine
from hiyelx.motion.routes import MotionRouteSpec, execute_motion_route
from hiyelx.program import RobotCell
from hiyelx.studio.machine_bridge import LiveMachineControlStore
from hiyelx.studio.project_sync import LocalProjectSyncStore, ProjectSyncError

MAX_OUTPUT_TAIL_CHARS: Final[int] = 4096


def _utc_now_iso() -> str:
    return datetime.now(UTC).isoformat().replace("+00:00", "Z")


def _truncate_tail(text: str) -> str:
    if len(text) <= MAX_OUTPUT_TAIL_CHARS:
        return text
    return text[-MAX_OUTPUT_TAIL_CHARS:]


class LocalProjectRunner:
    """Bounded runner for one active project route or Python scene on a local `StudioHost`."""

    def __init__(
        self,
        store: LocalProjectSyncStore,
        machine_control: LiveMachineControlStore,
    ) -> None:
        self._store = store
        self._machine_control = machine_control
        self._lock = RLock()
        self._active_task: asyncio.Task[None] | None = None
        self._active_proc: asyncio.subprocess.Process | None = None
        self._run_seq = 0
        self._status: dict[str, object] = {
            "duration_ms": None,
            "ended_at_utc": None,
            "error": None,
            "kind": None,
            "label": None,
            "output_tail": "",
            "run_seq": 0,
            "started_at_utc": None,
            "status": "idle",
            "target_id": None,
        }

    def snapshot(self, *, schema_version: str = "1") -> dict[str, object]:
        with self._lock:
            out = dict(self._status)
            out["schema_version"] = schema_version
            return out

    def _is_running_locked(self) -> bool:
        return self._active_task is not None and not self._active_task.done()

    def _begin_run_locked(self, *, kind: str, target_id: str, label: str) -> int:
        if self._is_running_locked():
            raise ProjectSyncError("project_run_busy")
        self._run_seq += 1
        self._status = {
            "duration_ms": None,
            "ended_at_utc": None,
            "error": None,
            "kind": kind,
            "label": label,
            "output_tail": "",
            "run_seq": self._run_seq,
            "started_at_utc": _utc_now_iso(),
            "status": "running",
            "target_id": target_id,
        }
        return self._run_seq

    def _finish_run_locked(
        self,
        run_seq: int,
        *,
        status: str,
        duration_ms: float,
        error: str | None = None,
        output_tail: str | None = None,
    ) -> None:
        if self._status.get("run_seq") != run_seq:
            return
        if self._status.get("status") == "stopped":
            return
        self._status["status"] = status
        self._status["ended_at_utc"] = _utc_now_iso()
        self._status["duration_ms"] = round(duration_ms, 1)
        self._status["error"] = error[:240] if error else None
        if output_tail is not None:
            self._status["output_tail"] = _truncate_tail(output_tail)

    async def start_route(
        self,
        rel_path: str,
        *,
        origin: str,
        capability: str,
        realtime: bool = True,
        schema_version: str = "1",
    ) -> dict[str, object]:
        validated_path, spec = self._store.read_verified_route(rel_path)
        with self._lock:
            run_seq = self._begin_run_locked(
                kind="route",
                target_id=validated_path,
                label=spec.name,
            )
            self._active_task = asyncio.create_task(
                self._execute_route_task(
                    run_seq=run_seq,
                    spec=spec,
                    rel_path=validated_path,
                    origin=origin,
                    capability=capability,
                    realtime=realtime,
                )
            )
        return self.snapshot(schema_version=schema_version)

    async def start_scene(
        self,
        rel_file: str,
        symbol: str,
        *,
        origin: str,
        capability: str,
        realtime: bool = True,
        schema_version: str = "1",
    ) -> dict[str, object]:
        meta = self._store.verify_scene_target(rel_file, symbol)
        project_dir = self._store.project_dir
        if project_dir is None:
            raise ProjectSyncError("project_sync_disabled")
        target_id = str(meta["id"])
        label = str(meta["name"])
        verified_file = str(meta["file"])
        verified_symbol = str(meta["symbol"])

        with self._lock:
            run_seq = self._begin_run_locked(
                kind="scene",
                target_id=target_id,
                label=label,
            )
            self._active_task = asyncio.create_task(
                self._execute_scene_subprocess(
                    run_seq=run_seq,
                    project_dir=str(project_dir),
                    rel_file=verified_file,
                    symbol=verified_symbol,
                    origin=origin,
                    capability=capability,
                    realtime=realtime,
                )
            )
        return self.snapshot(schema_version=schema_version)

    async def _execute_route_task(
        self,
        *,
        run_seq: int,
        spec: MotionRouteSpec,
        rel_path: str,
        origin: str,
        capability: str,
        realtime: bool,
    ) -> None:
        t0 = time.perf_counter()
        output_lines = [f"Running route '{spec.name}' ({rel_path}, {len(spec.steps)} steps)..."]
        try:
            machine = await Machine.connect(origin, api_key=capability)
            async with machine:
                cell = await RobotCell.from_machine(machine, realtime=realtime, verbose=False)
                initial = await cell.state()
                await cell.begin_observe_run(
                    spec.name,
                    summary=(
                        f"HIYELX route '{spec.name}' ({rel_path}) "
                        f"started on {initial.machine_name}"
                    ),
                )
                try:
                    report = await execute_motion_route(machine, spec, realtime=realtime)
                except asyncio.CancelledError:
                    with contextlib.suppress(Exception):
                        await cell.safe_stop(reason=f"Route '{spec.name}' stopped by operator")
                    with contextlib.suppress(Exception):
                        await cell.finish_observe_run(
                            "aborted",
                            summary=f"Route '{spec.name}' stopped by operator",
                            fault_code="OPERATOR_ABORT",
                        )
                    raise
                except Exception as exc:  # noqa: BLE001
                    with contextlib.suppress(Exception):
                        await cell.safe_stop(reason=f"Route '{spec.name}' error: {exc}")
                    with contextlib.suppress(Exception):
                        await cell.finish_observe_run(
                            "failed",
                            summary=f"Route '{spec.name}' failed: {exc}",
                            fault_code="PROGRAM_FAILED",
                        )
                    raise

                elapsed_ms = (time.perf_counter() - t0) * 1000.0
                output_lines.append(
                    f"Completed {report.steps_executed}/{report.total_steps} step(s) "
                    f"in {elapsed_ms / 1000.0:.2f}s."
                )
                status_text = "completed" if report.passed else "failed"
                await cell.finish_observe_run(
                    status_text,
                    summary=(
                        f"Route '{spec.name}' {status_text} "
                        f"({report.steps_executed}/{report.total_steps} steps)"
                    ),
                )
                with self._lock:
                    self._finish_run_locked(
                        run_seq,
                        status=status_text,
                        duration_ms=elapsed_ms,
                        error=None if report.passed else "Route halted in safe-stop state.",
                        output_tail="\n".join(output_lines),
                    )
        except asyncio.CancelledError:
            elapsed_ms = (time.perf_counter() - t0) * 1000.0
            with self._lock:
                self._finish_run_locked(
                    run_seq,
                    status="stopped",
                    duration_ms=elapsed_ms,
                    output_tail="\n".join([*output_lines, "Stopped by operator."]),
                )
        except Exception as exc:  # noqa: BLE001
            elapsed_ms = (time.perf_counter() - t0) * 1000.0
            with self._lock:
                self._finish_run_locked(
                    run_seq,
                    status="failed",
                    duration_ms=elapsed_ms,
                    error=str(exc),
                    output_tail="\n".join([*output_lines, f"Error: {exc}"]),
                )

    async def _execute_scene_subprocess(
        self,
        *,
        run_seq: int,
        project_dir: str,
        rel_file: str,
        symbol: str,
        origin: str,
        capability: str,
        realtime: bool,
    ) -> None:
        t0 = time.perf_counter()
        env = dict(os.environ)
        env["HIYELX_MACHINE_ADDRESS"] = origin
        env["HIYELX_STUDIO_CAPABILITY"] = capability
        env["PYTHONUNBUFFERED"] = "1"

        cmd = [sys.executable, "-m", "hiyelx.studio.scene_runner", rel_file, symbol]
        if not realtime:
            cmd.append("--fast")

        proc: asyncio.subprocess.Process | None = None
        output_buf = ""
        try:
            proc = await asyncio.create_subprocess_exec(
                *cmd,
                cwd=project_dir,
                env=env,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.STDOUT,
            )
            with self._lock:
                self._active_proc = proc

            assert proc.stdout is not None
            while True:
                chunk = await proc.stdout.read(2048)
                if not chunk:
                    break
                decoded = chunk.decode("utf-8", errors="replace")
                output_buf = _truncate_tail(output_buf + decoded)
                with self._lock:
                    if self._status.get("run_seq") == run_seq:
                        self._status["output_tail"] = output_buf

            returncode = await proc.wait()
            elapsed_ms = (time.perf_counter() - t0) * 1000.0
            with self._lock:
                if returncode == 0:
                    self._finish_run_locked(
                        run_seq,
                        status="completed",
                        duration_ms=elapsed_ms,
                        output_tail=output_buf,
                    )
                else:
                    last_line = next(
                        (ln.strip() for ln in reversed(output_buf.splitlines()) if ln.strip()),
                        f"Scene exited with code {returncode}.",
                    )
                    self._finish_run_locked(
                        run_seq,
                        status="failed",
                        duration_ms=elapsed_ms,
                        error=last_line,
                        output_tail=output_buf,
                    )
        except asyncio.CancelledError:
            await self._terminate_proc(proc)
            elapsed_ms = (time.perf_counter() - t0) * 1000.0
            with self._lock:
                self._finish_run_locked(
                    run_seq,
                    status="stopped",
                    duration_ms=elapsed_ms,
                    output_tail=output_buf,
                )
        except Exception as exc:  # noqa: BLE001
            await self._terminate_proc(proc)
            elapsed_ms = (time.perf_counter() - t0) * 1000.0
            with self._lock:
                self._finish_run_locked(
                    run_seq,
                    status="failed",
                    duration_ms=elapsed_ms,
                    error=str(exc),
                    output_tail=output_buf,
                )
        finally:
            with self._lock:
                if self._active_proc is proc:
                    self._active_proc = None

    async def _terminate_proc(self, proc: asyncio.subprocess.Process | None) -> None:
        if proc is None or proc.returncode is not None:
            return
        with contextlib.suppress(ProcessLookupError, OSError):
            proc.terminate()
        try:
            await asyncio.wait_for(proc.wait(), timeout=1.5)
        except TimeoutError:
            with contextlib.suppress(ProcessLookupError, OSError):
                proc.kill()
            with contextlib.suppress(Exception):
                await proc.wait()

    async def stop(
        self,
        *,
        engage_safe_stop: bool = True,
        schema_version: str = "1",
    ) -> dict[str, object]:
        with self._lock:
            was_running = self._is_running_locked()
            task = self._active_task
            proc = self._active_proc
            if was_running:
                self._status["status"] = "stopped"
                self._status["ended_at_utc"] = _utc_now_iso()

        await self._terminate_proc(proc)
        if task is not None and not task.done():
            task.cancel()
            with contextlib.suppress(asyncio.CancelledError, Exception):
                await task

        if engage_safe_stop and was_running:
            with contextlib.suppress(Exception):
                self._machine_control.handle_command(
                    {
                        "action": "safe_stop",
                        "reason": "Project run stopped by operator",
                        "source": "studio",
                    },
                    schema_version=schema_version,
                )
        return self.snapshot(schema_version=schema_version)

    async def close(self) -> None:
        await self.stop(engage_safe_stop=False)
