# Clean Installed-Wheel Verification

Verifies that a freshly built HIYELX wheel runs the deterministic simulation demo, local Unix-socket process control, and SQLite WAL `history.sqlite3` journey inside an isolated non-editable Python 3.12 virtual environment with zero source-tree import leaks.

---

## Automated Verification Command

```bash
uv sync --locked --dev
uv lock --check
TMPDIR=/tmp uv run python scripts/verify_clean_install.py
```

The verifier builds a wheel, installs it non-editably, rejects checkout imports, validates `sim-motor.yaml` and the loopback demo, exercises concurrent foreground owners (`start`, `status`, `runs list/show`, `events`, `prune --keep 1`, `stop`, `SIGINT`, crash recovery, negative CLI matrix, and fault fixtures), scans output for leaks, and cleans up all temporary roots.

---

## Manual Fail-Closed Cleanup Contract

When running manual isolated checks against a task-owned `$WORK_DIR`, stop any active owner and remove only verified task-owned temporary roots:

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

> **Boundary:** Clean-install verification establishes software packaging, local process-control, persistence, and cleanup reliability. It never enumerates hardware and is not physical hardware acceptance.
