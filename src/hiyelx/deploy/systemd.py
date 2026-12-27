"""Local-first Linux SSH / ``systemd`` deployer with preflight checks and atomic rollback.

Validates HIYELX configurations locally before opening SSH, stages versioned releases with
SHA-256 verification, switches the ``current`` symlink atomically, installs a hardened
``systemd`` unit using ``KillSignal=SIGINT`` (deterministic reverse-DAG ``safe_stop()``),
and automatically rolls back to the previous release if activation or health checks fail.
"""

from __future__ import annotations

import hashlib
import re
import shlex
import subprocess
import tempfile
from dataclasses import dataclass, field
from datetime import UTC, datetime
from math import isfinite
from pathlib import Path
from typing import Literal, Protocol

from hiyelx.config.errors import ConfigurationError
from hiyelx.config.loader import load_config
from hiyelx.config.v2.loader import load_robot_config
from hiyelx.config.v3.loader import load_machine_config_v3

_HOST_RE = re.compile(r"^[a-zA-Z0-9][a-zA-Z0-9._-]{0,252}$")
_USER_RE = re.compile(r"^[a-z_][a-z0-9_-]{0,31}$")
_SERVICE_RE = re.compile(r"^[a-zA-Z0-9][a-zA-Z0-9_.@-]{0,127}$")
_SAFE_POSIX_PATH_RE = re.compile(r"^/[a-zA-Z0-9._/-]+$")

DeployStepStatus = Literal["passed", "failed", "skipped", "dry_run"]


class DeployError(Exception):
    """Base error for Linux SSH / systemd deployment validation and execution."""


@dataclass(frozen=True, slots=True)
class SystemdDeployConfig:
    """Validated target specification for Linux SSH / ``systemd`` deployment."""

    host: str
    config_path: Path | None = None
    user: str = "hiyelx"
    port: int = 22
    service_name: str = "hiyelx-runtime"
    remote_dir: str = "/opt/hiyelx"
    ssh_identity_file: Path | None = None
    hiyelx_bin: str = "/opt/hiyelx/.venv/bin/hiyelx"
    health_timeout_s: float = 15.0
    auto_rollback: bool = True
    dry_run: bool = False
    use_sudo: bool = True

    def __post_init__(self) -> None:
        if not _HOST_RE.match(self.host):
            raise DeployError(f"invalid SSH host {self.host!r}")
        if not _USER_RE.match(self.user):
            raise DeployError(f"invalid POSIX username {self.user!r}")
        if isinstance(self.port, bool) or not 1 <= self.port <= 65535:
            raise DeployError(f"invalid SSH port {self.port!r}")
        if not _SERVICE_RE.match(self.service_name):
            raise DeployError(f"invalid systemd service_name {self.service_name!r}")
        if not _SAFE_POSIX_PATH_RE.match(self.remote_dir) or ".." in self.remote_dir.split("/"):
            raise DeployError(
                f"remote_dir must be a clean absolute POSIX path: {self.remote_dir!r}"
            )
        if not _SAFE_POSIX_PATH_RE.match(self.hiyelx_bin) or ".." in self.hiyelx_bin.split("/"):
            raise DeployError(
                f"hiyelx_bin must be a clean absolute POSIX path: {self.hiyelx_bin!r}"
            )
        if not isfinite(self.health_timeout_s) or self.health_timeout_s <= 0.0:
            raise DeployError("health_timeout_s must be positive and finite")

    @property
    def host_spec(self) -> str:
        return f"{self.user}@{self.host}"


@dataclass(frozen=True, slots=True)
class SshCommandResult:
    """Captured output of one remote SSH or SCP command."""

    returncode: int
    stdout: str = ""
    stderr: str = ""


class SshDeployTransport(Protocol):
    """Narrow blocking SSH/SCP seam isolating subprocess I/O for deterministic CI testing."""

    def run_remote(
        self,
        host_spec: str,
        command: str,
        *,
        port: int,
        identity_file: Path | None,
        timeout_s: float,
    ) -> SshCommandResult: ...

    def copy_file(
        self,
        local_path: Path,
        host_spec: str,
        remote_path: str,
        *,
        port: int,
        identity_file: Path | None,
        timeout_s: float,
    ) -> SshCommandResult: ...


