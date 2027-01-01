#!/usr/bin/env python3
"""HIYELX Mission Control — Project Plan, Department Tracking & Cross-Module Governance CLI.

Single source of truth lives in `pm/*.yaml` (outside `src/hiyelx` so the core
Python wheel stays zero-bloat and 100% local-first).
"""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
from collections import Counter, defaultdict, deque
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, Literal

import yaml
from pydantic import BaseModel, ConfigDict, Field

TaskStatus = Literal["todo", "in_progress", "blocked", "done", "deferred"]
TaskPriority = Literal["P0", "P1", "P2"]
ContractStatus = Literal["verified", "pending_bench", "at_risk", "planned"]
ModuleMaturity = Literal["shipped", "ga_candidate", "hardware_gate", "deferred_seed"]
MilestoneStatus = Literal["done", "in_progress", "planned"]
RiskSeverity = Literal["high", "medium", "low"]
RiskStatus = Literal["active", "mitigated", "controlled"]


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Department(StrictModel):
    id: str
    name: str
    short_name: str
    color: str
    github_label: str
    owner: str
    mission: str
    owned_modules: list[str] = Field(default_factory=list)
    kpis: list[str] = Field(default_factory=list)
    preseed_pitch_focus: str


class DepartmentsDoc(StrictModel):
    schema_version: Literal[1]
    organization: str
    north_star: str
    active_release_track: str
    seed_release_track: str
    departments: list[Department]


class ModuleSpec(StrictModel):
    id: str
    name: str
    product: str
    layer: Literal["runtime", "surface", "cloud"]
    department: str
    github_label: str
    maturity: ModuleMaturity
    summary: str
    depends_on: list[str] = Field(default_factory=list)
    repo_paths: list[str] = Field(default_factory=list)
    adrs: list[str] = Field(default_factory=list)
    test_paths: list[str] = Field(default_factory=list)


class ModuleContract(StrictModel):
    id: str
    name: str
    provider: str
    consumer: str
    interface: str
    invariant: str
    verification_test: str
    status: ContractStatus


class ModulesDoc(StrictModel):
    schema_version: Literal[1]
    modules: list[ModuleSpec]
    contracts: list[ModuleContract]


class Milestone(StrictModel):
    id: str
    name: str
    phase: str
    status: MilestoneStatus
    target_window: str
    summary: str


class TaskItem(StrictModel):
    id: str
    title: str
    department: str
    modules: list[str] = Field(default_factory=list)
    contracts_impacted: list[str] = Field(default_factory=list)
    milestone: str
    status: TaskStatus
    priority: TaskPriority
    owner: str
    exit_criteria: str
    sprint: str | None = None
    blocker: str | None = None
    github_issue: str | None = None


class PlanDoc(StrictModel):
    schema_version: Literal[1]
    milestones: list[Milestone]
    tasks: list[TaskItem]


class RiskItem(StrictModel):
    id: str
    title: str
    department: str
    modules: list[str] = Field(default_factory=list)
    severity: RiskSeverity
    status: RiskStatus
    mitigation: str


class RisksDoc(StrictModel):
    schema_version: Literal[1]
    risks: list[RiskItem]


class GovernanceBundle(StrictModel):
    departments_doc: DepartmentsDoc
    modules_doc: ModulesDoc
    plan_doc: PlanDoc
    risks_doc: RisksDoc


class ValidationReport(StrictModel):
    ok: bool
    errors: list[str] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)
    metrics: dict[str, Any] = Field(default_factory=dict)


def default_repo_root() -> Path:
    return Path(__file__).resolve().parent.parent


def _load_yaml(path: Path) -> Any:
    with path.open("r", encoding="utf-8") as fh:
        return yaml.safe_load(fh)


