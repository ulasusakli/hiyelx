"""Stage or clean built HIYELX Studio web assets inside the Python wheel tree.

Usage:
    uv run python scripts/bundle_studio_web.py            # Copy built dist -> web_dist
    uv run python scripts/bundle_studio_web.py --build    # Build studio-app first, then copy
    uv run python scripts/bundle_studio_web.py --clean    # Remove staged web_dist
"""

from __future__ import annotations

import argparse
import shutil
import subprocess
import sys
from pathlib import Path

REPOSITORY_ROOT = Path(__file__).resolve().parents[1]
STUDIO_APP_DIR = REPOSITORY_ROOT / "studio-app"
SOURCE_DIST_DIR = STUDIO_APP_DIR / "apps" / "desktop" / "dist"
TARGET_WEB_DIST_DIR = REPOSITORY_ROOT / "src" / "hiyelx" / "studio" / "web_dist"


def _copy_tree_without_symlinks(source: Path, target: Path) -> tuple[int, int]:
    if source.is_symlink() or not source.is_dir():
        raise RuntimeError(f"built Studio dist directory not found: {source}")
    index_html = source / "index.html"
    if index_html.is_symlink() or not index_html.is_file():
        raise RuntimeError(f"built Studio dist is missing index.html: {index_html}")

    if target.exists() or target.is_symlink():
        if target.is_symlink():
            target.unlink()
        else:
            shutil.rmtree(target)
    target.mkdir(parents=True, exist_ok=True)

    file_count = 0
    total_bytes = 0
    for item in sorted(source.rglob("*")):
        if item.is_symlink():
            raise RuntimeError(f"refusing to bundle symlink inside Studio dist: {item}")
        rel = item.relative_to(source)
        dest = target / rel
        if item.is_dir():
            dest.mkdir(parents=True, exist_ok=True)
        elif item.is_file():
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(item, dest)
            file_count += 1
            total_bytes += dest.stat().st_size
    return (file_count, total_bytes)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Bundle built HIYELX Studio web assets into src/hiyelx/studio/web_dist.",
    )
    parser.add_argument(
        "--build",
        action="store_true",
        help="Run `pnpm --dir studio-app build` before staging assets.",
    )
    parser.add_argument(
        "--clean",
        action="store_true",
        help="Remove staged src/hiyelx/studio/web_dist directory and exit.",
    )
    args = parser.parse_args(argv)

    if args.clean:
        if TARGET_WEB_DIST_DIR.is_symlink():
            TARGET_WEB_DIST_DIR.unlink()
            print(f"cleaned={TARGET_WEB_DIST_DIR}")
        elif TARGET_WEB_DIST_DIR.exists():
            shutil.rmtree(TARGET_WEB_DIST_DIR)
            print(f"cleaned={TARGET_WEB_DIST_DIR}")
        else:
            print("cleaned=none")
        return 0

    if args.build:
        pnpm = shutil.which("pnpm")
        if pnpm is None:
            print("error: pnpm is required for --build", file=sys.stderr)
            return 1
        completed = subprocess.run(
            (pnpm, "--dir", str(STUDIO_APP_DIR), "build"),
            check=False,
        )
        if completed.returncode != 0:
            return completed.returncode

    try:
        file_count, total_bytes = _copy_tree_without_symlinks(SOURCE_DIST_DIR, TARGET_WEB_DIST_DIR)
    except RuntimeError as error:
        print(f"error: {error}", file=sys.stderr)
        return 1

    print(f"bundled={TARGET_WEB_DIST_DIR}")
    print(f"files={file_count}")
    print(f"bytes={total_bytes}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
