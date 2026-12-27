## Summary

- **Capability / Fix:**
- **Product / Runtime Module(s) Touched:** *(e.g. Kernel / Bridge / Shield / Motion / Pulse & Forge / Cortex / Ledger / Studio / Hub / SDK)*
- **Milestone / WBS Track** ([`docs/ROADMAP.md`](https://github.com/ulasusakli/hiyelx/blob/main/docs/ROADMAP.md)):

## Architectural & Safety Invariants

- [ ] **Local-First:** Operates 100% offline with zero required cloud service or external control plane.
- [ ] **HAL & Brand Isolation:** Vendor SDKs stay strictly behind HAL (`HIYELX Bridge` / `HIYELX Forge` / optional extras).
- [ ] **Parity:** Preserves simulation-to-hardware and `HiyelxProgram` / `hiyelx.Machine` loopback/in-process API parity.
- [ ] **Honest Safety & Strictness:** Does not claim certified functional safety; does not weaken Ruff, Pyright, TypeScript, or tests.

## Quality Gate Verification

- [ ] `uv run ruff check .`
- [ ] `uv run pyright`
- [ ] `TMPDIR=/tmp uv run pytest`
- [ ] `TMPDIR=/tmp uv run python scripts/verify_clean_install.py` *(when runtime, CLI, SDK, or packaging changed)*
- [ ] `pnpm --dir studio-app typecheck && pnpm --dir studio-app test && pnpm --dir studio-app build && pnpm --dir studio-app build:cloud` *(when `studio-app/` changed)*