def load_governance(repo_root: Path) -> GovernanceBundle:
    pm_dir = repo_root / "pm"
    return GovernanceBundle(
        departments_doc=DepartmentsDoc.model_validate(_load_yaml(pm_dir / "departments.yaml")),
        modules_doc=ModulesDoc.model_validate(_load_yaml(pm_dir / "modules.yaml")),
        plan_doc=PlanDoc.model_validate(_load_yaml(pm_dir / "plan.yaml")),
        risks_doc=RisksDoc.model_validate(_load_yaml(pm_dir / "risks.yaml")),
    )


def _detect_dependency_cycles(modules: list[ModuleSpec]) -> list[str]:
    mod_ids = {m.id for m in modules}
    in_degree: dict[str, int] = {m.id: 0 for m in modules}
    dependents: dict[str, list[str]] = defaultdict(list)
    for mod in modules:
        for dep in mod.depends_on:
            if dep in mod_ids:
                dependents[dep].append(mod.id)
                in_degree[mod.id] += 1

    queue: deque[str] = deque(mid for mid, deg in in_degree.items() if deg == 0)
    visited = 0
    while queue:
        cur = queue.popleft()
        visited += 1
        for nxt in dependents[cur]:
            in_degree[nxt] -= 1
            if in_degree[nxt] == 0:
                queue.append(nxt)

    if visited == len(modules):
        return []
    stuck = sorted(mid for mid, deg in in_degree.items() if deg > 0)
    return [f"Circular module dependency detected involving: {', '.join(stuck)}"]


def compute_impact_map(bundle: GovernanceBundle) -> dict[str, dict[str, list[str]]]:
    modules = bundle.modules_doc.modules
    by_id = {m.id: m for m in modules}
    reverse_deps: dict[str, set[str]] = defaultdict(set)
    for mod in modules:
        for dep in mod.depends_on:
            reverse_deps[dep].add(mod.id)

    impact: dict[str, dict[str, list[str]]] = {}
    for mod in modules:
        upstream: set[str] = set()
        stack = list(mod.depends_on)
        while stack:
            cur = stack.pop()
            if cur in upstream or cur not in by_id:
                continue
            upstream.add(cur)
            stack.extend(by_id[cur].depends_on)

        downstream: set[str] = set()
        dstack = list(reverse_deps[mod.id])
        while dstack:
            cur = dstack.pop()
            if cur in downstream:
                continue
            downstream.add(cur)
            dstack.extend(reverse_deps[cur])

        contracts = [
            c.id
            for c in bundle.modules_doc.contracts
            if c.provider == mod.id or c.consumer == mod.id
        ]
        tasks = [t.id for t in bundle.plan_doc.tasks if mod.id in t.modules]
        impact[mod.id] = {
            "upstream": sorted(upstream),
            "downstream": sorted(downstream),
            "contracts": sorted(contracts),
            "tasks": sorted(tasks),
        }
    return impact


def compute_metrics(bundle: GovernanceBundle) -> tuple[dict[str, Any], dict[str, dict[str, Any]]]:
    tasks = bundle.plan_doc.tasks
    contracts = bundle.modules_doc.contracts

    status_counts = Counter(t.status for t in tasks)
    ga_tasks = [t for t in tasks if t.status != "deferred" and t.milestone != "M3"]
    ga_done = sum(1 for t in ga_tasks if t.status == "done")
    ga_pct = round((ga_done / len(ga_tasks)) * 100) if ga_tasks else 100

    verified_contracts = sum(1 for c in contracts if c.status == "verified")
    align_pct = round((verified_contracts / len(contracts)) * 100) if contracts else 100

    dept_stats: dict[str, dict[str, Any]] = {}
    for dept in bundle.departments_doc.departments:
        d_tasks = [t for t in tasks if t.department == dept.id]
        active = [t for t in d_tasks if t.status != "deferred"]
        done = sum(1 for t in active if t.status == "done")
        in_prog = sum(1 for t in active if t.status == "in_progress")
        blocked = sum(1 for t in active if t.status == "blocked")
        todo = sum(1 for t in active if t.status == "todo")
        pct = round((done / len(active)) * 100) if active else 100
        dept_stats[dept.id] = {
            "total": len(d_tasks),
            "active_total": len(active),
            "done": done,
            "in_progress": in_prog,
            "blocked": blocked,
            "todo": todo,
            "progress_pct": pct,
        }

    metrics = {
        "total_departments": len(bundle.departments_doc.departments),
        "total_modules": len(bundle.modules_doc.modules),
        "total_contracts": len(contracts),
        "verified_contracts": verified_contracts,
        "contract_alignment_pct": align_pct,
        "total_tasks": len(tasks),
        "ga_total": len(ga_tasks),
        "ga_done": ga_done,
        "ga_readiness_pct": ga_pct,
        "status_counts": dict(status_counts),
    }
    return metrics, dept_stats


