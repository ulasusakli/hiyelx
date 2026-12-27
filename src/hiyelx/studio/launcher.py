"""Installed-asset launcher for the local read-only Studio Host."""

from __future__ import annotations

import asyncio
import json
import os
import stat
import tempfile
import webbrowser
from collections.abc import Awaitable, Callable, Generator
from contextlib import contextmanager
from dataclasses import dataclass
from importlib.resources import files
from importlib.resources.abc import Traversable
from pathlib import Path
from typing import Literal, Protocol

from hiyelx.studio.host import StudioHost

STUDIO_WEB_DIST_DIRNAME = "web_dist"
StudioWebBundleMode = Literal[
    "explicit",
    "bundled_wheel",
    "repo_dist",
    "cwd_dist",
    "embedded_fallback",
]


@dataclass(frozen=True, slots=True)
class StudioWebBundleResolution:
    """Resolved HIYELX Studio web bundle location and origin mode."""

    mode: StudioWebBundleMode
    root: Path | None

STUDIO_ASSET_NAMES = (
    "index.html",
    "studio.css",
    "fixtures.js",
    "app.js",
    "host-client.js",
    "live.html",
    "live-app.js",
)

BrowserOpener = Callable[[str], bool]
LaunchUrlCallback = Callable[[str], None]
ReadyCallback = Callable[[], None]
ShutdownWaiter = Callable[[], Awaitable[None]]


class StudioLauncherError(Exception):
    """Base class for fixed, non-sensitive Studio launcher failures."""


class StudioAssetError(StudioLauncherError):
    """Raised when the installed Studio assets cannot be staged safely."""

    def __init__(self) -> None:
        super().__init__("Studio assets are unavailable.")


class StudioBrowserOpenError(StudioLauncherError):
    """Raised when the default browser cannot be opened."""

    def __init__(self) -> None:
        super().__init__("Studio browser could not be opened.")


class StudioLauncherLifecycleError(StudioLauncherError):
    """Raised when launcher-owned Host lifecycle work fails."""

    def __init__(self) -> None:
        super().__init__("Studio launcher lifecycle failed.")


class StudioHostHandle(Protocol):
    """Minimum Host lifecycle surface owned by the launcher."""

    @property
    def launch_url(self) -> str: ...

    async def start(self) -> None: ...

    async def close(self) -> None: ...


StudioHostFactory = Callable[[Path], StudioHostHandle]


def _is_safe_web_bundle_dir(candidate: Path) -> bool:
    try:
        if candidate.is_symlink() or not candidate.is_dir():
            return False
        index_file = candidate / "index.html"
        return not index_file.is_symlink() and index_file.is_file()
    except OSError:
        return False


def resolve_web_app_bundle(
    app_dir: Path | None = None,
    *,
    package_root: Path | None = None,
    repo_root: Path | None = None,
    cwd: Path | None = None,
) -> StudioWebBundleResolution:
    """Resolve a built HIYELX Studio web console bundle and report its source mode."""
    if app_dir is not None:
        explicit_candidate = app_dir.expanduser()
        if _is_safe_web_bundle_dir(explicit_candidate):
            return StudioWebBundleResolution(mode="explicit", root=explicit_candidate.resolve())
        return StudioWebBundleResolution(mode="embedded_fallback", root=None)

    studio_pkg_root = Path(__file__).resolve().parent if package_root is None else package_root
    checkout_root = Path(__file__).resolve().parents[3] if repo_root is None else repo_root
    working_dir = Path.cwd() if cwd is None else cwd

    candidates: tuple[tuple[StudioWebBundleMode, Path], ...] = (
        ("bundled_wheel", studio_pkg_root / STUDIO_WEB_DIST_DIRNAME),
        ("repo_dist", checkout_root / "studio-app" / "apps" / "desktop" / "dist"),
        ("cwd_dist", working_dir / "studio-app" / "apps" / "desktop" / "dist"),
    )
    for mode, candidate in candidates:
        if _is_safe_web_bundle_dir(candidate):
            return StudioWebBundleResolution(mode=mode, root=candidate.resolve())
    return StudioWebBundleResolution(mode="embedded_fallback", root=None)


def resolve_web_app_root(app_dir: Path | None = None) -> Path | None:
    """Resolve a built HIYELX Studio web console directory when present."""
    return resolve_web_app_bundle(app_dir).root


def _write_credentials_file_sync(path: Path, credentials: dict[str, str]) -> None:
    target = path.expanduser()
    if target.exists() and target.is_symlink():
        raise StudioLauncherLifecycleError
    target.parent.mkdir(parents=True, exist_ok=True)
    fd = os.open(
        str(target),
        os.O_WRONLY | os.O_CREAT | os.O_TRUNC | getattr(os, "O_NOFOLLOW", 0),
        0o600,
    )
    try:
        os.chmod(fd, 0o600)
        encoded = (json.dumps(credentials, indent=2, sort_keys=True) + "\n").encode("utf-8")
        with os.fdopen(fd, "wb") as handle:
            handle.write(encoded)
    except Exception:
        raise StudioLauncherLifecycleError from None


