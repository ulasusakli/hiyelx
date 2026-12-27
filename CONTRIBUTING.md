# Contributing to HIYELX

Thank you for contributing to **HIYELX**. Contributions stay bounded, strictly typed, thoroughly tested, and aligned with our local-first Pre-Seed architecture.

## Before Changing Code

1. Read [`README.md`](README.md), [`PRESEED.md`](PRESEED.md), and [`AGENTS.md`](AGENTS.md).
2. Review [`docs/architecture/preseed-modules.md`](docs/architecture/preseed-modules.md), [`docs/ROADMAP.md`](docs/ROADMAP.md), and [`docs/decisions/README.md`](docs/decisions/README.md) to confirm which product (**Runtime**, **Studio**, **Hub**) and Runtime module (**Kernel**, **Bridge**, **Shield**, **Motion**, **Pulse & Forge**, **Cortex**, **Ledger**) owns your change.
3. Keep each pull request scoped to one clear capability or bug fix — avoid speculative features, unrequested dependencies, or broad refactors.

## Development Setup

```bash
# Python 3.12+ (managed by uv)
uv sync --all-groups

# HIYELX Studio (Node.js 20+ and pnpm)
pnpm --dir studio-app install --frozen-lockfile
```

## Non-Negotiable Architectural Rules

- **Local-First:** Never require a cloud service, internet connection, or external control plane for the robot runtime, Motion Service, `PolicyShield`, or `hiyelx.Machine`.
- **HAL & Brand Isolation:** Keep vendor SDKs and transport details behind the HAL (`src/hiyelx/drivers/`, `src/hiyelx/simulation/forge/`, or external driver packages). Render all Studio twins under **HIYELX Robotics** (`HIYELX Pulse` / `HIYELX Forge`) branding.
- **Parity:** Preserve API parity across `HIYELX Pulse`, `HIYELX Forge`, hardware drivers, and `hiyelx.Machine` (offline `robot.yaml` vs. loopback `StudioHost`).
- **Strictness & Honesty:** Never weaken Ruff, Pyright (`strict`), TypeScript, or existing tests. Never claim certified functional safety (ISO 13849 / IEC 61508).

## Mandatory Local Quality Gate

Run all checks before opening a PR:

```bash
# Python lint, strict types & test suite
uv run ruff check .
uv run pyright
TMPDIR=/tmp uv run pytest

# Isolated non-editable wheel verification
TMPDIR=/tmp uv run python scripts/verify_clean_install.py

# HIYELX Studio strict types, test suite & local/cloud builds
pnpm --dir studio-app typecheck
pnpm --dir studio-app test
pnpm --dir studio-app build
pnpm --dir studio-app build:cloud
```

## Commit & Pull Request Conventions

- Use Conventional Commits: `feat(motion): ...`, `fix(studio): ...`, `docs(preseed): ...`, `chore(ci): ...`.
- Name test files after domain capabilities (e.g., `frame-aware-motion.test.ts`, `test_machine_sdk_bridge.py`) — never temporary sprint or version prefixes.
- Include tests for both expected behavior and failure paths.
- Add an ADR under `docs/decisions/` before implementing cross-cutting, hard-to-reverse architectural changes.