def validate_governance(repo_root: Path, *, check_paths: bool = True) -> ValidationReport:
    errors: list[str] = []
    warnings: list[str] = []

    try:
        bundle = load_governance(repo_root)
    except Exception as exc:
        return ValidationReport(ok=False, errors=[f"Schema/YAML load error: {exc}"])

    dept_ids = {d.id for d in bundle.departments_doc.departments}
    mod_ids = {m.id for m in bundle.modules_doc.modules}
    contract_ids = {c.id for c in bundle.modules_doc.contracts}
    milestone_ids = {m.id for m in bundle.plan_doc.milestones}

    # Check unique IDs
    for label, seq in (
        ("department", [d.id for d in bundle.departments_doc.departments]),
        ("module", [m.id for m in bundle.modules_doc.modules]),
        ("contract", [c.id for c in bundle.modules_doc.contracts]),
        ("milestone", [m.id for m in bundle.plan_doc.milestones]),
        ("task", [t.id for t in bundle.plan_doc.tasks]),
        ("risk", [r.id for r in bundle.risks_doc.risks]),
    ):
        dupes = [item for item, cnt in Counter(seq).items() if cnt > 1]
        if dupes:
            errors.append(f"Duplicate {label} IDs: {', '.join(dupes)}")

    # Bidirectional department <-> module ownership check
    dept_owned: dict[str, set[str]] = {
        d.id: set(d.owned_modules) for d in bundle.departments_doc.departments
    }
    for dept_id, owned in dept_owned.items():
        for mid in owned:
            if mid not in mod_ids:
                errors.append(f"Department '{dept_id}' owns unknown module '{mid}'")

    for mod in bundle.modules_doc.modules:
        if mod.department not in dept_ids:
            errors.append(f"Module '{mod.id}' references unknown department '{mod.department}'")
        elif mod.id not in dept_owned[mod.department]:
            errors.append(
                f"Ownership mismatch: module '{mod.id}' lists department '{mod.department}' "
                f"but is missing from {mod.department}.owned_modules"
            )
        for dep in mod.depends_on:
            if dep not in mod_ids:
                errors.append(f"Module '{mod.id}' depends on unknown module '{dep}'")
            if dep == mod.id:
                errors.append(f"Module '{mod.id}' cannot depend on itself")

        if check_paths:
            for rel in (*mod.repo_paths, *mod.adrs, *mod.test_paths):
                if not (repo_root / rel).exists():
                    errors.append(f"Module '{mod.id}' references missing path: {rel}")

    errors.extend(_detect_dependency_cycles(bundle.modules_doc.modules))

    for contract in bundle.modules_doc.contracts:
        if contract.provider not in mod_ids:
            errors.append(
                f"Contract '{contract.id}' references unknown provider '{contract.provider}'"
            )
        if contract.consumer not in mod_ids:
            errors.append(
                f"Contract '{contract.id}' references unknown consumer '{contract.consumer}'"
            )
        if check_paths and not (repo_root / contract.verification_test).exists():
            errors.append(
                f"Contract '{contract.id}' verification_test not found: "
                f"{contract.verification_test}"
            )
        if contract.status in {"pending_bench", "at_risk"}:
            warnings.append(
                f"Contract '{contract.id}' ({contract.name}) status is '{contract.status}'"
            )

    for task in bundle.plan_doc.tasks:
        if task.department not in dept_ids:
            errors.append(f"Task '{task.id}' references unknown department '{task.department}'")
        if task.milestone not in milestone_ids:
            errors.append(f"Task '{task.id}' references unknown milestone '{task.milestone}'")
        for mid in task.modules:
            if mid not in mod_ids:
                errors.append(f"Task '{task.id}' references unknown module '{mid}'")
        for cid in task.contracts_impacted:
            if cid not in contract_ids:
                errors.append(f"Task '{task.id}' references unknown contract '{cid}'")
        if task.status == "blocked" and not task.blocker:
            warnings.append(f"Blocked task '{task.id}' has no blocker description")

    for risk in bundle.risks_doc.risks:
        if risk.department not in dept_ids:
            errors.append(f"Risk '{risk.id}' references unknown department '{risk.department}'")
        for mid in risk.modules:
            if mid not in mod_ids:
                errors.append(f"Risk '{risk.id}' references unknown module '{mid}'")

    metrics, _ = compute_metrics(bundle)
    return ValidationReport(ok=not errors, errors=errors, warnings=warnings, metrics=metrics)


