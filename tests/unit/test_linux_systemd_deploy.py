"""Tests for Faz 3.3 Linux SSH / ``systemd`` deployer with preflight & automatic rollback."""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from hiyelx import cli
from hiyelx.deploy import (
    DeployError,
    FakeSshTransport,
    LinuxSystemdDeployer,
    SystemdDeployConfig,
    render_systemd_unit,
)

_MINIMAL_V2_YAML = """
schema_version: "2"
backend: "sim"
physics_engine: "kinematic"
robot:
  id: "bench-bot"
  name: "Bench Bot"
components:
  - id: "joint_1"
    category: "actuator"
    model: "sim.servo"
    settings: {}
"""


def test_systemd_config_validation_rejects_injection_and_renders_hardened_unit(
    tmp_path: Path,
) -> None:
    cfg_file = tmp_path / "hiyelx.yaml"
    cfg_file.write_text(_MINIMAL_V2_YAML, encoding="utf-8")

    with pytest.raises(DeployError, match="invalid SSH host"):
        SystemdDeployConfig(host="10.0.0.1; rm -rf /", config_path=cfg_file)
    with pytest.raises(DeployError, match="invalid POSIX username"):
        SystemdDeployConfig(host="nuc.local", user="root;id", config_path=cfg_file)
    with pytest.raises(DeployError, match="invalid SSH port"):
        SystemdDeployConfig(host="nuc.local", port=70000, config_path=cfg_file)
    with pytest.raises(DeployError, match="remote_dir"):
        SystemdDeployConfig(host="nuc.local", remote_dir="/opt/../etc", config_path=cfg_file)

    cfg = SystemdDeployConfig(
        host="nuc-cell-04.local",
        user="hiyelx",
        service_name="hiyelx-so101",
        remote_dir="/opt/hiyelx",
        config_path=cfg_file,
    )
    unit = render_systemd_unit(cfg, release_id="20261227T000000Z-abc12345")
    assert "KillSignal=SIGINT" in unit
    assert "NoNewPrivileges=yes" in unit
    assert "PrivateTmp=yes" in unit
    assert "ProtectSystem=strict" in unit
    assert "Environment=HIYELX_RUNTIME_STATE_DIR=/opt/hiyelx/state" in unit
    assert (
        "ExecStart=/opt/hiyelx/.venv/bin/hiyelx runtime start /opt/hiyelx/current/hiyelx.yaml"
        in unit
    )


def test_linux_systemd_deployer_preflight_stage_healthcheck_and_auto_rollback(
    tmp_path: Path,
) -> None:
    cfg_v1 = tmp_path / "hiyelx-v1.yaml"
    cfg_v1.write_text(_MINIMAL_V2_YAML, encoding="utf-8")
    cfg_v2 = tmp_path / "hiyelx-v2.yaml"
    cfg_v2.write_text(_MINIMAL_V2_YAML.replace("Bench Bot", "Bench Bot v2"), encoding="utf-8")
    bad_cfg = tmp_path / "broken.yaml"
    bad_cfg.write_text("schema_version: '99'\n", encoding="utf-8")

    fake_ssh = FakeSshTransport()
    deployer = LinuxSystemdDeployer(transport=fake_ssh)

    # 1. Invalid local config fails closed BEFORE any SSH command is issued
    bad_report = deployer.deploy(SystemdDeployConfig(host="nuc.local", config_path=bad_cfg))
    assert bad_report.succeeded is False
    assert fake_ssh.commands_seen == []

    # 2. First clean deployment succeeds end-to-end
    rep1 = deployer.deploy(
        SystemdDeployConfig(host="nuc.local", config_path=cfg_v1, service_name="hiyelx-so101"),
        release_id="rel-v1",
    )
    assert rep1.succeeded is True
    assert rep1.rolled_back is False
    assert fake_ssh.current_release == "/opt/hiyelx/releases/rel-v1"
    assert fake_ssh.service_active is True
    assert "/opt/hiyelx/releases/rel-v1/hiyelx.yaml" in fake_ssh.files
    assert "/opt/hiyelx/releases/rel-v1/hiyelx-so101.service" in fake_ssh.files

    # 3. Checksum mismatch fails closed BEFORE mutating current symlink
    fake_ssh.fail_stage = "checksum"
    rep_chk = deployer.deploy(
        SystemdDeployConfig(host="nuc.local", config_path=cfg_v2, service_name="hiyelx-so101"),
        release_id="rel-bad-sha",
    )
    assert rep_chk.succeeded is False
    assert fake_ssh.current_release == "/opt/hiyelx/releases/rel-v1"

    # 4. Healthcheck failure triggers automatic rollback to rel-v1!
    fake_ssh.fail_stage = "healthcheck"
    rep2 = deployer.deploy(
        SystemdDeployConfig(
            host="nuc.local",
            config_path=cfg_v2,
            service_name="hiyelx-so101",
            auto_rollback=True,
        ),
        release_id="rel-v2",
    )
    assert rep2.succeeded is False
    assert rep2.rolled_back is True
    assert rep2.previous_release == "/opt/hiyelx/releases/rel-v1"
    assert fake_ssh.current_release == "/opt/hiyelx/releases/rel-v1"
    assert fake_ssh.service_active is True

    # 5. Clean second deploy + explicit standalone rollback
    fake_ssh.fail_stage = None
    rep3 = deployer.deploy(
        SystemdDeployConfig(host="nuc.local", config_path=cfg_v2, service_name="hiyelx-so101"),
        release_id="rel-v3",
    )
    assert rep3.succeeded is True
    assert fake_ssh.current_release == "/opt/hiyelx/releases/rel-v3"

    rb_report = deployer.rollback(
        SystemdDeployConfig(host="nuc.local", service_name="hiyelx-so101")
    )
    assert rb_report.succeeded is True
    assert rb_report.rolled_back is True
    assert fake_ssh.current_release == "/opt/hiyelx/releases/rel-v1"


def test_cli_deploy_systemd_dry_run_json(
    tmp_path: Path,
    capsys: pytest.CaptureFixture[str],
) -> None:
    cfg_file = tmp_path / "hiyelx.yaml"
    cfg_file.write_text(_MINIMAL_V2_YAML, encoding="utf-8")

    code = cli.main(
        [
            "deploy",
            "systemd",
            str(cfg_file),
            "--host",
            "nuc-cell-04.local",
            "--service-name",
            "hiyelx-so101",
            "--dry-run",
            "--json",
        ]
    )
    assert code == cli.SUCCESS
    payload = json.loads(capsys.readouterr().out)
    assert payload["succeeded"] is True
    assert payload["dry_run"] is True
    assert payload["service_name"] == "hiyelx-so101"
    assert "KillSignal=SIGINT" in payload["systemd_unit"]
