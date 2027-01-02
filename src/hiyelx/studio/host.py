"""Strict local HTTP host for the read-only Studio application boundary."""

from __future__ import annotations

import asyncio
import contextlib
import json
import os
import re
import secrets
import socket
import stat
from collections.abc import Awaitable, Callable, Mapping
from dataclasses import dataclass
from pathlib import Path
from typing import cast

from hiyelx import __version__
from hiyelx.design.studio_bridge import (
    StudioDesignBridgeError,
    handle_library_designs_rpc,
    list_library_designs_document,
    resolve_library_mesh_asset,
)
from hiyelx.library.provider import default_local_library_root
from hiyelx.motion.store import (
    MotionPlanStoreError,
    default_plan_directory,
    list_saved_plans,
    load_plan_snapshot,
    validate_plan_id,
)
from hiyelx.motion.studio_bridge import MotionBridgeError, plan_motion_from_studio_payload
from hiyelx.policy import PolicyBridgeError, evaluate_policy_shield_from_studio_payload
from hiyelx.simulation import SimulationPreviewSnapshot, render_simulation_preview_json
from hiyelx.simulation.forge import (
    ForgeSessionError,
    ForgeSessionManager,
    build_simulation_capabilities_document,
)
from hiyelx.studio.application import (
    RuntimeModelSummary,
    StudioApplicationError,
    StudioErrorCode,
    StudioRuntimeInfo,
    get_preview,
    get_run_replay,
    get_runtime_info,
    list_history_runs,
    list_sessions,
)
from hiyelx.studio.machine_bridge import LiveMachineControlStore, MachineBridgeError
from hiyelx.studio.observe_proof import ObserveProofError, ObserveProofStore
from hiyelx.studio.project_runner import LocalProjectRunner
from hiyelx.studio.project_sync import LocalProjectSyncStore, ProjectSyncError
from hiyelx.studio.replay import ReplayRunSummary, ReplayTimeline
from hiyelx.studio.telemetry import (
    DEFAULT_TELEMETRY_BUFFER_LIMIT,
    StructuredLogRecord,
    build_telemetry_frame,
    classify_fault,
    format_sse_event,
    interval_seconds_for_hz,
)

HOST_VERSION = "1"
STUDIO_SCHEMA_VERSION = "1"
MAX_REQUEST_LINE_BYTES = 2_048
MAX_HEADER_LINE_BYTES = 4_096
MAX_REQUEST_HEAD_BYTES = 16_384
MAX_HEADER_FIELDS = 64
MAX_API_RESPONSE_BYTES = 32_768
MAX_REPLAY_RESPONSE_BYTES = 2_097_152
MAX_STATIC_RESPONSE_BYTES = 65_536
MAX_WEB_APP_ASSET_BYTES = 8_388_608
MAX_LIBRARY_IMPORT_REQUEST_BYTES = 24 * 1024 * 1024
MAX_WORKSPACE_SNAPSHOT_BYTES = 512 * 1024
REQUEST_READ_TIMEOUT_SECONDS = 3.0
APPLICATION_TIMEOUT_SECONDS = 4.0
LIFECYCLE_TIMEOUT_SECONDS = 3.0
CAPABILITY_HEADER = "X-HIYELX-Studio-Capability"

_LOOPBACK_HOST = "127.0.0.1"
_CAPABILITY_HEADER_KEY = CAPABILITY_HEADER.lower()
_TOKEN_PATTERN = re.compile(r"^[A-Za-z0-9_-]{43}$")
_SESSION_PATTERN = re.compile(r"^[a-z0-9][a-z0-9_-]{0,47}$")
_RUN_ID_PATTERN = re.compile(
    r"^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$"
)
_MOTION_PLAN_ID_PATTERN = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,95}$")
_WEB_APP_ASSET_NAME = re.compile(r"^[A-Za-z0-9._-]{1,128}$")
_ALLOWED_ORIGIN_PATTERN = re.compile(
    r"^(https://[a-z0-9][a-z0-9.-]{0,251}[a-z0-9](?::\d{1,5})?|"
    r"http://(?:127\.0\.0\.1|localhost)(?::\d{1,5})?)$"
)
_WEB_APP_CONTENT_TYPES: Mapping[str, str] = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".svg": "image/svg+xml",
    ".json": "application/json; charset=utf-8",
}
_WEB_APP_CSP = (
    "default-src 'self'; base-uri 'none'; connect-src 'self'; "
    "form-action 'none'; frame-ancestors 'none'; img-src 'self' data: blob:; "
    "object-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'"
)
_HEADER_NAME_PATTERN = re.compile(r"^[!#$%&'*+.^_`|~0-9A-Za-z-]+$")
_STATIC_ROUTES: Mapping[str, tuple[str, str]] = {
    "/": ("index.html", "text/html; charset=utf-8"),
    "/studio.css": ("studio.css", "text/css; charset=utf-8"),
    "/fixtures.js": ("fixtures.js", "text/javascript; charset=utf-8"),
    "/app.js": ("app.js", "text/javascript; charset=utf-8"),
    "/host-client.js": ("host-client.js", "text/javascript; charset=utf-8"),
    "/live": ("live.html", "text/html; charset=utf-8"),
    "/live-app.js": ("live-app.js", "text/javascript; charset=utf-8"),
}
_STATUS_REASONS = {
    200: "OK",
    204: "No Content",
    400: "Bad Request",
    403: "Forbidden",
    404: "Not Found",
    405: "Method Not Allowed",
    409: "Conflict",
    413: "Content Too Large",
    421: "Misdirected Request",
    422: "Unprocessable Content",
    500: "Internal Server Error",
    503: "Service Unavailable",
}
_ERRORS = {
    "invalid_request": (400, "Studio request is invalid."),
    "request_rejected": (403, "Studio request was rejected."),
    "not_found": (404, "Studio resource was not found."),
    "session_not_running": (404, "The selected session is not running."),
    "method_not_allowed": (405, "Studio request method is not allowed."),
    "conflict": (409, "Project file changed on disk since last sync."),
    "file_exists": (409, "Project file already exists on disk."),
    "project_run_busy": (409, "A project scene or route is already running."),
    "project_sync_disabled": (
        403,
        "Local project folder sync is not enabled on this StudioHost.",
    ),
    "request_too_large": (413, "Studio request is too large."),
    "host_rejected": (421, "Studio request was rejected."),
    "preview_unsupported": (
        422,
        "This Studio version cannot read this preview schema.",
    ),
    "application_error": (500, "Studio could not read this snapshot."),
    "sessions_unavailable": (503, "Studio could not list local sessions."),
    "preview_unavailable": (503, "Studio preview is temporarily unavailable."),
    "history_unavailable": (503, "Studio could not read local run history."),
    "run_not_found": (404, "The selected runtime run was not found."),
    "forge_unavailable": (
        503,
        "HIYELX Forge (MuJoCo) kernel is not installed locally. Run: uv add 'hiyelx[mujoco]'",
    ),
    "invalid_frame": (
        400,
        "Target frame is not a controllable end-effector frame "
        "(use 'tool0' or inspect machine.motion.frames()).",
    ),
    "target_unreachable": (
        400,
        "Target pose is outside the active robot's reachable workspace.",
    ),
    "motion_collision": (
        400,
        "Planned motion collides with a configured safety obstacle or robot link.",
    ),
}
_APPLICATION_ERROR_CODES = {
    StudioErrorCode.INVALID_REQUEST: "invalid_request",
    StudioErrorCode.SESSIONS_UNAVAILABLE: "sessions_unavailable",
    StudioErrorCode.SESSION_NOT_RUNNING: "session_not_running",
    StudioErrorCode.PREVIEW_UNAVAILABLE: "preview_unavailable",
    StudioErrorCode.PREVIEW_UNSUPPORTED: "preview_unsupported",
    StudioErrorCode.HISTORY_UNAVAILABLE: "history_unavailable",
    StudioErrorCode.RUN_NOT_FOUND: "run_not_found",
    StudioErrorCode.APPLICATION_ERROR: "application_error",
}
_SECURITY_HEADERS = (
    ("Cache-Control", "no-store, max-age=0"),
    (
        "Content-Security-Policy",
        "default-src 'self'; base-uri 'none'; connect-src 'self'; "
        "form-action 'none'; frame-ancestors 'none'; img-src 'self'; "
        "object-src 'none'; script-src 'self'; style-src 'self'",
    ),
    ("Cross-Origin-Opener-Policy", "same-origin"),
    ("Cross-Origin-Resource-Policy", "same-origin"),
    (
        "Permissions-Policy",
        "camera=(), geolocation=(), microphone=(), serial=(), usb=()",
    ),
    ("Referrer-Policy", "no-referrer"),
    ("X-Content-Type-Options", "nosniff"),
    ("X-Frame-Options", "DENY"),
)

