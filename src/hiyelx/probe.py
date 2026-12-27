"""Local environment, compute/GPU, simulation kernel, and Studio probe (`hiyelx probe`).

Strictly read-only and local-first: inspects optional Python extras lazily via
``importlib.util.find_spec`` / metadata without importing vendor SDKs into the core
process or opening any hardware ports.
"""

from __future__ import annotations

import importlib.metadata
import importlib.util
import os
import platform
import shutil
import subprocess
import sys
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from typing import Literal

from hiyelx import __version__
from hiyelx.studio.launcher import StudioWebBundleResolution, resolve_web_app_bundle

GpuBackendKind = Literal["cuda", "rocm", "metal", "cpu"]

FindSpecFn = Callable[[str], object | None]
PackageVersionFn = Callable[[str], str | None]
WhichFn = Callable[[str], str | None]
CommandProbeFn = Callable[[Sequence[str], float], tuple[int, str]]
StudioResolverFn = Callable[[], StudioWebBundleResolution]

_GPU_CMD_TIMEOUT_SECONDS = 2.0


@dataclass(frozen=True, slots=True)
class GpuProbeInfo:
    """Detected local GPU acceleration readiness for rendering and future GPU backends."""

    backend: GpuBackendKind
    available: bool
    device_name: str | None = None
    driver_or_runtime: str | None = None

    def to_dict(self) -> dict[str, object]:
        return {
            "available": self.available,
            "backend": self.backend,
            "device_name": self.device_name,
            "driver_or_runtime": self.driver_or_runtime,
        }


@dataclass(frozen=True, slots=True)
class CapabilityProbeEntry:
    """Availability status of one optional simulation kernel or HAL extra."""

    name: str
    available: bool
    version: str | None = None
    extra: str | None = None
    detail: str = ""

    def to_dict(self) -> dict[str, object]:
        return {
            "available": self.available,
            "detail": self.detail,
            "extra": self.extra,
            "name": self.name,
            "version": self.version,
        }


@dataclass(frozen=True, slots=True)
class StudioWebProbeInfo:
    """Availability and source mode of the bundled or local HIYELX Studio web console."""

    mode: str
    full_console_available: bool
    bundle_path: str | None = None

    def to_dict(self) -> dict[str, object]:
        return {
            "bundle_path": self.bundle_path,
            "full_console_available": self.full_console_available,
            "mode": self.mode,
        }


@dataclass(frozen=True, slots=True)
class SystemProbeReport:
    """Structured local diagnostics returned by ``hiyelx probe``."""

    hiyelx_version: str
    python_version: str
    platform: str
    machine: str
    cpu_count: int
    gpu: GpuProbeInfo
    kernels: tuple[CapabilityProbeEntry, ...]
    hardware_extras: tuple[CapabilityProbeEntry, ...]
    studio_web: StudioWebProbeInfo

    @property
    def ready_for_forge(self) -> bool:
        return any(entry.name == "hiyelx-forge" and entry.available for entry in self.kernels)

    @property
    def ready_for_studio_web(self) -> bool:
        return self.studio_web.full_console_available

    def to_dict(self) -> dict[str, object]:
        return {
            "cpu_count": self.cpu_count,
            "gpu": self.gpu.to_dict(),
            "hardware_extras": [entry.to_dict() for entry in self.hardware_extras],
            "hiyelx_version": self.hiyelx_version,
            "kernels": [entry.to_dict() for entry in self.kernels],
            "machine": self.machine,
            "platform": self.platform,
            "python_version": self.python_version,
            "ready_for_forge": self.ready_for_forge,
            "ready_for_studio_web": self.ready_for_studio_web,
            "studio_web": self.studio_web.to_dict(),
        }


def _default_package_version(distribution: str) -> str | None:
    try:
        return importlib.metadata.version(distribution)
    except importlib.metadata.PackageNotFoundError:
        return None


def _default_run_probe_command(args: Sequence[str], timeout_s: float) -> tuple[int, str]:
    try:
        completed = subprocess.run(
            tuple(args),
            capture_output=True,
            text=True,
            timeout=timeout_s,
            check=False,
        )
    except (OSError, subprocess.TimeoutExpired):
        return (1, "")
    return (completed.returncode, completed.stdout.strip())


