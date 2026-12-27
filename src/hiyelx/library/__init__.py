"""HIYELX Scoped Asset Library (LocalFS + Static Registry + Cloud-ready Provider)."""

from __future__ import annotations

from hiyelx.library.provider import (
    AssetKind,
    CompositeLibrary,
    LibraryAccessContext,
    LibraryAccessDeniedError,
    LibraryEntry,
    LibraryError,
    LibraryProvider,
    LocalFsLibraryProvider,
    StaticRegistryProvider,
    default_local_library_root,
)
from hiyelx.library.registry import (
    DEFAULT_HUB_REGISTRY_URL,
    HUB_PULL_ALIASES,
    HubPullResult,
    PullSourceKind,
    RegistryIntegrityError,
    RegistryPullError,
    build_static_registry_bundle,
    compute_registry_entries_hmac,
    pull_hub_design,
    write_static_registry_index,
)

__all__ = [
    "DEFAULT_HUB_REGISTRY_URL",
    "HUB_PULL_ALIASES",
    "AssetKind",
    "CompositeLibrary",
    "HubPullResult",
    "LibraryAccessContext",
    "LibraryAccessDeniedError",
    "LibraryEntry",
    "LibraryError",
    "LibraryProvider",
    "LocalFsLibraryProvider",
    "PullSourceKind",
    "RegistryIntegrityError",
    "RegistryPullError",
    "StaticRegistryProvider",
    "build_static_registry_bundle",
    "compute_registry_entries_hmac",
    "default_local_library_root",
    "pull_hub_design",
    "write_static_registry_index",
]
