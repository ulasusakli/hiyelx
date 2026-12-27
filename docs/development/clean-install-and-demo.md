# Isolated Wheel Verification

`scripts/verify_clean_install.py` proves that a freshly built, non-editable **HIYELX** wheel (`hiyelx-<version>-py3-none-any.whl`) installs cleanly into a brand-new Python 3.12 virtual environment and executes core runtime, Unix-socket control, simulation preview, and SQLite WAL persistence workflows **with zero imports leaking from the git checkout.**

---

## 1. Automated Verification & Release Bundling Commands

```bash
uv sync --locked --dev
uv lock --check
TMPDIR=/tmp uv run python scripts/verify_clean_install.py
```

To package a self-contained release wheel with the built **HIYELX Studio** web console embedded (`hiyelx/studio/web_dist/`, verified by `.github/workflows/release.yml`):

```bash
uv run python scripts/bundle_studio_web.py --build
uv build --wheel --out-dir dist
uv run python scripts/bundle_studio_web.py --clean
```

For external HAL driver packages scaffolded via `hiyelx scaffold motor-driver`, run the companion wheel verifier:

```bash
TMPDIR=/tmp uv run python scripts/verify_external_driver_install.py
```

---

## 2. What `verify_clean_install.py` Audits

1. **Wheel Packaging & Source Isolation (`clean-install`):**
   - Builds the distribution wheel via `uv build --wheel` and installs it into an isolated virtual environment outside the repository root.
   - Asserts that `hiyelx.__file__` resolves strictly inside the temporary `site-packages` directory (never the working tree) and that optional heavy extras (`mujoco`, `pybullet`, `onnxruntime`, `pyarrow`) are **not** required for core imports or CLI execution.
   - Verifies packaged embedded `StudioHost` fallback assets (`hiyelx/studio/assets/`) and reference configuration (`sim-motor.yaml`).

2. **Foreground Process Control & Durable History (`history-*` / `rto4-*`):**
   - Launches concurrent foreground `hiyelx runtime start` sessions communicating over private (`0700`) Unix-domain sockets.
   - Exercises `status`, `runs list`, `runs show`, cursor-paginated `events --json`, `runs prune --keep 1`, graceful `stop`, `SIGINT` handling, stale-socket crash recovery, and the negative CLI error matrix.
   - Confirms that error outputs are sanitized (zero raw tracebacks, private socket paths, or secret leakage) and that SQLite WAL (`history.sqlite3`) remains queryable after shutdown.

3. **Live Simulation Preview & Cleanup (`sim-preview-*`):**
   - Queries repeated live `hiyelx runtime preview` snapshots while a session is active, verifies clean disconnect handling after `stop`, and removes all temporary directories deterministically on exit.

---

## 3. Manual Sandbox Cleanup Appendix

When performing manual isolated wheel checks inside a temporary `$WORK_DIR`, stop active foreground sessions first and use the fail-closed cleanup guard below rather than unconstrained `rm -rf`:

<details>
<summary>Fail-closed manual sandbox cleanup helper</summary>

```bash
"$HIYELX" runtime stop --session wheel-one
cleanup_hiyelx_rto3_manual() {
  cleanup_target="${WORK_DIR-}"
  cleanup_parent=""
  cleanup_name="${cleanup_target##*/}"
  case "$TEMP_BASE" in
    /*) ;;
    *) printf '%s\n' 'error: refusing unsafe RTO-3 cleanup' >&2; return 1 ;;
  esac
  case "$cleanup_target" in
    "$TEMP_BASE"/hiyelx-rto3-manual.*) ;;
    *) printf '%s\n' 'error: refusing unsafe RTO-3 cleanup' >&2; return 1 ;;
  esac
  if test -z "$cleanup_target" ||
     test "$cleanup_target" = / ||
     test "$cleanup_target" = "$TEMP_BASE" ||
     test "$cleanup_target" = "${HOME-}" ||
     test "$cleanup_target" = "$ORIGINAL_HOME_CANONICAL" ||
     test "$cleanup_target" = "$HIYELX_REPOSITORY_ROOT" ||
     test -L "$cleanup_target" ||
     test ! -d "$cleanup_target"; then
    printf '%s\n' 'error: refusing unsafe RTO-3 cleanup' >&2
    return 1
  fi
  cleanup_parent="$(python3 -c 'from pathlib import Path; import sys; print(Path(sys.argv[1]).parent.resolve())' "$cleanup_target" 2>/dev/null)" || {
    printf '%s\n' 'error: refusing unsafe RTO-3 cleanup' >&2
    return 1
  }
  case "$cleanup_name" in
    hiyelx-rto3-manual.*) ;;
    *) printf '%s\n' 'error: refusing unsafe RTO-3 cleanup' >&2; return 1 ;;
  esac
  if test "$cleanup_parent" != "$TEMP_BASE"; then
    printf '%s\n' 'error: refusing unsafe RTO-3 cleanup' >&2
    return 1
  fi
  rm -rf -- "$cleanup_target"
}
cleanup_status=0
cleanup_hiyelx_rto3_manual || cleanup_status=$?
```

</details>

---

## Scope Boundary

Isolated wheel verification establishes **packaging integrity, source-tree isolation, local process control, and SQLite persistence reliability**. It never probes serial, USB, or CAN ports and never substitutes for opt-in physical bench validation (`pytest -m hardware`).
