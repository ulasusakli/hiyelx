"""Tests for signed static/GitHub HIYELX Hub registry, SHA-256 verification, and ``hiyelx pull``."""

from __future__ import annotations

import asyncio
import functools
import hashlib
import http.server
import json
import threading
import zipfile
from pathlib import Path
from typing import cast

import pytest

from hiyelx import cli
from hiyelx.design import (
    SO101_V2_REF,
    UR5E_V2_REF,
    write_lerobot_so101_twin,
    write_ur5e_twin,
)
from hiyelx.library import (
    LibraryAccessContext,
    LibraryAccessDeniedError,
    RegistryIntegrityError,
    RegistryPullError,
    StaticRegistryProvider,
    pull_hub_design,
    write_static_registry_index,
)
from hiyelx.runner import execute_run_target, resolve_run_target


class _QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format: str, *args: object) -> None:  # noqa: A002
        return


def _start_local_http_server(root: Path) -> tuple[http.server.ThreadingHTTPServer, str]:
    handler = functools.partial(_QuietHandler, directory=str(root))
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    host, port = server.server_address[:2]
    return server, f"http://{host}:{port}"


def test_builtin_offline_pull_and_local_cache_reuse(tmp_path: Path) -> None:
    lib_root = tmp_path / "offline_lib"

    first = pull_hub_design("so-101", library_root=lib_root, offline=True)
    assert first.ref == SO101_V2_REF
    assert first.source == "builtin_verified"
    assert first.cached is False
    assert first.verified is True
    assert first.has_physics_profile is True
    assert Path(first.local_dir).is_dir()

    # Second pull hits local cache immediately with identical digest
    second = pull_hub_design(SO101_V2_REF, library_root=lib_root, offline=True)
    assert second.source == "local_cache"
    assert second.cached is True
    assert second.sha256 == first.sha256

    # --force refreshes from builtin definition
    forced = pull_hub_design("so-101", library_root=lib_root, force=True, offline=True)
    assert forced.source == "builtin_verified"
    assert forced.cached is False
    assert forced.sha256 == first.sha256


def test_signed_static_registry_build_pull_and_offline_run(tmp_path: Path) -> None:
    staging = tmp_path / "staging"
    acme_dir = staging / "acme_arm"
    write_ur5e_twin(
        acme_dir,
        visibility="community",
        author="acme-robotics",
        design_id="pallet-arm",
        version="1.2.0",
    )
    so101_dir = staging / "so101"
    write_lerobot_so101_twin(so101_dir)

    reg_dir = tmp_path / "static_registry"
    signing_key = "hiyelx-hub-test-hmac-key"
    index_path = write_static_registry_index(
        [acme_dir, so101_dir],
        reg_dir,
        signing_key=signing_key,
    )
    assert index_path.is_file()

    # StaticRegistryProvider exposes bundle_sha256 cleanly
    static_provider = StaticRegistryProvider(index_path)
    listed = static_provider.list_entries(context=LibraryAccessContext())
    assert len(listed) == 2
    assert all(
        entry.bundle_sha256 is not None and len(entry.bundle_sha256) == 64
        for entry in listed
    )

    # Pull custom third-party community design with valid HMAC signature
    lib_root = tmp_path / "client_lib"
    pulled = pull_hub_design(
        "community/acme-robotics/pallet-arm",
        library_root=lib_root,
        registry=index_path,
        signing_key=signing_key,
    )
    assert pulled.ref == "community/acme-robotics/pallet-arm@1.2.0"
    assert pulled.source == "static_registry"
    assert pulled.verified is True
    assert pulled.has_physics_profile is True
    assert pulled.cached is False

    # Immediately runnable 100% offline with `hiyelx run` using the local cache!
    resolved = resolve_run_target(
        "community/acme-robotics/pallet-arm@1.2.0",
        physics="kinematic",
        library_root=lib_root,
        forge_available=False,
    )
    assert resolved.resolved_ref == "community/acme-robotics/pallet-arm@1.2.0"
    assert resolved.design is not None
    assert resolved.design.physics_profile is not None
    run_report = asyncio.run(execute_run_target(resolved, duration=0.0))
    assert run_report.ok is True
    assert run_report.startup_succeeded is True

    # Wrong HMAC signing key fails closed
    with pytest.raises(RegistryIntegrityError, match="HMAC-SHA256 signature"):
        pull_hub_design(
            "community/acme-robotics/pallet-arm@1.2.0",
            library_root=tmp_path / "client_lib_bad_sig",
            registry=index_path,
            signing_key="wrong-key",
        )


