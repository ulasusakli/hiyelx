"""Explicitly opted-in energized physical bench validation for LeRobot SO-101 (STS3215).

Skipped unconditionally unless invoked with ``pytest -m hardware`` AND explicit
operator consent + secured workspace + hardware power cutoff env vars are supplied.
"""

from __future__ import annotations

import asyncio
import json
import os
from math import pi, sin
from pathlib import Path

import pytest

from hiyelx.acceptance import (
    PHYSICAL_OPERATION_CONSENT,
    BenchSafetyConsent,
    run_so101_bench_parity,
)
from hiyelx.design.hub_twins import SO101_V2_FEETECH_BUS_IDS, write_lerobot_so101_twin
from hiyelx.drivers.feetech import FeetechSyncBusTransport

pytestmark = pytest.mark.hardware


def _require_so101_bench_opt_in(pytestconfig: pytest.Config) -> tuple[str, int, BenchSafetyConsent]:
    marker_expression = pytestconfig.getoption("markexpr")
    if marker_expression != "hardware":
        pytest.skip("physical SO-101 bench test requires explicit '-m hardware' selection")
    consent_val = os.environ.get("HIYELX_PHYSICAL_OPERATION_CONSENT")
    if consent_val != PHYSICAL_OPERATION_CONSENT:
        pytest.skip("set HIYELX_PHYSICAL_OPERATION_CONSENT to exact consent phrase")
    if os.environ.get("HIYELX_HARDWARE_SECURED_NO_LOAD") != "1":
        pytest.skip("confirm HIYELX_HARDWARE_SECURED_NO_LOAD=1 with accessible hardware cutoff")
    port = os.environ.get("HIYELX_SO101_PORT", "").strip()
    if not port:
        pytest.skip("set HIYELX_SO101_PORT (e.g. /dev/ttyACM0) for energized SO-101 bench")
    baudrate = int(os.environ.get("HIYELX_SO101_BAUDRATE", "1000000"))
    consent = BenchSafetyConsent(
        physical_operation_consent=consent_val,
        secured_workspace_confirmed=True,
        hardware_cutoff_accessible=True,
        max_joint_step_rad=0.15,
    )
    return (port, baudrate, consent)


@pytest.mark.asyncio
async def test_physical_so101_pulse_forge_hardware_parity(
    pytestconfig: pytest.Config,
    tmp_path: Path,
) -> None:
    """Execute bounded 50 Hz trajectory across Pulse -> Forge -> Physical SO-101 STS3215."""
    port, baudrate, consent = _require_so101_bench_opt_in(pytestconfig)
    design = write_lerobot_so101_twin(tmp_path / "so101")

    bus = FeetechSyncBusTransport(port=port, baudrate=baudrate)
    await bus.open()
    try:
        initial = await bus.sync_read_states(tuple(SO101_V2_FEETECH_BUS_IDS.values()))
    finally:
        await bus.close()

    base_pose = {
        name: initial[bid].angular_position_radians
        for name, bid in SO101_V2_FEETECH_BUS_IDS.items()
    }
    # Gentle ±0.08 rad sinusoidal micro-deflection around current physical pose
    frames: list[dict[str, float]] = []
    for i in range(25):
        delta = 0.08 * sin(2.0 * pi * (i / 24.0))
        frames.append(
            {
                name: base_pose[name] + (delta if name == "shoulder_pan" else 0.0)
                for name in SO101_V2_FEETECH_BUS_IDS
            }
        )

    report = await run_so101_bench_parity(
        design,
        FeetechSyncBusTransport(port=port, baudrate=baudrate),
        frames,
        consent=consent,
        dt_s=0.02,
        max_rmse_deg=5.0,
        pace_realtime=True,
    )
    assert report.torque_disabled_on_exit is True
    assert report.hardware_completed is True
    assert report.hil_comparison is not None

    evidence_out = os.environ.get("HIYELX_BENCH_EVIDENCE_OUT", "").strip()
    if evidence_out:
        out_path = Path(evidence_out)
        payload = json.dumps(report.to_dict(), indent=2, sort_keys=True) + "\n"

        def _write_evidence() -> None:
            out_path.parent.mkdir(parents=True, exist_ok=True)
            out_path.write_text(payload, encoding="utf-8")

        await asyncio.to_thread(_write_evidence)