def _probe_gpu(
    *,
    platform_name: str,
    machine_arch: str,
    which_fn: WhichFn,
    run_cmd_fn: CommandProbeFn,
) -> GpuProbeInfo:
    nvidia_smi = which_fn("nvidia-smi")
    if nvidia_smi is not None:
        code, output = run_cmd_fn(
            (
                nvidia_smi,
                "--query-gpu=name,driver_version",
                "--format=csv,noheader",
            ),
            _GPU_CMD_TIMEOUT_SECONDS,
        )
        if code == 0 and output:
            first_line = output.splitlines()[0].strip()
            parts = [segment.strip() for segment in first_line.split(",")]
            device_name = parts[0] if parts and parts[0] else "NVIDIA GPU"
            driver = f"driver {parts[1]}" if len(parts) > 1 and parts[1] else "CUDA"
            return GpuProbeInfo(
                backend="cuda",
                available=True,
                device_name=device_name,
                driver_or_runtime=driver,
            )

    rocm_smi = which_fn("rocm-smi")
    if rocm_smi is not None:
        code, output = run_cmd_fn((rocm_smi, "--showproductname"), _GPU_CMD_TIMEOUT_SECONDS)
        if code == 0:
            device_name = "AMD ROCm GPU"
            for line in output.splitlines():
                if "Card series" in line or "Card model" in line:
                    _, _, rhs = line.rpartition(":")
                    cleaned = rhs.strip()
                    if cleaned:
                        device_name = cleaned
                        break
            return GpuProbeInfo(
                backend="rocm",
                available=True,
                device_name=device_name,
                driver_or_runtime="ROCm",
            )

    if platform_name == "darwin" and machine_arch.lower() in {"arm64", "aarch64"}:
        return GpuProbeInfo(
            backend="metal",
            available=True,
            device_name="Apple Silicon (Metal)",
            driver_or_runtime="Metal",
        )

    return GpuProbeInfo(
        backend="cpu",
        available=False,
        device_name=None,
        driver_or_runtime="CPU only",
    )


def _probe_optional_module(
    *,
    name: str,
    module_name: str,
    distribution_name: str,
    extra: str,
    detail: str,
    find_spec_fn: FindSpecFn,
    version_fn: PackageVersionFn,
) -> CapabilityProbeEntry:
    available = find_spec_fn(module_name) is not None
    version = version_fn(distribution_name) if available else None
    return CapabilityProbeEntry(
        name=name,
        available=available,
        version=version,
        extra=extra,
        detail=detail,
    )