def test_http_loopback_registry_pull_and_offline_continuity(tmp_path: Path) -> None:
    src_dir = tmp_path / "src_custom"
    write_lerobot_so101_twin(
        src_dir,
        visibility="community",
        author="open-lab",
        design_id="desktop-v2",
        version="2.1.0",
    )
    reg_dir = tmp_path / "http_registry"
    write_static_registry_index([src_dir], reg_dir)

    server, base_url = _start_local_http_server(reg_dir)
    lib_root = tmp_path / "http_client_lib"
    try:
        index_url = f"{base_url}/index.json"

        # --offline rejects remote HTTP fetch when uncached
        with pytest.raises(RegistryPullError, match="offline mode enabled"):
            pull_hub_design(
                "community/open-lab/desktop-v2@2.1.0",
                library_root=lib_root,
                registry=index_url,
                offline=True,
            )

        pulled = pull_hub_design(
            "community/open-lab/desktop-v2@2.1.0",
            library_root=lib_root,
            registry=index_url,
        )
        assert pulled.source == "static_registry"
        assert pulled.ref == "community/open-lab/desktop-v2@2.1.0"
        assert pulled.verified is True
    finally:
        server.shutdown()
        server.server_close()

    # Registry server is now completely DOWN -> cached pull & run still work 100% offline!
    cached_pull = pull_hub_design(
        "community/open-lab/desktop-v2@2.1.0",
        library_root=lib_root,
        registry=f"{base_url}/index.json",
        offline=True,
    )
    assert cached_pull.source == "local_cache"
    assert cached_pull.cached is True
    assert cached_pull.sha256 == pulled.sha256


def test_registry_pull_fail_closed_security_and_tamper_checks(tmp_path: Path) -> None:
    src_dir = tmp_path / "src_bot"
    write_lerobot_so101_twin(
        src_dir,
        visibility="community",
        author="open-lab",
        design_id="tamper-bot",
        version="1.0.0",
    )
    reg_dir = tmp_path / "tamper_reg"
    index_path = write_static_registry_index([src_dir], reg_dir)

    # 1. Non-HTTPS remote URL rejected fail-closed
    with pytest.raises(RegistryPullError, match="insecure non-HTTPS"):
        pull_hub_design(
            "community/open-lab/tamper-bot@1.0.0",
            library_root=tmp_path / "lib_http_fail",
            registry="http://example.com/hub/index.json",
        )

    # 2. Tampered zip bytes rejected on bundle_sha256 check
    bundle_path = reg_dir / "bundles" / "open-lab" / "tamper-bot-1.0.0.zip"
    orig_bytes = bundle_path.read_bytes()
    bundle_path.write_bytes(orig_bytes + b"tampered")
    with pytest.raises(RegistryIntegrityError, match="bundle archive SHA-256 mismatch"):
        pull_hub_design(
            "community/open-lab/tamper-bot@1.0.0",
            library_root=tmp_path / "lib_bundle_tamper",
            registry=index_path,
        )
    bundle_path.write_bytes(orig_bytes)

    # 3. Tampered extracted file (even if bundle_sha256 removed) rejected on package sha256 check
    doc = cast(dict[str, object], json.loads(index_path.read_text(encoding="utf-8")))
    entries = cast(list[dict[str, object]], doc["entries"])
    entries[0].pop("bundle_sha256", None)
    index_path.write_text(json.dumps(doc), encoding="utf-8")
    with zipfile.ZipFile(bundle_path, "a") as zf:
        zf.writestr("extra_tamper.txt", "injected")
    with pytest.raises(RegistryIntegrityError, match="extracted package SHA-256 mismatch"):
        pull_hub_design(
            "community/open-lab/tamper-bot@1.0.0",
            library_root=tmp_path / "lib_pkg_tamper",
            registry=index_path,
        )

    # 4. Zip-slip archive rejected fail-closed
    evil_zip = reg_dir / "bundles" / "open-lab" / "tamper-bot-1.0.0.zip"
    with zipfile.ZipFile(evil_zip, "w") as zf:
        zf.writestr("../escape.txt", "pwned")
    with pytest.raises(RegistryIntegrityError, match="unsafe zip path traversal"):
        pull_hub_design(
            "community/open-lab/tamper-bot@1.0.0",
            library_root=tmp_path / "lib_zip_slip",
            registry=index_path,
        )

    # 5. Symlink inside zip rejected fail-closed
    with zipfile.ZipFile(evil_zip, "w") as zf:
        info = zipfile.ZipInfo("evil_link")
        info.external_attr = (0o120777 << 16)
        zf.writestr(info, "/etc/passwd")
    with pytest.raises(RegistryIntegrityError, match="symlinks are forbidden"):
        pull_hub_design(
            "community/open-lab/tamper-bot@1.0.0",
            library_root=tmp_path / "lib_symlink",
            registry=index_path,
        )

    # 6. Private workspace isolation enforced during pull
    ws_dir = tmp_path / "ws_bot"
    write_lerobot_so101_twin(
        ws_dir,
        visibility="workspace",
        owner_workspace_id="ws-secret",
        author="ws-secret",
        design_id="private-arm",
        version="1.0.0",
    )
    ws_reg = tmp_path / "ws_reg"
    ws_index = write_static_registry_index([ws_dir], ws_reg)
    with pytest.raises(LibraryAccessDeniedError):
        pull_hub_design(
            "workspace/ws-secret/private-arm@1.0.0",
            library_root=tmp_path / "lib_ws_denied",
            registry=ws_index,
            workspace_id="ws-rival",
        )
    allowed = pull_hub_design(
        "workspace/ws-secret/private-arm@1.0.0",
        library_root=tmp_path / "lib_ws_ok",
        registry=ws_index,
        workspace_id="ws-secret",
    )
    assert allowed.ref == "workspace/ws-secret/private-arm@1.0.0"
    assert hashlib.sha256(b"").hexdigest() != allowed.sha256


