"""Unit tests for ``hiyelx probe`` local diagnostics and ``scripts/bundle_studio_web.py``."""

from __future__ import annotations

import json
from collections.abc import Sequence
from pathlib import Path

import pytest

from hiyelx import cli
from hiyelx.probe import probe_system, render_probe_text
from hiyelx.studio.launcher import StudioWebBundleResolution
from scripts import bundle_studio_web


def _fake_spec_for(installed: frozenset[str]):
    def _find_spec(module_name: str) -> object | None:
        return object() if module_name in installed else None

    return _find_spec


def _fake_versions(mapping: dict[str, str]):
    def _version(dist: str) -> str | None:
        return mapping.get(dist)

    return _version


def test_probe_detects_cuda_gpu_forge_and_bundled_studio(tmp_path: Path) -> None:
    bundle_dir = tmp_path / "web_dist"
    bundle_dir.mkdir()

    def fake_which(cmd: str) -> str | None:
        return "/usr/bin/nvidia-smi" if cmd == "nvidia-smi" else None

    def fake_cmd(args: Sequence[str], _timeout: float) -> tuple[int, str]:
        assert args[0] == "/usr/bin/nvidia-smi"
        return (0, "NVIDIA GeForce RTX 4090, 560.35.03\n")

    report = probe_system(
        find_spec_fn=_fake_spec_for(
            frozenset({"mujoco", "dynamixel_sdk", "onnxruntime", "serial", "cv2"})
        ),
        version_fn=_fake_versions(
            {
                "mujoco": "3.2.7",
                "dynamixel-sdk": "4.1.0",
                "onnxruntime": "1.20.0",
                "pyserial": "3.5",
                "opencv-python-headless": "4.10.0.84",
            }
        ),
        which_fn=fake_which,
        run_cmd_fn=fake_cmd,
        studio_resolver=lambda: StudioWebBundleResolution(mode="bundled_wheel", root=bundle_dir),
        platform_name="linux",
        machine_arch="x86_64",
        cpu_count=16,
        python_version="3.12.8",
    )

    assert report.gpu.backend == "cuda"
    assert report.gpu.available is True
    assert report.gpu.device_name == "NVIDIA GeForce RTX 4090"
    assert report.gpu.driver_or_runtime == "driver 560.35.03"
    assert report.ready_for_forge is True
    assert report.ready_for_studio_web is True
    assert report.studio_web.mode == "bundled_wheel"

    payload = report.to_dict()
    assert payload["ready_for_forge"] is True
    assert payload["ready_for_studio_web"] is True
    assert payload["cpu_count"] == 16

    rendered = render_probe_text(report)
    assert "gpu=cuda available=yes device=NVIDIA GeForce RTX 4090" in rendered
    assert "studio_web=bundled_wheel full_console=yes" in rendered
    assert "kernel.hiyelx-forge=available version=3.2.7" in rendered
    assert "extra.feetech=available version=3.5" in rendered
    assert "extra.dynamixel=available version=4.1.0" in rendered
    assert "extra.camera=available version=4.10.0.84" in rendered
    assert "extra.imu=available version=3.5" in rendered
    assert "extra.onnx=available version=1.20.0" in rendered


def test_probe_detects_apple_silicon_metal_and_missing_extras() -> None:
    report = probe_system(
        find_spec_fn=_fake_spec_for(frozenset()),
        version_fn=_fake_versions({}),
        which_fn=lambda _cmd: None,
        run_cmd_fn=lambda _args, _timeout: (1, ""),
        studio_resolver=lambda: StudioWebBundleResolution(mode="embedded_fallback", root=None),
        platform_name="darwin",
        machine_arch="arm64",
        cpu_count=10,
        python_version="3.12.7",
    )

    assert report.gpu.backend == "metal"
    assert report.gpu.available is True
    assert report.gpu.device_name == "Apple Silicon (Metal)"
    assert report.ready_for_forge is False
    assert report.ready_for_studio_web is False
    rendered = render_probe_text(report)
    assert "kernel.hiyelx-pulse=available" in rendered
    assert "kernel.hiyelx-forge=missing install='hiyelx[mujoco]'" in rendered
    assert "extra.feetech=missing install='hiyelx[feetech]'" in rendered
    assert "extra.dynamixel=missing install='hiyelx[dynamixel]'" in rendered
    assert "extra.camera=missing install='hiyelx[camera]'" in rendered
    assert "extra.imu=missing install='hiyelx[imu]'" in rendered
    assert "studio_web=embedded_fallback full_console=no" in rendered


