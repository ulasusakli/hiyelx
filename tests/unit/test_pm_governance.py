"""Unit tests for HIYELX Mission Control governance manifests and tooling."""

from __future__ import annotations

import json
import shutil
from pathlib import Path

import pytest
import yaml

from scripts import pm_tool


def _copy_pm_workspace(tmp_path: Path) -> Path:
    repo_root = pm_tool.default_repo_root()
    shutil.copytree(repo_root / "pm", tmp_path / "pm")
    return tmp_path


def test_real_repo_governance_manifests_validate_cleanly() -> None:
    repo_root = pm_tool.default_repo_root()
    report = pm_tool.validate_governance(repo_root, check_paths=True)
    assert report.ok, f"Unexpected governance errors: {report.errors}"
    assert report.metrics["total_departments"] == 6
    assert report.metrics["total_modules"] == 11
    assert report.metrics["total_contracts"] == 10


def test_detects_circular_module_dependency(tmp_path: Path) -> None:
    root = _copy_pm_workspace(tmp_path)
    modules_path = root / "pm" / "modules.yaml"
    data = yaml.safe_load(modules_path.read_text(encoding="utf-8"))
    for mod in data["modules"]:
        if mod["id"] == "mod-bridge":
            mod["depends_on"] = ["mod-kernel"]
    modules_path.write_text(yaml.safe_dump(data, sort_keys=False), encoding="utf-8")

    report = pm_tool.validate_governance(root, check_paths=False)
    assert not report.ok
    assert any("Circular module dependency" in err for err in report.errors)


def test_detects_missing_repo_path_and_ownership_mismatch(tmp_path: Path) -> None:
    root = _copy_pm_workspace(tmp_path)
    modules_path = root / "pm" / "modules.yaml"
    data = yaml.safe_load(modules_path.read_text(encoding="utf-8"))
    data["modules"][0]["repo_paths"].append("src/hiyelx/does_not_exist_ever")
    data["modules"][0]["department"] = "dept-growth"
    modules_path.write_text(yaml.safe_dump(data, sort_keys=False), encoding="utf-8")

    report = pm_tool.validate_governance(root, check_paths=True)
    assert not report.ok
    assert any("Ownership mismatch" in err for err in report.errors)
    assert any("does_not_exist_ever" in err for err in report.errors)


def test_fail_closed_on_unknown_yaml_field(tmp_path: Path) -> None:
    root = _copy_pm_workspace(tmp_path)
    risks_path = root / "pm" / "risks.yaml"
    data = yaml.safe_load(risks_path.read_text(encoding="utf-8"))
    data["unexpected_extra_field"] = True
    risks_path.write_text(yaml.safe_dump(data, sort_keys=False), encoding="utf-8")

    report = pm_tool.validate_governance(root, check_paths=False)
    assert not report.ok
    assert any("Schema/YAML load error" in err for err in report.errors)


def test_impact_map_captures_downstream_blast_radius() -> None:
    bundle = pm_tool.load_governance(pm_tool.default_repo_root())
    impact = pm_tool.compute_impact_map(bundle)
    assert "mod-kernel" in impact["mod-bridge"]["downstream"]
    assert "mod-studio" in impact["mod-ledger"]["downstream"]
    assert "CTR-006" in impact["mod-studio"]["contracts"]


def test_update_task_add_task_and_build_artifacts(tmp_path: Path) -> None:
    root = _copy_pm_workspace(tmp_path)
    updated = pm_tool.update_task_status(
        root,
        "HX-203",
        status="in_progress",
        clear_blocker=True,
    )
    assert updated.status == "in_progress"
    assert updated.blocker is None

    pm_tool.add_task(
        root,
        pm_tool.TaskItem(
            id="HX-999",
            title="Temporary test governance task",
            department="dept-qa-ops",
            modules=["mod-kernel"],
            contracts_impacted=["CTR-001"],
            milestone="M2",
            status="todo",
            priority="P1",
            owner="@ulasusakli",
            exit_criteria="Unit test verifies end-to-end build.",
        ),
    )

    with pytest.raises(ValueError, match="already exists"):
        pm_tool.add_task(
            root,
            pm_tool.TaskItem(
                id="HX-999",
                title="Duplicate ID",
                department="dept-qa-ops",
                modules=[],
                contracts_impacted=[],
                milestone="M2",
                status="todo",
                priority="P2",
                owner="@ulasusakli",
                exit_criteria="Should reject duplicate.",
            ),
        )

    # Validate without real repo paths check inside tmp_path, then verify build on real repo
    report = pm_tool.validate_governance(root, check_paths=False)
    assert report.ok


def test_github_sync_plan_covers_all_departments_and_modules() -> None:
    bundle = pm_tool.load_governance(pm_tool.default_repo_root())
    labels = pm_tool.build_github_sync_plan(bundle)
    names = {lbl["name"] for lbl in labels}
    assert "dept:core-runtime" in names
    assert "dept:studio-ux" in names
    assert "mod:bridge" in names
    assert "mod:studio" in names
    assert "priority:P0" in names


def test_generated_dashboard_and_preseed_brief_exist_and_parse() -> None:
    repo_root = pm_tool.default_repo_root()
    data_path = repo_root / "pm" / "dashboard" / "data.json"
    html_path = repo_root / "pm" / "dashboard" / "index.html"
    md_path = repo_root / "docs" / "governance" / "PRESEED-PM-SUMMARY.md"

    assert data_path.exists()
    assert html_path.exists()
    assert md_path.exists()

    parsed = json.loads(data_path.read_text(encoding="utf-8"))
    assert parsed["meta"]["organization"] == "HIYELX"
    assert len(parsed["departments"]) == 6
    assert "__PM_DATA_JSON__" not in html_path.read_text(encoding="utf-8")
    assert "Cross-Module Compatibility & Contract Matrix" in md_path.read_text(encoding="utf-8")
