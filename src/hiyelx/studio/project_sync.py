"""Fail-closed local project folder sync store for HIYELX StudioHost (ADR 0011).

Provides bounded, capability-authenticated bidirectional synchronization of strictly
allowlisted HIYELX configuration files (`robot.yaml`, `environment.yaml`, `poses.yaml`),
portable motion routes (`routes/<slug>.yaml`), read-only AST discovery of Python scenes
(`scenes/<slug>.py`), and explicit on-demand starter writes (`pyproject.toml`, `<name>.py`).
"""

from __future__ import annotations

import ast
import contextlib
import hashlib
import math
import os
import re
import stat
import tempfile
from collections.abc import Mapping, Sequence
from pathlib import Path
from threading import RLock
from typing import Final, Literal, cast

import yaml

from hiyelx.config.v2.loader import load_robot_config_from_str
from hiyelx.environment import parse_working_environment_yaml
from hiyelx.motion.routes import MotionRouteSpec, load_motion_route_from_str

MAX_PROJECT_FILE_BYTES: Final[int] = 131_072
MAX_DISCOVERED_ENTRIES: Final[int] = 32
MAX_SAVED_POSES: Final[int] = 12
SYNCED_CONFIG_FILENAMES: Final[tuple[str, ...]] = (
    "robot.yaml",
    "environment.yaml",
    "poses.yaml",
    "hiyelx.yaml",
)
_STARTER_PY_PATTERN: Final[re.Pattern[str]] = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_-]{0,47}\.py$")
_ROUTE_FILE_PATTERN: Final[re.Pattern[str]] = re.compile(
    r"^routes/[A-Za-z0-9][A-Za-z0-9_-]{0,47}\.yaml$"
)
_SCENE_FILE_PATTERN: Final[re.Pattern[str]] = re.compile(
    r"^scenes/[A-Za-z0-9][A-Za-z0-9_-]{0,47}\.py$"
)
_JOINT_NAME_PATTERN: Final[re.Pattern[str]] = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.:-]{0,63}$")
_ALLOWED_STARTER_EXACT: Final[frozenset[str]] = frozenset({"pyproject.toml"})

_FileKind = Literal["synced_config", "route", "scene", "starter"]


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


def _validate_filename(raw: object) -> tuple[str, _FileKind]:
    """Return `(rel_path, kind)` or raise `ProjectSyncError`."""
    if not isinstance(raw, str):
        raise ProjectSyncError("invalid_request")
    name = raw.strip()
    if (
        not name
        or "\\" in name
        or ".." in name
        or name.startswith(".")
        or name.startswith("/")
        or name == "api-key.json"
    ):
        raise ProjectSyncError("invalid_request")
    if _ROUTE_FILE_PATTERN.fullmatch(name) is not None:
        return name, "route"
    if _SCENE_FILE_PATTERN.fullmatch(name) is not None:
        return name, "scene"
    if "/" in name:
        raise ProjectSyncError("invalid_request")
    if _is_valid_synced_filename(name):
        return name, "synced_config"
    if _is_valid_starter_filename(name):
        return name, "starter"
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


def _require_finite_float(raw: object, *, name: str) -> float:
    if isinstance(raw, bool) or not isinstance(raw, (int, float)):
        raise ValueError(f"{name} must be a finite number.")
    val = float(raw)
    if not math.isfinite(val):
        raise ValueError(f"{name} must be finite.")
    return val