class SubprocessSshTransport:
    """OpenSSH ``ssh`` / ``scp`` transport invoking executables with ``shell=False``."""

    def run_remote(
        self,
        host_spec: str,
        command: str,
        *,
        port: int,
        identity_file: Path | None,
        timeout_s: float,
    ) -> SshCommandResult:
        argv = [
            "ssh",
            "-o",
            "BatchMode=yes",
            "-o",
            "ConnectTimeout=10",
            "-p",
            str(port),
        ]
        if identity_file is not None:
            argv.extend(["-i", str(identity_file)])
        argv.extend([host_spec, command])
        try:
            completed = subprocess.run(
                argv,
                capture_output=True,
                text=True,
                timeout=timeout_s,
                check=False,
            )
        except (OSError, subprocess.TimeoutExpired) as exc:
            return SshCommandResult(1, "", f"ssh execution failed: {exc}")
        return SshCommandResult(completed.returncode, completed.stdout, completed.stderr)

    def copy_file(
        self,
        local_path: Path,
        host_spec: str,
        remote_path: str,
        *,
        port: int,
        identity_file: Path | None,
        timeout_s: float,
    ) -> SshCommandResult:
        argv = [
            "scp",
            "-o",
            "BatchMode=yes",
            "-o",
            "ConnectTimeout=10",
            "-P",
            str(port),
        ]
        if identity_file is not None:
            argv.extend(["-i", str(identity_file)])
        argv.extend([str(local_path), f"{host_spec}:{remote_path}"])
        try:
            completed = subprocess.run(
                argv,
                capture_output=True,
                text=True,
                timeout=timeout_s,
                check=False,
            )
        except (OSError, subprocess.TimeoutExpired) as exc:
            return SshCommandResult(1, "", f"scp execution failed: {exc}")
        return SshCommandResult(completed.returncode, completed.stdout, completed.stderr)


@dataclass(frozen=True, slots=True)
class DeployStepRecord:
    """Auditable record of one deployment stage."""

    stage: str
    status: DeployStepStatus
    detail: str

    def to_dict(self) -> dict[str, object]:
        return {"detail": self.detail, "stage": self.stage, "status": self.status}


@dataclass(frozen=True, slots=True)
class DeployExecutionReport:
    """Structured result emitted by ``LinuxSystemdDeployer.deploy()`` and ``rollback()``."""

    succeeded: bool
    host: str
    service_name: str
    release_id: str | None
    config_sha256: str | None
    previous_release: str | None
    rolled_back: bool
    dry_run: bool
    systemd_unit: str
    steps: tuple[DeployStepRecord, ...]
    error: str | None = None

    def to_dict(self) -> dict[str, object]:
        return {
            "config_sha256": self.config_sha256,
            "dry_run": self.dry_run,
            "error": self.error,
            "host": self.host,
            "previous_release": self.previous_release,
            "release_id": self.release_id,
            "rolled_back": self.rolled_back,
            "service_name": self.service_name,
            "steps": [step.to_dict() for step in self.steps],
            "succeeded": self.succeeded,
            "systemd_unit": self.systemd_unit,
        }


def render_systemd_unit(
    config: SystemdDeployConfig,
    *,
    release_id: str,
    config_filename: str = "hiyelx.yaml",
) -> str:
    """Render a hardened Linux ``systemd`` unit with graceful SIGINT ``safe_stop()``."""
    base = config.remote_dir.rstrip("/")
    current_cfg = f"{base}/current/{config_filename}"
    state_dir = f"{base}/state"
    return (
        "[Unit]\n"
        f"Description=HIYELX Runtime ({config.service_name} · release {release_id})\n"
        "After=network-online.target\n"
        "Wants=network-online.target\n"
        "\n"
        "[Service]\n"
        "Type=simple\n"
        f"User={config.user}\n"
        f"WorkingDirectory={base}/current\n"
        f"Environment=HIYELX_RUNTIME_STATE_DIR={state_dir}\n"
        f"ExecStart={config.hiyelx_bin} runtime start {current_cfg}\n"
        "KillSignal=SIGINT\n"
        "TimeoutStopSec=15\n"
        "Restart=on-failure\n"
        "RestartSec=2\n"
        "NoNewPrivileges=yes\n"
        "PrivateTmp=yes\n"
        "ProtectSystem=strict\n"
        f"ReadWritePaths={state_dir}\n"
        "\n"
        "[Install]\n"
        "WantedBy=multi-user.target\n"
    )


