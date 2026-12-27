"""Signed static / GitHub HIYELX Hub registry packager and fail-closed ``hiyelx pull`` client.

Guarantees 100% offline execution once pulled:
- Built-in ``@hiyelx Verified`` twins (``SO-101``, ``UR5e``, and ``@hiyelx`` reference platforms)
  resolve directly from local package definitions with zero network calls.
- Remote or file-backed static registries (GitHub Pages / Releases / raw JSON indexes) enforce:
  1. HTTPS-only transport for non-loopback hosts (loopback HTTP allowed for local dev/testing)
  2. Optional HMAC-SHA256 index signature verification
  3. Bounded download & extracted archive caps (zip-bomb & zip-slip protection)
  4. Mandatory fail-closed SHA-256 verification of both ``.zip`` archive and extracted package dir
  5. Full ``validate_robot_design()`` check before caching into ``LocalFsLibraryProvider``
"""

from __future__ import annotations

import hashlib
import hmac
import json
import re
import tempfile
import urllib.error
import urllib.parse
import urllib.request
import zipfile
from collections.abc import Sequence
from dataclasses import dataclass
from pathlib import Path, PurePosixPath
from typing import Final, Literal, cast

from hiyelx.design.hub_twins import seed_verified_hub_twins
from hiyelx.design.package import (
    DesignPackageError,
    LoadedRobotDesign,
    load_robot_design,
    validate_robot_design,
)
from hiyelx.design.presets import seed_verified_hiyelx_designs
from hiyelx.library.provider import (
    LibraryAccessContext,
    LibraryAccessDeniedError,
    LibraryError,
    LocalFsLibraryProvider,
    default_local_library_root,
)

DEFAULT_HUB_REGISTRY_URL: Final = (
    "https://raw.githubusercontent.com/ulasusakli/hiyelx/main/hub/index.json"
)
REGISTRY_SCHEMA_VERSION: Final = "1.0"
MAX_INDEX_BYTES: Final = 4 * 1024 * 1024  # 4 MiB index JSON cap
MAX_BUNDLE_DOWNLOAD_BYTES: Final = 32 * 1024 * 1024  # 32 MiB zip download cap
MAX_EXTRACTED_BUNDLE_BYTES: Final = 48 * 1024 * 1024  # 48 MiB extracted zip-bomb cap

_HEX_SHA256_RE = re.compile(r"^[0-9a-f]{64}$")
_LOOPBACK_HOSTS = frozenset({"127.0.0.1", "localhost", "::1"})

PullSourceKind = Literal["local_cache", "builtin_verified", "static_registry"]

