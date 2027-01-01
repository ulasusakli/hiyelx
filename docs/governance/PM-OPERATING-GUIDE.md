# HIYELX Mission Control — Project Management & Cross-Module Operating Guide

HIYELX uses a **Git-native hybrid project management system** designed to stay ultra-simple for daily execution, enforce strict cross-module compatibility across the 4 products and 11 modules, and provide investor-grade visibility for the Pre-Seed pitch.

> **Zero Wheel Bloat:** All governance files live in `pm/`, `docs/governance/`, and `scripts/pm_tool.py` — completely outside `src/hiyelx/` so the `hiyelx` Python runtime wheel stays lightweight and 100% local-first.

---

## 1. Architecture (Single Source of Truth)

| Layer | Location | Purpose |
|---|---|---|
| **Department Taxonomy** | [`pm/departments.yaml`](../../pm/departments.yaml) | 6 functional departments, owners, KPIs, GitHub labels (`dept:*`), and Pre-Seed pitch focus. |
| **Module & Contract Registry** | [`pm/modules.yaml`](../../pm/modules.yaml) | All 11 modules (`mod-*`), repo paths, governing ADRs, dependency DAG, and 10 explicit cross-module contracts (`CTR-001`..`CTR-010`). |
| **Roadmap & Tasks** | [`pm/plan.yaml`](../../pm/plan.yaml) | Milestones (`M0`–`M3`) and tracked tasks (`HX-*`) linked to departments, modules, contracts, blockers, and exit criteria. |
| **Risk Register** | [`pm/risks.yaml`](../../pm/risks.yaml) | Active technical, hardware, and commercial risks tied to mitigation gates. |
| **Governance CLI** | [`scripts/pm_tool.py`](../../scripts/pm_tool.py) | Validates schemas/paths/DAG, computes blast radius, updates tasks, builds dashboard + Pre-Seed summary, and syncs GitHub labels. |
| **Interactive Dashboard** | [`pm/dashboard/index.html`](../../pm/dashboard/index.html) | Zero-build executive & engineering Mission Control UI (local or 1-click Vercel deploy). |
| **Pre-Seed Pitch Brief** | [`docs/governance/PRESEED-PM-SUMMARY.md`](PRESEED-PM-SUMMARY.md) | Auto-generated investor summary with live KPIs, Mermaid org-to-module map, and contract table. |

---

## 2. Daily 2-Minute Workflow

```bash
# 1. See current department progress, blockers & contract health
uv run python scripts/pm_tool.py summary

# 2. Before modifying any module, inspect its cross-module blast radius & required tests
uv run python scripts/pm_tool.py impact mod-bridge

# 3. Update a task status (automatically validates & rebuilds dashboard + Pre-Seed brief)
uv run python scripts/pm_tool.py update-task HX-302 --status in_progress

# 4. Add a new task
uv run python scripts/pm_tool.py add-task \
  --id HX-405 \
  --title "Add Vercel custom domain health monitor" \
  --department dept-studio \
  --modules mod-studio,mod-cloud \
  --contracts CTR-006,CTR-010 \
  --milestone M2 \
  --priority P1 \
  --exit-criteria "Verified health check across hiyelx.com and app.hiyelx.com"

# 5. Validate cross-module integrity (also runs automatically in GitHub Actions CI)
uv run python scripts/pm_tool.py check
```

---

## 3. Opening the Dashboard (Local or Private Vercel)

### Option A — Instant Local View
Open [`pm/dashboard/index.html`](../../pm/dashboard/index.html) directly in your browser (or run `python3 -m http.server 8090 --directory pm/dashboard` and open `http://127.0.0.1:8090`).

### Option B — Optional Private Vercel Deploy (`pm.hiyelx.com`)
Because `pm/dashboard/` is a static zero-build bundle with [`pm/dashboard/vercel.json`](../../pm/dashboard/vercel.json) (`X-Robots-Tag: noindex, nofollow`), you can optionally create a separate Vercel project with **Root Directory** = `pm/dashboard` and enable **Vercel Deployment Protection** so only your team and invited investors can access it.

---

## 4. GitHub Projects Integration (`ulasusakli/hiyelx`)

1. Preview standardized Department (`dept:*`), Module (`mod:*`), and Priority (`priority:P0..P2`) labels:
   ```bash
   uv run python scripts/pm_tool.py github-sync
   ```
2. Apply the labels directly to `ulasusakli/hiyelx`:
   ```bash
   uv run python scripts/pm_tool.py github-sync --apply
   ```
3. In GitHub → **Projects → New Project (Board / Table)**:
   - Group columns by `Status` (`To Do`, `In Progress`, `Blocked`, `Done`).
   - Add a **Department** view grouped by `dept:*` labels and a **Module Alignment** view filtered by `mod:*` labels.
   - Every new Issue and Pull Request uses the updated templates in `.github/ISSUE_TEMPLATE/feature_request.yml` and `.github/PULL_REQUEST_TEMPLATE.md` so work never drifts from `pm/`.
