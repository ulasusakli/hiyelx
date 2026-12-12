from __future__ import annotations

import pytest

from hiyelx.config.errors import ConfigurationValidationError
from hiyelx.config.v2 import load_robot_config_from_str
from hiyelx.core import ComponentRegistry
from hiyelx.presets.sim import SimArm, SimGripper, register_sim_presets
from hiyelx.resources import ResourceIdentity
from hiyelx.runtime import RuntimeManager


def test_component_frame_parsing_and_geometry_validation() -> None:
    yaml_text = """
schema_version: "2"
backend: sim
physics_engine: kinematic
robot:
  id: palletizer-101
  name: Palletizer 101
components:
  - id: arm-1
    category: actuator
    model: sim.arm
    frame:
      parent: world
      translation: { x: 0, y: 0, z: 0 }
      orientation:
        type: ov_degrees
        value: { th: 0, x: 0, y: 0, z: 1 }
    settings:
      arm-model: discobolus-a6
      simulate-time: true
      speed: 1.5
  - id: gripper-1
    category: actuator
    model: sim.gripper
    frame:
      parent: arm-1
      translation: { x: 0, y: 0, z: 196 }
      orientation:
        type: ov_degrees
        value: { th: 0, x: 0, y: 0, z: 1 }
      geometry:
        type: box
        x: 80
        y: 80
        z: 120
    settings:
      grab_delay_ms: 250
"""
    config = load_robot_config_from_str(yaml_text)
    assert len(config.components) == 2

    arm_def = config.components[0]
    assert arm_def.frame is not None
    assert arm_def.frame.parent == "world"
    assert arm_def.frame.translation.z == 0.0

    gripper_def = config.components[1]
    assert gripper_def.frame is not None
    assert gripper_def.frame.parent == "arm-1"
    assert gripper_def.frame.translation.z == 196.0
    assert gripper_def.frame.geometry is not None
    assert gripper_def.frame.geometry.type == "box"
    assert gripper_def.frame.geometry.z == 120.0


def test_component_frame_rejects_unknown_parent_self_parent_and_cycles() -> None:
    unknown_parent = """
schema_version: "2"
robot: { id: r1, name: R1 }
components:
  - id: gripper-1
    category: actuator
    model: sim.gripper
    frame:
      parent: missing-arm
"""
    with pytest.raises(ConfigurationValidationError) as unknown_exc:
        load_robot_config_from_str(unknown_parent)
    assert "missing-arm" in str(unknown_exc.value.__cause__)

    self_parent = """
schema_version: "2"
robot: { id: r2, name: R2 }
components:
  - id: arm-1
    category: actuator
    model: sim.arm
    frame:
      parent: arm-1
"""
    with pytest.raises(ConfigurationValidationError) as self_exc:
        load_robot_config_from_str(self_parent)
    assert "cannot reference itself" in str(self_exc.value.__cause__)

    cycle_yaml = """
schema_version: "2"
robot: { id: r3, name: R3 }
components:
  - id: arm-1
    category: actuator
    model: sim.arm
    frame:
      parent: gripper-1
  - id: gripper-1
    category: actuator
    model: sim.gripper
    frame:
      parent: arm-1
"""
    with pytest.raises(ConfigurationValidationError) as cycle_exc:
        load_robot_config_from_str(cycle_yaml)
    assert "cycle" in str(cycle_exc.value.__cause__)


@pytest.mark.asyncio
async def test_sim_arm_and_sim_gripper_run_together_in_runtime_manager() -> None:
    yaml_text = """
schema_version: "2"
backend: sim
physics_engine: kinematic
robot:
  id: palletizer-101
  name: Palletizer 101
components:
  - id: arm-1
    category: actuator
    model: sim.arm
    frame:
      parent: world
      translation: { x: 0, y: 0, z: 0 }
    settings:
      arm-model: discobolus-a6
      simulate-time: true
      speed: 1.5
  - id: gripper-1
    category: actuator
    model: sim.gripper
    frame:
      parent: arm-1
      translation: { x: 0, y: 0, z: 196 }
    settings:
      grab_delay_ms: 250
      min_aperture_m: 0.0
      max_aperture_m: 0.08
      max_force_n: 30.0
"""
    config = load_robot_config_from_str(yaml_text)
    registry = ComponentRegistry()
    register_sim_presets(registry)

    manager = RuntimeManager(config, registry)
    await manager.start()
    try:
        arm = manager.get_resource(ResourceIdentity("arm-1"))
        gripper = manager.get_resource(ResourceIdentity("gripper-1"))
        assert isinstance(arm, SimArm)
        assert isinstance(gripper, SimGripper)
        assert arm.arm_model == "discobolus-a6"
        assert arm.dof == 6
        assert arm.speed == pytest.approx(1.5)
        assert gripper.grab_delay_ms == pytest.approx(250.0)

        updated = arm.move_to_joint_positions({"shoulder_pan": 0.45})
        assert updated["shoulder_pan"] == pytest.approx(0.45)
        gripper.close(force_n=18.0)
        assert gripper.aperture_m == 0.0
    finally:
        await manager.safe_stop()
        await manager.shutdown()