def test_probe_falls_back_cleanly_when_gpu_command_fails_or_is_rocm() -> None:
    def failing_cuda_which(cmd: str) -> str | None:
        return "/usr/bin/nvidia-smi" if cmd == "nvidia-smi" else None

    cpu_fallback = probe_system(
        find_spec_fn=_fake_spec_for(frozenset()),
        version_fn=_fake_versions({}),
        which_fn=failing_cuda_which,
        run_cmd_fn=lambda _args, _timeout: (1, ""),
        studio_resolver=lambda: StudioWebBundleResolution(mode="embedded_fallback", root=None),
        platform_name="linux",
        machine_arch="x86_64",
        cpu_count=8,
        python_version="3.12.8",
    )
    assert cpu_fallback.gpu.backend == "cpu"
    assert cpu_fallback.gpu.available is False

    rocm_report = probe_system(
        find_spec_fn=_fake_spec_for(frozenset()),
        version_fn=_fake_versions({}),
        which_fn=lambda cmd: "/opt/rocm/bin/rocm-smi" if cmd == "rocm-smi" else None,
        run_cmd_fn=lambda _args, _timeout: (0, "GPU[0] : Card series: Radeon RX 7900 XTX\n"),
        studio_resolver=lambda: StudioWebBundleResolution(mode="embedded_fallback", root=None),
        platform_name="linux",
        machine_arch="x86_64",
        cpu_count=8,
        python_version="3.12.8",
    )
    assert rocm_report.gpu.backend == "rocm"
    assert rocm_report.gpu.available is True
    assert rocm_report.gpu.device_name == "Radeon RX 7900 XTX"


def test_cli_probe_text_and_json(capsys: pytest.CaptureFixture[str]) -> None:
    assert cli.main(["probe"]) == cli.SUCCESS
    text_out = capsys.readouterr().out
    assert "hiyelx=" in text_out
    assert "kernel.hiyelx-pulse=available" in text_out

    assert cli.main(["probe", "--json"]) == cli.SUCCESS
    json_out = capsys.readouterr().out
    parsed = json.loads(json_out)
    assert "hiyelx_version" in parsed
    assert "gpu" in parsed
    assert "kernels" in parsed
    assert "studio_web" in parsed
    assert any(k["name"] == "hiyelx-pulse" and k["available"] is True for k in parsed["kernels"])


def test_bundle_studio_web_copies_rejects_symlinks_and_cleans(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    src_dist = tmp_path / "dist"
    assets_dir = src_dist / "assets"
    assets_dir.mkdir(parents=True)
    (src_dist / "index.html").write_text("<!doctype html><html></html>", encoding="utf-8")
    (assets_dir / "app.js").write_text("console.log('ok');", encoding="utf-8")

    target_dir = tmp_path / "web_dist"
    monkeypatch.setattr(bundle_studio_web, "SOURCE_DIST_DIR", src_dist)
    monkeypatch.setattr(bundle_studio_web, "TARGET_WEB_DIST_DIR", target_dir)

    assert bundle_studio_web.main([]) == 0
    assert (target_dir / "index.html").is_file()
    assert (target_dir / "assets" / "app.js").is_file()

    # Clean removes staged bundle
    assert bundle_studio_web.main(["--clean"]) == 0
    assert not target_dir.exists()

    # Fail closed if a symlink is placed inside source dist
    outside = tmp_path / "outside.txt"
    outside.write_text("secret", encoding="utf-8")
    (src_dist / "leak.txt").symlink_to(outside)
    assert bundle_studio_web.main([]) == 1
    assert not (target_dir / "leak.txt").exists()