def _validate_local_config(path: Path) -> str:
    """Validate v3, v2, or v1 HIYELX config locally; return detected schema version."""
    if not path.is_file():
        raise DeployError(f"config file does not exist: {path}")
    try:
        load_machine_config_v3(path)
        return "3"
    except ConfigurationError:
        pass
    try:
        load_robot_config(path)
        return "2"
    except ConfigurationError:
        pass
    try:
        load_config(path)
        return "1"
    except ConfigurationError:
        pass
    raise DeployError(f"configuration failed HIYELX v1/v2/v3 validation: {path}")


class LinuxSystemdDeployer:
    """Orchestrate preflighted SSH / ``systemd`` deployment and atomic rollback."""

    def __init__(self, transport: SshDeployTransport | None = None) -> None:
        self._transport: SshDeployTransport = transport or SubprocessSshTransport()

    def deploy(
        self,
        config: SystemdDeployConfig,
        *,
        release_id: str | None = None,
    ) -> DeployExecutionReport:
        """Validate locally, preflight Linux target, stage, activate, healthcheck, or rollback."""
        steps: list[DeployStepRecord] = []
        if config.config_path is None:
            raise DeployError("config_path is required for deploy()")

        # 1. Local config & SHA-256 preflight (fail closed before opening SSH)
        try:
            schema = _validate_local_config(config.config_path)
            raw_bytes = config.config_path.read_bytes()
            sha256_hex = hashlib.sha256(raw_bytes).hexdigest()
        except DeployError as exc:
            steps.append(DeployStepRecord("local_validate", "failed", str(exc)))
            return DeployExecutionReport(
                succeeded=False,
                host=config.host,
                service_name=config.service_name,
                release_id=None,
                config_sha256=None,
                previous_release=None,
                rolled_back=False,
                dry_run=config.dry_run,
                systemd_unit="",
                steps=tuple(steps),
                error=str(exc),
            )

        resolved_release = release_id or (
            f"{datetime.now(UTC).strftime('%Y%m%dT%H%M%SZ')}-{sha256_hex[:8]}"
        )
        unit_text = render_systemd_unit(config, release_id=resolved_release)
        steps.append(
            DeployStepRecord(
                "local_validate",
                "passed",
                f"schema=v{schema} sha256={sha256_hex[:12]}",
            )
        )

        if config.dry_run:
            for stage in (
                "remote_preflight",
                "stage_release",
                "verify_checksum",
                "activate_systemd",
                "healthcheck",
            ):
                steps.append(DeployStepRecord(stage, "dry_run", "skipped in dry-run mode"))
            return DeployExecutionReport(
                succeeded=True,
                host=config.host,
                service_name=config.service_name,
                release_id=resolved_release,
                config_sha256=sha256_hex,
                previous_release=None,
                rolled_back=False,
                dry_run=True,
                systemd_unit=unit_text,
                steps=tuple(steps),
            )

        base = config.remote_dir.rstrip("/")
        rel_dir = f"{base}/releases/{resolved_release}"
        sudo_prefix = "sudo " if config.use_sudo else ""

        # 2. Remote Linux & systemd preflight + read previous release pointer
        preflight_cmd = (
            "uname -s && command -v systemctl >/dev/null "
            f"&& test -x {shlex.quote(config.hiyelx_bin)} "
            f"&& mkdir -p {shlex.quote(base + '/releases')} {shlex.quote(base + '/state')} "
            f"&& (readlink -f {shlex.quote(base + '/current')} 2>/dev/null || true)"
        )
        pre_res = self._run(config, preflight_cmd)
        if pre_res.returncode != 0 or "Linux" not in pre_res.stdout:
            msg = pre_res.stderr.strip() or f"remote preflight failed: {pre_res.stdout.strip()}"
            steps.append(DeployStepRecord("remote_preflight", "failed", msg))
            return self._fail_report(
                config, resolved_release, sha256_hex, None, False, unit_text, steps, msg
            )

        out_lines = [ln.strip() for ln in pre_res.stdout.splitlines() if ln.strip()]
        previous_release = (
            out_lines[-1]
            if len(out_lines) >= 2 and out_lines[-1].startswith("/")
            else None
        )
        steps.append(
            DeployStepRecord(
                "remote_preflight",
                "passed",
                f"os=Linux previous={previous_release or 'none'}",
            )
        )

        # 3. Stage versioned release directory and upload config + systemd unit
        mk_res = self._run(config, f"mkdir -p {shlex.quote(rel_dir)}")
        if mk_res.returncode != 0:
            msg = mk_res.stderr.strip() or "failed to create remote release directory"
            steps.append(DeployStepRecord("stage_release", "failed", msg))
            return self._fail_report(
                config, resolved_release, sha256_hex, previous_release, False, unit_text, steps, msg
            )

        cfg_copy = self._copy(config, config.config_path, f"{rel_dir}/hiyelx.yaml")
        if cfg_copy.returncode != 0:
            msg = cfg_copy.stderr.strip() or "failed to copy hiyelx.yaml to remote host"
            steps.append(DeployStepRecord("stage_release", "failed", msg))
            return self._fail_report(
                config, resolved_release, sha256_hex, previous_release, False, unit_text, steps, msg
            )

        with tempfile.TemporaryDirectory(prefix="hiyelx-unit-") as tmp_dir:
            local_unit = Path(tmp_dir) / f"{config.service_name}.service"
            local_unit.write_text(unit_text, encoding="utf-8")
            unit_copy = self._copy(config, local_unit, f"{rel_dir}/{config.service_name}.service")
        if unit_copy.returncode != 0:
            msg = unit_copy.stderr.strip() or "failed to copy systemd unit to remote host"
            steps.append(DeployStepRecord("stage_release", "failed", msg))
            return self._fail_report(
                config, resolved_release, sha256_hex, previous_release, False, unit_text, steps, msg
            )
        steps.append(DeployStepRecord("stage_release", "passed", f"staged at {rel_dir}"))

        # 4. Verify remote SHA-256 matches local config digest
        sha_res = self._run(config, f"sha256sum {shlex.quote(rel_dir + '/hiyelx.yaml')}")
        remote_hash = sha_res.stdout.strip().split()[0] if sha_res.stdout.strip() else ""
        if sha_res.returncode != 0 or remote_hash != sha256_hex:
            msg = f"remote checksum mismatch (expected={sha256_hex[:12]}, got={remote_hash[:12]})"
            steps.append(DeployStepRecord("verify_checksum", "failed", msg))
            return self._fail_report(
                config, resolved_release, sha256_hex, previous_release, False, unit_text, steps, msg
            )
        steps.append(DeployStepRecord("verify_checksum", "passed", f"sha256={remote_hash[:12]}"))

        # 5. Atomic symlink switch, unit installation, and systemd restart
        prev_save = (
            f"ln -sfn {shlex.quote(previous_release)} {shlex.quote(base + '/previous')} && "
            if previous_release is not None
            else ""
        )
        unit_dst = f"/etc/systemd/system/{config.service_name}.service"
        activate_cmd = (
            f"{prev_save}"
            f"ln -sfn {shlex.quote(rel_dir)} {shlex.quote(base + '/current')} && "
            f"{sudo_prefix}cp {shlex.quote(rel_dir + '/' + config.service_name + '.service')} "
            f"{shlex.quote(unit_dst)} && "
            f"{sudo_prefix}systemctl daemon-reload && "
            f"{sudo_prefix}systemctl enable {shlex.quote(config.service_name)} && "
            f"{sudo_prefix}systemctl restart {shlex.quote(config.service_name)}"
        )
        act_res = self._run(config, activate_cmd)
        if act_res.returncode != 0:
            msg = act_res.stderr.strip() or "systemd activation failed"
            steps.append(DeployStepRecord("activate_systemd", "failed", msg))
            rolled_back = self._attempt_auto_rollback(config, previous_release, steps)
            return self._fail_report(
                config,
                resolved_release,
                sha256_hex,
                previous_release,
                rolled_back,
                unit_text,
                steps,
                msg,
            )
        steps.append(
            DeployStepRecord("activate_systemd", "passed", f"restarted {config.service_name}")
        )

        # 6. Post-deploy healthcheck
        health_cmd = (
            f"{sudo_prefix}systemctl is-active {shlex.quote(config.service_name)} && "
            f"{shlex.quote(config.hiyelx_bin)} validate-config "
            f"{shlex.quote(base + '/current/hiyelx.yaml')}"
        )
        health_res = self._run(config, health_cmd)
        if health_res.returncode != 0 or "active" not in health_res.stdout:
            msg = health_res.stderr.strip() or f"healthcheck failed: {health_res.stdout.strip()}"
            steps.append(DeployStepRecord("healthcheck", "failed", msg))
            rolled_back = self._attempt_auto_rollback(config, previous_release, steps)
            return self._fail_report(
                config,
                resolved_release,
                sha256_hex,
                previous_release,
                rolled_back,
                unit_text,
                steps,
                msg,
            )

        steps.append(DeployStepRecord("healthcheck", "passed", "service=active config=valid"))
        return DeployExecutionReport(
            succeeded=True,
            host=config.host,
            service_name=config.service_name,
            release_id=resolved_release,
            config_sha256=sha256_hex,
            previous_release=previous_release,
            rolled_back=False,
            dry_run=False,
            systemd_unit=unit_text,
            steps=tuple(steps),
        )

    def rollback(self, config: SystemdDeployConfig) -> DeployExecutionReport:
        """Restore ``<remote_dir>/previous`` as ``current`` and restart ``systemd``."""
        base = config.remote_dir.rstrip("/")
        sudo_prefix = "sudo " if config.use_sudo else ""
        steps: list[DeployStepRecord] = []

        probe_prev = self._run(config, f"readlink -f {shlex.quote(base + '/previous')}")
        prev_target = probe_prev.stdout.strip()
        if probe_prev.returncode != 0 or not prev_target.startswith("/"):
            msg = "no previous release symlink found on remote host"
            steps.append(DeployStepRecord("rollback", "failed", msg))
            return DeployExecutionReport(
                succeeded=False,
                host=config.host,
                service_name=config.service_name,
                release_id=None,
                config_sha256=None,
                previous_release=None,
                rolled_back=False,
                dry_run=False,
                systemd_unit="",
                steps=tuple(steps),
                error=msg,
            )

        unit_dst = f"/etc/systemd/system/{config.service_name}.service"
        rb_cmd = (
            f"ln -sfn {shlex.quote(prev_target)} {shlex.quote(base + '/current')} && "
            f"{sudo_prefix}cp {shlex.quote(prev_target + '/' + config.service_name + '.service')} "
            f"{shlex.quote(unit_dst)} && "
            f"{sudo_prefix}systemctl daemon-reload && "
            f"{sudo_prefix}systemctl restart {shlex.quote(config.service_name)} && "
            f"{sudo_prefix}systemctl is-active {shlex.quote(config.service_name)}"
        )
        rb_res = self._run(config, rb_cmd)
        if rb_res.returncode != 0:
            msg = rb_res.stderr.strip() or "rollback restart failed"
            steps.append(DeployStepRecord("rollback", "failed", msg))
            return DeployExecutionReport(
                succeeded=False,
                host=config.host,
                service_name=config.service_name,
                release_id=Path(prev_target).name,
                config_sha256=None,
                previous_release=prev_target,
                rolled_back=False,
                dry_run=False,
                systemd_unit="",
                steps=tuple(steps),
                error=msg,
            )

        steps.append(DeployStepRecord("rollback", "passed", f"restored {prev_target}"))
        return DeployExecutionReport(
            succeeded=True,
            host=config.host,
            service_name=config.service_name,
            release_id=Path(prev_target).name,
            config_sha256=None,
            previous_release=prev_target,
            rolled_back=True,
            dry_run=False,
            systemd_unit="",
            steps=tuple(steps),
        )

    def _attempt_auto_rollback(
        self,
        config: SystemdDeployConfig,
        previous_release: str | None,
        steps: list[DeployStepRecord],
    ) -> bool:
        if not config.auto_rollback or previous_release is None:
            steps.append(
                DeployStepRecord(
                    "rollback",
                    "skipped",
                    "auto_rollback disabled or no previous release",
                )
            )
            return False
        rb_report = self.rollback(config)
        steps.extend(rb_report.steps)
        return rb_report.rolled_back

    def _run(self, config: SystemdDeployConfig, command: str) -> SshCommandResult:
        return self._transport.run_remote(
            config.host_spec,
            command,
            port=config.port,
            identity_file=config.ssh_identity_file,
            timeout_s=config.health_timeout_s,
        )

    def _copy(
        self,
        config: SystemdDeployConfig,
        local_path: Path,
        remote_path: str,
    ) -> SshCommandResult:
        return self._transport.copy_file(
            local_path,
            config.host_spec,
            remote_path,
            port=config.port,
            identity_file=config.ssh_identity_file,
            timeout_s=config.health_timeout_s,
        )

    @staticmethod
    def _fail_report(
        config: SystemdDeployConfig,
        release_id: str,
        sha256_hex: str,
        previous_release: str | None,
        rolled_back: bool,
        unit_text: str,
        steps: list[DeployStepRecord],
        error: str,
    ) -> DeployExecutionReport:
        return DeployExecutionReport(
            succeeded=False,
            host=config.host,
            service_name=config.service_name,
            release_id=release_id,
            config_sha256=sha256_hex,
            previous_release=previous_release,
            rolled_back=rolled_back,
            dry_run=False,
            systemd_unit=unit_text,
            steps=tuple(steps),
            error=error,
        )


