## Summary

- **Capability / Fix:**
- **Owning Department (`pm/departments.yaml`):** *(Core Runtime & Safety / Motion, Sim & Physical AI / Hardware, HAL & Hub / Studio, IDE & Cloud UX / QA, Release & Integration / Pre-Seed, Community & GTM)*
- **Product / Runtime Module(s) Touched (`pm/modules.yaml`):** *(e.g. `mod-kernel`, `mod-bridge`, `mod-shield`, `mod-motion`, `mod-sim`, `mod-cortex`, `mod-ledger`, `mod-sdk`, `mod-hub`, `mod-studio`, `mod-cloud`)*
- **Impacted Cross-Module Contract(s):** *(e.g. `CTR-001`..`CTR-010`, or `None`)*
- **Milestone / Task ID (`pm/plan.yaml` & [`docs/ROADMAP.md`](https://github.com/ulasusakli/hiyelx/blob/main/docs/ROADMAP.md)):**

## Architectural & Safety Invariants

- [ ] **Local-First:** Operates 100% offline with zero required cloud service or external control plane.
- [ ] **HAL & Brand Isolation:** Vendor SDKs stay strictly behind HAL (`HIYELX Bridge` / `HIYELX Forge` / optional extras).
- [ ] **Parity:** Preserves simulation-to-hardware and `HiyelxProgram` / `hiyelx.Machine` loopback/in-process API parity.
- [ ] **Honest Safety & Strictness:** Does not claim certified functional safety; does not weaken Ruff, Pyright, TypeScript, or tests.

## Quality Gate Verification

- [ ] `uv run ruff check .`
- [ ] `uv run pyright`
- [ ] `TMPDIR=/tmp uv run pytest`
- [ ] `uv run python scripts/pm_tool.py check` *(verifies cross-module contracts, paths & DAG)*
- [ ] `TMPDIR=/tmp uv run python scripts/verify_clean_install.py` *(when runtime, CLI, SDK, or packaging changed)*
- [ ] `pnpm --dir studio-app typecheck && pnpm --dir studio-app test && pnpm --dir studio-app build && pnpm --dir studio-app build:cloud` *(when `studio-app/` changed)*