HUB_PULL_ALIASES: Final[dict[str, str]] = {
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


class RegistryPullError(LibraryError):
    """Raised when a HIYELX Hub pull cannot resolve, download, or validate a bundle."""


class RegistryIntegrityError(RegistryPullError):
    """Raised when a registry signature, archive SHA-256, or package SHA-256 fails verification."""


@dataclass(frozen=True, slots=True)
class HubPullResult:
    """Structured result emitted by ``pull_hub_design`` and ``hiyelx pull``."""

    ref: str
    design_id: str
    version: str
    sha256: str
    source: PullSourceKind
    local_dir: str
    verified: bool
    has_physics_profile: bool
    cached: bool

    def to_dict(self) -> dict[str, object]:
        return {
            "cached": self.cached,
            "design_id": self.design_id,
            "has_physics_profile": self.has_physics_profile,
            "local_dir": self.local_dir,
            "ok": True,
            "ref": self.ref,
            "sha256": self.sha256,
            "source": self.source,
            "verified": self.verified,
            "version": self.version,
        }


def compute_registry_entries_hmac(entries: Sequence[dict[str, object]], signing_key: str) -> str:
    """Compute canonical HMAC-SHA256 hex digest over registry ``entries``."""
    canonical = json.dumps(
        list(entries),
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=True,
    ).encode("utf-8")
    return hmac.new(signing_key.encode("utf-8"), canonical, hashlib.sha256).hexdigest()


def build_static_registry_bundle(
    design_dir: str | Path,
    bundle_out: str | Path,
    *,
    download_url: str | None = None,
    run_forge_smoke: bool = False,
) -> dict[str, object]:
    """Validate a Robot Design, create a deterministic ``.zip`` bundle, and return its entry."""
    source_root = Path(design_dir).resolve()
    report = validate_robot_design(source_root, run_forge_smoke=run_forge_smoke)
    if not report.valid:
        raise RegistryPullError(
            "refusing to bundle invalid RobotDesign: " + "; ".join(report.errors)
        )
    loaded = load_robot_design(source_root)
    out_zip = Path(bundle_out).resolve()
    out_zip.parent.mkdir(parents=True, exist_ok=True)

    files = sorted(
        (p for p in source_root.rglob("*") if p.is_file() and not p.name.startswith(".")),
        key=lambda p: p.relative_to(source_root).as_posix(),
    )
    with zipfile.ZipFile(out_zip, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for file_path in files:
            rel_posix = file_path.relative_to(source_root).as_posix()
            info = zipfile.ZipInfo(filename=rel_posix, date_time=(1980, 1, 1, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            zf.writestr(info, file_path.read_bytes())

    bundle_sha256 = hashlib.sha256(out_zip.read_bytes()).hexdigest()
    m = loaded.manifest
    return {
        "schema_version": REGISTRY_SCHEMA_VERSION,
        "ref": m.qualified_ref,
        "kind": "robot_design",
        "id": m.id,
        "version": m.version,
        "name": m.name,
        "visibility": m.visibility,
        "owner_workspace_id": m.owner_workspace_id,
        "allowed_locations": list(m.allowed_locations),
        "archetype": m.archetype,
        "author": m.author,
        "license": m.license,
        "sha256": loaded.sha256_digest,
        "bundle_sha256": bundle_sha256,
        "has_physics_profile": loaded.physics_profile is not None,
        "verified": True,
        "description": m.description,
        "download_url": download_url if download_url is not None else out_zip.name,
    }


def write_static_registry_index(
    design_dirs: Sequence[str | Path],
    out_dir: str | Path,
    *,
    base_url: str | None = None,
    signing_key: str | None = None,
    run_forge_smoke: bool = False,
) -> Path:
    """Pack validated Robot Designs into a static registry directory with ``index.json``."""
    root = Path(out_dir).resolve()
    bundles_dir = root / "bundles"
    bundles_dir.mkdir(parents=True, exist_ok=True)

    entries: list[dict[str, object]] = []
    for design_dir in design_dirs:
        loaded = load_robot_design(design_dir)
        m = loaded.manifest
        rel_bundle = f"bundles/{m.publisher_slug}/{m.id}-{m.version}.zip"
        bundle_path = root / rel_bundle
        dl_url = f"{base_url.rstrip('/')}/{rel_bundle}" if base_url is not None else rel_bundle
        entry = build_static_registry_bundle(
            design_dir,
            bundle_path,
            download_url=dl_url,
            run_forge_smoke=run_forge_smoke,
        )
        entries.append(entry)

    entries.sort(key=lambda e: str(e.get("ref", "")))
    doc: dict[str, object] = {
        "schema_version": REGISTRY_SCHEMA_VERSION,
        "entries": entries,
    }
    if signing_key is not None:
        doc["signature_hmac_sha256"] = compute_registry_entries_hmac(entries, signing_key)

    index_path = root / "index.json"
    index_path.write_text(json.dumps(doc, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    return index_path


def _is_remote_url(raw: str) -> bool:
    parsed = urllib.parse.urlparse(raw)
    return parsed.scheme in {"http", "https"}


def _validate_http_url(url: str) -> None:
    parsed = urllib.parse.urlparse(url)
    if parsed.scheme == "https":
        if not parsed.netloc:
            raise RegistryPullError(f"invalid HTTPS registry URL {url!r}")
        return
    if parsed.scheme == "http":
        host = (parsed.hostname or "").lower()
        if host in _LOOPBACK_HOSTS:
            return
        raise RegistryPullError(
            f"refusing insecure non-HTTPS registry URL {url!r}; use https:// or local path"
        )
    raise RegistryPullError(f"unsupported registry URL scheme in {url!r}")


def _read_bounded_bytes_from_url(url: str, *, max_bytes: int, timeout_s: float) -> bytes:
    _validate_http_url(url)
    req = urllib.request.Request(
        url,
        headers={"User-Agent": "hiyelx-hub-client/2.0"},
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout_s) as resp:  # noqa: S310
            chunks: list[bytes] = []
            total = 0
            while True:
                chunk = resp.read(65536)
                if not chunk:
                    break
                total += len(chunk)
                if total > max_bytes:
                    raise RegistryPullError(
                        f"download from {url!r} exceeded limit of {max_bytes} bytes"
                    )
                chunks.append(chunk)
            return b"".join(chunks)
    except urllib.error.URLError as err:
        raise RegistryPullError(f"failed to fetch {url!r}: {err}") from err
    except OSError as err:
        raise RegistryPullError(f"I/O error fetching {url!r}: {err}") from err


def _load_registry_document(
    registry: str | Path,
    *,
    offline: bool,
    timeout_s: float,
) -> tuple[dict[str, object], str | Path]:
    raw_str = str(registry).strip()
    if _is_remote_url(raw_str):
        if offline:
            raise RegistryPullError(
                f"offline mode enabled; cannot fetch remote registry {raw_str!r}"
            )
        raw_bytes = _read_bounded_bytes_from_url(
            raw_str,
            max_bytes=MAX_INDEX_BYTES,
            timeout_s=timeout_s,
        )
        base_location: str | Path = raw_str
    elif raw_str.startswith("file://"):
        parsed = urllib.parse.urlparse(raw_str)
        file_path = Path(urllib.request.url2pathname(parsed.path)).resolve()
        if file_path.is_dir():
            file_path = file_path / "index.json"
        if not file_path.is_file():
            raise RegistryPullError(f"registry index file not found: {file_path}")
        raw_bytes = file_path.read_bytes()
        base_location = file_path.parent
    else:
        path_obj = Path(raw_str).expanduser().resolve()
        if path_obj.is_dir():
            path_obj = path_obj / "index.json"
        if not path_obj.is_file():
            raise RegistryPullError(f"registry index file not found: {path_obj}")
        raw_bytes = path_obj.read_bytes()
        base_location = path_obj.parent

    if len(raw_bytes) > MAX_INDEX_BYTES:
        raise RegistryPullError(f"registry index exceeds {MAX_INDEX_BYTES} bytes cap")
    try:
        parsed_obj: object = json.loads(raw_bytes.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as err:
        raise RegistryPullError(f"invalid registry index JSON: {err}") from err
    if not isinstance(parsed_obj, dict):
        raise RegistryPullError("registry index root must be a JSON object")
    return cast(dict[str, object], parsed_obj), base_location


def _select_registry_entry(
    entries: Sequence[dict[str, object]],
    normalized_ref: str,
) -> dict[str, object] | None:
    for entry in entries:
        ref = str(entry.get("ref", ""))
        eid = str(entry.get("id", ""))
        ver = str(entry.get("version", ""))
        if ref == normalized_ref or f"{eid}@{ver}" == normalized_ref:
            return entry

    if "@" not in normalized_ref:
        prefix = f"{normalized_ref}@"
        matches = [e for e in entries if str(e.get("ref", "")).startswith(prefix)]
        if matches:
            matches.sort(key=lambda e: str(e.get("version", "")))
            return matches[-1]
    return None


def _safe_extract_zip(bundle_bytes: bytes, dest_dir: Path) -> Path:
    dest_resolved = dest_dir.resolve()
    archive_path = dest_resolved / "_bundle.zip"
    archive_path.write_bytes(bundle_bytes)
    extract_root = dest_resolved / "extracted"
    extract_root.mkdir(parents=True, exist_ok=True)
    extract_resolved = extract_root.resolve()

    total_extracted = 0
    try:
        with zipfile.ZipFile(archive_path, "r") as zf:
            for member in zf.infolist():
                if member.is_dir():
                    continue
                name = member.filename
                if "\\" in name or name.startswith("/"):
                    raise RegistryIntegrityError(f"unsafe zip entry path: {name!r}")
                # Reject symlinks in Unix external_attr (mode 0o120000)
                if ((member.external_attr >> 16) & 0o170000) == 0o120000:
                    raise RegistryIntegrityError(f"symlinks are forbidden in Hub bundles: {name!r}")
                pure = PurePosixPath(name)
                if pure.is_absolute() or any(part in {"", ".", ".."} for part in pure.parts):
                    raise RegistryIntegrityError(f"unsafe zip path traversal: {name!r}")
                target = (extract_resolved / name).resolve()
                if extract_resolved not in target.parents:
                    raise RegistryIntegrityError(f"zip entry escapes staging directory: {name!r}")
                if member.file_size > MAX_EXTRACTED_BUNDLE_BYTES:
                    raise RegistryIntegrityError("zip entry exceeds extracted size limit")
                data = zf.read(member)
                total_extracted += len(data)
                if total_extracted > MAX_EXTRACTED_BUNDLE_BYTES:
                    raise RegistryIntegrityError(
                        f"extracted bundle exceeds cap of {MAX_EXTRACTED_BUNDLE_BYTES} bytes"
                    )
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(data)
    except zipfile.BadZipFile as err:
        raise RegistryIntegrityError(f"corrupt Hub bundle zip archive: {err}") from err

    if (extract_resolved / "design.yaml").is_file():
        return extract_resolved

    # Allow single top-level wrapper folder inside archive
    top_dirs = [p for p in extract_resolved.iterdir() if p.is_dir() and not p.name.startswith(".")]
    if len(top_dirs) == 1 and (top_dirs[0] / "design.yaml").is_file():
        return top_dirs[0]

    raise RegistryIntegrityError("Hub bundle archive does not contain a root design.yaml")


def _fetch_bundle_bytes(
    download_url: str,
    base_location: str | Path,
    *,
    offline: bool,
    timeout_s: float,
) -> bytes:
    cleaned = download_url.strip()
    if not cleaned:
        raise RegistryPullError("registry entry has empty download_url")

    if _is_remote_url(cleaned):
        if offline:
            raise RegistryPullError(
                f"offline mode enabled; cannot download remote bundle {cleaned!r}"
            )
        return _read_bounded_bytes_from_url(
            cleaned,
            max_bytes=MAX_BUNDLE_DOWNLOAD_BYTES,
            timeout_s=timeout_s,
        )

    if cleaned.startswith("file://"):
        parsed = urllib.parse.urlparse(cleaned)
        bundle_path = Path(urllib.request.url2pathname(parsed.path)).resolve()
        if not bundle_path.is_file():
            raise RegistryPullError(f"bundle file not found: {bundle_path}")
        data = bundle_path.read_bytes()
        if len(data) > MAX_BUNDLE_DOWNLOAD_BYTES:
            raise RegistryPullError("bundle exceeds maximum allowed size")
        return data

    # Relative path resolved against base_location (URL or local registry directory)
    if isinstance(base_location, str) and _is_remote_url(base_location):
        resolved_url = urllib.parse.urljoin(base_location, cleaned)
        if offline:
            raise RegistryPullError(
                f"offline mode enabled; cannot download remote bundle {resolved_url!r}"
            )
        return _read_bounded_bytes_from_url(
            resolved_url,
            max_bytes=MAX_BUNDLE_DOWNLOAD_BYTES,
            timeout_s=timeout_s,
        )

    base_dir = Path(base_location).resolve()
    candidate = (base_dir / cleaned).resolve()
    if base_dir not in candidate.parents and candidate != base_dir:
        raise RegistryIntegrityError(f"relative download_url {cleaned!r} escapes registry root")
    if not candidate.is_file():
        raise RegistryPullError(f"bundle file {cleaned!r} not found under {base_dir}")
    data = candidate.read_bytes()
    if len(data) > MAX_BUNDLE_DOWNLOAD_BYTES:
        raise RegistryPullError("bundle exceeds maximum allowed size")
    return data


def _resolve_existing_in_local(
    provider: LocalFsLibraryProvider,
    normalized_ref: str,
    context: LibraryAccessContext,
) -> LoadedRobotDesign | None:
    direct = provider.resolve_design(normalized_ref, context)
    if direct is not None:
        return direct
    if "@" not in normalized_ref:
        prefix = f"{normalized_ref}@"
        matches = [
            e for e in provider.list_entries(context, kind="robot_design")
            if e.ref.startswith(prefix)
        ]
        if matches:
            latest = sorted(matches, key=lambda e: e.version)[-1]
            return provider.resolve_design(latest.ref, context)
    return None


def pull_hub_design(
    ref: str,
    *,
    library_root: str | Path | None = None,
    registry: str | Path | None = None,
    workspace_id: str | None = None,
    force: bool = False,
    offline: bool = False,
    signing_key: str | None = None,
    timeout_s: float = 15.0,
) -> HubPullResult:
    """Pull, cryptographically verify (SHA-256), and locally cache one HIYELX Hub RobotDesign."""
    raw = ref.strip()
    if not raw:
        raise RegistryPullError("pull target ref must not be blank")

    normalized = HUB_PULL_ALIASES.get(raw.lower(), raw)
    root = (
        Path(library_root).expanduser().resolve()
        if library_root is not None
        else default_local_library_root().resolve()
    )
    provider = LocalFsLibraryProvider(root)
    context = LibraryAccessContext(workspace_id=workspace_id, include_local=True)

    # 1. Fast-path local cache (100% offline, unless --force requested)
    if not force:
        try:
            existing = _resolve_existing_in_local(provider, normalized, context)
        except LibraryAccessDeniedError:
            raise
        if existing is not None:
            return HubPullResult(
                ref=existing.manifest.qualified_ref,
                design_id=existing.manifest.id,
                version=existing.manifest.version,
                sha256=existing.sha256_digest,
                source="local_cache",
                local_dir=str(existing.root_dir),
                verified=True,
                has_physics_profile=existing.physics_profile is not None,
                cached=True,
            )

    # 2. Built-in @hiyelx Verified offline twins when no explicit external registry is requested
    if registry is None:
        if normalized.startswith(("community/lerobot/", "community/universal-robots/")):
            seed_verified_hub_twins(root, overwrite=force)
            resolved = _resolve_existing_in_local(provider, normalized, context)
            if resolved is not None:
                return HubPullResult(
                    ref=resolved.manifest.qualified_ref,
                    design_id=resolved.manifest.id,
                    version=resolved.manifest.version,
                    sha256=resolved.sha256_digest,
                    source="builtin_verified",
                    local_dir=str(resolved.root_dir),
                    verified=True,
                    has_physics_profile=resolved.physics_profile is not None,
                    cached=False,
                )
        if normalized.startswith("community/hiyelx/"):
            seed_verified_hiyelx_designs(root, overwrite=force)
            resolved = _resolve_existing_in_local(provider, normalized, context)
            if resolved is not None:
                return HubPullResult(
                    ref=resolved.manifest.qualified_ref,
                    design_id=resolved.manifest.id,
                    version=resolved.manifest.version,
                    sha256=resolved.sha256_digest,
                    source="builtin_verified",
                    local_dir=str(resolved.root_dir),
                    verified=True,
                    has_physics_profile=resolved.physics_profile is not None,
                    cached=False,
                )

    # 3. Static / GitHub Registry pull with mandatory SHA-256 verification
    effective_registry: str | Path = (
        registry if registry is not None else DEFAULT_HUB_REGISTRY_URL
    )
    index_doc, base_location = _load_registry_document(
        effective_registry,
        offline=offline,
        timeout_s=timeout_s,
    )
    raw_entries = index_doc.get("entries")
    if not isinstance(raw_entries, list):
        raise RegistryPullError("registry index is missing 'entries' array")
    entries = [
        cast(dict[str, object], item)
        for item in cast(list[object], raw_entries)
        if isinstance(item, dict)
    ]

    # Verify optional HMAC-SHA256 index signature when signing_key is provided
    if signing_key is not None:
        declared_sig = index_doc.get("signature_hmac_sha256")
        if not isinstance(declared_sig, str) or not _HEX_SHA256_RE.fullmatch(declared_sig.lower()):
            raise RegistryIntegrityError(
                "registry index is missing a valid HMAC-SHA256 signature"
            )
        expected_sig = compute_registry_entries_hmac(entries, signing_key)
        if not hmac.compare_digest(declared_sig.lower(), expected_sig):
            raise RegistryIntegrityError(
                "registry index HMAC-SHA256 signature verification failed"
            )

    entry = _select_registry_entry(entries, normalized)
    if entry is None:
        raise RegistryPullError(
            f"design {raw!r} not found in HIYELX Hub registry {effective_registry!r}"
        )

    entry_vis = str(entry.get("visibility", "community"))
    owner_ws = (
        str(entry["owner_workspace_id"])
        if isinstance(entry.get("owner_workspace_id"), str)
        else None
    )
    raw_locs = entry.get("allowed_locations", [])
    locs = (
        tuple(str(x) for x in cast(list[object], raw_locs))
        if isinstance(raw_locs, list)
        else ()
    )
    if entry_vis == "workspace" and not context.can_view(
        visibility="workspace",
        owner_workspace_id=owner_ws,
        allowed_locations=locs,
    ):
        raise LibraryAccessDeniedError(
            f"access denied to private workspace design {entry.get('ref')!r}"
        )

    expected_sha256 = str(entry.get("sha256", "")).strip().lower()
    if not _HEX_SHA256_RE.fullmatch(expected_sha256):
        raise RegistryIntegrityError(
            f"registry entry {entry.get('ref')!r} is missing a valid 64-hex SHA-256 digest"
        )

    raw_bundle_sha = entry.get("bundle_sha256")
    expected_bundle_sha = (
        str(raw_bundle_sha).strip().lower() if isinstance(raw_bundle_sha, str) else None
    )
    if expected_bundle_sha is not None and not _HEX_SHA256_RE.fullmatch(expected_bundle_sha):
        raise RegistryIntegrityError(
            f"registry entry {entry.get('ref')!r} has malformed bundle_sha256"
        )

    download_url = str(entry.get("download_url", "")).strip()
    if not download_url:
        raise RegistryPullError(
            f"registry entry {entry.get('ref')!r} has no download_url for pulling"
        )

    bundle_bytes = _fetch_bundle_bytes(
        download_url,
        base_location,
        offline=offline,
        timeout_s=timeout_s,
    )
    if expected_bundle_sha is not None:
        actual_bundle_sha = hashlib.sha256(bundle_bytes).hexdigest()
        if not hmac.compare_digest(actual_bundle_sha, expected_bundle_sha):
            raise RegistryIntegrityError(
                f"bundle archive SHA-256 mismatch for {entry.get('ref')!r}: "
                f"expected {expected_bundle_sha}, got {actual_bundle_sha}"
            )

    with tempfile.TemporaryDirectory(prefix="hiyelx-pull-") as tmp_str:
        staged_dir = _safe_extract_zip(bundle_bytes, Path(tmp_str))
        val_report = validate_robot_design(staged_dir, run_forge_smoke=False)
        if not val_report.valid:
            raise RegistryIntegrityError(
                "pulled Hub design failed validation: " + "; ".join(val_report.errors)
            )
        try:
            staged_design = load_robot_design(staged_dir)
        except DesignPackageError as err:
            raise RegistryIntegrityError(f"failed to load pulled Hub design: {err}") from err

        if not hmac.compare_digest(staged_design.sha256_digest.lower(), expected_sha256):
            raise RegistryIntegrityError(
                f"extracted package SHA-256 mismatch for {entry.get('ref')!r}: "
                f"expected {expected_sha256}, got {staged_design.sha256_digest}"
            )

        stored = provider.save_design(
            staged_dir,
            visibility=staged_design.manifest.visibility,
            owner_workspace_id=staged_design.manifest.owner_workspace_id,
            allowed_locations=staged_design.manifest.allowed_locations,
            overwrite=True,
        )

    return HubPullResult(
        ref=stored.manifest.qualified_ref,
        design_id=stored.manifest.id,
        version=stored.manifest.version,
        sha256=stored.sha256_digest,
        source="static_registry",
        local_dir=str(stored.root_dir),
        verified=True,
        has_physics_profile=stored.physics_profile is not None,
        cached=False,
    )