def build_artifacts(repo_root: Path) -> dict[str, Path]:
    report = validate_governance(repo_root)
    if not report.ok:
        raise ValueError(
            "Cannot build artifacts with validation errors:\n" + "\n".join(report.errors)
        )

    bundle = load_governance(repo_root)
    metrics, dept_stats = compute_metrics(bundle)
    impact_map = compute_impact_map(bundle)
    timestamp = datetime.now(UTC).strftime("%Y-%m-%d %H:%M UTC")

    payload = {
        "meta": {
            "organization": bundle.departments_doc.organization,
            "north_star": bundle.departments_doc.north_star,
            "active_release_track": bundle.departments_doc.active_release_track,
            "seed_release_track": bundle.departments_doc.seed_release_track,
            "generated_at": timestamp,
        },
        "metrics": metrics,
        "department_stats": dept_stats,
        "impact_map": impact_map,
        "departments": [d.model_dump() for d in bundle.departments_doc.departments],
        "modules": [m.model_dump() for m in bundle.modules_doc.modules],
        "contracts": [c.model_dump() for c in bundle.modules_doc.contracts],
        "milestones": [ms.model_dump() for ms in bundle.plan_doc.milestones],
        "tasks": [t.model_dump() for t in bundle.plan_doc.tasks],
        "risks": [r.model_dump() for r in bundle.risks_doc.risks],
    }

    dash_dir = repo_root / "pm" / "dashboard"
    data_path = dash_dir / "data.json"
    html_path = dash_dir / "index.html"
    template_path = dash_dir / "template.html"

    json_text = json.dumps(payload, indent=2, ensure_ascii=False)
    data_path.write_text(json_text + "\n", encoding="utf-8")

    template = template_path.read_text(encoding="utf-8")
    safe_json = json_text.replace("</script>", "<\\/script>")
    html_path.write_text(template.replace("__PM_DATA_JSON__", safe_json), encoding="utf-8")

    summary_path = repo_root / "docs" / "governance" / "PRESEED-PM-SUMMARY.md"
    summary_path.parent.mkdir(parents=True, exist_ok=True)
    summary_md = _render_preseed_markdown(bundle, metrics, dept_stats, timestamp)
    summary_path.write_text(summary_md, encoding="utf-8")

    return {"data_json": data_path, "dashboard_html": html_path, "preseed_md": summary_path}