def probe_system(
    *,
    find_spec_fn: FindSpecFn = importlib.util.find_spec,
    version_fn: PackageVersionFn = _default_package_version,
    which_fn: WhichFn = shutil.which,
    run_cmd_fn: CommandProbeFn = _default_run_probe_command,
    studio_resolver: StudioResolverFn = resolve_web_app_bundle,
    platform_name: str | None = None,
    machine_arch: str | None = None,
    cpu_count: int | None = None,
    python_version: str | None = None,
) -> SystemProbeReport:
    """Collect a local-first diagnostic snapshot of HIYELX capabilities."""
    active_platform = sys.platform if platform_name is None else platform_name
    active_machine = platform.machine() if machine_arch is None else machine_arch
    active_cpus = (os.cpu_count() or 1) if cpu_count is None else max(1, cpu_count)
    active_python = platform.python_version() if python_version is None else python_version

    gpu = _probe_gpu(
        platform_name=active_platform,
        machine_arch=active_machine,
        which_fn=which_fn,
        run_cmd_fn=run_cmd_fn,
    )

    kernels = (
        CapabilityProbeEntry(
            name="hiyelx-pulse",
            available=True,
            version=__version__,
            extra=None,
            detail="Built-in 50 Hz deterministic kinematic twin",
        ),
        _probe_optional_module(
            name="hiyelx-forge",
            module_name="mujoco",
            distribution_name="mujoco",
            extra="hiyelx[mujoco]",
            detail="500 Hz rigid-body contact physics & DR CI",
            find_spec_fn=find_spec_fn,
            version_fn=version_fn,
        ),
        _probe_optional_module(
            name="kinematics-pinocchio",
            module_name="pinocchio",
            distribution_name="pin",
            extra="hiyelx[kinematics]",
            detail="Pinocchio / Pink / SciPy advanced solvers",
            find_spec_fn=find_spec_fn,
            version_fn=version_fn,
        ),
        _probe_optional_module(
            name="pybullet",
            module_name="pybullet",
            distribution_name="pybullet",
            extra="hiyelx[pybullet]",
            detail="Optional PyBullet physics adapter",
            find_spec_fn=find_spec_fn,
            version_fn=version_fn,
        ),
    )

    hardware_extras = (
        _probe_optional_module(
            name="feetech",
            module_name="serial",
            distribution_name="pyserial",
            extra="hiyelx[feetech]",
            detail="Feetech STS3215 half-duplex UART driver (pyserial)",
            find_spec_fn=find_spec_fn,
            version_fn=version_fn,
        ),
        _probe_optional_module(
            name="dynamixel",
            module_name="dynamixel_sdk",
            distribution_name="dynamixel-sdk",
            extra="hiyelx[dynamixel]",
            detail="ROBOTIS DYNAMIXEL Protocol 2.0 TTL driver",
            find_spec_fn=find_spec_fn,
            version_fn=version_fn,
        ),
        _probe_optional_module(
            name="camera",
            module_name="cv2",
            distribution_name="opencv-python-headless",
            extra="hiyelx[camera]",
            detail="USB / V4L2 OpenCV camera HAL driver",
            find_spec_fn=find_spec_fn,
            version_fn=version_fn,
        ),
        _probe_optional_module(
            name="imu",
            module_name="serial",
            distribution_name="pyserial",
            extra="hiyelx[imu]",
            detail="Serial CSV/JSON IMU HAL driver (pyserial)",
            find_spec_fn=find_spec_fn,
            version_fn=version_fn,
        ),
        _probe_optional_module(
            name="onnx",
            module_name="onnxruntime",
            distribution_name="onnxruntime",
            extra="hiyelx[onnx]",
            detail="Local ONNX policy inference adapter (HIYELX Cortex)",
            find_spec_fn=find_spec_fn,
            version_fn=version_fn,
        ),
    )

    resolution = studio_resolver()
    studio_web = StudioWebProbeInfo(
        mode=resolution.mode,
        full_console_available=resolution.root is not None,
        bundle_path=str(resolution.root) if resolution.root is not None else None,
    )

    return SystemProbeReport(
        hiyelx_version=__version__,
        python_version=active_python,
        platform=active_platform,
        machine=active_machine,
        cpu_count=active_cpus,
        gpu=gpu,
        kernels=kernels,
        hardware_extras=hardware_extras,
        studio_web=studio_web,
    )


def render_probe_text(report: SystemProbeReport) -> str:
    """Render a concise, stable human-readable summary for ``hiyelx probe``."""
    lines = [
        f"hiyelx={report.hiyelx_version}",
        f"python={report.python_version}",
        f"platform={report.platform} ({report.machine}, cpus={report.cpu_count})",
        (
            f"gpu={report.gpu.backend} available={'yes' if report.gpu.available else 'no'}"
            + (f" device={report.gpu.device_name}" if report.gpu.device_name else "")
            + (f" runtime={report.gpu.driver_or_runtime}" if report.gpu.driver_or_runtime else "")
        ),
        (
            f"studio_web={report.studio_web.mode} "
            f"full_console={'yes' if report.studio_web.full_console_available else 'no'}"
        ),
    ]
    for entry in report.kernels:
        state = "available" if entry.available else "missing"
        ver = f" version={entry.version}" if entry.version else ""
        hint = f" install='{entry.extra}'" if (not entry.available and entry.extra) else ""
        lines.append(f"kernel.{entry.name}={state}{ver}{hint}")
    for entry in report.hardware_extras:
        state = "available" if entry.available else "missing"
        ver = f" version={entry.version}" if entry.version else ""
        hint = f" install='{entry.extra}'" if (not entry.available and entry.extra) else ""
        lines.append(f"extra.{entry.name}={state}{ver}{hint}")
    return "\n".join(lines)