SessionLister = Callable[[], Awaitable[tuple[str, ...]]]
PreviewReader = Callable[[str], Awaitable[SimulationPreviewSnapshot]]
RuntimeInfoReader = Callable[[], Awaitable[StudioRuntimeInfo]]
HistoryRunsLister = Callable[[], Awaitable[tuple[ReplayRunSummary, ...]]]
RunReplayReader = Callable[[str], Awaitable[ReplayTimeline]]


class StudioHostError(Exception):
    """Base class for fixed, non-sensitive host lifecycle failures."""


class StudioHostConfigurationError(StudioHostError):
    """Raised when the injected static asset root is unsafe."""

    def __init__(self) -> None:
        super().__init__("Studio asset root is invalid.")


class StudioHostLifecycleError(StudioHostError):
    """Raised when the bounded host lifecycle cannot complete."""

    def __init__(self) -> None:
        super().__init__("Studio host lifecycle failed.")


@dataclass(frozen=True, slots=True)
class _Request:
    method: str
    target: str
    headers: Mapping[str, tuple[str, ...]]
    body: bytes = b""


@dataclass(frozen=True, slots=True)
class _Response:
    status: int
    content_type: str
    body: bytes
    extra_headers: tuple[tuple[str, str], ...] = ()
    csp_override: str | None = None


class _RequestInvalid(Exception):
    pass


class _RequestTooLarge(Exception):
    pass


class _StaticNotFound(Exception):
    pass


class _ResponseTooLarge(Exception):
    pass


