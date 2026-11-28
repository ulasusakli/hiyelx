"""Unit tests for HIYELX Multi-Part schema v3, Fragment compiler, and deploy CLI."""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from hiyelx.cli import main
from hiyelx.config.errors import ConfigurationValidationError, UnsupportedSchemaVersionError
from hiyelx.config.v2 import ComponentDefinition
from hiyelx.config.v3 import (
    FragmentDocument,
    ZeroTouchProvisioningSpec,
    compile_part_to_robot_config,
    load_machine_config_v3,
    load_machine_config_v3_from_str,
)
from hiyelx.core.types import ComponentCategory
from hiyelx.resources import ResourceIdentity

VALID_V3_YAML = """
schema_version: "3"
backend: "sim"
physics_engine: "mujoco"

topology:
  workspace: "hiyelx-robotics"
  location_path: ["bursa-factory", "line-1", "cell-a"]
  machine_id: "apex-cell-04"
  machine_name: "HIYELX Apex 6-DOF Assembly Cell #04"

deployment:
  rollout_tag: "stable"
  maintenance_window:
    timezone: "Europe/Istanbul"
    weekdays: ["sat", "sun"]
    start_time: "02:00"
    duration_minutes: 120
  require_preflight_pass: true
  auto_rollback_on_safe_stop: true

parts:
  - id: "main-controller"
    role: "main"
    host: "nuc-cell-04.local"
    runtime:
      tick_rate_hz: 50.0
      heartbeat_timeout_ms: 500
      log_level: "INFO"
      history_retention_days: 14
    fragments:
      - ref: "hiyelx-robotics/apex-6dof-arm"
        tag: "stable"
        prefix: "arm"
        variables:
          can_interface: "can0"
          max_torque: 2.5
        overrides:
          arm_end_gripper:
            max_force_n: 32.0
    components:
      - id: "cell_safety_imu"
        category: "spatial"
        model: "sim.imu"
        depends_on: []
        settings:
          sample_rate_hz: 100.0
    services:
      - id: "motion_service"
        type: "hiyelx.motion.v1"
        settings:
          default_profile: "toppra"
          seed: 42
    modules:
      - id: "mod_sim_presets"
        source: "builtin"
        package: "hiyelx.presets.sim"
        version: "1.0.0"
    triggers:
      - id: "trig_torque_guard"
        event: "sensor_threshold"
        source_component: "cell_safety_imu"
        metric: "torque_ratio"
        operator: "gt"
        threshold: 0.92
        action: "safe_stop"
        cooldown_seconds: 2.0
    jobs:
      - id: "job_nightly_calib"
        schedule_type: "cron"
        cron: "0 2 * * *"
        task_kind: "calibration"
        target: "applications/calibrate.yaml"
        timeout_seconds: 120.0
        require_preflight_pass: true

  - id: "vision-edge-rpi"
    role: "sub_part"
    parent_part: "main-controller"
    host: "rpi-wrist-04.local"
    components:
      - id: "wrist_rgb_cam"
        category: "vision"
        model: "mock.camera"
        depends_on: []
        settings:
          width: 1280
          height: 720
          fps: 30

  - id: "overhead-cell-cam"
    role: "remote_part"
    remote_machine: "bursa-factory/line-1/overhead-vision-hub"
    access_mode: "read_only"
    prefix: "ceiling"
"""


def test_load_v3_machine_and_compile_fragments() -> None:
    machine = load_machine_config_v3_from_str(VALID_V3_YAML)
    assert machine.topology.workspace == "hiyelx-robotics"
    assert machine.topology.location_path == ("bursa-factory", "line-1", "cell-a")
    assert len(machine.parts) == 3
    assert machine.get_part().id == "main-controller"

    fragment = FragmentDocument(
        ref="hiyelx-robotics/apex-6dof-arm",
        revision="rev-4",
        components=(
            ComponentDefinition(
                id=ResourceIdentity("base_yaw"),
                category=ComponentCategory.ACTUATOR,
                model="sim.servo",
                settings={"bus": "${can_interface}", "max_torque_nm": "${max_torque}"},
                depends_on=(),
            ),
            ComponentDefinition(
                id=ResourceIdentity("end_gripper"),
                category=ComponentCategory.ACTUATOR,
                model="sim.gripper",
                settings={"max_force_n": 40.0},
                depends_on=(ResourceIdentity("base_yaw"),),
            ),
        ),
    )

    compiled = compile_part_to_robot_config(
        machine,
        part_id="main-controller",
        fragment_registry={fragment.ref: fragment},
    )
    assert compiled.schema_version == "2"
    assert compiled.physics_engine == "mujoco"
    by_id = {c.id.value: c for c in compiled.components}
    assert set(by_id.keys()) == {"arm_base_yaw", "arm_end_gripper", "cell_safety_imu"}
    assert by_id["arm_base_yaw"].settings["bus"] == "can0"
    assert by_id["arm_base_yaw"].settings["max_torque_nm"] == 2.5
    assert by_id["arm_end_gripper"].settings["max_force_n"] == 32.0
    assert by_id["arm_end_gripper"].depends_on == (ResourceIdentity("arm_base_yaw"),)