def parse_saved_poses_yaml(content: str) -> list[dict[str, object]]:
    """Parse and strictly validate a HIYELX `poses.yaml` v1 document."""
    try:
        raw: object = yaml.safe_load(content)
    except yaml.YAMLError as exc:
        raise ValueError(f"Invalid YAML syntax: {exc}") from exc
    if not isinstance(raw, Mapping):
        raise ValueError("poses.yaml root must be a YAML mapping.")
    raw_map = cast(Mapping[object, object], raw)

    version = raw_map.get("schema_version")
    if str(version) != "1":
        raise ValueError("poses.yaml schema_version must be '1'.")

    kind = raw_map.get("kind")
    if kind is not None and kind != "hiyelx.saved_poses":
        raise ValueError("poses.yaml kind must be 'hiyelx.saved_poses'.")

    raw_poses_obj = raw_map.get("poses", [])
    if raw_poses_obj is None:
        raw_poses_obj = []
    if not isinstance(raw_poses_obj, list):
        raise ValueError("poses.yaml 'poses' must be a list.")
    raw_poses = cast(list[object], raw_poses_obj)
    if len(raw_poses) > MAX_SAVED_POSES:
        raise ValueError(f"poses.yaml supports at most {MAX_SAVED_POSES} saved poses.")

    seen_slots: set[int] = set()
    parsed: list[dict[str, object]] = []
    for idx, item in enumerate(raw_poses):
        if not isinstance(item, Mapping):
            raise ValueError(f"poses[{idx}] must be a mapping.")
        item_map = cast(Mapping[object, object], item)
        raw_slot = item_map.get("slot")
        if isinstance(raw_slot, bool) or not isinstance(raw_slot, int):
            raise ValueError(f"poses[{idx}].slot must be an integer in 1..{MAX_SAVED_POSES}.")
        if raw_slot < 1 or raw_slot > MAX_SAVED_POSES:
            raise ValueError(f"poses[{idx}].slot must be between 1 and {MAX_SAVED_POSES}.")
        if raw_slot in seen_slots:
            raise ValueError(f"Duplicate pose slot {raw_slot}.")
        seen_slots.add(raw_slot)

        raw_name = item_map.get("name")
        if not isinstance(raw_name, str) or not raw_name.strip():
            raise ValueError(f"poses[{idx}].name must be a non-empty string.")
        clean_name = raw_name.strip()[:48]

        raw_joints = item_map.get("joints_deg", {})
        if not isinstance(raw_joints, Mapping):
            raise ValueError(f"poses[{idx}].joints_deg must be a mapping.")
        joints_deg: dict[str, float] = {}
        for rk, rv in cast(Mapping[object, object], raw_joints).items():
            if not isinstance(rk, str) or _JOINT_NAME_PATTERN.fullmatch(rk) is None:
                raise ValueError(f"poses[{idx}].joints_deg has invalid joint name {rk!r}.")
            deg = _require_finite_float(rv, name=f"poses[{idx}].joints_deg.{rk}")
            if abs(deg) > 720.0:
                raise ValueError(f"poses[{idx}].joints_deg.{rk} out of [-720, 720] deg range.")
            joints_deg[rk] = round(deg, 4)

        entry: dict[str, object] = {
            "slot": raw_slot,
            "name": clean_name,
            "joints_deg": joints_deg,
        }

        raw_grip = item_map.get("gripper_aperture_m")
        if raw_grip is not None:
            grip = _require_finite_float(raw_grip, name=f"poses[{idx}].gripper_aperture_m")
            if grip < 0.0 or grip > 1.0:
                raise ValueError(f"poses[{idx}].gripper_aperture_m must be in [0.0, 1.0].")
            entry["gripper_aperture_m"] = round(grip, 4)

        raw_base = item_map.get("base_pose_2d")
        if raw_base is not None:
            if not isinstance(raw_base, Mapping):
                raise ValueError(f"poses[{idx}].base_pose_2d must be a mapping.")
            base_map = cast(Mapping[object, object], raw_base)
            bx = _require_finite_float(base_map.get("x", 0.0), name="base_pose_2d.x")
            by = _require_finite_float(base_map.get("y", 0.0), name="base_pose_2d.y")
            bt = _require_finite_float(base_map.get("theta", 0.0), name="base_pose_2d.theta")
            if abs(bx) > 100.0 or abs(by) > 100.0 or abs(bt) > 1000.0:
                raise ValueError(f"poses[{idx}].base_pose_2d coordinates out of bounds.")
            entry["base_pose_2d"] = {
                "x": round(bx, 6),
                "y": round(by, 6),
                "theta": round(bt, 6),
            }

        raw_updated_by = item_map.get("updated_by")
        if isinstance(raw_updated_by, str) and raw_updated_by in {"studio", "python_sdk"}:
            entry["updated_by"] = raw_updated_by

        parsed.append(entry)

    parsed.sort(key=lambda p: cast(int, p["slot"]))
    return parsed