async def launch_studio(
    *,
    browser_opener: BrowserOpener | None = None,
    host_factory: StudioHostFactory | None = None,
    ready_callback: ReadyCallback | None = None,
    launch_url_callback: LaunchUrlCallback | None = None,
    shutdown_waiter: ShutdownWaiter | None = None,
    web_app_root: Path | None = None,
    port: int = 0,
    credentials_path: Path | None = None,
    allowed_origins: tuple[str, ...] = (),
    project_dir: Path | None = None,
    open_browser: bool = True,
) -> None:
    """Run one foreground Studio Host from private installed-asset copies."""
    opener = _open_default_browser if browser_opener is None else browser_opener
    factory: StudioHostFactory
    if host_factory is not None:
        factory = host_factory
    elif web_app_root is None and port == 0 and not allowed_origins and project_dir is None:
        factory = StudioHost
    else:
        resolved_web_root = web_app_root
        requested_port = port
        configured_origins = allowed_origins
        configured_project_dir = project_dir

        def _configured_factory(asset_root: Path) -> StudioHostHandle:
            return StudioHost(
                asset_root,
                port=requested_port,
                web_app_root=resolved_web_root,
                allowed_origins=configured_origins,
                project_dir=configured_project_dir,
            )

        factory = _configured_factory

    waiter = _wait_forever if shutdown_waiter is None else shutdown_waiter

    with _materialized_asset_root() as asset_root:
        try:
            host = factory(asset_root)
        except Exception:
            raise StudioLauncherLifecycleError from None

        try:
            try:
                await host.start()
            except asyncio.CancelledError:
                raise
            except Exception:
                raise StudioLauncherLifecycleError from None

            if credentials_path is not None:
                if not isinstance(host, StudioHost):
                    raise StudioLauncherLifecycleError
                try:
                    await asyncio.to_thread(
                        _write_credentials_file_sync,
                        credentials_path,
                        host.export_credentials(),
                    )
                except StudioLauncherLifecycleError:
                    raise
                except Exception:
                    raise StudioLauncherLifecycleError from None

            try:
                launch_url = (
                    host.web_launch_url
                    if web_app_root is not None and isinstance(host, StudioHost)
                    else host.launch_url
                )
            except Exception:
                raise StudioLauncherLifecycleError from None

            if launch_url_callback is not None:
                try:
                    launch_url_callback(launch_url)
                except Exception:
                    raise StudioLauncherLifecycleError from None

            if open_browser:
                try:
                    opened = opener(launch_url)
                except Exception:
                    raise StudioBrowserOpenError from None
                if not opened:
                    raise StudioBrowserOpenError

            if ready_callback is not None:
                try:
                    ready_callback()
                except Exception:
                    raise StudioLauncherLifecycleError from None
            await waiter()
        finally:
            try:
                await host.close()
            except asyncio.CancelledError:
                raise StudioLauncherLifecycleError from None
            except Exception:
                raise StudioLauncherLifecycleError from None


def _open_default_browser(url: str) -> bool:
    return webbrowser.open(url, new=2, autoraise=True)


async def _wait_forever() -> None:
    await asyncio.Event().wait()


def _installed_asset_root() -> Traversable:
    try:
        return files("hiyelx.studio").joinpath("assets")
    except Exception:
        raise StudioAssetError from None


@contextmanager
def _materialized_asset_root(
    source_root: Traversable | None = None,
) -> Generator[Path]:
    source = _installed_asset_root() if source_root is None else source_root
    try:
        temporary = tempfile.TemporaryDirectory(prefix="hiyelx-studio-")
    except OSError:
        raise StudioAssetError from None

    try:
        destination = Path(temporary.name)
        try:
            destination.chmod(0o700)
            _copy_assets(source, destination)
        except StudioAssetError:
            raise
        except (OSError, TypeError, ValueError):
            raise StudioAssetError from None
        yield destination
    finally:
        try:
            temporary.cleanup()
        except OSError:
            raise StudioAssetError from None


def _copy_assets(source_root: Traversable, destination: Path) -> None:
    try:
        if not source_root.is_dir() or _is_filesystem_symlink(source_root):
            raise StudioAssetError
        entries = tuple(source_root.iterdir())
    except (OSError, TypeError):
        raise StudioAssetError from None
    names = tuple(entry.name for entry in entries)
    if len(entries) != len(STUDIO_ASSET_NAMES) or set(names) != set(STUDIO_ASSET_NAMES):
        raise StudioAssetError

    sources = {entry.name: entry for entry in entries}
    for name in STUDIO_ASSET_NAMES:
        source = sources[name]
        if not source.is_file() or _is_filesystem_symlink(source):
            raise StudioAssetError
        _copy_private_file(source, destination / name)


def _is_filesystem_symlink(source: Traversable) -> bool:
    if not isinstance(source, os.PathLike):
        return False
    try:
        return stat.S_ISLNK(os.lstat(source).st_mode)
    except OSError:
        raise StudioAssetError from None


def _copy_private_file(source: Traversable, destination: Path) -> None:
    flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_NOFOLLOW", 0)
    try:
        descriptor = os.open(destination, flags, 0o600)
    except OSError:
        raise StudioAssetError from None
    try:
        os.fchmod(descriptor, 0o600)
        with source.open("rb") as source_file:
            while chunk := source_file.read(64 * 1024):
                view = memoryview(chunk)
                while view:
                    written = os.write(descriptor, view)
                    if written <= 0:
                        raise StudioAssetError
                    view = view[written:]
    except StudioAssetError:
        raise
    except (OSError, TypeError, ValueError):
        raise StudioAssetError from None
    finally:
        os.close(descriptor)

    try:
        result = os.lstat(destination)
    except OSError:
        raise StudioAssetError from None
    if (
        not stat.S_ISREG(result.st_mode)
        or stat.S_ISLNK(result.st_mode)
        or result.st_uid != os.geteuid()
        or stat.S_IMODE(result.st_mode) != 0o600
    ):
        raise StudioAssetError
