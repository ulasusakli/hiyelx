"""Cloud-ready ``LibraryProvider`` contract with LocalFS and Static Registry implementations.

Enforces fail-closed 3-tier visibility isolation (``local``, ``workspace``, ``community``)
today on local disk and static CDN indexes, while keeping the exact interface ready for
a future ``CloudWorkspaceProvider`` (``app.hiyelx.com``) with zero UI or CLI breakage.
"""

from __future__ import annotations

import json
import shutil
from collections.abc import Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Literal, Protocol, cast

from hiyelx.design.models import AssetVisibility, RobotDesignManifest
from hiyelx.design.package import (
    DesignPackageError,
    LoadedRobotDesign,
    dump_manifest_yaml,
    load_robot_design,
    validate_robot_design,
)

AssetKind = Literal["robot_design", "component"]


class LibraryError(Exception):
    """Raised on library access denial, missing asset, or publish failure."""


class LibraryAccessDeniedError(LibraryError):
    """Raised when a caller attempts to access a private workspace asset outside its scope."""


@dataclass(frozen=True, slots=True)
class LibraryAccessContext:
    """Caller identity scope used for fail-closed visibility filtering."""

    workspace_id: str | None = None
    location_ids: tuple[str, ...] = ()
    include_local: bool = True

    def can_view(
        self,
        *,
        visibility: AssetVisibility,
        owner_workspace_id: str | None,
        allowed_locations: tuple[str, ...] = (),
    ) -> bool:
        if visibility == "community":
            return True
        if visibility == "local":
            return self.include_local
        # visibility == "workspace": strict workspace (+ optional location) isolation
        if self.workspace_id is None or owner_workspace_id != self.workspace_id:
            return False
        return not (allowed_locations and not (set(allowed_locations) & set(self.location_ids)))


@dataclass(frozen=True, slots=True)
class LibraryEntry:
    """Immutable catalog metadata row returned by any ``LibraryProvider``."""

    ref: str
    kind: AssetKind
    id: str
    version: str
    name: str
    visibility: AssetVisibility
    owner_workspace_id: str | None
    allowed_locations: tuple[str, ...]
    archetype_or_category: str
    author: str
    license: str
    sha256: str
    verified: bool
    source_provider: str
    local_dir: str | None = None
    download_url: str | None = None
    description: str = ""
    bundle_sha256: str | None = None

    def to_dict(self) -> dict[str, object]:
        return {
            "ref": self.ref,
            "kind": self.kind,
            "id": self.id,
            "version": self.version,
            "name": self.name,
            "visibility": self.visibility,
            "owner_workspace_id": self.owner_workspace_id,
            "allowed_locations": list(self.allowed_locations),
            "archetype_or_category": self.archetype_or_category,
            "author": self.author,
            "license": self.license,
            "sha256": self.sha256,
            "verified": self.verified,
            "source_provider": self.source_provider,
            "local_dir": self.local_dir,
            "download_url": self.download_url,
            "description": self.description,
            "bundle_sha256": self.bundle_sha256,
        }


class LibraryProvider(Protocol):
    """Unified provider contract shared by LocalFS, StaticRegistry, and future Cloud stores."""

    @property
    def provider_name(self) -> str: ...

    def list_entries(
        self,
        context: LibraryAccessContext,
        *,
        kind: AssetKind | None = None,
        visibility: AssetVisibility | None = None,
    ) -> tuple[LibraryEntry, ...]: ...

    def resolve_design(
        self,
        ref: str,
        context: LibraryAccessContext,
    ) -> LoadedRobotDesign | None: ...


def default_local_library_root() -> Path:
    """Return the default offline library root ``~/.hiyelx/library``."""
    return Path.home() / ".hiyelx" / "library"