def _render_preseed_markdown(
    bundle: GovernanceBundle,
    metrics: dict[str, Any],
    dept_stats: dict[str, dict[str, Any]],
    timestamp: str,
) -> str:
    depts = bundle.departments_doc.departments
    mods = {m.id: m for m in bundle.modules_doc.modules}
    lines: list[str] = [
        "# HIYELX Pre-Seed — Engineering Governance & Project Management Brief",
        "",
        f"> **Auto-generated from `pm/*.yaml`** · Verified `{timestamp}` · "
        f"Track: **{bundle.departments_doc.active_release_track}**",
        "",
        f"**North Star:** *{bundle.departments_doc.north_star}*",
        "",
        "## 1. Executive Snapshot (Slide-Ready KPIs)",
        "",
        "| Governance Metric | Current Value | Verification Mechanism |",
        "|---|---|---|",
        f"| **Pre-Seed GA Readiness (`M0–M2`)** | **{metrics['ga_readiness_pct']}%** "
        f"(`{metrics['ga_done']}/{metrics['ga_total']}` deliverables) | "
        "`pm/plan.yaml` + CI quality gates |",
        f"| **Cross-Module Contract Alignment** | **{metrics['contract_alignment_pct']}%** "
        f"(`{metrics['verified_contracts']}/{metrics['total_contracts']}` verified) | "
        "`pm_tool.py check` (DAG + path + test checks) |",
        f"| **Organizational Coverage** | **{metrics['total_departments']} Departments** / "
        f"**{metrics['total_modules']} Modules** | Bidirectional Git ownership + GitHub labels |",
        f"| **Active Blockers** | **{metrics['status_counts'].get('blocked', 0)} gated items** | "
        "Explicitly gated on energized SO-101 physical bench proof |",
        "",
        "## 2. Department-to-Module Operating Model",
        "",
        "```mermaid",
        "flowchart LR",
    ]
    for dept in depts:
        node = dept.id.replace("-", "_")
        lines.append(f'    {node}["{dept.name}"]')
        for mid in dept.owned_modules:
            mnode = mid.replace("-", "_")
            lines.append(f'    {node} --> {mnode}["{mods[mid].name}"]')
    lines.extend(
        [
            "```",
            "",
            "| Department | Owned Modules | Progress | GitHub Label | Pre-Seed Pitch Focus |",
            "|---|---|---|---|---|",
        ]
    )
    for dept in depts:
        st = dept_stats[dept.id]
        mod_names = ", ".join(mods[mid].name for mid in dept.owned_modules) or "Cross-Cutting"
        lines.append(
            f"| **{dept.name}** | {mod_names} | `{st['progress_pct']}%` "
            f"({st['done']}/{st['active_total']}) | `{dept.github_label}` | "
            f"{dept.preseed_pitch_focus} |"
        )

    lines.extend(
        [
            "",
            "## 3. Cross-Module Compatibility & Contract Matrix",
            "",
            "Every critical boundary across HIYELX Runtime, Studio (Vercel), and Hub is tracked as "
            "an explicit contract with an automated verification test:",
            "",
            "| ID | Contract | Provider -> Consumer | Status | Verification Test |",
            "|---|---|---|---|---|",
        ]
    )
    for ctr in bundle.modules_doc.contracts:
        lines.append(
            f"| `{ctr.id}` | **{ctr.name}** | `{mods[ctr.provider].name}` -> "
            f"`{mods[ctr.consumer].name}` | `{ctr.status}` | `{ctr.verification_test}` |"
        )

    lines.extend(
        [
            "",
            "## 4. Active Pre-Seed GA Critical Path (`P0`)",
            "",
        ]
    )
    open_p0 = [
        t
        for t in bundle.plan_doc.tasks
        if t.priority == "P0" and t.status not in {"done", "deferred"}
    ]
    for task in open_p0:
        sprint_tag = f" ({task.sprint})" if task.sprint else ""
        blocker = f" *(Blocker: {task.blocker})*" if task.blocker else ""
        lines.append(f"- **`{task.id}` [{task.status}]{sprint_tag}** — {task.title}{blocker}")

    lines.extend(
        [
            "",
            "## 5. How to Present This in the Pre-Seed Pitch Deck",
            "",
            "- **Execution Discipline:** We manage robotics complexity with 6 clearly bounded "
            "departments mapped 1:1 to 11 architectural modules and 11 ADRs.",
            "- **Zero Integration Drift:** Cross-module compatibility (HAL v2, Forge 500 Hz, "
            "Shield Arbitration, Vercel Studio <-> Local 127.0.0.1 Host) is enforced by automated "
            "contract tests and a cycle-free dependency checker.",
            "- **Honest Hardware Gating:** Software for `v2.0.0` is complete; tagging GA is "
            "strictly gated on energized physical `SO-101` / `XL430` bench parity and measured "
            "Real-to-Sim RMSE.",
            "- **Lightweight & Scalable Tooling:** Git-native Single Source of Truth (`pm/`) + "
            "GitHub Projects + live Mission Control Dashboard (`pm/dashboard/index.html`) — ready "
            "to scale from founding team to Seed engineering org without process overhead.",
            "",
        ]
    )
    return "\n".join(lines)


