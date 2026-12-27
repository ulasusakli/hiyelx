"""Fail-closed local project folder sync store for HIYELX StudioHost (ADR 0011).

Provides bounded, capability-authenticated bidirectional synchronization of strictly
allowlisted HIYELX configuration files (`robot.yaml`, `environment.yaml`) and explicit
on-demand starter writes (`pyproject.toml`, `<name>.py`) inside a local IDE project root.
"""

from __future__ import annotations

import contextlib
import hashlib
import os
import re
import stat
import tempfile
from collections.abc import Mapping
from pathlib import Path
from threading import RLock
from typing import Final

from hiyelx.config.v2.loader import load_robot_config_from_str
from hiyelx.environment import parse_working_environment_yaml

MAX_PROJECT_FILE_BYTES: Final[int] = 131_072
SYNCED_CONFIG_FILENAMES: Final[tuple[str, ...]] = ("robot.yaml", "environment.yaml")
_STARTER_PY_PATTERN: Final[re.Pattern[str]] = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_-]{0,47}\.py$")
_ALLOWED_STARTER_EXACT: Final[frozenset[str]] = frozenset({"pyproject.toml"})


class ProjectSyncError(Exception):
    """Sanitized, non-sensitive error mapped to StudioHost HTTP error codes."""

    def __init__(self, code: str = "invalid_request") -> None:
        super().__init__(code)
        self.code = code


def _is_valid_synced_filename(name: str) -> bool:
    return name in SYNCED_CONFIG_FILENAMES


def _is_valid_starter_filename(name: str) -> bool:
    if name in _ALLOWED_STARTER_EXACT:
        return True
    return _STARTER_PY_PATTERN.fullmatch(name) is not None


def _validate_filename(raw: object) -> tuple[str, bool]:
    """Return `(filename, is_synced_config)` or raise `ProjectSyncError`."""
    if not isinstance(raw, str):
        raise ProjectSyncError("invalid_request")
    name = raw.strip()
    if (
        not name
        or "/" in name
        or "\\" in name
        or ".." in name
        or name.startswith(".")
        or name == "api-key.json"
    ):
        raise ProjectSyncError("invalid_request")
    if _is_valid_synced_filename(name):
        return name, True
    if _is_valid_starter_filename(name):
        return name, False
    raise ProjectSyncError("invalid_request")


def _validate_project_dir(root: Path) -> Path:
    resolved = root.expanduser()
    try:
        info = os.lstat(resolved)
    except OSError as exc:
        raise ProjectSyncError("invalid_request") from exc
    if stat.S_ISLNK(info.st_mode) or not stat.S_ISDIR(info.st_mode):
        raise ProjectSyncError("invalid_request")
    return resolved.resolve()


def _validate_yaml_content(filename: str, content: str) -> tuple[bool, str | None]:
    """Validate `robot.yaml` / `environment.yaml` against HIYELX v2 schemas."""
    if filename == "robot.yaml":
        try:
            load_robot_config_from_str(content)
        except Exception as exc:  # noqa: BLE001
            return False, str(exc)[:200]
        return True, None
    if filename == "environment.yaml":
        try:
            parse_working_environment_yaml(content)
        except Exception as exc:  # noqa: BLE001
            return False, str(exc)[:200]
        return True, None
    return True, None


def _read_safe_project_file(root: Path, filename: str) -> tuple[bytes | None, int | None]:
    """Read one regular non-symlink file inside `root` bounded to `MAX_PROJECT_FILE_BYTES`."""
    target = root / filename
    try:
        lstat_info = os.lstat(target)
    except FileNotFoundError:
        return None, None
    except OSError as exc:
        raise ProjectSyncError("application_error") from exc
    if stat.S_ISLNK(lstat_info.st_mode) or not stat.S_ISREG(lstat_info.st_mode):
        raise ProjectSyncError("invalid_request")
    if target.resolve().parent != root:
        raise ProjectSyncError("invalid_request")
    if lstat_info.st_size > MAX_PROJECT_FILE_BYTES:
        raise ProjectSyncError("request_too_large")

    flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0)
    try:
        fd = os.open(str(target), flags)
    except FileNotFoundError:
        return None, None
    except OSError as exc:
        raise ProjectSyncError("application_error") from exc
    try:
        fstat_info = os.fstat(fd)
        if not stat.S_ISREG(fstat_info.st_mode):
            raise ProjectSyncError("invalid_request")
        if fstat_info.st_size > MAX_PROJECT_FILE_BYTES:
            raise ProjectSyncError("request_too_large")
        data = os.read(fd, MAX_PROJECT_FILE_BYTES + 1)
        if len(data) > MAX_PROJECT_FILE_BYTES:
            raise ProjectSyncError("request_too_large")
        return data, fstat_info.st_mtime_ns
    finally:
        os.close(fd)