def serialize_saved_poses_yaml(poses: Sequence[Mapping[str, object]]) -> str:
    """Serialize custom saved poses (slot >= 2) into canonical `poses.yaml` v1 text."""
    entries: list[dict[str, object]] = []
    for item in poses:
        raw_slot = item.get("slot")
        if isinstance(raw_slot, bool) or not isinstance(raw_slot, int) or raw_slot < 2:
            continue
        raw_name = item.get("name")
        if not isinstance(raw_name, str) or not raw_name.strip():
            continue
        raw_joints = item.get("joints_deg")
        joints_out: dict[str, float] = {}
        if isinstance(raw_joints, Mapping):
            for rk, rv in cast(Mapping[object, object], raw_joints).items():
                if (
                    isinstance(rk, str)
                    and isinstance(rv, (int, float))
                    and not isinstance(rv, bool)
                ):
                    val = float(rv)
                    if math.isfinite(val):
                        joints_out[rk] = round(val, 4)
        entry: dict[str, object] = {
            "slot": raw_slot,
            "name": raw_name.strip()[:48],
            "joints_deg": joints_out,
        }
        raw_grip = item.get("gripper_aperture_m")
        if isinstance(raw_grip, (int, float)) and not isinstance(raw_grip, bool):
            gv = float(raw_grip)
            if math.isfinite(gv) and 0.0 <= gv <= 1.0:
                entry["gripper_aperture_m"] = round(gv, 4)
        raw_base = item.get("base_pose_2d")
        if isinstance(raw_base, Mapping):
            bm = cast(Mapping[object, object], raw_base)
            bx = bm.get("x", 0.0)
            by = bm.get("y", 0.0)
            bt = bm.get("theta", 0.0)
            if (
                isinstance(bx, (int, float))
                and not isinstance(bx, bool)
                and isinstance(by, (int, float))
                and not isinstance(by, bool)
                and isinstance(bt, (int, float))
                and not isinstance(bt, bool)
            ):
                entry["base_pose_2d"] = {
                    "x": round(float(bx), 6),
                    "y": round(float(by), 6),
                    "theta": round(float(bt), 6),
                }
        entries.append(entry)

    entries.sort(key=lambda e: cast(int, e["slot"]))
    doc = {
        "schema_version": "1",
        "kind": "hiyelx.saved_poses",
        "poses": entries,
    }
    return yaml.safe_dump(doc, sort_keys=False)


def _validate_hiyelx_manifest_v3(content: str) -> None:
    """Validate structural integrity of a HIYELX `hiyelx.yaml` v3 machine manifest."""
    try:
        raw: object = yaml.safe_load(content)
    except yaml.YAMLError as exc:
        raise ValueError(f"Invalid YAML syntax: {exc}") from exc
    if not isinstance(raw, Mapping):
        raise ValueError("hiyelx.yaml root must be a YAML mapping.")
    raw_map = cast(Mapping[object, object], raw)
    if str(raw_map.get("schema_version")) != "3":
        raise ValueError("hiyelx.yaml schema_version must be '3'.")
    raw_parts = raw_map.get("parts")
    if not isinstance(raw_parts, list) or len(cast(list[object], raw_parts)) == 0:
        raise ValueError("hiyelx.yaml must declare at least one part in 'parts'.")
    for idx, item in enumerate(cast(list[object], raw_parts)):
        if not isinstance(item, Mapping):
            raise ValueError(f"hiyelx.yaml parts[{idx}] must be a mapping.")
        part_map = cast(Mapping[object, object], item)
        pid = part_map.get("id")
        if not isinstance(pid, str) or not pid.strip():
            raise ValueError(f"hiyelx.yaml parts[{idx}].id must be a non-empty string.")
        comps = part_map.get("components")
        if comps is not None and not isinstance(comps, list):
            raise ValueError(f"hiyelx.yaml parts[{idx}].components must be a list.")


def _validate_structured_content(
    filename: str,
    kind: _FileKind,
    content: str,
) -> tuple[bool, str | None]:
    """Validate synced config (`robot`/`environment`/`poses`/`hiyelx.yaml`) or `routes/*.yaml`."""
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
    if filename == "poses.yaml":
        try:
            parse_saved_poses_yaml(content)
        except Exception as exc:  # noqa: BLE001
            return False, str(exc)[:200]
        return True, None
    if filename == "hiyelx.yaml":
        try:
            _validate_hiyelx_manifest_v3(content)
        except Exception as exc:  # noqa: BLE001
            return False, str(exc)[:200]
        return True, None
    if kind == "route":
        try:
            load_motion_route_from_str(content)
        except Exception as exc:  # noqa: BLE001
            return False, str(exc)[:200]
        return True, None
    return True, None