def update_task_status(
    repo_root: Path,
    task_id: str,
    *,
    status: TaskStatus,
    blocker: str | None = None,
    clear_blocker: bool = False,
) -> TaskItem:
    plan_path = repo_root / "pm" / "plan.yaml"
    raw = _load_yaml(plan_path)
    doc = PlanDoc.model_validate(raw)
    target: TaskItem | None = None
    for item in doc.tasks:
        if item.id == task_id:
            item.status = status
            if clear_blocker:
                item.blocker = None
            elif blocker is not None:
                item.blocker = blocker
            target = item
            break
    if target is None:
        raise KeyError(f"Task '{task_id}' not found in pm/plan.yaml")

    serialized = doc.model_dump(exclude_none=True)
    plan_path.write_text(
        yaml.safe_dump(serialized, sort_keys=False, allow_unicode=True, width=100),
        encoding="utf-8",
    )
    return target


def add_task(repo_root: Path, task: TaskItem) -> None:
    plan_path = repo_root / "pm" / "plan.yaml"
    doc = PlanDoc.model_validate(_load_yaml(plan_path))
    if any(t.id == task.id for t in doc.tasks):
        raise ValueError(f"Task '{task.id}' already exists")
    doc.tasks.append(task)
    serialized = doc.model_dump(exclude_none=True)
    plan_path.write_text(
        yaml.safe_dump(serialized, sort_keys=False, allow_unicode=True, width=100),
        encoding="utf-8",
    )


def build_github_sync_plan(bundle: GovernanceBundle) -> list[dict[str, str]]:
    labels: list[dict[str, str]] = []
    for dept in bundle.departments_doc.departments:
        labels.append(
            {
                "name": dept.github_label,
                "color": dept.color.lstrip("#"),
                "description": f"Department: {dept.name}",
            }
        )
    for mod in bundle.modules_doc.modules:
        labels.append(
            {
                "name": mod.github_label,
                "color": "1e293b",
                "description": f"Module: {mod.name} ({mod.product})",
            }
        )
    for pri, color, desc in (
        ("priority:P0", "dc2626", "Critical path / release blocker"),
        ("priority:P1", "d97706", "High priority milestone deliverable"),
        ("priority:P2", "64748b", "Planned / Seed backlog"),
    ):
        labels.append({"name": pri, "color": color, "description": desc})
    return labels


def _cmd_check(args: argparse.Namespace) -> int:
    report = validate_governance(default_repo_root())
    if args.json:
        print(report.model_dump_json(indent=2))
    else:
        status = "PASS" if report.ok else "FAIL"
        print(f"HIYELX Governance Check: {status}")
        m = report.metrics
        if m:
            print(
                f"  Departments: {m['total_departments']} | Modules: {m['total_modules']} | "
                f"Contracts: {m['verified_contracts']}/{m['total_contracts']} verified "
                f"({m['contract_alignment_pct']}%) | GA Readiness: {m['ga_readiness_pct']}%"
            )
        for warn in report.warnings:
            print(f"  [WARN] {warn}")
        for err in report.errors:
            print(f"  [ERROR] {err}")
    return 0 if report.ok else 1