def test_v3_rejects_invalid_location_depth_and_missing_main_part() -> None:
    too_deep = VALID_V3_YAML.replace(
        '["bursa-factory", "line-1", "cell-a"]',
        '["turkey", "bursa-factory", "line-1", "cell-a"]',
    )
    with pytest.raises(ConfigurationValidationError):
        load_machine_config_v3_from_str(too_deep)

    wrong_version = VALID_V3_YAML.replace('schema_version: "3"', 'schema_version: "99"')
    with pytest.raises(UnsupportedSchemaVersionError):
        load_machine_config_v3_from_str(wrong_version)

    remote_compile_machine = load_machine_config_v3_from_str(VALID_V3_YAML)
    with pytest.raises(ValueError, match="remote_part"):
        compile_part_to_robot_config(remote_compile_machine, part_id="overhead-cell-cam")


def test_v3_validates_trigger_and_job_failure_paths() -> None:
    bad_cron = VALID_V3_YAML.replace('cron: "0 2 * * *"', 'cron: "not-a-cron"')
    with pytest.raises(ConfigurationValidationError):
        load_machine_config_v3_from_str(bad_cron)

    bad_trigger = VALID_V3_YAML.replace("threshold: 0.92", "threshold: null")
    with pytest.raises(ConfigurationValidationError):
        load_machine_config_v3_from_str(bad_trigger)


def test_v3_cli_validate_deploy_plan_and_provision_defaults(
    tmp_path: Path,
    capsys: pytest.CaptureFixture[str],
) -> None:
    cfg_path = tmp_path / "machine-v3.yaml"
    cfg_path.write_text(VALID_V3_YAML, encoding="utf-8")

    # Confirm loader from disk
    loaded = load_machine_config_v3(cfg_path)
    assert loaded.topology.machine_id == "apex-cell-04"

    # CLI validate-config supports v3
    assert main(["validate-config", str(cfg_path)]) == 0
    assert "configuration=valid" in capsys.readouterr().out

    # CLI deploy plan --json
    assert main(["deploy", "plan", str(cfg_path), "--json"]) == 0
    plan_json = json.loads(capsys.readouterr().out)
    assert plan_json["schema_version"] == "3"
    assert plan_json["workspace"] == "hiyelx-robotics"
    assert plan_json["rollout_tag"] == "stable"
    assert len(plan_json["parts"]) == 3
    assert plan_json["parts"][0]["modules"] == 1
    assert plan_json["parts"][0]["triggers"] == 1
    assert plan_json["parts"][0]["jobs"] == 1
    assert plan_json["status"] == "ready"

    # CLI deploy provision-defaults
    defaults_out = tmp_path / "hiyelx-defaults.json"
    assert (
        main(
            [
                "deploy",
                "provision-defaults",
                "--workspace",
                "hiyelx-robotics",
                "--location",
                "production/bursa-factory/cell-a",
                "--rollout-tag",
                "stable",
                "--fragment",
                "hiyelx-robotics/apex-6dof-arm",
                "--out",
                str(defaults_out),
            ]
        )
        == 0
    )
    capsys.readouterr()
    raw_defaults = json.loads(defaults_out.read_text(encoding="utf-8"))
    spec = ZeroTouchProvisioningSpec.model_validate(raw_defaults)
    assert spec.workspace == "hiyelx-robotics"
    assert spec.location_path == ("production", "bursa-factory", "cell-a")
    assert spec.offline_local_first is True