def _resolve_safe_parent_dir(root: Path, rel_path: str, *, create_subdir: bool) -> tuple[Path, str]:
    """Verify at most one non-symlink subdirectory under `root` and return `(parent_dir, leaf)`."""
    if "/" not in rel_path:
        return root, rel_path
    subdir_name, leaf = rel_path.split("/", 1)
    if subdir_name not in {"routes", "scenes"} or "/" in leaf:
        raise ProjectSyncError("invalid_request")
    subdir = root / subdir_name
    try:
        info = os.lstat(subdir)
    except FileNotFoundError as exc:
        if not create_subdir:
            raise FileNotFoundError(subdir) from exc
        try:
            subdir.mkdir(mode=0o755, exist_ok=True)
            info = os.lstat(subdir)
        except OSError as mk_exc:
            raise ProjectSyncError("application_error") from mk_exc
    except OSError as exc:
        raise ProjectSyncError("application_error") from exc
    if stat.S_ISLNK(info.st_mode) or not stat.S_ISDIR(info.st_mode):
        raise ProjectSyncError("invalid_request")
    if subdir.resolve().parent != root:
        raise ProjectSyncError("invalid_request")
    return subdir.resolve(), leaf


def _read_safe_project_file(root: Path, rel_path: str) -> tuple[bytes | None, int | None]:
    """Read one regular non-symlink file inside `root` bounded to `MAX_PROJECT_FILE_BYTES`."""
    try:
        parent_dir, leaf = _resolve_safe_parent_dir(root, rel_path, create_subdir=False)
    except FileNotFoundError:
        return None, None
    target = parent_dir / leaf
    try:
        lstat_info = os.lstat(target)
    except FileNotFoundError:
        return None, None
    except OSError as exc:
        raise ProjectSyncError("application_error") from exc
    if stat.S_ISLNK(lstat_info.st_mode) or not stat.S_ISREG(lstat_info.st_mode):
        raise ProjectSyncError("invalid_request")
    if target.resolve().parent != parent_dir:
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