def _atomic_write_project_file(root: Path, filename: str, encoded: bytes) -> int:
    """Atomically write `encoded` to `root / filename` without following symlinks."""
    target = root / filename
    try:
        lstat_info = os.lstat(target)
    except FileNotFoundError:
        lstat_info = None
    except OSError as exc:
        raise ProjectSyncError("application_error") from exc

    if lstat_info is not None:
        if stat.S_ISLNK(lstat_info.st_mode) or not stat.S_ISREG(lstat_info.st_mode):
            raise ProjectSyncError("invalid_request")
        if target.resolve().parent != root:
            raise ProjectSyncError("invalid_request")

    tmp_path: Path | None = None
    try:
        with tempfile.NamedTemporaryFile(
            mode="wb",
            dir=root,
            prefix=".hiyelx-sync-",
            suffix=".tmp",
            delete=False,
        ) as handle:
            tmp_path = Path(handle.name)
            handle.write(encoded)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(tmp_path, target)
        tmp_path = None
        return os.lstat(target).st_mtime_ns
    except OSError as exc:
        raise ProjectSyncError("application_error") from exc
    finally:
        if tmp_path is not None:
            with contextlib.suppress(OSError):
                tmp_path.unlink()


def _sha256_hex(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


class LocalProjectSyncStore:
    """Thread-safe local IDE project folder sync bridge bound to one optional root directory."""

    def __init__(self, project_dir: Path | None = None) -> None:
        self._lock = RLock()
        self._project_dir: Path | None = (
            _validate_project_dir(project_dir) if project_dir is not None else None
        )

    @property
    def enabled(self) -> bool:
        return self._project_dir is not None

    @property
    def project_dir(self) -> Path | None:
        return self._project_dir

    @property
    def project_dir_name(self) -> str | None:
        if self._project_dir is None:
            return None
        return self._project_dir.name or "project"

    def _inspect_file_locked(self, filename: str) -> dict[str, object]:
        root = self._project_dir
        assert root is not None
        try:
            raw, mtime_ns = _read_safe_project_file(root, filename)
        except ProjectSyncError as err:
            return {
                "content": None,
                "error": f"Unable to read {filename} ({err.code}).",
                "exists": True,
                "mtime_ns": None,
                "name": filename,
                "sha256": None,
                "size_bytes": 0,
                "valid": False,
            }
        if raw is None:
            return {
                "content": None,
                "error": None,
                "exists": False,
                "mtime_ns": None,
                "name": filename,
                "sha256": None,
                "size_bytes": 0,
                "valid": False,
            }
        try:
            text = raw.decode("utf-8")
        except UnicodeDecodeError:
            return {
                "content": None,
                "error": f"{filename} is not valid UTF-8 text.",
                "exists": True,
                "mtime_ns": mtime_ns,
                "name": filename,
                "sha256": _sha256_hex(raw),
                "size_bytes": len(raw),
                "valid": False,
            }
        valid, err_msg = _validate_yaml_content(filename, text)
        return {
            "content": text,
            "error": err_msg,
            "exists": True,
            "mtime_ns": mtime_ns,
            "name": filename,
            "sha256": _sha256_hex(raw),
            "size_bytes": len(raw),
            "valid": valid,
        }

    def snapshot(self, *, schema_version: str = "1") -> dict[str, object]:
        """Return a JSON-serializable snapshot of synced config files in the local project root."""
        with self._lock:
            if self._project_dir is None:
                return {
                    "enabled": False,
                    "files": {},
                    "project_dir_name": None,
                    "schema_version": schema_version,
                }
            files = {
                name: self._inspect_file_locked(name) for name in SYNCED_CONFIG_FILENAMES
            }
            return {
                "enabled": True,
                "files": files,
                "project_dir_name": self.project_dir_name,
                "schema_version": schema_version,
            }

    def handle_write(
        self,
        payload: Mapping[str, object],
        *,
        schema_version: str = "1",
    ) -> dict[str, object]:
        """Validate and atomically write one allowlisted file into the bound project directory."""
        if self._project_dir is None:
            raise ProjectSyncError("project_sync_disabled")

        raw_action = payload.get("action")
        if raw_action != "write":
            raise ProjectSyncError("invalid_request")

        filename, is_synced_config = _validate_filename(payload.get("filename"))

        raw_content = payload.get("content")
        if not isinstance(raw_content, str):
            raise ProjectSyncError("invalid_request")
        encoded = raw_content.encode("utf-8")
        if len(encoded) > MAX_PROJECT_FILE_BYTES:
            raise ProjectSyncError("request_too_large")

        if is_synced_config:
            valid, _ = _validate_yaml_content(filename, raw_content)
            if not valid:
                raise ProjectSyncError("invalid_request")

        raw_overwrite = payload.get("overwrite")
        if raw_overwrite is None:
            overwrite = is_synced_config
        elif isinstance(raw_overwrite, bool):
            overwrite = raw_overwrite
        else:
            raise ProjectSyncError("invalid_request")

        has_expected = "expected_sha256" in payload
        expected_sha = payload.get("expected_sha256")
        if has_expected and expected_sha is not None and not isinstance(expected_sha, str):
            raise ProjectSyncError("invalid_request")

        with self._lock:
            root = self._project_dir
            assert root is not None
            current_bytes, _ = _read_safe_project_file(root, filename)
            current_sha = _sha256_hex(current_bytes) if current_bytes is not None else None

            if not overwrite and current_bytes is not None:
                raise ProjectSyncError("file_exists")
            if has_expected and current_sha != expected_sha:
                raise ProjectSyncError("conflict")

            mtime_ns = _atomic_write_project_file(root, filename, encoded)
            new_sha = _sha256_hex(encoded)
            snap = self.snapshot(schema_version=schema_version)
            snap["written_file"] = {
                "mtime_ns": mtime_ns,
                "name": filename,
                "sha256": new_sha,
                "size_bytes": len(encoded),
            }
            return snap