class StudioHost:
    """One bounded IPv4 loopback host with no Runtime lifecycle authority."""

    def __init__(
        self,
        asset_root: Path,
        *,
        port: int = 0,
        web_app_root: Path | None = None,
        list_sessions_fn: SessionLister | None = None,
        get_preview_fn: PreviewReader | None = None,
        get_runtime_info_fn: RuntimeInfoReader | None = None,
        list_history_runs_fn: HistoryRunsLister | None = None,
        get_run_replay_fn: RunReplayReader | None = None,
        motion_plan_dir: Path | None = None,
        library_root: Path | None = None,
        hil_reports_dir: Path | None = None,
        allowed_origins: tuple[str, ...] = (),
        workspace_store_path: Path | None = None,
        project_dir: Path | None = None,
        stream_interval_seconds: float = 0.5,
        stream_rate_hz: float | None = None,
        max_stream_events: int | None = None,
    ) -> None:
        if isinstance(port, bool) or not (0 <= port <= 65535):
            raise StudioHostConfigurationError
        normalized_origins: list[str] = []
        for raw_origin in allowed_origins:
            cleaned = raw_origin.strip().rstrip("/")
            if not cleaned or _ALLOWED_ORIGIN_PATTERN.fullmatch(cleaned) is None:
                raise StudioHostConfigurationError
            if cleaned not in normalized_origins:
                normalized_origins.append(cleaned)
        self._requested_port = port
        self._allowed_origins: frozenset[str] = frozenset(normalized_origins)
        self._workspace_store_path = (
            workspace_store_path.expanduser()
            if workspace_store_path is not None
            else (Path.home() / ".hiyelx" / "studio" / "workspace.json")
        )
        self._asset_root = _validate_asset_root(asset_root)
        self._web_app_root = None if web_app_root is None else _validate_asset_root(web_app_root)
        self._motion_plan_dir = motion_plan_dir
        self._library_root = library_root or default_local_library_root()
        self._list_sessions = list_sessions if list_sessions_fn is None else list_sessions_fn
        self._get_preview = get_preview if get_preview_fn is None else get_preview_fn
        self._get_runtime_info = (
            get_runtime_info if get_runtime_info_fn is None else get_runtime_info_fn
        )
        self._list_history_runs = (
            list_history_runs if list_history_runs_fn is None else list_history_runs_fn
        )
        self._get_run_replay = (
            get_run_replay if get_run_replay_fn is None else get_run_replay_fn
        )
        effective_interval = (
            interval_seconds_for_hz(stream_rate_hz)
            if stream_rate_hz is not None
            else max(0.01, stream_interval_seconds)
        )
        self._stream_interval_seconds = effective_interval
        self._max_stream_events = max_stream_events
        self._server: asyncio.Server | None = None
        self._handlers: set[asyncio.Task[None]] = set()
        self._writers: set[asyncio.StreamWriter] = set()
        self._closing = False
        self._port: int | None = None
        self._capability: str | None = None
        self._forge_sessions = ForgeSessionManager(library_root=self._library_root)
        self._machine_control = LiveMachineControlStore()
        self._observe_proof = ObserveProofStore(hil_reports_dir=hil_reports_dir)
        try:
            self._project_sync = LocalProjectSyncStore(project_dir)
        except ProjectSyncError as error:
            raise StudioHostConfigurationError from error
        self._project_runner = LocalProjectRunner(self._project_sync, self._machine_control)
        initial_poses = self._project_sync.load_initial_poses()
        if initial_poses:
            with contextlib.suppress(MachineBridgeError):
                self._machine_control.handle_command(
                    {
                        "action": "sync_named_poses",
                        "poses": initial_poses,
                    },
                    schema_version=STUDIO_SCHEMA_VERSION,
                )

    @property
    def address(self) -> tuple[str, int]:
        """Return the exact numeric IPv4 listener address while running."""
        if self._port is None:
            raise StudioHostLifecycleError
        return (_LOOPBACK_HOST, self._port)

    @property
    def origin(self) -> str:
        """Return the capability-free same origin while running."""
        host, port = self.address
        return f"http://{host}:{port}"

    @property
    def launch_url(self) -> str:
        """Return the in-memory bootstrap fragment while running."""
        capability = self._capability
        if capability is None:
            raise StudioHostLifecycleError
        return f"{self.origin}/live#capability={capability}"

    @property
    def web_launch_url(self) -> str:
        """Return the full HIYELX Studio Web Console URL with bootstrap fragment."""
        capability = self._capability
        if capability is None or self._web_app_root is None:
            raise StudioHostLifecycleError
        return f"{self.origin}/app/#capability={capability}"

    def export_credentials(self) -> dict[str, str]:
        """Return local `api-key.json` credentials while the host is running."""
        capability = self._capability
        if capability is None or self._port is None:
            raise StudioHostLifecycleError
        return {
            "address": self.origin,
            "key": capability,
            "key_id": "machine-default",
        }

    async def start(self) -> None:
        """Bind one OS-assigned IPv4 loopback port within the lifecycle bound."""
        if self._server is not None:
            raise StudioHostLifecycleError
        try:
            async with asyncio.timeout(LIFECYCLE_TIMEOUT_SECONDS):
                await self._start()
        except (TimeoutError, OSError, StudioHostError):
            await self._reset_after_failed_start()
            raise StudioHostLifecycleError from None

    async def close(self) -> None:
        """Release only Host-owned connections and listener state."""
        try:
            async with asyncio.timeout(LIFECYCLE_TIMEOUT_SECONDS):
                await self._close()
        except TimeoutError:
            self._cancel_handlers()
            self._abort_connections()
            self._clear_runtime_state()
            raise StudioHostLifecycleError from None

    async def __aenter__(self) -> StudioHost:
        await self.start()
        return self

    async def __aexit__(
        self,
        _exception_type: type[BaseException] | None,
        _exception: BaseException | None,
        _traceback: object,
    ) -> None:
        await self.close()

    async def _start(self) -> None:
        self._closing = False
        self._capability = secrets.token_urlsafe(32)
        server = await asyncio.start_server(
            self._handle_connection,
            host=_LOOPBACK_HOST,
            port=self._requested_port,
            family=socket.AF_INET,
            limit=MAX_REQUEST_HEAD_BYTES + 1,
        )
        sockets = tuple(server.sockets or ())
        if len(sockets) != 1 or sockets[0].family != socket.AF_INET:
            server.close()
            await server.wait_closed()
            raise StudioHostLifecycleError
        address = sockets[0].getsockname()
        if address[0] != _LOOPBACK_HOST or not isinstance(address[1], int):
            server.close()
            await server.wait_closed()
            raise StudioHostLifecycleError
        self._server = server
        self._port = address[1]

    async def _reset_after_failed_start(self) -> None:
        server = self._server
        if server is not None:
            server.close()
            await server.wait_closed()
        self._clear_runtime_state()

    async def _close(self) -> None:
        self._closing = True
        await self._project_runner.close()
        server = self._server
        if server is not None:
            # Let callbacks for connections already accepted by the kernel run
            # while the closing guard makes them close immediately.
            await asyncio.sleep(0)
            server.close()
            await asyncio.sleep(0)
            self._cancel_handlers()
            self._close_connections()
        self._cancel_handlers()
        writers = tuple(self._writers)
        self._close_connections()
        current = asyncio.current_task()
        handlers = tuple(task for task in self._handlers if task is not current)
        if handlers:
            await asyncio.gather(*handlers, return_exceptions=True)
        if writers:
            await asyncio.gather(
                *(writer.wait_closed() for writer in writers),
                return_exceptions=True,
            )
        if server is not None:
            await server.wait_closed()
        self._clear_runtime_state()

    def _cancel_handlers(self) -> None:
        current = asyncio.current_task()
        for task in tuple(self._handlers):
            if task is not current:
                task.cancel()

    def _abort_connections(self) -> None:
        for writer in tuple(self._writers):
            writer.transport.abort()

    def _close_connections(self) -> None:
        for writer in tuple(self._writers):
            writer.close()

    def _clear_runtime_state(self) -> None:
        self._server = None
        self._port = None
        self._capability = None
        self._handlers.clear()
        self._writers.clear()

    async def _handle_connection(
        self,
        reader: asyncio.StreamReader,
        writer: asyncio.StreamWriter,
    ) -> None:
        if self._closing:
            writer.close()
            return
        current = asyncio.current_task()
        if current is not None:
            self._handlers.add(current)
        self._writers.add(writer)
        request: _Request | None = None
        try:
            try:
                async with asyncio.timeout(REQUEST_READ_TIMEOUT_SECONDS):
                    request = await _read_request(reader)
            except _RequestTooLarge:
                response = _error_response("request_too_large")
            except (TimeoutError, _RequestInvalid):
                response = _error_response("invalid_request")
            else:
                stream_session = self._match_stream_route(request)
                if stream_session is not None and request.method == "GET":
                    await self._handle_sse_stream(writer, request, stream_session)
                    return
                try:
                    async with asyncio.timeout(APPLICATION_TIMEOUT_SECONDS):
                        response = await self._response_for(request)
                except TimeoutError:
                    response = _error_response("application_error")
                except Exception:
                    response = _error_response("application_error")
            await _write_response(
                writer,
                response,
                suppress_body=request is not None and request.method == "HEAD",
            )
        except (ConnectionError, OSError):
            pass
        finally:
            writer.close()
            if current is not None:
                self._handlers.discard(current)
            self._writers.discard(writer)

    async def _response_for(self, request: _Request) -> _Response:
        host_failure = self._validate_host(request.headers)
        if host_failure is not None:
            return host_failure
        origin_failure = self._validate_origin(request.headers)
        if origin_failure is not None:
            return origin_failure
        cors_origin = self._matched_allowed_origin(request.headers)
        if request.method == "OPTIONS":
            if cors_origin is None or not request.target.startswith("/api/v1/"):
                return _error_response(
                    "method_not_allowed",
                    extra_headers=(("Allow", "GET, HEAD"),),
                )
            return _Response(
                204,
                "text/plain; charset=utf-8",
                b"",
                extra_headers=(
                    ("Access-Control-Allow-Origin", cors_origin),
                    ("Access-Control-Allow-Methods", "GET, HEAD, POST, OPTIONS"),
                    (
                        "Access-Control-Allow-Headers",
                        f"{CAPABILITY_HEADER}, Content-Type",
                    ),
                    ("Access-Control-Allow-Private-Network", "true"),
                    ("Access-Control-Max-Age", "300"),
                    ("Vary", "Origin"),
                ),
            )
        response = await self._dispatch_request(request)
        if cors_origin is not None:
            return _with_cors_headers(response, cors_origin)
        return response

    async def _dispatch_request(self, request: _Request) -> _Response:
        if request.target == "/api/v1/workspace-snapshot":
            if not self._valid_capability(request.headers):
                return _error_response("request_rejected")
            if request.method in {"GET", "HEAD"}:
                return await asyncio.to_thread(self._workspace_snapshot_get_response)
            if request.method == "POST":
                return await asyncio.to_thread(
                    self._workspace_snapshot_save_response,
                    request.body,
                )
            return _error_response(
                "method_not_allowed",
                extra_headers=(("Allow", "GET, HEAD, POST"),),
            )

        if request.target == "/api/v1/project/files":
            if not self._valid_capability(request.headers):
                return _error_response("request_rejected")
            if request.method in {"GET", "HEAD"}:
                return await asyncio.to_thread(self._project_files_get_response)
            if request.method == "POST":
                return await asyncio.to_thread(
                    self._project_files_write_response,
                    request.body,
                )
            return _error_response(
                "method_not_allowed",
                extra_headers=(("Allow", "GET, HEAD, POST"),),
            )

        if request.target == "/api/v1/project/run":
            if not self._valid_capability(request.headers):
                return _error_response("request_rejected")
            if request.method in {"GET", "HEAD"}:
                return _json_response(
                    self._project_runner.snapshot(schema_version=STUDIO_SCHEMA_VERSION),
                    max_bytes=MAX_API_RESPONSE_BYTES,
                )
            if request.method == "POST":
                return await self._project_run_post_response(request.body)
            return _error_response(
                "method_not_allowed",
                extra_headers=(("Allow", "GET, HEAD, POST"),),
            )

        if request.target == "/api/v1/simulation/forge":
            if request.method != "POST":
                return _error_response(
                    "method_not_allowed",
                    extra_headers=(("Allow", "POST"),),
                )
            if not self._valid_capability(request.headers):
                return _error_response("request_rejected")
            return await asyncio.to_thread(self._forge_session_response, request.body)

        if request.target == "/api/v1/motion/plan":
            if request.method != "POST":
                return _error_response(
                    "method_not_allowed",
                    extra_headers=(("Allow", "POST"),),
                )
            if not self._valid_capability(request.headers):
                return _error_response("request_rejected")
            return await asyncio.to_thread(self._motion_plan_rpc_response, request.body)

        if request.target == "/api/v1/policy/shield":
            if request.method != "POST":
                return _error_response(
                    "method_not_allowed",
                    extra_headers=(("Allow", "POST"),),
                )
            if not self._valid_capability(request.headers):
                return _error_response("request_rejected")
            return await asyncio.to_thread(self._policy_shield_rpc_response, request.body)

        if request.target == "/api/v1/observe/hil-compare":
            if request.method != "POST":
                return _error_response(
                    "method_not_allowed",
                    extra_headers=(("Allow", "POST"),),
                )
            if not self._valid_capability(request.headers):
                return _error_response("request_rejected")
            return await asyncio.to_thread(self._observe_hil_compare_rpc_response, request.body)

        if request.target == "/api/v1/machine/command":
            if request.method != "POST":
                return _error_response(
                    "method_not_allowed",
                    extra_headers=(("Allow", "POST"),),
                )
            if not self._valid_capability(request.headers):
                return _error_response("request_rejected")
            return await asyncio.to_thread(self._machine_command_rpc_response, request.body)

        if request.target == "/api/v1/library/designs":
            if request.method == "POST":
                if not self._valid_capability(request.headers):
                    return _error_response("request_rejected")
                return self._library_designs_rpc_response(request.body)
            if request.method in {"GET", "HEAD"}:
                if not self._valid_capability(request.headers):
                    return _error_response("request_rejected")
                return _json_response(
                    list_library_designs_document(
                        library_root=self._library_root,
                        schema_version=STUDIO_SCHEMA_VERSION,
                    ),
                    max_bytes=MAX_REPLAY_RESPONSE_BYTES,
                )
            return _error_response(
                "method_not_allowed",
                extra_headers=(("Allow", "GET, HEAD, POST"),),
            )

        if request.method not in {"GET", "HEAD"}:
            return _error_response(
                "method_not_allowed",
                extra_headers=(("Allow", "GET, HEAD"),),
            )
        if "?" in request.target or "#" in request.target:
            return _error_response("invalid_request")
        if not request.target.isascii() or "%" in request.target or "\\" in request.target:
            return _error_response("not_found")

        static_asset = _STATIC_ROUTES.get(request.target)
        if static_asset is not None:
            try:
                body = _read_static_asset(self._asset_root, static_asset[0])
            except _StaticNotFound:
                return _error_response("not_found")
            except _ResponseTooLarge:
                return _error_response("application_error")
            return _Response(200, static_asset[1], body)

        if self._web_app_root is not None and (
            request.target == "/app"
            or request.target == "/app/"
            or request.target.startswith("/app/assets/")
        ):
            return self._web_app_response(request.target)

        api_route = request.target in {
            "/api/v1/meta",
            "/api/v1/runtime/info",
            "/api/v1/sessions",
            "/api/v1/history/runs",
            "/api/v1/motion/plans",
            "/api/v1/simulation/capabilities",
            "/api/v1/machine/state",
            "/api/v1/observe/proof",
        }
        prefix = "/api/v1/sessions/"
        suffix = "/preview"
        stream_suffix = "/stream"
        history_prefix = "/api/v1/history/runs/"
        replay_suffix = "/replay"
        motion_plans_prefix = "/api/v1/motion/plans/"
        library_mesh_prefix = "/api/v1/library/mesh/"
        preview_session: str | None = None
        stream_session: str | None = None
        replay_run_id: str | None = None
        motion_plan_id: str | None = None
        library_mesh_target: str | None = None
        if request.target.startswith(prefix) and request.target.endswith(suffix):
            candidate = request.target[len(prefix) : -len(suffix)]
            if candidate and "/" not in candidate:
                api_route = True
                preview_session = candidate
        elif request.target.startswith(prefix) and request.target.endswith(stream_suffix):
            candidate = request.target[len(prefix) : -len(stream_suffix)]
            if candidate and "/" not in candidate:
                api_route = True
                stream_session = candidate
        elif request.target.startswith(history_prefix) and request.target.endswith(replay_suffix):
            candidate = request.target[len(history_prefix) : -len(replay_suffix)]
            if candidate and "/" not in candidate:
                api_route = True
                replay_run_id = candidate
        elif request.target.startswith(motion_plans_prefix):
            candidate = request.target[len(motion_plans_prefix) :]
            if candidate and "/" not in candidate:
                api_route = True
                motion_plan_id = candidate
        elif request.target.startswith(library_mesh_prefix):
            api_route = True
            library_mesh_target = request.target
        if not api_route:
            return _error_response("not_found")
        if not self._valid_capability(request.headers):
            return _error_response("request_rejected")
        if library_mesh_target is not None:
            return self._library_mesh_response(library_mesh_target)
        if request.target == "/api/v1/meta":
            return _json_response(
                {
                    "app_version": __version__,
                    "host_version": HOST_VERSION,
                    "ready": True,
                    "schema_version": STUDIO_SCHEMA_VERSION,
                }
            )
        if request.target == "/api/v1/runtime/info":
            return await self._runtime_info_response()
        if request.target == "/api/v1/sessions":
            return await self._sessions_response()
        if request.target == "/api/v1/history/runs":
            return await self._history_runs_response()
        if request.target == "/api/v1/motion/plans":
            return self._motion_plans_list_response()
        if request.target == "/api/v1/simulation/capabilities":
            return _json_response(
                build_simulation_capabilities_document(schema_version=STUDIO_SCHEMA_VERSION)
            )
        if request.target == "/api/v1/machine/state":
            return _json_response(
                self._machine_control.snapshot(schema_version=STUDIO_SCHEMA_VERSION)
            )
        if request.target == "/api/v1/observe/proof":
            return _json_response(
                self._observe_proof.snapshot(schema_version=STUDIO_SCHEMA_VERSION),
                max_bytes=MAX_REPLAY_RESPONSE_BYTES,
            )
        if motion_plan_id is not None:
            if _MOTION_PLAN_ID_PATTERN.fullmatch(motion_plan_id) is None:
                return _error_response("invalid_request")
            return self._motion_plan_detail_response(motion_plan_id)
        if replay_run_id is not None:
            if _RUN_ID_PATTERN.fullmatch(replay_run_id) is None:
                return _error_response("invalid_request")
            return await self._run_replay_response(replay_run_id)
        if stream_session is not None:
            if _SESSION_PATTERN.fullmatch(stream_session) is None:
                return _error_response("invalid_request")
            return await self._stream_head_response(stream_session)
        if preview_session is None:
            return _error_response("not_found")
        if _SESSION_PATTERN.fullmatch(preview_session) is None:
            return _error_response("invalid_request")
        return await self._preview_response(preview_session)

    def _forge_session_response(self, body: bytes) -> _Response:
        if not body:
            return _error_response("invalid_request")
        try:
            decoded: object = json.loads(body.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            return _error_response("invalid_request")
        if not isinstance(decoded, Mapping):
            return _error_response("invalid_request")
        try:
            result = self._forge_sessions.handle_request(
                cast(Mapping[str, object], decoded),
                schema_version=STUDIO_SCHEMA_VERSION,
            )
        except ForgeSessionError as error:
            if error.code in _ERRORS:
                return _error_response(error.code)
            return _error_response("invalid_request")
        except Exception:
            return _error_response("application_error")
        return _json_response(result, max_bytes=MAX_REPLAY_RESPONSE_BYTES)

    def _library_designs_rpc_response(self, body: bytes) -> _Response:
        if not body:
            return _error_response("invalid_request")
        try:
            decoded: object = json.loads(body.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            return _error_response("invalid_request")
        if not isinstance(decoded, Mapping):
            return _error_response("invalid_request")
        try:
            result = handle_library_designs_rpc(
                cast(Mapping[str, object], decoded),
                library_root=self._library_root,
                schema_version=STUDIO_SCHEMA_VERSION,
            )
        except StudioDesignBridgeError as error:
            if error.code in _ERRORS:
                return _error_response(error.code)
            return _error_response("invalid_request")
        except Exception:
            return _error_response("application_error")
        return _json_response(result, max_bytes=MAX_REPLAY_RESPONSE_BYTES)

    def _library_mesh_response(self, target_path: str) -> _Response:
        try:
            raw_bytes, content_type = resolve_library_mesh_asset(
                target_path,
                library_root=self._library_root,
            )
        except StudioDesignBridgeError as error:
            if error.code in _ERRORS:
                return _error_response(error.code)
            return _error_response("invalid_request")
        except Exception:
            return _error_response("application_error")
        return _Response(200, content_type, raw_bytes)

    def _motion_plan_rpc_response(self, body: bytes) -> _Response:
        if not body:
            return _error_response("invalid_request")
        try:
            decoded: object = json.loads(body.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            return _error_response("invalid_request")
        if not isinstance(decoded, Mapping):
            return _error_response("invalid_request")
        try:
            result = plan_motion_from_studio_payload(
                cast(Mapping[str, object], decoded),
                schema_version=STUDIO_SCHEMA_VERSION,
            )
        except MotionBridgeError as error:
            if error.code in _ERRORS:
                return _error_response(error.code)
            return _error_response("invalid_request")
        except Exception:
            return _error_response("application_error")
        return _json_response(result, max_bytes=MAX_REPLAY_RESPONSE_BYTES)

    def _policy_shield_rpc_response(self, body: bytes) -> _Response:
        if not body:
            return _error_response("invalid_request")
        try:
            decoded: object = json.loads(body.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            return _error_response("invalid_request")
        if not isinstance(decoded, Mapping):
            return _error_response("invalid_request")
        try:
            result = evaluate_policy_shield_from_studio_payload(
                cast(Mapping[str, object], decoded),
                schema_version=STUDIO_SCHEMA_VERSION,
            )
        except PolicyBridgeError as error:
            if error.code in _ERRORS:
                return _error_response(error.code)
            return _error_response("invalid_request")
        except Exception:
            return _error_response("application_error")
        self._observe_proof.record_shield_rpc_result(result)
        return _json_response(result, max_bytes=MAX_API_RESPONSE_BYTES)

    def _observe_hil_compare_rpc_response(self, body: bytes) -> _Response:
        if not body:
            return _error_response("invalid_request")
        try:
            decoded: object = json.loads(body.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            return _error_response("invalid_request")
        if not isinstance(decoded, Mapping):
            return _error_response("invalid_request")
        try:
            result = self._observe_proof.handle_hil_compare_rpc(
                cast(Mapping[str, object], decoded),
                schema_version=STUDIO_SCHEMA_VERSION,
            )
        except ObserveProofError as error:
            if error.code in _ERRORS:
                return _error_response(error.code)
            return _error_response("invalid_request")
        except Exception:
            return _error_response("application_error")
        return _json_response(result, max_bytes=MAX_REPLAY_RESPONSE_BYTES)

    def _machine_command_rpc_response(self, body: bytes) -> _Response:
        if not body:
            return _error_response("invalid_request")
        try:
            decoded: object = json.loads(body.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            return _error_response("invalid_request")
        if not isinstance(decoded, Mapping):
            return _error_response("invalid_request")
        decoded_map = cast(Mapping[str, object], decoded)
        try:
            result = self._machine_control.handle_command(
                decoded_map,
                schema_version=STUDIO_SCHEMA_VERSION,
            )
        except MachineBridgeError as error:
            if error.code in _ERRORS:
                return _error_response(error.code)
            return _error_response("invalid_request")
        except Exception:
            return _error_response("application_error")
        action_name = decoded_map.get("action")
        source_name = decoded_map.get("source")
        if (
            self._project_sync.enabled
            and action_name in {"set_named_pose", "delete_named_pose"}
            and source_name != "studio"
        ):
            raw_poses = result.get("named_poses")
            if isinstance(raw_poses, list):
                pose_mappings = [
                    cast(Mapping[str, object], item)
                    for item in cast(list[object], raw_poses)
                    if isinstance(item, Mapping)
                ]
                self._project_sync.persist_poses_from_host(pose_mappings)
        max_bytes = (
            MAX_REPLAY_RESPONSE_BYTES
            if "planned_trajectory" in result
            else MAX_API_RESPONSE_BYTES
        )
        return _json_response(result, max_bytes=max_bytes)

    def _project_files_get_response(self) -> _Response:
        try:
            doc = self._project_sync.snapshot(schema_version=STUDIO_SCHEMA_VERSION)
        except ProjectSyncError as error:
            if error.code in _ERRORS:
                return _error_response(error.code)
            return _error_response("invalid_request")
        except Exception:
            return _error_response("application_error")
        return _json_response(doc, max_bytes=MAX_WORKSPACE_SNAPSHOT_BYTES)

    def _project_files_write_response(self, body: bytes) -> _Response:
        if not body:
            return _error_response("invalid_request")
        try:
            decoded: object = json.loads(body.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            return _error_response("invalid_request")
        if not isinstance(decoded, Mapping):
            return _error_response("invalid_request")
        try:
            result = self._project_sync.handle_write(
                cast(Mapping[str, object], decoded),
                schema_version=STUDIO_SCHEMA_VERSION,
            )
        except ProjectSyncError as error:
            if error.code in _ERRORS:
                return _error_response(error.code)
            return _error_response("invalid_request")
        except Exception:
            return _error_response("application_error")
        return _json_response(result, max_bytes=MAX_WORKSPACE_SNAPSHOT_BYTES)

    async def _project_run_post_response(self, body: bytes) -> _Response:
        if not body:
            return _error_response("invalid_request")
        try:
            decoded: object = json.loads(body.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            return _error_response("invalid_request")
        if not isinstance(decoded, Mapping):
            return _error_response("invalid_request")
        payload = cast(Mapping[str, object], decoded)
        action = payload.get("action")
        if action == "stop":
            result = await self._project_runner.stop(
                engage_safe_stop=True,
                schema_version=STUDIO_SCHEMA_VERSION,
            )
            return _json_response(result, max_bytes=MAX_API_RESPONSE_BYTES)

        capability = self._capability
        if capability is None:
            return _error_response("application_error")

        raw_realtime = payload.get("realtime", True)
        if not isinstance(raw_realtime, bool):
            return _error_response("invalid_request")

        try:
            if action == "run_route":
                raw_path = payload.get("path")
                if not isinstance(raw_path, str):
                    return _error_response("invalid_request")
                result = await self._project_runner.start_route(
                    raw_path,
                    origin=self.origin,
                    capability=capability,
                    realtime=raw_realtime,
                    schema_version=STUDIO_SCHEMA_VERSION,
                )
                return _json_response(result, max_bytes=MAX_API_RESPONSE_BYTES)
            if action == "run_scene":
                raw_file = payload.get("file")
                raw_symbol = payload.get("symbol")
                if not isinstance(raw_file, str) or not isinstance(raw_symbol, str):
                    return _error_response("invalid_request")
                result = await self._project_runner.start_scene(
                    raw_file,
                    raw_symbol,
                    origin=self.origin,
                    capability=capability,
                    realtime=raw_realtime,
                    schema_version=STUDIO_SCHEMA_VERSION,
                )
                return _json_response(result, max_bytes=MAX_API_RESPONSE_BYTES)
            return _error_response("invalid_request")
        except ProjectSyncError as error:
            if error.code in _ERRORS:
                return _error_response(error.code)
            return _error_response("invalid_request")
        except Exception:
            return _error_response("application_error")

    def _motion_plans_list_response(self) -> _Response:
        try:
            plan_dir = self._motion_plan_dir or default_plan_directory()
            plans = list_saved_plans(plan_dir=plan_dir, limit=25)
            return _json_response(
                {
                    "plans": list(plans),
                    "schema_version": STUDIO_SCHEMA_VERSION,
                },
                max_bytes=MAX_REPLAY_RESPONSE_BYTES,
            )
        except Exception:
            return _error_response("application_error")

    def _motion_plan_detail_response(self, plan_id: str) -> _Response:
        try:
            safe_id = validate_plan_id(plan_id)
            plan_dir = (self._motion_plan_dir or default_plan_directory()).resolve()
            candidate = (plan_dir / f"{safe_id}.json").resolve()
            if candidate.parent != plan_dir or not candidate.is_file():
                return _error_response("not_found")
            snapshot = load_plan_snapshot(candidate, verify=True)
            return _json_response(
                {
                    "plan": snapshot.to_dict(),
                    "schema_version": STUDIO_SCHEMA_VERSION,
                },
                max_bytes=MAX_REPLAY_RESPONSE_BYTES,
            )
        except MotionPlanStoreError:
            return _error_response("not_found")
        except Exception:
            return _error_response("application_error")

    def _match_stream_route(self, request: _Request) -> str | None:
        prefix = "/api/v1/sessions/"
        suffix = "/stream"
        if not (request.target.startswith(prefix) and request.target.endswith(suffix)):
            return None
        candidate = request.target[len(prefix) : -len(suffix)]
        if not candidate or "/" in candidate or "?" in request.target or "#" in request.target:
            return None
        return candidate

    async def _stream_head_response(self, session: str) -> _Response:
        try:
            snapshot = await self._get_preview(session)
            if not isinstance(cast(object, snapshot), SimulationPreviewSnapshot):
                raise ValueError
            return _Response(200, "text/event-stream; charset=utf-8", b"")
        except StudioApplicationError as error:
            return _application_error_response(error)
        except Exception:
            return _error_response("application_error")

    async def _handle_sse_stream(
        self,
        writer: asyncio.StreamWriter,
        request: _Request,
        session: str,
    ) -> None:
        host_failure = self._validate_host(request.headers)
        if host_failure is not None:
            await _write_response(writer, host_failure, suppress_body=False)
            return
        origin_failure = self._validate_origin(request.headers)
        if origin_failure is not None:
            await _write_response(writer, origin_failure, suppress_body=False)
            return
        if not self._valid_capability(request.headers):
            await _write_response(writer, _error_response("request_rejected"), suppress_body=False)
            return
        if _SESSION_PATTERN.fullmatch(session) is None:
            await _write_response(writer, _error_response("invalid_request"), suppress_body=False)
            return

        try:
            async with asyncio.timeout(APPLICATION_TIMEOUT_SECONDS):
                first_snapshot = await self._get_preview(session)
            if not isinstance(cast(object, first_snapshot), SimulationPreviewSnapshot):
                raise ValueError
        except StudioApplicationError as error:
            await _write_response(writer, _application_error_response(error), suppress_body=False)
            return
        except Exception:
            await _write_response(writer, _error_response("application_error"), suppress_body=False)
            return

        header_lines = [
            "HTTP/1.1 200 OK",
            "Content-Type: text/event-stream; charset=utf-8",
            "Connection: close",
            *(f"{name}: {value}" for name, value in _SECURITY_HEADERS),
        ]
        writer.write(("\r\n".join(header_lines) + "\r\n\r\n").encode("ascii"))
        await writer.drain()

        sampling_hz = round(1.0 / self._stream_interval_seconds, 2)
        sequence = 0
        current_snapshot: SimulationPreviewSnapshot | None = first_snapshot

        while not self._closing:
            if current_snapshot is not None:
                sequence += 1
                frame = build_telemetry_frame(
                    session=session,
                    snapshot=current_snapshot,
                    sequence_number=sequence,
                    sampling_rate_hz=sampling_hz,
                    buffer_limit=DEFAULT_TELEMETRY_BUFFER_LIMIT,
                )
                writer.write(format_sse_event("telemetry", sequence, frame.to_document()))
                for resource in current_snapshot.resources:
                    if resource.health_summary:
                        diagnosis = classify_fault(resource.health_summary)
                        log_record = StructuredLogRecord(
                            schema_version=STUDIO_SCHEMA_VERSION,
                            sequence_number=sequence,
                            timestamp_utc=frame.timestamp_utc,
                            level="ERROR" if diagnosis.severity == "error" else "WARNING",
                            source=resource.identity.value,
                            correlation_id=frame.correlation_id,
                            fault_code=diagnosis.fault_code,
                            message=resource.health_summary,
                        )
                        writer.write(
                            format_sse_event("diagnostic", sequence, log_record.to_document())
                        )
                await writer.drain()
                if self._max_stream_events is not None and sequence >= self._max_stream_events:
                    return

            await asyncio.sleep(self._stream_interval_seconds)
            if self._closing:
                return
            try:
                async with asyncio.timeout(APPLICATION_TIMEOUT_SECONDS):
                    next_snapshot = await self._get_preview(session)
                if not isinstance(cast(object, next_snapshot), SimulationPreviewSnapshot):
                    raise ValueError
                current_snapshot = next_snapshot
            except StudioApplicationError as error:
                sequence += 1
                diagnosis = classify_fault(error.code.value)
                log_record = StructuredLogRecord(
                    schema_version=STUDIO_SCHEMA_VERSION,
                    sequence_number=sequence,
                    timestamp_utc=build_telemetry_frame(
                        session=session,
                        snapshot=first_snapshot,
                        sequence_number=sequence,
                        sampling_rate_hz=sampling_hz,
                    ).timestamp_utc,
                    level="ERROR" if diagnosis.severity == "error" else "WARNING",
                    source="runtime.stream",
                    correlation_id=f"{session}-seq-{sequence}",
                    fault_code=diagnosis.fault_code,
                    message=str(error),
                )
                writer.write(format_sse_event("diagnostic", sequence, log_record.to_document()))
                await writer.drain()
                if error.code is StudioErrorCode.SESSION_NOT_RUNNING:
                    return
                current_snapshot = None
            except Exception:
                return

    def _validate_host(self, headers: Mapping[str, tuple[str, ...]]) -> _Response | None:
        if "forwarded" in headers or any(name.startswith("x-forwarded-") for name in headers):
            return _error_response("host_rejected")
        values = headers.get("host", ())
        if len(values) != 1 or values[0] != f"{_LOOPBACK_HOST}:{self.address[1]}":
            return _error_response("host_rejected")
        return None

    def _matched_allowed_origin(
        self,
        headers: Mapping[str, tuple[str, ...]],
    ) -> str | None:
        values = headers.get("origin", ())
        if len(values) == 1 and values[0] in self._allowed_origins:
            return values[0]
        return None

    def _validate_origin(
        self,
        headers: Mapping[str, tuple[str, ...]],
    ) -> _Response | None:
        values = headers.get("origin", ())
        if len(values) > 1:
            return _error_response("request_rejected")
        if values and values[0] != self.origin and values[0] not in self._allowed_origins:
            return _error_response("request_rejected")
        return None

    def _workspace_snapshot_get_response(self) -> _Response:
        store = self._workspace_store_path
        try:
            if store.is_symlink():
                return _error_response("request_rejected")
            if not store.is_file():
                return _json_response(
                    {
                        "exists": False,
                        "schema_version": STUDIO_SCHEMA_VERSION,
                        "snapshot": None,
                    }
                )
            raw = store.read_bytes()
            if len(raw) > MAX_WORKSPACE_SNAPSHOT_BYTES:
                return _error_response("application_error")
            decoded: object = json.loads(raw.decode("utf-8"))
            if not isinstance(decoded, Mapping):
                return _error_response("application_error")
            return _json_response(
                {
                    "exists": True,
                    "schema_version": STUDIO_SCHEMA_VERSION,
                    "snapshot": cast(Mapping[str, object], decoded),
                },
                max_bytes=MAX_WORKSPACE_SNAPSHOT_BYTES + 1024,
            )
        except (OSError, UnicodeDecodeError, json.JSONDecodeError):
            return _error_response("application_error")

    def _workspace_snapshot_save_response(self, body: bytes) -> _Response:
        if not body or len(body) > MAX_WORKSPACE_SNAPSHOT_BYTES:
            return _error_response("invalid_request")
        try:
            decoded: object = json.loads(body.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            return _error_response("invalid_request")
        if not isinstance(decoded, Mapping):
            return _error_response("invalid_request")
        store = self._workspace_store_path
        try:
            if store.is_symlink():
                return _error_response("request_rejected")
            store.parent.mkdir(parents=True, exist_ok=True)
            encoded = (
                json.dumps(
                    cast(Mapping[str, object], decoded),
                    allow_nan=False,
                    ensure_ascii=False,
                    sort_keys=True,
                )
                + "\n"
            ).encode("utf-8")
            if len(encoded) > MAX_WORKSPACE_SNAPSHOT_BYTES:
                return _error_response("request_too_large")
            tmp_path = store.with_suffix(".tmp")
            if tmp_path.is_symlink():
                return _error_response("request_rejected")
            fd = os.open(
                str(tmp_path),
                os.O_WRONLY | os.O_CREAT | os.O_TRUNC | getattr(os, "O_NOFOLLOW", 0),
                0o600,
            )
            with os.fdopen(fd, "wb") as handle:
                handle.write(encoded)
            os.replace(tmp_path, store)
            return _json_response(
                {
                    "bytes": len(encoded),
                    "saved": True,
                    "schema_version": STUDIO_SCHEMA_VERSION,
                }
            )
        except (OSError, ValueError):
            return _error_response("application_error")

    def _valid_capability(self, headers: Mapping[str, tuple[str, ...]]) -> bool:
        expected = self._capability
        values = headers.get(_CAPABILITY_HEADER_KEY, ())
        if expected is None or len(values) != 1 or _TOKEN_PATTERN.fullmatch(values[0]) is None:
            return False
        return secrets.compare_digest(values[0], expected)

    async def _sessions_response(self) -> _Response:
        try:
            sessions = await self._list_sessions()
            if (
                type(sessions) is not tuple
                or any(type(session) is not str for session in sessions)
                or len(sessions) > 64
                or any(_SESSION_PATTERN.fullmatch(session) is None for session in sessions)
                or tuple(sorted(sessions)) != sessions
                or len(set(sessions)) != len(sessions)
            ):
                raise ValueError
            return _json_response(
                {"schema_version": STUDIO_SCHEMA_VERSION, "sessions": list(sessions)}
            )
        except StudioApplicationError as error:
            return _application_error_response(error)
        except Exception:
            return _error_response("sessions_unavailable")

    async def _preview_response(self, session: str) -> _Response:
        try:
            snapshot = await self._get_preview(session)
            if not isinstance(cast(object, snapshot), SimulationPreviewSnapshot):
                raise ValueError
            encoded = render_simulation_preview_json(snapshot).encode("utf-8")
            if len(encoded) > MAX_API_RESPONSE_BYTES:
                raise _ResponseTooLarge
            return _Response(200, "application/json; charset=utf-8", encoded)
        except StudioApplicationError as error:
            return _application_error_response(error)
        except Exception:
            return _error_response("application_error")

    async def _runtime_info_response(self) -> _Response:
        try:
            info = await self._get_runtime_info()
            if (
                not isinstance(cast(object, info), StudioRuntimeInfo)
                or info.schema_version != STUDIO_SCHEMA_VERSION
                or type(info.package_version) is not str
                or not info.package_version.strip()
                or type(info.supported_config_schemas) is not tuple
                or any(
                    type(version) is not str or not version.strip()
                    for version in info.supported_config_schemas
                )
                or type(info.registered_models) is not tuple
                or len(info.registered_models) > 64
            ):
                raise ValueError
            serialized_models: list[dict[str, object]] = []
            seen_models: set[str] = set()
            for item in info.registered_models:
                if (
                    not isinstance(cast(object, item), RuntimeModelSummary)
                    or type(item.model) is not str
                    or not item.model.strip()
                    or item.model in seen_models
                    or type(item.category) is not str
                    or not item.category.strip()
                    or type(item.capabilities) is not tuple
                    or any(
                        type(cap) is not str or not cap.strip()
                        for cap in item.capabilities
                    )
                ):
                    raise ValueError
                seen_models.add(item.model)
                serialized_models.append(
                    {
                        "capabilities": list(item.capabilities),
                        "category": item.category,
                        "model": item.model,
                    }
                )
            return _json_response(
                {
                    "package_version": info.package_version,
                    "registered_models": serialized_models,
                    "schema_version": STUDIO_SCHEMA_VERSION,
                    "supported_config_schemas": list(info.supported_config_schemas),
                }
            )
        except StudioApplicationError as error:
            return _application_error_response(error)
        except Exception:
            return _error_response("application_error")

    async def _history_runs_response(self) -> _Response:
        try:
            persisted_runs: tuple[ReplayRunSummary, ...] = ()
            try:
                raw_persisted = await self._list_history_runs()
                if (
                    type(raw_persisted) is tuple
                    and len(raw_persisted) <= 100
                    and all(
                        isinstance(cast(object, item), ReplayRunSummary)
                        for item in raw_persisted
                    )
                ):
                    persisted_runs = raw_persisted
                elif not self._machine_control.list_replay_runs():
                    raise ValueError
            except StudioApplicationError:
                if not self._machine_control.list_replay_runs():
                    raise
            except Exception:
                if not self._machine_control.list_replay_runs():
                    raise
            live_runs = self._machine_control.list_replay_runs()
            merged: list[ReplayRunSummary] = []
            seen_ids: set[str] = set()
            for item in (*live_runs, *persisted_runs):
                if item.run_id in seen_ids:
                    continue
                seen_ids.add(item.run_id)
                merged.append(item)
                if len(merged) >= 100:
                    break
            return _json_response(
                {
                    "runs": [item.to_document() for item in merged],
                    "schema_version": STUDIO_SCHEMA_VERSION,
                },
                max_bytes=MAX_REPLAY_RESPONSE_BYTES,
            )
        except StudioApplicationError as error:
            return _application_error_response(error)
        except Exception:
            return _error_response("history_unavailable")

    def _web_app_response(self, target: str) -> _Response:
        web_root = self._web_app_root
        if web_root is None:
            return _error_response("not_found")
        if target in {"/app", "/app/"}:
            asset_dir = web_root
            filename = "index.html"
        else:
            filename = target[len("/app/assets/") :]
            if not filename or "/" in filename or _WEB_APP_ASSET_NAME.fullmatch(filename) is None:
                return _error_response("not_found")
            asset_dir = web_root / "assets"
        suffix = Path(filename).suffix.lower()
        content_type = _WEB_APP_CONTENT_TYPES.get(suffix)
        if content_type is None:
            return _error_response("not_found")
        try:
            body = _read_static_asset(
                asset_dir,
                filename,
                max_bytes=MAX_WEB_APP_ASSET_BYTES,
            )
        except _StaticNotFound:
            return _error_response("not_found")
        except _ResponseTooLarge:
            return _error_response("application_error")
        return _Response(200, content_type, body, csp_override=_WEB_APP_CSP)

    async def _run_replay_response(self, run_id: str) -> _Response:
        try:
            live_timeline = self._machine_control.get_replay_timeline(
                run_id,
                schema_version=STUDIO_SCHEMA_VERSION,
            )
            if live_timeline is not None:
                return _json_response(
                    live_timeline.to_document(),
                    max_bytes=MAX_REPLAY_RESPONSE_BYTES,
                )
            timeline = await self._get_run_replay(run_id)
            if (
                not isinstance(cast(object, timeline), ReplayTimeline)
                or timeline.schema_version != STUDIO_SCHEMA_VERSION
            ):
                raise ValueError
            return _json_response(
                timeline.to_document(),
                max_bytes=MAX_REPLAY_RESPONSE_BYTES,
            )
        except StudioApplicationError as error:
            return _application_error_response(error)
        except Exception:
            return _error_response("history_unavailable")


async def _read_request(reader: asyncio.StreamReader) -> _Request:
    total = 0
    request_line = await _read_line(reader, MAX_REQUEST_LINE_BYTES)
    total += len(request_line)
    try:
        decoded_request = request_line[:-2].decode("ascii")
    except UnicodeDecodeError as error:
        raise _RequestInvalid from error
    parts = decoded_request.split(" ")
    if len(parts) != 3 or not all(parts) or parts[2] != "HTTP/1.1":
        raise _RequestInvalid
    method, target, _version = parts
    if not method.isascii() or not method.isupper() or not method.isalpha():
        raise _RequestInvalid

    headers: dict[str, list[str]] = {}
    field_count = 0
    while True:
        line = await _read_line(reader, MAX_HEADER_LINE_BYTES)
        total += len(line)
        if total > MAX_REQUEST_HEAD_BYTES:
            raise _RequestTooLarge
        if line == b"\r\n":
            break
        field_count += 1
        if field_count > MAX_HEADER_FIELDS:
            raise _RequestTooLarge
        try:
            decoded = line[:-2].decode("iso-8859-1")
        except UnicodeDecodeError as error:
            raise _RequestInvalid from error
        if ":" not in decoded:
            raise _RequestInvalid
        name, value = decoded.split(":", 1)
        if _HEADER_NAME_PATTERN.fullmatch(name) is None:
            raise _RequestInvalid
        value = value.strip(" \t")
        if any(
            (ord(character) < 32 and character != "\t") or ord(character) == 127
            for character in value
        ):
            raise _RequestInvalid
        headers.setdefault(name.lower(), []).append(value)

    if "transfer-encoding" in headers:
        raise _RequestInvalid
    content_lengths = headers.get("content-length", [])
    if len(content_lengths) > 1:
        raise _RequestInvalid
    body = b""
    if content_lengths:
        raw_len = content_lengths[0]
        if not raw_len.isdigit():
            raise _RequestInvalid
        length = int(raw_len)
        if length > 0:
            if method != "POST" or target not in {
                "/api/v1/simulation/forge",
                "/api/v1/motion/plan",
                "/api/v1/policy/shield",
                "/api/v1/library/designs",
                "/api/v1/machine/command",
                "/api/v1/observe/hil-compare",
                "/api/v1/workspace-snapshot",
                "/api/v1/project/files",
                "/api/v1/project/run",
            }:
                raise _RequestInvalid
            max_body_bytes = (
                MAX_LIBRARY_IMPORT_REQUEST_BYTES
                if target == "/api/v1/library/designs"
                else (
                    MAX_WORKSPACE_SNAPSHOT_BYTES
                    if target in {"/api/v1/workspace-snapshot", "/api/v1/project/files"}
                    else (
                        MAX_REPLAY_RESPONSE_BYTES
                        if target == "/api/v1/observe/hil-compare"
                        else 65536
                    )
                )
            )
            if length > max_body_bytes:
                raise _RequestTooLarge
            try:
                body = await reader.readexactly(length)
            except asyncio.IncompleteReadError as error:
                raise _RequestInvalid from error
    if "expect" in headers or "upgrade" in headers:
        raise _RequestInvalid
    return _Request(
        method,
        target,
        {name: tuple(values) for name, values in headers.items()},
        body,
    )


async def _read_line(reader: asyncio.StreamReader, limit: int) -> bytes:
    try:
        line = await reader.readuntil(b"\r\n")
    except (asyncio.IncompleteReadError, asyncio.LimitOverrunError) as error:
        if isinstance(error, asyncio.LimitOverrunError):
            raise _RequestTooLarge from error
        raise _RequestInvalid from error
    if len(line) > limit:
        raise _RequestTooLarge
    return line


async def _write_response(
    writer: asyncio.StreamWriter,
    response: _Response,
    *,
    suppress_body: bool,
) -> None:
    reason = _STATUS_REASONS[response.status]
    lines = [
        f"HTTP/1.1 {response.status} {reason}",
        f"Content-Type: {response.content_type}",
        f"Content-Length: {len(response.body)}",
        "Connection: close",
    ]
    extra_names = {name.lower() for name, _ in response.extra_headers}
    for name, value in _SECURITY_HEADERS:
        if name.lower() in extra_names:
            continue
        effective = (
            response.csp_override
            if name == "Content-Security-Policy" and response.csp_override is not None
            else value
        )
        lines.append(f"{name}: {effective}")
    lines.extend(f"{name}: {value}" for name, value in response.extra_headers)
    head = ("\r\n".join(lines) + "\r\n\r\n").encode("ascii")
    writer.write(head if suppress_body else head + response.body)
    await writer.drain()


def _with_cors_headers(response: _Response, allowed_origin: str) -> _Response:
    cors_headers: tuple[tuple[str, str], ...] = (
        ("Access-Control-Allow-Origin", allowed_origin),
        ("Access-Control-Allow-Private-Network", "true"),
        ("Cross-Origin-Resource-Policy", "cross-origin"),
        ("Vary", "Origin"),
    )
    return _Response(
        response.status,
        response.content_type,
        response.body,
        extra_headers=(*response.extra_headers, *cors_headers),
        csp_override=response.csp_override,
    )


def _json_response(
    document: Mapping[str, object],
    *,
    max_bytes: int = MAX_API_RESPONSE_BYTES,
) -> _Response:
    encoded = json.dumps(
        document,
        allow_nan=False,
        ensure_ascii=False,
        separators=(",", ":"),
        sort_keys=True,
    ).encode("utf-8")
    if len(encoded) > max_bytes:
        return _error_response("application_error")
    return _Response(200, "application/json; charset=utf-8", encoded)


def _error_response(
    code: str,
    *,
    extra_headers: tuple[tuple[str, str], ...] = (),
) -> _Response:
    status, message = _ERRORS[code]
    body = json.dumps(
        {
            "error": {"code": code, "message": message},
            "schema_version": STUDIO_SCHEMA_VERSION,
        },
        ensure_ascii=True,
        separators=(",", ":"),
        sort_keys=True,
    ).encode("ascii")
    return _Response(status, "application/json; charset=utf-8", body, extra_headers)


def _application_error_response(error: StudioApplicationError) -> _Response:
    return _error_response(_APPLICATION_ERROR_CODES[error.code])


def _validate_asset_root(root: Path) -> Path:
    if not root.is_absolute():
        raise StudioHostConfigurationError
    try:
        result = os.lstat(root)
    except OSError:
        raise StudioHostConfigurationError from None
    if (
        not stat.S_ISDIR(result.st_mode)
        or stat.S_ISLNK(result.st_mode)
        or result.st_uid != os.geteuid()
        or stat.S_IMODE(result.st_mode) & 0o022
    ):
        raise StudioHostConfigurationError
    return root


def _read_static_asset(
    root: Path,
    name: str,
    *,
    max_bytes: int = MAX_STATIC_RESPONSE_BYTES,
) -> bytes:
    root_before = _safe_static_status(root, expected_directory=True)
    path = root / name
    flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0)
    try:
        descriptor = os.open(path, flags)
    except OSError:
        raise _StaticNotFound from None
    try:
        before = os.fstat(descriptor)
        if not _safe_static_file(before):
            raise _StaticNotFound
        if before.st_size > max_bytes:
            raise _ResponseTooLarge
        body = os.read(descriptor, max_bytes + 1)
        after = os.fstat(descriptor)
    finally:
        os.close(descriptor)
    root_after = _safe_static_status(root, expected_directory=True)
    if (
        len(body) > max_bytes
        or _status_signature(before) != _status_signature(after)
        or _status_signature(root_before) != _status_signature(root_after)
        or len(body) != before.st_size
    ):
        raise _ResponseTooLarge
    return body


def _safe_static_status(path: Path, *, expected_directory: bool) -> os.stat_result:
    try:
        result = os.lstat(path)
    except OSError:
        raise _StaticNotFound from None
    kind_matches = stat.S_ISDIR(result.st_mode) if expected_directory else stat.S_ISREG(
        result.st_mode
    )
    if (
        not kind_matches
        or stat.S_ISLNK(result.st_mode)
        or result.st_uid != os.geteuid()
        or stat.S_IMODE(result.st_mode) & 0o022
    ):
        raise _StaticNotFound
    return result


def _safe_static_file(result: os.stat_result) -> bool:
    return (
        stat.S_ISREG(result.st_mode)
        and result.st_uid == os.geteuid()
        and not stat.S_IMODE(result.st_mode) & 0o022
    )


def _status_signature(
    result: os.stat_result,
) -> tuple[int, int, int, int, int, int, int]:
    return (
        result.st_dev,
        result.st_ino,
        result.st_mode,
        result.st_uid,
        result.st_size,
        result.st_mtime_ns,
        result.st_ctime_ns,
    )