def _atomic_write_project_file(root: Path, rel_path: str, encoded: bytes) -> int:
    """Atomically write `encoded` to `root / rel_path` without following symlinks."""
    parent_dir, leaf = _resolve_safe_parent_dir(root, rel_path, create_subdir=True)
    target = parent_dir / leaf
    try:
        lstat_info = os.lstat(target)
    except FileNotFoundError:
        lstat_info = None
    except OSError as exc:
        raise ProjectSyncError("application_error") from exc

    if lstat_info is not None:
        if stat.S_ISLNK(lstat_info.st_mode) or not stat.S_ISREG(lstat_info.st_mode):
            raise ProjectSyncError("invalid_request")
        if target.resolve().parent != parent_dir:
            raise ProjectSyncError("invalid_request")

    tmp_path: Path | None = None
    try:
        with tempfile.NamedTemporaryFile(
            mode="wb",
            dir=parent_dir,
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


def _extract_scene_decorator(decorator: ast.expr) -> tuple[bool, str | None, str | None]:
    """Detect `@scene` / `@hiyelx.scene` decorator via pure AST inspection."""
    func_node: ast.expr = decorator
    call_node: ast.Call | None = None
    if isinstance(decorator, ast.Call):
        func_node = decorator.func
        call_node = decorator

    is_scene = (isinstance(func_node, ast.Name) and func_node.id == "scene") or (
        isinstance(func_node, ast.Attribute) and func_node.attr == "scene"
    )
    if not is_scene:
        return False, None, None

    name_val: str | None = None
    desc_val: str | None = None
    if call_node is not None:
        for kw in call_node.keywords:
            if (
                kw.arg == "name"
                and isinstance(kw.value, ast.Constant)
                and isinstance(kw.value.value, str)
            ):
                name_val = kw.value.value.strip()[:64] or None
            elif (
                kw.arg == "description"
                and isinstance(kw.value, ast.Constant)
                and isinstance(kw.value.value, str)
            ):
                desc_val = kw.value.value.strip()[:140] or None
    return True, name_val, desc_val


def _first_docstring_line(node: ast.AsyncFunctionDef | ast.FunctionDef | ast.ClassDef) -> str:
    doc = ast.get_docstring(node)
    if not doc:
        return ""
    for line in doc.splitlines():
        stripped = line.strip()
        if stripped:
            return stripped[:140]
    return ""


def _class_inherits_hiyelx_program(cls_node: ast.ClassDef) -> bool:
    for base in cls_node.bases:
        if isinstance(base, ast.Name) and base.id == "HiyelxProgram":
            return True
        if isinstance(base, ast.Attribute) and base.attr == "HiyelxProgram":
            return True
    return False


def _extract_class_str_attr(cls_node: ast.ClassDef, attr_name: str) -> str | None:
    for stmt in cls_node.body:
        if isinstance(stmt, ast.Assign):
            for target in stmt.targets:
                if (
                    isinstance(target, ast.Name)
                    and target.id == attr_name
                    and isinstance(stmt.value, ast.Constant)
                    and isinstance(stmt.value.value, str)
                ):
                    return stmt.value.value.strip()[:64] or None
        elif (
            isinstance(stmt, ast.AnnAssign)
            and isinstance(stmt.target, ast.Name)
            and stmt.target.id == attr_name
            and isinstance(stmt.value, ast.Constant)
            and isinstance(stmt.value.value, str)
        ):
            return stmt.value.value.strip()[:64] or None
    return None


def _humanize_symbol(symbol: str) -> str:
    cleaned = symbol[6:] if symbol.startswith("scene_") else symbol
    words = [w for w in re.split(r"[_-]+", cleaned) if w]
    return " ".join(w.capitalize() for w in words) if words else symbol


def discover_scenes_in_source(rel_file: str, source: str) -> list[dict[str, object]]:
    """Statically parse one `scenes/*.py` file via `ast.parse` without importing/executing it."""
    try:
        tree = ast.parse(source, filename=rel_file)
    except SyntaxError as exc:
        return [
            {
                "description": "",
                "error": f"SyntaxError line {exc.lineno or 1}: {exc.msg}"[:180],
                "file": rel_file,
                "id": f"{rel_file}::<syntax_error>",
                "is_async": False,
                "kind": "scene_fn",
                "line": int(exc.lineno or 1),
                "name": Path(rel_file).stem,
                "symbol": "",
                "valid": False,
            }
        ]

    discovered: list[dict[str, object]] = []
    for node in tree.body:
        if isinstance(node, (ast.AsyncFunctionDef, ast.FunctionDef)):
            if node.name.startswith("_"):
                continue
            decorated = False
            dec_name: str | None = None
            dec_desc: str | None = None
            for dec in node.decorator_list:
                matched, n_val, d_val = _extract_scene_decorator(dec)
                if matched:
                    decorated = True
                    dec_name = n_val
                    dec_desc = d_val
                    break
            is_convention = isinstance(node, ast.AsyncFunctionDef) and node.name.startswith(
                "scene_"
            )
            if not decorated and not is_convention:
                continue
            display_name = dec_name or _humanize_symbol(node.name)
            description = dec_desc or _first_docstring_line(node)
            discovered.append(
                {
                    "description": description,
                    "error": None,
                    "file": rel_file,
                    "id": f"{rel_file}::{node.name}",
                    "is_async": isinstance(node, ast.AsyncFunctionDef),
                    "kind": "scene_fn",
                    "line": int(node.lineno),
                    "name": display_name[:64],
                    "symbol": node.name,
                    "valid": True,
                }
            )
        elif isinstance(node, ast.ClassDef) and _class_inherits_hiyelx_program(node):
            if node.name.startswith("_"):
                continue
            prog_name = _extract_class_str_attr(node, "name") or node.name
            description = _first_docstring_line(node)
            discovered.append(
                {
                    "description": description,
                    "error": None,
                    "file": rel_file,
                    "id": f"{rel_file}::{node.name}",
                    "is_async": True,
                    "kind": "program_class",
                    "line": int(node.lineno),
                    "name": prog_name[:64],
                    "symbol": node.name,
                    "valid": True,
                }
            )
    return discovered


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

    def _inspect_file_locked(
        self,
        filename: str,
        *,
        kind: _FileKind = "synced_config",
    ) -> dict[str, object]:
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
        valid, err_msg = _validate_structured_content(filename, kind, text)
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

    def _discover_routes_locked(self) -> list[dict[str, object]]:
        root = self._project_dir
        assert root is not None
        try:
            routes_dir, _ = _resolve_safe_parent_dir(
                root,
                "routes/_probe.yaml",
                create_subdir=False,
            )
        except (FileNotFoundError, ProjectSyncError):
            return []

        try:
            names = sorted(
                entry.name
                for entry in os.scandir(routes_dir)
                if _ROUTE_FILE_PATTERN.fullmatch(f"routes/{entry.name}") is not None
            )[:MAX_DISCOVERED_ENTRIES]
        except OSError:
            return []

        routes: list[dict[str, object]] = []
        for leaf in names:
            rel_path = f"routes/{leaf}"
            try:
                raw, mtime_ns = _read_safe_project_file(root, rel_path)
            except ProjectSyncError as err:
                routes.append(
                    {
                        "error": f"Unable to read {rel_path} ({err.code}).",
                        "mtime_ns": None,
                        "name": Path(leaf).stem,
                        "path": rel_path,
                        "profile": None,
                        "route_id": Path(leaf).stem,
                        "sha256": None,
                        "step_count": 0,
                        "valid": False,
                    }
                )
                continue
            if raw is None:
                continue
            sha = _sha256_hex(raw)
            try:
                text = raw.decode("utf-8")
                spec = load_motion_route_from_str(text)
            except Exception as exc:  # noqa: BLE001
                routes.append(
                    {
                        "error": str(exc)[:180],
                        "mtime_ns": mtime_ns,
                        "name": Path(leaf).stem,
                        "path": rel_path,
                        "profile": None,
                        "route_id": Path(leaf).stem,
                        "sha256": sha,
                        "step_count": 0,
                        "valid": False,
                    }
                )
                continue
            routes.append(
                {
                    "error": None,
                    "mtime_ns": mtime_ns,
                    "name": spec.name,
                    "path": rel_path,
                    "profile": spec.profile,
                    "route_id": spec.route_id,
                    "sha256": sha,
                    "step_count": len(spec.steps),
                    "valid": True,
                }
            )
        return routes

    def _discover_scenes_locked(self) -> list[dict[str, object]]:
        root = self._project_dir
        assert root is not None
        try:
            scenes_dir, _ = _resolve_safe_parent_dir(root, "scenes/_probe.py", create_subdir=False)
        except (FileNotFoundError, ProjectSyncError):
            return []

        try:
            names = sorted(
                entry.name
                for entry in os.scandir(scenes_dir)
                if _SCENE_FILE_PATTERN.fullmatch(f"scenes/{entry.name}") is not None
            )[:MAX_DISCOVERED_ENTRIES]
        except OSError:
            return []

        scenes: list[dict[str, object]] = []
        for leaf in names:
            rel_file = f"scenes/{leaf}"
            try:
                raw, _ = _read_safe_project_file(root, rel_file)
            except ProjectSyncError as err:
                scenes.append(
                    {
                        "description": "",
                        "error": f"Unable to read {rel_file} ({err.code}).",
                        "file": rel_file,
                        "id": f"{rel_file}::<unreadable>",
                        "is_async": False,
                        "kind": "scene_fn",
                        "line": 1,
                        "name": Path(leaf).stem,
                        "symbol": "",
                        "valid": False,
                    }
                )
                continue
            if raw is None:
                continue
            try:
                text = raw.decode("utf-8")
            except UnicodeDecodeError:
                scenes.append(
                    {
                        "description": "",
                        "error": f"{rel_file} is not valid UTF-8 text.",
                        "file": rel_file,
                        "id": f"{rel_file}::<encoding_error>",
                        "is_async": False,
                        "kind": "scene_fn",
                        "line": 1,
                        "name": Path(leaf).stem,
                        "symbol": "",
                        "valid": False,
                    }
                )
                continue
            scenes.extend(discover_scenes_in_source(rel_file, text))
        return scenes

    def load_initial_poses(self) -> list[dict[str, object]] | None:
        """Load valid `poses.yaml` entries on StudioHost startup if present."""
        with self._lock:
            if self._project_dir is None:
                return None
            try:
                raw, _ = _read_safe_project_file(self._project_dir, "poses.yaml")
                if raw is None:
                    return None
                return parse_saved_poses_yaml(raw.decode("utf-8"))
            except Exception:  # noqa: BLE001
                return None

    def persist_poses_from_host(self, poses: Sequence[Mapping[str, object]]) -> None:
        """Persist StudioHost named poses to `poses.yaml` when updated by Python SDK."""
        with self._lock:
            if self._project_dir is None:
                return
            yaml_text = serialize_saved_poses_yaml(poses)
            encoded = yaml_text.encode("utf-8")
            if len(encoded) > MAX_PROJECT_FILE_BYTES:
                return
            with contextlib.suppress(ProjectSyncError):
                _atomic_write_project_file(self._project_dir, "poses.yaml", encoded)

    def read_verified_route(self, rel_path: str) -> tuple[str, MotionRouteSpec]:
        """Re-verify `routes/<slug>.yaml` inside the project root and parse `MotionRouteSpec`."""
        if self._project_dir is None:
            raise ProjectSyncError("project_sync_disabled")
        validated_path, kind = _validate_filename(rel_path)
        if kind != "route":
            raise ProjectSyncError("invalid_request")
        with self._lock:
            root = self._project_dir
            assert root is not None
            raw, _ = _read_safe_project_file(root, validated_path)
            if raw is None:
                raise ProjectSyncError("not_found")
            try:
                spec = load_motion_route_from_str(raw.decode("utf-8"))
            except Exception as exc:  # noqa: BLE001
                raise ProjectSyncError("invalid_request") from exc
            return validated_path, spec

    def verify_scene_target(self, rel_file: str, symbol: str) -> dict[str, object]:
        """Re-verify that `(rel_file, symbol)` is a currently discovered valid scene entry."""
        if self._project_dir is None:
            raise ProjectSyncError("project_sync_disabled")
        validated_file, kind = _validate_filename(rel_file)
        if kind != "scene" or not symbol.strip():
            raise ProjectSyncError("invalid_request")
        clean_symbol = symbol.strip()
        with self._lock:
            for item in self._discover_scenes_locked():
                if (
                    item.get("valid") is True
                    and item.get("file") == validated_file
                    and item.get("symbol") == clean_symbol
                ):
                    return dict(item)
        raise ProjectSyncError("not_found")

    def snapshot(self, *, schema_version: str = "1") -> dict[str, object]:
        """Return a JSON-serializable snapshot of synced files, routes, and discovered scenes."""
        with self._lock:
            if self._project_dir is None:
                return {
                    "enabled": False,
                    "files": {},
                    "project_dir_name": None,
                    "routes": [],
                    "scenes": [],
                    "schema_version": schema_version,
                }
            files = {
                name: self._inspect_file_locked(name) for name in SYNCED_CONFIG_FILENAMES
            }
            return {
                "enabled": True,
                "files": files,
                "project_dir_name": self.project_dir_name,
                "routes": self._discover_routes_locked(),
                "scenes": self._discover_scenes_locked(),
                "schema_version": schema_version,
            }

    def handle_write(
        self,
        payload: Mapping[str, object],
        *,
        schema_version: str = "1",
    ) -> dict[str, object]:
        """Validate and execute one allowlisted read or atomic write inside the project folder."""
        if self._project_dir is None:
            raise ProjectSyncError("project_sync_disabled")

        raw_action = payload.get("action")
        if raw_action == "read":
            filename, kind = _validate_filename(payload.get("filename"))
            with self._lock:
                inspected = self._inspect_file_locked(filename, kind=kind)
                if inspected.get("exists") is not True:
                    raise ProjectSyncError("not_found")
                snap = self.snapshot(schema_version=schema_version)
                snap["read_file"] = inspected
                return snap

        if raw_action != "write":
            raise ProjectSyncError("invalid_request")

        filename, kind = _validate_filename(payload.get("filename"))

        raw_content = payload.get("content")
        if not isinstance(raw_content, str):
            raise ProjectSyncError("invalid_request")
        encoded = raw_content.encode("utf-8")
        if len(encoded) > MAX_PROJECT_FILE_BYTES:
            raise ProjectSyncError("request_too_large")

        if kind in {"synced_config", "route"}:
            valid, _ = _validate_structured_content(filename, kind, raw_content)
            if not valid:
                raise ProjectSyncError("invalid_request")

        raw_overwrite = payload.get("overwrite")
        if raw_overwrite is None:
            overwrite = kind in {"synced_config", "route"}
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
