## Summary

- **Capability / Fix:**
- **Pre-Seed Module(s) Touched:** *(e.g. Core Runtime & HAL / Config & Frame System / Motion & Forge / `hiyelx.Machine` SDK / Studio)*
- **Milestone / WBS Reference** (`docs/ROADMAP.md` · `docs/PROJECT_PLAN.md`):

## Architectural & Safety Invariants

- [ ] **Local-First:** Operates 100% offline with zero required cloud service or external control plane.
- [ ] **HAL & Brand Isolation:** Vendor SDKs stay strictly behind HAL; Studio digital twins render under **HIYELX Robotics** (`HIYELX Pulse` / `HIYELX Forge`).
- [ ] **Parity:** Preserves simulation-to-hardware and `hiyelx.Machine` loopback/in-process API parity.
- [ ] **Honest Safety & Strictness:** Does not claim certified functional safety; does not weaken Ruff, Pyright, TypeScript, or tests.

## Quality Gate Verification

- [ ] `uv run ruff check .`
- [ ] `uv run pyright`
- [ ] `TMPDIR=/tmp uv run pytest`
- [ ] `TMPDIR=/tmp uv run python scripts/verify_clean_install.py` *(when runtime, CLI, SDK, or packaging changed)*
- [ ] `pnpm --dir studio-app typecheck && pnpm --dir studio-app test && pnpm --dir studio-app build && pnpm --dir studio-app build:cloud` *(when `studio-app/` changed)*