def _empty_files_map() -> dict[str, bytes]:
    return {}


def _empty_str_list() -> list[str]:
    return []


@dataclass
class FakeSshTransport:
    """Stateful in-memory Linux host simulator for deterministic SSH/systemd CI tests."""

    files: dict[str, bytes] = field(default_factory=_empty_files_map)
    current_release: str | None = None
    previous_release: str | None = None
    service_active: bool = False
    commands_seen: list[str] = field(default_factory=_empty_str_list)
    fail_stage: Literal["preflight", "upload", "checksum", "activate", "healthcheck"] | None = None

    def copy_file(
        self,
        local_path: Path,
        host_spec: str,
        remote_path: str,
        *,
        port: int,
        identity_file: Path | None,
        timeout_s: float,
    ) -> SshCommandResult:
        _ = (host_spec, port, identity_file, timeout_s)
        if self.fail_stage == "upload":
            return SshCommandResult(1, "", "simulated scp upload error")
        self.files[remote_path] = local_path.read_bytes()
        return SshCommandResult(0, "", "")

    def run_remote(
        self,
        host_spec: str,
        command: str,
        *,
        port: int,
        identity_file: Path | None,
        timeout_s: float,
    ) -> SshCommandResult:
        _ = (host_spec, port, identity_file, timeout_s)
        self.commands_seen.append(command)

        if command.startswith("uname -s"):
            if self.fail_stage == "preflight":
                return SshCommandResult(1, "", "systemctl not found")
            lines = ["Linux"]
            if self.current_release is not None:
                lines.append(self.current_release)
            return SshCommandResult(0, "\n".join(lines) + "\n", "")

        if command.startswith("mkdir -p"):
            return SshCommandResult(0, "", "")

        if command.startswith("sha256sum "):
            if self.fail_stage == "checksum":
                return SshCommandResult(0, "deadbeef0000  /tmp/hiyelx.yaml\n", "")
            path_arg = shlex.split(command)[1]
            data = self.files.get(path_arg, b"")
            digest = hashlib.sha256(data).hexdigest()
            return SshCommandResult(0, f"{digest}  {path_arg}\n", "")

        if command.startswith("readlink -f"):
            if self.previous_release is None:
                return SshCommandResult(1, "", "no previous symlink")
            return SshCommandResult(0, f"{self.previous_release}\n", "")

        if "systemctl restart" in command and "systemctl enable" in command:
            # Activation step
            ln_matches = re.findall(r"ln -sfn (\S+) (\S+)", command)
            for target, link in ln_matches:
                if link.endswith("/previous"):
                    self.previous_release = target
                elif link.endswith("/current"):
                    self.current_release = target
            if self.fail_stage == "activate":
                self.service_active = False
                return SshCommandResult(1, "", "simulated systemd restart failure")
            self.service_active = True
            return SshCommandResult(0, "", "")

        if "systemctl is-active" in command and "validate-config" in command:
            if self.fail_stage == "healthcheck":
                self.service_active = False
                return SshCommandResult(3, "failed\n", "service exited")
            return SshCommandResult(0, "active\nconfiguration=valid\n", "")

        if "systemctl restart" in command and "systemctl is-active" in command:
            # Rollback command
            ln_matches = re.findall(r"ln -sfn (\S+) (\S+)", command)
            for target, link in ln_matches:
                if link.endswith("/current"):
                    self.current_release = target
            self.service_active = True
            return SshCommandResult(0, "active\n", "")

        return SshCommandResult(0, "", "")