def test_cli_hiyelx_pull_json_text_and_error_paths(
    tmp_path: Path,
    capsys: pytest.CaptureFixture[str],
) -> None:
    lib_root = tmp_path / "cli_pull_lib"

    # 1. Built-in verified pull via alias + --json
    rc = cli.main(["pull", "ur5e", "--library-root", str(lib_root), "--offline", "--json"])
    assert rc == cli.SUCCESS
    payload = json.loads(capsys.readouterr().out)
    assert payload["ok"] is True
    assert payload["ref"] == UR5E_V2_REF
    assert payload["source"] == "builtin_verified"
    assert payload["has_physics_profile"] is True

    # 2. Signed static registry pull via plain text output
    src_dir = tmp_path / "cli_src"
    write_ur5e_twin(
        src_dir,
        visibility="community",
        author="partner-lab",
        design_id="ur5e-cell",
        version="2.0.1",
    )
    reg_dir = tmp_path / "cli_reg"
    index_path = write_static_registry_index([src_dir], reg_dir, signing_key="cli-secret")

    rc2 = cli.main(
        [
            "pull",
            "community/partner-lab/ur5e-cell@2.0.1",
            "--registry",
            str(index_path),
            "--signing-key",
            "cli-secret",
            "--library-root",
            str(lib_root),
        ]
    )
    assert rc2 == cli.SUCCESS
    text_out = capsys.readouterr().out
    assert "pulled=community/partner-lab/ur5e-cell@2.0.1" in text_out
    assert "source=static_registry" in text_out
    assert "physics_profile=true" in text_out

    # 3. Unknown ref fails cleanly with exit code 1
    rc_err = cli.main(
        [
            "pull",
            "community/ghost/missing@9.9.9",
            "--registry",
            str(index_path),
            "--library-root",
            str(lib_root),
            "--json",
        ]
    )
    assert rc_err == cli.FAILURE
    err_payload = json.loads(capsys.readouterr().out)
    assert err_payload["ok"] is False
    assert "not found" in err_payload["error"]
