# Contributing to HIYELX

Thank you for contributing to **HIYELX**. We keep contributions focused, strictly typed, well-tested, and aligned with our local-first architecture.

## Before You Start

1. Read [`README.md`](README.md), [`PRESEED.md`](PRESEED.md), and [`AGENTS.md`](AGENTS.md).
2. Check [`docs/PROJECT_PLAN.md`](docs/PROJECT_PLAN.md) and [`docs/decisions/README.md`](docs/decisions/README.md) to ensure your change fits the active milestone and architectural boundaries.
3. Keep pull requests bounded to one clear capability or bug fix.

## Development Setup

```bash
# Python 3.12+ (managed by uv)
uv sync --all-groups

# HIYELX Studio (Node.js 20+ and pnpm)
cd studio-app && pnpm install --frozen-lockfile
```

## Architectural Boundaries

- Keep vendor-specific SDK types and hardware assumptions behind the HAL (`src/hiyelx/drivers/` or external driver packages).
- Never make the local Python runtime require a cloud service, internet connection, or external control plane.
- Preserve API parity between simulation and hardware backends.
- Never weaken lint rules, strict Pyright/TypeScript checks, or existing tests.
- Never claim certified functional safety or hard real-time guarantees in Python user space.

## Mandatory Local Quality Gate

Run all applicable checks before opening a PR:

```bash
# Python
uv run ruff check src tests scripts
uv run pyright
TMPDIR=/tmp uv run pytest

# Isolated wheel verification (for runtime, CLI, SDK, or packaging changes)
TMPDIR=/tmp uv run python scripts/verify_clean_install.py

# HIYELX Studio (for studio-app/ changes)
cd studio-app && pnpm typecheck && pnpm test && pnpm build && pnpm build:cloud
```

## Commit & Pull Request Conventions

- Use concise Conventional Commits: `feat(motion): ...`, `fix(studio): ...`, `docs(adr): ...`, `chore(ci): ...`.
- Include unit or integration tests covering both expected behavior and failure paths.
- Update relevant minimal docs under `docs/` when public contracts or architecture change.
- For significant, hard-to-reverse architectural changes, add an ADR under `docs/decisions/` before implementation.