def _cmd_summary(_args: argparse.Namespace) -> int:
    root = default_repo_root()
    bundle = load_governance(root)
    metrics, dept_stats = compute_metrics(bundle)
    print(f"HIYELX Mission Control — {bundle.departments_doc.active_release_track}")
    ga_pct = metrics["ga_readiness_pct"]
    ga_done = metrics["ga_done"]
    ga_total = metrics["ga_total"]
    print(
        f"GA Readiness: {ga_pct}% ({ga_done}/{ga_total}) "
        f"| Contract Alignment: {metrics['contract_alignment_pct']}% "
        f"({metrics['verified_contracts']}/{metrics['total_contracts']})"
    )
    print("\nDepartments:")
    for dept in bundle.departments_doc.departments:
        st = dept_stats[dept.id]
        print(
            f"  - {dept.name:<40} {st['progress_pct']:>3}% "
            f"(done={st['done']}, active={st['in_progress']}, todo={st['todo']}, "
            f"blocked={st['blocked']})"
        )
    open_p0 = [
        t
        for t in bundle.plan_doc.tasks
        if t.priority == "P0" and t.status not in {"done", "deferred"}
    ]
    print("\nOpen P0 Focus:")
    for task in open_p0:
        sprint_tag = f" ({task.sprint})" if task.sprint else ""
        extra = f" [BLOCKED: {task.blocker}]" if task.blocker else ""
        print(f"  - {task.id} [{task.status:<11}]{sprint_tag} {task.title}{extra}")
    return 0


def _cmd_impact(args: argparse.Namespace) -> int:
    root = default_repo_root()
    bundle = load_governance(root)
    impact_map = compute_impact_map(bundle)
    mod_id = args.module_id
    if mod_id not in impact_map:
        print(f"Unknown module '{mod_id}'. Available: {', '.join(sorted(impact_map))}")
        return 1
    info = impact_map[mod_id]
    mod = next(m for m in bundle.modules_doc.modules if m.id == mod_id)
    print(f"Impact Analysis for {mod.name} ({mod.id})")
    print(f"  Department:  {mod.department} ({mod.github_label})")
    print(f"  Upstream:    {', '.join(info['upstream']) or 'None'}")
    print(f"  Downstream:  {', '.join(info['downstream']) or 'None'}")
    print(f"  Contracts:   {', '.join(info['contracts']) or 'None'}")
    print(f"  Tasks:       {', '.join(info['tasks']) or 'None'}")
    print("  Tests to run:")
    for test_path in mod.test_paths:
        print(f"    - {test_path}")
    return 0


def _cmd_build(_args: argparse.Namespace) -> int:
    outputs = build_artifacts(default_repo_root())
    print("Built HIYELX Mission Control artifacts:")
    for key, path in outputs.items():
        print(f"  - {key}: {path}")
    return 0


def _cmd_update_task(args: argparse.Namespace) -> int:
    root = default_repo_root()
    updated = update_task_status(
        root,
        args.task_id,
        status=args.status,
        blocker=args.blocker,
        clear_blocker=args.clear_blocker,
    )
    build_artifacts(root)
    print(f"Updated {updated.id} -> {updated.status} and rebuilt dashboard & Pre-Seed summary.")
    return 0


def _cmd_add_task(args: argparse.Namespace) -> int:
    root = default_repo_root()
    task = TaskItem(
        id=args.id,
        title=args.title,
        department=args.department,
        modules=[m.strip() for m in args.modules.split(",") if m.strip()],
        contracts_impacted=[c.strip() for c in args.contracts.split(",") if c.strip()],
        milestone=args.milestone,
        status=args.status,
        priority=args.priority,
        owner=args.owner,
        exit_criteria=args.exit_criteria,
        blocker=args.blocker,
    )
    add_task(root, task)
    report = validate_governance(root)
    if not report.ok:
        for err in report.errors:
            print(f"[ERROR] {err}", file=sys.stderr)
        return 1
    build_artifacts(root)
    print(f"Added {task.id} and rebuilt dashboard & Pre-Seed summary.")
    return 0


