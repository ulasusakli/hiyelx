## Summary

- What capability or bug fix does this PR deliver?
- Milestone / WBS reference (see `docs/PROJECT_PLAN.md`):

## Architectural Boundary Check

- [ ] Keeps local Python runtime 100% local-first (no required cloud or external control plane).
- [ ] Keeps vendor-specific SDKs and hardware assumptions behind HAL.
- [ ] Preserves simulation-to-hardware API parity and **HIYELX Robotics** simulation branding.
- [ ] Does not weaken lint rules, strict type checking, or existing tests.

## Verification

- [ ] `uv run ruff check src tests scripts`
- [ ] `uv run pyright`
- [ ] `TMPDIR=/tmp uv run pytest`
- [ ] `cd studio-app && pnpm typecheck && pnpm test && pnpm build && pnpm build:cloud` *(if `studio-app/` changed)*
- [ ] `TMPDIR=/tmp uv run python scripts/verify_clean_install.py` *(if runtime, CLI, SDK, or packaging changed)*