class LocalFsLibraryProvider:
    """100% offline filesystem-backed library supporting local, workspace, and community scopes."""

    def __init__(self, root_dir: str | Path | None = None) -> None:
        self._root = Path(root_dir).resolve() if root_dir is not None else (
            default_local_library_root().resolve()
        )

    @property
    def root_dir(self) -> Path:
        return self._root

    @property
    def provider_name(self) -> str:
        return "local_fs"

    def _design_storage_dir(self, manifest: RobotDesignManifest) -> Path:
        if manifest.visibility == "workspace" and manifest.owner_workspace_id:
            return (
                self._root
                / "designs"
                / "workspaces"
                / manifest.owner_workspace_id
                / manifest.id
                / manifest.version
            )
        if manifest.visibility == "community":
            return (
                self._root
                / "designs"
                / "community"
                / manifest.publisher_slug
                / manifest.id
                / manifest.version
            )
        return self._root / "designs" / manifest.visibility / manifest.id / manifest.version

    def _iter_design_dirs(self) -> list[Path]:
        designs_root = self._root / "designs"
        if not designs_root.is_dir():
            return []
        found: list[Path] = []
        for manifest_file in sorted(designs_root.rglob("design.yaml")):
            found.append(manifest_file.parent)
        return found

    def list_entries(
        self,
        context: LibraryAccessContext,
        *,
        kind: AssetKind | None = None,
        visibility: AssetVisibility | None = None,
    ) -> tuple[LibraryEntry, ...]:
        if kind is not None and kind != "robot_design":
            return ()
        entries: list[LibraryEntry] = []
        for ddir in self._iter_design_dirs():
            try:
                loaded = load_robot_design(ddir)
            except DesignPackageError:
                continue
            m = loaded.manifest
            if visibility is not None and m.visibility != visibility:
                continue
            if not context.can_view(
                visibility=m.visibility,
                owner_workspace_id=m.owner_workspace_id,
                allowed_locations=m.allowed_locations,
            ):
                continue
            entries.append(
                LibraryEntry(
                    ref=m.qualified_ref,
                    kind="robot_design",
                    id=m.id,
                    version=m.version,
                    name=m.name,
                    visibility=m.visibility,
                    owner_workspace_id=m.owner_workspace_id,
                    allowed_locations=m.allowed_locations,
                    archetype_or_category=m.archetype,
                    author=m.author,
                    license=m.license,
                    sha256=loaded.sha256_digest,
                    verified=True,
                    source_provider=self.provider_name,
                    local_dir=str(loaded.root_dir),
                    description=m.description,
                )
            )
        return tuple(sorted(entries, key=lambda e: (e.visibility, e.id, e.version)))

    def resolve_design(
        self,
        ref: str,
        context: LibraryAccessContext,
    ) -> LoadedRobotDesign | None:
        cleaned = ref.strip()
        legacy_id_map = {
            "arm-6dof": "discobolus-a6",
            "so101-arm": "kouros-s5",
            "bimanual-starter": "laocoon-b8",
            "rover-diff": "lagari-r2",
            "nike-r2": "lagari-r2",
            "pan-tilt-gimbal": "apollo-g2",
        }
        candidate_refs = {cleaned}
        for old_id, new_id in legacy_id_map.items():
            if f"/{old_id}@" in cleaned:
                candidate_refs.add(cleaned.replace(f"/{old_id}@", f"/{new_id}@"))
            elif cleaned.startswith(f"{old_id}@"):
                candidate_refs.add(f"{new_id}{cleaned[len(old_id):]}")

        for ddir in self._iter_design_dirs():
            try:
                loaded = load_robot_design(ddir)
            except DesignPackageError:
                continue
            m = loaded.manifest
            legacy_community_ref = (
                f"community/{m.id}@{m.version}" if m.visibility == "community" else None
            )
            if (
                m.qualified_ref in candidate_refs
                or f"{m.id}@{m.version}" in candidate_refs
                or (legacy_community_ref is not None and legacy_community_ref in candidate_refs)
            ):
                if not context.can_view(
                    visibility=m.visibility,
                    owner_workspace_id=m.owner_workspace_id,
                    allowed_locations=m.allowed_locations,
                ):
                    raise LibraryAccessDeniedError(
                        f"access denied to private design {m.qualified_ref!r}"
                    )
                return loaded
        return None

    def save_design(
        self,
        source_dir: str | Path,
        *,
        visibility: AssetVisibility | None = None,
        owner_workspace_id: str | None = None,
        allowed_locations: tuple[str, ...] = (),
        overwrite: bool = True,
    ) -> LoadedRobotDesign:
        """Validate and store a Robot Design package inside its scoped library directory."""
        loaded = load_robot_design(source_dir)
        m = loaded.manifest
        target_vis = visibility or m.visibility
        target_ws = owner_workspace_id if owner_workspace_id is not None else m.owner_workspace_id
        target_locs = allowed_locations or m.allowed_locations

        updated_manifest = m.model_copy(
            update={
                "visibility": target_vis,
                "owner_workspace_id": target_ws if target_vis == "workspace" else None,
                "allowed_locations": target_locs if target_vis == "workspace" else (),
            }
        )
        # Re-validate updated manifest invariants (e.g. workspace requires owner_workspace_id)
        validated_manifest = RobotDesignManifest.model_validate(
            updated_manifest.model_dump(mode="python")
        )
        target_dir = self._design_storage_dir(validated_manifest)
        if target_dir.exists():
            if not overwrite:
                raise LibraryError(f"design {validated_manifest.qualified_ref!r} already exists")
            shutil.rmtree(target_dir)
        target_dir.parent.mkdir(parents=True, exist_ok=True)
        shutil.copytree(loaded.root_dir, target_dir)
        (target_dir / "design.yaml").write_text(
            dump_manifest_yaml(validated_manifest),
            encoding="utf-8",
        )
        return load_robot_design(target_dir)

    def fork_design(
        self,
        ref: str,
        context: LibraryAccessContext,
        *,
        target_visibility: AssetVisibility = "workspace",
        target_workspace_id: str | None = None,
        new_id: str | None = None,
    ) -> LoadedRobotDesign:
        """Fork an accessible design into a private workspace or local copy."""
        source = self.resolve_design(ref, context)
        if source is None:
            raise LibraryError(f"design {ref!r} not found in library")
        m = source.manifest
        ws_id = target_workspace_id or context.workspace_id
        fork_author = ws_id if target_visibility == "workspace" and ws_id else "local"
        forked_manifest = RobotDesignManifest.model_validate(
            {
                **m.model_dump(mode="python"),
                "id": new_id or f"{m.id}-fork",
                "visibility": target_visibility,
                "owner_workspace_id": ws_id if target_visibility == "workspace" else None,
                "allowed_locations": (),
                "author": fork_author,
                "forked_from": m.qualified_ref,
            }
        )
        target_dir = self._design_storage_dir(forked_manifest)
        if target_dir.exists():
            shutil.rmtree(target_dir)
        target_dir.parent.mkdir(parents=True, exist_ok=True)
        shutil.copytree(source.root_dir, target_dir)
        (target_dir / "design.yaml").write_text(
            dump_manifest_yaml(forked_manifest),
            encoding="utf-8",
        )
        return load_robot_design(target_dir)

    def publish_design(
        self,
        source_dir: str | Path,
        *,
        target_visibility: Literal["workspace", "community"],
        owner_workspace_id: str | None = None,
        allowed_locations: tuple[str, ...] = (),
        run_forge_smoke: bool = False,
        registry_entry_out: Path | None = None,
    ) -> tuple[LoadedRobotDesign, dict[str, object]]:
        """Run fail-closed validation, store in library, and emit a registry entry JSON."""
        report = validate_robot_design(source_dir, run_forge_smoke=run_forge_smoke)
        if not report.valid:
            raise LibraryError(
                "refusing to publish invalid design: " + "; ".join(report.errors)
            )
        stored = self.save_design(
            source_dir,
            visibility=target_visibility,
            owner_workspace_id=owner_workspace_id,
            allowed_locations=allowed_locations,
            overwrite=True,
        )
        entry_doc: dict[str, object] = {
            "schema_version": "1.0",
            "ref": stored.manifest.qualified_ref,
            "kind": "robot_design",
            "id": stored.manifest.id,
            "version": stored.manifest.version,
            "name": stored.manifest.name,
            "visibility": stored.manifest.visibility,
            "owner_workspace_id": stored.manifest.owner_workspace_id,
            "allowed_locations": list(stored.manifest.allowed_locations),
            "archetype": stored.manifest.archetype,
            "author": stored.manifest.author,
            "license": stored.manifest.license,
            "sha256": stored.sha256_digest,
            "forge_smoke_passed": report.forge_smoke_passed,
            "verified": True,
            "description": stored.manifest.description,
        }
        if registry_entry_out is not None:
            registry_entry_out.parent.mkdir(parents=True, exist_ok=True)
            registry_entry_out.write_text(
                json.dumps(entry_doc, indent=2, sort_keys=True) + "\n",
                encoding="utf-8",
            )
        return stored, entry_doc