def _cmd_github_sync(args: argparse.Namespace) -> int:
    root = default_repo_root()
    bundle = load_governance(root)
    labels = build_github_sync_plan(bundle)
    if not args.apply:
        print(f"[DRY-RUN] Would sync {len(labels)} GitHub labels to ulasusakli/hiyelx:")
        for lbl in labels:
            print(
                f"  gh label create {lbl['name']!r} --color {lbl['color']} "
                f"--description {lbl['description']!r} --force"
            )
        print("\nRun with --apply to push these labels via `gh` CLI.")
        return 0

    for lbl in labels:
        subprocess.run(
            [
                "gh",
                "label",
                "create",
                lbl["name"],
                "--color",
                lbl["color"],
                "--description",
                lbl["description"],
                "--force",
            ],
            cwd=root,
            check=True,
        )
    print(f"Synced {len(labels)} department/module/priority labels to GitHub.")
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="pm_tool.py",
        description="HIYELX Mission Control — Department & Cross-Module Governance CLI",
    )
    sub = parser.add_subparsers(dest="command", required=True)

    p_check = sub.add_parser("check", help="Validate YAML schemas, paths, DAG, and contracts")
    p_check.add_argument("--json", action="store_true", help="Emit JSON report")
    p_check.set_defaults(func=_cmd_check)

    p_sum = sub.add_parser("summary", help="Print executive summary by department")
    p_sum.set_defaults(func=_cmd_summary)

    p_imp = sub.add_parser("impact", help="Show cross-module blast radius for a module")
    p_imp.add_argument("module_id", help="Module ID (e.g. mod-bridge, mod-studio)")
    p_imp.set_defaults(func=_cmd_impact)

    p_build = sub.add_parser("build", help="Generate interactive dashboard & Pre-Seed brief")
    p_build.set_defaults(func=_cmd_build)

    status_choices = ["todo", "in_progress", "blocked", "done", "deferred"]
    p_upd = sub.add_parser("update-task", help="Update a task status and rebuild artifacts")
    p_upd.add_argument("task_id", help="Task ID (e.g. HX-302)")
    p_upd.add_argument("--status", required=True, choices=status_choices)
    p_upd.add_argument("--blocker", default=None, help="Set blocker reason")
    p_upd.add_argument("--clear-blocker", action="store_true", help="Clear blocker reason")
    p_upd.set_defaults(func=_cmd_update_task)

    p_add = sub.add_parser("add-task", help="Add a new tracked task and rebuild artifacts")
    p_add.add_argument("--id", required=True)
    p_add.add_argument("--title", required=True)
    p_add.add_argument("--department", required=True)
    p_add.add_argument("--modules", default="", help="Comma-separated module IDs")
    p_add.add_argument("--contracts", default="", help="Comma-separated contract IDs")
    p_add.add_argument("--milestone", default="M2")
    p_add.add_argument("--status", default="todo", choices=status_choices)
    p_add.add_argument("--priority", default="P1", choices=["P0", "P1", "P2"])
    p_add.add_argument("--owner", default="@ulasusakli")
    p_add.add_argument("--exit-criteria", required=True)
    p_add.add_argument("--blocker", default=None)
    p_add.set_defaults(func=_cmd_add_task)

    p_gh = sub.add_parser("github-sync", help="Sync department & module labels with GitHub")
    p_gh.add_argument("--apply", action="store_true", help="Actually apply labels via gh CLI")
    p_gh.set_defaults(func=_cmd_github_sync)

    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    return int(args.func(args))


if __name__ == "__main__":
    raise SystemExit(main())