class StaticRegistryProvider:
    """Read-only provider reading a static ``index.json`` registry (CDN / GitHub Pages)."""

    def __init__(
        self,
        index_path: str | Path,
        *,
        cache_dir: str | Path | None = None,
    ) -> None:
        self._index_path = Path(index_path).resolve()
        self._cache_dir = Path(cache_dir).resolve() if cache_dir is not None else None

    @property
    def provider_name(self) -> str:
        return "static_registry"

    def list_entries(
        self,
        context: LibraryAccessContext,
        *,
        kind: AssetKind | None = None,
        visibility: AssetVisibility | None = None,
    ) -> tuple[LibraryEntry, ...]:
        if not self._index_path.is_file():
            return ()
        try:
            doc = cast(dict[str, object], json.loads(self._index_path.read_text(encoding="utf-8")))
        except (OSError, json.JSONDecodeError):
            return ()
        raw_entries = doc.get("entries")
        if not isinstance(raw_entries, list):
            return ()

        out: list[LibraryEntry] = []
        for item in cast(list[object], raw_entries):
            if not isinstance(item, dict):
                continue
            m = cast(dict[str, object], item)
            raw_kind = m.get("kind", "robot_design")
            entry_kind: AssetKind = "component" if raw_kind == "component" else "robot_design"
            if kind is not None and entry_kind != kind:
                continue
            raw_vis = m.get("visibility", "community")
            entry_vis: AssetVisibility = (
                "workspace"
                if raw_vis == "workspace"
                else "local"
                if raw_vis == "local"
                else "community"
            )
            if visibility is not None and entry_vis != visibility:
                continue
            owner_ws = (
                str(m["owner_workspace_id"])
                if isinstance(m.get("owner_workspace_id"), str)
                else None
            )
            raw_locs = m.get("allowed_locations", [])
            locs = (
                tuple(str(x) for x in cast(list[object], raw_locs))
                if isinstance(raw_locs, list)
                else ()
            )
            if not context.can_view(
                visibility=entry_vis,
                owner_workspace_id=owner_ws,
                allowed_locations=locs,
            ):
                continue
            out.append(
                LibraryEntry(
                    ref=str(m.get("ref", "")),
                    kind=entry_kind,
                    id=str(m.get("id", "")),
                    version=str(m.get("version", "1.0.0")),
                    name=str(m.get("name", "")),
                    visibility=entry_vis,
                    owner_workspace_id=owner_ws,
                    allowed_locations=locs,
                    archetype_or_category=str(m.get("archetype", m.get("category", "custom"))),
                    author=str(m.get("author", "community")),
                    license=str(m.get("license", "Apache-2.0")),
                    sha256=str(m.get("sha256", "")),
                    verified=bool(m.get("verified", False)),
                    source_provider=self.provider_name,
                    local_dir=(
                        str(m["local_dir"]) if isinstance(m.get("local_dir"), str) else None
                    ),
                    download_url=(
                        str(m["download_url"]) if isinstance(m.get("download_url"), str) else None
                    ),
                    description=str(m.get("description", "")),
                    bundle_sha256=(
                        str(m["bundle_sha256"]) if isinstance(m.get("bundle_sha256"), str) else None
                    ),
                )
            )
        return tuple(out)

    def resolve_design(
        self,
        ref: str,
        context: LibraryAccessContext,
    ) -> LoadedRobotDesign | None:
        for entry in self.list_entries(context, kind="robot_design"):
            if entry.ref == ref or f"{entry.id}@{entry.version}" == ref:
                if entry.local_dir and Path(entry.local_dir).is_dir():
                    return load_robot_design(entry.local_dir)
                if self._cache_dir is not None:
                    cached = self._cache_dir / entry.id / entry.version
                    if (cached / "design.yaml").is_file():
                        return load_robot_design(cached)
        return None


class CompositeLibrary:
    """Aggregates multiple ``LibraryProvider`` instances (LocalFS + StaticRegistry + Cloud)."""

    def __init__(self, providers: Sequence[LibraryProvider]) -> None:
        self._providers = tuple(providers)

    def list_entries(
        self,
        context: LibraryAccessContext,
        *,
        kind: AssetKind | None = None,
        visibility: AssetVisibility | None = None,
    ) -> tuple[LibraryEntry, ...]:
        seen_refs: set[str] = set()
        merged: list[LibraryEntry] = []
        for provider in self._providers:
            for entry in provider.list_entries(context, kind=kind, visibility=visibility):
                if entry.ref not in seen_refs:
                    seen_refs.add(entry.ref)
                    merged.append(entry)
        return tuple(merged)

    def resolve_design(
        self,
        ref: str,
        context: LibraryAccessContext,
    ) -> LoadedRobotDesign | None:
        for provider in self._providers:
            found = provider.resolve_design(ref, context)
            if found is not None:
                return found
        return None
